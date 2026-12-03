import {
    flattenFilterGroup,
    getApiSourceLocalBins,
    getItemLabelWithoutTableName,
    getItemMap,
    UnexpectedServerError,
    type CustomBinDimension,
    type Explore,
    type FieldId,
    type MetricQuery,
} from '@lightdash/common';
import { compileLiveMetricQuery } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import { refuseLiveQuery } from '../query/refuse';
import { getLiveIntegration } from '../registry';
import {
    toLiveFetchNode,
    type LiveFetchNode,
    type LivePipeline,
} from './pipeline';
import { getLiveRegroupParts, toLiveRegroupMetrics } from './regroup';

const VENDOR_NODE_ID = 'vendor';
const COMPOSER_NODE_ID = 'composer';

const unique = (fieldIds: FieldId[]) => [...new Set(fieldIds)];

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
 * step. The vendor answers what it can group by itself in one fetch, passed
 * through; bins it can't group by are regrouped in the composer step.
 * Refusals come first, from the shared check (`getApiSourceQueryIssues`).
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
