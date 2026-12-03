import {
    type DashboardTile,
    type HomepageDashboardBlockHeight,
} from '@lightdash/common';
import {
    DEFAULT_ROW_HEIGHT,
    GRID_MARGIN,
} from '../../../../features/dashboardTabs/gridUtils';

const GRID_ROW_PX = DEFAULT_ROW_HEIGHT + GRID_MARGIN[1];

/** Pixels of dashboard a collapsed block shows; null shows all of it. */
export const DASHBOARD_BLOCK_HEIGHT_PX: Record<
    HomepageDashboardBlockHeight,
    number | null
> = {
    compact: 360,
    regular: 560,
    full: null,
};

/** Tiles that start inside the visible height: the rest wait for "Show more". */
export const getTilesWithinHeight = (
    tiles: DashboardTile[],
    heightPx: number,
): DashboardTile[] => tiles.filter((tile) => tile.y * GRID_ROW_PX < heightPx);

export const doTilesOverflowHeight = (
    tiles: DashboardTile[],
    heightPx: number,
): boolean => tiles.some((tile) => (tile.y + tile.h) * GRID_ROW_PX > heightPx);
