import { SEED_PROJECT } from '@lightdash/common';
import {
    expect,
    explorerSnapshot,
    json,
    loginAs,
    runQuery,
    SEED_USERS,
    settledExplorer,
    test,
    type Locator,
    type Page,
} from '../../support/test';

// Auto-fetch would run after the first field and lock the chart type. One
// Run query is the user action; a pivot the recommender adds re-fetches itself.
const keepAutoFetchOff = () => {
    localStorage.setItem('lightdash-explorer-auto-fetch-enabled', 'false');
    sessionStorage.setItem('lightdash-explorer-auto-fetch-session', 'false');
};

type Series = {
    type?: string;
    encode?: {
        yRef?: { pivotValues?: Array<{ field?: string; value?: unknown }> };
    };
};

type ChartVersion = {
    chartConfig: {
        type: string;
        config?: {
            layout?: {
                flipAxes?: boolean;
                stack?: string;
                xField?: string;
                yField?: string[] | string;
            };
            eChartsConfig?: { series?: Series[] };
            locationType?: string;
            mapType?: string;
            locationFieldId?: string;
            geoJsonPropertyKey?: string;
            latitudeFieldId?: string;
            longitudeFieldId?: string;
            sizeFieldId?: string | null;
            valueFieldId?: string | null;
        };
    };
    pivotConfig?: { columns?: string[] };
};

type Field = { label: string; search?: string };

type Case = {
    name: string;
    table: string;
    fields: Field[];
    chartType: string;
    seriesType?: string;
    flipAxes?: boolean;
    stack?: string;
    yCount?: number;
    xFieldIncludes?: string;
    pivot: string[];
    /** Series whose pivot field is `pivot[0]`. */
    seriesCount?: number;
    noRerunWarning?: boolean;
    suggested: string[];
    map?: {
        locationType: string;
        mapType?: string;
        locationFieldIncludes?: string;
        geoJsonPropertyKey?: string;
        latitudeIncludes?: string;
        longitudeIncludes?: string;
        /** Null means the field must be unset. */
        sizeIncludes: string | null;
        colorIncludes: string | null;
        filledCountries?: boolean;
    };
};

const orders = (label: string, search?: string): Field => ({ label, search });

const month: Field = { label: 'Month', search: 'Order date month' };
const orderCount: Field = { label: 'Unique order count' };
const orderAmount: Field = { label: 'Total order amount' };

