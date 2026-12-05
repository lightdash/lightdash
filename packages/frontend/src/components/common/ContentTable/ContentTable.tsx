import {
    Box,
    Button,
    Group,
    LoadingOverlay,
    Pagination,
    Paper,
    Skeleton,
    Stack,
    Table,
    Text,
    Title,
    UnstyledButton,
} from '@mantine/core';
import {
    IconArrowDown,
    IconArrowUp,
    IconArrowsSort,
    IconFilter,
    IconInbox,
    IconSearch,
} from '@tabler/icons-react';
import {
    createCell,
    flexRender,
    type Header,
    type Row,
    type RowData,
    type RowSelectionState,
} from '@tanstack/react-table';
import { useVirtualizer, type VirtualItem } from '@tanstack/react-virtual';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    type CSSProperties,
} from 'react';
import MantineIcon from '../MantineIcon';
import { ColumnWindowColGroup } from '../Table/ColumnWindowColGroup';
import {
    renderColumns,
    useColumnWindow,
    type ColumnWindow,
} from '../Table/useColumnWindow';
import classes from './ContentTable.module.css';
import {
    type ContentTableInstance,
    type ContentTableMantineProps,
    type ContentTablePropFactory,
} from './types';
import { getLightdashColumnDef } from './utils';

const cx = (...classNames: Array<false | null | string | undefined>) =>
    classNames.filter(Boolean).join(' ');

type SanitizedMantineProps<TElement extends HTMLElement> = Omit<
    ContentTableMantineProps<TElement>,
    'ref' | 'styles'
> & {
    className?: string;
    style?: CSSProperties;
};

const assignRef = <TElement,>(
    ref: React.Ref<TElement> | undefined,
    value: TElement | null,
) => {
    if (!ref) return;
    if (typeof ref === 'function') {
        ref(value);
        return;
    }
    ref.current = value;
};

const sanitizeMantineProps = <TElement extends HTMLElement>(
    props?: ContentTableMantineProps<TElement>,
): SanitizedMantineProps<TElement> => {
    if (!props) {
        return {};
    }
    const { ref: _ref, styles: _styles, ...rest } = props;
    return rest as SanitizedMantineProps<TElement>;
};

const mergeMantineProps = <TElement extends HTMLElement>(
    baseProps: SanitizedMantineProps<TElement>,
    overrideProps: SanitizedMantineProps<TElement>,
): SanitizedMantineProps<TElement> => ({
    ...baseProps,
    ...overrideProps,
    className: cx(baseProps.className, overrideProps.className),
    style: {
        ...baseProps.style,
        ...overrideProps.style,
    },
});

const resolveProps = <TElement extends HTMLElement, TArgs>(
    propFactory: ContentTablePropFactory<TElement, TArgs> | undefined,
    args: TArgs,
) =>
    typeof propFactory === 'function' ? propFactory(args) : (propFactory ?? {});

type ColumnSizeVars = CSSProperties & Record<`--${string}`, number>;

const sanitizeColumnIdForVar = (id: string) =>
    id.replace(/[^a-zA-Z0-9_-]/g, '_');

const getColumnSizeVarName = (type: 'col' | 'header', id: string) =>
    `--content-table-${type}-${sanitizeColumnIdForVar(id)}-size` as const;

const getColumnSizeVar = (type: 'col' | 'header', id: string) =>
    `calc(var(${getColumnSizeVarName(type, id)}) * 1px)`;

const useColumnSizeVars = <TData extends RowData>(
    table: ContentTableInstance<TData>,
) => {
    const columnSizing = table.getState().columnSizing;
    const columnSizingInfo = table.getState().columnSizingInfo;
    const headers = table.getFlatHeaders();

    return useMemo(() => {
        const vars: ColumnSizeVars = {};

        for (const [columnId, size] of Object.entries(columnSizing)) {
            vars[getColumnSizeVarName('col', columnId)] = size;
        }

        for (const header of headers) {
            vars[getColumnSizeVarName('header', header.id)] = header.getSize();
            vars[getColumnSizeVarName('col', header.column.id)] =
                header.column.getSize();
        }

        if (columnSizingInfo.isResizingColumn) {
            const resizingColumn = table.getColumn(
                String(columnSizingInfo.isResizingColumn),
            );

            if (resizingColumn) {
                vars[getColumnSizeVarName('col', resizingColumn.id)] =
                    resizingColumn.getSize();
            }
        }

        return vars;
    }, [columnSizing, columnSizingInfo, headers, table]);
};

