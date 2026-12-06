import { Ability } from '@casl/ability';
import {
    ApiConnectorType,
    ContentAsCodeType,
    ForbiddenError,
    NotFoundError,
    ParameterError,
    PromotionAction,
    type ExternalConnection,
    type LiveSourceAsCode,
    type PossibleAbilities,
    type RegisteredAccount,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { LiveSourceCoderService } from './LiveSourceCoderService';

const projectUuid = 'project-uuid';
const organizationUuid = 'organization-uuid';

const account = {
    user: { id: 'user-1', userUuid: 'user-1' },
} as unknown as RegisteredAccount;

const liveSourceAbility = new Ability<PossibleAbilities>([
    {
        action: ['view', 'manage'],
        subject: 'ContentAsCode',
        conditions: { projectUuid, organizationUuid },
    },
    {
        action: 'manage',
        subject: 'LiveSource',
        conditions: { projectUuid, organizationUuid },
    },
]);

// Managing data app connections doesn't reach live sources
const externalConnectionOnlyAbility = new Ability<PossibleAbilities>([
    {
        action: ['view', 'manage'],
        subject: 'ContentAsCode',
        conditions: { projectUuid, organizationUuid },
    },
    {
        action: 'manage',
        subject: 'ExternalConnection',
        conditions: { projectUuid, organizationUuid },
    },
]);

const postHogSource: ExternalConnection = {
    externalConnectionUuid: 'conn-uuid-1',
    projectUuid,
    organizationUuid,
    name: 'PostHog EU',
    slug: 'posthog-eu',
    type: 'bearer_token',
    origin: 'https://eu.posthog.com',
    allowBrowserImages: false,
    allowDataAppBuilderLinking: false,
    forwardUserIdentity: false,
    instructions: null,
    allowedPathPrefixes: ['/api/projects/'],
    allowedMethods: ['GET', 'POST'],
    allowedContentTypes: ['application/json'],
    responseMaxBytes: 1048576,
    requestMaxBytes: 262144,
    timeoutMs: 10000,
    rateLimitPerMinute: null,
    apiKeyName: null,
    apiKeyLocation: null,
    oauthScopes: null,
    customHeaders: null,
    kind: 'live_source',
    apiSource: { connector: ApiConnectorType.POSTHOG, projectId: '123' },
    liveSourceName: 'posthog_eu',
    hasSecret: true,
    createdByUserUuid: 'user-1',
    updatedByUserUuid: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const postHogAsCode: LiveSourceAsCode = {
    contentType: ContentAsCodeType.LIVE_SOURCE,
    version: 1,
    slug: 'posthog_eu',
    name: 'PostHog EU',
    integration: ApiConnectorType.POSTHOG,
    origin: 'https://eu.posthog.com',
    authType: 'bearer_token',
    settings: { projectId: '123' },
    aiHint: null,
    tags: null,
    cache: { ttlSeconds: null },
    rateLimits: null,
    access: null,
};

const adminSettings = {
    aiHint: 'Product analytics for the EU app',
    tags: ['product'],
    cache: { ttlSeconds: 600 },
    rateLimits: {
        buckets: { day: 1000 },
        callsPerSecond: null,
        concurrentCalls: 2,
    },
    access: { required: { region: ['eu'] }, any: {} },
};

const configuredPostHogSource: ExternalConnection = {
    ...postHogSource,
    aiHint: adminSettings.aiHint,
    tags: adminSettings.tags,
    cacheTtlSeconds: adminSettings.cache.ttlSeconds,
    adminRateLimits: adminSettings.rateLimits,
    accessRule: adminSettings.access,
};

const buildService = (connections: ExternalConnection[] = [postHogSource]) => {
    const liveSourceService = {
        getProjectOrganizationUuid: vi.fn(async () => organizationUuid),
        listProjectLiveSources: vi.fn(async () => connections),
        update: vi.fn(async () => postHogSource),
        updateLiveSourceCache: vi.fn(async () => postHogSource),
        updateLiveSourceRateLimits: vi.fn(async () => postHogSource),
        updateLiveSourceAccess: vi.fn(async () => ({})),
        createDisconnectedLiveSource: vi.fn(async () => postHogSource),
        getLiveSourceModelFiles: vi.fn(async () => [
            {
                model: 'events',
                exploreName: 'posthog_eu_events',
                yaml: 'type: model\nname: posthog_eu_events\n',
                stored: false,
                lastEdit: null,
                missingUpstream: [],
            },
        ]),
        upsertLiveSourceModelAsCode: vi.fn(async () => ({
            action: PromotionAction.NO_CHANGES,
            warnings: [],
        })),
    };
    const service = new LiveSourceCoderService({
        liveSourceService: liveSourceService as never,
        lightdashConfig: lightdashConfigMock,
        userAttributesModel: {
            find: vi.fn(async () => [{ name: 'region' }]),
        } as never,
    });
    vi.spyOn(
        service as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockReturnValue(liveSourceAbility);
    return { service, liveSourceService };
};

describe('LiveSourceCoderService downloads', () => {
    it('writes integration, name, prefix, origin, auth and settings, never the credential', async () => {
        const { service, liveSourceService } = buildService();

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(liveSourceService.listProjectLiveSources).toHaveBeenCalledWith(
            projectUuid,
            organizationUuid,
        );
        expect(result).toEqual({
            liveSources: [postHogAsCode],
            missingSlugs: [],
            total: 1,
            offset: 1,
        });
    });

    it('names a source built before names were stored by its legacy name', async () => {
        const { service } = buildService([
            { ...postHogSource, liveSourceName: null },
        ]);

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(result.liveSources[0].slug).toBe('posthog_connuuid');
    });

    it("writes the source's admin settings", async () => {
        const { service } = buildService([configuredPostHogSource]);

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(result.liveSources[0]).toEqual({
            ...postHogAsCode,
            ...adminSettings,
        });
    });

    it('writes only the auth type of a signed-in source', async () => {
        const { service } = buildService([
            {
                ...postHogSource,
                type: 'oauth_authorization_code',
                oauthTokenUrl: 'https://eu.posthog.com/oauth/token',
                oauthClientId: 'client-id',
            },
        ]);

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(result.liveSources[0]).toEqual({
            ...postHogAsCode,
            authType: 'oauth_authorization_code',
        });
    });

    it('filters by slug and reports the missing ones', async () => {
        const { service } = buildService();

        const result = await service.downloadLiveSources(account, projectUuid, [
            'posthog_eu',
            'hubspot',
        ]);

        expect(result.liveSources).toEqual([postHogAsCode]);
        expect(result.missingSlugs).toEqual(['hubspot']);
    });

    it('needs manage:LiveSource, not manage:ExternalConnection', async () => {
        const { service } = buildService();
        vi.spyOn(
            service as unknown as { createAuditedAbility: () => unknown },
            'createAuditedAbility',
        ).mockReturnValue(externalConnectionOnlyAbility);

        await expect(
            service.downloadLiveSources(account, projectUuid),
        ).rejects.toThrow(ForbiddenError);
    });
});

describe('LiveSourceCoderService uploads', () => {
    it('creates a missing live source disconnected', async () => {
        const { service, liveSourceService } = buildService([]);

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            postHogAsCode,
        );

        expect(result).toEqual({ action: PromotionAction.CREATE });
        expect(
            liveSourceService.createDisconnectedLiveSource,
        ).toHaveBeenCalledWith(account, projectUuid, {
            name: 'PostHog EU',
            type: 'bearer_token',
            origin: 'https://eu.posthog.com',
            apiKeyName: null,
            apiKeyLocation: null,
            oauthTokenUrl: null,
            oauthClientId: null,
            allowedPathPrefixes: [],
            allowedMethods: [],
            allowedContentTypes: [],
            apiSource: {
                connector: ApiConnectorType.POSTHOG,
                projectId: '123',
            },
            explorePrefix: 'posthog_eu',
        });
    });

    it("gives a new API key source its integration's key header", async () => {
        const { service, liveSourceService } = buildService([]);

        await service.upsertLiveSource(account, projectUuid, 'mixpanel', {
            ...postHogAsCode,
            slug: 'mixpanel',
            integration: ApiConnectorType.MIXPANEL,
            origin: 'https://eu.mixpanel.com',
            authType: 'api_key',
            settings: { projectId: '42' },
        });

        expect(
            liveSourceService.createDisconnectedLiveSource,
        ).toHaveBeenCalledWith(
            account,
            projectUuid,
            expect.objectContaining({
                type: 'api_key',
                apiKeyName: 'Authorization',
                apiKeyLocation: 'header',
            }),
        );
    });

    it('creates a sign-in source that waits for someone to sign in', async () => {
        const { service, liveSourceService } = buildService([]);

        await service.upsertLiveSource(account, projectUuid, 'ga4', {
            ...postHogAsCode,
            slug: 'ga4',
            integration: ApiConnectorType.GA4,
            origin: 'https://analyticsdata.googleapis.com',
            authType: 'oauth_authorization_code',
            settings: { propertyId: '123456789' },
        });

        expect(
            liveSourceService.createDisconnectedLiveSource,
        ).toHaveBeenCalledWith(
            account,
            projectUuid,
            expect.objectContaining({
                type: 'oauth_authorization_code',
                oauthTokenUrl: null,
                oauthClientId: null,
                apiKeyName: null,
            }),
        );
    });

    it('refuses an API key for an integration that signs in another way', async () => {
        const { service, liveSourceService } = buildService([]);

        await expect(
            service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
                ...postHogAsCode,
                authType: 'api_key',
            }),
        ).rejects.toThrow("posthog doesn't sign in with an API key");
        expect(
            liveSourceService.createDisconnectedLiveSource,
        ).not.toHaveBeenCalled();
    });

    it('reports no changes for a live source as it was downloaded', async () => {
        const { service, liveSourceService } = buildService();

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            postHogAsCode,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(liveSourceService.update).not.toHaveBeenCalled();
    });

    it("updates an existing source's name and settings, leaving its sign-in alone", async () => {
        const { service, liveSourceService } = buildService();

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            {
                ...postHogAsCode,
                name: 'PostHog',
                origin: 'https://us.posthog.com',
                settings: { projectId: '456' },
            },
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(liveSourceService.update).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            {
                name: 'PostHog',
                apiSource: {
                    connector: ApiConnectorType.POSTHOG,
                    projectId: '456',
                },
            },
        );
    });

    it.each([
        [
            'settings the integration rejects',
            { settings: { projectId: 123 } },
            'invalid posthog settings: projectId',
        ],
        [
            'an unknown integration',
            { integration: 'nope' as ApiConnectorType },
            "unknown integration 'nope'",
        ],
        [
            'another slug than its path',
            { slug: 'other' },
            'does not match the request path',
        ],
        [
            'a slug that is not an explore prefix',
            { slug: 'posthog-eu' },
            "Invalid live source slug 'posthog-eu'",
        ],
        [
            'another integration than the existing source',
            {
                integration: ApiConnectorType.HUBSPOT,
                settings: {},
            },
            'is a posthog source, not hubspot',
        ],
        ['no name', { name: ' ' }, 'needs a name'],
        [
            'an unknown auth type on a new source',
            {
                slug: 'posthog_new',
                authType: 'password' as 'none',
            },
            'needs an auth type',
        ],
    ])('refuses %s', async (_, change, message) => {
        const { service, liveSourceService } = buildService();
        // The path follows the file's slug unless the case is a mismatch
        const path =
            'slug' in change && change.slug !== 'other'
                ? change.slug
                : 'posthog_eu';

        await expect(
            service.upsertLiveSource(account, projectUuid, path, {
                ...postHogAsCode,
                ...change,
            }),
        ).rejects.toThrow(ParameterError);
        await expect(
            service.upsertLiveSource(account, projectUuid, path, {
                ...postHogAsCode,
                ...change,
            }),
        ).rejects.toThrow(message);
        expect(liveSourceService.update).not.toHaveBeenCalled();
        expect(
            liveSourceService.createDisconnectedLiveSource,
        ).not.toHaveBeenCalled();
    });
});

