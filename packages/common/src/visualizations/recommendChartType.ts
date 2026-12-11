import { DimensionType } from '../types/field';
import { ChartKind, MapChartLocation } from '../types/savedCharts';
import {
    US_STATE_CODES,
    WORLD_ISO2_CODES,
    WORLD_ISO3_CODES,
} from './areaMapCodes';

/**
 * Chart-type recommendation from the shape of the selected fields.
 *
 * The ranking follows the data-to-viz decision tree. Two cutoffs are
 * heuristics and are not from data-to-viz: {@link MANY_CATEGORIES_THRESHOLD}
 * and {@link FEW_CATEGORIES_THRESHOLD}. {@link MAX_SPLIT_GROUPS} follows the
 * spaghetti-plot guideline on data-to-viz.
 */

/**
 * A single category plus one metric is drawn as a horizontal bar once there
 * are more categories than this. Not from data-to-viz.
 */
export const MANY_CATEGORIES_THRESHOLD = 10;

/**
 * A pie chart is only compatible with one category and one metric when there
 * are at most this many categories. Not from data-to-viz.
 */
export const FEW_CATEGORIES_THRESHOLD = 6;

/**
 * A line or bar split by more groups than this is hard to read.
 * From the data-to-viz spaghetti-plot caveat: "With more than a few (~5?)
 * groups this kind of graphic gets really hard to read."
 * https://www.data-to-viz.com/caveat/spaghetti.html
 */
export const MAX_SPLIT_GROUPS = 5;

/**
 * Labels recognised as latitude or longitude. Same list as `findFieldIdByName`
 * in `packages/frontend/src/features/visualization/store/mapSelectors.ts`.
 */
const LATITUDE_LABELS = ['latitude', 'lat'];
const LONGITUDE_LABELS = ['longitude', 'lon', 'long'];

/**
 * Whole words that can name a country or US-state code field. `region` and
 * `province` are omitted: the built-in shapes only join countries and US states.
 * Matched as tokens, so `status` and `statement_id` do not qualify.
 */
const REGION_NAME_TOKENS = new Set(['country', 'nation', 'state']);

export type RecommendationDimension = {
    fieldId: string;
    /**
     * A warehouse dimension type, or `custom` for a custom dimension.
     * Custom dimensions are treated as categories (string-like).
     */
    type: DimensionType | 'custom';
    /** Warehouse or custom-dimension name, without the table. */
    name: string;
    /** Item label without the table name, for latitude and longitude. */
    label: string;
};

/** Area map to apply when the values are region codes the built-in shapes join. */
export type RecommendedAreaMap = {
    locationFieldId: string;
    valueFieldId: string;
    mapType: MapChartLocation.WORLD | MapChartLocation.USA;
    /**
     * GeoJSON property the shapes join on. Set for alpha-3 as well as alpha-2:
     * the world map otherwise defaults to alpha-3, and a two-letter column draws nothing.
     */
    geoJsonPropertyKey: 'ISO3166-1-Alpha-3' | 'ISO3166-1-Alpha-2' | 'code';
};

/**
 * Scatter map size and colour. `valueFieldId` is "Color based on" and
 * `sizeFieldId` is "Size based on". Colour is omitted when the map keeps
 * the default single colour. Null when the selection has no obvious assignment.
 */
export type RecommendedScatterMap = {
    latitudeFieldId: string;
    longitudeFieldId: string;
    sizeFieldId: string;
    valueFieldId?: string;
};

export type RecommendationMetric = {
    fieldId: string;
};

export type ChartRecommendationInput = {
    dimensions: RecommendationDimension[];
    /**
     * Metrics and table calculations. Table calculations count as numeric
     * measures, so callers should pass them here rather than as dimensions.
     */
    metrics: RecommendationMetric[];
    /**
     * Result row count. When a column has no distinct count, this stands in
     * for it: a column cannot have more distinct values than there are rows,
     * so it can only overestimate cardinality.
     */
    rowCount?: number;
    /** Distinct value counts for the result set, keyed by field id. */
    distinctCounts?: Record<string, number>;
    /**
     * Raw column values, including nulls, only when every result row is loaded.
     * Absent until then, so a region field cannot be classified as codes.
     */
    columnValues?: Record<string, unknown[]>;
};

