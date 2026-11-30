import {
    DimensionType,
    ExploreType,
    FieldType,
    FilterOperator,
    getFilterRulesFromGroup,
    isMergeMetricSource,
    MergeJoinType,
    MetricType,
    SupportedDbtAdapter,
    TimeFrames,
    UnitOfTime,
    type DashboardFilterRule,
    type DashboardFilters,
    type Explore,
    type MergeQuery,
    type MergeQuerySource,
    type MetricQuery,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { resolveDashboardDateFilters } from './dashboardDateFilters';
import {
    applyDashboardFiltersToMergeQuery,
    applyFilterOverridesToMergeQuery,
    getMergeOutputFieldIds,
} from './mergeDashboardFilters';

const buildExplore = (
    name: string,
    tables: Record<string, { dimensions: string[]; metrics: string[] }>,
): Explore => ({
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    name,
    label: name,
    tags: [],
    baseTable: name,
    type: ExploreType.DEFAULT,
    joinedTables: Object.keys(tables)
        .filter((table) => table !== name)
        .map((table) => ({
            table,
            sqlOn: '',
            compiledSqlOn: '',
            type: undefined,
        })),
    tables: Object.fromEntries(
        Object.entries(tables).map(([table, { dimensions, metrics }]) => [
            table,
            {
                name: table,
                label: table,
                database: 'db',
                schema: 'schema',
                sqlTable: table,
                lineageGraph: {},
                dimensions: Object.fromEntries(
                    dimensions.map((dimension) => [
                        dimension,
                        {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            name: dimension,
                            label: dimension,
                            table,
                            tableLabel: table,
                            sql: '',
                            compiledSql: '',
                            hidden: false,
                            tablesReferences: [table],
                        },
                    ]),
                ),
                metrics: Object.fromEntries(
                    metrics.map((metric) => [
                        metric,
                        {
                            fieldType: FieldType.METRIC,
                            type: MetricType.SUM,
                            name: metric,
                            label: metric,
                            table,
                            tableLabel: table,
                            sql: '',
                            compiledSql: '',
                            hidden: false,
                            tablesReferences: [table],
                        },
                    ]),
                ),
            },
        ]),
    ),
});

const ordersExplore = buildExplore('orders', {
    orders: {
        dimensions: ['order_date_month', 'status'],
        metrics: ['total_order_amount'],
    },
});

const paymentsExplore = buildExplore('payments', {
    payments: {
        dimensions: ['payment_method'],
        metrics: ['unique_payment_count'],
    },
    orders: { dimensions: ['order_date_month', 'status'], metrics: [] },
});

const ordersByMonth: MetricQuery = {
    exploreName: 'orders',
    dimensions: ['orders_order_date_month'],
    metrics: ['orders_total_order_amount'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
};

const paymentsByMonth: MetricQuery = {
    exploreName: 'payments',
    dimensions: ['orders_order_date_month'],
    metrics: ['payments_unique_payment_count'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
};

const mergeQuery: MergeQuery = {
    sources: [
        { id: 'orders', metricQuery: ordersByMonth },
        { id: 'payments', metricQuery: paymentsByMonth },
    ],
    joinKey: [
        {
            name: 'order_month',
            fieldIdBySourceId: {
                orders: 'orders_order_date_month',
                payments: 'orders_order_date_month',
            },
        },
    ],
    joinType: MergeJoinType.FULL,
    tableCalculations: [],
    limit: 500,
};

const exploreBySourceId = { orders: ordersExplore, payments: paymentsExplore };

const hideDimension = (
    explore: Explore,
    tableName: string,
    dimensionName: string,
): Explore => ({
    ...explore,
    tables: {
        ...explore.tables,
        [tableName]: {
            ...explore.tables[tableName],
            dimensions: {
                ...explore.tables[tableName].dimensions,
                [dimensionName]: {
                    ...explore.tables[tableName].dimensions[dimensionName],
                    hidden: true,
                },
            },
        },
    },
});

const TILE = 'tile-1';

const rule = (
    id: string,
    fieldId: string,
    tableName: string,
    extra: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id,
    target: { fieldId, tableName },
    operator: FilterOperator.EQUALS,
    values: ['completed'],
    label: undefined,
    ...extra,
});

const filters = (partial: Partial<DashboardFilters>): DashboardFilters => ({
    dimensions: [],
    metrics: [],
    tableCalculations: [],
    ...partial,
});

const sourceById = (query: MergeQuery, id: string): MergeQuerySource => {
    const source = query.sources.find((s) => s.id === id);
    if (source === undefined) throw new Error(`No source ${id}`);
    return source;
};

const dimensionFilterFieldIds = (query: MergeQuery, id: string): string[] => {
    const source = sourceById(query, id);
    if (!isMergeMetricSource(source)) throw new Error('Not a metric source');
    return getFilterRulesFromGroup(source.metricQuery.filters.dimensions).map(
        (r) => r.target.fieldId,
    );
};

const metricFilterFieldIds = (query: MergeQuery, id: string): string[] => {
    const source = sourceById(query, id);
    if (!isMergeMetricSource(source)) throw new Error('Not a metric source');
    return getFilterRulesFromGroup(source.metricQuery.filters.metrics).map(
        (r) => r.target.fieldId,
    );
};

describe('applyDashboardFiltersToMergeQuery', () => {
    it('pushes a field both sources have into both, before the join', () => {
        const status = rule('status', 'orders_status', 'orders');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [status] }),
            exploreBySourceId,
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'payments')).toEqual([
            'orders_status',
        ]);
        expect(result.appliedDashboardFilters.dimensions).toEqual([status]);
        expect(result.appliedDashboardFiltersBySourceId).toEqual({
            orders: filters({ dimensions: [status] }),
            payments: filters({ dimensions: [status] }),
        });
        expect(result.refusedDashboardFilters).toEqual([]);
        // The merge itself is untouched apart from the sources.
        expect(result.mergeQuery.joinKey).toBe(mergeQuery.joinKey);
    });

    it('applies a join-key filter to every side so the join stays aligned', () => {
        const month = rule('month', 'orders_order_date_month', 'orders');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [month] }),
            exploreBySourceId,
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_order_date_month',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'payments')).toEqual([
            'orders_order_date_month',
        ]);
    });

    it('applies a field only one source has to that source alone', () => {
        const method = rule('method', 'payments_payment_method', 'payments');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [method] }),
            exploreBySourceId,
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual(
            [],
        );
        expect(dimensionFilterFieldIds(result.mergeQuery, 'payments')).toEqual([
            'payments_payment_method',
        ]);
        expect(result.appliedDashboardFilters.dimensions).toEqual([method]);
        expect(
            result.appliedDashboardFiltersBySourceId.orders.dimensions,
        ).toEqual([]);
        expect(
            result.appliedDashboardFiltersBySourceId.payments.dimensions,
        ).toEqual([method]);
    });

    it('applies a hidden joined dimension to every source that contains it', () => {
        const status = rule('status', 'orders_status', 'stale-orders-name');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [status] }),
            exploreBySourceId: {
                orders: hideDimension(ordersExplore, 'orders', 'status'),
                payments: hideDimension(paymentsExplore, 'orders', 'status'),
            },
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'payments')).toEqual([
            'orders_status',
        ]);
        expect(result.appliedDashboardFilters.dimensions).toEqual([status]);
    });

    it('applies a filter on a field no source selects, as any tile does', () => {
        const status = rule('status', 'orders_status', 'orders');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [status] }),
            exploreBySourceId,
        });
        const orders = sourceById(result.mergeQuery, 'orders');
        if (!isMergeMetricSource(orders))
            throw new Error('Not a metric source');
        expect(orders.metricQuery.dimensions).toEqual([
            'orders_order_date_month',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
    });

    it('drops a field neither source has without refusing', () => {
        const segment = rule('segment', 'customers_segment', 'customers');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [segment] }),
            exploreBySourceId,
        });

        expect(result.mergeQuery.sources).toEqual(mergeQuery.sources);
        expect(result.appliedDashboardFilters).toEqual(filters({}));
        expect(result.refusedDashboardFilters).toEqual([]);
    });

    it('refuses a filter that names a merged output column instead of ignoring it', () => {
        const merged = rule(
            'merged',
            'orders_orders_total_order_amount',
            'orders',
        );
        const key = rule('key', 'merge_order_month', 'merge');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [merged, key] }),
            exploreBySourceId,
        });

        expect(result.refusedDashboardFilters).toEqual([merged, key]);
        expect(result.appliedDashboardFilters).toEqual(filters({}));
    });

    it('pushes a metric filter into the source as a HAVING filter', () => {
        const amount = rule('amount', 'orders_total_order_amount', 'orders', {
            operator: FilterOperator.GREATER_THAN,
            values: [10],
        });
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ metrics: [amount] }),
            exploreBySourceId,
        });

        expect(metricFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_total_order_amount',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual(
            [],
        );
        expect(metricFilterFieldIds(result.mergeQuery, 'payments')).toEqual([]);
        expect(result.appliedDashboardFilters.metrics).toEqual([amount]);
    });

    it('honours tile targets: an opted-out tile gets nothing, an override retargets', () => {
        const optedOut = rule('out', 'orders_status', 'orders', {
            tileTargets: { [TILE]: false },
        });
        const retargeted = rule('retarget', 'orders_status', 'orders', {
            tileTargets: {
                [TILE]: {
                    fieldId: 'payments_payment_method',
                    tableName: 'payments',
                },
            },
        });
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [optedOut, retargeted] }),
            exploreBySourceId,
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual(
            [],
        );
        expect(dimensionFilterFieldIds(result.mergeQuery, 'payments')).toEqual([
            'payments_payment_method',
        ]);
        expect(
            result.appliedDashboardFilters.dimensions.map((r) => r.id),
        ).toEqual(['retarget']);
    });

    it('ignores tile targets when the filters were not authored for a tile', () => {
        const optedOut = rule('out', 'orders_status', 'orders', {
            tileTargets: { [TILE]: false },
        });
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: null,
            mergeQuery,
            dashboardFilters: filters({ dimensions: [optedOut] }),
            exploreBySourceId,
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
    });

    it('leaves a result source untouched', () => {
        const withResult: MergeQuery = {
            ...mergeQuery,
            sources: [
                { id: 'orders', metricQuery: ordersByMonth },
                { id: 'payments', queryUuid: 'query-uuid' },
            ],
        };
        const status = rule('status', 'orders_status', 'orders');
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery: withResult,
            dashboardFilters: filters({ dimensions: [status] }),
            exploreBySourceId: { orders: ordersExplore },
        });

        expect(sourceById(result.mergeQuery, 'payments')).toEqual({
            id: 'payments',
            queryUuid: 'query-uuid',
        });
        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
        expect(Object.keys(result.appliedDashboardFiltersBySourceId)).toEqual([
            'orders',
        ]);
    });
});

