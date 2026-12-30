import { SSOClient } from '@aws-sdk/client-sso';
import { SSOOIDCClient } from '@aws-sdk/client-sso-oidc';
import { Ability } from '@casl/ability';
import {
    AgentCapability,
    AlreadyExistsError,
    AnyType,
    AuthorizationError,
    CommercialFeatureFlags,
    DeactivatedAccountError,
    defineUserAbility,
    EmailStatus,
    ExpiredError,
    FeatureFlags,
    ForbiddenError,
    getUserAbilityBuilder,
    InvalidUser,
    InviteLinkPurpose,
    LightdashMode,
    LightdashUser,
    LocalIssuerTypes,
    ManagedSignInError,
    NotFoundError,
    OpenIdIdentityIssuerType,
    OpenIdUser,
    OrganizationMemberProfile,
    OrganizationMemberRole,
    OrganizationSettings,
    OrganizationSsoProvider,
    ParameterError,
    PasswordLoginBlockedError,
    PasswordResetLink,
    PossibleAbilities,
    ProjectMemberRole,
    SessionUser,
    SignupMode,
    SnowflakeAuthenticationType,
    TooManyRequestsError,
    UserWarehouseCredentialPurpose,
    WarehouseTypes,
    type LearnProgress,
    type RegisteredAccount,
} from '@lightdash/common';
import { GoogleAuth } from 'google-auth-library';
import { type Knex } from 'knex';
import { analyticsMock } from '../analytics/LightdashAnalytics.mock';
import { getObservedSessionVersion } from '../auth/observedSessionVersion';
import { limitAbility } from '../auth/operationAccess/accessLimit';
import EmailClient from '../clients/EmailClient/EmailClient';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { LightdashConfig } from '../config/parseConfig';
import { FeatureFlagsTableName } from '../database/entities/featureFlags';
import * as winston from '../logging/winston';
import { AgentCapabilityPolicyModel } from '../models/AgentCapabilityPolicyModel';
import { AuthRateLimitModel } from '../models/AuthRateLimitModel';
import { PersonalAccessTokenModel } from '../models/DashboardModel/PersonalAccessTokenModel';
import { EmailModel } from '../models/EmailModel';
import { FeatureFlagModel } from '../models/FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from '../models/GroupsModel';
import { InviteLinkModel } from '../models/InviteLinkModel';
import { ManagedSignInModel } from '../models/ManagedSignInModel';
import { OpenIdIdentityModel } from '../models/OpenIdIdentitiesModel';
import { OrganizationAllowedEmailDomainsModel } from '../models/OrganizationAllowedEmailDomainsModel';
import { OrganizationMemberProfileModel } from '../models/OrganizationMemberProfileModel';
import { OrganizationModel } from '../models/OrganizationModel';
import { OrganizationSettingsModel } from '../models/OrganizationSettingsModel';
import { OrganizationSsoModel } from '../models/OrganizationSsoModel';
import { PasswordResetLinkModel } from '../models/PasswordResetLinkModel';
import { PendingSignupModel } from '../models/PendingSignupModel';
import { ProjectModel } from '../models/ProjectModel/ProjectModel';
import { RolesModel } from '../models/RolesModel';
import { SessionModel } from '../models/SessionModel';
import { UserAvatarModel } from '../models/UserAvatarModel';
import { UserLearnProgressModel } from '../models/UserLearnProgressModel';
import { PasswordLoginLockStartedError, UserModel } from '../models/UserModel';
import { UserOAuthGrantsModel } from '../models/UserOAuthGrantsModel';
import { UserOnboardingModel } from '../models/UserOnboardingModel';
import { UserWarehouseCredentialsModel } from '../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { WarehouseAvailableTablesModel } from '../models/WarehouseAvailableTablesModel/WarehouseAvailableTablesModel';
import { getOrganizationSystemRoleScopes } from '../utils/organizationRolePermissions';
import { type SnowflakeAgentClientResolver } from './AiAccessService/SnowflakeAgentClientResolver';
import { snowflakeAgentClientMock } from './AiAccessService/SnowflakeAgentClientResolver.mock';
import { ManagedSignInService } from './OAuthService/managedSignIn/ManagedSignInService';
import { type MicrosoftTokenVerifier } from './OAuthService/managedSignIn/microsoftTokenVerifier';
import { invalidateSessionMaxLifetimeCache } from './OrganizationSettingsService/SessionLifetimePolicy';
import { SIGNUP_CLOSED_USER_MESSAGE } from './signupBasis';
import { UserService } from './UserService';
import {
    authenticatedUser,
    inviteLink,
    inviteUser,
    newUser,
    openIdIdentity,
    openIdUser,
    openIdUserWithInvalidIssuer,
    organisation,
    sessionUser,
    userWithoutOrg,
} from './UserService.mock';

const userModel = {
    getOpenIdIssuers: vi.fn<UserModel['getOpenIdIssuers']>(async () => []),
    hasOpenIdIdentity: vi.fn<UserModel['hasOpenIdIdentity']>(async () => false),
    hasPassword: vi.fn<UserModel['hasPassword']>(async () => false),
    hasPasswordByEmail: vi.fn<UserModel['hasPasswordByEmail']>(
        async () => false,
    ),
    findSessionUserByOpenId: vi.fn<UserModel['findSessionUserByOpenId']>(
        async () => undefined,
    ),
    findSessionUserByUUID: vi.fn<UserModel['findSessionUserByUUID']>(
        async () => sessionUser,
    ),
    findSessionUserAndOrgByUuid: vi.fn<
        UserModel['findSessionUserAndOrgByUuid']
    >(async () => sessionUser),
    getSessionUserFromCacheOrDB: vi.fn(async () => ({
        sessionUser,
        cacheHit: false,
    })),
    invalidateSessionUserCache: vi.fn(),
    getSessionVersion: vi.fn<UserModel['getSessionVersion']>(async () => 0),
    createUser: vi.fn<UserModel['createUser']>(async () => sessionUser),
    activateUser: vi.fn(async () => sessionUser),
    activateUserWithoutPassword: vi.fn(async () => sessionUser),
    addProjectMemberships: vi.fn(async () => undefined),
    getOrganizationsForUser: vi.fn<UserModel['getOrganizationsForUser']>(
        async () => [sessionUser],
    ),
    getUserByPrimaryEmailAndPassword: vi.fn<
        UserModel['getUserByPrimaryEmailAndPassword']
    >(async () => ({ ...userWithoutOrg, sessionVersion: 7 })),
    findUserByEmail: vi.fn<UserModel['findUserByEmail']>(async () => undefined),
    createPendingUser: vi.fn<UserModel['createPendingUser']>(
        async () => newUser,
    ),
    findSessionUserByPrimaryEmail: vi.fn<
        UserModel['findSessionUserByPrimaryEmail']
    >(async () => sessionUser),
    findSessionUserByPersonalAccessToken: vi.fn<
        UserModel['findSessionUserByPersonalAccessToken']
    >(async () => undefined),
    findServiceAccountByUserUuid: vi.fn(async () => undefined),
    joinOrg: vi.fn(async () => sessionUser),
    deleteUnclaimedUser: vi.fn<UserModel['deleteUnclaimedUser']>(
        async () => false,
    ),
    hasUsers: vi.fn<UserModel['hasUsers']>(async () => false),
    updateUser: vi.fn(
        async (): Promise<
            typeof sessionUser & { endedCallerSessionAtVersion?: number }
        > => sessionUser,
    ),
    upsertPassword: vi.fn<UserModel['upsertPassword']>(async () => undefined),
    endSessions: vi.fn<UserModel['endSessions']>(async () => undefined),
    endSessionsOfOrganization: vi.fn<UserModel['endSessionsOfOrganization']>(
        async () => 3,
    ),
    setPasswordAndEndSessions: vi.fn<UserModel['setPasswordAndEndSessions']>(
        async () => ({
            hadPassword: true,
            primaryEmail: 'current@example.com',
        }),
    ),
    getUserDetailsByUuid: vi.fn<UserModel['getUserDetailsByUuid']>(
        async () => userWithoutOrg,
    ),
    delete: vi.fn<UserModel['delete']>(async () => undefined),
};

const userOAuthGrantsModel = {
    upsertGrant: vi.fn<UserOAuthGrantsModel['upsertGrant']>(async () => {}),
    getRefreshToken: vi.fn<UserOAuthGrantsModel['getRefreshToken']>(
        async () => 'refresh-token',
    ),
    deleteGrant: vi.fn<UserOAuthGrantsModel['deleteGrant']>(async () => {}),
};

const openIdIdentityModel = {
    findIdentitiesByEmail: vi.fn(async () => [openIdIdentity]),
    createIdentity: vi.fn(async () => {}),
    updateIdentityByOpenId: vi.fn(async () => {}),
    getIdentity: vi.fn(async () => openIdIdentity),
    deleteIdentity: vi.fn(async () => undefined),
};

const emailModel = {
    createPrimaryEmailOtp: vi.fn<EmailModel['createPrimaryEmailOtp']>(
        async () => ({
            email: 'email',
            isVerified: false,
            otp: { createdAt: new Date(), numberOfAttempts: 0 },
        }),
    ),
    getPrimaryEmailStatus: vi.fn<EmailModel['getPrimaryEmailStatus']>(
        async () =>
            <EmailStatus>{
                email: 'example',
                isVerified: true,
            },
    ),
    getPrimaryEmailStatusByUserAndOtp: vi.fn<
        EmailModel['getPrimaryEmailStatusByUserAndOtp']
    >(async () => ({
        email: 'email',
        isVerified: false,
        otp: { createdAt: new Date(), numberOfAttempts: 0 },
    })),
    incrementPrimaryEmailOtpAttempts: vi.fn<
        EmailModel['incrementPrimaryEmailOtpAttempts']
    >(async () => undefined),
    reservePrimaryEmailOtpAttempt: vi.fn<
        EmailModel['reservePrimaryEmailOtpAttempt']
    >(async () => true),
    releasePrimaryEmailOtpAttempt: vi.fn<
        EmailModel['releasePrimaryEmailOtpAttempt']
    >(async () => undefined),
    deleteEmailOtp: vi.fn<EmailModel['deleteEmailOtp']>(async () => undefined),
    verifyUserEmailIfExists: vi.fn<EmailModel['verifyUserEmailIfExists']>(
        async () => [],
    ),
};

const authRateLimitModel = {
    recordWithinLimits: vi.fn<AuthRateLimitModel['recordWithinLimits']>(
        async () => 'rate-limit-event-uuid',
    ),
    release: vi.fn<AuthRateLimitModel['release']>(async () => undefined),
};

const pendingSignupRecord = {
    pendingSignupUuid: '5c9ad3f5-4b2f-4f0a-9d0e-0a8a7f6d2c11',
    email: 'new@example.com',
    numberOfAttempts: 0,
    createdAt: new Date(),
};

const pendingSignupModel = {
    createWithinLimit: vi.fn<PendingSignupModel['createWithinLimit']>(
        async () => pendingSignupRecord,
    ),
    find: vi.fn<PendingSignupModel['find']>(async () => pendingSignupRecord),
    attemptPasscode: vi.fn<PendingSignupModel['attemptPasscode']>(async () => ({
        pendingSignup: { ...pendingSignupRecord, numberOfAttempts: 1 },
        isPasscodeValid: true,
    })),
    delete: vi.fn<PendingSignupModel['delete']>(async () => undefined),
    deleteAllByEmail: vi.fn<PendingSignupModel['deleteAllByEmail']>(
        async () => undefined,
    ),
};

const inviteLinkModel = {
    getByCode: vi.fn(async () => inviteLink),
    getByCodeWithInviter: vi.fn<InviteLinkModel['getByCodeWithInviter']>(
        async () => ({ inviteLink, invitedByUserUuid: null }),
    ),
    deleteByCode: vi.fn(async () => undefined),
    upsert: vi.fn(async () => inviteLink),
};

const emailClient = {
    canSendEmail: vi.fn(() => true),
    sendAccountSecurityEmail: vi.fn(async () => undefined),
    sendInviteEmail: vi.fn(),
    sendOneTimePasscodeEmail: vi.fn(),
    sendPasswordRecoveryEmail: vi.fn(),
};

const organizationModel = {
    get: vi.fn(async () => organisation),
    getAllowedOrgsForDomain: vi.fn(async () => []),
    hasOrgs: vi.fn<OrganizationModel['hasOrgs']>(async () => false),
};

const projectModel = {
    getProjectsWithDefaultUserSpaces: vi.fn(async () => []),
    restoreMissingDefaultUserSpacesParents: vi.fn(async () => []),
    ensureDefaultUserSpace: vi.fn(async () => undefined),
};

const organizationSsoModel = {
    findAllPolicySummaries: vi.fn<
        OrganizationSsoModel['findAllPolicySummaries']
    >(async () => []),
    findEnabledMethodsForEmailDomain: vi.fn<
        OrganizationSsoModel['findEnabledMethodsForEmailDomain']
    >(async () => []),
    findGoogleMethodsForEmailDomain: vi.fn<
        OrganizationSsoModel['findGoogleMethodsForEmailDomain']
    >(async () => []),
};

const organizationSettingsModel = {
    get: vi.fn(async (): Promise<Partial<OrganizationSettings>> => ({
        oidcLinkingEnabled: null,
        oidcToEmailLinkingEnabled: null,
    })),
    update: vi.fn(),
};

const organizationAllowedEmailDomainsModel = {
    findAllowedEmailDomains: vi.fn(async () => undefined),
    getAllowedEmailDomains:
        vi.fn<OrganizationAllowedEmailDomainsModel['getAllowedEmailDomains']>(),
    isEmailDomainAllowedByAnyOrganization: vi.fn<
        OrganizationAllowedEmailDomainsModel['isEmailDomainAllowedByAnyOrganization']
    >(async () => false),
};

const sessionModel = {
    deleteAllByUserUuid: vi.fn<SessionModel['deleteAllByUserUuid']>(
        async () => undefined,
    ),
};

const organizationMemberProfileModel = {
    updateOrganizationMember: vi.fn(),
    getOrganizationMemberByUuid:
        vi.fn<OrganizationMemberProfileModel['getOrganizationMemberByUuid']>(),
    getOrganizationAdmins: vi.fn<
        OrganizationMemberProfileModel['getOrganizationAdmins']
    >(async () => []),
    getAllOrganizationMembers: vi.fn<
        OrganizationMemberProfileModel['getAllOrganizationMembers']
    >(async () => []),
};

type UserServiceTestOverrides = {
    snowflakeAgentClientResolver?: Pick<
        SnowflakeAgentClientResolver,
        'resolve'
    >;
    userLearnProgressModel?: Partial<UserLearnProgressModel>;
    featureFlagModel?: Pick<FeatureFlagModel, 'get'>;
    userWarehouseCredentialsModel?: Partial<UserWarehouseCredentialsModel>;
    personalAccessTokenModel?: Pick<
        PersonalAccessTokenModel,
        'delete' | 'updateUsedDate'
    >;
    organizationAllowedEmailDomainsModel?: Pick<
        OrganizationAllowedEmailDomainsModel,
        'findAllowedEmailDomains'
    >;
    passwordResetLinkModel?: Partial<
        Pick<
            PasswordResetLinkModel,
            'getByCode' | 'deleteByCode' | 'createWithinLimit'
        >
    >;
    rolesModel?: Partial<
        Pick<
            RolesModel,
            'getRoleWithScopesByUuid' | 'getOrganizationUserRoleSet'
        >
    >;
    groupsModel?: Partial<
        Pick<GroupsModel, 'addUserToGroupsIfExist' | 'getGroupWithMembers'>
    >;
};

// Delegation checks read the caller's extra custom roles; default to none.
const rolesModelWithoutExtraRoles = {
    getOrganizationUserRoleSet: vi.fn(async () => ({
        systemRole: null,
        customRoleUuids: [],
    })),
};

const inviteRenewalAuthorization = {
    assertCanRenew: vi.fn<
        ConstructorParameters<
            typeof UserService
        >[0]['inviteRenewalAuthorization']['assertCanRenew']
    >(async () => {}),
};

const licensedConfigMock: LightdashConfig = {
    ...lightdashConfigMock,
    license: { licenseKey: 'license-key', licenseCertificate: null },
};

const createUserService = (
    lightdashConfig: LightdashConfig,
    overrides: UserServiceTestOverrides = {},
) =>
    new UserService({
        analytics: analyticsMock,
        snowflakeAgentClientResolver:
            overrides.snowflakeAgentClientResolver ?? {
                resolve: vi.fn(async () => null),
            },
        lightdashConfig,
        inviteLinkModel: inviteLinkModel as unknown as InviteLinkModel,
        userModel: userModel as unknown as UserModel,
        userOAuthGrantsModel:
            userOAuthGrantsModel as unknown as UserOAuthGrantsModel,
        groupsModel:
            (overrides.groupsModel as GroupsModel) ?? ({} as GroupsModel),
        sessionModel: sessionModel as unknown as SessionModel,
        emailModel: emailModel as unknown as EmailModel,
        openIdIdentityModel:
            openIdIdentityModel as unknown as OpenIdIdentityModel,
        passwordResetLinkModel:
            (overrides.passwordResetLinkModel as PasswordResetLinkModel) ??
            ({} as PasswordResetLinkModel),
        pendingSignupModel: pendingSignupModel as unknown as PendingSignupModel,
        authRateLimitModel: authRateLimitModel as unknown as AuthRateLimitModel,
        emailClient: emailClient as unknown as EmailClient,
        organizationMemberProfileModel:
            organizationMemberProfileModel as unknown as OrganizationMemberProfileModel,
        organizationModel: organizationModel as unknown as OrganizationModel,
        personalAccessTokenModel:
            (overrides.personalAccessTokenModel as PersonalAccessTokenModel) ??
            ({} as PersonalAccessTokenModel),
        organizationAllowedEmailDomainsModel:
            (overrides.organizationAllowedEmailDomainsModel as OrganizationAllowedEmailDomainsModel) ??
            (organizationAllowedEmailDomainsModel as unknown as OrganizationAllowedEmailDomainsModel),
        organizationSsoModel:
            organizationSsoModel as unknown as OrganizationSsoModel,
        organizationSettingsModel:
            organizationSettingsModel as unknown as OrganizationSettingsModel,
        userWarehouseCredentialsModel:
            (overrides.userWarehouseCredentialsModel as UserWarehouseCredentialsModel) ??
            ({} as UserWarehouseCredentialsModel),
        warehouseAvailableTablesModel: {} as WarehouseAvailableTablesModel,
        projectModel: projectModel as unknown as ProjectModel,
        featureFlagModel:
            (overrides.featureFlagModel as FeatureFlagModel) ??
            ({
                get: vi.fn<FeatureFlagModel['get']>(
                    async ({ featureFlagId }) => ({
                        id: featureFlagId,
                        enabled:
                            featureFlagId !==
                                CommercialFeatureFlags.PatScopeAuthoritative &&
                            featureFlagId !==
                                FeatureFlags.BlockPersonalEmailSignup,
                    }),
                ),
            } as unknown as FeatureFlagModel),
        userAvatarModel: {} as UserAvatarModel,
        userOnboardingModel: {} as UserOnboardingModel,
        userLearnProgressModel:
            (overrides.userLearnProgressModel as UserLearnProgressModel) ??
            ({} as UserLearnProgressModel),
        rolesModel: {
            ...rolesModelWithoutExtraRoles,
            ...overrides.rolesModel,
        } as unknown as RolesModel,
        inviteRenewalAuthorization,
    });

vi.spyOn(analyticsMock, 'track');
vi.spyOn(analyticsMock, 'group');
const auditLogSpy = vi
    .spyOn(winston, 'logAuditEvent')
    .mockImplementation(() => {});

const configWithEmailServer: LightdashConfig = {
    ...lightdashConfigMock,
    smtp: {
        host: 'localhost',
        port: 587,
        secure: false,
        allowInvalidCertificate: false,
        useAuth: false,
        auth: {
            user: '',
            pass: undefined,
            accessToken: undefined,
        },
        sender: {
            name: 'Lightdash',
            email: 'lightdash@example.com',
        },
        inlineImageCid: false,
    },
};

