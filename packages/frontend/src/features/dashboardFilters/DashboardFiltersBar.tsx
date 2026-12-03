import {
    type LightdashProjectParameter,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Divider,
    Drawer,
    Group,
    Text,
    Tooltip,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
    IconAdjustmentsHorizontal,
    IconCalendar,
    IconChevronUp,
    IconEye,
    IconEyeOff,
    IconFilter,
} from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { useCompactContentHeader } from '../../components/common/Page/useCompactContentHeader';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import {
    selectIsAddFilterDisabled,
    selectIsDateZoomRefusedOnAllChartTiles,
    selectParameterDataDefaults,
    useDashboardAllFilters,
    useDashboardSelector,
} from '../dashboard/store';
import { DateZoom } from '../dateZoom';
import { Parameters } from '../parameters';
import classes from './DashboardFiltersBar.module.css';
import FilterGroupSeparator from './FilterGroupSeparator';
import FilterRequirementsButton from './FilterRequirements/FilterRequirementsButton';
import DashboardFilters from './index';

type Props = {
    isEditMode: boolean;
    activeTabUuid: string | undefined;
    hasTilesThatSupportFilters: boolean;
    hasDashboardTiles: boolean;
    parameters: Record<string, LightdashProjectParameter>;
    shadowedReservedNames: string[];
    parameterValues: ParametersValuesMap;
    onParameterChange: (key: string, value: ParameterValue | null) => void;
    onParameterClearAll: () => void;
    isParameterLoading: boolean;
    missingRequiredParameters: string[];
    pinnedParameters: string[];
    onParameterPin: (parameterKey: string) => void;
    parameterOrder: string[];
    onParameterReorder: (order: string[]) => void;
    isDateZoomDisabled: boolean;
    onCollapse: () => void;
    /** Replaces the filters and the requirements button. Defaults to both. */
    filterArea?: ReactNode;
    /**
     * Shows the bar in place on a narrow screen, as edit mode does, instead
     * of behind its drawer button, and closes the drawer (default false).
     */
    isCompactDrawerSuppressed?: boolean;
    /** How the filter row aligns its items (default `flex-start`). */
    filtersAlign?: 'flex-start' | 'center';
    /**
     * Wraps the parameters in their own column beside a filter area that
     * spans several lines (default false: inline with the filters).
     */
    isParametersColumn?: boolean;
    /** The funnel, sliders and calendar circles before each group (default true). */
    withGroupMarkers?: boolean;
    /** The named zooms' pills, "Add date zoom" and the editor's eye beside Default zoom (default true). */
    withDateZoomControls?: boolean;
    /** Replaces the shipped Default zoom on the right. Defaults to `DateZoom`. */
    defaultZoom?: ReactNode;
};

