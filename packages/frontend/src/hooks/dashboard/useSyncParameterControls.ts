import {
    fillParameterControls,
    type DashboardConfig,
    type DashboardParameters,
} from '@lightdash/common';
import { useEffect } from 'react';
import {
    dashboardParametersActions,
    selectTileQuerySources,
    selectDashboardTiles,
    type DashboardStore,
} from '../../features/dashboard/store';

/**
 * Seeds the parameter controls: the saved list, else one filled from the
 * parameters the tiles use.
 */
export const useSyncParameterControls = ({
    store,
    config,
    dashboardParameters,
    isDashboardLoaded,
}: {
    store: DashboardStore;
    config: DashboardConfig | undefined;
    dashboardParameters: DashboardParameters | undefined;
    isDashboardLoaded: boolean;
}) => {
    useEffect(() => {
        if (!isDashboardLoaded) return undefined;
        // Re-seed only when what the list is built from changes; subscribing keeps the provider from re-rendering
        let lastInputs: unknown[] = [];
        const sync = () => {
            const {
                tileParameterReferences,
                tileQueryParameterReferences,
                tileListedParameterSources,
                tileFailedParameterSources,
                parameterDefinitions,
                haveParameterControlsChanged,
            } = store.getState().parameters;
            const dashboardTiles = selectDashboardTiles(store.getState());
            const querySources = selectTileQuerySources(store.getState());
            const inputs = [
                dashboardTiles,
                querySources,
                tileParameterReferences,
                tileListedParameterSources,
                tileFailedParameterSources,
                parameterDefinitions,
                haveParameterControlsChanged,
            ];
            if (inputs.every((input, index) => input === lastInputs[index])) {
                return;
            }
            lastInputs = inputs;
            if (haveParameterControlsChanged) return;
            if (
                config?.parameterControls === undefined &&
                (dashboardTiles === undefined ||
                    querySources.some((source) => {
                        const key = JSON.stringify(source);
                        // A failed listing is settled: the tile reports from its own query.
                        // Own reports carry no source; a source change clears them once listed
                        return (
                            tileListedParameterSources[source.tileUuid] !==
                                key &&
                            tileFailedParameterSources[source.tileUuid] !==
                                key &&
                            !Object.hasOwn(
                                tileQueryParameterReferences,
                                source.tileUuid,
                            )
                        );
                    }))
            ) {
                store.dispatch(
                    dashboardParametersActions.deactivateParameterControls(),
                );
                return;
            }
            store.dispatch(
                dashboardParametersActions.syncParameterControls(
                    config?.parameterControls
                        ? { controls: config.parameterControls, isSaved: true }
                        : {
                              controls: fillParameterControls({
                                  dashboardParameters:
                                      dashboardParameters ?? {},
                                  definitions: parameterDefinitions,
                                  tileParameterReferences,
                                  parameterOrder: config?.parameterOrder ?? [],
                                  // Loaded definitions are user parameters, which may shadow a reserved name
                                  userParameterNames:
                                      Object.keys(parameterDefinitions),
                              }),
                              isSaved: false,
                          },
                ),
            );
        };
        sync();
        return store.subscribe(sync);
    }, [store, isDashboardLoaded, config, dashboardParameters]);
};
