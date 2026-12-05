import {
    isApiError,
    isVizTableConfig,
    MAX_SAFE_INTEGER,
    type ApiError,
    type DashboardFilters,
    type IResultsRunner,
    type ParametersValuesMap,
    type PivotTableData,
    type QueryExecutionContext,
    type ResultColumns,
    type SortField,
    type SqlChart,
} from '@lightdash/common';
import { captureException } from '@sentry/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import getChartDataModel from '../../../components/DataViz/transformers/getChartDataModel';
import { useProjectColorPalette } from '../../../hooks/appearance/useProjectColorPalette';
import { sendTileRequest } from '../../../hooks/dashboard/useDashboardRefresh';
import {
    CHART_RESULTS_ERROR_NAME,
    useQueryRetryConfig,
} from '../../../hooks/useQueryRetry';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import {
    getDashboardSqlChartPivotChartData,
    getEmbedDashboardSqlChartPivotChartData,
    getSqlChartPivotChartData,
} from '../../queryRunner/sqlRunnerPivotQueries';
import { SqlChartResultsRunner } from '../runners/SqlRunnerResultsRunnerFrontend';
import {
    fetchEmbedDashboardSqlChartTile,
    fetchSavedSqlChart,
} from './useSavedSqlCharts';

type SavedSqlChartBaseArgs = {
    savedSqlUuid?: string;
    slug?: string;
    projectUuid?: string;
    context?: string;
    parameters?: ParametersValuesMap;
};

type SavedSqlChartDashboardCommonArgs = SavedSqlChartBaseArgs & {
    tileUuid: string;
    dashboardFilters: DashboardFilters;
    dashboardSorts: SortField[];
    /** Keys the app's per-tile resolution leaves to the chart; set with the controls on */
    excludedParameterKeys?: string[];
    /** Skips the results cache, set by the dashboard refresh */
    invalidateCache?: boolean;
    /** Bumped by every dashboard refresh so each one refetches */
    refreshCounter?: number;
};

type SavedSqlChartRegisteredDashboardArgs = SavedSqlChartDashboardCommonArgs & {
    dashboardUuid: string;
    isEmbed?: false;
};

// Embed callers don't pass dashboardUuid — the JWT carries it server-side.
type SavedSqlChartEmbedDashboardArgs = SavedSqlChartDashboardCommonArgs & {
    isEmbed: true;
};

type SavedSqlChartDashboardArgs =
    | SavedSqlChartRegisteredDashboardArgs
    | SavedSqlChartEmbedDashboardArgs;

type UseSavedSqlChartResultsArguments =
    | SavedSqlChartBaseArgs
    | SavedSqlChartDashboardArgs;

const isDashboardArgs = (
    args: UseSavedSqlChartResultsArguments,
): args is SavedSqlChartDashboardArgs => 'tileUuid' in args;

const isEmbedDashboardArgs = (
    args: UseSavedSqlChartResultsArguments,
): args is SavedSqlChartEmbedDashboardArgs =>
    isDashboardArgs(args) && args.isEmbed === true;

const isRegisteredDashboardArgs = (
    args: UseSavedSqlChartResultsArguments,
): args is SavedSqlChartRegisteredDashboardArgs =>
    isDashboardArgs(args) && !args.isEmbed;

type UseSavedSqlChartResults = {
    queryUuid: string;
    chartSpec: Record<string, any>;
    resultsRunner: IResultsRunner;
    fileUrl: string;
    chartUnderlyingData: PivotTableData | undefined;
    originalColumns: ResultColumns;
    /** Values the dashboard start call used; null outside a dashboard. */
    usedParametersValues: ParametersValuesMap | null;
};

