import {
    assertUnreachable,
    isAppScheduler,
    isChartScheduler,
    isDashboardScheduler,
    isSqlChartScheduler,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerResourceType,
    SchedulerRunStatus,
    type SchedulerAndTargets,
    type SchedulerRun,
    type SchedulerWithLogs,
} from '@lightdash/common';
import {
    IconAlertCircle,
    IconAlertTriangleFilled,
    IconCheck,
    IconCircleCheckFilled,
    IconClock,
    IconClockFilled,
    IconCsv,
    IconFileTypePdf,
    IconFileTypeXls,
    IconPhoto,
    IconProgress,
    IconRun,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { GSheetsIconFilled } from '../../components/common/GSheetsIcon';
import MantineIcon from '../common/MantineIcon';
import { ContentIcon } from '../common/ResourceIcon';

export type SchedulerItem = SchedulerAndTargets & {
    latestRun?: SchedulerRun | null;
};
export type Log = SchedulerWithLogs['logs'][number];

// Type that works for both SchedulerLog and SchedulerRunLog
export type LogForIcon = {
    status: SchedulerJobStatus;
    details?: { error?: string; [key: string]: unknown } | null;
};

export type SchedulerColumnName =
    | 'name'
    | 'destinations'
    | 'frequency'
    | 'lastDelivery'
    | 'actions'
    | 'jobs'
    | 'deliveryScheduled'
    | 'deliveryStarted'
    | 'status';

export const getSchedulerIconRaw = (item: { format: SchedulerFormat }) => {
    switch (item.format) {
        case SchedulerFormat.CSV:
            return IconCsv;
        case SchedulerFormat.XLSX:
            return IconFileTypeXls;
        case SchedulerFormat.IMAGE:
            return IconPhoto;
        case SchedulerFormat.GSHEETS:
            return GSheetsIconFilled;
        case SchedulerFormat.PDF:
            return IconFileTypePdf;
        default:
            return assertUnreachable(
                item.format,
                'Resource type not supported',
            );
    }
};

export const getSchedulerIcon = (item: { format: SchedulerFormat }) => {
    switch (item.format) {
        case SchedulerFormat.CSV:
            return (
                <ContentIcon
                    icon={getSchedulerIconRaw(item)}
                    color="indigo.6"
                />
            );
        case SchedulerFormat.XLSX:
            return (
                <ContentIcon
                    icon={getSchedulerIconRaw(item)}
                    color="indigo.6"
                />
            );
        case SchedulerFormat.IMAGE:
            return (
                <ContentIcon
                    icon={getSchedulerIconRaw(item)}
                    color="indigo.6"
                />
            );
        case SchedulerFormat.GSHEETS:
            return (
                <ContentIcon icon={getSchedulerIconRaw(item)} color="green" />
            );
        case SchedulerFormat.PDF:
            return (
                <ContentIcon icon={getSchedulerIconRaw(item)} color="red.6" />
            );
        default:
            return assertUnreachable(
                item.format,
                'Resource type not supported',
            );
    }
};

export const getLogStatusIconWithoutTooltip = (status: SchedulerJobStatus) => {
    switch (status) {
        case SchedulerJobStatus.SCHEDULED:
            return <MantineIcon icon={IconClockFilled} color="blue.3" />;
        case SchedulerJobStatus.STARTED:
            return <MantineIcon icon={IconProgress} color="yellow.6" />;
        case SchedulerJobStatus.COMPLETED:
            return <MantineIcon icon={IconCircleCheckFilled} color="green.6" />;
        case SchedulerJobStatus.ERROR:
            return <MantineIcon icon={IconAlertTriangleFilled} color="red.6" />;
        default:
            return assertUnreachable(status, 'Resource type not supported');
    }
};

export const getJobStatusMessage = (
    status: SchedulerJobStatus,
    partialFailureMessage: string | null,
) => {
    switch (status) {
        case SchedulerJobStatus.SCHEDULED:
            return { label: 'Scheduled', color: 'dimmed' };
        case SchedulerJobStatus.STARTED:
            return { label: 'Running', color: 'dimmed' };
        case SchedulerJobStatus.ERROR:
            return { label: 'Job failed', color: 'red.7' };
        case SchedulerJobStatus.COMPLETED:
            return partialFailureMessage
                ? { label: partialFailureMessage, color: 'orange.7' }
                : { label: 'Completed successfully', color: 'green.7' };
        default:
            return assertUnreachable(status, 'Unknown scheduler job status');
    }
};

export const getRunStatusConfig = (status: SchedulerRunStatus) => {
    switch (status) {
        case SchedulerRunStatus.COMPLETED:
            return { color: 'green', icon: IconCheck, label: 'Completed' };
        case SchedulerRunStatus.PARTIAL_FAILURE:
            return {
                color: 'yellow',
                icon: IconAlertCircle,
                label: 'Partial failure',
            };
        case SchedulerRunStatus.FAILED:
            return { color: 'red', icon: IconAlertCircle, label: 'Failed' };
        case SchedulerRunStatus.RUNNING:
            return { color: 'blue', icon: IconRun, label: 'Running' };
        case SchedulerRunStatus.SCHEDULED:
            return { color: 'gray', icon: IconClock, label: 'Scheduled' };
        default:
            return assertUnreachable(status, 'Unknown scheduler run status');
    }
};

export const getSchedulerLink = (
    item: SchedulerItem | SchedulerRun,
    fallbackProjectUuid?: string | null,
) => {
    // Use item's projectUuid if available (only on SchedulerItem), otherwise fall back to the provided one
    const projectUuid =
        ('projectUuid' in item ? item.projectUuid : undefined) ??
        fallbackProjectUuid ??
        '';

    const paramName =
        'thresholds' in item && item.thresholds && item.thresholds.length > 0
            ? 'threshold_uuid'
            : 'scheduler_uuid';

    const syncParam =
        item.format === SchedulerFormat.GSHEETS ? `&isSync=true` : ``;

    // Handle SchedulerRun (uses resourceType/resourceUuid)
    if ('resourceType' in item) {
        let resourcePath: string;
        switch (item.resourceType) {
            case SchedulerResourceType.CHART:
                resourcePath = `/projects/${projectUuid}/saved/${item.resourceUuid}/view`;
                break;
            case SchedulerResourceType.SQL_CHART:
                resourcePath = `/projects/${projectUuid}/sql-runner/${item.resourceUuid}`;
                break;
            case SchedulerResourceType.DASHBOARD:
                resourcePath = `/projects/${projectUuid}/dashboards/${item.resourceUuid}/view`;
                break;
            case SchedulerResourceType.APP:
                resourcePath = `/projects/${projectUuid}/apps/${item.resourceUuid}/view`;
                break;
            default:
                assertUnreachable(
                    item.resourceType,
                    'Unknown scheduler resource type',
                );
        }

        return `${resourcePath}?${paramName}=${item.schedulerUuid}${syncParam}`;
    }

    // Handle SchedulerItem. Dispatch on the resource type guards rather than
    // truthiness of a uuid field, so a new scheduler resource type fails to
    // compile here instead of silently falling through to the dashboard URL.
    if (isChartScheduler(item)) {
        return `/projects/${projectUuid}/saved/${item.savedChartUuid}/view/?${paramName}=${item.schedulerUuid}${syncParam}`;
    }
    if (isSqlChartScheduler(item)) {
        return `/projects/${projectUuid}/sql-runner/${item.savedSqlUuid}?${paramName}=${item.schedulerUuid}${syncParam}`;
    }
    if (isAppScheduler(item)) {
        return `/projects/${projectUuid}/apps/${item.appUuid}/view?${paramName}=${item.schedulerUuid}${syncParam}`;
    }
    if (isDashboardScheduler(item)) {
        return `/projects/${projectUuid}/dashboards/${item.dashboardUuid}/view/?${paramName}=${item.schedulerUuid}`;
    }
    return assertUnreachable(item, 'Unknown scheduler resource type');
};

export const getItemLink = (
    item: SchedulerItem,
    fallbackProjectUuid?: string | null,
) => {
    // Use item's projectUuid if available, otherwise fall back to the provided one
    const projectUuid = item.projectUuid ?? fallbackProjectUuid ?? '';

    if (isChartScheduler(item)) {
        return `/projects/${projectUuid}/saved/${item.savedChartUuid}/view`;
    }
    if (isSqlChartScheduler(item)) {
        return `/projects/${projectUuid}/sql-runner/${item.savedSqlUuid}`;
    }
    if (isAppScheduler(item)) {
        return `/projects/${projectUuid}/apps/${item.appUuid}/view`;
    }
    if (isDashboardScheduler(item)) {
        return `/projects/${projectUuid}/dashboards/${item.dashboardUuid}/view`;
    }
    return assertUnreachable(item, 'Unknown scheduler resource type');
};

export const formatTime = (date: Date) =>
    dayjs(date).format('YYYY/MM/DD hh:mm A');

export const formatTaskName = (task: string, targetCount?: number): string => {
    const taskLower = task.toLowerCase();
    if (taskLower.includes('slackbatch')) {
        return targetCount
            ? `Slack (${targetCount} ${
                  targetCount === 1 ? 'target' : 'targets'
              })`
            : 'Slack Notifications';
    }
    if (taskLower.includes('emailbatch')) {
        return targetCount
            ? `Email (${targetCount} ${
                  targetCount === 1 ? 'target' : 'targets'
              })`
            : 'Email Notifications';
    }
    if (taskLower.includes('msteamsbatch')) {
        return targetCount
            ? `MS Teams (${targetCount} ${
                  targetCount === 1 ? 'target' : 'targets'
              })`
            : 'MS Teams Notifications';
    }
    if (taskLower.includes('googlechatbatch')) {
        return targetCount
            ? `Google Chat (${targetCount} ${
                  targetCount === 1 ? 'target' : 'targets'
              })`
            : 'Google Chat Notifications';
    }

    // Convert camelCase to Title Case with spaces
    // e.g., "sendSlackNotification" → "Send Slack Notification"
    return task
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, (str) => str.toUpperCase())
        .trim();
};
