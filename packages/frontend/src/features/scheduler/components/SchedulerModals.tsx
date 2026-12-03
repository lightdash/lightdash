import { getControlTileUuids, type ItemsMap } from '@lightdash/common';
import { useDebouncedValue } from '@mantine/hooks';
import { useMemo, useState, type FC } from 'react';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import {
    selectParameterDefinitions,
    selectChartParameters,
    useExplorerSelector,
} from '../../../features/explorer/store';
import useDashboardContext from '../../../providers/Dashboard/useDashboardContext';
import { readAppUrlState } from '../../apps/hooks/useAppUrlStateSync';
import {
    selectAreParameterControlsSaved,
    selectDashboardEffectiveParameterValues,
    selectDashboardParameterDefinitions,
    selectDashboardWideParameterValues,
    selectParameterControlPicks,
    selectParameterControls,
    selectTileParameterReferences,
    useDashboardSelector,
} from '../../dashboard/store';
import { getParameterControlBaseName } from '../../dashboardControls/parameterControlsBar';
import {
    useAppSchedulerCreateMutation,
    useAppSchedulers,
} from '../hooks/useAppSchedulers';
import {
    useChartSchedulerCreateMutation,
    useChartSchedulers,
} from '../hooks/useChartSchedulers';
import {
    useDashboardSchedulerCreateMutation,
    useDashboardSchedulers,
} from '../hooks/useDashboardSchedulers';
import {
    DeliveryParameterControlsContext,
    getDeliveryParameterSeed,
    type DeliveryParameterControl,
} from '../utils/schedulerParameterControls';
import SchedulerModal from './SchedulerModal';
import { DELIVERY_FORMATS } from './types';

interface DashboardSchedulersProps {
    dashboardUuid: string;
    name: string;
    isOpen: boolean;
    onClose: () => void;
    /** If provided, opens directly in edit mode for this scheduler */
    initialSchedulerUuid?: string;
}

export const DashboardSchedulersModal: FC<DashboardSchedulersProps> = ({
    dashboardUuid,
    name,
    ...modalProps
}) => {
    const [searchQuery, setSearchQuery] = useState<string | undefined>();
    const [debouncedSearchQuery] = useDebouncedValue(searchQuery, 300);
    const schedulersQuery = useDashboardSchedulers({
        dashboardUuid,
        searchQuery: debouncedSearchQuery,
        includeLatestRun: true,
    });
    const createMutation = useDashboardSchedulerCreateMutation();

    // Extract parameter data from dashboard context
    const currentParameterValues = useDashboardSelector(
        selectDashboardEffectiveParameterValues,
    );
    // With saved controls a delivery carries only the picks: its values beat every control holding the key
    const outsideParameterValues = useDashboardSelector(
        selectDashboardWideParameterValues,
    );
    const availableParameters = useDashboardSelector(
        selectDashboardParameterDefinitions,
    );
    const filterableFieldsByTileUuid = useDashboardContext(
        (c) => c.filterableFieldsByTileUuid,
    );
    const hiddenFilterableFieldIds = useDashboardContext(
        (c) => c.hiddenFilterableFieldIds,
    );
    const controls = useDashboardSelector(selectParameterControls);
    const areControlsSaved = useDashboardSelector(
        selectAreParameterControlsSaved,
    );
    const controlPicks = useDashboardSelector(selectParameterControlPicks);
    const references = useDashboardSelector(selectTileParameterReferences);
    const getUiString = useUiStrings();
    // Only saved controls have ids a delivery can keep
    const deliveryControls = useMemo<DeliveryParameterControl[] | null>(
        () =>
            controls === null || !areControlsSaved
                ? null
                : controls.map((control) => {
                      const [key] = Object.keys(control.parameters);
                      const definition =
                          key === undefined
                              ? undefined
                              : availableParameters[key];
                      return {
                          control,
                          name: getParameterControlBaseName(
                              control,
                              definition && { key, definition },
                              getUiString('controls.parameter.unnamed'),
                          ),
                          tileReferences: Object.fromEntries(
                              getControlTileUuids({
                                  control,
                                  controls,
                                  tileParameterReferences: references,
                                  userParameterNames:
                                      Object.keys(availableParameters),
                              }).map((uuid) => [uuid, references[uuid] ?? []]),
                          ),
                      };
                  }),
        [
            controls,
            areControlsSaved,
            availableParameters,
            references,
            getUiString,
        ],
    );

    return (
        <DeliveryParameterControlsContext.Provider value={deliveryControls}>
            <SchedulerModal
                resourceUuid={dashboardUuid}
                name={name}
                schedulersQuery={schedulersQuery}
                createMutation={createMutation}
                isChart={false}
                currentParameterValues={currentParameterValues}
                initialFormValues={
                    outsideParameterValues === currentParameterValues
                        ? undefined
                        : getDeliveryParameterSeed({
                              controls,
                              areControlsSaved,
                              controlPicks,
                              parameters: outsideParameterValues,
                              shownValues: currentParameterValues,
                          })
                }
                availableParameters={availableParameters}
                filterableFieldsByTileUuid={filterableFieldsByTileUuid}
                hiddenFilterableFieldIds={hiddenFilterableFieldIds}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                {...modalProps}
            />
        </DeliveryParameterControlsContext.Provider>
    );
};

