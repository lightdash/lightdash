import {
    getMissingRequiredParameters,
    SessionStorageKeys,
    type DashboardTileRenderRequest,
    type FieldId,
    type QueryExecutionContext,
} from '@lightdash/common';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef } from 'react';
import { useParams } from 'react-router';
import useEmbed from '../ee/providers/Embed/useEmbed';
import {
    explorerActions,
    selectIsEditMode,
    selectIsMinimal,
    selectMetricQuery,
    selectParameterDefinitions,
    selectParameterReferences,
    selectParameterDataDefaults,
    selectParameters,
    selectQueryUuidHistory,
    selectSavedChart,
    selectTableName,
    selectUnpivotedQueryArgs,
    selectUnpivotedQueryUuidHistory,
    selectUnsavedChartVersion,
    selectValidQueryArgs,
    useExplorerDispatch,
    useExplorerSelector,
} from '../features/explorer/store';
import { useMergeSafe } from '../features/mergeQuery/context/useMerge';
import { useQueryExecutor } from '../providers/Explorer/useQueryExecutor';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import { buildQueryArgs } from './explorer/buildQueryArgs';
import {
    getExplorerProgressiveFirstPage,
    isCaptureRender,
} from './resultsFirstPage';
import { useExploreByProjectUuid } from './useExplore';
import { useDateZoomGranularitySearch } from './useExplorerRoute';
import { usePreAggregateCacheEnabled } from './usePreAggregateCacheEnabled';
import { useProjectUuid } from './useProjectUuid';
import {
    fetchMetricQueryCostEstimate,
    getMetricQueryEstimateBody,
    useQueryCostEstimateSettings,
} from './useQueryCostEstimate';
import useSearchParams from './useSearchParams';

type ExplorerQueryManagerArgs = {
    projectUuid?: string;
    savedQueryUuid?: string;
};

const readDashboardTileRenderRequest = ():
    | DashboardTileRenderRequest
    | undefined => {
    try {
        const stored = window.sessionStorage.getItem(
            SessionStorageKeys.DASHBOARD_TILE_RENDER_REQUEST,
        );
        return stored ? JSON.parse(stored) : undefined;
    } catch {
        return undefined;
    }
};

/**
 * Manager hook for Explorer query state
 *
 * This hook provides:
 * - Query state from Redux and TanStack Query
 * - Computed state (active fields, loading state, etc.)
 * - Single source of truth for runQuery function
 *
 * NOTE: This hook does NOT contain effects. For auto-fetch and other effects,
 * use useExplorerQueryEffects at the root component.
 *
 * Child components should use useExplorerQuery() for the full public API.
 */
