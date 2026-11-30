import { Ability } from '@casl/ability';
import {
    AlreadyExistsError,
    ChartType,
    ConflictError,
    DashboardTileTypes,
    FeatureNotEnabledError,
    ForbiddenError,
    getUserAbilityBuilder,
    OrganizationMemberRole,
    PromotionAction,
    SpaceMemberRole,
    type ComposerChart,
    type ComposerChartOwner,
    type DashboardDAO,
    type DashboardTile,
    type PossibleAbilities,
    type RegisteredAccount,
    type SpaceSummaryBase,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { PromoteService } from './PromoteService';

const organizationUuid = 'organization';
const userUuid = 'promoter';
const previewProjectUuid = 'preview-project';
const upstreamProjectUuid = 'upstream-project';
const upstreamDashboardUuid = 'upstream-dashboard';
const upstreamChartUuid = 'upstream-composer-chart';
const sharedSpaceUuid = 'preview-shared-space';
const upstreamSharedSpaceUuid = 'upstream-shared-space';

const account = {
    authentication: { type: 'session' },
    organization: { organizationUuid, name: 'Org' },
    user: {
        id: userUuid,
        userUuid,
        userId: 1,
        role: OrganizationMemberRole.ADMIN,
        ability: getUserAbilityBuilder({
            user: {
                userUuid,
                organizationUuid,
                role: OrganizationMemberRole.ADMIN,
            },
            projectProfiles: [],
            permissionsConfig: { pat: { enabled: false, allowedOrgRoles: [] } },
        }).builder.build(),
    },
    isAnonymousUser: () => false,
    isServiceAccount: () => false,
} as unknown as RegisteredAccount;

const space = (
    projectUuid: string,
    uuid: string,
    path = 'reports',
): SpaceSummaryBase =>
    ({
        organizationUuid,
        projectUuid,
        uuid,
        name: path === 'reports' ? 'Reports' : 'Shared',
        slug: path,
        path,
        parentSpaceUuid: null,
        inheritParentPermissions: true,
    }) as SpaceSummaryBase;

const composerTile: DashboardTile = {
    uuid: 'composer-tile',
    type: DashboardTileTypes.COMPOSER_CHART,
    x: 0,
    y: 0,
    h: 3,
    w: 6,
    tabUuid: undefined,
    properties: {
        title: 'Revenue',
        hideTitle: false,
        composerChartUuid: 'preview-composer-chart',
        chartName: 'Revenue',
        chartSlug: 'revenue',
    },
};

const dashboard = (
    uuid: string,
    projectUuid: string,
    spaceUuid: string,
): DashboardDAO =>
    ({
        organizationUuid,
        projectUuid,
        uuid,
        versionUuid: `${uuid}-version`,
        dashboardVersionId: 1,
        name: 'Sales',
        description: '',
        slug: 'sales',
        spaceUuid,
        spaceName: 'Reports',
        tiles: [composerTile],
        tabs: [],
        filters: { metrics: [], dimensions: [], tableCalculations: [] },
        owner: null,
        updatedAt: new Date('2026-11-01'),
    }) as unknown as DashboardDAO;

const sourceDashboard = dashboard(
    'preview-dashboard',
    previewProjectUuid,
    'preview-space',
);
const scoped = { projectUuid: previewProjectUuid };

const pipeline = { schemaVersion: 1, nodes: [{ id: 'orders' }] };
const storedChart = (dataAppVizUuid?: string) =>
    ({
        schemaVersion: 1,
        columns: [],
        chartConfig: dataAppVizUuid
            ? {
                  type: ChartType.DATA_APP_VIZ,
                  config: { dataAppVizUuid, dataAppVizVersion: 1 },
              }
            : { type: ChartType.TABLE },
        pivotConfig: null,
        tableConfig: { columnOrder: [] },
    }) as unknown as ComposerChart['chart'];

const composerChart = (overrides: Partial<ComposerChart>): ComposerChart =>
    ({
        uuid: 'preview-composer-chart',
        projectUuid: previewProjectUuid,
        owner: { type: 'dashboard', dashboardUuid: sourceDashboard.uuid },
        name: 'Revenue',
        description: null,
        slug: 'revenue',
        pipeline,
        chart: storedChart(),
        updatedAt: new Date('2026-11-01'),
        ...overrides,
    }) as ComposerChart;

const setup = ({
    upstreamDashboardExists = false,
    upstreamChart = null as ComposerChart | null,
    upstreamChartOwner = {
        type: 'dashboard',
        dashboardUuid: upstreamDashboardUuid,
    },
    sourceChart = composerChart({}),
    upstreamSharedSpaceExists = true,
    upstreamChartDeleted = false,
    upstreamSpaceExists = true,
    newSpaceAccess = [] as { userUuid: string; role: SpaceMemberRole }[],
}: {
    upstreamSpaceExists?: boolean;
    newSpaceAccess?: { userUuid: string; role: SpaceMemberRole }[];
    upstreamDashboardExists?: boolean;
    upstreamChart?: ComposerChart | null;
    upstreamChartOwner?: ComposerChartOwner;
    sourceChart?: ComposerChart;
    upstreamSharedSpaceExists?: boolean;
    upstreamChartDeleted?: boolean;
} = {}) => {
    const upstreamDashboard = dashboard(
        upstreamDashboardUuid,
        upstreamProjectUuid,
        'upstream-space',
    );
    const dashboardModel = {
        getByIdOrSlug: vi.fn(async () => sourceDashboard),
        find: vi.fn(async () =>
            upstreamDashboardExists ? [upstreamDashboard] : [],
        ),
        create: vi.fn(async (_space: string, data: DashboardDAO) => ({
            ...upstreamDashboard,
            tiles: data.tiles,
        })),
        addVersion: vi.fn(async (_uuid: string, data: DashboardDAO) => ({
            ...upstreamDashboard,
            tiles: data.tiles,
        })),
        update: vi.fn(async () => undefined),
        renameSlug: vi.fn(async () => undefined),
        getOrphanedCharts: vi.fn(async () => []),
    };
    const composerChartModel = {
        get: vi.fn(async (uuid: string) =>
            uuid === sourceChart.uuid ? sourceChart : upstreamChart!,
        ),
        findIdentityBySlug: vi.fn(async () =>
            upstreamChart
                ? {
                      uuid: upstreamChart.uuid,
                      deleted: upstreamChartDeleted,
                      owner: upstreamChartOwner,
                  }
                : null,
        ),
        getOwner: vi.fn(async (uuid: string) =>
            uuid === sourceChart.uuid
                ? { projectUuid: previewProjectUuid, owner: sourceChart.owner }
                : {
                      projectUuid: upstreamProjectUuid,
                      owner: upstreamChartOwner,
                  },
        ),
        moveToSpace: vi.fn(async () => undefined),
        deleteOrphans: vi.fn(async () => undefined),
    };
    const composerChartService = {
        isEnabled: vi.fn(async () => true),
        preflightDashboard: vi.fn(async () => undefined),
        preflightSpaceWrite: vi.fn(
            async (
                _account: RegisteredAccount,
                _projectUuid: string,
                _spaceUuid: string,
                _composerChartUuid: string | null,
            ): Promise<void> => undefined,
        ),
        preflightPipeline: vi.fn(async () => undefined),
        writeFromCode: vi.fn(async () => upstreamChartUuid),
    };
    const rehearsal = { rollback: vi.fn(async () => undefined) };
    const appGenerateService = {
        getDataAppPromoteChanges: vi.fn(async () => []),
        promoteAppsForDashboard: vi.fn(
            async (_user: unknown, _project: string, appUuids: string[]) =>
                appUuids.map((appUuid) => ({
                    sourceAppUuid: appUuid,
                    upstreamAppUuid: `upstream-${appUuid}`,
                    upstreamAppVersion: 7,
                })),
        ),
    };
    const spaceModel = {
        database: { transaction: vi.fn(async () => rehearsal) },
        getSpaceSummary: vi.fn(async (uuid: string) =>
            uuid === sharedSpaceUuid
                ? space(previewProjectUuid, sharedSpaceUuid, 'shared')
                : space(previewProjectUuid, 'preview-space'),
        ),
        getSpaceAncestors: vi.fn(async () => []),
        find: vi.fn(async ({ path }: { path: string }) => {
            if (path !== 'shared') {
                return upstreamSpaceExists
                    ? [space(upstreamProjectUuid, 'upstream-space')]
                    : [];
            }
            return upstreamSharedSpaceExists
                ? [
                      space(
                          upstreamProjectUuid,
                          upstreamSharedSpaceUuid,
                          'shared',
                      ),
                  ]
                : [];
        }),
        createSpace: vi.fn(
            async (_data: unknown, opts: { path: string; trx?: unknown }) => {
                if (opts.trx) {
                    return space(
                        upstreamProjectUuid,
                        opts.path === 'shared'
                            ? 'rehearsed-shared'
                            : 'rehearsed-space',
                        opts.path,
                    );
                }
                return opts.path === 'shared'
                    ? space(
                          upstreamProjectUuid,
                          upstreamSharedSpaceUuid,
                          'shared',
                      )
                    : space(upstreamProjectUuid, 'created-space');
            },
        ),
        update: vi.fn(async () => undefined),
    };
    const service = new PromoteService({
        agentActionLogModel: { insert: vi.fn() },
        lightdashConfig: lightdashConfigMock,
        analytics: analyticsMock,
        projectModel: {
            getSummary: vi.fn(async (projectUuid: string) => ({
                projectUuid,
                organizationUuid,
                upstreamProjectUuid,
            })),
            getUpstreamDashboardUuidFromPreview: vi.fn(async () => null),
            getConnectionRoute: vi.fn(async () => 'single'),
        } as never,
        spaceModel: spaceModel as never,
        savedChartModel: {} as never,
        savedSqlModel: {} as never,
        dashboardModel: dashboardModel as never,
        spacePermissionService: {
            resolveAccess: vi.fn(
                async (
                    _user: string,
                    { spaceUuid }: { spaceUuid: string },
                ) => ({
                    organizationUuid,
                    projectUuid: spaceUuid.startsWith('preview')
                        ? previewProjectUuid
                        : upstreamProjectUuid,
                    inheritsFromOrgOrProject: true,
                    access: spaceUuid.startsWith('rehearsed')
                        ? newSpaceAccess
                        : [],
                }),
            ),
        } as never,
        warehouseConnectionModel: {} as never,
        getDocumentService: () => ({}) as never,
        appModel: {} as never,
        getAppGenerateService: () => appGenerateService as never,
        composerChartModel: composerChartModel as never,
        getComposerChartService: () => composerChartService as never,
    });
    return {
        service,
        dashboardModel,
        spaceModel,
        composerChartModel,
        composerChartService,
        appGenerateService,
        rehearsal,
    };
};

const promotedComposerTileUuid = (tiles: DashboardTile[]) =>
    tiles.flatMap((tile) =>
        tile.type === DashboardTileTypes.COMPOSER_CHART
            ? [tile.properties.composerChartUuid]
            : [],
    );

describe('promoting a dashboard with composer charts', () => {
    test('the diff lists a chart the upstream lacks as created, after checking the pipeline against upstream', async () => {
        const { service, composerChartService } = setup();

        const changes = await service.getPromoteDashboardDiff(
            account,
            sourceDashboard.uuid,
            scoped,
        );

        expect(changes.composerCharts).toEqual([
            {
                action: PromotionAction.CREATE,
                data: expect.objectContaining({
                    oldUuid: 'preview-composer-chart',
                    slug: 'revenue',
                    name: 'Revenue',
                    projectUuid: upstreamProjectUuid,
                }),
            },
        ]);
        expect(composerChartService.preflightPipeline).toHaveBeenCalledWith(
            account,
            { organizationUuid, projectUuid: upstreamProjectUuid },
            pipeline,
        );
    });

    test('creates the chart on the new upstream dashboard and points the tile at it', async () => {
        const { service, dashboardModel, composerChartService } = setup();

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(
            promotedComposerTileUuid(
                dashboardModel.create.mock.calls[0][1].tiles,
            ),
        ).toEqual([]);
        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            {
                slug: 'revenue',
                owner: {
                    type: 'dashboard',
                    dashboardUuid: upstreamDashboardUuid,
                },
                liveOwner: { type: 'dashboard' },
                name: 'Revenue',
                description: null,
                pipeline,
                chart: storedChart(),
            },
        );
        expect(
            promotedComposerTileUuid(
                dashboardModel.addVersion.mock.calls[0][1].tiles,
            ),
        ).toEqual([upstreamChartUuid]);
    });

    test('a re-promote updates the upstream chart in place and removes composer charts no longer shown', async () => {
        const {
            service,
            dashboardModel,
            composerChartModel,
            composerChartService,
        } = setup({
            upstreamDashboardExists: true,
            upstreamChart: composerChart({
                uuid: upstreamChartUuid,
                projectUuid: upstreamProjectUuid,
                owner: {
                    type: 'dashboard',
                    dashboardUuid: upstreamDashboardUuid,
                },
                pipeline: { schemaVersion: 1, nodes: [] } as never,
            }),
        });

        const changes = await service.getPromoteDashboardDiff(
            account,
            sourceDashboard.uuid,
            scoped,
        );
        expect(changes.composerCharts?.[0].action).toBe(PromotionAction.UPDATE);

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            expect.objectContaining({
                slug: 'revenue',
                owner: {
                    type: 'dashboard',
                    dashboardUuid: upstreamDashboardUuid,
                },
                pipeline,
            }),
        );
        expect(
            promotedComposerTileUuid(
                dashboardModel.addVersion.mock.calls[0][1].tiles,
            ),
        ).toEqual([upstreamChartUuid]);
        expect(composerChartModel.deleteOrphans).toHaveBeenCalledWith(
            upstreamDashboardUuid,
            new Set(),
        );
    });

    test('an unchanged chart is left alone', async () => {
        const { service, composerChartService } = setup({
            upstreamDashboardExists: true,
            upstreamChart: composerChart({
                uuid: upstreamChartUuid,
                projectUuid: upstreamProjectUuid,
                owner: {
                    type: 'dashboard',
                    dashboardUuid: upstreamDashboardUuid,
                },
            }),
        });

        const changes = await service.getPromoteDashboardDiff(
            account,
            sourceDashboard.uuid,
            scoped,
        );
        expect(changes.composerCharts?.[0].action).toBe(
            PromotionAction.NO_CHANGES,
        );
        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    test('refuses before any write when the user cannot save the pipeline upstream', async () => {
        const { service, dashboardModel, composerChartService } = setup();
        composerChartService.preflightPipeline.mockRejectedValueOnce(
            new ForbiddenError('You need SQL runner permission'),
        );

        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toThrow('You need SQL runner permission');
        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    test('with the composer-charts flag off, refuses even when every composer chart is unchanged', async () => {
        const { service, dashboardModel, composerChartService } = setup({
            upstreamDashboardExists: true,
            upstreamChart: composerChart({
                uuid: upstreamChartUuid,
                projectUuid: upstreamProjectUuid,
                owner: {
                    type: 'dashboard',
                    dashboardUuid: upstreamDashboardUuid,
                },
            }),
        });
        composerChartService.isEnabled.mockResolvedValue(false);

        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toBeInstanceOf(FeatureNotEnabledError);
        expect(dashboardModel.addVersion).not.toHaveBeenCalled();
    });

    test('refuses without reading upstream charts when the user cannot update the upstream dashboard', async () => {
        const { service, composerChartModel, composerChartService } = setup({
            upstreamDashboardExists: true,
        });
        composerChartService.preflightDashboard.mockRejectedValue(
            new ForbiddenError(
                "You don't have permission to update this dashboard",
            ),
        );

        await expect(
            service.getPromoteDashboardDiff(
                account,
                sourceDashboard.uuid,
                scoped,
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(composerChartService.preflightDashboard).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            upstreamDashboardUuid,
        );
        expect(composerChartModel.findIdentityBySlug).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    test('refuses before any write when the user cannot save charts where a new upstream dashboard goes', async () => {
        const { service, dashboardModel, composerChartService } = setup();
        const cannotSaveCharts = {
            ...account,
            user: {
                ...account.user,
                ability: new Ability<PossibleAbilities>([
                    { action: 'manage', subject: 'all' },
                    { action: 'create', subject: 'SavedChart', inverted: true },
                ]),
            },
        } as RegisteredAccount;

        await expect(
            service.promoteDashboard(
                cannotSaveCharts,
                sourceDashboard.uuid,
                scoped,
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    describe('into an upstream space that does not exist yet', () => {
        // Can create spaces and dashboards anywhere; charts only as a space editor
        const spaceEditorOnly = {
            ...account,
            user: {
                ...account.user,
                ability: new Ability<PossibleAbilities>([
                    { action: 'manage', subject: 'Space' },
                    { action: 'manage', subject: 'Dashboard' },
                    {
                        action: 'create',
                        subject: 'SavedChart',
                        conditions: {
                            access: {
                                $elemMatch: {
                                    userUuid,
                                    role: SpaceMemberRole.EDITOR,
                                },
                            },
                        },
                    },
                ]),
            },
        } as RegisteredAccount;

        test('the diff and the write refuse, writing nothing, when the new space would not let the user save charts', async () => {
            const {
                service,
                spaceModel,
                rehearsal,
                dashboardModel,
                composerChartService,
            } = setup({
                upstreamSpaceExists: false,
                newSpaceAccess: [{ userUuid, role: SpaceMemberRole.VIEWER }],
            });

            await expect(
                service.getPromoteDashboardDiff(
                    spaceEditorOnly,
                    sourceDashboard.uuid,
                    scoped,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            await expect(
                service.promoteDashboard(
                    spaceEditorOnly,
                    sourceDashboard.uuid,
                    scoped,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(spaceModel.createSpace).toHaveBeenCalledTimes(2);
            expect(
                spaceModel.createSpace.mock.calls.every(
                    ([, opts]) => opts.trx === rehearsal,
                ),
            ).toBe(true);
            expect(rehearsal.rollback).toHaveBeenCalledTimes(2);
            expect(dashboardModel.create).not.toHaveBeenCalled();
            expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
        });

        test('the promote goes ahead when the new space would let the user save charts', async () => {
            const {
                service,
                spaceModel,
                rehearsal,
                dashboardModel,
                composerChartService,
            } = setup({
                upstreamSpaceExists: false,
                newSpaceAccess: [{ userUuid, role: SpaceMemberRole.EDITOR }],
            });

            await service.promoteDashboard(
                spaceEditorOnly,
                sourceDashboard.uuid,
                scoped,
            );

            expect(rehearsal.rollback).toHaveBeenCalledTimes(1);
            expect(
                spaceModel.createSpace.mock.calls.map(([, opts]) => opts.trx),
            ).toEqual([rehearsal, undefined]);
            expect(dashboardModel.create.mock.calls[0][0]).toBe(
                'created-space',
            );
            expect(composerChartService.writeFromCode).toHaveBeenCalled();
        });

        test('nothing is checked when no composer chart would be written', async () => {
            const { service, spaceModel, dashboardModel } = setup({
                upstreamSpaceExists: false,
            });
            dashboardModel.getByIdOrSlug.mockResolvedValueOnce({
                ...sourceDashboard,
                tiles: [
                    {
                        ...composerTile,
                        properties: {
                            ...composerTile.properties,
                            composerChartUuid: null,
                        },
                    },
                ],
            } as DashboardDAO);

            await service.promoteDashboard(
                spaceEditorOnly,
                sourceDashboard.uuid,
                scoped,
            );

            expect(spaceModel.database.transaction).not.toHaveBeenCalled();
            expect(dashboardModel.create).toHaveBeenCalled();
        });
    });

    test('refuses when the slug belongs to a composer chart on another upstream dashboard', async () => {
        const { service, dashboardModel, composerChartService } = setup({
            upstreamChart: composerChart({
                uuid: 'someone-elses-chart',
                projectUuid: upstreamProjectUuid,
            }),
            upstreamChartOwner: {
                type: 'dashboard',
                dashboardUuid: 'another-dashboard',
            },
        });

        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toBeInstanceOf(AlreadyExistsError);
        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    test('carries the custom chart type the chart uses', async () => {
        const { service, appGenerateService, composerChartService } = setup({
            sourceChart: composerChart({ chart: storedChart('pills') }),
        });

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(appGenerateService.promoteAppsForDashboard).toHaveBeenCalledWith(
            expect.anything(),
            previewProjectUuid,
            ['pills'],
        );
        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            expect.objectContaining({
                chart: expect.objectContaining({
                    chartConfig: {
                        type: ChartType.DATA_APP_VIZ,
                        config: {
                            dataAppVizUuid: 'upstream-pills',
                            dataAppVizVersion: 7,
                        },
                    },
                }),
            }),
        );
    });
});

describe('promoting a dashboard showing a chart a space owns', () => {
    const referenced = composerChart({
        owner: { type: 'space', spaceUuid: sharedSpaceUuid },
    });
    const upstreamSpaceChart = (pipelineOverride?: unknown) =>
        composerChart({
            uuid: upstreamChartUuid,
            projectUuid: upstreamProjectUuid,
            owner: { type: 'space', spaceUuid: upstreamSharedSpaceUuid },
            ...(pipelineOverride !== undefined && {
                pipeline: pipelineOverride as never,
            }),
        });

    test('the diff lists the chart as created in the matching upstream space', async () => {
        const { service } = setup({
            sourceChart: referenced,
            upstreamSharedSpaceExists: false,
        });

        const changes = await service.getPromoteDashboardDiff(
            account,
            sourceDashboard.uuid,
            scoped,
        );

        expect(changes.composerCharts).toEqual([
            {
                action: PromotionAction.CREATE,
                data: expect.objectContaining({
                    oldUuid: referenced.uuid,
                    spacePath: 'shared',
                }),
            },
        ]);
        expect(changes.spaces).toContainEqual({
            action: PromotionAction.CREATE,
            data: expect.objectContaining({
                path: 'shared',
                projectUuid: upstreamProjectUuid,
            }),
        });
    });

    test('creates the chart in the matching upstream space and points the tile at it', async () => {
        const { service, dashboardModel, composerChartService } = setup({
            sourceChart: referenced,
        });

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            expect.objectContaining({
                slug: 'revenue',
                owner: { type: 'space', spaceUuid: upstreamSharedSpaceUuid },
                pipeline,
            }),
        );
        expect(
            promotedComposerTileUuid(
                dashboardModel.addVersion.mock.calls[0][1].tiles,
            ),
        ).toEqual([upstreamChartUuid]);
    });

    describe('into an upstream space that does not exist yet', () => {
        // Can write charts anywhere except in a space they only view
        const noChartsAsViewer = {
            ...account,
            user: {
                ...account.user,
                ability: new Ability<PossibleAbilities>([
                    { action: 'manage', subject: 'Space' },
                    { action: 'manage', subject: 'Dashboard' },
                    { action: 'manage', subject: 'SavedChart' },
                    {
                        action: 'create',
                        subject: 'SavedChart',
                        inverted: true,
                        conditions: {
                            access: {
                                $elemMatch: {
                                    userUuid,
                                    role: SpaceMemberRole.VIEWER,
                                },
                            },
                        },
                    },
                ]),
            },
        } as RegisteredAccount;
        const newChart = { sourceChart: referenced };
        const movedMatch = {
            sourceChart: { ...referenced, updatedAt: new Date('2026-11-02') },
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner: {
                type: 'space',
                spaceUuid: 'elsewhere',
            } as ComposerChartOwner,
        };

        test.each([
            ['a new chart', newChart],
            ['an updated match moving there', movedMatch],
        ])(
            'the diff and the write refuse %s, writing nothing, when the new space would not let the user save charts',
            async (_label, chart) => {
                const {
                    service,
                    spaceModel,
                    rehearsal,
                    dashboardModel,
                    composerChartModel,
                    composerChartService,
                } = setup({
                    ...chart,
                    upstreamDashboardExists: true,
                    upstreamSharedSpaceExists: false,
                    newSpaceAccess: [
                        { userUuid, role: SpaceMemberRole.VIEWER },
                    ],
                });

                await expect(
                    service.getPromoteDashboardDiff(
                        noChartsAsViewer,
                        sourceDashboard.uuid,
                        scoped,
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                await expect(
                    service.promoteDashboard(
                        noChartsAsViewer,
                        sourceDashboard.uuid,
                        scoped,
                    ),
                ).rejects.toBeInstanceOf(ForbiddenError);
                expect(
                    spaceModel.createSpace.mock.calls.map(([, opts]) => [
                        opts.path,
                        opts.trx,
                    ]),
                ).toEqual([
                    ['shared', rehearsal],
                    ['shared', rehearsal],
                ]);
                expect(rehearsal.rollback).toHaveBeenCalledTimes(2);
                expect(dashboardModel.addVersion).not.toHaveBeenCalled();
                expect(composerChartModel.moveToSpace).not.toHaveBeenCalled();
                expect(
                    composerChartService.writeFromCode,
                ).not.toHaveBeenCalled();
            },
        );

        test('the promote goes ahead when the new space would let the user save charts', async () => {
            const { service, spaceModel, rehearsal, composerChartService } =
                setup({
                    ...newChart,
                    upstreamDashboardExists: true,
                    upstreamSharedSpaceExists: false,
                    newSpaceAccess: [
                        { userUuid, role: SpaceMemberRole.EDITOR },
                    ],
                });

            await service.promoteDashboard(
                noChartsAsViewer,
                sourceDashboard.uuid,
                scoped,
            );

            expect(
                spaceModel.createSpace.mock.calls.map(([, opts]) => opts.trx),
            ).toEqual([rehearsal, undefined]);
            expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
                noChartsAsViewer,
                upstreamProjectUuid,
                expect.objectContaining({
                    owner: {
                        type: 'space',
                        spaceUuid: upstreamSharedSpaceUuid,
                    },
                }),
            );
        });

        test("a new dashboard showing only a space's chart is not checked in the dashboard's new space", async () => {
            const { service, spaceModel, composerChartService } = setup({
                ...newChart,
                upstreamSpaceExists: false,
                newSpaceAccess: [{ userUuid, role: SpaceMemberRole.VIEWER }],
            });

            await service.promoteDashboard(
                noChartsAsViewer,
                sourceDashboard.uuid,
                scoped,
            );

            expect(spaceModel.database.transaction).not.toHaveBeenCalled();
            expect(composerChartService.writeFromCode).toHaveBeenCalled();
        });
    });

    test('creates the upstream space by path when it is missing', async () => {
        const { service, spaceModel, composerChartService } = setup({
            sourceChart: referenced,
            upstreamSharedSpaceExists: false,
        });

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(spaceModel.createSpace).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Shared' }),
            expect.objectContaining({
                projectUuid: upstreamProjectUuid,
                path: 'shared',
            }),
        );
        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            expect.objectContaining({
                owner: { type: 'space', spaceUuid: upstreamSharedSpaceUuid },
            }),
        );
    });

    test('moves an updated upstream match to the space matching the source path, as classic charts do', async () => {
        const {
            service,
            spaceModel,
            composerChartModel,
            composerChartService,
        } = setup({
            sourceChart: { ...referenced, updatedAt: new Date('2026-11-02') },
            upstreamDashboardExists: true,
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner: { type: 'space', spaceUuid: 'elsewhere' },
        });

        const changes = await service.getPromoteDashboardDiff(
            account,
            sourceDashboard.uuid,
            scoped,
        );
        expect(changes.composerCharts?.[0].action).toBe(PromotionAction.UPDATE);

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(composerChartService.preflightSpaceWrite).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            upstreamSharedSpaceUuid,
            upstreamChartUuid,
        );
        expect(
            composerChartService.preflightSpaceWrite,
        ).not.toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            'elsewhere',
            expect.anything(),
        );
        expect(composerChartModel.moveToSpace).toHaveBeenCalledWith({
            projectUuid: upstreamProjectUuid,
            composerChartUuid: upstreamChartUuid,
            sourceSpaceUuid: 'elsewhere',
            targetSpaceUuid: upstreamSharedSpaceUuid,
        });
        // Moved first, so the version is written where promote checked it
        expect(
            composerChartModel.moveToSpace.mock.invocationCallOrder[0],
        ).toBeLessThan(
            composerChartService.writeFromCode.mock.invocationCallOrder[0],
        );
        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            expect.objectContaining({
                slug: 'revenue',
                owner: { type: 'space', spaceUuid: upstreamSharedSpaceUuid },
                liveOwner: {
                    type: 'space',
                    spaceUuid: upstreamSharedSpaceUuid,
                },
                pipeline,
            }),
        );
        expect(spaceModel.createSpace).not.toHaveBeenCalled();
    });

    // Classic's rule: a newer source, or another name or description
    test.each([
        [
            'a custom chart type switched in the source',
            {
                chart: storedChart('other-pills'),
                updatedAt: new Date('2026-11-02'),
            },
            { chart: storedChart('upstream-pills') },
            PromotionAction.UPDATE,
        ],
        [
            'an unedited source bound to its upstream chart type copy',
            { chart: storedChart('pills') },
            { chart: storedChart('upstream-pills') },
            PromotionAction.NO_CHANGES,
        ],
        [
            'an upstream chart edited after the source',
            {},
            {
                pipeline: { schemaVersion: 1, nodes: [] } as never,
                updatedAt: new Date('2026-11-02'),
            },
            PromotionAction.NO_CHANGES,
        ],
        ['a source renamed', { name: 'Renamed' }, {}, PromotionAction.UPDATE],
    ] as const)(
        '%s is a space chart change only as for classic charts',
        async (_, sourceOverrides, upstreamOverrides, expected) => {
            const { service, composerChartService } = setup({
                sourceChart: composerChart({
                    owner: { type: 'space', spaceUuid: sharedSpaceUuid },
                    ...sourceOverrides,
                }),
                upstreamDashboardExists: true,
                upstreamChart: composerChart({
                    uuid: upstreamChartUuid,
                    projectUuid: upstreamProjectUuid,
                    owner: { type: 'space', spaceUuid: 'elsewhere' },
                    ...upstreamOverrides,
                }),
                upstreamChartOwner: { type: 'space', spaceUuid: 'elsewhere' },
            });

            const changes = await service.getPromoteDashboardDiff(
                account,
                sourceDashboard.uuid,
                scoped,
            );
            expect(changes.composerCharts?.[0].action).toBe(expected);
            await service.promoteDashboard(
                account,
                sourceDashboard.uuid,
                scoped,
            );
            expect(composerChartService.writeFromCode.mock.calls.length).toBe(
                expected === PromotionAction.UPDATE ? 1 : 0,
            );
        },
    );

    test.each([
        ['before its changes are listed', 0],
        ['after its changes are listed, before it is written', 1],
    ])(
        'refuses a source chart moved since its space was checked, %s',
        async (_, readsBeforeMove) => {
            const { service, composerChartModel, composerChartService } = setup(
                { sourceChart: referenced },
            );
            const moved = {
                ...referenced,
                owner: { type: 'space', spaceUuid: 'preview-private' },
            } as ComposerChart;
            let sourceReads = 0;
            composerChartModel.get.mockImplementation(async (uuid: string) => {
                if (uuid !== referenced.uuid) throw new Error('unexpected');
                sourceReads += 1;
                return sourceReads > readsBeforeMove ? moved : referenced;
            });

            await expect(
                service.promoteDashboard(account, sourceDashboard.uuid, scoped),
            ).rejects.toBeInstanceOf(ConflictError);
            expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
            // A moved chart's pipeline is not checked against the upstream either
            expect(
                composerChartService.preflightPipeline,
            ).not.toHaveBeenCalled();
        },
    );

    test('leaves an unchanged upstream match in its own space, as classic charts do', async () => {
        const {
            service,
            composerChartModel,
            composerChartService,
            dashboardModel,
        } = setup({
            sourceChart: referenced,
            upstreamDashboardExists: true,
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner: { type: 'space', spaceUuid: 'elsewhere' },
        });

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(composerChartModel.moveToSpace).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
        expect(dashboardModel.addVersion).toHaveBeenCalled();
    });

    test('updates a match already in the space matching the source path without moving it', async () => {
        const { service, composerChartModel, composerChartService } = setup({
            sourceChart: { ...referenced, updatedAt: new Date('2026-11-02') },
            upstreamDashboardExists: true,
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner: {
                type: 'space',
                spaceUuid: upstreamSharedSpaceUuid,
            },
        });

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(composerChartModel.moveToSpace).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).toHaveBeenCalledWith(
            account,
            upstreamProjectUuid,
            expect.objectContaining({
                liveOwner: {
                    type: 'space',
                    spaceUuid: upstreamSharedSpaceUuid,
                },
            }),
        );
    });

    test('an unchanged upstream match needs promote only, as for classic charts', async () => {
        const { service, composerChartService } = setup({
            sourceChart: referenced,
            upstreamDashboardExists: true,
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner: { type: 'space', spaceUuid: 'elsewhere' },
        });

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(composerChartService.preflightSpaceWrite).not.toHaveBeenCalled();
    });

    test('refuses an updated upstream match elsewhere when the user cannot update charts in the space matching its path', async () => {
        const { service, dashboardModel, composerChartService } = setup({
            sourceChart: { ...referenced, updatedAt: new Date('2026-11-02') },
            upstreamDashboardExists: true,
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner: { type: 'space', spaceUuid: 'elsewhere' },
        });
        composerChartService.preflightSpaceWrite.mockImplementation(
            async (_account, _project, spaceUuid): Promise<void> => {
                if (spaceUuid === upstreamSharedSpaceUuid) {
                    throw new ForbiddenError(
                        "You don't have permission to save composer charts here",
                    );
                }
            },
        );

        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(dashboardModel.addVersion).not.toHaveBeenCalled();
    });

    // Classic's upstream chart check: promote on a match, manage for a new chart
    test.each([
        ['promote on an upstream match', 'promote', true, true],
        [
            'promote on a match whose path space is missing',
            'promote',
            true,
            false,
        ],
        ['manage for a new chart', 'manage', false, true],
    ] as const)(
        'refuses before any write without %s',
        async (_, action, upstreamChartExists, upstreamSharedSpaceExists) => {
            const { service, dashboardModel, composerChartService } = setup({
                sourceChart: referenced,
                upstreamDashboardExists: true,
                upstreamSharedSpaceExists,
                ...(upstreamChartExists && {
                    upstreamChart: upstreamSpaceChart(),
                    upstreamChartOwner: {
                        type: 'space',
                        spaceUuid: 'elsewhere',
                    },
                }),
            });
            const cannotUpstream = {
                ...account,
                user: {
                    ...account.user,
                    ability: new Ability<PossibleAbilities>([
                        { action: 'manage', subject: 'all' },
                        {
                            action,
                            subject: 'SavedChart',
                            conditions: { projectUuid: upstreamProjectUuid },
                            inverted: true,
                        },
                        // Every narrower grant stays, so only the action named is missing
                        ...(['create', 'update', 'promote'] as const)
                            .filter((granted) => granted !== action)
                            .map((granted) => ({
                                action: granted,
                                subject: 'SavedChart' as const,
                                conditions: {
                                    projectUuid: upstreamProjectUuid,
                                },
                            })),
                    ]),
                },
            } as RegisteredAccount;

            await expect(
                service.promoteDashboard(
                    cannotUpstream,
                    sourceDashboard.uuid,
                    scoped,
                ),
            ).rejects.toThrow('in the upstream project');
            expect(dashboardModel.addVersion).not.toHaveBeenCalled();
            expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
        },
    );

    test.each([
        [
            "a dashboard's trashed chart into a space",
            referenced,
            {
                type: 'dashboard',
                dashboardUuid: upstreamDashboardUuid,
            } as ComposerChartOwner,
        ],
        [
            "a space's trashed chart onto the dashboard",
            composerChart({}),
            {
                type: 'space',
                spaceUuid: upstreamSharedSpaceUuid,
            } as ComposerChartOwner,
        ],
    ])('refuses to revive %s', async (_, sourceChart, upstreamChartOwner) => {
        const { service, dashboardModel, composerChartService } = setup({
            sourceChart,
            upstreamChart: upstreamSpaceChart(),
            upstreamChartOwner,
            upstreamChartDeleted: true,
        });

        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toBeInstanceOf(AlreadyExistsError);
        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    test('promotes without the chart write check on the upstream dashboard when the dashboard owns no composer chart', async () => {
        const { service, composerChartService } = setup({
            sourceChart: referenced,
            upstreamDashboardExists: true,
        });
        composerChartService.preflightDashboard.mockRejectedValue(
            new ForbiddenError(
                "You don't have permission to save composer charts here",
            ),
        );

        await service.promoteDashboard(account, sourceDashboard.uuid, scoped);

        expect(composerChartService.writeFromCode).toHaveBeenCalledOnce();
    });

    test("a chart in the dashboard's own space lists that space once", async () => {
        const { service } = setup({
            sourceChart: composerChart({
                owner: { type: 'space', spaceUuid: 'preview-space' },
            }),
        });

        const changes = await service.getPromoteDashboardDiff(
            account,
            sourceDashboard.uuid,
            scoped,
        );

        expect(
            changes.spaces.filter((change) => change.data.path === 'reports'),
        ).toHaveLength(1);
        expect(changes.composerCharts?.[0].data.spacePath).toBe('reports');
    });

    test.each([
        ['the upstream of this dashboard', upstreamDashboardUuid],
        ['another dashboard', 'another-dashboard'],
    ])(
        'refuses an upstream match owned by %s, before any write',
        async (_, ownerDashboardUuid) => {
            const { service, dashboardModel, composerChartService } = setup({
                sourceChart: referenced,
                upstreamChart: upstreamSpaceChart(),
                upstreamChartOwner: {
                    type: 'dashboard',
                    dashboardUuid: ownerDashboardUuid,
                },
            });

            await expect(
                service.promoteDashboard(account, sourceDashboard.uuid, scoped),
            ).rejects.toBeInstanceOf(AlreadyExistsError);
            expect(dashboardModel.create).not.toHaveBeenCalled();
            expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
        },
    );

    test('refuses before any write when the user cannot save charts in the upstream space', async () => {
        const { service, dashboardModel, composerChartService } = setup({
            sourceChart: referenced,
        });
        composerChartService.preflightSpaceWrite.mockRejectedValue(
            new ForbiddenError(
                "You don't have permission to save composer charts here",
            ),
        );

        await expect(
            service.promoteDashboard(account, sourceDashboard.uuid, scoped),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });

    test('refuses before any write or upstream read when the user cannot promote charts from its space', async () => {
        const {
            service,
            dashboardModel,
            composerChartModel,
            composerChartService,
        } = setup({
            sourceChart: referenced,
            upstreamDashboardExists: true,
            upstreamChart: upstreamSpaceChart(),
        });
        const cannotPromoteCharts = {
            ...account,
            user: {
                ...account.user,
                ability: new Ability<PossibleAbilities>([
                    { action: 'manage', subject: 'all' },
                    {
                        action: 'promote',
                        subject: 'SavedChart',
                        inverted: true,
                    },
                ]),
            },
        } as RegisteredAccount;

        await expect(
            service.promoteDashboard(
                cannotPromoteCharts,
                sourceDashboard.uuid,
                scoped,
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(composerChartModel.findIdentityBySlug).not.toHaveBeenCalled();
        expect(dashboardModel.create).not.toHaveBeenCalled();
        expect(composerChartService.writeFromCode).not.toHaveBeenCalled();
    });
});
