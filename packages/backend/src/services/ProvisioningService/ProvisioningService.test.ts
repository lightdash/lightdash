import {
    AlreadyExistsError,
    AuthorizationError,
    ForbiddenError,
    InviteEmailsNotSentError,
    InviteLinkPurpose,
    MAX_INVITE_LINK_EXPIRATION_DAYS,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    SignupMode,
    TooManyRequestsError,
    UnexpectedServerError,
    type InviteLink,
    type LightdashUser,
    type SessionUser,
} from '@lightdash/common';
import {
    createLocalJWKSet,
    exportJWK,
    generateKeyPair,
    SignJWT,
    type JWTVerifyGetKey,
    type KeyLike,
} from 'jose';
import { DatabaseError } from 'pg';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import type EmailClient from '../../clients/EmailClient/EmailClient';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import type {
    AuthTrustedProvisionerAdminEmailDomains,
    LightdashConfig,
} from '../../config/parseConfig';
import Logger from '../../logging/logger';
import * as winston from '../../logging/winston';
import type { EmailModel } from '../../models/EmailModel';
import type { InviteLinkModel } from '../../models/InviteLinkModel';
import type { ManagedSignInModel } from '../../models/ManagedSignInModel';
import type { OrganizationAllowedEmailDomainsModel } from '../../models/OrganizationAllowedEmailDomainsModel';
import type { OrganizationModel } from '../../models/OrganizationModel';
import type { UserModel } from '../../models/UserModel';
import type { OrganizationService } from '../OrganizationService/OrganizationService';
import { OidcTokenVerifier } from './oidcTokenVerifier';
import { ProvisioningService } from './ProvisioningService';

const ISSUER = 'https://issuer.example.com';
const AUDIENCE = 'https://lightdash.example.com/api/v1/provisioning';
const SUBJECT = '112233445566778899000';
const OWNER_DOMAIN = 'demo.example.com';
const OWNER_EMAIL = `acme-x7k2@${OWNER_DOMAIN}`;
const OWNER_PASSWORD = 'correct-horse-9!';
const REQUEST = {
    organizationName: 'Acme',
    ownerEmail: OWNER_EMAIL,
    ownerPassword: OWNER_PASSWORD,
};

const owner = {
    userId: 7,
    userUuid: 'user-uuid-1',
    organizationUuid: 'org-uuid-1',
    email: OWNER_EMAIL,
} as unknown as SessionUser;

let privateKey: KeyLike;
let otherPrivateKey: KeyLike;
let keySet: JWTVerifyGetKey;
let verifier: OidcTokenVerifier;

beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    otherPrivateKey = (await generateKeyPair('RS256')).privateKey;
    keySet = createLocalJWKSet({
        keys: [{ ...(await exportJWK(pair.publicKey)), alg: 'RS256' }],
    });
    verifier = new OidcTokenVerifier({
        fetchOpenIdConfiguration: async (issuer) => ({
            issuer,
            jwks_uri: `${issuer}/keys`,
        }),
        createKeySet: () => keySet,
    });
});

type TokenOverrides = {
    iss: string;
    aud: string;
    sub: string;
    issuedSecondsAgo: number;
    signWithOtherKey: boolean;
};

const signToken = async (
    overrides: Partial<TokenOverrides> = {},
): Promise<string> => {
    const issuedAt =
        Math.floor(Date.now() / 1000) - (overrides.issuedSecondsAgo ?? 0);
    return new SignJWT({})
        .setProtectedHeader({ alg: 'RS256' })
        .setIssuer(overrides.iss ?? ISSUER)
        .setAudience(overrides.aud ?? AUDIENCE)
        .setSubject(overrides.sub ?? SUBJECT)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + 3600)
        .sign(overrides.signWithOtherKey ? otherPrivateKey : privateKey);
};

type ServiceOptions = {
    allowMultiOrgs: boolean;
    trustedProvisioner: LightdashConfig['auth']['trustedProvisioner'];
    ownerDomainAllowed: boolean;
    signupMode: SignupMode;
    adminEmailDomains: AuthTrustedProvisionerAdminEmailDomains | null;
    ownerEmailDomain: string | null;
    /** Accounts that already exist, by email. */
    accounts: Record<
        string,
        { organizationUuid: string | null; verified: boolean }
    >;
    canSendEmail: boolean;
    undeliverable: string[];
};

const inviteCodeFor = (userUuid: string) => `secret-code-${userUuid}`;

