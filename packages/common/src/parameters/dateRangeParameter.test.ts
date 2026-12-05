import { FilterOperator, UnitOfTime } from '../types/filter';
import {
    type DateRangeParameterValue,
    type ParametersValuesMap,
} from '../types/parameters';
import { WeekDay } from '../utils/timeFrames';
import {
    expandDateRangeParameters,
    getDateRangeDefinedValues,
    getDateRangePartKeys,
    getFormatParameterValues,
    getReferencedParameterName,
    parseDateRangeDefault,
    resolveDateRange,
    splitUsedDateRangeParameterValues,
    validateDateRangeParameterValues,
} from './dateRangeParameter';

const resolve = (
    input: string,
    now: string,
    {
        timezone = 'UTC',
        startOfWeek = WeekDay.MONDAY,
    }: { timezone?: string; startOfWeek?: WeekDay } = {},
) => {
    const value = parseDateRangeDefault(input);
    if (!value) throw new Error(`Unparsed: ${input}`);
    return resolveDateRange(value, {
        now: new Date(now),
        timezone,
        startOfWeek,
    });
};

describe('parseDateRangeDefault', () => {
    it.each<[string, DateRangeParameterValue]>([
        [
            'inThePast 14 days',
            {
                operator: FilterOperator.IN_THE_PAST,
                values: [14],
                settings: { unitOfTime: UnitOfTime.days, completed: false },
            },
        ],
        [
            'inThePast 3 completed months',
            {
                operator: FilterOperator.IN_THE_PAST,
                values: [3],
                settings: { unitOfTime: UnitOfTime.months, completed: true },
            },
        ],
        [
            'inTheNext 2 completed weeks',
            {
                operator: FilterOperator.IN_THE_NEXT,
                values: [2],
                settings: { unitOfTime: UnitOfTime.weeks, completed: true },
            },
        ],
        [
            'inTheCurrent quarter',
            {
                operator: FilterOperator.IN_THE_CURRENT,
                values: [1],
                settings: { unitOfTime: UnitOfTime.quarters },
            },
        ],
        [
            'inThePast 1 day',
            {
                operator: FilterOperator.IN_THE_PAST,
                values: [1],
                settings: { unitOfTime: UnitOfTime.days, completed: false },
            },
        ],
        [
            'inTheNext 1 completed week',
            {
                operator: FilterOperator.IN_THE_NEXT,
                values: [1],
                settings: { unitOfTime: UnitOfTime.weeks, completed: true },
            },
        ],
        [
            'between 2024-01-01 and 2024-03-31',
            {
                operator: FilterOperator.IN_BETWEEN,
                values: ['2024-01-01', '2024-03-31'],
                settings: null,
            },
        ],
        [
            'between 2024-01-01T00:00:00Z and 2024-03-31T23:59:59Z',
            {
                operator: FilterOperator.IN_BETWEEN,
                values: ['2024-01-01', '2024-03-31'],
                settings: null,
            },
        ],
    ])('parses "%s"', (input, expected) => {
        expect(parseDateRangeDefault(input)).toEqual(expected);
    });

    it.each([
        'today',
        '7 days ago',
        '2024-01-01',
        '',
        'inThePast 0 days',
        'inThePast 1.5 days',
        'inThePast 3 hours',
        'inTheCurrent month to date',
        'notInTheCurrent month',
        'between 1 and 5',
        'between 2024-03-01 and 2024-01-01',
        'between 2023-02-29 and 2023-03-01',
        // Values the query-time validator refuses
        'inThePast 101 years',
        'inTheCurrent days',
    ])('rejects "%s"', (input) => {
        expect(parseDateRangeDefault(input)).toBeNull();
    });
});

