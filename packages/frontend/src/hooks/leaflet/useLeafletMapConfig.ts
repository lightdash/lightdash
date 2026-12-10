import {
    getItemLabelWithoutTableName,
    isNumericItem,
    MapChartLocation,
    MapChartType,
    MapHexbinAggregation,
    MapHexbinSizingMode,
    MapHexbinValueBasis,
    MapTileBackground,
    type ItemsMap,
    type MapFieldConfig,
    type ResultRow,
} from '@lightdash/common';
import { useComputedColorScheme, useMantineTheme } from '@mantine/core';
import { useMemo } from 'react';
import { isMapVisualizationConfig } from '../../components/LightdashVisualization/types';
import {
    useVisualizationConfig,
    useVisualizationInputs,
} from '../../components/LightdashVisualization/useVisualizationContext';
import { type MapExtent } from '../../providers/Explorer/types';

type Args = {
    isInDashboard: boolean;
};

export type ScatterPoint = {
    lat: number;
    lon: number;
    value: number | null;
    stringValue: string | null;
    displayValue: string | number;
    sizeValue: number;
    rowData: Record<string, any>;
};

export type RegionData = {
    name: string;
    value: number;
    stringValue: string | null;
    rowData: Record<string, any>;
};

// Field info for rendering in tooltips
export type TooltipFieldInfo = {
    fieldId: string;
    label: string;
    visible: boolean;
};

export type TileConfig = {
    url: string | null;
    attribution: string;
    isProxied?: boolean;
};

export type LeafletMapConfig = {
    scatterData: ScatterPoint[] | null;
    regionData: RegionData[] | null;
    isLatLong: boolean;
    locationType: MapChartType;
    mapType: MapChartLocation;
    geoJsonUrl: string | null;
    // Property key to match in GeoJSON features (e.g., 'name', 'ISO3166-1-Alpha-3')
    geoJsonPropertyKey: string;
    // Map extent (position and zoom level)
    extent: MapExtent;
    // True if the extent came from a saved chart (not defaults)
    hasSavedExtent: boolean;
    colors: {
        primary: string;
        scale: string[];
    };
    minBubbleSize: number;
    maxBubbleSize: number;
    sizeRange: {
        min: number;
        max: number;
        formattedMin: string;
        formattedMax: string;
    } | null;
    sizeFieldLabel: string | null;
    heatmapConfig: {
        radius: number;
        blur: number;
        opacity: number;
    };
    hexbinConfig: {
        opacity: number;
        sizingMode: MapHexbinSizingMode;
        /** Resolution to use when sizingMode === FIXED. */
        fixedResolution: number;
        valueBasis: MapHexbinValueBasis;
        aggregation: MapHexbinAggregation;
        showEmptyBins: boolean;
        /** Hex6 or hex8 color string for empty-bin fill, or null = outline only. */
        emptyBinColor: string | null;
    };
    tile: TileConfig;
    tileBackground: MapTileBackground;
    backgroundColor: string | null;
    // Color for regions with no matching data (area maps)
    noDataColor: string;
    // Opacity for scatter and area map data layers (0.1 to 1)
    dataLayerOpacity: number;
    showLegend: boolean;
    valueRange: {
        min: number;
        max: number;
        // using formatted min/max instead of nesting so the changes are easier to track
        formattedMin: string;
        formattedMax: string;
    } | null;
    valueFieldLabel: string | null;
    // The field ID used for location matching (for deriving labels)
    locationFieldId: string | null;
    // Field configuration for tooltips
    tooltipFields: TooltipFieldInfo[];
    // Categorical color support
    isCategoricalColor: boolean;
    uniqueStringValues: string[] | null;
    colorOverrides: Record<string, string>;
};

const getGeoJsonUrl = (
    mapType: MapChartLocation,
    customUrl?: string,
): string | null => {
    if (mapType === MapChartLocation.CUSTOM) {
        if (!customUrl) {
            // Custom region selected but no URL provided - return null to clear shapes
            return null;
        }
        const isExternalUrl =
            customUrl.startsWith('http://') || customUrl.startsWith('https://');
        if (isExternalUrl) {
            return `/api/v1/geojson-proxy?url=${encodeURIComponent(customUrl)}`;
        }
        return customUrl;
    }

    switch (mapType) {
        case MapChartLocation.USA:
            return '/geojson/us-states.geojson';
        case MapChartLocation.WORLD:
            return '/geojson/countries.geojson';
        default:
            return '/geojson/countries.geojson';
    }
};

