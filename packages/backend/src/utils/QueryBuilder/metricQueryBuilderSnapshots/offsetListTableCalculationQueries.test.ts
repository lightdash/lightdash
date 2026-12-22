import {
    CompileError,
    MAX_OFFSET_LIST_COUNT,
    MAX_TOTAL_OFFSET_LIST_VALUES,
    SortByDirection,
    SupportedDbtAdapter,
    TableCalculationTotalMode,
    VizAggregationOptions,
    VizIndexType,
    type PivotConfiguration,
    type TableCalculation,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { compileMetricQuery } from '../../../queryCompiler';
import { MetricQueryBuilder } from '../MetricQueryBuilder';
import {
    EXPLORE,
    INTRINSIC_USER_ATTRIBUTES,
    QUERY_BUILDER_UTC_TIMEZONE,
} from '../MetricQueryBuilder.mock';
import { PivotQueryBuilder } from '../PivotQueryBuilder';

// Adapters with distinct WarehouseSqlBuilder.buildArray() syntax.
const ARRAY_SYNTAX_ADAPTERS = [
    SupportedDbtAdapter.POSTGRES,
    SupportedDbtAdapter.BIGQUERY,
    SupportedDbtAdapter.SNOWFLAKE,
    SupportedDbtAdapter.DATABRICKS,
    SupportedDbtAdapter.CLICKHOUSE,
] as const;

const buildRowSql = ({
    adapter = SupportedDbtAdapter.POSTGRES,
    tableCalculations,
    totalConfiguration,
    continueOnError,
}: {
    adapter?: SupportedDbtAdapter;
    tableCalculations: TableCalculation[];
    totalConfiguration?: {
        kind: 'grandTotal';
        subtotalDimensions: undefined;
    };
    continueOnError?: boolean;
}): string => {
    const warehouseSqlBuilder = warehouseSqlBuilderFromType(adapter);
    const explore = { ...EXPLORE, targetDatabase: adapter };
    const compiledMetricQuery = compileMetricQuery({
        explore,
        metricQuery: {
            exploreName: 'table1',
            dimensions: ['table1_dim1'],
            metrics: ['table1_metric1'],
            filters: {},
            sorts: [{ fieldId: 'table1_dim1', descending: false }],
            limit: 5,
            tableCalculations,
        },
        warehouseSqlBuilder,
        availableParameters: [],
    });

    return new MetricQueryBuilder({
        explore,
        compiledMetricQuery,
        warehouseSqlBuilder,
        parameterDefinitions: {},
        intrinsicUserAttributes: INTRINSIC_USER_ATTRIBUTES,
        timezone: QUERY_BUILDER_UTC_TIMEZONE,
        totalConfiguration,
        continueOnError,
    }).compileQuery().query;
};

const buildPivotSql = ({
    adapter = SupportedDbtAdapter.POSTGRES,
    tableCalculations,
}: {
    adapter?: SupportedDbtAdapter;
    tableCalculations: TableCalculation[];
}): string => {
    const warehouseSqlBuilder = warehouseSqlBuilderFromType(adapter);
    const explore = { ...EXPLORE, targetDatabase: adapter };
    const compiledMetricQuery = compileMetricQuery({
        explore,
        metricQuery: {
            exploreName: 'table1',
            dimensions: ['table1_dim1', 'table2_dim2'],
            metrics: ['table1_metric1'],
            filters: {},
            sorts: [{ fieldId: 'table1_dim1', descending: false }],
            limit: 5,
            tableCalculations,
        },
        warehouseSqlBuilder,
        availableParameters: [],
    });

    const pivotConfiguration: PivotConfiguration = {
        indexColumn: { reference: 'table1_dim1', type: VizIndexType.CATEGORY },
        valuesColumns: [
            {
                reference: 'table1_metric1',
                aggregation: VizAggregationOptions.SUM,
            },
            ...tableCalculations.map((tc) => ({
                reference: tc.name,
                aggregation: VizAggregationOptions.ANY,
            })),
        ],
        groupByColumns: [{ reference: 'table2_dim2' }],
        sortBy: [{ reference: 'table1_dim1', direction: SortByDirection.ASC }],
    };

    const { query, fields } = new MetricQueryBuilder({
        explore,
        compiledMetricQuery,
        warehouseSqlBuilder,
        pivotConfiguration,
        parameterDefinitions: {},
        intrinsicUserAttributes: INTRINSIC_USER_ATTRIBUTES,
        timezone: QUERY_BUILDER_UTC_TIMEZONE,
    }).compileQuery();

    return new PivotQueryBuilder(
        query,
        pivotConfiguration,
        warehouseSqlBuilder,
        5,
        fields,
    ).toSql({ columnLimit: 200 });
};

const expectCompileError = (fn: () => unknown, message: string) => {
    let caught: unknown;
    try {
        fn();
    } catch (e) {
        caught = e;
    }
    expect(caught).toBeInstanceOf(CompileError);
    expect((caught as CompileError).statusCode).toBe(400);
    expect((caught as CompileError).message).toBe(message);
};

describe('offset_list and pivot_offset_list query snapshots and limits', () => {
    test.each(ARRAY_SYNTAX_ADAPTERS)(
        'compiles offset_list() SQL on %s',
        (adapter) => {
            expect(
                buildRowSql({
                    adapter,
                    tableCalculations: [
                        {
                            name: 'ol_tc',
                            displayName: 'Offset list',
                            sql: 'offset_list(${table1.metric1}, -1, 3)',
                        },
                    ],
                }),
            ).toMatchSnapshot();
        },
    );

    test.each(ARRAY_SYNTAX_ADAPTERS)(
        'compiles pivot_offset_list() SQL on %s',
        (adapter) => {
            expect(
                buildPivotSql({
                    adapter,
                    tableCalculations: [
                        {
                            name: 'pol_tc',
                            displayName: 'Pivot offset list',
                            sql: 'pivot_offset_list(${table1.metric1}, -1, 3)',
                        },
                    ],
                }),
            ).toMatchSnapshot();
        },
    );

    test('refuses over-limit offset_list() in MetricQueryBuilder including continueOnError', () => {
        const expectedMessage = `The offset_list() count must be a whole number between 0 and ${MAX_OFFSET_LIST_COUNT}.`;
        const tableCalculations: TableCalculation[] = [
            {
                name: 'ol_over',
                displayName: 'Over',
                sql: `offset_list(\${table1.metric1}, 0, ${MAX_OFFSET_LIST_COUNT + 1})`,
            },
        ];
        expectCompileError(
            () => buildRowSql({ tableCalculations }),
            expectedMessage,
        );
        expectCompileError(
            () => buildRowSql({ tableCalculations, continueOnError: true }),
            expectedMessage,
        );
    });

    test('refuses combined offset_list() values across table calculations in one query', () => {
        const calcsToExceed =
            Math.floor(MAX_TOTAL_OFFSET_LIST_VALUES / MAX_OFFSET_LIST_COUNT) +
            1;
        expectCompileError(
            () =>
                buildRowSql({
                    tableCalculations: Array.from(
                        { length: calcsToExceed },
                        (_, i) => ({
                            name: `ol_${i}`,
                            displayName: `OL ${i}`,
                            sql: `offset_list(\${table1.metric1}, 0, ${MAX_OFFSET_LIST_COUNT})`,
                        }),
                    ),
                }),
            `Table calculations cannot exceed ${MAX_TOTAL_OFFSET_LIST_VALUES} combined offset_list() and pivot_offset_list() values. Reduce the counts or use fewer calls.`,
        );
    });

    test('refuses over-limit offset_list() in totals source query', () => {
        expectCompileError(
            () =>
                buildRowSql({
                    totalConfiguration: {
                        kind: 'grandTotal',
                        subtotalDimensions: undefined,
                    },
                    tableCalculations: [
                        {
                            name: 'ol_tot',
                            displayName: 'OL Totals',
                            sql: `offset_list(\${table1.metric1}, 0, ${MAX_OFFSET_LIST_COUNT + 1})`,
                            totalMode: TableCalculationTotalMode.SUM_OF_ROWS,
                        },
                    ],
                }),
            `The offset_list() count must be a whole number between 0 and ${MAX_OFFSET_LIST_COUNT}.`,
        );
    });

    test('refuses over-limit pivot_offset_list() and multi-calc overflow in PivotQueryBuilder', () => {
        expectCompileError(
            () =>
                buildPivotSql({
                    tableCalculations: [
                        {
                            name: 'pol_over',
                            displayName: 'POL Over',
                            sql: `pivot_offset_list(\${table1.metric1}, 0, ${MAX_OFFSET_LIST_COUNT + 1})`,
                        },
                    ],
                }),
            `The pivot_offset_list() count must be a whole number between 0 and ${MAX_OFFSET_LIST_COUNT}.`,
        );

        const calcsToExceed =
            Math.floor(MAX_TOTAL_OFFSET_LIST_VALUES / MAX_OFFSET_LIST_COUNT) +
            1;
        expectCompileError(
            () =>
                buildPivotSql({
                    tableCalculations: Array.from(
                        { length: calcsToExceed },
                        (_, i) => ({
                            name: `pol_${i}`,
                            displayName: `POL ${i}`,
                            sql: `pivot_offset_list(\${table1.metric1}, 0, ${MAX_OFFSET_LIST_COUNT})`,
                        }),
                    ),
                }),
            `Table calculations cannot exceed ${MAX_TOTAL_OFFSET_LIST_VALUES} combined offset_list() and pivot_offset_list() values. Reduce the counts or use fewer calls.`,
        );
    });
});