const defaultEstimateSize = () => 44;
const TALL_SKELETON_ROW_HEIGHT = 64;
const DISPLAY_COLUMN_IDS = new Set([
    'content-table-row-actions',
    'content-table-row-numbers',
    'content-table-row-select',
]);
const ROW_SELECT_COLUMN_ID = 'content-table-row-select';

const isRowSelectColumn = (columnId: string) =>
    columnId === ROW_SELECT_COLUMN_ID;

// Applied after caller props so a caller's px cannot pad the checkbox column.
const getRowSelectCellProps = (columnId: string) =>
    isRowSelectColumn(columnId) ? ({ px: 0, ta: 'center' } as const) : {};

const getSkeletonRowHeight = <TData extends RowData>(
    table: ContentTableInstance<TData>,
) =>
    table.lightdashOptions.rowVirtualizerProps?.estimateSize?.() ??
    defaultEstimateSize();

const getSkeletonWidth = (columnId: string, columnIndex: number) => {
    if (columnId === 'content-table-row-select') return 20;
    if (columnId === 'content-table-row-actions') return 28;
    if (columnId === 'content-table-row-numbers') return 24;

    const widths = ['72%', '48%', '58%', '42%', '52%'];
    return widths[columnIndex % widths.length];
};

const SortIcon = <TData extends RowData>({
    header,
    table,
}: {
    header: Header<TData, unknown>;
    table: ContentTableInstance<TData>;
}) => {
    const sortState = header.column.getIsSorted();
    const icons = table.lightdashOptions.icons;

    if (sortState === 'asc') {
        return icons?.IconSortAscending ? (
            icons.IconSortAscending()
        ) : (
            <MantineIcon icon={IconArrowUp} size="md" color="blue.6" />
        );
    }

    if (sortState === 'desc') {
        return icons?.IconSortDescending ? (
            icons.IconSortDescending()
        ) : (
            <MantineIcon icon={IconArrowDown} size="md" color="blue.6" />
        );
    }

    return icons?.IconArrowsSort ? (
        icons.IconArrowsSort()
    ) : (
        <MantineIcon icon={IconArrowsSort} size="md" color="ldGray.5" />
    );
};

const HeaderContent = <TData extends RowData>({
    header,
}: {
    header: Header<TData, unknown>;
    isResizingColumn: boolean;
    table: ContentTableInstance<TData>;
    sortState: false | 'asc' | 'desc';
}) => {
    if (header.isPlaceholder) return null;

    return flexRender(header.column.columnDef.header, header.getContext());
};

const MemoizedHeaderContent = memo(
    HeaderContent,
    (previous, next) =>
        previous.header.id === next.header.id &&
        previous.header.isPlaceholder === next.header.isPlaceholder &&
        previous.header.column.id === next.header.column.id &&
        previous.header.column.columnDef.header ===
            next.header.column.columnDef.header &&
        previous.isResizingColumn === next.isResizingColumn &&
        previous.table === next.table &&
        previous.sortState === next.sortState,
) as typeof HeaderContent;

