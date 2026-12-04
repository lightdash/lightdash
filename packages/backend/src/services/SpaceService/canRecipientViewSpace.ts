import { subject } from '@casl/ability';
import type { SessionUser, UUID } from '@lightdash/common';
import type { SpacePermissionService } from './SpacePermissionService';

export const canRecipientViewSpace = async (
    spacePermissionService: Pick<SpacePermissionService, 'resolveAccess'>,
    recipient: SessionUser,
    spaceUuid: UUID,
): Promise<boolean> => {
    const access = await spacePermissionService.resolveAccess(
        recipient.userUuid,
        { type: 'space', spaceUuid },
    );
    // eslint-disable-next-line lightdash/no-direct-ability-check -- This user is not the actor, so the audit log must not record them as one
    return recipient.ability.can('view', subject('Space', access));
};
