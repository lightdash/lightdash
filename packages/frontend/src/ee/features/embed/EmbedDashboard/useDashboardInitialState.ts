import {
    getControlledKeys,
    getParameterControlSetter,
    isParameterAllowedInEmbed,
    isParameterControlLockedInEmbed,
    stripOverridesForLockedFiltersOnTab,
    type DashboardFilters,
    type EmbedDashboard,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { useEffect, useRef } from 'react';
import {
    isEmptyParameterValue,
    type DashboardStore,
} from '../../../../features/dashboard/store';
import { hydrateDashboard } from '../../../../features/dashboard/store/dashboardHydration';
import { applyEmbedFilterInteractivity } from '../../../../providers/Dashboard/embedFilterInteractivity';
import { type DashboardInitialState } from './types';
import { mergeSdkFilterValues } from './utils';

const reconcileFilters = (
    dashboard: EmbedDashboard,
    filters: DashboardFilters,
    tabUuid: string | undefined,
) => {
    const current = applyEmbedFilterInteractivity(dashboard.filters, dashboard);
    const { filters: allowed } = stripOverridesForLockedFiltersOnTab(
        dashboard.filters,
        filters,
        tabUuid,
        dashboard.tabs.length > 0,
    );
    const next = mergeSdkFilterValues(current, allowed, null);
    return isEqual(current, next) ? null : next;
};

const reconcileParameters = (
    dashboard: EmbedDashboard,
    { parameters, tileParameters }: DashboardInitialState,
) => {
    const rules = dashboard.parameterInteractivity;
    const controlPicks: Record<string, ParameterValue | null> = {};
    const tilePicks: Record<string, ParametersValuesMap> = {};
    const picks = {
        parameters: Object.fromEntries(
            Object.entries(parameters ?? {}).filter(([key]) =>
                isParameterAllowedInEmbed(rules, key),
            ),
        ),
        controlPicks,
        tilePicks,
    };
    if (!tileParameters) return picks;
    const controls = dashboard.config?.parameterControls ?? [];
    const controlKeys = getControlledKeys(controls);
    const restored = new Set<string>();
    for (const { uuid } of dashboard.tiles) {
        if (!uuid || !Object.hasOwn(tileParameters, uuid)) continue;
        const tile = tileParameters[uuid];
        // A cleared control is absent from the tile's values and exclusions.
        const keys = new Set([...controlKeys, ...Object.keys(tile.parameters)]);
        for (const key of keys) {
            const value = Object.hasOwn(tile.parameters, key)
                ? tile.parameters[key]
                : null;
            if (
                !isParameterAllowedInEmbed(rules, key) ||
                tile.excludedParameterKeys.includes(key)
            )
                continue;
            const control = getParameterControlSetter(controls, key, uuid);
            if (control) {
                if (
                    restored.has(control.id) ||
                    isParameterControlLockedInEmbed(rules, control)
                )
                    continue;
                restored.add(control.id);
                const defaultValue =
                    parameters?.[key] ?? rules?.values?.[key] ?? control.value;
                if (!isEqual(value, defaultValue)) {
                    controlPicks[control.id] =
                        value === null || isEmptyParameterValue(value)
                            ? null
                            : value;
                }
            } else if (
                value !== null &&
                (controlKeys.has(key) || !isEqual(value, parameters?.[key]))
            ) {
                // Tiles outside a control's scope ignore the dashboard-wide value.
                tilePicks[uuid] = { ...tilePicks[uuid], [key]: value };
            }
        }
    }
    return picks;
};

const reconcileInitialState = (
    dashboard: EmbedDashboard,
    initialState: DashboardInitialState,
    hasSdkFilters: boolean,
) => {
    const request = initialState.exportRequest ?? initialState;
    const visibleTabs = dashboard.tabs.filter((tab) => !tab.hidden);
    const activeTab =
        visibleTabs.find((tab) => tab.uuid === initialState.activeTabUuid) ??
        null;
    return {
        activeTab,
        filters:
            !hasSdkFilters && request.dashboardFilters
                ? reconcileFilters(
                      dashboard,
                      request.dashboardFilters,
                      (activeTab ?? visibleTabs[0])?.uuid,
                  )
                : null,
        ...reconcileParameters(dashboard, request),
        dateZoomGranularity:
            dashboard.canDateZoom &&
            !dashboard.config?.isDateZoomDisabled &&
            request.dateZoomGranularity
                ? request.dateZoomGranularity
                : null,
    };
};

export const useDashboardInitialState = (
    store: DashboardStore,
    dashboard: EmbedDashboard | undefined,
    initialState: DashboardInitialState | undefined,
    hasSdkFilters: boolean,
) => {
    const applied = useRef(false);
    useEffect(() => {
        if (!dashboard || !initialState || applied.current) return;
        applied.current = true;
        if (
            store.getState().parameters.isEditMode ||
            (initialState.dashboardUuid !== undefined &&
                initialState.dashboardUuid !== dashboard.uuid)
        )
            return;
        store.dispatch(
            hydrateDashboard(
                reconcileInitialState(dashboard, initialState, hasSdkFilters),
            ),
        );
    }, [store, dashboard, initialState, hasSdkFilters]);
};
