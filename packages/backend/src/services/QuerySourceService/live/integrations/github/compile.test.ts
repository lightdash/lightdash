import {
    ApiConnectorType,
    FilterOperator,
    getApiSourceQueryIssues,
    getItemMap,
    SupportedDbtAdapter,
    UnitOfTime,
    type FilterRule,
    type MetricQuery,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { githubIntegration } from '.';
import { type LiveTransport } from '../../calls';
import { compileLiveMetricQuery } from '../../explores/build';
import {
    buildLiveExplore,
    type LiveExploreDefinition,
} from '../../explores/definition';
import { connectLiveSource } from '../../liveSource.mock';
import {
    runLiveLocalStepOnFetches,
    toNarrowedRowLimitError,
} from '../../pipeline/pipeline';
import { getSingleLiveFetch, planLiveQuery } from '../../pipeline/plan';
import { type LiveHttpResponse } from '../../types';
import { compileGithubQuery } from './compile';
import {
    GITHUB_CONTRIBUTORS_EXPLORE,
    GITHUB_ISSUES_EXPLORE,
    GITHUB_PULL_REQUESTS_EXPLORE,
} from './models';
import { GITHUB_MAX_QUERY_ROWS } from './run';

const build = (definition: LiveExploreDefinition) =>
    buildLiveExplore({
        definition,
        exploreName: `github_${definition.name}`,
        label: 'GitHub',
        connectionUuid: 'connection-uuid',
        integration: ApiConnectorType.GITHUB,
        baseVersion: 1,
        capabilities: githubIntegration.query.capabilities,
        warehouseSqlBuilder: warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        ),
    });

const PULL_REQUESTS = build(GITHUB_PULL_REQUESTS_EXPLORE);
const ISSUES = build(GITHUB_ISSUES_EXPLORE);
const CONTRIBUTORS = build(GITHUB_CONTRIBUTORS_EXPLORE);

const rule = (
    fieldId: string,
    operator: FilterOperator,
    values: unknown[],
    settings?: FilterRule['settings'],
): FilterRule => ({
    id: `${fieldId}-${operator}-${values.join(',')}`,
    target: { fieldId },
    operator,
    values,
    ...(settings ? { settings } : {}),
});

