import {
    assertUnreachable,
    MAX_DELIVERY_QUERIES,
    PartialFailureType,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerResourceType,
    type BatchDeliveryResult,
    type PartialFailure,
    type SchedulerRun,
    type SchedulerRunLog,
} from '@lightdash/common';
import {
    Box,
    Button,
    Center,
    Code,
    Divider,
    Group,
    Loader,
    Stack,
    Text,
} from '@mantine/core';
import {
    IconAlertTriangleFilled,
    IconChevronLeft,
    IconPlayerSkipForwardFilled,
    IconX,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useMemo, type ComponentProps, type FC } from 'react';
import {
    BarChartIcon,
    DashboardIcon,
    DataAppIcon,
} from '../common/ContentIcons';
import MantineIcon from '../common/MantineIcon';
import MantineModal from '../common/MantineModal';
import classes from './RunDetailsModal.module.css';
import {
    formatTaskName,
    formatTime,
    getJobStatusMessage,
    getLogStatusIconWithoutTooltip,
    getSchedulerIconRaw,
} from './SchedulersViewUtils';

const resourcePresentation = {
    [SchedulerResourceType.CHART]: { icon: BarChartIcon, label: 'Chart' },
    [SchedulerResourceType.DASHBOARD]: {
        icon: DashboardIcon,
        label: 'Dashboard',
    },
    [SchedulerResourceType.SQL_CHART]: {
        icon: BarChartIcon,
        label: 'SQL chart',
    },
    [SchedulerResourceType.APP]: { icon: DataAppIcon, label: 'Data app' },
};

type JobSummary = {
    jobId: string;
    task: string;
    targetType: SchedulerRunLog['targetType'];
    target: SchedulerRunLog['target'];
    startedAt: Date | null;
    completedAt: Date | null;
    finalStatus: SchedulerRunLog['status'];
    errorDetails: string | null;
    batchResult: BatchDeliveryResult | null;
    // A Google Sheets run that stopped because a newer run took over the tab.
    superseded: boolean;
};

type RunDetailsModalProps = {
    opened: boolean;
    onClose: () => void;
    /**
     * Optional back handler. When provided, renders a Back button in the
     * modal footer for flows that swap content between sibling modals
     * (e.g. run history → run details).
     */
    onBack?: () => void;
    run: SchedulerRun | null;
    childLogs: SchedulerRunLog[] | undefined;
    isLoading: boolean;
    getSlackChannelName: (channelId: string) => string | null;
};

// Helper to format time only (no date)
const formatTimeOnly = (date: Date): string => {
    return dayjs(date).format('hh:mm A');
};

// Helper to pluralize a word based on count
const pluralize = (count: number, singular: string, plural?: string): string =>
    count === 1 ? singular : (plural ?? `${singular}s`);

// Helper to build job status summary text
const buildJobStatusSummary = (
    completedCount: number,
    errorCount: number,
    partialFailureCount: number,
    batchPartialFailureCount: number,
): string => {
    const parts: string[] = [];

    if (completedCount > 0) {
        parts.push(
            `${completedCount} ${pluralize(completedCount, 'job')} completed`,
        );
    }
    if (errorCount > 0) {
        parts.push(`${errorCount} ${pluralize(errorCount, 'job')} failed`);
    }
    if (batchPartialFailureCount > 0) {
        parts.push(
            `${batchPartialFailureCount} ${pluralize(
                batchPartialFailureCount,
                'job',
            )} partially failed`,
        );
    }
    if (partialFailureCount > 0) {
        parts.push(
            `${partialFailureCount} ${pluralize(
                partialFailureCount,
                'chart',
            )} failed to export`,
        );
    }

    return parts.join(', ');
};

// Helper to format duration between two dates
const formatDuration = (start: Date, end: Date): string => {
    const durationSeconds = dayjs(end).diff(dayjs(start), 'second');

    if (durationSeconds < 1) {
        return '<1s';
    } else if (durationSeconds < 60) {
        return `${durationSeconds}s`;
    } else {
        const minutes = Math.floor(durationSeconds / 60);
        const seconds = durationSeconds % 60;
        return `${minutes}:${seconds.toString().padStart(2, '0')}`;
    }
};

