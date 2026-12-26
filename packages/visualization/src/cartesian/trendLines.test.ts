import {
    CartesianSeriesType,
    DimensionType,
    FieldType,
    TimeFrames,
    type Dimension,
    type EChartsSeries,
} from '@lightdash/common';
import * as echarts from 'echarts';
import { describe, expect, test } from 'vitest';
import { LIGHT_VISUALIZATION_THEME } from '../theme';
import { fitLinearRegression, getTrendLineSeries } from './trendLines';

const X = 'orders_created_month';
const monthDimension = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.DATE,
    name: 'created_month',
    label: 'Created month',
    table: 'orders',
    tableLabel: 'Orders',
    sql: '',
    hidden: false,
    timeInterval: TimeFrames.MONTH,
} as Dimension;

const mkSeries = (
    key: string,
    overrides: Partial<EChartsSeries> = {},
): EChartsSeries => ({
    type: CartesianSeriesType.LINE,
    name: key,
    color: '#5b6cf0',
    yAxisIndex: 0,
    encode: {
        x: X,
        y: key,
        tooltip: [key],
        seriesName: key,
        yRef: { field: key },
    } as EChartsSeries['encode'],
    ...overrides,
});

type Args = Parameters<typeof getTrendLineSeries>[0];
const draw = (overrides: Partial<Args> = {}) =>
    getTrendLineSeries({
        trendLines: [{ uuid: 't1', fieldRef: { field: 'a' } }],
        series: [mkSeries('a')],
        rows: [],
        xField: undefined,
        xScale: 'category',
        flipAxes: false,
        getStack: (serie) => serie.stack,
        legendSelected: undefined,
        getSeriesName: (serie) => serie.name,
        itemsMap: {},
        theme: LIGHT_VISUALIZATION_THEME,
        timezone: undefined,
        now: new Date('2026-10-22T09:00:00Z'),
        ...overrides,
    });
const values = (serie: EChartsSeries | undefined) =>
    (serie?.data as [unknown, number][]).map(([, y]) => y);
const toRows = (ys: unknown[]) =>
    ys.map((a, index) => ({ [X]: `cat ${index}`, a }));

describe('fitLinearRegression', () => {
    test('matches a known answer', () => {
        // Anscombe's first set: y = 3.00 + 0.500x
        const xs = [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5];
        const ys = [
            8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68,
        ];
        const fit = fitLinearRegression(
            xs.map((x, index) => ({ x, y: ys[index] })),
        )!;
        expect(fit.predict(0)).toBeCloseTo(3.0001, 3);
        expect(fit.slope).toBeCloseTo(0.50009, 4);
    });

    test('keeps precision on epoch milliseconds', () => {
        const start = Date.UTC(2026, 0, 1);
        const { predict } = fitLinearRegression(
            [0, 1, 2].map((day) => ({ x: start + day * 864e5, y: day * 2 })),
        )!;
        expect(predict(start + 3 * 864e5)).toBeCloseTo(6, 9);
    });

    test('has no slope for a flat line', () => {
        const fit = fitLinearRegression([
            { x: 1, y: 5 },
            { x: 2, y: 5 },
        ])!;
        expect(fit.slope).toBe(0);
    });

    test('is null without two points or any spread in x', () => {
        expect(fitLinearRegression([])).toBeNull();
        expect(fitLinearRegression([{ x: 1, y: 1 }])).toBeNull();
        expect(
            fitLinearRegression([
                { x: 1, y: 1 },
                { x: 1, y: 5 },
            ]),
        ).toBeNull();
    });
});

