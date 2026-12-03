import {
    DashboardTileTypes,
    getMissingRequiredDashboardParameters,
    getDashboardTileParameterOverrides,
    isParameterControlLockedInEmbed,
    omitDisallowedParameterValues,
    reconcileDashboardControlOrder,
    isReservedParameterName,
    stripOverridesForLockedFiltersOnTab,
    type DashboardFilters,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type SortField,
} from '@lightdash/common';
import { createSelector } from '@reduxjs/toolkit';
import { isEqual, omit } from 'es-toolkit/compat';
import { type DashboardStoreState } from '.';
import { applyParameterLabelOverrides } from '../../../providers/Dashboard/parameterLabelOverrides';
import { getEffectiveControlOrder } from '../../dashboardControls/controlOrder';
import {
    withParameterDataDefaults,
    type ParameterDataDefaults,
} from '../../parameters/utils/parameterDataDefaults';
import { getSavedDateZoomSettings } from './dashboardEditReducer';
import {
    selectControlOrder,
    selectControlSections,
    selectDateZoomConfig,
} from './dashboardEditSelectors';
import {
    selectDashboard,
    selectEmbedDashboard,
} from './dashboardSourceSelectors';
import {
    getParameterControlInputs,
    getDashboardParameterOptionValues,
    getTileDashboardParameterInputs,
} from './parameterControls';

export type TemporaryFilterLocks = {
    /** Saved filters of the query-loaded dashboard (embeds have none) */
    savedFilters: DashboardFilters;
    hasTabs: boolean;
};

// Filters
export const selectDashboardFilters = (state: DashboardStoreState) =>
    state.filters.dashboardFilters;
export const selectRawTemporaryFilters = (state: DashboardStoreState) =>
    state.filters.temporaryFilters;
export const selectHaveFiltersChanged = (state: DashboardStoreState) =>
    state.filters.haveFiltersChanged;
export const selectSavedFilterOverrides = (state: DashboardStoreState) =>
    state.filters.savedFilterOverrides;

/**
 * Strips temporary filters that conflict with a filter locked on the active
 * tab. Derived at read time so they reappear on tabs where nothing is locked.
 */
export const getSafeTemporaryFilters = (
    temporaryFilters: DashboardFilters,
    locks: TemporaryFilterLocks | undefined,
    activeTabUuid: string | undefined,
): { filters: DashboardFilters; droppedCount: number } =>
    locks
        ? stripOverridesForLockedFiltersOnTab(
              locks.savedFilters,
              temporaryFilters,
              activeTabUuid,
              locks.hasTabs,
          )
        : { filters: temporaryFilters, droppedCount: 0 };

export const combineDashboardFilters = (
    dashboardFilters: DashboardFilters,
    temporaryFilters: DashboardFilters,
): DashboardFilters => ({
    dimensions: [
        ...dashboardFilters.dimensions,
        ...temporaryFilters.dimensions,
    ],
    metrics: [...dashboardFilters.metrics, ...temporaryFilters.metrics],
    tableCalculations: [
        ...dashboardFilters.tableCalculations,
        ...temporaryFilters.tableCalculations,
    ],
});

// Parameters
export const selectSavedParameters = (state: DashboardStoreState) =>
    state.parameters.savedParameters;
export const selectDashboardParameters = (state: DashboardStoreState) =>
    state.parameters.parameters;
export const selectParametersHaveChanged = (state: DashboardStoreState) =>
    state.parameters.parametersHaveChanged;
export const selectPinnedParameters = (state: DashboardStoreState) =>
    state.parameters.pinnedParameters;
export const selectHavePinnedParametersChanged = (state: DashboardStoreState) =>
    state.parameters.havePinnedParametersChanged;
export const selectParameterOrder = (state: DashboardStoreState) =>
    state.parameters.parameterOrder;
export const selectHasParameterOrderChanged = (state: DashboardStoreState) =>
    state.parameters.hasParameterOrderChanged;
export const selectTileParameterReferences = (state: DashboardStoreState) =>
    state.parameters.tileParameterReferences;
const selectTileChartSavedParameters = (state: DashboardStoreState) =>
    state.parameters.tileChartSavedParameters;
const selectTileVirtualViewSavedParameters = (state: DashboardStoreState) =>
    state.parameters.tileVirtualViewSavedParameters;
const selectRawParameterDefinitions = (state: DashboardStoreState) =>
    state.parameters.parameterDefinitions;
const selectParameterLabelOverrides = (state: DashboardStoreState) =>
    state.parameters.parameterLabelOverrides;
