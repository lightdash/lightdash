import {
    ConditionalFormattingColorApplyTo,
    createConditionalFormattingConfigWithSingleColor,
    DimensionType,
    FieldType,
    FilterOperator,
    getExcelFormatExpression,
    getFormatExpression,
    getItemId,
    ItemsMap,
    MetricType,
    NumberSeparator,
    SortByDirection,
    TimeFrames,
    VizAggregationOptions,
    VizIndexType,
    type Dimension,
} from '@lightdash/common';
import fs from 'fs';
import moment from 'moment';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import zlib from 'zlib';
import { ExcelService } from './ExcelService';

// Mock data for testing
const mockItemMapWithFormats: ItemsMap = {
    number_with_usd_format: {
        name: 'number_with_usd_format',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: 'usd', // Legacy format that should convert to [$$]#,##0.00
        tableLabel: 'table',
        label: 'USD Amount',
        sql: '${TABLE}.amount',
    },
    number_with_custom_format: {
        name: 'number_with_custom_format',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: '0.00%', // Direct format expression
        tableLabel: 'table',
        label: 'Percentage',
        sql: '${TABLE}.percentage',
    },
    number_without_format: {
        name: 'number_without_format',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        tableLabel: 'table',
        label: 'Plain Number',
        sql: '${TABLE}.plain_number',
    },
    count_metric_without_format: {
        name: 'count_metric_without_format',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: MetricType.COUNT,
        tableLabel: 'table',
        label: 'Count',
        sql: 'COUNT(${TABLE}.id)',
    },
    count_distinct_metric_without_format: {
        name: 'count_distinct_metric_without_format',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: MetricType.COUNT_DISTINCT,
        tableLabel: 'table',
        label: 'Count distinct',
        sql: 'COUNT(DISTINCT ${TABLE}.id)',
    },
    string_column: {
        name: 'string_column',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.DIMENSION,
        type: DimensionType.STRING,
        tableLabel: 'table',
        label: 'String Column',
        sql: '${TABLE}.string_value',
    },
    date_column: {
        name: 'date_column',
        description: undefined,
        type: DimensionType.DATE,
        hidden: false,
        table: 'table',
        tableLabel: 'table',
        label: 'Date Column',
        fieldType: FieldType.DIMENSION,
        sql: '${TABLE}.date_column',
    },
    timestamp_column: {
        name: 'timestamp_column',
        description: undefined,
        type: DimensionType.TIMESTAMP,
        hidden: false,
        table: 'table',
        tableLabel: 'table',
        label: 'Timestamp Column',
        fieldType: FieldType.DIMENSION,
        sql: '${TABLE}.timestamp_column',
    },
    date_base_ts_column: {
        name: 'date_base_ts_column',
        description: undefined,
        type: DimensionType.DATE,
        timeIntervalBaseDimensionType: DimensionType.TIMESTAMP,
        timeInterval: TimeFrames.DAY,
        hidden: false,
        table: 'table',
        tableLabel: 'table',
        label: 'Date Base TS Column',
        fieldType: FieldType.DIMENSION,
        sql: '${TABLE}.date_base_ts_column',
    } as Dimension,
    // Additional format test cases from Lightdash docs
    pounds_currency_rounded: {
        name: 'pounds_currency_rounded',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: '[$£]#,##0', // Pounds currency with rounding
        tableLabel: 'table',
        label: 'Pounds Rounded',
        sql: '${TABLE}.pounds_amount',
    },
    dimension_rounded: {
        name: 'dimension_rounded',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.DIMENSION,
        type: DimensionType.NUMBER,
        format: '0.00', // Rounding dimension
        tableLabel: 'table',
        label: 'Rounded Dimension',
        sql: '${TABLE}.rounded_value',
    },
    compact_thousands: {
        name: 'compact_thousands',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.DIMENSION,
        type: DimensionType.NUMBER,
        format: '0," K"', // Compact dimension like "1K"
        tableLabel: 'table',
        label: 'Thousands Compact',
        sql: '${TABLE}.thousands_value',
    },
    compact_billions: {
        name: 'compact_billions',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: '0.00,,," B"', // Compact metrics - billions
        tableLabel: 'table',
        label: 'Billions Compact',
        sql: '${TABLE}.billions_value',
    },
    euro_currency: {
        name: 'euro_currency',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: '[$€-407] #,##0.00', // Euro currency format (like shown in our earlier tests)
        tableLabel: 'table',
        label: 'Euro Amount',
        sql: '${TABLE}.euro_amount',
    },
    basic_rounding: {
        name: 'basic_rounding',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: '0', // Basic rounding (from docs: 121.854 -> 123)
        tableLabel: 'table',
        label: 'Basic Rounded',
        sql: '${TABLE}.basic_value',
    },
    one_decimal: {
        name: 'one_decimal',
        description: undefined,
        table: 'table',
        hidden: false,
        fieldType: FieldType.METRIC,
        type: DimensionType.NUMBER,
        format: '0.0', // One decimal place (from docs: 121.854 -> 121.9)
        tableLabel: 'table',
        label: 'One Decimal',
        sql: '${TABLE}.one_decimal_value',
    },
    date_with_custom_format: {
        name: 'date_with_custom_format',
        description: undefined,
        type: DimensionType.DATE,
        hidden: false,
        table: 'table',
        tableLabel: 'table',
        label: 'Custom Date Format',
        fieldType: FieldType.DIMENSION,
        format: 'dd mmmm yyyy', // Custom date format like "05 July 2020"
        sql: '${TABLE}.custom_date',
    },
    timestamp_with_custom_format: {
        name: 'timestamp_with_custom_format',
        description: undefined,
        type: DimensionType.TIMESTAMP,
        hidden: false,
        table: 'table',
        tableLabel: 'table',
        label: 'Custom Timestamp Format',
        fieldType: FieldType.DIMENSION,
        format: 'mm/dd/yyyy hh:mm', // Custom timestamp format
        sql: '${TABLE}.custom_timestamp',
    },
};

