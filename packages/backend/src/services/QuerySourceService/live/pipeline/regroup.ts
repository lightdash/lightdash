import {
    getApiSourceCapabilities,
    getItemId,
    UnexpectedServerError,
    type Explore,
    type FieldId,
    type Metric,
    type SortField,
} from '@lightdash/common';
import { sortRows } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import type { LiveRows } from './pipeline';

/** How the composer step combines one metric's values when rows regroup. */
export type LiveRegroupMetric =
    | { fieldId: FieldId; combine: 'sum' }
    /** sum(numerator) / sum(denominator), read from the fetch's rows. */
    | {
          fieldId: FieldId;
          combine: 'ratio';
          numerator: FieldId;
          denominator: FieldId;
      };

/** Regrouping a fetch's rows by fewer or coarser dimensions. */
export type LiveRegroup = {
    /** Fields of the fetch's rows the regrouped rows are grouped by. */
    groupBy: FieldId[];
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
    across: string;
}): LiveRegroupMetric[] => {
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

const toNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

/** The sum of the values present, or null when none is. */
const sum = (values: unknown[]): number | null =>
    values
        .map(toNumber)
        .reduce<number | null>(
            (total, value) => (value === null ? total : (total ?? 0) + value),
            null,
        );

/**
 * Regroups a fetch's rows by `groupBy`: additive metrics sum and ratios
 * recompute from their summed parts. Then sorts and limits the regrouped
 * rows; parts the query didn't ask for are dropped.
 */
export const regroupLiveRows = (
    { rows, columns }: LiveRows,
    { groupBy, metrics, sorts, limit }: LiveRegroup,
): LiveRows => {
    const groups = new Map<string, Record<string, unknown>[]>();
    rows.forEach((row) => {
        const key = JSON.stringify(groupBy.map((fieldId) => row[fieldId]));
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
    });
    const regrouped = [...groups.values()].map((group) => {
        const values = (fieldId: FieldId) => group.map((row) => row[fieldId]);
        return Object.fromEntries([
            ...groupBy.map((fieldId) => [fieldId, group[0][fieldId] ?? null]),
            ...metrics.map((metric) => {
                if (metric.combine === 'sum') {
                    return [metric.fieldId, sum(values(metric.fieldId))];
                }
                const numerator = sum(values(metric.numerator));
                const denominator = sum(values(metric.denominator));
                return [
                    metric.fieldId,
                    numerator === null || !denominator
                        ? null
                        : numerator / denominator,
                ];
            }),
        ]);
    });
    const outputIds = [...groupBy, ...metrics.map(({ fieldId }) => fieldId)];
    return {
        rows: sortRows(regrouped, sorts).slice(0, limit),
        columns: Object.fromEntries(
            outputIds.flatMap((fieldId) =>
                columns[fieldId] ? [[fieldId, columns[fieldId]]] : [],
            ),
        ),
    };
};
