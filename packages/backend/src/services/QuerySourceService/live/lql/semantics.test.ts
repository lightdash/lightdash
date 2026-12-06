import { DuckDBInstance } from '@duckdb/node-api';
import { ApiConnectorType, TimeFrames, type Explore } from '@lightdash/common';
import { assertLiveQuery } from '../explores/definition';
import { HOGQL_DIALECT } from '../integrations/postHog/lql';
import {
    salesforceRequestSchema,
    toSoql,
} from '../integrations/salesforce/soql';
import { buildFixtureExplores, findExplore } from '../liveExplores.fixtures';
import { getSingleLiveFetch, planLiveQuery } from '../pipeline/plan';
import { getLiveIntegration } from '../registry';
import { compileLiveSql } from '../sqlRunner';
import { LOCAL_STEP_SEMANTICS, type LqlSemantics } from './semantics';
import { translateLql } from './translate';

/**
 * The semantics grid. Each row is an operator engines disagree on; the
 * local step's meaning is checked against DuckDB itself, and each
 * SQL-kind integration's row is checked where its compile or LQL
 * translation handles it: the same meaning pushed down as is, a vendor
 * form written to mean DuckDB's, or the explore declaring the vendor's.
 */
type Row = keyof LqlSemantics;

const ROWS: Row[] = [
    'stringEquality',
    'divisionByZero',
    'integerDivision',
    'countDistinct',
    'weekStart',
    'nullOrder',
];

const SQL_KIND = [
    ApiConnectorType.POSTHOG,
    ApiConnectorType.SALESFORCE,
] as const;

const NOW = new Date('2026-11-23T12:00:00Z');

/** What the vendor is sent for a live SQL query. */
const toVendorQuery = async (sql: string, explore: Explore) => {
    const { metricQuery, local } = await compileLiveSql({
        sql,
        explore,
        limit: undefined,
    });
    expect(local).toBeNull();
    assertLiveQuery(explore, metricQuery);
    const pipeline = planLiveQuery({
        explore,
        metricQuery,
        timezone: 'UTC',
        now: NOW,
    });
    return String(getSingleLiveFetch(pipeline).compiled.query);
};

describe('the local step means what DuckDB means', async () => {
    const instance = await DuckDBInstance.create(':memory:');
    const one = async (sql: string) => {
        const connection = await instance.connect();
        try {
            const reader = await connection.runAndReadAll(sql);
            return reader.getRowObjectsJson();
        } finally {
            connection.closeSync();
        }
    };

    const PROBES: Record<Row, () => Promise<LqlSemantics[Row]>> = {
        stringEquality: async () => {
            const [{ same }] = await one(`SELECT 'a' = 'A' AS same`);
            return same ? 'case_insensitive' : 'case_sensitive';
        },
        divisionByZero: async () => {
            const [{ value }] = await one(`SELECT 1.0 / 0 AS value`);
            if (value === 'Infinity') return 'infinity';
            return value === null ? 'null' : 'error';
        },
        integerDivision: async () => {
            const [{ value }] = await one(`SELECT 7 / 2 AS value`);
            return value === 3.5 ? 'decimal' : 'truncated';
        },
        countDistinct: async () => {
            const [{ value }] = await one(
                `SELECT COUNT(DISTINCT i) AS value FROM range(200000) t(i)`,
            );
            return Number(value) === 200000 ? 'exact' : 'approximate';
        },
        weekStart: async () => {
            // 2026-12-06 is a Sunday
            const [{ value }] = await one(
                `SELECT date_trunc('week', DATE '2026-12-06')::VARCHAR AS value`,
            );
            return String(value).startsWith('2026-11-30') ? 'monday' : 'sunday';
        },
        nullOrder: async () => {
            const first = async (direction: string) => {
                const [{ x }] = await one(
                    `SELECT x FROM (VALUES (1), (NULL)) t(x) ORDER BY x ${direction} LIMIT 1`,
                );
                return x === null ? 'first' : 'last';
            };
            return {
                ascending: await first('ASC'),
                descending: await first('DESC'),
            };
        },
    };

    it.each(ROWS)('%s', async (row) => {
        expect(await PROBES[row]()).toEqual(LOCAL_STEP_SEMANTICS[row]);
    });
});