describe('ExcelService', () => {
    describe('convertRowToExcel', () => {
        it('accepts a timezone argument and forwards it to formatItemValue', () => {
            const row = {
                number_with_usd_format: '1234.56',
                string_column: 'test string',
            };

            const sortedFieldIds = ['number_with_usd_format', 'string_column'];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
                'America/New_York',
            );

            expect(result[0]).toBe(1234.56);
            expect(result[1]).toBe('test string');
        });

        it('should convert numeric strings to numbers when format expression is present', () => {
            const row = {
                number_with_usd_format: '1234.56',
                number_with_custom_format: '0.1234',
                number_without_format: '999.99',
                string_column: 'test string',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'number_without_format',
                'string_column',
            ];

            // Test with onlyRaw = false (should apply formatting)
            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Number with USD format should be converted to actual number for Excel formatting
            expect(result[0]).toBe(1234.56);
            // Number with percentage format should be converted to actual number
            expect(result[1]).toBe(0.1234);
            // Number without explicit format should still be converted to number
            expect(result[2]).toBe(999.99);
            expect(typeof result[2]).toBe('number');
            // String should remain as string
            expect(result[3]).toBe('test string');
        });

        it('should return raw values when onlyRaw is true', () => {
            const row = {
                number_with_usd_format: '1234.56',
                number_with_custom_format: '0.1234',
                string_column: 'test string',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'string_column',
            ];

            // Test with onlyRaw = true
            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                true,
                sortedFieldIds,
            );

            // All values should be returned as-is when onlyRaw is true
            expect(result[0]).toBe('1234.56');
            expect(result[1]).toBe('0.1234');
            expect(result[2]).toBe('test string');
        });

        it('GLITCH-503: raw mode emits bare YYYY-MM-DD for DATE fields when a display tz is resolved', () => {
            const row = {
                date_column: '2024-01-15T00:00:00.000Z',
                date_base_ts_column: '2024-01-15T00:00:00.000Z',
                timestamp_column: '2024-01-15T09:30:00.000Z',
            };
            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                true,
                ['date_column', 'date_base_ts_column', 'timestamp_column'],
                'Asia/Tokyo',
            );
            // DATE (incl. DATE-base-TS, a real DATE post-452) → bare date, matching the API raw
            expect(result[0]).toBe('2024-01-15');
            expect(result[1]).toBe('2024-01-15');
            // TIMESTAMP raw stays the ISO instant (unchanged)
            expect(result[2]).toBe('2024-01-15T09:30:00.000Z');
        });

        it('GLITCH-503: raw mode is byte-identical passthrough when no tz is resolved (flag off)', () => {
            const row = { date_column: '2024-01-15T00:00:00.000Z' };
            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                true,
                ['date_column'],
            );
            expect(result[0]).toBe('2024-01-15T00:00:00.000Z');
        });

        it('should handle null and undefined values', () => {
            const row = {
                number_with_usd_format: null,
                number_with_custom_format: undefined,
                string_column: 'test',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            expect(result[0]).toBeNull();
            expect(result[1]).toBeUndefined();
            expect(result[2]).toBe('test');
        });

        it('should convert dates and timestamps to Date objects', () => {
            const row = {
                date_column: '2023-12-25',
                timestamp_column: '2023-12-25T10:30:00.000Z',
                string_column: 'test',
            };

            const sortedFieldIds = [
                'date_column',
                'timestamp_column',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            expect(result[0]).toBeInstanceOf(Date);
            expect(result[1]).toBeInstanceOf(Date);
            expect(result[2]).toBe('test');
        });

        it('should handle non-numeric strings with format expressions', () => {
            const row = {
                number_with_usd_format: 'not a number',
                number_with_custom_format: '',
                string_column: 'test',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Non-numeric strings should be returned as-is even with format expressions
            expect(result[0]).toBe('not a number');
            expect(result[1]).toBe('');
            expect(result[2]).toBe('test');
        });

        it('keeps numeric-looking values of a string field as text', () => {
            const values = ['00123', '12E3', '562.90310', '1250E473'];

            values.forEach((value) => {
                const result = ExcelService.convertRowToExcel(
                    { string_column: value },
                    mockItemMapWithFormats,
                    false,
                    ['string_column'],
                );

                expect(result[0]).toBe(value);
            });
        });

        it('never writes a non-finite number for a numeric field', () => {
            const result = ExcelService.convertRowToExcel(
                { number_without_format: '1250E473' },
                mockItemMapWithFormats,
                false,
                ['number_without_format'],
            );

            expect(result[0]).not.toBe(Infinity);
            expect(typeof result[0]).toBe('string');
        });

        it('still converts numeric strings for a column with no field definition', () => {
            const result = ExcelService.convertRowToExcel(
                { unknown_column: '42.5' },
                mockItemMapWithFormats,
                false,
                ['unknown_column'],
            );

            expect(result[0]).toBe(42.5);
        });

        it('should handle actual numbers (not strings) with format expressions', () => {
            const row = {
                number_with_usd_format: 1234.56,
                number_with_custom_format: 0.1234,
                string_column: 'test',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Actual numbers should pass through unchanged when format expressions are present
            expect(result[0]).toBe(1234.56);
            expect(result[1]).toBe(0.1234);
            expect(result[2]).toBe('test');
        });

        it('should handle empty string numbers', () => {
            const row = {
                number_with_usd_format: '   ',
                number_with_custom_format: '',
                string_column: 'test',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Empty/whitespace-only strings should not be converted to numbers
            expect(result[0]).toBe('   ');
            expect(result[1]).toBe('');
            expect(result[2]).toBe('test');
        });

        it('should handle various numeric string formats with format expressions', () => {
            const row = {
                number_with_usd_format: '2223703496', // Large number as string
                number_with_custom_format: '0.95', // Decimal as string
                string_column: 'test',
            };

            const sortedFieldIds = [
                'number_with_usd_format',
                'number_with_custom_format',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Large number should be converted to actual number for Excel formatting
            expect(result[0]).toBe(2223703496);
            expect(typeof result[0]).toBe('number');

            // Decimal should be converted to actual number for percentage formatting
            expect(result[1]).toBe(0.95);
            expect(typeof result[1]).toBe('number');

            // String should remain as string
            expect(result[2]).toBe('test');
        });

        it('should handle Lightdash format expressions from documentation', () => {
            const row = {
                pounds_currency_rounded: '121.854', // Should convert to 121.854 for [$£]#,##0 format
                dimension_rounded: '121.854', // Should convert to 121.854 for 0.00 format
                compact_thousands: '1500', // Should convert to 1500 for 0," K" format
                compact_billions: '1500000000', // Should convert to 1500000000 for 0.00,,," B" format
                euro_currency: '2223703496', // Should convert to 2223703496 for Euro format
                basic_rounding: '121.854', // Should convert to 121.854 for 0 format
                one_decimal: '121.854', // Should convert to 121.854 for 0.0 format
            };

            const sortedFieldIds = [
                'pounds_currency_rounded',
                'dimension_rounded',
                'compact_thousands',
                'compact_billions',
                'euro_currency',
                'basic_rounding',
                'one_decimal',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // All should be converted to numbers for Excel formatting
            expect(result[0]).toBe(121.854);
            expect(typeof result[0]).toBe('number');

            expect(result[1]).toBe(121.854);
            expect(typeof result[1]).toBe('number');

            expect(result[2]).toBe(1500);
            expect(typeof result[2]).toBe('number');

            expect(result[3]).toBe(1500000000);
            expect(typeof result[3]).toBe('number');

            expect(result[4]).toBe(2223703496);
            expect(typeof result[4]).toBe('number');

            expect(result[5]).toBe(121.854);
            expect(typeof result[5]).toBe('number');

            expect(result[6]).toBe(121.854);
            expect(typeof result[6]).toBe('number');
        });

        it('should handle edge cases with format expressions', () => {
            const row = {
                pounds_currency_rounded: '0', // Zero value
                dimension_rounded: '1000000', // Large value
                compact_thousands: '0.5', // Decimal value
                euro_currency: '-1234.56', // Negative value
            };

            const sortedFieldIds = [
                'pounds_currency_rounded',
                'dimension_rounded',
                'compact_thousands',
                'euro_currency',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // All should be converted to numbers preserving the original values
            expect(result[0]).toBe(0);
            expect(result[1]).toBe(1000000);
            expect(result[2]).toBe(0.5);
            expect(result[3]).toBe(-1234.56);
        });

        it('should not convert non-numeric strings even with format expressions', () => {
            const row = {
                pounds_currency_rounded: 'N/A',
                dimension_rounded: 'null',
                compact_thousands: 'undefined',
                euro_currency: 'error',
            };

            const sortedFieldIds = [
                'pounds_currency_rounded',
                'dimension_rounded',
                'compact_thousands',
                'euro_currency',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Non-numeric strings should remain as strings
            expect(result[0]).toBe('N/A');
            expect(result[1]).toBe('null');
            expect(result[2]).toBe('undefined');
            expect(result[3]).toBe('error');
        });

        it('should handle mixed field types with and without format expressions', () => {
            const row = {
                pounds_currency_rounded: '100.50', // With format
                number_without_format: '200.75', // Without format
                string_column: 'test', // String field
                dimension_rounded: '300.25', // With format
            };

            const sortedFieldIds = [
                'pounds_currency_rounded',
                'number_without_format',
                'string_column',
                'dimension_rounded',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Format expression fields should become numbers
            expect(result[0]).toBe(100.5);
            expect(typeof result[0]).toBe('number');

            // Number fields without explicit format should still become numbers (gets default format)
            expect(result[1]).toBe(200.75);
            expect(typeof result[1]).toBe('number');

            // String fields should remain strings
            expect(result[2]).toBe('test');

            // Format expression fields should become numbers
            expect(result[3]).toBe(300.25);
            expect(typeof result[3]).toBe('number');
        });

        it('should convert dates with custom formats to Date objects', () => {
            const row = {
                date_with_custom_format: '2020-07-05T00:00:00.000Z', // ISO string
                timestamp_with_custom_format: '2023-12-25T10:30:00.000Z', // ISO string
                date_column: '2023-01-01', // Date without custom format
                string_column: 'test',
            };

            const sortedFieldIds = [
                'date_with_custom_format',
                'timestamp_with_custom_format',
                'date_column',
                'string_column',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Date with custom format should be converted to Date object for Excel formatting
            expect(result[0]).toBeInstanceOf(Date);
            expect(result[0]).toEqual(new Date('2020-07-05T00:00:00.000Z'));

            // Timestamp with custom format should be converted to Date object
            expect(result[1]).toBeInstanceOf(Date);
            expect(result[1]).toEqual(new Date('2023-12-25T10:30:00.000Z'));

            // Date without custom format should also be converted to Date object
            expect(result[2]).toBeInstanceOf(Date);

            // String should remain as string
            expect(result[3]).toBe('test');
        });

        it('should handle various date string formats with custom formatting', () => {
            const row = {
                date_with_custom_format: '2020-07-05', // Date string
                timestamp_with_custom_format: '2023-12-25T10:30:00.000Z', // Full ISO string
            };

            const sortedFieldIds = [
                'date_with_custom_format',
                'timestamp_with_custom_format',
            ];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            // Both should be converted to Date objects
            expect(result[0]).toBeInstanceOf(Date);
            expect(result[1]).toBeInstanceOf(Date);

            // Check that dates are correctly parsed (use moment for consistent comparison)
            expect(result[0]).toEqual(moment('2020-07-05').toDate());
            expect(result[1]).toEqual(new Date('2023-12-25T10:30:00.000Z'));
        });

        describe('timezone wall-clock shift', () => {
            const TIMESTAMP_ROW = {
                timestamp_column: '2024-01-16T05:30:45.000Z',
            };
            const SORTED = ['timestamp_column'];

            it.each([
                ['undefined', undefined],
                ['UTC', 'UTC'],
            ])(
                'is a no-op when timezone is %s (silence guarantee)',
                (_label, tz) => {
                    const result = ExcelService.convertRowToExcel(
                        TIMESTAMP_ROW,
                        mockItemMapWithFormats,
                        false,
                        SORTED,
                        tz,
                    );

                    expect(result[0]).toEqual(
                        moment('2024-01-16T05:30:45.000Z').toDate(),
                    );
                },
            );

            it('shifts TIMESTAMP cells into project-tz wall-clock when tz is non-UTC', () => {
                const result = ExcelService.convertRowToExcel(
                    TIMESTAMP_ROW,
                    mockItemMapWithFormats,
                    false,
                    SORTED,
                    'America/New_York',
                );

                // 05:30:45 UTC == 00:30:45 NY (EST, -5).
                const cell = result[0] as Date;
                expect(cell).toBeInstanceOf(Date);
                expect(cell.getUTCFullYear()).toBe(2024);
                expect(cell.getUTCMonth()).toBe(0);
                expect(cell.getUTCDate()).toBe(16);
                expect(cell.getUTCHours()).toBe(0);
                expect(cell.getUTCMinutes()).toBe(30);
                expect(cell.getUTCSeconds()).toBe(45);
            });

            it('does not shift DATE cells (calendar values stay as-is)', () => {
                const result = ExcelService.convertRowToExcel(
                    { date_column: '2024-01-16' },
                    mockItemMapWithFormats,
                    false,
                    ['date_column'],
                    'America/New_York',
                );

                expect(result[0]).toEqual(moment('2024-01-16').toDate());
            });

            it('does not shift DATE cells whose base is TIMESTAMP (now a real DATE post-cast)', () => {
                // GLITCH-452: a day-or-coarser TIMESTAMP-base trunc compiles to
                // a real DATE, so the cell is a bare calendar value and must not
                // be shifted — same as a native DATE column, even under a
                // non-UTC project tz.
                const result = ExcelService.convertRowToExcel(
                    { date_base_ts_column: '2024-01-16' },
                    mockItemMapWithFormats,
                    false,
                    ['date_base_ts_column'],
                    'America/New_York',
                );

                expect(result[0]).toEqual(moment('2024-01-16').toDate());
            });
        });

        describe('convertToExcelDate', () => {
            it('returns the same Date as today when timezone is undefined or UTC', () => {
                const iso = '2024-01-16T05:30:45.000Z';
                const expected = moment(iso, moment.ISO_8601, true).toDate();

                expect(ExcelService.convertToExcelDate(iso)).toEqual(expected);
                expect(ExcelService.convertToExcelDate(iso, 'UTC')).toEqual(
                    expected,
                );
            });

            it('shifts ISO timestamp strings to project-tz wall-clock when tz is non-UTC', () => {
                const cell = ExcelService.convertToExcelDate(
                    '2024-01-16T05:30:45.000Z',
                    'America/New_York',
                ) as Date;

                expect(cell).toBeInstanceOf(Date);
                expect(cell.getUTCHours()).toBe(0);
                expect(cell.getUTCMinutes()).toBe(30);
            });

            it('does not shift bare date strings (no time component)', () => {
                const cell = ExcelService.convertToExcelDate(
                    '2024-01-16',
                    'America/New_York',
                );

                expect(cell).toEqual(
                    moment('2024-01-16', moment.ISO_8601, true).toDate(),
                );
            });
        });

        it('should preserve numeric metric values that resemble YYYYMM dates (PROD-6683)', () => {
            const row = {
                number_without_format: '202811',
                string_column: 'test',
            };

            const sortedFieldIds = ['number_without_format', 'string_column'];

            const result = ExcelService.convertRowToExcel(
                row,
                mockItemMapWithFormats,
                false,
                sortedFieldIds,
            );

            expect(result[0]).toBe(202811);
            expect(typeof result[0]).toBe('number');
            expect(result[0]).not.toBeInstanceOf(Date);
        });
    });

    describe('generateFileId', () => {
        it('should generate file ID with .xlsx extension', () => {
            const fileName = 'test-results';
            const fileId = ExcelService.generateFileId(fileName);

            // Format is: xlsx-test-results-YYYY-MM-DD-HH-mm-ss-SSSS.xlsx
            expect(fileId).toMatch(
                /^xlsx-test-results-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-\d{4}\.xlsx$/,
            );
        });

        it('should include truncated suffix when truncated is true', () => {
            const fileName = 'test-results';
            const fileId = ExcelService.generateFileId(fileName, true);

            // Format is: xlsx-incomplete_results-test-results-YYYY-MM-DD-HH-mm-ss-SSSS.xlsx
            expect(fileId).toMatch(
                /^xlsx-incomplete_results-test-results-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-\d{4}\.xlsx$/,
            );
        });
    });

    // PROD-6683: pivoted XLSX export now only converts date/timestamp
    // index columns to Excel Date objects — metric columns are never
    // converted, even if values match ISO 8601 (e.g. "202811").

    describe('downloadPivotTableXlsx', () => {
        it.each([false, true])(
            'writes formatted pivoted metrics as numeric cells with Excel formats when improved dates is %s',
            async (enableImprovedExcelDates) => {
                const pivotDimension = 'orders_status';
                const indexDimension = 'string_column';
                const metric = 'number_with_usd_format';
                const completedColumn = `${metric}_any_completed`;
                const placedColumn = `${metric}_any_placed`;

                const itemMap: ItemsMap = {
                    ...mockItemMapWithFormats,
                    [pivotDimension]: {
                        ...mockItemMapWithFormats.string_column,
                        name: 'orders_status',
                        label: 'Status',
                    },
                    [metric]: {
                        ...mockItemMapWithFormats.number_with_usd_format,
                        round: 1,
                        separator: NumberSeparator.PERIOD_COMMA,
                    },
                };
                const valuesColumns = [
                    ['completed', completedColumn],
                    ['placed', placedColumn],
                ].map(([value, pivotColumnName]) => ({
                    aggregation: VizAggregationOptions.ANY,
                    pivotValues: [
                        {
                            value,
                            referenceField: pivotDimension,
                        },
                    ],
                    referenceField: metric,
                    pivotColumnName,
                }));
                const pivotDetails = {
                    totalColumnCount: 2,
                    valuesColumns,
                    indexColumn: [
                        {
                            type: VizIndexType.CATEGORY,
                            reference: indexDimension,
                        },
                    ],
                    groupByColumns: [{ reference: pivotDimension }],
                    sortBy: [
                        {
                            direction: SortByDirection.ASC,
                            reference: indexDimension,
                        },
                    ],
                    originalColumns: {},
                };

                const buffer = await ExcelService.downloadPivotTableXlsx({
                    rows: [
                        {
                            [indexDimension]: '00123',
                            [completedColumn]: 1234.56,
                            [placedColumn]: 9876.54,
                        },
                    ],
                    itemMap,
                    pivotConfig: {
                        pivotDimensions: [pivotDimension],
                        metricsAsRows: false,
                    },
                    onlyRaw: false,
                    customLabels: undefined,
                    pivotDetails,
                    enableImprovedExcelDates,
                });

                const workbook = new (await import('exceljs')).Workbook();
                // @ts-ignore - Buffer type mismatch between exceljs and Node 20
                await workbook.xlsx.load(buffer);
                const worksheet = workbook.getWorksheet('Pivot Table');
                expect(worksheet).toBeDefined();

                const expectedFormat = getExcelFormatExpression(
                    itemMap[metric],
                );
                const completedCell = worksheet!.getRow(3).getCell(2);
                const placedCell = worksheet!.getRow(3).getCell(3);

                expect(worksheet!.getRow(3).getCell(1).value).toBe('00123');
                expect(completedCell.value).toBe(1234.56);
                expect(placedCell.value).toBe(9876.54);
                expect(completedCell.numFmt).toBe(expectedFormat);
                expect(placedCell.numFmt).toBe(expectedFormat);
            },
        );

        it('should not convert metric values that look like YYYYMM to dates (PROD-6683)', async () => {
            const pivotDimension = 'payments_payment_method';
            const indexDimension = 'customers_created_month';
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [indexDimension]: {
                    name: 'created_month',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created month',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.DATE,
                    hidden: false,
                    sql: '${TABLE}.created_month',
                },
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            // SQL-pivoted rows: one row per unique index value, one column per
            // pivot value keyed by pivotColumnName.
            const rows = [
                {
                    [indexDimension]: '2023-01-01',
                    [creditCardColumn]: 202811,
                    [bankTransferColumn]: 2028,
                },
                {
                    [indexDimension]: '2023-02-01',
                    [creditCardColumn]: 20281101,
                    [bankTransferColumn]: 141312,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.TIME,
                        reference: indexDimension,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: indexDimension,
                    },
                ],
                originalColumns: {},
            };

            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: false,
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore - Buffer type mismatch between exceljs and Node 20
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const dataValues: { row: number; col: number; value: unknown }[] =
                [];
            worksheet!.eachRow((row, rowNum) => {
                row.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    dataValues.push({
                        row: rowNum,
                        col: colNum,
                        value: cell.value,
                    });
                });
            });

            // Date index column (col 1) should have Date objects in data rows
            const dateValues = dataValues.filter(
                (v) => v.value instanceof Date,
            );
            expect(dateValues.length).toBeGreaterThanOrEqual(2);

            // Metric value columns (col 2+) should NOT have Date objects
            const metricDateValues = dataValues.filter(
                (v) => v.col > 1 && v.value instanceof Date,
            );
            expect(metricDateValues).toHaveLength(0);

            // YYYYMM-like metric values should be preserved as native numbers
            const numericMetricValues = dataValues
                .filter((v) => v.col > 1 && typeof v.value === 'number')
                .map((v) => v.value);
            expect(numericMetricValues).toEqual(
                expect.arrayContaining([202811, 2028, 20281101, 141312]),
            );
        });

        it('TC1: should convert both DATE and TIMESTAMP index dimensions to Date objects', async () => {
            const pivotDimension = 'payments_payment_method';
            const dateIndex = 'customers_created_month';
            const timestampIndex = 'orders_created_at';
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [dateIndex]: {
                    name: 'created_month',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created month',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.DATE,
                    hidden: false,
                    sql: '${TABLE}.created_month',
                },
                [timestampIndex]: {
                    name: 'created_at',
                    table: 'orders',
                    tableLabel: 'Orders',
                    label: 'Created at',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.TIMESTAMP,
                    hidden: false,
                    sql: '${TABLE}.created_at',
                },
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            // Single SQL-pivoted row: both index dims share the same value,
            // pivot values become columns.
            const rows = [
                {
                    [dateIndex]: '2023-01-01',
                    [timestampIndex]: '2023-01-15T14:30:00.000Z',
                    [creditCardColumn]: 202811,
                    [bankTransferColumn]: 5000,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.TIME,
                        reference: dateIndex,
                    },
                    {
                        type: VizIndexType.TIME,
                        reference: timestampIndex,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: dateIndex,
                    },
                ],
                originalColumns: {},
            };

            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: false,
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const dataValues: { row: number; col: number; value: unknown }[] =
                [];
            worksheet!.eachRow((row, rowNum) => {
                row.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    dataValues.push({
                        row: rowNum,
                        col: colNum,
                        value: cell.value,
                    });
                });
            });

            // Col 1 = date index — should have Date objects in data rows
            const col1Dates = dataValues.filter(
                (v) => v.col === 1 && v.value instanceof Date,
            );
            expect(col1Dates.length).toBeGreaterThanOrEqual(1);

            // Col 2 = timestamp index — now uses raw values directly,
            // so timestamps are correctly converted to Date objects.
            const col2Dates = dataValues.filter(
                (v) => v.col === 2 && v.value instanceof Date,
            );
            expect(col2Dates.length).toBeGreaterThanOrEqual(1);

            // Metric columns (col 3+) should NOT have Date objects
            const metricDateValues = dataValues.filter(
                (v) => v.col > 2 && v.value instanceof Date,
            );
            expect(metricDateValues).toHaveLength(0);
        });

        it('TC3: should not convert metric label or value columns with metricsAsRows: true', async () => {
            const pivotDimension = 'payments_payment_method';
            const dateIndex = 'customers_created_month';
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [dateIndex]: {
                    name: 'created_month',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created month',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.DATE,
                    hidden: false,
                    sql: '${TABLE}.created_month',
                },
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            const rows = [
                {
                    [dateIndex]: '2023-01-01',
                    [creditCardColumn]: 202811,
                    [bankTransferColumn]: 5000,
                },
                {
                    [dateIndex]: '2023-02-01',
                    [creditCardColumn]: 141312,
                    [bankTransferColumn]: 3000,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.TIME,
                        reference: dateIndex,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: dateIndex,
                    },
                ],
                originalColumns: {},
            };

            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: true,
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const dataValues: { row: number; col: number; value: unknown }[] =
                [];
            worksheet!.eachRow((row, rowNum) => {
                row.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    dataValues.push({
                        row: rowNum,
                        col: colNum,
                        value: cell.value,
                    });
                });
            });

            // With metricsAsRows, layout is: [date index] [metric label] [value cols...]
            // Only col 1 (date index) should have Date objects
            const dateCells = dataValues.filter((v) => v.value instanceof Date);
            dateCells.forEach((cell) => {
                expect(cell.col).toBe(1);
            });

            // Metric value cells (col 2+) should NOT be Date objects
            const nonCol1Dates = dataValues.filter(
                (v) => v.col > 1 && v.value instanceof Date,
            );
            expect(nonCol1Dates).toHaveLength(0);
        });

        it('TC4: should preserve invalid date strings in date-typed index columns', async () => {
            const pivotDimension = 'payments_payment_method';
            const dateIndex = 'customers_created_month';
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [dateIndex]: {
                    name: 'created_month',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created month',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.DATE,
                    hidden: false,
                    sql: '${TABLE}.created_month',
                },
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            const rows = [
                {
                    [dateIndex]: '2023-01-01',
                    [creditCardColumn]: 100,
                    [bankTransferColumn]: 300,
                },
                {
                    [dateIndex]: 'N/A',
                    [creditCardColumn]: 200,
                    [bankTransferColumn]: 400,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.TIME,
                        reference: dateIndex,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: dateIndex,
                    },
                ],
                originalColumns: {},
            };

            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: false,
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const dataValues: { row: number; col: number; value: unknown }[] =
                [];
            worksheet!.eachRow((row, rowNum) => {
                row.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    dataValues.push({
                        row: rowNum,
                        col: colNum,
                        value: cell.value,
                    });
                });
            });

            // Valid date should be converted
            const dateCells = dataValues.filter((v) => v.value instanceof Date);
            expect(dateCells.length).toBeGreaterThanOrEqual(1);

            // "N/A" is formatted to "NaT" by formatDate() before the pivot
            // runs. The strict ISO 8601 check correctly rejects "NaT", so
            // the value stays as a string — no Invalid Date is created.
            const natCells = dataValues.filter((v) => v.value === 'NaT');
            expect(natCells.length).toBeGreaterThanOrEqual(1);
            natCells.forEach((cell) => {
                expect(cell.value).not.toBeInstanceOf(Date);
            });
        });

        it('TC6: should not convert any values to Date when onlyRaw is true', async () => {
            const pivotDimension = 'payments_payment_method';
            const dateIndex = 'customers_created_month';
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [dateIndex]: {
                    name: 'created_month',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created month',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.DATE,
                    timeInterval: TimeFrames.MONTH,
                    hidden: false,
                    sql: '${TABLE}.created_month',
                } as Dimension,
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            const rows = [
                {
                    [dateIndex]: '2023-01-01',
                    [creditCardColumn]: 100,
                    [bankTransferColumn]: 200,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.TIME,
                        reference: dateIndex,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: dateIndex,
                    },
                ],
                originalColumns: {},
            };

            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: false,
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: true,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const dateCells: unknown[] = [];
            worksheet!.eachRow((row) => {
                row.eachCell({ includeEmpty: true }, (cell) => {
                    if (cell.value instanceof Date) {
                        dateCells.push(cell.value);
                    }
                });
            });

            expect(dateCells).toHaveLength(0);
        });

        it('TC8: should not convert date columns with WEEK timeframe to Date objects', async () => {
            const pivotDimension = 'payments_payment_method';
            const weekIndex = 'customers_created_week';
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [weekIndex]: {
                    name: 'created_week',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created week',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.DATE,
                    timeInterval: TimeFrames.WEEK,
                    hidden: false,
                    sql: '${TABLE}.created_week',
                } as Dimension,
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            const rows = [
                {
                    [weekIndex]: '2023-01-02',
                    [creditCardColumn]: 100,
                    [bankTransferColumn]: 200,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.TIME,
                        reference: weekIndex,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: weekIndex,
                    },
                ],
                originalColumns: {},
            };

            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: false,
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const dateCells: unknown[] = [];
            worksheet!.eachRow((row) => {
                row.eachCell({ includeEmpty: true }, (cell) => {
                    if (cell.value instanceof Date) {
                        dateCells.push(cell.value);
                    }
                });
            });

            // WEEK is a non-native timeframe, so timeIntervalToExcelNumFmt
            // returns null → no date conversion should happen
            expect(dateCells).toHaveLength(0);
        });

        it('omits a hidden row-index dimension from the XLSX pivot output (regression guard for hiddenDimensionFieldIds)', async () => {
            // Regression guard: PivotConfig.hiddenDimensionFieldIds must cause the
            // hidden dimension to be absent from the rendered headers and body cells.
            // This mirrors the CSV regression guard in pivotResultsAsCsv.test.ts.
            const pivotDimension = 'payments_payment_method';
            const indexDimension = 'customers_created_month'; // will be hidden
            const metric = 'payments_total_revenue';

            const itemMap: ItemsMap = {
                [pivotDimension]: {
                    name: 'payment_method',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Payment method',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.payment_method',
                },
                [indexDimension]: {
                    name: 'created_month',
                    table: 'customers',
                    tableLabel: 'Customers',
                    label: 'Created month',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.STRING,
                    hidden: false,
                    sql: '${TABLE}.created_month',
                },
                [metric]: {
                    name: 'total_revenue',
                    table: 'payments',
                    tableLabel: 'Payments',
                    label: 'Total revenue',
                    fieldType: FieldType.METRIC,
                    type: DimensionType.NUMBER,
                    hidden: false,
                    sql: 'SUM(${TABLE}.amount)',
                },
            };

            const creditCardColumn = `${metric}_any_credit_card`;
            const bankTransferColumn = `${metric}_any_bank_transfer`;

            // The hidden dimension still appears in the SQL-pivoted rows and
            // pivotDetails.indexColumn — the converter must drop it from output.
            const rows = [
                {
                    [indexDimension]: '2023-01',
                    [creditCardColumn]: 100,
                    [bankTransferColumn]: 200,
                },
                {
                    [indexDimension]: '2023-02',
                    [creditCardColumn]: 150,
                    [bankTransferColumn]: 250,
                },
            ];

            const pivotDetails = {
                totalColumnCount: 2,
                valuesColumns: [
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'credit_card',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: creditCardColumn,
                    },
                    {
                        aggregation: VizAggregationOptions.ANY,
                        pivotValues: [
                            {
                                value: 'bank_transfer',
                                referenceField: pivotDimension,
                            },
                        ],
                        referenceField: metric,
                        pivotColumnName: bankTransferColumn,
                    },
                ],
                indexColumn: [
                    {
                        type: VizIndexType.CATEGORY,
                        reference: indexDimension,
                    },
                ],
                groupByColumns: [{ reference: pivotDimension }],
                sortBy: [
                    {
                        direction: SortByDirection.ASC,
                        reference: indexDimension,
                    },
                ],
                originalColumns: {},
            };

            // Hide the row-index dimension via hiddenDimensionFieldIds
            const pivotConfig = {
                pivotDimensions: [pivotDimension],
                metricsAsRows: false,
                hiddenDimensionFieldIds: [indexDimension],
            };

            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows,
                itemMap,
                pivotConfig,
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails,
                enableImprovedExcelDates: true,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore - Buffer type mismatch between exceljs and Node 20
            await workbook.xlsx.load(buffer);
            const worksheet = workbook.getWorksheet('Pivot Table');
            expect(worksheet).toBeDefined();

            const allCellValues: unknown[] = [];
            worksheet!.eachRow((row) => {
                row.eachCell({ includeEmpty: false }, (cell) => {
                    allCellValues.push(cell.value);
                });
            });

            // The hidden dimension's field values must not appear anywhere
            expect(allCellValues).not.toContain('2023-01');
            expect(allCellValues).not.toContain('2023-02');
            // The hidden dimension's label must not appear in headers
            expect(allCellValues).not.toContain('Created month');

            // The pivot-column-header and metric values should still be present
            expect(allCellValues).toContain('credit_card');
            expect(allCellValues).toContain('bank_transfer');
        });

        const downloadGroupedRow = async (
            rule: ReturnType<
                typeof createConditionalFormattingConfigWithSingleColor
            >,
            enableImprovedExcelDates: boolean,
            withRowDimension = false,
        ) => {
            const pivotDimension = 'orders_status';
            const metric = 'orders_revenue';
            const valuesColumns = ['completed', 'placed'].map((value) => ({
                aggregation: VizAggregationOptions.ANY,
                pivotValues: [{ value, referenceField: pivotDimension }],
                referenceField: metric,
                pivotColumnName: `${metric}_any_${value}`,
            }));
            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows: [
                    {
                        ...(withRowDimension ? { orders_customer: 'Ann' } : {}),
                        [`${metric}_any_completed`]: 1079.93,
                        [`${metric}_any_placed`]: 258.64,
                    },
                ],
                itemMap: {
                    orders_customer: {
                        ...mockItemMapWithFormats.string_column,
                        table: 'orders',
                        name: 'customer',
                        label: 'Customer',
                    },
                    [pivotDimension]: {
                        ...mockItemMapWithFormats.string_column,
                        table: 'orders',
                        name: 'status',
                        label: 'Status',
                    },
                    [metric]: {
                        ...mockItemMapWithFormats.number_without_format,
                        table: 'orders',
                        name: 'revenue',
                        label: 'Revenue',
                    },
                },
                pivotConfig: {
                    pivotDimensions: [pivotDimension],
                    metricsAsRows: false,
                },
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails: {
                    totalColumnCount: 2,
                    valuesColumns,
                    indexColumn: withRowDimension
                        ? [
                              {
                                  reference: 'orders_customer',
                                  type: VizIndexType.CATEGORY,
                              },
                          ]
                        : [],
                    groupByColumns: [{ reference: pivotDimension }],
                    sortBy: [],
                    originalColumns: {},
                },
                enableImprovedExcelDates,
                conditionalFormattings: [rule],
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore - Buffer type mismatch between exceljs and Node 20
            await workbook.xlsx.load(buffer);
            const dataRow = workbook.getWorksheet('Pivot Table')!.getRow(3);
            const fillOf = (column: number) => {
                const { fill } = dataRow.getCell(column);
                return fill?.type === 'pattern'
                    ? fill.fgColor?.argb
                    : undefined;
            };
            return { dataRow, fills: [fillOf(1), fillOf(2), fillOf(3)] };
        };

        const revenueOver400 = (
            color: string,
            applyTo?: ConditionalFormattingColorApplyTo,
        ) => {
            const rule = createConditionalFormattingConfigWithSingleColor(
                color,
                { fieldId: 'orders_revenue' },
            );
            rule.rules = [
                {
                    id: 'over-400',
                    operator: FilterOperator.GREATER_THAN,
                    values: [400],
                },
            ];
            rule.applyTo = applyTo;
            return rule;
        };

        it.each([false, true])(
            'fills the cells the chart colours when improved dates is %s',
            async (enableImprovedExcelDates) => {
                const { dataRow, fills } = await downloadGroupedRow(
                    revenueOver400('#e03131'),
                    enableImprovedExcelDates,
                );

                // A is the blank column under the pivot dimension's label
                expect(dataRow.getCell(2).value).toBe(1079.93);
                expect(fills).toEqual([undefined, 'FFE03131', undefined]);
                // Readable text colour as the pivot table picks it
                expect(dataRow.getCell(2).font?.color?.argb).toBe('FF000000');
            },
        );

        it('fills a colour range across pivot columns as the chart does', async () => {
            const { fills } = await downloadGroupedRow(
                {
                    target: { fieldId: 'orders_revenue' },
                    color: { start: '#00ff00', end: '#0000ff' },
                    rule: { min: 'auto', max: 'auto' },
                } as unknown as Parameters<typeof downloadGroupedRow>[0],
                false,
            );

            // 1079.93 tops the range, 258.64 is its bottom
            expect(fills).toEqual([undefined, 'FF0000FF', 'FF00FF00']);
        });

        it.each([
            ['red', 'FFFF0000'],
            ['var(--chart-fill)', undefined],
        ])(
            'writes a %s row fill as %s and still writes the file',
            async (color, argb) => {
                const { dataRow, fills } = await downloadGroupedRow(
                    revenueOver400(
                        color,
                        ConditionalFormattingColorApplyTo.ROW,
                    ),
                    false,
                    true,
                );

                expect(dataRow.getCell(2).value).toBe(1079.93);
                expect(fills).toEqual([argb, argb, argb]);
            },
        );
    });

    describe('format expression integration', () => {
        it('should properly use getFormatExpression for legacy formats', () => {
            // Test that getFormatExpression converts legacy 'usd' to proper Excel format
            const usdField = mockItemMapWithFormats.number_with_usd_format;
            const formatExpression = getFormatExpression(usdField);

            // Should convert legacy 'usd' format to Excel format expression
            expect(formatExpression).toBeTruthy();
            expect(typeof formatExpression).toBe('string');
        });

        it('should handle direct format expressions', () => {
            // Test that getFormatExpression passes through direct format expressions
            const percentField =
                mockItemMapWithFormats.number_with_custom_format;
            const formatExpression = getFormatExpression(percentField);

            // Should return the direct format expression
            expect(formatExpression).toBe('0.00%');
        });

        it('should return default format for number fields without explicit format which keeps up to 3 decimal places', () => {
            // Test that getFormatExpression returns default format for number fields without explicit format
            const noFormatField = mockItemMapWithFormats.number_without_format;
            const formatExpression = getFormatExpression(noFormatField);

            // Should return a default number format for fields without explicit format
            expect(formatExpression).toBe('#,##0.###');
        });

        it('should default unformatted Excel count metrics to whole numbers', () => {
            expect(
                getExcelFormatExpression(
                    mockItemMapWithFormats.count_metric_without_format,
                ),
            ).toBe('#,##0');
            expect(
                getExcelFormatExpression(
                    mockItemMapWithFormats.count_distinct_metric_without_format,
                ),
            ).toBe('#,##0');
        });

        it('should NOT return default format for date fields without explicit format', () => {
            // Test that getFormatExpression returns default format for date fields without explicit format
            const dateField = mockItemMapWithFormats.date_column;
            const formatExpression = getFormatExpression(dateField);

            // Should return a default date format for fields without explicit format
            expect(formatExpression).toBeUndefined();
        });

        it('should handle all Lightdash format expressions correctly', () => {
            // Test various format expressions from our mock data
            const testCases = [
                {
                    field: 'pounds_currency_rounded',
                    expectedFormat: '[$£]#,##0',
                },
                { field: 'dimension_rounded', expectedFormat: '0.00' },
                { field: 'compact_thousands', expectedFormat: '0," K"' },
                { field: 'compact_billions', expectedFormat: '0.00,,," B"' },
                { field: 'euro_currency', expectedFormat: '[$€-407] #,##0.00' },
                { field: 'basic_rounding', expectedFormat: '0' },
                { field: 'one_decimal', expectedFormat: '0.0' },
                {
                    field: 'date_with_custom_format',
                    expectedFormat: 'dd mmmm yyyy',
                },
                {
                    field: 'timestamp_with_custom_format',
                    expectedFormat: 'mm/dd/yyyy hh:mm',
                },
            ];

            testCases.forEach(({ field, expectedFormat }) => {
                const fieldData = mockItemMapWithFormats[field];
                const formatExpression = getFormatExpression(fieldData);
                expect(formatExpression).toBe(expectedFormat);
            });
        });
    });
});

