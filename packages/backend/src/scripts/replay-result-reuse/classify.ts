import {
    FilterOperator,
    getItemId,
    isAndFilterGroup,
    isDimension,
    isFilterRule,
    isMetric,
    isOrFilterGroup,
    preAggregateUtils,
    PreAggregateMetricRepresentationKind,
    QueryExecutionContext,
    type FilterGroup,
    type FilterGroupItem,
    type ItemsMap,
    type MetricQuery,
    type TimeFrames,
} from '@lightdash/common';

export enum ReuseStep {
    SORT = 'sort',
    LIMIT = 'limit',
    PROJECTION = 'projection',
    TABLE_CALC = 'table_calc',
    FILTER = 'filter',
    REAGGREGATE = 'reaggregate',
    TIME_GRAIN = 'time_grain',
    TOTAL = 'total',
}

export const EXACT_REPEAT = 'exact_repeat';

export type ReuseRule = ReuseStep | typeof EXACT_REPEAT;

// Ordered cheapest to most expensive; the last step present names the rule.
const STEP_COST_ORDER: readonly ReuseStep[] = [
    ReuseStep.SORT,
    ReuseStep.LIMIT,
    ReuseStep.PROJECTION,
    ReuseStep.TABLE_CALC,
    ReuseStep.FILTER,
    ReuseStep.REAGGREGATE,
    ReuseStep.TIME_GRAIN,
    ReuseStep.TOTAL,
];

// Ordered by how far the pair got before failing; later means closer to reuse.
export enum BailReason {
    CONTEXT_CHANGED = 'context_changed',
    PIVOTED = 'pivoted',
    CUSTOM_FIELD_CHANGED = 'custom_field_changed',
    METRIC_NOT_IN_PARENT = 'metric_not_in_parent',
    DIMENSION_NOT_IN_PARENT = 'dimension_not_in_parent',
    PARENT_TRUNCATED = 'parent_truncated',
    FILTER_NOT_NARROWER = 'filter_not_narrower',
    PARENT_POST_AGGREGATION_FILTER = 'parent_post_aggregation_filter',
    NON_ADDITIVE_METRIC = 'non_additive_metric',
    DECOMPOSABLE_METRIC = 'decomposable_metric',
}

const BAIL_ORDER = Object.values(BailReason);

export const getBailRank = (reason: BailReason) => BAIL_ORDER.indexOf(reason);

export const getRuleCost = (rule: ReuseRule) =>
    rule === EXACT_REPEAT ? -1 : STEP_COST_ORDER.indexOf(rule);

export type ReuseDecision =
    | { derivable: true; rule: ReuseRule; steps: ReuseStep[] }
    | { derivable: false; reason: BailReason };

type MetricAdditivity = 'additive' | 'decomposable' | 'non_additive';

type FilterItem = {
    canonical: string;
    fieldIds: string[];
    // Set only for a plain rule, the only shape that can be tightened in place.
    rule: {
        fieldId: string;
        operator: FilterOperator;
        values: unknown[];
        settings: string;
    } | null;
};

type TimeDimension = { base: string; timeFrame: TimeFrames };

export type NormalizedQuery = {
    exploreName: string;
    context: string;
    dimensions: string[];
    metrics: string[];
    dimensionFilters: FilterItem[];
    metricFilters: FilterItem[];
    tableCalculationFilters: string;
    sorts: string;
    limit: number;
    tableCalculations: string;
    customFields: Record<string, string>;
    metricAdditivity: Record<string, MetricAdditivity>;
    timeDimensions: Record<string, TimeDimension>;
    isPivoted: boolean;
    isTotal: boolean;
    totalRowCount: number | null;
};

export type NormalizeArgs = {
    metricQuery: MetricQuery;
    fields: ItemsMap;
    usedParameters: unknown;
    dateZoom: unknown;
    isPivoted: boolean;
    context: string;
    totalRowCount: number | null;
};

const stableStringify = (value: unknown, dropKeys: string[] = []): string => {
    const walk = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(walk);
        if (node !== null && typeof node === 'object') {
            return Object.keys(node)
                .filter((key) => !dropKeys.includes(key))
                .sort()
                .reduce<Record<string, unknown>>((acc, key) => {
                    acc[key] = walk((node as Record<string, unknown>)[key]);
                    return acc;
                }, {});
        }
        return node;
    };
    return JSON.stringify(walk(value)) ?? 'null';
};

const getFieldIds = (item: FilterGroupItem): string[] => {
    if (isFilterRule(item)) return [item.target.fieldId];
    const children = isAndFilterGroup(item) ? item.and : item.or;
    return children.flatMap(getFieldIds);
};

