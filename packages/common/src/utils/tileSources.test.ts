import { type DashboardTileSource } from '../types/dashboard';
import {
    DimensionType,
    FieldType,
    type FilterableDimension,
} from '../types/field';
import { FilterOperator, type DashboardFilterRule } from '../types/filter';
import {
    getTileSourceLines,
    getTileSourceOptions,
    setTileSourceField,
    withResuggestedTileSources,
    withSuggestedTileSources,
} from './tileSources';

const dimension = (table: string, name: string): FilterableDimension => ({
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name,
    label: name,
    table,
    tableLabel: table,
    sql: '',
    hidden: false,
});

const allFilterableFields = [
    dimension('orders', 'country'),
    dimension('orders', 'status'),
    dimension('payments', 'country_code'),
];

// The chart's own source has orders_country; payments joins on country_code
const sources: DashboardTileSource[] = [
    {
        sourceId: 'orders',
        label: 'Orders',
        fieldIndexes: [0, 1],
        hiddenKeyFields: [],
        joinKeyTargetByFieldId: { payments_country_code: 'orders_country' },
        // orders_secret is hidden: in no picker, yet a filter on it runs here
        isAvailable: true,
        hiddenExecutableFieldIds: ['orders_secret'],
    },
    {
        sourceId: 'payments',
        label: 'Payments',
        fieldIndexes: [2],
        hiddenKeyFields: [],
        joinKeyTargetByFieldId: { orders_country: 'payments_country_code' },
        // payments_ref is hidden: in no picker, yet a saved choice runs on it
        isAvailable: true,
        hiddenExecutableFieldIds: ['payments_ref'],
    },
];

const tile = { sources, allFilterableFields };
const available = {
    sourcesByTile: { tile: sources },
    allFilterableFields,
};
const countryField = allFilterableFields[0];
const tileTarget = { fieldId: 'orders_country', tableName: 'orders' };
const paymentsCountry = {
    fieldId: 'payments_country_code',
    tableName: 'payments',
};

