import { FilterOperator } from '@lightdash/common';
import { filterLiveRows, type LiveRowFilter } from './filter';

const ROWS = [
    { name: 'Acme', size: 12 },
    { name: 'acme labs', size: 3 },
    { name: 'Globex', size: null },
    { name: null, size: 40 },
];

const keep = (
    filter: Omit<LiveRowFilter, 'caseSensitive'>,
    caseSensitive = true,
) =>
    filterLiveRows(ROWS, [{ ...filter, caseSensitive }]).map((row) => row.name);

describe('filterLiveRows', () => {
    it('keeps empty values on "is not" and drops them on "is", as Lightdash SQL does', () => {
        expect(
            keep({
                fieldId: 'name',
                operator: FilterOperator.EQUALS,
                values: ['Acme'],
            }),
        ).toEqual(['Acme']);
        expect(
            keep({
                fieldId: 'name',
                operator: FilterOperator.NOT_EQUALS,
                values: ['Acme'],
            }),
        ).toEqual(['acme labs', 'Globex', null]);
    });

    it('matches text case-insensitively only when the explore says so', () => {
        expect(
            keep({
                fieldId: 'name',
                operator: FilterOperator.INCLUDE,
                values: ['acme'],
            }),
        ).toEqual(['acme labs']);
        expect(
            keep(
                {
                    fieldId: 'name',
                    operator: FilterOperator.INCLUDE,
                    values: ['acme'],
                },
                false,
            ),
        ).toEqual(['Acme', 'acme labs']);
        expect(
            keep(
                {
                    fieldId: 'name',
                    operator: FilterOperator.STARTS_WITH,
                    values: ['GLO'],
                },
                false,
            ),
        ).toEqual(['Globex']);
        expect(
            keep({
                fieldId: 'name',
                operator: FilterOperator.NOT_INCLUDE,
                values: ['cme'],
            }),
        ).toEqual(['Globex', null]);
    });

    it('compares numbers as numbers and drops empty values', () => {
        expect(
            keep({
                fieldId: 'size',
                operator: FilterOperator.GREATER_THAN,
                values: [10],
            }),
        ).toEqual(['Acme', null]);
        expect(
            keep({
                fieldId: 'size',
                operator: FilterOperator.LESS_THAN_OR_EQUAL,
                values: ['12'],
            }),
        ).toEqual(['Acme', 'acme labs']);
        expect(
            keep({
                fieldId: 'size',
                operator: FilterOperator.EQUALS,
                values: [3, 40],
            }),
        ).toEqual(['acme labs', null]);
    });

    it('reads null filters, and keeps every row for a filter without values', () => {
        expect(
            keep({
                fieldId: 'size',
                operator: FilterOperator.NULL,
                values: [],
            }),
        ).toEqual(['Globex']);
        expect(
            keep({
                fieldId: 'name',
                operator: FilterOperator.NOT_NULL,
                values: [],
            }),
        ).toEqual(['Acme', 'acme labs', 'Globex']);
        expect(
            keep({
                fieldId: 'name',
                operator: FilterOperator.EQUALS,
                values: [],
            }),
        ).toEqual(['Acme', 'acme labs', 'Globex', null]);
    });
});
