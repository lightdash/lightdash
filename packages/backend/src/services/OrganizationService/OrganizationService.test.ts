import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    LightdashInstallType,
    LightdashMode,
    OrganizationMemberRole,
    ProjectMemberRole,
    SignupMode,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { fromSession } from '../../auth/account';
import { fromApiKey } from '../../auth/account/account';
import { buildAccount } from '../../auth/account/account.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type LightdashConfig } from '../../config/parseConfig';
import Logger from '../../logging/logger';
import * as winston from '../../logging/winston';
import { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from '../../models/GroupsModel';
import { OnboardingModel } from '../../models/OnboardingModel/OnboardingModel';
import { OrganizationAllowedEmailDomainsModel } from '../../models/OrganizationAllowedEmailDomainsModel';
import { OrganizationMemberProfileModel } from '../../models/OrganizationMemberProfileModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { RolesModel } from '../../models/RolesModel';
import { UserModel } from '../../models/UserModel';
import { projectSummary } from '../ProjectService/ProjectService.mock';
import { SIGNUP_CLOSED_ORGANIZATION_MESSAGE } from '../signupBasis';
import {
    OrganizationService,
    type OrganizationServiceArguments,
} from './OrganizationService';
import { organization, user } from './OrganizationService.mock';

vi.mock('@sentry/node', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@sentry/node')>();
    return {
        ...actual,
        captureException: vi.fn(),
    };
});

const projectModel = {
    hasProjects: vi.fn(async () => true),
    getProjectGroupAccesses: vi.fn(),
    getAllByOrganizationUuid: vi.fn(),
};
const organizationAllowedEmailDomainsModel = {
    upsertAllowedEmailDomains: vi.fn(async (data) => data),
};
const organizationModel = {
    get: vi.fn(async () => organization),
    create: vi.fn<OrganizationModel['create']>(async () => organization),
    hasOrgs: vi.fn<OrganizationModel['hasOrgs']>(async () => false),
    getImpersonationEnabled: vi.fn<
        OrganizationModel['getImpersonationEnabled']
    >(async () => true),
};
const userModel = {
    hasUsers: vi.fn<UserModel['hasUsers']>(async () => false),
    joinOrg: vi.fn<UserModel['joinOrg']>(async () => user),
    findSessionUserAndOrgByUuid: vi.fn<
        UserModel['findSessionUserAndOrgByUuid']
    >(async () => user),
};
const groupsModel = {
    createGroup: vi.fn<GroupsModel['createGroup']>(),
    find: vi.fn<GroupsModel['find']>(),
};
const isAnalyticsProjectEnabled = vi.fn(() => true);
const featureFlagModel = {
    get: vi.fn<FeatureFlagModel['get']>(async ({ featureFlagId }) => ({
        id: featureFlagId,
        enabled: true,
    })),
};
vi.spyOn(analyticsMock, 'track');
vi.spyOn(analyticsMock, 'group');
const auditLogSpy = vi
    .spyOn(winston, 'logAuditEvent')
    .mockImplementation(() => {});
const organizationMemberProfileModel = {
    getOrganizationMembersAndGroups: vi.fn(),
    getOrganizationAdmins: vi.fn(),
    updateOrganizationMember: vi.fn(),
};
const rolesModel = {
    getRoleWithScopesByUuid: vi.fn(),
    getOrganizationUserRoleSet: vi
        .fn()
        .mockResolvedValue({ systemRole: 'admin', customRoleUuids: [] }),
    assertAnotherActiveAdmin: vi.fn(),
    db: {
        transaction: vi.fn(async (cb: (trx: unknown) => unknown) => cb({})),
    },
};

