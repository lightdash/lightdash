import {
    type DashboardParameterControl,
    type DashboardParameters,
    type LanguageMap,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { createAction, type UnknownAction } from '@reduxjs/toolkit';
import { isEqual, omit } from 'es-toolkit/compat';
import { reconcileDashboardParameters } from '../../../providers/Dashboard/dashboardParametersUrl';
import { type ParameterDataDefaults } from '../../parameters/utils/parameterDataDefaults';
import { dashboardEditActions } from './dashboardEditReducer';

export type DashboardParametersState = {
    isEditMode: boolean;
    /** Parameters saved on the server */
    savedParameters: DashboardParameters;
    /** Parameters currently applied to the dashboard */
    parameters: DashboardParameters;
    parametersHaveChanged: boolean;
    /** Values set by key from outside the controls (URL, viewer, scheduler); null: cleared in edit mode */
    parameterPicks: Record<string, ParameterValue | null>;
    parameterControlPicks: Record<string, ParameterValue | null>;
    parameterTilePicks: Record<string, ParametersValuesMap>;
    pinnedParameters: string[];
    havePinnedParametersChanged: boolean;
    parameterOrder: string[];
    hasParameterOrderChanged: boolean;
    parameterDefinitions: ParameterDefinitions;
    /** Looked-up values of `default_from_dimension` parameters: read under every other value, never saved */
    parameterDataDefaults: ParameterDataDefaults;
    /** Tiles wait while the project's `default_from_dimension` parameters are not known yet */
    areProjectDataDefaultsLoading: boolean;
    /** Data defaults known when a tile first reported its references: it sent them, so it keeps them */
    tileKeptDataDefaultKeys: Record<string, string[]>;
    parameterLabelOverrides: LanguageMap['parameters'];
    /** Each tile's references: its query's once it reports them, else the listed ones */
    tileParameterReferences: Record<string, string[]>;
    /** From each tile's own query response; null when it ran without reporting any (an error) */
    tileQueryParameterReferences: Record<string, string[] | null>;
    /** From the dashboard's list of tile references, before tiles run */
    tileListedParameterReferences: Record<string, string[]>;
    tileListedParameterSources: Record<string, string>;
    /** Sources the list failed for: settled for the controls, but unknown until the tile reports */
    tileFailedParameterSources: Record<string, string>;
    /** The source each tile's parameter state belongs to */
    tileParameterStateSources: Record<string, string>;
    tileChartSavedParameters: Record<string, ParametersValuesMap>;
    tileVirtualViewSavedParameters: Record<string, ParametersValuesMap>;
    /** The last listing's virtual-view values, kept for tiles whose own report is partial */
    tileListedVirtualViewSavedParameters: Record<string, ParametersValuesMap>;
    /** Own reports that cover only part of a tile's queries (a merged chart's primary explore) */
    tilePartialVirtualViewReports: Record<string, ParametersValuesMap>;
    /** Null until seeded, which happens only with the dashboard-controls flag on */
    parameterControls: DashboardParameterControl[] | null;
    /** The dashboard has a saved list; otherwise the list is filled from the tiles */
    areParameterControlsSaved: boolean;
    /** Ids of the controls as last synced from the dashboard: any other is not saved yet */
    savedParameterControlIds: string[];
    haveParameterControlsChanged: boolean;
};

export const initialDashboardParametersState: DashboardParametersState = {
    isEditMode: false,
    savedParameters: {},
    parameters: {},
    parametersHaveChanged: false,
    parameterPicks: {},
    parameterControlPicks: {},
    parameterTilePicks: {},
    pinnedParameters: [],
    havePinnedParametersChanged: false,
    parameterOrder: [],
    hasParameterOrderChanged: false,
    parameterDefinitions: {},
    parameterDataDefaults: {},
    areProjectDataDefaultsLoading: false,
    tileKeptDataDefaultKeys: {},
    parameterLabelOverrides: undefined,
    tileParameterReferences: {},
    tileQueryParameterReferences: {},
    tileListedParameterReferences: {},
    tileListedParameterSources: {},
    tileFailedParameterSources: {},
    tileParameterStateSources: {},
    tileChartSavedParameters: {},
    tileVirtualViewSavedParameters: {},
    tileListedVirtualViewSavedParameters: {},
    tilePartialVirtualViewReports: {},
    parameterControls: null,
    areParameterControlsSaved: false,
    savedParameterControlIds: [],
    haveParameterControlsChanged: false,
};

export const dashboardParametersActions = {
    setIsEditMode: createAction<boolean>('dashboardParameters/setIsEditMode'),
    setSavedParameters: createAction<DashboardParameters>(
        'dashboardParameters/setSavedParameters',
    ),
    setParameter: createAction<{
        key: string;
        value: ParameterValue | null;
    }>('dashboardParameters/setParameter'),
    clearAllParameters: createAction('dashboardParameters/clearAllParameters'),
    /** Key-addressed values from a scheduled delivery or an embed token */
    setParameterPicks: createAction<Record<string, ParameterValue | null>>(
        'dashboardParameters/setParameterPicks',
    ),
    setParameterControlPick: createAction<{
        id: string;
        value: ParameterValue | null;
    }>('dashboardParameters/setParameterControlPick'),
    /** Drops a viewer's pick, so the control shows what it would without one */
    removeParameterControlPick: createAction<string>(
        'dashboardParameters/removeParameterControlPick',
    ),
    setParameterTilePicks: createAction<{
        key: string;
        value: ParameterValue | null;
        tileUuids: string[];
    }>('dashboardParameters/setParameterTilePicks'),
    setPinnedParameters: createAction<string[]>(
        'dashboardParameters/setPinnedParameters',
    ),
    toggleParameterPin: createAction<string>(
        'dashboardParameters/toggleParameterPin',
    ),
    setHavePinnedParametersChanged: createAction<boolean>(
        'dashboardParameters/setHavePinnedParametersChanged',
    ),
    /** Seeds pins from the saved config without marking them as changed */
    syncPinnedParameters: createAction<string[]>(
        'dashboardParameters/syncPinnedParameters',
    ),
    setParameterOrder: createAction<string[]>(
        'dashboardParameters/setParameterOrder',
    ),
    setHasParameterOrderChanged: createAction<boolean>(
        'dashboardParameters/setHasParameterOrderChanged',
    ),
    /** Seeds the order from the saved config without marking it as changed */
    syncParameterOrder: createAction<string[]>(
        'dashboardParameters/syncParameterOrder',
    ),
    addParameterDefinitions: createAction<ParameterDefinitions>(
        'dashboardParameters/addParameterDefinitions',
    ),
    /** The project's `default_from_dimension` parameters; null while they load */
    setProjectDataDefaultDefinitions: createAction<ParameterDefinitions | null>(
        'dashboardParameters/setProjectDataDefaultDefinitions',
    ),
    setParameterDataDefaults: createAction<ParameterDataDefaults>(
        'dashboardParameters/setParameterDataDefaults',
    ),
    setParameterLabelOverrides: createAction<LanguageMap['parameters']>(
        'dashboardParameters/setParameterLabelOverrides',
    ),
    /** Null: the tile ran but has no references to report, so the listed ones stay */
    addParameterReferences: createAction<{
        tileUuid: string;
        references: string[] | null;
    }>('dashboardParameters/addParameterReferences'),
    /** References listed for a tile before it runs; its query's replace them */
    addListedParameterReferences: createAction<{
        tileUuid: string;
        references: string[];
    }>('dashboardParameters/addListedParameterReferences'),
    /** Many tiles' listed references in one update */
    addListedParameterReferencesByTile: createAction<Record<string, string[]>>(
        'dashboardParameters/addListedParameterReferencesByTile',
    ),
    /** Listed saved values fill only tiles that haven't reported their own */
    addDiscoveredParameterReferences: createAction<{
        references: Record<string, string[]>;
        definitions: ParameterDefinitions;
        sources: Record<string, string>;
        chartSavedValues: Record<string, ParametersValuesMap>;
        virtualViewSavedValues: Record<string, ParametersValuesMap>;
    }>('dashboardParameters/addDiscoveredParameterReferences'),
    /** Each tile's source the list failed for (an error, refused, or an older server) */
    markParameterReferencesFailed: createAction<Record<string, string>>(
        'dashboardParameters/markParameterReferencesFailed',
    ),
    /** Each tile's current source: a tile whose source changed drops its parameter state */
    resetChangedTileParameterSources: createAction<Record<string, string>>(
        'dashboardParameters/resetChangedTileParameterSources',
    ),
    setTileChartSavedParameters: createAction<{
        tileUuid: string;
        values: ParametersValuesMap;
    }>('dashboardParameters/setTileChartSavedParameters'),
    /** isPartial: the values cover only part of the tile's queries, so listed values go on top */
    setTileVirtualViewSavedParameters: createAction<{
        tileUuid: string;
        values: ParametersValuesMap;
        isPartial: boolean;
    }>('dashboardParameters/setTileVirtualViewSavedParameters'),
    /** Seeds the saved or filled list without marking it as changed; ignored once changed */
    syncParameterControls: createAction<{
        controls: DashboardParameterControl[];
        isSaved: boolean;
    }>('dashboardParameters/syncParameterControls'),
    /** The flag went off: tiles take the dashboard-wide values again */
    deactivateParameterControls: createAction(
        'dashboardParameters/deactivateParameterControls',
    ),
    setParameterControls: createAction<DashboardParameterControl[]>(
        'dashboardParameters/setParameterControls',
    ),
    updateParameterControl: createAction<{
        id: string;
        changes: Partial<Omit<DashboardParameterControl, 'id'>>;
    }>('dashboardParameters/updateParameterControl'),
    removeParameterControl: createAction<string>(
        'dashboardParameters/removeParameterControl',
    ),
    setHaveParameterControlsChanged: createAction<boolean>(
        'dashboardParameters/setHaveParameterControlsChanged',
    ),
    /** Drops per-tile parameter state for tiles no longer on the dashboard */
    keepTileParameterState: createAction<string[]>(
        'dashboardParameters/keepTileParameterState',
    ),
};

export const isEmptyParameterValue = (value: ParameterValue) =>
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0);