describe('resolveDateRange', () => {
    // A Wednesday
    const now = '2024-05-15T12:00:00Z';

    it.each([
        ['inThePast 14 days', '2024-05-01', '2024-05-15'],
        ['inThePast 14 completed days', '2024-05-01', '2024-05-14'],
        ['inThePast 2 weeks', '2024-05-01', '2024-05-15'],
        ['inThePast 2 completed weeks', '2024-04-29', '2024-05-12'],
        ['inThePast 3 months', '2024-02-15', '2024-05-15'],
        ['inThePast 3 completed months', '2024-02-01', '2024-04-30'],
        ['inThePast 1 completed quarters', '2024-01-01', '2024-03-31'],
        ['inThePast 1 completed years', '2023-01-01', '2023-12-31'],
        ['inTheNext 7 days', '2024-05-15', '2024-05-22'],
        ['inTheNext 7 completed days', '2024-05-16', '2024-05-22'],
        ['inTheNext 2 completed weeks', '2024-05-20', '2024-06-02'],
        ['inTheNext 1 months', '2024-05-15', '2024-06-15'],
        ['inTheNext 1 completed months', '2024-06-01', '2024-06-30'],
        ['inTheNext 2 completed quarters', '2024-07-01', '2024-12-31'],
        ['inTheCurrent week', '2024-05-13', '2024-05-19'],
        ['inTheCurrent month', '2024-05-01', '2024-05-31'],
        ['inTheCurrent quarter', '2024-04-01', '2024-06-30'],
        ['inTheCurrent year', '2024-01-01', '2024-12-31'],
        ['between 2024-01-01 and 2024-03-31', '2024-01-01', '2024-03-31'],
    ])('"%s" covers %s to %s', (input, start, end) => {
        expect(resolve(input, now)).toEqual({ start, end });
    });

    it('starts weeks on the given day', () => {
        const options = { startOfWeek: WeekDay.SUNDAY };
        expect(resolve('inTheCurrent week', now, options)).toEqual({
            start: '2024-05-12',
            end: '2024-05-18',
        });
        expect(resolve('inThePast 2 completed weeks', now, options)).toEqual({
            start: '2024-04-28',
            end: '2024-05-11',
        });
    });

    it('crosses year boundaries', () => {
        // 2024-01-01 is a Monday
        const newYear = '2024-01-01T08:00:00Z';
        expect(resolve('inThePast 1 completed months', newYear)).toEqual({
            start: '2023-12-01',
            end: '2023-12-31',
        });
        expect(resolve('inThePast 1 completed weeks', newYear)).toEqual({
            start: '2023-12-25',
            end: '2023-12-31',
        });
        expect(
            resolve('inTheNext 1 completed quarters', '2024-11-20T00:00:00Z'),
        ).toEqual({ start: '2025-01-01', end: '2025-03-31' });
    });

    it('clamps to the month end around a leap day', () => {
        const leapDay = '2024-02-29T12:00:00Z';
        expect(resolve('inThePast 1 years', leapDay)).toEqual({
            start: '2023-02-28',
            end: '2024-02-29',
        });
        expect(resolve('inTheCurrent month', leapDay)).toEqual({
            start: '2024-02-01',
            end: '2024-02-29',
        });
        expect(resolve('inThePast 1 months', '2024-03-31T12:00:00Z')).toEqual({
            start: '2024-02-29',
            end: '2024-03-31',
        });
    });

    it('takes today in the timezone, not UTC, near midnight', () => {
        // 23:30 UTC on 15 May is 08:30 on 16 May in Tokyo
        expect(
            resolve('inThePast 1 completed days', '2024-05-15T23:30:00Z', {
                timezone: 'Asia/Tokyo',
            }),
        ).toEqual({ start: '2024-05-15', end: '2024-05-15' });
        // 03:00 UTC on 1 June is still 31 May in Los Angeles
        expect(
            resolve('inTheCurrent month', '2024-06-01T03:00:00Z', {
                timezone: 'America/Los_Angeles',
            }),
        ).toEqual({ start: '2024-05-01', end: '2024-05-31' });
    });

    it('keeps whole days across a DST change', () => {
        // New York springs forward on 10 March 2024
        const springForward = { timezone: 'America/New_York' };
        expect(
            resolve('inThePast 7 days', '2024-03-10T12:00:00Z', springForward),
        ).toEqual({ start: '2024-03-03', end: '2024-03-10' });
        expect(
            resolve('inTheCurrent week', '2024-03-10T12:00:00Z', springForward),
        ).toEqual({ start: '2024-03-04', end: '2024-03-10' });
        // London falls back at 01:00 UTC on 27 October 2024
        expect(
            resolve('inTheNext 1 completed days', '2024-10-27T00:30:00Z', {
                timezone: 'Europe/London',
            }),
        ).toEqual({ start: '2024-10-28', end: '2024-10-28' });
    });
});

