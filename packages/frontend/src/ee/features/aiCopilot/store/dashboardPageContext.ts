import {
    getAiDashboardDateZoomControls,
    getAiDashboardTileParameters,
    isDashboardChartTileType,
    isDashboardSqlChartTile,
    omitDateRangeParameterValues,
    pickDateRangeParameterValues,
    serializeDashboardFiltersForAiContext,
    type AiDashboardRuntimeOverrides,
    type AiPromptContext,
    type AiPromptContextInput,
    type DashboardFilters,
    type DashboardParameterControl,
    type DashboardParameters,
    type DashboardTab,
    type DashboardTile,
    type DateGranularity,
    type DateRangeParameterValue,
    type DateZoom,
    type DateZoomConfig,
    type ParametersValuesMap,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import {
    getDashboardExportTileParameters,
    type ParameterControlInputs,
} from '../../../../features/dashboard/store/parameterControls';
import { getTileTitle } from '../../../../features/dashboardControls/tileProps';
import { type LauncherCurrentDashboard } from './aiAgentLauncherSlice';

type DashboardContextInput = Extract<
    AiPromptContextInput[number],
    { type: 'dashboard' }
>;
type DashboardContextItem = Extract<
    AiPromptContext[number],
    { type: 'dashboard' }
>;
type DashboardContext = DashboardContextInput | DashboardContextItem;

export const getNonDefaultDashboardRuntimeOverrides = ({
    defaultFilters,
    effectiveFilters,
    defaultParameters,
    effectiveParameters,
    defaultDateZoom,
    effectiveDateZoom,
}: {
    defaultFilters: DashboardFilters;
    effectiveFilters: DashboardFilters;
    defaultParameters: ParametersValuesMap;
    effectiveParameters: ParametersValuesMap;
    defaultDateZoom: DateZoom | null;
    effectiveDateZoom: DateZoom | null;
}): AiDashboardRuntimeOverrides | null => {
    const overrides: AiDashboardRuntimeOverrides = {};

    if (!isEqual(defaultFilters, effectiveFilters)) {
        overrides.dashboardFilters =
            serializeDashboardFiltersForAiContext(effectiveFilters);
    }
    const parameters = omitDateRangeParameterValues(effectiveParameters);
    if (!isEqual(omitDateRangeParameterValues(defaultParameters), parameters)) {
        overrides.dashboardParameters = parameters;
    }
    const ranges = pickDateRangeParameterValues(effectiveParameters);
    if (!isEqual(pickDateRangeParameterValues(defaultParameters), ranges)) {
        overrides.dashboardDateRangeParameters = ranges;
    }
    if (!isEqual(defaultDateZoom, effectiveDateZoom)) {
        overrides.dateZoom = effectiveDateZoom;
    }

    return Object.keys(overrides).length > 0 ? overrides : null;
};

export const addActiveTabToDashboardRuntimeOverrides = ({
    activeTab,
    runtimeOverrides,
}: {
    activeTab: Pick<DashboardTab, 'uuid' | 'name'> | null | undefined;
    runtimeOverrides: AiDashboardRuntimeOverrides | null;
}): AiDashboardRuntimeOverrides | null =>
    activeTab
        ? {
              ...runtimeOverrides,
              activeTab: { uuid: activeTab.uuid, name: activeTab.name },
          }
        : runtimeOverrides;

/** Named date zooms and the parameter values picks leave each tile with; the same object back with neither */
export const addControlsToDashboardRuntimeOverrides = ({
    runtimeOverrides,
    tiles,
    dateZoomConfig,
    controlGranularities,
    parameterControlInputs,
    parameterControls,
    tileParameterReferences,
}: {
    runtimeOverrides: AiDashboardRuntimeOverrides | null;
    tiles: DashboardTile[];
    dateZoomConfig: DateZoomConfig;
    controlGranularities: Record<string, DateGranularity | string>;
    parameterControlInputs: ParameterControlInputs | null;
    /** The controls without the viewer's picks */
    parameterControls: DashboardParameterControl[] | null;
    tileParameterReferences: Record<string, string[]>;
}): AiDashboardRuntimeOverrides | null => {
    const tileRefs = tiles.map((tile) => ({
        uuid: tile.uuid,
        name: getTileTitle(tile, 'Untitled tile'),
    }));
    const queryTileUuids = tiles
        .filter(
            (tile) =>
                isDashboardChartTileType(tile) || isDashboardSqlChartTile(tile),
        )
        .map((tile) => tile.uuid);
    const getParametersByTileUuid = (
        controlInputs: ParameterControlInputs | null,
    ) => {
        const tileParameters = getDashboardExportTileParameters({
            controlInputs,
            tileUuids: queryTileUuids,
            tileParameterReferences,
        });
        return (
            tileParameters &&
            Object.fromEntries(
                Object.entries(tileParameters).map(
                    ([tileUuid, { parameters }]) => [
                        tileUuid,
                        // A tile that has reported its references runs with those keys only
                        Object.hasOwn(tileParameterReferences, tileUuid)
                            ? Object.fromEntries(
                                  Object.entries(parameters).filter(([key]) =>
                                      tileParameterReferences[
                                          tileUuid
                                      ].includes(key),
                                  ),
                              )
                            : parameters,
                    ],
                ),
            )
        );
    };
    const dateZoomControls = getAiDashboardDateZoomControls({
        config: dateZoomConfig,
        runtimeGranularities: controlGranularities,
        tiles: tileRefs,
    });
    const parametersByTileUuid = getParametersByTileUuid(
        parameterControlInputs,
    );
    const unpickedParametersByTileUuid = getParametersByTileUuid(
        parameterControlInputs &&
            parameterControls && {
                ...parameterControlInputs,
                controls: parameterControls,
                overrides: {},
                tilePicks: {},
            },
    );
    const tileParameters = getAiDashboardTileParameters({
        tiles: tileRefs.filter((tile) => queryTileUuids.includes(tile.uuid)),
        parametersByTileUuid,
        unpickedParametersByTileUuid,
    });
    // Range picks on controls reach the agent as dashboard-wide range values
    const pickedRanges = Object.entries(parametersByTileUuid ?? {}).reduce<
        Record<string, DateRangeParameterValue>
    >((acc, [tileUuid, parameters]) => {
        const unpicked = unpickedParametersByTileUuid?.[tileUuid] ?? {};
        Object.entries(pickDateRangeParameterValues(parameters)).forEach(
            ([name, value]) => {
                if (!isEqual(unpicked[name], value)) acc[name] = value;
            },
        );
        return acc;
    }, {});
    const hasPickedRanges = Object.keys(pickedRanges).length > 0;
    if (!dateZoomControls && !tileParameters && !hasPickedRanges)
        return runtimeOverrides;
    return {
        ...runtimeOverrides,
        ...(dateZoomControls && { dateZoomControls }),
        ...(tileParameters && { tileParameters }),
        ...(hasPickedRanges && {
            dashboardDateRangeParameters: {
                ...runtimeOverrides?.dashboardDateRangeParameters,
                ...pickedRanges,
            },
        }),
    };
};

export const getDashboardParametersValuesMap = (
    parameters: DashboardParameters,
): ParametersValuesMap =>
    Object.fromEntries(
        Object.entries(parameters).flatMap(([key, parameter]) =>
            parameter.value === null ||
            parameter.value === undefined ||
            parameter.value === ''
                ? []
                : [[key, parameter.value]],
        ),
    );

export const getLastDashboardContext = (
    context: Array<AiPromptContextInput[number] | AiPromptContext[number]>,
): DashboardContext | null => {
    for (let index = context.length - 1; index >= 0; index -= 1) {
        const item = context[index];
        if (item.type === 'dashboard') return item;
    }
    return null;
};

const shouldAttachCurrentDashboard = ({
    currentDashboard,
    previousDashboardContext,
    projectUuid,
}: {
    currentDashboard: LauncherCurrentDashboard | null;
    previousDashboardContext?: DashboardContext | null;
    projectUuid: string;
}) => {
    if (currentDashboard?.projectUuid !== projectUuid) return false;
    if (previousDashboardContext?.dashboardUuid !== currentDashboard.uuid)
        return true;

    return !isEqual(
        previousDashboardContext.runtimeOverrides ?? null,
        currentDashboard.runtimeOverrides,
    );
};

export const getCurrentDashboardPromptContext = ({
    currentDashboard,
    previousDashboardContext,
    projectUuid,
}: {
    currentDashboard: LauncherCurrentDashboard | null;
    previousDashboardContext?: DashboardContext | null;
    projectUuid: string;
}): AiPromptContextInput =>
    currentDashboard &&
    shouldAttachCurrentDashboard({
        currentDashboard,
        previousDashboardContext,
        projectUuid,
    })
        ? [
              {
                  type: 'dashboard',
                  dashboardUuid: currentDashboard.uuid,
                  runtimeOverrides:
                      currentDashboard.runtimeOverrides ?? undefined,
              },
          ]
        : [];

export const getCurrentDashboardOptimisticContext = ({
    currentDashboard,
    previousDashboardContext,
    projectUuid,
}: {
    currentDashboard: LauncherCurrentDashboard | null;
    previousDashboardContext?: DashboardContext | null;
    projectUuid: string;
}): AiPromptContext =>
    currentDashboard &&
    shouldAttachCurrentDashboard({
        currentDashboard,
        previousDashboardContext,
        projectUuid,
    })
        ? [
              {
                  type: 'dashboard',
                  dashboardUuid: currentDashboard.uuid,
                  dashboardSlug: null,
                  displayName: currentDashboard.name,
                  pinnedVersionUuid: null,
                  runtimeOverrides: currentDashboard.runtimeOverrides,
              },
          ]
        : [];
