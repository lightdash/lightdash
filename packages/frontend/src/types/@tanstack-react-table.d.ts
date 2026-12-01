import {
    type DimensionType,
    type ItemsMap,
    type PivotReference,
    type VizColumnsConfig,
} from '@lightdash/common';
import { type MouseEventHandler } from 'react';
import { type CellStyleProps } from '../components/common/Table/Table.styles';
import { type Sort } from '../components/common/Table/types';
import { type ColumnStatsMap } from '../components/DataViz/utils/columnStats';

declare module '@tanstack/react-table' {
    interface ColumnMeta {
        isInvalidItem?: boolean;
        width?: number;
        draggable?: boolean;
        item?: ItemsMap[string];
        labelOverride?: string;
        headerText?: string;
        headerIconWidth?: number;
        headerContext?: string;
        pivotReference?: PivotReference;
        bgColor?: string;
        sort?: Sort;
        className?: string;
        styleProps?: CellStyleProps;
        frozen?: boolean;
        frozenLayout?: { left: number; isLast: boolean };
        isVisible?: boolean;
        isReadOnly?: boolean; // For computed/derived columns like period-over-period
        onHeaderClick?: MouseEventHandler<HTMLTableHeaderCellElement>;
        type?: string;
        headerInfo?: Record<string, any>;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars, no-unused-vars
    interface TableMeta<_TData extends RowData> {
        columnStats?: ColumnStatsMap;
        columnsConfig?: VizColumnsConfig;
        // Warehouse type per column for raw (SQL runner) result tables
        columnTypes?: Record<string, DimensionType>;
        // Widest formatted label per column, used to reserve a constant
        // label gutter so "bars in cells" scale against the same track width
        barLabelMaxMap?: Record<string, string>;
    }
}
