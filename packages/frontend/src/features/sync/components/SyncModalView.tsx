import { subject } from '@casl/ability';
import {
    isSchedulerGsheetsOptions,
    type ApiError,
    type Scheduler,
    type SchedulerAndTargets,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Group,
    Loader,
    Stack,
    Switch,
    Text,
    Tooltip,
} from '@mantine/core';
import {
    IconPencil,
    IconSend,
    IconTrash,
    IconHistory,
    IconPlus,
} from '@tabler/icons-react';
import { useState, type FC } from 'react';
import ErrorState from '../../../components/common/ErrorState';
import { GSheetsIcon } from '../../../components/common/GSheetsIcon';
import MantineIcon from '../../../components/common/MantineIcon';
import { useProject } from '../../../hooks/useProject';
import useApp from '../../../providers/App/useApp';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import ConfirmPauseSchedulerModal from '../../scheduler/components/ConfirmPauseSchedulerModal';
import classes from '../../scheduler/components/SchedulerForm/layout/SchedulerDeliveryModal.module.css';
import { SchedulerDetailConditions } from '../../scheduler/components/SchedulerForm/layout/SchedulerDetailConditions';
import { SchedulerDialog } from '../../scheduler/components/SchedulerForm/layout/SchedulerDialog';
import { SchedulerListSidebar } from '../../scheduler/components/SchedulerForm/layout/SchedulerListSidebar';
import {
    DetailPill,
    SchedulerRunSummary,
} from '../../scheduler/components/SchedulerForm/layout/SchedulerRunSummary';
import { SchedulerPauseReason } from '../../scheduler/components/SchedulerPauseReason';
import SchedulerRunsHistoryModal from '../../scheduler/components/SchedulerRunsHistoryModal';
import { useSendNowSchedulerByUuid } from '../../scheduler/hooks/useScheduler';
import { useSchedulersEnabledUpdateMutation } from '../../scheduler/hooks/useSchedulersUpdateMutation';
import { SyncModalAction } from '../providers/types';
import { useSyncModal } from '../providers/useSyncModal';
import { GoogleSheetsInfoPopover } from './GoogleSheetsInfoPopover';
import { SyncDestinationLink } from './SyncDestinationLink';

const ToggleSyncEnabled: FC<{ scheduler: Scheduler }> = ({ scheduler }) => {
    const { mutate: mutateSchedulerEnabled } =
        useSchedulersEnabledUpdateMutation(scheduler.schedulerUuid);

    const [isConfirmPauseOpen, setIsConfirmPauseOpen] = useState(false);

    return (
        <>
            <Tooltip
                maw={130}
                label={
                    scheduler.enabled
                        ? 'Toggle off to temporarily pause the sync'
                        : 'Sync paused. Toggle on to resume'
                }
            >
                <Box mr="sm">
                    <Switch
                        aria-label="Enable sync"
                        checked={scheduler.enabled}
                        onChange={() => {
                            if (scheduler.enabled) {
                                setIsConfirmPauseOpen(true);
                            } else {
                                mutateSchedulerEnabled(true);
                            }
                        }}
                    />
                </Box>
            </Tooltip>
            <ConfirmPauseSchedulerModal
                opened={isConfirmPauseOpen}
                onClose={() => setIsConfirmPauseOpen(false)}
                schedulerName={scheduler.name}
                onConfirm={() => {
                    mutateSchedulerEnabled(false);
                    setIsConfirmPauseOpen(false);
                }}
                description="This will pause the sync. It will not run until it is enabled again."
            />
        </>
    );
};

const SendNowButton: FC<{ schedulerUuid: string }> = ({ schedulerUuid }) => {
    const { mutate: sendNow, isLoading } =
        useSendNowSchedulerByUuid(schedulerUuid);
    const { track } = useTracking();

    return (
        <Button
            loading={isLoading}
            leftSection={<MantineIcon icon={IconSend} />}
            onClick={() => {
                track({ name: EventName.SCHEDULER_SEND_NOW_BUTTON });
                sendNow();
            }}
        >
            Sync now
        </Button>
    );
};

