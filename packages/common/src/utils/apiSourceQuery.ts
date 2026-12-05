import {
    type ApiSourceCapabilities,
    type ApiSourceExplore,
    type ApiSourceFieldRule,
    type ApiSourcePushdown,
} from '../types/apiSourceExplore';
import {
    BinType,
    CustomDimensionType,
    isDimension,
    isFilterableItem,
    isMetric as isMetricItem,
    type CustomBinDimension,
    type CustomDimension,
    type FieldId,
    type ItemsMap,
} from '../types/field';
import {
    FilterOperator,
    flattenFilterGroup,
    isAndFilterGroup,
    isFilterGroup,
    isFilterRule,
    UnitOfTime,
    type FilterGroup,
    type FilterRule,
} from '../types/filter';
import { type LiveSourceRefusalCode } from '../types/liveSourceErrors';
import {
    isPeriodOverPeriodAdditionalMetric,
    type MetricQuery,
} from '../types/metricQuery';
import { ApiConnectorType } from '../types/querySources';
import {
    PROJECT_TIMEZONE_SETTING,
    USER_TIMEZONE_SETTING,
} from '../types/timezone';
import { getFilterOperatorOptions } from './filterLabels';
import { getFilterTypeFromItem } from './filters';
import { getItemId, getItemLabelWithoutTableName } from './item';
import { LIVE_INTEGRATION_CATALOG } from './liveSourceIntegrations';

/** Why a metric query can't run on a live source explore, with what to change. */
export type ApiSourceQueryIssue = {
    code: LiveSourceRefusalCode;
    fieldId: FieldId | null;
    message: string;
};

/** What the query asks for beyond its metric query. */
export type ApiSourceQueryContext = {
    isPivoted?: boolean;
    /** The date zoom granularity, e.g. `Week`; absent without date zoom. */
    dateZoomGranularity?: string;
    /** The explore's fields, so refusals name them by label. */
    itemsMap?: ItemsMap;
};

/** How refusals name fields and operators: as in the UI when the fields are known. */
type IssueNames = {
    field: (fieldId: FieldId) => string;
    operator: (fieldId: FieldId, operator: FilterOperator) => string;
    source: string;
};

const getIssueNames = (
    apiSource: ApiSourceExplore,
    itemsMap: ItemsMap = {},
): IssueNames => {
    const getItem = (fieldId: FieldId) =>
        Object.hasOwn(itemsMap, fieldId) ? itemsMap[fieldId] : undefined;
    return {
        field: (fieldId) => {
            const item = getItem(fieldId);
            return item ? getItemLabelWithoutTableName(item) : `"${fieldId}"`;
        },
        operator: (fieldId, operator) => {
            const item = getItem(fieldId);
            const label =
                item && isFilterableItem(item)
                    ? getFilterOperatorOptions(
                          getFilterTypeFromItem(item),
                          item,
                      ).find(({ value }) => value === operator)?.label
                    : undefined;
            return `"${label ?? operator}"`;
        },
        source: LIVE_INTEGRATION_CATALOG[apiSource.integration].messageLabel,
    };
};

const getFieldRule = (
    apiSource: ApiSourceExplore,
    fieldId: FieldId,
): ApiSourceFieldRule | undefined =>
    Object.hasOwn(apiSource.fields, fieldId)
        ? apiSource.fields[fieldId]
        : undefined;

const ALL_REFUSED: ApiSourceCapabilities['pushdown'] = {
    tableCalculations: 'refused',
    customDimensions: 'refused',
    customMetrics: 'refused',
    pivots: 'refused',
    periodOverPeriod: 'refused',
    dateZoom: 'refused',
};

/**
 * The capabilities of explores built before connectors declared them, read
 * from their field rules: they refuse exactly what they refused then.
 */
