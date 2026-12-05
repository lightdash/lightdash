import { SupportedDbtAdapter } from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { EXPLORE, QUERY_BUILDER_UTC_TIMEZONE } from './MetricQueryBuilder.mock';
import { QueryComposer } from './QueryComposer';
import { applyLimitToSqlQuery } from './utils';

const { FABRIC } = SupportedDbtAdapter;

const limitSql = (sqlQuery: string, limit: number | null | undefined) =>
    applyLimitToSqlQuery({ sqlQuery, limit, adapterType: FABRIC });

describe('applyLimitToSqlQuery on Fabric', () => {
    test('adds ORDER BY and OFFSET/FETCH when the query has no order', () => {
        expect(limitSql('SELECT * FROM t', 500)).toBe(
            'SELECT * FROM t ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY',
        );
    });

    test('reuses the ORDER BY of the outer query', () => {
        expect(limitSql('SELECT * FROM t ORDER BY a DESC;', 500)).toBe(
            'SELECT * FROM t ORDER BY a DESC OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY',
        );
    });

    test('ignores an ORDER BY nested in a window or subquery', () => {
        expect(
            limitSql(
                'SELECT a, ROW_NUMBER() OVER (ORDER BY a) AS rn FROM t',
                500,
            ),
        ).toBe(
            'SELECT a, ROW_NUMBER() OVER (ORDER BY a) AS rn FROM t ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY',
        );
    });

    test('keeps the smaller of an existing FETCH and the limit', () => {
        expect(
            limitSql(
                'SELECT * FROM t ORDER BY a OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY',
                500,
            ),
        ).toBe(
            'SELECT * FROM t ORDER BY a OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY',
        );
        expect(
            limitSql(
                'SELECT * FROM t ORDER BY a OFFSET 20 ROWS FETCH NEXT 1000 ROWS ONLY',
                500,
            ),
        ).toBe(
            'SELECT * FROM t ORDER BY a OFFSET 20 ROWS FETCH NEXT 500 ROWS ONLY',
        );
    });

    test('leaves a TOP query alone', () => {
        expect(limitSql('SELECT TOP 10 * FROM t', 500)).toBe(
            'SELECT TOP 10 * FROM t',
        );
    });

    test('does not read keywords inside string literals', () => {
        expect(limitSql("SELECT 'order by top' AS a FROM t", 5)).toBe(
            "SELECT 'order by top' AS a FROM t ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 5 ROWS ONLY",
        );
    });

    test('never writes LIMIT', () => {
        expect(limitSql('SELECT * FROM t', 500)).not.toMatch(/\bLIMIT\b/);
    });
});

describe('metric query on Fabric', () => {
    const sql = new QueryComposer(
        {
            metricQuery: {
                exploreName: EXPLORE.name,
                dimensions: ['table1_shared'],
                metrics: ['table1_metric1'],
                filters: {},
                sorts: [
                    {
                        fieldId: 'table1_metric1',
                        descending: true,
                        nullsFirst: false,
                    },
                ],
                limit: 10,
                tableCalculations: [],
            },
        },
        {
            explore: EXPLORE,
            warehouseSqlBuilder: warehouseSqlBuilderFromType(FABRIC),
            timezone: QUERY_BUILDER_UTC_TIMEZONE,
        },
    ).getSql({ columnLimit: 10 });

    test('groups by expression, not select position', () => {
        expect(sql).toContain('GROUP BY "table1".shared');
        expect(sql).not.toMatch(/GROUP BY\s+\d/);
    });

    test('places nulls with a CASE sort key', () => {
        expect(sql).toContain(
            'ORDER BY CASE WHEN "table1_metric1" IS NULL THEN 1 ELSE 0 END, "table1_metric1" DESC',
        );
        expect(sql).not.toMatch(/NULLS (FIRST|LAST)/);
    });

    test('limits with OFFSET/FETCH', () => {
        expect(sql).toMatch(/OFFSET 0 ROWS FETCH NEXT 10 ROWS ONLY$/);
        expect(sql).not.toMatch(/\bLIMIT\b/);
    });
});
