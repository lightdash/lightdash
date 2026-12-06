import { SupportedDbtAdapter } from '../types/dbt';
import {
    getBooleanLiteralSql,
    getGroupBySql,
    getLimitSql,
    getOrderBySql,
    getSqlDialect,
    SQL_DIALECTS,
} from './warehouseDialect';

const { POSTGRES, FABRIC } = SupportedDbtAdapter;

describe('SQL_DIALECTS', () => {
    test('declares a dialect for every adapter', () => {
        expect(Object.keys(SQL_DIALECTS).sort()).toEqual(
            Object.values(SupportedDbtAdapter).sort(),
        );
    });

    test('only Fabric departs from the standard dialect', () => {
        const standard = getSqlDialect(POSTGRES);
        Object.values(SupportedDbtAdapter)
            .filter((adapter) => adapter !== FABRIC)
            .forEach((adapter) =>
                expect(getSqlDialect(adapter)).toEqual(standard),
            );
        expect(getSqlDialect(FABRIC)).toEqual({
            rowLimit: 'offsetFetch',
            groupBy: 'expression',
            nullOrdering: 'sortKey',
            booleanLiterals: { true: '1', false: '0' },
            noOpPredicate: '1=1',
        });
    });
});

describe('getLimitSql', () => {
    test('writes LIMIT for warehouses that support it', () => {
        expect(getLimitSql(POSTGRES, 500, { hasOrderBy: true })).toBe(
            'LIMIT 500',
        );
        expect(
            getLimitSql(POSTGRES, 500, { offset: 20, hasOrderBy: false }),
        ).toBe('LIMIT 500 OFFSET 20');
    });

    test('writes OFFSET/FETCH after an ORDER BY for Fabric', () => {
        expect(getLimitSql(FABRIC, 500, { hasOrderBy: true })).toBe(
            'OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY',
        );
        expect(getLimitSql(FABRIC, 500, { offset: 20, hasOrderBy: true })).toBe(
            'OFFSET 20 ROWS FETCH NEXT 500 ROWS ONLY',
        );
    });

    test('adds the ORDER BY that OFFSET/FETCH requires for Fabric', () => {
        expect(getLimitSql(FABRIC, 500, { hasOrderBy: false })).toBe(
            'ORDER BY (SELECT NULL) OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY',
        );
    });
});

describe('getGroupBySql', () => {
    const expressions = [
        '"orders".status',
        'DATETRUNC(month, CAST("orders".created AS datetime2(6)))',
    ];

    test('returns undefined when there is nothing to group by', () => {
        expect(getGroupBySql(POSTGRES, [])).toBeUndefined();
        expect(getGroupBySql(FABRIC, [])).toBeUndefined();
    });

    test('groups by select position where the warehouse allows it', () => {
        expect(getGroupBySql(POSTGRES, expressions)).toBe('GROUP BY 1,2');
        expect(getGroupBySql(POSTGRES, expressions, ', ')).toBe(
            'GROUP BY 1, 2',
        );
    });

    test('repeats the expressions for Fabric', () => {
        expect(getGroupBySql(FABRIC, expressions)).toBe(
            'GROUP BY "orders".status, DATETRUNC(month, CAST("orders".created AS datetime2(6)))',
        );
    });
});

describe('getOrderBySql', () => {
    const descending = { sortKey: '"a"', sortSql: '"a" DESC' };
    const ascending = { sortKey: '"a"', sortSql: '"a"' };

    test('leaves null placement to the warehouse when unset', () => {
        expect(
            getOrderBySql(FABRIC, { ...descending, nullsFirst: undefined }),
        ).toBe('"a" DESC');
        expect(
            getOrderBySql(POSTGRES, { ...descending, nullsFirst: undefined }),
        ).toBe('"a" DESC');
    });

    test('writes NULLS FIRST/LAST where the warehouse supports it', () => {
        expect(
            getOrderBySql(POSTGRES, { ...ascending, nullsFirst: true }),
        ).toBe('"a" NULLS FIRST');
        expect(
            getOrderBySql(POSTGRES, { ...descending, nullsFirst: false }),
        ).toBe('"a" DESC NULLS LAST');
    });

    test('sorts on a null flag first for Fabric', () => {
        expect(
            getOrderBySql(FABRIC, { ...descending, nullsFirst: false }),
        ).toBe('CASE WHEN "a" IS NULL THEN 1 ELSE 0 END, "a" DESC');
        expect(getOrderBySql(FABRIC, { ...ascending, nullsFirst: true })).toBe(
            'CASE WHEN "a" IS NULL THEN 0 ELSE 1 END, "a"',
        );
    });

    test('flags nulls on the sort key when the term sorts by another expression', () => {
        expect(
            getOrderBySql(FABRIC, {
                sortKey: '"month"',
                sortSql: 'CASE "month" WHEN \'January\' THEN 1 END ASC',
                nullsFirst: true,
            }),
        ).toBe(
            'CASE WHEN "month" IS NULL THEN 0 ELSE 1 END, CASE "month" WHEN \'January\' THEN 1 END ASC',
        );
    });
});

describe('getBooleanLiteralSql', () => {
    test('writes the warehouse boolean literals', () => {
        expect(getBooleanLiteralSql(POSTGRES, true)).toBe('true');
        expect(getBooleanLiteralSql(POSTGRES, false)).toBe('false');
        expect(getBooleanLiteralSql(FABRIC, true)).toBe('1');
        expect(getBooleanLiteralSql(FABRIC, false)).toBe('0');
    });
});