// Component for job timing display
const JobTimingInfo: FC<{
    startedAt: Date | null;
    completedAt: Date | null;
    status: SchedulerJobStatus;
    endLabel?: string;
}> = ({ startedAt, completedAt, status, endLabel: endLabelOverride }) => {
    const endLabel =
        endLabelOverride ??
        (status === SchedulerJobStatus.ERROR ? 'failed' : 'completed');

    return (
        <Group gap="md" wrap="nowrap" w={240}>
            <Stack gap={4}>
                <Text fz="xs" c="dimmed">
                    started
                </Text>
                <Text fz="xs" className={classes.timestampCell}>
                    {startedAt ? formatTimeOnly(startedAt) : '-'}
                </Text>
            </Stack>
            <Stack gap={4}>
                <Text fz="xs" c="dimmed">
                    {endLabel}
                </Text>
                <Text fz="xs" className={classes.timestampCell}>
                    {completedAt ? formatTimeOnly(completedAt) : '-'}
                </Text>
            </Stack>
            <Stack gap={4}>
                <Text fz="xs" c="dimmed">
                    duration
                </Text>
                <Text fz="xs" className={classes.timestampCell}>
                    {startedAt && completedAt
                        ? formatDuration(startedAt, completedAt)
                        : '-'}
                </Text>
            </Stack>
        </Group>
    );
};

const PartialFailureText: FC<{
    failure: PartialFailure;
}> = ({ failure }) => {
    switch (failure.type) {
        case PartialFailureType.DASHBOARD_CHART:
        case PartialFailureType.DASHBOARD_SQL_CHART:
        case PartialFailureType.DASHBOARD_COMPOSER_CHART:
            return (
                <Stack gap={4} p="xs" className={classes.failureCard}>
                    <Text fz="xs" fw={500} c="orange.9">
                        {failure.chartName}
                    </Text>
                    <Code c="orange.9" bg="transparent" fz="11px" p={0}>
                        {failure.error}
                    </Code>
                </Stack>
            );
        case PartialFailureType.MISSING_TARGETS:
            return (
                <Stack gap={4} p="xs" className={classes.failureCard}>
                    <Text fz="xs" fw={500} c="orange.9">
                        No recipients configured for this scheduled delivery
                    </Text>
                </Stack>
            );
        case PartialFailureType.AI_AUGMENTATION:
            return (
                <Stack gap={4} p="xs" className={classes.failureCard}>
                    <Text fz="xs" fw={500} c="orange.9">
                        AI summary could not be generated
                    </Text>
                    <Code c="orange.9" bg="transparent" fz="11px" p={0}>
                        {failure.error}
                    </Code>
                </Stack>
            );
        case PartialFailureType.APP_QUERY:
            return (
                <Stack gap={4} p="xs" className={classes.failureCard}>
                    <Text fz="xs" fw={500} c="orange.9">
                        {failure.label}
                    </Text>
                    <Code c="orange.9" bg="transparent" fz="11px" p={0}>
                        {failure.error}
                    </Code>
                </Stack>
            );
        case PartialFailureType.APP_QUERY_MISSING:
            return (
                <Stack gap={4} p="xs" className={classes.failureCard}>
                    <Text fz="xs" fw={500} c="orange.9">
                        {failure.label}
                    </Text>
                    <Code c="orange.9" bg="transparent" fz="11px" p={0}>
                        did not run in this delivery
                    </Code>
                </Stack>
            );
        case PartialFailureType.APP_CAPTURE_OVERFLOW:
            return (
                <Stack gap={4} p="xs" className={classes.failureCard}>
                    <Text fz="xs" fw={500} c="orange.9">
                        {`${failure.droppedCount} queries were dropped from capture (limit ${MAX_DELIVERY_QUERIES})`}
                    </Text>
                </Stack>
            );
        default:
            return assertUnreachable(failure, 'Unknown partial failure type');
    }
};

// Stable key for a partial failure row: tileUuid > captureKey > index fallback
const getPartialFailureKey = (
    failure: PartialFailure,
    index: number,
): string | number => {
    if ('tileUuid' in failure) return failure.tileUuid;
    if ('captureKey' in failure) return failure.captureKey;
    return index;
};

