import {
    DimensionType,
    FieldType,
    FilterOperator,
    getParameterReferences,
    MetricType,
    preAggregateMaterialization,
    QueryExecutionContext,
    SupportedDbtAdapter,
    TimeFrames,
    UnitOfTime,
    type CompiledDimension,
    type CompiledMetric,
    type Explore,
    type MetricQuery,
    type PreAggregateDef,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { QueryComposer } from '../../../utils/QueryBuilder/QueryComposer';

const { buildMaterializationMetricQuery } = preAggregateMaterialization;

const makeDimension = ({
    name,
    table = 'orders',
    tableLabel,
    type = DimensionType.STRING,
    sql,
    compiledSql,
    parameterReferences,
    compilationError,
}: {
    name: string;
    table?: string;
    tableLabel?: string;
    type?: DimensionType;
    sql?: string;
    compiledSql?: string;
    parameterReferences?: string[];
    compilationError?: { message: string };
}): CompiledDimension => ({
    fieldType: FieldType.DIMENSION,
    type,
    name,
    label: name,
    table,
    tableLabel: tableLabel ?? table,
    sql: sql ?? '${TABLE}.id',
    hidden: false,
    compiledSql: compiledSql ?? sql ?? '"orders".id',
    parameterReferences:
        parameterReferences ?? getParameterReferences(sql ?? '${TABLE}.id'),
    tablesReferences: [table],
    ...(compilationError ? { compilationError } : {}),
});

const makeMetric = ({
    name,
    table = 'orders',
    tableLabel,
    type,
    sql,
    compiledSql,
    parameterReferences,
    compilationError,
    filters,
}: {
    name: string;
    table?: string;
    tableLabel?: string;
    type: MetricType;
    sql?: string;
    compiledSql?: string;
    parameterReferences?: string[];
    compilationError?: { message: string };
    filters?: CompiledMetric['filters'];
}): CompiledMetric => ({
    fieldType: FieldType.METRIC,
    type,
    name,
    label: name,
    table,
    tableLabel: tableLabel ?? table,
    sql: sql ?? 'count(*)',
    hidden: false,
    compiledSql: compiledSql ?? sql ?? 'count(*)',
    parameterReferences:
        parameterReferences ?? getParameterReferences(sql ?? 'count(*)'),
    tablesReferences: [table],
    ...(filters ? { filters } : {}),
    ...(compilationError ? { compilationError } : {}),
});

const getSourceExplore = (): Explore =>
    ({
        name: 'orders',
        label: 'Orders',
        tags: [],
        baseTable: 'orders',
        joinedTables: [
            {
                table: 'customers',
                sqlOn: '${orders.customer_id} = ${customers.customer_id}',
                compiledSqlOn: '"orders".customer_id = "customers".customer_id',
            },
        ],
        targetDatabase: SupportedDbtAdapter.POSTGRES,
        tables: {
            orders: {
                name: 'orders',
                label: 'Orders',
                database: 'analytics',
                schema: 'public',
                sqlTable: 'public.orders',
                dimensions: {
                    status: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: 'status',
                        label: 'Status',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.status',
                        hidden: false,
                        compiledSql: '"orders".status',
                        tablesReferences: ['orders'],
                    },
                    order_date: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.DATE,
                        name: 'order_date',
                        label: 'Order date',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.order_date',
                        hidden: false,
                        compiledSql: '"orders".order_date',
                        tablesReferences: ['orders'],
                    },
                    order_date_day: {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.DATE,
                        name: 'order_date_day',
                        label: 'Order date day',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.order_date_day',
                        hidden: false,
                        compiledSql: '"orders".order_date_day',
                        tablesReferences: ['orders'],
                        timeInterval: TimeFrames.DAY,
                        timeIntervalBaseDimensionName: 'order_date',
                    },
                },
                metrics: {
                    order_count: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.COUNT,
                        name: 'order_count',
                        label: 'Order count',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: 'count(*)',
                        hidden: false,
                        compiledSql: 'count(*)',
                        tablesReferences: ['orders'],
                    },
                    total_order_amount: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.SUM,
                        name: 'total_order_amount',
                        label: 'Total order amount',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.amount',
                        hidden: false,
                        compiledSql: 'SUM("orders".amount)',
                        tablesReferences: ['orders'],
                    },
                    shipping_total: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.SUM,
                        name: 'shipping_total',
                        label: 'Shipping total',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.shipping_cost',
                        hidden: false,
                        compiledSql: 'SUM("orders".shipping_cost)',
                        tablesReferences: ['orders'],
                    },
                    gross_total: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.NUMBER,
                        name: 'gross_total',
                        label: 'Gross total',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${total_order_amount} + ${shipping_total}',
                        hidden: false,
                        compiledSql:
                            '(SUM("orders".amount)) + (SUM("orders".shipping_cost))',
                        tablesReferences: ['orders'],
                    },
                    total_order_amount_plus_average_customer_age: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.NUMBER,
                        name: 'total_order_amount_plus_average_customer_age',
                        label: 'Total order amount plus average customer age',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${total_order_amount} + ${customers.average_age}',
                        hidden: false,
                        compiledSql:
                            '(SUM("orders".amount)) + (AVG("customers".age))',
                        tablesReferences: ['orders', 'customers'],
                    },
                    avg_order_amount: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.AVERAGE,
                        name: 'avg_order_amount',
                        label: 'Average order amount',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.amount',
                        hidden: false,
                        compiledSql: 'AVG("orders".amount)',
                        tablesReferences: ['orders'],
                        filters: [
                            {
                                id: 'avg-order-amount-filter',
                                target: {
                                    fieldRef: 'status',
                                },
                                operator: FilterOperator.EQUALS,
                                values: ['completed'],
                            },
                        ],
                    },
                    avg_order_amount__sum: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.SUM,
                        name: 'avg_order_amount__sum',
                        label: 'Average order amount sum collision',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.amount',
                        hidden: false,
                        compiledSql: 'SUM("orders".amount)',
                        tablesReferences: ['orders'],
                    },
                    distinct_customer_count: {
                        fieldType: FieldType.METRIC,
                        type: MetricType.COUNT_DISTINCT,
                        name: 'distinct_customer_count',
                        label: 'Distinct customer count',
                        table: 'orders',
                        tableLabel: 'Orders',
                        sql: '${TABLE}.customer_id',
                        hidden: false,
                        compiledSql: 'COUNT(DISTINCT "orders".customer_id)',
                        tablesReferences: ['orders'],
                    },
                },
                lineageGraph: {},
            },
            customers: {
                name: 'customers',
                label: 'Customers',
                database: 'analytics',
                schema: 'public',
                sqlTable: 'public.customers',
                dimensions: {
                    first_name: makeDimension({
                        name: 'first_name',
                        table: 'customers',
                    }),
                },
                metrics: {
                    average_age: makeMetric({
                        name: 'average_age',
                        table: 'customers',
                        type: MetricType.AVERAGE,
                        sql: '${TABLE}.age',
                        compiledSql: 'AVG("customers".age)',
                    }),
                },
                lineageGraph: {},
            },
        },
    }) as Explore;