const HeaderCell = <TData extends RowData>({
    header,
    table,
    colIndex,
}: {
    header: Header<TData, unknown>;
    table: ContentTableInstance<TData>;
    colIndex?: number;
}) => {
    const options = table.lightdashOptions;
    const columnDef = getLightdashColumnDef(header.column);
    const headCellArgs = {
        column: header.column,
        header,
        table,
    };
    const headCellProps = mergeMantineProps(
        sanitizeMantineProps(
            resolveProps(options.mantineTableHeadCellProps, headCellArgs),
        ),
        sanitizeMantineProps(
            resolveProps(columnDef?.mantineTableHeadCellProps, headCellArgs),
        ),
    );
    const canSort = header.column.getCanSort();
    const canResize =
        options.enableColumnResizing === true && header.column.getCanResize();
    const isResizing = header.column.getIsResizing();
    const isAnyColumnResizing = Boolean(
        table.getState().columnSizingInfo.isResizingColumn,
    );
    const sortState = header.column.getIsSorted();
    const headerContent = (
        <MemoizedHeaderContent
            header={header}
            isResizingColumn={isAnyColumnResizing}
            sortState={sortState}
            table={table}
        />
    );
    // `ta` lands on the <th> as text-align, which flex wrappers ignore;
    // mirror it as a data attribute so the CSS can justify the content.
    const textAlign = headCellProps.ta ?? headCellProps.style?.textAlign;
    const contentAlign =
        textAlign === 'right' || textAlign === 'center' ? textAlign : undefined;

    return (
        <Table.Th
            {...headCellProps}
            aria-colindex={colIndex}
            {...getRowSelectCellProps(header.column.id)}
            data-align={contentAlign}
            data-resizing={isResizing || undefined}
            aria-sort={
                sortState === 'asc'
                    ? 'ascending'
                    : sortState === 'desc'
                      ? 'descending'
                      : undefined
            }
            className={cx(
                classes.headCell,
                isRowSelectColumn(header.column.id) && classes.rowSelectCell,
                headCellProps.className,
            )}
            w={getColumnSizeVar('header', header.id)}
        >
            {canSort ? (
                <UnstyledButton
                    className={classes.sortButton}
                    onClick={header.column.getToggleSortingHandler()}
                >
                    <span className={classes.headerLabel}>{headerContent}</span>
                    <span className={classes.sortIcon}>
                        <SortIcon header={header} table={table} />
                    </span>
                </UnstyledButton>
            ) : (
                <div className={classes.headCellContent}>
                    <span className={classes.headerLabel}>{headerContent}</span>
                </div>
            )}

            {canResize ? (
                <Box
                    className={classes.resizeHandle}
                    onDoubleClick={() => header.column.resetSize()}
                    onMouseDown={header.getResizeHandler()}
                    onTouchStart={header.getResizeHandler()}
                />
            ) : null}
        </Table.Th>
    );
};

const FooterCell = <TData extends RowData>({
    header,
    table,
    colIndex,
}: {
    header: Header<TData, unknown>;
    table: ContentTableInstance<TData>;
    colIndex?: number;
}) => {
    const options = table.lightdashOptions;
    const footerCellProps = sanitizeMantineProps(
        resolveProps(options.mantineTableFooterCellProps, {
            column: header.column,
            header,
            table,
        }),
    );
    const footerContent = flexRender(
        header.column.columnDef.footer,
        header.getContext(),
    );

    return (
        <Table.Th
            {...footerCellProps}
            aria-colindex={colIndex}
            {...getRowSelectCellProps(header.column.id)}
            className={cx(
                classes.footerCell,
                isRowSelectColumn(header.column.id) && classes.rowSelectCell,
                footerCellProps.className,
            )}
            w={getColumnSizeVar('header', header.id)}
        >
            {footerContent}
        </Table.Th>
    );
};

const SkeletonRows = <TData extends RowData>({
    table,
    columnWindow,
}: {
    table: ContentTableInstance<TData>;
    columnWindow?: ColumnWindow;
}) => {
    const columns = table.getVisibleLeafColumns();
    const skeletonRowHeight = getSkeletonRowHeight(table);
    const isTallRow = skeletonRowHeight >= TALL_SKELETON_ROW_HEIGHT;
    const firstContentColumnId = columns.find(
        (column) => !DISPLAY_COLUMN_IDS.has(column.id),
    )?.id;

    return Array.from({ length: 8 }, (_, rowIndex) => (
        <Table.Tr key={rowIndex} className={classes.bodyRow}>
            {renderColumns(columnWindow, columns.length, (columnIndex) => {
                const column = columns[columnIndex];
                return (
                    <Table.Td
                        key={column.id}
                        {...getRowSelectCellProps(column.id)}
                        className={cx(
                            classes.bodyCell,
                            classes.skeletonCell,
                            isRowSelectColumn(column.id) &&
                                classes.rowSelectCell,
                        )}
                        h={skeletonRowHeight}
                        w={getColumnSizeVar('col', column.id)}
                    >
                        <div className={classes.skeletonStack}>
                            <Skeleton
                                className={classes.skeletonLine}
                                height={isTallRow ? 14 : 12}
                                radius="xl"
                                width={getSkeletonWidth(column.id, columnIndex)}
                            />
                            {isTallRow && column.id === firstContentColumnId ? (
                                <Skeleton
                                    className={classes.skeletonLineSecondary}
                                    height={10}
                                    radius="xl"
                                    width={rowIndex % 2 === 0 ? '42%' : '34%'}
                                />
                            ) : null}
                        </div>
                    </Table.Td>
                );
            })}
        </Table.Tr>
    ));
};

