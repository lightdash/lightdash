import {
    CustomFormatType,
    DimensionType,
    friendlyName,
    getCustomFormatFromLegacy,
    getItemId,
    getMetrics,
    hasValidFormatExpression,
    isAdditionalMetric,
    isCustomBinDimension,
    isCustomDimension,
    isDimension,
    isMetric,
    isNumericItem,
    MetricType,
    snakeCaseName,
    type AdditionalMetric,
    type CustomDimension,
    type CustomFormat,
    type Dimension,
    type Explore,
    type FilterRule,
    type getFilterableDimensionsFromItemsMap,
    type Metric,
    type MetricFilterRule,
} from '@lightdash/common';
import { v4 as uuidv4 } from 'uuid';
import { type MetricFilterRuleWithFieldId } from '../FilterForm';

export const getCustomMetricSourceDimension = (
    item: Dimension | AdditionalMetric | CustomDimension | Metric | undefined,
    customDimensions: CustomDimension[] | undefined,
): CustomDimension | undefined => {
    if (isCustomDimension(item)) return item;
    if (
        !isAdditionalMetric(item) ||
        item.baseDimensionName ||
        item.baseMetricName
    )
        return undefined;
    return customDimensions?.find(
        (dimension) =>
            dimension.table === item.table &&
            item.sql === `\${${dimension.table}.${dimension.id}}`,
    );
};

export const addFieldRefToFilterRule = (
    filterRule: FilterRule,
    fields: ReturnType<typeof getFilterableDimensionsFromItemsMap>,
): MetricFilterRuleWithFieldId => {
    const field = fields[filterRule.target.fieldId];
    return {
        ...filterRule,
        target: {
            ...filterRule.target,
            fieldRef: `${field.table}.${field.name}`,
        },
    };
};

export const addFieldIdToMetricFilterRule = (
    filterRule: MetricFilterRule,
): MetricFilterRuleWithFieldId => ({
    ...filterRule,
    target: {
        ...filterRule.target,
        fieldId: `${filterRule.target.fieldRef.split('.')[0]}_${
            filterRule.target.fieldRef.split('.')[1]
        }`,
    },
});

// YAML metric filters may use bare fieldRefs (relative to the metric's table);
// the filter form requires fully qualified `table.field` refs.
export const getFilterRulesFromMetricBaseFilters = (
    metric: Metric,
): MetricFilterRuleWithFieldId[] =>
    (metric.filters ?? []).map((filterRule) => {
        const fieldRef = filterRule.target.fieldRef.includes('.')
            ? filterRule.target.fieldRef
            : `${metric.table}.${filterRule.target.fieldRef}`;
        return addFieldIdToMetricFilterRule({
            ...filterRule,
            id: uuidv4(),
            target: { ...filterRule.target, fieldRef },
        });
    });

// Formatting a custom metric inherits from its base field: structured
// formatOptions when present, a format expression as a custom format,
// otherwise any combination of legacy format/round/compact. The field-level
// separator composes with every shape, so it carries over in each case.
export const getFormatFromBaseField = (
    field: Dimension | Metric,
): CustomFormat | undefined => {
    const hasLegacyFormat =
        field.format !== undefined ||
        field.round !== undefined ||
        field.compact !== undefined;

    const base = field.formatOptions
        ? { ...field.formatOptions }
        : hasValidFormatExpression(field)
          ? { type: CustomFormatType.CUSTOM, custom: field.format }
          : hasLegacyFormat || field.separator !== undefined
            ? getCustomFormatFromLegacy({
                  format: field.format,
                  round: field.round,
                  compact: field.compact,
              })
            : undefined;

    if (!base) return undefined;
    if (field.separator && !base.separator) {
        return { ...base, separator: field.separator };
    }
    return base;
};

// Aggregations whose result is in the same unit as the base dimension, so its
// formatting still describes the metric. Counts of dollar amounts are not
// dollars, and counts of anything are never inherited.
const VALUE_PRESERVING_METRIC_TYPES = [
    MetricType.SUM,
    MetricType.AVERAGE,
    MetricType.MIN,
    MetricType.MAX,
    MetricType.MEDIAN,
    MetricType.PERCENTILE,
];

export const getInheritedCustomMetricFormat = (
    item: Dimension | AdditionalMetric | CustomDimension | Metric,
    type: MetricType,
    formatOverride?: CustomFormat,
): CustomFormat | undefined => {
    if (isMetric(item)) {
        return formatOverride
            ? { ...formatOverride }
            : getFormatFromBaseField(item);
    }
    if (
        isDimension(item) &&
        isNumericItem(item) &&
        VALUE_PRESERVING_METRIC_TYPES.includes(type)
    ) {
        return formatOverride
            ? { ...formatOverride }
            : getFormatFromBaseField(item);
    }
    return undefined;
};

