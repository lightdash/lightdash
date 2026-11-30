import {
    ApiConnectorType,
    DimensionType,
    ParameterError,
    TooManyRequestsError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { searchConsoleIntegration } from '.';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import {
    getSearchConsoleQueryPath,
    SEARCH_CONSOLE_MAX_PAGES,
    SEARCH_CONSOLE_MAX_QUERY_ROWS,
    SEARCH_CONSOLE_PAGE_ROWS,
} from './run';

const jsonResponse = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const connect = (response: LiveHttpResponse) => {
    const send = vi.fn().mockResolvedValue(response);
    return {
        send,
        source: connectLiveSource(
            searchConsoleIntegration,
            {
                connector: ApiConnectorType.SEARCH_CONSOLE,
                siteUrl: 'https://lightdash.com/',
            },
            send,
        ),
    };
};

const query = (request: Record<string, unknown>) => ({
    query: JSON.stringify(request),
    limit: 2,
});

const topQueries = {
    rows: [
        {
            keys: ['2026-10-01', 'bi tool'],
            clicks: 12,
            impressions: 300,
            ctr: 0.04,
            position: 3.2,
        },
        {
            keys: ['2026-10-01', 'dbt bi'],
            clicks: 8,
            impressions: 90,
            ctr: 0.088,
            position: 1.9,
        },
        {
            keys: ['2026-10-02', 'bi tool'],
            clicks: 5,
            impressions: 200,
            ctr: 0.025,
            position: 4.1,
        },
    ],
};

describe('searchConsoleIntegration run', () => {
    it('sends the request to the site, asking for one row more than the limit', async () => {
        const { source, send } = connect(jsonResponse(topQueries));

        const result = await source.run(
            query({
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                dimensions: ['date', 'query'],
            }),
        );

        expect(send).toHaveBeenCalledWith({
            method: 'POST',
            path: getSearchConsoleQueryPath('https://lightdash.com/'),
            body: {
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                dimensions: ['date', 'query'],
                rowLimit: 3,
                startRow: 0,
            },
        });
        expect(result.columns).toEqual([
            { name: 'date', type: DimensionType.DATE },
            { name: 'query', type: DimensionType.STRING },
            { name: 'search_type', type: DimensionType.STRING },
            { name: 'clicks', type: DimensionType.NUMBER },
            { name: 'impressions', type: DimensionType.NUMBER },
            { name: 'ctr', type: DimensionType.NUMBER },
            { name: 'position', type: DimensionType.NUMBER },
        ]);
        expect(result.rows).toEqual([
            {
                date: '2026-10-01',
                query: 'bi tool',
                search_type: 'web',
                clicks: 12,
                impressions: 300,
                ctr: 0.04,
                position: 3.2,
            },
            {
                date: '2026-10-01',
                query: 'dbt bi',
                search_type: 'web',
                clicks: 8,
                impressions: 90,
                ctr: 0.088,
                position: 1.9,
            },
        ]);
        expect(result.hasMoreRows).toBe(true);
    });

    describe('when every row is read for a sort on our side', () => {
        const fullRead = (dimensions: string[], sortedBy?: string) => ({
            query: JSON.stringify({
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                dimensions,
                ...(sortedBy ? { sortedBy } : {}),
            }),
            limit: SEARCH_CONSOLE_MAX_QUERY_ROWS,
        });
        const row = (index: number) => ({
            keys: ['2026-10-01', `/page-${index}`],
            clicks: 1,
            impressions: 1,
            ctr: 1,
            position: 1,
        });
        // Answers each page from `total` rows, as startRow and rowLimit ask
        const connectRows = (total: number) => {
            const send = vi.fn(async ({ body }: { body: unknown }) => {
                const { startRow, rowLimit } = body as {
                    startRow: number;
                    rowLimit: number;
                };
                const count = Math.max(0, Math.min(rowLimit, total - startRow));
                return jsonResponse({
                    rows: Array.from({ length: count }, (_, index) =>
                        row(startRow + index),
                    ),
                });
            });
            return {
                send,
                source: connectLiveSource(
                    searchConsoleIntegration,
                    {
                        connector: ApiConnectorType.SEARCH_CONSOLE,
                        siteUrl: 'https://lightdash.com/',
                    },
                    send,
                ),
            };
        };

        it('pages past 25,000 rows with startRow and returns them all', async () => {
            const { source, send } = connectRows(40_000);
            const result = await source.run(fullRead(['page'], 'CTR'));
            expect(result.rows).toHaveLength(40_000);
            expect(result.hasMoreRows).toBe(false);
            expect(
                send.mock.calls.map(([{ body }]) => [
                    (body as { startRow: number }).startRow,
                    (body as { rowLimit: number }).rowLimit,
                ]),
            ).toEqual([
                [0, SEARCH_CONSOLE_PAGE_ROWS],
                [25_000, SEARCH_CONSOLE_PAGE_ROWS],
            ]);
        });

        it(`refuses after ${SEARCH_CONSOLE_MAX_PAGES} pages, naming the sort and the rows read`, async () => {
            const { source, send } = connectRows(150_000);
            const run = source.run(fullRead(['page'], 'CTR'));
            await expect(run).rejects.toBeInstanceOf(ParameterError);
            await expect(run).rejects.toThrow(
                'Sorting by CTR has to read every row, since Search Console returns rows by clicks: Search Console read 4 pages (100,000 rows) and there are more. Sort by clicks (descending)',
            );
            expect(send).toHaveBeenCalledTimes(SEARCH_CONSOLE_MAX_PAGES);
        });

        it('says why a date grouping with too many rows is refused', async () => {
            const { source } = connectRows(150_000);
            const run = source.run(fullRead(['date', 'page']));
            await expect(run).rejects.toThrow(
                /grouped by date in date order.*Narrow the date range/,
            );
        });
    });

    it('uses a smaller row limit from the request', async () => {
        const { source, send } = connect(jsonResponse(topQueries));

        const result = await source.run(
            query({
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                dimensions: ['date', 'query'],
                rowLimit: 1,
            }),
        );

        expect(send.mock.calls[0][0].body).toEqual(
            expect.objectContaining({ rowLimit: 2, startRow: 0 }),
        );
        expect(result.rows).toHaveLength(1);
        expect(result.hasMoreRows).toBe(true);
    });

    it('returns site totals when there are no dimensions', async () => {
        const { source } = connect(
            jsonResponse({
                rows: [
                    { clicks: 25, impressions: 590, ctr: 0.042, position: 3 },
                ],
            }),
        );

        const result = await source.run(
            query({ startDate: '2026-10-01', endDate: '2026-10-28' }),
        );

        expect(result.rows).toEqual([
            {
                search_type: 'web',
                clicks: 25,
                impressions: 590,
                ctr: 0.042,
                position: 3,
            },
        ]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('echoes the search type it read, and splits by search appearance', async () => {
        const { source, send } = connect(
            jsonResponse({
                rows: [
                    {
                        keys: ['VIDEO'],
                        clicks: 4,
                        impressions: 40,
                        ctr: 0.1,
                        position: 2,
                    },
                ],
            }),
        );

        const result = await source.run(
            query({
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                dimensions: ['searchAppearance'],
                type: 'image',
            }),
        );

        expect(send.mock.calls[0][0].body).toMatchObject({
            dimensions: ['searchAppearance'],
            type: 'image',
        });
        expect(result.rows).toEqual([
            {
                searchAppearance: 'VIDEO',
                search_type: 'image',
                clicks: 4,
                impressions: 40,
                ctr: 0.1,
                position: 2,
            },
        ]);
    });

    it('returns no rows when the site has no data for the range', async () => {
        const { source } = connect(jsonResponse({}));
        const result = await source.run(
            query({ startDate: '2026-10-01', endDate: '2026-10-02' }),
        );
        expect(result.rows).toEqual([]);
    });

    it('encodes the site so it reaches Google encoded once', () => {
        expect(getSearchConsoleQueryPath('https://lightdash.com/')).toBe(
            '/webmasters/v3/sites/https%253A%252F%252Flightdash.com%252F/searchAnalytics/query',
        );
        expect(
            decodeURIComponent(
                getSearchConsoleQueryPath('sc-domain:lightdash.com'),
            ),
        ).toBe(
            '/webmasters/v3/sites/sc-domain%3Alightdash.com/searchAnalytics/query',
        );
    });

    it.each([
        ['not json', 'must be a JSON object'],
        [JSON.stringify({ endDate: '2026-10-28' }), 'startDate'],
        [
            JSON.stringify({ startDate: '2026-10-01', endDate: '28/10/2026' }),
            'Use YYYY-MM-DD',
        ],
        [
            JSON.stringify({
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                dimensions: ['campaign'],
            }),
            'dimensions.0',
        ],
        [
            JSON.stringify({
                startDate: '2026-10-01',
                endDate: '2026-10-28',
                startRow: 10,
            }),
            'Unrecognized key',
        ],
        [
            JSON.stringify({ startDate: '2026-10-28', endDate: '2026-10-01' }),
            'must not be after endDate',
        ],
    ])('refuses an invalid request: %s', async (raw, message) => {
        const { source, send } = connect(jsonResponse({}));
        const run = source.run({
            query: raw,
            limit: 10,
        });
        await expect(run).rejects.toBeInstanceOf(ParameterError);
        await expect(run).rejects.toThrow(message);
        expect(send).not.toHaveBeenCalled();
    });

    it.each([
        [
            jsonResponse(
                { error: { message: 'Invalid dimension filter' } },
                400,
            ),
            WarehouseQueryError,
            'Search Console rejected the request: Invalid dimension filter',
        ],
        [
            jsonResponse(
                {
                    error: {
                        message: 'User does not have sufficient permission',
                    },
                },
                403,
            ),
            WarehouseConnectionError,
            'Google denied access to https://lightdash.com/',
        ],
        [
            jsonResponse(
                {
                    error: {
                        message: 'Quota exceeded',
                        status: 'RESOURCE_EXHAUSTED',
                    },
                },
                429,
            ),
            TooManyRequestsError,
            'Search Console quota exceeded: Quota exceeded. Retry in a minute.',
        ],
    ])('explains a %s response', async (response, errorClass, message) => {
        const { source } = connect(response);
        const run = source.run(
            query({ startDate: '2026-10-01', endDate: '2026-10-28' }),
        );
        await expect(run).rejects.toBeInstanceOf(errorClass);
        await expect(run).rejects.toThrow(message);
    });
});
