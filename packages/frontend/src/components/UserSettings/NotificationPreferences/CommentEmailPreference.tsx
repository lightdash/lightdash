import {
    NotificationCategory,
    NotificationChannelId,
    type UserNotificationPreference,
} from '@lightdash/common';
import { Group, Loader, Switch, Table, Text, Title } from '@mantine/core';
import { type ReactNode } from 'react';
import {
    useNotificationPreferences,
    useUpdateNotificationPreference,
    type NotificationPreferencesUrl,
    type SavedNotificationPreference,
} from '../../../hooks/useNotificationPreferences';
import InlineErrorState from '../../common/InlineErrorState';
import { SettingsCard } from '../../common/Settings/SettingsCard';

type Props<Url extends NotificationPreferencesUrl> = {
    url: Url;
    getStatus: (
        preference: SavedNotificationPreference<Url>,
    ) => UserNotificationPreference['status'];
    description: string;
    savedMessage: string;
    emailUnavailable: ReactNode;
};

export const CommentEmailPreference = <Url extends NotificationPreferencesUrl>({
    url,
    getStatus,
    description,
    savedMessage,
    emailUnavailable,
}: Props<Url>) => {
    const preferences = useNotificationPreferences(url);
    const update = useUpdateNotificationPreference(url, savedMessage);

    const commentEmails = preferences.data?.find(
        ({ category, channel }) =>
            category === NotificationCategory.COMMENTS &&
            channel === NotificationChannelId.EMAIL,
    );
    if (!commentEmails) {
        return preferences.isError ? (
            <InlineErrorState
                message="Couldn't load the notification settings."
                onRetry={() => preferences.refetch()}
            />
        ) : (
            <Loader size="sm" />
        );
    }

    const status = getStatus(commentEmails);
    if (status === 'channel_unavailable') {
        return (
            <SettingsCard>
                <Text fz="sm" c="dimmed">
                    {emailUnavailable}
                </Text>
            </SettingsCard>
        );
    }

    const pendingEnabled = update.isLoading
        ? update.variables?.enabled
        : undefined;

    return (
        <SettingsCard p={0}>
            <Table layout="fixed" horizontalSpacing="lg">
                <Table.Thead>
                    <Table.Tr>
                        <Table.Th aria-label="Category" />
                        <Table.Th w={150} ta="center">
                            Email
                        </Table.Th>
                    </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                    <Table.Tr>
                        <Table.Td>
                            <Title order={6}>Comments</Title>
                            <Text c="dimmed" fz="xs">
                                {description}
                            </Text>
                        </Table.Td>
                        <Table.Td>
                            <Group justify="center">
                                {status === 'off_for_organization' ? (
                                    <Text c="dimmed" fz="xs">
                                        Off for everyone
                                    </Text>
                                ) : (
                                    <Switch
                                        aria-label="Email for comments"
                                        size="md"
                                        checked={
                                            pendingEnabled ?? status === 'on'
                                        }
                                        // Disabling it while saving would drop keyboard focus.
                                        onChange={(event) => {
                                            if (update.isLoading) return;
                                            update.mutate({
                                                category:
                                                    commentEmails.category,
                                                channel: commentEmails.channel,
                                                enabled:
                                                    event.currentTarget.checked,
                                            });
                                        }}
                                    />
                                )}
                            </Group>
                        </Table.Td>
                    </Table.Tr>
                </Table.Tbody>
            </Table>
        </SettingsCard>
    );
};
