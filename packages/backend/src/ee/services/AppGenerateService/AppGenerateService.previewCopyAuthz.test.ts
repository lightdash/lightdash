import { Ability, AbilityBuilder } from '@casl/ability';
import {
    buildAbilityFromScopes,
    DATA_APP_VIZ_TEMPLATE,
    ForbiddenError,
    getUserAbilityBuilder,
    OrganizationMemberRole,
    ParameterError,
    projectMemberAbilities,
    ProjectMemberRole,
    ProjectType,
    SpaceMemberRole,
    type ExternalConnection,
    type MemberAbility,
    type SessionUser,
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

const ORG_UUID = 'org-1';
const SOURCE_PROJECT_UUID = 'source-proj-1';
const PREVIEW_PROJECT_UUID = 'preview-proj-1';
const ADMIN_UUID = 'admin-user-1';
const DEV_UUID = 'dev-user-1';
const SHARED_SPACE_UUID = 'space-shared';
const PRIVATE_SPACE_UUID = 'space-private';
const PREVIEW_SHARED_SPACE_UUID = 'preview-space-shared';
const PREVIEW_PRIVATE_SPACE_UUID = 'preview-space-private';

const makeConnection = (
    overrides: Partial<ExternalConnection> & { externalConnectionUuid: string },
): ExternalConnection => ({
    projectUuid: SOURCE_PROJECT_UUID,
    organizationUuid: ORG_UUID,
    name: overrides.name ?? overrides.externalConnectionUuid,
    slug: overrides.slug ?? overrides.externalConnectionUuid,
    type: 'api_key',
    origin: 'https://api.example.com',
    kind: 'data_app',
    allowBrowserImages: false,
    allowDataAppBuilderLinking: overrides.allowDataAppBuilderLinking ?? false,
    forwardUserIdentity: false,
    instructions: null,
    allowedPathPrefixes: ['/'],
    allowedMethods: ['GET'],
    allowedContentTypes: ['application/json'],
    responseMaxBytes: 1024,
    requestMaxBytes: 1024,
    timeoutMs: 5000,
    rateLimitPerMinute: 60,
    apiKeyName: 'X-Api-Key',
    apiKeyLocation: 'header',
    oauthScopes: null,
    oauthTokenUrl: null,
    oauthClientId: null,
    oauthClientAuthMethod: null,
    customHeaders: null,
    apiSource: null,
    hasSecret: true,
    createdByUserUuid: ADMIN_UUID,
    updatedByUserUuid: ADMIN_UUID,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
});

const makeApp = (overrides: {
    app_id: string;
    name: string;
    space_uuid: string | null;
    created_by_user_uuid: string;
    template?: string | null;
}) => ({
    app_id: overrides.app_id,
    project_uuid: SOURCE_PROJECT_UUID,
    organization_uuid: ORG_UUID,
    space_uuid: overrides.space_uuid,
    design_uuid: null,
    sandbox_id: null,
    upstream_app_uuid: null,
    template: overrides.template ?? null,
    name: overrides.name,
    slug: overrides.app_id,
    description: null,
    icon: null,
    created_by_user_uuid: overrides.created_by_user_uuid,
    deleted_at: null,
    deleted_by_user_uuid: null,
});

const makeReadyVersion = (appId: string) => ({
    app_version_id: `ver-${appId}`,
    app_id: appId,
    version: 1,
    prompt: 'build',
    status: 'ready' as const,
    error: null,
    resources: null,
    dependencies: null,
    viz_schema: null,
    viz_preview: null,
    data_references: null,
    consumer_data_references: null,
});

const buildProjectRoleUser = (
    userUuid: string,
    role: ProjectMemberRole,
): SessionUser => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    projectMemberAbilities[role](
        { userUuid, projectUuid: SOURCE_PROJECT_UUID, role },
        builder,
    );
    projectMemberAbilities[role](
        { userUuid, projectUuid: PREVIEW_PROJECT_UUID, role },
        builder,
    );
    return {
        userUuid,
        organizationUuid: ORG_UUID,
        ability: builder.build(),
    } as unknown as SessionUser;
};

const buildOrgRoleUser = (
    userUuid: string,
    role: OrganizationMemberRole,
): SessionUser => {
    const { builder } = getUserAbilityBuilder({
        user: {
            userUuid,
            role,
            organizationUuid: ORG_UUID,
        },
        projectProfiles: [],
        permissionsConfig: { pat: { enabled: false, allowedOrgRoles: [] } },
    });
    return {
        userUuid,
        organizationUuid: ORG_UUID,
        ability: builder.build(),
    } as unknown as SessionUser;
};

const buildPreviewOnlyCustomUser = (userUuid: string): SessionUser => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    buildAbilityFromScopes(
        {
            userUuid,
            projectUuid: SOURCE_PROJECT_UUID,
            scopes: [
                'view:Project',
                'create:Project@preview',
                'create:DataApp@preview',
                'manage:DataApp@preview',
            ],
            isEnterprise: true,
        },
        builder,
    );
    return {
        userUuid,
        organizationUuid: ORG_UUID,
        ability: builder.build(),
    } as unknown as SessionUser;
};