type BodyRowsProps<TData extends RowData> = {
    table: ContentTableInstance<TData>;
    columnWindow?: ColumnWindow;
    rows: Row<TData>[];
    virtualRows?: VirtualItem[];
    measureElement?: (element: HTMLTableRowElement | null) => void;
    editingCellId: string | null;
    isResizingColumn: boolean;
    rowSelection: RowSelectionState;
    visibleColumnIds: string;
};

type BodyRowItem<TData extends RowData> = {
    row: Row<TData>;
    virtualRow?: VirtualItem;
    isDetail: boolean;
};

const getBodyRowItems = <TData extends RowData>(
    rows: Row<TData>[],
    virtualRows: VirtualItem[] | undefined,
    withDetailRows: boolean,
): BodyRowItem<TData>[] => {
    const itemsPerRow = withDetailRows ? 2 : 1;
    if (virtualRows) {
        return virtualRows.flatMap((virtualRow) => {
            const row = rows[Math.floor(virtualRow.index / itemsPerRow)];
            return row
                ? [
                      {
                          row,
                          virtualRow,
                          isDetail: virtualRow.index % itemsPerRow === 1,
                      },
                  ]
                : [];
        });
    }
    return rows.flatMap((row) =>
        withDetailRows
            ? [
                  { row, isDetail: false },
                  { row, isDetail: true },
              ]
            : [{ row, isDetail: false }],
    );
};

