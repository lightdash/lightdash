import {
    CartesianSeriesType,
    getReadableColor,
    getReferenceLineStyle,
    hashFieldReference,
    hasPeriodOverPeriodGeneratedMetricMetadata,
    isDimension,
    mixColors,
    type EChartsSeries,
    type ItemsMap,
    type TrendLine,
    type TrendLineFit,
} from '@lightdash/common';
import dayjs from 'dayjs';
import utcPlugin from 'dayjs/plugin/utc';
import { type VisualizationTheme } from '../theme';
import {
    getIncompletePeriodRowIndexes,
    isIncompletePeriodEligible,
} from './incompletePeriod';

dayjs.extend(utcPlugin);

// Above the series band (2-3) and below reference lines (5)
const TREND_LINE_Z = 4;

type Point = { x: number; y: number };

type LinearFit = {
    predict: (x: number) => number;
    slope: number;
};

/** Least squares fit. Null with fewer than two points or no spread in x. */
export const fitLinearRegression = (points: Point[]): LinearFit | null => {
    if (points.length < 2) return null;
    // Centred on the means, so epoch milliseconds keep their precision
    const meanX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const meanY = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    let sxx = 0;
    let sxy = 0;
    points.forEach(({ x, y }) => {
        sxx += (x - meanX) ** 2;
        sxy += (x - meanX) * (y - meanY);
    });
    if (sxx === 0) return null;
    const slope = sxy / sxx;
    return {
        predict: (x) => meanY + slope * (x - meanX),
        slope,
    };
};

