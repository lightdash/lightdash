import {
    FilterOperator,
    FilterType,
    formatDate,
    getConditionalRuleLabel,
    isDateRangeParameterValue,
    isLightdashParameterOption,
    isValidDateRangeParameterValue,
    parseDate,
    resolveDateRange,
    resolveParameterDefault,
    resolveUiString,
    TimeFrames,
    type DateRangeParameterValue,
    type LightdashProjectParameter,
    type ParameterValue,
    type UiStringResolver,
    type WeekDay,
} from '@lightdash/common';
import { getRuleFromDateRangeValue } from './parameterDateRange';

export type DateRangeDisplayContext = {
    /** The project's query timezone: without it a relative range shows no dates */
    timezone: string | undefined;
    startOfWeek: WeekDay | null | undefined;
    getUiString: UiStringResolver | undefined;
};

const formatDay = (isoDate: string) => {
    const date = parseDate(isoDate, TimeFrames.DAY);
    return date ? formatDate(date, TimeFrames.DAY, false) : isoDate;
};

const formatDays = (
    start: string,
    end: string,
    getUiString: UiStringResolver | undefined,
) =>
    `${formatDay(start)} ${resolveUiString('filters.betweenJoiner', getUiString)} ${formatDay(end)}`;

/** The dates a range covers today, in the project timezone; null when that zone is unknown */
export const getResolvedDateRangeText = (
    value: DateRangeParameterValue,
    { timezone, startOfWeek, getUiString }: DateRangeDisplayContext,
): string | null => {
    if (timezone === undefined) return null;
    const { start, end } = resolveDateRange(value, {
        now: new Date(),
        timezone,
        startOfWeek,
    });
    return formatDays(start, end, getUiString);
};

/** The rule's own label ("in the last 14 days"), then the dates it resolves to */
const getDateRangeDisplayValue = (
    value: DateRangeParameterValue,
    context: DateRangeDisplayContext,
): string => {
    // Stored values aren't always validated, e.g. scheduler and AI payloads
    if (!isValidDateRangeParameterValue(value))
        return resolveUiString('filters.invalidFilter', context.getUiString);
    if (value.operator === FilterOperator.IN_BETWEEN)
        return formatDays(
            value.values[0],
            value.values[1],
            context.getUiString,
        );
    const resolved = getResolvedDateRangeText(value, context);
    const { operator, value: shownValue } = getConditionalRuleLabel(
        getRuleFromDateRangeValue('range', value),
        FilterType.DATE,
        '',
        context.getUiString,
    );
    return `${operator} ${shownValue}${resolved ? ` (${resolved})` : ''}`;
};

/** A value as plain text: a range as its rule label, with dates only when the timezone is known */
export const formatParameterValueText = (
    value: ParameterValue,
    context: DateRangeDisplayContext = {
        timezone: undefined,
        startOfWeek: undefined,
        getUiString: undefined,
    },
): string => {
    if (isDateRangeParameterValue(value))
        return getDateRangeDisplayValue(value, context);
    return Array.isArray(value) ? value.join(', ') : String(value);
};

const formatValue = (
    parameter: LightdashProjectParameter,
    value: ParameterValue,
    rangeContext: DateRangeDisplayContext,
): string => {
    if (parameter.type === 'date' && typeof value === 'string') {
        const date = parseDate(value, TimeFrames.DAY);
        return date ? formatDate(date, TimeFrames.DAY, false) : value;
    }
    if (isDateRangeParameterValue(value)) {
        return getDateRangeDisplayValue(value, rangeContext);
    }
    const options: unknown[] = parameter.options ?? [];
    const toLabel = (item: string | number) => {
        const option = options.find(
            (opt) =>
                isLightdashParameterOption(opt) &&
                String(opt.value) === String(item),
        );
        return isLightdashParameterOption(option) && option.label
            ? option.label
            : String(item);
    };
    return Array.isArray(value)
        ? value.map(toLabel).join(', ')
        : toLabel(value);
};

/** What a parameter pill shows: the value, else its default, else "any value" */
export const getParameterDisplayValue = (
    parameter: LightdashProjectParameter,
    value: ParameterValue | null,
    timezone?: string,
    rangeContext: Omit<DateRangeDisplayContext, 'timezone'> = {
        startOfWeek: undefined,
        getUiString: undefined,
    },
): string => {
    const context = { ...rangeContext, timezone };
    if (
        value === null ||
        value === undefined ||
        value === '' ||
        (isDateRangeParameterValue(value) &&
            !isValidDateRangeParameterValue(value))
    ) {
        const defaultVal = resolveParameterDefault(
            parameter,
            new Date(),
            timezone,
        );
        return defaultVal !== undefined
            ? formatValue(parameter, defaultVal, context)
            : 'any value';
    }
    return formatValue(parameter, value, context);
};
