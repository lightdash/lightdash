import {
    AnyType,
    AuthorizationError,
    CLI_PERSONAL_SESSION_LIFETIME_SECONDS,
    FeatureFlags,
    TOKEN_EXCHANGE_GRANT_TYPE,
} from '@lightdash/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import { grantFixture } from '../auth/agentConnectionGrants/grant.mock';
import { type LightdashConfig } from '../config/parseConfig';
import Logger from '../logging/logger';
import { OAuthService } from '../services/OAuthService/OAuthService';
import { AgentConnectionGrantModel } from './AgentConnectionGrantModel';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { isMobileOAuthClient, OAuth2Model } from './OAuth2Model';
import { type UserModel } from './UserModel';

const lightdashConfig = {
    auth: {
        oauthServer: {
            accessTokenLifetime: 60 * 60,
            refreshTokenLifetime: 60 * 60 * 24 * 14,
            mobileRefreshTokenLifetime: 60 * 60 * 24 * 90,
            refreshTokenRotationGrace: 60,
        },
    },
} as LightdashConfig;

const featureFlagModel = { get: vi.fn<FeatureFlagModel['get']>() };

beforeEach(() => {
    featureFlagModel.get.mockResolvedValue({ enabled: false } as Awaited<
        ReturnType<FeatureFlagModel['get']>
    >);
    getTracker()
        .on.select(/from "users"/)
        .response({ user_uuid: 'user-uuid', is_active: true });
});

const mobileRedirectUri = 'com.lightdash.mobile://oauth/callback';
const cliRedirectUri = 'http://localhost:*/callback';

describe('OAuth2Model.validateRedirectUri', () => {
    const model = new OAuth2Model(
        {} as AnyType,
        lightdashConfig,
        featureFlagModel,
    );
    const client = {
        redirectUris: [
            'http://localhost:8100/callback',
            'http://localhost:*/callback',
            'https://example.com/*',
        ],
    };

    it.each([
        ['http://localhost:53682/callback', true],
        ['http://localhost:80/callback', true],
        ['http://localhost/callback', false],
        ['http://localhost:/callback', false],
        ['http://localhost:53682/other', false],
        ['http://localhost:8080@evil.example/callback', false],
        ['http://user:pass@localhost:8080/callback', false],
        ['http://@localhost:8080/callback', false],
        ['http://localhost:8080\\@evil.example/callback', false],
        ['http:\\\\evil.example/callback', false],
        ['http://localhost.evil.example:8080/callback', false],
        ['http://evil.example:8080/callback', false],
        ['https://localhost:53682/callback', false],
        ['http://localhost:99999/callback', false],
    ])('validates CLI redirect %s as %s', async (candidate, expected) => {
        expect(
            await model.validateRedirectUri(candidate, {
                redirectUris: [cliRedirectUri],
            } as AnyType),
        ).toBe(expected);
    });

    it.each([
        ['https://app.example.com/a/b/c?x=1', true],
        ['https://APP.EXAMPLE.COM/a/b/c?x=1', true],
        ['https://evil.example/a', false],
        ['https://app.example.com.evil.example/a', false],
        ['https://app.example.com@evil.example/a', false],
        ['http://app.example.com/a', false],
    ])('validates wildcard path %s as %s', async (candidate, expected) => {
        expect(
            await model.validateRedirectUri(candidate, {
                redirectUris: ['https://app.example.com/*'],
            } as AnyType),
        ).toBe(expected);
    });

    it.each([
        ['https://app.example.com/callback', true],
        ['https://app.example.com/callback/', false],
        ['https://APP.EXAMPLE.COM/callback', false],
        ['https://app.example.com/Callback', false],
        ['https://app.example.com/callback?x=1', false],
    ])('validates exact redirect %s as %s', async (candidate, expected) => {
        expect(
            await model.validateRedirectUri(candidate, {
                redirectUris: ['https://app.example.com/callback'],
            } as AnyType),
        ).toBe(expected);
    });

    it.each([
        ['https://app.example.com/callback', true],
        ['https://APP-1.Example.com/callback', true],
        ['https://a.b.example.com/callback', false],
        ['https://evil.com/.example.com/callback', false],
        ['https://example.com/callback', false],
        ['https://app.example.com@evil.com/callback', false],
        ['https://app.example.com.evil.com/callback', false],
        ['http://app.example.com/callback', false],
        ['https://app.example.com/other', false],
        ['https://app_1.example.com/callback', false],
        ['https://.example.com/callback', false],
        ['https://app.example.com:8443/callback', false],
        ['https://app.example.com\\@evil.com/callback', false],
    ])('validates wildcard host %s as %s', async (candidate, expected) => {
        expect(
            await model.validateRedirectUri(candidate, {
                redirectUris: ['https://*.example.com/callback'],
            } as AnyType),
        ).toBe(expected);
    });

    it.each([
        ['https://a*.example.com/callback', 'https://ab.example.com/callback'],
        [
            'https://app.*.example.com/callback',
            'https://app.x.example.com/callback',
        ],
        ['https://*example.com/callback', 'https://evilexample.com/callback'],
        ['https://*/callback', 'https://evil.com/callback'],
        ['*://app.example.com/cb', 'https://app.example.com/cb'],
        ['https://*@app.example.com/cb', 'https://user@app.example.com/cb'],
        ['https://app.example.com/cb#*', 'https://app.example.com/cb#value'],
    ])(
        'rejects unsupported wildcard pattern %s',
        async (registered, candidate) => {
            expect(
                await model.validateRedirectUri(candidate, {
                    redirectUris: [registered],
                } as AnyType),
            ).toBe(false);
        },
    );

    it.each([
        'com.lightdash.mobile:/oauth/callback',
        mobileRedirectUri,
        'cursor://anysphere.cursor-retrieval/oauth/callback',
    ])('accepts exact custom scheme redirect %s', async (candidate) => {
        expect(
            await model.validateRedirectUri(candidate, {
                redirectUris: [candidate],
            } as AnyType),
        ).toBe(true);
    });

    it.each([
        'not a URL',
        'http:@localhost/callback',
        'http:////@localhost/callback',
        'http://user:pass@localhost:8080/callback',
        'http://@localhost:8080/callback',
        'http://localhost:8080\\@evil.example/callback',
        'http:\\\\evil.example/callback',
    ])(
        'rejects unsafe candidates even when registered exactly: %s',
        async (candidate) => {
            expect(
                await model.validateRedirectUri(candidate, {
                    redirectUris: [candidate],
                } as AnyType),
            ).toBe(false);
        },
    );

    it('matches query wildcards without treating regex characters as wildcards', async () => {
        const queryClient = {
            redirectUris: ['https://app.example.com/callback?next=*'],
        } as AnyType;
        expect(
            await model.validateRedirectUri(
                'https://app.example.com/callback?next=/a/b',
                queryClient,
            ),
        ).toBe(true);
        expect(
            await model.validateRedirectUri(
                'https://app.example.com/callbackXnext=/a/b',
                queryClient,
            ),
        ).toBe(false);
    });

    it('returns true for exact match', async () => {
        const result = await model.validateRedirectUri(
            'http://localhost:8100/callback',
            client as AnyType,
        );
        expect(result).toBe(true);
    });

    it('returns true for wildcard match', async () => {
        const result = await model.validateRedirectUri(
            'http://localhost:9999/callback',
            client as AnyType,
        );
        expect(result).toBe(true);
    });

    it('returns true for wildcard path match', async () => {
        const result = await model.validateRedirectUri(
            'https://example.com/anything',
            client as AnyType,
        );
        expect(result).toBe(true);
    });

    it('returns false for non-wildcard port uri', async () => {
        const result = await model.validateRedirectUri(
            'https://example.com:8100/anything',
            client as AnyType,
        );
        expect(result).toBe(false);
    });

    it('returns false for non-matching uri', async () => {
        const result = await model.validateRedirectUri(
            'http://malicious.com/callback',
            client as AnyType,
        );
        expect(result).toBe(false);
    });

    it('returns false for partial match', async () => {
        const result = await model.validateRedirectUri(
            'http://localhost:8100/other',
            client as AnyType,
        );
        expect(result).toBe(false);
    });

    it('accepts an exact registered redirect URI with a query', async () => {
        const redirectUri = 'https://client.example/callback?flow=oauth';
        await expect(
            model.validateRedirectUri(redirectUri, {
                id: 'client',
                grants: ['authorization_code'],
                redirectUris: [redirectUri],
            }),
        ).resolves.toBe(true);
    });

    it.each([
        ['host', 'https://other.example/callback?flow=oauth'],
        ['path', 'https://client.example/other?flow=oauth'],
        ['query', 'https://client.example/callback?flow=other'],
    ])(
        'rejects a redirect URI with a different %s',
        async (_part, redirectUri) => {
            await expect(
                model.validateRedirectUri(redirectUri, {
                    id: 'client',
                    grants: ['authorization_code'],
                    redirectUris: [
                        'https://client.example/callback?flow=oauth',
                    ],
                }),
            ).resolves.toBe(false);
        },
    );

    it('accepts a loopback port for the seeded CLI redirect pattern', async () => {
        await expect(
            model.validateRedirectUri('http://localhost:53682/callback', {
                id: 'lightdash-cli',
                grants: ['authorization_code'],
                redirectUris: [cliRedirectUri],
            }),
        ).resolves.toBe(true);
    });
});

