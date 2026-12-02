import {
    Anchor,
    Button,
    Group,
    Loader,
    Skeleton,
    Stack,
    Text,
} from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import MantineIcon from '../common/MantineIcon';
import { type CompileStatus } from './compileStatus';

dayjs.extend(relativeTime);

const CompileProblem: FC<{
    title: string;
    message: string | null;
    verbatim?: boolean;
    action?: ReactNode;
}> = ({ title, message, verbatim = false, action }) => (
    <Stack gap={2} miw={0} role="alert">
        <Text size="xs" c="red" fw={600}>
            {title}
            {action ? <> · {action}</> : null}
        </Text>
        {message ? (
            <Text
                size="xs"
                ff={verbatim ? 'monospace' : undefined}
                c="dimmed"
                lineClamp={2}
                title={message}
            >
                {message}
            </Text>
        ) : null}
    </Stack>
);

const CompileStatusText: FC<{
    status: CompileStatus;
    projectUuid: string;
    startError: string | null;
}> = ({ status, projectUuid, startError }) => {
    const { setIsJobsDrawerOpen } = useActiveJob();
    const quiet = (children: ReactNode) => (
        <Text size="xs" c="dimmed" fs="italic" truncate>
            {children}
        </Text>
    );

    if (startError !== null && status.kind !== 'running') {
        return (
            <CompileProblem
                title="Couldn't start the compile"
                message={startError}
            />
        );
    }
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
                <CompileProblem
                    title="Compile failed"
                    message={status.error}
                    verbatim
                    action={
                        <Anchor
                            component="button"
                            type="button"
                            inherit
                            onClick={() => setIsJobsDrawerOpen(true)}
                        >
                            View log
                        </Anchor>
                    }
                />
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
    startError?: string | null;
}> = ({
    status,
    projectUuid,
    onCompile,
    isStarting,
    disabled,
    startError = null,
}) => (
    <>
        <CompileStatusText
            status={status}
            projectUuid={projectUuid}
            startError={isStarting ? null : startError}
        />
        <Button
            flex="none"
            variant="default"
            size="xs"
            leftSection={<MantineIcon icon={IconRefresh} />}
            loading={isStarting}
            disabled={disabled || status.kind === 'running'}
            onClick={onCompile}
        >
            {startError !== null && !isStarting ? 'Try again' : 'Compile all'}
        </Button>
    </>
);