export const selectParameterDataDefaults = (state: DashboardStoreState) =>
    state.parameters.parameterDataDefaults;

/** Applied values, without empty ones */
export const selectParameterValues = createSelector(
    [selectDashboardParameters],
    (parameters) =>
        Object.entries(parameters).reduce<ParametersValuesMap>(
            (acc, [key, parameter]) => {
                if (
                    parameter.value !== null &&
                    parameter.value !== undefined &&
                    parameter.value !== ''
                ) {
                    acc[key] = parameter.value;
                }
                return acc;
            },
            {},
        ),
);

const selectSavedParameterValues = createSelector(
    [selectSavedParameters],
    (savedParameters): ParametersValuesMap =>
        Object.fromEntries(
            Object.entries(savedParameters).map(([key, parameter]) => [
                key,
                parameter.value,
            ]),
        ),
);

/** Tile queries run with the saved values under the current ones, so labels must too */
export const selectAppliedParameterValues = createSelector(
    [selectSavedParameterValues, selectParameterValues],
    (savedParameterValues, parameterValues): ParametersValuesMap => ({
        ...savedParameterValues,
        ...parameterValues,
    }),
);

/** What the legacy pills show: a data default where the dashboard has no value, saved ones included */
export const selectParameterValuesWithDataDefaults = createSelector(
    [
        selectParameterValues,
        selectSavedParameterValues,
        selectParameterDataDefaults,
    ],
    (
        parameterValues,
        savedParameterValues,
        dataDefaults,
    ): ParametersValuesMap =>
        withParameterDataDefaults(
            parameterValues,
            omit(dataDefaults, Object.keys(savedParameterValues)),
        ),
);

export const selectDashboardParameterDefinitions = createSelector(
    [selectRawParameterDefinitions, selectParameterLabelOverrides],
    (parameterDefinitions, parameterLabelOverrides) =>
        applyParameterLabelOverrides(
            parameterDefinitions,
            parameterLabelOverrides,
        ),
);

export const selectDashboardParameterReferences = createSelector(
    [selectTileParameterReferences],
    (tileParameterReferences) =>
        new Set(Object.values(tileParameterReferences).flat()),
);

const selectTileQueryParameterReferences = (state: DashboardStoreState) =>
    state.parameters.tileQueryParameterReferences;
const selectTileListedParameterReferences = (state: DashboardStoreState) =>
    state.parameters.tileListedParameterReferences;
const selectTileFailedParameterSources = (state: DashboardStoreState) =>
    state.parameters.tileFailedParameterSources;

// A tile counts once it ran, or once it was listed with its saved values
const isTileParameterStateKnown = (
    tileUuid: string,
    queryReferences: Record<string, string[] | null>,
    listedReferences: Record<string, string[]>,
    failedSources: Record<string, string>,
    chartValues: Record<string, ParametersValuesMap>,
    virtualValues: Record<string, ParametersValuesMap>,
) =>
    Object.hasOwn(queryReferences, tileUuid) ||
    (Object.hasOwn(listedReferences, tileUuid) &&
        !Object.hasOwn(failedSources, tileUuid) &&
        Object.hasOwn(chartValues, tileUuid) &&
        Object.hasOwn(virtualValues, tileUuid));

export const selectParameterPicks = (state: DashboardStoreState) =>
    state.parameters.parameterPicks;
export const selectParameterControls = (state: DashboardStoreState) =>
    state.parameters.parameterControls;
export const selectAreParameterControlsSaved = (state: DashboardStoreState) =>
    state.parameters.areParameterControlsSaved;
export const selectSavedParameterControlIds = (state: DashboardStoreState) =>
    state.parameters.savedParameterControlIds;
export const selectHaveParameterControlsChanged = (
    state: DashboardStoreState,
) => state.parameters.haveParameterControlsChanged;

/**
 * The viewer's picks on the current controls. In an embed, as the server runs
 * it, a pick on a control the token keeps from the viewer is ignored, and so is
 * a clear on a parameter the token gives a value for.
 */
