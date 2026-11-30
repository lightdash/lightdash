import {
    ActionIcon,
    Affix,
    Box,
    Button,
    Group,
    HoverCard,
    Paper,
    Skeleton,
    Text,
    Tooltip,
    getDefaultZIndex,
    useMantineTheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
    IconArrowBackUp,
    IconArrowDownLeft,
    IconChevronRight,
    IconCircleCheckFilled,
    IconListCheck,
    IconX,
} from '@tabler/icons-react';
import { type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useIsLeftNavigationShown } from '../../../../../components/AppSidebar/useIsLeftNavigationShown';
import MantineIcon from '../../../../../components/common/MantineIcon';
import {
    describeLiveSources,
    shortLiveSourceLabel,
} from '../../../../../features/externalConnections/liveSources/enabledLiveSources';
import { getLiveSource } from '../../../../../features/externalConnections/liveSources/liveSourceCatalog';
import useTracking from '../../../../../providers/Tracking/useTracking';
import { EventName } from '../../../../../types/Events';
import { HomepageTour } from '../../onboarding';
import { type RecommendedActionsState } from '../useRecommendedActions';
import { ChartTypeSuggestions } from './ChartTypeSuggestions';
import classes from './SetupGuide.module.css';
import {
    countProgress,
    isCompletedStatus,
    isSkippableRow,
    type SetupGuideChoice,
    type SetupGuideRow,
    type SetupGuideSection,
} from './setupGuideModel';
import { ROW_COPY } from './setupGuideRowCopy';
import { ChoiceArt, StepArt } from './StepArt';
import { useCanAiAnswer } from './useCanAiAnswer';
import { useSetupGuide } from './useSetupGuide';
import {
    rowProperties,
    useSetupGuideRowActions,
    useTrackSetupGuideImpression,
} from './useSetupGuideRowActions';
import { YourData } from './YourData';

const isAskChoice = (choice: SetupGuideChoice) => choice.kind === 'ask';

type RowHandlers = {
    // Fills the composer where the page has one; null lets ask rows navigate
    onAsk: (() => void) | null;
    onSkip: (row: SetupGuideRow) => void;
    onRestore: (row: SetupGuideRow) => void;
};

const RowDismiss: FC<{ row: SetupGuideRow } & RowHandlers> = ({
    row,
    onSkip,
    onRestore,
}) => {
    if (row.status === 'skipped') {
        return (
            <Tooltip label="Add back">
                <ActionIcon
                    size="sm"
                    aria-label={`Add back ${row.title}`}
                    onClick={() => onRestore(row)}
                >
                    <MantineIcon icon={IconArrowBackUp} />
                </ActionIcon>
            </Tooltip>
        );
    }
    if (row.status !== 'suggested' || !isSkippableRow(row)) return null;
    return (
        <Tooltip label="Skip for now">
            <ActionIcon
                size="sm"
                aria-label={`Skip ${row.title}`}
                onClick={() => onSkip(row)}
            >
                <MantineIcon icon={IconX} />
            </ActionIcon>
        </Tooltip>
    );
};

const RowStatus: FC<{ row: SetupGuideRow }> = ({ row }) => {
    if (isCompletedStatus(row.status)) {
        return (
            <MantineIcon
                icon={IconCircleCheckFilled}
                size={16}
                className={classes.check}
            />
        );
    }
    if (row.status === 'skipped') {
        return (
            <Text fz="xs" c="dimmed">
                Skipped
            </Text>
        );
    }
    return null;
};

type PreviewPlacement = {
    // A preview portalled out of a popover counts as a click outside it
    isPreviewWithinPortal: boolean;
};

const GuideRow: FC<
    { row: SetupGuideRow; projectUuid: string } & RowHandlers & PreviewPlacement