const getLegacyCapabilities = (
    apiSource: ApiSourceExplore,
): ApiSourceCapabilities => {
    const { integration, dateRange, filterGroups } = apiSource;
    // Every integration added since declares capabilities, so PostHog is the
    // only one here that isn't a report API
    const isReportApi = integration !== ApiConnectorType.POSTHOG;
    const dateRule = dateRange
        ? getFieldRule(apiSource, dateRange.fieldId)
        : undefined;
    return {
        // Field rules carry each field's operators, so none are needed here
        filters: {
            operators: {},
            multipleValues: integration !== ApiConnectorType.SEARCH_CONSOLE,
            or: filterGroups.or,
            nestedGroups: filterGroups.nested,
        },
        metricFilters: true,
        dates: {
            rangeRequired: isReportApi,
            operators: dateRule?.filterOperators ?? [],
            grains: [],
            timezone: isReportApi ? 'fixed' : 'configurable',
        },
        pushdown: ALL_REFUSED,
        metrics: {},
    };
};

/** What the explore's connector can do; explores built before capabilities get today's refusals. */
export const getApiSourceCapabilities = (
    apiSource: ApiSourceExplore,
): ApiSourceCapabilities =>
    apiSource.capabilities ?? getLegacyCapabilities(apiSource);

/**
 * The filter operators a live source runs on a field: none for a field
 * it doesn't know, or a metric where it can't filter metrics. The Explore
 * and dashboard filters offer only these; the query check refuses the rest.
 */
export const getApiSourceFilterOperators = (
    apiSource: ApiSourceExplore,
    fieldId: FieldId,
    isMetric: boolean,
): FilterOperator[] => {
    const fieldRule = getFieldRule(apiSource, fieldId);
    if (
        !fieldRule ||
        (isMetric && !getApiSourceCapabilities(apiSource).metricFilters)
    ) {
        return [];
    }
    return fieldRule.filterOperators;
};

/**
 * Whether a live source query can use `feature`: the API runs it
 * (`native`), or Lightdash does over the API's rows (`local`).
 */
export const isApiSourcePushdownSupported = (
    pushdown: ApiSourcePushdown,
): boolean => pushdown !== 'refused';

/**
 * Bins Lightdash computes over the API's rows: by width, custom ranges or
 * groups of values. Bins by a number of buckets need the whole table's
 * range, which a filtered report doesn't have.
 */
export const isApiSourceLocalBin = (
    customDimension: CustomDimension,
): customDimension is CustomBinDimension =>
    customDimension.type === CustomDimensionType.BIN &&
    customDimension.binType !== BinType.FIXED_NUMBER;

/** Custom dimensions the query selects; the rest are only kept with the chart. */
const getSelectedCustomDimensions = (metricQuery: MetricQuery) =>
    (metricQuery.customDimensions ?? []).filter(({ id }) =>
        metricQuery.dimensions.includes(id),
    );

/** The selected custom dimensions Lightdash bins over the API's rows. */
export const getApiSourceLocalBins = (
    apiSource: ApiSourceExplore,
    metricQuery: MetricQuery,
): CustomBinDimension[] =>
    getApiSourceCapabilities(apiSource).pushdown.customDimensions === 'local'
        ? getSelectedCustomDimensions(metricQuery).filter(isApiSourceLocalBin)
        : [];

/**
 * Whether a dashboard date zoom can't re-grain the explore: a live data
 * source whose integration refuses date zoom. Dashboards keep such a tile's
 * saved grain instead of failing it.
 */
export const isDateZoomRefusedOnExplore = (explore: {
    apiSource?: ApiSourceExplore;
}): boolean =>
    !!explore.apiSource &&
    !isApiSourcePushdownSupported(
        getApiSourceCapabilities(explore.apiSource).pushdown.dateZoom,
    );

const getFilterFieldIds = (metricQuery: MetricQuery): FieldId[] =>
    [metricQuery.filters.dimensions, metricQuery.filters.metrics].flatMap(
        (group) =>
            group
                ? flattenFilterGroup(group).map((rule) => rule.target.fieldId)
                : [],
    );

