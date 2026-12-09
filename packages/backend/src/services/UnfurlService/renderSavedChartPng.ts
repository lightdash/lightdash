import {
    ChartType,
    type ChartConfig,
    type ParametersValuesMap,
} from '@lightdash/common';
import {
    LIGHT_VISUALIZATION_THEME,
    renderChart,
    type ChartData,
    type ChartView,
} from '@lightdash/visualization';
import { createCanvas } from 'canvas';

// The bundled PNG renderer has its own platform hooks. AI charts use the default ECharts bundle.
const echarts: typeof import('echarts') = require('echarts/dist/echarts.min');

export const MAX_SAVED_CHART_PNG_ROWS = 20_000;
export const MAX_SAVED_CHART_PNG_CELLS = 250_000;

const MAX_SERIES = 128;
const MAX_PIE_SLICES = 500;
const width = 1400;
const height = 600;
const inset = 20;
const plot = { width: width - 2 * inset, height: height - 2 * inset };
const theme = {
    ...LIGHT_VISUALIZATION_THEME,
    chartFont: 'Inter, WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif',
};
const measure = createCanvas(1, 1).getContext('2d');
const unsupportedImage = new Error('Chart requires an image resource');

echarts.setPlatformAPI({
    measureText(text, font = '12px sans-serif') {
        // Chromium's generic sans-serif on Linux is Liberation Sans.
        measure.font =
            process.platform === 'linux'
                ? font.replace(/(px|pt) sans-serif$/, '$1 Liberation Sans')
                : font;
        return measure.measureText(text);
    },
    loadImage() {
        throw unsupportedImage;
    },
});

export function isRenderableSavedChartConfig(config: ChartConfig): boolean {
    return (
        config.type === ChartType.PIE ||
        (config.type === ChartType.CARTESIAN &&
            !config.config?.layout?.showIncompletePeriod)
    );
}

export type SavedChartPngInput = {
    chart: ChartView;
    data: ChartData;
    palette: string[];
    parameters: ParametersValuesMap;
};

export function renderSavedChartPng({
    chart,
    data,
    palette,
    parameters,
}: SavedChartPngInput): Buffer | undefined {
    if (
        !isRenderableSavedChartConfig(chart.chartConfig) ||
        data.rows.length === 0 ||
        data.rows.length > MAX_SAVED_CHART_PNG_ROWS ||
        data.rows.reduce((cells, row) => cells + Object.keys(row).length, 0) >
            MAX_SAVED_CHART_PNG_CELLS
    ) {
        return undefined;
    }
    const result = renderChart(chart, data, {
        theme,
        size: plot,
        animation: false,
        colors: { palette, assignments: {} },
        parameters,
        measureLabelWidth(text) {
            measure.font = '12px Inter, sans-serif';
            return Math.round(measure.measureText(text).width);
        },
    });
    if (result.kind !== 'echarts' || !result.option.series) return undefined;

    const series = Array.isArray(result.option.series)
        ? result.option.series
        : [result.option.series];
    // Bound the number of ECharts models and the pie label layout before allocating a canvas.
    if (
        series.length === 0 ||
        series.length > MAX_SERIES ||
        series.some(
            (entry) =>
                entry.type === 'pie' &&
                (entry.data?.length ?? 0) > MAX_PIE_SLICES,
        )
    )
        return undefined;

    const canvas = createCanvas(plot.width, plot.height);
    const instance = echarts.init(
        canvas as unknown as HTMLCanvasElement,
        undefined,
        {
            renderer: 'canvas',
            ssr: true,
            ...plot,
            devicePixelRatio: 1,
        },
    );
    try {
        instance.setOption({
            ...result.option,
            animation: false,
            series: series.map((entry) => ({ ...entry, progressive: 0 })),
        });
        const drawing = instance.getZr();
        if (
            drawing.storage
                .getDisplayList(true)
                .some((element) => element.type === 'image')
        ) {
            return undefined;
        }
        drawing.refreshImmediately();
        const page = createCanvas(width, height);
        const context = page.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
        context.drawImage(canvas, inset, inset);
        return page.toBuffer('image/png');
    } catch (error) {
        if (error === unsupportedImage) return undefined;
        throw error;
    } finally {
        instance.dispose();
    }
}
