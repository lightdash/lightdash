import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import {
    type DefaultLabelFormatterCallbackParams,
    type LineSeriesOption,
    type TooltipComponentFormatterCallback,
} from 'echarts';
import { toNumber } from 'es-toolkit/compat';
import {
    isField,
    isTableCalculation,
    isTimeBasedDimension,
    type ItemsMap,
} from '../../types/field';
import { type ParametersValuesMap } from '../../types/parameters';
import { type ResultRow } from '../../types/results';
import {
    hashFieldReference,
    TooltipSortByOptions,
    type PivotReference,
    type TooltipSortBy,
} from '../../types/savedCharts';
import { TimeFrames } from '../../types/timeFrames';
import { formatDateWithPattern, formatItemValue } from '../../utils/formatting';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import {
    StackType,
    type EChartsSeries,
    type PivotValuesColumn,
} from '../types';
import {
    formatCartesianTooltipRow,
    formatColorIndicator,
    formatTooltipHeader,
    formatTooltipValue,
    getTooltipDivider,
} from './styles/tooltipStyles';
import { getFormattedValue } from './valueFormatter';

dayjs.extend(utc);

/**
 * Translates user pivot refs (metric.dimension.value) to SQL pivot column names.
 * e.g., "orders_unique_order_count.orders_status.completed" -> "orders_unique_order_count_any_completed"
 *
 * User ref format: metric.dim1.val1 or metric.dim1.val1.dim2.val2...
 * Parts length must be odd (metric + pairs of dimension.value)
 */
export function translatePivotRef(
    userRef: string,
    pivotValuesColumnsMap: Record<string, PivotValuesColumn> | undefined,
): string | undefined {
    if (!pivotValuesColumnsMap) return undefined;

    const parts = userRef.split('.');
    if (parts.length < 3 || parts.length % 2 !== 1) return undefined;

    const metric = parts[0];
    const pivotPairs: { field: string; value: string }[] = [];
    for (let i = 1; i < parts.length; i += 2) {
        pivotPairs.push({ field: parts[i], value: parts[i + 1] });
    }

    const match = Object.entries(pivotValuesColumnsMap).find(([, column]) => {
        if (column.referenceField !== metric) return false;
        if (column.pivotValues.length !== pivotPairs.length) return false;
        return pivotPairs.every((pair) =>
            column.pivotValues.some(
                (pv) =>
                    pv.referenceField === pair.field &&
                    String(pv.value) === pair.value,
            ),
        );
    });
    return match?.[0];
}

/**
 * Extracts raw value from a row cell (handles both ResultRow and flat formats).
 */
function extractCellValue(cell: unknown): unknown {
    if (cell && typeof cell === 'object' && 'value' in cell) {
        return (cell as { value?: { raw?: unknown } }).value?.raw;
    }
    return cell;
}

/**
 * Find the pivot column name for a simple metric reference by looking through series' pivotReference.
 * This allows users to write `${metric_name}` instead of the full `${metric_name.pivot_dim.pivot_value}` format.
 * Looks the matched reference up in pivotValuesColumnsMap to resolve the SQL pivot column name.
 *
 * @param ref - The simple metric field reference (e.g., "orders_amount_running_total")
 * @param params - The tooltip params array containing series information
 * @param series - The ECharts series array with pivotReference metadata
 * @param pivotValuesColumnsMap - Map of pivot column names to their metadata
 * @returns The pivot column name if found, undefined otherwise
 */
export const findPivotColumnFromSeriesRef = (
    ref: string,
    params: Pick<TooltipFormatterParams, 'seriesIndex'>[],
    series: EChartsSeries[] | undefined,
    pivotValuesColumnsMap: Record<string, PivotValuesColumn> | undefined,
    hiddenSeriesPivotRefs?: PivotReference[],
): string | undefined => {
    if (!series) return undefined;

    // Extract the pivot values context from the first hovered series that has a pivotReference.
    // This tells us which group segment the user is hovering (e.g., "shipped").
    let hoveredPivotValues: PivotReference['pivotValues'] | undefined;
    for (const { seriesIndex } of params) {
        const s =
            typeof seriesIndex === 'number' ? series[seriesIndex] : undefined;
        if (s?.pivotReference?.pivotValues?.length) {
            hoveredPivotValues = s.pivotReference.pivotValues;
            break;
        }
    }

    // Collect all pivot references to search through: visible series + hidden series refs
    const pivotRefsToSearch: PivotReference[] = series
        .map((s) => s.pivotReference)
        .filter((pr): pr is PivotReference => !!pr);

    if (hiddenSeriesPivotRefs) {
        pivotRefsToSearch.push(...hiddenSeriesPivotRefs);
    }

    // Search all pivot references for one matching the requested ref AND whose
    // pivot values match the hovered context. This allows hidden series (e.g., a
    // table calculation with its chart series hidden) to be resolved in custom tooltips.
    const hovered = hoveredPivotValues ?? [];
    const matchingRef = pivotRefsToSearch.find((pivotRef) => {
        if (pivotRef.field !== ref) return false;
        const seriesPivotValues = pivotRef.pivotValues ?? [];
        return (
            seriesPivotValues.length === hovered.length &&
            seriesPivotValues.every((pv, i) => pv.value === hovered[i]?.value)
        );
    });

    if (!matchingRef || !pivotValuesColumnsMap) return undefined;

    const pivotColumn = Object.entries(pivotValuesColumnsMap).find(
        ([, col]) =>
            col.referenceField === ref &&
            col.pivotValues.length === (matchingRef.pivotValues?.length ?? 0) &&
            col.pivotValues.every(
                (pv, i) => pv.value === matchingRef.pivotValues?.[i]?.value,
            ),
    );

    return pivotColumn?.[0];
};

/**
 * Compute a previous period date based on the current date, granularity, and offset
 */
