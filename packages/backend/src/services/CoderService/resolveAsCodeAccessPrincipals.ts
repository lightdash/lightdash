import { ParameterError } from '@lightdash/common';
import type { GroupsModel } from '../../models/GroupsModel';
import type { OrganizationMemberProfileModel } from '../../models/OrganizationMemberProfileModel';

export type AsCodePrincipalModels = {
    groupsModel: Pick<GroupsModel, 'find'>;
    organizationMemberProfileModel: Pick<
        OrganizationMemberProfileModel,
        'findOrganizationMembersByEmails'
    >;
};

export const resolveAsCodeAccessPrincipals = async <
    User extends { email: string },
    Group extends { name: string },
>(
    { groupsModel, organizationMemberProfileModel }: AsCodePrincipalModels,
    organizationUuid: string,
    access: { users: User[]; groups: Group[] },
    errorPrefix = '',
) => {
    const members =
        await organizationMemberProfileModel.findOrganizationMembersByEmails(
            organizationUuid,
            access.users.map(({ email }) => email),
        );
    const membersByEmail = members.reduce<Map<string, typeof members>>(
        (map, member) => {
            const email = member.email.toLowerCase();
            map.set(email, [...(map.get(email) ?? []), member]);
            return map;
        },
        new Map(),
    );
    const resolvedUsers = access.users.map(({ email, ...rest }) => {
        const matches = membersByEmail.get(email.toLowerCase()) ?? [];
        if (matches.length === 0) {
            throw new ParameterError(
                `${errorPrefix}User ${email} is not a member of this organization`,
            );
        }
        if (matches.length > 1) {
            throw new ParameterError(
                `${errorPrefix}User email ${email} is ambiguous in this organization`,
            );
        }
        return { ...rest, userUuid: matches[0].userUuid };
    });

    const resolvedGroups = await Promise.all(
        access.groups.map(async ({ name, ...rest }) => {
            if (!name.trim())
                throw new ParameterError(
                    `${errorPrefix}Group name must not be empty`,
                );
            const matches = (await groupsModel.find({ organizationUuid, name }))
                .data;
            if (matches.length === 0) {
                throw new ParameterError(
                    `${errorPrefix}Group ${name} does not exist in this organization`,
                );
            }
            if (matches.length > 1) {
                throw new ParameterError(
                    `${errorPrefix}Group name ${name} is ambiguous in this organization`,
                );
            }
            return { ...rest, groupUuid: matches[0].uuid };
        }),
    );

    return { users: resolvedUsers, groups: resolvedGroups };
};
