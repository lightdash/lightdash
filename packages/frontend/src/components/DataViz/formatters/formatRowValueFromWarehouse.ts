import {
    DimensionType,
    formatDate,
    isMomentInput,
    type RawResultRow,
} from '@lightdash/common';

/**
 * Formats a row value (from the warehouse) to be displayed in the UI.
 * @param value - The value to format.
 * @param type - The warehouse type of the column, when known.
 * @returns The formatted value.
 */
export const formatRowValueFromWarehouse = (
    value: RawResultRow[string],
    type?: DimensionType,
) => {
    if (value === null) return '∅';
    if (value === undefined) return '-';
    // Dates are calendar values: show them like the explore does (YYYY-MM-DD),
    // read in UTC so midnight never shifts to the previous day.
    if (type === DimensionType.DATE && isMomentInput(value)) {
        const formatted = formatDate(value, undefined, true);
        if (formatted !== 'NaT') return formatted;
    }
    if (value instanceof Date) return value.toISOString();
    return `${value}`;
};
