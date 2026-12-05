import {
    ApiConnectorType,
    FilterOperator,
    getDefaultExplorePrefix,
    getItemMap,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { vi } from 'vitest';
import { buildLiveExplores, translateLiveComposedSql } from '../explores/build';
import { assertLiveQuery } from '../explores/definition';
import {
    getLiveFieldEditKey,
    type LiveSourceFieldEdits,
} from '../explores/fields';
import { answerBy, LIVE_SOURCES } from '../explores/liveSources.fixtures';
import { getLiveSourceModels } from '../explores/source';
import { renderLiveSourceModels } from '../explores/yaml';
import { SALESFORCE_MAX_RECORD_ROWS } from '../integrations/salesforce/api';
import {
    salesforceRequestSchema,
    toSoql,
} from '../integrations/salesforce/soql';
import { stripeIntegration } from '../integrations/stripe';
import { STRIPE_MAX_ROWS } from '../integrations/stripe/api';
import { connectLiveSource } from '../liveSource.mock';
import { getLiveIntegration } from '../registry';
import { type LiveHttpResponse } from '../types';
import { checkLiveLocalSql } from './check';
import { runLivePipeline } from './pipeline';
import { getSingleLiveFetch, planLiveQuery } from './plan';

const CONNECTION_UUID = '5d1b7c4e-2a0f-4b8e-9f3d-6c2e1a7b9d40';
const NOW = new Date('2026-11-23T12:00:00Z');

/** Adds YAML under a model's `dimensions:` and `metrics:` keys. */
const addFields = (
    yaml: string,
    {
        dimensions = '',
        metrics = '',
    }: { dimensions?: string; metrics?: string },
) =>
    yaml
        .replace(/\ndimensions:\n/, `\ndimensions:\n${dimensions}`)
        .replace(/\nmetrics:\n/, `\nmetrics:\n${metrics}`);

const plan = (explore: Explore, metricQuery: MetricQuery) =>
    planLiveQuery({ explore, metricQuery, timezone: 'UTC', now: NOW });

const query = (
    explore: Explore,
    overrides: Partial<MetricQuery>,
): MetricQuery => ({
    exploreName: explore.name,
    dimensions: [],
    metrics: [],
    filters: {},
    sorts: [],
    limit: 100,
    tableCalculations: [],
    ...overrides,
});

describe('custom fields from stored YAML on a Records source', () => {
    const sourceName = 'stripe';
    const apiSource = { connector: ApiConnectorType.STRIPE } as const;
    const state = { scan: null, fields: {}, explores: {}, aiHint: null };
    const [file] = renderLiveSourceModels({
        connector: apiSource.connector,
        sourceName,
        state,
    });
    const [CHARGES] = buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName,
        name: 'Stripe',
        apiSource,
        state,
        storedModels: {
            [file.model]: {
                lastEdit: null,
                yaml: addFields(file.yaml, {
                    dimensions: [
                        '  - name: amount_band',
                        '    type: string',
                        "    sql: CASE WHEN ${TABLE}.amount >= 20 THEN 'large' ELSE 'small' END",
                        '',
                    ].join('\n'),
                    metrics: [
                        '  charges:',
                        '    type: count',
                        '    sql: ${TABLE}.id',
                        '  doubled_amount:',
                        '    type: sum',
                        '    sql: ${TABLE}.amount * 2',
                        '  average_charge:',
                        '    type: number',
                        '    sql: ${doubled_amount} / NULLIF(${charges}, 0) / 2',
                        '',
                    ].join('\n'),
                }),
            },
        },
    });
    const field = (name: string) => `${CHARGES.name}_${name}`;

    const charge = (id: number, status: string, amount: number) => ({
        id: `ch_${id}`,
        object: 'charge',
        amount,
        currency: 'usd',
        status,
        created: 1795000000 + id,
    });
    const CHARGE_LIST: LiveHttpResponse = {
        status: 200,
        headers: {},
        body: {
            object: 'list',
            has_more: false,
            data: [
                charge(1, 'succeeded', 5000),
                charge(2, 'succeeded', 2500),
                charge(3, 'succeeded', 1000),
                charge(4, 'failed', 700),
            ],
        },
    };

    const run = async (metricQuery: MetricQuery) => {
        const source = connectLiveSource(
            stripeIntegration,
            apiSource,
            vi.fn().mockResolvedValue(CHARGE_LIST),
        );
        assertLiveQuery(CHARGES, metricQuery);
        const pipeline = plan(CHARGES, metricQuery);
        const fetch = getSingleLiveFetch(pipeline);
        const result = await source.run({
            query: fetch.query.payload.query,
            limit: fetch.query.limit!,
        });
        return {
            pipeline,
            rows: await runLivePipeline({
                pipeline,
                resultsByNodeId: { [fetch.query.nodeId]: result },
                runFetch: () => {
                    throw new Error('No dependent fetch');
                },
                fields: getItemMap(CHARGES),
                label: 'Stripe',
                maxRows: STRIPE_MAX_ROWS,
            }),
        };
    };

    it('builds the custom fields as local, reading columns through fields', () => {
        const rules = CHARGES.apiSource!.fields;
        expect(rules[field('amount_band')].local?.sql).toBe(
            "CASE WHEN ${amount} >= 20 THEN 'large' ELSE 'small' END",
        );
        // A Records metric of a SQL function over a column stays the vendor's
        expect(rules[field('charges')].local).toBeUndefined();
        expect(rules[field('average_charge')].local?.sql).toBe(
            '${doubled_amount} / NULLIF(${charges}, 0) / 2',
        );
    });

    it('passes the save-time check, metrics of metrics included', async () => {
        await expect(checkLiveLocalSql(CHARGES)).resolves.toBeUndefined();
    });

    it('groups records by a custom dimension and computes custom metrics', async () => {
        const { pipeline, rows } = await run(
            query(CHARGES, {
                dimensions: [field('amount_band')],
                metrics: [
                    field('charges'),
                    field('doubled_amount'),
                    field('average_charge'),
                ],
                sorts: [{ fieldId: field('doubled_amount'), descending: true }],
            }),
        );

        expect(
            Object.values(
                getSingleLiveFetch(pipeline).compiled.fieldIdsByColumn,
            ).sort(),
        ).toEqual([field('amount'), field('charge_id')].sort());
        expect(rows.rows).toEqual([
            {
                [field('amount_band')]: 'large',
                [field('charges')]: 2,
                [field('doubled_amount')]: 150,
                [field('average_charge')]: 37.5,
            },
            {
                [field('amount_band')]: 'small',
                [field('charges')]: 2,
                [field('doubled_amount')]: 34,
                [field('average_charge')]: 8.5,
            },
        ]);
        expect(rows.columns[field('amount_band')]?.type).toBe('string');
        expect(rows.columns[field('average_charge')]?.type).toBe('number');
    });

    it('sorts by a metric computed from other metrics, after computing it', async () => {
        const { rows } = await run(
            query(CHARGES, {
                dimensions: [field('status')],
                metrics: [field('average_charge')],
                sorts: [
                    { fieldId: field('average_charge'), descending: false },
                ],
                limit: 1,
            }),
        );
        expect(rows.rows).toEqual([
            {
                [field('status')]: 'failed',
                [field('average_charge')]: 7,
            },
        ]);
    });

    it("refuses the vendor's search total with custom fields", () => {
        expect(() =>
            plan(
                CHARGES,
                query(CHARGES, {
                    dimensions: [field('amount_band')],
                    metrics: [field('count')],
                }),
            ),
        ).toThrow(/Count can't be queried with custom fields/);
    });

    it('refuses filters on custom fields', () => {
        expect(() =>
            assertLiveQuery(
                CHARGES,
                query(CHARGES, {
                    dimensions: [field('amount_band')],
                    filters: {
                        dimensions: {
                            id: 'filters',
                            and: [
                                {
                                    id: 'band',
                                    target: { fieldId: field('amount_band') },
                                    operator: FilterOperator.EQUALS,
                                    values: ['large'],
                                },
                            ],
                        },
                    },
                }),
            ),
        ).toThrow();
    });
});

