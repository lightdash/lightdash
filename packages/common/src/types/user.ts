import { type AbilityBuilder } from '@casl/ability';
import { type EmbedActorAccess } from '../authorization/embedActorAbility';
import { type MemberAbility } from '../authorization/types';
import { type AnyType } from './any';
import { type ManagedSignIn } from './managedSignIn';
import { OpenIdIdentityIssuerType } from './openIdIdentity';
import { type OrganizationMemberRole } from './organizationMemberProfile';
import { type PersonalAccessTokenContext } from './personalAccessToken';
import { type PromotionAction } from './promotion';
import { type UserAvatarColorValue } from './userAvatars';

export type UserAsCodeRole =
    | {
          type: 'system';
          name: OrganizationMemberRole;
      }
    | {
          type: 'custom';
          name: string;
      };

export type UserAsCode = {
    version: 1;
    email: string;
    firstName?: string;
    lastName?: string;
    disabled: boolean;
    /** Primary organization role (system or custom). */
    role: UserAsCodeRole;
    /**
     * Extra organization custom roles held on top of `role` (role sets).
     * Omitted when the user holds a single role; older servers reject the
     * field instead of silently dropping it.
     */
    additionalRoles?: Extract<UserAsCodeRole, { type: 'custom' }>[];
};

export enum UserAsCodeLifecycleStatus {
    READY = 'ready',
    AWAITING_AUTHENTICATION = 'awaiting authentication',
}

export enum UserAsCodeInvitationStatus {
    NOT_REQUESTED = 'not requested',
    SENT = 'sent',
    SKIPPED_AUTHENTICATED = 'skipped authenticated',
    SKIPPED_DISABLED = 'skipped disabled',
    SKIPPED_VALID_INVITE = 'skipped valid invite',
}

export type ApiUserAsCodeListResponse = {
    status: 'ok';
    results: {
        users: UserAsCode[];
    };
};

export type ApiUserAsCodeUpsertResponse = {
    status: 'ok';
    results: {
        action:
            | PromotionAction.CREATE
            | PromotionAction.UPDATE
            | PromotionAction.NO_CHANGES;
        lifecycle: UserAsCodeLifecycleStatus;
        invitation: UserAsCodeInvitationStatus;
    };
};

export type AccountUser = {
    /**
     * @deprecated Use `userUuid` for registered users. This field should only
     * be used for anonymous users (where no `userUuid` exists).
     */
    id: string;
    email: string | undefined;
    /* Whether the user can login */
    isActive: boolean;
    abilityRules: AbilityBuilder<MemberAbility>['rules'];
    ability: MemberAbility;
    /* Set only on the actor of an embed token, whose role is narrowed */
    embedActorAccess?: EmbedActorAccess;
    /* Is this a registered/known user in our DB or an anonymous/external user? */
    type: 'registered' | 'anonymous';
};

export interface LightdashUser {
    userUuid: string;
    firstName: string;
    lastName: string;
    organizationUuid?: string;
    organizationName?: string;
    organizationCreatedAt?: Date;
    userId: number;
    role?: OrganizationMemberRole;
    roleUuid?: string;
    isTrackingAnonymized: boolean;
    isMarketingOptedIn: boolean;
    isSetupComplete: boolean;
    email: string | undefined;
    /* Whether the user can login */
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    /* IANA timezone the user prefers query results rendered in. */
    timezone: string | null;
    /* Content-addressed path to the uploaded avatar image; null when none uploaded. */
    avatarUrl: string | null;
    /* Explicit gradient placeholder override; null falls back to the deterministic gradient. */
    avatarGradient: UserAvatarColorValue | null;
    /* Whether the user doesn't have an authentication method (password or openId) */
    isPending?: boolean;
}

