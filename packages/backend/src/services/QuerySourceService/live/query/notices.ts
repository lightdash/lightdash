import {
    getItemMap,
    type Explore,
    type LiveResultNotice,
    type MetricQuery,
} from '@lightdash/common';
import { getLiveExplore } from '../explores/definition';
import { getLiveDefaultDateRange } from './defaultDateRange';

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

/**
 * The query named no dates, so the source read its default range: SQL
 * shows no default filter, so the result says which dates it covers.
 */
export const getDefaultDateRangeNotice = ({
    label,
    days,
    fieldLabel,
}: {
    label: string;
    days: number;
    /** What the user calls the date field that chooses the dates. */
    fieldLabel: string;
}): LiveResultNotice => ({
    type: 'default_date_range',
    days,
    message: `${label} read the last ${formatCount(days)} days, because the query has no filter on ${fieldLabel}. Filter on ${fieldLabel} to choose the dates.`,
});

/** The notices a SQL query's result carries: the dates its source read by default, if it did. */
export const getLiveSqlNotices = ({
    explore,
    metricQuery,
    label,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    label: string;
}): LiveResultNotice[] => {
    const dateRange = getLiveDefaultDateRange(
        getLiveExplore(explore),
        metricQuery,
    );
    if (!dateRange) return [];
    const field = getItemMap(explore)[dateRange.fieldId];
    return [
        getDefaultDateRangeNotice({
            label,
            days: dateRange.defaultDays,
            fieldLabel:
                field && 'label' in field && field.label
                    ? field.label
                    : dateRange.fieldId,
        }),
    ];
};
