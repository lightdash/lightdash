import {
    DimensionType,
    getDimensions,
    getItemId,
    ParameterError,
    type Explore,
} from '@lightdash/common';
import { assertLiveQuery } from '../explores/definition';
import {
    salesforceRequestSchema,
    toSoql,
} from '../integrations/salesforce/soql';
import { buildFixtureExplores, findExplore } from '../liveExplores.fixtures';
import { toLiveFetchRows, type LiveRows } from '../pipeline/pipeline';
import {
    getSingleLiveFetch,
    planLiveQuery,
    readEveryLiveRow,
} from '../pipeline/plan';
import { runLiveSqlLocalStep } from '../pipeline/sqlQuery';
import { getLiveSqlNotices } from '../query/notices';
import { compileLiveSql } from '../sqlRunner';

const NOW = new Date('2026-11-23T12:00:00Z');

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

/** Rows the live query hands the local step, keyed by field id. */
const toRows = (rows: Record<string, unknown>[]): LiveRows => ({
    rows,
    columns: Object.fromEntries(
        Object.keys(rows[0] ?? {}).map((fieldId) => [
            fieldId,
            { reference: fieldId, type: DimensionType.STRING },
        ]),
    ),
});

/** Compiles SQL, then runs its local step over `rows` as the vendor's answer. */
const runSql = async (
    sql: string,
    explore: Explore,
    rows: Record<string, unknown>[],
) => {
    const compiled = await compileLiveSql({ sql, explore, limit: undefined });
    if (!compiled.local) throw new Error('Expected a local step');
    const result = await runLiveSqlLocalStep({
        local: compiled.local,
        rows: toRows(rows),
        limit: compiled.local.limit,
        label: 'Test',
    });
    return { compiled, result };
};