// Applied parameters only ever latch the changed flag on; mirrors the
// provider effect that compared them with the saved parameters after each change.
const withParameters = (
    state: DashboardParametersState,
    parameters: DashboardParameters,
): DashboardParametersState =>
    parameters === state.parameters
        ? state
        : {
              ...state,
              parameters,
              parametersHaveChanged:
                  state.parametersHaveChanged ||
                  !isEqual(parameters, state.savedParameters),
          };

export const keepTiles = <T>(
    byTileUuid: Record<string, T>,
    tileUuids: Set<string>,
): Record<string, T> =>
    Object.keys(byTileUuid).every((tileUuid) => tileUuids.has(tileUuid))
        ? byTileUuid
        : Object.fromEntries(
              Object.entries(byTileUuid).filter(([tileUuid]) =>
                  tileUuids.has(tileUuid),
              ),
          );

// A tile's own query references, once reported, win over listed ones
const withListedReferences = (
    state: DashboardParametersState,
    listedByTile: Record<string, string[]>,
): DashboardParametersState => ({
    ...state,
    tileListedParameterReferences: {
        ...state.tileListedParameterReferences,
        ...listedByTile,
    },
    tileParameterReferences: {
        ...state.tileParameterReferences,
        ...Object.fromEntries(
            Object.entries(listedByTile).map(([tileUuid, references]) => [
                tileUuid,
                state.tileQueryParameterReferences[tileUuid] ?? references,
            ]),
        ),
    },
});