const toFilterItem = (item: FilterGroupItem): FilterItem => ({
    canonical: stableStringify(item, ['id']),
    fieldIds: getFieldIds(item),
    rule: isFilterRule(item)
        ? {
              fieldId: item.target.fieldId,
              operator: item.operator,
              values: item.values ?? [],
              settings: stableStringify(item.settings ?? null),
          }
        : null,
});

// Flattens to the list of conditions that are AND-ed at the top level.
const flattenAnd = (group: FilterGroup | undefined): FilterItem[] => {
    if (!group) return [];
    if (isAndFilterGroup(group)) {
        return group.and.flatMap((item) =>
            isFilterRule(item) ? [toFilterItem(item)] : flattenAnd(item),
        );
    }
    if (isOrFilterGroup(group)) {
        if (group.or.length === 0) return [];
        if (group.or.length === 1) {
            const [only] = group.or;
            return isFilterRule(only) ? [toFilterItem(only)] : flattenAnd(only);
        }
    }
    return [toFilterItem(group)];
};

const getMetricAdditivity = (
    fields: ItemsMap,
    fieldId: string,
): MetricAdditivity => {
    const field = fields[fieldId];
    if (!field || !isMetric(field)) return 'non_additive';
    const { kind } = preAggregateUtils.getMetricRepresentation(field.type);
    switch (kind) {
        case PreAggregateMetricRepresentationKind.DIRECT:
            return 'additive';
        case PreAggregateMetricRepresentationKind.DECOMPOSED:
            return 'decomposable';
        default:
            return 'non_additive';
    }
};

const TOTAL_CONTEXTS: string[] = [
    QueryExecutionContext.CALCULATE_TOTAL,
    QueryExecutionContext.CALCULATE_SUBTOTAL,
];

export const isTotalContext = (context: string) =>
    TOTAL_CONTEXTS.includes(context);

export const normalizeQuery = ({
    metricQuery,
    fields,
    usedParameters,
    dateZoom,
    isPivoted,
    context,
    totalRowCount,
}: NormalizeArgs): NormalizedQuery | null => {
    if (
        !metricQuery ||
        typeof metricQuery.exploreName !== 'string' ||
        !Array.isArray(metricQuery.dimensions) ||
        !Array.isArray(metricQuery.metrics)
    ) {
        return null;
    }

    const selected = new Set([
        ...metricQuery.dimensions,
        ...metricQuery.metrics,
    ]);
    const customFields = [
        ...(metricQuery.additionalMetrics ?? []).map((metric) => ({
            id: getItemId(metric),
            definition: metric,
        })),
        ...(metricQuery.customDimensions ?? []).map((dimension) => ({
            id: dimension.id,
            definition: dimension,
        })),
    ]
        .filter(({ id }) => selected.has(id))
        .reduce<Record<string, string>>((acc, { id, definition }) => {
            acc[id] = stableStringify(definition, ['uuid']);
            return acc;
        }, {});

    const timeDimensions = metricQuery.dimensions.reduce<
        Record<string, TimeDimension>
    >((acc, fieldId) => {
        const field = fields?.[fieldId];
        if (
            field &&
            isDimension(field) &&
            field.timeInterval &&
            field.timeIntervalBaseDimensionName
        ) {
            acc[fieldId] = {
                base: `${field.table}.${field.timeIntervalBaseDimensionName}`,
                timeFrame: field.timeInterval,
            };
        }
        return acc;
    }, {});

    return {
        exploreName: metricQuery.exploreName,
        context: stableStringify({
            timezone: metricQuery.timezone ?? null,
            usedParameters: usedParameters ?? {},
            dateZoom: dateZoom ?? null,
        }),
        dimensions: [...metricQuery.dimensions].sort(),
        metrics: [...metricQuery.metrics].sort(),
        dimensionFilters: flattenAnd(metricQuery.filters?.dimensions),
        metricFilters: flattenAnd(metricQuery.filters?.metrics),
        tableCalculationFilters: stableStringify(
            flattenAnd(metricQuery.filters?.tableCalculations)
                .map((item) => item.canonical)
                .sort(),
        ),
        sorts: stableStringify(metricQuery.sorts ?? []),
        limit: metricQuery.limit,
        tableCalculations: stableStringify(
            [...(metricQuery.tableCalculations ?? [])].sort((a, b) =>
                a.name.localeCompare(b.name),
            ),
        ),
        customFields,
        metricAdditivity: metricQuery.metrics.reduce<
            Record<string, MetricAdditivity>
        >((acc, fieldId) => {
            acc[fieldId] = getMetricAdditivity(fields ?? {}, fieldId);
            return acc;
        }, {}),
        timeDimensions,
        isPivoted,
        isTotal: isTotalContext(context),
        totalRowCount,
    };
};