describe('full SQL on live tables', async () => {
    const OPPORTUNITIES = findExplore(
        await buildFixtureExplores('Salesforce'),
        'salesforce_opportunities',
    );
    const DEALS = findExplore(
        await buildFixtureExplores('HubSpot'),
        'hubspot_deals',
    );
    const EVENTS = findExplore(
        await buildFixtureExplores('PostHog'),
        'posthog_events',
    );

    it('answers a CTE in one SOQL query and runs CASE, division and RANK() in DuckDB', async () => {
        const { compiled, result } = await runSql(
            `WITH o AS (
                SELECT salesforce_opportunities_stage_name AS stage,
                       salesforce_opportunities_sum_amount AS amount,
                       salesforce_opportunities_count AS deals
                FROM live.salesforce_opportunities
                WHERE salesforce_opportunities_is_won = true
                GROUP BY 1
             )
             SELECT stage,
                    CASE WHEN amount >= 1000 THEN 'big' ELSE 'small' END AS size,
                    amount / deals AS average,
                    RANK() OVER (ORDER BY amount DESC) AS place
             FROM o
             ORDER BY place`,
            OPPORTUNITIES,
            [
                {
                    salesforce_opportunities_stage_name: 'Won',
                    salesforce_opportunities_sum_amount: 3000,
                    salesforce_opportunities_count: 3,
                },
                {
                    salesforce_opportunities_stage_name: 'Lost',
                    salesforce_opportunities_sum_amount: 500,
                    salesforce_opportunities_count: 5,
                },
            ],
        );

        expect(compiled.metricQuery).toMatchObject({
            dimensions: ['salesforce_opportunities_stage_name'],
            metrics: [
                'salesforce_opportunities_sum_amount',
                'salesforce_opportunities_count',
            ],
            sorts: [],
            limit: 9999,
        });
        expect(compiled.readsEveryRow).toBe(true);
        assertLiveQuery(OPPORTUNITIES, compiled.metricQuery);
        const pipeline = planLiveQuery({
            explore: OPPORTUNITIES,
            metricQuery: compiled.metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        expect(pipeline.local.kind).toBe('pass_through');
        expect(
            toSoql(
                salesforceRequestSchema.parse(
                    JSON.parse(
                        String(getSingleLiveFetch(pipeline).compiled.query),
                    ),
                ),
                'Opportunity',
                9999,
            ).soql,
        ).toBe(
            'SELECT StageName c0, SUM(Amount) c1, COUNT(Id) c2 FROM Opportunity WHERE IsWon = TRUE GROUP BY StageName LIMIT 9999',
        );
        expect(result.rows).toEqual([
            { stage: 'Won', size: 'big', average: 1000, place: 1 },
            { stage: 'Lost', size: 'small', average: 100, place: 2 },
        ]);
        expect(result.columns.average.type).toBe(DimensionType.NUMBER);
    });

    it('runs a window function over HubSpot records, read one row each', async () => {
        const { compiled, result } = await runSql(
            `SELECT hubspot_deals_dealname AS deal,
                    hubspot_deals_amount AS amount,
                    RANK() OVER (ORDER BY hubspot_deals_amount DESC) AS place
             FROM live.hubspot_deals
             WHERE hubspot_deals_dealstage = 'won'
             ORDER BY place, deal`,
            DEALS,
            [
                {
                    hubspot_deals_dealname: 'A',
                    hubspot_deals_amount: 10,
                    hubspot_deals_dealstage: 'won',
                },
                {
                    hubspot_deals_dealname: 'B',
                    hubspot_deals_amount: 30,
                    hubspot_deals_dealstage: 'won',
                },
                {
                    hubspot_deals_dealname: 'A',
                    hubspot_deals_amount: 10,
                    hubspot_deals_dealstage: 'won',
                },
            ],
        );

        // The fields it reads, one row per deal, with the filter HubSpot can apply
        expect(compiled.metricQuery).toMatchObject({
            dimensions: [
                'hubspot_deals_dealname',
                'hubspot_deals_dealstage',
                'hubspot_deals_amount',
            ],
            metrics: [],
            filters: {
                dimensions: {
                    and: [
                        {
                            target: { fieldId: 'hubspot_deals_dealstage' },
                            operator: 'equals',
                            values: ['won'],
                        },
                    ],
                },
            },
            limit: 1000,
        });
        // Two identical deals stay two rows
        expect(result.rows).toEqual([
            { deal: 'B', amount: 30, place: 1 },
            { deal: 'A', amount: 10, place: 2 },
            { deal: 'A', amount: 10, place: 2 },
        ]);
    });

    it('refuses past the row cap, naming fields that narrow it, rather than read part of the rows', async () => {
        const { metricQuery } = await compileLiveSql({
            sql: 'SELECT hubspot_deals_dealname, RANK() OVER (ORDER BY hubspot_deals_amount) FROM live.hubspot_deals',
            explore: DEALS,
            limit: undefined,
        });
        const pipeline = readEveryLiveRow(
            DEALS,
            planLiveQuery({
                explore: DEALS,
                metricQuery,
                timezone: 'UTC',
                now: NOW,
            }),
        );
        const fetch = getSingleLiveFetch(pipeline);

        const refusal = await refusalOf(async () =>
            toLiveFetchRows({
                fetch,
                result: {
                    rows: [],
                    columns: [],
                    hasMoreRows: true,
                    bytesRead: null,
                },
                fields: {},
                label: 'HubSpot',
                maxRows: 1000,
            }),
        );
        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.row_limit',
        });
        expect(refusal.message).toMatch(
            /more than 1,000 rows.*Filter by .+ to narrow it\.$/,
        );
    });

    it('refuses when the groups it reads count more rows than the cap', async () => {
        const refusal = await refusalOf(() =>
            runSql(
                `SELECT posthog_events_event, COUNT(*) OVER () FROM live.posthog_events`,
                EVENTS,
                [
                    {
                        posthog_events_event: 'pageview',
                        posthog_events_event_count: 60000,
                    },
                ],
            ),
        );

        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.row_limit',
        });
        expect(refusal.message).toMatch(
            /^Test has 60,000 rows for this SQL to read, and SQL on a live table reads at most 49,999\. Filter by .+ to narrow it\.$/,
        );
    });

    it('runs over no rows when the live query returns none', async () => {
        const { result } = await runSql(
            `SELECT hubspot_deals_dealname, RANK() OVER (ORDER BY hubspot_deals_amount) AS place FROM live.hubspot_deals`,
            DEALS,
            [],
        );
        expect(result.rows).toEqual([]);
    });

    it('computes a total HubSpot has no metric for over its records', async () => {
        const { result } = await runSql(
            `SELECT hubspot_deals_dealstage AS stage, SUM(hubspot_deals_amount) AS total
             FROM live.hubspot_deals GROUP BY 1 ORDER BY 1`,
            DEALS,
            [
                { hubspot_deals_dealstage: 'won', hubspot_deals_amount: 10 },
                { hubspot_deals_dealstage: 'won', hubspot_deals_amount: 20 },
                { hubspot_deals_dealstage: 'lost', hubspot_deals_amount: 5 },
            ],
        );
        expect(result.rows).toEqual([
            { stage: 'lost', total: 5 },
            { stage: 'won', total: 30 },
        ]);
    });

    describe('pushes down only what keeps the answer', () => {
        it('filters with the WHERE conditions a filter says, and keeps every condition in DuckDB', async () => {
            const { compiled, result } = await runSql(
                `SELECT hubspot_deals_dealname AS deal
                 FROM live.hubspot_deals
                 WHERE hubspot_deals_dealstage = 'won'
                   AND hubspot_deals_dealname LIKE 'a%b'
                 ORDER BY deal`,
                DEALS,
                [
                    {
                        hubspot_deals_dealname: 'axb',
                        hubspot_deals_dealstage: 'won',
                        hubspot_deals_count: 1,
                    },
                    {
                        hubspot_deals_dealname: 'ax',
                        hubspot_deals_dealstage: 'won',
                        hubspot_deals_count: 1,
                    },
                    // A vendor filter looser than SQL's, like case-blind matching
                    {
                        hubspot_deals_dealname: 'ayb',
                        hubspot_deals_dealstage: 'WON',
                        hubspot_deals_count: 1,
                    },
                ],
            );
            expect(compiled.metricQuery.filters.dimensions).toMatchObject({
                and: [
                    {
                        target: { fieldId: 'hubspot_deals_dealstage' },
                        values: ['won'],
                    },
                ],
            });
            expect(result.rows).toEqual([{ deal: 'axb' }]);
        });

        it('keeps sorts and limits above the live query in DuckDB', async () => {
            const { compiled, result } = await runSql(
                `SELECT * FROM (
                    SELECT salesforce_opportunities_stage_name AS stage, salesforce_opportunities_count AS deals
                    FROM live.salesforce_opportunities GROUP BY 1
                 ) WHERE deals > 1 ORDER BY deals DESC LIMIT 1`,
                OPPORTUNITIES,
                [
                    {
                        salesforce_opportunities_stage_name: 'A',
                        salesforce_opportunities_count: 5,
                    },
                    {
                        salesforce_opportunities_stage_name: 'B',
                        salesforce_opportunities_count: 9,
                    },
                    {
                        salesforce_opportunities_stage_name: 'C',
                        salesforce_opportunities_count: 1,
                    },
                ],
            );
            expect(compiled.metricQuery).toMatchObject({
                sorts: [],
                limit: 9999,
            });
            expect(compiled.metricQuery.filters).toEqual({});
            expect(compiled.readsEveryRow).toBe(true);
            expect(result.rows).toEqual([{ stage: 'B', deals: 9 }]);
        });

        it('pushes a sort and limit the live table SELECT has itself, which its first rows answer', async () => {
            const { compiled, result } = await runSql(
                `WITH top AS (
                    SELECT salesforce_opportunities_stage_name AS stage, salesforce_opportunities_count AS deals
                    FROM live.salesforce_opportunities GROUP BY 1 ORDER BY 2 DESC LIMIT 2
                 )
                 SELECT stage, deals * 2 AS doubled FROM top`,
                OPPORTUNITIES,
                [
                    {
                        salesforce_opportunities_stage_name: 'B',
                        salesforce_opportunities_count: 9,
                    },
                    {
                        salesforce_opportunities_stage_name: 'A',
                        salesforce_opportunities_count: 5,
                    },
                ],
            );
            expect(compiled.metricQuery).toMatchObject({
                sorts: [
                    {
                        fieldId: 'salesforce_opportunities_count',
                        descending: true,
                    },
                ],
                limit: 2,
            });
            expect(compiled.readsEveryRow).toBe(false);
            expect(result.rows).toEqual([
                { stage: 'B', doubled: 18 },
                { stage: 'A', doubled: 10 },
            ]);
        });
    });

    describe('pushes the WHERE conditions of the SELECT reading it down', () => {
        it('reads the dates an outer filter on a CTE names, not the default ones', async () => {
            const { compiled, result } = await runSql(
                `WITH daily AS (
                    SELECT posthog_events_date, posthog_events_event_count
                    FROM live.posthog_events GROUP BY 1
                 )
                 SELECT COUNT(*) AS days, SUM(posthog_events_event_count) AS events
                 FROM daily d
                 WHERE d.posthog_events_date > DATE '2026-07-31'`,
                EVENTS,
                [
                    {
                        posthog_events_date: '2026-08-01',
                        posthog_events_event_count: 3,
                    },
                    {
                        posthog_events_date: '2026-11-20',
                        posthog_events_event_count: 4,
                    },
                ],
            );
            expect(compiled.metricQuery.filters.dimensions).toMatchObject({
                and: [{ target: { fieldId: 'posthog_events_date' } }],
            });
            expect(
                getLiveSqlNotices({
                    explore: EVENTS,
                    metricQuery: compiled.metricQuery,
                    label: 'PostHog',
                }),
            ).toEqual([]);
            expect(result.rows).toEqual([{ days: 2, events: 7 }]);
        });

        it('filters the dimension a renamed column reads, and keeps conditions on totals in DuckDB', async () => {
            const { compiled, result } = await runSql(
                `SELECT * FROM (
                    SELECT salesforce_opportunities_stage_name AS stage, salesforce_opportunities_count AS deals
                    FROM live.salesforce_opportunities GROUP BY 1
                 ) t WHERE t.stage = 'B' AND deals > 1`,
                OPPORTUNITIES,
                [
                    {
                        salesforce_opportunities_stage_name: 'B',
                        salesforce_opportunities_count: 9,
                    },
                ],
            );
            expect(compiled.metricQuery.filters.dimensions).toMatchObject({
                and: [
                    {
                        target: {
                            fieldId: 'salesforce_opportunities_stage_name',
                        },
                        values: ['B'],
                    },
                ],
            });
            expect(compiled.metricQuery.filters.metrics).toBeUndefined();
            expect(result.rows).toEqual([{ stage: 'B', deals: 9 }]);
        });

        it.each([
            [
                'limits its rows',
                'SELECT salesforce_opportunities_stage_name AS stage FROM live.salesforce_opportunities GROUP BY 1 ORDER BY 1 LIMIT 2',
            ],
            [
                'windows its rows',
                'SELECT salesforce_opportunities_stage_name AS stage, ROW_NUMBER() OVER () AS n FROM live.salesforce_opportunities',
            ],
            [
                'windows its rows inside an expression',
                'SELECT salesforce_opportunities_stage_name AS stage, ROW_NUMBER() OVER () + 1 AS n FROM live.salesforce_opportunities',
            ],
            [
                'skips rows with OFFSET',
                'SELECT salesforce_opportunities_stage_name AS stage FROM live.salesforce_opportunities GROUP BY 1 ORDER BY 1 OFFSET 1',
            ],
            [
                'limits its rows by percent',
                'SELECT salesforce_opportunities_stage_name AS stage FROM live.salesforce_opportunities GROUP BY 1 LIMIT 50 PERCENT',
            ],
            [
                'keeps one row each with DISTINCT ON',
                'SELECT DISTINCT ON (salesforce_opportunities_region__c) salesforce_opportunities_stage_name AS stage, salesforce_opportunities_region__c FROM live.salesforce_opportunities',
            ],
            [
                'adds ROLLUP totals',
                'SELECT salesforce_opportunities_stage_name AS stage, salesforce_opportunities_region__c FROM live.salesforce_opportunities GROUP BY ROLLUP (salesforce_opportunities_stage_name, salesforce_opportunities_region__c)',
            ],
        ])(
            'keeps the conditions in DuckDB when the SELECT %s, which filtering first changes',
            async (_, inner) => {
                const { metricQuery } = await compileLiveSql({
                    sql: `WITH s AS (${inner}) SELECT * FROM s WHERE stage = 'B'`,
                    explore: OPPORTUNITIES,
                    limit: undefined,
                });
                expect(metricQuery.filters).toEqual({});
            },
        );

        it('keeps the conditions in DuckDB when two SELECTs read the CTE', async () => {
            const { metricQuery } = await compileLiveSql({
                sql: `WITH s AS (
                    SELECT salesforce_opportunities_stage_name AS stage FROM live.salesforce_opportunities GROUP BY 1
                 )
                 SELECT stage FROM s WHERE stage = 'B'
                 UNION ALL SELECT stage FROM s`,
                explore: OPPORTUNITIES,
                limit: undefined,
            });
            expect(metricQuery.filters).toEqual({});
        });
    });

    it('refuses an outer SUM over a total that doesn’t add up, naming it', async () => {
        const refusal = await refusalOf(() =>
            compileLiveSql({
                sql: `WITH daily AS (
                        SELECT posthog_events_date, posthog_events_unique_users AS users
                        FROM live.posthog_events GROUP BY 1
                      )
                      SELECT SUM(users) FROM daily`,
                explore: EVENTS,
                limit: undefined,
            }),
        );
        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.non_additive',
        });
        expect(refusal.message).toBe(
            "SUM adds up Unique users, which doesn't add up across rows: rows can share what it counts. Select Unique users at the grain you need instead.",
        );
    });

    describe('a total that doesn’t add up, renamed on its way to a SUM', () => {
        const DAILY = `daily AS (
            SELECT posthog_events_date AS day, posthog_events_unique_users AS users,
                   posthog_events_event_count AS events
            FROM live.posthog_events GROUP BY 1
        )`;

        it.each<[string, string]>([
            [
                'by a later CTE',
                `WITH ${DAILY}, renamed AS (SELECT users AS u FROM daily)
                 SELECT SUM(u) FROM renamed`,
            ],
            [
                'by two CTEs in a row',
                `WITH ${DAILY}, a AS (SELECT users AS u FROM daily), b AS (SELECT u AS v FROM a)
                 SELECT SUM(v) FROM b`,
            ],
            [
                'by a subquery',
                `WITH ${DAILY} SELECT SUM(u) FROM (SELECT users AS u FROM daily)`,
            ],
            [
                'inside an expression',
                `WITH ${DAILY} SELECT SUM(u) FROM (SELECT users + 0 AS u FROM daily)`,
            ],
            [
                'by a column list on the table reading it',
                `WITH ${DAILY} SELECT SUM(u) FROM daily AS d(day, u, e)`,
            ],
            [
                'by a column list on its CTE',
                `WITH daily(day, u) AS (
                    SELECT posthog_events_date, posthog_events_unique_users
                    FROM live.posthog_events GROUP BY 1
                 )
                 SELECT SUM(u) FROM daily`,
            ],
            [
                'by a column list on a subquery',
                `WITH ${DAILY}
                 SELECT SUM(u) FROM (SELECT day, users FROM daily) AS d(day, u)`,
            ],
            [
                'and summed in a window',
                `WITH ${DAILY}, renamed AS (SELECT day, users AS u FROM daily)
                 SELECT day, SUM(u) OVER (ORDER BY day) FROM renamed`,
            ],
            [
                'and summed by a column pattern',
                `WITH ${DAILY}, renamed AS (SELECT users AS u FROM daily)
                 SELECT SUM(COLUMNS('u')) FROM renamed`,
            ],
        ])('refuses it renamed %s', async (_, sql) => {
            const refusal = await refusalOf(() =>
                compileLiveSql({ sql, explore: EVENTS, limit: undefined }),
            );
            expect(refusal.data).toMatchObject({
                liveSourceErrorCode: 'live_source.refused.non_additive',
            });
            expect(refusal.message).toBe(
                "SUM adds up Unique users, which doesn't add up across rows: rows can share what it counts. Select Unique users at the grain you need instead.",
            );
        });

        it.each<[string, string]>([
            [
                'through a later CTE',
                `WITH ${DAILY}, renamed AS (SELECT events AS e, users AS u FROM daily)
                 SELECT SUM(e) FROM renamed`,
            ],
            [
                'through a column list',
                `WITH ${DAILY} SELECT SUM(e) FROM daily AS d(day, u, e)`,
            ],
        ])('still sums a total that adds up, renamed %s', async (_, sql) => {
            await expect(
                compileLiveSql({ sql, explore: EVENTS, limit: undefined }),
            ).resolves.toBeDefined();
        });
    });

    it('sums a total that adds up', async () => {
        const { result } = await runSql(
            `WITH daily AS (
                SELECT posthog_events_date, posthog_events_event_count AS events
                FROM live.posthog_events GROUP BY 1
             )
             SELECT SUM(events) AS events FROM daily`,
            EVENTS,
            [
                {
                    posthog_events_date: '2026-11-01',
                    posthog_events_event_count: 2,
                },
                {
                    posthog_events_date: '2026-11-02',
                    posthog_events_event_count: 3,
                },
            ],
        );
        expect(result.rows).toEqual([{ events: 5 }]);
    });

    it.each<[string, string, string]>([
        [
            'a warehouse table',
            'SELECT a.x FROM live.posthog_events e JOIN analytics.accounts a ON true',
            "Can't run this SQL on PostHog: it reads analytics.accounts, which isn't a live table or a CTE of this query. SQL on a live table reads only that table and its own CTEs.",
        ],
        [
            'a table function',
            "SELECT * FROM live.posthog_events, read_csv('/etc/passwd')",
            "Can't run this SQL on PostHog: table functions aren't supported on live tables. Query the live table itself.",
        ],
        [
            'the live table twice',
            'SELECT 1 FROM live.posthog_events a, live.posthog_events b',
            "Can't run this SQL on PostHog: it reads live.posthog_events 2 times. Read it once, in a CTE, and query that.",
        ],
    ])('refuses SQL reading %s', async (_, sql, message) => {
        expect(
            (
                await refusalOf(() =>
                    compileLiveSql({ sql, explore: EVENTS, limit: undefined }),
                )
            ).message,
        ).toBe(message);
    });

    it('refuses with DuckDB’s reason when the rest of the SQL can’t run', async () => {
        const refusal = await refusalOf(() =>
            runSql(
                'WITH e AS (SELECT posthog_events_event FROM live.posthog_events GROUP BY 1) SELECT nope FROM e',
                EVENTS,
                [{ posthog_events_event: 'a' }],
            ),
        );
        expect(refusal.data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.sql',
        });
        expect(refusal.message).toMatch(/^Can't run this SQL on Test: .*nope/);
    });

    it('says which dates PostHog read when SQL names none', async () => {
        const { metricQuery } = await compileLiveSql({
            sql: 'SELECT posthog_events_event, posthog_events_event_count FROM live.posthog_events GROUP BY 1',
            explore: EVENTS,
            limit: undefined,
        });
        expect(
            getLiveSqlNotices({
                explore: EVENTS,
                metricQuery,
                label: 'PostHog',
            }),
        ).toEqual([
            {
                type: 'default_date_range',
                days: 30,
                message:
                    'PostHog read the last 30 days, because the query has no filter on Event date. Filter on Event date to choose the dates.',
            },
        ]);

        const filtered = await compileLiveSql({
            sql: "SELECT posthog_events_event, posthog_events_event_count FROM live.posthog_events WHERE posthog_events_timestamp >= '2026-01-01' GROUP BY 1",
            explore: EVENTS,
            limit: undefined,
        });
        expect(
            getLiveSqlNotices({
                explore: EVENTS,
                metricQuery: filtered.metricQuery,
                label: 'PostHog',
            }),
        ).toEqual([]);
    });
});