describe('join-key filters across differently named fields', () => {
    const withDates = (explore: Explore, table: string): Explore => {
        const dimensions = Object.fromEntries(
            Object.entries(explore.tables[table].dimensions).map(
                ([name, dimension]) => {
                    if (name === 'order_date') {
                        return [
                            name,
                            { ...dimension, type: DimensionType.DATE },
                        ];
                    }
                    const interval = {
                        order_date_month: TimeFrames.MONTH,
                        order_date_year: TimeFrames.YEAR,
                    }[name];
                    return [
                        name,
                        interval === undefined
                            ? dimension
                            : {
                                  ...dimension,
                                  type: DimensionType.DATE,
                                  timeInterval: interval,
                                  timeIntervalBaseDimensionName: 'order_date',
                              },
                    ];
                },
            ),
        );
        return {
            ...explore,
            tables: {
                ...explore.tables,
                [table]: { ...explore.tables[table], dimensions },
            },
        };
    };
    const dateDimensions = [
        'order_date',
        'order_date_month',
        'order_date_year',
    ];
    const ordersSide = withDates(
        buildExplore('orders', {
            orders: {
                dimensions: [...dateDimensions, 'status', 'region'],
                metrics: ['total_order_amount'],
            },
        }),
        'orders',
    );
    const ledgerSide = withDates(
        buildExplore('ledger', {
            ledger: {
                dimensions: [...dateDimensions, 'order_status'],
                metrics: ['unique_payments'],
            },
        }),
        'ledger',
    );
    const merged: MergeQuery = {
        sources: [
            {
                id: 'orders',
                metricQuery: {
                    ...ordersByMonth,
                    dimensions: ['orders_order_date_month', 'orders_status'],
                },
            },
            {
                id: 'ledger',
                metricQuery: {
                    ...paymentsByMonth,
                    exploreName: 'ledger',
                    dimensions: [
                        'ledger_order_date_month',
                        'ledger_order_status',
                    ],
                    metrics: ['ledger_unique_payments'],
                },
            },
        ],
        joinKey: [
            {
                name: 'month',
                fieldIdBySourceId: {
                    orders: 'orders_order_date_month',
                    ledger: 'ledger_order_date_month',
                },
            },
            {
                name: 'status',
                fieldIdBySourceId: {
                    orders: 'orders_status',
                    ledger: 'ledger_order_status',
                },
            },
        ],
        joinType: MergeJoinType.FULL,
        tableCalculations: [],
        limit: 500,
    };
    const explores = { orders: ordersSide, ledger: ledgerSide };
    const apply = (dimensions: DashboardFilterRule[]) =>
        applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery: merged,
            dashboardFilters: filters({ dimensions }),
            exploreBySourceId: explores,
        });

    it('applies a filter on one source key field to the other source key field', () => {
        const status = rule('status', 'orders_status', 'orders');
        const result = apply([status]);

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual([
            'ledger_order_status',
        ]);
        expect(result.joinKeyFilterIdsBySourceId).toEqual({
            ledger: ['status'],
        });
        expect(
            result.appliedDashboardFiltersBySourceId.ledger.dimensions,
        ).toEqual([
            {
                ...status,
                target: {
                    fieldId: 'ledger_order_status',
                    tableName: 'ledger',
                },
            },
        ]);
        // The tile echo still names the field the filter was set on, once.
        expect(result.appliedDashboardFilters.dimensions).toEqual([status]);
    });

    it('works from either side of the join', () => {
        const result = apply([rule('status', 'ledger_order_status', 'ledger')]);

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
        ]);
        expect(result.joinKeyFilterIdsBySourceId).toEqual({
            orders: ['status'],
        });
    });

    it('maps a date through its base dimension, not only the key interval', () => {
        const day = rule('day', 'orders_order_date', 'orders', {
            operator: FilterOperator.IN_BETWEEN,
            values: ['2024-01-01', '2024-12-31'],
        });
        const year = rule('year', 'orders_order_date_year', 'orders', {
            values: ['2024-01-01'],
        });
        const result = apply([day, year]);

        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual([
            'ledger_order_date',
            'ledger_order_date_year',
        ]);
    });

    it('does not map a custom date granularity onto the other base date', () => {
        const fiscal = withDates(
            buildExplore('orders', {
                orders: {
                    dimensions: [
                        ...dateDimensions,
                        'order_date_fiscal_q',
                        'status',
                    ],
                    metrics: [],
                },
            }),
            'orders',
        );
        const { dimensions } = fiscal.tables.orders;
        dimensions.order_date_fiscal_q = {
            ...dimensions.order_date_fiscal_q,
            timeIntervalBaseDimensionName: 'order_date',
        };
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery: merged,
            dashboardFilters: filters({
                dimensions: [
                    rule('fq', 'orders_order_date_fiscal_q', 'orders', {
                        values: ['FY24-Q1'],
                    }),
                ],
            }),
            exploreBySourceId: { orders: fiscal, ledger: ledgerSide },
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual(
            [],
        );
    });

    it('prefers the key a field is on over another key on the same date', () => {
        const paid = buildExplore('ledger', {
            ledger: {
                dimensions: [...dateDimensions, 'paid_date', 'paid_date_year'],
                metrics: [],
            },
        });
        const ledger = withDates(paid, 'ledger');
        const { dimensions } = ledger.tables.ledger;
        dimensions.paid_date_year = {
            ...dimensions.paid_date_year,
            type: DimensionType.DATE,
            timeInterval: TimeFrames.YEAR,
            timeIntervalBaseDimensionName: 'paid_date',
        };
        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery: {
                ...merged,
                joinKey: [
                    merged.joinKey[0],
                    {
                        name: 'year',
                        fieldIdBySourceId: {
                            orders: 'orders_order_date_year',
                            ledger: 'ledger_paid_date_year',
                        },
                    },
                ],
            },
            dashboardFilters: filters({
                dimensions: [
                    rule('year', 'orders_order_date_year', 'orders', {
                        values: ['2024-01-01'],
                    }),
                ],
            }),
            exploreBySourceId: { orders: ordersSide, ledger },
        });

        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual([
            'ledger_paid_date_year',
        ]);
    });

    it('leaves a field that is not a join key on its own source', () => {
        const result = apply([rule('region', 'orders_region', 'orders')]);

        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual(
            [],
        );
        expect(result.joinKeyFilterIdsBySourceId).toEqual({});
    });

    it('keeps both filters of a duplicated pair on each source', () => {
        const fromOrders = rule('a', 'orders_status', 'orders');
        const fromLedger = rule('b', 'ledger_order_status', 'ledger', {
            values: ['returned'],
        });
        const result = apply([fromOrders, fromLedger]);

        expect(dimensionFilterFieldIds(result.mergeQuery, 'orders')).toEqual([
            'orders_status',
            'orders_status',
        ]);
        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual([
            'ledger_order_status',
            'ledger_order_status',
        ]);
    });

    it('does not propagate a filter the tile opted out of', () => {
        const result = apply([
            rule('status', 'orders_status', 'orders', {
                tileTargets: { [TILE]: false },
            }),
        ]);

        expect(dimensionFilterFieldIds(result.mergeQuery, 'ledger')).toEqual(
            [],
        );
    });

    it('retargets chart filter overrides on a key field for the other source', () => {
        const result = applyFilterOverridesToMergeQuery({
            mergeQuery: merged,
            filterOverrides: {
                dimensions: {
                    id: 'root',
                    and: [
                        {
                            id: 'status',
                            target: { fieldId: 'orders_status' },
                            operator: FilterOperator.EQUALS,
                            values: ['completed'],
                        },
                    ],
                },
            },
            exploreBySourceId: explores,
        });

        expect(dimensionFilterFieldIds(result, 'ledger')).toEqual([
            'ledger_order_status',
        ]);
    });
});

