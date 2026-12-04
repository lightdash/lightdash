import {
    isCustomSqlDimension,
    isDimension,
    isFilterableDimension,
    isMetric,
    type DashboardFilterableField,
    type DashboardFilterRule,
    type FilterableItem,
} from '@lightdash/common';
import { useMemo } from 'react';
import { useDashboardFilterField } from '../dashboardFilters/FilterRequirements/useDashboardFilterField';

// A dashboard lists dimensions, metrics and its charts' custom SQL dimensions
const toDashboardFilterableField = (
    item: FilterableItem | undefined,
): DashboardFilterableField | null => {
    if (item === undefined) return null;
    if (isMetric(item) || isCustomSqlDimension(item)) return item;
    return isDimension(item) && isFilterableDimension(item) ? item : null;
};

// The field a filter shows, resolved as the shipped bar does: dimensions,
// metrics and custom SQL dimensions, with the labels of the tile it is mapped on. Null for a
// placeholder, a SQL column filter and a field that is gone
export const useFilterRuleField = (
    rule: DashboardFilterRule | null,
): DashboardFilterableField | null => {
    const resolveField = useDashboardFilterField();
    return useMemo(
        () =>
            rule === null
                ? null
                : toDashboardFilterableField(resolveField(rule)),
        [resolveField, rule],
    );
};
