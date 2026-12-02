import { Anchor, Button, Skeleton } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import MantineIcon from '../common/MantineIcon';
import { type CompileStatus } from './compileStatus';
import { Elapsed, StatusBand, type BandTone } from './StatusBand';
import { formatElapsed, useRunClock } from './useRunClock';

dayjs.extend(relativeTime);

const ErrorTablesLink: FC<{ projectUuid: string; count: number }> = ({
    projectUuid,
    count,
}) => (
    <Anchor
        component={Link}
        to={`/generalSettings/projectManagement/${projectUuid}/validator`}
        inherit
        c="orange"
    >
        {count} {count === 1 ? 'table' : 'tables'} with errors
    </Anchor>
);

const tablesLabel = (count: number) =>
    `${count} ${count === 1 ? 'table' : 'tables'}`;

const sourcesLabel = (count: number) =>
    `${count} ${count === 1 ? 'source' : 'sources'}`;

export const CompileSummary: FC<{
    status: CompileStatus;
    projectUuid: string;
    sourceCount: number;
    onCompile: () => void;
    isStarting: boolean;
    disabled: boolean;
    startError?: string | null;
}> = ({
    status,
    projectUuid,
    sourceCount,
    onCompile,
    isStarting,
    disabled,
    startError = null,
}) => {
    const { setIsJobsDrawerOpen } = useActiveJob();
    const { elapsed, justFinished } = useRunClock({
        running: status.kind === 'running',
        startedAt:
            status.kind === 'running'
                ? (status.startedAt?.getTime() ?? null)
                : null,
        succeeded: status.kind === 'compiled',
    });
    const shownStartError =
        !isStarting && status.kind !== 'running' ? startError : null;

    let tone: BandTone = 'idle';
    let title: ReactNode = null;
    let detail: ReactNode = null;

    if (shownStartError !== null) {
        tone = 'failed';
        title = "Couldn't start the compile";
        detail = shownStartError;
    } else {
        switch (status.kind) {
            case 'loading':
                title = (
                    <Skeleton
                        h={10}
                        w={160}
                        radius="sm"
                        aria-label="Loading compile status"
                    />
                );
                break;
            case 'none':
                title = 'Not compiled yet';
                break;
            case 'running':
                tone = 'running';
                title = (
                    <>
                        Compiling {sourcesLabel(sourceCount)}
                        <Elapsed seconds={elapsed} />
                    </>
                );
                break;
            case 'failed':
                tone = 'failed';
                title = (
                    <>
                        Couldn't compile ·{' '}
                        <Anchor
                            component="button"
                            type="button"
                            inherit
                            onClick={() => setIsJobsDrawerOpen(true)}
                        >
                            View log
                        </Anchor>
                    </>
                );
                break;
            case 'compiled': {
                const tables = tablesLabel(status.tableCount);
                const errors =
                    status.errorTableCount > 0 ? (
                        <ErrorTablesLink
                            projectUuid={projectUuid}
                            count={status.errorTableCount}
                        />
                    ) : null;
                if (justFinished) {
                    tone = 'done';
                    title = `Compiled ${tables}${
                        elapsed !== null ? ` in ${formatElapsed(elapsed)}` : ''
                    }`;
                    detail = errors;
                } else {
                    title = `Compiled ${tables} ${
                        status.at ? dayjs(status.at).fromNow() : 'just now'
                    }`;
                    detail = errors;
                }
                break;
            }
        }
    }

    return (
        <StatusBand
            tone={tone}
            title={title}
            detail={detail}
            action={
                <Button
                    flex="none"
                    variant="default"
                    size="xs"
                    leftSection={<MantineIcon icon={IconRefresh} />}
                    loading={isStarting}
                    disabled={disabled || status.kind === 'running'}
                    onClick={onCompile}
                >
                    {tone === 'failed' ? 'Try again' : 'Compile all'}
                </Button>
            }
        />
    );
};