describe('isMobileOAuthClient', () => {
    it.each([
        [[mobileRedirectUri], true],
        [['COM.LIGHTDASH.MOBILE://oauth/callback'], true],
        [[cliRedirectUri, mobileRedirectUri], true],
        [[cliRedirectUri], false],
        [['https://com.lightdash.mobile/callback'], false],
        [[], false],
    ] as [string[], boolean][])(
        'reads %j as mobile=%s',
        (redirectUris, expected) => {
            expect(isMobileOAuthClient(redirectUris)).toBe(expected);
        },
    );

    it('reads an absent redirect uri list as not mobile', () => {
        expect(isMobileOAuthClient(null)).toBe(false);
        expect(isMobileOAuthClient(undefined)).toBe(false);
    });
});

describe('OAuth2Model refresh token rotation', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(
        database as unknown as Knex,
        lightdashConfig,
        featureFlagModel,
    );
    let tracker: Tracker;

    const refreshTokenRow = (overrides: Record<string, unknown> = {}) => ({
        refresh_token: 'refresh-token',
        expires_at: new Date('2026-12-01T00:00:00.000Z'),
        revoked_at: null,
        scope: ['read'],
        client_id: 'oauth-mobile',
        redirect_uris: [mobileRedirectUri],
        grants: ['authorization_code', 'refresh_token'],
        user_id: 42,
        organization_uuid: 'organization-uuid',
        ...overrides,
    });

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('marks a rotated refresh token revoked instead of deleting it', async () => {
        tracker.on.update('oauth2_refresh_tokens').responseOnce(1);

        const revoked = await model.revokeToken({
            refreshToken: 'refresh-token',
            user: { userId: 42, organizationUuid: 'organization-uuid' },
        } as AnyType);

        expect(revoked).toBe(true);
        expect(tracker.history.delete).toHaveLength(0);
        expect(tracker.history.update[0].sql).toContain(
            'coalesce(revoked_at, now())',
        );
    });

    it('keeps the first revocation timestamp when a client retries', async () => {
        tracker.on.update('oauth2_refresh_tokens').response(1);

        await model.revokeToken({
            refreshToken: 'refresh-token',
            user: { userId: 42, organizationUuid: 'organization-uuid' },
        } as AnyType);
        await model.revokeToken({
            refreshToken: 'refresh-token',
            user: { userId: 42, organizationUuid: 'organization-uuid' },
        } as AnyType);

        expect(tracker.history.update).toHaveLength(2);
        tracker.history.update.forEach((query) => {
            expect(query.sql).toContain('coalesce(revoked_at, now())');
        });
    });

    it.each([true, false])(
        'sets securityStrict to %s on an unbound refresh token',
        async (enabled) => {
            featureFlagModel.get.mockResolvedValue({
                id: FeatureFlags.AgentIdentity,
                enabled,
            });
            tracker.on
                .select('oauth2_refresh_tokens')
                .responseOnce(
                    refreshTokenRow({ agent_connection_grant_uuid: null }),
                );

            await expect(
                model.getRefreshToken('refresh-token'),
            ).resolves.toMatchObject({
                securityStrict: enabled,
            });
        },
    );

    it('accepts a refresh token revoked inside the grace window', async () => {
        tracker.on.select('oauth2_refresh_tokens').responseOnce(
            refreshTokenRow({
                revoked_at: new Date(Date.now() - 10 * 1000),
            }),
        );

        const token = await model.getRefreshToken('refresh-token');

        expect(token).not.toBe(false);
        expect(token && token.refreshToken).toBe('refresh-token');
    });

    it('rejects a refresh token revoked before the grace window', async () => {
        tracker.on.select('oauth2_refresh_tokens').responseOnce(
            refreshTokenRow({
                revoked_at: new Date(Date.now() - 10 * 60 * 1000),
            }),
        );

        const token = await model.getRefreshToken('refresh-token');

        expect(token).toBe(false);
    });

    it('deletes an unbound refresh token outright when a user revokes it', async () => {
        tracker.on.select('oauth2_refresh_tokens').responseOnce(undefined);
        tracker.on.delete('oauth2_refresh_tokens').responseOnce(1);

        const deleted = await model.deleteRefreshToken('refresh-token');

        expect(deleted).toBe(true);
        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete[0].bindings).toContain('refresh-token');
    });

    it('deletes an unbound access token outright when a user revokes it', async () => {
        tracker.on.update('oauth2_access_tokens').responseOnce(0);
        tracker.on.delete('oauth2_access_tokens').responseOnce(1);

        const deleted = await model.deleteAccessToken('access-token');

        expect(deleted).toBe(true);
        expect(tracker.history.delete[0].bindings).toContain('access-token');
    });

    it('issues no token to a deactivated user', async () => {
        tracker.reset();
        tracker.on.select(/from "users"/).response({ is_active: false });

        await expect(
            model.saveToken(
                {
                    accessToken: 'access-token',
                    accessTokenExpiresAt: new Date('2026-12-01T00:00:00.000Z'),
                    refreshToken: 'new-refresh-token',
                    refreshTokenExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
                    scope: ['read'],
                } as AnyType,
                { id: 'oauth-mobile' } as AnyType,
                {
                    userId: 42,
                    organizationUuid: 'organization-uuid',
                } as AnyType,
            ),
        ).rejects.toBeInstanceOf(OAuth2Server.InvalidGrantError);
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('removes expired and long revoked tokens of the same user on save', async () => {
        tracker.on.insert('oauth2_access_tokens').responseOnce([]);
        tracker.on.insert('oauth2_refresh_tokens').responseOnce([]);
        tracker.on.delete('oauth2_refresh_tokens').responseOnce(2);

        await model.saveToken(
            {
                accessToken: 'access-token',
                accessTokenExpiresAt: new Date('2026-12-01T00:00:00.000Z'),
                refreshToken: 'new-refresh-token',
                refreshTokenExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
                scope: ['read'],
            } as AnyType,
            { id: 'oauth-mobile' } as AnyType,
            {
                userId: 42,
                organizationUuid: 'organization-uuid',
            } as AnyType,
        );

        expect(tracker.history.delete).toHaveLength(1);
        const housekeeping = tracker.history.delete[0];
        expect(housekeeping.sql).toContain('"user_id" = $1');
        expect(housekeeping.sql).toContain('"expires_at" < CURRENT_TIMESTAMP');
        expect(housekeeping.sql).toBe(
            'delete from "oauth2_refresh_tokens" where "user_id" = $1 and ("expires_at" < CURRENT_TIMESTAMP or "revoked_at" < now() - interval \'1 day\')',
        );
        expect(housekeeping.bindings).toEqual([42]);
    });
});