describe('getTrendLineSeries', () => {
    test('skips empty values and still spans every category', () => {
        const [line] = draw({ rows: toRows([1, null, '', 'n/a', '5']) });
        const ys = values(line);
        expect(ys).toHaveLength(5);
        ys.forEach((y, index) => expect(y).toBeCloseTo(index + 1));
    });

    test('draws nothing for a single value', () => {
        expect(draw({ rows: toRows([1, null]) })).toEqual([]);
    });

    test('spaces dates by real time, not by position', () => {
        const [line] = draw({
            xScale: 'time',
            rows: [
                { [X]: '2026-01-01T00:00:00Z', a: 0 },
                { [X]: '2026-01-02T00:00:00Z', a: 1 },
                { [X]: '2026-01-11T00:00:00Z', a: 10 },
            ],
        });
        values(line).forEach((y, i) => expect(y).toBeCloseTo([0, 1, 10][i]));
    });

    test('leaves the unfinished period out of the fit', () => {
        const [line] = draw({
            xField: monthDimension,
            xScale: 'time',
            itemsMap: { [X]: monthDimension },
            rows: [
                { [X]: '2026-08-01T00:00:00Z', a: 10 },
                { [X]: '2026-09-01T00:00:00Z', a: 10 },
                { [X]: '2026-10-01T00:00:00Z', a: 1 },
            ],
        });
        expect(values(line)).toEqual([10, 10, 10]);
    });

    test('follows the total of the stack series left on in the legend', () => {
        const series = ['a', 'b', 'c'].map((key) =>
            mkSeries(key, { type: CartesianSeriesType.BAR, stack: 's' }),
        );
        const rows = [
            { [X]: 'one', a: 1, b: 1, c: 50 },
            { [X]: 'two', a: 2, b: 3, c: 50 },
        ];
        const lines = draw({ series, rows, legendSelected: { c: false } });
        expect(lines).toHaveLength(1);
        expect(values(lines[0])).toEqual([2, 5]);
    });

    test('draws one line per pivoted series, on its own axis and color', () => {
        const pivoted = ['x', 'y'].map((value, index) =>
            mkSeries(`a_${value}`, {
                color: ['#111111', '#222222'][index],
                yAxisIndex: index,
                pivotReference: {
                    field: 'a',
                    pivotValues: [{ field: 'p', value }],
                },
            }),
        );
        const rows = [
            { [X]: 'one', a_x: 1, a_y: 9 },
            { [X]: 'two', a_x: 2, a_y: 8 },
        ];
        const all = draw({ series: pivoted, rows });
        expect(all.map((l) => [l.name, l.color, l.yAxisIndex])).toEqual([
            ['a_x', '#111111', 0],
            ['a_y', '#222222', 1],
        ]);
        const one = draw({
            series: pivoted,
            rows,
            trendLines: [{ uuid: 't', fieldRef: pivoted[1].pivotReference! }],
        });
        expect(one.map((l) => l.name)).toEqual(['a_y']);
    });

    test('swaps the values for horizontal bars', () => {
        const series = [
            mkSeries('a', {
                encode: {
                    x: 'a',
                    y: X,
                    tooltip: ['a'],
                    seriesName: 'a',
                    yRef: { field: 'a' },
                } as EChartsSeries['encode'],
            }),
        ];
        const [line] = draw({ series, rows: toRows([1, 2]), flipAxes: true });
        expect(line.data).toEqual([
            [1, 'cat 0'],
            [2, 'cat 1'],
        ]);
    });

    test('stops at zero when the data never goes below it', () => {
        const [line] = draw({ rows: toRows([10, 1, 0, 0]) });
        expect(values(line).every((y) => y >= 0)).toBe(true);
    });

    test.each([
        ['start', 1],
        ['middle', 1],
        ['end', 1],
        [undefined, 0],
    ] as const)(
        'draws an element for the label only: %s',
        (position, drawn) => {
            const rows = toRows(Array.from({ length: 200 }, (_, i) => i));
            const series = draw({
                rows,
                trendLines: [
                    {
                        uuid: 't1',
                        fieldRef: { field: 'a' },
                        name: position && 'My trend',
                        labelPosition: position,
                    },
                ],
            });
            const chart = echarts.init(null, null, {
                renderer: 'svg',
                ssr: true,
                width: 800,
                height: 400,
            });
            chart.setOption({
                animation: false,
                xAxis: { type: 'category', data: rows.map((row) => row[X]) },
                yAxis: {},
                series: series as echarts.SeriesOption[],
            });
            const svg = chart.renderToSVGString();
            chart.dispose();
            expect(svg.split('My trend').length - 1).toBe(drawn);
            expect(series[0].showSymbol).toBe(drawn === 1);
        },
    );

    test('copes with very long results', () => {
        const ys = Array.from({ length: 200_000 }, (_, i) => i);
        expect(draw({ rows: toRows(ys) })).toHaveLength(1);
    });

    test('puts the label on the side the line slopes away from', () => {
        const trendLines = [
            { uuid: 't', fieldRef: { field: 'a' }, name: 'Trend' },
        ];
        const position = (ys: number[]) =>
            draw({ trendLines, rows: toRows(ys) })[0].label?.position;
        expect(position([1, 2])).toBe('top');
        expect(position([2, 1])).toBe('bottom');
    });
});
