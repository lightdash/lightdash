import {
    FilterOperator,
    MetricType,
    type AdditionalMetric,
    type Explore,
} from '@lightdash/common';
import {
    getAppliedParameters,
    getQueryTimezoneIfNeeded,
    resolveQueryDataDefaults,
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
                {},
                true,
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
                {},
                true,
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
                {},
                true,
            ),
        ).toBeNull();
        expect(
            getAppliedParameters(
                explore,
                {},
                { ...query, metrics: ['orders_in_range_count'] },
                null,
                'UTC',
                {},
                true,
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
                    {},
                    true,
                )?.defaulted,
            ).toEqual({ 'orders.date_range': '2026-09-11' });
        } finally {
            vi.useRealTimers();
        }
    });

    it('reports a data default as looked up, never its static default, or unset when the lookup had none', () => {
        const withDataDefault = {
            ...explore,
            tables: {
                orders: {
                    ...explore.tables.orders,
                    parameters: {
                        date_range: {
                            label: 'Date range',
                            default: '2020-01-01',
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
        const query = {
            dimensions: ['orders_in_range'],
            metrics: [],
            filters: {},
        };
        expect(
            getAppliedParameters(
                withDataDefault,
                {},
                query,
                null,
                'UTC',
                {
                    'orders.date_range': '2026-09-01',
                },
                true,
            ),
        ).toEqual({
            applied: {},
            defaulted: { 'orders.date_range': '2026-09-01' },
            unset: [],
        });
        expect(
            getAppliedParameters(
                withDataDefault,
                {},
                query,
                null,
                'UTC',
                {},
                true,
            ),
        ).toEqual({
            applied: {},
            defaulted: {},
            unset: ['orders.date_range'],
        });
    });

    it('describes a data default instead of its value without data access', () => {
        const withDataDefault = {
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
                        },
                    },
                },
            },
        } as unknown as Explore;
        expect(
            getAppliedParameters(
                withDataDefault,
                {},
                { dimensions: ['orders_in_range'], metrics: [], filters: {} },
                null,
                'UTC',
                { 'orders.date_range': '2026-09-01' },
                false,
            ),
        ).toEqual({
            applied: {},
            defaulted: { 'orders.date_range': 'max of orders.created' },
            unset: [],
        });
    });

    it('looks up only the unset data defaults the query itself references', async () => {
        const asOf = {
            label: 'As of',
            type: 'string' as const,
            default_from_dimension: {
                model: 'orders',
                dimension: 'created',
                aggregate: 'max' as const,
            },
        };
        const withDataDefault = {
            ...explore,
            tables: {
                orders: {
                    ...explore.tables.orders,
                    parameters: { date_range: asOf, unused: asOf },
                    dimensions: {
                        ...explore.tables.orders.dimensions,
                        // In the explore, not the query
                        other: {
                            name: 'other',
                            table: 'orders',
                            parameterReferences: ['orders.unused'],
                        },
                    },
                },
            },
        } as unknown as Explore;
        const query = {
            dimensions: ['orders_in_range'],
            metrics: [],
            filters: {},
        };
        const resolve = vi
            .fn()
            .mockResolvedValue({ 'orders.date_range': '2026-09-01' });

        await expect(
            resolveQueryDataDefaults(
                withDataDefault,
                {},
                query,
                { region: 'EU' },
                resolve,
            ),
        ).resolves.toEqual({ 'orders.date_range': '2026-09-01' });
        expect(resolve).toHaveBeenCalledWith(
            { 'orders.date_range': asOf },
            { region: 'EU' },
        );

        resolve.mockClear();
        await expect(
            resolveQueryDataDefaults(
                withDataDefault,
                {},
                query,
                { 'orders.date_range': '2020-01-01' },
                resolve,
            ),
        ).resolves.toEqual({});
        expect(resolve).not.toHaveBeenCalled();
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