const cases: Case[] = [
    {
        name: 'one metric becomes a big value',
        table: 'Orders',
        fields: [orderCount],
        chartType: 'big_number',
        pivot: [],
        suggested: ['Big value', 'Gauge', 'Table'],
    },
    {
        name: 'two metrics stay a table',
        table: 'Orders',
        fields: [orderCount, orderAmount],
        chartType: 'table',
        pivot: [],
        suggested: ['Table', 'Big value', 'Scatter chart'],
    },
    {
        name: 'a month and a metric become a line',
        table: 'Orders',
        fields: [month, orderCount],
        chartType: 'cartesian',
        seriesType: 'line',
        xFieldIncludes: 'order_date',
        pivot: [],
        suggested: ['Line chart', 'Area chart', 'Bar chart', 'Table'],
    },
    {
        name: 'a month and two metrics stay a line, with no map',
        table: 'Orders',
        fields: [month, orderCount, orderAmount],
        chartType: 'cartesian',
        seriesType: 'line',
        xFieldIncludes: 'order_date',
        yCount: 2,
        pivot: [],
        suggested: ['Line chart', 'Area chart', 'Bar chart', 'Table'],
    },
    {
        name: 'a month and status render one line per status after one run',
        table: 'Orders',
        fields: [month, orders('Status'), orderCount],
        chartType: 'cartesian',
        seriesType: 'line',
        xFieldIncludes: 'order_date',
        pivot: ['orders_status'],
        seriesCount: 5,
        noRerunWarning: true,
        suggested: ['Line chart', 'Area chart', 'Bar chart', 'Table'],
    },
    {
        name: 'a month and two categories pivot the line by the first category',
        table: 'Orders',
        fields: [
            month,
            orders('Status'),
            orders('Shipping method'),
            orderCount,
        ],
        chartType: 'cartesian',
        seriesType: 'line',
        xFieldIncludes: 'order_date',
        pivot: ['orders_status'],
        seriesCount: 5,
        suggested: ['Line chart', 'Area chart', 'Table'],
    },
    {
        name: 'a month and a wide category stay a table, with no pivot',
        table: 'Orders',
        fields: [month, orders('Promo code'), orderCount],
        chartType: 'table',
        pivot: [],
        suggested: ['Table', 'Line chart', 'Area chart', 'Bar chart'],
    },
    {
        name: 'one category with few values becomes a bar',
        table: 'Orders',
        fields: [orders('Status'), orderCount],
        chartType: 'cartesian',
        seriesType: 'bar',
        flipAxes: false,
        pivot: [],
        suggested: ['Bar chart', 'Pie chart', 'Treemap', 'Table'],
    },
    {
        name: 'many category values become a horizontal bar, with no pie',
        table: 'Customers',
        fields: [orders('Last name'), orders('Unique customer count')],
        chartType: 'cartesian',
        seriesType: 'bar',
        flipAxes: true,
        pivot: [],
        suggested: ['Horizontal bar chart', 'Bar chart', 'Treemap', 'Table'],
    },
    {
        name: 'one category and two metrics become a grouped bar',
        table: 'Orders',
        fields: [orders('Status'), orderCount, orderAmount],
        chartType: 'cartesian',
        seriesType: 'bar',
        flipAxes: false,
        stack: 'none',
        yCount: 2,
        pivot: [],
        suggested: ['Bar chart', 'Table'],
    },
    {
        name: 'two categories pivot the bar by the second category',
        table: 'Orders',
        fields: [orders('Status'), orders('Shipping method'), orderCount],
        chartType: 'cartesian',
        seriesType: 'bar',
        pivot: ['orders_shipping_method'],
        suggested: ['Bar chart', 'Treemap', 'Sankey', 'Table'],
    },
    {
        name: 'a wide second category becomes a treemap',
        table: 'Orders',
        fields: [orders('Status'), orders('Promo code'), orderCount],
        chartType: 'treemap',
        pivot: [],
        suggested: ['Treemap', 'Table', 'Bar chart', 'Sankey'],
    },
    {
        name: 'three categories become a treemap',
        table: 'Orders',
        fields: [
            orders('Status'),
            orders('Shipping method'),
            orders('Order source'),
            orderCount,
        ],
        chartType: 'treemap',
        pivot: [],
        suggested: ['Treemap', 'Table', 'Sankey'],
    },
    {
        name: 'a numeric dimension and a metric become a scatter',
        table: 'Orders',
        fields: [orders('Estimated delivery days'), orderCount],
        chartType: 'cartesian',
        seriesType: 'scatter',
        pivot: [],
        suggested: ['Scatter chart', 'Table', 'Bar chart'],
    },
    {
        name: 'categories without a metric stay a table',
        table: 'Orders',
        fields: [orders('Status'), orders('Shipping method')],
        chartType: 'table',
        pivot: [],
        suggested: ['Table'],
    },
    {
        name: 'country codes become a world area map',
        table: 'World country metrics',
        fields: [orders('Country code'), orders('Total Country Revenue')],
        chartType: 'map',
        pivot: [],
        suggested: ['Map', 'Horizontal bar chart', 'Table'],
        map: {
            locationType: 'area',
            mapType: 'world',
            locationFieldIncludes: 'country_code',
            geoJsonPropertyKey: 'ISO3166-1-Alpha-3',
            sizeIncludes: null,
            colorIncludes: 'total_country_revenue',
            filledCountries: true,
        },
    },
    {
        name: 'country names become a horizontal bar, not a map',
        table: 'World country metrics',
        fields: [orders('Country name'), orders('Total Country Revenue')],
        chartType: 'cartesian',
        seriesType: 'bar',
        flipAxes: true,
        pivot: [],
        suggested: ['Horizontal bar chart', 'Bar chart', 'Treemap', 'Table'],
    },
    {
        name: 'lat, lon, a category and a metric size and colour the scatter map',
        table: 'World cities',
        fields: [
            orders('Lat'),
            orders('Lon'),
            orders('Country code'),
            orders('Total population'),
        ],
        chartType: 'map',
        pivot: [],
        suggested: ['Map', 'Table'],
        map: {
            locationType: 'scatter',
            latitudeIncludes: 'lat',
            longitudeIncludes: 'lon',
            sizeIncludes: 'total_population',
            colorIncludes: 'country_code',
        },
    },
    {
        name: 'lat, lon and one metric size the scatter map and leave colour unset',
        table: 'World cities',
        fields: [orders('Lat'), orders('Lon'), orders('Total population')],
        chartType: 'map',
        pivot: [],
        suggested: ['Map', 'Table'],
        map: {
            locationType: 'scatter',
            latitudeIncludes: 'lat',
            longitudeIncludes: 'lon',
            sizeIncludes: 'total_population',
            colorIncludes: null,
        },
    },
    {
        name: 'lat, lon and two metrics size and colour the scatter map',
        table: 'World cities',
        fields: [
            orders('Lat'),
            orders('Lon'),
            orders('Total population'),
            orders('Average population'),
        ],
        chartType: 'map',
        pivot: [],
        suggested: ['Map', 'Table'],
        map: {
            locationType: 'scatter',
            latitudeIncludes: 'lat',
            longitudeIncludes: 'lon',
            sizeIncludes: 'total_population',
            colorIncludes: 'average_population',
        },
    },
    {
        name: 'any other lat and lon selection leaves size and colour unset',
        table: 'World cities',
        fields: [
            orders('Lat'),
            orders('Lon'),
            orders('Country code'),
            orders('Name'),
            orders('Total population'),
        ],
        chartType: 'map',
        pivot: [],
        suggested: ['Map', 'Table'],
        map: {
            // No scatter config is written, so the stored location type stays
            // empty and the map editor treats that as scatter.
            locationType: 'default-scatter',
            sizeIncludes: null,
            colorIncludes: null,
        },
    },
];