const getUnsupportedFeatureIssues = (
    { pushdown, dates }: ApiSourceCapabilities,
    metricQuery: MetricQuery,
    context: ApiSourceQueryContext,
): ApiSourceQueryIssue[] => {
    const tableCalculationFilters = metricQuery.filters.tableCalculations
        ? flattenFilterGroup(metricQuery.filters.tableCalculations)
        : [];
    // Period-over-period comparisons arrive as generated custom metrics
    const additionalMetrics = metricQuery.additionalMetrics ?? [];
    const periodOverPeriodMetrics = additionalMetrics.filter(
        isPeriodOverPeriodAdditionalMetric,
    );
    const customMetrics = additionalMetrics.filter(
        (metric) => !isPeriodOverPeriodAdditionalMetric(metric),
    );
    const isRefused = (feature: ApiSourcePushdown) =>
        !isApiSourcePushdownSupported(feature);
    const toFeatureMessage = (name: string) =>
        `${name} can't run on live sources yet. Remove them from the query.`;
    const features = [
        {
            isUsed:
                metricQuery.tableCalculations.length > 0 &&
                isRefused(pushdown.tableCalculations),
            code: 'live_source.refused.table_calculation' as const,
            message: toFeatureMessage('Table calculations'),
        },
        {
            isUsed:
                tableCalculationFilters.length > 0 &&
                isRefused(pushdown.tableCalculations),
            code: 'live_source.refused.table_calculation' as const,
            message: toFeatureMessage('Table calculation filters'),
        },
        {
            isUsed:
                customMetrics.length > 0 && isRefused(pushdown.customMetrics),
            code: 'live_source.refused.custom_metric' as const,
            message: toFeatureMessage('Custom metrics'),
        },
        {
            isUsed:
                periodOverPeriodMetrics.length > 0 &&
                isRefused(pushdown.periodOverPeriod),
            code: 'live_source.refused.period_over_period' as const,
            message: toFeatureMessage('Period-over-period comparisons'),
        },
        {
            isUsed:
                (metricQuery.customDimensions ?? []).length > 0 &&
                isRefused(pushdown.customDimensions),
            code: 'live_source.refused.custom_dimension' as const,
            message: toFeatureMessage('Custom dimensions'),
        },
        {
            isUsed: !!context.isPivoted && isRefused(pushdown.pivots),
            code: 'live_source.refused.pivot' as const,
            message:
                "Pivoted results aren't available from live sources yet. Remove the pivot to run this query.",
        },
        {
            // The keywords saved charts store by default ask for no zone in
            // particular, so only a named zone is an override
            isUsed:
                !!metricQuery.timezone &&
                metricQuery.timezone !== PROJECT_TIMEZONE_SETTING &&
                metricQuery.timezone !== USER_TIMEZONE_SETTING &&
                dates.timezone === 'fixed',
            code: 'live_source.refused.timezone' as const,
            message:
                'This live source reports dates in its own time zone. Remove the time zone override to run this query.',
        },
        {
            isUsed:
                !!context.dateZoomGranularity && isRefused(pushdown.dateZoom),
            code: 'live_source.refused.date_zoom' as const,
            message: "Date zoom isn't available on live sources yet.",
        },
    ];
    return features
        .filter(({ isUsed }) => isUsed)
        .map(({ code, message }) => ({ code, fieldId: null, message }));
};

/** Fields the query defines itself, where the source runs them natively. */
const getQueryDefinedFieldIds = (
    { pushdown }: ApiSourceCapabilities,
    metricQuery: MetricQuery,
): Set<FieldId> => {
    const isNative = (feature: ApiSourcePushdown) => feature === 'native';
    const additionalMetrics = metricQuery.additionalMetrics ?? [];
    return new Set([
        ...(isNative(pushdown.tableCalculations)
            ? metricQuery.tableCalculations.map(({ name }) => name)
            : []),
        ...(isNative(pushdown.customDimensions)
            ? (metricQuery.customDimensions ?? []).map(({ id }) => id)
            : []),
        ...(pushdown.customDimensions === 'local'
            ? (metricQuery.customDimensions ?? [])
                  .filter(isApiSourceLocalBin)
                  .map(({ id }) => id)
            : []),
        ...additionalMetrics
            .filter((metric) =>
                isNative(
                    isPeriodOverPeriodAdditionalMetric(metric)
                        ? pushdown.periodOverPeriod
                        : pushdown.customMetrics,
                ),
            )
            .map((metric) => getItemId(metric)),
    ]);
};

