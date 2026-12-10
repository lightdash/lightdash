import { warehouseClientMock } from '../compiler/exploreCompiler.mock';
import { convertExplores } from '../compiler/translator';
import { model as MOCK_MODEL } from '../compiler/translator.mock';
import { SupportedDbtAdapter, type DbtModelNode } from '../types/dbt';
import {
    MetricFlowAggregation,
    type DbtSemanticMetric,
    type DbtSemanticModel,
} from '../types/dbtSemanticLayer';
import { type Explore } from '../types/explore';
import { FieldType, MetricType } from '../types/field';
import { DEFAULT_SPOTLIGHT_CONFIG } from '../types/lightdashProjectConfig';
import {
    applyMetricFlowMetricsToModels,
    translateMetricFlowMetrics,
} from './metricFlow';

const ordersSemanticModel: DbtSemanticModel = {
    name: 'orders',
    unique_id: 'semantic_model.jaffle.orders',
    model: "ref('orders')",
    node_relation: {
        alias: 'orders',
        schema_name: 'jaffle',
        database: 'db',
        relation_name: '"db"."jaffle"."orders"',
    },
    depends_on: { nodes: ['model.jaffle.orders'] },
    entities: [
        { name: 'order', type: 'primary', expr: 'order_id' },
        { name: 'customer', type: 'foreign', expr: 'customer_id' },
    ],
    dimensions: [
        { name: 'status', type: 'categorical', expr: null },
        { name: 'ordered_at', type: 'time', expr: 'ordered_at' },
    ],
    measures: [
        { name: 'order_total', agg: MetricFlowAggregation.SUM, expr: 'amount' },
        { name: 'order_count', agg: MetricFlowAggregation.COUNT, expr: '1' },
        {
            name: 'unique_customers',
            agg: MetricFlowAggregation.COUNT_DISTINCT,
            expr: 'customer_id',
            create_metric: true,
            label: 'Unique customers',
        },
    ],
};

const modelNamesByUniqueId = { 'model.jaffle.orders': 'orders' };

const simpleMetric = (
    name: string,
    measureName: string,
    extra: Partial<DbtSemanticMetric> = {},
): DbtSemanticMetric => ({
    name,
    unique_id: `metric.jaffle.${name}`,
    type: 'simple',
    type_params: { measure: { name: measureName } },
    ...extra,
});

