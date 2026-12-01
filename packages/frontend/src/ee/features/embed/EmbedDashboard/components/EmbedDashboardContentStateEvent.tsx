import {
    type DashboardParameterControl,
    type DashboardVersionedFields,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { useMemo, type FC } from 'react';
import {
    emptyDashboardFilters,
    selectActiveTabUuid,
    selectDashboardFilters,
    selectDashboardWideParameterValues,
    selectDateZoomGranularity,
    selectEmbedDashboard,
    selectParameterControlInputs,
    selectParameterControlPicks,
    selectTileParameterReferences,
    useDashboardSelector,
} from '../../../../../features/dashboard/store';
import {
    getDashboardExportTileParameters,
    getShownParameterControls,
} from '../../../../../features/dashboard/store/parameterControls';
import { isEmbedFilterInteractivityOff } from '../../../../../providers/Dashboard/embedFilterInteractivity';
import { type DashboardContentState } from '../../events/types';
import { useEmbedContentStateEvent } from '../../hooks/useEmbedContentStateEvent';

// By parameter name, the value the viewer picked on its controls, when every
// control and tile pill of the parameter shows that value (null: none); one name can't hold two
const getPickedControlValues = (
    pickedControls: DashboardParameterControl[],
    controlPicks: Record<string, ParameterValue | null>,
    overrides: ParametersValuesMap,
    tilePicks: Record<string, ParametersValuesMap>,
): [string, ParameterValue | null][] => {
    // As the pills show them
    const controls = getShownParameterControls(
        pickedControls,
        overrides,
        controlPicks,
    );
    const keys = new Set(
        controls.flatMap(({ parameters }) => Object.keys(parameters)),
    );
    return [...keys].flatMap((key): [string, ParameterValue | null][] => {
        const setters = controls.filter(({ parameters }) =>
            Object.hasOwn(parameters, key),
        );
        const [{ value }] = setters;
        const shown = [
            ...setters.map((setter) => setter.value),
            ...Object.values(tilePicks).flatMap((picks) =>
                Object.hasOwn(picks, key) ? [picks[key]] : [],
            ),
        ];
        return setters.some(({ id }) => Object.hasOwn(controlPicks, id)) &&
            shown.every((shownValue) => isEqual(shownValue, value))
            ? [[key, value]]
            : [];
    });
};

// Same values the embed's own exports send, so hosts can export what the user sees
const EmbedDashboardContentStateEvent: FC<{
    dashboardUuid: string;
    dashboardVersion: DashboardVersionedFields;
}> = ({ dashboardUuid, dashboardVersion }) => {
    const areFiltersApplied = useDashboardSelector((state) => {
        const embedDashboard = selectEmbedDashboard(state);
        if (!embedDashboard) return false;
        return (
            selectDashboardFilters(state) !== emptyDashboardFilters ||
            isEmbedFilterInteractivityOff(embedDashboard)
        );
    });
    const parameters = useDashboardSelector(selectDashboardWideParameterValues);
    const controlInputs = useDashboardSelector(selectParameterControlInputs);
    const controlPicks = useDashboardSelector(selectParameterControlPicks);
    const tileParameterReferences = useDashboardSelector(
        selectTileParameterReferences,
    );
    const dateZoomGranularity = useDashboardSelector(selectDateZoomGranularity);
    const activeTabUuid = useDashboardSelector(selectActiveTabUuid);

    const state = useMemo<DashboardContentState | null>(() => {
        if (!areFiltersApplied) return null;
        const tileParameters = getDashboardExportTileParameters({
            controlInputs,
            tileUuids: dashboardVersion.tiles.flatMap(({ uuid }) =>
                uuid ? [uuid] : [],
            ),
            tileParameterReferences,
        });
        // What the controls show after a viewer's pick
        const picked =
            controlInputs === null
                ? []
                : getPickedControlValues(
                      controlInputs.controls,
                      controlPicks,
                      controlInputs.overrides,
                      controlInputs.tilePicks,
                  );
        const withPicked = <T,>(
            values: Record<string, T>,
            toValue: (key: string, value: ParameterValue) => T,
        ): Record<string, T> =>
            picked.reduce((acc, [key, value]) => {
                const { [key]: _stale, ...rest } = acc;
                return value === null
                    ? rest
                    : { ...rest, [key]: toValue(key, value) };
            }, values);
        return {
            type: 'dashboard',
            dashboardUuid,
            activeTabUuid: activeTabUuid ?? null,
            dashboard:
                picked.length === 0
                    ? dashboardVersion
                    : {
                          ...dashboardVersion,
                          parameters: withPicked(
                              dashboardVersion.parameters ?? {},
                              (parameterName, value) => ({
                                  parameterName,
                                  value,
                              }),
                          ),
                      },
            exportRequest: {
                dashboardFilters: dashboardVersion.filters,
                parameters: withPicked(parameters, (_key, value) => value),
                ...(tileParameters && { tileParameters }),
                ...(dateZoomGranularity && { dateZoomGranularity }),
            },
        };
    }, [
        activeTabUuid,
        areFiltersApplied,
        controlInputs,
        controlPicks,
        dashboardUuid,
        dashboardVersion,
        dateZoomGranularity,
        parameters,
        tileParameterReferences,
    ]);

    useEmbedContentStateEvent(state);

    return null;
};

export default EmbedDashboardContentStateEvent;
