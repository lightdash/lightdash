import {
    Compact,
    CustomFormatType,
    CustomDimensionType,
    DimensionType,
    FieldType,
    FilterOperator,
    MetricType,
    NumberSeparator,
    TimeFrames,
    formatItemValue,
    type Dimension,
    type Metric,
    type AdditionalMetric,
    type CustomSqlDimension,
    type Explore,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    buildNewAdditionalMetric,
    getCustomMetricLabelError,
    getDuplicateCustomMetricName,
    getCustomMetricSourceDimension,
    getFilterRulesFromMetricBaseFilters,
    getFormatFromBaseField,
    getInheritedCustomMetricFormat,
    prepareCustomMetricData,
} from '.';

const usdDimension: Dimension = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.NUMBER,
    name: 'amount',
    label: 'Amount',
    table: 'orders',
    tableLabel: 'Orders',
    sql: '${TABLE}.amount',
    hidden: false,
    format: 'usd',
    round: 2,
};

const baseMetric: Metric = {
    fieldType: FieldType.METRIC,
    type: MetricType.SUM,
    name: 'total_revenue',
    label: 'Total revenue',
    table: 'orders',
    tableLabel: 'Orders',
    sql: '${TABLE}.revenue',
    hidden: false,
    filters: [
        {
            id: 'yaml-filter-id',
            target: { fieldRef: 'status' },
            operator: FilterOperator.EQUALS,
            values: ['completed'],
        },
        {
            id: 'yaml-filter-id-2',
            target: { fieldRef: 'customers.country' },
            operator: FilterOperator.EQUALS,
            values: ['GB'],
        },
    ],
};

describe('getFilterRulesFromMetricBaseFilters', () => {
    it('qualifies bare fieldRefs with the metric table and derives fieldIds', () => {
        const rules = getFilterRulesFromMetricBaseFilters(baseMetric);

        expect(rules).toHaveLength(2);
        expect(rules[0].target).toEqual({
            fieldRef: 'orders.status',
            fieldId: 'orders_status',
        });
        expect(rules[1].target).toEqual({
            fieldRef: 'customers.country',
            fieldId: 'customers_country',
        });
    });

    it('assigns fresh rule ids so clones do not share ids with the base metric', () => {
        const rules = getFilterRulesFromMetricBaseFilters(baseMetric);

        expect(rules[0].id).not.toBe('yaml-filter-id');
        expect(rules[1].id).not.toBe('yaml-filter-id-2');
    });

    it('returns an empty list for metrics without filters', () => {
        expect(
            getFilterRulesFromMetricBaseFilters({
                ...baseMetric,
                filters: undefined,
            }),
        ).toEqual([]);
    });
});

describe('getFormatFromBaseField', () => {
    it('keeps a format expression as a custom format', () => {
        expect(
            getFormatFromBaseField({ ...baseMetric, format: '#,##0.0' }),
        ).toEqual({ type: CustomFormatType.CUSTOM, custom: '#,##0.0' });
    });

    it('converts a compact-only legacy format', () => {
        expect(
            getFormatFromBaseField({
                ...baseMetric,
                compact: Compact.THOUSANDS,
            }),
        ).toEqual({
            type: CustomFormatType.NUMBER,
            compact: Compact.THOUSANDS,
            round: undefined,
        });
    });

    it('carries the field-level separator alongside a legacy format', () => {
        expect(
            getFormatFromBaseField({
                ...baseMetric,
                format: 'usd',
                round: 2,
                separator: NumberSeparator.COMMA_PERIOD,
            }),
        ).toEqual({
            type: CustomFormatType.CURRENCY,
            currency: 'USD',
            round: 2,
            compact: undefined,
            separator: NumberSeparator.COMMA_PERIOD,
        });
    });

    it('carries the field-level separator alongside structured formatOptions', () => {
        expect(
            getFormatFromBaseField({
                ...baseMetric,
                formatOptions: { type: CustomFormatType.NUMBER, round: 1 },
                separator: NumberSeparator.PERIOD_COMMA,
            }),
        ).toEqual({
            type: CustomFormatType.NUMBER,
            round: 1,
            separator: NumberSeparator.PERIOD_COMMA,
        });
    });

    it('converts a separator-only metric', () => {
        expect(
            getFormatFromBaseField({
                ...baseMetric,
                separator: NumberSeparator.SPACE_PERIOD,
            }),
        ).toEqual({
            type: CustomFormatType.NUMBER,
            round: undefined,
            compact: undefined,
            separator: NumberSeparator.SPACE_PERIOD,
        });
    });

    it('returns undefined when the base metric has no formatting', () => {
        expect(getFormatFromBaseField(baseMetric)).toBeUndefined();
    });
});

