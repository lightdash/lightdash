// @vitest-environment jsdom
import {
    DimensionType,
    FieldType,
    MetricType,
    TableCalculationType,
    type RawResultRow,
    type ResultRow,
    type ResultValue,
} from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { type CellContext } from '@tanstack/react-table';
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import barClasses from './TableCellBar.module.css';
import {
    formatCellContent,
    formatResultsTableCell,
    getJsonCellValue,
    getFormattedValueCell,
    getTableRowsResolvedDateRanges,
    getJsonLikeString,
    getValueCell,
} from './useColumns';

/* eslint-disable testing-library/no-container */
/* eslint-disable testing-library/no-node-access */
// Note: We need to use container.querySelector for testing bar chart implementation details
// (checking if bar elements exist and have correct styles). These are not semantic elements
// with roles, so Testing Library's role-based queries don't apply here.

// Helper to create a mock cell context
const createMockCellContext = ({
    columnId,
    value,
    minMaxMap,
    columnProperties,
    barLabelMaxMap,
    item,
}: {
    columnId: string;
    value: ResultValue;
    minMaxMap?: Record<string, { min: number; max: number }>;
    columnProperties?: Record<
        string,
        {
            displayStyle?: 'text' | 'bar';
            color?: string;
            negativeColor?: string;
        }
    >;
    barLabelMaxMap?: Record<string, string>;
    item?: any;
}): CellContext<ResultRow, { value: ResultValue }> => {
    return {
        getValue: () => ({ value }),
        column: {
            id: columnId,
            columnDef: {
                meta: item ? { item } : undefined,
            },
        },
        table: {
            options: {
                meta: {
                    minMaxMap,
                    columnProperties,
                    barLabelMaxMap,
                },
            },
        },
    } as any;
};

// Helper to render components with MantineProvider
const renderWithMantine = (component: React.ReactElement) => {
    return render(<MantineProvider env="test">{component}</MantineProvider>);
};

describe('JSON cell inspection', () => {
    test('detects objects and arrays without parsing strings', () => {
        expect(getJsonCellValue({ foo: 'bar' })).toEqual({ foo: 'bar' });
        expect(getJsonCellValue('[{"foo":"bar"}]')).toBeUndefined();
        expect(getJsonCellValue('"json string"')).toBeUndefined();
    });

    test('detects JSON-like object and array strings', () => {
        expect(getJsonLikeString('[{"foo":"bar"}]')).toEqual([{ foo: 'bar' }]);
        expect(getJsonLikeString('not json')).toBeUndefined();
        expect(getJsonLikeString('"json string"')).toBeUndefined();
        expect(getJsonLikeString(' true ')).toBeUndefined();
    });

    test('renders JSON-like result strings as their literal value', () => {
        const context = createMockCellContext({
            columnId: 'array_like_string',
            value: {
                raw: '[5,5]',
                formatted: '[5,5]',
            },
        });

        const result = getFormattedValueCell(context, undefined, {
            enableJsonViewer: true,
        });
        renderWithMantine(result as React.ReactElement);

        expect(screen.getByText('[5,5]')).toBeInTheDocument();
    });

    test('renders JSON-like SQL Runner strings as their literal value', () => {
        const context = {
            getValue: () => '[5,5]',
            column: { id: 'array_like_string', columnDef: {} },
            table: { options: { meta: {} } },
        } as CellContext<RawResultRow, string>;

        const result = getValueCell(context, undefined, {
            enableJsonViewer: true,
        });
        renderWithMantine(result as React.ReactElement);

        expect(screen.getByText('[5,5]')).toBeInTheDocument();
    });

    test('keeps collapsed previews for structured result values', () => {
        const context = createMockCellContext({
            columnId: 'array_value',
            value: {
                raw: [5, 5],
                formatted: '[object Object]',
            } as ResultValue,
        });

        const result = getFormattedValueCell(context, undefined, {
            enableJsonViewer: true,
        });
        renderWithMantine(result as React.ReactElement);

        expect(screen.getByText('[...] 2')).toBeInTheDocument();
    });
});

