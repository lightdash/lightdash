import { assertUnreachable } from '@lightdash/common';
import { Box, Flex, Text, Button } from '@mantine/core';
import { IconAlertCircle, IconRefresh } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, type FC } from 'react';
import {
    isChunkLoadError,
    triggerChunkErrorReload,
} from '../../features/chunkErrorHandler';
import { tableNeedsAllRows } from '../../hooks/resultsFirstPage';
import { computeLimitedRowCount, sliceRows } from '../../utils/sliceRows';
import { TableIcon } from '../common/ContentIcons';
import LoadingChart from '../common/LoadingChart';
import PivotTable from '../common/PivotTable';
import { type ColumnWidthSource } from '../common/PivotTable/columnWidthSource';
import SuboptimalState from '../common/SuboptimalState/SuboptimalState';
import Table from '../common/Table';
import { ResultCount } from '../common/Table/TablePagination';
import {
    type CellContextMenuProps,
    type HeaderProps,
} from '../common/Table/types';
import { isTableVisualizationConfig } from '../LightdashVisualization/types';
import {
    useVisualizationConfig,
    useVisualizationInputs,
} from '../LightdashVisualization/useVisualizationContext';
import CellContextMenu from './CellContextMenu';
import DashboardCellContextMenu from './DashboardCellContextMenu';
import DashboardHeaderContextMenu from './DashboardHeaderContextMenu';
import ExplorerPivotTable from './ExplorerPivotTable';
import MinimalCellContextMenu from './MinimalCellContextMenu';
import PivotRerunState from './PivotRerunState';
import RowsExpansionRetry from './RowsExpansionRetry';

const noop = () => undefined;

type SimpleTableProps = {
    isDashboard: boolean;
    tileUuid?: string;
    className?: string;
    $shouldExpand?: boolean;
    minimal?: boolean;
    onScreenshotReady?: () => void;
    onScreenshotError?: () => void;
    enableContextMenu?: boolean;
    /** Edge to edge: no padding, side borders or radius. */
    flush?: boolean;
};

