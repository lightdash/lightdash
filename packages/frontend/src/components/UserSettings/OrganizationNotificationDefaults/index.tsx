import { NotificationCategory, NotificationChannelId } from '@lightdash/common';
import {
    Anchor,
    Group,
    Loader,
    Switch,
    Table,
    Text,
    Title,
} from '@mantine/core';
import { type FC } from 'react';
import {
    useOrganizationNotificationPreferences,
    useUpdateOrganizationNotificationPreference,
} from '../../../hooks/organization/useOrganizationNotificationPreferences';
import InlineErrorState from '../../common/InlineErrorState';
import { SettingsCard } from '../../common/Settings/SettingsCard';

const OrganizationNotificationDefaults: FC<{ organizationName: string }> = ({
    organizationName,
}) => {
    const preferences = useOrganizationNotificationPreferences();
    const update =
        useUpdateOrganizationNotificationPreference(organizationName);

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

    if (!commentEmails.available) {
        return (
            <SettingsCard>
                <Text fz="sm" c="dimmed">
                    Email isn't set up on this instance. Add the{' '}
                    <Anchor
                        inherit
                        href="https://docs.lightdash.com/self-host/customize-deployment/environment-variables#smtp"
                        target="_blank"
                        rel="noreferrer"
                    >
                        SMTP environment variables
                    </Anchor>{' '}
                    to turn it on.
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
                        <Table.Th w={100} ta="center">
                            Email
                        </Table.Th>
                    </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                    <Table.Tr>
                        <Table.Td>
                            <Title order={6}>Comments</Title>
                            <Text c="dimmed" fz="xs">
                                When someone is mentioned in a dashboard comment
                            </Text>
                        </Table.Td>
                        <Table.Td>
                            <Group justify="center">
                                <Switch
                                    aria-label="Email for comments"
                                    size="md"
                                    checked={
                                        pendingEnabled ?? commentEmails.enabled
                                    }
                                    // Disabling it while saving would drop keyboard focus.
                                    onChange={(event) => {
                                        if (update.isLoading) return;
                                        update.mutate({
                                            category: commentEmails.category,
                                            channel: commentEmails.channel,
                                            enabled:
                                                event.currentTarget.checked,
                                        });
                                    }}
                                />
                            </Group>
                        </Table.Td>
                    </Table.Tr>
                </Table.Tbody>
            </Table>
        </SettingsCard>
    );
};

export default OrganizationNotificationDefaults;