describe('prepareCustomMetricData from an explore metric', () => {
    it('clones sql and type and derives the name from the base metric name', () => {
        const data = prepareCustomMetricData({
            item: baseMetric,
            type: baseMetric.type,
            customMetricLabel: 'Copy of Total revenue',
            customMetricFiltersWithIds:
                getFilterRulesFromMetricBaseFilters(baseMetric),
            isEditingCustomMetric: false,
        });

        expect(data).toEqual(
            expect.objectContaining({
                table: 'orders',
                sql: '${TABLE}.revenue',
                type: MetricType.SUM,
                label: 'Copy of Total revenue',
                name: 'total_revenue_copy_of_total_revenue',
                description: expect.stringContaining('Sum of Total revenue'),
            }),
        );
        expect(data.filters).toHaveLength(2);
        expect(data.filters?.[0].target).toEqual({
            fieldRef: 'orders.status',
        });
    });

    it('keeps date formatting when cloning a MIN-of-timestamp metric', () => {
        const data = prepareCustomMetricData({
            item: {
                ...baseMetric,
                name: 'date_of_first_order',
                label: 'Date of first order',
                type: MetricType.MIN,
                sql: '${TABLE}.created',
                filters: undefined,
                baseDimensionType: DimensionType.TIMESTAMP,
                baseDimensionTimeInterval: TimeFrames.DAY,
            },
            type: MetricType.MIN,
            customMetricLabel: 'Copy of Date of first order',
            customMetricFiltersWithIds: [],
            isEditingCustomMetric: false,
        });

        expect(data.formatOptions).toEqual({
            type: CustomFormatType.TIMESTAMP,
            timeInterval: TimeFrames.DAY,
        });
    });

    it('keeps the name when renaming a clone', () => {
        const data = prepareCustomMetricData({
            item: {
                table: 'orders',
                name: 'total_revenue_copy_of_total_revenue',
                label: 'Copy of Total revenue',
                type: MetricType.SUM,
                sql: '${TABLE}.revenue',
                baseMetricName: 'total_revenue',
            },
            type: MetricType.SUM,
            customMetricLabel: 'Revenue Gb',
            customMetricFiltersWithIds: [],
            isEditingCustomMetric: true,
        });

        expect(data.name).toBe('total_revenue_copy_of_total_revenue');
    });
});

describe('getInheritedCustomMetricFormat', () => {
    it('carries a numeric dimension format into value-preserving aggregations', () => {
        [
            MetricType.SUM,
            MetricType.AVERAGE,
            MetricType.MIN,
            MetricType.MAX,
            MetricType.MEDIAN,
            MetricType.PERCENTILE,
        ].forEach((type) => {
            expect(getInheritedCustomMetricFormat(usdDimension, type)).toEqual({
                type: CustomFormatType.CURRENCY,
                currency: 'USD',
                round: 2,
                compact: undefined,
            });
        });
    });

    it('does not carry a dimension format into counts', () => {
        expect(
            getInheritedCustomMetricFormat(usdDimension, MetricType.COUNT),
        ).toBeUndefined();
        expect(
            getInheritedCustomMetricFormat(
                usdDimension,
                MetricType.COUNT_DISTINCT,
            ),
        ).toBeUndefined();
    });

    it('ignores non-numeric dimension formats', () => {
        expect(
            getInheritedCustomMetricFormat(
                {
                    ...usdDimension,
                    type: DimensionType.DATE,
                    format: 'dd mmmm yyyy',
                },
                MetricType.MAX,
            ),
        ).toBeUndefined();
    });

    it('always carries a metric format into its clone', () => {
        expect(
            getInheritedCustomMetricFormat(
                {
                    ...baseMetric,
                    type: MetricType.COUNT,
                    compact: Compact.THOUSANDS,
                },
                MetricType.COUNT,
            ),
        ).toEqual({
            type: CustomFormatType.NUMBER,
            compact: Compact.THOUSANDS,
            round: undefined,
        });
    });

    it('prefers a chart-level format override to the dimension format', () => {
        expect(
            getInheritedCustomMetricFormat(usdDimension, MetricType.SUM, {
                type: CustomFormatType.PERCENT,
                round: 1,
            }),
        ).toEqual({
            type: CustomFormatType.PERCENT,
            round: 1,
        });
    });
});