const SimpleTable: FC<SimpleTableProps> = ({
    isDashboard,
    tileUuid,
    className,
    $shouldExpand,
    minimal = false,
    onScreenshotReady,
    onScreenshotError,
    enableContextMenu = true,
    flush = false,
    ...rest
}) => {
    const {
        columnOrder,
        itemsMap,
        resultsData,
        isLoading,
        isEditMode,
        parameters,
        hasExplorerStore,
    } = useVisualizationInputs();
    const visualizationConfig = useVisualizationConfig();

    const hasSignaledScreenshotReady = useRef(false);

    const rowLimit = isTableVisualizationConfig(visualizationConfig)
        ? visualizationConfig.chartConfig.rowLimit
        : undefined;

    const shouldPaginateResults = useMemo(() => {
        if (!resultsData || !isTableVisualizationConfig(visualizationConfig))
            return true;
        const { showSubtotals, pivotTableData } =
            visualizationConfig.chartConfig;
        return (
            !tableNeedsAllRows({ showSubtotals, rowLimit }) &&
            !pivotTableData?.data
        );
    }, [rowLimit, resultsData, visualizationConfig]);

    const loadResultsStatus = useMemo(() => {
        if (!resultsData) {
            return 'loading';
        }

        if (
            !isLoading &&
            resultsData.rows.length === 0 &&
            !resultsData.hasFetchedAllRows
        ) {
            return 'idle';
        }

        // When paginated, it's success as soon as there are rows
        // When not paginated, it's success as soon as all rows have been fetched
        const isSuccess = shouldPaginateResults
            ? resultsData.rows.length > 0 || resultsData.hasFetchedAllRows
            : resultsData.hasFetchedAllRows;

        return isSuccess ? 'success' : 'loading';
    }, [resultsData, shouldPaginateResults, isLoading]);

    useEffect(() => {
        if (hasSignaledScreenshotReady.current) return;
        if (!onScreenshotReady && !onScreenshotError) return;
        if (!isTableVisualizationConfig(visualizationConfig)) return;

        const {
            pivotTableData,
            rendersPivotTable,
            isCalculatingColumnTotals,
            isCalculatingRowTotals,
            isCalculatingRowSubtotals,
            isCalculatingGrandTotals,
            isCalculatingSubtotals,
        } = visualizationConfig.chartConfig;
        const isCalculatingAnyTotals =
            isCalculatingColumnTotals ||
            isCalculatingRowTotals ||
            isCalculatingRowSubtotals ||
            isCalculatingGrandTotals ||
            isCalculatingSubtotals;

        if (pivotTableData.error || resultsData?.rowsExpansionError) {
            onScreenshotError?.();
            hasSignaledScreenshotReady.current = true;
            return;
        }

        // Pivot and flat tables both show total cells as skeletons while totals load.
        if (isCalculatingAnyTotals) {
            return;
        }

        if (rendersPivotTable) {
            if (pivotTableData.data && resultsData?.hasFetchedAllRows) {
                onScreenshotReady?.();
                hasSignaledScreenshotReady.current = true;
            }
            return;
        }

        if (resultsData?.isExpandingFirstPage) return;

        // Signal ready for both success and idle (idle = no data to fetch)
        if (loadResultsStatus === 'success' || loadResultsStatus === 'idle') {
            onScreenshotReady?.();
            hasSignaledScreenshotReady.current = true;
        }
    }, [
        visualizationConfig,
        loadResultsStatus,
        resultsData?.hasFetchedAllRows,
        resultsData?.isExpandingFirstPage,
        resultsData?.rowsExpansionError,
        onScreenshotReady,
        onScreenshotError,
    ]);

    const showColumnCalculation = useMemo(() => {
        if (!isTableVisualizationConfig(visualizationConfig)) {
            return undefined;
        }

        return visualizationConfig.chartConfig.showColumnCalculation;
    }, [visualizationConfig]);

    const pagination = useMemo(() => {
        return {
            show: showColumnCalculation,
        };
    }, [showColumnCalculation]);

    const headerContextMenu = useCallback<
        FC<React.PropsWithChildren<HeaderProps>>
    >(
        (props) => {
            if (isDashboard && tileUuid)
                return (
                    <DashboardHeaderContextMenu
                        {...props}
                        tileUuid={tileUuid}
                    />
                );
            return null;
        },
        [isDashboard, tileUuid],
    );

    const cellContextMenu = useCallback<
        FC<React.PropsWithChildren<CellContextMenuProps>>
    >(
        (props) => {
            if (minimal) {
                return <MinimalCellContextMenu {...props} />;
            }
            if (isDashboard && tileUuid) {
                return (
                    <DashboardCellContextMenu {...props} itemsMap={itemsMap} />
                );
            }
            return <CellContextMenu {...props} />;
        },
        [isDashboard, itemsMap, minimal, tileUuid],
    );

    const DashboardEmptyState = useCallback(() => {
        return (
            <SuboptimalState
                icon={TableIcon}
                title="No results"
                description="This query ran successfully but returned no results"
            />
        );
    }, []);

    useEffect(() => {
        if (shouldPaginateResults) return;

        // Load all the rows
        resultsData?.setFetchAll(true);
    }, [shouldPaginateResults, resultsData]);

    const tableColumns = useMemo(() => {
        return isTableVisualizationConfig(visualizationConfig)
            ? visualizationConfig.chartConfig.columns
            : [];
    }, [visualizationConfig]);

    const slicedRows = useMemo(
        () => sliceRows(resultsData?.rows || [], rowLimit),
        [resultsData?.rows, rowLimit],
    );

    const totalRowsCount = useMemo(
        () => computeLimitedRowCount(resultsData?.totalResults || 0, rowLimit),
        [resultsData?.totalResults, rowLimit],
    );

    if (!isTableVisualizationConfig(visualizationConfig)) return null;

    const {
        conditionalFormattings,
        minMaxMap,
        hideRowNumbers,
        pivotTableData,
        isPivotTableEnabled,
        isPivotResultStale,
        getFieldLabel,
        getField,
        showResultsTotal,
        showSubtotals,
        showSubtotalsExpanded,
        showRowGrouping,
        updateColumnProperty,
        setMetricLabelColumnWidth,
        metricLabelColumnWidth,
        columnTotalsError,
        rowTotalsError,
        grandTotalsError,
        columnSubtotalsError,
        rowSubtotalsError,
        isCalculatingColumnTotals,
        isCalculatingRowTotals,
        isCalculatingRowSubtotals,
        isCalculatingGrandTotals,
        isCalculatingSubtotals,
    } = visualizationConfig.chartConfig;

    const canResizeColumns = !isDashboard && isEditMode !== false;
    const onColumnWidthChange = canResizeColumns
        ? (fieldId: string, width: number) => {
              updateColumnProperty(fieldId, { width });
          }
        : undefined;
    const onPivotColumnWidthChange = canResizeColumns
        ? (source: ColumnWidthSource, width: number) => {
              switch (source.kind) {
                  case 'field':
                      return updateColumnProperty(source.fieldId, { width });
                  case 'metricLabel':
                      return setMetricLabelColumnWidth(width);
                  default:
                      return assertUnreachable(
                          source,
                          'Unknown column width source',
                      );
              }
          }
        : undefined;

    if (pivotTableData.error) {
        const isWorkerFetchError = isChunkLoadError(pivotTableData.error);
        if (isWorkerFetchError) {
            return (
                <SuboptimalState
                    icon={IconAlertCircle}
                    title="Application update required"
                    description={
                        <Box>
                            <Text mb="xs">
                                Refresh your browser to load the latest version
                                and display this visualization correctly.
                            </Text>
                            <Text size="sm" c="dimmed">
                                If this persists after refreshing, contact
                                support.
                            </Text>
                        </Box>
                    }
                    action={
                        <Button
                            variant="default"
                            size={'xs'}
                            leftSection={<IconRefresh size={16} />}
                            onClick={triggerChunkErrorReload}
                        >
                            Refresh page
                        </Button>
                    }
                />
            );
        }
        return (
            <SuboptimalState
                title="Results not available"
                description={pivotTableData.error}
                icon={IconAlertCircle}
            />
        );
    }

    // Pivot is configured but the current results weren't computed with the same
    // pivot dimensions (pivot just added, or config changed without re-running).
    // Prompt a re-run in the editor instead of an empty/stale table.
    if (
        isPivotTableEnabled &&
        isPivotResultStale &&
        !isDashboard &&
        isEditMode &&
        !isLoading
    ) {
        return <PivotRerunState />;
    }

    if (
        !shouldPaginateResults &&
        resultsData?.rowsExpansionError &&
        resultsData.retryFetchRows
    ) {
        return (
            <SuboptimalState
                icon={IconAlertCircle}
                title="The rest of the rows did not load"
                description="This table needs every row to show its results."
                action={
                    <Button
                        variant="default"
                        size="xs"
                        leftSection={<IconRefresh size={16} />}
                        onClick={resultsData.retryFetchRows}
                    >
                        Retry
                    </Button>
                }
            />
        );
    }

    if (pivotTableData.loading || pivotTableData.data) {
        return (
            <Box
                p={isDashboard ? 0 : 'xs'}
                pb={showResultsTotal ? 'xxl' : 'xl'}
                miw="100%"
                h="100%"
            >
                {pivotTableData.data && resultsData?.hasFetchedAllRows ? (
                    <>
                        {hasExplorerStore && !isDashboard ? (
                            <ExplorerPivotTable
                                className={className}
                                data={pivotTableData.data}
                                isMinimal={minimal}
                                enableContextMenu={enableContextMenu}
                                isDashboard={isDashboard}
                                conditionalFormattings={conditionalFormattings}
                                minMaxMap={minMaxMap}
                                getFieldLabel={getFieldLabel}
                                getField={getField}
                                hideRowNumbers={hideRowNumbers}
                                showSubtotals={showSubtotals}
                                showSubtotalsExpanded={showSubtotalsExpanded}
                                showRowGrouping={showRowGrouping}
                                columnProperties={
                                    visualizationConfig.chartConfig
                                        .columnProperties
                                }
                                metricLabelColumnWidth={metricLabelColumnWidth}
                                onColumnWidthChange={onPivotColumnWidthChange}
                                parameters={parameters}
                                isColumnTotalsLoading={
                                    isCalculatingColumnTotals
                                }
                                columnTotalsError={columnTotalsError}
                                rowTotalsError={rowTotalsError}
                                grandTotalsError={grandTotalsError}
                                columnSubtotalsError={columnSubtotalsError}
                                rowSubtotalsError={rowSubtotalsError}
                                isRowTotalsLoading={isCalculatingRowTotals}
                                isRowSubtotalsLoading={
                                    isCalculatingRowSubtotals
                                }
                                isGrandTotalsLoading={isCalculatingGrandTotals}
                                isSubtotalsLoading={isCalculatingSubtotals}
                                {...rest}
                            />
                        ) : (
                            <PivotTable
                                className={className}
                                data={pivotTableData.data}
                                isMinimal={minimal}
                                enableContextMenu={enableContextMenu}
                                isDashboard={isDashboard}
                                conditionalFormattings={conditionalFormattings}
                                minMaxMap={minMaxMap}
                                getFieldLabel={getFieldLabel}
                                getField={getField}
                                hideRowNumbers={hideRowNumbers}
                                showSubtotals={showSubtotals}
                                showSubtotalsExpanded={showSubtotalsExpanded}
                                showRowGrouping={showRowGrouping}
                                columnProperties={
                                    visualizationConfig.chartConfig
                                        .columnProperties
                                }
                                metricLabelColumnWidth={metricLabelColumnWidth}
                                onColumnWidthChange={onPivotColumnWidthChange}
                                parameters={parameters}
                                isColumnTotalsLoading={
                                    isCalculatingColumnTotals
                                }
                                columnTotalsError={columnTotalsError}
                                rowTotalsError={rowTotalsError}
                                grandTotalsError={grandTotalsError}
                                columnSubtotalsError={columnSubtotalsError}
                                rowSubtotalsError={rowSubtotalsError}
                                isRowTotalsLoading={isCalculatingRowTotals}
                                isRowSubtotalsLoading={
                                    isCalculatingRowSubtotals
                                }
                                isGrandTotalsLoading={isCalculatingGrandTotals}
                                isSubtotalsLoading={isCalculatingSubtotals}
                                {...rest}
                            />
                        )}
                        {showResultsTotal && (
                            <Flex
                                justify="flex-end"
                                pt="xxs"
                                px={isDashboard ? 'xs' : 0}
                                align="center"
                            >
                                <ResultCount
                                    count={pivotTableData.data.rowsCount}
                                />
                            </Flex>
                        )}
                    </>
                ) : (
                    <LoadingChart />
                )}
            </Box>
        );
    }

    return (
        <Box
            p={isDashboard || flush ? 0 : 'xs'}
            pb={flush ? 0 : 'md'}
            miw="100%"
            h="100%"
        >
            <Table
                isDashboard={isDashboard || flush}
                minimal={minimal}
                $shouldExpand={$shouldExpand}
                className={className}
                status={loadResultsStatus}
                data={slicedRows}
                totalRowsCount={totalRowsCount}
                isFetchingRows={!!resultsData?.isFetchingRows}
                loadingState={() => <LoadingChart />}
                emptyState={isDashboard ? DashboardEmptyState : undefined}
                fetchMoreRows={resultsData?.fetchMoreRows || noop}
                columns={tableColumns}
                columnOrder={columnOrder}
                hideRowNumbers={hideRowNumbers}
                showColumnCalculation={showColumnCalculation}
                showSubtotals={showSubtotals}
                showSubtotalsExpanded={showSubtotalsExpanded}
                showRowGrouping={showRowGrouping}
                conditionalFormattings={conditionalFormattings}
                minMaxMap={minMaxMap}
                onColumnWidthChange={onColumnWidthChange}
                columnProperties={
                    visualizationConfig.chartConfig.columnProperties
                }
                footer={pagination}
                headerContextMenu={
                    enableContextMenu ? headerContextMenu : undefined
                }
                cellContextMenu={
                    enableContextMenu ? cellContextMenu : undefined
                }
                pagination={{ showResultsTotal }}
                notice={
                    resultsData?.rowsExpansionError &&
                    resultsData.retryFetchRows ? (
                        <RowsExpansionRetry
                            onRetry={resultsData.retryFetchRows}
                        />
                    ) : undefined
                }
                {...rest}
            />
        </Box>
    );
};

export default SimpleTable;