describe('LiveSourceCoderService model files', () => {
    it('downloads the model files of the source with this explore prefix', async () => {
        const { service, liveSourceService } = buildService();

        await expect(
            service.downloadLiveSourceModels(
                account,
                projectUuid,
                'posthog_eu',
            ),
        ).resolves.toEqual({
            models: [
                {
                    model: 'events',
                    exploreName: 'posthog_eu_events',
                    yaml: 'type: model\nname: posthog_eu_events\n',
                    stored: false,
                },
            ],
        });
        expect(liveSourceService.getLiveSourceModelFiles).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
        );
    });

    it('uploads a model file to the source with this explore prefix', async () => {
        const { service, liveSourceService } = buildService();

        await service.upsertLiveSourceModel(
            account,
            projectUuid,
            'posthog_eu',
            'events',
            'type: model',
        );

        expect(
            liveSourceService.upsertLiveSourceModelAsCode,
        ).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            'events',
            'type: model',
            undefined,
        );
    });

    it('refuses a prefix no live source has, and an empty file', async () => {
        const { service } = buildService();

        await expect(
            service.downloadLiveSourceModels(account, projectUuid, 'stripe'),
        ).rejects.toThrow(NotFoundError);
        await expect(
            service.upsertLiveSourceModel(
                account,
                projectUuid,
                'posthog_eu',
                'events',
                '  ',
            ),
        ).rejects.toThrow(ParameterError);
    });

    it('needs manage:LiveSource', async () => {
        const { service } = buildService();
        vi.spyOn(
            service as unknown as { createAuditedAbility: () => unknown },
            'createAuditedAbility',
        ).mockReturnValue(externalConnectionOnlyAbility);

        await expect(
            service.downloadLiveSourceModels(
                account,
                projectUuid,
                'posthog_eu',
            ),
        ).rejects.toThrow(ForbiddenError);
    });
});

