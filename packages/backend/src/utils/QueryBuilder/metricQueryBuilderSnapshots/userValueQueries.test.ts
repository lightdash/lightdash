import {
    BinType,
    CustomDimensionType,
    FilterOperator,
    GroupValueMatchType,
    MetricType,
    SupportedDbtAdapter,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import {
    EXPLORE,
    QUERY_BUILDER_UTC_TIMEZONE,
} from '../MetricQueryBuilder.mock';
import { QueryComposer } from '../QueryComposer';
import { applyLimitToSqlQuery } from '../utils';

const ORDINARY_VALUES = ['completed', "O'Brien", '100%', '{"a": 1}'];
const SPECIAL_VALUES = ['A <--> B', 'C /* d */ E', '{{ x }}', 'C:\\dir', '$$'];

const buildQuery = (adapterType: SupportedDbtAdapter, values: string[]) =>
    new QueryComposer(
        {
            metricQuery: {
                exploreName: EXPLORE.name,
                dimensions: ['table1_shared', 'group'],
                metrics: ['table1_custom'],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                id: 'filter',
                                target: { fieldId: 'table1_shared' },
                                operator: FilterOperator.EQUALS,
                                values: [...values, '${ld.parameters.value}'],
                            },
                        ],
                    },
                },
                sorts: [],
                limit: 10,
                tableCalculations: [],
                additionalMetrics: [
                    {
                        name: 'custom',
                        table: 'table1',
                        type: MetricType.COUNT,
                        sql: '${TABLE}.shared',
                        filters: [
                            {
                                id: 'custom-filter',
                                target: { fieldRef: 'table1.shared' },
                                operator: FilterOperator.INCLUDE,
                                values,
                            },
                        ],
                    },
                ],
                customDimensions: [
                    {
                        id: 'group',
                        name: 'group',
                        table: 'table1',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table1_shared',
                        binType: BinType.CUSTOM_GROUP,
                        customGroups: values.map((value) => ({
                            name: value,
                            values: [
                                { value, matchType: GroupValueMatchType.EXACT },
                                {
                                    value,
                                    matchType: GroupValueMatchType.STARTS_WITH,
                                },
                            ],
                        })),
                    },
                ],
            },
        },
        {
            explore: EXPLORE,
            warehouseSqlBuilder: warehouseSqlBuilderFromType(adapterType),
            timezone: QUERY_BUILDER_UTC_TIMEZONE,
            parameters: { value: 'from parameter' },
        },
    ).getSql({ columnLimit: 10 });

describe.each(Object.values(SupportedDbtAdapter))(
    'user-typed values on %s',
    (adapterType) => {
        test('ordinary values', () => {
            expect(buildQuery(adapterType, ORDINARY_VALUES)).toMatchSnapshot();
        });

        test('values that look like SQL comments or templates', () => {
            expect(buildQuery(adapterType, SPECIAL_VALUES)).toMatchSnapshot();
        });

        test('SQL runner query with comments', () => {
            expect(
                applyLimitToSqlQuery({
                    sqlQuery: `SELECT 'a -- b' AS "x /* y */" FROM t /* it's a note */ LIMIT 9 -- tail`,
                    limit: 5,
                    adapterType,
                }),
            ).toMatchSnapshot();
        });
    },
);
