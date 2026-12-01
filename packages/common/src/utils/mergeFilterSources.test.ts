import { type DashboardMergeFilterSource } from '../types/dashboard';
import {
    DimensionType,
    FieldType,
    type FilterableDimension,
} from '../types/field';
import { FilterOperator, type DashboardFilterRule } from '../types/filter';
import {
    getMergeSourceLines,
    setMergeSourceField,
    withSuggestedMergeSources,
} from './mergeFilterSources';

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
const sources: DashboardMergeFilterSource[] = [
    {
        sourceId: 'orders',
        label: 'Orders',
        fieldIndexes: [0, 1],
        hiddenKeyFields: [],
        joinKeyTargetByFieldId: { payments_country_code: 'orders_country' },
    },
    {
        sourceId: 'payments',
        label: 'Payments',
        fieldIndexes: [2],
        hiddenKeyFields: [],
        joinKeyTargetByFieldId: { orders_country: 'payments_country_code' },
    },
];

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

describe('getMergeSourceLines', () => {
    it('shows a tile with no choices as it runs, the join key one tick away', () => {
        expect(
            getMergeSourceLines(tileTarget, sources, allFilterableFields),
        ).toEqual([
            {
                sourceId: 'orders',
                label: 'Orders',
                isOn: true,
                field: tileTarget,
            },
            {
                sourceId: 'payments',
                label: 'Payments',
                isOn: false,
                field: paymentsCountry,
            },
        ]);
    });

    it('shows a saved choice, a source left out included', () => {
        expect(
            getMergeSourceLines(
                {
                    ...tileTarget,
                    sources: { orders: false, payments: paymentsCountry },
                },
                sources,
                allFilterableFields,
            ).map(({ isOn, field }) => ({ isOn, field })),
        ).toEqual([
            { isOn: false, field: tileTarget },
            { isOn: true, field: paymentsCountry },
        ]);
    });
});

describe('setMergeSourceField', () => {
    it('writes every source once one is changed', () => {
        expect(
            setMergeSourceField(
                tileTarget,
                sources,
                allFilterableFields,
                'payments',
                paymentsCountry,
            ),
        ).toEqual({
            ...tileTarget,
            sources: { orders: tileTarget, payments: paymentsCountry },
        });
    });

    it('leaves a source out when it is unticked', () => {
        expect(
            setMergeSourceField(
                tileTarget,
                sources,
                allFilterableFields,
                'orders',
                null,
            ).sources,
        ).toEqual({ orders: false, payments: false });
    });
});

describe('withSuggestedMergeSources', () => {
    it('filters every source of a merged tile through its join key', () => {
        expect(
            withSuggestedMergeSources(
                countryRule,
                { tile: sources },
                allFilterableFields,
            ).tileTargets,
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
            withSuggestedMergeSources(
                statusRule,
                { tile: sources },
                allFilterableFields,
            ),
        ).toBe(statusRule);
    });

    it('keeps a tile the filter is turned off for', () => {
        const off = { ...countryRule, tileTargets: { tile: false as const } };
        expect(
            withSuggestedMergeSources(
                off,
                { tile: sources },
                allFilterableFields,
            ),
        ).toBe(off);
    });
});