const getUnknownFieldIssues = (
    apiSource: ApiSourceExplore,
    capabilities: ApiSourceCapabilities,
    metricQuery: MetricQuery,
): ApiSourceQueryIssue[] => {
    const queryDefined = getQueryDefinedFieldIds(capabilities, metricQuery);
    const fieldIds = new Set([
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
        ...metricQuery.sorts.map((sort) => sort.fieldId),
        ...getFilterFieldIds(metricQuery),
    ]);
    return [...fieldIds]
        .filter(
            (fieldId) =>
                !getFieldRule(apiSource, fieldId) && !queryDefined.has(fieldId),
        )
        .map((fieldId) => ({
            code: 'live_source.refused.unknown_field',
            fieldId,
            message: `"${fieldId}" isn't available from this live source.`,
        }));
};

/** Refuses a field whose catalog column the live source no longer has. */
const getMissingUpstreamIssues = (
    apiSource: ApiSourceExplore,
    names: IssueNames,
    metricQuery: MetricQuery,
): ApiSourceQueryIssue[] =>
    [
        ...new Set([
            ...metricQuery.dimensions,
            ...metricQuery.metrics,
            ...metricQuery.sorts.map((sort) => sort.fieldId),
            ...getFilterFieldIds(metricQuery),
        ]),
    ].flatMap((fieldId) => {
        const column = getFieldRule(apiSource, fieldId)?.missingUpstream;
        return column === undefined
            ? []
            : [
                  {
                      code: 'live_source.refused.missing_upstream' as const,
                      fieldId,
                      message: `${names.field(fieldId)} reads column "${column}", which ${names.source} no longer has.`,
                  },
              ];
    });

/**
 * Refuses a metric used as a dimension, a dimension used as a metric, and a
 * sort on a field the query doesn't select: the API can't run them, and
 * repairing them would change what the chart shows without saying so.
 * Kinds come from the explore's fields, so they're checked only when known.
 */
const getFieldKindIssues = (
    names: IssueNames,
    metricQuery: MetricQuery,
    itemsMap: ItemsMap = {},
): ApiSourceQueryIssue[] => {
    const getItem = (fieldId: FieldId) =>
        Object.hasOwn(itemsMap, fieldId) ? itemsMap[fieldId] : undefined;
    const ruleFieldIds = (group: FilterGroup | undefined) =>
        group
            ? flattenFilterGroup(group)
                  .filter((rule) => !rule.disabled)
                  .map((rule) => rule.target.fieldId)
            : [];
    const misused = (
        fieldIds: FieldId[],
        isWrongKind: (fieldId: FieldId) => boolean,
        message: (field: string) => string,
    ): ApiSourceQueryIssue[] =>
        [...new Set(fieldIds)].filter(isWrongKind).map((fieldId) => ({
            code: 'live_source.refused.field_kind' as const,
            fieldId,
            message: message(names.field(fieldId)),
        }));
    const selected = new Set([
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
        ...metricQuery.tableCalculations.map(({ name }) => name),
    ]);
    return [
        ...misused(
            [
                ...metricQuery.dimensions,
                ...ruleFieldIds(metricQuery.filters.dimensions),
            ],
            (fieldId) => isMetricItem(getItem(fieldId)),
            (field) =>
                `${field} is a metric: select and filter it as a metric, not a dimension.`,
        ),
        ...misused(
            [
                ...metricQuery.metrics,
                ...ruleFieldIds(metricQuery.filters.metrics),
            ],
            (fieldId) => isDimension(getItem(fieldId)),
            (field) =>
                `${field} is a dimension: select and filter it as a dimension, not a metric.`,
        ),
        ...[...new Set(metricQuery.sorts.map(({ fieldId }) => fieldId))]
            .filter((fieldId) => !selected.has(fieldId))
            .map((fieldId) => ({
                code: 'live_source.refused.sort' as const,
                fieldId,
                message: `The query sorts by ${names.field(fieldId)} but doesn't select it. Select ${names.field(fieldId)} or remove the sort.`,
            })),
    ];
};

const getFilterGroupShape = (
    group: FilterGroup,
    depth = 0,
): { usesOr: boolean; isNested: boolean } => {
    const items = (isAndFilterGroup(group) ? group.and : group.or) ?? [];
    const childShapes = items
        .filter(isFilterGroup)
        .map((child) => getFilterGroupShape(child, depth + 1));
    return {
        usesOr:
            (!isAndFilterGroup(group) && items.length > 1) ||
            childShapes.some((shape) => shape.usesOr),
        isNested: depth > 0 || childShapes.some((shape) => shape.isNested),
    };
};

