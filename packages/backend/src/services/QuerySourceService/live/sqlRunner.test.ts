import { ParameterError, type Explore } from '@lightdash/common';
import { assertLiveQuery } from './explores/definition';
import {
    salesforceRequestSchema,
    toSoql,
} from './integrations/salesforce/soql';
import { buildFixtureExplores, findExplore } from './liveExplores.fixtures';
import { getSingleLiveFetch, planLiveQuery } from './pipeline/plan';
import { compileLiveSql, getLiveSqlTables } from './sqlRunner';

const NOW = new Date('2026-11-23T12:00:00Z');

/** What the vendor is sent for a SQL query, after the planner: the whole query, no local step. */
const toVendorQuery = async (sql: string, explore: Explore, limit?: number) => {
    const metricQuery = await compileLiveSql({ sql, explore, limit });
    assertLiveQuery(explore, metricQuery);
    const pipeline = planLiveQuery({
        explore,
        metricQuery,
        timezone: 'UTC',
        now: NOW,
    });
    expect(pipeline.local.kind).toBe('pass_through');
    return { metricQuery, compiled: getSingleLiveFetch(pipeline).compiled };
};

const refusalOf = async (run: () => Promise<unknown>) => {
    try {
        await run();
    } catch (e) {
        if (e instanceof ParameterError) {
            return { message: e.message, data: e.data };
        }
        throw e;
    }
    throw new Error('Expected a refusal');
};

describe('getLiveSqlTables', () => {
    it.each<[string, string[]]>([
        ['SELECT a FROM live.events', ['events']],
        ['SELECT a FROM LIVE.events e', ['events']],
        ['SELECT a FROM "live"."events"', ['events']],
        ['SELECT a FROM live.a, live.b', ['a', 'b']],
        ['SELECT a FROM (SELECT a FROM live.events) t', ['events']],
        ['SELECT a FROM analytics.events', []],
        ['SELECT a FROM events', []],
        ['SELECT a FROM {{ not sql }}', []],
    ])('%s reads %j', async (sql, tables) => {
        expect(await getLiveSqlTables(sql)).toEqual(tables);
    });
});

