import {
    applyParameterControlValues,
    getAvailableParametersFromTables,
    getTileParameterInputs,
    type DashboardConfig,
    type DashboardDAO,
    type DashboardParameterControl,
    type DashboardParameters,
    type DashboardTileParameterInputs,
    type Explore,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type SchedulerParameterControlValues,
} from '@lightdash/common';
import type { DbProjectParameter } from '../../database/entities/projectParameters';

/**
 * Convert raw DashboardParameters to ParametersValuesMap format
 */
export const convertDashboardParametersToValuesMap = (
    rawDashboardParameters: DashboardParameters | undefined,
): ParametersValuesMap | undefined =>
    rawDashboardParameters
        ? Object.fromEntries(
              Object.entries(rawDashboardParameters).map(
                  ([key, dashboardParam]) => [key, dashboardParam.value],
              ),
          )
        : undefined;

/**
 * Convert dashboard parameters to ParametersValuesMap format
 * @param dashboard - The dashboard
 * @returns The dashboard parameters in ParametersValuesMap format
 */
export const getDashboardParametersValuesMap = (
    dashboard: DashboardDAO,
): ParametersValuesMap | undefined =>
    convertDashboardParametersToValuesMap(dashboard.parameters);

/** Saved parameter controls, or null when unsaved */
export const getEnabledParameterControls = ({
    config,
}: {
    config: Pick<DashboardConfig, 'parameterControls'> | undefined;
}): DashboardParameterControl[] | null => config?.parameterControls ?? null;

/** The enabled controls with a dashboard delivery's values by control over each control's saved value */
export const getDeliveryParameterControls = ({
    parameterControlValues,
    ...args
}: Parameters<typeof getEnabledParameterControls>[0] & {
    parameterControlValues: SchedulerParameterControlValues | undefined;
}): DashboardParameterControl[] | null => {
    const controls = getEnabledParameterControls(args);
    return controls === null
        ? null
        : applyParameterControlValues(controls, parameterControlValues ?? {});
};

/**
 * A tile's dashboard layer: per tile from the controls when there are any,
 * else every saved dashboard value under the request's, as before controls.
 */
export const getDashboardTileParameterLayer = ({
    parameterControls,
    dashboardParameters,
    tileUuid,
    chartSavedValues,
    requestParameters,
    userParameterNames,
    pickedControlIds,
}: {
    parameterControls: DashboardParameterControl[] | null;
    dashboardParameters: DashboardParameters | undefined;
    tileUuid: string;
    chartSavedValues: ParametersValuesMap;
    requestParameters: ParametersValuesMap | undefined;
    userParameterNames: string[];
    /** A delivery's controls with a value of their own */
    pickedControlIds?: string[];
}): Pick<DashboardTileParameterInputs, 'dashboardValues' | 'excludedKeys'> =>
    parameterControls === null
        ? {
              dashboardValues: {
                  ...convertDashboardParametersToValuesMap(dashboardParameters),
                  ...requestParameters,
              },
              excludedKeys: [],
          }
        : getTileParameterInputs({
              controls: parameterControls,
              tileUuid,
              // Untargeting only changes keys with a chart-saved value, so they stand in for references
              tileParameterReferences: {
                  [tileUuid]: Object.keys(chartSavedValues),
              },
              overrides: requestParameters ?? {},
              userParameterNames,
              pickedControlIds,
          });

/**
 * Get full parameter definitions from project and explore
 * @param projectParameters - The project parameters from database
 * @param explore - The explore
 * @returns Combined parameter definitions
 */
export const getAvailableParameterDefinitions = (
    projectParameters: DbProjectParameter[],
    explore: Explore,
): ParameterDefinitions => {
    // Get project parameter definitions
    const projectParameterDefinitions: ParameterDefinitions = {};
    projectParameters.forEach((param) => {
        projectParameterDefinitions[param.name] = {
            ...param.config,
            type: param.config.type || 'string',
        };
    });

    // Get explore (model-level) parameter definitions
    const exploreParameterDefinitions = getAvailableParametersFromTables(
        Object.values(explore.tables),
    );

    // Combine both (explore parameters override project parameters if same name)
    return {
        ...projectParameterDefinitions,
        ...exploreParameterDefinitions,
    };
};