// One filter matching several of these values is an OR of matches
const POSITIVE_MATCH_OPERATORS = [
    FilterOperator.EQUALS,
    FilterOperator.INCLUDE,
];
const RELATIVE_DATE_OPERATORS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.NOT_IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
];

const SUB_DAY_UNITS = [
    UnitOfTime.milliseconds,
    UnitOfTime.seconds,
    UnitOfTime.minutes,
    UnitOfTime.hours,
];

const getFilterIssues = (
    apiSource: ApiSourceExplore,
    capabilities: ApiSourceCapabilities,
    names: IssueNames,
    group: FilterGroup | undefined,
    kind: 'dimensions' | 'metrics',
): ApiSourceQueryIssue[] => {
    if (!group) {
        return [];
    }
    const { filters } = capabilities;
    const shape = getFilterGroupShape(group);
    const shapeIssues = [
        ...(shape.usesOr && !filters.or
            ? [
                  {
                      code: 'live_source.refused.or_group' as const,
                      fieldId: null,
                      message:
                          'This live source only combines filters with AND. Replace the OR group with separate queries.',
                  },
              ]
            : []),
        ...(shape.isNested && !filters.nestedGroups
            ? [
                  {
                      code: 'live_source.refused.nested_group' as const,
                      fieldId: null,
                      message:
                          "This live source can't nest filter groups. Put every filter in one group.",
                  },
              ]
            : []),
    ];
    const ruleIssues = flattenFilterGroup(group)
        .filter((rule) => !rule.disabled)
        .flatMap((rule): ApiSourceQueryIssue[] => {
            const { fieldId } = rule.target;
            if (!getFieldRule(apiSource, fieldId)) {
                return [];
            }
            const isMetricFilterRefused =
                kind === 'metrics' && !capabilities.metricFilters;
            const operators = getApiSourceFilterOperators(
                apiSource,
                fieldId,
                kind === 'metrics',
            );
            const getOperatorRefusalCode = (): LiveSourceRefusalCode => {
                if (isMetricFilterRefused) {
                    return 'live_source.refused.metric_filter';
                }
                return fieldId === apiSource.dateRange?.fieldId
                    ? 'live_source.refused.date_operator'
                    : 'live_source.refused.filter_operator';
            };
            if (!operators.includes(rule.operator)) {
                return [
                    {
                        code: getOperatorRefusalCode(),
                        fieldId,
                        message:
                            operators.length === 0
                                ? `${names.field(fieldId)} can't be filtered on ${names.source}.`
                                : `${names.field(fieldId)} can't use ${names.operator(fieldId, rule.operator)} on ${names.source}. Use one of: ${operators
                                      .map((operator) =>
                                          names.operator(fieldId, operator),
                                      )
                                      .join(', ')}.`,
                    },
                ];
            }
            // A range-required date is the API's date range, not a filter
            const isDateRange =
                capabilities.dates.rangeRequired &&
                fieldId === apiSource.dateRange?.fieldId;
            if (
                !isDateRange &&
                !filters.multipleValues &&
                POSITIVE_MATCH_OPERATORS.includes(rule.operator) &&
                (rule.values ?? []).length > 1
            ) {
                return [
                    {
                        code: 'live_source.refused.multiple_values',
                        fieldId,
                        message: `${names.source} matches one value per filter; filter ${names.field(fieldId)} by one value at a time.`,
                    },
                ];
            }
            return [];
        });
    return [...shapeIssues, ...ruleIssues];
};

const RANGE_DATE_OPERATORS = [
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
];

const DAY_MS = 86_400_000;

/** A filter value as YYYY-MM-DD, or null when it isn't a date. */
const toRangeDay = (value: unknown): string | null => {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime())
            ? null
            : value.toISOString().slice(0, 10);
    }
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)
        ? value.slice(0, 10)
        : null;
};

const addRangeDays = (day: string, days: number) =>
    new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
        .toISOString()
        .slice(0, 10);