describe('one row per record on live tables', async () => {
    const OPPORTUNITIES = findExplore(
        await buildFixtureExplores('Salesforce'),
        'salesforce_opportunities',
    );
    const DEALS = findExplore(
        await buildFixtureExplores('HubSpot'),
        'hubspot_deals',
    );
    const EVENTS = findExplore(
        await buildFixtureExplores('PostHog'),
        'posthog_events',
    );

    it('counts every PostHog event a SELECT without totals reads, not its groups', async () => {
        const { compiled, result } = await runSql(
            `SELECT COUNT(*) AS events
             FROM (SELECT posthog_events_browser FROM live.posthog_events) t`,
            EVENTS,
            [
                {
                    posthog_events_browser: 'Chrome',
                    posthog_events_event_count: 590,
                },
                {
                    posthog_events_browser: 'Safari',
                    posthog_events_event_count: 6,
                },
            ],
        );

        expect(compiled.metricQuery.metrics).toEqual([
            'posthog_events_event_count',
        ]);
        expect(compiled.readsEveryRow).toBe(true);
        expect(result.rows).toEqual([{ events: 596 }]);
    });

    it('pushes a GROUP BY without totals to PostHog, which groups', async () => {
        const { metricQuery, readsEveryRow } = await compileLiveSql({
            sql: 'SELECT posthog_events_browser FROM live.posthog_events GROUP BY 1',
            explore: EVENTS,
            limit: undefined,
        });

        expect(metricQuery.dimensions).toEqual(['posthog_events_browser']);
        expect(metricQuery.metrics).toEqual([]);
        expect(readsEveryRow).toBe(true);
    });

    it.each([
        ['Salesforce', 'salesforce_opportunities_stage_name'],
        ['HubSpot', 'hubspot_deals_dealstage'],
    ])(
        'lists %s records for a SELECT without totals, as the vendor does',
        async (_, column) => {
            const explore = column.startsWith('hubspot')
                ? DEALS
                : OPPORTUNITIES;
            const { metricQuery, local } = await compileLiveSql({
                sql: `SELECT ${column} FROM live.${explore.name}`,
                explore,
                limit: undefined,
            });

            expect(metricQuery.dimensions).toEqual([column]);
            expect(metricQuery.metrics).toEqual([]);
            expect(local?.expand).toBeUndefined();
        },
    );

    it('groups HubSpot records by a GROUP BY without totals in DuckDB', async () => {
        const { compiled, result } = await runSql(
            `SELECT hubspot_deals_dealstage AS stage
             FROM live.hubspot_deals GROUP BY 1 ORDER BY 1`,
            DEALS,
            [
                { hubspot_deals_dealstage: 'won' },
                { hubspot_deals_dealstage: 'lost' },
                { hubspot_deals_dealstage: 'won' },
            ],
        );

        expect(compiled.metricQuery.metrics).toEqual([]);
        expect(result.rows).toEqual([{ stage: 'lost' }, { stage: 'won' }]);
    });

    it('groups PostHog events by DISTINCT in DuckDB, after reading each one', async () => {
        const { result } = await runSql(
            `SELECT DISTINCT posthog_events_browser AS browser
             FROM live.posthog_events ORDER BY 1`,
            EVENTS,
            [
                {
                    posthog_events_browser: 'Chrome',
                    posthog_events_event_count: 3,
                },
                {
                    posthog_events_browser: 'Safari',
                    posthog_events_event_count: 1,
                },
            ],
        );

        expect(result.rows).toEqual([
            { browser: 'Chrome' },
            { browser: 'Safari' },
        ]);
    });

    it('reads SELECT * as every plain column of a records table, without metrics', async () => {
        const { metricQuery, local } = await compileLiveSql({
            sql: 'SELECT * FROM live.hubspot_deals LIMIT 10',
            explore: DEALS,
            limit: undefined,
        });
        const columns = getDimensions(DEALS).filter(
            ({ hidden, table }) => !hidden && table === DEALS.baseTable,
        );

        expect(metricQuery.dimensions).toEqual(columns.map(getItemId));
        expect(metricQuery.metrics).toEqual([]);
        expect(metricQuery.limit).toBe(10);
        columns.forEach(({ name }) =>
            expect(local?.sql).toContain(`AS "${name}"`),
        );
    });

    it('keeps one row per record when a column is computed from YAML', async () => {
        const stage = 'hubspot_deals_dealstage';
        const composed: Explore = {
            ...DEALS,
            apiSource: {
                ...DEALS.apiSource!,
                fields: {
                    ...DEALS.apiSource!.fields,
                    [stage]: {
                        ...DEALS.apiSource!.fields[stage],
                        local: { sql: 'UPPER(${dealname})' },
                    },
                },
            },
        };
        const { metricQuery, local } = await compileLiveSql({
            sql: `SELECT ${stage} FROM live.hubspot_deals`,
            explore: composed,
            limit: undefined,
        });

        // The vendor's rows would regroup, so each group counts its records
        expect(metricQuery.metrics).toEqual(['hubspot_deals_count']);
        expect(local?.expand?.countColumn).toBe('hubspot_deals_count');
    });
});
