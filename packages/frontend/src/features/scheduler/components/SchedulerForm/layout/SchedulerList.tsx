import { subject } from '@casl/ability';
import {
    isEmailTarget,
    isGoogleChatTarget,
    isMsTeamsTarget,
    isSlackTarget,
    SchedulerFormat,
    type ApiError,
    type ApiSavedChartPaginatedSchedulersResponse,
    type SchedulerAndTargets,
} from '@lightdash/common';
import {
    ActionIcon,
    Button,
    Group,
    Loader,
    Stack,
    Switch,
    Text,
    Tooltip,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
    IconBell,
    IconBrandGoogle,
    IconBrandSlack,
    IconBrandTeams,
    IconCode,
    IconHistory,
    IconMail,
    IconPencil,
    IconPlus,
    IconSend,
    IconSparkles,
    IconTrash,
} from '@tabler/icons-react';
import { type UseInfiniteQueryResult } from '@tanstack/react-query';
import { useMemo, useState, type FC } from 'react';
import ErrorState from '../../../../../components/common/ErrorState';
import MantineIcon from '../../../../../components/common/MantineIcon';
import {
    FREQUENCY_LABEL,
    mapCronExpressionToFrequency,
} from '../../../../../components/CronInput/cronInputUtils';
import { useAiAgentButtonVisibility } from '../../../../../ee/features/aiCopilot/hooks/useAiAgentsButtonVisibility';
import { useGetSlackChannelName } from '../../../../../hooks/slack/useGetSlackChannelName';
import { useActiveProjectUuid } from '../../../../../hooks/useActiveProject';
import { useProject } from '../../../../../hooks/useProject';
import useApp from '../../../../../providers/App/useApp';
import ScheduledDeliveryAsCodeModal from '../../../../contentAsCode/components/ScheduledDeliveryAsCodeModal';
import { useSendNowSchedulerByUuid } from '../../../hooks/useScheduler';
import { useSchedulerAiAugmentation } from '../../../hooks/useSchedulerAiAugmentation';
import { useSchedulersEnabledUpdateMutation } from '../../../hooks/useSchedulersUpdateMutation';
import ConfirmPauseSchedulerModal from '../../ConfirmPauseSchedulerModal';
import ConfirmSendNowModal from '../../ConfirmSendNowModal';
import { SchedulerDeleteModal } from '../../SchedulerDeleteModal';
import { SchedulerPauseReason } from '../../SchedulerPauseReason';
import { getSchedulerDeliveryType } from '../../types';
import { isDeliveryListScheduler } from './deliveryListFilter';
import classes from './SchedulerDeliveryModal.module.css';
import { SchedulerDetailConditions } from './SchedulerDetailConditions';
import { SchedulerListSidebar } from './SchedulerListSidebar';
import { DetailPill, SchedulerRunSummary } from './SchedulerRunSummary';

const FORMAT_LABEL: Partial<Record<SchedulerFormat, string>> = {
    [SchedulerFormat.CSV]: '.csv',
    [SchedulerFormat.XLSX]: '.xlsx',
    [SchedulerFormat.IMAGE]: 'Image',
    [SchedulerFormat.PDF]: 'PDF',
};

