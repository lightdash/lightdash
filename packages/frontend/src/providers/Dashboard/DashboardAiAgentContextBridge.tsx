import {
    assertUnreachable,
    type DashboardChartTile,
    type DashboardFilters,
    type DashboardComposerChartTile,
    type DashboardSqlChartTile,
    type DashboardTile,
    isDashboardChartTileType,
    isDashboardSqlChartTile,
} from '@lightdash/common';
import { isCancelledError, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useParams } from 'react-router';
import { scrollToDashboardTile } from '../../components/common/Dashboard/scrollToDashboardTile';
import { registerDashboardFiltersHandler } from '../../ee/features/aiCopilot/pageTools/dashboardFiltersHandler';
import { setCurrentDashboard } from '../../ee/features/aiCopilot/store/aiAgentLauncherSlice';
import {
    useAiAgentStoreDispatch,
    useAiAgentStoreSelector,
} from '../../ee/features/aiCopilot/store/hooks';
import { getHandledAgentToolCallIds } from '../../ee/features/aiCopilot/streaming/handledAgentToolCalls';
import {
    useAiAgentProjectStreamParts,
    useAiAgentQuietToolCallIds,
} from '../../ee/features/aiCopilot/streaming/useAiAgentThreadStreamQuery';
import {
    selectActiveTab,
    selectAllFilterableFieldsMap,
    selectDashboardFilters,
    selectDashboardTabs,
    selectDashboardTiles,
    selectFilterableFieldsByTileUuid,
    selectRawTemporaryFilters,
    useDashboardSelector,
    useDashboardStore,
} from '../../features/dashboard/store';
import { getDashboard } from '../../hooks/dashboard/useDashboard';
import { useProjectUuid } from '../../hooks/useProjectUuid';
import { getSavedQuery } from '../../hooks/useSavedQuery';
import { useLightdashApi } from '../LightdashApi/useLightdashApi';
import {
    type DashboardAiAgentChartRef,
    type DashboardAiAgentChartTiles,
    getDashboardTilesForChart,
    planDashboardAiAgentChanges,
} from './dashboardAiAgentChangePlanner';
import {
    describeDashboardFilters,
    describeFilterOptions,
    planDashboardViewFilters,
} from './dashboardViewFilters';
import { useDashboardAiAgentRuntimeOverrides } from './useDashboardAiAgentRuntimeOverrides';
import useDashboardContext from './useDashboardContext';

const emptyFilters: DashboardFilters = {
    dimensions: [],
    metrics: [],
    tableCalculations: [],
};

const isSavedSqlChartQueryForCharts = (
    queryKey: readonly unknown[],
    savedSqlUuids: string[],
) =>
    queryKey[0] === 'savedSqlChart' &&
    typeof queryKey[1] === 'string' &&
    savedSqlUuids.includes(queryKey[1]);

const isSameChartRef = (
    a: DashboardAiAgentChartRef | null,
    b: DashboardAiAgentChartRef | null,
) => a?.type === b?.type && a?.slug === b?.slug;

