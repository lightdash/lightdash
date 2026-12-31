import {
    BinType,
    CompiledExploreJoin,
    CompileError,
    CustomDimensionType,
    DimensionType,
    Explore,
    ForbiddenError,
    GroupValueMatchType,
    isCustomBinDimension,
    JoinRelationship,
    MAX_FIXED_NUMBER_BINS,
    MetricType,
    SupportedDbtAdapter,
    TableCalculationTotalMode,
    TableCalculationType,
    TimeFrames,
    WeekDay,
    type TableCalculation,
} from '@lightdash/common';
import {
    bigqueryClientMock,
    COMPILED_DIMENSION,
    CUSTOM_SQL_DIMENSION,
    EXPLORE,
    INTRINSIC_USER_ATTRIBUTES,
    METRIC_QUERY_WITH_CUSTOM_DIMENSION,
    MONTH_NAME_SORT_DESCENDING_SQL,
    MONTH_NAME_SORT_SQL,
    warehouseClientMock,
    WEEK_NAME_SORT_DESCENDING_SQL,
    WEEK_NAME_SORT_SQL,
} from './MetricQueryBuilder.mock';
import {
    applyLimitToSqlQuery as applyLimitToSqlQueryForAdapter,
    assertValidDimensionRequiredAttribute,
    findDateGrainTableCalcWarnings,
    findMetricInflationWarnings,
    findUnnestCrossProductWarnings,
    getCustomBinDimensionSql,
    getCustomSqlDimensionSql,
    getJoinedTables,
    getSumOfRowsTableCalculations,
    replaceUserAttributesAsStrings,
    replaceUserAttributesInSqlTable,
    sortDayOfWeekName,
    sortMonthName,
    sortQuarterName,
    withValuesMarkedAsData,
} from './utils';

describe('getSumOfRowsTableCalculations', () => {
    const tableCalculation = (
        name: string,
        type?: TableCalculationType,
        totalMode = TableCalculationTotalMode.SUM_OF_ROWS,
    ): TableCalculation => ({
        name,
        displayName: name,
        sql: '1',
        type,
        totalMode,
    });

    it('returns only numeric sum-of-rows calculations', () => {
        const metricQuery = {
            ...METRIC_QUERY_WITH_CUSTOM_DIMENSION,
            tableCalculations: [
                tableCalculation('implicit-number'),
                tableCalculation('number', TableCalculationType.NUMBER),
                tableCalculation('string', TableCalculationType.STRING),
                tableCalculation('date', TableCalculationType.DATE),
                tableCalculation(
                    'formula',
                    TableCalculationType.NUMBER,
                    TableCalculationTotalMode.FORMULA,
                ),
            ],
        };

        expect(
            getSumOfRowsTableCalculations(metricQuery).map(
                (calculation) => calculation.name,
            ),
        ).toEqual(['implicit-number', 'number']);
    });
});

