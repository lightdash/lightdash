import {
    AlreadyExistsError,
    assertUnreachable,
    AuthorizationError,
    ForbiddenError,
    InviteEmailsNotSentError,
    InviteLinkPurpose,
    isPublicEmailProviderDomain,
    MAX_INVITE_LINK_EXPIRATION_DAYS,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    TooManyRequestsError,
    UnexpectedServerError,
    validateOrganizationNameOrThrow,
    validatePassword,
    type InviteLink,
    type LightdashUser,
    type ProvisionedAdmin,
    type ProvisionedInvitedOrganization,
    type ProvisionedOrganization,
    type ProvisionInvitedOrganizationRequest,
    type ProvisionOrganizationRequest,
} from '@lightdash/common';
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
import type { InviteLinkModel } from '../../models/InviteLinkModel';
import type { ManagedSignInModel } from '../../models/ManagedSignInModel';
import type { OrganizationAllowedEmailDomainsModel } from '../../models/OrganizationAllowedEmailDomainsModel';
import type { OrganizationModel } from '../../models/OrganizationModel';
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
    organizationModel: OrganizationModel;
    inviteLinkModel: InviteLinkModel;
    emailClient: EmailClient;
    analytics: LightdashAnalytics;
};

type AdminAccount = {
    email: string;
    existingUser: LightdashUser | undefined;
};

