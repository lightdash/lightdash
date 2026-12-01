import {
    FilterOperator,
    MetricType,
    type AdditionalMetric,
    type Explore,
} from '@lightdash/common';
import {
    getAppliedParameters,
    getQueryTimezoneIfNeeded,
    withQueriedExploreDataDefaults,
} from './appliedParameters';

const explore = {
    name: 'orders',
    label: 'Orders',
    baseTable: 'orders',
    joinedTables: [],
    tables: {
        orders: {
            name: 'orders',
            label: 'Orders',
            parameters: {
                date_range: { label: 'Date range', default: 'last 7 days' },
            },
            dimensions: {
                status: { name: 'status', table: 'orders' },
                in_range: {
                    name: 'in_range',
                    table: 'orders',
                    parameterReferences: ['orders.date_range'],
                },
            },
            metrics: { total: { name: 'total', table: 'orders' } },
            lineageGraph: {},
        },
    },
} as unknown as Explore;

describe('getAppliedParameters', () => {
    it('returns null when the query uses no parameter-referencing field', () => {
        expect(
            getAppliedParameters(
                explore,
                {},
                {
                    dimensions: ['orders_status'],
                    metrics: ['orders_total'],
                    filters: {},
                },
                null,
                'UTC',
            ),
        ).toBeNull();
    });

    it('reports parameters referenced by a filtered field', () => {
        expect(
            getAppliedParameters(
                explore,
                {},
                {
                    dimensions: ['orders_status'],
                    metrics: [],
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                {
                                    id: 'f1',
                                    target: { fieldId: 'orders_in_range' },
                                    operator: FilterOperator.EQUALS,
                                    values: [true],
                                },
                            ],
                        },
                    },
                },
                null,
                'UTC',
            ),
        ).toEqual({
            applied: {},
            defaulted: { 'orders.date_range': 'last 7 days' },
            unset: [],
        });
    });

    it('reports custom metric base dimensions only for selected custom metrics', () => {
        const customMetric: AdditionalMetric = {
            name: 'in_range_count',
            label: 'In range count',
            table: 'orders',
            type: MetricType.COUNT,
            sql: '',
            baseDimensionName: 'in_range',
        };
        const query = {
            dimensions: ['orders_status'],
            filters: {},
            additionalMetrics: [customMetric],
        };
        expect(
            getAppliedParameters(
                explore,
                {},
                { ...query, metrics: [] },
                null,
                'UTC',
            ),
        ).toBeNull();
        expect(
            getAppliedParameters(
                explore,
                {},
                { ...query, metrics: ['orders_in_range_count'] },
                null,
                'UTC',
            )?.defaulted,
        ).toEqual({ 'orders.date_range': 'last 7 days' });
    });

    it('reports relative date defaults as the date resolved in the query timezone', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-09-17T21:00:00Z'));
        try {
            const dateExplore = {
                ...explore,
                tables: {
                    orders: {
                        ...explore.tables.orders,
                        parameters: {
                            date_range: {
                                label: 'Date range',
                                type: 'date',
                                default: '7 days ago',
                            },
                        },
                    },
                },
            } as unknown as Explore;
            expect(
                getAppliedParameters(
                    dateExplore,
                    {},
                    {
                        dimensions: ['orders_in_range'],
                        metrics: [],
                        filters: {},
                    },
                    null,
                    'Pacific/Auckland',
                )?.defaulted,
            ).toEqual({ 'orders.date_range': '2026-09-11' });
        } finally {
            vi.useRealTimers();
        }
    });

    it('reports a model-level data default as resolved, or unset when the lookup had none', () => {
        const withDataDefault = (resolved: string | null) =>
            ({
                ...explore,
                tables: {
                    orders: {
                        ...explore.tables.orders,
                        parameters: {
                            date_range: {
                                label: 'Date range',
                                default_from_dimension: {
                                    model: 'orders',
                                    dimension: 'created',
                                    aggregate: 'max',
                                },
                                ...(resolved === null
                                    ? {}
                                    : { default: resolved }),
                            },
                        },
                    },
                },
            }) as unknown as Explore;
        const query = {
            dimensions: ['orders_in_range'],
            metrics: [],
            filters: {},
        };
        expect(
            getAppliedParameters(
                withDataDefault('2026-09-01'),
                {},
                query,
                null,
                'UTC',
            ),
        ).toEqual({
            applied: {},
            defaulted: { 'orders.date_range': '2026-09-01' },
            unset: [],
        });
        expect(
            getAppliedParameters(withDataDefault(null), {}, query, null, 'UTC'),
        ).toEqual({
            applied: {},
            defaulted: {},
            unset: ['orders.date_range'],
        });
    });

    it('resolves data defaults only for queried explores that have them', async () => {
        const withDataDefault = {
            ...explore,
            name: 'with_data_default',
            tables: {
                orders: {
                    ...explore.tables.orders,
                    parameters: {
                        as_of: {
                            label: 'As of',
                            default_from_dimension: {
                                model: 'orders',
                                dimension: 'created',
                                aggregate: 'max',
                            },
                        },
                    },
                },
            },
        } as unknown as Explore;
        const resolved = { ...withDataDefault, label: 'resolved' } as Explore;
        const getExplore = vi.fn().mockResolvedValue(resolved);

        await expect(
            withQueriedExploreDataDefaults(
                [explore, withDataDefault],
                ['orders', 'with_data_default'],
                getExplore,
            ),
        ).resolves.toEqual([explore, resolved]);
        expect(getExplore).toHaveBeenCalledTimes(1);
        expect(getExplore).toHaveBeenCalledWith({ table: 'with_data_default' });

        getExplore.mockClear();
        await withQueriedExploreDataDefaults([withDataDefault], [], getExplore);
        expect(getExplore).not.toHaveBeenCalled();
    });
});

describe('getQueryTimezoneIfNeeded', () => {
    it('skips the lookup when no default depends on the date', async () => {
        const lookup = vi.fn().mockResolvedValue('Pacific/Auckland');
        await expect(
            getQueryTimezoneIfNeeded(
                { region: { label: 'Region', default: 'EMEA' } },
                [explore],
                lookup,
            ),
        ).resolves.toBe('UTC');
        expect(lookup).not.toHaveBeenCalled();
    });

    it('looks the timezone up for a project-level today default', async () => {
        await expect(
            getQueryTimezoneIfNeeded(
                { as_of: { label: 'As of', type: 'date', default: 'today' } },
                [],
                async () => 'Pacific/Auckland',
            ),
        ).resolves.toBe('Pacific/Auckland');
    });

    it('looks the timezone up for a relative default on the explore', async () => {
        const dateExplore = {
            ...explore,
            tables: {
                orders: {
                    ...explore.tables.orders,
                    parameters: {
                        date_range: {
                            label: 'Date range',
                            type: 'date',
                            default: '7 days ago',
                        },
                    },
                },
            },
        } as unknown as Explore;
        await expect(
            getQueryTimezoneIfNeeded(
                {},
                [dateExplore],
                async () => 'Pacific/Auckland',
            ),
        ).resolves.toBe('Pacific/Auckland');
    });
});
