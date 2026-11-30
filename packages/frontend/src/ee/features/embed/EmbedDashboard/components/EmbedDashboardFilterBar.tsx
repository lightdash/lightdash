import {
    canAddDashboardFiltersInEmbed,
    isParameterControlLockedInEmbed,
    isParameterInteractivityVisible,
    type Dashboard,
    type DashboardFilterRule,
    type InteractivityOptions,
} from '@lightdash/common';
import { Box, Button, Divider, Group, Tooltip } from '@mantine/core';
import { IconChevronUp } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import MantineIcon from '../../../../../components/common/MantineIcon';
import {
    selectActiveTabUuid,
    selectControlSections,
    selectHasStoredControlOrder,
    selectDashboardFilters,
    selectDateZoomGranularity,
    selectParameterControls,
    useDashboardSelector,
    type DashboardStoreState,
    useDashboardTemporaryFilters,
} from '../../../../../features/dashboard/store';
import { AddControl } from '../../../../../features/dashboardControls/AddControl';
import { MappingSwap } from '../../../../../features/dashboardControls/ControlsBar';
import {
    DateZoomPills,
    DefaultZoomButton,
} from '../../../../../features/dashboardControls/DateZoomPills';
import { FilterPills } from '../../../../../features/dashboardControls/FilterPills';
import { ParameterPills } from '../../../../../features/dashboardControls/ParameterPills';
import { SectionedFilters } from '../../../../../features/dashboardControls/SectionedFilters';
import { SettledFilterFields } from '../../../../../features/dashboardControls/SettledFilterFields';
import { useNamedDateZoomCount } from '../../../../../features/dashboardControls/useDateZoomBar';
import { useParameterBarControls } from '../../../../../features/dashboardControls/useParameterBarControls';
import { DashboardFiltersBarSummary } from '../../../../../features/dashboardFilters/DashboardFiltersBarSummary';
import { DateZoom } from '../../../../../features/dateZoom';
import { DateZoomCrossTabFieldsLoader } from '../../../../../features/dateZoom/components/DateZoomCrossTabFieldsLoader';
import { getDateZoomSummaryLabel } from '../../../../../features/dateZoom/utils';
import { getEmbedHiddenFilters } from '../../../../../providers/Dashboard/embedFilterInteractivity';
import { useUiStrings } from '../../../../providers/Embed/useUiStrings';
import { embedContractClass } from '../../styles/embedClassContract';
import styles from './EmbedDashboardFilterBar.module.css';
import { EmbedResetFiltersButton } from './EmbedDashboardFilters';

type Props = {
    dashboard: Dashboard & InteractivityOptions;
    shouldShowFilters: boolean;
    isEditMode?: boolean;
};

// Sections or a stored order: the bar the app's viewers get
const selectIsSectioned = (state: DashboardStoreState) =>
    selectControlSections(state).length > 0 ||
    selectHasStoredControlOrder(state);

