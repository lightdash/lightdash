import {
    DEFAULT_FILTER_CASE_SENSITIVE,
    DimensionType,
    flattenFilterGroup,
    getApiSourceLocalBins,
    getItemId,
    getItemLabelWithoutTableName,
    getItemMap,
    isAndFilterGroup,
    isDimension,
    isFilterRule,
    MetricType,
    UnexpectedServerError,
    type CustomBinDimension,
    type Explore,
    type FieldId,
    type FilterGroup,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { compileLiveMetricQuery } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { getLiveIntegration } from '../registry';
import { isLiveRowFilterOperator, type LiveRowFilter } from './filter';
import {
    toLiveFetchNode,
    type LiveFetchNode,
    type LivePipeline,
} from './pipeline';
import {
    getLiveRegroupParts,
    toLiveRegroupMetrics,
    type LiveRegroupMetric,
    type LiveRowAggregate,
} from './regroup';

const VENDOR_NODE_ID = 'vendor';
const COMPOSER_NODE_ID = 'composer';

const unique = (fieldIds: FieldId[]) => [...new Set(fieldIds)];

/** Metric types the composer step computes from records, by SQL function. */
const ROW_AGGREGATES: Partial<Record<MetricType, LiveRowAggregate>> = {
    [MetricType.COUNT]: 'count',
    [MetricType.COUNT_DISTINCT]: 'count_distinct',
    [MetricType.SUM]: 'sum',
    [MetricType.MIN]: 'min',
    [MetricType.MAX]: 'max',
    [MetricType.AVERAGE]: 'average',
};

/**
 * The query's metrics the composer step computes from records: on a
 * Records source, a metric typed as a SQL function over a column. Null when
 * there are none, so the vendor answers the query as before. Each reads the
 * dimension over the same column, which the fetch selects.
 */
const getLiveRowMetrics = (
    explore: Explore,
    metricQuery: MetricQuery,
): LiveRegroupMetric[] | null => {
    const apiSource = getLiveExplore(explore);
    const { kind } = getLiveIntegration(apiSource.integration).model.catalog;
    const table = explore.tables[explore.baseTable];
    if (kind !== 'records' || !table) return null;
    const metrics = metricQuery.metrics.map((fieldId) => {
        const metric = Object.values(table.metrics).find(
            (item) => getItemId(item) === fieldId,
        );
        if (!metric) {
            throw new UnexpectedServerError(
                `Live explore "${explore.name}" has no metric "${fieldId}"`,
            );
        }
        return metric;
    });
    const aggregates = metrics.map((metric) => ({
        metric,
        aggregate: ROW_AGGREGATES[metric.type],
    }));
    const computed = aggregates.find(({ aggregate }) => aggregate);
    if (!computed) return null;
    const vendorValue = aggregates.find(({ aggregate }) => !aggregate);
    if (vendorValue) {
        throw refuseLiveQuery(
            'live_source.refused.field_combination',
            `${vendorValue.metric.label} can't be queried with ${computed.metric.label}. Query them separately.`,
        );
    }
    const apiNameOf = (fieldId: FieldId) => apiSource.fields[fieldId]?.apiName;
    return aggregates.flatMap(({ metric, aggregate }): LiveRegroupMetric[] => {
        if (!aggregate) return [];
        const fieldId = getItemId(metric);
        const dimension = Object.values(table.dimensions).find(
            (item) =>
                !item.timeInterval &&
                apiNameOf(getItemId(item)) === apiNameOf(fieldId),
        );
        // Stored fields from older versions can read a column no dimension
        // reads any more, such as a count the vendor once computed
        if (!dimension) {
            throw refuseLiveQuery(
                'live_source.refused.unknown_field',
                `${metric.label} isn't available from this live source any more. Remove it from the chart.`,
            );
        }
        return [
            {
                fieldId,
                combine: 'aggregate',
                aggregate,
                reads: getItemId(dimension),
                type:
                    aggregate === 'min' || aggregate === 'max'
                        ? dimension.type
                        : DimensionType.NUMBER,
            },
        ];
    });
};

const toLiveRowFilter = (
    explore: Explore,
    rule: FilterRule,
): LiveRowFilter | null =>
    isLiveRowFilterOperator(rule.operator)
        ? {
              fieldId: rule.target.fieldId,
              operator: rule.operator,
              values: rule.values ?? [],
              caseSensitive:
                  explore.caseSensitive ?? DEFAULT_FILTER_CASE_SENSITIVE,
          }
        : null;

/**
 * Splits the dimension filters of a Records query: a top-level rule the
 * vendor can't apply to its field, and the composer step can, filters the
 * fetched records instead. Everything else goes to the vendor, which
 * applies it or refuses as before. Date fields and fields shown by label
 * stay with the vendor, which reads them its own way.
 */
const splitDimensionFilters = (
    explore: Explore,
    group: FilterGroup | undefined,
): { vendor: FilterGroup | undefined; where: LiveRowFilter[] } => {
    if (!group || !isAndFilterGroup(group)) {
        return { vendor: group, where: [] };
    }
    const apiSource = getLiveExplore(explore);
    const itemsMap = getItemMap(explore);
    const where: LiveRowFilter[] = [];
    const kept = group.and.filter((item) => {
        if (!isFilterRule(item) || item.disabled) return true;
        const field = itemsMap[item.target.fieldId];
        const rule = apiSource.fields[item.target.fieldId];
        if (
            !field ||
            !rule ||
            !isDimension(field) ||
            field.type === DimensionType.DATE ||
            field.type === DimensionType.TIMESTAMP ||
            rule.valueLabels ||
            rule.filterOperators.includes(item.operator)
        ) {
            return true;
        }
        const filter = toLiveRowFilter(explore, item);
        if (!filter) return true;
        where.push(filter);
        return false;
    });
    return { vendor: { ...group, and: kept }, where };
};

/**
 * Metric filters of a Records query, which the composer step applies to
 * the metrics it computes: rules ANDed at the top level, with operators it
 * applies. Anything else refuses.
 */
const toHavingFilters = (
    explore: Explore,
    group: FilterGroup | undefined,
): LiveRowFilter[] => {
    if (!group || flattenFilterGroup(group).length === 0) return [];
    const refuse = () =>
        refuseLiveQuery(
            'live_source.refused.metric_filter',
            'Metric filters on this live source can only be combined with "and", using comparisons such as "is", "greater than" or "is null". Change or remove the metric filters.',
        );
    if (!isAndFilterGroup(group)) throw refuse();
    return group.and.flatMap((item) => {
        if (!isFilterRule(item)) throw refuse();
        if (item.disabled) return [];
        const filter = toLiveRowFilter(explore, item);
        if (!filter) throw refuse();
        return [filter];
    });
};

/**
 * A Records query with metrics: the vendor sends records, every one the
 * query needs, with the dimensions it groups by and the columns its metrics
 * read; the composer step filters what the vendor couldn't, bins them,
 * computes each metric by its SQL function, filters the metrics, then
 * sorts and limits.
 */
const planRowMetrics = ({
    explore,
    metricQuery,
    metrics,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    metrics: LiveRegroupMetric[];
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    const having = toHavingFilters(explore, metricQuery.filters.metrics);
    const { vendor, where } = splitDimensionFilters(
        explore,
        metricQuery.filters.dimensions,
    );
    const bins = getApiSourceLocalBins(apiSource, metricQuery);
    const binIds = new Set(bins.map(({ id }) => id));
    const fetchQuery: MetricQuery = {
        ...metricQuery,
        dimensions: unique([
            ...metricQuery.dimensions.filter((fieldId) => !binIds.has(fieldId)),
            ...bins.map(({ dimensionId }) => dimensionId),
            ...getLiveRegroupParts(metrics),
            ...where.map(({ fieldId }) => fieldId),
        ]),
        filters: { dimensions: vendor },
        metrics: [],
        customDimensions: [],
        // Sorted and limited after the metrics are computed, over every record
        sorts: [],
        limit: getLiveIntegration(apiSource.integration).query.limits.maxRows,
    };
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore,
                    metricQuery: fetchQuery,
                    timezone,
                    now,
                }),
                needsEveryRow: true,
            }),
        ],
        compose: {
            kind: 'regroup',
            nodeId: COMPOSER_NODE_ID,
            reads: VENDOR_NODE_ID,
            groupBy: metricQuery.dimensions,
            bins,
            metrics,
            ...(where.length > 0 ? { where } : {}),
            ...(having.length > 0 ? { having } : {}),
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
        },
    };
};