describe('replaceUserAttributes', () => {
    it('method with no user attribute should return same sqlFilter', () => {
        expect(
            replaceUserAttributesAsStrings(
                '${dimension} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toEqual('${dimension} > 1');
        expect(
            replaceUserAttributesAsStrings(
                '${table.dimension} = 1',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toEqual('${table.dimension} = 1');
        expect(
            replaceUserAttributesAsStrings(
                '${dimension} = ${TABLE}.dimension',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toEqual('${dimension} = ${TABLE}.dimension');
    });

    it('method with missing user attribute should throw error', () => {
        expect(() =>
            replaceUserAttributesAsStrings(
                '${lightdash.attribute.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toThrowError(ForbiddenError);

        expect(() =>
            replaceUserAttributesAsStrings(
                '${ld.attr.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toThrowError(ForbiddenError);
    });

    it('method with no user attribute value should throw error', () => {
        expect(() =>
            replaceUserAttributesAsStrings(
                '${lightdash.attribute.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                {
                    test: [],
                },
                warehouseClientMock,
            ),
        ).toThrowError(ForbiddenError);
    });

    it('method should replace sqlFilter with user attribute', () => {
        const userAttributes = { test: ['1'] };
        const expected = "('1' > 1)";
        expect(
            replaceUserAttributesAsStrings(
                '${lightdash.attribute.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);

        expect(
            replaceUserAttributesAsStrings(
                '${ld.attr.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);
    });

    it('method should replace sqlFilter with user attribute with multiple values', () => {
        expect(
            replaceUserAttributesAsStrings(
                "'1' IN (${lightdash.attribute.test})",
                INTRINSIC_USER_ATTRIBUTES,
                {
                    test: ['1', '2'],
                },
                warehouseClientMock,
            ),
        ).toEqual("('1' IN ('1', '2'))");
    });

    it('escapes each value individually for a multi-value attribute (IN list)', () => {
        // Multiple values render as a comma-separated quoted list, each value
        // escaped on its own — the supported way to build an IN clause.
        expect(
            replaceUserAttributesAsStrings(
                'col IN (${lightdash.attribute.test})',
                INTRINSIC_USER_ATTRIBUTES,
                {
                    test: ['US', 'CA', "O'Brien"],
                },
                warehouseClientMock,
            ),
        ).toEqual("(col IN ('US', 'CA', 'O''Brien'))");
    });

    it('escapes (does not inject) a single pre-quoted comma-separated value', () => {
        // Regression: a single value that smuggles quotes/commas to fake an IN
        // list is escaped to one string literal, not interpolated as raw SQL.
        expect(
            replaceUserAttributesAsStrings(
                'col IN (${lightdash.attribute.test})',
                INTRINSIC_USER_ATTRIBUTES,
                {
                    test: ["US', 'CA', 'UK"],
                },
                warehouseClientMock,
            ),
        ).toEqual("(col IN ('US'', ''CA'', ''UK'))");
    });

    it('method should replace sqlFilter with multiple user attributes', () => {
        const userAttributes = { test: ['1'], another: ['2'] };
        const sqlFilter =
            '${dimension} IS NOT NULL OR (${lightdash.attribute.test} > 1 AND ${lightdash.attribute.another} = 2)';
        const expected = "(${dimension} IS NOT NULL OR ('1' > 1 AND '2' = 2))";
        expect(
            replaceUserAttributesAsStrings(
                sqlFilter,
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);
    });

    it('method should replace sqlFilter using short aliases', () => {
        const userAttributes = { test: ['1'], another: ['2'] };
        const expected = "('1' > 1)";
        expect(
            replaceUserAttributesAsStrings(
                '${ld.attribute.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);
        expect(
            replaceUserAttributesAsStrings(
                '${lightdash.attr.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);
        expect(
            replaceUserAttributesAsStrings(
                '${ld.attr.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);

        expect(
            replaceUserAttributesAsStrings(
                '${lightdash.attributes.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                userAttributes,
                warehouseClientMock,
            ),
        ).toEqual(expected);
    });

    it('method should not replace any invalid attribute', () => {
        expect(
            replaceUserAttributesAsStrings(
                '${lightdash.foo.test} > 1',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toEqual('${lightdash.foo.test} > 1');
    });

    it('should replace `email` intrinsic user attribute', () => {
        expect(
            replaceUserAttributesAsStrings(
                '${lightdash.user.email} = "mock@lightdash.com"',
                INTRINSIC_USER_ATTRIBUTES,
                {},
                warehouseClientMock,
            ),
        ).toEqual('(\'mock@lightdash.com\' = "mock@lightdash.com")');
    });

    it('should escape single quotes in a user attribute value to prevent SQL injection', () => {
        expect(
            replaceUserAttributesAsStrings(
                'email = ${lightdash.attribute.region}',
                INTRINSIC_USER_ATTRIBUTES,
                { region: ["x' OR '1'='1"] },
                warehouseClientMock,
            ),
        ).toEqual("(email = 'x'' OR ''1''=''1')");
    });

    it('should escape an intrinsic email value containing quotes and comments', () => {
        expect(
            replaceUserAttributesAsStrings(
                'customer_email = ${lightdash.user.email}',
                { email: "x'/**/OR/**/1=1/**/--@evil.com" },
                {},
                warehouseClientMock,
            ),
        ).toEqual("(customer_email = 'x''/**/OR/**/1=1/**/--@evil.com')");
    });

    it('shows marked values as typed when an attribute is missing', () => {
        expect(() =>
            replaceUserAttributesAsStrings(
                '${ld.attributes.region} = ${ld.user.email}',
                {},
                { region: ['{EU}'] },
                withValuesMarkedAsData(warehouseClientMock),
                { noWrap: true },
            ),
        ).toThrow(`"'{EU}' = \${ld.user.email}"`);
    });

    it('should escape every value in a multi-value user attribute', () => {
        expect(
            replaceUserAttributesAsStrings(
                'region IN (${lightdash.attribute.region})',
                INTRINSIC_USER_ATTRIBUTES,
                { region: ['EU', "x'; DROP TABLE users; --"] },
                warehouseClientMock,
            ),
        ).toEqual("(region IN ('EU', 'x''; DROP TABLE users; --'))");
    });
});

describe('replaceUserAttributesInSqlTable', () => {
    it('should interpolate an identifier-safe user attribute into a table reference', () => {
        expect(
            replaceUserAttributesInSqlTable(
                'analytics_${lightdash.attribute.tenant}.orders',
                INTRINSIC_USER_ATTRIBUTES,
                { tenant: ['acme'] },
            ),
        ).toEqual('analytics_acme.orders');
    });

    it('should throw when a user attribute value is not identifier-safe', () => {
        expect(() =>
            replaceUserAttributesInSqlTable(
                'analytics_${lightdash.attribute.tenant}.orders',
                INTRINSIC_USER_ATTRIBUTES,
                { tenant: ['acme JOIN secrets s ON 1=1 --'] },
            ),
        ).toThrow(ForbiddenError);
    });

    it('should not run validation when the table references no user attributes', () => {
        expect(
            replaceUserAttributesInSqlTable(
                'analytics.orders',
                INTRINSIC_USER_ATTRIBUTES,
                { tenant: ["x'; DROP TABLE users; --"] },
            ),
        ).toEqual('analytics.orders');
    });
});

describe('assertValidDimensionRequiredAttribute', () => {
    it('should not throw errors if no user attributes are required', () => {
        const result = assertValidDimensionRequiredAttribute(
            COMPILED_DIMENSION,
            {},
            '',
        );

        expect(result).toBeUndefined();
    });

    it('should throw errors if required attributes are required and user attributes are missing', () => {
        expect(() =>
            assertValidDimensionRequiredAttribute(
                {
                    ...COMPILED_DIMENSION,
                    requiredAttributes: {
                        is_admin: 'true',
                    },
                },
                {},
                '',
            ),
        ).toThrowError(ForbiddenError);

        expect(() =>
            assertValidDimensionRequiredAttribute(
                {
                    ...COMPILED_DIMENSION,
                    requiredAttributes: {
                        is_admin: 'true',
                    },
                },
                { is_admin: ['false'] },
                '',
            ),
        ).toThrowError(ForbiddenError);
    });

    it('should not throw errors if required attributes are required and user attributes exist', () => {
        const result = assertValidDimensionRequiredAttribute(
            {
                ...COMPILED_DIMENSION,
                requiredAttributes: {
                    is_admin: 'true',
                },
            },
            { is_admin: ['true'] },
            '',
        );

        expect(result).toBeUndefined();
    });
});

describe('with custom dimensions', () => {
    it('getCustomDimensionSql with empty custom dimension', () => {
        expect(
            getCustomBinDimensionSql({
                warehouseSqlBuilder: bigqueryClientMock,
                explore: EXPLORE,
                customDimensions: undefined,
                userAttributes: {},
                intrinsicUserAttributes: {},
            }),
        ).toStrictEqual(undefined);
    });

    it('getCustomSqlDimensionSql with custom sql dimension', () => {
        expect(
            getCustomSqlDimensionSql({
                warehouseSqlBuilder: bigqueryClientMock,
                customDimensions: [CUSTOM_SQL_DIMENSION],
            }),
        ).toStrictEqual({
            selects: { is_adult: '  ("table1".dim1 < 18) AS `is_adult`' },
            selectExprs: { is_adult: '("table1".dim1 < 18)' },
            tables: ['table1'],
        });
    });

    it('getCustomDimensionSql with custom dimension', () => {
        expect(
            getCustomBinDimensionSql({
                warehouseSqlBuilder: bigqueryClientMock,

                explore: EXPLORE,
                customDimensions:
                    METRIC_QUERY_WITH_CUSTOM_DIMENSION.compiledCustomDimensions?.filter(
                        isCustomBinDimension,
                    ),
                userAttributes: {},
                intrinsicUserAttributes: {},
            }),
        ).toMatchObject({
            ctes: [
                ` \`age_range_cte\` AS (
                    SELECT
                        FLOOR(MIN("table1".dim1)) AS min_id,
                        CEIL(MAX("table1".dim1)) AS max_id,
                        FLOOR((MAX("table1".dim1) - MIN("table1".dim1)) / 3) AS bin_width
                    FROM "db"."schema"."table1" AS \`table1\`
                )`,
            ],
            join: 'CROSS JOIN `age_range_cte`',
            exprs: {
                age_range: `CASE
                    WHEN "table1".dim1 IS NULL THEN NULL
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1)
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2)
ELSE CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2, ' - ', \`age_range_cte\`.max_id)
                    END`,
            },
            selects: {
                age_range: `CASE
                    WHEN "table1".dim1 IS NULL THEN NULL
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1)
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2)
ELSE CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2, ' - ', \`age_range_cte\`.max_id)
                    END
                    AS \`age_range\``,
                age_range_order: `CASE
                        WHEN "table1".dim1 IS NULL THEN 3
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 THEN 0
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2 THEN 1
ELSE 2
                        END
                        AS \`age_range_order\``,
            },
            tables: ['table1'],
        });
    });

    it.each([
        {
            binType: BinType.CUSTOM_GROUP as const,
            customGroups: [
                {
                    name: 'One',
                    values: [
                        { matchType: GroupValueMatchType.EXACT, value: '1' },
                    ],
                },
            ],
        },
        { binType: BinType.FIXED_WIDTH as const, binWidth: 10 },
        {
            binType: BinType.CUSTOM_RANGE as const,
            customRange: [
                { from: undefined, to: 10 },
                { from: 10, to: undefined },
            ],
        },
    ])(
        'getCustomDimensionSql returns the joined tables its base dimension references for $binType',
        (bin) => {
            const getTables = (dimensionId: string) =>
                getCustomBinDimensionSql({
                    warehouseSqlBuilder: bigqueryClientMock,
                    explore: EXPLORE,
                    customDimensions: [
                        {
                            id: 'bin',
                            name: 'Bin',
                            type: CustomDimensionType.BIN,
                            dimensionId,
                            table: 'table1',
                            ...bin,
                        },
                    ],
                    userAttributes: {},
                    intrinsicUserAttributes: {},
                })?.tables;

            expect(getTables('table1_with_reference')).toStrictEqual([
                'table1',
                'table2',
            ]);
            expect(getTables('table1_dim1')).toStrictEqual(['table1']);
        },
    );

    it('getCustomDimensionSql returns each select expression without its alias', () => {
        const result = getCustomBinDimensionSql({
            warehouseSqlBuilder: bigqueryClientMock,
            explore: EXPLORE,
            customDimensions:
                METRIC_QUERY_WITH_CUSTOM_DIMENSION.compiledCustomDimensions?.filter(
                    isCustomBinDimension,
                ),
            userAttributes: {},
            intrinsicUserAttributes: {},
        });
        expect(Object.keys(result!.selectExprs)).toEqual(
            Object.keys(result!.selects),
        );
        Object.entries(result!.selects).forEach(([id, select]) => {
            const expr = result!.selectExprs[id];
            expect(select.startsWith(expr)).toBe(true);
            expect(select.slice(expr.length).trim()).toBe(`AS \`${id}\``);
        });
    });

    it('getCustomDimensionSql with only 1 bin', () => {
        expect(
            getCustomBinDimensionSql({
                warehouseSqlBuilder: bigqueryClientMock,

                explore: EXPLORE,
                customDimensions: [
                    {
                        id: 'age_range',
                        name: 'Age range',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table1_dim1',
                        table: 'table1',
                        binType: BinType.FIXED_NUMBER,
                        binNumber: 1,
                    },
                ],
                userAttributes: {},
                intrinsicUserAttributes: {},
            }),
        ).toMatchObject({
            ctes: [
                ` \`age_range_cte\` AS (
                    SELECT
                        FLOOR(MIN("table1".dim1)) AS min_id,
                        CEIL(MAX("table1".dim1)) AS max_id,
                        FLOOR((MAX("table1".dim1) - MIN("table1".dim1)) / 1) AS bin_width
                    FROM "db"."schema"."table1" AS \`table1\`
                )`,
            ],
            join: 'CROSS JOIN `age_range_cte`',
            exprs: {
                age_range: `CONCAT(\`age_range_cte\`.min_id, ' - ', \`age_range_cte\`.max_id)`,
            },
            selects: {
                age_range: `CONCAT(\`age_range_cte\`.min_id, ' - ', \`age_range_cte\`.max_id) AS \`age_range\``,
            },
            tables: ['table1'],
        });
    });

    it('getCustomDimensionSql with sorted custom dimension', () => {
        expect(
            getCustomBinDimensionSql({
                warehouseSqlBuilder: bigqueryClientMock,
                explore: EXPLORE,
                customDimensions:
                    METRIC_QUERY_WITH_CUSTOM_DIMENSION.compiledCustomDimensions?.filter(
                        isCustomBinDimension,
                    ),
                userAttributes: {},
                intrinsicUserAttributes: {},
            }),
        ).toMatchObject({
            ctes: [
                ` \`age_range_cte\` AS (
                    SELECT
                        FLOOR(MIN("table1".dim1)) AS min_id,
                        CEIL(MAX("table1".dim1)) AS max_id,
                        FLOOR((MAX("table1".dim1) - MIN("table1".dim1)) / 3) AS bin_width
                    FROM "db"."schema"."table1" AS \`table1\`
                )`,
            ],
            join: 'CROSS JOIN `age_range_cte`',
            exprs: {
                age_range: `CASE
                    WHEN "table1".dim1 IS NULL THEN NULL
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1)
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2)
ELSE CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2, ' - ', \`age_range_cte\`.max_id)
                    END`,
            },
            selects: {
                age_range: `CASE
                    WHEN "table1".dim1 IS NULL THEN NULL
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1)
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2 THEN CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1, ' - ', \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2)
ELSE CONCAT(\`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2, ' - ', \`age_range_cte\`.max_id)
                    END
                    AS \`age_range\``,
                age_range_order: `CASE
                        WHEN "table1".dim1 IS NULL THEN 3
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 0 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 THEN 0
WHEN "table1".dim1 >= \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 1 AND "table1".dim1 < \`age_range_cte\`.min_id + \`age_range_cte\`.bin_width * 2 THEN 1
ELSE 2
                        END
                        AS \`age_range_order\``,
            },
            tables: ['table1'],
        });
    });

    it.each([0, 2.5, 1001, 1e9])(
        'getCustomDimensionSql rejects bin number %s',
        (binNumber) => {
            expect(() =>
                getCustomBinDimensionSql({
                    warehouseSqlBuilder: bigqueryClientMock,
                    explore: EXPLORE,
                    customDimensions: [
                        {
                            id: 'age_range',
                            name: 'Age range',
                            type: CustomDimensionType.BIN,
                            dimensionId: 'table1_dim1',
                            table: 'table1',
                            binType: BinType.FIXED_NUMBER,
                            binNumber,
                        },
                    ],
                    userAttributes: {},
                    intrinsicUserAttributes: {},
                }),
            ).toThrow(CompileError);
        },
    );

    it('getCustomDimensionSql accepts the maximum bin number', () => {
        const result = getCustomBinDimensionSql({
            warehouseSqlBuilder: bigqueryClientMock,
            explore: EXPLORE,
            customDimensions: [
                {
                    id: 'age_range',
                    name: 'Age range',
                    type: CustomDimensionType.BIN,
                    dimensionId: 'table1_dim1',
                    table: 'table1',
                    binType: BinType.FIXED_NUMBER,
                    binNumber: MAX_FIXED_NUMBER_BINS,
                },
            ],
            userAttributes: {},
            intrinsicUserAttributes: {},
        });
        expect(result?.selects.age_range).toContain(
            `* ${MAX_FIXED_NUMBER_BINS - 1}`,
        );
    });

    it('getCustomDimensionSql quotes the fixed number cte reference', () => {
        const result = getCustomBinDimensionSql({
            warehouseSqlBuilder: bigqueryClientMock,
            explore: EXPLORE,
            customDimensions: [
                {
                    id: 'x AS (SELECT 1), y',
                    name: 'Injected',
                    type: CustomDimensionType.BIN,
                    dimensionId: 'table1_dim1',
                    table: 'table1',
                    binType: BinType.FIXED_NUMBER,
                    binNumber: 1,
                },
            ],
            userAttributes: {},
            intrinsicUserAttributes: {},
        });
        expect(result?.ctes[0]).toMatch(/^ `x AS \(SELECT 1\), y_cte` AS \(/);
        expect(result?.join).toBe('CROSS JOIN `x AS (SELECT 1), y_cte`');
        expect(result?.exprs['x AS (SELECT 1), y']).toBe(
            "CONCAT(`x AS (SELECT 1), y_cte`.min_id, ' - ', `x AS (SELECT 1), y_cte`.max_id)",
        );
    });
});

const ignoreIndentation = (sql: string) => sql.replace(/\s+/g, ' ');
describe('Time frame sorting', () => {
    it('sortMonthName SQL', () => {
        expect(
            ignoreIndentation(sortMonthName('"table1_dim1"', false)),
        ).toStrictEqual(ignoreIndentation(MONTH_NAME_SORT_SQL));
    });
    it('sortMonthName Descending SQL', () => {
        expect(
            ignoreIndentation(sortMonthName('"table1_dim1"', true)),
        ).toStrictEqual(ignoreIndentation(MONTH_NAME_SORT_DESCENDING_SQL));
    });
    it('sortDayOfWeekName SQL for Saturday startOfWeek', () => {
        expect(
            ignoreIndentation(
                sortDayOfWeekName('"table1_dim1"', undefined, true),
            ),
        ).toStrictEqual(ignoreIndentation(WEEK_NAME_SORT_DESCENDING_SQL));
    });
    it('sortDayOfWeekName SQL for Sunday startOfWeek', () => {
        expect(
            ignoreIndentation(
                sortDayOfWeekName('"table1_dim1"', WeekDay.SUNDAY, false),
            ),
        ).toStrictEqual(ignoreIndentation(WEEK_NAME_SORT_SQL)); // same as undefined
    });

    it('sortDayOfWeekName SQL for Wednesday startOfWeek', () => {
        expect(
            ignoreIndentation(
                sortDayOfWeekName('"table1_dim1"', WeekDay.WEDNESDAY, false),
            ),
        ).toStrictEqual(
            ignoreIndentation(`(
            CASE
                WHEN "table1_dim1" = 'Sunday' THEN 5
                WHEN "table1_dim1" = 'Monday' THEN 6
                WHEN "table1_dim1" = 'Tuesday' THEN 7
                WHEN "table1_dim1" = 'Wednesday' THEN 1
                WHEN "table1_dim1" = 'Thursday' THEN 2
                WHEN "table1_dim1" = 'Friday' THEN 3
                WHEN "table1_dim1" = 'Saturday' THEN 4
                ELSE 0
            END
        )`),
        );
    });

    it('uses an already-rendered identifier without changing its escaping', () => {
        const fieldSql = '"table1_""month"""';

        const monthSql = sortMonthName(fieldSql, false);
        const daySql = sortDayOfWeekName(fieldSql, undefined, false);
        const quarterSql = sortQuarterName(fieldSql, false);

        expect(monthSql.match(/"table1_""month"""/g)).toHaveLength(12);
        expect(daySql.match(/"table1_""month"""/g)).toHaveLength(7);
        expect(quarterSql.match(/"table1_""month"""/g)).toHaveLength(4);
    });
});

describe('applyLimitToSqlQuery', () => {
    const applyLimitToSqlQuery = (args: {
        sqlQuery: string;
        limit: number | null | undefined;
    }) =>
        applyLimitToSqlQueryForAdapter({
            ...args,
            adapterType: SupportedDbtAdapter.POSTGRES,
        });

    it.each([
        // value `x'` then `-- /* y`, as each dialect escapes them
        [SupportedDbtAdapter.POSTGRES, `a IN ('x''') AND b IN ('-- /* y')`],
        [SupportedDbtAdapter.BIGQUERY, `a IN ('x\\'') AND b IN ('-- /* y')`],
        [
            SupportedDbtAdapter.POSTGRES,
            `a = $t$it's /* z */$t$ AND b IN ('-- y')`,
        ],
        [SupportedDbtAdapter.BIGQUERY, `a = '''it's''' AND b IN ('-- y')`],
        [SupportedDbtAdapter.POSTGRES, `a$$b = 1 AND b IN ('$$ -- y')`],
        [SupportedDbtAdapter.BIGQUERY, '`x\\`#y` = 1'],
        [SupportedDbtAdapter.CLICKHOUSE, '`x\\`# y` = 1'],
        [SupportedDbtAdapter.DATABRICKS, `a = r'\\' AND b IN ('-- y')`],
        // a lone backslash only escapes the quote in some dialects
        [SupportedDbtAdapter.POSTGRES, `a = '\\' AND b IN ('-- y', '*/')`],
    ])('keeps comment-like text inside %s literals', (adapterType, where) => {
        expect(
            applyLimitToSqlQueryForAdapter({
                sqlQuery: `SELECT 1 /* c */ FROM t WHERE ${where} -- it's a note`,
                limit: null,
                adapterType,
            }),
        ).toBe(`SELECT 1 FROM t WHERE ${where}`);
    });

    it.each([
        ...[
            SupportedDbtAdapter.POSTGRES,
            SupportedDbtAdapter.DUCKDB,
            SupportedDbtAdapter.REDSHIFT,
            SupportedDbtAdapter.DATABRICKS,
            SupportedDbtAdapter.SPARK,
            SupportedDbtAdapter.CLICKHOUSE,
        ].map((adapterType) => [
            adapterType,
            '/*\nSELECT 1 -- /* old */\n*/\nSELECT a',
        ]),
        [SupportedDbtAdapter.BIGQUERY, "# Don't\nSELECT a -- we'll see\n"],
        [SupportedDbtAdapter.SNOWFLAKE, "// Don't\nSELECT a -- we'll see\n"],
        [SupportedDbtAdapter.CLICKHOUSE, "# Don't\nSELECT a // we'll see\n"],
        // these don't nest comments, so a value can't close an outer one
        ...[
            SupportedDbtAdapter.BIGQUERY,
            SupportedDbtAdapter.SNOWFLAKE,
            SupportedDbtAdapter.TRINO,
            SupportedDbtAdapter.ATHENA,
        ].map((adapterType) => [adapterType, '/* x /* y */ SELECT a']),
    ] as [SupportedDbtAdapter, string][])(
        'removes %s comments',
        (adapterType, sql) => {
            expect(
                applyLimitToSqlQueryForAdapter({
                    sqlQuery: `${sql} WHERE b = '*/ -- c'`,
                    limit: 5,
                    adapterType,
                }).replace(/\s+/g, ' '),
            ).toBe("SELECT a WHERE b = '*/ -- c' LIMIT 5");
        },
    );

    it('should return the original query if limit is undefined', () => {
        const sqlQuery = 'SELECT * FROM users';
        const limit = undefined;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        expect(result).toBe(sqlQuery);
    });

    it('keeps the limit out of comments hidden by unrecognised quotes', () => {
        expect(
            applyLimitToSqlQueryForAdapter({
                sqlQuery: "SELECT $$'$$, * FROM big --'",
                limit: 5,
                adapterType: SupportedDbtAdapter.TRINO,
            }),
        ).toBe("SELECT $$'$$, * FROM big --'\nLIMIT 5");
    });

    it('should strip semicolons from the end of the query', () => {
        const sqlQuery = 'SELECT * FROM users;';
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 10';

        expect(result).toBe(expectedQuery);
    });

    it('should not strip semicolons out from subqueries', () => {
        const sqlQuery = `
            WITH subquery AS (
                SELECT * FROM orders LIMIT 10;
            )
            SELECT * FROM subquery LIMIT 25
        `;
        const limit = 15;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'WITH subquery AS ( SELECT * FROM orders LIMIT 10; ) SELECT * FROM subquery LIMIT 15';

        expect(result).toBe(expectedQuery);
    });

    it('should decrease the limit if existing limit is greater than the provided limit', () => {
        const sqlQuery = 'SELECT * FROM users LIMIT 10;';
        const limit = 5;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 5';

        expect(result).toBe(expectedQuery);
    });

    it('should keep the existing limit if it is equal to the provided limit', () => {
        const sqlQuery = 'SELECT * FROM users LIMIT 10;';
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 10';

        expect(result).toBe(expectedQuery);
    });

    it('should keep the existing limit if it is less than the provided limit', () => {
        const sqlQuery = 'SELECT * FROM users LIMIT 5;';
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 5';

        expect(result).toBe(expectedQuery);
    });

    it('should apply limit if there is no existing limit', () => {
        const sqlQuery = 'SELECT * FROM users;';
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 10';

        expect(result).toBe(expectedQuery);
    });

    it('should handle complex SQL queries correctly', () => {
        const sqlQuery = `
            SELECT name, age FROM users
            WHERE age > 18
            ORDER BY age DESC
        `;
        const limit = 5;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'SELECT name, age FROM users WHERE age > 18 ORDER BY age DESC LIMIT 5';

        expect(result).toBe(expectedQuery);
    });

    it('should decrease the outer limit when existing limit is greater than the provided limit, even in subqueries', () => {
        const sqlQuery = `
            WITH subquery AS (
                SELECT * FROM orders LIMIT 10
            )
            SELECT * FROM subquery LIMIT 25;
        `;
        const limit = 20;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'WITH subquery AS ( SELECT * FROM orders LIMIT 10 ) SELECT * FROM subquery LIMIT 20';

        expect(result).toBe(expectedQuery);
    });

    it('should keep the existing outer limit when it is less than the provided limit, even in subqueries', () => {
        const sqlQuery = `
            WITH subquery AS (
                SELECT * FROM orders LIMIT 5
            )
            SELECT * FROM subquery LIMIT 10;
        `;
        const limit = 20;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'WITH subquery AS ( SELECT * FROM orders LIMIT 5 ) SELECT * FROM subquery LIMIT 10';

        expect(result).toBe(expectedQuery);
    });

    it('should not remove LIMIT in table or field names', () => {
        const sqlQuery = `
            SELECT limit_column FROM limit_table WHERE limit_table.id = 10;
        `;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'SELECT limit_column FROM limit_table WHERE limit_table.id = 10 LIMIT 10';

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries where LIMIT is inline and with a break line', () => {
        const sqlQuery = `
            SELECT * FROM users
            LIMIT
            10
        `;
        const limit = 5;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 5';

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries with LIMIT in strings', () => {
        const sqlQuery = `
            SELECT * FROM users WHERE name = 'LIMIT 10';
        `;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = `SELECT * FROM users WHERE name = 'LIMIT 10' LIMIT 10`;

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries with LIMIT in comments', () => {
        const sqlQuery = `
            -- This is a comment with LIMIT 10
            SELECT * FROM users; /* Another comment LIMIT 20 */
        `;
        const limit = 15;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 15';

        expect(result).toBe(expectedQuery);
    });

    it('should not remove semicolons inside strings', () => {
        const sqlQuery = `SELECT * FROM users WHERE name = 'John;Doe';`;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = `SELECT * FROM users WHERE name = 'John;Doe' LIMIT 10`;

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries with LIMIT and OFFSET', () => {
        const sqlQuery = `
            SELECT * FROM users LIMIT 20 OFFSET 5;
        `;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 10 OFFSET 5';

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries with OFFSET without a LIMIT', () => {
        const sqlQuery = `
            SELECT * FROM users OFFSET 10;
        `;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users OFFSET 10 LIMIT 10';

        expect(result).toBe(expectedQuery);
    });

    it('should adjust the LIMIT but retain the original OFFSET', () => {
        const sqlQuery = `
            SELECT * FROM users LIMIT 15 OFFSET 5;
        `;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 10 OFFSET 5';

        expect(result).toBe(expectedQuery);
    });

    it('should retain OFFSET when no LIMIT is provided', () => {
        const sqlQuery = `
            SELECT * FROM users OFFSET 20;
        `;
        const limit = undefined;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users OFFSET 20';

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries with OFFSET in subqueries', () => {
        const sqlQuery = `
            WITH subquery AS (
                SELECT * FROM orders OFFSET 5
            )
            SELECT * FROM subquery LIMIT 20 OFFSET 10;
        `;
        const limit = 15;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'WITH subquery AS ( SELECT * FROM orders OFFSET 5 ) SELECT * FROM subquery LIMIT 15 OFFSET 10';

        expect(result).toBe(expectedQuery);
    });

    it('should handle queries with both LIMIT and OFFSET in strings', () => {
        const sqlQuery = `
            SELECT * FROM users WHERE name = 'LIMIT 10 OFFSET 5';
        `;
        const limit = 10;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = `SELECT * FROM users WHERE name = 'LIMIT 10 OFFSET 5' LIMIT 10`;

        expect(result).toBe(expectedQuery);
    });

    it('should correctly handle OFFSET when LIMIT and OFFSET are in comments', () => {
        const sqlQuery = `
            -- This is a comment with LIMIT 10 OFFSET 5
            SELECT * FROM users; /* Another comment LIMIT 20 OFFSET 10 */
        `;
        const limit = 15;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery = 'SELECT * FROM users LIMIT 15';

        expect(result).toBe(expectedQuery);
    });

    it('should strip semicolons and correctly handle LIMIT and OFFSET in subqueries', () => {
        const sqlQuery = `
            WITH subquery AS (
                SELECT * FROM orders LIMIT 10 OFFSET 5;
            )
            SELECT * FROM subquery LIMIT 25 OFFSET 10;
        `;
        const limit = 20;

        const result = applyLimitToSqlQuery({ sqlQuery, limit });

        const expectedQuery =
            'WITH subquery AS ( SELECT * FROM orders LIMIT 10 OFFSET 5; ) SELECT * FROM subquery LIMIT 20 OFFSET 10';

        expect(result).toBe(expectedQuery);
    });
    it.each([
        ['DESCRIBE TABLE my_table', 'DESCRIBE TABLE my_table'],
        ['SHOW CREATE TABLE my_table;', 'SHOW CREATE TABLE my_table'],
        ['DESCRIBE my_table ;;  ', 'DESCRIBE my_table'],
        ['-- inspect\n  desc my_table', 'desc my_table'],
    ])(
        'should not add a limit to metadata statement %s',
        (sqlQuery, expected) => {
            expect(applyLimitToSqlQuery({ sqlQuery, limit: 1 })).toBe(expected);
            expect(applyLimitToSqlQuery({ sqlQuery, limit: 500 })).toBe(
                expected,
            );
            expect(applyLimitToSqlQuery({ sqlQuery, limit: null })).toBe(
                expected,
            );
        },
    );

    it.each([
        [
            'SELECT description FROM my_table',
            'SELECT description FROM my_table LIMIT 1',
        ],
        [
            'SHOW search_path; SELECT * FROM my_table',
            'SHOW search_path; SELECT * FROM my_table LIMIT 1',
        ],
        [
            'DESCRIBE my_table; DELETE FROM my_table',
            'DESCRIBE my_table; DELETE FROM my_table LIMIT 1',
        ],
        ['EXPLAIN SELECT 1', 'EXPLAIN SELECT 1 LIMIT 1'],
        [
            'EXPLAIN ANALYZE DELETE FROM my_table',
            'EXPLAIN ANALYZE DELETE FROM my_table LIMIT 1',
        ],
        [
            "SHOW TABLES LIKE 'a\\'; SELECT * FROM big_table --'",
            "SHOW TABLES LIKE 'a\\'; SELECT * FROM big_table LIMIT 1",
        ],
        [
            'SHOW x # ; SELECT * FROM big_table',
            'SHOW x # ; SELECT * FROM big_table LIMIT 1',
        ],
        ["SHOW TABLES LIKE 'a;b'", "SHOW TABLES LIKE 'a;b' LIMIT 1"],
        ['DESCRIBE my_table; -- note', 'DESCRIBE my_table LIMIT 1'],
    ])('should still limit %s', (sqlQuery, expected) => {
        expect(applyLimitToSqlQuery({ sqlQuery, limit: 1 })).toBe(expected);
    });
});

describe('findMetricInflationWarnings', () => {
    it('does not ask unnested tables for a primary key but still flags parent metrics', () => {
        const result = findMetricInflationWarnings({
            tables: {
                sessions: { primaryKey: ['id'] },
                sessions__hits: {
                    nestedFrom: { parentTable: 'sessions', columnPath: 'hits' },
                },
            },
            possibleJoins: [
                {
                    table: 'sessions__hits',
                    sqlOn: 'TRUE',
                    compiledSqlOn: 'TRUE',
                    tablesReferences: ['sessions'],
                    relationship: JoinRelationship.ONE_TO_MANY,
                },
            ],
            baseTable: 'sessions',
            joinedTables: new Set(['sessions__hits']),
            metrics: [
                {
                    name: 'total_pageviews',
                    type: MetricType.SUM,
                    table: 'sessions',
                    label: 'Total pageviews',
                },
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'sessions__hits',
                    label: 'Total revenue',
                },
            ],
        });

        expect(
            result.some((warning) =>
                warning.message.includes('missing a primary key definition'),
            ),
        ).toBe(false);
        expect(result.map((warning) => warning.fields)).toEqual([
            ['sessions_total_pageviews'],
        ]);
    });

    it('should return no warnings when there are no metrics', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    tablesReferences: ['users', 'orders'],
                    relationship: JoinRelationship.ONE_TO_MANY,
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['orders']),
            metrics: [],
        });

        expect(result).toEqual([]);
    });

    it('should return no warnings when there are no joined tables', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
            },
            possibleJoins: [],
            baseTable: 'users',
            joinedTables: new Set([]),
            metrics: [
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'users',
                    label: 'Total Revenue',
                },
            ],
        });

        expect(result).toEqual([]);
    });

    it('should not warn for inflation-proof metrics (COUNT_DISTINCT, MIN, MAX)', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    tablesReferences: ['users', 'orders'],
                    relationship: JoinRelationship.ONE_TO_MANY,
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['users', 'orders']),
            metrics: [
                {
                    name: 'count_users',
                    type: MetricType.COUNT_DISTINCT,
                    table: 'users',
                    label: 'count users',
                },
                {
                    name: 'min_user',
                    type: MetricType.MIN,
                    table: 'users',
                    label: 'Min user',
                },
                {
                    name: 'max_user',
                    type: MetricType.MAX,
                    table: 'users',
                    label: 'Max user',
                },
            ],
        });

        expect(result).toEqual([]);
    });

    it('should warn for metrics with single one-to-many joins', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['users', 'orders'],
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['orders']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: 'Total users',
                },
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'orders',
                    label: 'total revenue',
                },
            ],
        });

        expect(result).toHaveLength(1);
        expect(result[0].fields?.[0]).toBe('users_total_users');
    });

    it('should warn for metrics with chained one-to-many joins', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
                order_items: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['users', 'orders'],
                },
                {
                    table: 'order_items',
                    sqlOn: 'orders.id = order_items.order_id',
                    compiledSqlOn: 'orders.id = order_items.order_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['order_items', 'orders'],
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['orders', 'order_items']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: '',
                },
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'orders',
                    label: '',
                },
                {
                    name: 'total_items',
                    type: MetricType.SUM,
                    table: 'order_items',
                    label: '',
                },
            ],
        });

        expect(result).toHaveLength(2);
        expect(result[0].fields?.[0]).toBe('users_total_users');
        expect(result[1].fields?.[0]).toBe('orders_total_revenue');
    });

    it('should warn for metrics with multiple one-to-many joins', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
                tickets: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['users', 'orders'],
                },
                {
                    table: 'tickets',
                    sqlOn: 'users.id = tickets.user_id',
                    compiledSqlOn: 'users.id = tickets.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['users', 'tickets'],
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['orders', 'tickets']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: '',
                },
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'orders',
                    label: '',
                },
                {
                    name: 'total_tickets',
                    type: MetricType.SUM,
                    table: 'tickets',
                    label: '',
                },
            ],
        });

        expect(result).toHaveLength(3);
        expect(result[0].fields?.[0]).toBe('users_total_users');
        expect(result[1].fields?.[0]).toBe('orders_total_revenue');
        expect(result[2].fields?.[0]).toBe('tickets_total_tickets');
    });

    it('should warn for joins with undefined relationship', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    tablesReferences: ['users', 'orders'],
                    // relationship not specified, should default to one-to-one
                    compiledSqlOn: 'users.id = orders.user_id',
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['orders']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: '',
                },
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'orders',
                    label: '',
                },
            ],
        });

        expect(result).toHaveLength(1);
        expect(result[0].tables?.[0]).toBe('orders');
        expect(result[0].message).toContain('missing a join relationship type');
    });

    it('should not warn for metrics with one-to-one relationships', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                user_profiles: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'user_profiles',
                    sqlOn: 'users.id = user_profiles.user_id',
                    compiledSqlOn: 'users.id = user_profiles.user_id',
                    tablesReferences: ['users', 'user_profiles'],
                    relationship: JoinRelationship.ONE_TO_ONE,
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['user_profiles']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: '',
                },
                {
                    name: 'profile_completeness',
                    type: MetricType.SUM,
                    table: 'user_profiles',
                    label: '',
                },
            ],
        });

        expect(result).toEqual([]);
    });

    it('should warn for metrics with one-to-one and one-to-many joins', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                user_profiles: { primaryKey: ['id'] },
                orders: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'user_profiles',
                    sqlOn: 'users.id = user_profiles.user_id',
                    compiledSqlOn: 'users.id = user_profiles.user_id',
                    relationship: JoinRelationship.ONE_TO_ONE,
                    tablesReferences: ['users', 'user_profiles'],
                },
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['users', 'orders'],
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['user_profiles', 'orders']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: '',
                },
                {
                    name: 'total_orders',
                    type: MetricType.SUM,
                    table: 'orders',
                    label: '',
                },
                {
                    name: 'total_user_profiles',
                    type: MetricType.SUM,
                    table: 'user_profiles',
                    label: '',
                },
            ],
        });

        expect(result).toHaveLength(2);
        expect(result[0].fields?.[0]).toBe('users_total_users');
        expect(result[1].fields?.[0]).toBe('user_profiles_total_user_profiles');
    });

    // Example in SQL:
    // SELECT *
    // FROM table_A A
    // JOIN table_C C ON C.some_field = A.some_field
    // JOIN table_B B ON B.id = A.id AND B.user_id = C.user_id
    it('should warn for metrics with one-to-many complex join', () => {
        const result = findMetricInflationWarnings({
            tables: {
                table_A: { primaryKey: ['id'] },
                table_B: { primaryKey: ['id'] },
                table_C: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'table_C',
                    sqlOn: 'table_C.some_field = table_A.some_field',
                    compiledSqlOn: 'table_C.some_field = table_A.some_field',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['table_A', 'table_C'],
                },
                {
                    table: 'table_B',
                    sqlOn: 'table_B.id = table_A.id AND table_B.user_id = table_C.user_id',
                    compiledSqlOn:
                        'table_B.id = table_A.id AND table_B.user_id = table_C.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['table_A', 'table_B', 'table_C'],
                },
            ],
            baseTable: 'table_A',
            joinedTables: new Set(['table_B', 'table_C']),
            metrics: [
                {
                    name: 'metric_a',
                    type: MetricType.SUM,
                    table: 'table_A',
                    label: '',
                },
                {
                    name: 'metric_b',
                    type: MetricType.SUM,
                    table: 'table_B',
                    label: '',
                },
                {
                    name: 'metric_c',
                    type: MetricType.SUM,
                    table: 'table_C',
                    label: '',
                },
            ],
        });

        expect(result).toHaveLength(3);
        expect(result[0].fields?.[0]).toBe('table_A_metric_a');
        expect(result[1].fields?.[0]).toBe('table_B_metric_b');
        expect(result[2].fields?.[0]).toBe('table_C_metric_c');
    });

    it('should warn for tables with missing primary key', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                orders: {}, // Missing primary key
            },
            possibleJoins: [
                {
                    table: 'orders',
                    sqlOn: 'users.id = orders.user_id',
                    compiledSqlOn: 'users.id = orders.user_id',
                    relationship: JoinRelationship.ONE_TO_MANY,
                    tablesReferences: ['users', 'orders'],
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['orders']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: 'Total users',
                },
                {
                    name: 'total_revenue',
                    type: MetricType.SUM,
                    table: 'orders',
                    label: 'Total revenue',
                },
            ],
        });

        // Should have warnings for both the missing primary key and the metric inflation
        expect(result).toHaveLength(2);

        // Check for the missing primary key warning
        const primaryKeyWarning = result.find((warning) =>
            warning.message.includes('missing a primary key definition'),
        );
        expect(primaryKeyWarning).toBeDefined();
        expect(primaryKeyWarning?.tables?.[0]).toBe('orders');

        // Check for the metric inflation warning
        const metricWarning = result.find(
            (warning) =>
                warning.fields && warning.fields[0] === 'users_total_users',
        );
        expect(metricWarning).toBeDefined();
    });

    it('should warn for all tables when there is a many-to-many relationship', () => {
        const result = findMetricInflationWarnings({
            tables: {
                users: { primaryKey: ['id'] },
                products: { primaryKey: ['id'] },
                user_products: { primaryKey: ['id'] },
            },
            possibleJoins: [
                {
                    table: 'user_products',
                    sqlOn: 'users.id = user_products.user_id',
                    compiledSqlOn: 'users.id = user_products.user_id',
                    relationship: JoinRelationship.MANY_TO_MANY,
                    tablesReferences: ['users', 'user_products'],
                },
                {
                    table: 'products',
                    sqlOn: 'user_products.product_id = products.id',
                    compiledSqlOn: 'user_products.product_id = products.id',
                    relationship: JoinRelationship.ONE_TO_ONE,
                    tablesReferences: ['user_products', 'products'],
                },
            ],
            baseTable: 'users',
            joinedTables: new Set(['user_products', 'products']),
            metrics: [
                {
                    name: 'total_users',
                    type: MetricType.SUM,
                    table: 'users',
                    label: 'Total users',
                },
                {
                    name: 'total_products',
                    type: MetricType.SUM,
                    table: 'products',
                    label: 'Total products',
                },
                {
                    name: 'total_user_products',
                    type: MetricType.SUM,
                    table: 'user_products',
                    label: 'Total user products',
                },
            ],
        });

        // Should have warnings for all tables due to many-to-many relationship
        expect(result).toHaveLength(3);

        // Check that all tables have metric inflation warnings
        const userWarning = result.find(
            (warning) =>
                warning.fields && warning.fields[0] === 'users_total_users',
        );
        expect(userWarning).toBeDefined();

        const productWarning = result.find(
            (warning) =>
                warning.fields &&
                warning.fields[0] === 'products_total_products',
        );
        expect(productWarning).toBeDefined();

        const userProductWarning = result.find(
            (warning) =>
                warning.fields &&
                warning.fields[0] === 'user_products_total_user_products',
        );
        expect(userProductWarning).toBeDefined();
    });
});

