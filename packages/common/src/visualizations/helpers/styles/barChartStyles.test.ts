import { CartesianSeriesType } from '../../../types/savedCharts';
import { type EChartsSeries } from '../../types';
import {
    applyRoundedCornersToStackData,
    getBarBorderRadius,
} from './barChartStyles';

const makeRow = (date: string, value: number): Record<string, unknown> => ({
    date_month: date,
    count: value,
});

const makeStackedBarSeries = (
    overrides?: Partial<EChartsSeries>,
): EChartsSeries => ({
    type: CartesianSeriesType.BAR,
    stack: 'stack-all-series',
    encode: {
        x: 'date_month',
        y: 'count',
        tooltip: [],
        seriesName: 'count',
    },
    dimensions: [
        { name: 'date_month', displayName: 'Month' },
        { name: 'count', displayName: 'Count' },
    ],
    ...overrides,
});

describe('applyRoundedCornersToStackData', () => {
    test('builds tuples directly from canonical flat dataset values', () => {
        // Caller passes the canonicalized dataset (post-padding), so DST-drifted
        // input rows arrive already normalized to the axis labels.
        const dataset = [
            makeRow('2024-01-01T05:00:00Z', 1),
            makeRow('2024-11-01T05:00:00Z', 11),
            makeRow('2024-12-01T05:00:00Z', 12),
        ];

        const [out] = applyRoundedCornersToStackData(
            [makeStackedBarSeries()],
            dataset,
        );

        const tuples = (out.data as { value: unknown[] }[]).map((d) => d.value);
        expect(tuples[0][0]).toBe('2024-01-01T05:00:00Z');
        expect(tuples[1][0]).toBe('2024-11-01T05:00:00Z');
        expect(tuples[2][0]).toBe('2024-12-01T05:00:00Z');
        expect(tuples[0][1]).toBe(1);
        expect(tuples[1][1]).toBe(11);
        expect(tuples[2][1]).toBe(12);
    });

    test('marks the visible top of each stack with borderRadius', () => {
        const dataset = [
            { date_month: '2024-01-01', count: 5, count_b: 7 },
            { date_month: '2024-02-01', count: 3, count_b: 7 },
        ];
        const a = makeStackedBarSeries({ name: 'a' });
        const b = makeStackedBarSeries({
            name: 'b',
            encode: {
                x: 'date_month',
                y: 'count_b',
                tooltip: [],
                seriesName: 'count_b',
            },
        });

        const result = applyRoundedCornersToStackData([a, b], dataset);

        // b is at the visible end (last in the stack group), so its tuples get
        // a borderRadius itemStyle; a's tuples don't.
        const aData = result[0].data as Array<{
            value: unknown[];
            itemStyle?: unknown;
        }>;
        const bData = result[1].data as Array<{
            value: unknown[];
            itemStyle?: unknown;
        }>;
        expect(aData.every((d) => d.itemStyle === undefined)).toBe(true);
        expect(bData.every((d) => d.itemStyle !== undefined)).toBe(true);
    });

    test('skips non-bar series', () => {
        const lineSeries: EChartsSeries = {
            ...makeStackedBarSeries(),
            type: CartesianSeriesType.LINE,
        };
        const dataset = [makeRow('2024-01-01', 1)];

        const result = applyRoundedCornersToStackData([lineSeries], dataset);

        // No mutation: the line series passes through unchanged.
        expect(result[0]).toEqual(lineSeries);
    });

    describe('inverted value axis', () => {
        const dataset = [
            { category: 'A', up: 5, down: -3 },
            { category: 'B', up: 2, down: -4 },
        ];
        const stacked = (
            field: string,
            overrides?: Partial<EChartsSeries>,
        ): EChartsSeries =>
            makeStackedBarSeries({
                name: field,
                encode: {
                    x: 'category',
                    y: field,
                    tooltip: [],
                    seriesName: field,
                },
                ...overrides,
            });
        const flipped = (
            field: string,
            overrides?: Partial<EChartsSeries>,
        ): EChartsSeries =>
            makeStackedBarSeries({
                name: field,
                encode: {
                    x: field,
                    y: 'category',
                    tooltip: [],
                    seriesName: field,
                },
                ...overrides,
            });
        const radiusOf = (series: EChartsSeries) =>
            (series.data as { itemStyle?: { borderRadius?: number[] } }[]).map(
                (item) => item.itemStyle?.borderRadius,
            );

        test('rounds the bottom of positive ends and the top of negative ends', () => {
            const [up, down] = applyRoundedCornersToStackData(
                [stacked('up'), stacked('down')],
                dataset,
                { invertedValueAxes: [true] },
            );

            expect(radiusOf(up)).toEqual([
                [0, 0, 4, 4],
                [0, 0, 4, 4],
            ]);
            expect(radiusOf(down)).toEqual([
                [4, 4, 0, 0],
                [4, 4, 0, 0],
            ]);
        });

        test('rounds the left of positive ends on horizontal charts', () => {
            const [up, down] = applyRoundedCornersToStackData(
                [
                    flipped('up', { xAxisIndex: 0 }),
                    flipped('down', { xAxisIndex: 0 }),
                ],
                dataset,
                { isHorizontal: true, invertedValueAxes: [true] },
            );

            expect(radiusOf(up)).toEqual([
                [4, 0, 0, 4],
                [4, 0, 0, 4],
            ]);
            expect(radiusOf(down)).toEqual([
                [0, 4, 4, 0],
                [0, 4, 4, 0],
            ]);
        });

        test('only mirrors series on the inverted axis', () => {
            const [left, right] = applyRoundedCornersToStackData(
                [
                    stacked('up', { stack: 'left', yAxisIndex: 0 }),
                    stacked('up', { stack: 'right', yAxisIndex: 1 }),
                ],
                dataset,
                { invertedValueAxes: [false, true] },
            );

            expect(radiusOf(left)[0]).toEqual([4, 4, 0, 0]);
            expect(radiusOf(right)[0]).toEqual([0, 0, 4, 4]);
        });

        test('leaves the corners as they were when no axis is inverted', () => {
            const series = [stacked('up'), stacked('down')];

            expect(
                applyRoundedCornersToStackData(series, dataset, {
                    invertedValueAxes: [false, false],
                }),
            ).toEqual(applyRoundedCornersToStackData(series, dataset));
        });
    });
});

describe('getBarBorderRadius', () => {
    test.each([
        { isHorizontal: false, inverted: false, expected: [4, 4, 0, 0] },
        { isHorizontal: true, inverted: false, expected: [0, 4, 4, 0] },
        { isHorizontal: false, inverted: true, expected: [0, 0, 4, 4] },
        { isHorizontal: true, inverted: true, expected: [4, 0, 0, 4] },
    ])(
        'rounds the far end of the bar (horizontal: $isHorizontal, inverted: $inverted)',
        ({ isHorizontal, inverted, expected }) => {
            expect(getBarBorderRadius(isHorizontal, true, 4, inverted)).toEqual(
                expected,
            );
        },
    );

    test('defaults to an un-inverted value axis', () => {
        expect(getBarBorderRadius(false, true, 4)).toEqual([4, 4, 0, 0]);
        expect(getBarBorderRadius(true, true, 4)).toEqual([0, 4, 4, 0]);
    });

    test('leaves segments inside a stack square', () => {
        expect(getBarBorderRadius(false, false, 4, true)).toBe(0);
    });
});
