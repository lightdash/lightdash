import {
    ConditionalFormattingColorApplyTo,
    FieldType,
    formatItemValue,
    getConditionalFormattingColor,
    getConditionalFormattingConfig,
    getConditionalFormattingDescription,
    getConditionalFormattingTextStyle,
    getRowConditionalFormattingColor,
    getRowConditionalFormattingConfig,
    getItemId,
    getPivotRowContextKey,
    isDimension,
    isField,
    isHexCodeColor,
    isNumericItem,
    type ColumnProperties,
    type ConditionalFormattingColorRange,
    type ConditionalFormattingConfig,
    type ConditionalFormattingMinMax,
    type ConditionalFormattingMinMaxMap,
    type ConditionalFormattingRowFields,
    type ItemsMap,
    type ParametersValuesMap,
    type PivotData,
    type ResultRow,
    type ResultValue,
    type SortField,
} from '@lightdash/common';
import {
    Box,
    Group,
    Menu,
    Skeleton,
    type BoxProps,
    Text,
    Button,
    useComputedColorScheme,
} from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import {
    createCell,
    flexRender,
    getCoreRowModel,
    getExpandedRowModel,
    useReactTable,
    type Cell,
    type ExpandedState,
    type GroupingState,
    type Row,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { isEqual, last } from 'es-toolkit/compat';
import { readableColor } from 'polished';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
} from 'react';
import {
    findMatchingSubtotal,
    getGroupingValuesAndSubtotalKey,
    getRowSubtotalValue,
    getSubtotalValueFromGroup,
} from '../../../hooks/tableVisualization/getDataAndColumns';
import {
    formatCellContent,
    getFormattedValueCell,
} from '../../../hooks/useColumns';
import { canHaveWarehouseTotal } from '../../../utils/canHaveWarehouseTotal';
import {
    getColorFromRange,
    transformColorsForDarkMode,
} from '../../../utils/colorUtils';
import {
    getMetricLabelHeaderRowIndex,
    getPivotColumnIdentities,
} from '../../../utils/pivotColumnIdentity';
import { getSortIcon } from '../../../utils/sortUtils';
import { buildTemplatedUrlRowContext } from '../../Explorer/ResultsCard/templatedUrlRowContext';
import { getConditionalRuleLabelFromItem } from '../Filters/FilterInputs/utils';
import Table from '../LightTable';
import { CELL_HEIGHT } from '../LightTable/constants';
import MantineIcon from '../MantineIcon';
import { ColumnWindowColGroup } from '../Table/ColumnWindowColGroup';
import { ColumnWindowingContext } from '../Table/ColumnWindowingContext';
import {
    COLUMN_VIRTUALIZATION_THRESHOLD,
    ROW_NUMBER_COLUMN_ID,
} from '../Table/constants';
import { getGroupedRowModelLightdash } from '../Table/getGroupedRowModelLightdash';
import { getRowNumberWidth } from '../Table/measureColumnWidth';
import TotalCalculationErrorCell from '../Table/TotalCalculationErrorCell';
import { columnHelper, type TableColumn } from '../Table/types';
import { useColumnResize } from '../Table/useColumnResize';
import {
    renderColumnGroups,
    renderColumns,
    useColumnWindow,
} from '../Table/useColumnWindow';
import { countSubRows } from '../Table/utils';
import {
    getColumnWidthSource,
    getConfiguredColumnWidth,
    type ColumnWidthSource,
    type ConfiguredColumnWidths,
} from './columnWidthSource';
import {
    getFrozenColumnLayout,
    type FrozenColumnEntry,
} from './getFrozenColumnLayout';
import {
    getMetricsAsRowsMetricIds,
    projectMetricsAsRowsSubtotalRenderRows,
} from './getMetricsAsRowsSubtotalRenderRows';
import { getPivotCellInteractionProps } from './getPivotCellInteractionProps';
import {
    getPivotColumnWidths,
    PIVOT_CELL_PADDING,
} from './getPivotColumnWidths';
import { getPivotColumnWindows } from './getPivotColumnWindow';
import {
    canRenderedRowsClipMergedCells,
    getGroupedDimColumnIds,
    getMergedValueLineClamp,
    getRowSpanMerges,
    getWindowedRowSpanMerge,
    ROW_OVERSCAN,
} from './getRowSpanMerges';
import {
    collectPivotBodyRowValues,
    collectPivotHeaderRowValues,
} from './getTemplatedUrlRowValues';
import { collectPivotUnderlyingValues } from './getUnderlyingFieldValues';
import pivotStyles from './PivotTable.module.css';
import TotalCellMenu from './TotalCellMenu';
import ValueCellMenu from './ValueCellMenu';

const MIN_AUTO_COL_WIDTH = 50;
const DEFAULT_COLUMN_WIDTH = 100;
// A merged cell's padding: 8px at the top, none at the bottom
// (PivotTable.module.css).
const MERGED_CELL_PADDING_Y_PX = 8;
const EMPTY_COLUMN_PROPERTIES: Record<string, ColumnProperties> = {};

const getStickyCellProps = (frozen: FrozenColumnEntry | undefined) => {
    if (!frozen) return {};
    return {
        className: `${pivotStyles.stickyColumn}${
            frozen.isLast ? ` ${pivotStyles.stickyColumnLast}` : ''
        }`,
        stickyLeft: `${frozen.left}px`,
    };
};

const getStickyHeaderProps = (frozen: FrozenColumnEntry | undefined) => {
    if (!frozen) return {};
    return {
        className: `${pivotStyles.stickyColumn} ${pivotStyles.stickyHeaderColumn}${
            frozen.isLast ? ` ${pivotStyles.stickyColumnLast}` : ''
        }`,
        stickyLeft: `${frozen.left}px`,
    };
};

type MenuCallbackProps = {
    isOpen: boolean;
    onClose: () => void;
    onCopy: () => void;
};

type RenderCallback = () => React.ReactNode;

const rowColumn: TableColumn = {
    id: ROW_NUMBER_COLUMN_ID,
    cell: (props) => props.row.index + 1,
    enableGrouping: false,
};

const allPivotedSpacerColumn: TableColumn = {
    id: 'all-pivoted-spacer',
    cell: () => null,
    enableGrouping: false,
};

const VirtualizedArea: FC<{
    cellCount: number;
    height: number;
}> = ({ cellCount, height }) => {
    return (
        <Table.Row index={-1}>
            <Box
                component="td"
                aria-hidden
                colSpan={cellCount}
                h={height}
                p={0}
            />
        </Table.Row>
    );
};

type IndexDimension = { fieldId: string; value: unknown };

const extractIndexDimensions = (
    indexValueRow: PivotData['indexValues'][number],
): IndexDimension[] =>
    indexValueRow
        .filter((v) => v.type === 'value')
        .map((v) => ({
            fieldId: v.fieldId,
            value: 'value' in v ? v.value?.raw : undefined,
        }));

type PivotTableProps = BoxProps & // TODO: remove this
    React.RefAttributes<HTMLTableElement> & {
        data: PivotData;
        conditionalFormattings: ConditionalFormattingConfig[];
        minMaxMap: ConditionalFormattingMinMaxMap | undefined;
        hideRowNumbers: boolean;
        getFieldLabel: (fieldId: string) => string | undefined;
        getField: (fieldId: string) => ItemsMap[string] | undefined;
        showSubtotals?: boolean;
        showSubtotalsExpanded?: boolean;
        /**
         * When true, visually deduplicate repeated row-index dim values
         * without rendering aggregate subtotal rows. Implicitly true when
         * `showSubtotals` is true (subtotals always group).
         */
        showRowGrouping?: boolean;
        /** Column-total footer cells render a loading skeleton while their async query is in flight. */
        isColumnTotalsLoading?: boolean;
        /** Error returned by the column-total query. */
        columnTotalsError?: unknown;
        /** Error returned by the row-total query. */
        rowTotalsError?: unknown;
        /** Error returned by the grand-total query. */
        grandTotalsError?: unknown;
        /** Error returned by a column-subtotal query. */
        columnSubtotalsError?: unknown;
        /** Error returned by a row-subtotal query. */
        rowSubtotalsError?: unknown;
        /** Row-total cells render a loading skeleton while their async query is in flight. */
        isRowTotalsLoading?: boolean;
        /** Grouped row-total cells render a loading skeleton while row subtotals are in flight. */
        isRowSubtotalsLoading?: boolean;
        /** Grand-total intersection cells render a loading skeleton while their async query is in flight. */
        isGrandTotalsLoading?: boolean;
        /** Subtotal cells render a loading skeleton while their async query is in flight. */
        isSubtotalsLoading?: boolean;
        columnProperties?: Record<string, ColumnProperties>;
        /** Saved width of the metric names column; used when metrics are rows */
        metricLabelColumnWidth?: number;
        isMinimal: boolean;
        isDashboard?: boolean;
        onColumnWidthChange?: (
            source: ColumnWidthSource,
            width: number,
        ) => void;
        parameters?: ParametersValuesMap;
        sortBy?: SortField[];
        /** Renders inside a Mantine Menu opened by clicking sortable headers. */
        renderSortMenu?: (target: PivotSortMenuTarget) => React.ReactNode;
        enableContextMenu?: boolean;
    };

export type PivotSortMenuTarget =
    | {
          kind: 'pivotColumn';
          dataColIndex: number;
          metricReference: string;
          pivotValues: Array<{ reference: string; value: unknown }>;
      }
    | { kind: 'indexDim'; reference: string }
    | { kind: 'groupByDim'; reference: string };