function setupHarness({
    apps,
    connections,
    appLinksByAppId,
    readyAppIds,
    directAppAccessByAppId = {},
    listConnectionsError,
}: {
    apps: ReturnType<typeof makeApp>[];
    connections: ExternalConnection[];
    appLinksByAppId: Record<
        string,
        Array<{ alias: string; connection: ExternalConnection }>
    >;
    readyAppIds?: Set<string>;
    directAppAccessByAppId?: Record<
        string,
        Array<{ userUuid: string; role: SpaceMemberRole }>
    >;
    listConnectionsError?: Error;
}) {
    const appModel = {
        listAppsByProject: vi.fn().mockResolvedValue(apps),
        getLatestReadyVersion: vi
            .fn()
            .mockImplementation(async (id: string) =>
                !readyAppIds || readyAppIds.has(id)
                    ? makeReadyVersion(id)
                    : null,
            ),
        createWithVersion: vi.fn().mockResolvedValue({
            app: { app_id: 'copied-app', slug: 'copied-app' },
            version: { version: 1 },
        }),
        setUpstreamAppUuid: vi.fn().mockResolvedValue(undefined),
        updateStatusMessage: vi.fn().mockResolvedValue(undefined),
        updateVersionDataReferences: vi.fn().mockResolvedValue(undefined),
        updateVersionConsumerDataReferences: vi
            .fn()
            .mockResolvedValue(undefined),
        remapPreviewDashboardTileApps: vi.fn().mockResolvedValue(undefined),
        remapPreviewChartVizBindings: vi.fn().mockResolvedValue(undefined),
    };

    const externalConnectionModel = {
        list: listConnectionsError
            ? vi.fn().mockRejectedValue(listConnectionsError)
            : vi.fn().mockResolvedValue(connections),
        listAppLinks: vi
            .fn()
            .mockImplementation(
                async (appId: string) => appLinksByAppId[appId] ?? [],
            ),
        copyConnectionsToProject: vi
            .fn()
            .mockImplementation(
                async (_src: string, _dst: string, uuids: string[]) =>
                    new Map(uuids.map((u) => [u, `preview-${u}`])),
            ),
        linkToApp: vi.fn().mockResolvedValue(undefined),
    };

    const projectModel = {
        getSummary: vi.fn().mockImplementation(async (projectUuid: string) =>
            projectUuid === SOURCE_PROJECT_UUID
                ? {
                      organizationUuid: ORG_UUID,
                      projectUuid: SOURCE_PROJECT_UUID,
                      type: ProjectType.DEFAULT,
                      createdByUserUuid: ADMIN_UUID,
                      upstreamProjectUuid: undefined,
                  }
                : {
                      organizationUuid: ORG_UUID,
                      projectUuid: PREVIEW_PROJECT_UUID,
                      type: ProjectType.PREVIEW,
                      createdByUserUuid: DEV_UUID,
                      upstreamProjectUuid: SOURCE_PROJECT_UUID,
                  },
        ),
    };

    const spacePermissionService = {
        resolveAccessBatch: vi.fn().mockImplementation(
            async (
                _userUuid: string,
                targets: Array<{
                    appUuid: string;
                    spaceUuid: string | null;
                }>,
            ) =>
                targets.map((target) => {
                    const directAccess =
                        directAppAccessByAppId[target.appUuid] ?? [];
                    const isShared = target.spaceUuid === SHARED_SPACE_UUID;
                    return {
                        target,
                        context: {
                            organizationUuid: ORG_UUID,
                            projectUuid: SOURCE_PROJECT_UUID,
                            inheritsFromOrgOrProject: isShared,
                            access: directAccess,
                            admins: [],
                            directOnly: !isShared && directAccess.length > 0,
                        },
                    };
                }),
        ),
    };

    const service = new AppGenerateService({
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        aiCreditService: { assertAiCreditsAvailable: async () => undefined },
        lightdashConfig: { appRuntime: {} } as never,
        analytics: { track: vi.fn() } as never,
        analyticsModel: {} as never,
        catalogModel: {} as never,
        userModel: {} as never,
        appModel: appModel as never,
        featureFlagModel: {
            get: vi.fn().mockResolvedValue({ enabled: true }),
        } as never,
        organizationSettingsModel: {} as never,
        organizationDesignModel: {
            findInOrganization: vi.fn().mockResolvedValue(null),
        } as never,
        pinnedListModel: {} as never,
        projectModel: projectModel as never,
        projectParametersModel: {} as never,
        spaceModel: {} as never,
        savedChartModel: {} as never,
        schedulerClient: {} as never,
        savedChartService: {} as never,
        spacePermissionService: spacePermissionService as never,
        coderService: {} as never,
        documentService: {} as never,
        composerChartService: {
            remapPreviewDataAppVizs: vi.fn().mockResolvedValue(undefined),
        } as never,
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
        contentVerificationModel: {} as never,
    });

    vi.spyOn(
        service as unknown as { getS3Client: () => unknown },
        'getS3Client',
    ).mockReturnValue({ client: {}, bucket: 'test-bucket' });
    vi.spyOn(
        AppGenerateService as unknown as {
            copyVersionS3Prefix: () => Promise<string[]>;
        },
        'copyVersionS3Prefix',
    ).mockResolvedValue([]);

    return { service, appModel, externalConnectionModel };
}

