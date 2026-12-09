import {
    DashboardTileTypes,
    type Dashboard,
    type DashboardChartTile,
} from '@lightdash/common';

export type Box = { x: number; y: number; width: number; height: number };
export type Frame = { box: Box; title: string | null };
export type Placement = { frame: Frame | null; plot: Box };

export const EXPORT_WIDTH = 1400;
export const EXPORT_CHART_HEIGHT = 600;
export const singleChartPlot: Box = {
    x: 20,
    y: 20,
    width: EXPORT_WIDTH - 40,
    height: EXPORT_CHART_HEIGHT - 40,
};

// MinimalDashboard's desktop grid: 36 columns, 55px rows, 10px gutters.
const GUTTER = 10;
const ROW_STRIDE = 65;
const COLUMN_STRIDE = (EXPORT_WIDTH - GUTTER) / 36;
const TILE_INSET = 17; // 1px card border and 16px padding
const TITLE_HEIGHT = 36; // 24px line and 12px gap

export function dashboardLayout(
    dashboard: Pick<
        Dashboard,
        'tabs' | 'parameters' | 'config' | 'filters' | 'tiles'
    >,
) {
    if (dashboard.tabs.length > 0) {
        throw new Error('Tabbed dashboards need the browser export');
    }
    if (
        Object.keys(dashboard.parameters ?? {}).length > 0 ||
        dashboard.config?.dateZoomConfig ||
        dashboard.config?.defaultDateZoomGranularity ||
        dashboard.config?.parameterControls?.length ||
        Object.values(dashboard.filters).some((rules) =>
            rules.some((rule) => rule.required),
        )
    ) {
        throw new Error(
            'Parameter controls, required filters and date zoom need the browser export',
        );
    }
    if (!dashboard.tiles.length || dashboard.tiles.length > 48) {
        throw new Error('The proof of concept supports 1–48 dashboard tiles');
    }

    const tiles = dashboard.tiles.map((tile) => {
        if (
            tile.type !== DashboardTileTypes.SAVED_CHART ||
            !tile.properties.savedChartUuid
        ) {
            throw new Error(
                `Unsupported dashboard tile: ${tile.type} (${tile.uuid})`,
            );
        }
        const { x, y, w, h } = tile;
        if (
            ![x, y, w, h].every(Number.isSafeInteger) ||
            x < 0 ||
            y < 0 ||
            w <= 0 ||
            h <= 0 ||
            x + w > 36
        ) {
            throw new Error('Invalid desktop tile position');
        }
        const box = {
            x: Math.round(x * COLUMN_STRIDE + GUTTER / 2) + GUTTER / 2,
            y: Math.round(y * ROW_STRIDE + GUTTER / 2) + GUTTER / 2,
            width: Math.round(w * COLUMN_STRIDE) - GUTTER,
            height: Math.round(h * ROW_STRIDE) - GUTTER,
        };
        return { tile, chartUuid: tile.properties.savedChartUuid, box };
    });
    for (const [i, { box }] of tiles.entries()) {
        if (
            tiles
                .slice(0, i)
                .some(
                    ({ box: other }) =>
                        box.x < other.x + other.width &&
                        other.x < box.x + box.width &&
                        box.y < other.y + other.height &&
                        other.y < box.y + box.height,
                )
        ) {
            throw new Error(
                'Overlapping dashboard tiles need the browser export',
            );
        }
    }
    const height =
        Math.round(
            Math.max(...dashboard.tiles.map((t) => t.y + t.h)) * ROW_STRIDE,
        ) + GUTTER;
    if (EXPORT_WIDTH * height > 16_000_000) {
        throw new Error(
            'Export exceeds the 16 megapixel proof-of-concept limit',
        );
    }
    return { tiles, height };
}

export function placeTile(
    box: Box,
    tile: DashboardChartTile,
    chartName: string,
): Placement {
    const title = tile.properties.hideTitle
        ? null
        : tile.properties.title || chartName;
    const plot = {
        x: box.x + TILE_INSET,
        y: box.y + TILE_INSET + (title ? TITLE_HEIGHT : 0),
        width: box.width - TILE_INSET * 2,
        height: box.height - TILE_INSET * 2 - (title ? TITLE_HEIGHT : 0),
    };
    if (plot.width < 1 || plot.height < 1)
        throw new Error('Tile is too small to draw');
    return { frame: { box, title }, plot };
}
