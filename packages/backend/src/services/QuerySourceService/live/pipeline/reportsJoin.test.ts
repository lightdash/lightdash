import {
    ApiConnectorType,
    FilterOperator,
    getItemMap,
    type Explore,
    type MetricQuery,
    type SentryApiSource,
} from '@lightdash/common';
import { parse, stringify } from 'yaml';
import { buildLiveExplores } from '../explores/build';
import { renderLiveSourceModels } from '../explores/yaml';
import { type LiveQueryResult } from '../query/run';
import { runLivePipeline, type LiveFetchNode } from './pipeline';
import { getSingleLiveFetch, planLiveQuery } from './plan';

// Synthetic fixtures only: never paste rows from a real Sentry organization here.

const CONNECTION_UUID = '3f2a6c1e-8b4d-4e2a-9c71-0d5e6f7a8b90';
const NOW = new Date('2026-11-23T12:00:00Z');
const SENTRY_SOURCE: SentryApiSource = {
    connector: ApiConnectorType.SENTRY,
    organizationSlug: 'acme',
    projectSlugs: ['web'],
};
const SOURCE_NAME = 'sentry';
const STATE = { scan: null, fields: {}, explores: {}, aiHint: null };

const MODELS = renderLiveSourceModels({
    connector: SENTRY_SOURCE.connector,
    sourceName: SOURCE_NAME,
    state: STATE,
});

const yamlOf = (model: string) => {
    const file = MODELS.find((each) => each.model === model);
    if (!file) throw new Error(`No ${model} model`);
    return file.yaml;
};

/** Sentry's explores, with Errors joining Sessions on release as `join` says. */
const buildExplores = (join: Record<string, unknown> = {}) =>
    buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName: SOURCE_NAME,
        name: SOURCE_NAME,
        apiSource: SENTRY_SOURCE,
        state: STATE,
        storedModels: {
            errors: {
                lastEdit: null,
                yaml: stringify({
                    ...parse(yamlOf('errors')),
                    joins: [
                        {
                            join: 'sentry_sessions',
                            sql_on: '${sentry_errors.release} = ${sentry_sessions.release}',
                            type: 'left',
                            relationship: 'many-to-one',
                            ...join,
                        },
                    ],
                }),
            },
            sessions: { lastEdit: null, yaml: yamlOf('sessions') },
        },
    });

const errorsOf = (explores: Explore[]) => {
    const explore = explores.find(({ name }) => name === 'sentry_errors');
    if (!explore) throw new Error('No errors explore');
    return explore;
};

const ERRORS = errorsOf(buildExplores());

const ERRORS_RELEASE = 'sentry_errors_release';
const ERRORS_PROJECT = 'sentry_errors_project';
const ERRORS_DATE = 'sentry_errors_date';
const EVENTS = 'sentry_errors_events';
const ISSUES = 'sentry_errors_issues';
const SESSIONS_RELEASE = 'sentry_sessions_release';
const SESSIONS_ENVIRONMENT = 'sentry_sessions_environment';
const SESSIONS = 'sentry_sessions_sessions';
const SESSION_USERS = 'sentry_sessions_users';

const metricQuery = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: ERRORS.name,
    dimensions: [ERRORS_RELEASE],
    metrics: [EVENTS, SESSIONS],
    filters: {},
    sorts: [{ fieldId: EVENTS, descending: true }],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const plan = (query: MetricQuery, explore: Explore = ERRORS) =>
    planLiveQuery({ explore, metricQuery: query, timezone: 'UTC', now: NOW });

/** Rows as the vendor sends them for a fetch: keyed by its columns. */
const toResult = (
    fetch: LiveFetchNode,
    rows: Record<string, unknown>[],
): LiveQueryResult => {
    const columnOf = Object.fromEntries(
        Object.entries(fetch.compiled.fieldIdsByColumn).map(
            ([column, fieldId]) => [fieldId, column],
        ),
    );
    return {
        columns: [],
        rows: rows.map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([fieldId, value]) => {
                    if (!columnOf[fieldId]) {
                        throw new Error(`Fetch has no column for ${fieldId}`);
                    }
                    return [columnOf[fieldId], value];
                }),
            ),
        ),
        hasMoreRows: false,
        bytesRead: null,
    };
};

