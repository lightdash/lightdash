import { getFieldsFromMetricQuery } from '../index';
import { CustomFormatType, isField, NumberSeparator } from '../types/field';
import { FilterOperator, UnitOfTime } from '../types/filter';
import { type ParametersValuesMap } from '../types/parameters';
import {
    compareMetricAndCustomMetric,
    getDimensionsWithValidParameters,
} from './fields';
import {
    customMetric,
    emptyExplore,
    emptyMetricQuery,
    explore,
    exploreWithJoinedTables,
    metric,
    metricFilterRule,
    metricQuery,
} from './fields.mock';

describe('getFieldsFromMetricQuery', () => {
    test('should return all valid fields', async () => {
        const result = getFieldsFromMetricQuery(metricQuery, explore);
        expect(Object.keys(result)).toEqual([
            'table1_dim1',
            'custom_dimension_1',
            'table1_metric1',
            'table1_additional_metric_1',
            'calc2',
        ]);

        // Check a few types of items
        expect(isField(result.table1_metric1)).toEqual(true);

        expect(
            isField(result.table1_metric1) && result.table1_metric1.fieldType,
        ).toEqual('metric');
        expect(
            isField(result.table1_metric1) && result.table1_metric1.type,
        ).toEqual('average');
    });

    test('should test with empty explore', async () => {
        // With an empty explore, we can't get dimensions or metrics, but we still return table calculations and custom dimensions
        const result = getFieldsFromMetricQuery(metricQuery, emptyExplore);
        expect(Object.keys(result)).toEqual(['custom_dimension_1', 'calc2']);
    });

    test('should test with empty metric query', async () => {
        const result = getFieldsFromMetricQuery(emptyMetricQuery, explore);
        expect(Object.keys(result)).toEqual([]);
    });

    test('should not return custom metric or dimensions if not selected', async () => {
        const result = getFieldsFromMetricQuery(
            {
                ...metricQuery,
                dimensions: ['table1_dim1', 'table2_dim2'],
                metrics: ['table1_metric1', 'table2_metric2'],
            },
            explore,
        );
        expect(Object.keys(result)).toEqual([
            'table1_dim1',
            'table1_metric1',
            'calc2',
            // 'custom_dimension_1',
            // 'table1_additional_metric_1',
        ]);
    });
});

