import { HOGQL_DIALECT } from '../integrations/postHog/lql';
import { translateLql, translateLqlFields } from './translate';

const hogql = (sql: string) => translateLql(sql, HOGQL_DIALECT);

describe('LQL to HogQL', () => {
    it.each<[string, string]>([
        ['${a}', '${a}'],
        ['${TABLE}.properties_x', '${TABLE}.properties_x'],
        ["${a} = 'it''s'", "(${a}) = ('it\\'s')"],
        ['${a} + 1 - 2 * 3', '((${a}) + (1)) - ((2) * (3))'],
        ['-${a}', '-(${a})'],
        ['${a} / NULLIF(${b}, 0)', '(${a}) / (nullIf(${b}, 0))'],
        ["${a} || '/'", "concat(${a}, '/')"],
        ["${a} LIKE 'x%'", "like(${a}, 'x%')"],
        ["${a} NOT ILIKE '%x'", "notILike(${a}, '%x')"],
        ['lower(${a})', 'lowerUTF8(${a})'],
        ['length(${a})', 'lengthUTF8(${a})'],
        ['COALESCE(${a}, ${b}, 0)', 'coalesce(${a}, ${b}, 0)'],
        ["split_part(${a}, '/', 2)", "splitByString('/', ${a})[2]"],
        ["date_trunc('month', ${a})", 'toStartOfMonth(${a})'],
        ['CAST(${a} AS VARCHAR)', 'toString(${a})'],
        ['${a}::DOUBLE', 'toFloat(${a})'],
        [
            "CASE WHEN ${a} > 1 THEN 'big' WHEN ${a} IS NULL THEN NULL ELSE 'small' END",
            "CASE WHEN (${a}) > (1) THEN 'big' WHEN (${a}) IS NULL THEN NULL ELSE 'small' END",
        ],
        [
            "${a} IN ('x', 'y') AND NOT ${b} OR ${c} BETWEEN 1 AND 2",
            "(((${a}) IN ('x', 'y')) AND (NOT (${b}))) OR ((${c}) BETWEEN (1) AND (2))",
        ],
        ['COUNT(*)', 'count()'],
        ['COUNT(DISTINCT ${a})', 'count(DISTINCT ${a})'],
        ['TRUE', 'true'],
        ["${a} = '${b}'", "(${a}) = ('${b}')"],
    ])('%s', async (sql, expected) => {
        expect(await hogql(sql)).toBe(expected);
    });

    it.each<[string, string]>([
        ['an aggregate that differs on no rows', 'SUM(${a})'],
        ['a function with no translation', "regexp_extract(${a}, 'x')"],
        ['integer division', '${a} // 2'],
        ['a LIKE escape', "${a} LIKE 'a\\_b'"],
        ['a pattern that is not a literal', '${a} LIKE ${b}'],
        ['a negative split index', "split_part(${a}, '/', -1)"],
        ['a cast with no translation', 'CAST(${a} AS DECIMAL(10, 2))'],
        ['an integer cast, which rounds in DuckDB', 'CAST(${a} AS INTEGER)'],
        ['modulo, which is NULL by zero in DuckDB', '${a} % 2'],
        ['two expressions', '${a}, ${b}'],
        ['a clause past the expression', '${a} FROM live.t --'],
        ['an alias', '${a} AS b'],
        ['a subquery', '(SELECT 1)'],
        ['two statements', '${a}; SELECT 1'],
        ['SQL DuckDB cannot parse', '${a} +'],
        ['a quoted column', '"my col"'],
    ])('leaves %s to the local step', async (_, sql) => {
        await expect(hogql(sql)).rejects.toThrow();
        expect(await translateLqlFields([sql], HOGQL_DIALECT)).toEqual({
            [sql]: null,
        });
    });
});