describe('translateMetricFlowMetrics', () => {
    it('qualifies colliding metric names from merged manifest sources', () => {
        const analyticsSemanticModel = {
            ...ordersSemanticModel,
            name: 'analytics_orders',
            unique_id: 'semantic_model.pkg_a.orders',
            depends_on: { nodes: ['model.pkg_a.orders'] },
            measures: [],
        };
        const financeSemanticModel = {
            ...ordersSemanticModel,
            name: 'finance_orders',
            unique_id: 'semantic_model.pkg_b.orders',
            depends_on: { nodes: ['model.pkg_b.orders'] },
            measures: [],
        };
        const result = translateMetricFlowMetrics({
            semanticModels: {
                [analyticsSemanticModel.unique_id]: analyticsSemanticModel,
                [financeSemanticModel.unique_id]: financeSemanticModel,
            },
            metrics: {
                'metric.pkg_a.revenue': {
                    name: 'revenue',
                    unique_id: 'metric.pkg_a.revenue',
                    lightdash_source_name: 'analytics',
                    type: 'simple',
                    type_params: {
                        metric_aggregation_params: {
                            semantic_model: 'analytics_orders',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                        },
                    },
                },
                'metric.pkg_b.revenue': {
                    name: 'revenue',
                    unique_id: 'metric.pkg_b.revenue',
                    lightdash_source_name: 'finance',
                    type: 'simple',
                    type_params: {
                        metric_aggregation_params: {
                            semantic_model: 'finance_orders',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                        },
                    },
                },
            },
            modelNamesByUniqueId: {
                'model.pkg_a.orders': 'analytics__orders',
                'model.pkg_b.orders': 'finance__orders',
            },
        });

        expect(Object.keys(result.metricsByModel.analytics__orders)).toEqual([
            'analytics__revenue',
        ]);
        expect(Object.keys(result.metricsByModel.finance__orders)).toEqual([
            'finance__revenue',
        ]);
    });

    it('translates a simple metric into a Lightdash model metric', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                [ordersSemanticModel.unique_id]: ordersSemanticModel,
            },
            metrics: {
                'metric.jaffle.revenue': simpleMetric(
                    'revenue',
                    'order_total',
                    {
                        label: 'Revenue',
                        description: 'Total revenue',
                    },
                ),
            },
            modelNamesByUniqueId,
        });

        expect(result.translatedCount).toBe(2); // revenue + create_metric measure
        expect(result.metricsByModel.orders.revenue).toEqual({
            type: MetricType.SUM,
            sql: '${TABLE}.amount',
            label: 'Revenue',
            description: 'Total revenue',
        });
    });

    const translateMeasureExpr = (
        expr: string,
        modelColumnNamesByUniqueId?: Record<string, string[]>,
    ) =>
        translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        { name: 'm', agg: MetricFlowAggregation.SUM, expr },
                    ],
                },
            },
            metrics: { m: simpleMetric('metric', 'm') },
            modelNamesByUniqueId,
            modelColumnNamesByUniqueId,
        }).metricsByModel.orders.metric.sql;

    it('qualifies the model columns inside a complex expr', () => {
        // customer_id is an entity and status a dimension of the semantic model
        expect(
            translateMeasureExpr(
                "case when status = 'completed' then customer_id end",
            ),
        ).toBe(
            "case when ${TABLE}.status = 'completed' then ${TABLE}.customer_id end",
        );
    });

    it('qualifies columns documented on the dbt model', () => {
        const expr = 'amount - discount';
        expect(translateMeasureExpr(expr)).toBe(expr);
        expect(
            translateMeasureExpr(expr, {
                'model.jaffle.orders': ['amount', 'discount'],
            }),
        ).toBe('${TABLE}.amount - ${TABLE}.discount');
    });

    it('passes through an expr whose words are not known columns', () => {
        const expr = 'coalesce(net_total, gross_total)';
        expect(translateMeasureExpr(expr)).toBe(expr);
    });

    it('defaults sql to the measure name when expr is missing', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        { name: 'amount', agg: MetricFlowAggregation.SUM },
                    ],
                },
            },
            metrics: { m: simpleMetric('total_amount', 'amount') },
            modelNamesByUniqueId,
        });
        expect(result.metricsByModel.orders.total_amount.sql).toBe(
            '${TABLE}.amount',
        );
    });

    it('translates create_metric measures and scales a 0-1 percentile to 0-100', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'p95_total',
                            agg: MetricFlowAggregation.PERCENTILE,
                            expr: 'amount',
                            create_metric: true,
                            agg_params: { percentile: 0.95 },
                        },
                    ],
                },
            },
            metrics: {},
            modelNamesByUniqueId,
        });
        expect(result.metricsByModel.orders.p95_total).toEqual({
            type: MetricType.PERCENTILE,
            sql: '${TABLE}.amount',
            label: undefined,
            description: undefined,
            percentile: 95,
        });
    });

    it('accepts a percentile already on the 0-100 scale', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'p90_total',
                            agg: MetricFlowAggregation.PERCENTILE,
                            expr: 'amount',
                            create_metric: true,
                            agg_params: { percentile: 90 },
                        },
                    ],
                },
            },
            metrics: {},
            modelNamesByUniqueId,
        });
        expect(result.metricsByModel.orders.p90_total.percentile).toBe(90);
    });

    it('does not duplicate a create_metric measure already defined as an explicit metric', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: { sm: ordersSemanticModel },
            metrics: {
                m: simpleMetric('unique_customers', 'unique_customers'),
            },
            modelNamesByUniqueId,
        });
        expect(Object.keys(result.metricsByModel.orders)).toEqual([
            'unique_customers',
        ]);
        expect(result.translatedCount).toBe(1);
    });

    // dbt Fusion / latest-spec manifests inline the aggregation on the metric
    // (type_params.measure is null) and mirror it as a create_metric measure.
    it('translates a Fusion-style simple metric via metric_aggregation_params', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'total_revenue',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                            create_metric: true,
                        },
                    ],
                },
            },
            metrics: {
                m: {
                    name: 'total_revenue',
                    unique_id: 'metric.jaffle.total_revenue',
                    type: 'simple',
                    label: 'Total revenue',
                    description: 'Sum of all order amounts',
                    type_params: {
                        measure: null,
                        expr: 'amount',
                        metric_aggregation_params: {
                            semantic_model: 'orders',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                            agg_params: { percentile: null },
                        },
                    },
                },
            },
            modelNamesByUniqueId,
        });

        // Exactly one metric: the mirrored create_metric measure is deduped.
        expect(result.translatedCount).toBe(1);
        expect(result.metricsByModel.orders.total_revenue).toEqual({
            type: MetricType.SUM,
            sql: '${TABLE}.amount',
            label: 'Total revenue',
            description: 'Sum of all order amounts',
        });
    });

    // Core 1.12: expr only on type_params. Fusion: also on metric_aggregation_params.
    it('falls back to type_params.expr when metric_aggregation_params.expr is null', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'total_revenue',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                            create_metric: true,
                        },
                    ],
                },
            },
            metrics: {
                m: {
                    name: 'total_revenue',
                    unique_id: 'metric.jaffle.total_revenue',
                    type: 'simple',
                    label: 'Total revenue',
                    description: 'Sum of all order amounts',
                    type_params: {
                        measure: null,
                        expr: 'amount',
                        metric_aggregation_params: {
                            semantic_model: 'orders',
                            agg: MetricFlowAggregation.SUM,
                            expr: null,
                            agg_params: { percentile: null },
                        },
                    },
                },
            },
            modelNamesByUniqueId,
        });

        expect(result.translatedCount).toBe(1);
        expect(result.metricsByModel.orders.total_revenue).toEqual({
            type: MetricType.SUM,
            sql: '${TABLE}.amount',
            label: 'Total revenue',
            description: 'Sum of all order amounts',
        });
    });

    it('does not translate the mirrored measure of a skipped filtered metric', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'completed_revenue',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                            create_metric: true,
                        },
                    ],
                },
            },
            metrics: {
                m: {
                    name: 'completed_revenue',
                    unique_id: 'metric.jaffle.completed_revenue',
                    type: 'simple',
                    // TimeDimension() templates are untranslatable, so this
                    // metric must be skipped entirely.
                    filter: {
                        where_filters: [
                            {
                                where_sql_template:
                                    "{{ TimeDimension('order__ordered_at', 'day') }} >= '2024-01-01'",
                            },
                        ],
                    },
                    type_params: {
                        measure: null,
                        metric_aggregation_params: {
                            semantic_model: 'orders',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'amount',
                        },
                    },
                },
            },
            modelNamesByUniqueId,
        });

        // The untranslatable metric is skipped and its mirrored create_metric
        // measure must not resurface as an unfiltered metric.
        expect(result.metricsByModel.orders?.completed_revenue).toBeUndefined();
        expect(result.skippedCount).toBe(1);
        expect(result.warnings.join(' ')).toContain('template functions');
    });

    it.each([
        ['cumulative', { type: 'cumulative' as const, type_params: {} }],
        ['conversion', { type: 'conversion' as const, type_params: {} }],
    ])(
        'skips unsupported metric type %s with a warning',
        (_label, overrides) => {
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm: { ...ordersSemanticModel, measures: [] },
                },
                metrics: {
                    m: {
                        name: 'unsupported',
                        unique_id: 'metric.jaffle.unsupported',
                        ...overrides,
                    },
                },
                modelNamesByUniqueId,
            });
            expect(result.translatedCount).toBe(0);
            expect(result.skippedCount).toBe(1);
            expect(result.warnings[0]).toContain('unsupported');
        },
    );

    describe('where filters', () => {
        it('translates a metric filter into a CASE WHEN over the measure', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: simpleMetric('completed_revenue', 'order_total', {
                        filter: {
                            where_filters: [
                                {
                                    where_sql_template:
                                        "{{ Dimension('order__status') }} = 'completed'\n",
                                },
                            ],
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.completed_revenue).toEqual({
                type: MetricType.SUM,
                sql: "CASE WHEN (${TABLE}.status = 'completed') THEN (${TABLE}.amount) END",
                label: undefined,
                description: undefined,
            });
        });

        it('combines metric-level and measure-level filters with AND', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: {
                        ...simpleMetric('completed_recent', 'order_total', {
                            filter: {
                                where_filters: [
                                    {
                                        where_sql_template:
                                            "{{ Dimension('order__status') }} = 'completed'",
                                    },
                                ],
                            },
                        }),
                        type_params: {
                            measure: {
                                name: 'order_total',
                                filter: {
                                    where_filters: [
                                        {
                                            where_sql_template:
                                                "{{ Dimension('order__status') }} != 'returned'",
                                        },
                                    ],
                                },
                            },
                        },
                    },
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.completed_recent.sql).toBe(
                "CASE WHEN (${TABLE}.status = 'completed') AND (${TABLE}.status != 'returned') THEN (${TABLE}.amount) END",
            );
        });

        it('inlines a dimension expr when the dimension is not a plain column', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm: {
                        ...ordersSemanticModel,
                        dimensions: [
                            {
                                name: 'status',
                                type: 'categorical',
                                expr: "lower(raw_status || '')",
                            },
                        ],
                    },
                },
                metrics: {
                    m: simpleMetric('completed_revenue', 'order_total', {
                        filter: {
                            where_filters: [
                                {
                                    where_sql_template:
                                        "{{ Dimension('order__status') }} = 'completed'",
                                },
                            ],
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.completed_revenue.sql).toBe(
                "CASE WHEN ((lower(raw_status || '')) = 'completed') THEN (${TABLE}.amount) END",
            );
        });

        it('qualifies the model columns inside a complex dimension expr', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm: {
                        ...ordersSemanticModel,
                        dimensions: [
                            {
                                name: 'is_kept',
                                type: 'categorical',
                                expr: "customer_id is not null and state <> 'returned'",
                            },
                        ],
                    },
                },
                metrics: {
                    m: simpleMetric('kept_revenue', 'order_total', {
                        filter: "{{ Dimension('order__is_kept') }}",
                    }),
                },
                modelNamesByUniqueId,
                modelColumnNamesByUniqueId: {
                    'model.jaffle.orders': ['state'],
                },
            });
            expect(result.metricsByModel.orders.kept_revenue.sql).toBe(
                "CASE WHEN ((${TABLE}.customer_id is not null and ${TABLE}.state <> 'returned')) THEN (${TABLE}.amount) END",
            );
        });

        it('skips filters referencing dimensions that do not resolve on the semantic model', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: simpleMetric('eu_revenue', 'order_total', {
                        // `customer` is an entity here but `region` lives on
                        // another semantic model — cross-model filters can't
                        // be translated.
                        filter: {
                            where_filters: [
                                {
                                    where_sql_template:
                                        "{{ Dimension('customer__region') }} = 'EU'",
                                },
                            ],
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders?.eu_revenue).toBeUndefined();
            expect(result.skippedCount).toBe(1);
            expect(result.warnings[0]).toContain('customer__region');
        });

        it('skips filters using template functions other than Dimension()', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: simpleMetric('recent_revenue', 'order_total', {
                        filter: {
                            where_filters: [
                                {
                                    where_sql_template:
                                        "{{ TimeDimension('order__ordered_at', 'day') }} >= '2024-01-01'",
                                },
                            ],
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.skippedCount).toBe(1);
            expect(result.warnings[0]).toContain('template functions');
        });

        it('skips filters in an unrecognised format', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: simpleMetric('weird', 'order_total', {
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        filter: { not_where_filters: true } as any,
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.skippedCount).toBe(1);
            expect(result.warnings[0]).toContain('unrecognised format');
        });
    });

    it('translates sum_boolean measures as a sum over CASE WHEN 1/0', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'is_food',
                            agg: MetricFlowAggregation.SUM_BOOLEAN,
                            expr: 'is_food_order',
                        },
                    ],
                },
            },
            metrics: { m: simpleMetric('food_orders', 'is_food') },
            modelNamesByUniqueId,
        });
        expect(result.metricsByModel.orders.food_orders).toEqual({
            type: MetricType.SUM,
            sql: 'CASE WHEN (${TABLE}.is_food_order) THEN 1 ELSE 0 END',
            label: undefined,
            description: undefined,
        });
        expect(result.skippedCount).toBe(0);
    });

    describe('ratio metrics', () => {
        const ratioMetric = (
            name: string,
            numerator: DbtSemanticMetric['type_params']['numerator'],
            denominator: DbtSemanticMetric['type_params']['denominator'],
            extra: Partial<DbtSemanticMetric> = {},
        ): DbtSemanticMetric => ({
            name,
            unique_id: `metric.jaffle.${name}`,
            type: 'ratio',
            type_params: { numerator, denominator },
            ...extra,
        });

        it('translates a same-model ratio into a number metric over its inputs', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: simpleMetric('orders_count', 'order_count'),
                    m3: ratioMetric(
                        'revenue_per_order',
                        { name: 'revenue' },
                        { name: 'orders_count' },
                        { label: 'Revenue per order' },
                    ),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.revenue_per_order).toEqual({
                type: MetricType.NUMBER,
                sql: '(${revenue} * 1.0) / NULLIF(${orders_count}, 0)',
                label: 'Revenue per order',
                description: undefined,
            });
            expect(result.translatedCount).toBe(4); // 2 simple + create_metric + ratio
            expect(result.skippedCount).toBe(0);
        });

        it('bakes input filters into hidden helper metrics', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('orders_count', 'order_count'),
                    m2: ratioMetric(
                        'completion_rate',
                        {
                            name: 'orders_count',
                            filter: {
                                where_filters: [
                                    {
                                        where_sql_template:
                                            "{{ Dimension('order__status') }} = 'completed'",
                                    },
                                ],
                            },
                        },
                        { name: 'orders_count' },
                    ),
                },
                modelNamesByUniqueId,
            });
            expect(
                result.metricsByModel.orders.completion_rate_numerator,
            ).toEqual({
                type: MetricType.COUNT,
                sql: "CASE WHEN (${TABLE}.status = 'completed') THEN (1) END",
                label: undefined,
                description: undefined,
                hidden: true,
            });
            expect(result.metricsByModel.orders.completion_rate.sql).toBe(
                '(${completion_rate_numerator} * 1.0) / NULLIF(${orders_count}, 0)',
            );
        });

        it('applies a ratio-level filter to both inputs', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: simpleMetric('orders_count', 'order_count'),
                    m3: ratioMetric(
                        'food_revenue_per_order',
                        { name: 'revenue' },
                        { name: 'orders_count' },
                        {
                            filter: {
                                where_filters: [
                                    {
                                        where_sql_template:
                                            "{{ Dimension('order__status') }} = 'completed'",
                                    },
                                ],
                            },
                        },
                    ),
                },
                modelNamesByUniqueId,
            });
            const helpers = result.metricsByModel.orders;
            expect(helpers.food_revenue_per_order_numerator.hidden).toBe(true);
            expect(helpers.food_revenue_per_order_denominator.hidden).toBe(
                true,
            );
            expect(helpers.food_revenue_per_order.sql).toBe(
                '(${food_revenue_per_order_numerator} * 1.0) / NULLIF(${food_revenue_per_order_denominator}, 0)',
            );
        });

        it('skips cross-model ratios with a warning', () => {
            const customersSemanticModel: DbtSemanticModel = {
                ...ordersSemanticModel,
                name: 'customers',
                unique_id: 'semantic_model.jaffle.customers',
                model: "ref('customers')",
                depends_on: { nodes: ['model.jaffle.customers'] },
                measures: [
                    {
                        name: 'customer_count',
                        agg: MetricFlowAggregation.COUNT_DISTINCT,
                        expr: 'customer_id',
                    },
                ],
            };
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm1: ordersSemanticModel,
                    sm2: customersSemanticModel,
                },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: simpleMetric('customers_count', 'customer_count'),
                    m3: ratioMetric(
                        'revenue_per_customer',
                        { name: 'revenue' },
                        { name: 'customers_count' },
                    ),
                },
                modelNamesByUniqueId: {
                    ...modelNamesByUniqueId,
                    'model.jaffle.customers': 'customers',
                },
            });
            expect(
                result.metricsByModel.orders?.revenue_per_customer,
            ).toBeUndefined();
            expect(result.skippedCount).toBe(1);
            expect(result.warnings.join(' ')).toContain('different models');
        });

        it('skips ratios whose inputs were not translated', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: ratioMetric(
                        'broken_ratio',
                        { name: 'revenue' },
                        { name: 'does_not_exist' },
                    ),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders?.broken_ratio).toBeUndefined();
            expect(result.skippedCount).toBe(1);
            expect(result.warnings.join(' ')).toContain('does_not_exist');
        });
    });

    describe('derived metrics', () => {
        it('translates a same-model derived metric, rewriting names and aliases', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: {
                        name: 'double_revenue_per_customer',
                        unique_id: 'metric.jaffle.double_revenue_per_customer',
                        type: 'derived',
                        label: 'Double revenue per customer',
                        type_params: {
                            expr: 'rev * 2 / unique_customers',
                            metrics: [
                                { name: 'revenue', alias: 'rev' },
                                { name: 'unique_customers' },
                            ],
                        },
                    },
                },
                modelNamesByUniqueId,
            });
            expect(
                result.metricsByModel.orders.double_revenue_per_customer,
            ).toEqual({
                type: MetricType.NUMBER,
                sql: '${revenue} * 2 / ${unique_customers}',
                label: 'Double revenue per customer',
                description: undefined,
            });
            expect(result.skippedCount).toBe(0);
        });

        it('bakes input filters into hidden helper metrics named by alias', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: {
                        name: 'completed_share',
                        unique_id: 'metric.jaffle.completed_share',
                        type: 'derived',
                        type_params: {
                            expr: 'completed_rev / revenue',
                            metrics: [
                                {
                                    name: 'revenue',
                                    alias: 'completed_rev',
                                    filter: {
                                        where_filters: [
                                            {
                                                where_sql_template:
                                                    "{{ Dimension('order__status') }} = 'completed'",
                                            },
                                        ],
                                    },
                                },
                                { name: 'revenue' },
                            ],
                        },
                    },
                },
                modelNamesByUniqueId,
            });
            const { orders } = result.metricsByModel;
            expect(orders.completed_share_completed_rev).toEqual({
                type: MetricType.SUM,
                sql: "CASE WHEN (${TABLE}.status = 'completed') THEN (${TABLE}.amount) END",
                label: undefined,
                description: undefined,
                hidden: true,
            });
            expect(orders.completed_share.sql).toBe(
                '${completed_share_completed_rev} / ${revenue}',
            );
        });

        it('skips derived metrics with time-offset inputs', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m1: simpleMetric('revenue', 'order_total'),
                    m2: {
                        name: 'revenue_growth',
                        unique_id: 'metric.jaffle.revenue_growth',
                        type: 'derived',
                        type_params: {
                            expr: '(revenue - revenue_last_month) / revenue_last_month',
                            metrics: [
                                { name: 'revenue' },
                                {
                                    name: 'revenue',
                                    alias: 'revenue_last_month',
                                    offset_window: '1 month',
                                },
                            ],
                        },
                    },
                },
                modelNamesByUniqueId,
            });
            expect(
                result.metricsByModel.orders?.revenue_growth,
            ).toBeUndefined();
            expect(result.skippedCount).toBe(1);
            expect(result.warnings.join(' ')).toContain('offset_window');
        });

        it('resolves chains where a derived metric references a later ratio metric', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    // Deliberately listed before the ratio it references.
                    m1: {
                        name: 'double_aov',
                        unique_id: 'metric.jaffle.double_aov',
                        type: 'derived',
                        type_params: {
                            expr: 'aov * 2',
                            metrics: [{ name: 'aov' }],
                        },
                    },
                    m2: simpleMetric('revenue', 'order_total'),
                    m3: simpleMetric('orders_count', 'order_count'),
                    m4: {
                        name: 'aov',
                        unique_id: 'metric.jaffle.aov',
                        type: 'ratio',
                        type_params: {
                            numerator: { name: 'revenue' },
                            denominator: { name: 'orders_count' },
                        },
                    },
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.double_aov.sql).toBe(
                '${aov} * 2',
            );
            expect(result.skippedCount).toBe(0);
        });
    });

    it('skips percentile measures without a numeric percentile value', () => {
        // Translating without a value would silently compile to the warehouse
        // default (p50) — must skip with a warning instead.
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'p95_total',
                            agg: MetricFlowAggregation.PERCENTILE,
                            expr: 'amount',
                            create_metric: true,
                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                            agg_params: { percentile: 'ninety' as any },
                        },
                    ],
                },
            },
            metrics: {},
            modelNamesByUniqueId,
        });
        expect(result.metricsByModel.orders?.p95_total).toBeUndefined();
        expect(result.skippedCount).toBe(1);
        expect(result.warnings[0]).toContain('numeric agg_params.percentile');
    });

    it('counts malformed metric entries as skipped with a warning', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: { sm: ordersSemanticModel },
            metrics: {
                'metric.jaffle.broken': {
                    name: 'broken',
                    unique_id: 'metric.jaffle.broken',
                    type: 'simple',
                    type_params: null,
                },
                'metric.jaffle.garbage': 'i am not a metric object',
            },
            modelNamesByUniqueId,
        });
        expect(result.skippedCount).toBe(2);
        expect(result.warnings).toEqual([
            expect.stringContaining('"broken": malformed metric definition'),
            expect.stringContaining('malformed metric definition'),
        ]);
    });

    it('does not throw when a semantic model has a non-array measures value', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: {
                sm: {
                    ...ordersSemanticModel,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    measures: 'notanarray' as any,
                },
            },
            metrics: {},
            modelNamesByUniqueId,
        });
        expect(result.translatedCount).toBe(0);
        expect(result.skippedCount).toBe(0);
    });

    it('skips metrics whose semantic model targets a model that is not being deployed', () => {
        const result = translateMetricFlowMetrics({
            semanticModels: { sm: ordersSemanticModel },
            metrics: { m: simpleMetric('revenue', 'order_total') },
            modelNamesByUniqueId: {},
        });
        expect(result.translatedCount).toBe(0);
        expect(result.warnings.join(' ')).toContain('could not resolve');
    });

    // End-to-end: translated metrics must compile into a real Explore metric,
    // mirroring how the CLI merges them into model meta before convertExplores.
    it('produces a metric that compiles through convertExplores', async () => {
        const modelUniqueId = 'model.test.myTable';
        const semanticModel: DbtSemanticModel = {
            name: 'my_table',
            unique_id: 'semantic_model.test.my_table',
            model: "ref('myTable')",
            node_relation: { alias: 'myTable', schema_name: 'mySchema' },
            depends_on: { nodes: [modelUniqueId] },
            measures: [
                {
                    name: 'total_column',
                    agg: MetricFlowAggregation.SUM,
                    expr: 'myColumnName',
                    label: 'Total column',
                },
            ],
        };

        const { metricsByModel, translatedCount } = translateMetricFlowMetrics({
            semanticModels: { [semanticModel.unique_id]: semanticModel },
            metrics: {
                m: simpleMetric('total_revenue', 'total_column', {
                    label: 'Total revenue',
                }),
            },
            modelNamesByUniqueId: { [modelUniqueId]: MOCK_MODEL.name },
        });
        expect(translatedCount).toBe(1);

        const modelWithMetrics: DbtModelNode = {
            ...MOCK_MODEL,
            unique_id: modelUniqueId,
            meta: {
                ...MOCK_MODEL.meta,
                metrics: metricsByModel[MOCK_MODEL.name],
            },
        };

        const explores = await convertExplores(
            [modelWithMetrics],
            false,
            SupportedDbtAdapter.POSTGRES,
            warehouseClientMock,
            { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
        );

        const explore = explores.find(
            (e) => 'name' in e && e.name === MOCK_MODEL.name,
        ) as Explore;
        const metric = explore.tables[MOCK_MODEL.name].metrics.total_revenue;
        expect(metric.fieldType).toBe(FieldType.METRIC);
        expect(metric.type).toBe(MetricType.SUM);
        expect(metric.label).toBe('Total revenue');
        expect(metric.compiledSql).toBe('SUM("myTable".myColumnName)');
    });

    // End-to-end: a translated ratio must compile into a real Explore metric
    // with the referenced input metrics inlined.
    it('produces a ratio metric that compiles through convertExplores', async () => {
        const modelUniqueId = 'model.test.myTable';
        const semanticModel: DbtSemanticModel = {
            name: 'my_table',
            unique_id: 'semantic_model.test.my_table',
            model: "ref('myTable')",
            node_relation: { alias: 'myTable', schema_name: 'mySchema' },
            depends_on: { nodes: [modelUniqueId] },
            measures: [
                {
                    name: 'total_column',
                    agg: MetricFlowAggregation.SUM,
                    expr: 'myColumnName',
                },
                {
                    // The mock warehouse client only compiles SUM/AVG/MAX
                    // aggregates, so the denominator is a sum too.
                    name: 'total_other',
                    agg: MetricFlowAggregation.SUM,
                    expr: 'myOtherColumn',
                },
            ],
        };

        const { metricsByModel, translatedCount } = translateMetricFlowMetrics({
            semanticModels: { [semanticModel.unique_id]: semanticModel },
            metrics: {
                m1: simpleMetric('total_revenue', 'total_column'),
                m2: simpleMetric('order_count', 'total_other'),
                m3: {
                    name: 'revenue_per_order',
                    unique_id: 'metric.test.revenue_per_order',
                    type: 'ratio',
                    label: 'Revenue per order',
                    type_params: {
                        numerator: { name: 'total_revenue' },
                        denominator: { name: 'order_count' },
                    },
                },
            },
            modelNamesByUniqueId: { [modelUniqueId]: MOCK_MODEL.name },
        });
        expect(translatedCount).toBe(3);

        const modelWithMetrics: DbtModelNode = {
            ...MOCK_MODEL,
            unique_id: modelUniqueId,
            meta: {
                ...MOCK_MODEL.meta,
                metrics: metricsByModel[MOCK_MODEL.name],
            },
        };

        const explores = await convertExplores(
            [modelWithMetrics],
            false,
            SupportedDbtAdapter.POSTGRES,
            warehouseClientMock,
            { spotlight: DEFAULT_SPOTLIGHT_CONFIG },
        );

        const explore = explores.find(
            (e) => 'name' in e && e.name === MOCK_MODEL.name,
        ) as Explore;
        const metric =
            explore.tables[MOCK_MODEL.name].metrics.revenue_per_order;
        expect(metric.type).toBe(MetricType.NUMBER);
        expect(metric.compiledSql).toBe(
            '((SUM("myTable".myColumnName)) * 1.0) / NULLIF((SUM("myTable".myOtherColumn)), 0)',
        );
    });

    describe('config.meta', () => {
        it('carries hidden and group_label from a measure config.meta', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm: {
                        ...ordersSemanticModel,
                        measures: [
                            {
                                name: 'clean_claim_count',
                                agg: MetricFlowAggregation.COUNT_DISTINCT,
                                expr: 'claim_id',
                                create_metric: true,
                                config: {
                                    meta: {
                                        hidden: true,
                                        group_label: 'Clean Claim Metrics',
                                    },
                                },
                            },
                        ],
                    },
                },
                metrics: {},
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.clean_claim_count).toEqual({
                type: MetricType.COUNT_DISTINCT,
                sql: '${TABLE}.claim_id',
                label: undefined,
                description: undefined,
                hidden: true,
                group_label: 'Clean Claim Metrics',
            });
        });

        it('carries hidden and group_label from a simple metric config.meta', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: simpleMetric('revenue', 'order_total', {
                        config: {
                            meta: {
                                hidden: true,
                                group_label: 'Claim Metrics',
                            },
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.revenue.hidden).toBe(true);
            expect(result.metricsByModel.orders.revenue.group_label).toBe(
                'Claim Metrics',
            );
        });

        it('lets metric-level meta win over measure-level meta', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm: {
                        ...ordersSemanticModel,
                        measures: [
                            {
                                name: 'order_total',
                                agg: MetricFlowAggregation.SUM,
                                expr: 'amount',
                                config: {
                                    meta: {
                                        hidden: true,
                                        group_label: 'Measure group',
                                    },
                                },
                            },
                        ],
                    },
                },
                metrics: {
                    m: simpleMetric('revenue', 'order_total', {
                        config: {
                            meta: {
                                hidden: false,
                                group_label: 'Metric group',
                            },
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.revenue.hidden).toBe(false);
            expect(result.metricsByModel.orders.revenue.group_label).toBe(
                'Metric group',
            );
        });

        it('falls back to measure meta when the metric has no config.meta', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: {
                    sm: {
                        ...ordersSemanticModel,
                        measures: [
                            {
                                name: 'order_total',
                                agg: MetricFlowAggregation.SUM,
                                expr: 'amount',
                                config: {
                                    meta: { group_label: 'Measure group' },
                                },
                            },
                        ],
                    },
                },
                metrics: { m: simpleMetric('revenue', 'order_total') },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.revenue.group_label).toBe(
                'Measure group',
            );
            expect(result.metricsByModel.orders.revenue.hidden).toBeUndefined();
        });

        it('carries config.meta onto a ratio metric', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    n: simpleMetric('revenue', 'order_total'),
                    d: simpleMetric('orders', 'order_count'),
                    r: {
                        name: 'revenue_per_order',
                        unique_id: 'metric.jaffle.revenue_per_order',
                        type: 'ratio',
                        type_params: {
                            numerator: { name: 'revenue' },
                            denominator: { name: 'orders' },
                        },
                        config: { meta: { group_label: 'Claim Metrics' } },
                    },
                },
                modelNamesByUniqueId,
            });
            expect(
                result.metricsByModel.orders.revenue_per_order.group_label,
            ).toBe('Claim Metrics');
        });

        it('ignores unknown meta keys such as a third-party hex block', () => {
            const result = translateMetricFlowMetrics({
                semanticModels: { sm: ordersSemanticModel },
                metrics: {
                    m: simpleMetric('revenue', 'order_total', {
                        config: {
                            // Real manifests carry third-party keys we ignore.
                            meta: {
                                group_label: 'Claim Metrics',
                                hex: { synced: true },
                                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                            } as any,
                        },
                    }),
                },
                modelNamesByUniqueId,
            });
            expect(result.metricsByModel.orders.revenue).toEqual({
                type: MetricType.SUM,
                sql: '${TABLE}.amount',
                label: undefined,
                description: undefined,
                hidden: undefined,
                group_label: 'Claim Metrics',
            });
        });
    });
});