describe('SQL on SQL-kind live tables', async () => {
    const EVENTS = findExplore(
        await buildFixtureExplores('PostHog'),
        'posthog_events',
    );
    const salesforce = await buildFixtureExplores('Salesforce');
    const OPPORTUNITIES = findExplore(salesforce, 'salesforce_opportunities');

    it('runs a grouped PostHog query as HogQL', async () => {
        const { metricQuery, compiled } = await toVendorQuery(
            `SELECT posthog_events_event, posthog_events_event_count
             FROM live.posthog_events
             WHERE posthog_events_browser = 'Chrome'
             GROUP BY posthog_events_event
             ORDER BY posthog_events_event_count DESC
             LIMIT 10`,
            EVENTS,
        );

        expect(metricQuery).toMatchObject({
            exploreName: 'posthog_events',
            dimensions: ['posthog_events_event'],
            metrics: ['posthog_events_event_count'],
            sorts: [
                { fieldId: 'posthog_events_event_count', descending: true },
            ],
            limit: 10,
        });
        expect(Object.values(compiled.fieldIdsByColumn)).toEqual([
            'posthog_events_event',
            'posthog_events_event_count',
        ]);
        const hogql = String(compiled.query);
        expect(hogql).toContain('COUNT("posthog_events".uuid)');
        expect(hogql).toContain(
            `("posthog_events".properties.$browser) IN ('Chrome')`,
        );
        expect(hogql).toContain('GROUP BY 1');
        expect(hogql).toContain('ORDER BY c1 DESC');
    });

    it('runs a grouped Salesforce query as SOQL', async () => {
        const { compiled } = await toVendorQuery(
            `SELECT salesforce_opportunities_stage_name, salesforce_opportunities_count
             FROM live.salesforce_opportunities
             WHERE salesforce_opportunities_is_won = true
             GROUP BY salesforce_opportunities_stage_name`,
            OPPORTUNITIES,
        );

        expect(
            toSoql(
                salesforceRequestSchema.parse(
                    JSON.parse(String(compiled.query)),
                ),
                'Opportunity',
                2000,
            ).soql,
        ).toBe(
            'SELECT StageName c0, COUNT(Id) c1 FROM Opportunity WHERE IsWon = TRUE GROUP BY StageName LIMIT 2000',
        );
    });

    it('truncates a timestamp with no time frames of its own, as the model compiler would', async () => {
        const { metricQuery, compiled } = await toVendorQuery(
            `SELECT date_trunc('day', posthog_events_timestamp), posthog_events_event_count
             FROM live.posthog_events
             GROUP BY 1`,
            EVENTS,
        );

        expect(metricQuery.dimensions).toEqual([
            'posthog_events_timestamp_lql_day',
        ]);
        expect(metricQuery.customDimensions).toMatchObject([
            {
                id: 'posthog_events_timestamp_lql_day',
                sql: expect.stringContaining('toStartOfDay'),
            },
        ]);
        expect(String(compiled.query)).toContain('toStartOfDay');
    });

    it('refuses a week, whose first day differs between DuckDB and the vendor', async () => {
        await expect(
            compileLiveSql({
                sql: `SELECT date_trunc('week', posthog_events_timestamp) FROM live.posthog_events`,
                explore: EVENTS,
                limit: 10,
            }),
        ).rejects.toThrow(/week/);
    });

    it('takes the smaller of the SQL limit and the runner limit', async () => {
        const sql =
            'SELECT posthog_events_event FROM live.posthog_events LIMIT 50';
        expect(
            (await compileLiveSql({ sql, explore: EVENTS, limit: 10 })).limit,
        ).toBe(10);
        expect(
            (await compileLiveSql({ sql, explore: EVENTS, limit: 100 })).limit,
        ).toBe(50);
    });

    it.each<[string, string, string]>([
        [
            'a subquery',
            `SELECT salesforce_opportunities_stage_name FROM (
                SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities
             ) deals GROUP BY salesforce_opportunities_stage_name`,
            "Can't run this SQL on Salesforce: subqueries aren't supported on live tables. Query the live table itself.",
        ],
        [
            'two tables',
            'SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities, live.salesforce_accounts',
            "Can't run this SQL on Salesforce: it reads more than one table. Query one live table: the joins its model defines are already its columns.",
        ],
        [
            'a join',
            `SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities o
             JOIN live.salesforce_accounts a ON o.salesforce_opportunities_account_id = a.salesforce_accounts_record_id`,
            "Can't run this SQL on Salesforce: it reads more than one table. Query one live table: the joins its model defines are already its columns.",
        ],
        [
            'a window function',
            'SELECT salesforce_opportunities_stage_name, ROW_NUMBER() OVER () FROM live.salesforce_opportunities',
            "Can't run this SQL on Salesforce: window functions aren't supported on live tables.",
        ],
        [
            'a column selected twice',
            'SELECT salesforce_opportunities_stage_name, salesforce_opportunities_stage_name FROM live.salesforce_opportunities',
            "Can't run this SQL on Salesforce: it selects salesforce_opportunities_stage_name twice. Select each column once.",
        ],
        [
            'a renamed column',
            'SELECT salesforce_opportunities_stage_name AS stage FROM live.salesforce_opportunities',
            `Can't run this SQL on Salesforce: "stage" renames salesforce_opportunities_stage_name. Live tables return each column under its column key, so select it without AS.`,
        ],
    ])('refuses %s, naming it', async (_, sql, message) => {
        const refusal = await refusalOf(() =>
            compileLiveSql({ sql, explore: OPPORTUNITIES, limit: undefined }),
        );
        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.sql',
        });
        expect(refusal.message).toBe(message);
    });

    it('reads filters, qualified names, date parts and HAVING on COUNT(*)', async () => {
        const metricQuery = await compileLiveSql({
            sql: `SELECT o.salesforce_opportunities_stage_name,
                    date_trunc('month', live.salesforce_opportunities.salesforce_opportunities_created_at),
                    COUNT(*)
                 FROM live.salesforce_opportunities AS o
                 WHERE salesforce_opportunities_stage_name ILIKE '%won%'
                   AND salesforce_opportunities_close_date BETWEEN '2026-01-01' AND '2026-03-31'
                   AND salesforce_opportunities_region__c NOT IN ('EMEA')
                   AND salesforce_opportunities_created_at >= DATE '2026-01-01'
                 GROUP BY 1, 2
                 HAVING COUNT(*) > 5
                 ORDER BY COUNT(*) DESC NULLS LAST`,
            explore: OPPORTUNITIES,
            limit: undefined,
        });

        expect(metricQuery).toMatchObject({
            dimensions: [
                'salesforce_opportunities_stage_name',
                'salesforce_opportunities_created_at_month',
            ],
            metrics: ['salesforce_opportunities_count'],
            additionalMetrics: [],
            sorts: [
                {
                    fieldId: 'salesforce_opportunities_count',
                    descending: true,
                    nullsFirst: false,
                },
            ],
            limit: 500,
            filters: {
                dimensions: {
                    and: [
                        {
                            target: {
                                fieldId: 'salesforce_opportunities_stage_name',
                            },
                            operator: 'include',
                            values: ['won'],
                            caseSensitive: false,
                        },
                        {
                            and: [
                                {
                                    operator: 'greaterThanOrEqual',
                                    values: ['2026-01-01'],
                                },
                                {
                                    operator: 'lessThanOrEqual',
                                    values: ['2026-03-31'],
                                },
                            ],
                        },
                        { operator: 'notEquals', values: ['EMEA'] },
                        {
                            operator: 'greaterThanOrEqual',
                            values: ['2026-01-01'],
                        },
                    ],
                },
                metrics: {
                    and: [
                        {
                            target: {
                                fieldId: 'salesforce_opportunities_count',
                            },
                            operator: 'greaterThan',
                            values: [5],
                        },
                    ],
                },
            },
        });
    });

    it.each<[string, string, string]>([
        [
            'a column the table lacks',
            'SELECT salesforce_opportunities_nope FROM live.salesforce_opportunities',
            '"salesforce_opportunities_nope" isn\'t a column of Opportunities.',
        ],
        [
            "SQL DuckDB can't parse",
            'SELEC salesforce_opportunities_stage_name FROM live.salesforce_opportunities',
            'Can\'t run this SQL on Salesforce: it doesn\'t parse: syntax error at or near "SELEC".',
        ],
        [
            'an expression over columns',
            'SELECT salesforce_opportunities_sum_amount * 2 FROM live.salesforce_opportunities',
            "Can't run this SQL on Salesforce: the * operator isn't a column of Opportunities. Expressions over columns aren't supported on live tables.",
        ],
        [
            'a filter on a total in WHERE',
            'SELECT salesforce_opportunities_count FROM live.salesforce_opportunities WHERE salesforce_opportunities_count > 1',
            "Can't run this SQL on Salesforce: WHERE can't filter the total salesforce_opportunities_count. Filter it in HAVING.",
        ],
        [
            'a GROUP BY on a column not selected',
            'SELECT salesforce_opportunities_count FROM live.salesforce_opportunities GROUP BY salesforce_opportunities_stage_name',
            "Can't run this SQL on Salesforce: GROUP BY salesforce_opportunities_stage_name isn't in the SELECT list. Select it too.",
        ],
        [
            'a LIKE pattern with a wildcard inside',
            "SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities WHERE salesforce_opportunities_stage_name LIKE 'a%b'",
            "Can't run this SQL on Salesforce: LIKE 'a%b' isn't supported on live tables. Use '%text%', 'text%', '%text' or 'text'.",
        ],
    ])('refuses %s, naming it', async (_, sql, message) => {
        const refusal = await refusalOf(() =>
            compileLiveSql({ sql, explore: OPPORTUNITIES, limit: undefined }),
        );
        expect(refusal.message).toBe(message);
    });

    it('reads COUNT(*) as the table Count', async () => {
        const { metricQuery, compiled } = await toVendorQuery(
            `SELECT salesforce_opportunities_stage_name, COUNT(*)
             FROM live.salesforce_opportunities
             GROUP BY salesforce_opportunities_stage_name
             ORDER BY 2 DESC`,
            OPPORTUNITIES,
        );

        expect(metricQuery).toMatchObject({
            metrics: ['salesforce_opportunities_count'],
            additionalMetrics: [],
            sorts: [
                { fieldId: 'salesforce_opportunities_count', descending: true },
            ],
        });

        expect(
            toSoql(
                salesforceRequestSchema.parse(
                    JSON.parse(String(compiled.query)),
                ),
                'Opportunity',
                2000,
            ).soql,
        ).toBe(
            'SELECT StageName c0, COUNT(Id) c1 FROM Opportunity GROUP BY StageName ORDER BY COUNT(Id) DESC NULLS LAST LIMIT 2000',
        );
    });
});