// A refilled list keeps the ids of the filled controls it already had
const keepFilledControlIds = (
    previous: DashboardParameterControl[] | null,
    filled: DashboardParameterControl[],
): DashboardParameterControl[] => {
    const previousIdByKey = new Map(
        (previous ?? []).map((control) => [
            Object.keys(control.parameters)[0],
            control.id,
        ]),
    );
    return filled.map((control) => ({
        ...control,
        id:
            previousIdByKey.get(Object.keys(control.parameters)[0]) ??
            control.id,
    }));
};

const withControls = (
    state: DashboardParametersState,
    update: (
        controls: DashboardParameterControl[],
    ) => DashboardParameterControl[],
): DashboardParametersState =>
    state.parameterControls === null
        ? state
        : {
              ...state,
              parameterControls: update(state.parameterControls),
              haveParameterControlsChanged: true,
          };

// Plain reducer rather than createSlice: Immer would deep-freeze the react-query
// dashboard objects stored here and break any code that still mutates them.
export const dashboardParametersReducer = (
    state: DashboardParametersState = initialDashboardParametersState,
    action: UnknownAction,
): DashboardParametersState => {
    if (dashboardParametersActions.setIsEditMode.match(action)) {
        if (state.isEditMode === action.payload) return state;
        // Edit mode starts from the saved values; without controls (flag off) picks from the URL stay unused
        const clearsControlPicks =
            action.payload && state.parameterControls !== null;
        const next = {
            ...state,
            isEditMode: action.payload,
            parameterPicks: action.payload ? {} : state.parameterPicks,
            parameterControlPicks: clearsControlPicks
                ? {}
                : state.parameterControlPicks,
            parameterTilePicks: clearsControlPicks
                ? {}
                : state.parameterTilePicks,
        };
        return withParameters(
            next,
            reconcileDashboardParameters(
                state.parameters,
                state.savedParameters,
                action.payload,
            ),
        );
    }
    if (dashboardParametersActions.setSavedParameters.match(action)) {
        const savedParameters = action.payload;
        if (savedParameters === state.savedParameters) return state;
        // The previous effect compared the not-yet-reconciled parameters
        // with the new saved ones before reconciling, so this can latch too.
        const next = {
            ...state,
            savedParameters,
            parameterPicks: state.isEditMode ? {} : state.parameterPicks,
            parametersHaveChanged:
                state.parametersHaveChanged ||
                !isEqual(state.parameters, savedParameters),
        };
        // Only the viewer's own values outlive a saved change; copies of the
        // old saved values follow the new ones
        const viewerParameters = Object.fromEntries(
            Object.entries(state.parameters).filter(
                ([key, parameter]) =>
                    key in state.parameterPicks ||
                    !isEqual(parameter, state.savedParameters[key]),
            ),
        );
        return withParameters(
            next,
            reconcileDashboardParameters(
                viewerParameters,
                savedParameters,
                state.isEditMode,
            ),
        );
    }
    if (dashboardParametersActions.setParameter.match(action)) {
        const { key, value } = action.payload;
        if (value === null || isEmptyParameterValue(value)) {
            const { [key]: _removedPick, ...otherPicks } = state.parameterPicks;
            const withPicks = {
                ...state,
                parameterPicks: state.isEditMode
                    ? { ...otherPicks, [key]: null }
                    : otherPicks,
            };
            // In view mode, reverting to "no value" falls back to the
            // dashboard-saved default (which the tile queries also use). In
            // edit mode, clearing fully removes the override.
            const savedParameter = state.savedParameters[key];
            if (!state.isEditMode && savedParameter) {
                return withParameters(withPicks, {
                    ...state.parameters,
                    [key]: savedParameter,
                });
            }
            const { [key]: _removed, ...rest } = state.parameters;
            return withParameters(withPicks, rest);
        }
        return withParameters(
            {
                ...state,
                parameterPicks: { ...state.parameterPicks, [key]: value },
            },
            {
                ...state.parameters,
                [key]: { parameterName: key, value },
            },
        );
    }
    if (dashboardParametersActions.clearAllParameters.match(action)) {
        const parameterPicks = state.isEditMode
            ? Object.fromEntries(
                  Object.keys({
                      ...state.savedParameters,
                      ...state.parameters,
                      ...state.parameterPicks,
                  }).map((key) => [key, null]),
              )
            : {};
        // Without controls (flag off, or before they seed) the control picks apply nowhere, so they stay
        const hasControls = state.parameterControls !== null;
        return withParameters(
            isEqual(parameterPicks, state.parameterPicks) &&
                (!hasControls ||
                    (Object.keys(state.parameterControlPicks).length === 0 &&
                        Object.keys(state.parameterTilePicks).length === 0))
                ? state
                : {
                      ...state,
                      parameterPicks,
                      ...(hasControls && {
                          parameterControlPicks: {},
                          parameterTilePicks: {},
                      }),
                  },
            state.isEditMode ? {} : state.savedParameters,
        );
    }
    if (dashboardParametersActions.setParameterPicks.match(action)) {
        return { ...state, parameterPicks: action.payload };
    }
    if (dashboardParametersActions.setParameterControlPick.match(action)) {
        const { id, value } = action.payload;
        return {
            ...state,
            parameterControlPicks: {
                ...state.parameterControlPicks,
                // An emptied input is a clear, as for a value by name
                [id]:
                    value === null || isEmptyParameterValue(value)
                        ? null
                        : value,
            },
        };
    }
    if (dashboardParametersActions.removeParameterControlPick.match(action)) {
        if (!Object.hasOwn(state.parameterControlPicks, action.payload))
            return state;
        const { [action.payload]: _removed, ...parameterControlPicks } =
            state.parameterControlPicks;
        return { ...state, parameterControlPicks };
    }
    if (dashboardParametersActions.setParameterTilePicks.match(action)) {
        const { key, value, tileUuids } = action.payload;
        const parameterTilePicks = { ...state.parameterTilePicks };
        tileUuids.forEach((tileUuid) => {
            const { [key]: _previous, ...rest } =
                parameterTilePicks[tileUuid] ?? {};
            parameterTilePicks[tileUuid] =
                value === null ? rest : { ...rest, [key]: value };
        });
        return { ...state, parameterTilePicks };
    }
    if (dashboardParametersActions.setPinnedParameters.match(action)) {
        return {
            ...state,
            pinnedParameters: action.payload,
            havePinnedParametersChanged: true,
        };
    }
    if (dashboardParametersActions.toggleParameterPin.match(action)) {
        const key = action.payload;
        return {
            ...state,
            pinnedParameters: state.pinnedParameters.includes(key)
                ? state.pinnedParameters.filter((pinned) => pinned !== key)
                : [...state.pinnedParameters, key],
            havePinnedParametersChanged: true,
        };
    }
    if (
        dashboardParametersActions.setHavePinnedParametersChanged.match(action)
    ) {
        return state.havePinnedParametersChanged === action.payload
            ? state
            : { ...state, havePinnedParametersChanged: action.payload };
    }
    if (dashboardParametersActions.syncPinnedParameters.match(action)) {
        return state.pinnedParameters === action.payload
            ? state
            : { ...state, pinnedParameters: action.payload };
    }
    if (dashboardParametersActions.setParameterOrder.match(action)) {
        return {
            ...state,
            parameterOrder: action.payload,
            hasParameterOrderChanged: true,
        };
    }
    if (dashboardParametersActions.setHasParameterOrderChanged.match(action)) {
        return state.hasParameterOrderChanged === action.payload
            ? state
            : { ...state, hasParameterOrderChanged: action.payload };
    }
    if (dashboardParametersActions.syncParameterOrder.match(action)) {
        return state.parameterOrder === action.payload
            ? state
            : { ...state, parameterOrder: action.payload };
    }
    if (dashboardParametersActions.addParameterDefinitions.match(action)) {
        return {
            ...state,
            parameterDefinitions: {
                ...state.parameterDefinitions,
                ...action.payload,
            },
        };
    }
    if (
        dashboardParametersActions.setProjectDataDefaultDefinitions.match(
            action,
        )
    ) {
        return {
            ...state,
            areProjectDataDefaultsLoading: action.payload === null,
            parameterDefinitions: {
                ...state.parameterDefinitions,
                ...action.payload,
            },
        };
    }
    if (dashboardParametersActions.setParameterDataDefaults.match(action)) {
        return isEqual(state.parameterDataDefaults, action.payload)
            ? state
            : { ...state, parameterDataDefaults: action.payload };
    }
    if (dashboardParametersActions.setParameterLabelOverrides.match(action)) {
        return state.parameterLabelOverrides === action.payload
            ? state
            : { ...state, parameterLabelOverrides: action.payload };
    }
    if (dashboardParametersActions.addParameterReferences.match(action)) {
        const { tileUuid, references } = action.payload;
        return {
            ...state,
            // Listed or reported before, its references already narrowed what it sent
            tileKeptDataDefaultKeys:
                tileUuid in state.tileParameterReferences
                    ? state.tileKeptDataDefaultKeys
                    : {
                          ...state.tileKeptDataDefaultKeys,
                          [tileUuid]: Object.keys(
                              state.parameterDefinitions,
                          ).filter(
                              (key) =>
                                  state.parameterDefinitions[key]
                                      .default_from_dimension !== undefined,
                          ),
                      },
            tileQueryParameterReferences: {
                ...state.tileQueryParameterReferences,
                [tileUuid]: references,
            },
            tileParameterReferences: {
                ...state.tileParameterReferences,
                [tileUuid]:
                    references ??
                    state.tileListedParameterReferences[tileUuid] ??
                    [],
            },
        };
    }
    if (dashboardParametersActions.addListedParameterReferences.match(action)) {
        const { tileUuid, references } = action.payload;
        return withListedReferences(state, { [tileUuid]: references });
    }
    if (
        dashboardParametersActions.addListedParameterReferencesByTile.match(
            action,
        )
    ) {
        return withListedReferences(state, action.payload);
    }
    if (
        dashboardParametersActions.addDiscoveredParameterReferences.match(
            action,
        )
    ) {
        const {
            references,
            definitions,
            sources,
            chartSavedValues,
            virtualViewSavedValues,
        } = action.payload;
        const tileChartSavedParameters = { ...state.tileChartSavedParameters };
        const tileVirtualViewSavedParameters = {
            ...state.tileVirtualViewSavedParameters,
        };
        const seed = (
            target: Record<string, ParametersValuesMap>,
            listed: Record<string, ParametersValuesMap>,
        ) =>
            Object.entries(listed).forEach(([tileUuid, values]) => {
                if (!Object.hasOwn(target, tileUuid)) target[tileUuid] = values;
            });
        seed(tileChartSavedParameters, chartSavedValues);
        seed(tileVirtualViewSavedParameters, virtualViewSavedValues);
        // A partial own report sits under the listing, which covers every query
        Object.entries(virtualViewSavedValues).forEach(([tileUuid, listed]) => {
            const partial = state.tilePartialVirtualViewReports[tileUuid];
            if (partial !== undefined)
                tileVirtualViewSavedParameters[tileUuid] = {
                    ...partial,
                    ...listed,
                };
        });
        return {
            ...withListedReferences(
                {
                    ...state,
                    tileChartSavedParameters,
                    tileVirtualViewSavedParameters,
                    tileListedVirtualViewSavedParameters: {
                        ...state.tileListedVirtualViewSavedParameters,
                        ...virtualViewSavedValues,
                    },
                },
                references,
            ),
            parameterDefinitions: {
                ...state.parameterDefinitions,
                ...definitions,
            },
            tileListedParameterSources: {
                ...state.tileListedParameterSources,
                ...sources,
            },
            tileFailedParameterSources: omit(
                state.tileFailedParameterSources,
                Object.keys(sources),
            ),
        };
    }
    if (
        dashboardParametersActions.markParameterReferencesFailed.match(action)
    ) {
        return {
            ...state,
            tileFailedParameterSources: {
                ...state.tileFailedParameterSources,
                ...action.payload,
            },
        };
    }
    if (
        dashboardParametersActions.resetChangedTileParameterSources.match(
            action,
        )
    ) {
        const recorded = state.tileParameterStateSources;
        const sources = action.payload;
        const changed = Object.keys(sources).filter(
            (tileUuid) =>
                recorded[tileUuid] !== undefined &&
                recorded[tileUuid] !== sources[tileUuid],
        );
        if (Object.keys(sources).every((t) => recorded[t] === sources[t]))
            return state;
        return {
            ...state,
            tileListedParameterReferences: omit(
                state.tileListedParameterReferences,
                changed,
            ),
            tileListedParameterSources: omit(
                state.tileListedParameterSources,
                changed,
            ),
            tileFailedParameterSources: omit(
                state.tileFailedParameterSources,
                changed,
            ),
            tileParameterReferences: omit(
                state.tileParameterReferences,
                changed,
            ),
            tileQueryParameterReferences: omit(
                state.tileQueryParameterReferences,
                changed,
            ),
            tileChartSavedParameters: omit(
                state.tileChartSavedParameters,
                changed,
            ),
            tileVirtualViewSavedParameters: omit(
                state.tileVirtualViewSavedParameters,
                changed,
            ),
            tileListedVirtualViewSavedParameters: omit(
                state.tileListedVirtualViewSavedParameters,
                changed,
            ),
            tilePartialVirtualViewReports: omit(
                state.tilePartialVirtualViewReports,
                changed,
            ),
            tileParameterStateSources: { ...recorded, ...sources },
        };
    }
    if (dashboardParametersActions.setTileChartSavedParameters.match(action)) {
        const { tileUuid, values } = action.payload;
        if (isEqual(state.tileChartSavedParameters[tileUuid], values)) {
            return state;
        }
        return {
            ...state,
            tileChartSavedParameters: {
                ...state.tileChartSavedParameters,
                [tileUuid]: values,
            },
        };
    }
    if (
        dashboardParametersActions.setTileVirtualViewSavedParameters.match(
            action,
        )
    ) {
        const { tileUuid, isPartial, values: reported } = action.payload;
        const values = isPartial
            ? {
                  ...reported,
                  ...state.tileListedVirtualViewSavedParameters[tileUuid],
              }
            : reported;
        if (
            isEqual(
                state.tilePartialVirtualViewReports[tileUuid],
                isPartial ? reported : undefined,
            ) &&
            isEqual(state.tileVirtualViewSavedParameters[tileUuid], values)
        ) {
            return state;
        }
        return {
            ...state,
            tileVirtualViewSavedParameters: {
                ...state.tileVirtualViewSavedParameters,
                [tileUuid]: values,
            },
            tilePartialVirtualViewReports: isPartial
                ? {
                      ...state.tilePartialVirtualViewReports,
                      [tileUuid]: reported,
                  }
                : omit(state.tilePartialVirtualViewReports, tileUuid),
        };
    }
    if (dashboardParametersActions.syncParameterControls.match(action)) {
        if (state.haveParameterControlsChanged) return state;
        const { isSaved, controls } = action.payload;
        const parameterControls = isSaved
            ? controls
            : keepFilledControlIds(state.parameterControls, controls);
        const savedParameterControlIds = parameterControls.map(({ id }) => id);
        // Edit mode never starts from a viewer's picks, even ones kept while controls were null
        const dropsPicks =
            state.isEditMode &&
            (Object.keys(state.parameterControlPicks).length > 0 ||
                Object.keys(state.parameterTilePicks).length > 0);
        return isEqual(parameterControls, state.parameterControls) &&
            isSaved === state.areParameterControlsSaved &&
            isEqual(savedParameterControlIds, state.savedParameterControlIds) &&
            !dropsPicks
            ? state
            : {
                  ...state,
                  parameterControls,
                  areParameterControlsSaved: isSaved,
                  savedParameterControlIds,
                  ...(dropsPicks && {
                      parameterControlPicks: {},
                      parameterTilePicks: {},
                  }),
              };
    }
    if (dashboardParametersActions.deactivateParameterControls.match(action)) {
        return state.parameterControls === null &&
            !state.areParameterControlsSaved &&
            !state.haveParameterControlsChanged
            ? state
            : {
                  ...state,
                  parameterControls: null,
                  areParameterControlsSaved: false,
                  savedParameterControlIds: [],
                  haveParameterControlsChanged: false,
              };
    }
    if (dashboardParametersActions.setParameterControls.match(action)) {
        return withControls(state, () => action.payload);
    }
    if (dashboardParametersActions.updateParameterControl.match(action)) {
        const { id, changes } = action.payload;
        return withControls(state, (controls) =>
            controls.map((control) =>
                control.id === id ? { ...control, ...changes } : control,
            ),
        );
    }
    if (dashboardParametersActions.removeParameterControl.match(action)) {
        return withControls(state, (controls) =>
            controls.filter(({ id }) => id !== action.payload),
        );
    }
    // A reorder or a new section lists parameter controls by id: never saved
    // ones keep their ids until the save, instead of being filled again from the tiles
    if (
        dashboardEditActions.arrangeControls.match(action) ||
        dashboardEditActions.addControlSection.match(action)
    ) {
        return state.parameterControls === null ||
            state.parameterControls.length === 0 ||
            state.areParameterControlsSaved ||
            state.haveParameterControlsChanged
            ? state
            : { ...state, haveParameterControlsChanged: true };
    }
    if (
        dashboardParametersActions.setHaveParameterControlsChanged.match(action)
    ) {
        return state.haveParameterControlsChanged === action.payload
            ? state
            : { ...state, haveParameterControlsChanged: action.payload };
    }
    if (dashboardParametersActions.keepTileParameterState.match(action)) {
        const tileUuids = new Set(action.payload);
        const tileParameterReferences = keepTiles(
            state.tileParameterReferences,
            tileUuids,
        );
        const tileQueryParameterReferences = keepTiles(
            state.tileQueryParameterReferences,
            tileUuids,
        );
        const tileListedParameterReferences = keepTiles(
            state.tileListedParameterReferences,
            tileUuids,
        );
        const tileListedParameterSources = keepTiles(
            state.tileListedParameterSources,
            tileUuids,
        );
        const tileFailedParameterSources = keepTiles(
            state.tileFailedParameterSources,
            tileUuids,
        );
        const tileParameterStateSources = keepTiles(
            state.tileParameterStateSources,
            tileUuids,
        );
        const tileChartSavedParameters = keepTiles(
            state.tileChartSavedParameters,
            tileUuids,
        );
        const tileVirtualViewSavedParameters = keepTiles(
            state.tileVirtualViewSavedParameters,
            tileUuids,
        );
        const tileListedVirtualViewSavedParameters = keepTiles(
            state.tileListedVirtualViewSavedParameters,
            tileUuids,
        );
        const tilePartialVirtualViewReports = keepTiles(
            state.tilePartialVirtualViewReports,
            tileUuids,
        );
        return tileParameterReferences === state.tileParameterReferences &&
            tileQueryParameterReferences ===
                state.tileQueryParameterReferences &&
            tileListedParameterReferences ===
                state.tileListedParameterReferences &&
            tileListedParameterSources === state.tileListedParameterSources &&
            tileFailedParameterSources === state.tileFailedParameterSources &&
            tileParameterStateSources === state.tileParameterStateSources &&
            tileChartSavedParameters === state.tileChartSavedParameters &&
            tileVirtualViewSavedParameters ===
                state.tileVirtualViewSavedParameters &&
            tileListedVirtualViewSavedParameters ===
                state.tileListedVirtualViewSavedParameters &&
            tilePartialVirtualViewReports ===
                state.tilePartialVirtualViewReports
            ? state
            : {
                  ...state,
                  tileParameterReferences,
                  tileQueryParameterReferences,
                  tileListedParameterReferences,
                  tileListedParameterSources,
                  tileFailedParameterSources,
                  tileParameterStateSources,
                  tileChartSavedParameters,
                  tileVirtualViewSavedParameters,
                  tileListedVirtualViewSavedParameters,
                  tilePartialVirtualViewReports,
              };
    }
    return state;
};
