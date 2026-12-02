import {
    getAvailableParametersFromTables,
    getChartZoomableFields,
    getDateZoomCapabilities,
    getDateZoomXAxisFieldId,
    getQueryParameterReferences,
    hasReservedParameterReference,
    isDateZoomRefusedOnExplore,
    QueryExecutionContext,
    resolveTileDateZoom,
    type ApiError,
    type ApiExecuteAsyncDashboardChartQueryResults,
    type ApiExploreResults,
    type DateZoom,
    type ExecuteAsyncDashboardChartRequestParams,
    type SavedChart,
} from '@lightdash/common';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { type LightdashApi } from '../../api';
import {
    selectControlGranularities,
    selectDateZoomGranularity,
    selectInvalidateCache,
    selectIsAutoRefresh,
    selectParameterValues,
    selectRefreshCounter,
    selectTileChartSorts,
    selectTileParameterReferences,
    useDashboardDateZoomConfig,
    useDashboardSelector,
    useTileDashboardParameterInputs,
} from '../../features/dashboard/store';
import { useTileQueryQueue } from '../../features/dashboard/tileQueryQueue/useTileQueryQueue';
import { waitForQueryToFinish } from '../../features/dashboard/tileQueryQueue/waitForQueryToFinish';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import useDashboardTileStatusContext from '../../providers/Dashboard/useDashboardTileStatusContext';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import { convertDateDashboardFilters } from '../../utils/dateFilter';
import { pickSavedChartVersion } from '../../utils/savedChartVersion';
import { useExploreParameterDataDefaults } from '../parameters/useParameters';
import { useExplore } from '../useExplore';
import { useQueryRetryConfig } from '../useQueryRetry';
import { useSavedQuery } from '../useSavedQuery';
import useSearchParams from '../useSearchParams';
import { useSessionTimezone } from '../useSessionTimezone';
import useDashboardFiltersForTile from './useDashboardFiltersForTile';
import { sendTileRequest } from './useDashboardRefresh';
import { useTileVirtualViewSavedParameters } from './useTileVirtualViewSavedParameters';

const executeAsyncDashboardChartQuery = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    data: ExecuteAsyncDashboardChartRequestParams,
): Promise<ApiExecuteAsyncDashboardChartQueryResults> =>
    lightdashApi<ApiExecuteAsyncDashboardChartQueryResults>({
        url: `/projects/${projectUuid}/query/dashboard-chart`,
        version: 'v2',
        method: 'POST',
        body: JSON.stringify(data),
    });

// Embed-only endpoint for executing a dashboard tile query
const postEmbedDashboardTileQuery = async (
    lightdashApi: LightdashApi,
    projectUuid: string,
    data: {
        tileUuid: string;
        timezone?: string;
    } & Pick<
        ExecuteAsyncDashboardChartRequestParams,
        | 'dashboardFilters'
        | 'dashboardSorts'
        | 'pivotResults'
        | 'invalidateCache'
        | 'dateZoom'
        | 'parameters'
        | 'excludedParameterKeys'
    >,
): Promise<ApiExecuteAsyncDashboardChartQueryResults> =>
    lightdashApi<ApiExecuteAsyncDashboardChartQueryResults>({
        url: `/embed/${projectUuid}/query/dashboard-tile`,
        method: 'POST',
        body: JSON.stringify(data),
    });

export type DashboardChartReadyQuery = {
    executeQueryResponse: ApiExecuteAsyncDashboardChartQueryResults;
    chart: SavedChart;
    explore: ApiExploreResults;
    // The resolved date zoom for this tile (control grain + field, or the
    // Default). Downstream consumers reuse it so visualization, downloads, and
    // underlying data agree with the query that was executed.
    dateZoom: DateZoom | undefined;
    // The zoom the dashboard asked for when this tile keeps its saved grain
    // instead (live sources), so the tile can say the zoom doesn't apply
    refusedDateZoom?: DateZoom;
};

