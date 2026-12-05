import {
    DEFAULT_UI_STRINGS,
    FilterOperator,
    formatDate,
    parseDate,
    TimeFrames,
    UnitOfTime,
    type DateRangeParameterValue,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import {
    formatParameterValueText,
    getParameterDisplayValue,
} from './parameterDisplayValue';

const shownDate = (iso: string) =>
    formatDate(parseDate(iso, TimeFrames.DAY), TimeFrames.DAY, false);

describe('getParameterDisplayValue', () => {
    it('shows a string, a number and a joined list as they are', () => {
        expect(
            getParameterDisplayValue({ label: 'P', type: 'string' }, 'EMEA'),
        ).toBe('EMEA');
        expect(
            getParameterDisplayValue({ label: 'P', type: 'number' }, 5),
        ).toBe('5');
        expect(getParameterDisplayValue({ label: 'P' }, ['a', 'b'])).toBe(
            'a, b',
        );
    });

    it('formats a date value as a day', () => {
        expect(
            getParameterDisplayValue(
                { label: 'P', type: 'date' },
                '2026-10-01',
            ),
        ).toBe(shownDate('2026-10-01'));
    });

    it('shows the default when unset, a date one formatted and a list joined', () => {
        expect(
            getParameterDisplayValue({ label: 'P', default: 'Global' }, null),
        ).toBe('Global');
        expect(
            getParameterDisplayValue({ label: 'P', default: ['a', 'b'] }, ''),
        ).toBe('a, b');
        expect(
            getParameterDisplayValue(
                { label: 'P', type: 'date', default: '2026-01-02' },
                null,
            ),
        ).toBe(shownDate('2026-01-02'));
    });

    it('shows option labels for the value and the default, single and multi', () => {
        const options = [
            { label: 'Last 12 months', value: 'last_12m' },
            { label: 'Last 30 days', value: 'last_30d' },
        ];
        expect(
            getParameterDisplayValue({ label: 'P', options }, 'last_12m'),
        ).toBe('Last 12 months');
        expect(
            getParameterDisplayValue({ label: 'P', options }, [
                'last_12m',
                'last_30d',
            ]),
        ).toBe('Last 12 months, Last 30 days');
        expect(
            getParameterDisplayValue(
                { label: 'P', options, default: 'last_30d' },
                null,
            ),
        ).toBe('Last 30 days');
        expect(
            getParameterDisplayValue(
                { label: 'P', options, default: ['last_30d', 'last_12m'] },
                null,
            ),
        ).toBe('Last 30 days, Last 12 months');
    });

    it('matches a numeric option and falls back to the raw value without a match', () => {
        expect(
            getParameterDisplayValue(
                {
                    label: 'P',
                    type: 'number',
                    options: [{ label: 'Ten', value: 10 }],
                },
                10,
            ),
        ).toBe('Ten');
        expect(
            getParameterDisplayValue(
                { label: 'P', options: [{ label: 'A', value: 'a' }] },
                ['a', 'custom'],
            ),
        ).toBe('A, custom');
    });

    it('resolves a relative date default in the given timezone', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-09-17T21:00:00Z'));
        try {
            const parameter = {
                label: 'P',
                type: 'date' as const,
                default: '7 days ago',
            };
            expect(
                getParameterDisplayValue(parameter, null, 'Pacific/Auckland'),
            ).toBe(shownDate('2026-09-11'));
            expect(getParameterDisplayValue(parameter, null, 'UTC')).toBe(
                shownDate('2026-09-10'),
            );
        } finally {
            vi.useRealTimers();
        }
    });

    it('reads "any value" with neither a value nor a default', () => {
        expect(getParameterDisplayValue({ label: 'P' }, null)).toBe(
            'any value',
        );
    });

    describe('date range', () => {
        const range = { label: 'P', type: 'date_range' as const };
        const past14: DateRangeParameterValue = {
            operator: FilterOperator.IN_THE_PAST,
            values: [14],
            settings: { unitOfTime: UnitOfTime.days, completed: false },
        };

        it('shows the rule label, then the dates in the project timezone', () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-09-17T21:00:00Z'));
            try {
                expect(
                    getParameterDisplayValue(range, past14, 'Pacific/Auckland'),
                ).toBe(
                    `in the last 14 days (${shownDate('2026-09-04')} and ${shownDate('2026-09-18')})`,
                );
                expect(getParameterDisplayValue(range, past14, 'UTC')).toBe(
                    `in the last 14 days (${shownDate('2026-09-03')} and ${shownDate('2026-09-17')})`,
                );
            } finally {
                vi.useRealTimers();
            }
        });

        it('shows a malformed saved range as unset instead of crashing', () => {
            expect(
                getParameterDisplayValue(
                    { ...range, default: 'inThePast 30 days' },
                    {
                        operator: FilterOperator.IN_THE_PAST,
                        values: [7],
                        settings: null,
                    } as unknown as DateRangeParameterValue,
                    'UTC',
                ),
            ).toMatch(/^in the last 30 days/);
        });

        it('shows the label alone when the project timezone is unknown', () => {
            expect(
                getParameterDisplayValue(
                    range,
                    {
                        operator: FilterOperator.IN_THE_CURRENT,
                        values: [1],
                        settings: { unitOfTime: UnitOfTime.quarters },
                    },
                    undefined,
                ),
            ).toBe('in the current quarter');
        });

        it('shows a custom range as its two dates, and a default range when unset', () => {
            expect(
                getParameterDisplayValue(range, {
                    operator: FilterOperator.IN_BETWEEN,
                    values: ['2026-01-01', '2026-03-31'],
                    settings: null,
                }),
            ).toBe(`${shownDate('2026-01-01')} and ${shownDate('2026-03-31')}`);
            expect(
                getParameterDisplayValue(
                    { ...range, default: 'inTheNext 2 completed weeks' },
                    null,
                ),
            ).toBe('in the next 2 completed weeks');
        });

        it('uses the embed strings for the label', () => {
            expect(
                getParameterDisplayValue(range, past14, undefined, {
                    startOfWeek: undefined,
                    getUiString: (key) =>
                        key === 'filters.operators.inThePast'
                            ? 'dans les'
                            : DEFAULT_UI_STRINGS[key],
                }),
            ).toBe('dans les 14 days');
        });
    });
});

describe('formatParameterValueText', () => {
    it('labels a range with no dates instead of throwing', () => {
        const shapeless = {
            operator: FilterOperator.IN_BETWEEN,
        } as unknown as DateRangeParameterValue;
        expect(formatParameterValueText(shapeless)).toBe(
            DEFAULT_UI_STRINGS['filters.invalidFilter'],
        );
        expect(
            formatParameterValueText(shapeless, {
                timezone: 'UTC',
                startOfWeek: undefined,
                getUiString: undefined,
            }),
        ).toBe(DEFAULT_UI_STRINGS['filters.invalidFilter']);
    });
});