export type ChartRecommendation = {
    kind: ChartKind;
    /** Pivot column field ids. Empty when the chart is not split. */
    pivotFieldIds: string[];
    /**
     * Whether cartesian series should stack. Null when the kind is not a
     * stacked or grouped cartesian chart.
     */
    stacked: boolean | null;
    /** Set when the top pick is an area map. Null for every other kind. */
    areaMap: RecommendedAreaMap | null;
    /** Set when a scatter map has an obvious size and colour. Null otherwise. */
    scatterMap: RecommendedScatterMap | null;
};

const recommend = (
    kind: ChartKind,
    options: {
        pivotFieldIds?: string[];
        stacked?: boolean | null;
        areaMap?: RecommendedAreaMap | null;
        scatterMap?: RecommendedScatterMap | null;
    } = {},
): ChartRecommendation => ({
    kind,
    pivotFieldIds: options.pivotFieldIds ?? [],
    stacked: options.stacked ?? null,
    areaMap: options.areaMap ?? null,
    scatterMap: options.scatterMap ?? null,
});

const isCategory = (dimension: RecommendationDimension) =>
    dimension.type === 'custom' ||
    dimension.type === DimensionType.STRING ||
    dimension.type === DimensionType.BOOLEAN;

const isTime = (dimension: RecommendationDimension) =>
    dimension.type === DimensionType.DATE ||
    dimension.type === DimensionType.TIMESTAMP;

const isNumericDimension = (dimension: RecommendationDimension) =>
    dimension.type === DimensionType.NUMBER;

const labelOf = (dimension: RecommendationDimension) =>
    dimension.label.trim().toLowerCase();

const nameTokens = (value: string): string[] =>
    value
        .trim()
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length > 0);

/** Country or US-state field, by name or label. Not `region` or `province`. */
const looksLikeRegionField = (dimension: RecommendationDimension) =>
    [dimension.name, dimension.label].some((value) =>
        nameTokens(value).some((token) => REGION_NAME_TOKENS.has(token)),
    );

/** More than half of the non-null values. A tie is not a majority. */
const isMajority = (count: number, total: number) => count * 2 > total;

type AreaMapShape =
    | {
          outcome: 'apply';
          mapType: MapChartLocation.WORLD | MapChartLocation.USA;
          geoJsonPropertyKey: RecommendedAreaMap['geoJsonPropertyKey'];
      }
    | { outcome: 'ambiguous' };

/**
 * World, US, or ambiguous when most non-null values are codes the shapes join.
 * The map lowercases both sides of the join, so the check is case-insensitive.
 * Names and a missing column fall through. Unrecognised values count only
 * toward that majority, not toward which map wins.
 *
 * A two-letter code can be a country and a US state. A code that is only a
 * state, or only a country, decides the map. When both kinds appear, the
 * larger count wins, and a tie is ambiguous. Alpha-3 wins a tie with alpha-2,
 * because that is the world map's default join key.
 */
const areaMapForValues = (
    values: unknown[] | undefined,
): AreaMapShape | null => {
    if (!values) return null;
    const present = values.filter(
        (value) => value !== null && value !== undefined && value !== '',
    );
    if (present.length === 0) return null;
    let recognised = 0;
    let iso3 = 0;
    let iso2 = 0;
    let stateOnly = 0;
    let countryOnly = 0;
    for (const value of present) {
        const text =
            typeof value === 'string' || typeof value === 'number'
                ? String(value).trim()
                : '';
        const code = /^[A-Za-z]{2,3}$/.test(text) ? text.toUpperCase() : '';
        const isIso3 = code.length === 3 && WORLD_ISO3_CODES.has(code);
        const isIso2 = code.length === 2 && WORLD_ISO2_CODES.has(code);
        const isState = code.length === 2 && US_STATE_CODES.has(code);
        if (isIso3 || isIso2 || isState) {
            recognised += 1;
            if (isIso3) iso3 += 1;
            if (isIso2) iso2 += 1;
            if (isState && !isIso2) stateOnly += 1;
            if ((isIso2 || isIso3) && !isState) countryOnly += 1;
        }
    }
    if (!isMajority(recognised, present.length)) return null;
    const usa: AreaMapShape = {
        outcome: 'apply',
        mapType: MapChartLocation.USA,
        geoJsonPropertyKey: 'code',
    };
    const world: AreaMapShape = {
        outcome: 'apply',
        mapType: MapChartLocation.WORLD,
        geoJsonPropertyKey:
            iso2 > iso3 ? 'ISO3166-1-Alpha-2' : 'ISO3166-1-Alpha-3',
    };
    if (stateOnly > 0 && countryOnly === 0) return usa;
    if (countryOnly > 0 && stateOnly === 0) return world;
    if (stateOnly > countryOnly) return usa;
    if (countryOnly > stateOnly) return world;
    return { outcome: 'ambiguous' };
};