describe('the semantics grid', async () => {
    const EVENTS = findExplore(
        await buildFixtureExplores('PostHog'),
        'posthog_events',
    );
    const OPPORTUNITIES = findExplore(
        await buildFixtureExplores('Salesforce'),
        'salesforce_opportunities',
    );
    const hogql = (sql: string) => translateLql(sql, HOGQL_DIALECT);
    const soql = async (sql: string) =>
        toSoql(
            salesforceRequestSchema.parse(
                JSON.parse(await toVendorQuery(sql, OPPORTUNITIES)),
            ),
            'Opportunity',
            2000,
        ).soql;

    /** How each integration handles each row; a missing check fails the grid. */
    const CHECKS: Record<
        (typeof SQL_KIND)[number],
        Record<Row, () => Promise<void>>
    > = {
        [ApiConnectorType.POSTHOG]: {
            // Same meaning: `=` and filters push down as they are
            stringEquality: async () => {
                expect(await hogql(`\${a} = 'X'`)).toBe(`(\${a}) = ('X')`);
                expect(
                    await toVendorQuery(
                        `SELECT posthog_events_event FROM live.posthog_events WHERE posthog_events_browser = 'Chrome' GROUP BY 1`,
                        EVENTS,
                    ),
                ).toContain(`IN ('Chrome')`);
            },
            divisionByZero: async () => {
                expect(await hogql('${a} / ${b}')).toBe('(${a}) / (${b})');
            },
            integerDivision: async () => {
                expect(await hogql('${a} / 2')).toBe('(${a}) / (2)');
                // Integer division has no translation that means the same
                await expect(hogql('${a} // 2')).rejects.toThrow();
            },
            countDistinct: async () => {
                expect(await hogql('COUNT(DISTINCT ${a})')).toBe(
                    'count(DISTINCT ${a})',
                );
            },
            // ClickHouse starts weeks on Sunday: the dialect passes Monday's mode
            weekStart: async () => {
                expect(await hogql(`date_trunc('week', \${a})`)).toBe(
                    'toStartOfWeek(${a}, 1)',
                );
            },
            // Same order: ORDER BY writes no NULLS clause
            nullOrder: async () => {
                const query = await toVendorQuery(
                    `SELECT posthog_events_event FROM live.posthog_events GROUP BY 1 ORDER BY posthog_events_event DESC`,
                    EVENTS,
                );
                expect(query).toContain('ORDER BY c0 DESC');
                expect(query).not.toContain('NULLS');
            },
        },
        [ApiConnectorType.SALESFORCE]: {
            // SOQL's `=` ignores case, and the explores say so
            stringEquality: async () => {
                expect(OPPORTUNITIES.caseSensitive).toBe(false);
            },
            // SOQL can't divide: a ratio of totals is computed by Lightdash
            divisionByZero: async () => {
                expect(
                    getLiveIntegration(ApiConnectorType.SALESFORCE).query.lql,
                ).toBeUndefined();
            },
            integerDivision: async () => {
                expect(
                    getLiveIntegration(ApiConnectorType.SALESFORCE).query.lql,
                ).toBeUndefined();
            },
            // A count_distinct metric is SOQL's COUNT_DISTINCT, which is exact
            countDistinct: async () => {
                expect(
                    toSoql(
                        salesforceRequestSchema.parse({
                            object: 'Opportunity',
                            kind: 'aggregate',
                            columns: [
                                { name: 'StageName', type: 'string' },
                                {
                                    name: 'COUNT_DISTINCT(AccountId)',
                                    type: 'number',
                                },
                            ],
                            where: null,
                            having: null,
                            sorts: [],
                        }),
                        'Opportunity',
                        2000,
                    ).soql,
                ).toContain('COUNT_DISTINCT(AccountId)');
            },
            // No week grain to truncate to
            weekStart: async () => {
                expect(
                    getLiveIntegration(ApiConnectorType.SALESFORCE).query
                        .capabilities.dates.grains,
                ).not.toContain(TimeFrames.WEEK);
            },
            // SOQL sorts NULLs first: the compile writes DuckDB's order
            nullOrder: async () => {
                const query = await soql(
                    `SELECT salesforce_opportunities_stage_name, salesforce_opportunities_count
                     FROM live.salesforce_opportunities GROUP BY 1 ORDER BY 1`,
                );
                expect(query).toContain('ASC NULLS LAST');
            },
        },
    };

    it('covers every SQL-kind integration', () => {
        expect(
            Object.values(ApiConnectorType).filter(
                (connector) =>
                    (() => {
                        try {
                            return getLiveIntegration(connector).query
                                .semantics;
                        } catch {
                            return undefined;
                        }
                    })() !== undefined,
            ),
        ).toEqual([...SQL_KIND]);
    });

    describe.each(SQL_KIND)('%s', (connector) => {
        const { semantics } = getLiveIntegration(connector).query;

        it.each(ROWS)('%s', async (row) => {
            expect(semantics?.[row]).not.toBeUndefined();
            await CHECKS[connector][row]();
        });

        it('lists the rows it differs from DuckDB on', () => {
            // Rows that differ are listed so a change to either side is seen
            const differs = ROWS.filter(
                (row) =>
                    JSON.stringify(semantics?.[row]) !==
                    JSON.stringify(LOCAL_STEP_SEMANTICS[row]),
            );
            expect(differs).toMatchSnapshot();
        });
    });
});
