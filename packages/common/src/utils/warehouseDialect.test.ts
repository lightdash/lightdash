import { SupportedDbtAdapter } from '../types/dbt';
import {
    getGroupBySql,
    getLimitSql,
    getOrderBySql,
    stripSelectAlias,
} from './warehouseDialect';

const { POSTGRES, FABRIC } = SupportedDbtAdapter;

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

describe('stripSelectAlias', () => {
    test.each([
        ['  "orders".status AS "orders_status"', '"orders".status'],
        [
            'DATETRUNC(month, o.created) AS [orders_month]',
            'DATETRUNC(month, o.created)',
        ],
        ['CAST(x AS varchar(10)) AS "x_text"', 'CAST(x AS varchar(10))'],
        ['"orders".status', '"orders".status'],
    ])('%s', (select, expected) => {
        expect(stripSelectAlias(select)).toBe(expected);
    });
});

describe('getGroupBySql', () => {
    const selects = [
        '  "orders".status AS "orders_status"',
        '  DATETRUNC(month, "orders".created) AS "orders_created_month"',
    ];

    test('returns undefined when there is nothing to group by', () => {
        expect(getGroupBySql(POSTGRES, [])).toBeUndefined();
        expect(getGroupBySql(FABRIC, [])).toBeUndefined();
    });

    test('groups by select position where the warehouse allows it', () => {
        expect(getGroupBySql(POSTGRES, selects)).toBe('GROUP BY 1,2');
        expect(getGroupBySql(POSTGRES, selects, ', ')).toBe('GROUP BY 1, 2');
    });

    test('repeats the select expressions for Fabric', () => {
        expect(getGroupBySql(FABRIC, selects)).toBe(
            'GROUP BY "orders".status, DATETRUNC(month, "orders".created)',
        );
    });
});

describe('getOrderBySql', () => {
    test('leaves null placement to the warehouse when unset', () => {
        expect(
            getOrderBySql(FABRIC, '"a"', {
                descending: true,
                nullsFirst: undefined,
            }),
        ).toBe('"a" DESC');
    });

    test('writes NULLS FIRST/LAST where the warehouse supports it', () => {
        expect(
            getOrderBySql(POSTGRES, '"a"', {
                descending: false,
                nullsFirst: true,
            }),
        ).toBe('"a" NULLS FIRST');
        expect(
            getOrderBySql(POSTGRES, '"a"', {
                descending: true,
                nullsFirst: false,
            }),
        ).toBe('"a" DESC NULLS LAST');
    });

    test('sorts on a null flag first for Fabric', () => {
        expect(
            getOrderBySql(FABRIC, '"a"', {
                descending: true,
                nullsFirst: false,
            }),
        ).toBe('CASE WHEN "a" IS NULL THEN 1 ELSE 0 END, "a" DESC');
        expect(
            getOrderBySql(FABRIC, '"a"', {
                descending: false,
                nullsFirst: true,
            }),
        ).toBe('CASE WHEN "a" IS NULL THEN 0 ELSE 1 END, "a"');
    });
});