// A Google Sheets run that stopped because a newer run took over the tab.
// Not a failure: the newer run writes the tab.
const SupersededJobRow: FC<{
    job: JobSummary;
    getTargetDisplayName: (
        target: string | null,
        targetType: SchedulerRunLog['targetType'],
    ) => string | null;
}> = ({ job, getTargetDisplayName }) => (
    <Box p="sm" className={classes.jobCard}>
        <Group gap="md" wrap="nowrap">
            <MantineIcon icon={IconPlayerSkipForwardFilled} color="gray.6" />
            <Stack gap={4} flex={1}>
                <Box>
                    <Text fz="sm" fw={500}>
                        {formatTaskName(job.task)}
                    </Text>
                    {job.target && (
                        <Text fz="xs" c="dimmed">
                            {getTargetDisplayName(job.target, job.targetType)}
                        </Text>
                    )}
                </Box>
                <Text fz="xs" c="dimmed">
                    Stopped: a newer run took over this tab
                </Text>
            </Stack>
            <JobTimingInfo
                startedAt={job.startedAt}
                completedAt={job.completedAt}
                status={job.finalStatus}
                endLabel="stopped"
            />
        </Group>
    </Box>
);

// Unified component for job rows (success, failure, partial failure)
// A retried job logs an error per failed attempt before its final outcome
const getLatestTerminalLog = (
    logs: SchedulerRunLog[],
): SchedulerRunLog | undefined =>
    logs
        .filter(
            (log) =>
                log.status === SchedulerJobStatus.COMPLETED ||
                log.status === SchedulerJobStatus.ERROR,
        )
        .reduce<SchedulerRunLog | undefined>(
            (latest, log) =>
                latest &&
                new Date(latest.createdAt).getTime() >
                    new Date(log.createdAt).getTime()
                    ? latest
                    : log,
            undefined,
        );