describe('buildNewAdditionalMetric', () => {
    it('renders a sum of a usd dimension as currency', () => {
        const metric = buildNewAdditionalMetric({
            item: usdDimension,
            type: MetricType.SUM,
            customMetricLabel: 'Sum of Amount',
            customMetricFiltersWithIds: [],
            formatOptions: getInheritedCustomMetricFormat(
                usdDimension,
                MetricType.SUM,
            ),
        });

        expect(metric.baseDimensionName).toBe('amount');
        expect(metric.sql).toBe('${orders.amount}');
        expect(metric.name).toBe('amount_sum_of_amount');
        expect(formatItemValue(metric, 2397)).toMatch(/^(?:US)?\$2,397\.00$/);
    });

    it('a default format would have hidden the dimension currency', () => {
        const metric = buildNewAdditionalMetric({
            item: usdDimension,
            type: MetricType.SUM,
            customMetricLabel: 'Sum of Amount',
            customMetricFiltersWithIds: [],
            formatOptions: { type: CustomFormatType.DEFAULT },
        });

        expect(formatItemValue(metric, 2397)).toBe('2,397');
    });

    it('references the base metric when cloning a metric', () => {
        const metric = buildNewAdditionalMetric({
            item: baseMetric,
            type: baseMetric.type,
            customMetricLabel: 'Copy of Total revenue',
            customMetricFiltersWithIds: [],
        });
        expect(metric.baseMetricName).toBe('total_revenue');
        expect(metric.baseDimensionName).toBeUndefined();
        expect(metric.sql).toBe(baseMetric.sql);
    });

    const customDimension: CustomSqlDimension = {
        id: 'adjusted_amount',
        name: 'Adjusted amount',
        table: 'orders',
        type: CustomDimensionType.SQL,
        dimensionType: DimensionType.NUMBER,
        sql: '${orders.amount} * 2',
    };

    it('references a custom SQL dimension without treating it as a model dimension', () => {
        const metric = buildNewAdditionalMetric({
            item: customDimension,
            type: MetricType.SUM,
            customMetricLabel: 'Adjusted total',
            customMetricFiltersWithIds: [],
        });
        expect(metric.sql).toBe('${orders.adjusted_amount}');
        expect(metric.baseDimensionName).toBeUndefined();
    });

    it('preserves both legacy SQL and references when editing a metric', () => {
        for (const sql of [
            '${orders.amount} * 2',
            '${orders.adjusted_amount}',
        ]) {
            const metric = {
                name: 'adjusted_total',
                table: 'orders',
                type: MetricType.SUM,
                sql,
            };
            expect(
                prepareCustomMetricData({
                    item: metric,
                    type: MetricType.SUM,
                    customMetricLabel: 'Renamed total',
                    customMetricFiltersWithIds: [],
                    isEditingCustomMetric: true,
                }).sql,
            ).toBe(sql);
        }
    });

    it('keeps the ID of a long-named metric when editing or renaming it', () => {
        const metric = {
            name: 'adjusted_total_1700000000000',
            label: 'Adjusted total for orders placed through the mobile application',
            table: 'orders',
            type: MetricType.SUM,
            sql: '${orders.amount}',
        };
        const getEditedName = (customMetricLabel: string) =>
            prepareCustomMetricData({
                item: metric,
                type: MetricType.SUM,
                customMetricLabel,
                customMetricFiltersWithIds: [],
                isEditingCustomMetric: true,
            }).name;
        expect(getEditedName(metric.label)).toBe(metric.name);
        expect(getEditedName(`${metric.label} v2`)).toBe(metric.name);
    });

    it('rejects creating a metric from a custom dimension shadowed by a model dimension', () => {
        expect(
            getCustomMetricLabelError({
                label: 'Adjusted total',
                item: { ...customDimension, id: 'amount' },
                isEditing: false,
                additionalMetrics: [],
                exploreData: {
                    tables: {
                        orders: { dimensions: { amount: usdDimension } },
                    },
                } as unknown as Explore,
            }),
        ).toContain('matches a model dimension');
    });

    describe('after renaming "Revenue" to "Sales"', () => {
        const create = (
            customMetricLabel: string,
            additionalMetrics: AdditionalMetric[],
        ) =>
            buildNewAdditionalMetric({
                item: usdDimension,
                type: MetricType.SUM,
                customMetricLabel,
                customMetricFiltersWithIds: [],
                additionalMetrics,
            });
        const renamed = { ...create('Revenue', []), label: 'Sales' };
        const getError = (label: string) =>
            getCustomMetricLabelError({
                label,
                item: usdDimension,
                isEditing: false,
                exploreData: undefined,
                additionalMetrics: [renamed],
            });

        it('allows a new "Revenue" and gives it its own ID', () => {
            expect(getError('Revenue')).toBeNull();
            expect(create('Revenue', [renamed]).name).not.toBe(renamed.name);
        });

        it('rejects a new "Sales"', () => {
            expect(getError('Sales')).toContain('label already exists');
        });
    });

    it('gives a metric a new ID on rename when its ID matches a model metric', () => {
        const metric = {
            name: 'amount_revenue',
            label: 'Revenue',
            table: 'orders',
            type: MetricType.SUM,
            sql: '${orders.amount}',
            baseDimensionName: 'amount',
        };
        const exploreData = {
            tables: {
                orders: {
                    metrics: {
                        amount_revenue: { ...baseMetric, ...metric },
                    },
                },
            },
        } as unknown as Explore;
        const getError = (label: string) =>
            getCustomMetricLabelError({
                label,
                item: metric,
                isEditing: true,
                exploreData,
                additionalMetrics: [metric],
            });
        expect(getError('Revenue')).toContain('ID already exists');
        expect(getError('Sales')).toBeNull();
        expect(
            prepareCustomMetricData({
                item: metric,
                type: MetricType.SUM,
                customMetricLabel: 'Sales',
                customMetricFiltersWithIds: [],
                isEditingCustomMetric: true,
                exploreData: {
                    tables: {
                        orders: {
                            ...exploreData.tables.orders,
                            label: 'Orders',
                        },
                    },
                } as unknown as Explore,
                additionalMetrics: [metric],
            }).name,
        ).toBe('amount_sales');
    });
});

