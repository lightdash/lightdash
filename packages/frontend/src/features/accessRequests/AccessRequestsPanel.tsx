import { type RequestableGroup } from '@lightdash/common';
import {
    ActionIcon,
    Badge,
    Button,
    Group,
    Paper,
    Stack,
    Switch,
    Table,
    Text,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import MantineModal from '../../components/common/MantineModal';
import { SettingsGridCard } from '../../components/common/Settings/SettingsCard';
import { SettingsPage } from '../../components/common/Settings/SettingsPage';
import useApp from '../../providers/App/useApp';
import { AccessRequestList } from './AccessRequestList';
import {
    useAccessRequestAction,
    useAccessRequestsToReview,
    useManagedGroupMembers,
    useRequestableGroups,
} from './hooks';

const ManageGroupModal: FC<{
    group: RequestableGroup;
    onClose: () => void;
}> = ({ group, onClose }) => {
    const { user } = useApp();
    const { data: members } = useManagedGroupMembers(group.groupUuid);
    const { mutate, isLoading } = useAccessRequestAction();
    const [email, setEmail] = useState('');

    return (
        <MantineModal
            size="lg"
            title={`Manage "${group.name}"`}
            opened
            onClose={onClose}
            cancelLabel={false}
        >
            <Stack gap="md">
                <Switch
                    label="Allow join requests"
                    description="Everyone in the organization can see this group and ask to join. Managers approve or decline."
                    checked={group.allowJoinRequests}
                    disabled={isLoading}
                    onChange={(event) =>
                        mutate({
                            type: 'setGroupRequestable',
                            groupUuid: group.groupUuid,
                            allow: event.currentTarget.checked,
                        })
                    }
                />
                <Group align="flex-end" gap="xs">
                    <TextInput
                        label="Add a member by email"
                        placeholder="name@company.com"
                        value={email}
                        onChange={(event) =>
                            setEmail(event.currentTarget.value)
                        }
                        flex={1}
                    />
                    <Button
                        disabled={email.trim() === '' || isLoading}
                        onClick={() =>
                            mutate(
                                {
                                    type: 'addMember',
                                    groupUuid: group.groupUuid,
                                    email,
                                },
                                { onSuccess: () => setEmail('') },
                            )
                        }
                    >
                        Add
                    </Button>
                </Group>
                <Table>
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Member</Table.Th>
                            <Table.Th>Manager</Table.Th>
                            <Table.Th />
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {(members ?? []).map((member) => (
                            <Table.Tr key={member.userUuid}>
                                <Table.Td>
                                    <Text fz="sm" fw={500}>
                                        {member.firstName} {member.lastName}
                                    </Text>
                                    <Text fz="xs" c="dimmed">
                                        {member.email}
                                    </Text>
                                </Table.Td>
                                <Table.Td>
                                    <Switch
                                        aria-label={`Manager: ${member.firstName} ${member.lastName}`}
                                        checked={member.isManager}
                                        disabled={
                                            isLoading ||
                                            member.userUuid ===
                                                user.data?.userUuid
                                        }
                                        onChange={(event) =>
                                            mutate({
                                                type: 'setManager',
                                                groupUuid: group.groupUuid,
                                                userUuid: member.userUuid,
                                                isManager:
                                                    event.currentTarget.checked,
                                            })
                                        }
                                    />
                                </Table.Td>
                                <Table.Td>
                                    <Tooltip label="Remove from group">
                                        <ActionIcon
                                            variant="subtle"
                                            color="red"
                                            aria-label={`Remove ${member.firstName} ${member.lastName}`}
                                            disabled={isLoading}
                                            onClick={() =>
                                                mutate({
                                                    type: 'removeMember',
                                                    groupUuid: group.groupUuid,
                                                    userUuid: member.userUuid,
                                                })
                                            }
                                        >
                                            <MantineIcon icon={IconTrash} />
                                        </ActionIcon>
                                    </Tooltip>
                                </Table.Td>
                            </Table.Tr>
                        ))}
                    </Table.Tbody>
                </Table>
            </Stack>
        </MantineModal>
    );
};

const GroupStatus: FC<{ group: RequestableGroup }> = ({ group }) => {
    if (group.isManager) return <Badge color="violet">Manager</Badge>;
    if (group.isMember) return <Badge color="green">Member</Badge>;
    if (group.hasPendingRequest) return <Badge color="yellow">Requested</Badge>;
    return (
        <Badge color="gray" variant="light">
            Not a member
        </Badge>
    );
};

export const AccessRequestsPanel: FC = () => {
    const { data: requests } = useAccessRequestsToReview();
    const { data: groups } = useRequestableGroups();
    const { mutate, isLoading } = useAccessRequestAction();
    const [managedGroupUuid, setManagedGroupUuid] = useState<string>();
    const managedGroup = groups?.find(
        (group) => group.groupUuid === managedGroupUuid,
    );

    return (
        <SettingsPage
            title="Groups and access requests"
            description="Ask to join a group, and approve requests for the groups and spaces you manage."
        >
            <SettingsGridCard>
                <Title order={5}>Waiting for your approval</Title>
                {requests && requests.length > 0 ? (
                    <AccessRequestList requests={requests} />
                ) : (
                    <Text fz="sm" c="dimmed">
                        No requests are waiting for you.
                    </Text>
                )}
            </SettingsGridCard>

            <SettingsGridCard>
                <Title order={5}>Groups</Title>
                {groups && groups.length > 0 ? (
                    <Stack gap="xs">
                        {groups.map((group) => (
                            <Paper key={group.groupUuid} withBorder p="sm">
                                <Group justify="space-between" wrap="nowrap">
                                    <Stack gap={2}>
                                        <Group gap="xs">
                                            <Text fz="sm" fw={600}>
                                                {group.name}
                                            </Text>
                                            <GroupStatus group={group} />
                                        </Group>
                                        <Text fz="xs" c="dimmed">
                                            {group.memberCount}{' '}
                                            {group.memberCount === 1
                                                ? 'member'
                                                : 'members'}
                                            {group.allowJoinRequests
                                                ? ''
                                                : ' · not open to join requests'}
                                        </Text>
                                    </Stack>
                                    <Group gap="xs" wrap="nowrap">
                                        {!group.isMember &&
                                            group.allowJoinRequests && (
                                                <Button
                                                    size="xs"
                                                    disabled={
                                                        group.hasPendingRequest ||
                                                        isLoading
                                                    }
                                                    onClick={() =>
                                                        mutate({
                                                            type: 'requestGroup',
                                                            groupUuid:
                                                                group.groupUuid,
                                                        })
                                                    }
                                                >
                                                    {group.hasPendingRequest
                                                        ? 'Requested'
                                                        : 'Request to join'}
                                                </Button>
                                            )}
                                        {group.canManage && (
                                            <Button
                                                size="xs"
                                                variant="default"
                                                onClick={() =>
                                                    setManagedGroupUuid(
                                                        group.groupUuid,
                                                    )
                                                }
                                            >
                                                Manage
                                            </Button>
                                        )}
                                    </Group>
                                </Group>
                            </Paper>
                        ))}
                    </Stack>
                ) : (
                    <Text fz="sm" c="dimmed">
                        No groups are open to join requests yet.
                    </Text>
                )}
            </SettingsGridCard>

            {managedGroup && (
                <ManageGroupModal
                    group={managedGroup}
                    onClose={() => setManagedGroupUuid(undefined)}
                />
            )}
        </SettingsPage>
    );
};