describe('ExcelService conditional formatting in xlsx export (PROD-8199)', () => {
    const numericField = {
        fieldType: FieldType.METRIC,
        type: MetricType.NUMBER,
        name: 'count',
        table: 'orders',
        tableLabel: 'Orders',
        label: 'Orders count',
        sql: '',
        hidden: false,
        compiledSql: '',
        tablesReferences: [],
    } as ItemsMap[string];
    const fieldId = getItemId(numericField);
    const fields: ItemsMap = { [fieldId]: numericField };

    // Private streaming writer, invoked directly so the test exercises the real
    // row-rendering + colorToArgb path that produces the .xlsx fills.
    const { streamJsonlToExcelFile } = ExcelService as unknown as {
        streamJsonlToExcelFile: (
            resultsStream: Readable,
            tempFilePath: string,
            headers: string[],
            fields: ItemsMap,
            onlyRaw: boolean,
            sortedFieldIds: string[],
            timezone?: string,
            conditionalFormattings?: ReturnType<
                typeof createConditionalFormattingConfigWithSingleColor
            >[],
            minMaxMap?: Record<string, { min: number; max: number }>,
        ) => Promise<{ truncated: boolean }>;
    };

    const writeAndReadBack = async (
        rows: Record<string, unknown>[],
        conditionalFormattings: ReturnType<
            typeof createConditionalFormattingConfigWithSingleColor
        >[],
        minMaxMap: Record<string, { min: number; max: number }> = {},
    ) => {
        const tempFilePath = path.join(
            os.tmpdir(),
            `excel-cf-test-${process.pid}-${rows.length}.xlsx`,
        );
        const jsonl = rows.map((row) => JSON.stringify(row)).join('\n');
        await streamJsonlToExcelFile(
            Readable.from([jsonl]),
            tempFilePath,
            ['Orders count'],
            fields,
            false,
            [fieldId],
            undefined,
            conditionalFormattings,
            minMaxMap,
        );

        const workbook = new (await import('exceljs')).Workbook();
        await workbook.xlsx.readFile(tempFilePath);
        const worksheet = workbook.getWorksheet('Sheet1');
        fs.unlinkSync(tempFilePath);
        return worksheet;
    };

    const unwritablePath = path.join(
        os.tmpdir(),
        `missing-dir-${process.pid}`,
        'export.xlsx',
    );

    it('rejects when the export file cannot be written', async () => {
        await expect(
            streamJsonlToExcelFile(
                Readable.from([JSON.stringify({ [fieldId]: 1 })]),
                unwritablePath,
                ['Orders count'],
                fields,
                false,
                [fieldId],
            ),
        ).rejects.toThrow('ENOENT');
    });

    it('rejects when the export file failed before the final commit', async () => {
        // No rows, and the file has already failed to open by the time the
        // results end, so only the commit can report it
        const emptyAfterDelay = new Readable({ read() {} });
        setTimeout(() => emptyAfterDelay.push(null), 50);

        await expect(
            streamJsonlToExcelFile(
                emptyAfterDelay,
                unwritablePath,
                ['Orders count'],
                fields,
                false,
                [fieldId],
            ),
        ).rejects.toThrow('ENOENT');
    });

    it('applies a solid background fill to cells matching a single-color rule', async () => {
        const redConfig = createConditionalFormattingConfigWithSingleColor(
            '#ff0000',
            { fieldId },
        );
        redConfig.rules = [
            {
                id: 'gte-100',
                operator: FilterOperator.GREATER_THAN_OR_EQUAL,
                values: [100],
            },
        ];

        const worksheet = await writeAndReadBack(
            [{ [fieldId]: 150 }, { [fieldId]: 50 }],
            [redConfig],
        );

        // Row 1 is the header; data rows start at 2.
        const matchingCell = worksheet!.getRow(2).getCell(1);
        const nonMatchingCell = worksheet!.getRow(3).getCell(1);

        expect(matchingCell.fill).toMatchObject({
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFFF0000' },
        });
        const nonMatchingFill = nonMatchingCell.fill as
            | { fgColor?: { argb?: string } }
            | undefined;
        expect(nonMatchingFill?.fgColor?.argb).toBeUndefined();
    });

    it('applies an interpolated fill for a color-range rule using the min/max map', async () => {
        const rangeConfig = createConditionalFormattingConfigWithSingleColor(
            '#ff0000',
            { fieldId },
        ) as ReturnType<
            typeof createConditionalFormattingConfigWithSingleColor
        >;
        // Re-shape into a color-range config (start white -> end red).
        const colorRangeConfig = {
            target: { fieldId },
            color: { start: '#ffffff', end: '#ff0000' },
            rule: { min: 'auto' as const, max: 'auto' as const },
        };

        const worksheet = await writeAndReadBack(
            [50, 100, 200].map((value) => ({ [fieldId]: value })),
            [colorRangeConfig as unknown as typeof rangeConfig],
            { [fieldId]: { min: 0, max: 200 } },
        );

        // The colours the results table shows for these values
        expect(
            [2, 3, 4].map((row) => worksheet!.getRow(row).getCell(1).fill),
        ).toMatchObject(
            ['FFFFBFBF', 'FFFF8080', 'FFFF0000'].map((argb) => ({
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb },
            })),
        );
    });
});

