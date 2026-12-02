import { DimensionType, FilterOperator } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { mockOrdersExplore } from '../validationExplore.mock';
import { formatFilterExpressionError } from './renderFilterExpressionError';
import { resolveSearchFieldValuesFilterExpression } from './resolveFilterExpressionArgs';

describe('resolveSearchFieldValuesFilterExpression', () => {
    it('resolves an AND dimension expression', () => {
        const result = resolveSearchFieldValuesFilterExpression({
            expressionInput:
                'orders_customer_name equals=Alice AND orders_amount greaterThan=100',
            explore: mockOrdersExplore,
            dateValues: { kind: 'raw' },
        });

        expect(result.success).toBe(true);
        if (!result.success) return;
        expect(result.data.dimensions).toMatchObject({
            and: [
                {
                    target: { fieldId: 'orders_customer_name' },
                    operator: FilterOperator.EQUALS,
                    values: ['Alice'],
                },
                {
                    target: { fieldId: 'orders_amount' },
                    operator: FilterOperator.GREATER_THAN,
                    values: [100],
                },
            ],
        });
        expect(result.data.metrics).toMatchObject({ and: [] });
        expect(result.data.tableCalculations).toMatchObject({ and: [] });
    });

    it('returns a typed error for OR', () => {
        const result = resolveSearchFieldValuesFilterExpression({
            expressionInput:
                'orders_customer_name equals=Alice OR orders_customer_name equals=Bob',
            explore: mockOrdersExplore,
            dateValues: { kind: 'raw' },
        });

        expect(result.success).toBe(false);
        if (result.success) return;
        expect(formatFilterExpressionError(result.error))
            .toMatchInlineSnapshot(`
          "[FILTER_EXPRESSION_SEARCH_FIELD_VALUES_OR]
          Invalid dimension filter expression.

          Location: line 1, column 38
          Problem: Field-value search filter rules are always combined with AND and cannot use OR.
          How to fix: Keep only dimension rules that should all scope the value search, joined with AND."
        `);
    });

    it('returns the existing typed category error for metrics', () => {
        const result = resolveSearchFieldValuesFilterExpression({
            expressionInput: 'orders_total_revenue greaterThan=100',
            explore: mockOrdersExplore,
            dateValues: { kind: 'raw' },
        });

        expect(result.success).toBe(false);
        if (result.success) return;
        expect(result.error.code).toBe('FILTER_EXPRESSION_WRONG_CATEGORY');
    });

    describe('date-only values on timestamp fields', () => {
        const ordersTable = mockOrdersExplore.tables.orders;
        const timestampExplore = {
            ...mockOrdersExplore,
            tables: {
                ...mockOrdersExplore.tables,
                orders: {
                    ...ordersTable,
                    dimensions: {
                        ...ordersTable.dimensions,
                        created_at: {
                            ...ordersTable.dimensions.order_date,
                            type: DimensionType.TIMESTAMP,
                            name: 'created_at',
                            label: 'Created At',
                            sql: '${TABLE}.created_at',
                            compiledSql: 'orders.created_at',
                        },
                    },
                },
            },
        };
        const resolveValues = (
            dateValues: Parameters<
                typeof resolveSearchFieldValuesFilterExpression
            >[0]['dateValues'],
        ) => {
            const result = resolveSearchFieldValuesFilterExpression({
                expressionInput: 'orders_created_at lessThanOrEqual=2025-01-31',
                explore: timestampExplore,
                dateValues,
            });
            if (!result.success) throw new Error(result.error.code);
            return result.data.dimensions;
        };

        it.each([
            [null, '2025-01-31T23:59:59.999Z'],
            ['Asia/Tokyo', '2025-01-31T14:59:59.999Z'],
        ])(
            'reads an inclusive upper bound as the whole day in %s',
            (timezone, end) => {
                expect(
                    resolveValues({ kind: 'anchored', timezone }),
                ).toMatchObject({ and: [{ values: [end] }] });
            },
        );

        it('keeps raw dates for chart edits', () => {
            expect(resolveValues({ kind: 'raw' })).toMatchObject({
                and: [{ values: ['2025-01-31'] }],
            });
        });
    });
});