describe('UserService', () => {
    const userService = createUserService(lightdashConfigMock);

    afterEach(() => {
        vi.clearAllMocks();
    });

    // vi.clearAllMocks (afterEach) does not drain mock*Once queues, so a value
    // left unconsumed by one test would leak into the next. Reset the email
    // status mock each test and restore its default (a verified primary email)
    // so per-test overrides apply deterministically.
    beforeEach(() => {
        emailModel.getPrimaryEmailStatus.mockReset();
        emailModel.getPrimaryEmailStatus.mockResolvedValue(<EmailStatus>{
            email: 'example',
            isVerified: true,
        });
        userModel.getUserDetailsByUuid.mockReset();
        userModel.getUserDetailsByUuid.mockResolvedValue(userWithoutOrg);
        userModel.hasPassword.mockReset();
        userModel.hasPassword.mockResolvedValue(false);
        userModel.hasOpenIdIdentity.mockReset();
        userModel.hasOpenIdIdentity.mockResolvedValue(false);
    });

    describe('deleteWarehouseCredentials', () => {
        const credentialUuid = 'credential-uuid';
        const setupDelete = () => {
            const credentials = {
                deleteAiCredential: vi
                    .fn<UserWarehouseCredentialsModel['deleteAiCredential']>()
                    .mockResolvedValue({
                        warehouseType: WarehouseTypes.SNOWFLAKE,
                        projectUuid: 'project-uuid',
                    }),
                delete: vi
                    .fn<UserWarehouseCredentialsModel['delete']>()
                    .mockResolvedValue(undefined),
            };
            const flags = {
                get: vi.fn<FeatureFlagModel['get']>(
                    async ({ featureFlagId }) => ({
                        id: featureFlagId,
                        enabled: true,
                    }),
                ),
            };
            const service = createUserService(lightdashConfigMock, {
                userWarehouseCredentialsModel: credentials,
                featureFlagModel: flags,
            });
            return { service, credentials, flags };
        };

        const disconnectedCalls = () =>
            vi
                .mocked(analyticsMock.track)
                .mock.calls.filter(
                    ([event]) => event.event === 'agent_identity.disconnected',
                );

        test.each(['project-uuid', null])(
            'tracks a deleted AI credential with project %s',
            async (projectUuid) => {
                const { service, credentials, flags } = setupDelete();
                const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
                Object.assign(service, { logger });
                credentials.deleteAiCredential.mockResolvedValue({
                    warehouseType: WarehouseTypes.SNOWFLAKE,
                    projectUuid,
                });
                await service.deleteWarehouseCredentials(
                    sessionUser,
                    credentialUuid,
                );
                expect(logger.info).toHaveBeenCalledExactlyOnceWith(
                    'Agent sign-in disconnected',
                    {
                        userUuid: sessionUser.userUuid,
                        organizationUuid: sessionUser.organizationUuid,
                    },
                );
                expect(
                    JSON.stringify(
                        Object.values(logger).map((mock) => mock.mock.calls),
                    ),
                ).not.toContain(sessionUser.email);
                expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(
                    /refresh-token|private_key|SELECT/,
                );
                expect(
                    credentials.deleteAiCredential,
                ).toHaveBeenCalledExactlyOnceWith(
                    sessionUser.userUuid,
                    credentialUuid,
                );
                expect(credentials.delete).not.toHaveBeenCalled();
                expect(flags.get).toHaveBeenCalledExactlyOnceWith({
                    user: sessionUser,
                    featureFlagId: FeatureFlags.AgentIdentity,
                });
                expect(disconnectedCalls()).toEqual([
                    [
                        {
                            userId: sessionUser.userUuid,
                            event: 'agent_identity.disconnected',
                            properties: {
                                organizationId: sessionUser.organizationUuid,
                                userId: sessionUser.userUuid,
                                projectId: projectUuid,
                                warehouseType: WarehouseTypes.SNOWFLAKE,
                            },
                        },
                    ],
                ]);
                expect(JSON.stringify(disconnectedCalls())).not.toMatch(
                    /email|token|sql/i,
                );
                expect(analyticsMock.track).toHaveBeenCalledTimes(2);
            },
        );

        test('uses null for an absent organization', async () => {
            const { service } = setupDelete();
            await service.deleteWarehouseCredentials(
                { ...sessionUser, organizationUuid: undefined },
                credentialUuid,
            );
            expect(disconnectedCalls()).toEqual([
                [
                    {
                        userId: sessionUser.userUuid,
                        event: 'agent_identity.disconnected',
                        properties: {
                            organizationId: null,
                            userId: sessionUser.userUuid,
                            projectId: 'project-uuid',
                            warehouseType: WarehouseTypes.SNOWFLAKE,
                        },
                    },
                ],
            ]);
        });

        test('deletes an ordinary credential without a disconnection event', async () => {
            const { service, credentials, flags } = setupDelete();
            credentials.deleteAiCredential.mockResolvedValue(null);
            await expect(
                service.deleteWarehouseCredentials(sessionUser, credentialUuid),
            ).resolves.toBeUndefined();
            expect(credentials.delete).toHaveBeenCalledExactlyOnceWith(
                sessionUser.userUuid,
                credentialUuid,
            );
            expect(flags.get).not.toHaveBeenCalled();
            expect(analyticsMock.track).toHaveBeenCalledExactlyOnceWith({
                userId: sessionUser.userUuid,
                event: 'user_warehouse_credentials.deleted',
                properties: { credentialsId: credentialUuid },
            });
            expect(disconnectedCalls()).toEqual([]);
        });

        test('does not track a missing or already deleted credential', async () => {
            const { service, credentials, flags } = setupDelete();
            credentials.deleteAiCredential.mockResolvedValue(null);
            credentials.delete.mockRejectedValue(
                new NotFoundError('Credential not found'),
            );
            await expect(
                service.deleteWarehouseCredentials(sessionUser, credentialUuid),
            ).rejects.toThrow(NotFoundError);
            expect(flags.get).not.toHaveBeenCalled();
            expect(analyticsMock.track).not.toHaveBeenCalled();
        });

        test('does not track a failed AI delete', async () => {
            const { service, credentials, flags } = setupDelete();
            credentials.deleteAiCredential.mockRejectedValue(
                new Error('delete failed'),
            );
            await expect(
                service.deleteWarehouseCredentials(sessionUser, credentialUuid),
            ).rejects.toThrow('delete failed');
            expect(credentials.delete).not.toHaveBeenCalled();
            expect(flags.get).not.toHaveBeenCalled();
            expect(analyticsMock.track).not.toHaveBeenCalled();
        });

        test.each(['disabled', 'lookup failed'])(
            'keeps deletion successful when the flag is %s',
            async (state) => {
                const { service, flags } = setupDelete();
                if (state === 'disabled') {
                    flags.get.mockResolvedValue({
                        id: FeatureFlags.AgentIdentity,
                        enabled: false,
                    });
                } else {
                    flags.get.mockRejectedValue(
                        new Error('flag lookup failed'),
                    );
                }
                await expect(
                    service.deleteWarehouseCredentials(
                        sessionUser,
                        credentialUuid,
                    ),
                ).resolves.toBeUndefined();
                expect(disconnectedCalls()).toEqual([]);
                expect(analyticsMock.track).toHaveBeenCalledExactlyOnceWith({
                    userId: sessionUser.userUuid,
                    event: 'user_warehouse_credentials.deleted',
                    properties: { credentialsId: credentialUuid },
                });
            },
        );

        test.each([
            'user_warehouse_credentials.deleted',
            'agent_identity.disconnected',
        ])(
            'keeps deletion successful when %s tracking throws',
            async (failingEvent) => {
                const { service } = setupDelete();
                vi.mocked(analyticsMock.track).mockImplementation((event) => {
                    if (event.event === failingEvent)
                        throw new Error('tracking failed');
                });
                try {
                    await expect(
                        service.deleteWarehouseCredentials(
                            sessionUser,
                            credentialUuid,
                        ),
                    ).resolves.toBeUndefined();
                    expect(analyticsMock.track).toHaveBeenCalledTimes(2);
                    expect(disconnectedCalls()).toHaveLength(1);
                } finally {
                    vi.mocked(analyticsMock.track).mockReset();
                }
            },
        );
    });

    describe('checkNewUserRegistrationAllowed', () => {
        const configWith = (
            mode: LightdashMode,
            firstAdminEmail?: string,
        ): LightdashConfig => ({
            ...lightdashConfigMock,
            mode,
            auth: { ...lightdashConfigMock.auth, firstAdminEmail },
        });

        afterEach(() => {
            vi.clearAllMocks();
        });

        test('refuses sign-up on a Cloud instance with no organization and no first admin', async () => {
            const service = createUserService(
                configWith(LightdashMode.CLOUD_BETA),
            );

            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });

        test('allows only the first admin email on an instance with no organization', async () => {
            const service = createUserService(
                configWith(LightdashMode.CLOUD_BETA, 'admin@acme.com'),
            );

            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    ' Admin@Acme.com ',
                ),
            ).resolves.toBeUndefined();
            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    'admin@acme-analytics.com',
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });

        test('refuses other emails on a self-hosted instance when a first admin is set', async () => {
            const service = createUserService(
                configWith(LightdashMode.DEFAULT, 'admin@acme.com'),
            );

            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });

        test('keeps first-visitor sign-up on a self-hosted instance without a first admin', async () => {
            const service = createUserService(
                configWith(LightdashMode.DEFAULT),
            );

            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).resolves.toBeUndefined();
        });

        test('allows sign-up with an invite code', async () => {
            const service = createUserService(
                configWith(LightdashMode.CLOUD_BETA),
            );

            await expect(
                service.checkNewUserRegistrationAllowed(
                    'invite-code',
                    'someone@example.com',
                ),
            ).resolves.toBeUndefined();
            expect(organizationModel.hasOrgs).not.toHaveBeenCalled();
        });

        test('keeps the email domain rule once an organization exists', async () => {
            const service = createUserService(
                configWith(LightdashMode.CLOUD_BETA),
            );
            organizationModel.hasOrgs.mockResolvedValue(true);
            userModel.hasUsers.mockResolvedValue(true);

            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);

            organizationModel.getAllowedOrgsForDomain.mockResolvedValueOnce([
                organisation,
            ] as never);
            await expect(
                service.checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).resolves.toBeUndefined();

            organizationModel.hasOrgs.mockResolvedValue(false);
            userModel.hasUsers.mockResolvedValue(false);
        });
    });

    describe('closed signup mode', () => {
        const closedConfig: LightdashConfig = {
            ...lightdashConfigMock,
            signupMode: SignupMode.CLOSED,
            allowMultiOrgs: true,
        };
        const closedWithEmail: LightdashConfig = {
            ...closedConfig,
            smtp: configWithEmailServer.smtp,
        };
        const closedWithoutEmail: LightdashConfig = {
            ...closedConfig,
            smtp: undefined,
        };
        const createClosedService = (
            config: LightdashConfig = closedConfig,
        ) => {
            const service = createUserService(config);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            return service;
        };
        const allowDomain = () =>
            organizationAllowedEmailDomainsModel.isEmailDomainAllowedByAnyOrganization.mockResolvedValueOnce(
                true,
            );
        const passwordSignup = {
            firstName: 'Full',
            lastName: 'User',
            email: 'full@example.com',
            password: 'password1!',
        };

        beforeEach(() => {
            organizationModel.hasOrgs.mockResolvedValue(true);
            userModel.hasUsers.mockResolvedValue(true);
        });

        afterEach(() => {
            vi.clearAllMocks();
            organizationModel.hasOrgs.mockResolvedValue(false);
            userModel.hasUsers.mockResolvedValue(false);
        });

        test('closed: refusal uses the agreed wording', async () => {
            await expect(
                createClosedService().checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).rejects.toThrow(
                "New accounts can't be created on this instance. Ask an existing admin for an invite link.",
            );
        });

        test('closed: refuses an email on no allowed domain, even when multiple orgs are allowed', async () => {
            await expect(
                createClosedService().checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
        });

        test('closed: allows an email on an allowed domain', async () => {
            allowDomain();
            await expect(
                createClosedService().checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@acme.com',
                ),
            ).resolves.toBeUndefined();
        });

        test('closed: allows a mixed-case email on an allowed domain', async () => {
            allowDomain();
            await expect(
                createClosedService().checkNewUserRegistrationAllowed(
                    undefined,
                    'Ana@Acme.COM',
                ),
            ).resolves.toBeUndefined();
            expect(
                organizationAllowedEmailDomainsModel.isEmailDomainAllowedByAnyOrganization,
            ).toHaveBeenCalledWith('acme.com');
        });

        test('closed: the first admin can still register on an instance with no org', async () => {
            organizationModel.hasOrgs.mockResolvedValue(false);
            await expect(
                createClosedService().checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).resolves.toBeUndefined();
        });

        test('closed: createPendingSignup refuses before looking the email up', async () => {
            const service = createClosedService(closedWithEmail);
            const isEmailClaimed = vi.spyOn(
                service as unknown as {
                    isEmailClaimed: () => Promise<boolean>;
                },
                'isEmailClaimed',
            );
            await expect(
                service.createPendingSignup('new@example.com'),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
            expect(isEmailClaimed).not.toHaveBeenCalled();
            expect(pendingSignupModel.createWithinLimit).not.toHaveBeenCalled();
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
        });

        test('closed: createPendingSignup checks reCAPTCHA before the allowed-domain lookup', async () => {
            const service = createClosedService({
                ...closedWithEmail,
                auth: {
                    ...lightdashConfigMock.auth,
                    recaptcha: {
                        siteKey: 'test-key',
                        projectId: 'test-project',
                        enabled: true,
                    },
                },
            });
            await expect(
                service.createPendingSignup('new@example.com'),
            ).rejects.toThrow('Verification failed. Please try again.');
            expect(
                organizationAllowedEmailDomainsModel.isEmailDomainAllowedByAnyOrganization,
            ).not.toHaveBeenCalled();
            expect(pendingSignupModel.createWithinLimit).not.toHaveBeenCalled();
        });

        test('closed: verifyPendingSignup creates no user and deletes none', async () => {
            userModel.findUserByEmail.mockResolvedValue(userWithoutOrg);
            try {
                await expect(
                    createClosedService(closedWithEmail).verifyPendingSignup(
                        pendingSignupRecord.pendingSignupUuid,
                        '123456',
                    ),
                ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
            } finally {
                userModel.findUserByEmail.mockResolvedValue(undefined);
            }
            expect(userModel.deleteUnclaimedUser).not.toHaveBeenCalled();
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('closed: registerOrActivateUser without an invite creates no user', async () => {
            await expect(
                createClosedService(closedWithoutEmail).registerOrActivateUser(
                    passwordSignup,
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('closed: registerOrActivateUser with a live invite still activates', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: {
                    ...inviteLink,
                    expiresAt: new Date('2099-01-01'),
                },
                invitedByUserUuid: null,
            });
            const service = createClosedService(closedWithoutEmail);
            vi.spyOn(
                service,
                'sendOneTimePasscodeToPrimaryEmail',
            ).mockResolvedValue({ email: inviteLink.email, isVerified: false });
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: inviteLink.email,
                isVerified: false,
            });

            await service.registerOrActivateUser({
                inviteCode: inviteLink.inviteCode,
                firstName: 'Invited',
                lastName: 'User',
                password: 'password1!',
            });

            expect(userModel.activateUser).toHaveBeenCalledTimes(1);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('closed: first SSO sign-in by an unknown email is refused and an unclaimed user with that email is kept', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(undefined);
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce({
                ...sessionUser,
                // The database returns null for an org-less user here.
                organizationUuid: null as unknown as undefined,
            });
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: openIdUser.openId.email,
                isVerified: false,
            });

            await expect(
                createClosedService().loginWithOpenId(
                    openIdUser,
                    undefined,
                    undefined,
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
            expect(userModel.deleteUnclaimedUser).not.toHaveBeenCalled();
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        describe.each([
            ['closed mode', closedConfig],
            [
                'open mode with a single organization',
                { ...lightdashConfigMock, allowMultiOrgs: false },
            ],
        ])('SSO sign-in by a claimed user, %s', (_name, config) => {
            test('keeps the collision message and deletes nothing', async () => {
                userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                    undefined,
                );
                userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                    sessionUser,
                );
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                    email: openIdUser.openId.email,
                    isVerified: false,
                });

                const error = await createClosedService(config)
                    .loginWithOpenId(openIdUser, undefined, undefined)
                    .catch((e: unknown) => e);

                expect(error).toBeInstanceOf(ForbiddenError);
                expect((error as Error).message).toContain(
                    'An account for test@test.com',
                );
                expect((error as Error).message).not.toBe(
                    SIGNUP_CLOSED_USER_MESSAGE,
                );
                expect(userModel.deleteUnclaimedUser).not.toHaveBeenCalled();
                expect(userModel.createUser).not.toHaveBeenCalled();
            });
        });

        test('closed: SSO sign-in replaces an unclaimed user whose organization is null on an allowed domain', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(undefined);
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce({
                ...sessionUser,
                // The database returns null for an org-less user here.
                organizationUuid: null as unknown as undefined,
            });
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: openIdUser.openId.email,
                isVerified: false,
            });
            // Pre-delete check, registration check, registerUser check.
            allowDomain();
            allowDomain();
            allowDomain();
            userModel.deleteUnclaimedUser.mockResolvedValueOnce(true);

            await createClosedService().loginWithOpenId(
                openIdUser,
                undefined,
                undefined,
            );

            expect(userModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                sessionUser.userUuid,
            );
        });

        test('closed: SSO sign-in with a live invite for an email on no allowed domain still activates', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: {
                    ...inviteLink,
                    email: openIdUser.openId.email,
                    expiresAt: new Date('2099-01-01'),
                },
                invitedByUserUuid: null,
            });
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                undefined,
            );
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: openIdUser.openId.email,
                isVerified: false,
            });

            await createClosedService().loginWithOpenId(
                openIdUser,
                undefined,
                inviteLink.inviteCode,
            );

            expect(userModel.activateUser).toHaveBeenCalledTimes(1);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('closed: SSO sign-in by an existing user is unchanged', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                sessionUser,
            );

            await expect(
                createClosedService().loginWithOpenId(
                    openIdUser,
                    undefined,
                    undefined,
                ),
            ).resolves.toEqual(sessionUser);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        const auditEvents = () =>
            auditLogSpy.mock.calls.map(([event]) => event);

        test('closed: a refusal records signup_denied with the mode and the context', async () => {
            await expect(
                createClosedService().checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                    { ip: '203.0.113.7', userAgent: 'agent' },
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);

            expect(auditLogSpy).toHaveBeenCalledTimes(1);
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'signup_denied',
                    status: 'denied',
                    resource: expect.objectContaining({
                        type: 'User',
                        metadata: {
                            email: 'someone@example.com',
                            signupMode: SignupMode.CLOSED,
                        },
                    }),
                }),
            );
            expect(JSON.stringify(auditEvents())).toContain('203.0.113.7');
        });

        test('closed, email server on: a direct account request records signup_denied and keeps its message', async () => {
            const service = createUserService({
                ...configWithEmailServer,
                signupMode: SignupMode.CLOSED,
            });

            await expect(
                service.registerOrActivateUser(
                    {
                        firstName: 'Full',
                        lastName: 'User',
                        email: 'someone@example.com',
                        password: 'password1!',
                    },
                    { ip: '203.0.113.7', userAgent: 'agent' },
                ),
            ).rejects.toThrow(
                'Signing up requires email verification. Reload the page and try again.',
            );

            expect(auditLogSpy).toHaveBeenCalledTimes(1);
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'signup_denied',
                    status: 'denied',
                    resource: expect.objectContaining({
                        type: 'User',
                        metadata: {
                            email: 'someone@example.com',
                            signupMode: SignupMode.CLOSED,
                        },
                    }),
                }),
            );
            const serialized = JSON.stringify(auditEvents());
            expect(serialized).toContain('203.0.113.7');
            expect(serialized).not.toContain('password1!');
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('open, email server on: a direct account request records nothing', async () => {
            const service = createUserService({
                ...configWithEmailServer,
                signupMode: SignupMode.OPEN,
            });

            await expect(
                service.registerOrActivateUser({
                    firstName: 'Full',
                    lastName: 'User',
                    email: 'someone@example.com',
                    password: 'password1!',
                }),
            ).rejects.toThrow(
                'Signing up requires email verification. Reload the page and try again.',
            );

            expect(auditLogSpy).not.toHaveBeenCalled();
        });

        test('a refusal for the single-organization rule is not a signup_denied record', async () => {
            organizationModel.getAllowedOrgsForDomain.mockResolvedValueOnce([]);
            await expect(
                createUserService({
                    ...lightdashConfigMock,
                    signupMode: SignupMode.OPEN,
                    allowMultiOrgs: false,
                }).checkNewUserRegistrationAllowed(
                    undefined,
                    'someone@example.com',
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(auditLogSpy).not.toHaveBeenCalledWith(
                expect.objectContaining({ action: 'signup_denied' }),
            );
        });

        test('closed: a refusal logs neither a password nor a passcode', async () => {
            await expect(
                createClosedService(closedWithoutEmail).registerOrActivateUser(
                    passwordSignup,
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
            await expect(
                createClosedService(closedWithEmail).verifyPendingSignup(
                    pendingSignupRecord.pendingSignupUuid,
                    '123456',
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);

            const serialized = JSON.stringify(auditEvents());
            expect(serialized).toContain('signup_denied');
            expect(serialized).not.toContain(passwordSignup.password);
            expect(serialized).not.toContain('123456');
        });

        test('closed: a created user records user_created once with the basis', async () => {
            // Registration check, then registerUser.
            allowDomain();
            allowDomain();

            await createClosedService(
                closedWithoutEmail,
            ).registerOrActivateUser(passwordSignup, { ip: '203.0.113.7' });

            const created = auditEvents().filter(
                (event) => event.action === 'user_created',
            );
            expect(created).toHaveLength(1);
            expect(created[0]).toEqual(
                expect.objectContaining({
                    status: 'allowed',
                    resource: expect.objectContaining({
                        type: 'User',
                        metadata: {
                            email: passwordSignup.email,
                            basis: 'allowed_domain',
                            signupMode: SignupMode.CLOSED,
                            userUuid: sessionUser.userUuid,
                        },
                    }),
                }),
            );
            expect(JSON.stringify(auditEvents())).not.toContain(
                passwordSignup.password,
            );
        });

        test('open: a created user records user_created with the open mode and the user id', async () => {
            await createClosedService({
                ...closedWithoutEmail,
                signupMode: SignupMode.OPEN,
            }).registerOrActivateUser(passwordSignup);

            expect(
                auditEvents().filter(
                    (event) => event.action === 'user_created',
                ),
            ).toEqual([
                expect.objectContaining({
                    resource: expect.objectContaining({
                        type: 'User',
                        metadata: {
                            email: passwordSignup.email,
                            basis: 'open',
                            signupMode: SignupMode.OPEN,
                            userUuid: sessionUser.userUuid,
                        },
                    }),
                }),
            ]);
        });

        test('registerUser refuses on its own when a caller skipped the check', async () => {
            const service = createClosedService(closedWithEmail);
            vi.spyOn(
                service,
                'checkNewUserRegistrationAllowed',
            ).mockResolvedValue(undefined);

            await expect(
                service.verifyPendingSignup(
                    pendingSignupRecord.pendingSignupUuid,
                    '123456',
                ),
            ).rejects.toThrow(SIGNUP_CLOSED_USER_MESSAGE);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });
    });

    describe('joinOrg by allowed email domain', () => {
        const userWithoutOrganization: SessionUser = { ...sessionUser };
        delete userWithoutOrganization.organizationUuid;

        test('groups the user after joining the organization', async () => {
            vi.mocked(emailModel.getPrimaryEmailStatus).mockResolvedValueOnce({
                email: 'person@example.com',
                isVerified: true,
            });
            vi.mocked(
                organizationAllowedEmailDomainsModel.getAllowedEmailDomains,
            ).mockResolvedValueOnce({
                organizationUuid: organisation.organizationUuid,
                emailDomains: ['example.com'],
                role: OrganizationMemberRole.MEMBER,
                projects: [],
            });

            await userService.joinOrg(
                userWithoutOrganization,
                organisation.organizationUuid,
            );

            expect(vi.mocked(userModel.joinOrg)).toHaveBeenCalledOnce();
            expect(vi.mocked(analyticsMock.group)).toHaveBeenCalledWith({
                userId: userWithoutOrganization.userUuid,
                groupId: organisation.organizationUuid,
                traits: {},
            });
            expect(
                vi.mocked(userModel.joinOrg).mock.invocationCallOrder[0],
            ).toBeLessThan(
                vi.mocked(analyticsMock.group).mock.invocationCallOrder[0],
            );
        });

        test('does not group the user when the email domain is not allowed', async () => {
            vi.mocked(emailModel.getPrimaryEmailStatus).mockResolvedValueOnce({
                email: 'person@other.com',
                isVerified: true,
            });
            vi.mocked(
                organizationAllowedEmailDomainsModel.getAllowedEmailDomains,
            ).mockResolvedValueOnce({
                organizationUuid: organisation.organizationUuid,
                emailDomains: ['example.com'],
                role: OrganizationMemberRole.MEMBER,
                projects: [],
            });

            await expect(
                userService.joinOrg(
                    userWithoutOrganization,
                    organisation.organizationUuid,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(vi.mocked(userModel.joinOrg)).not.toHaveBeenCalled();
            expect(vi.mocked(analyticsMock.group)).not.toHaveBeenCalled();
        });
    });

    describe('password login CAPTCHA', () => {
        const buildService = (enabled = true, mode = LightdashMode.DEFAULT) =>
            createUserService({
                ...lightdashConfigMock,
                mode,
                auth: {
                    ...lightdashConfigMock.auth,
                    recaptcha: {
                        enabled,
                        siteKey: 'key',
                        projectId: 'project',
                    },
                },
            });

        test.each([undefined, false])(
            'checks the password without a token when shared CAPTCHA is %s',
            async (enabled) => {
                const service =
                    enabled === undefined ? userService : buildService(enabled);
                await service.loginWithPassword('user@example.com', 'password');
                expect(
                    userModel.getUserByPrimaryEmailAndPassword,
                ).toHaveBeenCalledWith('user@example.com', 'password');
            },
        );

        test.each([LightdashMode.DEFAULT, LightdashMode.CLOUD_BETA])(
            'rejects the first password attempt without CAPTCHA in %s',
            async (mode) => {
                await expect(
                    buildService(true, mode).loginWithPassword(
                        'user@example.com',
                        'password',
                    ),
                ).rejects.toMatchObject({ statusCode: 403 });
                expect(
                    userModel.getUserByPrimaryEmailAndPassword,
                ).not.toHaveBeenCalled();
            },
        );

        test('verifies the password action and still checks the password after a passing CAPTCHA', async () => {
            const request = vi
                .spyOn(GoogleAuth.prototype, 'request')
                .mockResolvedValueOnce({
                    data: {
                        tokenProperties: {
                            valid: true,
                            hostname: new URL(lightdashConfigMock.siteUrl)
                                .hostname,
                            action: 'password_login',
                        },
                        riskAnalysis: { score: 0.9 },
                    },
                } as Awaited<ReturnType<GoogleAuth['request']>>);
            try {
                await buildService().loginWithPassword(
                    'user@example.com',
                    'password',
                    undefined,
                    'token',
                );
                expect(
                    userModel.getUserByPrimaryEmailAndPassword,
                ).toHaveBeenCalledWith('user@example.com', 'password');
                expect(request.mock.invocationCallOrder[0]).toBeLessThan(
                    userModel.getUserByPrimaryEmailAndPassword.mock
                        .invocationCallOrder[0],
                );
            } finally {
                request.mockRestore();
            }
        });
    });

    describe('organization selection during login', () => {
        const selectedOrganization = {
            organizationUuid: 'selected-organization-uuid',
            organizationName: 'Selected organization',
            organizationCreatedAt: new Date('2025-01-01T00:00:00.000Z'),
        };
        const otherOrganization = {
            organizationUuid: 'other-organization-uuid',
            organizationName: 'Other organization',
            organizationCreatedAt: new Date('2025-01-02T00:00:00.000Z'),
        };
        const organizationlessSessionUser: SessionUser = { ...sessionUser };
        delete organizationlessSessionUser.organizationUuid;
        delete organizationlessSessionUser.organizationName;
        delete organizationlessSessionUser.organizationCreatedAt;
        delete organizationlessSessionUser.role;

        test('allows password login for a user without an organization', async () => {
            userModel.getOrganizationsForUser.mockResolvedValueOnce([]);

            const result = await userService.loginWithPassword(
                'user@example.com',
                'password',
            );

            expect(result).not.toHaveProperty('organizationUuid');
        });

        test('rejects password login for a user in multiple organizations', async () => {
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                selectedOrganization,
                otherOrganization,
            ]);

            await expect(
                userService.loginWithPassword('user@example.com', 'password'),
            ).rejects.toThrow(
                new ForbiddenError('User is part of multiple organizations'),
            );
        });

        test('returns the resolved organization for a single-organization password login', async () => {
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                selectedOrganization,
            ]);

            await expect(
                userService.loginWithPassword('user@example.com', 'password'),
            ).resolves.toEqual({
                ...userWithoutOrg,
                ...selectedOrganization,
            });
        });

        test('allows OpenID login for a user without an organization', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                organizationlessSessionUser,
            );
            userModel.getOrganizationsForUser.mockResolvedValueOnce([]);

            const result = await userService.loginWithOpenId(
                openIdUser,
                undefined,
                undefined,
            );

            expect(result).not.toHaveProperty('organizationUuid');
        });

        test('rejects OpenID login for a user in multiple organizations', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                organizationlessSessionUser,
            );
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                selectedOrganization,
                otherOrganization,
            ]);

            await expect(
                userService.loginWithOpenId(openIdUser, undefined, undefined),
            ).rejects.toThrow(
                new ForbiddenError('User is part of multiple organizations'),
            );
        });

        test('returns the resolved organization for a single-organization OpenID login', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                organizationlessSessionUser,
            );
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                selectedOrganization,
            ]);

            await expect(
                userService.loginWithOpenId(openIdUser, undefined, undefined),
            ).resolves.toEqual({
                ...organizationlessSessionUser,
                ...selectedOrganization,
            });
        });
    });

    describe('OpenID login through an organization SSO method', () => {
        const victimOrganization = {
            organizationUuid: 'victim-organization-uuid',
            organizationName: 'Victim organization',
            organizationCreatedAt: new Date('2025-01-01T00:00:00.000Z'),
        };
        const loginThroughOrgSso = (ssoOrganizationUuid: string) =>
            userService.loginWithOpenId(
                openIdUser,
                undefined,
                undefined,
                undefined,
                undefined,
                { ssoOrganizationUuid },
            );

        test.each([
            ['a member', OrganizationMemberRole.MEMBER, [victimOrganization]],
            ['an admin', OrganizationMemberRole.ADMIN, [victimOrganization]],
            ['a user without an organization', undefined, []],
        ])(
            'refuses an identity of %s outside the SSO organization',
            async (_label, role, organizations) => {
                userModel.findSessionUserByOpenId.mockResolvedValueOnce({
                    ...sessionUser,
                    role,
                });
                userModel.getOrganizationsForUser.mockResolvedValueOnce(
                    organizations,
                );
                openIdIdentityModel.updateIdentityByOpenId.mockClear();

                await expect(
                    loginThroughOrgSso('attacker-organization-uuid'),
                ).rejects.toThrow(
                    new ForbiddenError('Unable to sign in with this method.'),
                );
                expect(
                    openIdIdentityModel.updateIdentityByOpenId,
                ).not.toHaveBeenCalled();
            },
        );

        test('logs in an identity that belongs to the same organization', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                sessionUser,
            );
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                victimOrganization,
            ]);

            const result = await loginThroughOrgSso(
                victimOrganization.organizationUuid,
            );

            expect(result.organizationUuid).toBe(
                victimOrganization.organizationUuid,
            );
        });
    });

    describe('OpenID sign-in while logged in', () => {
        const newOidcIdentity: OpenIdUser = {
            openId: {
                ...openIdUser.openId,
                issuer: 'https://idp.example.com',
                issuerType: OpenIdIdentityIssuerType.GENERIC_OIDC,
                subject: 'new-subject',
            },
        };

        test('does not link a new identity without a link intent', async () => {
            await expect(
                userService.loginWithOpenId(
                    newOidcIdentity,
                    sessionUser,
                    undefined,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(openIdIdentityModel.createIdentity).not.toHaveBeenCalled();
        });

        test('does not link a new identity from another organization SSO method', async () => {
            await expect(
                userService.loginWithOpenId(
                    newOidcIdentity,
                    sessionUser,
                    undefined,
                    undefined,
                    undefined,
                    {
                        linkIntentConfirmed: true,
                        ssoOrganizationUuid: 'another-organization-uuid',
                    },
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(openIdIdentityModel.createIdentity).not.toHaveBeenCalled();
        });

        test.each([
            ['an instance SSO method', undefined],
            ['the user organization SSO method', sessionUser.organizationUuid],
        ])(
            'links a new identity with a link intent from %s',
            async (_label, ssoOrganizationUuid) => {
                const result = await userService.loginWithOpenId(
                    newOidcIdentity,
                    sessionUser,
                    undefined,
                    undefined,
                    undefined,
                    { linkIntentConfirmed: true, ssoOrganizationUuid },
                );

                expect(result.userUuid).toBe(sessionUser.userUuid);
                expect(openIdIdentityModel.createIdentity).toHaveBeenCalledWith(
                    expect.objectContaining({
                        userId: sessionUser.userId,
                        issuer: newOidcIdentity.openId.issuer,
                        subject: newOidcIdentity.openId.subject,
                    }),
                );
            },
        );
    });

    describe('OAuth grants', () => {
        test('stores a provider grant for the session user', async () => {
            await userService.storeOAuthGrant(
                sessionUser,
                OpenIdIdentityIssuerType.GOOGLE,
                'refresh-token',
                ['scope-a'],
                openIdUser.openId,
            );

            expect(userOAuthGrantsModel.upsertGrant).toHaveBeenCalledWith({
                userUuid: sessionUser.userUuid,
                provider: OpenIdIdentityIssuerType.GOOGLE,
                subject: openIdUser.openId.subject,
                email: openIdUser.openId.email,
                scopes: ['scope-a'],
                refreshToken: 'refresh-token',
            });
        });

        test('reads Google access tokens from OAuth grants', async () => {
            const generateAccessToken = vi
                .spyOn(UserService, 'generateGoogleAccessToken')
                .mockResolvedValueOnce('access-token');

            await expect(
                userService.getAccessToken(sessionUser, 'bigquery'),
            ).resolves.toBe('access-token');
            expect(userOAuthGrantsModel.getRefreshToken).toHaveBeenCalledWith(
                sessionUser.userUuid,
                OpenIdIdentityIssuerType.GOOGLE,
            );
            expect(generateAccessToken).toHaveBeenCalledWith(
                'refresh-token',
                'bigquery',
            );
        });
    });

    describe('getAccountByUserUuid', () => {
        test('should return a session account for normal users', async () => {
            const account = await userService.getAccountByUserUuid('userUuid');

            expect(userModel.findSessionUserByUUID).toHaveBeenCalledWith(
                'userUuid',
            );
            expect(account.isSessionUser()).toBe(true);
            expect(account.isServiceAccount()).toBe(false);
        });

        test('should not look up service accounts on an unlicensed instance', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                license: { licenseKey: null, licenseCertificate: null },
            });

            const account = await service.getAccountByUserUuid('userUuid');

            expect(
                userModel.findServiceAccountByUserUuid,
            ).not.toHaveBeenCalled();
            expect(account.isSessionUser()).toBe(true);
        });

        test('should return a service account when the user backs a service account', async () => {
            // No env var or feature flag is needed: the licence is the gate.
            const service = createUserService(licensedConfigMock, {
                featureFlagModel: {
                    get: vi.fn(async ({ featureFlagId }) => ({
                        id: featureFlagId,
                        enabled: false,
                    })),
                },
            });
            (
                userModel.findServiceAccountByUserUuid as import('vitest').Mock
            ).mockResolvedValueOnce({
                uuid: 'service-account-uuid',
                description: 'CI preview',
                scopes: ['system:developer'],
                organizationUuid: organisation.organizationUuid,
            });

            const account = await service.getAccountByUserUuid('userUuid');

            expect(account.isServiceAccount()).toBe(true);
            expect(account.authentication).toMatchObject({
                type: 'service-account',
                serviceAccountUuid: 'service-account-uuid',
                serviceAccountDescription: 'CI preview',
            });
            expect(account.user.id).toBe('userUuid');
        });
    });

    describe('canRunJobsAs', () => {
        const inactive = { userUuid: 'userUuid', isActive: false };
        const serviceAccount = (expiresAt: Date | null) => ({
            uuid: 'service-account-uuid',
            description: 'CI preview',
            scopes: [],
            organizationUuid: organisation.organizationUuid,
            expiresAt,
        });
        const mockServiceAccount = (
            value: ReturnType<typeof serviceAccount> | undefined,
        ) =>
            (
                userModel.findServiceAccountByUserUuid as import('vitest').Mock
            ).mockResolvedValueOnce(value);

        test('allows an active user without a service account lookup', async () => {
            const service = createUserService(licensedConfigMock);
            expect(
                await service.canRunJobsAs({ ...inactive, isActive: true }),
            ).toBe(true);
            expect(
                userModel.findServiceAccountByUserUuid,
            ).not.toHaveBeenCalled();
        });

        test('refuses a deactivated user on an unlicensed instance', async () => {
            expect(await userService.canRunJobsAs(inactive)).toBe(false);
            expect(
                userModel.findServiceAccountByUserUuid,
            ).not.toHaveBeenCalled();
        });

        test.each([
            ['a deactivated person', undefined, false],
            ['an expired service account', serviceAccount(new Date(0)), false],
            ['a service account with no expiry', serviceAccount(null), true],
            [
                'a service account that expires later',
                serviceAccount(new Date(Date.now() + 60_000)),
                true,
            ],
        ])('for %s returns %s', async (_name, found, expected) => {
            const service = createUserService(licensedConfigMock);
            mockServiceAccount(found);
            expect(await service.canRunJobsAs(inactive)).toBe(expected);
        });
    });

    describe('getAccountByUserUuidAndOrg', () => {
        test('should preserve the requested organization for normal users', async () => {
            const account = await userService.getAccountByUserUuidAndOrg(
                'userUuid',
                'organizationUuid',
            );

            expect(userModel.findSessionUserAndOrgByUuid).toHaveBeenCalledWith(
                'userUuid',
                'organizationUuid',
            );
            expect(account.isSessionUser()).toBe(true);
            expect(account.isServiceAccount()).toBe(false);
        });

        test('should preserve service-account authentication', async () => {
            const service = createUserService(licensedConfigMock);
            (
                userModel.findServiceAccountByUserUuid as import('vitest').Mock
            ).mockResolvedValueOnce({
                uuid: 'service-account-uuid',
                description: 'CI preview',
                scopes: ['system:developer'],
                organizationUuid: organisation.organizationUuid,
            });

            const account = await service.getAccountByUserUuidAndOrg(
                'userUuid',
                organisation.organizationUuid,
            );

            expect(account.isServiceAccount()).toBe(true);
            expect(account.authentication).toMatchObject({
                type: 'service-account',
                serviceAccountUuid: 'service-account-uuid',
                serviceAccountDescription: 'CI preview',
            });
        });
    });

    describe('updateUser', () => {
        test('should reject an invalid email before persisting', async () => {
            await expect(
                userService.updateUser(sessionUser, {
                    email: "x' OR '1'='1@evil.com",
                }),
            ).rejects.toThrow(ParameterError);
            expect(userModel.updateUser).not.toHaveBeenCalled();
        });

        test('should persist a valid email', async () => {
            await userService.updateUser(sessionUser, {
                firstName: 'firstName',
                lastName: 'lastName',
                email: sessionUser.email!,
            });
            expect(userModel.updateUser).toHaveBeenCalled();
        });

        test.each([
            { firstName: '<script>alert(1)</script>' },
            { lastName: '<img src=x onerror=alert(1)>' },
        ])('rejects HTML in a user name before persisting', async (data) => {
            await expect(
                userService.updateUser(sessionUser, data),
            ).rejects.toThrow(
                new ParameterError(
                    'First name and last name must not contain HTML',
                ),
            );
            expect(userModel.updateUser).not.toHaveBeenCalled();
        });

        describe('sessions after an email change', () => {
            const onSessionEnded = vi.fn(async () => {});
            const changeEmail = () =>
                userService.updateUser(
                    sessionUser,
                    { email: 'new@lightdash.com' },
                    undefined,
                    { sessionId: 'session-id', onSessionEnded },
                );

            beforeEach(() => {
                onSessionEnded.mockClear();
                userModel.updateUser.mockClear();
                emailClient.sendOneTimePasscodeEmail.mockClear();
            });

            test('asks the model to end them with the change', async () => {
                await changeEmail();
                expect(userModel.updateUser).toHaveBeenCalledExactlyOnceWith(
                    sessionUser.userUuid,
                    sessionUser.email,
                    expect.objectContaining({ email: 'new@lightdash.com' }),
                    false,
                    {
                        endSessionsOnEmailChange: true,
                        callerSessionId: 'session-id',
                    },
                );
            });

            test('reports the version from the change, before the new code is sent', async () => {
                userModel.updateUser.mockResolvedValueOnce({
                    ...sessionUser,
                    endedCallerSessionAtVersion: 4,
                });

                const updatedUser = await changeEmail();

                expect(onSessionEnded).toHaveBeenCalledExactlyOnceWith(4);
                expect(onSessionEnded.mock.invocationCallOrder[0]).toBeLessThan(
                    emailClient.sendOneTimePasscodeEmail.mock
                        .invocationCallOrder[0],
                );
                expect(updatedUser).not.toHaveProperty(
                    'endedCallerSessionAtVersion',
                );
            });

            test('reports nothing when the update did not end the session', async () => {
                await changeEmail();
                expect(onSessionEnded).not.toHaveBeenCalled();
            });

            test('reports the version even when the new code cannot be sent', async () => {
                userModel.updateUser.mockResolvedValueOnce({
                    ...sessionUser,
                    endedCallerSessionAtVersion: 4,
                });
                vi.spyOn(
                    userService,
                    'sendOneTimePasscodeToPrimaryEmail',
                ).mockRejectedValueOnce(new Error('SMTP down'));

                await expect(changeEmail()).rejects.toThrow('SMTP down');
                expect(onSessionEnded).toHaveBeenCalledExactlyOnceWith(4);
            });
        });

        describe('notice to the old address', () => {
            const changeEmail = () =>
                userService.updateUser(sessionUser, {
                    email: 'new@lightdash.com',
                });

            beforeEach(() => {
                emailClient.sendAccountSecurityEmail.mockClear();
                emailClient.sendOneTimePasscodeEmail.mockClear();
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                    email: 'old@lightdash.com',
                    isVerified: true,
                });
            });

            afterEach(() => {
                emailModel.getPrimaryEmailStatus.mockReset();
                emailModel.getPrimaryEmailStatus.mockResolvedValue({
                    email: 'example',
                    isVerified: true,
                });
            });

            test('is sent when the email changes', async () => {
                await changeEmail();
                expect(
                    emailClient.sendAccountSecurityEmail,
                ).toHaveBeenCalledExactlyOnceWith({
                    recipient: 'old@lightdash.com',
                    change: 'email_changed',
                    changedAt: expect.any(Date),
                });
                // The update deletes the old address
                expect(
                    emailModel.getPrimaryEmailStatus.mock
                        .invocationCallOrder[0],
                ).toBeLessThan(
                    userModel.updateUser.mock.invocationCallOrder[0],
                );
            });

            test('is not sent when the email stays the same', async () => {
                await userService.updateUser(sessionUser, {
                    firstName: 'New',
                    email: sessionUser.email!,
                });
                expect(
                    emailClient.sendAccountSecurityEmail,
                ).not.toHaveBeenCalled();
            });

            test('is not sent to an address that was never verified', async () => {
                emailModel.getPrimaryEmailStatus.mockReset();
                emailModel.getPrimaryEmailStatus.mockResolvedValue({
                    email: 'typo@lightdash.com',
                    isVerified: false,
                });
                await changeEmail();
                expect(
                    emailClient.sendAccountSecurityEmail,
                ).not.toHaveBeenCalled();
            });

            test('is skipped without an email client', async () => {
                emailClient.canSendEmail.mockReturnValueOnce(false);
                await changeEmail();
                expect(
                    emailClient.sendAccountSecurityEmail,
                ).not.toHaveBeenCalled();
            });

            test('does not hold up the new code while it is still sending', async () => {
                let finishSending = () => {};
                emailClient.sendAccountSecurityEmail.mockReturnValueOnce(
                    new Promise<undefined>((resolve) => {
                        finishSending = () => resolve(undefined);
                    }),
                );
                await changeEmail();
                expect(
                    emailClient.sendAccountSecurityEmail,
                ).toHaveBeenCalledOnce();
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).toHaveBeenCalledOnce();
                finishSending();
            });

            test('does not fail the change or the new code when sending fails', async () => {
                emailClient.sendAccountSecurityEmail.mockRejectedValueOnce(
                    new Error('SMTP down'),
                );
                await expect(changeEmail()).resolves.toBeDefined();
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).toHaveBeenCalledOnce();
            });
        });

        describe('while an admin impersonates the user', () => {
            const impersonatedUser: SessionUser = {
                ...sessionUser,
                impersonation: {
                    adminId: 'admin-1',
                    adminEmail: 'admin@example.com',
                    adminRole: 'admin',
                },
            };

            test('refuses a new email before persisting', async () => {
                await expect(
                    userService.updateUser(impersonatedUser, {
                        firstName: 'New',
                        email: 'new@lightdash.com',
                    }),
                ).rejects.toThrow(ForbiddenError);
                expect(userModel.updateUser).not.toHaveBeenCalled();
            });

            test('still updates the profile when the email is unchanged', async () => {
                await userService.updateUser(impersonatedUser, {
                    firstName: 'New',
                    email: sessionUser.email!.toUpperCase(),
                });
                expect(userModel.updateUser).toHaveBeenCalledWith(
                    sessionUser.userUuid,
                    sessionUser.email,
                    expect.objectContaining({
                        firstName: 'New',
                        email: undefined,
                    }),
                    false,
                    {
                        endSessionsOnEmailChange: true,
                        callerSessionId: undefined,
                    },
                );
            });
        });
    });

    describe('audit events for account changes', () => {
        const context = { ip: '203.0.113.7', userAgent: 'agent' };
        const eventsFor = (action: string) =>
            auditLogSpy.mock.calls
                .map(([event]) => event)
                .filter((event) => event.action === action);

        test('records an email change with the old and the new address', async () => {
            vi.spyOn(
                userService,
                'sendOneTimePasscodeToPrimaryEmail',
            ).mockResolvedValueOnce({
                email: 'new@lightdash.com',
                isVerified: false,
            });

            await userService.updateUser(
                sessionUser,
                { email: 'New@lightdash.com' },
                context,
            );

            expect(eventsFor('email_change')).toEqual([
                expect.objectContaining({
                    status: 'allowed',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                    }),
                    context: expect.objectContaining(context),
                    resource: expect.objectContaining({
                        metadata: {
                            email: 'new@lightdash.com',
                            previousEmail: sessionUser.email!.toLowerCase(),
                            userUuid: sessionUser.userUuid,
                            sessionsEnded: true,
                        },
                    }),
                }),
            ]);
        });

        test.each([
            { name: 'stays the same', email: sessionUser.email! },
            {
                name: 'only changes casing',
                email: sessionUser.email!.toUpperCase(),
            },
        ])(
            'keeps the address and records nothing when it $name',
            async ({ email }) => {
                const sendCode = vi.spyOn(
                    userService,
                    'sendOneTimePasscodeToPrimaryEmail',
                );
                sendCode.mockClear();

                await userService.updateUser(
                    sessionUser,
                    { firstName: 'New', email },
                    context,
                );

                expect(userModel.updateUser).toHaveBeenCalledWith(
                    sessionUser.userUuid,
                    sessionUser.email,
                    expect.objectContaining({ email: undefined }),
                    false,
                    {
                        endSessionsOnEmailChange: true,
                        callerSessionId: undefined,
                    },
                );
                expect(sendCode).not.toHaveBeenCalled();
                expect(eventsFor('email_change')).toEqual([]);
            },
        );

        test.each([
            { name: 'after', verifies: true },
            { name: 'not without', verifies: false },
        ])(
            'records a passwordless invite as accepted $name the email verification',
            async ({ verifies }) => {
                vi.mocked(
                    inviteLinkModel.getByCodeWithInviter,
                ).mockResolvedValueOnce({
                    inviteLink: {
                        ...inviteLink,
                        expiresAt: new Date('2099-01-01'),
                    },
                    invitedByUserUuid: null,
                });
                const service = createUserService(configWithEmailServer);
                vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(
                    true,
                );
                const failure = new Error('verification failed');
                if (!verifies) {
                    vi.mocked(
                        emailModel.verifyUserEmailIfExists,
                    ).mockRejectedValueOnce(failure);
                }

                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                    email: inviteLink.email,
                    isVerified: false,
                });
                const accepted = service.activateUserFromInviteWithoutPassword(
                    inviteLink.inviteCode,
                    context,
                );
                if (verifies) {
                    await accepted;
                } else {
                    await expect(accepted).rejects.toBe(failure);
                }

                expect(eventsFor('invite_accepted')).toHaveLength(
                    verifies ? 1 : 0,
                );
            },
        );

        test.each([
            {
                name: 'the attempt that starts the lock',
                error: new PasswordLoginLockStartedError(
                    new Date('2099-01-01'),
                    { canResetPassword: true },
                    {
                        userUuid: 'locked-user-uuid',
                        organizationUuid: 'locked-org-uuid',
                    },
                ),
                locks: 1,
            },
            {
                name: 'an attempt during the lock',
                error: new PasswordLoginBlockedError(new Date('2099-01-01'), {
                    canResetPassword: true,
                }),
                locks: 0,
            },
        ])('records account_locked $locks time(s) for $name', async (data) => {
            const service = createUserService(lightdashConfigMock);
            userModel.getUserByPrimaryEmailAndPassword.mockRejectedValueOnce(
                data.error,
            );
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);

            await expect(
                service.loginWithPassword(
                    'User@lightdash.com',
                    'wrong',
                    context,
                ),
            ).rejects.toBe(data.error);

            expect(eventsFor('login')).toEqual([
                expect.objectContaining({
                    status: 'denied',
                    reason: 'Account is locked after failed logins',
                }),
            ]);
            const locked = eventsFor('account_locked');
            expect(locked).toHaveLength(data.locks);
            locked.forEach((event) =>
                expect(event).toMatchObject({
                    status: 'denied',
                    reason: 'failed_password_attempts',
                    context,
                    actor: { uuid: 'unknown' },
                    resource: {
                        organizationUuid: 'locked-org-uuid',
                        metadata: {
                            email: 'user@lightdash.com',
                            userUuid: 'locked-user-uuid',
                        },
                    },
                }),
            );
        });
    });

    describe('completeUserSetup', () => {
        test('persists and tracks a trimmed answer', async () => {
            await userService.completeUserSetup(sessionUser, {
                jobTitle: '',
                howDidYouHearAboutUs: '  A podcast  ',
                enableEmailDomainAccess: false,
                isMarketingOptedIn: true,
                isTrackingAnonymized: false,
            });

            expect(vi.mocked(userModel.updateUser)).toHaveBeenCalledWith(
                sessionUser.userUuid,
                undefined,
                {
                    isSetupComplete: true,
                    isTrackingAnonymized: false,
                    isMarketingOptedIn: true,
                    howDidYouHearAboutUs: 'A podcast',
                },
            );
            expect(vi.mocked(analyticsMock.track)).toHaveBeenCalledWith({
                event: 'hear_about_us.submitted',
                userId: sessionUser.userUuid,
                properties: {
                    organizationId: sessionUser.organizationUuid,
                    onboardingFlow: 'new',
                    answered: true,
                    answer: 'A podcast',
                },
            });
        });

        test('persists and tracks a skipped answer', async () => {
            await userService.completeUserSetup(sessionUser, {
                jobTitle: '',
                howDidYouHearAboutUs: '',
                enableEmailDomainAccess: false,
                isMarketingOptedIn: true,
                isTrackingAnonymized: false,
            });

            expect(vi.mocked(userModel.updateUser)).toHaveBeenCalledWith(
                sessionUser.userUuid,
                undefined,
                {
                    isSetupComplete: true,
                    isTrackingAnonymized: false,
                    isMarketingOptedIn: true,
                    howDidYouHearAboutUs: '',
                },
            );
            expect(vi.mocked(analyticsMock.track)).toHaveBeenCalledWith({
                event: 'hear_about_us.submitted',
                userId: sessionUser.userUuid,
                properties: {
                    organizationId: sessionUser.organizationUuid,
                    onboardingFlow: 'new',
                    answered: false,
                    answer: null,
                },
            });
        });

        test('saves the trimmed first and last name', async () => {
            await userService.completeUserSetup(sessionUser, {
                firstName: ' Ada ',
                lastName: 'Lovelace ',
                jobTitle: '',
                enableEmailDomainAccess: false,
                isMarketingOptedIn: true,
                isTrackingAnonymized: false,
            });

            expect(vi.mocked(userModel.updateUser)).toHaveBeenCalledWith(
                sessionUser.userUuid,
                undefined,
                expect.objectContaining({
                    firstName: 'Ada',
                    lastName: 'Lovelace',
                    isSetupComplete: true,
                }),
            );
        });

        test('rejects a name with HTML', async () => {
            await expect(
                userService.completeUserSetup(sessionUser, {
                    firstName: '<b>Ada</b>',
                    lastName: 'Lovelace',
                    jobTitle: '',
                    enableEmailDomainAccess: false,
                    isMarketingOptedIn: true,
                    isTrackingAnonymized: false,
                }),
            ).rejects.toThrow(ParameterError);
            expect(vi.mocked(userModel.updateUser)).not.toHaveBeenCalled();
        });

        test('does not track when the referral answer is omitted (invited member)', async () => {
            await userService.completeUserSetup(sessionUser, {
                jobTitle: '',
                enableEmailDomainAccess: false,
                isMarketingOptedIn: true,
                isTrackingAnonymized: false,
            });

            expect(vi.mocked(userModel.updateUser)).toHaveBeenCalledWith(
                sessionUser.userUuid,
                undefined,
                {
                    isSetupComplete: true,
                    isTrackingAnonymized: false,
                    isMarketingOptedIn: true,
                    howDidYouHearAboutUs: undefined,
                },
            );
            expect(vi.mocked(analyticsMock.track)).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'hear_about_us.submitted',
                }),
            );
        });
    });

    describe('delete', () => {
        const orglessActor: SessionUser = {
            ...sessionUser,
            userUuid: userWithoutOrg.userUuid,
        };

        test('allows a user without an organization to delete their own account', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.delete(orglessActor, userWithoutOrg.userUuid);

            expect(sessionModel.deleteAllByUserUuid).toHaveBeenCalledWith(
                userWithoutOrg.userUuid,
            );
            expect(userModel.delete).toHaveBeenCalledWith(
                userWithoutOrg.userUuid,
            );
        });

        test('rejects deleting a different user without an organization', async () => {
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.delete(sessionUser, userWithoutOrg.userUuid),
            ).rejects.toThrow(ForbiddenError);
            expect(userModel.delete).not.toHaveBeenCalled();
        });

        test('deletes an org member when the organization has no admins', async () => {
            const memberUser: LightdashUser = {
                ...userWithoutOrg,
                organizationUuid: sessionUser.organizationUuid,
            };
            vi.mocked(userModel.getUserDetailsByUuid).mockResolvedValueOnce(
                memberUser,
            );
            const orgAdmin: SessionUser = {
                ...sessionUser,
                ability: new Ability<PossibleAbilities>([
                    {
                        subject: 'OrganizationMemberProfile',
                        action: ['delete'],
                    },
                ]),
            };
            const service = createUserService(lightdashConfigMock);

            await service.delete(orgAdmin, memberUser.userUuid);

            expect(userModel.delete).toHaveBeenCalledWith(memberUser.userUuid);
        });
    });

    describe('leaveOrganization', () => {
        const organizationMember = (
            role: OrganizationMemberRole,
            userUuid = sessionUser.userUuid,
        ): OrganizationMemberProfile => ({
            userUuid,
            userCreatedAt: new Date(),
            userUpdatedAt: new Date(),
            firstName: 'First',
            lastName: 'Last',
            email: `${userUuid}@example.com`,
            organizationUuid: organisation.organizationUuid,
            role,
            roleUuid: undefined,
            isActive: true,
            avatarUrl: null,
            avatarGradient: null,
        });
        const userDetails: LightdashUser = {
            ...userWithoutOrg,
            userUuid: sessionUser.userUuid,
            organizationUuid: sessionUser.organizationUuid,
        };

        test('refuses the sole admin and emits a denied audit event', async () => {
            const admin = organizationMember(OrganizationMemberRole.ADMIN);
            vi.mocked(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).mockResolvedValueOnce(admin);
            vi.mocked(
                organizationMemberProfileModel.getOrganizationAdmins,
            ).mockResolvedValueOnce([admin]);
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.leaveOrganization(sessionUser),
            ).rejects.toThrow(ForbiddenError);

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'leave_organization',
                    status: 'denied',
                    reason: 'Last admin in organization',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                    }),
                    resource: expect.objectContaining({
                        type: 'OrganizationMembership',
                        organizationUuid: sessionUser.organizationUuid,
                        metadata: { role: OrganizationMemberRole.ADMIN },
                    }),
                }),
            );
            expect(userModel.delete).not.toHaveBeenCalled();
        });

        test('allows an admin to leave when another admin remains', async () => {
            const admin = organizationMember(OrganizationMemberRole.ADMIN);
            const coAdmin = organizationMember(
                OrganizationMemberRole.ADMIN,
                'co-admin-uuid',
            );
            vi.mocked(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).mockResolvedValueOnce(admin);
            vi.mocked(
                organizationMemberProfileModel.getOrganizationAdmins,
            ).mockResolvedValueOnce([admin, coAdmin]);
            vi.mocked(userModel.getUserDetailsByUuid).mockResolvedValueOnce(
                userDetails,
            );
            const service = createUserService(lightdashConfigMock);

            await service.leaveOrganization(sessionUser);

            expect(userModel.delete).toHaveBeenCalledWith(sessionUser.userUuid);
        });

        test('allows a non-admin member to leave', async () => {
            const member = organizationMember(OrganizationMemberRole.MEMBER);
            const admin = organizationMember(
                OrganizationMemberRole.ADMIN,
                'admin-uuid',
            );
            vi.mocked(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).mockResolvedValueOnce(member);
            vi.mocked(
                organizationMemberProfileModel.getOrganizationAdmins,
            ).mockResolvedValueOnce([admin]);
            vi.mocked(userModel.getUserDetailsByUuid).mockResolvedValueOnce(
                userDetails,
            );
            const service = createUserService(lightdashConfigMock);
            const memberUser = {
                ...sessionUser,
                role: OrganizationMemberRole.MEMBER,
            };

            await service.leaveOrganization(memberUser);

            expect(userModel.delete).toHaveBeenCalledWith(sessionUser.userUuid);
        });
    });

    const recaptchaEnabledAuth = {
        ...lightdashConfigMock.auth,
        recaptcha: {
            siteKey: 'test-key',
            projectId: 'test-project',
            enabled: true,
        },
    };

    describe('registerOrActivateUser', () => {
        test('rejects HTML in a user name before registration', async () => {
            await expect(
                userService.registerOrActivateUser({
                    firstName: '<svg onload=alert(1)>',
                    lastName: 'User',
                    email: 'xss@example.com',
                    password: 'password1!',
                }),
            ).rejects.toThrow(
                new ParameterError(
                    'First name and last name must not contain HTML',
                ),
            );
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('refuses to create an account when emails can be verified', async () => {
            const service = createUserService(configWithEmailServer);

            await expect(
                service.registerOrActivateUser({
                    firstName: 'Full',
                    lastName: 'User',
                    email: 'full@example.com',
                    password: 'password1!',
                }),
            ).rejects.toThrow(
                new ForbiddenError(
                    'Signing up requires email verification. Reload the page and try again.',
                ),
            );
            await expect(
                service.registerOrActivateUser({
                    email: 'email-only@example.com',
                }),
            ).rejects.toThrow(ForbiddenError);

            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('rejects an email-only user without an email server', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                smtp: undefined,
            });

            await expect(
                service.registerOrActivateUser({
                    email: 'email-only@example.com',
                }),
            ).rejects.toThrow(
                new ForbiddenError(
                    'Email-only signup requires an email server to be configured',
                ),
            );

            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('rejects public password sign-up without a CAPTCHA token when enabled', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: recaptchaEnabledAuth,
            });

            await expect(
                service.registerOrActivateUser({
                    firstName: 'Full',
                    lastName: 'User',
                    email: 'full@example.com',
                    password: 'password1!',
                }),
            ).rejects.toThrow('Verification failed. Please try again.');

            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('registers a user with a password', async () => {
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            const sendOneTimePasscodeSpy = vi
                .spyOn(service, 'sendOneTimePasscodeToPrimaryEmail')
                .mockResolvedValue({
                    email: 'full@example.com',
                    isVerified: false,
                });

            await service.registerOrActivateUser({
                firstName: 'Full',
                lastName: 'User',
                email: 'full@example.com',
                password: 'password1!',
            });

            expect(vi.mocked(userModel.createUser)).toHaveBeenCalledWith(
                {
                    firstName: 'Full',
                    lastName: 'User',
                    email: 'full@example.com',
                    password: 'password1!',
                },
                true,
                false,
                false,
            );
            expect(sendOneTimePasscodeSpy).toHaveBeenCalledWith(
                sessionUser,
                'signup_verification',
            );
        });
    });

    describe('createPendingSignup', () => {
        const createService = () => {
            const service = createUserService(configWithEmailServer);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            return service;
        };

        test('rejects a sign-up code request without a CAPTCHA token when enabled', async () => {
            const service = createUserService({
                ...configWithEmailServer,
                auth: recaptchaEnabledAuth,
            });

            await expect(
                service.createPendingSignup('new@example.com'),
            ).rejects.toThrow('Verification failed. Please try again.');

            expect(pendingSignupModel.createWithinLimit).not.toHaveBeenCalled();
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
        });

        test('emails a passcode without creating a user', async () => {
            const result =
                await createService().createPendingSignup('New@Example.com');

            expect(result).toEqual({
                pendingSignupUuid: pendingSignupRecord.pendingSignupUuid,
                email: pendingSignupRecord.email,
                expiresAt: new Date(
                    pendingSignupRecord.createdAt.getTime() + 15 * 60 * 1000,
                ),
            });
            expect(pendingSignupModel.createWithinLimit).toHaveBeenCalledWith(
                { email: 'new@example.com', passcode: expect.any(String) },
                { maxSignups: 5, windowSeconds: 3600 },
            );
            const [{ passcode }] =
                pendingSignupModel.createWithinLimit.mock.calls[0];
            expect(emailClient.sendOneTimePasscodeEmail).toHaveBeenCalledWith({
                recipient: pendingSignupRecord.email,
                passcode,
            });
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('requires an email server', async () => {
            await expect(
                createUserService(lightdashConfigMock).createPendingSignup(
                    'new@example.com',
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(pendingSignupModel.createWithinLimit).not.toHaveBeenCalled();
        });

        test('rejects an email whose account is in an organization', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);

            await expect(
                createService().createPendingSignup('new@example.com'),
            ).rejects.toThrow(AlreadyExistsError);
            expect(pendingSignupModel.createWithinLimit).not.toHaveBeenCalled();
        });

        test('rejects an email whose account verified it', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce(userWithoutOrg);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: 'new@example.com',
                isVerified: true,
            });

            await expect(
                createService().createPendingSignup('new@example.com'),
            ).rejects.toThrow(AlreadyExistsError);
            expect(pendingSignupModel.createWithinLimit).not.toHaveBeenCalled();
        });

        test('accepts an email held by an account that never verified it', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce(userWithoutOrg);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: 'new@example.com',
                isVerified: false,
            });

            await createService().createPendingSignup('new@example.com');

            expect(pendingSignupModel.createWithinLimit).toHaveBeenCalledOnce();
            expect(userModel.deleteUnclaimedUser).not.toHaveBeenCalled();
        });

        test('rejects sign-ups over the limit for an email', async () => {
            pendingSignupModel.createWithinLimit.mockResolvedValueOnce(
                undefined,
            );

            await expect(
                createService().createPendingSignup('new@example.com'),
            ).rejects.toThrow(TooManyRequestsError);
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
        });

        test('does not count a sign-up whose email failed to send', async () => {
            emailClient.sendOneTimePasscodeEmail.mockRejectedValueOnce(
                new Error('smtp down'),
            );

            await expect(
                createService().createPendingSignup('new@example.com'),
            ).rejects.toThrow('smtp down');
            expect(pendingSignupModel.delete).toHaveBeenCalledWith(
                pendingSignupRecord.pendingSignupUuid,
            );
            expect(authRateLimitModel.release).toHaveBeenCalled();
        });

        test('counts a sign-up against its email domain and the instance', async () => {
            await createService().createPendingSignup('New@Lightdash.com');

            expect(authRateLimitModel.recordWithinLimits.mock.calls).toEqual([
                [
                    'signup_domain:lightdash.com',
                    [{ maxEvents: 20, windowSeconds: 3600 }],
                ],
                ['signup_instance', [{ maxEvents: 200, windowSeconds: 3600 }]],
            ]);
            expect(authRateLimitModel.release).not.toHaveBeenCalled();
        });

        test('rejects sign-ups over the limit for an email domain', async () => {
            authRateLimitModel.recordWithinLimits.mockResolvedValueOnce(
                undefined,
            );

            await expect(
                createService().createPendingSignup('new@lightdash.com'),
            ).rejects.toThrow(TooManyRequestsError);

            expect(
                authRateLimitModel.recordWithinLimits,
            ).toHaveBeenCalledOnce();
            expect(pendingSignupModel.delete).toHaveBeenCalledWith(
                pendingSignupRecord.pendingSignupUuid,
            );
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'signup_denied',
                    reason: 'domain_rate_limit',
                }),
            );
        });

        test('rejects sign-ups over the instance limit and gives the domain its count back', async () => {
            authRateLimitModel.recordWithinLimits
                .mockResolvedValueOnce('domain-event-uuid')
                .mockResolvedValueOnce(undefined);

            await expect(
                createService().createPendingSignup('new@lightdash.com'),
            ).rejects.toThrow(TooManyRequestsError);

            expect(authRateLimitModel.release).toHaveBeenCalledWith(
                'domain-event-uuid',
            );
            expect(pendingSignupModel.delete).toHaveBeenCalledWith(
                pendingSignupRecord.pendingSignupUuid,
            );
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'signup_denied',
                    reason: 'instance_rate_limit',
                }),
            );
        });

        test('does not count a sign-up refused by the per-email limit', async () => {
            pendingSignupModel.createWithinLimit.mockResolvedValueOnce(
                undefined,
            );

            await expect(
                createService().createPendingSignup('new@lightdash.com'),
            ).rejects.toThrow(TooManyRequestsError);

            expect(
                authRateLimitModel.recordWithinLimits,
            ).not.toHaveBeenCalled();
        });

        test('gives both counts back when the email fails to send and the sign-up cannot be deleted', async () => {
            emailClient.sendOneTimePasscodeEmail.mockRejectedValueOnce(
                new Error('smtp down'),
            );
            pendingSignupModel.delete.mockRejectedValueOnce(
                new Error('database down'),
            );

            await expect(
                createService().createPendingSignup('new@lightdash.com'),
            ).rejects.toThrow('database down');

            expect(authRateLimitModel.release).toHaveBeenCalledTimes(2);
        });

        test('does not count a public email provider per domain', async () => {
            await createService().createPendingSignup('someone@gmail.com');

            expect(
                authRateLimitModel.recordWithinLimits.mock.calls.map(
                    ([key]) => key,
                ),
            ).toEqual(['signup_instance']);
        });

        test('skips a limit set to 0', async () => {
            const service = createUserService({
                ...configWithEmailServer,
                signupRateLimits: {
                    maxPerDomainPerHour: 0,
                    maxPerInstancePerHour: 0,
                },
            });
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);

            await service.createPendingSignup('new@lightdash.com');

            expect(
                authRateLimitModel.recordWithinLimits,
            ).not.toHaveBeenCalled();
            expect(emailClient.sendOneTimePasscodeEmail).toHaveBeenCalledOnce();
        });

        test('does not count a sign-up that is refused before the limits', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: 'new@example.com',
                isVerified: true,
            });

            await expect(
                createService().createPendingSignup('new@lightdash.com'),
            ).rejects.toThrow();

            expect(
                authRateLimitModel.recordWithinLimits,
            ).not.toHaveBeenCalled();
        });

        test('lets the sign-up through when the limits cannot be checked', async () => {
            authRateLimitModel.recordWithinLimits.mockRejectedValue(
                new Error('database down'),
            );

            await createService().createPendingSignup('new@lightdash.com');

            expect(emailClient.sendOneTimePasscodeEmail).toHaveBeenCalledOnce();
            authRateLimitModel.recordWithinLimits.mockImplementation(
                async () => 'rate-limit-event-uuid',
            );
        });
    });

    describe('verifyPendingSignup', () => {
        const createService = () => {
            const service = createUserService(configWithEmailServer);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            return service;
        };
        const verify = () =>
            createService().verifyPendingSignup(
                pendingSignupRecord.pendingSignupUuid,
                '123456',
            );

        test('creates the user with a verified email', async () => {
            const result = await verify();

            expect(pendingSignupModel.attemptPasscode).toHaveBeenCalledWith(
                pendingSignupRecord.pendingSignupUuid,
                '123456',
                { maxAttempts: 5, expirySeconds: 900 },
            );
            expect(userModel.createUser).toHaveBeenCalledWith(
                { firstName: '', lastName: '', email: 'new@example.com' },
                true,
                false,
                true,
            );
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
            expect(pendingSignupModel.deleteAllByEmail).toHaveBeenCalledWith(
                'new@example.com',
            );
            expect(analyticsMock.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'user.verified',
                    userId: sessionUser.userUuid,
                }),
            );
            expect(result).toEqual(sessionUser);
        });

        test('rejects a wrong passcode and reports the attempts left', async () => {
            pendingSignupModel.attemptPasscode.mockResolvedValueOnce({
                pendingSignup: { ...pendingSignupRecord, numberOfAttempts: 2 },
                isPasscodeValid: false,
            });

            await expect(verify()).rejects.toThrow(
                new AuthorizationError('Wrong code. 3 attempts left.'),
            );
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('rejects the last wrong passcode as out of attempts', async () => {
            pendingSignupModel.attemptPasscode.mockResolvedValueOnce({
                pendingSignup: { ...pendingSignupRecord, numberOfAttempts: 5 },
                isPasscodeValid: false,
            });

            await expect(verify()).rejects.toThrow(
                new AuthorizationError(
                    'Too many attempts. Send a new code to try again.',
                ),
            );
        });

        test('rejects a sign-up that is out of attempts', async () => {
            pendingSignupModel.attemptPasscode.mockResolvedValueOnce(undefined);
            pendingSignupModel.find.mockResolvedValueOnce({
                ...pendingSignupRecord,
                numberOfAttempts: 5,
            });

            await expect(verify()).rejects.toThrow(
                new AuthorizationError(
                    'Too many attempts. Send a new code to try again.',
                ),
            );
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test.each([
            ['expired', { ...pendingSignupRecord, createdAt: new Date(0) }],
            ['unknown', undefined],
        ])('rejects an %s sign-up', async (_, found) => {
            pendingSignupModel.attemptPasscode.mockResolvedValueOnce(undefined);
            pendingSignupModel.find.mockResolvedValueOnce(found);

            await expect(verify()).rejects.toThrow(
                new AuthorizationError(
                    'This code has expired. Send a new one.',
                ),
            );
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('replaces an account that never verified the email', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce(userWithoutOrg);
            userModel.deleteUnclaimedUser.mockResolvedValueOnce(true);

            await verify();

            expect(userModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                userWithoutOrg.userUuid,
            );
            expect(userModel.createUser).toHaveBeenCalledOnce();
        });

        test('rejects an email claimed since the sign-up started', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);

            await expect(verify()).rejects.toThrow(AlreadyExistsError);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });
    });

    describe('personal email sign-up block', () => {
        const blockedMessage =
            "You can't sign up with a personal email. Use your work email.";
        // Real resolver over a Console instance default; no ENV lists, preview off.
        const createService = (blockEnabled: boolean) => {
            const database = ((table: string) => {
                let flagId: unknown;
                const query = {
                    where: (column: string, value: unknown) => {
                        if (column === 'flag_id') flagId = value;
                        return query;
                    },
                    first: async () =>
                        table === FeatureFlagsTableName &&
                        flagId === FeatureFlags.BlockPersonalEmailSignup
                            ? { flag_id: flagId, default_enabled: blockEnabled }
                            : undefined,
                };
                return query;
            }) as unknown as Knex;
            const service = createUserService(lightdashConfigMock, {
                featureFlagModel: new FeatureFlagModel({
                    database,
                    lightdashConfig: {
                        ...lightdashConfigMock,
                        enabledFeatureFlags: new Set<string>(),
                        disabledFeatureFlags: new Set<string>(),
                        previewFeatureFlags: { enabled: false },
                    },
                }),
            });
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            vi.spyOn(
                service,
                'sendOneTimePasscodeToPrimaryEmail',
            ).mockResolvedValue({ email: 'user@gmail.com', isVerified: false });
            return service;
        };
        const passwordSignup = (email: string) => ({
            firstName: 'New',
            lastName: 'User',
            email,
            password: 'password1!',
        });
        const gmailOpenIdUser = {
            openId: { ...openIdUser.openId, email: 'user@gmail.com' },
        };

        test('blocks password sign-up with a personal email', async () => {
            await expect(
                createService(true).registerOrActivateUser(
                    passwordSignup('User@Gmail.com'),
                ),
            ).rejects.toThrow(new ForbiddenError(blockedMessage));
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('blocks first-time SSO sign-up with a personal email', async () => {
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                undefined,
            );

            await expect(
                createService(true).loginWithOpenId(
                    gmailOpenIdUser,
                    undefined,
                    undefined,
                ),
            ).rejects.toThrow(new ForbiddenError(blockedMessage));
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('allows personal email sign-up when the flag is off', async () => {
            await createService(false).registerOrActivateUser(
                passwordSignup('user@gmail.com'),
            );
            expect(userModel.createUser).toHaveBeenCalledTimes(1);
        });

        test('allows sign-up with a company email', async () => {
            await createService(true).registerOrActivateUser(
                passwordSignup('user@acme.com'),
            );
            expect(userModel.createUser).toHaveBeenCalledTimes(1);
        });

        test('lets an existing SSO user with a personal email log in', async () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce({
                ...sessionUser,
                email: 'user@gmail.com',
            });

            await createService(true).loginWithOpenId(
                gmailOpenIdUser,
                undefined,
                undefined,
            );
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('lets an invited user with a personal email accept the invite', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: {
                    ...inviteLink,
                    email: 'user@gmail.com',
                    expiresAt: new Date('2099-01-01'),
                },
                invitedByUserUuid: null,
            });
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: 'user@gmail.com',
                isVerified: false,
            });

            await createService(true).registerOrActivateUser({
                inviteCode: inviteLink.inviteCode,
                firstName: 'Invited',
                lastName: 'User',
                password: 'password1!',
            });

            expect(userModel.activateUser).toHaveBeenCalledTimes(1);
            expect(userModel.createUser).not.toHaveBeenCalled();
        });
    });

    describe('activateUserFromInviteWithoutPassword', () => {
        const validInviteLink = {
            ...inviteLink,
            email: 'invitee@example.com',
            expiresAt: new Date('2099-01-01'),
        };
        const memberUser = {
            ...sessionUser,
            userUuid: validInviteLink.userUuid,
            email: validInviteLink.email,
            role: OrganizationMemberRole.MEMBER,
        };

        test('activates the invited user without a password and consumes the invite', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            vi.mocked(
                userModel.activateUserWithoutPassword,
            ).mockResolvedValueOnce(memberUser);
            vi.mocked(userModel.findSessionUserByUUID).mockResolvedValueOnce(
                memberUser,
            );
            const service = createUserService(lightdashConfigMock);
            const loginMethodAllowedSpy = vi
                .spyOn(service, 'isLoginMethodAllowed')
                .mockResolvedValue(true);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: validInviteLink.email,
                isVerified: false,
            });

            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                ),
            ).resolves.toEqual(memberUser);

            expect(loginMethodAllowedSpy).toHaveBeenCalledWith(
                validInviteLink.email,
                'email',
            );
            expect(userModel.activateUserWithoutPassword).toHaveBeenCalledWith(
                validInviteLink.userUuid,
            );
            expect(inviteLinkModel.deleteByCode).toHaveBeenCalledWith(
                validInviteLink.inviteCode,
            );
            expect(emailClient.sendOneTimePasscodeEmail).not.toHaveBeenCalled();
            expect(analyticsMock.track).toHaveBeenCalledWith({
                event: 'user.created',
                userId: memberUser.userUuid,
                properties: {
                    context: 'accept_invite',
                    createdUserId: memberUser.userUuid,
                    organizationId: memberUser.organizationUuid,
                    userConnectionType: 'email_only',
                    onboardingFlow: 'new',
                    isOrganizationCreator: false,
                },
            });
        });

        test('requires SSO instead of activating the invited user when local authentication is disabled', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(false);

            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                ),
            ).rejects.toThrow(
                new ForbiddenError('Your organisation requires SSO sign-in'),
            );

            expect(
                userModel.activateUserWithoutPassword,
            ).not.toHaveBeenCalled();
            expect(inviteLinkModel.deleteByCode).not.toHaveBeenCalled();
        });

        test('rejects an expired invite without activating the user', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockRejectedValueOnce(new ExpiredError('Invite link expired'));
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                ),
            ).rejects.toThrow(new ExpiredError('Invite link expired'));

            expect(
                userModel.activateUserWithoutPassword,
            ).not.toHaveBeenCalled();
        });

        test('returns not found for an unknown invite without activating the user', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockRejectedValueOnce(new NotFoundError('No invite link found'));
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.activateUserFromInviteWithoutPassword('unknown'),
            ).rejects.toThrow(new NotFoundError('No invite link found'));

            expect(
                userModel.activateUserWithoutPassword,
            ).not.toHaveBeenCalled();
            expect(inviteLinkModel.deleteByCode).not.toHaveBeenCalled();
        });

        test('returns not found when the same invite is consumed again', async () => {
            vi.mocked(inviteLinkModel.getByCodeWithInviter)
                .mockResolvedValueOnce({
                    inviteLink: validInviteLink,
                    invitedByUserUuid: null,
                })
                .mockRejectedValueOnce(
                    new NotFoundError('No invite link found'),
                );
            vi.mocked(
                userModel.activateUserWithoutPassword,
            ).mockResolvedValueOnce(memberUser);
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: validInviteLink.email,
                isVerified: false,
            });

            await service.activateUserFromInviteWithoutPassword(
                validInviteLink.inviteCode,
            );
            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                ),
            ).rejects.toThrow(new NotFoundError('No invite link found'));

            expect(userModel.activateUserWithoutPassword).toHaveBeenCalledTimes(
                1,
            );
        });

        test('applies allowed-domain project memberships for a member invite', async () => {
            const allowedEmailDomainsModel: Pick<
                OrganizationAllowedEmailDomainsModel,
                'findAllowedEmailDomains'
            > = {
                findAllowedEmailDomains: vi.fn<
                    OrganizationAllowedEmailDomainsModel['findAllowedEmailDomains']
                >(async () => ({
                    organizationUuid: memberUser.organizationUuid!,
                    emailDomains: ['example.com'],
                    role: OrganizationMemberRole.MEMBER,
                    projects: [
                        {
                            projectUuid: 'project-uuid',
                            role: ProjectMemberRole.VIEWER,
                        },
                    ],
                })),
            };
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            vi.mocked(
                userModel.activateUserWithoutPassword,
            ).mockResolvedValueOnce(memberUser);
            const service = createUserService(lightdashConfigMock, {
                organizationAllowedEmailDomainsModel: allowedEmailDomainsModel,
            });
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: validInviteLink.email,
                isVerified: false,
            });

            await service.activateUserFromInviteWithoutPassword(
                validInviteLink.inviteCode,
            );

            expect(userModel.addProjectMemberships).toHaveBeenCalledWith(
                memberUser.userUuid,
                { 'project-uuid': ProjectMemberRole.VIEWER },
            );
        });

        test('preserves an admin invite role without applying member defaults', async () => {
            const adminUser = {
                ...memberUser,
                role: OrganizationMemberRole.ADMIN,
            };
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            vi.mocked(
                userModel.activateUserWithoutPassword,
            ).mockResolvedValueOnce(adminUser);
            vi.mocked(userModel.findSessionUserByUUID).mockResolvedValueOnce(
                adminUser,
            );
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: validInviteLink.email,
                isVerified: false,
            });

            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                ),
            ).resolves.toMatchObject({ role: OrganizationMemberRole.ADMIN });

            expect(
                organizationAllowedEmailDomainsModel.findAllowedEmailDomains,
            ).not.toHaveBeenCalled();
            expect(userModel.addProjectMemberships).not.toHaveBeenCalled();
        });

        test('rejects one-click activation when the invite targets an account that can already sign in', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: validInviteLink.email,
                isVerified: true,
            });
            const context = { ip: '203.0.113.7', userAgent: 'agent' };

            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                    context,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(
                userModel.activateUserWithoutPassword,
            ).not.toHaveBeenCalled();
            expect(inviteLinkModel.deleteByCode).not.toHaveBeenCalled();
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'invite_accepted',
                    status: 'denied',
                    context: expect.objectContaining(context),
                }),
            );
        });

        const ssoActivation = {
            openId: {
                ...openIdUser.openId,
                email: validInviteLink.email,
            },
        };

        test('allows SSO activation when the invite targets an existing active account', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            userModel.getUserDetailsByUuid.mockResolvedValue({
                ...userWithoutOrg,
                isPending: false,
                isActive: true,
            });
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            // A password or one-click accept would be blocked here; SSO is
            // exempt because the identity provider proves ownership.

            await service.activateUserFromInvite(
                validInviteLink.inviteCode,
                ssoActivation,
            );

            expect(userModel.activateUser).toHaveBeenCalledWith(
                validInviteLink.userUuid,
                expect.objectContaining({
                    openId: expect.objectContaining({
                        email: validInviteLink.email,
                    }),
                }),
            );
        });

        test('rejects SSO activation when the existing account is deactivated', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            userModel.getUserDetailsByUuid.mockResolvedValue({
                ...userWithoutOrg,
                isPending: false,
                isActive: false,
            });
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);

            await expect(
                service.activateUserFromInvite(
                    validInviteLink.inviteCode,
                    ssoActivation,
                ),
            ).rejects.toThrow(DeactivatedAccountError);
            expect(userModel.activateUser).not.toHaveBeenCalled();
        });

        test('rejects SSO activation when the method belongs to a different organization', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            userModel.getUserDetailsByUuid.mockResolvedValue({
                ...userWithoutOrg,
                isPending: false,
                isActive: true,
            });
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);

            await expect(
                service.activateUserFromInvite(
                    validInviteLink.inviteCode,
                    ssoActivation,
                    undefined,
                    'a-different-organization-uuid',
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(userModel.activateUser).not.toHaveBeenCalled();
        });

        test('rejects one-click activation when the invited account already has a password', async () => {
            vi.mocked(
                inviteLinkModel.getByCodeWithInviter,
            ).mockResolvedValueOnce({
                inviteLink: validInviteLink,
                invitedByUserUuid: null,
            });
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                email: validInviteLink.email,
                isVerified: false,
            });
            vi.mocked(userModel.hasPassword).mockResolvedValueOnce(true);

            await expect(
                service.activateUserFromInviteWithoutPassword(
                    validInviteLink.inviteCode,
                ),
            ).rejects.toThrow(ForbiddenError);

            expect(
                userModel.activateUserWithoutPassword,
            ).not.toHaveBeenCalled();
        });
    });

    describe('getInviteLinkWithAuthenticationOptions', () => {
        // A fresh placeholder has no verified email, password, or SSO identity.
        const freshPlaceholder = () => {
            emailModel.getPrimaryEmailStatus.mockResolvedValue({
                email: inviteLink.email,
                isVerified: false,
            });
            userModel.hasPassword.mockResolvedValue(false);
            userModel.hasOpenIdIdentity.mockResolvedValue(false);
        };

        test('returns the SSO provider and disables local invite flows when SSO is required', async () => {
            freshPlaceholder();
            vi.mocked(inviteLinkModel.getByCode).mockResolvedValueOnce(
                inviteLink,
            );
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'getLoginOptions').mockResolvedValue({
                showOptions: [OpenIdIdentityIssuerType.GOOGLE],
                forceRedirect: true,
                redirectUri: 'https://example.com/api/v1/login/google',
            });
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(false);

            await expect(
                service.getInviteLinkWithAuthenticationOptions(
                    inviteLink.inviteCode,
                ),
            ).resolves.toEqual({
                ...inviteLink,
                authentication: {
                    allowOneClickActivation: false,
                    allowPasswordSignup: false,
                    accountAlreadyExists: false,
                    ssoProviders: [OpenIdIdentityIssuerType.GOOGLE],
                },
            });
        });

        test('allows one-click and password signup for a fresh placeholder when local login is enabled', async () => {
            freshPlaceholder();
            vi.mocked(inviteLinkModel.getByCode).mockResolvedValueOnce(
                inviteLink,
            );
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'getLoginOptions').mockResolvedValue({
                showOptions: [],
                forceRedirect: false,
                redirectUri: undefined,
            });
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);

            await expect(
                service.getInviteLinkWithAuthenticationOptions(
                    inviteLink.inviteCode,
                ),
            ).resolves.toEqual({
                ...inviteLink,
                authentication: {
                    allowOneClickActivation: true,
                    allowPasswordSignup: true,
                    accountAlreadyExists: false,
                    ssoProviders: [],
                },
            });
        });

        test.each([
            [
                'a verified primary email',
                () =>
                    emailModel.getPrimaryEmailStatus.mockResolvedValue({
                        email: inviteLink.email,
                        isVerified: true,
                    }),
            ],
            [
                'an existing password',
                () => userModel.hasPassword.mockResolvedValue(true),
            ],
            [
                'an existing SSO identity',
                () => userModel.hasOpenIdIdentity.mockResolvedValue(true),
            ],
        ])(
            'flags accountAlreadyExists and hides local invite flows when the invited user has %s',
            async (_label, setup) => {
                freshPlaceholder();
                setup();
                vi.mocked(inviteLinkModel.getByCode).mockResolvedValueOnce(
                    inviteLink,
                );
                const service = createUserService(lightdashConfigMock);
                vi.spyOn(service, 'getLoginOptions').mockResolvedValue({
                    showOptions: [OpenIdIdentityIssuerType.GOOGLE],
                    forceRedirect: false,
                    redirectUri: undefined,
                });
                vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(
                    true,
                );

                await expect(
                    service.getInviteLinkWithAuthenticationOptions(
                        inviteLink.inviteCode,
                    ),
                ).resolves.toEqual({
                    ...inviteLink,
                    authentication: {
                        allowOneClickActivation: false,
                        allowPasswordSignup: false,
                        accountAlreadyExists: true,
                        ssoProviders: [OpenIdIdentityIssuerType.GOOGLE],
                    },
                });
            },
        );
    });

    test('keeps password-based invite activation unchanged', async () => {
        vi.mocked(inviteLinkModel.getByCodeWithInviter).mockResolvedValueOnce({
            inviteLink: { ...inviteLink, expiresAt: new Date('2099-01-01') },
            invitedByUserUuid: null,
        });
        const service = createUserService(lightdashConfigMock);
        vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
        vi.spyOn(
            service,
            'sendOneTimePasscodeToPrimaryEmail',
        ).mockResolvedValue({
            email: inviteLink.email,
            isVerified: false,
        });
        const activation = {
            firstName: 'Invite',
            lastName: 'User',
            password: 'password1!',
        };

        const context = { ip: '203.0.113.7', userAgent: 'agent' };
        emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
            email: inviteLink.email,
            isVerified: false,
        });
        await service.activateUserFromInvite(
            inviteLink.inviteCode,
            activation,
            context,
        );

        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'invite_accepted',
                status: 'allowed',
                context: expect.objectContaining(context),
                resource: expect.objectContaining({
                    metadata: {
                        email: inviteLink.email.toLowerCase(),
                        userUuid: sessionUser.userUuid,
                        userConnectionType: 'password',
                        invitedByUserUuid: null,
                    },
                }),
            }),
        );
        expect(userModel.activateUser).toHaveBeenCalledWith(
            inviteLink.userUuid,
            activation,
        );
        expect(service.sendOneTimePasscodeToPrimaryEmail).toHaveBeenCalledWith(
            sessionUser,
            'signup_verification',
        );
        expect(analyticsMock.track).toHaveBeenCalledWith({
            event: 'user.created',
            userId: sessionUser.userUuid,
            properties: {
                context: 'accept_invite',
                createdUserId: sessionUser.userUuid,
                organizationId: sessionUser.organizationUuid,
                userConnectionType: 'password',
                onboardingFlow: 'new',
                isOrganizationCreator: false,
            },
        });
    });

    test('tracks who sent a setup invite when it is accepted', async () => {
        vi.mocked(inviteLinkModel.getByCodeWithInviter).mockResolvedValueOnce({
            inviteLink: {
                ...inviteLink,
                purpose: InviteLinkPurpose.Setup,
                expiresAt: new Date('2099-01-01'),
            },
            invitedByUserUuid: 'inviter-uuid',
        });
        const service = createUserService(lightdashConfigMock);
        vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
        vi.spyOn(
            service,
            'sendOneTimePasscodeToPrimaryEmail',
        ).mockResolvedValue({
            email: inviteLink.email,
            isVerified: false,
        });

        emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
            email: inviteLink.email,
            isVerified: false,
        });
        await service.activateUserFromInvite(inviteLink.inviteCode, {
            firstName: 'Invite',
            lastName: 'User',
            password: 'password1!',
        });

        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'setup_invite.accepted',
                properties: expect.objectContaining({
                    invitedByUserId: 'inviter-uuid',
                }),
            }),
        );
    });

    test('rejects password-based activation when the invite targets an existing verified account', async () => {
        vi.mocked(inviteLinkModel.getByCodeWithInviter).mockResolvedValueOnce({
            inviteLink: { ...inviteLink, expiresAt: new Date('2099-01-01') },
            invitedByUserUuid: null,
        });
        const service = createUserService(lightdashConfigMock);
        vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
        emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
            email: inviteLink.email,
            isVerified: true,
        });

        await expect(
            service.activateUserFromInvite(inviteLink.inviteCode, {
                firstName: 'Attacker',
                lastName: 'User',
                password: 'password1!',
            }),
        ).rejects.toThrow(ForbiddenError);

        expect(userModel.activateUser).not.toHaveBeenCalled();
        expect(inviteLinkModel.deleteByCode).not.toHaveBeenCalled();
    });

    describe('email OTP login', () => {
        const activeOtp = (
            numberOfAttempts = 0,
            createdAt = new Date(),
        ): EmailStatus => ({
            email: 'email',
            isVerified: false,
            otp: { createdAt, numberOfAttempts },
        });
        const expectInvalidCode = async (promise: Promise<unknown>) => {
            await expect(promise).rejects.toMatchObject(
                new AuthorizationError('Invalid or expired code'),
            );
        };

        describe('requestEmailOtpLogin', () => {
            test('rejects a missing CAPTCHA token before looking up the address', async () => {
                const service = createUserService({
                    ...lightdashConfigMock,
                    auth: {
                        ...lightdashConfigMock.auth,
                        recaptcha: {
                            siteKey: 'test-key',
                            projectId: 'test-project',
                            enabled: true,
                        },
                    },
                });

                await expect(
                    service.requestEmailOtpLogin('email'),
                ).rejects.toThrow(
                    new ForbiddenError(
                        'Verification failed. Please try again.',
                    ),
                );

                expect(userModel.findUserByEmail).not.toHaveBeenCalled();
            });

            test('sends an OTP for a passwordless account', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);

                await service.requestEmailOtpLogin('email');

                expect(emailModel.createPrimaryEmailOtp).toHaveBeenCalled();
                expect(emailClient.sendOneTimePasscodeEmail).toHaveBeenCalled();
            });

            test('does not create or send an OTP for a passworded account', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(true);

                await expect(
                    service.requestEmailOtpLogin('email'),
                ).resolves.toBeUndefined();

                expect(emailModel.createPrimaryEmailOtp).not.toHaveBeenCalled();
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).not.toHaveBeenCalled();
            });

            test('does not create or send an OTP for a nonexistent account', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(undefined);

                await expect(
                    service.requestEmailOtpLogin('missing@example.com'),
                ).resolves.toBeUndefined();

                expect(emailModel.createPrimaryEmailOtp).not.toHaveBeenCalled();
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).not.toHaveBeenCalled();
            });

            test('creates and emails an OTP for a passwordless account', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);

                await service.requestEmailOtpLogin('EMAIL');

                const [{ passcode, userUuid }] = vi.mocked(
                    emailModel.createPrimaryEmailOtp,
                ).mock.calls[0];
                expect(userUuid).toBe(sessionUser.userUuid);
                expect(passcode).toMatch(/^\d{6}$/);
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).toHaveBeenCalledWith({
                    recipient: 'email',
                    passcode,
                });
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    event: 'one_time_passcode.sent',
                    userId: sessionUser.userUuid,
                    properties: {
                        purpose: 'login',
                        isResend: false,
                        onboardingFlow: 'new',
                    },
                });
            });

            test('marks an unexpired OTP replacement as a resend', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
                emailModel.getPrimaryEmailStatus
                    .mockResolvedValueOnce(activeOtp(0, twoMinutesAgo))
                    .mockResolvedValueOnce(activeOtp(0, twoMinutesAgo));

                await service.requestEmailOtpLogin('email');

                expect(analyticsMock.track).toHaveBeenCalledWith({
                    event: 'one_time_passcode.sent',
                    userId: sessionUser.userUuid,
                    properties: {
                        purpose: 'login',
                        isResend: true,
                        onboardingFlow: 'new',
                    },
                });
            });

            test('does not re-issue an OTP within the resend interval', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    activeOtp(),
                );

                await expect(
                    service.requestEmailOtpLogin('email'),
                ).resolves.toBeUndefined();

                expect(emailModel.createPrimaryEmailOtp).not.toHaveBeenCalled();
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).not.toHaveBeenCalled();
                expect(
                    authRateLimitModel.recordWithinLimits,
                ).not.toHaveBeenCalled();
            });

            test('counts each code sent against the resend interval and the hourly limit for that email', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);

                await service.requestEmailOtpLogin('Email@Example.com');

                expect(
                    authRateLimitModel.recordWithinLimits,
                ).toHaveBeenCalledWith('login_code:email@example.com', [
                    { maxEvents: 1, windowSeconds: 60 },
                    { maxEvents: 5, windowSeconds: 3600 },
                ]);
                expect(authRateLimitModel.release).not.toHaveBeenCalled();
            });

            test('gives the event back when the code could not be sent', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                vi.mocked(
                    emailClient.sendOneTimePasscodeEmail,
                ).mockRejectedValueOnce(new Error('mail server refused'));

                await expect(
                    service.requestEmailOtpLogin('email'),
                ).rejects.toThrow('mail server refused');

                expect(authRateLimitModel.release).toHaveBeenCalledWith(
                    'rate-limit-event-uuid',
                );
            });

            test('sends nothing and still resolves when the email is over the limit', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                authRateLimitModel.recordWithinLimits.mockResolvedValueOnce(
                    undefined,
                );

                await expect(
                    service.requestEmailOtpLogin('email'),
                ).resolves.toBeUndefined();

                expect(emailModel.createPrimaryEmailOtp).not.toHaveBeenCalled();
                expect(
                    emailClient.sendOneTimePasscodeEmail,
                ).not.toHaveBeenCalled();
            });

            test('does not count requests for an account that cannot use codes', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(undefined);

                await service.requestEmailOtpLogin('missing@example.com');

                expect(
                    authRateLimitModel.recordWithinLimits,
                ).not.toHaveBeenCalled();
            });

            test('sends the code when the limit cannot be checked', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                authRateLimitModel.recordWithinLimits.mockRejectedValueOnce(
                    new Error('connection lost'),
                );

                await service.requestEmailOtpLogin('email');

                expect(emailClient.sendOneTimePasscodeEmail).toHaveBeenCalled();
            });

            test('logs a failed limit check without the email address', async () => {
                const service = createUserService(lightdashConfigMock);
                const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
                Object.assign(service, { logger });
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                // Query errors carry the bound values in their message
                authRateLimitModel.recordWithinLimits.mockRejectedValueOnce(
                    Object.assign(
                        new Error(
                            'select pg_advisory_xact_lock(hashtext($1)) - login_code:person@example.com',
                        ),
                        { code: '57014' },
                    ),
                );

                await service.requestEmailOtpLogin('person@example.com');

                expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
                    'Sign-in rate limit could not be checked (Error, code 57014)',
                );
            });
        });

        describe('loginWithEmailOtp', () => {
            test('verifies the email, consumes the OTP, and returns the session user', async () => {
                const service = createUserService(lightdashConfigMock);
                const emailStatus = activeOtp();
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    emailStatus,
                );
                emailModel.getPrimaryEmailStatusByUserAndOtp.mockResolvedValueOnce(
                    emailStatus,
                );
                emailModel.verifyUserEmailIfExists.mockResolvedValueOnce([
                    { email: emailStatus.email },
                ]);

                await expect(
                    service.loginWithEmailOtp('EMAIL', '123456'),
                ).resolves.toEqual(sessionUser);

                expect(
                    emailModel.getPrimaryEmailStatusByUserAndOtp,
                ).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    passcode: '123456',
                });
                expect(
                    emailModel.releasePrimaryEmailOtpAttempt,
                ).toHaveBeenCalledWith(sessionUser.userUuid);
                expect(emailModel.verifyUserEmailIfExists).toHaveBeenCalledWith(
                    sessionUser.userUuid,
                    emailStatus.email,
                );
                expect(emailModel.deleteEmailOtp).toHaveBeenCalledWith(
                    sessionUser.userUuid,
                    emailStatus.email,
                );
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    userId: sessionUser.userUuid,
                    event: 'user.verified',
                    properties: {
                        email: emailStatus.email,
                        location: sessionUser.isSetupComplete
                            ? 'settings'
                            : 'onboarding',
                        isTrackingAnonymized: sessionUser.isTrackingAnonymized,
                        method: 'otp',
                        onboardingFlow: 'new',
                    },
                });
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    userId: sessionUser.userUuid,
                    event: 'user.logged_in',
                    properties: { loginProvider: 'email_otp' },
                });
            });

            test('counts the attempt before comparing a wrong code', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    activeOtp(),
                );
                emailModel.getPrimaryEmailStatusByUserAndOtp.mockRejectedValueOnce(
                    new NotFoundError('No matching OTP'),
                );

                await expectInvalidCode(
                    service.loginWithEmailOtp('email', 'wrong'),
                );

                expect(
                    emailModel.reservePrimaryEmailOtpAttempt,
                ).toHaveBeenCalledWith(sessionUser.userUuid, 5);
                expect(
                    emailModel.reservePrimaryEmailOtpAttempt.mock
                        .invocationCallOrder[0],
                ).toBeLessThan(
                    emailModel.getPrimaryEmailStatusByUserAndOtp.mock
                        .invocationCallOrder[0],
                );
                expect(
                    emailModel.releasePrimaryEmailOtpAttempt,
                ).not.toHaveBeenCalled();
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    event: 'one_time_passcode.failed',
                    userId: sessionUser.userUuid,
                    properties: {
                        purpose: 'login',
                        reason: 'invalid',
                        onboardingFlow: 'new',
                    },
                });
            });

            test('rejects OTP login for a user in multiple organizations', async () => {
                const service = createUserService(lightdashConfigMock);
                const emailStatus = activeOtp();
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    emailStatus,
                );
                emailModel.getPrimaryEmailStatusByUserAndOtp.mockResolvedValueOnce(
                    emailStatus,
                );
                userModel.getOrganizationsForUser.mockResolvedValueOnce([
                    {
                        organizationUuid: 'first-organization-uuid',
                        organizationName: 'First organization',
                        organizationCreatedAt: new Date(
                            '2025-01-01T00:00:00.000Z',
                        ),
                    },
                    {
                        organizationUuid: 'second-organization-uuid',
                        organizationName: 'Second organization',
                        organizationCreatedAt: new Date(
                            '2025-01-02T00:00:00.000Z',
                        ),
                    },
                ]);

                await expect(
                    service.loginWithEmailOtp('EMAIL', '123456'),
                ).rejects.toThrow(
                    new ForbiddenError(
                        'User is part of multiple organizations',
                    ),
                );

                expect(emailModel.deleteEmailOtp).not.toHaveBeenCalled();
            });

            test('rejects a sixth attempt without comparing the code', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    activeOtp(5),
                );
                emailModel.reservePrimaryEmailOtpAttempt.mockResolvedValueOnce(
                    false,
                );

                await expectInvalidCode(
                    service.loginWithEmailOtp('email', '123456'),
                );

                expect(
                    emailModel.getPrimaryEmailStatusByUserAndOtp,
                ).not.toHaveBeenCalled();
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    event: 'one_time_passcode.failed',
                    userId: sessionUser.userUuid,
                    properties: {
                        purpose: 'login',
                        reason: 'max_attempts',
                        onboardingFlow: 'new',
                    },
                });
            });

            test('rejects an expired OTP', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    activeOtp(0, new Date(Date.now() - 16 * 60 * 1000)),
                );

                await expectInvalidCode(
                    service.loginWithEmailOtp('email', '123456'),
                );

                expect(
                    emailModel.getPrimaryEmailStatusByUserAndOtp,
                ).not.toHaveBeenCalled();
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    event: 'one_time_passcode.failed',
                    userId: sessionUser.userUuid,
                    properties: {
                        purpose: 'login',
                        reason: 'expired',
                        onboardingFlow: 'new',
                    },
                });
            });

            test('rejects a passworded account with the generic error', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(true);

                await expectInvalidCode(
                    service.loginWithEmailOtp('email', '123456'),
                );

                expect(emailModel.getPrimaryEmailStatus).not.toHaveBeenCalled();
            });

            test('uses the generic error for a nonexistent account', async () => {
                const service = createUserService(lightdashConfigMock);
                userModel.findUserByEmail.mockResolvedValueOnce(undefined);

                await expectInvalidCode(
                    service.loginWithEmailOtp('missing@example.com', '123456'),
                );
            });

            test('signs in a passwordless account', async () => {
                const service = createUserService(lightdashConfigMock);
                const emailStatus = activeOtp();
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    emailStatus,
                );
                emailModel.getPrimaryEmailStatusByUserAndOtp.mockResolvedValueOnce(
                    emailStatus,
                );
                emailModel.verifyUserEmailIfExists.mockResolvedValueOnce([
                    { email: emailStatus.email },
                ]);

                await expect(
                    service.loginWithEmailOtp('EMAIL', '123456'),
                ).resolves.toEqual(sessionUser);
            });
        });

        describe('getPrimaryEmailStatus', () => {
            test.each([
                {
                    status: activeOtp(5),
                    reason: 'max_attempts' as const,
                },
                {
                    status: activeOtp(0, new Date(Date.now() - 16 * 60 * 1000)),
                    reason: 'expired' as const,
                },
            ])(
                'tracks $reason verification failures',
                async ({ status, reason }) => {
                    const service = createUserService(lightdashConfigMock);
                    emailModel.getPrimaryEmailStatusByUserAndOtp.mockResolvedValueOnce(
                        status,
                    );

                    await service.getPrimaryEmailStatus(
                        { ...sessionUser, isSetupComplete: false },
                        '123456',
                    );

                    expect(analyticsMock.track).toHaveBeenCalledWith({
                        event: 'one_time_passcode.failed',
                        userId: sessionUser.userUuid,
                        properties: {
                            purpose: 'signup_verification',
                            reason,
                            onboardingFlow: 'new',
                        },
                    });
                },
            );

            test('tracks an invalid verification passcode', async () => {
                const service = createUserService(lightdashConfigMock);
                emailModel.getPrimaryEmailStatusByUserAndOtp.mockRejectedValueOnce(
                    new NotFoundError('No matching OTP'),
                );

                await service.getPrimaryEmailStatus(sessionUser, 'wrong');

                expect(analyticsMock.track).toHaveBeenCalledWith({
                    event: 'one_time_passcode.failed',
                    userId: sessionUser.userUuid,
                    properties: {
                        purpose: 'email_change',
                        reason: 'invalid',
                        onboardingFlow: 'new',
                    },
                });
            });
        });

        describe('onboarding step gating', () => {
            const verifyEmailAs = async (user: SessionUser) => {
                const service = createUserService(lightdashConfigMock);
                const emailStatus = activeOtp();
                emailModel.getPrimaryEmailStatusByUserAndOtp.mockResolvedValueOnce(
                    emailStatus,
                );
                emailModel.verifyUserEmailIfExists.mockResolvedValueOnce([
                    { email: emailStatus.email },
                ]);

                await service.getPrimaryEmailStatus(user, '123456');

                return emailStatus;
            };

            test('emits the verified step when verifying during onboarding', async () => {
                const onboardingUser: SessionUser = {
                    ...sessionUser,
                    isSetupComplete: false,
                };

                const emailStatus = await verifyEmailAs(onboardingUser);

                expect(analyticsMock.track).toHaveBeenCalledWith({
                    userId: onboardingUser.userUuid,
                    event: 'user.verified',
                    properties: {
                        email: emailStatus.email,
                        location: 'onboarding',
                        isTrackingAnonymized:
                            onboardingUser.isTrackingAnonymized,
                        method: 'otp',
                        onboardingFlow: 'new',
                    },
                });
                expect(analyticsMock.track).toHaveBeenCalledWith({
                    userId: onboardingUser.userUuid,
                    event: 'onboarding.step_completed',
                    properties: {
                        step: 'verified',
                        stepIndex: 2,
                        onboardingFlow: 'new',
                        organizationId: onboardingUser.organizationUuid,
                    },
                });
            });

            test('does not emit the verified step when verifying from settings', async () => {
                const settingsUser: SessionUser = {
                    ...sessionUser,
                    isSetupComplete: true,
                };

                const emailStatus = await verifyEmailAs(settingsUser);

                expect(analyticsMock.track).toHaveBeenCalledWith({
                    userId: settingsUser.userUuid,
                    event: 'user.verified',
                    properties: {
                        email: emailStatus.email,
                        location: 'settings',
                        isTrackingAnonymized: settingsUser.isTrackingAnonymized,
                        method: 'otp',
                        onboardingFlow: 'new',
                    },
                });
                expect(analyticsMock.track).not.toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: 'onboarding.step_completed',
                    }),
                );
            });
        });
    });

    test('a password sign-in carries the session version its password was checked at', async () => {
        const service = createUserService(lightdashConfigMock);
        vi.spyOn(service, 'loginToOrganization').mockResolvedValueOnce({
            organizationUuid: sessionUser.organizationUuid,
        } as Awaited<ReturnType<UserService['loginToOrganization']>>);

        const user = await service.loginWithPassword(
            'user@example.com',
            'password1!',
        );

        expect(getObservedSessionVersion(user)).toBe(7);
        expect(user).not.toHaveProperty('sessionVersion');
    });

    describe('resetPassword', () => {
        const createResetService = (resetLink: PasswordResetLink) =>
            createUserService(lightdashConfigMock, {
                passwordResetLinkModel: {
                    getByCode: vi.fn<PasswordResetLinkModel['getByCode']>(
                        async () => resetLink,
                    ),
                },
            });
        const validResetLink: PasswordResetLink = {
            code: 'reset-code',
            email: 'user@example.com',
            expiresAt: new Date(Date.now() + 60_000),
            url: 'https://example.com/reset-password/reset-code',
            isExpired: false,
        };

        beforeEach(() => {
            emailClient.sendAccountSecurityEmail.mockClear();
        });

        test('sets the password and ends the sessions of the user in one step', async () => {
            const service = createResetService(validResetLink);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);

            await service.resetPassword({
                code: validResetLink.code,
                newPassword: 'new-password1!',
            });

            expect(userModel.setPasswordAndEndSessions).toHaveBeenCalledWith(
                sessionUser.userUuid,
                'new-password1!',
                { resetCode: validResetLink.code },
            );
        });

        test('verifies the email address the link was sent to', async () => {
            const service = createResetService(validResetLink);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);

            await service.resetPassword({
                code: validResetLink.code,
                newPassword: 'new-password1!',
            });

            expect(emailModel.verifyUserEmailIfExists).toHaveBeenCalledWith(
                sessionUser.userUuid,
                validResetLink.email,
            );
        });

        test('records the reset in the audit log with the request context', async () => {
            const service = createResetService(validResetLink);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);

            await service.resetPassword(
                { code: validResetLink.code, newPassword: 'new-password1!' },
                { ip: '203.0.113.7', userAgent: 'test-agent' },
            );

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'password_reset',
                    status: 'allowed',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                    }),
                    context: expect.objectContaining({
                        ip: '203.0.113.7',
                        userAgent: 'test-agent',
                    }),
                }),
            );
        });

        test('records nothing when the reset fails', async () => {
            const service = createResetService(validResetLink);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            userModel.setPasswordAndEndSessions.mockRejectedValueOnce(
                new Error('database unavailable'),
            );
            auditLogSpy.mockClear();

            await expect(
                service.resetPassword({
                    code: validResetLink.code,
                    newPassword: 'new-password1!',
                }),
            ).rejects.toThrow('database unavailable');

            expect(auditLogSpy).not.toHaveBeenCalled();
            expect(emailClient.sendAccountSecurityEmail).not.toHaveBeenCalled();
        });

        test('changes nothing when the link has expired', async () => {
            const service = createResetService({
                ...validResetLink,
                isExpired: true,
            });
            userModel.setPasswordAndEndSessions.mockClear();

            await expect(
                service.resetPassword({
                    code: validResetLink.code,
                    newPassword: 'new-password1!',
                }),
            ).rejects.toThrow(NotFoundError);

            expect(userModel.setPasswordAndEndSessions).not.toHaveBeenCalled();
        });

        test('tells the owner by email without waiting for it to send', async () => {
            const service = createResetService(validResetLink);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            emailClient.sendAccountSecurityEmail.mockReturnValueOnce(
                new Promise<undefined>(() => {}),
            );

            await service.resetPassword({
                code: validResetLink.code,
                newPassword: 'new-password1!',
            });

            expect(
                emailClient.sendAccountSecurityEmail,
            ).toHaveBeenCalledExactlyOnceWith({
                recipient: validResetLink.email,
                change: 'password_reset',
                changedAt: expect.any(Date),
            });
        });
    });

    describe('updatePassword', () => {
        const passwords = {
            password: 'old-password1!',
            newPassword: 'new-password1!',
        };

        beforeEach(() => {
            emailClient.sendAccountSecurityEmail.mockClear();
        });

        test('hands the current password to the model to check and set in one step', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.updatePassword(sessionUser, passwords);

            expect(userModel.setPasswordAndEndSessions).toHaveBeenCalledWith(
                sessionUser.userUuid,
                passwords.newPassword,
                { currentPassword: passwords.password },
            );
        });

        test('records nothing when the current password is wrong', async () => {
            const service = createUserService(lightdashConfigMock);
            userModel.setPasswordAndEndSessions.mockRejectedValueOnce(
                new NotFoundError('Password not recognized.'),
            );
            auditLogSpy.mockClear();

            await expect(
                service.updatePassword(sessionUser, passwords),
            ).rejects.toThrow(NotFoundError);

            expect(auditLogSpy).not.toHaveBeenCalled();
            expect(emailClient.sendAccountSecurityEmail).not.toHaveBeenCalled();
        });

        test('records the change in the audit log with the request context', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.updatePassword(sessionUser, passwords, {
                ip: '203.0.113.7',
                userAgent: 'test-agent',
            });

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'password_change',
                    status: 'allowed',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                    }),
                    context: expect.objectContaining({
                        ip: '203.0.113.7',
                        userAgent: 'test-agent',
                    }),
                }),
            );
        });

        test.each([
            ['password_changed', true],
            ['password_added', false],
        ])(
            'sends the %s email when the user had a password: %s',
            async (change, hadPassword) => {
                const service = createUserService(lightdashConfigMock);
                // The session can still hold an address from before a change
                userModel.setPasswordAndEndSessions.mockResolvedValueOnce({
                    hadPassword,
                    primaryEmail: 'current@example.com',
                });

                await service.updatePassword(
                    { ...sessionUser, email: 'stale@example.com' },
                    passwords,
                );

                expect(
                    emailClient.sendAccountSecurityEmail,
                ).toHaveBeenCalledExactlyOnceWith({
                    recipient: 'current@example.com',
                    change,
                    changedAt: expect.any(Date),
                });
            },
        );

        test('does not wait for the email to send', async () => {
            const service = createUserService(lightdashConfigMock);
            emailClient.sendAccountSecurityEmail.mockReturnValueOnce(
                new Promise<undefined>(() => {}),
            );

            await service.updatePassword(sessionUser, passwords);

            expect(emailClient.sendAccountSecurityEmail).toHaveBeenCalledOnce();
        });

        test('does not fail the change when sending fails', async () => {
            const service = createUserService(lightdashConfigMock);
            emailClient.sendAccountSecurityEmail.mockRejectedValueOnce(
                new Error('SMTP down'),
            );

            await expect(
                service.updatePassword(sessionUser, passwords),
            ).resolves.toBeUndefined();
        });
    });

    describe('signOutEverywhere', () => {
        test('ends the sessions of the user and records it with the request context', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.signOutEverywhere(sessionUser, {
                ip: '203.0.113.7',
                userAgent: 'test-agent',
            });

            expect(userModel.endSessions).toHaveBeenCalledWith(
                sessionUser.userUuid,
            );
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'sign_out_everywhere',
                    status: 'allowed',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                    }),
                    context: expect.objectContaining({
                        ip: '203.0.113.7',
                        userAgent: 'test-agent',
                    }),
                }),
            );
        });

        test('records nothing when ending the sessions fails', async () => {
            const service = createUserService(lightdashConfigMock);
            userModel.endSessions.mockRejectedValueOnce(
                new Error('database unavailable'),
            );
            auditLogSpy.mockClear();

            await expect(
                service.signOutEverywhere(sessionUser),
            ).rejects.toThrow('database unavailable');

            expect(auditLogSpy).not.toHaveBeenCalled();
        });
    });

    describe('admin sign-out', () => {
        const admin: SessionUser = {
            ...sessionUser,
            ability: new Ability<PossibleAbilities>([
                { subject: 'OrganizationMemberProfile', action: ['manage'] },
            ]),
        };
        const memberUuid = 'c1f0a3a2-6f0a-4b62-9c57-3c5a3b1d8e10';
        const context = { ip: '203.0.113.7', userAgent: 'test-agent' };

        beforeEach(() => {
            userModel.endSessions.mockClear();
            userModel.endSessionsOfOrganization.mockClear();
            auditLogSpy.mockClear();
        });

        test('ends the sessions of a member and records who was signed out', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.signOutOrganizationMember(admin, memberUuid, context);

            expect(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).toHaveBeenCalledWith(admin.organizationUuid, memberUuid);
            expect(userModel.endSessions).toHaveBeenCalledWith(memberUuid);
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'sign_out_everywhere',
                    status: 'allowed',
                    actor: expect.objectContaining({ uuid: admin.userUuid }),
                    resource: expect.objectContaining({
                        metadata: { targetUserUuid: memberUuid },
                    }),
                    context: expect.objectContaining(context),
                }),
            );
        });

        test('refuses to sign out a member without permission', async () => {
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.signOutOrganizationMember(sessionUser, memberUuid),
            ).rejects.toBeInstanceOf(ForbiddenError);

            expect(userModel.endSessions).not.toHaveBeenCalled();
        });

        test('ends no sessions when the user is not a member of the organization', async () => {
            const service = createUserService(lightdashConfigMock);
            organizationMemberProfileModel.getOrganizationMemberByUuid.mockRejectedValueOnce(
                new NotFoundError('No matching member found in organization'),
            );

            await expect(
                service.signOutOrganizationMember(admin, memberUuid),
            ).rejects.toBeInstanceOf(NotFoundError);

            expect(userModel.endSessions).not.toHaveBeenCalled();
        });

        test('ends the sessions of every member and records the count', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.signOutAllOrganizationMembers(admin, context);

            expect(userModel.endSessionsOfOrganization).toHaveBeenCalledWith(
                admin.organizationUuid,
            );
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'sign_out_everywhere',
                    resource: expect.objectContaining({
                        metadata: { allMembers: true, usersSignedOut: 3 },
                    }),
                }),
            );
        });

        test('refuses to sign out every member without permission', async () => {
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.signOutAllOrganizationMembers(sessionUser),
            ).rejects.toBeInstanceOf(ForbiddenError);

            expect(userModel.endSessionsOfOrganization).not.toHaveBeenCalled();
        });
    });

    describe('emails about other sign-in changes', () => {
        const admin: SessionUser = {
            ...sessionUser,
            ability: new Ability<PossibleAbilities>([
                { subject: 'OrganizationMemberProfile', action: ['manage'] },
            ]),
        };
        const memberUuid = 'c1f0a3a2-6f0a-4b62-9c57-3c5a3b1d8e10';

        beforeEach(() => {
            emailClient.sendAccountSecurityEmail.mockClear();
            emailModel.getPrimaryEmailStatus.mockClear();
        });

        test.each<
            [string, string, string, (service: UserService) => Promise<unknown>]
        >([
            [
                'sign_in_method_added',
                'an identity is linked',
                sessionUser.userUuid,
                (service) =>
                    service.linkOpenIdIdentityToUser(sessionUser, openIdUser),
            ],
            [
                'sign_in_method_removed',
                'an identity is unlinked',
                sessionUser.userUuid,
                (service) =>
                    service.deleteLinkedIdentity(sessionUser, {
                        issuer: 'https://idp.example.com',
                        email: 'user@example.com',
                    }),
            ],
            [
                'signed_out_everywhere',
                'the user signs out everywhere',
                sessionUser.userUuid,
                (service) => service.signOutEverywhere(sessionUser),
            ],
            [
                'signed_out_by_admin',
                'an admin signs a member out',
                memberUuid,
                (service) =>
                    service.signOutOrganizationMember(admin, memberUuid),
            ],
            [
                'signed_out_everywhere',
                'an admin signs themselves out as a member',
                admin.userUuid,
                (service) =>
                    service.signOutOrganizationMember(admin, admin.userUuid),
            ],
        ])('sends %s when %s', async (change, _when, userUuid, act) => {
            await act(createUserService(lightdashConfigMock));

            await vi.waitFor(() =>
                expect(
                    emailClient.sendAccountSecurityEmail,
                ).toHaveBeenCalledExactlyOnceWith({
                    recipient: 'example',
                    change,
                    changedAt: expect.any(Date),
                }),
            );
            expect(emailModel.getPrimaryEmailStatus).toHaveBeenCalledWith(
                userUuid,
            );
        });

        describe('accepting an invite', () => {
            const password = {
                firstName: 'Invite',
                lastName: 'User',
                password: 'password1!',
            };
            const accept = async (
                isPending: boolean,
                activation: OpenIdUser | typeof password,
            ) => {
                vi.mocked(
                    inviteLinkModel.getByCodeWithInviter,
                ).mockResolvedValueOnce({
                    inviteLink: {
                        ...inviteLink,
                        expiresAt: new Date('2099-01-01'),
                    },
                    invitedByUserUuid: null,
                });
                userModel.getUserDetailsByUuid.mockResolvedValueOnce({
                    ...userWithoutOrg,
                    isPending,
                });
                // A fresh invite placeholder is unverified; an existing account
                // has a verified email. This status is also what the SEC-576
                // guard reads to recognise an existing account.
                emailModel.getPrimaryEmailStatus.mockResolvedValue({
                    email: 'example',
                    isVerified: !isPending,
                });
                const service = createUserService(lightdashConfigMock);
                vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(
                    true,
                );
                vi.spyOn(
                    service,
                    'sendOneTimePasscodeToPrimaryEmail',
                ).mockResolvedValue({
                    email: inviteLink.email,
                    isVerified: false,
                });
                return service.activateUserFromInvite(
                    inviteLink.inviteCode,
                    activation,
                );
            };

            test('sends sign_in_method_added when an existing account accepts with single sign-on', async () => {
                await accept(false, openIdUser);

                await vi.waitFor(() =>
                    expect(
                        emailClient.sendAccountSecurityEmail,
                    ).toHaveBeenCalledExactlyOnceWith({
                        recipient: 'example',
                        change: 'sign_in_method_added',
                        changedAt: expect.any(Date),
                    }),
                );
            });

            test('rejects an existing account that accepts with a password', async () => {
                await expect(accept(false, password)).rejects.toThrow(
                    ForbiddenError,
                );

                expect(
                    emailClient.sendAccountSecurityEmail,
                ).not.toHaveBeenCalled();
            });

            test.each([
                ['single sign-on', openIdUser],
                ['a password', password],
            ])(
                'sends nothing when a new user accepts with %s',
                async (_method, activation) => {
                    await accept(true, activation);

                    expect(
                        emailClient.sendAccountSecurityEmail,
                    ).not.toHaveBeenCalled();
                },
            );
        });

        test('sends nothing when a Slack account is linked or unlinked', async () => {
            const service = createUserService(lightdashConfigMock);
            openIdIdentityModel.getIdentity.mockResolvedValueOnce({
                ...openIdIdentity,
                issuerType: OpenIdIdentityIssuerType.SLACK,
            });

            await service.linkOpenIdIdentityToUser(sessionUser, {
                openId: {
                    ...openIdUser.openId,
                    issuer: 'slack-oauth2',
                    issuerType: OpenIdIdentityIssuerType.SLACK,
                },
            });
            await service.deleteLinkedIdentity(sessionUser, {
                issuer: 'slack-oauth2',
                email: 'user@example.com',
            });

            expect(openIdIdentityModel.createIdentity).toHaveBeenCalled();
            expect(openIdIdentityModel.deleteIdentity).toHaveBeenCalled();
            expect(emailModel.getPrimaryEmailStatus).not.toHaveBeenCalled();
            expect(emailClient.sendAccountSecurityEmail).not.toHaveBeenCalled();
        });

        test('does not fail the change when the address cannot be read', async () => {
            emailModel.getPrimaryEmailStatus.mockRejectedValueOnce(
                new NotFoundError('no email'),
            );
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.notifyPrimaryEmailOfSecurityChange(
                    sessionUser.userUuid,
                    'signed_out_everywhere',
                ),
            ).resolves.toBeUndefined();
            expect(emailClient.sendAccountSecurityEmail).not.toHaveBeenCalled();
        });

        test('sends nothing when every member is signed out at once', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.signOutAllOrganizationMembers(admin);

            expect(emailModel.getPrimaryEmailStatus).not.toHaveBeenCalled();
            expect(emailClient.sendAccountSecurityEmail).not.toHaveBeenCalled();
        });
    });

    describe('resetPassword input validation', () => {
        test('refuses a reset link when password authentication is disabled', async () => {
            const resetLink: PasswordResetLink = {
                code: 'reset-code',
                email: 'user@example.com',
                expiresAt: new Date(Date.now() + 60_000),
                url: 'https://example.com/reset-password/reset-code',
                isExpired: false,
            };
            const passwordResetLinkModel = {
                getByCode: vi.fn<PasswordResetLinkModel['getByCode']>(
                    async () => resetLink,
                ),
                deleteByCode: vi.fn<PasswordResetLinkModel['deleteByCode']>(
                    async () => undefined,
                ),
            };
            const service = createUserService(
                {
                    ...lightdashConfigMock,
                    auth: {
                        ...lightdashConfigMock.auth,
                        disablePasswordAuthentication: true,
                    },
                },
                { passwordResetLinkModel },
            );
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            userModel.setPasswordAndEndSessions.mockClear();

            await expect(
                service.resetPassword({
                    code: resetLink.code,
                    newPassword: 'new-password1!',
                }),
            ).rejects.toThrow(
                new ForbiddenError('Password credentials are not allowed'),
            );
            expect(userModel.setPasswordAndEndSessions).not.toHaveBeenCalled();
            expect(passwordResetLinkModel.deleteByCode).not.toHaveBeenCalled();
        });

        test.each([
            ['a missing body', undefined, 'Reset code is required'],
            [
                'a body without a code',
                { newPassword: 'x' },
                'Reset code is required',
            ],
            [
                'a non-string code',
                { code: { $ne: '' } },
                'Reset code is required',
            ],
            ['an empty code', { code: ' ' }, 'Reset code is required'],
            [
                'a missing new password',
                { code: 'reset-code' },
                'New password is required',
            ],
            [
                'a non-string new password',
                { code: 'reset-code', newPassword: 123 },
                'New password is required',
            ],
        ])('rejects password reset for %s', async (_, body, message) => {
            const getByCode = vi.fn<PasswordResetLinkModel['getByCode']>();
            const service = createUserService(lightdashConfigMock, {
                passwordResetLinkModel: { getByCode },
            });

            await expect(service.resetPassword(body as never)).rejects.toThrow(
                new ParameterError(message),
            );
            expect(getByCode).not.toHaveBeenCalled();
        });
    });

    describe('updatePassword input validation', () => {
        test.each([
            ['a missing body', undefined],
            ['a body without a new password', {}],
            ['a non-string new password', { newPassword: ['a'] }],
        ])('rejects %s', async (_, body) => {
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.updatePassword(sessionUser, body as never),
            ).rejects.toThrow(new ParameterError('New password is required'));
            expect(userModel.hasPassword).not.toHaveBeenCalled();
        });

        test('rejects a missing current password when the user has one', async () => {
            const service = createUserService(lightdashConfigMock);
            userModel.hasPassword.mockResolvedValueOnce(true);
            userModel.setPasswordAndEndSessions.mockClear();

            await expect(
                service.updatePassword(sessionUser, {
                    newPassword: 'new-password1!',
                } as never),
            ).rejects.toThrow(
                new ParameterError('Current password is required'),
            );
            expect(userModel.setPasswordAndEndSessions).not.toHaveBeenCalled();
        });
    });

    describe('deleteLinkedIdentity input validation', () => {
        test.each([
            ['a missing body', undefined],
            ['a body without an issuer', { email: 'user@example.com' }],
            ['a body without an email', { issuer: 'https://idp.example.com' }],
            [
                'a non-string email',
                { issuer: 'https://idp.example.com', email: { $ne: '' } },
            ],
        ])('rejects %s', async (_, body) => {
            const service = createUserService(lightdashConfigMock);

            await expect(
                service.deleteLinkedIdentity(sessionUser, body as never),
            ).rejects.toThrow(
                new ParameterError('Issuer and email are required'),
            );
            expect(openIdIdentityModel.getIdentity).not.toHaveBeenCalled();
        });
    });

    describe('getLoginOptions email OTP', () => {
        test('replaces email with email OTP for a passwordless user', async () => {
            const service = createUserService(lightdashConfigMock);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            userModel.hasPassword.mockResolvedValueOnce(false);
            userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);

            await expect(service.getLoginOptions('email')).resolves.toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['emailOtp'],
            });
        });

        test('keeps email unchanged for a passworded user', async () => {
            const service = createUserService(lightdashConfigMock);
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            userModel.hasPassword.mockResolvedValueOnce(true);

            await expect(service.getLoginOptions('email')).resolves.toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email'],
            });
        });

        test('keeps SSO options unchanged for an OpenID user', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    okta: {
                        ...lightdashConfigMock.auth.okta,
                        oauth2ClientId: 'client-id',
                        loginPath: '/login/okta',
                    },
                },
            });
            userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
            userModel.hasPassword.mockResolvedValueOnce(false);
            userModel.hasOpenIdIdentity.mockResolvedValueOnce(true);
            userModel.getOpenIdIssuers.mockResolvedValueOnce([
                OpenIdIdentityIssuerType.OKTA,
            ]);

            await expect(service.getLoginOptions('email')).resolves.toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/okta?login_hint=email',
                showOptions: ['okta'],
            });
        });
    });

    describe('getMobileLoginPresentation', () => {
        const configForProvider = (provider: OpenIdIdentityIssuerType) => ({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    loginPath: '/login/google',
                    enabled: provider === OpenIdIdentityIssuerType.GOOGLE,
                },
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    loginPath: '/login/okta',
                    oauth2ClientId:
                        provider === OpenIdIdentityIssuerType.OKTA
                            ? 'client-id'
                            : undefined,
                },
                oneLogin: {
                    ...lightdashConfigMock.auth.oneLogin,
                    loginPath: '/login/oneLogin',
                    oauth2ClientId:
                        provider === OpenIdIdentityIssuerType.ONELOGIN
                            ? 'client-id'
                            : undefined,
                },
                azuread: {
                    ...lightdashConfigMock.auth.azuread,
                    loginPath: '/login/azuread',
                    oauth2ClientId:
                        provider === OpenIdIdentityIssuerType.AZUREAD
                            ? 'client-id'
                            : undefined,
                },
                oidc: {
                    ...lightdashConfigMock.auth.oidc,
                    loginPath: '/login/oidc',
                    clientId:
                        provider === OpenIdIdentityIssuerType.GENERIC_OIDC
                            ? 'client-id'
                            : undefined,
                },
            },
        });

        it.each([
            OpenIdIdentityIssuerType.GOOGLE,
            OpenIdIdentityIssuerType.OKTA,
            OpenIdIdentityIssuerType.ONELOGIN,
            OpenIdIdentityIssuerType.AZUREAD,
            OpenIdIdentityIssuerType.GENERIC_OIDC,
        ])('brands the sole invariant %s provider', async (provider) => {
            const service = createUserService(configForProvider(provider));

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'branded', provider },
                    localEmailAvailable: true,
                },
            );
        });

        it('returns neutral for several instance providers', async () => {
            const service = createUserService({
                ...configForProvider(OpenIdIdentityIssuerType.GOOGLE),
                auth: {
                    ...configForProvider(OpenIdIdentityIssuerType.GOOGLE).auth,
                    okta: {
                        ...lightdashConfigMock.auth.okta,
                        oauth2ClientId: 'client-id',
                    },
                },
            });

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable: true,
                },
            );
        });

        it('returns neutral when per-organization routing can replace the provider', async () => {
            organizationSsoModel.findAllPolicySummaries.mockResolvedValueOnce([
                {
                    provider: OrganizationSsoProvider.AZUREAD,
                    enabled: true,
                },
            ]);
            const service = createUserService(
                configForProvider(OpenIdIdentityIssuerType.GOOGLE),
            );

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable: true,
                },
            );
        });

        it('returns neutral when a disabled per-organization Google policy can suppress Google', async () => {
            organizationSsoModel.findAllPolicySummaries.mockResolvedValueOnce([
                {
                    provider: OrganizationSsoProvider.GOOGLE,
                    enabled: false,
                },
            ]);
            const service = createUserService(
                configForProvider(OpenIdIdentityIssuerType.GOOGLE),
            );

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable: true,
                },
            );
        });

        it('returns neutral for an unknown enabled provider', async () => {
            organizationSsoModel.findAllPolicySummaries.mockResolvedValueOnce([
                {
                    provider: 'future-provider' as OrganizationSsoProvider,
                    enabled: true,
                },
            ]);
            const service = createUserService(lightdashConfigMock);

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable: true,
                },
            );
        });

        it('reports local email without SSO for a local-only instance', async () => {
            const service = createUserService(lightdashConfigMock);

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'none' },
                    localEmailAvailable: true,
                },
            );
        });

        it('reports no methods when local and SSO methods are disabled', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    disablePasswordAuthentication: true,
                },
            });

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'none' },
                    localEmailAvailable: false,
                },
            );
        });

        it('fails closed to neutral when the authority query fails', async () => {
            organizationSsoModel.findAllPolicySummaries.mockRejectedValueOnce(
                new Error('query failed'),
            );
            const service = createUserService(
                configForProvider(OpenIdIdentityIssuerType.OKTA),
            );

            await expect(service.getMobileLoginPresentation()).resolves.toEqual(
                {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable: true,
                },
            );
        });
    });

    it('suppresses an SSO-only auto-redirect for the local browser intent', async () => {
        const service = createUserService(
            {
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    disablePasswordAuthentication: true,
                    okta: {
                        ...lightdashConfigMock.auth.okta,
                        oauth2ClientId: 'client-id',
                    },
                },
            },
            {},
        );
        userModel.getOpenIdIssuers.mockResolvedValueOnce([
            OpenIdIdentityIssuerType.OKTA,
        ]);

        await expect(
            service.getLoginOptions('user@example.com', 'local'),
        ).resolves.toEqual({
            forceRedirect: false,
            redirectUri: undefined,
            showOptions: [],
        });
    });

    describe('getManagedSignIn', () => {
        const withManagedSignIn = (
            overrides: Partial<LightdashConfig['auth']> = {},
        ): LightdashConfig => ({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                microsoftManagedSignIn: {
                    iosClientId: 'ios-registration',
                    androidClientId: 'android-registration',
                },
                ...overrides,
            },
        });

        const envTenantConfig = (tenantId: string) =>
            withManagedSignIn({
                azuread: {
                    ...lightdashConfigMock.auth.azuread,
                    oauth2TenantId: tenantId,
                },
            });

        const azureMethod = (tenantId: string, organizationUuid = 'org-1') => ({
            organizationUuid,
            provider: OrganizationSsoProvider.AZUREAD,
            config: {
                oauth2ClientId: 'web-registration',
                oauth2ClientSecret: 'secret',
                oauth2TenantId: tenantId,
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: false,
        });

        it('advertises the platform registration for the environment tenant', async () => {
            const service = createUserService(envTenantConfig('tenant-abc'));

            await expect(
                service.getManagedSignIn('ios', 'user@example.com'),
            ).resolves.toEqual({
                provider: 'microsoft',
                clientId: 'ios-registration',
                authority: 'https://login.microsoftonline.com/tenant-abc',
                tenantId: 'tenant-abc',
                scopes: ['email'],
            });

            await expect(
                service.getManagedSignIn('android', 'user@example.com'),
            ).resolves.toMatchObject({
                clientId: 'android-registration',
            });
        });

        it('needs no email when the environment names the tenant', async () => {
            const service = createUserService(envTenantConfig('tenant-abc'));

            await expect(
                service.getManagedSignIn('ios', undefined),
            ).resolves.toMatchObject({ tenantId: 'tenant-abc' });
        });

        it('is absent without a platform', async () => {
            const service = createUserService(envTenantConfig('tenant-abc'));

            await expect(
                service.getManagedSignIn(undefined, 'user@example.com'),
            ).resolves.toBeUndefined();
        });

        it('is absent when the platform registration is not configured', async () => {
            const service = createUserService({
                ...envTenantConfig('tenant-abc'),
                auth: {
                    ...envTenantConfig('tenant-abc').auth,
                    microsoftManagedSignIn: {
                        iosClientId: undefined,
                        androidClientId: 'android-registration',
                    },
                },
            });

            await expect(
                service.getManagedSignIn('ios', 'user@example.com'),
            ).resolves.toBeUndefined();
            await expect(
                service.getManagedSignIn('android', 'user@example.com'),
            ).resolves.toMatchObject({ clientId: 'android-registration' });
        });

        it('is absent when the server names no tenant', async () => {
            const service = createUserService(withManagedSignIn());

            await expect(
                service.getManagedSignIn('ios', 'user@example.com'),
            ).resolves.toBeUndefined();
        });

        it('takes the tenant from the organization the email routes to', async () => {
            organizationSsoModel.findEnabledMethodsForEmailDomain.mockResolvedValueOnce(
                [azureMethod('tenant-from-org')],
            );
            const service = createUserService(withManagedSignIn());

            await expect(
                service.getManagedSignIn('android', 'user@example.com'),
            ).resolves.toEqual({
                provider: 'microsoft',
                clientId: 'android-registration',
                authority: 'https://login.microsoftonline.com/tenant-from-org',
                tenantId: 'tenant-from-org',
                scopes: ['email'],
            });
        });

        it('is absent when two organizations claim the email domain with different tenants', async () => {
            organizationSsoModel.findEnabledMethodsForEmailDomain.mockResolvedValueOnce(
                [
                    azureMethod('tenant-one', 'org-1'),
                    azureMethod('tenant-two', 'org-2'),
                ],
            );
            const service = createUserService(withManagedSignIn());

            await expect(
                service.getManagedSignIn('ios', 'user@example.com'),
            ).resolves.toBeUndefined();
        });

        it('is absent when the routed method is not Microsoft', async () => {
            organizationSsoModel.findEnabledMethodsForEmailDomain.mockResolvedValueOnce(
                [
                    {
                        organizationUuid: 'org-1',
                        provider: OrganizationSsoProvider.OKTA,
                        config: {
                            oauth2Issuer: 'https://okta.example.com',
                            oktaDomain: 'okta.example.com',
                            oauth2ClientId: 'client',
                            oauth2ClientSecret: 'secret',
                            authorizationServerId: null,
                            extraScopes: null,
                        },
                        enabled: true,
                        overrideEmailDomains: false,
                        emailDomains: [],
                        allowPassword: false,
                    },
                ],
            );
            const service = createUserService(withManagedSignIn());

            await expect(
                service.getManagedSignIn('ios', 'user@example.com'),
            ).resolves.toBeUndefined();
        });

        it('is absent when the organization lookup fails', async () => {
            organizationSsoModel.findEnabledMethodsForEmailDomain.mockRejectedValueOnce(
                new Error('database is down'),
            );
            const service = createUserService(withManagedSignIn());

            await expect(
                service.getManagedSignIn('ios', 'user@example.com'),
            ).resolves.toBeUndefined();
        });
    });

    describe('mobile login intent filtering', () => {
        const mixedConfig = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    loginPath: '/login/google',
                    enabled: true,
                },
            },
        };

        it('filters no-email instance defaults for both intents', async () => {
            const service = createUserService(mixedConfig);

            await expect(
                service.getLoginOptions(undefined, 'sso'),
            ).resolves.toEqual({
                showOptions: [OpenIdIdentityIssuerType.GOOGLE],
                forceRedirect: false,
                redirectUri: undefined,
            });
            await expect(
                service.getLoginOptions(undefined, 'local'),
            ).resolves.toEqual({
                showOptions: [LocalIssuerTypes.EMAIL],
                forceRedirect: false,
                redirectUri: undefined,
            });
        });

        it('filters normal email options and redirects only the SSO intent', async () => {
            userModel.getOpenIdIssuers
                .mockResolvedValueOnce([OpenIdIdentityIssuerType.GOOGLE])
                .mockResolvedValueOnce([OpenIdIdentityIssuerType.GOOGLE]);
            userModel.hasPasswordByEmail
                .mockResolvedValueOnce(true)
                .mockResolvedValueOnce(true);
            const service = createUserService(mixedConfig);

            await expect(
                service.getLoginOptions('user@example.com', 'sso'),
            ).resolves.toEqual({
                showOptions: [OpenIdIdentityIssuerType.GOOGLE],
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/google?login_hint=user%40example.com',
            });
            await expect(
                service.getLoginOptions('user@example.com', 'local'),
            ).resolves.toEqual({
                showOptions: [LocalIssuerTypes.EMAIL],
                forceRedirect: false,
                redirectUri: undefined,
            });
        });

        it('filters the empty-result instance fallback for both intents', async () => {
            const service = createUserService(mixedConfig);

            await expect(
                service.getLoginOptions('new@example.com', 'sso'),
            ).resolves.toEqual({
                showOptions: [OpenIdIdentityIssuerType.GOOGLE],
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/google?login_hint=new%40example.com',
            });
            await expect(
                service.getLoginOptions('new@example.com', 'local'),
            ).resolves.toEqual({
                showOptions: [LocalIssuerTypes.EMAIL],
                forceRedirect: false,
                redirectUri: undefined,
            });
        });

        it('preserves and suppresses a sole-provider force redirect by intent', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    disablePasswordAuthentication: true,
                    okta: {
                        ...lightdashConfigMock.auth.okta,
                        oauth2ClientId: 'client-id',
                        loginPath: '/login/okta',
                    },
                },
            });
            userModel.getOpenIdIssuers
                .mockResolvedValueOnce([OpenIdIdentityIssuerType.OKTA])
                .mockResolvedValueOnce([OpenIdIdentityIssuerType.OKTA]);

            await expect(
                service.getLoginOptions('user@example.com', 'sso'),
            ).resolves.toEqual({
                showOptions: [OpenIdIdentityIssuerType.OKTA],
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/okta?login_hint=user%40example.com',
            });
            await expect(
                service.getLoginOptions('user@example.com', 'local'),
            ).resolves.toEqual({
                showOptions: [],
                forceRedirect: false,
                redirectUri: undefined,
            });
        });
    });

    test('should return email and no sso (default case)', async () => {
        expect(await userService.getLoginOptions('test@lightdash.com')).toEqual(
            {
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email'],
            },
        );
    });
    test('should return no options if email and sso are disabled', async () => {
        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: true,
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: false,
            redirectUri: undefined,
            showOptions: [],
        });
    });
    test('should previous logged in sso provider', async () => {
        (
            userModel.getOpenIdIssuers as import('vitest').Mock
        ).mockImplementationOnce(async () => [OpenIdIdentityIssuerType.OKTA]);

        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: false,
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    oauth2ClientId: '1',
                    loginPath: '/login/okta',
                },
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: true,
            redirectUri:
                'https://test.lightdash.cloud/api/v1/login/okta?login_hint=test%40lightdash.com',
            showOptions: ['okta'],
        });
    });
    test('should not login with previous sso provider if not enabled', async () => {
        (
            userModel.getOpenIdIssuers as import('vitest').Mock
        ).mockImplementationOnce(async () => [OpenIdIdentityIssuerType.OKTA]);

        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: false,
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    oauth2ClientId: undefined, // disbled okta
                    loginPath: '/login/okta',
                },
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: false,
            redirectUri: undefined,
            showOptions: ['email'],
        });
    });
    test('should previous logged in enabled sso provider', async () => {
        (
            userModel.getOpenIdIssuers as import('vitest').Mock
        ).mockImplementationOnce(async () => [
            OpenIdIdentityIssuerType.GOOGLE,
            OpenIdIdentityIssuerType.OKTA,
        ]);

        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: false,
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    oauth2ClientId: '1',
                    loginPath: '/login/okta',
                },
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: true,
            redirectUri:
                'https://test.lightdash.cloud/api/v1/login/okta?login_hint=test%40lightdash.com',
            showOptions: ['okta'],
        });
    });
    test('should not redirect if only 1 sso is available but no email match', async () => {
        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: true,
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: false,
            redirectUri: undefined,
            showOptions: ['google'],
        });
    });
    test('should return all available sso providers and email', async () => {
        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: false,
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    oauth2ClientId: '1',
                    loginPath: '/login/okta',
                },
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
                oneLogin: {
                    ...lightdashConfigMock.auth.oneLogin,
                    oauth2ClientId: '1',
                    loginPath: '/login/oneLogin',
                },
                azuread: {
                    ...lightdashConfigMock.auth.azuread,
                    oauth2ClientId: '1',
                    loginPath: '/login/azuread',
                },
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: false,
            redirectUri: undefined,
            showOptions: ['email', 'google', 'azuread', 'oneLogin', 'okta'],
        });
    });

    test('should return all available sso providers but no email', async () => {
        const service = createUserService({
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                disablePasswordAuthentication: true,
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    oauth2ClientId: '1',
                    loginPath: '/login/okta',
                },
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
                oneLogin: {
                    ...lightdashConfigMock.auth.oneLogin,
                    oauth2ClientId: '1',
                    loginPath: '/login/oneLogin',
                },
                azuread: {
                    ...lightdashConfigMock.auth.azuread,
                    oauth2ClientId: '1',
                    loginPath: '/login/azuread',
                },
            },
        });

        expect(await service.getLoginOptions('test@lightdash.com')).toEqual({
            forceRedirect: false,
            redirectUri: undefined,
            showOptions: ['google', 'azuread', 'oneLogin', 'okta'],
        });
    });

    describe('getLoginOptions per-org SSO discovery', () => {
        const azureMethod = {
            organizationUuid: 'org-1',
            provider: OpenIdIdentityIssuerType.AZUREAD as unknown as never,
            config: {
                oauth2ClientId: 'cid',
                oauth2ClientSecret: 'sec',
                oauth2TenantId: 'tid',
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: true,
        };
        const googleMethod = {
            ...azureMethod,
            provider: OpenIdIdentityIssuerType.GOOGLE as unknown as never,
        };

        const configWithGoogleEnv: LightdashConfig = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
                azuread: {
                    ...lightdashConfigMock.auth.azuread,
                    loginPath: '/login/azuread',
                },
            },
        };

        describe('answered from the domain only', () => {
            const findMethods =
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock;
            const domainOnly = (service: UserService, email: string) =>
                service.getLoginOptions(email, undefined, {
                    useAccount: false,
                });

            test('never looks at the account', async () => {
                findMethods.mockResolvedValueOnce([]);

                await domainOnly(
                    createUserService(configWithGoogleEnv),
                    'user@unknown.com',
                );

                expect(userModel.findUserByEmail).not.toHaveBeenCalled();
                expect(userModel.getOpenIdIssuers).not.toHaveBeenCalled();
                expect(userModel.hasPasswordByEmail).not.toHaveBeenCalled();
            });

            test('shows the instance options for a domain with no SSO of its own', async () => {
                findMethods.mockResolvedValueOnce([]);

                expect(
                    await domainOnly(
                        createUserService(configWithGoogleEnv),
                        'user@unknown.com',
                    ),
                ).toEqual({
                    forceRedirect: false,
                    redirectUri: undefined,
                    showOptions: ['email', 'google'],
                    needsVerification: true,
                });
            });

            test('offers the emailed code next to the password when emails can be sent', async () => {
                findMethods.mockResolvedValueOnce([]);

                const options = await domainOnly(
                    createUserService({
                        ...configWithGoogleEnv,
                        smtp: configWithEmailServer.smtp,
                    }),
                    'user@unknown.com',
                );

                expect(options.showOptions).toEqual([
                    'email',
                    'emailOtp',
                    'google',
                ]);
            });

            test('adds the providers of the domain to the instance options', async () => {
                findMethods.mockResolvedValueOnce([azureMethod]);

                const options = await domainOnly(
                    createUserService(configWithGoogleEnv),
                    'user@acme.com',
                );

                expect(options.showOptions).toEqual([
                    'email',
                    'google',
                    'azuread',
                ]);
            });

            test('never redirects, even to the only provider of a domain that does not allow passwords', async () => {
                findMethods.mockResolvedValueOnce([
                    { ...azureMethod, allowPassword: false },
                ]);

                expect(
                    await domainOnly(
                        createUserService(configWithGoogleEnv),
                        'user@acme.com',
                    ),
                ).toEqual({
                    forceRedirect: false,
                    redirectUri: undefined,
                    showOptions: ['email', 'google', 'azuread'],
                    needsVerification: true,
                });
            });

            test('never redirects for mobile SSO when one provider is left', async () => {
                findMethods.mockResolvedValueOnce([azureMethod]);

                expect(
                    await createUserService(
                        lightdashConfigMock,
                    ).getLoginOptions('user@acme.com', 'sso', {
                        useAccount: false,
                    }),
                ).toEqual({
                    forceRedirect: false,
                    redirectUri: undefined,
                    showOptions: ['azuread'],
                    needsVerification: true,
                });
            });
        });

        describe('canLoginOptionsUseAccount', () => {
            const protectedConfig: LightdashConfig = {
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    recaptcha: {
                        siteKey: 'test-key',
                        projectId: 'test-project',
                        enabled: true,
                    },
                },
            };
            const assessment = (score: number) => ({
                data: {
                    tokenProperties: {
                        valid: true,
                        hostname: new URL(protectedConfig.siteUrl).hostname,
                        action: 'login_options',
                    },
                    riskAnalysis: { score },
                },
            });

            test('uses the account when the CAPTCHA is off', async () => {
                await expect(
                    createUserService(
                        lightdashConfigMock,
                    ).canLoginOptionsUseAccount(undefined),
                ).resolves.toBe(true);
            });

            test('does not use the account without a token', async () => {
                const request = vi.spyOn(GoogleAuth.prototype, 'request');

                await expect(
                    createUserService(
                        protectedConfig,
                    ).canLoginOptionsUseAccount(undefined),
                ).resolves.toBe(false);
                expect(request).not.toHaveBeenCalled();
                request.mockRestore();
            });

            test.each([
                ['uses the account for a token that passes', 0.9, true],
                ['does not use the account for a token that fails', 0.1, false],
            ])('%s', async (_, score, expected) => {
                const request = vi
                    .spyOn(GoogleAuth.prototype, 'request')
                    .mockResolvedValueOnce(assessment(score) as never);

                await expect(
                    createUserService(
                        protectedConfig,
                    ).canLoginOptionsUseAccount('a-token'),
                ).resolves.toBe(expected);
                request.mockRestore();
            });

            test('uses the account when the CAPTCHA check cannot be reached', async () => {
                const request = vi
                    .spyOn(GoogleAuth.prototype, 'request')
                    .mockRejectedValueOnce(new Error('network down'));

                await expect(
                    createUserService(
                        protectedConfig,
                    ).canLoginOptionsUseAccount('a-token'),
                ).resolves.toBe(true);
                request.mockRestore();
            });
        });

        test('no per-org match → instance defaults shown', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([]);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@unknown.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'google'],
            });
        });

        test('per-org Azure match suppresses instance Google (returning user with password)', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'azuread'],
            });
        });

        test('per-org Azure match + allow_password=false hides password input', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([{ ...azureMethod, allowPassword: false }]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/azuread?login_hint=user%40acme.com',
                showOptions: ['azuread'],
            });
        });

        test('passwordless user keeps email OTP alongside per-org SSO when local login is allowed', async () => {
            const method = {
                ...googleMethod,
                organizationUuid: sessionUser.organizationUuid!,
                allowPassword: true,
            };
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            )
                .mockResolvedValueOnce([method])
                .mockResolvedValueOnce([method]);
            vi.mocked(userModel.findUserByEmail)
                .mockResolvedValueOnce(sessionUser)
                .mockResolvedValueOnce(sessionUser);
            vi.mocked(userModel.hasPasswordByEmail).mockResolvedValueOnce(
                false,
            );
            vi.mocked(userModel.hasPassword).mockResolvedValueOnce(false);
            vi.mocked(userModel.hasOpenIdIdentity).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions(sessionUser.email)).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['emailOtp', 'google'],
            });
        });

        test('brand-new user matching per-org Azure → forceRedirect with login_hint', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('newbie@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/azuread?login_hint=newbie%40acme.com',
                showOptions: ['azuread'],
            });
        });

        test('multiple per-org matches → both buttons, no forceRedirect', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                { ...azureMethod, allowPassword: false },
                googleMethod,
            ]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            // Lenient password rule: googleMethod.allowPassword=true → password shown
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'azuread', 'google'],
            });
        });

        test('multiple per-org matches all allow_password=false → no password input', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                { ...azureMethod, allowPassword: false },
                { ...googleMethod, allowPassword: false },
            ]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['azuread', 'google'],
            });
        });

        test("returning user's prior Google identity is ignored when per-org Azure matches", async () => {
            // Org migrated from instance Google to per-org Azure.
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]);
            (
                userModel.getOpenIdIssuers as import('vitest').Mock
            ).mockResolvedValueOnce([OpenIdIdentityIssuerType.GOOGLE]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/azuread?login_hint=user%40acme.com',
                showOptions: ['azuread'],
            });
        });

        test('returning user with linked SSO and password → single OIDC still forceRedirects (no other SSO option to show)', async () => {
            // hasPassword=false, only one OIDC option (Azure), no password input
            // ⇒ truly one option ⇒ forceRedirect
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]);
            (
                userModel.getOpenIdIssuers as import('vitest').Mock
            ).mockResolvedValueOnce([OpenIdIdentityIssuerType.AZUREAD]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/azuread?login_hint=user%40acme.com',
                showOptions: ['azuread'],
            });
        });

        test('no email → returns instance defaults, no SSO lookup', async () => {
            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions()).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'google'],
            });
            expect(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).not.toHaveBeenCalled();
        });

        test('existing user in a DIFFERENT org → per-org SSO method is filtered out (cross-org hijack defence)', async () => {
            // The Azure SSO row belongs to org-1, but the user is in org-2.
            // Without filtering, an attacker org could redirect this user's
            // SSO flow to their tenant.
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]); // org-1
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce({
                userUuid: 'victim-uuid',
                email: 'victim@acme.com',
            });
            (
                userModel.getOrganizationsForUser as import('vitest').Mock
            ).mockResolvedValueOnce([
                { organizationUuid: 'org-2', organizationName: 'Victim Org' },
            ]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('victim@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                // No Azure — the matching method belonged to a different org
                showOptions: ['email'],
            });
        });

        test('existing user in the SAME org → per-org SSO method is kept', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]); // org-1
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce({
                userUuid: 'member-uuid',
                email: 'member@acme.com',
            });
            (
                userModel.getOrganizationsForUser as import('vitest').Mock
            ).mockResolvedValueOnce([
                { organizationUuid: 'org-1', organizationName: 'Acme Org' },
            ]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('member@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'azuread'],
            });
        });

        test('brand-new user (no Lightdash account) → cross-org filter does not apply, discovery as normal', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([azureMethod]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(undefined);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('newcomer@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/azuread?login_hint=newcomer%40acme.com',
                showOptions: ['azuread'],
            });
        });
    });

    describe('getLoginOptions per-org Okta SSO discovery', () => {
        // Per-org Okta config lives in the DB. The instance has NO Okta env
        // config — discovery must work purely from the stored method, proving
        // the per-org path is independent of environment variables.
        const oktaMethod = {
            organizationUuid: 'org-1',
            provider: OpenIdIdentityIssuerType.OKTA as unknown as never,
            config: {
                oauth2Issuer: 'https://acme.okta.com',
                oktaDomain: 'acme.okta.com',
                oauth2ClientId: 'cid',
                oauth2ClientSecret: 'sec',
                authorizationServerId: 'default',
                extraScopes: null,
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: true,
        };

        // Google enabled instance-wide, Okta NOT configured via env.
        const configWithGoogleEnv: LightdashConfig = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
                okta: {
                    ...lightdashConfigMock.auth.okta,
                    loginPath: '/login/okta',
                },
            },
        };

        test('per-org Okta match suppresses instance Google (returning user with password)', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oktaMethod]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'okta'],
            });
        });

        test('per-org Okta match + allow_password=false → forceRedirect to /login/okta', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([{ ...oktaMethod, allowPassword: false }]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/okta?login_hint=user%40acme.com',
                showOptions: ['okta'],
            });
        });

        test('brand-new user matching per-org Okta → forceRedirect with login_hint', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oktaMethod]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(undefined);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('newbie@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/okta?login_hint=newbie%40acme.com',
                showOptions: ['okta'],
            });
        });

        test('existing user in a DIFFERENT org → per-org Okta method filtered out (cross-org hijack defence)', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oktaMethod]); // org-1
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce({
                userUuid: 'victim-uuid',
                email: 'victim@acme.com',
            });
            (
                userModel.getOrganizationsForUser as import('vitest').Mock
            ).mockResolvedValueOnce([
                { organizationUuid: 'org-2', organizationName: 'Victim Org' },
            ]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('victim@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                // No Okta — the matching method belonged to a different org
                showOptions: ['email'],
            });
        });
    });

    describe('getLoginOptions per-org generic OIDC discovery', () => {
        // Per-org OIDC config lives in the DB; the instance has no OIDC env
        // config. Proves the generic discovery path maps provider 'oidc' to the
        // GENERIC_OIDC login option independently of env config.
        const oidcMethod = {
            organizationUuid: 'org-1',
            provider: OpenIdIdentityIssuerType.GENERIC_OIDC as unknown as never,
            config: {
                clientId: 'cid',
                clientSecret: 'sec',
                metadataDocumentEndpoint:
                    'https://idp.acme.com/.well-known/openid-configuration',
                scopes: null,
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: true,
        };

        const configWithGoogleEnv: LightdashConfig = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
                oidc: {
                    ...lightdashConfigMock.auth.oidc,
                    loginPath: '/login/oidc',
                },
            },
        };

        test('per-org OIDC match suppresses instance Google (returning user with password)', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oidcMethod]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'oidc'],
            });
        });

        test('brand-new user matching per-org OIDC → forceRedirect to /login/oidc', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oidcMethod]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(undefined);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('newbie@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/oidc?login_hint=newbie%40acme.com',
                showOptions: ['oidc'],
            });
        });
    });

    describe('getLoginOptions per-org OneLogin discovery', () => {
        const oneLoginMethod = {
            organizationUuid: 'org-1',
            provider: OpenIdIdentityIssuerType.ONELOGIN as unknown as never,
            config: {
                oauth2Issuer: 'https://acme.onelogin.com',
                oauth2ClientId: 'cid',
                oauth2ClientSecret: 'sec',
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: true,
        };

        const configWithGoogleEnv: LightdashConfig = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
                oneLogin: {
                    ...lightdashConfigMock.auth.oneLogin,
                    loginPath: '/login/oneLogin',
                },
            },
        };

        test('per-org OneLogin match suppresses instance Google (returning user with password)', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oneLoginMethod]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'oneLogin'],
            });
        });

        test('brand-new user matching per-org OneLogin → forceRedirect to /login/oneLogin', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oneLoginMethod]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(undefined);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('newbie@acme.com')).toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/oneLogin?login_hint=newbie%40acme.com',
                showOptions: ['oneLogin'],
            });
        });
    });

    describe('getLoginOptions per-org Google provider', () => {
        const configWithGoogleEnv: LightdashConfig = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    enabled: true,
                    loginPath: '/login/google',
                },
            },
        };

        const oktaMethod = {
            organizationUuid: 'org-1',
            provider: OpenIdIdentityIssuerType.OKTA as unknown as never,
            config: {
                oauth2Issuer: 'https://acme.okta.com',
                oktaDomain: 'acme.okta.com',
                oauth2ClientId: 'cid',
                oauth2ClientSecret: 'sec',
                authorizationServerId: 'default',
                extraScopes: null,
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: true,
        };

        const googleMethod = {
            organizationUuid: 'org-1',
            provider: OpenIdIdentityIssuerType.GOOGLE as unknown as never,
            config: {},
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword: true,
        };

        test('an enabled Google row is shown alongside other per-org SSO (flows through discovery)', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([oktaMethod, googleMethod]);
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                {
                    organizationUuid: 'org-1',
                    enabled: true,
                    allowPassword: true,
                },
            ]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('user@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'okta', 'google'],
            });
        });

        test('org disabled Google (no other SSO) → Google dropped from the new-signup fallback', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([]);
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                {
                    organizationUuid: 'org-1',
                    enabled: false,
                    allowPassword: true,
                },
            ]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(undefined);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(false);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('newbie@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email'],
            });
        });

        test('returning user with a linked Google identity but org disabled Google → Google hidden', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([]);
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                {
                    organizationUuid: 'org-1',
                    enabled: false,
                    allowPassword: true,
                },
            ]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce({
                userUuid: 'member-uuid',
                email: 'member@acme.com',
            });
            (
                userModel.getOrganizationsForUser as import('vitest').Mock
            ).mockResolvedValueOnce([
                { organizationUuid: 'org-1', organizationName: 'Acme Org' },
            ]);
            (
                userModel.getOpenIdIssuers as import('vitest').Mock
            ).mockResolvedValueOnce([OpenIdIdentityIssuerType.GOOGLE]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('member@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email'],
            });
        });

        test('disabling policy is ignored for a non-member (cross-org) → Google stays', async () => {
            (
                organizationSsoModel.findEnabledMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([]);
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                {
                    organizationUuid: 'org-1',
                    enabled: false,
                    allowPassword: true,
                },
            ]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce({
                userUuid: 'outsider-uuid',
                email: 'outsider@acme.com',
            });
            (
                userModel.getOrganizationsForUser as import('vitest').Mock
            ).mockResolvedValueOnce([
                { organizationUuid: 'org-2', organizationName: 'Other Org' },
            ]);
            (
                userModel.getOpenIdIssuers as import('vitest').Mock
            ).mockResolvedValueOnce([OpenIdIdentityIssuerType.GOOGLE]);
            (
                userModel.hasPasswordByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(true);

            const service = createUserService(configWithGoogleEnv);
            expect(await service.getLoginOptions('outsider@acme.com')).toEqual({
                forceRedirect: false,
                redirectUri: undefined,
                showOptions: ['email', 'google'],
            });
        });
    });

    describe('audit events for requests that target an email', () => {
        const context = { ip: '203.0.113.7', userAgent: 'agent' };
        const expectEvent = (
            action: string,
            email: string | undefined,
            deniedReason?: string,
        ) =>
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action,
                    status: deniedReason === undefined ? 'allowed' : 'denied',
                    reason: deniedReason,
                    context: expect.objectContaining(context),
                    resource: expect.objectContaining({
                        type: 'User',
                        metadata: expect.objectContaining({ email }),
                    }),
                }),
            );
        const createSignupService = () => {
            const service = createUserService(configWithEmailServer);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);
            return service;
        };

        describe('sign-up', () => {
            test('records a started sign-up once the code is sent', async () => {
                await createSignupService().createPendingSignup(
                    'New@Example.com',
                    undefined,
                    context,
                );

                expectEvent('signup_started', 'new@example.com');
            });

            test('records nothing as started when the email fails to send', async () => {
                emailClient.sendOneTimePasscodeEmail.mockRejectedValueOnce(
                    new Error('smtp down'),
                );

                await expect(
                    createSignupService().createPendingSignup(
                        'new@example.com',
                        undefined,
                        context,
                    ),
                ).rejects.toThrow('smtp down');

                expect(auditLogSpy).not.toHaveBeenCalled();
            });

            test('records a sign-up over the per-email limit', async () => {
                pendingSignupModel.createWithinLimit.mockResolvedValueOnce(
                    undefined,
                );

                await expect(
                    createSignupService().createPendingSignup(
                        'new@example.com',
                        undefined,
                        context,
                    ),
                ).rejects.toThrow(TooManyRequestsError);

                expectEvent(
                    'signup_denied',
                    'new@example.com',
                    'email_rate_limit',
                );
            });

            test('records a wrong code', async () => {
                pendingSignupModel.attemptPasscode.mockResolvedValueOnce({
                    pendingSignup: {
                        ...pendingSignupRecord,
                        numberOfAttempts: 2,
                    },
                    isPasscodeValid: false,
                });

                await expect(
                    createSignupService().verifyPendingSignup(
                        pendingSignupRecord.pendingSignupUuid,
                        '000000',
                        context,
                    ),
                ).rejects.toThrow(AuthorizationError);

                expectEvent(
                    'signup_verification',
                    pendingSignupRecord.email,
                    'wrong_code',
                );
            });

            test('records a guess made after the attempts ran out', async () => {
                pendingSignupModel.attemptPasscode.mockResolvedValueOnce(
                    undefined,
                );

                await expect(
                    createSignupService().verifyPendingSignup(
                        pendingSignupRecord.pendingSignupUuid,
                        '000000',
                        context,
                    ),
                ).rejects.toThrow(AuthorizationError);

                expectEvent(
                    'signup_verification',
                    pendingSignupRecord.email,
                    'out_of_attempts',
                );
            });

            test('records a guess at a sign-up that does not exist, with no email', async () => {
                pendingSignupModel.attemptPasscode.mockResolvedValueOnce(
                    undefined,
                );
                pendingSignupModel.find.mockResolvedValueOnce(undefined);

                await expect(
                    createSignupService().verifyPendingSignup(
                        pendingSignupRecord.pendingSignupUuid,
                        '000000',
                        context,
                    ),
                ).rejects.toThrow(AuthorizationError);

                expectEvent('signup_verification', undefined, 'expired');
            });
        });

        describe('requests the CAPTCHA refuses', () => {
            const createProtectedService = () =>
                createUserService({
                    ...configWithEmailServer,
                    auth: recaptchaEnabledAuth,
                });

            test('records a refused sign-up', async () => {
                await expect(
                    createProtectedService().createPendingSignup(
                        'New@Example.com',
                        undefined,
                        context,
                    ),
                ).rejects.toThrow('Verification failed. Please try again.');

                expectEvent(
                    'signup_denied',
                    'new@example.com',
                    'captcha_failed',
                );
            });

            test('records a refused sign-in code request', async () => {
                await expect(
                    createProtectedService().requestEmailOtpLogin(
                        'Person@Example.com',
                        undefined,
                        context,
                    ),
                ).rejects.toThrow('Verification failed. Please try again.');

                expectEvent(
                    'login_code_request',
                    'person@example.com',
                    'captcha_failed',
                );
            });

            test('records a refused password reset request', async () => {
                await expect(
                    createProtectedService().recoverPassword(
                        { email: 'User@Example.com' },
                        context,
                    ),
                ).rejects.toThrow('Verification failed. Please try again.');

                expectEvent(
                    'password_reset_request',
                    'user@example.com',
                    'captcha_failed',
                );
            });
            test('records a request made while the CAPTCHA check is unreachable', async () => {
                const request = vi
                    .spyOn(GoogleAuth.prototype, 'request')
                    .mockRejectedValueOnce(new Error('network down'));

                await expect(
                    createProtectedService().requestEmailOtpLogin(
                        'Person@Example.com',
                        'a-token',
                        context,
                    ),
                ).rejects.toThrow(
                    'Verification is temporarily unavailable. Please try again.',
                );

                expectEvent(
                    'login_code_request',
                    'person@example.com',
                    'captcha_unavailable',
                );
                request.mockRestore();
            });
        });

        describe('the recorded target', () => {
            test('is lowercased for a password reset request', async () => {
                vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                    undefined,
                );

                await createUserService(lightdashConfigMock).recoverPassword(
                    { email: 'User@Example.com' },
                    context,
                );

                expectEvent(
                    'password_reset_request',
                    'user@example.com',
                    'no_account',
                );
            });

            test('is left out when the email field holds something else', async () => {
                vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                    undefined,
                );

                await createUserService(lightdashConfigMock).recoverPassword(
                    { email: 'hunter2-not-an-email' },
                    context,
                );

                expectEvent('password_reset_request', undefined, 'no_account');
                expect(JSON.stringify(auditLogSpy.mock.calls)).not.toContain(
                    'hunter2',
                );
            });
        });

        describe('sign-in code request', () => {
            const request = (
                service = createUserService(lightdashConfigMock),
            ) =>
                service.requestEmailOtpLogin(
                    'Person@Example.com',
                    undefined,
                    context,
                );
            const eligibleUser = () => {
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(false);
                userModel.hasOpenIdIdentity.mockResolvedValueOnce(false);
            };

            test('records the target email when the code is sent', async () => {
                eligibleUser();

                await request();

                expectEvent('login_code_request', 'person@example.com');
            });

            test('records a request for an address with no account', async () => {
                userModel.findUserByEmail.mockResolvedValueOnce(undefined);

                await request();

                expectEvent(
                    'login_code_request',
                    'person@example.com',
                    'no_account',
                );
            });

            test('records a request for an account that cannot use codes', async () => {
                userModel.findUserByEmail.mockResolvedValueOnce(sessionUser);
                userModel.hasPassword.mockResolvedValueOnce(true);

                await request();

                expectEvent(
                    'login_code_request',
                    'person@example.com',
                    'code_sign_in_not_available',
                );
            });

            test('records a request over the limit', async () => {
                eligibleUser();
                authRateLimitModel.recordWithinLimits.mockResolvedValueOnce(
                    undefined,
                );

                await request();

                expectEvent(
                    'login_code_request',
                    'person@example.com',
                    'email_rate_limit',
                );
            });
        });

        describe('password reset request', () => {
            const email = 'user@example.com';
            const passwordResetLinkModel = {
                getByCode: vi.fn(),
                deleteByCode: vi.fn(),
                createWithinLimit: vi.fn<
                    PasswordResetLinkModel['createWithinLimit']
                >(async (code, expiresAt) => ({
                    code,
                    email,
                    expiresAt,
                    url: `https://test.lightdash.cloud/reset-password/${code}`,
                    isExpired: false,
                })),
            };
            const service = createUserService(lightdashConfigMock, {
                passwordResetLinkModel,
            });

            test('records the target email when the link is sent', async () => {
                vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                    sessionUser,
                );

                await service.recoverPassword({ email }, context);

                expectEvent('password_reset_request', email);
            });

            test('records a request for an address with no account', async () => {
                vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                    undefined,
                );

                await service.recoverPassword({ email }, context);

                expectEvent('password_reset_request', email, 'no_account');
            });

            test('records a request over the limit', async () => {
                vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                    sessionUser,
                );
                passwordResetLinkModel.createWithinLimit.mockResolvedValueOnce(
                    undefined,
                );

                await service.recoverPassword({ email }, context);

                expectEvent(
                    'password_reset_request',
                    email,
                    'email_rate_limit',
                );
            });

            test('records a link that could not be sent', async () => {
                vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                    sessionUser,
                );
                vi.mocked(
                    emailClient.sendPasswordRecoveryEmail,
                ).mockRejectedValueOnce(new Error('smtp down'));

                await service.recoverPassword({ email }, context);

                expectEvent('password_reset_request', email, 'email_not_sent');
            });
        });
    });

    describe('password reset email limit', () => {
        const email = 'user@example.com';
        const passwordResetLinkModel = {
            getByCode: vi.fn(),
            deleteByCode: vi.fn(),
            createWithinLimit: vi.fn<
                PasswordResetLinkModel['createWithinLimit']
            >(async (code, expiresAt) => ({
                code,
                email,
                expiresAt,
                url: `https://test.lightdash.cloud/reset-password/${code}`,
                isExpired: false,
            })),
        };
        const service = createUserService(lightdashConfigMock, {
            passwordResetLinkModel,
        });

        test('rejects a missing CAPTCHA token before looking up the address', async () => {
            const protectedService = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    recaptcha: {
                        siteKey: 'test-key',
                        projectId: 'test-project',
                        enabled: true,
                    },
                },
            });

            await expect(
                protectedService.recoverPassword({ email }),
            ).rejects.toThrow(
                new ForbiddenError('Verification failed. Please try again.'),
            );
            expect(userModel.findUserByEmail).not.toHaveBeenCalled();
            expect(
                emailClient.sendPasswordRecoveryEmail,
            ).not.toHaveBeenCalled();
        });

        test('allows 3 reset links per address per hour', async () => {
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                sessionUser,
            );

            await service.recoverPassword({ email });

            expect(
                passwordResetLinkModel.createWithinLimit,
            ).toHaveBeenCalledWith(
                expect.any(String),
                expect.any(Date),
                email,
                { maxLinks: 3, windowSeconds: 60 * 60 },
            );
            expect(emailClient.sendPasswordRecoveryEmail).toHaveBeenCalledTimes(
                1,
            );
        });

        test('sends nothing and gives the same response when the address is over the limit', async () => {
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                sessionUser,
            );
            passwordResetLinkModel.createWithinLimit.mockResolvedValueOnce(
                undefined,
            );

            await expect(
                service.recoverPassword({ email }),
            ).resolves.toBeUndefined();
            expect(
                emailClient.sendPasswordRecoveryEmail,
            ).not.toHaveBeenCalled();
            expect(analyticsMock.track).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'password_reset_link.created',
                }),
            );
        });

        test('releases the link when the email fails to send', async () => {
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                sessionUser,
            );
            const sendError = new Error('SMTP unavailable');
            emailClient.sendPasswordRecoveryEmail.mockRejectedValueOnce(
                sendError,
            );

            await expect(
                service.recoverPassword({ email }),
            ).resolves.toBeUndefined();
            const [code] =
                passwordResetLinkModel.createWithinLimit.mock.calls[0];
            expect(passwordResetLinkModel.deleteByCode).toHaveBeenCalledWith(
                code,
            );
        });
    });

    describe('per-organization password policy enforcement', () => {
        type MatchingMethod = Awaited<
            ReturnType<OrganizationSsoModel['findEnabledMethodsForEmailDomain']>
        >[number];
        type UserOrganization = Awaited<
            ReturnType<UserModel['getOrganizationsForUser']>
        >[number];

        const createMatchingMethod = (
            organizationUuid: string,
            allowPassword: boolean,
        ): MatchingMethod => ({
            organizationUuid,
            provider: OrganizationSsoProvider.AZUREAD,
            config: {
                oauth2ClientId: 'client-id',
                oauth2ClientSecret: 'client-secret',
                oauth2TenantId: 'tenant-id',
            },
            enabled: true,
            overrideEmailDomains: false,
            emailDomains: [],
            allowPassword,
        });
        const createUserOrganization = (
            organizationUuid: string,
        ): UserOrganization => ({
            organizationUuid,
            organizationName: organizationUuid,
            organizationCreatedAt: new Date('2026-01-01T00:00:00.000Z'),
        });

        test('refuses email and email OTP when every matching member organization requires SSO', async () => {
            const method = createMatchingMethod('organization-1', false);
            const organization = createUserOrganization('organization-1');
            vi.mocked(organizationSsoModel.findEnabledMethodsForEmailDomain)
                .mockResolvedValueOnce([method])
                .mockResolvedValueOnce([method]);
            vi.mocked(userModel.findUserByEmail)
                .mockResolvedValueOnce(sessionUser)
                .mockResolvedValueOnce(sessionUser);
            vi.mocked(userModel.getOrganizationsForUser)
                .mockResolvedValueOnce([organization])
                .mockResolvedValueOnce([organization]);

            await expect(
                userService.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL,
                ),
            ).resolves.toBe(false);
            await expect(
                userService.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL_OTP,
                ),
            ).resolves.toBe(false);
        });

        test('surfaces the organization SSO message from password login', async () => {
            const method = createMatchingMethod('organization-1', false);
            vi.mocked(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).mockResolvedValueOnce([method]);
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                sessionUser,
            );
            vi.mocked(userModel.getOrganizationsForUser).mockResolvedValueOnce([
                createUserOrganization('organization-1'),
            ]);

            await expect(
                userService.loginWithPassword('user@example.com', 'password'),
            ).rejects.toThrow(
                new ForbiddenError('Your organisation requires SSO sign-in'),
            );
        });

        test('surfaces the organization SSO message from email OTP login using one policy result', async () => {
            const method = createMatchingMethod('organization-1', false);
            vi.mocked(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).mockResolvedValueOnce([method]);
            vi.mocked(userModel.findUserByEmail)
                .mockResolvedValueOnce(sessionUser)
                .mockResolvedValueOnce(sessionUser);
            vi.mocked(userModel.getOrganizationsForUser).mockResolvedValueOnce([
                createUserOrganization('organization-1'),
            ]);

            await expect(
                userService.loginWithEmailOtp('user@example.com', '123456'),
            ).rejects.toThrow(
                new ForbiddenError('Your organisation requires SSO sign-in'),
            );
            expect(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).toHaveBeenCalledTimes(1);
        });

        test('skips password recovery for accounts requiring organization SSO', async () => {
            const method = createMatchingMethod('organization-1', false);
            vi.mocked(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).mockResolvedValueOnce([method]);
            vi.mocked(userModel.findUserByEmail)
                .mockResolvedValueOnce(sessionUser)
                .mockResolvedValueOnce(sessionUser);
            vi.mocked(userModel.getOrganizationsForUser).mockResolvedValueOnce([
                createUserOrganization('organization-1'),
            ]);

            await expect(
                userService.recoverPassword({ email: 'user@example.com' }),
            ).resolves.toBeUndefined();
            expect(
                emailClient.sendPasswordRecoveryEmail,
            ).not.toHaveBeenCalled();
        });

        test.each([
            ['a missing body', undefined],
            ['a body without an email', {}],
            ['a non-string email', { email: { $ne: '' } }],
            ['an empty email', { email: ' ' }],
        ])('rejects password recovery for %s', async (_, body) => {
            await expect(
                userService.recoverPassword(body as never),
            ).rejects.toThrow(new ParameterError('Email is required'));
            expect(userModel.findUserByEmail).not.toHaveBeenCalled();
        });

        test('keeps password recovery as a no-op when no account exists', async () => {
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                undefined,
            );

            await expect(
                userService.recoverPassword({ email: 'new@example.com' }),
            ).resolves.toBeUndefined();
            expect(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).not.toHaveBeenCalled();
        });

        test('allows email and email OTP when the matching method allows password', async () => {
            const method = createMatchingMethod('organization-1', true);
            const organization = createUserOrganization('organization-1');
            vi.mocked(organizationSsoModel.findEnabledMethodsForEmailDomain)
                .mockResolvedValueOnce([method])
                .mockResolvedValueOnce([method]);
            vi.mocked(userModel.findUserByEmail)
                .mockResolvedValueOnce(sessionUser)
                .mockResolvedValueOnce(sessionUser);
            vi.mocked(userModel.getOrganizationsForUser)
                .mockResolvedValueOnce([organization])
                .mockResolvedValueOnce([organization]);

            await expect(
                userService.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL,
                ),
            ).resolves.toBe(true);
            await expect(
                userService.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL_OTP,
                ),
            ).resolves.toBe(true);
        });

        test('allows password when one of two matching member organizations allows it', async () => {
            const firstOrganization = createUserOrganization('organization-1');
            const secondOrganization = createUserOrganization('organization-2');
            vi.mocked(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).mockResolvedValueOnce([
                createMatchingMethod('organization-1', false),
                createMatchingMethod('organization-2', true),
            ]);
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                sessionUser,
            );
            vi.mocked(userModel.getOrganizationsForUser).mockResolvedValueOnce([
                firstOrganization,
                secondOrganization,
            ]);

            await expect(
                userService.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL,
                ),
            ).resolves.toBe(true);
        });

        test('allows email when an SSO-only domain match belongs to another organization', async () => {
            vi.mocked(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).mockResolvedValueOnce([
                createMatchingMethod('other-organization', false),
            ]);
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                sessionUser,
            );
            vi.mocked(userModel.getOrganizationsForUser).mockResolvedValueOnce([
                createUserOrganization('member-organization'),
            ]);

            await expect(
                userService.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL,
                ),
            ).resolves.toBe(true);
        });

        test('keeps matching SSO signup available for a brand-new user', async () => {
            vi.mocked(
                organizationSsoModel.findEnabledMethodsForEmailDomain,
            ).mockResolvedValueOnce([
                createMatchingMethod('organization-1', false),
            ]);
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce(
                undefined,
            );
            vi.mocked(userModel.hasPasswordByEmail).mockResolvedValueOnce(
                false,
            );
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    azuread: {
                        ...lightdashConfigMock.auth.azuread,
                        loginPath: '/login/azuread',
                    },
                },
            });

            await expect(
                service.getLoginOptions('new@example.com'),
            ).resolves.toEqual({
                forceRedirect: true,
                redirectUri:
                    'https://test.lightdash.cloud/api/v1/login/azuread?login_hint=new%40example.com',
                showOptions: [OpenIdIdentityIssuerType.AZUREAD],
            });
        });

        test('keeps instance-level password disablement enforced with its generic message', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    disablePasswordAuthentication: true,
                },
            });

            await expect(
                service.loginWithPassword('user@example.com', 'password'),
            ).rejects.toThrow(
                new ForbiddenError('Password credentials are not allowed'),
            );
            await expect(
                service.recoverPassword({ email: 'user@example.com' }),
            ).resolves.toBeUndefined();
            await expect(
                service.recoverPassword({ email: 'unknown@example.com' }),
            ).resolves.toBeUndefined();
            expect(userModel.findUserByEmail).not.toHaveBeenCalled();
            expect(
                emailClient.sendPasswordRecoveryEmail,
            ).not.toHaveBeenCalled();
            await expect(
                service.isLoginMethodAllowed(
                    'user@example.com',
                    LocalIssuerTypes.EMAIL_OTP,
                ),
            ).resolves.toBe(false);
        });
    });

    describe('isLoginMethodAllowed Google per-org opt-out', () => {
        test('allows Google when the domain has no per-org policy', async () => {
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([]);
            expect(
                await userService.isLoginMethodAllowed(
                    'user@acme.com',
                    OpenIdIdentityIssuerType.GOOGLE,
                ),
            ).toBe(true);
        });

        test('blocks Google when the owning org disabled it', async () => {
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                {
                    organizationUuid: 'org-1',
                    enabled: false,
                    allowPassword: true,
                },
            ]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(undefined);
            expect(
                await userService.isLoginMethodAllowed(
                    'user@acme.com',
                    OpenIdIdentityIssuerType.GOOGLE,
                ),
            ).toBe(false);
        });

        test('allows Google for a non-member even if another org disabled it (cross-org)', async () => {
            (
                organizationSsoModel.findGoogleMethodsForEmailDomain as import('vitest').Mock
            ).mockResolvedValueOnce([
                {
                    organizationUuid: 'org-1',
                    enabled: false,
                    allowPassword: true,
                },
            ]);
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce({
                userUuid: 'outsider-uuid',
                email: 'outsider@acme.com',
            });
            (
                userModel.getOrganizationsForUser as import('vitest').Mock
            ).mockResolvedValueOnce([
                { organizationUuid: 'org-2', organizationName: 'Other Org' },
            ]);
            expect(
                await userService.isLoginMethodAllowed(
                    'outsider@acme.com',
                    OpenIdIdentityIssuerType.GOOGLE,
                ),
            ).toBe(true);
        });
    });

    describe('missing profile names from Google', () => {
        const namelessUser: SessionUser = {
            ...sessionUser,
            firstName: '',
            lastName: '',
        };
        const googleUser = (
            firstName: string | undefined,
            lastName: string | undefined,
        ): OpenIdUser => ({
            openId: { ...openIdUser.openId, firstName, lastName },
        });
        const signInWithExistingIdentity = (savedUser: SessionUser) => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(savedUser);
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                {
                    organizationUuid: savedUser.organizationUuid,
                    organizationName: savedUser.organizationName,
                    organizationCreatedAt: savedUser.organizationCreatedAt,
                },
            ]);
        };

        test.each([
            [
                'fills both blank names',
                { firstName: '', lastName: '' },
                googleUser('Ana', 'Lee'),
                { firstName: 'Ana', lastName: 'Lee' },
            ],
            [
                'treats whitespace as blank and trims the Google name',
                { firstName: '  ', lastName: '' },
                googleUser(' Ana ', 'Lee'),
                { firstName: 'Ana', lastName: 'Lee' },
            ],
            [
                'keeps a saved last name while filling the first name',
                { firstName: '', lastName: 'Custom' },
                googleUser('Ana', 'Lee'),
                { firstName: 'Ana', lastName: undefined },
            ],
        ])(
            'existing Google identity %s',
            async (_name, savedNames, googleProfile, expectedUpdate) => {
                signInWithExistingIdentity({ ...sessionUser, ...savedNames });

                const user = await userService.loginWithOpenId(
                    googleProfile,
                    undefined,
                    undefined,
                );

                expect(userModel.updateUser).toHaveBeenCalledExactlyOnceWith(
                    sessionUser.userUuid,
                    undefined,
                    expectedUpdate,
                );
                expect(user).toEqual(
                    expect.objectContaining(
                        Object.fromEntries(
                            Object.entries(expectedUpdate).filter(
                                ([, value]) => value !== undefined,
                            ),
                        ),
                    ),
                );
            },
        );

        test.each([
            [
                'the user already has names',
                sessionUser,
                googleUser('Ana', 'Lee'),
            ],
            [
                'Google sends no names',
                namelessUser,
                googleUser(undefined, undefined),
            ],
            ['Google sends blank names', namelessUser, googleUser('  ', '')],
            [
                'Google sends names the profile rejects',
                namelessUser,
                googleUser('<b>Ana', 'Lee>'),
            ],
        ])(
            'existing Google identity is left unchanged when %s',
            async (_name, savedUser, googleProfile) => {
                signInWithExistingIdentity(savedUser);

                await expect(
                    userService.loginWithOpenId(
                        googleProfile,
                        undefined,
                        undefined,
                    ),
                ).resolves.toEqual(
                    expect.objectContaining({ userUuid: savedUser.userUuid }),
                );
                expect(userModel.updateUser).not.toHaveBeenCalled();
            },
        );

        test('fills blank names when Google links to a verified-email account', async () => {
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                namelessUser,
            );
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    enableOidcToEmailLinking: true,
                },
            });

            const user = await service.loginWithOpenId(
                googleUser('Ana', 'Lee'),
                undefined,
                undefined,
            );

            expect(openIdIdentityModel.createIdentity).toHaveBeenCalledOnce();
            expect(userModel.updateUser).toHaveBeenCalledExactlyOnceWith(
                namelessUser.userUuid,
                undefined,
                { firstName: 'Ana', lastName: 'Lee' },
            );
            expect(user).toEqual(
                expect.objectContaining({ firstName: 'Ana', lastName: 'Lee' }),
            );
        });

        test('fills blank names when Google links to the signed-in user', async () => {
            const user = await userService.loginWithOpenId(
                googleUser('Ana', 'Lee'),
                { ...authenticatedUser, firstName: '', lastName: '' },
                undefined,
                undefined,
                undefined,
                { linkIntentConfirmed: true },
            );

            expect(userModel.updateUser).toHaveBeenCalledExactlyOnceWith(
                authenticatedUser.userUuid,
                undefined,
                { firstName: 'Ana', lastName: 'Lee' },
            );
            expect(user).toEqual(
                expect.objectContaining({ firstName: 'Ana', lastName: 'Lee' }),
            );
        });

        test('leaves names from other identity providers alone', async () => {
            signInWithExistingIdentity(namelessUser);
            const service = createUserService(lightdashConfigMock);
            vi.spyOn(service, 'isLoginMethodAllowed').mockResolvedValue(true);

            await service.loginWithOpenId(
                {
                    openId: {
                        ...googleUser('Ana', 'Lee').openId,
                        issuerType: OpenIdIdentityIssuerType.OKTA,
                    },
                },
                undefined,
                undefined,
            );

            expect(userModel.updateUser).not.toHaveBeenCalled();
        });
    });

    describe('loginWithOpenId', () => {
        const allowedLoginEvents = () =>
            auditLogSpy.mock.calls.filter(
                ([event]) =>
                    (event as { action?: string; status?: string }).action ===
                        'login' &&
                    (event as { action?: string; status?: string }).status ===
                        'allowed',
            );

        test('records the allowed audit event for browser sign-in', async () => {
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                undefined,
            );

            await userService.loginWithOpenId(openIdUser, undefined, undefined);

            expect(allowedLoginEvents()).toHaveLength(1);
        });

        test('defers the allowed audit event when the caller commits it', async () => {
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                undefined,
            );

            const user = await userService.loginWithOpenId(
                openIdUser,
                undefined,
                undefined,
                undefined,
                undefined,
                { deferSuccessAudit: true },
            );

            expect(allowedLoginEvents()).toHaveLength(0);

            userService.recordOpenIdLoginAllowed(
                user,
                OpenIdIdentityIssuerType.AZUREAD,
            );

            expect(allowedLoginEvents()).toHaveLength(1);
        });

        test('should throw error if provider not allowed', async () => {
            await expect(
                userService.loginWithOpenId(
                    openIdUserWithInvalidIssuer,
                    undefined,
                    undefined,
                ),
            ).rejects.toThrowError(
                'Invalid login method invalid_issuer provided.',
            );
        });
        test('should create user', async () => {
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                undefined,
            );
            await userService.loginWithOpenId(openIdUser, undefined, undefined);
            expect(
                openIdIdentityModel.updateIdentityByOpenId as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
            expect(vi.mocked(userModel.createUser)).toBeCalledWith(
                openIdUser,
                true,
                false,
                false,
            );
            expect(
                userModel.activateUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });
        test('should activate invited user', async () => {
            emailModel.getPrimaryEmailStatus.mockResolvedValue({
                email: openIdUser.openId.email,
                isVerified: false,
            });
            await userService.loginWithOpenId(
                openIdUser,
                undefined,
                'inviteCode',
            );
            expect(
                openIdIdentityModel.updateIdentityByOpenId as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.activateUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
        });
        test('should link openid with authenticated user', async () => {
            await userService.loginWithOpenId(
                openIdUser,
                authenticatedUser,
                undefined,
                undefined,
                undefined,
                { linkIntentConfirmed: true },
            );
            expect(
                openIdIdentityModel.updateIdentityByOpenId as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: authenticatedUser.userId,
                }),
            );
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.activateUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });
        test('should link openid to an existing user that has another OIDC with the same email', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    enableOidcLinking: true,
                },
            });
            await service.loginWithOpenId(openIdUser, undefined, undefined);
            expect(
                openIdIdentityModel.updateIdentityByOpenId as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: sessionUser.userId,
                }),
            );
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.activateUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });
        describe('managed Azure identity linking', () => {
            const tenantId = '11111111-2222-3333-4444-555555555555';
            const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
            const mobileUser = {
                openId: {
                    ...openIdUser.openId,
                    issuer,
                    issuerType: OpenIdIdentityIssuerType.AZUREAD,
                    subject: 'mobile-object-id',
                },
            };
            const webIdentity = {
                ...openIdIdentity,
                issuer,
                issuerType: OpenIdIdentityIssuerType.AZUREAD,
                subject: 'web-pairwise-subject',
                email: mobileUser.openId.email,
            };
            const managedOptions = {
                managedAzureIdentityLink: {
                    tenantId,
                    organizationUuid: sessionUser.organizationUuid!,
                },
            };
            const configWithLinking = (enabled: boolean) => ({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    enableOidcLinking: enabled,
                    enableOidcToEmailLinking: false,
                },
            });

            test.each([null, sessionUser.organizationUuid!])(
                'links the same-tenant web identity with linking off and organisation %s',
                async (organizationUuid) => {
                    vi.mocked(
                        openIdIdentityModel.findIdentitiesByEmail,
                    ).mockResolvedValueOnce([webIdentity]);
                    const service = createUserService(configWithLinking(false));

                    await expect(
                        service.loginWithOpenId(
                            mobileUser,
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            {
                                managedAzureIdentityLink: {
                                    tenantId,
                                    organizationUuid,
                                },
                            },
                        ),
                    ).resolves.toEqual(sessionUser);

                    expect(
                        vi.mocked(openIdIdentityModel.findIdentitiesByEmail),
                    ).toHaveBeenCalledWith(mobileUser.openId.email);
                    expect(
                        vi.mocked(openIdIdentityModel.createIdentity),
                    ).toHaveBeenCalledExactlyOnceWith(
                        expect.objectContaining({
                            userId: sessionUser.userId,
                            issuer,
                            issuerType: OpenIdIdentityIssuerType.AZUREAD,
                            subject: 'mobile-object-id',
                            email: mobileUser.openId.email,
                        }),
                    );
                    expect(
                        vi.mocked(userModel.createUser),
                    ).not.toHaveBeenCalled();
                },
            );

            test.each([
                [
                    'another tenant',
                    {
                        ...webIdentity,
                        issuer: 'https://login.microsoftonline.com/99999999-8888-7777-6666-555555555555/v2.0',
                    },
                ],
                [
                    'another provider',
                    {
                        ...webIdentity,
                        issuerType: OpenIdIdentityIssuerType.GOOGLE,
                    },
                ],
                [
                    'an issuer without a tenant',
                    {
                        ...webIdentity,
                        issuer: 'https://login.microsoftonline.com',
                    },
                ],
                [
                    'a common issuer',
                    {
                        ...webIdentity,
                        issuer: 'https://login.microsoftonline.com/common/v2.0',
                    },
                ],
                [
                    'an issuer on another host',
                    {
                        ...webIdentity,
                        issuer: `https://example.com/${tenantId}/v2.0`,
                    },
                ],
                [
                    'another email',
                    { ...webIdentity, email: 'other@example.com' },
                ],
            ])(
                'does not bypass linking for %s',
                async (_description, identity) => {
                    vi.mocked(
                        openIdIdentityModel.findIdentitiesByEmail,
                    ).mockResolvedValueOnce([identity]);
                    const service = createUserService(configWithLinking(false));

                    await expect(
                        service.loginWithOpenId(
                            mobileUser,
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            managedOptions,
                        ),
                    ).rejects.toBeInstanceOf(ForbiddenError);
                    expect(
                        vi.mocked(openIdIdentityModel.createIdentity),
                    ).not.toHaveBeenCalled();
                },
            );

            test.each([
                ['in another organisation', sessionUser.organizationUuid],
                ['without an organisation', undefined],
            ])(
                'a managed sign-in saves nothing for a user %s',
                async (_label, organizationUuid) => {
                    vi.mocked(
                        openIdIdentityModel.findIdentitiesByEmail,
                    ).mockResolvedValueOnce([webIdentity]);
                    userModel.findSessionUserByUUID.mockResolvedValueOnce({
                        ...sessionUser,
                        organizationUuid,
                    });
                    const service = createUserService(configWithLinking(true));
                    const managedSignInService = new ManagedSignInService({
                        lightdashConfig: lightdashConfigMock,
                        organizationSsoModel: {
                            findEnabledAzureAdMethodsByTenantId: async () => [
                                { organizationUuid: 'another-organisation' },
                            ],
                        } as unknown as OrganizationSsoModel,
                        managedSignInModel: {} as ManagedSignInModel,
                        getUserService: () => service,
                        verifier: {
                            verify: async () => ({
                                tid: tenantId,
                                oid: mobileUser.openId.subject,
                                email: mobileUser.openId.email,
                            }),
                        } as unknown as MicrosoftTokenVerifier,
                    });

                    await expect(
                        managedSignInService.exchangeIdToken({
                            subjectToken: 'token',
                            clientId: 'lightdash-mobile',
                        }),
                    ).rejects.toMatchObject({
                        code: ManagedSignInError.USER_NOT_ALLOWED,
                    });
                    expect(
                        openIdIdentityModel.createIdentity,
                    ).not.toHaveBeenCalled();
                },
            );

            test('does not bypass linking for a user outside the resolved organisation', async () => {
                vi.mocked(
                    openIdIdentityModel.findIdentitiesByEmail,
                ).mockResolvedValueOnce([webIdentity]);
                const service = createUserService(configWithLinking(false));

                await expect(
                    service.loginWithOpenId(
                        mobileUser,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        {
                            managedAzureIdentityLink: {
                                tenantId,
                                organizationUuid: 'another-organisation',
                            },
                        },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    vi.mocked(openIdIdentityModel.createIdentity),
                ).not.toHaveBeenCalled();
            });

            test.each([
                [
                    'another incoming provider',
                    {
                        ...mobileUser.openId,
                        issuerType: OpenIdIdentityIssuerType.GOOGLE,
                    },
                ],
                [
                    'another incoming tenant',
                    {
                        ...mobileUser.openId,
                        issuer: 'https://login.microsoftonline.com/99999999-8888-7777-6666-555555555555/v2.0',
                    },
                ],
            ])(
                'does not bypass linking for %s',
                async (_description, incomingIdentity) => {
                    vi.mocked(
                        openIdIdentityModel.findIdentitiesByEmail,
                    ).mockResolvedValueOnce([webIdentity]);
                    const service = createUserService(configWithLinking(false));

                    await expect(
                        service.loginWithOpenId(
                            { openId: incomingIdentity },
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            managedOptions,
                        ),
                    ).rejects.toBeInstanceOf(ForbiddenError);
                    expect(
                        vi.mocked(openIdIdentityModel.createIdentity),
                    ).not.toHaveBeenCalled();
                },
            );

            test('does not link an ambiguous email shared by two users', async () => {
                vi.mocked(
                    openIdIdentityModel.findIdentitiesByEmail,
                ).mockResolvedValueOnce([
                    webIdentity,
                    { ...webIdentity, userUuid: 'another-user' },
                ]);
                const service = createUserService(configWithLinking(false));

                await expect(
                    service.loginWithOpenId(
                        mobileUser,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        managedOptions,
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    vi.mocked(openIdIdentityModel.createIdentity),
                ).not.toHaveBeenCalled();
            });

            test('does not link a deactivated user', async () => {
                vi.mocked(
                    openIdIdentityModel.findIdentitiesByEmail,
                ).mockResolvedValueOnce([webIdentity]);
                vi.mocked(
                    userModel.findSessionUserByUUID,
                ).mockResolvedValueOnce({ ...sessionUser, isActive: false });
                const service = createUserService(configWithLinking(false));

                await expect(
                    service.loginWithOpenId(
                        mobileUser,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        managedOptions,
                    ),
                ).rejects.toBeInstanceOf(DeactivatedAccountError);
                expect(
                    vi.mocked(openIdIdentityModel.createIdentity),
                ).not.toHaveBeenCalled();
            });

            test('keeps browser linking disabled without the exchange option', async () => {
                vi.mocked(
                    openIdIdentityModel.findIdentitiesByEmail,
                ).mockResolvedValueOnce([webIdentity]);
                const service = createUserService(configWithLinking(false));

                await expect(
                    service.loginWithOpenId(mobileUser, undefined, undefined),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    vi.mocked(openIdIdentityModel.createIdentity),
                ).not.toHaveBeenCalled();
            });

            test.each([undefined, managedOptions])(
                'keeps enabled linking for another provider with options %j',
                async (options) => {
                    vi.mocked(
                        openIdIdentityModel.findIdentitiesByEmail,
                    ).mockResolvedValueOnce([
                        {
                            ...webIdentity,
                            issuerType: OpenIdIdentityIssuerType.GOOGLE,
                        },
                    ]);
                    const service = createUserService(configWithLinking(true));

                    await expect(
                        service.loginWithOpenId(
                            mobileUser,
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            options,
                        ),
                    ).resolves.toEqual(sessionUser);
                    expect(
                        vi.mocked(openIdIdentityModel.createIdentity),
                    ).toHaveBeenCalledExactlyOnceWith(
                        expect.objectContaining({ userId: sessionUser.userId }),
                    );
                },
            );
        });
        test('should link openid to an existing user that has the same verified email', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    enableOidcToEmailLinking: true,
                },
            });
            await service.loginWithOpenId(openIdUser, undefined, undefined);
            expect(
                openIdIdentityModel.updateIdentityByOpenId as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: sessionUser.userId,
                }),
            );
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.activateUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });
        test('links via per-org OIDC linking even when the instance env flag is off', async () => {
            // Instance env flags are off (default config); the org opts in
            // through organization_settings.
            (
                organizationSettingsModel.get as import('vitest').Mock
            ).mockResolvedValueOnce({
                oidcLinkingEnabled: true,
                oidcToEmailLinkingEnabled: false,
            });

            await userService.loginWithOpenId(openIdUser, undefined, undefined);

            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledWith(
                expect.objectContaining({ userId: sessionUser.userId }),
            );
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });
        test('links via per-org OIDC-to-email linking even when the instance env flag is off', async () => {
            // No matching OIDC identity → the OIDC-linking gate is skipped; the
            // user is matched by verified primary email and the org opts in.
            (
                openIdIdentityModel.findIdentitiesByEmail as import('vitest').Mock
            ).mockResolvedValueOnce([]);
            (
                organizationSettingsModel.get as import('vitest').Mock
            ).mockResolvedValueOnce({
                oidcLinkingEnabled: false,
                oidcToEmailLinkingEnabled: true,
            });

            await userService.loginWithOpenId(openIdUser, undefined, undefined);

            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledWith(
                expect.objectContaining({ userId: sessionUser.userId }),
            );
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });
        describe('when an account with the same email already exists and is not linked', () => {
            const unverifiedEmail = {
                email: openIdUser.openId.email,
                isVerified: false,
            };

            test('tells a pending user to activate with a one-time code or an invite', async () => {
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    unverifiedEmail,
                );

                await expect(
                    userService.loginWithOpenId(
                        openIdUser,
                        undefined,
                        undefined,
                    ),
                ).rejects.toThrowError(
                    new ForbiddenError(
                        'An account for test@test.com is waiting to be activated. Sign in with your email to get a one-time code, or ask your admin for an invite link. After that, SSO sign-in will be enabled.',
                    ),
                );

                expect(userModel.createUser).not.toHaveBeenCalled();
                expect(
                    openIdIdentityModel.createIdentity,
                ).not.toHaveBeenCalled();
            });

            test('replaces an account that never joined an organization or verified the email', async () => {
                userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce({
                    ...sessionUser,
                    // The database returns null for an org-less user here.
                    organizationUuid: null as unknown as undefined,
                });
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    unverifiedEmail,
                );
                userModel.deleteUnclaimedUser.mockResolvedValueOnce(true);

                await userService.loginWithOpenId(
                    openIdUser,
                    undefined,
                    undefined,
                );

                expect(userModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                    sessionUser.userUuid,
                );
                expect(userModel.createUser).toHaveBeenCalledOnce();
            });

            test('tells a pending user to get an invite when one-time-code login is unavailable', async () => {
                const service = createUserService({
                    ...lightdashConfigMock,
                    auth: {
                        ...lightdashConfigMock.auth,
                        disablePasswordAuthentication: true,
                    },
                });
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce(
                    unverifiedEmail,
                );

                await expect(
                    service.loginWithOpenId(openIdUser, undefined, undefined),
                ).rejects.toThrowError(
                    new ForbiddenError(
                        "An account for test@test.com already exists but hasn't been activated. Ask your admin for an invite link. After that, SSO sign-in will be enabled.",
                    ),
                );

                expect(userModel.createUser).not.toHaveBeenCalled();
                expect(
                    openIdIdentityModel.createIdentity,
                ).not.toHaveBeenCalled();
            });

            test('tells a verified user to sign in with email when linking by email is disabled', async () => {
                emailModel.getPrimaryEmailStatus.mockResolvedValueOnce({
                    email: openIdUser.openId.email,
                    isVerified: true,
                });

                await expect(
                    userService.loginWithOpenId(
                        openIdUser,
                        undefined,
                        undefined,
                    ),
                ).rejects.toThrowError(
                    new ForbiddenError(
                        'An account for test@test.com already exists. Sign in with your email, then connect this sign-in method from your account settings, or ask your admin to enable linking SSO logins by email.',
                    ),
                );

                expect(userModel.createUser).not.toHaveBeenCalled();
                expect(
                    openIdIdentityModel.createIdentity,
                ).not.toHaveBeenCalled();
            });
        });
        test('rejects a link flow when the identity belongs to another user', async () => {
            const currentUser: SessionUser = {
                ...authenticatedUser,
                userUuid: 'current-user-uuid',
            };
            (
                userModel.findSessionUserByOpenId as import('vitest').Mock
            ).mockResolvedValueOnce(sessionUser);

            await expect(
                userService.loginWithOpenId(
                    openIdUser,
                    currentUser,
                    undefined,
                    undefined,
                    undefined,
                    { isLinkFlow: true },
                ),
            ).rejects.toThrowError(
                new ForbiddenError(
                    'This Google account is already connected to another user',
                ),
            );

            expect(
                openIdIdentityModel.updateIdentityByOpenId,
            ).not.toHaveBeenCalled();
            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'login',
                    status: 'denied',
                    actor: expect.objectContaining({ uuid: 'unknown' }),
                }),
            );
        });
        test('keeps the same user in a link flow when they own the identity', async () => {
            const currentUser: SessionUser = { ...sessionUser };
            (
                userModel.findSessionUserByOpenId as import('vitest').Mock
            ).mockResolvedValueOnce(sessionUser);

            const result = await userService.loginWithOpenId(
                openIdUser,
                currentUser,
                undefined,
                undefined,
                undefined,
                { isLinkFlow: true },
            );

            expect(result).toEqual(currentUser);
            expect(
                openIdIdentityModel.updateIdentityByOpenId,
            ).toHaveBeenCalledTimes(1);
        });
        test('rejects a link flow without an authenticated user', async () => {
            await expect(
                userService.loginWithOpenId(
                    openIdUser,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { isLinkFlow: true },
                ),
            ).rejects.toThrowError(
                new AuthorizationError(
                    'You must be logged in to connect a Google account',
                ),
            );

            expect(userModel.findSessionUserByOpenId).not.toHaveBeenCalled();
        });
        test('logs in as the identity owner in a non-link flow', async () => {
            const currentUser: SessionUser = {
                ...authenticatedUser,
                userUuid: 'current-user-uuid',
            };
            (
                userModel.findSessionUserByOpenId as import('vitest').Mock
            ).mockResolvedValueOnce(sessionUser);

            const result = await userService.loginWithOpenId(
                openIdUser,
                currentUser,
                undefined,
                undefined,
                undefined,
                { isLinkFlow: false },
            );

            expect(result.userUuid).toBe(sessionUser.userUuid);
            expect(result.userUuid).not.toBe(currentUser.userUuid);
            expect(
                openIdIdentityModel.updateIdentityByOpenId,
            ).toHaveBeenCalledTimes(1);
        });
        test('should update openid', async () => {
            // Mock that identity is found for that openid
            (
                userModel.findSessionUserByOpenId as import('vitest').Mock
            ).mockImplementationOnce(async () => sessionUser);

            await userService.loginWithOpenId(openIdUser, undefined, undefined);
            expect(
                openIdIdentityModel.updateIdentityByOpenId as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
            expect(
                openIdIdentityModel.createIdentity as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.createUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                userModel.activateUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
        });

        test('allows an unverified provider email for an existing OpenID identity without trusting the email', async () => {
            (
                userModel.findSessionUserByOpenId as import('vitest').Mock
            ).mockResolvedValueOnce(sessionUser);
            const openIdUserWithUnverifiedEmail = {
                openId: {
                    ...openIdUser.openId,
                    email: 'unverified@example.com',
                },
            };

            await userService.loginWithOpenId(
                openIdUserWithUnverifiedEmail,
                undefined,
                undefined,
                undefined,
                undefined,
                { emailVerified: false },
            );

            expect(
                openIdIdentityModel.updateIdentityByOpenId,
            ).not.toHaveBeenCalled();
            expect(emailModel.verifyUserEmailIfExists).not.toHaveBeenCalled();
        });

        test('rejects an unverified provider email before linking a new OpenID identity', async () => {
            const service = createUserService({
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    enableOidcLinking: true,
                    enableOidcToEmailLinking: true,
                },
            });

            await expect(
                service.loginWithOpenId(
                    openIdUser,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { emailVerified: false },
                ),
            ).rejects.toThrowError(
                new ForbiddenError(
                    'Authentication failed: email is not verified in OpenID profile.',
                ),
            );

            expect(openIdIdentityModel.createIdentity).not.toHaveBeenCalled();
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('should emit allowed audit event on successful OpenID login', async () => {
            (
                userModel.findSessionUserByOpenId as import('vitest').Mock
            ).mockImplementationOnce(async () => sessionUser);

            await userService.loginWithOpenId(openIdUser, undefined, undefined);

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'login',
                    status: 'allowed',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                        type: 'session',
                    }),
                    resource: expect.objectContaining({ type: 'Session' }),
                }),
            );
        });

        test('should emit denied audit event when OpenID provider not allowed', async () => {
            await expect(
                userService.loginWithOpenId(
                    openIdUserWithInvalidIssuer,
                    undefined,
                    undefined,
                ),
            ).rejects.toThrow();

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'login',
                    status: 'denied',
                    actor: expect.objectContaining({ uuid: 'unknown' }),
                    resource: expect.objectContaining({ type: 'Session' }),
                }),
            );
        });
    });

    describe('Group sync organization binding', () => {
        const SSO_ORG = 'unrelated-sso-org-uuid';
        const USER_ORG = sessionUser.organizationUuid!;
        const openIdUserWithGroups: OpenIdUser = {
            openId: { ...openIdUser.openId, groups: ['admins'] },
        };
        const groupSyncConfig: LightdashConfig = {
            ...lightdashConfigMock,
            auth: { ...lightdashConfigMock.auth, enableGroupSync: true },
        };

        const addUserToGroupsIfExist = vi.fn<
            GroupsModel['addUserToGroupsIfExist']
        >(async () => ['group-uuid']);
        const getGroupWithMembers = vi.fn<GroupsModel['getGroupWithMembers']>(
            async () => ({
                uuid: 'group-uuid',
                name: 'admins',
                createdAt: new Date(),
                createdByUserUuid: null,
                updatedAt: new Date(),
                updatedByUserUuid: null,
                organizationUuid: USER_ORG,
                members: [],
                memberUuids: [],
            }),
        );
        const createGroupSyncService = (config: LightdashConfig) =>
            createUserService(config, {
                groupsModel: { addUserToGroupsIfExist, getGroupWithMembers },
            });

        const mockExistingIdentityLogin = () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(
                sessionUser,
            );
            userModel.getOrganizationsForUser.mockResolvedValueOnce([
                {
                    organizationUuid: USER_ORG,
                    organizationName: 'organizationName',
                    organizationCreatedAt: new Date(),
                },
            ]);
        };

        const mockAutoLinkLogin = () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(undefined);
            openIdIdentityModel.findIdentitiesByEmail.mockResolvedValueOnce([
                openIdIdentity,
            ]);
        };

        const mockEmailLinkLogin = () => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(undefined);
            openIdIdentityModel.findIdentitiesByEmail.mockResolvedValueOnce([]);
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                sessionUser,
            );
        };

        const mockRegistrationLogin = (createdUser: SessionUser) => {
            userModel.findSessionUserByOpenId.mockResolvedValueOnce(undefined);
            openIdIdentityModel.findIdentitiesByEmail.mockResolvedValueOnce([]);
            userModel.findSessionUserByPrimaryEmail.mockResolvedValueOnce(
                undefined,
            );
            userModel.findSessionUserByUUID.mockResolvedValueOnce(createdUser);
        };

        describe('existing identity login', () => {
            test('syncs groups when the SSO org matches the user org', async () => {
                mockExistingIdentityLogin();
                const service = createGroupSyncService(groupSyncConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ssoOrganizationUuid: USER_ORG },
                );

                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });

            test('refuses the login and does not sync groups when the SSO org differs from the user org', async () => {
                mockExistingIdentityLogin();
                const service = createGroupSyncService(groupSyncConfig);

                await expect(
                    service.loginWithOpenId(
                        openIdUserWithGroups,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        { ssoOrganizationUuid: SSO_ORG },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);

                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });

            test('syncs groups for instance-level env SSO without org provenance', async () => {
                mockExistingIdentityLogin();
                const service = createGroupSyncService(groupSyncConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                );

                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });

            test('does not sync groups when the feature flag is disabled', async () => {
                mockExistingIdentityLogin();
                const service = createGroupSyncService(lightdashConfigMock);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                );

                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });
        });

        describe('automatic identity linking', () => {
            const linkingConfig: LightdashConfig = {
                ...groupSyncConfig,
                auth: {
                    ...groupSyncConfig.auth,
                    enableOidcLinking: true,
                },
            };

            test('refuses to link or sync groups when the SSO org differs from the matched user org', async () => {
                mockAutoLinkLogin();
                const service = createGroupSyncService(linkingConfig);

                await expect(
                    service.loginWithOpenId(
                        openIdUserWithGroups,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        { ssoOrganizationUuid: SSO_ORG },
                    ),
                ).rejects.toThrow(
                    new ForbiddenError('Unable to sign in with this method.'),
                );

                expect(
                    openIdIdentityModel.createIdentity,
                ).not.toHaveBeenCalled();
                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });

            test('syncs groups when the SSO org matches the linked user org', async () => {
                mockAutoLinkLogin();
                const service = createGroupSyncService(linkingConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ssoOrganizationUuid: USER_ORG },
                );

                expect(openIdIdentityModel.createIdentity).toHaveBeenCalled();
                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });
        });

        describe('verified primary email linking', () => {
            const emailLinkingConfig: LightdashConfig = {
                ...groupSyncConfig,
                auth: {
                    ...groupSyncConfig.auth,
                    enableOidcToEmailLinking: true,
                },
            };

            test('refuses to link or sync groups when the SSO org differs from the matched user org', async () => {
                mockEmailLinkLogin();
                const service = createGroupSyncService(emailLinkingConfig);

                await expect(
                    service.loginWithOpenId(
                        openIdUserWithGroups,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        { ssoOrganizationUuid: SSO_ORG },
                    ),
                ).rejects.toThrow(
                    new ForbiddenError('Unable to sign in with this method.'),
                );

                expect(
                    openIdIdentityModel.createIdentity,
                ).not.toHaveBeenCalled();
                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });

            test('syncs groups when the SSO org matches the linked user org', async () => {
                mockEmailLinkLogin();
                const service = createGroupSyncService(emailLinkingConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ssoOrganizationUuid: USER_ORG },
                );

                expect(openIdIdentityModel.createIdentity).toHaveBeenCalled();
                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });
        });

        describe('authenticated identity linking', () => {
            test('rejects linking a sign-in method from another organization', async () => {
                const service = createGroupSyncService(groupSyncConfig);

                await expect(
                    service.loginWithOpenId(
                        openIdUserWithGroups,
                        authenticatedUser,
                        undefined,
                        undefined,
                        undefined,
                        {
                            linkIntentConfirmed: true,
                            ssoOrganizationUuid: SSO_ORG,
                        },
                    ),
                ).rejects.toThrow(
                    'This sign-in method belongs to a different organization.',
                );
                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });

            test('syncs groups when the SSO org matches the authenticated user org', async () => {
                const service = createGroupSyncService(groupSyncConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    authenticatedUser,
                    undefined,
                    undefined,
                    undefined,
                    {
                        linkIntentConfirmed: true,
                        ssoOrganizationUuid: USER_ORG,
                    },
                );

                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: authenticatedUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });
        });

        describe('registration and claim-driven organization auto-join', () => {
            const organizationlessUser: SessionUser = { ...sessionUser };
            delete organizationlessUser.organizationUuid;
            delete organizationlessUser.organizationName;
            delete organizationlessUser.organizationCreatedAt;
            delete organizationlessUser.role;

            const mockAutoJoinDomain = () => {
                organizationModel.getAllowedOrgsForDomain.mockResolvedValueOnce(
                    [organisation] as never,
                );
                vi.mocked(emailModel.getPrimaryEmailStatus).mockResolvedValue({
                    email: openIdUser.openId.email,
                    isVerified: true,
                });
                vi.mocked(
                    organizationAllowedEmailDomainsModel.getAllowedEmailDomains,
                ).mockResolvedValueOnce({
                    organizationUuid: USER_ORG,
                    emailDomains: ['test.com'],
                    role: OrganizationMemberRole.MEMBER,
                    projects: [],
                });
            };

            test('does not auto-join or sync when the allowlisted org differs from the SSO org', async () => {
                mockRegistrationLogin(organizationlessUser);
                mockAutoJoinDomain();
                const service = createGroupSyncService(groupSyncConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ssoOrganizationUuid: SSO_ORG },
                );

                expect(userModel.joinOrg).not.toHaveBeenCalled();
                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });

            test('auto-joins and syncs when the allowlisted org is the SSO org', async () => {
                mockRegistrationLogin(organizationlessUser);
                mockAutoJoinDomain();
                const service = createGroupSyncService(groupSyncConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ssoOrganizationUuid: USER_ORG },
                );

                expect(userModel.joinOrg).toHaveBeenCalledWith(
                    organizationlessUser.userUuid,
                    USER_ORG,
                    OrganizationMemberRole.MEMBER,
                    {},
                );
                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: organizationlessUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });

            test('does not sync a newly registered org member when the SSO org differs', async () => {
                mockRegistrationLogin(sessionUser);
                const service = createGroupSyncService(groupSyncConfig);

                await service.loginWithOpenId(
                    openIdUserWithGroups,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { ssoOrganizationUuid: SSO_ORG },
                );

                expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
            });
        });

        test('linkOpenIdIdentityToUser refuses a deactivated user', async () => {
            const service = createGroupSyncService(groupSyncConfig);
            vi.mocked(openIdIdentityModel.createIdentity).mockClear();

            await expect(
                service.linkOpenIdIdentityToUser(
                    { ...sessionUser, isActive: false },
                    openIdUserWithGroups,
                ),
            ).rejects.toBeInstanceOf(DeactivatedAccountError);
            expect(openIdIdentityModel.createIdentity).not.toHaveBeenCalled();
        });

        describe('linkOpenIdIdentityToUser group writes', () => {
            test.each([
                ['differs from the user org', USER_ORG],
                ['is given and the user has no org', undefined],
            ])(
                'refuses to link or sync when the SSO org %s',
                async (_label, organizationUuid) => {
                    const service = createGroupSyncService(groupSyncConfig);

                    await expect(
                        service.linkOpenIdIdentityToUser(
                            { ...sessionUser, organizationUuid },
                            openIdUserWithGroups,
                            undefined,
                            SSO_ORG,
                        ),
                    ).rejects.toThrow(
                        new ForbiddenError(
                            'Unable to sign in with this method.',
                        ),
                    );

                    expect(
                        openIdIdentityModel.createIdentity,
                    ).not.toHaveBeenCalled();
                    expect(addUserToGroupsIfExist).not.toHaveBeenCalled();
                },
            );

            test('syncs when the SSO org provenance matches the user org', async () => {
                const service = createGroupSyncService(groupSyncConfig);

                await service.linkOpenIdIdentityToUser(
                    sessionUser,
                    openIdUserWithGroups,
                    undefined,
                    USER_ORG,
                );

                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });

            test('syncs when no SSO org provenance is given (env/slack paths)', async () => {
                const service = createGroupSyncService(groupSyncConfig);

                await service.linkOpenIdIdentityToUser(
                    sessionUser,
                    openIdUserWithGroups,
                );

                expect(addUserToGroupsIfExist).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    groups: ['admins'],
                    organizationUuid: USER_ORG,
                });
            });
        });
    });

    describe('audit events for login failures', () => {
        test('should emit denied audit event when password is wrong', async () => {
            const failingUserModel = {
                ...userModel,
                getUserByPrimaryEmailAndPassword: vi.fn(async () => {
                    throw new NotFoundError('wrong password');
                }),
            };
            const service = new UserService({
                analytics: analyticsMock,
                snowflakeAgentClientResolver: {
                    resolve: vi.fn(async () => null),
                },
                lightdashConfig: lightdashConfigMock,
                inviteLinkModel: inviteLinkModel as unknown as InviteLinkModel,
                userModel: failingUserModel as unknown as UserModel,
                userOAuthGrantsModel:
                    userOAuthGrantsModel as unknown as UserOAuthGrantsModel,
                groupsModel: {} as GroupsModel,
                sessionModel: {} as SessionModel,
                emailModel: emailModel as unknown as EmailModel,
                openIdIdentityModel:
                    openIdIdentityModel as unknown as OpenIdIdentityModel,
                passwordResetLinkModel: {} as PasswordResetLinkModel,
                pendingSignupModel: {} as PendingSignupModel,
                authRateLimitModel: {} as AuthRateLimitModel,
                emailClient: emailClient as unknown as EmailClient,
                organizationMemberProfileModel:
                    {} as OrganizationMemberProfileModel,
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                personalAccessTokenModel: {} as PersonalAccessTokenModel,
                organizationAllowedEmailDomainsModel:
                    {} as OrganizationAllowedEmailDomainsModel,
                organizationSsoModel:
                    organizationSsoModel as unknown as OrganizationSsoModel,
                organizationSettingsModel: {
                    get: vi.fn(async () => ({
                        oidcLinkingEnabled: null,
                        oidcToEmailLinkingEnabled: null,
                    })),
                    update: vi.fn(),
                } as unknown as OrganizationSettingsModel,
                userWarehouseCredentialsModel:
                    {} as UserWarehouseCredentialsModel,
                warehouseAvailableTablesModel:
                    {} as WarehouseAvailableTablesModel,
                projectModel: projectModel as unknown as ProjectModel,
                featureFlagModel: {
                    get: vi.fn(async () => ({
                        id: 'leave-organization',
                        enabled: true,
                    })),
                } as unknown as FeatureFlagModel,
                userAvatarModel: {} as UserAvatarModel,
                userOnboardingModel: {} as UserOnboardingModel,
                userLearnProgressModel: {} as UserLearnProgressModel,
                rolesModel: {} as RolesModel,
                inviteRenewalAuthorization,
            });

            await expect(
                service.loginWithPassword('user@example.com', 'wrong', {
                    ip: '127.0.0.1',
                    userAgent: 'test',
                }),
            ).rejects.toThrow();

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'login',
                    status: 'denied',
                    reason: 'Email and password not recognized',
                    actor: expect.objectContaining({
                        uuid: 'unknown',
                        email: 'user@example.com',
                    }),
                    context: expect.objectContaining({
                        ip: '127.0.0.1',
                        userAgent: 'test',
                    }),
                    resource: expect.objectContaining({ type: 'Session' }),
                }),
            );
        });

        test('should emit denied audit event for unknown personal access token', async () => {
            const tokenUserModel = {
                ...userModel,
                findSessionUserByPersonalAccessToken: vi.fn(
                    async () => undefined,
                ),
            };
            const service = new UserService({
                analytics: analyticsMock,
                snowflakeAgentClientResolver: {
                    resolve: vi.fn(async () => null),
                },
                lightdashConfig: lightdashConfigMock,
                inviteLinkModel: inviteLinkModel as unknown as InviteLinkModel,
                userModel: tokenUserModel as unknown as UserModel,
                userOAuthGrantsModel:
                    userOAuthGrantsModel as unknown as UserOAuthGrantsModel,
                groupsModel: {} as GroupsModel,
                sessionModel: {} as SessionModel,
                emailModel: emailModel as unknown as EmailModel,
                openIdIdentityModel:
                    openIdIdentityModel as unknown as OpenIdIdentityModel,
                passwordResetLinkModel: {} as PasswordResetLinkModel,
                pendingSignupModel: {} as PendingSignupModel,
                authRateLimitModel: {} as AuthRateLimitModel,
                emailClient: emailClient as unknown as EmailClient,
                organizationMemberProfileModel:
                    {} as OrganizationMemberProfileModel,
                organizationModel:
                    organizationModel as unknown as OrganizationModel,
                personalAccessTokenModel: {} as PersonalAccessTokenModel,
                organizationAllowedEmailDomainsModel:
                    {} as OrganizationAllowedEmailDomainsModel,
                organizationSsoModel:
                    organizationSsoModel as unknown as OrganizationSsoModel,
                organizationSettingsModel: {
                    get: vi.fn(async () => ({
                        oidcLinkingEnabled: null,
                        oidcToEmailLinkingEnabled: null,
                    })),
                    update: vi.fn(),
                } as unknown as OrganizationSettingsModel,
                userWarehouseCredentialsModel:
                    {} as UserWarehouseCredentialsModel,
                warehouseAvailableTablesModel:
                    {} as WarehouseAvailableTablesModel,
                projectModel: projectModel as unknown as ProjectModel,
                featureFlagModel: {
                    get: vi.fn(async () => ({
                        id: 'leave-organization',
                        enabled: true,
                    })),
                } as unknown as FeatureFlagModel,
                userAvatarModel: {} as UserAvatarModel,
                userOnboardingModel: {} as UserOnboardingModel,
                userLearnProgressModel: {} as UserLearnProgressModel,
                rolesModel: {} as RolesModel,
                inviteRenewalAuthorization,
            });

            await expect(
                service.loginWithPersonalAccessToken('bad-token'),
            ).rejects.toThrow();

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'login',
                    status: 'denied',
                    resource: expect.objectContaining({
                        type: 'PersonalAccessToken',
                    }),
                }),
            );
        });
    });

    describe('createPendingUserAndInviteLink', () => {
        test.each([
            'restricted',
            'unrestricted',
            'off',
            'pat',
            'session',
        ] as const)(
            'handles %s invite role grants before persistence',
            async (mode) => {
                const policy = vi
                    .spyOn(AgentCapabilityPolicyModel.prototype, 'get')
                    .mockResolvedValue({
                        allowedGroupUuids: null,
                        version: 1,
                        allowedCapabilities:
                            mode === 'unrestricted'
                                ? null
                                : Object.values(AgentCapability),
                    });
                const actor = { ...sessionUser };
                if (mode !== 'pat' && mode !== 'session')
                    actor.ability = limitAbility(actor.ability, {
                        credential: 'oauth',
                        mode: 'enforce',
                        scopes: ['read', 'write'],
                        clientId: 'agent',
                        getRequest: () => ({
                            method: 'POST',
                            routeTemplate: null,
                        }),
                    });
                const service = createUserService(lightdashConfigMock, {
                    featureFlagModel: {
                        get: vi
                            .fn()
                            .mockResolvedValue({ enabled: mode !== 'off' }),
                    },
                });
                try {
                    const result = service.createPendingUserAndInviteLink(
                        actor,
                        inviteUser,
                    );
                    if (mode === 'restricted') {
                        await expect(result).rejects.toMatchObject({
                            refusal: { reason: 'agent_capability_denied' },
                        });
                        expect(
                            userModel.createPendingUser,
                        ).not.toHaveBeenCalled();
                        expect(userModel.joinOrg).not.toHaveBeenCalled();
                        expect(
                            organizationMemberProfileModel.updateOrganizationMember,
                        ).not.toHaveBeenCalled();
                        expect(inviteLinkModel.upsert).not.toHaveBeenCalled();
                    } else {
                        await expect(result).resolves.toEqual(inviteLink);
                        expect(
                            userModel.createPendingUser,
                        ).toHaveBeenCalledOnce();
                    }
                } finally {
                    policy.mockRestore();
                }
            },
        );

        test.each([
            'pending member',
            'pending setup',
            'existing without org',
        ] as const)(
            'refuses managed OAuth invitations for %s',
            async (kind) => {
                const policy = vi
                    .spyOn(AgentCapabilityPolicyModel.prototype, 'get')
                    .mockResolvedValue({
                        allowedGroupUuids: null,
                        version: 1,
                        allowedCapabilities: Object.values(AgentCapability),
                    });
                const originalFind =
                    userModel.findUserByEmail.getMockImplementation();
                userModel.findUserByEmail.mockResolvedValue({
                    ...newUser,
                    isPending: true,
                    organizationUuid:
                        kind === 'existing without org'
                            ? undefined
                            : sessionUser.organizationUuid,
                });
                const actor = {
                    ...sessionUser,
                    ability: limitAbility(sessionUser.ability, {
                        credential: 'oauth',
                        mode: 'enforce',
                        scopes: ['read', 'write'],
                        clientId: 'agent',
                        getRequest: () => ({
                            method: 'POST',
                            routeTemplate: null,
                        }),
                    }),
                };
                try {
                    await expect(
                        userService.createPendingUserAndInviteLink(actor, {
                            ...inviteUser,
                            purpose:
                                kind === 'pending setup'
                                    ? InviteLinkPurpose.Setup
                                    : InviteLinkPurpose.Member,
                        }),
                    ).rejects.toMatchObject({
                        refusal: { reason: 'agent_capability_denied' },
                    });
                    expect(userModel.createPendingUser).not.toHaveBeenCalled();
                    expect(userModel.joinOrg).not.toHaveBeenCalled();
                    expect(
                        organizationMemberProfileModel.updateOrganizationMember,
                    ).not.toHaveBeenCalled();
                    expect(inviteLinkModel.upsert).not.toHaveBeenCalled();
                } finally {
                    policy.mockRestore();
                    userModel.findUserByEmail.mockImplementation(originalFind!);
                }
            },
        );

        test('should create user and send invite when email is not found', async () => {
            expect(
                await userService.createPendingUserAndInviteLink(
                    sessionUser,
                    inviteUser,
                ),
            ).toEqual(inviteLink);
            expect(vi.mocked(userModel.createPendingUser)).toHaveBeenCalledWith(
                sessionUser.organizationUuid,
                {
                    email: inviteUser.email,
                    firstName: '',
                    lastName: '',
                    role: OrganizationMemberRole.MEMBER,
                },
                true,
                false,
            );
            expect(
                inviteLinkModel.upsert as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
        });
        test('should replace, not join, an org-less user with an unverified email', async () => {
            const preRegisteredUuid = 'pre-registered-user-uuid';
            userModel.findUserByEmail.mockResolvedValueOnce({
                ...newUser,
                userUuid: preRegisteredUuid,
                organizationUuid: undefined,
            });
            userModel.deleteUnclaimedUser.mockResolvedValueOnce(true);

            await userService.createPendingUserAndInviteLink(
                { ...sessionUser, requestContext: { ip: '203.0.113.7' } },
                inviteUser,
            );

            expect(auditLogSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'user_created',
                    actor: expect.objectContaining({
                        uuid: sessionUser.userUuid,
                    }),
                    context: expect.objectContaining({ ip: '203.0.113.7' }),
                    resource: expect.objectContaining({
                        metadata: {
                            email: inviteUser.email.toLowerCase(),
                            basis: 'invite',
                            userUuid: newUser.userUuid,
                        },
                    }),
                }),
            );
            expect(userModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                preRegisteredUuid,
            );
            expect(userModel.joinOrg).not.toHaveBeenCalled();
            expect(userModel.createPendingUser).toHaveBeenCalledOnce();
            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenCalledWith(
                expect.any(String),
                expect.any(Date),
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
        });
        test('should join an org-less user with a verified email', async () => {
            const verifiedUuid = 'verified-user-uuid';
            userModel.findUserByEmail.mockResolvedValueOnce({
                ...newUser,
                userUuid: verifiedUuid,
                organizationUuid: undefined,
            });

            await userService.createPendingUserAndInviteLink(
                sessionUser,
                inviteUser,
            );

            expect(userModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                verifiedUuid,
            );
            expect(userModel.createPendingUser).not.toHaveBeenCalled();
            expect(userModel.joinOrg).toHaveBeenCalledWith(
                verifiedUuid,
                sessionUser.organizationUuid,
                OrganizationMemberRole.MEMBER,
                undefined,
            );
        });
        test('should default the purpose to member', async () => {
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
            await userService.createPendingUserAndInviteLink(sessionUser, {
                ...inviteUser,
                expiresAt,
            });

            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenCalledWith(
                expect.any(String),
                expiresAt,
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
        });
        test('should cap invite expiry at the organization setting', async () => {
            const now = new Date('2026-08-11T12:00:00.000Z');
            const dateNowSpy = vi
                .spyOn(Date, 'now')
                .mockReturnValue(now.getTime());
            vi.mocked(organizationSettingsModel.get).mockResolvedValueOnce({
                inviteLinkExpirationDays: 7,
            });

            await userService.createPendingUserAndInviteLink(sessionUser, {
                ...inviteUser,
                expiresAt: new Date('2099-01-01T00:00:00.000Z'),
            });

            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenCalledWith(
                expect.any(String),
                new Date('2026-08-18T12:00:00.000Z'),
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
            dateNowSpy.mockRestore();
        });
        test('should replace a past invite expiry with the default three days', async () => {
            const now = new Date('2026-08-11T12:00:00.000Z');
            const dateNowSpy = vi
                .spyOn(Date, 'now')
                .mockReturnValue(now.getTime());

            await userService.createPendingUserAndInviteLink(sessionUser, {
                ...inviteUser,
                expiresAt: new Date('2026-08-10T12:00:00.000Z'),
            });

            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenCalledWith(
                expect.any(String),
                new Date('2026-08-14T12:00:00.000Z'),
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
            dateNowSpy.mockRestore();
        });
        test('should preserve an invite expiry shorter than three days', async () => {
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

            await userService.createPendingUserAndInviteLink(sessionUser, {
                ...inviteUser,
                expiresAt,
            });

            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenCalledWith(
                expect.any(String),
                expiresAt,
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
        });
        test('should use a changed organization setting for subsequent links only', async () => {
            const now = new Date('2026-08-11T12:00:00.000Z');
            const dateNowSpy = vi
                .spyOn(Date, 'now')
                .mockReturnValue(now.getTime());
            vi.mocked(organizationSettingsModel.get)
                .mockResolvedValueOnce({ inviteLinkExpirationDays: 3 })
                .mockResolvedValueOnce({ inviteLinkExpirationDays: 7 });

            await userService.createPendingUserAndInviteLink(sessionUser, {
                ...inviteUser,
                expiresAt: undefined,
            });
            await userService.createPendingUserAndInviteLink(sessionUser, {
                ...inviteUser,
                expiresAt: undefined,
            });

            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenNthCalledWith(
                1,
                expect.any(String),
                new Date('2026-08-14T12:00:00.000Z'),
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenNthCalledWith(
                2,
                expect.any(String),
                new Date('2026-08-18T12:00:00.000Z'),
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Member,
                sessionUser.userUuid,
            );
            dateNowSpy.mockRestore();
        });
        test('should force setup invites to use the admin role', async () => {
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
            const adminUser = {
                ...sessionUser,
                ability: defineUserAbility(
                    {
                        userUuid: sessionUser.userUuid,
                        role: OrganizationMemberRole.ADMIN,
                        organizationUuid: sessionUser.organizationUuid,
                        roleUuid: undefined,
                    },
                    [],
                ),
            };
            const setupInviteLink = {
                ...inviteLink,
                purpose: InviteLinkPurpose.Setup,
            };
            vi.mocked(inviteLinkModel.upsert).mockResolvedValueOnce(
                setupInviteLink,
            );

            await userService.createPendingUserAndInviteLink(adminUser, {
                ...inviteUser,
                expiresAt,
                role: OrganizationMemberRole.MEMBER,
                purpose: InviteLinkPurpose.Setup,
            });

            expect(vi.mocked(userModel.createPendingUser)).toHaveBeenCalledWith(
                sessionUser.organizationUuid,
                {
                    email: inviteUser.email,
                    firstName: '',
                    lastName: '',
                    role: OrganizationMemberRole.ADMIN,
                },
                true,
                false,
            );
            expect(vi.mocked(inviteLinkModel.upsert)).toHaveBeenCalledWith(
                expect.any(String),
                expiresAt,
                sessionUser.organizationUuid,
                newUser.userUuid,
                InviteLinkPurpose.Setup,
                sessionUser.userUuid,
            );
            expect(vi.mocked(emailClient.sendInviteEmail)).toHaveBeenCalledWith(
                adminUser,
                setupInviteLink,
            );
        });
        test('should reject setup invites when the caller cannot grant roles', async () => {
            await expect(
                userService.createPendingUserAndInviteLink(sessionUser, {
                    ...inviteUser,
                    purpose: InviteLinkPurpose.Setup,
                }),
            ).rejects.toThrowError(
                new ForbiddenError(
                    'A setup invite requires permission to grant the admin role',
                ),
            );

            expect(
                vi.mocked(userModel.createPendingUser),
            ).not.toHaveBeenCalled();
            expect(vi.mocked(inviteLinkModel.upsert)).not.toHaveBeenCalled();
        });

        describe('delegation ceiling', () => {
            // Manages members and invites, but its own scopes stop at
            // organization member level — so it may invite a member and must
            // not mint an admin.
            const limitedManagerRole = {
                roleUuid: 'limited-org-manager-role',
                organizationUuid: sessionUser.organizationUuid,
                level: 'organization',
                scopes: [
                    'manage:OrganizationMemberProfile',
                    'manage:InviteLink',
                    ...getOrganizationSystemRoleScopes(
                        OrganizationMemberRole.MEMBER,
                    ),
                ],
            };

            const patConfig = (enabled: boolean) => ({
                enabled,
                allowedOrgRoles: Object.values(OrganizationMemberRole),
                maxExpirationTimeInDays: undefined,
            });

            // Built the way production builds it: from the role's scopes, so
            // the PAT scope is granted by config rather than by the role.
            const limitedManagerUser = (patEnabled: boolean): SessionUser => ({
                ...sessionUser,
                role: OrganizationMemberRole.MEMBER,
                roleUuid: limitedManagerRole.roleUuid,
                ability: getUserAbilityBuilder({
                    user: {
                        userUuid: sessionUser.userUuid,
                        role: OrganizationMemberRole.MEMBER,
                        organizationUuid: sessionUser.organizationUuid,
                        roleUuid: limitedManagerRole.roleUuid,
                    },
                    projectProfiles: [],
                    permissionsConfig: { pat: patConfig(patEnabled) },
                    customRoleScopes: {
                        [limitedManagerRole.roleUuid]:
                            limitedManagerRole.scopes,
                    },
                    customRolesEnabled: true,
                }).builder.build(),
            });

            const buildLimitedManagerService = (
                patEnabled: boolean = false,
                patScopeAuthoritative: boolean = false,
            ) =>
                createUserService(
                    {
                        ...lightdashConfigMock,
                        auth: {
                            ...lightdashConfigMock.auth,
                            pat: patConfig(patEnabled),
                        },
                    },
                    {
                        rolesModel: {
                            getRoleWithScopesByUuid: vi
                                .fn()
                                .mockResolvedValue(limitedManagerRole),
                        } as unknown as RolesModel,
                        featureFlagModel: {
                            get: vi.fn<FeatureFlagModel['get']>(
                                async ({ featureFlagId }) => ({
                                    id: featureFlagId,
                                    enabled:
                                        featureFlagId ===
                                        CommercialFeatureFlags.PatScopeAuthoritative
                                            ? patScopeAuthoritative
                                            : true,
                                }),
                            ),
                        },
                    },
                );

            test('rejects an invite whose role exceeds the caller permissions', async () => {
                await expect(
                    buildLimitedManagerService().createPendingUserAndInviteLink(
                        limitedManagerUser(false),
                        {
                            ...inviteUser,
                            role: OrganizationMemberRole.ADMIN,
                        },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).not.toHaveBeenCalled();
                expect(vi.mocked(userModel.joinOrg)).not.toHaveBeenCalled();
                expect(
                    vi.mocked(inviteLinkModel.upsert),
                ).not.toHaveBeenCalled();
            });

            test('rejects a setup invite from a caller that is not admin-equivalent', async () => {
                await expect(
                    buildLimitedManagerService().createPendingUserAndInviteLink(
                        limitedManagerUser(false),
                        {
                            ...inviteUser,
                            purpose: InviteLinkPurpose.Setup,
                        },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).not.toHaveBeenCalled();
                expect(
                    vi.mocked(inviteLinkModel.upsert),
                ).not.toHaveBeenCalled();
            });

            test('allows an invite the caller permissions already cover', async () => {
                await buildLimitedManagerService().createPendingUserAndInviteLink(
                    limitedManagerUser(false),
                    { ...inviteUser, role: OrganizationMemberRole.MEMBER },
                );

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).toHaveBeenCalledWith(
                    sessionUser.organizationUuid,
                    {
                        email: inviteUser.email,
                        firstName: '',
                        lastName: '',
                        role: OrganizationMemberRole.MEMBER,
                    },
                    true,
                    false,
                );
            });

            // The invited role carries manage:PersonalAccessToken from the PAT
            // config, and so does the caller — a custom role never lists that
            // scope, so comparing against its stored scopes alone would deny
            // every invite.
            test('allows a covered invite when personal access tokens are enabled', async () => {
                await buildLimitedManagerService(
                    true,
                ).createPendingUserAndInviteLink(limitedManagerUser(true), {
                    ...inviteUser,
                    role: OrganizationMemberRole.MEMBER,
                });

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).toHaveBeenCalledWith(
                    sessionUser.organizationUuid,
                    {
                        email: inviteUser.email,
                        firstName: '',
                        lastName: '',
                        role: OrganizationMemberRole.MEMBER,
                    },
                    true,
                    false,
                );
            });

            // getRoleWithScopesByUuid is left unstubbed here: a system-role
            // caller must be measured from its own role, without a custom-role lookup.
            test('allows an organization admin to invite an admin', async () => {
                const adminUser = {
                    ...sessionUser,
                    ability: defineUserAbility(
                        {
                            userUuid: sessionUser.userUuid,
                            role: OrganizationMemberRole.ADMIN,
                            organizationUuid: sessionUser.organizationUuid,
                            roleUuid: undefined,
                        },
                        [],
                    ),
                };

                await createUserService(
                    lightdashConfigMock,
                ).createPendingUserAndInviteLink(adminUser, {
                    ...inviteUser,
                    role: OrganizationMemberRole.ADMIN,
                });

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).toHaveBeenCalledWith(
                    sessionUser.organizationUuid,
                    {
                        email: inviteUser.email,
                        firstName: '',
                        lastName: '',
                        role: OrganizationMemberRole.ADMIN,
                    },
                    true,
                    false,
                );
            });

            test('still rejects an admin invite when personal access tokens are enabled', async () => {
                await expect(
                    buildLimitedManagerService(
                        true,
                    ).createPendingUserAndInviteLink(limitedManagerUser(true), {
                        ...inviteUser,
                        role: OrganizationMemberRole.ADMIN,
                    }),
                ).rejects.toBeInstanceOf(ForbiddenError);

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).not.toHaveBeenCalled();
                expect(
                    vi.mocked(inviteLinkModel.upsert),
                ).not.toHaveBeenCalled();
            });

            // A caller whose own ability denies tokens must still be blocked
            // from an invite that would carry token access from config. This
            // ceiling never relaxes: config-derived token access is still
            // self-escalation via an invited system role (#26771).
            test('flag off: rejects an invite that would carry token access from config when the caller lacks it', async () => {
                await expect(
                    buildLimitedManagerService(
                        true,
                    ).createPendingUserAndInviteLink(
                        limitedManagerUser(false),
                        { ...inviteUser, role: OrganizationMemberRole.MEMBER },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).not.toHaveBeenCalled();
            });

            test('flag on: still rejects the same invite — the ceiling does not relax', async () => {
                await expect(
                    buildLimitedManagerService(
                        true,
                        true,
                    ).createPendingUserAndInviteLink(
                        limitedManagerUser(false),
                        { ...inviteUser, role: OrganizationMemberRole.MEMBER },
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);

                expect(
                    vi.mocked(userModel.createPendingUser),
                ).not.toHaveBeenCalled();
            });
        });

        test('should send invite when email belongs to user without org', async () => {
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockImplementationOnce(async () => userWithoutOrg);
            expect(
                await userService.createPendingUserAndInviteLink(
                    sessionUser,
                    inviteUser,
                ),
            ).toEqual(inviteLink);
            expect(
                userModel.joinOrg as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
            expect(
                userModel.createPendingUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                inviteLinkModel.upsert as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
        });
        test('should send invite when email belongs to inactive user in same org', async () => {
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockImplementationOnce(async () => ({
                ...userWithoutOrg,
                isPending: true,
                organizationUuid: sessionUser.organizationUuid,
            }));
            await userService.createPendingUserAndInviteLink(
                sessionUser,
                inviteUser,
            );
            expect(
                inviteRenewalAuthorization.assertCanRenew,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    recipientUuid: userWithoutOrg.userUuid,
                    organizationUuid: sessionUser.organizationUuid,
                }),
            );
            expect(
                organizationMemberProfileModel.updateOrganizationMember,
            ).not.toHaveBeenCalled();
            expect(
                userModel.createPendingUser as import('vitest').Mock,
            ).toHaveBeenCalledTimes(0);
            expect(
                inviteLinkModel.upsert as import('vitest').Mock,
            ).toHaveBeenCalledTimes(1);
        });
        test('keeps the existing invitation when renewal is denied', async () => {
            userModel.findUserByEmail.mockResolvedValueOnce({
                ...userWithoutOrg,
                isPending: true,
                organizationUuid: sessionUser.organizationUuid,
            });
            inviteRenewalAuthorization.assertCanRenew.mockRejectedValueOnce(
                new ForbiddenError(),
            );

            await expect(
                userService.createPendingUserAndInviteLink(
                    sessionUser,
                    inviteUser,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(inviteLinkModel.upsert).not.toHaveBeenCalled();
            expect(emailClient.sendInviteEmail).not.toHaveBeenCalled();
            expect(
                organizationMemberProfileModel.updateOrganizationMember,
            ).not.toHaveBeenCalled();
        });
        test('should throw error when email belongs to user in different org', async () => {
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockImplementationOnce(async () => ({
                ...userWithoutOrg,
                organizationUuid: 'anotherOrg',
            }));
            await expect(
                userService.createPendingUserAndInviteLink(
                    sessionUser,
                    inviteUser,
                ),
            ).rejects.toThrowError(
                'Email is already used by a user in another organization. Ask them to leave their organisation before inviting them.',
            );
        });
        test('should throw error when email belongs to an active user in same org', async () => {
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockImplementationOnce(async () => ({
                ...userWithoutOrg,
                isActive: true,
                organizationUuid: sessionUser.organizationUuid,
            }));
            await expect(
                userService.createPendingUserAndInviteLink(
                    sessionUser,
                    inviteUser,
                ),
            ).rejects.toThrowError(
                'Email is already used by a user in your organization',
            );
        });
    });

    describe('ensureDefaultUserSpaces', () => {
        const projectUuid = 'project-uuid';
        const organizationUuid = 'organizationUuid';

        const projectWithDefaultSpaces = {
            projectId: 1,
            projectUuid,
            parentSpaceUuid: 'parent-space-uuid',
            parentPath: 'default_user_spaces',
        };

        const makeSessionUser = (
            overrides: Partial<SessionUser> & {
                orgRole?: OrganizationMemberRole;
                projectRole?: ProjectMemberRole;
            } = {},
        ): SessionUser => {
            const {
                orgRole = OrganizationMemberRole.EDITOR,
                projectRole,
                ...rest
            } = overrides;
            const userUuid = rest.userUuid ?? 'test-user-uuid';
            return {
                ...sessionUser,
                userUuid,
                userId: rest.userId ?? 42,
                firstName: rest.firstName ?? 'Test',
                lastName: rest.lastName ?? 'User',
                organizationUuid,
                role: orgRole,
                ability: defineUserAbility(
                    {
                        userUuid,
                        role: orgRole,
                        organizationUuid,
                    },
                    projectRole
                        ? [
                              {
                                  projectUuid,
                                  role: projectRole,
                                  userUuid,
                                  roleUuid: undefined,
                              },
                          ]
                        : [],
                ),
                ...rest,
            };
        };

        const callOnLogin = async (service: UserService, user: SessionUser) => {
            (
                userModel.getSessionUserFromCacheOrDB as import('vitest').Mock
            ).mockResolvedValueOnce({
                sessionUser: user,
                cacheHit: false,
            });
            await service.onLogin({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            });
        };

        test('should return early when user has no organization', async () => {
            const service = createUserService(lightdashConfigMock);

            await service.onLogin({
                userUuid: 'test-user-uuid',
                organizationUuid: undefined,
            });

            expect(
                userModel.getSessionUserFromCacheOrDB,
            ).not.toHaveBeenCalled();
            expect(
                projectModel.getProjectsWithDefaultUserSpaces,
            ).not.toHaveBeenCalled();
        });

        test('should return early when no projects have the feature enabled', async () => {
            const service = createUserService(lightdashConfigMock);

            (
                projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
            ).mockResolvedValueOnce([]);

            await callOnLogin(service, makeSessionUser());

            expect(projectModel.ensureDefaultUserSpace).not.toHaveBeenCalled();
        });

        test('should restore a missing parent folder before creating spaces', async () => {
            const service = createUserService(lightdashConfigMock);

            (
                projectModel.restoreMissingDefaultUserSpacesParents as import('vitest').Mock
            ).mockResolvedValueOnce([projectWithDefaultSpaces.projectUuid]);
            (
                projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
            ).mockResolvedValueOnce([projectWithDefaultSpaces]);

            await callOnLogin(service, makeSessionUser());

            expect(
                (
                    projectModel.restoreMissingDefaultUserSpacesParents as import('vitest').Mock
                ).mock.invocationCallOrder[0],
            ).toBeLessThan(
                (
                    projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
                ).mock.invocationCallOrder[0],
            );
            expect(projectModel.ensureDefaultUserSpace).toHaveBeenCalledTimes(
                1,
            );
        });

        test('should create space for interactive viewer', async () => {
            const service = createUserService(lightdashConfigMock);

            (
                projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
            ).mockResolvedValueOnce([projectWithDefaultSpaces]);

            const interactiveViewer = makeSessionUser({
                projectRole: ProjectMemberRole.INTERACTIVE_VIEWER,
            });

            await callOnLogin(service, interactiveViewer);

            expect(projectModel.ensureDefaultUserSpace).toHaveBeenCalledTimes(
                1,
            );
            expect(projectModel.ensureDefaultUserSpace).toHaveBeenCalledWith(
                projectWithDefaultSpaces.projectId,
                projectWithDefaultSpaces.parentSpaceUuid,
                projectWithDefaultSpaces.parentPath,
                {
                    userId: interactiveViewer.userId,
                    userUuid: interactiveViewer.userUuid,
                    firstName: interactiveViewer.firstName,
                    lastName: interactiveViewer.lastName,
                },
            );
        });

        test('should create space via ensureDefaultUserSpacesForUser (provisioning entry point)', async () => {
            const service = createUserService(lightdashConfigMock);

            (
                projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
            ).mockResolvedValueOnce([projectWithDefaultSpaces]);

            const editor = makeSessionUser({
                orgRole: OrganizationMemberRole.EDITOR,
            });
            (
                userModel.getSessionUserFromCacheOrDB as import('vitest').Mock
            ).mockResolvedValueOnce({
                sessionUser: editor,
                cacheHit: false,
            });

            await service.ensureDefaultUserSpacesForUser({
                userUuid: editor.userUuid,
                organizationUuid,
            });

            expect(projectModel.ensureDefaultUserSpace).toHaveBeenCalledTimes(
                1,
            );
        });

        test('should backfill spaces for active members only', async () => {
            const service = createUserService(lightdashConfigMock);

            organizationMemberProfileModel.getAllOrganizationMembers.mockResolvedValueOnce(
                [
                    { userUuid: 'active-1', isActive: true },
                    { userUuid: 'inactive-1', isActive: false },
                    { userUuid: 'active-2', isActive: true },
                ] as OrganizationMemberProfile[],
            );
            const ensureSpy = vi
                .spyOn(service, 'ensureDefaultUserSpacesForUser')
                .mockResolvedValue(undefined);

            const result =
                await service.ensureDefaultUserSpacesForOrganizationMembers(
                    organizationUuid,
                );

            expect(ensureSpy).toHaveBeenCalledTimes(2);
            expect(ensureSpy).toHaveBeenCalledWith({
                userUuid: 'active-1',
                organizationUuid,
            });
            expect(ensureSpy).toHaveBeenCalledWith({
                userUuid: 'active-2',
                organizationUuid,
            });
            expect(result).toEqual({ processedMembers: 2, failedMembers: 0 });
        });

        test('should continue backfill when one member fails', async () => {
            const service = createUserService(lightdashConfigMock);

            organizationMemberProfileModel.getAllOrganizationMembers.mockResolvedValueOnce(
                [
                    { userUuid: 'active-1', isActive: true },
                    { userUuid: 'active-2', isActive: true },
                ] as OrganizationMemberProfile[],
            );
            const ensureSpy = vi
                .spyOn(service, 'ensureDefaultUserSpacesForUser')
                .mockRejectedValueOnce(new Error('boom'))
                .mockResolvedValue(undefined);

            const result =
                await service.ensureDefaultUserSpacesForOrganizationMembers(
                    organizationUuid,
                );

            expect(ensureSpy).toHaveBeenCalledTimes(2);
            expect(result).toEqual({ processedMembers: 2, failedMembers: 1 });
        });

        test('should skip space creation for viewer (no manage:SavedChart ability)', async () => {
            const service = createUserService(lightdashConfigMock);

            (
                projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
            ).mockResolvedValueOnce([projectWithDefaultSpaces]);

            const viewer = makeSessionUser({
                orgRole: OrganizationMemberRole.VIEWER,
                projectRole: ProjectMemberRole.VIEWER,
            });

            await callOnLogin(service, viewer);

            expect(projectModel.ensureDefaultUserSpace).not.toHaveBeenCalled();
        });

        test('should create spaces across multiple projects', async () => {
            const service = createUserService(lightdashConfigMock);

            const secondProject = {
                projectId: 2,
                projectUuid: 'project-uuid-2',
                parentSpaceUuid: 'parent-space-uuid-2',
                parentPath: 'default_user_spaces_2',
            };

            (
                projectModel.getProjectsWithDefaultUserSpaces as import('vitest').Mock
            ).mockResolvedValueOnce([projectWithDefaultSpaces, secondProject]);

            const editor = makeSessionUser({
                orgRole: OrganizationMemberRole.EDITOR,
            });

            await callOnLogin(service, editor);

            expect(projectModel.ensureDefaultUserSpace).toHaveBeenCalledTimes(
                2,
            );
        });
    });

    const createSnowflakeCredentialsModel = () => ({
        getAllByUserUuid: vi.fn().mockResolvedValue([
            {
                uuid: 'password-credentials-uuid',
                name: 'Default',
                credentials: {
                    type: WarehouseTypes.SNOWFLAKE,
                    user: 'snowflake-user',
                    authenticationType: SnowflakeAuthenticationType.PASSWORD,
                },
                project: null,
            },
            {
                uuid: 'sso-credentials-uuid',
                name: 'My Snowflake login',
                credentials: {
                    type: WarehouseTypes.SNOWFLAKE,
                    authenticationType: SnowflakeAuthenticationType.SSO,
                },
                project: null,
            },
        ]),
        update: vi.fn().mockResolvedValue('sso-credentials-uuid'),
        getByUuid: vi.fn().mockResolvedValue({ uuid: 'sso-credentials-uuid' }),
        create: vi.fn(),
    });

    describe('createSnowflakeWarehouseCredentials', () => {
        it('updates only an existing Snowflake SSO credential', async () => {
            const credentialsModel = createSnowflakeCredentialsModel();
            const service = createUserService(lightdashConfigMock, {
                userWarehouseCredentialsModel:
                    credentialsModel as unknown as UserWarehouseCredentialsModel,
            });

            await service.createSnowflakeWarehouseCredentials(
                sessionUser,
                'new-refresh-token',
            );

            expect(credentialsModel.update).toHaveBeenCalledWith(
                sessionUser.userUuid,
                'sso-credentials-uuid',
                expect.objectContaining({
                    credentials: expect.objectContaining({
                        authenticationType: SnowflakeAuthenticationType.SSO,
                        refreshToken: 'new-refresh-token',
                    }),
                }),
                { strictPersonalOverlay: true },
            );
            expect(credentialsModel.create).not.toHaveBeenCalled();
        });

        it('keeps the name the user gave the existing credential', async () => {
            const credentialsModel = createSnowflakeCredentialsModel();
            const service = createUserService(lightdashConfigMock, {
                userWarehouseCredentialsModel:
                    credentialsModel as unknown as UserWarehouseCredentialsModel,
            });

            await service.createSnowflakeWarehouseCredentials(
                sessionUser,
                'new-refresh-token',
            );

            expect(credentialsModel.update).toHaveBeenCalledWith(
                sessionUser.userUuid,
                'sso-credentials-uuid',
                expect.objectContaining({ name: 'My Snowflake login' }),
                { strictPersonalOverlay: true },
            );
        });

        it('refreshes the credential queries actually resolve when duplicates exist', async () => {
            const credentialsModel = createSnowflakeCredentialsModel();
            // Oldest first, matching getAllByUserUuid's ordering.
            credentialsModel.getAllByUserUuid.mockResolvedValue([
                {
                    uuid: 'stale-sso-credentials-uuid',
                    name: 'Default',
                    credentials: {
                        type: WarehouseTypes.SNOWFLAKE,
                        authenticationType: SnowflakeAuthenticationType.SSO,
                    },
                    project: null,
                },
                {
                    uuid: 'newest-sso-credentials-uuid',
                    name: 'Default',
                    credentials: {
                        type: WarehouseTypes.SNOWFLAKE,
                        authenticationType: SnowflakeAuthenticationType.SSO,
                    },
                    project: null,
                },
            ]);
            const service = createUserService(lightdashConfigMock, {
                userWarehouseCredentialsModel:
                    credentialsModel as unknown as UserWarehouseCredentialsModel,
            });

            await service.createSnowflakeWarehouseCredentials(
                sessionUser,
                'new-refresh-token',
            );

            expect(credentialsModel.update).toHaveBeenCalledWith(
                sessionUser.userUuid,
                'newest-sso-credentials-uuid',
                expect.anything(),
                { strictPersonalOverlay: true },
            );
        });

        it('rejects a callback without a refresh token instead of writing', async () => {
            const credentialsModel = createSnowflakeCredentialsModel();
            const service = createUserService(lightdashConfigMock, {
                userWarehouseCredentialsModel:
                    credentialsModel as unknown as UserWarehouseCredentialsModel,
            });

            await expect(
                service.createSnowflakeWarehouseCredentials(sessionUser, ''),
            ).rejects.toThrow(ParameterError);
            expect(credentialsModel.update).not.toHaveBeenCalled();
            expect(credentialsModel.create).not.toHaveBeenCalled();
        });
    });

    describe('loginWithPersonalAccessToken', () => {
        const patAbility = new Ability<PossibleAbilities>([
            { subject: 'PersonalAccessToken', action: ['view'] },
        ]);

        const patLookup = (overrides: AnyType = {}) => ({
            data: {
                user: {
                    ...sessionUser,
                    ability: patAbility,
                    ...overrides.user,
                },
                personalAccessToken: {
                    uuid: 'pat-uuid',
                    createdAt: new Date('2024-01-01'),
                    rotatedAt: null,
                    lastUsedAt: null,
                    expiresAt: null,
                    description: 'test token',
                    ...overrides.personalAccessToken,
                },
            },
            cacheHit: false,
            ...overrides.lookup,
        });

        const buildPatMocks = () => ({
            delete: vi.fn(async () => undefined),
            updateUsedDate: vi.fn(async () => undefined),
        });

        it('authenticates a matched token', async () => {
            const patModel = buildPatMocks();
            const service = createUserService(lightdashConfigMock, {
                personalAccessTokenModel: patModel as AnyType,
            });
            userModel.findSessionUserByPersonalAccessToken.mockResolvedValue(
                patLookup() as AnyType,
            );

            const result = await service.loginWithPersonalAccessToken('token');

            expect(result.userUuid).toEqual(sessionUser.userUuid);
            expect(result.personalAccessToken?.reference).toEqual({
                uuid: 'pat-uuid',
                rotatedAt: null,
            });
            expect(result.personalAccessToken?.description).toEqual(
                'test token',
            );
            expect(patModel.updateUsedDate).toHaveBeenCalledWith('pat-uuid');
        });

        describe('scheduled PAT downloads', () => {
            const reference = { uuid: 'pat-uuid', rotatedAt: null };
            const setup = () => {
                const token = {
                    ...patLookup().data.personalAccessToken,
                    cliOAuthPatCompat: true,
                };
                const getUserToken = vi.fn(async () => token);
                const service = createUserService(
                    {
                        ...lightdashConfigMock,
                        auth: {
                            ...lightdashConfigMock.auth,
                            pat: {
                                ...lightdashConfigMock.auth.pat,
                                enabled: true,
                            },
                        },
                    },
                    {
                        personalAccessTokenModel: {
                            getUserToken,
                        } as unknown as PersonalAccessTokenModel,
                    },
                );
                const fresh = vi
                    .spyOn(service, 'getSessionByUserUuidAndOrg')
                    .mockResolvedValue({
                        ...sessionUser,
                        ability: patAbility,
                    });
                const restore = () =>
                    service.getAccountForScheduledPatDownload(
                        sessionUser.userUuid,
                        'org-uuid',
                        reference,
                    );
                return { getUserToken, token, restore, fresh };
            };

            it('restores a current PAT for its owner and organization without its bearer', async () => {
                const { restore, getUserToken, fresh } = setup();
                expect((await restore()).authentication).toEqual({
                    type: 'pat',
                    reference,
                    source: '',
                    cliOAuthPatCompat: true,
                });
                expect(getUserToken).toHaveBeenCalledWith({
                    userUuid: sessionUser.userUuid,
                    tokenUuid: reference.uuid,
                    expectedRotation: reference.rotatedAt,
                });
                expect(fresh).toHaveBeenCalledWith(
                    sessionUser.userUuid,
                    'org-uuid',
                );
            });

            it('refuses an expired token', async () => {
                const { restore, getUserToken, token } = setup();
                getUserToken.mockResolvedValue({
                    ...token,
                    expiresAt: new Date(0),
                });
                await expect(restore()).rejects.toThrow(AuthorizationError);
            });

            it('refuses a deleted token', async () => {
                const { restore, getUserToken } = setup();
                getUserToken.mockRejectedValue(
                    new NotFoundError('Token not found'),
                );
                await expect(restore()).rejects.toThrow(NotFoundError);
            });

            it('rechecks the user can still authenticate with the token', async () => {
                const { restore, fresh } = setup();
                fresh.mockResolvedValueOnce({
                    ...sessionUser,
                    isActive: false,
                });
                await expect(restore()).rejects.toThrow(
                    DeactivatedAccountError,
                );
                fresh.mockResolvedValueOnce({
                    ...sessionUser,
                    ability: new Ability<PossibleAbilities>([]),
                });
                await expect(restore()).rejects.toThrow(ForbiddenError);
            });
        });

        it('rejects a deactivated account', async () => {
            const patModel = buildPatMocks();
            const service = createUserService(lightdashConfigMock, {
                personalAccessTokenModel: patModel as AnyType,
            });
            userModel.findSessionUserByPersonalAccessToken.mockResolvedValue(
                patLookup({ user: { isActive: false } }) as AnyType,
            );

            await expect(
                service.loginWithPersonalAccessToken('token'),
            ).rejects.toBeInstanceOf(DeactivatedAccountError);
        });

        it('rejects an unauthorized user', async () => {
            const patModel = buildPatMocks();
            const service = createUserService(lightdashConfigMock, {
                personalAccessTokenModel: patModel as AnyType,
            });
            userModel.findSessionUserByPersonalAccessToken.mockResolvedValue(
                patLookup({
                    user: { ability: new Ability<PossibleAbilities>([]) },
                }) as AnyType,
            );

            await expect(
                service.loginWithPersonalAccessToken('token'),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });

        it('deletes an expired token', async () => {
            const patModel = buildPatMocks();
            const service = createUserService(lightdashConfigMock, {
                personalAccessTokenModel: patModel as AnyType,
            });
            userModel.findSessionUserByPersonalAccessToken.mockResolvedValue(
                patLookup({
                    personalAccessToken: {
                        expiresAt: new Date(Date.now() - 1000),
                    },
                }) as AnyType,
            );

            await expect(
                service.loginWithPersonalAccessToken('token'),
            ).rejects.toBeInstanceOf(AuthorizationError);
            expect(patModel.delete).toHaveBeenCalledWith({
                userUuid: sessionUser.userUuid,
                personalAccessTokenUuid: 'pat-uuid',
            });
        });
    });
});

describe('UserService learn progress (CS-186)', () => {
    const account = {
        user: { userUuid: 'user-1' },
    } as unknown as RegisteredAccount;
    const stored: LearnProgress = {
        completed: ['view:Dashboard'],
        started: ['view:Dashboard', 'manage:Space'],
        lastStarted: 'manage:Space',
    };
    const learnModel = {
        get: vi.fn(async () => stored),
        markStarted: vi.fn(async () => {}),
        markCompleted: vi.fn(async () => {}),
        merge: vi.fn(async () => {}),
    };
    const service = () =>
        createUserService(lightdashConfigMock, {
            userLearnProgressModel: learnModel,
        });

    beforeEach(() => {
        learnModel.get.mockClear();
        learnModel.markStarted.mockClear();
        learnModel.markCompleted.mockClear();
        learnModel.merge.mockClear();
    });

    it('reads the progress the instance holds for the caller', async () => {
        await expect(service().getLearnProgress(account)).resolves.toEqual(
            stored,
        );
        expect(learnModel.get).toHaveBeenCalledWith('user-1');
    });

    it('records progress for a developer lesson, which is a docs page and not a scope', async () => {
        await service().markLearnScopeStarted(
            account,
            'docs:semantic-layer/metrics',
        );
        expect(learnModel.markStarted).toHaveBeenCalledWith(
            'user-1',
            'docs:semantic-layer/metrics',
        );
        await service().markLearnScopeCompleted(
            account,
            'docs:semantic-layer/dimensions',
        );
        expect(learnModel.markCompleted).toHaveBeenCalledWith(
            'user-1',
            'docs:semantic-layer/dimensions',
        );
        // A docs id nobody declared is still refused.
        await expect(
            service().markLearnScopeStarted(
                account,
                'docs:semantic-layer/nope',
            ),
        ).rejects.toThrow('Unknown Learn scope');
        await service().mergeLearnProgress(account, {
            completed: ['docs:semantic-layer/metrics', 'docs:invented/page'],
            started: [],
            lastStarted: null,
        });
        expect(learnModel.merge).toHaveBeenCalledWith(
            'user-1',
            expect.objectContaining({
                completed: ['docs:semantic-layer/metrics'],
            }),
        );
    });

    it('records a start and a completion for a registry scope', async () => {
        await expect(
            service().markLearnScopeStarted(account, 'view:Dashboard'),
        ).resolves.toEqual(stored);
        expect(learnModel.markStarted).toHaveBeenCalledWith(
            'user-1',
            'view:Dashboard',
        );
        await service().markLearnScopeCompleted(account, 'view:Dashboard');
        expect(learnModel.markCompleted).toHaveBeenCalledWith(
            'user-1',
            'view:Dashboard',
        );
    });

    it('rejects a scope the registry does not know and stores nothing', async () => {
        await expect(
            service().markLearnScopeStarted(account, 'manage:Invented'),
        ).rejects.toThrow(ParameterError);
        await expect(
            service().markLearnScopeCompleted(account, 'manage:Invented'),
        ).rejects.toThrow(ParameterError);
        expect(learnModel.markStarted).not.toHaveBeenCalled();
        expect(learnModel.markCompleted).not.toHaveBeenCalled();
    });

    it('merges only registry scopes from a browser and drops the rest', async () => {
        await service().mergeLearnProgress(account, {
            completed: ['view:Dashboard', 'manage:Invented'],
            started: ['view:Dashboard', 'manage:Space', 'manage:Retired'],
            lastStarted: 'manage:Retired',
        });
        expect(learnModel.merge).toHaveBeenCalledWith('user-1', {
            completed: ['view:Dashboard'],
            started: ['view:Dashboard', 'manage:Space'],
            lastStarted: null,
        });
    });

    it('treats a malformed merge body as empty rather than failing', async () => {
        await service().mergeLearnProgress(account, {
            completed: 'view:Dashboard',
            started: undefined,
            lastStarted: 7,
        } as unknown as LearnProgress);
        expect(learnModel.merge).toHaveBeenCalledWith('user-1', {
            completed: [],
            started: [],
            lastStarted: null,
        });
    });
});

describe('warehouse credential agent client status', () => {
    it.each([
        [
            'old version',
            {
                organizationUuid: sessionUser.organizationUuid!,
                clientVersion: 'old',
            },
            'current',
            false,
        ],
        [
            'matching version',
            {
                organizationUuid: sessionUser.organizationUuid!,
                clientVersion: 'current',
            },
            'current',
            true,
        ],
        ['legacy environment', null, null, true],
        ['legacy organization', null, 'current', false],
        [
            'different organization',
            { organizationUuid: 'other-org', clientVersion: 'current' },
            'current',
            false,
        ],
        [
            'bound environment',
            {
                organizationUuid: sessionUser.organizationUuid!,
                clientVersion: null,
            },
            null,
            true,
        ],
    ] as const)(
        'reports whether %s is current without exposing its binding',
        async (_name, binding, version, expected) => {
            const credential = {
                uuid: 'credential',
                userUuid: sessionUser.userUuid,
                purpose: UserWarehouseCredentialPurpose.AI,
                name: 'Agent sign-in',
                createdAt: new Date(),
                updatedAt: new Date(),
                expiresAt: new Date(Date.now() + 86400000),
                project: null,
                credentials: {
                    type: WarehouseTypes.SNOWFLAKE as const,
                    user: 'agent-user',
                    authenticationType:
                        SnowflakeAuthenticationType.SSO as const,
                },
                aiClientBinding: binding,
            };
            const resolve = vi.fn(async () => ({
                ...snowflakeAgentClientMock,
                organizationUuid: sessionUser.organizationUuid!,
                clientVersion: version,
            }));
            const service = createUserService(lightdashConfigMock, {
                snowflakeAgentClientResolver: { resolve },
                userWarehouseCredentialsModel: {
                    getAllByUserUuid: vi.fn(async () => []),
                    getAiCredentialsByUserUuid: vi.fn(async () => [credential]),
                },
            });
            const [result] = await service.getWarehouseCredentials(sessionUser);
            expect(result).toMatchObject({ agentClientCurrent: expected });
            expect(result).not.toHaveProperty('aiClientBinding');
            expect(resolve).toHaveBeenCalledWith(sessionUser.organizationUuid);
            resolve.mockRejectedValueOnce(
                new Error('Unreadable client secret'),
            );
            expect(await service.getWarehouseCredentials(sessionUser)).toEqual([
                { ...result, agentClientCurrent: false },
            ]);
        },
    );
});

describe('strict personal overlay (agent-identity on)', () => {
    test('Google callback saves credentials for an org-less user with the flag off', async () => {
        const flags = { get: vi.fn() };
        const model = {
            create: vi.fn(async () => 'credential'),
            getByUuid: vi.fn(),
            deleteAllByUserAndWarehouseType: vi.fn(),
        };
        const service = createUserService(
            {
                ...lightdashConfigMock,
                auth: {
                    ...lightdashConfigMock.auth,
                    google: {
                        ...lightdashConfigMock.auth.google,
                        oauth2ClientId: 'google-client',
                        oauth2ClientSecret: 'google-secret',
                    },
                },
            },
            {
                featureFlagModel: flags,
                userWarehouseCredentialsModel: model,
            },
        );
        await service.createBigqueryWarehouseCredentials(
            { ...sessionUser, organizationUuid: undefined },
            'google-refresh',
        );
        expect(model.create).toHaveBeenCalledWith(
            sessionUser.userUuid,
            expect.objectContaining({
                credentials: expect.objectContaining({
                    type: WarehouseTypes.BIGQUERY,
                }),
            }),
            { strictPersonalOverlay: false },
            undefined,
        );
        expect(flags.get).not.toHaveBeenCalled();
    });
    test('strict BigQuery re-auth validates before deleting old credentials', async () => {
        const flags = {
            get: vi.fn<FeatureFlagModel['get']>(async ({ featureFlagId }) => ({
                id: featureFlagId,
                enabled: true,
            })),
        };
        const model = {
            create: vi.fn(async () => 'credential'),
            getByUuid: vi.fn(),
            deleteAllByUserAndWarehouseType: vi.fn(),
        };
        const config = {
            ...lightdashConfigMock,
            auth: {
                ...lightdashConfigMock.auth,
                google: {
                    ...lightdashConfigMock.auth.google,
                    oauth2ClientId: '',
                },
            },
        };
        const service = createUserService(config, {
            featureFlagModel: flags,
            userWarehouseCredentialsModel: model,
        });
        await expect(
            service.createBigqueryWarehouseCredentials(
                sessionUser,
                'google-refresh',
            ),
        ).rejects.toThrow(ParameterError);
        expect(model.deleteAllByUserAndWarehouseType).not.toHaveBeenCalled();
        expect(model.create).not.toHaveBeenCalled();
    });

    test.each([true, false])(
        'create and update resolve the saving person policy (%s)',
        async (enabled) => {
            const flags = {
                get: vi.fn<FeatureFlagModel['get']>(
                    async ({ featureFlagId }) => ({
                        id: featureFlagId,
                        enabled,
                    }),
                ),
            };
            const model = {
                create: vi.fn(async () => 'credential'),
                update: vi.fn(async () => 'credential'),
                getByUuid: vi.fn(),
            };
            const service = createUserService(lightdashConfigMock, {
                featureFlagModel: flags,
                userWarehouseCredentialsModel: model,
            });
            const data = {
                name: 'Personal',
                credentials: {
                    type: WarehouseTypes.POSTGRES as const,
                    user: 'person',
                    password: '',
                },
            };
            await service.createWarehouseCredentials(sessionUser, data);
            await service.updateWarehouseCredentials(
                sessionUser,
                'credential',
                data,
            );
            expect(model.create).toHaveBeenCalledWith(
                sessionUser.userUuid,
                data,
                { strictPersonalOverlay: enabled },
                undefined,
            );
            expect(model.update).toHaveBeenCalledWith(
                sessionUser.userUuid,
                'credential',
                data,
                { strictPersonalOverlay: enabled },
            );
            expect(flags.get).toHaveBeenCalledWith({
                featureFlagId: FeatureFlags.AgentIdentity,
                user: {
                    userUuid: sessionUser.userUuid,
                    organizationUuid: sessionUser.organizationUuid,
                },
            });
        },
    );

    test.each([true, false])(
        'SSO callbacks use the saving person policy and Databricks keeps its host (%s)',
        async (enabled) => {
            const flags = {
                get: vi.fn<FeatureFlagModel['get']>(
                    async ({ featureFlagId }) => ({
                        id: featureFlagId,
                        enabled,
                    }),
                ),
            };
            const model = {
                create: vi.fn<UserWarehouseCredentialsModel['create']>(
                    async () => 'credential',
                ),
                getByUuid: vi.fn(),
                getAllByUserUuid: vi.fn(async () => []),
                deleteAllByUserAndWarehouseType: vi.fn(),
                findDatabricksOauthU2mForHostWithSecrets: vi.fn(),
                upsertAiSnowflakeCredential: vi.fn(
                    async () => 'agent-credential',
                ),
            };
            const service = createUserService(
                {
                    ...lightdashConfigMock,
                    auth: {
                        ...lightdashConfigMock.auth,
                        google: {
                            ...lightdashConfigMock.auth.google,
                            oauth2ClientId: 'google-client',
                            oauth2ClientSecret: 'google-secret',
                        },
                    },
                },
                {
                    featureFlagModel: flags,
                    userWarehouseCredentialsModel: model,
                },
            );
            await service.createBigqueryWarehouseCredentials(
                sessionUser,
                'google-refresh',
            );
            await service.createSnowflakeWarehouseCredentials(
                sessionUser,
                'snowflake-refresh',
            );
            await service.createDatabricksWarehouseCredentials(
                sessionUser,
                'databricks-refresh',
                {
                    serverHostName: 'workspace.example.com',
                    oauthClientId: 'person-client',
                },
            );
            await service.upsertAiSnowflakeCredential(
                sessionUser,
                'agent-refresh',
                null,
                { organizationUuid: 'resource-org', clientVersion: 'version' },
            );
            expect(model.create).toHaveBeenCalledTimes(3);
            for (const call of model.create.mock.calls)
                expect(call[2]).toEqual({ strictPersonalOverlay: enabled });
            expect(model.create).toHaveBeenLastCalledWith(
                sessionUser.userUuid,
                expect.objectContaining({
                    credentials: expect.objectContaining({
                        serverHostName: 'workspace.example.com',
                        refreshToken: 'databricks-refresh',
                    }),
                }),
                { strictPersonalOverlay: enabled },
                undefined,
            );
            expect(model.upsertAiSnowflakeCredential).toHaveBeenCalledWith(
                sessionUser.userUuid,
                'agent-refresh',
                null,
                { organizationUuid: 'resource-org', clientVersion: 'version' },
                { strictPersonalOverlay: enabled },
            );
            expect(flags.get).toHaveBeenCalledWith({
                featureFlagId: FeatureFlags.AgentIdentity,
                user: {
                    organizationUuid: sessionUser.organizationUuid,
                    userUuid: sessionUser.userUuid,
                },
            });
            expect(flags.get).toHaveBeenCalledWith({
                featureFlagId: FeatureFlags.AgentIdentity,
                user: {
                    organizationUuid: 'resource-org',
                    userUuid: sessionUser.userUuid,
                },
            });
        },
    );

    afterEach(() => vi.restoreAllMocks());
    test.each([true, false])(
        'Redshift AWS SSO callback passes the resolved save policy (%s)',
        async (enabled) => {
            vi.spyOn(SSOOIDCClient.prototype, 'send').mockResolvedValue({
                accessToken: 'access-token',
            } as never);
            vi.spyOn(SSOClient.prototype, 'send').mockResolvedValue({
                roleCredentials: {
                    accessKeyId: 'person-key',
                    secretAccessKey: 'person-secret',
                    sessionToken: 'session-token',
                },
            } as never);
            const flags = {
                get: vi.fn<FeatureFlagModel['get']>(
                    async ({ featureFlagId }) => ({
                        id: featureFlagId,
                        enabled,
                    }),
                ),
            };
            const model = {
                create: vi.fn<UserWarehouseCredentialsModel['create']>(
                    async () => 'credential',
                ),
                getByUuid: vi.fn(),
            };
            const service = createUserService(lightdashConfigMock, {
                featureFlagModel: flags,
                userWarehouseCredentialsModel: model,
            });
            await service.completeRedshiftAwsSsoDeviceAuthorization(
                sessionUser,
                {
                    clientId: 'client',
                    clientSecret: 'secret',
                    deviceCode: 'code',
                    region: 'eu-west-1',
                    startUrl: 'https://sso.example.test/start',
                    expiresAt: Date.now() + 60000,
                },
                { accountId: '123456789012', roleName: 'analyst' },
            );
            expect(model.create).toHaveBeenCalledWith(
                sessionUser.userUuid,
                expect.objectContaining({
                    credentials: expect.objectContaining({
                        type: WarehouseTypes.REDSHIFT,
                        accessKeyId: 'person-key',
                        secretAccessKey: 'person-secret',
                    }),
                }),
                { strictPersonalOverlay: enabled },
                undefined,
            );
            expect(flags.get).toHaveBeenCalledWith({
                featureFlagId: FeatureFlags.AgentIdentity,
                user: {
                    organizationUuid: sessionUser.organizationUuid,
                    userUuid: sessionUser.userUuid,
                },
            });
        },
    );
});

describe('UserService.resolveSessionUser maximum session length', () => {
    const HOUR_MS = 60 * 60 * 1000;
    const noImpersonation = undefined;
    const clearImpersonation = vi.fn();
    const settingsGet = organizationSettingsModel.get as import('vitest').Mock;

    const resolve = (
        service: UserService,
        organization: string,
        loginAt?: number,
    ) =>
        service.resolveSessionUser(
            { id: sessionUser.userUuid, organization, loginAt },
            noImpersonation,
            clearImpersonation,
        );

    test('keeps a session when the organization has no limit', async () => {
        invalidateSessionMaxLifetimeCache('org-no-limit');
        settingsGet.mockResolvedValueOnce({ sessionMaxLifetimeHours: null });
        const service = createUserService(licensedConfigMock);

        await expect(resolve(service, 'org-no-limit')).resolves.toBeDefined();
    });

    test('keeps a session younger than the organization limit', async () => {
        invalidateSessionMaxLifetimeCache('org-young');
        settingsGet.mockResolvedValueOnce({ sessionMaxLifetimeHours: 24 });
        const service = createUserService(licensedConfigMock);

        await expect(
            resolve(service, 'org-young', Date.now() - 23 * HOUR_MS),
        ).resolves.toBeDefined();
    });

    test('ends a session older than the organization limit', async () => {
        invalidateSessionMaxLifetimeCache('org-old');
        settingsGet.mockResolvedValueOnce({ sessionMaxLifetimeHours: 24 });
        const service = createUserService(licensedConfigMock);

        await expect(
            resolve(service, 'org-old', Date.now() - 25 * HOUR_MS),
        ).rejects.toThrow(InvalidUser);
    });

    test('ends a session with no sign-in time once a limit is set', async () => {
        invalidateSessionMaxLifetimeCache('org-unstamped');
        settingsGet.mockResolvedValueOnce({ sessionMaxLifetimeHours: 24 });
        const service = createUserService(licensedConfigMock);

        await expect(resolve(service, 'org-unstamped')).rejects.toThrow(
            InvalidUser,
        );
    });

    test('ignores the limit without a licence', async () => {
        invalidateSessionMaxLifetimeCache('org-unlicensed');
        const callsBefore = settingsGet.mock.calls.length;
        const service = createUserService(lightdashConfigMock);

        await expect(
            resolve(service, 'org-unlicensed', Date.now() - 1000 * HOUR_MS),
        ).resolves.toBeDefined();
        expect(settingsGet.mock.calls.length).toBe(callsBefore);
    });
});

describe('UserService.resolveSessionUser session version', () => {
    const getSessionVersion =
        userModel.getSessionVersion as import('vitest').Mock;

    const resolve = (sessionVersion?: number) =>
        createUserService(lightdashConfigMock).resolveSessionUser(
            {
                id: sessionUser.userUuid,
                organization: 'org-session-version',
                sessionVersion,
            },
            undefined,
            vi.fn(),
        );

    test('keeps a session stamped with the current version', async () => {
        getSessionVersion.mockResolvedValueOnce(3);

        await expect(resolve(3)).resolves.toBeDefined();
    });

    test('ends a session stamped with an older version', async () => {
        getSessionVersion.mockResolvedValueOnce(3);

        await expect(resolve(2)).rejects.toThrow(InvalidUser);
    });

    test('keeps an unstamped session until the version first changes', async () => {
        getSessionVersion.mockResolvedValueOnce(0);

        await expect(resolve()).resolves.toBeDefined();
    });

    test('ends an unstamped session once the version has changed', async () => {
        getSessionVersion.mockResolvedValueOnce(1);

        await expect(resolve()).rejects.toThrow(InvalidUser);
    });

    test('reads the version from the database, not the session user cache', async () => {
        getSessionVersion.mockClear();
        getSessionVersion.mockResolvedValueOnce(0);

        await resolve(0);

        expect(getSessionVersion).toHaveBeenCalledWith(sessionUser.userUuid);
    });
});

describe('UserService.getSessionVersion', () => {
    const getSessionVersion =
        userModel.getSessionVersion as import('vitest').Mock;

    test('returns the version to stamp on a new session', async () => {
        getSessionVersion.mockResolvedValueOnce(4);

        await expect(
            createUserService(lightdashConfigMock).getSessionVersion(
                sessionUser.userUuid,
            ),
        ).resolves.toBe(4);
    });

    test('refuses to start a session for a user that no longer exists', async () => {
        getSessionVersion.mockResolvedValueOnce(undefined);

        await expect(
            createUserService(lightdashConfigMock).getSessionVersion(
                sessionUser.userUuid,
            ),
        ).rejects.toThrow(InvalidUser);
    });
});
