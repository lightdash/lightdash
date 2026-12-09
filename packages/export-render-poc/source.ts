import {
    ChartType,
    DEFAULT_RESULTS_PAGE_SIZE,
    getDashboardFiltersForTile,
    QueryExecutionContext,
    QueryHistoryStatus,
    type ApiExecuteAsyncDashboardChartQueryResults,
    type ApiExecuteAsyncSavedChartQueryResults,
    type ApiGetAsyncQueryResults,
    type ApiProjectColorPaletteResponse,
    type Dashboard,
    type ExecuteAsyncDashboardChartRequestParams,
    type ParametersValuesMap,
    type ResultRow,
    type SavedChart,
} from '@lightdash/common';
import { type ChartData, type ChartView } from '@lightdash/visualization';
import { setTimeout as sleep } from 'node:timers/promises';
import {
    dashboardLayout,
    EXPORT_CHART_HEIGHT,
    EXPORT_WIDTH,
    placeTile,
    singleChartPlot,
    type Placement,
} from './layout';

export type ExportChart = Placement & {
    chart: ChartView;
    data: ChartData;
    palette: string[];
    parameters: ParametersValuesMap;
};
export type ExportPage = {
    width: number;
    height: number;
    charts: ExportChart[];
};

function requireUuid(value: string) {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value))
        throw new Error('Expected a UUID');
}

export class ExportSource {
    private readonly base: URL;
    private remainingCells = 250_000;
    private readonly signal = AbortSignal.timeout(120_000);