export const selectParameterControlPicks = createSelector(
    [
        (state: DashboardStoreState) => state.parameters.parameterControlPicks,
        selectParameterControls,
        selectEmbedDashboard,
    ],
    (controlPicks, controls, embedDashboard) => {
        if (controls === null) return controlPicks;
        const interactivity = embedDashboard?.parameterInteractivity;
        const tokenValues = interactivity?.values ?? {};
        const picks = Object.fromEntries(
            Object.entries(controlPicks).filter(([id, value]) => {
                const control = controls.find((c) => c.id === id);
                if (control === undefined) return false;
                if (embedDashboard === undefined) return true;
                if (isParameterControlLockedInEmbed(interactivity, control))
                    return false;
                return (
                    value !== null ||
                    !Object.keys(control.parameters).some((key) =>
                        Object.hasOwn(tokenValues, key),
                    )
                );
            }),
        );
        return isEqual(picks, controlPicks) ? controlPicks : picks;
    },
);
export const selectParameterTilePicks = (state: DashboardStoreState) =>
    state.parameters.parameterTilePicks;

/**
 * Null with the dashboard-controls flag off, and while the list is only filled
 * from the tiles and unchanged; tiles then take the dashboard-wide values,
 * which a filled list would equal once the tiles have reported.
 */
export const selectParameterControlInputs = createSelector(
    [
        selectParameterControls,
        selectParameterPicks,
        selectAreParameterControlsSaved,
        selectHaveParameterControlsChanged,
        selectRawParameterDefinitions,
        selectParameterControlPicks,
        selectParameterTilePicks,
    ],
    (
        parameterControls,
        parameterPicks,
        areControlsSaved,
        haveControlsChanged,
        parameterDefinitions,
        controlPicks,
        tilePicks,
    ) =>
        parameterControls === null ||
        (!areControlsSaved &&
            !haveControlsChanged &&
            Object.keys(controlPicks).length === 0 &&
            Object.keys(tilePicks).length === 0)
            ? null
            : getParameterControlInputs(
                  parameterControls,
                  parameterPicks,
                  // Loaded definitions are the user's: project and model parameters
                  Object.keys(parameterDefinitions),
                  controlPicks,
                  tilePicks,
              ),
);

/**
 * Values for dashboard-wide requests (exports, deliveries). Backend treats each
 * as an outside value beating a control's own, so with saved controls only the
 * picks go; the legacy path takes the full map, which replaces saved values.
 */
export const selectDashboardWideParameterValues = createSelector(
    [
        selectParameterValues,
        selectParameterControlInputs,
        selectAreParameterControlsSaved,
    ],
    (parameterValues, controlInputs, areControlsSaved): ParametersValuesMap =>
        controlInputs !== null && areControlsSaved
            ? controlInputs.overrides
            : parameterValues,
);

/**
 * The values the dashboard runs with by key, for showing them (the scheduler
 * form): with saved controls, each key's control value with the picks on top.
 */
export const selectDashboardEffectiveParameterValues = createSelector(
    [selectParameterValues, selectParameterControlInputs],
    (parameterValues, controlInputs): ParametersValuesMap =>
        getDashboardParameterOptionValues(controlInputs, parameterValues),
);

// A data default fills a key left without a value: missing only once its lookup came back empty
const isLeftMissing = (
    key: string,
    definitions: ParameterDefinitions,
    dataDefaults: ParameterDataDefaults,
) =>
    definitions[key]?.default_from_dimension === undefined ||
    dataDefaults[key]?.status === 'unavailable';

const NO_TILE_DATA_DEFAULTS: {
    values: ParametersValuesMap;
    isLoading: boolean;
} = { values: {}, isLoading: false };
const LOADING_TILE_DATA_DEFAULTS: typeof NO_TILE_DATA_DEFAULTS = {
    values: {},
    isLoading: true,
};

/**
 * The data defaults one tile's queries take: for each key it has no dashboard
 * value for, as a static default would apply. `isLoading` while such a key is
 * still looked up, so the tile can wait instead of running twice.
 */
