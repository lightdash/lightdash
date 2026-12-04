import {
    ChartType,
    ContentType,
    DashboardTileTypes,
    FieldType,
    FilterOperator,
    QuerySourceType,
    SCREENSHOT_READY_INDICATOR_ID,
    SEED_DATA_APP_VIZ,
    type CreateChartInDashboard,
    type Dashboard,
    type SavedChart,
} from '@lightdash/common';
import {
    composerChartBody,
    composerTile as composerTileFor,
} from '../../../api-tests/helpers/composerDashboard';
import { uniqueName } from '../../../api-tests/helpers/test-content';
import {
    createComposerDashboard,
    createComposerSpaceChart,
    deleteComposerDashboard,
    deleteComposerSpace,
    expect,
    json,
    loginAs,
    SEED_USERS,
    test,
    type ComposerDashboard,
} from '../../support/test';

const { pipeline, chart } = composerChartBody('');
const [node] = pipeline.nodes;
if (node.sourceType !== QuerySourceType.SEMANTIC_LAYER) {
    throw new Error('The helper chart is one semantic-layer node');
}
// Pinned so the composer node and the classic chart order their rows alike
const sorts = [{ fieldId: 'orders_status', descending: false }];

test.describe('Composer charts on dashboards', () => {
    let composer: ComposerDashboard | null = null;

    test.beforeEach(async ({ api }) => {
        await loginAs(api.raw, SEED_USERS.admin);
        composer = await createComposerDashboard(api, {
            pipeline: {
                ...pipeline,
                nodes: [{ ...node, sorts, limit: 500 }],
            },
        });
    });

    test.afterEach(async ({ api }) => {
        if (composer)
            await deleteComposerDashboard(api, composer.dashboard.uuid);
        composer = null;
    });

    test('draws the composer chart on the dashboard', async ({ page }) => {
        const { dashboard } = composer!;
        await page.goto(
            `/projects/${dashboard.projectUuid}/dashboards/${dashboard.uuid}/view`,
        );

        await expect(page.getByText('Orders', { exact: true })).toBeVisible();
        await expect(
            page
                .getByTestId('composer-chart-visualization')
                .locator('.echarts-for-react'),
        ).toBeVisible();
    });

    test('draws the composer chart on the minimal page', async ({ page }) => {
        const { dashboard } = composer!;
        await page.goto(
            `/minimal/projects/${dashboard.projectUuid}/dashboards/${dashboard.uuid}`,
        );

        await expect(
            page.locator(`#${SCREENSHOT_READY_INDICATOR_ID}`),
        ).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
        await expect(
            page.getByTestId('composer-chart-visualization'),
        ).toBeVisible();
    });

    test('a one-node semantic-layer chart draws the same chart as the classic chart with the same query', async ({
        page,
        api,
    }) => {
        const { dashboard } = composer!;
        const classicBody: CreateChartInDashboard = {
            name: 'Classic parity',
            tableName: node.exploreName,
            dashboardUuid: dashboard.uuid,
            metricQuery: {
                exploreName: node.exploreName,
                dimensions: node.dimensions,
                metrics: node.metrics,
                filters: {},
                sorts,
                limit: 500,
                tableCalculations: [],
            },
            chartConfig: chart.chartConfig,
            tableConfig: chart.tableConfig,
        };
        const classic = await json<SavedChart>(
            await api.post(`/api/v1/projects/${dashboard.projectUuid}/saved`, {
                data: classicBody,
            }),
        );
        const [composerTile] = dashboard.tiles;
        const updated = await api.patch(
            `/api/v1/dashboards/${dashboard.uuid}`,
            {
                data: {
                    tiles: [
                        composerTile,
                        {
                            type: DashboardTileTypes.SAVED_CHART,
                            x: composerTile.w,
                            y: 0,
                            w: composerTile.w,
                            h: composerTile.h,
                            tabUuid: null,
                            properties: {
                                title: 'Classic',
                                savedChartUuid: classic.uuid,
                            },
                        },
                    ],
                    filters: dashboard.filters,
                    tabs: dashboard.tabs,
                },
            },
        );
        expect(updated.status()).toBe(200);

        await page.goto(
            `/projects/${dashboard.projectUuid}/dashboards/${dashboard.uuid}/view`,
        );
        const chartOf = (title: string) =>
            page
                .locator('.react-grid-item')
                .filter({ has: page.getByText(title, { exact: true }) })
                .locator('.echarts-for-react');
        await expect(chartOf('Orders')).toBeVisible();
        await expect(chartOf('Classic')).toBeVisible();
        // Compared as drawn SVG: page screenshots differ by sub-pixel tile offsets.
        const drawingOf = (title: string) =>
            chartOf(title)
                .locator('svg')
                .first()
                .evaluate((svg) => ({
                    shapes: [...svg.querySelectorAll('path')].map(
                        (path) =>
                            `${path.getAttribute('d')} ${path.getAttribute('fill')}`,
                    ),
                    texts: [...svg.querySelectorAll('text')].map(
                        (text) => text.textContent,
                    ),
                }));
        await expect(async () => {
            const drawing = await drawingOf('Orders');
            expect(drawing.texts).toContain('completed');
            expect(drawing).toEqual(await drawingOf('Classic'));
        }).toPass({ timeout: 30_000 });
    });

    test('draws a custom chart type on the tile', async ({ page, api }) => {
        const custom = await createComposerDashboard(api, {
            chart: {
                ...chart,
                chartConfig: {
                    type: ChartType.DATA_APP_VIZ,
                    config: {
                        dataAppVizUuid: SEED_DATA_APP_VIZ.appUuid,
                        fieldMapping: { status: 'orders_status' },
                    },
                },
            },
        });
        try {
            const { dashboard } = custom;
            await page.goto(
                `/projects/${dashboard.projectUuid}/dashboards/${dashboard.uuid}/view`,
            );
            await expect(
                page
                    .getByTestId('composer-chart-visualization')
                    .locator(`iframe[src*="${SEED_DATA_APP_VIZ.appUuid}"]`),
            ).toBeVisible({ timeout: 30_000 });
        } finally {
            await deleteComposerDashboard(api, custom.dashboard.uuid);
        }
    });

    test('a dashboard filter and a parameter change the chart', async ({
        page,
        api,
    }) => {
        await deleteComposerDashboard(api, composer!.dashboard.uuid);
        composer = await createComposerDashboard(api, {
            pipeline: {
                schemaVersion: 1,
                terminalNodeId: 'orders',
                nodes: [
                    {
                        ...node,
                        dimensions: [
                            'orders_status',
                            'orders_date_custom_param_test',
                        ],
                        metrics: ['orders_unique_order_count'],
                        sorts,
                    },
                ],
            },
            chart: {
                schemaVersion: 1,
                columns: [
                    {
                        reference: 'orders_status',
                        fieldType: FieldType.DIMENSION,
                    },
                    {
                        reference: 'orders_date_custom_param_test',
                        fieldType: FieldType.DIMENSION,
                    },
                    {
                        reference: 'orders_unique_order_count',
                        fieldType: FieldType.METRIC,
                    },
                ],
                chartConfig: { type: ChartType.TABLE, config: {} },
                pivotConfig: null,
                tableConfig: { columnOrder: [] },
            },
        });
        const { dashboard } = composer;
        const tile = page.locator('.react-grid-item').filter({
            has: page.getByText('Orders', { exact: true }),
        });
        const url = `/projects/${dashboard.projectUuid}/dashboards/${dashboard.uuid}/view`;

        const dateParameter = (value: string) => ({
            date_custom_parameter: {
                parameterName: 'date_custom_parameter',
                value,
            },
        });
        // After every order date, so each row reads "I feel less than..."
        const late = await api.patch(`/api/v1/dashboards/${dashboard.uuid}`, {
            data: {
                tiles: dashboard.tiles,
                tabs: dashboard.tabs,
                filters: dashboard.filters,
                parameters: dateParameter('2100-01-01'),
            },
        });
        expect(late.status()).toBe(200);

        await page.goto(url);
        await expect(tile.getByText('shipped').first()).toBeVisible();
        await expect(
            tile.getByText('I feel less than...').first(),
        ).toBeVisible();
        await expect(tile.getByText('I feel great!!!')).toHaveCount(0);

        const updated = await api.patch(
            `/api/v1/dashboards/${dashboard.uuid}`,
            {
                data: {
                    tiles: dashboard.tiles,
                    tabs: dashboard.tabs,
                    filters: {
                        dimensions: [
                            {
                                id: 'status-filter',
                                label: undefined,
                                target: {
                                    fieldId: 'orders_status',
                                    tableName: 'orders',
                                },
                                operator: FilterOperator.EQUALS,
                                values: ['completed'],
                            },
                        ],
                        metrics: [],
                        tableCalculations: [],
                    },
                    parameters: dateParameter('2000-01-01'),
                },
            },
        );
        expect(updated.status()).toBe(200);

        await page.goto(url);
        await expect(tile.getByText('completed').first()).toBeVisible();
        await expect(tile.getByText('I feel great!!!').first()).toBeVisible();
        await expect(tile.getByText('shipped')).toHaveCount(0);
        await expect(tile.getByText('I feel less than...')).toHaveCount(0);
    });
});