describe('buildMaterializationMetricQuery', () => {
    it('includes the time dimension with the configured granularity when omitted from dimensions', () => {
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status'],
            metrics: ['orders_order_count'],
            timeDimension: 'order_date',
            granularity: TimeFrames.DAY,
        };

        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef,
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.dimensions).toEqual([
            'orders_status',
            'orders_order_date_day',
        ]);
        expect(result.timeDimensionFieldId).toEqual('orders_order_date_day');
        expect(result.metricQuery.sorts).toEqual([
            { fieldId: 'orders_order_date_day', descending: true },
            { fieldId: 'orders_status', descending: false },
        ]);
    });

    it('sorts all dimensions ascending when there is no time dimension', () => {
        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef: {
                name: 'orders_rollup',
                dimensions: ['status', 'customers.first_name'],
                metrics: ['orders_order_count'],
            },
            materializationConfig: { maxRows: null },
        });

        expect(result.timeDimensionFieldId).toBeNull();
        expect(result.metricQuery.sorts).toEqual([
            { fieldId: 'orders_status', descending: false },
            { fieldId: 'customers_first_name', descending: false },
        ]);
    });

    it('compiles no ORDER BY when materialization sorting is explicitly disabled', () => {
        const sourceExplore = getSourceExplore();
        const { metricQuery } = buildMaterializationMetricQuery({
            sourceExplore,
            preAggregateDef: {
                name: 'orders_rollup',
                dimensions: ['status'],
                metrics: ['orders_order_count'],
                timeDimension: 'order_date',
                granularity: TimeFrames.DAY,
                sorts: [],
            },
            materializationConfig: { maxRows: null },
        });

        const sql = new QueryComposer(
            { metricQuery },
            {
                explore: sourceExplore,
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
                queryExecutionContext:
                    QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION,
            },
        ).compile().query;

        expect(sql).not.toContain('ORDER BY');
    });

    it('preserves configured canonical materialization sorts', () => {
        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef: {
                name: 'orders_rollup',
                dimensions: ['status', 'customers.first_name'],
                metrics: ['orders_order_count'],
                timeDimension: 'order_date',
                granularity: TimeFrames.DAY,
                sorts: [
                    { fieldId: 'orders_status', descending: false },
                    {
                        fieldId: 'orders_order_date_day',
                        descending: true,
                    },
                ],
            },
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.sorts).toEqual([
            { fieldId: 'orders_status', descending: false },
            { fieldId: 'orders_order_date_day', descending: true },
        ]);
    });

    it('rejects materialization sorts on dimensions outside the pre-aggregate', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['orders_order_count'],
                    sorts: [
                        {
                            fieldId: 'customers_first_name',
                            descending: false,
                        },
                    ],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" sort fieldId "customers_first_name" references a dimension which is not materialized in this pre-aggregate.',
        );
    });

    it('suggests the granularity-specific fieldId for a base time dimension', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['orders_order_count'],
                    timeDimension: 'order_date',
                    granularity: TimeFrames.DAY,
                    sorts: [
                        {
                            fieldId: 'orders_order_date',
                            descending: true,
                        },
                    ],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Use the granularity-specific fieldId "orders_order_date_day".',
        );
    });

    it('suggests the compiled fieldId when a dimension reference is configured', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['orders_order_count'],
                    sorts: [{ fieldId: 'status', descending: false }],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'sort fieldId "status" is a dimension reference, not a compiled field ID. Use "orders_status".',
        );
    });

    it('rejects unknown dimensions in materialization sorts', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['orders_order_count'],
                    sorts: [
                        {
                            fieldId: 'orders_unknown_dimension',
                            descending: false,
                        },
                    ],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" sort references unknown dimension fieldId "orders_unknown_dimension". Only materialized dimensions can be sorted.',
        );
    });

    it('rejects metrics in materialization sorts', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['orders_order_count'],
                    sorts: [
                        {
                            fieldId: 'orders_order_count',
                            descending: true,
                        },
                    ],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" sort references metric fieldId "orders_order_count". Only materialized dimensions can be sorted.',
        );
    });

    it('rejects duplicate materialization sort fieldIds', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['orders_order_count'],
                    sorts: [
                        { fieldId: 'orders_status', descending: false },
                        { fieldId: 'orders_status', descending: true },
                    ],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" has duplicate materialization sorts for fieldId "orders_status".',
        );
    });

    it('does not duplicate the time dimension when it is already part of the definition', () => {
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status', 'order_date'],
            metrics: ['orders_order_count'],
            timeDimension: 'order_date',
            granularity: TimeFrames.DAY,
        };

        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef,
            materializationConfig: { maxRows: null },
        });

        expect(
            result.metricQuery.dimensions.filter(
                (fieldId) => fieldId === 'orders_order_date_day',
            ),
        ).toHaveLength(1);
        expect(result.metricQuery.dimensions).toHaveLength(2);
        expect(result.timeDimensionFieldId).toEqual('orders_order_date_day');
    });

    it.each(['order_count', 'orders.order_count'])(
        'resolves metric reference "%s" to field IDs',
        (metricReference) => {
            const preAggregateDef: PreAggregateDef = {
                name: 'orders_rollup',
                dimensions: ['status'],
                metrics: [metricReference],
            };

            const result = buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef,
                materializationConfig: { maxRows: null },
            });

            expect(result.metricQuery.metrics).toEqual(['orders_order_count']);
            expect(result.metricComponents).toEqual({
                orders_order_count: [
                    {
                        componentFieldId: 'orders_order_count',
                        aggregation: MetricType.SUM,
                    },
                ],
            });
            expect(result.timeDimensionFieldId).toBeNull();
        },
    );

    it('decomposes average metrics into hidden sum and count component metrics', () => {
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status'],
            metrics: ['avg_order_amount'],
        };

        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef,
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.metrics).toEqual([
            'orders_avg_order_amount__sum',
            'orders_avg_order_amount__count',
        ]);
        expect(result.metricQuery.additionalMetrics).toEqual([
            {
                name: 'avg_order_amount__sum',
                table: 'orders',
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                hidden: true,
                filters: [
                    {
                        id: 'avg-order-amount-filter',
                        target: {
                            fieldRef: 'status',
                        },
                        operator: FilterOperator.EQUALS,
                        values: ['completed'],
                    },
                ],
            },
            {
                name: 'avg_order_amount__count',
                table: 'orders',
                type: MetricType.COUNT,
                sql: '${TABLE}.amount',
                hidden: true,
                filters: [
                    {
                        id: 'avg-order-amount-filter',
                        target: {
                            fieldRef: 'status',
                        },
                        operator: FilterOperator.EQUALS,
                        values: ['completed'],
                    },
                ],
            },
        ]);
        expect(result.metricComponents).toEqual({
            orders_avg_order_amount: [
                {
                    componentFieldId: 'orders_avg_order_amount__sum',
                    aggregation: MetricType.SUM,
                },
                {
                    componentFieldId: 'orders_avg_order_amount__count',
                    aggregation: MetricType.SUM,
                },
            ],
        });
        expect(result.timeDimensionFieldId).toBeNull();
    });

    it('stores exact-only metrics as single plain value columns', () => {
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status'],
            metrics: ['distinct_customer_count'],
        };

        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef,
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.metrics).toEqual([
            'orders_distinct_customer_count',
        ]);
        expect(result.metricQuery.additionalMetrics).toBeUndefined();
        expect(result.metricComponents).toEqual({
            orders_distinct_customer_count: [
                {
                    componentFieldId: 'orders_distinct_customer_count',
                    aggregation: MetricType.MAX,
                },
            ],
        });
    });

    it('emits pre-aggregate filters into materialization dimension filters', () => {
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status'],
            metrics: ['order_count'],
            filters: [
                {
                    id: 'relative-date-filter',
                    target: {
                        fieldRef: 'order_date',
                    },
                    operator: FilterOperator.IN_THE_PAST,
                    values: [3],
                    settings: {
                        unitOfTime: UnitOfTime.days,
                    },
                },
                {
                    id: 'qualified-filter',
                    target: {
                        fieldRef: 'orders.status',
                    },
                    operator: FilterOperator.EQUALS,
                    values: ['completed'],
                },
            ],
        };

        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef,
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.filters.dimensions).toStrictEqual({
            id: 'pre-aggregate-filters',
            and: [
                {
                    id: 'relative-date-filter',
                    target: {
                        fieldId: 'orders_order_date',
                    },
                    operator: FilterOperator.IN_THE_PAST,
                    values: [3],
                    settings: {
                        unitOfTime: UnitOfTime.days,
                    },
                },
                {
                    id: 'qualified-filter',
                    target: {
                        fieldId: 'orders_status',
                    },
                    operator: FilterOperator.EQUALS,
                    values: ['completed'],
                },
            ],
        });
    });

    it('throws when generated average metric component field IDs collide with selected metrics', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['avg_order_amount', 'avg_order_amount__sum'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" generates duplicate materialization metric field ID "orders_avg_order_amount__sum"',
        );
    });

    it('includes eligible derived dimensions in the materialization metric query', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.status_label = makeDimension({
            name: 'status_label',
            sql: "concat(${status}, '-ok')",
            compiledSql: `concat("orders".status, '-ok')`,
        });

        const result = buildMaterializationMetricQuery({
            sourceExplore,
            preAggregateDef: {
                name: 'orders_rollup',
                dimensions: ['status_label'],
                metrics: ['order_count'],
            },
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.dimensions).toEqual(['orders_status_label']);
    });

    it('rejects parameterized derived dimensions in the materialization metric query', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.parameterized_status =
            makeDimension({
                name: 'parameterized_status',
                sql: `
                    CASE
                        WHEN \${lightdash.parameters.orders.region} = 'EMEA' THEN \${TABLE}.status
                        ELSE NULL
                    END
                `,
                parameterReferences: ['orders.region'],
            });

        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['parameterized_status'],
                    metrics: ['order_count'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" references ineligible dimension "parameterized_status": dimension "orders_parameterized_status" is not eligible for direct materialization (reason: parameter_references)',
        );
    });

    it('rejects user-attribute derived dimensions in the materialization metric query', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.region_aware_status =
            makeDimension({
                name: 'region_aware_status',
                sql: "case when ${lightdash.attribute.region} = 'EMEA' then ${TABLE}.status end",
            });

        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['region_aware_status'],
                    metrics: ['order_count'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" references ineligible dimension "region_aware_status": dimension "orders_region_aware_status" is not eligible for direct materialization (reason: query_time_references)',
        );
    });

    it('rejects derived dimensions when a recursive dependency is ineligible', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.parameterized_status =
            makeDimension({
                name: 'parameterized_status',
                sql: `
                    CASE
                        WHEN \${lightdash.parameters.orders.region} = 'EMEA' THEN \${TABLE}.status
                        ELSE NULL
                    END
                `,
                parameterReferences: ['orders.region'],
            });
        sourceExplore.tables.orders.dimensions.status_wrapper = makeDimension({
            name: 'status_wrapper',
            sql: '${parameterized_status}',
        });

        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status_wrapper'],
                    metrics: ['order_count'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" references ineligible dimension "status_wrapper": dimension "orders_parameterized_status" is not eligible for direct materialization (reason: parameter_references)',
        );
    });

    it('includes eligible custom sql sum metrics in the materialization metric query', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.amount = makeDimension({
            name: 'amount',
            type: DimensionType.NUMBER,
            sql: '${TABLE}.amount',
            compiledSql: '"orders".amount',
        });
        sourceExplore.tables.orders.metrics.order_revenue = makeMetric({
            name: 'order_revenue',
            type: MetricType.SUM,
            sql: '${amount}',
            compiledSql: 'SUM("orders".amount)',
        });

        const result = buildMaterializationMetricQuery({
            sourceExplore,
            preAggregateDef: {
                name: 'orders_rollup',
                dimensions: ['status'],
                metrics: ['order_revenue'],
            },
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.metrics).toEqual(['orders_order_revenue']);
        expect(result.metricComponents).toEqual({
            orders_order_revenue: [
                {
                    componentFieldId: 'orders_order_revenue',
                    aggregation: MetricType.SUM,
                },
            ],
        });
    });

    it('requires dependent metrics for supported number metrics', () => {
        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_number_metric_preagg',
                    dimensions: ['status'],
                    metrics: ['gross_total', 'total_order_amount'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_number_metric_preagg" metric "gross_total" requires dependent metrics "shipping_total" to be included in the pre-aggregate definition.',
        );
    });

    it('materializes only the leaf dependencies for supported number metrics', () => {
        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef: {
                name: 'orders_number_metric_preagg',
                dimensions: ['status'],
                metrics: [
                    'gross_total',
                    'total_order_amount',
                    'shipping_total',
                ],
            },
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.metrics).toEqual([
            'orders_total_order_amount',
            'orders_shipping_total',
        ]);
        expect(result.metricComponents).toEqual({
            orders_total_order_amount: [
                {
                    componentFieldId: 'orders_total_order_amount',
                    aggregation: MetricType.SUM,
                },
            ],
            orders_shipping_total: [
                {
                    componentFieldId: 'orders_shipping_total',
                    aggregation: MetricType.SUM,
                },
            ],
        });
    });

    it('materializes cross-model dependencies for supported number metrics', () => {
        const result = buildMaterializationMetricQuery({
            sourceExplore: getSourceExplore(),
            preAggregateDef: {
                name: 'orders_cross_model_number_metric_preagg',
                dimensions: ['status'],
                metrics: [
                    'total_order_amount_plus_average_customer_age',
                    'total_order_amount',
                    'customers.average_age',
                ],
            },
            materializationConfig: { maxRows: null },
        });

        expect(result.metricQuery.metrics).toEqual([
            'orders_total_order_amount',
            'customers_average_age__sum',
            'customers_average_age__count',
        ]);
        expect(result.metricComponents).toEqual({
            orders_total_order_amount: [
                {
                    componentFieldId: 'orders_total_order_amount',
                    aggregation: MetricType.SUM,
                },
            ],
            customers_average_age: [
                {
                    componentFieldId: 'customers_average_age__sum',
                    aggregation: MetricType.SUM,
                },
                {
                    componentFieldId: 'customers_average_age__count',
                    aggregation: MetricType.SUM,
                },
            ],
        });
    });

    it('rejects parameterized custom sql metrics in the materialization metric query', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.metrics.parameterized_revenue = makeMetric({
            name: 'parameterized_revenue',
            type: MetricType.SUM,
            sql: `
                CASE
                    WHEN \${lightdash.parameters.orders.region} = 'EMEA' THEN \${TABLE}.amount
                    ELSE 0
                END
            `,
            parameterReferences: ['orders.region'],
        });

        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['parameterized_revenue'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" references ineligible metric "parameterized_revenue": metric "orders_parameterized_revenue" is not eligible for pre-aggregation (reason: parameter_references)',
        );
    });

    it('rejects custom sql metrics whose filter dimension is ineligible', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.parameterized_status =
            makeDimension({
                name: 'parameterized_status',
                sql: `
                    CASE
                        WHEN \${lightdash.parameters.orders.region} = 'EMEA' THEN \${TABLE}.status
                        ELSE NULL
                    END
                `,
                parameterReferences: ['orders.region'],
            });
        sourceExplore.tables.orders.metrics.filtered_revenue = makeMetric({
            name: 'filtered_revenue',
            type: MetricType.SUM,
            sql: '${TABLE}.amount',
            compiledSql: 'SUM("orders".amount)',
            filters: [
                {
                    id: 'metric-filter',
                    target: {
                        fieldRef: 'parameterized_status',
                    },
                    operator: FilterOperator.EQUALS,
                    values: ['completed'],
                },
            ],
        });

        expect(() =>
            buildMaterializationMetricQuery({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['filtered_revenue'],
                },
                materializationConfig: { maxRows: null },
            }),
        ).toThrow(
            'Pre-aggregate "orders_rollup" references ineligible metric "filtered_revenue": dimension "orders_parameterized_status" is not eligible for pre-aggregation metric filters (reason: parameter_references)',
        );
    });
});

