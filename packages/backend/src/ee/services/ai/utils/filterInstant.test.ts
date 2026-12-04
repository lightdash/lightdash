import {
    DimensionType,
    FilterOperator,
    FilterType,
    isValidTimezone,
} from '@lightdash/common';
import moment from 'moment-timezone';
import {
    anchorTimestampFilterValues,
    toFilterInstant,
    toZonedDate,
} from './filterInstant';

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
        // Stopped changing clocks in 2026
        [
            'America/Vancouver',
            '2026-12-02',
            '2026-12-02T07:00:00.000Z',
            '2026-12-03T06:59:59.999Z',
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

    it('reads the last representable day as an upper bound', () => {
        expect(toFilterInstant('9999-12-31', 'inclusiveEnd', null)).toBe(
            '9999-12-31T23:59:59.999Z',
        );
    });

    it.each([
        ['9999-12-31', 'inclusiveEnd', 'America/New_York'],
        ['0001-01-01', 'start', 'Asia/Tokyo'],
    ] as const)(
        'rejects %s when its %s leaves four-digit years in %s',
        (value, role, timezone) => {
            expect(() => toFilterInstant(value, role, timezone)).toThrow(
                'outside years 0001-9999',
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
        expect(toFilterInstant('2025-01-01', 'start', '+09')).toBe(
            '2024-12-31T15:00:00.000Z',
        );
        expect(toFilterInstant('2025-01-15', 'start', '+23:59')).toBe(
            '2025-01-14T00:01:00.000Z',
        );
        expect(toFilterInstant('2025-01-15', 'start', '\u221203:30')).toBe(
            '2025-01-15T03:30:00.000Z',
        );
    });

    it('reads every zone a project can hold the way Intl does', () => {
        const wallClock = (iso: string, timeZone: string) => {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone,
                hourCycle: 'h23',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
            }).formatToParts(new Date(iso));
            const part = (type: string) =>
                parts.find((p) => p.type === type)?.value;
            return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;
        };
        const names = [
            ...Intl.supportedValuesOf('timeZone'),
            ...moment.tz.names(),
        ];
        const zones = [
            ...names,
            ...names.map((name) => name.toLowerCase()),
            '+09',
            '-0530',
            '+09:00',
            '+23:59',
            '-12:01',
            '\u221203:30',
        ].filter((zone) => isValidTimezone(zone));
        const noon = '2025-01-15T12:00:00Z';
        const agreesWithIntl = (zone: string) => {
            try {
                return (
                    wallClock(
                        toFilterInstant('2025-01-15', 'start', zone),
                        zone,
                    ) === '2025-01-15 00:00' &&
                    toZonedDate(new Date(noon), zone) ===
                        wallClock(noon, zone).slice(0, 10)
                );
            } catch {
                return false;
            }
        };
        const mismatches = zones.filter((zone) => !agreesWithIntl(zone));
        expect(mismatches).toEqual([]);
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