describe('OAuth2Model mobile refresh token lifetime', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(
        database as unknown as Knex,
        lightdashConfig,
        featureFlagModel,
    );
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('gives a mobile client the long refresh token lifetime', async () => {
        tracker.on.select('oauth2_clients').responseOnce({
            client_id: 'oauth-mobile',
            redirect_uris: [mobileRedirectUri],
            grants: ['authorization_code', 'refresh_token'],
        });

        const client = await model.getClient('oauth-mobile');

        expect(client && client.refreshTokenLifetime).toBe(60 * 60 * 24 * 90);
    });

    it('leaves a non-mobile client on the server default', async () => {
        tracker.on.select('oauth2_clients').responseOnce({
            client_id: 'lightdash-cli',
            redirect_uris: [cliRedirectUri],
            grants: ['authorization_code', 'refresh_token'],
        });

        const client = await model.getClient('lightdash-cli');

        expect(client && client.refreshTokenLifetime).toBeUndefined();
    });

    it('reports the mobile lifetime on the refresh token client', async () => {
        tracker.on.select('oauth2_refresh_tokens').responseOnce({
            refresh_token: 'refresh-token',
            expires_at: new Date('2026-12-01T00:00:00.000Z'),
            revoked_at: null,
            scope: ['read'],
            client_id: 'oauth-mobile',
            redirect_uris: [mobileRedirectUri],
            grants: ['authorization_code', 'refresh_token'],
            user_id: 42,
            organization_uuid: 'organization-uuid',
        });

        const token = await model.getRefreshToken('refresh-token');

        expect(token && token.client.refreshTokenLifetime).toBe(
            60 * 60 * 24 * 90,
        );
    });
});

describe('OAuth2Model.getClient token exchange grant', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(
        database as unknown as Knex,
        lightdashConfig,
        featureFlagModel,
    );
    let tracker: Tracker;

    const clientRow = (redirectUris: string[]) => ({
        client_id: 'client-id',
        client_secret: null,
        redirect_uris: redirectUris,
        grants: ['authorization_code', 'refresh_token'],
        scopes: ['read'],
        client_name: 'Client',
    });

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('grants token exchange to a mobile client', async () => {
        tracker.on
            .select('oauth2_clients')
            .responseOnce(clientRow([mobileRedirectUri]));

        const client = await model.getClient('client-id');

        expect(client && client.grants).toEqual([
            'authorization_code',
            'refresh_token',
            TOKEN_EXCHANGE_GRANT_TYPE,
        ]);
    });

    it('does not grant token exchange to a non-mobile client', async () => {
        tracker.on
            .select('oauth2_clients')
            .responseOnce(clientRow([cliRedirectUri]));

        const client = await model.getClient('client-id');

        expect(client && client.grants).toEqual([
            'authorization_code',
            'refresh_token',
        ]);
    });

    it('does not repeat the grant when it is already stored', async () => {
        tracker.on.select('oauth2_clients').responseOnce({
            ...clientRow([mobileRedirectUri]),
            grants: ['refresh_token', TOKEN_EXCHANGE_GRANT_TYPE],
        });

        const client = await model.getClient('client-id');

        expect(client && client.grants).toEqual([
            'refresh_token',
            TOKEN_EXCHANGE_GRANT_TYPE,
        ]);
    });
});

