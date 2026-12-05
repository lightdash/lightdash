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
import {
    compileLiveSql,
    getLiveSqlExploreName,
    getLiveSqlTableRef,
    toLiveSqlRows,
} from './sql';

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

describe('getLiveSqlTableRef', () => {
    it('reads the table of one SELECT, with its live source', () => {
        expect(
            getLiveSqlTableRef('SELECT event FROM posthog.events LIMIT 5'),
        ).toEqual({ schema: 'posthog', name: 'events' });
        expect(
            getLiveSqlExploreName({ schema: 'posthog', name: 'events' }),
        ).toBe(EXPLORE);
        expect(getLiveSqlExploreName({ schema: null, name: EXPLORE })).toBe(
            EXPLORE,
        );
    });

    it("leaves SQL that isn't one SELECT over a table to the warehouse", () => {
        expect(getLiveSqlTableRef('SELECT 1')).toBeNull();
        expect(
            getLiveSqlTableRef('SELECT * FROM a; SELECT * FROM b'),
        ).toBeNull();
        expect(getLiveSqlTableRef('not sql at all')).toBeNull();
        expect(getLiveSqlTableRef('SELECT * FROM (SELECT 1) AS t')).toBeNull();
    });
});

describe('compileLiveSql', () => {
    it('runs a GROUP BY as the table’s metric query, by column key', () => {
        const { metricQuery, columns } = compile(`
            SELECT properties_browser AS browser, COUNT(*) AS events, unique_users
            FROM posthog.events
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
            `SELECT browser, ${field('device_type')} FROM ${EXPLORE} GROUP BY 1, 2`,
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
        const { columns } = compile('SELECT * FROM posthog.events LIMIT 1');
        expect(columns).toContainEqual({
            name: 'properties_browser',
            source: field('browser'),
        });
    });

    it('filters the Count in HAVING by its alias', () => {
        const { metricQuery } = compile(
            'SELECT event, COUNT(*) AS events FROM posthog.events GROUP BY event HAVING events > 5',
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
            compile('SELECT event FROM posthog.events GROUP BY 1', 500)
                .metricQuery.limit,
        ).toBe(500);
        expect(
            compile('SELECT event FROM posthog.events GROUP BY 1 LIMIT 20', 500)
                .metricQuery.limit,
        ).toBe(20);
        expect(
            compile(
                'SELECT event FROM posthog.events GROUP BY 1 LIMIT 9000',
                500,
            ).metricQuery.limit,
        ).toBe(500);
    });

    it.each([
        [
            'SELECT a.event FROM posthog.events a JOIN posthog.events b ON a.event = b.event',
            'more than one table',
        ],
        ['SELECT event FROM posthog.events, other', 'more than one table'],
        [
            'SELECT event FROM (SELECT event FROM posthog.events) AS t',
            'a subquery in FROM',
        ],
        [
            "SELECT event FROM posthog.events WHERE event IN (SELECT event FROM posthog.events WHERE event = 'x')",
            'a subquery',
        ],
        [
            'SELECT event, COUNT(*) OVER () FROM posthog.events',
            'a window function',
        ],
        [
            'SELECT event FROM posthog.events UNION SELECT event FROM posthog.events',
            'UNION',
        ],
        [
            'WITH t AS (SELECT event FROM posthog.events) SELECT event FROM t',
            'WITH',
        ],
        ['SELECT DISTINCT event FROM posthog.events', 'SELECT DISTINCT'],
        [
            'SELECT event FROM posthog.events; SELECT event FROM posthog.events',
            'more than one statement',
        ],
        ['DELETE FROM posthog.events', 'a DELETE statement'],
    ])('refuses %s, naming %s', (sql, unsupported) => {
        expect(refusal(sql)).toContain(`this query uses ${unsupported}`);
    });

    it('refuses an expression over a column', () => {
        expect(
            refusal('SELECT UPPER(event) FROM posthog.events GROUP BY 1'),
        ).toContain('not in the SELECT list');
    });

    it('refuses an aggregate that is not one of the metrics, naming them', () => {
        const message = refusal(
            'SELECT event, COUNT(DISTINCT person_id) FROM posthog.events GROUP BY 1',
        );
        expect(message).toContain('isn\'t a metric of "events"');
        expect(message).toContain('event_count, unique_users, unique_sessions');
    });

    it('refuses a column the table has no field for, listing column keys', () => {
        const message = refusal('SELECT nope FROM posthog.events');
        expect(message).toContain('Column "nope" does not exist');
        expect(message).toContain('properties_browser');
    });

    it('pushes the whole query to PostHog as one HogQL query', () => {
        const { metricQuery } = compile(
            'SELECT properties_browser, COUNT(*) FROM posthog.events GROUP BY 1 ORDER BY 2 DESC LIMIT 5',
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
