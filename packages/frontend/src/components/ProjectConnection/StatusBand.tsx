import { Loader, Text } from '@mantine/core';
import { IconAlertTriangleFilled } from '@tabler/icons-react';
import { type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './StatusBand.module.css';
import { formatElapsed } from './useRunClock';

export type BandTone = 'idle' | 'running' | 'done' | 'warning' | 'failed';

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

const toneIcon = (tone: BandTone): ReactNode => {
    switch (tone) {
        case 'running':
            return <Loader size={14} color="blue" />;
        case 'done':
            return <DrawnCheck />;
        case 'warning':
            return (
                <MantineIcon
                    icon={IconAlertTriangleFilled}
                    size={18}
                    color="yellow.7"
                />
            );
        case 'failed':
            return <Cross />;
        default:
            return null;
    }
};

export const Elapsed: FC<{ seconds: number | null }> = ({ seconds }) =>
    seconds === null ? null : (
        <span className={classes.elapsed}>
            {' · '}
            {formatElapsed(seconds)}
        </span>
    );

export const StatusBand: FC<{
    tone: BandTone;
    title: ReactNode;
    detail?: ReactNode;
    action?: ReactNode;
}> = ({ tone, title, detail, action }) => {
    const icon = toneIcon(tone);
    return (
        <div className={classes.band} data-tone={tone}>
            {icon ? <span className={classes.icon}>{icon}</span> : null}
            <div
                className={classes.text}
                role={
                    tone === 'failed' || tone === 'warning' ? 'alert' : 'status'
                }
            >
                <Text component="div" size="sm" truncate>
                    {title}
                </Text>
                {detail ? (
                    <Text
                        component="div"
                        size="xs"
                        c="dimmed"
                        lineClamp={2}
                        title={typeof detail === 'string' ? detail : undefined}
                    >
                        {detail}
                    </Text>
                ) : null}
            </div>
            {tone === 'running' ? null : action}
        </div>
    );
};
