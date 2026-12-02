import { Alert, Anchor, Button, Group, Stack, Text } from '@mantine/core';
import { IconAlertCircle, IconRefresh } from '@tabler/icons-react';
import { type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './FailureStates.module.css';

export const ErrorAlert: FC<{
    title: string;
    message?: string | null;
    children?: ReactNode;
}> = ({ title, message, children }) => (
    <Alert
        color="red"
        variant="light"
        title={title}
        icon={<MantineIcon icon={IconAlertCircle} />}
    >
        <Stack gap={6}>
            {message ? (
                <Text size="xs" ff="monospace" className={classes.message}>
                    {message}
                </Text>
            ) : null}
            {children}
        </Stack>
    </Alert>
);

export const ListLoadFailed: FC<{
    what: string;
    onRetry: () => void;
    retrying: boolean;
}> = ({ what, onRetry, retrying }) => (
    <Stack gap={4} align="center" className={classes.listFailed} role="alert">
        <Text fw={600} size="sm">
            Couldn't load {what}
        </Text>
        <Text size="sm" c="dimmed">
            Lightdash didn't get an answer from the server.
        </Text>
        <Button
            mt={6}
            size="xs"
            variant="default"
            leftSection={<MantineIcon icon={IconRefresh} />}
            loading={retrying}
            onClick={onRetry}
        >
            Try again
        </Button>
    </Stack>
);

export const InlineLoadFailed: FC<{
    what: string;
    onRetry: () => void;
    retrying: boolean;
    children?: ReactNode;
}> = ({ what, onRetry, retrying, children }) => (
    <Group gap="sm" justify="space-between" role="alert">
        <Text size="sm" c="dimmed">
            Couldn't load {what}.{' '}
            <Anchor
                component="button"
                type="button"
                inherit
                disabled={retrying}
                onClick={onRetry}
            >
                {retrying ? 'Trying again…' : 'Try again'}
            </Anchor>
        </Text>
        {children}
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