describe('compareMetricAndCustomMetric', () => {
    test('should return exact match for simple custom metric', async () => {
        const result = compareMetricAndCustomMetric({
            customMetric,
            metric,
        });
        expect(result.isExactMatch).toEqual(true);
        expect(result.isSuggestedMatch).toEqual(true);
    });
    const mismatchButSuggestCases = [
        ['name', 'diff_name'],
        ['label', 'diff label'],
    ];
    test.each(mismatchButSuggestCases)(
        'should not match but suggest when %s has different value',
        (key, value) => {
            const result = compareMetricAndCustomMetric({
                customMetric: {
                    ...customMetric,
                    [key]: value,
                },
                metric,
            });
            expect(result.isExactMatch).toEqual(false);
            expect(result.isSuggestedMatch).toEqual(true);
        },
    );
    const mismatchCases = [
        ['sql', 'diff_sql'],
        ['baseDimensionName', 'diff_baseDimensionName'],
        ['table', 'diff_table'],
        ['type', 'max'],
    ];
    test.each(mismatchCases)(
        'should not match or suggest when %s has different value',
        (key, value) => {
            const result = compareMetricAndCustomMetric({
                customMetric: {
                    ...customMetric,
                    [key]: value,
                },
                metric,
            });
            expect(result.isExactMatch).toEqual(false);
            expect(result.isSuggestedMatch).toEqual(false);
        },
    );

    test('should return exact match when comparing format expression with format object', async () => {
        const result = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                formatOptions: {
                    type: CustomFormatType.CURRENCY,
                    currency: 'JPY',
                    round: 3,
                    separator: NumberSeparator.COMMA_PERIOD,
                },
            },
            metric: {
                ...metric,
                format: '[$¥]#,##0.000',
            },
        });
        expect(result.isExactMatch).toEqual(true);
        expect(result.isSuggestedMatch).toEqual(true);
    });

    test('should return exact match with multiple filters', async () => {
        const result = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [
                    metricFilterRule(),
                    metricFilterRule({
                        fieldRef: 'b_dim2',
                        values: ['2', '4'],
                        operator: FilterOperator.IN_BETWEEN,
                    }),
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_PAST,
                        settings: {
                            unitOfTime: UnitOfTime.years,
                        },
                    }),
                ],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule(),
                    metricFilterRule({
                        fieldRef: 'b_dim2',
                        values: ['2', '4'],
                        operator: FilterOperator.IN_BETWEEN,
                    }),
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_PAST,
                        settings: {
                            unitOfTime: UnitOfTime.years,
                        },
                    }),
                ],
            },
        });
        expect(result.isExactMatch).toEqual(true);
        expect(result.isSuggestedMatch).toEqual(true);
    });

    test('should not match or suggest when filter has different value', async () => {
        // Different filters length
        const result = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [metricFilterRule(), metricFilterRule()],
            },
            metric: {
                ...metric,
                filters: [metricFilterRule()],
            },
        });
        expect(result.isExactMatch).toEqual(false);
        expect(result.isSuggestedMatch).toEqual(false);

        // Different operator
        const result2 = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [metricFilterRule()],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.NOT_EQUALS,
                    }),
                ],
            },
        });
        expect(result2.isExactMatch).toEqual(false);
        expect(result2.isSuggestedMatch).toEqual(false);

        // Different values
        const result3 = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [metricFilterRule()],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        values: ['2'],
                    }),
                ],
            },
        });
        expect(result3.isExactMatch).toEqual(false);
        expect(result3.isSuggestedMatch).toEqual(false);

        // Different fieldRef
        const result4 = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [metricFilterRule()],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        fieldRef: 'b_dim2',
                    }),
                ],
            },
        });
        expect(result4.isExactMatch).toEqual(false);
        expect(result4.isSuggestedMatch).toEqual(false);

        // Different unit of time
        const result5 = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_PAST,
                        settings: {
                            unitOfTime: UnitOfTime.days,
                        },
                    }),
                ],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_PAST,
                        settings: {
                            unitOfTime: UnitOfTime.years,
                            completed: true,
                        },
                    }),
                ],
            },
        });
        expect(result5.isExactMatch).toEqual(false);
        expect(result5.isSuggestedMatch).toEqual(false);

        // Different filter types (one time filter, one not)
        const result6 = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_PAST,
                        settings: {
                            unitOfTime: UnitOfTime.days,
                        },
                    }),
                ],
            },
            metric: {
                ...metric,
                filters: [metricFilterRule()],
            },
        });
        expect(result6.isExactMatch).toEqual(false);
        expect(result6.isSuggestedMatch).toEqual(false);
    });

    test('should not match a month-to-date custom metric with a whole-month metric', async () => {
        const result = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_CURRENT,
                        settings: {
                            unitOfTime: UnitOfTime.months,
                            toDate: true,
                        },
                    }),
                ],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_CURRENT,
                        settings: { unitOfTime: UnitOfTime.months },
                    }),
                ],
            },
        });
        expect(result.isExactMatch).toEqual(false);
        expect(result.isSuggestedMatch).toEqual(false);

        const excludingToday = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_CURRENT,
                        settings: {
                            unitOfTime: UnitOfTime.months,
                            toDate: true,
                            excludeToday: true,
                        },
                    }),
                ],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_CURRENT,
                        settings: {
                            unitOfTime: UnitOfTime.months,
                            toDate: true,
                        },
                    }),
                ],
            },
        });
        expect(excludingToday.isExactMatch).toEqual(false);

        const same = compareMetricAndCustomMetric({
            customMetric: {
                ...customMetric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_CURRENT,
                        settings: {
                            unitOfTime: UnitOfTime.months,
                            toDate: true,
                        },
                    }),
                ],
            },
            metric: {
                ...metric,
                filters: [
                    metricFilterRule({
                        operator: FilterOperator.IN_THE_CURRENT,
                        settings: {
                            unitOfTime: UnitOfTime.months,
                            toDate: true,
                        },
                    }),
                ],
            },
        });
        expect(same.isExactMatch).toEqual(true);
    });
});

describe('getDimensionsWithValidParameters', () => {
    test('should return base table dimensions before joined table dimensions', () => {
        const result = getDimensionsWithValidParameters(
            exploreWithJoinedTables,
            {},
        );

        // Should have 4 dimensions total (2 from base, 2 from joined)
        expect(result).toHaveLength(4);

        // Get dimension names in order
        const dimensionNames = result.map((d) => d.name);

        // Base table dimensions (base_dim1, base_dim2) should come before
        // joined table dimensions (joined_dim1, joined_dim2)
        const baseDim1Idx = dimensionNames.indexOf('base_dim1');
        const baseDim2Idx = dimensionNames.indexOf('base_dim2');
        const joinedDim1Idx = dimensionNames.indexOf('joined_dim1');
        const joinedDim2Idx = dimensionNames.indexOf('joined_dim2');

        // All base table dimensions should come before any joined table dimension
        expect(baseDim1Idx).toBeLessThan(joinedDim1Idx);
        expect(baseDim1Idx).toBeLessThan(joinedDim2Idx);
        expect(baseDim2Idx).toBeLessThan(joinedDim1Idx);
        expect(baseDim2Idx).toBeLessThan(joinedDim2Idx);
    });
});

describe('getDimensionsWithValidParameters with a date range', () => {
    const base = exploreWithJoinedTables.tables.z_base_table;
    const withRangeReference = {
        ...exploreWithJoinedTables,
        tables: {
            ...exploreWithJoinedTables.tables,
            z_base_table: {
                ...base,
                dimensions: {
                    ...base.dimensions,
                    base_dim1: {
                        ...base.dimensions.base_dim1,
                        parameterReferences: ['period.start'],
                    },
                },
            },
        },
    };
    const names = (parameters: ParametersValuesMap) =>
        getDimensionsWithValidParameters(withRangeReference, parameters).map(
            (d) => d.name,
        );

    test('counts a range value as a value for its .start/.end', () => {
        expect(names({})).not.toContain('base_dim1');
        expect(
            names({
                period: {
                    operator: FilterOperator.IN_THE_CURRENT,
                    values: [1],
                    settings: { unitOfTime: UnitOfTime.weeks },
                },
            }),
        ).toContain('base_dim1');
    });
});
