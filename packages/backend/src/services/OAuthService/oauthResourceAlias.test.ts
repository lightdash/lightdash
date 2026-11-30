import { FeatureFlags } from '@lightdash/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import express, { type Request } from 'express';
import knex from 'knex';
import { getTracker, MockClient } from 'knex-mock-client';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import passport from 'passport';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { allowApiKeyAuthentication } from '../../controllers/authentication/middlewares';
import { authenticateServiceAccount } from '../../ee/authentication';
import { type FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { OAuth2Model } from '../../models/OAuth2Model';
import { type UserModel } from '../../models/UserModel';
import mcpRouter from '../../routers/mcpRouter';
import { OAuthService } from './OAuthService';

vi.mock('passport', () => ({ default: { authenticate: vi.fn() } }));
vi.mock('../../ee/authentication', () => ({
    authenticateServiceAccount: vi.fn(),
}));

const site = 'https://server.example';
const api = site;
const mcp = `${site}/api/v1/mcp`;
const gateway = 'https://gateway.example';
const otherGateway = 'https://other-gateway.example';
const redirectUri = 'https://client.example/callback';
const verifier = 'a'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const client = {
    id: 'client',
    grants: ['authorization_code', 'refresh_token'],
    redirectUris: [redirectUri],
    scopes: ['read', 'mcp:read'],
};
const user = { userId: 42, organizationUuid: 'org' };
const database = knex({ client: MockClient, dialect: 'pg' });
let strict = true;
const flags = { get: vi.fn<FeatureFlagModel['get']>() };
const configWith = (mcpResourceAliases: string[]) => ({
    ...lightdashConfigMock,
    siteUrl: site,
    auth: {
        ...lightdashConfigMock.auth,
        oauthServer: {
            accessTokenLifetime: 3600,
            refreshTokenLifetime: 86400,
            mobileRefreshTokenLifetime: 86400,
            refreshTokenRotationGrace: 0,
            mcpResourceAliases,
        },
    },
});
const model = new OAuth2Model(database, configWith([gateway]), flags);
const serviceWith = (mcpResourceAliases: string[]) =>
    new OAuthService({
        oauthModel: model,
        userModel: {} as UserModel,
        lightdashConfig: configWith(mcpResourceAliases),
    });
const service = serviceWith([gateway]);
const codes = new Map<
    string,
    OAuth2Server.AuthorizationCode & { sessionExpiresAt: Date | null }
>();
const refreshTokens = new Map<string, OAuth2Server.Token>();
const servers: Server[] = [];

const authorize = (
    overrides: Record<string, unknown> = {},
    oauthService = service,
) =>
    oauthService.authorize(
        new OAuth2Server.Request({
            method: 'GET',
            headers: {},
            body: {},
            query: {
                response_type: 'code',
                client_id: client.id,
                redirect_uri: redirectUri,
                scope: 'mcp:read',
                state: 'request-state',
                code_challenge: challenge,
                code_challenge_method: 'S256',
                ...overrides,
            },
        }),
        new OAuth2Server.Response({}),
        user,
    );

const tokenRequest = (body: Record<string, unknown>) =>
    new OAuth2Server.Request({
        method: 'POST',
        headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'transfer-encoding': 'chunked',
        },
        query: {},
        body: { client_id: client.id, ...body },
    });

const exchange = (
    code: string,
    overrides: Record<string, unknown> = {},
    oauthService = service,
) =>
    oauthService.token(
        tokenRequest({
            grant_type: 'authorization_code',
            client_secret: 'client-secret',
            code,
            redirect_uri: redirectUri,
            code_verifier: verifier,
            ...overrides,
        }),
        new OAuth2Server.Response({}),
    );

const refresh = (refreshToken: string, overrides: Record<string, unknown>) =>
    service.token(
        tokenRequest({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            ...overrides,
        }),
        new OAuth2Server.Response({}),
    );

const withResource = (resource: string | undefined) =>
    resource === undefined ? {} : { resource };

const aliasToken = async () => {
    const code = await authorize({ resource: gateway });
    return exchange(code.authorizationCode, { resource: gateway });
};

const storeCode = (
    authorizationCode: string,
    fields: Partial<OAuth2Server.AuthorizationCode>,
) =>
    codes.set(authorizationCode, {
        authorizationCode,
        expiresAt: new Date(Date.now() + 60000),
        sessionExpiresAt: null,
        redirectUri,
        scope: ['mcp:read'],
        codeChallenge: challenge,
        codeChallengeMethod: 'S256',
        client,
        user,
        ...fields,
    });

const storeRefreshToken = (
    refreshToken: string,
    fields: Partial<OAuth2Server.Token>,
) =>
    refreshTokens.set(refreshToken, {
        accessToken: '',
        refreshToken,
        refreshTokenExpiresAt: new Date(Date.now() + 60000),
        scope: ['mcp:read'],
        client,
        user,
        ...fields,
    });

