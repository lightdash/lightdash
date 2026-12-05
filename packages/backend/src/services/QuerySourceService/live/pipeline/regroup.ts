import {
    assertUnreachable,
    DimensionType,
    getApiSourceCapabilities,
    getItemId,
    UnexpectedServerError,
    type ApiSourceMetricAggregation,
    type CustomBinDimension,
    type Explore,
    type FieldId,
    type Metric,
    type SortField,
} from '@lightdash/common';
import { compareValues, sortRows } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { toLiveBin, toNumber } from './bins';
import { filterLiveRows, type LiveRowFilter } from './filter';
import type { LiveRows } from './pipeline';

/** A metric the composer step computes from records, by its SQL function. */
export type LiveRowAggregate =
    | 'count'
    | 'count_distinct'
    | 'sum'
    | 'min'
    | 'max'
    | 'average';

/** How the composer step combines one metric's values when rows regroup. */
export type LiveRegroupMetric =
    | { fieldId: FieldId; combine: 'sum' }
    /**
     * Computed from the records' values of `reads`, as the metric's SQL
     * function would: the vendor sends rows, not totals.
     */
    | {
          fieldId: FieldId;
          combine: 'aggregate';
          aggregate: LiveRowAggregate;
          reads: FieldId;
          /** The result column's type: the read field's for min and max. */
          type: DimensionType;
      }
    /** The grain doesn't change: every group is one row. */
    | { fieldId: FieldId; combine: 'only' }
    /** sum(numerator) / sum(denominator), read from the fetch's rows. */
    | {
          fieldId: FieldId;
          combine: 'ratio';
          numerator: FieldId;
          denominator: FieldId;
      };

/** Regrouping a fetch's rows by fewer or coarser dimensions. */
export type LiveRegroup = {
    /** Fields the regrouped rows are grouped by: the fetch's, or bins. */
    groupBy: FieldId[];
    /** Custom dimensions binned from the fetch's rows before grouping. */
    bins: CustomBinDimension[];
    metrics: LiveRegroupMetric[];
    /** Filters on the fetch's rows the vendor couldn't apply, before grouping. */
    where?: LiveRowFilter[];
    /** Filters on the regrouped metrics, before sorting. */
    having?: LiveRowFilter[];
    sorts: SortField[];
    limit: number;
    /**
     * The fields the query returns, in order: `groupBy` then `metrics`
     * when absent. Metrics only another field reads are left out.
     */
    output?: FieldId[];
};

const getExploreMetric = (explore: Explore, name: string): Metric => {
    const metric = explore.tables[explore.baseTable]?.metrics[name];
    if (!metric) {
        throw new UnexpectedServerError(
            `Live explore "${explore.name}" has no metric "${name}"`,
        );
    }
    return metric;
};

/**
 * How each metric regroups, from the catalog column it reads (carried on its
 * field rule), never from its type: additive metrics sum, ratios recompute
 * from their parts, anything else refuses, because the vendor's value can't
 * be combined. `across` names what the rows regroup across, as the user
 * calls it.
 */
export const toLiveRegroupMetrics = ({
    explore,
    metricIds,
    across,
}: {
    explore: Explore;
    metricIds: FieldId[];
    /** Null when no dimension is regrouped away, so every group is one row. */
    across: string | null;
}): LiveRegroupMetric[] => {
    if (across === null) {
        return metricIds.map((fieldId) => ({ fieldId, combine: 'only' }));
    }
    const apiSource = getLiveExplore(explore);
    // Explores built before field rules carried it keep their tags until rebuilt
    const tags = getApiSourceCapabilities(apiSource).metrics;
    const getRegroup = (metric: Metric): ApiSourceMetricAggregation => {
        const fieldId = getItemId(metric);
        const rule = Object.hasOwn(apiSource.fields, fieldId)
            ? apiSource.fields[fieldId]
            : undefined;
        return (
            rule?.regroup ??
            (Object.hasOwn(tags, metric.name)
                ? tags[metric.name]
                : undefined) ?? {
                aggregation: 'non_additive',
            }
        );
    };
    const metrics = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    );
    const refuse = (metric: Metric) =>
        refuseLiveQuery(
            'live_source.refused.non_additive',
            `${metric.label} can't be combined across ${across}; use a built-in grain.`,
        );
    const isAdditive = (metric: Metric) =>
        getRegroup(metric).aggregation === 'additive';
    return metricIds.map((fieldId): LiveRegroupMetric => {
        const metric = metrics.find((item) => getItemId(item) === fieldId);
        if (!metric) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        const aggregation = getRegroup(metric);
        switch (aggregation.aggregation) {
            case 'additive':
                return { fieldId, combine: 'sum' };
            case 'ratio': {
                const numerator = getExploreMetric(
                    explore,
                    aggregation.numerator,
                );
                const denominator = getExploreMetric(
                    explore,
                    aggregation.denominator,
                );
                // A ratio of parts that don't sum is the vendor's value too
                if (!isAdditive(numerator) || !isAdditive(denominator)) {
                    throw refuse(metric);
                }
                return {
                    fieldId,
                    combine: 'ratio',
                    numerator: getItemId(numerator),
                    denominator: getItemId(denominator),
                };
            }
            case 'non_additive':
            default:
                throw refuse(metric);
        }
    });
};