const SchedulerDetail: FC<{
    scheduler: SchedulerAndTargets;
    isThresholdAlert: boolean;
    onEdit: (schedulerUuid: string) => void;
    onDelete: (schedulerUuid: string) => void;
    onViewHistory: (scheduler: SchedulerAndTargets) => void;
}> = ({ scheduler, isThresholdAlert, onEdit, onDelete, onViewHistory }) => {
    const { activeProjectUuid } = useActiveProjectUuid();
    const { data: project } = useProject(activeProjectUuid);
    const { user } = useApp();
    const isAiVisible = useAiAgentButtonVisibility();

    const { mutate: mutateSchedulerEnabled } =
        useSchedulersEnabledUpdateMutation(scheduler.schedulerUuid);
    const sendNowMutation = useSendNowSchedulerByUuid(scheduler.schedulerUuid);
    const { data: aiAugmentation } = useSchedulerAiAugmentation(
        scheduler.schedulerUuid,
        { enabled: isAiVisible },
    );

    const [isConfirmSendNowOpen, setIsConfirmSendNowOpen] = useState(false);
    const [isConfirmPauseOpen, setIsConfirmPauseOpen] = useState(false);
    const [isAsCodeOpen, asCodeModalHandlers] = useDisclosure(false);

    const canManage = useMemo(
        () =>
            user.data?.ability?.can(
                'manage',
                subject('ScheduledDeliveries', {
                    organizationUuid: user.data?.organizationUuid,
                    projectUuid: activeProjectUuid,
                    userUuid: scheduler.createdBy,
                }),
            ),
        [user.data, activeProjectUuid, scheduler.createdBy],
    );
    const canCreate = useMemo(
        () =>
            user.data?.ability?.can(
                'create',
                subject('ScheduledDeliveries', {
                    organizationUuid: user.data?.organizationUuid,
                    projectUuid: activeProjectUuid,
                }),
            ),
        [user.data, activeProjectUuid],
    );
    const canViewAsCode = useMemo(
        () =>
            !isThresholdAlert &&
            Boolean(scheduler.slug) &&
            Boolean(
                activeProjectUuid &&
                project &&
                user.data?.ability.can(
                    'view',
                    subject('ContentAsCode', {
                        organizationUuid: project.organizationUuid,
                        projectUuid: activeProjectUuid,
                    }),
                ) &&
                user.data.ability.can(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid: project.organizationUuid,
                        projectUuid: activeProjectUuid,
                    }),
                ),
            ),
        [
            activeProjectUuid,
            isThresholdAlert,
            project,
            scheduler.slug,
            user.data,
        ],
    );

    const frequency =
        FREQUENCY_LABEL[mapCronExpressionToFrequency(scheduler.cron)];
    const formatLabel = FORMAT_LABEL[scheduler.format];

    const slackChannelIds = useMemo(
        () => scheduler.targets.filter(isSlackTarget).map((t) => t.channel),
        [scheduler.targets],
    );
    const { getSlackChannelName } = useGetSlackChannelName({
        includeChannelIds: slackChannelIds,
        enabled: slackChannelIds.length > 0,
    });
    const recipientChips = useMemo(
        () =>
            scheduler.targets.map((target) => {
                if (isEmailTarget(target)) {
                    return {
                        key: target.schedulerEmailTargetUuid,
                        icon: IconMail,
                        label: target.recipient,
                    };
                }
                if (isSlackTarget(target)) {
                    return {
                        key: target.schedulerSlackTargetUuid,
                        icon: IconBrandSlack,
                        label:
                            getSlackChannelName(target.channel) ??
                            target.channel,
                    };
                }
                if (isMsTeamsTarget(target)) {
                    return {
                        key: target.schedulerMsTeamsTargetUuid,
                        icon: IconBrandTeams,
                        label: 'Microsoft Teams',
                    };
                }
                if (isGoogleChatTarget(target)) {
                    return {
                        key: target.schedulerGoogleChatTargetUuid,
                        icon: IconBrandGoogle,
                        label: 'Google Chat',
                    };
                }
                return null;
            }),
        [scheduler.targets, getSlackChannelName],
    );
    const hasHistoryResource = !!(
        scheduler.dashboardUuid || scheduler.savedChartUuid
    );

    if (!project) return null;

    return (
        <div className={classes.listDetail}>
            <Stack gap="md" className={classes.listDetailContent}>
                <Stack gap={8}>
                    <Group
                        justify="space-between"
                        wrap="nowrap"
                        align="flex-start"
                    >
                        <Text fw={600} fz="xl" lineClamp={2}>
                            {scheduler.name}
                        </Text>
                        {canManage && (
                            <Tooltip
                                label={
                                    scheduler.enabled
                                        ? 'Pause this delivery'
                                        : 'Paused. Toggle to resume'
                                }
                            >
                                <Switch
                                    size="md"
                                    aria-label="Enable scheduled delivery"
                                    checked={scheduler.enabled}
                                    onChange={() => {
                                        if (scheduler.enabled) {
                                            setIsConfirmPauseOpen(true);
                                        } else {
                                            mutateSchedulerEnabled(true);
                                        }
                                    }}
                                />
                            </Tooltip>
                        )}
                    </Group>

                    <Group gap={6}>
                        <DetailPill label={frequency} />
                        {formatLabel && <DetailPill label={formatLabel} />}
                        <DetailPill
                            dot={scheduler.enabled ? 'active' : 'paused'}
                            label={scheduler.enabled ? 'Active' : 'Paused'}
                        />
                        {isThresholdAlert && (
                            <DetailPill icon={IconBell} label="Alert" />
                        )}
                    </Group>
                </Stack>

                <SchedulerPauseReason scheduler={scheduler} />

                <Stack gap="lg" mt="sm">
                    <SchedulerDetailConditions scheduler={scheduler} />

                    <SchedulerRunSummary
                        scheduler={scheduler}
                        projectTimezone={project.schedulerTimezone}
                    />

                    <Group gap="sm" wrap="nowrap" align="flex-start">
                        <MantineIcon
                            icon={IconMail}
                            size="md"
                            color="ldGray.5"
                        />
                        <Stack gap={4}>
                            <span className={classes.detailMetaLabel}>
                                {scheduler.targets.length} recipient
                                {scheduler.targets.length === 1 ? '' : 's'}
                            </span>
                            <Group gap={6}>
                                {recipientChips
                                    .filter((chip) => chip !== null)
                                    .map((chip) => (
                                        <DetailPill
                                            key={chip.key}
                                            icon={chip.icon}
                                            label={chip.label}
                                        />
                                    ))}
                            </Group>
                        </Stack>
                    </Group>

                    {aiAugmentation && (
                        <Group gap="sm" wrap="nowrap" align="flex-start">
                            <MantineIcon
                                icon={IconSparkles}
                                size="md"
                                color="ldGray.5"
                            />
                            <Stack gap={4}>
                                <span className={classes.detailMetaLabel}>
                                    AI summary
                                </span>
                                <Text size="sm" lineClamp={2}>
                                    {aiAugmentation.prompt}
                                </Text>
                            </Stack>
                        </Group>
                    )}

                    {hasHistoryResource && canManage && (
                        <Button
                            variant="subtle"
                            size="compact-sm"
                            w="fit-content"
                            pl={0}
                            leftSection={
                                <MantineIcon icon={IconHistory} size="sm" />
                            }
                            onClick={() => onViewHistory(scheduler)}
                        >
                            View run history
                        </Button>
                    )}
                </Stack>
            </Stack>

            {(canManage || canCreate) && (
                <div className={classes.listDetailFooter}>
                    {canManage ? (
                        <Tooltip label="Delete">
                            <ActionIcon
                                variant="default"
                                size="lg"
                                aria-label="Delete scheduled delivery"
                                onClick={() =>
                                    onDelete(scheduler.schedulerUuid)
                                }
                            >
                                <MantineIcon icon={IconTrash} color="red" />
                            </ActionIcon>
                        </Tooltip>
                    ) : (
                        <span />
                    )}
                    <Group gap="sm">
                        {canViewAsCode && (
                            <Button
                                variant="default"
                                leftSection={<MantineIcon icon={IconCode} />}
                                onClick={asCodeModalHandlers.open}
                            >
                                View as code
                            </Button>
                        )}
                        {canManage && (
                            <Button
                                variant="default"
                                leftSection={<MantineIcon icon={IconPencil} />}
                                onClick={() => onEdit(scheduler.schedulerUuid)}
                            >
                                Edit
                            </Button>
                        )}
                        <Button
                            leftSection={<MantineIcon icon={IconSend} />}
                            onClick={() => setIsConfirmSendNowOpen(true)}
                            loading={sendNowMutation.isLoading}
                        >
                            Send now
                        </Button>
                    </Group>
                </div>
            )}

            {activeProjectUuid && isAsCodeOpen && (
                <ScheduledDeliveryAsCodeModal
                    opened={isAsCodeOpen}
                    onClose={asCodeModalHandlers.close}
                    projectUuid={activeProjectUuid}
                    deliverySlug={scheduler.slug}
                />
            )}

            <ConfirmSendNowModal
                opened={isConfirmSendNowOpen}
                onClose={() => setIsConfirmSendNowOpen(false)}
                schedulerName={scheduler.name}
                deliveryType={getSchedulerDeliveryType(scheduler)}
                loading={sendNowMutation.isLoading}
                onConfirm={() => {
                    sendNowMutation.mutate();
                    setIsConfirmSendNowOpen(false);
                }}
            />
            <ConfirmPauseSchedulerModal
                opened={isConfirmPauseOpen}
                onClose={() => setIsConfirmPauseOpen(false)}
                schedulerName={scheduler.name}
                onConfirm={() => {
                    mutateSchedulerEnabled(false);
                    setIsConfirmPauseOpen(false);
                }}
                description="This will pause the scheduled delivery. It will not run until it is enabled again."
            />
        </div>
    );
};

