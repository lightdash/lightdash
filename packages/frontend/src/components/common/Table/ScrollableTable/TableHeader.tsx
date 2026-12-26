import { isField, isTableCalculation } from '@lightdash/common';
import { Box, Tooltip } from '@mantine/core';
import { flexRender } from '@tanstack/react-table';
import { isEqual } from 'es-toolkit/compat';
import React, { useEffect, type FC } from 'react';
import { SortableItem } from '../../Sortable/Sortable';
import { ROW_NUMBER_COLUMN_ID } from '../constants';
import { getGroupedDimensionColumnIds } from '../getGroupedDimensionColumnIds';
import {
    Th,
    ThActionsContainer,
    ThContainer,
    ThLabelContainer,
} from '../Table.styles';
import { useColumnResize } from '../useColumnResize';
import { renderColumnGroups, type ColumnWindow } from '../useColumnWindow';
import { useTableContext } from '../useTableContext';
import { HeaderDnD } from './HeaderDnD';
import classes from './HeaderDnD.module.css';

interface TableHeaderProps {
    headerHeight?: number;
    onDragColumnChange: (id?: string) => void;
    onFocusColumnChange: (id?: string) => void;
    columnWindow?: ColumnWindow;
    minimal?: boolean;
    showSubtotals?: boolean;
}

/**
 * Walkthrough result for manage:CustomSqlTableCalculations: the new column's
 * header in the results table (absent until a calculation exists).
 */
const tableCalculationTourProps = {
    'data-tour-anchor': 'table-calculation-column',
    'data-tour-scope': 'manage:CustomSqlTableCalculations',
    'data-tour-step': '1',
    'data-tour-route': '/projects/:projectUuid/saved/:savedQueryUuid/edit',
    'data-tour-label': 'The calculation is a new column',
    'data-tour-docs':
        'explore/table-calculations.mdx#when-to-use-table-calculations:3',
    'data-tour-return': 'none',
    'data-tour-resultdocs': 'explore/table-calculations.mdx#intro:1',
};

const TableHeader: FC<TableHeaderProps> = ({
    headerHeight,
    onDragColumnChange,
    onFocusColumnChange,
    columnWindow,
    minimal = false,
    showSubtotals = true,
}) => {
    const { table, headerContextMenu, columns, onColumnWidthChange } =
        useTableContext();
    const HeaderContextMenu = headerContextMenu;
    const { handleResizeStart, resizeHandleClassName } = useColumnResize({
        onColumnWidthChange,
        restoreStylesOnRelease: false,
    });

    useEffect(() => {
        if (showSubtotals) {
            const sortedColumns = getGroupedDimensionColumnIds(
                columns,
                table.getState().columnOrder,
            );

            if (!isEqual(sortedColumns, table.getState().grouping)) {
                table.setGrouping(sortedColumns);
            }
        } else {
            if (table.getState().grouping.length > 0) {
                table.resetGrouping();
            }
        }
    }, [showSubtotals, columns, headerContextMenu, table]);

    if (columns.length <= 0) {
        return null;
    }

    return (
        <Box component="thead" data-testid="table-header" h={headerHeight}>
            {table.getHeaderGroups().map((headerGroup) => (
                <HeaderDnD
                    key={headerGroup.id}
                    headerGroup={headerGroup}
                    onDragColumnChange={onDragColumnChange}
                    windowed={!!columnWindow}
                >
                    {renderColumnGroups(
                        columnWindow,
                        headerGroup.headers,
                        (index, colSpan, firstColumnIndex) => {
                            const header = headerGroup.headers[index];
                            const meta = header.column.columnDef.meta;
                            const titleLabel =
                                meta?.labelOverride?.trim() ||
                                (isField(meta?.item) && meta.item.label
                                    ? meta.item.label
                                    : undefined);
                            const tooltipDescription =
                                meta?.item && isField(meta.item)
                                    ? meta.item.description
                                    : undefined;
                            const tooltipContext = meta?.headerContext;
                            const tooltipDetails = [
                                tooltipContext,
                                tooltipDescription,
                            ].filter((detail): detail is string => !!detail);
                            const tooltipLabel =
                                titleLabel && tooltipDetails.length > 0 ? (
                                    <>
                                        {titleLabel}
                                        {tooltipDetails.map((detail) => (
                                            <React.Fragment key={detail}>
                                                <br />
                                                {detail}
                                            </React.Fragment>
                                        ))}
                                    </>
                                ) : (
                                    (titleLabel ?? tooltipDetails[0])
                                );
                            const isDragDisabled = minimal || !meta?.draggable;
                            const canResize =
                                onColumnWidthChange &&
                                !minimal &&
                                header.id !== ROW_NUMBER_COLUMN_ID &&
                                !meta?.isReadOnly;

                            return (
                                <Th
                                    onFocus={
                                        columnWindow
                                            ? () =>
                                                  onFocusColumnChange(
                                                      header.column.id,
                                                  )
                                            : undefined
                                    }
                                    onBlur={
                                        columnWindow
                                            ? () => onFocusColumnChange()
                                            : undefined
                                    }
                                    key={
                                        header.colSpan === 1
                                            ? header.id
                                            : `${header.id}-${firstColumnIndex}`
                                    }
                                    colSpan={colSpan}
                                    aria-colindex={
                                        columnWindow
                                            ? firstColumnIndex + 1
                                            : undefined
                                    }
                                    {...meta?.styleProps}
                                    w={meta?.width}
                                    bg={meta?.bgColor ?? 'ldGray.0'}
                                    className={meta?.className}
                                    {...(meta?.item &&
                                    isTableCalculation(meta.item)
                                        ? tableCalculationTourProps
                                        : {})}
                                >
                                    <SortableItem
                                        id={header.id}
                                        disabled={isDragDisabled}
                                        freezeRect
                                    >
                                        {(sortable) => (
                                            <ThContainer ref={sortable.ref}>
                                                <ThLabelContainer
                                                    {...(!isDragDisabled &&
                                                        sortable.handleProps)}
                                                    className={
                                                        isDragDisabled
                                                            ? undefined
                                                            : classes.handle
                                                    }
                                                >
                                                    <Tooltip
                                                        openDelay={500}
                                                        maw={400}
                                                        label={tooltipLabel}
                                                        position="top"
                                                        disabled={
                                                            !tooltipLabel ||
                                                            minimal ||
                                                            sortable.isDragging
                                                        }
                                                    >
                                                        <span>
                                                            {header.isPlaceholder
                                                                ? null
                                                                : flexRender(
                                                                      header
                                                                          .column
                                                                          .columnDef
                                                                          .header,
                                                                      header.getContext(),
                                                                  )}
                                                        </span>
                                                    </Tooltip>
                                                </ThLabelContainer>

                                                {HeaderContextMenu &&
                                                    !meta?.isReadOnly && (
                                                        <ThActionsContainer>
                                                            <HeaderContextMenu
                                                                header={header}
                                                            />
                                                        </ThActionsContainer>
                                                    )}
                                            </ThContainer>
                                        )}
                                    </SortableItem>
                                    {canResize && (
                                        <div
                                            className={resizeHandleClassName}
                                            role="separator"
                                            aria-orientation="vertical"
                                            onMouseDown={(e) =>
                                                handleResizeStart(e, header.id)
                                            }
                                        />
                                    )}
                                </Th>
                            );
                        },
                    )}
                </HeaderDnD>
            ))}
        </Box>
    );
};

export default TableHeader;
