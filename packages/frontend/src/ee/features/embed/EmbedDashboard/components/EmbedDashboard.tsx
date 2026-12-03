import {
    ChartType,
    DASHBOARD_GRID_CLASS,
    DashboardTileTypes,
    EMBED_MINIMAL_SEARCH_PARAM,
    FeatureFlags,
    QueryExecutionContext,
    SessionStorageKeys,
    assertUnreachable,
    canAddDashboardFiltersInEmbed,
    getDefaultChartTileSize,
    isDashboardChartTileType,
    isFilterInteractivityEnabled,
    isParameterInteractivityVisible,
    isTileInEmbedExport,
    translateDashboardControlNames,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardTile,
    type EmbedDashboard as EmbedDashboardType,
    type ParametersValuesMap,
    type SavedChart,
    getEmbedWriteSpaceUuids,
    type DashboardVersionedFields,
} from '@lightdash/common';
import { Box, Button, Group, Tabs, TextInput } from '@mantine/core';
import { useSessionStorage } from '@mantine/hooks';
import { IconCheck, IconPencil, IconUnlink, IconX } from '@tabler/icons-react';
import { isEqual } from 'es-toolkit/compat';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import { type Layout } from 'react-grid-layout';
import { useLocation } from 'react-router';
import { v4 as uuid4 } from 'uuid';
import headerClasses from '../../../../../components/common/Dashboard/DashboardHeader.module.css';
import { DocumentTitle } from '../../../../../components/common/DocumentTitle';
import MantineIcon from '../../../../../components/common/MantineIcon';
import ScreenshotReadyIndicator from '../../../../../components/common/ScreenshotReadyIndicator';
import SuboptimalState from '../../../../../components/common/SuboptimalState/SuboptimalState';
import AddTileButton from '../../../../../components/DashboardTiles/AddTileButton';
import DashboardChartTile from '../../../../../components/DashboardTiles/DashboardChartTile';
import LoomTile from '../../../../../components/DashboardTiles/DashboardLoomTile';
import SqlChartTile from '../../../../../components/DashboardTiles/DashboardSqlChartTile';
import TileBase from '../../../../../components/DashboardTiles/TileBase';
import UnmetRequirementsPlaceholder from '../../../../../components/DashboardTiles/UnmetRequirementsPlaceholder';
import { ComposerChartNotAvailableTile } from '../../../../../features/composerCharts/components/DashboardComposerChartTile';
import {
    selectActiveTab,
    selectDashboardFilters,
    selectDashboardParameters,
    selectDashboardTabs,
    selectDashboardTiles,
    selectHaveFiltersChanged,
    selectHaveTabsChanged,
    selectHaveTilesChanged,
    selectIsAddFilterDisabled,
    selectIsDateZoomDisabled,
    dashboardDateZoomActions,
    dashboardParametersActions,
    useDashboardDispatch,
    useDashboardSelector,
    combineDashboardFilters,
    useDashboardTemporaryFilters,
    useDashboardUnmetFilterRequirements,
} from '../../../../../features/dashboard/store';
import { type ControlContractClassNames } from '../../../../../features/dashboardControls/controlContractClasses';
import { ControlsEditorProvider } from '../../../../../features/dashboardControls/ControlsEditorProvider';
import { DateZoomTileOverlays } from '../../../../../features/dashboardControls/DateZoomTileOverlay';
import { DateZoomTilesBar } from '../../../../../features/dashboardControls/DateZoomTilesBar';
import { FieldTilesBar } from '../../../../../features/dashboardControls/FieldTilesBar';
import pillClasses from '../../../../../features/dashboardControls/FilterPills.module.css';
import { ParameterTileOverlays } from '../../../../../features/dashboardControls/ParameterTileOverlay';
import { ParameterTilesBar } from '../../../../../features/dashboardControls/ParameterTilesBar';
import { TabCounts } from '../../../../../features/dashboardControls/TabCounts';
import { TileOverlays } from '../../../../../features/dashboardControls/TileOverlay';
import { useControlDraftResets } from '../../../../../features/dashboardControls/useControlDraftResets';
import { useIsControlEdited } from '../../../../../features/dashboardControls/useIsControlEdited';
import GuidedFilterSetupOverlay from '../../../../../features/dashboardFilters/FilterRequirements/GuidedFilterSetupOverlay';
import {
    doesFilterRequirementApplyToTiles,
    getUnmetFilterRequirementMembers,
} from '../../../../../features/dashboardFilters/FilterRequirements/utils';
import {
    convertLayoutToBaseCoordinates,
    getDashboardLayouts,
    type DashboardLayouts,
    getResponsiveGridLayoutProps,
    type ResponsiveGridLayoutProps,
} from '../../../../../features/dashboardTabs/gridUtils';
import { ResponsiveGridLayout } from '../../../../../features/dashboardTabs/ResponsiveGridLayout';
// eslint-disable-next-line css-modules/no-unused-class
import tabStyles from '../../../../../features/dashboardTabs/tabs.module.css';
import {
    appendNewTilesToBottom,
    useUpdateDashboard,
} from '../../../../../hooks/dashboard/useDashboard';
import { useServerFeatureFlag } from '../../../../../hooks/useServerOrClientFeatureFlag';
import useDashboardContext from '../../../../../providers/Dashboard/useDashboardContext';
import useDashboardTileStatusContext from '../../../../../providers/Dashboard/useDashboardTileStatusContext';
import { type EmbedExploreOptions } from '../../../../providers/Embed/types';
import useEmbed from '../../../../providers/Embed/useEmbed';
import { LightdashEventType } from '../../events/types';
import { useEmbedContentHeightEvent } from '../../hooks/useEmbedContentHeightEvent';
import { useEmbedDashboardTabChange } from '../../hooks/useEmbedDashboardTabChange';
import { embedContractClass } from '../../styles/embedClassContract';
import { applyFilterLabelOverrides } from '../filterLabelOverrides';
import {
    useEmbedDashboard,
    useEmbedDashboardRefreshKey,
    useEmbedSavedParameters,
} from '../hooks';
import {
    type ChartSaveDestination,
    type EmbedChartSaveDashboard,
} from '../types';
import { canUseEmbeddedChartBuilder } from '../utils';
import classes from './EmbedDashboard.module.css';
import { EmbedDashboardAiAgentContextPublisher } from './EmbedDashboardAiAgentContextPublisher';
import EmbedDashboardChartEditorModal from './EmbedDashboardChartEditorModal';
import EmbedDashboardChartTile from './EmbedDashboardChartTile';
import EmbedDashboardContentStateEvent from './EmbedDashboardContentStateEvent';
import EmbedDashboardHeader from './EmbedDashboardHeader';
import {
    buildEmbedDashboardUpdate,
    getEmbedControlDrafts,
    haveEmbedControlsChanged,
} from './embedDashboardSave';
import EmbedDataAppTile from './EmbedDataAppTile';
import { EmbedHeadingTile } from './EmbedHeadingTile';
import { EmbedMarkdownTile } from './EmbedMarkdownTile';
import '../../../../../styles/react-grid.css';

