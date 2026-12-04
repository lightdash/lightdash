import {
    ChartType,
    DashboardTileTypes,
    FilterOperator,
    getTotalFilterRules,
    isMergeMetricSource,
    MergeJoinType,
    SEED_PROJECT,
    type ApiExecuteAsyncDashboardChartQueryResults,
    type ApiExecuteAsyncMergeQueryResults,
    type CreateChartInSpace,
    type CreateDashboard,
    type Dashboard,
    type DashboardFilterRule,
    type MergeQuery,
    type MetricQuery,
    type SavedChart,
    type SavedMergeQuery,
} from '@lightdash/common';
import { uniqueName } from '../../../api-tests/helpers/test-content';
import {
    expect,
    json,
    loginAs,
    SEED_USERS,
    test,
    type TrackedApi,
} from '../../support/test';

const projectUuid = SEED_PROJECT.project_uuid;
const MERGE_QUERY_URL = /\/api\/v2\/projects\/[^/]+\/query\/merge-query$/;
const CHART_QUERY_URL = /\/api\/v2\/projects\/[^/]+\/query\/dashboard-chart$/;

const byMonth = (exploreName: string, metric: string): MetricQuery => ({
    exploreName,
    dimensions: ['orders_order_date_month'],
    metrics: [metric],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    additionalMetrics: [],
});

const merge: SavedMergeQuery = {
    primarySourceId: 'orders',
    sources: [
        { id: 'orders', kind: 'chart' },
        {
            id: 'payments',
            kind: 'query',
            metricQuery: byMonth('payments', 'payments_unique_payment_count'),
        },
    ],
    joinKey: [
        {
            name: 'order_month',
            fieldIdBySourceId: {
                orders: 'orders_order_date_month',
                payments: 'orders_order_date_month',
            },
        },
    ],
    joinType: MergeJoinType.FULL,
    tableCalculations: [],
};

const filter = (
    tableName: string,
    field: string,
    value: string,
): DashboardFilterRule => ({
    id: `e2e-${field}-filter`,
    label: undefined,
    target: { fieldId: `${tableName}_${field}`, tableName },
    operator: FilterOperator.EQUALS,
    values: [value],
});

const getTotalResults = async (api: TrackedApi, queryUuid: string) => {
    let total: number | undefined;
    await expect
        .poll(async () => {
            const results = await json<{
                status: string;
                totalResults?: number;
            }>(
                await api.get(
                    `/api/v2/projects/${projectUuid}/query/${queryUuid}`,
                ),
            );
            total = results.totalResults;
            return results.status;
        })
        .toBe('ready');
    return total;
};

test.describe('Merged chart on a dashboard', () => {
    test.beforeEach(async ({ api }) => {
        await loginAs(api.raw, SEED_USERS.admin);
    });

    test('Explore from here opens each source with the dashboard filters the tile ran with', async ({
        page,
        api,
    }) => {
        const chartName = uniqueName('e2e merged chart');
        const chart = await json<SavedChart>(
            await api.post(`/api/v1/projects/${projectUuid}/saved`, {
                data: {
                    name: chartName,
                    tableName: 'orders',
                    metricQuery: byMonth('orders', 'orders_total_order_amount'),
                    chartConfig: { type: ChartType.TABLE, config: {} },
                    tableConfig: { columnOrder: [] },
                    merge,
                    dashboardUuid: null,
                    spaceUuid: undefined,
                } satisfies CreateChartInSpace,
            }),
        );
        const dashboard = await json<Dashboard>(
            await api.post(`/api/v1/projects/${projectUuid}/dashboards`, {
                data: {
                    name: uniqueName('e2e merged chart dashboard'),
                    tiles: [
                        {
                            type: DashboardTileTypes.SAVED_CHART,
                            x: 0,
                            y: 0,
                            w: 24,
                            h: 6,
                            tabUuid: null,
                            properties: { savedChartUuid: chart.uuid },
                        },
                    ],
                    tabs: [],
                    filters: {
                        // Status reaches both sources, payment method only the second
                        dimensions: [
                            filter('orders', 'status', 'completed'),
                            filter('payments', 'payment_method', 'credit_card'),
                        ],
                        metrics: [],
                        tableCalculations: [],
                    },
                } satisfies CreateDashboard,
            }),
        );

        const tileRun = page.waitForResponse(CHART_QUERY_URL);
        await page.goto(
            `/projects/${projectUuid}/dashboards/${dashboard.uuid}/view`,
        );
        const tileQuery = await json<ApiExecuteAsyncDashboardChartQueryResults>(
            await tileRun,
        );

        const tile = page.locator('.react-grid-item', { hasText: chartName });
        // The menu closes if the tile re-renders with its results under it
        await expect(tile.getByText('Unique payment count')).toBeVisible();
        await tile.hover();
        await tile.getByRole('button', { name: 'Tile actions' }).click();
        // Explore from here opens a new tab; its first merge run is what the Explorer restored
        const explorerRun = page
            .context()
            .waitForEvent('request', (request) =>
                MERGE_QUERY_URL.test(request.url()),
            );
        await page.getByRole('menuitem', { name: 'Explore from here' }).click();
        const request = await explorerRun;

        const { mergeQuery } = request.postDataJSON() as {
            mergeQuery: MergeQuery;
        };
        const filteredFields = Object.fromEntries(
            mergeQuery.sources
                .filter(isMergeMetricSource)
                .map((source) => [
                    source.id,
                    getTotalFilterRules(source.metricQuery.filters).map(
                        (rule) => rule.target.fieldId,
                    ),
                ]),
        );
        expect(filteredFields).toEqual({
            orders: ['orders_status'],
            payments: ['orders_status', 'payments_payment_method'],
        });

        const response = await request.response();
        if (!response) throw new Error('The Explorer merge run did not answer');
        const explorerQuery =
            await json<ApiExecuteAsyncMergeQueryResults>(response);
        if (explorerQuery.outcome !== 'started') {
            throw new Error('The Explorer merge run was refused');
        }
        expect(await getTotalResults(api, explorerQuery.query.queryUuid)).toBe(
            await getTotalResults(api, tileQuery.queryUuid),
        );
    });
});
