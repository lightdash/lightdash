import { DimensionType } from '../types/field';
import { FilterOperator, FilterType } from '../types/filter';
import { anchorTimestampFilterValues, toFilterInstant } from './filterInstant';

describe('toFilterInstant', () => {
    it.each([
        [
            'Asia/Tokyo',
            '2025-01-01',
            '2024-12-31T15:00:00.000Z',
            '2025-01-01T14:59:59.999Z',
        ],
        [
            'UTC',
            '2025-01-01',
            '2025-01-01T00:00:00.000Z',
            '2025-01-01T23:59:59.999Z',
        ],
        [
            'America/Sao_Paulo',
            '2025-01-01',
            '2025-01-01T03:00:00.000Z',
            '2025-01-02T02:59:59.999Z',
        ],
        // 23-hour day: clocks jump forward at 02:00
        [
            'America/New_York',
            '2025-03-09',
            '2025-03-09T05:00:00.000Z',
            '2025-03-10T03:59:59.999Z',
        ],
        // 25-hour day: clocks fall back at midnight
        [
            'Africa/Cairo',
            '2025-10-30',
            '2025-10-29T21:00:00.000Z',
            '2025-10-30T21:59:59.999Z',
        ],
        [
            null,
            '2025-01-31',
            '2025-01-31T00:00:00.000Z',
            '2025-01-31T23:59:59.999Z',
        ],
    ])(
        'reads a bare date as the calendar day in %s',
        (timezone, value, start, inclusiveEnd) => {
            expect(toFilterInstant(value, 'start', timezone)).toBe(start);
            expect(toFilterInstant(value, 'inclusiveEnd', timezone)).toBe(
                inclusiveEnd,
            );
        },
    );

    it('passes UTC datetimes through unchanged', () => {
        expect(
            toFilterInstant('2025-01-01T12:00Z', 'inclusiveEnd', 'Asia/Tokyo'),
        ).toBe('2025-01-01T12:00Z');
    });

    it('converts explicit offsets to the same UTC instant', () => {
        expect(
            toFilterInstant(
                '2025-01-01T00:00:00+09:00',
                'inclusiveEnd',
                'America/New_York',
            ),
        ).toBe('2024-12-31T15:00:00.000Z');
    });

    it('reads a fixed-offset zone', () => {
        expect(toFilterInstant('2025-01-01', 'start', '+09:00')).toBe(
            '2024-12-31T15:00:00.000Z',
        );
        expect(toFilterInstant('2025-01-01', 'inclusiveEnd', '-03:30')).toBe(
            '2025-01-02T03:29:59.999Z',
        );
    });

    it('rejects a zone it cannot convert instead of falling back to UTC', () => {
        expect(() =>
            toFilterInstant('2025-01-01', 'start', 'Mars/Olympus'),
        ).toThrow('not supported');
    });

    it('rejects a datetime without a zone', () => {
        expect(() =>
            toFilterInstant('2025-01-01T00:00:00', 'start', 'Asia/Tokyo'),
        ).toThrow();
    });
});

describe('anchorTimestampFilterValues', () => {
    const rule = (fieldType: DimensionType, operator: FilterOperator) => ({
        fieldType,
        fieldFilterType: FilterType.DATE,
        operator,
    });

    it('anchors a timestamp upper bound to the end of the day', () => {
        expect(
            anchorTimestampFilterValues(
                rule(
                    DimensionType.TIMESTAMP,
                    FilterOperator.LESS_THAN_OR_EQUAL,
                ),
                ['2025-01-31'],
                'Asia/Tokyo',
            ),
        ).toEqual(['2025-01-31T14:59:59.999Z']);
    });

    it('returns the same values for DATE fields and non-date values', () => {
        const dates = ['2025-01-01', '2025-01-31'];
        expect(
            anchorTimestampFilterValues(
                rule(DimensionType.DATE, FilterOperator.IN_BETWEEN),
                dates,
                'Asia/Tokyo',
            ),
        ).toBe(dates);
        const counts = [1];
        expect(
            anchorTimestampFilterValues(
                rule(DimensionType.TIMESTAMP, FilterOperator.IN_THE_PAST),
                counts,
                'Asia/Tokyo',
            ),
        ).toBe(counts);
    });
});