const getMapCenter = (mapType: MapChartLocation): [number, number] => {
    switch (mapType) {
        case MapChartLocation.USA:
            return [39.8283, -98.5795]; // Center of USA
        case MapChartLocation.EUROPE:
            return [54.526, 15.2551]; // Center of Europe
        case MapChartLocation.WORLD:
        default:
            return [20, 0]; // Center of world
    }
};

const getMapZoom = (mapType: MapChartLocation): number => {
    switch (mapType) {
        case MapChartLocation.USA:
            return 4;
        case MapChartLocation.EUROPE:
            return 4;
        case MapChartLocation.WORLD:
        default:
            return 2;
    }
};

const CARTO_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

export const getTileConfig = (
    background: MapTileBackground | undefined,
): TileConfig => {
    switch (background) {
        case MapTileBackground.NONE:
            return {
                url: null,
                attribution: '',
            };

        // NOTE: Esri World Imagery is used under fair-use terms.
        // If usage increases, switch to a licensed or self-hosted provider.
        case MapTileBackground.SATELLITE:
            return {
                url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
                attribution:
                    'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
            };

        case MapTileBackground.LIGHT:
            return {
                url: '/map-tiles/light/{z}/{x}/{y}.png',
                isProxied: true,
                attribution: CARTO_ATTRIBUTION,
            };

        case MapTileBackground.DARK:
            return {
                url: '/map-tiles/dark/{z}/{x}/{y}.png',
                isProxied: true,
                attribution: CARTO_ATTRIBUTION,
            };

        case MapTileBackground.VOYAGER:
            return {
                url: '/map-tiles/voyager/{z}/{x}/{y}.png',
                isProxied: true,
                attribution: CARTO_ATTRIBUTION,
            };

        case MapTileBackground.OPENSTREETMAP:
        default:
            return {
                url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
                attribution:
                    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            };
    }
};

type LeafletSeriesAndLegendArgs = {
    isLatLong: boolean;
    resultsData: { rows?: ResultRow[] } | null | undefined;
    itemsMap: ItemsMap | undefined;
    latitudeFieldId: string | undefined;
    longitudeFieldId: string | undefined;
    locationFieldId: string | undefined;
    valueFieldId: string | undefined;
    sizeFieldId: string | undefined;
    fieldConfig: Record<string, MapFieldConfig> | undefined;
};

type LeafletSeriesAndLegend = {
    scatterData: ScatterPoint[] | null;
    regionData: RegionData[] | null;
    valueRange: LeafletMapConfig['valueRange'];
    sizeRange: LeafletMapConfig['sizeRange'];
    valueFieldLabel: string | null;
    sizeFieldLabel: string | null;
    isCategoricalColor: boolean;
    uniqueStringValues: string[] | null;
};