/**
 * Bins a Reports source can't group by: the vendor reports at the binned
 * dimension's grain, with every row, and the composer step bins and
 * regroups them. Metrics that can't be combined across the binned
 * dimension refuse; the vendor is never asked again at another grain.
 */
const planLocalBins = ({
    explore,
    metricQuery,
    bins,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    bins: CustomBinDimension[];
    timezone: string;
    now: Date;
}): LivePipeline => {
    const apiSource = getLiveExplore(explore);
    // The vendor would filter totals at its grain, not the regrouped one
    if (
        metricQuery.filters.metrics &&
        flattenFilterGroup(metricQuery.filters.metrics).length > 0
    ) {
        throw refuseLiveQuery(
            'live_source.refused.metric_filter',
            "Metric filters can't be combined with custom dimensions on live sources yet. Remove the metric filters or the custom dimension.",
        );
    }
    const binIds = new Set(bins.map(({ id }) => id));
    const binnedIds = unique(bins.map(({ dimensionId }) => dimensionId));
    // Binned away: a dimension the query reads only through its bins
    const regroupedAway = binnedIds.filter(
        (fieldId) => !metricQuery.dimensions.includes(fieldId),
    );
    const itemsMap = getItemMap(explore);
    const metrics = toLiveRegroupMetrics({
        explore,
        metricIds: metricQuery.metrics,
        across:
            regroupedAway.length > 0
                ? regroupedAway
                      .map((fieldId) =>
                          itemsMap[fieldId]
                              ? getItemLabelWithoutTableName(itemsMap[fieldId])
                              : fieldId,
                      )
                      .join(' and ')
                : null,
    });
    const fetchQuery: MetricQuery = {
        ...metricQuery,
        dimensions: unique([
            ...metricQuery.dimensions.filter((fieldId) => !binIds.has(fieldId)),
            ...binnedIds,
        ]),
        metrics: unique([
            ...metricQuery.metrics,
            ...getLiveRegroupParts(metrics),
        ]),
        customDimensions: [],
        // Sorted and limited after regrouping, over every row
        sorts: [],
        limit: getLiveIntegration(apiSource.integration).query.limits.maxRows,
    };
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: apiSource.connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore,
                    metricQuery: fetchQuery,
                    timezone,
                    now,
                }),
                needsEveryRow: true,
            }),
        ],
        compose: {
            kind: 'regroup',
            nodeId: COMPOSER_NODE_ID,
            reads: VENDOR_NODE_ID,
            groupBy: metricQuery.dimensions,
            bins,
            metrics,
            sorts: metricQuery.sorts,
            limit: metricQuery.limit,
        },
    };
};

