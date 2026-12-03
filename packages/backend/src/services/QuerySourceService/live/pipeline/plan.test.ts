import {
    HYDRA_DEFAULT_SOURCE,
    QuerySourceType,
    UnexpectedServerError,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores, compileLiveMetricQuery } from '../explores/build';
import { getSingleLiveFetch, planLiveQuery } from './plan';

const CONNECTION_UUID = '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11';
const NOW = new Date('2026-11-23T12:00:00Z');

const [EVENTS] = buildLiveExplores({
    connectionUuid: CONNECTION_UUID,
    sourceName: 'hydra',
    name: 'Hydra',
    apiSource: HYDRA_DEFAULT_SOURCE,
});

const metricQuery: MetricQuery = {
    exploreName: EVENTS.name,
    dimensions: [`${EVENTS.name}_event_type`],
    metrics: [`${EVENTS.name}_event_count`],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
};

describe('planLiveQuery', () => {
    it('plans one vendor fetch of the compiled request and a pass-through composer step', () => {
        const pipeline = planLiveQuery({
            explore: EVENTS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        const compiled = compileLiveMetricQuery({
            explore: EVENTS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        expect(pipeline).toEqual({
            fetches: [
                {
                    query: {
                        sourceType: QuerySourceType.API,
                        nodeId: 'vendor',
                        title: EVENTS.label,
                        connectionUuid: CONNECTION_UUID,
                        payload: { kind: 'query', query: compiled.query },
                        limit: compiled.requestLimit,
                    },
                    compiled,
                    needsEveryRow: false,
                },
            ],
            compose: {
                kind: 'pass_through',
                nodeId: 'composer',
                reads: 'vendor',
            },
        });
        expect(getSingleLiveFetch(pipeline)).toBe(pipeline.fetches[0]);
    });

    it('runs only plans of one fetch', () => {
        const pipeline = planLiveQuery({
            explore: EVENTS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        expect(() =>
            getSingleLiveFetch({
                ...pipeline,
                fetches: [...pipeline.fetches, ...pipeline.fetches],
            }),
        ).toThrow(UnexpectedServerError);
    });
});
