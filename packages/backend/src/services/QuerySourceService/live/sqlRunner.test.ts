import { ParameterError, type Explore } from '@lightdash/common';
import { assertLiveQuery } from './explores/definition';
import {
    salesforceRequestSchema,
    toSoql,
} from './integrations/salesforce/soql';
import { buildFixtureExplores, findExplore } from './liveExplores.fixtures';
import { compileLqlSelect } from './lql/compile';
import { parseLql } from './lql/parse';
import { validateLqlStatement } from './lql/tree';
import { getSingleLiveFetch, planLiveQuery } from './pipeline/plan';
import { getLiveIntegration } from './registry';
import {
    compileLiveSql,
    compileLiveSqlRows,
    getLiveSqlTables,
} from './sqlRunner';

const NOW = new Date('2026-11-23T12:00:00Z');

/** What the vendor is sent for a SQL query, after the planner: the whole query, no local step. */
const toVendorQuery = async (sql: string, explore: Explore, limit?: number) => {
    const { metricQuery, local } = await compileLiveSql({
        sql,
        explore,
        limit,
    });
    expect(local).toBeNull();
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
        [
            'SELECT a FROM live.events WHERE b = ${lightdash.parameters.b}',
            ['events'],
        ],
        [
            'SELECT a FROM live.events WHERE b IN (${ld.attributes.team})',
            ['events'],
        ],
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

    it.each(['>=', '<='])(
        'pushes %s on a PostHog date as an inclusive bound, in place of the default dates',
        async (operator) => {
            const { compiled } = await toVendorQuery(
                `SELECT posthog_events_event_count
                 FROM live.posthog_events
                 WHERE posthog_events_date ${operator} DATE '2026-11-01'`,
                EVENTS,
            );

            const hogql = String(compiled.query);
            expect(hogql).toContain(
                `(toDate("posthog_events".timestamp)) ${operator} ('2026-11-01')`,
            );
            expect(hogql).not.toContain('2026-10-');
        },
    );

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

    it('truncates to a week in DuckDB, whose first day differs from the vendor', async () => {
        const { metricQuery, local } = await compileLiveSql({
            sql: `SELECT date_trunc('week', posthog_events_timestamp) FROM live.posthog_events`,
            explore: EVENTS,
            limit: 10,
        });

        expect(metricQuery.dimensions).toEqual(['posthog_events_timestamp']);
        expect(metricQuery.metrics).toEqual(['posthog_events_event_count']);
        expect(local?.sql).toContain('date_trunc');
    });

    it('takes the smaller of the SQL limit and the runner limit', async () => {
        const sql =
            'SELECT posthog_events_event FROM live.posthog_events GROUP BY 1 LIMIT 50';
        expect(
            (await compileLiveSql({ sql, explore: EVENTS, limit: 10 }))
                .metricQuery.limit,
        ).toBe(10);
        expect(
            (await compileLiveSql({ sql, explore: EVENTS, limit: 100 }))
                .metricQuery.limit,
        ).toBe(50);
    });

    it.each<[string, string, string]>([
        [
            'two tables',
            'SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities, live.salesforce_accounts',
            "Can't run this SQL on Salesforce: it reads more than one live table: live.salesforce_opportunities and live.salesforce_accounts. Query each on its own.",
        ],
        [
            'a join',
            `SELECT salesforce_opportunities_stage_name FROM live.salesforce_opportunities o
             JOIN live.salesforce_accounts a ON o.salesforce_opportunities_account_id = a.salesforce_accounts_record_id`,
            "Can't run this SQL on Salesforce: it reads more than one live table: live.salesforce_opportunities and live.salesforce_accounts. Query each on its own.",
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
        const { metricQuery } = await compileLiveSql({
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
            limit: getLiveIntegration(OPPORTUNITIES.apiSource!.integration)
                .query.limits.maxRows,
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
                            operator: 'greaterThanOrEqual',
                            values: ['2026-01-01'],
                        },
                        {
                            operator: 'lessThanOrEqual',
                            values: ['2026-03-31'],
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
            'an expression over a total in the SELECT reading the table',
            'SELECT salesforce_opportunities_sum_amount * 2 FROM live.salesforce_opportunities',
            "Can't run this SQL on Salesforce: Amount (sum) is a total Salesforce computes over a group of rows, so the SELECT reading it from live.salesforce_opportunities can only select fields, filter, group and sort: read it in a CTE, and compute the rest over that.",
        ],
        [
            'a filter on a total in WHERE',
            'SELECT salesforce_opportunities_count FROM live.salesforce_opportunities WHERE salesforce_opportunities_count > 1',
            "Can't run this SQL on Salesforce: Count is a total Salesforce computes over a group of rows, so the SELECT reading it from live.salesforce_opportunities can only select fields, filter, group and sort: read it in a CTE, and compute the rest over that.",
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
        const { metricQuery } = await compileLiveSql({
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

    it('counts records with COUNT(*) on a table without a Count', async () => {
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
        const { metricQuery, local } = await compileLiveSql({
            sql: 'SELECT hubspot_deals_dealstage, COUNT(*) FROM live.hubspot_deals GROUP BY 1',
            explore: withoutCount,
            limit: undefined,
        });

        // HubSpot lists its deals, one row each, and DuckDB counts them
        expect(metricQuery.dimensions).toEqual(['hubspot_deals_dealstage']);
        expect(metricQuery.metrics).toEqual([]);
        expect(local?.expand).toBeUndefined();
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

    it('refuses to chart SQL on a Reports table, which a chart would wrap', async () => {
        const refusal = await refusalOf(() =>
            compileLiveSqlRows({
                sql: `SELECT ${field('date')}, ${field('clicks')} FROM ${table} GROUP BY 1`,
                explore: PERFORMANCE,
                limit: undefined,
            }),
        );

        expect(refusal.message).toBe(
            "Can't chart this SQL on Search Console: Search performance is a Reports table, whose rows are the vendor's totals, so its SQL can't be pivoted or wrapped. Run it in the SQL runner, or chart Search performance from the explorer.",
        );
    });

    it("refuses SQL DuckDB would run over a Reports table's rows, which are the vendor's totals", async () => {
        const refusal = await refusalOf(() =>
            compile(
                `WITH daily AS (
                     SELECT ${field('date')}, ${field('clicks')}
                     FROM ${table}
                     GROUP BY 1
                 )
                 SELECT AVG(${field('clicks')}) FROM daily`,
            ),
        );

        expect(refusal.message).toBe(
            "Can't run this SQL on Search Console: CTEs (WITH) aren't supported on live tables.",
        );
    });

    it.each(['SUM'])(
        'reads %s over an additive column as its value at the grain',
        async (aggregate) => {
            const { metricQuery } = await compile(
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

    it('reads BETWEEN beside another condition as rules of one AND group', async () => {
        const { metricQuery } = await toVendorQuery(
            `SELECT ${field('country')}, ${field('clicks')}
             FROM ${table}
             WHERE ${field('date')} BETWEEN '2026-11-01' AND '2026-11-07' AND ${field('country')} = 'gbr'
             GROUP BY 1`,
            PERFORMANCE,
        );

        expect(metricQuery.filters.dimensions).toMatchObject({
            and: [
                {
                    target: { fieldId: field('date') },
                    operator: 'greaterThanOrEqual',
                },
                {
                    target: { fieldId: field('date') },
                    operator: 'lessThanOrEqual',
                },
                { target: { fieldId: field('country') }, operator: 'equals' },
            ],
        });
    });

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
            `SUM(${field('ctr')}) combines ${field('ctr')} across rows, and ${field('ctr')} isn't additive. Select ${field('ctr')} without an aggregate for the vendor's value at the GROUP BY grain`,
        ],
        [
            'MIN over an additive column, which would read its total',
            `SELECT ${field('country')}, MIN(${field('impressions')}) FROM ${table} GROUP BY 1`,
            `MIN(${field('impressions')}) would read each group's total, not its smallest: Reports columns are already totals per group. Use SUM(${field('impressions')}) or select ${field('impressions')}`,
        ],
        [
            'MAX in HAVING',
            `SELECT ${field('date')}, ${field('position')} FROM ${table} GROUP BY 1 HAVING MAX(${field('position')}) < 3`,
            `MAX(${field('position')}) would read each group's total, not its largest: Reports columns are already totals per group. Use SUM(${field('position')}) or select ${field('position')}`,
        ],
        [
            'AVG',
            `SELECT ${field('date')}, AVG(${field('clicks')}) FROM ${table} GROUP BY 1`,
            `AVG(${field('clicks')}) would recombine the vendor's values at the GROUP BY grain, which don't combine that way. Use SUM over an additive column, or select ${field('clicks')} under GROUP BY for the vendor's value`,
        ],
        [
            'COUNT(DISTINCT)',
            `SELECT ${field('date')}, COUNT(DISTINCT ${field('query')}) FROM ${table} GROUP BY 1`,
            `COUNT(DISTINCT ${field('query')}) would recombine the vendor's values at the GROUP BY grain, which don't combine that way. Use SUM over an additive column, or select ${field('query')} under GROUP BY for the vendor's value`,
        ],
        [
            'MIN over a dimension',
            `SELECT MIN(${field('date')}) FROM ${table}`,
            `MIN(${field('date')}) aggregates ${field('date')}, which isn't a vendor total. Group by ${field('date')} instead`,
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

describe("DATE_TRUNC('week', ...) on live tables", async () => {
    const REPORT = findExplore(
        await buildFixtureExplores('Google Analytics'),
        'google_analytics_report',
    );
    const PERFORMANCE = findExplore(
        await buildFixtureExplores('Google Ads'),
        'google_ads_performance',
    );
    const EVENTS = findExplore(
        await buildFixtureExplores('PostHog'),
        'posthog_events',
    );

    it.each([
        [
            REPORT,
            'google_analytics_report_date',
            'google_analytics_report_sessions',
        ],
        [
            PERFORMANCE,
            'google_ads_performance_date',
            'SUM(google_ads_performance_cost)',
        ],
    ])(
        "reads the vendor's own Monday weeks on %s",
        async (explore, date, metric) => {
            const { metricQuery } = await toVendorQuery(
                `SELECT date_trunc('week', ${date}), ${metric}
                 FROM live.${explore.name}
                 GROUP BY 1`,
                explore,
            );

            expect(metricQuery.dimensions).toEqual([`${date}_week`]);
            expect(metricQuery.customDimensions ?? []).toEqual([]);
        },
    );

    it('refuses weeks whose first day it can’t vouch for, naming the week column', async () => {
        const select = validateLqlStatement(
            await parseLql(
                `SELECT date_trunc('week', google_analytics_report_date), google_analytics_report_sessions
                 FROM live.google_analytics_report
                 GROUP BY 1`,
            ),
        );

        expect(() =>
            compileLqlSelect(select, REPORT, {
                maxRows: 10_000,
                reports: { isAdditive: () => true, weekStart: null },
            }),
        ).toThrow(
            "Report's weeks may not start on Monday, as DATE_TRUNC('week', ...) does. Select google_analytics_report_date_week for its own weeks",
        );
    });
});

describe('plain column names on live tables', async () => {
    const [PERFORMANCE] = await buildFixtureExplores('Search Console');
    const DEALS = findExplore(
        await buildFixtureExplores('HubSpot'),
        'hubspot_deals',
    );
    const table = `live.${PERFORMANCE.name}`;
    const field = (name: string) => `${PERFORMANCE.name}_${name}`;

    it('reads plain names as their fields, returning bare columns under the names SQL gives them', async () => {
        const byName = await compileLiveSql({
            sql: `SELECT date, SUM(clicks) FROM ${table} GROUP BY 1 LIMIT 10`,
            explore: PERFORMANCE,
            limit: 10,
        });
        const byFieldId = await toVendorQuery(
            `SELECT ${field('date')}, SUM(${field('clicks')}) FROM ${table} GROUP BY 1 LIMIT 10`,
            PERFORMANCE,
            10,
        );

        expect(byName.metricQuery).toEqual(byFieldId.metricQuery);
        expect(byName.local).toMatchObject({
            prepare: [],
            fieldIds: [field('date'), field('clicks')],
            limit: 10,
        });
        expect(byName.local?.sql).toContain('AS "date"');
        expect(byName.local?.sql).toContain(`AS "${field('clicks')}"`);
    });

    it.each([
        ['an alias', `SELECT t.clicks FROM ${table} AS t`],
        ['the table', `SELECT ${table}.clicks FROM ${table}`],
    ])('reads a plain name qualified by %s', async (_, sql) => {
        const { metricQuery, local } = await compileLiveSql({
            sql,
            explore: PERFORMANCE,
            limit: undefined,
        });

        expect(metricQuery.metrics).toEqual([field('clicks')]);
        expect(local?.fieldIds).toEqual([field('clicks')]);
    });

    it('refuses a plain name that fields of two joined tables share, naming both', async () => {
        const base = PERFORMANCE.tables[PERFORMANCE.baseTable];
        const rename = <T extends { table: string }>(
            items: Record<string, T>,
        ): Record<string, T> =>
            Object.fromEntries(
                Object.entries(items).map(([name, item]) => [
                    name,
                    { ...item, table: 'other' },
                ]),
            );
        const joined: Explore = {
            ...PERFORMANCE,
            tables: {
                ...PERFORMANCE.tables,
                other: {
                    ...base,
                    name: 'other',
                    dimensions: rename(base.dimensions),
                    metrics: rename(base.metrics),
                },
            },
        };
        const refusal = await refusalOf(() =>
            compileLiveSql({
                sql: `SELECT clicks FROM ${table}`,
                explore: joined,
                limit: undefined,
            }),
        );

        expect(refusal.message).toBe(
            `Can't run this SQL on Search Console: "clicks" names ${field('clicks')}, other_clicks. Select the one you mean by its field id.`,
        );
    });

    it('reads plain names on a Records table, grouped locally', async () => {
        const { metricQuery, local } = await compileLiveSql({
            sql: `SELECT dealstage, COUNT(*) AS deals FROM live.hubspot_deals WHERE created_at > '2026-01-01' GROUP BY dealstage`,
            explore: DEALS,
            limit: undefined,
        });

        expect(metricQuery.dimensions).toContain('hubspot_deals_dealstage');
        expect(metricQuery.filters.dimensions).toMatchObject({
            and: [{ target: { fieldId: 'hubspot_deals_created_at' } }],
        });
        expect(local?.sql).toContain('dealstage');
    });

    it('returns plain-named columns of a Records table row by row under their names', async () => {
        const { local } = await compileLiveSql({
            sql: 'SELECT dealstage, amount FROM live.hubspot_deals',
            explore: DEALS,
            limit: undefined,
        });

        expect(local?.sql).toContain('AS "dealstage"');
        expect(local?.sql).toContain('AS "amount"');
    });
});

describe('AS names on live tables', async () => {
    const [PERFORMANCE] = await buildFixtureExplores('Search Console');
    const DEALS = findExplore(
        await buildFixtureExplores('HubSpot'),
        'hubspot_deals',
    );
    const table = `live.${PERFORMANCE.name}`;
    const field = (name: string) => `${PERFORMANCE.name}_${name}`;

    it('returns a Reports table’s columns under their AS names, grouped and sorted by them', async () => {
        const named = await compileLiveSql({
            sql: `SELECT date AS day, SUM(clicks) AS total FROM ${table} GROUP BY day ORDER BY total DESC`,
            explore: PERFORMANCE,
            limit: undefined,
        });
        const { metricQuery } = await compileLiveSql({
            sql: `SELECT ${field('date')}, SUM(${field('clicks')}) FROM ${table} GROUP BY 1 ORDER BY 2 DESC`,
            explore: PERFORMANCE,
            limit: undefined,
        });

        expect(named.metricQuery).toEqual(metricQuery);
        expect(named.local?.fieldIds).toEqual([field('date'), field('clicks')]);
        expect(named.local?.sql).toContain('AS "day"');
        expect(named.local?.sql).toContain('AS "total"');
    });

    it('sorts by an AS name before a column of the same name, as DuckDB does', async () => {
        const { metricQuery, local } = await compileLiveSql({
            sql: `SELECT clicks AS impressions, impressions AS clicks FROM ${table} ORDER BY clicks DESC`,
            explore: PERFORMANCE,
            limit: undefined,
        });

        expect(metricQuery.sorts).toEqual([
            { fieldId: field('impressions'), descending: true },
        ]);
        expect(local?.fieldIds).toEqual([
            field('clicks'),
            field('impressions'),
        ]);
    });

    it('groups a Records table by an AS name, sending the vendor the field', async () => {
        const { metricQuery, local } = await compileLiveSql({
            sql: 'SELECT dealstage AS stage, COUNT(*) AS deals FROM live.hubspot_deals GROUP BY stage ORDER BY deals DESC',
            explore: DEALS,
            limit: undefined,
        });

        expect(metricQuery.dimensions).toContain('hubspot_deals_dealstage');
        expect(local?.sql).toContain('stage');
        expect(local?.sql).toContain('deals');
    });
});

describe('row reads on live tables', async () => {
    const [PERFORMANCE] = await buildFixtureExplores('Search Console');
    const table = `live.${PERFORMANCE.name}`;
    const { maxRows } = getLiveIntegration(PERFORMANCE.apiSource!.integration)
        .query.limits;
    const run = (sql: string, limit?: number) =>
        compileLiveSql({ sql, explore: PERFORMANCE, limit });

    it('reads every row up to the cap without a LIMIT, with or without an alias', async () => {
        const plain = await run(`SELECT query, clicks FROM ${table}`);
        const aliased = await run(
            `SELECT query AS q, clicks AS c FROM ${table}`,
        );

        expect(plain.metricQuery.limit).toBe(maxRows);
        expect(plain.readsEveryRow).toBe(true);
        expect(aliased.metricQuery).toEqual(plain.metricQuery);
        expect(aliased.readsEveryRow).toBe(true);
    });

    it('keeps a LIMIT at or below the cap', async () => {
        const { metricQuery, readsEveryRow } = await run(
            `SELECT query AS q, clicks FROM ${table} LIMIT 25`,
        );

        expect(metricQuery.limit).toBe(25);
        expect(readsEveryRow).toBe(false);
    });

    it('reads every row up to the cap, or refuses, for a LIMIT above it', async () => {
        const { metricQuery, readsEveryRow } = await run(
            `SELECT query, clicks FROM ${table} LIMIT ${maxRows + 1}`,
        );

        expect(metricQuery.limit).toBe(maxRows);
        expect(readsEveryRow).toBe(true);
    });

    it('refuses SELECT * on a Reports table, listing its columns', async () => {
        const refusal = await refusalOf(() => run(`SELECT * FROM ${table}`));

        expect(refusal.message).toMatch(
            /SELECT \* has no rows to list on .+\. Select the columns to read from .*\bclicks\b/,
        );
    });

    it('shows the display limit in DuckDB without narrowing the read', async () => {
        const { metricQuery, local, readsEveryRow } = await run(
            `SELECT query, clicks FROM ${table}`,
            10,
        );

        expect(metricQuery.limit).toBe(maxRows);
        expect(readsEveryRow).toBe(true);
        expect(local).toMatchObject({ prepare: [], limit: 10 });
    });
});
