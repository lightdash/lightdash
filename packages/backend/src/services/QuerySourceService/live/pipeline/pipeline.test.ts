import {
    ApiConnectorType,
    getItemMap,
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
import { googleAdsIntegration } from '../integrations/googleAds';
import { GOOGLE_ADS_MAX_QUERY_ROWS } from '../integrations/googleAds/run';
import { connectLiveSource } from '../liveSource.mock';
import {
    runLiveLocalStep,
    runLiveLocalStepOnFetches,
    toLiveFetchNode,
    toLiveFetchRows,
    toNarrowedRowLimitError,
    type LivePipeline,
} from './pipeline';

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

const field = (explore: Explore, name: string) => `${explore.name}_${name}`;

const metricQuery = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: ADS.name,
    dimensions: [field(ADS, 'campaign_name')],
    metrics: [field(ADS, 'clicks')],
    filters: {},
    sorts: [{ fieldId: field(ADS, 'clicks'), descending: true }],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const compile = (query: MetricQuery) =>
    compileLiveMetricQuery({
        explore: ADS,
        metricQuery: query,
        timezone: 'UTC',
        now: NOW,
    });

const handBuilt = (query: MetricQuery): LivePipeline => ({
    fetches: [
        toLiveFetchNode({
            nodeId: 'vendor',
            title: 'Ad performance',
            needsEveryRow: false,
            connectionUuid: CONNECTION_UUID,
            compiled: compile(query),
        }),
    ],
    local: { kind: 'pass_through', nodeId: 'local', reads: 'vendor' },
});

const source = connectLiveSource(
    googleAdsIntegration,
    GOOGLE_ADS_SOURCE,
    vi.fn().mockResolvedValue(CAMPAIGN_CLICKS),
);
const fields = getItemMap(ADS);

describe('live pipeline', () => {
    it('fetches through an api node on the live source', () => {
        const [fetch] = handBuilt(metricQuery()).fetches;
        expect(fetch.query).toEqual({
            sourceType: QuerySourceType.API,
            nodeId: 'vendor',
            title: 'Ad performance',
            connectionUuid: CONNECTION_UUID,
            payload: { kind: 'query', query: fetch.compiled.query },
            limit: fetch.compiled.requestLimit,
        });
    });

    it('returns the vendor rows unchanged through a pass-through local step', async () => {
        const pipeline = handBuilt(metricQuery());
        const [fetch] = pipeline.fetches;
        const result = await source.run({
            query: fetch.query.payload.query,
            limit: fetch.query.limit!,
        });

        const ran = await runLiveLocalStep(pipeline, {
            vendor: toLiveFetchRows({
                fetch,
                result,
                fields,
                label: 'Google Ads',
                maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
            }),
        });

        expect(ran.rows.length).toBeGreaterThan(0);
        expect(ran).toEqual(
            toLiveResult({
                compiled: fetch.compiled,
                rows: result.rows,
                fields,
            }),
        );
    });

    it('refuses a fetch cut short before the local step reads it', () => {
        const [vendor] = handBuilt(metricQuery()).fetches;
        // Rows the local step sorts or combines need every row the API has
        const fetch = { ...vendor, needsEveryRow: true };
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
                label: 'Google Ads',
                maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
            }),
        ).toThrow(/more than/);
    });

    it('names the fields to narrow by once, however often a refusal is narrowed', () => {
        const [vendor] = handBuilt(metricQuery()).fetches;
        const fetch = {
            ...vendor,
            needsEveryRow: true,
            narrowBy: ['Date', 'Campaign'],
        };
        const refuse = () => {
            try {
                toLiveFetchRows({
                    fetch,
                    result: {
                        columns: [],
                        rows: [],
                        hasMoreRows: true,
                        bytesRead: null,
                    },
                    fields,
                    label: 'Google Ads',
                    maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
                });
            } catch (error) {
                return error;
            }
            throw new Error('Expected a refusal');
        };
        // The query runner narrows whatever the fetch's rows threw again
        const refusal = toNarrowedRowLimitError(fetch, refuse());

        expect(refusal).toBeInstanceOf(Error);
        const { message } = refusal as Error;
        expect(
            message.match(/Filter by Date or Campaign to narrow it\./g),
        ).toHaveLength(1);
        expect(message).toMatch(/to narrow it\.$/);
    });

    it('refuses a local step over a node it does not fetch', () => {
        const pipeline = handBuilt(metricQuery());
        expect(() => runLiveLocalStep(pipeline, {})).toThrow(
            UnexpectedServerError,
        );
    });

    describe('complete or refuse', () => {
        const cutShort = {
            columns: [],
            rows: [{ 'campaign.name': 'Brand', 'metrics.clicks': 1 }],
            hasMoreRows: true,
            bytesRead: null,
        };
        const complete = { ...cutShort, hasMoreRows: false };
        // The local step reads "campaigns"; "performance" is cut off
        const twoFetches = (
            performanceNeedsEveryRow: boolean,
        ): LivePipeline => ({
            fetches: [
                toLiveFetchNode({
                    nodeId: 'campaigns',
                    title: 'Campaigns',
                    needsEveryRow: true,
                    connectionUuid: CONNECTION_UUID,
                    compiled: compile(metricQuery()),
                }),
                toLiveFetchNode({
                    nodeId: 'performance',
                    title: 'Ad performance',
                    needsEveryRow: performanceNeedsEveryRow,
                    connectionUuid: CONNECTION_UUID,
                    compiled: compile(metricQuery()),
                }),
            ],
            local: {
                kind: 'pass_through',
                nodeId: 'local',
                reads: 'campaigns',
            },
        });
        const run = (pipeline: LivePipeline) =>
            runLiveLocalStepOnFetches({
                pipeline,
                resultsByNodeId: { campaigns: complete, performance: cutShort },
                fields,
                label: 'Google Ads',
                maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
            });

        it('refuses a truncated fetch the local step combines before it runs, naming the fetch', () => {
            expect(() => run(twoFetches(true))).toThrow(
                `This Google Ads query has more than ${GOOGLE_ADS_MAX_QUERY_ROWS.toLocaleString(
                    'en-US',
                )} rows, the most one query can read, so its result would be incomplete. Narrow the date range, add a filter or remove a dimension. "Ad performance" was cut off.`,
            );
        });

        it('returns rows unchanged when every fetch is complete', async () => {
            const pipeline = twoFetches(true);
            const result = await runLiveLocalStepOnFetches({
                pipeline,
                resultsByNodeId: { campaigns: complete, performance: complete },
                fields,
                label: 'Google Ads',
                maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
            });
            expect(result).toEqual(
                toLiveResult({
                    compiled: pipeline.fetches[0].compiled,
                    rows: complete.rows,
                    fields,
                }),
            );
        });

        it('keeps the first rows of a pass-through fetch the API cut short, as today', async () => {
            const pipeline = handBuilt(metricQuery());
            expect(
                (
                    await runLiveLocalStepOnFetches({
                        pipeline,
                        resultsByNodeId: { vendor: cutShort },
                        fields,
                        label: 'Google Ads',
                        maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
                    })
                ).rows,
            ).toHaveLength(1);
        });

        it('refuses a fetch with no result', () => {
            expect(() =>
                runLiveLocalStepOnFetches({
                    pipeline: handBuilt(metricQuery()),
                    resultsByNodeId: {},
                    fields,
                    label: 'Google Ads',
                    maxRows: GOOGLE_ADS_MAX_QUERY_ROWS,
                }),
            ).toThrow(UnexpectedServerError);
        });
    });
});
