import {
    formatItemValue,
    getItemLabelWithoutTableName,
    hasFormatting,
    isDimension,
    TimeFrames,
    type ItemsMap,
    type ParametersValuesMap,
    type TrendLineFit,
} from '@lightdash/common';

const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365.25 * DAY;

/** Average length of each period in milliseconds, as months and years vary */
const PERIODS: Partial<Record<TimeFrames, { name: string; length: number }>> = {
    [TimeFrames.SECOND]: { name: 'second', length: 1000 },
    [TimeFrames.MINUTE]: { name: 'minute', length: 60 * 1000 },
    [TimeFrames.HOUR]: { name: 'hour', length: 60 * 60 * 1000 },
    [TimeFrames.DAY]: { name: 'day', length: DAY },
    [TimeFrames.WEEK]: { name: 'week', length: 7 * DAY },
    [TimeFrames.MONTH]: { name: 'month', length: YEAR / 12 },
    [TimeFrames.QUARTER]: { name: 'quarter', length: YEAR / 4 },
    [TimeFrames.YEAR]: { name: 'year', length: YEAR },
};
const DEFAULT_PERIOD = { name: 'day', length: DAY };

const getStep = (
    { xScale }: TrendLineFit,
    xItem: ItemsMap[string] | undefined,
) => {
    if (xScale === 'category') return { name: 'category', length: 1 };
    if (xScale === 'value') {
        return {
            name: xItem
                ? `unit of ${getItemLabelWithoutTableName(xItem)}`
                : 'unit',
            length: 1,
        };
    }
    const interval =
        xItem && isDimension(xItem) ? xItem.timeInterval : undefined;
    return (interval && PERIODS[interval]) || DEFAULT_PERIOD;
};

/** A rate needs no more than two digits, unless they are whole ones */
const formatRoughly = (size: number) =>
    size.toLocaleString(
        undefined,
        size < 10
            ? { maximumSignificantDigits: 2 }
            : { maximumFractionDigits: 0 },
    );

/** Reads a fit as text, like "+$78 per month" */
export const getTrendLineSummary = (
    fit: TrendLineFit,
    xItem: ItemsMap[string] | undefined,
    itemsMap: ItemsMap,
    parameters?: ParametersValuesMap,
): string => {
    const step = getStep(fit, xItem);
    const change = fit.slope * step.length;
    const size = Math.abs(change);
    const item = fit.fieldId ? itemsMap[fit.fieldId] : undefined;
    const format = (value: number) =>
        formatItemValue(item, value, false, parameters);
    // A whole-number format would show a slow change as zero
    const usesFormat =
        size === 0 || (hasFormatting(item) && format(size) !== format(0));
    const text = usesFormat ? format(size) : formatRoughly(size);
    const sign = change > 0 ? '+' : change < 0 ? '-' : '';
    return `${sign}${text} per ${step.name}`;
};
