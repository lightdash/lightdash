import {
    BulkActionable,
    MissingConfigError,
    NotificationCategory,
    NotificationChannelId,
} from '@lightdash/common';
import { Knex } from 'knex';
import { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { AgentConnectionGrantResourceResolver } from '../auth/agentConnectionGrants/AgentConnectionGrantResourceResolver';
import { AgentConnectionGrantService } from '../auth/agentConnectionGrants/AgentConnectionGrantService';
import { AgentConnectionService } from '../auth/agentConnectionGrants/AgentConnectionService';
import { ClientRepository } from '../clients/ClientRepository';
import {
    closePullRequest,
    getCommitDiff,
    getInstallationToken,
    getPullRequest,
    getPullRequestDiff,
    listCheckRunsForRef,
    mergePullRequest,
} from '../clients/github/Github';
import { LightdashConfig } from '../config/parseConfig';
import { type AiOrganizationSettingsModel } from '../ee/models/AiOrganizationSettingsModel';
import type { ServiceAccountModel } from '../ee/models/ServiceAccountModel';
import { AppGenerateService } from '../ee/services/AppGenerateService/AppGenerateService';
import { PreAggregateMaterializationService } from '../ee/services/PreAggregateMaterializationService/PreAggregateMaterializationService';
import { seedPlaygroundContent } from '../ee/services/ProjectService/seedPlaygroundContent';
import { seedPlaygroundMetricsTrees } from '../ee/services/ProjectService/seedPlaygroundMetricsTrees';
import Logger from '../logging/logger';
import { ModelRepository } from '../models/ModelRepository';
import PrometheusMetrics from '../prometheus/PrometheusMetrics';
import type { UtilRepository } from '../utils/UtilRepository';
import { AdminNotificationService } from './AdminNotificationService/AdminNotificationService';
import { AgentConnectionApprovalService } from './AgentConnectionApprovalService/AgentConnectionApprovalService';
import { AgentPermissionService } from './AgentPermissionService/AgentPermissionService';
import { areOrganizationGroupsAvailable } from './AgentPermissionService/groupsAvailable';
import {
    AiAccessService,
    type AgentResultReadAccess,
} from './AiAccessService/AiAccessService';
import { SnowflakeAgentClientResolver } from './AiAccessService/SnowflakeAgentClientResolver';
import { AiServiceAccountService } from './AiServiceAccountService/AiServiceAccountService';
import { AnalyticsService } from './AnalyticsService/AnalyticsService';
import { AsyncQueryService } from './AsyncQueryService/AsyncQueryService';
import { ComposeEngineClient } from './AsyncQueryService/ComposeEngineClient';
import { QueryCompletionNotifier } from './AsyncQueryService/QueryCompletionNotifier';
import { AwsWebIdentityService } from './AwsWebIdentityService';
import { BaseService } from './BaseService';
import { BigqueryWorkloadIdentityService } from './BigqueryWorkloadIdentityService';
import { CatalogService } from './CatalogService/CatalogService';
import { CiService } from './CiService/CiService';
import { CoderService } from './CoderService/CoderService';
import { CommentService } from './CommentService/CommentService';
import { createCommentNotificationLoader } from './CommentService/createCommentNotificationLoader';
import { ComposerChartService } from './ComposerChartService/ComposerChartService';
import { ContentAsCodeWritebackService } from './ContentAsCodeWritebackService/ContentAsCodeWritebackService';
import { ContentService } from './ContentService/ContentService';
import { ContentVerificationService } from './ContentVerificationService';
import { CsvService } from './CsvService/CsvService';
import { DashboardService } from './DashboardService/DashboardService';
import { DeployService } from './DeployService';
import { DeprecatedApiUsageService } from './DeprecatedApiUsageService/DeprecatedApiUsageService';
import { DirectAccessFeatureGate } from './DirectAccess/DirectAccessFeatureGate';
import { DirectAccessService } from './DirectAccess/DirectAccessService';
import { DocumentService } from './DocumentService/DocumentService';
import { DownloadFileService } from './DownloadFileService/DownloadFileService';
import { EmailWhitelabelService } from './EmailWhitelabelService/EmailWhitelabelService';
import { FavoritesService } from './FavoritesService/FavoritesService';
import { FeatureFlagService } from './FeatureFlag/FeatureFlagService';
import { FunnelService } from './FunnelService/FunnelService';
import { GdriveService } from './GdriveService/GdriveService';
import { GithubAppService } from './GithubAppService/GithubAppService';
import { GitIntegrationService } from './GitIntegrationService/GitIntegrationService';
import { GitlabAppService } from './GitlabAppService/GitlabAppService';
import { GroupsService } from './GroupService';
import { HeadlessBrowserService } from './HeadlessBrowserService';
import { HealthService } from './HealthService/HealthService';
import { InstanceBrandService } from './InstanceBrandService/InstanceBrandService';
import { InviteRenewalAuthorization } from './InviteRenewalAuthorization';
import { JiraAppService } from './JiraAppService/JiraAppService';
import { LearnSandboxService } from './LearnSandboxService/LearnSandboxService';
import { LicenseService } from './LicenseService/LicenseService';
import { LightdashAnalyticsService } from './LightdashAnalyticsService/LightdashAnalyticsService';
import { LinearAppService } from './LinearAppService/LinearAppService';
import { MetricsExplorerService } from './MetricsExplorerService/MetricsExplorerService';
import { MobileAppService } from './MobileAppService/MobileAppService';
import { MobileSignInService } from './MobileSignInService/MobileSignInService';
import { EmailChannel } from './NotificationsService/channels/EmailChannel';
import { NotificationsService } from './NotificationsService/NotificationsService';
import { createDashboardTileLoader } from './NotificationsService/subjects/createDashboardTileLoader';
import { ManagedSignInService } from './OAuthService/managedSignIn/ManagedSignInService';
import { OAuthService } from './OAuthService/OAuthService';
import { OrganizationAccessService } from './OrganizationAccessService/OrganizationAccessService';
import { OrganizationBrandService } from './OrganizationBrandService/OrganizationBrandService';
import { OrganizationDesignService } from './OrganizationDesignService/OrganizationDesignService';
import { OrganizationDomainVerificationService } from './OrganizationDomainVerificationService/OrganizationDomainVerificationService';
import { OrganizationService } from './OrganizationService/OrganizationService';
import { OrganizationSettingsService } from './OrganizationSettingsService/OrganizationSettingsService';
import { OrganizationSsoService } from './OrganizationSsoService/OrganizationSsoService';
import { PermissionsService } from './PermissionsService/PermissionsService';
import { PersistentDownloadFileService } from './PersistentDownloadFileService/PersistentDownloadFileService';
import { PersonalAccessTokenService } from './PersonalAccessTokenService';
import { PinningService } from './PinningService/PinningService';
import { PivotTableService } from './PivotTableService/PivotTableService';
import { ProjectCompileLogService } from './ProjectCompileLogService/ProjectCompileLogService';
import { ProjectDbtSourcesService } from './ProjectDbtSourcesService';
import { ProjectParametersService } from './ProjectParametersService';
import { isAnalyticsProjectAvailable } from './ProjectService/analyticsProject/analyticsProjectAvailability';
import { ProjectService } from './ProjectService/ProjectService';
import { provisionTrainingProject } from './ProjectService/provisionTrainingProject';
import { PromoteService } from './PromoteService/PromoteService';
import { PromptService } from './PromptService/PromptService';
import { OidcTokenVerifier } from './ProvisioningService/oidcTokenVerifier';
import { ProvisioningService } from './ProvisioningService/ProvisioningService';
import { PullRequestsService } from './PullRequestsService/PullRequestsService';
import { QuerySourceRegistry } from './QuerySourceService/QuerySourceRegistry';
import { QuerySourceService } from './QuerySourceService/QuerySourceService';
import type { ReadinessService } from './ReadinessService/ReadinessService';
import { RecentContentService } from './RecentContentService/RecentContentService';
import { RenameService } from './RenameService/RenameService';
import { RolesService } from './RolesService/RolesService';
import { SavedChartService } from './SavedChartsService/SavedChartService';
import { SavedSqlService } from './SavedSqlService/SavedSqlService';
import { notifySchedulerFailure } from './SchedulerService/SchedulerNotifications';
import { SchedulerService } from './SchedulerService/SchedulerService';
import { SearchService } from './SearchService/SearchService';
import { ShareService } from './ShareService/ShareService';
import { SlackIntegrationService } from './SlackIntegrationService/SlackIntegrationService';
import { SlackService } from './SlackService/SlackService';
import { SpacePermissionService } from './SpaceService/SpacePermissionService';
import { SpaceService } from './SpaceService/SpaceService';
import { SpotlightService } from './SpotlightService/SpotlightService';
import { SshKeyPairService } from './SshKeyPairService';
import { UnfurlService } from './UnfurlService/UnfurlService';
import { UserAttributesService } from './UserAttributesService/UserAttributesService';
import { UserService } from './UserService';
import { ValidationService } from './ValidationService/ValidationService';
import { SnowflakeAgentSignInCredentialResolver } from './WarehouseClientFactory/resolvers/SnowflakeAgentSignInCredentialResolver';
import { WarehouseConnectionBindingService } from './WarehouseConnectionBindingService/WarehouseConnectionBindingService';
import { WarehouseConnectionService } from './WarehouseConnectionService/WarehouseConnectionService';
import { WarehouseConnectionSwitchService } from './WarehouseConnectionSwitchService/WarehouseConnectionSwitchService';
import { WarehouseConnectService } from './WarehouseConnectService/WarehouseConnectService';
/**
 * Interface outlining all services available under the `ServiceRepository`. Add new services to
 * this list (in alphabetical order, please!) to have typescript help ensure you've updated the
 * service repository correctly.
 */
interface ServiceManifest {
    adminNotificationService: AdminNotificationService;
    analyticsService: AnalyticsService;
    commentService: CommentService;
    csvService: CsvService;
    dashboardService: DashboardService;
    directAccessFeatureGate: DirectAccessFeatureGate;
    directAccessService: DirectAccessService;
    documentService: DocumentService;
    deployService: DeployService;
    downloadFileService: DownloadFileService;
    favoritesService: FavoritesService;
    gitIntegrationService: GitIntegrationService;
    ciService: CiService;
    pullRequestsService: PullRequestsService;
    githubAppService: GithubAppService;
    gitlabAppService: GitlabAppService;
    jiraAppService: JiraAppService;
    learnSandboxService: LearnSandboxService;
    linearAppService: LinearAppService;
    gdriveService: GdriveService;
    groupService: GroupsService;
    headlessBrowserService: HeadlessBrowserService;
    healthService: HealthService;
    instanceBrandService: InstanceBrandService;
    licenseService: LicenseService;
    notificationService: NotificationsService;
    managedSignInService: ManagedSignInService;
    provisioningService: ProvisioningService;
    oauthService: OAuthService;

    organizationDesignService: OrganizationDesignService;
    organizationBrandService: OrganizationBrandService;
    organizationService: OrganizationService;
    organizationSettingsService: OrganizationSettingsService;
    organizationSsoService: OrganizationSsoService;
    organizationDomainVerificationService: OrganizationDomainVerificationService;
    emailWhitelabelService: EmailWhitelabelService;
    organizationAccessService: OrganizationAccessService;
    preAggregateMaterializationService: PreAggregateMaterializationService;
    persistentDownloadFileService: PersistentDownloadFileService;
    personalAccessTokenService: PersonalAccessTokenService;
    pinningService: PinningService;
    pivotTableService: PivotTableService;
    aiAccessService: AiAccessService;
    agentPermissionService: AgentPermissionService;
    agentConnectionGrantService: AgentConnectionGrantService;
    agentConnectionApprovalService: AgentConnectionApprovalService;
    agentConnectionService: AgentConnectionService;
    aiServiceAccountService: AiServiceAccountService;
    projectService: ProjectService;
    promptService: PromptService;
    savedChartService: SavedChartService;
    schedulerService: SchedulerService;
    searchService: SearchService;
    shareService: ShareService;
    slackIntegrationService: SlackIntegrationService;
    sshKeyPairService: SshKeyPairService;
    awsWebIdentityService: AwsWebIdentityService;
    bigqueryWorkloadIdentityService: BigqueryWorkloadIdentityService;
    spacePermissionService: SpacePermissionService;
    spaceService: SpaceService;
    unfurlService: UnfurlService;
    userAttributesService: UserAttributesService;
    userService: UserService;
    validationService: ValidationService;
    mobileAppService: MobileAppService;
    warehouseConnectService: WarehouseConnectService;
    mobileSignInService: MobileSignInService;
    catalogService: CatalogService;
    metricsExplorerService: MetricsExplorerService;
    promoteService: PromoteService;
    savedSqlService: SavedSqlService;
    composerChartService: ComposerChartService;
    contentService: ContentService;
    recentContentService: RecentContentService;
    contentVerificationService: ContentVerificationService;
    coderService: CoderService;
    contentAsCodeWritebackService: ContentAsCodeWritebackService;
    deprecatedApiUsageService: DeprecatedApiUsageService;
    featureFlagService: FeatureFlagService;
    funnelService: FunnelService;
    spotlightService: SpotlightService;
    lightdashAnalyticsService: LightdashAnalyticsService;
    asyncQueryService: AsyncQueryService;
    queryCompletionNotifier: QueryCompletionNotifier;
    querySourceService: QuerySourceService;
    renameService: RenameService;
    projectParametersService: ProjectParametersService;
    projectDbtSourcesService: ProjectDbtSourcesService;
    warehouseConnectionService: WarehouseConnectionService;
    warehouseConnectionSwitchService: WarehouseConnectionSwitchService;
    warehouseConnectionBindingService: WarehouseConnectionBindingService;
    projectCompileLogService: ProjectCompileLogService;
    permissionsService: PermissionsService;
    /** An implementation signature for these services are not available at this stage */
    analyticsProjectService: unknown;
    aiWritebackService: unknown;
    aiDeepResearchService: unknown;
    homepageRecommendedActionSkipsService: unknown;
    semanticStudioService: unknown;
    semanticStudioCheckoutService: unknown;
    semanticStudioChatService: unknown;
    incrementalDbtCompileService: unknown;
    aiAgentReviewNotificationService: unknown;
    writebackPreviewService: unknown;
    appGenerateService: unknown;
    externalSourceService: unknown;
    embedService: unknown;
    aiService: unknown;
    aiAgentCoderService: unknown;
    projectHomepageService: unknown;
    contentReviewRequestService: unknown;
    contentReviewNotificationService: unknown;
    aiAgentService: unknown;
    aiAgentToolsService: unknown;
    aiAgentAdminService: unknown;
    aiAgentDocumentService: unknown;
    aiThreadFileService: unknown;
    aiAgentSkillService: unknown;
    aiAgentReviewClassifierService: unknown;
    aiRouterService: unknown;
    aiOrganizationSettingsService: unknown;
    aiCreditService: unknown;
    schedulerAiAugmentationService: unknown;
    dataAppAnalysisService: unknown;
    appStateService: unknown;
    projectContextService: unknown;
    roadmapService: unknown;
    billingService: unknown;
    releasesService: unknown;
    securityContactsService: unknown;
    scimService: unknown;
    releaseHighlightsService: unknown;
    supportService: unknown;
    cacheService: unknown;
    serviceAccountService: unknown;
    externalConnectionService: unknown;
    liveSourceService: unknown;
    externalConnectionCoderService: unknown;
    liveSourceCoderService: unknown;
    instanceConfigurationService: unknown;
    managedAgentService: unknown;
    mobilePushNotificationService: unknown;
    mcpService: unknown;
    rolesService: RolesService;
    slackService: SlackService;
}

/**
 * Enforces the presence of getter methods for all services declared in the manifest.
 */
type ServiceFactoryMethod<T extends ServiceManifest> = {
    [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K];
};

type ServiceProvider<T extends ServiceManifest> = (providerArgs: {
    repository: ServiceRepository;
    context: OperationContext;
    models: ModelRepository;
    utils: UtilRepository;
    clients: ClientRepository;
    prometheusMetrics?: PrometheusMetrics;
}) => T[keyof T];

/**
 * Structure for describing service providers:
 *
 *   <serviceName> -> providerMethod
 */
export type ServiceProviderMap<T extends ServiceManifest = ServiceManifest> =
    Partial<{
        [K in keyof T]: ServiceProvider<T>;
    }>;

/**
 * Placeholder ServiceRepository context.
 *
 * The OperationContext object is created alongside the ServiceRepository, and shares
 * its lifetime with a unit of work/single operation - for example, a single
 * request thread.
 *
 * OperationContext can be subclassed to provide additional functionality for specific
 * types of operations, if necessary.
 */
export class OperationContext extends BaseService {
    public readonly operationId: string;

    public readonly lightdashAnalytics: LightdashAnalytics;

    public readonly lightdashConfig: LightdashConfig;

    constructor({
        operationId,
        lightdashAnalytics,
        lightdashConfig,
    }: {
        operationId: string;
        lightdashAnalytics: LightdashAnalytics;
        lightdashConfig: LightdashConfig;
    }) {
        super();
        this.operationId = operationId;
        this.lightdashAnalytics = lightdashAnalytics;
        this.lightdashConfig = lightdashConfig;
    }
}

/**
 * Intermediate abstract class used to enforce service factory methods via the `ServiceFactoryMethod`
 * type. We need this extra thin layer to ensure we are statically aware of all members.
 */
abstract class ServiceRepositoryBase {
    /**
     * Container for service provider overrides. Providers can be defined when instancing
     * the service repository, and take precedence when instancing the given service.
     *
     * Providers receive an instance of the current OperationContext, and the parent
     * ServiceRepository instance.
     *
     * new ServiceRepository({
     *    serviceProviders: {
     *      projectService: ({ repository, context }) => {
     *          return new ProjectServiceOverride(...);
     *      }
     *    }
     * })
     *
     * NOTE: This exact implementation is temporary, and is likely to be adjusted soon
     * as part of the dependency injection rollout.
     */
    protected providers: ServiceProviderMap;

    /**
     * See @type OperationContext
     */
    protected readonly context: OperationContext;

    protected clients: ClientRepository;

    protected models: ModelRepository;

    protected readonly utils: UtilRepository;

    protected readonly prometheusMetrics?: PrometheusMetrics;

    protected readonly readinessService?: Pick<
        ReadinessService,
        'getReadiness'
    >;

    constructor({
        serviceProviders,
        context,
        clients,
        models,
        utils,
        prometheusMetrics,
        readinessService,
    }: {
        serviceProviders?: ServiceProviderMap<ServiceManifest>;
        context: OperationContext;
        clients: ClientRepository;
        models: ModelRepository;
        utils: UtilRepository;
        prometheusMetrics?: PrometheusMetrics;
        readinessService?: Pick<ReadinessService, 'getReadiness'>;
    }) {
        this.providers = serviceProviders ?? {};
        this.context = context;
        this.clients = clients;
        this.models = models;
        this.utils = utils;
        this.prometheusMetrics = prometheusMetrics;
        this.readinessService = readinessService;
    }
}

/**
 * Bare service repository class, which acts as a container for all existing
 * services, and as a point to share instantiation and common logic.
 *
 * If you need to access a service, you should do it through an instance of this
 * repository - ideally one that you accessed through a controller, or otherwise
 * via dependency injection.
 *
 */
export class ServiceRepository
    extends ServiceRepositoryBase
    implements ServiceFactoryMethod<ServiceManifest>
{
    /**
     * Holds memoized instances of services after their initial instantiation:
     */
    protected serviceInstances: Partial<ServiceManifest> = {};

    public getAdminNotificationService(): AdminNotificationService {
        return this.getService(
            'adminNotificationService',
            () =>
                new AdminNotificationService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    emailClient: this.clients.getEmailClient(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    projectModel: this.models.getProjectModel(),
                    userModel: this.models.getUserModel(),
                }),
        );
    }

    public getAnalyticsService(): AnalyticsService {
        return this.getService(
            'analyticsService',
            () =>
                new AnalyticsService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    analyticsModel: this.models.getAnalyticsModel(),
                    downloadAuditModel: this.models.getDownloadAuditModel(),
                    projectModel: this.models.getProjectModel(),
                    csvService: this.getCsvService(),
                }),
        );
    }

    public getDocumentService(): DocumentService {
        return this.getService(
            'documentService',
            () =>
                new DocumentService({
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    analyticsModel: this.models.getAnalyticsModel(),
                    appModel: this.models.getAppModel(),
                    contentVerificationModel:
                        this.models.getContentVerificationModel(),
                    directAccessService: this.getDirectAccessService(),
                    documentModel: this.models.getDocumentModel(),
                    spaceModel: this.models.getSpaceModel(),
                    projectService: this.getProjectService(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    projectModel: this.models.getProjectModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    spacePermissionService: this.getSpacePermissionService(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                }),
        );
    }

    public getCommentService(): CommentService {
        return this.getService(
            'commentService',
            () =>
                new CommentService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    dashboardModel: this.models.getDashboardModel(),
                    commentModel: this.models.getCommentModel(),
                    notificationsModel: this.models.getNotificationsModel(),
                    notificationsService: this.getNotificationService(),
                    userModel: this.models.getUserModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                }),
        );
    }

    public getCsvService(): CsvService {
        return this.getService(
            'csvService',
            () =>
                new CsvService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectService: this.getProjectService(),
                    userModel: this.models.getUserModel(),
                    fileStorageClient: this.clients.getFileStorageClient(),
                    dashboardModel: this.models.getDashboardModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    downloadFileModel: this.models.getDownloadFileModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    projectModel: this.models.getProjectModel(),
                    pivotTableService: this.getPivotTableService(),
                    persistentDownloadFileService:
                        this.getPersistentDownloadFileService(),
                }),
        );
    }

    public getDashboardService(): DashboardService {
        return this.getService(
            'dashboardService',
            () =>
                new DashboardService({
                    projectService: this.getProjectService(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    dashboardModel: this.models.getDashboardModel(),
                    spaceModel: this.models.getSpaceModel(),
                    analyticsModel: this.models.getAnalyticsModel(),
                    pinnedListModel: this.models.getPinnedListModel(),
                    schedulerModel: this.models.getSchedulerModel(),
                    searchModel: this.models.getSearchModel(),
                    schedulerService: this.getSchedulerService(),
                    savedChartModel: this.models.getSavedChartModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    composerChartModel: this.models.getComposerChartModel(),
                    savedChartService: this.getSavedChartService(),
                    projectModel: this.models.getProjectModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    contentAsCodeProjectSettingsModel:
                        this.models.getContentAsCodeProjectSettingsModel(),
                    contentAsCodeSnapshotModel:
                        this.models.getContentAsCodeSnapshotModel(),
                    contentDraftModel: this.models.getContentDraftModel(),
                    slackClient: this.clients.getSlackClient(),
                    catalogModel: this.models.getCatalogModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    getComposerChartService: () =>
                        this.getComposerChartService(),
                    contentVerificationModel:
                        this.models.getContentVerificationModel(),
                }),
        );
    }

    public getDeployService(): DeployService {
        return this.getService(
            'deployService',
            () =>
                new DeployService({
                    deploySessionModel: this.models.getDeploySessionModel(),
                    projectModel: this.models.getProjectModel(),
                    projectService: this.getProjectService(),
                    schedulerClient: this.clients.getSchedulerClient(),
                }),
        );
    }

    public getDownloadFileService(): DownloadFileService {
        return this.getService(
            'downloadFileService',
            () =>
                new DownloadFileService({
                    lightdashConfig: this.context.lightdashConfig,
                    downloadFileModel: this.models.getDownloadFileModel(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getGitIntegrationService(): GitIntegrationService {
        return this.getService(
            'gitIntegrationService',
            () =>
                new GitIntegrationService({
                    lightdashConfig: this.context.lightdashConfig,
                    savedChartModel: this.models.getSavedChartModel(),
                    projectModel: this.models.getProjectModel(),
                    projectDbtSourcesModel:
                        this.models.getProjectDbtSourcesModel(),
                    spaceModel: this.models.getSpaceModel(),
                    githubAppInstallationsModel:
                        this.models.getGithubAppInstallationsModel(),
                    githubAppService: this.getGithubAppService(),
                    pullRequestsModel: this.models.getPullRequestsModel(),
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getCiService(): CiService {
        return this.getService(
            'ciService',
            () =>
                new CiService({
                    projectModel: this.models.getProjectModel(),
                    githubAppInstallationsModel:
                        this.models.getGithubAppInstallationsModel(),
                    githubClient: {
                        getInstallationToken,
                        getPullRequest,
                        listCheckRunsForRef,
                        mergePullRequest,
                        closePullRequest,
                        getPullRequestDiff,
                        getCommitDiff,
                    },
                }),
        );
    }

    public getPullRequestsService(): PullRequestsService {
        return this.getService(
            'pullRequestsService',
            () =>
                new PullRequestsService({
                    lightdashConfig: this.context.lightdashConfig,
                    pullRequestsModel: this.models.getPullRequestsModel(),
                    gitIntegrationService: this.getGitIntegrationService(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getGithubAppService(): GithubAppService {
        return this.getService(
            'githubAppService',
            () =>
                new GithubAppService({
                    githubAppInstallationsModel:
                        this.models.getGithubAppInstallationsModel(),
                    gitUserCredentialsModel:
                        this.models.getGitUserCredentialsModel(),
                    userModel: this.models.getUserModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getGitlabAppService(): GitlabAppService {
        return this.getService(
            'gitlabAppService',
            () =>
                new GitlabAppService({
                    gitlabAppInstallationsModel:
                        this.models.getGitlabAppInstallationsModel(),
                    userModel: this.models.getUserModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getLinearAppService(): LinearAppService {
        return this.getService(
            'linearAppService',
            () =>
                new LinearAppService({
                    linearAppInstallationsModel:
                        this.models.getLinearAppInstallationsModel(),
                    encryptionUtil: this.utils.getEncryptionUtil(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics, // pragma: allowlist secret
                }),
        );
    }

    public getJiraAppService(): JiraAppService {
        return this.getService(
            'jiraAppService',
            () =>
                new JiraAppService({
                    jiraAppInstallationsModel:
                        this.models.getJiraAppInstallationsModel(),
                    encryptionUtil: this.utils.getEncryptionUtil(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics, // pragma: allowlist secret
                }),
        );
    }

    public getGdriveService(): GdriveService {
        return this.getService(
            'gdriveService',
            () =>
                new GdriveService({
                    googleDriveClient: this.clients.getGoogleDriveClient(),
                    lightdashConfig: this.context.lightdashConfig,
                    projectService: this.getProjectService(),
                    userModel: this.models.getUserModel(),
                    userOAuthGrantsModel: this.models.getUserOAuthGrantsModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getGroupService(): GroupsService {
        return this.getService(
            'groupService',
            () =>
                new GroupsService({
                    serviceAccountModel: this.providers.serviceAccountService
                        ? this.models.getServiceAccountModel<ServiceAccountModel>()
                        : undefined,
                    analytics: this.context.lightdashAnalytics,
                    groupsModel: this.models.getGroupsModel(),
                    projectModel: this.models.getProjectModel(),
                    featureFlagService: this.getFeatureFlagService(),
                }),
        );
    }

    public getHeadlessBrowserService(): HeadlessBrowserService {
        return this.getService(
            'headlessBrowserService',
            () =>
                new HeadlessBrowserService({
                    headlessBrowserLoginGrantModel:
                        this.models.getHeadlessBrowserLoginGrantModel(),
                }),
        );
    }

    public getHealthService(): HealthService {
        return this.getService(
            'healthService',
            () =>
                new HealthService({
                    lightdashConfig: this.context.lightdashConfig,
                    licenseService: this.getLicenseService(),
                    organizationModel: this.models.getOrganizationModel(),
                    migrationModel: this.models.getMigrationModel(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    readinessService: this.readinessService,
                    learnSandboxService: this.getLearnSandboxService(),
                    instanceBrandService: this.getInstanceBrandService(),
                }),
        );
    }

    public getInstanceBrandService(): InstanceBrandService {
        return this.getService(
            'instanceBrandService',
            () => new InstanceBrandService(),
        );
    }

    public getNotificationService(): NotificationsService {
        return this.getService(
            'notificationService',
            () =>
                new NotificationsService({
                    notificationsModel: this.models.getNotificationsModel(),
                    notificationPreferencesModel:
                        this.models.getNotificationPreferencesModel(),
                    userModel: this.models.getUserModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    loaders: {
                        subjects: {
                            dashboardTile: createDashboardTileLoader({
                                dashboardModel: this.models.getDashboardModel(),
                                spacePermissionService:
                                    this.getSpacePermissionService(),
                            }),
                        },
                        categories: {
                            [NotificationCategory.COMMENTS]:
                                createCommentNotificationLoader({
                                    commentModel: this.models.getCommentModel(),
                                    userModel: this.models.getUserModel(),
                                }),
                        },
                    },
                    channels: {
                        [NotificationChannelId.EMAIL]: new EmailChannel({
                            emailClient: this.clients.getEmailClient(),
                            siteUrl: this.context.lightdashConfig.siteUrl,
                        }),
                    },
                }),
        );
    }

    public getManagedSignInService(): ManagedSignInService {
        return this.getService(
            'managedSignInService',
            () =>
                new ManagedSignInService({
                    lightdashConfig: this.context.lightdashConfig,
                    organizationSsoModel: this.models.getOrganizationSsoModel(),
                    managedSignInModel: this.models.getManagedSignInModel(),
                    getUserService: () => this.getUserService(),
                }),
        );
    }

    public getProvisioningService(): ProvisioningService {
        return this.getService(
            'provisioningService',
            () =>
                new ProvisioningService({
                    lightdashConfig: this.context.lightdashConfig,
                    userModel: this.models.getUserModel(),
                    emailModel: this.models.getEmailModel(),
                    managedSignInModel: this.models.getManagedSignInModel(),
                    organizationAllowedEmailDomainsModel:
                        this.models.getOrganizationAllowedEmailDomainsModel(),
                    getOrganizationService: () => this.getOrganizationService(),
                    verifier: new OidcTokenVerifier(),
                    emailClient: this.clients.getEmailClient(),
                    analytics: this.context.lightdashAnalytics,
                    provisionedOrganizationModel:
                        this.models.getProvisionedOrganizationModel(),
                }),
        );
    }

    public getOauthService(): OAuthService {
        return this.getService(
            'oauthService',
            () =>
                new OAuthService({
                    userModel: this.models.getUserModel(),
                    oauthModel: this.models.getOauthModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    getManagedSignInService: () =>
                        this.getManagedSignInService(),
                    getMobileSignInService: () => this.getMobileSignInService(),
                }),
        );
    }

    public getMobileSignInService(): MobileSignInService {
        return this.getService(
            'mobileSignInService',
            () =>
                new MobileSignInService({
                    lightdashConfig: this.context.lightdashConfig,
                    mobileSignInCodeModel:
                        this.models.getMobileSignInCodeModel(),
                    mobileAppLinkModel: this.models.getMobileAppLinkModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    userModel: this.models.getUserModel(),
                    oauthModel: this.models.getOauthModel(),
                    getUserService: () => this.getUserService(),
                    getProjectService: () => this.getProjectService(),
                    getMobilePushNotificationService: () =>
                        this.getMobilePushNotificationService(),
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getOrganizationDesignService(): OrganizationDesignService {
        return this.getService(
            'organizationDesignService',
            () =>
                new OrganizationDesignService({
                    lightdashConfig: this.context.lightdashConfig,
                    organizationDesignModel:
                        this.models.getOrganizationDesignModel(),
                }),
        );
    }

    public getOrganizationService(): OrganizationService {
        return this.getService(
            'organizationService',
            () =>
                new OrganizationService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            this.context.lightdashConfig,
                            this.getLicenseService(),
                        ),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    organizationModel: this.models.getOrganizationModel(),
                    projectModel: this.models.getProjectModel(),
                    onboardingModel: this.models.getOnboardingModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    userModel: this.models.getUserModel(),
                    organizationAllowedEmailDomainsModel:
                        this.models.getOrganizationAllowedEmailDomainsModel(),
                    groupsModel: this.models.getGroupsModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    rolesModel: this.models.getRolesModel(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                }),
        );
    }

    public getOrganizationAccessService(): OrganizationAccessService {
        return this.getService(
            'organizationAccessService',
            () =>
                new OrganizationAccessService({
                    featureFlagService: this.getFeatureFlagService(),
                }),
        );
    }

    public getOrganizationSsoService(): OrganizationSsoService {
        return this.getService(
            'organizationSsoService',
            () =>
                new OrganizationSsoService({
                    lightdashConfig: this.context.lightdashConfig,
                    organizationSsoModel: this.models.getOrganizationSsoModel(),
                    organizationAllowedEmailDomainsModel:
                        this.models.getOrganizationAllowedEmailDomainsModel(),
                    organizationDomainVerificationModel:
                        this.models.getOrganizationDomainVerificationModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    userModel: this.models.getUserModel(),
                }),
        );
    }

    public getOrganizationDomainVerificationService(): OrganizationDomainVerificationService {
        return this.getService(
            'organizationDomainVerificationService',
            () =>
                new OrganizationDomainVerificationService({
                    lightdashConfig: this.context.lightdashConfig,
                    organizationDomainVerificationModel:
                        this.models.getOrganizationDomainVerificationModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    emailClient: this.clients.getEmailClient(),
                }),
        );
    }

    public getEmailWhitelabelService(): EmailWhitelabelService {
        return this.getService(
            'emailWhitelabelService',
            () =>
                new EmailWhitelabelService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    organizationEmailDomainModel:
                        this.models.getOrganizationEmailDomainModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    emailClient: this.clients.getEmailClient(),
                }),
        );
    }

    public getOrganizationSettingsService(): OrganizationSettingsService {
        return this.getService(
            'organizationSettingsService',
            () =>
                new OrganizationSettingsService({
                    lightdashConfig: this.context.lightdashConfig,
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                }),
        );
    }

    public getPermissionsService(): PermissionsService {
        return this.getService(
            'permissionsService',
            () =>
                new PermissionsService({
                    dashboardModel: this.models.getDashboardModel(),
                }),
        );
    }

    public getPersistentDownloadFileService(): PersistentDownloadFileService {
        return this.getService(
            'persistentDownloadFileService',
            () =>
                new PersistentDownloadFileService({
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    getProjectService: () => this.getProjectService(),
                    lightdashConfig: this.context.lightdashConfig,
                    persistentDownloadFileModel:
                        this.models.getPersistentDownloadFileModel(),
                    fileStorageClient: this.clients.getFileStorageClient(),
                    uploadsFileStorageClient: this.context.lightdashConfig
                        .uploads.s3
                        ? this.clients.getUploadsFileStorageClient()
                        : null,
                }),
        );
    }

    public getPreAggregateMaterializationService(): PreAggregateMaterializationService {
        return this.getService(
            'preAggregateMaterializationService',
            () =>
                new PreAggregateMaterializationService({
                    lightdashConfig: this.context.lightdashConfig,
                    preAggregateModel: this.models.getPreAggregateModel(),
                    projectModel: this.models.getProjectModel(),
                    queryHistoryModel: this.models.getQueryHistoryModel(),
                    asyncQueryService: this.getAsyncQueryService(),
                    analytics: this.context.lightdashAnalytics,
                    preAggregateResultsStorageClient:
                        this.clients.getPreAggregateResultsFileStorageClient(),
                    prometheusMetrics: this.prometheusMetrics,
                }),
        );
    }

    public getPersonalAccessTokenService(): PersonalAccessTokenService {
        return this.getService(
            'personalAccessTokenService',
            () =>
                new PersonalAccessTokenService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    personalAccessTokenModel:
                        this.models.getPersonalAccessTokenModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    userService: this.getUserService(),
                }),
        );
    }

    public getPinningService(): PinningService {
        return this.getService(
            'pinningService',
            () =>
                new PinningService({
                    documentService: this.getDocumentService(),
                    dashboardModel: this.models.getDashboardModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    spaceModel: this.models.getSpaceModel(),
                    pinnedListModel: this.models.getPinnedListModel(),
                    resourceViewItemModel:
                        this.models.getResourceViewItemModel(),
                    projectModel: this.models.getProjectModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    directAccessService: this.getDirectAccessService(),
                }),
        );
    }

    public getPivotTableService(): PivotTableService {
        return this.getService(
            'pivotTableService',
            () =>
                new PivotTableService({
                    lightdashConfig: this.context.lightdashConfig,
                    fileStorageClient: this.clients.getFileStorageClient(),
                    downloadFileModel: this.models.getDownloadFileModel(),
                    persistentDownloadFileService:
                        this.getPersistentDownloadFileService(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                }),
        );
    }

    public getAnalyticsProjectService<
        AnalyticsProjectServiceImplT,
    >(): AnalyticsProjectServiceImplT {
        return this.getService('analyticsProjectService');
    }

    public getAiServiceAccountService(): AiServiceAccountService {
        return this.getService(
            'aiServiceAccountService',
            () =>
                new AiServiceAccountService({
                    analytics: this.context.lightdashAnalytics,
                    aiServiceAccountCredentialsModel:
                        this.models.getAiServiceAccountCredentialsModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    projectModel: this.models.getProjectModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    projectService: this.getProjectService(),
                }),
        );
    }

    public getAgentConnectionApprovalService(): AgentConnectionApprovalService {
        return this.getService(
            'agentConnectionApprovalService',
            () =>
                new AgentConnectionApprovalService({
                    reviewModel:
                        this.models.getAgentConnectionApprovalReadModel(),
                    agentPermissionService: this.getAgentPermissionService(),
                    siteUrl: this.context.lightdashConfig.siteUrl,
                    model: this.models.getAgentConnectionApprovalRequestModel(),
                    userModel: this.models.getUserModel(),
                    projectModel: this.models.getProjectModel(),
                    oauthModel: this.models.getOauthModel(),
                    featureFlags: this.models.getFeatureFlagModel(),
                }),
        );
    }

    public getAgentConnectionService(): AgentConnectionService {
        return this.getService(
            'agentConnectionService',
            () =>
                new AgentConnectionService({
                    model: this.models.getAgentConnectionGrantModel(),
                    userModel: this.models.getUserModel(),
                    projectModel: this.models.getProjectModel(),
                    featureFlags: this.models.getFeatureFlagModel(),
                    getAgentPermissionService: () =>
                        this.getAgentPermissionService(),
                }),
        );
    }

    public getAgentConnectionGrantService(): AgentConnectionGrantService {
        return this.getService(
            'agentConnectionGrantService',
            () =>
                new AgentConnectionGrantService({
                    userModel: this.models.getUserModel(),
                    getAgentPermissionService: () =>
                        this.getAgentPermissionService(),
                    model: this.models.getAgentConnectionGrantModel(),
                    featureFlags: this.models.getFeatureFlagModel(),
                    resourceResolver: new AgentConnectionGrantResourceResolver({
                        deploySessionModel: this.models.getDeploySessionModel(),
                        projectModel: this.models.getProjectModel(),
                        savedSqlModel: this.models.getSavedSqlModel(),
                        savedChartModel: this.models.getSavedChartModel(),
                        dashboardModel: this.models.getDashboardModel(),
                        schedulerModel: this.models.getSchedulerModel(),
                        queryHistoryModel: this.models.getQueryHistoryModel(),
                    }),
                }),
        );
    }

    public getAgentPermissionService(): AgentPermissionService {
        return this.getService(
            'agentPermissionService',
            () =>
                new AgentPermissionService({
                    resolveResourceProjectUuid: async ({ type, uuid }) => {
                        const resolvers = {
                            dashboard: () =>
                                this.models
                                    .getDashboardModel()
                                    .getSummaryByUuid(uuid),
                            saved_chart: () =>
                                this.models
                                    .getSavedChartModel()
                                    .getSummary(uuid),
                            space: () => this.models.getSpaceModel().get(uuid),
                            query: () =>
                                this.models
                                    .getQueryHistoryModel()
                                    .getByQueryUuid(uuid),
                        };
                        return (await resolvers[type]())?.projectUuid ?? null;
                    },
                    areGroupsAvailable: () =>
                        areOrganizationGroupsAvailable({
                            isLicensed: () =>
                                this.getLicenseService().getLicenseStatus()
                                    .valid,
                        }),
                    groupsModel: this.models.getGroupsModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    agentCapabilityPolicyModel:
                        this.models.getAgentCapabilityPolicyModel(),
                    projectModel: this.models.getProjectModel(),
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                }),
        );
    }

    public getAiAccessService(): AiAccessService {
        return this.getService(
            'aiAccessService',
            () =>
                new AiAccessService({
                    getAgentResultReadAccess: () =>
                        this.providers.aiAgentService != null
                            ? this.getAiAgentService<AgentResultReadAccess>()
                            : null,
                    getAgentConnectionGrantService: () =>
                        this.getAgentConnectionGrantService(),
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                    getWarehouseClientFactory: () =>
                        this.getProjectService().warehouseClientFactory,
                    aiServiceAccountCredentialsModel:
                        this.models.getAiServiceAccountCredentialsModel(),
                    analytics: this.context.lightdashAnalytics,
                    userWarehouseCredentialsModel:
                        this.models.getUserWarehouseCredentialsModel(),
                    agentSignInCredentialResolver:
                        new SnowflakeAgentSignInCredentialResolver({
                            lightdashConfig: this.context.lightdashConfig,
                            projectModel: this.models.getProjectModel(),
                            warehouseConnectionModel:
                                this.models.getWarehouseConnectionModel(),
                            logger: Logger,
                            featureFlagModel: this.models.getFeatureFlagModel(),
                            refreshTokenRotation:
                                this.models.getRefreshTokenRotation(),
                            snowflakeAgentClientResolver:
                                new SnowflakeAgentClientResolver({
                                    lightdashConfig:
                                        this.context.lightdashConfig,
                                    organizationSnowflakeAgentClientModel:
                                        this.models.getOrganizationSnowflakeAgentClientModel(),
                                }),
                            userWarehouseCredentialsModel:
                                this.models.getUserWarehouseCredentialsModel(),
                        }),
                    lightdashConfig: this.context.lightdashConfig,
                    organizationAgentIdentityRulesModel:
                        this.models.getOrganizationAgentIdentityRulesModel(),
                    organizationAgentIdentitySettingsModel:
                        this.models.getOrganizationAgentIdentitySettingsModel(),
                    organizationSnowflakeAgentClientModel:
                        this.models.getOrganizationSnowflakeAgentClientModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    projectModel: this.models.getProjectModel(),
                    queryHistoryModel: this.models.getQueryHistoryModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    userModel: this.models.getUserModel(),
                }),
        );
    }

    public getProjectService(): ProjectService {
        return this.getService(
            'projectService',
            () =>
                new ProjectService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            this.context.lightdashConfig,
                            this.getLicenseService(),
                        ),
                    dbtSourceRefCatalogModel:
                        this.models.getDbtSourceRefCatalogModel(),
                    getAgentConnectionGrantService: () =>
                        this.getAgentConnectionGrantService(),
                    refreshTokenRotation: this.models.getRefreshTokenRotation(),
                    aiAccessService: this.getAiAccessService(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    projectDbtSourcesModel:
                        this.models.getProjectDbtSourcesModel(),
                    preAggregateModel: this.models.getPreAggregateModel(),
                    onboardingModel: this.models.getOnboardingModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    jobModel: this.models.getJobModel(),
                    emailClient: this.clients.getEmailClient(),
                    spaceModel: this.models.getSpaceModel(),
                    documentModel: this.models.getDocumentModel(),
                    sshKeyPairModel: this.models.getSshKeyPairModel(),
                    userAttributesModel: this.models.getUserAttributesModel(),
                    s3CacheClient: this.clients.getS3CacheClient(),
                    analyticsModel: this.models.getAnalyticsModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    userWarehouseCredentialsModel:
                        this.models.getUserWarehouseCredentialsModel(),
                    warehouseAvailableTablesModel:
                        this.models.getWarehouseAvailableTablesModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    warehouseConnectionCompileModel:
                        this.models.getWarehouseConnectionCompileModel(),
                    warehouseConnectionTablesModel:
                        this.models.getWarehouseConnectionTablesModel(),
                    warehouseConnectionIdentityModel:
                        this.models.getWarehouseConnectionIdentityModel(),
                    emailModel: this.models.getEmailModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    natsClient: this.clients.getNatsClient(),
                    downloadFileModel: this.models.getDownloadFileModel(),
                    fileStorageClient: this.clients.getFileStorageClient(),
                    groupsModel: this.models.getGroupsModel(),
                    tagsModel: this.models.getTagsModel(),
                    catalogModel: this.models.getCatalogModel(),
                    contentModel: this.models.getContentModel(),
                    encryptionUtil: this.utils.getEncryptionUtil(),
                    userModel: this.models.getUserModel(),
                    userOAuthGrantsModel: this.models.getUserOAuthGrantsModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    projectParametersModel:
                        this.models.getProjectParametersModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    projectCompileLogModel:
                        this.models.getProjectCompileLogModel(),
                    adminNotificationService:
                        this.getAdminNotificationService(),
                    permissionsService: this.getPermissionsService(),
                    spacePermissionService: this.getSpacePermissionService(),
                    directAccessService: this.getDirectAccessService(),
                    contentVerificationModel:
                        this.models.getContentVerificationModel(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                    githubAppInstallationsModel:
                        this.models.getGithubAppInstallationsModel(),
                    // Lazy accessor (not the instance) to duplicate the
                    // upstream project's data apps when a preview is created.
                    // AppGenerateService depends on ProjectService, so
                    // resolving it eagerly here would cycle. Only wired when EE
                    // license is active; core builds resolve undefined and skip
                    // data-app duplication.
                    getAppGenerateService: () =>
                        this.providers.appGenerateService
                            ? this.getAppGenerateService<AppGenerateService>()
                            : undefined,
                    // Core has no data apps. EE replaces this provider with a
                    // capability resolver backed by AppGenerateService.
                    getDataAppCustomSqlProvenance: async () => ({
                        tableCalculations: new Set(),
                        customDimensions: new Set(),
                        additionalMetrics: new Set(),
                    }),
                    // Enable Learn (CS-257). Core seeds the space, charts,
                    // dashboard, pins, comment and categories; EE overrides
                    // this to add the data app, agent and research run.
                    provisionTrainingProject: ({ user, projectService }) =>
                        provisionTrainingProject({
                            user,
                            projectService,
                            projectModel: this.models.getProjectModel(),
                            onboardingModel: this.models.getOnboardingModel(),
                            catalogService: this.getCatalogService(),
                            analytics: this.context.lightdashAnalytics,
                            seedTrainingMetricsTrees: ({
                                projectUuid,
                                user: seedUser,
                                content,
                            }) =>
                                seedPlaygroundMetricsTrees({
                                    projectUuid,
                                    userUuid: seedUser.userUuid,
                                    content,
                                    catalogModel: this.models.getCatalogModel(),
                                }),
                            seedTrainingContent: ({
                                projectUuid,
                                user: seedUser,
                                content,
                            }) =>
                                seedPlaygroundContent({
                                    projectUuid,
                                    user: seedUser,
                                    content,
                                    publicSpace: true,
                                    spaceModel: this.models.getSpaceModel(),
                                    savedChartModel:
                                        this.models.getSavedChartModel(),
                                    dashboardModel:
                                        this.models.getDashboardModel(),
                                    pinnedListModel:
                                        this.models.getPinnedListModel(),
                                    commentModel: this.models.getCommentModel(),
                                    tagsModel: this.models.getTagsModel(),
                                }),
                        }),
                }),
        );
    }

    public getPromptService(): PromptService {
        return this.getService(
            'promptService',
            () =>
                new PromptService({
                    analytics: this.context.lightdashAnalytics,
                    lightdashConfig: this.context.lightdashConfig,
                }),
        );
    }

    private composeEngineClient: ComposeEngineClient | null = null;

    // One engine per process; enterprise wiring injects this same instance
    public getComposeEngineClient(): ComposeEngineClient {
        if (!this.composeEngineClient) {
            this.composeEngineClient = new ComposeEngineClient({
                lightdashConfig: this.context.lightdashConfig,
                prometheusMetrics: this.prometheusMetrics,
            });
        }
        return this.composeEngineClient;
    }

    public getQueryCompletionNotifier(): QueryCompletionNotifier {
        return this.getService(
            'queryCompletionNotifier',
            () =>
                new QueryCompletionNotifier(
                    this.context.lightdashConfig.natsWorker.enabled
                        ? this.clients.getNatsClient()
                        : undefined,
                ),
        );
    }

    public getAsyncQueryService(): AsyncQueryService {
        return this.getService(
            'asyncQueryService',
            () =>
                new AsyncQueryService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            this.context.lightdashConfig,
                            this.getLicenseService(),
                        ),
                    dbtSourceRefCatalogModel:
                        this.models.getDbtSourceRefCatalogModel(),
                    refreshTokenRotation: this.models.getRefreshTokenRotation(),
                    aiAccessService: this.getAiAccessService(),
                    getDocumentService: () => this.getDocumentService(),
                    getUnfurlService: () => this.getUnfurlService(),
                    getComposerChartService: () =>
                        this.getComposerChartService(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    contentDraftModel: this.models.getContentDraftModel(),
                    projectModel: this.models.getProjectModel(),
                    projectDbtSourcesModel:
                        this.models.getProjectDbtSourcesModel(),
                    preAggregateModel: this.models.getPreAggregateModel(),
                    onboardingModel: this.models.getOnboardingModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    jobModel: this.models.getJobModel(),
                    emailClient: this.clients.getEmailClient(),
                    spaceModel: this.models.getSpaceModel(),
                    documentModel: this.models.getDocumentModel(),
                    sshKeyPairModel: this.models.getSshKeyPairModel(),
                    userAttributesModel: this.models.getUserAttributesModel(),
                    s3CacheClient: this.clients.getS3CacheClient(),
                    analyticsModel: this.models.getAnalyticsModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    userWarehouseCredentialsModel:
                        this.models.getUserWarehouseCredentialsModel(),
                    warehouseAvailableTablesModel:
                        this.models.getWarehouseAvailableTablesModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    warehouseConnectionCompileModel:
                        this.models.getWarehouseConnectionCompileModel(),
                    warehouseConnectionTablesModel:
                        this.models.getWarehouseConnectionTablesModel(),
                    warehouseConnectionIdentityModel:
                        this.models.getWarehouseConnectionIdentityModel(),
                    emailModel: this.models.getEmailModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    queryCompletionNotifier: this.getQueryCompletionNotifier(),
                    natsClient: this.clients.getNatsClient(),
                    downloadFileModel: this.models.getDownloadFileModel(),
                    fileStorageClient: this.clients.getFileStorageClient(),
                    groupsModel: this.models.getGroupsModel(),
                    tagsModel: this.models.getTagsModel(),
                    catalogModel: this.models.getCatalogModel(),
                    contentModel: this.models.getContentModel(),
                    encryptionUtil: this.utils.getEncryptionUtil(),
                    userModel: this.models.getUserModel(),
                    userOAuthGrantsModel: this.models.getUserOAuthGrantsModel(),
                    queryHistoryModel: this.models.getQueryHistoryModel(),
                    downloadAuditModel: this.models.getDownloadAuditModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    resultsStorageClient:
                        this.clients.getResultsFileStorageClient(),
                    composeEngineClient: this.getComposeEngineClient(),
                    getQuerySourceService: () => this.getQuerySourceService(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    projectParametersModel:
                        this.models.getProjectParametersModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    pivotTableService: this.getPivotTableService(),
                    prometheusMetrics: this.prometheusMetrics,
                    permissionsService: this.getPermissionsService(),
                    persistentDownloadFileService:
                        this.getPersistentDownloadFileService(),
                    organizationAccessService:
                        this.getOrganizationAccessService(),
                    projectCompileLogModel:
                        this.models.getProjectCompileLogModel(),
                    adminNotificationService:
                        this.getAdminNotificationService(),
                    spacePermissionService: this.getSpacePermissionService(),
                    directAccessService: this.getDirectAccessService(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                    getDataAppCustomSqlProvenance: async () => ({
                        tableCalculations: new Set(),
                        customDimensions: new Set(),
                        additionalMetrics: new Set(),
                    }),
                }),
        );
    }

    public getQuerySourceService(): QuerySourceService {
        return this.getService('querySourceService', () => {
            const registry = QuerySourceRegistry.withBuiltInSources({
                asyncQueryService: this.getAsyncQueryService(),
                projectService: this.getProjectService(),
                lightdashConfig: this.context.lightdashConfig,
            });

            return new QuerySourceService({
                analytics: this.context.lightdashAnalytics,
                getAsyncQueryService: () => this.getAsyncQueryService(),
                getAgentPermissionService: () =>
                    this.getAgentPermissionService(),
                projectModel: this.models.getProjectModel(),
                queryHistoryModel: this.models.getQueryHistoryModel(),
                featureFlagModel: this.models.getFeatureFlagModel(),
                registry,
            });
        });
    }

    public getSavedChartService(): SavedChartService {
        return this.getService(
            'savedChartService',
            () =>
                new SavedChartService({
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    analytics: this.context.lightdashAnalytics,
                    lightdashConfig: this.context.lightdashConfig,
                    projectModel: this.models.getProjectModel(),
                    getProjectService: () => this.getProjectService(),
                    savedChartModel: this.models.getSavedChartModel(),
                    spaceModel: this.models.getSpaceModel(),
                    analyticsModel: this.models.getAnalyticsModel(),
                    pinnedListModel: this.models.getPinnedListModel(),
                    schedulerModel: this.models.getSchedulerModel(),
                    schedulerService: this.getSchedulerService(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    slackClient: this.clients.getSlackClient(),
                    dashboardModel: this.models.getDashboardModel(),
                    catalogModel: this.models.getCatalogModel(),
                    permissionsService: this.getPermissionsService(),
                    googleDriveClient: this.clients.getGoogleDriveClient(),
                    userService: this.getUserService(),
                    spacePermissionService: this.getSpacePermissionService(),
                    contentVerificationModel:
                        this.models.getContentVerificationModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    contentAsCodeProjectSettingsModel:
                        this.models.getContentAsCodeProjectSettingsModel(),
                    contentAsCodeSnapshotModel:
                        this.models.getContentAsCodeSnapshotModel(),
                    contentDraftModel: this.models.getContentDraftModel(),
                }),
        );
    }

    public getSchedulerService(): SchedulerService {
        return this.getService(
            'schedulerService',
            () =>
                new SchedulerService({
                    sendSchedulerNotice: (notice, channel) =>
                        notifySchedulerFailure(
                            {
                                notificationsModel:
                                    this.models.getNotificationsModel(),
                                serviceAccountModel: this.providers
                                    .serviceAccountService
                                    ? this.models.getServiceAccountModel<ServiceAccountModel>()
                                    : undefined,
                                organizationMemberProfileModel:
                                    this.models.getOrganizationMemberProfileModel(),
                                emailModel: this.models.getEmailModel(),
                                slackClient: this.clients.getSlackClient(),
                                emailClient: this.clients.getEmailClient(),
                            },
                            notice,
                            channel,
                        ),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    schedulerModel: this.models.getSchedulerModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    appModel: this.models.getAppModel(),
                    projectModel: this.models.getProjectModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    slackClient: this.clients.getSlackClient(),
                    emailClient: this.clients.getEmailClient(),
                    userModel: this.models.getUserModel(),
                    googleDriveClient: this.clients.getGoogleDriveClient(),
                    userService: this.getUserService(),
                    jobModel: this.models.getJobModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    // Resolved per call: AppGenerateService is EE-only and
                    // resolving it eagerly here could cycle.
                    getAppVersionDataReferences: this.providers
                        .appGenerateService
                        ? (appUuid, version) =>
                              this.getAppGenerateService<AppGenerateService>().getVersionDataReferences(
                                  appUuid,
                                  version,
                              )
                        : undefined,
                }),
        );
    }

    public getSearchService(): SearchService {
        return this.getService(
            'searchService',
            () =>
                new SearchService({
                    documentService: this.getDocumentService(),
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    searchModel: this.models.getSearchModel(),
                    spaceModel: this.models.getSpaceModel(),
                    userAttributesModel: this.models.getUserAttributesModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    // Only wired when EE license is active. Core builds get
                    // undefined and SearchService drops data apps from results.
                    appGenerateService: this.providers.appGenerateService
                        ? this.getAppGenerateService<AppGenerateService>()
                        : undefined,
                }),
        );
    }

    public getShareService(): ShareService {
        return this.getService(
            'shareService',
            () =>
                new ShareService({
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    shareModel: this.models.getShareModel(),
                }),
        );
    }

    public getAwsWebIdentityService(): AwsWebIdentityService {
        return this.getService(
            'awsWebIdentityService',
            () =>
                new AwsWebIdentityService({
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    awsWebIdentityAudienceModel:
                        this.models.getAwsWebIdentityAudienceModel(),
                    awsWebIdentityResolver:
                        this.models.getProjectModel().awsWebIdentity,
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getBigqueryWorkloadIdentityService(): BigqueryWorkloadIdentityService {
        return this.getService(
            'bigqueryWorkloadIdentityService',
            () =>
                new BigqueryWorkloadIdentityService({
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    projectModel: this.models.getProjectModel(),
                    bigqueryWorkloadIdentityResolver:
                        this.models.getProjectModel().bigqueryWorkloadIdentity,
                }),
        );
    }

    public getSshKeyPairService(): SshKeyPairService {
        return this.getService(
            'sshKeyPairService',
            () =>
                new SshKeyPairService({
                    sshKeyPairModel: this.models.getSshKeyPairModel(),
                }),
        );
    }

    public getSlackIntegrationService(): SlackIntegrationService {
        return this.getService(
            'slackIntegrationService',
            () =>
                new SlackIntegrationService({
                    analytics: this.context.lightdashAnalytics,
                    slackAuthenticationModel:
                        this.models.getSlackAuthenticationModel(),
                    slackClient: this.clients.getSlackClient(),
                }),
        );
    }

    public getDirectAccessFeatureGate(): DirectAccessFeatureGate {
        return this.getService(
            'directAccessFeatureGate',
            () => new DirectAccessFeatureGate(this.getLicenseService()),
        );
    }

    public getDirectAccessService(): DirectAccessService {
        return this.getService(
            'directAccessService',
            () =>
                new DirectAccessService({
                    directAccessModel: this.models.getDirectAccessModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    directAccessFeatureGate: this.getDirectAccessFeatureGate(),
                    appAccessModel: this.models.getAppAccessModel(),
                    documentAccessModel: this.models.getDocumentAccessModel(),
                    dashboardAccessModel: this.models.getDashboardAccessModel(),
                    savedChartAccessModel:
                        this.models.getSavedChartAccessModel(),
                    savedSqlAccessModel: this.models.getSavedSqlAccessModel(),
                }),
        );
    }

    public getSpacePermissionService(): SpacePermissionService {
        return this.getService(
            'spacePermissionService',
            () =>
                new SpacePermissionService({
                    spaceModel: this.models.getSpaceModel(),
                    spacePermissionModel: this.models.getSpacePermissionModel(),
                    appAccessModel: this.models.getAppAccessModel(),
                    documentAccessModel: this.models.getDocumentAccessModel(),
                    dashboardAccessModel: this.models.getDashboardAccessModel(),
                    savedChartAccessModel:
                        this.models.getSavedChartAccessModel(),
                    savedSqlAccessModel: this.models.getSavedSqlAccessModel(),
                    directAccessFeatureGate: this.getDirectAccessFeatureGate(),
                }),
        );
    }

    public getSpaceService(): SpaceService {
        return this.getService(
            'spaceService',
            () =>
                new SpaceService({
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    analytics: this.context.lightdashAnalytics,
                    lightdashConfig: this.context.lightdashConfig,
                    projectModel: this.models.getProjectModel(),
                    spaceModel: this.models.getSpaceModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    pinnedListModel: this.models.getPinnedListModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    savedChartService: this.getSavedChartService(),
                    dashboardService: this.getDashboardService(),
                    serviceAccountModel: this.providers.serviceAccountService
                        ? this.models.getServiceAccountModel<ServiceAccountModel>()
                        : undefined,
                    // Only wired when EE license is active. Core builds get
                    // undefined and the delete cascade skips apps.
                    appGenerateService: this.providers.appGenerateService
                        ? this.getAppGenerateService<AppGenerateService>()
                        : undefined,
                }),
        );
    }

    public getUnfurlService(): UnfurlService {
        return this.getService(
            'unfurlService',
            () =>
                new UnfurlService({
                    lightdashConfig: this.context.lightdashConfig,
                    dashboardModel: this.models.getDashboardModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    appModel: this.models.getAppModel(),
                    shareModel: this.models.getShareModel(),
                    fileStorageClient: this.clients.getFileStorageClient(),
                    projectModel: this.models.getProjectModel(),
                    slackUnfurlImageModel:
                        this.models.getSlackUnfurlImageModel(),
                    slackClient: this.clients.getSlackClient(),
                    analytics: this.context.lightdashAnalytics,
                    slackAuthenticationModel:
                        this.models.getSlackAuthenticationModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    headlessBrowserLoginGrantModel:
                        this.models.getHeadlessBrowserLoginGrantModel(),
                    sessionModel: this.models.getSessionModel(),
                    documentModel: this.models.getDocumentModel(),
                    documentService: this.getDocumentService(),
                    userModel: this.models.getUserModel(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                    persistentDownloadFileService:
                        this.getPersistentDownloadFileService(),
                }),
        );
    }

    public getUserAttributesService(): UserAttributesService {
        return this.getService(
            'userAttributesService',
            () =>
                new UserAttributesService({
                    analytics: this.context.lightdashAnalytics,
                    serviceAccountModel: this.providers.serviceAccountService
                        ? this.models.getServiceAccountModel<ServiceAccountModel>()
                        : undefined,
                    userAttributesModel: this.models.getUserAttributesModel(),
                    groupsModel: this.models.getGroupsModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                }),
        );
    }

    public getUserService(): UserService {
        return this.getService(
            'userService',
            () =>
                new UserService({
                    snowflakeAgentClientResolver:
                        new SnowflakeAgentClientResolver({
                            lightdashConfig: this.context.lightdashConfig,
                            organizationSnowflakeAgentClientModel:
                                this.models.getOrganizationSnowflakeAgentClientModel(),
                        }),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    inviteLinkModel: this.models.getInviteLinkModel(),
                    userModel: this.models.getUserModel(),
                    userOAuthGrantsModel: this.models.getUserOAuthGrantsModel(),
                    groupsModel: this.models.getGroupsModel(),
                    sessionModel: this.models.getSessionModel(),
                    emailModel: this.models.getEmailModel(),
                    openIdIdentityModel: this.models.getOpenIdIdentityModel(),
                    passwordResetLinkModel:
                        this.models.getPasswordResetLinkModel(),
                    pendingSignupModel: this.models.getPendingSignupModel(),
                    authRateLimitModel: this.models.getAuthRateLimitModel(),
                    emailClient: this.clients.getEmailClient(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    personalAccessTokenModel:
                        this.models.getPersonalAccessTokenModel(),
                    organizationAllowedEmailDomainsModel:
                        this.models.getOrganizationAllowedEmailDomainsModel(),
                    organizationSsoModel: this.models.getOrganizationSsoModel(),
                    organizationSettingsModel:
                        this.models.getOrganizationSettingsModel(),
                    userWarehouseCredentialsModel:
                        this.models.getUserWarehouseCredentialsModel(),
                    warehouseAvailableTablesModel:
                        this.models.getWarehouseAvailableTablesModel(),
                    projectModel: this.models.getProjectModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    userAvatarModel: this.models.getUserAvatarModel(),
                    userOnboardingModel: this.models.getUserOnboardingModel(),
                    userLearnProgressModel:
                        this.models.getUserLearnProgressModel(),
                    rolesModel: this.models.getRolesModel(),
                    inviteRenewalAuthorization: new InviteRenewalAuthorization({
                        rolesModel: this.models.getRolesModel(),
                        userModel: this.models.getUserModel(),
                        projectModel: this.models.getProjectModel(),
                        spacePermissionModel:
                            this.models.getSpacePermissionModel(),
                        spacePermissionService:
                            this.getSpacePermissionService(),
                        directAccessService: this.getDirectAccessService(),
                    }),
                }),
        );
    }

    public getValidationService(): ValidationService {
        return this.getService(
            'validationService',
            () =>
                new ValidationService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    appModel: this.models.getAppModel(),
                    projectModel: this.models.getProjectModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    validationModel: this.models.getValidationModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    spaceModel: this.models.getSpaceModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    spacePermissionService: this.getSpacePermissionService(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                }),
        );
    }

    public getMobileAppService(): MobileAppService {
        return this.getService(
            'mobileAppService',
            () =>
                new MobileAppService({
                    mobileAppLinkModel: this.models.getMobileAppLinkModel(),
                    analytics: this.context.lightdashAnalytics,
                    lightdashConfig: this.context.lightdashConfig,
                }),
        );
    }

    public getWarehouseConnectService(): WarehouseConnectService {
        return this.getService(
            'warehouseConnectService',
            () =>
                new WarehouseConnectService({
                    warehouseConnectCodeModel:
                        this.models.getWarehouseConnectCodeModel(),
                    encryptionUtil: this.utils.getEncryptionUtil(),
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getContentAsCodeWritebackService(): ContentAsCodeWritebackService {
        return this.getService(
            'contentAsCodeWritebackService',
            () =>
                new ContentAsCodeWritebackService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    gitIntegrationService: this.getGitIntegrationService(),
                    coderService: this.getCoderService(),
                    contentAsCodeProjectSettingsModel:
                        this.models.getContentAsCodeProjectSettingsModel(),
                    contentAsCodeSnapshotModel:
                        this.models.getContentAsCodeSnapshotModel(),
                    contentAsCodeWritebackModel:
                        this.models.getContentAsCodeWritebackModel(),
                    contentDraftModel: this.models.getContentDraftModel(),
                    userModel: this.models.getUserModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                }),
        );
    }

    public getCoderService(): CoderService {
        return this.getService(
            'coderService',
            () =>
                new CoderService({
                    serviceAccountModel: this.providers.serviceAccountService
                        ? this.models.getServiceAccountModel<ServiceAccountModel>()
                        : undefined,
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    appModel: this.models.getAppModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    spaceModel: this.models.getSpaceModel(),
                    schedulerModel: this.models.getSchedulerModel(),
                    schedulerService: this.getSchedulerService(),
                    savedChartService: this.getSavedChartService(),
                    dashboardService: this.getDashboardService(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    promoteService: this.getPromoteService(),
                    spacePermissionService: this.getSpacePermissionService(),
                    contentAsCodeSnapshotModel:
                        this.models.getContentAsCodeSnapshotModel(),
                    contentAsCodeProjectSettingsModel:
                        this.models.getContentAsCodeProjectSettingsModel(),
                    contentVerificationModel:
                        this.models.getContentVerificationModel(),
                    projectService: this.getProjectService(),
                    groupsModel: this.models.getGroupsModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    userModel: this.models.getUserModel(),
                    directAccessService: this.getDirectAccessService(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    composerChartModel: this.models.getComposerChartModel(),
                    composerChartService: this.getComposerChartService(),
                    // Lazy accessor: AppGenerateService depends on
                    // CoderService, so resolving it eagerly here would cycle.
                    // Core builds resolve undefined and data-app slug renames
                    // stay unsupported.
                    getAppGenerateService: () =>
                        this.providers.appGenerateService
                            ? this.getAppGenerateService<AppGenerateService>()
                            : undefined,
                }),
        );
    }

    public getCatalogService(): CatalogService {
        return this.getService(
            'catalogService',
            () =>
                new CatalogService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    userAttributesModel: this.models.getUserAttributesModel(),
                    catalogModel: this.models.getCatalogModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    spaceModel: this.models.getSpaceModel(),
                    tagsModel: this.models.getTagsModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                }),
        );
    }

    public getMetricsExplorerService(): MetricsExplorerService {
        return this.getService(
            'metricsExplorerService',
            () =>
                new MetricsExplorerService({
                    projectService: this.getProjectService(),
                    asyncQueryService: this.getAsyncQueryService(),
                    catalogService: this.getCatalogService(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getPromoteService(): PromoteService {
        return this.getService(
            'promoteService',
            () =>
                new PromoteService({
                    agentActionLogModel: this.models.getAgentActionLogModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    spaceModel: this.models.getSpaceModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    appModel: this.models.getAppModel(),
                    getDocumentService: () => this.getDocumentService(),
                    composerChartModel: this.models.getComposerChartModel(),
                    getComposerChartService: () =>
                        this.getComposerChartService(),
                    // Lazy accessor (not the instance) to promote embedded data
                    // apps during dashboard promotion. AppGenerateService depends
                    // on PromoteService, so resolving it eagerly here would cycle.
                    // Only wired when EE license is active; core builds resolve
                    // undefined and reject DATA_APP tile promotion with an error.
                    getAppGenerateService: () =>
                        this.providers.appGenerateService
                            ? this.getAppGenerateService<AppGenerateService>()
                            : undefined,
                }),
        );
    }

    public getRenameService(): RenameService {
        return this.getService(
            'renameService',
            () =>
                new RenameService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    schedulerModel: this.models.getSchedulerModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                }),
        );
    }

    public getComposerChartService(): ComposerChartService {
        return this.getService(
            'composerChartService',
            () =>
                new ComposerChartService({
                    composerChartModel: this.models.getComposerChartModel(),
                    appModel: this.models.getAppModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    projectParametersModel:
                        this.models.getProjectParametersModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    queryHistoryModel: this.models.getQueryHistoryModel(),
                    getQuerySourceService: () => this.getQuerySourceService(),
                    getAsyncQueryService: () => this.getAsyncQueryService(),
                    lightdashConfig: this.context.lightdashConfig,
                }),
        );
    }

    public getSavedSqlService(): SavedSqlService {
        return this.getService(
            'savedSqlService',
            () =>
                new SavedSqlService({
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    savedSqlModel: this.models.getSavedSqlModel(),
                    schedulerClient: this.clients.getSchedulerClient(),
                    schedulerModel: this.models.getSchedulerModel(),
                    analyticsModel: this.models.getAnalyticsModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    warehouseConnectionIdentityModel:
                        this.models.getWarehouseConnectionIdentityModel(),
                }),
        );
    }

    public getRecentContentService(): RecentContentService {
        return this.getService(
            'recentContentService',
            () =>
                new RecentContentService({
                    recentContentModel: this.models.getRecentContentModel(),
                    projectModel: this.models.getProjectModel(),
                    contentService: this.getContentService(),
                }),
        );
    }

    public getLearnSandboxService(): LearnSandboxService {
        return this.getService(
            'learnSandboxService',
            () =>
                new LearnSandboxService({
                    lightdashConfig: this.context.lightdashConfig,
                    learnWorkspaceModel: this.models.getLearnWorkspaceModel(),
                    projectModel: this.models.getProjectModel(),
                    personalAccessTokenService:
                        this.getPersonalAccessTokenService(),
                    userService: this.getUserService(),
                    schedulerClient: this.clients.getSchedulerClient(),
                }),
        );
    }

    public getContentService(): ContentService {
        return this.getService(
            'contentService',
            () =>
                new ContentService({
                    documentService: this.getDocumentService(),
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    contentModel: this.models.getContentModel(),
                    spaceModel: this.models.getSpaceModel(),
                    spaceService: this.getSpaceService(),
                    dashboardService: this.getDashboardService(),
                    savedChartService: this.getSavedChartService(),
                    savedSqlService: this.getSavedSqlService(),
                    spacePermissionService: this.getSpacePermissionService(),
                    directAccessService: this.getDirectAccessService(),
                    validationModel: this.models.getValidationModel(),
                    // Only wired when EE license is active. Core builds get
                    // undefined and fail DATA_APP moves with a clear error.
                    appMoveService: this.providers.appGenerateService
                        ? this.getAppGenerateService<BulkActionable<Knex>>()
                        : undefined,
                    appGenerateService: this.providers.appGenerateService
                        ? this.getAppGenerateService<AppGenerateService>()
                        : undefined,
                    featureFlagModel: this.models.getFeatureFlagModel(),
                    composerChartService: this.getComposerChartService(),
                }),
        );
    }

    public getContentVerificationService(): ContentVerificationService {
        return this.getService(
            'contentVerificationService',
            () =>
                new ContentVerificationService({
                    contentVerificationModel:
                        this.models.getContentVerificationModel(),
                    projectModel: this.models.getProjectModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                }),
        );
    }

    public getFavoritesService(): FavoritesService {
        return this.getService(
            'favoritesService',
            () =>
                new FavoritesService({
                    analytics: this.context.lightdashAnalytics,
                    userFavoritesModel: this.models.getUserFavoritesModel(),
                    documentService: this.getDocumentService(),
                    projectModel: this.models.getProjectModel(),
                    spaceModel: this.models.getSpaceModel(),
                    spacePermissionService: this.getSpacePermissionService(),
                    directAccessService: this.getDirectAccessService(),
                    savedChartModel: this.models.getSavedChartModel(),
                    dashboardModel: this.models.getDashboardModel(),
                    appModel: this.models.getAppModel(),
                }),
        );
    }

    public getDeprecatedApiUsageService(): DeprecatedApiUsageService {
        return this.getService(
            'deprecatedApiUsageService',
            () =>
                new DeprecatedApiUsageService({
                    deprecatedRouteUsageModel:
                        this.models.getDeprecatedRouteUsageModel(),
                }),
        );
    }

    public getFeatureFlagService(): FeatureFlagService {
        return this.getService(
            'featureFlagService',
            () =>
                new FeatureFlagService({
                    lightdashConfig: this.context.lightdashConfig,
                    featureFlagModel: this.models.getFeatureFlagModel(),
                }),
        );
    }

    public getFunnelService(): FunnelService {
        return this.getService(
            'funnelService',
            () =>
                new FunnelService({
                    analytics: this.context.lightdashAnalytics,
                    lightdashConfig: this.context.lightdashConfig,
                    projectModel: this.models.getProjectModel(),
                    projectService: this.getProjectService(),
                }),
        );
    }

    public getAiWritebackService<
        AiWritebackServiceImplT,
    >(): AiWritebackServiceImplT {
        return this.getService('aiWritebackService');
    }

    public getAiDeepResearchService<
        AiDeepResearchServiceImplT,
    >(): AiDeepResearchServiceImplT {
        return this.getService('aiDeepResearchService');
    }

    public getWritebackPreviewService<
        WritebackPreviewServiceImplT,
    >(): WritebackPreviewServiceImplT {
        return this.getService('writebackPreviewService');
    }

    public getAppGenerateService<
        AppGenerateServiceImplT,
    >(): AppGenerateServiceImplT {
        return this.getService('appGenerateService');
    }

    public getExternalSourceService<
        ExternalSourceServiceImplT,
    >(): ExternalSourceServiceImplT {
        return this.getService('externalSourceService');
    }

    public getProjectContextService<
        ProjectContextServiceImplT,
    >(): ProjectContextServiceImplT {
        return this.getService('projectContextService');
    }

    public getRoadmapService<RoadmapServiceImplT>(): RoadmapServiceImplT {
        return this.getService('roadmapService');
    }

    public getBillingService<BillingServiceImplT>(): BillingServiceImplT {
        return this.getService('billingService');
    }

    public getReleasesService<ReleasesServiceImplT>(): ReleasesServiceImplT {
        return this.getService('releasesService');
    }

    public getSecurityContactsService<
        SecurityContactsServiceImplT,
    >(): SecurityContactsServiceImplT {
        return this.getService('securityContactsService');
    }

    public getEmbedService<EmbedServiceImplT>(): EmbedServiceImplT {
        return this.getService('embedService');
    }

    public getAiService<AiServiceImplT>(): AiServiceImplT {
        return this.getService('aiService');
    }

    public getProjectHomepageService<
        ProjectHomepageServiceImplT,
    >(): ProjectHomepageServiceImplT {
        return this.getService('projectHomepageService');
    }

    public getContentReviewRequestService<
        ContentReviewRequestServiceImplT,
    >(): ContentReviewRequestServiceImplT {
        return this.getService('contentReviewRequestService');
    }

    public getContentReviewNotificationService<
        ContentReviewNotificationServiceImplT,
    >(): ContentReviewNotificationServiceImplT {
        return this.getService('contentReviewNotificationService');
    }

    public getHomepageRecommendedActionSkipsService<
        HomepageRecommendedActionSkipsServiceImplT,
    >(): HomepageRecommendedActionSkipsServiceImplT {
        return this.getService('homepageRecommendedActionSkipsService');
    }

    public getSemanticStudioService<
        SemanticStudioServiceImplT,
    >(): SemanticStudioServiceImplT {
        return this.getService('semanticStudioService');
    }

    public getSemanticStudioCheckoutService<
        SemanticStudioCheckoutServiceImplT,
    >(): SemanticStudioCheckoutServiceImplT {
        return this.getService('semanticStudioCheckoutService');
    }

    public getSemanticStudioChatService<
        SemanticStudioChatServiceImplT,
    >(): SemanticStudioChatServiceImplT {
        return this.getService('semanticStudioChatService');
    }

    public getIncrementalDbtCompileService<
        IncrementalDbtCompileServiceImplT,
    >(): IncrementalDbtCompileServiceImplT {
        return this.getService('incrementalDbtCompileService');
    }

    public getAiAgentCoderService<
        AiAgentCoderServiceImplT,
    >(): AiAgentCoderServiceImplT {
        return this.getService('aiAgentCoderService');
    }

    public getAiAgentService<AiAgentServiceImplT>(): AiAgentServiceImplT {
        return this.getService('aiAgentService');
    }

    public getInitializedAiAgentService<AiAgentServiceImplT>():
        | AiAgentServiceImplT
        | undefined {
        return this.serviceInstances.aiAgentService as
            | AiAgentServiceImplT
            | undefined;
    }

    public getAiAgentToolsService<
        AiAgentToolsServiceImplT,
    >(): AiAgentToolsServiceImplT {
        return this.getService('aiAgentToolsService');
    }

    public getAiAgentAdminService<
        AiAgentAdminServiceImplT,
    >(): AiAgentAdminServiceImplT {
        return this.getService('aiAgentAdminService');
    }

    public getAiOrganizationSettingsService<
        AiOrganizationSettingsServiceImplT,
    >(): AiOrganizationSettingsServiceImplT {
        return this.getService('aiOrganizationSettingsService');
    }

    public getAiCreditService<AiCreditServiceImplT>(): AiCreditServiceImplT {
        return this.getService('aiCreditService');
    }

    public getSchedulerAiAugmentationService<
        SchedulerAiAugmentationServiceImplT,
    >(): SchedulerAiAugmentationServiceImplT {
        return this.getService('schedulerAiAugmentationService');
    }

    public getDataAppAnalysisService<
        DataAppAnalysisServiceImplT,
    >(): DataAppAnalysisServiceImplT {
        return this.getService('dataAppAnalysisService');
    }

    public getAppStateService<AppStateServiceImplT>(): AppStateServiceImplT {
        return this.getService('appStateService');
    }

    public getAiAgentDocumentService<
        AiAgentDocumentServiceImplT,
    >(): AiAgentDocumentServiceImplT {
        return this.getService('aiAgentDocumentService');
    }

    public getAiThreadFileService<
        AiThreadFileServiceImplT,
    >(): AiThreadFileServiceImplT {
        return this.getService('aiThreadFileService');
    }

    public getAiAgentSkillService<
        AiAgentSkillServiceImplT,
    >(): AiAgentSkillServiceImplT {
        return this.getService('aiAgentSkillService');
    }

    public getAiAgentReviewClassifierService<
        AiAgentReviewClassifierServiceImplT,
    >(): AiAgentReviewClassifierServiceImplT {
        return this.getService('aiAgentReviewClassifierService');
    }

    public getAiAgentReviewNotificationService<
        AiAgentReviewNotificationServiceImplT,
    >(): AiAgentReviewNotificationServiceImplT {
        return this.getService('aiAgentReviewNotificationService');
    }

    public getAiRouterService<AiRouterServiceImplT>(): AiRouterServiceImplT {
        return this.getService('aiRouterService');
    }

    public getRolesService(): RolesService {
        return this.getService(
            'rolesService',
            () =>
                new RolesService({
                    lightdashConfig: this.context.lightdashConfig,
                    licenseService: this.getLicenseService(),
                    analytics: this.context.lightdashAnalytics,
                    rolesModel: this.models.getRolesModel(),
                    userModel: this.models.getUserModel(),
                    organizationModel: this.models.getOrganizationModel(),
                    groupsModel: this.models.getGroupsModel(),
                    projectModel: this.models.getProjectModel(),
                    emailClient: this.clients.getEmailClient(),
                    adminNotificationService:
                        this.getAdminNotificationService(),
                    inviteLinkModel: this.models.getInviteLinkModel(),
                    organizationMemberProfileModel:
                        this.models.getOrganizationMemberProfileModel(),
                    featureFlagModel: this.models.getFeatureFlagModel(),
                }),
        );
    }

    public getScimService<ScimServiceImplT>(): ScimServiceImplT {
        return this.getService('scimService');
    }

    public getOrganizationBrandService(): OrganizationBrandService {
        return this.getService(
            'organizationBrandService',
            () =>
                new OrganizationBrandService({
                    lightdashConfig: this.context.lightdashConfig,
                    organizationBrandModel:
                        this.models.getOrganizationBrandModel(),
                    instanceBrandService: this.getInstanceBrandService(),
                    licenseService: this.getLicenseService(),
                }),
        );
    }

    public getReleaseHighlightsService<ServiceImplT>(): ServiceImplT {
        return this.getService('releaseHighlightsService');
    }

    public getSupportService<SupportServiceImptT>(): SupportServiceImptT {
        return this.getService('supportService');
    }

    public getManagedAgentService<
        ManagedAgentServiceImplT,
    >(): ManagedAgentServiceImplT {
        return this.getService('managedAgentService');
    }

    public getMobilePushNotificationService<
        MobilePushNotificationServiceImplT,
    >(): MobilePushNotificationServiceImplT {
        return this.getService(
            'mobilePushNotificationService',
            () =>
                ({
                    getStatus: () => ({ enabled: false, environments: [] }),
                    registerInstallation: async () => undefined,
                    revokeInstallation: async () => undefined,
                    revokeInstallationsWithoutGrant: async () => undefined,
                    registerLiveActivity: async () => undefined,
                    revokeLiveActivity: async () => undefined,
                    enqueueThreadReconciliation: async () => undefined,
                    sweepLiveActivities: async () => undefined,
                    reconcileLiveActivity: async () => undefined,
                }) as MobilePushNotificationServiceImplT,
        );
    }

    public getMcpService<McpServiceImplT>(): McpServiceImplT {
        return this.getService('mcpService');
    }

    public getSpotlightService(): SpotlightService {
        return this.getService(
            'spotlightService',
            () =>
                new SpotlightService({
                    lightdashConfig: this.context.lightdashConfig,
                    spotlightTableConfigModel:
                        this.models.getSpotlightTableConfigModel(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getLightdashAnalyticsService(): LightdashAnalyticsService {
        return this.getService(
            'lightdashAnalyticsService',
            () =>
                new LightdashAnalyticsService({
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    savedChartModel: this.models.getSavedChartModel(),
                }),
        );
    }

    public getLicenseService(): LicenseService {
        return this.getService(
            'licenseService',
            () =>
                new LicenseService({
                    licenseKey: this.context.lightdashConfig.license.licenseKey,
                }),
        );
    }

    public getCacheService<CacheServiceImplT>(): CacheServiceImplT {
        return this.getService('cacheService');
    }

    public getServiceAccountService<
        ServiceAccountServiceImplT,
    >(): ServiceAccountServiceImplT {
        return this.getService('serviceAccountService');
    }

    public getExternalConnectionService<
        ExternalConnectionServiceImplT,
    >(): ExternalConnectionServiceImplT {
        return this.getService('externalConnectionService');
    }

    public getLiveSourceService<
        LiveSourceServiceImplT,
    >(): LiveSourceServiceImplT {
        return this.getService('liveSourceService');
    }

    public getExternalConnectionCoderService<
        ExternalConnectionCoderServiceImplT,
    >(): ExternalConnectionCoderServiceImplT {
        return this.getService('externalConnectionCoderService');
    }

    public getLiveSourceCoderService<
        LiveSourceCoderServiceImplT,
    >(): LiveSourceCoderServiceImplT {
        return this.getService('liveSourceCoderService');
    }

    public getInstanceConfigurationService<
        InstanceConfigurationServiceImplT,
    >(): InstanceConfigurationServiceImplT {
        return this.getService('instanceConfigurationService');
    }

    public getProjectParametersService(): ProjectParametersService {
        return this.getService(
            'projectParametersService',
            () =>
                new ProjectParametersService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectParametersModel:
                        this.models.getProjectParametersModel(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getProjectDbtSourcesService(): ProjectDbtSourcesService {
        return this.getService(
            'projectDbtSourcesService',
            () =>
                new ProjectDbtSourcesService({
                    lightdashConfig: this.context.lightdashConfig,
                    analytics: this.context.lightdashAnalytics,
                    projectModel: this.models.getProjectModel(),
                    projectDbtSourcesModel:
                        this.models.getProjectDbtSourcesModel(),
                    githubAppInstallationsModel:
                        this.models.getGithubAppInstallationsModel(),
                    featureFlagService: this.getFeatureFlagService(),
                }),
        );
    }

    public getWarehouseConnectionService(): WarehouseConnectionService {
        return this.getService(
            'warehouseConnectionService',
            () =>
                new WarehouseConnectionService({
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    projectModel: this.models.getProjectModel(),
                    userWarehouseCredentialsModel:
                        this.models.getUserWarehouseCredentialsModel(),
                    featureFlagService: this.getFeatureFlagService(),
                    licenseService: this.getLicenseService(),
                    credentialPolicy: this.getProjectService(),
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getWarehouseConnectionSwitchService(): WarehouseConnectionSwitchService {
        return this.getService(
            'warehouseConnectionSwitchService',
            () =>
                new WarehouseConnectionSwitchService({
                    warehouseConnectionSwitchModel:
                        this.models.getWarehouseConnectionSwitchModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    projectModel: this.models.getProjectModel(),
                    featureFlagService: this.getFeatureFlagService(),
                    licenseService: this.getLicenseService(),
                    credentialPolicy: this.getProjectService(),
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getWarehouseConnectionBindingService(): WarehouseConnectionBindingService {
        return this.getService(
            'warehouseConnectionBindingService',
            () =>
                new WarehouseConnectionBindingService({
                    projectModel: this.models.getProjectModel(),
                    warehouseConnectionCompileModel:
                        this.models.getWarehouseConnectionCompileModel(),
                    warehouseConnectionModel:
                        this.models.getWarehouseConnectionModel(),
                    credentialPolicy: this.getProjectService(),
                    analytics: this.context.lightdashAnalytics,
                }),
        );
    }

    public getProjectCompileLogService(): ProjectCompileLogService {
        return this.getService(
            'projectCompileLogService',
            () =>
                new ProjectCompileLogService({
                    projectCompileLogModel:
                        this.models.getProjectCompileLogModel(),
                    projectModel: this.models.getProjectModel(),
                }),
        );
    }

    public getSlackService(): SlackService {
        return this.getService(
            'slackService',
            () =>
                new SlackService({
                    slackClient: this.clients.getSlackClient(),
                    unfurlService: this.getUnfurlService(),
                }),
        );
    }

    /**
     * Handles initializing a service, and taking into account service
     * providers + memoization.
     *
     * If a factory is not provided, and a service provider is not defined,
     * this method throws an error. This should not happen in normal operation.
     */
    private getService<
        K extends keyof ServiceManifest,
        T extends ServiceManifest[K],
    >(serviceName: K, factory?: () => T): T {
        if (this.serviceInstances[serviceName] == null) {
            let serviceInstance: T;

            if (this.providers[serviceName] != null) {
                serviceInstance = this.providers[serviceName]!({
                    repository: this,
                    context: this.context,
                    models: this.models,
                    clients: this.clients,
                    utils: this.utils,
                    prometheusMetrics: this.prometheusMetrics,
                }) as T;
            } else if (factory != null) {
                serviceInstance = factory();
            } else {
                throw new MissingConfigError(
                    `Unable to initialize service '${serviceName}' - no factory or provider.`,
                );
            }

            this.serviceInstances[serviceName] = serviceInstance;
        }

        return this.serviceInstances[serviceName] as T;
    }
}
