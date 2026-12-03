import {
    ApiConnectorType,
    DimensionType,
    ParameterError,
    TimeoutError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { postHogIntegration } from '.';
import { type LiveTransport } from '../../calls';
import { type LiveExploreDefinition } from '../../explores/definition';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import { getPostHogPropertyDefinitionsPrefix } from './api';
import { POSTHOG_EVENTS_EXPLORE } from './models';
import { clickHouseTypeToDimensionType, parsePostHogQuery } from './run';

// Trimmed from real PostHog responses; values replaced with neutral ones.
const weeklyActiveUsers = {
    columns: ['week', 'wau', 'events'],
    types: [
        ['week', 'Date'],
        ['wau', 'UInt64'],
        ['events', 'UInt64'],
    ],
    results: [
        ['2026-10-11', 278, 1279],
        ['2026-10-18', 36, 111],
        ['2026-10-25', 3, 3],
    ],
    hasMore: false,
    limit: 100,
    error: null,
};

const syntaxError = {
    type: 'validation_error',
    code: 'hogql_syntax_error',
    detail: "mismatched input 'SELEC' expecting {SELECT, WITH, '{', '(', '<'}",
    attr: null,
    extra: {
        hogql_metadata: {
            errors: [{ start: 16, end: 39, message: 'mismatched input' }],
        },
    },
};

const jsonResponse = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const connect = (response: LiveHttpResponse) => {
    const send = vi.fn().mockResolvedValue(response);
    return {
        source: connectLiveSource(
            postHogIntegration,
            { connector: ApiConnectorType.POSTHOG, projectId: '303731' },
            send,
        ),
        send,
    };
};

describe('postHogIntegration run', () => {
    it('describes itself as an L5 HogQL integration', () => {
        expect(postHogIntegration.label).toBe('PostHog');
        expect(postHogIntegration.query.limits).toMatchObject({
            timeoutMs: 45_000,
            maxRows: 49_999,
        });
    });

    it('wraps the query to ask for one row more than the limit', async () => {
        const { source, send } = connect(jsonResponse(weeklyActiveUsers));
        await source.run({
            query: 'SELECT 1 AS a;  ',
            limit: 500,
        });

        expect(send).toHaveBeenCalledExactlyOnceWith({
            method: 'POST',
            path: '/api/projects/303731/query/',
            body: {
                query: {
                    kind: 'HogQLQuery',
                    query: 'SELECT * FROM (\nSELECT 1 AS a\n) LIMIT 501',
                },
                name: 'api-query-source',
            },
        });
    });

    it('maps columns, types and rows', async () => {
        const { source } = connect(
            jsonResponse(weeklyActiveUsers, 200, {
                'x-posthog-query-bytes-read': '12392719',
            }),
        );
        const result = await source.run({
            query: 'SELECT week, wau, events FROM weekly',
            limit: 500,
        });

        expect(result).toEqual({
            columns: [
                { name: 'week', type: DimensionType.DATE },
                { name: 'wau', type: DimensionType.NUMBER },
                { name: 'events', type: DimensionType.NUMBER },
            ],
            rows: [
                { week: '2026-10-11', wau: 278, events: 1279 },
                { week: '2026-10-18', wau: 36, events: 111 },
                { week: '2026-10-25', wau: 3, events: 3 },
            ],
            hasMoreRows: false,
            bytesRead: 12392719,
        });
    });

    it('flags truncation and keeps only limit rows', async () => {
        const { source } = connect(jsonResponse(weeklyActiveUsers));
        const result = await source.run({
            query: 'SELECT week, wau, events FROM weekly',
            limit: 2,
        });

        expect(result.hasMoreRows).toBe(true);
        expect(result.rows).toHaveLength(2);
        expect(result.bytesRead).toBeNull();
    });

    it('stores arrays and maps as JSON strings', async () => {
        const { source } = connect(
            jsonResponse({
                columns: ['arr', 'm'],
                types: [
                    ['arr', 'Array(UInt8)'],
                    ['m', 'Map(String, UInt8)'],
                ],
                results: [[[1, 2], { a: 1 }]],
                error: null,
            }),
        );
        const result = await source.run({
            query: 'SELECT [1,2] AS arr, map(1, 2) AS m',
            limit: 10,
        });

        expect(result.rows).toEqual([{ arr: '[1,2]', m: '{"a":1}' }]);
    });

    it('asks for an alias when a column name is not identifier-safe', async () => {
        const { source } = connect(
            jsonResponse({
                columns: ['event', 'count()'],
                types: [
                    ['event', 'String'],
                    ['count()', 'UInt64'],
                ],
                results: [['pageview', 54]],
                error: null,
            }),
        );

        await expect(
            source.run({
                query: 'SELECT event, count() FROM events',
                limit: 10,
            }),
        ).rejects.toThrow(
            new WarehouseQueryError(
                'Name every column with AS, using letters, digits and underscores: count()',
            ),
        );
    });

    it.each([0, 1.5, 50_000])('rejects a limit of %s', async (limit) => {
        const { source, send } = connect(jsonResponse({}));
        await expect(
            source.run({
                query: 'SELECT 1',
                limit,
            }),
        ).rejects.toThrow(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('rejects an empty query', async () => {
        const { source } = connect(jsonResponse({}));
        await expect(
            source.run({
                query: ' ; ',
                limit: 10,
            }),
        ).rejects.toThrow(ParameterError);
    });

    it('drops trailing semicolons only', async () => {
        const { source, send } = connect(jsonResponse(weeklyActiveUsers));
        await source.run({ query: ' SELECT 1 ;;; ', limit: 1 });
        expect(send.mock.calls[0][0].body.query.query).toBe(
            'SELECT * FROM (\nSELECT 1 \n) LIMIT 2',
        );
    });

    it('reads a query with a long run of semicolons quickly', () => {
        const query = `${';'.repeat(50_000)}x`;
        const start = performance.now();
        expect(parsePostHogQuery(query)).toBe(query);
        expect(performance.now() - start).toBeLessThan(100);
    });

    it('shifts syntax error positions back to the caller query', async () => {
        const { source } = connect(jsonResponse(syntaxError, 400));
        const error = await source
            .run({
                query: 'SELEC event FROM events',
                limit: 10,
            })
            .catch((e) => e);

        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect(error.message).toBe(
            "PostHog rejected the query: mismatched input 'SELEC' expecting {SELECT, WITH, '{', '(', '<'}",
        );
        expect(error.data).toEqual({
            code: 'hogql_syntax_error',
            start: 0,
            end: 23,
        });
    });

    it("names the scope a key is missing, from PostHog's detail", async () => {
        const { source } = connect(
            jsonResponse(
                {
                    type: 'authentication_error',
                    code: 'permission_denied',
                    detail: "API key missing required scope 'query:read'",
                },
                403,
            ),
        );
        await expect(
            source.run({ query: 'SELECT 1 AS a', limit: 10 }),
        ).rejects.toThrow(
            "The PostHog credentials can't read this. Give the API key the Query Read and Property Definition Read scopes. PostHog says: API key missing required scope 'query:read' (permission_denied).",
        );
    });

    it.each([
        [401, WarehouseConnectionError],
        [403, WarehouseConnectionError],
        [404, WarehouseConnectionError],
        [422, WarehouseQueryError],
        [429, TooManyRequestsError],
        [504, TimeoutError],
        [500, UnexpectedServerError],
    ])('maps status %s to %s', async (status, ErrorClass) => {
        const { source } = connect(jsonResponse({ detail: 'nope' }, status));
        await expect(
            source.run({
                query: 'SELECT 1 AS a',
                limit: 10,
            }),
        ).rejects.toThrow(ErrorClass);
    });

    it('passes Retry-After through on 429', async () => {
        const { source } = connect(
            jsonResponse(
                {
                    code: 'api_queries_budget_exceeded',
                    detail: 'Query budget exceeded',
                },
                429,
                { 'retry-after': '30' },
            ),
        );
        const error = await source
            .run({
                query: 'SELECT 1 AS a',
                limit: 10,
            })
            .catch((e) => e);

        expect(error).toBeInstanceOf(TooManyRequestsError);
        expect(error.data).toEqual({ retryAfterSeconds: 30 });
    });
});

/** The dimensions discovery added to the events explore. */
const addedFields = ([events]: LiveExploreDefinition[]) =>
    events.dimensions.slice(POSTHOG_EVENTS_EXPLORE.dimensions.length);

const addedDimensions = (explores: LiveExploreDefinition[]) =>
    addedFields(explores).map(({ name }) => name);

describe('postHogIntegration discover', () => {
    const scanWith = (send: LiveTransport) =>
        connectLiveSource(
            postHogIntegration,
            { connector: ApiConnectorType.POSTHOG, projectId: '303731' },
            send,
        ).discover();

    it('reads event and person property definitions page by page', async () => {
        const send = vi.fn(async ({ query: params }) =>
            jsonResponse(
                params.offset
                    ? { next: null, results: [{ name: `${params.type}_2` }] }
                    : {
                          next: 'next-page',
                          results: [{ name: `${params.type}_1` }],
                      },
            ),
        );

        expect(addedDimensions(await scanWith(send))).toEqual([
            'properties_event_1',
            'properties_event_2',
            'person_properties_person_1',
            'person_properties_person_2',
        ]);
        expect(send).toHaveBeenCalledWith({
            method: 'GET',
            path: getPostHogPropertyDefinitionsPrefix('303731'),
            query: { type: 'event', limit: '500', offset: '1' },
            body: null,
        });
    });

    it('hints at person properties and starts system and ad click id properties off', async () => {
        const names: Record<string, string[]> = {
            event: ['plan', '$lib', 'gclid'],
            person: ['plan', 'fbclid'],
        };
        const send = vi.fn(async ({ query: params }) =>
            jsonResponse({
                next: null,
                results: names[params.type].map((name) => ({ name })),
            }),
        );

        expect(
            addedFields(await scanWith(send)).map(
                ({ name, label, aiHint, onByDefault }) => ({
                    name,
                    label,
                    hinted: aiHint !== undefined,
                    onByDefault,
                }),
            ),
        ).toEqual([
            { name: 'properties_plan', label: 'plan', hinted: false },
            {
                name: 'properties_lib',
                label: '$lib',
                hinted: false,
                onByDefault: false,
            },
            {
                name: 'properties_gclid',
                label: 'gclid',
                hinted: false,
                onByDefault: false,
            },
            {
                name: 'person_properties_plan',
                label: 'Person plan',
                hinted: true,
            },
            {
                name: 'person_properties_fbclid',
                label: 'Person fbclid',
                hinted: true,
                onByDefault: false,
            },
        ]);
    });

    it('reads an unreadable page as no properties', async () => {
        const send = vi.fn().mockResolvedValue(jsonResponse({ nope: true }));

        expect(addedDimensions(await scanWith(send))).toEqual([]);
    });

    it('maps a failed call to the PostHog error', async () => {
        const send = vi
            .fn()
            .mockResolvedValue(jsonResponse({ detail: 'nope' }, 401));

        await expect(scanWith(send)).rejects.toThrow(WarehouseConnectionError);
    });

    it('names the property scope when PostHog refuses the scan', async () => {
        const send = vi
            .fn()
            .mockResolvedValue(jsonResponse({ detail: 'missing scope' }, 403));

        await expect(scanWith(send)).rejects.toThrow(
            'Property Definition Read',
        );
    });
});

describe('clickHouseTypeToDimensionType', () => {
    it.each([
        ['Date', DimensionType.DATE],
        ['Nullable(Date)', DimensionType.DATE],
        ["DateTime64(6, 'UTC')", DimensionType.TIMESTAMP],
        ["DateTime('UTC')", DimensionType.TIMESTAMP],
        ['UInt64', DimensionType.NUMBER],
        ['Nullable(Int64)', DimensionType.NUMBER],
        ['Float64', DimensionType.NUMBER],
        ['Nullable(Decimal(18, 2))', DimensionType.NUMBER],
        ['Bool', DimensionType.BOOLEAN],
        ['LowCardinality(String)', DimensionType.STRING],
        ['UUID', DimensionType.STRING],
        ['Array(UInt8)', DimensionType.STRING],
        ['Nullable(Nothing)', DimensionType.STRING],
    ])('maps %s to %s', (type, expected) => {
        expect(clickHouseTypeToDimensionType(type)).toBe(expected);
    });
});
