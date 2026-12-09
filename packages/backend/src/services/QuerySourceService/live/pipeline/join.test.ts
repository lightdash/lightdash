import {
    ApiConnectorType,
    FieldType,
    FilterOperator,
    getItemMap,
    JoinRelationship,
    MetricType,
    ParameterError,
    type CompiledMetric,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { parse, stringify } from 'yaml';
import { buildLiveExplores } from '../explores/build';
import { renderLiveSourceModels } from '../explores/yaml';
import { pylonIntegration } from '../integrations/pylon';
import { connectLiveSource } from '../liveSource.mock';
import { type LiveQueryResult } from '../query/run';
import { type LiveHttpResponse } from '../types';
import { runLivePipeline, type LiveFetchNode } from './pipeline';
import { getSingleLiveFetch, planLiveQuery } from './plan';

// Synthetic fixtures only: never paste rows from a real Pylon workspace here.

const CONNECTION_UUID = '9b0c3f6e-0d0a-4c55-9a26-5e6d4b7c2a11';
const NOW = new Date('2026-11-23T12:00:00Z');
const PYLON_SOURCE = { connector: ApiConnectorType.PYLON } as const;
const STRIPE_SOURCE = { connector: ApiConnectorType.STRIPE } as const;

const explores = (
    source: typeof PYLON_SOURCE | typeof STRIPE_SOURCE,
    sourceName: string,
) =>
    buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName,
        name: sourceName,
        apiSource: source,
    });

const byName = (list: Explore[], name: string) => {
    const explore = list.find((item) => item.name === name);
    if (!explore) throw new Error(`No explore ${name}`);
    return explore;
};

const PYLON = explores(PYLON_SOURCE, 'pylon');
const STRIPE = explores(STRIPE_SOURCE, 'stripe');

type RowMetric = { name: string; type: MetricType; reads: string };

/** A table's metrics typed as SQL functions over its columns, as a Records model declares them. */
const withRowMetrics = (explore: Explore, metrics: RowMetric[]): Explore => {
    const table = explore.tables[explore.baseTable];
    const toMetric = ({ name, type, reads }: RowMetric) => {
        const { label, ...dimension } = table.dimensions[reads];
        return {
            ...dimension,
            fieldType: FieldType.METRIC,
            name,
            label: name,
            type,
        } as unknown as CompiledMetric;
    };
    const fieldId = (name: string) => `${explore.baseTable}_${name}`;
    return {
        ...explore,
        tables: {
            [explore.baseTable]: {
                ...table,
                metrics: Object.fromEntries(
                    metrics.map((metric) => [metric.name, toMetric(metric)]),
                ),
            },
        },
        apiSource: explore.apiSource && {
            ...explore.apiSource,
            fields: {
                ...explore.apiSource.fields,
                ...Object.fromEntries(
                    metrics.map(({ name, reads }) => [
                        fieldId(name),
                        explore.apiSource!.fields[fieldId(reads)],
                    ]),
                ),
            },
        },
    };
};

/** A hand-built two-table live explore: `joined` joined onto `base` by `sqlOn`. */
const withJoin = (
    base: Explore,
    joined: Explore,
    join: Partial<Explore['joinedTables'][number]> = {},
): Explore => ({
    ...base,
    tables: {
        ...base.tables,
        [joined.baseTable]: joined.tables[joined.baseTable],
    },
    joinedTables: [
        {
            table: joined.baseTable,
            sqlOn: `\${${base.baseTable}.account_id} = \${${joined.baseTable}.id}`,
            compiledSqlOn: '',
            type: 'left',
            ...join,
        },
    ],
    apiSource: base.apiSource && {
        ...base.apiSource,
        fields: { ...base.apiSource.fields, ...joined.apiSource?.fields },
    },
});