/** The days a range rule covers, both ends included; null when it isn't one. */
const getRuleDays = (
    rule: FilterRule,
): { from: string | null; to: string | null } | null => {
    const days = (rule.values ?? []).map(toRangeDay);
    if (days.some((day) => day === null)) {
        return null;
    }
    const [first, second] = days as string[];
    const expected = rule.operator === FilterOperator.IN_BETWEEN ? 2 : 1;
    if (days.length !== expected) {
        return null;
    }
    switch (rule.operator) {
        case FilterOperator.GREATER_THAN:
            return { from: addRangeDays(first, 1), to: null };
        case FilterOperator.GREATER_THAN_OR_EQUAL:
            return { from: first, to: null };
        case FilterOperator.LESS_THAN:
            return { from: null, to: addRangeDays(first, -1) };
        case FilterOperator.LESS_THAN_OR_EQUAL:
            return { from: null, to: first };
        case FilterOperator.IN_BETWEEN:
            return { from: first, to: second };
        default:
            return null;
    }
};

const laterDay = (a: string | null, b: string | null) =>
    a === null || (b !== null && b > a) ? b : a;
const earlierDay = (a: string | null, b: string | null) =>
    a === null || (b !== null && b < a) ? b : a;

/** The days AND-ed range rules leave, both ends included; null unless every rule is an absolute range. */
const getMergedRuleDays = (
    rules: FilterRule[],
): { from: string | null; to: string | null } | null => {
    const ranges = rules.map((rule) =>
        RANGE_DATE_OPERATORS.includes(rule.operator) ? getRuleDays(rule) : null,
    );
    if (ranges.length === 0 || ranges.some((range) => range === null)) {
        return null;
    }
    return (ranges as { from: string | null; to: string | null }[]).reduce(
        (merged, range) => ({
            from: laterDay(merged.from, range.from),
            to: earlierDay(merged.to, range.to),
        }),
    );
};

const isEmptyRange = (range: { from: string | null; to: string | null }) =>
    range.from !== null && range.to !== null && range.from > range.to;

/**
 * Merges the AND-ed range rules on an API's date range into the one range
 * it reads, e.g. "on or after" plus "on or before" into "between", so a
 * range written as two rules runs. Leaves the query as it is when the rules
 * aren't all absolute ranges, when the date can't take the merged operator,
 * or when the ranges don't intersect: the shared check then refuses it.
 */
export const mergeApiSourceDateRules = (
    apiSource: ApiSourceExplore,
    metricQuery: MetricQuery,
): MetricQuery => {
    const group = metricQuery.filters.dimensions;
    const { dateRange } = apiSource;
    if (
        !group ||
        !dateRange ||
        !getApiSourceCapabilities(apiSource).dates.rangeRequired ||
        !isAndFilterGroup(group)
    ) {
        return metricQuery;
    }
    const isDateRule = (item: FilterGroup | FilterRule): item is FilterRule =>
        isFilterRule(item) &&
        !item.disabled &&
        item.target.fieldId === dateRange.fieldId;
    const dateRules = group.and.filter(isDateRule);
    const days = dateRules.length > 1 ? getMergedRuleDays(dateRules) : null;
    if (!days || isEmptyRange(days)) {
        return metricQuery;
    }
    const { from, to } = days;
    const merged: FilterRule = {
        id: dateRules[0].id,
        target: dateRules[0].target,
        ...(from !== null && to !== null
            ? { operator: FilterOperator.IN_BETWEEN, values: [from, to] }
            : {
                  operator:
                      from !== null
                          ? FilterOperator.GREATER_THAN_OR_EQUAL
                          : FilterOperator.LESS_THAN_OR_EQUAL,
                  values: [from ?? to],
              }),
    };
    if (
        !getApiSourceFilterOperators(
            apiSource,
            dateRange.fieldId,
            false,
        ).includes(merged.operator)
    ) {
        return metricQuery;
    }
    const firstIndex = group.and.findIndex(isDateRule);
    return {
        ...metricQuery,
        filters: {
            ...metricQuery.filters,
            dimensions: {
                ...group,
                and: group.and
                    .map((item, index) =>
                        index === firstIndex ? merged : item,
                    )
                    .filter(
                        (item, index) =>
                            index === firstIndex || !isDateRule(item),
                    ),
            },
        },
    };
};

/**
 * An API that reads the date as one range needs one date filter, ANDed with
 * the others at the top level, in days or longer.
 */