describe('getFormattedValueCell - Bar Chart Display', () => {
    test('should render bar for positive number when displayStyle is bar', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 75,
                formatted: '$75',
            },
            minMaxMap: {
                revenue: { min: 0, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Should have a bar element (div with grid display)
        const gridContainer = container.querySelector(`.${barClasses.layout}`);
        expect(gridContainer).toBeTruthy();

        // Should have a bar element (the colored box)
        const barElement = container.querySelector('div[style*="width: 75%"]');
        expect(barElement).toBeTruthy();

        // Should display the formatted value
        expect(screen.getByText('$75')).toBeInTheDocument();

        // Bar width should be 75% (75 out of 100)
        const style = barElement?.getAttribute('style') || '';
        expect(style).toContain('width: 75%');
        // Should have background color
        expect(style).toContain('background');
    });

    test('renders a left-growing diverging bar for negative values (PROD-8704)', () => {
        // min=-100, max=100 => zero baseline at 50%. value=-25 => bar width
        // 12.5% (25/200), anchored with its right edge on the zero line.
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: -25,
                formatted: '-$25',
            },
            minMaxMap: {
                revenue: { min: -100, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        const barElement = container.querySelector(
            'div[style*="width: 12.5%"]',
        );
        expect(barElement).toBeTruthy();

        const style = barElement?.getAttribute('style') || '';
        // Right edge pinned to the zero baseline (at 50%), growing leftward
        expect(style).toContain('right: 50%');
        expect(style).toContain('background');

        // Zero baseline divider is rendered at 50%
        const zeroLine = container.querySelector('div[style*="left: 50%"]');
        expect(zeroLine).toBeTruthy();

        // Should still display the formatted value
        expect(screen.getByText('-$25')).toBeInTheDocument();
    });

    test('renders a right-growing diverging bar anchored at zero for positive values (PROD-8704)', () => {
        // min=-100, max=100 => zero baseline at 50%. value=25 => bar width
        // 12.5% (25/200), anchored with its left edge on the zero line.
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 25,
                formatted: '$25',
            },
            minMaxMap: {
                revenue: { min: -100, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        const barElement = container.querySelector(
            'div[style*="width: 12.5%"]',
        );
        expect(barElement).toBeTruthy();

        const style = barElement?.getAttribute('style') || '';
        // Left edge pinned to the zero baseline (at 50%), growing rightward
        expect(style).toContain('left: 50%');
        expect(style).toContain('background');
    });

    test('positions the diverging zero baseline proportionally, not centered (PROD-8704)', () => {
        // min=-20, max=80 => zero baseline at (0 - -20)/100 = 20%, closer to
        // the left because the positive side dominates.
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 80,
                formatted: '$80',
            },
            minMaxMap: {
                revenue: { min: -20, max: 80 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Zero baseline divider sits at 20%, not 50%
        const zeroLine = container.querySelector('div[style*="left: 20%"]');
        expect(zeroLine).toBeTruthy();

        // The max value fills the remaining track to the right edge (80%)
        const barElement = container.querySelector('div[style*="width: 80%"]');
        expect(barElement).toBeTruthy();
        expect(barElement?.getAttribute('style') || '').toContain('left: 20%');
    });

    test('renders no diverging bar for zero, only the zero baseline (PROD-8704)', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 0,
                formatted: '$0',
            },
            minMaxMap: {
                revenue: { min: -100, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Only the 1px zero baseline divider is present, no bar. Bars are the
        // only elements with a border-radius (the divider's background uses a
        // CSS var, which jsdom drops from serialized styles — so don't key
        // this assertion on "background").
        const percentBar = container.querySelector(
            'div[style*="border-radius"]',
        );
        expect(percentBar).toBeFalsy();

        const zeroLine = container.querySelector('div[style*="left: 50%"]');
        expect(zeroLine).toBeTruthy();

        expect(screen.getByText('$0')).toBeInTheDocument();
    });

    test('all-negative column: bars grow left from the right edge (PROD-8704)', () => {
        // min=-100, max=-20 => scale extends to zero, so range=100 and the
        // baseline sits exactly at the right edge. value=-20 => 20% width
        // (|value|/|min|); the most-negative value would fill the track.
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: -20,
                formatted: '-$20',
            },
            minMaxMap: {
                revenue: { min: -100, max: -20 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        const barElement = container.querySelector('div[style*="width: 20%"]');
        expect(barElement).toBeTruthy();
        // Anchored at the right edge (right: 0%), growing leftward
        expect(barElement?.getAttribute('style') || '').toContain('right: 0%');
    });

    test('all-negative column: distinct values render distinct widths (PROD-8704)', () => {
        // Regression: with range=max-min, any value <= -(max - min) clamped to
        // a full-width bar (-90 and -100 looked identical). With the scale
        // extended to zero, -90 => 90% and only min itself fills the track.
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: -90,
                formatted: '-$90',
            },
            minMaxMap: {
                revenue: { min: -100, max: -20 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        const barElement = container.querySelector('div[style*="width: 90%"]');
        expect(barElement).toBeTruthy();
        expect(
            container.querySelector(
                'div[style*="width: 100%"][style*="right"]',
            ),
        ).toBeFalsy();
    });

    test('diverging: negative bars use negativeColor when set (PROD-8704)', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: -25,
                formatted: '-$25',
            },
            minMaxMap: {
                revenue: { min: -100, max: 100 },
            },
            columnProperties: {
                revenue: {
                    displayStyle: 'bar',
                    color: '#5470c6',
                    negativeColor: '#e03131',
                },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Mantine converts the bg hex to rgb: #e03131 -> rgb(224, 49, 49)
        const negativeBar = container.querySelector('div[style*="right: 50%"]');
        expect(negativeBar).toBeTruthy();
        expect(negativeBar?.getAttribute('style') || '').toContain(
            'rgb(224, 49, 49)',
        );
    });

    test('diverging: negative bars fall back to positive color when negativeColor unset (PROD-8704)', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: -25,
                formatted: '-$25',
            },
            minMaxMap: {
                revenue: { min: -100, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar', color: '#5470c6' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Falls back to the positive color: #5470c6 -> rgb(84, 112, 198)
        const negativeBar = container.querySelector('div[style*="right: 50%"]');
        expect(negativeBar).toBeTruthy();
        expect(negativeBar?.getAttribute('style') || '').toContain(
            'rgb(84, 112, 198)',
        );
    });

    test('should not render bar for zero', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 0,
                formatted: '$0',
            },
            minMaxMap: {
                revenue: { min: 0, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Should have the grid container but no colored bar for zero
        const gridContainer = container.querySelector(`.${barClasses.layout}`);
        expect(gridContainer).toBeTruthy();

        // Should not have a bar element with width % for zero
        const barElement = container.querySelector(
            'div[style*="width:"][style*="%"]',
        );
        expect(barElement).toBeFalsy();

        // Should still display the formatted value
        expect(screen.getByText('$0')).toBeInTheDocument();
    });

    test('should not render bar when displayStyle is text', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 'foo',
                formatted: 'foo',
            },
            minMaxMap: {
                revenue: { min: 0, max: 100 },
            },
            columnProperties: {
                revenue: { displayStyle: 'text' },
            },
        });

        const result = getFormattedValueCell(context);

        // Should return plain formatted text, not a React element with bar
        expect(result).toBe('foo');
    });

    test('should not render bar when minMaxMap is not provided (results table)', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 75,
                formatted: '$75',
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
            // minMaxMap not provided
        });

        const result = getFormattedValueCell(context);

        // Should return plain formatted text without bar
        expect(result).toBe('$75');
    });

    test('should use base field ID for pivot tables', () => {
        const mockItem = {
            name: 'total_revenue',
            table: 'orders',
            fieldType: 'metric',
            type: 'sum',
        };

        const context = createMockCellContext({
            columnId: 'total_revenue_active', // Pivoted column ID
            value: {
                raw: 150,
                formatted: '$150',
            },
            minMaxMap: {
                orders_total_revenue: { min: 0, max: 200 }, // Stored under base field ID
            },
            columnProperties: {
                orders_total_revenue: { displayStyle: 'bar' }, // Stored under base field ID (table_name)
            },
            item: mockItem,
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Should render bar because it looks up columnProperties using base field ID
        const barElement = container.querySelector('div[style*="width: 75%"]');
        expect(barElement).toBeTruthy();

        // Bar width should be 75% (150 out of 200)
        const style = barElement?.getAttribute('style') || '';
        expect(style).toContain('width: 75%');
        // Should have background color
        expect(style).toContain('background');
    });

    test('should calculate bar width percentage correctly', () => {
        const testCases = [
            { value: 0, min: 0, max: 100, expected: 0 },
            { value: 50, min: 0, max: 100, expected: 50 },
            { value: 100, min: 0, max: 100, expected: 100 },
            { value: 25, min: 0, max: 100, expected: 25 },
            { value: 150, min: 100, max: 200, expected: 75 }, // Includes zero
            { value: 75, min: 50, max: 100, expected: 75 }, // Includes zero
            { value: 50, min: 50, max: 100, expected: 50 }, // Minimum retains magnitude
        ];

        testCases.forEach(({ value, min, max, expected }) => {
            // Skip zero since it doesn't render a bar
            if (value === 0) return;

            const context = createMockCellContext({
                columnId: 'revenue',
                value: {
                    raw: value,
                    formatted: `$${value}`,
                },
                minMaxMap: {
                    revenue: { min, max },
                },
                columnProperties: {
                    revenue: { displayStyle: 'bar' },
                },
            });

            const result = getFormattedValueCell(context);
            const { container } = renderWithMantine(
                result as React.ReactElement,
            );

            const barElement = container.querySelector(
                `div[style*="width: ${expected}%"]`,
            );
            expect(barElement).toBeTruthy();
            const style = barElement?.getAttribute('style') || '';
            expect(style).toContain(`width: ${expected}%`);
            // Should have background color
            expect(style).toContain('background');
        });
    });

    test('renders a full bar when all positive values are equal', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 50,
                formatted: '$50',
            },
            minMaxMap: {
                revenue: { min: 50, max: 50 }, // Same min and max
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        const barElement = container.querySelector('div[style*="width: 100%"]');
        // Equal positive values still have a meaningful range from zero
        expect(barElement).toBeTruthy();
        const style = barElement?.getAttribute('style') || '';
        expect(style).toContain('width: 100%');
        // Should have background color
        expect(style).toContain('background');
    });

    test('should render bar with minimum width for very small values', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 1,
                formatted: '$1',
            },
            minMaxMap: {
                revenue: { min: 0, max: 1000 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
        });

        const result = getFormattedValueCell(context);
        const { container } = renderWithMantine(result as React.ReactElement);

        // Should have the grid container
        const gridContainer = container.querySelector(`.${barClasses.layout}`);
        expect(gridContainer).toBeTruthy();

        // Should have a bar element (even if very small, it should be 0.1% width)
        // The value is 1 out of 1000, which is 0.1%
        const barElement = container.querySelector('div[style*="width: 0.1%"]');
        expect(barElement).toBeTruthy();

        // Should have the default color (#5470c6)
        const style = barElement?.getAttribute('style') || '';
        expect(style).toContain('background');
    });

    test('reserves a constant label gutter using the widest label in the column (PROD-8457)', () => {
        // This row is narrower than the column's widest label, so an invisible
        // sizer holds the widest label to keep the bar track width constant.
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 998,
                formatted: '998',
            },
            minMaxMap: {
                revenue: { min: 300, max: 1700 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
            barLabelMaxMap: {
                revenue: '1,700',
            },
        });

        const result = getFormattedValueCell(context);
        renderWithMantine(result as React.ReactElement);

        // The visible label is this row's own value
        expect(screen.getByText('998')).toBeInTheDocument();

        // An invisible sizer reserves space for the column's widest label
        const sizer = screen.getByText('1,700');
        expect(sizer).toBeInTheDocument();
        expect(sizer).toHaveClass(barClasses.sizer);
        expect(sizer).toHaveAttribute('aria-hidden', 'true');
    });

    test('does not duplicate the label when this row is the widest', () => {
        const context = createMockCellContext({
            columnId: 'revenue',
            value: {
                raw: 1700,
                formatted: '1,700',
            },
            minMaxMap: {
                revenue: { min: 300, max: 1700 },
            },
            columnProperties: {
                revenue: { displayStyle: 'bar' },
            },
            barLabelMaxMap: {
                revenue: '1,700',
            },
        });

        const result = getFormattedValueCell(context);
        renderWithMantine(result as React.ReactElement);

        // No invisible sizer needed, so the label appears exactly once
        expect(screen.getAllByText('1,700')).toHaveLength(1);
    });
});

