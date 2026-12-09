import fixture from './fixtures/jaffle.json';
import { EXPORT_CHART_HEIGHT, EXPORT_WIDTH, singleChartPlot } from './layout';
import type { ExportChart, ExportPage } from './source';

const dashboard = fixture as unknown as ExportPage;
const standalone = (tile: ExportChart): ExportPage => ({
    width: EXPORT_WIDTH,
    height: EXPORT_CHART_HEIGHT,
    charts: [{ ...tile, frame: null, plot: singleChartPlot }],
});

export const examples = {
    bar: standalone(dashboard.charts[0]),
    pie: standalone(dashboard.charts[1]),
    dashboard,
};