const CONTROL_CONTRACT_CLASSES: ControlContractClassNames = {
    editor: embedContractClass('ld-dashboard-control-editor'),
    addFilterDropdown: embedContractClass('ld-dashboard-add-filter-dropdown'),
    filterDropdown: embedContractClass('ld-dashboard-filter-dropdown'),
    parameter: embedContractClass('ld-dashboard-parameter'),
    parameterDropdown: embedContractClass('ld-dashboard-parameter-dropdown'),
    dateZoom: embedContractClass('ld-dashboard-date-zoom'),
    dateZoomDropdown: embedContractClass('ld-dashboard-date-zoom-dropdown'),
};

const EMBED_EDIT_TILE_TYPES = [
    DashboardTileTypes.SAVED_CHART,
    DashboardTileTypes.MARKDOWN,
    DashboardTileTypes.HEADING,
];

// While a control is edited the toolbar is inert, Save and Cancel included:
// Apply or Cancel in the editor ends the control first, as the app's header,
// whose guard attribute it shares so Save draws as an outline meanwhile
const EmbedToolbarGuard: FC<{ children: ReactNode }> = ({ children }) => {
    const isLocked = useIsControlEdited(true);
    return (
        <Box
            display="contents"
            className={pillClasses.inert}
            data-embed-toolbar-guard
            data-dashboard-header-guard
            inert={isLocked || undefined}
        >
            {children}
        </Box>
    );
};

const EmbedTileLoadTracker: FC<{
    tile: DashboardTile;
    hasUnmetFilterRequirements: boolean;
}> = ({ tile, hasUnmetFilterRequirements }) => {
    const markEmbedTileComplete = useDashboardTileStatusContext(
        (c) => c.markEmbedTileComplete,
    );
    const hasQueryBlocked =
        (tile.type === DashboardTileTypes.SAVED_CHART ||
            tile.type === DashboardTileTypes.SQL_CHART) &&
        hasUnmetFilterRequirements;
    const tracksItsOwnLoad =
        !hasQueryBlocked &&
        (tile.type === DashboardTileTypes.SAVED_CHART ||
            tile.type === DashboardTileTypes.SQL_CHART ||
            tile.type === DashboardTileTypes.DATA_APP);

    useEffect(() => {
        if (!tracksItsOwnLoad) markEmbedTileComplete(tile.uuid);
    }, [markEmbedTileComplete, tile.uuid, tracksItsOwnLoad]);

    return null;
};

// Isolated so tile reports only re-render this, not the whole dashboard.
const EmbedExportReadyIndicator: FC<{ awaitedTileUuids: string[] }> = ({
    awaitedTileUuids,
}) => {
    const screenshotReadyTiles = useDashboardSelector(
        (state) => state.tileStatus.screenshotReadyTiles,
    );
    const screenshotErroredTiles = useDashboardSelector(
        (state) => state.tileStatus.screenshotErroredTiles,
    );
    const isReady = awaitedTileUuids.every(
        (tileUuid) =>
            screenshotReadyTiles.has(tileUuid) ||
            screenshotErroredTiles.has(tileUuid),
    );
    if (!isReady) return null;
    return (
        <ScreenshotReadyIndicator
            tilesTotal={awaitedTileUuids.length}
            tilesReady={screenshotReadyTiles.size}
            tilesErrored={screenshotErroredTiles.size}
        />
    );
};

const EmbedDashboardGrid: FC<{
    filteredTiles: DashboardTile[];
    layouts: DashboardLayouts;
    dashboard: any;
    projectUuid: string;
    paletteColors?: string[];
    paletteDarkColors?: string[] | null;
    hasUnmetFilterRequirements: boolean;
    isTabEmpty?: boolean;
    gridProps: ResponsiveGridLayoutProps;
    isEditMode: boolean;
    onLayoutChange: (layout: Layout[]) => void;
    onDeleteTile: (tile: DashboardTile) => void;
    onEditTile: (tile: DashboardTile) => void;
    onEditChart?: (chart: SavedChart) => void;
    canEditChart?: (chart: SavedChart) => boolean;
    onExplore?: (options: EmbedExploreOptions) => void;
    useDashboardEditorTileQueries: boolean;
}> = ({
    filteredTiles,
    layouts,
    dashboard,
    projectUuid,
    paletteColors,
    paletteDarkColors,
    hasUnmetFilterRequirements,
    isTabEmpty,
    gridProps,
    isEditMode,
    onLayoutChange,
    onDeleteTile,
    onEditTile,
    onEditChart,
    canEditChart,
    onExplore,
    useDashboardEditorTileQueries,
}) => (
    <Group grow pt="sm" px="xs">
        {isTabEmpty ? (
            <Box mt="3xl" ta="center">
                <SuboptimalState
                    title="Tab is empty"
                    description="This tab has no tiles"
                />
            </Box>
        ) : (
            <div className={tabStyles.tabGridContainer}>
                {filteredTiles.map((tile) => (
                    <EmbedTileLoadTracker
                        key={tile.uuid}
                        tile={tile}
                        hasUnmetFilterRequirements={hasUnmetFilterRequirements}
                    />
                ))}
                <ResponsiveGridLayout
                    {...gridProps}
                    layouts={layouts}
                    onDragStop={onLayoutChange}
                    onResizeStop={onLayoutChange}
                    className="react-grid-layout-dashboard"
                >
                    {filteredTiles.map((tile, index) => (
                        <div key={tile.uuid} data-tile-uuid={tile.uuid}>
                            {(tile.type === DashboardTileTypes.SAVED_CHART ||
                                tile.type === DashboardTileTypes.SQL_CHART) &&
                            hasUnmetFilterRequirements ? (
                                // Placeholder instead of the tile so its
                                // query hooks never mount while locked
                                <TileBase
                                    key={tile.uuid}
                                    isLoading={false}
                                    title={''}
                                    tile={tile}
                                    isEditMode={isEditMode}
                                    onDelete={() => onDeleteTile(tile)}
                                    onEdit={onEditTile}
                                >
                                    <UnmetRequirementsPlaceholder />
                                </TileBase>
                            ) : tile.type === DashboardTileTypes.SAVED_CHART ? (
                                useDashboardEditorTileQueries ? (
                                    <DashboardChartTile
                                        key={tile.uuid}
                                        minimal
                                        tile={tile}
                                        isEditMode={isEditMode}
                                        onDelete={() => onDeleteTile(tile)}
                                        onEdit={onEditTile}
                                        onEditChart={onEditChart}
                                        canEditChart={canEditChart}
                                        onExplore={onExplore}
                                        embeddedDashboardInteractions={{
                                            canDrillDown:
                                                dashboard.canExplore &&
                                                onExplore !== undefined,
                                            canCrossFilter:
                                                canAddDashboardFiltersInEmbed(
                                                    dashboard.dashboardFiltersInteractivity,
                                                ),
                                            onDrillDownExplore: onExplore,
                                        }}
                                        canExportCsv={dashboard.canExportCsv}
                                        canExportImages={
                                            dashboard.canExportImages
                                        }
                                        canViewExplore={dashboard.canExplore}
                                        queryContextOverride={
                                            QueryExecutionContext.DASHBOARD
                                        }
                                        colorPaletteOverride={paletteColors}
                                        darkColorPaletteOverride={
                                            paletteDarkColors
                                        }
                                    />
                                ) : (
                                    <EmbedDashboardChartTile
                                        projectUuid={projectUuid}
                                        dashboardSlug={dashboard.slug}
                                        paletteColors={paletteColors}
                                        paletteDarkColors={paletteDarkColors}
                                        key={tile.uuid}
                                        minimal
                                        tile={tile}
                                        isEditMode={isEditMode}
                                        onDelete={() => onDeleteTile(tile)}
                                        onEdit={onEditTile}
                                        canExportCsv={dashboard.canExportCsv}
                                        canExportImages={
                                            dashboard.canExportImages
                                        }
                                        canViewExplore={dashboard.canExplore}
                                        embeddedDashboardInteractions={{
                                            canDrillDown:
                                                dashboard.canExplore &&
                                                onExplore !== undefined,
                                            canCrossFilter:
                                                canAddDashboardFiltersInEmbed(
                                                    dashboard.dashboardFiltersInteractivity,
                                                ),
                                            onDrillDownExplore: onExplore,
                                        }}
                                        locked={hasUnmetFilterRequirements}
                                        tileIndex={index}
                                    />
                                )
                            ) : tile.type === DashboardTileTypes.MARKDOWN ? (
                                <EmbedMarkdownTile
                                    key={tile.uuid}
                                    tile={tile}
                                    isEditMode={isEditMode}
                                    onDelete={() => onDeleteTile(tile)}
                                    onEdit={onEditTile}
                                    tileIndex={index}
                                    dashboardSlug={dashboard.slug}
                                />
                            ) : tile.type === DashboardTileTypes.LOOM ? (
                                <LoomTile
                                    key={tile.uuid}
                                    tile={tile}
                                    isEditMode={isEditMode}
                                    onDelete={() => onDeleteTile(tile)}
                                    onEdit={onEditTile}
                                />
                            ) : tile.type === DashboardTileTypes.SQL_CHART ? (
                                <SqlChartTile
                                    key={tile.uuid}
                                    tile={tile}
                                    isEditMode={isEditMode}
                                    onDelete={() => onDeleteTile(tile)}
                                    onEdit={onEditTile}
                                    isEmbed={!useDashboardEditorTileQueries}
                                    projectUuidOverride={projectUuid}
                                    dashboardUuidOverride={dashboard.uuid}
                                />
                            ) : tile.type === DashboardTileTypes.HEADING ? (
                                <EmbedHeadingTile
                                    key={tile.uuid}
                                    tile={tile}
                                    isEditMode={isEditMode}
                                    onDelete={() => onDeleteTile(tile)}
                                    onEdit={onEditTile}
                                    tileIndex={index}
                                    dashboardSlug={dashboard.slug}
                                />
                            ) : tile.type === DashboardTileTypes.DATA_APP ? (
                                <EmbedDataAppTile
                                    key={tile.uuid}
                                    tile={tile}
                                    projectUuid={projectUuid}
                                />
                            ) : tile.type ===
                              DashboardTileTypes.COMPOSER_CHART ? (
                                <ComposerChartNotAvailableTile
                                    key={tile.uuid}
                                    minimal
                                    tile={tile}
                                    isEditMode={isEditMode}
                                    onDelete={() => onDeleteTile(tile)}
                                    onEdit={onEditTile}
                                />
                            ) : (
                                assertUnreachable(
                                    tile,
                                    `Dashboard tile type is not recognised`,
                                )
                            )}
                        </div>
                    ))}
                </ResponsiveGridLayout>
            </div>
        )}
    </Group>
);