> = ({ row, projectUuid, isPreviewWithinPortal, ...handlers }) => {
    const { onAsk } = handlers;
    const { track } = useTracking();
    const theme = useMantineTheme();
    // The preview needs hover and room beside the dock; the row link still acts without it
    const canPreview = useMediaQuery(
        `(min-width: ${theme.breakpoints.md}) and (hover: hover)`,
    );
    const trackClick = (
        choice: SetupGuideChoice['kind'] | null,
        destination: string | null,
    ) =>
        track({
            name: EventName.HOMEPAGE_RECOMMENDED_ACTION_CLICKED,
            properties: {
                ...rowProperties(row, projectUuid),
                choice,
                destination,
            },
        });
    const copy = ROW_COPY[row.id];
    const liveConnectors =
        row.preview?.kind === 'live-sources' ? row.preview.connectors : [];
    const pitch =
        liveConnectors.length > 0
            ? `Query ${describeLiveSources(
                  liveConnectors.map((connector) =>
                      shortLiveSourceLabel(getLiveSource(connector).label),
                  ),
                  { conjunction: 'or' },
              )} next to your warehouse metrics.`
            : copy.pitch;
    const content: ReactNode = (
        <>
            <Box className={classes.rowIcon}>
                <MantineIcon icon={copy.icon} size={14} />
            </Box>
            <Box className={classes.grow}>
                <Text fz="sm" lineClamp={2} className={classes.rowTitle}>
                    {row.title}
                </Text>
            </Box>
            {row.choices.length > 0 ? (
                <MantineIcon icon={IconChevronRight} size={14} color="dimmed" />
            ) : (
                <RowStatus row={row} />
            )}
        </>
    );
    const { action } = row;
    return (
        <HoverCard
            disabled={!canPreview}
            withinPortal={isPreviewWithinPortal}
            position="right-start"
            offset={24}
            width={
                row.choices.length > 0 || row.preview?.kind === 'chart-types'
                    ? 360
                    : 280
            }
            openDelay={120}
            closeDelay={80}
        >
            <HoverCard.Target>
                <Box
                    component="li"
                    className={classes.row}
                    data-status={row.status}
                >
                    {action && row.status !== 'skipped' ? (
                        <Link
                            to={action.to}
                            className={classes.rowLink}
                            onClick={(event) => {
                                if (onAsk && row.choices.some(isAskChoice)) {
                                    event.preventDefault();
                                    trackClick('ask', null);
                                    onAsk();
                                    return;
                                }
                                trackClick(null, action.to);
                            }}
                        >
                            {content}
                        </Link>
                    ) : (
                        <Box className={classes.rowLink}>{content}</Box>
                    )}
                    <Box className={classes.reveal}>
                        <RowDismiss row={row} {...handlers} />
                    </Box>
                </Box>
            </HoverCard.Target>
            <HoverCard.Dropdown p={0} className={classes.preview}>
                {row.choices.length > 0 ? (
                    <Box p="sm">
                        <Text fz="sm" fw={600}>
                            {row.title}
                        </Text>
                        <Text fz="xs" c="dimmed" mb="sm">
                            Save it to share with your team or add it to a
                            dashboard.
                        </Text>
                        <Box className={classes.choices}>
                            {row.choices.map((choice) => (
                                <Link
                                    key={choice.kind}
                                    to={choice.to}
                                    className={classes.choice}
                                    onClick={(event) => {
                                        if (!onAsk || !isAskChoice(choice)) {
                                            trackClick(choice.kind, choice.to);
                                            return;
                                        }
                                        event.preventDefault();
                                        trackClick(choice.kind, null);
                                        onAsk();
                                    }}
                                >
                                    <ChoiceArt kind={choice.kind} />
                                    <Text fz="xs" fw={600} px={10} py={8}>
                                        {choice.label}
                                    </Text>
                                </Link>
                            ))}
                        </Box>
                    </Box>
                ) : row.preview?.kind === 'chart-types' && action ? (
                    <ChartTypeSuggestions
                        projectUuid={projectUuid}
                        chartTypes={row.preview.chartTypes}
                        libraryUrl={action.to}
                    />
                ) : (
                    <>
                        <StepArt
                            id={row.id}
                            badge={
                                isCompletedStatus(row.status)
                                    ? 'Done'
                                    : copy.time
                            }
                            size="lg"
                            liveConnectors={liveConnectors}
                        />
                        <Box p="sm">
                            <Text fz="sm" fw={600}>
                                {row.title}
                            </Text>
                            <Text fz="xs" c="dimmed">
                                {row.evidence?.text ?? pitch}
                            </Text>
                        </Box>
                    </>
                )}
            </HoverCard.Dropdown>
        </HoverCard>
    );
};

type SetupGuideChecklistProps = {
    projectUuid: string;
    rows: SetupGuideRow[];
} & RowHandlers &
    PreviewPlacement;