const JobRow: FC<{
    job: JobSummary;
    run: SchedulerRun;
    partialFailures?: PartialFailure[];
    getTargetDisplayName: (
        target: string | null,
        targetType: SchedulerRunLog['targetType'],
    ) => string | null;
    getFormatDisplayName: (format: SchedulerFormat) => string;
}> = ({
    job,
    run,
    partialFailures = [],
    getTargetDisplayName,
    getFormatDisplayName,
}) => {
    const isError = job.finalStatus === SchedulerJobStatus.ERROR;
    const isPartialFailure =
        job.task === 'handleScheduledDelivery' &&
        job.finalStatus === SchedulerJobStatus.COMPLETED &&
        partialFailures.length > 0;
    // A delivery where every chart failed is an error that still lists them
    const hasFailureList =
        isPartialFailure ||
        (isError &&
            job.task === 'handleScheduledDelivery' &&
            partialFailures.length > 0);
    const hasDetails = isError || isPartialFailure;

    // Determine status icon
    const statusIcon = isPartialFailure ? (
        <MantineIcon icon={IconAlertTriangleFilled} color="orange.6" />
    ) : (
        getLogStatusIconWithoutTooltip(job.finalStatus)
    );

    // Determine status message: charts/dashboard-sql-charts and app queries are
    // both "content" failures (a delivery only ever produces one kind at a time)
    const contentFailures = partialFailures.filter(
        (f) =>
            f.type === PartialFailureType.DASHBOARD_CHART ||
            f.type === PartialFailureType.DASHBOARD_SQL_CHART ||
            f.type === PartialFailureType.DASHBOARD_COMPOSER_CHART ||
            f.type === PartialFailureType.APP_QUERY ||
            f.type === PartialFailureType.APP_QUERY_MISSING,
    );
    const missingTargetsCount = partialFailures.filter(
        (f) => f.type === PartialFailureType.MISSING_TARGETS,
    ).length;
    const hasMissingTargets = missingTargetsCount > 0;

    const getPartialFailureMessage = (): string => {
        const chartFailureCount = contentFailures.filter(
            (f) =>
                f.type === PartialFailureType.DASHBOARD_CHART ||
                f.type === PartialFailureType.DASHBOARD_SQL_CHART ||
                f.type === PartialFailureType.DASHBOARD_COMPOSER_CHART,
        ).length;
        const queryFailureCount = contentFailures.filter(
            (f) =>
                f.type === PartialFailureType.APP_QUERY ||
                f.type === PartialFailureType.APP_QUERY_MISSING,
        ).length;
        // Anything not counted above (AI_AUGMENTATION, APP_CAPTURE_OVERFLOW, …)
        // falls back to a generic "issue(s)" bucket so this never goes empty.
        const otherIssueCount =
            partialFailures.length -
            contentFailures.length -
            missingTargetsCount;

        const parts: string[] = [];
        if (chartFailureCount > 0) {
            parts.push(
                `${chartFailureCount} failing ${pluralize(
                    chartFailureCount,
                    'chart',
                )}`,
            );
        }
        if (queryFailureCount > 0) {
            parts.push(
                `${queryFailureCount} failing ${pluralize(
                    queryFailureCount,
                    'query',
                    'queries',
                )}`,
            );
        }
        if (hasMissingTargets) {
            parts.push('missing recipients');
        }
        if (otherIssueCount > 0) {
            parts.push(
                `${otherIssueCount} ${pluralize(otherIssueCount, 'issue')}`,
            );
        }
        return `Completed with ${parts.join(' and ')}`;
    };

    const statusMessage = getJobStatusMessage(
        job.finalStatus,
        isPartialFailure ? getPartialFailureMessage() : null,
    );

    // Subtitle: format for handleScheduledDelivery, target for others
    const subtitle =
        job.task === 'handleScheduledDelivery'
            ? run && (
                  <Text fz="xs" c="dimmed">
                      {`Generate ${getFormatDisplayName(run.format)}`}
                  </Text>
              )
            : job.target && (
                  <Text fz="xs" c="dimmed">
                      {getTargetDisplayName(job.target, job.targetType)}
                  </Text>
              );

    const mainContent = (
        <Group
            gap="md"
            wrap="nowrap"
            align={hasDetails ? 'flex-start' : undefined}
        >
            {statusIcon}
            <Stack gap={4} flex={1}>
                <Box>
                    <Text fz="sm" fw={500}>
                        {formatTaskName(job.task)}
                    </Text>
                    {subtitle}
                </Box>
                <Text fz="xs" c={statusMessage.color}>
                    {statusMessage.label}
                </Text>
            </Stack>
            <JobTimingInfo
                startedAt={job.startedAt}
                completedAt={job.completedAt}
                status={job.finalStatus}
            />
        </Group>
    );

    // Simple row for success case (no details below)
    if (!hasDetails) {
        return (
            <Box p="sm" className={classes.jobCard}>
                {mainContent}
            </Box>
        );
    }

    // Stack layout for error/partial failure cases (with details below)
    return (
        <Stack gap="sm" p="sm" className={classes.jobCard}>
            {mainContent}
            {isError && job.errorDetails && (
                <Code block c="red.9" bg="red.0" fz="11px">
                    {job.errorDetails}
                </Code>
            )}
            {hasFailureList && (
                <Stack gap="xs">
                    {partialFailures.map((failure, index) => {
                        return (
                            <PartialFailureText
                                key={getPartialFailureKey(failure, index)}
                                failure={failure}
                            />
                        );
                    })}
                </Stack>
            )}
        </Stack>
    );
};