const query = (
    exploreName: string,
    overrides: Partial<MetricQuery> = {},
): MetricQuery => ({
    exploreName,
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const filters = (...rules: FilterRule[]): MetricQuery['filters'] => ({
    dimensions: { id: 'root', and: rules },
});

const compile = (
    explore: typeof PULL_REQUESTS,
    metricQuery: MetricQuery,
    today = '2026-11-17',
) => {
    const { query: request, localSorts } = compileGithubQuery({
        explore,
        metricQuery,
        today,
    });
    return { request: JSON.parse(request), localSorts };
};

const pr = (name: string) => `github_pull_requests_${name}`;
const issue = (name: string) => `github_issues_${name}`;
const contributor = (name: string) => `github_contributors_${name}`;

describe('compileGithubQuery on pull requests', () => {
    it('counts with the search total, filters as qualifiers', () => {
        const { request } = compile(
            PULL_REQUESTS,
            query('github_pull_requests', {
                metrics: [pr('count')],
                filters: filters(
                    rule(pr('state'), FilterOperator.EQUALS, ['merged']),
                    rule(pr('author'), FilterOperator.EQUALS, ['octocat']),
                    rule(pr('merged_at'), FilterOperator.IN_BETWEEN, [
                        '2026-10-01',
                        '2026-10-31',
                    ]),
                ),
            }),
        );
        expect(request).toEqual({
            kind: 'search',
            type: 'pr',
            q: 'is:merged author:octocat merged:2026-10-01..2026-10-31',
            columns: ['total_count'],
        });
    });

    it('lists rows with a text search, negations and label matches', () => {
        const { request, localSorts } = compile(
            PULL_REQUESTS,
            query('github_pull_requests', {
                dimensions: [pr('number'), pr('title'), pr('author')],
                filters: filters(
                    rule(pr('search'), FilterOperator.INCLUDE, ['embed']),
                    rule(pr('title'), FilterOperator.NOT_INCLUDE, ['chore']),
                    rule(pr('author'), FilterOperator.NOT_EQUALS, [
                        'app/dependabot',
                    ]),
                    rule(pr('labels'), FilterOperator.EQUALS, ['🐛 bug']),
                    rule(pr('draft'), FilterOperator.EQUALS, [false]),
                    rule(pr('comments'), FilterOperator.GREATER_THAN, [5]),
                ),
                sorts: [{ fieldId: pr('created_at'), descending: true }],
            }),
        );
        expect(request).toEqual({
            kind: 'search',
            type: 'pr',
            q: '"embed" in:title,body NOT "chore" in:title -author:app/dependabot label:"🐛 bug" draft:false comments:>5',
            columns: ['number', 'title', 'author'],
            sort: 'created',
            order: 'desc',
        });
        expect(localSorts).toEqual([]);
    });

    it.each([
        ['Author', 'author', 'octocat is:pr'],
        ['Assignee', 'assignee', 'a b'],
    ])(
        'refuses a %s that is not a GitHub username, before any call',
        (label, name, value) => {
            const metricQuery = query('github_pull_requests', {
                dimensions: [pr('number')],
                filters: filters(
                    rule(pr(name), FilterOperator.EQUALS, [value]),
                ),
            });
            expect(() => compile(PULL_REQUESTS, metricQuery)).toThrow(
                `${label} must be a GitHub username, such as octocat; "${value}" isn't one.`,
            );
        },
    );

    it.each([
        'dependabot[bot]',
        'app/dependabot',
        'octocat',
        '@me',
        'mona-cat_octo',
    ])('accepts %s as an author, as GitHub shows it', (value) => {
        const metricQuery = query('github_pull_requests', {
            dimensions: [pr('number')],
            filters: filters(
                rule(pr('author'), FilterOperator.EQUALS, [value]),
            ),
        });
        expect(() => compile(PULL_REQUESTS, metricQuery)).not.toThrow();
    });

    it.each([
        ['created_time', 'created'],
        ['updated_time', 'updated'],
    ])('sorts by %s through GitHub, like the matching day', (name, sort) => {
        const { request, localSorts } = compile(
            PULL_REQUESTS,
            query('github_pull_requests', {
                dimensions: [pr('number'), pr(name)],
                sorts: [{ fieldId: pr(name), descending: false }],
            }),
        );
        expect(request).toMatchObject({ sort, order: 'asc' });
        expect(localSorts).toEqual([]);
    });

    it('sorts by Merged time locally, as search cannot', () => {
        const metricQuery = query('github_pull_requests', {
            dimensions: [pr('number'), pr('merged_time')],
            sorts: [{ fieldId: pr('merged_time'), descending: true }],
        });
        const { request, localSorts } = compile(PULL_REQUESTS, metricQuery);
        expect(request).not.toHaveProperty('sort');
        expect(localSorts).toEqual(metricQuery.sorts);
    });

    it('sorts locally what search cannot, reading every row it may', () => {
        const metricQuery = query('github_pull_requests', {
            dimensions: [pr('title')],
            sorts: [{ fieldId: pr('title'), descending: false }],
        });
        const compiled = compileLiveMetricQuery({
            explore: PULL_REQUESTS,
            metricQuery,
            timezone: 'UTC',
            now: new Date('2026-11-17T12:00:00Z'),
        });
        expect(JSON.parse(compiled.query)).not.toHaveProperty('sort');
        expect(JSON.parse(compiled.query)).toMatchObject({ readAll: true });
        expect(compiled.localSorts).toEqual(metricQuery.sorts);
        expect(compiled.requestLimit).toBe(GITHUB_MAX_QUERY_ROWS);
    });

    it('still refuses a locally sorted result the API cut off, whatever the limit', async () => {
        const metricQuery = query('github_pull_requests', {
            dimensions: [pr('title')],
            sorts: [{ fieldId: pr('title'), descending: false }],
            limit: 5000,
        });
        const pipeline = planLiveQuery({
            explore: PULL_REQUESTS,
            metricQuery,
            timezone: 'UTC',
            now: new Date('2026-11-17T12:00:00Z'),
        });
        const fetch = getSingleLiveFetch(pipeline);
        expect(fetch.compiled.requestLimit).toBe(GITHUB_MAX_QUERY_ROWS);
        expect(pipeline.local).toMatchObject({
            kind: 'regroup',
            keepsRows: true,
            sorts: metricQuery.sorts,
        });
        await expect(async () =>
            runLiveLocalStepOnFetches({
                pipeline,
                resultsByNodeId: {
                    [fetch.query.nodeId]: {
                        columns: [],
                        rows: [],
                        hasMoreRows: true,
                        bytesRead: null,
                    },
                },
                fields: getItemMap(PULL_REQUESTS),
                label: 'GitHub',
                maxRows: GITHUB_MAX_QUERY_ROWS,
            }),
        ).rejects.toThrow(/more than 999 rows/);
    });

    it('maps closed to closed without merging', () => {
        const { request } = compile(
            PULL_REQUESTS,
            query('github_pull_requests', {
                metrics: [pr('count')],
                filters: filters(
                    rule(pr('state'), FilterOperator.EQUALS, ['closed']),
                ),
            }),
        );
        expect(request.q).toBe('is:closed is:unmerged');
    });

    it('turns relative and open-ended dates into ranges', () => {
        const { request } = compile(
            PULL_REQUESTS,
            query('github_pull_requests', {
                metrics: [pr('count')],
                filters: filters(
                    rule(pr('created_at'), FilterOperator.IN_THE_PAST, [7], {
                        unitOfTime: UnitOfTime.days,
                        completed: false,
                    }),
                    rule(pr('closed_at'), FilterOperator.LESS_THAN, [
                        '2026-01-01',
                    ]),
                ),
            }),
        );
        expect(request.q).toMatch(/^created:2026-11-\d\d\.\.2026-11-1\d /);
        expect(request.q).toContain('closed:2008-01-01..2025-12-31');
    });

    it('refuses an unknown state with the ones it knows', () => {
        expect(() =>
            compile(
                PULL_REQUESTS,
                query('github_pull_requests', {
                    metrics: [pr('count')],
                    filters: filters(
                        rule(pr('state'), FilterOperator.EQUALS, ['draft']),
                    ),
                }),
            ),
        ).toThrow('State must be one of: open, merged, closed.');
    });
});

describe('the shared check on pull requests', () => {
    const issues = (metricQuery: MetricQuery) =>
        getApiSourceQueryIssues(PULL_REQUESTS.apiSource!, metricQuery).map(
            ({ code }) => code,
        );

    it('allows Count split by a dimension', () => {
        expect(
            issues(
                query('github_pull_requests', {
                    dimensions: [pr('author')],
                    metrics: [pr('count')],
                }),
            ),
        ).toEqual([]);
    });

    it('allows Count filtered by a dimension', () => {
        expect(
            issues(
                query('github_pull_requests', {
                    metrics: [pr('count')],
                    filters: filters(
                        rule(pr('author'), FilterOperator.EQUALS, ['octocat']),
                    ),
                }),
            ),
        ).toEqual([]);
    });

    it('refuses prefix matches, which search cannot do', () => {
        expect(
            issues(
                query('github_pull_requests', {
                    metrics: [pr('count')],
                    filters: filters(
                        rule(pr('search'), FilterOperator.STARTS_WITH, ['emb']),
                    ),
                }),
            ),
        ).toEqual(['live_source.refused.filter_operator']);
    });
});

describe('compileGithubQuery on issues', () => {
    it('searches issues and maps state reasons', () => {
        const { request } = compile(
            ISSUES,
            query('github_issues', {
                dimensions: [issue('number'), issue('state_reason')],
                filters: filters(
                    rule(issue('state'), FilterOperator.EQUALS, ['closed']),
                    rule(issue('state_reason'), FilterOperator.EQUALS, [
                        'not_planned',
                    ]),
                ),
            }),
        );
        expect(request).toEqual({
            kind: 'search',
            type: 'issue',
            q: 'is:closed reason:"not planned"',
            columns: ['number', 'state_reason'],
        });
    });

    it('filters issues closed as duplicates', () => {
        const { request } = compile(
            ISSUES,
            query('github_issues', {
                dimensions: [issue('number')],
                filters: filters(
                    rule(issue('state_reason'), FilterOperator.EQUALS, [
                        'duplicate',
                    ]),
                ),
            }),
        );
        expect(request).toMatchObject({ q: 'reason:duplicate' });
    });
});

describe('compileGithubQuery on contributors', () => {
    it('reads statistics for the weeks and authors filtered, sorting locally', () => {
        const metricQuery = query('github_contributors', {
            dimensions: [contributor('author')],
            metrics: [contributor('commits')],
            filters: filters(
                rule(contributor('week'), FilterOperator.IN_BETWEEN, [
                    '2026-08-01',
                    '2026-10-31',
                ]),
                rule(contributor('author'), FilterOperator.NOT_EQUALS, [
                    'semantic-release-bot',
                ]),
            ),
            sorts: [{ fieldId: contributor('commits'), descending: true }],
        });
        const { request, localSorts } = compile(CONTRIBUTORS, metricQuery);
        expect(request).toEqual({
            kind: 'contributors',
            columns: ['author', 'commits'],
            since: '2026-08-01',
            until: '2026-10-31',
            excludeAuthors: ['semantic-release-bot'],
        });
        expect(localSorts).toEqual(metricQuery.sorts);
    });
});

describe('GitHub Count', () => {
    const NOW = new Date('2026-11-17T12:00:00Z');

    const plan = (metricQuery: MetricQuery) =>
        planLiveQuery({
            explore: PULL_REQUESTS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });

    const search = (
        totalCount: number,
        items: unknown[],
    ): LiveHttpResponse => ({
        status: 200,
        headers: {},
        body: { total_count: totalCount, incomplete_results: false, items },
    });

    const item = (number: number, login: string) => ({
        number,
        title: `PR ${number}`,
        html_url: `https://github.com/lightdash/lightdash/pull/${number}`,
        state: 'open',
        user: { login },
        assignee: null,
        labels: [],
        draft: false,
        comments: 0,
        created_at: '2026-10-01T09:00:00Z',
        updated_at: '2026-10-02T09:00:00Z',
        closed_at: null,
        pull_request: { merged_at: null },
    });

    /** Plans the query, runs its one fetch on GitHub and composes the rows. */
    const runQuery = async (metricQuery: MetricQuery, send: LiveTransport) => {
        const source = connectLiveSource(
            githubIntegration,
            {
                connector: ApiConnectorType.GITHUB,
                owner: 'lightdash',
                repo: 'lightdash',
            },
            send,
        );
        const pipeline = plan(metricQuery);
        const fetch = getSingleLiveFetch(pipeline);
        // As the async query path runs it: a refusal for too many rows
        // names the filters that narrow it
        const result = await source
            .run({
                query: fetch.query.payload.query,
                limit: fetch.query.limit!,
            })
            .catch((error) => {
                throw toNarrowedRowLimitError(fetch, error);
            });
        return runLiveLocalStepOnFetches({
            pipeline,
            resultsByNodeId: { vendor: result },
            fields: getItemMap(PULL_REQUESTS),
            label: 'GitHub',
            maxRows: GITHUB_MAX_QUERY_ROWS,
        });
    };

    it('answers Count alone from the search total, in one call', async () => {
        const send = vi.fn().mockResolvedValue(search(4321, []));
        const countQuery = query('github_pull_requests', {
            metrics: [pr('count')],
            filters: filters(
                rule(pr('state'), FilterOperator.EQUALS, ['open']),
            ),
        });

        expect(plan(countQuery).local.kind).toBe('pass_through');
        const { rows } = await runQuery(countQuery, send);

        expect(send).toHaveBeenCalledTimes(1);
        expect(rows).toEqual([{ [pr('count')]: 4321 }]);
    });

    it('counts the pull requests by the dimensions Count is split by', async () => {
        const send = vi
            .fn()
            .mockResolvedValue(
                search(3, [
                    item(1, 'octocat'),
                    item(2, 'octocat'),
                    item(3, 'hubot'),
                ]),
            );
        const splitQuery = query('github_pull_requests', {
            dimensions: [pr('author')],
            metrics: [pr('count')],
            sorts: [{ fieldId: pr('count'), descending: true }],
        });

        expect(plan(splitQuery).local).toMatchObject({
            kind: 'regroup',
            metrics: [
                {
                    fieldId: pr('count'),
                    aggregate: 'count',
                    reads: pr('number'),
                },
            ],
        });
        const { rows } = await runQuery(splitQuery, send);

        expect(send).toHaveBeenCalledTimes(1);
        expect(rows).toEqual([
            { [pr('author')]: 'octocat', [pr('count')]: 2 },
            { [pr('author')]: 'hubot', [pr('count')]: 1 },
        ]);
    });

    it('refuses Count split by a dimension when more pull requests match than it reads', async () => {
        // Full pages until the search cap: 5,000 match, 999 can be read
        const send = vi.fn().mockImplementation(async () =>
            search(
                5000,
                Array.from({ length: 100 }, (_, index) => item(index, 'a')),
            ),
        );

        await expect(
            runQuery(
                query('github_pull_requests', {
                    dimensions: [pr('author')],
                    metrics: [pr('count')],
                }),
                send,
            ),
        ).rejects.toThrow('Filter by Created, Author or Title to narrow it.');
        // The first page's total says so: no page past it is read
        expect(send).toHaveBeenCalledTimes(1);
    });
});
