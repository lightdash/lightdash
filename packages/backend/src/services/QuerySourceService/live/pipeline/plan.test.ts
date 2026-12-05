import {
    ApiConnectorType,
    BinType,
    CustomDimensionType,
    FilterOperator,
    getItemMap,
    GroupValueMatchType,
    ParameterError,
    QuerySourceType,
    UnexpectedServerError,
    type CustomBinDimension,
    type MetricQuery,
} from '@lightdash/common';
import { buildLiveExplores, compileLiveMetricQuery } from '../explores/build';
import { googleAdsIntegration } from '../integrations/googleAds';
import { GOOGLE_ADS_MAX_QUERY_ROWS } from '../integrations/googleAds/run';
import { connectLiveSource } from '../liveSource.mock';
import { runLiveLocalStepOnFetches } from './pipeline';
import { getSingleLiveFetch, planLiveQuery } from './plan';

const CONNECTION_UUID = '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11';
const NOW = new Date('2026-11-23T12:00:00Z');

const GOOGLE_ADS_SOURCE = {
    connector: ApiConnectorType.GOOGLE_ADS,
    customerId: '1234567890',
    loginCustomerId: null,
} as const;

const [ADS] = buildLiveExplores({
    connectionUuid: CONNECTION_UUID,
    sourceName: 'google_ads',
    name: 'Google Ads',
    apiSource: GOOGLE_ADS_SOURCE,
});

// Clicks per campaign, as Google Ads' search returns them
const CAMPAIGN_CLICKS = {
    status: 200,
    headers: {},
    body: {
        results: [
            { campaign: { name: 'Brand' }, metrics: { clicks: '40' } },
            { campaign: { name: 'Search' }, metrics: { clicks: '12' } },
            { campaign: { name: 'Display' }, metrics: { clicks: '7' } },
        ],
    },
};

const metricQuery: MetricQuery = {
    exploreName: ADS.name,
    dimensions: [`${ADS.name}_device`],
    metrics: [`${ADS.name}_clicks`],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
};

describe('planLiveQuery', () => {
    it('plans one vendor fetch of the compiled request and a pass-through local step', () => {
        const pipeline = planLiveQuery({
            explore: ADS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        const compiled = compileLiveMetricQuery({
            explore: ADS,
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
                        title: ADS.label,
                        connectionUuid: CONNECTION_UUID,
                        payload: {
                            kind: 'query',
                            query: compiled.query,
                            dialect: 'google_ads',
                        },
                        limit: compiled.requestLimit,
                    },
                    compiled,
                    needsEveryRow: false,
                },
            ],
            local: {
                kind: 'pass_through',
                nodeId: 'local',
                reads: 'vendor',
            },
        });
        expect(getSingleLiveFetch(pipeline)).toBe(pipeline.fetches[0]);
    });

    it('runs only plans of one fetch', () => {
        const pipeline = planLiveQuery({
            explore: ADS,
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
    const field = (name: string) => `${ADS.name}_${name}`;
    const region: CustomBinDimension = {
        id: 'region',
        name: 'Region',
        table: ADS.baseTable,
        type: CustomDimensionType.BIN,
        dimensionId: field('campaign_name'),
        binType: BinType.CUSTOM_GROUP,
        customGroups: [
            {
                name: 'Core',
                values: [
                    { matchType: GroupValueMatchType.EXACT, value: 'Brand' },
                    { matchType: GroupValueMatchType.EXACT, value: 'Search' },
                ],
            },
        ],
    };
    const binned = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
        ...metricQuery,
        dimensions: ['region'],
        metrics: [field('clicks'), field('cost')],
        sorts: [{ fieldId: 'region', descending: false }],
        customDimensions: [region],
        ...overrides,
    });
    const plan = (query: MetricQuery) =>
        planLiveQuery({
            explore: ADS,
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
                explore: ADS,
                metricQuery: {
                    ...binned(),
                    dimensions: [field('campaign_name')],
                    customDimensions: [],
                    sorts: [],
                    limit: GOOGLE_ADS_MAX_QUERY_ROWS,
                },
                timezone: 'UTC',
                now: NOW,
            }),
        );
        expect(pipeline.local).toEqual({
            kind: 'regroup',
            nodeId: 'local',
            reads: 'vendor',
            groupBy: ['region'],
            bins: [region],
            metrics: [
                { fieldId: field('clicks'), combine: 'sum' },
                { fieldId: field('cost'), combine: 'sum' },
            ],
            sorts: [{ fieldId: 'region', descending: false }],
            limit: 100,
        });
    });

    it("passes the query through when its bin isn't selected", () => {
        const pipeline = plan(
            binned({
                dimensions: [field('campaign_name')],
                metrics: [field('average_cpm')],
                sorts: [],
            }),
        );
        expect(pipeline.local.kind).toBe('pass_through');
    });

    it("refuses a metric that can't be combined across the binned dimension", () => {
        expect(() => plan(binned({ metrics: [field('average_cpm')] }))).toThrow(
            "Average CPM can't be combined across Campaign name; use a built-in grain.",
        );
    });

    it("keeps the vendor's values when the binned dimension is selected too", () => {
        const pipeline = plan(
            binned({
                dimensions: [field('campaign_name'), 'region'],
                metrics: [field('average_cpm')],
            }),
        );
        expect(pipeline.local).toMatchObject({
            metrics: [{ fieldId: field('average_cpm'), combine: 'only' }],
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
                                    target: { fieldId: field('clicks') },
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
            googleAdsIntegration,
            GOOGLE_ADS_SOURCE,
            vi.fn().mockResolvedValue(CAMPAIGN_CLICKS),
        );
        const fields = getItemMap(ADS);
        const run = async (query: MetricQuery) => {
            const pipeline = plan(query);
            const fetch = getSingleLiveFetch(pipeline);
            return runLiveLocalStepOnFetches({
                pipeline,
                resultsByNodeId: {
                    vendor: await source.run({
                        query: fetch.query.payload.query,
                        limit: fetch.query.limit!,
                    }),
                },
                fields,
                label: 'Google Ads',
                maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
            });
        };
        const byCampaign = await run({
            ...metricQuery,
            dimensions: [field('campaign_name')],
            metrics: [field('clicks')],
            limit: GOOGLE_ADS_MAX_QUERY_ROWS,
        });
        const isCore = (campaign: unknown) =>
            campaign === 'Brand' || campaign === 'Search';
        const total = (rows: Record<string, unknown>[]) =>
            rows.reduce((sum, row) => sum + Number(row[field('clicks')]), 0);
        const result = await run(binned({ metrics: [field('clicks')] }));
        expect(result.rows).toEqual([
            {
                region: 'Core',
                [field('clicks')]: total(
                    byCampaign.rows.filter((row) =>
                        isCore(row[field('campaign_name')]),
                    ),
                ),
            },
            {
                region: 'Other',
                [field('clicks')]: total(
                    byCampaign.rows.filter(
                        (row) => !isCore(row[field('campaign_name')]),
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
