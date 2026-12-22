import {
    OpenIdIdentityIssuerType,
    OrganizationSsoProvider,
} from '@lightdash/common';
import { Request } from 'express';
import { Issuer, UserinfoResponse } from 'openid-client';

// oktaStrategy reads the lightdashConfig singleton; mock it with a mutable
// `okta` block so each test can toggle the instance-level env config.
const mockOktaEnv = vi.hoisted(
    (): {
        oauth2Issuer: string | undefined;
        oktaDomain: string | undefined;
        oauth2ClientId: string | undefined;
        oauth2ClientSecret: string | undefined;
        authorizationServerId: string | undefined;
        extraScopes: string | undefined;
        callbackPath: string;
        loginPath: string;
    } => ({
        oauth2Issuer: undefined,
        oktaDomain: undefined,
        oauth2ClientId: undefined,
        oauth2ClientSecret: undefined,
        authorizationServerId: undefined,
        extraScopes: undefined,
        callbackPath: '/oauth/redirect/okta',
        loginPath: '/login/okta',
    }),
);

vi.mock('../../../config/lightdashConfig', async () => {
    const { lightdashConfigMock } = await vi.importActual<
        typeof import('../../../config/lightdashConfig.mock')
    >('../../../config/lightdashConfig.mock');
    return {
        lightdashConfig: {
            ...lightdashConfigMock,
            siteUrl: 'https://test.lightdash.cloud',
            auth: { ...lightdashConfigMock.auth, okta: mockOktaEnv },
        },
    };
});

// eslint-disable-next-line import/first
import {
    createOpenIdUserFromUserInfo,
    getOktaConfigFromEnv,
    OpenIDClientOktaStrategy,
    resolveOktaConfig,
} from './oktaStrategy';

const FULL_ENV = {
    oauth2Issuer: 'https://env.okta.com',
    oktaDomain: 'env.okta.com',
    oauth2ClientId: 'env-client',
    oauth2ClientSecret: 'env-secret',
    authorizationServerId: undefined,
    extraScopes: undefined,
};

const setEnv = (partial: Partial<typeof mockOktaEnv>) => {
    Object.assign(mockOktaEnv, {
        oauth2Issuer: undefined,
        oktaDomain: undefined,
        oauth2ClientId: undefined,
        oauth2ClientSecret: undefined,
        authorizationServerId: undefined,
        extraScopes: undefined,
        ...partial,
    });
};

const perOrgMethod = {
    organizationUuid: 'org-1',
    provider: OrganizationSsoProvider.OKTA,
    config: {
        oauth2Issuer: 'https://acme.okta.com',
        oktaDomain: 'acme.okta.com',
        oauth2ClientId: 'acme-client',
        oauth2ClientSecret: 'acme-secret',
        authorizationServerId: 'default',
        extraScopes: null,
    },
    enabled: true,
    overrideEmailDomains: false,
    emailDomains: [],
    allowPassword: true,
};

const makeReq = ({
    loginHint,
    issuer,
    findEnabledMethodForEmail = vi.fn(),
    findEnabledOktaMethodForIssuer = vi.fn(),
}: {
    loginHint?: string;
    issuer?: string;
    findEnabledMethodForEmail?: import('vitest').Mock;
    findEnabledOktaMethodForIssuer?: import('vitest').Mock;
}): Request =>
    ({
        query: {
            ...(loginHint ? { login_hint: loginHint } : {}),
            ...(issuer ? { iss: issuer } : {}),
        },
        services: {
            getOrganizationSsoService: () => ({
                findEnabledMethodForEmail,
                findEnabledOktaMethodForIssuer,
            }),
        },
    }) as unknown as Request;

beforeEach(() => {
    setEnv({});
});

describe('createOpenIdUserFromUserInfo', () => {
    test('accepts Okta profiles with explicitly unverified email claims', () => {
        const fail = vi.fn();

        const openIdUser = createOpenIdUserFromUserInfo(
            {
                sub: 'okta-user-1',
                email: 'user@example.com',
                email_verified: false,
                given_name: 'Test',
                family_name: 'User',
            } as UserinfoResponse,
            'https://example.okta.com',
            OpenIdIdentityIssuerType.OKTA,
            fail,
        );

        expect(openIdUser).toEqual({
            openId: {
                email: 'user@example.com',
                issuer: 'https://example.okta.com',
                subject: 'okta-user-1',
                firstName: 'Test',
                lastName: 'User',
                issuerType: OpenIdIdentityIssuerType.OKTA,
            },
        });
        expect(fail).not.toHaveBeenCalled();
    });
});