export const useDashboardChartReadyQuery = (
    tileUuid: string,
    chartUuid: string | null,
    contextOverride?: QueryExecutionContext,
) => {
    const lightdashApi = useLightdashApi();
    const retryConfig = useQueryRetryConfig();
    const tileQueryQueue = useTileQueryQueue();
    const queryClient = useQueryClient();
    const dashboardUuid = useDashboardContext((c) => c.dashboard?.uuid);
    const invalidateCache = useDashboardSelector(selectInvalidateCache);
    const refreshCounter = useDashboardSelector(selectRefreshCounter);
    const dashboardFilters = useDashboardFiltersForTile(tileUuid);
    const appliedParameterValues = useDashboardSelector(selectParameterValues);
    const { dashboardValues: parameterValues, excludedParameterKeys } =
        useTileDashboardParameterInputs(tileUuid, appliedParameterValues);
    const addParameterReferences = useDashboardContext(
        (c) => c.addParameterReferences,
    );
    const setTileChartSavedParameters = useDashboardContext(
        (c) => c.setTileChartSavedParameters,
    );
    const markTileLoaded = useDashboardTileStatusContext(
        (c) => c.markTileLoaded,
    );
    const tileParameterReferences = useDashboardSelector(
        selectTileParameterReferences,
    );
    const dashboardSorts = useDashboardSelector((state) =>
        selectTileChartSorts(state, tileUuid),
    );
    const granularity = useDashboardSelector(selectDateZoomGranularity);
    const autoRefresh = useDashboardSelector(selectIsAutoRefresh);
    const context =
        useSearchParams<QueryExecutionContext>('context') || undefined;
    const setTilesWithDateZoomApplied = useDashboardContext(
        (c) => c.setTilesWithDateZoomApplied,
    );

    // Configurable date zoom: tiles with a control resolve their control's
    // grain; unassigned tiles (and dashboards with no config) fall through to
    // the Default branch — the existing global picker.
    const dateZoomConfig = useDashboardDateZoomConfig();
    const controlGranularities = useDashboardSelector(
        selectControlGranularities,
    );
    const addParameterDefinitions = useDashboardContext(
        (c) => c.addParameterDefinitions,
    );
    const setChartZoomableFields = useDashboardContext(
        (c) => c.setChartZoomableFields,
    );
    const setTileDateZoomRefused = useDashboardContext(
        (c) => c.setTileDateZoomRefused,
    );

    const sortKey =
        dashboardSorts
            ?.map((ds) => `${ds.fieldId}.${ds.descending}`)
            ?.join(',') || '';

    const projectUuid = useDashboardContext((c) => c.projectUuid);
    const includeUnpublishedDraft = useDashboardContext(
        (c) => c.includeUnpublishedDraft,
    );
    const sessionTimezone = useSessionTimezone();
    const chartQuery = useSavedQuery({
        uuidOrSlug: chartUuid ?? undefined,
        projectUuid,
        includeUnpublishedDraft,
    });

    const chartSavedParameters = chartQuery.data?.parameters;
    useEffect(() => {
        if (chartQuery.data) {
            setTileChartSavedParameters(tileUuid, chartSavedParameters ?? {});
        }
    }, [
        chartQuery.data,
        chartSavedParameters,
        setTileChartSavedParameters,
        tileUuid,
    ]);

    const { data: explore, error: exploreError } = useExplore(
        chartQuery.data?.metricQuery?.exploreName,
    );

    const addAvailableCustomGranularities = useDashboardTileStatusContext(
        (c) => c.addAvailableCustomGranularities,
    );

    const rawExploreParameterDefinitions = useMemo(
        () =>
            explore
                ? getAvailableParametersFromTables(
                      Object.values(explore.tables),
                  )
                : {},
        [explore],
    );
    const exploreParameterDefinitions = useExploreParameterDataDefaults(
        projectUuid,
        explore?.name,
        rawExploreParameterDefinitions,
        // Every tile resolves all its explore's data defaults (shared dashboard controls)
        null,
        appliedParameterValues,
    );
    // A tile waits only for the data defaults its own query references
    const waitsForDataDefaults = useMemo(() => {
        const dataDefaultNames = Object.keys(
            rawExploreParameterDefinitions,
        ).filter(
            (name) =>
                rawExploreParameterDefinitions[name].default_from_dimension !==
                undefined,
        );
        if (!explore || !chartQuery.data || dataDefaultNames.length === 0)
            return false;
        const references = getQueryParameterReferences(
            explore,
            chartQuery.data.metricQuery,
        );
        return dataDefaultNames.some((name) => references.includes(name));
    }, [chartQuery.data, explore, rawExploreParameterDefinitions]);
    useEffect(() => {
        if (explore && exploreParameterDefinitions) {
            addParameterDefinitions(exploreParameterDefinitions);
        }
    }, [explore, exploreParameterDefinitions, addParameterDefinitions]);

    useTileVirtualViewSavedParameters(
        tileUuid,
        explore,
        !!chartQuery.data?.merge,
    );

    const dateZoomCapabilities = useMemo(() => {
        if (!chartQuery.data || !explore) return undefined;
        return getDateZoomCapabilities(explore, chartQuery.data.metricQuery);
    }, [chartQuery.data, explore]);

    // Report this tile's zoomable date fields up so the date-zoom control modal
    // can offer exactly the fields the chart plots, not every explore dimension.
    const chartZoomableFields = useMemo(() => {
        if (!chartQuery.data || !explore) return undefined;
        return getChartZoomableFields(explore, chartQuery.data.metricQuery);
    }, [chartQuery.data, explore]);

    useEffect(() => {
        if (chartZoomableFields) {
            setChartZoomableFields(tileUuid, chartZoomableFields);
        }
    }, [chartZoomableFields, setChartZoomableFields, tileUuid]);

    // Target the chart's own x-axis date field so the backend re-grains the
    // field the chart actually plots, rather than auto-picking the first date
    // dimension in the query (which can differ when there are several).
    const dateZoomXAxisFieldId = useMemo(
        () =>
            chartQuery.data
                ? getDateZoomXAxisFieldId(chartQuery.data.chartConfig, explore)
                : undefined,
        [chartQuery.data, explore],
    );

    // Live sources whose integration refuses date zoom keep their saved
    // grain: they never send the zoom, so one zoom doesn't fail their tiles
    const isDateZoomRefused = !!explore && isDateZoomRefusedOnExplore(explore);

    useEffect(() => {
        if (explore) {
            setTileDateZoomRefused(tileUuid, isDateZoomRefused);
        }
    }, [explore, isDateZoomRefused, setTileDateZoomRefused, tileUuid]);

    // The zoom this tile's control (or the Default: the existing global picker
    // + x-axis baseline) asks for. Attached tiles zoom their control's grain on
    // the target field.
    const requestedTileDateZoom = useMemo(
        () =>
            resolveTileDateZoom({
                config: dateZoomConfig,
                tileUuid,
                runtimeGranularities: controlGranularities,
                globalGranularity: granularity,
                defaultXAxisFieldId: dateZoomXAxisFieldId,
            }),
        [
            dateZoomConfig,
            tileUuid,
            controlGranularities,
            granularity,
            dateZoomXAxisFieldId,
        ],
    );

    // Single source of truth for this tile's wire date zoom
    const tileDateZoom = isDateZoomRefused ? undefined : requestedTileDateZoom;
    const refusedDateZoom = isDateZoomRefused
        ? requestedTileDateZoom
        : undefined;

    useEffect(() => {
        if (!dateZoomCapabilities) return;

        if (
            Object.keys(dateZoomCapabilities.availableCustomGranularities)
                .length > 0
        ) {
            addAvailableCustomGranularities(
                dateZoomCapabilities.availableCustomGranularities,
            );
        }
    }, [dateZoomCapabilities, addAvailableCustomGranularities]);

    const timezoneFixFilters =
        dashboardFilters && convertDateDashboardFilters(dashboardFilters);

    const hasADateDimension = dateZoomCapabilities
        ? dateZoomCapabilities.hasDateDimension ||
          dateZoomCapabilities.hasTimestampDimension
        : false;

    // A chart is also affected by date zoom when its custom SQL references a reserved
    // date-zoom parameter, even with no date dimension on the axis.
    const referencesDateZoomReservedParam = useMemo(
        () =>
            hasReservedParameterReference(
                tileParameterReferences?.[tileUuid] ?? [],
            ),
        [tileParameterReferences, tileUuid],
    );

    const isAffectedByDateZoom =
        hasADateDimension || referencesDateZoomReservedParam;

    const chartParameterValues = useMemo(() => {
        if (!tileParameterReferences || !tileParameterReferences[tileUuid])
            return {};
        return Object.fromEntries(
            Object.entries(parameterValues).filter(([key]) =>
                tileParameterReferences[tileUuid].includes(key),
            ),
        );
    }, [parameterValues, tileParameterReferences, tileUuid]);

    // dateZoomApplied comes from the query response — the backend is the
    // single source of truth for whether zoom was actually applied.
    // We still need a pre-query estimate for the query key so we avoid
    // unnecessary refetches when zoom won't have an effect.
    const isZoomLikelyApplied =
        isAffectedByDateZoom && tileDateZoom !== undefined;

    const chartVersion = useMemo(
        () => pickSavedChartVersion(chartQuery.data),
        [chartQuery.data],
    );
    const isMergedChart = !!chartQuery.data?.merge;
    const queryKey = useMemo(
        () => [
            'dashboard_chart_ready_query',
            chartQuery.data?.projectUuid,
            chartUuid,
            dashboardUuid,
            timezoneFixFilters,
            dashboardSorts,
            sortKey,
            contextOverride || context,
            autoRefresh,
            isZoomLikelyApplied ? (tileDateZoom?.granularity ?? null) : null,
            isZoomLikelyApplied ? (tileDateZoom?.xAxisFieldId ?? null) : null,
            invalidateCache,
            chartParameterValues,
            sessionTimezone,
            chartVersion,
            includeUnpublishedDraft,
            refreshCounter,
            // Each tile of a merged chart picks its own source fields
            isMergedChart ? tileUuid : null,
        ],
        [
            chartQuery.data?.projectUuid,
            chartUuid,
            dashboardUuid,
            timezoneFixFilters,
            dashboardSorts,
            sortKey,
            contextOverride,
            context,
            autoRefresh,
            isZoomLikelyApplied,
            tileDateZoom,
            invalidateCache,
            chartParameterValues,
            sessionTimezone,
            chartVersion,
            includeUnpublishedDraft,
            refreshCounter,
            isMergedChart,
            tileUuid,
        ],
    );

    const queryResult = useQuery<DashboardChartReadyQuery, ApiError>({
        queryKey,
        queryFn: async (queryContext) => {
            if (!chartQuery.data || !explore) {
                throw new Error('Chart or explore is undefined');
            }
            // Read the signal only here: reading it opts the query into
            // cancellation, which uncapped dashboards don't need.
            const releaseSlot = tileQueryQueue
                ? await tileQueryQueue.acquire(tileUuid, queryContext.signal)
                : undefined;

            const requestedContext =
                contextOverride || context || QueryExecutionContext.DASHBOARD;
            const effectiveContext = autoRefresh
                ? QueryExecutionContext.AUTOREFRESHED_DASHBOARD
                : requestedContext;

            const isEmbedContext =
                requestedContext === QueryExecutionContext.EMBED;

            const dateZoom = tileDateZoom;
            const { projectUuid } = chartQuery.data;

            const executeTileQuery = () =>
                isEmbedContext
                    ? postEmbedDashboardTileQuery(lightdashApi, projectUuid, {
                          tileUuid,
                          dashboardFilters: timezoneFixFilters,
                          dashboardSorts,
                          dateZoom,
                          invalidateCache,
                          parameters: parameterValues,
                          excludedParameterKeys,
                          pivotResults: true,
                          timezone: sessionTimezone ?? undefined,
                      })
                    : executeAsyncDashboardChartQuery(
                          lightdashApi,
                          projectUuid,
                          {
                              context: effectiveContext,
                              tileUuid,
                              chartUuid: chartUuid!,
                              dashboardUuid: dashboardUuid!,
                              dashboardFilters: timezoneFixFilters,
                              dashboardSorts,
                              dateZoom,
                              invalidateCache,
                              parameters: parameterValues,
                              excludedParameterKeys,
                              pivotResults: true,
                              ...(includeUnpublishedDraft && {
                                  includeUnpublishedDraft: true,
                              }),
                          },
                      );

            const executeQueryResponse = await sendTileRequest(
                queryClient,
                queryContext.queryKey,
                executeTileQuery(),
                tileQueryQueue ? queryContext.signal : undefined,
            ).catch((error: unknown) => {
                releaseSlot?.();
                throw error;
            });
            if (releaseSlot) {
                // The query keeps running on the backend after this request
                // returns, and after the tile moves on to newer filters, so the
                // slot lasts until the query itself finishes.
                void waitForQueryToFinish(
                    lightdashApi,
                    projectUuid,
                    executeQueryResponse.queryUuid,
                ).then(releaseSlot);
            }

            return {
                chart: chartQuery.data,
                explore,
                executeQueryResponse,
                dateZoom: tileDateZoom,
            };
        },
        // Waits for referenced data defaults, so a tile doesn't run before and again after they arrive
        enabled: Boolean(
            chartUuid &&
            dashboardUuid &&
            chartQuery.data &&
            explore &&
            (exploreParameterDefinitions || !waitsForDataDefaults),
        ),
        ...retryConfig,
        refetchOnMount: false,
    });

    // Backend reports it for overridden date dimensions; charts that only
    // reference the reserved date-zoom param are in effect whenever the resolved
    // tile grain is set (the same value substituted into their SQL on the wire).
    const dateZoomApplied =
        (queryResult.data?.executeQueryResponse?.dateZoomApplied ?? false) ||
        (referencesDateZoomReservedParam && !!tileDateZoom?.granularity);

    useEffect(() => {
        if (!isAffectedByDateZoom) return;

        // Keyed by tileUuid: a duplicated saved chart shares its chartUuid across
        // tiles, but each tile needs its own applied state.
        setTilesWithDateZoomApplied((prev) => {
            const nextSet = new Set(prev ?? []);
            if (dateZoomApplied) {
                nextSet.add(tileUuid);
            } else {
                nextSet.delete(tileUuid);
            }
            return nextSet;
        });
    }, [
        dateZoomApplied,
        isAffectedByDateZoom,
        tileUuid,
        setTilesWithDateZoomApplied,
    ]);

    useEffect(() => {
        if (queryResult.data?.executeQueryResponse?.parameterReferences) {
            addParameterReferences(
                tileUuid,
                queryResult.data.executeQueryResponse.parameterReferences,
            );
            markTileLoaded(tileUuid);
        } else if (queryResult.error) {
            // On error, there are no references to report, but we count the tile as loaded
            addParameterReferences(tileUuid, null);
            markTileLoaded(tileUuid);
        }
    }, [
        queryResult.data?.executeQueryResponse?.parameterReferences,
        addParameterReferences,
        markTileLoaded,
        tileUuid,
        queryResult.error,
    ]);

    return {
        ...queryResult,
        chartQuery,
        refusedDateZoom,
        error: chartQuery.error || exploreError || queryResult.error,
    };
};
