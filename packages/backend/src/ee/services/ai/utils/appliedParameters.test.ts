import {
    FilterOperator,
    MetricType,
    SupportedDbtAdapter,
    WeekDay,
    type AdditionalMetric,
    type DateRangeParameterValue,
    type Explore,
} from '@lightdash/common';
import {
    getAppliedParameters,
    getQueryTimezoneIfNeeded,
    type StartOfWeekByExplore,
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
                )?.defaulted,
            ).toEqual({ 'orders.date_range': '2026-09-11' });
        } finally {
            vi.useRealTimers();
        }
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

describe('getAppliedParameters with date ranges', () => {
    it('reports a provided range as the range itself', () => {
        const range: DateRangeParameterValue = {
            operator: FilterOperator.IN_BETWEEN,
            values: ['2026-01-01', '2026-03-31'],
            settings: null,
        };
        const rangeExplore = {
            ...explore,
            tables: {
                orders: {
                    ...explore.tables.orders,
                    parameters: {
                        period: { label: 'Period', type: 'date_range' },
                    },
                    dimensions: {
                        in_range: {
                            name: 'in_range',
                            table: 'orders',
                            parameterReferences: ['orders.period.start'],
                        },
                    },
                },
            },
        } as unknown as Explore;
        expect(
            getAppliedParameters(
                rangeExplore,
                {},
                { dimensions: ['orders_in_range'], metrics: [], filters: {} },
                { 'orders.period': range },
                'UTC',
                {},
            ),
        ).toEqual({
            applied: { 'orders.period': range },
            defaulted: {},
            unset: [],
        });
    });

    it('labels a default range with the explore warehouse week', () => {
        vi.useFakeTimers({ now: new Date('2026-09-17T12:00:00Z') });
        try {
            const rangeExplore = {
                ...explore,
                targetDatabase: SupportedDbtAdapter.BIGQUERY,
                tables: {
                    orders: {
                        ...explore.tables.orders,
                        parameters: {
                            period: {
                                label: 'Period',
                                type: 'date_range',
                                default: 'inTheCurrent week',
                            },
                        },
                        dimensions: {
                            in_range: {
                                name: 'in_range',
                                table: 'orders',
                                parameterReferences: ['orders.period.start'],
                            },
                        },
                    },
                },
            } as unknown as Explore;
            const defaulted = (startOfWeekByExplore: StartOfWeekByExplore) =>
                getAppliedParameters(
                    rangeExplore,
                    {},
                    {
                        dimensions: ['orders_in_range'],
                        metrics: [],
                        filters: {},
                    },
                    null,
                    'UTC',
                    startOfWeekByExplore,
                )?.defaulted;
            const unreadable = {
                ...rangeExplore,
                tables: {
                    orders: {
                        ...rangeExplore.tables.orders,
                        parameters: {
                            period: {
                                label: 'Period',
                                type: 'date_range',
                                default: 'inThePast 101 years',
                            },
                        },
                    },
                },
            } as Explore;
            expect(
                getAppliedParameters(
                    unreadable,
                    {},
                    {
                        dimensions: ['orders_in_range'],
                        metrics: [],
                        filters: {},
                    },
                    null,
                    'UTC',
                    {},
                ),
            ).toEqual({ applied: {}, defaulted: {}, unset: ['orders.period'] });
            expect(defaulted({})).toEqual({
                'orders.period': '2026-09-13 to 2026-09-19',
            });
            expect(
                defaulted({ [rangeExplore.name]: WeekDay.WEDNESDAY }),
            ).toEqual({
                'orders.period': '2026-09-16 to 2026-09-22',
            });
            // Another connection's week start doesn't apply to this explore
            expect(defaulted({ other: WeekDay.WEDNESDAY })).toEqual({
                'orders.period': '2026-09-13 to 2026-09-19',
            });
        } finally {
            vi.useRealTimers();
        }
    });
});