const getDateRangeIssues = (
    apiSource: ApiSourceExplore,
    capabilities: ApiSourceCapabilities,
    group: FilterGroup | undefined,
): ApiSourceQueryIssue[] => {
    const { dateRange } = apiSource;
    if (!group || !dateRange || !capabilities.dates.rangeRequired) {
        return [];
    }
    const items = (isAndFilterGroup(group) ? group.and : group.or) ?? [];
    const isTopLevelAnd = isAndFilterGroup(group) || items.length === 1;
    const isDateRule = (item: FilterGroup | FilterRule): item is FilterRule =>
        isFilterRule(item) &&
        !item.disabled &&
        item.target.fieldId === dateRange.fieldId;
    const hasNestedDateRule = (item: FilterGroup | FilterRule): boolean =>
        isFilterGroup(item) &&
        ((isAndFilterGroup(item) ? item.and : item.or) ?? []).some(
            (child) => isDateRule(child) || hasNestedDateRule(child),
        );
    const dateRules = items.filter(isDateRule);
    // Sources without OR or nesting already refuse the whole group
    const { filters } = capabilities;
    if (
        (filters.nestedGroups && items.some(hasNestedDateRule)) ||
        (filters.or && dateRules.length > 0 && !isTopLevelAnd)
    ) {
        return [
            {
                code: 'live_source.refused.date_range',
                fieldId: dateRange.fieldId,
                message:
                    'Filter the date with one filter combined with the others by AND, not inside an OR group.',
            },
        ];
    }
    if (dateRules.length > 1) {
        const days = getMergedRuleDays(dateRules);
        return [
            {
                code: 'live_source.refused.date_range',
                fieldId: dateRange.fieldId,
                message:
                    days && isEmptyRange(days)
                        ? "The date filters don't overlap: combine them into one range that does."
                        : 'Filter the date once: combine the date filters into one range.',
            },
        ];
    }
    return dateRules.flatMap((rule): ApiSourceQueryIssue[] => {
        const settings: unknown = rule.settings;
        const unit =
            typeof settings === 'object' &&
            settings !== null &&
            'unitOfTime' in settings
                ? settings.unitOfTime
                : undefined;
        return RELATIVE_DATE_OPERATORS.includes(rule.operator) &&
            SUB_DAY_UNITS.some((subDayUnit) => subDayUnit === unit)
            ? [
                  {
                      code: 'live_source.refused.date_operator' as const,
                      fieldId: dateRange.fieldId,
                      message: `Live sources report by day; filter in days or longer, not ${String(unit)}.`,
                  },
              ]
            : [];
    });
};

const getIncompatibilityIssues = (
    apiSource: ApiSourceExplore,
    names: IssueNames,
    metricQuery: MetricQuery,
): ApiSourceQueryIssue[] => {
    const selected = new Set([
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
    ]);
    const selectedOrFiltered = new Set([
        ...selected,
        ...getFilterFieldIds(metricQuery),
    ]);
    return apiSource.incompatible.flatMap((incompatibility) => {
        const used = incompatibility.selectedOnly
            ? selected
            : selectedOrFiltered;
        const field = incompatibility.fields.find((id) => used.has(id));
        const other = incompatibility.with.find((id) => used.has(id));
        if (!field || !other) {
            return [];
        }
        return [
            {
                code: 'live_source.refused.field_combination',
                fieldId: field,
                message: `${names.field(field)} can't be combined with ${names.field(other)}: ${incompatibility.reason}`,
            },
        ];
    });
};

const getSizeIssues = (
    apiSource: ApiSourceExplore,
    metricQuery: MetricQuery,
): ApiSourceQueryIssue[] => {
    const limits = [
        {
            count: metricQuery.dimensions.length,
            max: apiSource.maxDimensions,
            noun: 'dimensions',
        },
        {
            count: metricQuery.metrics.length,
            max: apiSource.maxMetrics,
            noun: 'metrics',
        },
    ];
    return limits
        .filter(({ count, max }) => max !== null && count > max)
        .map(({ count, max, noun }) => ({
            code: 'live_source.refused.too_many_fields',
            fieldId: null,
            message: `This live source allows at most ${max} ${noun} per query; this one has ${count}.`,
        }));
};