const computePreviousPeriodDate = (
    currentDateStr: string | number,
    granularity: string,
    periodOffset: number,
): string | null => {
    try {
        const currentDate = dayjs.utc(currentDateStr);
        if (!currentDate.isValid()) return null;

        let previousDate: dayjs.Dayjs;

        switch (granularity.toUpperCase()) {
            case TimeFrames.DAY:
                previousDate = currentDate.subtract(periodOffset, 'day');
                break;
            case TimeFrames.WEEK:
                previousDate = currentDate.subtract(periodOffset, 'week');
                break;
            case TimeFrames.MONTH:
                previousDate = currentDate.subtract(periodOffset, 'month');
                break;
            case TimeFrames.QUARTER:
                previousDate = currentDate.subtract(periodOffset * 3, 'month');
                break;
            case TimeFrames.YEAR:
                previousDate = currentDate.subtract(periodOffset, 'year');
                break;
            default:
                return null;
        }

        // Format based on granularity
        switch (granularity.toUpperCase()) {
            case TimeFrames.DAY:
            case TimeFrames.WEEK:
                return previousDate.format('MMM D, YYYY');
            case TimeFrames.MONTH:
                return previousDate.format('MMM YYYY');
            case TimeFrames.QUARTER: {
                // Format as "Q1 2024" style
                const quarter = Math.floor(previousDate.month() / 3) + 1;
                return `Q${quarter} ${previousDate.year()}`;
            }
            case TimeFrames.YEAR:
                return previousDate.format('YYYY');
            default:
                return previousDate.format('MMM YYYY');
        }
    } catch {
        return null;
    }
};

// NOTE: CallbackDataParams type doesn't have axisValue, axisValueLabel properties: https://github.com/apache/echarts/issues/17561
type TooltipFormatterParams = DefaultLabelFormatterCallbackParams & {
    axisId: string;
    axisIndex: number;
    axisType: string;
    axisValue: string | number;
    axisValueLabel: string;
};

type TooltipCtx = {
    flipAxes: boolean;
    mode: 'stack100' | 'stackRegular' | 'plain';
    dataMode: 'dataset' | 'tuple';
};

/**
 * ECharts tooltip parameter types
 * These represent the structure of params passed to tooltip formatters
 */
export interface TooltipParam {
    seriesName?: string;
    marker?: string;
    encode?: {
        x?: string | number | (string | number)[];
        y?: string | number | (string | number)[];
    };
    dimensionNames?: string[];
    data?: Record<string, unknown>;
    value?: Record<string, unknown> | unknown[];
    axisValue?: string | number;
    axisValueLabel?: string | number;
    name?: string;
}

type TooltipParams = TooltipParam | TooltipParam[];

type GetDimensionNameFn = (param: TooltipParam) => string | undefined;

/**
 * Get the tooltip context
 * When series are bar stacked, then it's tuple mode(@reference to applyRoundedCornersToStackData), otherwise it's dataset mode.
 * @param params - The params
 * @param stackValue - The stack value
 * @param flipAxes - Whether the axes are flipped
 * @returns The tooltip context
 */
const getTooltipCtx = (
    params: (TooltipFormatterParams | TooltipParam)[],
    stackValue: string | boolean | undefined,
    flipAxes: boolean | undefined,
): TooltipCtx => {
    const v0 = params?.[0]?.value;
    const dataMode: TooltipCtx['dataMode'] =
        v0 && typeof v0 === 'object' && !Array.isArray(v0)
            ? 'dataset'
            : 'tuple';

    let mode: TooltipCtx['mode'] = 'plain';
    if (stackValue === StackType.PERCENT) {
        mode = 'stack100';
    } else if (stackValue) {
        mode = 'stackRegular';
    }

    return { flipAxes: !!flipAxes, mode, dataMode };
};

const getRawVal = (
    param: TooltipFormatterParams,
    dim: string | undefined,
    yIdx: number | undefined,
    ctx: TooltipCtx,
) => {
    const v = param.value;
    if (Array.isArray(v)) {
        if (typeof yIdx === 'number') return v[yIdx];
        // ultimate fallback for tuple in regular stacks
        if (ctx.dataMode === 'tuple' && ctx.mode === 'stackRegular') {
            return ctx.flipAxes ? v[0] : v[1];
        }
        return undefined; // array but no valid index
    }
    if (v && typeof v === 'object' && dim) {
        // Only return the value if the key exists, otherwise undefined
        return v[dim as keyof typeof v];
    }
    // For non-object, non-array values (plain number/string), return as-is
    // But if we have a dim and v is an object, we already handled it above
    return typeof v === 'object' ? undefined : v;
};

/**
 * Get the header from the params
 * @param params - The params (accepts both TooltipFormatterParams and TooltipParam arrays)
 * @param itemsMap - Map of field IDs to field metadata (optional)
 * @param xFieldId - The x-axis field ID to get timeInterval from (optional)
 * @returns The header
 */
