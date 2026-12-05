import {
    FilterOperator,
    getDefaultExplorePrefix,
    getSalesforceDescribePath,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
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
import { getSingleLiveFetch, planLiveQuery } from '../../pipeline/plan';
import { getLiveIntegration } from '../../registry';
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

    /** Opportunities joined to accounts by the YAML join given. */
    const joined = (join: string): Explore => {
        const opportunities = yamlOf('opportunities');
        const explore = buildLiveExplores({
            connectionUuid: '5d1b7c4e-2a0f-4b8e-9f3d-6c2e1a7b9d40',
            sourceName,
            name: source.name,
            apiSource: source.apiSource,
            state,
            storedModels: {
                [opportunities.model]: {
                    lastEdit: null,
                    yaml: `${opportunities.yaml}joins:\n  - join: ${ACCOUNTS}\n${join}`,
                },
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
        expect(pipeline.compose.kind).toBe('pass_through');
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
});
