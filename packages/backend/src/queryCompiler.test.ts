import {
    BinType,
    CompiledDimension,
    CompiledMetricQuery,
    CompileError,
    CustomDimensionType,
    DimensionType,
    FieldType,
    FilterOperator,
    MetricType,
    SupportedDbtAdapter,
    TableCalculation,
    TableCalculationTemplateType,
    TimeFrames,
    UnitOfTime,
    VizIndexType,
    WindowFunctionType,
    type AdditionalMetric,
    type CustomDimension,
    type CustomSqlDimension,
    type Explore,
    type FormulaTableCalculation,
    type PivotConfiguration,
} from '@lightdash/common';
import {
    compileFormulaTableCalculation,
    compileMetricQuery,
    compilePostCalculationMetric,
} from './queryCompiler';
import {
    EXPLORE,
    METRIC_QUERY_DUPLICATE_NAME,
    METRIC_QUERY_INVALID_REFERENCE_FORMAT,
    METRIC_QUERY_MISSING_REFERENCE,
    METRIC_QUERY_NO_CALCS,
    METRIC_QUERY_VALID_REFERENCES,
    METRIC_QUERY_VALID_REFERENCES_COMPILED,
    METRIC_QUERY_WITH_ADDITIONAL_METRICS,
    METRIC_QUERY_WITH_ADDITIONAL_METRICS_COMPILED,
    METRIC_QUERY_WITH_INVALID_ADDITIONAL_METRIC,
} from './queryCompiler.mock';
import { MetricQueryBuilder } from './utils/QueryBuilder/MetricQueryBuilder';
import {
    emptyTable,
    warehouseClientMock,
} from './utils/QueryBuilder/MetricQueryBuilder.mock';

describe('values written to SQL without quotes', () => {
    const payload = '1) FROM t; DROP TABLE t --';
    const bin = {
        id: 'bin',
        name: 'Bin',
        table: 'table1',
        type: CustomDimensionType.BIN,
        dimensionId: 'table1_dim_1',
    };
    const calculation = (template: object) => ({
        tableCalculations: [{ name: 'calc', displayName: 'Calc', template }],
    });
    const orderBy = [{ fieldId: 'table1_dim_1', order: 'asc' }];
    const frame = (value: unknown, frameType = 'rows') =>
        calculation({
            type: TableCalculationTemplateType.WINDOW_FUNCTION,
            windowFunction: WindowFunctionType.ROW_NUMBER,
            fieldId: null,
            orderBy,
            partitionBy: [],
            frame: { frameType, end: { type: 'preceding', offset: value } },
        });
    // Stored charts are JSON, so these values can have any type.
    const compileUntyped = (changes: object) =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: { ...METRIC_QUERY_NO_CALCS, ...changes },
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        });

    test.each<[string, (value: unknown) => object]>([
        ['limit', (limit) => ({ limit })],
        [
            'bin width',
            (binWidth) => ({
                customDimensions: [
                    { ...bin, binType: BinType.FIXED_WIDTH, binWidth },
                ],
            }),
        ],
        [
            'bin range',
            (to) => ({
                customDimensions: [
                    {
                        ...bin,
                        binType: BinType.CUSTOM_RANGE,
                        customRange: [{ from: undefined, to }, { from: 5 }],
                    },
                ],
            }),
        ],
        [
            'percentile',
            (percentile) => ({
                additionalMetrics: [
                    {
                        name: 'p',
                        table: 'table1',
                        type: MetricType.PERCENTILE,
                        sql: '${TABLE}.x',
                        percentile,
                    },
                ],
            }),
        ],
        ['frame offset', (offset) => frame(offset)],
    ])('%s accepts only numbers', (_, build) => {
        expect(() => compileUntyped(build(10))).not.toThrow();
        expect(() => compileUntyped(build('10'))).not.toThrow();
        expect(() => compileUntyped(build(payload))).toThrow(CompileError);
        expect(() => compileUntyped(build([payload]))).toThrow(CompileError);
    });

    test.each(['customDimensions', 'additionalMetrics'])(
        'stored queries can have null %s',
        (key) => {
            expect(() => compileUntyped({ [key]: null })).not.toThrow();
        },
    );

    test('period comparisons accept only known granularities', () => {
        const comparison = (granularity: unknown) => ({
            additionalMetrics: [
                {
                    name: 'previous',
                    table: 'table1',
                    type: MetricType.COUNT,
                    sql: '${TABLE}.x',
                    granularity,
                },
            ],
        });
        expect(() =>
            compileUntyped(comparison(TimeFrames.MONTH)),
        ).not.toThrow();
        expect(() => compileUntyped(comparison(payload))).toThrow(CompileError);
    });

    test('keywords accept only known values', () => {
        expect(() => compileUntyped(frame(1, payload))).toThrow(CompileError);
        expect(() =>
            compileUntyped(
                calculation({
                    type: TableCalculationTemplateType.RUNNING_TOTAL,
                    fieldId: 'table1_dim_1',
                    orderBy: [{ fieldId: 'table1_dim_1', order: payload }],
                }),
            ),
        ).toThrow(CompileError);
    });
});

