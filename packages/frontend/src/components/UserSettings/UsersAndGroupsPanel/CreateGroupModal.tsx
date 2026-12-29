import {
    type CreateGroup,
    type GroupWithMembers,
    type UpdateGroupWithMembers,
} from '@lightdash/common';
import {
    Button,
    Group,
    Loader,
    MultiSelect,
    Pill,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconUserCode, IconUsersGroup } from '@tabler/icons-react';
import { useMemo, type FC } from 'react';
import {
    useGroupCreateMutation,
    useGroupUpdateMutation,
} from '../../../hooks/useOrganizationGroups';
import { useOrganizationUsers } from '../../../hooks/useOrganizationUsers';
import useApp from '../../../providers/App/useApp';
import Callout from '../../common/Callout';
import MantineIcon from '../../common/MantineIcon';
import MantineModal from '../../common/MantineModal';
import { getAssigneeOptions } from '../UserAttributesPanel/assigneeOptions';
import { useLicensedServiceAccounts } from '../UserAttributesPanel/useLicensedServiceAccounts';

type CreateGroupModalProps = {
    opened: boolean;
    onClose: () => void;
    isEditing?: boolean;
    groupToEdit?: GroupWithMembers;
};

const CreateGroupModal: FC<CreateGroupModalProps> = ({
    opened,
    onClose,
    isEditing,
    groupToEdit,
}) => {
    const form = useForm<CreateGroup>({
        initialValues: {
            name: groupToEdit?.name ?? '',
            members: groupToEdit?.members ?? [],
        },
        validate: {
            name: (value: string) =>
                value.trim().length ? null : 'Group name is required',
        },
    });

    const { user } = useApp();
    const { data: organizationUsers, isInitialLoading: isLoadingUsers } =
        useOrganizationUsers();
    const serviceAccounts = useLicensedServiceAccounts();

    const { mutateAsync: mutateAsyncCreateGroup, isLoading: isLoadingCreate } =
        useGroupCreateMutation();

    const { mutateAsync: mutateAsyncUpdateGroup, isLoading: isLoadingUpdate } =
        useGroupUpdateMutation();

    const handleSubmitCreate = async (data: CreateGroup) => {
        await mutateAsyncCreateGroup(data);
        form.reset();
        onClose();
    };

    const handleSubmitUpdate = async (
        data: UpdateGroupWithMembers & { uuid: string },
    ) => {
        await mutateAsyncUpdateGroup({
            name: form.isDirty('name') ? data.name : undefined,
            members: form.isDirty('members') ? data.members : undefined,
            uuid: data.uuid,
        });

        form.reset();
        onClose();
    };

    const { options, labels, accounts } = useMemo(() => {
        const users = [...(organizationUsers ?? [])].sort((a, b) =>
            a.email.localeCompare(b.email),
        );
        // Keep existing members removable even if the account list is unavailable.
        const accounts = new Map<string, string>();
        for (const member of groupToEdit?.members ?? []) {
            if (member.isInternal)
                accounts.set(member.userUuid, member.firstName);
        }
        for (const account of serviceAccounts ?? []) {
            accounts.set(account.userUuid, account.description);
        }
        return {
            accounts,
            options: getAssigneeOptions(
                users,
                [...accounts].map(([userUuid, description]) => ({
                    userUuid,
                    description,
                })),
            ),
            labels: new Map([
                ...users.map(
                    ({ userUuid, email }) => [userUuid, email] as const,
                ),
                ...accounts,
            ]),
        };
    }, [groupToEdit, organizationUsers, serviceAccounts]);

    // Pills render in value order, so sort by label to keep large groups scannable.
    const selectedMemberUuids = useMemo(
        () =>
            (form.values.members ?? [])
                .map((m) => m.userUuid)
                .sort((a, b) =>
                    (labels.get(a) ?? a).localeCompare(labels.get(b) ?? b),
                ),
        [labels, form.values.members],
    );

    if (user.data?.ability?.cannot('manage', 'Group')) {
        return null;
    }

    const isLoading = isLoadingCreate || isLoadingUpdate;

    return (
        <MantineModal
            opened={opened}
            onClose={onClose}
            title={isEditing ? `Editing ${groupToEdit?.name}` : 'Create group'}
            icon={IconUsersGroup}
            size="lg"
            actions={
                <Button
                    disabled={isLoading || !form.isDirty()}
                    type="submit"
                    form="create_edit_group"
                >
                    {isEditing ? 'Save' : 'Create group'}
                </Button>
            }
        >
            <form
                id="create_edit_group"
                name="create_edit_group"
                onSubmit={form.onSubmit((values: CreateGroup) =>
                    isEditing && groupToEdit
                        ? handleSubmitUpdate({
                              ...values,
                              uuid: groupToEdit?.uuid,
                          })
                        : handleSubmitCreate(values),
                )}
            >
                <Stack>
                    <TextInput
                        label="Group name"
                        placeholder="Name of the new group"
                        required
                        w="100%"
                        disabled={isLoading}
                        {...form.getInputProps('name')}
                    />
                    <MultiSelect
                        comboboxProps={{
                            withinPortal: true,
                            position: 'bottom',
                        }}
                        searchable
                        label="Group members"
                        placeholder="Add members"
                        nothingFoundMessage="No members found"
                        rightSection={isLoadingUsers && <Loader size="sm" />}
                        data={options}
                        value={selectedMemberUuids}
                        renderPill={({ value, option, onRemove }) => (
                            <Pill withRemoveButton onRemove={onRemove}>
                                {value && accounts.has(value) ? (
                                    <Group
                                        component="span"
                                        gap="xxs"
                                        wrap="nowrap"
                                    >
                                        <MantineIcon
                                            icon={IconUserCode}
                                            aria-hidden={false}
                                            role="img"
                                            aria-label="Service account"
                                            size={14}
                                            color="dimmed"
                                        />
                                        <Text span inherit truncate="end">
                                            {option?.label ?? value}
                                        </Text>
                                    </Group>
                                ) : (
                                    (option?.label ?? value)
                                )}
                            </Pill>
                        )}
                        onChange={(userIds) => {
                            form?.setValues({
                                members: userIds.map((userUuid) => ({
                                    userUuid,
                                })),
                            });
                        }}
                    />
                    {selectedMemberUuids.some((id) => accounts.has(id)) && (
                        <Callout variant="info">
                            Service accounts get this group's user attributes.
                            Their access doesn't change.
                        </Callout>
                    )}
                </Stack>
            </form>
        </MantineModal>
    );
};

export default CreateGroupModal;
