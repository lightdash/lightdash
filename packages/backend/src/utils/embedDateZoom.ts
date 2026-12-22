import {
    getDateZoomXAxisFieldId,
    normalizeDateZoomConfig,
    resolveTileDateZoom,
    type ChartConfig,
    type DashboardDAO,
    type DateZoom,
    type Explore,
} from '@lightdash/common';

/** The zoom a tile runs at with no viewer changes: its control's saved grain, else the dashboard default. */
export const getSavedTileDateZoom = ({
    dashboard,
    tileUuid,
    chartConfig,
    explore,
}: {
    dashboard: Pick<DashboardDAO, 'config'>;
    tileUuid: string;
    chartConfig: ChartConfig;
    explore: Explore;
}): DateZoom | undefined => {
    const { config } = dashboard;
    return resolveTileDateZoom({
        config: normalizeDateZoomConfig(config),
        tileUuid,
        runtimeGranularities: {},
        globalGranularity: config?.isDateZoomDisabled
            ? undefined
            : config?.defaultDateZoomGranularity,
        defaultXAxisFieldId: getDateZoomXAxisFieldId(chartConfig, explore),
    });
};