describe('OAuth2Model.validateScope', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(database, lightdashConfig, featureFlagModel);
    const user = { userId: 42, organizationUuid: 'organization-uuid' };
    const client = {
        id: 'client-id',
        grants: ['authorization_code'],
        scopes: ['read'],
        organizationUuid: null,
    };
    const adminClient = {
        ...client,
        organizationUuid: 'client-organization-uuid',
    };
    let tracker: Tracker;
    let warn: ReturnType<typeof vi.spyOn>;

    beforeAll(() => {
        tracker = getTracker();
    });

    beforeEach(() => {
        featureFlagModel.get.mockReset();
        warn = vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);
    });

    afterEach(() => {
        tracker.reset();
        warn.mockRestore();
        expect(featureFlagModel.get).not.toHaveBeenCalled();
    });

    it.each([
        ['unknown', 'a self-registered', client],
        ['unknown', 'an admin-created', adminClient],
        ['write', 'an admin-created', adminClient],
    ])(
        'refuses disallowed %s scope for %s client',
        async (scope, _kind, scopeClient) => {
            await expect(
                model.validateScope(user, scopeClient, [scope]),
            ).resolves.toBe(false);
            expect(warn).toHaveBeenCalledExactlyOnceWith('access_refusal', {
                credential: 'oauth',
                mode: 'enforce',
                clientId: client.id,
                scopes: [scope],
                userUuid: 'user-uuid',
                organizationUuid: 'organization-uuid',
                method: null,
                routeTemplate: null,
                toolName: null,
                action: 'validateScope',
                subjectType: 'OAuthClient',
            });
        },
    );

    it.each([
        [['read'], ['read']],
        [['write'], ['read', 'write']],
        [['mcp:read'], ['mcp:read', 'mcp:write']],
        [['mcp:write'], ['mcp:write']],
        [
            ['read', 'mcp:read'],
            ['read', 'mcp:read', 'write'],
        ],
        [['read', 'write', 'mcp:read', 'mcp:write'], []],
    ])(
        'accepts known subset %j of registered %j for an admin-created client',
        async (scopes, registeredScopes) => {
            await expect(
                model.validateScope(
                    user,
                    { ...adminClient, scopes: registeredScopes },
                    scopes,
                ),
            ).resolves.toEqual(scopes);
            expect(warn).not.toHaveBeenCalled();
        },
    );

    it.each([
        [['read', 'write'], ['read']],
        [['read', 'write', 'mcp:read', 'mcp:write'], ['mcp:read']],
        [
            ['read', 'write', 'mcp:read', 'mcp:write'],
            ['mcp:read', 'mcp:write'],
        ],
        [['write'], []],
    ])(
        'accepts known scopes %j beyond registered %j for a self-registered client',
        async (scopes, registeredScopes) => {
            await expect(
                model.validateScope(
                    user,
                    { ...client, scopes: registeredScopes },
                    scopes,
                ),
            ).resolves.toEqual(scopes);
            expect(warn).not.toHaveBeenCalled();
        },
    );

    it.each([
        [['read', 'write'], ['read']],
        [['read', 'write', 'mcp:read', 'mcp:write'], ['mcp:read']],
    ])(
        'refuses scopes %j beyond registered %j for an admin-created client',
        async (scopes, registeredScopes) => {
            await expect(
                model.validateScope(
                    user,
                    { ...adminClient, scopes: registeredScopes },
                    scopes,
                ),
            ).resolves.toBe(false);
        },
    );

    it.each([
        [['read'], client],
        [['read', 'write'], client],
        [['mcp:read', 'mcp:write'], client],
        [['read'], adminClient],
        [['read', 'write', 'mcp:read', 'mcp:write'], adminClient],
    ])(
        'gives an omitted or empty scope the registered scopes %j',
        async (registeredScopes, registeredClient) => {
            const registered = {
                ...registeredClient,
                scopes: registeredScopes,
            };
            await expect(
                model.validateScope(user, registered, []),
            ).resolves.toEqual(registeredScopes);
            await expect(
                model.validateScope(user, registered),
            ).resolves.toEqual(registeredScopes);
            expect(warn).not.toHaveBeenCalled();
        },
    );

    it.each([
        ['self-registered', client],
        ['admin-created', adminClient],
    ])(
        'refuses an omitted or empty scope when the %s client registered none',
        async (_kind, registeredClient) => {
            const unregistered = { ...registeredClient, scopes: [] };
            await expect(
                model.validateScope(user, unregistered, []),
            ).resolves.toBe(false);
            await expect(model.validateScope(user, unregistered)).resolves.toBe(
                false,
            );
            await expect(
                model.validateScope(user, {
                    ...registeredClient,
                    scopes: undefined,
                }),
            ).resolves.toBe(false);
            expect(warn).toHaveBeenCalledWith(
                'access_refusal',
                expect.objectContaining({
                    action: 'validateScope',
                    scopes: [],
                }),
            );
        },
    );

    it.each([
        [['foo'], [], client],
        [['openid', 'profile'], ['read', 'write'], client],
        [['openid', 'profile'], [], client],
        [['foo'], [], adminClient],
        [['openid'], ['read', 'write', 'mcp:read', 'mcp:write'], adminClient],
    ])(
        'refuses only unknown scopes %j without falling back to registered %j',
        async (scopes, registeredScopes, registeredClient) => {
            await expect(
                model.validateScope(
                    user,
                    { ...registeredClient, scopes: registeredScopes },
                    scopes,
                ),
            ).resolves.toBe(false);
        },
    );

    it.each([
        [['openid', 'mcp:read'], [], client, ['mcp:read']],
        [['read', 'foo'], ['read'], client, ['read']],
        [
            ['openid', 'profile', 'offline_access', 'read', 'write'],
            ['mcp:read'],
            client,
            ['read', 'write'],
        ],
        [
            ['openid', 'read'],
            ['read', 'write', 'mcp:read', 'mcp:write'],
            adminClient,
            ['read'],
        ],
        [['email', 'read'], ['read'], adminClient, ['read']],
    ])(
        'drops unknown names from %j for a client registered with %j',
        async (scopes, registeredScopes, registeredClient, expected) => {
            await expect(
                model.validateScope(
                    user,
                    { ...registeredClient, scopes: registeredScopes },
                    scopes,
                ),
            ).resolves.toEqual(expected);
            expect(warn).not.toHaveBeenCalled();
        },
    );

    it('keeps the admin ceiling after dropping unknown names', async () => {
        await expect(
            model.validateScope(user, { ...adminClient, scopes: ['read'] }, [
                'openid',
                'write',
            ]),
        ).resolves.toBe(false);
        expect(warn).toHaveBeenCalledWith(
            'access_refusal',
            expect.objectContaining({ scopes: ['unknown', 'write'] }),
        );
    });

    it('drops unknown registered names when the request has no scope', async () => {
        await expect(
            model.validateScope(user, {
                ...client,
                scopes: ['openid', 'mcp:read'],
            }),
        ).resolves.toEqual(['mcp:read']);
    });

    it('does not accept an unknown scope even when it is registered', async () => {
        await expect(
            model.validateScope(user, { ...client, scopes: ['unknown'] }, [
                'unknown',
            ]),
        ).resolves.toBe(false);
        await expect(
            model.validateScope(user, { ...client, scopes: ['unknown'] }),
        ).resolves.toBe(false);
    });

    it('does not log user or client secrets', async () => {
        const userWithSecret = { ...user, password: 'user-secret' };
        await model.validateScope(
            userWithSecret,
            {
                ...adminClient,
                clientSecret: 'client-secret',
                redirectUris: ['https://example.com/?secret=private'],
            },
            ['write', 'https://example.test/?token=secret'],
        );
        expect(warn).toHaveBeenCalledWith(
            'access_refusal',
            expect.objectContaining({ scopes: ['write', 'unknown'] }),
        );
        const record = JSON.stringify(warn.mock.calls);
        expect(record).not.toContain('https://example.test/?token=secret');
        expect(record).not.toContain('user-secret');
        expect(record).not.toContain('client-secret');
        expect(record).not.toContain('private');
        expect(warn).toHaveBeenCalledWith(
            'access_refusal',
            expect.objectContaining({
                userUuid: 'user-uuid',
                organizationUuid: 'organization-uuid',
            }),
        );
    });

    it('uses a known user UUID without a lookup and logs null when the lookup fails', async () => {
        tracker.reset();
        tracker.on.select(/from "users"/).simulateError('lookup failed');
        await model.validateScope(
            { ...user, userUuid: 'known-user-uuid' } as typeof user,
            client,
            ['unknown'],
        );
        await model.validateScope(user, client, ['unknown']);
        expect(warn).toHaveBeenNthCalledWith(
            1,
            'access_refusal',
            expect.objectContaining({ userUuid: 'known-user-uuid' }),
        );
        expect(warn).toHaveBeenNthCalledWith(
            2,
            'access_refusal',
            expect.objectContaining({
                userUuid: null,
                organizationUuid: 'organization-uuid',
            }),
        );
        expect(tracker.history.select).toHaveLength(1);
    });

    it.each(['authorize', 'refresh', 'token_exchange'] as const)(
        'logs %s scopes taken from the client registration',
        async (grant) => {
            const info = vi
                .spyOn(Logger, 'info')
                .mockImplementation(() => Logger);
            await model.recordScopeResolution(
                {
                    ...client,
                    id: 'https://client.example/metadata.json?token=secret',
                },
                user,
                [],
                ['read'],
                grant,
            );
            expect(info).toHaveBeenCalledExactlyOnceWith(
                'oauth_scope_defaulted',
                {
                    clientId: 'https://client.example/metadata.json',
                    resolvedScopes: ['read'],
                    userUuid: 'user-uuid',
                    organizationUuid: 'organization-uuid',
                    grant,
                },
            );
            expect(JSON.stringify(info.mock.calls)).not.toContain('secret');
            info.mockRestore();
        },
    );

    it('logs ignored scope names once, capped in count and length', async () => {
        const info = vi.spyOn(Logger, 'info').mockImplementation(() => Logger);
        const longName = 'x'.repeat(200);
        const ignored = [
            'openid',
            'openid',
            longName,
            ...Array.from({ length: 12 }, (_, index) => `extra-${index}`),
        ];
        await model.recordScopeResolution(
            client,
            user,
            [...ignored, 'mcp:read'],
            ['mcp:read'],
            'authorize',
        );
        expect(info).toHaveBeenCalledExactlyOnceWith('oauth_scope_ignored', {
            clientId: client.id,
            ignoredScopes: [
                'openid',
                'x'.repeat(64),
                ...Array.from({ length: 8 }, (_, index) => `extra-${index}`),
            ],
            resolvedScopes: ['mcp:read'],
            userUuid: 'user-uuid',
            organizationUuid: 'organization-uuid',
            grant: 'authorize',
        });
        expect(JSON.stringify(info.mock.calls)).not.toContain(longName);
        info.mockRestore();
    });

    it('logs registered names it ignores and skips logging when nothing changed', async () => {
        const info = vi.spyOn(Logger, 'info').mockImplementation(() => Logger);
        await model.recordScopeResolution(
            { ...client, scopes: ['openid', 'read'] },
            user,
            [],
            ['read'],
            'refresh',
        );
        expect(info.mock.calls.map(([message]) => message)).toEqual([
            'oauth_scope_defaulted',
            'oauth_scope_ignored',
        ]);
        info.mockClear();
        tracker.resetHistory();
        await model.recordScopeResolution(
            client,
            user,
            ['read'],
            ['read'],
            'refresh',
        );
        expect(info).not.toHaveBeenCalled();
        expect(tracker.history.select).toHaveLength(0);
        info.mockRestore();
    });

    it.each([null, 'client-organization-uuid'])(
        'exposes the registered scopes and client organization %s for grant validation',
        async (organizationUuid) => {
            tracker.on.select('oauth2_clients').responseOnce({
                client_id: client.id,
                redirect_uris: [],
                grants: client.grants,
                scopes: client.scopes,
                organization_uuid: organizationUuid,
            });
            await expect(model.getClient(client.id)).resolves.toMatchObject({
                scopes: client.scopes,
                organizationUuid,
            });
        },
    );
});