const ISSUES = withRowMetrics(byName(PYLON, 'pylon_issues'), [
    { name: 'issues', type: MetricType.COUNT, reads: 'number' },
    { name: 'total_touches', type: MetricType.SUM, reads: 'touches' },
]);
const ACCOUNTS = withRowMetrics(byName(PYLON, 'pylon_accounts'), [
    { name: 'accounts', type: MetricType.COUNT_DISTINCT, reads: 'id' },
]);
const ISSUES_WITH_ACCOUNTS = withJoin(ISSUES, ACCOUNTS);

const issue = (
    number: number,
    account: string | null,
    touches: number,
): Record<string, unknown> => ({
    id: `issue-${number}`,
    number,
    title: `Issue ${number}`,
    link: `https://app.usepylon.com/issues?issueNumber=${number}`,
    body_html: '<p>Synthetic</p>',
    state: 'new',
    type: 'conversation',
    source: 'slack',
    is_issue_group: false,
    account: account ? { id: account } : null,
    assignee: null,
    requester: null,
    team: null,
    tags: [],
    created_at: '2026-11-01T09:30:00Z',
    updated_at: '2026-11-02T10:00:00Z',
    number_of_touches: touches,
});

const page = (data: unknown[], cursor?: string): LiveHttpResponse => ({
    status: 200,
    headers: {},
    body: {
        data,
        pagination: { cursor: cursor ?? '', has_next_page: !!cursor },
        request_id: 'request',
    },
});

const account = (id: string, name: string) => ({
    id,
    name,
    type: 'customer',
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
    is_disabled: false,
    logo_url: '',
    latest_customer_activity_time: '',
    latest_vendor_activity_time: '',
});

const ISSUE_PAGE = page([
    issue(1, 'acc-1', 3),
    issue(2, 'acc-1', 1),
    issue(3, 'acc-2', 5),
    // An account the lookup doesn't find, and an issue without one
    issue(4, 'acc-9', 2),
    issue(5, null, 4),
]);
const ACCOUNT_PAGE = page([
    account('acc-1', 'Acme'),
    account('acc-2', 'Globex'),
]);

const field = (table: Explore, name: string) => `${table.baseTable}_${name}`;

const metricQuery = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: ISSUES_WITH_ACCOUNTS.name,
    dimensions: [field(ACCOUNTS, 'name')],
    metrics: [
        field(ISSUES, 'issues'),
        field(ISSUES, 'total_touches'),
        field(ACCOUNTS, 'accounts'),
    ],
    filters: {},
    sorts: [{ fieldId: field(ISSUES, 'total_touches'), descending: true }],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

const plan = (query: MetricQuery, explore: Explore = ISSUES_WITH_ACCOUNTS) =>
    planLiveQuery({ explore, metricQuery: query, timezone: 'UTC', now: NOW });

/** Plans the query, runs its fetches on Pylon in order and runs the local step. */
const runQuery = async (
    query: MetricQuery,
    responses: LiveHttpResponse[] = [ISSUE_PAGE, ACCOUNT_PAGE],
    explore: Explore = ISSUES_WITH_ACCOUNTS,
) => {
    const send = vi.fn();
    responses.forEach((response) => send.mockResolvedValueOnce(response));
    const source = connectLiveSource(pylonIntegration, PYLON_SOURCE, send);
    const pipeline = plan(query, explore);
    const run = (fetch: LiveFetchNode) =>
        source.run({
            query: fetch.query.payload.query,
            limit: fetch.query.limit!,
        });
    const fetch = getSingleLiveFetch(pipeline);
    return {
        send,
        pipeline,
        result: await runLivePipeline({
            pipeline,
            resultsByNodeId: { [fetch.query.nodeId]: await run(fetch) },
            runFetch: run,
            fields: getItemMap(explore),
            label: 'Pylon',
            maxRows: 9_999,
        }),
    };
};

/** The JSON body of the `index`th call to Pylon. */
const sentBody = (send: ReturnType<typeof vi.fn>, index: number) =>
    send.mock.calls[index][0].body as Record<string, unknown>;

