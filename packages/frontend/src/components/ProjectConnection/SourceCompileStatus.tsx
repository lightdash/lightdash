import { Anchor, Button, Loader, Skeleton, Text } from '@mantine/core';
import { IconCheck, IconChevronRight, IconRefresh } from '@tabler/icons-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { Link } from 'react-router';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import MantineIcon from '../common/MantineIcon';
import { type CompileStatus, type CompileStep } from './compileStatus';
import classes from './SourceCompileStatus.module.css';

dayjs.extend(relativeTime);

const FINISHED_HOLD_MS = 4000;

type Tone = 'idle' | 'running' | 'done' | 'failed';

const formatElapsed = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const useCompileClock = (status: CompileStatus) => {
    const running = status.kind === 'running';
    const [now, setNow] = useState(() => Date.now());
    const [runStart, setRunStart] = useState<number | null>(null);
    const [previousKind, setPreviousKind] = useState(status.kind);
    const [justFinished, setJustFinished] = useState(false);

    const startedAt =
        status.kind === 'running'
            ? (status.startedAt?.getTime() ?? null)
            : null;
    if (startedAt !== null && startedAt !== runStart) {
        setRunStart(startedAt);
    }
    if (status.kind !== previousKind) {
        setPreviousKind(status.kind);
        setJustFinished(
            previousKind === 'running' && status.kind === 'compiled',
        );
    }

    useEffect(() => {
        if (!running) return undefined;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [running]);

    useEffect(() => {
        if (!justFinished) return undefined;
        const timer = setTimeout(
            () => setJustFinished(false),
            FINISHED_HOLD_MS,
        );
        return () => clearTimeout(timer);
    }, [justFinished]);

    const elapsed =
        runStart === null
            ? null
            : Math.max(0, Math.floor((now - runStart) / 1000));
    return { elapsed, justFinished };
};

const DrawnCheck: FC = () => (
    <svg
        className={classes.drawnCheck}
        width="18"
        height="18"
        viewBox="0 0 18 18"
        aria-hidden
    >
        <circle cx="9" cy="9" r="8.5" />
        <path d="M5.2 9.3l2.5 2.5 5.1-5.5" />
    </svg>
);

const Cross: FC = () => (
    <svg
        className={classes.cross}
        width="18"
        height="18"
        viewBox="0 0 18 18"
        aria-hidden
    >
        <circle cx="9" cy="9" r="8.5" />
        <path d="M6.2 6.2l5.6 5.6M11.8 6.2l-5.6 5.6" />
    </svg>
);

const StepTrail: FC<{ steps: CompileStep[] }> = ({ steps }) => (
    <span className={classes.steps}>
        {steps.map((step, index) => (
            <span key={step.label} className={classes.stepGroup}>
                {index > 0 ? (
                    <MantineIcon
                        icon={IconChevronRight}
                        size={12}
                        className={classes.stepDivider}
                    />
                ) : null}
                <span className={classes.step} data-state={step.state}>
                    {step.state === 'done' ? (
                        <MantineIcon icon={IconCheck} size={12} />
                    ) : (
                        <span className={classes.stepDot} />
                    )}
                    {step.label}
                </span>
            </span>
        ))}
    </span>
);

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
    const { elapsed, justFinished } = useCompileClock(status);
    const shownStartError =
        !isStarting && status.kind !== 'running' ? startError : null;

    let tone: Tone = 'idle';
    let icon: ReactNode = null;
    let title: ReactNode = null;
    let detail: ReactNode = null;
    let verbatimDetail = false;

    if (shownStartError !== null) {
        tone = 'failed';
        icon = <Cross />;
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
                icon = <Loader size={14} color="blue" />;
                title = (
                    <>
                        Compiling {sourcesLabel(sourceCount)}
                        {elapsed !== null ? (
                            <span className={classes.elapsed}>
                                {' · '}
                                {formatElapsed(elapsed)}
                            </span>
                        ) : null}
                    </>
                );
                detail =
                    status.steps.length > 1 ? (
                        <StepTrail steps={status.steps} />
                    ) : null;
                break;
            case 'failed':
                tone = 'failed';
                icon = <Cross />;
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
                detail = status.error;
                verbatimDetail = true;
                break;
            case 'compiled': {
                const errors =
                    status.errorTableCount > 0 ? (
                        <ErrorTablesLink
                            projectUuid={projectUuid}
                            count={status.errorTableCount}
                        />
                    ) : null;
                if (justFinished) {
                    tone = 'done';
                    icon = <DrawnCheck />;
                    title = `Compiled ${tablesLabel(status.tableCount)}${
                        elapsed !== null ? ` in ${formatElapsed(elapsed)}` : ''
                    }`;
                    detail = errors ?? 'No errors';
                } else {
                    title = status.at
                        ? `Compiled ${dayjs(status.at).fromNow()}`
                        : 'Compiled just now';
                    detail = errors ? (
                        <>
                            {tablesLabel(status.tableCount)} · {errors}
                        </>
                    ) : (
                        tablesLabel(status.tableCount)
                    );
                }
                break;
            }
        }
    }

    return (
        <div className={classes.band} data-tone={tone}>
            {tone === 'running' || tone === 'done' ? (
                <span className={classes.progress} aria-hidden>
                    <span />
                </span>
            ) : null}
            {icon ? <span className={classes.icon}>{icon}</span> : null}
            <div
                className={classes.text}
                role={tone === 'failed' ? 'alert' : 'status'}
            >
                <Text component="div" size="sm" fw={600} truncate>
                    {title}
                </Text>
                {detail ? (
                    <Text
                        component="div"
                        size="xs"
                        c="dimmed"
                        ff={verbatimDetail ? 'monospace' : undefined}
                        lineClamp={2}
                        title={typeof detail === 'string' ? detail : undefined}
                    >
                        {detail}
                    </Text>
                ) : null}
            </div>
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
        </div>
    );
};