const computeLeafletSeriesAndLegend = ({
    isLatLong,
    resultsData,
    itemsMap,
    latitudeFieldId,
    longitudeFieldId,
    locationFieldId,
    valueFieldId,
    sizeFieldId,
    fieldConfig,
}: LeafletSeriesAndLegendArgs): LeafletSeriesAndLegend => {
    let scatterData: ScatterPoint[] | null = null;
    let regionData: RegionData[] | null = null;

    if (resultsData?.rows && resultsData.rows.length > 0) {
        if (isLatLong) {
            // Scatter plot mode
            const mappedData = resultsData.rows
                .map((row) => {
                    if (!latitudeFieldId || !longitudeFieldId) return null;

                    const lat = Number(row[latitudeFieldId]?.value.raw);
                    const lon = Number(row[longitudeFieldId]?.value.raw);

                    // Handle value field - support both numeric and non-numeric values
                    const rawValue = valueFieldId
                        ? row[valueFieldId]?.value.raw
                        : 1;
                    const numericValue = Number(rawValue);
                    // Check for null/undefined/empty explicitly since Number(null) = 0, Number('') = 0
                    const isNumeric =
                        rawValue !== null &&
                        rawValue !== undefined &&
                        rawValue !== '' &&
                        !isNaN(numericValue);
                    const value = isNumeric ? numericValue : null;
                    const displayValue = valueFieldId
                        ? (row[valueFieldId]?.value.formatted ??
                          row[valueFieldId]?.value.raw ??
                          rawValue)
                        : 1;

                    // Use sizeFieldId if set, otherwise use constant size
                    const sizeValue = sizeFieldId
                        ? Number(row[sizeFieldId]?.value.raw)
                        : 1;

                    if (isNaN(lat) || isNaN(lon)) return null;

                    return {
                        lat,
                        lon,
                        value,
                        stringValue:
                            !isNumeric &&
                            rawValue !== null &&
                            rawValue !== undefined &&
                            rawValue !== ''
                                ? String(rawValue)
                                : null,
                        displayValue,
                        sizeValue: isNaN(sizeValue) ? 1 : sizeValue,
                        rowData: row as Record<string, any>,
                    };
                })
                .filter((d): d is NonNullable<typeof d> => d !== null);
            scatterData = mappedData;
        } else {
            // Choropleth mode
            regionData = resultsData.rows
                .map((row) => {
                    if (!locationFieldId) return null;

                    const locationCell = row[locationFieldId]?.value;
                    const locationRaw =
                        locationCell?.raw ?? locationCell?.formatted;
                    const locationName =
                        typeof locationRaw === 'string' ||
                        typeof locationRaw === 'number'
                            ? String(locationRaw).trim()
                            : '';
                    const rawRegionValue = valueFieldId
                        ? row[valueFieldId]?.value.raw
                        : 1;
                    const numericRegionValue = Number(rawRegionValue);
                    const isRegionValueNumeric =
                        rawRegionValue !== null &&
                        rawRegionValue !== undefined &&
                        rawRegionValue !== '' &&
                        !isNaN(numericRegionValue);

                    if (!locationName) return null;

                    return {
                        name: locationName,
                        value: isRegionValueNumeric ? numericRegionValue : 0,
                        stringValue:
                            !isRegionValueNumeric &&
                            rawRegionValue !== null &&
                            rawRegionValue !== undefined &&
                            rawRegionValue !== ''
                                ? String(rawRegionValue)
                                : null,
                        rowData: row as Record<string, any>,
                    };
                })
                .filter((d): d is RegionData => d !== null);
        }
    }

    // Calculate value range for legend (includes both raw and formatted values)
    let valueRange: LeafletMapConfig['valueRange'] = null;
    let sizeRange: LeafletMapConfig['sizeRange'] = null;
    if (scatterData && scatterData.length > 0) {
        // Single pass to find min/max for both value and size
        let minPoint: (ScatterPoint & { value: number }) | null = null;
        let maxPoint: (ScatterPoint & { value: number }) | null = null;
        let minSizePoint = scatterData[0];
        let maxSizePoint = scatterData[0];

        for (const point of scatterData) {
            // Track size range (keep the point reference for formatted values)
            if (point.sizeValue < minSizePoint.sizeValue) minSizePoint = point;
            if (point.sizeValue > maxSizePoint.sizeValue) maxSizePoint = point;

            // Track value range (only for numeric values)
            if (point.value !== null) {
                if (!minPoint || point.value < minPoint.value) {
                    minPoint = point as ScatterPoint & { value: number };
                }
                if (!maxPoint || point.value > maxPoint.value) {
                    maxPoint = point as ScatterPoint & { value: number };
                }
            }
        }

        // Only set valueRange when valueFieldId is set, otherwise all points
        // have displayValue: 1 and the legend would show a meaningless "1 - 1" range
        if (minPoint && maxPoint && valueFieldId) {
            valueRange = {
                min: Math.min(minPoint.value, 0),
                max: Math.max(maxPoint.value, 1),
                formattedMin: String(minPoint.displayValue),
                formattedMax: String(maxPoint.displayValue),
            };
        }

        // Only set sizeRange when sizeFieldId is set
        if (sizeFieldId) {
            const formattedMinSize =
                minSizePoint.rowData[sizeFieldId]?.value?.formatted ??
                String(minSizePoint.sizeValue);
            const formattedMaxSize =
                maxSizePoint.rowData[sizeFieldId]?.value?.formatted ??
                String(maxSizePoint.sizeValue);
            sizeRange = {
                min: Math.min(minSizePoint.sizeValue, 0),
                max: Math.max(maxSizePoint.sizeValue, 1),
                formattedMin: formattedMinSize,
                formattedMax: formattedMaxSize,
            };
        }
    } else if (regionData && regionData.length > 0 && valueFieldId) {
        // Single pass to find min/max values and their regions
        let minRegion = regionData[0];
        let maxRegion = regionData[0];
        for (const region of regionData) {
            if (region.value < minRegion.value) minRegion = region;
            if (region.value > maxRegion.value) maxRegion = region;
        }
        valueRange = {
            min: minRegion.value,
            max: maxRegion.value,
            formattedMin:
                minRegion.rowData[valueFieldId]?.value?.formatted ??
                String(minRegion.value),
            formattedMax:
                maxRegion.rowData[valueFieldId]?.value?.formatted ??
                String(maxRegion.value),
        };
    }

    // Get value field label for legend (use custom label from fieldConfig if set)
    let valueFieldLabel: string | null = null;
    if (valueFieldId && itemsMap?.[valueFieldId]) {
        const customLabel = fieldConfig?.[valueFieldId]?.label;
        if (customLabel) {
            valueFieldLabel = customLabel;
        } else {
            valueFieldLabel = getItemLabelWithoutTableName(
                itemsMap[valueFieldId],
            );
        }
    }

    // Get size field label for legend (use custom label from fieldConfig if set)
    let sizeFieldLabel: string | null = null;
    if (sizeFieldId && itemsMap?.[sizeFieldId]) {
        const customLabel = fieldConfig?.[sizeFieldId]?.label;
        if (customLabel) {
            sizeFieldLabel = customLabel;
        } else {
            sizeFieldLabel = getItemLabelWithoutTableName(
                itemsMap[sizeFieldId],
            );
        }
    }

    // Determine if color field is categorical (non-numeric)
    const valueItem = valueFieldId ? itemsMap?.[valueFieldId] : undefined;
    const isCategoricalColor = !!valueItem && !isNumericItem(valueItem);

    // Compute all unique string values for categorical coloring
    let uniqueStringValues: string[] | null = null;
    if (isCategoricalColor) {
        const seen = new Set<string>();
        const data = scatterData ?? regionData ?? [];
        for (const point of data) {
            if (point.stringValue && !seen.has(point.stringValue)) {
                seen.add(point.stringValue);
            }
        }
        uniqueStringValues = Array.from(seen).sort();
    }

    return {
        scatterData,
        regionData,
        valueRange,
        sizeRange,
        valueFieldLabel,
        sizeFieldLabel,
        isCategoricalColor,
        uniqueStringValues,
    };
};