describe('custom metrics referencing dimensions', () => {
    const explore: Explore = {
        ...EXPLORE,
        name: 'table1',
        label: 'Table 1',
        baseTable: 'table1',
        joinedTables: [],
        tags: [],
    };
    const dimension: CustomSqlDimension = {
        id: 'adjusted',
        name: 'Adjusted',
        table: 'table1',
        type: CustomDimensionType.SQL,
        dimensionType: DimensionType.NUMBER,
        sql: '${table1.dim_1} * 2',
    };
    const metric: AdditionalMetric = {
        name: 'adjusted_total',
        label: 'Adjusted total',
        table: 'table1',
        type: MetricType.SUM,
        sql: '${table1.adjusted}',
    };
    const compile = (
        customDimensions: CustomDimension[] = [dimension],
        additionalMetric = metric,
        currentExplore = explore,
    ) =>
        compileMetricQuery({
            explore: currentExplore,
            metricQuery: {
                ...METRIC_QUERY_NO_CALCS,
                dimensions: [],
                metrics: [`table1_${additionalMetric.name}`],
                customDimensions,
                additionalMetrics: [additionalMetric],
            },
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        });

    it('uses the current custom dimension SQL even when the dimension is not selected', () => {
        const before = compile();
        const after = compile([
            {
                ...dimension,
                name: 'Renamed dimension',
                sql: '${table1.dim_1} * 3',
            },
        ]);
        expect(before.compiledAdditionalMetrics[0].compiledSql).toContain(
            '* 2',
        );
        expect(after.compiledAdditionalMetrics[0].compiledSql).toContain('* 3');
        const { query } = new MetricQueryBuilder({
            explore,
            compiledMetricQuery: after,
            warehouseSqlBuilder: warehouseClientMock,
            intrinsicUserAttributes: {},
            parameterDefinitions: {},
            timezone: 'UTC',
        }).compileQuery();
        expect(query).toContain('SUM(((`some`.`table1`.`dim_1`) * 3))');
        expect(explore.tables.table1.dimensions.adjusted).toBeUndefined();
    });

    it('rejects a deleted custom dimension with the metric and reference in the error', () => {
        expect(() => compile([])).toThrow(/adjusted_total.*table1.adjusted/);
    });

    it('does not allow bin dimensions as metric SQL references', () => {
        expect(() =>
            compile([
                {
                    id: 'adjusted',
                    name: 'Bins',
                    table: 'table1',
                    type: CustomDimensionType.BIN,
                    dimensionId: 'table1_dim_1',
                    binType: BinType.FIXED_NUMBER,
                    binNumber: 5,
                },
            ]),
        ).toThrow(/adjusted_total.*table1.adjusted/);
    });

    it('tracks multiple custom dimensions and their joined table dependencies', () => {
        const joinedExplore = {
            ...explore,
            tables: {
                ...explore.tables,
                other: {
                    ...emptyTable('other'),
                    dimensions: {
                        amount: {
                            ...explore.tables.table1.dimensions.dim_1,
                            name: 'amount',
                            table: 'other',
                            compiledSql: '"other".amount',
                            tablesReferences: ['other'],
                        },
                    },
                },
            },
        };
        const result = compile(
            [
                dimension,
                {
                    ...dimension,
                    id: 'other_amount',
                    table: 'other',
                    sql: '${other.amount}',
                },
            ],
            { ...metric, sql: '${table1.adjusted} + ${other.other_amount}' },
            joinedExplore,
        );
        expect(result.compiledAdditionalMetrics[0].tablesReferences).toEqual(
            expect.arrayContaining(['table1', 'other']),
        );
        expect(result.compiledAdditionalMetrics[0].compiledSql).toContain(
            '"other".amount',
        );
    });

    it('keeps model dimension precedence when a custom dimension has the same name', () => {
        const result = compile([{ ...dimension, id: 'dim_1', sql: '999' }], {
            ...metric,
            sql: '${table1.dim_1}',
            baseDimensionName: 'dim_1',
        });
        expect(result.compiledAdditionalMetrics[0].compiledSql).toBe(
            'SUM((`some`.`table1`.`dim_1`))',
        );
    });

    it('follows model SQL changes for references while preserving legacy copied SQL', () => {
        const updatedExplore = {
            ...explore,
            tables: {
                table1: {
                    ...explore.tables.table1,
                    dimensions: {
                        dim_1: {
                            ...explore.tables.table1.dimensions.dim_1,
                            sql: '${TABLE}.dim_1 * 2',
                            compiledSql: '"table1".dim_1 * 2',
                        },
                    },
                },
            },
        };
        const referenced = compile(
            [],
            { ...metric, baseDimensionName: 'dim_1', sql: '${table1.dim_1}' },
            updatedExplore,
        );
        const legacy = compile(
            [],
            { ...metric, baseDimensionName: 'dim_1', sql: '${TABLE}.dim_1' },
            updatedExplore,
        );
        expect(referenced.compiledAdditionalMetrics[0].compiledSql).toBe(
            'SUM(("table1".dim_1 * 2))',
        );
        expect(legacy.compiledAdditionalMetrics[0].compiledSql).toBe(
            'SUM("table1".dim_1)',
        );
    });
});

test('Should compile without table calculations', () => {
    const expected: CompiledMetricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        compiledTableCalculations: [],
        compiledAdditionalMetrics: [],
        compiledCustomDimensions: [],
    };
    expect(
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_NO_CALCS,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toStrictEqual(expected);
});

test('Should compile custom SQL dimension referencing a reserved parameter', () => {
    // Reserved parameters must be available even when the caller passes none.
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        dimensions: ['table1_dim_1'],
        metrics: [],
        customDimensions: [
            {
                id: 'my_date_zoom',
                name: 'My date zoom',
                table: 'table1',
                type: CustomDimensionType.SQL,
                sql: '${ld.parameters.date_zoom}',
                dimensionType: DimensionType.STRING,
            } as const,
        ],
    };

    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).not.toThrow();
});

test('Should compile table calculations', () => {
    expect(
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_VALID_REFERENCES,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toStrictEqual(METRIC_QUERY_VALID_REFERENCES_COMPILED);
});

test('Should throw error when table calculation contains missing reference', () => {
    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_MISSING_REFERENCE,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrowError(CompileError);
});

test('Should throw error when table calculation has invalid reference format', () => {
    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_INVALID_REFERENCE_FORMAT,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrowError(CompileError);
});

test('Should throw error when table calculation has duplicate name', () => {
    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_DUPLICATE_NAME,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrowError(CompileError);
});

test('Should compile query with additional metrics', () => {
    expect(
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_WITH_ADDITIONAL_METRICS,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toStrictEqual(METRIC_QUERY_WITH_ADDITIONAL_METRICS_COMPILED);
});

test('Should throw compile error if metric in non existent table', () => {
    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: METRIC_QUERY_WITH_INVALID_ADDITIONAL_METRIC,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrowError(CompileError);
});

test('Should compile table calculations with references to other table calculations using CTEs', () => {
    const metricQueryWithTableCalcReferences = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'calc_a',
                displayName: 'Calc A',
                sql: '${table_3.metric_1} + 70',
            },
            {
                name: 'calc_b',
                displayName: 'Calc B',
                sql: '${calc_a} * 2',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithTableCalcReferences,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    // Check that calc_a was compiled correctly and has a CTE
    const calcA = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_a',
    );
    expect(calcA?.compiledSql).toBe('"table_3_metric_1" + 70');

    // Check that calc_b references calc_a (CTE generation is now handled in MetricQueryBuilder)
    const calcB = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_b',
    );
    expect(calcB?.compiledSql).toBe('"calc_a" * 2');
});

test('Should detect circular dependencies in table calculations', () => {
    const metricQueryWithCircularDeps = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'calc_a',
                displayName: 'Calc A',
                sql: '${calc_b} + 10',
            },
            {
                name: 'calc_b',
                displayName: 'Calc B',
                sql: '${calc_a} * 2',
            },
        ],
    };

    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: metricQueryWithCircularDeps,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrowError(CompileError);
});

test('Should handle complex dependency chains with CTEs', () => {
    const metricQueryWithChain = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'calc_c',
                displayName: 'Calc C',
                sql: '(${calc_a} + ${calc_b}) / 2',
            },
            {
                name: 'calc_a',
                displayName: 'Calc A',
                sql: '${table_3.metric_1} + 70',
            },
            {
                name: 'calc_b',
                displayName: 'Calc B',
                sql: '${table_3.metric_1} * 1.5',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithChain,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    // Check that all calculations are properly compiled in dependency order with CTEs
    const calcA = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_a',
    );
    const calcB = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_b',
    );
    const calcC = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_c',
    );

    expect(calcA?.compiledSql).toBe('"table_3_metric_1" + 70');

    expect(calcB?.compiledSql).toBe('"table_3_metric_1" * 1.5');

    // calc_c should reference both calc_a and calc_b from the most recent CTE that contains them
    expect(calcC?.compiledSql).toBe('("calc_a" + "calc_b") / 2');
});