// Component for job status summary header
const JobStatusSummaryHeader: FC<{
    completedCount: number;
    errorCount: number;
    totalCount: number;
    partialFailureCount: number;
    batchPartialFailureCount: number;
}> = ({
    completedCount,
    errorCount,
    totalCount,
    partialFailureCount,
    batchPartialFailureCount,
}) => {
    const allSuccessful =
        errorCount === 0 &&
        completedCount > 0 &&
        partialFailureCount === 0 &&
        batchPartialFailureCount === 0;
    const allFailed =
        completedCount === 0 &&
        errorCount > 0 &&
        batchPartialFailureCount === 0;
    const hasPartialIssues =
        errorCount > 0 ||
        partialFailureCount > 0 ||
        batchPartialFailureCount > 0;

    if (allSuccessful) {
        return (
            <>
                {getLogStatusIconWithoutTooltip(SchedulerJobStatus.COMPLETED)}
                <Text fz="sm" fw={600}>
                    {completedCount} {pluralize(completedCount, 'job')}{' '}
                    completed successfully
                </Text>
            </>
        );
    }

    if (allFailed) {
        return (
            <>
                {getLogStatusIconWithoutTooltip(SchedulerJobStatus.ERROR)}
                <Text fz="sm" fw={600}>
                    All jobs failed
                </Text>
            </>
        );
    }

    if (hasPartialIssues) {
        return (
            <>
                <MantineIcon icon={IconAlertTriangleFilled} color="orange.6" />
                <Text fz="sm" fw={600}>
                    {buildJobStatusSummary(
                        completedCount,
                        errorCount,
                        partialFailureCount,
                        batchPartialFailureCount,
                    )}
                </Text>
            </>
        );
    }

    return (
        <Text fz="sm" fw={600}>
            Jobs ({totalCount})
        </Text>
    );
};

// Picks the row for a job: batch delivery, superseded Google Sheets run, or
// any other job.
const JobRowForJob: FC<
    ComponentProps<typeof JobRow> & {
        getSlackChannelName: (channelId: string) => string | null;
    }
> = ({ getSlackChannelName, ...props }) => {
    if (props.job.batchResult) {
        return (
            <BatchJobRow
                job={props.job}
                getSlackChannelName={getSlackChannelName}
            />
        );
    }
    if (props.job.superseded) {
        return (
            <SupersededJobRow
                job={props.job}
                getTargetDisplayName={props.getTargetDisplayName}
            />
        );
    }
    return <JobRow {...props} />;
};

const BatchJobRow: FC<{
    job: JobSummary;
    getSlackChannelName: (channelId: string) => string | null;
}> = ({ job, getSlackChannelName }) => {
    const { batchResult } = job;
    if (!batchResult) return null;

    const isPartialFailure =
        batchResult.failed > 0 && batchResult.succeeded > 0;
    const isTotalFailure =
        batchResult.succeeded === 0 && batchResult.failed > 0;

    const getStatusIcon = () => {
        if (isTotalFailure) {
            return getLogStatusIconWithoutTooltip(SchedulerJobStatus.ERROR);
        }
        if (isPartialFailure) {
            return (
                <MantineIcon icon={IconAlertTriangleFilled} color="orange.6" />
            );
        }
        return getLogStatusIconWithoutTooltip(SchedulerJobStatus.COMPLETED);
    };

    const getStatusColor = () => {
        if (isTotalFailure) return 'red.7';
        if (isPartialFailure) return 'orange.7';
        return 'green.7';
    };

    const getTargetName = (target: string): string => {
        if (batchResult.type === 'slack') {
            return getSlackChannelName(target) || target;
        }
        return target;
    };

    return (
        <Stack gap="sm" p="sm" className={classes.jobCard}>
            <Group gap="md" wrap="nowrap" align="flex-start">
                {getStatusIcon()}
                <Stack gap={4} flex={1}>
                    <Text fz="sm" fw={500}>
                        {formatTaskName(job.task, batchResult.total)}
                    </Text>
                    <Text fz="xs" c={getStatusColor()}>
                        {batchResult.succeeded}/{batchResult.total} delivered
                        successfully
                    </Text>
                </Stack>
                <JobTimingInfo
                    startedAt={job.startedAt}
                    completedAt={job.completedAt}
                    status={job.finalStatus}
                />
            </Group>

            {batchResult.failed > 0 && (
                <Stack gap={4} ml={28}>
                    {batchResult.results
                        .filter((r) => !r.success)
                        .map((r) => (
                            <Group key={r.targetUuid || r.target} gap="xs">
                                <MantineIcon
                                    icon={IconX}
                                    size="sm"
                                    color="red.6"
                                />
                                <Text fz="xs" c="dimmed">
                                    {getTargetName(r.target)}
                                </Text>
                                {r.error && (
                                    <Code block c="red.9" bg="red.0" fz="11px">
                                        {r.error}
                                    </Code>
                                )}
                            </Group>
                        ))}
                </Stack>
            )}
        </Stack>
    );
};

