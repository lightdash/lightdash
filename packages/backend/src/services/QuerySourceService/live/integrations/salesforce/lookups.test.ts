import {
    FilterOperator,
    getDefaultExplorePrefix,
    getItemMap,
    getSalesforceDescribePath,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import { vi } from 'vitest';
import { buildLiveExplores } from '../../explores/build';
import { assertLiveQuery } from '../../explores/definition';
import {
    getLiveFieldEditKey,
    type LiveSourceFieldEdits,
} from '../../explores/fields';
import { answerBy, LIVE_SOURCES } from '../../explores/liveSources.fixtures';
import { getLiveSourceModels } from '../../explores/source';
import { renderLiveSourceModels } from '../../explores/yaml';
import { connectLiveSource } from '../../liveSource.mock';
import { runLivePipeline } from '../../pipeline/pipeline';
import { getSingleLiveFetch, planLiveQuery } from '../../pipeline/plan';
import { getLiveIntegration } from '../../registry';
import { SALESFORCE_MAX_RECORD_ROWS } from './api';
import { salesforceRequestSchema, toSoql } from './soql';

const NOW = new Date('2026-11-23T12:00:00Z');

describe('Salesforce joins along lookups', async () => {
    const source = LIVE_SOURCES.find(({ name }) => name === 'Salesforce');
    if (!source) throw new Error('No Salesforce fixture');
    const { connector } = source.apiSource;
    const sourceName = getDefaultExplorePrefix(connector, source.name);
    const answers = {
        ...source.answers,
        [getSalesforceDescribePath('Account')]: {
            name: 'Account',
            fields: [
                {
                    name: 'Industry',
                    label: 'Industry',
                    type: 'string',
                    groupable: true,
                    filterable: true,
                },
            ],
        },
    };
    const metadata = await connectLiveSource(
        getLiveIntegration(connector),
        source.apiSource,
        answerBy(answers),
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
    const yamlOf = (model: string) => {
        const file = files.find((each) => each.model === model);
        if (!file) throw new Error(`No ${model} model`);
        return file;
    };
    const OPPORTUNITIES = `${sourceName}_opportunities`;
    const ACCOUNTS = `${sourceName}_accounts`;
    const field = (table: string, name: string) => `${table}_${name}`;

    /**
     * Opportunities joined to accounts by the YAML join given, with any
     * `dimensions` and `metrics` YAML added to opportunities.
     */
    const joined = (
        join: string,
        dimensions = '',
        metrics = '',
        accountDimensions = '',
    ): Explore => {
        const opportunities = yamlOf('opportunities');
        const accounts = yamlOf('accounts');
        const yaml = opportunities.yaml
            .replace(/\ndimensions:\n/, `\ndimensions:\n${dimensions}`)
            .replace(/\nmetrics:\n/, `\nmetrics:\n${metrics}`);
        const explore = buildLiveExplores({
            connectionUuid: '5d1b7c4e-2a0f-4b8e-9f3d-6c2e1a7b9d40',
            sourceName,
            name: source.name,
            apiSource: source.apiSource,
            state,
            storedModels: {
                [opportunities.model]: {
                    lastEdit: null,
                    yaml: `${yaml}joins:\n  - join: ${ACCOUNTS}\n${join}`,
                },
                ...(accountDimensions
                    ? {
                          [accounts.model]: {
                              lastEdit: null,
                              yaml: accounts.yaml.replace(
                                  /\ndimensions:\n/,
                                  `\ndimensions:\n${accountDimensions}`,
                              ),
                          },
                      }
                    : {}),
            },
        }).find(({ name }) => name === OPPORTUNITIES);
        if (!explore) throw new Error('No opportunities explore');
        return explore;
    };
    const BY_ACCOUNT = `    sql_on: \${${OPPORTUNITIES}.account_id} = \${${ACCOUNTS}.record_id}\n`;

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
    const toSoqlText = (explore: Explore, metricQuery: MetricQuery) => {
        assertLiveQuery(explore, metricQuery);
        const pipeline = planLiveQuery({
            explore,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        expect(pipeline.local.kind).toBe('pass_through');
        const { compiled } = getSingleLiveFetch(pipeline);
        return {
            compiled,
            soql: toSoql(
                salesforceRequestSchema.parse(
                    JSON.parse(String(compiled.query)),
                ),
                'Opportunity',
                2000,
            ).soql,
        };
    };

    it('reads a joined table through its lookup in one SOQL query', () => {
        const explore = joined(`${BY_ACCOUNT}    type: inner\n`);
        const { soql, compiled } = toSoqlText(
            explore,
            query(explore, {
                dimensions: [field(ACCOUNTS, 'industry')],
                metrics: [field(OPPORTUNITIES, 'count')],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'industry',
                                target: {
                                    fieldId: field(ACCOUNTS, 'industry'),
                                },
                                operator: FilterOperator.EQUALS,
                                values: ['Tech'],
                            },
                        ],
                    },
                },
                sorts: [
                    {
                        fieldId: field(OPPORTUNITIES, 'count'),
                        descending: true,
                    },
                ],
            }),
        );

        expect(soql).toBe(
            "SELECT Account.Industry c0, COUNT(Id) c1 FROM Opportunity WHERE (Account.Industry = 'Tech' AND AccountId != null) GROUP BY Account.Industry ORDER BY COUNT(Id) DESC NULLS LAST LIMIT 2000",
        );
        expect(compiled.fieldIdsByColumn).toEqual({
            'Account.Industry': field(ACCOUNTS, 'industry'),
            'COUNT(Id)': field(OPPORTUNITIES, 'count'),
        });
    });

    it('reads the joined record ID as the lookup, keeping a left join unfiltered', () => {
        const explore = joined(BY_ACCOUNT);
        const { soql } = toSoqlText(
            explore,
            query(explore, {
                dimensions: [
                    field(ACCOUNTS, 'record_id'),
                    field(OPPORTUNITIES, 'name'),
                ],
            }),
        );

        expect(soql).toBe('SELECT AccountId, Name FROM Opportunity LIMIT 2000');
    });

    it.each<[string, string, Partial<MetricQuery>, string]>([
        [
            'a total of the joined table',
            BY_ACCOUNT,
            { metrics: [field(ACCOUNTS, 'count')] },
            "Accounts Count can't run on Salesforce: SOQL totals Opportunities, so totals of Accounts can't run.",
        ],
        [
            'a join on anything but the joined record ID',
            `    sql_on: \${${OPPORTUNITIES}.name} = \${${ACCOUNTS}.industry}\n`,
            { dimensions: [field(ACCOUNTS, 'industry')] },
            "Accounts can't be joined on Salesforce: SOQL joins through a lookup field of Opportunities matched to the record ID of Accounts.",
        ],
        [
            'a lookup not named for the joined object',
            `    sql_on: \${${OPPORTUNITIES}.owner_id} = \${${ACCOUNTS}.record_id}\n`,
            { dimensions: [field(ACCOUNTS, 'industry')] },
            "Accounts can't be joined on Salesforce: SOQL follows a lookup named for the object it reads, such as AccountId for Accounts, and Owner ID isn't one.",
        ],
        [
            'a join that repeats rows',
            `${BY_ACCOUNT}    relationship: one-to-many\n`,
            { dimensions: [field(ACCOUNTS, 'industry')] },
            "Accounts can't be joined on Salesforce: SOQL reads the one record a lookup points to, not records pointing at Opportunities.",
        ],
    ])('refuses %s, naming it', (_case, join, overrides, message) => {
        const explore = joined(join);
        expect(() => toSoqlText(explore, query(explore, overrides))).toThrow(
            message,
        );
    });
    describe("with a field SOQL can't express", () => {
        const STAGE_BAND = [
            '  - name: stage_band',
            '    type: string',
            "    sql: CASE WHEN ${TABLE}.stage_name LIKE 'Closed%' THEN 'closed' ELSE 'open' END",
            '',
        ].join('\n');
        const deal = (
            stage: string,
            industry: string | null,
            amount: number,
        ) => ({
            attributes: { type: 'Opportunity' },
            Id: `006${stage}${amount}`,
            StageName: stage,
            Amount: amount,
            Account:
                industry === null
                    ? null
                    : { attributes: { type: 'Account' }, Industry: industry },
        });
        /** Plans the query and runs its one fetch against SOQL answering `body`. */
        const runOn = async (
            explore: Explore,
            metricQuery: MetricQuery,
            body: unknown,
        ) => {
            assertLiveQuery(explore, metricQuery);
            const pipeline = planLiveQuery({
                explore,
                metricQuery,
                timezone: 'UTC',
                now: NOW,
            });
            const fetch = getSingleLiveFetch(pipeline);
            const send = vi
                .fn()
                .mockResolvedValue({ status: 200, headers: {}, body });
            const result = await runLivePipeline({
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
                fields: getItemMap(explore),
                label: 'Salesforce',
                maxRows: SALESFORCE_MAX_RECORD_ROWS,
            });
            return { pipeline, soql: send.mock.calls[0][0].query.q, result };
        };

        it('lists records with the joined fields through the lookup, and computes it in the local step', async () => {
            const explore = joined(
                `${BY_ACCOUNT}    type: inner\n`,
                STAGE_BAND,
            );
            const { pipeline, soql, result } = await runOn(
                explore,
                query(explore, {
                    dimensions: [
                        field(ACCOUNTS, 'industry'),
                        field(OPPORTUNITIES, 'stage_band'),
                    ],
                    metrics: [
                        field(OPPORTUNITIES, 'count'),
                        field(OPPORTUNITIES, 'sum_amount'),
                    ],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                {
                                    id: 'industry',
                                    target: {
                                        fieldId: field(ACCOUNTS, 'industry'),
                                    },
                                    operator: FilterOperator.NOT_EQUALS,
                                    values: ['Retail'],
                                },
                            ],
                        },
                    },
                    sorts: [
                        {
                            fieldId: field(OPPORTUNITIES, 'sum_amount'),
                            descending: true,
                        },
                    ],
                }),
                {
                    totalSize: 4,
                    done: true,
                    records: [
                        deal('Closed Won', 'Tech', 500),
                        deal('Closed Lost', 'Tech', 100),
                        deal('Prospecting', 'Tech', 50),
                        deal('Prospecting', 'Energy', 20),
                    ],
                },
            );

            expect(pipeline.local.kind).toBe('regroup');
            expect(soql).toBe(
                "SELECT Account.Industry, StageName, Id, Amount FROM Opportunity WHERE (Account.Industry != 'Retail' AND AccountId != null) LIMIT 10000",
            );
            expect(result.rows).toEqual([
                {
                    [field(ACCOUNTS, 'industry')]: 'Tech',
                    [field(OPPORTUNITIES, 'stage_band')]: 'closed',
                    [field(OPPORTUNITIES, 'count')]: 2,
                    [field(OPPORTUNITIES, 'sum_amount')]: 600,
                },
                {
                    [field(ACCOUNTS, 'industry')]: 'Tech',
                    [field(OPPORTUNITIES, 'stage_band')]: 'open',
                    [field(OPPORTUNITIES, 'count')]: 1,
                    [field(OPPORTUNITIES, 'sum_amount')]: 50,
                },
                {
                    [field(ACCOUNTS, 'industry')]: 'Energy',
                    [field(OPPORTUNITIES, 'stage_band')]: 'open',
                    [field(OPPORTUNITIES, 'count')]: 1,
                    [field(OPPORTUNITIES, 'sum_amount')]: 20,
                },
            ]);
        });

        it('keeps a left join, reading a missing lookup as null', async () => {
            const explore = joined(BY_ACCOUNT, STAGE_BAND);
            const { soql, result } = await runOn(
                explore,
                query(explore, {
                    dimensions: [
                        field(ACCOUNTS, 'industry'),
                        field(OPPORTUNITIES, 'stage_band'),
                    ],
                    metrics: [field(OPPORTUNITIES, 'count')],
                    sorts: [
                        {
                            fieldId: field(OPPORTUNITIES, 'count'),
                            descending: true,
                        },
                    ],
                }),
                {
                    totalSize: 3,
                    done: true,
                    records: [
                        deal('Prospecting', null, 10),
                        deal('Qualification', null, 20),
                        deal('Closed Won', 'Tech', 30),
                    ],
                },
            );

            expect(soql).toBe(
                'SELECT Account.Industry, StageName, Id FROM Opportunity LIMIT 10000',
            );
            expect(result.rows).toEqual([
                {
                    [field(ACCOUNTS, 'industry')]: null,
                    [field(OPPORTUNITIES, 'stage_band')]: 'open',
                    [field(OPPORTUNITIES, 'count')]: 2,
                },
                {
                    [field(ACCOUNTS, 'industry')]: 'Tech',
                    [field(OPPORTUNITIES, 'stage_band')]: 'closed',
                    [field(OPPORTUNITIES, 'count')]: 1,
                },
            ]);
        });

        it('computes a ratio by a joined field from the totals SOQL returns', async () => {
            const explore = joined(
                BY_ACCOUNT,
                '',
                [
                    '  deal_size:',
                    '    type: number',
                    '    sql: ${sum_amount} / NULLIF(${count}, 0)',
                    '',
                ].join('\n'),
            );
            const { pipeline, soql, result } = await runOn(
                explore,
                query(explore, {
                    dimensions: [field(ACCOUNTS, 'industry')],
                    metrics: [field(OPPORTUNITIES, 'deal_size')],
                }),
                {
                    totalSize: 1,
                    done: true,
                    records: [{ c0: 'Tech', c1: 900, c2: 3 }],
                },
            );

            expect(pipeline.local.kind).toBe('regroup');
            expect(soql).toBe(
                'SELECT Account.Industry c0, SUM(Amount) c1, COUNT(Id) c2 FROM Opportunity GROUP BY Account.Industry LIMIT 2000',
            );
            expect(result.rows).toEqual([
                {
                    [field(ACCOUNTS, 'industry')]: 'Tech',
                    [field(OPPORTUNITIES, 'deal_size')]: 300,
                },
            ]);
        });

        it('computes a CASE field of the joined table from its lookup fields', async () => {
            const explore = joined(
                BY_ACCOUNT,
                '',
                '',
                [
                    '  - name: sector',
                    '    type: string',
                    "    sql: CASE WHEN ${TABLE}.industry = 'Tech' THEN 'tech' ELSE 'other' END",
                    '',
                ].join('\n'),
            );
            const { soql, result } = await runOn(
                explore,
                query(explore, {
                    dimensions: [field(ACCOUNTS, 'sector')],
                    metrics: [field(OPPORTUNITIES, 'count')],
                    sorts: [
                        {
                            fieldId: field(ACCOUNTS, 'sector'),
                            descending: false,
                        },
                    ],
                }),
                {
                    totalSize: 3,
                    done: true,
                    records: [
                        deal('Prospecting', 'Tech', 10),
                        deal('Prospecting', 'Energy', 20),
                        deal('Prospecting', null, 30),
                    ],
                },
            );

            expect(soql).toBe(
                'SELECT Account.Industry, Id FROM Opportunity LIMIT 10000',
            );
            expect(result.rows).toEqual([
                {
                    [field(ACCOUNTS, 'sector')]: 'other',
                    [field(OPPORTUNITIES, 'count')]: 2,
                },
                {
                    [field(ACCOUNTS, 'sector')]: 'tech',
                    [field(OPPORTUNITIES, 'count')]: 1,
                },
            ]);
        });

        it('refuses past the record cap, naming the fields to narrow by', async () => {
            const explore = joined(BY_ACCOUNT, STAGE_BAND);
            await expect(
                runOn(
                    explore,
                    query(explore, {
                        dimensions: [
                            field(ACCOUNTS, 'industry'),
                            field(OPPORTUNITIES, 'stage_band'),
                        ],
                        metrics: [field(OPPORTUNITIES, 'count')],
                    }),
                    {
                        totalSize: SALESFORCE_MAX_RECORD_ROWS + 1,
                        done: true,
                        records: Array.from(
                            { length: SALESFORCE_MAX_RECORD_ROWS + 1 },
                            (_, index) => deal('Prospecting', 'Tech', index),
                        ),
                    },
                ),
            ).rejects.toThrow(/Filter by .+ to narrow it\.$/);
        });

        it("still refuses a join SOQL can't follow", () => {
            const explore = joined(
                `${BY_ACCOUNT}    relationship: one-to-many\n`,
                STAGE_BAND,
            );
            expect(() =>
                planLiveQuery({
                    explore,
                    metricQuery: query(explore, {
                        dimensions: [
                            field(ACCOUNTS, 'industry'),
                            field(OPPORTUNITIES, 'stage_band'),
                        ],
                        metrics: [field(OPPORTUNITIES, 'count')],
                    }),
                    timezone: 'UTC',
                    now: NOW,
                }),
            ).toThrow(
                "Accounts can't be joined on Salesforce: SOQL reads the one record a lookup points to, not records pointing at Opportunities.",
            );
        });
    });
});
