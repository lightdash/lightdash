import { subject } from '@casl/ability';
import {
    getExploreParameterDefinitions,
    getReferencedParameterDefinitions,
} from '@lightdash/common';
import { Group, Stack } from '@mantine/core';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
} from 'react';
import {
    explorerActions,
    explorerHistoryActions,
    selectAdditionalMetricModal,
    selectColumnOrder,
    selectDimensions,
    selectFormatModal,
    selectHasSelectedFields,
    selectIsChartTypeAuthoring,
    selectIsEditMode,
    selectMetricQuery,
    selectMetrics,
    selectParameterReferences,
    selectParameters,
    selectPeriodOverPeriodComparisonModal,
    selectSavedChart,
    selectSorts,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../features/explorer/store';
import { MergeAutoRun } from '../../features/mergeQuery/components/MergeAutoRun';
import { MergeReadOnlyBar } from '../../features/mergeQuery/components/MergeReadOnlyBar';
import { MergeRelationshipCard } from '../../features/mergeQuery/components/MergeRelationshipCard';
import { useMergeSafe } from '../../features/mergeQuery/context/useMerge';
import {
    getFailedDataDefault,
    withExecutedDataDefaults,
} from '../../features/parameters/utils/executedDataDefaults';
import { useOrganization } from '../../hooks/organization/useOrganization';
import { useParameters } from '../../hooks/parameters/useParameters';
import { useCompiledSql } from '../../hooks/useCompiledSql';
import useDefaultSortField from '../../hooks/useDefaultSortField';
import { useExplore } from '../../hooks/useExplore';
import { useExplorerQuery } from '../../hooks/useExplorerQuery';
import { useProjectUuid } from '../../hooks/useProjectUuid';
import { Can } from '../../providers/Ability';
import useFullscreen from '../../providers/Fullscreen/useFullscreen';
import { derived } from '../../utils/changeOrigin';
import ScreenshotReadyIndicator from '../common/ScreenshotReadyIndicator';
import { DrillDownModal } from '../MetricQueryData/DrillDownModal';
import MetricQueryDataProvider from '../MetricQueryData/MetricQueryDataProvider';
import UnderlyingDataModal from '../MetricQueryData/UnderlyingDataModal';
import { ExplorerQueryCostConfirmModal } from '../QueryCostEstimate/ExplorerQueryCostEstimate';
import RefreshDbtButton from '../RefreshDbtButton';
import { CustomDimensionModal } from './CustomDimensionModal';
import { CustomMetricModal } from './CustomMetricModal';
import classes from './Explorer.module.css';
import ExplorerHeader from './ExplorerHeader';
import { useAddDroppedFieldToQuery, useFieldDrop } from './fieldDrag';
import FiltersCard from './FiltersCard/FiltersCard';
import { FormatModal } from './FormatModal';
import ParametersCard from './ParametersCard/ParametersCard';
import { PeriodOverPeriodComparisonModal } from './PeriodOverPeriodComparisonModal/PeriodOverPeriodComparisonModal';
import {
    EmptyStateNoColumns,
    NoTableSelected,
} from './ResultsCard/ExplorerResultsNonIdealStates';
import ResultsCard from './ResultsCard/ResultsCard';
import SqlCard from './SqlCard/SqlCard';
import VisualizationCard from './VisualizationCard/VisualizationCard';
import { WriteBackModal } from './WriteBackModal';

const EMPTY_PARAMETER_REFERENCES: string[] = [];

const Explorer: FC<{ hideHeader?: boolean; chartView?: boolean }> = memo(
    ({ hideHeader = false, chartView = false }) => {
        const tableName = useExplorerSelector(selectTableName);
        const dimensions = useExplorerSelector(selectDimensions);
        const metrics = useExplorerSelector(selectMetrics);
        const columnOrder = useExplorerSelector(selectColumnOrder);
        const sorts = useExplorerSelector(selectSorts);
        const metricQuery = useExplorerSelector(selectMetricQuery);
        const hasSelectedFields = useExplorerSelector(selectHasSelectedFields);
        const isEditMode = useExplorerSelector(selectIsEditMode);
        const showQueryBuilder = isEditMode || !chartView;
        const showMinimalChart = chartView && !isEditMode;
        // Authoring a chart type opens the builder modal over the page; the
        // query keeps running underneath so the preview renders against it.
        const isAuthoring = useExplorerSelector(selectIsChartTypeAuthoring);
        const parameterReferencesFromRedux = useExplorerSelector(
            selectParameterReferences,
        );
        const parameters = useExplorerSelector(selectParameters);
        const mergeParameterReferences =
            useMergeSafe()?.parameterReferences ?? EMPTY_PARAMETER_REFERENCES;
        const effectiveParameterReferences = useMemo(
            () =>
                Array.from(
                    new Set([
                        ...(parameterReferencesFromRedux ?? []),
                        ...mergeParameterReferences,
                    ]),
                ),
            [parameterReferencesFromRedux, mergeParameterReferences],
        );

        const savedChart = useExplorerSelector(selectSavedChart);

        const { isOpen: isAdditionalMetricModalOpen } = useExplorerSelector(
            selectAdditionalMetricModal,
        );
        const { isOpen: isFormatModalOpen } =
            useExplorerSelector(selectFormatModal);

        const { isOpen: isPeriodOverPeriodComparisonModalOpen } =
            useExplorerSelector(selectPeriodOverPeriodComparisonModal);

        const dispatch = useExplorerDispatch();

        // A merge's sources and joins live outside the store, where no undo step reaches
        const isMerging = useMergeSafe()?.isMerging ?? false;
        useEffect(() => {
            dispatch(explorerHistoryActions.setSuspended(isMerging));
        }, [isMerging, dispatch]);
        // The empty state takes a first field dropped anywhere on it
        const pickFieldsDrop = useFieldDrop(useAddDroppedFieldToQuery());

        const projectUuid = useProjectUuid();

        const { query, queryResults, validQueryArgs } = useExplorerQuery();
        const queryUuid = query.data?.queryUuid;

        // Screenshot readiness tracking for EXPLORE pages (Slack unfurls).
        // We flip ready only when the rendered chart signals back via
        // onScreenshotReady — the chart-level gate already waits for all
        // rows (setFetchAll) and chart-type-specific work (e.g. map tiles).
        // A container-level gate would race against the chart's own
        // setFetchAll(true) mount effect.
        const hasQueryError = !!query.error || !!queryResults.error;

        const [isScreenshotReady, setIsScreenshotReady] = useState(false);
        const [screenshotErrored, setScreenshotErrored] = useState(false);
        const hasSignaledReady = useRef(false);

        const handleScreenshotReady = useCallback(() => {
            if (hasSignaledReady.current) return;
            hasSignaledReady.current = true;
            setIsScreenshotReady(true);
        }, []);

        const handleScreenshotError = useCallback(() => {
            if (hasSignaledReady.current) return;
            hasSignaledReady.current = true;
            setScreenshotErrored(true);
            setIsScreenshotReady(true);
        }, []);

        const { data: explore } = useExplore(tableName);

        // Fallback: if the query itself errors, no chart mounts and neither
        // onScreenshotReady nor onScreenshotError will fire. Signal ready
        // with error status so the unfurl captures the error state.
        useEffect(() => {
            if (hasSignaledReady.current) return;
            if (!hasQueryError) return;
            hasSignaledReady.current = true;
            setScreenshotErrored(true);
            setIsScreenshotReady(true);
        }, [hasQueryError]);

        const { data: { parameterReferences } = {}, isError } = useCompiledSql({
            enabled: !!tableName,
        });

        const chartVersionForSort = useMemo(
            () => ({
                tableName,
                metricQuery: {
                    dimensions,
                    metrics,
                },
                tableConfig: {
                    columnOrder,
                },
            }),
            [tableName, dimensions, metrics, columnOrder],
        );

        const defaultSort = useDefaultSortField(chartVersionForSort as any);

        // Seed the default sort once per explore; without this guard, clearing
        // all sorts would re-seed and override the user's intent.
        const lastSeededTableRef = useRef<string | null>(null);
        useEffect(() => {
            if (!tableName) return;
            if (lastSeededTableRef.current === tableName) return;
            if (sorts.length === 0 && !defaultSort) return;
            if (sorts.length === 0 && defaultSort) {
                derived(() =>
                    dispatch(explorerActions.setSortFields([defaultSort])),
                );
            }
            lastSeededTableRef.current = tableName;
        }, [tableName, sorts.length, defaultSort, dispatch]);

        useEffect(() => {
            if (isError) {
                // If there's an error, we set the parameter references to an empty array
                dispatch(explorerActions.setParameterReferences([]));
            } else {
                // While there's no parameter references array the request hasn't run, so we set it explicitly to null
                dispatch(
                    explorerActions.setParameterReferences(
                        parameterReferences ?? null,
                    ),
                );
            }
        }, [parameterReferences, dispatch, isError]);

        const { data: projectParameters } = useParameters(
            projectUuid,
            effectiveParameterReferences,
            {
                enabled: effectiveParameterReferences.length > 0,
            },
        );

        const exploreParameterDefinitions = useMemo(() => {
            return getExploreParameterDefinitions(explore);
        }, [explore]);

        // Data defaults show the value the current query ran with; a previous query's request is unknown
        const parameterDefinitions = useMemo(() => {
            const failed = getFailedDataDefault(query.error);
            const definitions = {
                ...(projectParameters ?? {}),
                ...(exploreParameterDefinitions ?? {}),
            };
            if (failed !== null)
                return withExecutedDataDefaults(definitions, [
                    {
                        references: [],
                        usedValues: {},
                        ignoredKeys: [],
                        failedDataDefaults: [failed],
                    },
                ]);
            return withExecutedDataDefaults(
                definitions,
                query.data && !query.isPreviousData
                    ? [
                          {
                              references: query.data.parameterReferences,
                              usedValues: query.data.usedParametersValues,
                              ignoredKeys: Object.keys(
                                  validQueryArgs?.parameters ?? {},
                              ),
                              failedDataDefaults: [],
                          },
                      ]
                    : [],
            );
        }, [
            projectParameters,
            exploreParameterDefinitions,
            query.data,
            query.error,
            query.isPreviousData,
            validQueryArgs,
        ]);

        useEffect(() => {
            dispatch(
                explorerActions.setParameterDefinitions(parameterDefinitions),
            );
        }, [parameterDefinitions, dispatch]);

        // Only user-editable parameters drive the Parameters card. A reserved system
        // variable referenced on its own (no user definition) should not show the card.
        const hasReferencedUserParameters = useMemo(
            () =>
                Object.keys(
                    getReferencedParameterDefinitions(
                        parameterDefinitions,
                        effectiveParameterReferences,
                    ),
                ).length > 0,
            [parameterDefinitions, effectiveParameterReferences],
        );

        // Seed parameter values from virtual view's savedParameterValues
        // when no parameter values have been set yet
        const hasSeededParams = useRef(false);
        useEffect(() => {
            if (
                !hasSeededParams.current &&
                explore?.savedParameterValues &&
                Object.keys(explore.savedParameterValues).length > 0 &&
                Object.keys(parameters).length === 0
            ) {
                hasSeededParams.current = true;
                const savedValues = Object.entries(
                    explore.savedParameterValues,
                );
                derived(() =>
                    savedValues.forEach(([key, value]) => {
                        dispatch(explorerActions.setParameter({ key, value }));
                    }),
                );
            }
        }, [explore, parameters, dispatch]);

        const { data: org } = useOrganization();

        // In fullscreen only the visualization is shown, so it can use the
        // whole viewport
        const { isFullscreen } = useFullscreen();

        // Nothing to filter, chart or query until a table is picked
        const showLanding =
            !tableName &&
            !isEditMode &&
            !chartView &&
            !savedChart &&
            !isAuthoring;

        // One prompt for the whole page until a field is selected
        const showPickFields =
            !hasSelectedFields &&
            showQueryBuilder &&
            !isFullscreen &&
            !isAuthoring;

        return (
            <MetricQueryDataProvider
                tableName={tableName}
                explore={explore}
                metricQuery={metricQuery}
                queryUuid={queryUuid}
                parameters={parameters}
                resolvedTimezone={query.data?.resolvedTimezone}
            >
                <Stack className={classes.stack}>
                    <MergeAutoRun />
                    <ExplorerQueryCostConfirmModal />
                    {!hideHeader &&
                        (isEditMode ? (
                            <ExplorerHeader />
                        ) : (
                            !savedChart && <RefreshDbtButton />
                        ))}

                    {!isFullscreen && showQueryBuilder && <MergeReadOnlyBar />}

                    {!isFullscreen && showQueryBuilder && (
                        <MergeRelationshipCard />
                    )}

                    {!isFullscreen &&
                        showQueryBuilder &&
                        !!tableName &&
                        hasReferencedUserParameters && (
                            <ParametersCard
                                parameterReferences={
                                    effectiveParameterReferences
                                }
                            />
                        )}

                    {showLanding ? (
                        <Group className={classes.landing} justify="center">
                            <NoTableSelected />
                        </Group>
                    ) : (
                        <>
                            {!isFullscreen && showQueryBuilder && (
                                <FiltersCard />
                            )}

                            {/* The card also hosts the authoring modal, which needs
                            its visualization context. The chart itself pauses
                            while the type is authored so it doesn't render twice. */}
                            <VisualizationCard
                                projectUuid={projectUuid}
                                renderVisualization={!isAuthoring}
                                onScreenshotReady={handleScreenshotReady}
                                onScreenshotError={handleScreenshotError}
                                minimal={showMinimalChart}
                            />

                            {!isFullscreen && showQueryBuilder && (
                                <>
                                    <ResultsCard />

                                    <Can
                                        I="manage"
                                        this={subject('Explore', {
                                            organizationUuid:
                                                org?.organizationUuid,
                                            projectUuid,
                                        })}
                                    >
                                        {!!projectUuid && (
                                            <SqlCard
                                                projectUuid={projectUuid}
                                                warehouseConnectionUuid={
                                                    explore?.warehouseConnectionUuid
                                                }
                                            />
                                        )}
                                    </Can>
                                </>
                            )}

                            {showPickFields && (
                                <Group
                                    className={classes.landing}
                                    justify="center"
                                    data-drop-active={
                                        pickFieldsDrop.isOver || undefined
                                    }
                                    {...pickFieldsDrop.dropProps}
                                >
                                    <EmptyStateNoColumns />
                                </Group>
                            )}
                        </>
                    )}
                </Stack>

                {/* These use the metricQueryDataProvider context */}
                <UnderlyingDataModal />
                <DrillDownModal />

                {/* These return safely when unopened */}
                <CustomDimensionModal />
                <WriteBackModal />

                {isAdditionalMetricModalOpen && <CustomMetricModal />}
                {isFormatModalOpen && <FormatModal />}
                {isPeriodOverPeriodComparisonModalOpen && (
                    <PeriodOverPeriodComparisonModal />
                )}

                {/* Screenshot readiness indicator for EXPLORE pages (Slack unfurls) */}
                {isScreenshotReady && (
                    <ScreenshotReadyIndicator
                        tilesTotal={1}
                        tilesReady={screenshotErrored ? 0 : 1}
                        tilesErrored={screenshotErrored ? 1 : 0}
                    />
                )}
            </MetricQueryDataProvider>
        );
    },
);

Explorer.displayName = 'Explorer';

export default Explorer;