    constructor(
        siteUrl: string,
        private readonly apiKey: string,
        private readonly projectUuid: string,
    ) {
        requireUuid(projectUuid);
        this.base = new URL(siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`);
        if (
            this.base.protocol !== 'https:' &&
            !(
                this.base.protocol === 'http:' &&
                ['localhost', '127.0.0.1', '[::1]'].includes(this.base.hostname)
            )
        ) {
            throw new Error(
                'Use an HTTPS instance URL or a loopback development address',
            );
        }
    }

    private async api<T>(
        version: 'v1' | 'v2',
        path: string,
        body?: object,
    ): Promise<T> {
        const url = new URL(
            `api/${version}/projects/${encodeURIComponent(this.projectUuid)}/${path}`,
            this.base,
        );
        const response = await fetch(url, {
            method: body ? 'POST' : 'GET',
            headers: {
                Authorization: `ApiKey ${this.apiKey}`,
                'Content-Type': 'application/json',
            },
            body: body && JSON.stringify(body),
            redirect: 'error',
            signal: this.signal,
        });
        if (!response.ok)
            throw new Error(`${response.status} from ${url.pathname}`);
        return (await response.json()).results;
    }

    private async results(queryUuid: string) {
        const rows: ResultRow[] = [];
        let page = 1;
        for (;;) {
            // eslint-disable-next-line no-await-in-loop -- The server supplies the next page.
            const result = await this.api<ApiGetAsyncQueryResults>(
                'v2',
                `query/${encodeURIComponent(queryUuid)}?page=${page}&pageSize=${DEFAULT_RESULTS_PAGE_SIZE}`,
            );
            switch (result.status) {
                case QueryHistoryStatus.PENDING:
                case QueryHistoryStatus.QUEUED:
                case QueryHistoryStatus.EXECUTING:
                    // eslint-disable-next-line no-await-in-loop -- Wait for the same query to finish.
                    await sleep(250, undefined, { signal: this.signal });
                    break;
                case QueryHistoryStatus.READY:
                    if (page === 1)
                        this.remainingCells -=
                            result.totalResults *
                            Math.max(1, Object.keys(result.columns).length);
                    if (
                        result.totalResults > 20_000 ||
                        this.remainingCells < 0
                    ) {
                        throw new Error(
                            'Query result exceeds the proof-of-concept row or cell limit',
                        );
                    }
                    rows.push(...result.rows);
                    if (rows.length === result.totalResults)
                        return { rows, pivotDetails: result.pivotDetails };
                    if (
                        rows.length > result.totalResults ||
                        result.nextPage !== page + 1 ||
                        !result.rows.length
                    )
                        throw new Error('Incomplete query result');
                    page = result.nextPage;
                    break;
                default:
                    throw new Error(
                        `Query ${queryUuid} ended with status ${result.status}`,
                    );
            }
        }
    }

    private async loadChart(
        chartUuid: string,
        tileQuery?: ExecuteAsyncDashboardChartRequestParams,
    ) {
        const metadata = await this.api<SavedChart>(
            'v2',
            `saved/${encodeURIComponent(chartUuid)}`,
        );
        if (
            metadata.merge ||
            ![ChartType.CARTESIAN, ChartType.PIE].includes(
                metadata.chartConfig.type,
            )
        ) {
            throw new Error(
                `Unsupported saved chart: ${metadata.merge ? 'merge' : metadata.chartConfig.type}`,
            );
        }
        let chart: ChartView = {
            chartConfig: metadata.chartConfig,
            pivotConfig: metadata.pivotConfig,
            tableConfig: metadata.tableConfig,
        };
        let query:
            | ApiExecuteAsyncDashboardChartQueryResults
            | ApiExecuteAsyncSavedChartQueryResults;
        let palette = metadata.resolvedColorPalette.colors;
        if (tileQuery) {
            query = await this.api<ApiExecuteAsyncDashboardChartQueryResults>(
                'v2',
                'query/dashboard-chart',
                tileQuery,
            );
            const params = new URLSearchParams({
                chartUuid,
                dashboardUuid: tileQuery.dashboardUuid,
            });
            palette = (
                await this.api<ApiProjectColorPaletteResponse['results']>(
                    'v1',
                    `colorPalette?${params}`,
                )
            ).colors;
        } else {
            const saved = await this.api<ApiExecuteAsyncSavedChartQueryResults>(
                'v2',
                'query/chart',
                {
                    chartUuid,
                    context: QueryExecutionContext.CHART,
                    pivotResults: true,
                },
            );
            chart = saved.chartVisualization;
            query = saved;
        }
        const { rows, pivotDetails } = await this.results(query.queryUuid);
        return {
            name: metadata.name,
            chart,
            data: {
                rows,
                fields: query.fields,
                query: query.metricQuery,
                timezone: query.resolvedTimezone,
                pivotDetails,
            },
            palette,
            parameters: query.usedParametersValues,
        };
    }

    async load(kind: 'chart' | 'dashboard', id: string): Promise<ExportPage> {
        requireUuid(id);
        if (kind === 'chart') {
            const chart = await this.loadChart(id);
            return {
                width: EXPORT_WIDTH,
                height: EXPORT_CHART_HEIGHT,
                charts: [{ ...chart, frame: null, plot: singleChartPlot }],
            };
        }
        const dashboard = await this.api<Dashboard>(
            'v2',
            `dashboards/${encodeURIComponent(id)}`,
        );
        const { tiles, height } = dashboardLayout(dashboard);
        const charts: ExportChart[] = [];
        for (const { tile, chartUuid, box } of tiles) {
            // eslint-disable-next-line no-await-in-loop -- Bound warehouse concurrency and share the page cell budget.
            const chart = await this.loadChart(chartUuid, {
                dashboardUuid: dashboard.uuid,
                chartUuid,
                tileUuid: tile.uuid,
                context: QueryExecutionContext.DASHBOARD,
                pivotResults: true,
                dashboardSorts: [],
                dashboardFilters: getDashboardFiltersForTile(
                    tile.uuid,
                    dashboard.filters,
                ),
            });
            charts.push({ ...chart, ...placeTile(box, tile, chart.name) });
        }
        return { width: EXPORT_WIDTH, height, charts };
    }
}