export const useSavedSqlChartResults = (
    args: UseSavedSqlChartResultsArguments,
) => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const retryConfig = useQueryRetryConfig();

    const { savedSqlUuid, slug, projectUuid, context, parameters } = args;
    const { data: resolvedPalette } = useProjectColorPalette(projectUuid, {
        dashboardUuid:
            isDashboardArgs(args) && !args.isEmbed
                ? args.dashboardUuid
                : undefined,
    });

    const embedDashboard = isEmbedDashboardArgs(args);

    // Step 1: Get the chart. Embed dashboards must use the embed-only
    // endpoint, which authorizes via dashboard tile membership; the
    // registered endpoint requires a session user and 403s for JWT users.
    const chartQuery = useQuery<SqlChart, Partial<ApiError>>(
        [
            'savedSqlChart',
            savedSqlUuid ?? slug,
            embedDashboard ? 'embed' : 'registered',
            embedDashboard ? args.tileUuid : undefined,
            projectUuid,
        ],
        async () => {
            if (isEmbedDashboardArgs(args)) {
                return fetchEmbedDashboardSqlChartTile(lightdashApi, {
                    projectUuid: projectUuid!,
                    tileUuid: args.tileUuid,
                });
            }
            return fetchSavedSqlChart(lightdashApi, {
                projectUuid: projectUuid!,
                uuid: savedSqlUuid,
                slug,
            });
        },
        {
            enabled:
                (embedDashboard ? !!args.tileUuid : !!savedSqlUuid || !!slug) &&
                !!projectUuid,
            ...retryConfig,
        },
    );

    // Step 2: Get the results
    const chartResultsQuery = useQuery<
        UseSavedSqlChartResults,
        Partial<ApiError>
    >(
        // uuid/slug eases cache invalidation; lastUpdatedAt reruns results after a chart edit
        [
            'savedSqlChartResults',
            savedSqlUuid ?? slug,
            args,
            chartQuery.data?.lastUpdatedAt,
        ],
        async ({ queryKey }) => {
            try {
                // Safe to assume these are defined because of the enabled flag
                const chart = chartQuery.data!;

                let pivotResult;
                let usedParametersValues: ParametersValuesMap | null = null;
                if (isEmbedDashboardArgs(args)) {
                    pivotResult = await getEmbedDashboardSqlChartPivotChartData(
                        lightdashApi,
                        {
                            projectUuid: projectUuid!,
                            tileUuid: args.tileUuid,
                            dashboardFilters: args.dashboardFilters,
                            dashboardSorts: args.dashboardSorts,
                            parameters,
                            excludedParameterKeys: args.excludedParameterKeys,
                            invalidateCache: args.invalidateCache,
                        },
                    );
                    usedParametersValues = pivotResult.usedParametersValues;
                } else if (isRegisteredDashboardArgs(args) && savedSqlUuid) {
                    pivotResult = await sendTileRequest(
                        queryClient,
                        queryKey,
                        getDashboardSqlChartPivotChartData(lightdashApi, {
                            projectUuid: projectUuid!,
                            dashboardUuid: args.dashboardUuid,
                            tileUuid: args.tileUuid,
                            dashboardFilters: args.dashboardFilters,
                            dashboardSorts: args.dashboardSorts,
                            savedSqlUuid,
                            context: args.context as QueryExecutionContext,
                            parameters,
                            excludedParameterKeys: args.excludedParameterKeys,
                            invalidateCache: args.invalidateCache,
                        }),
                    );
                    usedParametersValues = pivotResult.usedParametersValues;
                } else {
                    pivotResult = await getSqlChartPivotChartData(
                        lightdashApi,
                        {
                            projectUuid: projectUuid!,
                            savedSqlUuid: chart.savedSqlUuid,
                            context: context as QueryExecutionContext,
                            parameters,
                        },
                    );
                }
                const { originalColumns, ...pivotChartData } = pivotResult;

                const vizConfig = isVizTableConfig(chart.config)
                    ? chart.config.columns
                    : chart.config.fieldConfig;

                const resultsRunner = new SqlChartResultsRunner({
                    pivotChartData,
                    originalColumns,
                });

                const vizDataModel = getChartDataModel(
                    resultsRunner,
                    vizConfig,
                    chart.config.type,
                );
                await vizDataModel.getPivotedChartData({
                    sql: chart.sql,
                    limit: chart.limit,
                    sortBy: [],
                    filters: [],
                });
                const chartUnderlyingData = vizDataModel.getPivotedTableData();
                return {
                    queryUuid: pivotChartData.queryUuid,
                    chartSpec:
                        vizDataModel.getSpec(
                            chart.config.display,
                            resolvedPalette?.colors,
                        ) ?? {},
                    fileUrl: vizDataModel.getDataDownloadUrl()!, // TODO: this is known if the results have been fetched - can we improve the types on vizdatamodel?
                    resultsRunner,
                    chartUnderlyingData,
                    originalColumns,
                    usedParametersValues,
                };
            } catch (e) {
                if (isApiError(e)) {
                    throw e;
                }
                captureException(e, {
                    tags: { errorType: 'chartResultsProcessing' },
                    extra: { chartData: chartQuery.data },
                });
                const message = e instanceof Error ? e.message : String(e);
                const wrapped: ApiError = {
                    status: 'error',
                    error: {
                        name: CHART_RESULTS_ERROR_NAME,
                        statusCode: 500,
                        message,
                        data: {},
                    },
                };
                throw wrapped;
            }
        },
        {
            // Waiting for a chart refetch avoids running results under a stale key
            enabled:
                !!chartQuery.data &&
                !chartQuery.isFetching &&
                !chartQuery.isError &&
                !!projectUuid &&
                (embedDashboard || !!savedSqlUuid || !!slug),
            ...retryConfig,
        },
    );

    // Get query uuid for download
    const getDownloadQueryUuid = useCallback(
        async (limit: number | null) => {
            if (
                !chartResultsQuery.data ||
                !chartQuery.data ||
                chartQuery.isError
            ) {
                throw new Error('Chart results query or chart query not found');
            }

            // By default use current queryUuid
            let queryUuidToDownload = chartResultsQuery.data.queryUuid;
            // Always execute a new query if:
            // 1. limit is null (meaning "all results" - should ignore existing query limits)
            // 2. limit is different from current query
            if (limit === null || limit !== chartQuery.data.limit) {
                let queryForDownload;
                if (isEmbedDashboardArgs(args)) {
                    queryForDownload =
                        await getEmbedDashboardSqlChartPivotChartData(
                            lightdashApi,
                            {
                                projectUuid: projectUuid!,
                                tileUuid: args.tileUuid,
                                dashboardFilters: args.dashboardFilters,
                                dashboardSorts: args.dashboardSorts,
                                limit: limit ?? MAX_SAFE_INTEGER,
                                parameters,
                                excludedParameterKeys:
                                    args.excludedParameterKeys,
                            },
                        );
                } else if (isRegisteredDashboardArgs(args) && savedSqlUuid) {
                    queryForDownload = await getDashboardSqlChartPivotChartData(
                        lightdashApi,
                        {
                            projectUuid: projectUuid!,
                            dashboardUuid: args.dashboardUuid,
                            tileUuid: args.tileUuid,
                            dashboardFilters: args.dashboardFilters,
                            dashboardSorts: args.dashboardSorts,
                            savedSqlUuid,
                            context: args.context as QueryExecutionContext,
                            limit: limit ?? MAX_SAFE_INTEGER,
                            parameters,
                            excludedParameterKeys: args.excludedParameterKeys,
                        },
                    );
                } else {
                    queryForDownload = await getSqlChartPivotChartData(
                        lightdashApi,
                        {
                            projectUuid: projectUuid!,
                            savedSqlUuid: chartQuery.data.savedSqlUuid,
                            context: context as QueryExecutionContext,
                            limit: limit ?? MAX_SAFE_INTEGER,
                            parameters,
                        },
                    );
                }
                queryUuidToDownload = queryForDownload.queryUuid;
            }
            return queryUuidToDownload;
        },
        [
            args,
            chartQuery.data,
            chartQuery.isError,
            chartResultsQuery.data,
            context,
            projectUuid,
            savedSqlUuid,
            parameters,
            lightdashApi,
        ],
    );

    return {
        chartQuery,
        chartResultsQuery,
        getDownloadQueryUuid,
    };
};
