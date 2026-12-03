import {
    type DashboardTile,
    type HomepageDashboardBlockHeight,
} from '@lightdash/common';
import {
    DEFAULT_ROW_HEIGHT,
    GRID_MARGIN,
} from '../../../../features/dashboardTabs/gridUtils';

const GRID_ROW_PX = DEFAULT_ROW_HEIGHT + GRID_MARGIN[1];

/**
 * A capped block draws the dashboard smaller, laid out wider, so more of it
 * fits the homepage column.
 */
export const DASHBOARD_BLOCK_ZOOM = 0.8;

/** Pixels of dashboard a collapsed block shows; null shows all of it. */
export const DASHBOARD_BLOCK_HEIGHT_PX: Record<
    HomepageDashboardBlockHeight,
    number | null
> = {
    compact: 360,
    regular: 560,
    full: null,
};

/** True for a tile that starts below the visible height: it waits for "Show more". */
export const startsBelowHeight = (
    tile: Pick<DashboardTile, 'y'>,
    heightPx: number,
): boolean => tile.y * GRID_ROW_PX >= heightPx;
