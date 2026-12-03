import {
    DashboardFilterRule,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import { SqlQueryBuilder } from './SqlQueryBuilder';
import {
    DEFAULT_CONFIG,
    MULTI_FIELD_REFERENCE_MAP,
    QUERY_WITH_EMPTY_SELECT_SQL,
    QUERY_WITH_FILTER_SQL,
    QUERY_WITH_LIMIT_OFFSET_MIN_SQL,
    QUERY_WITH_LIMIT_OFFSET_SQL,
    QUERY_WITH_LIMIT_ONLY_LIMIT_SQL,
    QUERY_WITH_LIMIT_SQL,
    QUERY_WITH_NESTED_FILTERS_SQL,
    QUERY_WITH_TWO_FILTERS_SQL,
    SECOND_FILTER_RULE,
    SIMPLE_FILTER_RULE,
    SIMPLE_QUERY_SQL,
    SIMPLE_REFERENCE_MAP,
    UNWRAPPED_FROM_SUBQUERY_SQL,
    UNWRAPPED_FROM_SUBQUERY_WITH_COMMENTS_SQL,
} from './SqlQueryBuilder.mocks';

describe('SqlQueryBuilder class', () => {
    describe('constructor', () => {
        it('should initialize with minimal arguments', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: {},
                    select: [],
                    from: { name: 'test_table' },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder).toBeDefined();
            expect(queryBuilder.toSql()).toBe(QUERY_WITH_EMPTY_SELECT_SQL);
        });

        it('should initialize with all arguments', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: { name: 'test_table' },
                    filters: {
                        id: 'filter_group_1',
                        and: [SIMPLE_FILTER_RULE, SECOND_FILTER_RULE],
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder).toBeDefined();
            // We're not testing the SQL output here as it will be covered in other tests
        });
    });

    describe('SQL generation', () => {
        it('should generate correct SQL for a simple query', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: { name: 'test_table' },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(SIMPLE_QUERY_SQL);
        });

        it('should generate correct SQL for a query with filters', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: { name: 'test_table' },
                    filters: {
                        id: 'filter_group_1',
                        and: [SIMPLE_FILTER_RULE],
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(QUERY_WITH_FILTER_SQL);
        });

        it('should generate correct SQL for a query with two filters', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: { name: 'test_table' },
                    filters: {
                        id: 'filter_group_1',
                        and: [SIMPLE_FILTER_RULE, SECOND_FILTER_RULE],
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(QUERY_WITH_TWO_FILTERS_SQL);
        });

        it('should generate correct SQL for a query with a subquery in FROM', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: {
                        test_field: {
                            type: DimensionType.STRING,
                            sql: '"test_field"',
                        },
                    },
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT test_field FROM source_table WHERE test_field IS NOT NULL',
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(UNWRAPPED_FROM_SUBQUERY_SQL);
        });

        it('should handle SQL with semicolons and comments in FROM', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: {
                        test_field: {
                            type: DimensionType.STRING,
                            sql: '"test_field"',
                        },
                    },
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT test_field FROM source_table WHERE test_field IS NOT NULL; -- This is a comment\n/* This is a\n   multi-line comment */',
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(
                UNWRAPPED_FROM_SUBQUERY_WITH_COMMENTS_SQL,
            );
        });

        it.each([
            [{ p: 7 }, "IN ('7')", []],
            [{ p: [7] }, "IN ('7')", []],
            [{ p: '' }, "IN ('${ld.parameters.p}')", ['p']],
            [{ p: 'a' }, "IN ('${ld.parameters.p}')", []],
            [{}, "IN ('${ld.parameters.p}')", ['p']],
        ])(
            'should filter by a parameter reference with %j',
            (parameters, expected, missing) => {
                const queryBuilder = new SqlQueryBuilder(
                    {
                        referenceMap: SIMPLE_REFERENCE_MAP,
                        select: ['test_field'],
                        from: { name: 'test_table' },
                        filters: {
                            id: 'filter_group_1',
                            and: [
                                {
                                    ...SIMPLE_FILTER_RULE,
                                    operator: FilterOperator.EQUALS,
                                    values: ['${ld.parameters.p}'],
                                },
                            ],
                        },
                        parameters,
                        limit: undefined,
                    },
                    DEFAULT_CONFIG,
                );
                const result = queryBuilder.getSqlAndReferences();
                expect(result.sql).toContain(expected);
                expect([...result.missingParameterReferences]).toEqual(missing);
            },
        );

        it('should hoist a parameterized script prelude before filtering', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'DECLARE suffix STRING DEFAULT ${ld.parameters.suffix}; SELECT test_field FROM source_table',
                    },
                    filters: {
                        id: 'filter_group_1',
                        and: [SIMPLE_FILTER_RULE],
                    },
                    parameters: { suffix: 'active' },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );

            const { sql, parameterReferences, usedParameters } =
                queryBuilder.getSqlAndReferences();

            expect(sql).toMatch(/^DECLARE suffix STRING DEFAULT 'active';\n/);
            expect(sql).not.toContain('(DECLARE');
            expect(sql).toContain(
                'FROM (\nSELECT test_field FROM source_table\n) AS "subquery"',
            );
            expect(parameterReferences).toEqual(['suffix']);
            expect(usedParameters).toEqual({ suffix: 'active' });
        });
    });

    // toSql tests have been moved to the 'SQL generation' section

    describe('complex scenarios', () => {
        it('should generate SQL with nested filter groups', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: MULTI_FIELD_REFERENCE_MAP,
                    select: ['field1', 'field2', 'field3'],
                    from: { name: 'table' },
                    filters: {
                        id: 'filter_group_4',
                        and: [
                            {
                                id: 'filter1',
                                target: { fieldId: 'field1' },
                                operator: FilterOperator.EQUALS,
                                values: ['value1'],
                                settings: {},
                                disabled: false,
                            } as DashboardFilterRule,
                            {
                                id: 'nested_or_group',
                                or: [
                                    {
                                        id: 'filter2',
                                        target: { fieldId: 'field2' },
                                        operator: FilterOperator.GREATER_THAN,
                                        values: [10],
                                        settings: {},
                                        disabled: false,
                                    } as DashboardFilterRule,
                                    {
                                        id: 'filter3',
                                        target: { fieldId: 'field3' },
                                        operator: FilterOperator.EQUALS,
                                        values: [true],
                                        settings: {},
                                        disabled: false,
                                    } as DashboardFilterRule,
                                ],
                            },
                        ],
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(QUERY_WITH_NESTED_FILTERS_SQL);
        });

        it('should handle empty select list by selecting all columns', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: {},
                    select: [],
                    from: { name: 'test_table' },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(queryBuilder.toSql()).toBe(QUERY_WITH_EMPTY_SELECT_SQL);
        });
    });

    describe('limit and offset functionality', () => {
        it('should return query without LIMIT when no limit is set', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: { name: 'test_table' },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toBe(SIMPLE_QUERY_SQL);
        });

        it('should generate simple LIMIT clause when only limit is set', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: { name: 'test_table' },
                    limit: 100,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toBe(QUERY_WITH_LIMIT_SQL);
        });

        it('should handle limit when limitOffset is found in subquery', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT * FROM source_table WHERE field IS NOT NULL LIMIT 200 OFFSET 10',
                    },
                    limit: 50,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toBe(QUERY_WITH_LIMIT_OFFSET_SQL);
        });

        it('should use the minimum of existing limit and new limit', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT * FROM source_table WHERE field IS NOT NULL LIMIT 30 OFFSET 5',
                    },
                    limit: 100,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toBe(QUERY_WITH_LIMIT_OFFSET_MIN_SQL);
        });

        it('should handle limitOffset with only limit (no offset) in subquery', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT * FROM source_table WHERE field IS NOT NULL LIMIT 75',
                    },
                    limit: 100,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toBe(QUERY_WITH_LIMIT_ONLY_LIMIT_SQL);
        });

        it('should preserve original SQL LIMIT when no limit parameter is provided', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT * FROM source_table LIMIT 1',
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toContain('LIMIT 1');
        });

        it('should preserve original SQL LIMIT with OFFSET when no limit parameter is provided', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT * FROM source_table LIMIT 10 OFFSET 5',
                    },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );

            expect(queryBuilder.toSql()).toContain('LIMIT 10 OFFSET 5');
        });

        // PROD-7880: an outer LIMIT applied after a subquery wrap lets the
        // optimizer drop the user's ORDER BY, returning arbitrary rows. The
        // builder must keep ORDER BY adjacent to LIMIT in the emitted SQL.
        it('should keep user ORDER BY adjacent to LIMIT (no subquery wrap)', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: SIMPLE_REFERENCE_MAP,
                    select: ['test_field'],
                    from: {
                        name: 'subquery',
                        sql: 'SELECT badge, COUNT(DISTINCT user_id) AS active_profiles FROM exploded GROUP BY 1 ORDER BY active_profiles DESC, badge ASC LIMIT 5',
                    },
                    limit: 500,
                },
                DEFAULT_CONFIG,
            );

            const sql = queryBuilder.toSql();
            expect(sql).not.toMatch(/\)\s*AS\s*"sql_query"/i);
            expect(sql).not.toMatch(/\)\s*AS\s*"subquery"/i);
            expect(sql).toMatch(
                /ORDER BY active_profiles DESC, badge ASC\s+LIMIT 5\s*$/i,
            );
        });
    });

    describe('error handling', () => {
        it('should throw an error for unknown reference', () => {
            const queryBuilder = new SqlQueryBuilder(
                {
                    referenceMap: {},
                    select: ['unknown_field'],
                    from: { name: 'test_table' },
                    limit: undefined,
                },
                DEFAULT_CONFIG,
            );
            expect(() => queryBuilder.toSql()).toThrow(
                'Unknown reference: unknown_field',
            );
        });
    });
});