/**
 * Distinct values when the caller counted them, otherwise the row count as
 * an upper bound. Undefined when neither is known.
 */
const cardinalityOf = (
    fieldId: string,
    input: ChartRecommendationInput,
): number | undefined => {
    const distinct = input.distinctCounts?.[fieldId];
    if (typeof distinct === 'number' && Number.isFinite(distinct)) {
        return distinct;
    }
    if (typeof input.rowCount === 'number' && Number.isFinite(input.rowCount)) {
        return input.rowCount;
    }
    return undefined;
};

/** True only when the loaded rows show more groups than a split can show clearly. */
const splitIsTooWide = (fieldId: string, input: ChartRecommendationInput) => {
    const count = cardinalityOf(fieldId, input);
    return count !== undefined && count > MAX_SPLIT_GROUPS;
};

const dedupe = (items: ChartRecommendation[]): ChartRecommendation[] => {
    const seen = new Set<ChartKind>();
    return items.filter((item) => {
        if (seen.has(item.kind)) return false;
        seen.add(item.kind);
        return true;
    });
};

/**
 * Ranked native chart kinds that can draw this selection. The first entry is
 * the one to apply automatically. Funnel is never included. Gauge is included
 * only as an alternate for a single metric, never as the top pick. Library
 * chart types are not part of this list.
 *
 * Grouped and stacked bars are both {@link ChartKind.VERTICAL_BAR}. The list
 * keeps one bar, and `stacked` says which form to apply (grouped is the
 * default when both would fit).
 */
