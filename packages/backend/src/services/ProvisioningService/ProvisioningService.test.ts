import {
    AlreadyExistsError,
    AlreadyProcessingError,
    AuthorizationError,
    ForbiddenError,
    InviteEmailsNotSentError,
    InviteLinkPurpose,
    MAX_INVITE_LINK_EXPIRATION_DAYS,
    NotFoundError,
    OrganizationClaimedError,
    OrganizationMemberRole,
    ParameterError,
    SignupMode,
    TooManyRequestsError,
    UnclaimedOrganizationExistsError,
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
import type {
    FirstOrganizationState,
    ProvisionedOrganizationModel,
    ProvisioningModels,
    UnclaimedRemoval,
} from '../../models/ProvisionedOrganizationModel';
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
    firstOrganization: FirstOrganizationState;
};

const OLD_ORGANIZATION_UUID = '0b4f0c1e-5a57-4f0a-9a43-0d6f3f6c2a11';
const OTHER_ORGANIZATION_UUID = '7c1d9a52-2e0b-4c6e-8f1a-5b9d4e3a7f22';

const UNCLAIMED: FirstOrganizationState = {
    kind: 'unclaimed',
    organizationUuid: OLD_ORGANIZATION_UUID,
    createdAt: new Date('2026-01-02T03:04:05.000Z'),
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
    let firstOrganization = options.firstOrganization ?? { kind: 'none' };
    const organizationModel = {
        create: vi.fn(async ({ name }: { name: string }) => ({
            organizationUuid: 'org-uuid-2',
            name,
        })),
    };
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
    const provisionedOrganizationModel = {
        getFirstOrganizationState: vi.fn(async () => firstOrganization),
        record: vi.fn(async (organizationUuid: string) => {
            firstOrganization = {
                kind: 'unclaimed',
                organizationUuid,
                createdAt: new Date(),
            };
        }),
        recordMember: vi.fn(async () => {}),
        removeUnclaimed: vi.fn(async (): Promise<UnclaimedRemoval> => {
            firstOrganization = { kind: 'none' };
            return 'removed';
        }),
        withFirstOrganizationLock: vi.fn(async (fn: () => Promise<unknown>) =>
            fn(),
        ),
        inTransaction: vi.fn(
            async (
                fn: (models: ProvisioningModels) => Promise<unknown>,
            ): Promise<unknown> =>
                fn({
                    userModel: userModel as unknown as UserModel,
                    inviteLinkModel:
                        inviteLinkModel as unknown as InviteLinkModel,
                    organizationModel:
                        organizationModel as unknown as OrganizationModel,
                    provisionedOrganizationModel:
                        // eslint-disable-next-line @typescript-eslint/no-use-before-define
                        provisionedOrganizationModel as unknown as ProvisionedOrganizationModel,
                }),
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
        emailClient: emailClient as unknown as EmailClient,
        analytics: analyticsMock,
        provisionedOrganizationModel:
            provisionedOrganizationModel as unknown as ProvisionedOrganizationModel,
    });
    const verify = vi.spyOn(verifier, 'verify');
    verify.mockClear();
    return {
        provisionedOrganizationModel,
        verify,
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
        expect(mocks.organizationModel.create).not.toHaveBeenCalled();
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
            replacedOrganizationUuid: null,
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
        expect(mocks.organizationModel.create).toHaveBeenCalledWith({
            name: 'Acme',
        });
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

        expect(auditLogSpy).toHaveBeenCalledTimes(ADMINS.length + 1);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'organization_created',
                actor: expect.objectContaining({ uuid: 'unknown' }),
                resource: expect.objectContaining({
                    organizationUuid: 'org-uuid-2',
                    metadata: {
                        basis: 'trusted_provisioner',
                        signupMode: SignupMode.CLOSED,
                        organizationUuid: 'org-uuid-2',
                        provisionerSubject: SUBJECT,
                        adminCount: ADMINS.length,
                    },
                }),
            }),
        );
        expect(track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'organization.created',
                properties: {
                    type: 'self-hosted',
                    organizationId: 'org-uuid-2',
                    organizationName: 'Acme',
                    onboardingFlow: 'new',
                },
            }),
        );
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

    it('refuses an instance with no email', async () => {
        const mocks = buildService({ canSendEmail: false });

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

    const expectNoEventsOrEmails = (mocks: ReturnType<typeof buildService>) => {
        expect(auditLogSpy).not.toHaveBeenCalled();
        expect(mocks.emailClient.sendInviteEmail).not.toHaveBeenCalled();
    };

    it.each<[string, (mocks: ReturnType<typeof buildService>) => void]>([
        [
            'the organization',
            (mocks) =>
                mocks.organizationModel.create.mockRejectedValue(
                    new Error('database unavailable'),
                ),
        ],
        [
            'the marker',
            (mocks) =>
                mocks.provisionedOrganizationModel.record.mockRejectedValue(
                    new Error('database unavailable'),
                ),
        ],
        [
            'a user row',
            (mocks) =>
                mocks.userModel.createPendingUser
                    .mockResolvedValueOnce({ userUuid: 'new-1' })
                    .mockRejectedValue(new Error('database unavailable')),
        ],
        [
            'a member record',
            (mocks) =>
                mocks.provisionedOrganizationModel.recordMember.mockRejectedValue(
                    new Error('database unavailable'),
                ),
        ],
        [
            'a link row',
            (mocks) =>
                mocks.inviteLinkModel.upsert.mockRejectedValue(
                    new Error('database unavailable'),
                ),
        ],
        [
            'a membership',
            (mocks) =>
                mocks.userModel.joinOrg.mockRejectedValue(
                    new Error('database unavailable'),
                ),
        ],
    ])(
        'fails inside the transaction, recording nothing, when writing %s fails',
        async (_name, breakIt) => {
            const mocks = buildService({ accounts: joinedFirst });
            breakIt(mocks);
            const track = vi.spyOn(analyticsMock, 'track');
            track.mockClear();

            await expect(provision(mocks)).rejects.toThrow(
                'database unavailable',
            );
            await expect(
                mocks.provisionedOrganizationModel.inTransaction.mock.results[0]
                    .value,
            ).rejects.toThrow('database unavailable');
            expectNoEventsOrEmails(mocks);
            expect(track).not.toHaveBeenCalled();
            track.mockRestore();
        },
    );

    it('creates admins in email order and lists them in request order', async () => {
        const mocks = buildService();

        const { admins } = await provision(mocks, {
            adminEmails: ['grace@acme.com', 'ada@acme.com'],
        });

        expect(
            mocks.userModel.createPendingUser.mock.calls.map(
                ([, { email }]) => email,
            ),
        ).toEqual(['ada@acme.com', 'grace@acme.com']);
        expect(admins.map(({ email }) => email)).toEqual([
            'grace@acme.com',
            'ada@acme.com',
        ]);
    });

    it('still succeeds and sends invites when recording fails after the commit', async () => {
        const mocks = buildService();
        const track = vi
            .spyOn(analyticsMock, 'track')
            .mockImplementation(() => {
                throw new Error('analytics unavailable');
            });

        await expect(provision(mocks)).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
        });
        expect(track).toHaveBeenCalled();
        expect(mocks.emailClient.sendInviteEmail).toHaveBeenCalledTimes(
            ADMINS.length,
        );
        track.mockRestore();
    });

    it('records events only after the transaction commits', async () => {
        const mocks = buildService();
        let auditedInside: number | undefined;
        const { inTransaction } = mocks.provisionedOrganizationModel;
        const run = inTransaction.getMockImplementation()!;
        inTransaction.mockImplementation(async (fn) => {
            await run(fn);
            auditedInside = auditLogSpy.mock.calls.length;
            throw new Error('commit failed');
        });

        await expect(provision(mocks)).rejects.toThrow('commit failed');

        expect(auditedInside).toBe(0);
        expectNoEventsOrEmails(mocks);
    });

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
        expectNoEventsOrEmails(mocks);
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
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).not.toHaveBeenCalled();
    });

    it.each<[UnclaimedRemoval]>([['removed'], ['not_found']])(
        'answers that no email was sent when the removal says %s',
        async (removal) => {
            const mocks = buildService({ undeliverable: ADMINS });
            mocks.provisionedOrganizationModel.removeUnclaimed.mockResolvedValue(
                removal,
            );

            const failure = provision(mocks);

            await expect(failure).rejects.toThrow(InviteEmailsNotSentError);
            await expect(failure).rejects.toMatchObject({
                name: 'InviteEmailsNotSentError',
                statusCode: 502,
            });
            expect(
                mocks.provisionedOrganizationModel.removeUnclaimed,
            ).toHaveBeenCalledWith('org-uuid-2');

            // Only a removal that happened is audited.
            const audited = auditLogSpy.mock.calls.some(
                ([event]) => event.action === 'organization_deleted',
            );
            expect(audited).toBe(removal === 'removed');
        },
    );

    it('keeps an organization someone entered although every email failed', async () => {
        const mocks = buildService({ undeliverable: ADMINS });
        mocks.provisionedOrganizationModel.removeUnclaimed.mockResolvedValue(
            'not_unclaimed',
        );
        const warn = vi.spyOn(Logger, 'warn');

        await expect(provision(mocks)).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
            admins: ADMINS.map((email) => ({
                email,
                inviteEmailSent: false,
            })),
        });

        const kept = warn.mock.calls.filter(([message]) =>
            String(message).includes('kept organization'),
        );
        expect(kept).toHaveLength(1);
        expect(JSON.stringify(kept)).not.toContain('@');
        warn.mockRestore();
    });

    it('answers a server error when the unreached organization cannot be removed', async () => {
        const mocks = buildService({ undeliverable: ADMINS });
        mocks.provisionedOrganizationModel.removeUnclaimed.mockRejectedValue(
            new Error('still unavailable'),
        );

        await expect(provision(mocks)).rejects.toThrow(UnexpectedServerError);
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
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).not.toHaveBeenCalled();
    });
});