// The filters as the controls bar has them: "Add filter" and the pills open
// the editor, and stay on screen while it is open; a dashboard with sections
// shows them as the app's viewer bar does
const ControlsFilterArea: FC<{
    canAddFilters: boolean;
    isEditor: boolean;
    withParameters: boolean;
    withDateZooms: boolean;
    hiddenFilters: DashboardFilterRule[];
}> = ({
    canAddFilters,
    isEditor,
    withParameters,
    withDateZooms,
    hiddenFilters,
}) => {
    const activeTabUuid = useDashboardSelector(selectActiveTabUuid);
    const isSectioned = useDashboardSelector(selectIsSectioned);
    const getUiString = useUiStrings();
    const triggerClassName = embedContractClass('ld-dashboard-filter');
    // Among the filters, each run of parameter pills is a group of its own
    const parametersClassName = embedContractClass('ld-dashboard-parameters');
    // An editor's bar is the app's: always sectioned, adding only the kinds
    // this embed shows
    if (isEditor) {
        return (
            <SettledFilterFields>
                <SectionedFilters
                    activeTabUuid={activeTabUuid}
                    editorActions={
                        <AddControl
                            triggerClassName={embedContractClass(
                                'ld-dashboard-add-filter',
                            )}
                            withParameters={withParameters}
                            withDateZooms={withDateZooms}
                        />
                    }
                    triggerClassName={triggerClassName}
                    parametersClassName={parametersClassName}
                    withParameters={withParameters}
                    withDateZooms={withDateZooms}
                    hiddenFilters={hiddenFilters}
                />
            </SettledFilterFields>
        );
    }
    const actions = (
        <>
            <AddControl
                triggerClassName={embedContractClass('ld-dashboard-add-filter')}
                unsavedFiltersTooltip={getUiString(
                    'filters.unsavedFiltersTooltip',
                )}
            />
            {!canAddFilters && <EmbedResetFiltersButton />}
        </>
    );
    // A tile added or removed keeps the pills, as on the app's bar
    return (
        <SettledFilterFields>
            {isSectioned ? (
                <SectionedFilters
                    activeTabUuid={activeTabUuid}
                    viewerActions={actions}
                    triggerClassName={triggerClassName}
                    parametersClassName={parametersClassName}
                    withParameters={withParameters}
                    // Date zooms are pills in the flow, as in the app
                    withDateZooms={withDateZooms}
                />
            ) : (
                <>
                    {actions}
                    <FilterPills
                        activeTabUuid={activeTabUuid}
                        triggerClassName={triggerClassName}
                    />
                    {withParameters && (
                        <ParameterPills groupClassName={parametersClassName} />
                    )}
                    {withDateZooms && <DateZoomPills />}
                </>
            )}
        </SettledFilterFields>
    );
};