describe('getOktaConfigFromEnv', () => {
    test('returns undefined when env config is incomplete', () => {
        setEnv({ ...FULL_ENV, oauth2ClientSecret: undefined });
        expect(getOktaConfigFromEnv()).toBeUndefined();
    });

    test('returns the config when all required env vars are present', () => {
        setEnv(FULL_ENV);
        expect(getOktaConfigFromEnv()).toEqual({
            oauth2Issuer: 'https://env.okta.com',
            oktaDomain: 'env.okta.com',
            oauth2ClientId: 'env-client',
            oauth2ClientSecret: 'env-secret',
            authorizationServerId: null,
            extraScopes: null,
        });
    });
});

describe('resolveOktaConfig', () => {
    test('env-only customer (no per-org match) falls back to env config', async () => {
        setEnv(FULL_ENV);
        const findEnabledMethodForEmail = vi.fn().mockResolvedValue(undefined);
        const req = makeReq({
            loginHint: 'user@env-customer.com',
            findEnabledMethodForEmail,
        });

        const resolved = await resolveOktaConfig(req);
        expect(resolved).toEqual({
            config: {
                oauth2Issuer: 'https://env.okta.com',
                oktaDomain: 'env.okta.com',
                oauth2ClientId: 'env-client',
                oauth2ClientSecret: 'env-secret',
                authorizationServerId: null,
                extraScopes: null,
            },
            organizationUuid: null,
        });
    });

    test('no login hint + env present → env config', async () => {
        setEnv(FULL_ENV);
        const findEnabledMethodForEmail = vi.fn();
        const req = makeReq({ findEnabledMethodForEmail });

        const resolved = await resolveOktaConfig(req);
        expect(resolved?.organizationUuid).toBeNull();
        expect(resolved?.config.oauth2ClientId).toBe('env-client');
        // No email hint → no per-org lookup attempted.
        expect(findEnabledMethodForEmail).not.toHaveBeenCalled();
    });

    test('per-org match takes precedence over env config', async () => {
        setEnv(FULL_ENV);
        const findEnabledMethodForEmail = vi
            .fn()
            .mockResolvedValue(perOrgMethod);
        const findEnabledOktaMethodForIssuer = vi.fn();
        const req = makeReq({
            loginHint: 'user@acme.com',
            issuer: 'https://env.okta.com',
            findEnabledMethodForEmail,
            findEnabledOktaMethodForIssuer,
        });

        const resolved = await resolveOktaConfig(req);
        expect(findEnabledMethodForEmail).toHaveBeenCalledWith(
            'user@acme.com',
            OrganizationSsoProvider.OKTA,
        );
        expect(resolved).toEqual({
            config: perOrgMethod.config,
            organizationUuid: 'org-1',
        });
        expect(findEnabledOktaMethodForIssuer).not.toHaveBeenCalled();
    });

    test('per-org issuer match supports Okta dashboard launch', async () => {
        setEnv({});
        const findEnabledMethodForEmail = vi.fn();
        const findEnabledOktaMethodForIssuer = vi
            .fn()
            .mockResolvedValue(perOrgMethod);
        const req = makeReq({
            issuer: 'https://acme.okta.com',
            findEnabledMethodForEmail,
            findEnabledOktaMethodForIssuer,
        });

        const resolved = await resolveOktaConfig(req);

        expect(findEnabledMethodForEmail).not.toHaveBeenCalled();
        expect(findEnabledOktaMethodForIssuer).toHaveBeenCalledWith(
            'https://acme.okta.com',
        );
        expect(resolved).toEqual({
            config: perOrgMethod.config,
            organizationUuid: 'org-1',
        });
    });

    test('issuer miss falls back to env config', async () => {
        setEnv(FULL_ENV);
        const findEnabledOktaMethodForIssuer = vi
            .fn()
            .mockResolvedValue(undefined);
        const req = makeReq({
            issuer: 'https://unknown.okta.com',
            findEnabledOktaMethodForIssuer,
        });

        const resolved = await resolveOktaConfig(req);

        expect(findEnabledOktaMethodForIssuer).toHaveBeenCalledWith(
            'https://unknown.okta.com',
        );
        expect(resolved?.organizationUuid).toBeNull();
        expect(resolved?.config.oauth2ClientId).toBe('env-client');
    });

    test('no per-org match and no env config → undefined', async () => {
        setEnv({}); // env unset
        const findEnabledMethodForEmail = vi.fn().mockResolvedValue(undefined);
        const req = makeReq({
            loginHint: 'user@nowhere.com',
            findEnabledMethodForEmail,
        });

        expect(await resolveOktaConfig(req)).toBeUndefined();
    });
});

