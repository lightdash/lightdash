import {
    applyDimensionOverrides,
    isChartScheduler,
    isDashboardScheduler,
    omitDateRangeParameterValues,
    pickDateRangeParameterValues,
    serializeDashboardFiltersForAiContext,
    type AiChartRuntimeOverrides,
    type AiDashboardRuntimeOverrides,
    type DashboardDAO,
    type DashboardFilters,
    type ParametersValuesMap,
    type SchedulerAndTargets,
    type SendNowScheduler,
} from '@lightdash/common';
import { getDashboardParametersValuesMap } from '../../../services/ProjectService/parameters';

export const getDeliveryDashboardFilters = (
    dashboard: DashboardDAO,
    scheduler: SchedulerAndTargets | SendNowScheduler,
): DashboardFilters =>
    isDashboardScheduler(scheduler) && scheduler.filters
        ? {
              ...dashboard.filters,
              dimensions: applyDimensionOverrides(
                  dashboard.filters,
                  scheduler.filters,
              ),
          }
        : dashboard.filters;

export const getDeliveryDashboardParameters = (
    dashboard: DashboardDAO,
    scheduler: SchedulerAndTargets | SendNowScheduler,
): ParametersValuesMap => ({
    ...getDashboardParametersValuesMap(dashboard),
    ...(isDashboardScheduler(scheduler) ? scheduler.parameters : {}),
});

export const getDeliverySelectedTabs = (
    scheduler: SchedulerAndTargets | SendNowScheduler,
): string[] | null =>
    isDashboardScheduler(scheduler) ? (scheduler.selectedTabs ?? null) : null;

// The pinned context only holds one active tab, so a multi-tab selection is
// conveyed through the delivery data sections instead.
export const getDashboardRuntimeOverrides = (
    dashboard: DashboardDAO,
    scheduler: SchedulerAndTargets | SendNowScheduler,
): AiDashboardRuntimeOverrides => {
    const deliveryParameters = getDeliveryDashboardParameters(
        dashboard,
        scheduler,
    );
    const parameters = omitDateRangeParameterValues(deliveryParameters);
    const ranges = pickDateRangeParameterValues(deliveryParameters);
    const selectedTabs = getDeliverySelectedTabs(scheduler);
    const activeTab =
        selectedTabs?.length === 1
            ? dashboard.tabs.find((tab) => tab.uuid === selectedTabs[0])
            : undefined;
    return {
        dashboardFilters: serializeDashboardFiltersForAiContext(
            getDeliveryDashboardFilters(dashboard, scheduler),
        ),
        ...(Object.keys(parameters).length > 0
            ? { dashboardParameters: parameters }
            : {}),
        ...(Object.keys(ranges).length > 0
            ? { dashboardDateRangeParameters: ranges }
            : {}),
        ...(activeTab
            ? { activeTab: { uuid: activeTab.uuid, name: activeTab.name } }
            : {}),
    };
};

// Chart-native filter overrides have no slot in the pinned chart context; the
// delivery data the agent receives already has them applied.
export const getChartRuntimeOverrides = (
    scheduler: SchedulerAndTargets | SendNowScheduler,
): AiChartRuntimeOverrides | null => {
    const parameters = omitDateRangeParameterValues(
        (isChartScheduler(scheduler) && scheduler.parameters) || {},
    );
    return Object.keys(parameters).length > 0
        ? { dashboardParameters: parameters }
        : null;
};