export interface LightdashSessionUser extends AccountUser {
    type: 'registered';
    isEmailVerified?: boolean;
    // The current effective primary key for users. It duplicates user.id.
    userUuid: string;
    // The old sequential primary key for users
    userId: number;
    firstName: string;
    lastName: string;
    role?: OrganizationMemberRole;
    roleUuid?: string;
    isTrackingAnonymized: boolean;
    isMarketingOptedIn: boolean;
    isSetupComplete: boolean;
    createdAt: Date;
    updatedAt: Date;
    timezone: string | null;
    avatarUrl: string | null;
    avatarGradient: UserAvatarColorValue | null;
    /* Whether the user doesn't have an authentication method (password or openId) */
    isPending?: boolean;
    /* Set only when an admin is impersonating this user via session auth */
    impersonation?: ImpersonationContext;
}

export interface ExternalUser extends AccountUser {
    type: 'anonymous';
}

export type LightdashUserWithOrg = Required<LightdashUser>;

export const isUserWithOrg = (
    user: LightdashUser,
): user is LightdashUserWithOrg =>
    typeof user?.organizationUuid === 'string' &&
    typeof user?.organizationName === 'string' &&
    user?.organizationCreatedAt instanceof Date &&
    typeof user?.role === 'string';

export interface LightdashUserWithAbilityRules extends LightdashUser {
    abilityRules: AbilityBuilder<MemberAbility>['rules'];
}

export interface SessionUser extends LightdashUserWithAbilityRules {
    ability: MemberAbility;
    /* Set only on an embed actor whose role manages the agent its token names */
    embedManagedAiAgentUuid?: string;
    isEmailVerified?: boolean;
    /**
     * Per-request metadata (IP, user agent, request id) populated by the auth
     * middleware. Used by the audit log; intentionally not persisted in the
     * session store.
     */
    requestContext?: {
        ip?: string;
        userAgent?: string;
        requestId?: string;
    };
    /**
     * Set only in demo mode, where every visitor is the same user: a SHA-256
     * hash of the request's session id, worked out by the auth middleware on
     * each request. Tells one visitor's AI agent threads from another's.
     * Never read from the client and never persisted on the user.
     */
    demoVisitorKey?: string;
    /* Set only when an admin is impersonating this user via session auth */
    impersonation?: ImpersonationContext;
    /* Set only on the actor of an embed token, whose role is narrowed */
    embedActorAccess?: EmbedActorAccess;
    /**
     * Set only when the request was authenticated via a service-account token.
     * `req.user` is loaded from the SA's dedicated `users` row (linked via
     * `service_accounts.service_account_user_uuid`), so writes attribute the
     * service account itself. This field carries the SA identity for code
     * paths that receive `SessionUser` rather than `Account`.
     */
    serviceAccount?: {
        uuid: string;
        description?: string;
    };
    /**
     * Set only when the request was authenticated with a personal access
     * token. Carries the token flags for code paths that receive
     * `SessionUser` rather than `Account`.
     */
    personalAccessToken?: PersonalAccessTokenContext;
}

export interface ImpersonationContext {
    adminId: string;
    adminEmail: string;
    adminFirstName?: string;
    adminLastName?: string;
    adminRole: string;
}

export interface UpdatedByUser {
    userUuid: string;
    firstName: string;
    lastName: string;
}

export interface OpenIdUser {
    openId: {
        subject: string;
        issuer: string;
        issuerType: OpenIdIdentityIssuerType;
        email: string;
        firstName: string | undefined;
        lastName: string | undefined;
        groups?: string[] | undefined;
        teamId?: string | undefined;
    };
}

export const isOpenIdUser = (user: AnyType): user is OpenIdUser =>
    typeof user === 'object' &&
    user !== null &&
    user.userUuid === undefined &&
    user.userId === undefined &&
    typeof user.openId === 'object' &&
    user.openId !== null &&
    typeof user.openId.subject === 'string' &&
    typeof user.openId.issuer === 'string' &&
    typeof user.openId.email === 'string' &&
    typeof user.openId.issuerType === 'string';

export type UserAllowedOrganization = {
    organizationUuid: string;
    name: string;
    membersCount: number;
};

export type ApiUserAllowedOrganizationsResponse = {
    status: 'ok';
    results: UserAllowedOrganization[];
};

/**
 * Shows the authenticated user
 */