describe('getDuplicateCustomMetricName', () => {
    const duplicate = (name: string) =>
        getDuplicateCustomMetricName(
            { name, table: 'orders', type: MetricType.SUM, sql: '' },
            '0c11c9e2-3e5e-45cf-8000-000000000000',
        );

    it('replaces the suffix of a short name that is already a duplicate', () => {
        expect(duplicate('amount_revenue')).toBe(
            'amount_revenue_8id9_0c11c9e23e5e45cf',
        );
        expect(duplicate('amount_revenue_8id9_aaaaaaaaaaaaaaaa')).toBe(
            'amount_revenue_8id9_0c11c9e23e5e45cf',
        );
    });

    it('keeps the ID of a long-named duplicate within 63 characters', () => {
        const name = duplicate('amount_'.repeat(10));
        expect(`orders_${name}`).toHaveLength(63);
        expect(name).toMatch(/_8id9_0c11c9e23e5e45cf$/);
    });
});

describe('getCustomMetricSourceDimension', () => {
    const dimension: CustomSqlDimension = {
        id: 'adjusted_amount',
        name: 'Adjusted amount',
        table: 'orders',
        type: CustomDimensionType.SQL,
        dimensionType: DimensionType.NUMBER,
        sql: '${orders.amount} * 2',
    };

    it('resolves the source during creation and after saving a formatted metric', () => {
        expect(getCustomMetricSourceDimension(dimension, [])).toBe(dimension);
        const metric = buildNewAdditionalMetric({
            item: dimension,
            type: MetricType.SUM,
            customMetricLabel: 'Adjusted total',
            customMetricFiltersWithIds: [],
            formatOptions: { type: CustomFormatType.CURRENCY, currency: 'USD' },
        });
        expect(getCustomMetricSourceDimension(metric, [dimension])).toBe(
            dimension,
        );
        expect(formatItemValue(metric, 123)).toContain('$');
        expect(getCustomMetricSourceDimension(metric, [])).toBeUndefined();
        expect(
            getCustomMetricSourceDimension(metric, [
                { ...dimension, table: 'other' },
            ]),
        ).toBeUndefined();
    });

    it('preserves percentage formatting when editing a custom dimension metric', () => {
        const metric = buildNewAdditionalMetric({
            item: dimension,
            type: MetricType.AVERAGE,
            customMetricLabel: 'Adjusted average',
            customMetricFiltersWithIds: [],
            formatOptions: { type: CustomFormatType.PERCENT },
        });
        const editedMetric = prepareCustomMetricData({
            item: metric,
            type: MetricType.AVERAGE,
            customMetricLabel: 'Edited average',
            customMetricFiltersWithIds: [],
            isEditingCustomMetric: true,
            formatOptions: metric.formatOptions,
        });
        expect(getCustomMetricSourceDimension(editedMetric, [dimension])).toBe(
            dimension,
        );
        expect(formatItemValue(editedMetric, 0.5)).toContain('50%');
    });

    it('does not treat model dimensions or cloned metrics as custom dimension sources', () => {
        expect(
            getCustomMetricSourceDimension(usdDimension, [dimension]),
        ).toBeUndefined();
        expect(
            getCustomMetricSourceDimension(baseMetric, [dimension]),
        ).toBeUndefined();
        expect(
            getCustomMetricSourceDimension(undefined, [dimension]),
        ).toBeUndefined();
    });
});
