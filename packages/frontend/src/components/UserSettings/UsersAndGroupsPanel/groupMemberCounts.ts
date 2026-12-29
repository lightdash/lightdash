import { type GroupMember } from '@lightdash/common';

export const formatGroupMemberCounts = (
    members: Pick<GroupMember, 'isInternal'>[],
) => {
    const accounts = members.filter((member) => member.isInternal).length;
    const users = members.length - accounts;
    return [
        users && `${users} user${users === 1 ? '' : 's'}`,
        accounts && `${accounts} service account${accounts === 1 ? '' : 's'}`,
    ]
        .filter(Boolean)
        .join(', ');
};