const toFiniteNumber = (value: unknown): number | undefined => {
    if (value === null || value === undefined || value === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
};

const toEpochMs = (value: unknown): number | undefined => {
    if (
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        !(value instanceof Date)
    ) {
        return undefined;
    }
    const ms = dayjs.utc(value).valueOf();
    return Number.isFinite(ms) ? ms : undefined;
};

type TrendLineXScale = TrendLineFit['xScale'];

/** Where each distinct x sits: real time, real number, or place in the order drawn. */
const buildXPositions = (
    rows: Record<string, unknown>[],
    xKey: string,
    xScale: TrendLineXScale,
): Map<unknown, number> => {
    const positions = new Map<unknown, number>();
    rows.forEach((row) => {
        const value = row[xKey];
        if (positions.has(value)) return;
        if (xScale === 'category') {
            positions.set(value, positions.size);
            return;
        }
        const position =
            xScale === 'time' ? toEpochMs(value) : toFiniteNumber(value);
        if (position !== undefined) positions.set(value, position);
    });
    return positions;
};

type TrendTarget = {
    /** Gives the line its axis, color and legend entry */
    host: EChartsSeries;
    /** One series, or every series of a stack */
    members: EChartsSeries[];
};

const getTrendTargets = (
    fieldRef: TrendLine['fieldRef'],
    series: EChartsSeries[],
    getStack: (serie: EChartsSeries) => string | undefined,
): TrendTarget[] => {
    const matches = series.filter((serie) => {
        const ref = serie.pivotReference ?? serie.encode?.yRef;
        if (!ref) return false;
        return fieldRef.pivotValues
            ? hashFieldReference(ref) === hashFieldReference(fieldRef)
            : ref.field === fieldRef.field;
    });
    const seenStacks = new Set<string>();
    return matches.flatMap((host) => {
        const stack = getStack(host);
        if (stack === undefined) return [{ host, members: [host] }];
        if (seenStacks.has(stack)) return [];
        seenStacks.add(stack);
        const members = series.filter(
            (serie) => serie.encode && getStack(serie) === stack,
        );
        return [{ host: members[members.length - 1] ?? host, members }];
    });
};

/**
 * Silent line series for the chart's trend lines, fitted to the rows being
 * drawn. They are named after the series they follow, so a legend toggle hides
 * both, and they stay out of the tooltip and the legend.
 */
export const getTrendLineSeries = ({
    trendLines,
    series,
    rows,
    xField,
    xScale,
    flipAxes,
    getStack,
    legendSelected,
    getSeriesName,
    itemsMap,
    theme,
    timezone,
    now,
}: {
    trendLines: TrendLine[];
    series: EChartsSeries[];
    rows: Record<string, unknown>[];
    xField: ItemsMap[string] | undefined;
    xScale: TrendLineXScale;
    flipAxes: boolean;
    getStack: (serie: EChartsSeries) => string | undefined;
    legendSelected: Record<string, boolean> | undefined;
    getSeriesName: (serie: EChartsSeries) => string | undefined;
    itemsMap: ItemsMap;
    theme: VisualizationTheme;
    timezone: string | undefined;
    now: Date;
}): EChartsSeries[] => {
    const xSlot = flipAxes ? 'y' : 'x';
    const ySlot = flipAxes ? 'x' : 'y';
    const visibleSeries = series.filter(
        (serie) => legendSelected?.[getSeriesName(serie) ?? ''] !== false,
    );
    const xKey = visibleSeries.find((s) => s.encode)?.encode?.[xSlot];
    if (!xKey) return [];

    const positions = buildXPositions(rows, xKey, xScale);
    // The unfinished period is still filling up, so it would drag the fit
    const incompleteIndexes =
        isIncompletePeriodEligible(xField) && isDimension(xField)
            ? getIncompletePeriodRowIndexes({
                  rows,
                  xKey,
                  field: xField,
                  timezone,
                  now,
              })
            : new Set<number>();

    return trendLines.flatMap((trendLine) =>
        getTrendTargets(
            trendLine.fieldRef,
            visibleSeries,
            getStack,
        ).flatMap<EChartsSeries>(({ host, members }) => {
            const yKeys = members.flatMap((serie) =>
                serie.encode ? [serie.encode[ySlot]] : [],
            );
            const hostFieldId = (host.pivotReference ?? host.encode?.yRef)
                ?.field;
            // Previous-period values cover complete periods
            const skipsIncomplete = !(
                hostFieldId &&
                hasPeriodOverPeriodGeneratedMetricMetadata(
                    itemsMap[hostFieldId],
                )
            );
            const points = rows.flatMap<Point>((row, index) => {
                if (skipsIncomplete && incompleteIndexes.has(index)) return [];
                const x = positions.get(row[xKey]);
                const values = yKeys.flatMap(
                    (key) => toFiniteNumber(row[key]) ?? [],
                );
                if (x === undefined || values.length === 0) return [];
                return [{ x, y: values.reduce((sum, v) => sum + v, 0) }];
            });
            const fit = fitLinearRegression(points);
            if (!fit) return [];
            const { predict, slope } = fit;

            // A line below zero for values that never are would stretch the axis
            const neverNegative = points.every(({ y }) => y >= 0);
            const neverPositive = points.every(({ y }) => y <= 0);
            const firstX = points.reduce(
                (min, { x }) => Math.min(min, x),
                Infinity,
            );
            const line = [...positions]
                .sort(([, a], [, b]) => a - b)
                .filter(([, x]) => x >= firstX)
                .map(([rawX, x]) => ({ rawX, y: predict(x) }))
                .filter(
                    ({ y }) =>
                        !(neverNegative && y < 0) && !(neverPositive && y > 0),
                );
            if (line.length < 2) return [];

            const labelPosition = trendLine.labelPosition ?? 'end';
            const labelIndex = {
                start: 0,
                middle: Math.floor((line.length - 1) / 2),
                end: line.length - 1,
            }[labelPosition];
            // On the side the line slopes away from, so it never crosses its label
            const isFalling = line[line.length - 1].y < line[0].y;
            const labelSide = (
                {
                    start: flipAxes || !isFalling ? 'bottom' : 'top',
                    middle: flipAxes ? 'right' : 'top',
                    end: !flipAxes && isFalling ? 'bottom' : 'top',
                } as const
            )[labelPosition];
            const isFilled =
                host.type === CartesianSeriesType.BAR || !!host.areaStyle;
            // A stack total belongs to no single series, so it stays neutral
            const hostColor =
                members.length > 1
                    ? theme.foreground
                    : (host.color ?? theme.foreground);
            const color = trendLine.color
                ? getReadableColor(trendLine.color, theme.background)
                : // The series color alone disappears against its own fill
                  isFilled
                  ? mixColors(hostColor, theme.foreground, 0.5)
                  : hostColor;

            return [
                {
                    id: `trend-line-${trendLine.uuid}-${yKeys[0]}`,
                    type: CartesianSeriesType.LINE,
                    name: getSeriesName(host),
                    color,
                    xAxisIndex: host.xAxisIndex,
                    yAxisIndex: host.yAxisIndex,
                    data: line.map(({ rawX, y }) =>
                        flipAxes ? [y, rawX] : [rawX, y],
                    ),
                    silent: true,
                    tooltip: { show: false },
                    // Only the labelled point gets an element: one per point is
                    // slow to draw
                    showSymbol: !!trendLine.name,
                    symbol: (_value, { dataIndex }) =>
                        dataIndex === labelIndex ? 'circle' : 'none',
                    symbolSize: 0,
                    lineStyle: {
                        type: trendLine.lineType ?? 'dashed',
                        width: 1.5,
                        color,
                        // A chosen color already carries its own alpha
                        opacity: trendLine.color ? 1 : 0.5,
                    },
                    trendLineFit: {
                        uuid: trendLine.uuid,
                        fieldId: hostFieldId,
                        xScale,
                        slope,
                    },
                    ...(trendLine.name && {
                        label: {
                            ...getReferenceLineStyle(color, theme.background)
                                .label,
                            position: labelSide,
                            distance: 5,
                            align: flipAxes
                                ? 'left'
                                : (
                                      {
                                          start: 'left',
                                          middle: 'center',
                                          end: 'right',
                                      } as const
                                  )[labelPosition],
                            formatter: ({ dataIndex }) =>
                                dataIndex === labelIndex
                                    ? (trendLine.name ?? '')
                                    : '',
                        },
                    }),
                    z: TREND_LINE_Z,
                },
            ];
        }),
    );
};