describe('ExcelService column totals row in xlsx export (PROD-9169)', () => {
    const dimension = {
        fieldType: FieldType.DIMENSION,
        type: DimensionType.STRING,
        name: 'status',
        table: 'orders',
        tableLabel: 'Orders',
        label: 'Status',
        sql: '',
        hidden: false,
    } as ItemsMap[string];
    const metric = {
        fieldType: FieldType.METRIC,
        type: MetricType.SUM,
        name: 'revenue',
        table: 'orders',
        tableLabel: 'Orders',
        label: 'Revenue',
        sql: '',
        hidden: false,
        compiledSql: '',
        tablesReferences: [],
    } as ItemsMap[string];
    const dimensionId = getItemId(dimension);
    const metricId = getItemId(metric);

    const { streamJsonlToExcelFile } = ExcelService as unknown as {
        streamJsonlToExcelFile: (
            resultsStream: Readable,
            tempFilePath: string,
            headers: string[],
            fields: ItemsMap,
            onlyRaw: boolean,
            sortedFieldIds: string[],
            timezone?: string,
            conditionalFormattings?: undefined,
            minMaxMap?: undefined,
            columnTotals?: Record<string, number>,
        ) => Promise<{ truncated: boolean }>;
    };

    const writeAndReadBack = async ({
        fields,
        sortedFieldIds,
        rows,
        columnTotals,
    }: {
        fields: ItemsMap;
        sortedFieldIds: string[];
        rows: Record<string, unknown>[];
        columnTotals?: Record<string, number>;
    }) => {
        const tempFilePath = path.join(
            os.tmpdir(),
            `excel-totals-test-${process.pid}-${sortedFieldIds.length}-${
                columnTotals ? 'totals' : 'none'
            }.xlsx`,
        );
        const jsonl = rows.map((row) => JSON.stringify(row)).join('\n');
        await streamJsonlToExcelFile(
            Readable.from([jsonl]),
            tempFilePath,
            sortedFieldIds.map((id) => id),
            fields,
            false,
            sortedFieldIds,
            undefined,
            undefined,
            undefined,
            columnTotals,
        );

        const workbook = new (await import('exceljs')).Workbook();
        await workbook.xlsx.readFile(tempFilePath);
        const worksheet = workbook.getWorksheet('Sheet1');
        fs.unlinkSync(tempFilePath);
        return worksheet;
    };

    it('appends a labelled totals row after the data rows', async () => {
        const worksheet = await writeAndReadBack({
            fields: { [dimensionId]: dimension, [metricId]: metric },
            sortedFieldIds: [dimensionId, metricId],
            rows: [
                { [dimensionId]: 'placed', [metricId]: 10 },
                { [dimensionId]: 'shipped', [metricId]: 32.5 },
            ],
            columnTotals: { [metricId]: 42.5 },
        });

        // Row 1 is the header, rows 2-3 the data, row 4 the totals.
        expect(worksheet!.rowCount).toBe(4);
        const totalsRow = worksheet!.getRow(4);
        expect(totalsRow.getCell(1).value).toBe('Total');
        expect(totalsRow.getCell(2).value).toBe(42.5);
    });

    it('keeps a first-column total instead of overwriting it with the label', async () => {
        const worksheet = await writeAndReadBack({
            fields: { [metricId]: metric },
            sortedFieldIds: [metricId],
            rows: [{ [metricId]: 10 }],
            columnTotals: { [metricId]: 10 },
        });

        expect(worksheet!.getRow(2).getCell(1).value).toBe(10);
    });

    it('does not append a row when there are no totals', async () => {
        const worksheet = await writeAndReadBack({
            fields: { [dimensionId]: dimension, [metricId]: metric },
            sortedFieldIds: [dimensionId, metricId],
            rows: [{ [dimensionId]: 'placed', [metricId]: 10 }],
        });

        expect(worksheet!.rowCount).toBe(2);
    });
});