const toNumber = (value: unknown): number | null => {
    const parsed = typeof value === 'number' ? value : Number(value);
    return value === null || value === '' || Number.isNaN(parsed)
        ? null
        : parsed;
};

const isTighterRule = (
    parent: NonNullable<FilterItem['rule']>,
    child: NonNullable<FilterItem['rule']>,
): boolean => {
    if (
        parent.fieldId !== child.fieldId ||
        parent.operator !== child.operator ||
        parent.settings !== child.settings
    ) {
        return false;
    }
    const parentValue = toNumber(parent.values[0]);
    const childValue = toNumber(child.values[0]);
    switch (parent.operator) {
        case FilterOperator.EQUALS: {
            const allowed = new Set(parent.values.map((v) => String(v)));
            return (
                child.values.length > 0 &&
                child.values.every((v) => allowed.has(String(v)))
            );
        }
        case FilterOperator.IN_THE_PAST:
        case FilterOperator.IN_THE_NEXT:
        case FilterOperator.LESS_THAN:
        case FilterOperator.LESS_THAN_OR_EQUAL:
            return (
                parentValue !== null &&
                childValue !== null &&
                childValue <= parentValue
            );
        case FilterOperator.GREATER_THAN:
        case FilterOperator.GREATER_THAN_OR_EQUAL:
            return (
                parentValue !== null &&
                childValue !== null &&
                childValue >= parentValue
            );
        default:
            return false;
    }
};

type FilterComparison = 'equal' | 'narrower' | 'not_narrower';

// The child is narrower when it keeps every parent condition, or tightens it,
// and only adds conditions on fields the parent result can evaluate.
const compareFilters = (
    parent: FilterItem[],
    child: FilterItem[],
    availableFieldIds: Set<string>,
): FilterComparison => {
    const unmatchedChild = [...child];
    const unmatchedParent = parent.filter((item) => {
        const index = unmatchedChild.findIndex(
            (candidate) => candidate.canonical === item.canonical,
        );
        if (index === -1) return true;
        unmatchedChild.splice(index, 1);
        return false;
    });

    if (unmatchedParent.length === 0 && unmatchedChild.length === 0) {
        return 'equal';
    }

    const isEvaluable = (item: FilterItem) =>
        item.fieldIds.every((fieldId) => availableFieldIds.has(fieldId));

    const allParentTightened = unmatchedParent.every((parentItem) => {
        const index = unmatchedChild.findIndex(
            (candidate) =>
                parentItem.rule !== null &&
                candidate.rule !== null &&
                isEvaluable(candidate) &&
                isTighterRule(parentItem.rule, candidate.rule),
        );
        if (index === -1) return false;
        unmatchedChild.splice(index, 1);
        return true;
    });

    return allParentTightened && unmatchedChild.every(isEvaluable)
        ? 'narrower'
        : 'not_narrower';
};

const bail = (reason: BailReason): ReuseDecision => ({
    derivable: false,
    reason,
});

const isComplete = (query: NormalizedQuery) =>
    query.totalRowCount !== null && query.totalRowCount < query.limit;

type DimensionComparison =
    | { derivable: false }
    | { derivable: true; isCoarser: boolean; usesTimeGrain: boolean };

const compareDimensions = (
    parent: NormalizedQuery,
    child: NormalizedQuery,
): DimensionComparison => {
    const parentDimensions = new Set(parent.dimensions);
    const consumed = new Set<string>();
    let usesTimeGrain = false;

    const allDerivable = child.dimensions.every((fieldId) => {
        if (parentDimensions.has(fieldId)) {
            consumed.add(fieldId);
            return true;
        }
        const childTime = child.timeDimensions[fieldId];
        if (!childTime) return false;
        const source = parent.dimensions.find((parentFieldId) => {
            const parentTime = parent.timeDimensions[parentFieldId];
            return (
                parentTime !== undefined &&
                parentTime.base === childTime.base &&
                preAggregateUtils.getTimeFrameDerivability(
                    childTime.timeFrame,
                    parentTime.timeFrame,
                ) === preAggregateUtils.TimeFrameDerivability.DERIVABLE
            );
        });
        if (!source) return false;
        consumed.add(source);
        usesTimeGrain = true;
        return true;
    });

    if (!allDerivable) return { derivable: false };
    return {
        derivable: true,
        usesTimeGrain,
        isCoarser: usesTimeGrain || consumed.size < parentDimensions.size,
    };
};