describe('validateDateRangeParameterValues', () => {
    const definitions = {
        period: { label: 'Period', type: 'date_range' as const },
        as_of: { label: 'As of', type: 'date' as const },
    };
    const past = (count: unknown, unitOfTime: unknown = 'days') => ({
        period: {
            operator: 'inThePast',
            values: [count],
            settings: { unitOfTime, completed: false },
        } as unknown as DateRangeParameterValue,
    });

    it('accepts every preset shape and leaves other parameters alone', () => {
        expect(() =>
            validateDateRangeParameterValues(
                {
                    ...past(14),
                    as_of: '2026-01-01',
                    other: ['a', 'b'],
                },
                definitions,
            ),
        ).not.toThrow();
        [
            'inTheCurrent quarter',
            'inTheNext 2 completed weeks',
            'between 2024-01-01 and 2024-03-31',
        ].forEach((input) =>
            expect(() =>
                validateDateRangeParameterValues(
                    { period: parseDateRangeDefault(input)! },
                    definitions,
                ),
            ).not.toThrow(),
        );
    });

    it.each<[string, ParametersValuesMap, string]>([
        ['a string', { period: '2026-01-01' }, 'expected a date range'],
        ['an array', { period: ['2026-01-01'] }, 'expected a date range'],
        ['an absurd count', past(99999, 'years'), 'from 1 to 100 years'],
        ['a fractional count', past(1.5), 'from 1 to 36600 days'],
        ['a zero count', past(0), 'from 1 to 36600 days'],
        ['an unknown unit', past(1, 'hours'), 'unit must be one of'],
        [
            'an unknown operator',
            {
                period: {
                    operator: 'equals',
                    values: [1],
                    settings: null,
                } as unknown as DateRangeParameterValue,
            },
            'operator must be',
        ],
        [
            'an invalid custom date',
            {
                period: {
                    operator: FilterOperator.IN_BETWEEN,
                    values: ['2026-02-30', '2026-03-01'],
                    settings: null,
                },
            },
            'two YYYY-MM-DD dates',
        ],
        [
            'a custom date before 1900',
            {
                period: {
                    operator: FilterOperator.IN_BETWEEN,
                    values: ['0000-01-01', '2026-03-01'],
                    settings: null,
                },
            },
            'dates from 1900 to 2999',
        ],
        [
            'a custom date after 2999',
            {
                period: {
                    operator: FilterOperator.IN_BETWEEN,
                    values: ['2026-03-01', '9999-12-31'],
                    settings: null,
                },
            },
            'dates from 1900 to 2999',
        ],
        [
            'a custom range without dates',
            {
                period: {
                    operator: FilterOperator.IN_BETWEEN,
                    values: [null, null],
                    settings: null,
                } as unknown as DateRangeParameterValue,
            },
            'two YYYY-MM-DD dates',
        ],
        [
            'the current day',
            {
                period: {
                    operator: FilterOperator.IN_THE_CURRENT,
                    values: [1],
                    settings: { unitOfTime: 'days' },
                } as unknown as DateRangeParameterValue,
            },
            'unit must be one of weeks, months, quarters, years',
        ],
        [
            'a reversed custom range',
            {
                period: {
                    operator: FilterOperator.IN_BETWEEN,
                    values: ['2026-03-01', '2026-02-01'],
                    settings: null,
                },
            },
            'start date is after the end date',
        ],
    ])('rejects %s', (_, values, message) => {
        expect(() =>
            validateDateRangeParameterValues(values, definitions),
        ).toThrow(message);
    });

    it('rejects a range value for any other parameter', () => {
        expect(() =>
            validateDateRangeParameterValues(
                { as_of: parseDateRangeDefault('inThePast 1 days')! },
                definitions,
            ),
        ).toThrow(
            'Invalid value for parameter "as_of": only date range parameters take a date range.',
        );
    });
});

describe('expandDateRangeParameters', () => {
    it('ignores a range value for a parameter of another type', () => {
        const result = expandDateRangeParameters({
            parameters: {
                as_of: parseDateRangeDefault('inThePast 7 days')!,
            },
            definitions: { as_of: { label: 'As of', type: 'date' } },
            references: ['as_of'],
            now: new Date('2026-12-04T10:00:00Z'),
            timezone: 'UTC',
            startOfWeek: null,
        });
        expect(result.parameters).toEqual({});
    });

    it('replaces each range with its resolved parts, ahead of other values', () => {
        const result = expandDateRangeParameters({
            parameters: {
                start: 'kept',
                period: parseDateRangeDefault('inThePast 7 days')!,
                undefined_range: parseDateRangeDefault('inThePast 7 days')!,
            },
            definitions: {
                start: { label: 'Start' },
                period: { label: 'Period', type: 'date_range' },
            },
            references: ['period.start', 'start'],
            now: new Date('2026-12-04T10:00:00Z'),
            timezone: 'UTC',
            startOfWeek: null,
        });
        expect(Object.entries(result.parameters)).toEqual([
            ['period.start', '2026-11-27'],
            ['period.end', '2026-12-04'],
            ['start', 'kept'],
        ]);
        expect(result.definitions).toEqual({
            start: { label: 'Start' },
            'period.start': { label: 'Period', type: 'date' },
            'period.end': { label: 'Period', type: 'date' },
        });
        expect(result.resolvedDateRanges).toEqual({
            period: { start: '2026-11-27', end: '2026-12-04' },
        });
    });
});

