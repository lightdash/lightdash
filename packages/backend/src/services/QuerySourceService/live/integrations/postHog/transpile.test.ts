import { ParameterError, type Explore } from '@lightdash/common';
import { buildFixtureExplores, findExplore } from '../../liveExplores.fixtures';
import { parseLql } from '../../lql/parse';
import { planLiveSql } from '../../sqlRunner';
import { postHogQuery } from './query';

const NOW = new Date('2026-11-23T12:00:00Z');

describe('LQL to HogQL', async () => {
    const EVENTS = findExplore(
        await buildFixtureExplores('PostHog'),
        'posthog_events',
    );
    const [OPPORTUNITIES] = (await buildFixtureExplores('Salesforce')).filter(
        ({ name }) => name === 'salesforce_opportunities',
    );

    const transpile = async (sql: string, explore: Explore = EVENTS) =>
        postHogQuery.transpile!({
            tree: await parseLql(sql),
            explore,
            rowFilter: undefined,
            now: NOW,
        });

    /** The outer query alone, without the rows subquery every query shares. */
    const outer = (hogql: string | undefined) =>
        hogql?.replace(/FROM \(\n[\s\S]*\n\) AS live_rows/, 'FROM rows');

    const plan = (sql: string, explore: Explore = EVENTS) =>
        planLiveSql({
            sql,
            explore,
            limit: 500,
            userAttributes: { browser: ['Chrome'] },
            intrinsicUserAttributes: {},
            timezone: 'UTC',
            now: NOW,
        });

    const withRowFilter = (explore: Explore, sqlWhere: string): Explore => ({
        ...explore,
        tables: {
            ...explore.tables,
            [explore.baseTable]: {
                ...explore.tables[explore.baseTable],
                sqlWhere,
                uncompiledSqlWhere: sqlWhere,
            },
        },
    });

    describe('transpilePostHogSql', () => {
        it('writes a window function as one HogQL query over the rows it reads', async () => {
            expect(
                await transpile(
                    `SELECT posthog_events_event,
                            COUNT(*) AS events,
                            RANK() OVER (ORDER BY COUNT(*) DESC) AS place
                     FROM live.posthog_events
                     WHERE posthog_events_browser = 'Chrome'
                     GROUP BY posthog_events_event
                     ORDER BY place
                     LIMIT 10`,
                ),
            ).toMatchInlineSnapshot(`
              "SELECT "posthog_events_event" AS "posthog_events_event", count() AS "events", rank() OVER (ORDER BY count() DESC NULLS LAST) AS "place"
              FROM (
              SELECT "posthog_events".event AS "posthog_events_event", "posthog_events".properties.$browser AS "posthog_events_browser"
              FROM "events" AS "posthog_events"
              WHERE toDate(toDate("posthog_events".timestamp)) >= '2026-10-24' AND toDate(toDate("posthog_events".timestamp)) <= '2026-11-23'
              ) AS live_rows
              WHERE ("posthog_events_browser" = 'Chrome')
              GROUP BY "posthog_events_event"
              ORDER BY "place" ASC NULLS LAST
              LIMIT 10"
            `);
        });

        it.each<[string, string]>([
            ["posthog_events_event = 'a'", `("posthog_events_event" = 'a')`],
            ["posthog_events_event <> 'a'", `("posthog_events_event" != 'a')`],
            ["posthog_events_event < 'a'", `("posthog_events_event" < 'a')`],
            ["posthog_events_event >= 'a'", `("posthog_events_event" >= 'a')`],
            [
                "posthog_events_event = 'a' AND posthog_events_os = 'b' OR posthog_events_os IS NULL",
                `((("posthog_events_event" = 'a') AND ("posthog_events_os" = 'b')) OR ("posthog_events_os" IS NULL))`,
            ],
            [
                "NOT (posthog_events_event = 'a' OR posthog_events_os = 'b')",
                `(NOT (("posthog_events_event" = 'a') OR ("posthog_events_os" = 'b')))`,
            ],
            [
                'posthog_events_os IS NOT NULL',
                `("posthog_events_os" IS NOT NULL)`,
            ],
            [
                "posthog_events_os IN ('Mac', 'iOS')",
                `("posthog_events_os" IN ('Mac', 'iOS'))`,
            ],
            [
                "posthog_events_os NOT IN ('Mac')",
                `("posthog_events_os" NOT IN ('Mac'))`,
            ],
            [
                "posthog_events_date BETWEEN DATE '2026-01-01' AND DATE '2026-01-31'",
                `("posthog_events_date" BETWEEN toDate('2026-01-01') AND toDate('2026-01-31'))`,
            ],
            [
                "posthog_events_pathname LIKE '/docs%'",
                `(like("posthog_events_pathname", '/docs%'))`,
            ],
            [
                "posthog_events_pathname NOT ILIKE '/DOCS%'",
                `(notILike("posthog_events_pathname", '/DOCS%'))`,
            ],
            [
                "lower(posthog_events_os) = 'mac'",
                `(lowerUTF8("posthog_events_os") = 'mac')`,
            ],
            [
                'length(posthog_events_pathname) > 1',
                `(lengthUTF8("posthog_events_pathname") > 1)`,
            ],
            [
                "coalesce(posthog_events_os, 'none') = 'none'",
                `(coalesce("posthog_events_os", 'none') = 'none')`,
            ],
            [
                "posthog_events_os || '!' = 'Mac!'",
                `((concat("posthog_events_os", '!')) = 'Mac!')`,
            ],
            [
                "CASE WHEN posthog_events_os = 'Mac' THEN 1 ELSE 0 END = 1",
                `((CASE WHEN ("posthog_events_os" = 'Mac') THEN 1 ELSE 0 END) = 1)`,
            ],
            [
                'length(posthog_events_pathname) / 2 > 1',
                `(((lengthUTF8("posthog_events_pathname")) / (2)) > 1)`,
            ],
            [
                "e.posthog_events_os = 'it''s'",
                `("posthog_events_os" = 'it''s')`,
            ],
        ])('writes %s as HogQL means it', async (condition, hogql) => {
            const written = await transpile(
                `SELECT posthog_events_event FROM live.posthog_events AS e WHERE ${condition}`,
            );
            expect(
                written?.split('\n').find((line) => line.startsWith('WHERE (')),
            ).toBe(`WHERE ${hogql}`);
        });

        it.each<[string, string]>([
            [
                'ROW_NUMBER() OVER (PARTITION BY posthog_events_os ORDER BY posthog_events_timestamp)',
                'row_number() OVER (PARTITION BY "posthog_events_os" ORDER BY "posthog_events_timestamp" ASC NULLS LAST)',
            ],
            [
                'DENSE_RANK() OVER (ORDER BY posthog_events_timestamp DESC NULLS FIRST)',
                'dense_rank() OVER (ORDER BY "posthog_events_timestamp" DESC NULLS FIRST)',
            ],
            [
                'COUNT(*) OVER (PARTITION BY posthog_events_os)',
                'count() OVER (PARTITION BY "posthog_events_os")',
            ],
            [
                'SUM(length(posthog_events_pathname)) OVER (ORDER BY posthog_events_timestamp ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
                'sum(lengthUTF8("posthog_events_pathname")) OVER (ORDER BY "posthog_events_timestamp" ASC NULLS LAST ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
            ],
            [
                'COUNT(DISTINCT posthog_events_distinct_id)',
                'count(DISTINCT "posthog_events_distinct_id")',
            ],
        ])('writes %s', async (expression, hogql) => {
            const written = await transpile(
                `SELECT ${expression} AS x FROM live.posthog_events`,
            );
            expect(outer(written)?.split('\n')[0]).toBe(
                `SELECT ${hogql} AS "x"`,
            );
        });

        it.each<[string, string]>([
            [
                'rounding, whose ties differ',
                'SELECT round(length(posthog_events_pathname) / 3) AS x FROM live.posthog_events',
            ],
            [
                'lag, which defaults to 0 or empty in ClickHouse',
                'SELECT lag(posthog_events_os) OVER (ORDER BY posthog_events_timestamp) AS x FROM live.posthog_events',
            ],
            [
                'a cast to an integer, which ClickHouse truncates',
                'SELECT CAST(posthog_events_os AS INTEGER) AS x FROM live.posthog_events',
            ],
            [
                'a sum without GROUP BY, which ClickHouse gives 0 over no rows',
                'SELECT sum(length(posthog_events_pathname)) AS x FROM live.posthog_events',
            ],
            [
                'a LIKE pattern with a backslash, which escapes in ClickHouse only',
                "SELECT posthog_events_os FROM live.posthog_events WHERE posthog_events_pathname LIKE '%\\_%'",
            ],
            [
                'modulo, which throws by zero in ClickHouse',
                'SELECT posthog_events_os FROM live.posthog_events WHERE length(posthog_events_pathname) % 2 = 0',
            ],
            [
                'NULL in an IN list',
                "SELECT posthog_events_os FROM live.posthog_events WHERE posthog_events_os IN (NULL, 'Mac')",
            ],
            [
                'QUALIFY',
                'SELECT posthog_events_os FROM live.posthog_events QUALIFY row_number() OVER () = 1',
            ],
            [
                'a join',
                'SELECT a.posthog_events_os FROM live.posthog_events a JOIN live.posthog_events b ON a.posthog_events_os = b.posthog_events_os',
            ],
            [
                'a subquery',
                'SELECT posthog_events_os FROM (SELECT posthog_events_os FROM live.posthog_events)',
            ],
            [
                'a CTE',
                'WITH t AS (SELECT posthog_events_os FROM live.posthog_events) SELECT posthog_events_os FROM t',
            ],
            ['SELECT *', 'SELECT * FROM live.posthog_events'],
            [
                'an alias that names another column',
                'SELECT posthog_events_event AS posthog_events_os FROM live.posthog_events',
            ],
            [
                'a column it does not have',
                'SELECT nope FROM live.posthog_events',
            ],
            [
                'OFFSET',
                'SELECT posthog_events_os FROM live.posthog_events LIMIT 1 OFFSET 2',
            ],
            ['another table', 'SELECT posthog_events_os FROM live.other'],
        ])('leaves %s to the next strategy', async (_reason, sql) => {
            expect(await transpile(sql)).toBeUndefined();
        });

        it('takes the default date range off when the query filters by event time', async () => {
            const written = await transpile(
                `SELECT COUNT(*) AS events FROM live.posthog_events
                 WHERE posthog_events_week >= DATE '2026-01-05'`,
            );
            expect(written).not.toContain('2026-10-24');
            expect(written).toContain(
                `FROM "events" AS "posthog_events"\n) AS live_rows`,
            );
        });

        it('filters every row it reads by the row filter', async () => {
            const written = await postHogQuery.transpile!({
                tree: await parseLql(
                    'SELECT posthog_events_event, ROW_NUMBER() OVER () AS n FROM live.posthog_events',
                ),
                explore: EVENTS,
                rowFilter: `"posthog_events".properties.$browser IN ('Chrome')`,
                now: NOW,
            });
            expect(written).toContain(
                `WHERE ("posthog_events".properties.$browser IN ('Chrome')) AND toDate(`,
            );
        });
    });

    describe('planLiveSql', () => {
        it('keeps a query the vendor answers whole as a metric query', async () => {
            const planned = await plan(
                'SELECT posthog_events_event, COUNT(*) FROM live.posthog_events GROUP BY 1',
            );
            expect(planned.kind).toBe('metric_query');
        });

        it('transpiles a window function a metric query refuses', async () => {
            const planned = await plan(
                'SELECT posthog_events_event, ROW_NUMBER() OVER (ORDER BY posthog_events_timestamp) AS n FROM live.posthog_events',
            );
            expect(planned).toMatchObject({ kind: 'transpiled' });
        });

        it('applies the row filter with the user attribute filled in, instead of refusing', async () => {
            const explore = withRowFilter(
                EVENTS,
                '"posthog_events".properties.$browser = ${lightdash.attributes.browser}',
            );
            const planned = await plan(
                'SELECT posthog_events_event, COUNT(*) AS events FROM live.posthog_events GROUP BY 1',
                explore,
            );
            expect(planned.kind).toBe('transpiled');
            expect(planned.kind === 'transpiled' && planned.query).toContain(
                `WHERE (("posthog_events".properties.$browser = 'Chrome'))`,
            );
            // GROUP BY 1 groups by the first output, not by the constant
            expect(planned.kind === 'transpiled' && planned.query).toContain(
                'GROUP BY "posthog_events_event"',
            );
        });

        it("refuses with the metric query's reason when the vendor can't run it either", async () => {
            const error = await plan(
                'SELECT lag(posthog_events_os) OVER () FROM live.posthog_events',
            ).catch((e: unknown) => e);
            expect(error).toBeInstanceOf(ParameterError);
            expect((error as ParameterError).message).toContain(
                "window functions aren't supported on live tables",
            );
        });

        it('refuses on an integration with no transpiler', async () => {
            const error = await plan(
                'SELECT Name, ROW_NUMBER() OVER () FROM live.salesforce_opportunities',
                OPPORTUNITIES,
            ).catch((e: unknown) => e);
            expect(error).toBeInstanceOf(ParameterError);
        });
    });
});