beforeEach(() => {
    strict = true;
    codes.clear();
    refreshTokens.clear();
    flags.get.mockImplementation(async ({ featureFlagId }) => ({
        id: featureFlagId,
        enabled: featureFlagId === FeatureFlags.AgentIdentity && strict,
    }));
    getTracker().on.select('users').response({ user_uuid: 'user' });
    vi.spyOn(model, 'getClient').mockImplementation(async (id) =>
        id === client.id ? client : false,
    );
    vi.spyOn(model, 'saveAuthorizationCode').mockImplementation(
        async (code, savedClient, savedUser) => {
            const saved = {
                ...code,
                sessionExpiresAt: null,
                client: savedClient,
                user: savedUser,
            };
            codes.set(code.authorizationCode, saved);
            return saved;
        },
    );
    vi.spyOn(model, 'getAuthorizationCode').mockImplementation(
        async (code) => codes.get(code) ?? false,
    );
    vi.spyOn(model, 'revokeAuthorizationCode').mockImplementation(
        async (code) => codes.delete(code.authorizationCode),
    );
    vi.spyOn(model, 'getRefreshToken').mockImplementation(
        async (refreshToken) => refreshTokens.get(refreshToken) ?? false,
    );
    vi.spyOn(model, 'revokeToken').mockResolvedValue(true);
    vi.spyOn(model, 'saveToken').mockImplementation(
        async (token, savedClient, savedUser) => {
            const saved = { ...token, client: savedClient, user: savedUser };
            if (token.refreshToken)
                refreshTokens.set(token.refreshToken, saved);
            return saved;
        },
    );
});

afterEach(async () => {
    vi.restoreAllMocks();
    getTracker().reset();
    await Promise.all(
        servers.splice(0).map(
            (server) =>
                new Promise<void>((resolve, reject) => {
                    server.closeAllConnections();
                    server.close((error) =>
                        error ? reject(error) : resolve(),
                    );
                }),
        ),
    );
});

it.each([gateway, `${gateway}/`])(
    'stores the MCP resource for an authorize request to alias %s',
    async (resource) => {
        const code = await authorize({ resource });
        expect(code.resource).toBe(mcp);
        expect(codes.get(code.authorizationCode)?.resource).toBe(mcp);
    },
);

it.each([gateway, undefined, mcp])(
    'issues an MCP token for code exchange resource %s after an alias authorize',
    async (resource) => {
        const code = await authorize({ resource: gateway });
        await expect(
            exchange(code.authorizationCode, withResource(resource)),
        ).resolves.toMatchObject({ resource: mcp });
        expect(model.saveToken).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ resource: mcp }),
            client,
            user,
        );
    },
);

it('rejects a switch to the API resource at code exchange after an alias authorize', async () => {
    const code = await authorize({ resource: gateway });
    await expect(
        exchange(code.authorizationCode, { resource: api }),
    ).rejects.toMatchObject({ name: 'invalid_target', status: 400 });
    expect(model.saveToken).not.toHaveBeenCalled();
});

it.each([gateway, undefined])(
    'keeps the MCP resource when refreshing an alias token with resource %s',
    async (resource) => {
        const issued = await aliasToken();
        await expect(
            refresh(issued.refreshToken!, withResource(resource)),
        ).resolves.toMatchObject({ resource: mcp });
        expect(model.saveToken).toHaveBeenLastCalledWith(
            expect.objectContaining({ resource: mcp }),
            client,
            user,
        );
    },
);

it('rejects a switch to the API resource when refreshing an alias token', async () => {
    const issued = await aliasToken();
    await expect(
        refresh(issued.refreshToken!, { resource: api }),
    ).rejects.toMatchObject({ name: 'invalid_target', status: 400 });
    expect(model.saveToken).toHaveBeenCalledOnce();
});

it('rejects an unlisted gateway at authorize, code exchange and refresh', async () => {
    await expect(authorize({ resource: otherGateway })).rejects.toMatchObject({
        name: 'invalid_target',
        status: 400,
    });
    expect(model.saveAuthorizationCode).not.toHaveBeenCalled();

    const code = await authorize({ resource: gateway });
    await expect(
        exchange(code.authorizationCode, { resource: otherGateway }),
    ).rejects.toMatchObject({ name: 'invalid_target', status: 400 });
    expect(model.saveToken).not.toHaveBeenCalled();

    const issued = await aliasToken();
    await expect(
        refresh(issued.refreshToken!, { resource: otherGateway }),
    ).rejects.toMatchObject({ name: 'invalid_target', status: 400 });
    expect(model.saveToken).toHaveBeenCalledOnce();
});