test('Should compile table calculations with no references without CTEs', () => {
    const metricQueryWithSimpleCalcs = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'simple_calc_1',
                displayName: 'Simple Calc 1',
                sql: '${table_3.metric_1} + 100',
            },
            {
                name: 'simple_calc_2',
                displayName: 'Simple Calc 2',
                sql: '${table_3.metric_1} * 0.5',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithSimpleCalcs,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    // Check that calculations without dependencies don't have CTEs
    const calc1 = result.compiledTableCalculations.find(
        (c) => c.name === 'simple_calc_1',
    );
    const calc2 = result.compiledTableCalculations.find(
        (c) => c.name === 'simple_calc_2',
    );

    expect(calc1?.compiledSql).toBe('"table_3_metric_1" + 100');

    expect(calc2?.compiledSql).toBe('"table_3_metric_1" * 0.5');
});

test('Should handle mixed scenarios with some CTEs and some inline calculations', () => {
    const metricQueryMixed = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'simple_calc',
                displayName: 'Simple Calc',
                sql: '${table_3.metric_1} + 50',
            },
            {
                name: 'dependent_calc',
                displayName: 'Dependent Calc',
                sql: '${simple_calc} * 2',
            },
            {
                name: 'another_simple',
                displayName: 'Another Simple',
                sql: '${table_3.metric_1} / 10',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryMixed,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const simpleCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'simple_calc',
    );
    const dependentCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'dependent_calc',
    );
    const anotherSimple = result.compiledTableCalculations.find(
        (c) => c.name === 'another_simple',
    );

    // simple_calc should have a CTE because it's referenced by dependent_calc
    expect(simpleCalc?.compiledSql).toBe('"table_3_metric_1" + 50');

    // dependent_calc should reference simple_calc from CTE and have its own CTE
    expect(dependentCalc?.compiledSql).toBe('"simple_calc" * 2');

    // another_simple should not have a CTE since it's not referenced
    expect(anotherSimple?.compiledSql).toBe('"table_3_metric_1" / 10');
});

test('Should handle table calculation referencing two other table calculations', () => {
    const metricQueryWithMultipleRefs = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'base_calc_1',
                displayName: 'Base Calc 1',
                sql: '${table_3.metric_1} + 10',
            },
            {
                name: 'base_calc_2',
                displayName: 'Base Calc 2',
                sql: '${table_3.metric_1} * 2',
            },
            {
                name: 'combined_calc',
                displayName: 'Combined Calc',
                sql: '${base_calc_1} + ${base_calc_2}',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithMultipleRefs,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const baseCalc1 = result.compiledTableCalculations.find(
        (c) => c.name === 'base_calc_1',
    );
    const baseCalc2 = result.compiledTableCalculations.find(
        (c) => c.name === 'base_calc_2',
    );
    const combinedCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'combined_calc',
    );

    // Both base calculations should have CTEs since they're referenced
    expect(baseCalc1?.compiledSql).toBe('"table_3_metric_1" + 10');

    expect(baseCalc2?.compiledSql).toBe('"table_3_metric_1" * 2');

    // Combined calc should reference both from the most recent CTE that contains them
    expect(combinedCalc?.compiledSql).toBe('"base_calc_1" + "base_calc_2"');
});