describe('applyMetricFlowMetricsToModels', () => {
    const ordersModel: DbtModelNode = {
        ...MOCK_MODEL,
        unique_id: 'model.jaffle.orders',
        name: 'orders',
    };
    const buildMeshMetricFixture = (createMetric = false) => {
        const models = ['analytics', 'finance'].map<DbtModelNode>(
            (packageName) => ({
                ...ordersModel,
                unique_id: `model.${packageName}.orders`,
                package_name: packageName,
                relation_name: `${packageName}.orders`,
                meta: {},
            }),
        );
        const semanticModels = Object.fromEntries(
            models.map((model) => {
                const packageName = model.package_name!;
                const semanticModel: DbtSemanticModel = {
                    ...ordersSemanticModel,
                    unique_id: `semantic_model.${packageName}.orders`,
                    package_name: packageName,
                    depends_on: { nodes: [model.unique_id] },
                    measures: [
                        {
                            name: 'revenue',
                            agg: MetricFlowAggregation.SUM,
                            expr: `${packageName}_amount`,
                            create_metric: createMetric,
                        },
                    ],
                };
                return [semanticModel.unique_id, semanticModel];
            }),
        );
        return { models, semanticModels };
    };

    it('is a no-op when the manifest has no semantic models', () => {
        const result = applyMetricFlowMetricsToModels([ordersModel], {
            metrics: {},
        });
        expect(result).toEqual({
            models: [ordersModel],
            warnings: [],
            translatedCount: 0,
            skippedCount: 0,
            error: null,
        });
    });

    it("qualifies the dbt model's documented columns inside a complex expr", () => {
        const result = applyMetricFlowMetricsToModels([ordersModel], {
            semantic_models: {
                sm: {
                    ...ordersSemanticModel,
                    measures: [
                        {
                            name: 'doubled',
                            agg: MetricFlowAggregation.SUM,
                            expr: 'myColumnName * 2',
                            create_metric: true,
                        },
                    ],
                },
            },
            metrics: {},
        });
        expect(result.models[0].meta.metrics?.doubled.sql).toBe(
            '${TABLE}.myColumnName * 2',
        );
    });

    it('merges translated metrics into model meta, YAML metrics winning on collision', () => {
        const modelWithYamlMetric: DbtModelNode = {
            ...ordersModel,
            meta: {
                metrics: {
                    revenue: { type: MetricType.MAX, sql: 'yaml_wins' },
                },
            },
        };
        const result = applyMetricFlowMetricsToModels([modelWithYamlMetric], {
            semantic_models: {
                [ordersSemanticModel.unique_id]: ordersSemanticModel,
            },
            metrics: {
                'metric.jaffle.revenue': simpleMetric('revenue', 'order_total'),
                'metric.jaffle.order_count': simpleMetric(
                    'order_count',
                    'order_count',
                ),
            },
        });

        expect(result.error).toBeNull();
        // revenue + order_count + create_metric measure (unique_customers)
        expect(result.translatedCount).toBe(3);
        const { metrics } = result.models[0].meta;
        // YAML-defined metric wins over the translated one
        expect(metrics?.revenue).toEqual({
            type: MetricType.MAX,
            sql: 'yaml_wins',
        });
        expect(metrics?.order_count).toMatchObject({
            type: MetricType.COUNT,
        });
        expect(metrics?.unique_customers).toMatchObject({
            type: MetricType.COUNT_DISTINCT,
        });
    });

    it('keeps same-named Mesh metrics associated with their package model', () => {
        const { models, semanticModels } = buildMeshMetricFixture();

        const result = applyMetricFlowMetricsToModels(models, {
            semantic_models: semanticModels,
            metrics: {
                'metric.analytics.revenue': {
                    name: 'revenue',
                    unique_id: 'metric.analytics.revenue',
                    package_name: 'analytics',
                    type: 'simple',
                    type_params: { measure: { name: 'revenue' } },
                },
                'metric.finance.revenue': {
                    name: 'revenue',
                    unique_id: 'metric.finance.revenue',
                    package_name: 'finance',
                    type: 'simple',
                    type_params: { measure: { name: 'revenue' } },
                },
            },
        });

        expect(result.error).toBeNull();
        expect(result.models[0].meta.metrics).toEqual({
            analytics__revenue: expect.objectContaining({
                sql: '${TABLE}.analytics_amount',
            }),
        });
        expect(result.models[1].meta.metrics).toEqual({
            finance__revenue: expect.objectContaining({
                sql: '${TABLE}.finance_amount',
            }),
        });
    });

    it('uses the supplied model names while keeping metric qualification independent', () => {
        const { models, semanticModels } = buildMeshMetricFixture(true);
        models.push({
            ...models[0],
            name: 'finance__orders',
            unique_id: 'model.analytics.finance__orders',
        });
        const result = applyMetricFlowMetricsToModels(
            models,
            { semantic_models: semanticModels, metrics: {} },
            new Map([
                [models[0].unique_id, 'orders'],
                [models[1].unique_id, 'billing__orders'],
                [models[2].unique_id, 'finance__orders'],
            ]),
        );
        expect(result.error).toBeNull();
        expect(result.models[0].meta.metrics).toMatchObject({
            analytics__revenue: { sql: '${TABLE}.analytics_amount' },
        });
        expect(result.models[1].meta.metrics).toMatchObject({
            finance__revenue: { sql: '${TABLE}.finance_amount' },
        });
    });

    it('translates metrics attached to a qualified versioned model', () => {
        const { models, semanticModels } = buildMeshMetricFixture(true);
        const versionedModels = models.flatMap((model) =>
            [1, 2].map((version) => ({
                ...model,
                unique_id: `${model.unique_id}.v${version}`,
                version,
                latest_version: 2,
            })),
        );
        const result = applyMetricFlowMetricsToModels(versionedModels, {
            semantic_models: Object.fromEntries(
                Object.entries(semanticModels).map(([key, semanticModel]) => [
                    key,
                    {
                        ...semanticModel,
                        depends_on: {
                            nodes: [
                                `model.${semanticModel.package_name}.orders.v2`,
                            ],
                        },
                    },
                ]),
            ),
            metrics: {},
        });

        expect(result.error).toBeNull();
        expect(result.models[0].meta.metrics).toEqual(
            result.models[1].meta.metrics,
        );
        expect(result.models[2].meta.metrics).toEqual(
            result.models[3].meta.metrics,
        );
        expect(result.models[1].meta.metrics).toEqual({
            analytics__revenue: expect.objectContaining({
                sql: '${TABLE}.analytics_amount',
            }),
        });
        expect(result.models[3].meta.metrics).toEqual({
            finance__revenue: expect.objectContaining({
                sql: '${TABLE}.finance_amount',
            }),
        });
    });

    it('qualifies create_metric measures and resolves derived inputs package-locally', () => {
        const { models, semanticModels } = buildMeshMetricFixture(true);
        const result = applyMetricFlowMetricsToModels(models, {
            semantic_models: semanticModels,
            metrics: {
                'metric.analytics.double_revenue': {
                    name: 'double_revenue',
                    unique_id: 'metric.analytics.double_revenue',
                    package_name: 'analytics',
                    type: 'derived',
                    type_params: {
                        expr: 'revenue * 2',
                        metrics: [{ name: 'revenue' }],
                    },
                },
            },
        });

        expect(result.error).toBeNull();
        expect(result.models[0].meta.metrics).toMatchObject({
            analytics__revenue: { sql: '${TABLE}.analytics_amount' },
            double_revenue: { sql: '${analytics__revenue} * 2' },
        });
        expect(result.models[1].meta.metrics).toEqual({
            finance__revenue: expect.objectContaining({
                sql: '${TABLE}.finance_amount',
            }),
        });
    });

    it("does not let one package's explicit metric suppress another package's create_metric measure", () => {
        const { models, semanticModels } = buildMeshMetricFixture(true);
        const result = applyMetricFlowMetricsToModels(models, {
            semantic_models: semanticModels,
            metrics: {
                'metric.analytics.revenue': {
                    name: 'revenue',
                    unique_id: 'metric.analytics.revenue',
                    package_name: 'analytics',
                    type: 'simple',
                    type_params: { measure: { name: 'revenue' } },
                },
            },
        });

        expect(result.error).toBeNull();
        expect(result.models[0].meta.metrics?.analytics__revenue).toMatchObject(
            {
                sql: '${TABLE}.analytics_amount',
            },
        );
        expect(result.models[1].meta.metrics?.finance__revenue).toMatchObject({
            sql: '${TABLE}.finance_amount',
        });
    });

    it('resolves filtered create_metric inputs within the parent metric package', () => {
        const { models, semanticModels } = buildMeshMetricFixture(true);
        const result = applyMetricFlowMetricsToModels(models, {
            semantic_models: semanticModels,
            metrics: {
                'metric.analytics.filtered_revenue': {
                    name: 'filtered_revenue',
                    unique_id: 'metric.analytics.filtered_revenue',
                    package_name: 'analytics',
                    type: 'derived',
                    type_params: {
                        expr: 'revenue',
                        metrics: [{ name: 'revenue', filter: '1 = 1' }],
                    },
                },
            },
        });

        expect(result.error).toBeNull();
        expect(
            result.models[0].meta.metrics?.filtered_revenue_revenue,
        ).toMatchObject({
            sql: 'CASE WHEN (1 = 1) THEN (${TABLE}.analytics_amount) END',
            hidden: true,
        });
        expect(result.models[0].meta.metrics?.filtered_revenue).toMatchObject({
            sql: '${filtered_revenue_revenue}',
        });
        expect(result.models[1].meta.metrics).not.toHaveProperty(
            'filtered_revenue',
        );
    });

    it('returns models untouched with error set when translation crashes', () => {
        const result = applyMetricFlowMetricsToModels([ordersModel], {
            // A null semantic model crashes the translator's indexing pass
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            semantic_models: { sm: null as any },
            metrics: {},
        });
        expect(result.models).toEqual([ordersModel]);
        expect(result.translatedCount).toBe(0);
        expect(result.error).not.toBeNull();
    });
});