const readChart = async (page: Page): Promise<ChartVersion> => {
    const snapshot = await explorerSnapshot(page);
    return JSON.parse(snapshot.chart) as ChartVersion;
};

const includes = (value: string | null | undefined, part: string) =>
    (value ?? '').includes(part);

const mismatch = (chart: ChartVersion, item: Case): string | null => {
    if (chart.chartConfig.type !== item.chartType) {
        return `type ${chart.chartConfig.type}, expected ${item.chartType}`;
    }
    const columns = chart.pivotConfig?.columns ?? [];
    if (columns.join(',') !== item.pivot.join(',')) {
        return `pivot ${columns.join(',') || '(none)'}, expected ${item.pivot.join(',') || '(none)'}`;
    }
    const { config } = chart.chartConfig;
    const layout = config?.layout;
    if (item.flipAxes !== undefined && layout?.flipAxes !== item.flipAxes) {
        return `flipAxes ${String(layout?.flipAxes)}`;
    }
    if (item.stack !== undefined && layout?.stack !== item.stack) {
        return `stack ${String(layout?.stack)}`;
    }
    if (item.xFieldIncludes && !includes(layout?.xField, item.xFieldIncludes)) {
        return `x ${String(layout?.xField)}`;
    }
    const yField = layout?.yField;
    let yCount = 0;
    if (Array.isArray(yField)) yCount = yField.length;
    else if (yField) yCount = 1;
    if (item.yCount !== undefined && yCount !== item.yCount) {
        return `y count ${yCount}`;
    }
    const series = config?.eChartsConfig?.series ?? [];
    if (item.seriesType) {
        const typed = series.filter((entry) => entry.type === item.seriesType);
        if (typed.length === 0) return `no ${item.seriesType} series yet`;
    }
    if (item.seriesCount !== undefined) {
        const field = item.pivot[0];
        const pivoted = series.filter((entry) =>
            (entry.encode?.yRef?.pivotValues ?? []).some(
                (pivot) => pivot.field === field,
            ),
        );
        if (pivoted.length !== item.seriesCount) {
            return `${pivoted.length} series pivoted by ${field}, expected ${item.seriesCount}`;
        }
        const values = new Set(
            pivoted.flatMap((entry) =>
                (entry.encode?.yRef?.pivotValues ?? []).map((pivot) =>
                    String(pivot.value),
                ),
            ),
        );
        if (values.size !== item.seriesCount) {
            return `${values.size} legend values`;
        }
    }
    if (!item.map) return null;
    const location = config?.locationType;
    if (item.map.locationType === 'default-scatter') {
        if (location && location !== 'scatter') return `location ${location}`;
    } else if (location !== item.map.locationType) {
        return `location ${String(location)}`;
    }
    if (item.map.mapType && config?.mapType !== item.map.mapType) {
        return `map ${String(config?.mapType)}`;
    }
    if (
        item.map.locationFieldIncludes &&
        !includes(config?.locationFieldId, item.map.locationFieldIncludes)
    ) {
        return `location field ${String(config?.locationFieldId)}`;
    }
    if (
        item.map.geoJsonPropertyKey &&
        config?.geoJsonPropertyKey !== item.map.geoJsonPropertyKey
    ) {
        return `geo key ${String(config?.geoJsonPropertyKey)}`;
    }
    if (
        item.map.latitudeIncludes &&
        !includes(config?.latitudeFieldId, item.map.latitudeIncludes)
    ) {
        return `latitude ${String(config?.latitudeFieldId)}`;
    }
    if (
        item.map.longitudeIncludes &&
        !includes(config?.longitudeFieldId, item.map.longitudeIncludes)
    ) {
        return `longitude ${String(config?.longitudeFieldId)}`;
    }
    if (item.map.sizeIncludes === null) {
        if (config?.sizeFieldId) return `size was set to ${config.sizeFieldId}`;
    } else if (!includes(config?.sizeFieldId, item.map.sizeIncludes)) {
        return `size ${String(config?.sizeFieldId)}`;
    }
    if (item.map.colorIncludes === null) {
        if (config?.valueFieldId)
            return `colour was set to ${config.valueFieldId}`;
    } else if (!includes(config?.valueFieldId, item.map.colorIncludes)) {
        return `colour ${String(config?.valueFieldId)}`;
    }
    // Area maps store the measure on valueFieldId. Scatter maps use it for colour.
    if (
        item.map.locationType === 'area' &&
        item.map.colorIncludes &&
        includes(config?.locationFieldId, 'country_name')
    ) {
        return 'location field is the country name';
    }
    return null;
};

