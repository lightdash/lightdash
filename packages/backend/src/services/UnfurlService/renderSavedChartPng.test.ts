import {
    CartesianSeriesType,
    ChartType,
    DimensionType,
    FieldType,
    MetricType,
    type ChartConfig,
} from '@lightdash/common';
import { createCanvas, loadImage } from 'canvas';
import { describe, expect, it } from 'vitest';
import {
    isRenderableSavedChartConfig,
    MAX_SAVED_CHART_PNG_ROWS,
    renderSavedChartPng,
    type SavedChartPngInput,
} from './renderSavedChartPng';

const cartesian: ChartConfig = {
    type: ChartType.CARTESIAN,
    config: {
        layout: { xField: 'type', yField: ['count'] },
        eChartsConfig: {},
    },
};
const pie: ChartConfig = {
    type: ChartType.PIE,
    config: { groupFieldIds: ['type'], metricId: 'count' },
};

const input: SavedChartPngInput = {
    chart: { chartConfig: cartesian },
    data: {
        fields: {
            type: {
                fieldType: FieldType.DIMENSION,
                type: DimensionType.STRING,
                label: 'Type',
            },
            count: {
                fieldType: FieldType.METRIC,
                type: MetricType.COUNT,
                label: 'Orders',
            },
        },
        rows: [
            {
                type: { value: { raw: 'Web', formatted: 'Web' } },
                count: { value: { raw: 3, formatted: '3' } },
            },
            {
                type: { value: { raw: 'Shop', formatted: 'Shop' } },
                count: { value: { raw: 1, formatted: '1' } },
            },
        ],
    },
    palette: ['#123456', '#bcdef0'],
    parameters: {},
};

describe('renderSavedChartPng', () => {
    it.each([cartesian, pie])(
        'renders a $type chart in the supplied palette with the saved-chart inset',
        async (chartConfig) => {
            const png = renderSavedChartPng({
                ...input,
                chart: { chartConfig },
            });
            if (!png) throw new Error('Expected PNG bytes');
            const image = await loadImage(png);
            expect([image.width, image.height]).toEqual([1400, 600]);
            const context = createCanvas(image.width, image.height).getContext(
                '2d',
            );
            context.drawImage(image, 0, 0);
            const { data } = context.getImageData(
                0,
                0,
                image.width,
                image.height,
            );
            let markPixels = 0;
            for (let index = 0; index < data.length; index += 4) {
                if (
                    data[index] === 0x12 &&
                    data[index + 1] === 0x34 &&
                    data[index + 2] === 0x56
                )
                    markPixels += 1;
            }
            expect(markPixels).toBeGreaterThan(1000);
            const margins = [
                [0, 0, image.width, 20],
                [0, image.height - 20, image.width, 20],
                [0, 0, 20, image.height],
                [image.width - 20, 0, 20, image.height],
            ] as const;
            for (const [x, y, width, height] of margins) {
                expect(
                    context
                        .getImageData(x, y, width, height)
                        .data.every((channel) => channel === 255),
                ).toBe(true);
            }
        },
    );

    it('declines image paint before Cairo reads the resource', () => {
        const chartConfig: ChartConfig = {
            type: ChartType.CARTESIAN,
            config: {
                layout: { xField: 'type', yField: ['count'] },
                eChartsConfig: {
                    series: [
                        {
                            type: CartesianSeriesType.LINE,
                            encode: {
                                xRef: { field: 'type' },
                                yRef: { field: 'count' },
                            },
                            areaStyle: {
                                color: {
                                    image: 'data:image/png;base64,',
                                    repeat: 'repeat',
                                },
                            },
                        },
                    ],
                },
            },
        };
        expect(
            renderSavedChartPng({ ...input, chart: { chartConfig } }),
        ).toBeUndefined();
    });

    it('declines empty results, large results and unsupported chart configurations', () => {
        expect(
            renderSavedChartPng({
                ...input,
                data: { ...input.data, rows: [] },
            }),
        ).toBeUndefined();
        expect(
            renderSavedChartPng({
                ...input,
                data: {
                    ...input.data,
                    rows: Array(MAX_SAVED_CHART_PNG_ROWS + 1).fill(
                        input.data.rows[0],
                    ),
                },
            }),
        ).toBeUndefined();
        expect(isRenderableSavedChartConfig({ type: ChartType.TABLE })).toBe(
            false,
        );
        expect(
            isRenderableSavedChartConfig({
                type: ChartType.CARTESIAN,
                config: {
                    layout: { showIncompletePeriod: true },
                    eChartsConfig: {},
                },
            }),
        ).toBe(false);
    });
});