const buildService = (options: Partial<ServiceOptions> = {}) => {
    const accounts = options.accounts ?? {};
    const emailByUserUuid = new Map<string, string>();
    const userModel = {
        createUser: vi.fn(async () => ({ userUuid: owner.userUuid })),
        findSessionUserByUUID: vi.fn(async () => owner),
        delete: vi.fn(async () => {}),
        findUserByEmail: vi.fn(async (email: string) => {
            const account = accounts[email];
            if (!account) return undefined;
            return {
                userUuid: `existing-${email}`,
                organizationUuid: account.organizationUuid,
            } as LightdashUser;
        }),
        deleteUnclaimedUser: vi.fn(
            async (userUuid: string) =>
                !accounts[userUuid.replace('existing-', '')].verified,
        ),
        createPendingUser: vi.fn(
            async (_organizationUuid: string, { email }: { email: string }) => {
                const userUuid = `new-${email}`;
                emailByUserUuid.set(userUuid, email);
                return { userUuid };
            },
        ),
        joinOrg: vi.fn(async () => {}),
    };
    const organizationModel = { deleteOrgAndUsers: vi.fn(async () => {}) };
    const sentInviteCodes: string[] = [];
    const inviteLinkModel = {
        upsert: vi.fn(
            async (
                inviteCode: string,
                expiresAt: Date,
                organizationUuid: string,
                userUuid: string,
                purpose: InviteLinkPurpose,
            ): Promise<InviteLink> => {
                sentInviteCodes.push(inviteCode);
                return {
                    inviteCode: inviteCodeFor(userUuid),
                    inviteUrl: `https://app.example.com/invite/${inviteCodeFor(userUuid)}`,
                    expiresAt,
                    organizationUuid,
                    userUuid,
                    email: emailByUserUuid.get(userUuid) ?? '',
                    purpose,
                };
            },
        ),
    };
    const emailClient = {
        canSendEmail: vi.fn(() => options.canSendEmail ?? true),
        sendInviteEmail: vi.fn(async (_inviter: unknown, link: InviteLink) => {
            if (options.undeliverable?.includes(link.email)) {
                throw new Error(`rejected ${link.inviteUrl}`);
            }
        }),
    };
    const emailModel = { verifyUserEmailIfExists: vi.fn(async () => []) };
    // Behaves like the table: the first claim of a hash wins.
    const usedTokens = new Set<string>();
    const managedSignInModel = {
        claimTokenUse: vi.fn(async (tokenHash: string) => {
            if (usedTokens.has(tokenHash)) return false;
            usedTokens.add(tokenHash);
            return true;
        }),
    };
    const organizationAllowedEmailDomainsModel = {
        isEmailDomainAllowedByAnyOrganization: vi.fn(
            async () => options.ownerDomainAllowed ?? false,
        ),
    };
    const organizationService = {
        createAndJoinOrg: vi.fn(async () => {}),
        createAndJoinOrgForTrustedProvisioner: vi.fn(async () => {}),
        createOrgWithoutMembersForTrustedProvisioner: vi.fn(async () => ({
            organizationUuid: 'org-uuid-2',
        })),
    };
    const service = new ProvisioningService({
        lightdashConfig: {
            ...lightdashConfigMock,
            allowMultiOrgs: options.allowMultiOrgs ?? true,
            signupMode: options.signupMode ?? SignupMode.CLOSED,
            auth: {
                ...lightdashConfigMock.auth,
                trustedProvisioner:
                    options.trustedProvisioner === undefined
                        ? {
                              issuer: ISSUER,
                              audience: AUDIENCE,
                              subjects: [SUBJECT],
                              ownerEmailDomain:
                                  options.ownerEmailDomain === undefined
                                      ? OWNER_DOMAIN
                                      : options.ownerEmailDomain,
                              adminEmailDomains:
                                  options.adminEmailDomains === undefined
                                      ? { type: 'any' }
                                      : options.adminEmailDomains,
                          }
                        : options.trustedProvisioner,
            },
        },
        userModel: userModel as unknown as UserModel,
        emailModel: emailModel as unknown as EmailModel,
        managedSignInModel: managedSignInModel as unknown as ManagedSignInModel,
        organizationAllowedEmailDomainsModel:
            organizationAllowedEmailDomainsModel as unknown as OrganizationAllowedEmailDomainsModel,
        getOrganizationService: () =>
            organizationService as unknown as OrganizationService,
        verifier,
        organizationModel: organizationModel as unknown as OrganizationModel,
        inviteLinkModel: inviteLinkModel as unknown as InviteLinkModel,
        emailClient: emailClient as unknown as EmailClient,
        analytics: analyticsMock,
    });
    return {
        service,
        organizationModel,
        inviteLinkModel,
        emailClient,
        sentInviteCodes,
        userModel,
        emailModel,
        managedSignInModel,
        organizationAllowedEmailDomainsModel,
        organizationService,
    };
};

const auditLogSpy = vi
    .spyOn(winston, 'logAuditEvent')
    .mockImplementation(() => {});

