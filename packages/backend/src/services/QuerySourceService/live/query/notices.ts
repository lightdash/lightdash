import { type LiveResultNotice } from '@lightdash/common';

const formatCount = (count: number) =>
    new Intl.NumberFormat('en-US').format(count);

/**
 * The integration had rows past the ones returned. Either the query's row
 * limit stopped them, or `maxRows`, the most one query can return (the
 * integration's cap or the instance's, whichever is lower), or the vendor
 * left some out on its side (Mixpanel's segment limit) before either was hit.
 */
export const getTruncatedNotice = ({
    label,
    rowCount,
    limit,
    maxRows,
}: {
    label: string;
    rowCount: number;
    /** Rows the query asked for. */
    limit: number;
    maxRows: number;
}): LiveResultNotice => {
    const message = (() => {
        if (rowCount >= maxRows) {
            return `Showing the first ${formatCount(rowCount)} rows, the most one ${label} query can return. ${label} has more: add filters to see the rest.`;
        }
        if (rowCount >= limit) {
            return `Showing the first ${formatCount(rowCount)} rows. ${label} has more: raise the row limit or add filters to see the rest.`;
        }
        return `${label} left some rows out of this result. Add filters to narrow it.`;
    })();
    return { type: 'truncated', rowCount, maxRows, message };
};
