import { subject, type Ability } from '@casl/ability';
import {
    addDashboardFiltersToMetricQuery,
    AndFilterGroup,
    AnonymousAccount,
    ApiExecuteAsyncDashboardChartQueryResults,
    ApiExecuteAsyncDashboardSqlChartQueryResults,
    ApiSqlChart,
    assertUnreachable,
    CalculateSubtotalsFromQuery,
    CalculateTotalFromQuery,
    ChartType,
    CommercialFeatureFlags,
    CreateEmbedJwt,
    CreateEmbedRequestBody,
    CustomDimension,
    DashboardAvailableFilters,
    DashboardDAO,
    DashboardFilters,
    DATA_APP_VIZ_TEMPLATE,
    DateGranularity,
    DateZoom,
    DecodedEmbed,
    DEFAULT_DATA_APP_VIZ_LIST_SORT,
    Embed,
    EmbedActorAccess,
    EmbedContent,
    EmbedDashboard,
    EmbedJwtContentAiAgent,
    EmbedUrl,
    ExecuteAsyncDashboardChartRequestParams,
    Explore,
    ExploreError,
    ExportContentPayload,
    FeatureFlags,
    FieldValueSearchResult,
    FilterableDimension,
    ForbiddenError,
    formatRawRows,
    formatRows,
    getAvailableCustomDimensionFilters,
    getColumnTimezone,
    getDashboardFilterableFieldKey,
    getDashboardFiltersForExplore,
    getDashboardFiltersForTile,
    getDashboardTileSources,
    getDimensionMapFromTables,
    getEmbedExcludedParameterKeys,
    getEmbedParameterValues,
    getEmbedThreadOwnerIdentifier,
    getEmbedWriteSpaceUuids,
    getFilterInteractivityValue,
    getHiddenFilterableFieldIds,
    getItemId,
    hasAiAgentAccessToSpace,
    InteractivityOptions,
    IntrinsicUserAttributes,
    isAiAgentContent,
    isChartContent,
    isDashboardChartTileType,
    isDashboardContent,
    isDashboardSlugContent,
    isDashboardSqlChartTile,
    isEmbedReadOnlyAiAgentToken,
    isExploreError,
    isExternalFetchComposerChartContext,
    isExternalFetchDocumentContext,
    isFilterInteractivityEnabled,
    isTimestampConversionEnabled,
    limitEmbedActor,
    MetricQuery,
    NotFoundError,
    NotSupportedError,
    ParameterError,
    ProjectType,
    QueryExecutionContext,
    resolveQueryTimezone,
    RunQueryTags,
    SavedChartsInfoForDashboardAvailableFilters,
    SchedulerFormat,
    SessionAccount,
    SortField,
    UpdateEmbed,
    UserAccessControls,
    UserAttributeValueMap,
    type DataAppViz,
    type DataAppVizListSort,
    type DataAppVizRenderMetadata,
    type ExternalFetchRequest,
    type KnexPaginateArgs,
    type KnexPaginatedData,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type SavedChartDAO,
    type SessionUser,
} from '@lightdash/common';
import { isArray, uniqBy } from 'es-toolkit/compat';
import { nanoid as nanoidGenerator } from 'nanoid';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { fromJwt, getEmbedActorChartSpaceUuids } from '../../../auth/account';
import {
    decodeLightdashJwt,
    encodeLightdashJwt,
} from '../../../auth/lightdashJwt';
import { LightdashConfig } from '../../../config/parseConfig';
import { CaslAuditWrapper } from '../../../logging/caslAuditWrapper';
import { AppModel } from '../../../models/AppModel';
import { DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import { FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import { OrganizationModel } from '../../../models/OrganizationModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../../models/SavedChartModel';
import { SavedSqlModel } from '../../../models/SavedSqlModel';
import { SpaceModel } from '../../../models/SpaceModel';
import { UserAttributesModel } from '../../../models/UserAttributesModel';
import { UserModel } from '../../../models/UserModel';
import { mintPreviewToken } from '../../../routers/appPreviewToken';
import { AsyncQueryService } from '../../../services/AsyncQueryService/AsyncQueryService';
import { BaseService } from '../../../services/BaseService';
import { PermissionsService } from '../../../services/PermissionsService/PermissionsService';
import {
    getSourcesByTile,
    limitTileSourcesToVisible,
} from '../../../services/ProjectService/joinKeySuggestions';
import {
    getAvailableParameterDefinitions,
    getDashboardParametersValuesMap,
    getDashboardTileParameterLayer,
    getEnabledParameterControls,
} from '../../../services/ProjectService/parameters';
import {
    assertWarehouseExplore,
    ProjectService,
} from '../../../services/ProjectService/ProjectService';
import { SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import {
    auditAndFilterExplore,
    auditMetricQueryAttributeAccess,
} from '../../../services/UserAttributesService/userAttributeAudit';
import { withVersionAgentIdentity } from '../../../services/VersionAgentIdentity';
import { connectionContextFromUser } from '../../../services/WarehouseClientFactory/ConnectionContext';
import { WarehouseClientFactory } from '../../../services/WarehouseClientFactory/WarehouseClientFactory';
import { wrapSentryTransaction } from '../../../utils';
import {
    redactExploreSql,
    redactFieldSql,
    redactItemsMapSql,
} from '../../../utils/embedCompiledSql';
import { getEffectiveEmbedDashboardFilters } from '../../../utils/embedDashboardFilters';
import { EncryptionUtil } from '../../../utils/EncryptionUtil/EncryptionUtil';
import { QueryComposer } from '../../../utils/QueryBuilder/QueryComposer';
import { getResultEntitlementFingerprint } from '../../../utils/queryResultProducer';
import { SubtotalsCalculator } from '../../../utils/SubtotalsCalculator';
import { EmbedDashboardViewed, EmbedQueryViewed } from '../../analytics';
import { AiAgentModel } from '../../models/AiAgentModel';
import { EmbedModel } from '../../models/EmbedModel';
import { ExternalConnectionModel } from '../../models/ExternalConnectionModel';
import { getBundleServableChecker } from '../AppGenerateService/appBundleStorage';
import { mapDataAppViz } from '../AppGenerateService/dataAppViz';
import {
    assertDataAppVizPreviewVersionAllowed,
    getDataAppVizVersionPin,
    resolveDataAppVisualizationForRender,
    resolveDataAppVizRenderMetadata,
    resolveRenderableDataAppVizVersion,
} from '../AppGenerateService/dataAppVizRender';

const escapeEmbedJwtUserAttributeValue = (value: string): string =>
    value.replaceAll("'", "''");

type Dependencies = {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    encryptionUtil: EncryptionUtil;
    embedModel: EmbedModel;
    appModel: AppModel;
    dashboardModel: DashboardModel;
    savedChartModel: SavedChartModel;
    savedSqlModel: SavedSqlModel;
    spaceModel: SpaceModel;
    projectModel: ProjectModel;
    userAttributesModel: UserAttributesModel;
    userModel: UserModel;
    projectService: ProjectService;
    spacePermissionService: SpacePermissionService;
    asyncQueryService: AsyncQueryService;
    permissionsService: PermissionsService;
    featureFlagModel: FeatureFlagModel;
    organizationModel: OrganizationModel;
    externalConnectionModel: ExternalConnectionModel;
    aiAgentModel: AiAgentModel;
};

export class EmbedService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly encryptionUtil: EncryptionUtil;

    private readonly embedModel: EmbedModel;

    private readonly appModel: AppModel;

    private readonly dashboardModel: DashboardModel;

    private readonly savedChartModel: SavedChartModel;

    private readonly savedSqlModel: SavedSqlModel;

    private readonly spaceModel: SpaceModel;

    private readonly projectModel: ProjectModel;

    private readonly userAttributesModel: UserAttributesModel;

    private readonly userModel: UserModel;

    private readonly projectService: ProjectService;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly featureFlagModel: FeatureFlagModel;

    private readonly organizationModel: OrganizationModel;

    private readonly externalConnectionModel: ExternalConnectionModel;

    private readonly aiAgentModel: AiAgentModel;

    private readonly asyncQueryService: AsyncQueryService;

    private readonly permissionsService: PermissionsService;

    constructor(dependencies: Dependencies) {
        super();
        this.asyncQueryService = dependencies.asyncQueryService;
        this.permissionsService = dependencies.permissionsService;
        this.analytics = dependencies.analytics;
        this.embedModel = dependencies.embedModel;
        this.appModel = dependencies.appModel;
        this.dashboardModel = dependencies.dashboardModel;
        this.savedChartModel = dependencies.savedChartModel;
        this.savedSqlModel = dependencies.savedSqlModel;
        this.spaceModel = dependencies.spaceModel;
        this.projectModel = dependencies.projectModel;
        this.lightdashConfig = dependencies.lightdashConfig;
        this.encryptionUtil = dependencies.encryptionUtil;
        this.userAttributesModel = dependencies.userAttributesModel;
        this.userModel = dependencies.userModel;
        this.projectService = dependencies.projectService;
        this.spacePermissionService = dependencies.spacePermissionService;
        this.featureFlagModel = dependencies.featureFlagModel;
        this.organizationModel = dependencies.organizationModel;
        this.externalConnectionModel = dependencies.externalConnectionModel;
        this.aiAgentModel = dependencies.aiAgentModel;
    }

    async getEmbedUrl(
        account: SessionAccount,
        projectUuid: string,
        { expiresIn, ...jwtData }: CreateEmbedJwt,
    ): Promise<EmbedUrl> {
        const auditedAbility = this.createAuditedAbility(account);
        const { user } = account;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        await this.isFeatureEnabled({
            userUuid: user.userUuid,
            organizationUuid,
        });
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const { encodedSecret } = await this.embedModel.get(projectUuid);
        const jwtToken = encodeLightdashJwt(
            jwtData,
            encodedSecret,
            expiresIn || '1h',
        );

        // Generate different URL paths based on content type
        let urlPath: string;
        if (jwtData.content.type === 'chart') {
            urlPath = `/embed/${projectUuid}/chart/${jwtData.content.contentId}#${jwtToken}`;
        } else if (jwtData.content.type === 'dataApp') {
            urlPath = `/embed/${projectUuid}/app/${jwtData.content.appUuid}#${jwtToken}`;
        } else if (jwtData.content.type === 'aiAgent') {
            urlPath = `/embed/${projectUuid}/ai-agents/${jwtData.content.agentUuid}/threads#${jwtToken}`;
        } else if (jwtData.content.type === 'metricsCatalog') {
            urlPath = `/embed/${projectUuid}/metrics#${jwtToken}`;
        } else {
            urlPath = `/embed/${projectUuid}#${jwtToken}`;
        }

        const url = new URL(urlPath, this.lightdashConfig.siteUrl);
        return {
            url: url.href,
        };
    }

    async getConfig(
        account: SessionAccount,
        projectUuid: string,
    ): Promise<DecodedEmbed> {
        const auditedAbility = this.createAuditedAbility(account);
        const { user } = account;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        await this.isFeatureEnabled({
            userUuid: user.userUuid,
            organizationUuid,
        });
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const config = await this.embedModel.get(projectUuid);
        return {
            ...config,
            encodedSecret: undefined,
            secret: this.encryptionUtil.decrypt(
                Buffer.from(config.encodedSecret),
            ),
        };
    }

    async createConfig(
        account: SessionAccount,
        projectUuid: string,
        data: CreateEmbedRequestBody,
    ): Promise<DecodedEmbed> {
        const auditedAbility = this.createAuditedAbility(account);
        const { user } = account;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        await this.isFeatureEnabled({
            userUuid: user.userUuid,
            organizationUuid,
        });
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const secret = nanoidGenerator(32);
        const encodedSecret = this.encryptionUtil.encrypt(secret);
        await this.embedModel.save(
            projectUuid,
            encodedSecret,
            user.userUuid,
            data.dashboardUuids,
            this.lightdashConfig.embedding.allowAll.dashboards,
            data.chartUuids,
            this.lightdashConfig.embedding.allowAll.charts,
            data.appUuids,
            this.lightdashConfig.embedding.allowAll.apps,
        );

        return this.getConfig(account, projectUuid);
    }

    /** @deprecated Superseded by updateConfig (PATCH /api/v1/embed/{projectUuid}/config). */
    async updateDashboards(
        account: SessionAccount,
        projectUuid: string,
        {
            dashboardUuids,
            allowAllDashboards,
        }: Pick<UpdateEmbed, 'dashboardUuids' | 'allowAllDashboards'>,
    ) {
        const auditedAbility = this.createAuditedAbility(account);
        const { user } = account;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        await this.isFeatureEnabled({
            userUuid: user.userUuid,
            organizationUuid,
        });
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        await this.embedModel.updateDashboards(projectUuid, {
            dashboardUuids,
            allowAllDashboards,
        });
    }

    async updateConfig(
        account: SessionAccount,
        projectUuid: string,
        {
            dashboardUuids,
            allowAllDashboards,
            chartUuids,
            allowAllCharts,
            allowAllApps,
            appUuids,
        }: UpdateEmbed,
    ) {
        const auditedAbility = this.createAuditedAbility(account);
        const { user } = account;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        await this.isFeatureEnabled({
            userUuid: user.userUuid,
            organizationUuid,
        });

        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.embedModel.updateConfig(projectUuid, {
            dashboardUuids,
            allowAllDashboards,
            chartUuids,
            allowAllCharts,
            allowAllApps,
            appUuids,
        });
    }

    // eslint-disable-next-line class-methods-use-this
    checkDashboardPermissions(
        embed: Pick<Embed, 'dashboardUuids' | 'allowAllDashboards'>,
        dashboardUuid: string,
    ) {
        if (
            !embed.allowAllDashboards &&
            !embed.dashboardUuids.includes(dashboardUuid)
        ) {
            throw new ForbiddenError(
                `Dashboard ${dashboardUuid} is not embedded`,
            );
        }
    }

    private async isFeatureEnabled(user: {
        userUuid: string;
        organizationUuid: string;
    }) {
        const isEnabled = await this.featureFlagModel.get({
            user,
            featureFlagId: CommercialFeatureFlags.Embedding,
        });

        if (!isEnabled.enabled) throw new ForbiddenError('Feature not enabled');
    }

    /**
     * Meant to be used for {@link jwtAuthMiddleware} to extract the dashboard UUID from the JWT content.
     */
    async getDashboardUuidFromJwt(
        decodedToken: CreateEmbedJwt,
        projectUuid: string,
    ) {
        if (isDashboardSlugContent(decodedToken.content)) {
            const dashboard = (
                await this.dashboardModel.find({
                    projectUuid,
                    slug: decodedToken.content.dashboardSlug,
                })
            )[0];

            if (!dashboard) {
                throw new NotFoundError(
                    `Dashboard ${decodedToken.content.dashboardSlug} not found`,
                );
            }

            return dashboard.uuid;
        }

        if (isDashboardContent(decodedToken.content)) {
            return decodedToken.content.dashboardUuid;
        }

        throw new ParameterError('JWT content is not of type dashboard');
    }

    /**
     * Meant to be used for {@link jwtAuthMiddleware} to extract the chart UUID from the JWT content.
     */
    async getChartFromJwt(decodedToken: CreateEmbedJwt, projectUuid: string) {
        if (!isChartContent(decodedToken.content)) {
            throw new ParameterError('JWT content is not of type chart');
        }

        const { contentId } = decodedToken.content;

        if (!contentId) {
            throw new ParameterError(
                'JWT content of type chart requires a `contentId` with the saved chart uuid or slug.',
            );
        }

        const chart = await this.savedChartModel.get(contentId);

        if (chart.projectUuid !== projectUuid) {
            throw new NotFoundError(
                `Chart ${contentId} not found in project ${projectUuid}`,
            );
        }

        return chart;
    }

    /** Saved charts linked by the latest ready version of a project's app. */
    private async getDataAppLinkedChartUuids(
        appUuid: string,
        projectUuid: string,
    ): Promise<string[]> {
        const app = await this.appModel.findApp(appUuid, projectUuid);
        if (!app) return [];
        const latest = await this.appModel.getLatestReadyVersion(appUuid);
        const references = latest?.consumer_data_references?.references ?? [];
        return [
            ...new Set(
                references.flatMap((reference) =>
                    reference.kind === 'savedChart' &&
                    reference.chartUuid !== null
                        ? [reference.chartUuid]
                        : [],
                ),
            ),
        ];
    }

    /**
     * Extract content (dashboard, chart, or data app) from the JWT based on
     * its content type.
     */
    async getContentUuidFromJwt(
        decodedToken: CreateEmbedJwt,
        projectUuid: string,
    ): Promise<EmbedContent> {
        if (decodedToken.content.type === 'dashboard') {
            const dashboardUuid = await this.getDashboardUuidFromJwt(
                decodedToken,
                projectUuid,
            );
            return {
                dashboardUuid,
                type: 'dashboard',
                chartUuids: [],
                explores: [],
            };
        }

        if (decodedToken.content.type === 'chart') {
            const chart = await this.getChartFromJwt(decodedToken, projectUuid);
            return {
                dashboardUuid: undefined,
                chartUuids: [chart.uuid],
                type: 'chart',
                explores: [chart.tableName],
            };
        }

        if (decodedToken.content.type === 'dataApp') {
            // Standalone data app embed: the JWT names the app directly and
            // self-authorizes it. The app's existence + project + ready version
            // are validated downstream in getEmbedAppPreviewToken (which has the
            // app model); here we carry the appUuid and its linked charts.
            return {
                appUuid: decodedToken.content.appUuid,
                dashboardUuid: undefined,
                chartUuids: await this.getDataAppLinkedChartUuids(
                    decodedToken.content.appUuid,
                    projectUuid,
                ),
                type: 'dataApp',
                explores: [],
            };
        }

        if (isAiAgentContent(decodedToken.content)) {
            return {
                dashboardUuid: undefined,
                chartUuids: [],
                type: 'aiAgent',
                explores: [],
                agentUuid: decodedToken.content.agentUuid,
            };
        }

        if (decodedToken.content.type === 'metricsCatalog') {
            return {
                dashboardUuid: undefined,
                chartUuids: [],
                type: 'metricsCatalog',
                explores: [],
            };
        }

        if (decodedToken.content.type === 'apiAccess') {
            return {
                dashboardUuid: undefined,
                chartUuids: [],
                type: 'apiAccess',
                explores: [],
            };
        }

        throw new ParameterError(
            `Unknown content type: ${
                (decodedToken.content as { type: string }).type
            }`,
        );
    }

    async getDashboard(
        projectUuid: string,
        account: AnonymousAccount,
        {
            paletteUuid,
            checkPermissions = true,
        }: {
            paletteUuid?: string;
            checkPermissions?: boolean;
        } = {},
    ): Promise<EmbedDashboard> {
        const { data: decodedToken, source: embedToken } =
            account.authentication;
        const { dashboardUuids, allowAllDashboards, user } = account.embed;
        const { dashboardUuid } = account.access.content;

        if (decodedToken.content.type !== 'dashboard') {
            throw new ForbiddenError('Not authorized for dashboard content');
        }

        if (!dashboardUuid) {
            throw new ParameterError('Dashboard ID is required');
        }

        if (checkPermissions)
            this.checkDashboardPermissions(
                {
                    dashboardUuids,
                    allowAllDashboards,
                },
                dashboardUuid,
            );

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );

        await this.isFeatureEnabled({
            userUuid: user?.userUuid ?? account.user.id,
            organizationUuid: dashboard.organizationUuid,
        });

        const externalId = account.user.id;

        if (!isDashboardContent(decodedToken.content)) {
            throw new ParameterError('JWT content is not of type dashboard');
        }
        const { isPreview, stickyHeader } = decodedToken.content;
        const useJwtPermissions =
            decodedToken.writeActions?.permissionsMode !== 'roles';
        const ability = this.createAuditedAbility(account);
        const embedTarget = {
            organizationUuid: dashboard.organizationUuid,
            projectUuid,
        };
        const canExportCsv =
            ability.can(
                'view',
                subject('EmbedCsvExport', { ...embedTarget }),
            ) ||
            (useJwtPermissions && decodedToken.content.canExportCsv);
        const canExportDashboardCsv =
            ability.can(
                'view',
                subject('EmbedDashboardCsvExport', { ...embedTarget }),
            ) ||
            (useJwtPermissions && decodedToken.content.canExportDashboardCsv);
        const canExportImages =
            ability.can(
                'view',
                subject('EmbedImageExport', { ...embedTarget }),
            ) ||
            (useJwtPermissions && decodedToken.content.canExportImages);
        const canExportPagePdf =
            ability.can(
                'view',
                subject('EmbedPagePdfExport', { ...embedTarget }),
            ) ||
            (useJwtPermissions && decodedToken.content.canExportPagePdf);
        const canDateZoom =
            ability.can('view', subject('EmbedDateZoom', { ...embedTarget })) ||
            (useJwtPermissions && decodedToken.content.canDateZoom);
        const canExplore =
            ability.can('view', subject('EmbedExplore', { ...embedTarget })) ||
            (useJwtPermissions && decodedToken.content.canExplore);
        const canViewUnderlyingData =
            ability.can(
                'view',
                subject('EmbedUnderlyingData', { ...embedTarget }),
            ) ||
            (useJwtPermissions && decodedToken.content.canViewUnderlyingData);
        const canViewDataApps =
            ability.can('view', subject('EmbedDataApps', { ...embedTarget })) ||
            (useJwtPermissions && decodedToken.content.canViewDataApps);
        // Embed paletteUuid query param overrides everything; otherwise fall back
        // through chart → dashboard → space → project → org via the resolver.
        let selectedPalette: {
            colors: string[];
            darkColors: string[] | null;
        } | null = null;
        if (paletteUuid) {
            const override = await this.organizationModel.findColorPalette(
                dashboard.organizationUuid,
                paletteUuid,
            );
            if (override) {
                selectedPalette = {
                    colors: override.colors,
                    darkColors: override.darkColors,
                };
            }
        } else {
            const resolved = await this.savedChartModel.resolveColorPalette({
                projectUuid: dashboard.projectUuid,
                dashboardUuid: dashboard.uuid,
            });
            selectedPalette = {
                colors: resolved.colors,
                darkColors: resolved.darkColors,
            };
        }

        const explicitExternalId = decodedToken.user?.externalId;
        this.analytics.trackAccount<EmbedDashboardViewed>(
            account,
            {
                event: 'embed_dashboard.viewed',
                properties: {
                    projectId: dashboard.projectUuid,
                    dashboardId: dashboard.uuid,
                    context: isPreview ? 'preview' : 'production',
                    tilesCount: dashboard.tiles.length,
                    chartTilesCount: dashboard.tiles.filter(
                        isDashboardChartTileType,
                    ).length,
                    sqlChartTilesCount: dashboard.tiles.filter(
                        isDashboardSqlChartTile,
                    ).length,
                    canExportCsv,
                    canExportImages,
                    canExportPagePdf: canExportPagePdf ?? true,
                    canDateZoom,
                    stickyHeader,
                    ...(account.access.filtering
                        ? {
                              dashboardFiltersInteractivity: {
                                  ...account.access.filtering,
                                  // when value is boolean, convert it to FilterInteractivityValues so that we can track it consistently
                                  enabled: getFilterInteractivityValue(
                                      account.access.filtering.enabled,
                                  ),
                              },
                          }
                        : {}),
                },
            },
            {
                contentId: dashboard.uuid,
                contentType: 'dashboard',
                contentName: dashboard.name,
                projectName: dashboard.projectName ?? null,
                spaceId: dashboard.spaceUuid,
                spaceName: dashboard.spaceName,
                createdAt: dashboard.createdAt?.toISOString() ?? null,
                isVerified: !!dashboard.verification,
                context:
                    isPreview || dashboard.projectType === ProjectType.PREVIEW
                        ? 'preview'
                        : 'embed',
                actorType: 'embed',
                externalUserId:
                    typeof explicitExternalId === 'string' &&
                    explicitExternalId.trim()
                        ? explicitExternalId
                        : null,
            },
        );
        return {
            ...dashboard,
            inheritsFromOrgOrProject: true,
            access: [],
            dashboardFiltersInteractivity: account.access.filtering,
            parameterInteractivity: account.access.parameters,
            canExportCsv,
            canExportDashboardCsv,
            canExportImages,
            canExportPagePdf: canExportPagePdf ?? true, // enabled by default for backwards compatibility
            canDateZoom,
            canExplore,
            canViewUnderlyingData,
            canViewDataApps,
            stickyHeader,
            selectedPalette,
        };
    }

    async getAvailableFiltersForSavedQueries(
        projectUuid: string,
        account: AnonymousAccount,
        savedChartUuidsAndTileUuids: SavedChartsInfoForDashboardAvailableFilters,
        checkPermissions: boolean = true,
    ): Promise<DashboardAvailableFilters> {
        const { dashboardUuid } = account.access.content;

        if (!dashboardUuid) {
            throw new ParameterError(
                'Dashboard ID is required for this operation',
            );
        }

        const { dashboardUuids, allowAllDashboards } = account.embed;

        if (!isFilterInteractivityEnabled(account.access.filtering)) {
            // If dashboard filters interactivity is not enabled, we return an empty list
            return {
                savedQueryFilters: {},
                allFilterableFields: [],
                allFilterableMetrics: [],
                savedQueryMetricFilters: {},
                defaultTimeDimensions: {},
                hiddenFilterableFieldIds: [],
                sourcesByTile: {},
            };
        }

        let allFilters: {
            uuid: string;
            filters: FilterableDimension[];
        }[] = [];

        const savedQueryUuids = savedChartUuidsAndTileUuids.map(
            ({ savedChartUuid }) => savedChartUuid,
        );

        const savedCharts =
            await this.savedChartModel.getInfoForAvailableFilters(
                savedQueryUuids,
            );

        if (checkPermissions) {
            const actorChartSpaceUuids = getEmbedActorChartSpaceUuids(account);
            const chartsByUuid = new Map(
                savedCharts.map((chart) => [chart.uuid, chart]),
            );
            await Promise.all(
                savedQueryUuids.map(async (chartUuid) => {
                    const chart = chartsByUuid.get(chartUuid);
                    const { embedWriteUser } = account;
                    if (
                        chart &&
                        embedWriteUser &&
                        actorChartSpaceUuids.includes(chart.spaceUuid)
                    ) {
                        const spaceAccessContext =
                            await this.spacePermissionService.resolveAccess(
                                embedWriteUser.userUuid,
                                { type: 'space', spaceUuid: chart.spaceUuid },
                            );
                        const auditedAbility =
                            this.createAuditedAbility(embedWriteUser);

                        if (
                            auditedAbility.cannot(
                                'view',
                                subject('SavedChart', {
                                    organizationUuid: chart.organizationUuid,
                                    projectUuid: chart.projectUuid,
                                    inheritsFromOrgOrProject:
                                        spaceAccessContext.inheritsFromOrgOrProject,
                                    access: spaceAccessContext.access,
                                    metadata: {
                                        savedChartUuid: chart.uuid,
                                        savedChartName: chart.name,
                                    },
                                }),
                            )
                        ) {
                            throw new ForbiddenError();
                        }

                        return;
                    }

                    await this._permissionsGetChartAndResults(
                        { dashboardUuids, allowAllDashboards },
                        projectUuid,
                        chartUuid,
                        dashboardUuid,
                    );
                }),
            );
        }

        const exploreCacheKeys: Record<string, boolean> = {};
        const exploreCache: Record<string, Explore | ExploreError | undefined> =
            {};

        const explorePromises = savedCharts
            .flatMap((chart) => chart.exploreNames)
            .reduce<
                Promise<{
                    key: string;
                    explore: Explore | ExploreError | undefined;
                }>[]
            >((acc, key) => {
                if (exploreCacheKeys[key]) return acc;
                const cachedExplore = this.projectModel
                    .getExploreFromCache(projectUuid, key)
                    // A chart pointing at a deleted/renamed explore must not
                    // fail the whole request; it contributes no filters, same
                    // as the direct-app path (ProjectService.findExplores).
                    .catch((e) => {
                        if (e instanceof NotFoundError) return undefined;
                        throw e;
                    });
                acc.push(cachedExplore.then((explore) => ({ key, explore })));
                exploreCacheKeys[key] = true;
                return acc;
            }, []);

        const [resolvedExplores] = await Promise.all([
            Promise.all(explorePromises),
        ]);

        resolvedExplores.forEach(({ key, explore }) => {
            exploreCache[key] = explore;
        });

        const filtersByExplore = new Map<
            string,
            Promise<FilterableDimension[]>
        >();
        // A merged chart filters on the fields of every query it merges
        const filterPromises = savedCharts.map(async (savedChart) => {
            const filters = await Promise.all(
                savedChart.exploreNames.map((exploreName) => {
                    const explore = exploreCache[exploreName];
                    if (!explore || isExploreError(explore)) return [];
                    const filtersPromise =
                        filtersByExplore.get(exploreName) ??
                        this.projectService.getFilterableDimensionsForExplore(
                            projectUuid,
                            explore,
                        );
                    filtersByExplore.set(exploreName, filtersPromise);
                    return filtersPromise;
                }),
            );

            return {
                uuid: savedChart.uuid,
                filters: uniqBy(filters.flat(), getDashboardFilterableFieldKey),
            };
        });

        allFilters = await Promise.all(filterPromises);

        const allFilterableFields: FilterableDimension[] = [];
        const filterIndexMap: Record<string, number> = {};

        allFilters.forEach((filterSet) => {
            filterSet.filters.forEach((filter) => {
                const fieldId = getDashboardFilterableFieldKey(filter);
                if (!(fieldId in filterIndexMap)) {
                    filterIndexMap[fieldId] = allFilterableFields.length;
                    allFilterableFields.push(filter);
                }
            });
        });

        const savedQueryFilters = savedChartUuidsAndTileUuids.reduce<
            DashboardAvailableFilters['savedQueryFilters']
        >((acc, savedChartUuidAndTileUuid) => {
            const filterResult = allFilters.find(
                (result) =>
                    result.uuid === savedChartUuidAndTileUuid.savedChartUuid,
            );
            if (!filterResult || !filterResult.filters.length) return acc;

            const filterIndexes = filterResult.filters.map(
                (filter) =>
                    filterIndexMap[getDashboardFilterableFieldKey(filter)],
            );
            return {
                ...acc,
                [savedChartUuidAndTileUuid.tileUuid]: filterIndexes,
            };
        }, {});

        const hiddenFieldIds = new Set(
            savedCharts.flatMap((savedChart) =>
                savedChart.exploreNames.flatMap((exploreName) => {
                    const explore = exploreCache[exploreName];
                    return explore && !isExploreError(explore)
                        ? getHiddenFilterableFieldIds(explore)
                        : [];
                }),
            ),
        );
        let hiddenFilterableFieldIds: string[] = [];
        if (hiddenFieldIds.size > 0) {
            const dashboard = await this.dashboardModel.getByIdOrSlug(
                dashboardUuid,
                { projectUuid },
            );
            const savedFilterFieldIds = [
                ...dashboard.filters.dimensions,
                ...dashboard.filters.metrics,
            ].flatMap((rule) => [
                rule.target.fieldId,
                ...Object.values(rule.tileTargets ?? {}).flatMap((target) =>
                    target
                        ? [
                              target.fieldId,
                              ...Object.values(
                                  getDashboardTileSources(target) ?? {},
                              ).flatMap((source) =>
                                  source ? [source.fieldId] : [],
                              ),
                          ]
                        : [],
                ),
            ]);
            hiddenFilterableFieldIds = Array.from(
                new Set(
                    savedFilterFieldIds.filter((fieldId) =>
                        hiddenFieldIds.has(fieldId),
                    ),
                ),
            );
        }

        const shouldRedactSql = this.cannotViewEmbedCompiledSql(
            account,
            projectUuid,
        );
        const exploresByName = Object.fromEntries(
            Object.entries(exploreCache).flatMap(([name, explore]) =>
                explore && !isExploreError(explore)
                    ? [
                          [
                              name,
                              shouldRedactSql
                                  ? redactExploreSql(explore)
                                  : explore,
                          ],
                      ]
                    : [],
            ),
        );
        const filterableFieldsByExplore = Object.fromEntries(
            await Promise.all(
                [...filtersByExplore.entries()].map(
                    async ([name, fields]) => [name, await fields] as const,
                ),
            ),
        );
        // An embed viewer sees no hidden field its saved filters don't already use
        const sourcesByTile = limitTileSourcesToVisible(
            getSourcesByTile({
                tiles: savedChartUuidsAndTileUuids.map(
                    ({ savedChartUuid, tileUuid }) => ({
                        tileUuid,
                        mergeSources:
                            savedCharts.find(
                                ({ uuid }) => uuid === savedChartUuid,
                            )?.mergeSources ?? null,
                        exploresByName,
                        filterableFieldsByExplore,
                    }),
                ),
                filterIndexMap,
            }),
            hiddenFieldIds,
            new Set(hiddenFilterableFieldIds),
        );

        return {
            savedQueryFilters,
            allFilterableFields: shouldRedactSql
                ? allFilterableFields.map(redactFieldSql)
                : allFilterableFields,
            allFilterableMetrics: [],
            savedQueryMetricFilters: {},
            defaultTimeDimensions: {},
            sourcesByTile,
            ...getAvailableCustomDimensionFilters(
                savedChartUuidsAndTileUuids.map(
                    ({ savedChartUuid, tileUuid }) => ({
                        tileUuid,
                        customDimensions:
                            savedCharts.find(
                                ({ uuid }) => uuid === savedChartUuid,
                            )?.customSqlDimensions ?? [],
                    }),
                ),
                shouldRedactSql,
            ),
            hiddenFilterableFieldIds,
        };
    }

    /**
     * Meant for use in {@link jwtAuthMiddleware} should not be called locally from the class.
     */
    async getEmbedUserAttributes(
        organizationUuid: string,
        embedJwt: CreateEmbedJwt,
    ): Promise<UserAccessControls> {
        const orgUserAttributes = await this.userAttributesModel.find({
            organizationUuid,
        });
        const defaultUserAttributes =
            orgUserAttributes.reduce<UserAttributeValueMap>((acc, curr) => {
                acc[curr.name] = curr.attributeDefaults ?? [];
                return acc;
            }, {});
        const embedTokenUserAttributes = embedJwt.userAttributes
            ? Object.entries(
                  embedJwt.userAttributes,
              ).reduce<UserAttributeValueMap>((acc, [key, value]) => {
                  if (value !== null && value !== undefined) {
                      let sanitizedValue: string[];
                      if (typeof value === 'string') {
                          sanitizedValue = [
                              escapeEmbedJwtUserAttributeValue(value),
                          ];
                      } else if (isArray(value)) {
                          sanitizedValue = (value as unknown[]).map((v) =>
                              escapeEmbedJwtUserAttributeValue(
                                  typeof v === 'string' ? v : JSON.stringify(v),
                              ),
                          );
                      } else {
                          sanitizedValue = [
                              escapeEmbedJwtUserAttributeValue(
                                  JSON.stringify(value),
                              ),
                          ];
                      }
                      acc[key] = sanitizedValue;
                  }
                  return acc;
              }, {})
            : {};

        const userAttributes = {
            ...defaultUserAttributes,
            ...embedTokenUserAttributes,
        };

        const intrinsicUserAttributes: IntrinsicUserAttributes = {
            email: embedJwt.user?.email
                ? escapeEmbedJwtUserAttributeValue(embedJwt.user.email)
                : undefined,
        };

        return { userAttributes, intrinsicUserAttributes };
    }

    private async _permissionsGetChartAndResults(
        embed: Pick<Embed, 'dashboardUuids' | 'allowAllDashboards'>,
        projectUuid: string,
        chartUuid: string,
        dashboardUuid: string,
    ) {
        const { allowAllDashboards, dashboardUuids } = embed;
        if (!allowAllDashboards && !dashboardUuids.includes(dashboardUuid)) {
            throw new ForbiddenError(
                `Dashboard ${dashboardUuid} is not embedded`,
            );
        }

        const chartExists =
            await this.dashboardModel.savedChartExistsInDashboard(
                projectUuid,
                dashboardUuid,
                chartUuid,
            );
        if (!chartExists) {
            throw new ForbiddenError(
                `This chart does not belong to dashboard ${dashboardUuid}`,
            );
        }
    }

    // eslint-disable-next-line class-methods-use-this
    private getAccessControls(account: AnonymousAccount): UserAccessControls {
        const { userAttributes, intrinsicUserAttributes } =
            account.access.controls ?? {};
        if (!userAttributes || !intrinsicUserAttributes) {
            throw new ForbiddenError(
                'User attributes are required for embed queries',
            );
        }
        return { userAttributes, intrinsicUserAttributes };
    }

    /**
     * Get all available parameter definitions for a project and explore
     * @param projectUuid - The UUID of the project
     * @param explore - The explore to get the parameters for
     * @returns Parameter definitions object
     */
    private async getAvailableParameters(
        projectUuid: string,
        explore: Explore,
    ): Promise<ParameterDefinitions> {
        const projectParameters =
            await this.projectService.projectParametersModel.find(projectUuid);

        return getAvailableParameterDefinitions(projectParameters, explore);
    }

    private async _runEmbedQuery({
        projectUuid,
        metricQuery,
        explore,
        queryTags,
        account,
        timezone,
        dateZoomGranularity,
        combinedParameters,
        useTimezoneAwareDateTrunc,
    }: {
        projectUuid: string;
        metricQuery: MetricQuery;
        explore: Explore;
        queryTags: Omit<
            Required<RunQueryTags>,
            | 'ai_principal'
            | 'agent'
            | 'agent_uuid'
            | 'user_uuid'
            | 'app_uuid'
            | 'chart_uuid'
            | 'dashboard_uuid'
            // Scheduler-attribution tags only apply to scheduler-driven jobs,
            // never to embed/JWT queries, so they're excluded from the
            // required-shape enforced here.
            | 'saved_sql_uuid'
            | 'scheduler_uuid'
            | 'scheduler_name'
            | 'job_id'
        > & {
            embed: 'true';
            external_id: string;
            chart_uuid?: string; // optional because query for filter autocomplete doesn't have chart uuid
            dashboard_uuid?: string; // optional for standalone chart embeds
        };
        account: AnonymousAccount;
        timezone: string;
        dateZoomGranularity?: DateGranularity | string;
        combinedParameters?: ParametersValuesMap;
        useTimezoneAwareDateTrunc: boolean;
    }) {
        const { organizationUuid } = account.organization;
        if (!organizationUuid) {
            throw new ForbiddenError('Embed organization is unavailable');
        }
        assertWarehouseExplore(explore);
        return this.projectService.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'explore', exploreName: explore.name },
                overrides: {
                    snowflakeVirtualWarehouse: explore.warehouse,
                    databricksCompute: explore.databricksCompute,
                },
            },
            connectionContextFromUser(
                {
                    userUuid: account.user.id,
                    isRegisteredUser: false,
                    isServiceAccount: false,
                },
                {
                    organizationUuid,
                    queryContext: QueryExecutionContext.EMBED,
                },
            ),
            async ({
                warehouseClient,
                warehouseCredentials,
                warehouseConnectionUuid,
                aiPlan,
            }) => {
                const { userAttributes, intrinsicUserAttributes } =
                    this.getAccessControls(account);

                // Filter the explore access and fields based on the user attributes
                const filteredExplore = auditAndFilterExplore({
                    account,
                    projectUuid,
                    explore,
                    userAttributes,
                });
                auditMetricQueryAttributeAccess({
                    account,
                    projectUuid,
                    explore: filteredExplore,
                    metricQuery,
                });

                const availableParameterDefinitions =
                    await this.getAvailableParameters(
                        projectUuid,
                        filteredExplore,
                    );

                const compiledQuery = new QueryComposer(
                    { metricQuery },
                    {
                        explore: filteredExplore,
                        warehouseSqlBuilder: warehouseClient,
                        intrinsicUserAttributes,
                        userAttributes,
                        timezone,
                        dateZoom: dateZoomGranularity
                            ? {
                                  granularity: dateZoomGranularity,
                              }
                            : undefined,
                        parameters: combinedParameters,
                        availableParameterDefinitions,
                        useTimezoneAwareDateTrunc,
                        columnTimezone: getColumnTimezone(
                            warehouseClient.credentials,
                        ),
                        convertTimestampsToUtc: isTimestampConversionEnabled(
                            warehouseClient.credentials,
                        ),
                        dataTimezone: warehouseClient.credentials.dataTimezone,
                    },
                ).compile();

                const results =
                    await this.projectService.getResultsFromCacheOrWarehouse({
                        projectUuid,
                        userUuid: null,
                        user: {
                            userUuid: account.user.id,
                            organizationUuid:
                                account.organization.organizationUuid,
                            organizationName: account.organization.name,
                        },
                        context: QueryExecutionContext.EMBED,
                        warehouseClient,
                        resultProducer:
                            WarehouseClientFactory.getResultProducer(
                                {
                                    warehouseCredentials,
                                    warehouseConnectionUuid,
                                    aiPlan: aiPlan ?? null,
                                },
                                account.user.id,
                                null,
                                getResultEntitlementFingerprint(
                                    {
                                        userAttributes,
                                        intrinsicUserAttributes,
                                    },
                                    explore,
                                    metricQuery,
                                ),
                                account.authentication.type,
                            ),
                        metricQuery,
                        resolvedTimezone: timezone,
                        query: compiledQuery.query,
                        queryTags,
                        invalidateCache: false,
                    });
                return { ...results, fields: compiledQuery.fields };
            },
        );
    }

    /** The viewer's per-tile resolution counts only while they may change every parameter */
    private static getGatedExcludedKeys(
        account: AnonymousAccount,
        excludedParameterKeys: string[] | undefined,
    ): string[] | undefined {
        return getEmbedExcludedParameterKeys(
            account.access.parameters,
            excludedParameterKeys,
        );
    }

    private async _getDashboardTileParameterLayer({
        dashboard,
        tileUuid,
        chartSavedValues,
        acceptedUserParameters,
        excludedParameterKeys,
    }: {
        dashboard: DashboardDAO;
        tileUuid: string;
        chartSavedValues: ParametersValuesMap;
        acceptedUserParameters: ParametersValuesMap;
        /** Set only when the viewer's parameter interactivity is on: the viewer's per-tile resolution stands as sent */
        excludedParameterKeys: string[] | undefined;
    }) {
        const parameterControls = getEnabledParameterControls({
            config: dashboard.config,
        });
        if (excludedParameterKeys !== undefined) {
            return {
                dashboardValues: acceptedUserParameters,
                excludedKeys: excludedParameterKeys,
            };
        }
        return getDashboardTileParameterLayer({
            parameterControls,
            dashboardParameters: dashboard.parameters,
            tileUuid,
            chartSavedValues,
            requestParameters: acceptedUserParameters,
            userParameterNames:
                parameterControls === null
                    ? []
                    : (
                          await this.projectService.projectParametersModel.find(
                              dashboard.projectUuid,
                          )
                      ).map(({ name }) => name),
        });
    }

    // Chart embeds (no dashboard) ignore the chart saved values, unchanged from before
    private async _combineSavedChartParameters({
        projectUuid,
        explore,
        chart,
        dashboardTile,
        acceptedUserParameters,
        excludedParameterKeys,
    }: {
        projectUuid: string;
        explore: Explore;
        chart: SavedChartDAO;
        dashboardTile: { dashboardUuid: string; tileUuid: string } | null;
        acceptedUserParameters: ParametersValuesMap;
        excludedParameterKeys: string[] | undefined;
    }): Promise<ParametersValuesMap> {
        if (!dashboardTile) {
            return this.projectService.combineParameters(
                projectUuid,
                explore,
                acceptedUserParameters,
                {},
            );
        }
        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardTile.dashboardUuid,
            { projectUuid },
        );
        const chartSavedValues = chart.parameters ?? {};
        return this.projectService.resolveDashboardTileParameters({
            projectUuid,
            explore,
            ...(await this._getDashboardTileParameterLayer({
                dashboard,
                tileUuid: dashboardTile.tileUuid,
                chartSavedValues,
                acceptedUserParameters,
                excludedParameterKeys,
            })),
            chartSavedValues,
            preloadedProjectParameters: null,
        });
    }

    private async _getChartFromDashboardTiles(
        dashboard: DashboardDAO,
        tileUuid: string,
    ) {
        const tile = dashboard.tiles
            .filter(isDashboardChartTileType)
            .find(({ uuid }) => uuid === tileUuid);

        if (!tile) {
            throw new ParameterError(
                `Tile ${tileUuid} not found in dashboard ${dashboard.uuid}`,
            );
        }
        const chartUuid = tile.properties.savedChartUuid;
        if (chartUuid === null) {
            throw new ParameterError(
                `Tile ${tileUuid} does not have a saved chart uuid`,
            );
        }

        const chart = await this.savedChartModel.get(chartUuid);

        return chart;
    }

    private _getEffectiveDashboardFilters(
        account: AnonymousAccount,
        dashboard: DashboardDAO,
        tileUuid: string,
        dashboardFilters?: DashboardFilters,
    ): DashboardFilters {
        const { filters, droppedCount, tileTabUuid } =
            getEffectiveEmbedDashboardFilters(
                dashboard,
                tileUuid,
                account.access.filtering,
                dashboardFilters,
            );
        if (droppedCount > 0) {
            this.logger.debug(
                `Stripped ${droppedCount} embed filter override(s) targeting filters locked on tab ${tileTabUuid} (dashboard ${dashboard.uuid})`,
            );
        }
        return filters;
    }

    private async _getAppliedDashboardFilters(
        account: AnonymousAccount,
        explore: Explore,
        chartCustomDimensions: CustomDimension[] | undefined,
        dashboard: DashboardDAO,
        tileUuid: string,
        dashboardFilters?: DashboardFilters,
    ) {
        return getDashboardFiltersForExplore(
            explore,
            getDashboardFiltersForTile(
                tileUuid,
                this._getEffectiveDashboardFilters(
                    account,
                    dashboard,
                    tileUuid,
                    dashboardFilters,
                ),
            ),
            chartCustomDimensions,
        );
    }

    async executeAsyncDashboardTileQuery({
        account,
        projectUuid,
        tileUuid,
        dashboardFilters,
        dateZoom,
        invalidateCache,
        dashboardSorts,
        parameters,
        excludedParameterKeys,
        pivotResults,
        limit,
        timezone,
    }: {
        account: AnonymousAccount;
        projectUuid: string;
        tileUuid: string;
        timezone?: string;
    } & Pick<
        ExecuteAsyncDashboardChartRequestParams,
        | 'dashboardFilters'
        | 'dashboardSorts'
        | 'pivotResults'
        | 'invalidateCache'
        | 'dateZoom'
        | 'parameters'
        | 'excludedParameterKeys'
        | 'limit'
    >): Promise<ApiExecuteAsyncDashboardChartQueryResults> {
        const { dashboardUuid } = account.access.content;

        if (!dashboardUuid) {
            throw new ParameterError(
                'Dashboard ID is required for this operation',
            );
        }

        const { dashboardUuids, allowAllDashboards, user } = account.embed;
        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );

        const chart = await this._getChartFromDashboardTiles(
            dashboard,
            tileUuid,
        );

        const { organizationUuid } = chart;
        const userUuid = user?.userUuid ?? account.user.id;

        // Resolve feature/permission/explore/org-context in parallel — these
        // are independent once the chart is known.
        const [, , explore, isTimezoneSupportEnabled, projectParameters] =
            await Promise.all([
                this.isFeatureEnabled({ userUuid, organizationUuid }),
                this._permissionsGetChartAndResults(
                    { allowAllDashboards, dashboardUuids },
                    projectUuid,
                    chart.uuid,
                    dashboardUuid,
                ),
                this.projectModel.getExploreFromCache(
                    projectUuid,
                    chart.tableName,
                ),
                this.projectService.isTimezoneSupportEnabled({
                    userUuid,
                    organizationUuid,
                }),
                this.projectService.projectParametersModel.find(projectUuid),
            ]);

        if (isExploreError(explore)) {
            throw new ForbiddenError(
                `Explore ${chart.tableName} on project ${projectUuid} has errors : ${explore.errors}`,
            );
        }

        // A merged tile resolves each filter against every source's explore, not only the chart's
        const appliedDashboardFilters = chart.merge
            ? this._getEffectiveDashboardFilters(
                  account,
                  dashboard,
                  tileUuid,
                  dashboardFilters,
              )
            : await this._getAppliedDashboardFilters(
                  account,
                  explore,
                  chart.metricQuery.customDimensions,
                  dashboard,
                  tileUuid,
                  dashboardFilters,
              );

        // Record analytics event
        this.analytics.trackAccount<EmbedQueryViewed>(account, {
            event: 'embed_query.executed',
            properties: {
                projectId: projectUuid,
                dashboardId: dashboardUuid,
                chartId: chart.uuid,
            },
        });

        // Forward only the gated user parameters; AsyncQueryService combines
        // them with dashboard/project params, so pre-combining here is redundant.
        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            parameters,
        );

        // Execute using AsyncQueryService method with embed context.
        // The session timezone only takes effect when timezone support is
        // enabled for the org; otherwise it is dropped so the param is inert.
        const results =
            await this.asyncQueryService.executeAsyncDashboardChartQuery({
                account,
                projectUuid,
                chartUuid: chart.uuid,
                preloadedSavedChart: chart,
                preloadedProjectParameters: projectParameters,
                preloadedDashboard: dashboard,
                tileUuid,
                dashboardSorts: dashboardSorts ?? [],
                dashboardUuid,
                dashboardFilters: appliedDashboardFilters,
                dateZoom,
                invalidateCache,
                limit,
                context: QueryExecutionContext.EMBED,
                parameters: acceptedUserParameters,
                excludedParameterKeys: EmbedService.getGatedExcludedKeys(
                    account,
                    excludedParameterKeys,
                ),
                pivotResults,
                sessionTimezone: isTimezoneSupportEnabled
                    ? (timezone ?? null)
                    : null,
            });
        return this.asyncQueryService.redactFieldsSqlForResponse(
            account,
            projectUuid,
            results,
        );
    }

    private static _getSqlChartUuidFromDashboardTiles(
        dashboard: DashboardDAO,
        tileUuid: string,
    ): string {
        const tile = dashboard.tiles.find(({ uuid }) => uuid === tileUuid);

        if (!tile) {
            throw new ParameterError(
                `Tile ${tileUuid} not found in dashboard ${dashboard.uuid}`,
            );
        }

        if (!isDashboardSqlChartTile(tile)) {
            throw new ParameterError(
                `Tile ${tileUuid} is not a SQL chart tile`,
            );
        }

        const { savedSqlUuid } = tile.properties;
        if (!savedSqlUuid) {
            throw new ParameterError(
                `Tile ${tileUuid} does not have a saved SQL chart uuid`,
            );
        }

        return savedSqlUuid;
    }

    async getDashboardSqlChartTile({
        account,
        projectUuid,
        tileUuid,
    }: {
        account: AnonymousAccount;
        projectUuid: string;
        tileUuid: string;
    }): Promise<ApiSqlChart['results']> {
        const { user } = await this.embedModel.get(projectUuid);

        const { dashboardUuid } = account.access.content;

        if (!dashboardUuid) {
            throw new ParameterError(
                'Dashboard ID is required for this operation',
            );
        }

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );

        const savedSqlUuid = EmbedService._getSqlChartUuidFromDashboardTiles(
            dashboard,
            tileUuid,
        );

        await this.isFeatureEnabled({
            userUuid: user?.userUuid ?? account.user.id,
            organizationUuid: dashboard.organizationUuid,
        });

        await this.permissionsService.checkEmbedSqlChartPermissions(
            account,
            savedSqlUuid,
        );

        const savedChart = await this.savedSqlModel.getByUuid(savedSqlUuid, {
            projectUuid,
        });

        const resolvedColorPalette =
            await this.savedSqlModel.resolveColorPalette({
                projectUuid: savedChart.project.projectUuid,
                dashboardUuid: savedChart.dashboard?.uuid,
                spaceUuid: savedChart.space.uuid,
            });

        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.AgentIdentity,
            user: {
                userUuid: account.user.id,
                organizationUuid: savedChart.organization.organizationUuid,
            },
        });

        return {
            ...withVersionAgentIdentity(savedChart, enabled),
            space: {
                ...savedChart.space,
                userAccess: undefined,
            },
            resolvedColorPalette,
        };
    }

    async executeAsyncDashboardSqlChartTileQuery({
        account,
        projectUuid,
        tileUuid,
        dashboardFilters,
        dashboardSorts,
        invalidateCache,
        parameters,
        excludedParameterKeys,
        limit,
    }: {
        account: AnonymousAccount;
        projectUuid: string;
        tileUuid: string;
        dashboardFilters: DashboardFilters;
        dashboardSorts: SortField[];
        invalidateCache?: boolean;
        parameters?: ParametersValuesMap;
        excludedParameterKeys?: string[];
        limit?: number;
    }): Promise<ApiExecuteAsyncDashboardSqlChartQueryResults> {
        const { user } = await this.embedModel.get(projectUuid);

        const { dashboardUuid } = account.access.content;

        if (!dashboardUuid) {
            throw new ParameterError(
                'Dashboard ID is required for this operation',
            );
        }

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );

        const savedSqlUuid = EmbedService._getSqlChartUuidFromDashboardTiles(
            dashboard,
            tileUuid,
        );

        const { organizationUuid } = dashboard;
        await this.isFeatureEnabled({
            userUuid: user?.userUuid ?? account.user.id,
            organizationUuid,
        });

        await this.permissionsService.checkEmbedSqlChartPermissions(
            account,
            savedSqlUuid,
        );

        this.analytics.trackAccount<EmbedQueryViewed>(account, {
            event: 'embed_query.executed',
            properties: {
                projectId: projectUuid,
                dashboardId: dashboardUuid,
                chartId: savedSqlUuid,
            },
        });

        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            parameters,
        );

        return this.asyncQueryService.executeAsyncDashboardSqlChartQuery(
            {
                account,
                projectUuid,
                savedSqlUuid,
                tileUuid,
                dashboardUuid,
                dashboardFilters,
                dashboardSorts,
                invalidateCache,
                limit,
                context: QueryExecutionContext.EMBED,
                parameters: acceptedUserParameters,
                excludedParameterKeys: EmbedService.getGatedExcludedKeys(
                    account,
                    excludedParameterKeys,
                ),
            },
            dashboard,
        );
    }

    /** @deprecated Only used by the deprecated embed chart-and-results endpoint; use executeAsyncDashboardTileQuery instead. */
    async getChartAndResults(
        projectUuid: string,
        account: AnonymousAccount,
        tileUuid: string,
        dashboardFilters?: DashboardFilters,
        dateZoomGranularity?: DateGranularity | string,
        dashboardSorts?: SortField[],
        userParameters?: ParametersValuesMap,
        checkPermissions: boolean = true,
        excludedParameterKeys?: string[],
    ) {
        const { dashboardUuids, allowAllDashboards, user } = account.embed;

        const { dashboardUuid } = account.access.content;

        if (!dashboardUuid) {
            throw new ParameterError(
                'Dashboard ID is required for this operation',
            );
        }

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );

        const chart = await this._getChartFromDashboardTiles(
            dashboard,
            tileUuid,
        );

        const { organizationUuid } = chart;
        await this.isFeatureEnabled({
            userUuid: user?.userUuid ?? account.user.id,
            organizationUuid,
        });

        if (checkPermissions)
            await this._permissionsGetChartAndResults(
                { allowAllDashboards, dashboardUuids },
                projectUuid,
                chart.uuid,
                dashboardUuid,
            );

        const exploreId = chart.tableName;
        const explore = await this.projectModel.getExploreFromCache(
            projectUuid,
            exploreId,
        );

        if (isExploreError(explore)) {
            throw new ForbiddenError(
                `Explore ${exploreId} on project ${projectUuid} has errors : ${explore.errors}`,
            );
        }

        const appliedDashboardFilters = await this._getAppliedDashboardFilters(
            account,
            explore,
            chart.metricQuery.customDimensions,
            dashboard,
            tileUuid,
            dashboardFilters,
        );

        const metricQueryWithDashboardSorts =
            dashboardSorts && dashboardSorts.length > 0
                ? {
                      ...chart.metricQuery,
                      sorts: dashboardSorts,
                  }
                : chart.metricQuery;

        const metricQueryWithDashboardOverrides: MetricQuery = {
            ...addDashboardFiltersToMetricQuery(
                metricQueryWithDashboardSorts,
                appliedDashboardFilters,
                explore,
            ),
        };

        const externalId = account.user.id;
        this.analytics.trackAccount<EmbedQueryViewed>(account, {
            event: 'embed_query.executed',
            properties: {
                projectId: projectUuid,
                dashboardId: dashboardUuid,
                chartId: chart.uuid,
            },
        });

        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            userParameters,
        );
        const chartSavedValues = chart.parameters ?? {};
        const combinedParameters =
            await this.projectService.resolveDashboardTileParameters({
                projectUuid,
                explore,
                ...(await this._getDashboardTileParameterLayer({
                    dashboard,
                    tileUuid,
                    chartSavedValues,
                    acceptedUserParameters,
                    excludedParameterKeys: EmbedService.getGatedExcludedKeys(
                        account,
                        excludedParameterKeys,
                    ),
                })),
                chartSavedValues,
                preloadedProjectParameters: null,
            });

        const projectTimezone =
            await this.projectService.getQueryTimezoneForProject(projectUuid);
        const timezone = resolveQueryTimezone({
            sessionTimezone: null,
            metricQuery: metricQueryWithDashboardOverrides,
            projectTimezone,
            userTimezone: null,
        });
        const isTimezoneSupportEnabled =
            await this.projectService.isTimezoneSupportEnabled({
                userUuid: user?.userUuid ?? account.user.id,
                organizationUuid,
            });

        const displayTimezone = isTimezoneSupportEnabled ? timezone : undefined;

        const { rows, cacheMetadata, fields } = await this._runEmbedQuery({
            projectUuid,
            metricQuery: metricQueryWithDashboardOverrides,
            explore,
            queryTags: {
                embed: 'true',
                external_id: externalId,
                project_uuid: projectUuid,
                organization_uuid: organizationUuid,
                chart_uuid: chart.uuid,
                dashboard_uuid: dashboardUuid,
                explore_name: chart.tableName,
                query_context: QueryExecutionContext.EMBED,
            },
            account,
            timezone,
            dateZoomGranularity,
            combinedParameters,
            useTimezoneAwareDateTrunc: isTimezoneSupportEnabled,
        });

        const shouldRedactSql = this.cannotViewEmbedCompiledSql(
            account,
            projectUuid,
        );
        return {
            appliedDashboardFilters: undefined,
            chart: {
                ...chart,
                inheritsFromOrgOrProject: true,
                access: [],
            },
            explore: shouldRedactSql ? redactExploreSql(explore) : explore,
            rows: formatRows(
                rows,
                fields,
                undefined,
                undefined,
                displayTimezone,
            ),
            cacheMetadata,
            metricQuery: metricQueryWithDashboardOverrides,
            fields: shouldRedactSql ? redactItemsMapSql(fields) : fields,
        };
    }

    private async getAuthorizedSavedChartForEmbed(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
    ) {
        const { type, dashboardUuid, chartUuids } = account.access.content;

        switch (type) {
            case 'chart': {
                if (!chartUuids.includes(savedChartUuid)) {
                    throw new ForbiddenError(
                        'Not authorized to access this chart',
                    );
                }

                const chart = await this.savedChartModel.get(savedChartUuid);

                if (chart.projectUuid !== projectUuid) {
                    throw new NotFoundError(
                        `Chart ${savedChartUuid} not found in project ${projectUuid}`,
                    );
                }

                return {
                    dashboardUuid: undefined,
                    dashboard: undefined,
                    tileUuid: undefined,
                    chart,
                };
            }
            case 'dataApp':
                throw new ForbiddenError(
                    'Data app embeds cannot access saved charts',
                );
            case 'aiAgent':
                throw new ForbiddenError(
                    'AI agent embeds cannot access saved charts',
                );
            case 'metricsCatalog':
                throw new ForbiddenError(
                    'Metrics catalog embeds cannot access saved charts',
                );
            case 'apiAccess':
                throw new ForbiddenError(
                    'API access embeds cannot access saved charts',
                );
            case 'dashboard':
                break;
            default:
                return assertUnreachable(
                    type,
                    `Unknown embed content type: ${type}`,
                );
        }

        if (!dashboardUuid) {
            throw new ParameterError(
                'Dashboard ID is required for this operation',
            );
        }

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );

        const tile = dashboard.tiles
            .filter(isDashboardChartTileType)
            .find(
                ({ properties }) =>
                    properties.savedChartUuid === savedChartUuid,
            );

        if (!tile) {
            throw new ParameterError(
                `Tile for saved chart ${savedChartUuid} not found`,
            );
        }

        if (!tile.properties.savedChartUuid) {
            throw new ParameterError(
                `Tile ${savedChartUuid} does not have a saved chart uuid`,
            );
        }

        const chart = await this._getChartFromDashboardTiles(
            dashboard,
            tile.uuid,
        );

        return {
            dashboardUuid,
            dashboard,
            tileUuid: tile.uuid,
            chart,
        };
    }

    private async assertCanUseProjectChartTypesInEmbed(
        account: AnonymousAccount,
        projectUuid: string,
    ): Promise<void> {
        if (projectUuid !== account.embed.projectUuid) {
            throw new ForbiddenError(
                'Project mismatch between URL and embed token',
            );
        }

        const ability = this.createAuditedAbility(account);
        const organizationUuid = account.organization?.organizationUuid;
        if (!organizationUuid) {
            throw new ForbiddenError('Embed organization is unavailable');
        }
        const { data: decodedToken } = account.authentication;
        const useJwtPermissions =
            !isDashboardContent(decodedToken.content) ||
            decodedToken.writeActions?.permissionsMode !== 'roles';
        const canExplore =
            ability.can(
                'view',
                subject('EmbedExplore', { organizationUuid, projectUuid }),
            ) ||
            (useJwtPermissions &&
                'canExplore' in decodedToken.content &&
                decodedToken.content.canExplore === true);
        if (
            !canExplore ||
            ability.cannot(
                'view',
                subject('Explore', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError('Insufficient permissions');
        }
    }

    async listEmbedProjectDataAppVisualizations(
        account: AnonymousAccount,
        projectUuid: string,
        paginateArgs?: KnexPaginateArgs,
        search?: string,
        sort: DataAppVizListSort = DEFAULT_DATA_APP_VIZ_LIST_SORT,
    ): Promise<KnexPaginatedData<DataAppViz[]>> {
        await this.assertCanUseProjectChartTypesInEmbed(account, projectUuid);
        const { data, pagination } =
            await this.appModel.listDataAppVisualizations(
                projectUuid,
                paginateArgs,
                search,
                sort,
            );
        return { data: data.map(mapDataAppViz), pagination };
    }

    private async getAuthorizedProjectDataAppVizForEmbed(
        account: AnonymousAccount,
        projectUuid: string,
        dataAppVizUuid: string,
    ) {
        await this.assertCanUseProjectChartTypesInEmbed(account, projectUuid);
        return resolveDataAppVisualizationForRender(
            this.appModel,
            projectUuid,
            dataAppVizUuid,
        );
    }

    async getEmbedProjectDataAppVisualization(
        account: AnonymousAccount,
        projectUuid: string,
        dataAppVizUuid: string,
        version?: number,
    ): Promise<DataAppViz> {
        const dataAppViz = await this.getAuthorizedProjectDataAppVizForEmbed(
            account,
            projectUuid,
            dataAppVizUuid,
        );
        if (version === undefined) return mapDataAppViz(dataAppViz);

        const appVersion = await resolveRenderableDataAppVizVersion(
            this.appModel,
            dataAppViz.app_id,
            version,
        );
        return mapDataAppViz({
            ...dataAppViz,
            viz_schema: appVersion.viz_schema,
        });
    }

    async getEmbedProjectDataAppVizRenderMetadata(
        account: AnonymousAccount,
        projectUuid: string,
        dataAppVizUuid: string,
        version?: number,
    ): Promise<DataAppVizRenderMetadata> {
        const dataAppViz = await this.getAuthorizedProjectDataAppVizForEmbed(
            account,
            projectUuid,
            dataAppVizUuid,
        );
        return resolveDataAppVizRenderMetadata(
            this.appModel,
            dataAppViz.app_id,
            getBundleServableChecker(this.lightdashConfig.appRuntime.s3),
            version,
        );
    }

    async getEmbedProjectDataAppVizPreviewToken(
        account: AnonymousAccount,
        projectUuid: string,
        dataAppVizUuid: string,
        version: number,
    ): Promise<string> {
        const dataAppViz = await this.getAuthorizedProjectDataAppVizForEmbed(
            account,
            projectUuid,
            dataAppVizUuid,
        );
        await resolveRenderableDataAppVizVersion(
            this.appModel,
            dataAppViz.app_id,
            version,
        );
        return mintPreviewToken(
            this.lightdashConfig.lightdashSecrets,
            dataAppViz.app_id,
            version,
            account.user.id,
            dataAppViz.organization_uuid,
            projectUuid,
            await this.externalConnectionModel.getBrowserImageOrigins(
                dataAppViz.app_id,
            ),
            'embed',
            dataAppViz.slug,
        );
    }

    private async getAuthorizedDataAppVizForEmbed(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
        dataAppVizUuid: string,
    ) {
        const dataAppViz = await resolveDataAppVisualizationForRender(
            this.appModel,
            projectUuid,
            dataAppVizUuid,
        );

        if (projectUuid !== account.embed.projectUuid) {
            throw new ForbiddenError(
                'Project mismatch between URL and embed token',
            );
        }

        const { chart } = await this.getAuthorizedSavedChartForEmbed(
            account,
            projectUuid,
            savedChartUuid,
        );
        if (
            chart.chartConfig.type !== ChartType.DATA_APP_VIZ ||
            chart.chartConfig.config?.dataAppVizUuid !== dataAppVizUuid
        ) {
            throw new ForbiddenError(
                'Not authorized to access this visualization',
            );
        }

        return { dataAppViz, chart };
    }

    async assertCanAccessDataAppVisualization(
        account: AnonymousAccount,
        projectUuid: string,
        dataAppVizUuid: string,
        chartContext: ExternalFetchRequest['chartContext'],
    ): Promise<void> {
        // Documents and composer charts do not render in embeds.
        if (
            isExternalFetchDocumentContext(chartContext) ||
            isExternalFetchComposerChartContext(chartContext)
        ) {
            throw new ForbiddenError(
                'Not authorized to access this visualization',
            );
        }
        const dataAppViz = chartContext
            ? (
                  await this.getAuthorizedDataAppVizForEmbed(
                      account,
                      projectUuid,
                      chartContext.savedChartUuid,
                      dataAppVizUuid,
                  )
              ).dataAppViz
            : await this.getAuthorizedProjectDataAppVizForEmbed(
                  account,
                  projectUuid,
                  dataAppVizUuid,
              );
        if (
            dataAppViz.organization_uuid !==
            account.embed.organization.organizationUuid
        ) {
            throw new ForbiddenError(
                'Not authorized to access this visualization',
            );
        }
    }

    async getEmbedDataAppVizRenderMetadata(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
        dataAppVizUuid: string,
    ): Promise<DataAppVizRenderMetadata> {
        const { dataAppViz, chart } =
            await this.getAuthorizedDataAppVizForEmbed(
                account,
                projectUuid,
                savedChartUuid,
                dataAppVizUuid,
            );
        const pinnedVersion = getDataAppVizVersionPin(chart.chartConfig);
        return resolveDataAppVizRenderMetadata(
            this.appModel,
            dataAppViz.app_id,
            getBundleServableChecker(this.lightdashConfig.appRuntime.s3),
            pinnedVersion,
        );
    }

    async getEmbedDataAppVizPreviewToken(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
        dataAppVizUuid: string,
        version: number,
    ): Promise<string> {
        const { dataAppViz, chart } =
            await this.getAuthorizedDataAppVizForEmbed(
                account,
                projectUuid,
                savedChartUuid,
                dataAppVizUuid,
            );
        await assertDataAppVizPreviewVersionAllowed(
            this.appModel,
            dataAppViz.app_id,
            version,
            getDataAppVizVersionPin(chart.chartConfig),
        );
        return mintPreviewToken(
            this.lightdashConfig.lightdashSecrets,
            dataAppViz.app_id,
            version,
            account.user.id,
            dataAppViz.organization_uuid,
            projectUuid,
            await this.externalConnectionModel.getBrowserImageOrigins(
                dataAppViz.app_id,
            ),
            'embed',
            dataAppViz.slug,
        );
    }

    /**
     * Common setup logic for saved chart calculations in embed context.
     * Supports both chart embeds (direct chart access) and dashboard embeds (chart via tile).
     */
    private async _prepareSavedChartForCalculation(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
        dashboardFilters?: DashboardFilters,
    ) {
        const { dashboardUuid, dashboard, tileUuid, chart } =
            await this.getAuthorizedSavedChartForEmbed(
                account,
                projectUuid,
                savedChartUuid,
            );

        const explore = await this.projectModel.getExploreFromCache(
            projectUuid,
            chart.tableName,
        );

        if (isExploreError(explore)) {
            throw new ForbiddenError(
                `Explore ${chart.tableName} on project ${projectUuid} has errors : ${explore.errors}`,
            );
        }

        if (!dashboard) {
            return {
                dashboardTile: null,
                chart,
                explore,
                metricQuery: chart.metricQuery,
            };
        }
        if (!tileUuid) {
            throw new ParameterError(
                `Tile for saved chart ${savedChartUuid} not found`,
            );
        }

        const appliedDashboardFilters = await this._getAppliedDashboardFilters(
            account,
            explore,
            chart.metricQuery.customDimensions,
            dashboard,
            tileUuid,
            dashboardFilters,
        );
        const metricQuery = appliedDashboardFilters
            ? addDashboardFiltersToMetricQuery(
                  chart.metricQuery,
                  appliedDashboardFilters,
              )
            : chart.metricQuery;

        return {
            dashboardTile: { dashboardUuid, tileUuid },
            chart,
            explore,
            metricQuery,
        };
    }

    /** @deprecated Superseded by AsyncQueryService.executeAsyncCalculateTotalFromQueryHistory. */
    async calculateTotalFromSavedChart(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
        dashboardFilters?: DashboardFilters,
        userParameters?: ParametersValuesMap,
        invalidateCache?: boolean,
        excludedParameterKeys?: string[],
    ) {
        const { dashboardTile, chart, explore, metricQuery } =
            await this._prepareSavedChartForCalculation(
                account,
                projectUuid,
                savedChartUuid,
                dashboardFilters,
            );

        const { userAttributes, intrinsicUserAttributes } =
            this.getAccessControls(account);
        const filteredExplore = auditAndFilterExplore({
            account,
            projectUuid,
            explore,
            userAttributes,
        });

        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            userParameters,
        );
        const combinedParameters = await this._combineSavedChartParameters({
            projectUuid,
            explore,
            chart,
            dashboardTile,
            acceptedUserParameters,
            excludedParameterKeys: EmbedService.getGatedExcludedKeys(
                account,
                excludedParameterKeys,
            ),
        });

        try {
            const row = await this.asyncQueryService.calculateMetricQueryTotal({
                account,
                projectUuid,
                organizationUuid: chart.organizationUuid,
                metricQuery,
                explore: filteredExplore,
                context: QueryExecutionContext.CALCULATE_TOTAL,
                queryTags: {
                    embed: 'true',
                    external_id: account.user.id,
                    project_uuid: projectUuid,
                    organization_uuid: chart.organizationUuid,
                    chart_uuid: chart.uuid,
                    dashboard_uuid: dashboardTile?.dashboardUuid,
                    explore_name: chart.tableName,
                    query_context: QueryExecutionContext.CALCULATE_TOTAL,
                },
                parameters: combinedParameters,
                invalidateCache,
                userAccessControls: {
                    userAttributes,
                    intrinsicUserAttributes,
                },
            });

            if (!row) {
                throw new NotFoundError('No results found');
            }

            return row as Record<string, number>;
        } catch (e) {
            if (e instanceof NotSupportedError) {
                this.logger.warn(e.message);
                return {}; // no totals
            }
            throw e;
        }
    }

    /** @deprecated Superseded by AsyncQueryService.executeAsyncCalculateTotalFromQueryHistory (kind 'columnSubtotal'). */
    async calculateSubtotalsFromSavedChart(
        account: AnonymousAccount,
        projectUuid: string,
        savedChartUuid: string,
        dashboardFilters?: DashboardFilters,
        userParameters?: ParametersValuesMap,
        columnOrder?: string[],
        pivotDimensions?: string[],
        invalidateCache?: boolean,
        dateZoom?: DateZoom,
        excludedParameterKeys?: string[],
    ) {
        const { dashboardTile, chart, explore, metricQuery } =
            await this._prepareSavedChartForCalculation(
                account,
                projectUuid,
                savedChartUuid,
                dashboardFilters,
            );

        // If columnOrder is not provided, derive it from the chart's metricQuery
        const finalColumnOrder = columnOrder || [
            ...metricQuery.dimensions,
            ...metricQuery.metrics,
            ...(metricQuery.additionalMetrics?.map((m) => m.name) || []),
        ];

        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            userParameters,
        );
        const combinedParameters = await this._combineSavedChartParameters({
            projectUuid,
            explore,
            chart,
            dashboardTile,
            acceptedUserParameters,
            excludedParameterKeys: EmbedService.getGatedExcludedKeys(
                account,
                excludedParameterKeys,
            ),
        });

        return this._calculateSubtotalsForEmbed(
            account,
            projectUuid,
            explore,
            metricQuery,
            finalColumnOrder,
            pivotDimensions,
            chart.organizationUuid,
            chart.uuid,
            dashboardTile?.dashboardUuid,
            combinedParameters,
            dateZoom,
            invalidateCache,
        );
    }

    private async _calculateSubtotalsForEmbed(
        account: AnonymousAccount,
        projectUuid: string,
        explore: Explore,
        metricQuery: MetricQuery,
        columnOrder: string[],
        pivotDimensions?: string[],
        organizationUuid?: string,
        chartUuid?: string,
        dashboardUuid?: string,
        combinedParameters?: ParametersValuesMap,
        dateZoom?: DateZoom,
        invalidateCache?: boolean,
    ) {
        // Use the shared utility to prepare dimension groups
        const { dimensionGroupsToSubtotal, analyticsData } =
            SubtotalsCalculator.prepareDimensionGroups(
                metricQuery,
                columnOrder,
                pivotDimensions,
            );

        // Track analytics for embed context
        this.analytics.trackAccount(account, {
            event: 'embed_query.subtotal',
            properties: {
                projectId: projectUuid,
                dashboardId: dashboardUuid,
                chartId: chartUuid,
                organizationId: organizationUuid,
                exploreName: explore.name,
                ...analyticsData,
            },
        });

        if (dimensionGroupsToSubtotal.length === 0) {
            return {};
        }

        const { userAttributes, intrinsicUserAttributes } =
            this.getAccessControls(account);

        return this.asyncQueryService.calculateMetricQuerySubtotals({
            account,
            projectUuid,
            organizationUuid: organizationUuid || '',
            metricQuery,
            explore: auditAndFilterExplore({
                account,
                projectUuid,
                explore,
                userAttributes,
            }),
            context: QueryExecutionContext.CALCULATE_SUBTOTAL,
            queryTags: {
                embed: 'true',
                external_id: account.user.id,
                project_uuid: projectUuid,
                organization_uuid: organizationUuid || '',
                chart_uuid: chartUuid || '',
                dashboard_uuid: dashboardUuid || '',
                explore_name: explore.name,
                query_context: QueryExecutionContext.CALCULATE_SUBTOTAL,
            },
            columnOrder,
            pivotDimensions,
            parameters: combinedParameters,
            dateZoom,
            invalidateCache,
            userAccessControls: {
                userAttributes,
                intrinsicUserAttributes,
            },
        });
    }

    /**
     * Raw metric queries need `view:Explore` on the requested explore: unscoped
     * for tokens granted `canExplore`, scoped to `content.explores` for tokens
     * that only embed a chart.
     */
    private assertCanQueryExplore(
        account: AnonymousAccount,
        organizationUuid: string,
        projectUuid: string,
        exploreName: string,
    ) {
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    exploreNames: [exploreName],
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to explore this project',
            );
        }
    }

    /**
     * Calculate totals from a raw metric query in embed context.
     * This is used when exploring data directly (not from a saved chart).
     * @deprecated Superseded by AsyncQueryService.executeAsyncCalculateTotalFromQueryHistory.
     */
    async calculateTotalFromQuery(
        account: AnonymousAccount,
        projectUuid: string,
        data: CalculateTotalFromQuery,
    ): Promise<Record<string, number>> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        this.assertCanQueryExplore(
            account,
            organizationUuid,
            projectUuid,
            data.explore,
        );

        const explore = await this.projectModel.getExploreFromCache(
            projectUuid,
            data.explore,
        );

        if (isExploreError(explore)) {
            throw new ForbiddenError(
                `Explore ${data.explore} on project ${projectUuid} has errors: ${explore.errors}`,
            );
        }

        const { userAttributes, intrinsicUserAttributes } =
            this.getAccessControls(account);
        const filteredExplore = auditAndFilterExplore({
            account,
            projectUuid,
            explore,
            userAttributes,
        });

        // Handle parameter interactivity - only accept user parameters if enabled
        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            data.parameters,
        );

        const combinedParameters = await this.projectService.combineParameters(
            projectUuid,
            explore,
            acceptedUserParameters,
        );

        try {
            const row = await this.asyncQueryService.calculateMetricQueryTotal({
                account,
                projectUuid,
                organizationUuid,
                metricQuery: data.metricQuery,
                explore: filteredExplore,
                context: QueryExecutionContext.CALCULATE_TOTAL,
                queryTags: {
                    embed: 'true',
                    external_id: account.user.id,
                    project_uuid: projectUuid,
                    organization_uuid: organizationUuid,
                    dashboard_uuid: '',
                    explore_name: data.explore,
                    query_context: QueryExecutionContext.CALCULATE_TOTAL,
                },
                parameters: combinedParameters,
                invalidateCache: data.invalidateCache,
                userAccessControls: {
                    userAttributes,
                    intrinsicUserAttributes,
                },
            });

            if (!row) {
                throw new NotFoundError('No results found');
            }

            return row as Record<string, number>;
        } catch (e) {
            if (e instanceof NotSupportedError) {
                this.logger.warn(e.message);
                return {}; // no totals
            }
            throw e;
        }
    }

    /**
     * Calculate subtotals from a raw metric query in embed context.
     * This is used when exploring data directly (not from a saved chart).
     * @deprecated Superseded by AsyncQueryService.executeAsyncCalculateTotalFromQueryHistory (kind 'columnSubtotal').
     */
    async calculateSubtotalsFromQuery(
        account: AnonymousAccount,
        projectUuid: string,
        data: CalculateSubtotalsFromQuery,
    ) {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        this.assertCanQueryExplore(
            account,
            organizationUuid,
            projectUuid,
            data.explore,
        );

        const explore = await this.projectModel.getExploreFromCache(
            projectUuid,
            data.explore,
        );

        if (isExploreError(explore)) {
            throw new ForbiddenError(
                `Explore ${data.explore} on project ${projectUuid} has errors: ${explore.errors}`,
            );
        }

        // Handle parameter interactivity - only accept user parameters if enabled
        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            data.parameters,
        );

        const combinedParameters = await this.projectService.combineParameters(
            projectUuid,
            explore,
            acceptedUserParameters,
        );

        return this._calculateSubtotalsForEmbed(
            account,
            projectUuid,
            explore,
            data.metricQuery,
            data.columnOrder,
            data.pivotDimensions,
            organizationUuid,
            undefined, // no chartUuid for raw query
            undefined, // no dashboardUuid for raw query
            combinedParameters,
            data.dateZoom,
            data.invalidateCache,
        );
    }

    async searchFilterValues({
        account,
        projectUuid,
        filterUuid,
        search,
        limit,
        filters,
        forceRefresh,
        tableName: requestedTableName,
        fieldId: requestedFieldId,
        timezone: sessionTimezoneParam,
        parameters,
    }: {
        account: AnonymousAccount;
        projectUuid: string;
        filterUuid: string;
        search: string;
        limit: number;
        filters: AndFilterGroup | undefined;
        forceRefresh: boolean;
        tableName?: string;
        fieldId?: string;
        timezone?: string;
        parameters?: ParametersValuesMap;
    }): Promise<FieldValueSearchResult> {
        const { dashboardUuids, allowAllDashboards, user } = account.embed;
        const { dashboardUuid } = account.access.content;
        let dashboard: DashboardDAO | undefined;
        let resolvedTableName: string;
        let resolvedFieldId: string;
        let organizationUuid: string;

        if (dashboardUuid) {
            this.checkDashboardPermissions(
                {
                    dashboardUuids,
                    allowAllDashboards,
                },
                dashboardUuid,
            );
            dashboard = await this.dashboardModel.getByIdOrSlug(dashboardUuid, {
                projectUuid,
            });
            organizationUuid = dashboard.organizationUuid;
            const filter = dashboard.filters.dimensions.find(
                (dashboardFilter) => dashboardFilter.id === filterUuid,
            );

            // For SDK-injected filters, the UUID is dynamically generated and
            // won't exist in saved dashboard filters. Fall back to tableName/fieldId
            // from the request body, but only if the field is within the dashboard's
            // explores (to prevent arbitrary field enumeration).
            resolvedTableName = filter?.target.tableName ?? '';
            resolvedFieldId = filter?.target.fieldId ?? '';

            if (!resolvedTableName || !resolvedFieldId) {
                if (!requestedTableName || !requestedFieldId) {
                    throw new ParameterError(
                        `Filter ${filterUuid} not found and no fallback field provided`,
                    );
                }

                // Validate the fallback field is within the dashboard's explores
                const chartTiles = dashboard.tiles.filter(
                    isDashboardChartTileType,
                );
                const savedChartUuids = [
                    ...new Set(
                        chartTiles
                            .map((tile) => tile.properties.savedChartUuid)
                            .filter(Boolean),
                    ),
                ];
                const savedCharts =
                    await this.savedChartModel.getInfoForAvailableFilters(
                        savedChartUuids as string[],
                    );
                const explores = await Promise.all(
                    [
                        ...new Set(
                            savedCharts.flatMap((chart) => chart.exploreNames),
                        ),
                    ].map((exploreName) =>
                        this.projectModel.getExploreFromCache(
                            projectUuid,
                            exploreName,
                        ),
                    ),
                );

                const isFieldInDashboardExplores = explores.some(
                    (explore) =>
                        !isExploreError(explore) &&
                        requestedTableName in explore.tables &&
                        requestedFieldId in
                            getDimensionMapFromTables(explore.tables),
                );

                if (!isFieldInDashboardExplores) {
                    throw new ParameterError(
                        `Field ${requestedFieldId} is not available on this dashboard`,
                    );
                }

                resolvedTableName = requestedTableName;
                resolvedFieldId = requestedFieldId;
            }
        } else {
            if (!requestedTableName || !requestedFieldId) {
                throw new ParameterError(
                    'Table and field are required for embedded Explore filters',
                );
            }
            resolvedTableName = requestedTableName;
            resolvedFieldId = requestedFieldId;
            ({ organizationUuid } =
                await this.projectModel.getSummary(projectUuid));
        }

        const { userAttributes } = this.getAccessControls(account);
        const { metricQuery, explore, field, staticResults } =
            await this.projectService._getFieldValuesMetricQuery({
                account,
                projectUuid,
                table: resolvedTableName,
                initialFieldId: resolvedFieldId,
                search,
                limit,
                filters,
                organizationUuid,
                userAttributes,
                authorizeInitialExplore: dashboard
                    ? undefined
                    : (initialExploreForAuthorization) =>
                          this.assertCanQueryExplore(
                              account,
                              organizationUuid,
                              projectUuid,
                              initialExploreForAuthorization.name,
                          ),
            });

        // The field's config turns warehouse fetching off: serve curated
        // values (empty when none) instead of running a distinct-value scan.
        if (staticResults) {
            return {
                search,
                results: staticResults.map(({ value }) => value),
                refreshedAt: new Date(),
                cached: false,
            };
        }

        const acceptedUserParameters = getEmbedParameterValues(
            account.access.parameters,
            parameters,
        );
        const combinedParameters = await this.projectService.combineParameters(
            projectUuid,
            explore,
            acceptedUserParameters,
            dashboard ? getDashboardParametersValuesMap(dashboard) : {},
        );

        const useTimezoneAwareDateTrunc =
            await this.projectService.isTimezoneSupportEnabled({
                userUuid: user?.userUuid ?? account.user.id,
                organizationUuid,
            });

        const projectTimezone =
            await this.projectService.getQueryTimezoneForProject(projectUuid);
        const timezone = resolveQueryTimezone({
            // Gated like the tile path: the session timezone is dropped unless
            // timezone support is enabled, leaving the param inert.
            sessionTimezone: useTimezoneAwareDateTrunc
                ? (sessionTimezoneParam ?? null)
                : null,
            metricQuery,
            projectTimezone,
            userTimezone: null,
        });

        const { rows, cacheMetadata } = await this._runEmbedQuery({
            projectUuid,
            metricQuery,
            explore,
            queryTags: {
                embed: 'true',
                external_id: account.user.id,
                project_uuid: projectUuid,
                organization_uuid: organizationUuid,
                ...(dashboardUuid ? { dashboard_uuid: dashboardUuid } : {}),
                explore_name: explore.name,
                query_context: QueryExecutionContext.FILTER_AUTOCOMPLETE,
            },
            account,
            timezone,
            useTimezoneAwareDateTrunc,
            combinedParameters,
        });

        return {
            search,
            results: rows.map((row) => row[getItemId(field)]),
            refreshedAt: cacheMetadata.cacheUpdatedTime || new Date(),
            cached: cacheMetadata.cacheHit,
        };
    }

    async getEmbeddingByProjectId(projectUuid: string) {
        return this.embedModel.get(projectUuid);
    }

    async getAccountFromJwt(
        projectUuid: string,
        encodedJwt: string,
        options?: {
            /** Dashboard an embedded AI agent asks to view (request header). */
            dashboardUuid?: string;
        },
    ) {
        return wrapSentryTransaction(
            'EmbedService.getAccountFromJwt',
            { project_uuid: projectUuid },
            async () => {
                const embed = await this.getEmbeddingByProjectId(projectUuid);
                const decodedToken = await this.narrowAiAgentSourceSpaces(
                    decodeLightdashJwt(encodedJwt, embed.encodedSecret),
                    projectUuid,
                );
                if (
                    isAiAgentContent(decodedToken.content) &&
                    options?.dashboardUuid
                ) {
                    return this.getAiAgentDashboardViewerAccount({
                        projectUuid,
                        encodedJwt,
                        decodedToken: {
                            ...decodedToken,
                            content: decodedToken.content,
                        },
                        embed,
                        dashboardUuid: options.dashboardUuid,
                    });
                }
                const userAttributesPromise = this.getEmbedUserAttributes(
                    embed.organization.organizationUuid,
                    decodedToken,
                );
                const contentPromise = this.getContentUuidFromJwt(
                    decodedToken,
                    projectUuid,
                );
                const embedWriteUserPromise = this.getEmbedWriteUser(
                    decodedToken,
                    embed.organization.organizationUuid,
                    projectUuid,
                );
                const [content, userAttributes, embedWriteUser] =
                    await Promise.all([
                        contentPromise,
                        userAttributesPromise,
                        embedWriteUserPromise,
                    ]);

                if (!content) {
                    throw new NotFoundError(
                        'Cannot verify JWT. Content not found',
                    );
                }

                const embedWriteContext = await this.getEmbedWriteContext(
                    decodedToken,
                    embedWriteUser,
                    projectUuid,
                    content,
                );

                // Secure-by-default: a standalone data app embed is honoured
                // only when the project opted the app in — via the broad
                // `allow_all_apps` toggle or the per-app `app_uuids` allowlist.
                // Enforced here (fail-closed) so it blocks BOTH the app's metric
                // queries and the preview-token mint — enabling dashboard/chart
                // embeds does not silently enable arbitrary-query app embeds.
                if (content.type === 'dataApp') {
                    const appAuthorized =
                        embed.allowAllApps ||
                        (content.appUuid !== undefined &&
                            embed.appUuids.includes(content.appUuid));
                    if (!appAuthorized) {
                        throw new ForbiddenError(
                            'This data app is not authorized for standalone embedding',
                        );
                    }
                    // Custom chart types are chart-rendering content, not
                    // standalone apps — `allowAllApps` and stale allowlist
                    // entries must not make them embeddable as apps. Chart
                    // embeds render vizs through the viz-specific endpoints.
                    if (content.appUuid !== undefined) {
                        const app = await this.appModel.findAppByUuid(
                            content.appUuid,
                        );
                        if (app?.template === DATA_APP_VIZ_TEMPLATE) {
                            throw new ForbiddenError(
                                'Custom chart types cannot be embedded as standalone data apps',
                            );
                        }
                    }
                }

                return fromJwt({
                    decodedToken,
                    source: encodedJwt,
                    embed,
                    content,
                    userAttributes,
                    embedWriteUser,
                    embedWriteContext,
                });
            },
        );
    }

    /** An AI agent token may only read the source spaces its agent can use. */
    private async narrowAiAgentSourceSpaces(
        decodedToken: CreateEmbedJwt,
        projectUuid: string,
    ): Promise<CreateEmbedJwt> {
        const { content, writeActions } = decodedToken;
        if (
            !isAiAgentContent(content) ||
            !writeActions?.sourceSpaceUuids?.length
        ) {
            return decodedToken;
        }
        const agentSpaceAccess = await this.aiAgentModel.findSpaceAccess(
            content.agentUuid,
            projectUuid,
        );
        return {
            ...decodedToken,
            writeActions: {
                ...writeActions,
                sourceSpaceUuids: writeActions.sourceSpaceUuids.filter(
                    (spaceUuid) =>
                        agentSpaceAccess !== undefined &&
                        hasAiAgentAccessToSpace(
                            { spaceAccess: agentSpaceAccess },
                            spaceUuid,
                        ),
                ),
            },
        };
    }

    /**
     * An embedded AI agent opens a saved dashboard from its write or source
     * spaces as a read-only dashboard viewer: the request is authorized as the write actor
     * (space + view access) and then served exactly like a dashboard embed
     * limited to that one dashboard, with the token's user attributes applied.
     */
    private async getAiAgentDashboardViewerAccount({
        projectUuid,
        encodedJwt,
        decodedToken,
        embed,
        dashboardUuid,
    }: {
        projectUuid: string;
        encodedJwt: string;
        decodedToken: CreateEmbedJwt & { content: EmbedJwtContentAiAgent };
        embed: Embed;
        dashboardUuid: string;
    }): Promise<AnonymousAccount> {
        const { organizationUuid } = embed.organization;
        const [userAttributes, embedWriteUser] = await Promise.all([
            this.getEmbedUserAttributes(organizationUuid, decodedToken),
            this.getEmbedWriteUser(decodedToken, organizationUuid, projectUuid),
        ]);
        const { writeActions } = decodedToken;
        const embedWriteContext = await this.getEmbedWriteContext(
            decodedToken,
            embedWriteUser,
            projectUuid,
            await this.getContentUuidFromJwt(decodedToken, projectUuid),
        );
        if (
            !writeActions ||
            !embedWriteUser ||
            embedWriteContext?.canUseAiAgent !== true
        ) {
            throw new ForbiddenError(
                embedWriteContext?.aiAgentErrorMessage ??
                    'Embed token does not allow AI agent actions',
            );
        }

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );
        if (
            ![
                ...getEmbedWriteSpaceUuids(writeActions),
                ...(writeActions.sourceSpaceUuids ?? []),
            ].includes(dashboard.spaceUuid)
        ) {
            throw new ForbiddenError('Dashboard is outside the embedded space');
        }
        const spaceAccess = await this.spacePermissionService.resolveAccess(
            embedWriteUser.userUuid,
            { type: 'space', spaceUuid: dashboard.spaceUuid },
        );
        const actorAbility = this.createAuditedAbility(embedWriteUser);
        if (
            actorAbility.cannot(
                'view',
                subject('Dashboard', {
                    organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject:
                        spaceAccess.inheritsFromOrgOrProject,
                    access: spaceAccess.access,
                    metadata: { dashboardUuid: dashboard.uuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const viewerToken: CreateEmbedJwt = {
            content: {
                type: 'dashboard',
                projectUuid,
                dashboardUuid: dashboard.uuid,
                canExplore:
                    decodedToken.content.canExplore === true ||
                    actorAbility.can(
                        'view',
                        subject('EmbedExplore', {
                            organizationUuid,
                            projectUuid,
                        }),
                    ),
                // Defaults to enabled for dashboard tokens; the viewer is read-only.
                canExportPagePdf: false,
            },
            userAttributes: decodedToken.userAttributes,
            usageAnalytics: decodedToken.usageAnalytics,
            user: decodedToken.user,
            iat: decodedToken.iat,
            exp: decodedToken.exp,
        };

        return fromJwt({
            decodedToken: viewerToken,
            source: encodedJwt,
            embed: {
                ...embed,
                dashboardUuids: [dashboard.uuid],
                allowAllDashboards: false,
            },
            content: await this.getContentUuidFromJwt(viewerToken, projectUuid),
            userAttributes,
        });
    }

    // Re-verifies the token and re-asserts the export ability against the
    // job's dashboard, so the worker never trusts the queue.
    async getAccountForDashboardExport(
        payload: Pick<
            ExportContentPayload,
            'projectUuid' | 'organizationUuid' | 'resourceUuid' | 'format'
        >,
        encodedJwt: string,
    ): Promise<AnonymousAccount> {
        const account = await this.getAccountFromJwt(
            payload.projectUuid,
            encodedJwt,
        );

        const auditedAbility = this.createAuditedAbility(account);
        const cannotExport =
            payload.format === SchedulerFormat.PDF ||
            payload.format === SchedulerFormat.IMAGE
                ? auditedAbility.cannot(
                      'export',
                      subject('Dashboard', {
                          organizationUuid: payload.organizationUuid,
                          projectUuid: payload.projectUuid,
                          type:
                              payload.format === SchedulerFormat.PDF
                                  ? 'pdf'
                                  : 'images',
                          metadata: { dashboardUuid: payload.resourceUuid },
                      }),
                  )
                : auditedAbility.cannot(
                      'manage',
                      subject('ExportCsv', {
                          organizationUuid: payload.organizationUuid,
                          projectUuid: payload.projectUuid,
                          metadata: { dashboardUuid: payload.resourceUuid },
                      }),
                  );
        if (cannotExport) {
            throw new ForbiddenError(
                'Embed token is not authorized to export this dashboard',
            );
        }

        return account;
    }

    private async getEmbedWriteContext(
        decodedToken: CreateEmbedJwt,
        embedWriteUser: SessionUser | undefined,
        projectUuid: string,
        content: EmbedContent,
    ): Promise<AnonymousAccount['embedWriteContext']> {
        const { writeActions } = decodedToken;
        if (!writeActions || !embedWriteUser) {
            return undefined;
        }

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        if (isEmbedReadOnlyAiAgentToken(decodedToken)) {
            const hasThreadOwner =
                getEmbedThreadOwnerIdentifier(decodedToken) !== null;
            const aiAgentAccess = EmbedService.getEmbedAiAgentAccess({
                auditedAbility: this.createAuditedAbility(embedWriteUser),
                decodedToken,
                organizationUuid,
                projectUuid,
            });
            return {
                canUpdateDashboard: false,
                canUpdateSavedChart: false,
                canCreateSavedChart: false,
                writableSpaces: [],
                ...(hasThreadOwner
                    ? aiAgentAccess
                    : {
                          canUseAiAgent: false,
                          aiAgentErrorMessage:
                              'Embed tokens without write spaces must include user.externalId or content.threadOwnershipIdentifier',
                      }),
            };
        }

        const writeSpaceUuids = getEmbedWriteSpaceUuids(writeActions);
        if (writeSpaceUuids.length === 0) {
            return {
                canUpdateDashboard: false,
                canUpdateSavedChart: false,
                canCreateSavedChart: false,
                writableSpaces: [],
                canUseAiAgent: false,
            };
        }

        try {
            const spaceAccessResults =
                await this.spacePermissionService.resolveAccessBatch(
                    embedWriteUser.userUuid,
                    writeSpaceUuids.map((spaceUuid) => ({
                        type: 'space' as const,
                        spaceUuid,
                    })),
                );
            const spaceAccessContexts = new Map(
                spaceAccessResults.flatMap(({ target, context }) =>
                    context ? [[target.spaceUuid, context] as const] : [],
                ),
            );
            const defaultSpaceContext = spaceAccessContexts.get(
                writeSpaceUuids[0],
            );
            if (
                defaultSpaceContext === undefined ||
                spaceAccessContexts.size !== writeSpaceUuids.length
            ) {
                throw new NotFoundError(
                    "Couldn't find access context for embed write spaces",
                );
            }

            if (
                [...spaceAccessContexts.values()].some(
                    (context) => context.projectUuid !== projectUuid,
                )
            ) {
                return {
                    canUpdateDashboard: false,
                    canUpdateSavedChart: false,
                    canCreateSavedChart: false,
                    writableSpaces: [],
                    canUseAiAgent: false,
                    aiAgentErrorMessage:
                        'Embed token write actions must use a space in the embedded project',
                };
            }

            // Content outside the write spaces keeps the default space's context; the write paths reject it.
            const getContentSpaceAccessContext = (
                contentSpaceUuid: string | undefined,
            ) =>
                (contentSpaceUuid !== undefined &&
                    spaceAccessContexts.get(contentSpaceUuid)) ||
                defaultSpaceContext;

            const auditedAbility = this.createAuditedAbility(embedWriteUser);
            const dashboardUuid =
                content.type === 'dashboard'
                    ? content.dashboardUuid
                    : undefined;
            const dashboardSpaceUuid =
                dashboardUuid !== undefined && writeSpaceUuids.length > 1
                    ? await this.dashboardModel
                          .getSummaryByUuid(dashboardUuid)
                          .then(({ spaceUuid }) => spaceUuid)
                          .catch((error) => {
                              if (error instanceof NotFoundError)
                                  return undefined;
                              throw error;
                          })
                    : undefined;
            const canUpdateDashboard =
                dashboardUuid !== undefined &&
                auditedAbility.can(
                    'update',
                    subject('Dashboard', {
                        ...getContentSpaceAccessContext(dashboardSpaceUuid),
                        metadata: { dashboardUuid },
                    }),
                );
            const savedChartUuid =
                content.type === 'chart' ? content.chartUuids[0] : undefined;
            const savedChart = savedChartUuid
                ? await this.savedChartModel.get(savedChartUuid)
                : undefined;
            const savedChartSpaceContext =
                savedChart !== undefined
                    ? spaceAccessContexts.get(savedChart.spaceUuid)
                    : undefined;
            const canUpdateSavedChart =
                savedChartSpaceContext !== undefined &&
                auditedAbility.can(
                    'update',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject:
                            savedChartSpaceContext.inheritsFromOrgOrProject,
                        access: savedChartSpaceContext.access,
                        metadata: { savedChartUuid },
                    }),
                );
            const writableSpaceUuids = [...spaceAccessContexts]
                .filter(([spaceUuid, context]) =>
                    auditedAbility.can(
                        'create',
                        subject('SavedChart', {
                            organizationUuid,
                            projectUuid,
                            inheritsFromOrgOrProject:
                                context.inheritsFromOrgOrProject,
                            access: context.access,
                            metadata: {
                                resolvedSpaceUuid: spaceUuid,
                                dashboardUuid: undefined,
                            },
                        }),
                    ),
                )
                .map(([spaceUuid]) => spaceUuid);
            const spaceNames = new Map(
                (await this.spaceModel.getSpaceNames(writableSpaceUuids)).map(
                    ({ uuid, name }) => [uuid, name],
                ),
            );
            const writableSpaces = writableSpaceUuids.flatMap((uuid) => {
                const name = spaceNames.get(uuid);
                return name === undefined ? [] : [{ uuid, name }];
            });
            const canCreateSavedChart = writableSpaces.length > 0;

            return {
                canUpdateDashboard,
                canUpdateSavedChart,
                canCreateSavedChart,
                writableSpaces,
                ...EmbedService.getEmbedAiAgentAccess({
                    auditedAbility,
                    decodedToken,
                    organizationUuid,
                    projectUuid,
                }),
            };
        } catch (error) {
            if (
                error instanceof ForbiddenError ||
                error instanceof NotFoundError
            ) {
                return {
                    canUpdateDashboard: false,
                    canUpdateSavedChart: false,
                    canCreateSavedChart: false,
                    writableSpaces: [],
                    canUseAiAgent: false,
                    aiAgentErrorMessage:
                        'Embed token write actions must use a space the write actor can access',
                };
            }
            throw error;
        }
    }

    private static getEmbedAiAgentAccess({
        auditedAbility,
        decodedToken,
        organizationUuid,
        projectUuid,
    }: {
        auditedAbility: CaslAuditWrapper<Ability>;
        decodedToken: CreateEmbedJwt;
        organizationUuid: string;
        projectUuid: string;
    }): Pick<
        NonNullable<AnonymousAccount['embedWriteContext']>,
        'canUseAiAgent' | 'aiAgentErrorMessage'
    > {
        const canViewProject = auditedAbility.can(
            'view',
            subject('Project', {
                organizationUuid,
                projectUuid,
            }),
        );
        const canUseAiAgent =
            decodedToken.content.type === 'aiAgent' &&
            canViewProject &&
            (decodedToken.writeActions?.permissionsMode !== 'roles' ||
                auditedAbility.can(
                    'view',
                    subject('EmbedAiAgent', {
                        organizationUuid,
                        projectUuid,
                    }),
                ));

        return {
            canUseAiAgent,
            aiAgentErrorMessage: canUseAiAgent
                ? undefined
                : EmbedService.getEmbedAiAgentErrorMessage({
                      isAiAgentToken: decodedToken.content.type === 'aiAgent',
                      canViewProject,
                  }),
        };
    }

    private static getEmbedAiAgentErrorMessage({
        isAiAgentToken,
        canViewProject,
    }: {
        isAiAgentToken: boolean;
        canViewProject: boolean;
    }) {
        if (!isAiAgentToken) {
            return 'Embed token content must be an AI agent';
        }

        if (!canViewProject) {
            return 'Embed token write actor cannot view the embedded project';
        }

        return 'Embed token write actor cannot use embedded AI agents';
    }

    private async getEmbedWriteUser(
        decodedToken: CreateEmbedJwt,
        organizationUuid: string,
        projectUuid: string,
    ): Promise<SessionUser | undefined> {
        const { writeActions } = decodedToken;
        const isApiAccess = decodedToken.content.type === 'apiAccess';
        let actorUserUuid: string | undefined;

        if (decodedToken.content.type === 'apiAccess') {
            actorUserUuid = decodedToken.content.serviceAccountUserUuid;
        } else {
            actorUserUuid =
                writeActions?.userUuid ?? writeActions?.serviceAccountUserUuid;
        }

        if (!writeActions && !isApiAccess) {
            return undefined;
        }

        if (
            (decodedToken.content.type === 'aiAgent' &&
                writeActions &&
                getEmbedWriteSpaceUuids(writeActions).length === 0 &&
                !isEmbedReadOnlyAiAgentToken(decodedToken)) ||
            actorUserUuid === undefined
        ) {
            throw new ForbiddenError(
                'Embed token does not allow write actions',
            );
        }

        const actor = await this.userModel.findSessionUserAndOrgByUuid(
            actorUserUuid,
            organizationUuid,
        );

        // The limit drops agent management, so the access it gave to the token's agent is kept here.
        const managesTokenAgent =
            decodedToken.content.type === 'aiAgent' &&
            this.createAuditedAbility(actor).can(
                'manage',
                subject('AiAgent', { organizationUuid, projectUuid }),
            );
        const limit = (user: SessionUser, access: EmbedActorAccess) => ({
            ...limitEmbedActor(user, access),
            ...(managesTokenAgent && decodedToken.content.type === 'aiAgent'
                ? { embedManagedAiAgentUuid: decodedToken.content.agentUuid }
                : {}),
        });

        if (!isApiAccess && writeActions?.userUuid !== undefined) {
            if (!actor.isActive) {
                throw new ForbiddenError(
                    'Embed token actor is not active for this organization',
                );
            }
            return limit(actor, 'write');
        }

        const serviceAccount =
            await this.userModel.findServiceAccountByUserUuid(actorUserUuid);
        if (
            serviceAccount === undefined ||
            serviceAccount.organizationUuid !== organizationUuid
        ) {
            throw new ForbiddenError(
                'Embed token service account is not valid for this organization',
            );
        }
        if (
            serviceAccount.expiresAt !== null &&
            serviceAccount.expiresAt <= new Date()
        ) {
            throw new ForbiddenError('Embed token service account has expired');
        }

        return limit(
            {
                ...actor,
                serviceAccount: {
                    uuid: serviceAccount.uuid,
                    description: serviceAccount.description,
                },
            },
            isApiAccess ? 'read' : 'write',
        );
    }
}