describe('SQL on Records live tables', async () => {
    const DEALS = findExplore(
        await buildFixtureExplores('HubSpot'),
        'hubspot_deals',
    );

    it('fetches records with the filters HubSpot applies, then groups and counts them locally', async () => {
        const sql = `SELECT hubspot_deals_dealstage, COUNT(*)
             FROM live.hubspot_deals
             WHERE hubspot_deals_created_at > '2026-01-01'
             GROUP BY hubspot_deals_dealstage`;
        const metricQuery = await compileLiveSql({
            sql,
            explore: DEALS,
            limit: undefined,
        });
        assertLiveQuery(DEALS, metricQuery);
        const pipeline = planLiveQuery({
            explore: DEALS,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });

        expect(metricQuery.metrics).toEqual(['hubspot_deals_count']);
        expect(pipeline.local.kind).toBe('regroup');
        expect(
            JSON.parse(String(getSingleLiveFetch(pipeline).compiled.query)),
        ).toMatchObject({
            kind: 'records',
            object: 'deals',
            columns: [
                { name: 'dealstage', type: 'string' },
                { name: 'id', type: 'string' },
            ],
            filters: [
                {
                    propertyName: 'createdAt',
                    operator: 'GTE',
                    value: String(Date.parse('2026-01-02T00:00:00Z')),
                },
            ],
        });
    });

    it('refuses COUNT(*) on a table without a Count, naming it', async () => {
        const withoutCount: Explore = {
            ...DEALS,
            tables: {
                ...DEALS.tables,
                [DEALS.baseTable]: {
                    ...DEALS.tables[DEALS.baseTable],
                    metrics: {},
                },
            },
        };
        const refusal = await refusalOf(() =>
            compileLiveSql({
                sql: 'SELECT hubspot_deals_dealstage, COUNT(*) FROM live.hubspot_deals GROUP BY 1',
                explore: withoutCount,
                limit: undefined,
            }),
        );

        expect(refusal.message).toBe(
            "Can't run this SQL on HubSpot: COUNT(*) isn't a metric of Deals, and HubSpot can't compute it in SQL. Select one of its metrics, or add COUNT(*) to its model as a metric.",
        );
    });

    it('refuses a total HubSpot has no metric for, naming it', async () => {
        const refusal = await refusalOf(() =>
            compileLiveSql({
                sql: 'SELECT hubspot_deals_dealstage, SUM(hubspot_deals_amount) FROM live.hubspot_deals GROUP BY 1',
                explore: DEALS,
                limit: undefined,
            }),
        );

        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.sql',
        });
        expect(refusal.message).toBe(
            "Can't run this SQL on HubSpot: SUM(amount) isn't a metric of Deals, and HubSpot can't compute it in SQL. Select one of its metrics, or add SUM(amount) to its model as a metric.",
        );
    });
});

