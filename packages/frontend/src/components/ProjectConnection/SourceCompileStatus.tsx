import { Anchor, Badge, Loader, Text, Tooltip } from '@mantine/core';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { type FC } from 'react';
import { Link } from 'react-router';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import { type CompileStatus } from './compileStatus';

dayjs.extend(relativeTime);

export const SourceCompileBadge: FC<{ status: CompileStatus }> = ({
    status,
}) => {
    switch (status.kind) {
        case 'none':
            return null;
        case 'running':
            return (
                <Badge
                    size="sm"
                    variant="light"
                    color="blue"
                    leftSection={<Loader size={10} color="blue" />}
                >
                    Compiling
                </Badge>
            );
        case 'failed':
            return (
                <Badge size="sm" variant="light" color="red">
                    Failed
                </Badge>
            );
        case 'compiled': {
            if (status.errorTableCount > 0) {
                return (
                    <Badge size="sm" variant="light" color="orange">
                        {status.errorTableCount} of {status.tableCount} tables
                        have errors
                    </Badge>
                );
            }
            const label = status.at
                ? `Compiled ${dayjs(status.at).fromNow()}`
                : 'Compiled just now';
            return (
                <Tooltip
                    label={`${status.tableCount} tables`}
                    disabled={status.tableCount === 0}
                >
                    <Badge size="sm" variant="light" color="green">
                        {label}
                    </Badge>
                </Tooltip>
            );
        }
    }
};

export const SourceCompileDetail: FC<{
    status: CompileStatus;
    projectUuid: string;
}> = ({ status, projectUuid }) => {
    const { setIsJobsDrawerOpen } = useActiveJob();
    if (status.kind === 'running' && status.step) {
        return (
            <Text size="xs" c="dimmed">
                {status.step}
            </Text>
        );
    }
    if (status.kind === 'failed') {
        return (
            <Text size="xs" c="red" lineClamp={2}>
                {status.error ?? 'The compile failed.'}{' '}
                <Anchor
                    component="button"
                    type="button"
                    inherit
                    onClick={() => setIsJobsDrawerOpen(true)}
                >
                    View log
                </Anchor>
            </Text>
        );
    }
    if (status.kind === 'compiled' && status.errorTableCount > 0) {
        return (
            <Anchor
                component={Link}
                to={`/generalSettings/projectManagement/${projectUuid}/validator`}
                size="xs"
            >
                View errors
            </Anchor>
        );
    }
    return null;
};
