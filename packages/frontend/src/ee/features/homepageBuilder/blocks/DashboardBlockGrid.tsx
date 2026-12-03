import {
    type Dashboard,
    type HomepageDashboardBlockHeight,
} from '@lightdash/common';
import { Box, Button, Stack } from '@mantine/core';
import { useEffect, useMemo, useState, type FC } from 'react';
import { ReadOnlyDashboardContext } from '../../../../features/dashboard/ReadOnlyDashboardContext';
import {
    selectActiveTab,
    selectDashboardTiles,
    useDashboardSelector,
} from '../../../../features/dashboard/store';
import TileQueryQueueProvider from '../../../../features/dashboard/tileQueryQueue/TileQueryQueueProvider';
import { ControlsEditorProvider } from '../../../../features/dashboardControls/ControlsEditorProvider';
import { FilterBarPopoversProvider } from '../../../../features/dashboardFilters/FilterRequirements/FilterBarPopoversProvider';
import DashboardTabs from '../../../../features/dashboardTabs';
import DashboardProvider from '../../../../providers/Dashboard/DashboardProvider';
import useDashboardContext from '../../../../providers/Dashboard/useDashboardContext';
import '../../../../styles/react-grid.css';
import classes from './blockStyles.module.css';
import {
    DASHBOARD_BLOCK_HEIGHT_PX,
    doTilesOverflowHeight,
    getTilesWithinHeight,
} from './dashboardBlockHeight';

const noop = () => {};
const asyncNoop = async () => {};

// The tab the viewer is on; tiles from before tabs existed sit on the first
const tilesOnTab = (
    tiles: Dashboard['tiles'],
    tabs: Dashboard['tabs'],
    activeTabUuid: string | undefined,
): Dashboard['tiles'] => {
    const visibleTabs = tabs.filter((tab) => !tab.hidden);
    if (visibleTabs.length < 2) return tiles;
    const tabUuids = new Set(tabs.map((tab) => tab.uuid));
    const activeUuid = activeTabUuid ?? visibleTabs[0].uuid;
    const isFirstTab = activeUuid === tabs[0]?.uuid;
    return tiles.filter((tile) =>
        tile.tabUuid && tabUuids.has(tile.tabUuid)
            ? tile.tabUuid === activeUuid
            : isFirstTab,
    );
};

const Body: FC<{ height: HomepageDashboardBlockHeight }> = ({ height }) => {
    const dashboard = useDashboardContext((c) => c.dashboard);
    const storeTiles = useDashboardSelector(selectDashboardTiles);
    const setDashboardTiles = useDashboardContext((c) => c.setDashboardTiles);
    const setDashboardTabs = useDashboardContext((c) => c.setDashboardTabs);
    const activeTab = useDashboardSelector(selectActiveTab);
    const hasTilesThatSupportFilters = useDashboardContext(
        (c) => c.hasTilesThatSupportFilters,
    );
    // Stays open while the viewer moves between tabs
    const [isExpanded, setIsExpanded] = useState(false);

    // The store starts without tiles; tiles read their state from it
    useEffect(() => {
        if (!dashboard || storeTiles) return;
        setDashboardTiles(dashboard.tiles);
        setDashboardTabs(dashboard.tabs);
    }, [dashboard, storeTiles, setDashboardTiles, setDashboardTabs]);

    const heightPx = DASHBOARD_BLOCK_HEIGHT_PX[height];
    const { shownTiles, isOverflowing } = useMemo(() => {
        if (!dashboard || !storeTiles || heightPx === null) {
            return { shownTiles: storeTiles, isOverflowing: false };
        }
        const tabTiles = tilesOnTab(
            storeTiles,
            dashboard.tabs,
            activeTab?.uuid,
        );
        if (isExpanded || !doTilesOverflowHeight(tabTiles, heightPx)) {
            return {
                shownTiles: storeTiles,
                isOverflowing: doTilesOverflowHeight(tabTiles, heightPx),
            };
        }
        const visible = new Set(getTilesWithinHeight(tabTiles, heightPx));
        const hidden = new Set(tabTiles.filter((t) => !visible.has(t)));
        return {
            // Only this tab is cut: the other tabs are not mounted
            shownTiles: storeTiles.filter((tile) => !hidden.has(tile)),
            isOverflowing: true,
        };
    }, [dashboard, storeTiles, activeTab?.uuid, isExpanded, heightPx]);
    const isClipped = isOverflowing && !isExpanded;

    if (!dashboard || !shownTiles) return null;

    return (
        <Stack gap="xs">
            <Box
                className={classes.dashboardClip}
                mah={isClipped && heightPx !== null ? heightPx : undefined}
            >
                <FilterBarPopoversProvider>
                    <DashboardTabs
                        isInline
                        isEditMode={false}
                        // The homepage shows the dashboard as saved: no controls
                        editFiltersVisibility="hidden"
                        onEditFiltersVisibilityChange={noop}
                        hasTilesThatSupportFilters={hasTilesThatSupportFilters}
                        activeTab={activeTab}
                        addingTab={false}
                        dashboardTiles={shownTiles}
                        handleAddTiles={asyncNoop}
                        handleUpdateTiles={asyncNoop}
                        handleDeleteTile={asyncNoop}
                        handleBatchDeleteTiles={noop}
                        handleEditTile={noop}
                        setGridWidth={noop}
                        setAddingTab={noop}
                        fitToScreenRowHeight={null}
                        isFitToScreenSnapping={false}
                        gridContainerRef={noop}
                    />
                </FilterBarPopoversProvider>
                {isClipped ? (
                    <Box className={classes.dashboardFade}>
                        <Button
                            variant="default"
                            size="compact-xs"
                            radius="xl"
                            onClick={() => setIsExpanded(true)}
                        >
                            Show more
                        </Button>
                    </Box>
                ) : null}
            </Box>
            {isOverflowing && isExpanded ? (
                <Button
                    variant="subtle"
                    color="gray"
                    size="compact-xs"
                    w="fit-content"
                    mx="auto"
                    onClick={() => setIsExpanded(false)}
                >
                    Show less
                </Button>
            ) : null}
        </Stack>
    );
};

type Props = {
    projectUuid: string;
    dashboardUuid: string;
    height: HomepageDashboardBlockHeight;
};

const DashboardBlockGrid: FC<Props> = ({
    projectUuid,
    dashboardUuid,
    height,
}) => (
    <DashboardProvider
        // A different dashboard is a different store
        key={dashboardUuid}
        projectUuid={projectUuid}
        dashboardUuid={dashboardUuid}
        isUrlSyncDisabled
    >
        <TileQueryQueueProvider>
            <ControlsEditorProvider isEditMode={false}>
                <ReadOnlyDashboardContext.Provider value>
                    <Body height={height} />
                </ReadOnlyDashboardContext.Provider>
            </ControlsEditorProvider>
        </TileQueryQueueProvider>
    </DashboardProvider>
);

export default DashboardBlockGrid;