describe('expandDateRangeParameters stored dates', () => {
    it('resolves the rule again instead of reusing dates sent back with it', () => {
        const expand = (parameters: ParametersValuesMap) =>
            expandDateRangeParameters({
                parameters,
                definitions: {
                    period: { label: 'Period', type: 'date_range' },
                },
                references: ['period.start'],
                now: new Date('2026-12-04T10:00:00Z'),
                timezone: 'UTC',
                startOfWeek: null,
            }).parameters;
        const period = parseDateRangeDefault('inThePast 7 days')!;
        expect(
            expand({
                period,
                'period.start': '2000-01-01',
                'period.end': '2000-01-02',
            }),
        ).toEqual({ 'period.start': '2026-11-27', 'period.end': '2026-12-04' });
        expect(expand({ 'period.start': '2000-01-01' })).toEqual({});
    });
});

describe('expandDateRangeParameters references', () => {
    const malformed = {
        operator: FilterOperator.IN_THE_CURRENT,
        values: [1],
        settings: { unitOfTime: UnitOfTime.days },
    } as DateRangeParameterValue;
    const expand = (references: string[]) =>
        expandDateRangeParameters({
            parameters: { period: malformed, region: 'EU' },
            definitions: { period: { label: 'Period', type: 'date_range' } },
            references,
            now: new Date('2026-12-04T10:00:00Z'),
            timezone: 'UTC',
            startOfWeek: null,
        });

    it('ignores a malformed range the query does not read', () => {
        expect(expand(['region']).parameters).toEqual({ region: 'EU' });
    });

    it('refuses a malformed range the query reads', () => {
        expect(() => expand(['period.end'])).toThrow(
            'Invalid value for date range parameter "period"',
        );
    });
});

describe('getDateRangeDefinedValues', () => {
    const range = parseDateRangeDefault('inThePast 7 days')!;
    const values: ParametersValuesMap = {
        period: range,
        legacy_period: '2026-01-01',
        as_of: range,
        unknown: range,
    };
    const definitions = {
        period: { label: 'Period', type: 'date_range' as const },
        legacy_period: { label: 'Legacy', type: 'date_range' as const },
        as_of: { label: 'As of', type: 'date' as const },
    };

    it('keeps only values of date_range parameters', () => {
        expect(
            getDateRangeDefinedValues(values, definitions, {
                rangesOnly: false,
            }),
        ).toEqual({ period: range, legacy_period: '2026-01-01' });
    });

    it('keeps only range-shaped ones with rangesOnly', () => {
        expect(
            getDateRangeDefinedValues(values, definitions, {
                rangesOnly: true,
            }),
        ).toEqual({ period: range });
    });
});

describe('getReferencedParameterName', () => {
    const definitions = {
        period: { label: 'Period', type: 'date_range' as const },
        orders: { label: 'Orders' },
        'orders.period': { label: 'Period', type: 'date_range' as const },
    };
    it.each([
        ['period.start', 'period'],
        ['period.end', 'period'],
        ['orders.start', 'orders.start'],
        ['period', 'period'],
        ['model.param', 'model.param'],
        ['orders.period.start', 'orders.period'],
    ])('%s reads %s', (reference, name) => {
        expect(getReferencedParameterName(reference, definitions)).toBe(name);
    });
});

describe('splitUsedDateRangeParameterValues', () => {
    it('reports a range once as its rule and keeps both resolved ends apart', () => {
        const period = parseDateRangeDefault('inThePast 7 days')!;
        expect(
            splitUsedDateRangeParameterValues(
                {
                    'period.start': '2026-11-27',
                    'orders.start': 'x',
                    region: 'EU',
                },
                { period, 'orders.start': 'x', region: 'EU' },
                {
                    period: { start: '2026-11-27', end: '2026-12-04' },
                    unread: { start: '2026-01-01', end: '2026-01-02' },
                },
            ),
        ).toEqual({
            usedParameters: { period, 'orders.start': 'x', region: 'EU' },
            resolvedDateRanges: {
                period: { start: '2026-11-27', end: '2026-12-04' },
            },
        });
    });
});

describe('getFormatParameterValues', () => {
    it('adds each resolved range end beside the values', () => {
        const period = parseDateRangeDefault('inThePast 7 days')!;
        expect(
            getFormatParameterValues(
                { period, region: 'EU' },
                { period: { start: '2026-11-27', end: '2026-12-04' } },
            ),
        ).toEqual({
            period,
            region: 'EU',
            'period.start': '2026-11-27',
            'period.end': '2026-12-04',
        });
    });
});

describe('getDateRangePartKeys', () => {
    it('lists the keys SQL reads for each resolved range', () => {
        expect(
            getDateRangePartKeys({
                'orders.period': { start: '2026-11-27', end: '2026-12-04' },
            }),
        ).toEqual(['orders.period.start', 'orders.period.end']);
    });
});
