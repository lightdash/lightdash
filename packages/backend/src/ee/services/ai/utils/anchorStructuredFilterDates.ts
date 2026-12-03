import {
    filterRuleSchema,
    getFields,
    getItemId,
    type customMetricsSchema,
    type Explore,
    type filtersSchemaV2,
} from '@lightdash/common';
import type { z } from 'zod';
import { anchorTimestampFilterValues } from './filterInstant';

type StructuredFilterRule = z.infer<typeof filterRuleSchema>;
type StructuredFilters = z.infer<typeof filtersSchemaV2>;
type StructuredCustomMetrics = z.infer<typeof customMetricsSchema>;
type FieldTypes = ReadonlyMap<string, string>;

// Returns the input itself when no item changed, so untouched args keep their identity.
const mapKeepingIdentity = <T>(items: T[], map: (item: T) => T): T[] => {
    const mapped = items.map(map);
    return mapped.every((item, index) => item === items[index])
        ? items
        : mapped;
};

// The explore's field type decides, not the type the model declared.
const anchorRule = (
    rule: StructuredFilterRule,
    fieldTypes: FieldTypes,
    timezone: string | null,
): StructuredFilterRule => {
    const fieldType = fieldTypes.get(rule.fieldId);
    if (fieldType === undefined || !('values' in rule)) return rule;
    const values: unknown[] = rule.values;
    const anchored = anchorTimestampFilterValues(
        {
            fieldType,
            fieldFilterType: rule.fieldFilterType,
            operator: rule.operator,
        },
        values,
        timezone,
    );
    return anchored === values
        ? rule
        : filterRuleSchema.parse({ ...rule, values: anchored });
};

const anchorRules = (
    rules: StructuredFilterRule[] | null,
    fieldTypes: FieldTypes,
    timezone: string | null,
): StructuredFilterRule[] | null =>
    rules &&
    mapKeepingIdentity(rules, (rule) => anchorRule(rule, fieldTypes, timezone));

const anchorFilters = (
    filters: StructuredFilters | null,
    fieldTypes: FieldTypes,
    timezone: string | null,
): StructuredFilters | null => {
    if (!filters) return filters;
    const dimensions = anchorRules(filters.dimensions, fieldTypes, timezone);
    const metrics = anchorRules(filters.metrics, fieldTypes, timezone);
    return dimensions === filters.dimensions && metrics === filters.metrics
        ? filters
        : { ...filters, dimensions, metrics };
};

const anchorCustomMetrics = (
    customMetrics: StructuredCustomMetrics,
    fieldTypes: FieldTypes,
    timezone: string | null,
): StructuredCustomMetrics =>
    customMetrics &&
    mapKeepingIdentity(customMetrics, (customMetric) => {
        if (customMetric.kind !== 'aggregation' || !customMetric.filters) {
            return customMetric;
        }
        const filters = mapKeepingIdentity(
            customMetric.filters,
            (metricFilter) => {
                const filter = anchorRule(
                    metricFilter.filter,
                    fieldTypes,
                    timezone,
                );
                return filter === metricFilter.filter
                    ? metricFilter
                    : { ...metricFilter, filter };
            },
        );
        return filters === customMetric.filters
            ? customMetric
            : { ...customMetric, filters };
    });

// Anchors bare dates on the explore's timestamp fields; returns `queryConfig` itself when unchanged.
export const anchorStructuredFilterDates = <
    C extends {
        filters: StructuredFilters | null;
        customMetrics: StructuredCustomMetrics;
    },
>(
    queryConfig: C,
    explore: Explore,
    timezone: string | null,
): C => {
    const fieldTypes: FieldTypes = new Map(
        getFields(explore).map((field) => [getItemId(field), field.type]),
    );
    const filters = anchorFilters(queryConfig.filters, fieldTypes, timezone);
    const customMetrics = anchorCustomMetrics(
        queryConfig.customMetrics,
        fieldTypes,
        timezone,
    );
    return filters === queryConfig.filters &&
        customMetrics === queryConfig.customMetrics
        ? queryConfig
        : { ...queryConfig, filters, customMetrics };
};