const BodyRows = <TData extends RowData>({
    table,
    columnWindow,
    rows,
    virtualRows,
    measureElement,
}: BodyRowsProps<TData>) => {
    const options = table.lightdashOptions;
    const columns = table.getVisibleLeafColumns();
    const columnSpan = columnWindow?.slots.length ?? columns.length;
    const withDetailRows = options.renderDetailPanel !== undefined;
    const rowsToRender = getBodyRowItems(rows, virtualRows, withDetailRows);
    const renderDetailPanel = (row: Row<TData>) => {
        const panel = options.renderDetailPanel?.({ row, table });
        return panel === null || panel === undefined || panel === false
            ? null
            : panel;
    };

    return (
        <>
            {rowsToRender.map(({ row, virtualRow, isDetail }) => {
                const isLastDataRow = row === rows[rows.length - 1];

                if (isDetail) {
                    const panel = renderDetailPanel(row);
                    return (
                        <Table.Tr
                            key={`${row.id}-detail`}
                            hidden={panel === null}
                            className={cx(isLastDataRow && classes.lastBodyRow)}
                            data-index={virtualRow?.index}
                            ref={virtualRow ? measureElement : undefined}
                        >
                            {panel === null ? null : (
                                <Table.Td
                                    className={classes.detailCell}
                                    colSpan={columnSpan}
                                >
                                    {panel}
                                </Table.Td>
                            )}
                        </Table.Tr>
                    );
                }

                const rowProps = sanitizeMantineProps(
                    resolveProps(options.mantineTableBodyRowProps, {
                        row,
                        table,
                    }),
                );
                const hasOpenDetail =
                    withDetailRows && renderDetailPanel(row) !== null;
                const cells = columnWindow ? undefined : row.getVisibleCells();

                return (
                    <Table.Tr
                        {...rowProps}
                        key={row.id}
                        className={cx(
                            classes.bodyRow,
                            rowProps.onClick !== undefined &&
                                classes.clickableRow,
                            row.getIsSelected() && classes.rowSelected,
                            isLastDataRow &&
                                !hasOpenDetail &&
                                classes.lastBodyRow,
                            rowProps.className,
                        )}
                        data-index={virtualRow?.index}
                        ref={virtualRow ? measureElement : undefined}
                    >
                        {renderColumns(
                            columnWindow,
                            cells?.length ?? columns.length,
                            (index) => {
                                const column = columns[index];
                                const cell = cells
                                    ? cells[index]
                                    : createCell(table, row, column, column.id);
                                const columnDef = getLightdashColumnDef(
                                    cell.column,
                                );
                                const cellArgs = {
                                    cell,
                                    column: cell.column,
                                    row,
                                    table,
                                };
                                const cellProps = mergeMantineProps(
                                    sanitizeMantineProps(
                                        resolveProps(
                                            options.mantineTableBodyCellProps,
                                            cellArgs,
                                        ),
                                    ),
                                    sanitizeMantineProps(
                                        resolveProps(
                                            columnDef?.mantineTableBodyCellProps,
                                            cellArgs,
                                        ),
                                    ),
                                );

                                return (
                                    <Table.Td
                                        {...cellProps}
                                        aria-colindex={
                                            columnWindow ? index + 1 : undefined
                                        }
                                        {...getRowSelectCellProps(
                                            cell.column.id,
                                        )}
                                        key={cell.id}
                                        className={cx(
                                            classes.bodyCell,
                                            isRowSelectColumn(cell.column.id) &&
                                                classes.rowSelectCell,
                                            cellProps.className,
                                        )}
                                        w={getColumnSizeVar(
                                            'col',
                                            cell.column.id,
                                        )}
                                    >
                                        {options.enableEditing &&
                                        columnDef?.Edit &&
                                        table.lightdashState.editingCell?.id ===
                                            cell.id
                                            ? columnDef.Edit({
                                                  ...cell.getContext(),
                                                  cell,
                                                  row,
                                                  table,
                                              })
                                            : flexRender(
                                                  cell.column.columnDef.cell,
                                                  cell.getContext(),
                                              )}
                                    </Table.Td>
                                );
                            },
                        )}
                    </Table.Tr>
                );
            })}
        </>
    );
};

const areVirtualRowsEqual = (
    previousRows: VirtualItem[] | undefined,
    nextRows: VirtualItem[] | undefined,
) => {
    if (previousRows === nextRows) return true;
    if (!previousRows || !nextRows) return previousRows === nextRows;
    if (previousRows.length !== nextRows.length) return false;

    return previousRows.every((previousRow, index) => {
        const nextRow = nextRows[index];
        return (
            nextRow !== undefined &&
            previousRow.index === nextRow.index &&
            previousRow.start === nextRow.start &&
            previousRow.size === nextRow.size
        );
    });
};

const MemoizedBodyRows = memo(BodyRows, (previous, next) => {
    if (!previous.isResizingColumn && !next.isResizingColumn) {
        return false;
    }

    return (
        previous.rows === next.rows &&
        previous.rowSelection === next.rowSelection &&
        previous.editingCellId === next.editingCellId &&
        previous.columnWindow === next.columnWindow &&
        previous.visibleColumnIds === next.visibleColumnIds &&
        areVirtualRowsEqual(previous.virtualRows, next.virtualRows)
    );
}) as typeof BodyRows;

const DefaultBottomToolbar = <TData extends RowData>({
    table,
}: {
    table: ContentTableInstance<TData>;
}) => {
    if (table.lightdashOptions.enablePagination === false) {
        return null;
    }

    const pageCount = table.getPageCount();

    if (pageCount <= 1) {
        return null;
    }

    return (
        <Group
            justify="space-between"
            px="md"
            py="sm"
            className={classes.bottomToolbar}
        >
            <Text c="dimmed" fz="xs" fw={500}>
                {table.getFilteredRowModel().rows.length} rows
            </Text>
            <Pagination
                size="xs"
                total={pageCount}
                value={table.getState().pagination.pageIndex + 1}
                onChange={(page) => table.setPageIndex(page - 1)}
            />
        </Group>
    );
};