test('Should compile table calculations that reference custom dimensions', () => {
    const metricQueryWithCustomDimension = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: [
            ...METRIC_QUERY_VALID_REFERENCES.dimensions,
            'custom_dim_1',
        ],
        customDimensions: [
            {
                id: 'custom_dim_1',
                name: 'Custom Dim 1',
                table: 'table1',
                type: CustomDimensionType.SQL,
                sql: 'LENGTH("table1"."dim_1")', // Use direct SQL that doesn't need field resolution
                dimensionType: DimensionType.NUMBER,
            } as const,
        ],
        tableCalculations: [
            {
                name: 'calc_with_custom_dim',
                displayName: 'Calc with Custom Dimension',
                sql: '${custom_dim_1} * 2',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithCustomDimension,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const calcWithCustomDim = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_with_custom_dim',
    );

    // Should successfully reference the custom dimension by its id
    expect(calcWithCustomDim?.compiledSql).toBe('"custom_dim_1" * 2');
});

test('Should compile table calculations that reference additional metrics', () => {
    const metricQueryWithAdditionalMetric = {
        ...METRIC_QUERY_VALID_REFERENCES,
        metrics: [
            ...METRIC_QUERY_VALID_REFERENCES.metrics,
            'table1_custom_metric_1',
        ],
        additionalMetrics: [
            {
                name: 'custom_metric_1',
                table: 'table1',
                type: MetricType.SUM,
                sql: '${TABLE}.dim_1', // Use the existing dimension from mock
            },
        ],
        tableCalculations: [
            {
                name: 'calc_with_custom_metric',
                displayName: 'Calc with Custom Metric',
                sql: '${table1_custom_metric_1} + 100',
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithAdditionalMetric,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const calcWithCustomMetric = result.compiledTableCalculations.find(
        (c) => c.name === 'calc_with_custom_metric',
    );

    // Should successfully reference the additional metric using table_name format
    expect(calcWithCustomMetric?.compiledSql).toBe(
        '"table1_custom_metric_1" + 100',
    );
});

test('Should compile a SQL-less custom metric from its base dimension', () => {
    const compileWithSql = (sql: string) =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery: {
                ...METRIC_QUERY_VALID_REFERENCES,
                additionalMetrics: [
                    {
                        name: 'custom_metric_1',
                        table: 'table1',
                        type: MetricType.SUM,
                        sql,
                        baseDimensionName: 'dim_1',
                    },
                ],
            },
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }).compiledAdditionalMetrics[0].compiledSql;

    expect(compileWithSql('')).toBe(
        compileWithSql(EXPLORE.tables.table1.dimensions.dim_1.sql),
    );
});

test('Should compile table calculations that reference both custom dimensions and additional metrics', () => {
    const metricQueryWithBoth = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: [...METRIC_QUERY_VALID_REFERENCES.dimensions, 'age_range'],
        metrics: [
            ...METRIC_QUERY_VALID_REFERENCES.metrics,
            'table1_custom_count',
        ],
        customDimensions: [
            {
                id: 'age_range',
                name: 'Age Range',
                table: 'table1',
                type: CustomDimensionType.SQL,
                sql: 'CASE WHEN LENGTH("table1"."dim_1") < 5 THEN \'Young\' ELSE \'Old\' END', // Use direct SQL
                dimensionType: DimensionType.STRING,
            } as const,
        ],
        additionalMetrics: [
            {
                name: 'custom_count',
                table: 'table1',
                type: MetricType.COUNT,
                sql: '${TABLE}.dim_1', // Use existing dimension
            },
        ],
        tableCalculations: [
            {
                name: 'combined_calc',
                displayName: 'Combined Calc',
                sql: "CASE WHEN ${age_range} = 'Young' THEN ${table1_custom_count} * 2 ELSE ${table1_custom_count} END",
            },
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithBoth,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const combinedCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'combined_calc',
    );

    // Should successfully reference both custom dimension and additional metric
    expect(combinedCalc?.compiledSql).toBe(
        'CASE WHEN "age_range" = \'Young\' THEN "table1_custom_count" * 2 ELSE "table1_custom_count" END',
    );
});

test('Should compile PERCENT_OF_COLUMN_TOTAL template with partitionBy', () => {
    const metricQueryWithPartitionBy = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1', 'table3_dim_3'],
        tableCalculations: [
            {
                name: 'percent_by_category',
                displayName: 'Percent by Category',
                template: {
                    type: TableCalculationTemplateType.PERCENT_OF_COLUMN_TOTAL,
                    fieldId: 'table_3_metric_1',
                    partitionBy: ['table1_dim_1'],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithPartitionBy,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const percentByCategory = result.compiledTableCalculations.find(
        (c) => c.name === 'percent_by_category',
    );

    // Should generate SQL with PARTITION BY clause
    expect(percentByCategory?.compiledSql).toBe(
        '(CAST("table_3_metric_1" AS FLOAT) / CAST(NULLIF(SUM("table_3_metric_1") OVER(PARTITION BY "table1_dim_1"), 0) AS FLOAT))',
    );

    // dependsOn only tracks dependencies on OTHER table calculations, not fields
    expect(percentByCategory?.dependsOn).toEqual([]);
});

test('Should compile PERCENT_OF_COLUMN_TOTAL template without partitionBy', () => {
    const metricQueryWithoutPartitionBy = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'percent_of_total',
                displayName: 'Percent of Total',
                template: {
                    type: TableCalculationTemplateType.PERCENT_OF_COLUMN_TOTAL,
                    fieldId: 'table_3_metric_1',
                    partitionBy: [],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithoutPartitionBy,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const percentOfTotal = result.compiledTableCalculations.find(
        (c) => c.name === 'percent_of_total',
    );

    // Should generate SQL without PARTITION BY clause
    expect(percentOfTotal?.compiledSql).toBe(
        '(CAST("table_3_metric_1" AS FLOAT) / CAST(NULLIF(SUM("table_3_metric_1") OVER(), 0) AS FLOAT))',
    );
});

test('Should compile DIFFERENCE_FROM_PREVIOUS template with partitionBy', () => {
    const tableCalculation: TableCalculation = {
        name: 'difference_by_category',
        displayName: 'Difference by Category',
        template: {
            type: TableCalculationTemplateType.DIFFERENCE_FROM_PREVIOUS,
            fieldId: 'table_3_metric_1',
            orderBy: [{ fieldId: 'table3_dim_3', order: 'asc' }],
            partitionBy: ['table1_dim_1'],
        },
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: {
            ...METRIC_QUERY_VALID_REFERENCES,
            dimensions: ['table1_dim_1', 'table3_dim_3'],
            tableCalculations: [tableCalculation],
        },
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const difference = result.compiledTableCalculations.find(
        (c) => c.name === tableCalculation.name,
    );

    expect(difference?.compiledSql).toBe(
        '"table_3_metric_1" - LAG("table_3_metric_1") OVER(PARTITION BY "table1_dim_1" ORDER BY "table3_dim_3" ASC )',
    );
    expect(difference?.dependsOn).toEqual([]);
});

test('Should compile PERCENT_CHANGE_FROM_PREVIOUS template with partitionBy', () => {
    const metricQueryWithPartitionBy = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1', 'table3_dim_3'],
        tableCalculations: [
            {
                name: 'pct_change_by_category',
                displayName: 'Pct Change by Category',
                template: {
                    type: TableCalculationTemplateType.PERCENT_CHANGE_FROM_PREVIOUS,
                    fieldId: 'table_3_metric_1',
                    orderBy: [
                        { fieldId: 'table3_dim_3', order: 'asc' as const },
                    ],
                    partitionBy: ['table1_dim_1'],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithPartitionBy,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const pctChange = result.compiledTableCalculations.find(
        (c) => c.name === 'pct_change_by_category',
    );

    expect(pctChange?.compiledSql).toBe(
        '(CAST("table_3_metric_1" AS FLOAT) / CAST(NULLIF(LAG("table_3_metric_1") OVER(PARTITION BY "table1_dim_1" ORDER BY "table3_dim_3" ASC ), 0) AS FLOAT)) - 1',
    );

    expect(pctChange?.dependsOn).toEqual([]);
});

test('Should compile PERCENT_CHANGE_FROM_PREVIOUS template with multiple partitionBy fields', () => {
    const metricQueryWithMultiplePartitions = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1', 'table_2_dim_2', 'table3_dim_3'],
        tableCalculations: [
            {
                name: 'pct_change_multi_partition',
                displayName: 'Pct Change Multi Partition',
                template: {
                    type: TableCalculationTemplateType.PERCENT_CHANGE_FROM_PREVIOUS,
                    fieldId: 'table_3_metric_1',
                    orderBy: [
                        { fieldId: 'table3_dim_3', order: 'asc' as const },
                    ],
                    partitionBy: ['table1_dim_1', 'table_2_dim_2'],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithMultiplePartitions,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const pctChange = result.compiledTableCalculations.find(
        (c) => c.name === 'pct_change_multi_partition',
    );

    expect(pctChange?.compiledSql).toBe(
        '(CAST("table_3_metric_1" AS FLOAT) / CAST(NULLIF(LAG("table_3_metric_1") OVER(PARTITION BY "table1_dim_1", "table_2_dim_2" ORDER BY "table3_dim_3" ASC ), 0) AS FLOAT)) - 1',
    );

    expect(pctChange?.dependsOn).toEqual([]);
});

test('Should compile WINDOW_FUNCTION template with ROW_NUMBER', () => {
    const metricQueryWithRowNumber = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1'],
        tableCalculations: [
            {
                name: 'row_num',
                displayName: 'Row Number',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.ROW_NUMBER,
                    fieldId: null,
                    orderBy: [
                        {
                            fieldId: 'table1_dim_1',
                            order: 'asc',
                        },
                    ],
                    partitionBy: [],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithRowNumber,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const rowNum = result.compiledTableCalculations.find(
        (c) => c.name === 'row_num',
    );

    // Should generate ROW_NUMBER() with ORDER BY
    expect(rowNum?.compiledSql).toBe(
        'ROW_NUMBER() OVER (ORDER BY "table1_dim_1" ASC)',
    );
});

test('Should compile WINDOW_FUNCTION template with PERCENT_RANK and partitionBy', () => {
    const metricQueryWithPercentRank = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1', 'table3_dim_3'],
        tableCalculations: [
            {
                name: 'rank_by_category',
                displayName: 'Rank by Category',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.PERCENT_RANK,
                    orderBy: [
                        {
                            fieldId: 'table_3_metric_1',
                            order: 'desc',
                        },
                    ],
                    partitionBy: ['table1_dim_1'],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithPercentRank,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const rankByCategory = result.compiledTableCalculations.find(
        (c) => c.name === 'rank_by_category',
    );

    // Should generate PERCENT_RANK() with PARTITION BY and ORDER BY
    expect(rankByCategory?.compiledSql).toBe(
        'PERCENT_RANK() OVER (PARTITION BY "table1_dim_1" ORDER BY "table_3_metric_1" DESC)',
    );
});

test('Should compile WINDOW_FUNCTION template without orderBy or partitionBy', () => {
    const metricQueryMinimal = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'simple_row_num',
                displayName: 'Simple Row Number',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.ROW_NUMBER,
                    fieldId: null,
                    orderBy: [],
                    partitionBy: [],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryMinimal,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const simpleRowNum = result.compiledTableCalculations.find(
        (c) => c.name === 'simple_row_num',
    );

    // Should generate window function with empty OVER clause
    expect(simpleRowNum?.compiledSql).toBe('ROW_NUMBER() OVER ()');
});

test('Should compile WINDOW_FUNCTION template with frame clause for running total', () => {
    const metricQueryWithFrame = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'running_total',
                displayName: 'Running Total',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.SUM,
                    fieldId: 'table_3_metric_1',
                    orderBy: [{ fieldId: 'table1_dim_1', order: 'asc' }],
                    partitionBy: [],
                    frame: {
                        frameType: 'rows',
                        start: {
                            type: 'unbounded_preceding',
                        },
                        end: {
                            type: 'current_row',
                        },
                    },
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithFrame,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const runningTotal = result.compiledTableCalculations.find(
        (c) => c.name === 'running_total',
    );

    expect(runningTotal?.compiledSql).toBe(
        'SUM("table_3_metric_1") OVER (ORDER BY "table1_dim_1" ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
    );
});

test('Should compile WINDOW_FUNCTION template with frame clause for 7-day moving average', () => {
    const metricQueryWithMovingAvg = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'moving_avg_7d',
                displayName: '7-Day Moving Average',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.AVG,
                    fieldId: 'table_3_metric_1',
                    orderBy: [{ fieldId: 'table1_dim_1', order: 'asc' }],
                    partitionBy: [],
                    frame: {
                        frameType: 'rows',
                        start: {
                            type: 'preceding',
                            offset: 6,
                        },
                        end: {
                            type: 'current_row',
                        },
                    },
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithMovingAvg,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const movingAvg = result.compiledTableCalculations.find(
        (c) => c.name === 'moving_avg_7d',
    );

    expect(movingAvg?.compiledSql).toBe(
        'AVG("table_3_metric_1") OVER (ORDER BY "table1_dim_1" ASC ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)',
    );
});

test('Should compile WINDOW_FUNCTION template with frame clause and partitionBy', () => {
    const metricQueryWithFrameAndPartition = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1', 'table_2_dim_2'],
        tableCalculations: [
            {
                name: 'partitioned_avg',
                displayName: 'Partitioned Moving Average',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.AVG,
                    fieldId: 'table_3_metric_1',
                    orderBy: [{ fieldId: 'table1_dim_1', order: 'asc' }],
                    partitionBy: ['table_2_dim_2'],
                    frame: {
                        frameType: 'rows',
                        start: {
                            type: 'preceding',
                            offset: 2,
                        },
                        end: {
                            type: 'following',
                            offset: 2,
                        },
                    },
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithFrameAndPartition,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const partitionedAvg = result.compiledTableCalculations.find(
        (c) => c.name === 'partitioned_avg',
    );

    expect(partitionedAvg?.compiledSql).toBe(
        'AVG("table_3_metric_1") OVER (PARTITION BY "table_2_dim_2" ORDER BY "table1_dim_1" ASC ROWS BETWEEN 2 PRECEDING AND 2 FOLLOWING)',
    );
});

test('Should compile WINDOW_FUNCTION template with single boundary frame syntax', () => {
    const metricQueryWithSingleBoundary = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'trailing_sum',
                displayName: 'Trailing Sum',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.SUM,
                    fieldId: 'table_3_metric_1',
                    orderBy: [{ fieldId: 'table1_dim_1', order: 'asc' }],
                    partitionBy: [],
                    frame: {
                        frameType: 'rows',
                        end: {
                            type: 'preceding',
                            offset: 3,
                        },
                    },
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithSingleBoundary,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const trailingSum = result.compiledTableCalculations.find(
        (c) => c.name === 'trailing_sum',
    );

    expect(trailingSum?.compiledSql).toBe(
        'SUM("table_3_metric_1") OVER (ORDER BY "table1_dim_1" ASC ROWS 3 PRECEDING)',
    );
});

test('Should compile WINDOW_FUNCTION template with RANGE frame type', () => {
    const metricQueryWithRange = {
        ...METRIC_QUERY_VALID_REFERENCES,
        tableCalculations: [
            {
                name: 'range_sum',
                displayName: 'Range Sum',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.SUM,
                    fieldId: 'table_3_metric_1',
                    orderBy: [{ fieldId: 'table1_dim_1', order: 'asc' }],
                    partitionBy: [],
                    frame: {
                        frameType: 'range',
                        start: {
                            type: 'unbounded_preceding',
                        },
                        end: {
                            type: 'current_row',
                        },
                    },
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithRange,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const rangeSum = result.compiledTableCalculations.find(
        (c) => c.name === 'range_sum',
    );

    expect(rangeSum?.compiledSql).toBe(
        'SUM("table_3_metric_1") OVER (ORDER BY "table1_dim_1" ASC RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
    );
});

test('Should compile template table calculations using _order for custom bin dimensions', () => {
    const metricQueryWithCustomBin = {
        ...METRIC_QUERY_VALID_REFERENCES,
        dimensions: ['table1_dim_1', 'age_range'],
        sorts: [{ fieldId: 'age_range', descending: false }],
        customDimensions: [
            {
                id: 'age_range',
                name: 'Age range',
                type: CustomDimensionType.BIN as const,
                dimensionId: 'table1_dim_1',
                table: 'table1',
                binType: BinType.FIXED_WIDTH as const,
                binWidth: 10,
            },
        ],
        tableCalculations: [
            {
                name: 'running_total_over_bins',
                displayName: 'Running total over bins',
                template: {
                    type: TableCalculationTemplateType.RUNNING_TOTAL,
                    fieldId: 'table_3_metric_1',
                    orderBy: [{ fieldId: 'age_range', order: 'asc' }],
                },
            } as TableCalculation,
            {
                name: 'row_number_over_bins',
                displayName: 'Row number over bins',
                template: {
                    type: TableCalculationTemplateType.WINDOW_FUNCTION,
                    windowFunction: WindowFunctionType.ROW_NUMBER,
                    fieldId: null,
                    orderBy: [{ fieldId: 'age_range', order: 'asc' }],
                    partitionBy: [],
                },
            } as TableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery: metricQueryWithCustomBin,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    expect(
        result.compiledTableCalculations.find(
            (c) => c.name === 'running_total_over_bins',
        )?.compiledSql,
    ).toBe(
        'SUM("table_3_metric_1") OVER (ORDER BY "age_range_order" ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
    );

    expect(
        result.compiledTableCalculations.find(
            (c) => c.name === 'row_number_over_bins',
        )?.compiledSql,
    ).toBe('ROW_NUMBER() OVER (ORDER BY "age_range_order" ASC)');
});

// --- Formula table calculation tests ---

test('Should compile a basic formula table calculation', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'formula_calc',
                displayName: 'Formula Calc',
                formula: '=table1_dim_1',
            } satisfies FormulaTableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const formulaCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'formula_calc',
    );

    expect(formulaCalc?.compiledSql).toBe('"table1_dim_1"');
    expect(formulaCalc?.dependsOn).toEqual([]);
});

test('Should compile a formula with arithmetic and function calls', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'formula_calc',
                displayName: 'Formula Calc',
                formula: '=IF(table_3_metric_1 > 100, table_3_metric_1 * 2, 0)',
            } satisfies FormulaTableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const formulaCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'formula_calc',
    );

    expect(formulaCalc?.compiledSql).toBe(
        'CASE WHEN ("table_3_metric_1" > 100) THEN ("table_3_metric_1" * 2) ELSE 0 END',
    );
});

test('Should throw error when formula references unknown column', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'bad_formula',
                displayName: 'Bad Formula',
                formula: '=nonexistent_field + 1',
            } satisfies FormulaTableCalculation,
        ],
    };

    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrow();
});

test('Should compile a formula that references another table calculation', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'base_calc',
                displayName: 'Base Calc',
                sql: '${table_3.metric_1} + 10',
            },
            {
                name: 'formula_on_calc',
                displayName: 'Formula on Calc',
                formula: '=base_calc * 2',
            } satisfies FormulaTableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const formulaCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'formula_on_calc',
    );

    expect(formulaCalc?.compiledSql).toBe('("base_calc" * 2)');
    expect(formulaCalc?.dependsOn).toEqual(['base_calc']);
});

test('Should compile a formula aggregate as a window aggregate', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'formula_sum',
                displayName: 'Formula Sum',
                formula: '=SUM(table_3_metric_1)',
            } satisfies FormulaTableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const formulaCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'formula_sum',
    );

    expect(formulaCalc?.compiledSql).toBe('SUM("table_3_metric_1") OVER ()');
});

test('Should throw error when formula aggregate references unknown column', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'bad_sum',
                displayName: 'Bad Sum',
                formula: '=SUM(nonexistent_field)',
            } satisfies FormulaTableCalculation,
        ],
    };

    expect(() =>
        compileMetricQuery({
            explore: EXPLORE,
            metricQuery,
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        }),
    ).toThrow();
});

test('Should compile a formula SUMIF as a window aggregate', () => {
    const metricQuery = {
        ...METRIC_QUERY_NO_CALCS,
        tableCalculations: [
            {
                name: 'formula_sumif',
                displayName: 'Formula SumIf',
                formula: '=SUMIF(table_3_metric_1, table_3_metric_1 > 100)',
            } satisfies FormulaTableCalculation,
        ],
    };

    const result = compileMetricQuery({
        explore: EXPLORE,
        metricQuery,
        warehouseSqlBuilder: warehouseClientMock,
        availableParameters: [],
    });

    const formulaCalc = result.compiledTableCalculations.find(
        (c) => c.name === 'formula_sumif',
    );

    expect(formulaCalc?.compiledSql).toBe(
        'SUM(CASE WHEN ("table_3_metric_1" > 100) THEN "table_3_metric_1" END) OVER ()',
    );
});

describe('compileAdditionalMetric preserves filter metadata (GLITCH-627)', () => {
    const exploreWithTimestampDim = {
        ...EXPLORE,
        tables: {
            ...EXPLORE.tables,
            table1: {
                ...EXPLORE.tables.table1,
                dimensions: {
                    ...EXPLORE.tables.table1.dimensions,
                    created_at: {
                        name: 'created_at',
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.TIMESTAMP,
                        table: 'table1',
                        label: 'created_at',
                        tableLabel: 'table1',
                        hidden: false,
                        sql: '${TABLE}.created_at',
                        compiledSql: '`some`.`table1`.`created_at`',
                        tablesReferences: ['table1'],
                    } satisfies CompiledDimension,
                },
            },
        },
    };

    test('an additional metric with an absolute timestamp filter carries compiledTimestampFilters', () => {
        const result = compileMetricQuery({
            explore: exploreWithTimestampDim,
            metricQuery: {
                ...METRIC_QUERY_VALID_REFERENCES,
                metrics: ['table1_filtered_count'],
                tableCalculations: [],
                additionalMetrics: [
                    {
                        name: 'filtered_count',
                        table: 'table1',
                        type: MetricType.COUNT,
                        sql: '${TABLE}.dim_1',
                        filters: [
                            {
                                id: 'f1',
                                target: { fieldRef: 'table1.created_at' },
                                operator: FilterOperator.EQUALS,
                                values: ['2024-01-14T17:00:00.000Z'],
                            },
                        ],
                    },
                ],
            },
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        });

        const compiled = result.compiledAdditionalMetrics?.find(
            (m) => m.name === 'filtered_count',
        );
        expect(compiled?.compiledTimestampFilters).toHaveLength(1);
        expect(compiled?.compiledTimestampFilters?.[0].fieldId).toBe(
            'table1_created_at',
        );
        expect(compiled?.compiledSql).toContain(
            compiled!.compiledTimestampFilters![0].compiledSql,
        );
    });

    test('an additional metric with a relative date filter carries compiledRelativeDateFilters', () => {
        const result = compileMetricQuery({
            explore: exploreWithTimestampDim,
            metricQuery: {
                ...METRIC_QUERY_VALID_REFERENCES,
                metrics: ['table1_recent_count'],
                tableCalculations: [],
                additionalMetrics: [
                    {
                        name: 'recent_count',
                        table: 'table1',
                        type: MetricType.COUNT,
                        sql: '${TABLE}.dim_1',
                        filters: [
                            {
                                id: 'f1',
                                target: { fieldRef: 'table1.created_at' },
                                operator: FilterOperator.IN_THE_PAST,
                                values: [30],
                                settings: {
                                    unitOfTime: UnitOfTime.days,
                                    completed: false,
                                },
                            },
                        ],
                    },
                ],
            },
            warehouseSqlBuilder: warehouseClientMock,
            availableParameters: [],
        });

        const compiled = result.compiledAdditionalMetrics?.find(
            (m) => m.name === 'recent_count',
        );
        expect(compiled?.compiledRelativeDateFilters).toHaveLength(1);
    });
});

describe('compilePostCalculationMetric', () => {
    const sql = '"metric"';
    const orderByClause = 'ORDER BY "week"';

    const pivotedConfig: PivotConfiguration = {
        indexColumn: { reference: 'week', type: VizIndexType.CATEGORY },
        groupByColumns: [{ reference: 'employee' }],
        valuesColumns: [],
        sortBy: undefined,
    };

    const regularTableConfig: PivotConfiguration = {
        indexColumn: { reference: 'week', type: VizIndexType.CATEGORY },
        groupByColumns: [],
        valuesColumns: [],
        sortBy: undefined,
    };

    test('PERCENT_OF_TOTAL with no pivot configuration uses grand total', () => {
        const result = compilePostCalculationMetric({
            warehouseSqlBuilder: warehouseClientMock,
            type: MetricType.PERCENT_OF_TOTAL,
            sql,
        });
        expect(result).toBe(
            '(CAST("metric" AS FLOAT) / CAST(NULLIF(SUM("metric") OVER(), 0) AS FLOAT))',
        );
    });

    test('PERCENT_OF_TOTAL with row dimensions but no pivot uses grand total', () => {
        // Regular table view (indexColumn set, no groupByColumns) — must NOT
        // partition by the row dim, otherwise every row becomes 100%.
        const result = compilePostCalculationMetric({
            warehouseSqlBuilder: warehouseClientMock,
            type: MetricType.PERCENT_OF_TOTAL,
            sql,
            pivotConfiguration: regularTableConfig,
        });
        expect(result).toBe(
            '(CAST("metric" AS FLOAT) / CAST(NULLIF(SUM("metric") OVER(), 0) AS FLOAT))',
        );
    });

    test('PERCENT_OF_TOTAL with pivot partitions by indexColumn (row total)', () => {
        const result = compilePostCalculationMetric({
            warehouseSqlBuilder: warehouseClientMock,
            type: MetricType.PERCENT_OF_TOTAL,
            sql,
            pivotConfiguration: pivotedConfig,
        });
        expect(result).toBe(
            '(CAST("metric" AS FLOAT) / CAST(NULLIF(SUM("metric") OVER(PARTITION BY "week"), 0) AS FLOAT))',
        );
    });

    test('PERCENT_OF_TOTAL with pivot and array indexColumn partitions by all', () => {
        const result = compilePostCalculationMetric({
            warehouseSqlBuilder: warehouseClientMock,
            type: MetricType.PERCENT_OF_TOTAL,
            sql,
            pivotConfiguration: {
                ...pivotedConfig,
                indexColumn: [
                    { reference: 'week', type: VizIndexType.CATEGORY },
                    { reference: 'region', type: VizIndexType.CATEGORY },
                ],
            },
        });
        expect(result).toBe(
            '(CAST("metric" AS FLOAT) / CAST(NULLIF(SUM("metric") OVER(PARTITION BY "week", "region"), 0) AS FLOAT))',
        );
    });

    test('RUNNING_TOTAL with pivot partitions by groupByColumns', () => {
        const result = compilePostCalculationMetric({
            warehouseSqlBuilder: warehouseClientMock,
            type: MetricType.RUNNING_TOTAL,
            sql,
            pivotConfiguration: pivotedConfig,
            orderByClause,
        });
        expect(result).toBe(
            'SUM("metric") OVER (PARTITION BY "employee"ORDER BY "week" ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
        );
    });

    test('PERCENT_OF_PREVIOUS with pivot partitions by groupByColumns', () => {
        const result = compilePostCalculationMetric({
            warehouseSqlBuilder: warehouseClientMock,
            type: MetricType.PERCENT_OF_PREVIOUS,
            sql,
            pivotConfiguration: pivotedConfig,
            orderByClause,
        });
        expect(result).toBe(
            '(CAST("metric" AS FLOAT) / CAST(NULLIF(LAG("metric") OVER(PARTITION BY "employee"ORDER BY "week"), 0) AS FLOAT)) - 1',
        );
    });

    test.each([
        {
            adapter: SupportedDbtAdapter.POSTGRES,
            fieldQuoteChar: '"',
            reference: 'Team "West"',
            quotedReference: '"Team ""West"""',
        },
        {
            adapter: SupportedDbtAdapter.BIGQUERY,
            fieldQuoteChar: '`',
            reference: 'Team `West`',
            quotedReference: '`Team \\`West\\``',
        },
    ])('quotes pivot partition references for $adapter', (fixture) => {
        const { adapter, fieldQuoteChar, reference, quotedReference } = fixture;
        const warehouseSqlBuilder = {
            ...warehouseClientMock,
            getAdapterType: () => adapter,
            getFieldQuoteChar: () => fieldQuoteChar,
        };
        const pivotConfiguration: PivotConfiguration = {
            ...pivotedConfig,
            indexColumn: { reference, type: VizIndexType.CATEGORY },
            groupByColumns: [{ reference }],
        };

        for (const type of [
            MetricType.RUNNING_TOTAL,
            MetricType.PERCENT_OF_TOTAL,
        ]) {
            const result = compilePostCalculationMetric({
                warehouseSqlBuilder,
                type,
                sql: `${fieldQuoteChar}metric${fieldQuoteChar}`,
                pivotConfiguration,
            });
            expect(result).toContain(`PARTITION BY ${quotedReference}`);
        }
    });
});

describe('compileMetricQuery rejects injected sort field ids (PROD-9482)', () => {
    const injectedFieldIds = [
        'table1_dim_1" DESC --', // double-quote break-out
        'table1_dim_1` DESC --', // backtick break-out (BigQuery/Databricks)
        'table1_dim_1\\', // trailing backslash (BigQuery escape break-out)
        'table1_$\0{ld.parameters.p}', // NUL hiding a template reference
    ];

    it.each(injectedFieldIds)(
        'throws a CompileError for sort field id %j',
        (fieldId) => {
            expect(() =>
                compileMetricQuery({
                    explore: EXPLORE,
                    metricQuery: {
                        ...METRIC_QUERY_NO_CALCS,
                        sorts: [{ fieldId, descending: false }],
                    },
                    warehouseSqlBuilder: warehouseClientMock,
                    availableParameters: [],
                }),
            ).toThrow(/quote or backslash/);
        },
    );

    it('rejects an injected sort before compiling a running-total table calculation that consumes it', () => {
        expect(() =>
            compileMetricQuery({
                explore: EXPLORE,
                metricQuery: {
                    ...METRIC_QUERY_NO_CALCS,
                    sorts: [
                        { fieldId: 'table1_dim_1" DESC --', descending: false },
                    ],
                    tableCalculations: [
                        {
                            name: 'running_total',
                            displayName: 'Running total',
                            template: {
                                type: TableCalculationTemplateType.RUNNING_TOTAL,
                                fieldId: 'table_3_metric_1',
                            },
                        },
                    ],
                },
                warehouseSqlBuilder: warehouseClientMock,
                availableParameters: [],
            }),
        ).toThrow(/quote or backslash/);
    });

    it('preserves valid dimension, metric, and table-calculation sorts', () => {
        expect(() =>
            compileMetricQuery({
                explore: EXPLORE,
                metricQuery: {
                    ...METRIC_QUERY_VALID_REFERENCES,
                    sorts: [
                        { fieldId: 'table1_dim_1', descending: false },
                        { fieldId: 'table_3_metric_1', descending: true },
                        { fieldId: 'calc2', descending: false },
                    ],
                },
                warehouseSqlBuilder: warehouseClientMock,
                availableParameters: [],
            }),
        ).not.toThrow();
    });
});

describe('compileMetricQuery rejects injected generated identifiers and template refs (PROD-9485)', () => {
    const injectedIdentifiers = [
        'injected" DESC --',
        'injected` DESC --',
        'injected\\',
        'injected{{ 1 }}',
    ];

    it.each(injectedIdentifiers)(
        'throws a CompileError for custom dimension id %j',
        (id) => {
            expect(() =>
                compileMetricQuery({
                    explore: EXPLORE,
                    metricQuery: {
                        ...METRIC_QUERY_NO_CALCS,
                        dimensions: [...METRIC_QUERY_NO_CALCS.dimensions, id],
                        customDimensions: [
                            {
                                id,
                                name: 'Injected custom dimension',
                                table: 'table1',
                                type: CustomDimensionType.SQL,
                                sql: '${TABLE}.dim_1',
                                dimensionType: DimensionType.STRING,
                            },
                        ],
                    },
                    warehouseSqlBuilder: warehouseClientMock,
                    availableParameters: [],
                }),
            ).toThrow(/quote or backslash/);
        },
    );

    it.each(injectedIdentifiers)(
        'throws a CompileError for additional metric name %j',
        (name) => {
            expect(() =>
                compileMetricQuery({
                    explore: EXPLORE,
                    metricQuery: {
                        ...METRIC_QUERY_NO_CALCS,
                        metrics: [
                            ...METRIC_QUERY_NO_CALCS.metrics,
                            `table1_${name}`,
                        ],
                        additionalMetrics: [
                            {
                                name,
                                table: 'table1',
                                type: MetricType.COUNT,
                                sql: '${TABLE}.dim_1',
                            },
                        ],
                    },
                    warehouseSqlBuilder: warehouseClientMock,
                    availableParameters: [],
                }),
            ).toThrow(/quote or backslash/);
        },
    );

    it.each(injectedIdentifiers)(
        'throws a CompileError for table calculation name %j',
        (name) => {
            expect(() =>
                compileMetricQuery({
                    explore: EXPLORE,
                    metricQuery: {
                        ...METRIC_QUERY_NO_CALCS,
                        tableCalculations: [
                            {
                                name,
                                displayName: 'Injected table calculation',
                                sql: '${table1.dim_1}',
                            },
                        ],
                    },
                    warehouseSqlBuilder: warehouseClientMock,
                    availableParameters: [],
                }),
            ).toThrow(/quote or backslash/);
        },
    );

    test('throws a CompileError for unknown template field references', () => {
        expect(() =>
            compileMetricQuery({
                explore: EXPLORE,
                metricQuery: {
                    ...METRIC_QUERY_NO_CALCS,
                    tableCalculations: [
                        {
                            name: 'percent_of_total',
                            displayName: 'Percent of total',
                            template: {
                                type: TableCalculationTemplateType.PERCENT_OF_COLUMN_TOTAL,
                                fieldId: 'not_in_query',
                                partitionBy: [],
                            },
                        },
                    ],
                },
                warehouseSqlBuilder: warehouseClientMock,
                availableParameters: [],
            }),
        ).toThrow(/isn't included in the query/);
    });

    test('throws a CompileError for injected template order and partition references', () => {
        expect(() =>
            compileMetricQuery({
                explore: EXPLORE,
                metricQuery: {
                    ...METRIC_QUERY_NO_CALCS,
                    tableCalculations: [
                        {
                            name: 'windowed_total',
                            displayName: 'Windowed total',
                            template: {
                                type: TableCalculationTemplateType.WINDOW_FUNCTION,
                                windowFunction: WindowFunctionType.SUM,
                                fieldId: 'table_3_metric_1',
                                orderBy: [
                                    {
                                        fieldId: 'table1_dim_1" DESC --',
                                        order: 'asc',
                                    },
                                ],
                                partitionBy: ['table1_dim_1" DESC --'],
                            },
                        },
                    ],
                },
                warehouseSqlBuilder: warehouseClientMock,
                availableParameters: [],
            }),
        ).toThrow(/quote or backslash/);
    });
});

describe('compileFormulaTableCalculation', () => {
    const formulaCalc = (
        name: string,
        formula: string,
    ): FormulaTableCalculation => ({ name, displayName: name, formula });

    const compileCandidate = (
        editedName: string,
        formula: string,
        tableCalculations: TableCalculation[],
    ) =>
        compileFormulaTableCalculation({
            formula,
            editedName,
            metricQuery: { ...METRIC_QUERY_NO_CALCS, tableCalculations },
            warehouseSqlBuilder: warehouseClientMock,
        });

    test('ignores the saved version of the calculation being edited', () => {
        const result = compileCandidate('edited', '=table1_dim_1', [
            formulaCalc('edited', '=removed_field'),
        ]);

        expect(result.compiledSql).toBe('"table1_dim_1"');
    });

    test('ignores a saved name that now clashes with a selected field', () => {
        const result = compileCandidate('table1_dim_1', '=table1_dim_1', [
            formulaCalc('table1_dim_1', '=table_3_metric_1'),
        ]);

        expect(result.compiledSql).toBe('"table1_dim_1"');
    });

    test('ignores siblings that no longer compile', () => {
        const result = compileCandidate('edited', '=table_3_metric_1 + 1', [
            formulaCalc('broken', '=removed_field'),
            formulaCalc('unparseable', '=SUM('),
        ]);

        expect(result.compiledSql).toBe('("table_3_metric_1" + 1)');
    });

    test('resolves a sibling by name, even a broken one', () => {
        const result = compileCandidate('edited', '=broken * 2', [
            formulaCalc('broken', '=removed_field'),
        ]);

        expect(result.compiledSql).toBe('("broken" * 2)');
        expect(result.dependsOn).toEqual(['broken']);
    });

    test('rejects a reference that is not in the query', () => {
        expect(() =>
            compileCandidate('edited', '=removed_field', [
                formulaCalc('edited', '=table1_dim_1'),
            ]),
        ).toThrow(/Unknown column reference: removed_field/);
    });

    test('rejects a reference to a sibling that references it back', () => {
        expect(() =>
            compileCandidate('edited', '=sibling + 1', [
                formulaCalc('edited', '=table1_dim_1'),
                formulaCalc('sibling', '=edited * 2'),
            ]),
        ).toThrow(/Circular dependency .*edited -> sibling -> edited/);
    });

    test('rejects a reference to itself', () => {
        expect(() =>
            compileCandidate('edited', '=edited + 1', [
                formulaCalc('edited', '=table1_dim_1'),
            ]),
        ).toThrow(/Circular dependency .*edited -> edited/);
    });
});