/**
 * Refuses custom dimensions Lightdash can't bin over the API's rows: custom
 * SQL, bins by a number of buckets, bins of a field the API can't group by,
 * and filters on a bin, which the API would have to apply.
 */
const getLocalCustomDimensionIssues = (
    apiSource: ApiSourceExplore,
    { pushdown }: ApiSourceCapabilities,
    names: IssueNames,
    metricQuery: MetricQuery,
    itemsMap: ItemsMap = {},
): ApiSourceQueryIssue[] => {
    if (pushdown.customDimensions !== 'local') return [];
    // Filters can name a bin the query doesn't select
    const customDimensions = metricQuery.customDimensions ?? [];
    const selected = getSelectedCustomDimensions(metricQuery);
    const binIds = new Set(
        customDimensions.filter(isApiSourceLocalBin).map(({ id }) => id),
    );
    const code = 'live_source.refused.custom_dimension' as const;
    const filtered = new Set(
        getFilterFieldIds(metricQuery).filter((fieldId) => binIds.has(fieldId)),
    );
    return [
        ...selected.flatMap((customDimension): ApiSourceQueryIssue[] => {
            if (customDimension.type === CustomDimensionType.SQL) {
                return [
                    {
                        code,
                        fieldId: customDimension.id,
                        message: `Custom SQL dimensions can't run on live sources yet. Remove ${customDimension.name} from the query.`,
                    },
                ];
            }
            if (customDimension.binType === BinType.FIXED_NUMBER) {
                return [
                    {
                        code,
                        fieldId: customDimension.id,
                        message: `${customDimension.name} bins by a number of buckets, which live sources can't run. Bin by width or custom ranges instead.`,
                    },
                ];
            }
            const { dimensionId } = customDimension;
            const isGroupable =
                !!getFieldRule(apiSource, dimensionId) &&
                !(
                    Object.hasOwn(itemsMap, dimensionId) &&
                    isMetricItem(itemsMap[dimensionId])
                );
            return isGroupable
                ? []
                : [
                      {
                          code,
                          fieldId: customDimension.id,
                          message: `${customDimension.name} bins ${names.field(customDimension.dimensionId)}, which this live source can't group by.`,
                      },
                  ];
        }),
        ...[...filtered].map((fieldId) => ({
            code,
            fieldId,
            message: `Filters on custom dimensions can't run on live sources yet. Filter on ${names.field(
                customDimensions.find(
                    (customDimension): customDimension is CustomBinDimension =>
                        customDimension.id === fieldId &&
                        isApiSourceLocalBin(customDimension),
                )?.dimensionId ?? fieldId,
            )} instead.`,
        })),
    ];
};

/** Every reason the API behind `apiSource` can't answer `metricQuery`; empty when it can. */
export const getApiSourceQueryIssues = (
    apiSource: ApiSourceExplore,
    metricQuery: MetricQuery,
    context: ApiSourceQueryContext = {},
): ApiSourceQueryIssue[] => {
    const capabilities = getApiSourceCapabilities(apiSource);
    const names = getIssueNames(apiSource, context.itemsMap);
    // Checked as compiled: a range written as two rules runs as one
    const merged = mergeApiSourceDateRules(apiSource, metricQuery);
    const { dimensions, metrics } = merged.filters;
    const filterIssues = (
        group: FilterGroup | undefined,
        kind: 'dimensions' | 'metrics',
    ) => getFilterIssues(apiSource, capabilities, names, group, kind);
    return [
        ...getUnsupportedFeatureIssues(capabilities, metricQuery, context),
        ...getLocalCustomDimensionIssues(
            apiSource,
            capabilities,
            names,
            metricQuery,
            context.itemsMap,
        ),
        ...getUnknownFieldIssues(apiSource, capabilities, metricQuery),
        ...getMissingUpstreamIssues(apiSource, names, metricQuery),
        ...getFieldKindIssues(names, metricQuery, context.itemsMap),
        ...filterIssues(dimensions, 'dimensions'),
        ...filterIssues(metrics, 'metrics'),
        ...getDateRangeIssues(apiSource, capabilities, dimensions),
        ...getIncompatibilityIssues(apiSource, names, metricQuery),
        ...getSizeIssues(apiSource, metricQuery),
    ];
};