const EmbedDashboardFilterBar: FC<Props> = ({
    dashboard,
    shouldShowFilters,
    isEditMode = false,
}) => {
    const [isCollapsed, setIsCollapsed] = useState(false);

    const getUiString = useUiStrings();
    const dashboardFilters = useDashboardSelector(selectDashboardFilters);
    const dashboardTemporaryFilters = useDashboardTemporaryFilters();
    const dateZoomGranularity = useDashboardSelector(selectDateZoomGranularity);
    const activeTabUuid = useDashboardSelector(selectActiveTabUuid);
    const isSectioned = useDashboardSelector(selectIsSectioned);
    // Date zooms are pills in the flow, not on the right
    const withDateZoomPills = dashboard.canDateZoom === true;
    const parameterControls = useDashboardSelector(selectParameterControls);
    const useParameterControls = parameterControls !== null;
    // Hidden parameters still apply; the viewer just doesn't see them
    const parametersEnabled = isParameterInteractivityVisible(
        dashboard.parameterInteractivity,
    );
    // `canAddFilters` governs viewers' temporary filters; an editor can always
    // author saved filters, as in the app's edit mode.
    const canAddFilters =
        shouldShowFilters &&
        (isEditMode ||
            canAddDashboardFiltersInEmbed(
                dashboard.dashboardFiltersInteractivity,
            ));

    const totalFiltersCount = shouldShowFilters
        ? dashboardFilters.dimensions.length +
          dashboardTemporaryFilters.dimensions.length
        : 0;
    const parameterBar = useParameterBarControls();
    const totalParametersCount = parametersEnabled
        ? parameterBar.entries.filter(
              ({ control }) =>
                  !control.hidden &&
                  (isEditMode ||
                      !isParameterControlLockedInEmbed(
                          dashboard.parameterInteractivity,
                          control,
                      )),
          ).length
        : 0;

    const namedDateZoomCount = useNamedDateZoomCount();
    const totalDateZoomsCount = withDateZoomPills ? namedDateZoomCount : 0;

    // Collapsing hides filters, parameters and named zooms; the shipped
    // Default zoom on the right stays visible, as in the app
    const isCollapsible =
        totalFiltersCount > 0 ||
        totalParametersCount > 0 ||
        totalDateZoomsCount > 0;

    // Interactivity may be enabled with nothing to show (hidden filters, or
    // none defined) — render nothing rather than an empty padded row
    if (!dashboard.canDateZoom && !isCollapsible && !canAddFilters) {
        return null;
    }

    if (isCollapsible && isCollapsed) {
        return (
            <DashboardFiltersBarSummary
                filtersCount={totalFiltersCount}
                parametersCount={totalParametersCount}
                dateZoomsCount={totalDateZoomsCount}
                dateZoomLabel={
                    dashboard.canDateZoom
                        ? getDateZoomSummaryLabel(
                              dateZoomGranularity,
                              getUiString,
                          )
                        : null
                }
                onExpand={() => setIsCollapsed(false)}
            />
        );
    }

    // Hidden filters still apply; a sectioned bar is drawn without them
    const withParameterPills = parametersEnabled && useParameterControls;
    const isSectionedWithoutFilters =
        !shouldShowFilters &&
        isSectioned &&
        (withParameterPills || withDateZoomPills);

    const bar = (
        <Group
            className={embedContractClass(
                'ld-dashboard-filters',
                styles.filterBar,
            )}
            justify="space-between"
            align="flex-start"
            wrap="wrap"
            gap="sm"
            px="lg"
            py="xs"
        >
            <Group
                align="flex-start"
                wrap="wrap"
                gap="xs"
                flex="1 1 24rem"
                miw={0}
                className={styles.filterArea}
            >
                {shouldShowFilters && (
                    <ControlsFilterArea
                        canAddFilters={canAddFilters}
                        isEditor={isEditMode}
                        withParameters={withParameterPills}
                        withDateZooms={withDateZoomPills}
                        hiddenFilters={getEmbedHiddenFilters(dashboard)}
                    />
                )}
                {isSectionedWithoutFilters ? (
                    // The sections and order stay, without the filters
                    <SettledFilterFields>
                        <Group flex="1 1 0" miw={0}>
                            <SectionedFilters
                                activeTabUuid={activeTabUuid}
                                viewerActions={null}
                                editorActions={
                                    isEditMode ? (
                                        <AddControl
                                            triggerClassName={embedContractClass(
                                                'ld-dashboard-add-filter',
                                            )}
                                            withParameters={withParameterPills}
                                            withDateZooms={withDateZoomPills}
                                            withFilters={false}
                                        />
                                    ) : undefined
                                }
                                withFilters={false}
                                hiddenFilters={getEmbedHiddenFilters(dashboard)}
                                withParameters={withParameterPills}
                                withDateZooms={withDateZoomPills}
                                parametersClassName={embedContractClass(
                                    'ld-dashboard-parameters',
                                )}
                            />
                        </Group>
                    </SettledFilterFields>
                ) : (
                    useParameterControls &&
                    !shouldShowFilters &&
                    parametersEnabled && (
                        <Group
                            className={embedContractClass(
                                'ld-dashboard-parameters',
                            )}
                            gap="xs"
                            wrap="wrap"
                        >
                            <ParameterPills />
                        </Group>
                    )
                )}
                {!shouldShowFilters &&
                    withDateZoomPills &&
                    !isSectionedWithoutFilters && <DateZoomPills />}
            </Group>

            <Group gap="xs" wrap="nowrap" flex="0 0 auto">
                {dashboard.canDateZoom && (
                    <Box
                        className={embedContractClass('ld-dashboard-date-zoom')}
                    >
                        {isEditMode ? (
                            // An editor's Default zoom, as on the app's bar
                            <>
                                <DefaultZoomButton />
                                <DateZoomCrossTabFieldsLoader />
                            </>
                        ) : (
                            <DateZoom
                                isEditMode={false}
                                // Named zooms are pills in the flow
                                withControls={false}
                                dropdownClassName={embedContractClass(
                                    'ld-dashboard-date-zoom-dropdown',
                                )}
                            />
                        )}
                    </Box>
                )}
                {isCollapsible && (
                    <>
                        <Divider orientation="vertical" />
                        <Tooltip
                            label={getUiString('filters.summary.hideFilters')}
                        >
                            <Button
                                size="xs"
                                variant="subtle"
                                color="gray"
                                rightSection={
                                    <MantineIcon icon={IconChevronUp} />
                                }
                                onClick={() => setIsCollapsed(true)}
                            >
                                {getUiString('filters.summary.hide')}
                            </Button>
                        </Tooltip>
                    </>
                )}
            </Group>
        </Group>
    );
    // Choosing a filter's tiles: the mapping row takes the bar's place
    return <MappingSwap>{bar}</MappingSwap>;
};

export default EmbedDashboardFilterBar;