describe('formatResultsTableCell - temporal metric timezone (GLITCH-491)', () => {
    const maxTsMetric = {
        name: 'max_event_ts',
        table: 'timezone_test',
        fieldType: FieldType.METRIC,
        type: MetricType.MAX,
        label: 'Max event ts',
        sql: 'event_timestamp',
        tableLabel: 'Timezone test',
        hidden: false,
    };

    test('formats a MAX(timestamp) metric cell in the resolved project timezone', () => {
        const data = {
            value: {
                raw: '2025-01-15T17:00:00.000Z',
                formatted: '2025-01-16, 02:00:00:000 (+09:00)',
            },
        };
        const result = formatResultsTableCell(
            data,
            maxTsMetric,
            undefined,
            'Asia/Tokyo',
        );
        expect(result).toBe('2025-01-16, 02:00:00:000 (+09:00)');
    });

    test('does not coerce a non-temporal metric — timezone is ignored', () => {
        const countMetric = {
            ...maxTsMetric,
            name: 'count',
            type: MetricType.COUNT,
        };
        const data = { value: { raw: 5000, formatted: '5,000' } };
        expect(
            formatResultsTableCell(
                data,
                countMetric,
                undefined,
                'Pacific/Pago_Pago',
            ),
        ).toBe('5,000');
    });

    test('DATE/TIMESTAMP dimensions use the backend-formatted value unchanged', () => {
        const tsDimension = {
            name: 'event_timestamp',
            table: 'timezone_test',
            fieldType: FieldType.DIMENSION,
            type: DimensionType.TIMESTAMP,
            label: 'Event timestamp',
            sql: 'event_timestamp',
            tableLabel: 'Timezone test',
            hidden: false,
        };
        const data = {
            value: {
                raw: '2025-01-15T17:00:00.000Z',
                formatted: 'BACKEND_VALUE',
            },
        };
        expect(
            formatResultsTableCell(data, tsDimension, undefined, 'Asia/Tokyo'),
        ).toBe('BACKEND_VALUE');
    });

    test('temporal table calculations also render in the resolved timezone', () => {
        const tsTableCalc = {
            name: 'ts_calc',
            displayName: 'Ts calc',
            sql: '${TABLE}.event_timestamp',
            type: TableCalculationType.TIMESTAMP,
        };
        const data = {
            value: {
                raw: '2025-01-15T17:00:00.000Z',
                formatted: '2025-01-16, 02:00:00:000 (+09:00)',
            },
        };
        expect(
            formatResultsTableCell(data, tsTableCalc, undefined, 'Asia/Tokyo'),
        ).toBe('2025-01-16, 02:00:00:000 (+09:00)');
    });
});