describe('ExcelService subtotal rows in xlsx export', () => {
    const buildField = (
        name: string,
        fieldType: FieldType,
        type: DimensionType | MetricType,
    ) =>
        ({
            fieldType,
            type,
            name,
            table: 'orders',
            tableLabel: 'Orders',
            label: name,
            sql: '',
            hidden: false,
        }) as ItemsMap[string];
    const store = buildField(
        'store',
        FieldType.DIMENSION,
        DimensionType.STRING,
    );
    const product = buildField(
        'product',
        FieldType.DIMENSION,
        DimensionType.STRING,
    );
    const revenue = buildField('revenue', FieldType.METRIC, MetricType.SUM);
    const storeId = getItemId(store);
    const productId = getItemId(product);
    const revenueId = getItemId(revenue);
    const fields = {
        [storeId]: store,
        [productId]: product,
        [revenueId]: revenue,
    };
    const sortedFieldIds = [storeId, productId, revenueId];

    const { streamJsonlToExcelFile } = ExcelService as unknown as {
        streamJsonlToExcelFile: (
            resultsStream: Readable,
            tempFilePath: string,
            headers: string[],
            fields: ItemsMap,
            onlyRaw: boolean,
            sortedFieldIds: string[],
            timezone?: string,
            conditionalFormattings?: undefined,
            minMaxMap?: undefined,
            columnTotals?: Record<string, number>,
            subtotalLevels?: {
                dimensions: string[];
                rows: Record<string, unknown>[];
            }[],
        ) => Promise<{ truncated: boolean }>;
    };

    const writeFile = async (onlyRaw: boolean) => {
        const tempFilePath = path.join(
            os.tmpdir(),
            `excel-subtotals-test-${process.pid}-${onlyRaw}.xlsx`,
        );
        const rows = [
            { [storeId]: 'A', [productId]: 'p1', [revenueId]: 10 },
            { [storeId]: 'B', [productId]: 'p1', [revenueId]: 5 },
            { [storeId]: 'A', [productId]: 'p2', [revenueId]: 20 },
        ];
        await streamJsonlToExcelFile(
            Readable.from([rows.map((row) => JSON.stringify(row)).join('\n')]),
            tempFilePath,
            sortedFieldIds,
            fields,
            onlyRaw,
            sortedFieldIds,
            undefined,
            undefined,
            undefined,
            { [revenueId]: 35 },
            [
                {
                    dimensions: [storeId],
                    rows: [
                        { [storeId]: 'A', [revenueId]: 30 },
                        { [storeId]: 'B', [revenueId]: 5 },
                    ],
                },
            ],
        );
        return tempFilePath;
    };

    const writeAndReadBack = async (onlyRaw: boolean) => {
        const tempFilePath = await writeFile(onlyRaw);
        const workbook = new (await import('exceljs')).Workbook();
        await workbook.xlsx.readFile(tempFilePath);
        const worksheet = workbook.getWorksheet('Sheet1');
        fs.unlinkSync(tempFilePath);
        return worksheet!;
    };

    // exceljs recomputes `collapsed` on read, so the flag is checked in the raw sheet XML
    const writeAndReadSheetXml = async () => {
        const tempFilePath = await writeFile(false);
        const zip = fs.readFileSync(tempFilePath);
        fs.unlinkSync(tempFilePath);
        const directoryEnd = zip.lastIndexOf(
            Buffer.from([0x50, 0x4b, 0x05, 0x06]),
        );
        let offset = zip.readUInt32LE(directoryEnd + 16);
        for (let i = 0; i < zip.readUInt16LE(directoryEnd + 10); i += 1) {
            const nameLength = zip.readUInt16LE(offset + 28);
            const name = zip.toString(
                'utf8',
                offset + 46,
                offset + 46 + nameLength,
            );
            if (name === 'xl/worksheets/sheet1.xml') {
                const localOffset = zip.readUInt32LE(offset + 42);
                const dataStart =
                    localOffset +
                    30 +
                    zip.readUInt16LE(localOffset + 26) +
                    zip.readUInt16LE(localOffset + 28);
                return zlib
                    .inflateRawSync(
                        zip.subarray(
                            dataStart,
                            dataStart + zip.readUInt32LE(offset + 20),
                        ),
                    )
                    .toString('utf8');
            }
            offset +=
                46 +
                nameLength +
                zip.readUInt16LE(offset + 30) +
                zip.readUInt16LE(offset + 32);
        }
        throw new Error('Sheet XML not found');
    };

    it.each([false, true])(
        'writes a bold subtotal row above each group (onlyRaw: %s)',
        async (onlyRaw) => {
            const worksheet = await writeAndReadBack(onlyRaw);
            const values = worksheet
                .getRows(2, worksheet.rowCount - 1)!
                .map((row) => [1, 2, 3].map((col) => row.getCell(col).value));

            expect(values).toEqual([
                ['A', null, 30],
                ['A', 'p1', 10],
                ['A', 'p2', 20],
                ['B', null, 5],
                ['B', 'p1', 5],
                ['Total', null, 35],
            ]);
            expect(
                [2, 3, 5, 6].map(
                    (rowNumber) =>
                        worksheet.getRow(rowNumber).getCell(3).font?.bold ??
                        false,
                ),
            ).toEqual([true, false, true, false]);
        },
    );

    it('outlines each group under its subtotal row, collapsed', async () => {
        const worksheet = await writeAndReadBack(false);

        expect(worksheet.properties.outlineProperties).toEqual({
            summaryBelow: false,
            summaryRight: false,
        });
        const rows = [2, 3, 4, 5, 6, 7].map((rowNumber) =>
            worksheet.getRow(rowNumber),
        );
        expect(rows.map((row) => row.outlineLevel)).toEqual([0, 1, 1, 0, 1, 0]);
        expect(rows.map((row) => row.hidden)).toEqual([
            false,
            true,
            true,
            false,
            true,
            false,
        ]);
    });

    it('flags only the subtotal rows as collapsed', async () => {
        const sheetXml = await writeAndReadSheetXml();
        const collapsedByRow = [...sheetXml.matchAll(/<row r="(\d+)"([^>]*)>/g)]
            .filter(([, , attributes]) => attributes.includes('collapsed="1"'))
            .map(([, rowNumber]) => Number(rowNumber));

        expect(collapsedByRow).toEqual([2, 5]);
    });
});

