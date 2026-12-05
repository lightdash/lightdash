import {
    ApiConnectorType,
    MissingConfigError,
    ParameterError,
    WarehouseConnectionError,
    type ExternalConnection,
} from '@lightdash/common';
import { createHash } from 'node:crypto';
import { buildAccount } from '../../../auth/account/account.mock';
import { runLiveRequest } from '../../../services/QuerySourceService/live/query/run';
import * as secureFetchModule from '../../../utils/secureFetch/secureFetch';
import { ExternalConnectionService } from '../ExternalConnectionService/ExternalConnectionService';
import { OAuthAuthorizationCodeTokenClient } from '../ExternalConnectionService/OAuthAuthorizationCodeTokenClient';
import {
    LiveSourceService,
    parseLiveSourceReturnTo,
} from './LiveSourceService';

// No integration declares a flag yet, so the tests declare PostHog's.
vi.mock('@lightdash/common', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/common')>()),
    getLiveSourceFeatureFlag: () => 'live-source-posthog',
}));

vi.mock('../../../utils/secureFetch/secureFetch', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('../../../utils/secureFetch/secureFetch')
        >();
    return { ...actual, secureFetch: vi.fn() };
});

const mockSecureFetch = vi.mocked(secureFetchModule.secureFetch);
const SITE_URL = 'https://lightdash.example.com';
const TOKEN_URL = 'https://us.posthog.com/oauth/token/';
const HOUR = 3_600_000;

const jsonResponse = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    headers: {},
    bodyText: JSON.stringify(body),
});

const queryResponse = jsonResponse(200, {
    columns: ['a'],
    types: [['a', 'UInt8']],
    results: [[1]],
    error: null,
});

const signedInConnection = (
    overrides: Partial<ExternalConnection> = {},
): ExternalConnection =>
    ({
        externalConnectionUuid: 'conn-1',
        projectUuid: 'proj-1',
        organizationUuid: 'org-1',
        name: 'PostHog',
        slug: 'posthog',
        type: 'oauth_authorization_code',
        origin: 'https://us.posthog.com',
        instructions: null,
        allowedPathPrefixes: ['/api/projects/7/query/'],
        allowedMethods: ['POST'],
        allowedContentTypes: ['application/json'],
        responseMaxBytes: 25 * 1024 * 1024,
        requestMaxBytes: 262_144,
        timeoutMs: 45_000,
        rateLimitPerMinute: null,
        apiKeyName: null,
        apiKeyLocation: null,
        oauthScopes: null,
        oauthTokenUrl: TOKEN_URL,
        oauthClientId: 'client-1',
        oauthClientAuthMethod: null,
        customHeaders: null,
        kind: 'live_source',
        apiSource: { connector: ApiConnectorType.POSTHOG, projectId: '7' },
        hasSecret: true,
        createdByUserUuid: 'user-1',
        updatedByUserUuid: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
    }) as ExternalConnection;

const storedTokens = (accessToken: string, expiresAt: number | null) =>
    JSON.stringify({ accessToken, refreshToken: 'phr_1', expiresAt });

const account = buildAccount();

