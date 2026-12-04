import {
    CompileError,
    FilterOperator,
    UnitOfTime,
    type ParametersValuesMap,
} from '@lightdash/common';
import { warehouseClientMock } from './MetricQueryBuilder.mock';
import {
    safeReplaceParameters,
    safeReplaceParametersWithSqlBuilder,
    safeReplaceParametersWithTypes,
    unsafeReplaceParametersAsRaw,
} from './parameters';

const mockSqlBuilder = warehouseClientMock;

describe('replaceParameters', () => {
    it('should replace lightdash parameter placeholders with values', () => {
        const sql =
            'SELECT * FROM users WHERE status = ${lightdash.parameters.status}';
        const parameterValuesMap = { status: ['active', 'pending'] };
        const quoteChar = "'";
        const wrapChar = '(';

        const result = safeReplaceParameters({
            sql,
            parameterValuesMap,
            escapeString: mockSqlBuilder.escapeString,
            quoteChar,
            wrapChar,
        });

        expect(result.replacedSql).toBe(
            "(SELECT * FROM users WHERE status = 'active', 'pending')",
        );
    });

    it('should handle short alias format (ld.parameters)', () => {
        const sql =
            'SELECT * FROM orders WHERE region = ${ld.parameters.region}';
        const parameters = { region: ['US', 'EU'] };
        const quoteChar = '"';
        const wrapChar = '';

        const result = safeReplaceParameters({
            sql,
            parameterValuesMap: parameters,
            escapeString: mockSqlBuilder.escapeString,
            quoteChar,
            wrapChar,
        });

        expect(result.replacedSql).toBe(
            'SELECT * FROM orders WHERE region = "US", "EU"',
        );
    });

    it('should add missing parameter to missingReferences', () => {
        const sql =
            'SELECT * FROM users WHERE status = ${lightdash.parameters.status}';
        const parameters = {};
        const quoteChar = "'";
        const wrapChar = '(';

        const result = safeReplaceParameters({
            sql,
            parameterValuesMap: parameters,
            escapeString: mockSqlBuilder.escapeString,
            quoteChar,
            wrapChar,
        });

        expect(result.missingReferences.has('status')).toBe(true);
        expect(result.replacedSql).toBe(
            '(SELECT * FROM users WHERE status = ${lightdash.parameters.status})',
        );
    });

    it('should handle empty quote character using unsafeReplaceParametersAsRaw', () => {
        const sql =
            'SELECT * FROM users WHERE status = ${lightdash.parameters.status}';
        const parameters = { status: ['active', 'pending'] };

        const result = unsafeReplaceParametersAsRaw(sql, parameters);

        expect(result.replacedSql).toBe(
            'SELECT * FROM users WHERE status = active, pending',
        );
    });

    it('should use sqlBuilder to escape parameters when provided', () => {
        const sql =
            'SELECT * FROM users WHERE name = ${lightdash.parameters.name}';
        const parameters = { name: "O'Reilly" };

        const result = safeReplaceParametersWithSqlBuilder(
            sql,
            parameters,
            mockSqlBuilder,
        );

        // SnowflakeSqlBuilder doubles single quotes
        expect(result.replacedSql).toBe(
            "SELECT * FROM users WHERE name = 'O''Reilly'",
        );
    });
});

