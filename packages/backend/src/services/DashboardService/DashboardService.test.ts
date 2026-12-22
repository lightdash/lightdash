import { Ability } from '@casl/ability';
import {
    ContentType,
    DashboardControlRefKind,
    DashboardTileTypes,
    defineUserAbility,
    FilterOperator,
    ForbiddenError,
    JobPriority,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    PossibleAbilities,
    ProjectMemberRole,
    SCHEDULER_TASKS,
    SchedulerFormat,
    SessionUser,
    SpaceMemberRole,
    SupportedDbtAdapter,
    ThresholdOperator,
    type Account,
    type ContentVerificationInfo,
    type Dashboard,
    type DashboardChartTile,
    type DashboardControlRef,
    type DashboardFilterRule,
    type DashboardParameterControl,
    type DashboardTile,
    type Explore,
    type UpdateDashboard,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { fromSession } from '../../auth/account/account';
import { SlackClient } from '../../clients/Slack/SlackClient';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { AnalyticsModel } from '../../models/AnalyticsModel';
import type { CatalogModel } from '../../models/CatalogModel/CatalogModel';
import {
    type ComposerChartModel,
    type ComposerChartRollbackPipeline,
} from '../../models/ComposerChartModel';
import { ContentVerificationModel } from '../../models/ContentVerificationModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { OrganizationMemberProfileModel } from '../../models/OrganizationMemberProfileModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { PinnedListModel } from '../../models/PinnedListModel';
import type { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SavedSqlModel } from '../../models/SavedSqlModel';
import { SchedulerModel } from '../../models/SchedulerModel';
import { SearchModel } from '../../models/SearchModel';
import { SpaceModel } from '../../models/SpaceModel';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import type { ProjectService } from '../ProjectService/ProjectService';
import { SavedChartService } from '../SavedChartsService/SavedChartService';
import type { SchedulerService } from '../SchedulerService/SchedulerService';
import {
    SpacePermissionService,
    type AccessTarget,
    type SpaceAccessContextForCasl,
} from '../SpaceService/SpacePermissionService';
import { DashboardService } from './DashboardService';
import {
    chart,
    createDashboard,
    createDashboardWithSlug,
    createDashboardWithTileIds,
    dashboard,
    dashboardsDetails,
    privateSpace,
    publicSpace,
    space,
    updateDashboard,
    updateDashboardDetailsAndTiles,
    updateDashboardTiles,
    updateDashboardTilesWithIds,
    user,
} from './DashboardService.mock';

const dashboardModel = {
    getAllByProject: vi.fn(async () => dashboardsDetails),

    getByIdOrSlug: vi.fn(async () => dashboard),

    moveToSpace: vi.fn(async () => undefined),

    create: vi.fn(async () => dashboard),

    update: vi.fn(async () => dashboard),

    permanentDelete: vi.fn(async () => dashboard),

    softDelete: vi.fn(async () => dashboard),

    addVersion: vi.fn(async () => dashboard),
    lockForVersioning: vi.fn(),

    getVersionByUuid: vi.fn(
        async (): Promise<Dashboard | undefined> => undefined,
    ),

    getOrphanedCharts: vi.fn(async () => []),

    getDashboardOwnedChartsUsingMetric: vi.fn(
        async (): Promise<{ uuid: string; name: string }[]> => [],
    ),

    updateLatestVersionConfig: vi.fn(async () => undefined),

    getDashboardsSummaryByOwner: vi.fn(async () => ({
        totalCount: 2,
        byProject: [
            {
                projectUuid: 'projectUuid',
                projectName: 'Jaffle shop',
                count: 2,
            },
        ],
    })),

    updateOwnerByUser: vi.fn(async () => 2),
};

const spaceModel = {
    getSpaceSummary: vi.fn(async () => publicSpace),
    get: vi.fn(async () => publicSpace),
    find: vi.fn(async ({ spaceUuids }: { spaceUuids: string[] }) =>
        spaceUuids.map((uuid) => ({ ...publicSpace, uuid })),
    ),
};
const analyticsModel = {
    addDashboardViewEvent: vi.fn(async () => null),
};
const savedChartModel = {
    get: vi.fn(async () => chart),
    transaction: vi.fn(async (cb: (tx: never) => Promise<void>) =>
        cb(undefined as never),
    ),
    createVersion: vi.fn(async () => chart),
    create: vi.fn(async () => ({ ...chart, uuid: 'duplicated-chart-uuid' })),
    permanentDelete: vi.fn(async () => ({
        uuid: 'chart_uuid',
        projectUuid: 'project_uuid',
    })),
    getInfoForAvailableFilters: vi.fn(async () => []),
};
const savedSqlModel = {
    getByUuid: vi.fn(async () => ({
        space: {
            uuid: publicSpace.uuid,
        },
    })),
};

const projectService = {
    getCustomMetricsNeedingPermission: vi.fn<
        ProjectService['getCustomMetricsNeedingPermission']
    >(async () => []),
};

const projectModel = {
    getExploreFromCache: vi.fn<ProjectModel['getExploreFromCache']>(),
    getCachedExploreNames: vi.fn(async () => []),
    get: vi.fn(async () => ({ schedulerTimezone: 'UTC' })),
};

const schedulerModel = {
    getScheduler: vi.fn(),
    getProjectSchedulerRuns: vi.fn(),
    getSchedulers: vi.fn(),
    createScheduler: vi.fn(),
};

const slackClient = {
    joinChannels: vi.fn(async () => undefined),
};

const schedulerClient = {
    generateDailyJobsForScheduler: vi.fn(async () => undefined),
    scheduleTask: vi.fn(async () => ({ jobId: 'jobId' })),
};

const dashboardChartsResult = {
    dashboardName: dashboard.name,
    charts: [],
    pagination: {
        page: 1,
        pageSize: 20,
        totalResults: 0,
        totalPageCount: 0,
    },
};

const searchModel = {
    getDashboardCharts: vi.fn(async () => dashboardChartsResult),
};

const contentAsCodeProjectSettingsModel = { get: vi.fn() };
const contentAsCodeSnapshotModel = { get: vi.fn() };

const organizationMemberProfileModel = {
    getOrganizationMemberByUuid: vi.fn(async () => ({
        organizationUuid: user.organizationUuid,
        userUuid: 'target-user-uuid',
    })),
};

const contentVerificationModel = {
    getByContentUuids: vi.fn(
        async (): Promise<Map<string, ContentVerificationInfo>> => new Map(),
    ),
    getByContent: vi.fn(
        async (): Promise<ContentVerificationInfo | null> => null,
    ),
    unverify: vi.fn(async () => undefined),
};

const spaceContexts: Record<
    string,
    Omit<SpaceAccessContextForCasl, 'admins'>
> = {
    [space.space_uuid]: {
        organizationUuid: space.organization_uuid,
        projectUuid: publicSpace.projectUuid,
        inheritsFromOrgOrProject: space.inherit_parent_permissions,
        access: [],
    },
    [privateSpace.uuid]: {
        organizationUuid: privateSpace.organizationUuid,
        projectUuid: privateSpace.projectUuid,
        inheritsFromOrgOrProject: privateSpace.inheritParentPermissions,
        access: [],
    },
    [publicSpace.uuid]: {
        organizationUuid: publicSpace.organizationUuid,
        projectUuid: publicSpace.projectUuid,
        inheritsFromOrgOrProject: publicSpace.inheritParentPermissions,
        access: publicSpace.access,
    },
};

const lookupSpaceContext = (spaceUuid: string) => {
    if (spaceUuid === space.space_uuid) {
        return spaceContexts[space.space_uuid];
    }
    if (spaceUuid === privateSpace.uuid) {
        return spaceContexts[privateSpace.uuid];
    }
    return spaceContexts[publicSpace.uuid];
};

const spacePermissionService = {
    resolveAccess: vi.fn(async (_userUuid: string, target: AccessTarget) => ({
        ...lookupSpaceContext(target.spaceUuid ?? ''),
        directOnly: false,
    })),
    resolveAccessBatch: vi.fn(
        async (_userUuid: string, targets: { spaceUuid: string }[]) =>
            targets.map((target) => ({
                target,
                context: {
                    ...lookupSpaceContext(target.spaceUuid),
                    directOnly: false,
                },
            })),
    ),
    getFirstViewableSpaceUuid: vi.fn(async () => publicSpace.uuid),
};

const catalogModel = {
    findTablesCachedExploreUuid: vi.fn(async () => ({})),
    updateFieldsChartUsage: vi.fn(async () => undefined),
};

const composerChartModel = {
    deleteOrphans: vi.fn(async () => {}),
    findOwnedByDashboard: vi.fn(async (): Promise<string[]> => []),
    findLiveInSpaces: vi.fn(async (): Promise<string[]> => []),
    lockRollbackPipelines: vi.fn(
        async (): Promise<ComposerChartRollbackPipeline[]> => [],
    ),
    rollbackToDashboardVersion: vi.fn(async () => {}),
};
const composerChartService = {
    getParameterReferences: vi.fn(),
    assertCanRestore: vi.fn(async () => {}),
};

const featureFlagModel = { get: vi.fn().mockResolvedValue({ enabled: false }) };

vi.spyOn(analyticsMock, 'track');
describe('DashboardService', () => {
    const projectUuid = 'projectUuid';
    const { uuid: dashboardUuid } = dashboard;
    const service = new DashboardService({
        featureFlagModel,
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        getComposerChartService: () => composerChartService,
        lightdashConfig: lightdashConfigMock,
        analytics: analyticsMock,
        dashboardModel: dashboardModel as unknown as DashboardModel,
        spaceModel: spaceModel as unknown as SpaceModel,
        analyticsModel: analyticsModel as unknown as AnalyticsModel,
        pinnedListModel: {} as PinnedListModel,
        schedulerModel: schedulerModel as unknown as SchedulerModel,
        searchModel: searchModel as unknown as SearchModel,
        schedulerService: {
            softDeleteByDashboardUuid: vi.fn(),
        } as unknown as SchedulerService,
        savedChartModel: savedChartModel as unknown as SavedChartModel,
        savedSqlModel: savedSqlModel as unknown as SavedSqlModel,
        composerChartModel: composerChartModel as unknown as ComposerChartModel,
        savedChartService: {
            assertCanRestoreAt: vi.fn().mockResolvedValue([]),
            lockCheckedRestores: vi.fn(),
        } as unknown as SavedChartService,
        projectModel: projectModel as unknown as ProjectModel,
        slackClient: slackClient as unknown as SlackClient,
        schedulerClient: schedulerClient as unknown as SchedulerClient,
        contentAsCodeProjectSettingsModel:
            contentAsCodeProjectSettingsModel as never,
        contentAsCodeSnapshotModel: contentAsCodeSnapshotModel as never,
        contentDraftModel: {
            findOpenDraft: vi.fn(),
            listOpenForContent: vi.fn(async () => []),
        } as never,
        catalogModel: catalogModel as unknown as CatalogModel,
        organizationModel: {
            findColorPalette: vi.fn(async () => null),
        } as unknown as OrganizationModel,
        organizationMemberProfileModel:
            organizationMemberProfileModel as unknown as OrganizationMemberProfileModel,
        spacePermissionService:
            spacePermissionService as unknown as SpacePermissionService,
        projectService: projectService as never,
        contentVerificationModel:
            contentVerificationModel as unknown as ContentVerificationModel,
    });
    afterEach(() => {
        vi.clearAllMocks();
    });

    test('duplicates dashboard charts from the original slug base', async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (service as any).duplicateChartForDashboard({
            chartUuid: chart.uuid,
            projectUuid,
            dashboardUuid,
            user,
        });

        expect(savedChartModel.get).toHaveBeenCalledWith(
            chart.uuid,
            undefined,
            { projectUuid },
        );
        expect(savedChartModel.create).toHaveBeenCalledWith(
            projectUuid,
            user.userUuid,
            expect.objectContaining({
                slug: chart.slug,
                dashboardUuid,
            }),
            null,
            expect.any(Function),
        );
    });

    test('refuses to duplicate a source chart the user cannot view', async () => {
        const userWithoutChartAccess = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                { subject: 'Dashboard', action: ['view', 'update'] },
            ]),
        };

        await expect(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (service as any).duplicateChartForDashboard({
                chartUuid: chart.uuid,
                projectUuid,
                dashboardUuid,
                user: userWithoutChartAccess,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(savedChartModel.create).not.toHaveBeenCalled();
    });

    test('a dashboard grant does not authorize copying the chart into a different dashboard', async () => {
        const grantOnlyUser = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                {
                    subject: 'SavedChart',
                    action: ['view'],
                    conditions: {
                        access: { $elemMatch: { userUuid: user.userUuid } },
                    },
                },
            ]),
        };
        savedChartModel.get.mockResolvedValueOnce({
            ...chart,
            dashboardUuid: 'other-dashboard-uuid',
            spaceUuid: privateSpace.uuid,
        });
        // The user holds a viewer grant on the chart's owning dashboard; the
        // grant must still not authorize copying it into another dashboard.
        spacePermissionService.resolveAccess.mockImplementationOnce(
            async (_userUuid: string, target: AccessTarget) => {
                const targetDashboardUuid =
                    target.type === 'dashboard'
                        ? target.dashboardUuid
                        : undefined;
                return {
                    ...spaceContexts[privateSpace.uuid],
                    access:
                        targetDashboardUuid === 'other-dashboard-uuid'
                            ? [
                                  {
                                      userUuid: user.userUuid,
                                      role: SpaceMemberRole.VIEWER,
                                      hasDirectAccess: true,
                                      grantedVia: 'dashboard',
                                  },
                              ]
                            : [],
                    directOnly: targetDashboardUuid === 'other-dashboard-uuid',
                } as never;
            },
        );

        await expect(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (service as any).duplicateChartForDashboard({
                chartUuid: chart.uuid,
                projectUuid,
                dashboardUuid,
                user: grantOnlyUser,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(spacePermissionService.resolveAccess).toHaveBeenCalledWith(
            user.userUuid,
            {
                type: 'space',
                spaceUuid: privateSpace.uuid,
            },
        );
        expect(savedChartModel.create).not.toHaveBeenCalled();
    });

    test('a dashboard grant authorizes duplication within the owning dashboard', async () => {
        const grantOnlyUser = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                {
                    subject: 'SavedChart',
                    action: ['view'],
                    conditions: {
                        access: { $elemMatch: { userUuid: user.userUuid } },
                    },
                },
            ]),
        };
        savedChartModel.get.mockResolvedValueOnce({
            ...chart,
            spaceUuid: privateSpace.uuid,
        });
        spacePermissionService.resolveAccess.mockResolvedValueOnce({
            ...spaceContexts[privateSpace.uuid],
            access: [
                {
                    userUuid: user.userUuid,
                    role: SpaceMemberRole.VIEWER,
                    hasDirectAccess: true,
                    grantedVia: 'dashboard',
                },
            ],
            directOnly: true,
        } as never);

        await expect(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (service as any).duplicateChartForDashboard({
                chartUuid: chart.uuid,
                projectUuid,
                dashboardUuid,
                user: grantOnlyUser,
            }),
        ).resolves.toBe('duplicated-chart-uuid');
        expect(spacePermissionService.resolveAccess).toHaveBeenCalledWith(
            user.userUuid,
            {
                type: 'dashboard',
                dashboardUuid,
                spaceUuid: privateSpace.uuid,
            },
        );
    });

    test('enriches the existing dashboard event from the authorized result', async () => {
        const { track } = analyticsMock;
        await service.getByIdOrSlug(user, dashboard.uuid);
        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard.view',
                userId: user.userUuid,
                properties: expect.objectContaining({
                    dashboardSlug: dashboard.slug,
                }),
            }),
            expect.objectContaining({
                contentId: dashboard.uuid,
                contentName: dashboard.name,
                context: 'backend',
                actorType: 'user',
            }),
        );
    });

    test('should get dashboard by uuid', async () => {
        const result = await service.getByIdOrSlug(user, dashboard.uuid);

        expect(result).toEqual({
            ...dashboard,
            inheritsFromOrgOrProject: dashboard.inheritsFromOrgOrProject,
        });
        expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledTimes(1);
        expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledWith(
            dashboard.uuid,
            { projectUuid: undefined },
        );
    });

    test('loads a private dashboard through a direct grant without exposing its space name', async () => {
        const directViewer = {
            ...user,
            ability: defineUserAbility(
                { ...user, organizationUuid: 'another-org-uuid' },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.VIEWER,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };
        const privateDashboard = {
            ...dashboard,
            spaceUuid: privateSpace.uuid,
            spaceName: 'Private finance',
        };
        dashboardModel.getByIdOrSlug.mockResolvedValueOnce(privateDashboard);
        spacePermissionService.resolveAccess.mockResolvedValueOnce({
            ...spaceContexts[privateSpace.uuid],
            access: [
                {
                    userUuid: user.userUuid,
                    role: SpaceMemberRole.VIEWER,
                    hasDirectAccess: true,
                    projectRole: undefined,
                    inheritedRole: undefined,
                    inheritedFrom: undefined,
                },
            ],
            directOnly: true,
        } as never);

        const result = await service.getByIdOrSlug(
            directViewer,
            privateDashboard.uuid,
        );

        expect(result).toMatchObject({
            uuid: privateDashboard.uuid,
            spaceUuid: privateSpace.uuid,
            spaceName: 'Private finance',
            access: [
                expect.objectContaining({
                    userUuid: user.userUuid,
                    role: SpaceMemberRole.VIEWER,
                    hasDirectAccess: true,
                }),
            ],
        });
        expect(spacePermissionService.resolveAccess).toHaveBeenCalledWith(
            user.userUuid,
            {
                type: 'dashboard',
                dashboardUuid: privateDashboard.uuid,
                spaceUuid: privateSpace.uuid,
            },
        );
    });

    test('denies the same private dashboard without a direct grant', async () => {
        const outsider = {
            ...user,
            ability: defineUserAbility(
                { ...user, organizationUuid: 'another-org-uuid' },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.VIEWER,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };
        dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
            ...dashboard,
            spaceUuid: privateSpace.uuid,
        });
        spacePermissionService.resolveAccess.mockResolvedValueOnce({
            ...spaceContexts[privateSpace.uuid],
            directOnly: false,
        });

        await expect(
            service.getByIdOrSlug(outsider, dashboard.uuid),
        ).rejects.toThrow(ForbiddenError);
    });

    describe('dashboard access uses the dashboard organization', () => {
        const orgManager: SessionUser = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                {
                    subject: 'Dashboard',
                    action: ['update'],
                    conditions: { organizationUuid: user.organizationUuid },
                },
            ]),
        };

        test('rejects an organization manager for a dashboard of another organization', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                organizationUuid: 'another-org-uuid',
            });

            await expect(
                service.hasAccess(
                    'update',
                    { user: orgManager, projectUuid: dashboard.projectUuid },
                    { dashboardUuid: dashboard.uuid },
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        test('does not move a dashboard of another organization', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                organizationUuid: 'another-org-uuid',
            });

            await expect(
                service.moveToSpace(orgManager, {
                    projectUuid: dashboard.projectUuid,
                    itemUuid: dashboard.uuid,
                    targetSpaceUuid: publicSpace.uuid,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(dashboardModel.moveToSpace).not.toHaveBeenCalled();
        });

        test('allows an organization manager for a dashboard of their own organization', async () => {
            await expect(
                service.hasAccess(
                    'update',
                    { user: orgManager, projectUuid: dashboard.projectUuid },
                    { dashboardUuid: dashboard.uuid },
                ),
            ).resolves.toBeUndefined();
        });
    });

    test.each([SchedulerFormat.IMAGE, SchedulerFormat.PDF] as const)(
        'should forward applied parameters when exporting %s',
        async (format) => {
            await service.scheduleExportContent(
                fromSession(user),
                dashboard.uuid,
                {
                    format,
                    parameters: { region: 'APAC' },
                },
            );

            expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
                SCHEDULER_TASKS.EXPORT_CONTENT,
                expect.objectContaining({
                    format,
                    parameters: { region: 'APAC' },
                }),
                JobPriority.HIGH,
            );
        },
    );

    const embedExportAccount = () => {
        const sessionAccount = fromSession(user);
        return {
            ...sessionAccount,
            isJwtUser: () => true,
            authentication: { type: 'jwt', source: 'encoded-jwt' },
            user: {
                ...sessionAccount.user,
                type: 'anonymous',
                id: 'external::user-1',
                // Mirrors the grant embed JWTs get from canExportDashboardCsv:
                // manage ExportCsv scoped to the token's dashboard.
                ability: new Ability<PossibleAbilities>([
                    {
                        subject: 'ExportCsv',
                        action: 'manage',
                        conditions: {
                            'metadata.dashboardUuid': dashboard.uuid,
                        },
                    },
                ]),
            },
        } as unknown as Account;
    };

    test.each([SchedulerFormat.IMAGE, SchedulerFormat.PDF] as const)(
        'should reject %s export without dashboard access',
        async (format) => {
            const account = fromSession({
                ...user,
                ability: new Ability<PossibleAbilities>([]),
            });

            await expect(
                service.scheduleExportContent(account, dashboard.uuid, {
                    format,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(schedulerClient.scheduleTask).not.toHaveBeenCalled();
        },
    );

    test('should carry the encoded JWT when an embed token exports content', async () => {
        await service.scheduleExportContent(
            embedExportAccount(),
            dashboard.uuid,
            {
                format: SchedulerFormat.CSV,
            },
        );

        expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
            SCHEDULER_TASKS.EXPORT_CONTENT,
            expect.objectContaining({
                encodedJwt: 'encoded-jwt',
                userUuid: 'external::user-1',
            }),
            JobPriority.HIGH,
        );
    });

    test.each([SchedulerFormat.IMAGE, SchedulerFormat.PDF] as const)(
        'should reject an embed token exporting content as %s',
        async (format) => {
            await expect(
                service.scheduleExportContent(
                    embedExportAccount(),
                    dashboard.uuid,
                    {
                        format,
                    },
                ),
            ).rejects.toThrowError(ForbiddenError);
        },
    );

    test.each([
        [SchedulerFormat.PDF, 'pdf'],
        [SchedulerFormat.IMAGE, 'images'],
    ] as const)(
        'should schedule an embed %s export when the token can export the dashboard as it',
        async (format, exportType) => {
            const account = embedExportAccount();
            (account.user as { ability: Ability<PossibleAbilities> }).ability =
                new Ability<PossibleAbilities>([
                    {
                        subject: 'Dashboard',
                        action: 'export',
                        conditions: {
                            type: exportType,
                            'metadata.dashboardUuid': dashboard.uuid,
                        },
                    },
                ]);

            await service.scheduleExportContent(account, dashboard.uuid, {
                format,
                selectedTabs: ['tab-uuid'],
            });

            expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
                SCHEDULER_TASKS.EXPORT_CONTENT,
                expect.objectContaining({
                    format,
                    encodedJwt: 'encoded-jwt',
                    selectedTabs: ['tab-uuid'],
                }),
                JobPriority.HIGH,
            );
        },
    );

    test('should reject an embed image export for a token with only the PDF grant', async () => {
        const account = embedExportAccount();
        (account.user as { ability: Ability<PossibleAbilities> }).ability =
            new Ability<PossibleAbilities>([
                {
                    subject: 'Dashboard',
                    action: 'export',
                    conditions: {
                        type: 'pdf',
                        'metadata.dashboardUuid': dashboard.uuid,
                    },
                },
            ]);

        await expect(
            service.scheduleExportContent(account, dashboard.uuid, {
                format: SchedulerFormat.IMAGE,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(schedulerClient.scheduleTask).not.toHaveBeenCalled();
    });

    test('throws when an embed write token saves a SQL chart from outside the write space', async () => {
        const embedWriteAccount = {
            isJwtUser: () => true,
            embedWriteUser: user,
            authentication: {
                type: 'jwt',
                data: {
                    writeActions: {
                        spaceUuid: publicSpace.uuid,
                    },
                },
            },
        } as unknown as Account;
        const updateDashboardWithSqlTile: UpdateDashboard = {
            tiles: [
                {
                    uuid: 'sql-tile-uuid',
                    type: DashboardTileTypes.SQL_CHART,
                    x: 0,
                    y: 0,
                    h: 10,
                    w: 10,
                    tabUuid: undefined,
                    properties: {
                        savedSqlUuid: 'saved-sql-uuid',
                        title: 'SQL chart',
                        chartName: 'SQL chart',
                    },
                },
            ],
            filters: {
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            },
            tabs: [],
        };

        savedSqlModel.getByUuid.mockResolvedValueOnce({
            space: {
                uuid: privateSpace.uuid,
            },
        });

        await expect(
            service.updateFromAccount(
                embedWriteAccount,
                dashboard.uuid,
                updateDashboardWithSqlTile,
                { projectUuid: dashboard.projectUuid },
            ),
        ).rejects.toThrowError(ForbiddenError);

        expect(dashboardModel.update).not.toHaveBeenCalled();
    });

    describe('embed multiple write spaces', () => {
        const secondWriteSpaceUuid = 'second-write-space-uuid';
        const multiSpaceAccount = {
            isJwtUser: () => true,
            embedWriteUser: user,
            authentication: {
                type: 'jwt',
                data: {
                    content: { type: 'dashboard' },
                    writeActions: {
                        writeSpaceUuids: [
                            dashboard.spaceUuid,
                            secondWriteSpaceUuid,
                        ],
                    },
                },
            },
        } as unknown as Account;

        test('allows updating a dashboard in a non-default write space', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                spaceUuid: secondWriteSpaceUuid,
            });

            await service.updateFromAccount(
                multiSpaceAccount,
                dashboard.uuid,
                { name: 'Renamed' },
                { projectUuid: dashboard.projectUuid },
            );

            expect(dashboardModel.update).toHaveBeenCalled();
        });

        test('rejects updating a dashboard outside the write spaces', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                spaceUuid: 'other-space-uuid',
            });

            await expect(
                service.updateFromAccount(
                    multiSpaceAccount,
                    dashboard.uuid,
                    { name: 'Renamed' },
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(dashboardModel.update).not.toHaveBeenCalled();
        });

        test('rejects moving a dashboard outside the write spaces', async () => {
            await expect(
                service.updateFromAccount(
                    multiSpaceAccount,
                    dashboard.uuid,
                    { name: dashboard.name, spaceUuid: 'other-space-uuid' },
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(dashboardModel.update).not.toHaveBeenCalled();
        });

        test('rejects tokens whose write spaces are not all in the project', async () => {
            spaceModel.find.mockResolvedValueOnce([
                { ...publicSpace, uuid: dashboard.spaceUuid },
            ]);

            await expect(
                service.updateFromAccount(
                    multiSpaceAccount,
                    dashboard.uuid,
                    { name: 'Renamed' },
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
        });
    });

    describe('saves on a dashboard with a composer chart tile', () => {
        const embedWriteAccount = {
            isJwtUser: () => true,
            embedWriteUser: user,
            authentication: {
                type: 'jwt',
                data: {
                    content: { type: 'dashboard' },
                    writeActions: { spaceUuid: dashboard.spaceUuid },
                },
            },
        } as unknown as Account;
        const composerTile: DashboardTile = {
            uuid: 'composer-tile',
            type: DashboardTileTypes.COMPOSER_CHART,
            x: 6,
            y: 12,
            h: 9,
            w: 15,
            tabUuid: 'tab-2',
            properties: {
                title: 'Renamed',
                hideTitle: true,
                composerChartUuid: 'composer-chart',
                chartName: 'Composer chart',
            },
        };
        const dashboardWithComposerTile = {
            ...dashboard,
            tiles: [...dashboard.tiles, composerTile],
        };
        const saveWithoutComposerTile = (
            account: Account,
            clientShowsComposerChartTiles: boolean,
        ) =>
            service.updateFromAccount(
                account,
                dashboard.uuid,
                {
                    tiles: dashboard.tiles,
                    filters: dashboard.filters,
                    tabs: [{ uuid: 'tab-2', name: 'Tab 2', order: 0 }],
                },
                {
                    projectUuid: dashboard.projectUuid,
                    clientShowsComposerChartTiles,
                },
            );
        const getSavedTiles = () =>
            (
                dashboardModel.addVersion.mock.calls as unknown as [
                    string,
                    { tiles: DashboardTile[] },
                ][]
            )[0][1].tiles;

        beforeEach(() => {
            dashboardModel.getByIdOrSlug.mockResolvedValue(
                dashboardWithComposerTile,
            );
        });
        afterEach(() => {
            dashboardModel.getByIdOrSlug.mockImplementation(
                async () => dashboard,
            );
        });

        test('keeps the tile a client was not shown, and leaves it out of the response', async () => {
            const saved = await saveWithoutComposerTile(
                embedWriteAccount,
                false,
            );

            expect(getSavedTiles()).toEqual(dashboardWithComposerTile.tiles);
            expect(saved.tiles).toEqual(dashboard.tiles);
        });

        test('removes the tile when the client was shown it', async () => {
            await saveWithoutComposerTile(embedWriteAccount, true);

            expect(getSavedTiles()).toEqual(dashboard.tiles);
        });

        test('removes the tile on a save outside an embed, whatever the client', async () => {
            await saveWithoutComposerTile(fromSession(user, 'session'), false);

            expect(getSavedTiles()).toEqual(dashboard.tiles);
        });
    });

    describe('embed source spaces', () => {
        const sourceSpaceUuid = 'source-space-uuid';
        const buildEmbedWriteAccount = (sourceSpaceUuids?: string[]) =>
            ({
                isJwtUser: () => true,
                embedWriteUser: user,
                authentication: {
                    type: 'jwt',
                    data: {
                        content: { type: 'dashboard' },
                        writeActions: {
                            spaceUuid: dashboard.spaceUuid,
                            sourceSpaceUuids,
                        },
                    },
                },
            }) as unknown as Account;
        const buildChartTileUpdate = (
            tileUuid: string,
            savedChartUuid: string,
        ): UpdateDashboard => ({
            tiles: [
                {
                    uuid: tileUuid,
                    type: DashboardTileTypes.SAVED_CHART,
                    x: 0,
                    y: 0,
                    h: 10,
                    w: 10,
                    tabUuid: undefined,
                    properties: {
                        savedChartUuid,
                        title: 'chart',
                    },
                },
            ],
            filters: {
                dimensions: [],
                metrics: [],
                tableCalculations: [],
            },
            tabs: [],
        });

        test('allows referencing a chart from a source space', async () => {
            savedChartModel.get.mockResolvedValueOnce({
                ...chart,
                uuid: 'source-chart-uuid',
                spaceUuid: sourceSpaceUuid,
                dashboardUuid: null,
            });

            await service.updateFromAccount(
                buildEmbedWriteAccount([sourceSpaceUuid]),
                dashboard.uuid,
                buildChartTileUpdate('new-tile', 'source-chart-uuid'),
                { projectUuid: dashboard.projectUuid },
            );

            expect(spacePermissionService.resolveAccess).toHaveBeenCalledWith(
                user.userUuid,
                { type: 'space', spaceUuid: sourceSpaceUuid },
            );
            expect(dashboardModel.addVersion).toHaveBeenCalled();
        });

        test('rejects a chart from a space outside the token scope', async () => {
            savedChartModel.get.mockResolvedValueOnce({
                ...chart,
                uuid: 'other-chart-uuid',
                spaceUuid: 'other-space-uuid',
                dashboardUuid: null,
            });

            await expect(
                service.updateFromAccount(
                    buildEmbedWriteAccount([sourceSpaceUuid]),
                    dashboard.uuid,
                    buildChartTileUpdate('new-tile', 'other-chart-uuid'),
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(dashboardModel.addVersion).not.toHaveBeenCalled();
        });

        test('rejects a dashboard-owned chart from a source space', async () => {
            savedChartModel.get.mockResolvedValueOnce({
                ...chart,
                uuid: 'owned-chart-uuid',
                spaceUuid: sourceSpaceUuid,
                dashboardUuid: 'another-dashboard-uuid',
            });

            await expect(
                service.updateFromAccount(
                    buildEmbedWriteAccount([sourceSpaceUuid]),
                    dashboard.uuid,
                    buildChartTileUpdate('new-tile', 'owned-chart-uuid'),
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(dashboardModel.addVersion).not.toHaveBeenCalled();
        });

        test('rejects a source-space chart when the actor cannot view it', async () => {
            savedChartModel.get.mockResolvedValueOnce({
                ...chart,
                uuid: 'source-chart-uuid',
                spaceUuid: sourceSpaceUuid,
                dashboardUuid: null,
            });
            const actorWithoutChartAccess = {
                ...user,
                ability: new Ability<PossibleAbilities>([
                    {
                        subject: 'Dashboard',
                        action: ['view', 'update'],
                    },
                ]),
            };

            await expect(
                service.updateFromAccount(
                    {
                        ...buildEmbedWriteAccount([sourceSpaceUuid]),
                        embedWriteUser: actorWithoutChartAccess,
                    } as unknown as Account,
                    dashboard.uuid,
                    buildChartTileUpdate('new-tile', 'source-chart-uuid'),
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
        });

        test('does not re-validate charts the stored dashboard already references', async () => {
            const existingSavedChartUuid =
                dashboard.tiles[0].type === DashboardTileTypes.SAVED_CHART
                    ? dashboard.tiles[0].properties.savedChartUuid!
                    : '';

            await service.updateFromAccount(
                buildEmbedWriteAccount(),
                dashboard.uuid,
                buildChartTileUpdate('moved-tile', existingSavedChartUuid),
                { projectUuid: dashboard.projectUuid },
            );

            expect(savedChartModel.get).not.toHaveBeenCalled();
            expect(dashboardModel.addVersion).toHaveBeenCalled();
        });

        test('keeps SQL charts restricted to the write space', async () => {
            savedSqlModel.getByUuid.mockResolvedValueOnce({
                space: { uuid: sourceSpaceUuid },
            });

            await expect(
                service.updateFromAccount(
                    buildEmbedWriteAccount([sourceSpaceUuid]),
                    dashboard.uuid,
                    {
                        ...buildChartTileUpdate('new-tile', ''),
                        tiles: [
                            {
                                uuid: 'sql-tile',
                                type: DashboardTileTypes.SQL_CHART,
                                x: 0,
                                y: 0,
                                h: 10,
                                w: 10,
                                tabUuid: undefined,
                                properties: {
                                    savedSqlUuid: 'source-sql-uuid',
                                    chartName: 'SQL chart',
                                },
                            },
                        ],
                    },
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(dashboardModel.addVersion).not.toHaveBeenCalled();
        });

        test('validates an existing tile retargeted to a new chart', async () => {
            savedChartModel.get.mockResolvedValueOnce({
                ...chart,
                uuid: 'other-chart-uuid',
                spaceUuid: 'other-space-uuid',
                dashboardUuid: null,
            });

            await expect(
                service.updateFromAccount(
                    buildEmbedWriteAccount([sourceSpaceUuid]),
                    dashboard.uuid,
                    buildChartTileUpdate(
                        dashboard.tiles[0].uuid,
                        'other-chart-uuid',
                    ),
                    { projectUuid: dashboard.projectUuid },
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(dashboardModel.addVersion).not.toHaveBeenCalled();
        });
    });

    test('keeps the space name in the update response for a grant-only editor', async () => {
        spacePermissionService.resolveAccess
            .mockResolvedValueOnce({
                ...lookupSpaceContext(dashboard.spaceUuid),
                directOnly: true,
            })
            .mockResolvedValueOnce({
                ...lookupSpaceContext(dashboard.spaceUuid),
                directOnly: true,
            });

        const result = await service.update(user, dashboard.uuid, {
            name: 'renamed',
        });

        expect(result.spaceName).toBe(dashboard.spaceName);
    });

    test('should get dashboard charts after dashboard access check', async () => {
        const result = await service.getDashboardCharts(
            user,
            projectUuid,
            dashboard.uuid,
            1,
            20,
        );

        expect(result).toEqual(dashboardChartsResult);
        expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledWith(
            dashboard.uuid,
            { projectUuid },
        );
        expect(searchModel.getDashboardCharts).toHaveBeenCalledWith(
            projectUuid,
            dashboard.uuid,
            1,
            20,
        );
    });
    test('should not get dashboard charts without dashboard access', async () => {
        const anotherUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    organizationUuid: 'another-org-uuid',
                },
                [],
            ),
        };

        await expect(
            service.getDashboardCharts(
                anotherUser,
                projectUuid,
                dashboard.uuid,
                1,
                20,
            ),
        ).rejects.toThrowError(ForbiddenError);
        expect(searchModel.getDashboardCharts).not.toHaveBeenCalled();
    });
    test('should get all dashboard by project uuid', async () => {
        const result = await service.getAllByProject(
            user,
            projectUuid,
            undefined,
        );

        expect(result).toEqual(dashboardsDetails);
        expect(dashboardModel.getAllByProject).toHaveBeenCalledTimes(1);
        expect(dashboardModel.getAllByProject).toHaveBeenCalledWith(
            projectUuid,
            undefined,
        );
    });
    test('loads verification in one batch for accessible dashboards only', async () => {
        const visible = [
            { ...dashboardsDetails[0], uuid: 'verified-dashboard' },
            { ...dashboardsDetails[0], uuid: 'unverified-dashboard' },
        ];
        dashboardModel.getAllByProject.mockResolvedValueOnce([
            ...visible,
            {
                ...dashboardsDetails[0],
                uuid: 'hidden-dashboard',
                spaceUuid: 'unresolvable-space',
            },
        ]);
        spacePermissionService.resolveAccessBatch.mockResolvedValueOnce([
            {
                target: { spaceUuid: visible[0].spaceUuid },
                context: {
                    ...lookupSpaceContext(visible[0].spaceUuid),
                    directOnly: false,
                },
            },
        ]);
        const verification: ContentVerificationInfo = {
            verifiedBy: {
                userUuid: user.userUuid,
                firstName: user.firstName,
                lastName: user.lastName,
            },
            verifiedAt: new Date('2026-10-26T00:00:00Z'),
        };
        contentVerificationModel.getByContentUuids.mockResolvedValueOnce(
            new Map([['verified-dashboard', verification]]),
        );

        expect(await service.getAllByProject(user, projectUuid)).toEqual([
            { ...visible[0], verification },
            { ...visible[1], verification: null },
        ]);
        expect(
            contentVerificationModel.getByContentUuids,
        ).toHaveBeenCalledTimes(1);
        expect(contentVerificationModel.getByContentUuids).toHaveBeenCalledWith(
            ContentType.DASHBOARD,
            ['verified-dashboard', 'unverified-dashboard'],
        );
    });
    test('should create dashboard', async () => {
        const result = await service.create(user, projectUuid, createDashboard);

        expect(result).toEqual({
            ...dashboard,
            access: publicSpace.access,
        });
        expect(dashboardModel.create).toHaveBeenCalledTimes(1);
        expect(dashboardModel.create).toHaveBeenCalledWith(
            publicSpace.uuid,
            { ...createDashboardWithSlug, ownerUserUuid: user.userUuid },
            user,
            projectUuid,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard.created',
            }),
        );
    });
    test('should include dashboard filter counts in create analytics', () => {
        expect(
            DashboardService.getCreateEventProperties({
                ...dashboard,
                filters: {
                    dimensions: [{} as DashboardFilterRule],
                    metrics: [{} as DashboardFilterRule],
                    tableCalculations: [],
                },
            }),
        ).toMatchObject({
            filtersCount: 2,
            dimensionFilterCount: 1,
            metricFilterCount: 1,
        });
    });
    test('should include date zoom configuration in create analytics', () => {
        expect(
            DashboardService.getCreateEventProperties({
                ...dashboard,
                config: {
                    isDateZoomDisabled: true,
                    dateZoomGranularities: ['Day', 'Week', 'Month'],
                    defaultDateZoomGranularity: 'Week',
                    dateZoomConfig: {
                        controls: [
                            {
                                uuid: 'control-uuid',
                                name: 'Order date',
                                granularity: 'Week',
                            },
                            {
                                uuid: 'hidden-control-uuid',
                                name: 'Ship date',
                                granularity: 'Month',
                                hidden: true,
                            },
                        ],
                        tileTargets: {
                            'tile-1': {
                                controlUuid: 'control-uuid',
                                fieldId: 'orders_order_date',
                                tableName: 'orders',
                            },
                            'tile-2': {
                                controlUuid: 'control-uuid',
                                fieldId: null,
                                tableName: null,
                            },
                        },
                    },
                },
            }),
        ).toMatchObject({
            isDateZoomDisabled: true,
            dateZoomGranularitiesCount: 3,
            defaultDateZoomGranularity: 'Week',
            dateZoomControlsCount: 2,
            hiddenDateZoomControlsCount: 1,
            dateZoomTileTargetsCount: 2,
        });
    });
    test('should report date zoom defaults when a dashboard has no config', () => {
        expect(
            DashboardService.getCreateEventProperties({
                ...dashboard,
                config: undefined,
            }),
        ).toMatchObject({
            isDateZoomDisabled: false,
            dateZoomGranularitiesCount: 0,
            defaultDateZoomGranularity: null,
            dateZoomControlsCount: 0,
            hiddenDateZoomControlsCount: 0,
            dateZoomTileTargetsCount: 0,
            sectionsCount: 0,
            sectionedFiltersCount: 0,
            collapsedByDefaultSectionsCount: 0,
            parameterControlsCount: 0,
            parameterControlsWithNonAllTargetsCount: 0,
            filtersWithCustomTileTargetsCount: 0,
        });
    });
    test('should include parameter mapping and filter tile target counts in create analytics, never names', () => {
        const control = {
            label: 'Region picker',
            value: 'emea',
            valueType: { type: 'string', multiple: false },
        } as const;
        const properties = DashboardService.getCreateEventProperties({
            ...dashboard,
            filters: {
                dimensions: [
                    {
                        tileTargets: { 'tile-a': false },
                    } as unknown as DashboardFilterRule,
                    { tileTargets: {} } as DashboardFilterRule,
                    {} as DashboardFilterRule,
                ],
                metrics: [
                    {
                        tileTargets: {
                            'tile-b': {
                                fieldId: 'orders_total',
                                tableName: 'orders',
                            },
                        },
                    } as unknown as DashboardFilterRule,
                ],
                tableCalculations: [],
            },
            config: {
                isDateZoomDisabled: false,
                parameterControls: [
                    {
                        ...control,
                        id: 'all',
                        parameters: { region_param: 'all' },
                    },
                    {
                        ...control,
                        id: 'only',
                        parameters: {
                            region_param: 'all',
                            other_param: { only: ['tile-a'] },
                        },
                    },
                    {
                        ...control,
                        id: 'except',
                        parameters: { region_param: { except: ['tile-b'] } },
                    },
                ],
            },
        });
        expect(properties).toMatchObject({
            parameterControlsCount: 3,
            parameterControlsWithNonAllTargetsCount: 2,
            filtersWithCustomTileTargetsCount: 2,
        });
        expect(JSON.stringify(properties)).not.toMatch(
            /Region picker|emea|region_param|tile-a|tile-b/,
        );
    });
    test('should include control section counts in create analytics, never names', () => {
        const properties = DashboardService.getCreateEventProperties({
            ...dashboard,
            filters: {
                dimensions: [
                    { sectionId: 'dates' } as DashboardFilterRule,
                    { sectionId: 'dates' } as DashboardFilterRule,
                    // A section that no longer exists does not count
                    { sectionId: 'gone' } as DashboardFilterRule,
                    {} as DashboardFilterRule,
                ],
                metrics: [{ sectionId: 'regions' } as DashboardFilterRule],
                tableCalculations: [],
            },
            config: {
                isDateZoomDisabled: false,
                controlSections: [
                    { id: 'dates', name: 'Dates', collapsed: true },
                    { id: 'regions', name: 'Regions', collapsed: false },
                    { id: 'empty', name: 'Empty' },
                ],
            },
        });
        expect(properties).toMatchObject({
            sectionsCount: 3,
            sectionedFiltersCount: 3,
            collapsedByDefaultSectionsCount: 1,
        });
        expect(JSON.stringify(properties)).not.toMatch(/Dates|Regions|Empty/);
    });
    test('should create dashboard with tile ids', async () => {
        const result = await service.create(
            user,
            projectUuid,
            createDashboardWithTileIds,
        );

        expect(result).toEqual({
            ...dashboard,
            access: publicSpace.access,
        });
        expect(dashboardModel.create).toHaveBeenCalledTimes(1);
        expect(dashboardModel.create).toHaveBeenCalledWith(
            publicSpace.uuid,
            { ...createDashboardWithTileIds, ownerUserUuid: user.userUuid },
            user,
            projectUuid,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard.created',
            }),
        );
    });
    describe('control order on create', () => {
        const controlOrder = [
            { kind: DashboardControlRefKind.SECTION, id: 'section-1' },
        ];
        test('keeps the order', async () => {
            await service.create(user, projectUuid, {
                ...createDashboard,
                config: { isDateZoomDisabled: false, controlOrder },
            });
            expect(dashboardModel.create).toHaveBeenCalledWith(
                publicSpace.uuid,
                expect.objectContaining({
                    config: { isDateZoomDisabled: false, controlOrder },
                }),
                user,
                projectUuid,
            );
        });
        test('rejects an order with an unknown kind', async () => {
            await expect(
                service.create(user, projectUuid, {
                    ...createDashboard,
                    config: {
                        isDateZoomDisabled: false,
                        controlOrder: [
                            {
                                kind: 'button' as DashboardControlRefKind,
                                id: 'x',
                            },
                        ],
                    },
                }),
            ).rejects.toThrow(ParameterError);
            expect(dashboardModel.create).not.toHaveBeenCalled();
        });
    });
    describe('default owner on create', () => {
        test('should make the creator the owner when no owner is given', async () => {
            await service.create(user, projectUuid, createDashboard);

            expect(dashboardModel.create).toHaveBeenCalledWith(
                publicSpace.uuid,
                expect.objectContaining({ ownerUserUuid: user.userUuid }),
                user,
                projectUuid,
            );
            expect(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).not.toHaveBeenCalled();
        });
        test('should leave the dashboard unowned when owner is null', async () => {
            await service.create(user, projectUuid, {
                ...createDashboard,
                ownerUserUuid: null,
            });

            expect(dashboardModel.create).toHaveBeenCalledWith(
                publicSpace.uuid,
                expect.objectContaining({ ownerUserUuid: null }),
                user,
                projectUuid,
            );
        });
        test('should keep and validate an explicit owner', async () => {
            await service.create(user, projectUuid, {
                ...createDashboard,
                ownerUserUuid: 'target-user-uuid',
            });

            expect(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).toHaveBeenCalledWith(
                publicSpace.organizationUuid,
                'target-user-uuid',
            );
            expect(dashboardModel.create).toHaveBeenCalledWith(
                publicSpace.uuid,
                expect.objectContaining({ ownerUserUuid: 'target-user-uuid' }),
                user,
                projectUuid,
            );
        });
        test('should not make a service account the owner', async () => {
            const serviceAccountUser = {
                ...user,
                serviceAccount: { uuid: 'service-account-uuid' },
            };

            await service.create(
                serviceAccountUser,
                projectUuid,
                createDashboard,
            );

            expect(dashboardModel.create).toHaveBeenCalledWith(
                publicSpace.uuid,
                expect.objectContaining({ ownerUserUuid: null }),
                serviceAccountUser,
                projectUuid,
            );
        });
    });
    test('should update dashboard details', async () => {
        (dashboardModel.update as import('vitest').Mock).mockResolvedValueOnce({
            ...dashboard,
            filters: {
                dimensions: [
                    { lockedTabUuids: ['tab-uuid'] } as DashboardFilterRule,
                ],
                metrics: [{} as DashboardFilterRule],
                tableCalculations: [],
            },
        });

        const result = await service.update(
            user,
            dashboardUuid,
            updateDashboard,
        );

        expect(result).toEqual(dashboard);
        expect(dashboardModel.update).toHaveBeenCalledTimes(1);
        expect(dashboardModel.update).toHaveBeenCalledWith(
            dashboardUuid,
            updateDashboard,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard.updated',
                properties: expect.objectContaining({
                    filtersCount: 2,
                    dimensionFilterCount: 1,
                    metricFilterCount: 1,
                    lockedFilterCount: 1,
                    sectionsCount: 0,
                    sectionedFiltersCount: 0,
                    collapsedByDefaultSectionsCount: 0,
                    parameterControlsCount: 0,
                    parameterControlsWithNonAllTargetsCount: 0,
                    filtersWithCustomTileTargetsCount: 0,
                }),
            }),
        );
    });
    test('should update dashboard version', async () => {
        const result = await service.update(
            user,
            dashboardUuid,
            updateDashboardTiles,
        );

        expect(result).toEqual(dashboard);
        expect(dashboardModel.addVersion).toHaveBeenCalledTimes(1);
        expect(dashboardModel.addVersion).toHaveBeenCalledWith(
            dashboardUuid,
            updateDashboardTiles,
            user,
            projectUuid,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard_version.created',
            }),
        );
    });
    test('should update dashboard version with tile ids', async () => {
        const result = await service.update(
            user,
            dashboardUuid,
            updateDashboardTilesWithIds,
        );

        expect(result).toEqual(dashboard);
        expect(dashboardModel.addVersion).toHaveBeenCalledTimes(1);
        expect(dashboardModel.addVersion).toHaveBeenCalledWith(
            dashboardUuid,
            updateDashboardTilesWithIds,
            user,
            projectUuid,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard_version.created',
            }),
        );
    });
    describe('version config and parameters', () => {
        const savedConfig: Dashboard['config'] = {
            isDateZoomDisabled: false,
            pinnedParameters: ['region'],
            dateZoomConfig: {
                controls: [
                    { uuid: 'control-1', name: 'Zoom', granularity: 'DAY' },
                ],
                tileTargets: {
                    'tile-1': {
                        controlUuid: 'control-1',
                        fieldId: 'f',
                        tableName: 't',
                    },
                },
            },
        };
        const savedParameters: Dashboard['parameters'] = {
            region: { parameterName: 'region', value: 'EU' },
        };

        beforeEach(() => {
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValueOnce({
                ...dashboard,
                config: savedConfig,
                parameters: savedParameters,
            });
        });

        test('derives the mirror from an explicit control list', async () => {
            await service.update(user, dashboardUuid, {
                ...updateDashboardTiles,
                parameters: savedParameters,
                config: {
                    ...savedConfig,
                    parameterControls: [
                        {
                            id: 'region',
                            label: 'Region',
                            value: 'US',
                            valueType: { type: 'string', multiple: false },
                            parameters: { region: 'all' },
                        },
                    ],
                },
            });
            expect(dashboardModel.addVersion).toHaveBeenCalledWith(
                dashboardUuid,
                expect.objectContaining({
                    parameters: {
                        region: { parameterName: 'region', value: 'US' },
                    },
                }),
                user,
                projectUuid,
            );
        });

        test('an explicit empty list clears the parameter mirror', async () => {
            await service.update(user, dashboardUuid, {
                ...updateDashboardTiles,
                config: { ...savedConfig, parameterControls: [] },
                parameters: savedParameters,
            });
            expect(dashboardModel.addVersion).toHaveBeenCalledWith(
                dashboardUuid,
                expect.objectContaining({ parameters: {} }),
                user,
                projectUuid,
            );
        });

        test('keeps the saved config and parameters when the update omits them', async () => {
            await service.update(user, dashboardUuid, updateDashboardTiles);

            expect(dashboardModel.addVersion).toHaveBeenCalledWith(
                dashboardUuid,
                expect.objectContaining({
                    config: savedConfig,
                    parameters: savedParameters,
                }),
                user,
                projectUuid,
            );
        });

        describe('control order', () => {
            const savedOrder = [
                { kind: DashboardControlRefKind.FILTER, id: 'filter-1' },
            ];
            const sentOrder = [
                { kind: DashboardControlRefKind.SECTION, id: 'section-1' },
            ];
            beforeEach(() => {
                (dashboardModel.getByIdOrSlug as import('vitest').Mock)
                    .mockReset()
                    .mockResolvedValueOnce({
                        ...dashboard,
                        config: { ...savedConfig, controlOrder: savedOrder },
                        parameters: savedParameters,
                    });
            });
            const savedWith = (config: Dashboard['config']) =>
                expect(dashboardModel.addVersion).toHaveBeenCalledWith(
                    dashboardUuid,
                    expect.objectContaining({ config }),
                    user,
                    projectUuid,
                );

            test('carries the saved order forward when the update omits it', async () => {
                await service.update(user, dashboardUuid, {
                    ...updateDashboardTiles,
                    config: { isDateZoomDisabled: true },
                });
                savedWith({
                    isDateZoomDisabled: true,
                    controlOrder: savedOrder,
                });
            });

            test('writes the sent order', async () => {
                await service.update(user, dashboardUuid, {
                    ...updateDashboardTiles,
                    config: {
                        isDateZoomDisabled: true,
                        controlOrder: sentOrder,
                    },
                });
                savedWith({
                    isDateZoomDisabled: true,
                    controlOrder: sentOrder,
                });
            });

            test('rejects a malformed order', async () => {
                await expect(
                    service.update(user, dashboardUuid, {
                        ...updateDashboardTiles,
                        config: {
                            isDateZoomDisabled: true,
                            controlOrder:
                                'filter-1' as unknown as DashboardControlRef[],
                        },
                    }),
                ).rejects.toThrow(ParameterError);
                expect(dashboardModel.addVersion).not.toHaveBeenCalled();
            });

            test('rejects an order with an unknown kind', async () => {
                await expect(
                    service.update(user, dashboardUuid, {
                        ...updateDashboardTiles,
                        config: {
                            isDateZoomDisabled: true,
                            controlOrder: [
                                {
                                    kind: 'button' as DashboardControlRefKind,
                                    id: 'x',
                                },
                            ],
                        },
                    }),
                ).rejects.toThrow(ParameterError);
                expect(dashboardModel.addVersion).not.toHaveBeenCalled();
            });

            test('accepts a resent copy of a saved order with an unknown kind', async () => {
                const newerOrder = [
                    { kind: 'button' as DashboardControlRefKind, id: 'x' },
                ];
                (dashboardModel.getByIdOrSlug as import('vitest').Mock)
                    .mockReset()
                    .mockResolvedValueOnce({
                        ...dashboard,
                        config: { ...savedConfig, controlOrder: newerOrder },
                        parameters: savedParameters,
                    });
                await service.update(user, dashboardUuid, {
                    ...updateDashboardTiles,
                    config: {
                        isDateZoomDisabled: true,
                        controlOrder: structuredClone(newerOrder),
                    },
                });
                savedWith({
                    isDateZoomDisabled: true,
                    controlOrder: newerOrder,
                });
            });
        });

        test('uses the config and parameters sent with the update', async () => {
            const sentConfig = { isDateZoomDisabled: true };
            await service.update(user, dashboardUuid, {
                ...updateDashboardTiles,
                config: sentConfig,
                parameters: {},
            });

            expect(dashboardModel.addVersion).toHaveBeenCalledWith(
                dashboardUuid,
                expect.objectContaining({
                    config: sentConfig,
                    parameters: {},
                }),
                user,
                projectUuid,
            );
        });
    });
    test('should report an owner assignment on top of the update', async () => {
        (dashboardModel.update as import('vitest').Mock).mockResolvedValueOnce(
            dashboard,
        );

        await service.update(user, dashboardUuid, {
            ...updateDashboard,
            ownerUserUuid: 'target-user-uuid',
        });

        expect(analyticsMock.track).toHaveBeenCalledTimes(2);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard.owner_assigned',
                properties: expect.objectContaining({
                    dashboardId: dashboard.uuid,
                    ownerUserUuid: 'target-user-uuid',
                    previousOwnerUserUuid: null,
                }),
            }),
        );
    });
    test('should update dashboard details & version', async () => {
        const result = await service.update(
            user,
            dashboardUuid,
            updateDashboardDetailsAndTiles,
        );

        expect(result).toEqual(dashboard);
        expect(dashboardModel.update).toHaveBeenCalledTimes(1);
        expect(dashboardModel.update).toHaveBeenCalledWith(
            dashboardUuid,
            updateDashboard,
        );
        expect(dashboardModel.addVersion).toHaveBeenCalledTimes(1);
        expect(dashboardModel.addVersion).toHaveBeenCalledWith(
            dashboardUuid,
            updateDashboardTiles,
            user,
            projectUuid,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(2);
        expect(analyticsMock.track).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                event: 'dashboard.updated',
            }),
        );
        expect(analyticsMock.track).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                event: 'dashboard_version.created',
            }),
        );
    });
    test('should delete orphan charts when updating dashboard version', async () => {
        (
            dashboardModel.getOrphanedCharts as import('vitest').Mock
        ).mockImplementationOnce(async () => [{ uuid: 'chart_uuid' }]);

        await service.update(user, dashboardUuid, updateDashboardTiles);

        expect(savedChartModel.permanentDelete).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledTimes(2);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'saved_chart.deleted',
            }),
        );
    });
    test('should reject an update over the tiles-per-tab limit before saving', async () => {
        const { maxTilesPerTab } = lightdashConfigMock.dashboard;
        await expect(
            service.update(user, dashboardUuid, {
                ...updateDashboardDetailsAndTiles,
                tiles: Array(maxTilesPerTab + 1).fill(createDashboard.tiles[0]),
            }),
        ).rejects.toThrow(ParameterError);

        expect(dashboardModel.update).not.toHaveBeenCalled();
        expect(dashboardModel.addVersion).not.toHaveBeenCalled();
    });
    test('should only reject an update of an over-limit dashboard when it grows', async () => {
        const tiles = (count: number) =>
            Array(count).fill(createDashboard.tiles[0]);
        const { maxTilesPerTab } = lightdashConfigMock.dashboard;
        const saved = { ...dashboard, tiles: tiles(maxTilesPerTab + 1) };

        dashboardModel.getByIdOrSlug.mockResolvedValueOnce(saved);
        await expect(
            service.update(user, dashboardUuid, {
                ...updateDashboardDetailsAndTiles,
                tiles: tiles(maxTilesPerTab + 1),
            }),
        ).resolves.toBeDefined();
        dashboardModel.getByIdOrSlug.mockResolvedValueOnce(saved);
        await expect(
            service.update(user, dashboardUuid, {
                ...updateDashboardDetailsAndTiles,
                tiles: tiles(maxTilesPerTab + 2),
            }),
        ).rejects.toThrow(ParameterError);
        expect(dashboardModel.addVersion).toHaveBeenCalledTimes(1);
    });
    test('should not fail save when an orphan chart is already gone', async () => {
        // Race with a retried save: getOrphanedCharts returns a chart that
        // permanentDelete then can't find. The save must still succeed.
        (
            dashboardModel.getOrphanedCharts as import('vitest').Mock
        ).mockImplementationOnce(async () => [{ uuid: 'missing_chart_uuid' }]);
        (
            savedChartModel.permanentDelete as import('vitest').Mock
        ).mockImplementationOnce(async () => {
            throw new NotFoundError('chart already deleted');
        });

        await expect(
            service.update(user, dashboardUuid, updateDashboardTiles),
        ).resolves.toBeDefined();

        expect(savedChartModel.permanentDelete).toHaveBeenCalledTimes(1);
        // The dashboard.updated + dashboard_version.created events still fire,
        // but no saved_chart.deleted event for the already-missing chart.
        expect(analyticsMock.track).not.toHaveBeenCalledWith(
            expect.objectContaining({ event: 'saved_chart.deleted' }),
        );
    });
    test('should delete dashboard', async () => {
        await service.delete(user, dashboardUuid);

        expect(dashboardModel.permanentDelete).toHaveBeenCalledTimes(1);
        expect(dashboardModel.permanentDelete).toHaveBeenCalledWith(
            dashboardUuid,
        );
        expect(analyticsMock.track).toHaveBeenCalledTimes(1);
        expect(analyticsMock.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'dashboard.deleted',
            }),
        );
    });

    describe('deletion field usage cleanup', () => {
        const tiles = Array.from(
            { length: 40 },
            (_, index): DashboardChartTile => ({
                uuid: `tile-${index}`,
                tabUuid: undefined,
                type: DashboardTileTypes.SAVED_CHART,
                x: 0,
                y: 0,
                w: 1,
                h: 1,
                properties: {
                    savedChartUuid: `chart-${index}`,
                    belongsToDashboard: true,
                },
            }),
        );
        const explore: Explore = {
            name: chart.tableName,
            label: 'Explore',
            tags: [],
            targetDatabase: SupportedDbtAdapter.POSTGRES,
            baseTable: chart.tableName,
            joinedTables: [],
            tables: {},
        };

        afterEach(() => {
            projectModel.getExploreFromCache.mockReset();
            savedChartModel.get.mockImplementation(async () => chart);
            catalogModel.updateFieldsChartUsage.mockImplementation(
                async () => undefined,
            );
        });

        test('reuses a failed lookup and still cleans up a valid chart before deleting', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                tiles,
            });
            savedChartModel.get.mockResolvedValueOnce({
                ...chart,
                tableName: 'missing',
            });
            projectModel.getExploreFromCache
                .mockRejectedValueOnce(new NotFoundError('missing Explore'))
                .mockResolvedValue(explore);

            await service.delete(user, dashboardUuid);

            expect(projectModel.getExploreFromCache).toHaveBeenCalledTimes(2);
            expect(catalogModel.updateFieldsChartUsage).toHaveBeenCalledTimes(
                39,
            );
            expect(dashboardModel.permanentDelete).toHaveBeenCalledTimes(1);
        });

        test('loads the same missing Explore only once per deletion request', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                tiles,
            });
            projectModel.getExploreFromCache.mockRejectedValue(
                new NotFoundError('missing Explore'),
            );
            await service.delete(user, dashboardUuid);
            expect(projectModel.getExploreFromCache).toHaveBeenCalledTimes(1);
            expect(catalogModel.updateFieldsChartUsage).not.toHaveBeenCalled();
            expect(dashboardModel.permanentDelete).toHaveBeenCalledTimes(1);

            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                tiles,
            });
            await service.delete(user, dashboardUuid);
            expect(projectModel.getExploreFromCache).toHaveBeenCalledTimes(2);
        });

        test('does not overlap distinct Explore loads or delete before cleanup settles', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                tiles,
            });
            let active = 0;
            let peak = 0;
            let index = 0;
            savedChartModel.get.mockImplementation(async () => ({
                ...chart,
                tableName: `table-${(index += 1)}`,
            }));
            projectModel.getExploreFromCache.mockImplementation(async () => {
                active += 1;
                peak = Math.max(peak, active);
                await new Promise<void>((resolve) => {
                    setTimeout(resolve, 1);
                });
                expect(dashboardModel.permanentDelete).not.toHaveBeenCalled();
                active -= 1;
                return explore;
            });
            await service.delete(user, dashboardUuid);
            expect(peak).toBe(1);
            expect(projectModel.getExploreFromCache).toHaveBeenCalledTimes(40);
            expect(catalogModel.updateFieldsChartUsage).toHaveBeenCalledTimes(
                40,
            );
            expect(dashboardModel.permanentDelete).toHaveBeenCalledTimes(1);
        });

        test('continues cleanup after a usage update fails', async () => {
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...dashboard,
                tiles,
            });
            projectModel.getExploreFromCache.mockResolvedValue(explore);
            catalogModel.updateFieldsChartUsage.mockRejectedValueOnce(
                new Error('update failed'),
            );
            await service.delete(user, dashboardUuid);
            expect(catalogModel.updateFieldsChartUsage).toHaveBeenCalledTimes(
                40,
            );
            expect(dashboardModel.permanentDelete).toHaveBeenCalledTimes(1);
        });
    });

    describe.each(['delete', 'softDelete'] as const)(
        '%s with direct dashboard access',
        (method) => {
            test.each([
                {
                    directRole: SpaceMemberRole.EDITOR,
                    spaceRole: null,
                    allowed: false,
                },
                {
                    directRole: SpaceMemberRole.VIEWER,
                    spaceRole: null,
                    allowed: false,
                },
                {
                    directRole: SpaceMemberRole.ADMIN,
                    spaceRole: null,
                    allowed: true,
                },
                {
                    directRole: SpaceMemberRole.EDITOR,
                    spaceRole: SpaceMemberRole.EDITOR,
                    allowed: true,
                },
                {
                    directRole: SpaceMemberRole.EDITOR,
                    spaceRole: SpaceMemberRole.VIEWER,
                    allowed: false,
                },
            ])(
                'direct $directRole and space $spaceRole: allowed=$allowed',
                async ({ directRole, spaceRole, allowed }) => {
                    const editor = {
                        ...user,
                        role: OrganizationMemberRole.EDITOR,
                        ability: defineUserAbility(
                            { ...user, role: OrganizationMemberRole.EDITOR },
                            [],
                        ),
                    };
                    const accessRow = {
                        userUuid: user.userUuid,
                        hasDirectAccess: true,
                        projectRole: undefined,
                        inheritedRole: undefined,
                        inheritedFrom: undefined,
                    };
                    spacePermissionService.resolveAccess.mockResolvedValueOnce({
                        organizationUuid: dashboard.organizationUuid,
                        projectUuid: dashboard.projectUuid,
                        inheritsFromOrgOrProject: false,
                        directOnly: spaceRole === null,
                        access: [
                            {
                                ...accessRow,
                                role: directRole,
                                grantedVia: 'dashboard' as const,
                            },
                            ...(spaceRole
                                ? [{ ...accessRow, role: spaceRole }]
                                : []),
                        ],
                    });

                    const result = service[method](editor, dashboardUuid);

                    if (allowed) {
                        await expect(result).resolves.toBe(
                            method === 'delete' ? dashboardUuid : undefined,
                        );
                    } else {
                        await expect(result).rejects.toThrow(ForbiddenError);
                        expect(
                            dashboardModel.permanentDelete,
                        ).not.toHaveBeenCalled();
                        expect(
                            dashboardModel.softDelete,
                        ).not.toHaveBeenCalled();
                    }
                },
            );
        },
    );
    test('should not see dashboard from other organizations', async () => {
        const anotherUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    organizationUuid: 'another-org-uuid',
                },
                [],
            ),
        };
        await expect(
            service.getByIdOrSlug(anotherUser, dashboard.uuid),
        ).rejects.toThrowError(ForbiddenError);
    });
    test('should see empty list if getting all dashboard by project uuid from another organization', async () => {
        const anotherUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    organizationUuid: 'another-org-uuid',
                },
                [],
            ),
        };
        const result = await service.getAllByProject(
            anotherUser,
            projectUuid,
            undefined,
        );

        expect(result).toEqual([]);
        expect(dashboardModel.getAllByProject).toHaveBeenCalledTimes(1);
        expect(dashboardModel.getAllByProject).toHaveBeenCalledWith(
            projectUuid,
            undefined,
        );
    });

    test('should not see dashboard from private space if you are not admin', async () => {
        (
            dashboardModel.getByIdOrSlug as import('vitest').Mock
        ).mockImplementationOnce(async () => ({
            ...dashboard,
            spaceUuid: privateSpace.uuid,
        }));

        const userViewer = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    organizationUuid: 'another-org-uuid',
                },
                [
                    {
                        projectUuid,
                        role: ProjectMemberRole.VIEWER,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };
        await expect(
            service.getByIdOrSlug(userViewer, dashboard.uuid),
        ).rejects.toThrowError(ForbiddenError);
    });
    test('should see dashboard from private space if you are admin', async () => {
        const privateDashboard = {
            ...dashboard,
            uuid: 'private-dashboard-uuid',
            spaceUuid: privateSpace.uuid,
        };

        // Changing the mock to return a private dashboard (in private space)
        (
            dashboardModel.getByIdOrSlug as import('vitest').Mock
        ).mockImplementationOnce(async () => privateDashboard);

        await expect(
            service.getByIdOrSlug(user, privateDashboard.uuid),
        ).resolves.not.toThrowError(ForbiddenError);
        expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledTimes(1);
        expect(dashboardModel.getByIdOrSlug).toHaveBeenCalledWith(
            privateDashboard.uuid,
            { projectUuid: undefined },
        );
    });

    test('should not see dashboards from private space if you are not an admin', async () => {
        (
            dashboardModel.getAllByProject as import('vitest').Mock
        ).mockImplementationOnce(async () =>
            dashboardsDetails.map((d) => ({
                ...d,
                spaceUuid: privateSpace.uuid,
            })),
        );

        const editorUser: SessionUser = {
            ...user,
            role: OrganizationMemberRole.EDITOR,
            ability: new Ability<PossibleAbilities>([
                {
                    subject: 'Dashboard',
                    action: ['view', 'update', 'delete', 'create'],
                },
            ]),
        };
        const result = await service.getAllByProject(
            editorUser,
            projectUuid,
            undefined,
        );

        expect(result).toEqual([]);
    });
    test('correlates access by target, not position: reversed batch results change nothing', async () => {
        (
            spacePermissionService.resolveAccessBatch as import('vitest').Mock
        ).mockImplementationOnce(
            async (_userUuid: string, targets: { spaceUuid: string }[]) =>
                targets
                    .map((target) => ({
                        target,
                        context: {
                            ...lookupSpaceContext(target.spaceUuid),
                            directOnly: false,
                        },
                    }))
                    .reverse(),
        );

        const result = await service.getAllByProject(
            user,
            projectUuid,
            undefined,
        );

        expect(result).toEqual(dashboardsDetails);
    });
    test('fails closed when a batch context is undefined (unresolvable space)', async () => {
        (
            spacePermissionService.resolveAccessBatch as import('vitest').Mock
        ).mockImplementationOnce(
            async (_userUuid: string, targets: { spaceUuid: string }[]) =>
                targets.map((target) => ({ target, context: undefined })),
        );

        const result = await service.getAllByProject(
            user,
            projectUuid,
            undefined,
        );

        expect(result).toEqual([]);
        expect(
            contentVerificationModel.getByContentUuids,
        ).not.toHaveBeenCalled();
    });
    test('should preserve dashboard verification when verifier updates details', async () => {
        contentVerificationModel.getByContent.mockResolvedValue({
            verifiedBy: {
                userUuid: user.userUuid,
                firstName: user.firstName,
                lastName: user.lastName,
            },
            verifiedAt: new Date(),
        });

        await service.update(user, dashboardUuid, updateDashboard);

        expect(contentVerificationModel.unverify).not.toHaveBeenCalled();

        contentVerificationModel.getByContent.mockResolvedValue(null);
    });
    test('should auto-unverify dashboard when details are updated without preserving', async () => {
        await service.update(user, dashboardUuid, updateDashboard);

        expect(contentVerificationModel.unverify).toHaveBeenCalledWith(
            ContentType.DASHBOARD,
            dashboardUuid,
        );
    });
    test('should block editors without manage:VerifiedContent from updating verified dashboards', async () => {
        contentVerificationModel.getByContent.mockResolvedValue({
            verifiedBy: {
                userUuid: 'other-verifier',
                firstName: 'Other',
                lastName: 'Verifier',
            },
            verifiedAt: new Date(),
        });
        const editorUser = {
            ...user,
            userUuid: 'editor-uuid',
            role: OrganizationMemberRole.EDITOR,
            ability: new Ability<PossibleAbilities>([
                {
                    subject: 'Dashboard',
                    action: ['view', 'update', 'delete', 'create'],
                },
            ]),
        };

        await expect(
            service.update(editorUser, dashboardUuid, updateDashboard),
        ).rejects.toThrow(ForbiddenError);

        expect(contentVerificationModel.unverify).not.toHaveBeenCalled();

        contentVerificationModel.getByContent.mockResolvedValue(null);
    });
    test('should auto-unverify dashboard when tiles are updated without preserving', async () => {
        await service.update(user, dashboardUuid, updateDashboardTiles);

        expect(contentVerificationModel.unverify).toHaveBeenCalledWith(
            ContentType.DASHBOARD,
            dashboardUuid,
        );
    });

    describe('duplicate', () => {
        const dashboardScopedTileUuid = 'dashboard-chart-tile-uuid';
        const spaceTileUuid = 'space-chart-tile-uuid';

        const dashboardWithScopedCharts: Dashboard = {
            ...dashboard,
            tiles: [
                {
                    uuid: dashboardScopedTileUuid,
                    type: DashboardTileTypes.SAVED_CHART,
                    properties: {
                        savedChartUuid: 'scoped-chart-uuid',
                        belongsToDashboard: true,
                        title: 'Dashboard Chart',
                    },
                    x: 0,
                    y: 0,
                    h: 2,
                    w: 2,
                    tabUuid: undefined,
                },
                {
                    uuid: spaceTileUuid,
                    type: DashboardTileTypes.SAVED_CHART,
                    properties: {
                        savedChartUuid: 'space-chart-uuid',
                        title: 'Space Chart',
                    },
                    x: 2,
                    y: 0,
                    h: 2,
                    w: 2,
                    tabUuid: undefined,
                },
            ],
            filters: {
                dimensions: [
                    {
                        id: 'dim-filter',
                        target: {
                            fieldId: 'dim_field',
                            tableName: 'table',
                        },
                        operator: FilterOperator.EQUALS,
                        values: ['a'],
                        label: undefined,
                        tileTargets: {
                            [dashboardScopedTileUuid]: {
                                fieldId: 'dim_field',
                                tableName: 'table',
                            },
                            [spaceTileUuid]: {
                                fieldId: 'dim_field',
                                tableName: 'table',
                            },
                        },
                    },
                ],
                metrics: [
                    {
                        id: 'metric-filter',
                        target: {
                            fieldId: 'metric_field',
                            tableName: 'table',
                        },
                        operator: FilterOperator.EQUALS,
                        values: [1],
                        label: undefined,
                        tileTargets: {
                            [dashboardScopedTileUuid]: false,
                        },
                    },
                ],
                tableCalculations: [],
            },
            tabs: [],
        };

        beforeEach(() => {
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValue(dashboardWithScopedCharts);
            (dashboardModel.create as import('vitest').Mock).mockResolvedValue(
                dashboardWithScopedCharts,
            );
            vi.spyOn(
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                service as any,
                'duplicateChartForDashboard',
            ).mockResolvedValue('new-duplicated-chart-uuid');
        });

        test('should duplicate a dashboard that is over the tiles-per-tab limit', async () => {
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValue({
                ...dashboardWithScopedCharts,
                tiles: Array(
                    lightdashConfigMock.dashboard.maxTilesPerTab + 1,
                ).fill(dashboardWithScopedCharts.tiles[0]),
            });

            await service.duplicate(user, projectUuid, dashboard.uuid, {
                dashboardName: 'Duplicated',
                dashboardDesc: 'desc',
            });

            expect(dashboardModel.create).toHaveBeenCalled();
        });

        test('should make whoever duplicates the owner of the copy', async () => {
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValue({
                ...dashboardWithScopedCharts,
                owner: {
                    userUuid: 'original-owner-uuid',
                    firstName: 'Original',
                    lastName: 'Owner',
                    email: 'original-owner@example.com',
                },
            });

            await service.duplicate(user, projectUuid, dashboard.uuid, {
                dashboardName: 'Duplicated',
                dashboardDesc: 'desc',
            });

            expect(dashboardModel.create).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ ownerUserUuid: user.userUuid }),
                expect.anything(),
                projectUuid,
            );
        });

        test('should remap filter tileTargets when duplicating dashboard-scoped charts', async () => {
            await service.duplicate(user, projectUuid, dashboard.uuid, {
                dashboardName: 'Duplicated',
                dashboardDesc: 'desc',
            });

            expect(dashboardModel.create).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ slug: dashboard.slug }),
                expect.anything(),
                projectUuid,
            );
            expect(dashboardModel.addVersion).toHaveBeenCalledTimes(1);
            const versionData = (
                dashboardModel.addVersion as import('vitest').Mock
            ).mock.calls[0][1];

            const dashboardScopedTile = versionData.tiles.find(
                (t: DashboardChartTile) =>
                    t.properties.savedChartUuid === 'new-duplicated-chart-uuid',
            );
            const spaceTile = versionData.tiles.find(
                (t: DashboardChartTile) =>
                    t.properties.savedChartUuid === 'space-chart-uuid',
            );

            expect(dashboardScopedTile.uuid).not.toBe(dashboardScopedTileUuid);
            expect(spaceTile.uuid).toBe(spaceTileUuid);

            const newTileUuid = dashboardScopedTile.uuid;

            const dimFilter: DashboardFilterRule =
                versionData.filters.dimensions[0];
            expect(dimFilter.tileTargets).toHaveProperty(newTileUuid);
            expect(dimFilter.tileTargets).toHaveProperty(spaceTileUuid);
            expect(dimFilter.tileTargets).not.toHaveProperty(
                dashboardScopedTileUuid,
            );

            const metricFilter: DashboardFilterRule =
                versionData.filters.metrics[0];
            expect(metricFilter.tileTargets).toHaveProperty(newTileUuid);
            expect(metricFilter.tileTargets![newTileUuid]).toBe(false);
            expect(metricFilter.tileTargets).not.toHaveProperty(
                dashboardScopedTileUuid,
            );
        });

        test('should keep config with remapped date zoom tileTargets and parameters', async () => {
            const parameters: Dashboard['parameters'] = {
                region: { parameterName: 'region', value: 'EU' },
            };
            const withConfig: Dashboard = {
                ...dashboardWithScopedCharts,
                parameters,
                config: {
                    isDateZoomDisabled: false,
                    pinnedParameters: ['region'],
                    dateZoomConfig: {
                        controls: [
                            { uuid: 'c1', name: 'Zoom', granularity: 'DAY' },
                        ],
                        tileTargets: {
                            [dashboardScopedTileUuid]: {
                                controlUuid: 'c1',
                                fieldId: 'f',
                                tableName: 't',
                            },
                            [spaceTileUuid]: {
                                controlUuid: 'c1',
                                fieldId: 'g',
                                tableName: 't',
                            },
                        },
                    },
                },
            };
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValue(withConfig);
            (dashboardModel.create as import('vitest').Mock).mockResolvedValue(
                withConfig,
            );

            await service.duplicate(user, projectUuid, dashboard.uuid, {
                dashboardName: 'Dup',
                dashboardDesc: '',
            });

            const versionData = (
                dashboardModel.addVersion as import('vitest').Mock
            ).mock.calls[0][1];
            const newTileUuid = versionData.tiles.find(
                (t: DashboardChartTile) =>
                    t.properties.savedChartUuid === 'new-duplicated-chart-uuid',
            ).uuid;

            expect(versionData.parameters).toEqual(parameters);
            expect(versionData.config.pinnedParameters).toEqual(['region']);
            expect(versionData.config.dateZoomConfig.tileTargets).toEqual({
                [newTileUuid]: {
                    controlUuid: 'c1',
                    fieldId: 'f',
                    tableName: 't',
                },
                [spaceTileUuid]: {
                    controlUuid: 'c1',
                    fieldId: 'g',
                    tableName: 't',
                },
            });
        });

        test('should remap the tile uuids of parameter control tile targets', async () => {
            const control: DashboardParameterControl = {
                id: 'p1',
                label: 'Region',
                value: 'EU',
                valueType: { type: 'string', multiple: false },
                sectionId: 's1',
                parameters: {
                    region: {
                        except: [dashboardScopedTileUuid, spaceTileUuid],
                    },
                    'orders.region': { only: [dashboardScopedTileUuid] },
                },
            };
            const withControls: Dashboard = {
                ...dashboardWithScopedCharts,
                config: {
                    isDateZoomDisabled: false,
                    parameterControls: [control],
                },
            };
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValue(withControls);
            (dashboardModel.create as import('vitest').Mock).mockResolvedValue(
                withControls,
            );

            await service.duplicate(user, projectUuid, dashboard.uuid, {
                dashboardName: 'Dup',
                dashboardDesc: '',
            });

            const versionData = (
                dashboardModel.addVersion as import('vitest').Mock
            ).mock.calls[0][1];
            const newTileUuid = versionData.tiles.find(
                (t: DashboardChartTile) =>
                    t.properties.savedChartUuid === 'new-duplicated-chart-uuid',
            ).uuid;

            expect(versionData.config.parameterControls).toEqual([
                {
                    ...control,
                    parameters: {
                        region: { except: [newTileUuid, spaceTileUuid] },
                        'orders.region': { only: [newTileUuid] },
                    },
                },
            ]);
        });

        test('should preserve undefined tileTargets on filters', async () => {
            const dashboardWithUntargetedFilters: Dashboard = {
                ...dashboardWithScopedCharts,
                filters: {
                    dimensions: [
                        {
                            id: 'untargeted',
                            target: {
                                fieldId: 'f',
                                tableName: 't',
                            },
                            operator: FilterOperator.EQUALS,
                            values: [],
                            label: undefined,
                        },
                    ],
                    metrics: [],
                    tableCalculations: [],
                },
            };
            (
                dashboardModel.getByIdOrSlug as import('vitest').Mock
            ).mockResolvedValue(dashboardWithUntargetedFilters);
            (dashboardModel.create as import('vitest').Mock).mockResolvedValue(
                dashboardWithUntargetedFilters,
            );

            await service.duplicate(user, projectUuid, dashboard.uuid, {
                dashboardName: 'Dup',
                dashboardDesc: '',
            });

            const versionData = (
                dashboardModel.addVersion as import('vitest').Mock
            ).mock.calls[0][1];
            expect(
                versionData.filters.dimensions[0].tileTargets,
            ).toBeUndefined();
        });
    });

    describe('getSchedulerRuns', () => {
        const schedulerUuid = 'scheduler-uuid';
        const runsPayload = { data: [], pagination: undefined };
        const editorOwnUser: SessionUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    role: OrganizationMemberRole.MEMBER,
                },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.EDITOR,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };
        const viewerUser: SessionUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    role: OrganizationMemberRole.MEMBER,
                },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.VIEWER,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };

        beforeEach(() => {
            schedulerModel.getScheduler.mockResolvedValue({
                schedulerUuid,
                dashboardUuid: dashboard.uuid,
                savedChartUuid: null,
                savedSqlUuid: null,
                createdBy: user.userUuid,
            });
            schedulerModel.getProjectSchedulerRuns.mockResolvedValue(
                runsPayload,
            );
        });

        test('returns runs when the user can manage the scheduler', async () => {
            const result = await service.getSchedulerRuns(
                editorOwnUser,
                dashboard.uuid,
                schedulerUuid,
            );

            expect(result).toBe(runsPayload);
            expect(schedulerModel.getProjectSchedulerRuns).toHaveBeenCalledWith(
                {
                    projectUuid: dashboard.projectUuid,
                    paginateArgs: undefined,
                    filters: { schedulerUuids: [schedulerUuid] },
                },
            );
        });

        test('throws 403 when the user cannot manage scheduled deliveries', async () => {
            await expect(
                service.getSchedulerRuns(
                    viewerUser,
                    dashboard.uuid,
                    schedulerUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(
                schedulerModel.getProjectSchedulerRuns,
            ).not.toHaveBeenCalled();
        });

        test("throws 403 when an editor tries to view another user's scheduler", async () => {
            schedulerModel.getScheduler.mockResolvedValueOnce({
                schedulerUuid,
                dashboardUuid: dashboard.uuid,
                savedChartUuid: null,
                savedSqlUuid: null,
                createdBy: 'someone-else',
            });

            await expect(
                service.getSchedulerRuns(
                    editorOwnUser,
                    dashboard.uuid,
                    schedulerUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);
            expect(
                schedulerModel.getProjectSchedulerRuns,
            ).not.toHaveBeenCalled();
        });

        test('returns runs when the dashboard is addressed by slug', async () => {
            const result = await service.getSchedulerRuns(
                editorOwnUser,
                dashboard.slug,
                schedulerUuid,
            );

            expect(result).toBe(runsPayload);
            expect(schedulerModel.getProjectSchedulerRuns).toHaveBeenCalled();
        });

        test('throws NotFoundError when the scheduler belongs to a different dashboard', async () => {
            schedulerModel.getScheduler.mockResolvedValueOnce({
                schedulerUuid,
                dashboardUuid: 'other-dashboard-uuid',
                savedChartUuid: null,
                savedSqlUuid: null,
                createdBy: user.userUuid,
            });

            await expect(
                service.getSchedulerRuns(
                    editorOwnUser,
                    dashboard.uuid,
                    schedulerUuid,
                ),
            ).rejects.toThrowError(NotFoundError);
            expect(
                schedulerModel.getProjectSchedulerRuns,
            ).not.toHaveBeenCalled();
        });
    });

    describe('getSchedulers', () => {
        const adminUser: SessionUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    role: OrganizationMemberRole.MEMBER,
                },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.ADMIN,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };
        const editorUser: SessionUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    role: OrganizationMemberRole.MEMBER,
                },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.EDITOR,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };

        beforeEach(() => {
            schedulerModel.getSchedulers.mockResolvedValue({
                data: [],
                pagination: undefined,
            });
        });

        test('admin lists all schedulers for the dashboard', async () => {
            await service.getSchedulers(adminUser, dashboard.uuid);

            expect(schedulerModel.getSchedulers).toHaveBeenCalledWith(
                expect.objectContaining({
                    filters: {
                        resourceType: 'dashboard',
                        resourceUuids: [dashboard.uuid],
                    },
                }),
            );
        });

        test('editor lists only their own schedulers for the dashboard', async () => {
            await service.getSchedulers(editorUser, dashboard.uuid);

            expect(schedulerModel.getSchedulers).toHaveBeenCalledWith(
                expect.objectContaining({
                    filters: {
                        resourceType: 'dashboard',
                        resourceUuids: [dashboard.uuid],
                        createdByUserUuids: [user.userUuid],
                    },
                }),
            );
        });

        test('resolves slug to uuid when filtering schedulers', async () => {
            await service.getSchedulers(adminUser, dashboard.slug);

            expect(schedulerModel.getSchedulers).toHaveBeenCalledWith(
                expect.objectContaining({
                    filters: {
                        resourceType: 'dashboard',
                        resourceUuids: [dashboard.uuid],
                    },
                }),
            );
        });
    });

    describe('createScheduler', () => {
        const editorUser: SessionUser = {
            ...user,
            ability: defineUserAbility(
                {
                    ...user,
                    role: OrganizationMemberRole.MEMBER,
                },
                [
                    {
                        projectUuid: dashboard.projectUuid,
                        role: ProjectMemberRole.EDITOR,
                        userUuid: user.userUuid,
                        roleUuid: undefined,
                    },
                ],
            ),
        };
        const newScheduler = {
            name: 'My delivery',
            format: SchedulerFormat.CSV,
            cron: '0 9 * * *',
            timezone: 'UTC',
            includeLinks: true,
            targets: [],
            options: { formatted: true, limit: 'table' },
        } as unknown as Parameters<typeof service.createScheduler>[2];

        beforeEach(() => {
            schedulerModel.createScheduler.mockImplementation(
                async (input) => ({
                    ...input,
                    schedulerUuid: 'new-scheduler-uuid',
                }),
            );
        });

        test('creates the scheduler with the resolved uuid when addressed by slug', async () => {
            await service.createScheduler(
                editorUser,
                dashboard.slug,
                newScheduler,
            );

            expect(schedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({ dashboardUuid: dashboard.uuid }),
            );
        });

        test.each([
            [
                [
                    {
                        fieldId: 'orders_count',
                        operator: ThresholdOperator.GREATER_THAN,
                        value: 10,
                    },
                ],
                true,
            ],
            [[], false],
            [undefined, false],
        ])(
            'tracks scheduler.created with thresholds %j as isThresholdAlert %s',
            async (thresholds, isThresholdAlert) => {
                await service.createScheduler(editorUser, dashboard.slug, {
                    ...newScheduler,
                    thresholds,
                } as Parameters<typeof service.createScheduler>[2]);

                expect(analyticsMock.track).toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: 'scheduler.created',
                        properties: expect.objectContaining({
                            isThresholdAlert,
                        }),
                    }),
                );
            },
        );

        test.each([
            [true, true],
            [false, false],
            [undefined, false],
        ])(
            'tracks scheduler.created with useCachedResults %s as %s',
            async (useCachedResults, expected) => {
                await service.createScheduler(editorUser, dashboard.slug, {
                    ...newScheduler,
                    useCachedResults,
                } as Parameters<typeof service.createScheduler>[2]);

                expect(analyticsMock.track).toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: 'scheduler.created',
                        properties: expect.objectContaining({
                            useCachedResults: expected,
                        }),
                    }),
                );
            },
        );
    });

    describe('offboarding dashboard ownership', () => {
        const managerUser: SessionUser = {
            ...user,
            ability: new Ability<PossibleAbilities>([
                {
                    subject: 'Dashboard',
                    action: ['manage'],
                },
            ]),
        };

        test('summarizes owned dashboards when the caller can manage every project', async () => {
            const summary = await service.getUserDashboardsSummary(
                managerUser,
                'target-user-uuid',
            );

            expect(
                dashboardModel.getDashboardsSummaryByOwner,
            ).toHaveBeenCalledWith(
                managerUser.organizationUuid,
                'target-user-uuid',
            );
            expect(summary).toEqual({
                totalCount: 2,
                byProject: [
                    {
                        projectUuid: 'projectUuid',
                        projectName: 'Jaffle shop',
                        count: 2,
                    },
                ],
            });
        });

        test('refuses the summary when the caller cannot manage a project', async () => {
            const viewerUser: SessionUser = {
                ...user,
                ability: new Ability<PossibleAbilities>([
                    {
                        subject: 'Dashboard',
                        action: ['view'],
                    },
                ]),
            };

            await expect(
                service.getUserDashboardsSummary(
                    viewerUser,
                    'target-user-uuid',
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        test('reassigns owned dashboards to another org member', async () => {
            const result = await service.reassignUserDashboards(
                managerUser,
                'target-user-uuid',
                'new-owner-uuid',
            );

            expect(dashboardModel.updateOwnerByUser).toHaveBeenCalledWith(
                managerUser.organizationUuid,
                'target-user-uuid',
                'new-owner-uuid',
                ['projectUuid'],
            );
            expect(result).toEqual({ reassignedCount: 2 });
        });
    });

    describe('rollback with composer charts', () => {
        const composerTile = {
            uuid: 'composer-tile-uuid',
            type: DashboardTileTypes.COMPOSER_CHART,
            x: 0,
            y: 0,
            h: 9,
            w: 12,
            tabUuid: undefined,
            properties: {
                title: 'Orders',
                composerChartUuid: 'composer-chart-uuid',
                chartName: null,
            },
        };
        const targetVersion = {
            ...dashboard,
            versionUuid: 'old-version-uuid',
            tiles: [composerTile],
        } as Dashboard;
        const pipeline = (sql: string) => ({
            schemaVersion: 1,
            terminalNodeId: 'orders',
            nodes: [
                {
                    sourceType: 'sql',
                    nodeId: 'orders',
                    title: 'Orders',
                    sql,
                },
            ],
        });
        const account = fromSession({
            ...user,
            ability: new Ability<PossibleAbilities>([
                { subject: 'Dashboard', action: 'manage' },
            ]),
        });

        beforeEach(() => {
            dashboardModel.getVersionByUuid.mockResolvedValue(targetVersion);
        });

        test('refuses when a restored pipeline is one the user may not save', async () => {
            composerChartModel.lockRollbackPipelines.mockResolvedValueOnce([
                {
                    uuid: 'composer-chart-uuid',
                    restored: pipeline('select 1'),
                    current: pipeline('select 2'),
                },
            ]);
            composerChartService.assertCanRestore.mockRejectedValueOnce(
                new ForbiddenError('requires SQL runner access'),
            );

            await expect(
                service.rollback(account, dashboard.uuid, 'old-version-uuid'),
            ).rejects.toThrowError('requires SQL runner access');
            expect(
                composerChartModel.lockRollbackPipelines,
            ).toHaveBeenCalledWith(
                dashboard.uuid,
                ['composer-chart-uuid'],
                'old-version-uuid',
                undefined,
            );
            expect(composerChartService.assertCanRestore).toHaveBeenCalledWith(
                account,
                {
                    organizationUuid: dashboard.organizationUuid,
                    projectUuid: dashboard.projectUuid,
                },
                pipeline('select 1'),
            );
            expect(dashboardModel.addVersion).not.toHaveBeenCalled();
            expect(
                composerChartModel.rollbackToDashboardVersion,
            ).not.toHaveBeenCalled();
        });

        test('restores a pipeline equal to the current one without the save check', async () => {
            composerChartModel.lockRollbackPipelines.mockResolvedValueOnce([
                {
                    uuid: 'composer-chart-uuid',
                    restored: pipeline('select 1'),
                    current: pipeline('select 1'),
                },
            ]);

            await service.rollback(account, dashboard.uuid, 'old-version-uuid');

            expect(
                composerChartService.assertCanRestore,
            ).not.toHaveBeenCalled();
            expect(dashboardModel.addVersion).toHaveBeenCalled();
            expect(
                composerChartModel.rollbackToDashboardVersion,
            ).toHaveBeenCalledWith(
                'composer-chart-uuid',
                'old-version-uuid',
                user.userUuid,
                undefined,
            );
        });

        test('rolls back only the charts the dashboard owns', async () => {
            dashboardModel.getVersionByUuid.mockResolvedValueOnce({
                ...targetVersion,
                tiles: [
                    composerTile,
                    {
                        ...composerTile,
                        uuid: 'space-chart-tile-uuid',
                        properties: {
                            ...composerTile.properties,
                            composerChartUuid: 'space-chart-uuid',
                        },
                    },
                ],
            } as Dashboard);
            composerChartModel.lockRollbackPipelines.mockResolvedValueOnce([
                {
                    uuid: 'composer-chart-uuid',
                    restored: pipeline('select 1'),
                    current: pipeline('select 2'),
                },
            ]);

            await service.rollback(account, dashboard.uuid, 'old-version-uuid');

            expect(
                composerChartModel.lockRollbackPipelines,
            ).toHaveBeenCalledWith(
                dashboard.uuid,
                ['composer-chart-uuid', 'space-chart-uuid'],
                'old-version-uuid',
                undefined,
            );
            expect(
                composerChartModel.rollbackToDashboardVersion,
            ).toHaveBeenCalledTimes(1);
            expect(
                composerChartModel.rollbackToDashboardVersion,
            ).toHaveBeenCalledWith(
                'composer-chart-uuid',
                'old-version-uuid',
                user.userUuid,
                undefined,
            );
        });

        test('only refuses an over-limit version that is larger than the current one', async () => {
            const tiles = (count: number) =>
                Array(count).fill(dashboard.tiles[0]);
            const { maxTilesPerTab } = lightdashConfigMock.dashboard;
            const saved = { ...dashboard, tiles: tiles(maxTilesPerTab + 1) };

            dashboardModel.getByIdOrSlug.mockResolvedValueOnce(saved);
            dashboardModel.getVersionByUuid.mockResolvedValueOnce({
                ...targetVersion,
                tiles: tiles(maxTilesPerTab + 1),
            });
            await service.rollback(account, dashboard.uuid, 'old-version-uuid');
            expect(dashboardModel.addVersion).toHaveBeenCalledTimes(1);

            dashboardModel.getByIdOrSlug.mockResolvedValueOnce(saved);
            dashboardModel.getVersionByUuid.mockResolvedValueOnce({
                ...targetVersion,
                tiles: tiles(maxTilesPerTab + 2),
            });
            await expect(
                service.rollback(account, dashboard.uuid, 'old-version-uuid'),
            ).rejects.toThrow(ParameterError);
        });

        test('reads no composer chart for a version without composer tiles', async () => {
            dashboardModel.getVersionByUuid.mockResolvedValueOnce({
                ...targetVersion,
                tiles: [],
            });

            await service.rollback(account, dashboard.uuid, 'old-version-uuid');

            expect(
                composerChartModel.lockRollbackPipelines,
            ).not.toHaveBeenCalled();
            expect(
                composerChartService.assertCanRestore,
            ).not.toHaveBeenCalled();
            expect(dashboardModel.addVersion).toHaveBeenCalled();
        });
    });

    describe('updateCustomMetric', () => {
        const registryMetric = {
            name: 'amount_avg',
            table: 'orders',
            label: 'Avg amount',
            sql: '${TABLE}.amount',
            type: 'average',
        };
        const dashboardWithRegistry = {
            ...dashboard,
            config: {
                isDateZoomDisabled: false,
                customMetrics: [registryMetric],
            },
        };
        const affectedChart = {
            ...chart,
            uuid: 'affected_chart_uuid',
            name: 'Affected chart',
            metricQuery: {
                ...chart.metricQuery,
                additionalMetrics: [registryMetric],
            },
        };
        const updatedMetric = { ...registryMetric, label: 'Avg amount (net)' };

        beforeEach(() => {
            dashboardModel.getByIdOrSlug.mockResolvedValue(
                dashboardWithRegistry as never,
            );
            dashboardModel.getDashboardOwnedChartsUsingMetric.mockResolvedValue(
                [{ uuid: affectedChart.uuid, name: affectedChart.name }],
            );
            savedChartModel.get.mockResolvedValue(affectedChart as never);
        });

        const writtenMetric = {
            ...registryMetric,
            sql: '(SELECT 4242 + 1)',
        };

        test('refuses a shared metric a chart using it would need permission for', async () => {
            projectService.getCustomMetricsNeedingPermission.mockResolvedValueOnce(
                [writtenMetric as never],
            );
            await expect(
                service.updateCustomMetric(user, dashboardUuid, {
                    metric: writtenMetric as never,
                }),
            ).rejects.toThrowError(
                'Custom metrics written in SQL need permission to manage custom fields: Avg amount',
            );
            expect(
                projectService.getCustomMetricsNeedingPermission,
            ).toHaveBeenCalledWith({
                account: expect.anything(),
                projectUuid: affectedChart.projectUuid,
                exploreName: affectedChart.metricQuery.exploreName,
                additionalMetrics: [writtenMetric],
                savedAdditionalMetrics: [registryMetric],
            });
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).not.toHaveBeenCalled();
            expect(savedChartModel.createVersion).not.toHaveBeenCalled();
        });

        test("checks each chart against its own metric, not the registry's", async () => {
            const chartMetric = { ...registryMetric, sql: '${TABLE}.net' };
            savedChartModel.get.mockResolvedValueOnce({
                ...affectedChart,
                metricQuery: {
                    ...affectedChart.metricQuery,
                    additionalMetrics: [chartMetric],
                },
            } as never);
            await service.updateCustomMetric(user, dashboardUuid, {
                metric: updatedMetric as never,
            });
            expect(
                projectService.getCustomMetricsNeedingPermission,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    additionalMetrics: [updatedMetric],
                    savedAdditionalMetrics: [chartMetric],
                }),
            );
        });

        test('saves a shared metric no chart using it needs permission for', async () => {
            await service.updateCustomMetric(user, dashboardUuid, {
                metric: writtenMetric as never,
            });
            expect(dashboardModel.updateLatestVersionConfig).toHaveBeenCalled();
        });

        test('refuses changed SQL on a shared metric no chart uses', async () => {
            dashboardModel.getDashboardOwnedChartsUsingMetric.mockResolvedValueOnce(
                [],
            );
            await expect(
                service.updateCustomMetric(user, dashboardUuid, {
                    metric: writtenMetric as never,
                }),
            ).rejects.toThrowError(
                'Custom metrics written in SQL need permission to manage custom fields: Avg amount',
            );
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).not.toHaveBeenCalled();
        });

        test('swaps the registry entry and re-versions the affected charts', async () => {
            const result = await service.updateCustomMetric(
                user,
                dashboardUuid,
                { metric: updatedMetric as never },
            );

            expect(result.dryRun).toBe(false);
            expect(result.customMetrics).toEqual([updatedMetric]);
            expect(result.affectedCharts).toEqual([
                { uuid: affectedChart.uuid, name: affectedChart.name },
            ]);
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).toHaveBeenCalledWith(
                dashboardUuid,
                expect.objectContaining({ customMetrics: [updatedMetric] }),
                undefined,
            );
            expect(savedChartModel.createVersion).toHaveBeenCalledTimes(1);
            expect(savedChartModel.createVersion).toHaveBeenCalledWith(
                affectedChart.uuid,
                expect.objectContaining({
                    metricQuery: expect.objectContaining({
                        additionalMetrics: [updatedMetric],
                    }),
                }),
                user,
                undefined,
            );
        });

        test('dryRun reports affected charts without writing', async () => {
            const result = await service.updateCustomMetric(
                user,
                dashboardUuid,
                { metric: updatedMetric as never, dryRun: true },
            );

            expect(result.dryRun).toBe(true);
            expect(result.affectedCharts).toEqual([
                { uuid: affectedChart.uuid, name: affectedChart.name },
            ]);
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).not.toHaveBeenCalled();
            expect(savedChartModel.createVersion).not.toHaveBeenCalled();
        });

        test('delete removes the entry without touching charts', async () => {
            const result = await service.deleteCustomMetric(
                user,
                dashboardUuid,
                registryMetric.table,
                registryMetric.name,
                false,
            );

            expect(result.customMetrics).toEqual([]);
            expect(result.affectedCharts).toEqual([
                { uuid: affectedChart.uuid, name: affectedChart.name },
            ]);
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).toHaveBeenCalledWith(
                dashboardUuid,
                expect.objectContaining({ customMetrics: [] }),
            );
            expect(savedChartModel.createVersion).not.toHaveBeenCalled();
        });

        test('delete dryRun reports affected charts without writing', async () => {
            const result = await service.deleteCustomMetric(
                user,
                dashboardUuid,
                registryMetric.table,
                registryMetric.name,
                true,
            );

            expect(result.dryRun).toBe(true);
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).not.toHaveBeenCalled();
        });

        test('delete 404s for a metric not in the registry', async () => {
            await expect(
                service.deleteCustomMetric(
                    user,
                    dashboardUuid,
                    'orders',
                    'unknown_metric',
                    false,
                ),
            ).rejects.toThrowError(NotFoundError);
        });

        test('blocks dashboards managed as code', async () => {
            contentAsCodeProjectSettingsModel.get.mockResolvedValueOnce({
                syncEnabled: true,
            });
            contentAsCodeSnapshotModel.get.mockResolvedValueOnce({
                snapshot: {},
                snapshotHash: 'hash',
            });

            await expect(
                service.updateCustomMetric(user, dashboardUuid, {
                    metric: updatedMetric as never,
                }),
            ).rejects.toThrowError(
                'Shared metrics cannot be edited on a dashboard managed as code',
            );
            expect(
                dashboardModel.updateLatestVersionConfig,
            ).not.toHaveBeenCalled();
        });

        test('rejects identity changes and unknown metrics as not-in-registry', async () => {
            // Identity is the lookup key, so a rename can never match an entry
            await expect(
                service.updateCustomMetric(user, dashboardUuid, {
                    metric: {
                        ...updatedMetric,
                        name: 'renamed_metric',
                    } as never,
                }),
            ).rejects.toThrowError(NotFoundError);
        });
    });
});