/**
 * Splits a query on a live source explore into vendor fetches and a composer
 * step. On a Records source, metrics typed as SQL functions are computed in
 * the composer step from the records one fetch reads. Otherwise the vendor
 * answers what it can group by itself in one fetch, passed through; bins it
 * can't group by are regrouped in the composer step. Refusals come first,
 * from the shared check (`getApiSourceQueryIssues`).
 */
export const planLiveQuery = ({
    explore,
    metricQuery,
    timezone,
    now,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    timezone: string;
    now: Date;
}): LivePipeline => {
    const rowMetrics = getLiveRowMetrics(explore, metricQuery);
    if (rowMetrics) {
        return planRowMetrics({
            explore,
            metricQuery,
            metrics: rowMetrics,
            timezone,
            now,
        });
    }
    const bins = getApiSourceLocalBins(getLiveExplore(explore), metricQuery);
    if (bins.length > 0) {
        return planLocalBins({ explore, metricQuery, bins, timezone, now });
    }
    return {
        fetches: [
            toLiveFetchNode({
                nodeId: VENDOR_NODE_ID,
                title: explore.label,
                connectionUuid: getLiveExplore(explore).connectionUuid,
                compiled: compileLiveMetricQuery({
                    explore,
                    metricQuery,
                    timezone,
                    now,
                }),
                // The pass-through step returns the fetch as the vendor sent it
                needsEveryRow: false,
            }),
        ],
        compose: {
            kind: 'pass_through',
            nodeId: COMPOSER_NODE_ID,
            reads: VENDOR_NODE_ID,
        },
    };
};

/** The one fetch of a plan the async query path runs as a single api call. */
export const getSingleLiveFetch = ({
    fetches,
}: LivePipeline): LiveFetchNode => {
    if (fetches.length !== 1) {
        throw new UnexpectedServerError(
            `Live queries run one vendor fetch, this plan has ${fetches.length}`,
        );
    }
    return fetches[0];
};