const getCustomMetricName = (
    table: string,
    label: string,
    dimensionName: string,
    additionalMetrics: AdditionalMetric[] | undefined,
) => {
    const name = `${dimensionName}_${snakeCaseName(label)}`;
    // A renamed metric keeps its original name, so the name can be taken by a metric with another label
    const isTaken = additionalMetrics?.some((metric) => metric.name === name);
    // Some warehouses don't support long names, so we need to truncate these custom metrics if the name is too long
    if (!isTaken && table.length + dimensionName.length + label.length <= 62) {
        return name;
    }

    // 64 (max characters in postgres) - 3 (underscores) - 14 (timestamp length) = 47
    const maxPartLength = Math.floor((47 - table.length) / 2);
    // If the name is still too long, we truncate each part and add a timestamp to the end to make it unique
    return `${dimensionName.slice(0, maxPartLength)}_${snakeCaseName(
        label,
    ).slice(0, maxPartLength)}_${new Date().getTime()}`;
};

export const getDuplicateCustomMetricName = (
    { table, name }: AdditionalMetric,
    uuid: string,
) => {
    const suffix = `_8id9_${uuid.replace(/-/g, '').substring(0, 16)}`;
    // Postgres identifiers are limited to 63 characters, including the table name and an underscore
    const maxBaseLength = Math.max(0, 62 - table.length - suffix.length);
    return name.split('_8id9_')[0].slice(0, maxBaseLength) + suffix;
};

const getBaseFieldName = (
    item: Dimension | AdditionalMetric | CustomDimension | Metric,
) => {
    if (isCustomDimension(item)) return item.id; // Custom dimensions have ids instead of names
    return isAdditionalMetric(item)
        ? (item.baseDimensionName ?? item.baseMetricName ?? item.name)
        : item.name;
};

const isModelMetricId = (
    exploreData: Explore | undefined,
    metric: Pick<AdditionalMetric, 'table' | 'name'>,
) =>
    !!exploreData &&
    getMetrics(exploreData).map(getItemId).includes(getItemId(metric));

export const getCustomMetricLabelError = ({
    label,
    item,
    isEditing,
    exploreData,
    additionalMetrics,
}: {
    label: string;
    item: Dimension | AdditionalMetric | CustomDimension | Metric | undefined;
    isEditing: boolean;
    exploreData: Explore | undefined;
    additionalMetrics: AdditionalMetric[] | undefined;
}): string | null => {
    if (!label || !item) return null;

    if (
        !isEditing &&
        isCustomDimension(item) &&
        exploreData?.tables[item.table]?.dimensions[item.id]
    ) {
        return 'This ID matches a model dimension. Create a custom dimension with a different name before creating the metric';
    }

    const baseFieldName = getBaseFieldName(item);
    const metricName = getCustomMetricName(
        item.table,
        label,
        baseFieldName,
        undefined,
    );
    const keepsName =
        isEditing &&
        isAdditionalMetric(item) &&
        !isModelMetricId(exploreData, item);

    if (
        !keepsName &&
        isModelMetricId(exploreData, { table: item.table, name: metricName })
    ) {
        return 'Metric with this ID already exists';
    }

    if (isEditing && isAdditionalMetric(item) && item.label === label) {
        return null;
    }

    return additionalMetrics?.some(
        (metric) =>
            metric.label === label &&
            (metric.name === metricName ||
                getBaseFieldName(metric) === baseFieldName),
    )
        ? 'Metric with this label already exists'
        : null;
};

const getCustomMetricDescription = (
    metricType: MetricType,
    label: string,
    tableLabel: string,
    filters: MetricFilterRule[],
) =>
    `${friendlyName(metricType)} of ${label} on the table ${tableLabel} ${
        filters.length > 0
            ? `with filters ${filters
                  .map((filter) => filter.target.fieldRef)
                  .join(', ')}`
            : ''
    }`;

const getTypeOverridesForAdditionalMetric = (
    item: Dimension | AdditionalMetric | CustomDimension | Metric,
    type: MetricType,
): Partial<AdditionalMetric> | undefined => {
    if (type !== MetricType.MIN && type !== MetricType.MAX) return;

    // Clones of MIN/MAX-of-date metrics keep the base metric's date formatting
    if (isMetric(item)) {
        switch (item.baseDimensionType) {
            case DimensionType.DATE:
                return {
                    formatOptions: {
                        type: CustomFormatType.DATE,
                        timeInterval: item.baseDimensionTimeInterval,
                    },
                };
            case DimensionType.TIMESTAMP:
                return {
                    formatOptions: {
                        type: CustomFormatType.TIMESTAMP,
                        timeInterval: item.baseDimensionTimeInterval,
                    },
                };
            default:
                return;
        }
    }

    if (!isDimension(item)) return;

    switch (item.type) {
        case DimensionType.DATE:
            return {
                formatOptions: {
                    type: CustomFormatType.DATE,
                    timeInterval: item.timeInterval,
                },
            };
        case DimensionType.TIMESTAMP:
            return {
                formatOptions: {
                    type: CustomFormatType.TIMESTAMP,
                    timeInterval: item.timeInterval,
                },
            };
        default:
            return;
    }
};

