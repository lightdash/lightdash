import { Ability, subject } from '@casl/ability';
import {
    AlreadyExistsError,
    ChartSummary,
    ChartType,
    ConflictError,
    DashboardDAO,
    DashboardTileTypes,
    DEFAULT_USER_SPACES_PARENT_NAME,
    FeatureFlags,
    FeatureNotEnabledError,
    ForbiddenError,
    getDeepestPaths,
    getDocumentSavedChartLinks,
    getErrorMessage,
    isDashboardChartTileType,
    isDashboardComposerChartTile,
    isDashboardDataAppTileType,
    isSubPath,
    mapDocumentCharts,
    mapDocumentSavedChartLinks,
    NotFoundError,
    ParameterError,
    PromotedChart as PromotedChangeChart,
    PromotedSqlChart as PromotedChangeSqlChart,
    PromotedSpace,
    PromotionAction,
    PromotionChanges,
    SavedChartDAO,
    SessionUser,
    Space,
    SpaceAccess,
    SpaceGroup,
    UnexpectedServerError,
    UpdateSqlChart,
    type ComposerChartOwner,
    type Document,
    type DocumentChartContent,
    type DocumentContent,
    type DocumentSavedChartKind,
    type RegisteredAccount,
    type SpaceSummaryBase,
    type UUID,
    type UuidOrSlug,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { type Knex } from 'knex';
import { validate as isValidUuid } from 'uuid';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { toSessionUser } from '../../auth/account/account';
import { LightdashConfig } from '../../config/parseConfig';
import type { AppGenerateService } from '../../ee/services/AppGenerateService/AppGenerateService';
import type { CaslAuditWrapper } from '../../logging/caslAuditWrapper';
import Logger from '../../logging/logger';
import { type AgentActionLogModel } from '../../models/AgentActionLogModel';
import type { AppModel } from '../../models/AppModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import {
    SavedSqlModel,
    type SqlChartConnectionBinding,
} from '../../models/SavedSqlModel';
import { SpaceModel } from '../../models/SpaceModel';
import { getContentWriteAgentIdentity } from '../AiAccessService/agentExecutionContext';
import { logAgentContentWrite } from '../AiAccessService/logAgentContentWrite';
import { BaseService } from '../BaseService';
import {
    getContentConnectionName,
    listContentConnections,
    type ContentConnectionModels,
} from '../CoderService/handlers/contentConnections';
import type { DocumentService } from '../DocumentService/DocumentService';
import type {
    SpaceAccessContextForCasl,
    SpacePermissionService,
} from '../SpaceService/SpacePermissionService';
import {
    getComposerChartChanges,
    preflightComposerChartChanges,
    upsertComposerCharts,
    type PromoteComposerChartModel,
    type PromoteComposerChartService,
} from './composerChartTiles';

export type PromotedChart = {
    projectUuid: string;
    chart: SavedChartDAO;
    space: PromotedSpace; // even if chart belongs to dashboard, this is not undefined
    spaces: PromotedSpace[];
    spaceAccessContext: SpaceAccessContextForCasl | undefined;
};
export type UpstreamChart = {
    projectUuid: string;
    chart: (ChartSummary & { updatedAt: Date }) | undefined;
    space: PromotedSpace | undefined;
    spaceAccessContext: SpaceAccessContextForCasl | undefined;
    spaceIsDefaultUserSpacesParent?: boolean;
    dashboardUuid?: string; // dashboard uuid if chart belongs to dashboard
};
export type PromotedDashboard = {
    projectUuid: string;
    dashboard: DashboardDAO;
    space: PromotedSpace;
    spaces: PromotedSpace[];
    spaceAccessContext: SpaceAccessContextForCasl | undefined;
};

export type UpstreamDashboard = {
    projectUuid: string;
    dashboard:
        | Pick<DashboardDAO, 'uuid' | 'name' | 'spaceUuid' | 'description'>
        | undefined;
    space: PromotedSpace | undefined;
    spaceAccessContext: SpaceAccessContextForCasl | undefined;
    spaceIsDefaultUserSpacesParent?: boolean;
};

type PromotedSqlChart = {
    projectUuid: string;
    chart: SavedSqlChart;
    space: PromotedSpace;
    spaces: PromotedSpace[];
    spaceAccessContext: SpaceAccessContextForCasl | undefined;
};

type UpstreamSqlChart = {
    projectUuid: string;
    chart: SavedSqlChart | undefined;
    space: PromotedSpace | undefined;
    spaceAccessContext: SpaceAccessContextForCasl | undefined;
    spaceIsDefaultUserSpacesParent?: boolean;
};

type PromotedSqlChartChange = {
    action: PromotionAction;
    data: {
        oldUuid: string;
        uuid: string;
        slug: string;
        projectUuid: string;
        spaceSlug: string;
        spacePath: string;
        unversionedData: NonNullable<UpdateSqlChart['unversionedData']>;
        versionedData: NonNullable<UpdateSqlChart['versionedData']>;
    };
};

type PromoteServiceArguments = {
    agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    spaceModel: SpaceModel;
    savedChartModel: SavedChartModel;
    savedSqlModel: SavedSqlModel;
    dashboardModel: DashboardModel;
    spacePermissionService: SpacePermissionService;
    // Lazily resolves the EE data-app service so dashboard promotion can promote
    // embedded DATA_APP tiles. A thunk — not the instance — because
    // AppGenerateService depends on PromoteService, so eager injection would
    // create a construction cycle. Resolves undefined in core (non-EE) builds.
    getAppGenerateService?: () => AppGenerateService | undefined;
    // A thunk too: eager resolution of DocumentService risks a construction cycle.
    getDocumentService: () => DocumentService;
    appModel: Pick<
        AppModel,
        'findApp' | 'getLatestRenderableDataAppVizVersion'
    >;
    warehouseConnectionModel: ContentConnectionModels['warehouseConnectionModel'];
    composerChartModel: PromoteComposerChartModel;
    // A thunk: ComposerChartService reaches services that may depend on promotion.
    getComposerChartService: () => PromoteComposerChartService;
};

type SavedSqlChart = Awaited<ReturnType<SavedSqlModel['getByUuid']>>;

const isChartWithinDashboard = (chart: Pick<SavedChartDAO, 'dashboardUuid'>) =>
    chart.dashboardUuid !== null;

type DataAppVizBinding = { appUuid: string; version: number };

const getDataAppVizUuid = (content: DocumentChartContent): string | undefined =>
    content.source !== 'sql' &&
    content.chart.chartConfig.type === ChartType.DATA_APP_VIZ
        ? content.chart.chartConfig.config?.dataAppVizUuid
        : undefined;

/**
 * Point custom charts at the given chart types. Reads add a portable slug
 * that names a different app upstream, so it is always dropped.
 */
const bindDataAppVizs = (
    content: DocumentContent,
    bindings: ReadonlyMap<string, DataAppVizBinding>,
): DocumentContent =>
    mapDocumentCharts(content, (chartContent) => {
        if (chartContent.source === 'sql') {
            return chartContent;
        }
        const { chart } = chartContent;
        if (
            chart.chartConfig.type !== ChartType.DATA_APP_VIZ ||
            chart.chartConfig.config === undefined
        ) {
            return chartContent;
        }
        const { dataAppVizSlug, ...config } = chart.chartConfig.config;
        const binding =
            config.dataAppVizUuid === undefined
                ? undefined
                : bindings.get(config.dataAppVizUuid);
        return {
            ...chartContent,
            chart: {
                ...chart,
                chartConfig: {
                    type: ChartType.DATA_APP_VIZ,
                    config: binding
                        ? {
                              ...config,
                              dataAppVizUuid: binding.appUuid,
                              dataAppVizVersion: binding.version,
                          }
                        : config,
                },
            },
        } as DocumentChartContent;
    });