describe('OAuth2Model client organization', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(database, lightdashConfig, featureFlagModel);
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('reads the client organization, not the token organization, for a refresh token', async () => {
        tracker.on.select('oauth2_refresh_tokens').responseOnce({
            refresh_token: 'refresh',
            expires_at: new Date(Date.now() + 60000),
            scope: ['read'],
            client_id: 'client-id',
            redirect_uris: [],
            grants: ['refresh_token'],
            scopes: ['mcp:read'],
            client_organization_uuid: null,
            organization_uuid: 'organization-uuid',
            user_id: 42,
            session_expires_at: new Date(Date.now() + 60000),
        });
        await expect(model.getRefreshToken('refresh')).resolves.toMatchObject({
            client: { scopes: ['mcp:read'], organizationUuid: null },
            user: { organizationUuid: 'organization-uuid' },
        });
        expect(tracker.history.select[0].sql).toContain(
            '"oauth2_clients"."organization_uuid" as "client_organization_uuid"',
        );
    });
});

describe('OAuth2Model resource storage', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(database, lightdashConfig, featureFlagModel);
    afterEach(() => getTracker().reset());

    it.each([null, 'https://server.example/api/v1/mcp'])(
        'persists resource %s on codes and both tokens',
        async (resource) => {
            const tracker = getTracker();
            tracker.on.insert('oauth2_authorization_codes').response([]);
            tracker.on.insert('oauth2_access_tokens').response([]);
            tracker.on.insert('oauth2_refresh_tokens').response([]);
            tracker.on.delete('oauth2_refresh_tokens').response(0);
            const client = { id: 'client', grants: ['authorization_code'] };
            const user = { userId: 42, organizationUuid: 'org' };
            const code = await model.saveAuthorizationCode(
                {
                    authorizationCode: 'code',
                    expiresAt: new Date(),
                    redirectUri: 'https://client.example',
                    resource,
                },
                client,
                user,
            );
            expect(code.resource).toBe(resource);
            await model.saveToken(
                {
                    accessToken: 'access',
                    refreshToken: 'refresh',
                    client,
                    user,
                    resource,
                },
                client,
                user,
            );
            expect(tracker.history.insert).toHaveLength(3);
            tracker.history.insert.forEach((query) => {
                expect(query.sql).toContain('"resource"');
                expect(query.bindings).toContain(resource);
                if (!query.sql.includes('authorization_codes')) {
                    expect(query.sql).toContain('"family_uuid"');
                    expect(query.bindings).toContain(null);
                }
            });
        },
    );

    it.each([null, 'https://server.example/api/v1/mcp'])(
        'returns stored resource %s from all credential lookups',
        async (resource) => {
            const tracker = getTracker();
            const row = {
                authorization_code: 'code',
                access_token: 'access',
                refresh_token: 'refresh',
                expires_at: new Date(Date.now() + 60000),
                revoked_at: null,
                redirect_uri: 'https://client.example',
                client_id: 'client',
                user_id: 42,
                organization_uuid: 'org',
                resource,
                family_uuid: null,
            };
            tracker.on.select('oauth2_authorization_codes').response(row);
            tracker.on.select('oauth2_access_tokens').response(row);
            tracker.on.select('oauth2_refresh_tokens').response(row);
            expect(await model.getAuthorizationCode('code')).toMatchObject({
                resource,
            });
            expect(await model.getAccessToken('access')).toMatchObject({
                resource,
            });
            expect(await model.getRefreshToken('refresh')).toMatchObject({
                resource,
            });
        },
    );
});

