import {
    DimensionType,
    getApiSourceCapabilities,
    getItemId,
    MetricType,
    UnexpectedServerError,
    type ApiSourceMetricAggregation,
    type CustomBinDimension,
    type Explore,
    type FieldId,
    type Metric,
    type SortField,
} from '@lightdash/common';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import type { LiveRowFilter } from './filter';

/** A metric the local step computes from records, by its SQL function. */
export type LiveRowAggregate =
    | 'count'
    | 'count_distinct'
    | 'sum'
    | 'min'
    | 'max'
    | 'average';

/** How the local step combines one metric's values when rows regroup. */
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
     * Every fetched row stays one row: nothing groups, and each metric is
     * the fetch's own value. For a vendor's rows the local step only
     * filters, sorts and limits.
     */
    keepsRows?: boolean;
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
 * How a metric of a live explore combines across rows, from the catalog
 * column it reads (carried on its field rule), never from its type. A
 * metric with no tag is non-additive: the vendor's value can't be combined.
 */
export const getLiveMetricRegroup = (
    explore: Explore,
    metric: Metric,
): ApiSourceMetricAggregation => {
    const apiSource = getLiveExplore(explore);
    const fieldId = getItemId(metric);
    const rule = Object.hasOwn(apiSource.fields, fieldId)
        ? apiSource.fields[fieldId]
        : undefined;
    // Explores built before field rules carried it keep their tags until rebuilt
    const tags = getApiSourceCapabilities(apiSource).metrics;
    return (
        rule?.regroup ??
        (Object.hasOwn(tags, metric.name) ? tags[metric.name] : undefined) ?? {
            aggregation: 'non_additive',
        }
    );
};

/**
 * Whether summing a metric's values across rows gives the metric over all
 * of them: it is a sum or a count, or its catalog column says it adds up.
 * A count of distinct values, an average or a vendor's ratio doesn't.
 */
export const isLiveMetricAdditive = (
    explore: Explore,
    metric: Metric,
): boolean =>
    metric.type === MetricType.SUM ||
    metric.type === MetricType.COUNT ||
    getLiveMetricRegroup(explore, metric).aggregation === 'additive';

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
    const metrics = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    );
    const refuse = (metric: Metric) =>
        refuseLiveQuery(
            'live_source.refused.non_additive',
            `${metric.label} can't be combined across ${across}; use a built-in grain.`,
        );
    const isAdditive = (metric: Metric) =>
        getLiveMetricRegroup(explore, metric).aggregation === 'additive';
    return metricIds.map((fieldId): LiveRegroupMetric => {
        const metric = metrics.find((item) => getItemId(item) === fieldId);
        if (!metric) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        const aggregation = getLiveMetricRegroup(explore, metric);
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