describe('formatCellContent - Parameter-based formatting', () => {
    test('should format with conditional currency based on parameter - USD', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '${ld.parameters.currency=="USD"?"$":"€"}0,0.00',
        };

        const data = {
            value: { raw: 2815413.64, formatted: '2,815,413.64' },
        };

        const parameters = { currency: 'USD' };

        const result = formatCellContent(data, mockItem, parameters);
        expect(result).toBe('$2,815,413.64');
    });

    test('should format with conditional currency based on parameter - EUR', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '${ld.parameters.currency=="USD"?"$":"€"}0,0.00',
        };

        const data = {
            value: { raw: 2815413.64, formatted: '2,815,413.64' },
        };

        const parameters = { currency: 'EUR' };

        const result = formatCellContent(data, mockItem, parameters);
        expect(result).toBe('€2,815,413.64');
    });

    test('should use backend-formatted value when no parameter format is present', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '$0,0.00', // No parameters
        };

        const data = {
            value: { raw: 2815413.64, formatted: '$2,815,413.64' },
        };

        const parameters = { currency: 'USD' };

        const result = formatCellContent(data, mockItem, parameters);
        // Should use backend-formatted value since format doesn't use parameters
        expect(result).toBe('$2,815,413.64');
    });

    test('should use backend-formatted value when parameters are not provided', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '${ld.parameters.currency=="USD"?"$":"€"}0,0.00',
        };

        const data = {
            value: { raw: 2815413.64, formatted: '$2,815,413.64' },
        };

        const result = formatCellContent(data, mockItem, undefined);
        // Should use backend-formatted value when parameters are undefined
        expect(result).toBe('$2,815,413.64');
    });

    test('should handle simple parameter substitution', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '${ld.parameters.symbol}0,0.00',
        };

        const data = {
            value: { raw: 1234.56, formatted: '1,234.56' },
        };

        const parameters = { symbol: '£' };

        const result = formatCellContent(data, mockItem, parameters);
        expect(result).toBe('£1,234.56');
    });

    test('should return hyphen when data is undefined', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '${ld.parameters.currency=="USD"?"$":"€"}0,0.00',
        };

        const result = formatCellContent(undefined, mockItem, {
            currency: 'USD',
        });
        expect(result).toBe('-');
    });

    test('should work with lightdash.parameters prefix', () => {
        const mockItem = {
            name: 'revenue',
            table: 'orders',
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            label: 'Revenue',
            sql: 'revenue',
            tableLabel: 'Orders',
            hidden: false,
            format: '${lightdash.parameters.symbol}0,0.00',
        };

        const data = {
            value: { raw: 5000.75, formatted: '5,000.75' },
        };

        expect(formatCellContent(data, mockItem, { symbol: '¥' })).toBe(
            '¥5,000.75',
        );
    });
});