// Errors by project and release; sessions by environment and release
const ERROR_ROWS = [
    { [ERRORS_PROJECT]: 'web', [ERRORS_RELEASE]: '1.0', [EVENTS]: 10 },
    { [ERRORS_PROJECT]: 'api', [ERRORS_RELEASE]: '1.0', [EVENTS]: 5 },
    { [ERRORS_PROJECT]: 'web', [ERRORS_RELEASE]: '2.0', [EVENTS]: 3 },
    // A release without sessions
    { [ERRORS_PROJECT]: 'web', [ERRORS_RELEASE]: '3.0', [EVENTS]: 1 },
];
const SESSION_ROWS = [
    { [SESSIONS_RELEASE]: '1.0', [SESSIONS]: 100, [SESSION_USERS]: 40 },
    { [SESSIONS_RELEASE]: '2.0', [SESSIONS]: 50, [SESSION_USERS]: 20 },
];

/** Plans the query, answers each fetch with the rows `answer` gives and composes them. */
const runQuery = async (
    query: MetricQuery,
    answer: (fetch: LiveFetchNode) => Record<string, unknown>[],
    explore: Explore = ERRORS,
) => {
    const pipeline = plan(query, explore);
    const fetch = getSingleLiveFetch(pipeline);
    const runFetch = vi.fn(async (dependent: LiveFetchNode) =>
        toResult(dependent, answer(dependent)),
    );
    const composed = await runLivePipeline({
        pipeline,
        resultsByNodeId: {
            [fetch.query.nodeId]: toResult(fetch, answer(fetch)),
        },
        runFetch,
        fields: getItemMap(explore),
        label: 'Sentry',
        maxRows: 999,
    });
    return { pipeline, composed, runFetch };
};

/** Each report's rows at the fetch's grain: summed by the fields it reads. */
const atGrain =
    (base: Record<string, unknown>[], joined: Record<string, unknown>[]) =>
    (fetch: LiveFetchNode) => {
        const fieldIds = Object.values(fetch.compiled.fieldIdsByColumn);
        const rows = fetch.query.nodeId === 'vendor' ? base : joined;
        const dimensions = fieldIds.filter((fieldId) =>
            rows.some((row) => typeof row[fieldId] === 'string'),
        );
        const groups = new Map<string, Record<string, unknown>>();
        rows.forEach((row) => {
            const key = JSON.stringify(dimensions.map((id) => row[id]));
            const group = groups.get(key);
            const values = Object.fromEntries(
                fieldIds.map((id) => [
                    id,
                    dimensions.includes(id)
                        ? row[id]
                        : Number(group?.[id] ?? 0) + Number(row[id] ?? 0),
                ]),
            );
            groups.set(key, values);
        });
        return [...groups.values()];
    };