describe('renderMaterializationSql', () => {
    const normalizeSql = (sql: string) => sql.replace(/\s+/g, ' ').trim();
    const stripOrderByAndLimit = (sql: string) =>
        sql.replace(/\s*ORDER BY[\s\S]*$/, '').replace(/\s*LIMIT \d+\s*$/, '');

    const composeManagedSql = (
        sourceExplore: Explore,
        metricQuery: MetricQuery,
    ) =>
        new QueryComposer(
            { metricQuery },
            {
                explore: sourceExplore,
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
                queryExecutionContext:
                    QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION,
            },
        ).compile().query;

    it('matches the managed materialization SQL minus ORDER BY/LIMIT (dims, join, avg components, time dimension)', () => {
        const sourceExplore = getSourceExplore();
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status', 'customers.first_name'],
            metrics: ['total_order_amount', 'avg_order_amount'],
            timeDimension: 'order_date',
            granularity: TimeFrames.DAY,
        };

        const { sql, payload, columns } =
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef,
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            });

        const managedSql = composeManagedSql(
            sourceExplore,
            payload.metricQuery,
        );
        expect(normalizeSql(sql)).toEqual(
            normalizeSql(stripOrderByAndLimit(managedSql)),
        );

        expect(columns).toEqual([
            {
                name: 'orders_status',
                role: 'dimension',
                granularity: null,
                aggregation: null,
                parentMetricFieldId: null,
            },
            {
                name: 'customers_first_name',
                role: 'dimension',
                granularity: null,
                aggregation: null,
                parentMetricFieldId: null,
            },
            {
                name: 'orders_order_date_day',
                role: 'time_dimension',
                granularity: TimeFrames.DAY,
                aggregation: null,
                parentMetricFieldId: null,
            },
            {
                name: 'orders_total_order_amount',
                role: 'metric',
                granularity: null,
                aggregation: MetricType.SUM,
                parentMetricFieldId: null,
            },
            {
                name: 'orders_avg_order_amount__sum',
                role: 'metric_component',
                granularity: null,
                aggregation: MetricType.SUM,
                parentMetricFieldId: 'orders_avg_order_amount',
            },
            {
                name: 'orders_avg_order_amount__count',
                role: 'metric_component',
                granularity: null,
                aggregation: MetricType.COUNT,
                parentMetricFieldId: 'orders_avg_order_amount',
            },
        ]);
    });

    it('includes exact-only metrics as single metric columns in the column contract', () => {
        const sourceExplore = getSourceExplore();
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status'],
            metrics: ['distinct_customer_count'],
        };

        const { sql, columns } =
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef,
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            });

        expect(normalizeSql(sql)).toContain(
            'COUNT(DISTINCT "orders".customer_id) AS "orders_distinct_customer_count"',
        );
        expect(columns).toEqual([
            {
                name: 'orders_status',
                role: 'dimension',
                granularity: null,
                aggregation: null,
                parentMetricFieldId: null,
            },
            {
                name: 'orders_distinct_customer_count',
                role: 'metric',
                granularity: null,
                aggregation: MetricType.COUNT_DISTINCT,
                parentMetricFieldId: null,
            },
        ]);
    });

    it('matches the managed materialization SQL when definition filters are present', () => {
        const sourceExplore = getSourceExplore();
        const preAggregateDef: PreAggregateDef = {
            name: 'orders_rollup',
            dimensions: ['status'],
            metrics: ['total_order_amount'],
            filters: [
                {
                    id: 'status-filter',
                    target: { fieldRef: 'orders.status' },
                    operator: FilterOperator.EQUALS,
                    values: ['completed'],
                },
            ],
        };

        const { sql, payload } =
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef,
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            });

        expect(sql).toContain('WHERE');
        const managedSql = composeManagedSql(
            sourceExplore,
            payload.metricQuery,
        );
        expect(normalizeSql(sql)).toEqual(
            normalizeSql(stripOrderByAndLimit(managedSql)),
        );
    });

    describe('with template syntax in a filter value', () => {
        const render = (value: string) =>
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore: getSourceExplore(),
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['total_order_amount'],
                    filters: [
                        {
                            id: 'status-filter',
                            target: { fieldRef: 'orders.status' },
                            operator: FilterOperator.EQUALS,
                            values: [value],
                        },
                    ],
                },
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            });

        it.each([
            '{% if ld.parameters.region %}1{% endif %}',
            '{{ ld.parameters.region }}',
        ])('keeps %s as plain text, like the managed SQL', (value) => {
            const { sql, payload } = render(value);

            expect(sql).toContain(`'${value}'`);
            expect(normalizeSql(sql)).toEqual(
                normalizeSql(
                    stripOrderByAndLimit(
                        composeManagedSql(
                            getSourceExplore(),
                            payload.metricQuery,
                        ),
                    ),
                ),
            );
        });

        it.each([
            '${ld.parameters.region}',
            '${ld.attributes.region}',
            '${ld.user.email}',
        ])('rejects %s', (value) => {
            expect(() => render(value)).toThrow('references user attributes');
        });
    });

    it('rejects definitions whose SQL references user attributes', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.dimensions.status.compiledSql =
            "CASE WHEN '${lightdash.attributes.region}' = 'EU' THEN 'eu' ELSE \"orders\".status END";

        expect(() =>
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['total_order_amount'],
                },
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            }),
        ).toThrow('query_time_references');
    });

    it('matches the managed materialization SQL when the base table has a sql_filter', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.sqlWhere = '"orders".amount > 0';

        const { sql, payload } =
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['total_order_amount'],
                    filters: [
                        {
                            id: 'status-filter',
                            target: { fieldRef: 'orders.status' },
                            operator: FilterOperator.EQUALS,
                            values: ['completed'],
                        },
                    ],
                },
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            });

        expect(sql).toContain('"orders".amount > 0');
        const managedSql = composeManagedSql(
            sourceExplore,
            payload.metricQuery,
        );
        expect(normalizeSql(sql)).toEqual(
            normalizeSql(stripOrderByAndLimit(managedSql)),
        );
    });

    it('ignores joined-table sql_filters, matching the managed materialization SQL', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.customers.sqlWhere = '"customers".is_active';

        const { sql, payload } =
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status', 'customers.first_name'],
                    metrics: ['total_order_amount'],
                },
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            });

        expect(sql).not.toContain('is_active');
        const managedSql = composeManagedSql(
            sourceExplore,
            payload.metricQuery,
        );
        expect(normalizeSql(sql)).toEqual(
            normalizeSql(stripOrderByAndLimit(managedSql)),
        );
    });

    it('rejects base-table sql_filters that reference user attributes', () => {
        const sourceExplore = getSourceExplore();
        sourceExplore.tables.orders.sqlWhere =
            '"orders".region = \'${lightdash.attributes.region}\'';

        expect(() =>
            preAggregateMaterialization.renderMaterializationSql({
                sourceExplore,
                preAggregateDef: {
                    name: 'orders_rollup',
                    dimensions: ['status'],
                    metrics: ['total_order_amount'],
                },
                warehouseSqlBuilder: warehouseSqlBuilderFromType(
                    SupportedDbtAdapter.POSTGRES,
                ),
            }),
        ).toThrow('references user attributes');
    });
});