// ts-unused-exports:disable-next-line
export const selectTileParameterDataDefaults = (
    state: DashboardStoreState,
    tileUuid: string,
): typeof NO_TILE_DATA_DEFAULTS => {
    if (state.parameters.areProjectDataDefaultsLoading)
        return LOADING_TILE_DATA_DEFAULTS;
    const definitions = selectRawParameterDefinitions(state);
    const dataDefaultKeys = Object.keys(definitions).filter(
        (key) => definitions[key].default_from_dimension !== undefined,
    );
    if (dataDefaultKeys.length === 0) return NO_TILE_DATA_DEFAULTS;
    const dashboardValues = omitDisallowedParameterValues(
        getTileDashboardParameterInputs({
            controlInputs: selectParameterControlInputs(state),
            tileUuid,
            tileParameterReferences: selectTileParameterReferences(state),
            dashboardValues: selectAppliedParameterValues(state),
        }).dashboardValues,
        definitions,
    );
    // Until the tile's references are known (a failed run reports none), any key may be its own
    const references =
        selectTileQueryParameterReferences(state)[tileUuid] ??
        selectTileListedParameterReferences(state)[tileUuid];
    const keptKeys = state.parameters.tileKeptDataDefaultKeys[tileUuid];
    const dataDefaults = selectParameterDataDefaults(state);
    const openKeys = dataDefaultKeys.filter(
        (key) =>
            dashboardValues[key] === undefined &&
            (references === undefined ||
                references.includes(key) ||
                keptKeys?.includes(key)),
    );
    return {
        values: Object.fromEntries(
            openKeys.flatMap((key) => {
                const dataDefault = dataDefaults[key];
                return dataDefault?.status === 'ready'
                    ? [[key, dataDefault.value]]
                    : [];
            }),
        ),
        // Not looked up yet counts too: the lookup starts once the definition lands
        isLoading: openKeys.some(
            (key) => (dataDefaults[key]?.status ?? 'loading') === 'loading',
        ),
    };
};

export const selectMissingRequiredParameters = createSelector(
    [
        selectTileParameterReferences,
        selectTileQueryParameterReferences,
        selectTileListedParameterReferences,
        selectTileFailedParameterSources,
        selectTileChartSavedParameters,
        selectTileVirtualViewSavedParameters,
        selectAppliedParameterValues,
        selectDashboardParameterDefinitions,
        selectParameterControlInputs,
        selectParameterDataDefaults,
    ],
    (
        tileParameterReferences,
        tileQueryParameterReferences,
        tileListedParameterReferences,
        tileFailedParameterSources,
        tileChartSavedParameters,
        tileVirtualViewSavedParameters,
        appliedParameterValues,
        parameterDefinitions,
        controlInputs,
        dataDefaults,
    ) =>
        getMissingRequiredDashboardParameters({
            // Until a tile's saved values are known it can't count as missing
            tiles: Object.entries(tileParameterReferences)
                .filter(([tileUuid]) =>
                    isTileParameterStateKnown(
                        tileUuid,
                        tileQueryParameterReferences,
                        tileListedParameterReferences,
                        tileFailedParameterSources,
                        tileChartSavedParameters,
                        tileVirtualViewSavedParameters,
                    ),
                )
                .map(([tileUuid, parameterReferences]) => ({
                    parameterReferences,
                    chartSavedValues: tileChartSavedParameters[tileUuid] ?? {},
                    virtualViewSavedValues:
                        tileVirtualViewSavedParameters[tileUuid] ?? {},
                    ...getTileDashboardParameterInputs({
                        controlInputs,
                        tileUuid,
                        tileParameterReferences,
                        dashboardValues: appliedParameterValues,
                    }),
                })),
            definitions: parameterDefinitions,
        }).filter((key) =>
            isLeftMissing(key, parameterDefinitions, dataDefaults),
        ),
);

export const selectMissingParametersByTile = createSelector(
    [
        selectTileParameterReferences,
        selectTileQueryParameterReferences,
        selectTileListedParameterReferences,
        selectTileFailedParameterSources,
        selectTileChartSavedParameters,
        selectTileVirtualViewSavedParameters,
        selectAppliedParameterValues,
        selectDashboardParameterDefinitions,
        selectParameterControlInputs,
        selectParameterDataDefaults,
    ],
    (
        references,
        queryReferences,
        listedReferences,
        failedSources,
        chartValues,
        virtualValues,
        dashboardValues,
        definitions,
        controlInputs,
        dataDefaults,
    ) =>
        Object.fromEntries(
            Object.entries(references)
                .filter(([tileUuid]) =>
                    isTileParameterStateKnown(
                        tileUuid,
                        queryReferences,
                        listedReferences,
                        failedSources,
                        chartValues,
                        virtualValues,
                    ),
                )
                .map(([tileUuid, parameterReferences]) => {
                    const inputs = {
                        chartSavedValues: chartValues[tileUuid] ?? {},
                        virtualViewSavedValues: virtualValues[tileUuid] ?? {},
                        ...getTileDashboardParameterInputs({
                            controlInputs,
                            tileUuid,
                            tileParameterReferences: references,
                            dashboardValues,
                        }),
                    };
                    const missing = getMissingRequiredDashboardParameters({
                        tiles: [{ parameterReferences, ...inputs }],
                        definitions,
                    });
                    const overrides = getDashboardTileParameterOverrides({
                        ...inputs,
                        definitions,
                    });
                    const virtual = omitDisallowedParameterValues(
                        inputs.virtualViewSavedValues,
                        definitions,
                    );
                    for (const key of new Set(parameterReferences)) {
                        if (
                            isReservedParameterName(key) &&
                            Object.hasOwn(definitions, key) &&
                            overrides[key] === undefined &&
                            definitions[key]?.default === undefined &&
                            virtual[key] === undefined
                        )
                            missing.push(key);
                    }
                    return [
                        tileUuid,
                        missing.filter((key) =>
                            isLeftMissing(key, definitions, dataDefaults),
                        ),
                    ];
                }),
        ),
);