describe('Reports joins in the composer step', () => {
    it("fetches each report at the query's grain and the key, the joined one for the base report's keys", () => {
        const pipeline = plan(metricQuery());
        const [fetch] = pipeline.fetches;
        const [dependent] = pipeline.dependentFetches ?? [];

        expect(fetch.needsEveryRow).toBe(true);
        expect(Object.values(fetch.compiled.fieldIdsByColumn).sort()).toEqual(
            [ERRORS_RELEASE, EVENTS].sort(),
        );
        expect(dependent).toEqual(
            expect.objectContaining({
                nodeId: 'join_sentry_sessions',
                key: {
                    reads: 'vendor',
                    from: ERRORS_RELEASE,
                    to: SESSIONS_RELEASE,
                },
            }),
        );
        expect(dependent.metricQuery).toEqual(
            expect.objectContaining({
                dimensions: [SESSIONS_RELEASE],
                metrics: [SESSIONS],
                sorts: [],
            }),
        );
        expect(pipeline.compose).toEqual(
            expect.objectContaining({
                kind: 'regroup',
                joins: [
                    {
                        reads: 'join_sentry_sessions',
                        on: { left: ERRORS_RELEASE, right: SESSIONS_RELEASE },
                        type: 'left',
                    },
                ],
                metrics: [
                    { fieldId: EVENTS, combine: 'only' },
                    { fieldId: SESSIONS, combine: 'only' },
                ],
            }),
        );
    });

    it('returns the same totals as each report alone at the grain of the key', async () => {
        const { composed, runFetch } = await runQuery(
            metricQuery(),
            atGrain(ERROR_ROWS, SESSION_ROWS),
        );

        expect(runFetch).toHaveBeenCalledTimes(1);
        expect(composed.rows).toEqual([
            { [ERRORS_RELEASE]: '1.0', [EVENTS]: 15, [SESSIONS]: 100 },
            { [ERRORS_RELEASE]: '2.0', [EVENTS]: 3, [SESSIONS]: 50 },
            { [ERRORS_RELEASE]: '3.0', [EVENTS]: 1, [SESSIONS]: null },
        ]);
    });

    it('looks up the joined report by the keys the base rows hold', async () => {
        const { runFetch } = await runQuery(
            metricQuery(),
            atGrain(ERROR_ROWS, SESSION_ROWS),
        );
        const [[dependent]] = runFetch.mock.calls;

        expect(JSON.stringify(dependent.compiled.query)).toContain('3.0');
    });

    it('sums additive metrics across the key when the query groups by other fields', async () => {
        const query = metricQuery({
            dimensions: [ERRORS_PROJECT],
            sorts: [{ fieldId: ERRORS_PROJECT, descending: false }],
        });
        const { composed, pipeline } = await runQuery(
            query,
            atGrain(ERROR_ROWS, SESSION_ROWS),
        );

        expect(pipeline.compose).toEqual(
            expect.objectContaining({
                metrics: [
                    { fieldId: EVENTS, combine: 'sum' },
                    { fieldId: SESSIONS, combine: 'sum' },
                ],
            }),
        );
        // Each project's errors, and the sessions of the releases it had errors in
        expect(composed.rows).toEqual([
            { [ERRORS_PROJECT]: 'api', [EVENTS]: 5, [SESSIONS]: 100 },
            { [ERRORS_PROJECT]: 'web', [EVENTS]: 14, [SESSIONS]: 150 },
        ]);
    });

    it('refuses a non-additive metric of either report that would be combined across the key', () => {
        expect(() =>
            plan(
                metricQuery({
                    dimensions: [],
                    metrics: [ISSUES, SESSIONS],
                    sorts: [],
                }),
            ),
        ).toThrow("Issues can't be combined across Release");
        expect(() =>
            plan(
                metricQuery({
                    dimensions: [ERRORS_PROJECT],
                    metrics: [SESSION_USERS],
                    sorts: [],
                }),
            ),
        ).toThrow("Users can't be combined across Release");
    });

    it("keeps a non-additive metric's value when the query groups by the key", async () => {
        const { composed } = await runQuery(
            metricQuery({
                metrics: [ISSUES, SESSION_USERS],
                sorts: [{ fieldId: ERRORS_RELEASE, descending: false }],
            }),
            atGrain(
                ERROR_ROWS.map((row) => ({ ...row, [ISSUES]: 2 })),
                SESSION_ROWS,
            ),
        );

        expect(composed.rows).toEqual([
            { [ERRORS_RELEASE]: '1.0', [ISSUES]: 4, [SESSION_USERS]: 40 },
            { [ERRORS_RELEASE]: '2.0', [ISSUES]: 2, [SESSION_USERS]: 20 },
            { [ERRORS_RELEASE]: '3.0', [ISSUES]: 2, [SESSION_USERS]: null },
        ]);
    });

    it("splits a report's rows by the joined report's dimensions", async () => {
        const sessions = [
            {
                ...SESSION_ROWS[0],
                [SESSIONS_ENVIRONMENT]: 'prod',
                [SESSIONS]: 70,
            },
            {
                ...SESSION_ROWS[0],
                [SESSIONS_ENVIRONMENT]: 'beta',
                [SESSIONS]: 30,
            },
        ];
        const { composed, pipeline } = await runQuery(
            metricQuery({
                dimensions: [ERRORS_RELEASE, SESSIONS_ENVIRONMENT],
                sorts: [{ fieldId: SESSIONS, descending: true }],
            }),
            atGrain(ERROR_ROWS.slice(0, 2), sessions),
        );

        expect(pipeline.dependentFetches?.[0].metricQuery.dimensions).toEqual([
            SESSIONS_ENVIRONMENT,
            SESSIONS_RELEASE,
        ]);
        expect(composed.rows).toEqual([
            {
                [ERRORS_RELEASE]: '1.0',
                [SESSIONS_ENVIRONMENT]: 'prod',
                [EVENTS]: 15,
                [SESSIONS]: 70,
            },
            {
                [ERRORS_RELEASE]: '1.0',
                [SESSIONS_ENVIRONMENT]: 'beta',
                [EVENTS]: 15,
                [SESSIONS]: 30,
            },
        ]);
    });

    it('filters each report in its own fetch, dropping rows without a match when the joined one is filtered', async () => {
        const query = metricQuery({
            filters: {
                dimensions: {
                    id: 'filters',
                    and: [
                        {
                            id: 'project',
                            target: { fieldId: ERRORS_PROJECT },
                            operator: FilterOperator.EQUALS,
                            values: ['web'],
                        },
                        {
                            id: 'environment',
                            target: { fieldId: SESSIONS_ENVIRONMENT },
                            operator: FilterOperator.EQUALS,
                            values: ['prod'],
                        },
                    ],
                },
            },
        });
        const pipeline = plan(query);
        const [dependent] = pipeline.dependentFetches ?? [];

        expect(JSON.stringify(pipeline.fetches[0].compiled.query)).toContain(
            'web',
        );
        expect(
            JSON.stringify(pipeline.fetches[0].compiled.query),
        ).not.toContain('prod');
        expect(JSON.stringify(dependent.metricQuery.filters)).toContain('prod');
        expect(pipeline.compose).toEqual(
            expect.objectContaining({
                joins: [expect.objectContaining({ type: 'inner' })],
            }),
        );

        const { composed } = await runQuery(
            query,
            atGrain(
                ERROR_ROWS.filter((row) => row[ERRORS_PROJECT] === 'web'),
                SESSION_ROWS,
            ),
        );
        expect(composed.rows.map((row) => row[ERRORS_RELEASE])).toEqual([
            '1.0',
            '2.0',
        ]);
    });

    it("reads the joined report over the base report's dates", () => {
        const pipeline = plan(
            metricQuery({
                filters: {
                    dimensions: {
                        id: 'filters',
                        and: [
                            {
                                id: 'date',
                                target: { fieldId: ERRORS_DATE },
                                operator: FilterOperator.IN_BETWEEN,
                                values: ['2026-11-01', '2026-11-07'],
                            },
                        ],
                    },
                },
            }),
        );
        const [dependent] = pipeline.dependentFetches ?? [];

        expect(dependent.metricQuery.filters.dimensions).toEqual(
            expect.objectContaining({
                and: [
                    expect.objectContaining({
                        target: { fieldId: 'sentry_sessions_date' },
                        values: ['2026-11-01', '2026-11-07'],
                    }),
                ],
            }),
        );
        // The base date filter keeps the join as it was declared
        expect(pipeline.compose).toEqual(
            expect.objectContaining({
                joins: [expect.objectContaining({ type: 'left' })],
            }),
        );
    });

    it('applies metric filters, sorts and the limit to the joined rows', async () => {
        const { composed } = await runQuery(
            metricQuery({
                metrics: [EVENTS],
                filters: {
                    metrics: {
                        id: 'metrics',
                        and: [
                            {
                                id: 'sessions',
                                target: { fieldId: SESSIONS },
                                operator: FilterOperator.GREATER_THAN,
                                values: [60],
                            },
                        ],
                    },
                },
            }),
            atGrain(ERROR_ROWS, SESSION_ROWS),
        );

        expect(composed.rows).toEqual([
            { [ERRORS_RELEASE]: '1.0', [EVENTS]: 15 },
        ]);
    });

    describe("refuses joined reports composer can't run", () => {
        it('a filter on both reports in an "or" group', () => {
            expect(() =>
                plan(
                    metricQuery({
                        filters: {
                            dimensions: {
                                id: 'filters',
                                or: [
                                    {
                                        id: 'project',
                                        target: { fieldId: ERRORS_PROJECT },
                                        operator: FilterOperator.EQUALS,
                                        values: ['web'],
                                    },
                                    {
                                        id: 'environment',
                                        target: {
                                            fieldId: SESSIONS_ENVIRONMENT,
                                        },
                                        operator: FilterOperator.EQUALS,
                                        values: ['prod'],
                                    },
                                ],
                            },
                        },
                    }),
                ),
            ).toThrow(/can only be combined with "and"/);
        });

        it('an "is null" filter on the joined report', () => {
            expect(() =>
                plan(
                    metricQuery({
                        filters: {
                            dimensions: {
                                id: 'filters',
                                and: [
                                    {
                                        id: 'environment',
                                        target: {
                                            fieldId: SESSIONS_ENVIRONMENT,
                                        },
                                        operator: FilterOperator.NULL,
                                    },
                                ],
                            },
                        },
                    }),
                ),
            ).toThrow(/can't be filtered by "is null"/);
        });

        it("a join on a field the joined report can't be looked up by", () => {
            const explore = errorsOf(
                buildExplores({
                    sql_on: '${sentry_errors.release} = ${sentry_sessions.session_status}',
                }),
            );
            expect(() => plan(metricQuery(), explore)).toThrow(
                /can't be looked up by session_status/,
            );
        });
    });

    it('plans a query that reads only the base report as before, with no lookup', () => {
        const pipeline = plan(metricQuery({ metrics: [EVENTS], sorts: [] }));

        expect(pipeline.dependentFetches).toBeUndefined();
        expect(pipeline.compose.kind).toBe('pass_through');
    });
});