describe('LiveSourceCoderService admin settings uploads', () => {
    it('saves only the settings that changed, without rescanning the source', async () => {
        const { service, liveSourceService } = buildService();

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            { ...postHogAsCode, ...adminSettings },
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(liveSourceService.update).toHaveBeenCalledTimes(1);
        expect(liveSourceService.update).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { aiHint: adminSettings.aiHint, tags: adminSettings.tags },
        );
        expect(liveSourceService.updateLiveSourceCache).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { ttlSeconds: 600 },
        );
        expect(
            liveSourceService.updateLiveSourceRateLimits,
        ).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            adminSettings.rateLimits,
        );
        expect(liveSourceService.updateLiveSourceAccess).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            adminSettings.access,
        );
    });

    it('leaves settings a document leaves out as they are', async () => {
        const { service, liveSourceService } = buildService([
            configuredPostHogSource,
        ]);
        const {
            aiHint: _aiHint,
            tags: _tags,
            cache: _cache,
            rateLimits: _rateLimits,
            access: _access,
            ...withoutSettings
        } = postHogAsCode;

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            withoutSettings,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(liveSourceService.update).not.toHaveBeenCalled();
        expect(liveSourceService.updateLiveSourceCache).not.toHaveBeenCalled();
        expect(
            liveSourceService.updateLiveSourceRateLimits,
        ).not.toHaveBeenCalled();
        expect(liveSourceService.updateLiveSourceAccess).not.toHaveBeenCalled();
    });

    it('clears the settings a document sets to null', async () => {
        const { service, liveSourceService } = buildService([
            configuredPostHogSource,
        ]);

        await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            postHogAsCode,
        );

        expect(liveSourceService.update).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { aiHint: null, tags: null },
        );
        expect(liveSourceService.updateLiveSourceCache).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { ttlSeconds: null },
        );
        expect(
            liveSourceService.updateLiveSourceRateLimits,
        ).toHaveBeenCalledWith(account, projectUuid, 'conn-uuid-1', {
            buckets: {},
            callsPerSecond: null,
            concurrentCalls: null,
        });
        expect(liveSourceService.updateLiveSourceAccess).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { required: {}, any: {} },
        );
    });

    it('resets every cache setting when the cache section is null, and keeps them when it is empty', async () => {
        const { service, liveSourceService } = buildService([
            configuredPostHogSource,
        ]);
        const withSettings = { ...postHogAsCode, ...adminSettings };

        await service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
            ...withSettings,
            cache: {},
        });
        expect(liveSourceService.updateLiveSourceCache).not.toHaveBeenCalled();

        await service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
            ...withSettings,
            cache: null,
        });
        expect(liveSourceService.updateLiveSourceCache).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { ttlSeconds: null },
        );
    });

    it('gives a new source the settings its document sets', async () => {
        const { service, liveSourceService } = buildService([]);

        await service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
            ...postHogAsCode,
            cache: { ttlSeconds: 0 },
        });

        expect(liveSourceService.updateLiveSourceCache).toHaveBeenCalledWith(
            account,
            projectUuid,
            'conn-uuid-1',
            { ttlSeconds: 0 },
        );
        expect(liveSourceService.update).not.toHaveBeenCalled();
    });

    it("refuses a limit the integration doesn't have before creating the source", async () => {
        const { service, liveSourceService } = buildService([]);

        await expect(
            service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
                ...postHogAsCode,
                cache: { ttlSeconds: 600 },
                rateLimits: {
                    buckets: {},
                    callsPerSecond: 5,
                    concurrentCalls: null,
                },
            }),
        ).rejects.toThrow('PostHog has no per-second rate limit');
        expect(
            liveSourceService.createDisconnectedLiveSource,
        ).not.toHaveBeenCalled();
        expect(liveSourceService.updateLiveSourceCache).not.toHaveBeenCalled();
    });

    it('refuses an access rule naming an unknown user attribute before saving anything', async () => {
        const { service, liveSourceService } = buildService();

        await expect(
            service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
                ...postHogAsCode,
                aiHint: 'Product analytics',
                access: { required: { team: ['data'] }, any: {} },
            }),
        ).rejects.toThrow(
            '"team" is not a user attribute in this organization',
        );
        expect(liveSourceService.update).not.toHaveBeenCalled();
        expect(liveSourceService.updateLiveSourceAccess).not.toHaveBeenCalled();
    });

    it('refuses settings of the wrong shape before saving anything', async () => {
        const { service, liveSourceService } = buildService();

        await expect(
            service.upsertLiveSource(account, projectUuid, 'posthog_eu', {
                ...postHogAsCode,
                access: { required: { region: 'eu' } },
            } as unknown as LiveSourceAsCode),
        ).rejects.toThrow("Live source 'posthog_eu' has an invalid access");
        expect(liveSourceService.updateLiveSourceAccess).not.toHaveBeenCalled();
        expect(liveSourceService.update).not.toHaveBeenCalled();
    });
});
