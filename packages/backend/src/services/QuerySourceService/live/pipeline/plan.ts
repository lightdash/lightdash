import {
    UnexpectedServerError,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { compileLiveMetricQuery } from '../explores/build';
import { getLiveExplore } from '../explores/definition';
import {
    toLiveFetchNode,
    type LiveFetchNode,
    type LivePipeline,
} from './pipeline';

const VENDOR_NODE_ID = 'vendor';
const COMPOSER_NODE_ID = 'composer';

/**
 * Splits a query on a live source explore into vendor fetches and a composer
 * step. The vendor answers the whole query for now, so the plan is one fetch
 * and a pass-through composer step. Refusals come first, from the shared
 * check (`getApiSourceQueryIssues`).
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
}): LivePipeline => ({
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
});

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
