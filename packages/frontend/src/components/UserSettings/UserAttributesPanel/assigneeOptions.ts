import { type ComboboxData } from '@mantine/core';

type OrgUserOption = { userUuid: string; email: string };
type ServiceAccountOption = { userUuid: string; description: string };

export const getServiceAccountLabel = (description: string) =>
    description.trim() || 'No description';

// Service accounts get user attributes through their backing user, so both kinds share one picker
export const getAssigneeOptions = (
    orgUsers: OrgUserOption[],
    serviceAccounts: ServiceAccountOption[],
): ComboboxData => {
    const users = orgUsers.map(({ userUuid, email }) => ({
        value: userUuid,
        label: email,
    }));
    if (serviceAccounts.length === 0) return users;
    return [
        { group: 'Users', items: users },
        {
            group: 'Service accounts',
            items: serviceAccounts.map(({ userUuid, description }) => ({
                value: userUuid,
                label: getServiceAccountLabel(description),
            })),
        },
    ];
};

export const countAssignees = (
    users: { userUuid: string }[],
    serviceAccountUserUuids: Set<string>,
) => {
    const serviceAccounts = users.filter(({ userUuid }) =>
        serviceAccountUserUuids.has(userUuid),
    ).length;
    return { users: users.length - serviceAccounts, serviceAccounts };
};
