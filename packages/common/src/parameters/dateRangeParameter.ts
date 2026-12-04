import moment from 'moment-timezone';
import { ParameterError } from '../types/errors';
import { FilterOperator, UnitOfTime } from '../types/filter';
import { type ParsedFilter } from '../types/filterGrammar';
import { filterGrammarParser } from '../types/filterGrammar.parser';
import { type LightdashProjectParameter } from '../types/lightdashProjectConfig';
import {
    isDateRangeParameterValue,
    type DateRangeParameterValue,
    type DateRangeUnit,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ResolvedDateRanges,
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

// The picker offers no current day
const CURRENT_PERIOD_UNITS = DATE_RANGE_UNITS.filter(
    (unit) => unit !== UnitOfTime.days,
);

const isDateRangeUnit = (unit: unknown): unit is DateRangeUnit =>
    typeof unit === 'string' && DATE_RANGE_UNITS.includes(unit);

// Years a custom range accepts, so no warehouse sees a date it can't cast
const MIN_CUSTOM_YEAR = 1900;
const MAX_CUSTOM_YEAR = 2999;

const toIsoDate = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const date = value.slice(0, 10);
    const parsed = moment.utc(date, 'YYYY-MM-DD', true);
    return parsed.isValid() &&
        parsed.year() >= MIN_CUSTOM_YEAR &&
        parsed.year() <= MAX_CUSTOM_YEAR
        ? date
        : null;
};

// Keeps resolved dates within a century of today
const MAX_DATE_RANGE_COUNT: Record<DateRangeUnit, number> = {
    [UnitOfTime.days]: 36600,
    [UnitOfTime.weeks]: 5220,
    [UnitOfTime.months]: 1200,
    [UnitOfTime.quarters]: 400,
    [UnitOfTime.years]: 100,
};

/** Why `value` isn't a valid range value, or null when it is. */
const getDateRangeValueError = (value: unknown): string | null => {
    if (!isDateRangeParameterValue(value)) {
        return 'expected a date range';
    }
    const { operator, values, settings } = value as Record<string, unknown>;
    switch (operator) {
        case FilterOperator.IN_THE_PAST:
        case FilterOperator.IN_THE_NEXT:
        case FilterOperator.IN_THE_CURRENT: {
            const unit = (settings as Record<string, unknown> | null)
                ?.unitOfTime;
            if (operator === FilterOperator.IN_THE_CURRENT) {
                if (!isDateRangeUnit(unit) || unit === UnitOfTime.days) {
                    return `unit must be one of ${CURRENT_PERIOD_UNITS.join(', ')}`;
                }
                return Array.isArray(values) &&
                    values.length === 1 &&
                    values[0] === 1
                    ? null
                    : 'the current period takes the value [1]';
            }
            if (!isDateRangeUnit(unit)) {
                return `unit must be one of ${DATE_RANGE_UNITS.join(', ')}`;
            }
            const count: unknown = Array.isArray(values) ? values[0] : null;
            if (
                !Array.isArray(values) ||
                values.length !== 1 ||
                typeof count !== 'number' ||
                !Number.isInteger(count) ||
                count < 1 ||
                count > MAX_DATE_RANGE_COUNT[unit]
            ) {
                return `the count must be a whole number from 1 to ${MAX_DATE_RANGE_COUNT[unit]} ${unit}`;
            }
            return typeof (settings as Record<string, unknown>).completed ===
                'boolean'
                ? null
                : 'settings.completed must be true or false';
        }
        case FilterOperator.IN_BETWEEN: {
            const start: unknown = Array.isArray(values) ? values[0] : null;
            const end: unknown = Array.isArray(values) ? values[1] : null;
            if (
                !Array.isArray(values) ||
                values.length !== 2 ||
                typeof start !== 'string' ||
                typeof end !== 'string' ||
                toIsoDate(start) !== start ||
                toIsoDate(end) !== end
            ) {
                return `a custom range takes two YYYY-MM-DD dates from ${MIN_CUSTOM_YEAR} to ${MAX_CUSTOM_YEAR}`;
            }
            return (start as string) <= (end as string)
                ? null
                : 'the start date is after the end date';
        }
        default:
            return 'operator must be inThePast, inTheNext, inTheCurrent or inBetween';
    }
};