const SPACE_MAPPING = [
    {
        sourceSpaceUuid: SHARED_SPACE_UUID,
        previewSpaceUuid: PREVIEW_SHARED_SPACE_UUID,
    },
    {
        sourceSpaceUuid: PRIVATE_SPACE_UUID,
        previewSpaceUuid: PREVIEW_PRIVATE_SPACE_UUID,
    },
];

describe('AppGenerateService.duplicateAppsForPreview authorization', () => {
    it('copies only viewable apps and authorized connections for a developer', async () => {
        const adminOnlyPrivateConn = makeConnection({
            externalConnectionUuid: 'conn-admin-private',
            allowDataAppBuilderLinking: false,
        });
        const adminOnlySharedConn = makeConnection({
            externalConnectionUuid: 'conn-admin-shared',
            allowDataAppBuilderLinking: false,
        });
        const adminOnlyUnbuiltConn = makeConnection({
            externalConnectionUuid: 'conn-admin-unbuilt',
            allowDataAppBuilderLinking: false,
        });
        const linkableConn = makeConnection({
            externalConnectionUuid: 'conn-linkable',
            allowDataAppBuilderLinking: true,
        });

        const adminPersonalApp = makeApp({
            app_id: 'app-admin-personal',
            name: 'Admin Personal',
            space_uuid: null,
            created_by_user_uuid: ADMIN_UUID,
        });
        const privateSpaceApp = makeApp({
            app_id: 'app-private-space',
            name: 'Private Space App',
            space_uuid: PRIVATE_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });
        const sharedSpaceApp = makeApp({
            app_id: 'app-shared-space',
            name: 'Shared Space App',
            space_uuid: SHARED_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });
        const devPersonalApp = makeApp({
            app_id: 'app-dev-personal',
            name: 'Dev Personal App',
            space_uuid: null,
            created_by_user_uuid: DEV_UUID,
        });
        const directlySharedApp = makeApp({
            app_id: 'app-direct-share',
            name: 'Direct Share App',
            space_uuid: PRIVATE_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });
        const unbuiltSharedApp = makeApp({
            app_id: 'app-unbuilt-shared',
            name: 'Unbuilt Shared App',
            space_uuid: SHARED_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });
        const otherAuthorChartType = makeApp({
            app_id: 'app-admin-chart-type',
            name: 'Admin Chart Type',
            space_uuid: null,
            created_by_user_uuid: ADMIN_UUID,
            template: DATA_APP_VIZ_TEMPLATE,
        });
        const ownChartType = makeApp({
            app_id: 'app-dev-chart-type',
            name: 'Dev Chart Type',
            space_uuid: null,
            created_by_user_uuid: DEV_UUID,
            template: DATA_APP_VIZ_TEMPLATE,
        });

        const { service, appModel, externalConnectionModel } = setupHarness({
            apps: [
                adminPersonalApp,
                privateSpaceApp,
                sharedSpaceApp,
                devPersonalApp,
                directlySharedApp,
                unbuiltSharedApp,
                otherAuthorChartType,
                ownChartType,
            ],
            connections: [
                adminOnlyPrivateConn,
                adminOnlySharedConn,
                adminOnlyUnbuiltConn,
                linkableConn,
            ],
            appLinksByAppId: {
                'app-admin-personal': [
                    { alias: 'secret', connection: adminOnlyPrivateConn },
                ],
                'app-private-space': [
                    { alias: 'secret', connection: adminOnlyPrivateConn },
                ],
                'app-shared-space': [
                    { alias: 'shared', connection: adminOnlySharedConn },
                ],
                'app-unbuilt-shared': [
                    { alias: 'unbuilt', connection: adminOnlyUnbuiltConn },
                ],
            },
            readyAppIds: new Set([
                'app-admin-personal',
                'app-private-space',
                'app-shared-space',
                'app-dev-personal',
                'app-direct-share',
                'app-admin-chart-type',
                'app-dev-chart-type',
            ]),
            directAppAccessByAppId: {
                'app-direct-share': [
                    { userUuid: DEV_UUID, role: SpaceMemberRole.VIEWER },
                ],
            },
        });

        const developer = buildProjectRoleUser(
            DEV_UUID,
            ProjectMemberRole.DEVELOPER,
        );

        await service.duplicateAppsForPreview(
            developer,
            SOURCE_PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            SPACE_MAPPING,
        );

        const copiedNames = appModel.createWithVersion.mock.calls.map(
            (call) => call[0].name,
        );
        expect(copiedNames).toEqual([
            'Shared Space App',
            'Dev Personal App',
            'Direct Share App',
            'Dev Chart Type',
        ]);

        expect(
            externalConnectionModel.copyConnectionsToProject,
        ).toHaveBeenCalledWith(
            SOURCE_PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            ['conn-admin-shared', 'conn-linkable'],
            new Set(),
        );
    });

    it('copies all apps and data_app connections with samples for an admin', async () => {
        const adminOnlyConn = makeConnection({
            externalConnectionUuid: 'conn-admin-only',
            allowDataAppBuilderLinking: false,
        });
        const adminPersonalApp = makeApp({
            app_id: 'app-admin-personal',
            name: 'Admin Personal',
            space_uuid: null,
            created_by_user_uuid: ADMIN_UUID,
        });
        const privateSpaceApp = makeApp({
            app_id: 'app-private-space',
            name: 'Private Space App',
            space_uuid: PRIVATE_SPACE_UUID,
            created_by_user_uuid: 'other-user',
        });

        const { service, appModel, externalConnectionModel } = setupHarness({
            apps: [adminPersonalApp, privateSpaceApp],
            connections: [adminOnlyConn],
            appLinksByAppId: {
                'app-admin-personal': [
                    { alias: 'admin', connection: adminOnlyConn },
                ],
            },
        });

        const admin = buildOrgRoleUser(
            ADMIN_UUID,
            OrganizationMemberRole.ADMIN,
        );

        await service.duplicateAppsForPreview(
            admin,
            SOURCE_PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            SPACE_MAPPING,
        );

        expect(
            appModel.createWithVersion.mock.calls.map((call) => call[0].name),
        ).toEqual(['Admin Personal', 'Private Space App']);
        expect(
            externalConnectionModel.copyConnectionsToProject,
        ).toHaveBeenCalledWith(
            SOURCE_PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            ['conn-admin-only'],
            new Set(['conn-admin-only']),
        );
    });

    it('copies nothing for a preview-only custom role without upstream view access', async () => {
        const adminOnlyConn = makeConnection({
            externalConnectionUuid: 'conn-admin-only',
            allowDataAppBuilderLinking: false,
        });
        const linkableConn = makeConnection({
            externalConnectionUuid: 'conn-linkable',
            allowDataAppBuilderLinking: true,
        });
        const sharedSpaceApp = makeApp({
            app_id: 'app-shared',
            name: 'Shared App',
            space_uuid: SHARED_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });
        const chartTypeApp = makeApp({
            app_id: 'app-viz',
            name: 'Chart Type',
            space_uuid: null,
            created_by_user_uuid: ADMIN_UUID,
            template: DATA_APP_VIZ_TEMPLATE,
        });

        const { service, appModel, externalConnectionModel } = setupHarness({
            apps: [sharedSpaceApp, chartTypeApp],
            connections: [adminOnlyConn, linkableConn],
            appLinksByAppId: {
                'app-shared': [{ alias: 'a', connection: adminOnlyConn }],
            },
        });

        const previewOnlyUser = buildPreviewOnlyCustomUser(DEV_UUID);

        await service.duplicateAppsForPreview(
            previewOnlyUser,
            SOURCE_PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            SPACE_MAPPING,
        );

        expect(appModel.createWithVersion).not.toHaveBeenCalled();
        expect(
            externalConnectionModel.copyConnectionsToProject,
        ).not.toHaveBeenCalled();
    });

    it('fails closed on connection listing errors: skips linked apps while still copying independent apps', async () => {
        const sharedConn = makeConnection({
            externalConnectionUuid: 'conn-shared',
            allowDataAppBuilderLinking: false,
        });
        const independentApp = makeApp({
            app_id: 'app-independent',
            name: 'Independent Shared App',
            space_uuid: SHARED_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });
        const linkedApp = makeApp({
            app_id: 'app-linked',
            name: 'Linked Shared App',
            space_uuid: SHARED_SPACE_UUID,
            created_by_user_uuid: ADMIN_UUID,
        });

        const { service, appModel, externalConnectionModel } = setupHarness({
            apps: [independentApp, linkedApp],
            connections: [],
            appLinksByAppId: {
                'app-linked': [{ alias: 'api', connection: sharedConn }],
            },
            listConnectionsError: new Error('db unavailable'),
        });

        const developer = buildProjectRoleUser(
            DEV_UUID,
            ProjectMemberRole.DEVELOPER,
        );

        await service.duplicateAppsForPreview(
            developer,
            SOURCE_PROJECT_UUID,
            PREVIEW_PROJECT_UUID,
            SPACE_MAPPING,
        );

        expect(
            externalConnectionModel.copyConnectionsToProject,
        ).not.toHaveBeenCalled();
        expect(
            appModel.createWithVersion.mock.calls.map((call) => call[0].name),
        ).toEqual(['Independent Shared App']);
    });

    describe('promoteApp upstream authorization', () => {
        const makePromoteService = ({
            previewApp,
            upstreamApp,
            appLinksByAppId = {},
            upstreamConnBySlug = {},
            existingUpstreamSpaces = [],
            upstreamSpaceAccess,
            upstreamVerification = null,
        }: {
            previewApp: Omit<
                ReturnType<typeof makeApp>,
                'upstream_app_uuid'
            > & {
                upstream_app_uuid: string | null;
                registry_slug: string | null;
            };
            upstreamApp:
                | (ReturnType<typeof makeApp> & {
                      registry_slug: string | null;
                  })
                | null;
            appLinksByAppId?: Record<
                string,
                Array<{ alias: string; connection: ExternalConnection }>
            >;
            upstreamConnBySlug?: Record<string, ExternalConnection>;
            existingUpstreamSpaces?: Array<{ uuid: string; path: string }>;
            upstreamSpaceAccess?: {
                inheritsFromOrgOrProject: boolean;
                access: Array<{ userUuid: string; role: SpaceMemberRole }>;
            };
            upstreamVerification?: { verifiedBy: { userUuid: string } } | null;
        }) => {
            const appModel = {
                runInTransaction: vi.fn((fn: (trx: unknown) => unknown) =>
                    fn(undefined),
                ),
                getApp: vi.fn().mockResolvedValue(previewApp),
                findAppByUuid: vi.fn().mockResolvedValue(upstreamApp),
                getLatestReadyVersion: vi
                    .fn()
                    .mockResolvedValue(makeReadyVersion(previewApp.app_id)),
                getLatestVersion: vi.fn().mockResolvedValue({ version: 1 }),
                createVersion: vi.fn().mockResolvedValue({ version: 2 }),
                createWithVersion: vi.fn().mockResolvedValue({
                    app: { app_id: 'new-prod-app', slug: 'new-prod-app' },
                    version: { version: 1 },
                }),
                syncPromotedApp: vi.fn().mockResolvedValue(undefined),
                setUpstreamAppUuid: vi.fn().mockResolvedValue(undefined),
                updateStatusMessage: vi.fn().mockResolvedValue(undefined),
                updateVersionDataReferences: vi
                    .fn()
                    .mockResolvedValue(undefined),
                updateVersionConsumerDataReferences: vi
                    .fn()
                    .mockResolvedValue(undefined),
            };
            const externalConnectionModel = {
                listAppLinks: vi
                    .fn()
                    .mockImplementation(
                        async (appId: string) => appLinksByAppId[appId] ?? [],
                    ),
                findBySlug: vi
                    .fn()
                    .mockImplementation(
                        async (_proj: string, _org: string, slug: string) =>
                            upstreamConnBySlug[slug],
                    ),
                replaceAppLinks: vi.fn().mockResolvedValue(undefined),
            };
            const promoteService = {
                assertCanGetOrCreateUpstreamSpace: vi
                    .fn()
                    .mockResolvedValue(undefined),
                getOrCreateUpstreamSpace: vi
                    .fn()
                    .mockResolvedValue(SHARED_SPACE_UUID),
            };
            const contentVerificationModel = {
                getByContent: vi.fn().mockResolvedValue(upstreamVerification),
                unverify: vi.fn().mockResolvedValue(false),
            };
            const service = new AppGenerateService({
                agentActionLogModel: {
                    insert: vi.fn().mockResolvedValue(undefined),
                },
                aiCreditService: {
                    assertAiCreditsAvailable: async () => undefined,
                },
                lightdashConfig: { appRuntime: {} } as never,
                analytics: { track: vi.fn() } as never,
                analyticsModel: {} as never,
                catalogModel: {} as never,
                userModel: {} as never,
                appModel: appModel as never,
                featureFlagModel: {
                    get: vi.fn().mockResolvedValue({ enabled: true }),
                } as never,
                organizationSettingsModel: {} as never,
                organizationDesignModel: {
                    findInOrganization: vi.fn().mockResolvedValue(null),
                } as never,
                pinnedListModel: {} as never,
                projectModel: {
                    getSummary: vi
                        .fn()
                        .mockImplementation(async (projectUuid: string) =>
                            projectUuid === SOURCE_PROJECT_UUID
                                ? {
                                      organizationUuid: ORG_UUID,
                                      projectUuid: SOURCE_PROJECT_UUID,
                                      name: 'Production',
                                      type: ProjectType.DEFAULT,
                                      createdByUserUuid: ADMIN_UUID,
                                      upstreamProjectUuid: undefined,
                                  }
                                : {
                                      organizationUuid: ORG_UUID,
                                      projectUuid: PREVIEW_PROJECT_UUID,
                                      name: 'Preview',
                                      type: ProjectType.PREVIEW,
                                      createdByUserUuid: DEV_UUID,
                                      upstreamProjectUuid: SOURCE_PROJECT_UUID,
                                  },
                        ),
                } as never,
                projectParametersModel: {} as never,
                spaceModel: {
                    getSpaceSummary: vi.fn().mockResolvedValue({
                        name: 'Shared',
                        path: 'shared',
                    }),
                    find: vi.fn().mockResolvedValue(existingUpstreamSpaces),
                } as never,
                savedChartModel: {} as never,
                schedulerClient: {} as never,
                savedChartService: {} as never,
                spacePermissionService: {
                    resolveAccess: vi.fn().mockImplementation(
                        async (
                            _userUuid: string,
                            target: {
                                type: string;
                                spaceUuid?: string;
                                appUuid?: string;
                            },
                        ) => {
                            if (
                                target.type === 'space' &&
                                upstreamSpaceAccess
                            ) {
                                return {
                                    organizationUuid: ORG_UUID,
                                    projectUuid: SOURCE_PROJECT_UUID,
                                    inheritsFromOrgOrProject:
                                        upstreamSpaceAccess.inheritsFromOrgOrProject,
                                    access: upstreamSpaceAccess.access,
                                    admins: [],
                                    directOnly: false,
                                };
                            }
                            return {
                                organizationUuid: ORG_UUID,
                                projectUuid:
                                    target.appUuid === previewApp.app_id
                                        ? PREVIEW_PROJECT_UUID
                                        : SOURCE_PROJECT_UUID,
                                inheritsFromOrgOrProject: true,
                                access: [],
                                admins: [],
                                directOnly: false,
                            };
                        },
                    ),
                } as never,
                coderService: {} as never,
                documentService: {} as never,
                composerChartService: {} as never,
                dashboardService: {} as never,
                projectService: {} as never,
                promoteService: promoteService as never,
                externalConnectionModel: externalConnectionModel as never,
                sandboxRegistryModel: {} as never,
                orgAiCopilotConfigResolver: {} as never,
                sandboxManager: null,
                appRuntimeS3: null,
                appThumbnailClient: buildAppThumbnailClientMock(),
                chartRegistryClient: {} as never,
                contentDraftModel: {} as never,
                contentVerificationModel: contentVerificationModel as never,
            });
            vi.spyOn(
                service as unknown as { getS3Client: () => unknown },
                'getS3Client',
            ).mockReturnValue({ client: {}, bucket: 'test-bucket' });
            const copyS3Spy = vi
                .spyOn(
                    AppGenerateService as unknown as {
                        copyVersionS3Prefix: () => Promise<string[]>;
                    },
                    'copyVersionS3Prefix',
                )
                .mockResolvedValue([]);
            copyS3Spy.mockClear();
            return {
                service,
                appModel,
                externalConnectionModel,
                promoteService,
                contentVerificationModel,
                copyS3Spy,
            };
        };

        it('refuses promoting onto an upstream app the developer can only view', async () => {
            const previewApp = {
                ...makeApp({
                    app_id: 'preview-shared-app',
                    name: 'Shared App',
                    space_uuid: PREVIEW_SHARED_SPACE_UUID,
                    created_by_user_uuid: ADMIN_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: 'upstream-shared-app',
                registry_slug: null,
            };
            const upstreamApp = {
                ...makeApp({
                    app_id: 'upstream-shared-app',
                    name: 'Shared App',
                    space_uuid: SHARED_SPACE_UUID,
                    created_by_user_uuid: ADMIN_UUID,
                }),
                registry_slug: null,
            };
            const { service, appModel, promoteService, copyS3Spy } =
                makePromoteService({
                    previewApp,
                    upstreamApp,
                });
            const developer = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.DEVELOPER,
            );

            await expect(
                service.getPromoteAppDiff(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewApp.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            await expect(
                service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewApp.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(
                promoteService.getOrCreateUpstreamSpace,
            ).not.toHaveBeenCalled();
            expect(copyS3Spy).not.toHaveBeenCalled();
            expect(appModel.createVersion).not.toHaveBeenCalled();
        });

        it('refuses promoting a new admin-only or live-source connection link onto production while preserving existing links', async () => {
            const adminOnlyExisting = makeConnection({
                externalConnectionUuid: 'upstream-existing-conn',
                slug: 'existing-admin-conn',
                allowDataAppBuilderLinking: false,
            });
            const adminOnlyNew = makeConnection({
                externalConnectionUuid: 'upstream-new-conn',
                slug: 'new-admin-conn',
                allowDataAppBuilderLinking: false,
            });
            const liveSourceConn = makeConnection({
                externalConnectionUuid: 'upstream-live-conn',
                slug: 'live-conn',
                kind: 'live_source',
                allowDataAppBuilderLinking: true,
            });
            const previewApp = {
                ...makeApp({
                    app_id: 'preview-own-app',
                    name: 'Dev App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: 'upstream-own-app',
                registry_slug: null,
            };
            const upstreamApp = {
                ...makeApp({
                    app_id: 'upstream-own-app',
                    name: 'Dev App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                registry_slug: null,
            };
            const developer = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.DEVELOPER,
            );

            // Adding a new admin-only connection by slug must be rejected before S3/DB writes.
            const blocked = makePromoteService({
                previewApp,
                upstreamApp,
                appLinksByAppId: {
                    [previewApp.app_id]: [
                        {
                            alias: 'new-secret',
                            connection: {
                                ...adminOnlyNew,
                                externalConnectionUuid: 'preview-new-conn',
                            },
                        },
                    ],
                    [upstreamApp.app_id]: [
                        { alias: 'existing', connection: adminOnlyExisting },
                    ],
                },
                upstreamConnBySlug: {
                    'new-admin-conn': adminOnlyNew,
                },
            });
            await expect(
                blocked.service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewApp.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(blocked.copyS3Spy).not.toHaveBeenCalled();
            expect(blocked.appModel.createVersion).not.toHaveBeenCalled();

            // Create-new path has no upstreamApp so every link requires view:ExternalConnection.
            const blockedCreate = makePromoteService({
                previewApp: { ...previewApp, upstream_app_uuid: null },
                upstreamApp: null,
                appLinksByAppId: {
                    [previewApp.app_id]: [
                        {
                            alias: 'new-secret',
                            connection: {
                                ...adminOnlyNew,
                                externalConnectionUuid: 'preview-new-conn',
                            },
                        },
                    ],
                },
                upstreamConnBySlug: {
                    'new-admin-conn': adminOnlyNew,
                },
            });
            await expect(
                blockedCreate.service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewApp.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(blockedCreate.copyS3Spy).not.toHaveBeenCalled();

            // Live source slug resolution is rejected with ParameterError.
            const blockedLive = makePromoteService({
                previewApp: { ...previewApp, upstream_app_uuid: null },
                upstreamApp: null,
                appLinksByAppId: {
                    [previewApp.app_id]: [
                        {
                            alias: 'live',
                            connection: {
                                ...liveSourceConn,
                                externalConnectionUuid: 'preview-live-conn',
                            },
                        },
                    ],
                },
                upstreamConnBySlug: {
                    'live-conn': liveSourceConn,
                },
            });
            await expect(
                blockedLive.service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewApp.app_id,
                ),
            ).rejects.toThrow(ParameterError);
            expect(blockedLive.copyS3Spy).not.toHaveBeenCalled();

            // Keeping an existing link already on the managed upstream app succeeds and passes the exempt set for atomic re-verification.
            const allowed = makePromoteService({
                previewApp,
                upstreamApp,
                appLinksByAppId: {
                    [previewApp.app_id]: [
                        {
                            alias: 'existing',
                            connection: {
                                ...adminOnlyExisting,
                                externalConnectionUuid: 'preview-existing-conn',
                            },
                        },
                    ],
                    [upstreamApp.app_id]: [
                        { alias: 'existing', connection: adminOnlyExisting },
                    ],
                },
                upstreamConnBySlug: {
                    'existing-admin-conn': adminOnlyExisting,
                },
            });
            await expect(
                allowed.service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewApp.app_id,
                ),
            ).resolves.toMatchObject({ action: 'update' });
            expect(
                allowed.externalConnectionModel.replaceAppLinks,
            ).toHaveBeenCalledWith(
                upstreamApp.app_id,
                [
                    {
                        externalConnectionUuid:
                            adminOnlyExisting.externalConnectionUuid,
                        alias: 'existing',
                    },
                ],
                {
                    requireExistingConnectionUuids: new Set([
                        adminOnlyExisting.externalConnectionUuid,
                    ]),
                    trx: undefined,
                },
            );
        });

        it('refuses promoting into an existing upstream space the developer cannot manage and refuses mutating a verified upstream app', async () => {
            const developer = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.DEVELOPER,
            );
            const previewSpacedApp = {
                ...makeApp({
                    app_id: 'preview-spaced-app',
                    name: 'Dev Spaced App',
                    space_uuid: PREVIEW_SHARED_SPACE_UUID,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: null,
                registry_slug: null,
            };

            const blockedSpace = makePromoteService({
                previewApp: previewSpacedApp,
                upstreamApp: null,
                existingUpstreamSpaces: [
                    { uuid: PRIVATE_SPACE_UUID, path: 'shared' },
                ],
                upstreamSpaceAccess: {
                    inheritsFromOrgOrProject: false,
                    access: [
                        {
                            userUuid: DEV_UUID,
                            role: SpaceMemberRole.VIEWER,
                        },
                    ],
                },
            });
            await expect(
                blockedSpace.service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewSpacedApp.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(
                blockedSpace.promoteService.getOrCreateUpstreamSpace,
            ).not.toHaveBeenCalled();
            expect(blockedSpace.copyS3Spy).not.toHaveBeenCalled();

            // Verified upstream app blocks promotion for callers who lack permission to mutate verified content.
            const editor = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.EDITOR,
            );
            const previewOwn = {
                ...makeApp({
                    app_id: 'preview-verified-app',
                    name: 'Verified App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: 'upstream-verified-app',
                registry_slug: null,
            };
            const upstreamVerified = {
                ...makeApp({
                    app_id: 'upstream-verified-app',
                    name: 'Verified App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                registry_slug: null,
            };
            const blockedVerified = makePromoteService({
                previewApp: previewOwn,
                upstreamApp: upstreamVerified,
                upstreamVerification: {
                    verifiedBy: { userUuid: ADMIN_UUID },
                },
            });
            await expect(
                blockedVerified.service.promoteApp(
                    editor,
                    PREVIEW_PROJECT_UUID,
                    previewOwn.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(blockedVerified.copyS3Spy).not.toHaveBeenCalled();
        });

        it('does not delete committed S3 objects or fail promotion when post-commit status update throws', async () => {
            const developer = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.DEVELOPER,
            );
            const previewOwn = {
                ...makeApp({
                    app_id: 'preview-postcommit-app',
                    name: 'Post Commit App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: 'upstream-postcommit-app',
                registry_slug: null,
            };
            const upstreamOwn = {
                ...makeApp({
                    app_id: 'upstream-postcommit-app',
                    name: 'Post Commit App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                registry_slug: null,
            };
            const scenario = makePromoteService({
                previewApp: previewOwn,
                upstreamApp: upstreamOwn,
            });
            scenario.appModel.updateStatusMessage.mockRejectedValueOnce(
                new Error('status write failed'),
            );
            const cleanupSpy = vi.spyOn(
                scenario.service as unknown as {
                    cleanupRestoredS3Keys: () => Promise<void>;
                },
                'cleanupRestoredS3Keys',
            );

            await expect(
                scenario.service.promoteApp(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    previewOwn.app_id,
                ),
            ).resolves.toMatchObject({ action: 'update' });
            expect(cleanupSpy).not.toHaveBeenCalled();
        });

        it('rechecks verification under the app lock so concurrent verification blocks commit before S3 copy', async () => {
            const editor = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.EDITOR,
            );
            const previewOwn = {
                ...makeApp({
                    app_id: 'preview-race-verified',
                    name: 'Race Verified App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: 'upstream-race-verified',
                registry_slug: null,
            };
            const upstreamOwn = {
                ...makeApp({
                    app_id: 'upstream-race-verified',
                    name: 'Race Verified App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                registry_slug: null,
            };
            const scenario = makePromoteService({
                previewApp: previewOwn,
                upstreamApp: upstreamOwn,
            });
            // Unverified during initial preflight, then verified concurrently before transaction check.
            scenario.contentVerificationModel.getByContent
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce({
                    verifiedBy: { userUuid: ADMIN_UUID },
                });

            await expect(
                scenario.service.promoteApp(
                    editor,
                    PREVIEW_PROJECT_UUID,
                    previewOwn.app_id,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(scenario.copyS3Spy).not.toHaveBeenCalled();
            expect(scenario.appModel.createVersion).not.toHaveBeenCalled();
            expect(
                scenario.contentVerificationModel.unverify,
            ).not.toHaveBeenCalled();
        });

        it('aborts dashboard promotion before promoting earlier apps when a later app has an unauthorized link', async () => {
            const developer = buildProjectRoleUser(
                DEV_UUID,
                ProjectMemberRole.DEVELOPER,
            );
            const firstApp = {
                ...makeApp({
                    app_id: 'preview-dash-app-1',
                    name: 'Allowed App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: null,
                registry_slug: null,
            };
            const secondApp = {
                ...makeApp({
                    app_id: 'preview-dash-app-2',
                    name: 'Blocked App',
                    space_uuid: null,
                    created_by_user_uuid: DEV_UUID,
                }),
                project_uuid: PREVIEW_PROJECT_UUID,
                upstream_app_uuid: null,
                registry_slug: null,
            };
            const adminConn = makeConnection({
                externalConnectionUuid: 'upstream-admin-conn',
                slug: 'admin-only-slug',
                allowDataAppBuilderLinking: false,
            });
            const scenario = makePromoteService({
                previewApp: firstApp,
                upstreamApp: null,
                appLinksByAppId: {
                    [secondApp.app_id]: [
                        {
                            alias: 'secret',
                            connection: {
                                ...adminConn,
                                externalConnectionUuid: 'preview-admin-conn',
                            },
                        },
                    ],
                },
                upstreamConnBySlug: { 'admin-only-slug': adminConn },
            });
            (
                scenario.appModel as unknown as {
                    findApp: ReturnType<typeof vi.fn>;
                }
            ).findApp = vi
                .fn()
                .mockImplementation(async (appUuid: string) =>
                    appUuid === firstApp.app_id ? firstApp : secondApp,
                );
            const promoteSpy = vi.spyOn(scenario.service, 'promoteApp');

            await expect(
                scenario.service.promoteAppsForDashboard(
                    developer,
                    PREVIEW_PROJECT_UUID,
                    [firstApp.app_id, secondApp.app_id],
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(promoteSpy).not.toHaveBeenCalled();
        });
    });
});