type CreatedAdmin = { email: string; userUuid: string } & (
    | { status: 'invited'; inviteLink: InviteLink }
    | { status: 'joined' }
);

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

    private readonly organizationModel: OrganizationModel;

    private readonly inviteLinkModel: InviteLinkModel;

    private readonly emailClient: EmailClient;

    private readonly analytics: LightdashAnalytics;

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
        this.organizationModel = args.organizationModel;
        this.inviteLinkModel = args.inviteLinkModel;
        this.emailClient = args.emailClient;
        this.analytics = args.analytics;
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
    ): ProvisionInvitedOrganizationRequest {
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
        return { organizationName, adminEmails };
    }

    private async assertAcceptsAnotherOrganization(): Promise<void> {
        if (!this.lightdashConfig.allowMultiOrgs) {
            throw new ForbiddenError(
                'This instance does not allow more than one organization',
            );
        }
    }

    /** Looks every address up before anything is written or replaced. */
    private async findAdminAccounts(
        adminEmails: string[],
    ): Promise<AdminAccount[]> {
        const accounts = await Promise.all(
            adminEmails.map(async (email) => ({
                email,
                existingUser: await this.userModel.findUserByEmail(email),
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
    private async resolveAdminAccount({
        account: { email, existingUser },
        organizationUuid,
    }: {
        account: AdminAccount;
        organizationUuid: string;
    }): Promise<InviteeAccount> {
        try {
            return await resolveInviteeAccount({
                userModel: this.userModel,
                organizationUuid,
                email,
                role: OrganizationMemberRole.ADMIN,
                existingUser,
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

    /** Removes the organization and only the pending users this call created. */
    /** A user row can be committed before its write reports a failure. */
    private async findUserWrittenFor(
        { email, existingUser }: AdminAccount,
        organizationUuid: string,
    ): Promise<string | null> {
        const user = await this.userModel.findUserByEmail(email);
        const isNewInOrganization =
            user !== undefined &&
            user.organizationUuid === organizationUuid &&
            user.userUuid !== existingUser?.userUuid;
        return isNewInOrganization ? user.userUuid : null;
    }

    private async removeOrganization(
        organizationUuid: string,
        createdUserUuids: string[],
        interrupted: AdminAccount | null,
    ): Promise<void> {
        try {
            const userUuids = new Set(createdUserUuids);
            const strandedUserUuid =
                interrupted === null
                    ? null
                    : await this.findUserWrittenFor(
                          interrupted,
                          organizationUuid,
                      );
            if (strandedUserUuid !== null) userUuids.add(strandedUserUuid);
            await this.organizationModel.deleteOrgAndUsers(organizationUuid, [
                ...userUuids,
            ]);
        } catch (cause) {
            Logger.error(
                `Organization provisioning could not remove organization ${organizationUuid} after a failure`,
                { cause },
            );
            throw new UnexpectedServerError(
                'The organization could not be removed after a failure',
            );
        }
    }

    private async createAdmin({
        account,
        organizationUuid,
        inviteExpiresAt,
        subject,
        createdUserUuids,
    }: {
        account: AdminAccount;
        organizationUuid: string;
        inviteExpiresAt: Date;
        subject: string;
        createdUserUuids: string[];
    }): Promise<CreatedAdmin> {
        const { email } = account;
        const invitee = await this.resolveAdminAccount({
            account,
            organizationUuid,
        });
        const { userUuid } = invitee;
        const emitUserCreated = (status: ProvisionedAdmin['status']) =>
            emitAuthAuditEvent({
                actor: createUnknownAuthActor(email),
                action: 'user_created',
                resourceType: 'User',
                status: 'allowed',
                organizationUuid,
                metadata: {
                    email,
                    basis: 'trusted_provisioner',
                    signupMode: this.lightdashConfig.signupMode,
                    userUuid,
                    organizationUuid,
                    provisionerSubject: subject,
                    membership: status,
                },
            });
        switch (invitee.kind) {
            case 'created': {
                createdUserUuids.push(userUuid);
                emitUserCreated('invited');
                const inviteLink = await this.inviteLinkModel.upsert(
                    createInviteCode(),
                    inviteExpiresAt,
                    organizationUuid,
                    userUuid,
                    InviteLinkPurpose.Member,
                    null,
                );
                this.analytics.track({
                    event: 'invite_link.created',
                    anonymousId: LightdashAnalytics.anonymousId,
                    properties: {
                        organizationId: organizationUuid,
                        purpose: InviteLinkPurpose.Member,
                    },
                });
                return { email, userUuid, status: 'invited', inviteLink };
            }
            case 'joined':
                emitUserCreated('joined');
                return { email, userUuid, status: 'joined' };
            case 'member':
                throw new AlreadyExistsError(
                    'An admin email already belongs to a user in an organization',
                );
            default:
                return assertUnreachable(invitee, 'Unknown invitee account');
        }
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
        const { organizationName, adminEmails } =
            ProvisioningService.validateInvitedRequest(
                request,
                config.adminEmailDomains,
                config.ownerEmailDomain,
            );
        await this.assertAcceptsAnotherOrganization();
        if (!this.emailClient.canSendEmail()) {
            throw new ForbiddenError(
                'This instance cannot send email, so admins cannot be invited',
            );
        }
        await this.claimToken(idToken, expiresAt);
        const accounts = await this.findAdminAccounts(adminEmails);

        const { organizationUuid } =
            await this.getOrganizationService().createOrgWithoutMembersForTrustedProvisioner(
                { name: organizationName },
                { subject, adminCount: accounts.length },
            );
        const createdUserUuids: string[] = [];
        const createdAdmins: CreatedAdmin[] = [];
        const inviteExpiresAt = new Date(
            Date.now() + MAX_INVITE_LINK_EXPIRATION_DAYS * MILLISECONDS_PER_DAY,
        );
        try {
            for (const account of accounts) {
                // One at a time, so clean-up never races a write still in flight.
                createdAdmins.push(
                    // eslint-disable-next-line no-await-in-loop
                    await this.createAdmin({
                        account,
                        organizationUuid,
                        inviteExpiresAt,
                        subject,
                        createdUserUuids,
                    }),
                );
            }
        } catch (error) {
            await this.removeOrganization(
                organizationUuid,
                createdUserUuids,
                accounts[createdAdmins.length],
            );
            throw error;
        }

        const admins = await Promise.all(
            createdAdmins.map((admin) =>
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
            Logger.warn(
                `Organization provisioning removed organization ${organizationUuid}: no invite email could be sent`,
            );
            await this.removeOrganization(
                organizationUuid,
                createdUserUuids,
                null,
            );
            throw new InviteEmailsNotSentError();
        }

        Logger.info(
            `Organization ${organizationUuid} provisioned by trusted identity ${subject}`,
            {
                organizationUuid,
                adminUserUuids: admins.map((admin) => admin.userUuid),
                provisionerSubject: subject,
            },
        );
        return { organizationUuid, admins };
    }
}
