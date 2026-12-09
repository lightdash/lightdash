import {
    DashboardTileTypes,
    QueryHistoryStatus,
    type DashboardChartTile,
} from '@lightdash/common';
import { createCanvas, loadImage } from 'canvas';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { afterEach, test, vi } from 'vitest';
import { examples } from './examples';
import { dashboardLayout } from './layout';
import { render } from './render';
import { ExportSource } from './source';

const { dashboard } = examples;
const [bar, pie] = dashboard.charts;

test('composes the chart marks in their saved dashboard tiles', async () => {
    const png = render(dashboard, 'png', 'canvas');
    const image = await loadImage(png);
    assert.deepEqual([image.width, image.height], [1400, 400]);
    const ctx = createCanvas(image.width, image.height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    for (const [tile, color] of [
        [bar, [252, 132, 82]],
        [pie, [84, 112, 198]],
    ] as const) {
        const { x, y, width, height } = tile.plot;
        const { data } = ctx.getImageData(x, y, width, height);
        let matching = 0;
        for (let i = 0; i < data.length; i += 4) {
            if (
                data[i] === color[0] &&
                data[i + 1] === color[1] &&
                data[i + 2] === color[2]
            )
                matching += 1;
        }
        assert.ok(matching > 1000, 'expected series color inside tile');
    }
});

test.skipIf(spawnSync('pdftotext', ['-v']).error)(
    'creates a single correctly sized PDF with selectable pie labels inside the right tile',
    () => {
        const pdf = render(dashboard, 'pdf', 'canvas');
        assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
        const text = spawnSync('pdftotext', ['-bbox', '-', '-'], {
            input: pdf,
            encoding: 'utf8',
        });
        assert.equal(text.status, 0);
        assert.equal(text.stdout.match(/<page\b/g)?.length, 1);
        assert.match(
            text.stdout,
            /<page width="1050(?:\.0+)?" height="300(?:\.0+)?">/,
        );
        const label = text.stdout.match(
            /<word xMin="([\d.]+)"[^>]*>75\.25%<\/word>/,
        );
        assert.ok(label, 'missing donut percentage');
        assert.ok(
            Number(label[1]) >= (pie.plot.x * 72) / 96,
            'pie label was moved to the first tile',
        );
    },
);

test('rejects unsupported dashboard content and excessive dimensions before drawing', () => {
    const tile: DashboardChartTile = {
        uuid: 'test-chart',
        type: DashboardTileTypes.SAVED_CHART,
        tabUuid: null,
        x: 0,
        y: 0,
        w: 18,
        h: 6,
        properties: { savedChartUuid: 'chart' },
    };
    const layout = {
        tabs: [],
        filters: { dimensions: [], metrics: [], tableCalculations: [] },
        tiles: [tile],
    };
    assert.deepEqual(dashboardLayout(layout).tiles[0].box, bar.frame?.box);
    assert.throws(
        () => dashboardLayout({ ...layout, tiles: [tile, tile] }),
        /Overlapping/,
    );
    assert.throws(
        () => dashboardLayout({ ...layout, tiles: [{ ...tile, h: 500 }] }),
        /megapixel/,
    );
    assert.throws(
        () =>
            dashboardLayout({
                ...layout,
                tiles: [
                    {
                        ...tile,
                        type: DashboardTileTypes.MARKDOWN,
                        properties: { title: 'Note', content: 'Contents' },
                    },
                ],
            }),
        /Unsupported dashboard tile/,
    );
    assert.throws(
        () =>
            render(
                {
                    ...dashboard,
                    charts: [
                        {
                            ...bar,
                            frame: {
                                box: bar.frame!.box,
                                title: 'Very long title '.repeat(30),
                            },
                        },
                    ],
                },
                'png',
                'canvas',
            ),
        /Wrapped dashboard titles/,
    );
});

test('validates instance URL and content identifiers before issuing a request', async () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    assert.throws(
        () => new ExportSource('http://example.test', 'test', uuid),
        /HTTPS/,
    );
    assert.throws(
        () => new ExportSource('https://example.test', 'test', '..'),
        /UUID/,
    );
    const source = new ExportSource('https://example.test', 'test', uuid);
    await assert.rejects(source.load('chart', '..'), /UUID/);
});

afterEach(() => vi.unstubAllGlobals());

test('rejects a tabbed dashboard before querying any charts', async () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    const tabs = [
        { uuid: 'first', name: 'Revenue', order: 0 },
        { uuid: 'second', name: 'Signups', order: 1 },
    ];
    const tiles = tabs.map((tab) => ({
        uuid: tab.uuid,
        type: DashboardTileTypes.SAVED_CHART,
        tabUuid: tab.uuid,
        x: 0,
        y: 0,
        w: 18,
        h: 6,
        properties: { savedChartUuid: uuid },
    }));
    const fetchDashboard = vi.fn(async () =>
        Response.json({
            status: 'ok',
            results: {
                uuid,
                tabs,
                tiles,
                filters: { dimensions: [], metrics: [], tableCalculations: [] },
            },
        }),
    );
    vi.stubGlobal('fetch', fetchDashboard);
    const source = new ExportSource('https://example.test', 'test', uuid);
    await assert.rejects(
        source.load('dashboard', uuid),
        /Tabbed dashboards need the browser export/,
    );
    assert.equal(fetchDashboard.mock.calls.length, 1);
});

test('fetches every result page and rejects partial query results', async () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    const urls: URL[] = [];
    let incomplete = false;
    vi.stubGlobal('fetch', async (url: URL) => {
        urls.push(url);
        let results: object;
        if (url.pathname.endsWith(`/saved/${uuid}`)) {
            results = {
                ...bar.chart,
                name: 'Bar',
                resolvedColorPalette: { colors: bar.palette },
            };
        } else if (url.pathname.endsWith('/query/chart')) {
            results = {
                queryUuid: uuid,
                chartVisualization: bar.chart,
                metricQuery: bar.data.query,
                fields: bar.data.fields,
                usedParametersValues: {},
            };
        } else {
            const page = Number(url.searchParams.get('page'));
            results = {
                status: QueryHistoryStatus.READY,
                totalResults: 2,
                columns: bar.data.fields,
                rows: [bar.data.rows[page - 1]],
                nextPage: page === 1 && !incomplete ? 2 : null,
            };
        }
        return Response.json({ status: 'ok', results });
    });
    const load = () =>
        new ExportSource('https://example.test', 'test', uuid).load(
            'chart',
            uuid,
        );
    assert.deepEqual(
        (await load()).charts[0].data.rows,
        bar.data.rows.slice(0, 2),
    );
    assert.deepEqual(
        urls
            .filter((url) => url.searchParams.has('page'))
            .map((url) => url.searchParams.get('page')),
        ['1', '2'],
    );
    incomplete = true;
    await assert.rejects(load(), /Incomplete query result/);
});
