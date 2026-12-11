import {
    CartesianSeriesType,
    ChartKind,
    ChartType,
    MapChartType,
    MERGE_TABLE_NAME,
    assertUnreachable,
    getItemLabelWithoutTableName,
    isCompleteLayout,
    isCustomDimension,
    isDimension,
    recommendChartTypes,
    type ChartConfig,
    type ChartRecommendation,
    type ChartRecommendationInput,
    type ItemsMap,
    type MetricQuery,
    type RecommendationDimension,
    type ResultRow,
    type Series,
} from '@lightdash/common';
import {
    EMPTY_CARTESIAN_CHART_CONFIG,
    buildCartesianSeries,
    buildValidCartesianConfig,
    getAvailableCartesianFields,
    repairCartesianLayout,
    toStackType,
    type CartesianTypeOptions,
} from '@lightdash/visualization/editor';
import { derived } from '../../utils/changeOrigin';
import {
    explorerActions,
    selectChartType,
    selectPivotConfig,
    type ExplorerStoreDispatch,
    type ExplorerStoreState,
} from './store';

const sameIds = (left: string[], right: string[]) =>
    left.length === right.length &&
    left.every((id, index) => id === right[index]);

/** The result set belongs to the query currently being edited. */
export const selectionMatches = (
    query: MetricQuery,
    resultsQuery: MetricQuery,
) =>
    sameIds(query.dimensions, resultsQuery.dimensions) &&
    sameIds(query.metrics, resultsQuery.metrics) &&
    sameIds(
        query.tableCalculations.map(({ name }) => name),
        resultsQuery.tableCalculations.map(({ name }) => name),
    );

const countDistinct = (rows: ResultRow[], fieldId: string): number => {
    const seen = new Set<string>();
    for (const row of rows) {
        const raw = row[fieldId]?.value?.raw;
        if (raw === null || raw === undefined || raw === '') continue;
        const key =
            raw instanceof Date
                ? raw.toISOString()
                : typeof raw === 'object'
                  ? JSON.stringify(raw)
                  : String(raw);
        seen.add(key);
    }
    return seen.size;
};

/**
 * Selected fields, plus cardinality from the result rows when they are loaded.
 * Returns null when a selected dimension cannot be classified yet.
 */
export const buildChartRecommendationInput = ({
    metricQuery,
    itemsMap,
    rows,
}: {
    metricQuery: MetricQuery | undefined;
    itemsMap: ItemsMap | undefined;
    rows: ResultRow[] | undefined;
}): ChartRecommendationInput | null => {
    if (!metricQuery || !itemsMap) return null;
    if (metricQuery.exploreName === MERGE_TABLE_NAME) return null;

    const dimensions: RecommendationDimension[] = [];
    for (const fieldId of metricQuery.dimensions) {
        const item = itemsMap[fieldId];
        if (!item) return null;
        if (isCustomDimension(item)) {
            dimensions.push({
                fieldId,
                type: 'custom',
                name: item.name,
                label: getItemLabelWithoutTableName(item),
            });
            continue;
        }
        if (!isDimension(item)) return null;
        dimensions.push({
            fieldId,
            type: item.type,
            name: item.name,
            label: getItemLabelWithoutTableName(item),
        });
    }

    const distinctCounts: Record<string, number> = {};
    const columnValues: Record<string, unknown[]> = {};
    if (rows) {
        for (const dimension of dimensions) {
            distinctCounts[dimension.fieldId] = countDistinct(
                rows,
                dimension.fieldId,
            );
            columnValues[dimension.fieldId] = rows.map(
                (row) => row[dimension.fieldId]?.value?.raw,
            );
        }
    }

    return {
        dimensions,
        metrics: [
            ...metricQuery.metrics.map((fieldId) => ({ fieldId })),
            ...metricQuery.tableCalculations.map(({ name }) => ({
                fieldId: name,
            })),
        ],
        rowCount: rows?.length,
        distinctCounts: rows ? distinctCounts : undefined,
        columnValues: rows ? columnValues : undefined,
    };
};

export const chartRecommendationsFor = (
    args: Parameters<typeof buildChartRecommendationInput>[0],
): ChartRecommendation[] => {
    const input = buildChartRecommendationInput(args);
    return input === null ? [] : recommendChartTypes(input);
};

const chartTypeForKind = (kind: ChartKind): ChartType => {
    switch (kind) {
        case ChartKind.TABLE:
            return ChartType.TABLE;
        case ChartKind.BIG_NUMBER:
            return ChartType.BIG_NUMBER;
        case ChartKind.PIE:
            return ChartType.PIE;
        case ChartKind.FUNNEL:
            return ChartType.FUNNEL;
        case ChartKind.TREEMAP:
            return ChartType.TREEMAP;
        case ChartKind.GAUGE:
            return ChartType.GAUGE;
        case ChartKind.MAP:
            return ChartType.MAP;
        case ChartKind.SANKEY:
            return ChartType.SANKEY;
        case ChartKind.CUSTOM:
            return ChartType.CUSTOM;
        case ChartKind.DATA_APP_VIZ:
            return ChartType.DATA_APP_VIZ;
        case ChartKind.LINE:
        case ChartKind.AREA:
        case ChartKind.HORIZONTAL_BAR:
        case ChartKind.VERTICAL_BAR:
        case ChartKind.SCATTER:
        case ChartKind.MIXED:
            return ChartType.CARTESIAN;
        default:
            return assertUnreachable(kind, 'Unknown chart kind');
    }
};