export type ApiGetAuthenticatedUserResponse = {
    status: 'ok';
    results: LightdashUser & { impersonation: ImpersonationInfo | null };
};

export type ApiRegisterUserResponse = {
    status: 'ok';
    results: LightdashUser;
};

/* A sign-up waiting for its email to be verified; no user exists yet. */
export type PendingSignup = {
    pendingSignupUuid: string;
    email: string;
    expiresAt: Date;
};

export type ApiCreatePendingSignupResponse = {
    status: 'ok';
    results: PendingSignup;
};

export type ApiVerifyPendingSignupRequest = {
    passcode: string;
};

export type ApiVerifyPendingSignupResponse = {
    status: 'ok';
    results: LightdashUser;
};

export type ApiLoginEmailOtpRequest = {
    email: string;
    recaptchaToken?: string;
};

export type ApiLoginEmailOtpResponse = {
    status: 'ok';
};

export type ApiVerifyLoginEmailOtpRequest = {
    email: string;
    passcode: string;
};

export type ApiVerifyLoginEmailOtpResponse = {
    status: 'ok';
    results: LightdashUser;
};

export enum LocalIssuerTypes {
    EMAIL = 'email',
    EMAIL_OTP = 'emailOtp',
    API_TOKEN = 'apiToken',
}

export type LoginOptionTypes = OpenIdIdentityIssuerType | LocalIssuerTypes;

export type MobileLoginIntent = 'sso' | 'local';

export const isMobileLoginIntent = (
    value: unknown,
): value is MobileLoginIntent => value === 'sso' || value === 'local';

export type MobileLoginSsoProvider =
    | OpenIdIdentityIssuerType.GOOGLE
    | OpenIdIdentityIssuerType.OKTA
    | OpenIdIdentityIssuerType.ONELOGIN
    | OpenIdIdentityIssuerType.AZUREAD
    | OpenIdIdentityIssuerType.GENERIC_OIDC;

export const isMobileLoginSsoProvider = (
    value: unknown,
): value is MobileLoginSsoProvider =>
    value === OpenIdIdentityIssuerType.GOOGLE ||
    value === OpenIdIdentityIssuerType.OKTA ||
    value === OpenIdIdentityIssuerType.ONELOGIN ||
    value === OpenIdIdentityIssuerType.AZUREAD ||
    value === OpenIdIdentityIssuerType.GENERIC_OIDC;

export type MobileLoginSsoPresentation =
    | { kind: 'none' }
    | { kind: 'neutral' }
    | {
          kind: 'branded';
          provider: MobileLoginSsoProvider;
      };

export type LoginOptions = {
    showOptions: LoginOptionTypes[];
    forceRedirect?: boolean;
    redirectUri?: string;
    /**
     * The options come from the email's domain because the caller did not
     * pass the CAPTCHA. The page can check again to get the account's options.
     */
    needsVerification?: boolean;
    ssoPresentation?: MobileLoginSsoPresentation;
    localEmailAvailable?: boolean;
    managedSignIn?: ManagedSignIn;
};

export type UserLoginOptions = Pick<
    LoginOptions,
    'showOptions' | 'forceRedirect' | 'redirectUri' | 'needsVerification'
>;

export type MobileLoginOptions = UserLoginOptions &
    Required<Pick<LoginOptions, 'ssoPresentation' | 'localEmailAvailable'>> &
    Pick<LoginOptions, 'managedSignIn'>;

export type ApiGetLoginOptionsResponse = {
    status: 'ok';
    results: LoginOptions;
};

export interface ImpersonationInfo {
    adminUserUuid: string;
    adminName: string;
    impersonatedUserUuid: string;
}

export type ApiStartImpersonationRequest = {
    targetUserUuid: string;
};

export type ApiStartImpersonationResponse = {
    status: 'ok';
    results: null;
};

export type ApiStopImpersonationResponse = {
    status: 'ok';
    results: null;
};

export type IntrinsicUserAttributes = {
    email?: string;
};

export const getIntrinsicUserAttributes = (
    user: Pick<LightdashUser, 'email'>,
): IntrinsicUserAttributes => ({
    email: user.email,
});
