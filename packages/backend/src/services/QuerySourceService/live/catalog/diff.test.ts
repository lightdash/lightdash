import { DimensionType, FilterOperator } from '@lightdash/common';
import { column, type LiveCatalog, type LiveCatalogTable } from './catalog';
import { diffLiveCatalogs } from './diff';

const STRING_FILTERS = [FilterOperator.EQUALS];
const NUMBER_FILTERS = [FilterOperator.EQUALS, FilterOperator.GREATER_THAN];

const DEALS: LiveCatalogTable = {
    name: 'deals',
    label: 'Deals',
    columns: [
        column({
            vendorKey: 'dealstage',
            label: 'Deal stage',
            type: DimensionType.STRING,
            filterOperators: STRING_FILTERS,
        }),
        column({
            vendorKey: 'amount',
            label: 'Amount',
            type: DimensionType.STRING,
            filterOperators: STRING_FILTERS,
        }),
    ],
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
};

const catalog = (...tables: LiveCatalogTable[]): LiveCatalog => ({
    kind: 'records',
    tables,
});

describe('diffLiveCatalogs', () => {
    it('finds nothing when the catalog is the same', () => {
        expect(diffLiveCatalogs(catalog(DEALS), catalog(DEALS))).toEqual([]);
    });

    it('names a column added, one removed and one whose type changed', () => {
        const [stage] = DEALS.columns;
        const after: LiveCatalogTable = {
            ...DEALS,
            columns: [
                {
                    ...DEALS.columns[1],
                    type: DimensionType.NUMBER,
                    filterOperators: NUMBER_FILTERS,
                },
                column({
                    vendorKey: 'closedate',
                    label: 'Close date',
                    type: DimensionType.TIMESTAMP,
                    filterOperators: [],
                }),
            ],
        };

        expect(diffLiveCatalogs(catalog(DEALS), catalog(after))).toEqual([
            expect.objectContaining({
                table: 'deals',
                label: 'Deals',
                kind: 'changed',
                details: [],
                columns: [
                    {
                        key: stage.key,
                        label: 'Deal stage',
                        kind: 'removed',
                        details: [],
                    },
                    {
                        key: 'amount',
                        label: 'Amount',
                        kind: 'changed',
                        // The new type brings its filters, so they aren't listed
                        details: ['type: string → number'],
                    },
                    {
                        key: 'closedate',
                        label: 'Close date',
                        kind: 'added',
                        details: [],
                    },
                ],
            }),
        ]);
    });

    it('gives the table as YAML before and after, columns by key and without filters', () => {
        const after: LiveCatalogTable = {
            ...DEALS,
            columns: [
                DEALS.columns[0],
                {
                    ...DEALS.columns[1],
                    type: DimensionType.NUMBER,
                    filterOperators: NUMBER_FILTERS,
                },
            ],
        };

        const [change] = diffLiveCatalogs(catalog(DEALS), catalog(after));

        expect(change.contentBefore).toContain('type: string');
        expect(change.contentAfter).toContain('type: number');
        expect(change.contentAfter).not.toContain('filters');
        const keys = change.contentAfter!.match(/- key: \S+/g);
        expect(keys).toEqual(['- key: amount', '- key: dealstage']);
    });

    it('lists a table added and one removed, with their columns', () => {
        const companies: LiveCatalogTable = {
            ...DEALS,
            name: 'companies',
            label: 'Companies',
        };

        const changes = diffLiveCatalogs(catalog(DEALS), catalog(companies));

        expect(changes.map(({ table, kind }) => [table, kind])).toEqual([
            ['deals', 'removed'],
            ['companies', 'added'],
        ]);
        expect(changes[1].columns.map(({ kind }) => kind)).toEqual([
            'added',
            'added',
        ]);
        expect(changes[0].contentAfter).toBeNull();
        expect(changes[1].contentBefore).toBeNull();
    });

    it('names what changed on the table itself', () => {
        expect(
            diffLiveCatalogs(
                catalog(DEALS),
                catalog({ ...DEALS, label: 'Deal', maxDimensions: 10 }),
            ),
        ).toEqual([
            expect.objectContaining({
                kind: 'changed',
                details: ['label: Deals → Deal', 'max dimensions: none → 10'],
                columns: [],
            }),
        ]);
    });
});