const cartesianOptionsFor = (
    recommendation: ChartRecommendation,
): CartesianTypeOptions | null => {
    switch (recommendation.kind) {
        case ChartKind.HORIZONTAL_BAR:
            return {
                type: CartesianSeriesType.BAR,
                flipAxes: true,
                hasAreaStyle: false,
            };
        case ChartKind.VERTICAL_BAR:
            return {
                type: CartesianSeriesType.BAR,
                flipAxes: false,
                hasAreaStyle: false,
            };
        case ChartKind.LINE:
            return {
                type: CartesianSeriesType.LINE,
                flipAxes: false,
                hasAreaStyle: false,
            };
        case ChartKind.AREA:
            // Area is a line series with a fill. A bare cartesian config
            // otherwise falls back to bar inside buildCartesianSeries.
            return {
                type: CartesianSeriesType.LINE,
                flipAxes: false,
                hasAreaStyle: true,
            };
        case ChartKind.SCATTER:
            return {
                type: CartesianSeriesType.SCATTER,
                flipAxes: false,
                hasAreaStyle: false,
            };
        default:
            return null;
    }
};

type RecommendationResults = {
    rows: ResultRow[];
    metricQuery?: MetricQuery;
    hasFetchedAllRows?: boolean;
    fieldOrigins?: Parameters<
        typeof buildCartesianSeries
    >[0]['resultsData']['fieldOrigins'];
};

type ApplyChartRecommendationArgs = {
    recommendation: ChartRecommendation;
    /** `recommended` is the automatic first-result apply and is not an undo step. */
    origin: 'user' | 'recommended';
    dispatch: ExplorerStoreDispatch;
    getState: () => ExplorerStoreState;
    setCartesianType: (value: CartesianTypeOptions | undefined) => void;
    setStacking: (value: boolean | undefined) => void;
    getInputs: () => {
        resultsData: RecommendationResults | undefined;
        itemsMap: ItemsMap | undefined;
        columnOrder: string[];
        unsavedMetricQuery?: MetricQuery;
    };
};

// Area is a filled line, and the chart builder stacks any series that has a
// fill. Apply that the same way the Area tile does.
const stacksSeries = (recommendation: ChartRecommendation) =>
    recommendation.kind === ChartKind.AREA || recommendation.stacked === true;

const cartesianConfigFor = (
    recommendation: ChartRecommendation,
    cartesian: CartesianTypeOptions,
    inputs: ReturnType<ApplyChartRecommendationArgs['getInputs']>,
): ChartConfig | null => {
    const metricQuery =
        inputs.unsavedMetricQuery ?? inputs.resultsData?.metricQuery;
    const itemsMap = inputs.itemsMap;
    const fields = getAvailableCartesianFields({
        metricQuery,
        itemsMap,
        columnOrder: inputs.columnOrder,
    });
    const pivot = new Set(recommendation.pivotFieldIds);
    const measureIds = [
        ...(metricQuery?.metrics ?? []),
        ...(metricQuery?.tableCalculations.map(({ name }) => name) ?? []),
    ];
    const xField =
        fields.sortedDimensions.find((fieldId) => !pivot.has(fieldId)) ??
        fields.sortedDimensions[0];
    const yField =
        measureIds.length > 0
            ? measureIds.slice(0, 4)
            : fields.sortedDimensions
                  .filter((fieldId) => fieldId !== xField)
                  .slice(0, 1);
    const repaired = repairCartesianLayout({
        layout: {
            ...EMPTY_CARTESIAN_CHART_CONFIG.layout,
            xField,
            yField,
            flipAxes: cartesian.flipAxes,
        },
        availableFields: fields.availableFields,
        availableDimensions: fields.availableDimensions,
        availableMetrics:
            fields.availableMetrics.length > 0
                ? fields.availableMetrics
                : measureIds,
    });
    const layout = {
        ...repaired,
        flipAxes: cartesian.flipAxes,
        stack: toStackType(stacksSeries(recommendation)),
    };
    const results = inputs.resultsData;
    if (
        !isCompleteLayout(layout) ||
        !results ||
        results.hasFetchedAllRows === false ||
        results.rows.length === 0
    ) {
        return null;
    }

    // Unpivoted rows have no pivot groups yet. Build the series for the
    // kind anyway so line and area do not fall back to bar, then let the
    // cartesian editor refill the groups once the pivoted query returns.
    const build = (pivotKeys: string[] | undefined): Series[] =>
        buildCartesianSeries({
            layout,
            existingSeries: undefined,
            isStacked: stacksSeries(recommendation),
            pivotKeys,
            resultsData: results,
            itemsMap,
            columnLimit: undefined,
            referenceLines: [],
            cartesianType: cartesian,
        });
    let series = build(
        recommendation.pivotFieldIds.length > 0
            ? recommendation.pivotFieldIds
            : undefined,
    );
    if (series.length === 0) series = build(undefined);
    if (series.length === 0) return null;

    return {
        type: ChartType.CARTESIAN,
        config: buildValidCartesianConfig({
            layout,
            eChartsConfig: {
                ...EMPTY_CARTESIAN_CHART_CONFIG.eChartsConfig,
                series,
            },
            conditionalFormattings: [],
            metadata: undefined,
            tooltip: undefined,
            tooltipSort: undefined,
            rowLimit: undefined,
            columnLimit: undefined,
        }),
    };
};

