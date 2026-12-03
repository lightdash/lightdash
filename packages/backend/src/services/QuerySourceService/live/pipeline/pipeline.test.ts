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
    composeLiveFetches,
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

const compile = (query: MetricQuery) =>
    compileLiveMetricQuery({
        explore: EVENTS,
        metricQuery: query,
        timezone: 'UTC',
        now: NOW,
    });

const handBuilt = (query: MetricQuery): LivePipeline => ({
    fetches: [
        toLiveFetchNode({
            nodeId: 'vendor',
            title: 'Events',
            needsEveryRow: false,
            connectionUuid: CONNECTION_UUID,
            compiled: compile(query),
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
            title: 'Events',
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

    describe('complete or refuse', () => {
        const cutShort = {
            columns: [],
            rows: [{ event_type: 'signup', event_count: 1 }],
            hasMoreRows: true,
            bytesRead: null,
        };
        const complete = { ...cutShort, hasMoreRows: false };
        // The composer step reads "users"; "events" is cut off
        const twoFetches = (eventsNeedsEveryRow: boolean): LivePipeline => ({
            fetches: [
                toLiveFetchNode({
                    nodeId: 'users',
                    title: 'Users',
                    needsEveryRow: true,
                    connectionUuid: CONNECTION_UUID,
                    compiled: compile(metricQuery()),
                }),
                toLiveFetchNode({
                    nodeId: 'events',
                    title: 'Events',
                    needsEveryRow: eventsNeedsEveryRow,
                    connectionUuid: CONNECTION_UUID,
                    compiled: compile(metricQuery()),
                }),
            ],
            compose: {
                kind: 'pass_through',
                nodeId: 'composer',
                reads: 'users',
            },
        });
        const run = (pipeline: LivePipeline) =>
            composeLiveFetches({
                pipeline,
                resultsByNodeId: { users: complete, events: cutShort },
                fields,
                label: 'Hydra',
                maxRows: HYDRA_MAX_QUERY_ROWS,
            });

        it('refuses a truncated fetch the composer step combines before it runs, naming the fetch', () => {
            expect(() => run(twoFetches(true))).toThrow(
                `This Hydra query has more than ${HYDRA_MAX_QUERY_ROWS.toLocaleString(
                    'en-US',
                )} rows, the most one query can read, so its result would be incomplete. Narrow the date range, add a filter or remove a dimension. "Events" was cut off.`,
            );
        });

        it('returns rows unchanged when every fetch is complete', () => {
            const pipeline = twoFetches(true);
            const result = composeLiveFetches({
                pipeline,
                resultsByNodeId: { users: complete, events: complete },
                fields,
                label: 'Hydra',
                maxRows: HYDRA_MAX_QUERY_ROWS,
            });
            expect(result).toEqual(
                toLiveResult({
                    compiled: pipeline.fetches[0].compiled,
                    rows: complete.rows,
                    fields,
                }),
            );
        });

        it('keeps the first rows of a pass-through fetch the API cut short, as today', () => {
            const pipeline = handBuilt(metricQuery());
            expect(
                composeLiveFetches({
                    pipeline,
                    resultsByNodeId: { vendor: cutShort },
                    fields,
                    label: 'Hydra',
                    maxRows: HYDRA_MAX_QUERY_ROWS,
                }).rows,
            ).toHaveLength(1);
        });

        it('refuses a fetch with no result', () => {
            expect(() =>
                composeLiveFetches({
                    pipeline: handBuilt(metricQuery()),
                    resultsByNodeId: {},
                    fields,
                    label: 'Hydra',
                    maxRows: HYDRA_MAX_QUERY_ROWS,
                }),
            ).toThrow(UnexpectedServerError);
        });
    });
});
