import {
    FilterOperator,
    flattenFilterGroup,
    type ApiSourceExplore,
    type MetricQuery,
} from '@lightdash/common';
import { getApiName } from '../explores/definition';

/** Null checks don't bound the dates read, so they keep the default. */
const UNBOUNDED_OPERATORS = [FilterOperator.NULL, FilterOperator.NOT_NULL];

/**
 * The default date range a query on a source that needs one reads: the
 * last `defaultDays`, unless a filter on the date field, or any field
 * reading the same API column (its week, month or time), chooses the dates.
 * Null when the source needs no range or the query chose one.
 */
export const getLiveDefaultDateRange = (
    apiSource: ApiSourceExplore,
    metricQuery: MetricQuery,
): ApiSourceExplore['dateRange'] => {
    const { dateRange } = apiSource;
    if (!dateRange) return null;
    const { dimensions } = metricQuery.filters;
    const column = getApiName(apiSource, dateRange.fieldId);
    const isDateFiltered = (
        dimensions ? flattenFilterGroup(dimensions) : []
    ).some(
        (rule) =>
            !rule.disabled &&
            !UNBOUNDED_OPERATORS.includes(rule.operator) &&
            Object.hasOwn(apiSource.fields, rule.target.fieldId) &&
            getApiName(apiSource, rule.target.fieldId) === column,
    );
    return isDateFiltered ? null : dateRange;
};