const openTable = async (page: Page, table: string) => {
    await page.goto(`/projects/${SEED_PROJECT.project_uuid}/tables`);
    await expect(page.getByTestId('page-spinner')).toHaveCount(0);
    // Grouped tables (the maps folder) stay collapsed until the list is filtered.
    await page.getByPlaceholder('Search tables').fill(table);
    await page.getByText(table, { exact: true }).click();
    await expect(page.getByText('Dimensions', { exact: true })).toBeVisible();
};

const selectField = async (page: Page, field: Field) => {
    const search = page.getByPlaceholder('Search metrics + dimensions');
    await search.fill(field.search ?? field.label);
    const node = page.getByTestId(`tree-single-node-${field.label}`).first();
    await expect(node).toBeVisible();
    await node.click();
    await search.fill('');
};

const showChart = async (page: Page) => {
    const visualization = page.getByTestId('visualization');
    if (!(await visualization.isVisible())) {
        await page.getByTestId('Chart-card-expand').click();
    }
    await expect(visualization).toBeVisible();
};

const settle = async (page: Page, item: Case) => {
    await expect
        .poll(
            async () => {
                try {
                    const problem = mismatch(await readChart(page), item);
                    if (problem) return problem;
                } catch {
                    return 'no explorer store';
                }
                if (item.noRerunWarning) {
                    const icon = await page
                        .getByLabel('Results may be incorrect')
                        .count();
                    if (icon > 0) return 'results warning is still showing';
                    const text = await page
                        .getByText('Please re-run the query')
                        .count();
                    if (text > 0) return 're-run warning is still showing';
                }
                return 'ok';
            },
            { timeout: 60_000, intervals: [500, 1000, 2000] },
        )
        .toBe('ok');
    const settled = await settledExplorer(page, {
        quietMs: 800,
        timeoutMs: 30_000,
    });
    expect(
        mismatch(JSON.parse(settled.chart) as ChartVersion, item),
    ).toBeNull();
    if (item.noRerunWarning) {
        await expect(page.getByLabel('Results may be incorrect')).toHaveCount(
            0,
        );
        await expect(page.getByText('Please re-run the query')).toHaveCount(0);
    }
};

