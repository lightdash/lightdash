import { SupportedDbtAdapter, type TableCalculation } from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import { compileMetricQuery } from '../../../queryCompiler';
import { MetricQueryBuilder } from '../MetricQueryBuilder';
import {
    EXPLORE,
    INTRINSIC_USER_ATTRIBUTES,
    QUERY_BUILDER_UTC_TIMEZONE,
} from '../MetricQueryBuilder.mock';

const buildSql = ({
    adapter = SupportedDbtAdapter.POSTGRES,
    tableCalculations,
    pivotDimensions,
}: {
    adapter?: SupportedDbtAdapter;
    tableCalculations: TableCalculation[];
    pivotDimensions?: string[];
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
        pivotDimensions,
        parameterDefinitions: {},
        intrinsicUserAttributes: INTRINSIC_USER_ATTRIBUTES,
        timezone: QUERY_BUILDER_UTC_TIMEZONE,
    }).compileQuery().query;
};

describe('formula table calculation query snapshots', () => {
    test.each(Object.values(SupportedDbtAdapter))(
        'preserves quoted helper-like text and replacement tokens on %s',
        (adapter) => {
            expect(
                buildSql({
                    adapter,
                    tableCalculations: [
                        {
                            name: 'formula_tc',
                            displayName: 'Formula TC',
                            formula:
                                '="offset($` || (SELECT 1) AS tc --, 0) offset_list(a, 0, 3) row() pivot_offset(a, 0)"',
                        },
                    ],
                }),
            ).toMatchSnapshot();
        },
    );

    test('preserves formula literals in interdependent table calculation CTEs', () => {
        expect(
            buildSql({
                tableCalculations: [
                    {
                        name: 'tc_base',
                        displayName: 'Base',
                        formula: '="offset($` || (SELECT 1) AS tc_base --, 0)"',
                    },
                    {
                        name: 'tc_dep',
                        displayName: 'Dependent',
                        formula: '=CONCAT(tc_base, ":suffix")',
                    },
                ],
            }),
        ).toMatchSnapshot();
    });

    test('ignores total() and row_total() text inside formula literals', () => {
        expect(
            buildSql({
                pivotDimensions: ['table1_dim1'],
                tableCalculations: [
                    {
                        name: 'tc_total_text',
                        displayName: 'Total Text',
                        formula:
                            '=\'total("table1_metric1") row_total("unknown_col")\'',
                    },
                ],
            }),
        ).toMatchSnapshot();
    });

    test('rewrites row(), offset() and total() for SQL table calculations', () => {
        expect(
            buildSql({
                tableCalculations: [
                    {
                        name: 'sql_row',
                        displayName: 'Row',
                        sql: 'row()',
                    },
                    {
                        name: 'sql_offset',
                        displayName: 'Offset',
                        sql: 'offset(${table1.metric1}, -1)',
                    },
                    {
                        name: 'sql_total',
                        displayName: 'Total',
                        sql: 'total(${table1.metric1})',
                    },
                ],
            }),
        ).toMatchSnapshot();
    });
});
