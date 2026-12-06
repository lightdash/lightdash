import { describe, expect, it } from 'vitest';
import { compile } from '../src/index';

const columns = {
    revenue: 'revenue',
    cost: 'cost',
    name: 'name',
    is_active: 'is_active',
    created_at: 'created_at',
    shipped_at: 'shipped_at',
};

const fabric = (
    formula: string,
    options: Partial<Parameters<typeof compile>[1]> = {},
) => compile(formula, { dialect: 'fabric', columns, ...options });

describe('fabric dialect', () => {
    it.each([
        ['=revenue / cost', '(CAST("revenue" AS FLOAT) / NULLIF("cost", 0))'],
        ['=revenue % 2', '("revenue" % 2)'],
        ['=AVG(revenue)', 'AVG(CAST("revenue" AS FLOAT))'],
        ['=ROUND(revenue)', 'ROUND("revenue", 0)'],
        ['=ROUND(revenue, 2)', 'ROUND("revenue", 2)'],
        ['=CEIL(revenue)', 'CEILING("revenue")'],
        ['=LEN(name)', 'LEN("name")'],
        ['=CONCAT(name)', `CONCAT("name", '')`],
        ['=CONCAT(name, "x")', `CONCAT("name", 'x')`],
        ['=STRPOS(name, "a")', `CHARINDEX('a', "name")`],
        ['=YEAR(created_at)', 'DATEPART(YEAR, "created_at")'],
        ['=LAST_DAY(created_at)', 'EOMONTH("created_at")'],
        ['=TODAY()', 'CAST(GETDATE() AS DATE)'],
        ['=DATE_TRUNC("month", created_at)', 'DATETRUNC(month, "created_at")'],
        [
            '=DATE_TRUNC("week", created_at)',
            'DATETRUNC(iso_week, "created_at")',
        ],
        ['=DATE_ADD(created_at, 3, "day")', 'DATEADD(day, 3, "created_at")'],
        [
            '=DATE_DIFF(created_at, shipped_at, "month")',
            'DATEDIFF(month, "created_at", "shipped_at")',
        ],
        [
            '=DATE_DIFF(created_at, shipped_at, "week")',
            '(DATEDIFF(day, DATETRUNC(iso_week, "created_at"), DATETRUNC(iso_week, "shipped_at")) / 7)',
        ],
    ])('compiles %s', (formula, sql) => {
        expect(fabric(formula)).toBe(sql);
    });

    it('offsets a non-Monday week start around iso_week', () => {
        expect(
            fabric('=DATE_TRUNC("week", created_at)', { weekStartDay: 6 }),
        ).toBe(
            'DATEADD(day, 6, DATETRUNC(iso_week, DATEADD(day, -6, "created_at")))',
        );
    });

    it('rejects SPLIT_PART', () => {
        expect(() => fabric('=SPLIT_PART(name, "-", 1)')).toThrow(
            'SPLIT_PART is not supported on Microsoft Fabric',
        );
    });

    describe('booleans', () => {
        it('keeps a comparison as a predicate inside IF', () => {
            expect(fabric('=IF(revenue > cost, 1, 0)')).toBe(
                'CASE WHEN ("revenue" > "cost") THEN 1 ELSE 0 END',
            );
        });

        it('compares a boolean column with a number', () => {
            expect(fabric('=IF(is_active = 1, 1, 0)')).toBe(
                'CASE WHEN ("is_active" = 1) THEN 1 ELSE 0 END',
            );
        });

        it('turns a boolean literal into a predicate', () => {
            expect(fabric('=IF(TRUE, 1, 0)')).toBe(
                'CASE WHEN (1 = 1) THEN 1 ELSE 0 END',
            );
        });

        it('turns a top-level comparison into a value', () => {
            expect(fabric('=revenue > cost')).toBe(
                'CASE WHEN ("revenue" > "cost") THEN 1 WHEN NOT ("revenue" > "cost") THEN 0 END',
            );
        });

        it('turns ISNULL into a value at the top level only', () => {
            expect(fabric('=ISNULL(revenue)')).toBe(
                'CASE WHEN ("revenue" IS NULL) THEN 1 WHEN NOT ("revenue" IS NULL) THEN 0 END',
            );
            expect(fabric('=COUNTIF(ISNULL(revenue))')).toBe(
                'COUNT(CASE WHEN ("revenue" IS NULL) THEN 1 END)',
            );
        });

        it('keeps predicates under AND / NOT', () => {
            expect(
                fabric('=IF(revenue > 0 AND NOT(is_active = 1), 1, 0)'),
            ).toBe(
                'CASE WHEN (("revenue" > 0) AND (NOT ("is_active" = 1))) THEN 1 ELSE 0 END',
            );
        });

        it('emits bit literals in value positions', () => {
            expect(fabric('=IF(revenue > 0, TRUE, FALSE)')).toBe(
                'CASE WHEN ("revenue" > 0) THEN 1 ELSE 0 END',
            );
        });

        it('compiles STARTS_WITH as a predicate', () => {
            expect(fabric('=IF(STARTS_WITH(name, "a"), 1, 0)')).toBe(
                `CASE WHEN (LEFT("name", LEN('a')) = 'a') THEN 1 ELSE 0 END`,
            );
        });
    });

    describe('windows', () => {
        it('falls back to a constant ORDER BY', () => {
            expect(fabric('=ROW_NUMBER()')).toBe(
                'ROW_NUMBER() OVER (ORDER BY (SELECT NULL))',
            );
            expect(fabric('=RUNNING_TOTAL(revenue)')).toBe(
                'SUM("revenue") OVER (ORDER BY (SELECT NULL) ROWS UNBOUNDED PRECEDING)',
            );
        });

        it('uses the caller sort order', () => {
            expect(
                fabric('=LAG(revenue)', {
                    defaultOrderBy: [
                        { column: 'created_at', direction: 'DESC' },
                    ],
                }),
            ).toBe('LAG("revenue") OVER (ORDER BY "created_at" DESC)');
        });

        it('orders NULLs with a sort key instead of NULLS FIRST/LAST', () => {
            expect(
                fabric('=ROW_NUMBER()', {
                    defaultOrderBy: [
                        {
                            column: 'revenue',
                            direction: 'ASC',
                            nullsFirst: false,
                        },
                    ],
                }),
            ).toBe(
                'ROW_NUMBER() OVER (ORDER BY CASE WHEN "revenue" IS NULL THEN 1 ELSE 0 END, "revenue" ASC)',
            );
        });
    });
});
