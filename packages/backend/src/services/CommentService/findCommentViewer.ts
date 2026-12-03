import { subject } from '@casl/ability';
import {
    InvalidUser,
    type DashboardDAO,
    type SessionUser,
    type UUID,
} from '@lightdash/common';
import type { UserModel } from '../../models/UserModel';
import type { SpacePermissionService } from '../SpaceService/SpacePermissionService';

type Dependencies = {
    userModel: Pick<UserModel, 'findSessionUserAndOrgByUuid'>;
    spacePermissionService: Pick<SpacePermissionService, 'resolveAccess'>;
};

/** Returns the user if they can read the dashboard's comments, otherwise null. */
export const findCommentViewer = async (
    { userModel, spacePermissionService }: Dependencies,
    userUuid: UUID,
    dashboard: Pick<
        DashboardDAO,
        'organizationUuid' | 'projectUuid' | 'spaceUuid'
    >,
): Promise<SessionUser | null> => {
    try {
        const { organizationUuid, projectUuid, spaceUuid } = dashboard;
        const user = await userModel.findSessionUserAndOrgByUuid(
            userUuid,
            organizationUuid,
        );
        const spaceAccess = await spacePermissionService.resolveAccess(
            userUuid,
            { type: 'space', spaceUuid },
        );

        /* eslint-disable lightdash/no-direct-ability-check -- This user is not the actor, so the audit log must not record them as one */
        const canViewComments = user.ability.can(
            'view',
            subject('DashboardComments', { organizationUuid, projectUuid }),
        );
        const canViewSpace = user.ability.can(
            'view',
            subject('Space', spaceAccess),
        );
        /* eslint-enable lightdash/no-direct-ability-check */

        return canViewComments && canViewSpace ? user : null;
    } catch (error) {
        if (error instanceof InvalidUser) return null;
        throw error;
    }
};
