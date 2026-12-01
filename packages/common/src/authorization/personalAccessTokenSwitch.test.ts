import { subject } from '@casl/ability';
import { OrganizationMemberRole } from '../types/organizationMemberProfile';
import { getUserAbilityBuilder } from './index';

const ORG_UUID = 'org-uuid';
const USER_UUID = 'user-uuid';
const ROLE_UUID = 'custom-role-uuid';
const allRoles = Object.values(OrganizationMemberRole);

// What the backend passes once the organization (or instance) turns tokens off.
const turnedOff = { pat: { enabled: false, allowedOrgRoles: allRoles } };
const turnedOn = { pat: { enabled: true, allowedOrgRoles: allRoles } };

const canUseTokens = (
    role: OrganizationMemberRole,
    permissionsConfig: typeof turnedOff,
    customRoleScopes?: string[],
    patScopeAuthoritative: boolean = true,
) => {
    const ability = getUserAbilityBuilder({
        user: {
            role,
            organizationUuid: ORG_UUID,
            userUuid: USER_UUID,
            roleUuid: customRoleScopes ? ROLE_UUID : undefined,
        },
        projectProfiles: [],
        permissionsConfig,
        customRoleScopes: customRoleScopes
            ? { [ROLE_UUID]: customRoleScopes }
            : undefined,
        customRolesEnabled: true,
        isEnterprise: true,
        patScopeAuthoritative,
    }).builder.build();
    const token = subject('PersonalAccessToken', {
        organizationUuid: ORG_UUID,
        metadata: { userUuid: USER_UUID },
    });
    return ability.can('create', token) || ability.can('view', token);
};

describe('personal access tokens turned off for the organization', () => {
    it.each(allRoles)('%s cannot create or use a token', (role) => {
        expect(canUseTokens(role, turnedOn)).toBe(true);
        expect(canUseTokens(role, turnedOff)).toBe(false);
    });

    it.each([true, false])(
        'a custom role holding the scope cannot bypass it (authoritative scopes: %s)',
        (patScopeAuthoritative) => {
            const scopes = ['view:Dashboard', 'manage:PersonalAccessToken'];
            expect(
                canUseTokens(
                    OrganizationMemberRole.MEMBER,
                    turnedOn,
                    scopes,
                    patScopeAuthoritative,
                ),
            ).toBe(true);
            expect(
                canUseTokens(
                    OrganizationMemberRole.MEMBER,
                    turnedOff,
                    scopes,
                    patScopeAuthoritative,
                ),
            ).toBe(false);
        },
    );

    it('an extra custom role holding the scope cannot bypass it', () => {
        const ability = getUserAbilityBuilder({
            user: {
                role: OrganizationMemberRole.ADMIN,
                organizationUuid: ORG_UUID,
                userUuid: USER_UUID,
            },
            orgExtraRoleUuids: [ROLE_UUID],
            projectProfiles: [],
            permissionsConfig: turnedOff,
            customRoleScopes: { [ROLE_UUID]: ['manage:PersonalAccessToken'] },
            customRolesEnabled: true,
            isEnterprise: true,
            patScopeAuthoritative: true,
        }).builder.build();
        expect(
            ability.can(
                'create',
                subject('PersonalAccessToken', {
                    organizationUuid: ORG_UUID,
                    metadata: { userUuid: USER_UUID },
                }),
            ),
        ).toBe(false);
    });
});