describe('flat export of stored pivot results', () => {
    const fields: ItemsMap = {
        category: {
            ...mockItemMapWithFormats.string_column,
            name: 'category',
            table: '',
            label: 'Category',
        },
        period: {
            ...mockItemMapWithFormats.string_column,
            name: 'period',
            table: '',
            label: 'Period',
        },
        revenue: {
            ...mockItemMapWithFormats.number_without_format,
            name: 'revenue',
            table: '',
            label: 'Revenue',
        },
    };

    const readWorkbook = async (
        rows: Record<string, unknown>[],
        pivotValuesColumns: Array<{
            referenceField: string;
            pivotColumnName: string;
            aggregation: VizAggregationOptions;
            pivotValues: Array<{
                referenceField: string;
                value: unknown;
            }>;
            columnIndex: number;
        }>,
        columnTotals?: Record<string, number>,
    ) => {
        const workbook = new (await import('exceljs')).Workbook();
        await ExcelService.downloadAsyncExcelDirectly(
            'pivot-results',
            fields,
            {
                resultsStorageClient: {
                    getDownloadStream: async () =>
                        Readable.from([
                            rows.map((row) => JSON.stringify(row)).join('\n'),
                        ]),
                } as unknown as import('../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient').S3ResultsFileStorageClient,
                exportsStorageClient: {
                    uploadExcel: async (stream: Readable) => {
                        await workbook.xlsx.read(stream);
                        return 'export-url';
                    },
                } as unknown as import('../../clients/FileStorage/FileStorageClient').FileStorageClient,
            },
            {
                columnOrder: ['category', 'period', 'revenue'],
                pivotValuesColumns,
                columnTotals,
            },
        );
        return workbook.getWorksheet('Sheet1')!.getSheetValues();
    };

    it('expands sparse periods while preserving nulls and zeroes', async () => {
        const sheetValues = await readWorkbook(
            [
                { category: 'A', revenue_sum_jan: 10, revenue_sum_feb: 20 },
                { category: 'B', revenue_sum_feb: 0 },
                { category: 'C', revenue_sum_jan: null },
            ],
            [
                {
                    referenceField: 'revenue',
                    pivotColumnName: 'revenue_sum_jan',
                    aggregation: VizAggregationOptions.SUM,
                    pivotValues: [
                        { referenceField: 'period', value: 'January' },
                    ],
                    columnIndex: 1,
                },
                {
                    referenceField: 'revenue',
                    pivotColumnName: 'revenue_sum_feb',
                    aggregation: VizAggregationOptions.SUM,
                    pivotValues: [
                        { referenceField: 'period', value: 'February' },
                    ],
                    columnIndex: 2,
                },
            ],
            { revenue: 30 },
        );

        expect(sheetValues).toEqual([
            undefined,
            [undefined, 'Category', 'Period', 'Revenue'],
            [undefined, 'A', 'January', 10],
            [undefined, 'A', 'February', 20],
            [undefined, 'B', 'February', 0],
            [undefined, 'C', 'January'],
            [undefined, 'Total', undefined, 30],
        ]);
    });

    it('keeps multiple aggregations of one SQL field distinct', async () => {
        const sheetValues = await readWorkbook(
            [
                {
                    category: 'A',
                    revenue_sum_jan: 10,
                    revenue_avg_jan: 5,
                    revenue_sum_feb: 20,
                    revenue_avg_feb: 8,
                },
            ],
            [
                {
                    referenceField: 'revenue',
                    pivotColumnName: 'revenue_sum_jan',
                    aggregation: VizAggregationOptions.SUM,
                    pivotValues: [
                        { referenceField: 'period', value: 'January' },
                    ],
                    columnIndex: 1,
                },
                {
                    referenceField: 'revenue',
                    pivotColumnName: 'revenue_avg_jan',
                    aggregation: VizAggregationOptions.AVERAGE,
                    pivotValues: [
                        { referenceField: 'period', value: 'January' },
                    ],
                    columnIndex: 1,
                },
                {
                    referenceField: 'revenue',
                    pivotColumnName: 'revenue_sum_feb',
                    aggregation: VizAggregationOptions.SUM,
                    pivotValues: [
                        { referenceField: 'period', value: 'February' },
                    ],
                    columnIndex: 2,
                },
                {
                    referenceField: 'revenue',
                    pivotColumnName: 'revenue_avg_feb',
                    aggregation: VizAggregationOptions.AVERAGE,
                    pivotValues: [
                        { referenceField: 'period', value: 'February' },
                    ],
                    columnIndex: 2,
                },
            ],
        );

        expect(sheetValues).toEqual([
            undefined,
            [undefined, 'Category', 'Period', 'Revenue (SUM)', 'Revenue (AVG)'],
            [undefined, 'A', 'January', 10, 5],
            [undefined, 'A', 'February', 20, 8],
        ]);
    });
});

