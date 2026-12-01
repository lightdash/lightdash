import {
    DimensionType,
    ExploreType,
    FieldType,
    getDashboardFilterableFieldKey,
    SupportedDbtAdapter,
    TimeFrames,
    type CompiledDimension,
    type Explore,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { getMergeSourcesByTile } from './joinKeySuggestions';

const dimension = (
    table: string,
    name: string,
    extra: Partial<CompiledDimension> = {},
): CompiledDimension => ({
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name,
    label: name,
    table,
    tableLabel: table,
    sql: '',
    compiledSql: '',
    hidden: false,
    tablesReferences: [table],
    ...extra,
});

const date = (
    table: string,
    name: string,
    timeInterval: TimeFrames,
    extra: Partial<CompiledDimension> = {},
) =>
    dimension(table, name, {
        type: DimensionType.DATE,
        timeInterval,
        timeIntervalBaseDimensionName: name.replace(/_[a-z]+$/, ''),
        ...extra,
    });

const explore = (name: string, dimensions: CompiledDimension[]): Explore => ({
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    name,
    label: name,
    tags: [],
    baseTable: name,
    type: ExploreType.DEFAULT,
    joinedTables: [],
    tables: {
        [name]: {
            name,
            label: name,
            database: 'db',
            schema: 'schema',
            sqlTable: name,
            lineageGraph: {},
            dimensions: Object.fromEntries(dimensions.map((d) => [d.name, d])),
            metrics: {},
        },
    },
});

const orders = explore('orders', [
    dimension('orders', 'country'),
    date('orders', 'created_month', TimeFrames.MONTH),
    date('orders', 'created_day', TimeFrames.DAY),
    date('orders', 'created', TimeFrames.RAW, {
        timeIntervalBaseDimensionName: undefined,
    }),
]);
const payments = explore('payments', [
    dimension('payments', 'country_code', { hidden: true }),
    date('payments', 'paid_month', TimeFrames.MONTH),
    date('payments', 'paid_day', TimeFrames.DAY),
    date('payments', 'paid', TimeFrames.RAW, {
        timeIntervalBaseDimensionName: undefined,
    }),
]);

describe('getMergeSourcesByTile', () => {
    const visible = Object.values(orders.tables.orders.dimensions)
        .concat(Object.values(payments.tables.payments.dimensions))
        .filter((d) => !d.hidden);
    const filterIndexMap = Object.fromEntries(
        visible.map((d, index) => [getDashboardFilterableFieldKey(d), index]),
    );
    const { merged: sources } = getMergeSourcesByTile({
        tiles: [
            { tileUuid: 'plain', mergeSources: null, exploresByName: {} },
            {
                tileUuid: 'merged',
                exploresByName: { orders, payments },
                mergeSources: {
                    sources: [
                        { id: 'orders', exploreName: 'orders' },
                        { id: 'payments', exploreName: 'payments' },
                    ],
                    joinKey: [
                        {
                            name: 'country',
                            fieldIdBySourceId: {
                                orders: 'orders_country',
                                payments: 'payments_country_code',
                            },
                        },
                        {
                            name: 'month',
                            fieldIdBySourceId: {
                                orders: 'orders_created_month',
                                payments: 'payments_paid_month',
                            },
                        },
                    ],
                },
            },
        ],
        filterIndexMap,
    });

    it('lists merged-chart tiles only', () => {
        expect(
            Object.keys(
                getMergeSourcesByTile({
                    tiles: [
                        {
                            tileUuid: 'plain',
                            mergeSources: null,
                            exploresByName: {},
                        },
                    ],
                    filterIndexMap,
                }),
            ),
        ).toEqual([]);
    });

    it('maps a join key and the other grains of a date key across sources', () => {
        expect(sources[1].joinKeyTargetByFieldId).toEqual({
            orders_country: 'payments_country_code',
            orders_created_month: 'payments_paid_month',
            orders_created_day: 'payments_paid_day',
            orders_created: 'payments_paid',
        });
    });

    it('lists each source its visible fields, and a hidden key field apart', () => {
        expect(sources.map(({ sourceId }) => sourceId)).toEqual([
            'orders',
            'payments',
        ]);
        expect(
            sources[1].fieldIndexes.map((index) => visible[index].name),
        ).toEqual(['paid_month', 'paid_day', 'paid']);
        expect(sources[1].hiddenKeyFields.map(({ name }) => name)).toEqual([
            'country_code',
        ]);
        expect(sources[0].hiddenKeyFields).toEqual([]);
    });
});
