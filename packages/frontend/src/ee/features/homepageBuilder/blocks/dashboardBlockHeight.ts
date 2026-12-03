import {
    type DashboardTab,
    type DashboardTile,
    type HomepageDashboardBlockHeight,
} from '@lightdash/common';
import {
    DEFAULT_ROW_HEIGHT,
    getTilesOutsideHiddenTabs,
    GRID_MARGIN,
    groupTilesByTab,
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

/** Tiles that start inside the visible height: the rest wait for "Show more". */
export const getTilesWithinHeight = (
    tiles: DashboardTile[],
    heightPx: number,
): DashboardTile[] => tiles.filter((tile) => tile.y * GRID_ROW_PX < heightPx);

export const doTilesOverflowHeight = (
    tiles: DashboardTile[],
    heightPx: number,
): boolean => tiles.some((tile) => (tile.y + tile.h) * GRID_ROW_PX > heightPx);

/** The tiles the dashboard shows for the tab the viewer is on. */
export const getTilesOnActiveTab = (
    tiles: DashboardTile[],
    tabs: DashboardTab[],
    activeTabUuid: string | undefined,
): DashboardTile[] => {
    const visibleTabs = tabs.filter((tab) => !tab.hidden);
    // One visible tab or none: the dashboard shows a single grid
    if (visibleTabs.length < 2) return getTilesOutsideHiddenTabs(tiles, tabs);
    return (
        groupTilesByTab(tiles, tabs).get(
            activeTabUuid ?? visibleTabs[0].uuid,
        ) ?? []
    );
};
