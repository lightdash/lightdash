import {
    DimensionType,
    FieldType,
    MetricType,
    TimeFrames,
    type ItemsMap,
    type TrendLineFit,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { getTrendLineSummary } from './trendLineSummary';

const DAY = 24 * 60 * 60 * 1000;
const base = { table: 'o', tableLabel: 'Orders', sql: '', hidden: false };
const getDate = (timeInterval: TimeFrames) =>
    ({
        ...base,
        fieldType: FieldType.DIMENSION,
        type: DimensionType.DATE,
        name: 'date',
        label: 'Date',
        timeInterval,
    }) as ItemsMap[string];
const itemsMap = {
    revenue: {
        ...base,
        fieldType: FieldType.METRIC,
        type: MetricType.SUM,
        name: 'revenue',
        label: 'Revenue',
        format: '$#,##0',
    },
    count: {
        ...base,
        fieldType: FieldType.METRIC,
        type: MetricType.COUNT,
        name: 'count',
        label: 'Count',
    },
} as unknown as ItemsMap;
const getFit = (overrides: Partial<TrendLineFit> = {}): TrendLineFit => ({
    uuid: 't',
    fieldId: 'revenue',
    xScale: 'time',
    slope: 10 / DAY,
    ...overrides,
});

describe('getTrendLineSummary', () => {
    it.each([
        [TimeFrames.DAY, '+$10 per day'],
        [TimeFrames.WEEK, '+$70 per week'],
        [TimeFrames.MONTH, '+$304 per month'],
        [TimeFrames.QUARTER, '+$913 per quarter'],
    ])('reads the change per %s', (interval, expected) => {
        expect(getTrendLineSummary(getFit(), getDate(interval), itemsMap)).toBe(
            expected,
        );
    });

    it('puts the sign before the currency', () => {
        expect(
            getTrendLineSummary(
                getFit({ slope: -10 / DAY }),
                getDate(TimeFrames.DAY),
                itemsMap,
            ),
        ).toBe('-$10 per day');
    });

    it('keeps a slow change visible when the format has no decimals', () => {
        expect(
            getTrendLineSummary(
                getFit({ slope: 0.123 / DAY }),
                getDate(TimeFrames.DAY),
                itemsMap,
            ),
        ).toBe('+0.12 per day');
    });

    it.each([
        [3.141, '+3.1 per day'],
        [-0.863, '-0.86 per day'],
        [1234.56, '+1,235 per day'],
    ])('rounds %s for a field without a format', (change, expected) => {
        expect(
            getTrendLineSummary(
                getFit({ fieldId: 'count', slope: change / DAY }),
                getDate(TimeFrames.DAY),
                itemsMap,
            ),
        ).toBe(expected);
    });

    it('names the x field on a numeric axis', () => {
        expect(
            getTrendLineSummary(
                getFit({ xScale: 'value', slope: 0 }),
                itemsMap.count,
                itemsMap,
            ),
        ).toBe('$0 per unit of Count');
    });
});