export class PromoteService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly savedChartModel: SavedChartModel;

    private readonly savedSqlModel: SavedSqlModel;

    private readonly analytics: LightdashAnalytics;

    private readonly projectModel: ProjectModel;

    private readonly spaceModel: SpaceModel;

    private readonly dashboardModel: DashboardModel;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly warehouseConnectionModel: ContentConnectionModels['warehouseConnectionModel'];

    private readonly getDocumentService: () => DocumentService;

    private readonly appModel: PromoteServiceArguments['appModel'];

    private readonly getAppGenerateService?: () =>
        | AppGenerateService
        | undefined;

    private readonly agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;

    private readonly composerChartModel: PromoteComposerChartModel;

    private readonly getComposerChartService: () => PromoteComposerChartService;

    constructor(args: PromoteServiceArguments) {
        super();
        this.agentActionLogModel = args.agentActionLogModel;
        this.lightdashConfig = args.lightdashConfig;
        this.analytics = args.analytics;
        this.savedChartModel = args.savedChartModel;
        this.savedSqlModel = args.savedSqlModel;
        this.projectModel = args.projectModel;
        this.spaceModel = args.spaceModel;
        this.dashboardModel = args.dashboardModel;
        this.spacePermissionService = args.spacePermissionService;
        this.getAppGenerateService = args.getAppGenerateService;
        this.getDocumentService = args.getDocumentService;
        this.appModel = args.appModel;
        this.warehouseConnectionModel = args.warehouseConnectionModel;
        this.composerChartModel = args.composerChartModel;
        this.getComposerChartService = args.getComposerChartService;
    }

    private async getPromotedSqlChartBindings(
        sourceProjectUuid: string,
        targetProjectUuid: string,
        sqlCharts: Pick<
            SavedSqlChart,
            'savedSqlUuid' | 'warehouseConnectionUuid'
        >[],
    ): Promise<ReadonlyMap<string, SqlChartConnectionBinding | undefined>> {
        const models = {
            projectModel: this.projectModel,
            warehouseConnectionModel: this.warehouseConnectionModel,
        };
        const [sourceConnections, targetConnections] = await Promise.all([
            listContentConnections(models, sourceProjectUuid),
            listContentConnections(models, targetProjectUuid),
        ]);
        return new Map(
            sqlCharts.map((sqlChart) => {
                const name = getContentConnectionName(
                    sourceConnections,
                    sqlChart.warehouseConnectionUuid,
                );
                if (targetConnections.length === 0) {
                    if (name !== undefined) {
                        throw new ParameterError(
                            `The upstream project has no connection named "${name}".`,
                        );
                    }
                    return [sqlChart.savedSqlUuid, undefined] as const;
                }
                const target = targetConnections.find((connection) =>
                    name === undefined
                        ? connection.isOriginal
                        : connection.name === name,
                );
                if (!target) {
                    throw new ParameterError(
                        `The upstream project has no connection named "${name}".`,
                    );
                }
                return [
                    sqlChart.savedSqlUuid,
                    {
                        kind: 'connection',
                        warehouseConnectionUuid: target.isOriginal
                            ? null
                            : target.warehouseConnectionUuid,
                    },
                ] as const;
            }),
        );
    }

    private async trackAnalytics(
        user: SessionUser,
        event: 'promote.executed' | 'promote.error',
        promotedContent: PromotedChart | PromotedDashboard,
        upstreamContent: UpstreamChart | UpstreamDashboard,
        error?: string,
    ) {
        this.analytics.track({
            event,
            userId: user.userUuid,
            properties: {
                chartId:
                    'chart' in promotedContent
                        ? promotedContent.chart.uuid
                        : undefined,
                dashboardId:
                    'dashboard' in promotedContent
                        ? promotedContent.dashboard.uuid
                        : undefined,
                fromProjectId: promotedContent.projectUuid,
                toProjectId: upstreamContent.projectUuid,
                organizationId: user.organizationUuid!,
                slug:
                    'chart' in promotedContent
                        ? promotedContent.chart.slug
                        : promotedContent.dashboard.slug,
                withNewSpace: upstreamContent.space === undefined,
                hasExistingContent:
                    'chart' in upstreamContent
                        ? upstreamContent.chart !== undefined
                        : upstreamContent.dashboard !== undefined,
                chartsCount:
                    'dashboard' in promotedContent
                        ? promotedContent.dashboard.tiles.filter(
                              isDashboardChartTileType,
                          ).length
                        : undefined,
                error,
            },
        });
    }

    async getPromoteCharts(
        user: SessionUser,
        upstreamProjectUuid: string,
        chartUuid: string,
        includeOrphanChartsWithinDashboard?: boolean,
        cachedUpstreamChart?: UpstreamChart['chart'],
    ): Promise<{
        promotedChart: PromotedChart;
        upstreamChart: UpstreamChart;
    }> {
        const savedChart = await this.savedChartModel.get(chartUuid, undefined);

        const promotedSpace = await this.spaceModel.getSpaceSummary(
            savedChart.spaceUuid,
        );

        const promotedSpaceAncestorUuids =
            await this.spaceModel.getSpaceAncestors({
                spaceUuid: savedChart.spaceUuid,
                projectUuid: savedChart.projectUuid,
            });

        const promotedSpaceAncestors =
            promotedSpaceAncestorUuids.length > 0
                ? await this.spaceModel.find({
                      spaceUuids: promotedSpaceAncestorUuids,
                  })
                : [];

        let upstreamChart: UpstreamChart['chart'];
        if (cachedUpstreamChart !== undefined) {
            upstreamChart = cachedUpstreamChart;
        } else {
            const mappedUpstreamChartUuid =
                savedChart.projectUuid === upstreamProjectUuid
                    ? null
                    : await this.projectModel.getUpstreamChartUuidFromPreview(
                          savedChart.projectUuid,
                          savedChart.uuid,
                      );
            if (mappedUpstreamChartUuid) {
                upstreamChart = await this.savedChartModel.get(
                    mappedUpstreamChartUuid,
                    undefined,
                    { projectUuid: upstreamProjectUuid },
                );
            } else {
                const upstreamCharts = await this.savedChartModel.find({
                    projectUuid: upstreamProjectUuid,
                    slug: savedChart.slug,
                    includeOrphanChartsWithinDashboard,
                });
                if (upstreamCharts.length > 1) {
                    throw new AlreadyExistsError(
                        `There are multiple charts with the same identifier ${savedChart.slug}`,
                    );
                }
                upstreamChart =
                    upstreamCharts.length === 1 ? upstreamCharts[0] : undefined;
            }
        }

        const upstreamSpaces = await this.spaceModel.find({
            projectUuid: upstreamProjectUuid,
            path: promotedSpace.path,
        });
        if (upstreamSpaces.length > 1) {
            throw new AlreadyExistsError(
                `There are multiple spaces with the same identifier ${promotedSpace.slug}`,
            );
        }
        const upstreamSpace =
            upstreamSpaces.length === 1 ? upstreamSpaces[0] : undefined;

        const promotedCtx = await this.spacePermissionService.resolveAccess(
            user.userUuid,
            { type: 'space', spaceUuid: promotedSpace.uuid },
        );
        let upstreamCtx: SpaceAccessContextForCasl | undefined;
        if (upstreamSpace === undefined) {
            upstreamCtx = undefined;
        } else if (upstreamSpace.uuid === promotedSpace.uuid) {
            // Same project upsert resolves promoted and upstream to the same
            // space, so the access context is identical — skip the re-query.
            upstreamCtx = promotedCtx;
        } else {
            upstreamCtx = await this.spacePermissionService.resolveAccess(
                user.userUuid,
                { type: 'space', spaceUuid: upstreamSpace.uuid },
            );
        }

        return {
            promotedChart: {
                chart: savedChart,
                projectUuid: upstreamProjectUuid,
                space: promotedSpace,
                spaces: promotedSpaceAncestors,
                spaceAccessContext: promotedCtx,
            },
            upstreamChart: {
                chart: upstreamChart,
                projectUuid: upstreamProjectUuid,
                space: upstreamSpace,
                spaceAccessContext: upstreamCtx,
                spaceIsDefaultUserSpacesParent:
                    await this.isDefaultUserSpacesParent(upstreamSpace),
            },
        };
    }

    async getPromoteSqlCharts(
        user: SessionUser,
        upstreamProjectUuid: string,
        savedSqlUuid: string,
    ): Promise<{
        promotedSqlChart: PromotedSqlChart;
        upstreamSqlChart: UpstreamSqlChart;
    }> {
        const savedSql = await this.savedSqlModel.getByUuid(savedSqlUuid, {});

        const promotedSpace = await this.spaceModel.getSpaceSummary(
            savedSql.space.uuid,
        );

        const promotedSpaceAncestorUuids =
            await this.spaceModel.getSpaceAncestors({
                spaceUuid: promotedSpace.uuid,
                projectUuid: savedSql.project.projectUuid,
            });

        const promotedSpaceAncestors =
            promotedSpaceAncestorUuids.length > 0
                ? await this.spaceModel.find({
                      spaceUuids: promotedSpaceAncestorUuids,
                  })
                : [];

        const upstreamSqlCharts = await this.savedSqlModel.find({
            projectUuid: upstreamProjectUuid,
            slugs: [savedSql.slug],
        });

        if (upstreamSqlCharts.length > 1) {
            throw new AlreadyExistsError(
                `There are multiple SQL charts with the same identifier ${savedSql.slug}`,
            );
        }

        const upstreamSqlChart =
            upstreamSqlCharts.length === 1
                ? SavedSqlModel.convertSelectSavedSql(upstreamSqlCharts[0])
                : undefined;

        const upstreamSpaces = await this.spaceModel.find({
            projectUuid: upstreamProjectUuid,
            path: promotedSpace.path,
        });

        if (upstreamSpaces.length > 1) {
            throw new AlreadyExistsError(
                `There are multiple spaces with the same identifier ${promotedSpace.slug}`,
            );
        }

        const upstreamSpace =
            upstreamSpaces.length === 1 ? upstreamSpaces[0] : undefined;

        const promotedCtx = await this.spacePermissionService.resolveAccess(
            user.userUuid,
            { type: 'space', spaceUuid: promotedSpace.uuid },
        );
        const upstreamCtx = upstreamSpace
            ? await this.spacePermissionService.resolveAccess(user.userUuid, {
                  type: 'space',
                  spaceUuid: upstreamSpace.uuid,
              })
            : undefined;

        return {
            promotedSqlChart: {
                chart: savedSql,
                projectUuid: savedSql.project.projectUuid,
                space: promotedSpace,
                spaces: promotedSpaceAncestors,
                spaceAccessContext: promotedCtx,
            },
            upstreamSqlChart: {
                chart: upstreamSqlChart,
                projectUuid: upstreamProjectUuid,
                space: upstreamSpace,
                spaceAccessContext: upstreamCtx,
                spaceIsDefaultUserSpacesParent:
                    await this.isDefaultUserSpacesParent(upstreamSpace),
            },
        };
    }

    private static checkPromoteSpacePermissions(
        auditedAbility: CaslAuditWrapper<Ability>,
        organizationUuid: string,
        upstreamContent: Pick<
            UpstreamChart | UpstreamDashboard | UpstreamSqlChart,
            'space' | 'projectUuid' | 'spaceAccessContext'
        >,
    ) {
        if (upstreamContent.space) {
            // If upstreamContent has a matching space, we check if we have access
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('Space', {
                        organizationUuid,
                        projectUuid: upstreamContent.projectUuid,
                        inheritsFromOrgOrProject:
                            upstreamContent.spaceAccessContext
                                ?.inheritsFromOrgOrProject,
                        access:
                            upstreamContent.spaceAccessContext?.access ?? [],
                        metadata: {
                            spaceUuid: upstreamContent.space.uuid,
                            spaceName: upstreamContent.space.name,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `Failed to promote: you do not have access to modify this space "${upstreamContent.space.name}" in the upstream project.`,
                );
            }
        } // If upstreamContent has no space, we check if we have permissions to create new spaces
        else if (
            auditedAbility.cannot(
                'create',
                subject('Space', {
                    organizationUuid,
                    projectUuid: upstreamContent.projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                `Failed to promote: you do not have access to create a space in the upstream project.`,
            );
        }
    }

    private static checkPromoteChartPermissions(
        auditedAbility: CaslAuditWrapper<Ability>,
        organizationUuid: string,
        promotedChart: PromotedChart,
        upstreamChart: UpstreamChart,
        promotedDashboard?: PromotedDashboard,
    ) {
        const chartMetadata = {
            savedChartUuid: promotedChart.chart.uuid,
            savedChartName: promotedChart.chart.name,
        };
        // Check permissions on `from project`
        if (promotedChart.space) {
            // Charts within space
            if (
                auditedAbility.cannot(
                    'promote',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid: promotedChart.projectUuid,
                        inheritsFromOrgOrProject:
                            promotedChart.spaceAccessContext
                                ?.inheritsFromOrgOrProject,
                        access: promotedChart.spaceAccessContext?.access ?? [],
                        metadata: chartMetadata,
                    }),
                )
            )
                throw new ForbiddenError(
                    promotedDashboard
                        ? `Failed to promote dashboard: this dashboard uses a chart "${promotedChart.chart.name}" which you don't have access to edit in the origin project.`
                        : `Failed to promote chart: you don't have access to edit this chart in the origin project.`,
                );
        } // Charts within dashboard
        else if (
            auditedAbility.cannot(
                'promote',
                subject('SavedChart', {
                    organizationUuid,
                    projectUuid: promotedChart.projectUuid,
                    metadata: chartMetadata,
                }),
            )
        )
            throw new ForbiddenError(
                promotedDashboard
                    ? `Failed to promote dashboard: this dashboard uses a chart within dashboard "${promotedChart.chart.name}" which you don't have access to edit in the origin project.`
                    : `Failed to promote chart: you don't have access to edit this chart within dashboard in the origin project.`,
            );

        // Check permissions on `upstream project`
        if (upstreamChart.chart !== undefined) {
            // If upstreamContent has a matching chart, we check if we have access

            if (upstreamChart.space) {
                if (
                    auditedAbility.cannot(
                        'promote',
                        subject('SavedChart', {
                            organizationUuid,
                            projectUuid: upstreamChart.projectUuid,
                            inheritsFromOrgOrProject:
                                upstreamChart.spaceAccessContext
                                    ?.inheritsFromOrgOrProject,
                            access:
                                upstreamChart.spaceAccessContext?.access ?? [],
                            metadata: chartMetadata,
                        }),
                    )
                ) {
                    throw new ForbiddenError(
                        promotedDashboard
                            ? `Failed to promote dashboard: this dashboard uses a chart "${promotedChart.chart.name}" which you don't have access to edit in the upstream project.`
                            : `Failed to promote chart: you don't have access to edit this chart in the upstream project.`,
                    );
                }
            } else if (
                auditedAbility.cannot(
                    'promote',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid: upstreamChart.projectUuid,
                        metadata: chartMetadata,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    promotedDashboard
                        ? `Failed to promote dashboard: this dashboard uses a chart within dashboard "${promotedChart.chart.name}" which you don't have access to edit in the upstream project.`
                        : `Failed to promote chart: you don't have access to edit this chart within dashboard in the upstream project.`,
                );
            }
        } else if (upstreamChart.space !== undefined) {
            // If upstreamContent has no matching chart, we check if we have access to create, if space already exists
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid: upstreamChart.projectUuid,
                        access: upstreamChart.spaceAccessContext?.access ?? [],
                        metadata: chartMetadata,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    promotedDashboard
                        ? `Failed to promote dashboard: this dashboard uses a chart "${promotedChart.chart.name}" which belongs to a space ${upstreamChart.space.name} you don't have access to edit in the upstream project.`
                        : `Failed to promote chart: this chart belongs to a space ${upstreamChart.space.name} you don't have access to edit in the upstream project.`,
                );
            }
        }

        // Promotion only mutates the upstream space when creating a new one or
        // renaming an existing one (see isSpaceUpdated). When the upstream
        // space already exists and won't be renamed, the entity-level checks
        // above already gate the operation — no `manage Space` required.
        const promotionWillModifyChartSpace =
            !upstreamChart.space ||
            PromoteService.isSpaceUpdated(
                promotedChart.space,
                upstreamChart.space,
                upstreamChart.spaceIsDefaultUserSpacesParent,
            );
        if (promotionWillModifyChartSpace) {
            PromoteService.checkPromoteSpacePermissions(
                auditedAbility,
                organizationUuid,
                upstreamChart,
            );
        }
    }

    private static checkPromoteSqlChartPermissions(
        auditedAbility: CaslAuditWrapper<Ability>,
        organizationUuid: string,
        promotedSqlChart: PromotedSqlChart,
        upstreamSqlChart: UpstreamSqlChart,
        promotedDashboard?: PromotedDashboard,
    ) {
        const sqlChartMetadata = {
            savedSqlUuid: promotedSqlChart.chart.savedSqlUuid,
            savedSqlName: promotedSqlChart.chart.name,
        };

        if (
            auditedAbility.cannot(
                'promote',
                subject('SavedChart', {
                    organizationUuid,
                    projectUuid: promotedSqlChart.projectUuid,
                    inheritsFromOrgOrProject:
                        promotedSqlChart.spaceAccessContext
                            ?.inheritsFromOrgOrProject,
                    access: promotedSqlChart.spaceAccessContext?.access ?? [],
                    metadata: sqlChartMetadata,
                }),
            )
        ) {
            throw new ForbiddenError(
                promotedDashboard
                    ? `Failed to promote dashboard: this dashboard uses a SQL chart "${promotedSqlChart.chart.name}" which you don't have access to edit in the origin project.`
                    : `Failed to promote SQL chart: you don't have access to edit this SQL chart in the origin project.`,
            );
        }

        if (upstreamSqlChart.chart !== undefined) {
            if (upstreamSqlChart.space) {
                if (
                    auditedAbility.cannot(
                        'promote',
                        subject('SavedChart', {
                            organizationUuid,
                            projectUuid: upstreamSqlChart.projectUuid,
                            inheritsFromOrgOrProject:
                                upstreamSqlChart.spaceAccessContext
                                    ?.inheritsFromOrgOrProject,
                            access:
                                upstreamSqlChart.spaceAccessContext?.access ??
                                [],
                            metadata: sqlChartMetadata,
                        }),
                    )
                ) {
                    throw new ForbiddenError(
                        promotedDashboard
                            ? `Failed to promote dashboard: this dashboard uses a SQL chart "${promotedSqlChart.chart.name}" which you don't have access to edit in the upstream project.`
                            : `Failed to promote SQL chart: you don't have access to edit this SQL chart in the upstream project.`,
                    );
                }
            } else if (
                auditedAbility.cannot(
                    'promote',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid: upstreamSqlChart.projectUuid,
                        metadata: sqlChartMetadata,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    promotedDashboard
                        ? `Failed to promote dashboard: this dashboard uses a SQL chart "${promotedSqlChart.chart.name}" which you don't have access to edit in the upstream project.`
                        : `Failed to promote SQL chart: you don't have access to edit this SQL chart in the upstream project.`,
                );
            }
        } else if (upstreamSqlChart.space !== undefined) {
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid: upstreamSqlChart.projectUuid,
                        access:
                            upstreamSqlChart.spaceAccessContext?.access ?? [],
                        metadata: sqlChartMetadata,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    promotedDashboard
                        ? `Failed to promote dashboard: this dashboard uses a SQL chart "${promotedSqlChart.chart.name}" which belongs to a space ${upstreamSqlChart.space.name} you don't have access to edit in the upstream project.`
                        : `Failed to promote SQL chart: this SQL chart belongs to a space ${upstreamSqlChart.space.name} you don't have access to edit in the upstream project.`,
                );
            }
        }

        const promotionWillModifySqlChartSpace =
            !upstreamSqlChart.space ||
            PromoteService.isSpaceUpdated(
                promotedSqlChart.space,
                upstreamSqlChart.space,
                upstreamSqlChart.spaceIsDefaultUserSpacesParent,
            );
        if (promotionWillModifySqlChartSpace) {
            PromoteService.checkPromoteSpacePermissions(
                auditedAbility,
                organizationUuid,
                upstreamSqlChart,
            );
        }
    }

    static checkPromoteDashboardPermissions(
        auditedAbility: CaslAuditWrapper<Ability>,
        organizationUuid: string,
        promotedDashboard: PromotedDashboard,
        upstreamDashboard: UpstreamDashboard,
    ) {
        const dashboardMetadata = {
            dashboardUuid: promotedDashboard.dashboard.uuid,
            dashboardName: promotedDashboard.dashboard.name,
        };
        // Check permissions on `from project`
        if (
            auditedAbility.cannot(
                'promote',
                subject('Dashboard', {
                    organizationUuid,
                    projectUuid: promotedDashboard.projectUuid,
                    inheritsFromOrgOrProject:
                        promotedDashboard.spaceAccessContext
                            ?.inheritsFromOrgOrProject,
                    access: promotedDashboard.spaceAccessContext?.access ?? [],
                    metadata: dashboardMetadata,
                }),
            )
        )
            throw new ForbiddenError(
                `Failed to promote dashboard: You do not have the right access permissions on the origin space and dashboard to promote.`,
            );

        // Check permissions on `upstream project`
        if (upstreamDashboard.dashboard !== undefined) {
            // If upstreamContent has a matching chart, we check if we have access

            if (upstreamDashboard.space) {
                if (
                    auditedAbility.cannot(
                        'promote',
                        subject('Dashboard', {
                            organizationUuid,
                            projectUuid: upstreamDashboard.projectUuid,
                            inheritsFromOrgOrProject:
                                upstreamDashboard.spaceAccessContext
                                    ?.inheritsFromOrgOrProject,
                            access:
                                upstreamDashboard.spaceAccessContext?.access ??
                                [],
                            metadata: dashboardMetadata,
                        }),
                    )
                ) {
                    throw new ForbiddenError(
                        `Failed to promote dashboard: You do not have the right access permissions on the destination space and dashboard to promote.`,
                    );
                }
            } else if (
                auditedAbility.cannot(
                    'promote',
                    subject('Dashboard', {
                        organizationUuid,
                        projectUuid: upstreamDashboard.projectUuid,
                        metadata: dashboardMetadata,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `Failed to promote dashboard: You do not have the right access permissions on the destination dashboard to promote.`,
                );
            }
        } else if (upstreamDashboard.space !== undefined) {
            // If upstreamContent has no matching dashboard, we check if we have access to create, if space already exists
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('Dashboard', {
                        organizationUuid,
                        projectUuid: upstreamDashboard.projectUuid,
                        access:
                            upstreamDashboard.spaceAccessContext?.access ?? [],
                        metadata: dashboardMetadata,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `Failed to promote dashboard: You do not have the right access permissions on the destination to create dashboards.`,
                );
            }
        }
        const promotionWillModifyDashboardSpace =
            !upstreamDashboard.space ||
            PromoteService.isSpaceUpdated(
                promotedDashboard.space,
                upstreamDashboard.space,
                upstreamDashboard.spaceIsDefaultUserSpacesParent,
            );
        if (promotionWillModifyDashboardSpace) {
            PromoteService.checkPromoteSpacePermissions(
                auditedAbility,
                organizationUuid,
                upstreamDashboard,
            );
        }
    }

    private static isSpaceUpdated(
        promotedSpace: Pick<SpaceSummaryBase, 'name'>,
        upstreamSpace: Pick<SpaceSummaryBase, 'name'>,
        isDefaultUserSpacesParent: boolean = false,
    ) {
        // The default user spaces folder is looked up by name, never rename it
        if (isDefaultUserSpacesParent) return false;
        return promotedSpace.name !== upstreamSpace.name;
    }

    private async isDefaultUserSpacesParent(
        space: PromotedSpace | undefined,
    ): Promise<boolean> {
        if (
            space === undefined ||
            space.parentSpaceUuid !== null ||
            space.name !== DEFAULT_USER_SPACES_PARENT_NAME
        ) {
            return false;
        }
        return this.projectModel.hasDefaultUserSpaces(space.projectUuid);
    }

    private static isDashboardUpdated(
        promotedDashboard: DashboardDAO,
        upstreamDashboard: UpstreamDashboard['dashboard'],
    ) {
        // Dashboard table don't have last_version_updated_at or tiles to compare
        // We need to fecth more data to check if the dashboard requires an update
        // Right now we assume it is always needed
        return true;
    }

    private static isChartUpdated(
        promotedChart: SavedChartDAO,
        upstreamChart: UpstreamChart['chart'],
    ) {
        // We only check if the promotedChart.updated At is more recent than the upstreamChart.updatedAt
        // This is not very accurate, and can lead to some confusion if people start updating the same chart in both projects
        // But to make this more accurate we would need to fetch all the metricQuery and chart config and check if they are the same
        // Or introduce a versionHash on update in the chart

        if (upstreamChart === undefined) return true;

        return (
            promotedChart.updatedAt > upstreamChart.updatedAt ||
            promotedChart.name !== upstreamChart.name ||
            promotedChart.description !== upstreamChart.description ||
            promotedChart.slug !== upstreamChart.slug
        );
    }

    private static isSqlChartUpdated(
        promotedSqlChart: SavedSqlChart,
        upstreamSqlChart: UpstreamSqlChart['chart'],
    ) {
        if (upstreamSqlChart === undefined) return true;

        return (
            promotedSqlChart.lastUpdatedAt > upstreamSqlChart.lastUpdatedAt ||
            promotedSqlChart.name !== upstreamSqlChart.name ||
            promotedSqlChart.description !== upstreamSqlChart.description
        );
    }

    async upsertCharts(
        user: SessionUser,
        promotionChanges: PromotionChanges,
        promotedDashboardUuid?: string, // dashboard uuid if chart belongs to dashboard
    ): Promise<PromotionChanges> {
        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid ?? null,
        });
        const { charts } = promotionChanges;

        const existingCharts = charts.filter(
            (change) => change.action === PromotionAction.NO_CHANGES,
        );

        const updatedChartPromises = charts
            .filter((change) => change.action === PromotionAction.UPDATE)
            .map(async (chartChange) => {
                const changeChart = chartChange.data;

                const chartData =
                    isChartWithinDashboard(changeChart) && promotedDashboardUuid
                        ? {
                              ...changeChart,
                              dashboardUuid: promotedDashboardUuid,
                              spaceUuid: null,
                              updatedByUser: user,
                              slug: changeChart.slug,
                          }
                        : {
                              ...changeChart,
                              dashboardUuid: null,
                              spaceUuid: changeChart.spaceUuid,
                              updatedByUser: user,
                              slug: changeChart.slug,
                          };
                const currentChart = await this.savedChartModel.get(
                    changeChart.uuid,
                    undefined,
                    { projectUuid: changeChart.projectUuid },
                );

                await this.savedChartModel.transaction(async (transaction) => {
                    if (currentChart.slug !== changeChart.slug) {
                        await this.savedChartModel.renameSlug(
                            {
                                projectUuid: changeChart.projectUuid,
                                savedChartUuid: changeChart.uuid,
                                from: currentChart.slug,
                                to: changeChart.slug,
                            },
                            transaction,
                        );
                    }
                    await this.savedChartModel.updateInTransaction(
                        changeChart.uuid,
                        {
                            name: changeChart.name,
                            description: changeChart.description,
                            spaceUuid: isChartWithinDashboard(changeChart)
                                ? undefined
                                : changeChart.spaceUuid,
                        },
                        transaction,
                    );
                    await this.savedChartModel.createVersion(
                        changeChart.uuid,
                        chartData,
                        user,
                        transaction,
                        undefined,
                        agentIdentity,
                        (trx, versionUuid, objectUuid) =>
                            logAgentContentWrite({
                                trx,
                                model: this.agentActionLogModel,
                                projectUuid: changeChart.projectUuid,
                                agentIdentity,
                                objectType: 'chart',
                                objectUuid,
                                versionUuid,
                                action: 'update',
                            }),
                    );
                });

                const updatedChart = await this.savedChartModel.get(
                    changeChart.uuid,
                    undefined,
                    { projectUuid: changeChart.projectUuid },
                );
                return {
                    ...updatedChart,
                    oldUuid: changeChart.oldUuid,
                    spaceSlug: changeChart.spaceSlug,
                    spacePath: changeChart.spacePath,
                };
            });
        const updatedCharts = await Promise.all(updatedChartPromises);

        const createdChartPromises: Promise<PromotedChangeChart>[] =
            promotionChanges.charts
                .filter((change) => change.action === PromotionAction.CREATE)
                .map(async (chartChange) => {
                    const changeChart = chartChange.data;

                    // Update dashboard with new space if it was created
                    // For charts created within dashboard, we point to the new created dashboard

                    const chartData =
                        isChartWithinDashboard(changeChart) &&
                        promotedDashboardUuid
                            ? {
                                  ...changeChart,
                                  dashboardUuid: promotedDashboardUuid,
                                  spaceUuid: null,
                                  updatedByUser: user,
                                  slug: changeChart.slug,
                              }
                            : {
                                  ...changeChart,
                                  dashboardUuid: null,
                                  spaceUuid: changeChart.spaceUuid,
                                  updatedByUser: user,
                                  slug: changeChart.slug,
                              };
                    const createdChart = await this.savedChartModel.create(
                        changeChart.projectUuid,
                        user.userUuid,
                        {
                            ...chartData,
                            forceSlug: true,
                        },
                        agentIdentity,
                        (trx, versionUuid, objectUuid) =>
                            logAgentContentWrite({
                                trx,
                                model: this.agentActionLogModel,
                                projectUuid: changeChart.projectUuid,
                                agentIdentity,
                                objectType: 'chart',
                                objectUuid,
                                versionUuid,
                                action: 'create',
                            }),
                    );

                    return {
                        ...createdChart,
                        oldUuid: changeChart.oldUuid,
                        spaceSlug: changeChart.spaceSlug,
                        spacePath: changeChart.spacePath,
                    };
                });
        const createdCharts = await Promise.all(createdChartPromises);

        const allCharts: PromotedChangeChart[] = [
            ...existingCharts.map((ec) => ec.data),
            ...updatedCharts,
            ...createdCharts,
        ];
        const getChartByOldUuid = (oldUuid: string) => {
            const chart = allCharts.find((c) => c.oldUuid === oldUuid);
            if (chart === undefined)
                throw new UnexpectedServerError(
                    `Missing chart with old uuid "${oldUuid}" to promote`,
                );
            return chart;
        };
        // We update the dashboard tiles with the chart uuids we've just insterted
        const updatedDashboardsWithChartUuids = promotionChanges.dashboards.map(
            (dashboardChange) => ({
                ...dashboardChange,
                data: {
                    ...dashboardChange.data,
                    tiles: dashboardChange.data.tiles.map((tile) => {
                        if (
                            isDashboardChartTileType(tile) &&
                            tile.properties.savedChartUuid
                        ) {
                            const newTileChart = getChartByOldUuid(
                                tile.properties.savedChartUuid,
                            );

                            return {
                                ...tile,
                                properties: {
                                    ...tile.properties,
                                    savedChartUuid: newTileChart.uuid,
                                },
                            };
                        }
                        return tile;
                    }),
                },
            }),
        );

        return {
            ...promotionChanges,
            charts: [
                ...existingCharts,
                ...updatedCharts.map((chart) => ({
                    action: PromotionAction.UPDATE,
                    data: chart,
                })),
                ...createdCharts.map((chart) => ({
                    action: PromotionAction.CREATE,
                    data: chart,
                })),
            ],
            dashboards: updatedDashboardsWithChartUuids,
        };
    }

    async upsertSqlCharts(
        user: SessionUser,
        promotionChanges: PromotionChanges,
        promotedSqlCharts: PromotedSqlChartChange[],
        bindings: ReadonlyMap<
            string,
            SqlChartConnectionBinding | undefined
        > = new Map(),
    ): Promise<PromotionChanges> {
        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid ?? null,
        });
        if (promotedSqlCharts.length === 0) {
            return promotionChanges;
        }

        const sqlChangesWithResolvedSpaces = promotedSqlCharts.map(
            (sqlChartChange) => {
                const targetSpace = PromoteService.getSpaceByPath(
                    promotionChanges.spaces,
                    sqlChartChange.data.spacePath,
                );

                return {
                    ...sqlChartChange,
                    data: {
                        ...sqlChartChange.data,
                        unversionedData: {
                            ...sqlChartChange.data.unversionedData,
                            spaceUuid: targetSpace.uuid,
                        },
                    },
                };
            },
        );

        await Promise.all(
            sqlChangesWithResolvedSpaces
                .filter((change) => change.action === PromotionAction.UPDATE)
                .map(async (sqlChartChange) => {
                    const sqlChartUpdate = {
                        userUuid: user.userUuid,
                        savedSqlUuid: sqlChartChange.data.uuid,
                        sqlChart: {
                            unversionedData:
                                sqlChartChange.data.unversionedData,
                            versionedData: sqlChartChange.data.versionedData,
                        },
                    };
                    const binding = bindings.get(sqlChartChange.data.oldUuid);
                    const updated = await this.savedSqlModel.update(
                        sqlChartUpdate,
                        binding,
                        agentIdentity,
                        (trx, versionUuid, objectUuid) =>
                            logAgentContentWrite({
                                trx,
                                model: this.agentActionLogModel,
                                projectUuid: sqlChartChange.data.projectUuid,
                                agentIdentity,
                                objectType: 'sql_chart',
                                objectUuid,
                                versionUuid,
                                action: 'update',
                            }),
                    );
                    return updated;
                }),
        );

        const createdSqlCharts = await Promise.all(
            sqlChangesWithResolvedSpaces
                .filter((change) => change.action === PromotionAction.CREATE)
                .map(async (sqlChartChange) => {
                    const sqlChartToCreate = {
                        ...sqlChartChange.data.unversionedData,
                        ...sqlChartChange.data.versionedData,
                        slug: sqlChartChange.data.slug,
                    };
                    const binding = bindings.get(sqlChartChange.data.oldUuid);
                    const created = await this.savedSqlModel.create(
                        user.userUuid,
                        sqlChartChange.data.projectUuid,
                        sqlChartToCreate,
                        binding,
                        { slugMode: 'exact' },
                        agentIdentity,
                        (trx, versionUuid, objectUuid) =>
                            logAgentContentWrite({
                                trx,
                                model: this.agentActionLogModel,
                                projectUuid: sqlChartChange.data.projectUuid,
                                agentIdentity,
                                objectType: 'sql_chart',
                                objectUuid,
                                versionUuid,
                                action: 'create',
                            }),
                    );
                    return created;
                }),
        );

        const sqlChartUuidMap = new Map<string, string>();
        let createIdx = 0;

        for (const change of sqlChangesWithResolvedSpaces) {
            if (change.action === PromotionAction.CREATE) {
                sqlChartUuidMap.set(
                    change.data.oldUuid,
                    createdSqlCharts[createIdx].savedSqlUuid,
                );
                createIdx += 1;
            } else {
                sqlChartUuidMap.set(change.data.oldUuid, change.data.uuid);
                sqlChartUuidMap.set(change.data.uuid, change.data.uuid);
            }
        }

        const updatedDashboardsWithSqlChartUuids =
            promotionChanges.dashboards.map((dashboardChange) => ({
                ...dashboardChange,
                data: {
                    ...dashboardChange.data,
                    tiles: dashboardChange.data.tiles.map((tile) => {
                        if (
                            tile.type === DashboardTileTypes.SQL_CHART &&
                            tile.properties.savedSqlUuid
                        ) {
                            const remappedSavedSqlUuid = sqlChartUuidMap.get(
                                tile.properties.savedSqlUuid,
                            );

                            if (!remappedSavedSqlUuid) {
                                throw new UnexpectedServerError(
                                    `Missing SQL chart with old uuid "${tile.properties.savedSqlUuid}" to promote`,
                                );
                            }

                            return {
                                ...tile,
                                properties: {
                                    ...tile.properties,
                                    savedSqlUuid: remappedSavedSqlUuid,
                                },
                            };
                        }

                        return tile;
                    }),
                },
            }));

        return {
            ...promotionChanges,
            dashboards: updatedDashboardsWithSqlChartUuids,
        };
    }

    private static getDataAppUuidsFromChanges(
        promotionChanges: PromotionChanges,
    ): string[] {
        const appUuids = promotionChanges.dashboards.reduce<Set<string>>(
            (acc, dashboardChange) => {
                dashboardChange.data.tiles.forEach((tile) => {
                    if (
                        isDashboardDataAppTileType(tile) &&
                        tile.properties.appUuid
                    ) {
                        acc.add(tile.properties.appUuid);
                    }
                });
                return acc;
            },
            new Set<string>(),
        );
        // Charts bound to a custom chart type reference it via chartConfig —
        // the viz must promote with the chart or the upstream copy points at
        // a viz that only exists in the preview.
        promotionChanges.charts.forEach((chartChange) => {
            const { chartConfig } = chartChange.data;
            if (
                chartConfig.type === ChartType.DATA_APP_VIZ &&
                chartConfig.config?.dataAppVizUuid
            ) {
                appUuids.add(chartConfig.config.dataAppVizUuid);
            }
        });
        (promotionChanges.composerCharts ?? []).forEach(({ data }) => {
            const { chartConfig } = data.chart;
            if (
                chartConfig.type === ChartType.DATA_APP_VIZ &&
                chartConfig.config?.dataAppVizUuid
            ) {
                appUuids.add(chartConfig.config.dataAppVizUuid);
            }
        });
        return Array.from(appUuids);
    }

    /**
     * Promote the apps a promotion references — DATA_APP dashboard tiles and
     * the custom chart types bound by charts' DATA_APP_VIZ configs — into the
     * upstream project, then remap each tile's `appUuid` and each chart's
     * `dataAppVizUuid` to the freshly promoted upstream app.
     *
     * Must run before `upsertCharts` persists chart configs and before
     * `updateDashboard` persists the tiles, so the remapped references (and
     * the `dashboard_tile_data_apps` FK) point at rows that exist upstream.
     *
     * The actual app promotion (S3 copy, versioning, permission checks) lives in
     * the EE AppGenerateService, reached via the injected accessor. Apps whose
     * referenced row no longer exists (soft-deleted placeholder tiles) are left
     * untouched rather than failing the whole promotion.
     */
    async upsertDataApps(
        user: SessionUser,
        promotionChanges: PromotionChanges,
        sourceProjectUuid: string,
    ): Promise<PromotionChanges> {
        const appUuids =
            PromoteService.getDataAppUuidsFromChanges(promotionChanges);
        if (appUuids.length === 0) {
            return promotionChanges;
        }

        const appGenerateService = this.getAppGenerateService?.();
        if (!appGenerateService) {
            throw new ParameterError(
                'Data apps are not available in this instance',
            );
        }

        const promotedApps = await appGenerateService.promoteAppsForDashboard(
            user,
            sourceProjectUuid,
            appUuids,
        );
        const appUuidMap = new Map(
            promotedApps.map(({ sourceAppUuid, upstreamAppUuid }) => [
                sourceAppUuid,
                upstreamAppUuid,
            ]),
        );
        const appVersionMap = new Map(
            promotedApps.map(({ sourceAppUuid, upstreamAppVersion }) => [
                sourceAppUuid,
                upstreamAppVersion,
            ]),
        );

        const updatedDashboards = promotionChanges.dashboards.map(
            (dashboardChange) => ({
                ...dashboardChange,
                data: {
                    ...dashboardChange.data,
                    tiles: dashboardChange.data.tiles.map((tile) => {
                        if (
                            !isDashboardDataAppTileType(tile) ||
                            !tile.properties.appUuid
                        ) {
                            return tile;
                        }
                        const upstreamAppUuid = appUuidMap.get(
                            tile.properties.appUuid,
                        );
                        // No mapping → the app was soft-deleted and skipped;
                        // leave the placeholder tile pointing at its original
                        // reference.
                        if (!upstreamAppUuid) {
                            return tile;
                        }
                        return {
                            ...tile,
                            properties: {
                                ...tile.properties,
                                appUuid: upstreamAppUuid,
                                appDeletedAt: null,
                            },
                        };
                    }),
                },
            }),
        );

        const updatedCharts = promotionChanges.charts.map((chartChange) => {
            const { chartConfig } = chartChange.data;
            if (
                chartConfig.type !== ChartType.DATA_APP_VIZ ||
                !chartConfig.config?.dataAppVizUuid
            ) {
                return chartChange;
            }
            const upstreamAppUuid = appUuidMap.get(
                chartConfig.config.dataAppVizUuid,
            );
            const upstreamAppVersion = appVersionMap.get(
                chartConfig.config.dataAppVizUuid,
            );
            // A skipped viz has no upstream replacement. Keep the complete
            // binding so a placeholder chart remains pinned to the version it
            // was saved with if that original reference becomes available.
            if (!upstreamAppUuid || upstreamAppVersion === undefined) {
                return chartChange;
            }
            return {
                ...chartChange,
                data: {
                    ...chartChange.data,
                    chartConfig: {
                        ...chartConfig,
                        config: {
                            ...chartConfig.config,
                            dataAppVizUuid: upstreamAppUuid,
                            dataAppVizVersion: upstreamAppVersion,
                        },
                    },
                },
            };
        });

        const updatedComposerCharts = promotionChanges.composerCharts?.map(
            (change) => {
                const { chartConfig } = change.data.chart;
                if (
                    chartConfig.type !== ChartType.DATA_APP_VIZ ||
                    !chartConfig.config?.dataAppVizUuid
                ) {
                    return change;
                }
                const upstreamAppUuid = appUuidMap.get(
                    chartConfig.config.dataAppVizUuid,
                );
                const upstreamAppVersion = appVersionMap.get(
                    chartConfig.config.dataAppVizUuid,
                );
                if (!upstreamAppUuid || upstreamAppVersion === undefined) {
                    return change;
                }
                return {
                    ...change,
                    data: {
                        ...change.data,
                        chart: {
                            ...change.data.chart,
                            chartConfig: {
                                ...chartConfig,
                                config: {
                                    ...chartConfig.config,
                                    dataAppVizUuid: upstreamAppUuid,
                                    dataAppVizVersion: upstreamAppVersion,
                                },
                            },
                        },
                    },
                };
            },
        );

        return {
            ...promotionChanges,
            dashboards: updatedDashboards,
            charts: updatedCharts,
            composerCharts: updatedComposerCharts,
        };
    }

    /**
     * Read-only diff of the data apps a dashboard promotion would create/update,
     * for the promote confirmation dialog. Mirrors how `getPromoteDashboardDiff`
     * surfaces charts and SQL charts. Returns [] when the dashboard has no
     * DATA_APP tiles.
     */
    private async getDataAppDiffChanges(
        user: SessionUser,
        sourceProjectUuid: string,
        promotionChanges: PromotionChanges,
    ): Promise<NonNullable<PromotionChanges['dataApps']>> {
        const appUuids =
            PromoteService.getDataAppUuidsFromChanges(promotionChanges);
        if (appUuids.length === 0) {
            return [];
        }

        const appGenerateService = this.getAppGenerateService?.();
        if (!appGenerateService) {
            throw new ParameterError(
                'Data apps are not available in this instance',
            );
        }

        const changes = await appGenerateService.getDataAppPromoteChanges(
            user,
            sourceProjectUuid,
            appUuids,
        );

        return changes.map(({ uuid, name, action }) => ({
            action:
                action === 'create'
                    ? PromotionAction.CREATE
                    : PromotionAction.UPDATE,
            data: { uuid, name },
        }));
    }

    private async getUpstreamProjectForPromotion(
        projectUuid: string,
        organizationUuid: string | undefined,
    ) {
        const source = await this.projectModel.getSummary(projectUuid);
        if (source.organizationUuid !== organizationUuid) {
            throw new ForbiddenError();
        }
        if (!source.upstreamProjectUuid) return undefined;

        const upstream = await this.projectModel.getSummary(
            source.upstreamProjectUuid,
        );
        if (upstream.organizationUuid !== source.organizationUuid) {
            throw new ForbiddenError();
        }
        return upstream;
    }

    async promoteChart(user: SessionUser, chartUuid: string) {
        const { projectUuid } =
            await this.savedChartModel.getSummary(chartUuid);

        const upstreamProjectUuid = (
            await this.getUpstreamProjectForPromotion(
                projectUuid,
                user.organizationUuid,
            )
        )?.projectUuid;
        if (!upstreamProjectUuid) {
            throw new NotFoundError(
                'This chart does not have an upstream project',
            );
        }

        const { promotedChart, upstreamChart } = await this.getPromoteCharts(
            user,
            upstreamProjectUuid,
            chartUuid,
        );

        if (isChartWithinDashboard(promotedChart.chart)) {
            throw new ParameterError(
                'Promoting charts within dashboards is not supported',
            );
        }
        try {
            const auditedAbility = this.createAuditedAbility(user);
            PromoteService.checkPromoteChartPermissions(
                auditedAbility,
                user.organizationUuid!,
                promotedChart,
                upstreamChart,
            );

            let promotionChanges: PromotionChanges = await this.getChartChanges(
                promotedChart,
                upstreamChart,
            );

            promotionChanges = await this.upsertSpaces(
                user,
                projectUuid,
                promotionChanges,
            );

            // Promote the chart's custom chart type (if any) and remap the
            // viz binding before the chart config is persisted upstream.
            promotionChanges = await this.upsertDataApps(
                user,
                promotionChanges,
                projectUuid,
            );

            promotionChanges = await this.upsertCharts(user, promotionChanges);

            await this.trackAnalytics(
                user,
                'promote.executed',
                promotedChart,
                upstreamChart,
            );
            return promotionChanges.charts[0].data;
        } catch (e) {
            Logger.error(`Unable to promote chart`, e);
            await this.trackAnalytics(
                user,
                'promote.error',
                promotedChart,
                upstreamChart,
                getErrorMessage(e),
            );
            throw e;
        }
    }

    async getPromoteChartDiff(user: SessionUser, chartUuid: string) {
        const { projectUuid } =
            await this.savedChartModel.getSummary(chartUuid);

        const upstreamProjectUuid = (
            await this.getUpstreamProjectForPromotion(
                projectUuid,
                user.organizationUuid,
            )
        )?.projectUuid;
        if (!upstreamProjectUuid) {
            throw new NotFoundError(
                'This chart does not have an upstream project',
            );
        }
        const { promotedChart, upstreamChart } = await this.getPromoteCharts(
            user,
            upstreamProjectUuid,
            chartUuid,
        );

        const auditedAbility = this.createAuditedAbility(user);
        PromoteService.checkPromoteChartPermissions(
            auditedAbility,
            user.organizationUuid!,
            promotedChart,
            upstreamChart,
        );

        const promotionChanges = await this.getChartChanges(
            promotedChart,
            upstreamChart,
        );

        // A chart bound to a custom chart type promotes that viz with it.
        const dataApps = await this.getDataAppDiffChanges(
            user,
            projectUuid,
            promotionChanges,
        );

        return {
            ...promotionChanges,
            dataApps,
            spaces: PromoteService.sortSpaceChanges(promotionChanges.spaces),
        };
    }

    async getPromoteSqlChartDiff(
        user: SessionUser,
        projectUuid: string,
        savedSqlUuid: string,
    ) {
        const savedSqlChart = await this.savedSqlModel.getByUuid(savedSqlUuid, {
            projectUuid,
        });

        const upstreamProjectUuid = (
            await this.getUpstreamProjectForPromotion(
                savedSqlChart.project.projectUuid,
                user.organizationUuid,
            )
        )?.projectUuid;
        if (!upstreamProjectUuid) {
            throw new NotFoundError(
                'This chart does not have an upstream project',
            );
        }

        const { promotedSqlChart, upstreamSqlChart } =
            await this.getPromoteSqlCharts(
                user,
                upstreamProjectUuid,
                savedSqlUuid,
            );

        const auditedAbility = this.createAuditedAbility(user);
        PromoteService.checkPromoteSqlChartPermissions(
            auditedAbility,
            user.organizationUuid!,
            promotedSqlChart,
            upstreamSqlChart,
        );

        const { promotionChanges, sqlChartChange } =
            await this.getSqlChartChanges(promotedSqlChart, upstreamSqlChart);

        return {
            ...promotionChanges,
            spaces: PromoteService.sortSpaceChanges(promotionChanges.spaces),
            sqlCharts: [
                {
                    action: sqlChartChange.action,
                    data: PromoteService.toPromotedSqlChartChange(
                        sqlChartChange,
                    ),
                },
            ],
        };
    }

    async promoteSqlChart(
        user: SessionUser,
        projectUuid: string,
        savedSqlUuid: string,
    ) {
        const savedSqlChart = await this.savedSqlModel.getByUuid(savedSqlUuid, {
            projectUuid,
        });

        const upstreamProjectUuid = (
            await this.getUpstreamProjectForPromotion(
                savedSqlChart.project.projectUuid,
                user.organizationUuid,
            )
        )?.projectUuid;
        if (!upstreamProjectUuid) {
            throw new NotFoundError(
                'This chart does not have an upstream project',
            );
        }

        const { promotedSqlChart, upstreamSqlChart } =
            await this.getPromoteSqlCharts(
                user,
                upstreamProjectUuid,
                savedSqlUuid,
            );

        try {
            const auditedAbility = this.createAuditedAbility(user);
            PromoteService.checkPromoteSqlChartPermissions(
                auditedAbility,
                user.organizationUuid!,
                promotedSqlChart,
                upstreamSqlChart,
            );

            const sqlChartBindings = await this.getPromotedSqlChartBindings(
                savedSqlChart.project.projectUuid,
                upstreamProjectUuid,
                [promotedSqlChart.chart],
            );

            const { promotionChanges, sqlChartChange } =
                await this.getSqlChartChanges(
                    promotedSqlChart,
                    upstreamSqlChart,
                );

            const promotionChangesWithSpaces = await this.upsertSpaces(
                user,
                savedSqlChart.project.projectUuid,
                promotionChanges,
            );

            await this.upsertSqlCharts(
                user,
                promotionChangesWithSpaces,
                [sqlChartChange],
                sqlChartBindings,
            );

            const promotedSqlChartUuid =
                await this.getUpstreamPromotedSqlChartUuid(
                    upstreamProjectUuid,
                    sqlChartChange,
                );

            return {
                projectUuid: upstreamProjectUuid,
                savedSqlUuid: promotedSqlChartUuid,
            };
        } catch (e) {
            Logger.error(`Unable to promote SQL chart`, e);
            throw e;
        }
    }

    /**
     * Resolve a dashboard uuid-or-slug for promotion. Slugs are duplicated
     * across preview projects by design, so an unscoped slug lookup must not
     * guess — it only resolves when the slug is unique within the caller's
     * organization; otherwise callers must pass projectUuid or use the uuid.
     */
    private async getDashboardToPromote(
        user: SessionUser,
        dashboardUuidOrSlug: UuidOrSlug,
        projectUuid?: UUID,
    ): Promise<DashboardDAO> {
        if (projectUuid) {
            return this.dashboardModel.getByIdOrSlug(dashboardUuidOrSlug, {
                projectUuid,
            });
        }
        if (isValidUuid(dashboardUuidOrSlug)) {
            return this.dashboardModel.getByIdOrSlug(dashboardUuidOrSlug);
        }
        const matches = await this.dashboardModel.find({
            slug: dashboardUuidOrSlug,
            organizationUuid: user.organizationUuid!,
        });
        if (matches.length === 0) {
            throw new NotFoundError('Dashboard not found');
        }
        if (matches.length > 1) {
            throw new ParameterError(
                `Multiple dashboards match slug '${dashboardUuidOrSlug}'. Use the dashboard uuid or pass projectUuid to disambiguate.`,
            );
        }
        return this.dashboardModel.getByIdOrSlug(matches[0].uuid);
    }

    async getPromoteDashboardDiff(
        account: RegisteredAccount,
        dashboardUuidOrSlug: UuidOrSlug,
        options?: { projectUuid?: UUID },
    ) {
        const user = toSessionUser(account);
        const dashboard = await this.getDashboardToPromote(
            user,
            dashboardUuidOrSlug,
            options?.projectUuid,
        );

        const upstreamProjectUuid = (
            await this.getUpstreamProjectForPromotion(
                dashboard.projectUuid,
                user.organizationUuid,
            )
        )?.projectUuid;
        if (!upstreamProjectUuid)
            throw new NotFoundError(
                "This dashboard's project does not have an upstream project",
            );

        const { promotedDashboard, upstreamDashboard } =
            await this.getPromotedDashboard(
                user,
                dashboard,
                upstreamProjectUuid,
            );

        // We're going to be updating this structure with new UUIDs if we need to create the items (eg: spaces)
        const [promotionChanges, promotedCharts, promotedSqlCharts, sqlCharts] =
            await this.getPromotionDashboardChanges(
                user,
                promotedDashboard,
                upstreamDashboard,
            );

        const auditedAbility = this.createAuditedAbility(user);
        PromoteService.checkPromoteDashboardPermissions(
            auditedAbility,
            user.organizationUuid!,
            promotedDashboard,
            upstreamDashboard,
        );
        promotedCharts.forEach(({ promotedChart, upstreamChart }) =>
            PromoteService.checkPromoteChartPermissions(
                auditedAbility,
                user.organizationUuid!,
                promotedChart,
                upstreamChart,
                promotedDashboard,
            ),
        );
        promotedSqlCharts.forEach(({ promotedSqlChart, upstreamSqlChart }) =>
            PromoteService.checkPromoteSqlChartPermissions(
                auditedAbility,
                user.organizationUuid!,
                promotedSqlChart,
                upstreamSqlChart,
                promotedDashboard,
            ),
        );

        const { composerCharts, spaces } =
            await this.getAuthorizedComposerChartChanges(
                account,
                dashboard,
                upstreamDashboard,
                promotionChanges,
            );
        const allSpaces = PromoteService.mergeSpaceChanges(
            promotionChanges.spaces,
            spaces,
        );

        const dataApps = await this.getDataAppDiffChanges(
            user,
            dashboard.projectUuid,
            { ...promotionChanges, spaces: allSpaces, composerCharts },
        );

        return {
            ...promotionChanges,
            composerCharts,
            sqlCharts: sqlCharts.map((sqlChartChange) => ({
                action: sqlChartChange.action,
                data: PromoteService.toPromotedSqlChartChange(sqlChartChange),
            })),
            dataApps,
            spaces: PromoteService.sortSpaceChanges(allSpaces),
        };
    }

    private static mergeSpaceChanges(
        spaces: PromotionChanges['spaces'],
        more: PromotionChanges['spaces'],
    ): PromotionChanges['spaces'] {
        return [
            ...spaces,
            ...more.filter(
                (change) =>
                    !spaces.some(
                        (known) => known.data.path === change.data.path,
                    ),
            ),
        ];
    }

    private static getSpaceByPath(
        spaces: PromotionChanges['spaces'],
        path: string,
    ) {
        const space = spaces.find((s) => s.data.path === path);
        if (space === undefined) {
            throw new UnexpectedServerError(
                `Missing space with path "${path}" to promote`,
            );
        }
        return space.data;
    }

    async getOrCreateDashboard(
        user: SessionUser,
        promotionChanges: PromotionChanges,
    ): Promise<PromotionChanges> {
        if (promotionChanges.dashboards.length !== 1) {
            throw new UnexpectedServerError(
                'Invalid dashboard changes to promote',
            );
        }
        const dashboardChange = promotionChanges.dashboards[0];

        if (dashboardChange.action !== PromotionAction.CREATE) {
            // If UPDATE or NO_CHANGES, we don't need to return the same dashboard
            return promotionChanges;
        }

        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid ?? null,
        });
        const promotedDashboard = dashboardChange.data;
        // Composer tiles need their charts upstream first; updateDashboard adds them
        const composerTiles = promotedDashboard.tiles.filter(
            isDashboardComposerChartTile,
        );
        // Update dashboard with new space if it was created
        const newDashboard = await this.dashboardModel.create(
            promotedDashboard.spaceUuid,
            {
                ...promotedDashboard,
                tiles: promotedDashboard.tiles.filter(
                    (tile) => !isDashboardComposerChartTile(tile),
                ),
                ownerUserUuid: promotedDashboard.owner?.userUuid ?? null,
                forceSlug: true,
            },
            user,
            promotedDashboard.projectUuid,
            agentIdentity,
            (trx, versionUuid, objectUuid) =>
                logAgentContentWrite({
                    trx,
                    model: this.agentActionLogModel,
                    projectUuid: promotedDashboard.projectUuid,
                    agentIdentity,
                    objectType: 'dashboard',
                    objectUuid,
                    versionUuid,
                    action: 'create',
                }),
        );

        // Update charts within dashboards with the new dashboard uuid
        const updatedCharts = promotionChanges.charts.map((chartChange) => {
            if (chartChange.data.dashboardUuid) {
                return {
                    ...chartChange,
                    data: {
                        ...chartChange.data,
                        dashboardUuid: newDashboard.uuid,
                    },
                };
            }
            return chartChange;
        });

        return {
            ...promotionChanges,
            dashboards: [
                {
                    action: dashboardChange.action,
                    data: {
                        ...newDashboard,
                        ...(composerTiles.length > 0 && {
                            tiles: [...newDashboard.tiles, ...composerTiles],
                        }),
                        spaceSlug: promotedDashboard.spaceSlug,
                        spacePath: promotedDashboard.spacePath,
                    },
                },
            ],
            charts: updatedCharts,
        };
    }

    async updateDashboard(
        user: SessionUser,
        promotionChanges: PromotionChanges,
    ): Promise<PromotionChanges> {
        if (promotionChanges.dashboards.length !== 1) return promotionChanges;

        // We assume there is only 1 dashboard to change,
        // Update this code if we introduce more than 1 dashboard change at a time
        const dahsboardChange = promotionChanges.dashboards[0];
        if (dahsboardChange.action === PromotionAction.NO_CHANGES) {
            return promotionChanges;
        }

        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid ?? null,
        });
        const promotedDashboard = dahsboardChange.data;

        const updatedDashboard = await this.dashboardModel.addVersion(
            promotedDashboard.uuid,
            promotedDashboard,
            user,
            promotedDashboard.projectUuid,
            undefined,
            agentIdentity,
            async (trx, versionUuid, objectUuid) => {
                if (dahsboardChange.action === PromotionAction.UPDATE) {
                    const currentDashboard =
                        await this.dashboardModel.getByIdOrSlug(
                            promotedDashboard.uuid,
                            { projectUuid: promotedDashboard.projectUuid },
                            trx,
                        );
                    if (currentDashboard.slug !== promotedDashboard.slug) {
                        await this.dashboardModel.renameSlug(
                            {
                                projectUuid: promotedDashboard.projectUuid,
                                dashboardUuid: promotedDashboard.uuid,
                                from: currentDashboard.slug,
                                to: promotedDashboard.slug,
                            },
                            trx,
                        );
                    }
                    // TODO Check if we need to update the dashboard
                    // We also update dashboard name and description if they have changed
                    await this.dashboardModel.update(
                        promotedDashboard.uuid,
                        {
                            name: promotedDashboard.name,
                            description: promotedDashboard.description,
                            spaceUuid: promotedDashboard.spaceUuid,
                            ownerUserUuid:
                                promotedDashboard.owner?.userUuid ?? null,
                        },
                        trx,
                    );
                }

                await logAgentContentWrite({
                    trx,
                    model: this.agentActionLogModel,
                    projectUuid: promotedDashboard.projectUuid,
                    agentIdentity,
                    objectType: 'dashboard',
                    objectUuid,
                    versionUuid,
                    action: 'update',
                });
            },
        );

        return {
            ...promotionChanges,
            dashboards: [
                {
                    action: dahsboardChange.action,
                    data: {
                        ...updatedDashboard,
                        spaceSlug: promotedDashboard.spaceSlug,
                        spacePath: promotedDashboard.spacePath,
                    },
                },
            ],
        };
    }

    /**
     * Authorize every space creation or rename that `getOrCreateUpstreamSpace`
     * would perform without mutating the database.
     */
    async assertCanGetOrCreateUpstreamSpace(
        user: SessionUser,
        sourceSpaceUuid: string,
        upstreamProjectUuid: string,
    ): Promise<{
        path: string;
        projectUuid: string;
        spaceChanges: PromotionChanges['spaces'];
    }> {
        const result = await this.getUpstreamSpaceChanges(
            sourceSpaceUuid,
            upstreamProjectUuid,
        );
        const { spaceChanges } = result;
        const hasMutations = spaceChanges.some(
            (change) => change.action !== PromotionAction.NO_CHANGES,
        );
        if (hasMutations) {
            const { organizationUuid } =
                await this.projectModel.getSummary(upstreamProjectUuid);
            const auditedAbility = this.createAuditedAbility(user);
            const existingUpstreamByPath = new Map(
                spaceChanges
                    .filter(
                        (change) => change.action !== PromotionAction.CREATE,
                    )
                    .map((change) => [change.data.path, change.data]),
            );
            /* eslint-disable no-await-in-loop */
            for (const change of spaceChanges) {
                if (change.action === PromotionAction.UPDATE) {
                    const spaceAccessContext =
                        await this.spacePermissionService.resolveAccess(
                            user.userUuid,
                            { type: 'space', spaceUuid: change.data.uuid },
                        );
                    PromoteService.checkPromoteSpacePermissions(
                        auditedAbility,
                        organizationUuid,
                        {
                            space: change.data,
                            projectUuid: upstreamProjectUuid,
                            spaceAccessContext,
                        },
                    );
                } else if (change.action === PromotionAction.CREATE) {
                    PromoteService.checkPromoteSpacePermissions(
                        auditedAbility,
                        organizationUuid,
                        {
                            space: undefined,
                            projectUuid: upstreamProjectUuid,
                            spaceAccessContext: undefined,
                        },
                    );
                    const pathParts = change.data.path.split('.');
                    const parentPath =
                        pathParts.length > 1
                            ? pathParts.slice(0, -1).join('.')
                            : null;
                    const existingParent = parentPath
                        ? existingUpstreamByPath.get(parentPath)
                        : undefined;
                    if (existingParent) {
                        const parentAccessContext =
                            await this.spacePermissionService.resolveAccess(
                                user.userUuid,
                                {
                                    type: 'space',
                                    spaceUuid: existingParent.uuid,
                                },
                            );
                        PromoteService.checkPromoteSpacePermissions(
                            auditedAbility,
                            organizationUuid,
                            {
                                space: existingParent,
                                projectUuid: upstreamProjectUuid,
                                spaceAccessContext: parentAccessContext,
                            },
                        );
                    }
                }
            }
            /* eslint-enable no-await-in-loop */
        }
        return result;
    }

    async getOrCreateUpstreamSpace(
        user: SessionUser,
        sourceSpaceUuid: string,
        upstreamProjectUuid: string,
    ): Promise<string> {
        const { path, projectUuid, spaceChanges } =
            await this.assertCanGetOrCreateUpstreamSpace(
                user,
                sourceSpaceUuid,
                upstreamProjectUuid,
            );
        const result = await this.upsertSpaces(user, projectUuid, {
            spaces: spaceChanges,
            dashboards: [],
            charts: [],
        });
        return PromoteService.getSpaceByPath(result.spaces, path).uuid;
    }

    /** Changes that mirror a space and its ancestors into the upstream project. */
    private async getUpstreamSpaceChanges(
        sourceSpaceUuid: string,
        upstreamProjectUuid: string,
    ): Promise<{
        path: string;
        projectUuid: string;
        spaceChanges: PromotionChanges['spaces'];
    }> {
        const promotedSpace =
            await this.spaceModel.getSpaceSummary(sourceSpaceUuid);

        const ancestorUuids = await this.spaceModel.getSpaceAncestors({
            spaceUuid: sourceSpaceUuid,
            projectUuid: promotedSpace.projectUuid,
        });
        const ancestors =
            ancestorUuids.length > 0
                ? await this.spaceModel.find({ spaceUuids: ancestorUuids })
                : [];

        const spaceChanges = await Promise.all(
            [promotedSpace, ...ancestors].map((space) =>
                this.getSpaceChange(upstreamProjectUuid, space),
            ),
        );
        return {
            path: promotedSpace.path,
            projectUuid: promotedSpace.projectUuid,
            spaceChanges,
        };
    }

    async upsertSpaces(
        user: SessionUser,
        projectUuid: string, // The base project uuid
        promotionChanges: PromotionChanges,
        { trx }: { trx?: Knex } = {},
    ): Promise<PromotionChanges> {
        const spaceChanges = promotionChanges.spaces;

        // Creates the spaces needed and return a new list of spaces with the right uuids
        const existingSpaces = spaceChanges.filter(
            (change) => change.action === PromotionAction.NO_CHANGES,
        );

        const updatedSpaces = spaceChanges.filter(
            (change) => change.action === PromotionAction.UPDATE,
        );
        const updatedSpacePromises = updatedSpaces.map((spaceChange) =>
            // Only update name, promotion should not change permissions
            this.spaceModel.update(spaceChange.data.uuid, {
                name: spaceChange.data.name,
            }),
        );
        await Promise.all(updatedSpacePromises);

        const paths = spaceChanges
            .filter((change) => change.action === PromotionAction.CREATE)
            .map((change) => change.data.path);
        const deepestPaths = getDeepestPaths(paths);

        const newSpaces = new Map<
            string,
            Omit<
                Space,
                | 'queries'
                | 'dashboards'
                | 'access'
                | 'groupsAccess'
                | 'childSpaces'
                | 'inheritsFromOrgOrProject'
            >
        >();

        for await (const deepestPath of deepestPaths) {
            const filteredSortedSpaceChanges = spaceChanges
                .filter((change) => change.action === PromotionAction.CREATE)
                .filter(
                    (change) =>
                        change.data.path === deepestPath ||
                        isSubPath(change.data.path, deepestPath),
                )
                // Sort by path length to create the parent spaces first
                .sort(
                    (a, b) =>
                        a.data.path.split('.').length -
                        b.data.path.split('.').length,
                );

            let parentSpaceUuid: string | null = null;
            if (filteredSortedSpaceChanges.length > 0) {
                // parentSpaceUuid of promoted space in downstream project
                const promotedParentSpaceChangesData =
                    filteredSortedSpaceChanges[0].data;

                if (promotedParentSpaceChangesData.parentSpaceUuid) {
                    const promotedParentSpace =
                        await this.spaceModel.getSpaceSummary(
                            promotedParentSpaceChangesData.parentSpaceUuid,
                            { trx },
                        );

                    const parentSpace = await this.spaceModel.find(
                        {
                            path: promotedParentSpace.path,
                            projectUuid:
                                promotedParentSpaceChangesData.projectUuid, // this is correctly set in `getSpaceChange`
                        },
                        { trx },
                    );

                    if (parentSpace.length !== 1) {
                        throw new UnexpectedServerError(
                            `Expected 1 parent space for ${promotedParentSpace.path}, got ${parentSpace.length}`,
                        );
                    }

                    parentSpaceUuid = parentSpace[0].uuid;
                }
            }

            for await (const spaceChange of filteredSortedSpaceChanges) {
                if (newSpaces.has(spaceChange.data.path)) {
                    parentSpaceUuid = newSpaces.get(
                        spaceChange.data.path,
                    )!.uuid;

                    // eslint-disable-next-line no-continue
                    continue;
                }

                const { data } = spaceChange;

                const space = await this.spaceModel.createSpace(
                    {
                        inheritParentPermissions: data.inheritParentPermissions,
                        name: data.name,
                        parentSpaceUuid,
                    },
                    {
                        projectUuid: data.projectUuid,
                        userId: user.userId,
                        path: data.path,
                        trx,
                    },
                );
                parentSpaceUuid = space.uuid;

                if (!data.inheritParentPermissions) {
                    const [ctx, groupsAccess] = await Promise.all([
                        this.spacePermissionService.getAllSpaceAccessContext(
                            data.uuid,
                            { trx },
                        ),
                        this.spacePermissionService.getGroupAccess(data.uuid, {
                            trx,
                        }),
                    ]);

                    const userAccessPromises = ctx.access
                        .filter((a: SpaceAccess) => a.hasDirectAccess)
                        .map((a: SpaceAccess) =>
                            this.spaceModel.addSpaceAccess(
                                space.uuid,
                                a.userUuid,
                                a.role,
                                { trx },
                            ),
                        );

                    const groupAccessPromises = groupsAccess.map(
                        (groupAccess: SpaceGroup) =>
                            this.spaceModel.addSpaceGroupAccess(
                                space.uuid,
                                groupAccess.groupUuid,
                                groupAccess.spaceRole,
                                { trx },
                            ),
                    );

                    await Promise.all([
                        ...userAccessPromises,
                        ...groupAccessPromises,
                    ]);
                }

                newSpaces.set(space.path, space);
            }
        }

        const newSpaceChanges = Array.from(newSpaces.values()).map((space) => {
            const promotedSpace: PromotedSpace = {
                ...space,
                chartCount: 0,
                dashboardCount: 0,
                childSpaceCount: 0,
                appCount: 0,
                documentCount: 0,
            };
            return {
                action: PromotionAction.CREATE,
                data: promotedSpace,
            };
        });
        const allSpaces = [
            ...existingSpaces,
            ...updatedSpaces,
            ...newSpaceChanges,
        ];

        const updateChartsWithSpace = promotionChanges.charts.map(
            (chartChange) => {
                const chart = chartChange.data;
                const space = PromoteService.getSpaceByPath(
                    allSpaces,
                    chart.spacePath,
                );
                return {
                    ...chartChange,
                    data: {
                        ...chart,
                        spaceUuid: space.uuid,
                    },
                };
            },
        );
        const updateDashboardWithSpace = promotionChanges.dashboards.map(
            (dashboardChange) => {
                const dashboard = dashboardChange.data;
                const space = PromoteService.getSpaceByPath(
                    allSpaces,
                    dashboard.spacePath,
                );
                return {
                    ...dashboardChange,
                    data: {
                        ...dashboard,
                        spaceUuid: space.uuid,
                    },
                };
            },
        );

        return {
            ...promotionChanges,
            spaces: allSpaces,
            dashboards: updateDashboardWithSpace,
            charts: updateChartsWithSpace,
        };
    }

    static getChartChange(
        promotedChart: PromotedChart,
        upstreamChart: UpstreamChart,
    ): PromotionChanges['charts'][number] {
        if (upstreamChart.chart !== undefined) {
            return {
                action: PromoteService.isChartUpdated(
                    promotedChart.chart,
                    upstreamChart.chart,
                )
                    ? PromotionAction.UPDATE
                    : PromotionAction.NO_CHANGES,
                data: {
                    ...promotedChart.chart,
                    dashboardUuid: promotedChart.chart.dashboardUuid, // change the dashboard uuid after creation
                    spaceUuid: upstreamChart.chart.spaceUuid,
                    uuid: upstreamChart.chart.uuid,
                    spaceSlug: promotedChart.space?.slug,
                    spacePath: promotedChart.space?.path,
                    oldUuid: promotedChart.chart.uuid,
                    projectUuid: upstreamChart.projectUuid,
                },
            };
        }
        return {
            action: PromotionAction.CREATE,
            data: {
                ...promotedChart.chart,
                dashboardUuid:
                    upstreamChart.dashboardUuid ||
                    promotedChart.chart.dashboardUuid, // set the new space uuid after creation
                spaceUuid:
                    upstreamChart.space?.uuid || promotedChart.space.uuid, // set the new space uuid after creation
                projectUuid: upstreamChart.projectUuid,
                spaceSlug: promotedChart.space?.slug,
                spacePath: promotedChart.space?.path,
                oldUuid: promotedChart.chart.uuid,
            },
        };
    }

    static getSqlChartChange(
        promotedSqlChart: PromotedSqlChart,
        upstreamSqlChart: UpstreamSqlChart,
    ): PromotedSqlChartChange {
        const promoted = promotedSqlChart.chart;

        const versionedData = {
            sql: promoted.sql,
            limit: promoted.limit,
            config: promoted.config,
        };

        if (upstreamSqlChart.chart !== undefined) {
            return {
                action: PromoteService.isSqlChartUpdated(
                    promoted,
                    upstreamSqlChart.chart,
                )
                    ? PromotionAction.UPDATE
                    : PromotionAction.NO_CHANGES,
                data: {
                    oldUuid: promoted.savedSqlUuid,
                    uuid: upstreamSqlChart.chart.savedSqlUuid,
                    slug: promoted.slug,
                    projectUuid: upstreamSqlChart.projectUuid,
                    spaceSlug: promotedSqlChart.space.slug,
                    spacePath: promotedSqlChart.space.path,
                    unversionedData: {
                        name: promoted.name,
                        description: promoted.description,
                        spaceUuid: upstreamSqlChart.chart.space.uuid,
                    },
                    versionedData,
                },
            };
        }

        return {
            action: PromotionAction.CREATE,
            data: {
                oldUuid: promoted.savedSqlUuid,
                uuid: promoted.savedSqlUuid,
                slug: promoted.slug,
                projectUuid: upstreamSqlChart.projectUuid,
                spaceSlug: promotedSqlChart.space.slug,
                spacePath: promotedSqlChart.space.path,
                unversionedData: {
                    name: promoted.name,
                    description: promoted.description,
                    spaceUuid:
                        upstreamSqlChart.space?.uuid ||
                        promotedSqlChart.space.uuid,
                },
                versionedData,
            },
        };
    }

    static toPromotedSqlChartChange(
        sqlChartChange: PromotedSqlChartChange,
    ): PromotedChangeSqlChart {
        return {
            uuid: sqlChartChange.data.uuid,
            oldUuid: sqlChartChange.data.oldUuid,
            slug: sqlChartChange.data.slug,
            projectUuid: sqlChartChange.data.projectUuid,
            name: sqlChartChange.data.unversionedData.name,
            description: sqlChartChange.data.unversionedData.description,
            spaceSlug: sqlChartChange.data.spaceSlug,
            spacePath: sqlChartChange.data.spacePath,
        };
    }

    private async getSqlChartChanges(
        promotedSqlChart: PromotedSqlChart,
        upstreamSqlChart: UpstreamSqlChart,
    ): Promise<{
        promotionChanges: PromotionChanges;
        sqlChartChange: PromotedSqlChartChange;
    }> {
        const sqlChartChange = PromoteService.getSqlChartChange(
            promotedSqlChart,
            upstreamSqlChart,
        );

        const spaceChange = await this.getSpaceChange(
            upstreamSqlChart.projectUuid,
            promotedSqlChart.space,
        );

        if (sqlChartChange.action === PromotionAction.NO_CHANGES) {
            return {
                promotionChanges: {
                    spaces: [spaceChange],
                    dashboards: [],
                    charts: [],
                },
                sqlChartChange,
            };
        }

        const spaceChanges = await Promise.all(
            promotedSqlChart.spaces.map((space) =>
                this.getSpaceChange(upstreamSqlChart.projectUuid, space),
            ),
        );

        return {
            promotionChanges: {
                spaces: [spaceChange, ...spaceChanges],
                dashboards: [],
                charts: [],
            },
            sqlChartChange,
        };
    }

    private async getUpstreamPromotedSqlChartUuid(
        upstreamProjectUuid: string,
        sqlChartChange: PromotedSqlChartChange,
    ): Promise<string> {
        if (sqlChartChange.action !== PromotionAction.CREATE) {
            return sqlChartChange.data.uuid;
        }

        const upstreamSqlCharts = await this.savedSqlModel.find({
            projectUuid: upstreamProjectUuid,
            slugs: [sqlChartChange.data.slug],
        });

        if (upstreamSqlCharts.length !== 1) {
            throw new UnexpectedServerError(
                `Expected 1 promoted SQL chart for slug "${sqlChartChange.data.slug}", got ${upstreamSqlCharts.length}`,
            );
        }

        return SavedSqlModel.convertSelectSavedSql(upstreamSqlCharts[0])
            .savedSqlUuid;
    }

    private async getSpaceChange(
        upstreamProjectUuid: string,
        promotedSpace: PromotedSpace,
    ): Promise<PromotionChanges['spaces'][number]> {
        const upstreamSpaceQueryResults = await this.spaceModel.find({
            path: promotedSpace.path,
            projectUuid: upstreamProjectUuid,
        });
        if (upstreamSpaceQueryResults.length > 1) {
            throw new UnexpectedServerError(
                `Expected 0 or 1 upstream space for ${promotedSpace.path}, got ${upstreamSpaceQueryResults.length}`,
            );
        }

        const upstreamSpace =
            upstreamSpaceQueryResults.length === 1
                ? upstreamSpaceQueryResults[0]
                : undefined;

        if (upstreamSpace !== undefined) {
            if (
                PromoteService.isSpaceUpdated(
                    promotedSpace,
                    upstreamSpace,
                    await this.isDefaultUserSpacesParent(upstreamSpace),
                )
            ) {
                return {
                    action: PromotionAction.UPDATE,
                    data: {
                        ...upstreamSpace,
                        name: promotedSpace.name,
                    },

                    // TODO: implement path change and call SpaceService.move
                };
            }
            return {
                action: PromotionAction.NO_CHANGES,
                data: upstreamSpace,
            };
        }

        return {
            action: PromotionAction.CREATE,
            data: {
                // slug in the upstream project can already exist.
                ...promotedSpace,
                projectUuid: upstreamProjectUuid,
            },
        };
    }

    static sortSpaceChanges(
        spaceChanges: PromotionChanges['spaces'],
    ): PromotionChanges['spaces'] {
        return spaceChanges.sort(
            (a, b) =>
                a.data.path.split('.').length - b.data.path.split('.').length,
        );
    }

    async getChartChanges(
        promotedChart: PromotedChart,
        upstreamChart: UpstreamChart,
    ): Promise<PromotionChanges> {
        const chartChange = PromoteService.getChartChange(
            promotedChart,
            upstreamChart,
        );

        const spaceChange = await this.getSpaceChange(
            upstreamChart.projectUuid,
            promotedChart.space,
        );

        if (chartChange.action === PromotionAction.NO_CHANGES) {
            return {
                spaces: [spaceChange],
                dashboards: [],
                charts: [chartChange],
            };
        }

        const spaceChanges = await Promise.all(
            promotedChart.spaces.map((space) =>
                this.getSpaceChange(upstreamChart.projectUuid, space),
            ),
        );

        return {
            spaces: [spaceChange, ...spaceChanges],
            dashboards: [],
            charts: [chartChange],
        };
    }

    async getPromotionDashboardChanges(
        user: SessionUser,
        promotedDashboard: PromotedDashboard,
        upstreamDashboard: UpstreamDashboard,
        includeOrphanChartsWithinDashboard?: boolean,
    ): Promise<
        [
            PromotionChanges,
            {
                promotedChart: PromotedChart;
                upstreamChart: UpstreamChart;
            }[],
            {
                promotedSqlChart: PromotedSqlChart;
                upstreamSqlChart: UpstreamSqlChart;
            }[],
            PromotedSqlChartChange[],
        ]
    > {
        const upstreamProjectUuid = upstreamDashboard.projectUuid;

        const chartUuids = Array.from(
            promotedDashboard.dashboard.tiles.reduce<Set<string>>(
                (acc, tile) => {
                    if (
                        isDashboardChartTileType(tile) &&
                        tile.properties.savedChartUuid
                    ) {
                        acc.add(tile.properties.savedChartUuid);
                    }
                    return acc;
                },
                new Set<string>(),
            ),
        );

        const savedSqlUuids = Array.from(
            promotedDashboard.dashboard.tiles.reduce<Set<string>>(
                (acc, tile) => {
                    if (
                        tile.type === DashboardTileTypes.SQL_CHART &&
                        tile.properties.savedSqlUuid
                    ) {
                        acc.add(tile.properties.savedSqlUuid);
                    }
                    return acc;
                },
                new Set<string>(),
            ),
        );

        const chartPromises = chartUuids.map((chartUuid) =>
            this.getPromoteCharts(
                user,
                upstreamProjectUuid,
                chartUuid,
                includeOrphanChartsWithinDashboard,
            ),
        );
        const sqlChartPromises = savedSqlUuids.map((savedSqlUuid) =>
            this.getPromoteSqlCharts(user, upstreamProjectUuid, savedSqlUuid),
        );

        const [charts, sqlCharts] = await Promise.all([
            Promise.all(chartPromises),
            Promise.all(sqlChartPromises),
        ]);

        const chartsAndDashboardSpaces = [
            {
                promotedSpace: promotedDashboard.space,
                upstreamSpace: upstreamDashboard.space,
            },
            ...promotedDashboard.spaces.map((space) => ({
                promotedSpace: space,
                upstreamSpace: undefined,
            })),
            ...charts.flatMap(({ promotedChart, upstreamChart }) => [
                {
                    promotedSpace: promotedChart.space,
                    upstreamSpace: upstreamChart.space,
                },
                ...promotedChart.spaces.map((space) => ({
                    promotedSpace: space,
                    upstreamSpace: undefined,
                })),
            ]),
            ...sqlCharts.flatMap(({ promotedSqlChart, upstreamSqlChart }) => [
                {
                    promotedSpace: promotedSqlChart.space,
                    upstreamSpace: upstreamSqlChart.space,
                },
                ...promotedSqlChart.spaces.map((space) => ({
                    promotedSpace: space,
                    upstreamSpace: undefined,
                })),
            ]),
        ];

        const spaceChanges: {
            action: PromotionAction;
            data: PromotedSpace;
        }[] = [];

        for await (const content of chartsAndDashboardSpaces) {
            // TODO: check if upstreamSpace is necessary elsewhere
            const { promotedSpace, upstreamSpace } = content;

            // eslint-disable-next-line no-continue
            if (promotedSpace === undefined) continue;

            // checks if Space already exists in the spaceChanges
            if (
                spaceChanges.some(
                    (space) => space.data.path === promotedSpace.path,
                )
            ) {
                // eslint-disable-next-line no-continue
                continue;
            }

            const spaceChange = await this.getSpaceChange(
                upstreamProjectUuid,
                promotedSpace,
            );

            spaceChanges.push(spaceChange);
        }

        const dashboardChanges: PromotionChanges['dashboards'] = [
            upstreamDashboard,
        ].map(() => {
            if (upstreamDashboard.dashboard !== undefined) {
                return {
                    action: PromoteService.isDashboardUpdated(
                        promotedDashboard.dashboard,
                        upstreamDashboard.dashboard,
                    )
                        ? PromotionAction.UPDATE
                        : PromotionAction.NO_CHANGES,
                    data: {
                        ...promotedDashboard.dashboard,
                        uuid: upstreamDashboard.dashboard.uuid,
                        spaceUuid: upstreamDashboard.dashboard.spaceUuid,
                        spaceSlug: promotedDashboard.space?.slug,
                        spacePath: promotedDashboard.space?.path,
                        projectUuid: upstreamProjectUuid,
                    },
                };
            }
            return {
                action: PromotionAction.CREATE,
                data: {
                    ...promotedDashboard.dashboard,
                    spaceUuid:
                        upstreamDashboard.space?.uuid ||
                        promotedDashboard.dashboard.spaceUuid, // Or set the new space uuid after creation
                    projectUuid: upstreamProjectUuid,
                    spaceSlug: promotedDashboard.space?.slug,
                    spacePath: promotedDashboard.space?.path,
                },
            };
        });

        const chartChanges: PromotionChanges['charts'] = charts.map(
            ({ promotedChart, upstreamChart }) =>
                PromoteService.getChartChange(promotedChart, upstreamChart),
        );
        const sqlChartChanges: PromotedSqlChartChange[] = sqlCharts.map(
            ({ promotedSqlChart, upstreamSqlChart }) =>
                PromoteService.getSqlChartChange(
                    promotedSqlChart,
                    upstreamSqlChart,
                ),
        );

        // TODO return charts within dashboards that are going to be deleted after the promotion
        // For this we'll need to get all the tiles for the upstreamDashboard and compare against the promotedDashboard.tiles

        return [
            {
                spaces: spaceChanges,
                dashboards: dashboardChanges,
                charts: chartChanges,
            },
            charts, // For permission checks
            sqlCharts, // For permission checks
            sqlChartChanges,
        ];
    }

    /** Creates the missing upstream spaces in a transaction it rolls back, so the check sees the access they would get. */
    private async assertCanCreateChartsInNewSpace(
        account: RegisteredAccount,
        sourceProjectUuid: string,
        promotionChanges: PromotionChanges,
        spacePath: string,
    ): Promise<void> {
        const trx = await this.spaceModel.database.transaction();
        try {
            const { spaces } = await this.upsertSpaces(
                toSessionUser(account),
                sourceProjectUuid,
                {
                    spaces: promotionChanges.spaces.filter(
                        ({ action, data }) =>
                            action === PromotionAction.CREATE &&
                            (data.path === spacePath ||
                                isSubPath(data.path, spacePath)),
                    ),
                    dashboards: [],
                    charts: [],
                },
                { trx },
            );
            const access = await this.spacePermissionService.resolveAccess(
                account.user.userUuid,
                {
                    type: 'space',
                    spaceUuid: PromoteService.getSpaceByPath(spaces, spacePath)
                        .uuid,
                },
                { trx },
            );
            if (
                this.createAuditedAbility(account).cannot(
                    'create',
                    subject('SavedChart', access),
                )
            ) {
                throw new ForbiddenError(
                    "Failed to promote dashboard: you don't have access to save its fusion queries in the upstream project.",
                );
            }
        } finally {
            await trx.rollback();
        }
    }

    private async getAuthorizedComposerChartChanges(
        account: RegisteredAccount,
        dashboard: DashboardDAO,
        upstreamDashboard: UpstreamDashboard,
        promotionChanges: PromotionChanges,
    ): Promise<{
        composerCharts: NonNullable<PromotionChanges['composerCharts']>;
        spaces: PromotionChanges['spaces'];
        sourceOwners: ReadonlyMap<string, ComposerChartOwner>;
    }> {
        if (!dashboard.tiles.some(isDashboardComposerChartTile)) {
            return { composerCharts: [], spaces: [], sourceOwners: new Map() };
        }
        // Unchanged charts write nothing, but their tiles still move upstream, so the flag is checked
        if (
            !(await this.getComposerChartService().isEnabled({
                userUuid: account.user.userUuid,
                organizationUuid: account.organization.organizationUuid!,
            }))
        ) {
            throw new FeatureNotEnabledError(FeatureFlags.ComposerCharts);
        }
        const sourceOwners = new Map(
            await Promise.all(
                dashboard.tiles
                    .filter(isDashboardComposerChartTile)
                    .flatMap((tile) => tile.properties.composerChartUuid ?? [])
                    .map(
                        async (uuid) =>
                            [
                                uuid,
                                (await this.composerChartModel.getOwner(uuid))
                                    .owner,
                            ] as const,
                    ),
            ),
        );
        const ownsComposerCharts = [...sourceOwners.values()].some(
            (owner) => owner.type === 'dashboard',
        );
        // The promote checks match the upstream space by path; space-owned charts are checked in their own space
        if (ownsComposerCharts && upstreamDashboard.dashboard) {
            await this.getComposerChartService().preflightDashboard(
                account,
                upstreamDashboard.projectUuid,
                upstreamDashboard.dashboard.uuid,
            );
        } else if (
            // A new dashboard has no grants yet, so an existing space decides; a new one is checked below
            ownsComposerCharts &&
            upstreamDashboard.space &&
            this.createAuditedAbility(account).cannot(
                'create',
                subject('SavedChart', {
                    organizationUuid: account.organization.organizationUuid!,
                    projectUuid: upstreamDashboard.projectUuid,
                    inheritsFromOrgOrProject:
                        upstreamDashboard.spaceAccessContext
                            ?.inheritsFromOrgOrProject,
                    access: upstreamDashboard.spaceAccessContext?.access ?? [],
                }),
            )
        ) {
            throw new ForbiddenError(
                "Failed to promote dashboard: you don't have access to save its fusion queries in the upstream project.",
            );
        }
        await this.assertCanPromoteSourceComposerCharts(account, sourceOwners);
        const changes = await getComposerChartChanges(
            this.composerChartModel,
            dashboard.tiles,
            {
                projectUuid: upstreamDashboard.projectUuid,
                dashboardUuid: upstreamDashboard.dashboard?.uuid ?? null,
            },
            sourceOwners,
            async (spaceUuid) =>
                (await this.spaceModel.getSpaceSummary(spaceUuid)).path,
        );
        const spaces = await this.getReferencedComposerChartSpaceChanges(
            account,
            upstreamDashboard.projectUuid,
            changes,
            sourceOwners,
        );
        const withChartSpaces = {
            ...promotionChanges,
            spaces: PromoteService.mergeSpaceChanges(
                promotionChanges.spaces,
                spaces,
            ),
        };
        const isNewSpace = (path: string) =>
            withChartSpaces.spaces.some(
                ({ action, data }) =>
                    action === PromotionAction.CREATE && data.path === path,
            );
        // Every new upstream space a written chart lands in: the dashboard's, and each space-owned chart's
        const newChartSpacePaths = new Set(
            changes.flatMap(({ action, data }) => {
                if (action === PromotionAction.NO_CHANGES) return [];
                if (data.spacePath !== null) {
                    return isNewSpace(data.spacePath) ? [data.spacePath] : [];
                }
                return !upstreamDashboard.dashboard && !upstreamDashboard.space
                    ? [promotionChanges.dashboards[0].data.spacePath]
                    : [];
            }),
        );
        for (const spacePath of newChartSpacePaths) {
            // eslint-disable-next-line no-await-in-loop
            await this.assertCanCreateChartsInNewSpace(
                account,
                dashboard.projectUuid,
                withChartSpaces,
                spacePath,
            );
        }
        await preflightComposerChartChanges(
            this.composerChartModel,
            this.getComposerChartService(),
            account,
            {
                organizationUuid: account.organization.organizationUuid!,
                projectUuid: upstreamDashboard.projectUuid,
            },
            changes,
            sourceOwners,
        );
        return { composerCharts: changes, spaces, sourceOwners };
    }

    /** Before anything upstream is read, as for classic charts: promote on each chart in the space that owns it. */
    private async assertCanPromoteSourceComposerCharts(
        account: RegisteredAccount,
        sourceOwners: ReadonlyMap<string, ComposerChartOwner>,
    ): Promise<void> {
        const ability = this.createAuditedAbility(account);
        for (const [composerChartUuid, owner] of sourceOwners) {
            /* eslint-disable no-await-in-loop, no-continue */
            if (owner.type !== 'space') continue;
            const sourceAccess =
                await this.spacePermissionService.resolveAccess(
                    account.user.userUuid,
                    { type: 'space', spaceUuid: owner.spaceUuid },
                );
            if (
                ability.cannot(
                    'promote',
                    subject('SavedChart', {
                        ...sourceAccess,
                        metadata: { composerChartUuid },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    "Failed to promote dashboard: this dashboard uses a chart which you don't have access to edit in the origin project.",
                );
            }
            /* eslint-enable no-await-in-loop, no-continue */
        }
    }

    /**
     * Charts a space owns land in the upstream space matching their space's path:
     * checks promote on the source space and the write upstream, and returns the spaces to create.
     */
    private async getReferencedComposerChartSpaceChanges(
        account: RegisteredAccount,
        upstreamProjectUuid: UUID,
        changes: NonNullable<PromotionChanges['composerCharts']>,
        sourceOwners: ReadonlyMap<string, ComposerChartOwner>,
    ): Promise<PromotionChanges['spaces']> {
        const ability = this.createAuditedAbility(account);
        const organizationUuid = account.organization.organizationUuid!;
        let spaceChanges: PromotionChanges['spaces'] = [];
        for (const { action, data } of changes) {
            /* eslint-disable no-await-in-loop, no-continue */
            const owner = sourceOwners.get(data.oldUuid);
            if (owner?.type !== 'space') continue;
            // As classic charts: the space matching the source path is checked, and an updated match moves there
            const { spaceChanges: pathChanges } =
                await this.getUpstreamSpaceChanges(
                    owner.spaceUuid,
                    upstreamProjectUuid,
                );
            for (const change of pathChanges) {
                if (change.action === PromotionAction.CREATE) {
                    PromoteService.checkPromoteSpacePermissions(
                        ability,
                        organizationUuid,
                        {
                            projectUuid: upstreamProjectUuid,
                            space: undefined,
                            spaceAccessContext: undefined,
                        },
                    );
                } else if (change.action === PromotionAction.UPDATE) {
                    PromoteService.checkPromoteSpacePermissions(
                        ability,
                        organizationUuid,
                        {
                            projectUuid: upstreamProjectUuid,
                            space: change.data,
                            spaceAccessContext:
                                await this.spacePermissionService.resolveAccess(
                                    account.user.userUuid,
                                    {
                                        type: 'space',
                                        spaceUuid: change.data.uuid,
                                    },
                                ),
                        },
                    );
                }
            }
            const target = pathChanges.find(
                (change) => change.data.path === data.spacePath,
            );
            const existingTarget =
                target && target.action !== PromotionAction.CREATE
                    ? target.data
                    : undefined;
            // Classic's upstream chart check: promote on a match, manage for a new chart, in the space matching the path
            if (action !== PromotionAction.CREATE || existingTarget) {
                const targetAccess = existingTarget
                    ? await this.spacePermissionService.resolveAccess(
                          account.user.userUuid,
                          { type: 'space', spaceUuid: existingTarget.uuid },
                      )
                    : { organizationUuid, projectUuid: upstreamProjectUuid };
                if (
                    ability.cannot(
                        action === PromotionAction.CREATE
                            ? 'manage'
                            : 'promote',
                        subject('SavedChart', {
                            ...targetAccess,
                            metadata: {
                                composerChartUuid: data.uuid,
                                composerChartName: data.name,
                            },
                        }),
                    )
                ) {
                    throw new ForbiddenError(
                        `Failed to promote dashboard: this dashboard uses a chart "${data.name}" which you don't have access to edit in the upstream project.`,
                    );
                }
            }
            // An unchanged match writes nothing; a new space is checked by the caller, in a rehearsal
            if (existingTarget && action !== PromotionAction.NO_CHANGES) {
                await this.getComposerChartService().preflightSpaceWrite(
                    account,
                    upstreamProjectUuid,
                    existingTarget.uuid,
                    action === PromotionAction.CREATE ? null : data.uuid,
                );
            }
            spaceChanges = PromoteService.mergeSpaceChanges(
                spaceChanges,
                pathChanges,
            );
            /* eslint-enable no-await-in-loop, no-continue */
        }
        return spaceChanges;
    }

    async getPromotedDashboard(
        user: SessionUser,
        dashboard: DashboardDAO,
        upstreamProjectUuid: string,
    ): Promise<{
        promotedDashboard: PromotedDashboard;
        upstreamDashboard: UpstreamDashboard;
    }> {
        const promotedSpace = await this.spaceModel.getSpaceSummary(
            dashboard.spaceUuid,
        );

        const promotedSpaceAncestorUuids =
            await this.spaceModel.getSpaceAncestors({
                spaceUuid: dashboard.spaceUuid,
                projectUuid: dashboard.projectUuid,
            });

        const promotedSpaceAncestors =
            promotedSpaceAncestorUuids.length > 0
                ? await this.spaceModel.find({
                      spaceUuids: promotedSpaceAncestorUuids,
                  })
                : [];

        const mappedUpstreamDashboardUuid =
            dashboard.projectUuid === upstreamProjectUuid
                ? null
                : await this.projectModel.getUpstreamDashboardUuidFromPreview(
                      dashboard.projectUuid,
                      dashboard.uuid,
                  );
        const existingUpstreamDashboards = mappedUpstreamDashboardUuid
            ? [
                  await this.dashboardModel.getByIdOrSlug(
                      mappedUpstreamDashboardUuid,
                      {
                          projectUuid: upstreamProjectUuid,
                      },
                  ),
              ]
            : await this.dashboardModel.find({
                  projectUuid: upstreamProjectUuid,
                  slug: dashboard.slug,
              });
        if (existingUpstreamDashboards.length > 1) {
            throw new AlreadyExistsError(
                `There are multiple dashboards with the same identifier ${dashboard.slug}`,
            );
        }

        const upstreamSpaces = await this.spaceModel.find({
            projectUuid: upstreamProjectUuid,
            path: promotedSpace.path,
        });
        if (upstreamSpaces.length > 1) {
            throw new AlreadyExistsError(
                `There are multiple spaces with the same identifier ${promotedSpace.slug}`,
            );
        }

        const promotedCtx = await this.spacePermissionService.resolveAccess(
            user.userUuid,
            { type: 'space', spaceUuid: promotedSpace.uuid },
        );

        const promotedDashboard: PromotedDashboard = {
            dashboard,
            projectUuid: dashboard.projectUuid,
            space: promotedSpace,
            spaces: promotedSpaceAncestors,
            spaceAccessContext: promotedCtx,
        };
        const upstreamSpace =
            upstreamSpaces.length === 1 ? upstreamSpaces[0] : undefined;

        const upstreamCtx = upstreamSpace
            ? await this.spacePermissionService.resolveAccess(user.userUuid, {
                  type: 'space',
                  spaceUuid: upstreamSpace.uuid,
              })
            : undefined;

        const upstreamDashboard: UpstreamDashboard = {
            dashboard:
                existingUpstreamDashboards.length === 1
                    ? existingUpstreamDashboards[0]
                    : undefined,
            projectUuid: upstreamProjectUuid,
            space: upstreamSpace,
            spaceAccessContext: upstreamCtx,
            spaceIsDefaultUserSpacesParent:
                await this.isDefaultUserSpacesParent(upstreamSpace),
        };
        return { promotedDashboard, upstreamDashboard };
    }

    async promoteDashboard(
        account: RegisteredAccount,
        dashboardUuidOrSlug: UuidOrSlug,
        options?: { projectUuid?: UUID },
    ) {
        const user = toSessionUser(account);
        const dashboard = await this.getDashboardToPromote(
            user,
            dashboardUuidOrSlug,
            options?.projectUuid,
        );

        const upstreamProjectUuid = (
            await this.getUpstreamProjectForPromotion(
                dashboard.projectUuid,
                user.organizationUuid,
            )
        )?.projectUuid;
        if (!upstreamProjectUuid)
            throw new NotFoundError(
                "This dashboard's project does not have an upstream project",
            );

        const { promotedDashboard, upstreamDashboard } =
            await this.getPromotedDashboard(
                user,
                dashboard,
                upstreamProjectUuid,
            );

        // We're going to be updating this structure with new UUIDs if we need to create the items (eg: spaces)
        // eslint-disable-next-line prefer-const
        let [promotionChanges, promotedCharts, promotedSqlCharts, sqlChanges] =
            await this.getPromotionDashboardChanges(
                user,
                promotedDashboard,
                upstreamDashboard,
            );

        try {
            const auditedAbility = this.createAuditedAbility(user);
            PromoteService.checkPromoteDashboardPermissions(
                auditedAbility,
                user.organizationUuid!,
                promotedDashboard,
                upstreamDashboard,
            );

            // Check permissions for all chart tiles
            promotedCharts.forEach(({ promotedChart, upstreamChart }) =>
                PromoteService.checkPromoteChartPermissions(
                    auditedAbility,
                    user.organizationUuid!,
                    promotedChart,
                    upstreamChart,
                    promotedDashboard,
                ),
            );
            promotedSqlCharts.forEach(
                ({ promotedSqlChart, upstreamSqlChart }) =>
                    PromoteService.checkPromoteSqlChartPermissions(
                        auditedAbility,
                        user.organizationUuid!,
                        promotedSqlChart,
                        upstreamSqlChart,
                        promotedDashboard,
                    ),
            );

            const { composerCharts, spaces, sourceOwners } =
                await this.getAuthorizedComposerChartChanges(
                    account,
                    dashboard,
                    upstreamDashboard,
                    promotionChanges,
                );
            promotionChanges = {
                ...promotionChanges,
                spaces: PromoteService.mergeSpaceChanges(
                    promotionChanges.spaces,
                    spaces,
                ),
                composerCharts,
            };

            const sqlChartBindings = await this.getPromotedSqlChartBindings(
                dashboard.projectUuid,
                upstreamProjectUuid,
                promotedSqlCharts.map(
                    ({ promotedSqlChart }) => promotedSqlChart.chart,
                ),
            );

            // at this point, all permisions checks are done, so we can safely promote the dashboard and charts.
            // And return the list of dashboards and charts with the new space
            promotionChanges = await this.upsertSpaces(
                user,
                dashboard.projectUuid,
                promotionChanges,
            );

            // We first create the dashboard if needed, with empty tiles
            // Because we need the dashboardUuid to update the charts within the dashboard
            promotionChanges = await this.getOrCreateDashboard(
                user,
                promotionChanges,
            );

            // Promote embedded data apps and chart types, remapping tiles and
            // chart viz bindings. Must run before upsertCharts persists chart
            // configs and before updateDashboard persists tiles (the tile FK
            // needs the upstream apps row).
            promotionChanges = await this.upsertDataApps(
                user,
                promotionChanges,
                dashboard.projectUuid,
            );

            // Update or create charts
            // and return the list of dashboard.tiles updates with the new chart uuids
            promotionChanges = await this.upsertCharts(
                user,
                promotionChanges,
                promotionChanges.dashboards[0].data.uuid,
            );

            promotionChanges = await this.upsertSqlCharts(
                user,
                promotionChanges,
                sqlChanges,
                sqlChartBindings,
            );

            promotionChanges = await upsertComposerCharts(
                this.composerChartModel,
                this.getComposerChartService(),
                account,
                promotionChanges,
                sourceOwners,
            );

            promotionChanges = await this.updateDashboard(
                user,
                promotionChanges,
            );

            // Delete orphaned charts in dashboard if it already existed
            if (upstreamDashboard.dashboard) {
                const orphanedCharts =
                    await this.dashboardModel.getOrphanedCharts(
                        upstreamDashboard.dashboard.uuid,
                    );
                await Promise.all(
                    orphanedCharts.map((chart) =>
                        this.savedChartModel.permanentDelete(chart.uuid),
                    ),
                );
                await this.composerChartModel.deleteOrphans(
                    upstreamDashboard.dashboard.uuid,
                    new Set(),
                );
            }

            await this.trackAnalytics(
                user,
                'promote.executed',
                promotedDashboard,
                upstreamDashboard,
            );
            return promotionChanges.dashboards[0].data;
        } catch (e) {
            Logger.error(`Unable to promote dashboard`, e);
            await this.trackAnalytics(
                user,
                'promote.error',
                promotedDashboard,
                upstreamDashboard,
                getErrorMessage(e),
            );
            throw e;
        }
    }

    /** Read-only preview of promoting a Document to its upstream project. */
    async getPromoteDocumentDiff(
        account: RegisteredAccount,
        projectUuid: string,
        documentUuid: UUID,
    ): Promise<PromotionChanges> {
        const { source, upstream, upstreamProjectUuid, spaceChanges } =
            await this.getDocumentPromotion(account, projectUuid, documentUuid);
        const { bindings, missingAppUuids } = await this.getDataAppVizBindings(
            projectUuid,
            upstreamProjectUuid,
            source.version.content,
        );
        const dataAppChanges =
            missingAppUuids.length > 0
                ? await this.getRequiredAppGenerateService().getDataAppPromoteChanges(
                      toSessionUser(account),
                      projectUuid,
                      missingAppUuids,
                  )
                : [];
        const isUnchanged =
            upstream !== null &&
            upstream.spaceUuid ===
                PromoteService.getSpaceByPath(spaceChanges, source.spacePath)
                    .uuid &&
            upstream.name === source.name &&
            upstream.description === source.description &&
            isEqual(
                bindDataAppVizs(upstream.version.content, new Map()),
                bindDataAppVizs(source.version.content, bindings),
            );
        const getAction = () => {
            if (upstream === null) {
                return PromotionAction.CREATE;
            }
            return isUnchanged
                ? PromotionAction.NO_CHANGES
                : PromotionAction.UPDATE;
        };
        return {
            spaces: PromoteService.sortSpaceChanges(spaceChanges),
            dashboards: [],
            charts: [],
            dataApps: dataAppChanges.map(({ uuid, name, action }) => ({
                action:
                    action === 'create'
                        ? PromotionAction.CREATE
                        : PromotionAction.UPDATE,
                data: { uuid, name },
            })),
            documents: [
                {
                    action: getAction(),
                    data: {
                        uuid: upstream?.documentUuid ?? source.documentUuid,
                        name: source.name,
                    },
                },
            ],
        };
    }

    /**
     * Upstream writes go through DocumentService, which enforces the flag,
     * permissions and chart validation. Unchanged parts are skipped, so a
     * retried promotion writes nothing new.
     */
    async promoteDocument(
        account: RegisteredAccount,
        projectUuid: string,
        documentUuid: UUID,
    ): Promise<Document> {
        const documentService = this.getDocumentService();
        const { source, upstream, upstreamProjectUuid } =
            await this.getDocumentPromotion(account, projectUuid, documentUuid);
        const user = toSessionUser(account);
        const { bindings, missingAppUuids } = await this.getDataAppVizBindings(
            projectUuid,
            upstreamProjectUuid,
            source.version.content,
        );
        const promotedBindings = await this.promoteDataAppVizs(
            user,
            projectUuid,
            missingAppUuids,
        );
        const content = await this.promoteLinkedCharts(
            user,
            projectUuid,
            bindDataAppVizs(
                source.version.content,
                new Map([...bindings, ...promotedBindings]),
            ),
        );
        const spaceUuid = await this.getOrCreateUpstreamSpace(
            user,
            source.spaceUuid,
            upstreamProjectUuid,
        );
        const change = { source: 'promotion' as const };

        if (upstream === null) {
            return documentService.create(
                account,
                upstreamProjectUuid,
                {
                    name: source.name,
                    slug: source.slug,
                    description: source.description,
                    spaceUuid,
                    schemaVersion: source.version.schemaVersion,
                    content,
                },
                change,
            );
        }
        // Content first: it is the write most likely to be rejected upstream.
        if (
            !isEqual(
                content,
                bindDataAppVizs(upstream.version.content, new Map()),
            )
        ) {
            await documentService.updateContent(
                account,
                upstreamProjectUuid,
                upstream.documentUuid,
                { baseVersionUuid: upstream.version.versionUuid, content },
                { change },
            );
        }
        if (
            source.name !== upstream.name ||
            source.description !== upstream.description
        ) {
            await documentService.updateMetadata(
                account,
                upstreamProjectUuid,
                upstream.documentUuid,
                { name: source.name, description: source.description },
                { change },
            );
        }
        if (upstream.spaceUuid !== spaceUuid) {
            await documentService.moveToSpace(
                account,
                {
                    projectUuid: upstreamProjectUuid,
                    itemUuid: upstream.documentUuid,
                    targetSpaceUuid: spaceUuid,
                },
                { change },
            );
        }
        return documentService.get(
            account,
            upstreamProjectUuid,
            upstream.documentUuid,
        );
    }

    /**
     * Promote the saved charts a Document links to, as a dashboard promotes
     * its charts, and point the links at the upstream copies.
     */
    private async promoteLinkedCharts(
        user: SessionUser,
        projectUuid: string,
        content: DocumentContent,
    ): Promise<DocumentContent> {
        const links = getDocumentSavedChartLinks(content);
        const promote = async (
            kind: DocumentSavedChartKind,
            uuid: string,
        ): Promise<string> =>
            kind === 'chart'
                ? (await this.promoteChart(user, uuid)).uuid
                : (await this.promoteSqlChart(user, projectUuid, uuid))
                      .savedSqlUuid;
        const upstreamUuids = new Map<string, string>();
        // Sequential: promotions may create the same upstream Spaces
        // eslint-disable-next-line no-restricted-syntax
        for (const { kind, attributes } of links) {
            const key = `${kind}:${attributes.uuid}`;
            if (attributes.uuid && !upstreamUuids.has(key)) {
                // eslint-disable-next-line no-await-in-loop
                upstreamUuids.set(key, await promote(kind, attributes.uuid));
            }
        }
        return mapDocumentSavedChartLinks(content, ({ kind, attributes }) => {
            const upstreamUuid = upstreamUuids.get(
                `${kind}:${attributes.uuid}`,
            );
            return upstreamUuid === undefined
                ? attributes
                : { ...attributes, uuid: upstreamUuid };
        });
    }

    private async getDocumentPromotion(
        account: RegisteredAccount,
        projectUuid: string,
        documentUuid: UUID,
    ) {
        const documentService = this.getDocumentService();
        const document = await documentService.get(
            account,
            projectUuid,
            documentUuid,
        );
        const { spaceUuid } = document;
        if (spaceUuid === null) {
            throw new ParameterError(
                'Move this personal Document to a Space before promoting it',
            );
        }
        const source = { ...document, spaceUuid };
        const upstreamProject = await this.getUpstreamProjectForPromotion(
            projectUuid,
            account.organization.organizationUuid,
        );
        if (!upstreamProject) {
            throw new NotFoundError(
                'This Document does not have an upstream project',
            );
        }
        const { projectUuid: upstreamProjectUuid } = upstreamProject;
        const ability = this.createAuditedAbility(account);
        if (ability.cannot('view', subject('Project', upstreamProject))) {
            throw new NotFoundError('Upstream project not found');
        }

        const [upstream, { path, spaceChanges }] = await Promise.all([
            documentService
                .getBySlug(account, upstreamProjectUuid, source.slug)
                .catch((error: unknown) => {
                    if (error instanceof NotFoundError) {
                        return null;
                    }
                    throw error;
                }),
            this.getUpstreamSpaceChanges(source.spaceUuid, upstreamProjectUuid),
        ]);
        await Promise.all(
            spaceChanges
                .filter(({ action }) => action !== PromotionAction.NO_CHANGES)
                .map(async ({ action, data }) => {
                    const isNew = action === PromotionAction.CREATE;
                    PromoteService.checkPromoteSpacePermissions(
                        ability,
                        source.organizationUuid,
                        {
                            projectUuid: upstreamProjectUuid,
                            space: isNew ? undefined : data,
                            spaceAccessContext: isNew
                                ? undefined
                                : await this.spacePermissionService.resolveAccess(
                                      account.user.userUuid,
                                      { type: 'space', spaceUuid: data.uuid },
                                  ),
                        },
                    );
                }),
        );
        return {
            source: { ...source, spacePath: path },
            upstream,
            upstreamProjectUuid,
            spaceChanges,
        };
    }

    /**
     * Custom chart types linked upstream are reused at their latest renderable
     * version, so promotions don't mint a new chart type version each time.
     */
    private async getDataAppVizBindings(
        sourceProjectUuid: string,
        upstreamProjectUuid: string,
        content: DocumentContent,
    ): Promise<{
        bindings: Map<string, DataAppVizBinding>;
        missingAppUuids: string[];
    }> {
        const appUuids = [
            ...new Set(
                Object.values(content.charts).flatMap(
                    (chart) => getDataAppVizUuid(chart) ?? [],
                ),
            ),
        ];
        const resolved = await Promise.all(
            appUuids.map(async (appUuid) => {
                const sourceApp = await this.appModel.findApp(
                    appUuid,
                    sourceProjectUuid,
                );
                if (!sourceApp) {
                    throw new NotFoundError(
                        `Custom chart type ${appUuid} used by this Document no longer exists`,
                    );
                }
                const upstreamApp = sourceApp.upstream_app_uuid
                    ? await this.appModel.findApp(
                          sourceApp.upstream_app_uuid,
                          upstreamProjectUuid,
                      )
                    : undefined;
                const version = upstreamApp
                    ? await this.appModel.getLatestRenderableDataAppVizVersion(
                          upstreamApp.app_id,
                      )
                    : null;
                return {
                    appUuid,
                    binding:
                        upstreamApp && version
                            ? {
                                  appUuid: upstreamApp.app_id,
                                  version: version.version,
                              }
                            : null,
                };
            }),
        );
        return {
            bindings: new Map(
                resolved.flatMap(({ appUuid, binding }) =>
                    binding ? [[appUuid, binding]] : [],
                ),
            ),
            missingAppUuids: resolved
                .filter(({ binding }) => binding === null)
                .map(({ appUuid }) => appUuid),
        };
    }

    private getRequiredAppGenerateService(): AppGenerateService {
        const appGenerateService = this.getAppGenerateService?.();
        if (!appGenerateService) {
            throw new ParameterError(
                'Custom chart types are not available in this instance',
            );
        }
        return appGenerateService;
    }

    private async promoteDataAppVizs(
        user: SessionUser,
        sourceProjectUuid: string,
        appUuids: string[],
    ): Promise<Map<string, DataAppVizBinding>> {
        if (appUuids.length === 0) {
            return new Map();
        }
        const promoted =
            await this.getRequiredAppGenerateService().promoteAppsForDashboard(
                user,
                sourceProjectUuid,
                appUuids,
            );
        // Chart types deleted meanwhile are skipped; their charts would dangle.
        if (promoted.length !== appUuids.length) {
            throw new ConflictError(
                'A custom chart type used by this Document was deleted. Reload the Document and promote again.',
            );
        }
        return new Map(
            promoted.map(
                ({ sourceAppUuid, upstreamAppUuid, upstreamAppVersion }) => [
                    sourceAppUuid,
                    { appUuid: upstreamAppUuid, version: upstreamAppVersion },
                ],
            ),
        );
    }
}