describe('organization service', () => {
    const buildOrganizationService = (
        onOrganizationCreated?: OrganizationServiceArguments['onOrganizationCreated'],
        lightdashConfig: LightdashConfig = lightdashConfigMock,
    ) =>
        new OrganizationService({
            lightdashConfig,
            analytics: analyticsMock,
            organizationModel:
                organizationModel as unknown as OrganizationModel,
            projectModel: projectModel as unknown as ProjectModel,
            onboardingModel: {} as OnboardingModel,
            organizationMemberProfileModel:
                organizationMemberProfileModel as unknown as OrganizationMemberProfileModel,
            userModel: userModel as unknown as UserModel,
            organizationAllowedEmailDomainsModel:
                organizationAllowedEmailDomainsModel as unknown as OrganizationAllowedEmailDomainsModel,
            groupsModel: groupsModel as unknown as GroupsModel,
            featureFlagModel: featureFlagModel as unknown as FeatureFlagModel,
            isAnalyticsProjectEnabled,
            rolesModel: rolesModel as unknown as RolesModel,
            // Nothing stored: every setting inherits the instance default.
            organizationSettingsModel: { get: async () => ({}) } as never,
            onOrganizationCreated,
        });
    const organizationService = buildOrganizationService();

    afterEach(() => {
        vi.clearAllMocks();
    });

    it.each([true, false])(
        'lists analytics projects according to instance availability: %s',
        async (enabled) => {
            const account = buildAccount();
            const organizationUuid = account.organization.organizationUuid!;
            account.user.ability = new Ability<PossibleAbilities>([
                { action: 'view', subject: 'Project' },
                {
                    action: 'manage',
                    subject: 'Organization',
                    conditions: { organizationUuid },
                },
            ]);
            const ordinaryProject = {
                ...projectSummary,
                provisioningSource: null,
            };
            const analyticsProject = {
                ...projectSummary,
                projectUuid: 'analytics',
                provisioningSource: 'analytics',
            };
            projectModel.getAllByOrganizationUuid.mockResolvedValueOnce([
                ordinaryProject,
                analyticsProject,
            ]);
            isAnalyticsProjectEnabled.mockReturnValueOnce(enabled);
            await expect(
                organizationService.getProjects(account),
            ).resolves.toEqual(
                enabled
                    ? [ordinaryProject, analyticsProject]
                    : [ordinaryProject],
            );
            expect(isAnalyticsProjectEnabled).toHaveBeenCalled();
        },
    );

    it.each([
        {
            scope: 'SystemAnalytics',
            grantProject: 'analytics',
            canView: true,
            enabled: true,
            visible: true,
        },
        {
            scope: 'SystemAnalytics',
            grantProject: 'other',
            canView: true,
            enabled: true,
            visible: false,
        },
        {
            scope: 'Analytics',
            grantProject: 'analytics',
            canView: true,
            enabled: true,
            visible: false,
        },
        {
            scope: 'SystemAnalytics',
            grantProject: 'analytics',
            canView: false,
            enabled: true,
            visible: false,
        },
        {
            scope: 'SystemAnalytics',
            grantProject: 'analytics',
            canView: true,
            enabled: false,
            visible: false,
        },
    ])(
        'lists only explicitly accessible managed analytics: %j',
        async ({ scope, grantProject, canView, enabled, visible }) => {
            const account = buildAccount();
            account.user.ability = new Ability<PossibleAbilities>([
                ...(canView
                    ? [{ action: 'view' as const, subject: 'Project' as const }]
                    : []),
                {
                    action: 'view',
                    subject: scope as 'SystemAnalytics' | 'Analytics',
                    conditions: { projectUuid: grantProject },
                },
            ]);
            const project = {
                ...projectSummary,
                projectUuid: 'analytics',
                provisioningSource: 'analytics',
            };
            projectModel.getAllByOrganizationUuid.mockResolvedValueOnce([
                project,
            ]);
            isAnalyticsProjectEnabled.mockReturnValueOnce(enabled);
            await expect(
                organizationService.getProjects(account),
            ).resolves.toEqual(visible ? [project] : []);
        },
    );

    describe('updateMember', () => {
        it('rejects assigning a system role above a custom-role caller', async () => {
            const limitedAbility = new Ability<PossibleAbilities>([
                {
                    action: 'update',
                    subject: 'OrganizationMemberProfile',
                    conditions: {
                        organizationUuid: organization.organizationUuid,
                    },
                },
            ]);
            rolesModel.getRoleWithScopesByUuid.mockResolvedValue({
                roleUuid: 'limited-org-manager-role',
                organizationUuid: organization.organizationUuid,
                level: 'organization',
                scopes: ['manage:Organization'],
            });
            organizationMemberProfileModel.getOrganizationAdmins.mockResolvedValue(
                [{ userUuid: 'target-user' }, { userUuid: 'remaining-admin' }],
            );

            await expect(
                organizationService.updateMember(
                    {
                        ...user,
                        role: OrganizationMemberRole.MEMBER,
                        roleUuid: 'limited-org-manager-role',
                        ability: limitedAbility,
                    },
                    'target-user',
                    { role: OrganizationMemberRole.ADMIN },
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(
                organizationMemberProfileModel.updateOrganizationMember,
            ).not.toHaveBeenCalled();
        });
    });

    beforeEach(() => {
        process.env = {
            LIGHTDASH_INSTALL_TYPE: LightdashInstallType.UNKNOWN,
        };
    });

    describe('organization creation CAPTCHA', () => {
        const newUser = { ...user, organizationUuid: undefined };
        const config = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                recaptcha: {
                    enabled: true,
                    siteKey: 'test-key',
                    projectId: 'test-project',
                },
            },
        };

        it('rejects a browser session without a token before creating an organization', async () => {
            await expect(
                buildOrganizationService(
                    undefined,
                    config,
                ).createAndJoinOrgForAccount(fromSession(newUser), {
                    name: 'Organization',
                }),
            ).rejects.toThrow('Verification failed. Please try again.');

            expect(organizationModel.create).not.toHaveBeenCalled();
        });

        it('allows a browser session without a token when CAPTCHA is off', async () => {
            await organizationService.createAndJoinOrgForAccount(
                fromSession(newUser),
                { name: 'Organization' },
            );

            expect(organizationModel.create).toHaveBeenCalledWith({
                name: 'Organization',
            });
        });

        it('keeps token-authenticated and internal organization creation working when CAPTCHA is enabled', async () => {
            const service = buildOrganizationService(undefined, config);
            await service.createAndJoinOrgForAccount(
                fromApiKey(newUser, 'test-token'),
                { name: 'API organization' },
            );
            await service.createAndJoinOrg(newUser, {
                name: 'Provisioned organization',
            });

            expect(organizationModel.create.mock.calls).toEqual([
                [{ name: 'API organization' }],
                [{ name: 'Provisioned organization' }],
            ]);
        });
    });

    it('tracks the onboarding flow when creating an organization', async () => {
        await organizationService.createAndJoinOrg(
            { ...user, organizationUuid: undefined },
            { name: 'Organization' },
        );

        expect(analyticsMock.track).toHaveBeenCalledWith({
            event: 'organization.created',
            userId: user.userUuid,
            properties: {
                type: 'self-hosted',
                organizationId: organization.organizationUuid,
                organizationName: organization.name,
                onboardingFlow: 'new',
            },
        });
    });

    it('groups the user with the created organization', async () => {
        await organizationService.createAndJoinOrg(
            { ...user, organizationUuid: undefined },
            { name: 'Organization' },
        );

        expect(vi.mocked(analyticsMock.group)).toHaveBeenCalledWith({
            userId: user.userUuid,
            groupId: organization.organizationUuid,
            traits: { name: organization.name },
        });
    });

    it('awaits the organization-created hook', async () => {
        let resolveHook = () => {};
        const hookPending = new Promise<void>((resolve) => {
            resolveHook = resolve;
        });
        const onOrganizationCreated = vi.fn<
            NonNullable<OrganizationServiceArguments['onOrganizationCreated']>
        >(async () => hookPending);
        const service = buildOrganizationService(onOrganizationCreated);
        let completed = false;

        const creation = service
            .createAndJoinOrg(
                { ...user, organizationUuid: undefined },
                { name: 'Organization' },
            )
            .then(() => {
                completed = true;
            });

        await vi.waitFor(() => {
            expect(onOrganizationCreated).toHaveBeenCalledExactlyOnceWith({
                user,
                organizationUuid: organization.organizationUuid,
            });
        });
        expect(completed).toBe(false);

        resolveHook();
        await creation;

        expect(completed).toBe(true);
    });

    it('survives an organization-created hook failure', async () => {
        const error = new Error('Hook failed');
        const errorSpy = vi
            .spyOn(Logger, 'error')
            .mockImplementation(() => Logger);
        const onOrganizationCreated = vi.fn<
            NonNullable<OrganizationServiceArguments['onOrganizationCreated']>
        >(async () => {
            throw error;
        });
        const service = buildOrganizationService(onOrganizationCreated);

        await expect(
            service.createAndJoinOrg(
                { ...user, organizationUuid: undefined },
                { name: 'Organization' },
            ),
        ).resolves.toBeUndefined();

        expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(error);
        expect(errorSpy).toHaveBeenCalledOnce();
        expect(analyticsMock.track).toHaveBeenCalledWith({
            userId: user.userUuid,
            event: 'user.joined_organization',
            properties: {
                organizationId: organization.organizationUuid,
                role: OrganizationMemberRole.ADMIN,
                projectIds: [],
            },
        });
    });

    it('Should return needsProject false if there are projects in DB', async () => {
        const account = buildAccount({ accountType: 'session' });
        expect(await organizationService.get(account)).toEqual({
            ...organization,
            needsProject: false,
            dataAppCapturesEnabled: true,
            // Default account is a developer (not an org admin), so the pgwire
            // connection details are withheld — only `enabled` is exposed.
            pgWire: {
                enabled: false,
                tlsRequired: true,
                host: null,
                port: null,
            },
        });
    });
    it('Should return needsProject true if there are no projects in DB', async () => {
        const account = buildAccount({ accountType: 'session' });
        (
            projectModel.hasProjects as import('vitest').Mock
        ).mockImplementationOnce(async () => false);
        expect(await organizationService.get(account)).toEqual({
            ...organization,
            needsProject: true,
            dataAppCapturesEnabled: true,
            pgWire: {
                enabled: false,
                tlsRequired: true,
                host: null,
                port: null,
            },
        });
    });

    it('Should expose pgwire connection details to org admins', async () => {
        const account = buildAccount({ accountType: 'session' });
        account.user.ability = new Ability<PossibleAbilities>([
            { subject: 'Organization', action: 'manage' },
        ]);
        const result = await organizationService.get(account);
        expect(result.pgWire).toEqual({
            enabled: false,
            tlsRequired: true,
            host: 'test.lightdash.cloud',
            port: null,
        });
    });

    it('Should withhold pgwire connection details from non-admins', async () => {
        const account = buildAccount({ accountType: 'session' });
        account.user.ability = new Ability<PossibleAbilities>([
            { subject: 'Organization', action: 'view' },
        ]);
        const result = await organizationService.get(account);
        expect(result.pgWire).toEqual({
            enabled: false,
            tlsRequired: true,
            host: null,
            port: null,
        });
    });

    describe('getUsers with a project and group custom roles', () => {
        const customRoleUuid = 'ac5ac86a-b8a6-47fa-9679-40520dcb6136';
        const projectUuid = 'project-1';
        const groupUuid = 'group-1';
        const adminUser: SessionUser = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                { subject: 'OrganizationMemberProfile', action: 'manage' },
            ]),
        };
        const member = {
            userUuid: 'member-1',
            email: 'member@lightdash.com',
            firstName: 'Member',
            lastName: 'One',
            organizationUuid: organization.organizationUuid,
            role: OrganizationMemberRole.MEMBER,
            roleUuid: undefined,
            isActive: true,
            isInviteExpired: false,
            groups: [{ uuid: groupUuid, name: 'Custom group' }],
        };

        it('surfaces the group custom role as roleUuid and keeps the member org role', async () => {
            // Group access carries a custom-role UUID (coalesced from
            // role_uuid), which is not a system ProjectMemberRole.
            organizationMemberProfileModel.getOrganizationMembersAndGroups.mockResolvedValueOnce(
                { pagination: undefined, data: [member] },
            );
            projectModel.getProjectGroupAccesses.mockResolvedValueOnce([
                { projectUuid, groupUuid, role: customRoleUuid },
            ]);

            const result = await organizationService.getUsers(
                adminUser,
                10,
                undefined,
                undefined,
                projectUuid,
            );

            expect(result.data).toHaveLength(1);
            expect(result.data[0].role).toBe(OrganizationMemberRole.MEMBER);
            expect(result.data[0].roleUuid).toBe(customRoleUuid);
        });

        it('leaves roleUuid unset when the member has no group access to the project', async () => {
            organizationMemberProfileModel.getOrganizationMembersAndGroups.mockResolvedValueOnce(
                { pagination: undefined, data: [member] },
            );
            projectModel.getProjectGroupAccesses.mockResolvedValueOnce([
                {
                    projectUuid,
                    groupUuid: 'another-group',
                    role: customRoleUuid,
                },
            ]);

            const result = await organizationService.getUsers(
                adminUser,
                10,
                undefined,
                undefined,
                projectUuid,
            );

            expect(result.data).toHaveLength(1);
            expect(result.data[0].role).toBe(OrganizationMemberRole.MEMBER);
            expect(result.data[0].roleUuid).toBeUndefined();
        });
    });

    describe('updateAllowedEmailDomains', () => {
        const adminUser = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                {
                    action: 'update',
                    subject: 'Organization',
                    conditions: {
                        organizationUuid: organization.organizationUuid,
                    },
                },
            ]),
        };
        const data = {
            emailDomains: ['acme-analytics.io'],
            role: OrganizationMemberRole.MEMBER as const,
            projects: [
                {
                    projectUuid: projectSummary.projectUuid,
                    role: ProjectMemberRole.VIEWER as const,
                },
            ],
        };

        it('saves projects that belong to the organization', async () => {
            projectModel.getAllByOrganizationUuid.mockResolvedValueOnce([
                projectSummary,
            ]);

            await organizationService.updateAllowedEmailDomains(
                adminUser,
                data,
            );

            expect(
                organizationAllowedEmailDomainsModel.upsertAllowedEmailDomains,
            ).toHaveBeenCalledOnce();
        });

        it('rejects projects that do not belong to the organization', async () => {
            projectModel.getAllByOrganizationUuid.mockResolvedValueOnce([]);

            await expect(
                organizationService.updateAllowedEmailDomains(adminUser, data),
            ).rejects.toThrow('Projects must belong to the organization');
            expect(
                organizationAllowedEmailDomainsModel.upsertAllowedEmailDomains,
            ).not.toHaveBeenCalled();
        });
    });

    describe('addGroupToOrganization', () => {
        it("creates the group in the caller's organization, ignoring one in the body", async () => {
            groupsModel.createGroup.mockResolvedValue({
                uuid: 'groupUuid',
                name: 'Group',
                organizationUuid: 'organizationUuid',
                memberUuids: [],
                members: [],
                createdAt: new Date(),
                createdByUserUuid: user.userUuid,
                updatedAt: new Date(),
                updatedByUserUuid: null,
            });
            const body = {
                name: 'Group',
                organizationUuid: 'otherOrganizationUuid',
            };

            await organizationService.addGroupToOrganization(
                {
                    ...user,
                    ability: new Ability<PossibleAbilities>([
                        {
                            action: 'create',
                            subject: 'Group',
                            conditions: {
                                organizationUuid: user.organizationUuid,
                            },
                        },
                    ]),
                },
                body,
            );

            expect(groupsModel.createGroup).toHaveBeenCalledWith(
                expect.objectContaining({
                    organizationUuid: 'organizationUuid',
                }),
            );
        });
    });

    describe('listGroupsInOrganization', () => {
        const paginateArgs = { page: 1, pageSize: 10 };
        const group = {
            uuid: 'groupUuid',
            name: 'Group',
            organizationUuid: user.organizationUuid!,
            createdAt: new Date(),
            createdByUserUuid: null,
            updatedAt: new Date(),
            updatedByUserUuid: null,
        };

        it('does not search or report totals for a user who cannot view groups', async () => {
            const result = await organizationService.listGroupsInOrganization(
                { ...user, ability: new Ability<PossibleAbilities>([]) },
                undefined,
                paginateArgs,
                'jane@example.com',
            );

            expect(groupsModel.find).not.toHaveBeenCalled();
            expect(result).toEqual({
                data: [],
                pagination: {
                    ...paginateArgs,
                    totalPageCount: 0,
                    totalResults: 0,
                },
            });
        });

        it('searches groups for a user who can view them', async () => {
            const pagination = {
                ...paginateArgs,
                totalPageCount: 1,
                totalResults: 1,
            };
            groupsModel.find.mockResolvedValue({ data: [group], pagination });

            const result = await organizationService.listGroupsInOrganization(
                {
                    ...user,
                    ability: new Ability<PossibleAbilities>([
                        {
                            action: 'view',
                            subject: 'Group',
                            conditions: {
                                organizationUuid: user.organizationUuid,
                            },
                        },
                    ]),
                },
                undefined,
                paginateArgs,
                'jane@example.com',
            );

            expect(result).toEqual({ data: [group], pagination });
        });
    });

    describe('getImpersonationEnabled', () => {
        const orgCondition = { organizationUuid: user.organizationUuid };

        it('lets a user with only impersonate:User read the setting', async () => {
            const impersonatorAbility = new Ability<PossibleAbilities>([
                {
                    action: 'impersonate',
                    subject: 'User',
                    conditions: { ...orgCondition, isActive: true },
                },
            ]);

            await expect(
                organizationService.getImpersonationEnabled({
                    ...user,
                    ability: impersonatorAbility,
                }),
            ).resolves.toBe(true);
        });

        it('rejects a user who can neither update the org nor impersonate', async () => {
            const memberAbility = new Ability<PossibleAbilities>([
                {
                    action: 'manage',
                    subject: 'OrganizationMemberProfile',
                    conditions: orgCondition,
                },
            ]);

            await expect(
                organizationService.getImpersonationEnabled({
                    ...user,
                    ability: memberAbility,
                }),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });
    });

    describe('createAndJoinOrg on an instance with no organization', () => {
        const configWith = (
            mode: LightdashMode,
            firstAdminEmail?: string,
            smtp?: LightdashConfig['smtp'],
        ): LightdashConfig => ({
            ...lightdashConfigMock,
            mode,
            auth: { ...lightdashConfigMock.auth, firstAdminEmail },
            smtp,
        });
        const smtp = {} as LightdashConfig['smtp'];
        const newUser = (email: string, isEmailVerified: boolean) => ({
            ...user,
            organizationUuid: undefined,
            email,
            isEmailVerified,
        });

        afterEach(() => {
            vi.clearAllMocks();
        });

        it('refuses on Cloud when no first admin is set', async () => {
            await expect(
                buildOrganizationService(
                    undefined,
                    configWith(LightdashMode.CLOUD_BETA),
                ).createAndJoinOrg(newUser('admin@acme.com', true), {
                    name: 'Acme',
                }),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(organizationModel.create).not.toHaveBeenCalled();
        });

        it('refuses an email that is not the first admin', async () => {
            await expect(
                buildOrganizationService(
                    undefined,
                    configWith(LightdashMode.CLOUD_BETA, 'admin@acme.com'),
                ).createAndJoinOrg(newUser('someone@acme.com', true), {
                    name: 'Acme',
                }),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(organizationModel.create).not.toHaveBeenCalled();
        });

        it('creates the organization for the first admin', async () => {
            await buildOrganizationService(
                undefined,
                configWith(LightdashMode.CLOUD_BETA, 'admin@acme.com'),
            ).createAndJoinOrg(newUser('Admin@Acme.com', false), {
                name: 'Acme',
            });
            expect(organizationModel.create).toHaveBeenCalledWith({
                name: 'Acme',
            });
        });

        it('requires a verified email for the first admin when email is configured', async () => {
            const service = buildOrganizationService(
                undefined,
                configWith(LightdashMode.CLOUD_BETA, 'admin@acme.com', smtp),
            );

            await expect(
                service.createAndJoinOrg(newUser('admin@acme.com', false), {
                    name: 'Acme',
                }),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(organizationModel.create).not.toHaveBeenCalled();

            await service.createAndJoinOrg(newUser('admin@acme.com', true), {
                name: 'Acme',
            });
            expect(organizationModel.create).toHaveBeenCalledTimes(1);
        });

        it('keeps first-visitor setup on self-hosted without a first admin', async () => {
            await buildOrganizationService(
                undefined,
                configWith(LightdashMode.DEFAULT),
            ).createAndJoinOrg(newUser('someone@example.com', false), {
                name: 'Acme',
            });
            expect(organizationModel.create).toHaveBeenCalledTimes(1);
        });

        it('keeps refusing a second organization on a single-org instance', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            userModel.hasUsers.mockResolvedValueOnce(true);

            await expect(
                buildOrganizationService(
                    undefined,
                    configWith(LightdashMode.CLOUD_BETA, 'admin@acme.com'),
                ).createAndJoinOrg(newUser('admin@acme.com', true), {
                    name: 'Acme',
                }),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(organizationModel.create).not.toHaveBeenCalled();
        });

        it.each([
            ['no first admin is set', undefined],
            ['the owner is not the first admin', 'admin@acme.com'],
        ])(
            'lets the trusted provisioner create the first organization on Cloud when %s',
            async (_case, firstAdminEmail) => {
                await buildOrganizationService(
                    undefined,
                    configWith(LightdashMode.CLOUD_BETA, firstAdminEmail, smtp),
                ).createAndJoinOrgForTrustedProvisioner(
                    newUser('owner@demo.acme.com', false),
                    { name: 'Acme' },
                );
                expect(organizationModel.create).toHaveBeenCalledWith({
                    name: 'Acme',
                });
                expect(userModel.joinOrg).toHaveBeenCalledTimes(1);
            },
        );
    });

    describe('createAndJoinOrg when signup is closed', () => {
        const closedConfig = (
            overrides: Partial<LightdashConfig> = {},
        ): LightdashConfig => ({
            ...lightdashConfigMock,
            signupMode: SignupMode.CLOSED,
            ...overrides,
        });
        const orgLessUser = { ...user, organizationUuid: undefined };

        const expectNothingWritten = () => {
            expect(organizationModel.create).not.toHaveBeenCalled();
            expect(userModel.joinOrg).not.toHaveBeenCalled();
        };

        afterEach(() => {
            vi.clearAllMocks();
        });

        it('closed: refuses a second organization even when multiple orgs are allowed', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            const service = buildOrganizationService(
                undefined,
                closedConfig({ allowMultiOrgs: true }),
            );

            await expect(
                service.createAndJoinOrg(orgLessUser, { name: 'Acme' }),
            ).rejects.toThrow(SIGNUP_CLOSED_ORGANIZATION_MESSAGE);
            expectNothingWritten();
        });

        it('closed: a refusal records signup_denied with the mode', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            const service = buildOrganizationService(
                undefined,
                closedConfig({ allowMultiOrgs: true }),
            );

            await expect(
                service.createAndJoinOrg(
                    orgLessUser,
                    { name: 'Acme' },
                    {
                        ip: '203.0.113.7',
                    },
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_ORGANIZATION_MESSAGE);

            expect(auditLogSpy).toHaveBeenCalledTimes(1);
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'signup_denied',
                    status: 'denied',
                    context: expect.objectContaining({ ip: '203.0.113.7' }),
                    resource: expect.objectContaining({
                        type: 'Organization',
                        metadata: {
                            email: orgLessUser.email,
                            signupMode: SignupMode.CLOSED,
                        },
                    }),
                }),
            );
        });

        it.each([
            ['first_organization', false, SignupMode.CLOSED, 'self'],
            ['open', true, SignupMode.OPEN, 'self'],
            ['trusted_provisioner', true, SignupMode.CLOSED, 'provisioner'],
        ] as const)(
            'records organization_created with the %s basis',
            async (basis, hasOrgs, signupMode, entry) => {
                organizationModel.hasOrgs.mockResolvedValueOnce(hasOrgs);
                const service = buildOrganizationService(
                    undefined,
                    closedConfig({ allowMultiOrgs: true, signupMode }),
                );

                if (entry === 'self') {
                    await service.createAndJoinOrg(orgLessUser, {
                        name: 'Acme',
                    });
                } else {
                    await service.createAndJoinOrgForTrustedProvisioner(
                        orgLessUser,
                        { name: 'Acme' },
                    );
                }

                expect(auditLogSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        action: 'organization_created',
                        status: 'allowed',
                        resource: expect.objectContaining({
                            type: 'Organization',
                            organizationUuid: organization.organizationUuid,
                            metadata: {
                                email: orgLessUser.email,
                                basis,
                                signupMode,
                                organizationUuid: organization.organizationUuid,
                            },
                        }),
                    }),
                );
            },
        );

        it('closed: a refused organization creation never logs the organization name', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            await buildOrganizationService(
                undefined,
                closedConfig({ allowMultiOrgs: true }),
            )
                .createAndJoinOrg(orgLessUser, { name: 'Secret Name' })
                .catch(() => undefined);
            expect(JSON.stringify(auditLogSpy.mock.calls)).not.toContain(
                'Secret Name',
            );
        });

        it('closed: createAndJoinOrgForAccount refuses an API-key account', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            const service = buildOrganizationService(
                undefined,
                closedConfig({ allowMultiOrgs: true }),
            );

            await expect(
                service.createAndJoinOrgForAccount(
                    fromApiKey(orgLessUser, 'test-token'),
                    { name: 'API organization' },
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_ORGANIZATION_MESSAGE);
            expectNothingWritten();
        });

        it('closed: the instance admin can still create the first organization', async () => {
            const service = buildOrganizationService(
                undefined,
                closedConfig({
                    auth: {
                        ...lightdashConfigMock.auth,
                        firstAdminEmail: 'admin@acme.com',
                    },
                    smtp: {} as LightdashConfig['smtp'],
                }),
            );

            await service.createAndJoinOrg(
                {
                    ...orgLessUser,
                    email: 'admin@acme.com',
                    isEmailVerified: true,
                },
                { name: 'Acme' },
            );

            expect(organizationModel.create).toHaveBeenCalledTimes(1);
        });

        it('closed: the trusted provisioner entry point still creates an organization', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            const service = buildOrganizationService(
                undefined,
                closedConfig({ allowMultiOrgs: true }),
            );

            await service.createAndJoinOrgForTrustedProvisioner(orgLessUser, {
                name: 'Acme',
            });

            expect(organizationModel.create).toHaveBeenCalledTimes(1);
            expect(userModel.joinOrg).toHaveBeenCalledTimes(1);
        });

        it('closed: the trusted provisioner entry point still refuses a user who already has an organization', async () => {
            organizationModel.hasOrgs.mockResolvedValueOnce(true);
            const service = buildOrganizationService(
                undefined,
                closedConfig({ allowMultiOrgs: true }),
            );

            await expect(
                service.createAndJoinOrgForTrustedProvisioner(user, {
                    name: 'Acme',
                }),
            ).rejects.toThrow('User already has an organization');
            expectNothingWritten();
        });
    });

    it('creates an organization with no member for the trusted provisioner', async () => {
        await expect(
            organizationService.createOrgWithoutMembersForTrustedProvisioner(
                { name: 'Acme' },
                { subject: 'workload-1', adminCount: 2 },
            ),
        ).resolves.toEqual(organization);

        expect(userModel.joinOrg).not.toHaveBeenCalled();
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'organization_created',
                actor: expect.objectContaining({ uuid: 'unknown' }),
                resource: expect.objectContaining({
                    organizationUuid: organization.organizationUuid,
                    metadata: expect.objectContaining({
                        basis: 'trusted_provisioner',
                        provisionerSubject: 'workload-1',
                        adminCount: 2,
                    }),
                }),
            }),
        );
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'organization.created',
                anonymousId: expect.any(String),
            }),
        );
    });
});
