import {
    AlreadyExistsError,
    assertUnreachable,
    AuthorizationError,
    ForbiddenError,
    InviteEmailsNotSentError,
    InviteLinkPurpose,
    isPublicEmailProviderDomain,
    LightdashMode,
    MAX_INVITE_LINK_EXPIRATION_DAYS,
    NotFoundError,
    OrganizationClaimedError,
    OrganizationMemberRole,
    ParameterError,
    TooManyRequestsError,
    UnclaimedOrganizationExistsError,
    UnexpectedServerError,
    validateOrganizationNameOrThrow,
    validatePassword,
    type InviteLink,
    type LightdashUser,
    type Organization,
    type ProvisionedAdmin,
    type ProvisionedInvitedOrganization,
    type ProvisionedOrganization,
    type ProvisionInvitedOrganizationRequest,
    type ProvisionOrganizationRequest,
} from '@lightdash/common';
import { validate as isUuid } from 'uuid';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import type EmailClient from '../../clients/EmailClient/EmailClient';
import type {
    AuthTrustedProvisionerAdminEmailDomains,
    AuthTrustedProvisionerConfig,
    LightdashConfig,
} from '../../config/parseConfig';
import { isUniqueConstraintViolation } from '../../database/errors';
import { createUnknownAuthActor } from '../../logging/auditLog';
import { emitAuthAuditEvent } from '../../logging/authAudit';
import Logger from '../../logging/logger';
import type { EmailModel } from '../../models/EmailModel';
import type { ManagedSignInModel } from '../../models/ManagedSignInModel';
import type { OrganizationAllowedEmailDomainsModel } from '../../models/OrganizationAllowedEmailDomainsModel';
import type {
    ProvisionedOrganizationModel,
    ProvisioningModels,
    UnclaimedRemoval,
} from '../../models/ProvisionedOrganizationModel';
import type { UserModel } from '../../models/UserModel';
import { hashSignedJwtContent } from '../../utils/jwtContentHash';
import { BaseService } from '../BaseService';
import {
    createInviteCode,
    resolveInviteeAccount,
    type InviteeAccount,
} from '../inviteeAccount';
import type { OrganizationService } from '../OrganizationService/OrganizationService';
import { OidcTokenRejection, OidcTokenVerifier } from './oidcTokenVerifier';

const OWNER_LOCAL_PART_PATTERN = /^[a-z0-9][a-z0-9._+-]{0,63}$/;

// Counted per process before any token work, so a flood cannot drive key fetches.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;

