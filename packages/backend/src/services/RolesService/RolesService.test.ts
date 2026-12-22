import { Ability, AbilityBuilder } from '@casl/ability';
import {
    AgentActorSurface,
    AgentCapability,
    AiAccessRefusedError,
    CommercialFeatureFlags,
    CreateRole,
    CustomRoleAsCode,
    defineUserAbility,
    ForbiddenError,
    getOrganizationMemberRolePermissions,
    getSystemRoles,
    InviteLinkPurpose,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    ProjectMemberRole,
    PromotionAction,
    UserAsCode,
    UserAsCodeInvitationStatus,
    UserAsCodeLifecycleStatus,
    type MemberAbility,
} from '@lightdash/common';
import { DatabaseError } from 'pg';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { limitAbility } from '../../auth/operationAccess/accessLimit';
import EmailClient from '../../clients/EmailClient/EmailClient';
import { LightdashConfig } from '../../config/parseConfig';
import * as winston from '../../logging/winston';
import { AgentCapabilityPolicyModel } from '../../models/AgentCapabilityPolicyModel';
import { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from '../../models/GroupsModel';
import { InviteLinkModel } from '../../models/InviteLinkModel';
import { OrganizationMemberProfileModel } from '../../models/OrganizationMemberProfileModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { RolesModel } from '../../models/RolesModel';
import { UserModel } from '../../models/UserModel';
import { AdminNotificationService } from '../AdminNotificationService/AdminNotificationService';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../AiAccessService/agentExecutionContext';
import { LicenseService } from '../LicenseService/LicenseService';
import { RolesService } from './RolesService';
import {
    mockAccount,
    mockAccountNoAccess,
    mockAdminNotificationService,
    mockAnalytics,
    mockCustomRole,
    mockCustomRoleWithScopes,
    mockEmailClient,
    mockFeatureFlagModel,
    mockGroupsModel,
    mockInviteLinkModel,
    mockNewRole,
    mockOrganizationMemberProfileModel,
    mockOrganizationModel,
    mockProjectModel,
    mockRolesModel,
    mockUserModel,
} from './RolesService.mock';

const limitedOrganizationManagerAccount = () => {
    const { build, can } = new AbilityBuilder<MemberAbility>(Ability);
    can('manage', 'Organization', {
        organizationUuid: 'test-org-uuid',
    });
    const ability = build();

    return {
        ...mockAccount,
        user: {
            ...mockAccount.user,
            role: OrganizationMemberRole.MEMBER,
            roleUuid: 'limited-org-manager-role',
            ability,
            abilityRules: ability.rules,
        },
    } as typeof mockAccount;
};

describe('RolesService', () => {
    const buildService = (licenseValid = true) =>
        new RolesService({
            lightdashConfig: {
                customRoles: { enabled: false },
            } as LightdashConfig,
            licenseService: {
                getLicenseStatus: () => ({
                    hasLicenseKey: licenseValid,
                    valid: licenseValid,
                }),
            } as LicenseService,
            analytics: mockAnalytics as unknown as LightdashAnalytics,
            rolesModel: mockRolesModel as unknown as RolesModel,
            userModel: mockUserModel as unknown as UserModel,
            organizationModel:
                mockOrganizationModel as unknown as OrganizationModel,
            groupsModel: mockGroupsModel as unknown as GroupsModel,
            projectModel: mockProjectModel as unknown as ProjectModel,
            emailClient: mockEmailClient as unknown as EmailClient,
            adminNotificationService:
                mockAdminNotificationService as unknown as AdminNotificationService,
            inviteLinkModel: mockInviteLinkModel as unknown as InviteLinkModel,
            organizationMemberProfileModel:
                mockOrganizationMemberProfileModel as unknown as OrganizationMemberProfileModel,
            featureFlagModel:
                mockFeatureFlagModel as unknown as FeatureFlagModel,
        });
    const service = buildService();
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('project role management organization boundary', () => {
        const projectUuid = 'test-project-uuid';
        const userUuid = 'test-user-uuid';
        const groupUuid = 'test-group-uuid';
        const roleSet = {
            systemRole: ProjectMemberRole.VIEWER,
            customRoleUuids: [],
        };

        const setProjectOrganization = (organizationUuid: string) => {
            mockProjectModel.getSummary.mockResolvedValueOnce({
                projectUuid,
                name: 'Test Project',
                organizationUuid,
            });
        };

        test('checks the active organization before listing assignments', async () => {
            setProjectOrganization('another-org-uuid');

            await expect(
                service.getProjectRoleAssignments(mockAccount, projectUuid),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(mockRolesModel.getProjectAccess).not.toHaveBeenCalled();
            expect(mockRolesModel.getGroupProjectAccess).not.toHaveBeenCalled();
        });

        test('requires an active organization', async () => {
            await expect(
                service.getProjectRoleAssignments(
                    { ...mockAccount, organization: {} },
                    projectUuid,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(mockProjectModel.getSummary).not.toHaveBeenCalled();
        });

        test('permits a project manager in the active organization to list assignments', async () => {
            setProjectOrganization('test-org-uuid');
            const { build, can } = new AbilityBuilder<MemberAbility>(Ability);
            can('manage', 'Project', { projectUuid });
            const ability = build();
            mockRolesModel.getProjectAccess.mockResolvedValueOnce([]);
            mockRolesModel.getGroupProjectAccess.mockResolvedValueOnce([]);

            await expect(
                service.getProjectRoleAssignments(
                    { ...mockAccount, user: { ...mockAccount.user, ability } },
                    projectUuid,
                ),
            ).resolves.toEqual([]);
        });

        test('requires project management permission in the active organization', async () => {
            setProjectOrganization('test-org-uuid');

            await expect(
                service.getProjectRoleAssignments(
                    mockAccountNoAccess,
                    projectUuid,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(mockRolesModel.getProjectAccess).not.toHaveBeenCalled();
        });

        test.each([
            ['getProjectUserRoleSet', userUuid],
            ['getProjectGroupRoleSet', groupUuid],
        ] as const)(
            'checks the active organization in %s',
            async (method, assigneeUuid) => {
                setProjectOrganization('another-org-uuid');

                await expect(
                    service[method](mockAccount, projectUuid, assigneeUuid),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(mockRolesModel[method]).not.toHaveBeenCalled();
            },
        );

        test.each([
            ['replaceProjectUserRoleSet', userUuid],
            ['replaceProjectGroupRoleSet', groupUuid],
        ] as const)(
            'checks the active organization in %s',
            async (method, assigneeUuid) => {
                setProjectOrganization('another-org-uuid');

                await expect(
                    service[method](
                        mockAccount,
                        projectUuid,
                        assigneeUuid,
                        roleSet,
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(mockRolesModel[method]).not.toHaveBeenCalled();
                expect(
                    mockUserModel.getUserDetailsByUuid,
                ).not.toHaveBeenCalled();
                expect(mockGroupsModel.getGroup).not.toHaveBeenCalled();
            },
        );

        test('checks the active organization before upserting a user assignment', async () => {
            setProjectOrganization('another-org-uuid');

            await expect(
                service.upsertProjectUserRoleAssignment(
                    mockAccount,
                    projectUuid,
                    userUuid,
                    { roleId: ProjectMemberRole.VIEWER },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                mockRolesModel.getRoleWithScopesByUuid,
            ).not.toHaveBeenCalled();
            expect(
                mockRolesModel.upsertSystemRoleProjectAccess,
            ).not.toHaveBeenCalled();
        });

        test('checks the active organization before deleting a group assignment', async () => {
            setProjectOrganization('another-org-uuid');

            await expect(
                service.deleteProjectRoleAssignment(
                    mockAccount,
                    projectUuid,
                    groupUuid,
                    'group',
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(mockRolesModel.unassignRoleFromGroup).not.toHaveBeenCalled();
        });
    });

    describe('managed role mutations', () => {
        const oauthAccount = () => ({
            ...mockAccount,
            user: {
                ...mockAccount.user,
                ability: limitAbility(mockAccount.user.ability, {
                    credential: 'oauth',
                    mode: 'log',
                    scopes: ['admin'],
                    clientId: 'agent',
                    getRequest: () => ({ method: 'POST', routeTemplate: null }),
                }),
            },
        });

        afterEach(() => vi.restoreAllMocks());

        test('refuses an OAuth admin adding a scope to its custom role', async () => {
            mockFeatureFlagModel.get.mockResolvedValue({ enabled: true });
            vi.spyOn(
                AgentCapabilityPolicyModel.prototype,
                'get',
            ).mockResolvedValue({
                allowedGroupUuids: null,
                version: 1,
                allowedCapabilities: Object.values(AgentCapability),
            });
            await expect(
                service.addScopesToRole(oauthAccount(), 'role', {
                    scopeNames: ['view:Dashboard'],
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason: 'agent_capability_denied',
                    settingsUrl: '/generalSettings/agentIdentity',
                },
            });
            expect(mockRolesModel.addScopesToRole).not.toHaveBeenCalled();
        });

        test('refuses an in-app agent changing grants through a session account', async () => {
            mockFeatureFlagModel.get.mockResolvedValue({ enabled: true });
            vi.spyOn(
                AgentCapabilityPolicyModel.prototype,
                'get',
            ).mockResolvedValue({
                allowedGroupUuids: null,
                version: 1,
                allowedCapabilities: Object.values(AgentCapability),
            });
            await expect(
                agentExecutionContext.run(
                    createAgentExecutionContext({
                        account: mockAccount,
                        surface: AgentActorSurface.IN_APP_AGENT,
                        clientId: null,
                        agentUuid: 'agent',
                        agentIdentityEnabled: true,
                    }),
                    () =>
                        service.addScopesToRole(mockAccount, 'role', {
                            scopeNames: ['view:Dashboard'],
                        }),
                ),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(mockRolesModel.addScopesToRole).not.toHaveBeenCalled();
        });

        test.each(['off', 'unrestricted'] as const)(
            'preserves OAuth scope writes in %s mode',
            async (mode) => {
                mockFeatureFlagModel.get.mockResolvedValue({
                    enabled: mode !== 'off',
                });
                const policy = vi
                    .spyOn(AgentCapabilityPolicyModel.prototype, 'get')
                    .mockResolvedValue({
                        allowedGroupUuids: null,
                        version: 0,
                        allowedCapabilities: null,
                    });
                mockRolesModel.getRoleByUuid.mockResolvedValue(mockCustomRole);
                await service.addScopesToRole(
                    oauthAccount(),
                    mockCustomRole.roleUuid,
                    {
                        scopeNames: ['view:Dashboard'],
                    },
                );
                expect(mockRolesModel.addScopesToRole).toHaveBeenCalled();
                if (mode === 'off') expect(policy).not.toHaveBeenCalled();
            },
        );

        test.each([
            'upsertCustomRoleAsCode',
            'upsertUserAsCode',
            'createRole',
            'updateRole',
            'upsertOrganizationUserRoleAssignment',
            'updateProjectRoleAssignment',
            'deleteProjectRoleAssignment',
            'upsertProjectUserRoleAssignment',
            'upsertProjectGroupRoleAssignment',
            'replaceOrganizationUserRoleSet',
            'replaceProjectUserRoleSet',
            'replaceProjectGroupRoleSet',
            'deleteRole',
            'unassignRoleFromUser',
            'assignRoleToGroup',
            'unassignRoleFromGroup',
            'removeUserProjectAccess',
            'removeScopesFromRole',
            'duplicateRole',
        ] as const)(
            'refuses managed OAuth %s before its writer',
            async (method) => {
                mockFeatureFlagModel.get.mockResolvedValue({ enabled: true });
                vi.spyOn(
                    AgentCapabilityPolicyModel.prototype,
                    'get',
                ).mockResolvedValue({
                    allowedGroupUuids: null,
                    version: 1,
                    allowedCapabilities: Object.values(AgentCapability),
                });
                const mutation = service[method] as (
                    account: typeof mockAccount,
                ) => Promise<unknown>;
                await expect(
                    mutation.call(service, oauthAccount()),
                ).rejects.toBeInstanceOf(AiAccessRefusedError);
            },
        );
    });

    describe('custom roles as code', () => {
        const roleAsCode: CustomRoleAsCode = {
            version: 1,
            name: 'Custom Role',
            description: 'A custom role for testing',
            level: 'project',
            scopes: ['manage:Space', 'view:Dashboard'],
        };

        it('returns portable custom roles with sorted scopes', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        scopes: ['view:Dashboard', 'manage:Space'],
                    },
                ],
            );

            await expect(
                service.getCustomRolesAsCode(mockAccount, 'test-org-uuid'),
            ).resolves.toStrictEqual([
                {
                    version: 1,
                    name: mockCustomRoleWithScopes.name,
                    description: mockCustomRoleWithScopes.description,
                    level: mockCustomRoleWithScopes.level,
                    scopes: ['manage:Space', 'view:Dashboard'],
                },
            ]);
            expect(
                mockRolesModel.getRolesWithScopesByOrganizationUuid,
            ).toHaveBeenCalledWith('test-org-uuid', 'user');
        });

        it('keeps custom role exports available without an Enterprise license', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [mockCustomRoleWithScopes],
            );

            await expect(
                buildService(false).getCustomRolesAsCode(
                    mockAccount,
                    'test-org-uuid',
                ),
            ).resolves.toHaveLength(1);
        });

        it('rejects custom role upserts without an Enterprise license', async () => {
            await expect(
                buildService(false).upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    roleAsCode,
                ),
            ).rejects.toThrow(
                'Custom roles require a Lightdash Enterprise license',
            );
        });

        it('keeps regular custom role mutations available without an Enterprise license', async () => {
            mockRolesModel.createRole.mockResolvedValue(mockNewRole);

            await expect(
                buildService(false).createRole(mockAccount, 'test-org-uuid', {
                    name: 'New role',
                }),
            ).resolves.toStrictEqual(mockNewRole);
        });

        it('creates a missing custom role', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [],
            );
            const createRole = vi
                .spyOn(service, 'createRole')
                .mockResolvedValue(mockNewRole);

            await expect(
                service.upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    roleAsCode,
                ),
            ).resolves.toStrictEqual({ action: PromotionAction.CREATE });
            expect(createRole).toHaveBeenCalledWith(
                mockAccount,
                'test-org-uuid',
                {
                    name: roleAsCode.name,
                    description: roleAsCode.description,
                    level: roleAsCode.level,
                    scopes: roleAsCode.scopes,
                },
            );
            createRole.mockRestore();
        });

        it('updates scopes and clears the description', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        scopes: ['manage:Space', 'view:Dashboard'],
                    },
                ],
            );
            const updateRole = vi
                .spyOn(service, 'updateRole')
                .mockResolvedValue(mockCustomRole);
            const desiredRole: CustomRoleAsCode = {
                ...roleAsCode,
                description: null,
                scopes: ['view:Dashboard', 'view:SavedChart'],
            };

            await expect(
                service.upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    desiredRole,
                ),
            ).resolves.toStrictEqual({ action: PromotionAction.UPDATE });
            expect(updateRole).toHaveBeenCalledWith(
                mockAccount,
                'test-org-uuid',
                mockCustomRoleWithScopes.roleUuid,
                {
                    description: null,
                    scopes: {
                        add: ['view:SavedChart'],
                        remove: ['manage:Space'],
                    },
                },
            );
            updateRole.mockRestore();
        });

        it('returns no changes for an identical custom role', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        scopes: roleAsCode.scopes,
                    },
                ],
            );

            await expect(
                service.upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    roleAsCode,
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.NO_CHANGES,
            });
            expect(mockRolesModel.updateRole).not.toHaveBeenCalled();
        });

        it('preserves legacy level-incompatible scopes when unchanged', async () => {
            const legacyRole: CustomRoleAsCode = {
                ...roleAsCode,
                scopes: ['view:Dashboard', 'view:Organization'],
            };
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        scopes: legacyRole.scopes,
                    },
                ],
            );

            await expect(
                service.upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    legacyRole,
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.NO_CHANGES,
            });
        });

        it('creates a missing legacy role with organization scopes at organization level', async () => {
            const legacyRole: CustomRoleAsCode = {
                ...roleAsCode,
                scopes: ['view:Dashboard', 'view:Organization'],
            };
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [],
            );
            const createRole = vi
                .spyOn(service, 'createRole')
                .mockResolvedValue(mockNewRole);

            await expect(
                service.upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    legacyRole,
                ),
            ).resolves.toStrictEqual({ action: PromotionAction.CREATE });
            expect(createRole).toHaveBeenCalledWith(
                mockAccount,
                'test-org-uuid',
                {
                    name: legacyRole.name,
                    description: legacyRole.description,
                    level: 'organization',
                    scopes: legacyRole.scopes,
                },
            );
            createRole.mockRestore();
        });

        it('treats a retried normalized legacy role as unchanged', async () => {
            const legacyRole: CustomRoleAsCode = {
                ...roleAsCode,
                scopes: ['view:Dashboard', 'view:Organization'],
            };
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        level: 'organization',
                        scopes: legacyRole.scopes,
                    },
                ],
            );

            await expect(
                service.upsertCustomRoleAsCode(
                    mockAccount,
                    'test-org-uuid',
                    legacyRole,
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.NO_CHANGES,
            });
        });

        it('rejects newly added level-incompatible scopes', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        scopes: ['view:Dashboard'],
                    },
                ],
            );

            await expect(
                service.upsertCustomRoleAsCode(mockAccount, 'test-org-uuid', {
                    ...roleAsCode,
                    scopes: ['view:Dashboard', 'view:Organization'],
                }),
            ).rejects.toThrow(
                'Scopes are not assignable at project level: view:Organization',
            );
        });

        it('rejects unknown scopes before reading existing roles', async () => {
            await expect(
                service.upsertCustomRoleAsCode(mockAccount, 'test-org-uuid', {
                    ...roleAsCode,
                    scopes: ['delete:VirtualViewsss'],
                }),
            ).rejects.toThrow(
                'Unknown custom role scopes: delete:VirtualViewsss',
            );
            expect(
                mockRolesModel.getRolesWithScopesByOrganizationUuid,
            ).not.toHaveBeenCalled();
        });

        it('rejects immutable level changes', async () => {
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        scopes: roleAsCode.scopes,
                    },
                ],
            );

            await expect(
                service.upsertCustomRoleAsCode(mockAccount, 'test-org-uuid', {
                    ...roleAsCode,
                    level: 'organization',
                }),
            ).rejects.toThrow(
                'Cannot change custom role "Custom Role" level from project to organization',
            );
        });
    });

    describe('users as code', () => {
        const userAsCode = (
            overrides: Partial<UserAsCode> = {},
        ): UserAsCode => ({
            version: 1,
            email: 'new-user@example.com',
            disabled: false,
            role: {
                type: 'system',
                name: OrganizationMemberRole.MEMBER,
            },
            ...overrides,
        });

        const pendingUser = {
            userUuid: 'pending-user-uuid',
            email: 'new-user@example.com',
            organizationUuid: 'test-org-uuid',
            role: OrganizationMemberRole.MEMBER,
            roleUuid: undefined,
            isActive: true,
            isPending: true,
            firstName: '',
            lastName: '',
        };

        beforeEach(() => {
            // Existing members hold the single system role from the fixture
            mockRolesModel.getOrganizationUserRoleSet.mockResolvedValue({
                systemRole: OrganizationMemberRole.MEMBER,
                customRoleUuids: [],
            });
        });

        it('downloads users with portable roles and disabled state', async () => {
            mockOrganizationMemberProfileModel.getAllOrganizationMembers.mockResolvedValue(
                [
                    {
                        ...pendingUser,
                        email: 'SYSTEM@EXAMPLE.COM',
                        firstName: 'José',
                        lastName: 'Müller',
                        isActive: false,
                    },
                    {
                        ...pendingUser,
                        userUuid: 'custom-user-uuid',
                        email: 'custom@example.com',
                        roleUuid: 'organization-custom-role-uuid',
                        isActive: true,
                        isPending: false,
                    },
                ],
            );
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        roleUuid: 'organization-custom-role-uuid',
                        name: 'Data steward',
                        level: 'organization',
                    },
                ],
            );

            await expect(
                service.getUsersAsCode(mockAccount, 'test-org-uuid'),
            ).resolves.toStrictEqual([
                {
                    version: 1,
                    email: 'system@example.com',
                    firstName: 'José',
                    lastName: 'Müller',
                    disabled: true,
                    role: {
                        type: 'system',
                        name: OrganizationMemberRole.MEMBER,
                    },
                },
                {
                    version: 1,
                    email: 'custom@example.com',
                    firstName: '',
                    lastName: '',
                    disabled: false,
                    role: { type: 'custom', name: 'Data steward' },
                },
            ]);
        });

        it('downloads extra custom roles as additionalRoles instead of collapsing them', async () => {
            mockOrganizationMemberProfileModel.getAllOrganizationMembers.mockResolvedValue(
                [
                    {
                        ...pendingUser,
                        userUuid: 'multi-user-uuid',
                        email: 'multi@example.com',
                        role: OrganizationMemberRole.VIEWER,
                        roleUuid: undefined,
                        hasMultipleRoles: true,
                        isActive: true,
                        isPending: false,
                    },
                ],
            );
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        roleUuid: 'extra-role-uuid',
                        name: 'Roadmap viewer',
                        level: 'organization',
                    },
                ],
            );
            mockRolesModel.getOrganizationUserRoleSet.mockResolvedValueOnce({
                systemRole: OrganizationMemberRole.VIEWER,
                customRoleUuids: ['extra-role-uuid'],
            });

            await expect(
                service.getUsersAsCode(mockAccount, 'test-org-uuid'),
            ).resolves.toStrictEqual([
                {
                    version: 1,
                    email: 'multi@example.com',
                    firstName: '',
                    lastName: '',
                    disabled: false,
                    role: {
                        type: 'system',
                        name: OrganizationMemberRole.VIEWER,
                    },
                    additionalRoles: [
                        { type: 'custom', name: 'Roadmap viewer' },
                    ],
                },
            ]);
        });

        it('rejects additionalRoles that are not custom roles', async () => {
            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode({
                        additionalRoles: [
                            {
                                type: 'system',
                                name: OrganizationMemberRole.ADMIN,
                            },
                        ],
                    } as unknown as Partial<UserAsCode>),
                ),
            ).rejects.toBeInstanceOf(ParameterError);
        });

        it('uploads additionalRoles through the role-set path', async () => {
            const existing = {
                ...pendingUser,
                userUuid: 'existing-user-uuid',
                email: 'multi@example.com',
                role: OrganizationMemberRole.VIEWER,
                isPending: false,
            };
            mockUserModel.findUserByEmail.mockResolvedValueOnce(existing);
            mockUserModel.getUserDetailsByUuid.mockResolvedValue({
                ...existing,
                firstName: 'Multi',
                lastName: 'User',
            });
            mockRolesModel.getRolesWithScopesByOrganizationUuid.mockResolvedValue(
                [
                    {
                        ...mockCustomRoleWithScopes,
                        roleUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                        name: 'Roadmap viewer',
                        level: 'organization',
                        scopes: ['view:Organization'],
                    },
                ],
            );
            mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                ...mockCustomRoleWithScopes,
                roleUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                level: 'organization',
                scopes: ['view:Organization'],
            });
            // existing set (comparison), caller (delegation), before
            mockRolesModel.getOrganizationUserRoleSet
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.VIEWER,
                    customRoleUuids: [],
                })
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.ADMIN,
                    customRoleUuids: [],
                })
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.VIEWER,
                    customRoleUuids: [],
                });
            mockRolesModel.replaceOrganizationUserRoleSet.mockResolvedValueOnce(
                {
                    systemRole: OrganizationMemberRole.VIEWER,
                    customRoleUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
                },
            );

            const result = await service.upsertUserAsCode(
                mockAccount,
                'test-org-uuid',
                userAsCode({
                    email: 'multi@example.com',
                    role: {
                        type: 'system',
                        name: OrganizationMemberRole.VIEWER,
                    },
                    additionalRoles: [
                        { type: 'custom', name: 'Roadmap viewer' },
                    ],
                }),
            );

            expect(result.action).toBe(PromotionAction.UPDATE);
            expect(
                mockRolesModel.replaceOrganizationUserRoleSet,
            ).toHaveBeenCalledWith('test-org-uuid', 'existing-user-uuid', {
                systemRole: OrganizationMemberRole.VIEWER,
                customRoleUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
            });
            expect(
                mockRolesModel.upsertOrganizationUserRoleAssignment,
            ).not.toHaveBeenCalled();
        });

        it('rejects non-portable authentication state', async () => {
            await expect(
                service.upsertUserAsCode(mockAccount, 'test-org-uuid', {
                    ...userAsCode(),
                    pending: false,
                } as UserAsCode),
            ).rejects.toThrow('Unknown user fields: pending');
        });

        it('stages a missing user without sending an invitation by default', async () => {
            const auditLogSpy = vi
                .spyOn(winston, 'logAuditEvent')
                .mockImplementation(() => {});
            mockUserModel.findUserByEmail.mockResolvedValueOnce(undefined);
            mockUserModel.createPendingUser.mockResolvedValueOnce(pendingUser);
            mockUserModel.getUserDetailsByUuid
                .mockResolvedValueOnce(pendingUser)
                .mockResolvedValueOnce(pendingUser);

            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode(),
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.CREATE,
                lifecycle: UserAsCodeLifecycleStatus.AWAITING_AUTHENTICATION,
                invitation: UserAsCodeInvitationStatus.NOT_REQUESTED,
            });
            expect(mockUserModel.createPendingUser).toHaveBeenCalledWith(
                'test-org-uuid',
                {
                    email: 'new-user@example.com',
                    firstName: '',
                    lastName: '',
                    role: OrganizationMemberRole.MEMBER,
                },
                true,
            );
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'user_created',
                    resource: expect.objectContaining({
                        metadata: expect.objectContaining({
                            email: 'new-user@example.com',
                            basis: 'user_as_code',
                        }),
                    }),
                }),
            );
            expect(mockEmailClient.sendInviteEmail).not.toHaveBeenCalled();
        });

        it('reports an authenticated user as ready', async () => {
            const authenticatedUser = {
                ...pendingUser,
                isPending: false,
            };
            mockUserModel.findUserByEmail.mockResolvedValueOnce(
                authenticatedUser,
            );
            mockUserModel.getUserDetailsByUuid.mockResolvedValueOnce(
                authenticatedUser,
            );

            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode(),
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.NO_CHANGES,
                lifecycle: UserAsCodeLifecycleStatus.READY,
                invitation: UserAsCodeInvitationStatus.NOT_REQUESTED,
            });
        });

        it('stages a missing user with supplied names', async () => {
            mockUserModel.findUserByEmail.mockResolvedValueOnce(undefined);
            mockUserModel.createPendingUser.mockResolvedValueOnce(pendingUser);
            mockUserModel.getUserDetailsByUuid
                .mockResolvedValueOnce(pendingUser)
                .mockResolvedValueOnce(pendingUser);

            await service.upsertUserAsCode(
                mockAccount,
                'test-org-uuid',
                userAsCode({ firstName: ' José ', lastName: 'Müller' }),
            );

            expect(mockUserModel.createPendingUser).toHaveBeenCalledWith(
                'test-org-uuid',
                expect.objectContaining({
                    firstName: 'José',
                    lastName: 'Müller',
                }),
                true,
            );
        });

        it.each([
            { names: {}, action: PromotionAction.NO_CHANGES },
            {
                names: { firstName: 'Existing', lastName: 'Name' },
                action: PromotionAction.NO_CHANGES,
            },
            {
                names: { firstName: 'José' },
                action: PromotionAction.UPDATE,
            },
            {
                names: { lastName: 'Müller' },
                action: PromotionAction.UPDATE,
            },
            {
                names: { firstName: '', lastName: '' },
                action: PromotionAction.UPDATE,
            },
        ])('reconciles name-only changes: %j', async ({ names, action }) => {
            const existingUser = {
                ...pendingUser,
                isPending: false,
                firstName: 'Existing',
                lastName: 'Name',
            };
            mockUserModel.findUserByEmail.mockResolvedValueOnce(existingUser);
            mockUserModel.getUserDetailsByUuid.mockResolvedValueOnce(
                existingUser,
            );

            const result = await service.upsertUserAsCode(
                mockAccount,
                'test-org-uuid',
                userAsCode(names),
            );

            expect(result.action).toBe(action);
            if (action === PromotionAction.UPDATE) {
                expect(mockUserModel.updateUser).toHaveBeenCalledWith(
                    existingUser.userUuid,
                    existingUser.email,
                    names,
                );
            } else {
                expect(mockUserModel.updateUser).not.toHaveBeenCalled();
            }
            expect(
                mockRolesModel.upsertOrganizationUserRoleAssignment,
            ).not.toHaveBeenCalled();
        });

        it('updates names without reactivating a disabled user', async () => {
            const disabledUser = { ...pendingUser, isActive: false };
            mockUserModel.findUserByEmail.mockResolvedValueOnce(disabledUser);
            mockUserModel.getUserDetailsByUuid.mockResolvedValueOnce(
                disabledUser,
            );

            const result = await service.upsertUserAsCode(
                mockAccount,
                'test-org-uuid',
                userAsCode({ disabled: true, firstName: 'José' }),
            );

            expect(result.action).toBe(PromotionAction.UPDATE);
            expect(mockUserModel.updateUser).toHaveBeenCalledWith(
                disabledUser.userUuid,
                disabledUser.email,
                { firstName: 'José' },
            );
        });

        it('applies names when adopting a user without an organization', async () => {
            mockUserModel.findUserByEmail.mockResolvedValueOnce({
                ...pendingUser,
                organizationUuid: undefined,
            });
            mockUserModel.getUserDetailsByUuid
                .mockResolvedValueOnce(pendingUser)
                .mockResolvedValueOnce(pendingUser);

            const result = await service.upsertUserAsCode(
                mockAccount,
                'test-org-uuid',
                userAsCode({ lastName: 'Müller' }),
            );

            expect(result.action).toBe(PromotionAction.CREATE);
            expect(mockUserModel.joinOrg).toHaveBeenCalled();
            expect(mockUserModel.updateUser).toHaveBeenCalledWith(
                pendingUser.userUuid,
                pendingUser.email,
                { lastName: 'Müller' },
            );
        });

        it('replaces, not adopts, a user without an organization or verified email', async () => {
            mockUserModel.findUserByEmail.mockResolvedValueOnce({
                ...pendingUser,
                userUuid: 'pre-registered-user-uuid',
                organizationUuid: undefined,
            });
            mockUserModel.deleteUnclaimedUser.mockResolvedValueOnce(true);
            mockUserModel.createPendingUser.mockResolvedValueOnce(pendingUser);
            mockUserModel.getUserDetailsByUuid
                .mockResolvedValueOnce(pendingUser)
                .mockResolvedValueOnce(pendingUser);

            const result = await service.upsertUserAsCode(
                mockAccount,
                'test-org-uuid',
                userAsCode(),
            );

            expect(result.action).toBe(PromotionAction.CREATE);
            expect(mockUserModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                'pre-registered-user-uuid',
            );
            expect(mockUserModel.joinOrg).not.toHaveBeenCalled();
            expect(mockUserModel.createPendingUser).toHaveBeenCalled();
        });

        it('refuses to update a user in another organization', async () => {
            mockUserModel.findUserByEmail.mockResolvedValueOnce({
                ...pendingUser,
                organizationUuid: 'another-org',
            });

            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode({ firstName: 'José' }),
                ),
            ).rejects.toThrow(
                'Email is already used by a user in another organization',
            );
            expect(mockUserModel.updateUser).not.toHaveBeenCalled();
        });

        it.each(
            [null, 1, [], {}, '<b>José</b>'].map((firstName) => ({
                firstName,
            })),
        )('rejects an invalid name: %j', async ({ firstName }) => {
            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode({ firstName } as Partial<UserAsCode>),
                ),
            ).rejects.toThrow('User names must be strings without < or >');
            expect(mockUserModel.findUserByEmail).not.toHaveBeenCalled();
        });

        it('reconciles disabled state and reports authentication status', async () => {
            mockUserModel.findUserByEmail.mockResolvedValueOnce(pendingUser);
            mockUserModel.getUserDetailsByUuid.mockResolvedValueOnce({
                ...pendingUser,
                isActive: false,
            });

            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode({ disabled: true }),
                    true,
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.UPDATE,
                lifecycle: UserAsCodeLifecycleStatus.AWAITING_AUTHENTICATION,
                invitation: UserAsCodeInvitationStatus.SKIPPED_DISABLED,
            });
            expect(mockUserModel.updateUser).toHaveBeenCalledWith(
                pendingUser.userUuid,
                pendingUser.email,
                { isActive: false },
            );
            expect(mockEmailClient.sendInviteEmail).not.toHaveBeenCalled();
        });

        it('sends an opt-in invitation to an eligible staged user', async () => {
            mockUserModel.findUserByEmail.mockResolvedValueOnce(pendingUser);
            mockUserModel.getUserDetailsByUuid
                .mockResolvedValueOnce(pendingUser)
                .mockResolvedValueOnce(pendingUser);
            mockInviteLinkModel.hasValidInviteLink.mockResolvedValueOnce(false);
            mockInviteLinkModel.upsert.mockResolvedValueOnce({
                inviteCode: 'invite-code',
                inviteUrl: 'https://lightdash.example/invite/invite-code',
                expiresAt: new Date('2026-01-01'),
                organizationUuid: 'test-org-uuid',
                userUuid: pendingUser.userUuid,
                email: pendingUser.email,
                purpose: InviteLinkPurpose.Member,
            });

            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode(),
                    true,
                ),
            ).resolves.toStrictEqual({
                action: PromotionAction.NO_CHANGES,
                lifecycle: UserAsCodeLifecycleStatus.AWAITING_AUTHENTICATION,
                invitation: UserAsCodeInvitationStatus.SENT,
            });
            expect(mockEmailClient.sendInviteEmail).toHaveBeenCalledOnce();
        });

        it('refuses to disable or demote the last usable admin', async () => {
            const admin = {
                ...pendingUser,
                userUuid: 'admin-user-uuid',
                email: 'admin@example.com',
                role: OrganizationMemberRole.ADMIN,
                isPending: false,
            };
            mockUserModel.findUserByEmail.mockResolvedValueOnce(admin);
            mockOrganizationMemberProfileModel.getOrganizationAdmins.mockResolvedValueOnce(
                [admin],
            );

            await expect(
                service.upsertUserAsCode(
                    mockAccount,
                    'test-org-uuid',
                    userAsCode({
                        email: admin.email,
                        role: {
                            type: 'system',
                            name: OrganizationMemberRole.EDITOR,
                        },
                    }),
                ),
            ).rejects.toThrow(
                'Organization must have at least one enabled authenticated admin',
            );
        });

        it('requires organization-member permissions', async () => {
            await expect(
                service.getUsersAsCode(mockAccountNoAccess, 'test-org-uuid'),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    describe('organization role scope delegation', () => {
        const organizationRole = {
            ...mockCustomRole,
            level: 'organization' as const,
        };

        beforeEach(() => {
            mockRolesModel.getRoleByUuid.mockResolvedValue(organizationRole);
            mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                ...organizationRole,
                roleUuid: 'limited-org-manager-role',
                scopes: ['manage:Organization'],
            });
        });

        it('rejects scopes that exceed the caller permissions', async () => {
            await expect(
                service.addScopesToRole(
                    limitedOrganizationManagerAccount(),
                    organizationRole.roleUuid,
                    { scopeNames: ['manage:OrganizationMemberProfile'] },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(mockRolesModel.addScopesToRole).not.toHaveBeenCalled();
        });

        it('allows a weaker scope covered by the caller permissions', async () => {
            await expect(
                service.addScopesToRole(
                    limitedOrganizationManagerAccount(),
                    organizationRole.roleUuid,
                    { scopeNames: ['view:Organization'] },
                ),
            ).resolves.toBeUndefined();
            expect(mockRolesModel.addScopesToRole).toHaveBeenCalledOnce();
        });
    });

    describe('role sets', () => {
        const orgUuid = 'test-org-uuid';
        const projectUuid = 'test-project-uuid';
        const CUSTOM_ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        const CUSTOM_PROJECT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
        const orgRoleWithScopes = {
            ...mockCustomRole,
            roleUuid: CUSTOM_ORG,
            level: 'organization' as const,
            scopes: ['view:Organization'],
        };
        const projectRoleWithScopes = {
            ...mockCustomRole,
            roleUuid: CUSTOM_PROJECT,
            level: 'project' as const,
            scopes: ['manage:Project'],
        };

        beforeEach(() => {
            mockFeatureFlagModel.get.mockResolvedValue({
                id: 'custom-roles',
                enabled: true,
            });
            mockRolesModel.getOrganizationUserRoleSet.mockResolvedValue({
                systemRole: OrganizationMemberRole.VIEWER,
                customRoleUuids: [],
            });
            mockRolesModel.getProjectUserRoleSet.mockResolvedValue({
                systemRole: null,
                customRoleUuids: [],
            });
            mockRolesModel.getProjectGroupRoleSet.mockResolvedValue({
                systemRole: null,
                customRoleUuids: [],
            });
            mockRolesModel.getProjectAccessByUserUuid.mockResolvedValue([]);
            mockRolesModel.getRoleWithScopesByUuid.mockImplementation(
                async (roleUuid: unknown) => {
                    if (roleUuid === CUSTOM_ORG) return orgRoleWithScopes;
                    if (roleUuid === CUSTOM_PROJECT)
                        return projectRoleWithScopes;
                    return {
                        ...mockCustomRole,
                        roleUuid,
                        scopes: ['view:Organization'],
                    };
                },
            );
        });

        it('rejects role-set writes when custom roles are disabled', async () => {
            mockFeatureFlagModel.get.mockResolvedValue({
                id: 'custom-roles',
                enabled: false,
            });
            await expect(
                service.replaceOrganizationUserRoleSet(
                    mockAccount,
                    orgUuid,
                    'u',
                    {
                        systemRole: OrganizationMemberRole.VIEWER,
                        customRoleUuids: [],
                    },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                mockRolesModel.replaceOrganizationUserRoleSet,
            ).not.toHaveBeenCalled();
        });

        it('rejects an empty set', async () => {
            await expect(
                service.replaceOrganizationUserRoleSet(
                    mockAccount,
                    orgUuid,
                    'u',
                    {
                        systemRole: null,
                        customRoleUuids: [],
                    },
                ),
            ).rejects.toBeInstanceOf(ParameterError);
        });

        it('rejects a custom role from another organization', async () => {
            mockRolesModel.getRoleWithScopesByUuid.mockResolvedValueOnce({
                ...orgRoleWithScopes,
                organizationUuid: 'other-org',
            });
            await expect(
                service.replaceOrganizationUserRoleSet(
                    mockAccount,
                    orgUuid,
                    'u',
                    {
                        systemRole: null,
                        customRoleUuids: [CUSTOM_ORG],
                    },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });

        it('rejects a project-level custom role at organization level', async () => {
            await expect(
                service.replaceOrganizationUserRoleSet(
                    mockAccount,
                    orgUuid,
                    'u',
                    {
                        systemRole: null,
                        customRoleUuids: [CUSTOM_PROJECT],
                    },
                ),
            ).rejects.toBeInstanceOf(ParameterError);
        });

        it('rejects a set whose scope union exceeds the caller permissions', async () => {
            mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                ...orgRoleWithScopes,
                roleUuid: 'limited-org-manager-role',
                scopes: ['manage:Organization'],
            });
            await expect(
                service.replaceOrganizationUserRoleSet(
                    limitedOrganizationManagerAccount(),
                    orgUuid,
                    'u',
                    {
                        systemRole: OrganizationMemberRole.ADMIN,
                        customRoleUuids: [],
                    },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                mockRolesModel.replaceOrganizationUserRoleSet,
            ).not.toHaveBeenCalled();
        });

        it('replaces the set inside a transaction and audits the change', async () => {
            mockRolesModel.getOrganizationUserRoleSet
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.ADMIN,
                    customRoleUuids: [],
                }) // caller (delegation)
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.VIEWER,
                    customRoleUuids: [],
                }); // before
            mockRolesModel.replaceOrganizationUserRoleSet.mockResolvedValueOnce(
                {
                    systemRole: OrganizationMemberRole.VIEWER,
                    customRoleUuids: [CUSTOM_ORG],
                },
            );

            const result = await service.replaceOrganizationUserRoleSet(
                mockAccount,
                orgUuid,
                'target-user',
                {
                    systemRole: OrganizationMemberRole.VIEWER,
                    customRoleUuids: [CUSTOM_ORG],
                },
            );

            expect(
                mockRolesModel.replaceOrganizationUserRoleSet,
            ).toHaveBeenCalledWith(orgUuid, 'target-user', {
                systemRole: OrganizationMemberRole.VIEWER,
                customRoleUuids: [CUSTOM_ORG],
            });
            expect(result).toEqual({
                systemRole: OrganizationMemberRole.VIEWER,
                customRoleUuids: [CUSTOM_ORG],
            });
            expect(mockAnalytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'organization_role_set.replaced',
                    properties: expect.objectContaining({
                        organizationUuid: orgUuid,
                        userUuid: 'target-user',
                        source: 'api',
                        addedCount: 1,
                        removedCount: 0,
                    }),
                }),
            );
        });

        it('surfaces the model last-admin guard and does not audit a rejected replace', async () => {
            mockRolesModel.getOrganizationUserRoleSet
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.ADMIN,
                    customRoleUuids: [],
                })
                .mockResolvedValueOnce({
                    systemRole: OrganizationMemberRole.ADMIN,
                    customRoleUuids: [],
                });
            mockRolesModel.replaceOrganizationUserRoleSet.mockRejectedValueOnce(
                new ForbiddenError('Organization must have at least one admin'),
            );

            await expect(
                service.replaceOrganizationUserRoleSet(
                    mockAccount,
                    orgUuid,
                    'target-user',
                    {
                        systemRole: OrganizationMemberRole.EDITOR,
                        customRoleUuids: [],
                    },
                ),
            ).rejects.toThrow('at least one admin');
            expect(mockAnalytics.track).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'organization_role_set.replaced',
                }),
            );
        });

        it('rejects a project set whose scopes exceed the caller ability', async () => {
            // caller ability lacks manage:SqlRunner
            mockRolesModel.getRoleWithScopesByUuid.mockResolvedValueOnce({
                ...projectRoleWithScopes,
                scopes: ['manage:SqlRunner'],
            });
            await expect(
                service.replaceProjectUserRoleSet(
                    mockAccount,
                    projectUuid,
                    'u',
                    {
                        systemRole: null,
                        customRoleUuids: [CUSTOM_PROJECT],
                    },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                mockRolesModel.replaceProjectUserRoleSet,
            ).not.toHaveBeenCalled();
        });

        it('rejects a project set for a user outside the project organization', async () => {
            mockUserModel.getUserDetailsByUuid.mockResolvedValueOnce({
                firstName: 'Other',
                lastName: 'Org',
                organizationUuid: 'other-org',
            });
            await expect(
                service.replaceProjectUserRoleSet(
                    mockAccount,
                    projectUuid,
                    'u',
                    {
                        systemRole: null,
                        customRoleUuids: [CUSTOM_PROJECT],
                    },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                mockRolesModel.replaceProjectUserRoleSet,
            ).not.toHaveBeenCalled();
        });

        it('rejects a project group set for a group outside the project organization', async () => {
            mockGroupsModel.getGroup.mockResolvedValueOnce({
                groupUuid: 'g',
                name: 'G',
                organizationUuid: 'other-org',
            });
            await expect(
                service.replaceProjectGroupRoleSet(
                    mockAccount,
                    projectUuid,
                    'g',
                    {
                        systemRole: null,
                        customRoleUuids: [CUSTOM_PROJECT],
                    },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                mockRolesModel.replaceProjectGroupRoleSet,
            ).not.toHaveBeenCalled();
        });

        it('replaces a project group set and audits it', async () => {
            mockRolesModel.getProjectGroupRoleSet.mockResolvedValueOnce({
                systemRole: ProjectMemberRole.VIEWER,
                customRoleUuids: [],
            });
            mockRolesModel.replaceProjectGroupRoleSet.mockResolvedValueOnce({
                systemRole: null,
                customRoleUuids: [CUSTOM_PROJECT],
            });

            // custom-only set: manage:Project is covered by the caller's ability
            const result = await service.replaceProjectGroupRoleSet(
                mockAccount,
                projectUuid,
                'test-group-uuid',
                { systemRole: null, customRoleUuids: [CUSTOM_PROJECT] },
            );

            expect(
                mockRolesModel.replaceProjectGroupRoleSet,
            ).toHaveBeenCalledWith(projectUuid, 'test-group-uuid', {
                systemRole: null,
                customRoleUuids: [CUSTOM_PROJECT],
            });
            expect(result.customRoleUuids).toEqual([CUSTOM_PROJECT]);
            expect(mockAnalytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'project_group_role_set.replaced',
                }),
            );
        });
    });

    describe('deleteRole', () => {
        const dbError = (code: string) => {
            const error = new DatabaseError('violates foreign key', 0, 'error');
            error.code = code;
            return error;
        };

        it.each(['23503', '23001'])(
            'maps SQLSTATE %s from an assigned role to a ParameterError',
            async (code) => {
                mockRolesModel.getRoleByUuid.mockResolvedValue(mockCustomRole);
                mockRolesModel.deleteRole.mockRejectedValueOnce(dbError(code));

                await expect(
                    service.deleteRole(mockAccount, mockCustomRole.roleUuid),
                ).rejects.toThrow('Role cannot be deleted if assigned');
            },
        );

        it('rethrows unrelated database errors', async () => {
            mockRolesModel.getRoleByUuid.mockResolvedValue(mockCustomRole);
            mockRolesModel.deleteRole.mockRejectedValueOnce(dbError('42P01'));

            await expect(
                service.deleteRole(mockAccount, mockCustomRole.roleUuid),
            ).rejects.toBeInstanceOf(DatabaseError);
        });
    });

    describe('duplicateRole', () => {
        const organizationUuid = 'test-org-uuid';
        const newRoleName: CreateRole = {
            name: 'Duplicated Role',
            description: 'Duplicated Role Description',
        };

        describe('when duplicating a system role', () => {
            const systemRoleId = 'editor';

            beforeEach(() => {
                // Mock system role exists
                const systemRoles = getSystemRoles();
                const systemRole = systemRoles.find(
                    (r) => r.roleUuid === systemRoleId,
                );
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue(
                    systemRole,
                );
                mockRolesModel.createRole.mockResolvedValue(mockNewRole);
            });

            it('should duplicate a system role with a new name', async () => {
                const result = await service.duplicateRole(
                    mockAccount,
                    organizationUuid,
                    systemRoleId,
                    newRoleName,
                );

                // Should create role with the new name
                expect(mockRolesModel.createRole).toHaveBeenCalledWith(
                    organizationUuid,
                    {
                        name: newRoleName.name,
                        description: newRoleName.description,
                        level: 'project',
                        created_by: mockAccount.user?.id,
                    },
                    {}, // transaction object
                );

                // Should add scopes from the system role
                expect(mockRolesModel.addScopesToRole).toHaveBeenCalledWith(
                    mockNewRole.roleUuid,
                    expect.arrayContaining([
                        'view:Dashboard',
                        'view:Space',
                        'create:Space',
                    ]),
                    mockAccount.user?.id,
                    {}, // transaction object
                );

                // Should track analytics
                expect(mockAnalytics.track).toHaveBeenNthCalledWith(2, {
                    event: 'role.duplicated',
                    userId: mockAccount.user?.id,
                    properties: expect.objectContaining({
                        sourceRoleUuid: systemRoleId,
                        newRoleUuid: mockNewRole.roleUuid,
                        newRoleName: newRoleName.name,
                        isSourceSystemRole: true,
                        organizationUuid,
                    }),
                });

                expect(result.roleUuid).toBe(mockNewRole.roleUuid);
                expect(result.name).toBe(newRoleName.name);
            });

            it('should handle system role not found', async () => {
                const nonExistentRoleId = 'non-existent-system-role';
                // This is not a system role, so it will try to get it as a custom role
                mockRolesModel.getRoleWithScopesByUuid.mockRejectedValue(
                    new NotFoundError('Role not found'),
                );

                await expect(
                    service.duplicateRole(
                        mockAccount,
                        organizationUuid,
                        nonExistentRoleId,
                        newRoleName,
                    ),
                ).rejects.toThrow(NotFoundError);
            });
        });

        describe('when duplicating a custom role', () => {
            const customRoleId = 'custom-role-uuid';

            beforeEach(() => {
                mockRolesModel.getRoleByUuid.mockResolvedValue(mockCustomRole);
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue(
                    mockCustomRoleWithScopes,
                );
                mockRolesModel.createRole.mockResolvedValue(mockNewRole);
            });

            it('should duplicate a custom role with a new name', async () => {
                const result = await service.duplicateRole(
                    mockAccount,
                    organizationUuid,
                    customRoleId,
                    newRoleName,
                );

                // Should validate role ownership
                expect(
                    mockRolesModel.getRoleWithScopesByUuid,
                ).toHaveBeenCalledWith(customRoleId);

                // Should create role with the new name
                expect(mockRolesModel.createRole).toHaveBeenCalledWith(
                    organizationUuid,
                    {
                        name: newRoleName.name,
                        description: newRoleName.description,
                        level: 'project',
                        created_by: mockAccount.user?.id,
                    },
                    {}, // transaction object
                );

                // Should add scopes from the custom role
                expect(mockRolesModel.addScopesToRole).toHaveBeenCalledWith(
                    mockNewRole.roleUuid,
                    mockCustomRoleWithScopes.scopes,
                    mockAccount.user?.id,
                    {}, // transaction object
                );

                // Should track analytics
                expect(mockAnalytics.track).toHaveBeenNthCalledWith(2, {
                    event: 'role.duplicated',
                    userId: mockAccount.user?.id,
                    properties: expect.objectContaining({
                        sourceRoleUuid: customRoleId,
                        newRoleUuid: mockNewRole.roleUuid,
                        newRoleName: newRoleName.name,
                        isSourceSystemRole: false,
                        organizationUuid,
                    }),
                });

                expect(result.roleUuid).toBe(mockNewRole.roleUuid);
                expect(result.name).toBe(newRoleName.name);
                expect(result.scopes).toEqual(mockCustomRoleWithScopes.scopes);
            });

            it('should preserve the duplicated custom role level', async () => {
                const organizationRole = {
                    ...mockCustomRoleWithScopes,
                    level: 'organization' as const,
                };
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue(
                    organizationRole,
                );

                await service.duplicateRole(
                    mockAccount,
                    organizationUuid,
                    customRoleId,
                    newRoleName,
                );

                expect(mockRolesModel.createRole).toHaveBeenCalledWith(
                    organizationUuid,
                    expect.objectContaining({
                        level: 'organization',
                    }),
                    {},
                );
            });

            it('should forbid duplicating role from different organization', async () => {
                const roleFromDifferentOrg = {
                    ...mockCustomRoleWithScopes,
                    organizationUuid: 'different-org-uuid',
                };
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue(
                    roleFromDifferentOrg,
                );

                await expect(
                    service.duplicateRole(
                        mockAccount,
                        organizationUuid,
                        customRoleId,
                        newRoleName,
                    ),
                ).rejects.toThrow(ForbiddenError);
            });
        });

        describe('name validation', () => {
            const roleId = 'editor';

            beforeEach(() => {
                const systemRoles = getSystemRoles();
                const systemRole = systemRoles.find(
                    (r) => r.roleUuid === roleId,
                );
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue(
                    systemRole,
                );
                mockRolesModel.createRole.mockResolvedValue(mockNewRole);
            });

            it('should reject empty name', async () => {
                await expect(
                    service.duplicateRole(
                        mockAccount,
                        organizationUuid,
                        roleId,
                        { name: '' },
                    ),
                ).rejects.toThrow(ParameterError);
            });

            it('should reject name with only spaces', async () => {
                await expect(
                    service.duplicateRole(
                        mockAccount,
                        organizationUuid,
                        roleId,
                        { name: '   ' },
                    ),
                ).rejects.toThrow(ParameterError);
                await expect(
                    service.duplicateRole(
                        mockAccount,
                        organizationUuid,
                        roleId,
                        { name: '   ' },
                    ),
                ).rejects.toThrow('Role name cannot be empty');
            });

            it('should accept valid name', async () => {
                const validName = 'Valid Role Name 123';
                await service.duplicateRole(
                    mockAccount,
                    organizationUuid,
                    roleId,
                    { name: validName },
                );

                expect(mockRolesModel.createRole).toHaveBeenCalledWith(
                    organizationUuid,
                    expect.objectContaining({
                        name: validName,
                        level: 'project',
                    }),
                    {}, // transaction object
                );
            });
        });

        describe('authorization', () => {
            const roleId = 'editor';

            beforeEach(() => {
                const systemRoles = getSystemRoles();
                const systemRole = systemRoles.find(
                    (r) => r.roleUuid === roleId,
                );
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue(
                    systemRole,
                );
                mockRolesModel.createRole.mockResolvedValue(mockNewRole);
            });

            it('should forbid users from different organization', async () => {
                const accountDifferentOrg = {
                    ...mockAccount,
                    organization: {
                        ...mockAccount.organization!,
                        organizationUuid: 'different-org-uuid',
                    },
                };

                await expect(
                    service.duplicateRole(
                        accountDifferentOrg,
                        organizationUuid,
                        roleId,
                        newRoleName,
                    ),
                ).rejects.toThrow(ForbiddenError);
            });

            it('should forbid users without manage permission', async () => {
                await expect(
                    service.duplicateRole(
                        mockAccountNoAccess,
                        organizationUuid,
                        roleId,
                        newRoleName,
                    ),
                ).rejects.toThrow(ForbiddenError);
            });
        });
    });

    describe('getRolesByOrganizationUuid', () => {
        const organizationUuid = 'test-org-uuid';
        beforeEach(() => {
            vi.clearAllMocks();
            mockRolesModel.getRolesByOrganizationUuid.mockResolvedValue([]);
        });

        it('allows organization admins to view roles without fetching projects', async () => {
            // mockAccount by default can manage Organization
            await service.getRolesByOrganizationUuid(
                mockAccount,
                organizationUuid,
                false,
            );

            expect(
                mockProjectModel.getAllByOrganizationUuid,
            ).not.toHaveBeenCalled();
            expect(
                mockRolesModel.getRolesByOrganizationUuid,
            ).toHaveBeenCalledWith(organizationUuid, undefined);
        });

        it('allows users who can manage at least one project in the organization to view roles', async () => {
            const accountProjectManager = {
                ...mockAccount,
                user: {
                    ...mockAccount.user,
                    // Use defineUserAbility: cannot manage Organization (MEMBER), but can manage a specific Project (ADMIN on proj-2)
                    role: OrganizationMemberRole.MEMBER,
                    ability: defineUserAbility(
                        {
                            userUuid: mockAccount.user.userUuid,
                            role: OrganizationMemberRole.MEMBER,
                            organizationUuid,
                            roleUuid: undefined,
                        },
                        [
                            {
                                projectUuid: 'proj-2',
                                role: ProjectMemberRole.ADMIN,
                                userUuid: mockAccount.user.userUuid,
                                roleUuid: undefined,
                            },
                        ],
                    ),
                },
            };

            await service.getRolesByOrganizationUuid(
                accountProjectManager,
                organizationUuid,
                false,
            );

            expect(
                mockProjectModel.getAllByOrganizationUuid,
            ).toHaveBeenCalledWith(organizationUuid);
            expect(
                mockRolesModel.getRolesByOrganizationUuid,
            ).toHaveBeenCalledWith(organizationUuid, undefined);
        });

        it('throws ForbiddenError if user cannot manage organization nor any project within it', async () => {
            await expect(
                service.getRolesByOrganizationUuid(
                    mockAccountNoAccess,
                    organizationUuid,
                    false,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(
                mockProjectModel.getAllByOrganizationUuid,
            ).toHaveBeenCalledWith(organizationUuid);
            expect(
                mockRolesModel.getRolesByOrganizationUuid,
            ).not.toHaveBeenCalled();
        });
    });

    describe('admin notification integration', () => {
        const organizationUuid = 'test-org-uuid';
        const userUuid = 'target-user-uuid';
        const projectUuid = 'test-project-uuid';

        beforeEach(() => {
            vi.clearAllMocks();
            mockUserModel.getUserDetailsByUuid.mockResolvedValue({
                userUuid,
                firstName: 'Target',
                lastName: 'User',
                role: OrganizationMemberRole.MEMBER,
                organizationUuid,
            });
            mockRolesModel.getOrganizationAdmins.mockResolvedValue([
                'admin-uuid-1',
            ]);
            mockRolesModel.getProjectAccessByUserUuid.mockResolvedValue([]);
            mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                roleUuid: OrganizationMemberRole.ADMIN,
                name: OrganizationMemberRole.ADMIN,
                scopes: [],
                ownerType: 'system',
            });
        });

        describe('upsertOrganizationUserRoleAssignment', () => {
            it('rejects a role that exceeds the caller permissions', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    roleUuid: 'limited-org-manager-role',
                    organizationUuid,
                    level: 'organization',
                    scopes: ['manage:Organization'],
                });

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        limitedOrganizationManagerAccount(),
                        organizationUuid,
                        userUuid,
                        { roleId: OrganizationMemberRole.ADMIN },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    mockRolesModel.upsertOrganizationUserRoleAssignment,
                ).not.toHaveBeenCalled();
            });

            it('rejects a custom role that exceeds the caller permissions', async () => {
                mockRolesModel.getRoleWithScopesByUuid
                    .mockResolvedValueOnce({
                        ...mockCustomRoleWithScopes,
                        level: 'organization',
                        scopes: ['manage:OrganizationMemberProfile'],
                    })
                    .mockResolvedValueOnce({
                        roleUuid: 'limited-org-manager-role',
                        organizationUuid,
                        level: 'organization',
                        scopes: ['manage:Organization'],
                    });

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        limitedOrganizationManagerAccount(),
                        organizationUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    mockRolesModel.upsertOrganizationUserRoleAssignment,
                ).not.toHaveBeenCalled();
            });

            it('allows a weaker system role covered by a custom-role caller', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    roleUuid: 'limited-org-manager-role',
                    organizationUuid,
                    level: 'organization',
                    scopes: [
                        'manage:Organization',
                        ...getOrganizationMemberRolePermissions(
                            OrganizationMemberRole.EDITOR,
                        ),
                    ],
                });

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        limitedOrganizationManagerAccount(),
                        organizationUuid,
                        userUuid,
                        { roleId: OrganizationMemberRole.VIEWER },
                    ),
                ).resolves.toMatchObject({
                    roleId: OrganizationMemberRole.VIEWER,
                });
            });

            it('allows an equal custom role covered by the caller', async () => {
                mockRolesModel.getRoleWithScopesByUuid
                    .mockResolvedValueOnce({
                        ...mockCustomRoleWithScopes,
                        level: 'organization',
                        organizationUuid,
                        scopes: ['manage:Organization'],
                    })
                    .mockResolvedValueOnce({
                        roleUuid: 'limited-org-manager-role',
                        organizationUuid,
                        level: 'organization',
                        scopes: ['manage:Organization'],
                    });

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        limitedOrganizationManagerAccount(),
                        organizationUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).resolves.toMatchObject({
                    roleId: mockCustomRoleWithScopes.roleUuid,
                });
            });

            it('should call notifyOrgAdminRoleChange when assigning org role', async () => {
                await service.upsertOrganizationUserRoleAssignment(
                    mockAccount,
                    organizationUuid,
                    userUuid,
                    { roleId: OrganizationMemberRole.ADMIN },
                );

                expect(
                    mockAdminNotificationService.notifyOrgAdminRoleChange,
                ).toHaveBeenCalledWith(
                    mockAccount,
                    userUuid,
                    organizationUuid,
                    OrganizationMemberRole.MEMBER,
                    OrganizationMemberRole.ADMIN,
                );
            });

            it('should not throw if notification fails', async () => {
                mockAdminNotificationService.notifyOrgAdminRoleChange.mockRejectedValueOnce(
                    new Error('Notification failed'),
                );

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        mockAccount,
                        organizationUuid,
                        userUuid,
                        { roleId: OrganizationMemberRole.ADMIN },
                    ),
                ).resolves.not.toThrow();
            });

            it('should assign an organization-level custom role to a user', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    ...mockCustomRoleWithScopes,
                    level: 'organization',
                    scopes: ['manage:OrganizationDesign'],
                });

                const result =
                    await service.upsertOrganizationUserRoleAssignment(
                        mockAccount,
                        organizationUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    );

                expect(
                    mockRolesModel.upsertOrganizationUserRoleAssignment,
                ).toHaveBeenCalledWith(
                    organizationUuid,
                    userUuid,
                    mockCustomRoleWithScopes.roleUuid,
                );
                expect(result).toMatchObject({
                    roleId: mockCustomRoleWithScopes.roleUuid,
                    roleName: mockCustomRoleWithScopes.name,
                    ownerType: 'user',
                    assigneeType: 'user',
                });
                expect(
                    mockAdminNotificationService.notifyOrgAdminRoleChange,
                ).not.toHaveBeenCalled();
            });

            it('should reject project-level custom roles at organization level', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    ...mockCustomRoleWithScopes,
                    level: 'project',
                    scopes: ['view:Dashboard'],
                });

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        mockAccount,
                        organizationUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).rejects.toThrow(ParameterError);
            });

            it('should reject custom roles belonging to another organization', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    ...mockCustomRoleWithScopes,
                    level: 'organization',
                    organizationUuid: 'another-org-uuid',
                    scopes: ['manage:OrganizationDesign'],
                });

                await expect(
                    service.upsertOrganizationUserRoleAssignment(
                        mockAccount,
                        organizationUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).rejects.toThrow(ForbiddenError);
            });
        });

        describe('upsertOrganizationUserRoleAssignment ceiling stays strict regardless of pat-scope-authoritative', () => {
            // Mirrors limitedOrganizationManagerAccount's own ceiling: covers
            // MEMBER's base scopes but never manage:PersonalAccessToken. The
            // service no longer reads this flag for the ceiling decision — both
            // mock values must still reject (config-derived token access is
            // still self-escalation via an invited/assigned role: #26771).
            const buildPatScopeService = (patScopeAuthoritative: boolean) =>
                new RolesService({
                    lightdashConfig: {
                        customRoles: { enabled: false },
                        auth: {
                            pat: {
                                enabled: true,
                                allowedOrgRoles: Object.values(
                                    OrganizationMemberRole,
                                ),
                            },
                        },
                    } as LightdashConfig,
                    licenseService: {
                        getLicenseStatus: () => ({
                            hasLicenseKey: true,
                            valid: true,
                        }),
                    } as LicenseService,
                    analytics: mockAnalytics as unknown as LightdashAnalytics,
                    rolesModel: mockRolesModel as unknown as RolesModel,
                    userModel: mockUserModel as unknown as UserModel,
                    organizationModel:
                        mockOrganizationModel as unknown as OrganizationModel,
                    groupsModel: mockGroupsModel as unknown as GroupsModel,
                    projectModel: mockProjectModel as unknown as ProjectModel,
                    emailClient: mockEmailClient as unknown as EmailClient,
                    adminNotificationService:
                        mockAdminNotificationService as unknown as AdminNotificationService,
                    inviteLinkModel:
                        mockInviteLinkModel as unknown as InviteLinkModel,
                    organizationMemberProfileModel:
                        mockOrganizationMemberProfileModel as unknown as OrganizationMemberProfileModel,
                    featureFlagModel: {
                        get: vi.fn(async ({ featureFlagId }) => ({
                            id: featureFlagId,
                            enabled:
                                featureFlagId ===
                                CommercialFeatureFlags.PatScopeAuthoritative
                                    ? patScopeAuthoritative
                                    : true,
                        })),
                    } as unknown as FeatureFlagModel,
                });

            it('flag off: rejects a config-token-carrying system role for a token-restricted caller', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    roleUuid: 'limited-org-manager-role',
                    organizationUuid,
                    level: 'organization',
                    scopes: getOrganizationMemberRolePermissions(
                        OrganizationMemberRole.MEMBER,
                    ),
                });

                await expect(
                    buildPatScopeService(
                        false,
                    ).upsertOrganizationUserRoleAssignment(
                        limitedOrganizationManagerAccount(),
                        organizationUuid,
                        userUuid,
                        { roleId: OrganizationMemberRole.MEMBER },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    mockRolesModel.upsertOrganizationUserRoleAssignment,
                ).not.toHaveBeenCalled();
            });

            it('flag on: still rejects the same token-restricted caller — the ceiling does not relax', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    roleUuid: 'limited-org-manager-role',
                    organizationUuid,
                    level: 'organization',
                    scopes: getOrganizationMemberRolePermissions(
                        OrganizationMemberRole.MEMBER,
                    ),
                });

                await expect(
                    buildPatScopeService(
                        true,
                    ).upsertOrganizationUserRoleAssignment(
                        limitedOrganizationManagerAccount(),
                        organizationUuid,
                        userUuid,
                        { roleId: OrganizationMemberRole.MEMBER },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    mockRolesModel.upsertOrganizationUserRoleAssignment,
                ).not.toHaveBeenCalled();
            });
        });

        describe('upsertProjectUserRoleAssignment', () => {
            it('should call notifyProjectAdminRoleChange when assigning project role', async () => {
                await service.upsertProjectUserRoleAssignment(
                    mockAccount,
                    projectUuid,
                    userUuid,
                    { roleId: ProjectMemberRole.ADMIN },
                );

                expect(
                    mockAdminNotificationService.notifyProjectAdminRoleChange,
                ).toHaveBeenCalledWith({
                    account: mockAccount,
                    targetUserUuid: userUuid,
                    projectUuid,
                    organizationUuid,
                    previousRole: null,
                    newRole: ProjectMemberRole.ADMIN,
                });
            });

            it('should not throw if notification fails', async () => {
                mockAdminNotificationService.notifyProjectAdminRoleChange.mockRejectedValueOnce(
                    new Error('Notification failed'),
                );

                await expect(
                    service.upsertProjectUserRoleAssignment(
                        mockAccount,
                        projectUuid,
                        userUuid,
                        { roleId: ProjectMemberRole.ADMIN },
                    ),
                ).resolves.not.toThrow();
            });

            it('should reject organization-level custom roles at project level', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    ...mockCustomRoleWithScopes,
                    level: 'organization',
                    scopes: ['manage:OrganizationDesign'],
                });

                await expect(
                    service.upsertProjectUserRoleAssignment(
                        mockAccount,
                        projectUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).rejects.toThrow(ParameterError);
            });

            it('should reject custom roles belonging to another organization', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    ...mockCustomRoleWithScopes,
                    level: 'project',
                    organizationUuid: 'another-org-uuid',
                    scopes: ['view:Dashboard'],
                });

                await expect(
                    service.upsertProjectUserRoleAssignment(
                        mockAccount,
                        projectUuid,
                        userUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    mockRolesModel.upsertCustomRoleProjectAccess,
                ).not.toHaveBeenCalled();
            });

            it('should reject assigning a user from another organization', async () => {
                mockUserModel.getUserDetailsByUuid.mockResolvedValue({
                    userUuid,
                    firstName: 'Target',
                    lastName: 'User',
                    role: OrganizationMemberRole.MEMBER,
                    organizationUuid: 'another-org-uuid',
                });

                await expect(
                    service.upsertProjectUserRoleAssignment(
                        mockAccount,
                        projectUuid,
                        userUuid,
                        { roleId: ProjectMemberRole.ADMIN },
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    mockRolesModel.upsertSystemRoleProjectAccess,
                ).not.toHaveBeenCalled();
            });
        });

        describe('upsertProjectGroupRoleAssignment', () => {
            const groupUuid = 'test-group-uuid';

            beforeEach(() => {
                mockGroupsModel.getGroup.mockResolvedValue({
                    uuid: groupUuid,
                    name: 'Test Group',
                    organizationUuid,
                });
            });

            it('should assign a system role to a group in the same organization', async () => {
                await service.upsertProjectGroupRoleAssignment(
                    mockAccount,
                    projectUuid,
                    groupUuid,
                    { roleId: ProjectMemberRole.VIEWER },
                );

                expect(
                    mockRolesModel.upsertSystemRoleGroupAccess,
                ).toHaveBeenCalledWith(
                    groupUuid,
                    projectUuid,
                    ProjectMemberRole.VIEWER,
                );
            });

            it('should reject groups belonging to another organization', async () => {
                mockGroupsModel.getGroup.mockResolvedValue({
                    uuid: groupUuid,
                    name: 'Foreign Group',
                    organizationUuid: 'another-org-uuid',
                });

                await expect(
                    service.upsertProjectGroupRoleAssignment(
                        mockAccount,
                        projectUuid,
                        groupUuid,
                        { roleId: ProjectMemberRole.VIEWER },
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    mockRolesModel.upsertSystemRoleGroupAccess,
                ).not.toHaveBeenCalled();
            });

            it('should reject custom roles belonging to another organization', async () => {
                mockRolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                    ...mockCustomRoleWithScopes,
                    level: 'project',
                    organizationUuid: 'another-org-uuid',
                    scopes: ['view:Dashboard'],
                });

                await expect(
                    service.upsertProjectGroupRoleAssignment(
                        mockAccount,
                        projectUuid,
                        groupUuid,
                        { roleId: mockCustomRoleWithScopes.roleUuid },
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    mockRolesModel.upsertCustomRoleGroupAccess,
                ).not.toHaveBeenCalled();
            });
        });

        describe('assignRoleToGroup', () => {
            const groupUuid = 'test-group-uuid';

            beforeEach(() => {
                mockRolesModel.getRoleByUuid.mockResolvedValue(mockCustomRole);
                mockGroupsModel.getGroup.mockResolvedValue({
                    uuid: groupUuid,
                    name: 'Test Group',
                    organizationUuid,
                });
            });

            it('should assign a custom role to a group in the same organization', async () => {
                await service.assignRoleToGroup(
                    mockAccount,
                    groupUuid,
                    mockCustomRole.roleUuid,
                    projectUuid,
                );

                expect(mockRolesModel.assignRoleToGroup).toHaveBeenCalledWith(
                    groupUuid,
                    mockCustomRole.roleUuid,
                    projectUuid,
                );
            });

            it('should reject groups belonging to another organization', async () => {
                mockGroupsModel.getGroup.mockResolvedValue({
                    uuid: groupUuid,
                    name: 'Foreign Group',
                    organizationUuid: 'another-org-uuid',
                });

                await expect(
                    service.assignRoleToGroup(
                        mockAccount,
                        groupUuid,
                        mockCustomRole.roleUuid,
                        projectUuid,
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(mockRolesModel.assignRoleToGroup).not.toHaveBeenCalled();
            });

            it('should reject roles from a different organization than the project', async () => {
                mockProjectModel.getSummary.mockResolvedValue({
                    projectUuid,
                    organizationUuid: 'another-org-uuid',
                });

                await expect(
                    service.assignRoleToGroup(
                        mockAccount,
                        groupUuid,
                        mockCustomRole.roleUuid,
                        projectUuid,
                    ),
                ).rejects.toThrow(ForbiddenError);
                expect(mockRolesModel.assignRoleToGroup).not.toHaveBeenCalled();
            });
        });
    });
    describe("the Learn library's view of what a learner holds", () => {
        const sessionUser = (overrides: Record<string, unknown> = {}) =>
            ({
                userUuid: 'test-user-uuid',
                organizationUuid: 'test-org-uuid',
                role: OrganizationMemberRole.MEMBER,
                ...overrides,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            }) as any;

        beforeEach(() => {
            mockUserModel.getScopesHeldAnywhere.mockResolvedValue([
                'view:Dashboard',
                'manage:Space',
            ]);
            mockFeatureFlagModel.get.mockResolvedValue({ enabled: true });
        });

        afterEach(() => {
            mockUserModel.getScopesHeldAnywhere.mockReset();
            mockFeatureFlagModel.get.mockReset();
        });

        it('is every scope the learner holds anywhere', async () => {
            await expect(
                service.getLearnAccess(sessionUser()),
            ).resolves.toStrictEqual({
                scopes: ['view:Dashboard', 'manage:Space'],
            });
            expect(mockUserModel.getScopesHeldAnywhere).toHaveBeenCalledWith(
                'test-user-uuid',
                { includeCustomRoles: true },
            );
        });

        it('leaves custom roles out where they are not in force', async () => {
            mockFeatureFlagModel.get.mockResolvedValue({ enabled: false });
            await service.getLearnAccess(sessionUser());
            expect(mockUserModel.getScopesHeldAnywhere).toHaveBeenCalledWith(
                'test-user-uuid',
                { includeCustomRoles: false },
            );

            mockUserModel.getScopesHeldAnywhere.mockClear();
            await buildService(false).getLearnAccess(sessionUser());
            expect(mockUserModel.getScopesHeldAnywhere).toHaveBeenCalledWith(
                'test-user-uuid',
                { includeCustomRoles: false },
            );
        });
    });
});