describe('chart image xlsx export', () => {
    type ImageWithExt = { range: { ext?: { width: number; height: number } } };
    const loadWorkbook = async (buffer: Buffer | ArrayBuffer) => {
        const workbook = new (await import('exceljs')).Workbook();
        const arrayBuffer =
            buffer instanceof ArrayBuffer
                ? buffer
                : buffer.buffer.slice(
                      buffer.byteOffset,
                      buffer.byteOffset + buffer.byteLength,
                  );
        await workbook.xlsx.load(arrayBuffer as ArrayBuffer);
        return workbook;
    };

    // Smallest valid PNG header: 8-byte signature, IHDR length/type, then
    // width and height as big-endian uint32. Body bytes are irrelevant here.
    const createPngBuffer = (width: number, height: number) => {
        const buffer = Buffer.alloc(64);
        Buffer.from('89504e470d0a1a0a', 'hex').copy(buffer, 0);
        buffer.writeUInt32BE(13, 8);
        buffer.write('IHDR', 12, 'ascii');
        buffer.writeUInt32BE(width, 16);
        buffer.writeUInt32BE(height, 20);
        return buffer;
    };

    it('reads width and height from the PNG header', () => {
        expect(
            ExcelService.getPngDimensions(createPngBuffer(1400, 768)),
        ).toEqual({ width: 1400, height: 768 });
        expect(
            ExcelService.getPngDimensions(Buffer.from('not a png at all')),
        ).toBeNull();
    });

    it('embeds the chart image on a single sheet named after the chart', async () => {
        const imageBuffer = createPngBuffer(1400, 768);
        const excelBuffer = await ExcelService.buildChartImageWorkbook({
            imageBuffer,
            sheetName: 'Revenue: by / month ? really long name over thirty one',
        });

        const workbook = await loadWorkbook(excelBuffer);

        expect(workbook.worksheets).toHaveLength(1);
        const [worksheet] = workbook.worksheets;
        expect(worksheet.name).toBe('Revenue_ by _ month _ really lo');
        expect(worksheet.rowCount).toBe(0);

        const images = worksheet.getImages();
        expect(images).toHaveLength(1);
        expect(images[0].range.tl.nativeCol).toBe(0);
        expect(images[0].range.tl.nativeRow).toBe(0);
        // 1400px wide screenshots shrink to 1000px, keeping the aspect ratio
        expect((images[0] as ImageWithExt).range.ext).toEqual({
            width: 1000,
            height: 549,
        });

        const stored = workbook.getImage(Number(images[0].imageId));
        expect(stored.extension).toBe('png');
        expect(Buffer.from(stored.buffer!).equals(imageBuffer)).toBe(true);
    });

    it('keeps images narrower than the cap at their own size', async () => {
        const excelBuffer = await ExcelService.buildChartImageWorkbook({
            imageBuffer: createPngBuffer(768, 500),
            sheetName: 'Big number',
        });
        const workbook = await loadWorkbook(excelBuffer);
        expect(
            (workbook.worksheets[0].getImages()[0] as ImageWithExt).range.ext,
        ).toEqual({ width: 768, height: 500 });
    });

    it('rejects buffers that are not PNGs', async () => {
        await expect(
            ExcelService.buildChartImageWorkbook({
                imageBuffer: Buffer.from('GIF89a'),
                sheetName: 'chart',
            }),
        ).rejects.toThrow('not a PNG');
    });

    it('uploads the workbook to the exports bucket under an xlsx file id', async () => {
        let uploaded: Buffer | undefined;
        let uploadedName: string | undefined;
        let uploadedDownloadName: string | undefined;
        const result = await ExcelService.downloadChartImageXlsx({
            imageBuffer: createPngBuffer(1400, 768),
            chartName: 'Orders over time',
            attachmentDownloadName: 'Orders over time_2026-11-09',
            exportsStorageClient: {
                uploadExcel: async (
                    stream: Readable,
                    name: string,
                    downloadName?: string,
                ) => {
                    const chunks: Buffer[] = [];
                    for await (const chunk of stream) {
                        chunks.push(Buffer.from(chunk));
                    }
                    uploaded = Buffer.concat(chunks);
                    uploadedName = name;
                    uploadedDownloadName = downloadName;
                    return 'https://exports/chart.xlsx';
                },
            } as unknown as import('../../clients/FileStorage/FileStorageClient').FileStorageClient,
        });

        expect(result).toEqual({
            fileUrl: 'https://exports/chart.xlsx',
            truncated: false,
            s3Key: uploadedName,
        });
        expect(uploadedName).toMatch(
            /^xlsx-Orders over time_2026-11-09-.*\.xlsx$/,
        );
        expect(uploadedDownloadName).toBe('Orders over time_2026-11-09.xlsx');

        const workbook = await loadWorkbook(uploaded!);
        expect(workbook.worksheets[0].name).toBe('Orders over time');
        expect(workbook.worksheets[0].getImages()).toHaveLength(1);
    });
});

