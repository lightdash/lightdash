import { type HomepageDashboardBlockHeight } from '@lightdash/common';
import {
    ActionIcon,
    Button,
    Group,
    Paper,
    SegmentedControl,
    Skeleton,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import { ErrorBoundary as SentryErrorBoundary } from '@sentry/react';
import { IconExternalLink, IconLayoutDashboard } from '@tabler/icons-react';
import { lazy, Suspense, useState, type FC, type ReactNode } from 'react';
import MantineIcon from '../../../../components/common/MantineIcon';
import { useDashboardQuery } from '../../../../hooks/dashboard/useDashboard';
import { useProjectUrlIdentifier } from '../../../../hooks/useProjectRoute';
import { useSpaceSummaries } from '../../../../hooks/useSpaces';
import { useReportRuntimeEmpty } from '../hooks/useRuntimeEmptyBlocks';
import { BlockHeader } from './BlockShell';
import classes from './blockStyles.module.css';
import {
    DashboardAccessNote,
    DashboardPickerModal,
} from './DashboardPickerModal';
import { type BlockComponentProps, type BuildComponentProps } from './types';

// The dashboard renderer is heavy: it loads only for homepages that use it
const DashboardBlockBody = lazy(() => import('./DashboardBlockBody'));

const HEIGHT_OPTIONS: { value: HomepageDashboardBlockHeight; label: string }[] =
    [
        { value: 'compact', label: 'Compact' },
        { value: 'regular', label: 'Regular' },
        { value: 'full', label: 'Full' },
    ];

type LiveDashboardProps = {
    blockId: string;
    projectUuid: string;
    dashboardUuid: string;
    title: string;
    height: HomepageDashboardBlockHeight;
    onTitleChange?: (title: string) => void;
    /** Editor only: controls next to the header's Open link. */
    buildActions?: ReactNode;
};

const LiveDashboard: FC<LiveDashboardProps> = ({
    blockId,
    projectUuid,
    dashboardUuid,
    title,
    height,
    onTitleChange,
    buildActions,
}) => {
    const projectUrlIdentifier = useProjectUrlIdentifier();
    const isBuild = buildActions !== undefined;
    const {
        data: dashboard,
        isInitialLoading,
        isError,
    } = useDashboardQuery({
        uuidOrSlug: dashboardUuid,
        projectUuid,
        // No access and deleted are expected here, not errors to toast
        useQueryOptions: { onError: () => {} },
    });
    // A viewer who cannot open the dashboard gets no block, not an error
    useReportRuntimeEmpty(blockId, isError && !isBuild, isInitialLoading);

    if (isError) {
        return isBuild ? (
            <Stack gap="xs">
                <Text className={classes.dashedEmpty}>
                    This dashboard is no longer available. Pick another
                    dashboard.
                </Text>
                {buildActions}
            </Stack>
        ) : null;
    }
    if (!dashboard) return null;

    return (
        <Paper
            p="sm"
            className={`${classes.hoverSection} ${classes.dashboardBlock}`}
        >
            <BlockHeader
                icon={IconLayoutDashboard}
                title={isBuild ? title : title || dashboard.name}
                titlePlaceholder={dashboard.name}
                onTitleChange={onTitleChange}
                actions={
                    <Group gap="xs">
                        {buildActions}
                        <Tooltip label="Open dashboard in a new tab">
                            <ActionIcon
                                component="a"
                                href={`/projects/${projectUrlIdentifier}/dashboards/${dashboard.uuid}/view`}
                                target="_blank"
                                size="sm"
                                color="gray"
                                className={classes.revealOnSectionHover}
                                aria-label="Open dashboard in a new tab"
                            >
                                <MantineIcon icon={IconExternalLink} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                }
            />
            {/* A dashboard that fails to render stays inside its block */}
            <SentryErrorBoundary
                // A swapped dashboard starts without the last one's error
                key={dashboard.uuid}
                fallback={
                    <Text className={classes.dashedEmpty}>
                        This dashboard could not be shown here.
                    </Text>
                }
            >
                <Suspense fallback={<Skeleton h={320} />}>
                    <DashboardBlockBody
                        projectUuid={projectUuid}
                        dashboardUuid={dashboard.uuid}
                        height={height}
                    />
                </Suspense>
            </SentryErrorBoundary>
        </Paper>
    );
};

export const DashboardBlockView: FC<BlockComponentProps> = ({
    block,
    projectUuid,
}) => {
    if (block.type !== 'dashboard' || block.config.dashboardUuid === null) {
        return null;
    }
    return (
        <LiveDashboard
            blockId={block.id}
            projectUuid={projectUuid}
            dashboardUuid={block.config.dashboardUuid}
            title={block.config.title}
            height={block.config.height}
        />
    );
};

export const DashboardBlockBuild: FC<BuildComponentProps> = ({
    block,
    projectUuid,
    onChange,
}) => {
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const pickedDashboardUuid =
        block.type === 'dashboard' ? block.config.dashboardUuid : null;
    const { data: pickedDashboard } = useDashboardQuery({
        uuidOrSlug: pickedDashboardUuid ?? undefined,
        projectUuid,
        useQueryOptions: { onError: () => {} },
    });
    const { data: spaces } = useSpaceSummaries(projectUuid, true);
    if (block.type !== 'dashboard') return null;
    const { dashboardUuid } = block.config;
    const pickedSpace = spaces?.find(
        (space) => space.uuid === pickedDashboard?.spaceUuid,
    );

    const pickButton = (
        <Button
            variant="default"
            size="compact-xs"
            onClick={() => setIsPickerOpen(true)}
        >
            {dashboardUuid === null ? 'Pick a dashboard' : 'Swap dashboard'}
        </Button>
    );

    return (
        <>
            {dashboardUuid === null ? (
                <Stack gap="xs" align="flex-start">
                    <BlockHeader icon={IconLayoutDashboard} title="Dashboard" />
                    <Text className={classes.dashedEmpty} w="100%">
                        Pick a dashboard to show it live on the homepage.
                    </Text>
                    {pickButton}
                </Stack>
            ) : (
                <Stack gap="xs">
                    <LiveDashboard
                        blockId={block.id}
                        projectUuid={projectUuid}
                        dashboardUuid={dashboardUuid}
                        title={block.config.title}
                        height={block.config.height}
                        onTitleChange={(title) =>
                            onChange({
                                ...block,
                                config: { ...block.config, title },
                            })
                        }
                        buildActions={
                            <>
                                <SegmentedControl
                                    size="xs"
                                    aria-label="Height"
                                    value={block.config.height}
                                    data={HEIGHT_OPTIONS}
                                    onChange={(value) => {
                                        const option = HEIGHT_OPTIONS.find(
                                            (o) => o.value === value,
                                        );
                                        if (!option) return;
                                        onChange({
                                            ...block,
                                            config: {
                                                ...block.config,
                                                height: option.value,
                                            },
                                        });
                                    }}
                                />
                                {pickButton}
                            </>
                        }
                    />
                    <DashboardAccessNote space={pickedSpace} />
                </Stack>
            )}
            <DashboardPickerModal
                opened={isPickerOpen}
                onClose={() => setIsPickerOpen(false)}
                projectUuid={projectUuid}
                currentDashboardUuid={dashboardUuid}
                initialSpaceUuid={pickedDashboard?.spaceUuid ?? null}
                onPick={(uuid) => {
                    onChange({
                        ...block,
                        config: { ...block.config, dashboardUuid: uuid },
                    });
                    setIsPickerOpen(false);
                }}
            />
        </>
    );
};