const MAX_ADMINS_PER_REQUEST = 5;
const MAX_EMAIL_LENGTH = 254;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const ADMIN_EMAIL_PATTERN =
    /^(?=[^@]{1,64}@)[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

type ProvisioningServiceArguments = {
    lightdashConfig: LightdashConfig;
    userModel: UserModel;
    emailModel: EmailModel;
    managedSignInModel: ManagedSignInModel;
    organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;
    getOrganizationService: () => OrganizationService;
    verifier: OidcTokenVerifier;
    emailClient: EmailClient;
    analytics: LightdashAnalytics;
    provisionedOrganizationModel: ProvisionedOrganizationModel;
};

type AdminAccount = {
    email: string;
    existingUser: LightdashUser | undefined;
};

type CreatedAdmin = { email: string; userUuid: string } & (
    | { status: 'invited'; inviteLink: InviteLink }
    | { status: 'joined' }
);

type CreatedOrganization = {
    organization: Organization;
    createdAdmins: CreatedAdmin[];
};

type ValidatedInvitedRequest = {
    organizationName: string;
    adminEmails: string[];
    replaceUnclaimedOrganizationUuid: string | null;
};

type ValidatedRequest = {
    organizationName: string;
    email: string;
    password: string;
};

export class ProvisioningService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly userModel: UserModel;

    private readonly emailModel: EmailModel;

    private readonly managedSignInModel: ManagedSignInModel;

    private readonly organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;

    private readonly getOrganizationService: () => OrganizationService;

    private readonly verifier: OidcTokenVerifier;

    private readonly emailClient: EmailClient;

    private readonly analytics: LightdashAnalytics;

    private readonly provisionedOrganizationModel: ProvisionedOrganizationModel;

    private rateLimitWindow = { startedAt: 0, requests: 0 };

    constructor(args: ProvisioningServiceArguments) {
        super();
        this.lightdashConfig = args.lightdashConfig;
        this.userModel = args.userModel;
        this.emailModel = args.emailModel;
        this.managedSignInModel = args.managedSignInModel;
        this.organizationAllowedEmailDomainsModel =
            args.organizationAllowedEmailDomainsModel;
        this.getOrganizationService = args.getOrganizationService;
        this.verifier = args.verifier;
        this.emailClient = args.emailClient;
        this.analytics = args.analytics;
        this.provisionedOrganizationModel = args.provisionedOrganizationModel;
    }

    private countRequest(): void {
        const now = Date.now();
        if (now - this.rateLimitWindow.startedAt >= RATE_LIMIT_WINDOW_MS) {
            this.rateLimitWindow = { startedAt: now, requests: 0 };
        }
        this.rateLimitWindow.requests += 1;
        if (this.rateLimitWindow.requests > RATE_LIMIT_MAX_REQUESTS) {
            throw new TooManyRequestsError();
        }
    }

    private static reject(detail: string): never {
        Logger.warn(`Organization provisioning rejected: ${detail}`);
        throw new AuthorizationError('Identity token was rejected');
    }

    /** Checks the token and its subject; returns the subject and the token's expiry. */
    private async verifyIdentity(
        idToken: string,
        config: AuthTrustedProvisionerConfig,
    ): Promise<{ subject: string; expiresAt: Date }> {
        try {
            const claims = await this.verifier.verify(
                idToken,
                config.issuer,
                config.audience,
            );
            if (!config.subjects.includes(claims.subject)) {
                throw new OidcTokenRejection(
                    `subject ${claims.subject} is not trusted`,
                );
            }
            return claims;
        } catch (error) {
            if (error instanceof OidcTokenRejection) {
                return ProvisioningService.reject(error.message);
            }
            throw error;
        }
    }

    private static validateRequest(
        request: ProvisionOrganizationRequest,
        ownerEmailDomain: string,
    ): ValidatedRequest {
        const organizationName = request.organizationName.trim();
        validateOrganizationNameOrThrow(organizationName);

        const email = request.ownerEmail.trim().toLowerCase();
        const separator = email.lastIndexOf('@');
        if (
            separator < 1 ||
            email.slice(separator + 1) !== ownerEmailDomain ||
            !OWNER_LOCAL_PART_PATTERN.test(email.slice(0, separator))
        ) {
            throw new ParameterError(
                `Owner email must be an address at ${ownerEmailDomain}`,
            );
        }
        if (!validatePassword(request.ownerPassword)) {
            throw new ParameterError(
                'Owner password does not meet the password requirements',
            );
        }
        return { organizationName, email, password: request.ownerPassword };
    }

    /**
     * A verified user can join any organization that allows their email
     * domain, so owners must live on a domain no organization allows.
     */
    private async assertOwnerDomainIsReserved(
        ownerEmailDomain: string,
    ): Promise<void> {
        if (!this.lightdashConfig.allowMultiOrgs) {
            throw new ForbiddenError(
                'This instance does not allow more than one organization',
            );
        }
        if (
            await this.organizationAllowedEmailDomainsModel.isEmailDomainAllowedByAnyOrganization(
                ownerEmailDomain,
            )
        ) {
            Logger.error(
                `Organization provisioning refused: an organization allows the owner email domain ${ownerEmailDomain}`,
            );
            throw new ForbiddenError(
                'The owner email domain is allowed by an organization',
            );
        }
    }

    private async claimToken(idToken: string, expiresAt: Date): Promise<void> {
        const claimed = await this.managedSignInModel.claimTokenUse(
            hashSignedJwtContent(idToken),
            expiresAt,
        );
        if (!claimed) {
            ProvisioningService.reject('token was already used');
        }
    }

    async provisionOrganization(
        idToken: string | null,
        request: ProvisionOrganizationRequest,
    ): Promise<ProvisionedOrganization> {
        const config = this.lightdashConfig.auth.trustedProvisioner;
        if (config === null || config.ownerEmailDomain === null) {
            throw new NotFoundError('Organization provisioning is not enabled');
        }
        this.countRequest();
        if (idToken === null) {
            throw new AuthorizationError('Identity token is required');
        }
        const { subject, expiresAt } = await this.verifyIdentity(
            idToken,
            config,
        );
        const { organizationName, email, password } =
            ProvisioningService.validateRequest(
                request,
                config.ownerEmailDomain,
            );
        await this.assertOwnerDomainIsReserved(config.ownerEmailDomain);
        await this.claimToken(idToken, expiresAt);

        const user = await this.userModel.createUser(
            { firstName: 'Demo', lastName: 'Owner', email, password },
            true,
            true,
        );
        emitAuthAuditEvent({
            actor: createUnknownAuthActor(email),
            action: 'user_created',
            resourceType: 'User',
            status: 'allowed',
            metadata: {
                email,
                basis: 'trusted_provisioner',
                signupMode: this.lightdashConfig.signupMode,
                userUuid: user.userUuid,
                provisionerSubject: subject,
            },
        });
        try {
            await this.getOrganizationService().createAndJoinOrgForTrustedProvisioner(
                await this.userModel.findSessionUserByUUID(user.userUuid),
                { name: organizationName },
            );
        } catch (error) {
            // Never leave an owner without an organization behind.
            await this.userModel.delete(user.userUuid).catch((cause) => {
                Logger.error(
                    `Organization provisioning could not remove owner ${user.userUuid} after a failed organization`,
                    { cause },
                );
            });
            throw error;
        }
        // Verified last: an owner without an organization is never verified.
        await this.emailModel.verifyUserEmailIfExists(user.userUuid, email);

        const owner = await this.userModel.findSessionUserByUUID(user.userUuid);
        if (owner.organizationUuid === undefined) {
            throw new NotFoundError('Provisioned organization was not found');
        }
        Logger.info(
            `Organization ${owner.organizationUuid} provisioned by trusted identity ${subject}`,
            {
                organizationUuid: owner.organizationUuid,
                userUuid: owner.userUuid,
                provisionerSubject: subject,
            },
        );
        return {
            organizationUuid: owner.organizationUuid,
            userUuid: owner.userUuid,
        };
    }

    private static isAdminDomainAllowed(
        domain: string,
        allowed: AuthTrustedProvisionerAdminEmailDomains,
    ): boolean {
        switch (allowed.type) {
            case 'any':
                return !isPublicEmailProviderDomain(domain);
            case 'only':
                return allowed.domains.includes(domain);
            default:
                return assertUnreachable(allowed, 'Unknown admin domain rule');
        }
    }

    private static validateInvitedRequest(
        request: ProvisionInvitedOrganizationRequest,
        allowedDomains: AuthTrustedProvisionerAdminEmailDomains,
        ownerEmailDomain: string | null,
    ): ValidatedInvitedRequest {
        const organizationName = request.organizationName.trim();
        validateOrganizationNameOrThrow(organizationName);

        if (
            request.adminEmails.length < 1 ||
            request.adminEmails.length > MAX_ADMINS_PER_REQUEST
        ) {
            throw new ParameterError(
                `Between 1 and ${MAX_ADMINS_PER_REQUEST} admin emails are required`,
            );
        }
        const adminEmails = request.adminEmails.map((adminEmail, index) => {
            const email = adminEmail.trim().toLowerCase();
            const position = `Admin email ${index + 1}`;
            if (
                email.length > MAX_EMAIL_LENGTH ||
                !ADMIN_EMAIL_PATTERN.test(email)
            ) {
                throw new ParameterError(`${position} is not a valid address`);
            }
            const domain = email.slice(email.lastIndexOf('@') + 1);
            if (
                domain === ownerEmailDomain ||
                !ProvisioningService.isAdminDomainAllowed(
                    domain,
                    allowedDomains,
                )
            ) {
                throw new ParameterError(
                    `${position} is on a domain that is not allowed`,
                );
            }
            return email;
        });
        if (new Set(adminEmails).size !== adminEmails.length) {
            throw new ParameterError('Admin emails must not repeat');
        }
        const replaceUnclaimedOrganizationUuid =
            request.replaceUnclaimedOrganizationUuid?.toLowerCase() ?? null;
        if (
            replaceUnclaimedOrganizationUuid !== null &&
            !isUuid(replaceUnclaimedOrganizationUuid)
        ) {
            throw new ParameterError(
                'The organization to replace is not a valid uuid',
            );
        }
        return {
            organizationName,
            adminEmails,
            replaceUnclaimedOrganizationUuid,
        };
    }

    private async assertOrganizationNotClaimed(): Promise<void> {
        const { kind } =
            await this.provisionedOrganizationModel.getFirstOrganizationState();
        if (kind === 'claimed') {
            throw new OrganizationClaimedError();
        }
    }

    /**
     * One-organization instances only; the caller holds the first-organization
     * lock. Returns the uuid of the organization it removed.
     */
    private static async makeRoomForFirstOrganization(
        { provisionedOrganizationModel }: ProvisioningModels,
        replaceUuid: string | null,
    ): Promise<string | null> {
        const state =
            await provisionedOrganizationModel.getFirstOrganizationState();
        switch (state.kind) {
            case 'none':
                return null;
            case 'claimed':
                throw new OrganizationClaimedError();
            case 'unclaimed': {
                const { organizationUuid, createdAt } = state;
                if (replaceUuid !== organizationUuid) {
                    throw new UnclaimedOrganizationExistsError(
                        organizationUuid,
                        createdAt,
                    );
                }
                const removal =
                    await provisionedOrganizationModel.removeUnclaimed(
                        organizationUuid,
                    );
                switch (removal) {
                    case 'not_unclaimed':
                        throw new OrganizationClaimedError();
                    case 'not_found':
                        return null;
                    case 'removed':
                        return organizationUuid;
                    default:
                        return assertUnreachable(removal, 'Unknown removal');
                }
            }
            default:
                return assertUnreachable(
                    state,
                    'Unknown first organization state',
                );
        }
    }

    private auditOrganizationRemoved(
        organizationUuid: string,
        subject: string,
    ): void {
        emitAuthAuditEvent({
            actor: createUnknownAuthActor(),
            action: 'organization_deleted',
            resourceType: 'Organization',
            status: 'allowed',
            organizationUuid,
            metadata: {
                basis: 'trusted_provisioner',
                signupMode: this.lightdashConfig.signupMode,
                organizationUuid,
                provisionerSubject: subject,
            },
        });
    }

    /** Writes the organization, its marker and its admins. */
    private static async createOrganizationWithAdmins(
        models: ProvisioningModels,
        {
            organizationName,
            adminEmails,
            subject,
        }: {
            organizationName: string;
            adminEmails: string[];
            subject: string;
        },
    ): Promise<CreatedOrganization> {
        const accounts = await ProvisioningService.findAdminAccounts(
            models,
            adminEmails,
        );

        const organization = await models.organizationModel.create({
            name: organizationName,
        });
        const { organizationUuid } = organization;
        await models.provisionedOrganizationModel.record(
            organizationUuid,
            subject,
        );
        const inviteExpiresAt = new Date(
            Date.now() + MAX_INVITE_LINK_EXPIRATION_DAYS * MILLISECONDS_PER_DAY,
        );
        // Written in one order everywhere, so two calls cannot deadlock.
        const inEmailOrder = accounts
            .map((account, position) => ({ account, position }))
            .sort((a, b) => (a.account.email < b.account.email ? -1 : 1));
        const written: { admin: CreatedAdmin; position: number }[] = [];
        for (const { account, position } of inEmailOrder) {
            // One at a time: they share the transaction's connection.
            // eslint-disable-next-line no-await-in-loop
            const admin = await ProvisioningService.createAdmin(models, {
                account,
                organizationUuid,
                inviteExpiresAt,
            });
            written.push({ admin, position });
        }
        const createdAdmins = written
            .sort((a, b) => a.position - b.position)
            .map(({ admin }) => admin);
        return { organization, createdAdmins };
    }

    /** Looks every address up before anything new is written. */
    private static async findAdminAccounts(
        { userModel }: ProvisioningModels,
        adminEmails: string[],
    ): Promise<AdminAccount[]> {
        const accounts = await Promise.all(
            adminEmails.map(async (email) => ({
                email,
                existingUser: await userModel.findUserByEmail(email),
            })),
        );
        // An account with no organization reads back as null, not undefined.
        const taken = accounts.findIndex(({ existingUser }) =>
            Boolean(existingUser?.organizationUuid),
        );
        if (taken !== -1) {
            throw new AlreadyExistsError(
                `Admin email ${taken + 1} already belongs to a user in an organization`,
            );
        }
        return accounts;
    }

    /** An account that changed after the lookup is a conflict, whatever it threw. */
    private static async resolveAdminAccount(
        { userModel, provisionedOrganizationModel }: ProvisioningModels,
        {
            account: { email, existingUser },
            organizationUuid,
        }: {
            account: AdminAccount;
            organizationUuid: string;
        },
    ): Promise<InviteeAccount> {
        try {
            return await resolveInviteeAccount({
                userModel,
                organizationUuid,
                email,
                role: OrganizationMemberRole.ADMIN,
                existingUser,
                beforeJoin: (userUuid) =>
                    provisionedOrganizationModel.recordMember(
                        organizationUuid,
                        userUuid,
                    ),
            });
        } catch (error) {
            if (
                error instanceof NotFoundError ||
                error instanceof ForbiddenError ||
                error instanceof ParameterError ||
                isUniqueConstraintViolation(error)
            ) {
                throw new AlreadyExistsError(
                    'An admin email was taken while the request ran, so nothing was created',
                );
            }
            throw error;
        }
    }

    private static async createAdmin(
        models: ProvisioningModels,
        {
            account,
            organizationUuid,
            inviteExpiresAt,
        }: {
            account: AdminAccount;
            organizationUuid: string;
            inviteExpiresAt: Date;
        },
    ): Promise<CreatedAdmin> {
        const { email } = account;
        const invitee = await ProvisioningService.resolveAdminAccount(models, {
            account,
            organizationUuid,
        });
        const { userUuid } = invitee;
        switch (invitee.kind) {
            case 'created': {
                await models.provisionedOrganizationModel.recordMember(
                    organizationUuid,
                    userUuid,
                );
                const inviteLink = await models.inviteLinkModel.upsert(
                    createInviteCode(),
                    inviteExpiresAt,
                    organizationUuid,
                    userUuid,
                    InviteLinkPurpose.Member,
                    null,
                );
                return { email, userUuid, status: 'invited', inviteLink };
            }
            case 'joined':
                return { email, userUuid, status: 'joined' };
            case 'member':
                throw new AlreadyExistsError(
                    'An admin email already belongs to a user in an organization',
                );
            default:
                return assertUnreachable(invitee, 'Unknown invitee account');
        }
    }

    /** Only for what has committed: a rolled-back call records nothing. */
    private recordCreatedOrganization(
        { organization, createdAdmins }: CreatedOrganization,
        subject: string,
    ): void {
        const { organizationUuid } = organization;
        const provisioned = {
            basis: 'trusted_provisioner' as const,
            signupMode: this.lightdashConfig.signupMode,
        };
        emitAuthAuditEvent({
            actor: createUnknownAuthActor(),
            action: 'organization_created',
            resourceType: 'Organization',
            status: 'allowed',
            organizationUuid,
            metadata: {
                ...provisioned,
                organizationUuid,
                provisionerSubject: subject,
                adminCount: createdAdmins.length,
            },
        });
        this.analytics.track({
            event: 'organization.created',
            anonymousId: LightdashAnalytics.anonymousId,
            properties: {
                type:
                    this.lightdashConfig.mode === LightdashMode.CLOUD_BETA
                        ? 'cloud'
                        : 'self-hosted',
                organizationId: organizationUuid,
                organizationName: organization.name,
                onboardingFlow: 'new',
            },
        });
        createdAdmins.forEach(({ email, userUuid, status }) => {
            emitAuthAuditEvent({
                actor: createUnknownAuthActor(email),
                action: 'user_created',
                resourceType: 'User',
                status: 'allowed',
                organizationUuid,
                metadata: {
                    email,
                    ...provisioned,
                    userUuid,
                    organizationUuid,
                    provisionerSubject: subject,
                    membership: status,
                },
            });
            if (status === 'invited') {
                this.analytics.track({
                    event: 'invite_link.created',
                    anonymousId: LightdashAnalytics.anonymousId,
                    properties: {
                        organizationId: organizationUuid,
                        purpose: InviteLinkPurpose.Member,
                    },
                });
            }
        });
    }

    private async sendAdminInvite(
        admin: CreatedAdmin,
        organizationName: string,
    ): Promise<ProvisionedAdmin> {
        const { email, userUuid } = admin;
        switch (admin.status) {
            case 'joined':
                return {
                    email,
                    userUuid,
                    status: 'joined',
                    inviteExpiresAt: null,
                    inviteEmailSent: false,
                };
            case 'invited': {
                let inviteEmailSent = true;
                try {
                    // Nobody invited them; the template only names the organization.
                    await this.emailClient.sendInviteEmail(
                        {
                            firstName: '',
                            lastName: '',
                            email: undefined,
                            organizationName,
                        },
                        admin.inviteLink,
                    );
                } catch {
                    // The error is not logged: an SMTP reply can quote the message.
                    inviteEmailSent = false;
                    Logger.warn(
                        `Organization provisioning could not send the invite email to user ${userUuid}`,
                    );
                }
                return {
                    email,
                    userUuid,
                    status: 'invited',
                    inviteExpiresAt: admin.inviteLink.expiresAt,
                    inviteEmailSent,
                };
            }
            default:
                return assertUnreachable(admin, 'Unknown admin status');
        }
    }

    /**
     * Throws once the organization is gone. A mail server can deliver and still
     * report a failure, so one that somebody entered is kept.
     */
    private async removeUnreachedOrganization(
        organizationUuid: string,
        subject: string,
    ): Promise<void> {
        let removal: UnclaimedRemoval;
        try {
            removal =
                await this.provisionedOrganizationModel.removeUnclaimed(
                    organizationUuid,
                );
        } catch (cause) {
            Logger.error(
                `Organization provisioning could not remove organization ${organizationUuid} after a failure`,
                { cause },
            );
            throw new UnexpectedServerError(
                'The organization could not be removed after a failure',
            );
        }
        switch (removal) {
            case 'removed':
                this.auditOrganizationRemoved(organizationUuid, subject);
                Logger.warn(
                    `Organization provisioning removed organization ${organizationUuid}: no invite email could be sent`,
                );
                throw new InviteEmailsNotSentError();
            case 'not_found':
                Logger.warn(
                    `Organization provisioning found organization ${organizationUuid} already gone: no invite email could be sent`,
                );
                throw new InviteEmailsNotSentError();
            case 'not_unclaimed':
                Logger.warn(
                    `Organization provisioning kept organization ${organizationUuid}: invite emails reported failure, but it is in use`,
                );
                return;
            default:
                assertUnreachable(removal, 'Unknown removal');
        }
    }

    private async provisionAndInvite({
        organizationName,
        adminEmails,
        replaceUnclaimedOrganizationUuid,
        subject,
    }: ValidatedInvitedRequest & {
        subject: string;
    }): Promise<ProvisionedInvitedOrganization> {
        // One transaction: a failed call leaves the instance as it was.
        const { replacedOrganizationUuid, ...created } =
            await this.provisionedOrganizationModel.inTransaction(
                async (models) => {
                    const replaced = this.lightdashConfig.allowMultiOrgs
                        ? null
                        : await ProvisioningService.makeRoomForFirstOrganization(
                              models,
                              replaceUnclaimedOrganizationUuid,
                          );
                    return {
                        ...(await ProvisioningService.createOrganizationWithAdmins(
                            models,
                            { organizationName, adminEmails, subject },
                        )),
                        replacedOrganizationUuid: replaced,
                    };
                },
            );
        const { organizationUuid } = created.organization;
        // Committed by now, so a failure to record it must not fail the call.
        try {
            if (replacedOrganizationUuid !== null) {
                this.auditOrganizationRemoved(
                    replacedOrganizationUuid,
                    subject,
                );
            }
            this.recordCreatedOrganization(created, subject);
        } catch (cause) {
            Logger.error(
                `Organization provisioning could not record organization ${organizationUuid}`,
                { cause },
            );
        }

        const admins = await Promise.all(
            created.createdAdmins.map((admin) =>
                this.sendAdminInvite(admin, organizationName),
            ),
        );
        // The organization is kept only if at least one admin was reached.
        if (
            admins.every(
                ({ status, inviteEmailSent }) =>
                    status === 'invited' && !inviteEmailSent,
            )
        ) {
            if (replacedOrganizationUuid === null) {
                await this.removeUnreachedOrganization(
                    organizationUuid,
                    subject,
                );
            } else {
                // The replaced one cannot come back, and none is worse.
                Logger.warn(
                    `Organization provisioning kept organization ${organizationUuid}: no invite email could be sent, but it replaced another`,
                );
            }
        }

        Logger.info(
            `Organization ${organizationUuid} provisioned by trusted identity ${subject}`,
            {
                organizationUuid,
                adminUserUuids: admins.map((admin) => admin.userUuid),
                provisionerSubject: subject,
            },
        );
        return { organizationUuid, admins, replacedOrganizationUuid };
    }

    async provisionInvitedOrganization(
        idToken: string | null,
        request: ProvisionInvitedOrganizationRequest,
    ): Promise<ProvisionedInvitedOrganization> {
        const config = this.lightdashConfig.auth.trustedProvisioner;
        if (config === null || config.adminEmailDomains === null) {
            throw new NotFoundError('Organization provisioning is not enabled');
        }
        this.countRequest();
        if (idToken === null) {
            throw new AuthorizationError('Identity token is required');
        }
        const { subject, expiresAt } = await this.verifyIdentity(
            idToken,
            config,
        );
        // Only an authenticated caller learns that an organization is in use.
        if (!this.lightdashConfig.allowMultiOrgs) {
            await this.assertOrganizationNotClaimed();
        }
        const validated = ProvisioningService.validateInvitedRequest(
            request,
            config.adminEmailDomains,
            config.ownerEmailDomain,
        );
        if (!this.emailClient.canSendEmail()) {
            throw new ForbiddenError(
                'This instance cannot send email, so admins cannot be invited',
            );
        }
        await this.claimToken(idToken, expiresAt);

        const provision = () =>
            this.provisionAndInvite({ ...validated, subject });
        // Held until the emails are settled, so no other call replaces this one.
        return this.lightdashConfig.allowMultiOrgs
            ? provision()
            : this.provisionedOrganizationModel.withFirstOrganizationLock(
                  provision,
              );
    }
}
