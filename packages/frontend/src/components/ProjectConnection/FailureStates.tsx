import { Alert, Anchor, Button, Group, Stack, Text } from '@mantine/core';
import {
    IconAlertCircle,
    IconAlertTriangle,
    IconRefresh,
} from '@tabler/icons-react';
import { type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './FailureStates.module.css';

export const RetryButton: FC<{ onRetry: () => void; retrying: boolean }> = ({
    onRetry,
    retrying,
}) => (
    <Button
        size="xs"
        variant="default"
        leftSection={<MantineIcon icon={IconRefresh} />}
        loading={retrying}
        onClick={onRetry}
    >
        Try again
    </Button>
);

export const ErrorAlert: FC<{
    title: string;
    tone?: 'error' | 'warning';
    message?: string | null;
    output?: string | null;
    children?: ReactNode;
    actions?: ReactNode;
    onClose?: () => void;
}> = ({
    title,
    tone = 'error',
    message,
    output,
    children,
    actions,
    onClose,
}) => (
    <Alert
        color={tone === 'error' ? 'red' : 'yellow'}
        variant="light"
        title={title}
        icon={
            <MantineIcon
                icon={tone === 'error' ? IconAlertCircle : IconAlertTriangle}
            />
        }
        withCloseButton={!!onClose}
        onClose={onClose}
    >
        <Stack gap={6}>
            {children}
            {message ? <Text size="sm">{message}</Text> : null}
            {output ? (
                <Text size="xs" ff="monospace" className={classes.output}>
                    {output}
                </Text>
            ) : null}
            {actions ? <Group gap="sm">{actions}</Group> : null}
        </Stack>
    </Alert>
);

export const ListLoadFailed: FC<{
    what: string;
    message?: string | null;
    onRetry: () => void;
    retrying: boolean;
}> = ({ what, message, onRetry, retrying }) => (
    <Stack gap={6} align="center" className={classes.listFailed} role="alert">
        <Text fw={600} size="sm">
            Couldn't load {what}
        </Text>
        {message ? (
            <Text size="sm" c="dimmed">
                {message}
            </Text>
        ) : null}
        <RetryButton onRetry={onRetry} retrying={retrying} />
    </Stack>
);

export const InlineLoadFailed: FC<{
    what: string;
    message?: string | null;
    onRetry: () => void;
    retrying: boolean;
    children?: ReactNode;
}> = ({ what, message, onRetry, retrying, children }) => (
    <Group gap="sm" justify="space-between" role="alert">
        <Stack gap={2}>
            <Text size="sm" fw={600}>
                Couldn't load {what}
            </Text>
            {message ? (
                <Text size="sm" c="dimmed">
                    {message}
                </Text>
            ) : null}
        </Stack>
        <Group gap="sm">
            <RetryButton onRetry={onRetry} retrying={retrying} />
            {children}
        </Group>
    </Group>
);

export const RelationLoadFailed: FC<{ onRetry: () => void }> = ({
    onRetry,
}) => (
    <Anchor
        component="button"
        type="button"
        size="sm"
        c="dimmed"
        className={classes.relationFailed}
        onClick={onRetry}
        aria-label="Couldn't load. Try again"
    >
        <MantineIcon icon={IconRefresh} size={12} />
        Couldn't load
    </Anchor>
);