describe('getJoinedTables', () => {
    it('should handle join with alias and original name in SQL', () => {
        const explore: Explore = {
            targetDatabase: SupportedDbtAdapter.POSTGRES,
            name: 'orders',
            label: 'orders',
            baseTable: 'orders',
            tags: [],
            joinedTables: [
                {
                    table: 'users_alias',
                    sqlOn: '${users.id} = ${orders.user_id}', // references originalName "users" and another table "orders"
                    compiledSqlOn: '("users_alias".id) = ("orders".user_id)',
                    tablesReferences: ['users_alias', 'orders'],
                },
            ],
            tables: {
                users_alias: {
                    name: 'users_alias',
                    label: 'users_alias',
                    originalName: 'users',
                    database: 'db',
                    schema: 'schema',
                    sqlTable: '"db"."schema"."users"',
                    primaryKey: ['id'],
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
                orders: {
                    name: 'orders',
                    label: 'orders',
                    database: 'db',
                    schema: 'schema',
                    sqlTable: '"db"."schema"."orders"',
                    primaryKey: ['id'],
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
            },
        };

        const result = getJoinedTables(explore, ['orders', 'users_alias']);

        expect(result).toHaveLength(0); // should not include original table name
    });
    it('should return intermediary join table', () => {
        const explore: Explore = {
            targetDatabase: SupportedDbtAdapter.POSTGRES,
            name: 'orders',
            label: 'orders',
            baseTable: 'orders',
            tags: [],
            joinedTables: [
                {
                    table: 'intermediary_table',
                    sqlOn: '${intermediary_table.id} = ${orders.user_id}',
                    compiledSqlOn:
                        '("intermediary_table".id) = ("orders".user_id)',
                    tablesReferences: ['intermediary_table', 'orders'],
                },
                {
                    table: 'users',
                    sqlOn: '${users.id} = ${intermediary_table.user_id}', // joins via intermediary join
                    compiledSqlOn:
                        '("users".id) = ("intermediary_table".user_id)',
                    tablesReferences: ['users', 'intermediary_table'],
                },
            ],
            tables: {
                users: {
                    name: 'users',
                    label: 'users',
                    originalName: 'users',
                    database: 'db',
                    schema: 'schema',
                    sqlTable: '"db"."schema"."users"',
                    primaryKey: ['id'],
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
                intermediary_table: {
                    name: 'intermediary_table',
                    label: 'intermediary_table',
                    database: 'db',
                    schema: 'schema',
                    sqlTable: '"db"."schema"."intermediary_table"',
                    primaryKey: ['id'],
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
                orders: {
                    name: 'orders',
                    label: 'orders',
                    database: 'db',
                    schema: 'schema',
                    sqlTable: '"db"."schema"."orders"',
                    primaryKey: ['id'],
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
            },
        };

        const result = getJoinedTables(explore, ['orders', 'users']);

        expect(result).toContain('intermediary_table');
    });
});

describe('findUnnestCrossProductWarnings', () => {
    const tables = {
        sessions: {},
        sessions__hits: {
            nestedFrom: { parentTable: 'sessions', columnPath: 'hits' },
        },
        sessions__hits__product: {
            nestedFrom: {
                parentTable: 'sessions__hits',
                columnPath: 'hits.product',
            },
        },
        sessions__hits__promotion: {
            nestedFrom: {
                parentTable: 'sessions__hits',
                columnPath: 'hits.promotion',
            },
        },
        sessions__customDimensions: {
            nestedFrom: {
                parentTable: 'sessions',
                columnPath: 'customDimensions',
            },
        },
        users: {},
    };

    it('does not warn for a single ancestry chain of unnests', () => {
        expect(
            findUnnestCrossProductWarnings({
                tables,
                joinedTables: new Set([
                    'sessions__hits',
                    'sessions__hits__product',
                ]),
            }),
        ).toEqual([]);
    });

    it('does not warn when only regular joins are present', () => {
        expect(
            findUnnestCrossProductWarnings({
                tables,
                joinedTables: new Set(['users', 'sessions__hits']),
            }),
        ).toEqual([]);
    });

    it('warns once naming the independent unnests, not their shared ancestors', () => {
        const result = findUnnestCrossProductWarnings({
            tables,
            joinedTables: new Set([
                'sessions__hits',
                'sessions__hits__product',
                'sessions__hits__promotion',
                'sessions__customDimensions',
            ]),
        });
        expect(result).toHaveLength(1);
        expect(result[0].tables).toEqual([
            'sessions__hits__product',
            'sessions__hits__promotion',
            'sessions__customDimensions',
        ]);
        expect(result[0].message).toContain(
            'Repeated columns **"sessions__hits__product"**, **"sessions__hits__promotion"** and **"sessions__customDimensions"** are unnested together',
        );
        expect(result[0].message).not.toContain('"sessions__hits"');
    });
});

describe('findDateGrainTableCalcWarnings (GLITCH-506)', () => {
    // A day-or-coarser DATE_TRUNC of a TIMESTAMP base column: this is the
    // dimension the GLITCH-452 cast collapses to a real DATE (loses time-of-day).
    const dimensions = {
        orders_order_date_day: {
            type: DimensionType.DATE,
            timeInterval: TimeFrames.DAY,
            timeIntervalBaseDimensionType: DimensionType.TIMESTAMP,
            label: 'Order date day',
        },
        // A plain string dimension — never a cast target.
        orders_status: {
            type: DimensionType.STRING,
            label: 'Status',
        },
    };

    const sqlCalc = (name: string, sql: string): TableCalculation => ({
        name,
        displayName: name,
        sql,
    });

    it('warns when a sql calc applies sub-day ops to a cast date dimension', () => {
        const warnings = findDateGrainTableCalcWarnings({
            tableCalculations: [
                sqlCalc(
                    'hours_in',
                    'EXTRACT(HOUR FROM ${orders.order_date_day})',
                ),
            ],
            dimensions,
            useTimezoneAwareDateTrunc: true,
        });
        expect(warnings).toHaveLength(1);
        expect(warnings[0].fields).toContain('orders_order_date_day');
        expect(warnings[0].message).toMatch(/raw timestamp/i);
    });

    it('warns for + interval hours and ::timestamp casts', () => {
        expect(
            findDateGrainTableCalcWarnings({
                tableCalculations: [
                    sqlCalc(
                        'shift',
                        "${orders.order_date_day} + interval '6 hours'",
                    ),
                ],
                dimensions,
                useTimezoneAwareDateTrunc: true,
            }),
        ).toHaveLength(1);
        expect(
            findDateGrainTableCalcWarnings({
                tableCalculations: [
                    sqlCalc('recast', '${orders.order_date_day}::timestamp'),
                ],
                dimensions,
                useTimezoneAwareDateTrunc: true,
            }),
        ).toHaveLength(1);
    });

    it('does NOT warn for day-or-coarser date math (no spam)', () => {
        expect(
            findDateGrainTableCalcWarnings({
                tableCalculations: [
                    sqlCalc(
                        'next_week',
                        "${orders.order_date_day} + interval '7 days'",
                    ),
                    sqlCalc(
                        'is_nye',
                        "CASE WHEN ${orders.order_date_day} = '2024-01-01' THEN 1 END",
                    ),
                ],
                dimensions,
                useTimezoneAwareDateTrunc: true,
            }),
        ).toEqual([]);
    });

    it('does NOT warn when the timezone-aware flag is off', () => {
        expect(
            findDateGrainTableCalcWarnings({
                tableCalculations: [
                    sqlCalc(
                        'hours_in',
                        'EXTRACT(HOUR FROM ${orders.order_date_day})',
                    ),
                ],
                dimensions,
                useTimezoneAwareDateTrunc: false,
            }),
        ).toEqual([]);
    });

    it('does NOT warn for sub-day ops on a non-cast dimension', () => {
        expect(
            findDateGrainTableCalcWarnings({
                tableCalculations: [
                    sqlCalc('hours_in', 'EXTRACT(HOUR FROM ${orders.status})'),
                ],
                dimensions,
                useTimezoneAwareDateTrunc: true,
            }),
        ).toEqual([]);
    });
});
