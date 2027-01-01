import { GetRoleCredentialsCommand, SSOClient } from '@aws-sdk/client-sso';
import {
    CreateTokenCommand,
    RegisterClientCommand,
    SSOOIDCClient,
    StartDeviceAuthorizationCommand,
} from '@aws-sdk/client-sso-oidc';
import { subject } from '@casl/ability';
import {
    ActivateUser,
    AlreadyExistsError,
    AnyType,
    ArgumentsOf,
    assertUnreachable,
    AuthorizationError,
    AzureAdSsoConfig,
    BigqueryAuthenticationType,
    CompleteUserArgs,
    CreateInviteLink,
    CreatePasswordResetLink,
    CreateUserArgs,
    DatabricksAuthenticationType,
    DeactivatedAccountError,
    DEFAULT_INVITE_LINK_EXPIRATION_DAYS,
    DeleteOpenIdentity,
    EmailStatus,
    EmailStatusExpiring,
    FeatureFlags,
    ForbiddenError,
    getEmailDomain,
    getEmailSchema,
    getErrorMessage,
    getMicrosoftAuthority,
    getMicrosoftIssuer,
    getScopes,
    getUserAvatarUrl,
    hasInviteCode,
    hasProperty,
    InvalidUser,
    InviteLink,
    InviteLinkPurpose,
    InviteLinkWithAuthenticationOptions,
    isEmailOnlyUser,
    isMobileLoginSsoProvider,
    isOpenIdIdentityIssuerType,
    isOpenIdUser,
    isPublicEmailProviderDomain,
    isUserAvatarColorValue,
    isUserWithOrg,
    isValidTimezone,
    LEARN_LESSON_IDS,
    LearnProgress,
    LightdashMode,
    LightdashUser,
    LocalIssuerTypes,
    LoginOptionTypes,
    MANAGED_SIGN_IN_PROVIDER,
    MANAGED_SIGN_IN_SCOPES,
    ManagedSignIn,
    MAX_INVITE_LINK_EXPIRATION_DAYS,
    MissingConfigError,
    MobileLoginIntent,
    MobileLoginSsoPresentation,
    MobilePlatform,
    NotFoundError,
    NotImplementedError,
    OpenIdIdentityIssuerType,
    OpenIdIdentitySummary,
    OpenIdUser,
    OrganizationMemberRole,
    OrganizationSsoProvider,
    ParameterError,
    PasswordLoginBlockedError,
    PasswordReset,
    PendingSignup,
    ProjectMemberRole,
    RedshiftAuthenticationType,
    RedshiftAwsSsoCompleteRequest,
    RedshiftAwsSsoCompleteResults,
    RedshiftAwsSsoStartRequest,
    RedshiftAwsSsoStartResults,
    RegisterOrActivateUser,
    resolveEffectiveOrganizationSettings,
    ServiceAccount,
    ServiceAccountScope,
    SessionUser,
    SignupMode,
    SnowflakeAuthenticationType,
    SpaceMemberRole,
    TooManyRequestsError,
    UpdateUserArgs,
    UpsertUserWarehouseCredentials,
    USER_ONBOARDING_TOURS,
    UserAllowedOrganization,
    UserLoginOptions,
    UserOnboarding,
    UserOnboardingTour,
    UserWarehouseCredentialPurpose,
    validateEmail,
    validateOrganizationEmailDomains,
    validateOrganizationNameOrThrow,
    validateUserName,
    WarehouseTypes,
    type PersonalAccessTokenReference,
    type RegisteredAccount,
    type UserWarehouseCredentialsWithAgentStatus,
    type UUID,
} from '@lightdash/common';
import { randomInt } from 'crypto';
import { uniq } from 'es-toolkit/compat';
import { nanoid } from 'nanoid';
import refresh from 'passport-oauth2-refresh';
import {
    LightdashAnalytics,
    type OneTimePasscodeFailureReason,
    type OneTimePasscodePurpose,
} from '../analytics/LightdashAnalytics';
import { trackSafely } from '../analytics/trackSafely';
import * as AccountFactory from '../auth/account/account';
import {
    requestOAuthRefreshWithDeadline,
    type OAuthRefreshCallback,
} from '../auth/oauthRequestDeadline';
import { setObservedSessionVersion } from '../auth/observedSessionVersion';
import EmailClient, {
    type AccountSecurityChange,
} from '../clients/EmailClient/EmailClient';
import { verifyRecaptchaIfEnabled } from '../clients/Google/verifyRecaptcha';
import { lightdashConfig as configuredLightdashConfig } from '../config/lightdashConfig';
import { LightdashConfig } from '../config/parseConfig';
import { createSnowflakePassportStrategy } from '../controllers/authentication/strategies/snowflakeStrategy';
import { UserOAuthGrantProvider } from '../database/entities/userOAuthGrants';
import { createUnknownAuthActor, type AuditActor } from '../logging/auditLog';
import {
    emitAuthAuditEvent,
    type AuthAuditContext,
} from '../logging/authAudit';
import {
    createActorFromUser,
    type AuditableUser,
} from '../logging/caslAuditWrapper';
import Logger from '../logging/logger';
import {
    AuthRateLimitModel,
    type AuthRateLimit,
} from '../models/AuthRateLimitModel';
import { PersonalAccessTokenModel } from '../models/DashboardModel/PersonalAccessTokenModel';
import { EmailModel } from '../models/EmailModel';
import { FeatureFlagModel } from '../models/FeatureFlagModel/FeatureFlagModel';
import { GroupsModel } from '../models/GroupsModel';
import { InviteLinkModel } from '../models/InviteLinkModel';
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
import {
    CreatePasswordlessUserArgs,
    PasswordLoginLockStartedError,
    UserModel,
} from '../models/UserModel';
import { UserOAuthGrantsModel } from '../models/UserOAuthGrantsModel';
import { UserOnboardingModel } from '../models/UserOnboardingModel';
import {
    UserWarehouseCredentialsModel,
    type PersonalCredentialPersistencePolicy,
    type SnowflakeAiClientBinding,
} from '../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { WarehouseAvailableTablesModel } from '../models/WarehouseAvailableTablesModel/WarehouseAvailableTablesModel';
import { wrapSentryTransaction } from '../utils';
import { canCreateFirstOrganization } from '../utils/firstOrganizationAdmin';
import { getMissingUserNames } from '../utils/missingUserNames';
import {
    getOrganizationSystemRoleScopes,
    validateOrganizationScopesCanBeGranted,
} from '../utils/organizationRolePermissions';
import { processAvatarImage } from '../utils/processAvatarImage';
import { assertHumanOnlyMutation } from './AgentPermissionService/assertHumanOnlyMutation';
import {
    type ResolvedSnowflakeAgentClient,
    type SnowflakeAgentClientResolver,
} from './AiAccessService/SnowflakeAgentClientResolver';
import { BaseService } from './BaseService';
import { createInviteCode, resolveInviteeAccount } from './inviteeAccount';
import { type InviteRenewalAuthorization } from './InviteRenewalAuthorization';
import { getOrganizationSettingsInstanceDefaults } from './OrganizationSettingsService/getInstanceDefaults';
import {
    getSessionMaxLifetimeHours,
    isSessionPastMaxLifetime,
} from './OrganizationSettingsService/SessionLifetimePolicy';
import { SIGNUP_CLOSED_USER_MESSAGE, type SignupBasis } from './signupBasis';
import { resolvePersonalCredentialPolicy } from './WarehouseClientFactory/personalCredentialPolicy';

const AWS_SSO_DEVICE_GRANT_TYPE =
    'urn:ietf:params:oauth:grant-type:device_code';
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const ORGANIZATION_SSO_REQUIRED_MESSAGE =
    'Your organisation requires SSO sign-in';

type RedshiftAwsSsoSession = {
    clientId: string;
    clientSecret: string;
    deviceCode: string;
    region: string;
    startUrl: string;
    expiresAt: number;
};

type UserServiceArguments = {
    snowflakeAgentClientResolver: Pick<SnowflakeAgentClientResolver, 'resolve'>;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    inviteLinkModel: InviteLinkModel;
    userModel: UserModel;
    userOAuthGrantsModel: UserOAuthGrantsModel;
    groupsModel: GroupsModel;
    sessionModel: SessionModel;
    emailModel: EmailModel;
    openIdIdentityModel: OpenIdIdentityModel;
    passwordResetLinkModel: PasswordResetLinkModel;
    pendingSignupModel: PendingSignupModel;
    authRateLimitModel: AuthRateLimitModel;
    emailClient: EmailClient;
    organizationMemberProfileModel: OrganizationMemberProfileModel;
    organizationModel: OrganizationModel;
    personalAccessTokenModel: PersonalAccessTokenModel;
    organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;
    organizationSsoModel: OrganizationSsoModel;
    organizationSettingsModel: OrganizationSettingsModel;
    userWarehouseCredentialsModel: UserWarehouseCredentialsModel;
    warehouseAvailableTablesModel: WarehouseAvailableTablesModel;
    projectModel: ProjectModel;
    featureFlagModel: FeatureFlagModel;
    userAvatarModel: UserAvatarModel;
    userOnboardingModel: UserOnboardingModel;
    userLearnProgressModel: UserLearnProgressModel;
    rolesModel: RolesModel;
    inviteRenewalAuthorization: Pick<
        InviteRenewalAuthorization,
        'assertCanRenew'
    >;
};

// Request bodies are unvalidated: non-strings must fail as bad requests, not reach the query builder.
const isNonEmptyString = (value: unknown): value is string =>
    typeof value === 'string' && value.trim() !== '';

function isSameMinute(a: Date | null, b: Date): boolean {
    if (!a) return false;
    return Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000);
}

type LoginWithOpenIdOptions = {
    isLinkFlow?: boolean;
    linkIntentConfirmed?: boolean;
    ssoOrganizationUuid?: string;
    emailVerified?: boolean;
    managedAzureIdentityLink?: {
        tenantId: string;
        organizationUuid: string | null;
    };
    deferSuccessAudit?: boolean;
};