describe('getMergeOutputFieldIds', () => {
    it('names join keys, source values and merge calculations as compilation does', () => {
        const ids = getMergeOutputFieldIds({
            ...mergeQuery,
            tableCalculations: [{ name: 'ratio', displayName: '', sql: '1' }],
        });
        expect([...ids]).toEqual([
            'merge_order_month',
            'orders_orders_total_order_amount',
            'payments_payments_unique_payment_count',
            'merge_ratio',
        ]);
    });
});

describe('applyFilterOverridesToMergeQuery', () => {
    const statusRule = {
        id: 'status',
        target: { fieldId: 'orders_status' },
        operator: FilterOperator.EQUALS,
        values: ['completed'],
    };
    const methodRule = {
        id: 'method',
        target: { fieldId: 'payments_payment_method' },
        operator: FilterOperator.EQUALS,
        values: ['card'],
    };
    const unknownRule = {
        id: 'unknown',
        target: { fieldId: 'customers_segment' },
        operator: FilterOperator.EQUALS,
        values: ['enterprise'],
    };

    it('ANDs the overrides onto every source that has the field, whole on the primary', () => {
        const result = applyFilterOverridesToMergeQuery({
            mergeQuery,
            filterOverrides: {
                dimensions: {
                    id: 'root',
                    and: [statusRule, methodRule, unknownRule],
                },
            },
            exploreBySourceId,
        });

        // The primary keeps the group whole, so an unknown field still fails
        // the run where the chart alone would.
        expect(dimensionFilterFieldIds(result, 'orders')).toEqual([
            'orders_status',
            'payments_payment_method',
            'customers_segment',
        ]);
        expect(dimensionFilterFieldIds(result, 'payments')).toEqual([
            'orders_status',
            'payments_payment_method',
        ]);
    });

    it('drops an OR group a source cannot evaluate rather than narrowing it', () => {
        const result = applyFilterOverridesToMergeQuery({
            mergeQuery,
            filterOverrides: {
                dimensions: {
                    id: 'root',
                    and: [
                        {
                            id: 'either',
                            or: [statusRule, unknownRule],
                        },
                        methodRule,
                    ],
                },
            },
            exploreBySourceId,
        });

        expect(dimensionFilterFieldIds(result, 'payments')).toEqual([
            'payments_payment_method',
        ]);
        expect(dimensionFilterFieldIds(result, 'orders')).toEqual([
            'orders_status',
            'customers_segment',
            'payments_payment_method',
        ]);
    });

    it('drops an OR group whose nested AND has a field the source lacks', () => {
        const result = applyFilterOverridesToMergeQuery({
            mergeQuery,
            filterOverrides: {
                dimensions: {
                    id: 'root',
                    and: [
                        {
                            id: 'either',
                            or: [
                                { id: 'both', and: [statusRule, unknownRule] },
                                methodRule,
                            ],
                        },
                    ],
                },
            },
            exploreBySourceId,
        });

        expect(sourceById(result, 'payments')).toBe(mergeQuery.sources[1]);
    });

    it('leaves a source untouched when nothing resolves there', () => {
        const result = applyFilterOverridesToMergeQuery({
            mergeQuery,
            filterOverrides: {
                dimensions: { id: 'root', and: [unknownRule] },
            },
            exploreBySourceId,
        });

        expect(sourceById(result, 'payments')).toBe(mergeQuery.sources[1]);
    });
});