describe('getTableRowsResolvedDateRanges', () => {
    const primary = {
        resolvedDateRanges: {
            period: { start: '2026-11-27', end: '2026-12-03' },
        },
    };
    const unpivoted = {
        resolvedDateRanges: {
            period: { start: '2026-11-28', end: '2026-12-04' },
        },
    };

    test('reads the unpivoted run when the table shows its rows', () => {
        expect(
            getTableRowsResolvedDateRanges({
                mergeResults: null,
                unpivotedEnabled: true,
                unpivotedQueryResults: unpivoted,
                queryResults: primary,
            }),
        ).toBe(unpivoted.resolvedDateRanges);
    });

    test('reads the chart run when there is no unpivoted run', () => {
        expect(
            getTableRowsResolvedDateRanges({
                mergeResults: null,
                unpivotedEnabled: false,
                unpivotedQueryResults: unpivoted,
                queryResults: primary,
            }),
        ).toBe(primary.resolvedDateRanges);
    });

    test("reads a merge's unpivoted run before its chart run", () => {
        expect(
            getTableRowsResolvedDateRanges({
                mergeResults: { results: primary, unpivotedResults: unpivoted },
                unpivotedEnabled: false,
                unpivotedQueryResults: {},
                queryResults: {},
            }),
        ).toBe(unpivoted.resolvedDateRanges);
    });
});
