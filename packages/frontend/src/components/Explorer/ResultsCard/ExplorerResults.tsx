import { getItemLabel, getItemMap, isField } from '@lightdash/common';
import { Box, Text } from '@mantine/core';
import { memo, useCallback, useMemo, useState, type FC } from 'react';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import {
    explorerActions,
    selectAdditionalMetrics,
    selectChartConfig,
    selectColumnOrder,
    selectDimensions,
    selectMetrics,
    selectCustomDimensions,
    selectIsEditMode,
    selectParameters,
    selectTableCalculations,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { LiveResultNotices } from '../../../features/externalConnections/liveSources/LiveResultNotices';
import { useMergeSafe } from '../../../features/mergeQuery/context/useMerge';
import { resolveMergeColumnOrder } from '../../../features/mergeQuery/utils/resolveMergeColumnOrder';
import { useColumnTotalsEnabledByDefault } from '../../../hooks/useAsyncCalculateTotal';
import { useColumns } from '../../../hooks/useColumns';
import { useExplore } from '../../../hooks/useExplore';
import { useExplorerQuery } from '../../../hooks/useExplorerQuery';
import { useFormatParameterValues } from '../../../hooks/useFormatParameterValues';
import type {
    useGetReadyQueryResults,
    useInfiniteQueryResults,
} from '../../../hooks/useQueryResults';
import { TrackSection } from '../../../providers/Tracking/TrackingProvider';
import { SectionName } from '../../../types/Events';
import PivotTable from '../../common/PivotTable';
import RunningBar from '../../common/RunningBar';
import Table from '../../common/Table';
import RowsExpansionRetry from '../../SimpleTable/RowsExpansionRetry';
import { useIsResultsStale } from '../useIsResultsStale';
import CellContextMenu from './CellContextMenu';
import ColumnHeaderContextMenu from './ColumnHeaderContextMenu';
import classes from './ExplorerResults.module.css';
import {
    EmptyStateExploreLoading,
    EmptyStateNoColumns,
    EmptyStateNoTableData,
    ExploreLoadingState,
    MissingRequiredParameters,
    NoTableSelected,
} from './ExplorerResultsNonIdealStates';
import { getQueryLoadingStateCopy } from './queryLoadingState';
import { ResultsViewMode } from './types';
import { useGroupedResultsAvailability } from './useGroupedResultsAvailability';
import { usePivotTableData } from './usePivotTableData';

const getQueryStatus = (
    query: ReturnType<typeof useGetReadyQueryResults>,
    queryResults: ReturnType<typeof useInfiniteQueryResults>,
): 'loading' | 'error' | 'idle' | 'success' => {
    const isCreatingQuery = query.isFetching;
    const isFetchingFirstPage = queryResults.isFetchingFirstPage;

    // Don't return queryResults.status because we changed from mutation to query so 'loading' has a different meaning
    if (queryResults.error || query.error) {
        return 'error';
    } else if (isCreatingQuery || isFetchingFirstPage) {
        return 'loading';
    } else if (!query.data) {
        return 'idle';
    } else if (query.status === 'success') {
        return 'success';
    } else {
        return 'error';
    }
};

type ExplorerResultsProps = {
    viewMode: ResultsViewMode;
};

export const ExplorerResults = memo(({ viewMode }: ExplorerResultsProps) => {
    const getUiString = useUiStrings();
    const dispatch = useExplorerDispatch();
    const columns = useColumns();
    const isEditMode = useExplorerSelector(selectIsEditMode);
    const activeTableName = useExplorerSelector(selectTableName);
    const additionalMetrics = useExplorerSelector(selectAdditionalMetrics);
    const tableCalculations = useExplorerSelector(selectTableCalculations);
    const customDimensions = useExplorerSelector(selectCustomDimensions);
    const stateParameters = useExplorerSelector(selectParameters);

    // Get chart config for column properties
    const chartConfig = useExplorerSelector(selectChartConfig);
    const columnProperties =
        chartConfig.type === 'table' && chartConfig.config?.columns
            ? chartConfig.config.columns
            : undefined;

    const merge = useMergeSafe();
    const mergeResults = merge?.mergeResults ?? null;

    // Get query state from new hook
    const {
        query,
        queryResults,
        unpivotedQuery,
        unpivotedQueryResults,
        unpivotedEnabled,
        missingRequiredParameters,
        projectUuid,
    } = useExplorerQuery();
    const parameters = useFormatParameterValues(
        stateParameters,
        (mergeResults?.results ?? queryResults).resolvedDateRanges,
    );

    // Hide the totals footer entirely when the `column_totals` project
    // default disables totals for the results table
    const totalsEnabledByDefault = useColumnTotalsEnabledByDefault(projectUuid);

    const isStale = useIsResultsStale();
    const dimensions = useExplorerSelector(selectDimensions);
    const metrics = useExplorerSelector(selectMetrics);
    const explorerColumnOrder = useExplorerSelector(selectColumnOrder);
    const resultsColumnOrder = mergeResults
        ? resolveMergeColumnOrder(mergeResults.columnOrder, explorerColumnOrder)
        : explorerColumnOrder;
    const columnLimit =
        chartConfig.type === 'cartesian' && chartConfig.config
            ? chartConfig.config.columnLimit
            : undefined;

    // Check if grouped view is available
    const { hasPivotColumns: hasPivotConfig, canShowGroupedResults } =
        useGroupedResultsAvailability();

    const resultsData = useMemo(() => {
        // A configured merge is the explorer's result, so the table reads it
        // instead of the query it was built from.
        if (mergeResults) {
            const unpivotedRunError = merge?.unpivotedRunError;
            const unpivotedRunErrors = merge?.unpivotedRunErrors ?? [];
            if (unpivotedRunError || unpivotedRunErrors.length > 0) {
                return {
                    rows: [],
                    totalResults: 0,
                    isFetchingRows: false,
                    fetchMoreRows: () => {},
                    status: 'error' as const,
                    apiError:
                        unpivotedRunError ??
                        ({
                            status: 'error',
                            error: {
                                name: 'Error',
                                statusCode: 400,
                                message: unpivotedRunErrors
                                    .map((error) => error.message)
                                    .join(' '),
                                data: {},
                            },
                        } as const),
                    queryStatus: undefined,
                };
            }
            const rawResults =
                mergeResults.unpivotedResults ?? mergeResults.results;
            return {
                rows: rawResults.rows,
                totalResults: rawResults.totalResults,
                isFetchingRows: rawResults.isFetchingRows && !rawResults.error,
                fetchMoreRows: rawResults.fetchMoreRows,
                status: rawResults.error
                    ? ('error' as const)
                    : ('success' as const),
                apiError: rawResults.error ?? undefined,
                queryStatus: rawResults.queryStatus,
            };
        }

        if (
            merge?.isMerging &&
            (merge.runError || merge.runErrors.length > 0)
        ) {
            return {
                rows: [],
                totalResults: 0,
                isFetchingRows: false,
                fetchMoreRows: () => {},
                status: 'error' as const,
                apiError:
                    merge.runError ??
                    ({
                        status: 'error',
                        error: {
                            name: 'Error',
                            statusCode: 400,
                            message: merge.runErrors
                                .map((error) => error.message)
                                .join(' '),
                            data: {},
                        },
                    } as const),
                queryStatus: undefined,
            };
        }

        if (merge?.isMerging && (merge.isRunning || merge.wasRestored)) {
            return {
                rows: [],
                totalResults: undefined,
                isFetchingRows: true,
                fetchMoreRows: () => {},
                status: 'loading' as const,
                apiError: undefined,
                queryStatus: undefined,
            };
        }

        const hasUnpivotedQuery = !!unpivotedQuery?.data?.queryUuid;

        // Check if we need unpivoted data (regardless of whether it's ready)
        const needsUnpivotedData = hasPivotConfig && unpivotedEnabled;

        // Only use unpivoted data when it's ready
        const shouldUseUnpivotedData = needsUnpivotedData && hasUnpivotedQuery;

        // When we need unpivoted data but it's not ready yet,
        // show loading state instead of falling back to pivoted main query data.
        // The main query has a different row structure (pivoted) that would cause
        // the first column to show "-" because the pivot dimension key is missing.
        if (needsUnpivotedData && !hasUnpivotedQuery) {
            // If the create-query call itself failed (e.g. table calculation
            // references an unknown field), neither query will ever produce a
            // queryUuid. Surface the error instead of waiting forever.
            const createQueryError = query.error ?? unpivotedQuery.error;
            if (createQueryError) {
                return {
                    rows: [],
                    totalResults: undefined,
                    isFetchingRows: false,
                    fetchMoreRows: () => {},
                    status: 'error' as const,
                    apiError: createQueryError,
                    queryStatus: unpivotedQueryResults.queryStatus,
                };
            }
            return {
                rows: [],
                totalResults: undefined,
                isFetchingRows: true,
                fetchMoreRows: () => {},
                status: 'loading' as const,
                apiError: undefined,
                queryStatus: unpivotedQueryResults.queryStatus,
            };
        }

        if (shouldUseUnpivotedData) {
            return {
                rows: unpivotedQueryResults.rows,
                totalResults: unpivotedQueryResults.totalResults,
                isFetchingRows:
                    unpivotedQueryResults.isFetchingRows &&
                    !unpivotedQueryResults.error,
                fetchMoreRows: unpivotedQueryResults.fetchMoreRows,
                status: getQueryStatus(unpivotedQuery, unpivotedQueryResults),
                apiError: unpivotedQuery.error ?? unpivotedQueryResults.error,
                queryStatus: unpivotedQueryResults.queryStatus,
                rowsExpansionError: unpivotedQueryResults.rowsExpansionError,
                retryFetchRows: unpivotedQueryResults.retryFetchRows,
            };
        }

        const finalStatus = getQueryStatus(query, queryResults);
        const result = {
            rows: queryResults.rows,
            totalResults: queryResults.totalResults,
            isFetchingRows: queryResults.isFetchingRows && !queryResults.error,
            fetchMoreRows: queryResults.fetchMoreRows,
            status: finalStatus,
            apiError: query.error ?? queryResults.error,
            queryStatus: queryResults.queryStatus,
            rowsExpansionError: queryResults.rowsExpansionError,
            retryFetchRows: queryResults.retryFetchRows,
        };

        return result;
    }, [
        mergeResults,
        merge?.isMerging,
        merge?.isRunning,
        merge?.wasRestored,
        merge?.runError,
        merge?.runErrors,
        merge?.unpivotedRunError,
        merge?.unpivotedRunErrors,
        unpivotedQuery,
        hasPivotConfig,
        unpivotedEnabled,
        query,
        queryResults,
        unpivotedQueryResults,
    ]);

    const {
        rows,
        totalResults: totalRows,
        isFetchingRows,
        fetchMoreRows,
        status,
        apiError,
        queryStatus,
        rowsExpansionError,
        retryFetchRows,
    } = resultsData;

    // Grouped results data - uses the main query which has pivoted data when backend pivoting is enabled
    const groupedResultsData = useMemo(() => {
        if (!canShowGroupedResults) {
            return null;
        }

        if (mergeResults) {
            return {
                rows: mergeResults.results.rows,
                totalResults: mergeResults.results.totalResults,
                isFetchingRows:
                    mergeResults.results.isFetchingRows &&
                    !mergeResults.results.error,
                fetchMoreRows: mergeResults.results.fetchMoreRows,
                status: mergeResults.results.error
                    ? ('error' as const)
                    : ('success' as const),
                apiError: mergeResults.results.error ?? undefined,
                pivotDetails: mergeResults.results.pivotDetails,
            };
        }

        const finalStatus = getQueryStatus(query, queryResults);
        return {
            rows: queryResults.rows,
            totalResults: queryResults.totalResults,
            isFetchingRows: queryResults.isFetchingRows && !queryResults.error,
            fetchMoreRows: queryResults.fetchMoreRows,
            status: finalStatus,
            apiError: query.error ?? queryResults.error,
            pivotDetails: queryResults.pivotDetails,
        };
    }, [canShowGroupedResults, mergeResults, query, queryResults]);

    const handleColumnOrderChange = useCallback(
        (order: string[]) => {
            dispatch(explorerActions.setColumnOrder(order));
        },
        [dispatch],
    );

    const handleColumnRemove = useCallback(
        (fieldId: string) => {
            dispatch(explorerActions.removeField(fieldId));
        },
        [dispatch],
    );

    const { data: exploreData, isInitialLoading: isExploreLoading } =
        useExplore(activeTableName, {
            refetchOnMount: false,
        });
    const itemsMap = useMemo(() => {
        if (mergeResults) return mergeResults.fields;
        return exploreData
            ? getItemMap(
                  exploreData,
                  additionalMetrics,
                  tableCalculations,
                  customDimensions,
              )
            : undefined;
    }, [
        mergeResults,
        exploreData,
        additionalMetrics,
        tableCalculations,
        customDimensions,
    ]);

    // Field helper functions for PivotTable
    const getField = useCallback(
        (fieldId: string) => (itemsMap ? itemsMap[fieldId] : undefined),
        [itemsMap],
    );

    const getFieldLabel = useCallback(
        (fieldId: string | null | undefined) => {
            if (!fieldId) return undefined;

            // Check for custom label override from column properties first
            const customLabel = columnProperties?.[fieldId]?.name;
            if (customLabel) return customLabel;

            // Fall back to default label from itemsMap
            if (!itemsMap || !(fieldId in itemsMap)) return undefined;

            const item = itemsMap[fieldId];
            if (isField(item)) {
                return item.label;
            }
            return getItemLabel(item);
        },
        [itemsMap, columnProperties],
    );

    // Hidden field IDs from chart config, split by kind. Dims drop out of
    // pivot headers / row index; metrics drop out of data columns. Both ship
    // to the pivot reducer worker so the user's "Hide column" toggle takes
    // effect without waiting for a new query.
    const queryDimensions =
        mergeResults?.metricQuery.dimensions ??
        query.data?.metricQuery?.dimensions;
    const { hiddenDimensionFieldIds, hiddenMetricFieldIds } = useMemo(() => {
        if (!columnProperties) {
            return {
                hiddenDimensionFieldIds: undefined,
                hiddenMetricFieldIds: undefined,
            };
        }
        const dimensionSet = new Set(queryDimensions ?? []);
        const hiddenDims: string[] = [];
        const hiddenMets: string[] = [];
        for (const [fieldId, props] of Object.entries(columnProperties)) {
            if (props.visible === false) {
                if (dimensionSet.has(fieldId)) {
                    hiddenDims.push(fieldId);
                } else {
                    hiddenMets.push(fieldId);
                }
            }
        }
        return {
            hiddenDimensionFieldIds: hiddenDims,
            hiddenMetricFieldIds: hiddenMets,
        };
    }, [columnProperties, queryDimensions]);

    // Convert pivoted query results to PivotData format for PivotTable
    // Only process when user is actually viewing grouped results
    const pivotTableQuery = usePivotTableData({
        enabled: canShowGroupedResults && viewMode === ResultsViewMode.GROUPED,
        rows: groupedResultsData?.rows ?? [],
        pivotDetails: groupedResultsData?.pivotDetails,
        columnOrder: resultsColumnOrder,
        getField,
        getFieldLabel,
        columnLimit,
        parameters,
        hiddenDimensionFieldIds,
        hiddenMetricFieldIds,
    });

    const cellContextMenu = useCallback(
        (props: any) => (
            <CellContextMenu
                isEditMode={isEditMode}
                {...props}
                itemsMap={itemsMap}
            />
        ),
        [isEditMode, itemsMap],
    );

    const IdleState: FC = useCallback(() => {
        const description =
            dimensions.length <= 0 ? (
                <>
                    Pick one or more{' '}
                    <Text span c="blue.9" fw="bold">
                        dimensions
                    </Text>{' '}
                    to split your selected metrics by.
                </>
            ) : metrics.length <= 0 ? (
                <>
                    Pick a{' '}
                    <Text span c="yellow.9" fw="bold">
                        metric
                    </Text>{' '}
                    to make calculations across your selected dimensions.
                </>
            ) : (
                <>
                    Run query to view your results and visualize them as a
                    chart.
                </>
            );

        return <EmptyStateNoTableData description={description} />;
    }, [dimensions.length, metrics.length]);

    const pagination = useMemo(
        () => ({
            show: true,
            // The Results heading already shows the row count
            showResultsTotal: false,
        }),
        [],
    );
    const footer = useMemo(
        () => ({
            show: totalsEnabledByDefault,
        }),
        [totalsEnabledByDefault],
    );

    // The last settled rows stay on screen, dimmed, while a re-run is in flight
    const [settled, setSettled] = useState<{
        tableName: string;
        rows: typeof rows;
        columns: typeof columns;
        columnOrder: typeof resultsColumnOrder;
        totalRows: typeof totalRows;
    } | null>(null);
    if (
        status === 'success' &&
        activeTableName &&
        rows &&
        rows.length > 0 &&
        settled?.rows !== rows
    ) {
        setSettled({
            tableName: activeTableName,
            rows,
            columns,
            columnOrder: resultsColumnOrder,
            totalRows,
        });
    }
    const previous =
        status === 'loading' && settled?.tableName === activeTableName
            ? settled
            : null;

    if (!activeTableName) return <NoTableSelected />;

    if (columns.length === 0) return <EmptyStateNoColumns />;

    if (isExploreLoading) return <EmptyStateExploreLoading />;

    if (missingRequiredParameters && missingRequiredParameters.length > 0)
        return (
            <MissingRequiredParameters
                missingRequiredParameters={missingRequiredParameters}
            />
        );

    const showGroupedView =
        viewMode === ResultsViewMode.GROUPED && groupedResultsData;

    // Render grouped view content
    const renderGroupedView = () => {
        // Surface query errors (e.g. table calculation references an unknown
        // field) before any loading checks, so the user isn't stuck on a
        // spinner when the query will never produce results.
        if (groupedResultsData?.apiError) {
            return (
                <Text c="red" ta="center">
                    {groupedResultsData.apiError.error?.message ||
                        'Error loading grouped results'}
                </Text>
            );
        }

        if (pivotTableQuery.isLoading || groupedResultsData?.isFetchingRows) {
            return (
                <Box mih={200}>
                    <RunningBar
                        label={getUiString('explorer.loadingChartResults')}
                    />
                </Box>
            );
        }

        if (pivotTableQuery.error) {
            return (
                <Text c="red" ta="center">
                    Error loading grouped results:{' '}
                    {pivotTableQuery.error.message}
                </Text>
            );
        }

        if (!pivotTableQuery.data) {
            return <IdleState />;
        }

        return (
            <PivotTable
                data={pivotTableQuery.data}
                conditionalFormattings={[]}
                minMaxMap={undefined}
                hideRowNumbers={false}
                getFieldLabel={getFieldLabel}
                getField={getField}
                showSubtotals={false}
                isMinimal={false}
                parameters={parameters}
            />
        );
    };

    return (
        <TrackSection name={SectionName.RESULTS_TABLE}>
            <Box
                className={classes.results}
                data-stale={isStale || undefined}
                mod={{ running: !!previous, grouped: showGroupedView }}
                data-testid="results-table-container"
                // Walkthrough result marker for manage:Explore: the rows a
                // query of one's own returned.
                data-tour-scope="manage:Explore"
                data-tour-step="1"
                data-tour-route="/projects/:projectUuid/tables/:tableName"
                data-tour-label="A query is a table, a metric and a dimension"
                data-tour-docs="get-started/explore-your-data.mdx#3-run-your-own-query:1"
                data-tour-return="none"
                data-tour-resultdocs="explore/explore-view.mdx#the-explore-page:li4"
            >
                {status === 'success' && !previous && !mergeResults && (
                    <LiveResultNotices
                        notices={queryResults.metadata?.liveResultNotices}
                    />
                )}
                {status === 'loading' && !showGroupedView && (
                    <RunningBar
                        label={getQueryLoadingStateCopy(queryStatus).title}
                    />
                )}
                {showGroupedView ? (
                    // Grouped results view - shows pivoted data with hierarchical headers
                    // Match approximate height of the paginated results table
                    <Box mih={300} mah={450} className={classes.groupedView}>
                        {renderGroupedView()}
                    </Box>
                ) : (
                    // Regular results view - shows unpivoted data
                    <Table
                        exploreResults
                        status={previous ? 'success' : status}
                        errorDetail={apiError?.error}
                        data={previous?.rows ?? rows ?? []}
                        totalRowsCount={
                            (previous ? previous.totalRows : totalRows) || 0
                        }
                        isFetchingRows={isFetchingRows}
                        fetchMoreRows={fetchMoreRows}
                        columns={previous?.columns ?? columns}
                        columnOrder={
                            previous?.columnOrder ?? resultsColumnOrder
                        }
                        onColumnOrderChange={handleColumnOrderChange}
                        onColumnRemove={
                            isEditMode ? handleColumnRemove : undefined
                        }
                        cellContextMenu={cellContextMenu}
                        headerContextMenu={
                            isEditMode ? ColumnHeaderContextMenu : undefined
                        }
                        loadingState={() => (
                            <ExploreLoadingState queryStatus={queryStatus} />
                        )}
                        idleState={IdleState}
                        pagination={pagination}
                        footer={footer}
                        showSubtotals={false}
                        columnProperties={columnProperties}
                        notice={
                            !previous &&
                            rowsExpansionError &&
                            retryFetchRows ? (
                                <RowsExpansionRetry onRetry={retryFetchRows} />
                            ) : undefined
                        }
                    />
                )}
            </Box>
        </TrackSection>
    );
});