const DefaultEmptyState = <TData extends RowData>({
    table,
}: {
    table: ContentTableInstance<TData>;
}) => {
    const emptyState = table.lightdashOptions.emptyState;
    const search = emptyState?.search?.trim();
    const isFiltered = Boolean(search) || emptyState?.hasActiveFilters === true;
    const entityName = emptyState?.entityName ?? 'records';
    const fallbackMessage = isFiltered
        ? emptyState?.filteredMessage
        : emptyState?.emptyMessage;
    const title =
        emptyState?.title ??
        fallbackMessage ??
        (search
            ? `No ${entityName} matching "${search}"`
            : isFiltered
              ? `No ${entityName} match the current filters`
              : `No ${entityName} yet`);
    const description =
        emptyState?.description ??
        (search && !fallbackMessage ? 'Try a different search term.' : null);
    const icon = search ? IconSearch : isFiltered ? IconFilter : IconInbox;
    const canClearFilters = isFiltered && emptyState?.onClearFilters;

    return (
        <div className={classes.emptyState}>
            <MantineIcon
                icon={icon}
                size="3xl"
                color="ldGray.4"
                className={classes.emptyStateIcon}
            />
            <Stack align="center" gap={4} maw={360}>
                <Title order={5} c="foreground" ta="center">
                    {title}
                </Title>
                {description ? (
                    <Text fz="sm" c="dimmed" ta="center">
                        {description}
                    </Text>
                ) : null}
            </Stack>
            {canClearFilters || emptyState?.action ? (
                <Group gap="xs">
                    {canClearFilters ? (
                        <Button
                            variant="default"
                            size="xs"
                            onClick={emptyState.onClearFilters}
                        >
                            Clear all filters
                        </Button>
                    ) : null}
                    {emptyState?.action}
                </Group>
            ) : null}
        </div>
    );
};

