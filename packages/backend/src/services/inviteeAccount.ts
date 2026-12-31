import type { LightdashUser, OrganizationMemberRole } from '@lightdash/common';
import { nanoid } from 'nanoid';
import Logger from '../logging/logger';
import type { UserModel } from '../models/UserModel';

export const createInviteCode = (): string => nanoid(30);

export type InviteeAccount =
    | { kind: 'created'; userUuid: string }
    | { kind: 'joined'; userUuid: string }
    | { kind: 'member'; userUuid: string };

/**
 * The account an invite is for. The caller has already refused an address that
 * belongs to another organization.
 */
export const resolveInviteeAccount = async ({
    userModel,
    organizationUuid,
    email,
    role,
    existingUser,
    beforeJoin,
}: {
    userModel: UserModel;
    organizationUuid: string;
    email: string;
    role: OrganizationMemberRole;
    existingUser: LightdashUser | undefined;
    /** Runs before an existing account is added to the organization. */
    beforeJoin: ((userUuid: string) => Promise<void>) | null;
}): Promise<InviteeAccount> => {
    // Anyone can pre-register an email they don't own, so an org-less
    // account with an unverified email is replaced, never joined.
    const replaced =
        existingUser !== undefined &&
        !existingUser.organizationUuid &&
        (await userModel.deleteUnclaimedUser(existingUser.userUuid));

    if (existingUser === undefined || replaced) {
        const pendingUser = await userModel.createPendingUser(
            organizationUuid,
            { email, firstName: '', lastName: '', role },
            true,
            false,
        );
        return { kind: 'created', userUuid: pendingUser.userUuid };
    }

    if (existingUser.organizationUuid) {
        return { kind: 'member', userUuid: existingUser.userUuid };
    }

    Logger.warn(
        `User with verified email ${email} already exists but has no org, so we invite them to join`,
    );
    await beforeJoin?.(existingUser.userUuid);
    await userModel.joinOrg(
        existingUser.userUuid,
        organizationUuid,
        role,
        undefined,
    );
    return { kind: 'joined', userUuid: existingUser.userUuid };
};
