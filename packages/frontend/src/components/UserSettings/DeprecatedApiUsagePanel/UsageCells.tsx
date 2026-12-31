import {
    assertUnreachable,
    RequestMethod,
    type AuthType,
    type DeprecatedApiUsageClient,
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageEndpoint,
    type DeprecatedApiUsageRemovalStatus,
} from '@lightdash/common';
import {
    Badge,
    Box,
    Group,
    Stack,
    Text,
    Tooltip,
    type TextProps,
} from '@mantine/core';
import {
    IconBrowser,
    IconClock,
    IconKey,
    IconLayoutDashboard,
    IconPlugConnected,
    IconRobot,
    IconTrash,
    type Icon as TablerIcon,
} from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../common/MantineIcon';
import classes from './DeprecatedApiUsagePanel.module.css';
import {
    AUTH_TYPE_LABELS,
    formatDay,
    formatLastSeen,
    getClientLabel,
    getCredentialName,
    getRemovalStatus,
    getTrend,
} from './utils';

const AUTH_TYPE_ICONS: Record<AuthType, TablerIcon> = {
    pat: IconKey,
    'service-account': IconRobot,
    oauth: IconPlugConnected,
    jwt: IconLayoutDashboard,
    session: IconBrowser,
};

const getRemovalColor = (status: DeprecatedApiUsageRemovalStatus): string => {
    switch (status) {
        case 'overdue':
            return 'red';
        case 'soon':
            return 'yellow';
        case 'later':
            return 'dimmed';
        default:
            return assertUnreachable(status, 'Unknown removal status');
    }
};

/** `removeOn` is a `YYYY-MM-DD` day. */
export const RemovalDate: FC<{ removeOn: string; now: Date }> = ({
    removeOn,
    now,
}) => {
    const status = getRemovalStatus(removeOn, now);
    const day = formatDay(removeOn);
    return (
        <Tooltip
            label={
                status === 'overdue'
                    ? `Removal was due on ${day}`
                    : `Will be removed after ${day}`
            }
        >
            <Group gap={6} wrap="nowrap" display="inline-flex">
                <MantineIcon
                    icon={status === 'overdue' ? IconTrash : IconClock}
                    color={getRemovalColor(status)}
                />
                <Text fz="sm" className={classes.nowrap}>
                    {day}
                </Text>
            </Group>
        </Tooltip>
    );
};

/** The path stays on one line and loses its start, not its end. */
export const EndpointName: FC<{ endpoint: DeprecatedApiUsageEndpoint }> = ({
    endpoint,
}) => (
    <Group gap="xs" wrap="nowrap" miw={0}>
        <Badge variant="outline" flex="0 0 auto">
            {endpoint.method}
        </Badge>
        <Tooltip label={endpoint.routePattern} openDelay={300}>
            <Text fz="xs" fw={500} className={classes.pathTruncated}>
                <bdi>{endpoint.routePattern}</bdi>
            </Text>
        </Tooltip>
    </Group>
);

/** Renders nothing when there is no earlier period to compare with. */
export const TrendText: FC<{
    current: number;
    previous: number | null;
}> = ({ current, previous }) => {
    if (previous === null) return null;
    const trend = getTrend(current, previous);
    const comparison = `${previous.toLocaleString()} calls in the period before`;
    const label = (() => {
        switch (trend.kind) {
            case 'new':
                return 'New';
            case 'flat':
                return 'No change';
            case 'up':
                return `↑ ${trend.percent}%`;
            case 'down':
                return `↓ ${trend.percent}%`;
            default:
                return assertUnreachable(trend, 'Unknown trend');
        }
    })();
    return (
        <Tooltip label={comparison}>
            <Text
                fz="xs"
                c="dimmed"
                component="span"
                className={classes.nowrap}
            >
                {label}
            </Text>
        </Tooltip>
    );
};

export const CallCount: FC<{
    current: number;
    previous: number | null;
}> = ({ current, previous }) => (
    <Stack gap={0}>
        <Text fz="sm" fw={600}>
            {current.toLocaleString()}
        </Text>
        <TrendText current={current} previous={previous} />
    </Stack>
);

/** `date` is an ISO timestamp. */
export const LastSeen: FC<
    { date: string; now: Date } & Pick<TextProps, 'fz' | 'fw'>
> = ({ date, now, fz = 'sm', fw }) => (
    <Tooltip label={new Date(date).toLocaleString()}>
        <Text fz={fz} fw={fw} component="span" className={classes.nowrap}>
            {formatLastSeen(date, now)}
        </Text>
    </Tooltip>
);

const CredentialIcon: FC<{ authType: AuthType }> = ({ authType }) => (
    <Tooltip label={AUTH_TYPE_LABELS[authType]}>
        <Box className={classes.callerIcon}>
            <MantineIcon icon={AUTH_TYPE_ICONS[authType]} color="dimmed" />
        </Box>
    </Tooltip>
);

const CredentialName: FC<{ credential: DeprecatedApiUsageCredential }> = ({
    credential,
}) => (
    <Group gap="xs" wrap="nowrap" miw={0}>
        <Text fz="sm" fw={500} truncate>
            {getCredentialName(credential)}
        </Text>
        {credential.credentialExists === false && (
            <Tooltip label="This credential was deleted, so it cannot make new calls.">
                <Badge flex="0 0 auto">Deleted</Badge>
            </Tooltip>
        )}
    </Group>
);

export const CredentialIdentity: FC<{
    credential: DeprecatedApiUsageCredential;
}> = ({ credential }) => (
    <Group gap="sm" wrap="nowrap" miw={0}>
        <CredentialIcon authType={credential.authType} />
        <Stack gap={0} miw={0}>
            <CredentialName credential={credential} />
            <Text fz="xs" c="dimmed">
                {AUTH_TYPE_LABELS[credential.authType]}
            </Text>
        </Stack>
    </Group>
);

export const OwnerCell: FC<{ credential: DeprecatedApiUsageCredential }> = ({
    credential,
}) => {
    if (credential.authType === 'jwt') {
        return (
            <Text fz="xs" c="dimmed">
                Viewers are not recorded
            </Text>
        );
    }
    if (!credential.userName) {
        return (
            <Text fz="sm" c="dimmed">
                —
            </Text>
        );
    }
    return (
        <Stack gap={0}>
            <Text fz="sm">{credential.userName}</Text>
            {credential.userEmail && (
                <Text fz="xs" c="dimmed">
                    {credential.userEmail}
                </Text>
            )}
        </Stack>
    );
};

export const ClientCell: FC<{ client: DeprecatedApiUsageClient }> = ({
    client,
}) => (
    <Text
        fz="xs"
        className={
            client.requestMethod === RequestMethod.UNKNOWN
                ? classes.userAgent
                : undefined
        }
    >
        {getClientLabel(client)}
    </Text>
);
