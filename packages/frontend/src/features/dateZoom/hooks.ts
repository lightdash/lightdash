import {
    getTileControl,
    hasReservedParameterReference,
    isDashboardChartTileType,
    type DateZoomConfig,
} from '@lightdash/common';
import { useMemo } from 'react';
import {
    selectChartZoomableFieldsByTileUuid,
    selectDashboardTiles,
    selectTileParameterReferences,
    useDashboardSelector,
} from '../dashboard/store';

/**
 * Chart tiles a control can touch: those that expose a zoomable date field
 * (a date/timestamp dimension the chart queries) OR reference the reserved
 * `date_zoom` parameter in custom SQL (param-only, no field to re-grain).
 * Each carries the control it is currently attached to (for conflict display).
 */
export const useEligibleDateZoomTiles = (
    config: DateZoomConfig,
    controlUuid: string,
) => {
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const chartZoomableFieldsByTileUuid = useDashboardSelector(
        selectChartZoomableFieldsByTileUuid,
    );
    // Param-only tiles (custom SQL referencing `${ld.parameters.date_zoom}` but
    // no re-grainable date field) are also affected by a control's grain.
    const tileParameterReferences = useDashboardSelector(
        selectTileParameterReferences,
    );
    return useMemo(() => {
        return (dashboardTiles ?? [])
            .filter(isDashboardChartTileType)
            .map((tile) => {
                const zoomableFields =
                    chartZoomableFieldsByTileUuid[tile.uuid] ?? [];
                const isParamOnly =
                    zoomableFields.length === 0 &&
                    hasReservedParameterReference(
                        tileParameterReferences?.[tile.uuid] ?? [],
                    );
                const otherControl = getTileControl(config, tile.uuid);
                const conflictControl =
                    otherControl && otherControl.uuid !== controlUuid
                        ? otherControl
                        : undefined;
                const label =
                    (tile.properties.title?.length
                        ? tile.properties.title
                        : tile.properties.chartName) || 'Untitled chart';
                return {
                    tile,
                    tabUuid: tile.tabUuid ?? undefined,
                    zoomableFields,
                    isParamOnly,
                    conflictControl,
                    label,
                };
            })
            .filter(
                ({ zoomableFields, isParamOnly }) =>
                    zoomableFields.length > 0 || isParamOnly,
            );
    }, [
        dashboardTiles,
        chartZoomableFieldsByTileUuid,
        tileParameterReferences,
        config,
        controlUuid,
    ]);
};

export type EligibleDateZoomTile = ReturnType<
    typeof useEligibleDateZoomTiles
>[number];