const buildService = ({
    clientId = 'client-1',
    secret = storedTokens('pha_fresh', Date.now() + HOUR),
    integrationEnabled = true,
}: {
    clientId?: string | null;
    secret?: string;
    integrationEnabled?: boolean;
} = {}) => {
    let storedSecret: string | null = secret;
    const connection = signedInConnection();
    const externalConnectionModel = {
        findByUuid: vi.fn().mockResolvedValue(connection),
        getProjectOrganizationUuid: vi.fn().mockResolvedValue('org-1'),
        getDecryptedSecret: vi.fn(async () => storedSecret),
        // Never refreshed: the access rules come from the declared explores
        updateSecretLocked: vi.fn(
            async (
                _uuid: string,
                update: (current: string | null) => Promise<string | null>,
            ) => {
                const next = await update(storedSecret);
                if (next !== null) storedSecret = next;
                return storedSecret;
            },
        ),
        create: vi.fn(async () => connection),
        update: vi.fn(async () => connection),
    };
    const liveSourceModel = {
        listHeldLiveSourceNames: vi.fn(async () => new Set<string>()),
        claimLiveSourceName: vi.fn(
            async (_project: string, _uuid: string, names: string[]) =>
                names[0],
        ),
        purgeLiveSourceCache: vi.fn().mockResolvedValue(undefined),
        getLiveSourceFieldState: vi.fn(async () => ({ scan: null })),
        chargeApiSourceRateBuckets: vi.fn().mockResolvedValue({
            charged: true,
            now: new Date(),
            windows: [],
        }),
        refundApiSourceRateBuckets: vi.fn().mockResolvedValue(undefined),
        holdApiSourceRateBuckets: vi.fn().mockResolvedValue(undefined),
        bookApiSourceRateTurn: vi.fn().mockImplementation(async () => ({
            booked: true,
            turnAt: new Date(),
            now: new Date(),
        })),
        tryTakeApiSourceRateSlot: vi.fn().mockResolvedValue(true),
        releaseApiSourceRateSlot: vi.fn().mockResolvedValue(undefined),
        setApiSourceSchema: vi.fn().mockResolvedValue(undefined),
    };
    const fetchToken = vi.fn();
    const serviceArgs = {
        featureFlagModel: {
            get: vi
                .fn()
                .mockResolvedValue({ id: 'flag', enabled: integrationEnabled }),
        },
        userAttributesModel: {
            getAttributeValuesForOrgMember: vi.fn().mockResolvedValue({}),
            find: vi.fn().mockResolvedValue([]),
        },
        projectModel: {
            replaceApiSourceExplores: vi.fn(),
            deleteApiSourceExplores: vi.fn(),
            findExploreNamesTakenByOthers: vi.fn(async () => []),
            getApiSourceExploreNames: vi.fn(async () => []),
        },
        allowedPrivateHostCidrs: {},
        externalConnectionModel,
        liveSourceModel,
        analytics: { track: vi.fn() },
        oauthAuthorizationCodeTokenClient:
            new OAuthAuthorizationCodeTokenClient({
                allowedPrivateHostCidrs: {},
                fetchToken,
            }),
        lightdashConfig: {
            siteUrl: SITE_URL,
            liveSources: {
                posthog: {
                    oauthClientId: clientId ?? undefined,
                    oauthClientSecret: undefined,
                },
                linkedinAds: {
                    oauthClientId: undefined,
                    oauthClientSecret: undefined,
                },
            },
        },
    };
    const service = new LiveSourceService(serviceArgs as never);
    const connectionService = new ExternalConnectionService({
        ...serviceArgs,
        liveSourceService: service,
    } as never);
    vi.spyOn(
        connectionService as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockImplementation(() =>
        (
            service as unknown as { createAuditedAbility: () => unknown }
        ).createAuditedAbility(),
    );

    vi.spyOn(
        service as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockReturnValue({ can: () => true, cannot: () => false });
    return {
        service,
        connectionService,
        externalConnectionModel,
        liveSourceModel,
        fetchToken,
        getStoredSecret: () => storedSecret,
    };
};

const runQuery = async (service: LiveSourceService) => {
    const source = await service.getLiveSource(
        account,
        'proj-1',
        'conn-1',
        60_000,
    );
    return runLiveRequest(source, { query: 'SELECT 1 AS a', limit: 10 });
};

beforeEach(() => {
    mockSecureFetch.mockReset();
    mockSecureFetch.mockResolvedValue(queryResponse);
});

describe('PostHog sign-in', () => {
    it('returns to onboarding only when asked, and to settings for anything else', () => {
        const { service } = buildService();
        const result = { connectionUuid: 'conn-1' };
        expect(
            service.getLiveSourcesUrl(
                'proj-1',
                result,
                parseLiveSourceReturnTo('onboarding'),
            ),
        ).toBe(`${SITE_URL}/onboarding/tools/proj-1?connected=conn-1`);
        expect(
            service.getLiveSourcesUrl(
                'proj-1',
                result,
                parseLiveSourceReturnTo('https://evil.example.com'),
            ),
        ).toBe(
            `${SITE_URL}/projects/proj-1/semantic-layer/kinds/live?connected=conn-1`,
        );
    });

    it('is unavailable until the server has a client ID', async () => {
        const { service } = buildService({ clientId: null });
        await expect(
            service.startPostHogOAuth(account, 'proj-1', {
                region: 'us',
                name: 'PostHog',
                connectionUuid: null,
            }),
        ).rejects.toBeInstanceOf(MissingConfigError);
        expect(service.getPostHogClientMetadata()).toBeNull();
    });

    it('refuses to start sign-in when PostHog is turned off for the organization', async () => {
        const { service } = buildService({ integrationEnabled: false });
        await expect(
            service.startPostHogOAuth(account, 'proj-1', {
                region: 'us',
                name: 'PostHog',
                connectionUuid: null,
            }),
        ).rejects.toThrow(
            'The PostHog integration is turned off for this organization',
        );
    });

    it('asks for one project with read-only query access, bound to a PKCE verifier', async () => {
        const { service } = buildService();
        const { authorizeUrl, state, session } =
            await service.startPostHogOAuth(account, 'proj-1', {
                region: 'eu',
                name: ' Product ',
                connectionUuid: null,
            });

        const url = new URL(authorizeUrl);
        expect(url.origin + url.pathname).toBe(
            'https://eu.posthog.com/oauth/authorize/',
        );
        expect(Object.fromEntries(url.searchParams)).toEqual({
            response_type: 'code',
            client_id: 'client-1',
            redirect_uri: `${SITE_URL}/api/v1/ee/posthog/oauth/callback`,
            scope: 'query:read property_definition:read',
            state,
            code_challenge: createHash('sha256')
                .update(session.codeVerifier)
                .digest('base64url'),
            code_challenge_method: 'S256',
            required_access_level: 'project',
        });
        expect(session).toEqual(
            expect.objectContaining({
                projectUuid: 'proj-1',
                region: 'eu',
                name: 'Product',
                connectionUuid: null,
            }),
        );
    });

    it('creates a signed-in source with the explore prefix the admin typed', async () => {
        const {
            service,
            externalConnectionModel,
            liveSourceModel,
            fetchToken,
        } = buildService();
        fetchToken.mockResolvedValue(
            jsonResponse(200, {
                access_token: 'pha_1',
                refresh_token: 'phr_1',
                expires_in: 36000,
                scoped_teams: [7],
            }),
        );
        const { session } = await service.startPostHogOAuth(account, 'proj-1', {
            region: 'us',
            name: 'PostHog',
            explorePrefix: 'web_events',
            connectionUuid: null,
        });

        await service.completePostHogOAuth(account, session, 'code-1');

        expect(liveSourceModel.claimLiveSourceName.mock.calls[0][2]).toEqual([
            'web_events',
        ]);
    });

    it('creates a signed-in source for the project the user picked', async () => {
        const {
            service,
            externalConnectionModel,
            liveSourceModel,
            fetchToken,
        } = buildService();
        fetchToken.mockResolvedValue(
            jsonResponse(200, {
                access_token: 'pha_1',
                refresh_token: 'phr_1',
                expires_in: 36000,
                scoped_teams: [7],
            }),
        );
        const { session } = await service.startPostHogOAuth(account, 'proj-1', {
            region: 'us',
            name: 'PostHog',
            connectionUuid: null,
        });

        await service.completePostHogOAuth(account, session, 'code-1');

        expect(fetchToken.mock.calls[0][0]).toBe(TOKEN_URL);
        const [, , , config] = externalConnectionModel.create.mock
            .calls[0] as unknown as [string, string, string, never];
        expect(config).toEqual(
            expect.objectContaining({
                type: 'oauth_authorization_code',
                origin: 'https://us.posthog.com',
                apiSource: {
                    connector: ApiConnectorType.POSTHOG,
                    projectId: '7',
                },
                oauthTokenUrl: TOKEN_URL,
                oauthClientId: 'client-1',
                allowedPathPrefixes: [
                    '/api/projects/7/query/',
                    '/api/projects/7/property_definitions/',
                ],
                allowedMethods: ['POST', 'GET'],
            }),
        );
        expect(JSON.parse((config as { secret: string }).secret)).toEqual(
            expect.objectContaining({
                accessToken: 'pha_1',
                refreshToken: 'phr_1',
            }),
        );
    });

    it('refuses a grant that covers more than one project', async () => {
        const { service, fetchToken } = buildService();
        fetchToken.mockResolvedValue(
            jsonResponse(200, { access_token: 'pha_1', scoped_teams: [7, 8] }),
        );
        const { session } = await service.startPostHogOAuth(account, 'proj-1', {
            region: 'us',
            name: 'PostHog',
            connectionUuid: null,
        });
        await expect(
            service.completePostHogOAuth(account, session, 'code-1'),
        ).rejects.toBeInstanceOf(ParameterError);
    });

    describe('reconnecting a source that reads project 7 in the US region', () => {
        const reconnect = async (
            region: 'us' | 'eu',
            scopedTeams: number[],
        ) => {
            const built = buildService();
            built.fetchToken.mockResolvedValue(
                jsonResponse(200, {
                    access_token: 'pha_2',
                    refresh_token: 'phr_2',
                    expires_in: 36000,
                    scoped_teams: scopedTeams,
                }),
            );
            const { session } = await built.service.startPostHogOAuth(
                account,
                'proj-1',
                { region: 'us', name: 'PostHog', connectionUuid: 'conn-1' },
            );
            return {
                ...built,
                complete: () =>
                    built.service.completePostHogOAuth(
                        account,
                        { ...session, region },
                        'code-1',
                    ),
            };
        };

        it('refreshes the sign-in when the same project is granted', async () => {
            const { complete, externalConnectionModel, liveSourceModel } =
                await reconnect('us', [7]);

            await complete();

            expect(externalConnectionModel.create).not.toHaveBeenCalled();
            const [uuid, , config] = externalConnectionModel.update.mock
                .calls[0] as unknown as [string, number, never];
            expect(uuid).toBe('conn-1');
            expect(config).toEqual(
                expect.objectContaining({
                    origin: 'https://us.posthog.com',
                    apiSource: {
                        connector: ApiConnectorType.POSTHOG,
                        projectId: '7',
                    },
                }),
            );
            expect(JSON.parse((config as { secret: string }).secret)).toEqual(
                expect.objectContaining({ accessToken: 'pha_2' }),
            );
            // The new sign-in may read differently from the old one.
            expect(
                liveSourceModel.purgeLiveSourceCache,
            ).toHaveBeenCalledExactlyOnceWith('conn-1', expect.any(Date));
        });

        it('refuses a grant for another project', async () => {
            const { complete, externalConnectionModel, liveSourceModel } =
                await reconnect('us', [8]);

            const result = complete();
            await expect(result).rejects.toBeInstanceOf(ParameterError);
            await expect(result).rejects.toThrow(
                'Pick project 7 in PostHog to reconnect "PostHog"',
            );
            expect(externalConnectionModel.update).not.toHaveBeenCalled();
        });

        it('refuses a sign-in in the other region', async () => {
            const {
                complete,
                externalConnectionModel,
                liveSourceModel,
                fetchToken,
            } = await reconnect('eu', [7]);

            const result = complete();
            await expect(result).rejects.toBeInstanceOf(ParameterError);
            await expect(result).rejects.toThrow(
                'Pick the US PostHog region to reconnect "PostHog"',
            );
            expect(fetchToken.mock.calls[0][0]).toBe(
                'https://eu.posthog.com/oauth/token/',
            );
            expect(externalConnectionModel.update).not.toHaveBeenCalled();
        });

        it('refuses to start in the other region', async () => {
            const { service } = buildService();
            await expect(
                service.startPostHogOAuth(account, 'proj-1', {
                    region: 'eu',
                    name: 'PostHog',
                    connectionUuid: 'conn-1',
                }),
            ).rejects.toThrow(
                'Pick the US PostHog region to reconnect "PostHog"',
            );
        });
    });

    it('keeps signed-in sources out of the create API', async () => {
        const { service, connectionService } = buildService();
        await expect(
            connectionService.create(account, 'proj-1', {
                name: 'PostHog',
                type: 'oauth_authorization_code',
                origin: 'https://us.posthog.com',
                secret: storedTokens('pha_forged', null),
                apiSource: {
                    connector: ApiConnectorType.POSTHOG,
                    projectId: '7',
                },
                allowedPathPrefixes: [],
                allowedMethods: ['POST'],
                allowedContentTypes: [],
            }),
        ).rejects.toThrow(/by signing in/);
    });
});

describe('querying a signed-in PostHog source', () => {
    it('sends the stored access token while it is fresh', async () => {
        const { service, fetchToken } = buildService();
        await runQuery(service);
        expect(fetchToken).not.toHaveBeenCalled();
        expect(mockSecureFetch.mock.calls[0][1].headers?.Authorization).toBe(
            'Bearer pha_fresh',
        );
    });

    it('refreshes an expired token under the lock and stores the rotated pair', async () => {
        const {
            service,
            fetchToken,
            externalConnectionModel,
            liveSourceModel,
            getStoredSecret,
        } = buildService({ secret: storedTokens('pha_old', Date.now() - 1) });
        fetchToken.mockResolvedValue(
            jsonResponse(200, {
                access_token: 'pha_new',
                refresh_token: 'phr_2',
                expires_in: 36000,
            }),
        );

        await runQuery(service);

        expect(externalConnectionModel.updateSecretLocked).toHaveBeenCalled();
        expect(
            new URLSearchParams(fetchToken.mock.calls[0][1].body).get(
                'refresh_token',
            ),
        ).toBe('phr_1');
        expect(mockSecureFetch.mock.calls[0][1].headers?.Authorization).toBe(
            'Bearer pha_new',
        );
        expect(JSON.parse(getStoredSecret()!)).toEqual(
            expect.objectContaining({
                accessToken: 'pha_new',
                refreshToken: 'phr_2',
            }),
        );
    });

    it('refreshes once and replays when PostHog rejects a token early', async () => {
        const { service, fetchToken } = buildService();
        fetchToken.mockResolvedValue(
            jsonResponse(200, { access_token: 'pha_new', expires_in: 36000 }),
        );
        mockSecureFetch
            .mockResolvedValueOnce(jsonResponse(401, { detail: 'expired' }))
            .mockResolvedValueOnce(queryResponse);

        await runQuery(service);

        expect(fetchToken).toHaveBeenCalledTimes(1);
        expect(mockSecureFetch.mock.calls[1][1].headers?.Authorization).toBe(
            'Bearer pha_new',
        );
    });

    it('asks to reconnect once access is revoked', async () => {
        const { service, fetchToken } = buildService({
            secret: storedTokens('pha_old', Date.now() - 1),
        });
        fetchToken.mockResolvedValue(
            jsonResponse(400, { error: 'invalid_grant' }),
        );

        const query = runQuery(service);
        await expect(query).rejects.toBeInstanceOf(WarehouseConnectionError);
        await expect(query).rejects.toThrow(/Reconnect it in Live sources/);
        expect(mockSecureFetch).not.toHaveBeenCalled();
    });
});