export const classifyReuse = (
    parent: NormalizedQuery,
    child: NormalizedQuery,
): ReuseDecision => {
    if (parent.context !== child.context) {
        return bail(BailReason.CONTEXT_CHANGED);
    }
    if (parent.isPivoted || child.isPivoted) return bail(BailReason.PIVOTED);

    const customFieldChanged = Object.entries(child.customFields).some(
        ([fieldId, definition]) =>
            parent.customFields[fieldId] !== undefined &&
            parent.customFields[fieldId] !== definition,
    );
    if (customFieldChanged) return bail(BailReason.CUSTOM_FIELD_CHANGED);

    const parentMetrics = new Set(parent.metrics);
    if (!child.metrics.every((fieldId) => parentMetrics.has(fieldId))) {
        return bail(BailReason.METRIC_NOT_IN_PARENT);
    }

    const dimensions = compareDimensions(parent, child);
    if (!dimensions.derivable) return bail(BailReason.DIMENSION_NOT_IN_PARENT);

    const needsReaggregation = dimensions.isCoarser || child.isTotal;
    const sameSorts = parent.sorts === child.sorts;
    const sameTableCalculations =
        parent.tableCalculations === child.tableCalculations &&
        parent.tableCalculationFilters === child.tableCalculationFilters;
    const hasProjection = child.metrics.length < parent.metrics.length;

    const dimensionFilters = compareFilters(
        parent.dimensionFilters,
        child.dimensionFilters,
        new Set(parent.dimensions),
    );
    const metricFilters = compareFilters(
        parent.metricFilters,
        child.metricFilters,
        parentMetrics,
    );

    if (!isComplete(parent)) {
        // A truncated result only holds a prefix, so it can serve a shorter prefix and nothing else.
        const isPrefix =
            !needsReaggregation &&
            !hasProjection &&
            sameSorts &&
            sameTableCalculations &&
            child.tableCalculations === '[]' &&
            dimensionFilters === 'equal' &&
            metricFilters === 'equal' &&
            child.limit <= parent.limit;
        if (!isPrefix) return bail(BailReason.PARENT_TRUNCATED);
        return child.limit === parent.limit
            ? { derivable: true, rule: EXACT_REPEAT, steps: [] }
            : {
                  derivable: true,
                  rule: ReuseStep.LIMIT,
                  steps: [ReuseStep.LIMIT],
              };
    }

    if (dimensionFilters === 'not_narrower' || metricFilters === 'not_narrower')
        return bail(BailReason.FILTER_NOT_NARROWER);

    // Rows a parent dropped after aggregating cannot be restored for a rollup.
    const parentFiltersAfterAggregation =
        parent.metricFilters.length > 0 ||
        parent.tableCalculationFilters !== '[]';
    if (
        parentFiltersAfterAggregation &&
        (needsReaggregation ||
            parent.tableCalculationFilters !== child.tableCalculationFilters)
    ) {
        return bail(BailReason.PARENT_POST_AGGREGATION_FILTER);
    }

    if (needsReaggregation) {
        const additivity = child.metrics.map(
            (fieldId) => child.metricAdditivity[fieldId] ?? 'non_additive',
        );
        if (additivity.includes('non_additive')) {
            return bail(BailReason.NON_ADDITIVE_METRIC);
        }
        if (additivity.includes('decomposable')) {
            return bail(BailReason.DECOMPOSABLE_METRIC);
        }
    }

    const hasFilter =
        dimensionFilters === 'narrower' || metricFilters === 'narrower';
    const rowsChange = hasFilter || needsReaggregation;
    const active: Record<ReuseStep, boolean> = {
        [ReuseStep.SORT]: !sameSorts,
        [ReuseStep.LIMIT]:
            parent.totalRowCount !== null && child.limit < parent.totalRowCount,
        [ReuseStep.PROJECTION]: hasProjection,
        // Table calculations are recomputed whenever the rows under them change.
        [ReuseStep.TABLE_CALC]:
            !sameTableCalculations ||
            (rowsChange && child.tableCalculations !== '[]'),
        [ReuseStep.FILTER]: hasFilter,
        [ReuseStep.REAGGREGATE]: dimensions.isCoarser,
        [ReuseStep.TIME_GRAIN]: dimensions.usesTimeGrain,
        [ReuseStep.TOTAL]: child.isTotal,
    };
    const steps = STEP_COST_ORDER.filter((step) => active[step]);
    const rule = steps.length > 0 ? steps[steps.length - 1] : EXACT_REPEAT;

    return { derivable: true, rule, steps };
};