/** Area map config for a region-code recommendation. Null for every other kind. */
const areaMapConfigFor = (
    recommendation: ChartRecommendation,
): ChartConfig | null => {
    const areaMap = recommendation.areaMap;
    if (!areaMap) return null;
    return {
        type: ChartType.MAP,
        config: {
            locationType: MapChartType.AREA,
            mapType: areaMap.mapType,
            locationFieldId: areaMap.locationFieldId,
            valueFieldId: areaMap.valueFieldId,
            // Copied from the match. The world map defaults to alpha-3, which
            // draws nothing when the column is alpha-2.
            geoJsonPropertyKey: areaMap.geoJsonPropertyKey,
        },
    };
};

/**
 * Scatter size and colour. Only the automatic apply writes them; choosing
 * the map later leaves those fields unset.
 */
const mapConfigFor = (
    recommendation: ChartRecommendation,
    origin: 'user' | 'recommended',
): ChartConfig | null => {
    const area = areaMapConfigFor(recommendation);
    if (area) return area;
    const scatterMap = recommendation.scatterMap;
    if (origin !== 'recommended' || !scatterMap) return null;
    return {
        type: ChartType.MAP,
        config: {
            locationType: MapChartType.SCATTER,
            latitudeFieldId: scatterMap.latitudeFieldId,
            longitudeFieldId: scatterMap.longitudeFieldId,
            sizeFieldId: scatterMap.sizeFieldId,
            // Absent colour keeps the map's default single colour.
            ...(scatterMap.valueFieldId !== undefined
                ? { valueFieldId: scatterMap.valueFieldId }
                : {}),
        },
    };
};

/**
 * Move the chart onto a recommendation. The series type, the built config
 * and the pivot are one update: `setChartType` restores a cached config,
 * and a later update does not reseed an editor that already has an owner.
 */
export const applyChartRecommendation = ({
    recommendation,
    origin,
    dispatch,
    getState,
    setCartesianType,
    setStacking,
    getInputs,
}: ApplyChartRecommendationArgs) => {
    const run = () => {
        const desiredType = chartTypeForKind(recommendation.kind);
        const desiredPivot = recommendation.pivotFieldIds;
        const currentPivot = selectPivotConfig(getState())?.columns ?? [];
        const pivotChanged =
            desiredPivot.length > 0 && !sameIds(currentPivot, desiredPivot);
        if (
            recommendation.kind === ChartKind.TABLE &&
            selectChartType(getState()) === desiredType &&
            sameIds(currentPivot, desiredPivot)
        ) {
            if (origin === 'recommended') {
                dispatch(explorerActions.setChartTypeSource('recommended'));
                dispatch(
                    explorerActions.setRecommendedChartKind(
                        recommendation.kind,
                    ),
                );
            }
            return;
        }

        const cartesian = cartesianOptionsFor(recommendation);
        if (cartesian) {
            setCartesianType(cartesian);
            setStacking(stacksSeries(recommendation));
        } else {
            setCartesianType(undefined);
            setStacking(undefined);
        }

        // One update: setChartType otherwise restores an empty cartesian
        // config and notifies listeners before the series and pivot land,
        // so the chart is seeded without a series type.
        const chartConfig = cartesian
            ? cartesianConfigFor(recommendation, cartesian, getInputs())
            : mapConfigFor(recommendation, origin);
        dispatch(
            explorerActions.setChartType({
                chartType: desiredType,
                ...(chartConfig ? { chartConfig } : {}),
                // Only a recommendation that splits the chart sets columns.
                // An empty list would turn "no pivot" into a stored pivot.
                ...(desiredPivot.length > 0
                    ? { pivotColumns: desiredPivot }
                    : {}),
            }),
        );
        if (origin === 'recommended') {
            dispatch(explorerActions.setChartTypeSource('recommended'));
            dispatch(
                explorerActions.setRecommendedChartKind(recommendation.kind),
            );
        }
        // The query that produced these rows had no pivot. One re-fetch,
        // only for the automatic apply, loads the groups. A saved chart and
        // a chart the user has configured never reach this with origin
        // `recommended`. The same pivot does not ask again.
        if (origin === 'recommended' && pivotChanged) {
            dispatch(explorerActions.requestQueryExecution());
        }
    };

    if (origin === 'recommended') derived(run);
    else run();
};