export const recommendChartTypes = (
    input: ChartRecommendationInput,
): ChartRecommendation[] => {
    const { dimensions, metrics } = input;
    if (dimensions.length === 0 && metrics.length === 0) return [];

    const hasLatitude = dimensions.some((dimension) =>
        LATITUDE_LABELS.includes(labelOf(dimension)),
    );
    const hasLongitude = dimensions.some((dimension) =>
        LONGITUDE_LABELS.includes(labelOf(dimension)),
    );
    if (hasLatitude && hasLongitude) {
        const latitude = dimensions.find((dimension) =>
            LATITUDE_LABELS.includes(labelOf(dimension)),
        );
        const longitude = dimensions.find((dimension) =>
            LONGITUDE_LABELS.includes(labelOf(dimension)),
        );
        const others = dimensions.filter(
            (dimension) => dimension !== latitude && dimension !== longitude,
        );
        // Size and colour only when the assignment is unambiguous.
        let scatterMap: RecommendedScatterMap | null = null;
        if (
            latitude &&
            longitude &&
            others.length === 1 &&
            metrics.length === 1
        ) {
            scatterMap = {
                latitudeFieldId: latitude.fieldId,
                longitudeFieldId: longitude.fieldId,
                sizeFieldId: metrics[0].fieldId,
                valueFieldId: others[0].fieldId,
            };
        } else if (
            latitude &&
            longitude &&
            others.length === 0 &&
            metrics.length === 2
        ) {
            scatterMap = {
                latitudeFieldId: latitude.fieldId,
                longitudeFieldId: longitude.fieldId,
                sizeFieldId: metrics[0].fieldId,
                valueFieldId: metrics[1].fieldId,
            };
        } else if (
            latitude &&
            longitude &&
            others.length === 0 &&
            metrics.length === 1
        ) {
            scatterMap = {
                latitudeFieldId: latitude.fieldId,
                longitudeFieldId: longitude.fieldId,
                sizeFieldId: metrics[0].fieldId,
            };
        }
        return [
            recommend(ChartKind.MAP, { scatterMap }),
            recommend(ChartKind.TABLE),
        ];
    }

    // One country or US-state field, and the loaded values are codes.
    if (metrics.length >= 1 && dimensions.length === 1) {
        const [only] = dimensions;
        const shape = isCategory(only)
            ? areaMapForValues(input.columnValues?.[only.fieldId])
            : null;
        if (only && looksLikeRegionField(only) && shape) {
            const cardinality = cardinalityOf(only.fieldId, input);
            const many =
                metrics.length === 1 &&
                cardinality !== undefined &&
                cardinality > MANY_CATEGORIES_THRESHOLD;
            const bar = many
                ? ChartKind.HORIZONTAL_BAR
                : ChartKind.VERTICAL_BAR;
            const barPick = recommend(bar, { stacked: false });
            const table = recommend(ChartKind.TABLE);
            // No code is only a state or only a country, or those counts tie.
            // Suggest the map and leave the automatic pick on the bar.
            if (shape.outcome === 'ambiguous') {
                return [barPick, recommend(ChartKind.MAP), table];
            }
            return [
                recommend(ChartKind.MAP, {
                    areaMap: {
                        locationFieldId: only.fieldId,
                        valueFieldId: metrics[0].fieldId,
                        mapType: shape.mapType,
                        geoJsonPropertyKey: shape.geoJsonPropertyKey,
                    },
                }),
                barPick,
                table,
            ];
        }
    }

    const times = dimensions.filter(isTime);
    const categories = dimensions.filter(isCategory);
    const numbers = dimensions.filter(isNumericDimension);
    const metricCount = metrics.length;
    const timeCount = times.length;
    const categoryCount = categories.length;
    const numberCount = numbers.length;

    if (metricCount === 0) {
        if (
            numberCount === 2 &&
            categoryCount === 0 &&
            timeCount === 0 &&
            dimensions.length === 2
        ) {
            return [
                recommend(ChartKind.SCATTER),
                recommend(ChartKind.TABLE),
                recommend(ChartKind.VERTICAL_BAR, { stacked: false }),
            ];
        }
        return [recommend(ChartKind.TABLE)];
    }

    if (timeCount === 0 && categoryCount === 0 && numberCount === 0) {
        if (metricCount === 1) {
            return [
                recommend(ChartKind.BIG_NUMBER),
                recommend(ChartKind.GAUGE),
                recommend(ChartKind.TABLE),
            ];
        }
        return [
            recommend(ChartKind.TABLE),
            recommend(ChartKind.BIG_NUMBER),
            recommend(ChartKind.SCATTER),
        ];
    }

    if (
        numberCount === 1 &&
        metricCount === 1 &&
        categoryCount === 0 &&
        timeCount === 0 &&
        dimensions.length === 1
    ) {
        return [
            recommend(ChartKind.SCATTER),
            recommend(ChartKind.TABLE),
            recommend(ChartKind.VERTICAL_BAR, { stacked: false }),
        ];
    }

    if (
        timeCount >= 1 &&
        categoryCount === 2 &&
        numberCount === 0 &&
        metricCount === 1
    ) {
        const pivotFieldIds = [categories[0].fieldId];
        const split = [
            recommend(ChartKind.LINE, { pivotFieldIds, stacked: false }),
            recommend(ChartKind.AREA, { pivotFieldIds, stacked: true }),
        ];
        return splitIsTooWide(categories[0].fieldId, input)
            ? [recommend(ChartKind.TABLE), ...split]
            : [...split, recommend(ChartKind.TABLE)];
    }

    if (
        timeCount >= 1 &&
        categoryCount === 1 &&
        numberCount === 0 &&
        metricCount >= 1
    ) {
        const pivotFieldIds = [categories[0].fieldId];
        const split = [
            recommend(ChartKind.LINE, { pivotFieldIds, stacked: false }),
            recommend(ChartKind.AREA, { pivotFieldIds, stacked: true }),
            recommend(ChartKind.VERTICAL_BAR, { pivotFieldIds, stacked: true }),
        ];
        return splitIsTooWide(categories[0].fieldId, input)
            ? [recommend(ChartKind.TABLE), ...split]
            : [...split, recommend(ChartKind.TABLE)];
    }

    if (
        timeCount >= 1 &&
        categoryCount === 0 &&
        numberCount === 0 &&
        metricCount >= 1
    ) {
        return [
            recommend(ChartKind.LINE, { stacked: false }),
            recommend(ChartKind.AREA, { stacked: false }),
            recommend(ChartKind.VERTICAL_BAR, { stacked: false }),
            recommend(ChartKind.TABLE),
        ];
    }

    if (
        categoryCount === 1 &&
        metricCount === 1 &&
        timeCount === 0 &&
        numberCount === 0 &&
        dimensions.length === 1
    ) {
        const cardinality = cardinalityOf(categories[0].fieldId, input);
        const many =
            cardinality !== undefined &&
            cardinality > MANY_CATEGORIES_THRESHOLD;
        const few =
            cardinality !== undefined &&
            cardinality <= FEW_CATEGORIES_THRESHOLD;
        const bar = many ? ChartKind.HORIZONTAL_BAR : ChartKind.VERTICAL_BAR;
        const otherBar = many ? ChartKind.VERTICAL_BAR : null;
        return dedupe([
            recommend(bar, { stacked: false }),
            ...(otherBar === null
                ? []
                : [recommend(otherBar, { stacked: false })]),
            ...(few ? [recommend(ChartKind.PIE)] : []),
            recommend(ChartKind.TREEMAP),
            recommend(ChartKind.TABLE),
        ]);
    }

    if (
        categoryCount === 1 &&
        metricCount >= 2 &&
        timeCount === 0 &&
        numberCount === 0 &&
        dimensions.length === 1
    ) {
        // Grouped and stacked bars are one kind. Apply grouped; stacking stays
        // available from the chart config.
        return [
            recommend(ChartKind.VERTICAL_BAR, { stacked: false }),
            recommend(ChartKind.TABLE),
        ];
    }

    if (
        categoryCount === 2 &&
        metricCount === 1 &&
        timeCount === 0 &&
        numberCount === 0 &&
        dimensions.length === 2
    ) {
        const groupedBar = recommend(ChartKind.VERTICAL_BAR, {
            pivotFieldIds: [categories[1].fieldId],
            stacked: false,
        });
        return splitIsTooWide(categories[1].fieldId, input)
            ? [
                  recommend(ChartKind.TREEMAP),
                  recommend(ChartKind.TABLE),
                  groupedBar,
                  recommend(ChartKind.SANKEY),
              ]
            : [
                  groupedBar,
                  recommend(ChartKind.TREEMAP),
                  recommend(ChartKind.SANKEY),
                  recommend(ChartKind.TABLE),
              ];
    }

    if (categoryCount >= 3 && metricCount >= 1) {
        return [
            recommend(ChartKind.TREEMAP),
            recommend(ChartKind.TABLE),
            recommend(ChartKind.SANKEY),
        ];
    }

    return [recommend(ChartKind.TABLE)];
};

