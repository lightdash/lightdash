import { Knex } from 'knex';
import { LightdashConfig } from '../config/parseConfig';
import { PreAggregateDailyStatsModel } from '../ee/models/PreAggregateDailyStatsModel';
import { PreAggregateModel } from '../ee/models/PreAggregateModel';
import { BoltSearchService } from '../services/BoltSearchService/BoltSearchService';
import { type UtilRepository } from '../utils/UtilRepository';
import { AgentActionLogModel } from './AgentActionLogModel';
import { AgentCapabilityPolicyModel } from './AgentCapabilityPolicyModel';
import { AgentConnectionApprovalReadModel } from './AgentConnectionApprovalReadModel';
import { AgentConnectionApprovalRequestModel } from './AgentConnectionApprovalRequestModel';
import { AgentConnectionGrantModel } from './AgentConnectionGrantModel';
import { AiServiceAccountCredentialsModel } from './AiServiceAccountCredentialsModel/AiServiceAccountCredentialsModel';
import { AiUsageLedgerModel } from './AiUsageLedgerModel';
import { AnalyticsModel } from './AnalyticsModel';
import { AppAccessModel } from './AppAccessModel';
import { AppModel } from './AppModel';
import { AuthRateLimitModel } from './AuthRateLimitModel';
import { AwsWebIdentityAudienceModel } from './AwsWebIdentityAudienceModel';
import { CatalogModel } from './CatalogModel/CatalogModel';
import { CommentModel } from './CommentModel/CommentModel';
import { ComposerChartModel } from './ComposerChartModel';
import { ContentAsCodeProjectSettingsModel } from './ContentAsCodeProjectSettingsModel';
import { ContentAsCodeSnapshotModel } from './ContentAsCodeSnapshotModel';
import { ContentAsCodeWritebackModel } from './ContentAsCodeWritebackModel';
import { ContentDraftModel } from './ContentDraftModel';
import { ContentModel } from './ContentModel/ContentModel';
import { ContentReviewRequestModel } from './ContentReviewRequestModel';
import { ContentReviewSettingsModel } from './ContentReviewSettingsModel';
import { ContentVerificationModel } from './ContentVerificationModel';
import { DashboardAccessModel } from './DashboardAccessModel';
import { DashboardModel } from './DashboardModel/DashboardModel';
import { PersonalAccessTokenModel } from './DashboardModel/PersonalAccessTokenModel';
import { DbtSourceRefCatalogModel } from './DbtSourceRefCatalogModel';
import { DeploySessionModel } from './DeploySessionModel';
import { DeprecatedRouteUsageModel } from './DeprecatedRouteUsageModel/DeprecatedRouteUsageModel';
import { DirectAccessModel } from './DirectAccessModel';
import { DocumentAccessModel } from './DocumentAccessModel';
import { DocumentModel } from './DocumentModel';
import { DownloadAuditModel } from './DownloadAuditModel';
import { DownloadFileModel } from './DownloadFileModel';
import { EmailModel } from './EmailModel';
import { FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import { GithubAppInstallationsModel } from './GithubAppInstallations/GithubAppInstallationsModel';
import { GitlabAppInstallationsModel } from './GitlabAppInstallations/GitlabAppInstallationsModel';
import { GitUserCredentialsModel } from './GitUserCredentials/GitUserCredentialsModel';
import { GroupsModel } from './GroupsModel';
import { HeadlessBrowserLoginGrantModel } from './HeadlessBrowserLoginGrantModel';
import { InviteLinkModel } from './InviteLinkModel';
import { JiraAppInstallationsModel } from './JiraAppInstallations/JiraAppInstallationsModel';
import { JobModel } from './JobModel/JobModel';
import { LearnWorkspaceModel } from './LearnWorkspaceModel';
import { LinearAppInstallationsModel } from './LinearAppInstallations/LinearAppInstallationsModel';
import { ManagedSignInModel } from './ManagedSignInModel';
import { McpContextModel } from './McpContextModel';
import { MigrationModel } from './MigrationModel/MigrationModel';
import { MobileAppLinkModel } from './MobileAppLinkModel';
import { MobileSignInCodeModel } from './MobileSignInCodeModel';
import { NotificationPreferencesModel } from './NotificationPreferencesModel';
import { NotificationsModel } from './NotificationsModel/NotificationsModel';
import { OAuth2Model } from './OAuth2Model';
import { OnboardingModel } from './OnboardingModel/OnboardingModel';
import { OpenIdIdentityModel } from './OpenIdIdentitiesModel';
import { OrganizationAgentIdentityRulesModel } from './OrganizationAgentIdentityRulesModel';
import { OrganizationAgentIdentitySettingsModel } from './OrganizationAgentIdentitySettingsModel';
import { OrganizationAllowedEmailDomainsModel } from './OrganizationAllowedEmailDomainsModel';
import { OrganizationBrandModel } from './OrganizationBrandModel';
import { OrganizationDesignModel } from './OrganizationDesignModel';
import { OrganizationDomainVerificationModel } from './OrganizationDomainVerificationModel';
import { OrganizationEmailDomainModel } from './OrganizationEmailDomainModel';
import { OrganizationMemberProfileModel } from './OrganizationMemberProfileModel';
import { OrganizationModel } from './OrganizationModel';
import { OrganizationSettingsModel } from './OrganizationSettingsModel';
import { OrganizationSnowflakeAgentClientModel } from './OrganizationSnowflakeAgentClientModel';
import { OrganizationSsoModel } from './OrganizationSsoModel';
import { PasswordResetLinkModel } from './PasswordResetLinkModel';
import { PendingSignupModel } from './PendingSignupModel';
import { PersistentDownloadFileModel } from './PersistentDownloadFileModel';
import { PinnedListModel } from './PinnedListModel';
import { ProjectCompileLogModel } from './ProjectCompileLogModel';
import { ProjectDbtSourcesModel } from './ProjectDbtSourcesModel';
import { ProjectModel } from './ProjectModel/ProjectModel';
import { ProjectParametersModel } from './ProjectParametersModel';
import { ProvisionedOrganizationModel } from './ProvisionedOrganizationModel';
import { PullRequestsModel } from './PullRequestsModel';
import { QueryHistoryModel } from './QueryHistoryModel/QueryHistoryModel';
import { RecentContentModel } from './RecentContentModel';
import { RefreshTokenRotation } from './RefreshTokenRotation/RefreshTokenRotation';
import { ResourceViewItemModel } from './ResourceViewItemModel';
import { RolesModel } from './RolesModel';
import { SavedChartAccessModel } from './SavedChartAccessModel';
import { SavedChartModel } from './SavedChartModel';
import { SavedSqlAccessModel } from './SavedSqlAccessModel';
import { SavedSqlModel } from './SavedSqlModel';
import { SchedulerModel } from './SchedulerModel';
import { SearchModel } from './SearchModel';
import { SessionModel } from './SessionModel';
import { ShareModel } from './ShareModel';
import { SlackAuthenticationModel } from './SlackAuthenticationModel';
import { SlackChannelCacheModel } from './SlackChannelCacheModel';
import { SlackUnfurlImageModel } from './SlackUnfurlImageModel';
import { SpaceModel } from './SpaceModel';
import { SpacePermissionModel } from './SpacePermissionModel';
import { SpotlightTableConfigModel } from './SpotlightTableConfigModel';
import { SshKeyPairModel } from './SshKeyPairModel';
import { TagsModel } from './TagsModel';
import { UsageDimensionsModel } from './UsageDimensionsModel';
import { UsageHistoryModel } from './UsageHistoryModel';
import { UsageProcessingModel } from './UsageProcessingModel';
import { UserAttributesModel } from './UserAttributesModel';
import { UserAvatarModel } from './UserAvatarModel';
import { UserFavoritesModel } from './UserFavoritesModel';
import { UserLearnProgressModel } from './UserLearnProgressModel';
import { UserModel } from './UserModel';
import { UserOAuthGrantsModel } from './UserOAuthGrantsModel';
import { UserOnboardingModel } from './UserOnboardingModel';
import { UserWarehouseCredentialsModel } from './UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { ValidationModel } from './ValidationModel/ValidationModel';
import { WarehouseAvailableTablesModel } from './WarehouseAvailableTablesModel/WarehouseAvailableTablesModel';
import { WarehouseConnectCodeModel } from './WarehouseConnectCodeModel';
import { WarehouseConnectionCompileModel } from './WarehouseConnectionCompileModel/WarehouseConnectionCompileModel';
import { WarehouseConnectionIdentityModel } from './WarehouseConnectionIdentityModel/WarehouseConnectionIdentityModel';
import { WarehouseConnectionModel } from './WarehouseConnectionModel/WarehouseConnectionModel';
import { WarehouseConnectionSwitchModel } from './WarehouseConnectionSwitchModel/WarehouseConnectionSwitchModel';
import { WarehouseConnectionTablesModel } from './WarehouseConnectionTablesModel/WarehouseConnectionTablesModel';
/**
 * Interface outlining all models. Add new models to
 * this list (in alphabetical order, please!).
 */

export type ModelManifest = {
    analyticsModel: AnalyticsModel;
    recentContentModel: RecentContentModel;
    refreshTokenRotation: RefreshTokenRotation;
    appAccessModel: AppAccessModel;
    appModel: AppModel;
    commentModel: CommentModel;
    dashboardModel: DashboardModel;
    dashboardAccessModel: DashboardAccessModel;
    documentAccessModel: DocumentAccessModel;
    savedChartAccessModel: SavedChartAccessModel;
    savedSqlAccessModel: SavedSqlAccessModel;
    deploySessionModel: DeploySessionModel;
    deprecatedRouteUsageModel: DeprecatedRouteUsageModel;
    directAccessModel: DirectAccessModel;
    documentModel: DocumentModel;
    downloadFileModel: DownloadFileModel;
    downloadAuditModel: DownloadAuditModel;
    persistentDownloadFileModel: PersistentDownloadFileModel;
    emailModel: EmailModel;
    githubAppInstallationsModel: GithubAppInstallationsModel;
    gitUserCredentialsModel: GitUserCredentialsModel;
    gitlabAppInstallationsModel: GitlabAppInstallationsModel;
    jiraAppInstallationsModel: JiraAppInstallationsModel;
    linearAppInstallationsModel: LinearAppInstallationsModel;
    groupsModel: GroupsModel;
    headlessBrowserLoginGrantModel: HeadlessBrowserLoginGrantModel;
    inviteLinkModel: InviteLinkModel;
    jobModel: JobModel;
    managedSignInModel: ManagedSignInModel;
    mcpContextModel: McpContextModel;
    migrationModel: MigrationModel;
    notificationPreferencesModel: NotificationPreferencesModel;
    notificationsModel: NotificationsModel;
    oauthModel: OAuth2Model;
    onboardingModel: OnboardingModel;
    openIdIdentityModel: OpenIdIdentityModel;
    organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;
    organizationDesignModel: OrganizationDesignModel;
    organizationMemberProfileModel: OrganizationMemberProfileModel;
    userAvatarModel: UserAvatarModel;
    userOnboardingModel: UserOnboardingModel;
    userLearnProgressModel: UserLearnProgressModel;
    organizationBrandModel: OrganizationBrandModel;
    organizationModel: OrganizationModel;
    usageDimensionsModel: UsageDimensionsModel;
    usageHistoryModel: UsageHistoryModel;
    usageProcessingModel: UsageProcessingModel;
    organizationDomainVerificationModel: OrganizationDomainVerificationModel;
    organizationEmailDomainModel: OrganizationEmailDomainModel;
    organizationSettingsModel: OrganizationSettingsModel;
    organizationSsoModel: OrganizationSsoModel;
    passwordResetLinkModel: PasswordResetLinkModel;
    pendingSignupModel: PendingSignupModel;
    provisionedOrganizationModel: ProvisionedOrganizationModel;
    authRateLimitModel: AuthRateLimitModel;
    personalAccessTokenModel: PersonalAccessTokenModel;
    pinnedListModel: PinnedListModel;
    projectModel: ProjectModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;
    dbtSourceRefCatalogModel: DbtSourceRefCatalogModel;
    projectCompileLogModel: ProjectCompileLogModel;
    pullRequestsModel: PullRequestsModel;
    resourceViewItemModel: ResourceViewItemModel;
    rolesModel: RolesModel;
    savedChartModel: SavedChartModel;
    schedulerModel: SchedulerModel;
    searchModel: SearchModel;
    boltSearchService: BoltSearchService;
    sessionModel: SessionModel;
    shareModel: ShareModel;
    slackAuthenticationModel: SlackAuthenticationModel;
    slackChannelCacheModel: SlackChannelCacheModel;
    slackUnfurlImageModel: SlackUnfurlImageModel;
    spaceModel: SpaceModel;
    spacePermissionModel: SpacePermissionModel;
    sshKeyPairModel: SshKeyPairModel;
    awsWebIdentityAudienceModel: AwsWebIdentityAudienceModel;
    userAttributesModel: UserAttributesModel;
    userFavoritesModel: UserFavoritesModel;
    userModel: UserModel;
    userOAuthGrantsModel: UserOAuthGrantsModel;
    organizationSnowflakeAgentClientModel: OrganizationSnowflakeAgentClientModel;
    aiServiceAccountCredentialsModel: AiServiceAccountCredentialsModel;
    organizationAgentIdentityRulesModel: OrganizationAgentIdentityRulesModel;
    organizationAgentIdentitySettingsModel: OrganizationAgentIdentitySettingsModel;
    userWarehouseCredentialsModel: UserWarehouseCredentialsModel;
    warehouseAvailableTablesModel: WarehouseAvailableTablesModel;
    mobileAppLinkModel: MobileAppLinkModel;
    warehouseConnectCodeModel: WarehouseConnectCodeModel;
    mobileSignInCodeModel: MobileSignInCodeModel;
    aiUsageLedgerModel: AiUsageLedgerModel;
    warehouseConnectionModel: WarehouseConnectionModel;
    warehouseConnectionSwitchModel: WarehouseConnectionSwitchModel;
    warehouseConnectionCompileModel: WarehouseConnectionCompileModel;
    warehouseConnectionTablesModel: WarehouseConnectionTablesModel;
    warehouseConnectionIdentityModel: WarehouseConnectionIdentityModel;
    validationModel: ValidationModel;
    catalogModel: CatalogModel;
    savedSqlModel: SavedSqlModel;
    composerChartModel: ComposerChartModel;
    contentModel: ContentModel;
    contentAsCodeProjectSettingsModel: ContentAsCodeProjectSettingsModel;
    contentAsCodeSnapshotModel: ContentAsCodeSnapshotModel;
    contentAsCodeWritebackModel: ContentAsCodeWritebackModel;
    contentDraftModel: ContentDraftModel;
    contentReviewRequestModel: ContentReviewRequestModel;
    contentReviewSettingsModel: ContentReviewSettingsModel;
    contentVerificationModel: ContentVerificationModel;
    tagsModel: TagsModel;
    featureFlagModel: FeatureFlagModel;
    spotlightTableConfigModel: SpotlightTableConfigModel;
    queryHistoryModel: QueryHistoryModel;
    agentActionLogModel: AgentActionLogModel;
    agentCapabilityPolicyModel: AgentCapabilityPolicyModel;
    agentConnectionGrantModel: AgentConnectionGrantModel;
    agentConnectionApprovalReadModel: AgentConnectionApprovalReadModel;
    agentConnectionApprovalRequestModel: AgentConnectionApprovalRequestModel;
    preAggregateModel: PreAggregateModel;
    preAggregateDailyStatsModel: PreAggregateDailyStatsModel;
    projectParametersModel: ProjectParametersModel;
    /** An implementation signature for these models are not available at this stage */
    releaseHighlightsModel: unknown;
    externalSourceModel: unknown;
    aiAgentModel: unknown;
    homepageRecommendedActionSkipsModel: unknown;
    projectModelDocumentModel: unknown;
    semanticStudioWorkspaceModel: unknown;
    projectHomepageModel: unknown;
    aiAgentDocumentModel: unknown;
    aiThreadFileModel: unknown;
    aiAgentSkillModel: unknown;
    aiWritebackThreadModel: unknown;
    aiWritebackRunModel: unknown;
    aiDeepResearchRunModel: unknown;
    sandboxRegistryModel: unknown;
    aiAgentReviewClassifierModel: unknown;
    aiAgentReviewNotificationModel: unknown;
    projectContextModel: unknown;
    aiRouterModel: unknown;
    mcpToolCallModel: unknown;
    managedAgentModel: unknown;
    mobilePushNotificationModel: unknown;
    aiOrganizationSettingsModel: unknown;
    aiOrganizationProviderCredentialModel: unknown;
    aiCreditRateCardModel: unknown;
    aiCreditContractModel: unknown;
    aiCreditUsageModel: unknown;
    aiCreditHoldModel: unknown;
    aiCreditAllowanceAlertModel: unknown;
    embedModel: unknown;
    serviceAccountModel: unknown;
    scimRequestLogModel: unknown;
    externalConnectionModel: unknown;
    liveSourceModel: unknown;
    schedulerAiAugmentationModel: unknown;
    dataAppAnalysisModel: unknown;
    appStateModel: unknown;
    learnWorkspaceModel: LearnWorkspaceModel;
};

/**
 * Enforces the presence of getter methods for all models declared in the manifest.
 */
type ModelFactoryMethod<T extends ModelManifest> = {
    [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K];
};

type ModelProvider<T extends ModelManifest> = (providerArgs: {
    repository: ModelRepository;
    database: Knex;
    utils: UtilRepository;
    lightdashConfig: LightdashConfig;
}) => T[keyof T];

/**
 * Structure for describing model providers:
 *
 *   <modelName> -> providerMethod
 */
export type ModelProviderMap<T extends ModelManifest = ModelManifest> =
    Partial<{
        [K in keyof T]: ModelProvider<T>;
    }>;

/**
 * Intermediate abstract class used to enforce model factory methods via the `ModelFactoryMethod`
 * type. We need this extra thin layer to ensure we are statically aware of all members.
 */
abstract class ModelRepositoryBase {
    /**
     * Container for model provider overrides. Providers can be defined when instancing
     * the model repository, and take precedence when instancing the given model.
     *
     * Providers receive an instance of the current OperationContext, and the parent
     * ModelRepository instance.
     *
     * new ModelRepository({
     *    modelProviders: {
     *      encryptionModel: ({ repository, context }) => {
     *          return new EncryptionModelOverride(...);
     *      }
     *    }
     * })
     *
     * NOTE: This exact implementation is temporary, and is likely to be adjusted soon
     * as part of the dependency injection rollout.
     */
    protected providers: ModelProviderMap;

    protected readonly lightdashConfig: LightdashConfig;

    /**
     * Knex database instance, used for all database operations.
     */
    protected readonly database: Knex;

    protected readonly utils: UtilRepository;

    constructor({
        modelProviders,
        lightdashConfig,
        database,
        utils,
    }: {
        modelProviders?: ModelProviderMap<ModelManifest>;
        lightdashConfig: LightdashConfig;
        database: Knex;
        utils: UtilRepository;
    }) {
        this.providers = modelProviders ?? {};
        this.lightdashConfig = lightdashConfig;
        this.database = database;
        this.utils = utils;
    }
}

/**
 * Bare model repository class, which acts as a container for all existing
 * models, and as a point to share instantiation and common logic.
 *
 * If you need to access a model, you should do it through an instance of this
 * repository - ideally one that you accessed through a controller, or otherwise
 * via dependency injection.
 *
 */
export class ModelRepository
    extends ModelRepositoryBase
    implements ModelFactoryMethod<ModelManifest>
{
    /**
     * Holds memoized instances of models after their initial instantiation:
     */
    protected modelInstances: Partial<ModelManifest> = {};

    public getRecentContentModel(): RecentContentModel {
        return this.getModel(
            'recentContentModel',
            () => new RecentContentModel(this.database),
        );
    }

    public getAnalyticsModel(): AnalyticsModel {
        return this.getModel(
            'analyticsModel',
            () => new AnalyticsModel({ database: this.database }),
        );
    }

    public getUsageHistoryModel(): UsageHistoryModel {
        return this.getModel(
            'usageHistoryModel',
            () => new UsageHistoryModel(this.database),
        );
    }

    public getUsageProcessingModel(): UsageProcessingModel {
        return this.getModel(
            'usageProcessingModel',
            () => new UsageProcessingModel(this.database),
        );
    }

    public getUsageDimensionsModel(): UsageDimensionsModel {
        return this.getModel(
            'usageDimensionsModel',
            () =>
                new UsageDimensionsModel(
                    this.database,
                    this.lightdashConfig.siteUrl,
                ),
        );
    }

    public getAppAccessModel(): AppAccessModel {
        return this.getModel(
            'appAccessModel',
            () => new AppAccessModel(this.database),
        );
    }

    public getAppModel(): AppModel {
        return this.getModel(
            'appModel',
            () =>
                new AppModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                    dataAppCodingAgent:
                        this.lightdashConfig.appRuntime.dataAppCodingAgent,
                }),
        );
    }

    public getCommentModel(): CommentModel {
        return this.getModel(
            'commentModel',
            () => new CommentModel({ database: this.database }),
        );
    }

    public getDashboardModel(): DashboardModel {
        return this.getModel(
            'dashboardModel',
            () =>
                new DashboardModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                    contentVerificationModel:
                        this.getContentVerificationModel(),
                }),
        );
    }

    public getDashboardAccessModel(): DashboardAccessModel {
        return this.getModel(
            'dashboardAccessModel',
            () => new DashboardAccessModel(this.database),
        );
    }

    public getDocumentAccessModel(): DocumentAccessModel {
        return this.getModel(
            'documentAccessModel',
            () => new DocumentAccessModel(this.database),
        );
    }

    public getSavedChartAccessModel(): SavedChartAccessModel {
        return this.getModel(
            'savedChartAccessModel',
            () => new SavedChartAccessModel(this.database),
        );
    }

    public getSavedSqlAccessModel(): SavedSqlAccessModel {
        return this.getModel(
            'savedSqlAccessModel',
            () => new SavedSqlAccessModel(this.database),
        );
    }

    public getDirectAccessModel(): DirectAccessModel {
        return this.getModel(
            'directAccessModel',
            () => new DirectAccessModel(this.database),
        );
    }

    public getDocumentModel(): DocumentModel {
        return this.getModel(
            'documentModel',
            () =>
                new DocumentModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                }),
        );
    }

    public getDeploySessionModel(): DeploySessionModel {
        return this.getModel(
            'deploySessionModel',
            () => new DeploySessionModel(this.database),
        );
    }

    public getDeprecatedRouteUsageModel(): DeprecatedRouteUsageModel {
        return this.getModel(
            'deprecatedRouteUsageModel',
            () => new DeprecatedRouteUsageModel({ database: this.database }),
        );
    }

    public getDownloadFileModel(): DownloadFileModel {
        return this.getModel(
            'downloadFileModel',
            () => new DownloadFileModel({ database: this.database }),
        );
    }

    public getDownloadAuditModel(): DownloadAuditModel {
        return this.getModel(
            'downloadAuditModel',
            () => new DownloadAuditModel({ database: this.database }),
        );
    }

    public getPersistentDownloadFileModel(): PersistentDownloadFileModel {
        return this.getModel(
            'persistentDownloadFileModel',
            () =>
                new PersistentDownloadFileModel({
                    database: this.database,
                }),
        );
    }

    public getEmailModel(): EmailModel {
        return this.getModel(
            'emailModel',
            () => new EmailModel({ database: this.database }),
        );
    }

    public getGithubAppInstallationsModel(): GithubAppInstallationsModel {
        return this.getModel(
            'githubAppInstallationsModel',
            () =>
                new GithubAppInstallationsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getGitUserCredentialsModel(): GitUserCredentialsModel {
        return this.getModel(
            'gitUserCredentialsModel',
            () =>
                new GitUserCredentialsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getGitlabAppInstallationsModel(): GitlabAppInstallationsModel {
        return this.getModel(
            'gitlabAppInstallationsModel',
            () =>
                new GitlabAppInstallationsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getLinearAppInstallationsModel(): LinearAppInstallationsModel {
        return this.getModel(
            'linearAppInstallationsModel',
            () =>
                new LinearAppInstallationsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getJiraAppInstallationsModel(): JiraAppInstallationsModel {
        return this.getModel(
            'jiraAppInstallationsModel',
            () =>
                new JiraAppInstallationsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getGroupsModel(): GroupsModel {
        return this.getModel(
            'groupsModel',
            () => new GroupsModel({ database: this.database }),
        );
    }

    public getHeadlessBrowserLoginGrantModel(): HeadlessBrowserLoginGrantModel {
        return this.getModel(
            'headlessBrowserLoginGrantModel',
            () =>
                new HeadlessBrowserLoginGrantModel({
                    database: this.database,
                }),
        );
    }

    public getPullRequestsModel(): PullRequestsModel {
        return this.getModel(
            'pullRequestsModel',
            () => new PullRequestsModel({ database: this.database }),
        );
    }

    public getInviteLinkModel(): InviteLinkModel {
        return this.getModel(
            'inviteLinkModel',
            () =>
                new InviteLinkModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                }),
        );
    }

    public getJobModel(): JobModel {
        return this.getModel(
            'jobModel',
            () => new JobModel({ database: this.database }),
        );
    }

    public getLearnWorkspaceModel(): LearnWorkspaceModel {
        return this.getModel(
            'learnWorkspaceModel',
            () => new LearnWorkspaceModel({ database: this.database }),
        );
    }

    public getMcpContextModel(): McpContextModel {
        return this.getModel(
            'mcpContextModel',
            () => new McpContextModel(this.database),
        );
    }

    public getMigrationModel(): MigrationModel {
        return this.getModel(
            'migrationModel',
            () => new MigrationModel({ database: this.database }),
        );
    }

    public getNotificationPreferencesModel(): NotificationPreferencesModel {
        return this.getModel(
            'notificationPreferencesModel',
            () => new NotificationPreferencesModel({ database: this.database }),
        );
    }

    public getNotificationsModel(): NotificationsModel {
        return this.getModel(
            'notificationsModel',
            () => new NotificationsModel({ database: this.database }),
        );
    }

    public getManagedSignInModel(): ManagedSignInModel {
        return this.getModel(
            'managedSignInModel',
            () => new ManagedSignInModel({ database: this.database }),
        );
    }

    public getOauthModel(): OAuth2Model {
        return this.getModel(
            'oauthModel',
            () =>
                new OAuth2Model(
                    this.database,
                    this.lightdashConfig,
                    this.getFeatureFlagModel(),
                ),
        );
    }

    public getOnboardingModel(): OnboardingModel {
        return this.getModel(
            'onboardingModel',
            () => new OnboardingModel({ database: this.database }),
        );
    }

    public getOpenIdIdentityModel(): OpenIdIdentityModel {
        return this.getModel(
            'openIdIdentityModel',
            () => new OpenIdIdentityModel({ database: this.database }),
        );
    }

    public getOrganizationAllowedEmailDomainsModel(): OrganizationAllowedEmailDomainsModel {
        return this.getModel(
            'organizationAllowedEmailDomainsModel',
            () =>
                new OrganizationAllowedEmailDomainsModel({
                    database: this.database,
                }),
        );
    }

    public getOrganizationMemberProfileModel(): OrganizationMemberProfileModel {
        return this.getModel(
            'organizationMemberProfileModel',
            () =>
                new OrganizationMemberProfileModel({
                    database: this.database,
                }),
        );
    }

    public getUserAvatarModel(): UserAvatarModel {
        return this.getModel(
            'userAvatarModel',
            () => new UserAvatarModel({ database: this.database }),
        );
    }

    public getUserOnboardingModel(): UserOnboardingModel {
        return this.getModel(
            'userOnboardingModel',
            () => new UserOnboardingModel({ database: this.database }),
        );
    }

    public getUserLearnProgressModel(): UserLearnProgressModel {
        return this.getModel(
            'userLearnProgressModel',
            () => new UserLearnProgressModel({ database: this.database }),
        );
    }

    public getOrganizationModel(): OrganizationModel {
        return this.getModel(
            'organizationModel',
            () => new OrganizationModel(this.database, this.lightdashConfig),
        );
    }

    public getOrganizationDomainVerificationModel(): OrganizationDomainVerificationModel {
        return this.getModel(
            'organizationDomainVerificationModel',
            () =>
                new OrganizationDomainVerificationModel({
                    database: this.database,
                }),
        );
    }

    public getOrganizationEmailDomainModel(): OrganizationEmailDomainModel {
        return this.getModel(
            'organizationEmailDomainModel',
            () =>
                new OrganizationEmailDomainModel({
                    database: this.database,
                }),
        );
    }

    public getOrganizationDesignModel(): OrganizationDesignModel {
        return this.getModel(
            'organizationDesignModel',
            () => new OrganizationDesignModel({ database: this.database }),
        );
    }

    public getWarehouseConnectionCompileModel(): WarehouseConnectionCompileModel {
        return this.getModel(
            'warehouseConnectionCompileModel',
            () =>
                new WarehouseConnectionCompileModel({
                    database: this.database,
                }),
        );
    }

    public getWarehouseConnectionTablesModel(): WarehouseConnectionTablesModel {
        return this.getModel(
            'warehouseConnectionTablesModel',
            () =>
                new WarehouseConnectionTablesModel({ database: this.database }),
        );
    }

    public getWarehouseConnectionModel(): WarehouseConnectionModel {
        return this.getModel(
            'warehouseConnectionModel',
            () =>
                new WarehouseConnectionModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getWarehouseConnectionIdentityModel(): WarehouseConnectionIdentityModel {
        return this.getModel(
            'warehouseConnectionIdentityModel',
            () =>
                new WarehouseConnectionIdentityModel({
                    database: this.database,
                }),
        );
    }

    public getWarehouseConnectionSwitchModel(): WarehouseConnectionSwitchModel {
        return this.getModel(
            'warehouseConnectionSwitchModel',
            () =>
                new WarehouseConnectionSwitchModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getOrganizationSettingsModel(): OrganizationSettingsModel {
        return this.getModel(
            'organizationSettingsModel',
            () => new OrganizationSettingsModel({ database: this.database }),
        );
    }

    public getOrganizationSsoModel(): OrganizationSsoModel {
        return this.getModel(
            'organizationSsoModel',
            () =>
                new OrganizationSsoModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getPasswordResetLinkModel(): PasswordResetLinkModel {
        return this.getModel(
            'passwordResetLinkModel',
            () =>
                new PasswordResetLinkModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                }),
        );
    }

    public getAuthRateLimitModel(): AuthRateLimitModel {
        return this.getModel(
            'authRateLimitModel',
            () => new AuthRateLimitModel({ database: this.database }),
        );
    }

    public getPendingSignupModel(): PendingSignupModel {
        return this.getModel(
            'pendingSignupModel',
            () => new PendingSignupModel({ database: this.database }),
        );
    }

    public getProvisionedOrganizationModel(): ProvisionedOrganizationModel {
        return this.getModel(
            'provisionedOrganizationModel',
            () =>
                new ProvisionedOrganizationModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                    featureFlagModel: this.getFeatureFlagModel(),
                }),
        );
    }

    public getPersonalAccessTokenModel(): PersonalAccessTokenModel {
        return this.getModel(
            'personalAccessTokenModel',
            () => new PersonalAccessTokenModel({ database: this.database }),
        );
    }

    public getPinnedListModel(): PinnedListModel {
        return this.getModel(
            'pinnedListModel',
            () => new PinnedListModel({ database: this.database }),
        );
    }

    public getProjectModel(): ProjectModel {
        return this.getModel(
            'projectModel',
            () =>
                new ProjectModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                    lightdashConfig: this.lightdashConfig,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getDbtSourceRefCatalogModel(): DbtSourceRefCatalogModel {
        return this.getModel(
            'dbtSourceRefCatalogModel',
            () => new DbtSourceRefCatalogModel({ database: this.database }),
        );
    }

    public getProjectDbtSourcesModel(): ProjectDbtSourcesModel {
        return this.getModel(
            'projectDbtSourcesModel',
            () =>
                new ProjectDbtSourcesModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getProjectCompileLogModel(): ProjectCompileLogModel {
        return this.getModel(
            'projectCompileLogModel',
            () => new ProjectCompileLogModel({ database: this.database }),
        );
    }

    public getResourceViewItemModel(): ResourceViewItemModel {
        return this.getModel(
            'resourceViewItemModel',
            () => new ResourceViewItemModel({ database: this.database }),
        );
    }

    public getRolesModel(): RolesModel {
        return this.getModel('rolesModel', () => new RolesModel(this.database));
    }

    public getSavedChartModel(): SavedChartModel {
        return this.getModel(
            'savedChartModel',
            () =>
                new SavedChartModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                    lightdashConfig: this.lightdashConfig,
                    contentVerificationModel:
                        this.getContentVerificationModel(),
                }),
        );
    }

    public getSchedulerModel(): SchedulerModel {
        return this.getModel(
            'schedulerModel',
            () => new SchedulerModel({ database: this.database }),
        );
    }

    /** Passed into the content models, so it must never depend on a model. */
    public getBoltSearchService(): BoltSearchService {
        return this.getModel(
            'boltSearchService',
            () => new BoltSearchService(),
        );
    }

    public getSearchModel(): SearchModel {
        return this.getModel(
            'searchModel',
            () =>
                new SearchModel({
                    database: this.database,
                    contentVerificationModel:
                        this.getContentVerificationModel(),
                }),
        );
    }

    public getSessionModel(): SessionModel {
        return this.getModel(
            'sessionModel',
            () => new SessionModel(this.database),
        );
    }

    public getShareModel(): ShareModel {
        return this.getModel(
            'shareModel',
            () => new ShareModel({ database: this.database }),
        );
    }

    public getSlackAuthenticationModel(): SlackAuthenticationModel {
        return this.getModel(
            'slackAuthenticationModel',
            () => new SlackAuthenticationModel({ database: this.database }),
        );
    }

    public getSlackChannelCacheModel(): SlackChannelCacheModel {
        return this.getModel(
            'slackChannelCacheModel',
            () => new SlackChannelCacheModel({ database: this.database }),
        );
    }

    public getSlackUnfurlImageModel(): SlackUnfurlImageModel {
        return this.getModel(
            'slackUnfurlImageModel',
            () => new SlackUnfurlImageModel({ database: this.database }),
        );
    }

    public getSpaceModel(): SpaceModel {
        return this.getModel(
            'spaceModel',
            () =>
                new SpaceModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                }),
        );
    }

    public getSpacePermissionModel(): SpacePermissionModel {
        return this.getModel(
            'spacePermissionModel',
            () => new SpacePermissionModel(this.database),
        );
    }

    public getAwsWebIdentityAudienceModel(): AwsWebIdentityAudienceModel {
        return this.getModel(
            'awsWebIdentityAudienceModel',
            () => new AwsWebIdentityAudienceModel({ database: this.database }),
        );
    }

    public getSshKeyPairModel(): SshKeyPairModel {
        return this.getModel(
            'sshKeyPairModel',
            () =>
                new SshKeyPairModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getUserAttributesModel(): UserAttributesModel {
        return this.getModel(
            'userAttributesModel',
            () => new UserAttributesModel({ database: this.database }),
        );
    }

    public getUserFavoritesModel(): UserFavoritesModel {
        return this.getModel(
            'userFavoritesModel',
            () => new UserFavoritesModel({ database: this.database }),
        );
    }

    public getUserModel(): UserModel {
        return this.getModel(
            'userModel',
            () =>
                new UserModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                    featureFlagModel: this.getFeatureFlagModel(),
                }),
        );
    }

    public getUserOAuthGrantsModel(): UserOAuthGrantsModel {
        return this.getModel(
            'userOAuthGrantsModel',
            () =>
                new UserOAuthGrantsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                    userModel: this.getUserModel(),
                }),
        );
    }

    public getOrganizationSnowflakeAgentClientModel(): OrganizationSnowflakeAgentClientModel {
        return this.getModel(
            'organizationSnowflakeAgentClientModel',
            () =>
                new OrganizationSnowflakeAgentClientModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getAiServiceAccountCredentialsModel(): AiServiceAccountCredentialsModel {
        return this.getModel(
            'aiServiceAccountCredentialsModel',
            () =>
                new AiServiceAccountCredentialsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getAgentConnectionApprovalReadModel(): AgentConnectionApprovalReadModel {
        return this.getModel(
            'agentConnectionApprovalReadModel',
            () =>
                new AgentConnectionApprovalReadModel({
                    database: this.database,
                }),
        );
    }

    public getAgentConnectionApprovalRequestModel(): AgentConnectionApprovalRequestModel {
        return this.getModel(
            'agentConnectionApprovalRequestModel',
            () =>
                new AgentConnectionApprovalRequestModel({
                    database: this.database,
                }),
        );
    }

    public getAgentConnectionGrantModel(): AgentConnectionGrantModel {
        return this.getModel(
            'agentConnectionGrantModel',
            () => new AgentConnectionGrantModel({ database: this.database }),
        );
    }

    public getAgentCapabilityPolicyModel(): AgentCapabilityPolicyModel {
        return this.getModel(
            'agentCapabilityPolicyModel',
            () => new AgentCapabilityPolicyModel({ database: this.database }),
        );
    }

    public getOrganizationAgentIdentityRulesModel(): OrganizationAgentIdentityRulesModel {
        return this.getModel(
            'organizationAgentIdentityRulesModel',
            () =>
                new OrganizationAgentIdentityRulesModel({
                    database: this.database,
                }),
        );
    }

    public getOrganizationAgentIdentitySettingsModel(): OrganizationAgentIdentitySettingsModel {
        return this.getModel(
            'organizationAgentIdentitySettingsModel',
            () =>
                new OrganizationAgentIdentitySettingsModel({
                    database: this.database,
                    rulesModel: this.getOrganizationAgentIdentityRulesModel(),
                }),
        );
    }

    public getUserWarehouseCredentialsModel(): UserWarehouseCredentialsModel {
        return this.getModel(
            'userWarehouseCredentialsModel',
            () =>
                new UserWarehouseCredentialsModel({
                    database: this.database,
                    encryptionUtil: this.utils.getEncryptionUtil(),
                }),
        );
    }

    public getWarehouseAvailableTablesModel(): WarehouseAvailableTablesModel {
        return this.getModel(
            'warehouseAvailableTablesModel',
            () => new WarehouseAvailableTablesModel(this.database),
        );
    }

    public getMobileAppLinkModel(): MobileAppLinkModel {
        return this.getModel(
            'mobileAppLinkModel',
            () => new MobileAppLinkModel({ database: this.database }),
        );
    }

    public getWarehouseConnectCodeModel(): WarehouseConnectCodeModel {
        return this.getModel(
            'warehouseConnectCodeModel',
            () => new WarehouseConnectCodeModel({ database: this.database }),
        );
    }

    public getMobileSignInCodeModel(): MobileSignInCodeModel {
        return this.getModel(
            'mobileSignInCodeModel',
            () => new MobileSignInCodeModel({ database: this.database }),
        );
    }

    public getAiUsageLedgerModel(): AiUsageLedgerModel {
        return this.getModel(
            'aiUsageLedgerModel',
            () => new AiUsageLedgerModel({ database: this.database }),
        );
    }

    public getValidationModel(): ValidationModel {
        return this.getModel(
            'validationModel',
            () => new ValidationModel({ database: this.database }),
        );
    }

    public getCatalogModel(): CatalogModel {
        return this.getModel(
            'catalogModel',
            () =>
                new CatalogModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                }),
        );
    }

    public getComposerChartModel(): ComposerChartModel {
        return this.getModel(
            'composerChartModel',
            () =>
                new ComposerChartModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                }),
        );
    }

    public getSavedSqlModel(): SavedSqlModel {
        return this.getModel(
            'savedSqlModel',
            () =>
                new SavedSqlModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                    lightdashConfig: this.lightdashConfig,
                }),
        );
    }

    public getContentModel(): ContentModel {
        return this.getModel(
            'contentModel',
            () => new ContentModel({ database: this.database }),
        );
    }

    public getContentAsCodeProjectSettingsModel(): ContentAsCodeProjectSettingsModel {
        return this.getModel(
            'contentAsCodeProjectSettingsModel',
            () =>
                new ContentAsCodeProjectSettingsModel({
                    database: this.database,
                }),
        );
    }

    public getContentAsCodeSnapshotModel(): ContentAsCodeSnapshotModel {
        return this.getModel(
            'contentAsCodeSnapshotModel',
            () => new ContentAsCodeSnapshotModel({ database: this.database }),
        );
    }

    public getContentAsCodeWritebackModel(): ContentAsCodeWritebackModel {
        return this.getModel(
            'contentAsCodeWritebackModel',
            () => new ContentAsCodeWritebackModel({ database: this.database }),
        );
    }

    public getContentDraftModel(): ContentDraftModel {
        return this.getModel(
            'contentDraftModel',
            () => new ContentDraftModel({ database: this.database }),
        );
    }

    public getContentReviewRequestModel(): ContentReviewRequestModel {
        return this.getModel(
            'contentReviewRequestModel',
            () => new ContentReviewRequestModel({ database: this.database }),
        );
    }

    public getContentReviewSettingsModel(): ContentReviewSettingsModel {
        return this.getModel(
            'contentReviewSettingsModel',
            () => new ContentReviewSettingsModel({ database: this.database }),
        );
    }

    public getContentVerificationModel(): ContentVerificationModel {
        return this.getModel(
            'contentVerificationModel',
            () =>
                new ContentVerificationModel({
                    database: this.database,
                    boltSearchService: this.getBoltSearchService(),
                }),
        );
    }

    public getFeatureFlagModel(): FeatureFlagModel {
        return this.getModel(
            'featureFlagModel',
            () =>
                new FeatureFlagModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                }),
        );
    }

    public getAiAgentModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiAgentModel');
    }

    public getMobilePushNotificationModel<ModelImplT>(): ModelImplT {
        return this.getModel('mobilePushNotificationModel');
    }

    public getExternalSourceModel<ModelImplT>(): ModelImplT {
        return this.getModel('externalSourceModel');
    }

    public getOrganizationBrandModel(): OrganizationBrandModel {
        return this.getModel(
            'organizationBrandModel',
            () => new OrganizationBrandModel(this.database),
        );
    }

    public getReleaseHighlightsModel<ModelImplT>(): ModelImplT {
        return this.getModel('releaseHighlightsModel');
    }

    public getProjectHomepageModel<ModelImplT>(): ModelImplT {
        return this.getModel('projectHomepageModel');
    }

    public getHomepageRecommendedActionSkipsModel<ModelImplT>(): ModelImplT {
        return this.getModel('homepageRecommendedActionSkipsModel');
    }

    public getProjectModelDocumentModel<ModelImplT>(): ModelImplT {
        return this.getModel('projectModelDocumentModel');
    }

    public getSemanticStudioWorkspaceModel<ModelImplT>(): ModelImplT {
        return this.getModel('semanticStudioWorkspaceModel');
    }

    public getMcpToolCallModel<ModelImplT>(): ModelImplT {
        return this.getModel('mcpToolCallModel');
    }

    public getAiAgentDocumentModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiAgentDocumentModel');
    }

    public getAiThreadFileModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiThreadFileModel');
    }

    public getAiAgentSkillModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiAgentSkillModel');
    }

    public getAiWritebackThreadModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiWritebackThreadModel');
    }

    public getAiWritebackRunModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiWritebackRunModel');
    }

    public getAiDeepResearchRunModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiDeepResearchRunModel');
    }

    public getSandboxRegistryModel<ModelImplT>(): ModelImplT {
        return this.getModel('sandboxRegistryModel');
    }

    public getProjectContextModel<ModelImplT>(): ModelImplT {
        return this.getModel('projectContextModel');
    }

    public getSchedulerAiAugmentationModel<ModelImplT>(): ModelImplT {
        return this.getModel('schedulerAiAugmentationModel');
    }

    public getDataAppAnalysisModel<ModelImplT>(): ModelImplT {
        return this.getModel('dataAppAnalysisModel');
    }

    public getAppStateModel<ModelImplT>(): ModelImplT {
        return this.getModel('appStateModel');
    }

    public getAiAgentReviewClassifierModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiAgentReviewClassifierModel');
    }

    public getAiAgentReviewNotificationModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiAgentReviewNotificationModel');
    }

    public getAiRouterModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiRouterModel');
    }

    public getAiOrganizationSettingsModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiOrganizationSettingsModel');
    }

    public getAiOrganizationProviderCredentialModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiOrganizationProviderCredentialModel');
    }

    public getAiCreditRateCardModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiCreditRateCardModel');
    }

    public getAiCreditContractModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiCreditContractModel');
    }

    public getAiCreditUsageModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiCreditUsageModel');
    }

    public getAiCreditHoldModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiCreditHoldModel');
    }

    public getAiCreditAllowanceAlertModel<ModelImplT>(): ModelImplT {
        return this.getModel('aiCreditAllowanceAlertModel');
    }

    /** Whether an edition-specific model was registered, so callers can skip it instead of failing. */
    public hasModelProvider(modelName: keyof ModelManifest): boolean {
        return this.providers[modelName] != null;
    }

    public getEmbedModel<ModelImplT>(): ModelImplT {
        return this.getModel('embedModel');
    }

    public getTagsModel(): TagsModel {
        return this.getModel(
            'tagsModel',
            () => new TagsModel({ database: this.database }),
        );
    }

    public getManagedAgentModel<ModelImplT>(): ModelImplT {
        return this.getModel('managedAgentModel');
    }

    public getServiceAccountModel<ModelImplT>(): ModelImplT {
        return this.getModel('serviceAccountModel');
    }

    public getScimRequestLogModel<ModelImplT>(): ModelImplT {
        return this.getModel('scimRequestLogModel');
    }

    public getExternalConnectionModel<ModelImplT>(): ModelImplT {
        return this.getModel('externalConnectionModel');
    }

    public getLiveSourceModel<ModelImplT>(): ModelImplT {
        return this.getModel('liveSourceModel');
    }

    public getSpotlightTableConfigModel(): SpotlightTableConfigModel {
        return this.getModel(
            'spotlightTableConfigModel',
            () =>
                new SpotlightTableConfigModel({
                    database: this.database,
                    lightdashConfig: this.lightdashConfig,
                }),
        );
    }

    public getAgentActionLogModel(): AgentActionLogModel {
        return this.getModel(
            'agentActionLogModel',
            () => new AgentActionLogModel({ database: this.database }),
        );
    }

    public getQueryHistoryModel(): QueryHistoryModel {
        return this.getModel(
            'queryHistoryModel',
            () => new QueryHistoryModel({ database: this.database }),
        );
    }

    public getPreAggregateDailyStatsModel(): PreAggregateDailyStatsModel {
        return this.getModel(
            'preAggregateDailyStatsModel',
            () =>
                new PreAggregateDailyStatsModel({
                    database: this.database,
                }),
        );
    }

    public getPreAggregateModel(): PreAggregateModel {
        return this.getModel(
            'preAggregateModel',
            () =>
                new PreAggregateModel({
                    database: this.database,
                }),
        );
    }

    public getRefreshTokenRotation(): RefreshTokenRotation {
        return this.getModel('refreshTokenRotation', () =>
            RefreshTokenRotation.forDatabase(this.database),
        );
    }

    public getProjectParametersModel(): ProjectParametersModel {
        return this.getModel(
            'projectParametersModel',
            () => new ProjectParametersModel({ database: this.database }),
        );
    }

    /**
     * Handles initializing a model, and taking into account model
     * providers + memoization.
     *
     * If a factory is not provided, and a model provider is not defined,
     * this method throws an error. This should not happen in normal operation.
     */
    private getModel<K extends keyof ModelManifest, T extends ModelManifest[K]>(
        modelName: K,
        factory?: () => T,
    ): T {
        if (this.modelInstances[modelName] == null) {
            let modelInstance: T;

            if (this.providers[modelName] != null) {
                modelInstance = this.providers[modelName]!({
                    repository: this,
                    database: this.database,
                    utils: this.utils,
                    lightdashConfig: this.lightdashConfig,
                }) as T;
            } else if (factory != null) {
                modelInstance = factory();
            } else {
                throw new Error(
                    `Unable to initialize model '${modelName}' - no factory or provider.`,
                );
            }

            this.modelInstances[modelName] = modelInstance;
        }

        return this.modelInstances[modelName] as T;
    }
}