const EmbedDashboard: FC<{
    containerStyles?: React.CSSProperties;
    initialDashboard?: EmbedDashboardType;
    isEditMode?: boolean;
    onEditModeChange?: (isEditMode: boolean) => void;
    chartSaveDestinations?: ChartSaveDestination[];
    sharesViewWithAiAgent?: boolean;
    refreshKey?: number;
    definitionRefreshKey?: number;
}> = ({
    containerStyles,
    initialDashboard,
    isEditMode: controlledIsEditMode,
    onEditModeChange,
    chartSaveDestinations,
    sharesViewWithAiAgent = true,
    refreshKey,
    definitionRefreshKey,
}) => {
    const projectUuid = useDashboardContext((c) => c.projectUuid);
    const activeTab = useDashboardSelector(selectActiveTab);
    const setActiveTab = useDashboardContext((c) => c.setActiveTab);
    const dashboardTiles = useDashboardSelector(selectDashboardTiles);
    const setDashboardTiles = useDashboardContext((c) => c.setDashboardTiles);
    const setHaveTilesChanged = useDashboardContext(
        (c) => c.setHaveTilesChanged,
    );
    const haveTilesChanged = useDashboardSelector(selectHaveTilesChanged);
    const dashboardFilters = useDashboardSelector(selectDashboardFilters);
    const dashboardTemporaryFilters = useDashboardTemporaryFilters();
    const haveFiltersChanged = useDashboardSelector(selectHaveFiltersChanged);
    const setHaveFiltersChanged = useDashboardContext(
        (c) => c.setHaveFiltersChanged,
    );
    const resetDashboardFilters = useDashboardContext(
        (c) => c.resetDashboardFilters,
    );
    const isAddFilterDisabled = useDashboardSelector(selectIsAddFilterDisabled);
    const dashboardParameters = useDashboardSelector(selectDashboardParameters);
    const dashboardTabs = useDashboardSelector(selectDashboardTabs);
    const setDashboardTabs = useDashboardContext((c) => c.setDashboardTabs);
    const setHaveTabsChanged = useDashboardContext((c) => c.setHaveTabsChanged);
    const haveTabsChanged = useDashboardSelector(selectHaveTabsChanged);
    const dashboardDispatch = useDashboardDispatch();
    const setDateZoomGranularity = useDashboardContext(
        (c) => c.setDateZoomGranularity,
    );
    const isDateZoomDisabled = useDashboardSelector(selectIsDateZoomDisabled);
    const setIsDateZoomDisabled = useDashboardContext(
        (c) => c.setIsDateZoomDisabled,
    );
    const { resetControlDrafts, settleControlDrafts } = useControlDraftResets();

    const {
        dashboardUuid: embedDashboardUuid,
        dispatchEmbedEvent,
        embedToken,
        embedWriteContext,
        languageMap,
        mode,
        onExplore,
        paletteUuid,
        writeActions,
    } = useEmbed();
    const { pathname, search } = useLocation();
    const [contentElement, setContentElement] = useState<HTMLDivElement | null>(
        null,
    );
    useEmbedContentHeightEvent(contentElement);
    // Server-side PDF export render: tiles only, seeded with the viewer's state.
    const [isMinimal] = useState(
        () =>
            mode === 'direct' &&
            new URLSearchParams(search).get(EMBED_MINIMAL_SEARCH_PARAM) ===
                'true',
    );
    const [exportSelectedTabs] = useState<string[] | null>(() => {
        const param = new URLSearchParams(search).get('selectedTabs');
        if (!param) return null;
        try {
            return JSON.parse(param) as string[];
        } catch {
            return null;
        }
    });
    const [exportFilters] = useSessionStorage<DashboardFilters | undefined>({
        key: SessionStorageKeys.SEND_NOW_SCHEDULER_DASHBOARD_FILTERS,
        getInitialValueInEffect: false,
    });
    const [exportParameters] = useSessionStorage<
        ParametersValuesMap | undefined
    >({
        key: SessionStorageKeys.SEND_NOW_SCHEDULER_PARAMETERS,
        getInitialValueInEffect: false,
    });
    const [localDashboard, setLocalDashboard] = useState<
        EmbedDashboardType | undefined
    >(initialDashboard);
    const [uncontrolledIsEditMode, setUncontrolledIsEditMode] = useState(false);
    const isEditModeControlled = controlledIsEditMode !== undefined;
    const isEditMode = controlledIsEditMode ?? uncontrolledIsEditMode;
    const { data: dashboardControlsFlag } = useServerFeatureFlag(
        FeatureFlags.DashboardControls,
    );
    const isControlsEnabled = dashboardControlsFlag?.enabled === true;
    const setIsEditMode = useCallback(
        (nextIsEditMode: boolean) => {
            if (!isEditModeControlled) {
                setUncontrolledIsEditMode(nextIsEditMode);
            }
            onEditModeChange?.(nextIsEditMode);
        },
        [isEditModeControlled, onEditModeChange],
    );
    const [draftDashboardName, setDraftDashboardName] = useState(
        initialDashboard?.name ?? '',
    );

    if (!embedToken) {
        throw new Error('Embed token is required');
    }

    const { data: fetchedDashboard, error: dashboardError } = useEmbedDashboard(
        projectUuid,
        paletteUuid,
        !initialDashboard,
        embedDashboardUuid,
    );
    useEmbedDashboardRefreshKey(
        { refreshKey, definitionRefreshKey },
        isEditMode,
    );
    useEffect(() => {
        if (initialDashboard) {
            setLocalDashboard(initialDashboard);
        }
    }, [initialDashboard]);

    useEffect(() => {
        if (!fetchedDashboard) return;
        if (!isMinimal) {
            setLocalDashboard(fetchedDashboard);
            return;
        }
        setLocalDashboard({
            ...fetchedDashboard,
            filters: exportFilters ?? fetchedDashboard.filters,
            parameters: exportParameters
                ? Object.fromEntries(
                      Object.entries(exportParameters).map(([key, value]) => [
                          key,
                          { parameterName: key, value },
                      ]),
                  )
                : fetchedDashboard.parameters,
        });
    }, [exportFilters, exportParameters, fetchedDashboard, isMinimal]);

    const dashboard = localDashboard;

    const handleDashboardUpdateSuccess = useCallback(
        (updatedDashboard: EmbedDashboardType) => {
            setLocalDashboard((currentDashboard) => ({
                ...currentDashboard,
                ...updatedDashboard,
            }));
            setDashboardTiles(updatedDashboard.tiles);
            setDashboardTabs(updatedDashboard.tabs);
            setDraftDashboardName(updatedDashboard.name);
            setHaveTilesChanged(false);
            setHaveTabsChanged(false);
            setHaveFiltersChanged(false);
            if (isControlsEnabled) settleControlDrafts(updatedDashboard.config);
            setIsEditMode(false);
            dispatchEmbedEvent(LightdashEventType.DashboardSaved, {
                dashboardUuid: updatedDashboard.uuid,
                action: 'updated',
            });
        },
        [
            dispatchEmbedEvent,
            isControlsEnabled,
            settleControlDrafts,
            setDashboardTabs,
            setDashboardTiles,
            setHaveFiltersChanged,
            setHaveTabsChanged,
            setHaveTilesChanged,
            setIsEditMode,
        ],
    );

    const { mutate: updateDashboard, isLoading: isSaving } = useUpdateDashboard(
        dashboard?.uuid,
        projectUuid,
        false,
        handleDashboardUpdateSuccess,
    );

    useEffect(() => {
        if (dashboard) {
            setDashboardTiles(dashboard.tiles);
        }
    }, [dashboard, setDashboardTiles]);

    useEmbedSavedParameters(
        dashboard,
        isEditMode,
        isMinimal ? exportParameters : undefined,
    );

    useEffect(() => {
        if (!dashboard || isEditMode) return;

        setDraftDashboardName(dashboard.name);
    }, [dashboard, isEditMode]);

    const dashboardContentOverrides = useMemo(
        () =>
            dashboard ? languageMap?.dashboard?.[dashboard.slug] : undefined,
        [dashboard, languageMap],
    );
    const filterLabelOverrides = dashboardContentOverrides?.filters;

    const writeSpaceUuids = useMemo(
        () => getEmbedWriteSpaceUuids(writeActions),
        [writeActions],
    );
    const canWriteDashboard =
        !!dashboard &&
        writeSpaceUuids.includes(dashboard.spaceUuid) &&
        embedWriteContext?.canUpdateDashboard === true;
    const isEditorInEditMode = canWriteDashboard && isEditMode;

    // Translated filter labels are applied before the dashboard seeds the
    // provider so every viewer surface (pills, guided setup, popovers) sees
    // them; handleSaveDashboard restores the untranslated labels.
    const translatedFilters = useMemo(
        () =>
            dashboard && filterLabelOverrides
                ? applyFilterLabelOverrides(
                      dashboard.filters,
                      filterLabelOverrides,
                  )
                : dashboard?.filters,
        [dashboard, filterLabelOverrides],
    );
    // Section, parameter control and date zoom names are translated for
    // viewing only: an editor in edit mode works on, and saves, the source names
    const translatedConfig = useMemo(
        () =>
            dashboard?.config &&
            dashboardContentOverrides &&
            !isEditorInEditMode
                ? translateDashboardControlNames(
                      dashboard.config,
                      dashboardContentOverrides,
                  )
                : dashboard?.config,
        [dashboard, dashboardContentOverrides, isEditorInEditMode],
    );
    const translatedDashboard = useMemo(
        () =>
            dashboard &&
            translatedFilters &&
            (translatedFilters !== dashboard.filters ||
                translatedConfig !== dashboard.config)
                ? {
                      ...dashboard,
                      filters: translatedFilters,
                      config: translatedConfig,
                  }
                : dashboard,
        [dashboard, translatedFilters, translatedConfig],
    );

    const setEmbedDashboard = useDashboardContext((c) => c.setEmbedDashboard);
    useEffect(() => {
        if (translatedDashboard) {
            setEmbedDashboard(translatedDashboard);
        }
    }, [translatedDashboard, setEmbedDashboard]);
    const unmetFilterRequirements = useDashboardUnmetFilterRequirements();
    const filterableFieldsByTileUuid = useDashboardContext(
        (c) => c.filterableFieldsByTileUuid,
    );

    const currentDashboardTiles = useMemo(
        () => dashboardTiles ?? dashboard?.tiles ?? [],
        [dashboard?.tiles, dashboardTiles],
    );
    // Ensure dashboard tabs are set in context
    useEffect(() => {
        if (!dashboardTabs.length && dashboard && dashboard.tabs.length > 0) {
            setDashboardTabs(dashboard.tabs);
        }
    }, [dashboardTabs, setDashboardTabs, dashboard]);

    const translatedTabNames = useMemo(
        () =>
            new Map(
                dashboardTabs.map((tab, index) => {
                    const translatedName =
                        dashboardContentOverrides?.tabs?.[index]?.name;
                    return [
                        tab.uuid,
                        typeof translatedName === 'string' && translatedName
                            ? translatedName
                            : tab.name,
                    ];
                }),
            ),
        [dashboardContentOverrides?.tabs, dashboardTabs],
    );

    // Embed is always view-only — hidden tabs (and their tiles) must not
    // surface, neither in the tab bar nor in the grid.
    const visibleTabs = useMemo(
        () => dashboardTabs.filter((tab) => !tab.hidden),
        [dashboardTabs],
    );

    // Filter tiles by active tab
    const filteredTiles = useMemo(() => {
        const hiddenTabUuids = new Set(
            dashboardTabs.filter((t) => t.hidden).map((t) => t.uuid),
        );
        const tilesOnVisibleTabs = currentDashboardTiles.filter(
            (tile) => !tile.tabUuid || !hiddenTabUuids.has(tile.tabUuid),
        );

        // If no tabs or only one visible tab, show all tiles on visible tabs
        if (visibleTabs.length <= 1) {
            return tilesOnVisibleTabs;
        }

        // Make sure we have a tab selected
        const tab = activeTab || visibleTabs[0];

        // If there are tabs, filter tiles by active tab
        if (tab) {
            return tilesOnVisibleTabs.filter((tile) => {
                // Show tiles that belong to the active tab
                const tileBelongsToActiveTab = tile.tabUuid === tab.uuid;

                // Show tiles that don't belong to any tab (legacy tiles) on the first tab
                const tileHasNoTab = !tile.tabUuid;
                const isFirstTab = tab.uuid === visibleTabs[0]?.uuid;

                return tileBelongsToActiveTab || (tileHasNoTab && isFirstTab);
            });
        }

        return [];
    }, [currentDashboardTiles, dashboardTabs, visibleTabs, activeTab]);

    // Check if tabs should be enabled (more than one visible tab)
    const tabsEnabled = visibleTabs.length > 1;

    // A filter's tabs are unknown until the tile fields load, so until then
    // every requirement applies and no tile queries without its filter
    const isRequirementScopeKnown =
        filterableFieldsByTileUuid !== undefined ||
        !currentDashboardTiles.some(
            (tile) =>
                isDashboardChartTileType(tile) &&
                !!tile.properties.savedChartUuid,
        );
    const doesRequirementApplyToTiles = useCallback(
        (members: DashboardFilterRule[], tiles: DashboardTile[]) =>
            !tabsEnabled ||
            !isRequirementScopeKnown ||
            doesFilterRequirementApplyToTiles(
                members,
                tiles,
                filterableFieldsByTileUuid,
            ),
        [tabsEnabled, isRequirementScopeKnown, filterableFieldsByTileUuid],
    );
    const hasUnmetFilterRequirementsForTiles = useCallback(
        (tiles: DashboardTile[]) =>
            unmetFilterRequirements.some((requirement) =>
                doesRequirementApplyToTiles(
                    getUnmetFilterRequirementMembers(requirement),
                    tiles,
                ),
            ),
        [unmetFilterRequirements, doesRequirementApplyToTiles],
    );
    const doesRequirementApplyToActiveTab = useCallback(
        (members: DashboardFilterRule[]) =>
            doesRequirementApplyToTiles(members, filteredTiles),
        [doesRequirementApplyToTiles, filteredTiles],
    );
    const hasUnmetFilterRequirements = useMemo(
        () => hasUnmetFilterRequirementsForTiles(filteredTiles),
        [hasUnmetFilterRequirementsForTiles, filteredTiles],
    );

    // Guided setup card over the locked grid; dismissal lasts until reload
    const [isGuidedSetupDismissed, setIsGuidedSetupDismissed] = useState(false);
    const showGuidedSetup = useMemo(
        () =>
            !isEditMode &&
            !isGuidedSetupDismissed &&
            hasUnmetFilterRequirements,
        [isEditMode, isGuidedSetupDismissed, hasUnmetFilterRequirements],
    );

    // Sync tabs with the URL for direct iframes and emit user-triggered changes
    // for both direct iframe and SDK embeds.
    const handleTabChange = useEmbedDashboardTabChange({
        activeTab,
        mode,
        pathname,
        search,
        setActiveTab,
        visibleTabs,
    });

    const gridProps = getResponsiveGridLayoutProps({
        enableAnimation: false,
        isEditMode,
    });
    const layouts = useMemo(
        () => getDashboardLayouts(filteredTiles, isEditMode),
        [filteredTiles, isEditMode],
    );

    // With the controls, the stores know an editor is editing, as in the app:
    // a viewer's parameter picks and zoom pick are dropped, never saved
    const isControlsEditor = isControlsEnabled && isEditorInEditMode;
    // The provider's date zoom sync follows the store's mode: no saved
    // default while editing, and it applies again on the way out
    useEffect(() => {
        dashboardDispatch(
            dashboardParametersActions.setIsEditMode(isControlsEditor),
        );
        if (!isControlsEditor) return;
        setDateZoomGranularity(undefined);
        // A viewer's named zoom picks go for good, as the app's Edit drops them
        dashboardDispatch(dashboardDateZoomActions.clearControlGranularities());
    }, [dashboardDispatch, isControlsEditor, setDateZoomGranularity]);
    // "Hide date zoom for viewers" starts from the saved value, only while an
    // editor edits where the token allows date zoom: an embed viewer's date
    // zoom follows the token
    const savedIsDateZoomDisabled =
        dashboard?.config?.isDateZoomDisabled ?? false;
    const ownsDateZoomVisibility =
        isControlsEditor && dashboard?.canDateZoom === true;
    useEffect(() => {
        if (!ownsDateZoomVisibility) return undefined;
        setIsDateZoomDisabled(savedIsDateZoomDisabled);
        return () => setIsDateZoomDisabled(false);
    }, [
        ownsDateZoomVisibility,
        savedIsDateZoomDisabled,
        setIsDateZoomDisabled,
    ]);
    const hasDateZoomVisibilityChanged =
        ownsDateZoomVisibility &&
        isDateZoomDisabled !== savedIsDateZoomDisabled;
    // As the bar decides which kinds it shows
    const canDateZoom = dashboard?.canDateZoom === true;
    const areParametersAllowed = isParameterInteractivityVisible(
        dashboard?.parameterInteractivity,
    );
    const filtersInteractivity = dashboard?.dashboardFiltersInteractivity;
    const areFiltersShown = Boolean(
        filtersInteractivity &&
        isFilterInteractivityEnabled(filtersInteractivity) &&
        !filtersInteractivity.hidden,
    );
    const tokenAllows = useMemo(
        () => ({
            dateZoom: canDateZoom,
            parameters: areParametersAllowed,
            filters: areFiltersShown,
        }),
        [canDateZoom, areParametersAllowed, areFiltersShown],
    );
    const haveControlsChanged = useDashboardSelector(
        (state) =>
            isControlsEnabled &&
            !!dashboard &&
            haveEmbedControlsChanged(
                dashboard,
                getEmbedControlDrafts(state, dashboard.config, tokenAllows),
            ),
    );
    const canUseChartBuilder = canUseEmbeddedChartBuilder({
        canWriteDashboard,
        canCreateSavedChart: embedWriteContext?.canCreateSavedChart === true,
        canExplore: dashboard?.canExplore === true,
    });
    const chartSpaceUuids = useMemo(
        () =>
            writeActions
                ? [
                      ...new Set([
                          ...writeSpaceUuids,
                          ...(writeActions.sourceSpaceUuids ?? []),
                      ]),
                  ]
                : undefined,
        [writeActions, writeSpaceUuids],
    );
    // Charts referenced from source spaces are read-only here.
    const canEditChart = useCallback(
        (chart: SavedChart) => writeSpaceUuids.includes(chart.spaceUuid),
        [writeSpaceUuids],
    );
    const dashboardUuid = dashboard?.uuid;
    const dashboardName = dashboard?.name;
    // Hosts usually pass an inline array, so memoize on its contents
    const offersSpaceDestination =
        chartSaveDestinations?.includes('space') ?? false;
    const offersDashboardDestination =
        !chartSaveDestinations?.length ||
        chartSaveDestinations.includes('dashboard');
    const chartSaveDashboard = useMemo<
        EmbedChartSaveDashboard | undefined
    >(() => {
        if (dashboardUuid === undefined || dashboardName === undefined) {
            return undefined;
        }
        const destinations: ChartSaveDestination[] = [];
        if (offersDashboardDestination) destinations.push('dashboard');
        if (offersSpaceDestination) destinations.push('space');
        return { uuid: dashboardUuid, name: dashboardName, destinations };
    }, [
        dashboardUuid,
        dashboardName,
        offersDashboardDestination,
        offersSpaceDestination,
    ]);
    const [isNewChartOpen, setIsNewChartOpen] = useState(false);
    const [chartToEdit, setChartToEdit] = useState<SavedChart>();
    const hasDashboardNameChanged =
        !!dashboard && draftDashboardName.trim() !== dashboard.name;
    const hasAddFilterDisabledChanged =
        !!dashboard &&
        (dashboard.config?.isAddFilterDisabled ?? false) !==
            isAddFilterDisabled;
    const hasDashboardChanged =
        hasDashboardNameChanged ||
        haveTilesChanged ||
        haveFiltersChanged ||
        haveTabsChanged ||
        hasAddFilterDisabledChanged ||
        hasDateZoomVisibilityChanged ||
        haveControlsChanged;

    const handleLayoutChange = useCallback(
        (layout: Layout[]) => {
            const unscaledLayout = convertLayoutToBaseCoordinates(layout);

            const nextTiles = currentDashboardTiles.map((tile) => {
                const layoutTile = unscaledLayout.find(
                    ({ i }) => i === tile.uuid,
                );
                if (!layoutTile) {
                    return tile;
                }
                return {
                    ...tile,
                    x: layoutTile.x,
                    y: layoutTile.y,
                    h: layoutTile.h,
                    w: layoutTile.w,
                };
            });
            setDashboardTiles(nextTiles);
            setHaveTilesChanged(true);
        },
        [currentDashboardTiles, setDashboardTiles, setHaveTilesChanged],
    );

    const handleAddTiles = useCallback(
        (tiles: DashboardTile[]) => {
            const tilesToAdd =
                tabsEnabled && activeTab
                    ? tiles.map((tile) => ({
                          ...tile,
                          tabUuid: activeTab.uuid,
                      }))
                    : tiles;
            const nextTiles = appendNewTilesToBottom(
                currentDashboardTiles,
                tilesToAdd,
            );
            setDashboardTiles(nextTiles);
            setHaveTilesChanged(true);
        },
        [
            activeTab,
            currentDashboardTiles,
            tabsEnabled,
            setDashboardTiles,
            setHaveTilesChanged,
        ],
    );

    const handleChartEditorSaved = useCallback(
        (chart: SavedChart) => {
            // "Save changes" on an existing tile's chart: the tile already
            // references it and its query cache is reset by the update
            // mutation, so it refreshes on its own. A different uuid means a
            // brand-new chart ("New chart" or "Save as new chart") that still
            // needs a tile.
            const isNewChart = chart.uuid !== chartToEdit?.uuid;
            if (isNewChart) {
                handleAddTiles([
                    {
                        uuid: uuid4(),
                        type: DashboardTileTypes.SAVED_CHART,
                        properties: {
                            belongsToDashboard: chart.dashboardUuid !== null,
                            savedChartUuid: chart.uuid,
                            chartName: chart.name,
                            // BigNumber charts default to hidden title for cleaner appearance
                            hideTitle:
                                chart.chartConfig.type === ChartType.BIG_NUMBER
                                    ? true
                                    : undefined,
                        },
                        tabUuid: undefined,
                        ...getDefaultChartTileSize(chart.chartConfig.type),
                    },
                ]);
            }
            setChartToEdit(undefined);
            setIsNewChartOpen(false);
        },
        [chartToEdit, handleAddTiles],
    );

    const handleDeleteTile = useCallback(
        (tile: DashboardTile) => {
            const nextTiles = currentDashboardTiles.filter(
                (dashboardTile) => dashboardTile.uuid !== tile.uuid,
            );
            setDashboardTiles(nextTiles);
            setHaveTilesChanged(true);
        },
        [currentDashboardTiles, setDashboardTiles, setHaveTilesChanged],
    );

    const handleEditTile = useCallback(
        (updatedTile: DashboardTile) => {
            const nextTiles = currentDashboardTiles.map((tile) =>
                tile.uuid === updatedTile.uuid ? updatedTile : tile,
            );
            setDashboardTiles(nextTiles);
            setHaveTilesChanged(true);
        },
        [currentDashboardTiles, setDashboardTiles, setHaveTilesChanged],
    );

    const resetDashboardDraft = useCallback(() => {
        if (!dashboard) return;
        setDashboardTiles(dashboard.tiles);
        setDashboardTabs(dashboard.tabs);
        setDraftDashboardName(dashboard.name);
        setHaveTilesChanged(false);
        setHaveTabsChanged(false);
    }, [
        dashboard,
        setDashboardTabs,
        setDashboardTiles,
        setHaveTabsChanged,
        setHaveTilesChanged,
    ]);

    useEffect(() => {
        if (!isEditMode) {
            resetDashboardDraft();
        }
    }, [isEditMode, resetDashboardDraft]);

    // Leaving edit mode drops the control drafts too, a host's switch without
    // Cancel and what an open editor applied on the way out included. After a
    // save `dashboard` is the saved one, so its state is kept
    const wasEditModeRef = useRef(isEditMode);
    useEffect(() => {
        const wasEditMode = wasEditModeRef.current;
        wasEditModeRef.current = isEditMode;
        // The config as the store is seeded on the way out: translated
        if (isControlsEnabled && wasEditMode && !isEditMode) {
            resetControlDrafts(translatedConfig);
        }
    }, [translatedConfig, isControlsEnabled, isEditMode, resetControlDrafts]);

    // Filters are not part of resetDashboardDraft: it also runs on mount, where
    // it would clobber the SDK/URL filter overrides the provider applies.
    const handleCancel = useCallback(() => {
        resetDashboardDraft();
        resetDashboardFilters();
        setHaveFiltersChanged(false);
        if (isControlsEnabled) resetControlDrafts(dashboard?.config);
        if (ownsDateZoomVisibility) {
            setIsDateZoomDisabled(savedIsDateZoomDisabled);
        }
        setIsEditMode(false);
    }, [
        dashboard,
        isControlsEnabled,
        ownsDateZoomVisibility,
        savedIsDateZoomDisabled,
        setIsDateZoomDisabled,
        resetControlDrafts,
        resetDashboardDraft,
        resetDashboardFilters,
        setHaveFiltersChanged,
        setIsEditMode,
    ]);

    const controlDrafts = useDashboardSelector(
        (state) =>
            isControlsEnabled && dashboard
                ? getEmbedControlDrafts(state, dashboard.config, tokenAllows)
                : null,
        isEqual,
    );

    // What Save writes
    const dashboardUpdate = useMemo(
        () =>
            dashboard
                ? buildEmbedDashboardUpdate({
                      dashboard,
                      name: draftDashboardName.trim() || dashboard.name,
                      tiles: currentDashboardTiles,
                      tabs: dashboardTabs,
                      filters: combineDashboardFilters(
                          dashboardFilters,
                          dashboardTemporaryFilters,
                      ),
                      filterLabelOverrides,
                      filtersInteractivity:
                          dashboard.dashboardFiltersInteractivity ?? null,
                      isAddFilterDisabled,
                      isDateZoomDisabled: ownsDateZoomVisibility
                          ? isDateZoomDisabled
                          : null,
                      controlDrafts,
                  })
                : undefined,
        [
            controlDrafts,
            currentDashboardTiles,
            dashboard,
            dashboardFilters,
            dashboardTabs,
            dashboardTemporaryFilters,
            draftDashboardName,
            filterLabelOverrides,
            isAddFilterDisabled,
            isDateZoomDisabled,
            ownsDateZoomVisibility,
        ],
    );

    // The dashboard as it is now, for the content state event: Save's
    // version with the parameters the viewer applied
    const dashboardVersion = useMemo<DashboardVersionedFields | undefined>(
        () =>
            dashboardUpdate && {
                tiles: dashboardUpdate.tiles,
                tabs: dashboardUpdate.tabs,
                filters: dashboardUpdate.filters,
                config: dashboardUpdate.config,
                parameters: dashboardParameters,
            },
        [dashboardParameters, dashboardUpdate],
    );

    const handleSaveDashboard = useCallback(() => {
        if (!dashboardUpdate) return;
        updateDashboard(dashboardUpdate);
    }, [dashboardUpdate, updateDashboard]);

    // Readiness resets when tiles or the active tab change, so render after both settle.
    // Also waits for the tile fields that scope requirements to tabs, so a tab
    // is never captured while it is still locked by another tab's filter.
    const isMinimalLayoutSettled =
        !!dashboardTiles &&
        (dashboardTabs.length > 0
            ? !!activeTab || visibleTabs.length === 0
            : !dashboard?.tabs.length) &&
        (isRequirementScopeKnown ||
            !tabsEnabled ||
            unmetFilterRequirements.length === 0);
    // Like scheduled deliveries: every exported tab stacked, one grid per tab
    // so tiles from different tabs never compact into each other.
    const exportTabGroups = useMemo(() => {
        if (!isMinimal) return [];
        const exportTabs = exportSelectedTabs
            ? visibleTabs.filter((tab) => exportSelectedTabs.includes(tab.uuid))
            : visibleTabs;
        const exportTiles = currentDashboardTiles.filter((tile) =>
            isTileInEmbedExport(
                tile,
                exportTabs.map((tab) => tab.uuid),
            ),
        );
        const orphanTiles = exportTiles.filter((tile) => !tile.tabUuid);
        const groups =
            exportTabs.length === 0
                ? [{ key: 'untabbed', tiles: orphanTiles }]
                : exportTabs.map((tab, index) => ({
                      key: tab.uuid,
                      tiles: [
                          ...(index === 0 ? orphanTiles : []),
                          ...exportTiles.filter(
                              (tile) => tile.tabUuid === tab.uuid,
                          ),
                      ],
                  }));
        return groups
            .filter((group) => group.tiles.length > 0)
            .map((group) => ({
                ...group,
                layouts: getDashboardLayouts(group.tiles, false),
                hasUnmetFilterRequirements: hasUnmetFilterRequirementsForTiles(
                    group.tiles,
                ),
            }));
    }, [
        currentDashboardTiles,
        exportSelectedTabs,
        isMinimal,
        visibleTabs,
        hasUnmetFilterRequirementsForTiles,
    ]);
    // Locked chart tiles render a placeholder and never report readiness.
    const exportAwaitedTileUuids = useMemo(
        () =>
            exportTabGroups
                .flatMap((group) =>
                    group.tiles.filter(
                        (tile) =>
                            tile.type === DashboardTileTypes.DATA_APP ||
                            tile.type === DashboardTileTypes.COMPOSER_CHART ||
                            (!group.hasUnmetFilterRequirements &&
                                (tile.type === DashboardTileTypes.SAVED_CHART ||
                                    tile.type ===
                                        DashboardTileTypes.SQL_CHART)),
                    ),
                )
                .map((tile) => tile.uuid),
        [exportTabGroups],
    );

    if (!projectUuid) {
        return (
            <Box mt="lg">
                <SuboptimalState title="Missing project UUID" />
            </Box>
        );
    }
    if (dashboardError) {
        return (
            <Box mt="lg">
                <SuboptimalState
                    title="Error loading dashboard"
                    icon={IconUnlink}
                    description={
                        dashboardError.error.message.includes('jwt expired')
                            ? 'This embed link has expired'
                            : dashboardError.error.message
                    }
                />
            </Box>
        );
    }

    if (!dashboard) {
        return (
            <Box mt="lg">
                <SuboptimalState title="Loading..." loading />
            </Box>
        );
    }

    // Check if current tab is empty
    const isTabEmpty = tabsEnabled && filteredTiles.length === 0;

    const renderEditControls = () => {
        if (!canWriteDashboard) return null;

        if (!isEditMode) {
            if (isEditModeControlled) return null;

            return (
                <Button
                    size="xs"
                    variant="default"
                    leftSection={<MantineIcon icon={IconPencil} />}
                    onClick={() => setIsEditMode(true)}
                >
                    Edit
                </Button>
            );
        }

        return (
            <Group gap="xs">
                <AddTileButton
                    onAddTiles={handleAddTiles}
                    setAddingTab={() => undefined}
                    activeTabUuid={activeTab?.uuid}
                    dashboardTabs={dashboardTabs}
                    allowedTileTypes={EMBED_EDIT_TILE_TYPES}
                    chartSpaceUuids={chartSpaceUuids}
                    disabled={isSaving}
                    onNewChart={
                        canUseChartBuilder
                            ? () => setIsNewChartOpen(true)
                            : undefined
                    }
                />
                <Button
                    size="xs"
                    variant="default"
                    leftSection={<MantineIcon icon={IconX} />}
                    onClick={handleCancel}
                    disabled={isSaving}
                >
                    Cancel
                </Button>
                <Button
                    size="xs"
                    leftSection={<MantineIcon icon={IconCheck} />}
                    onClick={handleSaveDashboard}
                    loading={isSaving}
                    disabled={!hasDashboardChanged}
                    className={
                        isControlsEnabled ? headerClasses.save : undefined
                    }
                >
                    Save
                </Button>
            </Group>
        );
    };

    const renderDashboardEditToolbar = () => {
        const editControls = renderEditControls();

        if (!editControls && !(canWriteDashboard && isEditMode)) return null;

        const toolbar = (
            <Group
                justify={
                    canWriteDashboard && isEditMode
                        ? 'space-between'
                        : 'flex-end'
                }
                px="lg"
                pt="sm"
            >
                {canWriteDashboard && isEditMode ? (
                    <TextInput
                        aria-label="Dashboard title"
                        value={draftDashboardName}
                        onChange={(event) =>
                            setDraftDashboardName(event.currentTarget.value)
                        }
                        size="xs"
                        w={320}
                    />
                ) : null}
                {editControls}
            </Group>
        );
        return isControlsEnabled ? (
            <EmbedToolbarGuard>{toolbar}</EmbedToolbarGuard>
        ) : (
            toolbar
        );
    };

    const renderGridWithGuidedSetup = (options?: { isTabEmpty?: boolean }) => (
        <>
            {showGuidedSetup && (
                <GuidedFilterSetupOverlay
                    className={embedContractClass('ld-dashboard-guided-setup')}
                    doesRuleApply={doesRequirementApplyToActiveTab}
                    onDismiss={() => setIsGuidedSetupDismissed(true)}
                />
            )}
            <EmbedDashboardGrid
                filteredTiles={filteredTiles}
                layouts={layouts}
                dashboard={dashboard}
                projectUuid={projectUuid}
                paletteColors={dashboard.selectedPalette?.colors}
                paletteDarkColors={dashboard.selectedPalette?.darkColors}
                hasUnmetFilterRequirements={hasUnmetFilterRequirements}
                isTabEmpty={options?.isTabEmpty}
                gridProps={gridProps}
                isEditMode={isEditMode}
                onLayoutChange={handleLayoutChange}
                onDeleteTile={handleDeleteTile}
                onEditTile={handleEditTile}
                onEditChart={canUseChartBuilder ? setChartToEdit : undefined}
                canEditChart={canEditChart}
                onExplore={onExplore}
                useDashboardEditorTileQueries={canWriteDashboard}
            />
        </>
    );

    if (isMinimal) {
        if (!isMinimalLayoutSettled) return null;
        return (
            <Box className={DASHBOARD_GRID_CLASS}>
                <DocumentTitle title={dashboard.name} />
                {exportTabGroups.length === 0 ? (
                    <SuboptimalState
                        title="Empty dashboard"
                        description="This dashboard has no tiles"
                        mt="lg"
                    />
                ) : (
                    exportTabGroups.map((group) => (
                        <EmbedDashboardGrid
                            key={group.key}
                            filteredTiles={group.tiles}
                            layouts={group.layouts}
                            dashboard={dashboard}
                            projectUuid={projectUuid}
                            paletteColors={dashboard.selectedPalette?.colors}
                            paletteDarkColors={
                                dashboard.selectedPalette?.darkColors
                            }
                            hasUnmetFilterRequirements={
                                group.hasUnmetFilterRequirements
                            }
                            gridProps={gridProps}
                            isEditMode={false}
                            onLayoutChange={handleLayoutChange}
                            onDeleteTile={handleDeleteTile}
                            onEditTile={handleEditTile}
                            useDashboardEditorTileQueries={false}
                        />
                    ))
                )}
                <EmbedExportReadyIndicator
                    awaitedTileUuids={exportAwaitedTileUuids}
                />
            </Box>
        );
    }

    return (
        <div
            // Used by EmbedDashboardExportPdf to temporarily set height:auto for multipage PDF printing
            id="embed-scroll-container"
            className={containerStyles ? undefined : classes.scrollContainer}
            // oxlint-disable-next-line lightdash-ui/no-inline-style-prop
            style={containerStyles}
        >
            <div ref={setContentElement} className={classes.content}>
                <DocumentTitle title={dashboard.name} />
                {dashboardVersion && (
                    <EmbedDashboardContentStateEvent
                        dashboardUuid={dashboard.uuid}
                        dashboardVersion={dashboardVersion}
                    />
                )}
                {sharesViewWithAiAgent && (
                    <EmbedDashboardAiAgentContextPublisher />
                )}
                <ControlsEditorProvider
                    // No route says the mode in an embed
                    isEditMode={canWriteDashboard && isEditMode}
                    // An editor always authors saved filters
                    canAddFilters={
                        isEditorInEditMode ||
                        canAddDashboardFiltersInEmbed(
                            dashboard.dashboardFiltersInteractivity,
                        )
                    }
                    contractClasses={CONTROL_CONTRACT_CLASSES}
                >
                    {currentDashboardTiles.length === 0 ? (
                        <>
                            <EmbedDashboardHeader
                                dashboard={dashboard}
                                projectUuid={projectUuid}
                                activeTiles={filteredTiles}
                                isEditMode={canWriteDashboard && isEditMode}
                                // No grid, so no controls bar for viewers: the
                                // shipped filters. An editor keeps the bar, as
                                // in the app, so an open edit outlives the last tile
                                isControlsEnabled={isControlsEditor}
                            />
                            {renderDashboardEditToolbar()}
                            <Box mt="lg">
                                <SuboptimalState
                                    title="Empty dashboard"
                                    description="This dashboard has no tiles"
                                />
                            </Box>
                        </>
                    ) : tabsEnabled ? (
                        <Tabs
                            value={activeTab?.uuid}
                            onChange={handleTabChange}
                            classNames={{
                                list: tabStyles.list,
                                tab: tabStyles.tab,
                            }}
                        >
                            <EmbedDashboardHeader
                                dashboard={dashboard}
                                projectUuid={projectUuid}
                                activeTiles={filteredTiles}
                                isEditMode={canWriteDashboard && isEditMode}
                                isControlsEnabled={isControlsEnabled}
                                tabs={
                                    <Tabs.List px="lg">
                                        {visibleTabs.map((tab) => (
                                            <Tabs.Tab
                                                key={tab.uuid}
                                                value={tab.uuid}
                                                // A stylesheet may lift the cap; unset, it is a share of the viewport
                                                maw={`var(--dashboard-tab-max-width, ${
                                                    100 /
                                                    (visibleTabs.length || 1)
                                                }vw)`}
                                            >
                                                {translatedTabNames.get(
                                                    tab.uuid,
                                                )}
                                            </Tabs.Tab>
                                        ))}
                                    </Tabs.List>
                                }
                            />
                            {renderDashboardEditToolbar()}
                            {renderGridWithGuidedSetup({ isTabEmpty })}
                        </Tabs>
                    ) : (
                        <>
                            <EmbedDashboardHeader
                                dashboard={dashboard}
                                projectUuid={projectUuid}
                                activeTiles={filteredTiles}
                                isEditMode={canWriteDashboard && isEditMode}
                                isControlsEnabled={isControlsEnabled}
                            />
                            {renderDashboardEditToolbar()}
                            {renderGridWithGuidedSetup()}
                        </>
                    )}
                    {canUseChartBuilder && chartSaveDashboard && (
                        <EmbedDashboardChartEditorModal
                            opened={isNewChartOpen || chartToEdit !== undefined}
                            onClose={() => {
                                setIsNewChartOpen(false);
                                setChartToEdit(undefined);
                            }}
                            onChartSaved={handleChartEditorSaved}
                            chartSaveDashboard={chartSaveDashboard}
                            editChart={chartToEdit}
                        />
                    )}
                    {isControlsEnabled && (
                        <>
                            <TileOverlays />
                            <TabCounts />
                            <FieldTilesBar />
                            <ParameterTileOverlays />
                            <ParameterTilesBar />
                            <DateZoomTileOverlays />
                            <DateZoomTilesBar />
                        </>
                    )}
                </ControlsEditorProvider>
            </div>
        </div>
    );
};

export default EmbedDashboard;
