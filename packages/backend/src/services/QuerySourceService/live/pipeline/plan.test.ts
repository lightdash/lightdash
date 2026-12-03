import {
    BinType,
    CustomDimensionType,
    FilterOperator,
    getItemMap,
    GroupValueMatchType,
    HYDRA_DEFAULT_SOURCE,
    ParameterError,
    QuerySourceType,
    UnexpectedServerError,
    type CustomBinDimension,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores, compileLiveMetricQuery } from '../explores/build';
import { hydraIntegration } from '../integrations/hydra';
import { HYDRA_MAX_QUERY_ROWS } from '../integrations/hydra/run';
import { connectLiveSource } from '../liveSource.mock';
import { composeLiveFetches } from './pipeline';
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

describe("planLiveQuery with bins the vendor can't group by", () => {
    const field = (name: string) => `${EVENTS.name}_${name}`;
    const region: CustomBinDimension = {
        id: 'region',
        name: 'Region',
        table: EVENTS.baseTable,
        type: CustomDimensionType.BIN,
        dimensionId: field('country'),
        binType: BinType.CUSTOM_GROUP,
        customGroups: [
            {
                name: 'Americas',
                values: [
                    { matchType: GroupValueMatchType.EXACT, value: 'US' },
                    { matchType: GroupValueMatchType.EXACT, value: 'BR' },
                ],
            },
        ],
    };
    const binned = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
        ...metricQuery,
        dimensions: ['region'],
        metrics: [field('event_count'), field('revenue')],
        sorts: [{ fieldId: 'region', descending: false }],
        customDimensions: [region],
        ...overrides,
    });
    const plan = (query: MetricQuery) =>
        planLiveQuery({
            explore: EVENTS,
            metricQuery: query,
            timezone: 'UTC',
            now: NOW,
        });

    it("fetches every row at the binned dimension's grain and regroups them by bin", () => {
        const pipeline = plan(binned());
        const [fetch] = pipeline.fetches;
        expect(fetch.needsEveryRow).toBe(true);
        expect(fetch.compiled).toEqual(
            compileLiveMetricQuery({
                explore: EVENTS,
                metricQuery: {
                    ...binned(),
                    dimensions: [field('country')],
                    customDimensions: [],
                    sorts: [],
                    limit: HYDRA_MAX_QUERY_ROWS,
                },
                timezone: 'UTC',
                now: NOW,
            }),
        );
        expect(pipeline.compose).toEqual({
            kind: 'regroup',
            nodeId: 'composer',
            reads: 'vendor',
            groupBy: ['region'],
            bins: [region],
            metrics: [
                { fieldId: field('event_count'), combine: 'sum' },
                { fieldId: field('revenue'), combine: 'sum' },
            ],
            sorts: [{ fieldId: 'region', descending: false }],
            limit: 100,
        });
    });

    it("passes the query through when its bin isn't selected", () => {
        const pipeline = plan(
            binned({
                dimensions: [field('country')],
                metrics: [field('unique_users')],
                sorts: [],
            }),
        );
        expect(pipeline.compose.kind).toBe('pass_through');
    });

    it("refuses a metric that can't be combined across the binned dimension", () => {
        expect(() =>
            plan(binned({ metrics: [field('unique_users')] })),
        ).toThrow(
            "Unique users can't be combined across Country; use a built-in grain.",
        );
    });

    it("keeps the vendor's values when the binned dimension is selected too", () => {
        const pipeline = plan(
            binned({
                dimensions: [field('country'), 'region'],
                metrics: [field('unique_users')],
            }),
        );
        expect(pipeline.compose).toMatchObject({
            metrics: [{ fieldId: field('unique_users'), combine: 'only' }],
        });
    });

    it('refuses metric filters, which the vendor would apply before regrouping', () => {
        expect(() =>
            plan(
                binned({
                    filters: {
                        metrics: {
                            id: 'root',
                            and: [
                                {
                                    id: 'rule',
                                    target: { fieldId: field('event_count') },
                                    operator: FilterOperator.GREATER_THAN,
                                    values: [1],
                                },
                            ],
                        },
                    },
                }),
            ),
        ).toThrow(ParameterError);
    });

    it("totals the vendor's rows per bin", async () => {
        const source = connectLiveSource(
            hydraIntegration,
            HYDRA_DEFAULT_SOURCE,
            vi.fn(),
        );
        const fields = getItemMap(EVENTS);
        const run = async (query: MetricQuery) => {
            const pipeline = plan(query);
            const fetch = getSingleLiveFetch(pipeline);
            return composeLiveFetches({
                pipeline,
                resultsByNodeId: {
                    vendor: await source.run({
                        query: fetch.query.payload.query,
                        limit: fetch.query.limit!,
                    }),
                },
                fields,
                label: 'Hydra',
                maxRows: HYDRA_MAX_QUERY_ROWS,
            });
        };
        const byCountry = await run({
            ...metricQuery,
            dimensions: [field('country')],
            metrics: [field('event_count')],
            limit: HYDRA_MAX_QUERY_ROWS,
        });
        const isAmericas = (country: unknown) =>
            country === 'US' || country === 'BR';
        const total = (rows: Record<string, unknown>[]) =>
            rows.reduce(
                (sum, row) => sum + Number(row[field('event_count')]),
                0,
            );
        const result = await run(binned({ metrics: [field('event_count')] }));
        expect(result.rows).toEqual([
            {
                region: 'Americas',
                [field('event_count')]: total(
                    byCountry.rows.filter((row) =>
                        isAmericas(row[field('country')]),
                    ),
                ),
            },
            {
                region: 'Other',
                [field('event_count')]: total(
                    byCountry.rows.filter(
                        (row) => !isAmericas(row[field('country')]),
                    ),
                ),
            },
        ]);
        expect(result.columns.region).toEqual({
            reference: 'region',
            type: 'string',
        });
    });
});