const RunDetailsModal: FC<RunDetailsModalProps> = ({
    opened,
    onClose,
    onBack,
    run,
    childLogs,
    isLoading,
    getSlackChannelName,
}) => {
    // Helper to format SchedulerFormat enum
    const getFormatDisplayName = (format: SchedulerFormat): string => {
        switch (format) {
            case SchedulerFormat.CSV:
                return 'CSV';
            case SchedulerFormat.XLSX:
                return 'Excel';
            case SchedulerFormat.IMAGE:
                return 'Image';
            case SchedulerFormat.GSHEETS:
                return 'Google Sheets';
            case SchedulerFormat.PDF:
                return 'PDF';
            default:
                return format;
        }
    };

    // Helper to get friendly target name
    const getTargetDisplayName = (
        target: string | null,
        targetType: SchedulerRunLog['targetType'],
    ): string | null => {
        if (!target) return null;

        // For Slack, try to map ID to channel name
        if (targetType === 'slack') {
            return getSlackChannelName(target) || target;
        }

        // For other types, return as-is
        return target;
    };

    // Group logs by jobId and extract start/end times
    const jobSummaries = useMemo<JobSummary[]>(() => {
        if (!childLogs) return [];

        // Group by jobId
        const jobsMap = new Map<string, SchedulerRunLog[]>();
        childLogs.forEach((log) => {
            if (!jobsMap.has(log.jobId)) {
                jobsMap.set(log.jobId, []);
            }
            jobsMap.get(log.jobId)!.push(log);
        });

        // Create summary for each job
        return Array.from(jobsMap.entries())
            .map(([jobId, logs]): JobSummary => {
                // Find started event
                const startedLog = logs.find(
                    (log) => log.status === SchedulerJobStatus.STARTED,
                );

                // Final status: the last attempt's, not an earlier retry's
                const completedLog = getLatestTerminalLog(logs);

                // Get target info from started log (or first log with target, or first log)
                const logWithTarget =
                    startedLog ||
                    logs.find((log) => log.target !== null) ||
                    logs[0];

                // Extract batchResult from completed log details if present
                const batchResult =
                    (completedLog?.details
                        ?.batchResult as BatchDeliveryResult) ?? null;

                return {
                    jobId,
                    task: logWithTarget.task,
                    targetType: logWithTarget.targetType,
                    target: logWithTarget.target,
                    startedAt: startedLog
                        ? new Date(startedLog.createdAt)
                        : null,
                    completedAt: completedLog
                        ? new Date(completedLog.createdAt)
                        : null,
                    finalStatus: completedLog
                        ? completedLog.status
                        : logWithTarget.status,
                    errorDetails:
                        completedLog?.status === SchedulerJobStatus.ERROR
                            ? (completedLog.details?.error as string) || null
                            : null,
                    batchResult,
                    superseded:
                        completedLog?.status === SchedulerJobStatus.ERROR &&
                        completedLog.details?.superseded === true,
                };
            })
            .sort((a, b) => {
                // Sort by start time, or createdAt if no start time
                const aTime = a.startedAt ? a.startedAt.getTime() : 0;
                const bTime = b.startedAt ? b.startedAt.getTime() : 0;
                return aTime - bTime;
            });
    }, [childLogs]);

    // Calculate job status summary based on jobSummaries
    const jobStatusSummary = useMemo(() => {
        // Count batch jobs with partial delivery failures separately
        const batchPartialFailureCount = jobSummaries.filter(
            (job) =>
                job.batchResult &&
                job.batchResult.failed > 0 &&
                job.batchResult.succeeded > 0,
        ).length;

        // Count fully completed jobs (excluding batch partial failures and batch total failures)
        const completedCount = jobSummaries.filter(
            (job) =>
                job.finalStatus === SchedulerJobStatus.COMPLETED &&
                !(job.batchResult && job.batchResult.failed > 0),
        ).length;

        // Count failed jobs (including batch jobs where all targets failed)
        const errorCount = jobSummaries.filter(
            (job) =>
                (job.finalStatus === SchedulerJobStatus.ERROR &&
                    !job.superseded) ||
                (job.batchResult &&
                    job.batchResult.succeeded === 0 &&
                    job.batchResult.failed > 0),
        ).length;

        return {
            completedCount,
            errorCount,
            totalCount: jobSummaries.length,
            batchPartialFailureCount,
        };
    }, [jobSummaries]);

    // Extract partial failures from the parent job's completed log details
    const partialFailures = useMemo<PartialFailure[]>(() => {
        if (!childLogs) return [];

        // The parent job's final log (handleScheduledDelivery task)
        const parentCompletedLog = getLatestTerminalLog(
            childLogs.filter(
                (log) => log.isParent && log.task === 'handleScheduledDelivery',
            ),
        );

        if (!parentCompletedLog?.details?.partialFailures) return [];

        return parentCompletedLog.details.partialFailures as PartialFailure[];
    }, [childLogs]);

    if (!run) return null;

    return (
        <MantineModal
            opened={opened}
            onClose={onClose}
            title={run.schedulerName}
            size="lg"
            icon={getSchedulerIconRaw(run)}
            cancelLabel={false}
            leftActions={
                onBack ? (
                    <Button
                        onClick={onBack}
                        variant="subtle"
                        leftSection={<MantineIcon icon={IconChevronLeft} />}
                    >
                        Back
                    </Button>
                ) : undefined
            }
        >
            <Stack gap="lg">
                {/* Run metadata */}
                <Stack gap="xs">
                    <Group gap="xl">
                        <Box>
                            <Group gap={4}>
                                <MantineIcon
                                    icon={
                                        resourcePresentation[run.resourceType]
                                            .icon
                                    }
                                    size="sm"
                                    color="dimmed"
                                />
                                <Text fz="xs" c="dimmed">
                                    {
                                        resourcePresentation[run.resourceType]
                                            .label
                                    }
                                </Text>
                            </Group>
                            <Text fz="sm" fw={500}>
                                {run.resourceName}
                            </Text>
                        </Box>
                        <Box>
                            <Text fz="xs" c="dimmed">
                                Created by
                            </Text>
                            <Text fz="sm" fw={500}>
                                {run.createdByUserName}
                            </Text>
                        </Box>
                    </Group>
                    <Group gap="xl">
                        <Box>
                            <Text fz="xs" c="dimmed">
                                Scheduled
                            </Text>
                            <Text fz="sm" fw={500}>
                                {formatTime(run.scheduledTime)}
                            </Text>
                        </Box>
                        <Box>
                            <Text fz="xs" c="dimmed">
                                Started
                            </Text>
                            <Text fz="sm" fw={500}>
                                {formatTime(run.createdAt)}
                            </Text>
                        </Box>
                    </Group>
                </Stack>

                <Divider />

                {/* Jobs */}
                <Box>
                    <Group gap="xs" mb="md">
                        <JobStatusSummaryHeader
                            completedCount={jobStatusSummary.completedCount}
                            errorCount={jobStatusSummary.errorCount}
                            totalCount={jobStatusSummary.totalCount}
                            partialFailureCount={partialFailures.length}
                            batchPartialFailureCount={
                                jobStatusSummary.batchPartialFailureCount
                            }
                        />
                    </Group>
                    {isLoading ? (
                        <Center p="xl">
                            <Loader size="md" />
                        </Center>
                    ) : jobSummaries.length > 0 ? (
                        <Stack gap="xs">
                            {jobSummaries.map((job) => (
                                <JobRowForJob
                                    key={job.jobId}
                                    job={job}
                                    run={run}
                                    partialFailures={partialFailures}
                                    getSlackChannelName={getSlackChannelName}
                                    getTargetDisplayName={getTargetDisplayName}
                                    getFormatDisplayName={getFormatDisplayName}
                                />
                            ))}
                        </Stack>
                    ) : (
                        <Text fz="sm" c="dimmed">
                            No jobs found
                        </Text>
                    )}
                </Box>
            </Stack>
        </MantineModal>
    );
};

export default RunDetailsModal;