export const ContentTable = <TData extends RowData>({
    table,
}: {
    table: ContentTableInstance<TData>;
}) => {
    const options = table.lightdashOptions;
    const runtimeState = table.lightdashState;
    const containerRef = table.refs.tableContainerRef;
    const rows = table.getRowModel().rows;
    const visibleColumns = table.getVisibleLeafColumns();
    const columnSizeVars = useColumnSizeVars(table);
    const layout = useMemo(
        () =>
            options.enableColumnVirtualization
                ? visibleColumns.map((column) => ({
                      id: column.id,
                      width: columnSizeVars[
                          getColumnSizeVarName('col', column.id)
                      ],
                  }))
                : [],
        [options.enableColumnVirtualization, visibleColumns, columnSizeVars],
    );
    const columnWindow = useColumnWindow(containerRef, layout);
    const columnSpan = columnWindow?.slots.length ?? visibleColumns.length;
    const visibleColumnIds = useMemo(
        () => visibleColumns.map((column) => column.id).join('|'),
        [visibleColumns],
    );
    const enableVirtualization = options.enableRowVirtualization === true;
    const sortingState = table.getState().sorting;
    const globalFilterState = table.getState().globalFilter;
    const rowSelectionState = table.getState().rowSelection;
    const editingCellId = runtimeState.editingCell?.id ?? null;
    const isResizingColumn = Boolean(
        table.getState().columnSizingInfo.isResizingColumn,
    );
    const withDetailRows = options.renderDetailPanel !== undefined;
    const estimateRowSize =
        options.rowVirtualizerProps?.estimateSize ?? defaultEstimateSize;
    const rowVirtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
        count: withDetailRows ? rows.length * 2 : rows.length,
        enabled: enableVirtualization,
        estimateSize: withDetailRows
            ? (index) => (index % 2 === 1 ? 0 : estimateRowSize())
            : estimateRowSize,
        getScrollElement: () => containerRef.current,
        overscan: options.rowVirtualizerProps?.overscan ?? 10,
    });
    const virtualRows = enableVirtualization
        ? rowVirtualizer.getVirtualItems()
        : undefined;
    const paddingTop = virtualRows?.[0]?.start ?? 0;
    const paddingBottom = useMemo(() => {
        if (!virtualRows || virtualRows.length === 0) return 0;
        const lastVirtualRow = virtualRows[virtualRows.length - 1];
        if (!lastVirtualRow) return 0;
        return rowVirtualizer.getTotalSize() - lastVirtualRow.end;
    }, [rowVirtualizer, virtualRows]);

    useEffect(() => {
        if (options.rowVirtualizerInstanceRef) {
            options.rowVirtualizerInstanceRef.current = rowVirtualizer;
        }
    }, [options.rowVirtualizerInstanceRef, rowVirtualizer]);

    useEffect(() => {
        if (!enableVirtualization) return;
        rowVirtualizer.scrollToIndex(0);
    }, [enableVirtualization, globalFilterState, rowVirtualizer, sortingState]);

    const handleContainerRef = useCallback(
        (node: HTMLDivElement | null) => {
            containerRef.current = node;
            assignRef(options.mantineTableContainerProps?.ref, node);
        },
        [containerRef, options.mantineTableContainerProps?.ref],
    );

    const paperProps = sanitizeMantineProps(options.mantinePaperProps);
    const containerProps = sanitizeMantineProps(
        options.mantineTableContainerProps,
    );
    const containerStyle = useMemo(
        () => ({ ...columnSizeVars, ...containerProps.style }),
        [columnSizeVars, containerProps.style],
    );
    // Column borders are drawn by this module, not by Mantine's data attribute.
    const { withColumnBorders, ...tableProps } = sanitizeMantineProps(
        options.mantineTableProps,
    ) as SanitizedMantineProps<HTMLTableElement> &
        Omit<NonNullable<typeof options.mantineTableProps>, 'ref' | 'styles'>;
    const headRowProps = sanitizeMantineProps(options.mantineTableHeadRowProps);
    const headProps = sanitizeMantineProps(options.mantineTableHeadProps);
    const bodyProps = sanitizeMantineProps(options.mantineTableBodyProps);
    const topToolbar = options.renderTopToolbar?.({ table });
    const bottomToolbar = options.renderBottomToolbar?.({ table }) ?? (
        <DefaultBottomToolbar table={table} />
    );
    const hasCustomEmptyRowsFallback =
        options.renderEmptyRowsFallback !== undefined;
    const emptyRowsFallback = hasCustomEmptyRowsFallback ? (
        <div className={classes.emptyState}>
            {options.renderEmptyRowsFallback?.({ table })}
        </div>
    ) : (
        <DefaultEmptyState table={table} />
    );
    const showSkeletons =
        runtimeState.showSkeletons ||
        (runtimeState.isLoading && rows.length === 0);
    const isEmpty = !showSkeletons && rows.length === 0;
    const footerGroups = table.getFooterGroups();
    const hasFooter = useMemo(
        () =>
            footerGroups.some((footerGroup) =>
                footerGroup.headers.some(
                    (header) => header.column.columnDef.footer,
                ),
            ),
        [footerGroups],
    );

    return (
        <Paper
            {...paperProps}
            className={cx(classes.paper, paperProps.className)}
        >
            <LoadingOverlay
                loaderProps={{ color: 'gray', size: 'sm' }}
                overlayProps={{
                    backgroundOpacity: 0.28,
                    blur: 1,
                    radius: 'sm',
                }}
                visible={runtimeState.showLoadingOverlay}
                {...options.mantineLoadingOverlayProps}
            />
            {options.enableTopToolbar !== false && topToolbar ? (
                <div className={classes.topToolbar}>{topToolbar}</div>
            ) : null}
            {runtimeState.showProgressBars ? (
                <div
                    aria-label="Loading table rows"
                    className={classes.progress}
                />
            ) : null}
            <Box
                {...containerProps}
                ref={handleContainerRef}
                className={cx(
                    classes.container,
                    isEmpty && classes.containerEmpty,
                    containerProps.className,
                )}
                // oxlint-disable-next-line lightdash-ui/no-inline-style-prop
                style={containerStyle}
            >
                <Table
                    {...tableProps}
                    data-resizing={isResizingColumn || undefined}
                    className={cx(
                        classes.table,
                        isEmpty && classes.tableEmpty,
                        tableProps.highlightOnHover === true &&
                            classes.highlightOnHover,
                        withColumnBorders === true && classes.columnBorders,
                        tableProps.className,
                    )}
                    miw={
                        columnWindow
                            ? `${columnWindow.width}px`
                            : table.getTotalSize()
                    }
                    {...(columnWindow && {
                        w: `${columnWindow.width}px`,
                        'aria-colcount': visibleColumns.length,
                    })}
                >
                    {columnWindow ? (
                        <ColumnWindowColGroup columnWindow={columnWindow} />
                    ) : (
                        <colgroup>
                            {visibleColumns.map((column) => (
                                <Box
                                    component="col"
                                    key={column.id}
                                    w={getColumnSizeVar('col', column.id)}
                                />
                            ))}
                        </colgroup>
                    )}
                    <Table.Thead
                        {...headProps}
                        className={cx(
                            options.enableStickyHeader === false
                                ? undefined
                                : classes.head,
                            headProps.className,
                        )}
                    >
                        {table.getHeaderGroups().map((headerGroup) => (
                            <Table.Tr
                                {...headRowProps}
                                key={headerGroup.id}
                                className={cx(
                                    classes.headRow,
                                    headRowProps.className,
                                )}
                            >
                                {renderColumns(
                                    columnWindow,
                                    headerGroup.headers.length,
                                    (index) => {
                                        const header =
                                            headerGroup.headers[index];
                                        return (
                                            <HeaderCell
                                                key={header.id}
                                                header={header}
                                                table={table}
                                                colIndex={
                                                    columnWindow
                                                        ? index + 1
                                                        : undefined
                                                }
                                            />
                                        );
                                    },
                                )}
                            </Table.Tr>
                        ))}
                    </Table.Thead>
                    <Table.Tbody
                        {...bodyProps}
                        className={cx(bodyProps.className)}
                    >
                        {paddingTop > 0 ? (
                            <Table.Tr>
                                <Table.Td
                                    className={classes.fillerCell}
                                    colSpan={columnSpan}
                                    h={paddingTop}
                                />
                            </Table.Tr>
                        ) : null}

                        {showSkeletons ? (
                            <SkeletonRows
                                table={table}
                                columnWindow={columnWindow}
                            />
                        ) : rows.length > 0 ? (
                            <MemoizedBodyRows
                                columnWindow={columnWindow}
                                editingCellId={editingCellId}
                                isResizingColumn={isResizingColumn}
                                measureElement={rowVirtualizer.measureElement}
                                rows={rows}
                                rowSelection={rowSelectionState}
                                table={table}
                                virtualRows={virtualRows}
                                visibleColumnIds={visibleColumnIds}
                            />
                        ) : (
                            <Table.Tr>
                                <Table.Td
                                    className={classes.emptyCell}
                                    colSpan={columnSpan}
                                >
                                    {runtimeState.showAlertBanner ? (
                                        <div className={classes.emptyState}>
                                            Unable to load rows
                                        </div>
                                    ) : (
                                        emptyRowsFallback
                                    )}
                                </Table.Td>
                            </Table.Tr>
                        )}

                        {paddingBottom > 0 ? (
                            <Table.Tr>
                                <Table.Td
                                    className={classes.fillerCell}
                                    colSpan={columnSpan}
                                    h={paddingBottom}
                                />
                            </Table.Tr>
                        ) : null}
                    </Table.Tbody>
                    {hasFooter ? (
                        <Table.Tfoot className={classes.foot}>
                            {footerGroups.map((footerGroup) => (
                                <Table.Tr key={footerGroup.id}>
                                    {renderColumns(
                                        columnWindow,
                                        footerGroup.headers.length,
                                        (index) => {
                                            const header =
                                                footerGroup.headers[index];
                                            return (
                                                <FooterCell
                                                    key={header.id}
                                                    header={header}
                                                    table={table}
                                                    colIndex={
                                                        columnWindow
                                                            ? index + 1
                                                            : undefined
                                                    }
                                                />
                                            );
                                        },
                                    )}
                                </Table.Tr>
                            ))}
                        </Table.Tfoot>
                    ) : null}
                </Table>
            </Box>
            {options.enableBottomToolbar !== false && bottomToolbar ? (
                <div className={classes.bottomToolbar}>{bottomToolbar}</div>
            ) : null}
        </Paper>
    );
};
