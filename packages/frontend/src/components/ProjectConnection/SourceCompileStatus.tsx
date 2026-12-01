import { Anchor, Button, Group, Loader, Skeleton, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import MantineIcon from '../common/MantineIcon';
import { type CompileStatus } from './compileStatus';

dayjs.extend(relativeTime);

const CompileStatusText: FC<{
    status: CompileStatus;
    projectUuid: string;
}> = ({ status, projectUuid }) => {
    const { setIsJobsDrawerOpen } = useActiveJob();
    const quiet = (children: ReactNode) => (
        <Text size="xs" c="dimmed" fs="italic" truncate>
            {children}
        </Text>
    );

    switch (status.kind) {
        case 'loading':
            return (
                <Skeleton
                    h={10}
                    w={160}
                    radius="sm"
                    aria-label="Loading compile status"
                />
            );
        case 'none':
            return quiet('Not compiled yet');
        case 'running':
            return (
                <Group gap={8} wrap="nowrap" miw={0}>
                    <Loader size={10} color="gray" />
                    {quiet(
                        status.step && status.step.toLowerCase() !== 'compiling'
                            ? `Compiling · ${status.step}`
                            : 'Compiling',
                    )}
                </Group>
            );
        case 'failed':
            return (
                <Text size="xs" c="red" truncate>
                    Compile failed{status.error ? `: ${status.error}` : '.'}{' '}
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
        case 'compiled': {
            const when = status.at
                ? `Compiled ${dayjs(status.at).fromNow()}`
                : 'Compiled just now';
            return quiet(
                <>
                    {when}
                    {status.errorTableCount > 0 ? (
                        <>
                            {' · '}
                            <Anchor
                                component={Link}
                                to={`/generalSettings/projectManagement/${projectUuid}/validator`}
                                inherit
                                c="orange"
                            >
                                {status.errorTableCount} tables with errors
                            </Anchor>
                        </>
                    ) : null}
                </>,
            );
        }
    }
};

export const CompileSummary: FC<{
    status: CompileStatus;
    projectUuid: string;
    onCompile: () => void;
    isStarting: boolean;
    disabled: boolean;
}> = ({ status, projectUuid, onCompile, isStarting, disabled }) => (
    <>
        <CompileStatusText status={status} projectUuid={projectUuid} />
        <Button
            variant="default"
            size="xs"
            leftSection={<MantineIcon icon={IconRefresh} />}
            loading={isStarting}
            disabled={disabled || status.kind === 'running'}
            onClick={onCompile}
        >
            Compile
        </Button>
    </>
);
