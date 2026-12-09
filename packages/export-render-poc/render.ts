import {
    LIGHT_VISUALIZATION_THEME,
    renderChart,
    type ColorAssignments,
} from '@lightdash/visualization';
import { createCanvas, registerFont } from 'canvas';
import * as echarts from 'echarts';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Frame } from './layout';
import type { ExportPage } from './source';

export type Engine = 'canvas' | 'svg';
export type Format = 'png' | 'pdf';

const theme = {
    ...LIGHT_VISUALIZATION_THEME,
    chartFont: 'Inter, WenQuanYi Zen Hei, sans-serif',
};

export function registerExportFonts(directory: string) {
    for (const weight of ['400', '500', '600']) {
        registerFont(join(directory, `Inter-${weight}.ttf`), {
            family: 'Inter',
            weight,
        });
    }
    const fallback = join(directory, 'wqy-zenhei.ttc');
    if (existsSync(fallback))
        registerFont(fallback, { family: 'WenQuanYi Zen Hei' });
}

// This CLI owns the ECharts process. Measuring with Cairo keeps both engines on the same fonts.
const measure = createCanvas(1, 1).getContext('2d');
echarts.setPlatformAPI({
    measureText(text, font) {
        measure.font = font || '12px sans-serif';
        return measure.measureText(text);
    },
    loadImage() {
        throw new Error(
            'Image resources are unsupported in browser-free exports',
        );
    },
});

function drawFrame(
    page: ReturnType<echarts.ECharts['getZr']>,
    { box, title }: Frame,
) {
    const { x, y, width, height } = box;
    const font = '600 16px Inter, sans-serif';
    measure.font = font;
    if (
        title &&
        (/[\r\n]/.test(title) || measure.measureText(title).width > width - 34)
    ) {
        throw new Error('Wrapped dashboard titles need the browser export');
    }
    page.add(
        new echarts.graphic.Rect({
            shape: {
                x: x + 0.5,
                y: y + 0.5,
                width: width - 1,
                height: height - 1,
                r: 12,
            },
            style: {
                fill: '#fff',
                stroke: '#ebebee',
                lineWidth: 1,
                shadowBlur: 2,
                shadowOffsetY: 1,
                shadowColor: 'rgba(0,0,0,0.03)',
            },
            z: -1,
        }),
    );
    if (title)
        page.add(
            new echarts.graphic.Text({
                style: {
                    x: x + 17,
                    y: y + 29,
                    text: title,
                    font,
                    fill: '#18181b',
                    verticalAlign: 'middle',
                },
            }),
        );
}

export function render(
    page: ExportPage,
    format: Format,
    engine: Engine,
): Buffer {
    const { width, height } = page;
    if (
        !page.charts.length ||
        !Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width * height > 16_000_000
    ) {
        throw new Error('Invalid or oversized export page');
    }
    const pdf = format === 'pdf';
    const scale = pdf ? 72 / 96 : 1;
    const canvas =
        engine === 'canvas'
            ? createCanvas(
                  width * scale,
                  height * scale,
                  pdf ? 'pdf' : undefined,
              )
            : null;
    // node-canvas implements the drawing surface ECharts accepts at runtime.
    const sheet = echarts.init(
        canvas as unknown as HTMLCanvasElement | null,
        undefined,
        {
            renderer: engine,
            ssr: true,
            width,
            height,
            devicePixelRatio: engine === 'canvas' ? scale : 1,
        },
    );
    const children: echarts.ECharts[] = [];
    try {
        const surface = sheet.getZr();
        surface.add(
            new echarts.graphic.Rect({
                shape: { x: 0, y: 0, width, height },
                style: { fill: page.charts[0].frame ? '#fafafa' : '#fff' },
                z: -2,
            }),
        );
        let assignments: ColorAssignments = {};
        for (const tile of page.charts) {
            if (tile.frame) drawFrame(surface, tile.frame);
            const { plot } = tile;
            const output = renderChart(tile.chart, tile.data, {
                theme,
                size: { width: plot.width, height: plot.height },
                animation: false,
                measureLabelWidth: (text) => {
                    measure.font = '12px Inter, sans-serif';
                    return Math.round(measure.measureText(text).width);
                },
                colors: { palette: tile.palette, assignments },
                parameters: tile.parameters,
            });
            if (output.kind !== 'echarts') {
                throw new Error(
                    `Cannot export ${output.chartType}: ${output.kind === 'empty' ? output.reason : output.kind}`,
                );
            }
            assignments = output.colorAssignments;
            const chart = echarts.init(null, undefined, {
                renderer: 'svg',
                ssr: true,
                width: plot.width,
                height: plot.height,
            });
            children.push(chart);
            chart.setOption({ ...output.option, animation: false });
            const drawing = chart.getZr();
            for (const element of drawing.storage.getDisplayList(true)) {
                if (element.type === 'image')
                    throw new Error(
                        'Image resources are unsupported in browser-free exports',
                    );
                // ECharts can leave an empty pie label leader. SVG serialization expects points.
                if (
                    element instanceof echarts.graphic.Polyline &&
                    !element.shape.points?.length
                )
                    element.ignore = true;
            }

            // Keep the text and paths when placing a chart; drawImage would rasterize the PDF.
            const group = new echarts.graphic.Group({ x: plot.x, y: plot.y });
            group.setClipPath(
                new echarts.graphic.Rect({
                    shape: {
                        x: 0,
                        y: 0,
                        width: plot.width,
                        height: plot.height,
                    },
                }),
            );
            for (const root of [...drawing.storage.getRoots()]) {
                drawing.remove(root);
                group.add(root);
            }
            group.traverse((element) => {
                // Some series position attached labels in absolute chart coordinates.
                if (
                    element.getTextContent() &&
                    !element.textConfig?.local &&
                    element.textConfig?.position == null
                ) {
                    const [dx, dy] = element.textConfig?.offset ?? [0, 0];
                    element.setTextConfig({
                        offset: [plot.x + dx, plot.y + dy],
                    });
                }
            });
            surface.add(group);
        }
        if (canvas) {
            // ECharts resizes the canvas at initialization, resetting Cairo's context state.
            if (pdf) canvas.getContext('2d').textDrawingMode = 'glyph';
            surface.refreshImmediately();
            return pdf
                ? canvas.toBuffer('application/pdf')
                : canvas.toBuffer('image/png');
        }
        return execFileSync('rsvg-convert', [`--format=${format}`], {
            input: sheet.renderToSVGString(),
            maxBuffer: 64 * 1024 * 1024,
            timeout: 30_000,
            env: {
                PATH: process.env.PATH,
                HOME: process.env.HOME,
                LANG: process.env.LANG,
                FONTCONFIG_FILE: process.env.FONTCONFIG_FILE,
                FONTCONFIG_PATH: process.env.FONTCONFIG_PATH,
            },
        });
    } finally {
        sheet.dispose();
        children.forEach((chart) => chart.dispose());
    }
}
