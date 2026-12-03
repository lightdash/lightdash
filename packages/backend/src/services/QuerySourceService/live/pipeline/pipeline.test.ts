import {
    getItemMap,
    HYDRA_DEFAULT_SOURCE,
    QuerySourceType,
    UnexpectedServerError,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import {
    buildLiveExplores,
    compileLiveMetricQuery,
    toLiveResult,
} from '../explores/build';
import { hydraIntegration } from '../integrations/hydra';
import { HYDRA_MAX_QUERY_ROWS } from '../integrations/hydra/run';
import { connectLiveSource } from '../liveSource.mock';
import {
    runLiveCompose,
    toLiveFetchNode,
    toLiveFetchRows,
    type LivePipeline,
} from './pipeline';

const CONNECTION_UUID = '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11';
const NOW = new Date('2026-11-23T12:00:00Z');

const [EVENTS] = buildLiveExplores({
    connectionUuid: CONNECTION_UUID,
    sourceName: 'hydra',
    name: 'Hydra',
    apiSource: HYDRA_DEFAULT_SOURCE,
});

const field = (explore: Explore, name: string) => `${explore.name}_${name}`;

const metricQuery = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: EVENTS.name,
    dimensions: [field(EVENTS, 'event_type')],
    metrics: [field(EVENTS, 'event_count')],
    filters: {},
    sorts: [{ fieldId: field(EVENTS, 'event_count'), descending: true }],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const handBuilt = (query: MetricQuery): LivePipeline => ({
    fetches: [
        toLiveFetchNode({
            nodeId: 'vendor',
            connectionUuid: CONNECTION_UUID,
            compiled: compileLiveMetricQuery({
                explore: EVENTS,
                metricQuery: query,
                timezone: 'UTC',
                now: NOW,
            }),
        }),
    ],
    compose: { kind: 'pass_through', nodeId: 'composer', reads: 'vendor' },
});

const source = connectLiveSource(
    hydraIntegration,
    HYDRA_DEFAULT_SOURCE,
    vi.fn(),
);
const fields = getItemMap(EVENTS);

describe('live pipeline', () => {
    it('fetches through an api node on the live source', () => {
        const [fetch] = handBuilt(metricQuery()).fetches;
        expect(fetch.query).toEqual({
            sourceType: QuerySourceType.API,
            nodeId: 'vendor',
            connectionUuid: CONNECTION_UUID,
            payload: { kind: 'query', query: fetch.compiled.query },
            limit: fetch.compiled.requestLimit,
        });
    });

    it('returns the vendor rows unchanged through a pass-through composer step', async () => {
        const pipeline = handBuilt(metricQuery());
        const [fetch] = pipeline.fetches;
        const result = await source.run({
            query: fetch.query.payload.query,
            limit: fetch.query.limit!,
        });

        const composed = runLiveCompose(pipeline, {
            vendor: toLiveFetchRows({
                fetch,
                result,
                fields,
                label: 'Hydra',
                maxRows: HYDRA_MAX_QUERY_ROWS,
            }),
        });

        expect(composed.rows.length).toBeGreaterThan(0);
        expect(composed).toEqual(
            toLiveResult({
                compiled: fetch.compiled,
                rows: result.rows,
                fields,
            }),
        );
    });

    it('refuses a fetch cut short before the composer step reads it', () => {
        const [vendor] = handBuilt(metricQuery()).fetches;
        // Rows sorted on our side need every row the API has
        const fetch = {
            ...vendor,
            compiled: {
                ...vendor.compiled,
                localSorts: [
                    { fieldId: field(EVENTS, 'event_type'), descending: false },
                ],
            },
        };
        expect(() =>
            toLiveFetchRows({
                fetch,
                result: {
                    columns: [],
                    rows: [],
                    hasMoreRows: true,
                    bytesRead: null,
                },
                fields,
                label: 'Hydra',
                maxRows: HYDRA_MAX_QUERY_ROWS,
            }),
        ).toThrow(/more than/);
    });

    it('refuses a composer step over a node it does not fetch', () => {
        const pipeline = handBuilt(metricQuery());
        expect(() => runLiveCompose(pipeline, {})).toThrow(
            UnexpectedServerError,
        );
    });
});