describe('ProvisioningService first organization', () => {
    const INVITED = {
        organizationName: 'Acme',
        adminEmails: ['ada@acme.com', 'grace@acme.com'],
    };
    const oneOrg = (options: Partial<ServiceOptions> = {}) =>
        buildService({ allowMultiOrgs: false, ...options });
    const provision = async (
        mocks: ReturnType<typeof buildService>,
        replaceUnclaimedOrganizationUuid?: string,
    ) =>
        mocks.service.provisionInvitedOrganization(await signToken(), {
            ...INVITED,
            ...(replaceUnclaimedOrganizationUuid === undefined
                ? {}
                : { replaceUnclaimedOrganizationUuid }),
        });
    const expectNothingWrittenOrRemoved = (
        mocks: ReturnType<typeof buildService>,
    ) => {
        expect(mocks.organizationModel.create).not.toHaveBeenCalled();
        expect(
            mocks.provisionedOrganizationModel.record,
        ).not.toHaveBeenCalled();
        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).not.toHaveBeenCalled();
        expect(mocks.userModel.createPendingUser).not.toHaveBeenCalled();
    };
    afterEach(() => {
        auditLogSpy.mockClear();
    });

    it('creates the first organization under the lock and records it', async () => {
        const mocks = oneOrg();

        await expect(provision(mocks)).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
            replacedOrganizationUuid: null,
        });
        expect(
            mocks.provisionedOrganizationModel.recordMember.mock.calls,
        ).toEqual([
            ['org-uuid-2', 'new-ada@acme.com'],
            ['org-uuid-2', 'new-grace@acme.com'],
        ]);

        expect(mocks.provisionedOrganizationModel.record).toHaveBeenCalledWith(
            'org-uuid-2',
            SUBJECT,
        );
        expect(
            mocks.provisionedOrganizationModel.withFirstOrganizationLock,
        ).toHaveBeenCalledTimes(1);
        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).not.toHaveBeenCalled();
    });

    it('answers 401 to a caller without a trusted token, whatever the state', async () => {
        const mocks = oneOrg({ firstOrganization: { kind: 'claimed' } });

        await expect(
            mocks.service.provisionInvitedOrganization(null, INVITED),
        ).rejects.toThrow(AuthorizationError);
        await expect(
            mocks.service.provisionInvitedOrganization(
                await signToken({ sub: '999' }),
                INVITED,
            ),
        ).rejects.toThrow(AuthorizationError);
        expect(
            mocks.provisionedOrganizationModel.getFirstOrganizationState,
        ).not.toHaveBeenCalled();
    });

    it('refuses a claimed instance before validating the request or using the token', async () => {
        const mocks = oneOrg({ firstOrganization: { kind: 'claimed' } });
        const failure = mocks.service.provisionInvitedOrganization(
            await signToken(),
            { organizationName: '', adminEmails: [] },
        );

        await expect(failure).rejects.toThrow(OrganizationClaimedError);
        await expect(failure).rejects.toMatchObject({
            name: 'OrganizationClaimedError',
            statusCode: 403,
            data: {},
        });
        expect(mocks.managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
        expectNothingWrittenOrRemoved(mocks);
    });

    it.each([
        ['names none', undefined],
        ['names another one', OTHER_ORGANIZATION_UUID],
    ])(
        'keeps an unclaimed organization when the request %s',
        async (_name, replaceUuid) => {
            const mocks = oneOrg({ firstOrganization: UNCLAIMED });
            const failure = provision(mocks, replaceUuid);

            await expect(failure).rejects.toThrow(
                UnclaimedOrganizationExistsError,
            );
            await expect(failure).rejects.toMatchObject({
                name: 'UnclaimedOrganizationExistsError',
                statusCode: 409,
                data: {
                    organizationUuid: OLD_ORGANIZATION_UUID,
                    organizationCreatedAt: '2026-01-02T03:04:05.000Z',
                },
            });
            expectNothingWrittenOrRemoved(mocks);
        },
    );

    it('rejects an organization to replace that is not a uuid', async () => {
        const mocks = oneOrg({ firstOrganization: UNCLAIMED });

        await expect(provision(mocks, 'org-uuid-old')).rejects.toThrow(
            ParameterError,
        );
        expect(mocks.managedSignInModel.claimTokenUse).not.toHaveBeenCalled();
        expectNothingWrittenOrRemoved(mocks);
    });

    it('creates when the named organization is already gone', async () => {
        const mocks = oneOrg();

        await expect(
            provision(mocks, OLD_ORGANIZATION_UUID),
        ).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
            replacedOrganizationUuid: null,
        });
        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).not.toHaveBeenCalled();
    });

    it('removes and audits the unclaimed organization, then creates', async () => {
        const mocks = oneOrg({ firstOrganization: UNCLAIMED });

        await expect(
            provision(mocks, OLD_ORGANIZATION_UUID),
        ).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
            replacedOrganizationUuid: OLD_ORGANIZATION_UUID,
        });

        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).toHaveBeenCalledTimes(1);
        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).toHaveBeenCalledWith(OLD_ORGANIZATION_UUID);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'organization_deleted',
                status: 'allowed',
                resource: expect.objectContaining({
                    type: 'Organization',
                    organizationUuid: OLD_ORGANIZATION_UUID,
                    metadata: {
                        basis: 'trusted_provisioner',
                        signupMode: SignupMode.CLOSED,
                        organizationUuid: OLD_ORGANIZATION_UUID,
                        provisionerSubject: SUBJECT,
                    },
                }),
            }),
        );
        expect(mocks.provisionedOrganizationModel.record).toHaveBeenCalledWith(
            'org-uuid-2',
            SUBJECT,
        );
    });

    it('creates nothing when the organization is no longer unclaimed', async () => {
        const mocks = oneOrg({ firstOrganization: UNCLAIMED });
        mocks.provisionedOrganizationModel.removeUnclaimed.mockResolvedValue(
            'not_unclaimed',
        );

        await expect(provision(mocks, OLD_ORGANIZATION_UUID)).rejects.toThrow(
            OrganizationClaimedError,
        );
        expect(mocks.organizationModel.create).not.toHaveBeenCalled();
        expect(auditLogSpy).not.toHaveBeenCalled();
    });

    it('reads the state again under the lock', async () => {
        const mocks = oneOrg();
        mocks.provisionedOrganizationModel.getFirstOrganizationState
            .mockResolvedValueOnce({ kind: 'none' })
            .mockResolvedValueOnce({ kind: 'claimed' });

        await expect(provision(mocks, OLD_ORGANIZATION_UUID)).rejects.toThrow(
            OrganizationClaimedError,
        );
        expectNothingWrittenOrRemoved(mocks);
    });

    it('records a joined admin before adding them', async () => {
        const mocks = oneOrg({
            accounts: {
                'ada@acme.com': { organizationUuid: null, verified: true },
            },
        });

        await provision(mocks);

        const { recordMember } = mocks.provisionedOrganizationModel;
        expect(recordMember.mock.calls).toEqual([
            ['org-uuid-2', 'existing-ada@acme.com'],
            ['org-uuid-2', 'new-grace@acme.com'],
        ]);
        expect(recordMember.mock.invocationCallOrder[0]).toBeLessThan(
            mocks.userModel.joinOrg.mock.invocationCallOrder[0],
        );
    });

    it('records no account that is replaced by a new one', async () => {
        const mocks = oneOrg({
            accounts: {
                'ada@acme.com': { organizationUuid: null, verified: false },
            },
        });

        await provision(mocks);

        expect(
            mocks.provisionedOrganizationModel.recordMember,
        ).not.toHaveBeenCalledWith('org-uuid-2', 'existing-ada@acme.com');
    });

    it('creates nothing while another call holds the lock', async () => {
        const mocks = oneOrg();
        mocks.provisionedOrganizationModel.withFirstOrganizationLock.mockRejectedValue(
            new AlreadyProcessingError(
                'Another organization is being created on this instance',
            ),
        );

        await expect(provision(mocks)).rejects.toMatchObject({
            name: 'AlreadyProcessingError',
            statusCode: 409,
        });
        expectNothingWrittenOrRemoved(mocks);
    });

    it('creates without an audit entry when the replaced one is already gone', async () => {
        const mocks = oneOrg({ firstOrganization: UNCLAIMED });
        mocks.provisionedOrganizationModel.removeUnclaimed.mockResolvedValue(
            'not_found',
        );

        await expect(
            provision(mocks, OLD_ORGANIZATION_UUID),
        ).resolves.toMatchObject({ replacedOrganizationUuid: null });
        expect(auditLogSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({ action: 'organization_deleted' }),
        );
    });

    it('records no removal or creation when a write fails after the removal', async () => {
        const mocks = oneOrg({ firstOrganization: UNCLAIMED });
        mocks.userModel.createPendingUser.mockRejectedValue(
            new Error('database unavailable'),
        );

        await expect(provision(mocks, OLD_ORGANIZATION_UUID)).rejects.toThrow(
            'database unavailable',
        );
        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).toHaveBeenCalledWith(OLD_ORGANIZATION_UUID);
        expect(auditLogSpy).not.toHaveBeenCalled();
    });

    it('looks the admins up after the removal, inside the transaction', async () => {
        const mocks = oneOrg({ firstOrganization: UNCLAIMED });

        await provision(mocks, OLD_ORGANIZATION_UUID);

        const [removed] =
            mocks.provisionedOrganizationModel.removeUnclaimed.mock
                .invocationCallOrder;
        expect(
            mocks.provisionedOrganizationModel.inTransaction.mock
                .invocationCallOrder[0],
        ).toBeLessThan(removed);
        expect(removed).toBeLessThan(
            mocks.userModel.findUserByEmail.mock.invocationCallOrder[0],
        );
    });

    const trackLock = (mocks: ReturnType<typeof buildService>) => {
        const lock = { held: false };
        mocks.provisionedOrganizationModel.withFirstOrganizationLock.mockImplementation(
            async (fn) => {
                lock.held = true;
                try {
                    return await fn();
                } finally {
                    lock.held = false;
                }
            },
        );
        return lock;
    };

    it('holds the lock while emails are sent and the unreached organization is removed', async () => {
        const mocks = oneOrg();
        const lock = trackLock(mocks);
        const heldDuring: [string, boolean][] = [];
        mocks.emailClient.sendInviteEmail.mockImplementation(async () => {
            await new Promise((resolve) => {
                setImmediate(resolve);
            });
            heldDuring.push(['email', lock.held]);
            throw new Error('rejected');
        });
        mocks.provisionedOrganizationModel.removeUnclaimed.mockImplementation(
            async () => {
                heldDuring.push(['removal', lock.held]);
                return 'removed';
            },
        );

        await expect(provision(mocks)).rejects.toThrow(
            InviteEmailsNotSentError,
        );

        expect(heldDuring).toEqual([
            ['email', true],
            ['email', true],
            ['removal', true],
        ]);
        expect(lock.held).toBe(false);
    });

    it('keeps the replacement when every invite email fails', async () => {
        const mocks = oneOrg({
            firstOrganization: UNCLAIMED,
            undeliverable: INVITED.adminEmails,
        });
        const warn = vi.spyOn(Logger, 'warn');
        warn.mockClear();

        await expect(
            provision(mocks, OLD_ORGANIZATION_UUID),
        ).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
            replacedOrganizationUuid: OLD_ORGANIZATION_UUID,
            admins: INVITED.adminEmails.map((email) => ({
                email,
                inviteEmailSent: false,
            })),
        });

        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed.mock.calls,
        ).toEqual([[OLD_ORGANIZATION_UUID]]);
        const kept = warn.mock.calls.filter(([message]) =>
            String(message).includes('kept organization org-uuid-2'),
        );
        expect(kept).toHaveLength(1);
        expect(JSON.stringify(kept)).not.toContain('@');
        warn.mockRestore();
    });

    it('can run again after every invite email failed', async () => {
        const mocks = oneOrg();
        mocks.emailClient.sendInviteEmail.mockRejectedValueOnce(
            new Error('rejected'),
        );
        mocks.emailClient.sendInviteEmail.mockRejectedValueOnce(
            new Error('rejected'),
        );

        await expect(provision(mocks)).rejects.toThrow(
            InviteEmailsNotSentError,
        );
        expect(
            mocks.provisionedOrganizationModel.removeUnclaimed,
        ).toHaveBeenCalledTimes(1);
        // A new token: one signed in the same second would read as reused.
        await expect(
            mocks.service.provisionInvitedOrganization(
                await signToken({ issuedSecondsAgo: 1 }),
                INVITED,
            ),
        ).resolves.toMatchObject({ organizationUuid: 'org-uuid-2' });
    });

    it.each([true, false])(
        'is not found without reading the state when off (multi-org: %s)',
        async (allowMultiOrgs) => {
            const mocks = buildService({
                allowMultiOrgs,
                adminEmailDomains: null,
                firstOrganization: { kind: 'claimed' },
            });

            await expect(provision(mocks)).rejects.toThrow(NotFoundError);
            expect(
                mocks.provisionedOrganizationModel.getFirstOrganizationState,
            ).not.toHaveBeenCalled();
        },
    );

    it('ignores the named organization on a multi-organization instance', async () => {
        const mocks = buildService({ firstOrganization: { kind: 'claimed' } });

        await expect(
            provision(mocks, OLD_ORGANIZATION_UUID),
        ).resolves.toMatchObject({
            organizationUuid: 'org-uuid-2',
            replacedOrganizationUuid: null,
        });
        const { getFirstOrganizationState, removeUnclaimed, record } =
            mocks.provisionedOrganizationModel;
        expect(getFirstOrganizationState).not.toHaveBeenCalled();
        expect(removeUnclaimed).not.toHaveBeenCalled();
        expect(
            mocks.provisionedOrganizationModel.withFirstOrganizationLock,
        ).not.toHaveBeenCalled();
        expect(record).toHaveBeenCalledWith('org-uuid-2', SUBJECT);
    });

    it('keeps the owner route closed on a one-organization instance', async () => {
        const mocks = oneOrg();

        await expect(
            mocks.service.provisionOrganization(await signToken(), REQUEST),
        ).rejects.toThrow(
            'This instance does not allow more than one organization',
        );
        expect(mocks.userModel.createUser).not.toHaveBeenCalled();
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