type Props = {
    schedulersQuery: UseInfiniteQueryResult<
        ApiSavedChartPaginatedSchedulersResponse['results'],
        ApiError
    >;
    isThresholdAlert: boolean;
    searchQuery?: string;
    onSearchQueryChange?: (searchQuery: string | undefined) => void;
    onCreate: () => void;
    onEdit: (schedulerUuid: string) => void;
    onViewHistory: (scheduler: SchedulerAndTargets) => void;
};

export const SchedulerList: FC<Props> = ({
    schedulersQuery,
    isThresholdAlert,
    searchQuery,
    onSearchQueryChange,
    onCreate,
    onEdit,
    onViewHistory,
}) => {
    const {
        data,
        isInitialLoading,
        isFetching,
        error,
        hasNextPage,
        fetchNextPage,
        isFetchingNextPage,
    } = schedulersQuery;

    const [selectedUuid, setSelectedUuid] = useState<string>();
    const [deleteUuid, setDeleteUuid] = useState<string>();

    const schedulers = useMemo(() => {
        const all = data?.pages.flatMap((page) => page.data) ?? [];
        return all.filter((scheduler) =>
            isDeliveryListScheduler(scheduler, isThresholdAlert),
        );
    }, [data, isThresholdAlert]);

    const selected =
        schedulers.find((s) => s.schedulerUuid === selectedUuid) ??
        schedulers[0];

    const noun = isThresholdAlert ? 'alert' : 'delivery';
    const isSearching = Boolean(searchQuery);
    const isEmpty = schedulers.length === 0;

    if (isInitialLoading) {
        return (
            <div className={classes.listBody}>
                <Stack
                    className={classes.fullRow}
                    align="center"
                    justify="center"
                >
                    <Loader size="lg" />
                </Stack>
            </div>
        );
    }

    if (error) {
        return (
            <div className={classes.listBody}>
                <Stack className={classes.fullRow} p="xl">
                    <ErrorState error={error.error} />
                </Stack>
            </div>
        );
    }

    if (isEmpty && !isSearching) {
        return (
            <div className={classes.listBody}>
                <Stack
                    className={classes.fullRow}
                    align="center"
                    justify="center"
                    gap="sm"
                    p="xl"
                >
                    <MantineIcon
                        icon={isThresholdAlert ? IconBell : IconSend}
                        size={32}
                        color="ldGray.5"
                    />
                    <Text fw={600} fz="lg">
                        {isThresholdAlert
                            ? 'Get notified when your data crosses a threshold'
                            : 'Deliver this on a schedule'}
                    </Text>
                    <Text size="sm" c="dimmed" ta="center" maw={380}>
                        {isThresholdAlert
                            ? 'Alerts check your data on a schedule and ping you by email or Slack when the condition is met.'
                            : 'Send it by email or Slack as a spreadsheet, image, or PDF, with an optional AI-written summary.'}
                    </Text>
                    <Button
                        mt="sm"
                        leftSection={<MantineIcon icon={IconPlus} />}
                        onClick={onCreate}
                    >
                        New {noun}
                    </Button>
                </Stack>
            </div>
        );
    }

    return (
        <div className={classes.listBody}>
            <SchedulerListSidebar
                schedulers={schedulers}
                selectedUuid={selected?.schedulerUuid}
                onSelect={setSelectedUuid}
                noun={noun}
                searchQuery={searchQuery}
                onSearchQueryChange={onSearchQueryChange}
                isFetching={isFetching}
                isFetchingNextPage={isFetchingNextPage}
                hasMore={hasNextPage}
                fetchNextPage={fetchNextPage}
                onCreate={onCreate}
            />
            {selected ? (
                <SchedulerDetail
                    key={selected.schedulerUuid}
                    scheduler={selected}
                    isThresholdAlert={isThresholdAlert}
                    onEdit={onEdit}
                    onDelete={setDeleteUuid}
                    onViewHistory={onViewHistory}
                />
            ) : (
                <Stack align="center" justify="center">
                    <Text size="sm" c="dimmed">
                        Select a {noun} to see its details
                    </Text>
                </Stack>
            )}

            {deleteUuid && (
                <SchedulerDeleteModal
                    opened
                    schedulerUuid={deleteUuid}
                    onConfirm={() => setDeleteUuid(undefined)}
                    onClose={() => setDeleteUuid(undefined)}
                />
            )}
        </div>
    );
};
