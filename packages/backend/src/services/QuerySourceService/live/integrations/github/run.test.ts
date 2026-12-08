import {
    ApiConnectorType,
    ParameterError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { githubIntegration } from '.';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import { GITHUB_MAX_QUERY_ROWS, GITHUB_STATS_RETRY_DELAYS_MS } from './run';

const response = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const connect = (...responses: LiveHttpResponse[]) => {
    const send = vi.fn();
    responses.forEach((item) => send.mockResolvedValueOnce(item));
    return {
        send,
        source: connectLiveSource(
            githubIntegration,
            {
                connector: ApiConnectorType.GITHUB,
                owner: 'lightdash',
                repo: 'lightdash',
            },
            send,
        ),
    };
};

const item = (number: number, overrides: Record<string, unknown> = {}) => ({
    number,
    title: `PR ${number}`,
    html_url: `https://github.com/lightdash/lightdash/pull/${number}`,
    state: 'closed',
    user: { login: 'octocat' },
    assignee: null,
    labels: [{ name: 'bug' }, { name: 'ui' }],
    draft: false,
    comments: 2,
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-10-02T09:00:00Z',
    closed_at: '2026-10-03T09:00:00Z',
    pull_request: { merged_at: '2026-10-03T09:00:00Z' },
    ...overrides,
});

const search = (totalCount: number, items: unknown[]) =>
    response({ total_count: totalCount, incomplete_results: false, items });

const run = (
    source: ReturnType<typeof connect>['source'],
    request: Record<string, unknown>,
    limit = 10,
) => source.run({ query: JSON.stringify(request), limit });

describe('githubIntegration search', () => {
    it('counts with one call that names the repository and type', async () => {
        const { source, send } = connect(search(42, [item(1)]));

        const result = await run(source, {
            kind: 'search',
            type: 'pr',
            q: 'is:merged author:octocat',
            columns: ['total_count'],
        });

        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith({
            method: 'GET',
            path: '/search/issues',
            query: {
                q: 'repo:lightdash/lightdash is:pr is:merged author:octocat',
                per_page: '1',
            },
            body: undefined,
        });
        expect(result.rows).toEqual([{ total_count: 42 }]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('lists rows, reading merged state, labels and days', async () => {
        const { source } = connect(
            search(1, [item(7, { draft: true, assignee: { login: 'jo' } })]),
        );

        const result = await run(source, {
            kind: 'search',
            type: 'pr',
            q: '',
            columns: [
                'number',
                'state',
                'labels',
                'assignee',
                'draft',
                'merged_at',
                'search',
            ],
        });

        expect(result.rows).toEqual([
            {
                number: 7,
                state: 'merged',
                labels: 'bug, ui',
                assignee: 'jo',
                draft: true,
                merged_at: '2026-10-03',
                search: null,
            },
        ]);
    });

    it('reads full UTC timestamps next to the unchanged days', async () => {
        const { source } = connect(
            search(2, [
                item(7, {
                    created_at: '2026-03-04T08:05:00Z',
                    updated_at: '2026-03-04T17:50:30Z',
                    closed_at: '2026-03-04T17:42:10Z',
                    pull_request: { merged_at: '2026-03-04T17:42:10Z' },
                }),
                item(8, {
                    state: 'open',
                    closed_at: null,
                    pull_request: { merged_at: null },
                }),
            ]),
        );

        const result = await run(source, {
            kind: 'search',
            type: 'pr',
            q: '',
            columns: [
                'created_at',
                'created_time',
                'updated_at',
                'updated_time',
                'closed_at',
                'closed_time',
                'merged_at',
                'merged_time',
            ],
        });

        expect(result.rows).toEqual([
            {
                created_at: '2026-03-04',
                created_time: '2026-03-04T08:05:00Z',
                updated_at: '2026-03-04',
                updated_time: '2026-03-04T17:50:30Z',
                closed_at: '2026-03-04',
                closed_time: '2026-03-04T17:42:10Z',
                merged_at: '2026-03-04',
                merged_time: '2026-03-04T17:42:10Z',
            },
            {
                created_at: '2026-10-01',
                created_time: '2026-10-01T09:00:00Z',
                updated_at: '2026-10-02',
                updated_time: '2026-10-02T09:00:00Z',
                closed_at: null,
                closed_time: null,
                merged_at: null,
                merged_time: null,
            },
        ]);
    });

    it('reads numbered pages until it has one row past the limit', async () => {
        const firstPage = Array.from({ length: 100 }, (_, i) => item(i + 1));
        const secondPage = Array.from({ length: 100 }, (_, i) => item(i + 101));
        const { source, send } = connect(
            search(500, firstPage),
            search(500, secondPage),
        );

        const result = await run(
            source,
            {
                kind: 'search',
                type: 'issue',
                q: 'is:open',
                columns: ['number'],
                sort: 'created',
                order: 'desc',
            },
            150,
        );

        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0].query).toEqual({
            q: 'repo:lightdash/lightdash is:issue is:open',
            sort: 'created',
            order: 'desc',
            per_page: '100',
            page: '2',
        });
        expect(result.rows).toHaveLength(150);
        expect(result.hasMoreRows).toBe(true);
    });

    it('stops at the last page search can reach', async () => {
        const { source, send } = connect(
            search(3, [item(1), item(2), item(3)]),
        );

        const result = await run(source, {
            kind: 'search',
            type: 'pr',
            q: '',
            columns: ['number'],
        });

        expect(send).toHaveBeenCalledTimes(1);
        expect(result.rows).toHaveLength(3);
        expect(result.hasMoreRows).toBe(false);
    });

    it('refuses a search that sets its own repository or type', async () => {
        const { source, send } = connect();

        await expect(
            run(source, {
                kind: 'search',
                type: 'pr',
                q: 'repo:someone/else is:open',
                columns: ['total_count'],
            }),
        ).rejects.toBeInstanceOf(ParameterError);
        await expect(
            run(source, {
                kind: 'search',
                type: 'pr',
                q: 'is:issue',
                columns: ['total_count'],
            }),
        ).rejects.toBeInstanceOf(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('refuses more rows than search can return', async () => {
        const { source, send } = connect();

        await expect(
            run(
                source,
                { kind: 'search', type: 'pr', q: '', columns: ['number'] },
                GITHUB_MAX_QUERY_ROWS + 1,
            ),
        ).rejects.toBeInstanceOf(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('refuses a search that needs every row from the first page past 999', async () => {
        const { source, send } = connect(
            search(
                5_000,
                Array.from({ length: 100 }, (_, index) => item(index + 1)),
            ),
        );

        await expect(
            run(
                source,
                {
                    kind: 'search',
                    type: 'pr',
                    q: '',
                    columns: ['number'],
                    readAll: true,
                },
                GITHUB_MAX_QUERY_ROWS,
            ),
        ).rejects.toThrow('more than 999 rows');
        expect(send).toHaveBeenCalledTimes(1);
    });

    it('reads every row of a search that needs them all when they fit', async () => {
        const { source, send } = connect(
            search(3, [item(1), item(2), item(3)]),
        );

        const result = await run(
            source,
            {
                kind: 'search',
                type: 'pr',
                q: '',
                columns: ['number'],
                readAll: true,
            },
            GITHUB_MAX_QUERY_ROWS,
        );
        expect(send).toHaveBeenCalledTimes(1);
        expect(result.rows).toHaveLength(3);
    });

    it('fails on an unexpected response shape', async () => {
        const { source } = connect(response({ items: 'nope' }));

        await expect(
            run(source, {
                kind: 'search',
                type: 'pr',
                q: '',
                columns: ['total_count'],
            }),
        ).rejects.toThrow();
    });
});

const week = (isoDate: string) =>
    new Date(`${isoDate}T00:00:00Z`).getTime() / 1000;

const STATS = [
    {
        author: { login: 'ada' },
        weeks: [
            { w: week('2026-10-04'), a: 10, d: 1, c: 3 },
            { w: week('2026-10-11'), a: 0, d: 0, c: 0 },
            { w: week('2026-10-18'), a: 5, d: 5, c: 2 },
        ],
    },
    {
        author: { login: 'grace' },
        weeks: [
            { w: week('2026-10-04'), a: 1, d: 0, c: 9 },
            { w: week('2026-09-27'), a: 1, d: 0, c: 4 },
        ],
    },
    {
        author: null,
        weeks: [{ w: week('2026-10-18'), a: 0, d: 0, c: 1 }],
    },
];

describe('githubIntegration contributors', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('sums commits per author over the weeks in range, most first', async () => {
        const { source, send } = connect(response(STATS));

        const result = await run(source, {
            kind: 'contributors',
            columns: ['author', 'commits', 'additions'],
            since: '2026-10-01',
            until: '2026-10-31',
        });

        expect(send).toHaveBeenCalledWith({
            method: 'GET',
            path: '/repos/lightdash/lightdash/stats/contributors',
            body: undefined,
        });
        // The week of 27 September holds 1 October, so it counts
        expect(result.rows).toEqual([
            { author: 'grace', commits: 13, additions: 2 },
            { author: 'ada', commits: 5, additions: 15 },
            { author: 'ghost', commits: 1, additions: 0 },
        ]);
    });

    it('groups by week, dropping empty weeks and excluded authors', async () => {
        const { source } = connect(response(STATS));

        const result = await run(source, {
            kind: 'contributors',
            columns: ['week', 'commits'],
            excludeAuthors: ['ghost'],
        });

        expect(result.rows).toEqual([
            { week: '2026-10-04', commits: 12 },
            { week: '2026-09-27', commits: 4 },
            { week: '2026-10-18', commits: 2 },
        ]);
    });

    it('asks again while GitHub computes the statistics', async () => {
        vi.useFakeTimers();
        const { source, send } = connect(
            response({}, 202),
            response({}, 202),
            response(STATS),
        );

        const result = run(source, {
            kind: 'contributors',
            columns: ['author', 'commits'],
            authors: ['ada'],
        });
        await vi.advanceTimersByTimeAsync(
            GITHUB_STATS_RETRY_DELAYS_MS[0] + GITHUB_STATS_RETRY_DELAYS_MS[1],
        );

        await expect(result).resolves.toMatchObject({
            rows: [{ author: 'ada', commits: 5 }],
        });
        expect(send).toHaveBeenCalledTimes(3);
    });

    it('says to try again when the statistics are still not ready', async () => {
        vi.useFakeTimers();
        const { source, send } = connect(
            ...GITHUB_STATS_RETRY_DELAYS_MS.map(() => response({}, 202)),
            response({}, 202),
        );

        const result = run(source, {
            kind: 'contributors',
            columns: ['author', 'commits'],
        });
        // Caught now, so the rejection isn't unhandled while timers run
        const failure = result.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(
            GITHUB_STATS_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0),
        );

        const error = await failure;
        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect(String(error)).toMatch(/Try again in a minute/);
        expect(send).toHaveBeenCalledTimes(
            GITHUB_STATS_RETRY_DELAYS_MS.length + 1,
        );
    });

    it('reads an empty repository as no rows', async () => {
        const { source } = connect(response(undefined, 204));

        const result = await run(source, {
            kind: 'contributors',
            columns: ['author', 'commits'],
        });

        expect(result.rows).toEqual([]);
    });
});

describe('githubIntegration errors', () => {
    const count = {
        kind: 'search',
        type: 'pr',
        q: '',
        columns: ['total_count'],
    };

    it('explains a rejected token', async () => {
        const { source } = connect(
            response({ message: 'Bad credentials' }, 401),
        );
        await expect(run(source, count)).rejects.toBeInstanceOf(
            WarehouseConnectionError,
        );
    });

    it('explains a repository the token cannot read', async () => {
        const { source } = connect(response({ message: 'Not Found' }, 404));
        await expect(run(source, count)).rejects.toThrow(
            /can't read lightdash\/lightdash/,
        );
    });

    it('reports the search rate limit with when to retry', async () => {
        const { source } = connect(
            response({ message: 'API rate limit exceeded' }, 403, {
                'x-ratelimit-remaining': '0',
                'retry-after': '30',
            }),
        );
        await expect(run(source, count)).rejects.toMatchObject({
            constructor: TooManyRequestsError,
            data: { retryAfterSeconds: 30 },
        });
    });

    it('waits a minute when GitHub names no resume time', async () => {
        const { source } = connect(
            response({ message: 'API rate limit exceeded' }, 403, {
                'x-ratelimit-remaining': '0',
            }),
        );
        const error = await run(source, count).catch((caught) => caught);
        expect(error.message).toBe(
            'GitHub rate limit reached; retry in 60 seconds.',
        );
        expect(error).toMatchObject({ data: { retryAfterSeconds: 60 } });
    });

    it('says when to retry without the account GitHub names in its rate-limit message', async () => {
        const { source } = connect(
            response(
                {
                    message:
                        'API rate limit exceeded for user ID 1234567. If you reach out to GitHub Support for help, please include the request ID ABCD:1234.',
                },
                403,
                { 'x-ratelimit-remaining': '0', 'retry-after': '30' },
            ),
        );
        const error = await run(source, count).catch((caught) => caught);
        expect(error.message).toBe(
            'GitHub rate limit reached; retry in 30 seconds.',
        );
        expect(error.message).not.toContain('1234567');
    });

    it('names the limit GitHub says was hit and holds until it resets', async () => {
        const resetAt = Math.ceil(Date.now() / 1000) + 600;
        const { source } = connect(
            response({ message: 'API rate limit exceeded' }, 403, {
                'x-ratelimit-remaining': '0',
                'x-ratelimit-limit': '5000',
                'x-ratelimit-resource': 'core',
                'x-ratelimit-reset': String(resetAt),
            }),
        );
        const error = await run(source, count).catch((caught) => caught);
        expect(error).toBeInstanceOf(TooManyRequestsError);
        expect(error.message).toMatch(
            /^GitHub core rate limit reached \(5,000 calls an hour per token\); retry in \d+ seconds\.$/,
        );
        expect(error.data.retryAfterSeconds).toBeGreaterThan(590);
        expect(error.data.retryAfterSeconds).toBeLessThanOrEqual(601);
    });

    it('names the search limit on a 429', async () => {
        const { source } = connect(
            response({ message: 'API rate limit exceeded' }, 429, {
                'x-ratelimit-limit': '30',
                'x-ratelimit-resource': 'search',
                'retry-after': '20',
            }),
        );
        await expect(run(source, count)).rejects.toThrow(
            'GitHub search rate limit reached (30 calls a minute per token); retry in 20 seconds.',
        );
    });

    it('names the secondary rate limit', async () => {
        const { source } = connect(
            response(
                { message: 'You have exceeded a secondary rate limit.' },
                403,
                { 'retry-after': '60' },
            ),
        );
        await expect(run(source, count)).rejects.toThrow(
            'GitHub secondary rate limit reached: too many calls in a short time; retry in 60 seconds.',
        );
    });

    it('explains an invalid search', async () => {
        const { source } = connect(
            response(
                {
                    message: 'Validation Failed',
                    errors: [{ message: 'The search is longer than 256' }],
                },
                422,
            ),
        );
        await expect(run(source, count)).rejects.toBeInstanceOf(
            WarehouseQueryError,
        );
    });

    it('reports a server error as unexpected', async () => {
        const { source } = connect(response({}, 502));
        await expect(run(source, count)).rejects.toBeInstanceOf(
            UnexpectedServerError,
        );
    });
});