describe('ProvisioningService', () => {
    afterEach(() => {
        auditLogSpy.mockClear();
    });

    it('records user_created with the provisioner basis and subject, without the password', async () => {
        const mocks = buildService();

        await mocks.service.provisionOrganization(await signToken(), REQUEST);

        expect(auditLogSpy).toHaveBeenCalledTimes(1);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'user_created',
                status: 'allowed',
                resource: expect.objectContaining({
                    type: 'User',
                    metadata: {
                        email: OWNER_EMAIL,
                        basis: 'trusted_provisioner',
                        signupMode: SignupMode.CLOSED,
                        userUuid: owner.userUuid,
                        provisionerSubject: SUBJECT,
                    },
                }),
            }),
        );
        expect(JSON.stringify(auditLogSpy.mock.calls)).not.toContain(
            OWNER_PASSWORD,
        );
    });

    it('records user_created with the open mode when signup is open', async () => {
        const mocks = buildService({ signupMode: SignupMode.OPEN });

        await mocks.service.provisionOrganization(await signToken(), REQUEST);

        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'user_created',
                resource: expect.objectContaining({
                    metadata: expect.objectContaining({
                        signupMode: SignupMode.OPEN,
                        userUuid: owner.userUuid,
                    }),
                }),
            }),
        );
    });

    it('records nothing when the owner cannot be created', async () => {
        const mocks = buildService();
        mocks.userModel.createUser.mockRejectedValue(new Error('conflict'));

        await expect(
            mocks.service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow();
        expect(auditLogSpy).not.toHaveBeenCalled();
    });

    it('creates the owner, then the organization, then verifies the email', async () => {
        const mocks = buildService();

        const result = await mocks.service.provisionOrganization(
            await signToken(),
            {
                organizationName: ' Acme ',
                ownerEmail: ' Acme-X7K2@Demo.Example.com',
                ownerPassword: OWNER_PASSWORD,
            },
        );

        expect(result).toEqual({
            organizationUuid: 'org-uuid-1',
            userUuid: 'user-uuid-1',
        });
        expect(mocks.userModel.createUser).toHaveBeenCalledWith(
            {
                firstName: 'Demo',
                lastName: 'Owner',
                email: OWNER_EMAIL,
                password: OWNER_PASSWORD,
            },
            true,
            true,
        );
        expect(
            mocks.organizationService.createAndJoinOrgForTrustedProvisioner,
        ).toHaveBeenCalledWith(owner, { name: 'Acme' });
        expect(
            mocks.organizationService.createAndJoinOrg,
        ).not.toHaveBeenCalled();
        expect(mocks.emailModel.verifyUserEmailIfExists).toHaveBeenCalledWith(
            'user-uuid-1',
            OWNER_EMAIL,
        );
        expect(
            mocks.organizationService.createAndJoinOrgForTrustedProvisioner.mock
                .invocationCallOrder[0],
        ).toBeLessThan(
            mocks.emailModel.verifyUserEmailIfExists.mock
                .invocationCallOrder[0],
        );
    });

    it('removes the owner and never verifies it when the organization fails', async () => {
        const mocks = buildService();
        mocks.organizationService.createAndJoinOrgForTrustedProvisioner.mockRejectedValue(
            new Error('database unavailable'),
        );

        await expect(
            mocks.service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow('database unavailable');
        expect(mocks.userModel.delete).toHaveBeenCalledWith('user-uuid-1');
        expect(mocks.emailModel.verifyUserEmailIfExists).not.toHaveBeenCalled();
    });

    it('is not found when no trusted provisioner is configured', async () => {
        const { service, userModel } = buildService({
            trustedProvisioner: null,
        });

        await expect(
            service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(NotFoundError);
        expect(userModel.createUser).not.toHaveBeenCalled();
    });

    it('rejects a request without a token', async () => {
        const { service } = buildService();

        await expect(
            service.provisionOrganization(null, REQUEST),
        ).rejects.toThrow(AuthorizationError);
    });

    it.each<[string, Partial<TokenOverrides>]>([
        ['another audience', { aud: 'https://other.example.com' }],
        ['another issuer', { iss: 'https://other-issuer.example.com' }],
        ['an untrusted subject', { sub: '999' }],
        ['an unknown signing key', { signWithOtherKey: true }],
        ['a token issued too long ago', { issuedSecondsAgo: 600 }],
    ])('rejects a token with %s', async (_name, overrides) => {
        const { service, userModel, managedSignInModel } = buildService();

        await expect(
            service.provisionOrganization(await signToken(overrides), REQUEST),
        ).rejects.toThrow(AuthorizationError);
        expect(managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
        expect(userModel.createUser).not.toHaveBeenCalled();
    });

    it.each([
        ['the same token', (token: string) => token],
        ['the token with padding added', (token: string) => `${token}=`],
        ['the token with a trailing character', (token: string) => `${token}!`],
    ])('accepts a token once and rejects %s after', async (_name, vary) => {
        const { service, userModel } = buildService();
        const token = await signToken();

        await service.provisionOrganization(token, REQUEST);
        await expect(
            service.provisionOrganization(vary(token), REQUEST),
        ).rejects.toThrow(AuthorizationError);
        expect(userModel.createUser).toHaveBeenCalledTimes(1);
    });

    it.each([
        'person@example.com',
        `acme@evil.${OWNER_DOMAIN}`,
        `acme@${OWNER_DOMAIN}.evil.com`,
        `acme@other.com@${OWNER_DOMAIN}`,
        `ac me@${OWNER_DOMAIN}`,
        `acmé@${OWNER_DOMAIN}`,
        `acme\n@${OWNER_DOMAIN}`,
        `@${OWNER_DOMAIN}`,
    ])('rejects the owner email %j', async (ownerEmail) => {
        const { service, userModel, managedSignInModel } = buildService();

        await expect(
            service.provisionOrganization(await signToken(), {
                ...REQUEST,
                ownerEmail,
            }),
        ).rejects.toThrow(ParameterError);
        expect(userModel.createUser).not.toHaveBeenCalled();
        // A bad request does not use up the token.
        expect(managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
    });

    it.each(['  ', 'a\u0000b', '<script>'])(
        'rejects the organization name %j',
        async (organizationName) => {
            const { service, userModel } = buildService();

            await expect(
                service.provisionOrganization(await signToken(), {
                    ...REQUEST,
                    organizationName,
                }),
            ).rejects.toThrow(ParameterError);
            expect(userModel.createUser).not.toHaveBeenCalled();
        },
    );

    it('rejects a weak owner password', async () => {
        const { service, userModel } = buildService();

        await expect(
            service.provisionOrganization(await signToken(), {
                ...REQUEST,
                ownerPassword: 'short',
            }),
        ).rejects.toThrow(ParameterError);
        expect(userModel.createUser).not.toHaveBeenCalled();
    });

    it('refuses when the instance allows only one organization', async () => {
        const { service, userModel } = buildService({ allowMultiOrgs: false });

        await expect(
            service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(ForbiddenError);
        expect(userModel.createUser).not.toHaveBeenCalled();
    });

    it('refuses when an organization allows the owner email domain', async () => {
        const mocks = buildService({ ownerDomainAllowed: true });

        await expect(
            mocks.service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(ForbiddenError);
        expect(
            mocks.organizationAllowedEmailDomainsModel
                .isEmailDomainAllowedByAnyOrganization,
        ).toHaveBeenCalledWith(OWNER_DOMAIN);
        expect(mocks.userModel.createUser).not.toHaveBeenCalled();
    });

    it('reports a conflict when the owner already exists', async () => {
        const { service, userModel, organizationService } = buildService();
        userModel.createUser.mockRejectedValue(
            new AlreadyExistsError('Email already in use'),
        );

        await expect(
            service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(AlreadyExistsError);
        expect(
            organizationService.createAndJoinOrgForTrustedProvisioner,
        ).not.toHaveBeenCalled();
    });

    it.each<[string, AuthTrustedProvisionerAdminEmailDomains | null]>([
        ['off', null],
        ['on', { type: 'any' }],
    ])(
        'behaves and answers the same with invited provisioning %s',
        async (_name, adminEmailDomains) => {
            const mocks = buildService({ adminEmailDomains });

            await expect(
                mocks.service.provisionOrganization(await signToken(), REQUEST),
            ).resolves.toStrictEqual({
                organizationUuid: 'org-uuid-1',
                userUuid: 'user-uuid-1',
            });
            expect(mocks.emailClient.canSendEmail).not.toHaveBeenCalled();
            expect(mocks.emailClient.sendInviteEmail).not.toHaveBeenCalled();
            expect(mocks.userModel.findUserByEmail).not.toHaveBeenCalled();
            expect(mocks.inviteLinkModel.upsert).not.toHaveBeenCalled();
        },
    );

    it('is not found when no owner domain is configured', async () => {
        const { service, userModel } = buildService({ ownerEmailDomain: null });

        await expect(
            service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(NotFoundError);
        expect(userModel.createUser).not.toHaveBeenCalled();
    });

    it('limits how many requests it handles in a minute', async () => {
        const { service } = buildService();
        const attempts = Array.from({ length: 30 }, () =>
            service.provisionOrganization(null, REQUEST).catch(() => null),
        );
        await Promise.all(attempts);

        await expect(
            service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(TooManyRequestsError);
    });
});

describe('ProvisioningService invited organizations', () => {
    const ADMINS = ['ada@acme.com', 'grace@acme.com', 'alan@acme.com'];
    const INVITED = { organizationName: 'Acme', adminEmails: ADMINS };
    const provision = async (
        mocks: ReturnType<typeof buildService>,
        request: Partial<typeof INVITED> = {},
    ) =>
        mocks.service.provisionInvitedOrganization(await signToken(), {
            ...INVITED,
            ...request,
        });
    const expectNothingWritten = (mocks: ReturnType<typeof buildService>) => {
        expect(
            mocks.organizationService
                .createOrgWithoutMembersForTrustedProvisioner,
        ).not.toHaveBeenCalled();
        expect(mocks.userModel.deleteUnclaimedUser).not.toHaveBeenCalled();
        expect(mocks.userModel.createPendingUser).not.toHaveBeenCalled();
        expect(mocks.userModel.joinOrg).not.toHaveBeenCalled();
        expect(mocks.inviteLinkModel.upsert).not.toHaveBeenCalled();
    };
    afterEach(() => {
        auditLogSpy.mockClear();
    });

    it('creates the organization and invites every admin for seven days', async () => {
        const mocks = buildService();
        const before = Date.now();

        const result = await provision(mocks, {
            organizationName: ' Acme ',
            adminEmails: [' Ada+Trial@Acme.com ', 'grace@acme.com'],
        });

        expect(result).toStrictEqual({
            organizationUuid: 'org-uuid-2',
            admins: ['ada+trial@acme.com', 'grace@acme.com'].map((email) => ({
                email,
                userUuid: `new-${email}`,
                status: 'invited',
                inviteExpiresAt: expect.any(Date),
                inviteEmailSent: true,
            })),
        });
        const lifetime = MAX_INVITE_LINK_EXPIRATION_DAYS * 24 * 60 * 60 * 1000;
        expect(
            result.admins[0].inviteExpiresAt!.getTime(),
        ).toBeGreaterThanOrEqual(before + lifetime);
        expect(result.admins[0].inviteExpiresAt!.getTime()).toBeLessThanOrEqual(
            Date.now() + lifetime,
        );
        expect(
            mocks.organizationService
                .createOrgWithoutMembersForTrustedProvisioner,
        ).toHaveBeenCalledWith(
            { name: 'Acme' },
            { subject: SUBJECT, adminCount: 2 },
        );
        expect(mocks.userModel.createPendingUser).toHaveBeenCalledWith(
            'org-uuid-2',
            {
                email: 'ada+trial@acme.com',
                firstName: '',
                lastName: '',
                role: OrganizationMemberRole.ADMIN,
            },
            true,
            false,
        );
        expect(mocks.inviteLinkModel.upsert).toHaveBeenCalledWith(
            expect.any(String),
            expect.any(Date),
            'org-uuid-2',
            'new-grace@acme.com',
            InviteLinkPurpose.Member,
            null,
        );
        expect(
            Math.max(...mocks.inviteLinkModel.upsert.mock.invocationCallOrder),
        ).toBeLessThan(
            Math.min(
                ...mocks.emailClient.sendInviteEmail.mock.invocationCallOrder,
            ),
        );
    });

    it('records each admin and keeps links, codes and the token out of the response and logs', async () => {
        const mocks = buildService({ undeliverable: ['grace@acme.com'] });
        const spies = (['info', 'warn', 'error', 'debug'] as const).map(
            (level) => vi.spyOn(Logger, level),
        );
        const token = await signToken();
        const track = vi.spyOn(analyticsMock, 'track');

        const result = await mocks.service.provisionInvitedOrganization(
            token,
            INVITED,
        );

        expect(auditLogSpy).toHaveBeenCalledTimes(ADMINS.length);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'user_created',
                resource: expect.objectContaining({
                    organizationUuid: 'org-uuid-2',
                    metadata: {
                        email: 'ada@acme.com',
                        basis: 'trusted_provisioner',
                        signupMode: SignupMode.CLOSED,
                        userUuid: 'new-ada@acme.com',
                        organizationUuid: 'org-uuid-2',
                        provisionerSubject: SUBJECT,
                        membership: 'invited',
                    },
                }),
            }),
        );
        const recorded = JSON.stringify([
            result,
            auditLogSpy.mock.calls,
            track.mock.calls,
            ...spies.map((spy) => spy.mock.calls),
        ]);
        expect(recorded).not.toContain('secret-code');
        expect(recorded).not.toContain('/invite/');
        expect(recorded).not.toContain(token);
        mocks.sentInviteCodes.forEach((code) =>
            expect(recorded).not.toContain(code),
        );
        expect(track).toHaveBeenCalledWith(
            expect.objectContaining({ event: 'invite_link.created' }),
        );
        [track, ...spies].forEach((spy) => spy.mockRestore());
    });

    it('is not found when the admin domain setting is unset', async () => {
        const mocks = buildService({ adminEmailDomains: null });

        await expect(provision(mocks)).rejects.toThrow(NotFoundError);
        expectNothingWritten(mocks);
    });

    it('works without an owner domain', async () => {
        const mocks = buildService({ ownerEmailDomain: null });

        await expect(provision(mocks)).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
        });
    });

    it('rejects a missing or untrusted token before looking at the request', async () => {
        const mocks = buildService();
        const invalid = { organizationName: '', adminEmails: [] };

        await expect(
            mocks.service.provisionInvitedOrganization(null, invalid),
        ).rejects.toThrow(AuthorizationError);
        await expect(
            mocks.service.provisionInvitedOrganization(
                await signToken({ sub: '999' }),
                invalid,
            ),
        ).rejects.toThrow(AuthorizationError);
        expect(mocks.managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
        expectNothingWritten(mocks);
    });

    it('shares the rate limit with the owner route', async () => {
        const mocks = buildService();
        await Promise.all(
            Array.from({ length: 30 }, () =>
                mocks.service
                    .provisionOrganization(null, REQUEST)
                    .catch(() => null),
            ),
        );

        await expect(provision(mocks)).rejects.toThrow(TooManyRequestsError);
    });

    it.each<[string, Partial<typeof INVITED>]>([
        ['no admins', { adminEmails: [] }],
        [
            'six admins',
            { adminEmails: [1, 2, 3, 4, 5, 6].map((n) => `a${n}@acme.com`) },
        ],
        [
            'duplicates after normalising',
            { adminEmails: ['ada@acme.com', ' ADA@acme.com'] },
        ],
        ['a public provider', { adminEmails: ['ada@gmail.com'] }],
        ['the reserved owner domain', { adminEmails: [OWNER_EMAIL] }],
        ['no domain', { adminEmails: ['ada'] }],
        ['two addresses', { adminEmails: ['a@acme.com,b@acme.com'] }],
        ['a display name', { adminEmails: ['Ada <ada@acme.com>'] }],
        ['a doubled dot', { adminEmails: ['a..b@acme.com'] }],
        [
            'an overlong address',
            {
                adminEmails: [
                    `ada@${Array(5).fill('a'.repeat(60)).join('.')}.com`,
                ],
            },
        ],
        ['a bad organization name', { organizationName: '<script>' }],
        ['a CR inside an address', { adminEmails: ['a\rda@acme.com'] }],
        ['an LF inside an address', { adminEmails: ['ada@ac\nme.com'] }],
        [
            'a second header line',
            { adminEmails: ['ada@acme.com\r\nbcc:eve@acme.com'] },
        ],
        ['a CR inside the name', { organizationName: 'Ac\rme' }],
        ['an LF inside the name', { organizationName: 'Ac\nme' }],
    ])('rejects %s without using up the token', async (_name, request) => {
        const mocks = buildService();

        await expect(provision(mocks, request)).rejects.toThrow(ParameterError);
        expect(mocks.managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
        expectNothingWritten(mocks);
    });

    it('allows only the listed domains, public or not', async () => {
        const mocks = buildService({
            adminEmailDomains: { type: 'only', domains: ['gmail.com'] },
        });

        await expect(provision(mocks)).rejects.toThrow(ParameterError);
        await expect(
            provision(mocks, { adminEmails: ['ada@gmail.com'] }),
        ).resolves.toMatchObject({ organizationUuid: 'org-uuid-2' });
    });

    it.each(['ada@acme.com', 'ada@example.com'])(
        'matches no address for a literal * beside %s',
        async (email) => {
            const mocks = buildService({
                adminEmailDomains: { type: 'only', domains: ['*'] },
            });

            await expect(
                provision(mocks, { adminEmails: [email] }),
            ).rejects.toThrow(ParameterError);
        },
    );

    it.each<[string, Partial<ServiceOptions>]>([
        ['one organization only', { allowMultiOrgs: false }],
        ['no email', { canSendEmail: false }],
    ])('refuses an instance with %s', async (_name, options) => {
        const mocks = buildService(options);

        await expect(provision(mocks)).rejects.toThrow(ForbiddenError);
        expect(mocks.managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
        expectNothingWritten(mocks);
    });

    it('accepts a token once, before looking accounts up', async () => {
        const mocks = buildService();
        const token = await signToken();

        await mocks.service.provisionInvitedOrganization(token, INVITED);
        mocks.userModel.findUserByEmail.mockClear();
        await expect(
            mocks.service.provisionInvitedOrganization(token, INVITED),
        ).rejects.toThrow(AuthorizationError);
        expect(mocks.userModel.findUserByEmail).not.toHaveBeenCalled();
    });

    it.each([
        ['another organization', 'org-uuid-9', true],
        ['an organization as a pending user', 'org-uuid-9', false],
    ])(
        'refuses everything when the third address is in %s',
        async (_name, organizationUuid, verified) => {
            const mocks = buildService({
                accounts: {
                    [ADMINS[0]]: {
                        organizationUuid: null,
                        verified: false,
                    },
                    [ADMINS[1]]: {
                        organizationUuid: null,
                        verified: true,
                    },
                    [ADMINS[2]]: { organizationUuid, verified },
                },
            });

            await expect(provision(mocks)).rejects.toThrow(AlreadyExistsError);
            expectNothingWritten(mocks);
        },
    );

    it('replaces an unverified account and joins a verified one without an invite', async () => {
        const mocks = buildService({
            accounts: {
                [ADMINS[0]]: { organizationUuid: null, verified: false },
                [ADMINS[1]]: { organizationUuid: null, verified: true },
            },
        });

        const { admins } = await provision(mocks);

        expect(admins.map(({ status }) => status)).toEqual([
            'invited',
            'joined',
            'invited',
        ]);
        expect(admins[1]).toStrictEqual({
            email: ADMINS[1],
            userUuid: `existing-${ADMINS[1]}`,
            status: 'joined',
            inviteExpiresAt: null,
            inviteEmailSent: false,
        });
        expect(mocks.userModel.joinOrg).toHaveBeenCalledWith(
            `existing-${ADMINS[1]}`,
            'org-uuid-2',
            OrganizationMemberRole.ADMIN,
            undefined,
        );
        expect(mocks.inviteLinkModel.upsert).toHaveBeenCalledTimes(2);
        expect(mocks.emailClient.sendInviteEmail).toHaveBeenCalledTimes(2);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                resource: expect.objectContaining({
                    metadata: expect.objectContaining({
                        email: ADMINS[1],
                        membership: 'joined',
                    }),
                }),
            }),
        );
    });

    const joinedFirst = {
        [ADMINS[0]]: { organizationUuid: null, verified: true },
    };

    it.each<[string, (mocks: ReturnType<typeof buildService>) => void, number]>(
        [
            [
                'a user row',
                (mocks) =>
                    mocks.userModel.createPendingUser
                        .mockResolvedValueOnce({ userUuid: 'new-1' })
                        .mockRejectedValue(new Error('database unavailable')),
                1,
            ],
            [
                'a link row',
                (mocks) =>
                    mocks.inviteLinkModel.upsert.mockRejectedValue(
                        new Error('database unavailable'),
                    ),
                1,
            ],
            [
                'a membership',
                (mocks) =>
                    mocks.userModel.joinOrg.mockRejectedValue(
                        new Error('database unavailable'),
                    ),
                0,
            ],
        ],
    )(
        'cleans up when writing %s fails, keeping the joined account',
        async (_name, breakIt, createdCount) => {
            const mocks = buildService({ accounts: joinedFirst });
            breakIt(mocks);

            await expect(provision(mocks)).rejects.toThrow(
                'database unavailable',
            );
            expect(
                mocks.organizationModel.deleteOrgAndUsers,
            ).toHaveBeenCalledWith('org-uuid-2', expect.any(Array));
            const [[, removed]] = mocks.organizationModel.deleteOrgAndUsers.mock
                .calls as unknown as [string, string[]][];
            expect(removed).toHaveLength(createdCount);
            expect(removed).not.toContain(`existing-${ADMINS[0]}`);
            expect(mocks.userModel.delete).not.toHaveBeenCalled();
            expect(mocks.emailClient.sendInviteEmail).not.toHaveBeenCalled();
        },
    );

    const uniqueViolation = Object.assign(
        new DatabaseError('duplicate key', 0, 'error'),
        { code: '23505' },
    );
    const failSecondPendingUser = (
        mocks: ReturnType<typeof buildService>,
        error: Error,
    ) =>
        mocks.userModel.createPendingUser
            .mockResolvedValueOnce({ userUuid: `new-${ADMINS[0]}` })
            .mockRejectedValue(error);

    it.each<[string, (mocks: ReturnType<typeof buildService>) => void]>([
        [
            'the account to join was deleted',
            (mocks) =>
                mocks.userModel.joinOrg.mockRejectedValue(
                    new NotFoundError('Cannot find user'),
                ),
        ],
        [
            'the account to join got an organization',
            (mocks) =>
                mocks.userModel.joinOrg.mockRejectedValue(
                    new ForbiddenError('User already has an organization'),
                ),
        ],
        [
            'the address was registered',
            (mocks) =>
                failSecondPendingUser(
                    mocks,
                    new ParameterError(`Email ${ADMINS[2]} already in use`),
                ),
        ],
        [
            'the address was inserted at the same moment',
            (mocks) => failSecondPendingUser(mocks, uniqueViolation),
        ],
    ])('answers a conflict when %s during the request', async (_name, lose) => {
        // The first admin is created before a later one loses the race.
        const mocks = buildService({
            accounts: {
                [ADMINS[1]]: {
                    organizationUuid: null,
                    verified: true,
                },
            },
        });
        lose(mocks);

        const failure = provision(mocks);

        await expect(failure).rejects.toThrow(AlreadyExistsError);
        await expect(failure).rejects.not.toThrow('@');
        expect(mocks.organizationModel.deleteOrgAndUsers).toHaveBeenCalledWith(
            'org-uuid-2',
            [`new-${ADMINS[0]}`],
        );
    });

    it.each<[string, (mocks: ReturnType<typeof buildService>) => void]>([
        [
            'every email fails',
            (mocks) =>
                mocks.emailClient.sendInviteEmail.mockRejectedValue(
                    new Error('rejected'),
                ),
        ],
        [
            'a write fails',
            (mocks) =>
                mocks.inviteLinkModel.upsert.mockRejectedValue(
                    new Error('database unavailable'),
                ),
        ],
        [
            'a race is lost',
            (mocks) =>
                mocks.userModel.createPendingUser.mockRejectedValue(
                    new ParameterError('Email already in use'),
                ),
        ],
    ])(
        'answers a server error when %s and clean-up fails too',
        async (_name, breakIt) => {
            const mocks = buildService();
            const errorLog = vi.spyOn(Logger, 'error');
            breakIt(mocks);
            mocks.organizationModel.deleteOrgAndUsers.mockRejectedValue(
                new Error('still unavailable'),
            );

            const failure = provision(mocks);

            await expect(failure).rejects.toThrow(UnexpectedServerError);
            await expect(failure).rejects.toMatchObject({ statusCode: 500 });
            expect(errorLog).toHaveBeenCalledWith(
                expect.stringContaining('org-uuid-2'),
                expect.anything(),
            );
            errorLog.mockRestore();
        },
    );

    const findOnCleanUp = (
        mocks: ReturnType<typeof buildService>,
        found: Pick<LightdashUser, 'userUuid' | 'organizationUuid'>,
    ) => {
        // Three look-ups before anything is written, then the clean-up's.
        ADMINS.forEach(() =>
            mocks.userModel.findUserByEmail.mockResolvedValueOnce(undefined),
        );
        mocks.userModel.findUserByEmail.mockResolvedValue(
            found as LightdashUser,
        );
    };

    it('removes a user whose row was written before the write failed', async () => {
        const mocks = buildService();
        mocks.userModel.createPendingUser.mockRejectedValue(
            new Error('database unavailable'),
        );
        findOnCleanUp(mocks, {
            userUuid: 'stranded',
            organizationUuid: 'org-uuid-2',
        });

        await expect(provision(mocks)).rejects.toThrow('database unavailable');
        expect(mocks.userModel.findUserByEmail).toHaveBeenLastCalledWith(
            ADMINS[0],
        );
        expect(mocks.organizationModel.deleteOrgAndUsers).toHaveBeenCalledWith(
            'org-uuid-2',
            ['stranded'],
        );
    });

    it.each([
        ['is in another organization', 'someone-else', 'org-uuid-9'],
        ['has no organization', 'someone-else', null],
    ])(
        'leaves alone a user at the failed address who %s',
        async (_name, userUuid, organizationUuid) => {
            const mocks = buildService();
            mocks.userModel.createPendingUser.mockRejectedValue(
                new Error('database unavailable'),
            );
            findOnCleanUp(mocks, {
                userUuid,
                organizationUuid: organizationUuid as string | undefined,
            });

            await expect(provision(mocks)).rejects.toThrow(
                'database unavailable',
            );
            expect(
                mocks.organizationModel.deleteOrgAndUsers,
            ).toHaveBeenCalledWith('org-uuid-2', []);
        },
    );

    it('keeps an existing account whose join was written before it failed', async () => {
        const mocks = buildService({ accounts: joinedFirst });
        mocks.userModel.joinOrg.mockRejectedValue(
            new Error('database unavailable'),
        );
        mocks.userModel.findUserByEmail.mockImplementation(
            async (email: string) =>
                email === ADMINS[0]
                    ? ({
                          userUuid: `existing-${ADMINS[0]}`,
                          organizationUuid:
                              mocks.userModel.joinOrg.mock.calls.length > 0
                                  ? 'org-uuid-2'
                                  : null,
                      } as unknown as LightdashUser)
                    : undefined,
        );

        await expect(provision(mocks)).rejects.toThrow('database unavailable');
        expect(mocks.organizationModel.deleteOrgAndUsers).toHaveBeenCalledWith(
            'org-uuid-2',
            [],
        );
    });

    it('answers a server error when the clean-up cannot look the failed address up', async () => {
        const mocks = buildService();
        mocks.userModel.createPendingUser.mockRejectedValue(
            new Error('database unavailable'),
        );
        ADMINS.forEach(() =>
            mocks.userModel.findUserByEmail.mockResolvedValueOnce(undefined),
        );
        mocks.userModel.findUserByEmail.mockRejectedValue(
            new Error('still unavailable'),
        );

        await expect(provision(mocks)).rejects.toThrow(UnexpectedServerError);
    });

    it('has nothing to clean up when the organization cannot be created', async () => {
        const mocks = buildService();
        mocks.organizationService.createOrgWithoutMembersForTrustedProvisioner.mockRejectedValue(
            new Error('database unavailable'),
        );

        await expect(provision(mocks)).rejects.toThrow('database unavailable');
        expect(
            mocks.organizationModel.deleteOrgAndUsers,
        ).not.toHaveBeenCalled();
    });

    it('keeps the organization when one email is delivered', async () => {
        const mocks = buildService({
            undeliverable: [ADMINS[0], ADMINS[2]],
        });

        const { admins } = await provision(mocks);

        expect(admins.map((admin) => admin.inviteEmailSent)).toEqual([
            false,
            true,
            false,
        ]);
        expect(
            mocks.organizationModel.deleteOrgAndUsers,
        ).not.toHaveBeenCalled();
    });

    it('removes everything it created when no email is delivered', async () => {
        const mocks = buildService({ undeliverable: ADMINS });

        const failure = provision(mocks);

        await expect(failure).rejects.toThrow(InviteEmailsNotSentError);
        await expect(failure).rejects.toMatchObject({
            name: 'InviteEmailsNotSentError',
            statusCode: 502,
        });
        expect(mocks.organizationModel.deleteOrgAndUsers).toHaveBeenCalledWith(
            'org-uuid-2',
            ADMINS.map((email) => `new-${email}`),
        );
    });

    it('keeps the organization when someone joined and every email fails', async () => {
        const mocks = buildService({
            accounts: joinedFirst,
            undeliverable: ADMINS,
        });

        await expect(provision(mocks)).resolves.toMatchObject({
            admins: [
                { status: 'joined' },
                { status: 'invited', inviteEmailSent: false },
                { status: 'invited', inviteEmailSent: false },
            ],
        });
        expect(
            mocks.organizationModel.deleteOrgAndUsers,
        ).not.toHaveBeenCalled();
    });
});

describe('OidcTokenVerifier', () => {
    const createKeySet = () => keySet;

    it.each([
        ['a different issuer', { issuer: 'https://evil.example.com' }],
        ['a key URL that is not https', { jwks_uri: 'http://keys.example' }],
        ['no key URL', { jwks_uri: undefined }],
    ])('rejects discovery that names %s', async (_name, overrides) => {
        const oidcVerifier = new OidcTokenVerifier({
            fetchOpenIdConfiguration: async (issuer) => ({
                issuer,
                jwks_uri: `${issuer}/keys`,
                ...overrides,
            }),
            createKeySet,
        });

        await expect(
            oidcVerifier.verify(await signToken(), ISSUER, AUDIENCE),
        ).rejects.toThrow('OpenID configuration does not describe the issuer');
    });

    it('rejects an issuer that is not https', async () => {
        const fetchConfiguration = vi.fn();
        const oidcVerifier = new OidcTokenVerifier({
            fetchOpenIdConfiguration: fetchConfiguration,
            createKeySet,
        });

        await expect(
            oidcVerifier.verify(
                await signToken(),
                'http://issuer.example.com',
                AUDIENCE,
            ),
        ).rejects.toThrow('issuer is not an https URL');
        expect(fetchConfiguration).not.toHaveBeenCalled();
    });

    it('looks the issuer up once for concurrent and later tokens', async () => {
        const fetchConfiguration = vi.fn(async (issuer: string) => ({
            issuer,
            jwks_uri: `${issuer}/keys`,
        }));
        const oidcVerifier = new OidcTokenVerifier({
            fetchOpenIdConfiguration: fetchConfiguration,
            createKeySet,
        });

        await Promise.all([
            oidcVerifier.verify(await signToken(), ISSUER, AUDIENCE),
            oidcVerifier.verify(await signToken(), ISSUER, AUDIENCE),
        ]);
        await oidcVerifier.verify(await signToken(), ISSUER, AUDIENCE);

        expect(fetchConfiguration).toHaveBeenCalledTimes(1);
    });

    it('does not repeat a failed lookup for every token', async () => {
        const fetchConfiguration = vi.fn(async () => {
            throw new Error('unreachable');
        });
        const oidcVerifier = new OidcTokenVerifier({
            fetchOpenIdConfiguration: fetchConfiguration,
            createKeySet,
        });

        await expect(
            oidcVerifier.verify(await signToken(), ISSUER, AUDIENCE),
        ).rejects.toThrow('unreachable');
        await expect(
            oidcVerifier.verify(await signToken(), ISSUER, AUDIENCE),
        ).rejects.toThrow('unreachable');

        expect(fetchConfiguration).toHaveBeenCalledTimes(1);
    });
});
