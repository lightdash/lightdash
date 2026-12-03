import { type HomepageDashboardBlockHeight } from '@lightdash/common';
import { Box, Button, Stack } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { useMemo, useState, type ComponentProps, type FC } from 'react';
import {
    selectActiveTab,
    useDashboardSelector,
} from '../../../../features/dashboard/store';
import TileQueryQueueProvider from '../../../../features/dashboard/tileQueryQueue/TileQueryQueueProvider';
import { useSeedDashboardTiles } from '../../../../features/dashboard/useSeedDashboardTiles';
import { ControlsEditorProvider } from '../../../../features/dashboardControls/ControlsEditorProvider';
import { FilterBarPopoversProvider } from '../../../../features/dashboardFilters/FilterRequirements/FilterBarPopoversProvider';
import DashboardTabs from '../../../../features/dashboardTabs';
import { CanvasZoom } from '../../../../features/dashboardTabs/CanvasZoom';
import { getViewModeActiveTabTiles } from '../../../../features/dashboardTabs/gridUtils';
import DashboardProvider from '../../../../providers/Dashboard/DashboardProvider';
import useDashboardContext from '../../../../providers/Dashboard/useDashboardContext';
import '../../../../styles/react-grid.css';
import classes from './blockStyles.module.css';
import {
    DASHBOARD_BLOCK_HEIGHT_PX,
    DASHBOARD_BLOCK_ZOOM,
    startsBelowHeight,
} from './dashboardBlockHeight';

const noop = () => {};
const asyncNoop = async () => {};

// The dashboard body's editing inputs. A preview never edits, but they stay
// required on the body so a new editing input cannot be forgotten here.
const NO_EDITING: Pick<
    ComponentProps<typeof DashboardTabs>,
    | 'isEditMode'
    | 'editFiltersVisibility'
    | 'onEditFiltersVisibilityChange'
    | 'addingTab'
    | 'setAddingTab'
    | 'handleAddTiles'
    | 'handleUpdateTiles'
    | 'handleDeleteTile'
    | 'handleBatchDeleteTiles'
    | 'handleEditTile'
    | 'setGridWidth'
    | 'fitToScreenRowHeight'
    | 'isFitToScreenSnapping'
    | 'gridContainerRef'
> = {
    isEditMode: false,
    // The homepage shows the dashboard as saved: no controls
    editFiltersVisibility: 'hidden',
    onEditFiltersVisibilityChange: noop,
    addingTab: false,
    setAddingTab: noop,
    handleAddTiles: asyncNoop,
    handleUpdateTiles: asyncNoop,
    handleDeleteTile: asyncNoop,
    handleBatchDeleteTiles: noop,
    handleEditTile: noop,
    setGridWidth: noop,
    fitToScreenRowHeight: null,
    isFitToScreenSnapping: false,
    gridContainerRef: noop,
};

const Preview: FC<{ height: HomepageDashboardBlockHeight }> = ({ height }) => {
    const dashboard = useDashboardContext((c) => c.dashboard);
    const storeTiles = useSeedDashboardTiles();
    const activeTab = useDashboardSelector(selectActiveTab);
    const hasTilesThatSupportFilters = useDashboardContext(
        (c) => c.hasTilesThatSupportFilters,
    );
    // Stays open while the viewer moves between tabs
    const [isExpanded, setIsExpanded] = useState(false);

    const heightPx = DASHBOARD_BLOCK_HEIGHT_PX[height];
    // The cap is in screen pixels; tiles are measured before the zoom
    const zoom = heightPx === null ? 1 : DASHBOARD_BLOCK_ZOOM;
    const unzoomedHeightPx = heightPx === null ? null : heightPx / zoom;
    const { shownTiles, hasTilesBelowHeight } = useMemo(() => {
        if (!dashboard || !storeTiles || unzoomedHeightPx === null) {
            return { shownTiles: storeTiles, hasTilesBelowHeight: false };
        }
        const firstVisibleTab = dashboard.tabs.find((tab) => !tab.hidden);
        // Only this tab is cut: the other tabs are not mounted
        const belowHeight = new Set(
            getViewModeActiveTabTiles(
                storeTiles,
                dashboard.tabs,
                activeTab?.uuid ?? firstVisibleTab?.uuid,
            ).filter((tile) => startsBelowHeight(tile, unzoomedHeightPx)),
        );
        return {
            shownTiles: isExpanded
                ? storeTiles
                : storeTiles.filter((tile) => !belowHeight.has(tile)),
            hasTilesBelowHeight: belowHeight.size > 0,
        };
    }, [dashboard, storeTiles, activeTab?.uuid, isExpanded, unzoomedHeightPx]);
    // Measured, not worked out from saved positions: a narrow screen stacks
    // the tiles into one column
    const { ref: contentRef, height: contentHeight } = useElementSize();
    const isOverflowing =
        heightPx !== null &&
        (hasTilesBelowHeight || contentHeight * zoom > heightPx);
    const isClipped = isOverflowing && !isExpanded;

    if (!dashboard || !shownTiles) return null;

    return (
        <Stack gap="xs">
            <Box
                className={classes.dashboardClip}
                mah={isClipped && heightPx !== null ? heightPx : undefined}
            >
                <CanvasZoom zoom={zoom}>
                    {/* Laid out wider, then drawn smaller, to fill the column */}
                    <Box
                        ref={contentRef}
                        w={`${100 / zoom}%`}
                        ml={`${(100 - 100 / zoom) / 2}%`}
                    >
                        <FilterBarPopoversProvider>
                            <DashboardTabs
                                {...NO_EDITING}
                                hasTilesThatSupportFilters={
                                    hasTilesThatSupportFilters
                                }
                                activeTab={activeTab}
                                dashboardTiles={shownTiles}
                            />
                        </FilterBarPopoversProvider>
                    </Box>
                </CanvasZoom>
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

const DashboardBlockBody: FC<Props> = ({
    projectUuid,
    dashboardUuid,
    height,
}) => (
    <DashboardProvider
        // A different dashboard is a different store
        key={dashboardUuid}
        projectUuid={projectUuid}
        dashboardUuid={dashboardUuid}
        isInlinePreview
    >
        <TileQueryQueueProvider>
            <ControlsEditorProvider isEditMode={false}>
                <Preview height={height} />
            </ControlsEditorProvider>
        </TileQueryQueueProvider>
    </DashboardProvider>
);

export default DashboardBlockBody;
