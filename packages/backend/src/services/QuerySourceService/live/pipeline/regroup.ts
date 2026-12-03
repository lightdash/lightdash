import {
    assertUnreachable,
    DimensionType,
    getApiSourceCapabilities,
    getItemId,
    UnexpectedServerError,
    type CustomBinDimension,
    type Explore,
    type FieldId,
    type Metric,
    type SortField,
} from '@lightdash/common';
import { sortRows } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { toLiveBin, toNumber } from './bins';
import type { LiveRows } from './pipeline';

/** How the composer step combines one metric's values when rows regroup. */
export type LiveRegroupMetric =
    | { fieldId: FieldId; combine: 'sum' }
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
    sorts: SortField[];
    limit: number;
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
 * How each metric regroups, from its additivity tag: additive metrics sum,
 * ratios recompute from their parts, anything else refuses, because the
 * vendor's value can't be combined. `across` names what the rows regroup
 * across, as the user calls it.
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
    const { metrics: aggregations } = getApiSourceCapabilities(
        getLiveExplore(explore),
    );
    const metrics = Object.values(
        explore.tables[explore.baseTable]?.metrics ?? {},
    );
    const refuse = (metric: Metric) =>
        refuseLiveQuery(
            'live_source.refused.non_additive',
            `${metric.label} can't be combined across ${across}; use a built-in grain.`,
        );
    const isAdditive = (metric: Metric) =>
        aggregations[metric.name]?.aggregation === 'additive';
    return metricIds.map((fieldId): LiveRegroupMetric => {
        const metric = metrics.find((item) => getItemId(item) === fieldId);
        if (!metric) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        const aggregation = aggregations[metric.name] ?? {
            aggregation: 'non_additive',
        };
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
    metrics.flatMap((metric) =>
        metric.combine === 'ratio'
            ? [metric.numerator, metric.denominator]
            : [],
    );

/** The sum of the values present, or null when none is. */
const sum = (values: unknown[]): number | null =>
    values
        .map(toNumber)
        .reduce<number | null>(
            (total, value) => (value === null ? total : (total ?? 0) + value),
            null,
        );

const toOrderId = (fieldId: FieldId) => `${fieldId}__order`;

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
        default:
            return assertUnreachable(metric, 'Unknown regroup combine');
    }
};

/**
 * Regroups a fetch's rows by `groupBy`, after binning: additive metrics sum
 * and ratios recompute from their summed parts. Then sorts (a bin by its
 * place among the bins) and limits the regrouped rows; fields the query
 * didn't ask for are dropped.
 */
export const regroupLiveRows = (
    { rows, columns }: LiveRows,
    { groupBy, bins, metrics, sorts, limit }: LiveRegroup,
): LiveRows => {
    const binned = rows.map((row) => ({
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
    const binIds = new Set(bins.map(({ id }) => id));
    const regrouped = [...groups.values()].map((group) =>
        Object.fromEntries([
            ...groupBy.map((fieldId) => [fieldId, group[0][fieldId] ?? null]),
            ...[...binIds].map((id) => [
                toOrderId(id),
                group[0][toOrderId(id)],
            ]),
            ...metrics.map((metric) => [
                metric.fieldId,
                combine(metric, group),
            ]),
        ]),
    );
    const outputIds = [...groupBy, ...metrics.map(({ fieldId }) => fieldId)];
    const sorted = sortRows(
        regrouped,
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
            outputIds.flatMap((fieldId) => {
                if (binIds.has(fieldId)) {
                    return [
                        [
                            fieldId,
                            { reference: fieldId, type: DimensionType.STRING },
                        ],
                    ];
                }
                return columns[fieldId] ? [[fieldId, columns[fieldId]]] : [];
            }),
        ),
    };
};