describe('ExcelService field urls as hyperlinks in xlsx export', () => {
    const customerIdField = {
        ...mockItemMapWithFormats.number_without_format,
        fieldType: FieldType.DIMENSION,
        name: 'customer_id',
        table: 'customers',
        label: 'Customer id',
    } as ItemsMap[string];
    const firstNameField = {
        ...mockItemMapWithFormats.string_column,
        name: 'first_name',
        table: 'customers',
        label: 'First name',
        urls: [
            {
                label: 'URL from value',
                url: 'https://example.com/company/${value.formatted | url_encode }',
            },
            {
                label: 'URL from row value',
                url: 'https://example.com/customers/${row.customers.customer_id.raw}',
            },
        ],
    } as ItemsMap[string];
    const lastNameField = {
        ...mockItemMapWithFormats.string_column,
        name: 'last_name',
        table: 'customers',
        label: 'Last name',
        urls: [
            {
                label: 'URL from row value',
                url: 'https://example.com/customers/${row.customers.customer_id.raw}',
            },
        ],
    } as ItemsMap[string];
    const plainField = {
        ...mockItemMapWithFormats.string_column,
        name: 'email',
        table: 'customers',
        label: 'Email',
    } as ItemsMap[string];
    const fields: ItemsMap = {
        customers_customer_id: customerIdField,
        customers_first_name: firstNameField,
        customers_last_name: lastNameField,
        customers_email: plainField,
    };
    const stringFieldWithUrl = (url: string): ItemsMap =>
        ({
            customers_first_name: {
                ...firstNameField,
                urls: [{ label: 'Open', url }],
            },
        }) as ItemsMap;

    const { streamJsonlToExcelFile } = ExcelService as unknown as {
        streamJsonlToExcelFile: (
            resultsStream: Readable,
            tempFilePath: string,
            headers: string[],
            fields: ItemsMap,
            onlyRaw: boolean,
            sortedFieldIds: string[],
            timezone?: string,
            conditionalFormattings?: ReturnType<
                typeof createConditionalFormattingConfigWithSingleColor
            >[],
        ) => Promise<{ truncated: boolean }>;
    };

    const writeAndReadBack = async (
        rows: Record<string, unknown>[],
        sortedFieldIds: string[],
        {
            onlyRaw = false,
            itemsMap = fields,
            conditionalFormattings,
        }: {
            onlyRaw?: boolean;
            itemsMap?: ItemsMap;
            conditionalFormattings?: ReturnType<
                typeof createConditionalFormattingConfigWithSingleColor
            >[];
        } = {},
    ) => {
        const tempFilePath = path.join(
            os.tmpdir(),
            `excel-urls-test-${process.pid}-${Math.random()
                .toString(36)
                .slice(2)}.xlsx`,
        );
        await streamJsonlToExcelFile(
            Readable.from([rows.map((row) => JSON.stringify(row)).join('\n')]),
            tempFilePath,
            sortedFieldIds,
            itemsMap,
            onlyRaw,
            sortedFieldIds,
            undefined,
            conditionalFormattings,
        );
        const workbook = new (await import('exceljs')).Workbook();
        await workbook.xlsx.readFile(tempFilePath);
        fs.unlinkSync(tempFilePath);
        return workbook.getWorksheet('Sheet1')!;
    };

    it('writes a dimension with urls as a hyperlink cell using the first url', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_first_name: 'Ann Lee', customers_customer_id: 7 }],
            ['customers_first_name', 'customers_customer_id'],
        );
        const cell = worksheet.getRow(2).getCell(1);
        expect(cell.value).toEqual({
            text: 'Ann Lee',
            hyperlink: 'https://example.com/company/Ann+Lee',
        });
        // the id column has no urls and stays a plain numeric cell
        expect(worksheet.getRow(2).getCell(2).value).toBe(7);
    });

    it('styles hyperlink cells as blue underlined links', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_first_name: 'Ann' }],
            ['customers_first_name'],
        );
        expect(worksheet.getRow(2).getCell(1).font).toMatchObject({
            underline: true,
            color: { argb: 'FF0563C1' },
        });
    });

    it.each(['#ff0000', 'red'])(
        'keeps a %s conditional formatting colour on a linked cell',
        async (color) => {
            const config = createConditionalFormattingConfigWithSingleColor(
                color,
                { fieldId: 'customers_first_name' },
            );
            config.rules = [
                {
                    id: 'is-ann',
                    operator: FilterOperator.EQUALS,
                    values: ['Ann'],
                },
            ];
            const worksheet = await writeAndReadBack(
                [{ customers_first_name: 'Ann' }],
                ['customers_first_name'],
                { conditionalFormattings: [config] },
            );
            const cell = worksheet.getRow(2).getCell(1);
            expect(cell.value).toMatchObject({
                hyperlink: 'https://example.com/company/Ann',
            });
            expect(cell.fill).toMatchObject({ fgColor: { argb: 'FFFF0000' } });
            expect(cell.font?.underline).toBe(true);
            expect(cell.font?.color?.argb).not.toBe('FF0563C1');
        },
    );

    it('percent-encodes a template that renders a space', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_first_name: 'Ann Lee' }],
            ['customers_first_name'],
            {
                itemsMap: stringFieldWithUrl(
                    'https://example.com/company/${value.formatted}',
                ),
            },
        );
        expect(worksheet.getRow(2).getCell(1).value).toEqual({
            text: 'Ann Lee',
            hyperlink: 'https://example.com/company/Ann%20Lee',
        });
    });

    it('keeps plain text when the rendered url is longer than Excel allows', async () => {
        const longValue = 'a'.repeat(2100);
        const worksheet = await writeAndReadBack(
            [{ customers_first_name: longValue }],
            ['customers_first_name'],
            {
                itemsMap: stringFieldWithUrl(
                    'https://example.com/${value.raw}',
                ),
            },
        );
        expect(worksheet.getRow(2).getCell(1).value).toBe(longValue);
    });

    it.each([
        // eslint-disable-next-line no-script-url
        'javascript:alert(1)',
        'data:text/html,hello',
        '/customers/${value.raw}',
        '//example.com/customers/${value.raw}',
    ])('keeps plain text for the non-http(s) url %s', async (url) => {
        const worksheet = await writeAndReadBack(
            [{ customers_first_name: 'Ann' }],
            ['customers_first_name'],
            { itemsMap: stringFieldWithUrl(url) },
        );
        expect(worksheet.getRow(2).getCell(1).value).toBe('Ann');
    });

    it('resolves a url template that references another field in the row', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_last_name: 'Lee', customers_customer_id: 42 }],
            ['customers_last_name', 'customers_customer_id'],
        );
        expect(worksheet.getRow(2).getCell(1).value).toEqual({
            text: 'Lee',
            hyperlink: 'https://example.com/customers/42',
        });
    });

    it('uses hidden fields from the results row to resolve row references', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_last_name: 'Lee', customers_customer_id: 42 }],
            ['customers_last_name'],
        );
        expect(worksheet.getRow(2).getCell(1).value).toEqual({
            text: 'Lee',
            hyperlink: 'https://example.com/customers/42',
        });
    });

    it('keeps plain text when the template references a field missing from the row', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_last_name: 'Lee' }],
            ['customers_last_name'],
        );
        expect(worksheet.getRow(2).getCell(1).value).toBe('Lee');
    });

    it('leaves fields without urls untouched and skips null values', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_email: 'a@example.com', customers_first_name: null }],
            ['customers_email', 'customers_first_name'],
        );
        expect(worksheet.getRow(2).getCell(1).value).toBe('a@example.com');
        expect(worksheet.getRow(2).getCell(2).value).toBeNull();
    });

    it('links a raw value that is itself a url, like the results table does', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_email: 'https://example.com/profile/1' }],
            ['customers_email'],
        );
        expect(worksheet.getRow(2).getCell(1).value).toEqual({
            text: 'https://example.com/profile/1',
            hyperlink: 'https://example.com/profile/1',
        });
    });

    it('keeps numeric dimensions with urls as plain numbers', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_customer_id: 12345 }],
            ['customers_customer_id'],
            {
                itemsMap: {
                    customers_customer_id: {
                        ...customerIdField,
                        format: '#,##0',
                        urls: [
                            {
                                label: 'Open',
                                url: 'https://example.com/customers/${value.raw}',
                            },
                        ],
                    } as ItemsMap[string],
                },
            },
        );
        expect(worksheet.getRow(2).getCell(1).value).toBe(12345);
    });

    it('keeps date dimensions with urls as plain dates', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_signup_date: '2024-01-02' }],
            ['customers_signup_date'],
            {
                itemsMap: {
                    customers_signup_date: {
                        ...mockItemMapWithFormats.date_column,
                        name: 'signup_date',
                        table: 'customers',
                        urls: [
                            {
                                label: 'Open',
                                url: 'https://example.com/day/${value.raw}',
                            },
                        ],
                    } as ItemsMap[string],
                },
            },
        );
        expect(worksheet.getRow(2).getCell(1).value).toBeInstanceOf(Date);
    });

    it('keeps the raw value as link text in raw export mode', async () => {
        const worksheet = await writeAndReadBack(
            [{ customers_first_name: 'Ann', customers_customer_id: 7 }],
            ['customers_first_name', 'customers_customer_id'],
            { onlyRaw: true },
        );
        expect(worksheet.getRow(2).getCell(1).value).toEqual({
            text: 'Ann',
            hyperlink: 'https://example.com/company/Ann',
        });
    });

    it('stops linking once the sheet reaches the Excel hyperlink cap', async () => {
        const cap = 65_530;
        const rows = Array.from({ length: cap + 5 }, (_, i) => ({
            customers_first_name: `n${i}`,
        }));
        const worksheet = await writeAndReadBack(rows, [
            'customers_first_name',
        ]);
        let linked = 0;
        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return;
            const { value } = row.getCell(1);
            if (typeof value === 'object' && value && 'hyperlink' in value) {
                linked += 1;
            }
        });
        expect(linked).toBe(cap);
        expect(worksheet.getRow(cap + 2).getCell(1).value).toBe(`n${cap}`);
    }, 60_000);

    it.each([
        ['legacy', false],
        ['improved-dates', true],
    ])(
        'writes hyperlinks for index dimensions in the %s pivot writer',
        async (_writer, enableImprovedExcelDates) => {
            const pivotDimension = 'orders_status';
            const metric = 'number_without_format';
            const completedColumn = `${metric}_any_completed`;
            const itemMap: ItemsMap = {
                ...mockItemMapWithFormats,
                customers_first_name: firstNameField,
                customers_customer_id: customerIdField,
                [pivotDimension]: {
                    ...mockItemMapWithFormats.string_column,
                    name: 'orders_status',
                    label: 'Status',
                },
            };
            const buffer = await ExcelService.downloadPivotTableXlsx({
                rows: [
                    {
                        customers_first_name: 'Ann',
                        customers_customer_id: 7,
                        [completedColumn]: 3,
                    },
                ],
                itemMap,
                pivotConfig: {
                    pivotDimensions: [pivotDimension],
                    metricsAsRows: false,
                },
                onlyRaw: false,
                customLabels: undefined,
                pivotDetails: {
                    totalColumnCount: 1,
                    valuesColumns: [
                        {
                            aggregation: VizAggregationOptions.ANY,
                            pivotValues: [
                                {
                                    value: 'completed',
                                    referenceField: pivotDimension,
                                },
                            ],
                            referenceField: metric,
                            pivotColumnName: completedColumn,
                        },
                    ],
                    indexColumn: [
                        {
                            type: VizIndexType.CATEGORY,
                            reference: 'customers_first_name',
                        },
                        {
                            type: VizIndexType.CATEGORY,
                            reference: 'customers_customer_id',
                        },
                    ],
                    groupByColumns: [{ reference: pivotDimension }],
                    sortBy: [],
                    originalColumns: {},
                },
                enableImprovedExcelDates,
            });

            const workbook = new (await import('exceljs')).Workbook();
            // @ts-ignore - Buffer type mismatch between exceljs and Node 20
            await workbook.xlsx.load(buffer);
            const row = workbook.getWorksheet('Pivot Table')!.getRow(3);
            expect(row.getCell(1).value).toEqual({
                text: 'Ann',
                hyperlink: 'https://example.com/company/Ann',
            });
            expect(row.getCell(1).font).toMatchObject({ underline: true });
            expect(row.getCell(2).value).toBe(7);
            expect(row.getCell(3).value).toBe(3);
        },
    );
});
