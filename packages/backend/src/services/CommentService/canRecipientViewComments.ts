import { subject } from '@casl/ability';
import type { SessionUser, UUID } from '@lightdash/common';

/** Does not cover the dashboard's space: check that too. */
export const canRecipientViewComments = (
    recipient: SessionUser,
    {
        organizationUuid,
        projectUuid,
    }: { organizationUuid: UUID; projectUuid: UUID },
): boolean =>
    // eslint-disable-next-line lightdash/no-direct-ability-check -- This user is not the actor, so the audit log must not record them as one
    recipient.ability.can(
        'view',
        subject('DashboardComments', { organizationUuid, projectUuid }),
    );
