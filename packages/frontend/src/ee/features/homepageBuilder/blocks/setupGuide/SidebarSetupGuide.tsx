import {
    ActionIcon,
    Box,
    Popover,
    Text,
    Tooltip,
    UnstyledButton,
} from '@mantine/core';
import { IconArrowRight, IconChevronRight, IconX } from '@tabler/icons-react';
import {
    useState,
    type FC,
    type MouseEvent,
    type ReactElement,
    type ReactNode,
} from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../../../../components/common/MantineIcon';
import useTracking from '../../../../../providers/Tracking/useTracking';
import { EventName } from '../../../../../types/Events';
import { useCanManageProject } from '../../hooks/useHomepageAbilities';
import { useIsNewOrg } from '../../hooks/useIsNewOrg';
import { useRecommendedActions } from '../useRecommendedActions';
import { SetupGuideChecklist } from './SetupGuide';
import {
    countProgress,
    isSkippableRow,
    type SetupGuideRow,
} from './setupGuideModel';
import { ROW_COPY } from './setupGuideRowCopy';
import classes from './SidebarSetupGuide.module.css';
import { useSetupGuide } from './useSetupGuide';
import {
    rowProperties,
    useSetupGuideRowActions,
    useTrackSetupGuideImpression,
} from './useSetupGuideRowActions';

type Props = {
    projectUuid: string;
    isSidebarCollapsed: boolean;
    /** What the slot holds whenever there is no setup left to show */
    fallback: ReactNode;
};

type Progress = { completed: number; total: number };

type RowActions = ReturnType<typeof useSetupGuideRowActions>;

const AllSteps: FC<
    {
        projectUuid: string;
        rows: SetupGuideRow[];
        progress: Progress;
        opened: boolean;
        onOpenedChange: (opened: boolean) => void;
        target: ReactElement;
    } & RowActions
> = ({
    projectUuid,
    rows,
    progress,
    opened,
    onOpenedChange,
    target,
    ...rowActions
}) => (
    <Popover
        opened={opened}
        onChange={onOpenedChange}
        position="right-end"
        offset={12}
        width={300}
        trapFocus
    >
        <Popover.Target>{target}</Popover.Target>
        <Popover.Dropdown
            className={classes.allSteps}
            aria-label="All getting started steps"
            // A step that navigates leaves the list behind
            onClick={(event: MouseEvent) => {
                if (
                    event.target instanceof Element &&
                    event.target.closest('a')
                ) {
                    onOpenedChange(false);
                }
            }}
        >
            <Box className={classes.allStepsHeader}>
                <Text fz="sm" fw={600}>
                    Getting started
                </Text>
                <Text fz="xs" c="dimmed">
                    {progress.completed} of {progress.total}
                </Text>
            </Box>
            <SetupGuideChecklist
                projectUuid={projectUuid}
                rows={rows}
                isPreviewWithinPortal={false}
                onAsk={null}
                {...rowActions}
            />
        </Popover.Dropdown>
    </Popover>
);

const NextStep: FC<{
    projectUuid: string;
    row: SetupGuideRow;
    onSkip: RowActions['onSkip'];
}> = ({ projectUuid, row, onSkip }) => {
    const { track } = useTracking();
    const isSkippable = isSkippableRow(row);
    const content = (
        <>
            <Box className={classes.nextIcon}>
                <MantineIcon icon={ROW_COPY[row.id].icon} size={12} />
            </Box>
            <Text fz="sm" truncate className={classes.nextTitle}>
                {row.title}
            </Text>
            <MantineIcon
                icon={IconArrowRight}
                size={14}
                className={classes.nextArrow}
            />
        </>
    );
    const { action } = row;
    return (
        <Box className={classes.next} data-skippable={isSkippable}>
            {action ? (
                <Link
                    to={action.to}
                    className={classes.nextLink}
                    onClick={() =>
                        track({
                            name: EventName.HOMEPAGE_RECOMMENDED_ACTION_CLICKED,
                            properties: {
                                ...rowProperties(row, projectUuid),
                                choice: null,
                                destination: action.to,
                            },
                        })
                    }
                >
                    {content}
                </Link>
            ) : (
                <Box className={classes.nextLink}>{content}</Box>
            )}
            {isSkippable && (
                <Tooltip label="Skip for now" position="right">
                    <ActionIcon
                        size="sm"
                        aria-label={`Skip ${row.title}`}
                        className={classes.nextSkip}
                        onClick={() => onSkip(row)}
                    >
                        <MantineIcon icon={IconX} />
                    </ActionIcon>
                </Tooltip>
            )}
        </Box>
    );
};