const PivotTable: FC<PivotTableProps> = ({
    data,
    conditionalFormattings,
    minMaxMap = {},
    hideRowNumbers = false,
    getFieldLabel,
    getField,
    className,
    showSubtotals = false,
    showSubtotalsExpanded = false,
    showRowGrouping = false,
    isColumnTotalsLoading = false,
    columnTotalsError,
    rowTotalsError,
    grandTotalsError,
    columnSubtotalsError,
    rowSubtotalsError,
    isRowTotalsLoading = false,
    isRowSubtotalsLoading = false,
    isGrandTotalsLoading = false,
    isSubtotalsLoading = false,
    columnProperties = EMPTY_COLUMN_PROPERTIES,
    metricLabelColumnWidth,
    isMinimal = false,
    isDashboard = false,
    onColumnWidthChange,
    parameters,
    sortBy,
    renderSortMenu,
    enableContextMenu = true,
    ...tableProps
}) => {
    const colorScheme = useComputedColorScheme();
    const containerRef = useRef<HTMLDivElement>(null);
    const [grouping, setGrouping] = React.useState<GroupingState>([]);
    // Row grouping without subtotals must always render expanded — there's
    // no UI affordance to expand groups in that mode (no carat) and
    // collapsed groups would hide all leaf data. Force-expanded when
    // showRowGrouping is on without subtotals; otherwise honor showSubtotalsExpanded.
    const groupingOnlyMode = showRowGrouping && !showSubtotals;
    const expandAllByDefault = showSubtotalsExpanded || groupingOnlyMode;
    const [expanded, setExpanded] = React.useState<ExpandedState>(
        expandAllByDefault ? true : {},
    );
    // Re-derive `expanded` when the "should expand all" predicate flips
    // (e.g. user toggles row grouping or subtotals-expanded). React's
    // recommended render-time setState pattern for derived state from
    // props — not a useEffect, no extra render (React detects the
    // setState before commit and just renders once with the new value).
    // We rely on `autoResetExpanded: false` (table config below) so
    // TanStack doesn't wipe this on setGrouping calls.
    const [prevExpandAllByDefault, setPrevExpandAllByDefault] =
        React.useState(expandAllByDefault);
    if (expandAllByDefault !== prevExpandAllByDefault) {
        setPrevExpandAllByDefault(expandAllByDefault);
        setExpanded(expandAllByDefault ? true : {});
    }

    const { handleResizeStart, resizeHandleClassName } =
        useColumnResize<ColumnWidthSource>({
            onColumnWidthChange,
            restoreStylesOnRelease: true,
        });

    // Track actual rendered widths of body cells by column id, used to keep
    // frozen-column offsets aligned with reality. Without measurement, the
    // layout has to guess (defaultColumnWidth) and offsets visibly drift
    // when auto-sized cells differ from the guess.
    const [measuredColumnWidths, setMeasuredColumnWidths] = useState<
        Map<string, number>
    >(() => new Map());
    const cellObserversRef = useRef<Map<string, ResizeObserver>>(new Map());

    useEffect(
        () => () => {
            cellObserversRef.current.forEach((obs) => obs.disconnect());
            cellObserversRef.current.clear();
        },
        [],
    );

    const measureCellRef = useCallback(
        (columnId: string) => (el: HTMLTableCellElement | null) => {
            const existing = cellObserversRef.current.get(columnId);
            if (existing) {
                existing.disconnect();
                cellObserversRef.current.delete(columnId);
            }
            if (!el) return;
            const obs = new ResizeObserver(() => {
                const width = el.getBoundingClientRect().width;
                if (width === 0) return;
                setMeasuredColumnWidths((prev) => {
                    const current = prev.get(columnId);
                    if (
                        current !== undefined &&
                        Math.abs(current - width) < 0.5
                    ) {
                        return prev;
                    }
                    const next = new Map(prev);
                    next.set(columnId, width);
                    return next;
                });
            });
            obs.observe(el);
            cellObserversRef.current.set(columnId, obs);
        },
        [],
    );

    // Count label/index columns to compute offset from headerColIndex to pivotColumnInfo
    const numLabelCols = useMemo(
        () =>
            data.retrofitData.pivotColumnInfo.filter(
                (col) =>
                    col.columnType === 'label' ||
                    col.columnType === 'indexValue',
            ).length,
        [data],
    );

    const metricLabelHeaderRowIndex = useMemo(
        () => getMetricLabelHeaderRowIndex(data),
        [data],
    );
    const pivotColumnIdentities = useMemo(
        () => getPivotColumnIdentities(data),
        [data],
    );

    // Data-column index → matching sort entry. Built once so header render is O(1).
    const sortMatchByDataColIndex = useMemo(() => {
        const result = new Map<number, SortField>();
        if (!sortBy?.length) return result;

        for (const sort of sortBy) {
            const pivots = sort.pivotValues ?? [];

            if (pivots.length > 0) {
                // Pinned: pivot values must match, plus metric (when known)
                // — distinguishes per-metric sorts under the same pin.
                for (
                    let colIdx = 0;
                    colIdx < pivotColumnIdentities.length;
                    colIdx += 1
                ) {
                    const identity = pivotColumnIdentities[colIdx];
                    const allMatch = pivots.every((pv) => {
                        const found = identity.pivotValues.find(
                            (p) => p.reference === pv.reference,
                        );
                        return (
                            found !== undefined && found.rawValue === pv.value
                        );
                    });
                    if (!allMatch) continue;
                    const colMetric = identity.metricFieldId;
                    const metricMatches =
                        colMetric === undefined || colMetric === sort.fieldId;
                    if (metricMatches && !result.has(colIdx)) {
                        result.set(colIdx, sort);
                        break;
                    }
                }
                continue;
            }

            // Unpinned: surface on leftmost matching column, or col 0 when
            // there's no metric-label row (metricsAsRows: true).
            const item = getField?.(sort.fieldId);
            const isValueColumnSort =
                item && isField(item) && item.fieldType === FieldType.METRIC;
            if (!isValueColumnSort) continue;

            if (metricLabelHeaderRowIndex < 0) {
                if (pivotColumnIdentities.length > 0 && !result.has(0)) {
                    result.set(0, sort);
                }
                continue;
            }

            for (
                let colIdx = 0;
                colIdx < pivotColumnIdentities.length;
                colIdx += 1
            ) {
                if (
                    pivotColumnIdentities[colIdx].metricFieldId ===
                        sort.fieldId &&
                    !result.has(colIdx)
                ) {
                    result.set(colIdx, sort);
                    break;
                }
            }
        }
        return result;
    }, [getField, sortBy, pivotColumnIdentities, metricLabelHeaderRowIndex]);

    const hasColumnTotals = data.pivotConfig.columnTotals;

    const hasRowTotals = data.pivotConfig.rowTotals;

    const configuredWidths = useMemo<ConfiguredColumnWidths>(
        () => ({
            columnProperties,
            metricLabelColumnWidth: data.pivotConfig.metricsAsRows
                ? metricLabelColumnWidth
                : undefined,
        }),
        [
            columnProperties,
            data.pivotConfig.metricsAsRows,
            metricLabelColumnWidth,
        ],
    );

    const hasCustomWidths = useMemo(
        () =>
            Object.values(columnProperties).some(
                (prop) => prop?.width !== undefined,
            ),
        [columnProperties],
    );

    const rowNumberWidth = useMemo(() => {
        if (hideRowNumbers) return 0;
        const rowCount = data.retrofitData.allCombinedData.length;
        return getRowNumberWidth(rowCount, false, PIVOT_CELL_PADDING);
    }, [hideRowNumbers, data.retrofitData.allCombinedData.length]);

    // In metricsAsRows mode the leftmost label column shows metric names
    // (Total order amount / Total completed order amount). Its synthetic
    // fieldId in pivotColumnInfo isn't a key in columnProperties — the
    // freeze toggle writes to the underlying metric fieldId instead. Map
    // the metric flags to a single "is the label column frozen?" signal.
    const isLabelColumnFrozen = useMemo(() => {
        if (!data.pivotConfig.metricsAsRows) return false;
        const labelMetricIds = new Set<string>();
        for (const row of data.indexValues) {
            for (const entry of row) {
                if (entry.type === 'label') labelMetricIds.add(entry.fieldId);
            }
        }
        for (const id of labelMetricIds) {
            if (columnProperties[id]?.frozen === true) return true;
        }
        return false;
    }, [data.indexValues, data.pivotConfig.metricsAsRows, columnProperties]);

    const frozenLayout = useMemo(
        () =>
            getFrozenColumnLayout({
                pivotColumnInfo: data.retrofitData.pivotColumnInfo,
                columnProperties,
                rowNumberWidth,
                defaultColumnWidth: DEFAULT_COLUMN_WIDTH,
                measuredWidths: measuredColumnWidths,
                labelColumnFrozen: isLabelColumnFrozen,
                metricLabelColumnWidth: configuredWidths.metricLabelColumnWidth,
            }),
        [
            data.retrofitData.pivotColumnInfo,
            columnProperties,
            configuredWidths,
            rowNumberWidth,
            measuredColumnWidths,
            isLabelColumnFrozen,
        ],
    );

    const { columns, columnOrder, colWidths } = useMemo(() => {
        // Pivoting all dimensions requires a spacer column under the pivoted headers.
        const allDimensionsPivoted =
            data.indexValueTypes.length === 0 &&
            data.titleFields[0].length === 1;

        const indexPlaceholders: Record<string, ResultValue>[] = Array(
            data.indexValueTypes.length,
        ).fill({});

        const headerPlaceholders: Record<string, ResultValue>[] = Array(
            data.headerValues.length,
        ).fill({});

        const headerInfoForColumns = data.headerValues.reduce<
            Array<Record<string, ResultValue>>
        >((acc, headerRow) => {
            return headerRow.map((headerColValue, headerColIndex) =>
                'value' in headerColValue
                    ? {
                          ...acc[headerColIndex],
                          [headerColValue.fieldId]: headerColValue.value,
                      }
                    : acc[headerColIndex],
            );
        }, headerPlaceholders);

        const finalHeaderInfoForColumns = [
            ...indexPlaceholders,
            ...headerInfoForColumns,
        ];

        const newColumnOrder: string[] = [];
        const newColWidths: (number | undefined)[] = [];
        if (!hideRowNumbers) {
            newColumnOrder.push(ROW_NUMBER_COLUMN_ID);
            newColWidths.push(rowNumberWidth);
        }
        if (allDimensionsPivoted) {
            newColumnOrder.push(allPivotedSpacerColumn.id);
            newColWidths.push(undefined);
        }

        let newColumns = data.retrofitData.pivotColumnInfo.map(
            (col, colIndex) => {
                newColumnOrder.push(col.fieldId);

                const itemId = col.underlyingId || col.baseId || col.fieldId;
                const item = itemId ? getField(itemId) : undefined;
                const colWidth = getConfiguredColumnWidth(
                    getColumnWidthSource(col),
                    configuredWidths,
                );
                newColWidths.push(colWidth);
                const column: TableColumn = columnHelper.accessor(
                    (row: ResultRow) => {
                        return row[col.fieldId];
                    },
                    {
                        id: col.fieldId,
                        cell: getFormattedValueCell,
                        meta: {
                            item: item,
                            width: colWidth,
                            type: col.columnType,
                            headerInfo:
                                colIndex < finalHeaderInfoForColumns.length
                                    ? finalHeaderInfoForColumns[colIndex]
                                    : undefined,
                            frozenLayout: frozenLayout.get(col.fieldId),
                        },
                        aggregatedCell: (info) => {
                            if (info.row.getIsGrouped()) {
                                const groupingValuesAndSubtotalKey =
                                    getGroupingValuesAndSubtotalKey(info);

                                if (!groupingValuesAndSubtotalKey) {
                                    return null;
                                }

                                const { groupingValues, subtotalGroupKey } =
                                    groupingValuesAndSubtotalKey;

                                const isRowTotal =
                                    col.columnType === 'rowTotal';
                                const subtotalValue = isRowTotal
                                    ? getRowSubtotalValue(
                                          data.groupedRowSubtotals,
                                          subtotalGroupKey,
                                          groupingValues,
                                          col.underlyingId,
                                      )
                                    : getSubtotalValueFromGroup(
                                          findMatchingSubtotal(
                                              data.groupedSubtotals?.[
                                                  subtotalGroupKey
                                              ],
                                              groupingValues,
                                              finalHeaderInfoForColumns[
                                                  colIndex
                                              ],
                                          ),
                                          col.baseId ?? col.fieldId,
                                      );

                                if (subtotalValue === null) {
                                    return null;
                                }

                                const subtotalError = isRowTotal
                                    ? rowSubtotalsError
                                    : columnSubtotalsError;
                                if (
                                    subtotalValue === undefined &&
                                    subtotalError &&
                                    (isRowTotal || canHaveWarehouseTotal(item))
                                ) {
                                    return (
                                        <TotalCalculationErrorCell
                                            error={subtotalError}
                                        />
                                    );
                                }

                                if (
                                    subtotalValue === undefined &&
                                    (isRowTotal
                                        ? isRowSubtotalsLoading
                                        : isSubtotalsLoading) &&
                                    canHaveWarehouseTotal(item)
                                ) {
                                    return (
                                        <Skeleton
                                            height={16}
                                            width="min(60%, 50px)"
                                            ml="auto"
                                        />
                                    );
                                }

                                return (
                                    <Text span inherit fw={600}>
                                        {formatItemValue(
                                            item,
                                            subtotalValue,
                                            false,
                                            parameters,
                                        )}
                                    </Text>
                                );
                            }
                        },
                    },
                );
                return column;
            },
        );

        if (allDimensionsPivoted)
            newColumns = [allPivotedSpacerColumn, ...newColumns];
        if (!hideRowNumbers) newColumns = [rowColumn, ...newColumns];

        return {
            columns: newColumns,
            columnOrder: newColumnOrder,
            colWidths: newColWidths,
        };
    }, [
        data,
        hideRowNumbers,
        getField,
        configuredWidths,
        frozenLayout,
        rowNumberWidth,
        parameters,
        isSubtotalsLoading,
        isRowSubtotalsLoading,
        columnSubtotalsError,
        rowSubtotalsError,
    ]);

    // Minimum table width so auto columns don't get squeezed to zero
    const minTableWidth = useMemo(() => {
        if (!hasCustomWidths) return undefined;
        return colWidths.reduce<number>(
            (sum, w) => sum + (w ?? MIN_AUTO_COL_WIDTH),
            0,
        );
    }, [hasCustomWidths, colWidths]);

    // Passthrough columns are registered with TanStack so their values
    // surface in `getAllCells()` for richText / image row context, but they
    // must not render as headers or body cells.
    const columnVisibility = useMemo(() => {
        const visibility: Record<string, boolean> = {};
        for (const col of data.retrofitData.pivotColumnInfo) {
            if (col.columnType === 'passthrough') {
                visibility[col.fieldId] = false;
            }
        }
        return visibility;
    }, [data.retrofitData.pivotColumnInfo]);

    const table = useReactTable({
        data: data.retrofitData.allCombinedData,
        columns: columns,
        state: {
            grouping,
            expanded,
            columnOrder: columnOrder,
            columnVisibility,
            columnPinning: {
                left: [ROW_NUMBER_COLUMN_ID],
            },
        },
        onGroupingChange: setGrouping,
        onExpandedChange: setExpanded,
        // Don't let TanStack auto-collapse all rows when grouping changes —
        // the expanded state is driven by `expandAllByDefault` (above) and
        // we want it to survive the setGrouping call. Without this,
        // toggling row-grouping leaves us with only top-level aggregate
        // rows visible because TanStack resets expanded={} on every
        // grouping change.
        autoResetExpanded: false,
        getExpandedRowModel: getExpandedRowModel(),
        getGroupedRowModel: getGroupedRowModelLightdash(),
        getCoreRowModel: getCoreRowModel(),
        meta: {
            columnProperties,
            minMaxMap,
        },
    });

    const { rows: tableRows } = table.getRowModel();
    const rowNumberColumns = table.getLeftVisibleLeafColumns();
    const contentColumns = table.getCenterVisibleLeafColumns();
    const visibleColumns = useMemo(
        () => [...rowNumberColumns, ...contentColumns],
        [rowNumberColumns, contentColumns],
    );
    const getColumnTotalValueFromAxis = useCallback(
        (total: unknown, colIndex: number): ResultValue | null => {
            const value = last(data.headerValues)?.[colIndex];
            if (!value || !value.fieldId) throw new Error('Invalid pivot data');

            const item = getField(value.fieldId);
            // Column totals are warehouse-computed for every metric type, so
            // there is no `isSummable` gate; a null total just renders blank.
            if (total === null || total === undefined) {
                return null;
            }
            const formattedValue = formatItemValue(
                item,
                total,
                false,
                parameters,
            );

            return {
                raw: total,
                formatted: formattedValue,
            };
        },
        [data.headerValues, getField, parameters],
    );

    const getMetricAsRowColumnTotalValueFromAxis = useCallback(
        (total: unknown, rowIndex: number): ResultValue | null => {
            const value = last(data.columnTotalFields?.[rowIndex]);
            if (!value || !value.fieldId) throw new Error('Invalid pivot data');

            const item = getField(value.fieldId);
            if (total === null || total === undefined) {
                return null;
            }

            const formattedValue = formatItemValue(
                item,
                total,
                false,
                parameters,
            );

            return {
                raw: total,
                formatted: formattedValue,
            };
        },
        [data.columnTotalFields, getField, parameters],
    );

    const getGrandTotalValueFromAxis = useCallback(
        (total: unknown, metricIndex: number): ResultValue | null => {
            const totalField = data.pivotConfig.metricsAsRows
                ? last(data.columnTotalFields?.[metricIndex])
                : last(data.rowTotalFields)?.[metricIndex];
            if (!totalField?.fieldId) return null;
            if (total === null || total === undefined) return null;

            return {
                raw: total,
                formatted: formatItemValue(
                    getField(totalField.fieldId),
                    total,
                    false,
                    parameters,
                ),
            };
        },
        [
            data.columnTotalFields,
            data.pivotConfig.metricsAsRows,
            data.rowTotalFields,
            getField,
            parameters,
        ],
    );

    const windowingEnabled = React.useContext(ColumnWindowingContext);
    const titleSortIcons = useMemo(() => {
        const icons = new Map<string, ReturnType<typeof getSortIcon>>();
        for (const sort of sortBy ?? []) {
            if (sort.pivotValues?.length || icons.has(sort.fieldId)) continue;
            const item = getField(sort.fieldId);
            if (item)
                icons.set(sort.fieldId, getSortIcon(item, sort.descending));
        }
        return icons;
    }, [sortBy, getField]);
    const metricSortIcons = useMemo(() => {
        const icons = new Map<number, ReturnType<typeof getSortIcon>>();
        for (const [col, sort] of sortMatchByDataColIndex) {
            const item = getField(sort.fieldId);
            if (item) icons.set(col, getSortIcon(item, sort.descending));
        }
        return icons;
    }, [sortMatchByDataColIndex, getField]);
    const autoColumnWidths = useMemo(
        () =>
            windowingEnabled &&
            contentColumns.length > COLUMN_VIRTUALIZATION_THRESHOLD
                ? getPivotColumnWidths(
                      data,
                      getFieldLabel,
                      (id) => titleSortIcons.has(id),
                      (row, col) =>
                          row === metricLabelHeaderRowIndex &&
                          metricSortIcons.has(col),
                      (total, row, col) =>
                          (data.pivotConfig.metricsAsRows
                              ? getMetricAsRowColumnTotalValueFromAxis(
                                    total,
                                    row,
                                )
                              : getColumnTotalValueFromAxis(total, col)
                          )?.formatted,
                      (total, metric) =>
                          getGrandTotalValueFromAxis(total, metric)?.formatted,
                  )
                : [],
        [
            windowingEnabled,
            contentColumns.length,
            data,
            getFieldLabel,
            titleSortIcons,
            metricLabelHeaderRowIndex,
            metricSortIcons,
            getColumnTotalValueFromAxis,
            getMetricAsRowColumnTotalValueFromAxis,
            getGrandTotalValueFromAxis,
        ],
    );
    const windowColumns = useMemo(
        () =>
            visibleColumns.map((column, i) => ({
                id: column.id,
                width:
                    column.id === ROW_NUMBER_COLUMN_ID
                        ? rowNumberWidth
                        : (column.columnDef.meta?.width ??
                          autoColumnWidths[i - rowNumberColumns.length] ??
                          DEFAULT_COLUMN_WIDTH),
                pinned:
                    column.id === ROW_NUMBER_COLUMN_ID ||
                    frozenLayout.has(column.id),
            })),
        [
            visibleColumns,
            rowNumberWidth,
            frozenLayout,
            autoColumnWidths,
            rowNumberColumns.length,
        ],
    );
    const columnWindow = useColumnWindow(
        containerRef,
        windowColumns,
        contentColumns.length,
    );
    const titleStart = hideRowNumbers ? 0 : 1;
    const dataStart = titleStart + (data.titleFields[0]?.length ?? 0);
    const totalsStart = dataStart + data.dataColumnCount;
    const ariaColumnIndex = (index: number) =>
        columnWindow ? index + 1 : undefined;
    const sectionWindows = useMemo(
        () =>
            getPivotColumnWindows(columnWindow, {
                titleStart,
                dataStart,
                totalsStart,
            }),
        [columnWindow, titleStart, dataStart, totalsStart],
    );
    const headerGroups = useMemo(
        () =>
            data.headerValues.map((headers) =>
                headers.map((header) => ({
                    colSpan: header.type === 'label' ? 1 : header.colSpan,
                })),
            ),
        [data.headerValues],
    );
    const metricsAsRowsMetricIds = useMemo(
        () => getMetricsAsRowsMetricIds(data.indexValues),
        [data.indexValues],
    );
    const projectedRows = useMemo(
        () =>
            projectMetricsAsRowsSubtotalRenderRows({
                rows: tableRows,
                metricFieldIds: metricsAsRowsMetricIds,
                enabled: data.pivotConfig.metricsAsRows && showSubtotals,
            }),
        [
            tableRows,
            metricsAsRowsMetricIds,
            data.pivotConfig.metricsAsRows,
            showSubtotals,
        ],
    );

    const rowVirtualizer = useVirtualizer({
        getScrollElement: () => containerRef.current,
        count: projectedRows.length,
        estimateSize: () => CELL_HEIGHT,
        overscan: ROW_OVERSCAN,
    });
    const virtualRows = rowVirtualizer.getVirtualItems();

    // Grouping-only mode renders a flat row model and visually merges repeated
    // row-index dimension values with rowSpan instead of TanStack group rows.
    const rowSpanMergesByColumnId = useMemo(() => {
        if (!groupingOnlyMode) return null;
        const groupedColumnIds = getGroupedDimColumnIds(
            data.indexValueTypes,
            columnOrder,
        );
        if (groupedColumnIds.length === 0) return null;
        return getRowSpanMerges(
            tableRows.length,
            groupedColumnIds,
            (rowIndex, columnId) => {
                const cell = tableRows[rowIndex]?.getValue(columnId) as
                    | { value?: ResultValue }
                    | undefined;
                return cell?.value?.raw;
            },
        );
    }, [groupingOnlyMode, data.indexValueTypes, columnOrder, tableRows]);

    const renderedBodyRows = virtualRows.map((virtualRow) => ({
        renderRow: projectedRows[virtualRow.index],
        renderIndex: virtualRow.index,
    }));
    const firstRenderedRowIndex = virtualRows[0]?.index ?? 0;
    const canClipMergedCells = canRenderedRowsClipMergedCells(
        projectedRows.length,
    );
    const lastRenderedRowIndex = virtualRows.at(-1)?.index ?? 0;

    const getUnderlyingFieldValues = useCallback(
        (row: Row<ResultRow>, dataRowIndex: number, colIndex: number) => {
            const visibleCells = row.getVisibleCells();
            const clickedItem =
                visibleCells[colIndex].column.columnDef.meta?.item;
            const clickedValue = (
                visibleCells[colIndex].getValue() as
                    | ResultRow[string]
                    | undefined
            )?.value;
            return collectPivotUnderlyingValues({
                cells: visibleCells.map((cell) => ({
                    type: cell.column.columnDef.meta?.type,
                    id: cell.column.columnDef.id,
                    value: cell.getValue() as ResultRow[string] | undefined,
                    headerInfo: cell.column.columnDef.meta?.headerInfo,
                })),
                clickedColIndex: colIndex,
                clickedItemId: isField(clickedItem)
                    ? getItemId(clickedItem)
                    : undefined,
                clickedValue,
                labelFieldId: data.indexValues[dataRowIndex].find(
                    (indexValue) => indexValue.type === 'label',
                )?.fieldId,
                // Hidden row-index dims are excluded from the rendered cells;
                // merge them so drill-down stays scoped (PROD-7841).
                hiddenIndexCells: data.hiddenIndexValues?.[dataRowIndex] ?? [],
            });
        },
        [data.indexValues, data.hiddenIndexValues],
    );

    const getBodyCellTemplatedUrlRowContext = useCallback(
        (
            row: Row<ResultRow>,
            dataRowIndex: number | null,
            colIndex: number,
        ) => {
            // All cells, not just visible ones: hidden passthrough columns
            // carry dims that templates may reference, as richText does.
            const cells = row.getAllCells();
            const clickedColumnId = row.getVisibleCells()[colIndex]?.column.id;
            const values = collectPivotBodyRowValues({
                cells: cells.map((cell) => {
                    const cellItem = cell.column.columnDef.meta?.item;
                    return {
                        type: cell.column.columnDef.meta?.type,
                        itemId: cellItem ? getItemId(cellItem) : undefined,
                        value: cell.getValue() as ResultRow[string] | undefined,
                        headerInfo: cell.column.columnDef.meta?.headerInfo,
                    };
                }),
                clickedColIndex: cells.findIndex(
                    (cell) => cell.column.id === clickedColumnId,
                ),
                labelFieldId:
                    dataRowIndex === null
                        ? undefined
                        : data.indexValues[dataRowIndex]?.find(
                              (indexValue) => indexValue.type === 'label',
                          )?.fieldId,
                hiddenIndexCells:
                    dataRowIndex === null
                        ? []
                        : (data.hiddenIndexValues?.[dataRowIndex] ?? []),
                metricsAsRows: data.pivotConfig.metricsAsRows,
            });
            return buildTemplatedUrlRowContext(values, getField);
        },
        [
            data.indexValues,
            data.hiddenIndexValues,
            data.pivotConfig.metricsAsRows,
            getField,
        ],
    );

    const getHeaderCellTemplatedUrlRowContext = useCallback(
        (headerRowIndex: number, headerColIndex: number) =>
            buildTemplatedUrlRowContext(
                collectPivotHeaderRowValues(
                    data.headerValues,
                    headerRowIndex,
                    headerColIndex,
                ),
                getField,
            ),
        [data.headerValues, getField],
    );

    // Find the data column index from headerInfo by matching against headerValues
    // Used for metricsAsRows mode to look up values from dataValues
    const findDataColumnIndex = useCallback(
        (
            headerInfo: Record<string, ResultValue> | undefined,
        ): number | undefined => {
            if (!headerInfo || data.headerValues.length === 0) return undefined;

            const numColumns = data.headerValues[0]?.length ?? 0;

            // Find column where ALL header dimension values match
            for (let colIdx = 0; colIdx < numColumns; colIdx++) {
                const allMatch = data.headerValues.every((headerRow) => {
                    const headerCell = headerRow[colIdx];
                    if (headerCell?.type !== 'value') return true;
                    const expectedValue = headerInfo[headerCell.fieldId]?.raw;
                    return headerCell.value?.raw === expectedValue;
                });
                if (allMatch) return colIdx;
            }
            return undefined;
        },
        [data.headerValues],
    );

    // Build rowFields entries from headerInfo (pivoted dimension values)
    // This ensures conditional formatting rules that reference pivoted dimensions work correctly
    const buildRowFieldsFromHeaderInfo = useCallback(
        (
            headerInfo: Record<string, ResultValue> | undefined,
        ): ConditionalFormattingRowFields => {
            if (!headerInfo) return {};

            return Object.entries(
                headerInfo,
            ).reduce<ConditionalFormattingRowFields>(
                (acc, [fieldId, resultValue]) => {
                    const field = getField(fieldId);
                    if (field && isDimension(field)) {
                        acc[fieldId] = {
                            field,
                            value: resultValue?.raw,
                        };
                    }
                    return acc;
                },
                {},
            );
        },
        [getField],
    );

    // Merge hidden metric values from hiddenContextValues into rowFields
    // for conditional formatting rules that reference hidden metrics
    const mergeHiddenContextValues = useCallback(
        (
            dimValues: Record<string, unknown>,
        ): ConditionalFormattingRowFields => {
            if (!data.hiddenContextValues) return {};
            const key = getPivotRowContextKey(dimValues);
            const hidden = data.hiddenContextValues[key];
            if (!hidden) return {};
            return Object.entries(
                hidden,
            ).reduce<ConditionalFormattingRowFields>(
                (acc, [fieldId, resultValue]) => {
                    const field = getField(fieldId);
                    if (field)
                        acc[fieldId] = { field, value: resultValue?.raw };
                    return acc;
                },
                {},
            );
        },
        [data.hiddenContextValues, getField],
    );

    // Build rowFields for metricsAsRows mode by looking up metric values across rows
    // that share the same index dimension values (same "row group" in the original data)
    const buildRowFieldsForMetricsAsRows = useCallback(
        (
            dataRowIndex: number,
            headerInfo: Record<string, ResultValue> | undefined,
        ): ConditionalFormattingRowFields => {
            const dataColIndex = findDataColumnIndex(headerInfo);
            if (dataColIndex === undefined) return {};

            // Include pivoted dimension values from headerInfo
            const pivotedDimensionFields =
                buildRowFieldsFromHeaderInfo(headerInfo);

            const currentIndexDims = extractIndexDimensions(
                data.indexValues[dataRowIndex] ?? [],
            );

            // Include row dimension values from indexValues
            const rowDimensionFields =
                currentIndexDims.reduce<ConditionalFormattingRowFields>(
                    (acc, dim) => {
                        const field = getField(dim.fieldId);
                        if (field && isDimension(field)) {
                            acc[dim.fieldId] = { field, value: dim.value };
                        }
                        return acc;
                    },
                    {},
                );

            const metricFields =
                data.indexValues.reduce<ConditionalFormattingRowFields>(
                    (acc, indexValueRow, metricRowIdx) => {
                        const rowIndexDims =
                            extractIndexDimensions(indexValueRow);

                        // Only include metrics from same index dimension group
                        const sameIndexGroup =
                            currentIndexDims.length === rowIndexDims.length &&
                            currentIndexDims.every(
                                (dim, i) =>
                                    rowIndexDims[i]?.fieldId === dim.fieldId &&
                                    rowIndexDims[i]?.value === dim.value,
                            );
                        if (!sameIndexGroup) return acc;

                        const labelEntry = indexValueRow.find(
                            (v) => v.type === 'label',
                        );
                        if (!labelEntry) return acc;

                        const metricId = labelEntry.fieldId;
                        const field = getField(metricId);
                        const metricValue =
                            data.dataValues[metricRowIdx]?.[dataColIndex];

                        if (field && !isDimension(field)) {
                            acc[metricId] = { field, value: metricValue?.raw };
                        }
                        return acc;
                    },
                    {},
                );

            // Build dim map for hidden context key lookup:
            // use display index dims (rowDimensionFields) + header dims (headerInfo)
            const dimValuesForKey: Record<string, unknown> = {};
            Object.entries(rowDimensionFields).forEach(
                ([fieldId, { value }]) => {
                    dimValuesForKey[fieldId] = value;
                },
            );
            if (headerInfo) {
                Object.entries(headerInfo).forEach(([fieldId, rv]) => {
                    dimValuesForKey[fieldId] = rv?.raw;
                });
            }

            // Merge pivoted dimensions, row dimensions, metrics, and hidden metric values
            return {
                ...pivotedDimensionFields,
                ...rowDimensionFields,
                ...metricFields,
                ...mergeHiddenContextValues(dimValuesForKey),
            };
        },
        [
            data.indexValues,
            data.dataValues,
            findDataColumnIndex,
            getField,
            buildRowFieldsFromHeaderInfo,
            mergeHiddenContextValues,
        ],
    );

    // Build rowFields for normal pivot mode from visible cells with matching header context
    const buildRowFieldsFromVisibleCells = useCallback(
        (
            row: Row<ResultRow>,
            headerInfo: Record<string, ResultValue> | undefined,
        ): ConditionalFormattingRowFields => {
            // Include pivoted dimension values from headerInfo
            const pivotedDimensionFields =
                buildRowFieldsFromHeaderInfo(headerInfo);

            const cellFields = row
                .getVisibleCells()
                .reduce<ConditionalFormattingRowFields>((acc, c) => {
                    const cellMeta = c.column.columnDef.meta;
                    if (!cellMeta?.item) return acc;

                    // Include index (row) dimensions regardless of headerInfo match
                    // Include data cells only if they match the current pivot column context
                    const isIndexDimension = cellMeta.type === 'indexValue';
                    const matchesHeaderContext = isEqual(
                        cellMeta.headerInfo,
                        headerInfo,
                    );

                    if (isIndexDimension || matchesHeaderContext) {
                        const cellValue = c.getValue() as
                            | ResultRow[0]
                            | undefined;
                        acc[getItemId(cellMeta.item)] = {
                            field: cellMeta.item,
                            value: cellValue?.value?.raw,
                        };
                    }
                    return acc;
                }, {});

            // Build dim map for hidden context key lookup:
            // use index dimension cells + header dims (headerInfo)
            const dimValuesForKey: Record<string, unknown> = {};
            Object.values(cellFields).forEach(({ field, value }) => {
                if (isDimension(field))
                    dimValuesForKey[getItemId(field)] = value;
            });
            if (headerInfo) {
                Object.entries(headerInfo).forEach(([fieldId, rv]) => {
                    dimValuesForKey[fieldId] = rv?.raw;
                });
            }

            // Merge pivoted dimensions, cell fields, and hidden metric values
            return {
                ...pivotedDimensionFields,
                ...cellFields,
                ...mergeHiddenContextValues(dimValuesForKey),
            };
        },
        [buildRowFieldsFromHeaderInfo, mergeHiddenContextValues],
    );
    const getEffectiveColorFromRange = useCallback(
        (
            val: number,
            colorRange: ConditionalFormattingColorRange,
            minMaxRange: ConditionalFormattingMinMax,
        ) => {
            const effectiveColorRange =
                colorScheme === 'dark'
                    ? transformColorsForDarkMode(colorRange)
                    : colorRange;
            return getColorFromRange(val, effectiveColorRange, minMaxRange);
        },
        [colorScheme],
    );

    const paddingTop = useMemo(() => {
        return virtualRows.length > 0 ? virtualRows?.[0]?.start || 0 : 0;
    }, [virtualRows]);

    const paddingBottom = useMemo(() => {
        return virtualRows.length > 0
            ? rowVirtualizer.getTotalSize() -
                  (virtualRows?.[virtualRows.length - 1]?.end || 0)
            : 0;
    }, [virtualRows, rowVirtualizer]);

    const renderedColumnCount =
        columnWindow?.slots.length ?? visibleColumns.length;
    const windowWidth = columnWindow && `${columnWindow.width}px`;

    useEffect(() => {
        // Grouping is driven by subtotals only. Row-grouping without subtotals
        // (groupingOnlyMode) now renders a FLAT row model with merged rowSpan
        // cells (see getRowSpanMerges / the body renderer below), so it must
        // NOT engage the TanStack grouping machinery.
        const groupingActive =
            showSubtotals || (showRowGrouping && !groupingOnlyMode);
        if (groupingActive) {
            const sortedColumns = getGroupedDimColumnIds(
                data.indexValueTypes,
                table.getState().columnOrder,
            );

            if (!isEqual(sortedColumns, table.getState().grouping)) {
                table.setGrouping(sortedColumns);
            }
        } else if (table.getState().grouping.length > 0) {
            table.resetGrouping();
        }
    }, [
        showSubtotals,
        showRowGrouping,
        groupingOnlyMode,
        data.indexValueTypes,
        table,
        columnOrder,
    ]);

    return (
        <Table
            aria-colcount={columnWindow ? visibleColumns.length : undefined}
            miw={
                windowWidth ??
                (minTableWidth ? `max(100%, ${minTableWidth}px)` : '100%')
            }
            w={windowWidth ?? (hasCustomWidths ? '100%' : undefined)}
            className={
                hasCustomWidths || columnWindow
                    ? `${pivotStyles.fixedLayout}${className ? ` ${className}` : ''}`
                    : className
            }
            {...tableProps}
            containerRef={containerRef}
            isDashboard={isDashboard}
        >
            <ColumnWindowColGroup columnWindow={columnWindow} />
            {!columnWindow && hasCustomWidths && (
                <colgroup>
                    {colWidths.map((cw, i) => (
                        <Box component="col" key={i} w={cw} />
                    ))}
                </colgroup>
            )}
            <Table.Head withSticky>
                {data.headerValues.map((headerValues, headerRowIndex) => (
                    <Table.Row
                        key={`header-row-${headerRowIndex}`}
                        index={headerRowIndex}
                    >
                        {/* shows empty cell if row numbers are visible */}
                        {renderColumns(
                            sectionWindows.rowNumbers,
                            hideRowNumbers ? 0 : 1,
                            () => {
                                const rowNumberSticky =
                                    frozenLayout.size > 0
                                        ? {
                                              className: `${pivotStyles.stickyColumn} ${pivotStyles.stickyHeaderColumn}`,
                                          }
                                        : ({} as {
                                              className?: string;
                                          });
                                return headerRowIndex <
                                    data.headerValues.length - 1 ? (
                                    <Table.Cell
                                        key={ROW_NUMBER_COLUMN_ID}
                                        aria-colindex={ariaColumnIndex(0)}
                                        className={rowNumberSticky.className}
                                        isMinimal={isMinimal}
                                        w={rowNumberWidth}
                                        miw={rowNumberWidth}
                                        maw={rowNumberWidth}
                                    />
                                ) : (
                                    <Table.CellHead
                                        key={ROW_NUMBER_COLUMN_ID}
                                        aria-colindex={ariaColumnIndex(0)}
                                        className={rowNumberSticky.className}
                                        isMinimal={isMinimal}
                                        w={rowNumberWidth}
                                        miw={rowNumberWidth}
                                        maw={rowNumberWidth}
                                        withBoldFont
                                    >
                                        #
                                    </Table.CellHead>
                                );
                            },
                        )}
                        {/* renders the title labels */}
                        {renderColumns(
                            sectionWindows.titles,
                            data.titleFields[headerRowIndex].length,
                            (titleFieldIndex) => {
                                const titleField =
                                    data.titleFields[headerRowIndex][
                                        titleFieldIndex
                                    ];
                                const field = titleField?.fieldId
                                    ? getField(titleField?.fieldId)
                                    : undefined;

                                const isEmpty = !titleField?.fieldId;

                                const isHeaderTitle =
                                    titleField?.direction === 'header';

                                const isIndexTitle =
                                    titleField?.direction === 'index';

                                const isGroupByTitle =
                                    titleField?.direction === 'header';

                                const isLastHeaderRow =
                                    headerRowIndex ===
                                    data.headerValues.length - 1;

                                const titleMenuTarget:
                                    | PivotSortMenuTarget
                                    | undefined =
                                    isIndexTitle && titleField?.fieldId
                                        ? {
                                              kind: 'indexDim',
                                              reference: titleField.fieldId,
                                          }
                                        : isGroupByTitle && titleField?.fieldId
                                          ? {
                                                kind: 'groupByDim',
                                                reference: titleField.fieldId,
                                            }
                                          : undefined;
                                const titleIsClickable =
                                    !!titleMenuTarget && !!renderSortMenu;
                                const titleSortIcon =
                                    titleField &&
                                    titleSortIcons.get(titleField.fieldId);

                                const titleInnerContent =
                                    titleField?.fieldId ? (
                                        titleSortIcon ? (
                                            <Group
                                                display="inline-flex"
                                                gap={4}
                                                wrap="nowrap"
                                                align="center"
                                            >
                                                {getFieldLabel(
                                                    titleField.fieldId,
                                                )}
                                                <MantineIcon
                                                    icon={titleSortIcon}
                                                    size={14}
                                                />
                                            </Group>
                                        ) : (
                                            getFieldLabel(titleField.fieldId)
                                        )
                                    ) : undefined;

                                const titlePivotCol =
                                    data.retrofitData.pivotColumnInfo[
                                        titleFieldIndex
                                    ];
                                const titleWidthSource =
                                    titleField?.fieldId && titlePivotCol
                                        ? getColumnWidthSource(titlePivotCol)
                                        : null;
                                // Charts saved before the label had its own width keep the shared one
                                const titleWidth =
                                    getConfiguredColumnWidth(
                                        titleWidthSource,
                                        configuredWidths,
                                    ) ??
                                    (titleWidthSource?.kind === 'metricLabel' &&
                                    titleField
                                        ? columnProperties[titleField.fieldId]
                                              ?.width
                                        : undefined);
                                const canResizeTitle =
                                    isLastHeaderRow &&
                                    onColumnWidthChange &&
                                    !isMinimal &&
                                    titleWidthSource;

                                const titleStickyProps = titlePivotCol
                                    ? getStickyHeaderProps(
                                          frozenLayout.get(
                                              titlePivotCol.fieldId,
                                          ),
                                      )
                                    : {};

                                return isEmpty ? (
                                    <Table.Cell
                                        key={`title-${headerRowIndex}-${titleFieldIndex}`}
                                        aria-colindex={ariaColumnIndex(
                                            titleStart + titleFieldIndex,
                                        )}
                                        className={titleStickyProps.className}
                                        style={{
                                            '--sticky-left':
                                                titleStickyProps.stickyLeft,
                                        }}
                                        isMinimal={isMinimal}
                                        withMinimalWidth={
                                            !hasCustomWidths && !titleWidth
                                        }
                                    />
                                ) : (
                                    <Table.CellHead
                                        key={`title-${headerRowIndex}-${titleFieldIndex}`}
                                        aria-colindex={ariaColumnIndex(
                                            titleStart + titleFieldIndex,
                                        )}
                                        className={
                                            [
                                                titleStickyProps.className,
                                                titleIsClickable
                                                    ? pivotStyles.clickableHeader
                                                    : undefined,
                                                isLastHeaderRow &&
                                                titleWidthSource?.kind ===
                                                    'metricLabel' &&
                                                titleWidth !== undefined
                                                    ? pivotStyles.sizedLabelCell
                                                    : undefined,
                                            ]
                                                .filter(Boolean)
                                                .join(' ') || undefined
                                        }
                                        style={{
                                            '--sticky-left':
                                                titleStickyProps.stickyLeft,
                                        }}
                                        withAlignRight={isHeaderTitle}
                                        isMinimal={isMinimal}
                                        withMinimalWidth={
                                            !hasCustomWidths &&
                                            (!isLastHeaderRow || !titleWidth)
                                        }
                                        withBoldFont
                                        withTooltip={
                                            isField(field)
                                                ? field.description
                                                : undefined
                                        }
                                        w={
                                            isLastHeaderRow
                                                ? titleWidth
                                                : undefined
                                        }
                                        miw={
                                            isLastHeaderRow
                                                ? titleWidth
                                                : undefined
                                        }
                                        maw={
                                            isLastHeaderRow
                                                ? titleWidth
                                                : undefined
                                        }
                                    >
                                        {titleIsClickable &&
                                        titleField &&
                                        titleMenuTarget &&
                                        renderSortMenu ? (
                                            <Menu position="bottom-start">
                                                <Menu.Target>
                                                    <Box
                                                        component="span"
                                                        role="button"
                                                        tabIndex={0}
                                                    >
                                                        {titleInnerContent}
                                                    </Box>
                                                </Menu.Target>
                                                <Menu.Dropdown>
                                                    {renderSortMenu(
                                                        titleMenuTarget,
                                                    )}
                                                </Menu.Dropdown>
                                            </Menu>
                                        ) : (
                                            titleInnerContent
                                        )}
                                        {canResizeTitle && (
                                            <div
                                                className={
                                                    resizeHandleClassName
                                                }
                                                role="separator"
                                                aria-orientation="vertical"
                                                onMouseDown={(e) =>
                                                    handleResizeStart(
                                                        e,
                                                        titleWidthSource,
                                                    )
                                                }
                                            />
                                        )}
                                    </Table.CellHead>
                                );
                            },
                        )}
                        {/* renders the header values or labels */}
                        {renderColumnGroups(
                            sectionWindows.data,
                            headerGroups[headerRowIndex],
                            (headerColIndex, colSpan) => {
                                const headerValue =
                                    headerValues[headerColIndex];
                                const isLabel = headerValue.type === 'label';
                                const field = getField(headerValue.fieldId);

                                const description =
                                    isLabel && isField(field)
                                        ? field.description
                                        : undefined;

                                const isLastHeaderRow =
                                    headerRowIndex ===
                                    data.headerValues.length - 1;

                                // Look up saved width for this data column
                                const colInfo =
                                    data.retrofitData.pivotColumnInfo[
                                        numLabelCols + headerColIndex
                                    ];
                                const widthSource = colInfo
                                    ? getColumnWidthSource(colInfo)
                                    : null;
                                const colWidth = getConfiguredColumnWidth(
                                    widthSource,
                                    configuredWidths,
                                );

                                const canResize =
                                    isLastHeaderRow &&
                                    onColumnWidthChange &&
                                    !isMinimal &&
                                    widthSource;

                                // Apply width on the last header row, or on parent rows
                                // when the cell spans exactly 1 column (single metric)
                                const effectiveWidth =
                                    isLastHeaderRow ||
                                    (!isLabel && headerValue.colSpan === 1)
                                        ? colWidth
                                        : undefined;

                                const headerValueStickyProps = colInfo
                                    ? getStickyHeaderProps(
                                          frozenLayout.get(colInfo.fieldId),
                                      )
                                    : {};

                                const isMetricLabelRow =
                                    metricLabelHeaderRowIndex >= 0 &&
                                    headerRowIndex ===
                                        metricLabelHeaderRowIndex;
                                const columnIdentity =
                                    pivotColumnIdentities[headerColIndex];
                                const columnMetricRef =
                                    columnIdentity?.metricFieldId;
                                const isClickableHeader =
                                    isMetricLabelRow &&
                                    isLabel &&
                                    !!renderSortMenu &&
                                    !!columnMetricRef;
                                const sortIcon =
                                    isMetricLabelRow && isLabel
                                        ? metricSortIcons.get(headerColIndex)
                                        : undefined;

                                const cellClassName = [
                                    headerValueStickyProps.className,
                                    isClickableHeader
                                        ? pivotStyles.clickableHeader
                                        : undefined,
                                ]
                                    .filter(Boolean)
                                    .join(' ');

                                const headerInnerContent = sortIcon ? (
                                    <Group
                                        display="inline-flex"
                                        gap={4}
                                        wrap="nowrap"
                                        align="center"
                                    >
                                        {isLabel
                                            ? getFieldLabel(headerValue.fieldId)
                                            : formatCellContent(headerValue)}
                                        <MantineIcon
                                            icon={sortIcon}
                                            size={14}
                                        />
                                    </Group>
                                ) : isLabel ? (
                                    getFieldLabel(headerValue.fieldId)
                                ) : (
                                    formatCellContent(headerValue)
                                );

                                const pivotMenuTarget: PivotSortMenuTarget | null =
                                    columnMetricRef && columnIdentity
                                        ? {
                                              kind: 'pivotColumn',
                                              dataColIndex: headerColIndex,
                                              metricReference: columnMetricRef,
                                              pivotValues:
                                                  columnIdentity.pivotValues.map(
                                                      (p) => ({
                                                          reference:
                                                              p.reference,
                                                          value: p.rawValue,
                                                      }),
                                                  ),
                                          }
                                        : null;

                                // Pivoted dimension values get the same value menu
                                // as body cells; their row context is the column's
                                // ancestor header values.
                                const headerValueMenuProps =
                                    headerValue.type === 'value'
                                        ? getPivotCellInteractionProps({
                                              enabled: enableContextMenu,
                                              withInteractions:
                                                  !!headerValue.value.formatted,
                                              withMenu: (
                                                  {
                                                      isOpen,
                                                      onClose,
                                                      onCopy,
                                                  }: MenuCallbackProps,
                                                  render: RenderCallback,
                                              ) => (
                                                  <ValueCellMenu
                                                      opened={isOpen}
                                                      item={field}
                                                      value={headerValue.value}
                                                      urlActions={{
                                                          field: isField(field)
                                                              ? field
                                                              : undefined,
                                                          getItem: getField,
                                                          getRowContext: () =>
                                                              getHeaderCellTemplatedUrlRowContext(
                                                                  headerRowIndex,
                                                                  headerColIndex,
                                                              ),
                                                      }}
                                                      onClose={onClose}
                                                      onCopy={onCopy}
                                                      isMinimal={isMinimal}
                                                  >
                                                      {render()}
                                                  </ValueCellMenu>
                                              ),
                                          })
                                        : {};

                                return (
                                    <Table.CellHead
                                        key={`header-${headerRowIndex}-${headerColIndex}`}
                                        aria-colindex={ariaColumnIndex(
                                            dataStart + headerColIndex,
                                        )}
                                        aria-colspan={
                                            columnWindow && !isLabel
                                                ? headerValue.colSpan
                                                : undefined
                                        }
                                        className={cellClassName || undefined}
                                        style={{
                                            '--sticky-left':
                                                headerValueStickyProps.stickyLeft,
                                        }}
                                        isMinimal={isMinimal}
                                        withBoldFont={isLabel}
                                        withTooltip={description}
                                        withValue={
                                            headerValue.type === 'value'
                                                ? headerValue.value.formatted
                                                : undefined
                                        }
                                        withUrls={
                                            enableContextMenu &&
                                            headerValue.type === 'value' &&
                                            isField(field) &&
                                            !!field.urls?.length
                                        }
                                        {...headerValueMenuProps}
                                        colSpan={isLabel ? undefined : colSpan}
                                        w={effectiveWidth}
                                        miw={effectiveWidth}
                                        maw={effectiveWidth}
                                    >
                                        {isClickableHeader &&
                                        pivotMenuTarget ? (
                                            <Menu position="bottom-start">
                                                <Menu.Target>
                                                    <Box
                                                        component="span"
                                                        role="button"
                                                        tabIndex={0}
                                                    >
                                                        {headerInnerContent}
                                                    </Box>
                                                </Menu.Target>
                                                <Menu.Dropdown>
                                                    {renderSortMenu?.(
                                                        pivotMenuTarget,
                                                    )}
                                                </Menu.Dropdown>
                                            </Menu>
                                        ) : (
                                            headerInnerContent
                                        )}
                                        {canResize && (
                                            <div
                                                className={
                                                    resizeHandleClassName
                                                }
                                                role="separator"
                                                aria-orientation="vertical"
                                                onMouseDown={(e) =>
                                                    handleResizeStart(
                                                        e,
                                                        widthSource,
                                                    )
                                                }
                                            />
                                        )}
                                    </Table.CellHead>
                                );
                            },
                        )}
                        {/* render the total label */}
                        {hasRowTotals
                            ? renderColumns(
                                  sectionWindows.totals,
                                  data.rowTotalFields?.[headerRowIndex]
                                      ?.length ?? 0,
                                  (headerColIndex) => {
                                      const totalLabel =
                                          data.rowTotalFields?.[
                                              headerRowIndex
                                          ]?.[headerColIndex];
                                      return totalLabel ? (
                                          <Table.CellHead
                                              key={`header-total-${headerRowIndex}-${headerColIndex}`}
                                              aria-colindex={ariaColumnIndex(
                                                  totalsStart + headerColIndex,
                                              )}
                                              isMinimal={isMinimal}
                                              withBoldFont
                                              withMinimalWidth={
                                                  !hasCustomWidths
                                              }
                                          >
                                              {totalLabel.fieldId
                                                  ? `Total ${getFieldLabel(totalLabel.fieldId)}`
                                                  : `Total`}
                                          </Table.CellHead>
                                      ) : (
                                          <Table.Cell
                                              key={`header-total-${headerRowIndex}-${headerColIndex}`}
                                              aria-colindex={ariaColumnIndex(
                                                  totalsStart + headerColIndex,
                                              )}
                                              isMinimal={isMinimal}
                                              withMinimalWidth={
                                                  !hasCustomWidths
                                              }
                                          />
                                      );
                                  },
                              )
                            : null}
                    </Table.Row>
                ))}
            </Table.Head>

            <Table.Body>
                {paddingTop > 0 && (
                    <VirtualizedArea
                        cellCount={renderedColumnCount}
                        height={paddingTop}
                    />
                )}

                {renderedBodyRows.map(({ renderRow, renderIndex }) => {
                    if (!renderRow) return null;

                    const { row } = renderRow;
                    const isMetricSubtotal =
                        renderRow.kind === 'metricSubtotal';
                    const dataRowIndex =
                        renderRow.kind === 'standard'
                            ? renderRow.dataRowIndex
                            : null;

                    const toggleExpander = row.getToggleExpandedHandler();

                    // Row-level conditional formatting (PROD-8058): evaluate
                    // once per row using a representative data column's pivot
                    // context, then paint every cell in the row.
                    const representativeHeaderInfo =
                        conditionalFormattings.length > 0
                            ? visibleColumns.find((column) => {
                                  const m = column.columnDef.meta;
                                  return (
                                      column.id !== ROW_NUMBER_COLUMN_ID &&
                                      m?.type !== 'indexValue' &&
                                      m?.type !== 'label' &&
                                      m?.type !== 'rowTotal'
                                  );
                              })?.columnDef.meta?.headerInfo
                            : undefined;

                    const rowLevelFields =
                        isMetricSubtotal || conditionalFormattings.length === 0
                            ? {}
                            : representativeHeaderInfo
                              ? data.pivotConfig.metricsAsRows &&
                                dataRowIndex !== null
                                  ? buildRowFieldsForMetricsAsRows(
                                        dataRowIndex,
                                        representativeHeaderInfo,
                                    )
                                  : buildRowFieldsFromVisibleCells(
                                        row,
                                        representativeHeaderInfo,
                                    )
                              : buildRowFieldsFromVisibleCells(row, undefined);

                    const rowBackgroundColor = getRowConditionalFormattingColor(
                        {
                            conditionalFormattings,
                            rowFields: rowLevelFields,
                            minMaxMap,
                        },
                    );

                    const rowConditionalFormattingConfig =
                        getRowConditionalFormattingConfig({
                            conditionalFormattings,
                            rowFields: rowLevelFields,
                            minMaxMap,
                        });

                    const renderCells = (
                        render: (
                            cell: Cell<ResultRow, unknown>,
                            index: number,
                        ) => React.ReactNode,
                    ) => {
                        if (!columnWindow)
                            return row.getVisibleCells().map(render);
                        return renderColumns(
                            columnWindow,
                            visibleColumns.length,
                            (index) => {
                                const column = visibleColumns[index];
                                const cell = createCell(
                                    table,
                                    row,
                                    column,
                                    column.id,
                                );
                                return render(cell, index);
                            },
                        );
                    };

                    return (
                        <Table.Row
                            key={
                                isMetricSubtotal
                                    ? `subtotal-${row.id}-${renderRow.metricFieldId}`
                                    : `row-${row.id}`
                            }
                            index={renderIndex}
                        >
                            {renderCells((cell, colIndex) => {
                                // Measure body cell widths in the first row only.
                                // Column widths are uniform across rows (CSS table
                                // layout), so one measurement per column is enough.
                                const measureRef =
                                    renderIndex === 0 &&
                                    frozenLayout.has(cell.column.id)
                                        ? measureCellRef(cell.column.id)
                                        : undefined;
                                if (cell.column.id === ROW_NUMBER_COLUMN_ID) {
                                    const rowNumberStickyBody =
                                        frozenLayout.size > 0
                                            ? {
                                                  className:
                                                      pivotStyles.stickyColumn,
                                              }
                                            : ({} as {
                                                  className?: string;
                                              });
                                    return (
                                        <Table.Cell
                                            key={cell.id}
                                            aria-colindex={ariaColumnIndex(
                                                colIndex,
                                            )}
                                            ref={measureRef}
                                            className={
                                                rowNumberStickyBody.className
                                            }
                                            isMinimal={isMinimal}
                                            w={rowNumberWidth}
                                            miw={rowNumberWidth}
                                            maw={rowNumberWidth}
                                        >
                                            {/* Suppress the row number on
                                             * group-header rows when we're
                                             * in grouping-only mode — those
                                             * rows act as visual headers
                                             * for the merged dim value, not
                                             * data rows, so a counter on
                                             * them reads as a parallel
                                             * sequence interleaved with the
                                             * leaf-row counter. */}
                                            {isMetricSubtotal ||
                                            (groupingOnlyMode &&
                                                row.getIsGrouped())
                                                ? null
                                                : flexRender(
                                                      cell.column.columnDef
                                                          .cell,
                                                      cell.getContext(),
                                                  )}
                                        </Table.Cell>
                                    );
                                }

                                // Grouping-only mode: merge repeated row-index
                                // dimension values with rowSpan. The block's
                                // first rendered row renders the value spanning
                                // the rest of the block within the rendered
                                // rows; absorbed rows render no <td> so the
                                // span covers their position.
                                const columnSpans =
                                    rowSpanMergesByColumnId?.get(
                                        cell.column.id,
                                    );
                                const rowSpanMerge = getWindowedRowSpanMerge(
                                    columnSpans,
                                    renderIndex,
                                    firstRenderedRowIndex,
                                    lastRenderedRowIndex,
                                );
                                if (
                                    rowSpanMerge &&
                                    !rowSpanMerge.isBlockStart
                                ) {
                                    return null;
                                }
                                const blockRowCount =
                                    rowSpanMerge && columnSpans
                                        ? columnSpans[
                                              rowSpanMerge.blockStartRow
                                          ].rowSpan
                                        : 1;

                                const meta = cell.column.columnDef.meta;
                                const isRowTotal = meta?.type === 'rowTotal';
                                const isDataColumn =
                                    meta?.type !== 'indexValue' &&
                                    meta?.type !== 'label' &&
                                    !isRowTotal;
                                const metricFieldId = isMetricSubtotal
                                    ? renderRow.metricFieldId
                                    : dataRowIndex !== null
                                      ? data.indexValues[dataRowIndex]?.find(
                                            (indexValue) =>
                                                indexValue.type === 'label',
                                        )?.fieldId
                                      : undefined;
                                let item = meta?.item;

                                if (
                                    data.pivotConfig.metricsAsRows &&
                                    (isDataColumn || isRowTotal) &&
                                    metricFieldId
                                ) {
                                    item = getField(metricFieldId);
                                } else if (
                                    item &&
                                    isDimension(item) &&
                                    dataRowIndex !== null
                                ) {
                                    item = metricFieldId
                                        ? getField(metricFieldId)
                                        : item;
                                }

                                const fullValue =
                                    cell.getValue() as ResultRow[0];
                                const metricSubtotalValue =
                                    isMetricSubtotal &&
                                    (isDataColumn || isRowTotal)
                                        ? (() => {
                                              const groupingMatch =
                                                  getGroupingValuesAndSubtotalKey(
                                                      cell.getContext(),
                                                  );
                                              if (!groupingMatch) return null;

                                              if (isRowTotal) {
                                                  return getRowSubtotalValue(
                                                      data.groupedRowSubtotals,
                                                      groupingMatch.subtotalGroupKey,
                                                      groupingMatch.groupingValues,
                                                      renderRow.metricFieldId,
                                                  );
                                              }

                                              const subtotal =
                                                  findMatchingSubtotal(
                                                      data.groupedSubtotals?.[
                                                          groupingMatch
                                                              .subtotalGroupKey
                                                      ],
                                                      groupingMatch.groupingValues,
                                                      meta?.headerInfo ?? {},
                                                  );
                                              return getSubtotalValueFromGroup(
                                                  subtotal,
                                                  renderRow.metricFieldId,
                                              );
                                          })()
                                        : null;
                                const metricSubtotalResultValue:
                                    | ResultValue
                                    | undefined =
                                    isMetricSubtotal &&
                                    (isDataColumn || isRowTotal) &&
                                    metricSubtotalValue !== null
                                        ? {
                                              raw: metricSubtotalValue,
                                              formatted: formatItemValue(
                                                  item,
                                                  metricSubtotalValue,
                                                  false,
                                                  parameters,
                                              ),
                                          }
                                        : undefined;
                                const metricSubtotalLabelValue:
                                    | ResultValue
                                    | undefined =
                                    isMetricSubtotal && meta?.type === 'label'
                                        ? {
                                              raw: renderRow.metricFieldId,
                                              formatted:
                                                  getFieldLabel(
                                                      renderRow.metricFieldId,
                                                  ) ?? renderRow.metricFieldId,
                                          }
                                        : undefined;
                                const value = isMetricSubtotal
                                    ? isDataColumn || isRowTotal
                                        ? metricSubtotalResultValue
                                        : meta?.type === 'label'
                                          ? metricSubtotalLabelValue
                                          : meta?.type === 'indexValue' &&
                                              cell.getIsGrouped()
                                            ? fullValue?.value
                                            : undefined
                                    : fullValue?.value;

                                // In merge mode an empty pivot data cell renders
                                // blank instead of the `∅`/`-` placeholder. An
                                // empty cell still carries a value wrapper whose
                                // `raw` is null (formatted as `∅`), or no wrapper
                                // at all, so we key off `value?.raw`; a real
                                // `raw: 0`/`''` is kept.
                                const isBlankMergeDataCell =
                                    groupingOnlyMode &&
                                    isDataColumn &&
                                    value?.raw == null;

                                // Build rowFields for this cell's pivot context only
                                // This ensures field comparisons use values from the same pivot column
                                const currentHeaderInfo =
                                    cell.column.columnDef.meta?.headerInfo;

                                const rowFieldsForCell =
                                    isMetricSubtotal ||
                                    conditionalFormattings.length === 0
                                        ? {}
                                        : data.pivotConfig.metricsAsRows &&
                                            dataRowIndex !== null
                                          ? buildRowFieldsForMetricsAsRows(
                                                dataRowIndex,
                                                currentHeaderInfo,
                                            )
                                          : buildRowFieldsFromVisibleCells(
                                                row,
                                                currentHeaderInfo,
                                            );

                                const cellConditionalFormattingConfig =
                                    isMetricSubtotal
                                        ? undefined
                                        : getConditionalFormattingConfig({
                                              field: item,
                                              value: value?.raw,
                                              minMaxMap,
                                              conditionalFormattings,
                                              rowFields: rowFieldsForCell,
                                              applyTo:
                                                  ConditionalFormattingColorApplyTo.CELL,
                                          });
                                const textConditionalFormattingConfig =
                                    isMetricSubtotal
                                        ? undefined
                                        : getConditionalFormattingConfig({
                                              field: item,
                                              value: value?.raw,
                                              minMaxMap,
                                              conditionalFormattings,
                                              rowFields: rowFieldsForCell,
                                              applyTo:
                                                  ConditionalFormattingColorApplyTo.TEXT,
                                          });

                                const cellConditionalFormattingResult =
                                    getConditionalFormattingColor({
                                        field: item,
                                        value: value?.raw,
                                        config: cellConditionalFormattingConfig,
                                        minMaxMap,
                                        getColorFromRange:
                                            getEffectiveColorFromRange,
                                    });
                                const textConditionalFormattingResult =
                                    getConditionalFormattingColor({
                                        field: item,
                                        value: value?.raw,
                                        config: textConditionalFormattingConfig,
                                        minMaxMap,
                                        getColorFromRange:
                                            getEffectiveColorFromRange,
                                    });

                                const conditionalFormatting = (() => {
                                    const tooltipContent =
                                        [
                                            getConditionalFormattingDescription(
                                                item,
                                                cellConditionalFormattingConfig,
                                                rowFieldsForCell,
                                                getConditionalRuleLabelFromItem,
                                            ),
                                            getConditionalFormattingDescription(
                                                item,
                                                textConditionalFormattingConfig,
                                                rowFieldsForCell,
                                                getConditionalRuleLabelFromItem,
                                            ),
                                        ]
                                            .filter(
                                                (
                                                    description,
                                                    index,
                                                    descriptions,
                                                ) =>
                                                    description &&
                                                    descriptions.indexOf(
                                                        description,
                                                    ) === index,
                                            )
                                            .join('; ') || undefined;

                                    // No cell-level result → fall back to the row fill (if any).
                                    if (
                                        !cellConditionalFormattingResult &&
                                        !textConditionalFormattingResult
                                    ) {
                                        return rowBackgroundColor
                                            ? {
                                                  tooltipContent,
                                                  color: readableColor(
                                                      rowBackgroundColor,
                                                  ),
                                                  backgroundColor:
                                                      rowBackgroundColor,
                                              }
                                            : undefined;
                                    }

                                    const backgroundColor =
                                        cellConditionalFormattingResult &&
                                        isHexCodeColor(
                                            cellConditionalFormattingResult.color,
                                        )
                                            ? cellConditionalFormattingResult.color
                                            : rowBackgroundColor;
                                    let color: string | undefined;
                                    if (
                                        textConditionalFormattingResult &&
                                        isHexCodeColor(
                                            textConditionalFormattingResult.color,
                                        )
                                    ) {
                                        color =
                                            textConditionalFormattingResult.color;
                                    } else if (backgroundColor) {
                                        color = readableColor(backgroundColor);
                                    }

                                    if (!color && !backgroundColor) {
                                        return undefined;
                                    }

                                    return {
                                        tooltipContent,
                                        color,
                                        backgroundColor,
                                    };
                                })();

                                // Font color is set by conditionalFormatting above
                                const fontColor = conditionalFormatting?.color;

                                const textStyle =
                                    getConditionalFormattingTextStyle([
                                        cellConditionalFormattingConfig,
                                        textConditionalFormattingConfig,
                                        rowConditionalFormattingConfig,
                                    ]);

                                // Get field description for label cells (metric labels when metricsAsRows is enabled)
                                const labelFieldDescription = (() => {
                                    if (meta?.type !== 'label')
                                        return undefined;
                                    if (!metricFieldId) return undefined;
                                    const labelField = getField(metricFieldId);
                                    return isField(labelField)
                                        ? labelField.description
                                        : undefined;
                                })();

                                // The field whose `urls` apply: index cells keep
                                // their dimension even when `item` is swapped for
                                // the row metric in metricsAsRows mode.
                                const urlField =
                                    meta?.type === 'indexValue'
                                        ? meta.item
                                        : item;
                                const urlActions =
                                    isRowTotal || meta?.type === 'label'
                                        ? undefined
                                        : {
                                              field: isField(urlField)
                                                  ? urlField
                                                  : undefined,
                                              getItem: getField,
                                              getRowContext: () =>
                                                  getBodyCellTemplatedUrlRowContext(
                                                      row,
                                                      dataRowIndex,
                                                      colIndex,
                                                  ),
                                          };
                                const hasUrlActions =
                                    !!urlActions?.field?.urls?.length;

                                const suppressContextMenu =
                                    isMetricSubtotal ||
                                    ((value === undefined ||
                                        cell.getIsPlaceholder()) &&
                                        !cell.getIsAggregated() &&
                                        !cell.getIsGrouped());
                                const allowInteractions = !suppressContextMenu
                                    ? !!value?.formatted
                                    : undefined;

                                const cellWidth = meta?.width;

                                const stickyCellProps = getStickyCellProps(
                                    meta?.frozenLayout,
                                );

                                const TableCellComponent = isRowTotal
                                    ? Table.CellHead
                                    : Table.Cell;
                                return (
                                    <TableCellComponent
                                        key={cell.id}
                                        aria-colindex={ariaColumnIndex(
                                            colIndex,
                                        )}
                                        ref={measureRef}
                                        rowSpan={
                                            rowSpanMerge &&
                                            rowSpanMerge.rowSpan > 1
                                                ? rowSpanMerge.rowSpan
                                                : undefined
                                        }
                                        selectionId={
                                            rowSpanMerge
                                                ? `merged:${cell.column.id}:${rowSpanMerge.blockStartRow}`
                                                : undefined
                                        }
                                        className={
                                            [
                                                // Only top-align cells that actually
                                                // span >1 row; single-row blocks stay
                                                // centered so they don't shift up.
                                                rowSpanMerge &&
                                                rowSpanMerge.rowSpan > 1
                                                    ? pivotStyles.mergedDimCell
                                                    : undefined,
                                                stickyCellProps.className,
                                                meta?.type === 'label' &&
                                                cellWidth !== undefined
                                                    ? pivotStyles.sizedLabelCell
                                                    : undefined,
                                            ]
                                                .filter(Boolean)
                                                .join(' ') || undefined
                                        }
                                        style={{
                                            '--sticky-left':
                                                stickyCellProps.stickyLeft,
                                        }}
                                        isMinimal={isMinimal}
                                        withAlignRight={isNumericItem(item)}
                                        w={cellWidth}
                                        miw={cellWidth}
                                        maw={cellWidth}
                                        withColor={conditionalFormatting?.color}
                                        withTextStyle={textStyle ?? false}
                                        withBoldFont={meta?.type === 'label'}
                                        withBackground={
                                            conditionalFormatting?.backgroundColor ??
                                            false
                                        }
                                        withTooltip={
                                            labelFieldDescription ||
                                            conditionalFormatting?.tooltipContent
                                        }
                                        withValue={value?.formatted}
                                        withUrls={
                                            enableContextMenu &&
                                            !!allowInteractions &&
                                            hasUrlActions
                                        }
                                        withLineClamp={
                                            canClipMergedCells &&
                                            blockRowCount > 1
                                                ? getMergedValueLineClamp(
                                                      rowSpanMerge?.rowSpan ??
                                                          1,
                                                      CELL_HEIGHT,
                                                      MERGED_CELL_PADDING_Y_PX,
                                                  )
                                                : undefined
                                        }
                                        {...getPivotCellInteractionProps({
                                            enabled: enableContextMenu,
                                            withInteractions: allowInteractions,
                                            withMenu: (
                                                {
                                                    isOpen,
                                                    onClose,
                                                    onCopy,
                                                }: MenuCallbackProps,
                                                render: RenderCallback,
                                            ) => (
                                                <ValueCellMenu
                                                    opened={isOpen}
                                                    rowIndex={
                                                        dataRowIndex ??
                                                        undefined
                                                    }
                                                    colIndex={colIndex}
                                                    item={item}
                                                    urlActions={urlActions}
                                                    value={value}
                                                    getUnderlyingFieldValues={
                                                        isRowTotal ||
                                                        dataRowIndex === null
                                                            ? undefined
                                                            : (
                                                                  _rowIndex,
                                                                  targetColIndex,
                                                              ) =>
                                                                  getUnderlyingFieldValues(
                                                                      row,
                                                                      dataRowIndex,
                                                                      targetColIndex,
                                                                  )
                                                    }
                                                    onClose={onClose}
                                                    onCopy={onCopy}
                                                    isMinimal={isMinimal}
                                                >
                                                    {render()}
                                                </ValueCellMenu>
                                            ),
                                        })}
                                    >
                                        {isMetricSubtotal &&
                                        meta?.type === 'label' ? (
                                            <Text span fw={600}>
                                                {getFieldLabel(
                                                    renderRow.metricFieldId,
                                                ) ?? renderRow.metricFieldId}
                                            </Text>
                                        ) : isMetricSubtotal &&
                                          (isDataColumn || isRowTotal) ? (
                                            metricSubtotalValue === undefined &&
                                            (isRowTotal
                                                ? rowSubtotalsError
                                                : columnSubtotalsError) ? (
                                                <TotalCalculationErrorCell
                                                    error={
                                                        isRowTotal
                                                            ? rowSubtotalsError
                                                            : columnSubtotalsError
                                                    }
                                                />
                                            ) : metricSubtotalValue ===
                                                  undefined &&
                                              (isRowTotal
                                                  ? isRowSubtotalsLoading
                                                  : isSubtotalsLoading) &&
                                              isNumericItem(item) ? (
                                                <Skeleton
                                                    height={16}
                                                    width="min(60%, 50px)"
                                                    ml="auto"
                                                />
                                            ) : metricSubtotalValue ===
                                              null ? null : (
                                                <Text span fw={600}>
                                                    {value?.formatted}
                                                </Text>
                                            )
                                        ) : isMetricSubtotal &&
                                          meta?.type === 'indexValue' &&
                                          !cell.getIsGrouped() ? null : cell.getIsGrouped() ? (
                                            // Grouping-only mode (row dedup
                                            // without subtotals): suppress the
                                            // carat + group count chrome and
                                            // just render the dim value. The
                                            // expand-toggle would be a no-op
                                            // anyway since groups are forced
                                            // expanded in this mode.
                                            groupingOnlyMode ? (
                                                flexRender(
                                                    cell.column.columnDef.cell,
                                                    cell.getContext(),
                                                )
                                            ) : isMetricSubtotal &&
                                              renderRow.metricIndex >
                                                  0 ? null : (
                                                <Group gap="two" wrap="nowrap">
                                                    <Button
                                                        size="compact-xs"
                                                        variant="subtle"
                                                        classNames={{
                                                            root: pivotStyles.groupToggleButton,
                                                            section:
                                                                pivotStyles.groupToggleSection,
                                                        }}
                                                        onClick={(
                                                            e: React.MouseEvent<HTMLButtonElement>,
                                                        ) => {
                                                            e.stopPropagation();
                                                            e.preventDefault();
                                                            toggleExpander();
                                                        }}
                                                        leftSection={
                                                            <MantineIcon
                                                                size={14}
                                                                icon={
                                                                    row.getIsExpanded()
                                                                        ? IconChevronDown
                                                                        : IconChevronRight
                                                                }
                                                            />
                                                        }
                                                        c={
                                                            fontColor ??
                                                            'inherit'
                                                        }
                                                    >
                                                        {`(${
                                                            isMetricSubtotal
                                                                ? renderRow.sourceRowCount
                                                                : countSubRows(
                                                                      row,
                                                                  )
                                                        })`}
                                                    </Button>
                                                    {flexRender(
                                                        cell.column.columnDef
                                                            .cell,
                                                        cell.getContext(),
                                                    )}
                                                </Group>
                                            )
                                        ) : cell.getIsAggregated() ? (
                                            // In grouping-only mode the
                                            // aggregate row stands in for a
                                            // dedup "header" — render the dim
                                            // cells via getIsGrouped() above,
                                            // but suppress the subtotal metric
                                            // values so the row looks like a
                                            // leaf row with the dim filled in.
                                            groupingOnlyMode ? null : (
                                                flexRender(
                                                    cell.column.columnDef
                                                        .aggregatedCell ??
                                                        cell.column.columnDef
                                                            .cell,
                                                    cell.getContext(),
                                                )
                                            )
                                        ) : cell.getIsPlaceholder() ||
                                          isBlankMergeDataCell ? null : isRowTotal &&
                                          value?.raw == null &&
                                          rowTotalsError ? (
                                            <TotalCalculationErrorCell
                                                error={rowTotalsError}
                                            />
                                        ) : isRowTotal && isRowTotalsLoading ? (
                                            <Skeleton
                                                height={16}
                                                width="min(60%, 50px)"
                                                ml="auto"
                                            />
                                        ) : (
                                            flexRender(
                                                cell.column.columnDef.cell,
                                                cell.getContext(),
                                            )
                                        )}
                                    </TableCellComponent>
                                );
                            })}
                        </Table.Row>
                    );
                })}

                {paddingBottom > 0 && (
                    <VirtualizedArea
                        cellCount={renderedColumnCount}
                        height={paddingBottom}
                    />
                )}
            </Table.Body>

            {hasColumnTotals ? (
                <Table.Footer withSticky>
                    {data.columnTotals?.map((row, totalRowIndex) => {
                        const totalRowCount = data.columnTotals?.length ?? 1;
                        const stickyIndex = totalRowCount - 1 - totalRowIndex;
                        return (
                            <Table.Row
                                key={`column-total-${totalRowIndex}`}
                                index={stickyIndex}
                            >
                                {/* shows empty cell if row numbers are visible */}
                                {renderColumns(
                                    sectionWindows.rowNumbers,
                                    hideRowNumbers ? 0 : 1,
                                    () => {
                                        const footerRowNumberSticky =
                                            frozenLayout.size > 0
                                                ? {
                                                      className:
                                                          pivotStyles.stickyColumn,
                                                  }
                                                : ({} as {
                                                      className?: string;
                                                  });
                                        return (
                                            <Table.Cell
                                                key={ROW_NUMBER_COLUMN_ID}
                                                aria-colindex={ariaColumnIndex(
                                                    0,
                                                )}
                                                className={
                                                    footerRowNumberSticky.className
                                                }
                                                w={rowNumberWidth}
                                                miw={rowNumberWidth}
                                                maw={rowNumberWidth}
                                            />
                                        );
                                    },
                                )}

                                {/* render the total label */}
                                {renderColumns(
                                    sectionWindows.titles,
                                    data.columnTotalFields?.[totalRowIndex]
                                        ?.length ?? 0,
                                    (totalColIndex) => {
                                        const totalLabel =
                                            data.columnTotalFields?.[
                                                totalRowIndex
                                            ]?.[totalColIndex];
                                        const footerPivotCol =
                                            data.retrofitData.pivotColumnInfo[
                                                totalColIndex
                                            ];
                                        const footerStickyProps = footerPivotCol
                                            ? getStickyCellProps(
                                                  frozenLayout.get(
                                                      footerPivotCol.fieldId,
                                                  ),
                                              )
                                            : {};
                                        return totalLabel ? (
                                            <Table.CellHead
                                                key={`footer-total-${totalRowIndex}-${totalColIndex}`}
                                                aria-colindex={ariaColumnIndex(
                                                    titleStart + totalColIndex,
                                                )}
                                                className={
                                                    footerStickyProps.className
                                                }
                                                style={{
                                                    '--sticky-left':
                                                        footerStickyProps.stickyLeft,
                                                }}
                                                isMinimal={isMinimal}
                                                withAlignRight
                                                withBoldFont
                                            >
                                                {totalLabel.fieldId
                                                    ? `Total ${getFieldLabel(totalLabel.fieldId)}`
                                                    : `Total`}
                                            </Table.CellHead>
                                        ) : (
                                            <Table.Cell
                                                key={`footer-total-${totalRowIndex}-${totalColIndex}`}
                                                aria-colindex={ariaColumnIndex(
                                                    titleStart + totalColIndex,
                                                )}
                                                className={
                                                    footerStickyProps.className
                                                }
                                                style={{
                                                    '--sticky-left':
                                                        footerStickyProps.stickyLeft,
                                                }}
                                                isMinimal={isMinimal}
                                            />
                                        );
                                    },
                                )}

                                {renderColumns(
                                    sectionWindows.data,
                                    row.length,
                                    (totalColIndex) => {
                                        const total = row[totalColIndex];
                                        const value = data.pivotConfig
                                            .metricsAsRows
                                            ? getMetricAsRowColumnTotalValueFromAxis(
                                                  total,
                                                  totalRowIndex,
                                              )
                                            : getColumnTotalValueFromAxis(
                                                  total,
                                                  totalColIndex,
                                              );
                                        return value ? (
                                            <Table.CellHead
                                                key={`column-total-${totalRowIndex}-${totalColIndex}`}
                                                aria-colindex={ariaColumnIndex(
                                                    dataStart + totalColIndex,
                                                )}
                                                withAlignRight
                                                isMinimal={isMinimal}
                                                withBoldFont
                                                withValue={value.formatted}
                                                {...getPivotCellInteractionProps(
                                                    {
                                                        enabled:
                                                            enableContextMenu,
                                                        withInteractions: true,
                                                        withMenu: (
                                                            {
                                                                isOpen,
                                                                onClose,
                                                                onCopy,
                                                            }: MenuCallbackProps,
                                                            render: RenderCallback,
                                                        ) => (
                                                            <TotalCellMenu
                                                                opened={isOpen}
                                                                onClose={
                                                                    onClose
                                                                }
                                                                onCopy={onCopy}
                                                            >
                                                                {render()}
                                                            </TotalCellMenu>
                                                        ),
                                                    },
                                                )}
                                            >
                                                {value.formatted}
                                            </Table.CellHead>
                                        ) : columnTotalsError ? (
                                            <Table.CellHead
                                                key={`column-total-${totalRowIndex}-${totalColIndex}`}
                                                aria-colindex={ariaColumnIndex(
                                                    dataStart + totalColIndex,
                                                )}
                                                withAlignRight
                                                isMinimal={isMinimal}
                                            >
                                                <TotalCalculationErrorCell
                                                    error={columnTotalsError}
                                                />
                                            </Table.CellHead>
                                        ) : isColumnTotalsLoading ? (
                                            <Table.CellHead
                                                key={`column-total-${totalRowIndex}-${totalColIndex}`}
                                                aria-colindex={ariaColumnIndex(
                                                    dataStart + totalColIndex,
                                                )}
                                                withAlignRight
                                                isMinimal={isMinimal}
                                            >
                                                <Skeleton
                                                    height={16}
                                                    width="min(60%, 50px)"
                                                    ml="auto"
                                                />
                                            </Table.CellHead>
                                        ) : (
                                            <Table.Cell
                                                key={`footer-total-${totalRowIndex}-${totalColIndex}`}
                                                aria-colindex={ariaColumnIndex(
                                                    dataStart + totalColIndex,
                                                )}
                                                isMinimal={isMinimal}
                                            />
                                        );
                                    },
                                )}

                                {hasRowTotals
                                    ? renderColumns(
                                          sectionWindows.totals,
                                          data.rowTotalFields?.[0]?.length ?? 0,
                                          (index) => {
                                              const metricIndex = data
                                                  .pivotConfig.metricsAsRows
                                                  ? totalRowIndex
                                                  : index;
                                              const value =
                                                  getGrandTotalValueFromAxis(
                                                      data.grandTotals?.[
                                                          metricIndex
                                                      ],
                                                      metricIndex,
                                                  );
                                              return value ? (
                                                  <Table.CellHead
                                                      key={`grand-total-${totalRowIndex}-${index}`}
                                                      aria-colindex={ariaColumnIndex(
                                                          totalsStart + index,
                                                      )}
                                                      withAlignRight
                                                      isMinimal={isMinimal}
                                                      withBoldFont
                                                      withValue={
                                                          value.formatted
                                                      }
                                                      {...getPivotCellInteractionProps(
                                                          {
                                                              enabled:
                                                                  enableContextMenu,
                                                              withInteractions: true,
                                                              withMenu: (
                                                                  {
                                                                      isOpen,
                                                                      onClose,
                                                                      onCopy,
                                                                  }: MenuCallbackProps,
                                                                  render: RenderCallback,
                                                              ) => (
                                                                  <TotalCellMenu
                                                                      opened={
                                                                          isOpen
                                                                      }
                                                                      onClose={
                                                                          onClose
                                                                      }
                                                                      onCopy={
                                                                          onCopy
                                                                      }
                                                                  >
                                                                      {render()}
                                                                  </TotalCellMenu>
                                                              ),
                                                          },
                                                      )}
                                                  >
                                                      {value.formatted}
                                                  </Table.CellHead>
                                              ) : grandTotalsError ? (
                                                  <Table.CellHead
                                                      key={`grand-total-${totalRowIndex}-${index}`}
                                                      aria-colindex={ariaColumnIndex(
                                                          totalsStart + index,
                                                      )}
                                                      withAlignRight
                                                      isMinimal={isMinimal}
                                                  >
                                                      <TotalCalculationErrorCell
                                                          error={
                                                              grandTotalsError
                                                          }
                                                      />
                                                  </Table.CellHead>
                                              ) : isGrandTotalsLoading ? (
                                                  <Table.CellHead
                                                      key={`grand-total-${totalRowIndex}-${index}`}
                                                      aria-colindex={ariaColumnIndex(
                                                          totalsStart + index,
                                                      )}
                                                      withAlignRight
                                                      isMinimal={isMinimal}
                                                  >
                                                      <Skeleton
                                                          height={16}
                                                          width="min(60%, 50px)"
                                                          ml="auto"
                                                      />
                                                  </Table.CellHead>
                                              ) : (
                                                  <Table.Cell
                                                      key={`footer-empty-${totalRowIndex}-${index}`}
                                                      aria-colindex={ariaColumnIndex(
                                                          totalsStart + index,
                                                      )}
                                                      isMinimal={isMinimal}
                                                  />
                                              );
                                          },
                                      )
                                    : null}
                            </Table.Row>
                        );
                    })}
                </Table.Footer>
            ) : null}
        </Table>
    );
};

export default PivotTable;