const cardLabel = (text: string) =>
    text
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line !== '' && line !== 'Configure') ?? '';

const suggestedLabels = async (group: Locator) => {
    const texts = await group.locator('[aria-pressed]').allInnerTexts();
    return texts.map(cardLabel);
};

const openSuggested = async (page: Page) => {
    const group = page.getByRole('group', { name: 'Suggested chart types' });
    const change = page.getByRole('button', { name: 'Change chart type' });
    const choose = page.getByRole('button', { name: 'Choose chart type' });
    // The gallery often opens with the chart. Wait for that before clicking,
    // or a late open is missed and the click looks for a button that is not there.
    if (!(await group.isVisible())) {
        await group.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {
            /* still on the config step */
        });
    }
    if (!(await group.isVisible())) {
        const configure = page
            .getByRole('button', { name: 'Configure', exact: true })
            .first();
        if (await configure.isVisible()) await configure.click();
        await expect(group.or(change).or(choose)).toBeVisible();
        if (!(await group.isVisible())) {
            if (await change.isVisible()) await change.click();
            else await choose.click();
        }
    }
    await expect(group).toBeVisible();
    return group;
};

const runCase = async (page: Page, item: Case) => {
    await openTable(page, item.table);
    for (const field of item.fields) {
        await selectField(page, field);
    }
    await runQuery(page);
    await showChart(page);
    await settle(page, item);
    if (item.map?.filledCountries) {
        await expect
            .poll(
                () =>
                    page
                        .locator(
                            '.leaflet-overlay-pane path.leaflet-interactive',
                        )
                        .count(),
                { timeout: 30_000 },
            )
            .toBeGreaterThan(10);
    }
    const labels = await suggestedLabels(await openSuggested(page));
    expect(labels).toEqual(item.suggested);
};

test.describe('Chart type recommender', () => {
    test.beforeEach(async ({ page, api }) => {
        await page.addInitScript(keepAutoFetchOff);
        await loginAs(api.raw, SEED_USERS.admin);
    });

    for (const item of cases) {
        test(item.name, async ({ page }) => {
            await runCase(page, item);
        });
    }

    test('stays on pie after the user switches and re-runs', async ({
        page,
    }) => {
        await runCase(page, cases[0]);
        await page.getByRole('button', { name: 'Other chart types' }).click();
        await page
            .getByRole('button', { name: 'Pie chart', exact: true })
            .click();
        await expect
            .poll(async () => (await readChart(page)).chartConfig.type)
            .toBe('pie');
        await selectField(page, orders('Status'));
        await runQuery(page);
        await expect
            .poll(async () => (await readChart(page)).chartConfig.type, {
                timeout: 45_000,
            })
            .toBe('pie');
    });

    test('opens a saved chart on its saved type', async ({ page, api }) => {
        const response = await api.post(
            `/api/v1/projects/${SEED_PROJECT.project_uuid}/saved`,
            {
                data: {
                    name: `Saved table ${Date.now()}`,
                    description: 'Chart recommender e2e',
                    tableName: 'orders',
                    metricQuery: {
                        exploreName: 'orders',
                        dimensions: ['orders_status'],
                        metrics: ['orders_unique_order_count'],
                        filters: {},
                        sorts: [
                            { fieldId: 'orders_status', descending: false },
                        ],
                        limit: 500,
                        tableCalculations: [],
                        additionalMetrics: [],
                        customDimensions: [],
                    },
                    chartConfig: { type: 'table' },
                    tableConfig: { columnOrder: [] },
                    pivotConfig: { columns: [] },
                },
            },
        );
        expect(response.status()).toBe(200);
        const { uuid } = await json<{ uuid: string }>(response);
        await page.goto(
            `/projects/${SEED_PROJECT.project_uuid}/saved/${uuid}/edit`,
        );
        await expect(page.getByTestId('page-spinner')).toHaveCount(0);
        await expect(
            page.getByText('Loading results', { exact: true }),
        ).toHaveCount(0);
        const settled = await settledExplorer(page, {
            quietMs: 1500,
            timeoutMs: 45_000,
        });
        expect(JSON.parse(settled.chart).chartConfig.type).toBe('table');
    });
});