// Date zoom
export const selectDateZoomGranularity = (state: DashboardStoreState) =>
    state.dateZoom.granularity;
export const selectControlGranularities = (state: DashboardStoreState) =>
    state.dateZoom.controlGranularities;
export const selectChartZoomableFieldsByTileUuid = (
    state: DashboardStoreState,
) => state.dateZoom.chartZoomableFieldsByTileUuid;
/**
 * Whether every chart tile keeps its saved grain under date zoom, as live
 * data source tiles do, so the control would change nothing. False until
 * every chart tile has reported.
 */
export const selectIsDateZoomRefusedOnAllChartTiles = (
    state: DashboardStoreState,
) => {
    const chartTiles =
        state.edit.tiles?.filter(
            ({ type }) =>
                type === DashboardTileTypes.SAVED_CHART ||
                type === DashboardTileTypes.SQL_CHART,
        ) ?? [];
    return (
        chartTiles.length > 0 &&
        chartTiles.every(
            ({ uuid }) => state.dateZoom.dateZoomRefusedByTileUuid[uuid],
        )
    );
};
export const selectTilesWithDateZoomApplied = (state: DashboardStoreState) =>
    state.dateZoom.tilesWithDateZoomApplied;
export const selectIsDateZoomAppliedToTile = (
    state: DashboardStoreState,
    tileUuid: string,
) => !!state.dateZoom.tilesWithDateZoomApplied?.has(tileUuid);

// Chart sort
const noSorts: SortField[] = [];
/** Stable empty list for unsorted tiles, so their query inputs keep identity */
export const selectTileChartSorts = (
    state: DashboardStoreState,
    tileUuid: string,
) => state.chartSort.sortsByTileUuid[tileUuid] ?? noSorts;

// Tile status
export const selectInvalidateCache = (state: DashboardStoreState) =>
    state.tileStatus.invalidateCache;
export const selectRefreshCounter = (state: DashboardStoreState) =>
    state.tileStatus.refreshCounter;
export const selectIsAutoRefresh = (state: DashboardStoreState) =>
    state.tileStatus.isAutoRefresh;
export const selectOldestCacheTime = (state: DashboardStoreState) =>
    state.tileStatus.oldestCacheTime;
export const selectSqlChartTilesMetadata = (state: DashboardStoreState) =>
    state.tileStatus.sqlChartTilesMetadata;
export const selectAvailableCustomGranularities = (
    state: DashboardStoreState,
) => state.tileStatus.availableCustomGranularities;
export const selectCompletedEmbedTiles = (state: DashboardStoreState) =>
    state.tileStatus.completedEmbedTiles;

/** The date zoom config as edited, resolved against the loaded dashboard's, as `useDashboardDateZoomConfig` */
export const selectCurrentDateZoomConfig = (state: DashboardStoreState) =>
    selectDateZoomConfig(
        state,
        getSavedDateZoomSettings(selectDashboard(state)?.config).dateZoomConfig,
    );

/** Every control in bar order: the stored order (none when absent or empty), else the default bar */
export const selectOrderedControls = createSelector(
    [
        selectControlOrder,
        selectDashboardFilters,
        selectParameterControls,
        selectAreParameterControlsSaved,
        selectControlSections,
        selectCurrentDateZoomConfig,
    ],
    (
        controlOrder,
        filters,
        parameterControls,
        areSaved,
        sections,
        dateZoomConfig,
    ) =>
        reconcileDashboardControlOrder({
            controlOrder: getEffectiveControlOrder(
                controlOrder,
                parameterControls,
                areSaved,
            ),
            filters,
            parameterControls: parameterControls ?? [],
            sections,
            dateZoomControls: dateZoomConfig.controls,
        }),
);

/** Whether the bar follows a stored order rather than the default */
export const selectHasStoredControlOrder = (state: DashboardStoreState) =>
    (selectControlOrder(state)?.length ?? 0) > 0;