const DashboardAiAgentContextBridge = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    // useDashboardQuery/saved_dashboard_query use UUID-or-slug; useDashboardChartReadyQuery/dashboard_chart_ready_query uses dashboard.uuid.
    const { dashboardUuid: dashboardUuidOrSlug, mode } = useParams();
    const projectUuid = useProjectUuid();
    const isEditMode = mode === 'edit';
    const dispatch = useAiAgentStoreDispatch();
    const dashboardRefreshRequest = useAiAgentStoreSelector(
        (state) => state.aiAgentLauncher.dashboardRefreshRequest,
    );
    const dashboard = useDashboardContext((c) => c.dashboard);
    const includeUnpublishedDraft = useDashboardContext(
        (c) => c.includeUnpublishedDraft,
    );
    const activeTab = useDashboardSelector(selectActiveTab);
    const dashboardRuntimeOverrides = useDashboardAiAgentRuntimeOverrides();
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const setDashboardTiles = useDashboardContext((c) => c.setDashboardTiles);
    const setDashboardTabs = useDashboardContext((c) => c.setDashboardTabs);
    const setDashboardFilters = useDashboardContext(
        (c) => c.setDashboardFilters,
    );
    const setDashboardTemporaryFilters = useDashboardContext(
        (c) => c.setDashboardTemporaryFilters,
    );

    const activeThreadParts = useAiAgentProjectStreamParts(projectUuid);
    const quietToolCallIds = useAiAgentQuietToolCallIds(projectUuid);

    const pendingChartToFocusRef = useRef<DashboardAiAgentChartRef | null>(
        null,
    );
    const focusRequestIdRef = useRef(0);
    const handledRefreshRequestIdRef = useRef(0);

    const currentDashboardSlug = dashboard?.slug;
    const currentDashboardUuid = dashboard?.uuid;
    const dashboardQueryKey = useMemo(
        () => [
            'saved_dashboard_query',
            dashboardUuidOrSlug,
            projectUuid,
            includeUnpublishedDraft,
        ],
        [dashboardUuidOrSlug, projectUuid, includeUnpublishedDraft],
    );

    const scrollToTile = useCallback((tile: DashboardTile) => {
        const focusRequestId = (focusRequestIdRef.current += 1);

        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                if (focusRequestId !== focusRequestIdRef.current) return;
                scrollToDashboardTile(tile.uuid);
            });
        });
    }, []);

    const refreshSavedChartTiles = useCallback(
        async (tiles: DashboardChartTile[]) => {
            if (!projectUuid || !currentDashboardUuid) return;

            const savedChartUuids = [
                ...new Set(
                    tiles
                        .map((tile) => tile.properties.savedChartUuid)
                        .filter((uuid): uuid is string => !!uuid),
                ),
            ];
            if (savedChartUuids.length === 0) return;

            await Promise.all(
                savedChartUuids.map(async (savedChartUuid) => {
                    const queryKey = [
                        'saved_query',
                        savedChartUuid,
                        projectUuid,
                        includeUnpublishedDraft,
                    ];
                    await queryClient.cancelQueries({ queryKey, exact: true });
                    await queryClient.invalidateQueries({
                        queryKey,
                        refetchType: 'none',
                    });

                    const freshChart = await queryClient
                        .fetchQuery({
                            queryKey,
                            queryFn: () =>
                                getSavedQuery(
                                    lightdashApi,
                                    savedChartUuid,
                                    projectUuid,
                                    includeUnpublishedDraft,
                                ),
                        })
                        .catch((error: unknown) => {
                            if (isCancelledError(error)) return null;
                            throw error;
                        });
                    if (!freshChart) return;

                    queryClient.setQueryData(
                        [
                            'saved_query',
                            freshChart.slug,
                            projectUuid,
                            includeUnpublishedDraft,
                        ],
                        freshChart,
                    );
                }),
            );
        },
        [
            currentDashboardUuid,
            lightdashApi,
            projectUuid,
            queryClient,
            includeUnpublishedDraft,
        ],
    );

    // Tile results are keyed on the chart's last update, so refetching the chart reruns its results.
    const refreshSqlChartTiles = useCallback(
        async (tiles: DashboardSqlChartTile[]) => {
            const savedSqlUuids = [
                ...new Set(
                    tiles
                        .map((tile) => tile.properties.savedSqlUuid)
                        .filter((uuid): uuid is string => !!uuid),
                ),
            ];
            if (savedSqlUuids.length === 0) return;

            await queryClient.invalidateQueries({
                predicate: (query) =>
                    isSavedSqlChartQueryForCharts(
                        query.queryKey,
                        savedSqlUuids,
                    ),
            });
        },
        [queryClient],
    );

    const refreshComposerChartTiles = useCallback(
        async (tiles: DashboardComposerChartTile[]) => {
            const composerChartUuids = new Set(
                tiles.map((tile) => tile.properties.composerChartUuid),
            );
            // The stored chart and its runs are both keyed by chart uuid.
            await queryClient.invalidateQueries({
                predicate: ({ queryKey: [kind, , composerChartUuid] }) =>
                    (kind === 'composerChart' || kind === 'composerChartRun') &&
                    typeof composerChartUuid === 'string' &&
                    composerChartUuids.has(composerChartUuid),
            });
        },
        [queryClient],
    );

    const refreshTiles = useCallback(
        async (chartTiles: DashboardAiAgentChartTiles) => {
            switch (chartTiles.type) {
                case 'chart':
                    return refreshSavedChartTiles(chartTiles.tiles);
                case 'sql_chart':
                    return refreshSqlChartTiles(chartTiles.tiles);
                case 'composer_chart':
                    return refreshComposerChartTiles(chartTiles.tiles);
                default:
                    return assertUnreachable(
                        chartTiles,
                        'Unknown dashboard chart tiles',
                    );
            }
        },
        [
            refreshSavedChartTiles,
            refreshSqlChartTiles,
            refreshComposerChartTiles,
        ],
    );

    const refreshChartTilesFromTiles = useCallback(
        async (
            chart: DashboardAiAgentChartRef,
            tiles: DashboardTile[] | undefined,
            options?: { focusTile?: boolean },
        ) => {
            const chartTiles = getDashboardTilesForChart(tiles ?? [], chart);
            if (chartTiles.tiles.length === 0) return;

            await refreshTiles(chartTiles);

            if (options?.focusTile) {
                scrollToTile(chartTiles.tiles[0]);
            }
        },
        [refreshTiles, scrollToTile],
    );

    const refreshDashboard = useCallback(
        async (chartToFocus: DashboardAiAgentChartRef | null) => {
            if (!projectUuid || !dashboardUuidOrSlug) return false;

            await queryClient.cancelQueries({
                queryKey: dashboardQueryKey,
                exact: true,
            });
            await queryClient.invalidateQueries({
                queryKey: dashboardQueryKey,
                refetchType: 'none',
            });

            const freshDashboard = await queryClient
                .fetchQuery({
                    queryKey: dashboardQueryKey,
                    queryFn: () =>
                        getDashboard(
                            lightdashApi,
                            dashboardUuidOrSlug,
                            projectUuid,
                            includeUnpublishedDraft,
                        ),
                })
                .catch((error: unknown) => {
                    if (isCancelledError(error)) return null;
                    throw error;
                });
            if (!freshDashboard) return false;

            setDashboardTiles(freshDashboard.tiles);
            setDashboardTabs(freshDashboard.tabs);
            setDashboardFilters(freshDashboard.filters);
            setDashboardTemporaryFilters(emptyFilters);

            await Promise.all([
                refreshSavedChartTiles(
                    freshDashboard.tiles.filter(isDashboardChartTileType),
                ),
                refreshSqlChartTiles(
                    freshDashboard.tiles.filter(isDashboardSqlChartTile),
                ),
            ]);

            if (chartToFocus) {
                const [tileToFocus] = getDashboardTilesForChart(
                    freshDashboard.tiles,
                    chartToFocus,
                ).tiles;
                if (tileToFocus) {
                    scrollToTile(tileToFocus);
                    return true;
                }
            }

            return false;
        },
        [
            dashboardQueryKey,
            dashboardUuidOrSlug,
            lightdashApi,
            projectUuid,
            includeUnpublishedDraft,
            queryClient,
            refreshSavedChartTiles,
            refreshSqlChartTiles,
            scrollToTile,
            setDashboardFilters,
            setDashboardTabs,
            setDashboardTemporaryFilters,
            setDashboardTiles,
        ],
    );

    const refreshChartTiles = useCallback(
        async (
            chart: DashboardAiAgentChartRef,
            options?: { focusTile?: boolean },
        ) => refreshChartTilesFromTiles(chart, dashboardTiles, options),
        [dashboardTiles, refreshChartTilesFromTiles],
    );

    useEffect(() => {
        if (
            !currentDashboardSlug ||
            !currentDashboardUuid ||
            !projectUuid ||
            !dashboardUuidOrSlug
        )
            return;

        const handledToolCallIds = getHandledAgentToolCallIds(
            `dashboard:${currentDashboardUuid}`,
        );
        const plan = planDashboardAiAgentChanges({
            parts: activeThreadParts,
            handledToolCallIds,
            quietToolCallIds: new Set(quietToolCallIds),
            currentDashboardSlug,
            pendingChartToFocus: pendingChartToFocusRef.current,
        });

        for (const toolCallId of plan.handledToolCallIds) {
            handledToolCallIds.add(toolCallId);
        }
        pendingChartToFocusRef.current = plan.pendingChartToFocus;

        for (const action of plan.actions) {
            switch (action.type) {
                case 'refreshChart':
                    void refreshChartTiles(action.chart, {
                        focusTile: action.focusTile,
                    });
                    break;
                case 'refreshDashboard':
                    void refreshDashboard(action.focusChart).then((focused) => {
                        if (
                            focused &&
                            isSameChartRef(
                                pendingChartToFocusRef.current,
                                action.focusChart,
                            )
                        ) {
                            pendingChartToFocusRef.current = null;
                        }
                    });
                    break;
            }
        }
    }, [
        activeThreadParts,
        quietToolCallIds,
        currentDashboardSlug,
        currentDashboardUuid,
        dashboardUuidOrSlug,
        projectUuid,
        refreshChartTiles,
        refreshDashboard,
    ]);

    useEffect(() => {
        if (!projectUuid || !currentDashboardUuid || !dashboard || isEditMode) {
            dispatch(setCurrentDashboard(null));
            return;
        }
        dispatch(
            setCurrentDashboard({
                projectUuid,
                uuid: currentDashboardUuid,
                name: dashboard.name,
                activeTabUuid: activeTab?.uuid ?? null,
                runtimeOverrides: dashboardRuntimeOverrides,
            }),
        );
    }, [
        dispatch,
        projectUuid,
        currentDashboardUuid,
        dashboard,
        activeTab?.uuid,
        dashboardRuntimeOverrides,
        isEditMode,
    ]);

    useEffect(
        () => () => {
            dispatch(setCurrentDashboard(null));
        },
        [dispatch],
    );

    const dashboardStore = useDashboardStore();
    const updateDimensionDashboardFilter = useDashboardContext(
        (c) => c.updateDimensionDashboardFilter,
    );
    const addDimensionDashboardFilter = useDashboardContext(
        (c) => c.addDimensionDashboardFilter,
    );
    const activeTabUuid = activeTab?.uuid;

    // Lets Ask AI filter this dashboard for the viewer, the way the filter bar does.
    useEffect(
        () =>
            registerDashboardFiltersHandler({
                describe: () => {
                    const state = dashboardStore.getState();
                    return describeFilterOptions(
                        selectDashboardFilters(state),
                        selectRawTemporaryFilters(state),
                        {},
                    );
                },
                apply: ({ filters }) => {
                    if (isEditMode) {
                        return {
                            ok: false,
                            error: 'The dashboard is being edited. View filters apply in view mode only.',
                        };
                    }
                    const state = dashboardStore.getState();
                    const savedFilters = selectDashboardFilters(state);
                    const temporaryFilters = selectRawTemporaryFilters(state);
                    const fieldsById = selectAllFilterableFieldsMap(state);
                    const plan = planDashboardViewFilters({
                        requested: filters,
                        savedFilters,
                        temporaryFilters,
                        fieldsById,
                        fieldsByTileUuid:
                            selectFilterableFieldsByTileUuid(state) ?? {},
                        activeTabUuid,
                        hasTabs: (selectDashboardTabs(state)?.length ?? 0) > 0,
                    });
                    if (!plan.ok) {
                        return {
                            ok: false,
                            error: `${plan.error}\n${describeFilterOptions(savedFilters, temporaryFilters, fieldsById)}`,
                        };
                    }
                    plan.updates.forEach(({ filter, index, isTemporary }) =>
                        updateDimensionDashboardFilter(
                            filter,
                            index,
                            isTemporary,
                            false,
                        ),
                    );
                    plan.additions.forEach((filter) =>
                        addDimensionDashboardFilter(filter, true),
                    );
                    const next = dashboardStore.getState();
                    return {
                        ok: true,
                        summary: describeDashboardFilters(
                            selectDashboardFilters(next),
                            selectRawTemporaryFilters(next),
                        ),
                    };
                },
            }),
        [
            activeTabUuid,
            addDimensionDashboardFilter,
            dashboardStore,
            isEditMode,
            updateDimensionDashboardFilter,
        ],
    );

    useEffect(() => {
        if (!dashboardRefreshRequest) return;
        if (
            dashboardRefreshRequest.requestId <=
            handledRefreshRequestIdRef.current
        )
            return;
        if (dashboardRefreshRequest.dashboardUuid !== currentDashboardUuid)
            return;

        handledRefreshRequestIdRef.current = dashboardRefreshRequest.requestId;
        void refreshDashboard(
            dashboardRefreshRequest.focusChartSlug
                ? {
                      type: 'chart',
                      slug: dashboardRefreshRequest.focusChartSlug,
                  }
                : null,
        );
    }, [dashboardRefreshRequest, currentDashboardUuid, refreshDashboard]);

    return null;
};

export default DashboardAiAgentContextBridge;