describe('Records joins in the local step', () => {
    it('fetches the base table, then the joined table by the base keys, with no metrics and every row', () => {
        const pipeline = plan(metricQuery());
        const [fetch] = pipeline.fetches;
        const [dependent] = pipeline.dependentFetches ?? [];

        expect(fetch.needsEveryRow).toBe(true);
        expect(Object.values(fetch.compiled.fieldIdsByColumn).sort()).toEqual(
            [
                field(ISSUES, 'account_id'),
                field(ISSUES, 'number'),
                field(ISSUES, 'touches'),
            ].sort(),
        );
        expect(dependent).toEqual(
            expect.objectContaining({
                nodeId: 'join_pylon_accounts',
                title: 'Accounts',
                key: {
                    reads: fetch.query.nodeId,
                    from: field(ISSUES, 'account_id'),
                    to: field(ACCOUNTS, 'id'),
                },
            }),
        );
        expect(dependent.metricQuery).toEqual(
            expect.objectContaining({
                dimensions: [field(ACCOUNTS, 'name'), field(ACCOUNTS, 'id')],
                metrics: [],
                sorts: [],
            }),
        );
        expect(pipeline.local).toEqual(
            expect.objectContaining({
                kind: 'regroup',
                joins: [
                    {
                        reads: 'join_pylon_accounts',
                        on: {
                            left: field(ISSUES, 'account_id'),
                            right: field(ACCOUNTS, 'id'),
                        },
                        type: 'left',
                    },
                ],
            }),
        );
    });

    it('returns joined totals: each issue counts once under its account, unmatched issues under no account', async () => {
        const { result, send } = await runQuery(metricQuery());

        expect(send).toHaveBeenCalledTimes(2);
        // The accounts the issues name, whenever they were created: the
        // issues' default date range stays on the issues
        expect(sentBody(send, 1).filter).toEqual({
            field: 'account_id',
            operator: 'in',
            values: ['acc-1', 'acc-2', 'acc-9'],
        });
        expect(result.rows).toEqual([
            {
                [field(ACCOUNTS, 'name')]: null,
                [field(ISSUES, 'issues')]: 2,
                [field(ISSUES, 'total_touches')]: 6,
                [field(ACCOUNTS, 'accounts')]: 0,
            },
            {
                [field(ACCOUNTS, 'name')]: 'Globex',
                [field(ISSUES, 'issues')]: 1,
                [field(ISSUES, 'total_touches')]: 5,
                [field(ACCOUNTS, 'accounts')]: 1,
            },
            {
                [field(ACCOUNTS, 'name')]: 'Acme',
                [field(ISSUES, 'issues')]: 2,
                [field(ISSUES, 'total_touches')]: 4,
                [field(ACCOUNTS, 'accounts')]: 1,
            },
        ]);
    });

    it('drops issues without a matching account on an inner join', async () => {
        const { result } = await runQuery(
            metricQuery(),
            undefined,
            withJoin(ISSUES, ACCOUNTS, { type: 'inner' }),
        );

        expect(result.rows.map((row) => row[field(ACCOUNTS, 'name')])).toEqual([
            'Globex',
            'Acme',
        ]);
    });

    it('filters on the joined table after the join, as SQL WHERE does', async () => {
        const { result, send } = await runQuery(
            metricQuery({
                dimensions: [],
                metrics: [field(ISSUES, 'issues')],
                sorts: [],
                filters: {
                    dimensions: {
                        id: 'filters',
                        and: [
                            {
                                id: 'name',
                                target: { fieldId: field(ACCOUNTS, 'name') },
                                operator: FilterOperator.EQUALS,
                                values: ['Globex'],
                            },
                        ],
                    },
                },
            }),
        );

        // Only the key filters the lookup: issues without an account are
        // dropped by the filter, not kept by the left join
        expect(JSON.stringify(sentBody(send, 1))).not.toContain('Globex');
        expect(result.rows).toEqual([{ [field(ISSUES, 'issues')]: 1 }]);
    });

    it('makes no lookup when no base record has a key', async () => {
        const { result, send } = await runQuery(metricQuery(), [
            page([issue(5, null, 4)]),
        ]);

        expect(send).toHaveBeenCalledTimes(1);
        expect(result.rows).toEqual([
            {
                [field(ACCOUNTS, 'name')]: null,
                [field(ISSUES, 'issues')]: 1,
                [field(ISSUES, 'total_touches')]: 4,
                [field(ACCOUNTS, 'accounts')]: 0,
            },
        ]);
    });

    it('refuses when the joined fetch is cut short, naming it', async () => {
        const pipeline = plan(metricQuery());
        const fetch = getSingleLiveFetch(pipeline);
        const base: LiveQueryResult = {
            columns: [],
            rows: [{ number: 1, account_id: 'acc-1', touches: 3 }],
            hasMoreRows: false,
            bytesRead: null,
        };
        const cutShort: LiveQueryResult = {
            columns: [],
            rows: [{ id: 'acc-1', name: 'Acme' }],
            hasMoreRows: true,
            bytesRead: null,
        };

        await expect(
            runLivePipeline({
                pipeline,
                resultsByNodeId: { [fetch.query.nodeId]: base },
                runFetch: async () => cutShort,
                fields: getItemMap(ISSUES_WITH_ACCOUNTS),
                label: 'Pylon',
                maxRows: 9_999,
            }),
        ).rejects.toThrow(
            /"Accounts" was cut off\. Filter by .+ to narrow it\.$/,
        );
    });

    it('plans a query that reads only the base table as before, with no lookup', () => {
        const pipeline = plan(
            metricQuery({
                dimensions: [field(ISSUES, 'state')],
                metrics: [field(ISSUES, 'issues')],
                sorts: [],
            }),
        );

        expect(pipeline.dependentFetches).toBeUndefined();
        expect(pipeline.local).not.toHaveProperty('joins');
    });

    describe("refuses joins the local step can't run", () => {
        const refusal = (explore: Explore, query = metricQuery()) => {
            try {
                plan(query, explore);
            } catch (error) {
                return error;
            }
            return null;
        };

        it.each([
            [
                'a condition other than one field equal to another',
                withJoin(ISSUES, ACCOUNTS, {
                    sqlOn: '${pylon_issues.account_id} LIKE ${pylon_accounts.id}',
                }),
            ],
            [
                'a join that repeats base rows',
                withJoin(ISSUES, ACCOUNTS, {
                    relationship: JoinRelationship.ONE_TO_MANY,
                }),
            ],
            ['a full join', withJoin(ISSUES, ACCOUNTS, { type: 'full' })],
            [
                "a key the joined table can't be looked up by",
                withJoin(ISSUES, ACCOUNTS, {
                    sqlOn: '${pylon_issues.account_id} = ${pylon_accounts.owner_email}',
                }),
            ],
        ])('%s', (_, explore) => {
            const error = refusal(explore);
            expect(error).toBeInstanceOf(ParameterError);
            expect((error as ParameterError).data).toEqual(
                expect.objectContaining({
                    liveSourceErrorCode: 'live_source.refused.join',
                }),
            );
        });

        it('a joined-table filter in an "or" group', () => {
            const error = refusal(
                ISSUES_WITH_ACCOUNTS,
                metricQuery({
                    filters: {
                        dimensions: {
                            id: 'filters',
                            or: [
                                {
                                    id: 'name',
                                    target: {
                                        fieldId: field(ACCOUNTS, 'name'),
                                    },
                                    operator: FilterOperator.EQUALS,
                                    values: ['Acme'],
                                },
                                {
                                    id: 'state',
                                    target: { fieldId: field(ISSUES, 'state') },
                                    operator: FilterOperator.EQUALS,
                                    values: ['new'],
                                },
                            ],
                        },
                    },
                }),
            );
            expect((error as ParameterError).message).toMatch(/"and"/);
        });

        it("Stripe customers, which search can't look up by ID", () => {
            const charges = withRowMetrics(byName(STRIPE, 'stripe_charges'), [
                { name: 'total', type: MetricType.SUM, reads: 'amount' },
            ]);
            const customers = byName(STRIPE, 'stripe_customers');
            const error = refusal(
                withJoin(charges, customers, {
                    sqlOn: '${stripe_charges.customer_id} = ${stripe_customers.customer_id}',
                }),
                {
                    ...metricQuery(),
                    exploreName: charges.name,
                    dimensions: [field(customers, 'country')],
                    metrics: [field(charges, 'total')],
                    sorts: [],
                },
            );
            expect((error as ParameterError).message).toBe(
                "Customers can't be joined on this live source: it can't be looked up by customer_id.",
            );
        });
    });
});