test.describe('Composer charts in spaces', () => {
    test('opens a chart from its space listing and draws it; a dashboard chart has no page', async ({
        page,
        api,
    }) => {
        await loginAs(api.raw, SEED_USERS.admin);
        const { space, chart: spaceChart } =
            await createComposerSpaceChart(api);
        const owned = await createComposerDashboard(api);
        try {
            await page.goto(
                `/projects/${space.projectUuid}/spaces/${space.uuid}`,
            );
            await page
                .getByRole('link', { name: spaceChart.name, exact: true })
                .click();
            await expect(page).toHaveURL(
                new RegExp(`/composer-charts/${spaceChart.slug}$`),
            );
            await expect(
                page
                    .getByTestId('composer-chart-visualization')
                    .locator('.echarts-for-react'),
            ).toBeVisible({ timeout: 30_000 });

            await page.goto(
                `/projects/${space.projectUuid}/composer-charts/${owned.chart.uuid}`,
            );
            await expect(
                page.getByText('Not found', { exact: true }),
            ).toBeVisible();
        } finally {
            await deleteComposerDashboard(api, owned.dashboard.uuid);
            await deleteComposerSpace(api, space.uuid);
        }
    });

    test('adds a space chart to a dashboard from the saved chart picker; the tile draws before and after save', async ({
        page,
        api,
    }) => {
        await loginAs(api.raw, SEED_USERS.admin);
        const { space, chart: spaceChart } =
            await createComposerSpaceChart(api);
        const name = uniqueName('Picked composer chart');
        expect(
            (
                await api.patch(
                    `/api/v2/projects/${space.projectUuid}/composer-charts/${spaceChart.uuid}`,
                    { data: { name } },
                )
            ).status(),
        ).toBe(200);
        const created = await api.post(
            `/api/v1/projects/${space.projectUuid}/dashboards`,
            {
                data: {
                    name: uniqueName('Picks a space chart'),
                    tiles: [],
                    tabs: [],
                },
            },
        );
        expect(created.status()).toBe(201);
        const dashboard = await json<Dashboard>(created);
        try {
            await page.goto(
                `/projects/${space.projectUuid}/dashboards/${dashboard.uuid}/view`,
            );
            await page.getByLabel('Edit dashboard').click();
            await page
                .getByRole('button', { name: 'Add tile' })
                .first()
                .click();
            await page
                .getByRole('menuitem', { name: 'Saved chart' })
                .click({ force: true });
            const search = page
                .getByRole('dialog')
                .getByPlaceholder('Search...');
            await search.click();
            await search.fill(name);
            await page.getByRole('option', { name }).click();
            await page
                .getByRole('dialog')
                .getByRole('textbox')
                .dispatchEvent('keydown', { key: 'Escape', bubbles: true });
            await page
                .getByRole('dialog')
                .getByRole('button', { name: 'Add', exact: true })
                .click();
            await expect(
                page
                    .getByTestId('composer-chart-visualization')
                    .locator('.echarts-for-react'),
            ).toBeVisible({ timeout: 30_000 });

            const saved = page.waitForResponse(
                (res) =>
                    res.request().method() === 'PATCH' &&
                    res.url().includes(`/dashboards/${dashboard.uuid}`),
            );
            await page.getByRole('button', { name: 'Save changes' }).click();
            expect((await saved).status()).toBe(200);
            await expect(page.getByLabel('Edit dashboard')).toBeVisible();
            await page.reload();
            await expect(
                page
                    .getByTestId('composer-chart-visualization')
                    .locator('.echarts-for-react'),
            ).toBeVisible({ timeout: 30_000 });

            const stored = await json<Dashboard>(
                await api.get(`/api/v1/dashboards/${dashboard.uuid}`),
            );
            expect(stored.tiles).toEqual([
                expect.objectContaining({
                    type: DashboardTileTypes.COMPOSER_CHART,
                    properties: expect.objectContaining({
                        composerChartUuid: spaceChart.uuid,
                    }),
                }),
            ]);
        } finally {
            await deleteComposerDashboard(api, dashboard.uuid);
            await deleteComposerSpace(api, space.uuid);
        }
    });

    test('a space chart shown on a dashboard leaves a deleted-chart tile once permanently deleted, and the dashboard still saves', async ({
        page,
        api,
    }) => {
        await loginAs(api.raw, SEED_USERS.admin);
        const { space, chart: spaceChart } =
            await createComposerSpaceChart(api);
        const created = await api.post(
            `/api/v1/projects/${space.projectUuid}/dashboards`,
            {
                data: {
                    name: `Shows a space chart ${Date.now()}`,
                    tiles: [composerTileFor(spaceChart.uuid)],
                    tabs: [],
                },
            },
        );
        expect(created.status()).toBe(201);
        const dashboard = await json<Dashboard>(created);
        try {
            expect(
                (
                    await api.delete(
                        `/api/v1/projects/${space.projectUuid}/spaces/${space.uuid}`,
                    )
                ).status(),
            ).toBe(200);
            const health = await json<{ softDelete: { enabled: boolean } }>(
                await api.get('/api/v1/health'),
            );
            if (health.softDelete.enabled) {
                const purged = await api.delete(
                    `/api/v2/content/${space.projectUuid}/permanent`,
                    {
                        data: {
                            item: {
                                uuid: space.uuid,
                                contentType: ContentType.SPACE,
                            },
                        },
                    },
                );
                expect(purged.status()).toBe(200);
            }

            await page.goto(
                `/projects/${space.projectUuid}/dashboards/${dashboard.uuid}/view`,
            );
            const deletedTile = page.getByText('This chart has been deleted.');
            await expect(deletedTile).toBeVisible();

            await page.getByLabel('Edit dashboard').click();
            await page
                .getByRole('button', { name: 'Add tile' })
                .first()
                .click();
            await page
                .getByRole('menuitem', { name: 'Markdown' })
                .click({ force: true });
            await page.getByLabel('Title', { exact: true }).fill('Note');
            await page
                .getByRole('dialog')
                .getByRole('button', { name: 'Add', exact: true })
                .click();
            const saved = page.waitForResponse(
                (res) =>
                    res.request().method() === 'PATCH' &&
                    res.url().includes(`/dashboards/${dashboard.uuid}`),
            );
            await page.getByRole('button', { name: 'Save changes' }).click();
            expect((await saved).status()).toBe(200);
            await expect(page.getByLabel('Edit dashboard')).toBeVisible();
            await expect(deletedTile).toBeVisible();
        } finally {
            await deleteComposerDashboard(api, dashboard.uuid);
        }
    });
});
