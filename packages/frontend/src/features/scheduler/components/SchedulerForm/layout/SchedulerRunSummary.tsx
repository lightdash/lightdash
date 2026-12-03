import {
    getHumanReadableCronExpression,
    type SchedulerAndTargets,
} from '@lightdash/common';
import { Badge, Group, Paper, Stack, Text } from '@mantine/core';
import {
    IconClock,
    IconCalendarTime,
    IconCalendarClock,
    type Icon,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useMemo, type FC } from 'react';
import MantineIcon from '../../../../../components/common/MantineIcon';
import { getRunStatusConfig } from '../../../../../components/SchedulersView/SchedulersViewUtils';
import { getNextRuns } from './nextRuns';
import classes from './SchedulerDeliveryModal.module.css';
dayjs.extend(relativeTime);
export const DetailPill: FC<{
    icon?: Icon;
    dot?: 'active' | 'paused';
    label: string;
}> = ({ icon, dot, label }) => (
    <Paper radius="xl" px="xs" py={2}>
        <Group gap={6} wrap="nowrap">
            {dot && (
                <span
                    className={`${classes.badgeDot} ${
                        dot === 'active'
                            ? classes.statusDotActive
                            : classes.statusDotPaused
                    }`}
                />
            )}
            {icon && <MantineIcon icon={icon} size="sm" color="dimmed" />}
            <Text size="xs" truncate maw={220}>
                {label}
            </Text>
        </Group>
    </Paper>
);

export const SchedulerRunSummary: FC<{
    scheduler: SchedulerAndTargets;
    projectTimezone: string;
}> = ({ scheduler, projectTimezone }) => {
    const runStatus = scheduler.latestRun
        ? getRunStatusConfig(scheduler.latestRun.runStatus)
        : null;
    const nextRuns = useMemo(
        () =>
            scheduler.enabled
                ? getNextRuns(
                      scheduler.cron,
                      scheduler.timezone || projectTimezone,
                  )
                : [],
        [
            scheduler.enabled,
            scheduler.cron,
            scheduler.timezone,
            projectTimezone,
        ],
    );

    return (
        <>
            <Group gap="sm" wrap="nowrap" align="flex-start">
                <MantineIcon icon={IconClock} size="md" color="ldGray.5" />
                <Stack gap={4}>
                    <span className={classes.detailMetaLabel}>Runs</span>
                    <Text size="sm">
                        {getHumanReadableCronExpression(
                            scheduler.cron,
                            scheduler.timezone || projectTimezone,
                        )}
                    </Text>
                </Stack>
            </Group>

            {nextRuns.length > 0 && (
                <Group gap="sm" wrap="nowrap" align="flex-start">
                    <MantineIcon
                        icon={IconCalendarTime}
                        size="md"
                        color="ldGray.5"
                    />
                    <Stack gap={4}>
                        <span className={classes.detailMetaLabel}>
                            Next runs
                        </span>
                        <Stack gap={2}>
                            {nextRuns.map((run) => (
                                <Group key={run.label} gap="xs">
                                    <Text size="sm">{run.label}</Text>
                                    <Text size="xs" c="dimmed">
                                        {run.relative}
                                    </Text>
                                </Group>
                            ))}
                        </Stack>
                    </Stack>
                </Group>
            )}

            <Group gap="sm" wrap="nowrap" align="flex-start">
                <MantineIcon
                    icon={IconCalendarClock}
                    size="md"
                    color="ldGray.5"
                />
                <Stack gap={4}>
                    <span className={classes.detailMetaLabel}>Last run</span>
                    {scheduler.latestRun && runStatus ? (
                        <Group gap="xs">
                            <Text size="sm">
                                {dayjs(
                                    scheduler.latestRun.scheduledTime,
                                ).fromNow()}
                            </Text>
                            <Badge
                                size="sm"
                                color={runStatus.color}
                                leftSection={
                                    <MantineIcon
                                        icon={runStatus.icon}
                                        size={10}
                                    />
                                }
                            >
                                {runStatus.label}
                            </Badge>
                        </Group>
                    ) : (
                        <Text size="sm" c="dimmed" fs="italic">
                            Not run yet
                        </Text>
                    )}
                </Stack>
            </Group>
        </>
    );
};
