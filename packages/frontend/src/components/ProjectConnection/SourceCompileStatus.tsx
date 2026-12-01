import {
    Anchor,
    Button,
    ColorSwatch,
    Group,
    Loader,
    Skeleton,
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

const Dot: FC<{ color: string }> = ({ color }) => (
    <ColorSwatch color={color} size={8} withShadow={false} />
);

const CompileStatusText: FC<{
    status: CompileStatus;
    projectUuid: string;
}> = ({ status, projectUuid }) => {
    const { setIsJobsDrawerOpen } = useActiveJob();
    const line = (dot: ReactNode, children: ReactNode) => (
        <Group gap={8} wrap="nowrap" miw={0}>
            {dot}
            <Text size="xs" truncate>
                {children}
            </Text>
        </Group>
    );

    switch (status.kind) {
        case 'loading':
            return (
                <Skeleton
                    h={10}
                    w={200}
                    radius="sm"
                    aria-label="Loading compile status"
                />
            );
        case 'none':
            return (
                <Text size="xs" c="dimmed">
                    Not compiled yet
                </Text>
            );
        case 'running':
            return line(
                <Loader size={10} color="blue" />,
                <>
                    Compiling
                    {status.step &&
                    status.step.toLowerCase() !== 'compiling' ? (
                        <Text span c="dimmed" inherit>
                            {' · '}
                            {status.step}
                        </Text>
                    ) : null}
                </>,
            );
        case 'failed':
            return line(
                <Dot color="var(--mantine-color-red-6)" />,
                <>
                    <Text span c="red" inherit>
                        Compile failed{status.error ? `: ${status.error}` : '.'}
                    </Text>{' '}
                    <Anchor
                        component="button"
                        type="button"
                        inherit
                        onClick={() => setIsJobsDrawerOpen(true)}
                    >
                        View log
                    </Anchor>
                </>,
            );
        case 'compiled': {
            const when = status.at
                ? `Compiled ${dayjs(status.at).fromNow()}`
                : 'Compiled just now';
            const hasErrors = status.errorTableCount > 0;
            return line(
                <Dot
                    color={
                        hasErrors
                            ? 'var(--mantine-color-orange-6)'
                            : 'var(--mantine-color-green-6)'
                    }
                />,
                <>
                    {when} · {status.tableCount} tables
                    {hasErrors ? (
                        <>
                            {' · '}
                            <Anchor
                                component={Link}
                                to={`/generalSettings/projectManagement/${projectUuid}/validator`}
                                inherit
                            >
                                {status.errorTableCount} with errors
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
