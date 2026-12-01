import { type AccessRequest } from '@lightdash/common';
import { Badge, Button, Group, Paper, Stack, Text } from '@mantine/core';
import { type FC } from 'react';
import { useAccessRequestAction } from './hooks';

/** Pending requests with approve and decline buttons */
export const AccessRequestList: FC<{
    requests: AccessRequest[];
    showResource?: boolean;
}> = ({ requests, showResource = true }) => {
    const { mutate, isLoading } = useAccessRequestAction();
    return (
        <Stack gap="xs">
            {requests.map((request) => (
                <Paper key={request.accessRequestUuid} withBorder p="sm">
                    <Group justify="space-between" wrap="nowrap">
                        <Stack gap={2}>
                            <Group gap="xs">
                                <Text fz="sm" fw={600}>
                                    {request.requestedByName}
                                </Text>
                                {showResource && (
                                    <Badge variant="light" color="gray">
                                        {request.resourceType}
                                    </Badge>
                                )}
                            </Group>
                            <Text fz="xs" c="dimmed">
                                {request.requestedByEmail}
                                {showResource
                                    ? ` wants ${
                                          request.resourceType === 'space'
                                              ? 'access to'
                                              : 'to join'
                                      } "${request.resourceName}"`
                                    : ''}
                            </Text>
                        </Stack>
                        <Group gap="xs" wrap="nowrap">
                            <Button
                                size="xs"
                                variant="default"
                                disabled={isLoading}
                                onClick={() =>
                                    mutate({
                                        type: 'resolve',
                                        accessRequestUuid:
                                            request.accessRequestUuid,
                                        decision: 'deny',
                                    })
                                }
                            >
                                Decline
                            </Button>
                            <Button
                                size="xs"
                                disabled={isLoading}
                                onClick={() =>
                                    mutate({
                                        type: 'resolve',
                                        accessRequestUuid:
                                            request.accessRequestUuid,
                                        decision: 'approve',
                                    })
                                }
                            >
                                Approve
                            </Button>
                        </Group>
                    </Group>
                </Paper>
            ))}
        </Stack>
    );
};