const countryRule: DashboardFilterRule = {
    id: 'country',
    label: undefined,
    target: { fieldId: 'orders_country', tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values: ['FR'],
};

describe('getTileSourceLines', () => {
    it('shows a tile with no choices as it runs, the join key one tick away', () => {
        expect(getTileSourceLines(tileTarget, tile)).toEqual([
            {
                sourceId: 'orders',
                label: 'Orders',
                isAvailable: true,
                isOn: true,
                field: tileTarget,
            },
            {
                sourceId: 'payments',
                label: 'Payments',
                isAvailable: true,
                isOn: false,
                field: paymentsCountry,
            },
        ]);
    });

    it('shows a saved choice, a source left out included', () => {
        expect(
            getTileSourceLines(
                {
                    ...tileTarget,
                    sources: { orders: false, payments: paymentsCountry },
                },
                tile,
            ).map(({ isOn, field }) => ({ isOn, field })),
        ).toEqual([
            { isOn: false, field: tileTarget },
            { isOn: true, field: paymentsCountry },
        ]);
    });
    it('reads a saved field the source no longer has as off', () => {
        const gone = { fieldId: 'payments_removed', tableName: 'payments' };
        expect(
            getTileSourceLines(
                { ...tileTarget, sources: { payments: gone } },
                tile,
            )[1],
        ).toEqual(
            expect.objectContaining({ isOn: false, field: paymentsCountry }),
        );
    });
});

describe('setTileSourceField', () => {
    it("writes off a source's saved field it no longer has, as shown", () => {
        const gone = { fieldId: 'payments_removed', tableName: 'payments' };
        const saved = {
            ...tileTarget,
            sources: { orders: tileTarget, payments: gone },
        };
        expect(getTileSourceLines(saved, tile)[1].isOn).toBe(false);

        expect(
            setTileSourceField(saved, tile, 'orders', tileTarget)?.sources,
        ).toEqual({ orders: tileTarget, payments: false });
    });

    it("keeps an unavailable source's saved field when another source is edited", () => {
        const unavailable = {
            sources: [
                sources[0],
                {
                    ...sources[1],
                    fieldIndexes: [],
                    joinKeyTargetByFieldId: {},
                    isAvailable: false,
                    hiddenExecutableFieldIds: [],
                },
            ],
            allFilterableFields,
        };
        const saved = {
            ...tileTarget,
            sources: { orders: tileTarget, payments: paymentsCountry },
        };

        expect(getTileSourceLines(saved, unavailable)[1]).toEqual(
            expect.objectContaining({ isAvailable: false, isOn: true }),
        );
        expect(setTileSourceField(saved, unavailable, 'orders', null)).toEqual({
            ...tileTarget,
            sources: { orders: false, payments: paymentsCountry },
        });
    });

    it('writes the hidden field a source runs without a saved choice', () => {
        const secret = { fieldId: 'orders_secret', tableName: 'orders' };
        expect(getTileSourceLines(secret, tile)[0]).toEqual(
            expect.objectContaining({ isOn: true, field: secret }),
        );

        expect(
            setTileSourceField(secret, tile, 'payments', paymentsCountry)
                ?.sources,
        ).toEqual({ orders: secret, payments: paymentsCountry });
    });

    it('drops saved ids the chart no longer has', () => {
        const saved = {
            ...tileTarget,
            sources: { orders: tileTarget, gone: paymentsCountry },
        };

        expect(
            setTileSourceField(saved, tile, 'payments', paymentsCountry)
                ?.sources,
        ).toEqual({ orders: tileTarget, payments: paymentsCountry });
    });

    it('turns the tile off when the last current source goes off', () => {
        const saved = {
            ...tileTarget,
            sources: {
                orders: tileTarget,
                payments: {
                    fieldId: 'payments_removed',
                    tableName: 'payments',
                },
                refunds: { fieldId: 'refunds_id', tableName: 'refunds' },
            },
        };

        expect(setTileSourceField(saved, tile, 'orders', null)).toBeNull();
    });

    it("keeps another source's saved hidden field it shows as on", () => {
        const hidden = { fieldId: 'payments_ref', tableName: 'payments' };
        const saved = {
            ...tileTarget,
            sources: { orders: tileTarget, payments: hidden },
        };
        expect(getTileSourceLines(saved, tile)[1]).toEqual(
            expect.objectContaining({ isOn: true, field: hidden }),
        );

        expect(setTileSourceField(saved, tile, 'orders', null)).toEqual({
            ...tileTarget,
            sources: { orders: false, payments: hidden },
        });
    });

    it('writes every source once one is changed', () => {
        expect(
            setTileSourceField(tileTarget, tile, 'payments', paymentsCountry),
        ).toEqual({
            ...tileTarget,
            sources: { orders: tileTarget, payments: paymentsCountry },
        });
    });

    it("keeps the tile's own field when the source that has it is turned off", () => {
        const both = {
            ...tileTarget,
            sources: { orders: tileTarget, payments: paymentsCountry },
        };
        expect(setTileSourceField(both, tile, 'orders', null)).toEqual({
            ...tileTarget,
            sources: { orders: false, payments: paymentsCountry },
        });
    });

    it('turns the tile off once no source is on', () => {
        expect(setTileSourceField(tileTarget, tile, 'orders', null)).toBe(null);
    });
});

describe('getTileSourceOptions', () => {
    it.each([
        ['no sources from an older server', { allFilterableFields }],
        [
            'an empty source list',
            { allFilterableFields, sourcesByTile: { tile: [] } },
        ],
    ])('reads %s as a tile without sources', (_, filters) => {
        expect(getTileSourceOptions(filters, 'tile')).toBeNull();
        expect(
            withSuggestedTileSources(countryRule, countryField, filters),
        ).toBe(countryRule);
    });
});

describe('withSuggestedTileSources', () => {
    it('filters every source of a merged tile through its join key', () => {
        expect(
            withSuggestedTileSources(countryRule, countryField, available)
                .tileTargets,
        ).toEqual({
            tile: {
                ...tileTarget,
                sources: { orders: tileTarget, payments: paymentsCountry },
            },
        });
    });

    it('leaves the rule alone where no source would change', () => {
        const statusRule = {
            ...countryRule,
            target: { fieldId: 'orders_status', tableName: 'orders' },
        };
        expect(
            withSuggestedTileSources(
                statusRule,
                allFilterableFields[1],
                available,
            ),
        ).toBe(statusRule);
    });

    it('keeps a tile the filter is turned off for', () => {
        const off = { ...countryRule, tileTargets: { tile: false as const } };
        expect(withSuggestedTileSources(off, countryField, available)).toBe(
            off,
        );
    });
});

describe('withResuggestedTileSources', () => {
    const withDates = [
        ...allFilterableFields,
        { ...dimension('orders', 'created_month'), type: DimensionType.DATE },
        { ...dimension('payments', 'paid_month'), type: DimensionType.DATE },
    ];
    const datedSources: DashboardTileSource[] = [
        { ...sources[0], fieldIndexes: [0, 1, 3] },
        {
            ...sources[1],
            fieldIndexes: [2, 4],
            joinKeyTargetByFieldId: {
                ...sources[1].joinKeyTargetByFieldId,
                orders_created_month: 'payments_paid_month',
            },
        },
    ];
    const datedAvailable = {
        sourcesByTile: { tile: datedSources },
        allFilterableFields: withDates,
    };
    const onMonth: DashboardFilterRule = {
        ...countryRule,
        target: { fieldId: 'orders_created_month', tableName: 'orders' },
        tileTargets: {
            tile: {
                fieldId: 'orders_created_month',
                tableName: 'orders',
                sources: {
                    orders: {
                        fieldId: 'orders_created_month',
                        tableName: 'orders',
                    },
                    payments: {
                        fieldId: 'payments_paid_month',
                        tableName: 'payments',
                    },
                },
            },
        },
    };

    it('leaves no source on the old field once the tile moves to another', () => {
        const moved: DashboardFilterRule = {
            ...onMonth,
            tileTargets: { tile: tileTarget },
        };
        expect(
            withResuggestedTileSources(onMonth, moved, datedAvailable)
                .tileTargets,
        ).toEqual({
            tile: {
                ...tileTarget,
                sources: { orders: tileTarget, payments: paymentsCountry },
            },
        });
    });

    it('keeps the choices of a tile whose field stays', () => {
        const relabelled = { ...onMonth, label: 'Month' };
        expect(
            withResuggestedTileSources(onMonth, relabelled, datedAvailable),
        ).toBe(relabelled);
    });
});
