import { FilterOperator } from '@lightdash/common';
import { toLiveFilterSql, type LiveRowFilter } from './filter';
import { getLiveStoredTypes, toLiveSqlColumnRef, withLiveSql } from './sql';

const ROWS = [
    { name: 'Acme', size: 12 },
    { name: 'acme labs', size: 3 },
    { name: 'Globex', size: null },
    { name: null, size: 40 },
];

/** The names of the rows DuckDB keeps through the filter, in row order. */
const keep = async (
    filter: Omit<LiveRowFilter, 'caseSensitive'>,
    caseSensitive = true,
) => {
    const table = { rows: ROWS, columns: {} };
    const value = {
        sql: toLiveSqlColumnRef(filter.fieldId),
        type: getLiveStoredTypes(table)[filter.fieldId],
    };
    const { rows } = await withLiveSql({ t: table }, (session) =>
        session.run(
            `SELECT name FROM t WHERE ${toLiveFilterSql(value, {
                ...filter,
                caseSensitive,
            })} ORDER BY __row`,
        ),
    );
    return rows.map((row) => row.name);
};

describe('toLiveFilterSql', async () => {
    it('keeps empty values on "is not" and drops them on "is", as Lightdash SQL does', async () => {
        expect(
            await keep({
                fieldId: 'name',
                operator: FilterOperator.EQUALS,
                values: ['Acme'],
            }),
        ).toEqual(['Acme']);
        expect(
            await keep({
                fieldId: 'name',
                operator: FilterOperator.NOT_EQUALS,
                values: ['Acme'],
            }),
        ).toEqual(['acme labs', 'Globex', null]);
    });

    it('matches text case-insensitively only when the explore says so', async () => {
        expect(
            await keep({
                fieldId: 'name',
                operator: FilterOperator.INCLUDE,
                values: ['acme'],
            }),
        ).toEqual(['acme labs']);
        expect(
            await keep(
                {
                    fieldId: 'name',
                    operator: FilterOperator.INCLUDE,
                    values: ['acme'],
                },
                false,
            ),
        ).toEqual(['Acme', 'acme labs']);
        expect(
            await keep(
                {
                    fieldId: 'name',
                    operator: FilterOperator.STARTS_WITH,
                    values: ['GLO'],
                },
                false,
            ),
        ).toEqual(['Globex']);
        expect(
            await keep({
                fieldId: 'name',
                operator: FilterOperator.NOT_INCLUDE,
                values: ['cme'],
            }),
        ).toEqual(['Globex', null]);
    });

    it('compares numbers as numbers and drops empty values', async () => {
        expect(
            await keep({
                fieldId: 'size',
                operator: FilterOperator.GREATER_THAN,
                values: [10],
            }),
        ).toEqual(['Acme', null]);
        expect(
            await keep({
                fieldId: 'size',
                operator: FilterOperator.LESS_THAN_OR_EQUAL,
                values: ['12'],
            }),
        ).toEqual(['Acme', 'acme labs']);
        expect(
            await keep({
                fieldId: 'size',
                operator: FilterOperator.EQUALS,
                values: [3, 40],
            }),
        ).toEqual(['acme labs', null]);
    });

    it('reads null filters, and keeps every row for a filter without values', async () => {
        expect(
            await keep({
                fieldId: 'size',
                operator: FilterOperator.NULL,
                values: [],
            }),
        ).toEqual(['Globex']);
        expect(
            await keep({
                fieldId: 'name',
                operator: FilterOperator.NOT_NULL,
                values: [],
            }),
        ).toEqual(['Acme', 'acme labs', 'Globex']);
        expect(
            await keep({
                fieldId: 'name',
                operator: FilterOperator.EQUALS,
                values: [],
            }),
        ).toEqual(['Acme', 'acme labs', 'Globex', null]);
    });
});