describe('safeReplaceParametersWithSqlBuilder', () => {
    it('should reject nested array parameters before replacing SQL', () => {
        const sql = 'SELECT ${lightdash.parameters.inj} FROM sensitive_table';
        const parameters = {
            inj: [["coupon') OR TRUE --"]],
        } as unknown as ParametersValuesMap;

        expect(() =>
            safeReplaceParametersWithSqlBuilder(
                sql,
                parameters,
                mockSqlBuilder,
            ),
        ).toThrowError(CompileError);
    });

    it('should preserve mixed primitive arrays for typed parameter validation', () => {
        const sql =
            'SELECT ${lightdash.parameters.values} FROM sensitive_table';
        const parameters = {
            values: ['coupon', 2],
        } as unknown as ParametersValuesMap;

        expect(
            safeReplaceParametersWithSqlBuilder(sql, parameters, mockSqlBuilder)
                .replacedSql,
        ).toBe("SELECT 'coupon', 2 FROM sensitive_table");
    });

    it('should escape single quote in string parameter to prevent SQL injection', () => {
        const sql =
            'SELECT * FROM users WHERE name = ${lightdash.parameters.name}';
        const parameters = { name: "O'Reilly" };

        const result = safeReplaceParametersWithSqlBuilder(
            sql,
            parameters,
            mockSqlBuilder,
        );

        // SnowflakeSqlBuilder doubles single quotes
        expect(result.replacedSql).toBe(
            "SELECT * FROM users WHERE name = 'O''Reilly'",
        );
    });

    it('should escape SQL injection attempt in array parameter', () => {
        const sql =
            'SELECT * FROM users WHERE status IN (${lightdash.parameters.status})';
        const parameters = {
            status: ['active', "pending'; DROP TABLE users; --"],
        };

        const result = safeReplaceParametersWithSqlBuilder(
            sql,
            parameters,
            mockSqlBuilder,
        );

        expect(result.replacedSql).toBe(
            "SELECT * FROM users WHERE status IN ('active', 'pending''; DROP TABLE users; --')",
        );
    });

    it('does not interpret replacement tokens inside parameter values', () => {
        const result = safeReplaceParametersWithSqlBuilder(
            'SELECT ${ld.parameters.value}',
            { value: "$' suffix" },
            mockSqlBuilder,
        );

        expect(result.replacedSql).toBe("SELECT '$'' suffix'");
    });

    it('does not expand references inside parameter values', () => {
        const sql = 'SELECT ${ld.parameters.a}, ${ld.parameters.b}';
        const parameterValuesMap = {
            a: 'x${ld.parameters.b}${ld.parameters.n}',
            b: '{{ "y" }}',
            n: 1,
        };
        const expected =
            "SELECT 'x${ld.parameters.b}${ld.parameters.n}', '{{ \"y\" }}'";

        expect(
            safeReplaceParametersWithSqlBuilder(
                sql,
                parameterValuesMap,
                mockSqlBuilder,
            ).replacedSql,
        ).toBe(expected);
        expect(
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap,
                parameterDefinitions: { n: { label: 'n', type: 'number' } },
                sqlBuilder: mockSqlBuilder,
            }).replacedSql,
        ).toBe(expected);
    });
});

describe('unsafeReplaceParametersAsRaw', () => {
    it('leaves escaping to the caller', () => {
        const sql = 'SELECT * FROM users WHERE id = ${lightdash.parameters.id}';
        const parameters = { id: '1; DROP TABLE users; --' };

        const result = unsafeReplaceParametersAsRaw(sql, parameters);

        expect(result.replacedSql).toBe(
            'SELECT * FROM users WHERE id = 1; DROP TABLE users; --',
        );
    });
});