describe('custom fields from stored YAML on a Reports source', async () => {
    const source = LIVE_SOURCES.find(({ name }) => name === 'Google Analytics');
    if (!source) throw new Error('No Google Analytics fixture');
    const { connector } = source.apiSource;
    const sourceName = getDefaultExplorePrefix(connector, source.name);
    const metadata = await connectLiveSource(
        getLiveIntegration(connector),
        source.apiSource,
        answerBy(source.answers),
    ).scan();
    const scan = { at: '2026-01-01T00:00:00Z', metadata };
    const fields: LiveSourceFieldEdits = Object.fromEntries(
        getLiveSourceModels(connector, { scan }).flatMap(
            ({ editModel, definition }) =>
                [...definition.dimensions, ...definition.metrics].map(
                    (each) => [
                        getLiveFieldEditKey(editModel, each.name),
                        { inUse: true, lastEdit: null },
                    ],
                ),
        ),
    );
    const state = { scan, fields, explores: {}, aiHint: null };
    const [file] = renderLiveSourceModels({ connector, sourceName, state });
    const [REPORT] = buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName,
        name: source.name,
        apiSource: source.apiSource,
        state,
        storedModels: {
            [file.model]: {
                lastEdit: null,
                yaml: addFields(file.yaml, {
                    dimensions: [
                        '  - name: region',
                        '    type: string',
                        "    sql: CASE WHEN ${TABLE}.country IN ('US', 'CA') THEN 'North America' ELSE 'Elsewhere' END",
                        '',
                    ].join('\n'),
                    metrics: [
                        '  views_per_event:',
                        '    type: number',
                        '    sql: ${screen_page_views} / NULLIF(${event_count}, 0)',
                        '  busiest_row:',
                        '    type: max',
                        '    sql: ${TABLE}.event_count',
                        '',
                    ].join('\n'),
                }),
            },
        },
    });
    const field = (name: string) => `${REPORT.name}_${name}`;

    const VENDOR_ROWS = [
        { country: 'US', events: 100, views: 50, sessions: 9 },
        { country: 'CA', events: 20, views: 30, sessions: 4 },
        { country: 'FR', events: 40, views: 10, sessions: 7 },
    ];

    const run = (metricQuery: MetricQuery) => {
        assertLiveQuery(REPORT, metricQuery);
        const pipeline = plan(REPORT, metricQuery);
        const fetch = getSingleLiveFetch(pipeline);
        const byFieldId: Record<string, keyof (typeof VENDOR_ROWS)[number]> = {
            [field('country')]: 'country',
            [field('event_count')]: 'events',
            [field('screen_page_views')]: 'views',
            [field('sessions')]: 'sessions',
        };
        const rows = VENDOR_ROWS.map((row) =>
            Object.fromEntries(
                Object.entries(fetch.compiled.fieldIdsByColumn).map(
                    ([column, fieldId]) => [column, row[byFieldId[fieldId]]],
                ),
            ),
        );
        return runLivePipeline({
            pipeline,
            resultsByNodeId: {
                [fetch.query.nodeId]: {
                    columns: [],
                    rows,
                    hasMoreRows: false,
                    bytesRead: null,
                },
            },
            runFetch: () => {
                throw new Error('No dependent fetch');
            },
            fields: getItemMap(REPORT),
            label: source.name,
            maxRows: 10_000,
        });
    };

    it('fetches at the grain of what custom fields read, and regroups by the custom dimension', async () => {
        const result = await run(
            query(REPORT, {
                dimensions: [field('region')],
                metrics: [
                    field('event_count'),
                    field('views_per_event'),
                    field('busiest_row'),
                ],
                sorts: [{ fieldId: field('event_count'), descending: true }],
            }),
        );

        expect(result.rows).toEqual([
            {
                [field('region')]: 'North America',
                [field('event_count')]: 120,
                [field('views_per_event')]: 80 / 120,
                [field('busiest_row')]: 100,
            },
            {
                [field('region')]: 'Elsewhere',
                [field('event_count')]: 40,
                [field('views_per_event')]: 0.25,
                [field('busiest_row')]: 40,
            },
        ]);
    });

    it("refuses a metric that can't be combined across what the custom dimension reads", () => {
        expect(() =>
            plan(
                REPORT,
                query(REPORT, {
                    dimensions: [field('region')],
                    metrics: [field('sessions')],
                }),
            ),
        ).toThrow(/Sessions can't be combined across Country/);
    });

    it('keeps the vendor value when the query groups by every dimension it read', async () => {
        const result = await run(
            query(REPORT, {
                dimensions: [field('country'), field('region')],
                metrics: [field('sessions')],
                sorts: [{ fieldId: field('country'), descending: false }],
            }),
        );
        expect(result.rows).toEqual([
            {
                [field('country')]: 'CA',
                [field('region')]: 'North America',
                [field('sessions')]: 4,
            },
            {
                [field('country')]: 'FR',
                [field('region')]: 'Elsewhere',
                [field('sessions')]: 7,
            },
            {
                [field('country')]: 'US',
                [field('region')]: 'North America',
                [field('sessions')]: 9,
            },
        ]);
    });

    it('refuses custom SQL DuckDB can not run, naming the field', async () => {
        const broken: Explore = {
            ...REPORT,
            apiSource: {
                ...REPORT.apiSource!,
                fields: {
                    ...REPORT.apiSource!.fields,
                    [field('region')]: {
                        ...REPORT.apiSource!.fields[field('region')],
                        local: { sql: 'NOT_A_FUNCTION(${country})' },
                    },
                },
            },
        };
        const metricQuery = query(broken, {
            dimensions: [field('region')],
            metrics: [field('event_count')],
        });
        const pipeline = plan(broken, metricQuery);
        const fetch = getSingleLiveFetch(pipeline);
        await expect(
            runLivePipeline({
                pipeline,
                resultsByNodeId: {
                    [fetch.query.nodeId]: {
                        columns: [],
                        rows: [],
                        hasMoreRows: false,
                        bytesRead: null,
                    },
                },
                runFetch: () => {
                    throw new Error('No dependent fetch');
                },
                fields: getItemMap(broken),
                label: source.name,
                maxRows: 10_000,
            }),
        ).rejects.toThrow(
            /Region can't be computed from this live source's rows/,
        );
    });

    it('checks every custom field when the YAML is saved, naming one DuckDB can not run', async () => {
        await expect(checkLiveLocalSql(REPORT)).resolves.toBeUndefined();
        await expect(
            checkLiveLocalSql({
                ...REPORT,
                apiSource: {
                    ...REPORT.apiSource!,
                    fields: {
                        ...REPORT.apiSource!.fields,
                        [field('region')]: {
                            ...REPORT.apiSource!.fields[field('region')],
                            local: { sql: 'NOT_A_FUNCTION(${country})' },
                        },
                    },
                },
            }),
        ).rejects.toThrow(/^Region can't be computed/);
    });
});