export class UserService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly inviteLinkModel: InviteLinkModel;

    private readonly userModel: UserModel;

    private readonly userOAuthGrantsModel: UserOAuthGrantsModel;

    private readonly userAvatarModel: UserAvatarModel;

    private readonly userOnboardingModel: UserOnboardingModel;

    private readonly userLearnProgressModel: UserLearnProgressModel;

    private readonly groupsModel: GroupsModel;

    private readonly sessionModel: SessionModel;

    private readonly emailModel: EmailModel;

    private readonly openIdIdentityModel: OpenIdIdentityModel;

    private readonly passwordResetLinkModel: PasswordResetLinkModel;

    private readonly pendingSignupModel: PendingSignupModel;

    private readonly authRateLimitModel: AuthRateLimitModel;

    private readonly emailClient: EmailClient;

    private readonly organizationMemberProfileModel;

    private readonly organizationModel: OrganizationModel;

    private readonly personalAccessTokenModel: PersonalAccessTokenModel;

    private readonly organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;

    private readonly organizationSsoModel: OrganizationSsoModel;

    private readonly organizationSettingsModel: OrganizationSettingsModel;

    private readonly snowflakeAgentClientResolver: Pick<
        SnowflakeAgentClientResolver,
        'resolve'
    >;

    private readonly userWarehouseCredentialsModel: UserWarehouseCredentialsModel;

    private readonly warehouseAvailableTablesModel: WarehouseAvailableTablesModel;

    private readonly projectModel: ProjectModel;

    private readonly featureFlagModel: FeatureFlagModel;

    private readonly rolesModel: RolesModel;

    private readonly inviteRenewalAuthorization: Pick<
        InviteRenewalAuthorization,
        'assertCanRenew'
    >;

    private readonly emailOneTimePasscodeExpirySeconds = 60 * 15;

    private readonly emailOneTimePasscodeMaxAttempts = 5;

    private readonly emailOneTimePasscodeResendIntervalSeconds = 60;

    private readonly passwordResetLinkMaxPerWindow = 3;

    private readonly passwordResetLinkWindowSeconds = 60 * 60;

    private readonly pendingSignupMaxPerWindow = 5;

    private readonly pendingSignupWindowSeconds = 60 * 60;

    // One code per resend interval, and five per hour, for one address
    private readonly emailOtpLoginRateLimits: AuthRateLimit[] = [
        {
            maxEvents: 1,
            windowSeconds: this.emailOneTimePasscodeResendIntervalSeconds,
        },
        { maxEvents: 5, windowSeconds: 60 * 60 },
    ];

    constructor({
        snowflakeAgentClientResolver,
        lightdashConfig,
        analytics,
        inviteLinkModel,
        userModel,
        userOAuthGrantsModel,
        groupsModel,
        sessionModel,
        emailModel,
        openIdIdentityModel,
        emailClient,
        passwordResetLinkModel,
        pendingSignupModel,
        authRateLimitModel,
        organizationModel,
        organizationMemberProfileModel,
        personalAccessTokenModel,
        organizationAllowedEmailDomainsModel,
        organizationSsoModel,
        organizationSettingsModel,
        userWarehouseCredentialsModel,
        warehouseAvailableTablesModel,
        projectModel,
        featureFlagModel,
        userAvatarModel,
        userOnboardingModel,
        userLearnProgressModel,
        rolesModel,
        inviteRenewalAuthorization,
    }: UserServiceArguments) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.snowflakeAgentClientResolver = snowflakeAgentClientResolver;
        this.analytics = analytics;
        this.inviteLinkModel = inviteLinkModel;
        this.userModel = userModel;
        this.userOAuthGrantsModel = userOAuthGrantsModel;
        this.groupsModel = groupsModel;
        this.sessionModel = sessionModel;
        this.emailModel = emailModel;
        this.openIdIdentityModel = openIdIdentityModel;
        this.passwordResetLinkModel = passwordResetLinkModel;
        this.pendingSignupModel = pendingSignupModel;
        this.authRateLimitModel = authRateLimitModel;
        this.emailClient = emailClient;
        this.organizationModel = organizationModel;
        this.organizationMemberProfileModel = organizationMemberProfileModel;
        this.personalAccessTokenModel = personalAccessTokenModel;
        this.organizationAllowedEmailDomainsModel =
            organizationAllowedEmailDomainsModel;
        this.organizationSsoModel = organizationSsoModel;
        this.organizationSettingsModel = organizationSettingsModel;
        this.userWarehouseCredentialsModel = userWarehouseCredentialsModel;
        this.warehouseAvailableTablesModel = warehouseAvailableTablesModel;
        this.projectModel = projectModel;
        this.featureFlagModel = featureFlagModel;
        this.userAvatarModel = userAvatarModel;
        this.userOnboardingModel = userOnboardingModel;
        this.userLearnProgressModel = userLearnProgressModel;
        this.rolesModel = rolesModel;
        this.inviteRenewalAuthorization = inviteRenewalAuthorization;
    }

    private identifyUser(
        user: LightdashUser & { isMarketingOptedIn?: boolean },
    ): void {
        if (this.lightdashConfig.mode === LightdashMode.DEMO) {
            return;
        }
        this.analytics.identify({
            userId: user.userUuid,
            traits: user.isTrackingAnonymized
                ? { is_tracking_anonymized: user.isTrackingAnonymized }
                : {
                      email: user.email,
                      first_name: user.firstName,
                      last_name: user.lastName,
                      is_tracking_anonymized: user.isTrackingAnonymized,
                      is_marketing_opted_in: user.isMarketingOptedIn,
                  },
        });

        if (user.organizationUuid) {
            this.analytics.group({
                userId: user.userUuid,
                groupId: user.organizationUuid,
                traits: {
                    name: user.organizationName,
                },
            });
        }
    }

    private async tryVerifyUserEmail(
        user: LightdashUser,
        email: string,
        method: 'otp' | 'link' | 'sso',
    ): Promise<void> {
        const updatedEmails = await this.emailModel.verifyUserEmailIfExists(
            user.userUuid,
            email,
        );
        if (updatedEmails.length > 0) {
            this.trackUserEmailVerified(user, email, method);
        }
    }

    private trackUserEmailVerified(
        user: LightdashUser,
        email: string,
        method: 'otp' | 'link' | 'sso',
    ): void {
        const location = user.isSetupComplete ? 'settings' : 'onboarding';
        this.analytics.track({
            userId: user.userUuid,
            event: 'user.verified',
            properties: {
                email,
                location,
                isTrackingAnonymized: user.isTrackingAnonymized,
                method,
                onboardingFlow: 'new',
            },
        });
        if (location === 'onboarding') {
            this.analytics.track({
                userId: user.userUuid,
                event: 'onboarding.step_completed',
                properties: {
                    step: 'verified',
                    stepIndex: 2,
                    onboardingFlow: 'new',
                    organizationId: user.organizationUuid,
                },
            });
        }
    }

    async activateUserFromInvite(
        inviteCode: string,
        activateUser: ActivateUser | OpenIdUser,
        context?: AuthAuditContext,
        ssoOrganizationUuid?: string,
    ): Promise<LightdashUser> {
        const { inviteLink, invitedByUserUuid } =
            await this.inviteLinkModel.getByCodeWithInviter(inviteCode);
        return this.activateUserFromInviteLink(
            inviteLink,
            invitedByUserUuid,
            activateUser,
            context,
            ssoOrganizationUuid,
        );
    }

    async activateUserFromInviteWithoutPassword(
        inviteCode: string,
        context?: AuthAuditContext,
    ): Promise<SessionUser> {
        const { inviteLink, invitedByUserUuid } =
            await this.inviteLinkModel.getByCodeWithInviter(inviteCode);
        const user = await this.activateUserFromInviteLink(
            inviteLink,
            invitedByUserUuid,
            undefined,
            context,
        );
        // The invite link was delivered to this address, so opening it proves
        // mailbox ownership — same trust as OpenID email verification.
        await this.tryVerifyUserEmail(user, inviteLink.email, 'link');
        // The verified email is their only way to sign in, so the invite
        // counts as accepted from here
        UserService.emitInviteAccepted({
            user,
            email: inviteLink.email,
            userConnectionType: 'email_only',
            invitedByUserUuid,
            context,
        });
        return this.userModel.findSessionUserByUUID(user.userUuid);
    }

    private static emitInviteAccepted({
        user,
        email,
        userConnectionType,
        invitedByUserUuid,
        context,
    }: {
        user: LightdashUser;
        email: string;
        userConnectionType:
            | 'email_only'
            | 'password'
            | OpenIdIdentityIssuerType;
        invitedByUserUuid: string | null;
        context: AuthAuditContext | undefined;
    }) {
        emitAuthAuditEvent({
            actor: createUnknownAuthActor(email.toLowerCase()),
            action: 'invite_accepted',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid: user.organizationUuid,
            metadata: {
                email: email.toLowerCase(),
                userUuid: user.userUuid,
                userConnectionType,
                invitedByUserUuid,
            },
            context,
        });
    }

    /**
     * Grant the project memberships an organization assigns to member accounts
     * whose email is on one of its allowed domains. Best-effort: the caller has
     * already joined or activated the user, so a failure here is logged and
     * swallowed rather than undoing that.
     */
    private async applyAllowedDomainProjectMemberships({
        userUuid,
        organizationUuid,
        role,
        email,
    }: {
        userUuid: string;
        organizationUuid: string | undefined;
        role: OrganizationMemberRole | undefined;
        email: string;
    }): Promise<void> {
        try {
            if (!organizationUuid || role !== OrganizationMemberRole.MEMBER) {
                return;
            }
            const allowedEmailDomains =
                await this.organizationAllowedEmailDomainsModel.findAllowedEmailDomains(
                    organizationUuid,
                );
            if (!allowedEmailDomains) {
                return;
            }
            const emailDomain = getEmailDomain(email);
            if (
                allowedEmailDomains.emailDomains.some(
                    (domain) => domain.toLowerCase() === emailDomain,
                ) &&
                allowedEmailDomains.projects.length > 0
            ) {
                const projectMemberships = allowedEmailDomains.projects.reduce<
                    Record<string, ProjectMemberRole>
                >(
                    (acc, project) => ({
                        ...acc,
                        [project.projectUuid]: project.role,
                    }),
                    {},
                );
                await this.userModel.addProjectMemberships(
                    userUuid,
                    projectMemberships,
                );
            }
        } catch (e) {
            this.logger.warn(
                `Failed to apply default project memberships for invited user ${userUuid}: ${e}`,
            );
        }
    }

    private async activateUserFromInviteLink(
        inviteLink: InviteLink,
        invitedByUserUuid: string | null,
        activateUser?: ActivateUser | OpenIdUser,
        context?: AuthAuditContext,
        ssoOrganizationUuid?: string,
    ): Promise<LightdashUser> {
        const userEmail =
            activateUser && isOpenIdUser(activateUser)
                ? activateUser.openId.email
                : inviteLink.email;

        if (activateUser && isOpenIdUser(activateUser)) {
            if (
                (await this.isLoginMethodAllowed(
                    userEmail,
                    activateUser.openId.issuerType,
                )) === false
            ) {
                throw new ForbiddenError(
                    `User with email ${userEmail} is not allowed to login with ${activateUser.openId.issuerType}`,
                );
            }
        } else if (
            activateUser &&
            (await this.isLoginMethodAllowed(
                userEmail,
                LocalIssuerTypes.EMAIL,
            )) === false
        ) {
            throw new ForbiddenError(
                `User with email ${userEmail} is not allowed to login with password`,
            );
        } else if (
            !activateUser &&
            !(await this.isInviteLinkActivationAllowed(userEmail))
        ) {
            throw new ForbiddenError(
                this.lightdashConfig.auth.disablePasswordAuthentication
                    ? 'Passwordless invite activation is not allowed'
                    : ORGANIZATION_SSO_REQUIRED_MESSAGE,
            );
        }

        if (inviteLink.email.toLowerCase() !== userEmail.toLowerCase()) {
            this.logger.error(
                `User accepted invite with wrong email ${userEmail} when the invited email was ${inviteLink.email}`,
            );
            throw new AuthorizationError(
                `Provided email ${userEmail} does not match the invited email.`,
            );
        }
        // SEC-576: an invite can reach an account that someone already uses. A
        // fresh placeholder is still pending; an account that has been
        // activated is not. The invite code is a bearer token returned to the
        // inviter, so it must never set credentials on, or sign in as, an
        // account that already exists — its owner joins by signing in.
        const inviteTarget = await this.userModel.getUserDetailsByUuid(
            inviteLink.userUuid,
        );
        const isExistingAccount =
            activateUser !== undefined && inviteTarget.isPending === false;
        const isSsoActivation = !!activateUser && isOpenIdUser(activateUser);

        if (isSsoActivation) {
            // Linking an SSO identity to an account that already exists must
            // apply the same safeguards as linkOpenIdIdentityToUser: a
            // deactivated account must not be revived, and a per-organization
            // SSO method may only link that organization's members.
            if (isExistingAccount) {
                if (!inviteTarget.isActive) {
                    throw new DeactivatedAccountError();
                }
                if (
                    ssoOrganizationUuid !== undefined &&
                    ssoOrganizationUuid !== inviteLink.organizationUuid
                ) {
                    throw new ForbiddenError(
                        'Unable to sign in with this method.',
                    );
                }
            }
        } else {
            // The invite code is a bearer token returned to the inviter, so a
            // password set or a one-click activation would let its holder claim
            // an existing account. Reject those: such an account is already a
            // member once the invite joined it, so its owner accepts by signing
            // in. A fresh placeholder has no sign-in method and is unaffected.
            const inviteTargetCanAlreadySignIn =
                await this.inviteTargetCanAlreadySignIn(inviteLink.userUuid);
            if (inviteTargetCanAlreadySignIn) {
                emitAuthAuditEvent({
                    actor: createUnknownAuthActor(userEmail.toLowerCase()),
                    action: 'invite_accepted',
                    resourceType: 'User',
                    status: 'denied',
                    reason: 'Invite targets an existing account; sign in to accept',
                    organizationUuid: inviteLink.organizationUuid,
                    metadata: {
                        email: userEmail.toLowerCase(),
                        userUuid: inviteLink.userUuid,
                        invitedByUserUuid,
                    },
                    context,
                });
                throw new ForbiddenError(
                    'An account with this email already exists. Sign in to join the organization.',
                );
            }
        }

        const user = activateUser
            ? await this.userModel.activateUser(
                  inviteLink.userUuid,
                  activateUser,
              )
            : await this.userModel.activateUserWithoutPassword(
                  inviteLink.userUuid,
              );
        if (isExistingAccount) {
            // Only SSO activation reaches here — the guard above rejects a
            // password or one-click accept of an existing account — so the
            // change is always a newly linked sign-in method.
            void this.notifyPrimaryEmailOfSecurityChange(
                user.userUuid,
                'sign_in_method_added',
            );
        }
        await this.inviteLinkModel.deleteByCode(inviteLink.inviteCode);

        // A fresh placeholder gets its allowed-domain project memberships here.
        // An existing account already got them when the invite joined it, and
        // re-applying would restore any default assignment an admin removed in
        // the meantime, so skip it.
        if (!isExistingAccount) {
            await this.applyAllowedDomainProjectMemberships({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
                role: user.role,
                email: userEmail,
            });
        }

        this.identifyUser(user);
        let userConnectionType:
            | 'email_only'
            | 'password'
            | OpenIdIdentityIssuerType;
        if (!activateUser) {
            userConnectionType = 'email_only';
        } else if (isOpenIdUser(activateUser)) {
            userConnectionType = activateUser.openId.issuerType;
        } else {
            userConnectionType = 'password';
        }
        if (activateUser) {
            UserService.emitInviteAccepted({
                user,
                email: userEmail,
                userConnectionType,
                invitedByUserUuid,
                context,
            });
        }
        this.analytics.track({
            event: 'user.created',
            userId: user.userUuid,
            properties: {
                context: 'accept_invite',
                createdUserId: user.userUuid,
                organizationId: user.organizationUuid,
                userConnectionType,
                onboardingFlow: 'new',
                isOrganizationCreator: false,
            },
        });
        this.analytics.track({
            event: 'user.logged_in',
            userId: user.userUuid,
            properties: {
                loginProvider:
                    userConnectionType === 'email_only'
                        ? 'invite_link'
                        : userConnectionType,
            },
        });
        if (inviteLink.purpose === InviteLinkPurpose.Setup) {
            this.analytics.track({
                event: 'setup_invite.accepted',
                userId: user.userUuid,
                properties: {
                    organizationId: inviteLink.organizationUuid,
                    invitePurpose: InviteLinkPurpose.Setup,
                    onboardingFlow: 'new',
                    invitedByUserId: invitedByUserUuid,
                },
            });
        }
        if (activateUser && !isOpenIdUser(activateUser)) {
            await this.sendOneTimePasscodeToPrimaryEmail(
                user,
                'signup_verification',
            );
        }
        return user;
    }

    /**
     * Destroys a user's sessions, their `users` row (cascading every
     * user-scoped table — sessions, personal_access_tokens, schedulers,
     * project_memberships, space_user_access, …), and emits the
     * `user.deleted` analytics event with the supplied context.
     *
     * Shared by the admin-remove path (`delete`) and the self-serve leave
     * path (`leaveOrganization`); each owns its own authorization + business
     * rule checks and calls this helper once it has decided the user is
     * going to be removed.
     */
    private async destroyUser({
        actor,
        userToDelete,
        context,
    }: {
        actor: SessionUser;
        userToDelete: NonNullable<
            Awaited<ReturnType<UserModel['getUserDetailsByUuid']>>
        >;
        context: 'delete_self' | 'delete_org_member' | 'leave_organization';
    }): Promise<void> {
        await this.sessionModel.deleteAllByUserUuid(userToDelete.userUuid);
        await this.userModel.delete(userToDelete.userUuid);
        this.analytics.track({
            event: 'user.deleted',
            userId: actor.userUuid,
            properties: {
                context,
                firstName: userToDelete.firstName,
                lastName: userToDelete.lastName,
                email: userToDelete.email,
                organizationId: userToDelete.organizationUuid,
                deletedUserId: userToDelete.userUuid,
                isTrackingAnonymized: userToDelete.isTrackingAnonymized,
            },
        });
    }

    async delete(user: SessionUser, userUuidToDelete: string): Promise<void> {
        const auditedAbility = this.createAuditedAbility(user);
        const userToDelete =
            await this.userModel.getUserDetailsByUuid(userUuidToDelete);
        // The user might not have an org yet
        // This is expected on the "Cancel registration" flow on single org instances.
        if (userToDelete?.organizationUuid) {
            // We assume only one org per user

            if (
                auditedAbility
                    .withStoredOwner(userToDelete.organizationUuid)
                    .cannot(
                        'delete',
                        subject('OrganizationMemberProfile', {
                            organizationUuid: userToDelete.organizationUuid,
                            metadata: { userUuid: userUuidToDelete },
                        }),
                    )
            ) {
                throw new ForbiddenError();
            }

            // Race condition between check and delete
            const [admin, ...remainingAdmins] =
                await this.organizationMemberProfileModel.getOrganizationAdmins(
                    userToDelete.organizationUuid,
                );
            if (
                remainingAdmins.length === 0 &&
                admin?.userUuid === userUuidToDelete
            ) {
                throw new ForbiddenError(
                    'Organization must have at least one admin',
                );
            }
        } else if (userToDelete && user.userUuid !== userUuidToDelete) {
            // There is no org to scope a permission check against, so only
            // the account owner can remove it (e.g. "Cancel registration").
            throw new ForbiddenError();
        }

        if (!userToDelete) {
            // Pre-org "Cancel registration" path: there is no org-scoped state
            // to clean up, just remove the row. Fall back to a direct delete.
            await this.sessionModel.deleteAllByUserUuid(userUuidToDelete);
            await this.userModel.delete(userUuidToDelete);
            return;
        }

        await this.destroyUser({
            actor: user,
            userToDelete,
            context:
                user.userUuid !== userUuidToDelete
                    ? 'delete_org_member'
                    : 'delete_self',
        });
    }

    async createPendingUserAndInviteLink(
        user: SessionUser,
        createInviteLink: CreateInviteLink,
        // A SessionUser no longer says which credential the request used
        auditActor: AuditActor = createActorFromUser(user),
    ): Promise<InviteLink> {
        const auditedAbility = this.createAuditedAbility(user);
        // We assume users can only have one org
        const { organizationUuid } = user;

        if (organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        if (
            auditedAbility.cannot(
                'create',
                subject('InviteLink', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        await assertHumanOnlyMutation({
            organizationUuid,
            ability: user.ability,
            oauth: false,
            database: this.groupsModel.database,
            featureFlagModel: this.featureFlagModel,
        });
        const { email, role } = createInviteLink;
        const purpose = createInviteLink.purpose ?? InviteLinkPurpose.Member;
        const rawOrganizationSettings =
            await this.organizationSettingsModel.get(organizationUuid);
        const { inviteLinkExpirationDays } =
            resolveEffectiveOrganizationSettings(
                rawOrganizationSettings,
                getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
            );
        const boundedExpirationDays = Math.min(
            Math.max(
                inviteLinkExpirationDays ?? DEFAULT_INVITE_LINK_EXPIRATION_DAYS,
                1,
            ),
            MAX_INVITE_LINK_EXPIRATION_DAYS,
        );
        const now = Date.now();
        const maximumExpiresAt = new Date(
            now + boundedExpirationDays * MILLISECONDS_PER_DAY,
        );
        const expiresAt =
            createInviteLink.expiresAt &&
            createInviteLink.expiresAt.getTime() > now &&
            createInviteLink.expiresAt < maximumExpiresAt
                ? createInviteLink.expiresAt
                : maximumExpiresAt;
        const inviteCode = createInviteCode();

        const existingUserWithEmail =
            await this.userModel.findUserByEmail(email);
        if (existingUserWithEmail && existingUserWithEmail.organizationUuid) {
            if (existingUserWithEmail.organizationUuid !== organizationUuid) {
                throw new ParameterError(
                    'Email is already used by a user in another organization. Ask them to leave their organisation before inviting them.',
                );
            } else if (!existingUserWithEmail.isPending) {
                throw new ParameterError(
                    'Email is already used by a user in your organization',
                );
            }
        }

        const canGrantRoles = auditedAbility.can(
            'manage',
            subject('OrganizationMemberProfile', { organizationUuid }),
        );
        let userRole: OrganizationMemberRole;
        switch (purpose) {
            case InviteLinkPurpose.Member:
                userRole = canGrantRoles
                    ? role || OrganizationMemberRole.MEMBER
                    : OrganizationMemberRole.MEMBER;
                break;
            case InviteLinkPurpose.Setup:
                if (!canGrantRoles) {
                    throw new ForbiddenError(
                        'A setup invite requires permission to grant the admin role',
                    );
                }
                userRole = OrganizationMemberRole.ADMIN;
                break;
            default:
                return assertUnreachable(
                    purpose,
                    `Unknown invite link purpose: ${purpose}`,
                );
        }

        if (
            purpose === InviteLinkPurpose.Member &&
            existingUserWithEmail?.organizationUuid === organizationUuid
        ) {
            // A renewal keeps the pending member's assignments.
            await this.inviteRenewalAuthorization.assertCanRenew({
                user,
                recipientUuid: existingUserWithEmail.userUuid,
                organizationUuid,
                canGrantRoles,
                patEnabled: this.lightdashConfig.auth?.pat?.enabled === true,
            });
        } else {
            await validateOrganizationScopesCanBeGranted({
                user,
                organizationUuid,
                grantedScopes: getOrganizationSystemRoleScopes(userRole, {
                    includePersonalAccessToken:
                        this.lightdashConfig.auth?.pat?.enabled === true &&
                        this.lightdashConfig.auth.pat.allowedOrgRoles.includes(
                            userRole,
                        ),
                }),
                rolesModel: this.rolesModel,
            });
        }

        const account = await resolveInviteeAccount({
            userModel: this.userModel,
            organizationUuid,
            email,
            role: userRole,
            existingUser: existingUserWithEmail,
            beforeJoin: null,
        });
        const { userUuid } = account;

        switch (account.kind) {
            case 'created':
                emitAuthAuditEvent({
                    actor: auditActor,
                    action: 'user_created',
                    resourceType: 'User',
                    status: 'allowed',
                    organizationUuid,
                    metadata: {
                        email: email.toLowerCase(),
                        basis: 'invite',
                        userUuid,
                    },
                    context: user.requestContext,
                });
                break;
            case 'joined':
                // An existing account is joined here rather than at invite
                // activation (which it can no longer self-activate, see SEC-576),
                // so apply the allowed-domain project defaults at the join instead.
                await this.applyAllowedDomainProjectMemberships({
                    userUuid,
                    organizationUuid,
                    role: userRole,
                    email,
                });
                break;
            case 'member':
                if (purpose === InviteLinkPurpose.Setup) {
                    await this.organizationMemberProfileModel.updateOrganizationMember(
                        organizationUuid,
                        userUuid,
                        { role: OrganizationMemberRole.ADMIN },
                    );
                }
                break;
            default:
                return assertUnreachable(account, 'Unknown invitee account');
        }

        const inviteLink = await this.inviteLinkModel.upsert(
            inviteCode,
            expiresAt,
            organizationUuid,
            userUuid,
            purpose,
            user.userUuid,
        );
        await this.emailClient.sendInviteEmail(user, inviteLink);
        this.analytics.track({
            userId: user.userUuid,
            event: 'invite_link.created',
            properties: {
                organizationId: organizationUuid,
                purpose,
            },
        });

        const organization = await this.organizationModel.get(organizationUuid);
        this.analytics.track({
            userId: user.userUuid,
            event: 'permission.updated',
            properties: {
                userId: user.userUuid,
                userIdUpdated: userUuid,
                organizationPermissions: userRole,
                projectPermissions: {
                    name: organization.name,
                    userRole,
                },
                newUser: account.kind === 'created',
                generatedInvite: true,
            },
        });

        return inviteLink;
    }

    async revokeAllInviteLinks(user: SessionUser) {
        const auditedAbility = this.createAuditedAbility(user);
        // We assume users can only have one org
        const { organizationUuid } = user;

        if (
            auditedAbility.cannot(
                'delete',
                subject('InviteLink', { organizationUuid: organizationUuid! }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }
        await this.inviteLinkModel.deleteByOrganization(organizationUuid);
        this.analytics.track({
            userId: user.userUuid,
            event: 'invite_link.all_revoked',
        });
    }

    /**
     * IdP group claims only have authority within the organization that owns
     * the authenticating SSO configuration. Instance-level (env) SSO has no
     * owning organization and stays the single-tenant fallback.
     */
    private canSyncGroupsToOrganization(
        options: LoginWithOpenIdOptions | undefined,
        organizationUuid: string,
    ): boolean {
        return (
            options?.ssoOrganizationUuid === undefined ||
            options.ssoOrganizationUuid === organizationUuid
        );
    }

    /**
     * @deprecated Group Sync is deprecated. https://github.com/lightdash/lightdash/issues/12430
     */
    private async tryAddUserToGroups(
        ...data: ArgumentsOf<GroupsModel['addUserToGroupsIfExist']>
    ) {
        const updatedGroups = await this.groupsModel.addUserToGroupsIfExist(
            ...data,
        );
        if (updatedGroups) {
            await Promise.all(
                updatedGroups.map(async (groupUuid) => {
                    const updatedGroup =
                        await this.groupsModel.getGroupWithMembers(groupUuid);
                    this.analytics.track({
                        event: 'group.updated',
                        userId: data[0].userUuid,
                        properties: {
                            viaSso: true,
                            organizationId: updatedGroup.organizationUuid,
                            groupId: updatedGroup.uuid,
                            name: updatedGroup.name,
                            countUsersInGroup: updatedGroup.memberUuids.length,
                            context: 'add_member_via_sso',
                        },
                    });
                }),
            );
        }
    }

    /**
     * In this method we check if the user is allowed to register in this instance before registerUser happens.
     * Without an invite code:
     * - If the instance has no organization yet, only the first admin may register
     *   (AUTH_FIRST_ADMIN_EMAIL; on Cloud, nobody when it is not set).
     * - If the instance is a single org with users and orgs, or signup is closed, the
     *   user's email domain must be allowed by an organization.
     * @param inviteCode invite code
     * @param email email for the user registering
     */
    async checkNewUserRegistrationAllowed(
        inviteCode: string | undefined,
        email: string,
        context?: AuthAuditContext,
    ) {
        if (inviteCode !== undefined) return;
        await this.resolveSignupBasis(email, context);
    }

    /**
     * Why this email may create a self-serve account, or a refusal. Must run
     * before any write for the sign-up.
     */
    private async resolveSignupBasis(
        email: string,
        context: AuthAuditContext | undefined,
    ): Promise<SignupBasis> {
        if (!(await this.organizationModel.hasOrgs())) {
            if (!canCreateFirstOrganization(this.lightdashConfig, email)) {
                throw new ForbiddenError(
                    `You can't register a new user with email ${email} on this instance. Please contact your organization administrator and ask for an invite`,
                );
            }
            return 'first_organization';
        }
        if (this.lightdashConfig.signupMode === SignupMode.CLOSED) {
            if (
                await this.organizationAllowedEmailDomainsModel.isEmailDomainAllowedByAnyOrganization(
                    getEmailDomain(email),
                )
            ) {
                return 'allowed_domain';
            }
            emitAuthAuditEvent({
                actor: createUnknownAuthActor(email),
                action: 'signup_denied',
                resourceType: 'User',
                status: 'denied',
                metadata: {
                    email,
                    signupMode: this.lightdashConfig.signupMode,
                },
                context,
            });
            throw new ForbiddenError(SIGNUP_CLOSED_USER_MESSAGE);
        }
        if (
            !this.lightdashConfig.allowMultiOrgs &&
            (await this.userModel.hasUsers())
        ) {
            if (
                (
                    await this.organizationModel.getAllowedOrgsForDomain(
                        getEmailDomain(email),
                    )
                ).length < 1
            ) {
                throw new ForbiddenError(
                    `You can't register a new user with email ${email} on this instance. Please contact your organization administrator and ask for an invite`,
                );
            }
            return 'allowed_domain';
        }
        return 'open';
    }

    recordOpenIdLoginAllowed(
        user: SessionUser,
        issuerType: OpenIdIdentityIssuerType,
        context?: AuthAuditContext,
    ) {
        emitAuthAuditEvent({
            actor: createActorFromUser(user),
            action: 'login',
            resourceType: 'Session',
            status: 'allowed',
            organizationUuid: user.organizationUuid,
            metadata: { loginProvider: issuerType },
            context,
        });
    }

    async loginWithOpenId(
        openIdUser: OpenIdUser,
        authenticatedUser: SessionUser | undefined,
        inviteCode: string | undefined,
        refreshToken?: string,
        context?: AuthAuditContext,
        options?: LoginWithOpenIdOptions,
    ): Promise<SessionUser> {
        this.logger.info(
            `Starting loginWithOpenId - Email: ${
                openIdUser.openId.email
            }, Issuer: ${
                openIdUser.openId.issuerType
            }, Has invite code: ${!!inviteCode}, Is authenticated: ${!!authenticatedUser}`,
        );

        try {
            const loggedInUser = await this.loginWithOpenIdInner(
                openIdUser,
                authenticatedUser,
                inviteCode,
                refreshToken,
                options,
                context,
            );
            if (!options?.deferSuccessAudit) {
                this.recordOpenIdLoginAllowed(
                    loggedInUser,
                    openIdUser.openId.issuerType,
                    context,
                );
            }
            return loggedInUser;
        } catch (e) {
            emitAuthAuditEvent({
                actor: createUnknownAuthActor(openIdUser.openId.email),
                action: 'login',
                resourceType: 'Session',
                status: 'denied',
                reason: e instanceof Error ? e.message : 'OpenID login failure',
                metadata: {
                    loginProvider: openIdUser.openId.issuerType,
                },
                context,
            });
            throw e;
        }
    }

    /**
     * Whether auto-linking a new OIDC identity to an existing user (matched by
     * a shared OIDC email) is allowed for the target user's org. The per-org
     * `organization_settings.oidc_linking_enabled` takes priority; when it's
     * unset (null) we fall back to the instance `AUTH_ENABLE_OIDC_LINKING`.
     */
    private async isOidcLinkingEnabledForOrg(
        organizationUuid: string | undefined,
    ): Promise<boolean> {
        const raw = organizationUuid
            ? await this.organizationSettingsModel.get(organizationUuid)
            : {};
        return (
            resolveEffectiveOrganizationSettings(
                raw,
                getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
            ).oidcLinkingEnabled ?? false
        );
    }

    /**
     * Whether auto-linking an OIDC identity to an existing user matched by
     * verified primary email is allowed for the target user's org. The per-org
     * `organization_settings.oidc_to_email_linking_enabled` takes priority;
     * when unset (null) we fall back to `AUTH_ENABLE_OIDC_TO_EMAIL_LINKING`.
     */
    private async isOidcToEmailLinkingEnabledForOrg(
        organizationUuid: string | undefined,
    ): Promise<boolean> {
        const raw = organizationUuid
            ? await this.organizationSettingsModel.get(organizationUuid)
            : {};
        return (
            resolveEffectiveOrganizationSettings(
                raw,
                getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
            ).oidcToEmailLinkingEnabled ?? false
        );
    }

    private async loginWithOpenIdInner(
        openIdUser: OpenIdUser,
        authenticatedUser: SessionUser | undefined,
        inviteCode: string | undefined,
        refreshToken: string | undefined,
        options: LoginWithOpenIdOptions | undefined,
        context: AuthAuditContext | undefined,
    ): Promise<SessionUser> {
        if (options?.isLinkFlow && !authenticatedUser) {
            throw new AuthorizationError(
                'You must be logged in to connect a Google account',
            );
        }

        const openIdSession = await this.userModel.findSessionUserByOpenId(
            openIdUser.openId.issuer,
            openIdUser.openId.subject,
        );
        this.logger.info(
            `Existing OpenID session found: ${!!openIdSession}, Is active: ${
                openIdSession?.isActive
            }`,
        );

        if (options?.emailVerified === false && !openIdSession) {
            throw new ForbiddenError(
                'Authentication failed: email is not verified in OpenID profile.',
            );
        }

        if (
            (await this.isLoginMethodAllowed(
                openIdUser.openId.email,
                openIdUser.openId.issuerType,
            )) === false
        ) {
            this.logger.info(
                `Login method ${openIdUser.openId.issuerType} not allowed for email ${openIdUser.openId.email}`,
            );
            throw new ForbiddenError(
                `User with email ${openIdUser.openId.email} is not allowed to login with ${openIdUser.openId.issuerType}`,
            );
        }
        this.logger.info(
            `Logging with OpenId email ${openIdUser.openId.email} and groups ${
                openIdUser.openId.groups
            }, is authenticated: ${authenticatedUser !== undefined}`,
        );
        // Identity already exists. Update the identity attributes and login the user
        if (openIdSession) {
            if (
                options?.isLinkFlow &&
                openIdSession.userUuid !== authenticatedUser?.userUuid
            ) {
                throw new ForbiddenError(
                    'This Google account is already connected to another user',
                );
            }

            if (!openIdSession.isActive) {
                this.logger.info(
                    `User ${openIdSession.userUuid} account is deactivated`,
                );
                throw new DeactivatedAccountError();
            }

            const organization = await this.loginToOrganization(
                openIdSession?.userUuid,
                openIdUser.openId.issuerType,
            );
            // An organization's own SSO method may only sign in that organization's users.
            if (
                options?.ssoOrganizationUuid !== undefined &&
                options.ssoOrganizationUuid !== organization?.organizationUuid
            ) {
                this.logger.warn(
                    `Refused OpenID login: identity of user ${openIdSession.userUuid} was asserted by the SSO method of organization ${options.ssoOrganizationUuid}`,
                );
                throw new ForbiddenError('Unable to sign in with this method.');
            }
            const loginUser: SessionUser = {
                ...openIdSession,
                ...organization,
            };

            if (inviteCode) {
                const inviteLink =
                    await this.inviteLinkModel.getByCode(inviteCode);
                this.logger.info(
                    `Checking invite code - Invite email: ${inviteLink.email}, User email: ${loginUser.email}`,
                );
                if (
                    loginUser.email &&
                    inviteLink.email.toLowerCase() !==
                        loginUser.email.toLowerCase()
                ) {
                    this.logger.error(
                        `User accepted invite with wrong email ${loginUser.email} when the invited email was ${inviteLink.email}`,
                    );
                    throw new AuthorizationError(
                        `Provided email ${loginUser.email} does not match the invited email.`,
                    );
                }
            }

            if (options?.emailVerified !== false) {
                await this.openIdIdentityModel.updateIdentityByOpenId({
                    ...openIdUser.openId,
                    refreshToken,
                });
                await this.tryVerifyUserEmail(
                    loginUser,
                    openIdUser.openId.email,
                    'sso',
                );
            }
            const namedLoginUser = await this.fillMissingNamesFromGoogle(
                loginUser,
                openIdUser.openId,
            );
            this.identifyUser(namedLoginUser);
            this.analytics.track({
                userId: loginUser.userUuid,
                event: 'user.logged_in',
                properties: {
                    loginProvider: openIdUser.openId.issuerType,
                },
            });

            if (
                this.lightdashConfig.auth.enableGroupSync === true &&
                Array.isArray(openIdUser.openId.groups) &&
                openIdUser.openId.groups.length &&
                loginUser.organizationUuid &&
                this.canSyncGroupsToOrganization(
                    options,
                    loginUser.organizationUuid,
                )
            ) {
                this.logger.info(
                    `Syncing groups for user ${
                        loginUser.userUuid
                    } - Groups: ${openIdUser.openId.groups.join(', ')}`,
                );
                await this.tryAddUserToGroups({
                    userUuid: loginUser.userUuid,
                    groups: openIdUser.openId.groups,
                    organizationUuid: loginUser.organizationUuid,
                });
            }

            return namedLoginUser;
        }

        // Link the new openid identity to an existing user if they already
        // have another OIDC with the same email. Allowed instance-wide via env
        // OR per-org via organization_settings — so we resolve the candidate
        // user first, then check the effective toggle for their org.
        if (!authenticatedUser) {
            const identities =
                await this.openIdIdentityModel.findIdentitiesByEmail(
                    openIdUser.openId.email,
                );
            const identitiesUsers = uniq(
                identities.map((identity) => identity.userUuid),
            );
            this.logger.info(
                `OIDC account-linking check for ${openIdUser.openId.email} — found ${identities.length} existing identities (linking decided per-org)`,
            );
            if (identitiesUsers.length > 1) {
                this.logger.warn(
                    `Multiple openid identities found with the same email ${openIdUser.openId.email}`,
                );
            } else if (identitiesUsers.length === 1) {
                const sessionUser = await this.userModel.findSessionUserByUUID(
                    identitiesUsers[0],
                );
                const managedAzureIdentityLink =
                    options?.managedAzureIdentityLink;
                const canLinkManagedAzureIdentity =
                    managedAzureIdentityLink !== undefined &&
                    openIdUser.openId.issuerType ===
                        OpenIdIdentityIssuerType.AZUREAD &&
                    openIdUser.openId.issuer ===
                        getMicrosoftIssuer(managedAzureIdentityLink.tenantId) &&
                    !!sessionUser.organizationUuid &&
                    (managedAzureIdentityLink.organizationUuid === null ||
                        sessionUser.organizationUuid ===
                            managedAzureIdentityLink.organizationUuid) &&
                    identities.some(
                        (identity) =>
                            identity.issuerType ===
                                OpenIdIdentityIssuerType.AZUREAD &&
                            identity.issuer === openIdUser.openId.issuer &&
                            identity.email === openIdUser.openId.email,
                    );

                if (canLinkManagedAzureIdentity && !sessionUser.isActive) {
                    throw new DeactivatedAccountError();
                }

                if (
                    canLinkManagedAzureIdentity ||
                    (await this.isOidcLinkingEnabledForOrg(
                        sessionUser.organizationUuid,
                    ))
                ) {
                    this.logger.info(
                        `Linking new OpenID identity to existing user ${sessionUser.userUuid}`,
                    );

                    if (
                        this.lightdashConfig.auth.enableGroupSync === true &&
                        Array.isArray(openIdUser.openId.groups) &&
                        openIdUser.openId.groups.length &&
                        sessionUser.organizationUuid &&
                        this.canSyncGroupsToOrganization(
                            options,
                            sessionUser.organizationUuid,
                        )
                    ) {
                        this.logger.info(
                            `Syncing groups for existing user ${
                                sessionUser.userUuid
                            } - Groups: ${openIdUser.openId.groups.join(', ')}`,
                        );
                        await this.tryAddUserToGroups({
                            userUuid: sessionUser.userUuid,
                            groups: openIdUser.openId.groups,
                            organizationUuid: sessionUser.organizationUuid,
                        });
                    }

                    return this.linkOpenIdIdentityToUser(
                        sessionUser,
                        openIdUser,
                        refreshToken,
                        options?.ssoOrganizationUuid,
                    );
                }
            }
        }

        // Link the new openid identity to an existing user if they already
        // have the same verified primary email (instance env OR per-org
        // organization_settings). Otherwise, fail closed without an invite.
        if (!authenticatedUser) {
            const userWithSameEmail =
                await this.userModel.findSessionUserByPrimaryEmail(
                    openIdUser.openId.email,
                );

            if (userWithSameEmail) {
                const isLinkingEnabled =
                    await this.isOidcToEmailLinkingEnabledForOrg(
                        userWithSameEmail.organizationUuid,
                    );
                const emailStatus = await this.emailModel.getPrimaryEmailStatus(
                    userWithSameEmail.userUuid,
                );
                this.logger.info(
                    `Email status for user ${userWithSameEmail.userUuid} - Is verified: ${emailStatus.isVerified}`,
                );

                if (isLinkingEnabled && emailStatus.isVerified) {
                    if (
                        this.lightdashConfig.auth.enableGroupSync === true &&
                        Array.isArray(openIdUser.openId.groups) &&
                        openIdUser.openId.groups.length &&
                        userWithSameEmail.organizationUuid &&
                        this.canSyncGroupsToOrganization(
                            options,
                            userWithSameEmail.organizationUuid,
                        )
                    ) {
                        this.logger.info(
                            `Syncing groups for email-linked user ${
                                userWithSameEmail.userUuid
                            } - Groups: ${openIdUser.openId.groups.join(', ')}`,
                        );
                        await this.tryAddUserToGroups({
                            userUuid: userWithSameEmail.userUuid,
                            groups: openIdUser.openId.groups,
                            organizationUuid:
                                userWithSameEmail.organizationUuid,
                        });
                    }

                    return this.linkOpenIdIdentityToUser(
                        userWithSameEmail,
                        openIdUser,
                        refreshToken,
                        options?.ssoOrganizationUuid,
                    );
                }

                // Without an invite the fallthrough would collide with this
                // account in createUser: an account that never proved the
                // mailbox gives way, any other fails closed with the next step.
                if (!inviteCode) {
                    // Same rule as UserModel.deleteUnclaimedUser: an org membership or a verified primary email.
                    const isClaimed =
                        Boolean(userWithSameEmail.organizationUuid) ||
                        emailStatus.isVerified;
                    if (!isClaimed) {
                        await this.resolveSignupBasis(
                            openIdUser.openId.email,
                            context,
                        );
                    }
                    if (
                        isClaimed ||
                        !(await this.userModel.deleteUnclaimedUser(
                            userWithSameEmail.userUuid,
                        ))
                    ) {
                        throw new ForbiddenError(
                            await this.getSsoLoginCollisionMessage(
                                userWithSameEmail,
                                openIdUser.openId.email,
                                emailStatus.isVerified,
                            ),
                        );
                    }
                }
            }
        }

        // Link openid identity to currently logged in user
        if (authenticatedUser) {
            if (!options?.linkIntentConfirmed) {
                throw new ForbiddenError(
                    'To add a sign-in method, go to your account settings and select Add.',
                );
            }
            if (
                options.ssoOrganizationUuid !== undefined &&
                options.ssoOrganizationUuid !==
                    authenticatedUser.organizationUuid
            ) {
                throw new ForbiddenError(
                    'This sign-in method belongs to a different organization.',
                );
            }
            this.logger.info(
                `Linking OpenID identity to authenticated user ${authenticatedUser.userUuid}`,
            );
            if (
                this.lightdashConfig.auth.enableGroupSync === true &&
                Array.isArray(openIdUser.openId.groups) &&
                openIdUser.openId.groups.length &&
                authenticatedUser.organizationUuid &&
                this.canSyncGroupsToOrganization(
                    options,
                    authenticatedUser.organizationUuid,
                )
            ) {
                this.logger.info(
                    `Syncing groups for authenticated user ${
                        authenticatedUser.userUuid
                    } - Groups: ${openIdUser.openId.groups.join(', ')}`,
                );
                await this.tryAddUserToGroups({
                    userUuid: authenticatedUser.userUuid,
                    groups: openIdUser.openId.groups,
                    organizationUuid: authenticatedUser.organizationUuid,
                });
            }

            return this.linkOpenIdIdentityToUser(
                authenticatedUser,
                openIdUser,
                refreshToken,
                options?.ssoOrganizationUuid,
            );
        }

        // Create user
        this.logger.info(
            `Creating new user with OpenID - Email: ${openIdUser.openId.email}`,
        );
        await this.checkNewUserRegistrationAllowed(
            inviteCode,
            openIdUser.openId.email,
            context,
        );
        const createdUser = await this.activateUserWithOpenId(
            openIdUser,
            inviteCode,
            context,
            options?.ssoOrganizationUuid,
        );
        await this.tryVerifyUserEmail(
            createdUser,
            openIdUser.openId.email,
            'sso',
        );
        const allowedOrgs =
            await this.organizationModel.getAllowedOrgsForDomain(
                getEmailDomain(openIdUser.openId.email),
            );
        this.logger.info(
            `Found ${
                allowedOrgs.length
            } allowed organizations for domain ${getEmailDomain(
                openIdUser.openId.email,
            )}`,
        );

        const hasGroups =
            this.lightdashConfig.auth.enableGroupSync === true &&
            Array.isArray(openIdUser.openId.groups) &&
            openIdUser.openId.groups.length;
        let { organizationUuid } = createdUser;
        if (
            !organizationUuid &&
            !inviteCode &&
            hasGroups &&
            allowedOrgs.length === 1 &&
            this.canSyncGroupsToOrganization(
                options,
                allowedOrgs[0].organizationUuid,
            )
        ) {
            organizationUuid = allowedOrgs[0].organizationUuid;
            this.logger.info(
                `Automatically joining user '${createdUser.email}' to whitelisted organization ${organizationUuid}`,
            );
            await this.joinOrg(createdUser, organizationUuid); // Join automatically the whitelisted org so we can apply groups
        }

        if (
            hasGroups &&
            organizationUuid &&
            this.canSyncGroupsToOrganization(options, organizationUuid)
        ) {
            this.logger.info(
                `Syncing groups for new user ${
                    createdUser.userUuid
                } - Groups: ${openIdUser.openId.groups!.join(', ')}`,
            );
            await this.tryAddUserToGroups({
                userUuid: createdUser.userUuid,
                groups: openIdUser.openId.groups!,
                organizationUuid,
            });
        }

        return {
            ...createdUser,
            organizationUuid,
        };
    }

    private async activateUserWithOpenId(
        openIdUser: OpenIdUser,
        inviteCode: string | undefined,
        context: AuthAuditContext | undefined,
        ssoOrganizationUuid?: string,
    ): Promise<SessionUser> {
        if (inviteCode) {
            const user = await this.activateUserFromInvite(
                inviteCode,
                openIdUser,
                context,
                ssoOrganizationUuid,
            );
            return this.userModel.findSessionUserByUUID(user.userUuid);
        }
        const user = await this.registerUser(
            openIdUser,
            { isEmailVerified: false },
            context,
        );
        this.analytics.track({
            userId: user.userUuid,
            event: 'user.logged_in',
            properties: {
                loginProvider: openIdUser.openId.issuerType,
            },
        });
        return this.userModel.findSessionUserByUUID(user.userUuid);
    }

    async linkOpenIdIdentityToUser(
        sessionUser: SessionUser,
        openIdUser: OpenIdUser,
        refreshToken?: string,
        ssoOrganizationUuid?: string,
    ): Promise<SessionUser> {
        // Linking signs the user in, so a deactivated user must not gain a
        // new identity by matching email.
        if (!sessionUser.isActive) {
            throw new DeactivatedAccountError();
        }
        // An organization's own SSO method may only link that organization's users.
        if (
            ssoOrganizationUuid !== undefined &&
            ssoOrganizationUuid !== sessionUser.organizationUuid
        ) {
            throw new ForbiddenError('Unable to sign in with this method.');
        }
        await this.openIdIdentityModel.createIdentity({
            userId: sessionUser.userId,
            issuer: openIdUser.openId.issuer,
            subject: openIdUser.openId.subject,
            email: openIdUser.openId.email,
            issuerType: openIdUser.openId.issuerType,
            refreshToken,
            teamId: openIdUser.openId.teamId,
        });
        // Slack accounts are linked for the Slack app, not to sign in
        if (openIdUser.openId.issuerType !== OpenIdIdentityIssuerType.SLACK) {
            void this.notifyPrimaryEmailOfSecurityChange(
                sessionUser.userUuid,
                'sign_in_method_added',
            );
        }
        await this.tryVerifyUserEmail(
            sessionUser,
            openIdUser.openId.email,
            'sso',
        );
        this.analytics.track({
            userId: sessionUser.userUuid,
            event: 'user.identity_linked',
            properties: {
                loginProvider: openIdUser.openId.issuerType,
            },
        });

        if (
            this.lightdashConfig.auth.enableGroupSync &&
            Array.isArray(openIdUser.openId.groups) &&
            openIdUser.openId.groups.length &&
            sessionUser.organizationUuid
        ) {
            await this.tryAddUserToGroups({
                userUuid: sessionUser.userUuid,
                groups: openIdUser.openId.groups,
                organizationUuid: sessionUser.organizationUuid,
            });
        }

        return this.fillMissingNamesFromGoogle(sessionUser, openIdUser.openId);
    }

    /**
     * Passwordless invites and email codes activate accounts without names, so
     * a later Google sign-in fills whichever names are still blank.
     */
    async fillMissingNamesFromGoogle(
        user: SessionUser,
        openId: OpenIdUser['openId'],
    ): Promise<SessionUser> {
        if (openId.issuerType !== OpenIdIdentityIssuerType.GOOGLE) {
            return user;
        }
        const missingNames = getMissingUserNames(user, openId);
        if (!missingNames) {
            return user;
        }
        await this.userModel.updateUser(user.userUuid, undefined, missingNames);
        return { ...user, ...missingNames };
    }

    async completeUserSetup(
        user: SessionUser,
        {
            organizationName,
            firstName,
            lastName,
            jobTitle,
            isTrackingAnonymized,
            isMarketingOptedIn,
            enableEmailDomainAccess,
            howDidYouHearAboutUs,
        }: CompleteUserArgs,
    ): Promise<LightdashUser> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        if (
            (firstName !== undefined && !validateUserName(firstName)) ||
            (lastName !== undefined && !validateUserName(lastName))
        ) {
            throw new ParameterError(
                'First name and last name must not contain HTML',
            );
        }
        const auditedAbility = this.createAuditedAbility(user);
        if (organizationName) {
            if (
                auditedAbility.cannot(
                    'update',
                    subject('Organization', {
                        organizationUuid: user.organizationUuid,
                    }),
                )
            ) {
                throw new ForbiddenError();
            }

            validateOrganizationNameOrThrow(organizationName);

            await this.organizationModel.update(user.organizationUuid, {
                name: organizationName,
            });
            this.analytics.track({
                userId: user.userUuid,
                event: 'organization.updated',
                properties: {
                    type:
                        this.lightdashConfig.mode === LightdashMode.CLOUD_BETA
                            ? 'cloud'
                            : 'self-hosted',
                    organizationId: user.organizationUuid,
                    organizationName,
                    defaultProjectUuid: undefined,
                    defaultColourPaletteUpdated: false,
                    defaultProjectUuidUpdated: false,
                },
            });
            if (enableEmailDomainAccess && user.email) {
                const emailDomain = getEmailDomain(user.email);

                const error = validateOrganizationEmailDomains([emailDomain]);
                if (error) {
                    throw new ParameterError(error);
                }
                await this.organizationAllowedEmailDomainsModel.upsertAllowedEmailDomains(
                    {
                        organizationUuid: user.organizationUuid,
                        emailDomains: [emailDomain],
                        role: OrganizationMemberRole.VIEWER,
                        projects: [],
                    },
                );
            }
        }
        const answer =
            typeof howDidYouHearAboutUs === 'string'
                ? howDidYouHearAboutUs.trim().slice(0, 1000)
                : undefined;
        const completeUser = await this.userModel.updateUser(
            user.userUuid,
            undefined,
            {
                firstName: firstName?.trim(),
                lastName: lastName?.trim(),
                isSetupComplete: true,
                isTrackingAnonymized,
                isMarketingOptedIn,
                howDidYouHearAboutUs: answer,
            },
        );

        if (answer !== undefined) {
            this.analytics.track({
                event: 'hear_about_us.submitted',
                userId: completeUser.userUuid,
                properties: {
                    organizationId: user.organizationUuid,
                    onboardingFlow: 'new',
                    answered: answer.length > 0,
                    answer: answer.length > 0 ? answer : null,
                },
            });
        }

        this.identifyUser(completeUser);
        this.analytics.track({
            event: 'user.updated',
            userId: completeUser.userUuid,
            properties: {
                ...completeUser,
                updatedUserId: completeUser.userUuid,
                organizationId: completeUser.organizationUuid,
                jobTitle,
                context: 'complete_setup',
            },
        });
        return completeUser;
    }

    async getLinkedIdentities({
        userId,
    }: Pick<SessionUser, 'userId'>): Promise<
        Record<OpenIdIdentitySummary['issuerType'], OpenIdIdentitySummary[]>
    > {
        return this.openIdIdentityModel.getIdentitiesByUserId(userId);
    }

    async deleteLinkedIdentity(
        user: SessionUser,
        openIdentity: DeleteOpenIdentity,
    ): Promise<void> {
        if (
            !isNonEmptyString(openIdentity?.issuer) ||
            !isNonEmptyString(openIdentity?.email)
        ) {
            throw new ParameterError('Issuer and email are required');
        }
        const userIdentity = await this.openIdIdentityModel.getIdentity(
            user.userId,
            openIdentity.issuer,
            openIdentity.email,
        );
        await this.openIdIdentityModel.deleteIdentity(
            user.userId,
            openIdentity.issuer,
            openIdentity.email,
        );
        if (userIdentity.issuerType !== OpenIdIdentityIssuerType.SLACK) {
            void this.notifyPrimaryEmailOfSecurityChange(
                user.userUuid,
                'sign_in_method_removed',
            );
        }
        this.analytics.track({
            userId: user.userUuid,
            event: 'user.identity_removed',
            properties: {
                loginProvider: userIdentity.issuerType,
            },
        });
    }

    async getInviteLink(inviteCode: string): Promise<InviteLink> {
        return this.inviteLinkModel.getByCode(inviteCode);
    }

    private async isInviteLinkActivationAllowed(
        email: string,
    ): Promise<boolean> {
        // One-click activation creates a signed-in session without an IdP
        // challenge, so it follows the same policy as local authentication.
        return this.isLoginMethodAllowed(email, LocalIssuerTypes.EMAIL);
    }

    // The invited user already has an account that can sign in: a verified
    // primary email, a password, or an SSO identity. Setting credentials on, or
    // signing in as, such an account from the bearer invite code is rejected in
    // activateUserFromInviteLink, so the invite page uses this to offer sign-in
    // instead of a failing one-click / password action.
    private async inviteTargetCanAlreadySignIn(
        userUuid: string,
    ): Promise<boolean> {
        const [emailStatus, hasPassword, hasOpenIdIdentity] = await Promise.all(
            [
                this.emailModel.getPrimaryEmailStatus(userUuid),
                this.userModel.hasPassword(userUuid),
                this.userModel.hasOpenIdIdentity(userUuid),
            ],
        );
        return emailStatus.isVerified || hasPassword || hasOpenIdIdentity;
    }

    async getInviteLinkWithAuthenticationOptions(
        inviteCode: string,
    ): Promise<InviteLinkWithAuthenticationOptions> {
        const inviteLink = await this.getInviteLink(inviteCode);
        const [loginOptions, localLoginAllowed, accountAlreadyExists] =
            await Promise.all([
                this.getLoginOptions(inviteLink.email),
                this.isLoginMethodAllowed(
                    inviteLink.email,
                    LocalIssuerTypes.EMAIL,
                ),
                this.inviteTargetCanAlreadySignIn(inviteLink.userUuid),
            ]);
        // An existing account can only accept by signing in (SSO still works),
        // so password signup and one-click activation would 403: hide them.
        const allowPasswordSignup = localLoginAllowed && !accountAlreadyExists;
        const allowOneClickActivation = allowPasswordSignup;

        return {
            ...inviteLink,
            authentication: {
                allowOneClickActivation,
                allowPasswordSignup,
                accountAlreadyExists,
                ssoProviders: loginOptions.showOptions.filter(
                    isOpenIdIdentityIssuerType,
                ),
            },
        };
    }

    async loginWithPassword(
        email: string,
        password: string,
        context?: AuthAuditContext,
        recaptchaToken?: string,
    ): Promise<LightdashUser> {
        const emitFailure = (reason: string) =>
            emitAuthAuditEvent({
                actor: createUnknownAuthActor(email),
                action: 'login',
                resourceType: 'Session',
                status: 'denied',
                reason,
                metadata: { loginProvider: 'password' },
                context,
            });

        if (!(await this.isLoginMethodAllowed(email, LocalIssuerTypes.EMAIL))) {
            const reason = this.lightdashConfig.auth
                .disablePasswordAuthentication
                ? 'Password credentials are not allowed'
                : ORGANIZATION_SSO_REQUIRED_MESSAGE;
            emitFailure(reason);
            throw new ForbiddenError(reason);
        }

        try {
            await verifyRecaptchaIfEnabled(
                this.lightdashConfig,
                recaptchaToken,
                'password_login',
            );
        } catch (error) {
            emitFailure(
                error instanceof ForbiddenError
                    ? 'CAPTCHA verification failed'
                    : 'CAPTCHA verification unavailable',
            );
            throw error;
        }

        try {
            // TODO: move to authorization service layer
            // TODO we should probably remove the organization from the model
            const { sessionVersion, ...user } =
                await this.userModel.getUserByPrimaryEmailAndPassword(
                    email,
                    password,
                );
            if (!user.isActive) {
                throw new DeactivatedAccountError();
            }
            const userOrganization = await this.loginToOrganization(
                user.userUuid,
                LocalIssuerTypes.EMAIL,
            );
            const userWithOrganization = {
                ...user,
                ...userOrganization,
            };
            // A password changed after this check must end the new session
            setObservedSessionVersion(userWithOrganization, sessionVersion);
            this.identifyUser(userWithOrganization);
            this.analytics.track({
                userId: user.userUuid,
                event: 'user.logged_in',
                properties: {
                    loginProvider: 'password',
                },
            });
            emitAuthAuditEvent({
                actor: createActorFromUser(userWithOrganization),
                action: 'login',
                resourceType: 'Session',
                status: 'allowed',
                organizationUuid: userWithOrganization.organizationUuid,
                metadata: { loginProvider: 'password' },
                context,
            });
            return userWithOrganization;
        } catch (e) {
            if (e instanceof NotFoundError) {
                emitFailure('Email and password not recognized');
                throw new AuthorizationError(
                    'Email and password not recognized',
                );
            }
            if (e instanceof DeactivatedAccountError) {
                emitFailure('Account is deactivated');
            } else if (e instanceof AuthorizationError) {
                emitFailure('Email and password not recognized');
            } else if (e instanceof ForbiddenError) {
                emitFailure('Login not permitted for this account');
            } else if (e instanceof PasswordLoginBlockedError) {
                emitFailure('Account is locked after failed logins');
                if (e instanceof PasswordLoginLockStartedError) {
                    this.emitEmailTargetAuditEvent({
                        action: 'account_locked',
                        email,
                        deniedReason: 'failed_password_attempts',
                        target: e.target,
                        context,
                    });
                }
            } else {
                emitFailure('Login failed');
            }
            throw e;
        }
    }

    async hasPassword(user: SessionUser): Promise<boolean> {
        return this.userModel.hasPassword(user.userUuid);
    }

    async updatePassword(
        user: SessionUser,
        data: { password: string; newPassword: string },
        context?: AuthAuditContext,
    ): Promise<void> {
        if (typeof data?.newPassword !== 'string') {
            throw new ParameterError('New password is required');
        }
        if (
            typeof data.password !== 'string' &&
            (await this.userModel.hasPassword(user.userUuid))
        ) {
            throw new ParameterError('Current password is required');
        }
        // A copied session must not outlive the password it was made with
        const { hadPassword, primaryEmail } =
            await this.userModel.setPasswordAndEndSessions(
                user.userUuid,
                data.newPassword,
                {
                    // A user without a password sets their first one
                    currentPassword:
                        typeof data.password === 'string' ? data.password : '',
                },
            );
        if (primaryEmail) {
            void this.notifyAccountSecurityChange(
                user.userUuid,
                primaryEmail,
                hadPassword ? 'password_changed' : 'password_added',
            );
        }
        emitAuthAuditEvent({
            actor: createActorFromUser(user),
            action: 'password_change',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid: user.organizationUuid,
            metadata: { sessionsEnded: true },
            context,
        });
        this.analytics.track({
            userId: user.userUuid,
            event: 'password.updated',
        });
    }

    async signOutEverywhere(
        user: SessionUser,
        context?: AuthAuditContext,
    ): Promise<void> {
        await this.userModel.endSessions(user.userUuid);
        void this.notifyPrimaryEmailOfSecurityChange(
            user.userUuid,
            'signed_out_everywhere',
        );
        emitAuthAuditEvent({
            actor: createActorFromUser(user),
            action: 'sign_out_everywhere',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid: user.organizationUuid,
            context,
        });
    }

    async signOutOrganizationMember(
        user: SessionUser,
        memberUserUuid: string,
        context?: AuthAuditContext,
    ): Promise<void> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const { organizationUuid } = user;
        if (
            this.createAuditedAbility(user).cannot(
                'update',
                subject('OrganizationMemberProfile', {
                    organizationUuid,
                    metadata: { userUuid: memberUserUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        // Throws when the user is not a member of this organization
        await this.organizationMemberProfileModel.getOrganizationMemberByUuid(
            organizationUuid,
            memberUserUuid,
        );
        await this.userModel.endSessions(memberUserUuid);
        void this.notifyPrimaryEmailOfSecurityChange(
            memberUserUuid,
            memberUserUuid === user.userUuid
                ? 'signed_out_everywhere'
                : 'signed_out_by_admin',
        );
        emitAuthAuditEvent({
            actor: createActorFromUser(user),
            action: 'sign_out_everywhere',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid,
            metadata: { targetUserUuid: memberUserUuid },
            context,
        });
    }

    async signOutAllOrganizationMembers(
        user: SessionUser,
        context?: AuthAuditContext,
    ): Promise<void> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const { organizationUuid } = user;
        if (
            this.createAuditedAbility(user).cannot(
                'manage',
                subject('OrganizationMemberProfile', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const usersSignedOut =
            await this.userModel.endSessionsOfOrganization(organizationUuid);
        emitAuthAuditEvent({
            actor: createActorFromUser(user),
            action: 'sign_out_everywhere',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid,
            metadata: { allMembers: true, usersSignedOut },
            context,
        });
    }

    async updateUser(
        user: SessionUser,
        data: Partial<UpdateUserArgs>,
        context?: AuthAuditContext,
        {
            sessionId,
            onSessionEnded,
        }: {
            /** The session making the change. */
            sessionId?: string;
            /**
             * Called when an email change ended that session with all the
             * others, with the session version the change moved to.
             */
            onSessionEnded?: (sessionVersion: number) => Promise<void>;
        } = {},
    ): Promise<LightdashUser> {
        // Addresses match whatever their case, so a new casing is no change
        const newEmail =
            data.email && user.email?.toLowerCase() !== data.email.toLowerCase()
                ? data.email.toLowerCase()
                : undefined;

        // The profile form always sends the email, so refuse only a new one
        if (newEmail && user.impersonation) {
            throw new ForbiddenError(
                'Email cannot be changed while impersonating a user',
            );
        }

        if (
            (data.firstName !== undefined &&
                !validateUserName(data.firstName)) ||
            (data.lastName !== undefined && !validateUserName(data.lastName))
        ) {
            throw new ParameterError(
                'First name and last name must not contain HTML',
            );
        }

        if (data.email !== undefined && !validateEmail(data.email)) {
            throw new ParameterError(`Invalid email: ${data.email}`);
        }

        if (
            data.timezone !== undefined &&
            data.timezone !== null &&
            !isValidTimezone(data.timezone)
        ) {
            throw new ParameterError(`Invalid timezone: ${data.timezone}`);
        }

        if (
            data.avatarGradient !== undefined &&
            data.avatarGradient !== null &&
            !isUserAvatarColorValue(data.avatarGradient)
        ) {
            throw new ParameterError(
                `Invalid avatar gradient: ${data.avatarGradient}`,
            );
        }

        // The update deletes the old address, so read it first
        const previousEmailStatus =
            newEmail && user.email
                ? await this.emailModel.getPrimaryEmailStatus(user.userUuid)
                : undefined;

        const { endedCallerSessionAtVersion, ...updatedUser } =
            await this.userModel.updateUser(
                user.userUuid,
                user.email,
                {
                    firstName: data.firstName,
                    lastName: data.lastName,
                    email: newEmail,
                    isMarketingOptedIn: data.isMarketingOptedIn,
                    isTrackingAnonymized: data.isTrackingAnonymized,
                    timezone: data.timezone,
                    avatarGradient: data.avatarGradient,
                },
                false,
                { endSessionsOnEmailChange: true, callerSessionId: sessionId },
            );
        // Before anything that can fail: the caller must not be signed out
        // by a change that is already saved
        if (endedCallerSessionAtVersion !== undefined) {
            await onSessionEnded?.(endedCallerSessionAtVersion);
        }
        if (newEmail) {
            emitAuthAuditEvent({
                actor: createActorFromUser(user),
                action: 'email_change',
                resourceType: 'User',
                status: 'allowed',
                organizationUuid: user.organizationUuid,
                metadata: {
                    email: newEmail,
                    previousEmail: user.email?.toLowerCase(),
                    userUuid: user.userUuid,
                    sessionsEnded: true,
                },
                context,
            });
        }
        this.identifyUser(updatedUser);
        this.analytics.track({
            userId: updatedUser.userUuid,
            event: 'user.updated',
            properties: {
                ...updatedUser,
                updatedUserId: updatedUser.userUuid,
                organizationId: updatedUser.organizationUuid,
                context: 'update_self',
            },
        });

        // An unverified address may belong to someone else. Not awaited: slow
        // SMTP retries must not delay the code for the new address.
        if (previousEmailStatus?.isVerified) {
            void this.notifyAccountSecurityChange(
                user.userUuid,
                previousEmailStatus.email,
                'email_changed',
            );
        }

        if (newEmail) {
            await this.sendOneTimePasscodeToPrimaryEmail(
                updatedUser,
                'email_change',
            );
        }

        return updatedUser;
    }

    /** Never throws: the change it reports has already been saved. */
    private async notifyAccountSecurityChange(
        userUuid: string,
        recipient: string,
        change: AccountSecurityChange,
        details: { personalAccessTokenUuid?: string } = {},
    ): Promise<void> {
        if (!this.emailClient.canSendEmail()) {
            return;
        }
        try {
            await this.emailClient.sendAccountSecurityEmail({
                recipient,
                change,
                changedAt: new Date(),
                ...details,
            });
        } catch (error) {
            this.logger.error('Failed to send account security email', {
                error: getErrorMessage(error),
                userUuid,
                change,
            });
        }
    }

    /** Reads the address now: a cached session can hold an old one. Never throws. */
    async notifyPrimaryEmailOfSecurityChange(
        userUuid: string,
        change: AccountSecurityChange,
        details?: { personalAccessTokenUuid?: string },
    ): Promise<void> {
        if (!this.emailClient.canSendEmail()) {
            return;
        }
        try {
            const { email } =
                await this.emailModel.getPrimaryEmailStatus(userUuid);
            await this.notifyAccountSecurityChange(
                userUuid,
                email,
                change,
                details,
            );
        } catch (error) {
            this.logger.error('Failed to find address for security email', {
                error: getErrorMessage(error),
                userUuid,
                change,
            });
        }
    }

    async updateAvatar(
        user: SessionUser,
        body: Buffer,
    ): Promise<{ avatarUrl: string }> {
        const { image, contentHash } = await processAvatarImage(body);
        await this.userAvatarModel.upsert(user.userUuid, image, contentHash);
        this.userModel.invalidateSessionUserCache(user.userUuid);
        this.analytics.track({
            userId: user.userUuid,
            event: 'user_avatar.updated',
            properties: {
                organizationId: user.organizationUuid,
            },
        });
        return { avatarUrl: getUserAvatarUrl(user.userUuid, contentHash) };
    }

    async getOnboarding(account: RegisteredAccount): Promise<UserOnboarding> {
        const completed = await this.userOnboardingModel.findCompletedTours(
            account.user.userUuid,
        );
        return {
            completedTours: Object.fromEntries(
                USER_ONBOARDING_TOURS.map((tour) => [
                    tour,
                    completed[tour] === true,
                ]),
            ) as Record<UserOnboardingTour, boolean>,
        };
    }

    async completeOnboardingTour(
        account: RegisteredAccount,
        tour: UserOnboardingTour,
    ): Promise<void> {
        await this.userOnboardingModel.completeTour(
            account.user.userUuid,
            tour,
        );
    }

    /**
     * Learn walkthrough progress for the caller (CS-186): what the library
     * shows as complete, started, and up next, from any browser.
     */
    async getLearnProgress(account: RegisteredAccount): Promise<LearnProgress> {
        return this.userLearnProgressModel.get(account.user.userUuid);
    }

    async markLearnScopeStarted(
        account: RegisteredAccount,
        scope: string,
    ): Promise<LearnProgress> {
        UserService.assertLearnScope(scope);
        await this.userLearnProgressModel.markStarted(
            account.user.userUuid,
            scope,
        );
        return this.userLearnProgressModel.get(account.user.userUuid);
    }

    async markLearnScopeCompleted(
        account: RegisteredAccount,
        scope: string,
    ): Promise<LearnProgress> {
        UserService.assertLearnScope(scope);
        await this.userLearnProgressModel.markCompleted(
            account.user.userUuid,
            scope,
        );
        return this.userLearnProgressModel.get(account.user.userUuid);
    }

    /**
     * Progress a browser kept before the instance did, taken in once. Only
     * registry scopes count, so a client cannot inflate its counts with
     * invented names; anything else in the body is dropped, not rejected,
     * because a retired module's scope is a legitimate leftover.
     */
    async mergeLearnProgress(
        account: RegisteredAccount,
        progress: LearnProgress,
    ): Promise<LearnProgress> {
        const known = UserService.learnScopeNames();
        const keep = (scopes: unknown): string[] =>
            Array.isArray(scopes)
                ? scopes.filter(
                      (scope): scope is string =>
                          typeof scope === 'string' && known.has(scope),
                  )
                : [];
        const lastStarted =
            typeof progress.lastStarted === 'string' &&
            known.has(progress.lastStarted)
                ? progress.lastStarted
                : null;
        await this.userLearnProgressModel.merge(account.user.userUuid, {
            completed: keep(progress.completed),
            started: keep(progress.started),
            lastStarted,
        });
        return this.userLearnProgressModel.get(account.user.userUuid);
    }

    /**
     * What Learn keeps progress for: every registry scope, and the developer
     * lessons, which are docs pages rather than scopes.
     */
    private static learnScopeNames(): Set<string> {
        return new Set([
            ...getScopes({ isEnterprise: true }).map((scope) => scope.name),
            ...LEARN_LESSON_IDS,
        ]);
    }

    private static assertLearnScope(scope: string): void {
        if (!UserService.learnScopeNames().has(scope)) {
            throw new ParameterError(`Unknown Learn scope: ${scope}`);
        }
    }

    async deleteAvatar(user: SessionUser): Promise<void> {
        await this.userAvatarModel.delete(user.userUuid);
        this.userModel.invalidateSessionUserCache(user.userUuid);
    }

    async getAvatarImage(
        actor: SessionUser,
        userUuid: string,
        contentHash: string,
    ): Promise<Buffer> {
        const target = await this.userModel.getUserDetailsByUuid(userUuid);
        if (
            !actor.organizationUuid ||
            actor.organizationUuid !== target.organizationUuid
        ) {
            throw new ForbiddenError();
        }
        return this.userAvatarModel.getImage(userUuid, contentHash);
    }

    async registerOrActivateUser(
        user: RegisterOrActivateUser,
        context?: AuthAuditContext,
    ): Promise<SessionUser> {
        let lightdashUser;
        if (
            !isEmailOnlyUser(user) &&
            (!validateUserName(user.firstName) ||
                !validateUserName(user.lastName))
        ) {
            throw new ParameterError(
                'First name and last name must not contain HTML',
            );
        }

        if (hasInviteCode(user)) {
            lightdashUser = await this.activateUserFromInvite(
                user.inviteCode,
                {
                    firstName: user.firstName,
                    lastName: user.lastName,
                    password: user.password,
                },
                context,
            );
        } else {
            // With an email server, accounts only exist once the email is
            // verified: sign-up goes through createPendingSignup instead.
            if (this.lightdashConfig.smtp) {
                // This refusal comes before the mode check, so record it here.
                if (this.lightdashConfig.signupMode === SignupMode.CLOSED) {
                    emitAuthAuditEvent({
                        actor: createUnknownAuthActor(user.email),
                        action: 'signup_denied',
                        resourceType: 'User',
                        status: 'denied',
                        metadata: {
                            email: user.email,
                            signupMode: this.lightdashConfig.signupMode,
                        },
                        context,
                    });
                }
                throw new ForbiddenError(
                    'Signing up requires email verification. Reload the page and try again.',
                );
            }
            if (!('password' in user)) {
                throw new ForbiddenError(
                    'Email-only signup requires an email server to be configured',
                );
            }
            await this.checkNewUserRegistrationAllowed(
                undefined,
                user.email,
                context,
            );
            await this.verifyRecaptchaWithAudit({
                recaptchaToken: user.recaptchaToken,
                recaptchaAction: 'signup_password',
                auditAction: 'signup_denied',
                email: user.email,
                context,
            });

            lightdashUser = await this.registerUser(
                {
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    password: user.password,
                },
                { isEmailVerified: false },
                context,
            );
        }

        return this.userModel.findSessionUserByUUID(lightdashUser.userUuid);
    }

    // An email is claimed once its account joined an organization or proved
    // ownership of the mailbox. Anything else may be replaced by the owner.
    private async isEmailClaimed(email: string): Promise<boolean> {
        const user = await this.userModel.findUserByEmail(email);
        if (!user) return false;
        if (user.organizationUuid) return true;
        const emailStatus = await this.emailModel.getPrimaryEmailStatus(
            user.userUuid,
        );
        return emailStatus.isVerified;
    }

    /**
     * First step of self-serve sign-up: emails a one-time passcode without
     * creating a user. The account is created by verifyPendingSignup.
     */
    async createPendingSignup(
        email: string,
        recaptchaToken?: string,
        context?: AuthAuditContext,
    ): Promise<PendingSignup> {
        if (!this.lightdashConfig.smtp) {
            throw new ForbiddenError(
                'Email verification requires an email server to be configured',
            );
        }
        const normalizedEmail = email.toLowerCase();
        await this.verifyRecaptchaWithAudit({
            recaptchaToken,
            recaptchaAction: 'signup_email_otp_request',
            auditAction: 'signup_denied',
            email: normalizedEmail,
            context,
        });
        await this.checkNewUserRegistrationAllowed(
            undefined,
            normalizedEmail,
            context,
        );
        await this.assertSelfSignupEmailAllowed(normalizedEmail);
        if (
            !(await this.isLoginMethodAllowed(
                normalizedEmail,
                LocalIssuerTypes.EMAIL,
            ))
        ) {
            throw new ForbiddenError(
                `User with email ${normalizedEmail} is not allowed to login with password`,
            );
        }
        if (await this.isEmailClaimed(normalizedEmail)) {
            throw new AlreadyExistsError(
                `Email ${normalizedEmail} already in use`,
            );
        }

        const passcode = this.generateOneTimePasscode();
        const pendingSignup = await this.pendingSignupModel.createWithinLimit(
            { email: normalizedEmail, passcode },
            {
                maxSignups: this.pendingSignupMaxPerWindow,
                windowSeconds: this.pendingSignupWindowSeconds,
            },
        );
        if (!pendingSignup) {
            this.emitEmailTargetAuditEvent({
                action: 'signup_denied',
                email: normalizedEmail,
                deniedReason: 'email_rate_limit',
                context,
            });
            throw new TooManyRequestsError(
                'Too many sign-up attempts for this email. Try again later.',
            );
        }
        // After the per-email limit, so requests it refuses never hold a
        // shared slot that another email could have used
        let reservation;
        try {
            reservation = await this.reserveSignupRateLimits(
                normalizedEmail,
                context,
            );
        } catch (e) {
            await this.pendingSignupModel.delete(
                pendingSignup.pendingSignupUuid,
            );
            throw e;
        }
        try {
            await this.emailClient.sendOneTimePasscodeEmail({
                recipient: pendingSignup.email,
                passcode,
            });
        } catch (e) {
            // No email went out: a failed send must not use up the limits
            try {
                await this.pendingSignupModel.delete(
                    pendingSignup.pendingSignupUuid,
                );
            } finally {
                await reservation.release();
            }
            throw e;
        }
        this.emitEmailTargetAuditEvent({
            action: 'signup_started',
            email: normalizedEmail,
            context,
        });
        return {
            pendingSignupUuid: pendingSignup.pendingSignupUuid,
            email: pendingSignup.email,
            expiresAt: this.otpExpirationDate(pendingSignup.createdAt),
        };
    }

    // Requests made without a session, recorded by the email they target so
    // one query can list everything tried against an address
    private emitEmailTargetAuditEvent({
        action,
        email,
        deniedReason,
        target: account,
        context,
    }: {
        action:
            | 'signup_denied'
            | 'signup_started'
            | 'signup_verification'
            | 'login_code_request'
            | 'password_reset_request'
            | 'account_locked';
        email: string | undefined;
        deniedReason?: string;
        target?: { userUuid: string; organizationUuid?: string };
        context: AuthAuditContext | undefined;
    }) {
        // Only a real address is kept, in one casing: the field can hold
        // anything a caller typed, and addresses match whatever their case
        const target =
            email !== undefined && getEmailSchema().safeParse(email).success
                ? email.toLowerCase()
                : undefined;
        emitAuthAuditEvent({
            actor: createUnknownAuthActor(target ?? 'unknown'),
            action,
            resourceType: 'User',
            status: deniedReason === undefined ? 'allowed' : 'denied',
            reason: deniedReason,
            organizationUuid: account?.organizationUuid,
            metadata: {
                email: target,
                ...(action.startsWith('signup') && {
                    signupMode: this.lightdashConfig.signupMode,
                }),
                ...(account && { userUuid: account.userUuid }),
            },
            context,
        });
    }

    // A request the CAPTCHA refuses is still recorded against its target
    private async verifyRecaptchaWithAudit({
        recaptchaToken,
        recaptchaAction,
        auditAction,
        email,
        context,
    }: {
        recaptchaToken: string | undefined;
        recaptchaAction: Parameters<typeof verifyRecaptchaIfEnabled>[2];
        auditAction:
            | 'signup_denied'
            | 'login_code_request'
            | 'password_reset_request';
        email: string | undefined;
        context: AuthAuditContext | undefined;
    }) {
        try {
            await verifyRecaptchaIfEnabled(
                this.lightdashConfig,
                recaptchaToken,
                recaptchaAction,
            );
        } catch (e) {
            // Refused by the check, or the check itself could not be reached
            const isRefusal = e instanceof ForbiddenError;
            this.emitEmailTargetAuditEvent({
                action: auditAction,
                email,
                deniedReason: isRefusal
                    ? 'captcha_failed'
                    : 'captcha_unavailable',
                context,
            });
            throw e;
        }
    }

    /**
     * Counts one sign-up against its email domain and against the instance.
     * The per-email limit alone lets many addresses on one domain each start
     * a sign-up. Public providers are skipped per domain: their users are
     * unrelated people.
     */
    private async reserveSignupRateLimits(
        email: string,
        context: AuthAuditContext | undefined,
    ): Promise<{ release: () => Promise<void> }> {
        const { maxPerDomainPerHour, maxPerInstancePerHour } =
            this.lightdashConfig.signupRateLimits;
        const domain = getEmailDomain(email);
        const limits = [
            {
                reason: 'domain_rate_limit',
                key: `signup_domain:${domain}`,
                maxEvents: isPublicEmailProviderDomain(domain)
                    ? 0
                    : maxPerDomainPerHour,
            },
            {
                reason: 'instance_rate_limit',
                key: 'signup_instance',
                maxEvents: maxPerInstancePerHour,
            },
        ].filter((limit) => limit.maxEvents > 0);

        const releases: Array<() => Promise<void>> = [];
        const release = async () => {
            await Promise.all(releases.map((r) => r()));
        };
        for await (const limit of limits) {
            const reservation = await this.reserveAuthRateLimit(limit.key, [
                { maxEvents: limit.maxEvents, windowSeconds: 60 * 60 },
            ]);
            if (!reservation.isAllowed) {
                await release();
                emitAuthAuditEvent({
                    actor: createUnknownAuthActor(email),
                    action: 'signup_denied',
                    resourceType: 'User',
                    status: 'denied',
                    reason: limit.reason,
                    metadata: {
                        email,
                        signupMode: this.lightdashConfig.signupMode,
                    },
                    context,
                });
                throw new TooManyRequestsError(
                    'Too many sign-up attempts. Try again later.',
                );
            }
            releases.push(reservation.release);
        }
        return { release };
    }

    /**
     * Second step of self-serve sign-up: the passcode proves ownership of the
     * mailbox, so the account is created with a verified email.
     */
    async verifyPendingSignup(
        pendingSignupUuid: UUID,
        passcode: string,
        context?: AuthAuditContext,
    ): Promise<SessionUser> {
        const attempt = await this.pendingSignupModel.attemptPasscode(
            pendingSignupUuid,
            passcode,
            {
                maxAttempts: this.emailOneTimePasscodeMaxAttempts,
                expirySeconds: this.emailOneTimePasscodeExpirySeconds,
            },
        );
        if (!attempt) {
            const pendingSignup =
                await this.pendingSignupModel.find(pendingSignupUuid);
            const isOutOfAttempts =
                pendingSignup !== undefined &&
                !this.isOtpExpired(pendingSignup.createdAt);
            this.emitEmailTargetAuditEvent({
                action: 'signup_verification',
                email: pendingSignup?.email,
                deniedReason: isOutOfAttempts ? 'out_of_attempts' : 'expired',
                context,
            });
            throw new AuthorizationError(
                isOutOfAttempts
                    ? 'Too many attempts. Send a new code to try again.'
                    : 'This code has expired. Send a new one.',
            );
        }
        if (!attempt.isPasscodeValid) {
            const attemptsLeft =
                this.emailOneTimePasscodeMaxAttempts -
                attempt.pendingSignup.numberOfAttempts;
            this.emitEmailTargetAuditEvent({
                action: 'signup_verification',
                email: attempt.pendingSignup.email,
                deniedReason: 'wrong_code',
                context,
            });
            throw new AuthorizationError(
                attemptsLeft > 0
                    ? `Wrong code. ${attemptsLeft} attempt${
                          attemptsLeft > 1 ? 's' : ''
                      } left.`
                    : 'Too many attempts. Send a new code to try again.',
            );
        }

        const { email } = attempt.pendingSignup;
        await this.checkNewUserRegistrationAllowed(undefined, email, context);
        // An account that never proved this mailbox gives way to its owner.
        const existingUser = await this.userModel.findUserByEmail(email);
        if (
            existingUser &&
            !(await this.userModel.deleteUnclaimedUser(existingUser.userUuid))
        ) {
            throw new AlreadyExistsError(`Email ${email} already in use`);
        }
        const user = await this.registerUser(
            { firstName: '', lastName: '', email },
            { isEmailVerified: true },
            context,
        );
        await this.pendingSignupModel.deleteAllByEmail(email);
        this.analytics.track({
            event: 'user.logged_in',
            userId: user.userUuid,
            properties: {
                loginProvider: 'email_otp',
            },
        });
        return this.userModel.findSessionUserByUUID(user.userUuid);
    }

    private async assertSelfSignupEmailAllowed(email: string) {
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.BlockPersonalEmailSignup,
        });
        if (!enabled) return;
        let domain: string;
        try {
            domain = getEmailDomain(email);
        } catch {
            throw new ParameterError('Invalid email address');
        }
        if (isPublicEmailProviderDomain(domain)) {
            throw new ForbiddenError(
                "You can't sign up with a personal email. Use your work email.",
            );
        }
    }

    // Only creates accounts without an invite; every self-serve sign-up ends here.
    private async registerUser(
        createUser: CreateUserArgs | CreatePasswordlessUserArgs | OpenIdUser,
        { isEmailVerified }: { isEmailVerified: boolean },
        context: AuthAuditContext | undefined,
    ) {
        const signupEmail = isOpenIdUser(createUser)
            ? createUser.openId.email
            : createUser.email;
        const basis = await this.resolveSignupBasis(signupEmail, context);
        await this.assertSelfSignupEmailAllowed(signupEmail);
        if (isOpenIdUser(createUser)) {
            if (
                (await this.isLoginMethodAllowed(
                    createUser.openId.email,
                    createUser.openId.issuerType,
                )) === false
            ) {
                throw new ForbiddenError(
                    `User with email ${createUser.openId.email} is not allowed to login with ${createUser.openId.issuerType}`,
                );
            }
        } else if (
            (await this.isLoginMethodAllowed(
                createUser.email,
                LocalIssuerTypes.EMAIL,
            )) === false
        ) {
            throw new ForbiddenError(
                `User with email ${createUser.email} is not allowed to login with password`,
            );
        }

        let userConnectionType:
            | 'password'
            | 'email_only'
            | OpenIdIdentityIssuerType;
        if (isOpenIdUser(createUser)) {
            userConnectionType = createUser.openId.issuerType;
        } else if ('password' in createUser) {
            userConnectionType = 'password';
        } else {
            userConnectionType = 'email_only';
        }

        const user = await this.userModel.createUser(
            createUser,
            true,
            false,
            isEmailVerified,
        );
        emitAuthAuditEvent({
            actor: createUnknownAuthActor(signupEmail),
            action: 'user_created',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid: user.organizationUuid,
            metadata: {
                email: signupEmail,
                basis,
                signupMode: this.lightdashConfig.signupMode,
                userUuid: user.userUuid,
            },
            context,
        });
        this.identifyUser({
            ...user,
            isMarketingOptedIn: user.isMarketingOptedIn,
        });
        this.analytics.track({
            event: 'user.created',
            userId: user.userUuid,
            properties: {
                context: 'registration',
                createdUserId: user.userUuid,
                organizationId: user.organizationUuid,
                userConnectionType,
                onboardingFlow: 'new',
                isOrganizationCreator: true,
            },
        });
        this.analytics.track({
            event: 'onboarding.step_completed',
            userId: user.userUuid,
            properties: {
                step: 'signup',
                stepIndex: 1,
                onboardingFlow: 'new',
                organizationId: user.organizationUuid,
            },
        });
        if (isOpenIdUser(createUser)) {
            this.analytics.track({
                userId: user.userUuid,
                event: 'user.identity_linked',
                properties: {
                    loginProvider: createUser.openId.issuerType,
                },
            });
        } else if (isEmailVerified) {
            this.trackUserEmailVerified(user, createUser.email, 'otp');
        } else {
            await this.sendOneTimePasscodeToPrimaryEmail(
                user,
                'signup_verification',
            );
        }
        return user;
    }

    async verifyPasswordResetLink(code: string): Promise<void> {
        const link = await this.passwordResetLinkModel.getByCode(code);
        if (link.isExpired) {
            try {
                await this.passwordResetLinkModel.deleteByCode(link.code);
            } catch (e) {
                throw new NotFoundError('Password reset link not found');
            }
            throw new NotFoundError('Password reset link expired');
        }
    }

    private async assertPasswordAuthenticationAllowed(
        email: string,
    ): Promise<void> {
        if (!(await this.isLoginMethodAllowed(email, LocalIssuerTypes.EMAIL))) {
            throw new ForbiddenError(
                this.lightdashConfig.auth.disablePasswordAuthentication
                    ? 'Password credentials are not allowed'
                    : ORGANIZATION_SSO_REQUIRED_MESSAGE,
            );
        }
    }

    async recoverPassword(
        data: CreatePasswordResetLink,
        context?: AuthAuditContext,
    ): Promise<void> {
        if (!isNonEmptyString(data?.email)) {
            throw new ParameterError('Email is required');
        }
        await this.verifyRecaptchaWithAudit({
            recaptchaToken: data.recaptchaToken,
            recaptchaAction: 'password_reset',
            auditAction: 'password_reset_request',
            email: data.email,
            context,
        });
        // The caller gets the same answer either way; the reason only goes
        // to the audit log
        const refuse = (deniedReason: string) =>
            this.emitEmailTargetAuditEvent({
                action: 'password_reset_request',
                email: data.email,
                deniedReason,
                context,
            });
        if (this.lightdashConfig.auth.disablePasswordAuthentication) {
            refuse('password_sign_in_disabled');
            return;
        }

        const user = await this.userModel.findUserByEmail(data.email);
        if (!user) {
            refuse('no_account');
            return;
        }
        if (
            !(await this.isLoginMethodAllowed(
                data.email,
                LocalIssuerTypes.EMAIL,
            ))
        ) {
            refuse('password_sign_in_not_allowed');
            return;
        }

        const code = nanoid(30);
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // expires in 1 day
        const link = await this.passwordResetLinkModel.createWithinLimit(
            code,
            expiresAt,
            data.email,
            {
                maxLinks: this.passwordResetLinkMaxPerWindow,
                windowSeconds: this.passwordResetLinkWindowSeconds,
            },
        );
        if (!link) {
            refuse('email_rate_limit');
            return;
        }

        this.analytics.track({
            userId: user.userUuid,
            event: 'password_reset_link.created',
        });
        try {
            await this.emailClient.sendPasswordRecoveryEmail(link);
        } catch {
            Logger.warn('Failed to send password recovery email');
            refuse('email_not_sent');
            try {
                await this.passwordResetLinkModel.deleteByCode(link.code);
            } catch {
                Logger.warn('Failed to delete unsent password recovery link');
            }
            return;
        }
        this.emitEmailTargetAuditEvent({
            action: 'password_reset_request',
            email: data.email,
            context,
        });
    }

    async resetPassword(
        data: PasswordReset,
        context?: AuthAuditContext,
    ): Promise<void> {
        if (!isNonEmptyString(data?.code)) {
            throw new ParameterError('Reset code is required');
        }
        if (typeof data.newPassword !== 'string') {
            throw new ParameterError('New password is required');
        }
        const link = await this.passwordResetLinkModel.getByCode(data.code);
        if (link.isExpired) {
            throw new NotFoundError('Password reset link expired');
        }
        const user = await this.userModel.findUserByEmail(link.email);
        if (user) {
            await this.assertPasswordAuthenticationAllowed(link.email);
            // Whoever held a session before the reset must sign in again
            await this.userModel.setPasswordAndEndSessions(
                user.userUuid,
                data.newPassword,
                { resetCode: data.code },
            );
            void this.notifyAccountSecurityChange(
                user.userUuid,
                link.email,
                'password_reset',
            );
            // The link was delivered to this address, which proves mailbox
            // ownership.
            await this.tryVerifyUserEmail(user, link.email, 'link');
            emitAuthAuditEvent({
                actor: createActorFromUser(user),
                action: 'password_reset',
                resourceType: 'User',
                status: 'allowed',
                organizationUuid: user.organizationUuid,
                metadata: { sessionsEnded: true },
                context,
            });
            this.analytics.track({
                userId: user.userUuid,
                event: 'password_reset_link.used',
            });
        }
    }

    private canUsePersonalAccessToken(user: SessionUser, tokenUuid: string) {
        return this.createAuditedAbility(user).can(
            'view',
            subject('PersonalAccessToken', {
                organizationUuid: user.organizationUuid!,
                metadata: { personalAccessTokenUuid: tokenUuid },
            }),
        );
    }

    async getAccountForScheduledPatDownload(
        userUuid: string,
        organizationUuid: string,
        reference: PersonalAccessTokenReference,
    ) {
        if (!this.lightdashConfig.auth.pat.enabled)
            throw new AuthorizationError();
        const token = await this.personalAccessTokenModel.getUserToken({
            userUuid,
            tokenUuid: reference.uuid,
            expectedRotation: reference.rotatedAt,
        });
        if (token.expiresAt !== null && token.expiresAt <= new Date())
            throw new AuthorizationError();

        const user = await this.getSessionByUserUuidAndOrg(
            userUuid,
            organizationUuid,
        );
        if (!user.isActive) throw new DeactivatedAccountError();
        if (!this.canUsePersonalAccessToken(user, token.uuid))
            throw new ForbiddenError();
        return AccountFactory.fromApiKey(
            {
                ...user,
                personalAccessToken: {
                    reference,
                    cliOAuthPatCompat: token.cliOAuthPatCompat,
                },
            },
            '',
        );
    }

    async loginWithPersonalAccessToken(
        token: string,
        context?: AuthAuditContext,
    ): Promise<SessionUser> {
        const emitDenied = (reason: string, user?: AuditableUser) =>
            emitAuthAuditEvent({
                actor: user
                    ? createActorFromUser(user)
                    : createUnknownAuthActor(),
                action: 'login',
                resourceType: 'PersonalAccessToken',
                status: 'denied',
                reason,
                organizationUuid: user?.organizationUuid,
                context,
            });

        const results = await wrapSentryTransaction(
            'UserService.findSessionUserByPersonalAccessToken',
            {},
            async (span) => {
                const lookup =
                    await this.userModel.findSessionUserByPersonalAccessToken(
                        token,
                    );
                span.setAttribute('cacheHit', lookup?.cacheHit ?? false);
                return lookup;
            },
        );
        if (results === undefined) {
            emitDenied('Personal access token not recognized');
            throw new AuthorizationError();
        }
        const {
            data: { user, personalAccessToken, cliOAuthPatCompat },
            cacheHit,
        } = results;
        if (!user.isActive) {
            emitDenied('Account is deactivated', user);
            throw new DeactivatedAccountError();
        }
        if (!this.canUsePersonalAccessToken(user, personalAccessToken.uuid)) {
            emitDenied(
                'User lacks permission to login with personal access tokens',
                user,
            );
            throw new ForbiddenError(
                'You do not have permission to login with personal access tokens',
            );
        }
        const organization = await this.loginToOrganization(
            user.userUuid,
            LocalIssuerTypes.API_TOKEN,
        );
        const userWithOrganization: SessionUser = {
            ...user,
            ...organization,
            personalAccessToken: {
                cliOAuthPatCompat,
                reference: {
                    uuid: personalAccessToken.uuid,
                    rotatedAt:
                        personalAccessToken.rotatedAt?.toISOString() ?? null,
                },
                description: personalAccessToken.description,
            },
        };

        const now = new Date();
        if (
            personalAccessToken.expiresAt &&
            personalAccessToken.expiresAt <= now
        ) {
            if (personalAccessToken.uuid) {
                await this.personalAccessTokenModel.delete({
                    userUuid: user.userUuid,
                    personalAccessTokenUuid: personalAccessToken.uuid,
                });
            }
            emitDenied('Personal access token expired', user);
            throw new AuthorizationError();
        }
        // Update last used date (throttled to once per minute).
        // Skip on cache hits so bursts don't fire many concurrent UPDATEs.
        if (!cacheHit && !isSameMinute(personalAccessToken.lastUsedAt, now)) {
            await this.personalAccessTokenModel.updateUsedDate(
                personalAccessToken.uuid,
            );
        }
        return userWithOrganization;
    }

    async getSessionByUserUuid(userUuid: string): Promise<SessionUser> {
        return this.userModel.findSessionUserByUUID(userUuid);
    }

    async getSessionByUserUuidAndOrg(
        userUuid: string,
        organizationUuid: string,
    ): Promise<SessionUser> {
        return this.userModel.findSessionUserAndOrgByUuid(
            userUuid,
            organizationUuid,
        );
    }

    private async getAccountForSessionUser(
        sessionUser: SessionUser,
    ): Promise<RegisteredAccount> {
        // The service_accounts table only exists on licensed instances (EE migrations).
        if (this.lightdashConfig.license.licenseKey === null) {
            return AccountFactory.fromSession(sessionUser);
        }

        const serviceAccount =
            await this.userModel.findServiceAccountByUserUuid(
                sessionUser.userUuid,
            );

        if (serviceAccount) {
            return AccountFactory.fromServiceAccount(
                {
                    ...sessionUser,
                    serviceAccount: {
                        uuid: serviceAccount.uuid,
                        description: serviceAccount.description,
                    },
                },
                '',
            );
        }

        return AccountFactory.fromSession(sessionUser);
    }

    /**
     * Whether a background job may still run as this user: an active person,
     * or a service account that has not expired. Service accounts run on a
     * user row that is inactive by design.
     */
    async canRunJobsAs(
        user: Pick<SessionUser, 'userUuid' | 'isActive'>,
    ): Promise<boolean> {
        if (user.isActive) return true;
        // The service_accounts table only exists on licensed instances (EE migrations).
        if (this.lightdashConfig.license.licenseKey === null) return false;
        const serviceAccount =
            await this.userModel.findServiceAccountByUserUuid(user.userUuid);
        return (
            serviceAccount !== undefined &&
            (serviceAccount.expiresAt === null ||
                serviceAccount.expiresAt > new Date())
        );
    }

    async getAccountByUserUuid(userUuid: string): Promise<RegisteredAccount> {
        const sessionUser = await this.getSessionByUserUuid(userUuid);

        return this.getAccountForSessionUser(sessionUser);
    }

    async getAccountByUserUuidAndOrg(
        userUuid: string,
        organizationUuid: string,
    ): Promise<RegisteredAccount> {
        const sessionUser = await this.getSessionByUserUuidAndOrg(
            userUuid,
            organizationUuid,
        );

        return this.getAccountForSessionUser(sessionUser);
    }

    private generateOneTimePasscode(): string {
        return this.lightdashConfig.mode === LightdashMode.PR ||
            this.lightdashConfig.mode === LightdashMode.DEV
            ? '000000'
            : randomInt(999999).toString().padStart(6, '0');
    }

    private otpExpirationDate(createdAt: Date) {
        return new Date(
            createdAt.getTime() + this.emailOneTimePasscodeExpirySeconds * 1000,
        );
    }

    async sendOneTimePasscodeToPrimaryEmail(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        purpose: OneTimePasscodePurpose,
    ): Promise<EmailStatusExpiring> {
        const currentEmailStatus = await this.emailModel.getPrimaryEmailStatus(
            user.userUuid,
        );
        const isResend = Boolean(
            currentEmailStatus.otp &&
            !this.isOtpExpired(currentEmailStatus.otp.createdAt),
        );
        const passcode = this.generateOneTimePasscode();
        const emailStatus = await this.emailModel.createPrimaryEmailOtp({
            passcode,
            userUuid: user.userUuid,
            resetAttemptsIfOtpCreatedBefore: new Date(
                Date.now() - this.emailOneTimePasscodeExpirySeconds * 1000,
            ),
        });
        await this.emailClient.sendOneTimePasscodeEmail({
            recipient: emailStatus.email,
            passcode,
        });
        this.analytics.track({
            event: 'one_time_passcode.sent',
            userId: user.userUuid,
            properties: {
                purpose,
                isResend,
                onboardingFlow: 'new',
            },
        });
        return {
            ...emailStatus,
            otp: emailStatus.otp && {
                ...emailStatus.otp,
                expiresAt: this.otpExpirationDate(emailStatus.otp.createdAt),
                isExpired: this.isOtpExpired(emailStatus.otp.createdAt),
                isMaxAttempts: this.isOtpMaxAttempts(
                    emailStatus.otp.numberOfAttempts,
                ),
            },
        };
    }

    private async trackOneTimePasscodeFailed(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        purpose: OneTimePasscodePurpose,
        reason: OneTimePasscodeFailureReason,
    ): Promise<void> {
        this.analytics.track({
            event: 'one_time_passcode.failed',
            userId: user.userUuid,
            properties: {
                purpose,
                reason,
                onboardingFlow: 'new',
            },
        });
    }

    private async isStrictlyPasswordlessUser(
        user: LightdashUser,
    ): Promise<boolean> {
        const [hasPassword, hasOpenIdIdentity] = await Promise.all([
            this.userModel.hasPassword(user.userUuid),
            this.userModel.hasOpenIdIdentity(user.userUuid),
        ]);
        return !hasPassword && !hasOpenIdIdentity;
    }

    private async isEmailOtpLoginAvailable(
        user: LightdashUser,
        email: string,
    ): Promise<boolean> {
        if (!user.isActive) {
            return false;
        }
        const [isStrictlyPasswordlessUser, isEmailOtpLoginAllowed] =
            await Promise.all([
                this.isStrictlyPasswordlessUser(user),
                this.isLoginMethodAllowed(
                    email.toLowerCase(),
                    LocalIssuerTypes.EMAIL_OTP,
                ),
            ]);
        return isStrictlyPasswordlessUser && isEmailOtpLoginAllowed;
    }

    // Shown to an SSO user who provably owns the mailbox; never reveal org,
    // role, groups or admin identities here.
    private async getSsoLoginCollisionMessage(
        user: LightdashUser,
        email: string,
        isEmailVerified: boolean,
    ): Promise<string> {
        if (isEmailVerified) {
            return `An account for ${email} already exists. Sign in with your email, then connect this sign-in method from your account settings, or ask your admin to enable linking SSO logins by email.`;
        }
        if (await this.isEmailOtpLoginAvailable(user, email)) {
            return `An account for ${email} is waiting to be activated. Sign in with your email to get a one-time code, or ask your admin for an invite link. After that, SSO sign-in will be enabled.`;
        }
        return `An account for ${email} already exists but hasn't been activated. Ask your admin for an invite link. After that, SSO sign-in will be enabled.`;
    }

    async requestEmailOtpLogin(
        email: string,
        recaptchaToken?: string,
        context?: AuthAuditContext,
    ): Promise<void> {
        const normalizedEmail = email.toLowerCase();
        await this.verifyRecaptchaWithAudit({
            recaptchaToken,
            recaptchaAction: 'login_email_otp_request',
            auditAction: 'login_code_request',
            email: normalizedEmail,
            context,
        });
        // The caller gets the same answer either way; the reason only goes
        // to the audit log
        const refuse = (deniedReason: string) =>
            this.emitEmailTargetAuditEvent({
                action: 'login_code_request',
                email: normalizedEmail,
                deniedReason,
                context,
            });
        const user = await this.userModel.findUserByEmail(normalizedEmail);
        if (!user) {
            refuse('no_account');
            return;
        }
        if (!(await this.isEmailOtpLoginAvailable(user, normalizedEmail))) {
            refuse('code_sign_in_not_available');
            return;
        }
        const emailStatus = await this.emailModel.getPrimaryEmailStatus(
            user.userUuid,
        );
        if (
            emailStatus.otp &&
            Date.now() - emailStatus.otp.createdAt.getTime() <
                this.emailOneTimePasscodeResendIntervalSeconds * 1000
        ) {
            refuse('resend_interval');
            return;
        }
        const reservation = await this.reserveAuthRateLimit(
            `login_code:${normalizedEmail}`,
            this.emailOtpLoginRateLimits,
        );
        if (!reservation.isAllowed) {
            refuse('email_rate_limit');
            return;
        }
        try {
            await this.sendOneTimePasscodeToPrimaryEmail(user, 'login');
        } catch (e) {
            // No code went out, so it must not count against the address
            await reservation.release();
            refuse('email_not_sent');
            throw e;
        }
        this.emitEmailTargetAuditEvent({
            action: 'login_code_request',
            email: normalizedEmail,
            context,
        });
    }

    /**
     * Counts one event against the limits for `key`. If the count cannot be
     * read the event is allowed: a database fault must not stop people
     * signing in. `release` gives the event back when it did not happen.
     */
    private async reserveAuthRateLimit(
        key: string,
        limits: AuthRateLimit[],
    ): Promise<{ isAllowed: boolean; release: () => Promise<void> }> {
        const noRelease = async () => {};
        try {
            const eventUuid = await this.authRateLimitModel.recordWithinLimits(
                key,
                limits,
            );
            if (eventUuid === undefined) {
                return { isAllowed: false, release: noRelease };
            }
            return {
                isAllowed: true,
                release: async () => {
                    try {
                        await this.authRateLimitModel.release(eventUuid);
                    } catch (e) {
                        this.logger.warn(
                            `Sign-in rate limit event could not be released (${UserService.describeDatabaseError(e)})`,
                        );
                    }
                },
            };
        } catch (e) {
            this.logger.warn(
                `Sign-in rate limit could not be checked (${UserService.describeDatabaseError(e)})`,
            );
            return { isAllowed: true, release: noRelease };
        }
    }

    // A query error's message includes the values bound to the query, which
    // here would be an email address. Log only what kind of error it was.
    private static describeDatabaseError(e: unknown): string {
        const code =
            typeof e === 'object' && e !== null && 'code' in e
                ? String(e.code)
                : 'none';
        const name = e instanceof Error ? e.name : typeof e;
        return `${name}, code ${code}`;
    }

    async loginWithEmailOtp(
        email: string,
        passcode: string,
        context?: AuthAuditContext,
    ): Promise<SessionUser> {
        const normalizedEmail = email.toLowerCase();
        const invalidCode = () => {
            emitAuthAuditEvent({
                actor: createUnknownAuthActor(normalizedEmail),
                action: 'login',
                resourceType: 'Session',
                status: 'denied',
                reason: 'Invalid or expired code',
                metadata: { loginProvider: 'email_otp' },
                context,
            });
            return new AuthorizationError('Invalid or expired code');
        };

        const user = await this.userModel.findUserByEmail(normalizedEmail);
        if (!user || !user.isActive) {
            throw invalidCode();
        }
        const isEmailLoginAllowed = await this.isLoginMethodAllowed(
            normalizedEmail,
            LocalIssuerTypes.EMAIL_OTP,
        );
        if (
            !isEmailLoginAllowed &&
            !this.lightdashConfig.auth.disablePasswordAuthentication
        ) {
            throw new ForbiddenError(ORGANIZATION_SSO_REQUIRED_MESSAGE);
        }
        if (
            !isEmailLoginAllowed ||
            !(await this.isStrictlyPasswordlessUser(user))
        ) {
            throw invalidCode();
        }

        let emailStatus: EmailStatus;
        try {
            emailStatus = await this.emailModel.getPrimaryEmailStatus(
                user.userUuid,
            );
        } catch (error) {
            if (error instanceof NotFoundError) {
                await this.trackOneTimePasscodeFailed(user, 'login', 'invalid');
                throw invalidCode();
            }
            throw error;
        }

        if (!emailStatus.otp) {
            await this.trackOneTimePasscodeFailed(user, 'login', 'invalid');
            throw invalidCode();
        }
        // Counted before the code is compared, so parallel guesses share one limit
        const hasAttemptsLeft =
            await this.emailModel.reservePrimaryEmailOtpAttempt(
                user.userUuid,
                this.emailOneTimePasscodeMaxAttempts,
            );
        if (!hasAttemptsLeft) {
            await this.trackOneTimePasscodeFailed(
                user,
                'login',
                'max_attempts',
            );
            throw invalidCode();
        }
        if (this.isOtpExpired(emailStatus.otp.createdAt)) {
            await this.trackOneTimePasscodeFailed(user, 'login', 'expired');
            throw invalidCode();
        }

        try {
            await this.emailModel.getPrimaryEmailStatusByUserAndOtp({
                userUuid: user.userUuid,
                passcode,
            });
        } catch (error) {
            if (error instanceof NotFoundError) {
                await this.trackOneTimePasscodeFailed(user, 'login', 'invalid');
                throw invalidCode();
            }
            throw error;
        }
        // Only wrong codes count: a failure after this point must not use one up
        await this.emailModel.releasePrimaryEmailOtpAttempt(user.userUuid);

        let sessionUser: SessionUser;
        try {
            sessionUser = await this.userModel.findSessionUserByUUID(
                user.userUuid,
            );
        } catch (error) {
            if (error instanceof NotFoundError) {
                throw invalidCode();
            }
            throw error;
        }
        const organization = await this.loginToOrganization(
            sessionUser.userUuid,
            LocalIssuerTypes.EMAIL_OTP,
        );
        sessionUser = { ...sessionUser, ...organization };
        await this.tryVerifyUserEmail(sessionUser, emailStatus.email, 'otp');
        await this.emailModel.deleteEmailOtp(
            sessionUser.userUuid,
            emailStatus.email,
        );
        this.identifyUser(sessionUser);
        this.analytics.track({
            userId: sessionUser.userUuid,
            event: 'user.logged_in',
            properties: {
                loginProvider: 'email_otp',
            },
        });
        emitAuthAuditEvent({
            actor: createActorFromUser(sessionUser),
            action: 'login',
            resourceType: 'Session',
            status: 'allowed',
            organizationUuid: sessionUser.organizationUuid,
            metadata: { loginProvider: 'email_otp' },
            context,
        });
        return sessionUser;
    }

    private isOtpExpired(createdAt: Date) {
        return this.otpExpirationDate(createdAt) < new Date();
    }

    private isOtpMaxAttempts(attempts: number) {
        return attempts >= this.emailOneTimePasscodeMaxAttempts;
    }

    async getPrimaryEmailStatus(
        user: SessionUser,
        passcode?: string,
    ): Promise<EmailStatusExpiring> {
        // Attempt to verify the passcode if it's provided
        if (passcode) {
            const purpose = user.isSetupComplete
                ? 'email_change'
                : 'signup_verification';
            try {
                const emailStatus =
                    await this.emailModel.getPrimaryEmailStatusByUserAndOtp({
                        userUuid: user.userUuid,
                        passcode,
                    });
                if (
                    emailStatus.otp &&
                    !this.isOtpMaxAttempts(emailStatus.otp.numberOfAttempts) &&
                    !this.isOtpExpired(emailStatus.otp.createdAt)
                ) {
                    await this.tryVerifyUserEmail(
                        user,
                        emailStatus.email,
                        'otp',
                    );
                    await this.emailModel.deleteEmailOtp(
                        user.userUuid,
                        emailStatus.email,
                    );
                } else {
                    let reason: OneTimePasscodeFailureReason = 'invalid';
                    if (
                        emailStatus.otp &&
                        this.isOtpMaxAttempts(emailStatus.otp.numberOfAttempts)
                    ) {
                        reason = 'max_attempts';
                    } else if (emailStatus.otp) {
                        reason = 'expired';
                    }
                    await this.trackOneTimePasscodeFailed(
                        user,
                        purpose,
                        reason,
                    );
                }
            } catch (e) {
                // Attempt to find an email+passcode combo failed, increment the number of attempts
                if (e instanceof NotFoundError) {
                    await this.emailModel.incrementPrimaryEmailOtpAttempts(
                        user.userUuid,
                    );
                    await this.trackOneTimePasscodeFailed(
                        user,
                        purpose,
                        'invalid',
                    );
                } else {
                    throw e;
                }
            }
        }

        const emailStatus = await this.emailModel.getPrimaryEmailStatus(
            user.userUuid,
        );
        const emailStatusExpiring = {
            ...emailStatus,
            otp: emailStatus.otp && {
                ...emailStatus.otp,
                expiresAt: this.otpExpirationDate(emailStatus.otp.createdAt),
                isMaxAttempts: this.isOtpMaxAttempts(
                    emailStatus.otp.numberOfAttempts,
                ),
                isExpired: this.isOtpExpired(emailStatus.otp.createdAt),
            },
        };
        return emailStatusExpiring;
    }

    async getAllowedOrganizations(
        user: SessionUser,
    ): Promise<UserAllowedOrganization[]> {
        const emailStatus = await this.emailModel.getPrimaryEmailStatus(
            user.userUuid,
        );
        if (emailStatus.isVerified) {
            return this.organizationModel.getAllowedOrgsForDomain(
                getEmailDomain(emailStatus.email),
            );
        }
        return [];
    }

    async joinOrg(user: SessionUser, orgUuid: string): Promise<void> {
        await assertHumanOnlyMutation({
            organizationUuid: orgUuid,
            ability: user.ability,
            oauth: false,
            database: this.groupsModel.database,
            featureFlagModel: this.featureFlagModel,
        });

        if (isUserWithOrg(user)) {
            throw new ForbiddenError('User already has an organization');
        }
        const emailStatus = await this.emailModel.getPrimaryEmailStatus(
            user.userUuid,
        );
        if (!emailStatus.isVerified) {
            throw new ForbiddenError('User has not verified their email');
        }
        const allowedEmailDomains =
            await this.organizationAllowedEmailDomainsModel.getAllowedEmailDomains(
                orgUuid,
            );
        if (
            !allowedEmailDomains.emailDomains.some(
                (domain) =>
                    domain.toLowerCase() === getEmailDomain(emailStatus.email),
            )
        ) {
            throw new ForbiddenError(
                'User is not allowed to join this organization',
            );
        }
        await this.userModel.joinOrg(
            user.userUuid,
            orgUuid,
            allowedEmailDomains.role,
            allowedEmailDomains.role === OrganizationMemberRole.MEMBER
                ? allowedEmailDomains.projects.reduce(
                      (acc, project) => ({
                          ...acc,
                          [project.projectUuid]: project.role,
                      }),
                      {},
                  )
                : undefined,
        );
        this.analytics.group({
            userId: user.userUuid,
            groupId: orgUuid,
            traits: {},
        });

        await this.analytics.track({
            userId: user.userUuid,
            event: 'user.joined_organization',
            properties: {
                organizationId: orgUuid,
                role: allowedEmailDomains.role,
                projectIds: allowedEmailDomains.projects.map(
                    (project) => project.projectUuid,
                ),
            },
        });
    }

    async leaveOrganization(
        user: SessionUser,
        context?: AuthAuditContext,
    ): Promise<void> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User does not belong to an organization');
        }
        const { organizationUuid } = user;
        const actor = createActorFromUser(user);

        const member =
            await this.organizationMemberProfileModel.getOrganizationMemberByUuid(
                organizationUuid,
                user.userUuid,
            );

        this.logger.info('User attempting to leave organization', {
            userUuid: user.userUuid,
            organizationUuid,
            role: member.role,
        });

        // Race condition between check and delete is acceptable here — worst
        // case the last admin slips out concurrently, matching the same trade-off
        // accepted in `delete()` above.
        const admins =
            await this.organizationMemberProfileModel.getOrganizationAdmins(
                organizationUuid,
            );
        if (
            member.role === OrganizationMemberRole.ADMIN &&
            admins.length === 1 &&
            admins[0].userUuid === user.userUuid
        ) {
            const reason = 'Last admin in organization';
            this.logger.warn('Leave organization denied: last admin', {
                userUuid: user.userUuid,
                organizationUuid,
            });
            emitAuthAuditEvent({
                actor,
                action: 'leave_organization',
                resourceType: 'OrganizationMembership',
                status: 'denied',
                reason,
                organizationUuid,
                metadata: { role: member.role },
                context,
            });
            throw new ForbiddenError(
                'You are the only admin in this organization. Promote another member to admin before leaving.',
            );
        }

        // Leaving an organization deletes the user record entirely. The
        // single-org-per-user invariant means there is no other org for the
        // user to remain a member of, and deleting the `users` row CASCADEs
        // through every user-scoped table — matching the cleanup that admin
        // remove-user already performs. If the leaver is later invited
        // again, the invite flow creates a fresh `users` row.
        const userToDelete = await this.userModel.getUserDetailsByUuid(
            user.userUuid,
        );
        if (!userToDelete) {
            throw new NotFoundError(`User ${user.userUuid} not found`);
        }
        await this.destroyUser({
            actor: user,
            userToDelete,
            context: 'leave_organization',
        });
        this.analytics.track({
            event: 'user.left_organization',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                wasOrganizationAdmin:
                    member.role === OrganizationMemberRole.ADMIN,
            },
        });

        this.logger.info('User left organization', {
            userUuid: user.userUuid,
            organizationUuid,
            role: member.role,
        });

        emitAuthAuditEvent({
            actor,
            action: 'leave_organization',
            resourceType: 'OrganizationMembership',
            status: 'allowed',
            organizationUuid,
            metadata: { role: member.role },
            context,
        });
    }

    async loginToOrganization(
        userUuid: string,
        loginMethod: LoginOptionTypes,
    ): Promise<
        | Pick<
              LightdashUser,
              'organizationUuid' | 'organizationCreatedAt' | 'organizationName'
          >
        | undefined
    > {
        const organizations =
            await this.userModel.getOrganizationsForUser(userUuid);
        if (organizations.length > 1) {
            throw new ForbiddenError('User is part of multiple organizations');
        }
        // TODO check valid login methods allowed in org
        // const organization = await this.organizationModel.get(organizations[0].organization_uuid)
        return organizations[0];
    }

    async findSessionUser(passportUser: { id: string; organization: string }) {
        return wrapSentryTransaction(
            'Passport.deserializeUser',
            {},
            async (span) => {
                const { sessionUser, cacheHit } =
                    await this.userModel.getSessionUserFromCacheOrDB(
                        passportUser.id,
                        passportUser.organization,
                    );
                span.setAttribute('cacheHit', cacheHit);

                return sessionUser;
            },
        );
    }

    async onLogin(user: {
        userUuid: string;
        organizationUuid?: string;
    }): Promise<void> {
        if (!user.organizationUuid) return;

        const sessionUser = await this.findSessionUser({
            id: user.userUuid,
            organization: user.organizationUuid,
        });
        await this.ensureDefaultUserSpaces(sessionUser);
    }

    async ensureDefaultUserSpacesForUser(user: {
        userUuid: string;
        organizationUuid: string;
    }): Promise<void> {
        this.userModel.invalidateSessionUserCache(user.userUuid);
        const sessionUser = await this.findSessionUser({
            id: user.userUuid,
            organization: user.organizationUuid,
        });
        await this.ensureDefaultUserSpaces(sessionUser);
    }

    /**
     * System/worker-context backfill, invoked only by the
     * backfillDefaultUserSpaces scheduler task. Authorization is enforced by the
     * caller that enqueues the job (ProjectService.updateDefaultUserSpaces
     * requires `manage Project`); per-member space creation stays
     * permission-gated inside ensureDefaultUserSpaces.
     */
    async ensureDefaultUserSpacesForOrganizationMembers(
        organizationUuid: string,
    ): Promise<{ processedMembers: number; failedMembers: number }> {
        const members =
            await this.organizationMemberProfileModel.getAllOrganizationMembers(
                organizationUuid,
            );
        const activeMembers = members.filter((member) => member.isActive);
        const ensureMemberSpaces = async (member: {
            userUuid: string;
        }): Promise<boolean> => {
            try {
                await this.ensureDefaultUserSpacesForUser({
                    userUuid: member.userUuid,
                    organizationUuid,
                });
                return true;
            } catch (error) {
                this.logger.warn(
                    'Failed to ensure default user spaces during backfill',
                    {
                        userUuid: member.userUuid,
                        organizationUuid,
                        error: getErrorMessage(error),
                    },
                );
                return false;
            }
        };
        // batches to bound concurrent session-user lookups against the db
        const batchSize = 10;
        const results: boolean[] = [];
        for (let i = 0; i < activeMembers.length; i += batchSize) {
            const batch = activeMembers.slice(i, i + batchSize);
            // eslint-disable-next-line no-await-in-loop
            const batchResults = await Promise.all(
                batch.map(ensureMemberSpaces),
            );
            results.push(...batchResults);
        }
        return {
            processedMembers: activeMembers.length,
            failedMembers: results.filter((succeeded) => !succeeded).length,
        };
    }

    private async ensureDefaultUserSpaces(
        sessionUser: SessionUser,
    ): Promise<void> {
        if (!sessionUser.organizationUuid) return;

        const auditedAbility = this.createAuditedAbility(sessionUser);

        const restoredProjectUuids =
            await this.projectModel.restoreMissingDefaultUserSpacesParents(
                sessionUser.organizationUuid,
            );
        if (restoredProjectUuids.length > 0) {
            Logger.warn(
                `Recreated missing "Default User Spaces" folder in projects: ${restoredProjectUuids.join(', ')}`,
            );
        }

        const projects =
            await this.projectModel.getProjectsWithDefaultUserSpaces(
                sessionUser.organizationUuid,
            );

        if (projects.length === 0) return;

        const savedChartAccessResults = auditedAbility.canBulk(
            'manage',
            projects.map((project) =>
                subject('SavedChart', {
                    projectUuid: project.projectUuid,
                    organizationUuid: sessionUser.organizationUuid!,
                    access: [
                        {
                            userUuid: sessionUser.userUuid,
                            // We already know that we'll assign ADMIN permissions
                            // for the user in their default space
                            role: SpaceMemberRole.ADMIN,
                        },
                    ],
                    metadata: { projectUuid: project.projectUuid },
                }),
            ),
        );
        const exploreAccessResults = auditedAbility.canBulk(
            'manage',
            projects.map((project) =>
                subject('Explore', {
                    projectUuid: project.projectUuid,
                    organizationUuid: sessionUser.organizationUuid!,
                    metadata: { projectUuid: project.projectUuid },
                }),
            ),
        );

        await Promise.all(
            projects.map(async (project, index) => {
                if (
                    !savedChartAccessResults[index] ||
                    !exploreAccessResults[index]
                )
                    return;

                await this.projectModel.ensureDefaultUserSpace(
                    project.projectId,
                    project.parentSpaceUuid,
                    project.parentPath,
                    {
                        userId: sessionUser.userId,
                        userUuid: sessionUser.userUuid,
                        firstName: sessionUser.firstName,
                        lastName: sessionUser.lastName,
                    },
                );
            }),
        );
    }

    // Ends a session once it outlives the org's maximum session length.
    private async assertSessionWithinMaxLifetime(passportUser: {
        id: string;
        organization: string;
        loginAt?: number;
    }): Promise<void> {
        if (
            !passportUser.organization ||
            !this.lightdashConfig.license.licenseKey
        ) {
            return;
        }
        const maxLifetimeHours = await getSessionMaxLifetimeHours(
            this.organizationSettingsModel,
            passportUser.organization,
        );
        if (
            isSessionPastMaxLifetime({
                loginAt: passportUser.loginAt ?? null,
                maxLifetimeHours,
                now: Date.now(),
            })
        ) {
            this.logger.info(
                `Session for user ${passportUser.id} exceeded the ${maxLifetimeHours}h maximum session length of organization ${passportUser.organization}`,
            );
            throw new InvalidUser(
                'Your session has reached the maximum length set by your organization. Sign in again.',
            );
        }
    }

    // The version to stamp on a session at sign-in.
    async getSessionVersion(userUuid: string): Promise<number> {
        const version = await this.userModel.getSessionVersion(userUuid);
        if (version === undefined) {
            throw new InvalidUser(`Cannot find user with uuid ${userUuid}`);
        }
        return version;
    }

    // Read on every request, never cached: a revoked session must stay
    // revoked even if a late save writes its row back to the store.
    private async assertSessionVersionIsCurrent(passportUser: {
        id: string;
        sessionVersion?: number;
    }): Promise<void> {
        const current = await this.userModel.getSessionVersion(passportUser.id);
        // Sessions from before versions existed count as version 0
        if (
            current !== undefined &&
            (passportUser.sessionVersion ?? 0) !== current
        ) {
            this.logger.info(
                `Session for user ${passportUser.id} was ended after it was created`,
            );
            throw new InvalidUser('Your session has ended. Sign in again.');
        }
    }

    /**
     * Resolves the session user, handling impersonation if active.
     * When impersonation is active, validates that the admin still has
     * permission to impersonate and the target user is still valid,
     * then returns the target user. Calls clearImpersonation if the
     * session is no longer valid.
     */
    async resolveSessionUser(
        passportUser: {
            id: string;
            organization: string;
            loginAt?: number;
            sessionVersion?: number;
        },
        impersonation:
            | {
                  adminUserUuid: string;
                  adminEmail: string;
                  adminFirstName?: string;
                  adminLastName?: string;
                  adminRole: string;
                  targetUserUuid: string;
                  startedAt: string;
              }
            | undefined,
        clearImpersonation: () => void,
    ): Promise<SessionUser> {
        await this.assertSessionWithinMaxLifetime(passportUser);
        await this.assertSessionVersionIsCurrent(passportUser);
        const requestUser = await this.findSessionUser(passportUser);

        if (!impersonation) {
            return requestUser;
        }

        // Check if impersonation has exceeded TTL (15 minutes)
        const IMPERSONATION_TTL_MS = 15 * 60 * 1000;
        const elapsed =
            Date.now() - new Date(impersonation.startedAt).getTime();
        if (elapsed > IMPERSONATION_TTL_MS) {
            this.logger.info(
                `Impersonation TTL exceeded for admin ${passportUser.id} (elapsed: ${Math.round(elapsed / 1000)}s), clearing impersonation`,
            );
            clearImpersonation();
            return requestUser;
        }

        // If feature flag is off, clear any active impersonation
        if (!(await this.isImpersonationEnabled(requestUser))) {
            this.logger.warn(
                `Impersonation feature flag is disabled, clearing impersonation for admin ${passportUser.id}`,
            );
            clearImpersonation();
            return requestUser;
        }

        // Validate admin can still impersonate
        const auditedAbility = this.createAuditedAbility(requestUser);
        if (
            !requestUser.isActive ||
            auditedAbility.cannot(
                'impersonate',
                subject('User', {
                    organizationUuid: requestUser.organizationUuid!,
                    isActive: requestUser.isActive,
                }),
            )
        ) {
            this.logger.warn(
                `Impersonation admin ${passportUser.id} is no longer authorized, clearing impersonation`,
            );
            clearImpersonation();
            return requestUser;
        }

        // Load the impersonated user
        const targetUser = await this.getSessionByUserUuid(
            impersonation.targetUserUuid,
        );

        if (
            !targetUser.isActive ||
            targetUser.organizationUuid !== requestUser.organizationUuid
        ) {
            this.logger.warn(
                `Impersonation target ${impersonation.targetUserUuid} is no longer valid, clearing impersonation`,
            );
            clearImpersonation();
            return requestUser;
        }

        return {
            ...targetUser,
            impersonation: {
                adminId: impersonation.adminUserUuid,
                adminEmail: impersonation.adminEmail,
                adminFirstName: impersonation.adminFirstName,
                adminLastName: impersonation.adminLastName,
                adminRole: impersonation.adminRole,
            },
        };
    }

    static async generateGoogleAccessToken(
        refreshToken: string,
        type: 'gdrive' | 'bigquery' = 'gdrive',
    ): Promise<string> {
        return new Promise((resolve, reject) => {
            refresh.requestNewAccessToken(
                'google',
                refreshToken,
                (err: AnyType, accessToken: string, _refreshToken, result) => {
                    if (err || !accessToken) {
                        // Make sure you are passing a google's refresh token, and not a snowflake refresh token by mistake
                        // othwerise this will throw a `invalid_grant` error
                        const lastFourDigits = refreshToken.slice(-4);

                        // Extract meaningful error message from the error object
                        const errorMessage =
                            err?.data?.error ||
                            err?.message ||
                            err?.error ||
                            'Unknown error';

                        console.error(
                            `Unable to get google "${type}" access token for "xxxx${lastFourDigits}": "${errorMessage}"`,
                            err,
                        );
                        reject(
                            new AuthorizationError(
                                `Authentication failed with Google: ${errorMessage}`,
                            ),
                        );
                        return;
                    }
                    const scopes: string[] = hasProperty<string>(
                        result,
                        'scope',
                    )
                        ? result.scope.split(' ')
                        : [];

                    if (type === 'gdrive') {
                        if (
                            scopes.includes(
                                'https://www.googleapis.com/auth/drive.file',
                            )
                            // This scope is now optional
                            // Not grating this scope will prevent users from overwritting
                            // existing sheets that were not created by this app, throwing GoogleSheetsScopeError on scheduler
                            /* scopes.includes(
                                'https://www.googleapis.com/auth/spreadsheets',
                            ) */
                        ) {
                            resolve(accessToken);
                        }
                        reject(
                            new AuthorizationError(
                                'Missing authorization to access Google Drive',
                            ),
                        );
                    } else if (type === 'bigquery') {
                        if (
                            scopes.includes(
                                'https://www.googleapis.com/auth/bigquery',
                            )
                        ) {
                            resolve(accessToken);
                        }
                        reject(
                            new AuthorizationError(
                                'Missing authorization to access BigQuery',
                            ),
                        );
                    }
                },
            );
        });
    }

    /**
     * This method returns an access token for different sso providers, like snowflake, databricks or google
     * this is used on the gdrive API to get the accessToken for listing files on the user's drive
     * @param user
     * @returns accessToken
     */
    async getAccessToken(
        user: SessionUser,
        type: 'gdrive' | 'bigquery' | 'snowflake' | 'databricks' = 'gdrive',
    ): Promise<string> {
        if (type === 'snowflake') {
            if (this.lightdashConfig.auth.snowflake.clientId === undefined) {
                // If snowflake oauth is not configured, refresh strategy will not be loaded
                throw new MissingConfigError(
                    'Snowflake client is not configured',
                );
            }
            const refreshToken =
                await this.userOAuthGrantsModel.getRefreshToken(
                    user.userUuid,
                    OpenIdIdentityIssuerType.SNOWFLAKE,
                );
            const { accessToken } =
                await UserService.generateSnowflakeAccessToken(refreshToken);
            return accessToken;
        }
        if (type === 'databricks') {
            if (this.lightdashConfig.auth.databricks.clientId === undefined) {
                // If databricks oauth is not configured, refresh strategy will not be loaded
                throw new MissingConfigError(
                    'Databricks client is not configured',
                );
            }
            const refreshToken =
                await this.userOAuthGrantsModel.getRefreshToken(
                    user.userUuid,
                    OpenIdIdentityIssuerType.DATABRICKS,
                );
            const accessToken =
                await UserService.generateDatabricksAccessToken(refreshToken);
            return accessToken;
        }
        const refreshToken = await this.userOAuthGrantsModel.getRefreshToken(
            user.userUuid,
            OpenIdIdentityIssuerType.GOOGLE,
        );
        const accessToken = await UserService.generateGoogleAccessToken(
            refreshToken,
            type,
        );
        return accessToken;
    }

    static async generateSnowflakeAccessToken(
        refreshToken: string,
        requestTimeoutMs?: number,
    ): Promise<{ accessToken: string; refreshToken: string }> {
        return new Promise((resolve, reject) => {
            const callback: OAuthRefreshCallback = (
                err,
                accessToken,
                newRefreshToken,
            ) => {
                if (err || !accessToken) {
                    reject(err);
                    return;
                }
                resolve({
                    accessToken,
                    refreshToken: newRefreshToken || refreshToken,
                });
            };
            if (requestTimeoutMs !== undefined) {
                const strategy = createSnowflakePassportStrategy();
                if (
                    !strategy ||
                    !configuredLightdashConfig.auth.snowflake.tokenEndpoint
                ) {
                    reject(new Error('Snowflake OAuth is not configured'));
                    return;
                }
                requestOAuthRefreshWithDeadline(
                    strategy,
                    configuredLightdashConfig.auth.snowflake.tokenEndpoint,
                    refreshToken,
                    callback,
                    requestTimeoutMs,
                );
            } else {
                refresh.requestNewAccessToken(
                    'snowflake',
                    refreshToken,
                    callback,
                );
            }
        });
    }

    static async generateDatabricksAccessToken(
        refreshToken: string,
    ): Promise<string> {
        return new Promise((resolve, reject) => {
            refresh.requestNewAccessToken(
                'databricks',
                refreshToken,
                (err: AnyType, accessToken: string, _refreshToken, result) => {
                    if (err || !accessToken) {
                        reject(err);
                        return;
                    }
                    resolve(accessToken);
                },
            );
        });
    }

    /**
     * Whether Google sign-in is disabled for the given email's domain by the
     * owning organization. Google is enabled by default (shared instance OAuth
     * app); a per-org `google` policy row with enabled=false opts out. For
     * existing users we only honour policies from orgs they belong to — same
     * domain-hijack guard as getLoginOptions.
     */
    private async isGoogleDisabledForEmail(email: string): Promise<boolean> {
        const domain = email?.split('@')[1]?.toLowerCase();
        if (!domain) return false;
        const googleMethods =
            await this.organizationSsoModel.findGoogleMethodsForEmailDomain(
                domain,
            );
        if (googleMethods.length === 0) return false;

        const existingUser = await this.userModel.findUserByEmail(email);
        if (!existingUser) {
            return googleMethods.some((m) => !m.enabled);
        }
        const userOrgs = await this.userModel.getOrganizationsForUser(
            existingUser.userUuid,
        );
        const userOrgUuids = new Set(userOrgs.map((o) => o.organizationUuid));
        return googleMethods
            .filter((m) => userOrgUuids.has(m.organizationUuid))
            .some((m) => !m.enabled);
    }

    private async getEnabledOrganizationSsoMethodsForEmail(
        email: string,
        { useAccount }: { useAccount: boolean } = { useAccount: true },
    ) {
        const domain = email.split('@')[1]?.toLowerCase();
        const allMatchingMethods = domain
            ? await this.organizationSsoModel.findEnabledMethodsForEmailDomain(
                  domain,
              )
            : [];
        const existingUser = useAccount
            ? await this.userModel.findUserByEmail(email)
            : undefined;
        if (!existingUser) {
            return {
                existingUser,
                matchingMethods: allMatchingMethods,
                userOrganizationUuids: undefined,
            };
        }

        const userOrganizations = await this.userModel.getOrganizationsForUser(
            existingUser.userUuid,
        );
        const userOrganizationUuids = new Set(
            userOrganizations.map(
                (organization) => organization.organizationUuid,
            ),
        );
        return {
            existingUser,
            matchingMethods: allMatchingMethods.filter((method) =>
                userOrganizationUuids.has(method.organizationUuid),
            ),
            userOrganizationUuids,
        };
    }

    async isLoginMethodAllowed(email: string, loginMethod: LoginOptionTypes) {
        switch (loginMethod) {
            case LocalIssuerTypes.EMAIL:
            case LocalIssuerTypes.EMAIL_OTP: {
                if (this.lightdashConfig.auth.disablePasswordAuthentication) {
                    return false;
                }
                const { matchingMethods } =
                    await this.getEnabledOrganizationSsoMethodsForEmail(email);
                return (
                    matchingMethods.length === 0 ||
                    matchingMethods.some((method) => method.allowPassword)
                );
            }
            case OpenIdIdentityIssuerType.GOOGLE:
                // Enabled by default, but an org can disable Google sign-in
                // for its domains via a per-org policy.
                return !(await this.isGoogleDisabledForEmail(email));
            case LocalIssuerTypes.API_TOKEN:
            case OpenIdIdentityIssuerType.OKTA:
            case OpenIdIdentityIssuerType.ONELOGIN:
            case OpenIdIdentityIssuerType.AZUREAD:
            case OpenIdIdentityIssuerType.GENERIC_OIDC:
            case OpenIdIdentityIssuerType.SNOWFLAKE:
            case OpenIdIdentityIssuerType.DATABRICKS:
                return true;
            case OpenIdIdentityIssuerType.SLACK:
                return false;
            default:
                assertUnreachable(
                    loginMethod,
                    `Invalid login method ${loginMethod} provided.`,
                );
        }
        return true;
    }

    /**
     * This method is used on the scheduler to perform the actions on Google Drive for that user
     * @param user
     * @returns accessToken
     */
    async storeOAuthGrant(
        user: SessionUser,
        provider: UserOAuthGrantProvider,
        refreshToken: string,
        scopes: string[],
        profile: Pick<OpenIdUser['openId'], 'subject' | 'email'>,
    ): Promise<void> {
        await this.userOAuthGrantsModel.upsertGrant({
            userUuid: user.userUuid,
            provider,
            subject: profile.subject,
            email: profile.email,
            scopes,
            refreshToken,
        });
    }

    async getRefreshToken(userUuid: string): Promise<string> {
        return this.userOAuthGrantsModel.getRefreshToken(
            userUuid,
            OpenIdIdentityIssuerType.GOOGLE,
        );
    }

    async getWarehouseCredentials(
        user: SessionUser,
    ): Promise<UserWarehouseCredentialsWithAgentStatus[]> {
        const [defaults, ai] = await Promise.all([
            this.userWarehouseCredentialsModel.getAllByUserUuid(user.userUuid),
            this.userWarehouseCredentialsModel.getAiCredentialsByUserUuid(
                user.userUuid,
            ),
        ]);
        let client: ResolvedSnowflakeAgentClient | null = null;
        if (
            user.organizationUuid &&
            ai.some(
                ({ credentials }) =>
                    credentials.type === WarehouseTypes.SNOWFLAKE,
            )
        ) {
            try {
                client = await this.snowflakeAgentClientResolver.resolve(
                    user.organizationUuid,
                );
            } catch {
                client = null;
            }
        }
        return [
            ...defaults.map((credential) => ({
                ...credential,
                agentClientCurrent: null,
            })),
            ...ai.map(({ aiClientBinding, ...credential }) => ({
                ...credential,
                agentClientCurrent:
                    credential.credentials.type === WarehouseTypes.SNOWFLAKE
                        ? client !== null &&
                          (aiClientBinding?.clientVersion ?? null) ===
                              client.clientVersion &&
                          (!aiClientBinding ||
                              aiClientBinding.organizationUuid ===
                                  user.organizationUuid)
                        : null,
            })),
        ];
    }

    async upsertAiSnowflakeCredential(
        user: SessionUser,
        refreshToken: string,
        expiresAt: Date | null,
        binding: SnowflakeAiClientBinding,
    ): Promise<void> {
        await this.userWarehouseCredentialsModel.upsertAiSnowflakeCredential(
            user.userUuid,
            refreshToken,
            expiresAt,
            binding,
            await resolvePersonalCredentialPolicy(this.featureFlagModel, {
                organizationUuid: binding.organizationUuid,
                userUuid: user.userUuid,
            }),
        );
    }

    async hasDatabricksOAuthCredentialForHost(
        user: SessionUser,
        serverHostName: string,
    ): Promise<boolean> {
        const credential =
            await this.userWarehouseCredentialsModel.findDatabricksOauthU2mForHostWithSecrets(
                user.userUuid,
                serverHostName,
                { strictPersonalOverlay: false },
            );
        return credential !== undefined;
    }

    async createBigqueryWarehouseCredentials(
        user: SessionUser,
        refreshToken: string,
    ) {
        // Guard before deleting: an OAuth callback without a refresh token
        // must not wipe the user's working credentials.
        if (!refreshToken) {
            throw new ParameterError(
                'Cannot create BigQuery user credentials without a Google refresh token',
            );
        }

        const bigqueryCredentials: UpsertUserWarehouseCredentials = {
            name: 'Default',
            credentials: {
                type: WarehouseTypes.BIGQUERY,
                authenticationType: BigqueryAuthenticationType.SSO,
                keyfileContents: {
                    type: 'authorized_user',
                    client_id: this.lightdashConfig.auth.google.oauth2ClientId!,
                    client_secret:
                        this.lightdashConfig.auth.google.oauth2ClientSecret!,
                    refresh_token: refreshToken,
                },
            },
        };
        const policy = await resolvePersonalCredentialPolicy(
            this.featureFlagModel,
            {
                organizationUuid: user.organizationUuid ?? null,
                userUuid: user.userUuid,
            },
        );
        if (policy.strictPersonalOverlay) {
            UserWarehouseCredentialsModel.normalizeCredentialsForPersistence(
                bigqueryCredentials,
                policy,
            );
        }
        // Remove old BigQuery credentials to prevent duplicates on re-authentication
        await this.userWarehouseCredentialsModel.deleteAllByUserAndWarehouseType(
            user.userUuid,
            WarehouseTypes.BIGQUERY,
        );

        await this.createWarehouseCredentialsWithPolicy(
            user,
            bigqueryCredentials,
            policy,
        );
    }

    async createSnowflakeWarehouseCredentials(
        user: SessionUser,
        refreshToken: string,
    ) {
        // Guard before writing: an OAuth callback without a refresh token must
        // not overwrite the user's working credentials.
        if (!refreshToken) {
            throw new ParameterError(
                'Cannot create Snowflake user credentials without a refresh token',
            );
        }

        // getAllByUserUuid returns oldest first, but queries resolve the
        // newest credential. Refresh that one, or a user who somehow holds two
        // would keep querying with the stale token we just skipped over.
        const existingSsoCredentials = (
            await this.userWarehouseCredentialsModel.getAllByUserUuid(
                user.userUuid,
            )
        )
            .filter(
                ({ credentials, project }) =>
                    project === null &&
                    credentials.type === WarehouseTypes.SNOWFLAKE &&
                    credentials.authenticationType ===
                        SnowflakeAuthenticationType.SSO,
            )
            .at(-1);

        const snowflakeCredentials: UpsertUserWarehouseCredentials = {
            name: existingSsoCredentials?.name ?? 'Default',
            credentials: {
                user: user.userUuid,
                type: WarehouseTypes.SNOWFLAKE,
                authenticationType: SnowflakeAuthenticationType.SSO,
                refreshToken,
            },
        };

        if (existingSsoCredentials) {
            await this.updateWarehouseCredentials(
                user,
                existingSsoCredentials.uuid,
                snowflakeCredentials,
            );
        } else {
            await this.createWarehouseCredentials(user, snowflakeCredentials);
        }
    }

    async createDatabricksWarehouseCredentials(
        user: SessionUser,
        refreshToken: string,
        options?: {
            projectUuid?: string;
            projectName?: string;
            serverHostName?: string;
            credentialsName?: string;
            oauthClientId?: string;
        },
    ) {
        const credentialsNameFromOptions = options?.credentialsName?.trim();
        const projectName = options?.projectName?.trim();
        const serverHostName = options?.serverHostName?.trim();
        let credentialsName = 'Default';
        if (credentialsNameFromOptions) {
            credentialsName = credentialsNameFromOptions;
        } else if (serverHostName) {
            credentialsName = `Databricks (${serverHostName})`;
        }
        const databricksCredentials: UpsertUserWarehouseCredentials = {
            name: credentialsName,
            credentials: {
                type: WarehouseTypes.DATABRICKS,
                authenticationType: DatabricksAuthenticationType.OAUTH_U2M,
                refreshToken,
                serverHostName,
                oauthClientId: options?.oauthClientId,
            },
        };

        if (options?.projectUuid) {
            if (serverHostName) {
                const matchingCredential =
                    await this.userWarehouseCredentialsModel.findDatabricksOauthU2mForHostWithSecrets(
                        user.userUuid,
                        serverHostName,
                        { strictPersonalOverlay: false },
                        {
                            projectUuid: options.projectUuid,
                        },
                    );
                if (matchingCredential) {
                    return this.updateWarehouseCredentials(
                        user,
                        matchingCredential.uuid,
                        databricksCredentials,
                    );
                }
            }

            const existingCredentials =
                await this.userWarehouseCredentialsModel.findForProject(
                    options.projectUuid,
                    user.userUuid,
                    WarehouseTypes.DATABRICKS,
                );
            if (existingCredentials) {
                return this.updateWarehouseCredentials(
                    user,
                    existingCredentials.uuid,
                    databricksCredentials,
                );
            }

            return this.createWarehouseCredentials(
                user,
                databricksCredentials,
                options.projectUuid,
            );
        }

        if (serverHostName) {
            const existingCredentials =
                await this.userWarehouseCredentialsModel.findDatabricksOauthU2mForHostWithSecrets(
                    user.userUuid,
                    serverHostName,
                    { strictPersonalOverlay: false },
                    {
                        includeProjectScoped: false,
                    },
                );
            if (existingCredentials) {
                return this.updateWarehouseCredentials(
                    user,
                    existingCredentials.uuid,
                    databricksCredentials,
                );
            }
        }

        return this.createWarehouseCredentials(user, databricksCredentials);
    }

    static isAwsSsoAuthorizationPending(error: unknown): boolean {
        const errorName = (error as { name?: string })?.name;
        return (
            errorName === 'AuthorizationPendingException' ||
            errorName === 'SlowDownException'
        );
    }

    private static validateRedshiftAwsSsoStartRequest(
        data: RedshiftAwsSsoStartRequest,
    ) {
        try {
            if (!data.startUrl) {
                throw new Error('Missing start URL');
            }
            const startUrl = new URL(data.startUrl);
            if (startUrl.protocol !== 'https:') {
                throw new Error('Invalid protocol');
            }
        } catch {
            throw new ParameterError('AWS access portal URL must be valid.');
        }

        if (!data.region?.trim()) {
            throw new ParameterError(
                'AWS IAM Identity Center region is required.',
            );
        }
    }

    private static validateRedshiftAwsSsoCompleteRequest(
        data: RedshiftAwsSsoCompleteRequest,
    ) {
        if (!data.accountId || !/^\d{12}$/.test(data.accountId.trim())) {
            throw new ParameterError(
                'AWS account ID must be a 12 digit number.',
            );
        }

        if (!data.roleName?.trim()) {
            throw new ParameterError('AWS role name is required.');
        }
    }

    async startRedshiftAwsSsoDeviceAuthorization(
        data: RedshiftAwsSsoStartRequest,
    ): Promise<{
        session: RedshiftAwsSsoSession;
        results: RedshiftAwsSsoStartResults;
    }> {
        UserService.validateRedshiftAwsSsoStartRequest(data);

        const region = data.region!.trim();
        const startUrl = data.startUrl!.trim();
        this.logger.info('Starting Redshift AWS SSO device authorization', {
            region,
        });
        const client = new SSOOIDCClient({ region });
        const registeredClient = await client.send(
            new RegisterClientCommand({
                clientName: 'Lightdash Redshift AWS SSO',
                clientType: 'public',
            }),
        );

        if (!registeredClient.clientId || !registeredClient.clientSecret) {
            throw new ParameterError(
                'AWS IAM Identity Center did not return client registration details.',
            );
        }

        const authorization = await client.send(
            new StartDeviceAuthorizationCommand({
                clientId: registeredClient.clientId,
                clientSecret: registeredClient.clientSecret,
                startUrl,
            }),
        );

        if (
            !authorization.deviceCode ||
            !authorization.verificationUri ||
            !authorization.verificationUriComplete ||
            !authorization.userCode ||
            authorization.expiresIn === undefined ||
            authorization.interval === undefined
        ) {
            throw new ParameterError(
                'AWS IAM Identity Center did not return device authorization details.',
            );
        }

        return {
            session: {
                clientId: registeredClient.clientId,
                clientSecret: registeredClient.clientSecret,
                deviceCode: authorization.deviceCode,
                region,
                startUrl,
                expiresAt: Date.now() + authorization.expiresIn * 1000,
            },
            results: {
                verificationUri: authorization.verificationUri,
                verificationUriComplete: authorization.verificationUriComplete,
                userCode: authorization.userCode,
                expiresIn: authorization.expiresIn,
                interval: authorization.interval,
            },
        };
    }

    async completeRedshiftAwsSsoDeviceAuthorization(
        user: SessionUser,
        session: RedshiftAwsSsoSession | undefined,
        data: RedshiftAwsSsoCompleteRequest,
    ): Promise<RedshiftAwsSsoCompleteResults> {
        if (!session) {
            throw new ParameterError('AWS SSO login has not been started.');
        }

        if (session.expiresAt < Date.now()) {
            throw new ParameterError('AWS SSO login has expired. Try again.');
        }

        UserService.validateRedshiftAwsSsoCompleteRequest(data);

        const oidcClient = new SSOOIDCClient({ region: session.region });
        let accessToken: string | undefined;

        try {
            const token = await oidcClient.send(
                new CreateTokenCommand({
                    clientId: session.clientId,
                    clientSecret: session.clientSecret,
                    deviceCode: session.deviceCode,
                    grantType: AWS_SSO_DEVICE_GRANT_TYPE,
                }),
            );
            accessToken = token.accessToken;
        } catch (e) {
            if (UserService.isAwsSsoAuthorizationPending(e)) {
                return { status: 'pending' };
            }
            throw e;
        }

        if (!accessToken) {
            throw new ParameterError(
                'AWS IAM Identity Center did not return an access token.',
            );
        }

        const ssoClient = new SSOClient({ region: session.region });
        const roleCredentials = await ssoClient.send(
            new GetRoleCredentialsCommand({
                accessToken,
                accountId: data.accountId!.trim(),
                roleName: data.roleName!.trim(),
            }),
        );

        const awsCredentials = roleCredentials.roleCredentials;
        if (
            !awsCredentials?.accessKeyId ||
            !awsCredentials.secretAccessKey ||
            !awsCredentials.sessionToken
        ) {
            throw new ParameterError(
                'AWS IAM Identity Center did not return role credentials.',
            );
        }

        const roleName = data.roleName!.trim();
        const credentialsName =
            data.credentialsName?.trim() || `Redshift AWS SSO (${roleName})`;
        const projectName = data.projectName?.trim();
        const redshiftCredentials: UpsertUserWarehouseCredentials = {
            name: credentialsName,
            credentials: {
                type: WarehouseTypes.REDSHIFT,
                authenticationType: RedshiftAuthenticationType.IAM_BROWSER,
                user: data.databaseUser?.trim() ?? '',
                accessKeyId: awsCredentials.accessKeyId,
                secretAccessKey: awsCredentials.secretAccessKey,
                sessionToken: awsCredentials.sessionToken,
            },
        };

        const existingCredentials = data.projectUuid
            ? await this.userWarehouseCredentialsModel.findForProject(
                  data.projectUuid,
                  user.userUuid,
                  WarehouseTypes.REDSHIFT,
              )
            : undefined;
        const credentials = existingCredentials
            ? await this.updateWarehouseCredentials(
                  user,
                  existingCredentials.uuid,
                  redshiftCredentials,
              )
            : await this.createWarehouseCredentials(
                  user,
                  {
                      ...redshiftCredentials,
                      name: projectName
                          ? `Redshift AWS SSO (${projectName})`
                          : redshiftCredentials.name,
                  },
                  data.projectUuid,
              );

        return {
            status: 'authenticated',
            credentials,
        };
    }

    async createWarehouseCredentials(
        user: SessionUser,
        data: UpsertUserWarehouseCredentials,
        projectUuid?: string,
    ) {
        const policy = await resolvePersonalCredentialPolicy(
            this.featureFlagModel,
            {
                organizationUuid: user.organizationUuid ?? null,
                userUuid: user.userUuid,
            },
        );
        return this.createWarehouseCredentialsWithPolicy(
            user,
            data,
            policy,
            projectUuid,
        );
    }

    private async createWarehouseCredentialsWithPolicy(
        user: SessionUser,
        data: UpsertUserWarehouseCredentials,
        policy: PersonalCredentialPersistencePolicy,
        projectUuid?: string,
    ) {
        const userWarehouseCredentialsUuid =
            await this.userWarehouseCredentialsModel.create(
                user.userUuid,
                data,
                policy,
                projectUuid,
            );
        this.analytics.track({
            userId: user.userUuid,
            event: 'user_warehouse_credentials.created',
            properties: {
                credentialsId: userWarehouseCredentialsUuid,
                warehouseType: data.credentials.type,
            },
        });
        return this.userWarehouseCredentialsModel.getByUuid(
            userWarehouseCredentialsUuid,
        );
    }

    async updateWarehouseCredentials(
        user: SessionUser,
        userWarehouseCredentialsUuid: string,
        data: UpsertUserWarehouseCredentials,
    ) {
        await this.userWarehouseCredentialsModel.update(
            user.userUuid,
            userWarehouseCredentialsUuid,
            data,
            await resolvePersonalCredentialPolicy(this.featureFlagModel, {
                organizationUuid: user.organizationUuid ?? null,
                userUuid: user.userUuid,
            }),
        );
        this.analytics.track({
            userId: user.userUuid,
            event: 'user_warehouse_credentials.updated',
            properties: {
                credentialsId: userWarehouseCredentialsUuid,
                warehouseType: data.credentials.type,
            },
        });
        return this.userWarehouseCredentialsModel.getByUuid(
            userWarehouseCredentialsUuid,
        );
    }

    async deleteWarehouseCredentials(
        user: SessionUser,
        userWarehouseCredentialsUuid: string,
    ) {
        const deletedAi =
            await this.userWarehouseCredentialsModel.deleteAiCredential(
                user.userUuid,
                userWarehouseCredentialsUuid,
            );
        if (!deletedAi) {
            await this.userWarehouseCredentialsModel.delete(
                user.userUuid,
                userWarehouseCredentialsUuid,
            );
        }
        trackSafely(() =>
            this.analytics.track({
                userId: user.userUuid,
                event: 'user_warehouse_credentials.deleted',
                properties: {
                    credentialsId: userWarehouseCredentialsUuid,
                },
            }),
        );
        if (deletedAi) {
            const { enabled } = await this.featureFlagModel
                .get({ user, featureFlagId: FeatureFlags.AgentIdentity })
                .catch(() => ({ enabled: false }));
            if (enabled) {
                this.logger.info('Agent sign-in disconnected', {
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid ?? null,
                });
                trackSafely(() =>
                    this.analytics.track({
                        userId: user.userUuid,
                        event: 'agent_identity.disconnected',
                        properties: {
                            organizationId: user.organizationUuid ?? null,
                            userId: user.userUuid,
                            projectId: deletedAi.projectUuid,
                            warehouseType: deletedAi.warehouseType,
                        },
                    }),
                );
            }
        }
    }

    private getRedirectUri(issuer: OpenIdIdentityIssuerType) {
        switch (issuer) {
            case OpenIdIdentityIssuerType.AZUREAD:
                return this.lightdashConfig.auth.azuread.loginPath;
            case OpenIdIdentityIssuerType.GOOGLE:
                return this.lightdashConfig.auth.google.loginPath;
            case OpenIdIdentityIssuerType.OKTA:
                return this.lightdashConfig.auth.okta.loginPath;
            case OpenIdIdentityIssuerType.ONELOGIN:
                return this.lightdashConfig.auth.oneLogin.loginPath;
            case OpenIdIdentityIssuerType.GENERIC_OIDC:
                return this.lightdashConfig.auth.oidc.loginPath;
            case OpenIdIdentityIssuerType.SNOWFLAKE:
                return this.lightdashConfig.auth.snowflake.loginPath;
            case OpenIdIdentityIssuerType.DATABRICKS:
                return this.lightdashConfig.auth.databricks.loginPath;
            case OpenIdIdentityIssuerType.SLACK:
                throw new NotImplementedError('Slack login is not supported');
            default:
                assertUnreachable(
                    issuer,
                    `Invalid login option for issuer ${issuer}`,
                );
        }
        return undefined;
    }

    private getInstanceLoginOptions() {
        const options = new Set<LoginOptionTypes>();
        if (!this.lightdashConfig.auth.disablePasswordAuthentication) {
            options.add(LocalIssuerTypes.EMAIL);
        }
        if (this.lightdashConfig.auth.google.enabled) {
            options.add(OpenIdIdentityIssuerType.GOOGLE);
        }
        if (this.lightdashConfig.auth.azuread?.oauth2ClientId !== undefined) {
            options.add(OpenIdIdentityIssuerType.AZUREAD);
        }
        if (this.lightdashConfig.auth.oneLogin?.oauth2ClientId) {
            options.add(OpenIdIdentityIssuerType.ONELOGIN);
        }
        if (this.lightdashConfig.auth.okta?.oauth2ClientId) {
            options.add(OpenIdIdentityIssuerType.OKTA);
        }
        if (this.lightdashConfig.auth.oidc.clientId) {
            options.add(OpenIdIdentityIssuerType.GENERIC_OIDC);
        }
        return options;
    }

    async getMobileLoginPresentation(): Promise<{
        ssoPresentation: MobileLoginSsoPresentation;
        localEmailAvailable: boolean;
    }> {
        const instanceOptions = this.getInstanceLoginOptions();
        const localEmailAvailable = instanceOptions.has(LocalIssuerTypes.EMAIL);
        const instanceSsoProviders = Array.from(instanceOptions).filter(
            isOpenIdIdentityIssuerType,
        );

        try {
            const policySummaries =
                await this.organizationSsoModel.findAllPolicySummaries();
            const routingPolicies = policySummaries.filter(
                ({ provider, enabled }) =>
                    enabled || provider === OrganizationSsoProvider.GOOGLE,
            );
            const possibleProviders = new Set<string>(instanceSsoProviders);

            for (const policy of routingPolicies) {
                if (policy.enabled) {
                    possibleProviders.add(policy.provider);
                }
            }

            if (possibleProviders.size === 0) {
                return {
                    ssoPresentation: { kind: 'none' },
                    localEmailAvailable,
                };
            }

            if (routingPolicies.length > 0 || possibleProviders.size !== 1) {
                return {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable,
                };
            }

            const [provider] = possibleProviders;
            if (!isMobileLoginSsoProvider(provider)) {
                return {
                    ssoPresentation: { kind: 'neutral' },
                    localEmailAvailable,
                };
            }

            return {
                ssoPresentation: { kind: 'branded', provider },
                localEmailAvailable,
            };
        } catch (error) {
            Logger.warn('Failed to resolve mobile login presentation', {
                error: error instanceof Error ? error.message : String(error),
            });
            return {
                ssoPresentation: { kind: 'neutral' },
                localEmailAvailable,
            };
        }
    }

    private getManagedSignInClientId(
        platform: MobilePlatform,
    ): string | undefined {
        const { microsoftManagedSignIn } = this.lightdashConfig.auth;
        return platform === 'ios'
            ? microsoftManagedSignIn.iosClientId
            : microsoftManagedSignIn.androidClientId;
    }

    private async findManagedSignInTenantId(
        email: string | undefined,
        useAccount: boolean,
    ): Promise<string | undefined> {
        const envTenantId = this.lightdashConfig.auth.azuread.oauth2TenantId;
        if (envTenantId) {
            return envTenantId;
        }
        if (!email) {
            return undefined;
        }
        const { matchingMethods } =
            await this.getEnabledOrganizationSsoMethodsForEmail(email, {
                useAccount,
            });
        const tenantIds = new Set(
            matchingMethods
                .filter(
                    (method) =>
                        method.provider === OrganizationSsoProvider.AZUREAD,
                )
                .map(
                    (method) =>
                        (method.config as AzureAdSsoConfig).oauth2TenantId,
                )
                .filter((tenantId): tenantId is string => !!tenantId),
        );
        if (tenantIds.size !== 1) {
            return undefined;
        }
        const [tenantId] = tenantIds;
        return tenantId;
    }

    async getManagedSignIn(
        platform: MobilePlatform | undefined,
        email: string | undefined,
        { useAccount }: { useAccount: boolean } = { useAccount: true },
    ): Promise<ManagedSignIn | undefined> {
        if (!platform) {
            return undefined;
        }
        const clientId = this.getManagedSignInClientId(platform);
        if (!clientId) {
            return undefined;
        }
        try {
            const tenantId = await this.findManagedSignInTenantId(
                email,
                useAccount,
            );
            if (!tenantId) {
                return undefined;
            }
            return {
                provider: MANAGED_SIGN_IN_PROVIDER,
                clientId,
                authority: getMicrosoftAuthority(tenantId),
                tenantId,
                scopes: MANAGED_SIGN_IN_SCOPES,
            };
        } catch (error) {
            Logger.warn('Failed to resolve managed sign-in options', {
                error: error instanceof Error ? error.message : String(error),
            });
            return undefined;
        }
    }

    private applyMobileLoginIntent(
        loginOptions: UserLoginOptions,
        email: string | undefined,
        mobileLoginIntent: MobileLoginIntent | undefined,
    ): UserLoginOptions {
        const { needsVerification } = loginOptions;
        if (mobileLoginIntent === 'local') {
            return {
                showOptions: loginOptions.showOptions.filter(
                    (option) =>
                        option === LocalIssuerTypes.EMAIL ||
                        option === LocalIssuerTypes.EMAIL_OTP,
                ),
                forceRedirect: false,
                redirectUri: undefined,
                needsVerification,
            };
        }

        if (mobileLoginIntent === 'sso') {
            const showOptions = loginOptions.showOptions.filter(
                isOpenIdIdentityIssuerType,
            );
            // A domain match alone must not pick the provider for the user
            if (email && showOptions.length === 1 && !needsVerification) {
                return {
                    showOptions,
                    forceRedirect: true,
                    redirectUri: new URL(
                        `/api/v1${this.getRedirectUri(
                            showOptions[0],
                        )}?login_hint=${encodeURIComponent(email)}`,
                        this.lightdashConfig.siteUrl,
                    ).href,
                };
            }

            return {
                showOptions,
                forceRedirect: false,
                redirectUri: undefined,
                needsVerification,
            };
        }

        return loginOptions;
    }

    /**
     * Sign-in options from the email's domain and the instance settings
     * only. A known and an unknown address on one domain get the same answer,
     * so it says nothing about whether an account exists.
     *
     * It lists every method someone on the domain might use and never
     * redirects: a domain can match an organization the user is not in, and
     * each method is still checked against the account when it is used.
     */
    private async getLoginOptionsForDomain(
        email: string,
    ): Promise<UserLoginOptions> {
        const { matchingMethods } =
            await this.getEnabledOrganizationSsoMethodsForEmail(email, {
                useAccount: false,
            });
        const showOptions = new Set<LoginOptionTypes>();
        this.getInstanceLoginOptions().forEach((option) => {
            showOptions.add(option);
            // The password field cannot be swapped for the emailed code
            // without knowing the account, so both are offered
            if (
                option === LocalIssuerTypes.EMAIL &&
                this.lightdashConfig.smtp
            ) {
                showOptions.add(LocalIssuerTypes.EMAIL_OTP);
            }
        });
        matchingMethods.forEach((method) =>
            showOptions.add(
                method.provider as unknown as OpenIdIdentityIssuerType,
            ),
        );
        return {
            showOptions: Array.from(showOptions),
            forceRedirect: false,
            redirectUri: undefined,
            needsVerification: true,
        };
    }

    /**
     * Whether sign-in options may be answered from the account behind the
     * email. With the CAPTCHA on, only a caller that passes it gets that
     * answer; everyone else, native apps included, gets the domain's.
     */
    async canLoginOptionsUseAccount(
        recaptchaToken: string | undefined,
    ): Promise<boolean> {
        if (!this.lightdashConfig.auth.recaptcha?.enabled) {
            return true;
        }
        if (!recaptchaToken) {
            return false;
        }
        try {
            await verifyRecaptchaIfEnabled(
                this.lightdashConfig,
                recaptchaToken,
                'login_options',
            );
            return true;
        } catch (e) {
            // A refused token gets the domain's answer. If the check cannot
            // be reached the sign-in page must keep working as before.
            return !(e instanceof ForbiddenError);
        }
    }

    private async getUnfilteredLoginOptions(
        email?: string,
        useAccount: boolean = true,
    ): Promise<UserLoginOptions> {
        const instancesOptions = this.getInstanceLoginOptions();
        if (!email) {
            return {
                showOptions: Array.from(instancesOptions),
                forceRedirect: false,
                redirectUri: undefined,
            };
        }
        if (!useAccount) {
            return this.getLoginOptionsForDomain(email);
        }

        // Discover all enabled per-org SSO methods whose effective whitelist
        // matches the email's domain. When any per-org method matches, it
        // takes precedence over instance-level SSO providers for this user.
        const domain = email.split('@')[1]?.toLowerCase();
        const {
            existingUser,
            matchingMethods: matchingPerOrgMethods,
            userOrganizationUuids,
        } = await this.getEnabledOrganizationSsoMethodsForEmail(email);
        // Per-org Google policy rows for the domain (includes disabled rows —
        // a `google` row exists precisely to record an opt-out, which the
        // enabled-only discovery above would never surface).
        const allGoogleMethods = domain
            ? await this.organizationSsoModel.findGoogleMethodsForEmailDomain(
                  domain,
              )
            : [];

        // Security: if the email belongs to an existing Lightdash user, only
        // surface SSO methods from orgs they actually belong to. Prevents a
        // malicious admin of org B from silently re-routing org A's existing
        // users to their own Azure tenant by claiming the domain. Brand-new
        // users (no account yet) still see all matching methods — the
        // upstream feature flag + ops vetting is the gate for that case.
        let matchingGoogleMethods = allGoogleMethods;
        if (userOrganizationUuids) {
            matchingGoogleMethods = allGoogleMethods.filter((m) =>
                userOrganizationUuids.has(m.organizationUuid),
            );
        }

        // Google is enabled by default (shared instance OAuth app), so absence
        // of a `google` row means "follow the instance default". An org opts
        // out by storing a row with enabled=false for its domains — that
        // suppresses the instance Google button here and is enforced
        // server-side by isLoginMethodAllowed.
        const googleEnabledForUser =
            instancesOptions.has(OpenIdIdentityIssuerType.GOOGLE) &&
            !matchingGoogleMethods.some((m) => !m.enabled);

        // Each SSO provider enum value maps 1:1 to its OpenIdIdentityIssuerType
        // string (e.g. 'azuread'); funnel through unknown to satisfy TS.
        const matchingPerOrgProviders = new Set<OpenIdIdentityIssuerType>(
            matchingPerOrgMethods.map(
                (m) => m.provider as unknown as OpenIdIdentityIssuerType,
            ),
        );

        const openIdIssuers = await this.userModel.getOpenIdIssuers(email);
        const hasPassword = await this.userModel.hasPasswordByEmail(email);
        let shouldShowEmailOtp = false;
        if (existingUser && !hasPassword) {
            const [hasPasswordLogin, hasOpenIdIdentity, isEmailLoginAllowed] =
                await Promise.all([
                    this.userModel.hasPassword(existingUser.userUuid),
                    this.userModel.hasOpenIdIdentity(existingUser.userUuid),
                    this.isLoginMethodAllowed(
                        email,
                        LocalIssuerTypes.EMAIL_OTP,
                    ),
                ]);
            shouldShowEmailOtp =
                !hasPasswordLogin && !hasOpenIdIdentity && isEmailLoginAllowed;
        }
        const applyEmailOtpOption = (
            options: LoginOptionTypes[],
        ): LoginOptionTypes[] => {
            if (!shouldShowEmailOtp) return options;
            if (options.includes(LocalIssuerTypes.EMAIL_OTP)) return options;
            if (options.includes(LocalIssuerTypes.EMAIL)) {
                return options.map((option) =>
                    option === LocalIssuerTypes.EMAIL
                        ? LocalIssuerTypes.EMAIL_OTP
                        : option,
                );
            }
            return [LocalIssuerTypes.EMAIL_OTP, ...options];
        };

        let ssoOptionsForUser: OpenIdIdentityIssuerType[];
        let passwordAllowedForUser: boolean;

        if (matchingPerOrgMethods.length > 0) {
            // Per-org SSO suppresses instance-level SSO providers for this
            // email's domain. Google is a per-org provider like the others:
            // an enabled `google` row flows through discovery above and shows
            // here; otherwise it follows the instance default.
            ssoOptionsForUser = Array.from(matchingPerOrgProviders);
            // Password visibility is governed by the SSO rows: lenient rule
            // — ANY matching method that permits password → show password.
            passwordAllowedForUser = matchingPerOrgMethods.some(
                (m) => m.allowPassword,
            );
        } else {
            // No per-org SSO matches: instance-level behavior preserved.
            // Show OIDC issuers the user has previously linked (filtered to
            // instance-supported providers), dropping Google if the org
            // opted out for this domain.
            ssoOptionsForUser = openIdIssuers.filter(
                (o) =>
                    instancesOptions.has(o) &&
                    (googleEnabledForUser ||
                        o !== OpenIdIdentityIssuerType.GOOGLE),
            );
            passwordAllowedForUser = true;
        }

        const showOptions: LoginOptionTypes[] = [...ssoOptionsForUser];
        if (
            passwordAllowedForUser &&
            hasPassword &&
            instancesOptions.has(LocalIssuerTypes.EMAIL)
        ) {
            showOptions.unshift(LocalIssuerTypes.EMAIL);
        }

        // If the precheck yielded nothing for this email, fall back to
        // instance-level options so the user isn't shown an empty form.
        // This branch only fires when no per-org SSO matched and the user
        // has no linked identity or password — i.e. they're effectively a
        // new signup.
        if (showOptions.length === 0) {
            return {
                showOptions: applyEmailOtpOption(
                    Array.from(instancesOptions).filter(
                        (o) =>
                            googleEnabledForUser ||
                            o !== OpenIdIdentityIssuerType.GOOGLE,
                    ),
                ),
                forceRedirect: false,
                redirectUri: undefined,
            };
        }

        const loginOptions = applyEmailOtpOption(showOptions);
        const oidcOptions = loginOptions.filter(isOpenIdIdentityIssuerType);
        // Auto-redirect when there is genuinely a single option (one OIDC
        // provider, no password input). Wrong-account loops are mitigated
        // by forwarding `login_hint` to the provider so the right account
        // is surfaced.
        if (oidcOptions.length === 1 && loginOptions.length === 1) {
            return {
                showOptions: loginOptions,
                forceRedirect: true,
                redirectUri: new URL(
                    `/api/v1${this.getRedirectUri(
                        oidcOptions[0],
                    )}?login_hint=${encodeURIComponent(email)}`,
                    this.lightdashConfig.siteUrl,
                ).href,
            };
        }
        return {
            showOptions: loginOptions,
            forceRedirect: false,
            redirectUri: undefined,
        };
    }

    async getLoginOptions(
        email?: string,
        mobileLoginIntent?: MobileLoginIntent,
        { useAccount }: { useAccount: boolean } = { useAccount: true },
    ): Promise<UserLoginOptions> {
        const loginOptions = await this.getUnfilteredLoginOptions(
            email,
            useAccount,
        );
        return this.applyMobileLoginIntent(
            loginOptions,
            email,
            mobileLoginIntent,
        );
    }

    /**
     * Loads the SessionUser for the dedicated `users` row provisioned for this
     * service account. Abilities are derived from the SA's scopes via
     * `applyServiceAccountAbilities` inside
     * `UserModel.generateUserAbilityBuilder`.
     */
    async getSessionUserForServiceAccount(
        serviceAccount: Pick<ServiceAccount, 'userUuid' | 'organizationUuid'>,
    ): Promise<SessionUser> {
        return this.userModel.findSessionUserAndOrgByUuid(
            serviceAccount.userUuid,
            serviceAccount.organizationUuid,
        );
    }

    async getHeadlessServiceAccountSessionUser(
        userUuid: string,
        organizationUuid?: string,
    ): Promise<
        | (SessionUser & {
              serviceAccount: { uuid: string; description: string };
          })
        | undefined
    > {
        if (this.lightdashConfig.license.licenseKey === null) {
            return undefined;
        }
        const serviceAccount =
            await this.userModel.findServiceAccountByUserUuid(userUuid);
        if (!serviceAccount) {
            return undefined;
        }
        if (serviceAccount.expiresAt && serviceAccount.expiresAt < new Date()) {
            return undefined;
        }
        const isScimOnly =
            serviceAccount.scopes.length === 1 &&
            serviceAccount.scopes[0] === ServiceAccountScope.SCIM_MANAGE;
        if (isScimOnly) {
            return undefined;
        }
        if (
            organizationUuid !== undefined &&
            organizationUuid !== serviceAccount.organizationUuid
        ) {
            return undefined;
        }
        const sessionUser = await this.getSessionUserForServiceAccount({
            userUuid,
            organizationUuid: serviceAccount.organizationUuid,
        });
        return {
            ...sessionUser,
            serviceAccount: {
                uuid: serviceAccount.uuid,
                description: serviceAccount.description,
            },
        };
    }

    async isOpenIdLinked(
        userUuid: string,
        issuerType: OpenIdIdentityIssuerType,
    ): Promise<boolean> {
        const openId = await this.userModel.getOpenIdByIssuerType(
            userUuid,
            issuerType,
        );

        return openId !== undefined;
    }

    private async isImpersonationEnabled(
        user: Pick<
            LightdashUser,
            'userUuid' | 'organizationUuid' | 'organizationName'
        >,
    ): Promise<boolean> {
        if (!user.organizationUuid) {
            return false;
        }
        return this.organizationModel.getImpersonationEnabled(
            user.organizationUuid,
        );
    }

    async startImpersonation(
        adminUser: SessionUser,
        targetUserUuid: string,
        {
            isSessionAuth,
            getImpersonation,
            setImpersonation,
            context,
        }: {
            isSessionAuth: boolean;
            getImpersonation: () => { targetUserUuid: string } | undefined;
            setImpersonation: (data: {
                adminUserUuid: string;
                adminName: string;
                adminEmail: string;
                adminFirstName?: string;
                adminLastName?: string;
                adminRole: string;
                targetUserUuid: string;
                startedAt: string;
            }) => void;
            context?: AuthAuditContext;
        },
    ): Promise<void> {
        const emitDenied = (reason: string, targetOrgUuid?: string) =>
            emitAuthAuditEvent({
                actor: createActorFromUser(adminUser),
                action: 'impersonation_start',
                resourceType: 'User',
                status: 'denied',
                reason,
                organizationUuid:
                    targetOrgUuid ?? adminUser.organizationUuid ?? undefined,
                metadata: { targetUserUuid },
                context,
            });

        if (!(await this.isImpersonationEnabled(adminUser))) {
            emitDenied('User impersonation is not enabled');
            throw new ForbiddenError('User impersonation is not enabled');
        }

        if (!isSessionAuth) {
            emitDenied('Impersonation requires session authentication');
            throw new ForbiddenError(
                'Impersonation requires session authentication',
            );
        }

        // Prevent recursive impersonation
        if (getImpersonation()) {
            emitDenied(
                'Cannot start impersonation while already impersonating',
            );
            throw new ForbiddenError(
                'Cannot start impersonation while already impersonating',
            );
        }

        // Prevent self-impersonation
        if (adminUser.userUuid === targetUserUuid) {
            emitDenied('Cannot impersonate yourself');
            throw new ParameterError('Cannot impersonate yourself');
        }

        // Load target user details
        const targetUser =
            await this.userModel.getUserDetailsByUuid(targetUserUuid);

        // Check permissions using CASL (includes org match and isActive)
        const auditedAbility = this.createAuditedAbility(adminUser);
        if (
            auditedAbility.withStoredOwner(targetUser.organizationUuid).cannot(
                'impersonate',
                subject('User', {
                    organizationUuid: targetUser.organizationUuid!,
                    isActive: targetUser.isActive,
                    metadata: { targetUserUuid },
                }),
            )
        ) {
            emitDenied(
                "You don't have permissions to impersonate this user",
                targetUser.organizationUuid ?? undefined,
            );
            throw new ForbiddenError(
                "You don't have permissions to impersonate this user",
            );
        }

        setImpersonation({
            adminUserUuid: adminUser.userUuid,
            adminName: `${adminUser.firstName} ${adminUser.lastName}`,
            adminEmail: adminUser.email ?? '',
            adminFirstName: adminUser.firstName,
            adminLastName: adminUser.lastName,
            adminRole: adminUser.role ?? 'unknown',
            targetUserUuid,
            startedAt: new Date().toISOString(),
        });

        this.logger.info(
            `Impersonation started: admin ${adminUser.userUuid} (${adminUser.firstName} ${adminUser.lastName}) is now impersonating user ${targetUserUuid} in organization ${adminUser.organizationUuid}`,
        );

        this.analytics.track({
            event: 'user.impersonation_started',
            userId: adminUser.userUuid,
            properties: {
                adminUserUuid: adminUser.userUuid,
                targetUserUuid,
                organizationUuid: adminUser.organizationUuid!,
            },
        });

        emitAuthAuditEvent({
            actor: createActorFromUser(adminUser),
            action: 'impersonation_start',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid:
                targetUser.organizationUuid ??
                adminUser.organizationUuid ??
                undefined,
            metadata: { targetUserUuid },
            context,
        });
    }

    async stopImpersonation({
        getImpersonation,
        clearImpersonation,
        context,
    }: {
        getImpersonation: () =>
            | { adminUserUuid: string; targetUserUuid: string }
            | undefined;
        clearImpersonation: () => void;
        context?: AuthAuditContext;
    }): Promise<void> {
        const impersonation = getImpersonation();

        if (!impersonation) {
            return;
        }

        const { adminUserUuid, targetUserUuid } = impersonation;
        const adminUser =
            await this.userModel.getUserDetailsByUuid(adminUserUuid);

        clearImpersonation();

        this.logger.info(
            `Impersonation stopped: admin ${adminUserUuid} (${adminUser.firstName} ${adminUser.lastName}) stopped impersonating user ${targetUserUuid} in organization ${adminUser.organizationUuid}`,
        );

        this.analytics.track({
            event: 'user.impersonation_stopped',
            userId: adminUserUuid,
            properties: {
                adminUserUuid,
                targetUserUuid,
                organizationUuid: adminUser.organizationUuid!,
            },
        });

        emitAuthAuditEvent({
            actor: createActorFromUser(adminUser),
            action: 'impersonation_stop',
            resourceType: 'User',
            status: 'allowed',
            organizationUuid: adminUser.organizationUuid ?? undefined,
            metadata: { targetUserUuid },
            context,
        });
    }
}
