import { LqlSyntaxError, parseLql } from './parse';
import {
    getLqlLiteral,
    LqlUnknownShapeError,
    LqlUnsupportedError,
    validateLqlStatement,
    type LqlExpression,
} from './tree';

/**
 * Golden trees: DuckDB's own parse of each query, as pinned by the
 * snapshots. A DuckDB upgrade that changes a node's shape fails here first,
 * and the validator below refuses the new shape in production.
 */
const GOLDEN_QUERIES = {
    grouped: `SELECT a, COUNT(*) FROM live.t WHERE b = 'x' AND c IN (1, 2)
              GROUP BY a HAVING COUNT(*) > 1 ORDER BY 2 DESC LIMIT 10`,
    qualified: `SELECT x.a, live.t.b, SUM(c), COUNT(DISTINCT d) FROM live.t AS x
                GROUP BY ALL ORDER BY x.a NULLS FIRST`,
    filters: `SELECT a FROM live.t
              WHERE a LIKE 'x%' AND b ILIKE '%y%' AND c NOT LIKE '%z%'
                AND d BETWEEN 1 AND 2.5 AND NOT (e BETWEEN 3 AND 4)
                AND f IS NULL AND g IS NOT NULL AND h <> 'y' AND i NOT IN ('a')
                AND j >= DATE '2026-01-01' AND k AND NOT l AND m < -1
                AND (n = TRUE OR o > TIMESTAMP '2026-01-01 10:00')`,
    dates: `SELECT date_trunc('month', a), date_part('year', a) FROM live.t`,
    expressions: `SELECT CASE WHEN a > 1 THEN 'big' ELSE 'small' END,
                    COALESCE(b, 0), b / NULLIF(c, 0), b // 2, a || 'x',
                    CAST(a AS VARCHAR), a::DECIMAL(10, 2), *, x.*
                  FROM live.t x`,
};

const stripLocations = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(stripLocations);
    if (typeof node !== 'object' || node === null) return node;
    return Object.fromEntries(
        Object.entries(node)
            .filter(([key]) => key !== 'query_location')
            .map(([key, value]) => [key, stripLocations(value)]),
    );
};

describe('DuckDB parse trees', () => {
    it.each(Object.entries(GOLDEN_QUERIES))(
        'keeps the %s shape',
        async (_, sql) => {
            expect(stripLocations(await parseLql(sql))).toMatchSnapshot();
        },
    );

    it.each(Object.entries(GOLDEN_QUERIES))(
        'validates the %s tree',
        async (_, sql) => {
            expect(validateLqlStatement(await parseLql(sql)).type).toBe(
                'SELECT_NODE',
            );
        },
    );

    it("refuses SQL DuckDB can't parse", async () => {
        await expect(parseLql('SELEC a FROM live.t')).rejects.toThrow(
            new LqlSyntaxError('syntax error at or near "SELEC"'),
        );
    });
});

describe('validateLqlStatement', () => {
    it.each<[string, string, string]>([
        [
            'a join',
            'SELECT a FROM live.t JOIN live.u ON true',
            'it reads more than one table',
        ],
        [
            'two tables',
            'SELECT a FROM live.t, live.u',
            'it reads more than one table',
        ],
        [
            'a subquery in FROM',
            'SELECT a FROM (SELECT a FROM live.t) s',
            'subqueries',
        ],
        [
            'a subquery in WHERE',
            'SELECT a FROM live.t WHERE a IN (SELECT 1)',
            'subqueries',
        ],
        ['a CTE', 'WITH c AS (SELECT 1) SELECT a FROM live.t', 'CTEs (WITH)'],
        ['a UNION', 'SELECT a FROM live.t UNION SELECT a FROM live.t', 'UNION'],
        [
            'a window function',
            'SELECT row_number() OVER () FROM live.t',
            'window functions',
        ],
        ['DISTINCT', 'SELECT DISTINCT a FROM live.t', 'SELECT DISTINCT'],
        [
            'a FILTER clause',
            'SELECT COUNT(*) FILTER (WHERE a) FROM live.t',
            'FUNCTION with filter set',
        ],
        [
            'an ordered aggregate',
            'SELECT string_agg(a ORDER BY b) FROM live.t',
            'FUNCTION with order_bys set',
        ],
        [
            'ROLLUP',
            'SELECT a FROM live.t GROUP BY ROLLUP (a)',
            'SELECT_NODE with group_sets set',
        ],
        [
            'QUALIFY',
            'SELECT a FROM live.t QUALIFY a',
            'SELECT_NODE with qualify set',
        ],
        ['OFFSET', 'SELECT a FROM live.t LIMIT 1 OFFSET 1', 'with offset set'],
        [
            'TRY_CAST',
            'SELECT TRY_CAST(a AS INT) FROM live.t',
            'CAST with try_cast set',
        ],
        [
            'SELECT * EXCLUDE',
            'SELECT * EXCLUDE (a) FROM live.t',
            'STAR with exclude_list set',
        ],
        ['SAMPLE', 'SELECT a FROM live.t USING SAMPLE 10%', 'with sample set'],
        [
            'two statements',
            'SELECT a FROM live.t; SELECT b FROM live.t',
            'it has 2 statements',
        ],
        ['a statement other than SELECT', 'DELETE FROM live.t', ''],
        ['no table', 'SELECT 1', 'it reads no table'],
    ])('refuses %s', async (_, sql, message) => {
        const tree = await parseLql(sql).catch(() => null);
        expect(() => validateLqlStatement(tree)).toThrow(LqlUnsupportedError);
        expect(() => validateLqlStatement(tree)).toThrow(message);
    });

    it('refuses a field DuckDB adds to a node it knows, naming it', async () => {
        const tree = (await parseLql('SELECT a FROM live.t')) as {
            statements: { node: { select_list: object[] } }[];
        };
        const [column] = tree.statements[0].node.select_list;
        Object.assign(column, { collation: 'nocase' });

        expect(() => validateLqlStatement(tree)).toThrow(
            new LqlUnknownShapeError(
                'COLUMN_REF has a field "collation" Lightdash doesn\'t read ($.statements[0].node.select_list[0])',
            ),
        );
    });

    it('refuses a node type it doesn’t list', async () => {
        const tree = (await parseLql('SELECT a FROM live.t')) as {
            statements: { node: { select_list: object[] } }[];
        };
        tree.statements[0].node.select_list[0] = {
            class: 'MATCH',
            type: 'MATCH_EXPR',
        };

        expect(() => validateLqlStatement(tree)).toThrow(
            new LqlUnknownShapeError(
                "DuckDB reads part of it as MATCH MATCH_EXPR, which live tables don't run ($.statements[0].node.select_list[0])",
            ),
        );
    });
});

describe('getLqlLiteral', () => {
    it.each<[string, unknown]>([
        ["'it''s'", "it's"],
        ['42', 42],
        ['12345678901234', 12345678901234],
        ['2.5', 2.5],
        ['-1.25', -1.25],
        ['1e3', 1000],
        ['TRUE', true],
        ['false', false],
        ['NULL', null],
        ["DATE '2026-01-01'", '2026-01-01'],
        ["TIMESTAMP '2026-01-01 10:00'", '2026-01-01 10:00'],
        ['a', undefined],
        ['1 + 1', undefined],
    ])('reads %s as %j', async (literal, value) => {
        const select = validateLqlStatement(
            await parseLql(`SELECT ${literal} FROM live.t`),
        );
        const [node] = select.select_list as LqlExpression[];
        expect(getLqlLiteral(node)).toEqual(value);
    });
});