describe('custom fields from stored YAML on a SQL source', async () => {
    const source = LIVE_SOURCES.find(({ name }) => name === 'PostHog');
    if (!source) throw new Error('No PostHog fixture');
    const { connector } = source.apiSource;
    const sourceName = getDefaultExplorePrefix(connector, source.name);
    const state = { scan: null, fields: {}, explores: {}, aiHint: null };
    const [file] = renderLiveSourceModels({ connector, sourceName, state });
    /** Builds the explores as a refresh does: LQL translated to HogQL first. */
    const build = async (yaml: string) => {
        const args = {
            connectionUuid: CONNECTION_UUID,
            sourceName,
            name: source.name,
            apiSource: source.apiSource,
            state,
            storedModels: { [file.model]: { lastEdit: null, yaml } },
        };
        return buildLiveExplores({
            ...args,
            vendorSql: await translateLiveComposedSql(buildLiveExplores(args)),
        });
    };
    const [EVENTS] = await build(
        addFields(file.yaml, {
            dimensions: [
                '  - name: section',
                '    type: string',
                "    sql: split_part(${TABLE}.properties_pathname, '/', 2)",
                '  - name: browser_family',
                '    type: string',
                "    sql: regexp_extract(${TABLE}.properties_browser, '^[A-Za-z]+')",
                '',
            ].join('\n'),
            metrics: [
                '  people:',
                '    type: count_distinct',
                '    sql: ${TABLE}.person_id',
                '  events_per_user:',
                '    type: number',
                '    sql: ${event_count} / NULLIF(${unique_users}, 0)',
                '',
            ].join('\n'),
        }),
    );
    const field = (name: string) => `${EVENTS.name}_${name}`;

    it('compiles them into the vendor query, with no local step', () => {
        const metricQuery = query(EVENTS, {
            dimensions: [field('section')],
            metrics: [field('people'), field('events_per_user')],
            filters: {
                dimensions: {
                    id: 'root',
                    and: [
                        {
                            id: 'section',
                            target: { fieldId: field('section') },
                            operator: FilterOperator.EQUALS,
                            values: ['docs'],
                        },
                    ],
                },
                metrics: {
                    id: 'metrics',
                    and: [
                        {
                            id: 'per-user',
                            target: { fieldId: field('events_per_user') },
                            operator: FilterOperator.GREATER_THAN,
                            values: [2],
                        },
                    ],
                },
            },
            sorts: [{ fieldId: field('events_per_user'), descending: true }],
        });
        assertLiveQuery(EVENTS, metricQuery);

        const pipeline = plan(EVENTS, metricQuery);
        const { compiled } = getSingleLiveFetch(pipeline);

        expect(pipeline.local.kind).toBe('pass_through');
        expect(Object.values(compiled.fieldIdsByColumn)).toEqual([
            field('section'),
            field('people'),
            field('events_per_user'),
        ]);
        const hogql = String(compiled.query);
        expect(hogql).toContain(
            `splitByString('/', ("posthog_events".properties.$pathname))[2] AS "posthog_events_section"`,
        );
        expect(hogql).toContain(
            'COUNT(DISTINCT (toString("posthog_events".person_id))) AS "posthog_events_people"',
        );
        expect(hogql).toContain(
            '((COUNT("posthog_events".uuid))) / (nullIf((COUNT(DISTINCT "posthog_events".person_id)), 0)) AS "posthog_events_events_per_user"',
        );
        expect(hogql).toContain(
            `(splitByString('/', ("posthog_events".properties.$pathname))[2]) IN ('docs')`,
        );
        expect(hogql).toContain('("posthog_events_events_per_user") > (2)');
        expect(hogql).toContain('ORDER BY c2 DESC');
    });

    it('marks the fields filterable with the operators of their type', () => {
        const rule = (name: string) => EVENTS.apiSource?.fields[field(name)];
        expect(rule('section')?.local).toBeUndefined();
        expect(rule('section')?.filterOperators).toContain(
            FilterOperator.EQUALS,
        );
        expect(rule('events_per_user')?.filterOperators).toContain(
            FilterOperator.GREATER_THAN,
        );
    });

    it('leaves a field with no HogQL translation to the local step, and pushes the rest', () => {
        const rule = (name: string) => EVENTS.apiSource?.fields[field(name)];
        expect(rule('browser_family')?.local).toEqual({
            sql: "regexp_extract(${browser}, '^[A-Za-z]+')",
        });
        expect(rule('section')?.local).toBeUndefined();
    });

    it("leaves a field the vendor SQL can't compile to the local step, keeping the explore", async () => {
        const [explore] = await build(
            // A dimension can't read a metric; the save check refuses it
            addFields(file.yaml, {
                dimensions: [
                    '  - name: events_plus_one',
                    '    type: number',
                    '    sql: ${event_count} + 1',
                    '',
                ].join('\n'),
            }),
        );

        expect(
            explore.apiSource?.fields[`${explore.name}_events_plus_one`]?.local,
        ).toEqual({ sql: '${event_count} + 1' });
    });
});

