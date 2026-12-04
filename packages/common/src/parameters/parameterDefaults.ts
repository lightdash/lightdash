import dayjs from 'dayjs';
import { type LightdashProjectParameter } from '../types/lightdashProjectConfig';
import { type ParameterValue } from '../types/parameters';
import { TimeFrames } from '../types/timeFrames';
import { formatDate } from '../utils/formatting';
import { parseDateRangeDefault } from './dateRangeParameter';

/**
 * Sentinel `default` for a `date` parameter that resolves to the current date every time
 * it is read, instead of a static `YYYY-MM-DD` literal that drifts after deploy.
 */
export const TODAY_PARAMETER_DEFAULT = 'today';

export const isTodayParameterDefault = (
    definition: LightdashProjectParameter,
): boolean =>
    definition.type === 'date' &&
    definition.default === TODAY_PARAMETER_DEFAULT;

const RELATIVE_DEFAULT_REGEX = /^(\d+) (day|week|month|year)s? ago$/;

type RelativeUnit = 'day' | 'week' | 'month' | 'year';

const parseRelativeDefault = (
    definition: LightdashProjectParameter,
): {
    amount: number;
    unit: RelativeUnit;
} | null => {
    if (definition.type !== 'date' || typeof definition.default !== 'string')
        return null;
    const match = RELATIVE_DEFAULT_REGEX.exec(definition.default);
    if (!match || Number(match[1]) < 1) return null;
    return { amount: Number(match[1]), unit: match[2] as RelativeUnit };
};

// null when the subtraction lands before year 1 or overflows
const subtractRelative = (
    today: string,
    { amount, unit }: NonNullable<ReturnType<typeof parseRelativeDefault>>,
): string | null => {
    const date = dayjs(today).subtract(amount, unit);
    return date.isValid() && date.year() >= 1
        ? date.format('YYYY-MM-DD')
        : null;
};

/** A `date` default that depends on the current date (`today` or `N units ago`). */
export const isRelativeParameterDefault = (
    definition: LightdashProjectParameter,
): boolean => {
    if (isTodayParameterDefault(definition)) return true;
    const relative = parseRelativeDefault(definition);
    return (
        relative !== null &&
        subtractRelative(dayjs().format('YYYY-MM-DD'), relative) !== null
    );
};

/**
 * The definition's default value with `today` and `N days|weeks|months|years ago` resolved
 * to a date (`YYYY-MM-DD`). The date is taken in `timezone` when given (an IANA zone such
 * as the project's query timezone), otherwise in the caller's local time. Month and year
 * subtraction clamps to the month end. Any other default, including a relative one that
 * overflows, is returned as-is.
 */
export const resolveParameterDefault = (
    definition: LightdashProjectParameter,
    now: Date = new Date(),
    timezone?: string,
): ParameterValue | undefined => {
    if (isTodayParameterDefault(definition))
        return formatDate(now, TimeFrames.DAY, false, timezone);
    const relative = parseRelativeDefault(definition);
    if (!relative) return definition.default;
    return (
        subtractRelative(
            formatDate(now, TimeFrames.DAY, false, timezone),
            relative,
        ) ?? definition.default
    );
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Names of `date` parameters whose default is neither `YYYY-MM-DD`, `today`, nor relative. */
export const getUnreadableDateDefaults = (
    parameters: Record<string, LightdashProjectParameter | null> | undefined,
): string[] =>
    Object.entries(parameters ?? {})
        .filter(
            ([, definition]) =>
                typeof definition === 'object' &&
                definition !== null &&
                definition.type === 'date' &&
                definition.default !== undefined &&
                !isRelativeParameterDefault(definition) &&
                !(
                    definition.multiple
                        ? [definition.default].flat()
                        : [definition.default]
                ).every(
                    (value) =>
                        typeof value === 'string' && ISO_DATE.test(value),
                ),
        )
        .map(([name]) => name);

export const unreadableDateDefaultsMessage = (names: string[]): string =>
    `Date parameter${names.length > 1 ? 's' : ''} ${names.join(
        ', ',
    )} must default to YYYY-MM-DD, "today" or "N days|weeks|months|years ago".`;

/** Names of `date_range` parameters whose default isn't a supported date filter. */
export const getUnreadableDateRangeDefaults = (
    parameters: Record<string, LightdashProjectParameter | null> | undefined,
): string[] =>
    Object.entries(parameters ?? {})
        .filter(
            ([, definition]) =>
                typeof definition === 'object' &&
                definition !== null &&
                definition.type === 'date_range' &&
                definition.default !== undefined &&
                (typeof definition.default !== 'string' ||
                    parseDateRangeDefault(definition.default) === null),
        )
        .map(([name]) => name);

export const unreadableDateRangeDefaultsMessage = (names: string[]): string =>
    `Date range parameter${names.length > 1 ? 's' : ''} ${names.join(
        ', ',
    )} must default to a date filter such as "inThePast 14 days", "inTheNext 2 completed weeks", "inTheCurrent quarter" or "between 2024-01-01 and 2024-03-31".`;
