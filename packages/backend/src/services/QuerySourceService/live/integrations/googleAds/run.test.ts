import {
    ApiConnectorType,
    DimensionType,
    ParameterError,
    TooManyRequestsError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { googleAdsIntegration } from '.';
import Logger from '../../../../../logging/logger';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import { getGoogleAdsSearchPath, GOOGLE_ADS_ACCESS_LEVEL_HINT } from './api';
import { GOOGLE_ADS_MAX_QUERY_ROWS, parseGoogleAdsRequest } from './run';

const jsonResponse = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

type LiveSource = ReturnType<typeof connectLiveSource>;

const connect = (response: LiveHttpResponse) => {
    const send = vi.fn().mockResolvedValue(response);
    return {
        send,
        source: connectLiveSource(
            googleAdsIntegration,
            {
                connector: ApiConnectorType.GOOGLE_ADS,
                customerId: '1234567890',
                loginCustomerId: null,
            },
            send,
        ),
    };
};

const run = (source: LiveSource, query: string, limit = 2) =>
    source.run({ query, limit });

const CAMPAIGN_QUERY =
    "SELECT segments.date, campaign.name, ad_group.id, metrics.cost_micros, metrics.clicks, metrics.ctr FROM ad_group WHERE segments.date BETWEEN '2026-10-01' AND '2026-10-28' LIMIT 2";

// The shape of GoogleAdsService.Search over REST: nested camelCase resources,
// 64-bit values as strings.
const adGroupPage = {
    results: [
        {
            segments: { date: '2026-10-01' },
            campaign: {
                resourceName: 'customers/1234567890/campaigns/11',
                name: 'Brand',
            },
            adGroup: {
                resourceName: 'customers/1234567890/adGroups/22',
                id: '22',
            },
            metrics: { costMicros: '12500000', clicks: '40', ctr: 0.08 },
        },
        {
            segments: { date: '2026-10-02' },
            campaign: { name: 'Brand' },
            adGroup: { id: '22' },
            metrics: { costMicros: '500000', clicks: '3', ctr: 0.01 },
        },
        {
            segments: { date: '2026-10-03' },
            campaign: { name: 'Brand' },
            adGroup: { id: '22' },
            metrics: { costMicros: '0', clicks: '0', ctr: 0 },
        },
    ],
    fieldMask: 'segments.date,campaign.name,adGroup.id',
    requestId: 'abc',
};

describe('googleAdsIntegration run', () => {
    it('searches the account, asking for one row more than the limit', async () => {
        const { source, send } = connect(jsonResponse(adGroupPage));

        const result = await run(source, CAMPAIGN_QUERY);

        expect(send).toHaveBeenCalledWith({
            method: 'POST',
            path: getGoogleAdsSearchPath('1234567890'),
            body: {
                query: CAMPAIGN_QUERY.replace('LIMIT 2', 'LIMIT 3'),
            },
        });
        expect(result.hasMoreRows).toBe(true);
        expect(result.rows).toHaveLength(2);
    });

    it('reads nested camelCase rows into GAQL columns and converts micros', async () => {
        const { source } = connect(jsonResponse(adGroupPage));

        const result = await run(source, CAMPAIGN_QUERY);

        expect(result.rows[0]).toEqual({
            'segments.date': '2026-10-01',
            'campaign.name': 'Brand',
            'ad_group.id': '22',
            'metrics.cost_micros': 12.5,
            'metrics.clicks': 40,
            'metrics.ctr': 0.08,
        });
        expect(result.columns).toEqual([
            { name: 'segments.date', type: DimensionType.DATE },
            { name: 'campaign.name', type: DimensionType.STRING },
            { name: 'ad_group.id', type: DimensionType.STRING },
            { name: 'metrics.cost_micros', type: DimensionType.NUMBER },
            { name: 'metrics.clicks', type: DimensionType.NUMBER },
            { name: 'metrics.ctr', type: DimensionType.NUMBER },
        ]);
    });

    it('converts every money metric but not conversion value', async () => {
        const { source } = connect(
            jsonResponse({
                results: [
                    {
                        metrics: {
                            averageCpc: 1500000.5,
                            averageCpm: 2000000,
                            costPerConversion: 3000000,
                            conversionsValue: 45.5,
                        },
                    },
                ],
            }),
        );

        const { rows } = await run(
            source,
            'SELECT metrics.average_cpc, metrics.average_cpm, metrics.cost_per_conversion, metrics.conversions_value FROM customer',
        );

        expect(rows[0]).toEqual({
            'metrics.average_cpc': 1.5000005,
            'metrics.average_cpm': 2,
            'metrics.cost_per_conversion': 3,
            'metrics.conversions_value': 45.5,
        });
    });

    it('keeps a metric the API left out as missing, not zero', async () => {
        const { source } = connect(
            jsonResponse({ results: [{ metrics: {} }] }),
        );

        const { rows } = await run(
            source,
            'SELECT metrics.search_impression_share FROM customer',
        );

        expect(rows[0]).toEqual({ 'metrics.search_impression_share': null });
    });

    it('reports no rows when the API returns none', async () => {
        const { source } = connect(jsonResponse({}));

        const result = await run(source, 'SELECT metrics.clicks FROM customer');

        expect(result).toMatchObject({ rows: [], hasMoreRows: false });
    });

    it('lets a smaller LIMIT in the query win and replaces it', async () => {
        const { source, send } = connect(jsonResponse(adGroupPage));

        const result = await run(
            source,
            'SELECT metrics.clicks FROM customer LIMIT 1',
            100,
        );

        expect(send.mock.calls[0][0].body).toEqual({
            query: 'SELECT metrics.clicks FROM customer LIMIT 2',
        });
        expect(result.rows).toHaveLength(1);
        expect(result.hasMoreRows).toBe(true);
    });

    it('adds a LIMIT when the query has none', async () => {
        const { source, send } = connect(jsonResponse({}));

        await run(source, 'SELECT metrics.clicks FROM customer', 5);

        expect(send.mock.calls[0][0].body).toEqual({
            query: 'SELECT metrics.clicks FROM customer LIMIT 6',
        });
    });

    it('refuses more rows than one query can return instead of cutting them off', async () => {
        const { source, send } = connect(
            jsonResponse({
                results: Array.from(
                    { length: GOOGLE_ADS_MAX_QUERY_ROWS + 1 },
                    () => ({ metrics: { clicks: '1' } }),
                ),
            }),
        );

        await expect(
            run(source, 'SELECT metrics.clicks FROM campaign', 50_000),
        ).rejects.toThrow(/more than 9,999 rows/);
        expect(send.mock.calls[0][0].body).toEqual({
            query: 'SELECT metrics.clicks FROM campaign LIMIT 10000',
        });
    });

    it('answers a large limit when the rows fit', async () => {
        const { source } = connect(jsonResponse(adGroupPage));

        const result = await run(
            source,
            'SELECT metrics.clicks FROM campaign',
            50_000,
        );

        expect(result).toMatchObject({ hasMoreRows: false });
        expect(result.rows).toHaveLength(3);
    });

    it.each([
        ['not GAQL', 'hello'],
        ['SELECT *', 'SELECT * FROM campaign'],
        ['PARAMETERS', 'SELECT metrics.clicks FROM customer PARAMETERS a=b'],
    ])('refuses %s', async (_, query) => {
        const { source, send } = connect(jsonResponse({}));

        await expect(run(source, query)).rejects.toThrow(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('fails on a response in an unexpected shape', async () => {
        const { source } = connect(jsonResponse({ results: 'no' }));

        await expect(
            run(source, 'SELECT metrics.clicks FROM customer'),
        ).rejects.toThrow(/unexpected shape/);
    });

    describe('errors', () => {
        const failure = (message: string) => ({
            error: {
                code: 400,
                message: 'Request contains an invalid argument.',
                status: 'INVALID_ARGUMENT',
                details: [
                    {
                        '@type':
                            'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
                        errors: [
                            {
                                errorCode: {
                                    queryError: 'PROHIBITED_METRIC_IN_SELECT',
                                },
                                message,
                            },
                        ],
                    },
                ],
            },
        });

        it('explains a rejected query with the reason from the failure details', async () => {
            const { source } = connect(
                jsonResponse(failure('Cannot select metrics.x with y.'), 400),
            );

            const error = await run(
                source,
                'SELECT metrics.clicks FROM customer',
            ).catch((e) => e);

            expect(error).toBeInstanceOf(WarehouseQueryError);
            expect(error.message).toBe(
                'Google Ads rejected the request: Cannot select metrics.x with y. (QueryError.PROHIBITED_METRIC_IN_SELECT)',
            );
        });

        it('keeps the top-level message when there are no details', async () => {
            const { source } = connect(
                jsonResponse(
                    {
                        error: {
                            message: 'The caller does not have permission',
                            status: 'PERMISSION_DENIED',
                        },
                    },
                    403,
                ),
            );

            await expect(
                run(source, 'SELECT metrics.clicks FROM customer'),
            ).rejects.toThrow(WarehouseConnectionError);
        });

        it('names the access-level code and says what to apply for', async () => {
            const { source } = connect(
                jsonResponse(
                    {
                        error: {
                            message: 'The caller does not have permission',
                            status: 'PERMISSION_DENIED',
                            details: [
                                {
                                    errors: [
                                        {
                                            errorCode: {
                                                authorizationError:
                                                    'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION',
                                            },
                                            message:
                                                'The Google Cloud project is not approved for production access.',
                                        },
                                    ],
                                },
                            ],
                        },
                    },
                    403,
                ),
            );
            const warn = vi.spyOn(Logger, 'warn');

            const error = await run(
                source,
                'SELECT metrics.clicks FROM customer',
            ).catch((e) => e);

            expect(error).toBeInstanceOf(WarehouseConnectionError);
            expect(error.message).toBe(
                `Google denied access to Google Ads account 1234567890: The Google Cloud project is not approved for production access. (AuthorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION) ${GOOGLE_ADS_ACCESS_LEVEL_HINT}`,
            );
            expect(warn).toHaveBeenCalledWith('Google Ads call failed', {
                status: 403,
                error: 'WarehouseConnectionError',
                codes: [
                    'PERMISSION_DENIED',
                    'AuthorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION',
                ],
            });
            warn.mockRestore();
        });

        it('reports exhausted quota as rate limiting', async () => {
            const { source } = connect(
                jsonResponse(
                    {
                        error: {
                            message: 'Too many requests',
                            status: 'RESOURCE_EXHAUSTED',
                        },
                    },
                    429,
                    { 'retry-after': '30' },
                ),
            );

            await expect(
                run(source, 'SELECT metrics.clicks FROM customer'),
            ).rejects.toThrow(TooManyRequestsError);
        });
    });
});

describe('parseGoogleAdsRequest', () => {
    const timed = (query: string) => {
        const start = performance.now();
        let error: unknown;
        try {
            parseGoogleAdsRequest(query);
        } catch (caught) {
            error = caught;
        }
        return { error, elapsed: performance.now() - start };
    };

    it('reads the fields, the query without its LIMIT and the LIMIT', () => {
        expect(
            parseGoogleAdsRequest(
                '  SELECT campaign.name ,\n metrics.clicks\tFROM campaign WHERE x = 1  LIMIT  20 \n',
            ),
        ).toEqual({
            fields: ['campaign.name', 'metrics.clicks'],
            baseQuery:
                '  SELECT campaign.name ,\n metrics.clicks\tFROM campaign WHERE x = 1',
            queryLimit: 20,
        });
    });

    it('reads a lowercase query without a LIMIT', () => {
        expect(
            parseGoogleAdsRequest('select metrics.clicks from customer '),
        ).toEqual({
            fields: ['metrics.clicks'],
            baseQuery: 'select metrics.clicks from customer',
            queryLimit: undefined,
        });
    });

    it('keeps a LIMIT that is not at the end in the query', () => {
        expect(
            parseGoogleAdsRequest(
                'SELECT metrics.clicks FROM customer LIMIT 5 ORDER BY metrics.clicks',
            ),
        ).toMatchObject({
            baseQuery:
                'SELECT metrics.clicks FROM customer LIMIT 5 ORDER BY metrics.clicks',
            queryLimit: undefined,
        });
    });

    it.each([
        ['no fields', 'SELECT FROM campaign', /one GAQL query/],
        ['blank fields', 'SELECT    FROM campaign', /isn't a GAQL field/],
        ['FROM as a field', 'SELECT FROM FROM campaign', /"FROM" isn't/],
        ['no resource', 'SELECT metrics.clicks FROM', /one GAQL query/],
        ['no FROM', 'SELECT metrics.clicks', /one GAQL query/],
    ])('refuses %s', (_, query, message) => {
        expect(() => parseGoogleAdsRequest(query)).toThrow(message);
    });

    it.each([
        ['spaces after SELECT', `SELECT ${' '.repeat(50_000)}a`],
        ['spaces inside the fields', `SELECT a${' '.repeat(50_000)}x`],
        ['spaces after FROM', `SELECT a.b FROM ${' '.repeat(50_000)}x`],
        ['many FROMs', `SELECT ${' FROM'.repeat(20_000)}`],
        [
            'spaces after the resource',
            `SELECT a.b FROM campaign${' '.repeat(50_000)}x`,
        ],
        [
            'spaces after LIMIT',
            `SELECT a.b FROM campaign LIMIT${' '.repeat(50_000)}x`,
        ],
    ])('reads a long query with %s quickly', (_, query) => {
        const { error, elapsed } = timed(query);

        expect(error === undefined || error instanceof ParameterError).toBe(
            true,
        );
        expect(elapsed).toBeLessThan(100);
    });
});
