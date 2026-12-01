import { Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import { useAccessRequestAction, useRequestableSpaces } from './hooks';

/**
 * Shown under the list of spaces: restricted spaces the user cannot open yet
 * but whose admins accept access requests. Renders nothing when there are none.
 */
export const RequestableSpaces: FC<{ projectUuid: string }> = ({
    projectUuid,
}) => {
    const { data: spaces } = useRequestableSpaces(projectUuid);
    const { mutate, isLoading } = useAccessRequestAction();

    if (!spaces || spaces.length === 0) return null;

    return (
        <Stack gap="sm">
            <Stack gap={2}>
                <Title order={5}>Spaces you can ask to join</Title>
                <Text fz="sm" c="dimmed">
                    You do not have access to these spaces yet. The people who
                    manage each space approve or decline requests.
                </Text>
            </Stack>
            {spaces.map((space) => (
                <Paper key={space.spaceUuid} withBorder p="sm">
                    <Group justify="space-between" wrap="nowrap">
                        <Group gap="sm" wrap="nowrap">
                            <MantineIcon icon={IconLock} color="dimmed" />
                            <Text fz="sm" fw={600}>
                                {space.spaceName}
                            </Text>
                        </Group>
                        <Button
                            size="xs"
                            disabled={space.hasPendingRequest || isLoading}
                            onClick={() =>
                                mutate({
                                    type: 'requestSpace',
                                    spaceUuid: space.spaceUuid,
                                })
                            }
                        >
                            {space.hasPendingRequest
                                ? 'Access requested'
                                : 'Request access'}
                        </Button>
                    </Group>
                </Paper>
            ))}
        </Stack>
    );
};
