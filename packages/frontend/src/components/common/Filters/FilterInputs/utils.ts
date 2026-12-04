import {
    getDashboardFilterableFieldTableLabel,
    getItemId,
    isDashboardFieldTarget,
    isDashboardFilterRule,
    type BaseFilterRule,
    type DashboardFilterableField,
} from '@lightdash/common';
import { isEmpty, uniq } from 'es-toolkit/compat';

export {
    getConditionalRuleLabel,
    getConditionalRuleLabelFromItem,
    getFilterOperatorOptions,
    getFilterOptions,
} from '@lightdash/common';

export const getFilterRuleTables = (
    filterRule: BaseFilterRule,
    field: DashboardFilterableField,
    filterableFields: DashboardFilterableField[],
    fieldsByTile?: Record<string, DashboardFilterableField[]>,
): string[] => {
    if (
        isDashboardFilterRule(filterRule) &&
        filterRule.tileTargets &&
        !isEmpty(filterRule.tileTargets)
    ) {
        return Object.entries(filterRule.tileTargets).reduce<string[]>(
            (tables, [tileUuid, tileTarget]) => {
                const targetField = (
                    fieldsByTile?.[tileUuid] ?? filterableFields
                ).find(
                    (f) =>
                        tileTarget !== false &&
                        isDashboardFieldTarget(tileTarget) &&
                        f.table === tileTarget.tableName &&
                        getItemId(f) === tileTarget.fieldId,
                );
                return targetField
                    ? uniq([
                          ...tables,
                          getDashboardFilterableFieldTableLabel(targetField),
                      ])
                    : tables;
            },
            [],
        );
    } else {
        return [getDashboardFilterableFieldTableLabel(field)];
    }
};

export const formatDisplayValue = (value: string): string => {
    return value
        .replace(/^\s+|\s+$/g, (match) => '␣'.repeat(match.length))
        .replace(/\n/g, '↵');
};
