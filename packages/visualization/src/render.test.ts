import {
    CartesianSeriesType,
    ChartType,
    DimensionType,
    FieldType,
    FunnelChartDataInput,
    MetricType,
    StackType,
    type ChartConfig,
    type Metric,
} from '@lightdash/common';
import { describe, expect, test } from 'vitest';
import { type ChartData } from './chartData';
import {
    ordersColumnOrder,
    ordersData,
    ordersItemsMap,
    ordersPivotedData,
    ordersRawRows,
    palette,
} from './fixtures.mock';
import {
    buildChart,
    renderChart,
    resolveChart,
    type RenderedChart,
    type RenderOptions,
} from './render';
import { toResultRows } from './results';
import { DARK_VISUALIZATION_THEME, LIGHT_VISUALIZATION_THEME } from './theme';

const render = (
    chartConfig: ChartConfig,
    {
        data = ordersData,
        pivotColumns,
        ...options
    }: RenderOptions & { data?: ChartData; pivotColumns?: string[] } = {},
): RenderedChart =>
    renderChart(
        {
            chartConfig,
            pivotConfig: pivotColumns ? { columns: pivotColumns } : undefined,
            tableConfig: { columnOrder: ordersColumnOrder },
        },
        data,
        { colors: { palette }, ...options },
    );

const echartsOf = (rendered: RenderedChart) => {
    expect(rendered.kind).toBe('echarts');
    if (rendered.kind !== 'echarts') throw new Error('not an echarts chart');
    return rendered.option;
};

const cartesian: ChartConfig = {
    type: ChartType.CARTESIAN,
    config: {
        layout: { xField: 'orders_status', yField: ['orders_revenue'] },
        eChartsConfig: {},
    },
};

