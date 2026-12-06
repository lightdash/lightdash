import {
    FilterOperator,
    MetricType,
    ParameterError,
    type Explore,
    type MetricQuery,
} from '@lightdash/common';
import {
    getLqlReads,
    getMetricQueryReads,
    governLiveQuery,
} from './governance';
import { buildFixtureExplores, findExplore } from './liveExplores.fixtures';
import { parseLql } from './lql/parse';
import { validateLqlStatement } from './lql/tree';

describe('live query governance', async () => {
    const OPPORTUNITIES = findExplore(
        await buildFixtureExplores('Salesforce'),
        'salesforce_opportunities',
    );
    const TABLE = OPPORTUNITIES.baseTable;

    /** The explore as a user without access to `region__c` sees it. */
    const withoutRegion: Explore = {
        ...OPPORTUNITIES,
        tables: {
            ...OPPORTUNITIES.tables,
            [TABLE]: {
                ...OPPORTUNITIES.tables[TABLE],
                dimensions: Object.fromEntries(
                    Object.entries(
                        OPPORTUNITIES.tables[TABLE].dimensions,
                    ).filter(([name]) => name !== 'region__c'),
                ),
            },
        },
    };

    const query = (overrides: Partial<MetricQuery>): MetricQuery => ({
        exploreName: OPPORTUNITIES.name,
        dimensions: ['salesforce_opportunities_stage_name'],
        metrics: ['salesforce_opportunities_count'],
        filters: {},
        sorts: [],
        limit: 500,
        tableCalculations: [],
        ...overrides,
    });

    const refusalOf = (run: () => void) => {
        try {
            run();
        } catch (e) {
            if (e instanceof ParameterError) return e;
            throw e;
        }
        throw new Error('Expected a refusal');
    };

    describe('getMetricQueryReads', () => {
        it('reads selected, sorted and filtered fields, and what custom metrics are built on', () => {
            expect(
                getMetricQueryReads(
                    query({
                        sorts: [
                            {
                                fieldId: 'salesforce_opportunities_count',
                                descending: true,
                            },
                        ],
                        filters: {
                            dimensions: {
                                id: 'root',
                                or: [
                                    {
                                        id: 'region',
                                        target: {
                                            fieldId:
                                                'salesforce_opportunities_region__c',
                                        },
                                        operator: FilterOperator.EQUALS,
                                        values: ['EMEA'],
                                    },
                                ],
                            },
                        },
                        additionalMetrics: [
                            {
                                name: 'big_amount',
                                table: TABLE,
                                type: MetricType.SUM,
                                sql: `CASE WHEN \${${TABLE}.amount} > \${lightdash.attributes.floor} THEN 1 END`,
                            },
                            {
                                name: 'distinct_owners',
                                table: TABLE,
                                type: MetricType.COUNT_DISTINCT,
                                sql: `\${${TABLE}.owner_id}`,
                                baseDimensionName: 'owner_id',
                            },
                        ],
                        metrics: [
                            'salesforce_opportunities_count',
                            `${TABLE}_distinct_owners`,
                            `${TABLE}_big_amount`,
                        ],
                    }),
                ),
            ).toEqual({
                tables: ['salesforce_opportunities'],
                fieldIds: [
                    'salesforce_opportunities_stage_name',
                    'salesforce_opportunities_count',
                    'salesforce_opportunities_region__c',
                    'salesforce_opportunities_amount',
                    'salesforce_opportunities_owner_id',
                ],
            });
        });
    });

    describe('governLiveQuery', () => {
        it('lets a query read fields the user can see', () => {
            expect(() =>
                governLiveQuery({
                    explore: OPPORTUNITIES,
                    reads: getMetricQueryReads(query({})),
                }),
            ).not.toThrow();
        });

        it("refuses a field the user can't see like one that doesn't exist, from SQL and the explorer alike", async () => {
            const select = validateLqlStatement(
                await parseLql(
                    `SELECT salesforce_opportunities_stage_name AS stage
                     FROM live.salesforce_opportunities
                     WHERE salesforce_opportunities_region__c = 'EMEA'
                     ORDER BY stage`,
                ),
            );
            const fromSql = refusalOf(() =>
                governLiveQuery({
                    explore: withoutRegion,
                    reads: getLqlReads(select, withoutRegion),
                }),
            );
            const fromExplorer = refusalOf(() =>
                governLiveQuery({
                    explore: withoutRegion,
                    reads: getMetricQueryReads(
                        query({
                            dimensions: ['salesforce_opportunities_region__c'],
                        }),
                    ),
                }),
            );

            expect(fromSql.message).toBe(
                '"salesforce_opportunities_region__c" isn\'t a column of Opportunities.',
            );
            expect(fromExplorer.message).toBe(fromSql.message);
            expect(fromSql.data).toMatchObject({
                liveSourceErrorCode: 'live_source.refused.unknown_field',
            });
        });

        it('reads a plain column name as its field, and refuses one the user cannot see as unknown', async () => {
            const select = validateLqlStatement(
                await parseLql(
                    `SELECT stage_name FROM live.salesforce_opportunities WHERE region__c = 'EMEA'`,
                ),
            );
            const refusal = refusalOf(() =>
                governLiveQuery({
                    explore: withoutRegion,
                    reads: getLqlReads(select, withoutRegion),
                }),
            );

            expect(getLqlReads(select, OPPORTUNITIES).fieldIds).toEqual([
                'salesforce_opportunities_stage_name',
                'salesforce_opportunities_region__c',
            ]);
            expect(refusal.data).toMatchObject({
                liveSourceErrorCode: 'live_source.refused.unknown_field',
            });
        });

        it('reads a field an AS name shadows, so the name never hides it', async () => {
            const select = validateLqlStatement(
                await parseLql(
                    `SELECT stage_name AS region__c FROM live.salesforce_opportunities WHERE region__c = 'EMEA'`,
                ),
            );

            expect(getLqlReads(select, OPPORTUNITIES).fieldIds).toEqual([
                'salesforce_opportunities_stage_name',
                'salesforce_opportunities_region__c',
            ]);
            // Without the field, the name is only the AS name
            expect(getLqlReads(select, withoutRegion).fieldIds).toEqual([
                'salesforce_opportunities_stage_name',
            ]);
        });

        it('refuses a query that reads another table', () => {
            expect(
                refusalOf(() =>
                    governLiveQuery({
                        explore: OPPORTUNITIES,
                        reads: {
                            tables: ['salesforce_accounts'],
                            fieldIds: [],
                        },
                    }),
                ).message,
            ).toBe(
                'A live query reads one table, Opportunities, but this one also reads salesforce_accounts.',
            );
        });

        it("refuses a table with a row filter the vendor can't apply", () => {
            const filtered: Explore = {
                ...OPPORTUNITIES,
                tables: {
                    ...OPPORTUNITIES.tables,
                    [TABLE]: {
                        ...OPPORTUNITIES.tables[TABLE],
                        uncompiledSqlWhere:
                            '${region__c} = ${lightdash.attributes.region}',
                    },
                },
            };
            expect(
                refusalOf(() =>
                    governLiveQuery({
                        explore: filtered,
                        reads: getMetricQueryReads(query({})),
                    }),
                ).message,
            ).toMatch(/has a row filter/);
        });
    });
});