describe('SQL on Reports live tables', async () => {
    const [PERFORMANCE] = await buildFixtureExplores('Search Console');
    const table = `live.${PERFORMANCE.name}`;
    const field = (name: string) => `${PERFORMANCE.name}_${name}`;

    const compile = (sql: string) =>
        compileLiveSql({ sql, explore: PERFORMANCE, limit: undefined });

    it('asks the vendor for the GROUP BY grain, reading SUM over an additive column as the column', async () => {
        const { metricQuery, compiled } = await toVendorQuery(
            `SELECT ${field('date')}, SUM(${field('clicks')})
             FROM ${table}
             GROUP BY 1`,
            PERFORMANCE,
        );

        expect(metricQuery).toMatchObject({
            dimensions: [field('date')],
            metrics: [field('clicks')],
            additionalMetrics: [],
        });
        const request = JSON.parse(String(compiled.query));
        expect(request.dimensions).toEqual(['date']);
        expect(Object.values(compiled.fieldIdsByColumn)).toEqual([
            field('date'),
            field('clicks'),
        ]);
    });

    it.each(['MIN', 'MAX', 'SUM'])(
        'reads %s over an additive column as its value at the grain',
        async (aggregate) => {
            const metricQuery = await compile(
                `SELECT ${field('country')}, ${aggregate}(${field('impressions')})
                 FROM ${table}
                 GROUP BY ${field('country')}
                 HAVING ${aggregate}(${field('impressions')}) > 10
                 ORDER BY 2 DESC`,
            );

            expect(metricQuery).toMatchObject({
                dimensions: [field('country')],
                metrics: [field('impressions')],
                sorts: [{ fieldId: field('impressions'), descending: true }],
                additionalMetrics: [],
            });
            expect(metricQuery.filters.metrics).toMatchObject({
                and: [{ target: { fieldId: field('impressions') } }],
            });
        },
    );

    it("reads a bare non-additive column under GROUP BY as the vendor's value at that grain", async () => {
        const { metricQuery } = await toVendorQuery(
            `SELECT ${field('device')}, ${field('ctr')}, ${field('position')}
             FROM ${table}
             GROUP BY ${field('device')}`,
            PERFORMANCE,
        );

        expect(metricQuery).toMatchObject({
            dimensions: [field('device')],
            metrics: [field('ctr'), field('position')],
            additionalMetrics: [],
        });
    });

    it.each<[string, string, string]>([
        [
            'COUNT(*), which has no rows to count',
            `SELECT ${field('date')}, COUNT(*) FROM ${table} GROUP BY 1`,
            "COUNT(*) has no rows to count on {label}: each row is the vendor's total at the GROUP BY grain. Select one of its columns, such as a count the vendor reports",
        ],
        [
            'SUM over a non-additive column',
            `SELECT ${field('date')}, SUM(${field('ctr')}) FROM ${table} GROUP BY 1`,
            `SUM(${field('ctr')}) can't run on {label}: ${field('ctr')} isn't additive, so its values don't add up across rows. Select ${field('ctr')} without an aggregate for the vendor's value at the GROUP BY grain`,
        ],
        [
            'MAX over a non-additive column in HAVING',
            `SELECT ${field('date')}, ${field('position')} FROM ${table} GROUP BY 1 HAVING MAX(${field('position')}) < 3`,
            `MAX(${field('position')}) can't run on {label}: ${field('position')} isn't additive, so its values don't add up across rows. Select ${field('position')} without an aggregate for the vendor's value at the GROUP BY grain`,
        ],
        [
            'AVG',
            `SELECT ${field('date')}, AVG(${field('clicks')}) FROM ${table} GROUP BY 1`,
            `AVG(${field('clicks')}) can't run on {label}: the vendor's values at the GROUP BY grain can't be recombined that way. Use SUM, MIN or MAX over an additive column, or select ${field('clicks')} under GROUP BY for the vendor's value`,
        ],
        [
            'COUNT(DISTINCT)',
            `SELECT ${field('date')}, COUNT(DISTINCT ${field('query')}) FROM ${table} GROUP BY 1`,
            `COUNT(DISTINCT ${field('query')}) can't run on {label}: the vendor's values at the GROUP BY grain can't be recombined that way. Use SUM, MIN or MAX over an additive column, or select ${field('query')} under GROUP BY for the vendor's value`,
        ],
        [
            'SUM over a dimension',
            `SELECT SUM(${field('country')}) FROM ${table}`,
            `SUM(${field('country')}) aggregates ${field('country')}, which isn't a vendor total. Group by ${field('country')} instead`,
        ],
    ])('refuses %s', async (_, sql, message) => {
        expect((await refusalOf(() => compile(sql))).message).toBe(
            `Can't run this SQL on Search Console: ${message.replace(
                '{label}',
                PERFORMANCE.label,
            )}.`,
        );
    });
});
