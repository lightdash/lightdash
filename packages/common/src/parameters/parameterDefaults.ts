import dayjs from 'dayjs';
import { type LightdashProjectParameter } from '../types/lightdashProjectConfig';
import { type ParameterValue } from '../types/parameters';
import { TimeFrames } from '../types/timeFrames';
import { formatDate } from '../utils/formatting';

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

const RELATIVE_DEFAULT_REGEX = /^(\d+) (day|week|month|year)s? ago$/i;

const parseRelativeDefault = (
    definition: LightdashProjectParameter,
): { amount: number; unit: 'day' | 'week' | 'month' | 'year' } | null => {
    if (definition.type !== 'date' || typeof definition.default !== 'string')
        return null;
    const match = RELATIVE_DEFAULT_REGEX.exec(definition.default.trim());
    if (!match || Number(match[1]) < 1) return null;
    return {
        amount: Number(match[1]),
        unit: match[2].toLowerCase() as 'day' | 'week' | 'month' | 'year',
    };
};

/** A `date` default that depends on the current date (`today` or `N units ago`). */
export const isRelativeParameterDefault = (
    definition: LightdashProjectParameter,
): boolean =>
    isTodayParameterDefault(definition) ||
    parseRelativeDefault(definition) !== null;

/**
 * The definition's default value with `today` and `N days|weeks|months|years ago` resolved
 * to a date (`YYYY-MM-DD`). The date is taken in `timezone` when given (an IANA zone such
 * as the project's query timezone), otherwise in the caller's local time. Month and year
 * subtraction clamps to the month end. Any other default is returned as-is.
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
    const today = formatDate(now, TimeFrames.DAY, false, timezone);
    return dayjs(today)
        .subtract(relative.amount, relative.unit)
        .format('YYYY-MM-DD');
};

/** Names of `date` parameters whose default is neither `YYYY-MM-DD`, `today`, nor relative. */
export const getUnreadableDateDefaults = (
    parameters: Record<string, LightdashProjectParameter> | undefined,
): string[] =>
    Object.entries(parameters ?? {})
        .filter(
            ([, definition]) =>
                definition.type === 'date' &&
                definition.default !== undefined &&
                !isRelativeParameterDefault(definition) &&
                !(
                    typeof definition.default === 'string' &&
                    /^\d{4}-\d{2}-\d{2}$/.test(definition.default)
                ),
        )
        .map(([name]) => name);