it('rejects the alias under strict when no aliases are configured', async () => {
    await expect(
        authorize({ resource: gateway }, serviceWith([])),
    ).rejects.toMatchObject({ name: 'invalid_target', status: 400 });
    expect(model.saveAuthorizationCode).not.toHaveBeenCalled();
});

it('ignores the alias resource with the flag off', async () => {
    strict = false;
    const code = await authorize({ resource: gateway });
    expect(code.resource).toBeNull();
    await expect(
        exchange(code.authorizationCode, { resource: gateway }),
    ).resolves.toMatchObject({ resource: null });
    expect(model.saveToken).toHaveBeenCalledWith(
        expect.objectContaining({ resource: null }),
        client,
        user,
    );
});

it('accepts an alias-issued token on MCP and refuses it on REST', async () => {
    const issued = await aliasToken();
    vi.spyOn(model, 'getAccessToken').mockResolvedValue(issued);
    const sessionUser = {
        ...defaultSessionUser,
        userId: user.userId,
        userUuid: 'user',
        organizationUuid: user.organizationUuid,
    };
    const app = express();
    app.use((req, _res, next) => {
        req.isAuthenticated = (() => false) as Request['isAuthenticated'];
        req.services = {
            getOauthService: () => service,
            getUserService: () => ({
                findSessionUser: async () => sessionUser,
            }),
            getFeatureFlagService: () => ({
                get: async ({ featureFlagId }: { featureFlagId: string }) => ({
                    enabled: featureFlagId === FeatureFlags.AgentIdentity,
                }),
            }),
            getAgentPermissionService: () => ({
                loadRequest: vi
                    .fn()
                    .mockResolvedValue({ enforcementMode: 'off' }),
                assertOperationWithRequest: vi.fn(),
            }),
            getMcpService: () => ({
                canAccessMcp: () => {},
                isEnabled: async () => true,
                assertMcpProjectAllowed: async () => {},
            }),
        } as unknown as Request['services'];
        next();
    });
    app.use('/api/v1/mcp', mcpRouter);
    app.get('/api/v1/projects', allowApiKeyAuthentication, (_req, res) =>
        res.sendStatus(200),
    );
    const server = app.listen(0, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const send = (path: string, method: string) =>
        new Promise<number>((resolve, reject) => {
            const request = httpRequest(
                `${base}${path}`,
                {
                    method,
                    headers: {
                        Authorization: `Bearer ${issued.accessToken}`,
                    },
                },
                (response) => {
                    response.resume();
                    response.on('end', () => resolve(response.statusCode ?? 0));
                },
            );
            request.on('error', reject);
            request.end();
        });
    expect(issued.resource).toBe(mcp);
    await expect(send('/api/v1/mcp', 'DELETE')).resolves.toBe(405);
    await expect(send('/api/v1/projects', 'GET')).resolves.toBe(401);
    expect(authenticateServiceAccount).not.toHaveBeenCalled();
    expect(passport.authenticate).not.toHaveBeenCalled();
});

it('passes the canonical MCP resource to saveToken when an agent connection code is exchanged with the alias', async () => {
    strict = false;
    storeCode('agent-code', {
        resource: mcp,
        agentConnectionGrantUuid: 'grant',
        familyUuid: 'family',
    });
    await expect(
        exchange('agent-code', { resource: gateway }),
    ).resolves.toMatchObject({ resource: mcp });
    expect(model.saveToken).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            resource: mcp,
            agentConnectionGrantUuid: 'grant',
        }),
        client,
        user,
    );
});

it('rejects the alias for an API-bound agent connection code before saveToken', async () => {
    strict = false;
    storeCode('agent-code', {
        resource: api,
        agentConnectionGrantUuid: 'grant',
        familyUuid: 'family',
    });
    await expect(
        exchange('agent-code', { resource: gateway }),
    ).rejects.toMatchObject({ name: 'invalid_target', status: 400 });
    expect(model.saveToken).not.toHaveBeenCalled();
});

it.each([
    [mcp, mcp],
    [api, null],
])(
    'checks the alias against an agent connection refresh token bound to %s before saveToken',
    async (resource, expected) => {
        strict = false;
        storeRefreshToken('agent-refresh', {
            resource,
            agentConnectionGrantUuid: 'grant',
            familyUuid: 'family',
        });
        const refreshed = refresh('agent-refresh', { resource: gateway });
        if (expected === null) {
            await expect(refreshed).rejects.toMatchObject({
                name: 'invalid_target',
                status: 400,
            });
            expect(model.saveToken).not.toHaveBeenCalled();
            return;
        }
        await expect(refreshed).resolves.toMatchObject({ resource: expected });
        expect(model.saveToken).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                resource: expected,
                agentConnectionGrantUuid: 'grant',
                familyUuid: 'family',
            }),
            client,
            user,
        );
    },
);
