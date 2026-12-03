import { Ability } from '@casl/ability';
import {
    ApiConnectorType,
    ContentAsCodeType,
    ForbiddenError,
    ParameterError,
    PromotionAction,
    type ExternalConnection,
    type LiveSourceAsCode,
    type PossibleAbilities,
    type RegisteredAccount,
} from '@lightdash/common';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { ExternalConnectionCoderService } from './ExternalConnectionCoderService';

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
    name: 'PostHog EU',
    integration: ApiConnectorType.POSTHOG,
    explorePrefix: 'posthog_eu',
    origin: 'https://eu.posthog.com',
    authType: 'bearer_token',
    apiKeyName: null,
    apiKeyLocation: null,
    oauthTokenUrl: null,
    oauthClientId: null,
    settings: { projectId: '123' },
};

const buildService = (connections: ExternalConnection[] = [postHogSource]) => {
    const externalConnectionModel = {
        getProjectOrganizationUuid: vi.fn(async () => organizationUuid),
        list: vi.fn(async () => connections),
    };
    const externalConnectionService = {
        createDisconnectedLiveSource: vi.fn(async () => postHogSource),
        update: vi.fn(async () => postHogSource),
    };
    const service = new ExternalConnectionCoderService({
        externalConnectionModel: externalConnectionModel as never,
        externalConnectionService: externalConnectionService as never,
        lightdashConfig: lightdashConfigMock,
    });
    vi.spyOn(
        service as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockReturnValue(liveSourceAbility);
    return { service, externalConnectionModel, externalConnectionService };
};

describe('ExternalConnectionCoderService live source downloads', () => {
    it('writes integration, name, prefix, origin, auth and settings, never the credential', async () => {
        const { service, externalConnectionModel } = buildService();

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(externalConnectionModel.list).toHaveBeenCalledWith(
            projectUuid,
            organizationUuid,
            { kind: 'live_source' },
        );
        expect(result).toEqual({
            liveSources: [postHogAsCode],
            missingExplorePrefixes: [],
            total: 1,
            offset: 1,
        });
    });

    it('names a source built before names were stored by its legacy name', async () => {
        const { service } = buildService([
            { ...postHogSource, liveSourceName: null },
        ]);

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(result.liveSources[0].explorePrefix).toBe('posthog_connuuid');
    });

    it('keeps sign-in fields but no tokens for a signed-in source', async () => {
        const { service } = buildService([
            {
                ...postHogSource,
                type: 'oauth_authorization_code',
                oauthTokenUrl: 'https://eu.posthog.com/oauth/token',
                oauthClientId: 'client-id',
            },
        ]);

        const result = await service.downloadLiveSources(account, projectUuid);

        expect(result.liveSources[0]).toMatchObject({
            authType: 'oauth_authorization_code',
            oauthTokenUrl: 'https://eu.posthog.com/oauth/token',
            oauthClientId: 'client-id',
        });
    });

    it('filters by explore prefix and reports the missing ones', async () => {
        const { service } = buildService();

        const result = await service.downloadLiveSources(account, projectUuid, [
            'posthog_eu',
            'hubspot',
        ]);

        expect(result.liveSources).toEqual([postHogAsCode]);
        expect(result.missingExplorePrefixes).toEqual(['hubspot']);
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

describe('ExternalConnectionCoderService live source uploads', () => {
    it('creates a missing live source disconnected', async () => {
        const { service, externalConnectionService } = buildService([]);

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            postHogAsCode,
        );

        expect(result).toEqual({ action: PromotionAction.CREATE });
        expect(
            externalConnectionService.createDisconnectedLiveSource,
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

    it('reports no changes for a live source as it was downloaded', async () => {
        const { service, externalConnectionService } = buildService();

        const result = await service.upsertLiveSource(
            account,
            projectUuid,
            'posthog_eu',
            postHogAsCode,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(externalConnectionService.update).not.toHaveBeenCalled();
    });

    it("updates an existing source's name and settings, leaving its sign-in alone", async () => {
        const { service, externalConnectionService } = buildService();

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
        expect(externalConnectionService.update).toHaveBeenCalledWith(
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
            'another explore prefix than its path',
            { explorePrefix: 'other' },
            'does not match the request path',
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
                explorePrefix: 'posthog_new',
                authType: 'password' as 'none',
            },
            'needs an auth type',
        ],
    ])('refuses %s', async (_, change, message) => {
        const { service, externalConnectionService } = buildService();
        // A source only checks its path against a prefix it names
        const path =
            'authType' in change
                ? (change.explorePrefix ?? 'posthog_eu')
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
        expect(externalConnectionService.update).not.toHaveBeenCalled();
        expect(
            externalConnectionService.createDisconnectedLiveSource,
        ).not.toHaveBeenCalled();
    });
});
