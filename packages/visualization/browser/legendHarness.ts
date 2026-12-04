/**
 * Legend layout harness: a chart split into many series with long names,
 * drawn for each legend setting at three widths, so the specs can assert a
 * legend never sits on the plot, the axis labels or the axis title.
 * `?legend=<id>` draws one legend setting, `?series=<n>` sets the series count,
 * `?zoom=1` adds the data zoom slider.
 */
import {
    CartesianSeriesType,
    ChartType,
    VizAggregationOptions,
    type EchartsLegend,
} from '@lightdash/common';
import * as echarts from 'echarts';
import {
    ordersColumnOrder,
    ordersItemsMap,
    ordersMetricQuery,
} from '../src/fixtures.mock';
import {
    LIGHT_VISUALIZATION_THEME,
    renderChart,
    toResultRows,
    type ChartData,
} from '../src/index';

export const LEGENDS: Record<string, EchartsLegend | undefined> = {
    'default-top-scroll': undefined,
    'top-wrap': { type: 'plain' },
    'bottom-scroll': { type: 'scroll', bottom: '0px' },
    'bottom-wrap': { type: 'plain', bottom: '0px' },
    // No type saved: ECharts wraps
    'bottom-unset': { bottom: '0px' },
    'bottom-wrap-narrow': { type: 'plain', bottom: '0px', width: '300px' },
    'outside-right': { placement: 'outsideRight' },
};

export const SIZES = [
    { width: 900, height: 400 },
    { width: 640, height: 360 },
    { width: 360, height: 300 },
];

const PALETTE = [
    '#5470c6',
    '#fac858',
    '#91cc75',
    '#ee6666',
    '#73c0de',
    '#3ba272',
    '#fc8452',
    '#9a60b4',
    '#ea7ccc',
];

const params = new URLSearchParams(window.location.search);
const seriesCount = Number(params.get('series') ?? 24);
const onlyLegend = params.get('legend');
const withZoom = params.get('zoom') === '1';
const seriesType =
    params.get('type') === 'line'
        ? CartesianSeriesType.LINE
        : CartesianSeriesType.BAR;

const NAME_SUFFIXES = [' with a fairly long descriptive name', ' medium name'];
const seriesNames = Array.from(
    { length: seriesCount },
    (_, i) => `Segment ${i + 1}${NAME_SUFFIXES[i % 3] ?? ''}`,
);
const pivotColumn = (index: number) => `orders_revenue_any_${index}`;

const data: ChartData = {
    rows: toResultRows(
        ['completed', 'shipped', 'returned', 'pending'].map((status, row) => ({
            orders_status: status,
            ...Object.fromEntries(
                seriesNames.map((_, i) => [
                    pivotColumn(i),
                    ((i * 7 + row * 13) % 17) * 10 + 20,
                ]),
            ),
        })),
        ordersItemsMap,
    ),
    fields: ordersItemsMap,
    query: ordersMetricQuery,
    pivotDetails: {
        totalColumnCount: seriesCount,
        indexColumn: undefined,
        groupByColumns: [{ reference: 'orders_channel' }],
        sortBy: undefined,
        originalColumns: {},
        valuesColumns: seriesNames.map((name, i) => ({
            referenceField: 'orders_revenue',
            pivotColumnName: pivotColumn(i),
            aggregation: VizAggregationOptions.ANY,
            pivotValues: [{ referenceField: 'orders_channel', value: name }],
        })),
    },
};

type Rect = { left: number; right: number; top: number; bottom: number };
const intersects = (a: Rect, b: Rect) =>
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom;

/** Legend labels drawn over the plot or over another label of the chart. */
const countCoveringLegendLabels = (
    host: HTMLElement,
    chart: echarts.ECharts,
): number => {
    const origin = host.getBoundingClientRect();
    const visible: Rect = {
        left: origin.left,
        right: origin.right,
        top: origin.top,
        bottom: origin.bottom,
    };
    const texts = [...host.querySelectorAll('text')];
    const isLegendLabel = (text: Element) =>
        seriesNames.some((name) =>
            name.startsWith((text.textContent ?? '').replace(/\.{3}$/, '')),
        );
    // A scrolling legend clips the labels that run under its page counter
    const isPageCounter = (text: Element) =>
        /^\d+\/\d+$/.test(text.textContent ?? '');
    const others = texts
        .filter((text) => !isLegendLabel(text) && !isPageCounter(text))
        .map((text) => text.getBoundingClientRect());

    return texts
        .filter(isLegendLabel)
        .map((text) => text.getBoundingClientRect())
        .filter((rect) => intersects(rect, visible))
        .filter((rect) => {
            // Sampled along the label: it can start beside the plot and end on it
            const from = Math.max(rect.left, visible.left);
            const to = Math.min(rect.right, visible.right);
            const xs = Array.from(
                { length: Math.floor((to - from) / 8) + 2 },
                (_, i) => Math.min(from + i * 8, to),
            );
            return (
                others.some((other) => intersects(rect, other)) ||
                xs.some((x) =>
                    chart.containPixel({ gridIndex: 0 }, [
                        x - origin.left,
                        (rect.top + rect.bottom) / 2 - origin.top,
                    ]),
                )
            );
        }).length;
};

const main = document.getElementById('cases')!;
const covering: Record<string, number> = {};
const scrolling: Record<string, boolean> = {};

for (const [legendId, legend] of Object.entries(LEGENDS)) {
    if (onlyLegend && onlyLegend !== legendId) continue;
    for (const size of SIZES) {
        const id = `${legendId}@${size.width}`;
        const section = document.createElement('section');
        section.dataset.case = id;
        const heading = document.createElement('h2');
        heading.textContent = `${legendId}, ${size.width}px wide`;
        section.append(heading);
        main.append(section);

        const output = renderChart(
            {
                chartConfig: {
                    type: ChartType.CARTESIAN,
                    config: {
                        layout: {
                            xField: 'orders_status',
                            yField: ['orders_revenue'],
                        },
                        eChartsConfig: {
                            ...(legend ? { legend } : {}),
                            ...(withZoom
                                ? { xAxis: [{ enableDataZoom: true }] }
                                : {}),
                            series: seriesNames.map((name) => ({
                                type: seriesType,
                                ...(seriesType === CartesianSeriesType.BAR
                                    ? { stack: 'orders_revenue' }
                                    : {}),
                                encode: {
                                    xRef: { field: 'orders_status' },
                                    yRef: {
                                        field: 'orders_revenue',
                                        pivotValues: [
                                            {
                                                field: 'orders_channel',
                                                value: name,
                                            },
                                        ],
                                    },
                                },
                            })),
                        },
                    },
                },
                pivotConfig: { columns: ['orders_channel'] },
                tableConfig: { columnOrder: ordersColumnOrder },
            },
            data,
            {
                theme: LIGHT_VISUALIZATION_THEME,
                colors: { palette: PALETTE },
                size,
                animation: false,
            },
        );
        if (output.kind !== 'echarts') continue;

        const host = document.createElement('div');
        host.style.width = `${size.width}px`;
        host.style.height = `${size.height}px`;
        section.append(host);
        const chart = echarts.init(host, undefined, { renderer: 'svg' });
        chart.setOption(output.option);
        covering[id] = countCoveringLegendLabels(host, chart);
        const drawnLegend = output.option.legend;
        scrolling[id] =
            !Array.isArray(drawnLegend) && drawnLegend?.type === 'scroll';
    }
}

declare global {
    interface Window {
        legendHarness: {
            covering: Record<string, number>;
            scrolling: Record<string, boolean>;
        };
    }
}

window.legendHarness = { covering, scrolling };