/** Fields the regroup reads from the fetch's rows besides its output. */
export const getLiveRegroupParts = (metrics: LiveRegroupMetric[]): FieldId[] =>
    metrics.flatMap((metric) => {
        switch (metric.combine) {
            case 'ratio':
                return [metric.numerator, metric.denominator];
            case 'aggregate':
                return [metric.reads];
            default:
                return [];
        }
    });

/** The sum of the values present, or null when none is. */
const sum = (values: unknown[]): number | null =>
    values
        .map(toNumber)
        .reduce<number | null>(
            (total, value) => (value === null ? total : (total ?? 0) + value),
            null,
        );

const toOrderId = (fieldId: FieldId) => `${fieldId}__order`;

const isPresent = <T>(value: T | null | undefined): value is T =>
    value !== null && value !== undefined;

/** The extreme value present, numbers compared as numbers; null when none is. */
const extreme = (
    values: unknown[],
    type: DimensionType,
    sign: 1 | -1,
): unknown => {
    const present =
        type === DimensionType.NUMBER
            ? values.map(toNumber).filter(isPresent)
            : values.filter(isPresent);
    return present.reduce<unknown>(
        (best, value) =>
            best === null || sign * compareValues(value, best) > 0
                ? value
                : best,
        null,
    );
};

/** What the metric's SQL function returns over the records' values. */
const aggregate = (
    kind: LiveRowAggregate,
    values: unknown[],
    type: DimensionType,
): unknown => {
    switch (kind) {
        case 'count':
            return values.filter(isPresent).length;
        case 'count_distinct':
            return new Set(
                values.filter(isPresent).map((value) => JSON.stringify(value)),
            ).size;
        case 'sum':
            return sum(values);
        case 'average': {
            const numbers = values.map(toNumber).filter(isPresent);
            return numbers.length === 0
                ? null
                : numbers.reduce((total, value) => total + value, 0) /
                      numbers.length;
        }
        case 'min':
            return extreme(values, type, -1);
        case 'max':
            return extreme(values, type, 1);
        default:
            return assertUnreachable(kind, 'Unknown row aggregate');
    }
};

const combine = (
    metric: LiveRegroupMetric,
    group: Record<string, unknown>[],
): unknown => {
    const values = (fieldId: FieldId) => group.map((row) => row[fieldId]);
    switch (metric.combine) {
        case 'sum':
            return sum(values(metric.fieldId));
        case 'ratio': {
            const numerator = sum(values(metric.numerator));
            const denominator = sum(values(metric.denominator));
            return numerator === null || !denominator
                ? null
                : numerator / denominator;
        }
        case 'only':
            if (group.length !== 1) {
                throw new UnexpectedServerError(
                    `Live regroup combined ${group.length} rows of "${metric.fieldId}", which can't be combined`,
                );
            }
            return group[0][metric.fieldId] ?? null;
        case 'aggregate':
            return aggregate(
                metric.aggregate,
                values(metric.reads),
                metric.type,
            );
        default:
            return assertUnreachable(metric, 'Unknown regroup combine');
    }
};

/** Regrouped rows, before the metric filters, sorts and limit. */
export type LiveGroupedRows = LiveRows & {
    /** Bins among the grouped fields, sorted by their place, not label. */
    binIds: Set<FieldId>;
};

