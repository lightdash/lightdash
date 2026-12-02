import {
    getUnreadableDateDefaults,
    hasParameterDefault,
    isRelativeParameterDefault,
    resolveParameterDefault,
    withResolvedDataDefaults,
} from './parameterDefaults';

describe('resolveParameterDefault', () => {
    const now = new Date(2026, 8, 17); // 17 Sep 2026, local time

    it('resolves the today sentinel on a date parameter to the current date', () => {
        expect(
            resolveParameterDefault(
                { label: 'Period to', type: 'date', default: 'today' },
                now,
            ),
        ).toBe('2026-09-17');
    });

    it('takes the date in the given timezone', () => {
        const instant = new Date('2026-09-17T23:30:00Z'); // 18 Sep 12:30 in Auckland
        const definition = {
            label: 'Period to',
            type: 'date' as const,
            default: 'today',
        };
        expect(
            resolveParameterDefault(definition, instant, 'Pacific/Auckland'),
        ).toBe('2026-09-18');
        expect(resolveParameterDefault(definition, instant, 'UTC')).toBe(
            '2026-09-17',
        );
        expect(
            resolveParameterDefault(definition, instant, 'America/Los_Angeles'),
        ).toBe('2026-09-17');
    });

    it('keeps a static ISO date default', () => {
        expect(
            resolveParameterDefault(
                { label: 'Period to', type: 'date', default: '2026-07-31' },
                now,
            ),
        ).toBe('2026-07-31');
    });

    it('keeps "today" as a literal on a string parameter', () => {
        expect(
            resolveParameterDefault(
                { label: 'Anchor', type: 'string', default: 'today' },
                now,
            ),
        ).toBe('today');
        expect(
            resolveParameterDefault({ label: 'Anchor', default: 'today' }, now),
        ).toBe('today');
    });

    it('returns undefined when there is no default', () => {
        expect(
            resolveParameterDefault({ label: 'Period to', type: 'date' }, now),
        ).toBeUndefined();
    });

    describe('relative defaults', () => {
        const at = (value: string, instant: Date, tz?: string) =>
            resolveParameterDefault(
                { label: 'From', type: 'date', default: value },
                instant,
                tz,
            );
        const noon = new Date('2026-03-31T12:00:00Z');

        it.each([
            ['1 day ago', '2026-03-30'],
            ['3 days ago', '2026-03-28'],
            ['1 week ago', '2026-03-24'],
            ['2 weeks ago', '2026-03-17'],
            ['1 year ago', '2025-03-31'],
            ['2 years ago', '2024-03-31'],
        ])('resolves %s', (value, expected) => {
            expect(at(value, noon, 'UTC')).toBe(expected);
        });

        it('clamps month and year subtraction to the month end', () => {
            expect(at('1 month ago', noon, 'UTC')).toBe('2026-02-28');
            expect(at('13 months ago', noon, 'UTC')).toBe('2025-02-28');
            expect(
                at('1 month ago', new Date('2028-03-31T12:00:00Z'), 'UTC'),
            ).toBe('2028-02-29');
            expect(
                at('1 year ago', new Date('2028-02-29T12:00:00Z'), 'UTC'),
            ).toBe('2027-02-28');
        });

        it('counts from the date in the given timezone', () => {
            const instant = new Date('2026-09-17T23:30:00Z'); // 18 Sep in Auckland
            expect(at('1 day ago', instant, 'Pacific/Auckland')).toBe(
                '2026-09-17',
            );
            expect(at('1 day ago', instant, 'UTC')).toBe('2026-09-16');
        });

        it.each([
            '0 days ago',
            '-1 days ago',
            'a day ago',
            '1 day',
            'ago',
            '2 Years Ago',
            ' 1 day ago',
            '9999 years ago',
            '999999999999 days ago',
        ])('leaves %s unresolved', (value) => {
            expect(at(value, noon, 'UTC')).toBe(value);
            expect(
                isRelativeParameterDefault({
                    label: 'From',
                    type: 'date',
                    default: value,
                }),
            ).toBe(false);
        });

        it('keeps the text on a non-date parameter', () => {
            expect(
                resolveParameterDefault(
                    { label: 'A', type: 'string', default: '1 day ago' },
                    noon,
                ),
            ).toBe('1 day ago');
        });
    });
});

describe('getUnreadableDateDefaults', () => {
    it('accepts a multi-select date default listing YYYY-MM-DD dates', () => {
        expect(
            getUnreadableDateDefaults({
                d: {
                    label: 'D',
                    type: 'date',
                    multiple: true,
                    options: ['2026-01-01', '2026-02-01'],
                    default: ['2026-01-01', '2026-02-01'],
                },
            }),
        ).toEqual([]);
    });

    it.each(['2026-01-01', 'today', '7 days ago'])(
        'accepts a single %s default on a multi-select date parameter',
        (value) => {
            expect(
                getUnreadableDateDefaults({
                    d: {
                        label: 'D',
                        type: 'date',
                        multiple: true,
                        default: value,
                    },
                }),
            ).toEqual([]);
        },
    );

    it('flags a list default on a single-date parameter', () => {
        expect(
            getUnreadableDateDefaults({
                d: { label: 'D', type: 'date', default: ['2026-01-01'] },
            }),
        ).toEqual(['d']);
    });

    it('flags a multi-select date default with an unreadable item', () => {
        expect(
            getUnreadableDateDefaults({
                d: {
                    label: 'D',
                    type: 'date',
                    multiple: true,
                    default: ['2026-01-01', 'last week'],
                },
            }),
        ).toEqual(['d']);
    });
});

describe('withResolvedDataDefaults', () => {
    const fromData = {
        label: 'As of',
        type: 'date' as const,
        default_from_dimension: {
            model: 'orders',
            dimension: 'order_date',
            aggregate: 'max' as const,
        },
    };

    it('takes the resolved value, over a static default too', () => {
        expect(
            withResolvedDataDefaults(
                {
                    as_of: fromData,
                    both: { ...fromData, default: 'today' },
                    region: { label: 'Region', default: 'EU' },
                },
                { as_of: '2026-09-01', both: '2026-08-01' },
            ),
        ).toEqual({
            as_of: { ...fromData, default: '2026-09-01' },
            both: { ...fromData, default: '2026-08-01' },
            region: { label: 'Region', default: 'EU' },
        });
    });

    it('leaves no default, not the static one, when the lookup had none', () => {
        expect(
            withResolvedDataDefaults(
                { both: { ...fromData, default: 'today' } },
                { both: null },
            ),
        ).toEqual({ both: { ...fromData, dataDefaultUnavailable: true } });
    });

    it('counts a looked-up empty data default as no default, even on a copy', () => {
        const { as_of: resolved } = withResolvedDataDefaults(
            { as_of: fromData },
            { as_of: null },
        );
        expect(hasParameterDefault({ ...resolved, label: 'Copy' })).toBe(false);
        expect(hasParameterDefault(fromData)).toBe(true);
    });
});