export const prepareCustomMetricData = ({
    item,
    type,
    customMetricLabel,
    customMetricFiltersWithIds,
    isEditingCustomMetric,
    exploreData,
    additionalMetrics,
    percentile: metricPercentile,
    formatOptions,
}: {
    item: Dimension | AdditionalMetric | CustomDimension | Metric;
    type: MetricType;
    customMetricLabel: string;
    customMetricFiltersWithIds: MetricFilterRuleWithFieldId[];
    isEditingCustomMetric: boolean;
    exploreData?: Explore;
    additionalMetrics?: AdditionalMetric[];
    percentile?: number;
    formatOptions?: CustomFormat;
}): AdditionalMetric => {
    if (isCustomBinDimension(item))
        throw new Error('Cannot create custom metric from bin dimension');
    const shouldCopyFormatting = [
        MetricType.PERCENTILE,
        MetricType.MEDIAN,
        MetricType.AVERAGE,
        MetricType.SUM,
        MetricType.MIN,
        MetricType.MAX,
    ].includes(type);

    const compact =
        !isCustomDimension(item) && shouldCopyFormatting && item.compact
            ? { compact: item.compact }
            : {};
    const format =
        !isCustomDimension(item) && shouldCopyFormatting && item.format
            ? { format: item.format }
            : {};

    const defaultRound = type === MetricType.AVERAGE ? { round: 2 } : {};
    const round =
        !isCustomDimension(item) && shouldCopyFormatting && item.round
            ? { round: item.round }
            : defaultRound;

    const percentile =
        type === MetricType.PERCENTILE ? metricPercentile || 50 : undefined;

    const customMetricFilters: MetricFilterRule[] =
        customMetricFiltersWithIds.map(
            ({
                target: { fieldId, ...restTarget },
                ...customMetricFilter
            }) => ({
                ...customMetricFilter,
                target: restTarget,
            }),
        );

    const tableLabel = exploreData?.tables[item.table].label;
    const label = isCustomDimension(item) ? item.name : item.label;
    return {
        table: item.table,
        sql: item.sql,
        type,
        ...format,
        ...round,
        ...compact,
        formatOptions,
        percentile,
        filters: customMetricFilters.length > 0 ? customMetricFilters : [],
        label: customMetricLabel,
        name:
            isEditingCustomMetric &&
            isAdditionalMetric(item) &&
            (item.label === customMetricLabel ||
                !isModelMetricId(exploreData, item))
                ? item.name // Formulas and chart config reference the metric by name
                : getCustomMetricName(
                      item.table,
                      customMetricLabel,
                      getBaseFieldName(item),
                      additionalMetrics,
                  ),
        ...(isEditingCustomMetric &&
            label &&
            tableLabel && {
                description: getCustomMetricDescription(
                    type,
                    label,
                    tableLabel,
                    customMetricFilters,
                ),
            }),
        ...(!isEditingCustomMetric &&
            (isDimension(item) || isMetric(item)) && {
                description: getCustomMetricDescription(
                    type,
                    item.label,
                    item.tableLabel,
                    customMetricFilters,
                ),
            }),

        ...getTypeOverridesForAdditionalMetric(item, type),
    };
};

// Preserve existing SQL when editing; new dimension-based metrics follow their source.
export const buildNewAdditionalMetric = (
    args: Omit<
        Parameters<typeof prepareCustomMetricData>[0],
        'isEditingCustomMetric'
    >,
): AdditionalMetric => {
    const data = prepareCustomMetricData({
        ...args,
        isEditingCustomMetric: false,
    });
    const { item } = args;
    if (isMetric(item)) {
        return { uuid: uuidv4(), baseMetricName: item.name, ...data };
    }
    if (isDimension(item)) {
        return {
            uuid: uuidv4(),
            baseDimensionName: item.name,
            ...data,
            sql: `\${${item.table}.${item.name}}`,
        };
    }
    if (isCustomDimension(item)) {
        return { uuid: uuidv4(), ...data, sql: `\${${item.table}.${item.id}}` };
    }
    return { uuid: uuidv4(), ...data };
};