/**
 * True when the top pick can change once result rows are known.
 * Cardinality chooses a horizontal bar, and region codes choose an area map.
 * A date split by too many groups also waits on a distinct count.
 */
export const chartRecommendationNeedsResultRows = (
    input: ChartRecommendationInput,
): boolean => {
    const { dimensions, metrics } = input;
    const times = dimensions.filter(isTime);
    const categories = dimensions.filter(isCategory);
    const numbers = dimensions.filter(isNumericDimension);
    if (
        metrics.length >= 1 &&
        dimensions.length === 1 &&
        categories.length === 1 &&
        looksLikeRegionField(categories[0])
    ) {
        return true;
    }
    if (
        categories.length === 1 &&
        metrics.length === 1 &&
        times.length === 0 &&
        numbers.length === 0 &&
        dimensions.length === 1
    ) {
        return true;
    }
    if (
        times.length >= 1 &&
        categories.length >= 1 &&
        categories.length <= 2 &&
        numbers.length === 0 &&
        metrics.length >= 1 &&
        dimensions.length === times.length + categories.length
    ) {
        return true;
    }
    if (
        categories.length === 2 &&
        metrics.length === 1 &&
        times.length === 0 &&
        numbers.length === 0 &&
        dimensions.length === 2
    ) {
        return true;
    }
    return false;
};