const getHeader = (
    params: (TooltipFormatterParams | TooltipParam)[],
    itemsMap?: ItemsMap,
    xFieldId?: string,
    timezone?: string,
    displayTimezone?: string,
): string => {
    const firstParam = params[0];

    // Format the raw UTC value through the project timezone. axisValue is
    // undefined on some stack100 tooltip fires, so fall back to value[0] and
    // then to the dataset row.
    const rawAxisValue = firstParam?.axisValue;
    if (timezone && itemsMap && xFieldId) {
        const formatViaTz = (v: unknown) =>
            getFormattedValue(
                v,
                xFieldId,
                itemsMap,
                true,
                undefined,
                undefined,
                timezone,
            );
        if (rawAxisValue != null) return formatViaTz(rawAxisValue);
        if (Array.isArray(firstParam?.value) && firstParam.value[0] != null) {
            return formatViaTz(firstParam.value[0]);
        }
        const datasetValue =
            firstParam?.value &&
            typeof firstParam.value === 'object' &&
            !Array.isArray(firstParam.value)
                ? (firstParam.value as Record<string, unknown>)[xFieldId]
                : undefined;
        if (datasetValue != null) return formatViaTz(datasetValue);
    }

    // When the x-axis values were shifted to project-timezone wall-clock,
    // axisValue and value[0] are already wall-clock (only need the offset
    // suffix), while the dataset row still holds the original UTC value
    // (needs the full conversion).
    if (displayTimezone && itemsMap && xFieldId) {
        if (rawAxisValue != null) {
            return getFormattedValue(
                rawAxisValue,
                xFieldId,
                itemsMap,
                true,
                undefined,
                undefined,
                undefined,
                displayTimezone,
            );
        }
        if (Array.isArray(firstParam?.value) && firstParam.value[0] != null) {
            return getFormattedValue(
                firstParam.value[0],
                xFieldId,
                itemsMap,
                true,
                undefined,
                undefined,
                undefined,
                displayTimezone,
            );
        }
        const datasetValue =
            firstParam?.value &&
            typeof firstParam.value === 'object' &&
            !Array.isArray(firstParam.value)
                ? (firstParam.value as Record<string, unknown>)[xFieldId]
                : undefined;
        if (datasetValue != null) {
            return getFormattedValue(
                datasetValue,
                xFieldId,
                itemsMap,
                true,
                undefined,
                undefined,
                displayTimezone,
            );
        }
    }

    // First try the standard axisValueLabel or name
    const standardHeader = firstParam?.axisValueLabel ?? firstParam?.name;

    // Check if ECharts failed to format (e.g., MIN/MAX metrics on date dimensions
    // have axis type 'value' instead of 'time', causing "Invalid Date")
    if (standardHeader) {
        return String(standardHeader);
    }

    // Fallback: try to format using the raw axis value
    // This handles cases where ECharts couldn't format the value properly
    if (rawAxisValue !== undefined && rawAxisValue !== null) {
        if (itemsMap && xFieldId) {
            return getFormattedValue(rawAxisValue, xFieldId, itemsMap, true);
        }
        return String(rawAxisValue);
    }

    // For tuple mode (stacked bars) with time axis, extract x-value from data array
    if (firstParam?.value && Array.isArray(firstParam.value)) {
        // In tuple mode, first element is typically the x-axis value
        const xValue = firstParam.value[0];
        if (xValue !== undefined && xValue !== null) {
            // Use getFormattedValue for consistent formatting with axis labels
            if (itemsMap && xFieldId) {
                return getFormattedValue(
                    xValue,
                    xFieldId,
                    itemsMap,
                    true,
                    undefined,
                    undefined,
                    timezone,
                );
            }
            return String(xValue);
        }
    }

    return '';
};