const SetupGuideSlot: FC<Props> = ({
    projectUuid,
    isSidebarCollapsed,
    fallback,
}) => {
    const actions = useRecommendedActions(projectUuid);
    const guide = useSetupGuide(projectUuid, actions);
    const rowActions = useSetupGuideRowActions(projectUuid, guide);
    const [isAllStepsOpen, setIsAllStepsOpen] = useState(false);

    const rows = guide.sections.flatMap((section) => section.rows);
    const progress = countProgress(rows);
    const nextRow = rows.find((row) => row.status === 'suggested') ?? null;
    const isShown = !guide.isLoading && guide.isEligible && nextRow !== null;
    useTrackSetupGuideImpression({
        projectUuid,
        isShown,
        ...progress,
        isMinimized: isSidebarCollapsed,
    });

    // Holding the slot empty keeps the fallback from flashing in first
    if (guide.isLoading) return null;
    if (!guide.isEligible || nextRow === null) return <>{fallback}</>;

    const progressLabel = `${progress.completed} of ${progress.total}`;
    const allSteps = {
        projectUuid,
        rows,
        progress,
        opened: isAllStepsOpen,
        onOpenedChange: setIsAllStepsOpen,
        ...rowActions,
    };
    const toggleAllSteps = () => setIsAllStepsOpen((opened) => !opened);

    if (isSidebarCollapsed) {
        return (
            <AllSteps
                {...allSteps}
                target={
                    <Tooltip
                        label={`Getting started: ${progressLabel} · ${nextRow.title}`}
                        position="right"
                        disabled={isAllStepsOpen}
                    >
                        <UnstyledButton
                            aria-label={`Getting started, ${progressLabel} done`}
                            aria-expanded={isAllStepsOpen}
                            data-tour="home-setup"
                            className={classes.rail}
                            onClick={toggleAllSteps}
                        >
                            {Array.from(
                                { length: progress.total },
                                (_, index) => (
                                    <Box
                                        key={index}
                                        className={classes.tick}
                                        data-done={index < progress.completed}
                                    />
                                ),
                            )}
                        </UnstyledButton>
                    </Tooltip>
                }
            />
        );
    }

    return (
        <Box
            className={classes.card}
            role="region"
            aria-label="Getting started"
            data-tour="home-setup"
        >
            <Box className={classes.header}>
                <Text fz="sm" fw={600}>
                    Getting started
                </Text>
                <AllSteps
                    {...allSteps}
                    target={
                        <UnstyledButton
                            aria-label={`Show all steps, ${progressLabel} done`}
                            aria-expanded={isAllStepsOpen}
                            className={classes.count}
                            onClick={toggleAllSteps}
                        >
                            {progressLabel}
                            <MantineIcon icon={IconChevronRight} size={12} />
                        </UnstyledButton>
                    }
                />
            </Box>
            <Box className={classes.segments} aria-hidden>
                {Array.from({ length: progress.total }, (_, index) => (
                    <Box
                        key={index}
                        className={classes.segment}
                        data-done={index < progress.completed}
                    />
                ))}
            </Box>
            <NextStep
                projectUuid={projectUuid}
                row={nextRow}
                onSkip={rowActions.onSkip}
            />
        </Box>
    );
};

/** Setup progress in the sidebar footer, for the people the checklist is for. */
export const SidebarSetupGuide: FC<Props> = (props) => {
    const newOrg = useIsNewOrg();
    const canManageProject = useCanManageProject(props.projectUuid);
    // The checklist's own queries only run for someone who could see it
    if (!newOrg.isNewOrg || !canManageProject) return <>{props.fallback}</>;
    return <SetupGuideSlot {...props} />;
};
