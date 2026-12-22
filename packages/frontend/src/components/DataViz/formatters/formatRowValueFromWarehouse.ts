import {
    applyCustomFormat,
    type CustomFormat,
    type RawResultRow,
} from '@lightdash/common';

/**
 * Formats a row value (from the warehouse) to be displayed in the UI.
 * @param value - The value to format.
 * @param formatOptions - Optional number format configured for the column.
 * @returns The formatted value.
 */
export const formatRowValueFromWarehouse = (
    value: RawResultRow[string],
    formatOptions?: CustomFormat,
) => {
    if (value === null) return '∅';
    if (value === undefined) return '-';
    if (value instanceof Date) return value.toISOString();
    if (formatOptions) return applyCustomFormat(value, formatOptions);
    return `${value}`;
};