const extractColor = (marker: unknown): string => {
    const s = typeof marker === 'string' ? marker : '';
    const m = s.match(/background-color:\s*([^;'"]+)/);
    return m ? m[1].trim() : '#000';
};

const unwrapValue = (v: unknown): unknown => {
    if (v && typeof v === 'object') {
        if ('value' in v) return unwrapValue(v.value);
        if ('raw' in v) return v.raw;
        if ('formatted' in v) return v.formatted;
    }
    return v;
};

type AxisKey = 'x' | 'y';

/**
 * Helper function to get the dimension from the encode
 */
const getDimFromEncodeAxis = (
    encode:
        | TooltipFormatterParams['encode']
        | EChartsSeries['encode']
        | undefined,
    dimensionNames?: string[],
    axis: AxisKey = 'y',
): string | undefined => {
    if (!encode) return undefined;
    const e = encode[axis];

    if (typeof e === 'string') return e; // dataset: field hash
    if (Array.isArray(e) && typeof e[0] === 'number') {
        const idx = e[0];
        return dimensionNames && typeof idx === 'number'
            ? dimensionNames[idx]
            : undefined;
    }
    if (typeof e === 'number' && dimensionNames) {
        return dimensionNames[e];
    }
    return undefined;
};

const getValueIdxFromEncode = (
    encode:
        | TooltipFormatterParams['encode']
        | EChartsSeries['encode']
        | undefined,
    ctx: TooltipCtx,
    flipAxes?: boolean,
): number | undefined => {
    const axis: AxisKey = flipAxes ? 'x' : 'y';
    if (!encode) {
        let result: number | undefined;
        // tuple fallback for regular stacks
        if (ctx.dataMode === 'tuple' && ctx.mode === 'stackRegular') {
            result = flipAxes ? 0 : 1;
        }
        return result;
    }
    const e = encode[axis];
    if (typeof e === 'number') return e;
    if (Array.isArray(e) && typeof e[0] === 'number') return e[0];
    // tuple fallback for regular stacks
    if (ctx.dataMode === 'tuple' && ctx.mode === 'stackRegular') {
        return flipAxes ? 0 : 1;
    }
    return undefined;
};

export const isLineSeriesOption = (obj: unknown): obj is LineSeriesOption =>
    typeof obj === 'object' && obj !== null && 'showSymbol' in obj;

// Formatted values can carry user-written text (prefixes, suffixes, literals
// in format expressions), and ECharts renders the tooltip as HTML.
const escapeTooltipText = (text: string): string =>
    text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');

/**
 * Creates a tooltip formatter for 100% stacked charts
 * This formatter shows both the percentage and the original count value
 *
 * @param originalValues - Map of x-axis values to their original y-values
 * @param getDimensionName - Function to extract the dimension name from a param
 * @param xAxisField - The x-axis field name to extract the raw x value from param data
 * @returns A formatter function compatible with ECharts tooltip
 *
 * @example
 * // SQL Runner usage
 * const formatter = createStack100TooltipFormatter(
 *     originalValues,
 *     (param) => {
 *         const { encode, dimensionNames } = param;
 *         const yFieldIndex = Array.isArray(encode.y) ? encode.y[0] : encode.y;
 *         return dimensionNames?.[yFieldIndex];
 *     },
 *     xFieldId
 * );
 *
 * @example
 * // Explorer usage with flip axes
 * const formatter = createStack100TooltipFormatter(
 *     originalValues,
 *     (param) => {
 *         const { encode, dimensionNames } = param;
 *         if (!dimensionNames || !encode) return undefined;
 *         return flipAxes ? dimensionNames[1] : dimensionNames[encode.y?.[0]];
 *     },
 *     xFieldId
 * );
 */
export function createStack100TooltipFormatter(
    originalValues: Map<string, Map<string, number>>,
    getDimensionName: GetDimensionNameFn,
    xAxisField: string,
    itemsMap?: ItemsMap,
    xAxisDateFormat?: string,
    timezone?: string,
    displayTimezone?: string,
    pivotValuesColumnsMap?: Record<string, PivotValuesColumn>,
    parameters?: ParametersValuesMap,
    // SQL Runner formatter per series, keyed by the column the series reads
    // from; formats the original amount when there is no itemsMap
    valueFormatters?: Map<string, (value: number) => string>,
) {
    return (params: TooltipParams) => {
        if (!Array.isArray(params)) return '';

        let header: string;
        const firstParam = params[0];

        if (xAxisDateFormat) {
            // Format from the raw data value to avoid timezone double-parsing.
            const rawDatasetValue = (
                firstParam?.value as Record<string, unknown> | undefined
            )?.[xAxisField];
            const rawValue = rawDatasetValue ?? firstParam?.axisValue;
            header =
                rawValue != null
                    ? formatDateWithPattern(
                          rawValue as string | number,
                          xAxisDateFormat,
                      )
                    : getHeader(
                          params,
                          itemsMap,
                          xAxisField,
                          timezone,
                          displayTimezone,
                      );
        } else {
            header = getHeader(
                params,
                itemsMap,
                xAxisField,
                timezone,
                displayTimezone,
            );
        }

        const rowsHtml = params
            .map((param) => {
                const { seriesName = '', marker = '' } = param;
                const dimensionName = getDimensionName(param);

                if (!dimensionName) return '';

                // Access value - try both data and value for compatibility
                // SQL Runner uses 'data', Explorer uses 'value'
                const valueObject =
                    param.data ||
                    (typeof param.value === 'object' &&
                    !Array.isArray(param.value)
                        ? param.value
                        : undefined);

                if (!valueObject || typeof valueObject !== 'object') return '';

                const percentage = valueObject[dimensionName];

                // Skip series rows that have no data at this x — happens on
                // gap rows inserted by padDatasetForContinuousAxis. Without
                // this guard the formatter would render a "0.0% (0)" line
                // per series at every gap date.
                if (percentage === undefined) return '';

                // Get the raw x-axis value from the data for originalValues lookup
                const rawXValue = String(valueObject[xAxisField] ?? '');
                const originalValue =
                    originalValues?.get(rawXValue)?.get(dimensionName) || 0;

                // Format percentage and count
                const percentageStr =
                    typeof percentage === 'number' && !Number.isNaN(percentage)
                        ? `${percentage.toFixed(1)}%`
                        : '0.0%';
                const countStr =
                    // eslint-disable-next-line no-nested-ternary
                    typeof originalValue !== 'number'
                        ? '0'
                        : itemsMap
                          ? getFormattedValue(
                                originalValue,
                                dimensionName,
                                itemsMap,
                                undefined,
                                pivotValuesColumnsMap,
                                parameters,
                                timezone,
                                displayTimezone,
                            )
                          : (valueFormatters?.get(dimensionName)?.(
                                originalValue,
                            ) ?? originalValue.toLocaleString());

                const colorIndicator = formatColorIndicator(
                    extractColor(marker),
                );
                return formatCartesianTooltipRow(
                    colorIndicator,
                    escapeTooltipText(seriesName),
                    formatTooltipValue(
                        escapeTooltipText(`${percentageStr} (${countStr})`),
                    ),
                );
            })
            .filter(Boolean)
            .join('');

        // No data at this x (e.g., gap row from continuous-axis padding):
        // suppress the tooltip entirely rather than showing an empty header.
        if (!rowsHtml) return '';

        const divider = getTooltipDivider();

        return `${formatTooltipHeader(header)}${divider}${rowsHtml}`;
    };
}

/**
 * Transform data for 100% stacked charts
 *
 * Converts absolute values to percentages where each stacked group totals 100%.
 * Also preserves original values for tooltip display.
 *
 * @param rows - Array of data rows to transform
 * @param xAxisField - Field reference for the x-axis (grouping key)
 * @param yFieldRefs - Array of field references for y-axis values to convert to percentages
 * @returns Object containing transformed data and original values map
 */
export function transformToPercentageStacking<
    T extends Record<string, unknown>,
>(
    rows: T[],
    xAxisField: string,
    yFieldRefs: string[],
): {
    transformedResults: T[];
    originalValues: Map<string, Map<string, number>>;
} {
    const originalValues = new Map<string, Map<string, number>>();
    const totals = new Map<string, number>();

    // Calculate totals for each x-axis value. Skip fields absent from the
    // row so gap rows (inserted by padDatasetForContinuousAxis) don't
    // contribute zeros to originalValues — that would surface as
    // "0.0% (0)" tooltip lines at gap dates.
    rows.forEach((row) => {
        const xValue = String(row[xAxisField]);
        let total = 0;

        yFieldRefs.forEach((yField) => {
            if (row[yField] === undefined) return;
            const value = toNumber(row[yField]) || 0;
            total += value;

            // Store original value
            if (!originalValues.has(xValue)) {
                originalValues.set(xValue, new Map());
            }
            originalValues.get(xValue)!.set(yField, value);
        });

        totals.set(xValue, total);
    });

    // Transform data to percentages. Preserve absence for gap-row yFields
    // so ECharts (and the tooltip) treat them as missing instead of 0%.
    const transformedResults = rows.map((row) => {
        const xValue = String(row[xAxisField]);
        const total = totals.get(xValue) || 1; // Avoid division by zero
        const newRow = { ...row };

        yFieldRefs.forEach((yField) => {
            if (row[yField] === undefined) return;
            const value = toNumber(row[yField]) || 0;
            (newRow as Record<string, unknown>)[yField] = (value / total) * 100;
        });

        return newRow;
    });

    return { transformedResults, originalValues };
}

/**
 * Build a simplified tooltip formatter for SQL Runner Cartesian charts
 * This formatter doesn't require itemsMap and works directly with the dataset
 */
export const buildSqlRunnerCartesianTooltipFormatter =
    ({
        stackValue,
        flipAxes,
        xFieldId,
        originalValues,
        xAxisDateFormat,
        valueFormatters,
    }: {
        stackValue: string | boolean | undefined;
        flipAxes: boolean | undefined;
        xFieldId: string | undefined;
        originalValues?: Map<string, Map<string, number>> | undefined;
        xAxisDateFormat?: string;
        // Formatter per series, keyed by the column the series reads from
        valueFormatters?: Map<string, (value: number) => string>;
    }): TooltipComponentFormatterCallback<
        TooltipFormatterParams | TooltipFormatterParams[]
    > =>
    (params) => {
        if (!Array.isArray(params)) return '';

        const ctx = getTooltipCtx(params, stackValue, flipAxes);

        // 100% stacks: use special formatter that shows percentage + original values
        if (ctx.mode === 'stack100' && xFieldId && originalValues) {
            return createStack100TooltipFormatter(
                originalValues,
                (param) => {
                    const { encode, dimensionNames } = param;
                    if (!dimensionNames || !encode) return undefined;
                    if (flipAxes) return dimensionNames[1];
                    const yIndex = Array.isArray(encode.y)
                        ? encode.y[0]
                        : encode.y;
                    return typeof yIndex === 'number'
                        ? dimensionNames[yIndex]
                        : undefined;
                },
                xFieldId,
                undefined, // No itemsMap available in SQL Runner
                xAxisDateFormat,
                undefined,
                undefined,
                undefined,
                undefined,
                valueFormatters,
            )(params as TooltipParam[]);
        }

        let header: string;
        if (xAxisDateFormat && xFieldId) {
            // Format from the raw data value to avoid timezone double-parsing.
            // getHeader() returns an already-formatted string (e.g. "May 2024")
            // which, when re-parsed with moment().utc(), can shift months.
            const firstParam = params[0];
            const rawValue =
                (firstParam?.value as Record<string, unknown> | undefined)?.[
                    xFieldId
                ] ?? firstParam?.axisValue;
            header =
                rawValue != null
                    ? formatDateWithPattern(
                          rawValue as string | number,
                          xAxisDateFormat,
                      )
                    : getHeader(params, undefined, xFieldId);
        } else {
            header = getHeader(params, undefined, xFieldId);
        }

        // Build tooltip rows
        const rowsHtml = params
            .map((param) => {
                const { marker, seriesName, dimensionNames, encode } = param;

                const metricAxis: AxisKey = flipAxes ? 'x' : 'y';
                const dim = getDimFromEncodeAxis(
                    encode,
                    dimensionNames,
                    metricAxis,
                );

                const valueIdx = getValueIdxFromEncode(encode, ctx, !!flipAxes);
                const rawVal = getRawVal(param, dim, valueIdx, ctx);

                const valueForFormat = unwrapValue(rawVal);
                if (valueForFormat === undefined || valueForFormat === null)
                    return '';

                // Format the value with the series' format when it has one;
                // otherwise SQL Runner shows the raw number
                const seriesFormatter = dim
                    ? valueFormatters?.get(dim)
                    : undefined;
                const formattedValue =
                    typeof valueForFormat === 'number'
                        ? (seriesFormatter?.(valueForFormat) ??
                          valueForFormat.toLocaleString())
                        : String(valueForFormat);

                const colorIndicator = formatColorIndicator(
                    extractColor(marker),
                );
                return formatCartesianTooltipRow(
                    colorIndicator,
                    escapeTooltipText(seriesName || ''),
                    formatTooltipValue(escapeTooltipText(formattedValue)),
                );
            })
            .join('');

        const divider = getTooltipDivider();

        return `${formatTooltipHeader(header)}${divider}${rowsHtml}`;
    };

/**
 * Sort tooltip params based on the tooltipSort configuration
 */
const sortTooltipParams = (
    params: TooltipFormatterParams[],
    tooltipSort: TooltipSortBy | undefined,
    series: EChartsSeries[] | undefined,
    flipAxes: boolean | undefined,
    ctx: TooltipCtx,
): TooltipFormatterParams[] => {
    if (!tooltipSort || tooltipSort === TooltipSortByOptions.DEFAULT) {
        return params;
    }

    // Helper to extract numeric value from param for sorting
    const getNumericValue = (param: TooltipFormatterParams): number => {
        const { value, seriesIndex, encode, dimensionNames } = param;
        const seriesOption =
            typeof seriesIndex === 'number' ? series?.[seriesIndex] : undefined;
        const effectiveEncode = encode ?? seriesOption?.encode ?? undefined;

        // Try to get the value from the encode y-axis
        const metricAxis: AxisKey = flipAxes ? 'x' : 'y';
        const valueIdx = getValueIdxFromEncode(
            effectiveEncode,
            ctx,
            !!flipAxes,
        );

        // For array values (tuple mode)
        if (Array.isArray(value)) {
            // Use the valueIdx if available, otherwise try index 1 (typical y-value position)
            let idx: number;
            if (valueIdx !== undefined) {
                idx = valueIdx;
            } else {
                idx = flipAxes ? 0 : 1;
            }
            const numVal = toNumber(value[idx]);
            if (!Number.isNaN(numVal)) return numVal;
        }

        // For object values (dataset mode)
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            // Try to find the metric dimension
            const dim =
                getDimFromEncodeAxis(
                    effectiveEncode,
                    dimensionNames,
                    metricAxis,
                ) ?? (dimensionNames?.[1] as string | undefined);

            if (dim) {
                const val = (value as Record<string, unknown>)[dim];
                const numVal = toNumber(val);
                if (!Number.isNaN(numVal)) return numVal;
            }

            // Fallback: find any numeric value
            for (const v of Object.values(value as Record<string, unknown>)) {
                const numVal = toNumber(v);
                if (!Number.isNaN(numVal)) return numVal;
            }
        }

        return 0;
    };

    const sorted = [...params];

    switch (tooltipSort) {
        case TooltipSortByOptions.ALPHABETICAL:
            sorted.sort((a, b) =>
                (a.seriesName || '').localeCompare(b.seriesName || ''),
            );
            break;
        case TooltipSortByOptions.VALUE_ASCENDING:
            sorted.sort((a, b) => getNumericValue(a) - getNumericValue(b));
            break;
        case TooltipSortByOptions.VALUE_DESCENDING:
            sorted.sort((a, b) => getNumericValue(b) - getNumericValue(a));
            break;
        default:
            break;
    }

    return sorted;
};

export const buildCartesianTooltipFormatter =
    ({
        itemsMap,
        stackValue,
        flipAxes,
        xFieldId,
        originalValues,
        series,
        hiddenSeriesPivotRefs,
        tooltipHtmlTemplate,
        tooltipSort,
        pivotValuesColumnsMap,
        parameters,
        rows,
        timezone,
        displayTimezone,
    }: {
        itemsMap?: ItemsMap;
        stackValue: string | boolean | undefined;
        flipAxes: boolean | undefined;
        xFieldId: string | undefined;
        originalValues?: Map<string, Map<string, number>> | undefined;
        series?: EChartsSeries[];
        /** Pivot references from hidden series, used for resolving custom tooltip references */
        hiddenSeriesPivotRefs?: PivotReference[];
        tooltipHtmlTemplate?: string;
        tooltipSort?: TooltipSortBy;
        pivotValuesColumnsMap?: Record<string, PivotValuesColumn>;
        parameters?: ParametersValuesMap;
        rows?: (ResultRow | Record<string, unknown>)[];
        timezone?: string;
        displayTimezone?: string;
    }): TooltipComponentFormatterCallback<
        TooltipFormatterParams | TooltipFormatterParams[]
    > =>
    (params) => {
        if (!Array.isArray(params) || !itemsMap) return '';

        const ctx = getTooltipCtx(params, stackValue, flipAxes);

        // 100% stacks: use special formatter that shows percentage + original values
        if (ctx.mode === 'stack100' && xFieldId && originalValues) {
            return createStack100TooltipFormatter(
                originalValues,
                (param) => {
                    const { encode, dimensionNames } = param;
                    if (!dimensionNames || !encode) return undefined;
                    if (flipAxes) return dimensionNames[1];
                    const yIndex = Array.isArray(encode.y)
                        ? encode.y[0]
                        : encode.y;
                    return typeof yIndex === 'number'
                        ? dimensionNames[yIndex]
                        : undefined;
                },
                xFieldId,
                itemsMap,
                undefined,
                timezone,
                displayTimezone,
                pivotValuesColumnsMap,
                parameters,
            )(params as TooltipParam[]);
        }

        const header = getHeader(
            params,
            itemsMap,
            xFieldId,
            timezone,
            displayTimezone,
        );

        const sortedParams = sortTooltipParams(
            params,
            tooltipSort,
            series,
            flipAxes,
            ctx,
        );

        // rows
        const rowsHtml = sortedParams
            .map((param) => {
                const {
                    marker,
                    seriesName,
                    dimensionNames,
                    encode,
                    seriesIndex,
                } = param;

                const seriesOption =
                    typeof seriesIndex === 'number'
                        ? series?.[seriesIndex]
                        : undefined;
                const effectiveEncode =
                    encode ?? seriesOption?.encode ?? undefined;
                const yRefField =
                    seriesOption?.encode?.yRef?.field ?? undefined;

                const yFieldHash =
                    seriesOption?.encode?.yRef &&
                    typeof seriesOption.encode.yRef === 'object'
                        ? hashFieldReference(seriesOption.encode.yRef)
                        : undefined;

                const seriesDimensionNames = Array.isArray(
                    seriesOption?.dimensions,
                )
                    ? seriesOption?.dimensions.map(
                          (dimension: { name: string }) =>
                              typeof dimension === 'string'
                                  ? dimension
                                  : dimension?.name,
                      )
                    : undefined;
                const metricAxis: AxisKey = flipAxes ? 'x' : 'y';

                const encodeDim =
                    getDimFromEncodeAxis(
                        effectiveEncode,
                        dimensionNames,
                        metricAxis,
                    ) ??
                    getDimFromEncodeAxis(
                        effectiveEncode,
                        seriesDimensionNames,
                        metricAxis,
                    );

                const tooltipEncode = seriesOption?.encode?.tooltip;

                let tooltipDim: string | undefined;
                if (Array.isArray(tooltipEncode)) {
                    // eslint-disable-next-line prefer-destructuring
                    tooltipDim = tooltipEncode[0];
                } else if (typeof tooltipEncode === 'string') {
                    tooltipDim = tooltipEncode;
                }

                const pivotDim =
                    seriesOption?.pivotReference && pivotValuesColumnsMap
                        ? Object.values(pivotValuesColumnsMap).find(
                              (column) => {
                                  const reference = seriesOption.pivotReference;
                                  if (!reference) return false;
                                  if (column.referenceField !== reference.field)
                                      return false;
                                  if (
                                      column.pivotValues.length !==
                                      reference.pivotValues?.length
                                  )
                                      return false;
                                  return column.pivotValues.every(
                                      (pivotValue, index) =>
                                          pivotValue.value ===
                                          reference.pivotValues?.[index]?.value,
                                  );
                              },
                          )?.pivotColumnName
                        : undefined;

                // Prefer the real field hash from encode.y (works for pivot)
                const dim =
                    encodeDim ??
                    tooltipDim ??
                    pivotDim ??
                    // final fallback: the second dimension name normally is the Y series
                    (param?.dimensionNames?.[1] as string | undefined) ??
                    undefined;

                const valueIdx = getValueIdxFromEncode(
                    effectiveEncode,
                    ctx,
                    !!flipAxes,
                );
                const rawValueKeys = [
                    dim,
                    pivotDim,
                    tooltipDim,
                    yFieldHash,
                    yRefField,
                ].filter((k): k is string => !!k && typeof k === 'string');

                // Extract raw cell value in both dataset/tuple modes
                let rawVal = getRawVal(param, dim, valueIdx, ctx);

                const needsPivotFallback =
                    pivotDim &&
                    dim &&
                    pivotDim !== dim &&
                    typeof param?.value === 'object' &&
                    !Array.isArray(param?.value) &&
                    (param.value as Record<string, unknown>)[dim] === undefined;

                if (
                    needsPivotFallback ||
                    (pivotDim && pivotDim !== dim && rawVal === param?.value)
                ) {
                    rawVal = getRawVal(param, pivotDim, valueIdx, ctx);
                }

                if (
                    (rawVal === param?.value ||
                        (rawVal &&
                            typeof rawVal === 'object' &&
                            !Array.isArray(rawVal))) &&
                    rawValueKeys.length > 0
                ) {
                    for (const key of rawValueKeys) {
                        const candidate = getRawVal(param, key, valueIdx, ctx);
                        if (
                            candidate !== undefined &&
                            candidate !== null &&
                            candidate !== param?.value &&
                            !(
                                candidate === rawVal &&
                                typeof candidate === 'object'
                            )
                        ) {
                            rawVal = candidate;
                            break;
                        }
                        if (
                            param?.value &&
                            typeof param.value === 'object' &&
                            !Array.isArray(param.value) &&
                            param.value[key as keyof typeof param.value] !==
                                undefined
                        ) {
                            rawVal =
                                param.value[key as keyof typeof param.value];
                            break;
                        }
                        if (
                            param?.data &&
                            typeof param.data === 'object' &&
                            !Array.isArray(param.data) &&
                            param.data[key as keyof typeof param.data] !==
                                undefined
                        ) {
                            rawVal = param.data[key as keyof typeof param.data];
                            break;
                        }
                    }
                }

                const valueForFormat = unwrapValue(rawVal);
                if (valueForFormat === undefined || valueForFormat === null)
                    return '';

                const formatKey =
                    (typeof dim === 'string' &&
                        pivotValuesColumnsMap?.[dim]?.referenceField) ??
                    (pivotDim &&
                        pivotValuesColumnsMap?.[pivotDim]?.referenceField) ??
                    yRefField ??
                    // Fallback to pivotReference.field when pivotValuesColumnsMap is unavailable
                    seriesOption?.pivotReference?.field ??
                    dim ??
                    pivotDim ??
                    '';

                // For period-over-period series, use the base field's format
                // using baseFieldId from metadata instead of string matching
                let effectiveFormatKey = formatKey as string;
                if (seriesOption?.periodOverPeriodMetadata?.baseFieldId) {
                    const { baseFieldId } =
                        seriesOption.periodOverPeriodMetadata;
                    // Use base field format if it exists in itemsMap
                    if (itemsMap[baseFieldId]) {
                        effectiveFormatKey = baseFieldId;
                    }
                }

                const formattedValue = getFormattedValue(
                    valueForFormat,
                    effectiveFormatKey,
                    itemsMap,
                    undefined,
                    pivotValuesColumnsMap,
                    parameters,
                    timezone,
                    displayTimezone,
                );

                // For period-over-period series, compute and display the actual previous date
                let displaySeriesName = seriesName || '';
                if (seriesOption?.periodOverPeriodMetadata) {
                    const { periodOffset, granularity } =
                        seriesOption.periodOverPeriodMetadata;
                    // Get the current x-axis value (date)
                    const currentDate = param.axisValue ?? param.name;
                    if (currentDate) {
                        const previousDateStr = computePreviousPeriodDate(
                            currentDate,
                            granularity,
                            periodOffset,
                        );
                        if (previousDateStr) {
                            // Extract base metric name from dimensions or series name
                            const baseMetricName =
                                seriesOption.dimensions?.[1]?.displayName
                                    ?.replace(/\s*\(Previous.*\)$/, '')
                                    ?.trim() ||
                                (seriesName || '').replace(
                                    /\s*\(Previous.*\)$/,
                                    '',
                                );
                            displaySeriesName = `${baseMetricName} (${previousDateStr})`;
                        }
                    }
                }

                const colorIndicator = formatColorIndicator(
                    extractColor(marker),
                );
                return formatCartesianTooltipRow(
                    colorIndicator,
                    escapeTooltipText(displaySeriesName),
                    formatTooltipValue(formattedValue),
                );
            })
            .join('');

        // Resolve raw references before HTML escaping changes their pivot values.
        let tooltipHtml = tooltipHtmlTemplate ?? '';
        if (tooltipHtml) {
            const firstParam = params[0];
            const firstValue = firstParam?.value;
            const fields = tooltipHtml.match(/\${(.*?)}/g);

            if (ctx.dataMode === 'tuple' && Array.isArray(firstValue)) {
                // Tuple mode (stacked bars): map dimension names to array indices
                // When stacked, the tuple only contains [categoryValue, numericValue] for each series,
                // so fields not in the current series won't be in dimensionNames.
                // Fall back to looking up the value from the original rows using the x-axis value.
                const xAxisIndex = ctx.flipAxes ? 1 : 0;
                const xAxisValue = firstValue[xAxisIndex];
                // Get all rows matching the x-axis value (there may be multiple due to pivoting)
                const matchingRows =
                    rows && xFieldId
                        ? rows.filter(
                              (row) =>
                                  extractCellValue(row[xFieldId]) ===
                                  xAxisValue,
                          )
                        : [];

                fields?.forEach((field) => {
                    const ref = field.slice(2, -1);
                    const dimensionIndex =
                        firstParam.dimensionNames?.indexOf(ref);

                    let val: unknown;
                    let formatKey = ref;
                    if (dimensionIndex !== undefined && dimensionIndex >= 0) {
                        val = unwrapValue(firstValue[dimensionIndex]);
                    } else {
                        // Fallback: search through matching rows
                        // Try direct lookup first, then translated pivot ref for SQL pivot support
                        const translatedKey = translatePivotRef(
                            ref,
                            pivotValuesColumnsMap,
                        );
                        const keysToTry = [ref];
                        if (translatedKey) keysToTry.push(translatedKey);

                        // Also check if ref is a simple metric name that has been pivoted
                        // Also resolves hidden series via hiddenSeriesPivotRefs
                        const pivotColumnFromSeries =
                            findPivotColumnFromSeriesRef(
                                ref,
                                params,
                                series,
                                pivotValuesColumnsMap,
                                hiddenSeriesPivotRefs,
                            );

                        if (pivotColumnFromSeries)
                            keysToTry.push(pivotColumnFromSeries);

                        for (const row of matchingRows) {
                            for (const key of keysToTry) {
                                const cellValue = extractCellValue(row[key]);
                                if (cellValue !== undefined) {
                                    val = cellValue;
                                    formatKey = key;
                                    break;
                                }
                            }
                            if (val !== undefined) break;
                        }
                    }

                    if (val !== undefined) {
                        const formatted = getFormattedValue(
                            val,
                            formatKey,
                            itemsMap,
                            undefined,
                            pivotValuesColumnsMap,
                            parameters,
                            timezone,
                            displayTimezone,
                        );
                        tooltipHtml = tooltipHtml.replace(field, formatted);
                    } else {
                        tooltipHtml = tooltipHtml.replace(field, '');
                    }
                });
            } else if (
                ctx.dataMode === 'dataset' &&
                firstValue &&
                typeof firstValue === 'object'
            ) {
                // Dataset mode: direct property access
                fields?.forEach((field) => {
                    const ref = field.slice(2, -1);
                    let val = unwrapValue(
                        firstValue[ref as keyof typeof firstValue],
                    );
                    let formatKey = ref;
                    // Fallback: try translated pivot ref for SQL pivot support
                    if (val === undefined) {
                        const translatedKey = translatePivotRef(
                            ref,
                            pivotValuesColumnsMap,
                        );
                        if (translatedKey) {
                            val = unwrapValue(
                                firstValue[
                                    translatedKey as keyof typeof firstValue
                                ],
                            );
                            if (val !== undefined) {
                                formatKey = translatedKey;
                            }
                        }
                    }
                    // Fallback: check if ref is a simple metric name that has been pivoted
                    // Also resolves hidden series via hiddenSeriesPivotRefs
                    if (val === undefined) {
                        const pivotColumnFromSeries =
                            findPivotColumnFromSeriesRef(
                                ref,
                                params,
                                series,
                                pivotValuesColumnsMap,
                                hiddenSeriesPivotRefs,
                            );

                        if (pivotColumnFromSeries) {
                            val = unwrapValue(
                                firstValue[
                                    pivotColumnFromSeries as keyof typeof firstValue
                                ],
                            );
                            formatKey = pivotColumnFromSeries;
                        }
                    }

                    const formatted = getFormattedValue(
                        val,
                        formatKey,
                        itemsMap,
                        undefined,
                        pivotValuesColumnsMap,
                        parameters,
                        timezone,
                        displayTimezone,
                    );
                    tooltipHtml = tooltipHtml.replace(field, formatted);
                });
            } else {
                tooltipHtml = '';
            }
            tooltipHtml = sanitizeHtml(tooltipHtml);
        }

        // No data at this x and no custom template (e.g., gap row from
        // continuous-axis padding): suppress the tooltip entirely rather
        // than showing an empty header.
        if (!rowsHtml && !tooltipHtml) return '';

        const divider = getTooltipDivider();
        const dimensionId = params[0]?.dimensionNames?.[0];

        if (dimensionId !== undefined) {
            const field = itemsMap[dimensionId];
            if (isTableCalculation(field)) {
                const headerText = formatItemValue(
                    field,
                    header,
                    false,
                    parameters,
                );
                return `${formatTooltipHeader(
                    headerText,
                )}${divider}${tooltipHtml}${rowsHtml}`;
            }
            const hasFormat = isField(field)
                ? field.format !== undefined
                : false;
            if (hasFormat || isTimeBasedDimension(field)) {
                // Only re-format when we have a raw value; otherwise trust
                // `header` — re-parsing the already-formatted string breaks
                // tuple-mode time axes (returns "NaT").
                const firstParam = params[0];
                const data = firstParam?.data;
                const valueByDim =
                    data && typeof data === 'object' && !Array.isArray(data)
                        ? (data as Record<string, unknown>)[dimensionId]
                        : undefined;
                const rawHeaderValue = valueByDim ?? firstParam?.axisValue;

                const headerText =
                    rawHeaderValue !== undefined
                        ? getFormattedValue(
                              rawHeaderValue,
                              dimensionId,
                              itemsMap,
                              undefined,
                              pivotValuesColumnsMap,
                              parameters,
                              timezone,
                              displayTimezone,
                          )
                        : header;
                return `${formatTooltipHeader(
                    headerText,
                )}${divider}${tooltipHtml}${rowsHtml}`;
            }
        }

        return `${formatTooltipHeader(
            header,
        )}${divider}${tooltipHtml}${rowsHtml}`;
    };