export const useExplorerQueryManager = ({
    projectUuid: explicitProjectUuid,
    savedQueryUuid: explicitSavedQueryUuid,
}: ExplorerQueryManagerArgs = {}) => {
    const lightdashApi = useLightdashApi();

    // Get state from Redux selectors
    const dispatch = useExplorerDispatch();
    const metricQuery = useExplorerSelector(selectMetricQuery);
    const parameters = useExplorerSelector(selectParameters);
    const dataDefaults = useExplorerSelector(selectParameterDataDefaults);
    const tableName = useExplorerSelector(selectTableName);
    const isEditMode = useExplorerSelector(selectIsEditMode);
    const minimal = useExplorerSelector(selectIsMinimal);
    const useCachedResultsParam = useSearchParams('useCachedResults');
    const useCachedResults = minimal && useCachedResultsParam === 'true';
    const parameterDefinitions = useExplorerSelector(
        selectParameterDefinitions,
    );
    const parameterReferences = useExplorerSelector(selectParameterReferences);

    // Get query execution state from Redux
    const validQueryArgs = useExplorerSelector(selectValidQueryArgs);
    const unpivotedQueryArgs = useExplorerSelector(selectUnpivotedQueryArgs);
    const queryUuidHistory = useExplorerSelector(selectQueryUuidHistory);
    const unpivotedQueryUuidHistory = useExplorerSelector(
        selectUnpivotedQueryUuidHistory,
    );

    const embed = useEmbed();
    const customSqlProvenanceChartUuid =
        embed?.customSqlProvenanceChartUuid ??
        (embed?.savedChart && 'uuid' in embed.savedChart
            ? embed.savedChart.uuid
            : undefined);
    const routeProjectUuid = useProjectUuid();
    const params = useParams<{
        savedQueryUuid: string;
    }>();
    const savedQueryUuid =
        explicitSavedQueryUuid ||
        embed?.savedQueryUuid ||
        params.savedQueryUuid;
    const projectUuid =
        explicitProjectUuid || embed?.projectUuid || routeProjectUuid!;
    const contextParam =
        useSearchParams<QueryExecutionContext>('context') || undefined;
    // Set only when the chart was read with the viewer's own draft applied
    const includeUnpublishedDraft =
        useExplorerSelector(selectSavedChart)?.hasUnpublishedChanges;
    // Seeded by the headless browser when a dashboard tile is rendered on
    // the chart page
    const dashboardTileRenderRequest = useMemo(
        () => (minimal ? readDashboardTileRenderRequest() : undefined),
        [minimal],
    );
    const viewModeQueryArgs = useMemo(() => {
        return savedQueryUuid
            ? {
                  chartUuid: savedQueryUuid,
                  context: contextParam,
                  includeUnpublishedDraft,
                  dashboardTileRenderRequest,
              }
            : undefined;
    }, [
        savedQueryUuid,
        contextParam,
        includeUnpublishedDraft,
        dashboardTileRenderRequest,
    ]);

    const dateZoomGranularity = useDateZoomGranularitySearch();

    const unsavedChartVersion = useExplorerSelector(selectUnsavedChartVersion);

    const chartConfigForQuery = useMemo(
        () => ({
            chartConfig: unsavedChartVersion.chartConfig,
            pivotConfig: unsavedChartVersion.pivotConfig,
        }),
        [unsavedChartVersion.chartConfig, unsavedChartVersion.pivotConfig],
    );

    // Get explore data and pivot configuration
    const { data: explore, error: exploreError } = useExploreByProjectUuid(
        tableName,
        projectUuid,
        {
            refetchOnMount: false,
            refetchOnWindowFocus: false,
        },
    );

    const [preAggCacheEnabled] = usePreAggregateCacheEnabled();

    // Compute active fields and query validity
    const activeFields = useMemo<Set<FieldId>>(() => {
        return new Set([
            ...metricQuery.dimensions,
            ...metricQuery.metrics,
            ...metricQuery.tableCalculations.map(({ name }) => name),
        ]);
    }, [metricQuery]);

    // Compute missing required parameters
    const missingRequiredParameters = useMemo(() => {
        if (parameterReferences === null) return null;

        const missing = getMissingRequiredParameters(
            parameterReferences,
            parameters,
            parameterDefinitions,
        );
        // Not known yet while a data default is looked up, so the query waits for it
        return missing.some((key) => dataDefaults[key]?.status === 'loading')
            ? null
            : missing;
    }, [parameterReferences, parameters, parameterDefinitions, dataDefaults]);

    // Dispatch functions for query UUID history
    const setQueryUuidHistory = useCallback(
        (history: string[]) => {
            dispatch(explorerActions.setQueryUuidHistory(history));
        },
        [dispatch],
    );

    const setUnpivotedQueryUuidHistory = useCallback(
        (history: string[]) => {
            dispatch(explorerActions.setUnpivotedQueryUuidHistory(history));
        },
        [dispatch],
    );

    // A merge replaces the query it was built from, so once one has been
    // submitted there is nothing left for this query to render, and its sorts
    // may name merged fields the warehouse has never heard of. It stays
    // enabled while the merge is being built, because until then its results
    // are what is on screen.
    const mergeReplacesQuery = !!useMergeSafe()?.replacesQuery;

    const progressiveFirstPage = getExplorerProgressiveFirstPage({
        chartConfig: unsavedChartVersion.chartConfig,
        pivotColumns: unsavedChartVersion.pivotConfig?.columns,
        minimal,
        captureMode: isCaptureRender(),
    });

    // Main query executor - creates TanStack Query subscriptions
    const [mainQueryExecutor] = useQueryExecutor(
        validQueryArgs,
        missingRequiredParameters,
        !mergeReplacesQuery,
        queryUuidHistory,
        setQueryUuidHistory,
        { progressiveFirstPage: progressiveFirstPage.main },
    );
    const { query, queryResults } = mainQueryExecutor;

    // Unpivoted query executor for results table
    const unpivotedEnabled = !!unpivotedQueryArgs;
    const [unpivotedQueryExecutor] = useQueryExecutor(
        unpivotedQueryArgs,
        missingRequiredParameters,
        unpivotedEnabled,
        unpivotedQueryUuidHistory,
        setUnpivotedQueryUuidHistory,
        { progressiveFirstPage: progressiveFirstPage.unpivoted },
    );
    const { query: unpivotedQuery, queryResults: unpivotedQueryResults } =
        unpivotedQueryExecutor;

    const queryClient = useQueryClient();
    const costEstimateSettings = useQueryCostEstimateSettings(projectUuid);
    const confirmEstimatedBytesAbove =
        costEstimateSettings?.confirmEstimatedBytesAbove ?? null;
    const latestCostCheck = useRef(0);

    const currentQueryArgs = useMemo(
        () =>
            buildQueryArgs({
                activeFields,
                tableName,
                projectUuid,
                explore,
                computedMetricQuery: metricQuery,
                parameters,
                isEditMode,
                viewModeQueryArgs,
                dateZoomGranularity,
                minimal,
                usePreAggregateCache: preAggCacheEnabled,
                useCachedResults,
                customSqlProvenanceChartUuid,
                savedChart: chartConfigForQuery,
            }),
        [
            activeFields,
            tableName,
            projectUuid,
            explore,
            metricQuery,
            parameters,
            isEditMode,
            viewModeQueryArgs,
            dateZoomGranularity,
            minimal,
            preAggCacheEnabled,
            useCachedResults,
            customSqlProvenanceChartUuid,
            chartConfigForQuery,
        ],
    );

    const isDataDefaultLoading = Object.values(dataDefaults).some(
        ({ status }) => status === 'loading',
    );

    const runQuery = useCallback((): boolean => {
        // The arguments are missing a value until the lookup lands; the run stays pending
        if (isDataDefaultLoading) return false;
        const mainQueryArgs = currentQueryArgs;
        if (!mainQueryArgs) return false;

        const estimateBody =
            confirmEstimatedBytesAbove !== null
                ? getMetricQueryEstimateBody(mainQueryArgs)
                : null;
        if (!estimateBody) {
            dispatch(explorerActions.setValidQueryArgs(mainQueryArgs));
            return true;
        }

        // Hold the query until its dry-run estimate is known; a failed
        // estimate never blocks, since maximum bytes billed is the backstop.
        latestCostCheck.current += 1;
        const costCheck = latestCostCheck.current;
        void fetchMetricQueryCostEstimate(
            lightdashApi,
            queryClient,
            mainQueryArgs.projectUuid,
            estimateBody,
        )
            .then((estimate) => {
                if (costCheck !== latestCostCheck.current) return;
                if (
                    estimate.status === 'estimated' &&
                    estimate.requiresConfirmation &&
                    estimate.confirmEstimatedBytesAbove !== null
                ) {
                    dispatch(
                        explorerActions.requestQueryCostConfirmation({
                            args: mainQueryArgs,
                            totalBytesProcessed: estimate.totalBytesProcessed,
                            confirmEstimatedBytesAbove:
                                estimate.confirmEstimatedBytesAbove,
                        }),
                    );
                    return;
                }
                dispatch(explorerActions.setValidQueryArgs(mainQueryArgs));
            })
            .catch(() => {
                if (costCheck !== latestCostCheck.current) return;
                dispatch(explorerActions.setValidQueryArgs(mainQueryArgs));
            });
        return true;
    }, [
        isDataDefaultLoading,
        currentQueryArgs,
        confirmEstimatedBytesAbove,
        queryClient,
        dispatch,
        lightdashApi,
    ]);

    // Compute loading state
    const isLoading = useMemo(() => {
        const isCreatingQuery = query.isFetching;
        const isFetchingFirstPage = queryResults.isFetchingFirstPage;
        const isFetchingAllRows = queryResults.isFetchingAllPages;
        const isQueryError = queryResults.error;
        return (
            (isCreatingQuery || isFetchingFirstPage || isFetchingAllRows) &&
            !isQueryError
        );
    }, [
        query.isFetching,
        queryResults.isFetchingFirstPage,
        queryResults.isFetchingAllPages,
        queryResults.error,
    ]);

    return {
        currentQueryArgs,
        costEstimateSettings,
        // Query state
        query,
        queryResults,
        unpivotedQuery,
        unpivotedQueryResults,

        // Computed state
        isLoading,
        activeFields,
        missingRequiredParameters,
        validQueryArgs,
        tableName,
        projectUuid,
        explore,
        exploreError,
        computedMetricQuery: metricQuery,
        parameters,

        // Query execution
        runQuery,
    };
};
