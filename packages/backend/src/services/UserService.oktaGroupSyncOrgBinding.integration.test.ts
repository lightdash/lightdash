import {
    ForbiddenError,
    OpenIdIdentityIssuerType,
    OpenIdUser,
    OrganizationMemberRole,
    SEED_ORG_1,
    SEED_ORG_2,
} from '@lightdash/common';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { GroupTableName } from '../database/entities/groups';
import {
    getTestContext,
    IntegrationTestContext,
} from '../vitest.setup.integration';

/**
 * Legacy login-time group sync must only apply IdP group claims
 * within the organization that owns the authenticating per-org SSO
 * configuration. `SSO_ORG` owns the per-org Okta method; `TARGET_ORG` is an
 * unrelated organization that owns the targeted group.
 */
const SSO_ORG = SEED_ORG_1.organization_uuid;
const TARGET_ORG = SEED_ORG_2.organization_uuid;
const IDP_ISSUER = 'https://org-sync-attacker.okta.example';
const TARGET_GROUP_NAME = 'org-sync-target-admins';

let context: IntegrationTestContext;
let targetGroupUuid: string;
let targetOrgId: number;
const provisionedUserUuids: string[] = [];

const provisionMemberOfTargetOrg = async (email: string, subject: string) => {
    const models = context.app.getModels();
    const user = await models
        .getUserModel()
        .createUser({ firstName: '', lastName: '', email }, true, false, true);
    provisionedUserUuids.push(user.userUuid);

    const userRow = await context
        .db('users')
        .where('user_uuid', user.userUuid)
        .first('user_id');
    if (!userRow) throw new Error(`Provisioned user ${user.userUuid} missing`);

    await context.db('organization_memberships').insert({
        organization_id: targetOrgId,
        user_id: userRow.user_id,
        role: OrganizationMemberRole.VIEWER,
    });

    await models.getOpenIdIdentityModel().createIdentity({
        userId: userRow.user_id,
        issuer: IDP_ISSUER,
        subject,
        email,
        issuerType: OpenIdIdentityIssuerType.OKTA,
    });

    return user;
};

const loginWithGroupClaims = (
    email: string,
    subject: string,
    options?: { ssoOrganizationUuid?: string },
) => {
    const openIdUser: OpenIdUser = {
        openId: {
            email,
            issuer: IDP_ISSUER,
            subject,
            firstName: '',
            lastName: '',
            issuerType: OpenIdIdentityIssuerType.OKTA,
            groups: [TARGET_GROUP_NAME],
        },
    };
    return context.app
        .getServiceRepository()
        .getUserService()
        .loginWithOpenId(
            openIdUser,
            undefined,
            undefined,
            undefined,
            undefined,
            options,
        );
};

const isMemberOfTargetGroup = async (userUuid: string) => {
    const row = await context
        .db('group_memberships')
        .join('users', 'users.user_id', 'group_memberships.user_id')
        .where('users.user_uuid', userUuid)
        .where('group_memberships.group_uuid', targetGroupUuid)
        .first();
    return row !== undefined;
};

describe('Okta group sync organization binding (integration)', () => {
    beforeAll(async () => {
        context = getTestContext();

        const org = await context
            .db('organizations')
            .where('organization_uuid', TARGET_ORG)
            .first('organization_id');
        if (!org) throw new Error(`Seed org ${TARGET_ORG} missing`);
        targetOrgId = org.organization_id;

        targetGroupUuid = uuidv4();
        await context.db(GroupTableName).insert({
            group_uuid: targetGroupUuid,
            organization_id: targetOrgId,
            name: TARGET_GROUP_NAME,
            created_by_user_uuid: null,
            updated_by_user_uuid: null,
        });
    });

    afterAll(async () => {
        await context
            .db('group_memberships')
            .where('group_uuid', targetGroupUuid)
            .delete();
        await context
            .db(GroupTableName)
            .where('group_uuid', targetGroupUuid)
            .delete();
        await Promise.all(
            provisionedUserUuids.map((userUuid) =>
                context.db('users').where('user_uuid', userUuid).delete(),
            ),
        );
    });

    test('REJECTS cross-organization group claims: per-org SSO must not write group memberships in another org', async () => {
        const email = 'org-sync-cross-org@attacker.example';
        const user = await provisionMemberOfTargetOrg(
            email,
            'org-sync-cross-org-subject',
        );

        await expect(
            loginWithGroupClaims(email, 'org-sync-cross-org-subject', {
                ssoOrganizationUuid: SSO_ORG,
            }),
        ).rejects.toBeInstanceOf(ForbiddenError);

        expect(await isMemberOfTargetGroup(user.userUuid)).toBe(false);
    });

    test('ALLOWS same-organization group claims: per-org SSO syncs within its own org', async () => {
        const email = 'org-sync-same-org@attacker.example';
        const user = await provisionMemberOfTargetOrg(
            email,
            'org-sync-same-org-subject',
        );

        await loginWithGroupClaims(email, 'org-sync-same-org-subject', {
            ssoOrganizationUuid: TARGET_ORG,
        });

        expect(await isMemberOfTargetGroup(user.userUuid)).toBe(true);
    });

    test('ALLOWS instance-level env SSO (single-tenant fallback, no org provenance)', async () => {
        const email = 'org-sync-env@attacker.example';
        const user = await provisionMemberOfTargetOrg(
            email,
            'org-sync-env-subject',
        );

        await loginWithGroupClaims(email, 'org-sync-env-subject', undefined);

        expect(await isMemberOfTargetGroup(user.userUuid)).toBe(true);
    });
});
