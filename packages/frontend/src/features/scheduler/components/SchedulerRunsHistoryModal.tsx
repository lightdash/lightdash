import { type SchedulerRun, type SchedulerRunLog } from '@lightdash/common';
import { Button } from '@mantine/core';
import { IconChevronLeft, IconHistory } from '@tabler/icons-react';
import { useState, useCallback, useMemo, type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import MantineModal from '../../../components/common/MantineModal';
import LogsTable from '../../../components/SchedulersView/LogsTable';
import RunDetailsModal from '../../../components/SchedulersView/RunDetailsModal';
import { useGetSlackChannelName } from '../../../hooks/slack/useGetSlackChannelName';
import useToaster from '../../../hooks/toaster/useToaster';
import {
    type SchedulerHistoryScope,
    useFetchRunLogs,
} from '../hooks/useScheduler';

type Props = {
    onBack: () => void;
    onClose: () => void;
    resourceScope: SchedulerHistoryScope;
    schedulerName: string;
    /**
     * The project that hosts the resource. Used by `LogsTable` for downstream
     * lookups (e.g. CreatedBy filter user list — hidden in this scope but
     * still required as a fallback).
     */
    projectUuid: string;
};

const SchedulerRunsHistoryModal: FC<Props> = ({
    onBack,
    onClose,
    resourceScope,
    schedulerName,
    projectUuid,
}) => {
    const [selectedRun, setSelectedRun] = useState<SchedulerRun | null>(null);
    const [childLogsMap, setChildLogsMap] = useState<
        Map<string, SchedulerRunLog[]>
    >(new Map());

    // Slack channel name resolution for the run details view
    const slackChannelIds = useMemo(() => {
        if (!selectedRun?.details || typeof selectedRun.details !== 'object') {
            return undefined;
        }
        const channel = (selectedRun.details as Record<string, unknown>)
            .channel;
        return typeof channel === 'string' ? [channel] : undefined;
    }, [selectedRun]);
    const { getSlackChannelName } = useGetSlackChannelName({
        includeChannelIds: slackChannelIds,
        enabled: resourceScope.resourceType !== 'sync',
    });

    const fetchRunLogsMutation = useFetchRunLogs();
    const { showToastError } = useToaster();
    const handleSelectRun = useCallback(
        (run: SchedulerRun) => {
            setSelectedRun(run);
            if (!childLogsMap.has(run.runId)) {
                void fetchRunLogsMutation
                    .mutateAsync(run.runId)
                    .then((childLogs) => {
                        setChildLogsMap((prev) => {
                            const next = new Map(prev);
                            next.set(run.runId, childLogs);
                            return next;
                        });
                    })
                    .catch((error) => {
                        showToastError({
                            title: 'Failed to load run details',
                            subtitle:
                                error instanceof Error
                                    ? error.message
                                    : undefined,
                        });
                    });
            }
        },
        [childLogsMap, fetchRunLogsMutation, showToastError],
    );

    if (selectedRun) {
        return (
            <RunDetailsModal
                opened
                onClose={onClose}
                onBack={() => setSelectedRun(null)}
                run={selectedRun}
                childLogs={childLogsMap.get(selectedRun.runId)}
                isLoading={
                    !childLogsMap.has(selectedRun.runId) &&
                    fetchRunLogsMutation.isLoading
                }
                getSlackChannelName={getSlackChannelName}
            />
        );
    }

    return (
        <MantineModal
            opened
            onClose={onClose}
            size="xl"
            title={`Run history – ${schedulerName}`}
            icon={IconHistory}
            cancelLabel={false}
            modalBodyProps={{ bg: 'background' }}
            leftActions={
                <Button
                    onClick={onBack}
                    variant="subtle"
                    leftSection={<MantineIcon icon={IconChevronLeft} />}
                >
                    Back
                </Button>
            }
            bodyScrollAreaMaxHeight="80vh"
        >
            <LogsTable
                projectUuid={projectUuid}
                getSlackChannelName={getSlackChannelName}
                resourceScope={resourceScope}
                onSelectRun={handleSelectRun}
            />
        </MantineModal>
    );
};

export default SchedulerRunsHistoryModal;