const parseDateRangeGrammar = (
    input: string,
): DateRangeParameterValue | null => {
    let parsed: ParsedFilter;
    try {
        // The filter grammar only takes plural units after a count
        parsed = filterGrammarParser.parse(
            input.replace(/(\s)(day|week|month|quarter|year)(\s*)$/, '$1$2s$3'),
        ) as ParsedFilter;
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
 * A `date_range` default written in the filter grammar (`inThePast 14 days`,
 * `inTheNext 2 completed weeks`, `inTheCurrent quarter`,
 * `between 2024-01-01 and 2024-03-31`) as a range value; null when it names
 * no supported period or a value queries would refuse.
 */
export const parseDateRangeDefault = (
    input: string,
): DateRangeParameterValue | null => {
    const value = parseDateRangeGrammar(input);
    return value && getDateRangeValueError(value) === null ? value : null;
};

/** Whether the definition has a default queries can use; an unreadable range default counts as none. */
export const hasUsableParameterDefault = (
    definition: LightdashProjectParameter | undefined,
): boolean =>
    definition?.default !== undefined &&
    (definition.type !== 'date_range' ||
        (typeof definition.default === 'string' &&
            parseDateRangeDefault(definition.default) !== null));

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
    }: { now: Date; timezone: string; startOfWeek: WeekDay | null | undefined },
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

/** Whether `value` is a valid range value: known operator and unit, strict YYYY-MM-DD dates. */
export const isValidDateRangeParameterValue = (
    value: unknown,
): value is DateRangeParameterValue => getDateRangeValueError(value) === null;

/**
 * Throws when a value doesn't fit its parameter: a `date_range` parameter
 * takes a valid range value, and no other parameter takes a range value.
 */
export const validateDateRangeParameterValues = (
    values: ParametersValuesMap,
    definitions: ParameterDefinitions,
): void => {
    Object.entries(values).forEach(([name, value]) => {
        const definition = definitions[name];
        if (definition?.type === 'date_range') {
            const error = getDateRangeValueError(value);
            if (error) {
                throw new ParameterError(
                    `Invalid value for date range parameter "${name}": ${error}.`,
                );
            }
        } else if (isDateRangeParameterValue(value)) {
            throw new ParameterError(
                `Invalid value for parameter "${name}": only date range parameters take a date range.`,
            );
        }
    });
};

/**
 * The values defined as `date_range` parameters, to validate on their own:
 * a value with no definition reaches nothing, and one whose definition is
 * another type falls back like an out-of-options value. With `rangesOnly`,
 * only range-shaped values are kept, for values mixed with saved ones that
 * may predate a type change.
 */
export const getDateRangeDefinedValues = (
    values: ParametersValuesMap,
    definitions: ParameterDefinitions,
    { rangesOnly }: { rangesOnly: boolean },
): ParametersValuesMap =>
    Object.fromEntries(
        Object.entries(values).filter(
            ([name, value]) =>
                definitions[name]?.type === 'date_range' &&
                (!rangesOnly || isDateRangeParameterValue(value)),
        ),
    );

/** Whether `value` is one a parameter with this definition can take. */
export const isValidParameterValueForDefinition = (
    definition: LightdashProjectParameter | undefined,
    value: unknown,
): boolean =>
    definition?.type === 'date_range'
        ? getDateRangeValueError(value) === null
        : !isDateRangeParameterValue(value);

const dateRangePartNames = (name: string) => [`${name}.start`, `${name}.end`];

/** Definitions as SQL references them: each `date_range` parameter as its `.start` and `.end` dates. */
export const expandDateRangeParameterDefinitions = (
    definitions: ParameterDefinitions,
): ParameterDefinitions =>
    Object.entries(definitions).reduce<ParameterDefinitions>(
        (acc, [name, definition]) => {
            if (definition.type !== 'date_range') {
                return { ...acc, [name]: definition };
            }
            const [start, end] = dateRangePartNames(name);
            const part = { label: definition.label, type: 'date' as const };
            return { ...acc, [start]: part, [end]: part };
        },
        {},
    );

/** The parameter a reference reads: `period` for `period.start` when `period` is a `date_range` parameter. */
export const getReferencedParameterName = (
    reference: string,
    definitions: ParameterDefinitions | undefined,
): string => {
    const match = /^(.+)\.(start|end)$/.exec(reference);
    return match && definitions?.[match[1]]?.type === 'date_range'
        ? match[1]
        : reference;
};

/** Throws on a value that doesn't fit a `date_range` parameter one of `references` reads. */
export const validateReferencedDateRangeParameterValues = (
    values: ParametersValuesMap,
    definitions: ParameterDefinitions,
    references: Iterable<string>,
): void => {
    const referenced = new Set(
        [...references].map((reference) =>
            getReferencedParameterName(reference, definitions),
        ),
    );
    validateDateRangeParameterValues(
        Object.fromEntries(
            Object.entries(
                getDateRangeDefinedValues(values, definitions, {
                    rangesOnly: false,
                }),
            ).filter(([name]) => referenced.has(name)),
        ),
        definitions,
    );
};

/** Range-shaped values a range parameter can't take; only a query that reads one refuses it. */
export const getMalformedDateRangeValues = (
    values: ParametersValuesMap,
    definitions: ParameterDefinitions,
): ParametersValuesMap =>
    Object.fromEntries(
        Object.entries(
            getDateRangeDefinedValues(values, definitions, {
                rangesOnly: true,
            }),
        ).filter(([, value]) => !isValidDateRangeParameterValue(value)),
    );

/**
 * Values and definitions as SQL reads them: each range value replaced by its
 * `.start` and `.end` dates, resolved now in `timezone`. Throws on a value
 * that doesn't fit a parameter the query references; one it doesn't reference is
 * ignored. The parts come first so a parameter named like a part's short name
 * (`start`) keeps its value in Liquid. `resolvedDateRanges` holds every range
 * resolved, by name.
 */
export const expandDateRangeParameters = ({
    parameters,
    definitions,
    references,
    now,
    timezone,
    startOfWeek,
}: {
    parameters: ParametersValuesMap;
    definitions: ParameterDefinitions;
    /** What the query's SQL reads, e.g. `period.start` */
    references: string[];
    now: Date;
    timezone: string;
    startOfWeek: WeekDay | null | undefined;
}): {
    parameters: ParametersValuesMap;
    definitions: ParameterDefinitions;
    resolvedDateRanges: ResolvedDateRanges;
} => {
    validateReferencedDateRangeParameterValues(
        parameters,
        definitions,
        references,
    );
    const parts: ParametersValuesMap = {};
    const others: ParametersValuesMap = {};
    const resolvedDateRanges: ResolvedDateRanges = {};
    Object.entries(parameters).forEach(([name, value]) => {
        const partOf = /^(.+)\.(?:start|end)$/.exec(name)?.[1];
        // Dates sent back from an earlier run never stand in for the rule
        if (partOf !== undefined && definitions[partOf]?.type === 'date_range')
            return;
        if (!isDateRangeParameterValue(value)) {
            others[name] = value;
            return;
        }
        if (
            definitions[name]?.type !== 'date_range' ||
            !isValidDateRangeParameterValue(value)
        )
            return;
        const range = resolveDateRange(value, { now, timezone, startOfWeek });
        const [startName, endName] = dateRangePartNames(name);
        parts[startName] = range.start;
        parts[endName] = range.end;
        resolvedDateRanges[name] = range;
    });
    return {
        parameters: { ...parts, ...others },
        definitions: expandDateRangeParameterDefinitions(definitions),
        resolvedDateRanges,
    };
};

/** The `.start`/`.end` keys SQL reads for each resolved range. */
export const getDateRangePartKeys = (
    resolvedDateRanges: ResolvedDateRanges,
): string[] => Object.keys(resolvedDateRanges).flatMap(dateRangePartNames);

/**
 * Splits values a query used into what clients see, each range once as the
 * rule `parameters` gave it, and the resolved dates of the ranges it read,
 * always both ends.
 */
export const splitUsedDateRangeParameterValues = (
    usedParameters: ParametersValuesMap,
    parameters: ParametersValuesMap,
    resolvedDateRanges: ResolvedDateRanges,
): {
    usedParameters: ParametersValuesMap;
    resolvedDateRanges: ResolvedDateRanges;
} =>
    Object.entries(usedParameters).reduce<{
        usedParameters: ParametersValuesMap;
        resolvedDateRanges: ResolvedDateRanges;
    }>(
        (acc, [key, value]) => {
            const name = /^(.+)\.(?:start|end)$/.exec(key)?.[1];
            const range = name === undefined ? undefined : parameters[name];
            if (name === undefined || !isDateRangeParameterValue(range)) {
                acc.usedParameters[key] = value;
                return acc;
            }
            acc.usedParameters[name] = range;
            if (resolvedDateRanges[name])
                acc.resolvedDateRanges[name] = resolvedDateRanges[name];
            return acc;
        },
        { usedParameters: {}, resolvedDateRanges: {} },
    );

/** Parameter values as format expressions read them: the query's values plus each resolved range's `.start` and `.end`. */
export const getFormatParameterValues = (
    parameters: ParametersValuesMap | undefined,
    resolvedDateRanges: ResolvedDateRanges | undefined,
): ParametersValuesMap => ({
    ...parameters,
    ...Object.fromEntries(
        Object.entries(resolvedDateRanges ?? {}).flatMap(
            ([name, { start, end }]) => [
                [`${name}.start`, start],
                [`${name}.end`, end],
            ],
        ),
    ),
});
