import {
    isCustomDimension,
    isDimension,
    isNumericItem,
} from '@lightdash/common';
import { flexRender } from '@tanstack/react-table';
import { ROW_NUMBER_COLUMN_ID } from '../constants';
import { FooterCell } from '../Table.styles';
import { renderColumnGroups, type ColumnWindow } from '../useColumnWindow';
import { useTableContext } from '../useTableContext';

const TableFooter = ({ columnWindow }: { columnWindow?: ColumnWindow }) => {
    const { table, data, footer, exploreResults } = useTableContext();
    if (!footer?.show || data.length <= 0) {
        return null;
    }
    return (
        <tfoot>
            {table.getFooterGroups().map((footerGroup, index) => {
                // ignore header groups that are not totals
                if (index === 1) {
                    return null;
                }
                // In Explore the label sits over the first column's values,
                // when that column is a dimension and so has no total
                const [rowNumberHeader, firstHeader] = footerGroup.headers;
                const firstItem = firstHeader?.column.columnDef.meta?.item;
                const labelInFirstColumn =
                    !!exploreResults &&
                    rowNumberHeader?.column.id === ROW_NUMBER_COLUMN_ID &&
                    (isDimension(firstItem) || isCustomDimension(firstItem));
                return (
                    <tr key={footerGroup.id}>
                        {renderColumnGroups(
                            columnWindow,
                            footerGroup.headers,
                            (columnIndex, colSpan, firstColumnIndex) => {
                                const header = footerGroup.headers[columnIndex];
                                const meta = header.column.columnDef.meta;
                                const labelHeader =
                                    labelInFirstColumn && columnIndex === 1
                                        ? rowNumberHeader
                                        : header;
                                const isEmptied =
                                    labelInFirstColumn && columnIndex === 0;
                                return (
                                    <FooterCell
                                        {...meta?.styleProps}
                                        className={meta?.className}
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
                                        $isNaN={
                                            !meta?.item ||
                                            !isNumericItem(meta.item) ||
                                            ('richText' in meta.item &&
                                                !!meta.item.richText)
                                        }
                                    >
                                        {header.isPlaceholder || isEmptied
                                            ? null
                                            : flexRender(
                                                  labelHeader.column.columnDef
                                                      .footer,
                                                  labelHeader.getContext(),
                                              )}
                                    </FooterCell>
                                );
                            },
                        )}
                    </tr>
                );
            })}
        </tfoot>
    );
};

export default TableFooter;