const useLeafletMapConfig = ({
    isInDashboard: _isInDashboard,
}: Args): LeafletMapConfig | null => {
    const visualizationConfig = useVisualizationConfig();
    const { resultsData, itemsMap } = useVisualizationInputs();
    const theme = useMantineTheme();
    const colorScheme = useComputedColorScheme();

    const chartConfig = useMemo(() => {
        if (!isMapVisualizationConfig(visualizationConfig)) return null;
        return visualizationConfig.chartConfig;
    }, [visualizationConfig]);

    return useMemo(() => {
        if (!chartConfig) return null;

        const {
            mapType: configMapType,
            customGeoJsonUrl,
            locationType,
            latitudeFieldId,
            longitudeFieldId,
            locationFieldId,
            geoJsonPropertyKey: configGeoJsonPropertyKey,
            valueFieldId,
            colorRange,
            defaultZoom,
            defaultCenterLat,
            defaultCenterLon,
            minBubbleSize,
            maxBubbleSize,
            sizeFieldId,
            heatmapConfig,
            hexbinConfig,
            tileBackground,
            darkModeTileBackground,
            backgroundColor,
            noDataColor,
            dataLayerOpacity,
            showLegend,
            colorOverrides: configColorOverrides,
            fieldConfig,
        } = chartConfig.validConfig || {};

        // Helper to check if a field is a lat/lon field (should be excluded from tooltips)
        const isLatLonField = (fieldId: string): boolean => {
            // First check if it's the selected lat/lon field
            if (fieldId === latitudeFieldId || fieldId === longitudeFieldId) {
                return true;
            }
            // Then check by label pattern
            const item = itemsMap?.[fieldId];
            if (!item) return false;
            const label = getItemLabelWithoutTableName(item).toLowerCase();
            return (
                label === 'lat' ||
                label === 'latitude' ||
                label === 'lon' ||
                label === 'long' ||
                label === 'longitude'
            );
        };

        // Build tooltip field info from itemsMap and fieldConfig, excluding lat/lon fields
        const tooltipFields: TooltipFieldInfo[] = itemsMap
            ? Object.entries(itemsMap)
                  .filter(([fieldId]) => !isLatLonField(fieldId))
                  .map(([fieldId, item]) => {
                      const config: MapFieldConfig | undefined =
                          fieldConfig?.[fieldId];

                      const defaultLabel = getItemLabelWithoutTableName(item);
                      const label = config?.label || defaultLabel;

                      const visible = config?.visible !== false;
                      return { fieldId, label, visible };
                  })
            : [];

        const mapType = configMapType || MapChartLocation.WORLD;
        const isLatLong =
            !locationType ||
            locationType === MapChartType.SCATTER ||
            locationType === MapChartType.HEATMAP ||
            locationType === MapChartType.HEXBIN;

        const {
            scatterData,
            regionData,
            valueRange,
            sizeRange,
            valueFieldLabel,
            sizeFieldLabel,
            isCategoricalColor,
            uniqueStringValues,
        } = computeLeafletSeriesAndLegend({
            isLatLong,
            resultsData,
            itemsMap,
            latitudeFieldId,
            longitudeFieldId,
            locationFieldId,
            valueFieldId,
            sizeFieldId,
            fieldConfig,
        });

        // Calculate extent - use saved values if provided, otherwise defaults based on map type
        const hasSavedExtent =
            defaultCenterLat !== undefined && defaultCenterLon !== undefined;
        const defaultCenter = getMapCenter(mapType);
        const extent: MapExtent = {
            lat: hasSavedExtent ? defaultCenterLat : defaultCenter[0],
            lng: hasSavedExtent ? defaultCenterLon : defaultCenter[1],
            zoom: defaultZoom ?? getMapZoom(mapType),
        };

        const colorOverrides = configColorOverrides ?? {};

        return {
            scatterData,
            regionData,
            isLatLong,
            locationType: locationType || MapChartType.SCATTER,
            mapType,
            geoJsonUrl: getGeoJsonUrl(mapType, customGeoJsonUrl),
            // Determine the geoJsonPropertyKey to use
            // For custom maps, use configured key directly
            // For built-in maps, validate against known property keys
            geoJsonPropertyKey: (() => {
                // For custom maps, use the configured key directly (no whitelist)
                if (mapType === MapChartLocation.CUSTOM) {
                    return configGeoJsonPropertyKey || 'name';
                }

                // Define valid keys for each built-in map type
                const usaValidKeys = ['code', 'name'];
                const worldValidKeys = [
                    'ISO3166-1-Alpha-3',
                    'ISO3166-1-Alpha-2',
                    'name',
                ];

                if (mapType === MapChartLocation.USA) {
                    if (
                        configGeoJsonPropertyKey &&
                        usaValidKeys.includes(configGeoJsonPropertyKey)
                    ) {
                        return configGeoJsonPropertyKey;
                    }
                    return 'code';
                }
                // For world/other, use configured key if valid for world, otherwise default to ISO3
                if (
                    configGeoJsonPropertyKey &&
                    worldValidKeys.includes(configGeoJsonPropertyKey)
                ) {
                    return configGeoJsonPropertyKey;
                }
                return 'ISO3166-1-Alpha-3';
            })(),
            extent,
            hasSavedExtent,
            colors: {
                primary: colorRange?.[0] || theme.colors.blue[6],
                scale: colorRange || [
                    theme.colors.blue[1],
                    theme.colors.blue[3],
                    theme.colors.blue[5],
                    theme.colors.blue[7],
                    theme.colors.blue[9],
                ],
            },
            minBubbleSize: minBubbleSize ?? 2,
            maxBubbleSize: maxBubbleSize ?? 8,
            sizeRange,
            sizeFieldLabel,
            heatmapConfig: {
                radius: heatmapConfig?.radius ?? 25,
                blur: heatmapConfig?.blur ?? 15,
                opacity: heatmapConfig?.opacity ?? 0.6,
            },
            hexbinConfig: {
                opacity: hexbinConfig?.opacity ?? 0.7,
                sizingMode:
                    hexbinConfig?.sizingMode ?? MapHexbinSizingMode.DYNAMIC,
                fixedResolution: hexbinConfig?.fixedResolution ?? 4,
                valueBasis:
                    hexbinConfig?.valueBasis ?? MapHexbinValueBasis.COUNT,
                aggregation:
                    hexbinConfig?.aggregation ?? MapHexbinAggregation.SUM,
                showEmptyBins: hexbinConfig?.showEmptyBins ?? false,
                emptyBinColor: hexbinConfig?.emptyBinColor ?? null,
            },
            tile: getTileConfig(
                colorScheme === 'dark'
                    ? (darkModeTileBackground ?? MapTileBackground.DARK)
                    : tileBackground,
            ),
            tileBackground:
                colorScheme === 'dark'
                    ? (darkModeTileBackground ?? MapTileBackground.DARK)
                    : (tileBackground ?? MapTileBackground.OPENSTREETMAP),
            backgroundColor: backgroundColor ?? null,
            noDataColor: noDataColor ?? '#f3f3f3',
            dataLayerOpacity: dataLayerOpacity ?? 0.7,
            showLegend: showLegend ?? false,
            valueRange,
            valueFieldLabel,
            locationFieldId: locationFieldId ?? null,
            tooltipFields,
            isCategoricalColor,
            uniqueStringValues,
            colorOverrides,
        };
    }, [chartConfig, resultsData, theme, itemsMap, colorScheme]);
};

export default useLeafletMapConfig;