/**
 * Regroups a fetch's rows by `groupBy`, after filtering and binning:
 * additive metrics sum, ratios recompute from their summed parts and
 * metrics over records run their SQL function on the records' values.
 */
export const groupLiveRows = (
    { rows, columns }: LiveRows,
    { groupBy, bins, metrics, where = [] }: LiveRegroup,
): LiveGroupedRows => {
    const binned = filterLiveRows(rows, where).map((row) => ({
        ...row,
        ...Object.fromEntries(
            bins.flatMap((bin) => {
                const { label, order } = toLiveBin(bin, row[bin.dimensionId]);
                return [
                    [bin.id, label],
                    [toOrderId(bin.id), order],
                ];
            }),
        ),
    }));
    const groups = new Map<string, Record<string, unknown>[]>();
    binned.forEach((row) => {
        const key = JSON.stringify(groupBy.map((fieldId) => row[fieldId]));
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
    });
    // Metrics over no records still answer one row, as SQL's do: a count of 0
    if (
        groupBy.length === 0 &&
        groups.size === 0 &&
        metrics.length > 0 &&
        metrics.every(({ combine: kind }) => kind === 'aggregate')
    ) {
        groups.set('[]', []);
    }
    // Min and max of a computed column take the type DuckDB gave it
    const typed = metrics.map((metric) =>
        metric.combine === 'aggregate' &&
        (metric.aggregate === 'min' || metric.aggregate === 'max') &&
        columns[metric.reads]
            ? { ...metric, type: columns[metric.reads].type }
            : metric,
    );
    const binIds = new Set(bins.map(({ id }) => id));
    return {
        rows: [...groups.values()].map((group) =>
            Object.fromEntries([
                ...groupBy.map((fieldId) => [
                    fieldId,
                    group[0]?.[fieldId] ?? null,
                ]),
                ...[...binIds].map((id) => [
                    toOrderId(id),
                    group[0]?.[toOrderId(id)],
                ]),
                ...typed.map((metric) => [
                    metric.fieldId,
                    combine(metric, group),
                ]),
            ]),
        ),
        columns: Object.fromEntries(
            [...groupBy, ...typed.map(({ fieldId }) => fieldId)].flatMap(
                (fieldId) => {
                    if (binIds.has(fieldId)) {
                        return [
                            [
                                fieldId,
                                {
                                    reference: fieldId,
                                    type: DimensionType.STRING,
                                },
                            ],
                        ];
                    }
                    const computed = typed.find(
                        (metric) =>
                            metric.fieldId === fieldId &&
                            metric.combine === 'aggregate',
                    );
                    if (computed?.combine === 'aggregate') {
                        return [
                            [
                                fieldId,
                                { reference: fieldId, type: computed.type },
                            ],
                        ];
                    }
                    return columns[fieldId]
                        ? [[fieldId, columns[fieldId]]]
                        : [];
                },
            ),
        ),
        binIds,
    };
};

/**
 * Filters the regrouped metrics, sorts (a bin by its place among the bins)
 * and limits the rows; fields the query didn't ask for are dropped.
 */
export const finishLiveRows = (
    { rows, columns, binIds }: LiveGroupedRows,
    { groupBy, metrics, having = [], sorts, limit, output }: LiveRegroup,
): LiveRows => {
    const outputIds = output ?? [
        ...groupBy,
        ...metrics.map(({ fieldId }) => fieldId),
    ];
    const sorted = sortRows(
        filterLiveRows(rows, having),
        sorts.map((sort) =>
            binIds.has(sort.fieldId)
                ? { ...sort, fieldId: toOrderId(sort.fieldId) }
                : sort,
        ),
    ).slice(0, limit);
    return {
        rows: sorted.map((row) =>
            Object.fromEntries(
                outputIds.map((fieldId) => [fieldId, row[fieldId]]),
            ),
        ),
        columns: Object.fromEntries(
            outputIds.flatMap((fieldId) =>
                columns[fieldId] ? [[fieldId, columns[fieldId]]] : [],
            ),
        ),
    };
};

/**
 * Regroups a fetch's rows by `groupBy`, after filtering and binning, then
 * filters the metrics, sorts and limits: `groupLiveRows`, then
 * `finishLiveRows`.
 */
export const regroupLiveRows = (rows: LiveRows, regroup: LiveRegroup) =>
    finishLiveRows(groupLiveRows(rows, regroup), regroup);