describe('OAuth2Model strict refresh rotation', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const flags = {
        get: vi.fn(
            async ({
                featureFlagId,
            }: Parameters<FeatureFlagModel['get']>[0]) => ({
                id: featureFlagId,
                enabled: true,
            }),
        ),
    };
    const model = new OAuth2Model(database, lightdashConfig, flags);
    const user = { userId: 42, organizationUuid: 'org' };
    const client = { id: 'client', grants: ['refresh_token'] };
    const familyUuid = '11111111-1111-4111-8111-111111111111';
    const parent = {
        accessToken: '',
        refreshToken: 'secret-parent-token',
        familyUuid,
        client,
        user,
    };
    beforeEach(() => {
        const tracker = getTracker();
        tracker.on
            .select(/from "users"/)
            .response({ user_uuid: 'user-uuid', is_active: true });
        tracker.on.select('pg_advisory_xact_lock').response([]);
        vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);
    });
    afterEach(() => {
        getTracker().reset();
        vi.restoreAllMocks();
    });
    it('consumes a strict parent only when it is not revoked', async () => {
        const tracker = getTracker();
        tracker.on.update('oauth2_refresh_tokens').responseOnce(1);
        await expect(model.revokeToken(parent)).resolves.toBe(true);
        expect(tracker.history.update[0].sql).toContain('"revoked_at" is null');
        expect(tracker.history.update[0].sql).not.toContain('coalesce');
        expect(tracker.history.transactions[0].queries[0].sql).toContain(
            'pg_advisory_xact_lock',
        );
    });
    it.each([
        [3, 3, true],
        [0, 3, true],
        [2, 0, true],
        [0, 0, false],
    ] as const)(
        'revokes an unbound family with %s refresh and %s access rows deleted, returning %s',
        async (deletedRefreshRows, deletedAccessRows, revoked) => {
            const tracker = getTracker();
            tracker.on
                .delete('oauth2_refresh_tokens')
                .responseOnce(deletedRefreshRows);
            tracker.on
                .delete('oauth2_access_tokens')
                .responseOnce(deletedAccessRows);

            await expect(
                model.revokeUnboundRefreshFamily(familyUuid, user.userId),
            ).resolves.toBe(revoked);

            expect(tracker.history.transactions).toHaveLength(1);
            const transaction = tracker.history.transactions[0];
            expect(transaction.state).toBe('committed');
            expect(transaction.queries).toEqual(tracker.history.all);
            expect(
                transaction.queries.map(({ method, sql, bindings }) => ({
                    method,
                    sql,
                    bindings,
                })),
            ).toEqual([
                {
                    method: 'select',
                    sql: "SELECT pg_advisory_xact_lock(hashtext('oauth_refresh_rotation'), $1)",
                    bindings: [user.userId],
                },
                {
                    method: 'delete',
                    sql: 'delete from "oauth2_refresh_tokens" where "family_uuid" = $1 and "agent_connection_grant_uuid" is null',
                    bindings: [familyUuid],
                },
                {
                    method: 'delete',
                    sql: 'delete from "oauth2_access_tokens" where "family_uuid" = $1 and "agent_connection_grant_uuid" is null',
                    bindings: [familyUuid],
                },
            ]);
            expect(JSON.stringify(transaction.queries)).not.toContain(
                parent.refreshToken,
            );
            expect(Logger.warn).not.toHaveBeenCalled();
        },
    );
    it('commits family revocation when atomic consumption loses the race', async () => {
        const tracker = getTracker();
        tracker.on.update('oauth2_refresh_tokens').responseOnce(0);
        tracker.on
            .select('oauth2_refresh_tokens')
            .responseOnce({ family_uuid: familyUuid });
        tracker.on.update('oauth2_refresh_tokens').responseOnce(2);
        tracker.on.delete('oauth2_access_tokens').responseOnce(2);
        await expect(model.revokeToken(parent)).resolves.toBe(false);
        expect(tracker.history.update[1].sql).toContain(
            'coalesce(revoked_at, now())',
        );
        expect(tracker.history.update[1].bindings).toEqual([familyUuid]);
        expect(tracker.history.delete[0].bindings).toEqual([familyUuid]);
        expect(
            tracker.history.transactions.every(
                (transaction) => transaction.state === 'committed',
            ),
        ).toBe(true);
        expect(Logger.warn).toHaveBeenCalledExactlyOnceWith(
            'oauth_refresh_token_reuse',
            { clientId: client.id, userUuid: null, familyUuid, reason: 'race' },
        );
        expect(JSON.stringify(vi.mocked(Logger.warn).mock.calls)).not.toContain(
            'secret-parent-token',
        );
    });
    it.each([1000, 2 * 86400000])(
        'refuses revoked family tokens after %s ms and commits revocation',
        async (age) => {
            const tracker = getTracker();
            tracker.on.select('oauth2_refresh_tokens').responseOnce({
                refresh_token: parent.refreshToken,
                family_uuid: familyUuid,
                revoked_at: new Date(Date.now() - age),
                expires_at: new Date(Date.now() + 60000),
                client_id: client.id,
                user_id: user.userId,
                organization_uuid: user.organizationUuid,
            });
            tracker.on.update('oauth2_refresh_tokens').response(2);
            tracker.on.delete('oauth2_access_tokens').response(2);
            await expect(
                model.getRefreshToken(parent.refreshToken!),
            ).resolves.toBe(false);
            expect(tracker.history.transactions[0].state).toBe('committed');
            expect(Logger.warn).toHaveBeenCalledExactlyOnceWith(
                'oauth_refresh_token_reuse',
                expect.objectContaining({ reason: 'reused', familyUuid }),
            );
        },
    );
    it('refuses revoked legacy tokens without a family action', async () => {
        const tracker = getTracker();
        tracker.on.select('oauth2_refresh_tokens').responseOnce({
            refresh_token: parent.refreshToken,
            family_uuid: null,
            revoked_at: new Date(),
            client_id: client.id,
            user_id: user.userId,
            organization_uuid: user.organizationUuid,
        });
        await expect(model.getRefreshToken(parent.refreshToken!)).resolves.toBe(
            false,
        );
        expect(tracker.history.update).toHaveLength(0);
        expect(tracker.history.delete).toHaveLength(0);
        expect(Logger.warn).not.toHaveBeenCalled();
    });
    it('rolls back parent consumption when saving the child fails', async () => {
        const tracker = getTracker();
        tracker.on.update('oauth2_refresh_tokens').responseOnce(1);
        tracker.on.insert('oauth2_access_tokens').responseOnce([]);
        tracker.on
            .insert('oauth2_refresh_tokens')
            .simulateErrorOnce('insert failed');
        await expect(
            model.saveToken(
                {
                    accessToken: 'child-access',
                    refreshToken: 'child-refresh',
                    parentRefreshToken: parent.refreshToken,
                    familyUuid,
                    client,
                    user,
                },
                client,
                user,
            ),
        ).rejects.toThrow('insert failed');
        const transaction = tracker.history.transactions[0];
        expect(transaction.state).toBe('rolled back');
        expect(transaction.queries.map((query) => query.method)).toEqual([
            'select',
            'update',
            'insert',
            'insert',
        ]);
        expect(Logger.warn).not.toHaveBeenCalled();
    });
    it('commits race revocation before saveToken throws invalid_grant', async () => {
        const tracker = getTracker();
        tracker.on.update('oauth2_refresh_tokens').responseOnce(0);
        tracker.on
            .select('oauth2_refresh_tokens')
            .responseOnce({ family_uuid: familyUuid });
        tracker.on.update('oauth2_refresh_tokens').responseOnce(2);
        tracker.on.delete('oauth2_access_tokens').responseOnce(2);
        await expect(
            model.saveToken(
                {
                    accessToken: 'child-access',
                    refreshToken: 'child-refresh',
                    parentRefreshToken: parent.refreshToken,
                    familyUuid,
                    client,
                    user,
                },
                client,
                user,
            ),
        ).rejects.toMatchObject({ name: 'invalid_grant' });
        expect(tracker.history.transactions[0].state).toBe('committed');
        expect(tracker.history.insert).toHaveLength(0);
    });
    it('keeps family evidence until every refresh token in the family expires', async () => {
        const tracker = getTracker();
        tracker.on.insert('oauth2_access_tokens').response([]);
        tracker.on.insert('oauth2_refresh_tokens').response([]);
        tracker.on.delete('oauth2_refresh_tokens').response(0);
        await model.saveToken(
            {
                accessToken: 'access',
                refreshToken: 'refresh',
                familyUuid,
                client,
                user,
            },
            client,
            user,
        );
        const housekeeping = tracker.history.delete[0];
        expect(housekeeping.sql).toBe(
            'delete from "oauth2_refresh_tokens" where "user_id" = $1 and (("family_uuid" is null and ("expires_at" < CURRENT_TIMESTAMP or "revoked_at" < now() - interval \'1 day\')) or ("family_uuid" is not null and not exists (select 1 from "oauth2_refresh_tokens" as "live" where "live"."family_uuid" = "oauth2_refresh_tokens"."family_uuid" and "live"."expires_at" >= CURRENT_TIMESTAMP)))',
        );
        expect(housekeeping.bindings).toEqual([user.userId]);
        tracker.history.insert.forEach((query) =>
            expect(query.bindings).toContain(familyUuid),
        );
    });
});

describe('OAuth2Model explicit security methods', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(database, lightdashConfig, featureFlagModel);
    afterEach(() => {
        getTracker().reset();
        vi.restoreAllMocks();
    });

    it('resolves the stored UUID for an OAuth user before checking strict mode', async () => {
        const resolve = vi
            .spyOn(model, 'isSecurityStrict')
            .mockResolvedValue(true);
        await expect(
            model.isSecurityStrictForOAuthUser({
                userId: 42,
                organizationUuid: 'org',
            }),
        ).resolves.toBe(true);
        expect(getTracker().history.select[0].bindings).toEqual([42, 1]);
        expect(resolve).toHaveBeenCalledExactlyOnceWith({
            userUuid: 'user-uuid',
            organizationUuid: 'org',
        });
    });

    it('refuses an OAuth user missing from storage', async () => {
        getTracker().reset();
        getTracker().on.select('users').response([]);
        const resolve = vi.spyOn(model, 'isSecurityStrict');
        await expect(
            model.isSecurityStrictForOAuthUser({
                userId: 42,
                organizationUuid: 'org',
            }),
        ).rejects.toBeInstanceOf(AuthorizationError);
        expect(resolve).not.toHaveBeenCalled();
    });

    it('keeps strict redirect checks separate from legacy wildcard matching', async () => {
        const client = {
            id: 'client',
            grants: ['authorization_code'],
            redirectUris: ['https://example.com/*'],
        };
        await expect(
            model.validateRedirectUriStrict(
                'https://example.com/callback',
                client,
            ),
        ).resolves.toBe(false);
        await expect(
            model.validateRedirectUri('https://example.com/callback', client),
        ).resolves.toBe(true);
    });
});

