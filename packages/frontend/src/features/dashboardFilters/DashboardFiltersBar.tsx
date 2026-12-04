import { Box, Button, Divider, Drawer, Group, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronUp, IconFilter } from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { useCompactContentHeader } from '../../components/common/Page/useCompactContentHeader';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import {
    selectIsDateZoomRefusedOnAllChartTiles,
    useDashboardSelector,
} from '../dashboard/store';
import classes from './DashboardFiltersBar.module.css';

type Props = {
    isEditMode: boolean;
    hasTilesThatSupportFilters: boolean;
    hasDashboardTiles: boolean;
    isDateZoomDisabled: boolean;
    onCollapse: () => void;
    filterArea: ReactNode;
    /**
     * Shows the bar in place on a narrow screen, as edit mode does, instead
     * of behind its drawer button, and closes the drawer.
     */
    isCompactDrawerSuppressed: boolean;
    filtersAlign: 'flex-start' | 'center';
    /** Default zoom on the right. */
    defaultZoom: ReactNode;
};

export const DashboardFiltersBar: FC<Props> = ({
    isEditMode,
    hasTilesThatSupportFilters,
    hasDashboardTiles,
    isDateZoomDisabled,
    onCollapse,
    filterArea,
    isCompactDrawerSuppressed,
    filtersAlign,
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
    // Only live source tiles, which keep their saved grain: no zoom to offer
    const isDateZoomRefusedOnAllChartTiles = useDashboardSelector(
        selectIsDateZoomRefusedOnAllChartTiles,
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
                            {filterArea}
                        </Group>
                    )}
                </Group>

                {/* Right section - date zoom and hide button */}
                <Group gap="xs" ml="auto" wrap={compact ? 'wrap' : 'nowrap'}>
                    {hasDashboardTiles &&
                        !isDateZoomRefusedOnAllChartTiles &&
                        (!isDateZoomDisabled || isEditMode) &&
                        defaultZoom}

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