interface ChartSchedulersProps {
    chartUuid: string;
    name: string;
    isOpen: boolean;
    isThresholdAlert?: boolean;
    itemsMap?: ItemsMap;
    onClose: () => void;
    /** If provided, opens directly in edit mode for this scheduler */
    initialSchedulerUuid?: string;
}

interface AppSchedulersProps {
    projectUuid: string;
    appUuid: string;
    name: string;
    isOpen: boolean;
    onClose: () => void;
    /** If provided, opens directly in edit mode for this scheduler */
    initialSchedulerUuid?: string;
    /** Count of ready queries captured by the live preview. */
    capturedQueryCount?: number;
}

export const AppSchedulersModal: FC<AppSchedulersProps> = ({
    projectUuid,
    appUuid,
    name,
    ...modalProps
}) => {
    const schedulersQuery = useAppSchedulers({
        projectUuid,
        appUuid,
        includeLatestRun: true,
    });
    const createMutation = useAppSchedulerCreateMutation(projectUuid);

    // The modal only mounts while open, and its hosts (builder/viewer) sync
    // app state into ?state= — so this is the view the user is looking at.
    const currentAppState = useMemo(readAppUrlState, []);

    return (
        <SchedulerModal
            resourceUuid={appUuid}
            name={name}
            schedulersQuery={schedulersQuery}
            createMutation={createMutation}
            isApp
            currentAppState={currentAppState}
            initialFormValues={
                currentAppState ? { appState: currentAppState } : undefined
            }
            {...modalProps}
        />
    );
};

export const ChartSchedulersModal: FC<ChartSchedulersProps> = ({
    chartUuid,
    name,
    ...modalProps
}) => {
    const [searchQuery, setSearchQuery] = useState<string | undefined>();
    const [debouncedSearchQuery] = useDebouncedValue(searchQuery, 300);
    const chartSchedulersQuery = useChartSchedulers({
        chartUuid,
        searchQuery: debouncedSearchQuery,
        formats: DELIVERY_FORMATS,
        includeLatestRun: true,
    });
    const createMutation = useChartSchedulerCreateMutation();

    // Extract parameter data from Redux
    // The chart's own values: a data default is looked up again when the delivery runs
    const currentParameterValues = useExplorerSelector(selectChartParameters);
    const availableParameters = useExplorerSelector(selectParameterDefinitions);

    return (
        <SchedulerModal
            resourceUuid={chartUuid}
            name={name}
            schedulersQuery={chartSchedulersQuery}
            createMutation={createMutation}
            isChart
            currentParameterValues={currentParameterValues}
            availableParameters={availableParameters}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            {...modalProps}
        />
    );
};
