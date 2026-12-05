import {
    ApiConnectorType,
    FilterOperator,
    ParameterError,
    SupportedDbtAdapter,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { compileLiveMetricQuery } from '../explores/build';
import { buildLiveExplore } from '../explores/definition';
import { postHogIntegration } from '../integrations/postHog';
import { POSTHOG_EVENTS_EXPLORE } from '../integrations/postHog/models';
import { getSingleLiveFetch, planLiveQuery } from '../pipeline/plan';
import { compileLiveSql, getLiveSqlExploreName, toLiveSqlRows } from './sql';

const EXPLORE = 'posthog_events';
const NOW = new Date('2026-11-04T12:00:00Z');

const explore = buildLiveExplore({
    definition: POSTHOG_EVENTS_EXPLORE,
    exploreName: EXPLORE,
    label: 'Product',
    connectionUuid: 'connection-uuid',
    integration: ApiConnectorType.POSTHOG,
    baseVersion: 1,
    capabilities: postHogIntegration.query.capabilities,
    warehouseSqlBuilder: warehouseSqlBuilderFromType(
        SupportedDbtAdapter.CLICKHOUSE,
    ),
});

const field = (name: string) => `${EXPLORE}_${name}`;

const compile = (sql: string, limit?: number) =>
    compileLiveSql({ sql, explore, limit });

/** The refusal message SQL gets, or a failure when it compiles. */
const refusal = (sql: string) => {
    try {
        compile(sql);
    } catch (error) {
        expect(error).toBeInstanceOf(ParameterError);
        expect((error as ParameterError).data).toMatchObject({
            liveSourceErrorCode: 'live_source.refused.sql',
        });
        return (error as Error).message;
    }
    throw new Error(`Expected "${sql}" to refuse`);
};

describe('getLiveSqlExploreName', () => {
    it('reads the live explore one SELECT names in the live schema', () => {
        expect(
            getLiveSqlExploreName(`SELECT event FROM live.${EXPLORE} LIMIT 5`),
        ).toBe(EXPLORE);
        expect(
            getLiveSqlExploreName(`SELECT event FROM "LIVE"."${EXPLORE}"`),
        ).toBe(EXPLORE);
    });

    it('leaves every other table, and SQL that isn’t one SELECT, to the warehouse', () => {
        // A warehouse schema named like a live source
        expect(
            getLiveSqlExploreName('SELECT * FROM posthog.events'),
        ).toBeNull();
        expect(getLiveSqlExploreName(`SELECT * FROM ${EXPLORE}`)).toBeNull();
        expect(getLiveSqlExploreName('SELECT 1')).toBeNull();
        expect(
            getLiveSqlExploreName(
                `SELECT * FROM live.${EXPLORE}; SELECT * FROM live.${EXPLORE}`,
            ),
        ).toBeNull();
        expect(getLiveSqlExploreName('not sql at all')).toBeNull();
        expect(
            getLiveSqlExploreName(
                `SELECT * FROM (SELECT 1 FROM live.${EXPLORE}) AS t`,
            ),
        ).toBeNull();
    });
});

describe('compileLiveSql', () => {
    it('runs a GROUP BY as the table’s metric query, by column key', () => {
        const { metricQuery, columns } = compile(`
            SELECT properties_browser AS browser, COUNT(*) AS events, unique_users
            FROM live.posthog_events
            WHERE event = '$pageview'
            GROUP BY 1
            ORDER BY events DESC
            LIMIT 10
        `);
        expect(metricQuery).toEqual({
            exploreName: EXPLORE,
            dimensions: [field('browser')],
            metrics: [field('event_count'), field('unique_users')],
            filters: {
                dimensions: {
                    id: expect.any(String),
                    and: [
                        expect.objectContaining({
                            target: { fieldId: field('event') },
                            operator: FilterOperator.EQUALS,
                            values: ['$pageview'],
                        }),
                    ],
                },
            },
            sorts: [{ fieldId: field('event_count'), descending: true }],
            limit: 10,
            tableCalculations: [],
        });
        expect(columns).toEqual([
            { name: 'browser', source: field('browser') },
            { name: 'events', source: field('event_count') },
            { name: 'unique_users', source: field('unique_users') },
        ]);
    });

    it('names fields by field name or field id too, and columns as written', () => {
        const { metricQuery, columns } = compile(
            `SELECT browser, ${field('device_type')} FROM live.${EXPLORE} GROUP BY 1, 2`,
        );
        expect(metricQuery.dimensions).toEqual([
            field('browser'),
            field('device_type'),
        ]);
        expect(columns.map(({ name }) => name)).toEqual([
            'browser',
            field('device_type'),
        ]);
    });

    it('names SELECT * columns by column key', () => {
        const { columns } = compile(
            'SELECT * FROM live.posthog_events LIMIT 1',
        );
        expect(columns).toContainEqual({
            name: 'properties_browser',
            source: field('browser'),
        });
    });

    it('filters the Count in HAVING by its alias', () => {
        const { metricQuery } = compile(
            'SELECT event, COUNT(*) AS events FROM live.posthog_events GROUP BY event HAVING events > 5',
        );
        expect(metricQuery.filters.metrics).toEqual({
            id: expect.any(String),
            and: [
                expect.objectContaining({
                    target: { fieldId: field('event_count') },
                    operator: FilterOperator.GREATER_THAN,
                    values: [5],
                }),
            ],
        });
    });

    it('reads at most the rows the caller shows', () => {
        expect(
            compile('SELECT event FROM live.posthog_events GROUP BY 1', 500)
                .metricQuery.limit,
        ).toBe(500);
        expect(
            compile(
                'SELECT event FROM live.posthog_events GROUP BY 1 LIMIT 20',
                500,
            ).metricQuery.limit,
        ).toBe(20);
        expect(
            compile(
                'SELECT event FROM live.posthog_events GROUP BY 1 LIMIT 9000',
                500,
            ).metricQuery.limit,
        ).toBe(500);
    });

    it.each([
        [
            'SELECT a.event FROM live.posthog_events a JOIN live.posthog_events b ON a.event = b.event',
            'more than one table',
        ],
        ['SELECT event FROM live.posthog_events, other', 'more than one table'],
        [
            'SELECT event FROM (SELECT event FROM live.posthog_events) AS t',
            'a subquery in FROM',
        ],
        [
            "SELECT event FROM live.posthog_events WHERE event IN (SELECT event FROM live.posthog_events WHERE event = 'x')",
            'a subquery',
        ],
        [
            'SELECT event, COUNT(*) OVER () FROM live.posthog_events',
            'a window function',
        ],
        [
            'SELECT event FROM live.posthog_events UNION SELECT event FROM live.posthog_events',
            'UNION',
        ],
        [
            'WITH t AS (SELECT event FROM live.posthog_events) SELECT event FROM t',
            'WITH',
        ],
        ['SELECT DISTINCT event FROM live.posthog_events', 'SELECT DISTINCT'],
        [
            'SELECT event FROM live.posthog_events; SELECT event FROM live.posthog_events',
            'more than one statement',
        ],
        ['DELETE FROM live.posthog_events', 'a DELETE statement'],
    ])('refuses %s, naming %s', (sql, unsupported) => {
        expect(refusal(sql)).toContain(`this query uses ${unsupported}`);
    });

    it('refuses an expression over a column', () => {
        expect(
            refusal('SELECT UPPER(event) FROM live.posthog_events GROUP BY 1'),
        ).toContain('not in the SELECT list');
    });

    it('refuses an aggregate that is not one of the metrics, naming them', () => {
        const message = refusal(
            'SELECT event, COUNT(DISTINCT person_id) FROM live.posthog_events GROUP BY 1',
        );
        expect(message).toContain('isn\'t a metric of "posthog_events"');
        expect(message).toContain('event_count, unique_users, unique_sessions');
    });

    it('refuses a column the table has no field for, listing column keys', () => {
        const message = refusal('SELECT nope FROM live.posthog_events');
        expect(message).toContain('Column "nope" does not exist');
        expect(message).toContain('properties_browser');
    });

    it('pushes the whole query to PostHog as one HogQL query', () => {
        const { metricQuery } = compile(
            'SELECT properties_browser, COUNT(*) FROM live.posthog_events GROUP BY 1 ORDER BY 2 DESC LIMIT 5',
        );
        const pipeline = planLiveQuery({
            explore,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        });
        expect(pipeline.local.kind).toBe('pass_through');
        const { compiled } = getSingleLiveFetch(pipeline);
        const { query: hogql } = compileLiveMetricQuery({
            explore,
            metricQuery,
            timezone: 'UTC',
            now: NOW,
        }) as { query: string };
        expect(compiled.limit).toBe(5);
        expect(hogql).toContain('GROUP BY');
        expect(hogql).toContain('COUNT(');
        expect(hogql).toContain('ORDER BY');
    });
});

describe('column names', () => {
    it('names an aggregated metric by its column key', () => {
        expect(
            compile(
                'SELECT event, SUM(event_count) FROM live.posthog_events GROUP BY 1',
            ).columns,
        ).toEqual([
            { name: 'event', source: field('event') },
            { name: 'event_count', source: field('event_count') },
        ]);
    });

    it('refuses two columns of the same name', () => {
        expect(
            refusal(
                'SELECT event, COUNT(*) AS event FROM live.posthog_events GROUP BY 1',
            ),
        ).toContain('Two columns are named "event"');
    });
});

describe('toLiveSqlRows', () => {
    it('keys rows by the SQL’s column names', () => {
        expect(
            toLiveSqlRows(
                [{ [field('browser')]: 'Chrome', [field('event_count')]: 3 }],
                [
                    { name: 'browser', source: field('browser') },
                    { name: 'events', source: field('event_count') },
                    { name: 'again', source: field('event_count') },
                ],
            ),
        ).toEqual([{ browser: 'Chrome', events: 3, again: 3 }]);
    });
});