describe('OAuth2Model.getClient client id metadata documents', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const clientId = 'https://claude.ai/oauth/claude-code-client-metadata';
    const document = {
        clientId,
        clientName: 'Claude Code',
        redirectUris: ['http://localhost/callback'],
        grantTypes: ['authorization_code', 'refresh_token'],
    };
    const resolver = { resolve: vi.fn() };
    const model = new OAuth2Model(
        database as unknown as Knex,
        lightdashConfig,
        featureFlagModel,
        resolver,
    );
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    beforeEach(() => {
        resolver.resolve.mockResolvedValue(document);
        featureFlagModel.get.mockClear();
    });

    afterEach(() => {
        tracker.reset();
        resolver.resolve.mockReset();
    });

    it.each([
        ['an unknown', undefined, false],
        [
            'an approved',
            {
                client_id: clientId,
                client_secret: null,
                redirect_uris: [mobileRedirectUri],
                grants: ['authorization_code', 'refresh_token'],
                scopes: [],
                client_name: 'Claude Code',
            },
            {
                clientId,
                id: clientId,
                scopes: [],
                organizationUuid: null,
                redirectUris: [mobileRedirectUri],
                grants: ['authorization_code', 'refresh_token'],
                refreshTokenLifetime: undefined,
            },
        ],
    ])(
        'only reads the database when looking up %s document client',
        async (_, row, expected) => {
            tracker.on.select('oauth2_clients').responseOnce(row);

            await expect(model.getClient(clientId)).resolves.toEqual(expected);

            expect(resolver.resolve).not.toHaveBeenCalled();
            expect(tracker.history.insert).toHaveLength(0);
        },
    );

    it('refuses an unknown document client at the token endpoint without fetching or saving it', async () => {
        tracker.on.select('oauth2_clients').responseOnce(undefined);
        const server = new OAuth2Server({ model });

        await expect(
            server.token(
                new OAuth2Server.Request({
                    method: 'POST',
                    query: {},
                    headers: {
                        'content-type': 'application/x-www-form-urlencoded',
                        'content-length': '1',
                    },
                    body: {
                        grant_type: 'authorization_code',
                        client_id: clientId,
                        code: 'unknown',
                        code_verifier: 'a'.repeat(43),
                    },
                }),
                new OAuth2Server.Response({}),
            ),
        ).rejects.toThrow('Invalid client: client is invalid');

        expect(resolver.resolve).not.toHaveBeenCalled();
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('refuses a client secret for a document client', async () => {
        await expect(model.getClient(clientId, 'secret')).resolves.toBe(false);
        expect(resolver.resolve).not.toHaveBeenCalled();
        expect(tracker.history.select).toHaveLength(0);
    });

    it('resolves the document for consent without saving it', async () => {
        await expect(model.resolveClient(clientId)).resolves.toEqual({
            clientId,
            clientName: 'Claude Code',
            id: clientId,
            scopes: [],
            organizationUuid: null,
            redirectUris: ['http://localhost/callback'],
            grants: ['authorization_code', 'refresh_token'],
            refreshTokenLifetime: undefined,
        });
        expect(resolver.resolve).toHaveBeenCalledExactlyOnceWith(clientId);
        expect(tracker.history.insert).toHaveLength(0);
        expect(featureFlagModel.get).not.toHaveBeenCalled();
    });

    it('refuses unresolvable documents without touching the database', async () => {
        resolver.resolve.mockResolvedValue(null);
        await expect(model.resolveClient(clientId)).resolves.toBe(false);
        expect(tracker.history.insert).toHaveLength(0);
    });

    it('saves the document client before its authorization code', async () => {
        tracker.on.insert('oauth2_clients').responseOnce([]);
        tracker.on.insert('oauth2_authorization_codes').responseOnce([]);
        const info = vi.spyOn(Logger, 'info').mockImplementation(() => Logger);
        const client = await model.resolveClient(clientId);
        if (!client) throw new Error('Expected a client');

        await model.saveAuthorizationCode(
            {
                authorizationCode: 'code',
                expiresAt: new Date(),
                redirectUri: 'http://localhost/callback',
                resource: null,
            },
            client,
            { userId: 1, organizationUuid: 'org' },
        );

        const [upsert, code] = tracker.history.insert;
        expect(upsert.sql).toContain('on conflict ("client_id") do update');
        expect(upsert.bindings).toContain(clientId);
        expect(upsert.bindings).toContain('Claude Code');
        expect(code.sql).toContain('oauth2_authorization_codes');
        expect(info).toHaveBeenCalledWith('oauth_document_client_saved', {
            clientId,
            userUuid: null,
            organizationUuid: 'org',
        });
        info.mockRestore();
    });

    it('keeps looking up stored clients by id', async () => {
        tracker.on.select('oauth2_clients').responseOnce({
            client_id: 'mcp-stored',
            client_secret: null,
            redirect_uris: [cliRedirectUri],
            grants: ['authorization_code'],
            scopes: [],
            client_name: 'Stored',
        });
        const client = await model.getClient('mcp-stored');
        expect(client && client.id).toBe('mcp-stored');
        expect(resolver.resolve).not.toHaveBeenCalled();
    });
});

describe('OAuth2Model personal CLI sessions', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new OAuth2Model(database, lightdashConfig, featureFlagModel);
    const client = {
        id: 'lightdash-cli',
        grants: ['authorization_code', 'refresh_token'],
    };
    const user = { userId: 42, organizationUuid: 'org' };
    const row = {
        client_id: client.id,
        user_id: user.userId,
        organization_uuid: user.organizationUuid,
        expires_at: new Date(Date.now() + 86400000),
        revoked_at: null,
        scope: ['read', 'write'],
    };
    afterEach(() => {
        getTracker().reset();
        vi.restoreAllMocks();
    });

    it.each([
        ['lightdash-cli', null, true],
        ['other-client', null, false],
        ['lightdash-cli', 'grant', false],
    ] as const)(
        'sets a deadline only for a personal CLI code: %s grant=%s',
        async (clientId, grantUuid, personal) => {
            const tracker = getTracker();
            tracker.on.insert('oauth2_authorization_codes').response([]);
            const now = Date.now();
            vi.spyOn(Date, 'now').mockReturnValue(now);
            const deadline = personal
                ? new Date(now + CLI_PERSONAL_SESSION_LIFETIME_SECONDS * 1000)
                : null;
            const code = await model.saveAuthorizationCode(
                {
                    authorizationCode: 'code',
                    codeChallenge: 'challenge',
                    codeChallengeMethod: 'S256',
                    expiresAt: new Date(now + 60000),
                    redirectUri: 'http://localhost:8100/callback',
                    resource: null,
                    agentConnectionGrantUuid: grantUuid,
                },
                { ...client, id: clientId },
                user,
            );
            expect(code.sessionExpiresAt).toEqual(deadline);
            const query = tracker.history.insert[0];
            const columns = query.sql
                .slice(query.sql.indexOf('(') + 1, query.sql.indexOf(')'))
                .replaceAll('"', '')
                .split(', ');
            expect(
                query.bindings[columns.indexOf('session_expires_at')],
            ).toEqual(deadline);
        },
    );

    it.each([null, new Date(Date.now() + 30000)])(
        'loads the stored session deadline %s from all credentials',
        async (deadline) => {
            const tracker = getTracker();
            const stored = {
                ...row,
                session_expires_at: deadline,
                redirect_uri: 'http://localhost:8100/callback',
            };
            tracker.on.select('oauth2_authorization_codes').response(stored);
            tracker.on.select('oauth2_access_tokens').response(stored);
            tracker.on.select('oauth2_refresh_tokens').response(stored);
            expect(await model.getAuthorizationCode('code')).toMatchObject({
                sessionExpiresAt: deadline,
            });
            expect(await model.getAccessToken('access')).toMatchObject({
                sessionExpiresAt: deadline,
            });
            if (deadline === null)
                await expect(model.getRefreshToken('refresh')).rejects.toThrow(
                    'Session expired. Log in again.',
                );
            else
                expect(await model.getRefreshToken('refresh')).toMatchObject({
                    sessionExpiresAt: deadline,
                    refreshTokenExpiresAt: deadline,
                });
        },
    );

    it.each([null, 30000, 7200000])(
        'clips both token expiries to the persisted deadline %s',
        async (remaining) => {
            const tracker = getTracker();
            tracker.on.insert('oauth2_access_tokens').response([]);
            tracker.on.insert('oauth2_refresh_tokens').response([]);
            tracker.on.delete('oauth2_refresh_tokens').response(0);
            const now = Date.now();
            vi.spyOn(Date, 'now').mockReturnValue(now);
            const deadline = new Date(
                now +
                    (remaining ?? CLI_PERSONAL_SESSION_LIFETIME_SECONDS * 1000),
            );
            const accessExpiry = new Date(now + 3600000);
            const refreshExpiry = new Date(now + 86400000);
            const issued = await model.saveToken(
                {
                    accessToken: 'access',
                    refreshToken: 'refresh',
                    accessTokenExpiresAt: accessExpiry,
                    refreshTokenExpiresAt: refreshExpiry,
                    sessionExpiresAt: remaining === null ? null : deadline,
                    client,
                    user,
                },
                client,
                user,
            );
            expect(issued).toMatchObject({
                sessionExpiresAt: deadline,
                accessTokenExpiresAt: new Date(
                    Math.min(
                        accessExpiry.getTime(),
                        deadline?.getTime() ?? Infinity,
                    ),
                ),
                refreshTokenExpiresAt: new Date(
                    Math.min(
                        refreshExpiry.getTime(),
                        deadline?.getTime() ?? Infinity,
                    ),
                ),
            });
            expect(tracker.history.insert).toHaveLength(2);
            tracker.history.insert.forEach((query) => {
                const columns = query.sql
                    .slice(query.sql.indexOf('(') + 1, query.sql.indexOf(')'))
                    .replaceAll('"', '')
                    .split(', ');
                expect(
                    query.bindings[columns.indexOf('session_expires_at')],
                ).toEqual(deadline);
                expect(query.bindings[columns.indexOf('expires_at')]).toEqual(
                    query.sql.includes('oauth2_access_tokens')
                        ? issued.accessTokenExpiresAt
                        : issued.refreshTokenExpiresAt,
                );
            });
        },
    );

    it.each([0, -1])(
        'refuses an expired session before refresh rotation at offset %s',
        async (offset) => {
            const tracker = getTracker();
            tracker.on.select('oauth2_refresh_tokens').response({
                ...row,
                session_expires_at: new Date(Date.now() + offset),
            });
            await expect(
                model.getRefreshToken('refresh'),
            ).rejects.toMatchObject({
                name: 'invalid_grant',
                message: 'Session expired. Log in again.',
            });
            expect(tracker.history.update).toHaveLength(0);
            expect(tracker.history.delete).toHaveLength(0);
            expect(tracker.history.insert).toHaveLength(0);
        },
    );

    it('refuses access after the session deadline even when the row expiry is later', async () => {
        getTracker()
            .on.select('oauth2_access_tokens')
            .response({ ...row, session_expires_at: new Date(Date.now() - 1) });
        expect(await model.getAccessToken('access')).toBe(false);
    });
    it.each([true, false])(
        'refuses legacy refresh before rotation in strict mode %s',
        async (strict) => {
            const tracker = getTracker();
            vi.spyOn(model, 'isSecurityStrictForOAuthUser').mockResolvedValue(
                strict,
            );
            tracker.on.select('oauth2_refresh_tokens').response({
                ...row,
                agent_connection_grant_uuid: null,
                session_expires_at: null,
                family_uuid: strict
                    ? '11111111-1111-4111-8111-111111111111'
                    : null,
            });
            const service = new OAuthService({
                oauthModel: model,
                lightdashConfig,
                userModel: {} as UserModel,
            });
            vi.spyOn(model, 'getClient').mockResolvedValue(client);
            const revoke = vi.spyOn(model, 'revokeToken');
            const save = vi.spyOn(model, 'saveToken');
            await expect(
                service.token(
                    new OAuth2Server.Request({
                        method: 'POST',
                        headers: {
                            'content-type': 'application/x-www-form-urlencoded',
                            'transfer-encoding': 'chunked',
                        },
                        query: {},
                        body: {
                            grant_type: 'refresh_token',
                            client_id: client.id,
                            refresh_token: 'legacy-refresh',
                        },
                    }),
                    new OAuth2Server.Response({}),
                ),
            ).rejects.toMatchObject({
                name: 'invalid_grant',
                message: 'Session expired. Log in again.',
            });
            expect(revoke).not.toHaveBeenCalled();
            expect(save).not.toHaveBeenCalled();
            expect(tracker.history.insert).toHaveLength(0);
            expect(tracker.history.update).toHaveLength(0);
            expect(tracker.history.delete).toHaveLength(0);
        },
    );

    it('persists grant-bound CLI tokens without a personal session deadline', async () => {
        const tracker = getTracker();
        const grant = { ...grantFixture(), clientId: client.id };
        tracker.reset();
        tracker.on.select('users').response({
            user_uuid: grant.subjectUserUuid,
            is_active: true,
            organization_uuid: grant.organizationUuid,
        });
        featureFlagModel.get.mockResolvedValue({ enabled: true } as Awaited<
            ReturnType<FeatureFlagModel['get']>
        >);
        vi.spyOn(
            AgentConnectionGrantModel.prototype,
            'findActive',
        ).mockResolvedValue(grant);
        vi.spyOn(
            AgentConnectionGrantModel.prototype,
            'bindRefreshFamily',
        ).mockResolvedValue(undefined);
        tracker.on.insert('oauth2_access_tokens').response([]);
        tracker.on.insert('oauth2_refresh_tokens').response([]);
        tracker.on.delete('oauth2_refresh_tokens').response(0);
        const issued = await model.saveToken(
            {
                accessToken: 'bound-access',
                refreshToken: 'bound-refresh',
                accessTokenExpiresAt: new Date(Date.now() + 3600000),
                refreshTokenExpiresAt: new Date(Date.now() + 86400000),
                agentConnectionGrantUuid: grant.grantUuid,
                resource: grant.resource,
                familyUuid: grant.refreshFamilyUuid,
                sessionExpiresAt: null,
                client,
                user,
            },
            client,
            user,
        );
        expect(issued.sessionExpiresAt).toBeNull();
        expect(tracker.history.insert).toHaveLength(2);
        for (const query of tracker.history.insert) {
            const columns = query.sql
                .match(/\(([^)]+)\) values/)![1]
                .replaceAll('"', '')
                .split(', ');
            expect(
                query.bindings[columns.indexOf('session_expires_at')],
            ).toBeNull();
        }
    });
});
