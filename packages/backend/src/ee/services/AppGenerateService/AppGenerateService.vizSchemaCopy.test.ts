// Version metadata stored outside S3 must move with source snapshots so copied
// versions preserve viz contracts and extracted data references.
import { Ability, AbilityBuilder } from '@casl/ability';
import {
    type AppVersionDependencies,
    type MemberAbility,
} from '@lightdash/common';
import { buildAppThumbnailClientMock } from '../../clients/AppThumbnailClient.mock';
import { AppGenerateService } from './AppGenerateService';

vi.mock('e2b', () => ({
    Sandbox: class {},
    CommandExitError: class extends Error {},
    ALL_TRAFFIC: '*',
}));
vi.mock('ai', async (importOriginal) => ({
    ...(await importOriginal<typeof import('ai')>()),
    generateText: vi.fn(),
}));
vi.mock('./appAuthz', () => ({
    assertCanViewApp: vi.fn().mockResolvedValue({ directOnly: false }),
    getAppViewAuthorizationContext: vi
        .fn()
        .mockResolvedValue({ directOnly: false }),
}));

const PROJECT_UUID = 'proj-uuid-1';
const UPSTREAM_PROJECT_UUID = 'proj-uuid-upstream';
const PREVIEW_PROJECT_UUID = 'proj-uuid-preview';
const ORG_UUID = 'org-uuid-1';
const USER_UUID = 'user-uuid-1';
const SOURCE_APP_UUID = 'source-app-uuid';
const UPSTREAM_APP_UUID = 'upstream-app-uuid';

const VIZ_SCHEMA = {
    fields: [
        {
            name: 'category',
            label: 'Category',
            type: 'dimension' as const,
            required: true,
        },
        {
            name: 'value',
            label: 'Value',
            type: 'metric' as const,
            required: true,
        },
    ],
    configOptions: [],
};

const PREVIEW = { rows: [{ category: 'North', value: 42 }] };

const sourceApp = {
    app_id: SOURCE_APP_UUID,
    project_uuid: PROJECT_UUID,
    organization_uuid: ORG_UUID,
    space_uuid: null,
    design_uuid: null,
    sandbox_id: null,
    upstream_app_uuid: null,
    template: 'data_app_viz',
    name: 'My Viz',
    slug: 'my-viz',
    description: 'A viz',
    icon: 'gauge',
    created_by_user_uuid: USER_UUID,
    deleted_at: null,
    deleted_by_user_uuid: null,
};

const DEPENDENCIES: AppVersionDependencies = {
    custom: [{ name: 'recharts', version: '2.12.0' }],
    lockfileHash: 'a'.repeat(64),
};

const DATA_REFERENCES = {
    references: [],
    parseErrors: [],
    stats: {
        callSites: 0,
        fullyResolved: 0,
        partiallyResolved: 0,
        unresolved: 0,
    },
};

const sourceVersion = {
    app_version_id: 'version-id',
    app_id: SOURCE_APP_UUID,
    version: 3,
    prompt: 'Build a viz',
    status: 'ready' as const,
    error: null,
    resources: null,
    dependencies: null,
    viz_schema: VIZ_SCHEMA,
    viz_preview: PREVIEW,
    data_references: DATA_REFERENCES,
};

const makeUser = () => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    builder.can('manage', 'DataApp', {
        organizationUuid: ORG_UUID,
    });
    builder.can('view', 'ExternalConnection', {
        organizationUuid: ORG_UUID,
        allowDataAppBuilderLinking: true,
    });
    return {
        userUuid: USER_UUID,
        organizationUuid: ORG_UUID,
        ability: builder.build(),
    } as never;
};