describe('dashboard calendar periods on merged sources', () => {
    it('preserves hydrated month filters on both primary and secondary day fields', async () => {
        const primaryExplore = buildExplore('orders', {
            orders: {
                dimensions: ['month', 'day'],
                metrics: ['total_order_amount'],
            },
        });
        const dateTable = {
            ...primaryExplore.tables.orders,
            dimensions: Object.fromEntries(
                Object.entries(primaryExplore.tables.orders.dimensions).map(
                    ([name, dimension]) => [
                        name,
                        {
                            ...dimension,
                            type: DimensionType.DATE,
                            timeInterval:
                                name === 'month'
                                    ? TimeFrames.MONTH
                                    : TimeFrames.DAY,
                        },
                    ],
                ),
            ),
        };
        const primaryDateExplore = {
            ...primaryExplore,
            tables: { orders: dateTable },
        };
        const secondaryDateExplore = {
            ...paymentsExplore,
            tables: { ...paymentsExplore.tables, orders: dateTable },
        };
        const dashboardFilters = await resolveDashboardDateFilters({
            tileUuid: TILE,
            dashboardFilters: filters({
                dimensions: [
                    rule('month-selection', 'orders_month', 'orders', {
                        values: ['2026-02-01'],
                        tileTargets: {
                            [TILE]: {
                                fieldId: 'orders_day',
                                tableName: 'orders',
                            },
                        },
                    }),
                ],
            }),
            explore: primaryDateExplore,
            findExploreContainingTable: vi.fn().mockResolvedValue(undefined),
        });

        const result = applyDashboardFiltersToMergeQuery({
            tileUuid: TILE,
            mergeQuery: {
                ...mergeQuery,
                sources: [
                    {
                        id: 'orders',
                        metricQuery: {
                            ...ordersByMonth,
                            dimensions: ['orders_day'],
                        },
                    },
                    {
                        id: 'payments',
                        metricQuery: {
                            ...paymentsByMonth,
                            dimensions: ['orders_day'],
                        },
                    },
                ],
                joinKey: [
                    {
                        name: 'order_day',
                        fieldIdBySourceId: {
                            orders: 'orders_day',
                            payments: 'orders_day',
                        },
                    },
                ],
            },
            dashboardFilters,
            exploreBySourceId: {
                orders: primaryDateExplore,
                payments: secondaryDateExplore,
            },
        });

        for (const sourceId of ['orders', 'payments']) {
            const source = sourceById(result.mergeQuery, sourceId);
            if (!isMergeMetricSource(source)) {
                throw new Error('Expected a metric source');
            }
            expect(
                getFilterRulesFromGroup(source.metricQuery.filters.dimensions),
            ).toEqual([
                expect.objectContaining({
                    target: expect.objectContaining({ fieldId: 'orders_day' }),
                    operator: FilterOperator.EQUALS,
                    values: ['2026-02-01'],
                    settings: {
                        sourceTarget: {
                            fieldId: 'orders_month',
                            tableName: 'orders',
                        },
                        selectedPeriod: UnitOfTime.months,
                    },
                }),
            ]);
        }
        expect(result.refusedDashboardFilters).toEqual([]);
    });
});