describe('custom fields from stored YAML on a source that totals records itself', async () => {
    const source = LIVE_SOURCES.find(({ name }) => name === 'Salesforce');
    if (!source) throw new Error('No Salesforce fixture');
    const { connector } = source.apiSource;
    const sourceName = getDefaultExplorePrefix(connector, source.name);
    const metadata = await connectLiveSource(
        getLiveIntegration(connector),
        source.apiSource,
        answerBy(source.answers),
    ).scan();
    const scan = { at: '2026-01-01T00:00:00Z', metadata };
    const fields: LiveSourceFieldEdits = Object.fromEntries(
        getLiveSourceModels(connector, { scan }).flatMap(
            ({ editModel, definition }) =>
                [...definition.dimensions, ...definition.metrics].map(
                    (each) => [
                        getLiveFieldEditKey(editModel, each.name),
                        { inUse: true, lastEdit: null },
                    ],
                ),
        ),
    );
    const state = { scan, fields, explores: {}, aiHint: null };
    const files = renderLiveSourceModels({ connector, sourceName, state });
    const opportunities = files.find(({ model }) => model === 'opportunities');
    if (!opportunities) throw new Error('No opportunities model');
    const build = (yaml: string) =>
        buildLiveExplores({
            connectionUuid: CONNECTION_UUID,
            sourceName,
            name: source.name,
            apiSource: source.apiSource,
            state,
            storedModels: {
                [opportunities.model]: { lastEdit: null, yaml },
            },
        }).find(({ name }) => name === `${sourceName}_opportunities`)!;
    const DEALS = build(
        addFields(opportunities.yaml, {
            dimensions: [
                '  - name: deal_stage',
                '    type: string',
                '    sql: ${TABLE}.stage_name',
                '  - name: stage_band',
                '    type: string',
                "    sql: CASE WHEN ${TABLE}.stage_name LIKE 'Closed%' THEN 'closed' ELSE 'open' END",
                '',
            ].join('\n'),
            metrics: [
                '  accounts:',
                '    type: count_distinct',
                '    sql: ${TABLE}.account_id',
                '  deals:',
                '    type: number',
                '    sql: ${count}',
                '  deal_size:',
                '    type: number',
                '    sql: ${sum_amount} / NULLIF(${count}, 0)',
                '',
            ].join('\n'),
        }),
    );
    const field = (name: string) => `${DEALS.name}_${name}`;
    const compileRequest = (metricQuery: MetricQuery) => {
        assertLiveQuery(DEALS, metricQuery);
        const pipeline = plan(DEALS, metricQuery);
        const { compiled } = getSingleLiveFetch(pipeline);
        return {
            pipeline,
            compiled,
            request: JSON.parse(String(compiled.query)),
        };
    };

    it('runs fields SOQL can express in one SOQL request, passed through', () => {
        const { pipeline, compiled, request } = compileRequest(
            query(DEALS, {
                dimensions: [field('deal_stage')],
                metrics: [field('accounts'), field('deals')],
                sorts: [{ fieldId: field('accounts'), descending: true }],
            }),
        );

        expect(pipeline.local.kind).toBe('pass_through');
        expect(request).toMatchObject({
            object: 'Opportunity',
            kind: 'aggregate',
            columns: [
                { name: 'StageName', type: 'string' },
                { name: 'COUNT_DISTINCT(AccountId)', type: 'number' },
                { name: 'COUNT(Id)', type: 'number' },
            ],
            sorts: [{ name: 'COUNT_DISTINCT(AccountId)', descending: true }],
        });
        expect(compiled.fieldIdsByColumn).toEqual({
            StageName: field('deal_stage'),
            'COUNT_DISTINCT(AccountId)': field('accounts'),
            'COUNT(Id)': field('deals'),
        });
        expect(
            toSoql(salesforceRequestSchema.parse(request), 'Opportunity', 2000)
                .soql,
        ).toBe(
            'SELECT StageName c0, COUNT_DISTINCT(AccountId) c1, COUNT(Id) c2 FROM Opportunity GROUP BY StageName ORDER BY COUNT_DISTINCT(AccountId) DESC NULLS LAST LIMIT 2000',
        );
    });

    /** Runs the plan's one fetch against SOQL answering `body`. */
    const runOn = async (metricQuery: MetricQuery, body: unknown) => {
        const { pipeline, compiled, request } = compileRequest(metricQuery);
        const send = vi.fn().mockResolvedValue({
            status: 200,
            headers: {},
            body,
        });
        const fetch = getSingleLiveFetch(pipeline);
        const rows = async () =>
            runLivePipeline({
                pipeline,
                resultsByNodeId: {
                    [fetch.query.nodeId]: await connectLiveSource(
                        getLiveIntegration(connector),
                        source.apiSource,
                        send,
                    ).run({
                        query: fetch.query.payload.query,
                        limit: fetch.query.limit!,
                    }),
                },
                runFetch: () => {
                    throw new Error('No dependent fetch');
                },
                fields: getItemMap(DEALS),
                label: 'Salesforce',
                maxRows: SALESFORCE_MAX_RECORD_ROWS,
            });
        return { pipeline, compiled, request, send, rows };
    };
    const soqlOf = (send: ReturnType<typeof vi.fn>) =>
        send.mock.calls[0][0].query.q;
    const deal = (stage: string, amount: number | null) => ({
        attributes: { type: 'Opportunity' },
        Id: `006${stage}${amount}`,
        StageName: stage,
        Amount: amount,
    });

    it('groups by a CASE dimension in the local step, over the records SOQL lists', async () => {
        const { pipeline, request, send, rows } = await runOn(
            query(DEALS, {
                dimensions: [field('stage_band')],
                metrics: [field('count'), field('deal_size')],
                sorts: [{ fieldId: field('count'), descending: true }],
            }),
            {
                totalSize: 4,
                done: true,
                records: [
                    deal('Closed Won', 500),
                    deal('Closed Lost', 100),
                    deal('Prospecting', 50),
                    deal('Qualification', null),
                ],
            },
        );

        expect(pipeline.local.kind).toBe('regroup');
        expect(request.kind).toBe('records');
        expect(await rows()).toMatchObject({
            rows: [
                {
                    [field('stage_band')]: 'closed',
                    [field('count')]: 2,
                    [field('deal_size')]: 300,
                },
                {
                    [field('stage_band')]: 'open',
                    [field('count')]: 2,
                    [field('deal_size')]: 25,
                },
            ],
        });
        // Every record, each total read as the field it totals
        expect(soqlOf(send)).toBe(
            'SELECT StageName, Id, Amount FROM Opportunity LIMIT 10000',
        );
    });

    it('computes a ratio from the totals SOQL returns, without listing records', async () => {
        const { pipeline, request, send, rows } = await runOn(
            query(DEALS, {
                dimensions: [field('stage_name')],
                metrics: [field('deal_size'), field('accounts')],
                sorts: [{ fieldId: field('deal_size'), descending: true }],
            }),
            {
                totalSize: 2,
                done: true,
                records: [
                    { c0: 'Closed Won', c1: 900, c2: 3, c3: 2 },
                    { c0: 'Prospecting', c1: 50, c2: 2, c3: 1 },
                ],
            },
        );

        expect(pipeline.local.kind).toBe('regroup');
        expect(request.kind).toBe('aggregate');
        const { rows: result } = await rows();
        expect(soqlOf(send)).toBe(
            'SELECT StageName c0, SUM(Amount) c1, COUNT(Id) c2, COUNT_DISTINCT(AccountId) c3 FROM Opportunity GROUP BY StageName LIMIT 2000',
        );
        expect(result).toEqual([
            {
                [field('stage_name')]: 'Closed Won',
                [field('deal_size')]: 300,
                [field('accounts')]: 2,
            },
            {
                [field('stage_name')]: 'Prospecting',
                [field('deal_size')]: 25,
                [field('accounts')]: 1,
            },
        ]);
    });

    it('lists a field once for every total of it, and computes each', async () => {
        const { send, rows } = await runOn(
            query(DEALS, {
                dimensions: [field('stage_band')],
                metrics: [
                    field('sum_amount'),
                    field('avg_amount'),
                    field('max_amount'),
                    field('accounts'),
                ],
            }),
            {
                totalSize: 3,
                done: true,
                records: [
                    { ...deal('Closed Won', 500), AccountId: '001a' },
                    { ...deal('Closed Lost', 100), AccountId: '001a' },
                    { ...deal('Prospecting', 50), AccountId: '001b' },
                ],
            },
        );

        expect((await rows()).rows).toEqual([
            {
                [field('stage_band')]: 'closed',
                [field('sum_amount')]: 600,
                [field('avg_amount')]: 300,
                [field('max_amount')]: 500,
                [field('accounts')]: 1,
            },
            {
                [field('stage_band')]: 'open',
                [field('sum_amount')]: 50,
                [field('avg_amount')]: 50,
                [field('max_amount')]: 50,
                [field('accounts')]: 1,
            },
        ]);
        expect(soqlOf(send)).toBe(
            'SELECT StageName, AccountId, Amount FROM Opportunity LIMIT 10000',
        );
    });

    it('refuses past the record cap, naming the fields to narrow by', async () => {
        const { rows } = await runOn(
            query(DEALS, {
                dimensions: [field('stage_band')],
                metrics: [field('count')],
            }),
            {
                totalSize: SALESFORCE_MAX_RECORD_ROWS + 1,
                done: true,
                records: Array.from(
                    { length: SALESFORCE_MAX_RECORD_ROWS + 1 },
                    (_, index) => deal('Prospecting', index),
                ),
            },
        );

        await expect(rows()).rejects.toThrow(/Filter by .+ to narrow it\.$/);
    });

    it('refuses two fields that read the same SOQL column', () => {
        expect(() =>
            compileRequest(
                query(DEALS, {
                    dimensions: [field('stage_name'), field('deal_stage')],
                    metrics: [field('count')],
                }),
            ),
        ).toThrow(
            'Stage and Deal stage both read StageName on Salesforce. Query one of them.',
        );
    });

    it("refuses a join SOQL can't follow instead of joining in the local step", () => {
        const joined = build(
            `${opportunities.yaml}joins:\n  - join: ${sourceName}_leads\n    sql_on: \${${sourceName}_opportunities.account_name} = \${${sourceName}_leads.company}\n    relationship: many-to-one\n`,
        );
        const leadField = Object.keys(
            joined.tables[`${sourceName}_leads`]?.dimensions ?? {},
        )[0];
        expect(leadField).toBeDefined();
        expect(() =>
            plan(
                joined,
                query(joined, {
                    dimensions: [`${sourceName}_leads_${leadField}`],
                    metrics: [`${joined.name}_count`],
                }),
            ),
        ).toThrow(
            "Leads can't be joined on Salesforce: SOQL joins through a lookup field of Opportunities matched to the record ID of Leads.",
        );
    });
});
