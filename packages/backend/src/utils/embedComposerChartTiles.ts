import {
    compareSemverVersions,
    isDashboardComposerChartTile,
    isSemverVersion,
    LightdashSdkVersionHeader,
    LightdashVersionHeader,
    type DashboardTile,
} from '@lightdash/common';
import { type Request } from 'express';

// Older embed clients replace the whole dashboard with an error on this tile
const FIRST_VERSION_WITH_COMPOSER_CHART_TILES = '3.245.0';

export const clientShowsComposerChartTiles = (
    req: Pick<Request, 'header'>,
): boolean => {
    // Iframe embeds, and SDKs too old for their own header, send the app version
    const version =
        req.header(LightdashSdkVersionHeader) ??
        req.header(LightdashVersionHeader);
    return (
        version !== undefined &&
        isSemverVersion(version) &&
        compareSemverVersions(
            version,
            FIRST_VERSION_WITH_COMPOSER_CHART_TILES,
        ) >= 0
    );
};

export const withoutComposerChartTiles = <T extends { tiles: DashboardTile[] }>(
    dashboard: T,
): T => ({
    ...dashboard,
    tiles: dashboard.tiles.filter(
        (tile) => !isDashboardComposerChartTile(tile),
    ),
});