export const DashboardFiltersBar: FC<Props> = ({
    isEditMode,
    activeTabUuid,
    hasTilesThatSupportFilters,
    hasDashboardTiles,
    parameters,
    shadowedReservedNames,
    parameterValues,
    onParameterChange,
    onParameterClearAll,
    isParameterLoading,
    missingRequiredParameters,
    pinnedParameters,
    onParameterPin,
    parameterOrder,
    onParameterReorder,
    isDateZoomDisabled,
    onCollapse,
    filterArea,
    isCompactDrawerSuppressed = false,
    filtersAlign = 'flex-start',
    isParametersColumn = false,
    withGroupMarkers = true,
    withDateZoomControls = true,
    defaultZoom,
}) => {
    const compact = useCompactContentHeader();
    const [opened, { open, close }] = useDisclosure(false);
    // The drawer is closed once the bar is shown in place, so it never comes
    // back open on its own
    const [wasDrawerSuppressed, setWasDrawerSuppressed] = useState(
        isCompactDrawerSuppressed,
    );
    if (wasDrawerSuppressed !== isCompactDrawerSuppressed) {
        setWasDrawerSuppressed(isCompactDrawerSuppressed);
        if (isCompactDrawerSuppressed) close();
    }
    const getUiString = useUiStrings();
    const isAddFilterDisabled = useDashboardSelector(selectIsAddFilterDisabled);
    const dataDefaults = useDashboardSelector(selectParameterDataDefaults);
    // Only live source tiles, which keep their saved grain: no zoom to offer
    const isDateZoomRefusedOnAllChartTiles = useDashboardSelector(
        selectIsDateZoomRefusedOnAllChartTiles,
    );
    const allFilters = useDashboardAllFilters();
    const setIsDateZoomDisabled = useDashboardContext(
        (c) => c.setIsDateZoomDisabled,
    );
    const hasFilters =
        allFilters.dimensions.length > 0 ||
        allFilters.metrics.length > 0 ||
        allFilters.tableCalculations.length > 0;
    const hasParameters = Object.keys(parameters).length > 0;

    const parametersSeparator: ReactNode = (
        <FilterGroupSeparator
            icon={IconAdjustmentsHorizontal}
            tooltipLabel={
                <Box>
                    <Text fw={500} fz="xs">
                        Parameters
                    </Text>
                    <Text fz="xs">
                        Adjust preset inputs that change how the dashboard's
                        numbers are calculated.
                    </Text>
                </Box>
            }
        />
    );

    const renderFilters = !isAddFilterDisabled || isEditMode || hasFilters;

    const wrapParameters = (node: ReactNode) =>
        isParametersColumn ? (
            <Group className={classes.parameters} gap="xs">
                {node}
            </Group>
        ) : (
            node
        );

    const content = (
        <div className={classes.content}>
            <Group
                className={classes.bar}
                justify="space-between"
                align="flex-start"
                wrap={compact ? 'wrap' : 'nowrap'}
                px="lg"
                py="xxs"
                // Walkthrough: a look at the filter bar on the way to the
                // date zoom (view:Dashboard). See scripts/scope-tours.
                data-tour-scope="view:Dashboard"
                data-tour-look="1"
                data-tour-after='[data-tour-anchor="dashboard-row"][data-tour-value="Jaffle Shop overview"]'
                data-tour-label="Filters sit at the top"
                data-tour-docs="explore/dashboards/interact.mdx#filter-the-dashboard:1-2"
            >
                {/* Left section - filters and parameters */}
                <Group
                    justify="space-between"
                    align="flex-start"
                    wrap={compact ? 'wrap' : 'nowrap'}
                    grow
                >
                    {hasTilesThatSupportFilters && (
                        <Group
                            className={classes.filters}
                            align={filtersAlign}
                            gap="xs"
                            wrap="wrap"
                        >
                            {renderFilters && withGroupMarkers && (
                                <FilterGroupSeparator
                                    icon={IconFilter}
                                    tooltipLabel={
                                        <Box>
                                            <Text fw={500} fz="xs">
                                                Filters
                                            </Text>
                                            <Text fz="xs">
                                                Refine your dashboard by
                                                choosing which data to see.
                                            </Text>
                                        </Box>
                                    }
                                />
                            )}
                            {filterArea ?? (
                                <>
                                    <DashboardFilters
                                        isEditMode={isEditMode}
                                        activeTabUuid={activeTabUuid}
                                    />

                                    {isEditMode && <FilterRequirementsButton />}
                                </>
                            )}

                            {hasDashboardTiles && hasParameters && (
                                <>
                                    {renderFilters && (
                                        <Divider orientation="vertical" />
                                    )}

                                    {wrapParameters(
                                        <Parameters
                                            isEditMode={isEditMode}
                                            parameterValues={parameterValues}
                                            dataDefaults={dataDefaults}
                                            onParameterChange={
                                                onParameterChange
                                            }
                                            onClearAll={onParameterClearAll}
                                            parameters={parameters}
                                            shadowedReservedNames={
                                                shadowedReservedNames
                                            }
                                            isLoading={isParameterLoading}
                                            missingRequiredParameters={
                                                missingRequiredParameters
                                            }
                                            pinnedParameters={pinnedParameters}
                                            onParameterPin={onParameterPin}
                                            parameterOrder={parameterOrder}
                                            onParameterReorder={
                                                onParameterReorder
                                            }
                                            separator={
                                                compact || !withGroupMarkers
                                                    ? undefined
                                                    : parametersSeparator
                                            }
                                        />,
                                    )}
                                </>
                            )}
                        </Group>
                    )}
                </Group>

                {/* Right section - date zoom and hide button */}
                <Group gap="xs" ml="auto" wrap={compact ? 'wrap' : 'nowrap'}>
                    {hasDashboardTiles &&
                        !isDateZoomRefusedOnAllChartTiles &&
                        (!isDateZoomDisabled || isEditMode) && (
                            <>
                                {/* A replaced Default zoom is one of the bar's controls: no rule before it */}
                                {defaultZoom === undefined && (
                                    <Divider orientation="vertical" />
                                )}

                                {withGroupMarkers && (
                                    <FilterGroupSeparator
                                        icon={IconCalendar}
                                        tooltipLabel={
                                            <Box>
                                                <Text fw={500} fz="xs">
                                                    Date Zoom
                                                </Text>
                                                <Text fz="xs">
                                                    Quickly change the date
                                                    granularity of charts.
                                                </Text>
                                            </Box>
                                        }
                                    />
                                )}
                                {isEditMode && withDateZoomControls && (
                                    <Tooltip
                                        label={
                                            isDateZoomDisabled
                                                ? 'Date zoom is hidden from viewers. Click to show.'
                                                : 'Hide date zoom from viewers'
                                        }
                                    >
                                        <ActionIcon
                                            aria-label="Toggle date zoom visibility for viewers"
                                            onClick={() =>
                                                setIsDateZoomDisabled(
                                                    !isDateZoomDisabled,
                                                )
                                            }
                                        >
                                            <MantineIcon
                                                color="dimmed"
                                                icon={
                                                    isDateZoomDisabled
                                                        ? IconEyeOff
                                                        : IconEye
                                                }
                                            />
                                        </ActionIcon>
                                    </Tooltip>
                                )}
                                {defaultZoom ?? (
                                    <DateZoom
                                        isEditMode={isEditMode}
                                        withControls={withDateZoomControls}
                                    />
                                )}
                            </>
                        )}

                    {/* A compact viewer's bar is a drawer with its own close */}
                    {(isEditMode || !compact) && (
                        <>
                            <Divider orientation="vertical" />
                            <Tooltip label="Hide filters">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="gray"
                                    rightSection={
                                        <MantineIcon icon={IconChevronUp} />
                                    }
                                    onClick={onCollapse}
                                >
                                    Hide
                                </Button>
                            </Tooltip>
                        </>
                    )}
                </Group>
            </Group>
        </div>
    );

    if (!compact || isEditMode || isCompactDrawerSuppressed) return content;

    return (
        <Box px="sm" py="xs">
            <Button
                variant="default"
                onClick={open}
                leftSection={<MantineIcon icon={IconFilter} />}
                aria-expanded={opened}
            >
                {getUiString('filters.panel.title')}
            </Button>
            <Drawer
                opened={opened}
                onClose={close}
                title={getUiString('filters.panel.title')}
                closeButtonProps={{
                    'aria-label': getUiString('filters.panel.close'),
                    size: 44,
                }}
                position="bottom"
                size="85dvh"
                classNames={{
                    content: classes.drawerContent,
                    body: classes.drawerBody,
                }}
            >
                {content}
            </Drawer>
        </Box>
    );
};
