import moment from 'moment-timezone';
import { FilterOperator, UnitOfTime } from '../types/filter';
import { type ParsedFilter } from '../types/filterGrammar';
import { filterGrammarParser } from '../types/filterGrammar.parser';
import {
    type DateRangeParameterValue,
    type DateRangeUnit,
} from '../types/parameters';
import assertUnreachable from '../utils/assertUnreachable';
import { getMomentDateWithCustomStartOfWeek } from '../utils/time';
import { type WeekDay } from '../utils/timeFrames';

const DATE_RANGE_UNITS: string[] = [
    UnitOfTime.days,
    UnitOfTime.weeks,
    UnitOfTime.months,
    UnitOfTime.quarters,
    UnitOfTime.years,
];

const isDateRangeUnit = (unit: unknown): unit is DateRangeUnit =>
    typeof unit === 'string' && DATE_RANGE_UNITS.includes(unit);

const toIsoDate = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const date = value.slice(0, 10);
    return moment.utc(date, 'YYYY-MM-DD', true).isValid() ? date : null;
};

/**
 * A `date_range` default written in the filter grammar (`inThePast 14 days`,
 * `inTheNext 2 completed weeks`, `inTheCurrent quarter`,
 * `between 2024-01-01 and 2024-03-31`) as a range value; null when it names
 * no supported period.
 */
export const parseDateRangeDefault = (
    input: string,
): DateRangeParameterValue | null => {
    let parsed: ParsedFilter;
    try {
        parsed = filterGrammarParser.parse(input) as ParsedFilter;
    } catch {
        return null;
    }
    const unit = parsed.date_interval;
    switch (parsed.type) {
        case FilterOperator.IN_THE_PAST:
        case FilterOperator.IN_THE_NEXT: {
            const count: unknown = parsed.values[0];
            if (
                !isDateRangeUnit(unit) ||
                typeof count !== 'number' ||
                !Number.isInteger(count) ||
                count < 1
            )
                return null;
            return {
                operator: parsed.type,
                values: [count],
                settings: { unitOfTime: unit, completed: !!parsed.completed },
            };
        }
        case FilterOperator.IN_THE_CURRENT:
            if (!isDateRangeUnit(unit) || parsed.to_date) return null;
            return {
                operator: FilterOperator.IN_THE_CURRENT,
                values: [1],
                settings: { unitOfTime: unit },
            };
        case FilterOperator.IN_BETWEEN: {
            const start = toIsoDate(parsed.values[0]);
            const end = toIsoDate(parsed.values[1]);
            if (!start || !end || start > end) return null;
            return {
                operator: FilterOperator.IN_BETWEEN,
                values: [start, end],
                settings: null,
            };
        }
        default:
            return null;
    }
};

/**
 * The first and last day a range value covers, both included, as
 * `YYYY-MM-DD`. Relative ranges count from today in `timezone`, with the same
 * period arithmetic as the date filter: weeks start on `startOfWeek`, and
 * month steps clamp to the month end.
 */
export const resolveDateRange = (
    value: DateRangeParameterValue,
    {
        now,
        timezone,
        startOfWeek,
    }: { now: Date; timezone: string; startOfWeek: WeekDay },
): { start: string; end: string } => {
    // Date arithmetic runs in UTC on today's calendar date, so DST can't shift a day
    const todayDate = moment.tz(now, timezone).format('YYYY-MM-DD');
    const today = () =>
        getMomentDateWithCustomStartOfWeek(startOfWeek, moment.utc(todayDate));
    const format = (date: moment.Moment) => date.format('YYYY-MM-DD');

    switch (value.operator) {
        case FilterOperator.IN_THE_PAST: {
            const [count] = value.values;
            const { unitOfTime, completed } = value.settings;
            if (!completed) {
                return {
                    start: format(today().subtract(count, unitOfTime)),
                    end: todayDate,
                };
            }
            const periodStart = today().startOf(unitOfTime);
            return {
                start: format(periodStart.clone().subtract(count, unitOfTime)),
                end: format(periodStart.clone().subtract(1, 'day')),
            };
        }
        case FilterOperator.IN_THE_NEXT: {
            const [count] = value.values;
            const { unitOfTime, completed } = value.settings;
            if (!completed) {
                return {
                    start: todayDate,
                    end: format(today().add(count, unitOfTime)),
                };
            }
            const nextPeriodStart = today()
                .add(1, unitOfTime)
                .startOf(unitOfTime);
            return {
                start: format(nextPeriodStart),
                end: format(
                    nextPeriodStart
                        .clone()
                        .add(count, unitOfTime)
                        .subtract(1, 'day'),
                ),
            };
        }
        case FilterOperator.IN_THE_CURRENT: {
            const { unitOfTime } = value.settings;
            return {
                start: format(today().startOf(unitOfTime)),
                end: format(today().endOf(unitOfTime)),
            };
        }
        case FilterOperator.IN_BETWEEN:
            return { start: value.values[0], end: value.values[1] };
        default:
            return assertUnreachable(value, 'Unknown date range operator');
    }
};