describe('safeReplaceParametersWithTypes', () => {
    it('should reject nested Liquid parameter arrays before rendering SQL', () => {
        const sql =
            '{% if ld.parameters.inj %}{{ ld.parameters.inj }}{% endif %}';
        const parameters = {
            inj: [["coupon') OR TRUE --"]],
        } as unknown as ParametersValuesMap;

        expect(() =>
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: parameters,
                sqlBuilder: mockSqlBuilder,
            }),
        ).toThrowError(CompileError);
    });

    it('compares Liquid values as typed but keeps their output inert', () => {
        const value = '{draft}${x}';
        const reference = '${ld.parameters.a}';
        expect(
            safeReplaceParametersWithTypes({
                sql: `{% if ld.parameters.a == '${value}' %}'{{ ld.parameters.b }}{% echo ld.parameters.b %}', ${reference}{% endif %}`,
                parameterValuesMap: { a: value, b: reference },
                sqlBuilder: mockSqlBuilder,
            }).replacedSql,
        ).toBe(`'${reference}${reference}', '${value}'`);
    });

    it('should not wrap number parameters in quotes', () => {
        const sql =
            'SELECT * FROM users WHERE id = ${lightdash.parameters.user_id}';
        const parameters = { user_id: 123 };
        const parameterDefinitions = {
            user_id: {
                label: 'User ID',
                type: 'number' as const,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe('SELECT * FROM users WHERE id = 123');
    });

    it('should handle number arrays without quotes', () => {
        const sql =
            'SELECT * FROM users WHERE id IN (${lightdash.parameters.user_ids})';
        const parameters = { user_ids: [1, 2, 3] };
        const parameterDefinitions = {
            user_ids: {
                label: 'User IDs',
                type: 'number' as const,
                multiple: true,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe(
            'SELECT * FROM users WHERE id IN (1, 2, 3)',
        );
    });

    it('should still wrap string parameters in quotes', () => {
        const sql =
            'SELECT * FROM users WHERE name = ${lightdash.parameters.user_name}';
        const parameters = { user_name: "O'Reilly" };
        const parameterDefinitions = {
            user_name: {
                label: 'User Name',
                type: 'string' as const,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe(
            "SELECT * FROM users WHERE name = 'O''Reilly'",
        );
    });

    it('should default to string type when no definition provided', () => {
        const sql =
            'SELECT * FROM users WHERE status = ${lightdash.parameters.status}';
        const parameters = { status: 'active' };
        const parameterDefinitions = undefined;

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe(
            "SELECT * FROM users WHERE status = 'active'",
        );
    });

    it('should handle mixed parameter types in same query', () => {
        const sql =
            'SELECT * FROM users WHERE id = ${lightdash.parameters.user_id} AND status = ${lightdash.parameters.status}';
        const parameters = { user_id: 42, status: 'active' };
        const parameterDefinitions = {
            user_id: {
                label: 'User ID',
                type: 'number' as const,
            },
            status: {
                label: 'Status',
                type: 'string' as const,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe(
            "SELECT * FROM users WHERE id = 42 AND status = 'active'",
        );
    });

    it('should convert string numbers to numbers for number parameters', () => {
        const sql =
            'SELECT * FROM users WHERE id = ${lightdash.parameters.user_id}';
        const parameters = { user_id: '123' }; // String that should be converted to number
        const parameterDefinitions = {
            user_id: {
                label: 'User ID',
                type: 'number' as const,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe('SELECT * FROM users WHERE id = 123');
    });

    it('should throw error for invalid number parameter values', () => {
        const sql =
            'SELECT * FROM users WHERE id = ${lightdash.parameters.user_id}';
        const parameterDefinitions = {
            user_id: {
                label: 'User ID',
                type: 'number' as const,
            },
        };

        // Test SQL injection attempt
        const sqlInjectionParams = { user_id: '1; DROP TABLE users; --' };
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: sqlInjectionParams,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow(
            'Invalid number parameter: "1; DROP TABLE users; --" is not a valid number',
        );

        // Test invalid string
        const invalidStringParams = { user_id: 'not_a_number' };
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: invalidStringParams,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow(
            'Invalid number parameter: "not_a_number" is not a valid number',
        );

        // Test NaN
        const nanParams = { user_id: NaN };
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: nanParams,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow('Invalid number parameter: "NaN" is not a valid number');

        // Test Infinity
        const infinityParams = { user_id: Infinity };
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: infinityParams,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow(
            'Invalid number parameter: "Infinity" is not a valid number',
        );
    });

    it('should throw error for invalid number array parameter values', () => {
        const sql =
            'SELECT * FROM users WHERE id IN (${lightdash.parameters.user_ids})';
        const parameterDefinitions = {
            user_ids: {
                label: 'User IDs',
                type: 'number' as const,
                multiple: true,
            },
        };

        // Test array with SQL injection attempt
        const sqlInjectionParams = {
            user_ids: [1, '2; DROP TABLE users; --', 3],
        } as ParametersValuesMap;
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: sqlInjectionParams,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow(
            'Invalid number parameter: "2; DROP TABLE users; --" is not a valid number',
        );

        // Test array with invalid values
        const invalidParams = {
            user_ids: [1, 'invalid', 3],
        } as ParametersValuesMap;
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: invalidParams,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow('Invalid number parameter: "invalid" is not a valid number');
    });

    it('should wrap date parameters with CAST to DATE', () => {
        const sql =
            'SELECT * FROM orders WHERE order_date >= ${lightdash.parameters.start_date}';
        const parameters = { start_date: '2025-08-06' };
        const parameterDefinitions = {
            start_date: {
                label: 'Start Date',
                type: 'date' as const,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe(
            "SELECT * FROM orders WHERE order_date >= CAST('2025-08-06' AS DATE)",
        );
    });

    it('should reject date parameters with SQL injection attempts', () => {
        const sql =
            'SELECT * FROM orders WHERE order_date = ${lightdash.parameters.order_date}';
        const parameters = {
            order_date: "2025-08-06'; DROP TABLE orders; --",
        };
        const parameterDefinitions = {
            order_date: {
                label: 'Order Date',
                type: 'date' as const,
            },
        };

        // SQL injection attempts should be rejected by date validation
        expect(() => {
            safeReplaceParametersWithTypes({
                sql,
                parameterValuesMap: parameters,
                parameterDefinitions,
                sqlBuilder: mockSqlBuilder,
            });
        }).toThrow(
            'Invalid date parameter: "2025-08-06\'; DROP TABLE orders; --" is not a valid ISO 8601 date (YYYY-MM-DD)',
        );
    });

    it.each([
        { description: 'invalid date format', testDate: '08/06/2025' },
        { description: 'not-a-date', testDate: 'invalid date string' },
        { description: 'impossible date', testDate: '2025-02-30' },
    ])(
        'should throw error for $description: $testDate',
        ({ description, testDate }) => {
            const sql =
                'SELECT * FROM orders WHERE order_date = ${lightdash.parameters.order_date}';
            const parameterDefinitions = {
                order_date: {
                    label: 'Order Date',
                    type: 'date' as const,
                },
            };

            // Test invalid date format
            const invalidFormatParams = { order_date: testDate };
            expect(() => {
                safeReplaceParametersWithTypes({
                    sql,
                    parameterValuesMap: invalidFormatParams,
                    parameterDefinitions,
                    sqlBuilder: mockSqlBuilder,
                });
            }).toThrow(
                `Invalid date parameter: "${testDate}" is not a valid ISO 8601 date (YYYY-MM-DD)`,
            );
        },
    );

    it('should handle mixed parameter types including dates', () => {
        const sql =
            'SELECT * FROM orders WHERE user_id = ${lightdash.parameters.user_id} AND order_date >= ${lightdash.parameters.start_date} AND status = ${lightdash.parameters.status}';
        const parameters = {
            user_id: 42,
            start_date: '2025-01-01',
            status: 'active',
        };
        const parameterDefinitions = {
            user_id: {
                label: 'User ID',
                type: 'number' as const,
            },
            start_date: {
                label: 'Start Date',
                type: 'date' as const,
            },
            status: {
                label: 'Status',
                type: 'string' as const,
            },
        };

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: parameters,
            parameterDefinitions,
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe(
            "SELECT * FROM orders WHERE user_id = 42 AND order_date >= CAST('2025-01-01' AS DATE) AND status = 'active'",
        );
    });

    it('substitutes an empty reserved parameter as an empty value, not missing', () => {
        // An unapplied date_zoom resolves to '', a valid value rather than a missing one.
        const sql = 'SELECT ${ld.parameters.date_zoom} AS grain';

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: { date_zoom: '' },
            parameterDefinitions: {
                date_zoom: { label: 'Date zoom', type: 'string' as const },
            },
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.replacedSql).toBe("SELECT '' AS grain");
        expect(result.missingReferences.has('date_zoom')).toBe(false);
    });

    it('still treats an empty non-reserved parameter as missing', () => {
        const sql = 'SELECT ${ld.parameters.region} AS region';

        const result = safeReplaceParametersWithTypes({
            sql,
            parameterValuesMap: { region: '' },
            parameterDefinitions: {
                region: { label: 'Region', type: 'string' as const },
            },
            sqlBuilder: mockSqlBuilder,
        });

        expect(result.missingReferences.has('region')).toBe(true);
    });
});

describe('date range values on paths that do not resolve them', () => {
    it('leaves .start/.end missing instead of failing on the range value', () => {
        const result = safeReplaceParametersWithSqlBuilder(
            'SELECT ${ld.parameters.period.start}, ${ld.parameters.region}',
            {
                period: {
                    operator: FilterOperator.IN_THE_CURRENT,
                    values: [1],
                    settings: { unitOfTime: UnitOfTime.months },
                },
                region: 'EU',
            },
            mockSqlBuilder,
        );
        expect(result.replacedSql).toBe(
            "SELECT ${ld.parameters.period.start}, 'EU'",
        );
        expect([...result.missingReferences]).toEqual(['period.start']);
    });
});