/** Progress segments over every step: done first, then open, then skipped */
export const SetupGuideChecklist: FC<SetupGuideChecklistProps> = ({
    projectUuid,
    rows,
    ...rowProps
}) => {
    const { completed, total } = countProgress(rows);
    const orderedRows = [
        ...rows.filter((row) => isCompletedStatus(row.status)),
        ...rows.filter(
            (row) => !isCompletedStatus(row.status) && row.status !== 'skipped',
        ),
        ...rows.filter((row) => row.status === 'skipped'),
    ];
    return (
        <>
            <Box className={classes.segments} aria-hidden>
                {Array.from({ length: total }, (_, index) => (
                    <Box
                        key={index}
                        className={classes.segment}
                        data-done={index < completed}
                    />
                ))}
            </Box>
            <Box component="ul" className={classes.rows}>
                {orderedRows.map((row) => (
                    <GuideRow
                        key={row.id}
                        row={row}
                        projectUuid={projectUuid}
                        {...rowProps}
                    />
                ))}
            </Box>
        </>
    );
};

type SetupGuideViewProps = {
    projectUuid: string;
    sections: SetupGuideSection[];
    isMinimized: boolean;
    onMinimizedChange: (isMinimized: boolean) => void;
} & RowHandlers;

/** The setup checklist, docked in the corner so the chat keeps the page */
export const SetupGuideView: FC<SetupGuideViewProps> = ({
    projectUuid,
    sections,
    isMinimized,
    onMinimizedChange,
    ...handlers
}) => {
    const rows = sections.flatMap((section) => section.rows);
    const { completed, total } = countProgress(rows);
    // Skipped rows are out of the total, so this means nothing is left to do
    const isHidden = completed === total;
    useTrackSetupGuideImpression({
        projectUuid,
        isShown: !isHidden,
        completed,
        total,
        isMinimized,
    });
    if (isHidden) return null;
    return (
        <Affix
            // Stays in the page so it can clear the left sidebar's width.
            withinPortal={false}
            position={{
                bottom: 16,
                left: 'calc(var(--app-shell-navbar-offset, 0px) + 16px)',
            }}
            zIndex={getDefaultZIndex('app')}
        >
            {isMinimized ? (
                <Button
                    variant="default"
                    radius="xl"
                    data-tour="home-setup"
                    aria-label={`Getting started, ${completed} of ${total} done`}
                    leftSection={<MantineIcon icon={IconListCheck} />}
                    onClick={() => onMinimizedChange(false)}
                >
                    Getting started {completed}/{total}
                </Button>
            ) : (
                <Paper
                    className={classes.dock}
                    role="region"
                    aria-label="Getting started"
                    data-tour="home-setup"
                >
                    <Group
                        justify="space-between"
                        align="flex-start"
                        wrap="nowrap"
                        className={classes.dockHeader}
                    >
                        <Text fz="sm" fw={600}>
                            Getting started
                        </Text>
                        <Tooltip label="Minimize">
                            <ActionIcon
                                size="sm"
                                aria-label="Minimize getting started"
                                onClick={() => onMinimizedChange(true)}
                            >
                                <MantineIcon icon={IconArrowDownLeft} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                    <SetupGuideChecklist
                        projectUuid={projectUuid}
                        rows={rows}
                        isPreviewWithinPortal
                        {...handlers}
                    />
                </Paper>
            )}
        </Affix>
    );
};

export const SetupGuide: FC<{
    projectUuid: string;
    actions: RecommendedActionsState;
    onAsk: () => void;
    withTour: boolean;
}> = ({ projectUuid, actions, onAsk, withTour }) => {
    const guide = useSetupGuide(projectUuid, actions);
    const rowActions = useSetupGuideRowActions(projectUuid, guide);
    const aiAnswer = useCanAiAnswer(projectUuid, actions);
    // With the sidebar on screen the checklist lives there, on every page
    const isLeftNavigationShown = useIsLeftNavigationShown();
    if (guide.isLoading) return <Skeleton h={120} radius="md" />;
    if (!guide.isEligible) return null;
    return (
        <>
            <YourData
                projectUuid={projectUuid}
                actions={actions}
                guide={guide}
                onAsk={onAsk}
            />
            {!isLeftNavigationShown && (
                <SetupGuideView
                    projectUuid={projectUuid}
                    sections={guide.sections}
                    isMinimized={guide.isDismissed}
                    onMinimizedChange={guide.setIsDismissed}
                    onAsk={onAsk}
                    {...rowActions}
                />
            )}
            {withTour && <HomepageTour ready={aiAnswer.canAnswer} />}
        </>
    );
};
