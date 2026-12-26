// eslint-disable @typescript-eslint/dot-notation
import { Ability } from '@casl/ability';
import {
    AnyType,
    ParameterError,
    type PossibleAbilities,
} from '@lightdash/common';
import OAuth2Server from '@node-oauth/oauth2-server';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { LightdashConfig } from '../../config/parseConfig';
import { OAuth2Model } from '../../models/OAuth2Model';
import { UserModel } from '../../models/UserModel';
import { InvalidClientMetadataError } from './InvalidClientMetadataError';
import { InvalidRedirectUriError } from './InvalidRedirectUriError';
import { OAuthService } from './OAuthService';

const JAVASCRIPT_REDIRECT_URI = ['javascript', 'alert(1)'].join(':');

// Test subclass to expose oauthServer for mocking
class TestOAuthService extends OAuthService {
    public setOAuthServer(server: AnyType) {
        this.oauthServer = server;
    }
}

describe('OAuthService edge cases', () => {
    let oauthService: TestOAuthService;
    let mockUserModel: import('vitest').Mocked<UserModel>;
    let mockOAuthModel: import('vitest').Mocked<OAuth2Model>;
    let mockLightdashConfig: import('vitest').Mocked<LightdashConfig>;

    beforeEach(() => {
        mockUserModel = {
            getSessionUserFromCacheOrDB: vi.fn(),
        } as AnyType;
        mockOAuthModel = {
            createClient: vi.fn().mockResolvedValue({ clientId: 'created' }),
            updateClient: vi.fn().mockResolvedValue({ clientId: 'updated' }),
            getAccessToken: vi.fn(),
            isSecurityStrict: vi.fn().mockResolvedValue(false),
            isSecurityStrictForOAuthUser: vi.fn().mockResolvedValue(false),
            getClient: vi.fn(),
            resolveClient: vi.fn(),
            getRefreshToken: vi.fn(),
            revokeToken: vi.fn(),
            revokeRefreshToken: vi.fn(),
            deleteRefreshToken: vi.fn(),
            revokeUnboundRefreshFamily: vi.fn(),
            deleteAccessToken: vi.fn(),
            validateRedirectUri: vi.fn(),
            validateRedirectUriStrict: vi.fn(),
            findClientName: vi.fn(),
        } as AnyType;
        mockLightdashConfig = {
            siteUrl: 'https://lightdash.com',
            auth: {},
        } as AnyType;
        oauthService = new TestOAuthService({
            userModel: mockUserModel,
            oauthModel: mockOAuthModel,
            lightdashConfig: mockLightdashConfig,
        });
    });

    it('should throw if authorize is called with missing user fields', async () => {
        const request = {} as OAuth2Server.Request;
        const response = {} as OAuth2Server.Response;
        oauthService.setOAuthServer({
            authorize: vi.fn().mockImplementation(() => {
                throw new Error('Missing user fields');
            }),
        } as AnyType);
        await expect(
            oauthService.authorize(request, response, {} as AnyType),
        ).rejects.toThrow('Missing user fields');
    });

    it('should throw if token is called with missing parameters', async () => {
        const request = {} as OAuth2Server.Request;
        const response = {} as OAuth2Server.Response;
        oauthService.setOAuthServer({
            token: vi.fn().mockImplementation(() => {
                throw new Error('Missing parameters');
            }),
        } as AnyType);
        await expect(oauthService.token(request, response)).rejects.toThrow(
            'Missing parameters',
        );
    });

    it('should throw if PKCE code_verifier is missing', async () => {
        // Simulate a PKCE-required flow
        const request = {
            body: { code_challenge: 'abc', code_challenge_method: 'S256' },
        } as AnyType;
        const response = {} as OAuth2Server.Response;
        oauthService.setOAuthServer({
            token: vi.fn().mockImplementation(() => {
                throw new Error('code_verifier is required for PKCE');
            }),
        } as AnyType);
        await expect(oauthService.token(request, response)).rejects.toThrow(
            'code_verifier is required for PKCE',
        );
    });

    it('should throw if PKCE code_verifier does not match code_challenge', async () => {
        // Simulate a PKCE mismatch
        const request = {
            body: {
                code_challenge: 'abc',
                code_challenge_method: 'S256',
                code_verifier: 'wrong',
            },
        } as AnyType;
        const response = {} as OAuth2Server.Response;
        oauthService.setOAuthServer({
            token: vi.fn().mockImplementation(() => {
                throw new Error('Invalid code verifier');
            }),
        } as AnyType);
        await expect(oauthService.token(request, response)).rejects.toThrow(
            'Invalid code verifier',
        );
    });

    it('should throw if redirect_uri is invalid', async () => {
        const request = {
            body: { redirect_uri: 'http://malicious.com/callback' },
        } as AnyType;
        const response = {} as OAuth2Server.Response;
        oauthService.setOAuthServer({
            authorize: vi.fn().mockImplementation(() => {
                throw new Error('Invalid redirect_uri');
            }),
        } as AnyType);
        await expect(
            oauthService.authorize(request, response, {
                user_id: 'u',
                organization_uuid: 'o',
            } as AnyType),
        ).rejects.toThrow('Invalid redirect_uri');
    });

    describe('validateRedirectUri', () => {
        const client: OAuth2Server.Client = {
            id: 'client-id',
            redirectUris: ['https://example.com/callback'],
            grants: ['authorization_code'],
        };

        it('returns false when the client cannot be resolved', async () => {
            vi.mocked(mockOAuthModel.resolveClient).mockResolvedValue(false);

            await expect(
                oauthService.validateRedirectUri(
                    'unknown-client',
                    'https://example.com/callback',
                ),
            ).resolves.toBe(false);
            expect(mockOAuthModel.validateRedirectUri).not.toHaveBeenCalled();
        });

        it('delegates redirect matching to the OAuth model', async () => {
            vi.mocked(mockOAuthModel.resolveClient).mockResolvedValue(client);
            vi.mocked(mockOAuthModel.validateRedirectUri).mockResolvedValue(
                true,
            );

            await expect(
                oauthService.validateRedirectUri(
                    'client-id',
                    'https://example.com/callback',
                ),
            ).resolves.toBe(true);
            expect(mockOAuthModel.validateRedirectUri).toHaveBeenCalledWith(
                'https://example.com/callback',
                client,
            );
        });

        it('matches document client redirects strictly without the flag', async () => {
            const documentClient: OAuth2Server.Client = {
                id: 'https://claude.ai/oauth/client',
                redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
                grants: ['authorization_code'],
            };
            vi.mocked(mockOAuthModel.resolveClient).mockResolvedValue(
                documentClient,
            );
            mockOAuthModel.validateRedirectUriStrict = vi
                .fn()
                .mockResolvedValue(true);

            await expect(
                oauthService.validateRedirectUri(
                    documentClient.id,
                    'https://claude.ai/api/mcp/auth_callback',
                ),
            ).resolves.toBe(true);
            expect(
                mockOAuthModel.validateRedirectUriStrict,
            ).toHaveBeenCalledWith(
                'https://claude.ai/api/mcp/auth_callback',
                documentClient,
            );
            expect(mockOAuthModel.validateRedirectUri).not.toHaveBeenCalled();
            expect(mockOAuthModel.isSecurityStrict).not.toHaveBeenCalled();
        });
    });

    describe('document clients during consent', () => {
        const clientId = 'https://claude.ai/oauth/client';

        it('classifies with the name from the document, not from a stored row', async () => {
            vi.mocked(mockOAuthModel.resolveClient).mockResolvedValue({
                id: clientId,
                clientName: 'Claude Code',
                grants: ['authorization_code'],
            });
            mockOAuthModel.validateRedirectUriStrict.mockResolvedValue(true);
            await expect(
                oauthService.getConsentClientIdentity(
                    clientId,
                    'http://localhost/callback',
                    { userId: 1, organizationUuid: 'organization-uuid' },
                ),
            ).resolves.toEqual({
                type: 'unverifiedHost',
                host: 'claude.ai',
                claimedName: 'Claude Code',
                otherRedirectHost: null,
            });
            expect(mockOAuthModel.findClientName).not.toHaveBeenCalled();
        });

        it('resolves the document when the user approves', async () => {
            const authorize = vi.fn().mockResolvedValue({});
            oauthService.setOAuthServer({ authorize });
            await oauthService.authorize(
                {
                    body: {
                        client_id: clientId,
                        code_challenge: 'challenge',
                        code_challenge_method: 'S256',
                    },
                    query: {},
                } as AnyType,
                {} as OAuth2Server.Response,
                { userId: 1, organizationUuid: 'org' },
            );
            await authorize.mock.calls[0][2].model.getClient(clientId, null);
            expect(mockOAuthModel.resolveClient).toHaveBeenCalledWith(clientId);
            expect(mockOAuthModel.getClient).not.toHaveBeenCalled();
        });
    });

    describe('clients created by another organization', () => {
        const client: OAuth2Server.Client = {
            id: 'oauth-other',
            organizationUuid: 'other-org',
            redirectUris: ['https://example.com/callback'],
            grants: ['authorization_code'],
        };
        const user = { userId: 1, organizationUuid: 'org' };

        beforeEach(() => {
            vi.mocked(mockOAuthModel.resolveClient).mockResolvedValue(client);
            vi.mocked(mockOAuthModel.validateRedirectUri).mockResolvedValue(
                true,
            );
        });

        it('refuses the redirect check for a signed-in user', async () => {
            await expect(
                oauthService.validateRedirectUri(
                    client.id,
                    'https://example.com/callback',
                    user,
                ),
            ).resolves.toBe(false);
            expect(mockOAuthModel.validateRedirectUri).not.toHaveBeenCalled();
        });

        it('refuses to resolve a scope', async () => {
            await expect(
                oauthService.resolveAuthorizationScope(client.id, ['read'], {
                    userUuid: 'user-uuid',
                    organizationUuid: 'org',
                }),
            ).resolves.toBe(false);
        });

        it('hides the client from the approval that issues a code', async () => {
            const authorize = vi.fn().mockResolvedValue({});
            oauthService.setOAuthServer({ authorize });
            await oauthService.authorize(
                { body: { client_id: client.id }, query: {} } as AnyType,
                {} as OAuth2Server.Response,
                user,
            );
            await expect(
                authorize.mock.calls[0][2].model.getClient(client.id, null),
            ).resolves.toBe(false);
        });

        it('still serves the organization that created the client', async () => {
            await expect(
                oauthService.validateRedirectUri(
                    client.id,
                    'https://example.com/callback',
                    { userId: 1, organizationUuid: 'other-org' },
                ),
            ).resolves.toBe(true);
        });
    });

    describe('getAuthorizationResource for document clients', () => {
        const user = { userId: 1, organizationUuid: 'org' };
        const request = (query: Record<string, string>) =>
            ({ body: {}, query }) as unknown as OAuth2Server.Request;

        it('requires PKCE without the strict flag', async () => {
            await expect(
                oauthService.getAuthorizationResource(
                    request({ client_id: 'https://claude.ai/oauth/client' }),
                    user,
                ),
            ).rejects.toThrow('Missing parameter: `code_challenge`');
        });

        it('requires S256 without the strict flag', async () => {
            await expect(
                oauthService.getAuthorizationResource(
                    request({
                        client_id: 'https://claude.ai/oauth/client',
                        code_challenge: 'challenge',
                        code_challenge_method: 'plain',
                    }),
                    user,
                ),
            ).rejects.toThrow('Invalid parameter: `code_challenge_method`');
        });

        it('keeps resource binding a strict-mode concern', async () => {
            await expect(
                oauthService.getAuthorizationResource(
                    request({
                        client_id: 'https://claude.ai/oauth/client',
                        code_challenge: 'challenge',
                        code_challenge_method: 'S256',
                    }),
                    user,
                ),
            ).resolves.toBeNull();
        });

        it('leaves stored clients on the lenient rules', async () => {
            await expect(
                oauthService.getAuthorizationResource(
                    request({ client_id: 'mcp-stored' }),
                    user,
                ),
            ).resolves.toBeNull();
        });
    });

    describe('revokeToken', () => {
        const refreshToken = {
            refreshToken: 'refresh-token',
            refreshTokenExpiresAt: new Date('2026-12-01T00:00:00.000Z'),
            client: { id: 'oauth-mobile', grants: ['refresh_token'] },
            user: { userId: 42, organizationUuid: 'organization-uuid' },
        } as AnyType;

        afterEach(() => {
            expect(
                mockOAuthModel.isSecurityStrictForOAuthUser,
            ).not.toHaveBeenCalled();
        });

        it.each([true, false])(
            'returns the family revoke result %s and only notifies on success',
            async (revoked) => {
                const familyUuid = '11111111-1111-4111-8111-111111111111';
                const onGrantRevoked = vi.fn(async () => undefined);
                const service = new TestOAuthService({
                    userModel: mockUserModel,
                    oauthModel: mockOAuthModel,
                    lightdashConfig: mockLightdashConfig,
                    onGrantRevoked,
                });
                mockOAuthModel.getRefreshToken.mockResolvedValue({
                    ...refreshToken,
                    familyUuid,
                    agentConnectionGrantUuid: null,
                    securityStrict: true,
                });
                mockOAuthModel.revokeUnboundRefreshFamily.mockResolvedValue(
                    revoked,
                );
                mockOAuthModel.deleteRefreshToken.mockResolvedValue(true);

                await expect(
                    service.revokeToken('refresh-token'),
                ).resolves.toBe(revoked);

                expect(
                    mockOAuthModel.revokeUnboundRefreshFamily,
                ).toHaveBeenCalledExactlyOnceWith(familyUuid, 42);
                expect(
                    mockOAuthModel.deleteRefreshToken,
                ).not.toHaveBeenCalled();
                expect(
                    mockOAuthModel.isSecurityStrictForOAuthUser,
                ).not.toHaveBeenCalled();
                if (revoked) {
                    expect(onGrantRevoked).toHaveBeenCalledExactlyOnceWith({
                        userId: 42,
                        clientId: 'oauth-mobile',
                    });
                } else {
                    expect(onGrantRevoked).not.toHaveBeenCalled();
                }
            },
        );

        it.each([false, undefined])(
            'deletes only the refresh token with securityStrict=%s and a family present',
            async (securityStrict) => {
                mockOAuthModel.getRefreshToken.mockResolvedValue({
                    ...refreshToken,
                    familyUuid: '11111111-1111-4111-8111-111111111111',
                    agentConnectionGrantUuid: null,
                    ...(securityStrict === undefined ? {} : { securityStrict }),
                });
                mockOAuthModel.deleteRefreshToken.mockResolvedValue(true);

                await expect(
                    oauthService.revokeToken('refresh-token'),
                ).resolves.toBe(true);

                expect(
                    mockOAuthModel.deleteRefreshToken,
                ).toHaveBeenCalledExactlyOnceWith('refresh-token');
                expect(
                    mockOAuthModel.revokeUnboundRefreshFamily,
                ).not.toHaveBeenCalled();
            },
        );

        it.each([
            { familyUuid: null, agentConnectionGrantUuid: null },
            {
                familyUuid: '11111111-1111-4111-8111-111111111111',
                agentConnectionGrantUuid:
                    '22222222-2222-4222-8222-222222222222',
            },
        ])(
            'skips the strictness check for $familyUuid and grant $agentConnectionGrantUuid',
            async (binding) => {
                mockOAuthModel.getRefreshToken.mockResolvedValue({
                    ...refreshToken,
                    ...binding,
                    securityStrict: true,
                });
                mockOAuthModel.deleteRefreshToken.mockResolvedValue(true);

                await expect(
                    oauthService.revokeToken('refresh-token'),
                ).resolves.toBe(true);

                expect(
                    mockOAuthModel.deleteRefreshToken,
                ).toHaveBeenCalledExactlyOnceWith('refresh-token');
                expect(
                    mockOAuthModel.revokeUnboundRefreshFamily,
                ).not.toHaveBeenCalled();
                expect(
                    mockOAuthModel.isSecurityStrictForOAuthUser,
                ).not.toHaveBeenCalled();
            },
        );

        it('deletes a refresh token outright and never softly revokes it', async () => {
            vi.mocked(mockOAuthModel.getRefreshToken).mockResolvedValue(
                refreshToken,
            );
            vi.mocked(mockOAuthModel.deleteRefreshToken).mockResolvedValue(
                true,
            );

            await expect(
                oauthService.revokeToken('refresh-token'),
            ).resolves.toBe(true);
            expect(mockOAuthModel.deleteRefreshToken).toHaveBeenCalledWith(
                'refresh-token',
            );
            expect(mockOAuthModel.revokeToken).not.toHaveBeenCalled();
        });

        it('tells the listener which grant the user revoked', async () => {
            const onGrantRevoked = vi.fn(async () => undefined);
            const service = new TestOAuthService({
                userModel: mockUserModel,
                oauthModel: mockOAuthModel,
                lightdashConfig: mockLightdashConfig,
                onGrantRevoked,
            });
            vi.mocked(mockOAuthModel.getRefreshToken).mockResolvedValue(
                refreshToken,
            );
            vi.mocked(mockOAuthModel.deleteRefreshToken).mockResolvedValue(
                true,
            );

            await service.revokeToken('refresh-token');

            expect(onGrantRevoked).toHaveBeenCalledWith({
                userId: 42,
                clientId: 'oauth-mobile',
            });
        });

        it('leaves the listener alone when no row was deleted', async () => {
            const onGrantRevoked = vi.fn(async () => undefined);
            const service = new TestOAuthService({
                userModel: mockUserModel,
                oauthModel: mockOAuthModel,
                lightdashConfig: mockLightdashConfig,
                onGrantRevoked,
            });
            vi.mocked(mockOAuthModel.getRefreshToken).mockResolvedValue(
                refreshToken,
            );
            vi.mocked(mockOAuthModel.deleteRefreshToken).mockResolvedValue(
                false,
            );

            await expect(service.revokeToken('refresh-token')).resolves.toBe(
                false,
            );
            expect(onGrantRevoked).not.toHaveBeenCalled();
        });

        it('deletes an access token when the value is not a refresh token', async () => {
            vi.mocked(mockOAuthModel.getRefreshToken).mockResolvedValue(false);
            vi.mocked(mockOAuthModel.deleteAccessToken).mockResolvedValue(true);

            await expect(
                oauthService.revokeToken('access-token'),
            ).resolves.toBe(true);
            expect(mockOAuthModel.deleteAccessToken).toHaveBeenCalledWith(
                'access-token',
            );
        });
    });

    describe('registration redirect policy', () => {
        const account = fromSession(
            {
                ...defaultSessionUser,
                ability: new Ability<PossibleAbilities>([
                    { action: 'manage', subject: 'all' },
                ]),
            },
            'cookie',
        );
        const register = {
            dcr: (redirectUris: string[]) =>
                oauthService.registerClient({
                    clientName: 'Client',
                    redirectUris,
                }),
            'admin-create': (redirectUris: string[]) =>
                oauthService.createAdminClient(account, {
                    clientName: 'Client',
                    redirectUris,
                }),
            'admin-update': (redirectUris: string[]) =>
                oauthService.updateClient(account, 'client', {
                    clientName: 'Client',
                    redirectUris,
                }),
        };

        describe.each(['dcr', 'admin-create', 'admin-update'] as const)(
            '%s',
            (operation) => {
                it('accepts strict native and loopback registration', async () => {
                    mockOAuthModel.isSecurityStrict.mockResolvedValue(true);
                    await expect(
                        register[operation]([
                            'https://app.example.com/cb',
                            'http://localhost:*/callback',
                        ]),
                    ).resolves.toMatchObject({ clientId: expect.any(String) });
                    await expect(
                        register[operation]([
                            'com.lightdash.mobile:/oauth/callback',
                        ]),
                    ).resolves.toMatchObject({ clientId: expect.any(String) });
                });

                describe.each([false, true])('strict=%s', (strict) => {
                    it.each([
                        'http://example.com/cb',
                        'https://app.example.com/*',
                    ])(
                        'checks every redirect and flag identity for %s',
                        async (uri) => {
                            mockOAuthModel.isSecurityStrict.mockResolvedValue(
                                strict,
                            );
                            const result = register[operation]([
                                'https://app.example.com/cb',
                                uri,
                            ]);
                            if (
                                strict ||
                                (operation === 'dcr' && uri.includes('*'))
                            ) {
                                await expect(result).rejects.toThrow(
                                    new ParameterError(
                                        `Invalid redirect URI ${uri}`,
                                    ),
                                );
                                expect(
                                    mockOAuthModel.createClient,
                                ).not.toHaveBeenCalled();
                                expect(
                                    mockOAuthModel.updateClient,
                                ).not.toHaveBeenCalled();
                            } else {
                                await expect(result).resolves.toMatchObject({
                                    clientId: expect.any(String),
                                });
                            }
                            expect(
                                mockOAuthModel.isSecurityStrict,
                            ).toHaveBeenCalledWith(
                                operation === 'dcr'
                                    ? null
                                    : {
                                          userUuid: account.user.id,
                                          organizationUuid:
                                              account.organization
                                                  .organizationUuid,
                                      },
                            );
                        },
                    );
                });
            },
        );

        it('registers every known scope on admin-created clients', async () => {
            await register['admin-create'](['https://app.example.com/cb']);
            expect(mockOAuthModel.createClient).toHaveBeenCalledWith(
                expect.objectContaining({
                    scopes: ['read', 'write', 'mcp:read', 'mcp:write'],
                    organizationUuid: account.organization.organizationUuid,
                }),
            );
        });

        it('keeps the scopes sent with dynamic registration', async () => {
            await oauthService.registerClient({
                clientName: 'Client',
                redirectUris: ['https://app.example.com/cb'],
            });
            await oauthService.registerClient({
                clientName: 'Client',
                redirectUris: ['https://app.example.com/cb'],
                scopes: ['mcp:read'],
            });
            expect(mockOAuthModel.createClient).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({ scopes: undefined }),
            );
            expect(mockOAuthModel.createClient).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({ scopes: ['mcp:read'] }),
            );
        });
    });

    describe('registerClient', () => {
        const register = (
            redirectUris: string[],
            grantTypes?: string[] | null,
        ) =>
            oauthService.registerClient({
                clientName: 'Test client',
                redirectUris,
                grantTypes: grantTypes as string[] | undefined,
            });

        it.each([
            { name: 'no redirect URI', count: 0 },
            { name: 'too many redirect URIs', count: 11 },
        ])('refuses $name', async ({ count }) => {
            const result = register(
                Array.from(
                    { length: count },
                    (_, index) => `https://example.com/cb${index}`,
                ),
            );

            await expect(result).rejects.toThrow(
                new ParameterError(
                    'redirect_uris must list between 1 and 10 URIs',
                ),
            );
            expect(mockOAuthModel.createClient).not.toHaveBeenCalled();
        });

        describe.each([false, true])('strict=%s', (strict) => {
            it.each([
                'https://*.example.com/cb',
                'https://example.com/*',
                'https://app.example.com@evil.example/cb',
                `https://example.com/${'a'.repeat(2048)}`,
            ])('refuses the redirect %s', async (uri) => {
                mockOAuthModel.isSecurityStrict.mockResolvedValue(strict);

                await expect(register([uri])).rejects.toBeInstanceOf(
                    InvalidRedirectUriError,
                );
                expect(mockOAuthModel.createClient).not.toHaveBeenCalled();
            });
        });

        it('refuses the mobile redirect alongside any other redirect', async () => {
            await expect(
                register([
                    'com.lightdash.mobile://oauth/callback',
                    'https://example.com/cb',
                ]),
            ).rejects.toThrow(
                new ParameterError(
                    'A mobile app redirect URI cannot be registered with other redirect URIs',
                ),
            );
            expect(mockOAuthModel.createClient).not.toHaveBeenCalled();
        });

        it('keeps only the grants a self-registered client may hold', async () => {
            await register(
                ['https://example.com/cb'],
                [
                    'authorization_code',
                    'client_credentials',
                    'urn:ietf:params:oauth:grant-type:token-exchange',
                ],
            );

            expect(mockOAuthModel.createClient).toHaveBeenCalledWith(
                expect.objectContaining({
                    grantTypes: ['authorization_code'],
                }),
            );
        });

        it.each([
            { name: 'null', grantTypes: null },
            {
                name: 'no authorization code grant',
                grantTypes: ['refresh_token'],
            },
        ])('refuses grant types with $name', async ({ grantTypes }) => {
            await expect(
                register(['https://example.com/cb'], grantTypes),
            ).rejects.toBeInstanceOf(InvalidClientMetadataError);
            expect(mockOAuthModel.createClient).not.toHaveBeenCalled();
        });

        it.each(['22001', '22P05', '22021', '22P02', '23502'])(
            'maps database data error %s to invalid client metadata',
            async (code) => {
                mockOAuthModel.createClient.mockRejectedValue(
                    Object.assign(new Error('Private database details'), {
                        code,
                    }),
                );

                const result = oauthService.registerClient({
                    clientName: 'Test client',
                    redirectUris: ['https://example.com/callback'],
                });

                await expect(result).rejects.toBeInstanceOf(
                    InvalidClientMetadataError,
                );
                await expect(result).rejects.toBeInstanceOf(ParameterError);
                await expect(result).rejects.toThrow(
                    'Client metadata is invalid',
                );
            },
        );

        it.each([
            Object.assign(new Error('Duplicate client'), { code: '23505' }),
            new Error('Database unavailable'),
        ])(
            'rethrows unexpected storage errors unchanged: %s',
            async (error) => {
                mockOAuthModel.createClient.mockRejectedValue(error);

                await expect(
                    oauthService.registerClient({
                        clientName: 'Test client',
                        redirectUris: ['https://example.com/callback'],
                    }),
                ).rejects.toBe(error);
            },
        );

        it.each([
            ['http://example.com/café', 'http://example.com/caf\\u00e9'],
            [
                'https://example.com/\ncallback',
                'https://example.com/\\u000acallback',
            ],
        ])(
            'escapes non-ASCII redirect descriptions for %j',
            async (uri, escapedUri) => {
                mockOAuthModel.isSecurityStrict.mockResolvedValue(true);

                await expect(
                    oauthService.registerClient({
                        clientName: 'Test client',
                        redirectUris: [uri],
                    }),
                ).rejects.toThrow(`Invalid redirect URI ${escapedUri}`);
            },
        );

        it.each([
            'http://example.com/callback',
            'https://user@example.com/callback',
            'https://example.com/\\callback',
            'unknownscheme://callback',
            'https://example.com/*',
        ])(
            'throws a dedicated redirect error for %s in strict mode',
            async (uri) => {
                mockOAuthModel.isSecurityStrict.mockResolvedValue(true);

                const result = oauthService.registerClient({
                    clientName: 'Test client',
                    redirectUris: ['https://example.com/callback', uri],
                });

                await expect(result).rejects.toBeInstanceOf(
                    InvalidRedirectUriError,
                );
                await expect(result).rejects.toBeInstanceOf(ParameterError);
                await expect(result).rejects.toThrow(
                    `Invalid redirect URI ${uri}`,
                );
                expect(mockOAuthModel.createClient).not.toHaveBeenCalled();
            },
        );

        it('rejects an unsafe redirect URI scheme', async () => {
            await expect(
                oauthService.registerClient({
                    clientName: 'Unsafe client',
                    redirectUris: [JAVASCRIPT_REDIRECT_URI],
                }),
            ).rejects.toThrow(
                `Invalid redirect URI ${JAVASCRIPT_REDIRECT_URI}`,
            );
        });
    });
});