describe('filters Pylon applies only on our side', () => {
    const withFirstResponse = (number: number, minutes: number | null) => ({
        ...issue(number, 'acc-1', 1),
        first_response_time: minutes === null ? null : '2026-11-01T10:00:00Z',
        first_response_seconds: (minutes ?? 0) * 60,
    });

    it('counts only the issues a first response filter keeps, when the local step computes the count', async () => {
        const { pipeline, result } = await runQuery(
            {
                exploreName: ISSUES.name,
                dimensions: [],
                metrics: [field(ISSUES, 'issues')],
                filters: {
                    dimensions: {
                        id: 'filters',
                        and: [
                            {
                                id: 'first-response',
                                target: {
                                    fieldId: field(
                                        ISSUES,
                                        'first_response_minutes',
                                    ),
                                },
                                operator: FilterOperator.GREATER_THAN,
                                values: [60],
                            },
                        ],
                    },
                },
                sorts: [],
                limit: 100,
                tableCalculations: [],
            },
            [
                page([
                    withFirstResponse(1, 30),
                    withFirstResponse(2, 90),
                    withFirstResponse(3, null),
                    withFirstResponse(4, 120),
                ]),
            ],
            ISSUES,
        );

        expect(pipeline.local).toMatchObject({
            kind: 'regroup',
            where: [
                {
                    fieldId: field(ISSUES, 'first_response_minutes'),
                    operator: FilterOperator.GREATER_THAN,
                },
            ],
        });
        expect(result.rows).toEqual([{ [field(ISSUES, 'issues')]: 2 }]);
    });
});