type Props = {
    projectUuid: string;
    schedulers: SchedulerAndTargets[];
    resourceLabel: 'chart' | 'app';
    opened: boolean;
    loading: boolean;
    error: ApiError | null;
    onClose: () => void;
    searchQuery: string | undefined;
    onSearchQueryChange: (query: string | undefined) => void;
    isFetching?: boolean;
    isFetchingNextPage?: boolean;
    hasMore?: boolean;
    fetchNextPage?: () => unknown;
};
export const SyncModalView: FC<Props> = ({
    schedulers,
    projectUuid,
    resourceLabel,
    opened,
    loading,
    error,
    onClose,
    searchQuery,
    onSearchQueryChange,
    ...pagination
}) => {
    const { setAction, currentSchedulerUuid, setCurrentSchedulerUuid } =
        useSyncModal();
    const [showHistory, setShowHistory] = useState(false);
    const { data: project } = useProject(projectUuid);
    const { user } = useApp();
    const selected =
        schedulers.find((s) => s.schedulerUuid === currentSchedulerUuid) ??
        schedulers[0];
    const canManage =
        !!selected &&
        user.data?.ability.can(
            'manage',
            subject('GoogleSheets', {
                organizationUuid: user.data.organizationUuid,
                projectUuid,
            }),
        ) &&
        user.data?.ability.can(
            'manage',
            subject('ScheduledDeliveries', {
                organizationUuid: user.data.organizationUuid,
                projectUuid,
                userUuid: selected.createdBy,
            }),
        );
    const onCreate = () => setAction(SyncModalAction.CREATE);
    const destination =
        selected && isSchedulerGsheetsOptions(selected.options)
            ? selected.options
            : null;
    if (showHistory && selected)
        return (
            <SchedulerRunsHistoryModal
                projectUuid={projectUuid}
                resourceScope={{
                    resourceType: 'sync',
                    schedulerUuid: selected.schedulerUuid,
                }}
                schedulerName={selected.name}
                onBack={() => setShowHistory(false)}
                onClose={onClose}
            />
        );
    return (
        <SchedulerDialog
            opened={opened}
            onClose={onClose}
            icon={GSheetsIcon}
            title="Sync with Google Sheets"
            subtitle={
                selected?.savedChartName ??
                selected?.appName ??
                selected?.savedSqlName ??
                undefined
            }
            headerAction={<GoogleSheetsInfoPopover />}
        >
            <div className={classes.listBody}>
                {error ? (
                    <Stack className={classes.fullRow} p="xl">
                        <ErrorState error={error.error} />
                    </Stack>
                ) : loading || !project ? (
                    <Stack
                        className={classes.fullRow}
                        align="center"
                        justify="center"
                    >
                        <Loader />
                    </Stack>
                ) : !selected && !searchQuery ? (
                    <Stack
                        className={classes.fullRow}
                        align="center"
                        justify="center"
                        gap="sm"
                    >
                        <MantineIcon icon={GSheetsIcon} size={32} />
                        <Text fw={600} fz="lg">
                            This {resourceLabel} has no Syncs set up yet
                        </Text>
                        <Button
                            onClick={onCreate}
                            leftSection={<MantineIcon icon={IconPlus} />}
                        >
                            New sync
                        </Button>
                    </Stack>
                ) : (
                    <>
                        <SchedulerListSidebar
                            schedulers={schedulers}
                            noun="sync"
                            selectedUuid={selected?.schedulerUuid}
                            onSelect={setCurrentSchedulerUuid}
                            onCreate={onCreate}
                            searchQuery={searchQuery}
                            onSearchQueryChange={onSearchQueryChange}
                            {...pagination}
                        />
                        {selected && (
                            <div className={classes.listDetail}>
                                <Stack
                                    className={classes.listDetailContent}
                                    gap="md"
                                >
                                    <Group
                                        justify="space-between"
                                        wrap="nowrap"
                                    >
                                        <Text fw={600} fz="xl" lineClamp={2}>
                                            {selected.name}
                                        </Text>
                                        {canManage && (
                                            <ToggleSyncEnabled
                                                key={selected.schedulerUuid}
                                                scheduler={selected}
                                            />
                                        )}
                                    </Group>
                                    <Group gap={6}>
                                        <DetailPill label="Google Sheets" />
                                        <DetailPill
                                            dot={
                                                selected.enabled
                                                    ? 'active'
                                                    : 'paused'
                                            }
                                            label={
                                                selected.enabled
                                                    ? 'Active'
                                                    : 'Paused'
                                            }
                                        />
                                    </Group>
                                    <SchedulerPauseReason
                                        scheduler={selected}
                                    />
                                    <Stack gap="lg" mt="sm">
                                        <SchedulerDetailConditions
                                            scheduler={selected}
                                        />
                                        <SchedulerRunSummary
                                            scheduler={selected}
                                            projectTimezone={
                                                project.schedulerTimezone
                                            }
                                        />
                                        {destination && (
                                            <Stack gap={4}>
                                                <span
                                                    className={
                                                        classes.detailMetaLabel
                                                    }
                                                >
                                                    Destination
                                                </span>
                                                <SyncDestinationLink
                                                    {...destination}
                                                />
                                                {destination.tabName && (
                                                    <Text size="xs" c="dimmed">
                                                        Tab ·{' '}
                                                        {destination.tabName}
                                                    </Text>
                                                )}
                                            </Stack>
                                        )}
                                        {canManage && (
                                            <Button
                                                variant="subtle"
                                                size="compact-sm"
                                                w="fit-content"
                                                pl={0}
                                                leftSection={
                                                    <MantineIcon
                                                        icon={IconHistory}
                                                        size="sm"
                                                    />
                                                }
                                                onClick={() => {
                                                    setCurrentSchedulerUuid(
                                                        selected.schedulerUuid,
                                                    );
                                                    setShowHistory(true);
                                                }}
                                            >
                                                View run history
                                            </Button>
                                        )}
                                    </Stack>
                                </Stack>
                                {canManage && (
                                    <div className={classes.listDetailFooter}>
                                        <Tooltip label="Delete sync">
                                            <ActionIcon
                                                aria-label="Delete sync"
                                                variant="default"
                                                size="lg"
                                                onClick={() => {
                                                    setCurrentSchedulerUuid(
                                                        selected.schedulerUuid,
                                                    );
                                                    setAction(
                                                        SyncModalAction.DELETE,
                                                    );
                                                }}
                                            >
                                                <MantineIcon
                                                    icon={IconTrash}
                                                    color="red"
                                                />
                                            </ActionIcon>
                                        </Tooltip>
                                        <Group gap="sm">
                                            <Button
                                                variant="default"
                                                leftSection={
                                                    <MantineIcon
                                                        icon={IconPencil}
                                                    />
                                                }
                                                onClick={() => {
                                                    setCurrentSchedulerUuid(
                                                        selected.schedulerUuid,
                                                    );
                                                    setAction(
                                                        SyncModalAction.EDIT,
                                                    );
                                                }}
                                            >
                                                Edit
                                            </Button>
                                            <SendNowButton
                                                schedulerUuid={
                                                    selected.schedulerUuid
                                                }
                                            />
                                        </Group>
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
        </SchedulerDialog>
    );
};
