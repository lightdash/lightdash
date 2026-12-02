import {
    assertUnreachable,
    type ColumnProperties,
    type PivotColumn,
} from '@lightdash/common';

/** Where a pivot column reads and saves its width. */
export type ColumnWidthSource =
    | { kind: 'field'; fieldId: string }
    | { kind: 'metricLabel' };

export type ConfiguredColumnWidths = {
    columnProperties: Record<string, ColumnProperties | undefined>;
    metricLabelColumnWidth: number | undefined;
};

// Row-index columns size alone; value columns share their field's width.
export const getColumnWidthSource = (
    col: PivotColumn,
): ColumnWidthSource | null => {
    if (col.columnType === 'label') return { kind: 'metricLabel' };
    if (col.columnType === 'indexValue') {
        return { kind: 'field', fieldId: col.fieldId };
    }
    const fieldId = col.underlyingId || col.baseId;
    return fieldId ? { kind: 'field', fieldId } : null;
};

export const getConfiguredColumnWidth = (
    source: ColumnWidthSource | null,
    widths: ConfiguredColumnWidths,
): number | undefined => {
    if (!source) return undefined;
    switch (source.kind) {
        case 'field':
            return widths.columnProperties[source.fieldId]?.width;
        case 'metricLabel':
            return widths.metricLabelColumnWidth;
        default:
            return assertUnreachable(source, 'Unknown column width source');
    }
};