describe('OpenIDClientOktaStrategy callback', () => {
    const pendingLogin = {
        state: 'saved-state',
        codeVerifier: 'saved-verifier',
        returnTo: 'https://test.lightdash.cloud/projects',
        isPopup: true,
    };
    const user = { userUuid: 'user-1' };

    const setup = () => {
        setEnv(FULL_ENV);
        const grant = vi.fn().mockResolvedValue({
            access_token: 'access-token',
            claims: () => ({ iss: 'https://env.okta.com' }),
        });
        const issuer = new Issuer({
            issuer: 'https://env.okta.com',
            authorization_endpoint: 'https://env.okta.com/authorize',
            token_endpoint: 'https://env.okta.com/token',
        });
        // Only the network is faked: the library's own callback checks run.
        Object.assign(issuer.Client.prototype, {
            grant,
            decryptIdToken: vi.fn(),
            validateIdToken: vi.fn(),
            userinfo: vi.fn().mockResolvedValue({
                sub: 'okta-user-1',
                email: 'user@example.com',
            }),
        });
        const discover = vi.spyOn(Issuer, 'discover').mockResolvedValue(issuer);
        const loginWithOpenId = vi.fn().mockResolvedValue(user);

        const callback = async (
            query: Record<string, unknown>,
            session: Record<string, unknown>,
            signedInUser?: typeof user,
        ) => {
            const strategy = Object.assign(new OpenIDClientOktaStrategy(), {
                redirect: vi.fn(),
                fail: vi.fn(),
                error: vi.fn(),
                success: vi.fn(),
            });
            const flash = vi.fn();
            await strategy.authenticate({
                method: 'GET',
                url: `/oauth/redirect/okta?${new URLSearchParams(
                    Object.entries(query).map(([k, v]) => [k, String(v)]),
                )}`,
                query,
                session,
                user: signedInUser,
                flash,
                get: vi.fn(),
                headers: {},
                socket: {},
                services: {
                    getUserService: () => ({ loginWithOpenId }),
                },
            } as unknown as Request);
            return { strategy, flash };
        };
        return { callback, discover, grant, loginWithOpenId };
    };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test.each([
        ['no login is pending', { state: 'old-state' }, {}],
        ['neither side has a state', {}, {}],
        ['the callback has no state', {}, { oauth: pendingLogin }],
        ['both states are empty', { state: '' }, { oauth: { state: '' } }],
        ['states differ', { state: 'other' }, { oauth: pendingLogin }],
        [
            'the state is repeated',
            { state: ['saved-state', 'saved-state'] },
            { oauth: pendingLogin },
        ],
        [
            'the saved state belongs to another flow',
            { state: 'saved-state' },
            { oauth: { state: 'saved-state' } },
        ],
        [
            'a provider error is not for this login',
            { error: 'access_denied', state: 'other' },
            { oauth: pendingLogin },
        ],
    ])(
        'sends the user to login without exchanging the code when %s',
        async (_, query, session) => {
            const { callback, discover, grant, loginWithOpenId } = setup();
            const openIdLinkIntent = { userUuid: 'user-1' };
            const fullSession = { ...session, openIdLinkIntent };
            const before = structuredClone(fullSession);

            for (const signedInUser of [undefined, user]) {
                // eslint-disable-next-line no-await-in-loop
                const { strategy, flash } = await callback(
                    { code: 'code', ...query },
                    fullSession,
                    signedInUser,
                );
                expect(strategy.redirect).toHaveBeenCalledExactlyOnceWith(
                    'https://test.lightdash.cloud/login',
                );
                expect(flash).toHaveBeenCalledWith('error', expect.any(String));
                expect(strategy.fail).not.toHaveBeenCalled();
                expect(strategy.error).not.toHaveBeenCalled();
                expect(strategy.success).not.toHaveBeenCalled();
            }

            expect(discover).not.toHaveBeenCalled();
            expect(grant).not.toHaveBeenCalled();
            expect(loginWithOpenId).not.toHaveBeenCalled();
            expect(fullSession).toEqual(before);
        },
    );

    test('completes a pending login after an unrelated callback, then rejects its replay', async () => {
        const { callback, grant } = setup();
        const session = { oauth: pendingLogin };
        const query = { code: 'code', state: 'saved-state' };

        await callback({ code: 'forged', state: 'other' }, session);
        const login = await callback(query, session);
        expect(login.strategy.error).not.toHaveBeenCalled();
        expect(login.strategy.success).toHaveBeenCalledWith(user);
        expect(grant).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                code: 'code',
                code_verifier: 'saved-verifier',
            }),
            expect.anything(),
        );

        const replay = await callback(query, session, user);
        expect(replay.strategy.redirect).toHaveBeenCalledOnce();
        expect(grant).toHaveBeenCalledOnce();
    });

    test('keeps the access denied message for the pending login', async () => {
        const { callback } = setup();
        const { strategy } = await callback(
            { error: 'access_denied', state: 'saved-state' },
            { oauth: pendingLogin },
        );
        expect(strategy.redirect).not.toHaveBeenCalled();
        expect(strategy.fail).toHaveBeenCalledWith(
            {
                message: expect.stringContaining(
                    'doesn’t currently have access',
                ),
            },
            401,
        );
    });
});