describe('renderChart', () => {
    test('cartesian: one bar series over the status axis', () => {
        const option = echartsOf(render(cartesian));
        expect(option.series).toHaveLength(1);
        expect(option.series).toMatchObject([
            { type: 'bar', color: palette[0] },
        ]);
        expect(option.dataset).toMatchObject({ source: expect.any(Array) });
    });

    test('cartesian grouped by a pivot: one series per channel, from the palette', () => {
        const option = echartsOf(
            render(cartesian, {
                data: ordersPivotedData,
                pivotColumns: ['orders_channel'],
            }),
        );
        const series = option.series as {
            color?: string;
            pivotReference?: { pivotValues?: { value: unknown }[] };
        }[];
        expect(
            series.map((s) => s.pivotReference?.pivotValues?.[0]?.value),
        ).toEqual(['web', 'store']);
        expect(series.map((s) => s.color)).toEqual([palette[0], palette[1]]);
        // The series are named by the channel through their dataset encoding,
        // which is what the legend shows.
        expect(JSON.stringify(option.series)).toContain('"web"');
        expect(JSON.stringify(option.series)).toContain('"store"');
    });

    test.each(
        [StackType.NORMAL, StackType.PERCENT].flatMap((stack) =>
            [false, true].flatMap((flipAxes) =>
                [
                    {
                        parameters: { measure: 'revenue' },
                        expected: '$1,500.50',
                        expectedRight: '118px',
                    },
                    {
                        parameters: { measure: 'count' },
                        expected: '1,501',
                        expectedRight: '90px',
                    },
                    {
                        parameters: undefined,
                        expected: '1,500.5',
                        expectedRight: '104px',
                    },
                ].map((scenario) => ({ ...scenario, stack, flipAxes })),
            ),
        ),
    )(
        'formats $stack totals with $parameters and flipAxes=$flipAxes',
        ({ stack, flipAxes, parameters, expected, expectedRight }) => {
            const option = echartsOf(
                render(
                    {
                        type: ChartType.CARTESIAN,
                        config: {
                            layout: {
                                xField: 'orders_status',
                                yField: ['orders_revenue'],
                                stack,
                                flipAxes,
                            },
                            eChartsConfig: {
                                series: [
                                    {
                                        type: CartesianSeriesType.BAR,
                                        encode: {
                                            xRef: { field: 'orders_status' },
                                            yRef: { field: 'orders_revenue' },
                                        },
                                        stackLabel: { show: true },
                                    },
                                ],
                                yAxis:
                                    stack === StackType.NORMAL
                                        ? [{ max: '1000' }]
                                        : undefined,
                            },
                        },
                    },
                    {
                        data: {
                            ...ordersPivotedData,
                            fields: {
                                ...ordersItemsMap,
                                orders_revenue: {
                                    ...(ordersItemsMap.orders_revenue as Metric),
                                    format: '${ld.parameters.measure=="revenue"?"$0,0.00":"0,0"}',
                                },
                            },
                        },
                        pivotColumns: ['orders_channel'],
                        parameters,
                    },
                ),
            );
            const series = option.series as {
                data?: unknown[][];
                label?: { formatter?: (params: { data: unknown }) => string };
            }[];
            const totalSeries = series.filter((s) =>
                s.data?.some((row) => row[2] === 1500.5),
            );
            expect(totalSeries).toHaveLength(
                stack === StackType.NORMAL ? 2 : 1,
            );
            totalSeries.forEach((s) => {
                const total = s.data?.find((row) => row[2] === 1500.5);
                expect(s.label?.formatter?.({ data: total })).toBe(expected);
            });
            if (stack === StackType.PERCENT && flipAxes) {
                expect(option.grid).toMatchObject({ right: expectedRight });
            }
        },
    );

    describe('cartesian: inverted value axis', () => {
        type BuiltSeries = {
            id?: string;
            type: string;
            label?: { position?: string };
            itemStyle?: { borderRadius?: number[] };
            data?: { itemStyle?: { borderRadius?: number[] } }[];
        };
        const seriesOf = (option: { series?: unknown }) =>
            option.series as BuiltSeries[];
        const axisOf = (option: object, axis: 'xAxis' | 'yAxis') =>
            (
                option as Record<
                    'xAxis' | 'yAxis',
                    { inverse?: boolean; axisLabel?: { margin?: number } }[]
                >
            )[axis];

        const bars = ({
            inverse,
            flipAxes = false,
            types = [CartesianSeriesType.BAR, CartesianSeriesType.BAR],
            yAxisIndexes = [0, 0],
        }: {
            inverse: (boolean | undefined)[];
            flipAxes?: boolean;
            types?: CartesianSeriesType[];
            yAxisIndexes?: number[];
        }): ChartConfig => ({
            type: ChartType.CARTESIAN,
            config: {
                layout: {
                    xField: 'orders_status',
                    yField: ['orders_revenue', 'orders_count'],
                    flipAxes,
                },
                eChartsConfig: {
                    yAxis: inverse.map((value) =>
                        value === undefined ? {} : { inverse: value },
                    ),
                    series: ['orders_revenue', 'orders_count'].map(
                        (field, index) => ({
                            type: types[index],
                            encode: {
                                xRef: { field: 'orders_status' },
                                yRef: { field },
                            },
                            yAxisIndex: yAxisIndexes[index],
                            label: {
                                show: true,
                                position: flipAxes ? 'right' : 'top',
                            },
                        }),
                    ),
                },
            },
        });

        const stacked = ({
            inverse,
            flipAxes = false,
            stack = StackType.NORMAL,
            max,
        }: {
            inverse: boolean;
            flipAxes?: boolean;
            stack?: StackType;
            max?: string;
        }) =>
            echartsOf(
                render(
                    {
                        type: ChartType.CARTESIAN,
                        config: {
                            layout: {
                                xField: 'orders_status',
                                yField: ['orders_revenue'],
                                stack,
                                flipAxes,
                            },
                            eChartsConfig: {
                                yAxis: [{ inverse, max }],
                                series: ['web', 'store'].map((channel) => ({
                                    type: CartesianSeriesType.BAR,
                                    encode: {
                                        xRef: { field: 'orders_status' },
                                        yRef: {
                                            field: 'orders_revenue',
                                            pivotValues: [
                                                {
                                                    field: 'orders_channel',
                                                    value: channel,
                                                },
                                            ],
                                        },
                                    },
                                    stack: 'orders_revenue',
                                    stackLabel: { show: true },
                                    label: {
                                        show: true,
                                        position: flipAxes ? 'right' : 'top',
                                    },
                                })),
                            },
                        },
                    },
                    {
                        data: ordersPivotedData,
                        pivotColumns: ['orders_channel'],
                    },
                ),
            );

        test.each([
            { flipAxes: false, radius: [4, 4, 0, 0], position: 'top' },
            { flipAxes: true, radius: [0, 4, 4, 0], position: 'right' },
        ])(
            'unstacked bars stay standing on the category axis (flipAxes: $flipAxes)',
            ({ flipAxes, radius, position }) => {
                const option = echartsOf(
                    render(bars({ inverse: [true], flipAxes })),
                );
                const [valueAxis] = axisOf(
                    option,
                    flipAxes ? 'xAxis' : 'yAxis',
                ) as { inverse?: boolean; min?: number; max?: number }[];
                const [categoryAxis] = axisOf(
                    option,
                    flipAxes ? 'yAxis' : 'xAxis',
                ) as { axisLine?: { onZero?: boolean } }[];

                // The scale reads in reverse, and bars are drawn from its
                // maximum: the end the category axis is on.
                expect(valueAxis).toMatchObject({
                    inverse: true,
                    min: 0,
                    max: 1500,
                    startValue: 1500,
                });
                // The category axis line does not follow zero across the plot.
                expect(categoryAxis.axisLine?.onZero).toBe(false);
                // Bars still grow away from the category axis, so they keep
                // the corners and label positions of an upright chart.
                seriesOf(option).forEach((series) => {
                    expect(series.itemStyle?.borderRadius).toEqual(radius);
                    expect(series.label?.position).toBe(position);
                });
            },
        );

        test('only the inverted axis draws its bars from the maximum', () => {
            const option = echartsOf(
                render(bars({ inverse: [false, true], yAxisIndexes: [0, 1] })),
            );
            const [left, right] = axisOf(option, 'yAxis') as {
                inverse?: boolean;
                startValue?: number;
            }[];

            expect(left.inverse).toBe(false);
            expect(left).not.toHaveProperty('startValue');
            expect(right).toMatchObject({
                inverse: true,
                min: 0,
                max: 12,
                startValue: 12,
            });
        });

        test('an explicit axis range is kept as the reversed range', () => {
            const chart = bars({ inverse: [true] });
            if (chart.type !== ChartType.CARTESIAN || !chart.config) {
                throw new Error('expected a cartesian chart');
            }
            chart.config.eChartsConfig.yAxis = [
                { inverse: true, min: '100', max: '2000' },
            ];
            const [valueAxis] = axisOf(echartsOf(render(chart)), 'yAxis');

            expect(valueAxis).toMatchObject({
                min: 100,
                max: 2000,
                startValue: 2000,
            });
        });

        test('a line chart keeps its category axis line in place', () => {
            const option = echartsOf(
                render(
                    bars({
                        inverse: [true],
                        types: [
                            CartesianSeriesType.LINE,
                            CartesianSeriesType.LINE,
                        ],
                    }),
                ),
            );
            const [categoryAxis] = axisOf(option, 'xAxis') as {
                axisLine?: { onZero?: boolean };
            }[];
            const [valueAxis] = axisOf(option, 'yAxis');

            expect(categoryAxis.axisLine?.onZero).toBe(false);
            // Lines need no baseline: the value axis keeps its automatic range.
            expect(valueAxis.inverse).toBe(true);
            expect(valueAxis).not.toHaveProperty('startValue');
            seriesOf(option).forEach((series) => {
                expect(series.label?.position).toBe('top');
            });
        });

        test('a lone area fills down to the category axis', () => {
            const area = bars({
                inverse: [true],
                types: [CartesianSeriesType.LINE, CartesianSeriesType.LINE],
            });
            if (area.type !== ChartType.CARTESIAN || !area.config) {
                throw new Error('expected a cartesian chart');
            }
            area.config.eChartsConfig.series = [
                { ...area.config.eChartsConfig.series![0], areaStyle: {} },
            ];
            const upright = structuredClone(area);
            upright.config!.eChartsConfig.yAxis = [];
            const areaStyleOf = (chart: ChartConfig) =>
                (
                    echartsOf(render(chart)).series as {
                        areaStyle?: { origin?: string };
                    }[]
                )[0].areaStyle;

            expect(areaStyleOf(area)).toEqual({ origin: 'end' });
            expect(areaStyleOf(upright)).toEqual({});
        });

        test.each([
            {
                flipAxes: false,
                segment: 'insideBottom',
                end: 'bottom',
                radius: [0, 0, 4, 4],
            },
            {
                flipAxes: true,
                segment: 'insideLeft',
                end: 'left',
                radius: [4, 0, 0, 4],
            },
        ])(
            'stacked bars hang from zero, rounded and labelled at their far end (flipAxes: $flipAxes)',
            ({ flipAxes, segment, end, radius }) => {
                const option = stacked({ inverse: true, flipAxes });
                const [web, store, total] = seriesOf(option);
                // A stack has to start at zero, so it hangs from the far edge;
                // the category axis line still stays where it was.
                expect(
                    axisOf(option, flipAxes ? 'xAxis' : 'yAxis')[0],
                ).not.toHaveProperty('startValue');
                expect(
                    (
                        axisOf(option, flipAxes ? 'yAxis' : 'xAxis') as {
                            axisLine?: { onZero?: boolean };
                        }[]
                    )[0].axisLine?.onZero,
                ).toBe(false);

                expect(web.label?.position).toBe(segment);
                expect(store.label?.position).toBe(end);
                expect(total.id).toBe('stack-total-orders_revenue');
                expect(total.label?.position).toBe(end);
                // "completed" ends in the store segment, "shipped" (no store
                // revenue) in the web one.
                expect(
                    web.data?.map((item) => item.itemStyle?.borderRadius),
                ).toEqual([undefined, radius]);
                expect(
                    store.data?.map((item) => item.itemStyle?.borderRadius),
                ).toEqual([radius, undefined]);
            },
        );

        test('a total clamped to the axis max stays inside the plot', () => {
            const clamped = (inverse: boolean) =>
                seriesOf(stacked({ inverse, max: '1000' })).find(
                    (series) =>
                        series.id === 'stack-total-clamped-orders_revenue',
                );

            expect(clamped(false)?.label?.position).toBe('bottom');
            expect(clamped(true)?.label?.position).toBe('top');
        });

        test.each([false, true])(
            '100% stack totals pad the category axis, not the far edge (flipAxes: %s)',
            (flipAxes) => {
                const options = [false, true].map((inverse) =>
                    stacked({ inverse, flipAxes, stack: StackType.PERCENT }),
                );
                const [uprightGrid, invertedGrid] = options.map(
                    (option) => option.grid as { top: string; right: string },
                );
                const side = flipAxes ? 'right' : 'top';
                const categoryAxis = flipAxes ? 'yAxis' : 'xAxis';
                const [uprightMargin, invertedMargin] = options.map(
                    (option) =>
                        axisOf(option, categoryAxis)[0].axisLabel?.margin ?? 0,
                );

                expect(parseInt(invertedGrid[side], 10)).toBeLessThan(
                    parseInt(uprightGrid[side], 10),
                );
                expect(invertedMargin).toBeGreaterThan(uprightMargin);
            },
        );

        test.each([false, true])(
            'an axis that is not inverted draws as it did (flipAxes: %s)',
            (flipAxes) => {
                const optionOf = (inverse: boolean | undefined) =>
                    JSON.stringify(
                        echartsOf(
                            render(bars({ inverse: [inverse], flipAxes })),
                        ),
                    );

                expect(optionOf(false)).toBe(optionOf(undefined));
                expect(optionOf(true)).not.toBe(optionOf(undefined));
                expect(optionOf(undefined)).not.toContain('startValue');
                expect(optionOf(undefined)).not.toContain('onZero');
            },
        );
    });

    test('pie: one slice per status', () => {
        const option = echartsOf(
            render({
                type: ChartType.PIE,
                config: {
                    groupFieldIds: ['orders_status'],
                    metricId: 'orders_revenue',
                },
            }),
        );
        const [series] = option.series as { data: unknown[] }[];
        expect(series.data).toHaveLength(2);
    });

    test('funnel: one step per status, rows of the same status merged', () => {
        const option = echartsOf(
            render({
                type: ChartType.FUNNEL,
                config: {
                    fieldId: 'orders_revenue',
                    dataInput: FunnelChartDataInput.ROW,
                },
            }),
        );
        const [series] = option.series as { data: unknown[] }[];
        expect(series.data).toHaveLength(2);
    });

    test('treemap: grouped by status, sized by revenue', () => {
        const option = echartsOf(
            render({
                type: ChartType.TREEMAP,
                config: {
                    groupFieldIds: ['orders_status'],
                    sizeMetricId: 'orders_revenue',
                },
            }),
        );
        const [series] = option.series as { data: unknown[] }[];
        expect(series.data).toHaveLength(2);
    });

    test('gauge: sized to the box it renders in', () => {
        const small = echartsOf(
            render(
                {
                    type: ChartType.GAUGE,
                    config: {
                        selectedField: 'orders_revenue',
                        min: 0,
                        max: 5000,
                    },
                },
                { size: { width: 200, height: 150 } },
            ),
        );
        const large = echartsOf(
            render(
                {
                    type: ChartType.GAUGE,
                    config: {
                        selectedField: 'orders_revenue',
                        min: 0,
                        max: 5000,
                    },
                },
                { size: { width: 1000, height: 1000 } },
            ),
        );
        expect(JSON.stringify(small)).not.toEqual(JSON.stringify(large));
    });

    test('sankey: status flows into channel', () => {
        const option = echartsOf(
            render({
                type: ChartType.SANKEY,
                config: {
                    sourceFieldId: 'orders_status',
                    targetFieldId: 'orders_channel',
                    metricFieldId: 'orders_revenue',
                },
            }),
        );
        const [series] = option.series as { links: unknown[] }[];
        expect(series.links).toHaveLength(3);
    });

    test('big number: the first row, formatted by its field', () => {
        const rendered = render({
            type: ChartType.BIG_NUMBER,
            config: { selectedField: 'orders_revenue' },
        });
        expect(rendered).toMatchObject({
            kind: 'bigNumber',
            model: { value: '$1,200.50' },
        });
    });

    test('table: one column per selected field, in order', () => {
        const rendered = render({ type: ChartType.TABLE, config: {} });
        expect(rendered.kind).toBe('table');
        if (rendered.kind !== 'table') return;
        expect(rendered.model.columns.map((column) => column.id)).toEqual(
            ordersColumnOrder,
        );
        expect(rendered.model.rows).toHaveLength(3);
    });

    test('custom: the spec and the raw values', () => {
        const rendered = render({
            type: ChartType.CUSTOM,
            config: { spec: { mark: 'bar' } },
        });
        expect(rendered).toMatchObject({
            kind: 'custom',
            spec: { mark: 'bar' },
        });
        if (rendered.kind !== 'custom') return;
        expect(rendered.data.series).toHaveLength(3);
    });

    test('maps are not drawn here', () => {
        expect(render({ type: ChartType.MAP, config: {} })).toMatchObject({
            kind: 'unsupported',
            chartType: ChartType.MAP,
        });
    });

    test('no rows means nothing to draw, and says so', () => {
        expect(
            render(cartesian, { data: { ...ordersData, rows: [] } }),
        ).toMatchObject({
            kind: 'empty',
            chartType: ChartType.CARTESIAN,
            reason: 'noRows',
        });
    });

    test('a pivoted chart without pivot details says what it needs', () => {
        expect(
            render(cartesian, { pivotColumns: ['orders_channel'] }),
        ).toMatchObject({ kind: 'empty', reason: 'needsPivotDetails' });
    });

    test('a pivoted table without the pivot table says what it needs', () => {
        expect(
            render(
                { type: ChartType.TABLE, config: {} },
                { data: ordersPivotedData, pivotColumns: ['orders_channel'] },
            ),
        ).toMatchObject({ kind: 'empty', reason: 'needsPivotTable' });
    });

    test('the saved legend selection hides series, unless overridden', () => {
        const hidden: ChartConfig = {
            type: ChartType.CARTESIAN,
            config: {
                layout: { xField: 'orders_status', yField: ['orders_revenue'] },
                eChartsConfig: { legend: { selected: { Revenue: false } } },
            },
        };
        const legendOf = (rendered: RenderedChart) =>
            (echartsOf(rendered).legend as { selected?: object }).selected;
        expect(legendOf(render(hidden))).toEqual({ Revenue: false });
        expect(
            legendOf(render(hidden, { legendSelection: { Revenue: true } })),
        ).toEqual({ Revenue: true });
    });

    test('renderChart is resolveChart then buildChart', () => {
        const chart = {
            chartConfig: cartesian,
            tableConfig: { columnOrder: ordersColumnOrder },
        };
        const options = { colors: { palette } };
        const resolved = resolveChart(chart, ordersData, options);
        expect(resolved.chartType).toBe(ChartType.CARTESIAN);
        expect(JSON.stringify(buildChart(resolved, ordersData, options))).toBe(
            JSON.stringify(renderChart(chart, ordersData, options)),
        );
    });

    test('colour assignments come back as plain data, and carry over', () => {
        const pie: ChartConfig = {
            type: ChartType.PIE,
            config: {
                groupFieldIds: ['orders_status'],
                metricId: 'orders_revenue',
            },
        };
        const first = render(pie);
        expect(JSON.parse(JSON.stringify(first.colorAssignments))).toEqual(
            first.colorAssignments,
        );
        const again = render(pie, {
            colors: { palette, assignments: first.colorAssignments },
        });
        expect(again.colorAssignments).toEqual(first.colorAssignments);
    });

    test('fields need only a type, a label and a format', () => {
        const option = echartsOf(
            render(cartesian, {
                data: {
                    rows: ordersData.rows,
                    fields: {
                        orders_status: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                            label: 'Status',
                        },
                        orders_revenue: {
                            fieldType: FieldType.METRIC,
                            type: MetricType.SUM,
                            label: 'Revenue',
                            format: 'usd',
                        },
                    },
                },
            }),
        );
        expect(option.series).toHaveLength(1);
    });

    test('options carry plain colours, with no CSS variables', () => {
        for (const chartConfig of [
            cartesian,
            {
                type: ChartType.PIE,
                config: {
                    groupFieldIds: ['orders_status'],
                    metricId: 'orders_revenue',
                },
            } as ChartConfig,
        ]) {
            const option = echartsOf(
                render(chartConfig, { theme: DARK_VISUALIZATION_THEME }),
            );
            expect(JSON.stringify(option)).not.toContain('var(--');
        }
    });

    test('the dark theme colors the option', () => {
        const light = JSON.stringify(
            echartsOf(render(cartesian, { theme: LIGHT_VISUALIZATION_THEME })),
        );
        const dark = JSON.stringify(
            echartsOf(render(cartesian, { theme: DARK_VISUALIZATION_THEME })),
        );
        expect(dark).toContain(DARK_VISUALIZATION_THEME.background);
        expect(light).not.toContain(DARK_VISUALIZATION_THEME.background);
    });

    test('raw rows from any query source render through toResultRows', () => {
        const option = echartsOf(
            render(cartesian, {
                data: {
                    ...ordersData,
                    rows: toResultRows(ordersRawRows, ordersItemsMap),
                },
            }),
        );
        expect(option.series).toHaveLength(1);
        // The dataset carries raw values; the formatted ones drive labels and tooltips.
        expect(option.dataset).toMatchObject({
            source: [
                expect.objectContaining({
                    orders_status: 'completed',
                    orders_revenue: 1200.5,
                }),
                expect.anything(),
                expect.anything(),
            ],
        });
    });
});