function buildService() {
    const appModel = {
        runInTransaction: vi.fn((fn: (trx: unknown) => unknown) =>
            fn(undefined),
        ),
        getApp: vi.fn().mockResolvedValue(sourceApp),
        getLatestReadyVersion: vi.fn().mockResolvedValue(sourceVersion),
        getLatestVersion: vi.fn().mockResolvedValue({ version: 6 }),
        createWithVersion: vi.fn().mockResolvedValue({
            app: { app_id: 'new-app-uuid', slug: 'duplicated-chart-type' },
            version: { version: 1 },
        }),
        createVersion: vi.fn().mockResolvedValue({ version: 7 }),
        getVersion: vi.fn().mockResolvedValue(sourceVersion),
        getCurrentThread: vi.fn().mockResolvedValue({
            app_thread_uuid: 'thread-1',
            thread_number: 1,
            coding_agent_session_id: null,
        }),
        setUpstreamAppUuid: vi.fn().mockResolvedValue(undefined),
        syncPromotedApp: vi.fn().mockResolvedValue(undefined),
        updateStatusMessage: vi.fn().mockResolvedValue(undefined),
        updateVersionDataReferences: vi.fn().mockResolvedValue(undefined),
        recordBuildNarration: vi.fn().mockResolvedValue(undefined),
        listAppsByProject: vi.fn().mockResolvedValue([sourceApp]),
        remapPreviewDashboardTileApps: vi.fn().mockResolvedValue(undefined),
        remapPreviewChartVizBindings: vi.fn().mockResolvedValue(undefined),
    };

    const composerChartService = {
        remapPreviewDataAppVizs: vi.fn().mockResolvedValue(undefined),
    };

    const externalConnectionModel = {
        list: vi.fn().mockResolvedValue([]),
        listAppLinks: vi.fn().mockResolvedValue([]),
        copyConnectionsToProject: vi.fn().mockResolvedValue(new Map()),
        linkToApp: vi.fn().mockResolvedValue(undefined),
        findBySlug: vi.fn().mockResolvedValue(undefined),
        replaceAppLinks: vi.fn().mockResolvedValue(undefined),
    };

    const organizationDesignModel = {
        findInOrganization: vi.fn().mockResolvedValue(null),
    };

    const projectModel = {
        getSummary: vi.fn().mockResolvedValue({
            organizationUuid: ORG_UUID,
            projectUuid: PREVIEW_PROJECT_UUID,
        }),
    };

    const featureFlagModel = {
        get: vi.fn().mockResolvedValue({ enabled: true }),
    };

    const service = new AppGenerateService({
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        aiCreditService: { assertAiCreditsAvailable: async () => undefined },
        lightdashConfig: {
            appRuntime: {},
        } as never,
        analytics: { track: vi.fn() } as never,
        analyticsModel: {} as never,
        catalogModel: {} as never,
        userModel: {} as never,
        appModel: appModel as never,
        featureFlagModel: featureFlagModel as never,
        organizationSettingsModel: {} as never,
        organizationDesignModel: organizationDesignModel as never,
        pinnedListModel: {} as never,
        projectModel: projectModel as never,
        projectParametersModel: {} as never,
        spaceModel: {} as never,
        savedChartModel: {} as never,
        schedulerClient: {} as never,
        savedChartService: {} as never,
        spacePermissionService: {
            resolveAccess: vi.fn().mockResolvedValue({
                organizationUuid: ORG_UUID,
                projectUuid: PROJECT_UUID,
                inheritsFromOrgOrProject: false,
                access: [],
                admins: [],
                directOnly: false,
            }),
            resolveAccessBatch: vi
                .fn()
                .mockImplementation(
                    async (_userUuid: string, targets: unknown[]) =>
                        targets.map(() => ({
                            context: {
                                organizationUuid: ORG_UUID,
                                projectUuid: PROJECT_UUID,
                                inheritsFromOrgOrProject: false,
                                access: [],
                                admins: [],
                                directOnly: false,
                            },
                        })),
                ),
        } as never,
        coderService: {} as never,
        documentService: {} as never,
        composerChartService: composerChartService as never,
        dashboardService: {} as never,
        projectService: {} as never,
        promoteService: {} as never,
        externalConnectionModel: externalConnectionModel as never,
        sandboxRegistryModel: {} as never,
        orgAiCopilotConfigResolver: {} as never,
        sandboxManager: null,
        appRuntimeS3: null,
        appThumbnailClient: buildAppThumbnailClientMock(),
        chartRegistryClient: {} as never,
        contentDraftModel: {} as never,
        contentVerificationModel: {
            getByContent: async () => null,
            verify: async () => undefined,
            unverify: async () => undefined,
        } as never,
    });
    vi.spyOn(service, 'isChartStudioAvailable').mockReturnValue(true);

    vi.spyOn(
        service as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockReturnValue({ can: () => true, cannot: () => false });

    vi.spyOn(
        service as unknown as { getS3Client: () => unknown },
        'getS3Client',
    ).mockReturnValue({
        client: { send: vi.fn().mockResolvedValue({}) },
        bucket: 'test-bucket',
    });

    return { service, appModel, externalConnectionModel, composerChartService };
}

describe('version metadata propagation on app copy paths', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(
            AppGenerateService as unknown as {
                copyVersionS3Prefix: () => Promise<string[]>;
            },
            'copyVersionS3Prefix',
        ).mockResolvedValue([]);
    });

    it('duplicateApp copies the source version viz_schema onto the new v1', async () => {
        const { service, appModel } = buildService();

        await service.duplicateApp(makeUser(), PROJECT_UUID, SOURCE_APP_UUID);

        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({
                template: 'data_app_viz',
                icon: 'gauge',
            }),
            expect.anything(),
            'ready',
            expect.any(Object),
            undefined, // no declared dependencies
            VIZ_SCHEMA,
            { vizPreview: PREVIEW },
        );
        const duplicatedAppUuid =
            appModel.createWithVersion.mock.calls[0][0].app_id;
        expect(appModel.updateVersionDataReferences).toHaveBeenCalledWith(
            duplicatedAppUuid,
            1,
            DATA_REFERENCES,
        );
    });

    it('promoteApp (first promotion) copies viz_schema onto the new production app', async () => {
        const { service, appModel } = buildService();

        vi.spyOn(
            service as unknown as {
                getUpstreamProjectForPromotion: () => Promise<unknown>;
            },
            'getUpstreamProjectForPromotion',
        ).mockResolvedValue({
            upstreamProjectUuid: UPSTREAM_PROJECT_UUID,
            upstreamProjectName: 'Production',
            upstreamOrganizationUuid: ORG_UUID,
        });
        vi.spyOn(
            service as unknown as {
                findLinkedUpstreamApp: () => Promise<unknown>;
            },
            'findLinkedUpstreamApp',
        ).mockResolvedValue(null);

        await service.promoteApp(makeUser(), PROJECT_UUID, SOURCE_APP_UUID);

        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({
                project_uuid: UPSTREAM_PROJECT_UUID,
                template: 'data_app_viz',
                icon: 'gauge',
            }),
            expect.anything(),
            'ready',
            expect.any(Object),
            undefined, // no declared dependencies
            VIZ_SCHEMA,
            { vizPreview: PREVIEW },
            null,
            undefined,
            undefined,
        );
    });

    it('promoteApp (follow-up promotion) copies viz_schema onto the appended version', async () => {
        const { service, appModel } = buildService();

        vi.spyOn(
            service as unknown as {
                getUpstreamProjectForPromotion: () => Promise<unknown>;
            },
            'getUpstreamProjectForPromotion',
        ).mockResolvedValue({
            upstreamProjectUuid: UPSTREAM_PROJECT_UUID,
            upstreamProjectName: 'Production',
            upstreamOrganizationUuid: ORG_UUID,
        });
        vi.spyOn(
            service as unknown as {
                findLinkedUpstreamApp: () => Promise<unknown>;
            },
            'findLinkedUpstreamApp',
        ).mockResolvedValue({
            app_id: UPSTREAM_APP_UUID,
            project_uuid: UPSTREAM_PROJECT_UUID,
            registry_slug: null,
        });

        await service.promoteApp(makeUser(), PROJECT_UUID, SOURCE_APP_UUID);

        expect(appModel.createVersion).toHaveBeenCalledWith(
            UPSTREAM_APP_UUID,
            {
                version: 7,
                prompt: `Promote [My Viz](/projects/${PROJECT_UUID}/chart-studio/${SOURCE_APP_UUID})`,
            },
            'ready',
            USER_UUID,
            expect.any(Object),
            undefined, // no declared dependencies
            VIZ_SCHEMA,
            { vizPreview: PREVIEW },
            null,
            undefined,
        );
        expect(appModel.syncPromotedApp).toHaveBeenCalledWith(
            UPSTREAM_APP_UUID,
            expect.objectContaining({ icon: 'gauge' }),
            undefined,
        );
    });

    it('promoteApp re-links external connections by slug, skipping slugs missing upstream', async () => {
        const { service, externalConnectionModel } = buildService();

        vi.spyOn(
            service as unknown as {
                getUpstreamProjectForPromotion: () => Promise<unknown>;
            },
            'getUpstreamProjectForPromotion',
        ).mockResolvedValue({
            upstreamProjectUuid: UPSTREAM_PROJECT_UUID,
            upstreamProjectName: 'Production',
            upstreamOrganizationUuid: ORG_UUID,
        });
        vi.spyOn(
            service as unknown as {
                findLinkedUpstreamApp: () => Promise<unknown>;
            },
            'findLinkedUpstreamApp',
        ).mockResolvedValue({
            app_id: UPSTREAM_APP_UUID,
            project_uuid: UPSTREAM_PROJECT_UUID,
            registry_slug: null,
        });

        externalConnectionModel.listAppLinks.mockResolvedValue([
            {
                alias: 'stripe',
                connection: {
                    externalConnectionUuid: 'preview-conn-1',
                    slug: 'stripe-api',
                },
            },
            {
                alias: 'crm',
                connection: {
                    externalConnectionUuid: 'preview-conn-2',
                    slug: 'preview-only',
                },
            },
        ]);
        externalConnectionModel.findBySlug.mockImplementation(
            async (_project: string, _org: string, slug: string) =>
                slug === 'stripe-api'
                    ? {
                          externalConnectionUuid: 'upstream-conn-1',
                          projectUuid: UPSTREAM_PROJECT_UUID,
                          organizationUuid: ORG_UUID,
                          allowDataAppBuilderLinking: true,
                          kind: 'data_app',
                          slug: 'stripe-api',
                      }
                    : undefined,
        );

        await service.promoteApp(makeUser(), PROJECT_UUID, SOURCE_APP_UUID);

        expect(externalConnectionModel.findBySlug).toHaveBeenCalledWith(
            UPSTREAM_PROJECT_UUID,
            ORG_UUID,
            'stripe-api',
        );
        // Mapped to the UPSTREAM connection uuid, not the preview clone's;
        // the preview-only slug is dropped.
        expect(externalConnectionModel.replaceAppLinks).toHaveBeenCalledWith(
            UPSTREAM_APP_UUID,
            [{ externalConnectionUuid: 'upstream-conn-1', alias: 'stripe' }],
            {
                requireExistingConnectionUuids: new Set(),
                trx: undefined,
            },
        );
    });

    it('restoreVersion carries build state without copying generation experience', async () => {
        const { service, appModel } = buildService();
        appModel.getVersion.mockResolvedValue({
            ...sourceVersion,
            dependencies: DEPENDENCIES,
            resources: {
                images: [],
                creationExperience: 'explorer_chart_config',
            },
        });

        await service.restoreVersion(
            makeUser(),
            PROJECT_UUID,
            SOURCE_APP_UUID,
            3,
        );

        expect(appModel.createVersion).toHaveBeenCalledWith(
            SOURCE_APP_UUID,
            { version: 7, prompt: 'Restore version 3' },
            'ready',
            USER_UUID,
            { images: [] },
            DEPENDENCIES,
            VIZ_SCHEMA,
            expect.objectContaining({
                registryVersion: undefined,
                vizPreview: PREVIEW,
            }),
        );
    });

    it('duplicateAppsForPreview copies viz_schema onto the preview copy', async () => {
        const { service, appModel, composerChartService } = buildService();

        await service.duplicateAppsForPreview(
            makeUser(),
            PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            [],
        );

        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({
                project_uuid: PREVIEW_PROJECT_UUID,
                template: 'data_app_viz',
                slug: 'my-viz',
                icon: 'gauge',
            }),
            expect.anything(),
            'ready',
            expect.any(Object),
            undefined, // no declared dependencies
            VIZ_SCHEMA,
            { vizPreview: PREVIEW },
        );
        const previewAppUuid =
            appModel.createWithVersion.mock.calls[0][0].app_id;
        const mappings = [
            {
                sourceAppUuid: SOURCE_APP_UUID,
                previewAppUuid,
                previewAppVersion: 1,
            },
        ];
        expect(appModel.remapPreviewChartVizBindings).toHaveBeenCalledWith(
            PREVIEW_PROJECT_UUID,
            mappings,
        );
        expect(
            composerChartService.remapPreviewDataAppVizs,
        ).toHaveBeenCalledWith(PREVIEW_PROJECT_UUID, mappings);
    });
});