describe('joins declared in live source YAML', () => {
    const sourceName = 'pylon';
    const state = { scan: null, fields: {}, explores: {}, aiHint: null };
    const files = renderLiveSourceModels({
        connector: PYLON_SOURCE.connector,
        sourceName,
        state,
    });
    const fileOf = (model: string) => {
        const file = files.find((each) => each.model === model);
        if (!file) throw new Error(`No ${model} model`);
        return file;
    };
    /** The generated model with metrics over its dimensions' columns. */
    const withMetrics = (
        model: string,
        metrics: Record<string, { type: string; reads: string }>,
        extra: Record<string, unknown> = {},
    ) => {
        const parsed = parse(fileOf(model).yaml);
        const sqlOf = (name: string) =>
            parsed.dimensions.find(
                (dimension: { name: string }) => dimension.name === name,
            ).sql;
        return stringify({
            ...parsed,
            ...extra,
            metrics: Object.fromEntries(
                Object.entries(metrics).map(([name, { type, reads }]) => [
                    name,
                    { type, sql: sqlOf(reads) },
                ]),
            ),
        });
    };
    const fromYaml = buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName,
        name: sourceName,
        apiSource: PYLON_SOURCE,
        state,
        storedModels: {
            issues: {
                lastEdit: null,
                yaml: withMetrics(
                    'issues',
                    {
                        issues: { type: 'count', reads: 'number' },
                        total_touches: { type: 'sum', reads: 'touches' },
                    },
                    {
                        joins: [
                            {
                                join: 'pylon_accounts',
                                sql_on: '${pylon_issues.account_id} = ${pylon_accounts.id}',
                                type: 'left',
                                relationship: 'many-to-one',
                            },
                        ],
                    },
                ),
            },
            accounts: {
                lastEdit: null,
                yaml: withMetrics('accounts', {
                    accounts: { type: 'count_distinct', reads: 'id' },
                }),
            },
        },
    });
    const ISSUES_FROM_YAML = byName(fromYaml, 'pylon_issues');

    it('builds the joined model as a joined table, with its field rules', () => {
        expect(ISSUES_FROM_YAML.joinedTables).toEqual([
            expect.objectContaining({
                table: 'pylon_accounts',
                sqlOn: '${pylon_issues.account_id} = ${pylon_accounts.id}',
                type: 'left',
                relationship: JoinRelationship.MANY_TO_ONE,
            }),
        ]);
        expect(Object.keys(ISSUES_FROM_YAML.tables).sort()).toEqual([
            'pylon_accounts',
            'pylon_issues',
        ]);
        expect(
            ISSUES_FROM_YAML.apiSource?.fields[field(ACCOUNTS, 'name')],
        ).toBeDefined();
    });

    it('returns the same joined rows as the same join built by hand', async () => {
        const query = metricQuery({ exploreName: ISSUES_FROM_YAML.name });
        const [byYaml, byHand] = [
            await runQuery(query, undefined, ISSUES_FROM_YAML),
            await runQuery(query),
        ];

        expect(byYaml.result.rows.length).toBeGreaterThan(0);
        expect(byYaml.result).toEqual(byHand.result);
    });

    it('computes custom fields of both tables over the joined rows', async () => {
        const accounts = parse(fileOf('accounts').yaml);
        const withCustom = buildLiveExplores({
            connectionUuid: CONNECTION_UUID,
            sourceName,
            name: sourceName,
            apiSource: PYLON_SOURCE,
            state,
            storedModels: {
                issues: {
                    lastEdit: null,
                    yaml: stringify({
                        ...parse(
                            withMetrics(
                                'issues',
                                {},
                                {
                                    joins: [
                                        {
                                            join: 'pylon_accounts',
                                            sql_on: '${pylon_issues.account_id} = ${pylon_accounts.id}',
                                        },
                                    ],
                                },
                            ),
                        ),
                        metrics: {
                            doubled_touches: {
                                type: 'sum',
                                sql: '${touches} * 2',
                            },
                        },
                    }),
                },
                accounts: {
                    lastEdit: null,
                    yaml: stringify({
                        ...accounts,
                        dimensions: [
                            ...accounts.dimensions,
                            {
                                name: 'shouted_name',
                                type: 'string',
                                sql: 'upper(${name})',
                            },
                        ],
                    }),
                },
            },
        });
        const explore = byName(withCustom, 'pylon_issues');
        const { result, pipeline } = await runQuery(
            metricQuery({
                exploreName: explore.name,
                dimensions: [field(ACCOUNTS, 'shouted_name')],
                metrics: [field(ISSUES, 'doubled_touches')],
                sorts: [],
            }),
            undefined,
            explore,
        );

        expect(pipeline.local).toEqual(
            expect.objectContaining({
                kind: 'regroup',
                joins: [expect.objectContaining({ type: 'left' })],
            }),
        );
        // Groups in the order their first issue came: no account last
        expect(result.rows).toEqual([
            {
                [field(ACCOUNTS, 'shouted_name')]: 'ACME',
                [field(ISSUES, 'doubled_touches')]: 8,
            },
            {
                [field(ACCOUNTS, 'shouted_name')]: 'GLOBEX',
                [field(ISSUES, 'doubled_touches')]: 10,
            },
            {
                [field(ACCOUNTS, 'shouted_name')]: null,
                [field(ISSUES, 'doubled_touches')]: 12,
            },
        ]);
    });
});
