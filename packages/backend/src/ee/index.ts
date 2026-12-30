import express, { Express } from 'express';
import { AppArguments } from '../App';
import { isMobileAppAccessEnabled } from '../auth/mobileAppAccess';
import {
    createPullRequestComment,
    getInstallationToken,
    getPullRequest,
    getPullRequestComments,
} from '../clients/github/Github';
import { lightdashConfig } from '../config/lightdashConfig';
import Logger from '../logging/logger';
import { McpContextModel } from '../models/McpContextModel';
import { registerPreAggregateStream } from '../nats/natsConfig';
import { AsyncQueryService } from '../services/AsyncQueryService/AsyncQueryService';
import { DeployService } from '../services/DeployService';
import { InstanceConfigurationService } from '../services/InstanceConfigurationService/InstanceConfigurationService';
import { JiraAppService } from '../services/JiraAppService/JiraAppService';
import { LinearAppService } from '../services/LinearAppService/LinearAppService';
import { OAuthService } from '../services/OAuthService/OAuthService';
import { OrganizationService } from '../services/OrganizationService/OrganizationService';
import { isAnalyticsProjectAvailable } from '../services/ProjectService/analyticsProject/analyticsProjectAvailability';
import { ProjectService } from '../services/ProjectService/ProjectService';
import { provisionTrainingProject } from '../services/ProjectService/provisionTrainingProject';
import { getLiveRateLimitDeadlineMs } from '../services/QuerySourceService/live/rateLimitDeadlines';
import { QuerySourceRegistry } from '../services/QuerySourceService/QuerySourceRegistry';
import { QuerySourceService } from '../services/QuerySourceService/QuerySourceService';
import { ApiQuerySource } from '../services/QuerySourceService/sources/ApiQuerySource';
import { RolesService } from '../services/RolesService/RolesService';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { failInFlightAiAgentStreams } from './aiAgentShutdown';
import { AiModelCatalog } from './clients/Ai/AiModelCatalog';
import {
    AppRuntimeThumbnailStorage,
    AppThumbnailClient,
} from './clients/AppThumbnailClient';
import { ChartRegistryClient } from './clients/ChartRegistryClient';
import { GithubReleaseNotesClient } from './clients/GithubReleaseNotes/GithubReleaseNotesClient';
import LicenseClient from './clients/License/LicenseClient';
import { CommercialSlackClient } from './clients/Slack/SlackClient';
import { AiAgentDocumentModel } from './models/AiAgentDocumentModel';
import { AiAgentModel } from './models/AiAgentModel';
import { AiAgentReviewClassifierModel } from './models/AiAgentReviewClassifierModel';
import { AiAgentReviewNotificationModel } from './models/AiAgentReviewNotificationModel';
import { AiAgentSkillModel } from './models/AiAgentSkillModel';
import { AiCreditAllowanceAlertModel } from './models/AiCreditAllowanceAlertModel';
import { AiCreditContractModel } from './models/AiCreditContractModel';
import { AiCreditHoldModel } from './models/AiCreditHoldModel';
import { AiCreditRateCardModel } from './models/AiCreditRateCardModel';
import { AiCreditUsageModel } from './models/AiCreditUsageModel';
import { AiDeepResearchRunModel } from './models/AiDeepResearchRunModel';
import { AiOrganizationProviderCredentialModel } from './models/AiOrganizationProviderCredentialModel';
import { AiOrganizationSettingsModel } from './models/AiOrganizationSettingsModel';
import { AiRouterModel } from './models/AiRouterModel';
import { AiThreadFileModel } from './models/AiThreadFileModel';
import { AiWritebackRunModel } from './models/AiWritebackRunModel';
import { AiWritebackThreadModel } from './models/AiWritebackThreadModel';
import { AppStateModel } from './models/AppStateModel';
import { CommercialFeatureFlagModel } from './models/CommercialFeatureFlagModel';
import { CommercialSlackAuthenticationModel } from './models/CommercialSlackAuthenticationModel';
import { DataAppAnalysisModel } from './models/DataAppAnalysisModel';
import { EmbedModel } from './models/EmbedModel';
import { ExternalConnectionModel } from './models/ExternalConnectionModel';
import { ExternalSourceModel } from './models/ExternalSourceModel';
import { HomepageRecommendedActionSkipsModel } from './models/HomepageRecommendedActionSkipsModel';
import { LiveSourceModel } from './models/LiveSourceModel';
import { ManagedAgentModel } from './models/ManagedAgentModel';
import { McpToolCallModel } from './models/McpToolCallModel';
import { MobilePushNotificationModel } from './models/MobilePushNotificationModel';
import { ProjectContextModel } from './models/ProjectContextModel';
import { ProjectHomepageModel } from './models/ProjectHomepageModel';
import { ProjectModelDocumentModel } from './models/ProjectModelDocumentModel';
import { ReleaseHighlightsModel } from './models/ReleaseHighlightsModel';
import { SandboxRegistryModel } from './models/SandboxRegistryModel';
import { SchedulerAiAugmentationModel } from './models/SchedulerAiAugmentationModel';
import { ScimRequestLogModel } from './models/ScimRequestLogModel';
import { SemanticStudioWorkspaceModel } from './models/SemanticStudioWorkspaceModel';
import { ServiceAccountModel } from './models/ServiceAccountModel';
import { createLightdashPgWireHandlers } from './postgresWire/lightdashHandlers';
import { PostgresWireServer } from './postgresWire/PostgresWireServer';
import { enhanceExploresForPreAggregates } from './preAggregates/enhanceExploresForPreAggregates';
import { isPreAggregatesEnabled } from './preAggregates/isPreAggregatesEnabled';
import { preAggregatePostProcessor } from './preAggregates/postProcessor';
import { CommercialSchedulerClient } from './scheduler/SchedulerClient';
import { CommercialSchedulerWorker } from './scheduler/SchedulerWorker';
import { sendAiCreditAllowanceAlerts } from './scheduler/tasks/sendAiCreditAllowanceAlerts';
import { scimRequestLoggingMiddleware } from './scim/scimRequestLoggingMiddleware';
import { getDefaultModel } from './services/ai/models';
import { findSemanticStudioPreset } from './services/ai/models/modelPreference';
import { OrgAiCopilotConfigResolver } from './services/ai/OrgAiCopilotConfigResolver';
import { BuiltInSkills } from './services/ai/skills/builtInSkills';
import { AiAgentContentValidation } from './services/ai/utils/AiAgentContentValidation';
import { AiAgentAdminService } from './services/AiAgentAdminService';
import { AiAgentCoderService } from './services/AiAgentCoderService/AiAgentCoderService';
import { AiAgentDocumentService } from './services/AiAgentDocumentService';
import { AiAgentReviewClassifierService } from './services/AiAgentReviewClassifierService';
import { AiAgentReviewNotificationService } from './services/AiAgentReviewNotificationService';
import { AiAgentService } from './services/AiAgentService/AiAgentService';
import { AiAgentSkillService } from './services/AiAgentSkillService';
import { AiAgentToolsService } from './services/AiAgentToolsService/AiAgentToolsService';
import { AiCreditService } from './services/AiCreditService';
import { AiDeepResearchExecutor } from './services/AiDeepResearchService/AiDeepResearchExecutor';
import { AiDeepResearchService } from './services/AiDeepResearchService/AiDeepResearchService';
import { AiOrganizationSettingsService } from './services/AiOrganizationSettingsService';
import { AiRouterService } from './services/AiRouterService/AiRouterService';
import { AiService } from './services/AiService/AiService';
import { AiThreadFileService } from './services/AiThreadFileService';
import { AiWritebackService } from './services/AiWritebackService/AiWritebackService';
import { WritebackPreviewService } from './services/AiWritebackService/WritebackPreviewService';
import { AnalyticsProjectService } from './services/AnalyticsProjectService/AnalyticsProjectService';
import { AppGenerateService } from './services/AppGenerateService/AppGenerateService';
import { AppStateService } from './services/AppStateService/AppStateService';
import { PreAggregateStrategy } from './services/AsyncQueryService/PreAggregateStrategy';
import { PreAggregationDuckDbClient } from './services/AsyncQueryService/PreAggregationDuckDbClient';
import { PreAggregationExternalResolver } from './services/AsyncQueryService/PreAggregationExternalResolver';
import { BillingService } from './services/BillingService/BillingService';
import { CommercialCacheService } from './services/CommercialCacheService';
import { CommercialSlackIntegrationService } from './services/CommercialSlackIntegrationService';
import { GoogleServiceAccountTokenProvider } from './services/connections/GoogleServiceAccountTokenProvider';
import { OAuthAuthorizationCodeTokenClient } from './services/connections/OAuthAuthorizationCodeTokenClient';
import { OAuthClientCredentialsTokenProvider } from './services/connections/OAuthClientCredentialsTokenProvider';
import { ContentReviewNotificationService } from './services/ContentReviewNotificationService/ContentReviewNotificationService';
import { ContentReviewRequestService } from './services/ContentReviewRequestService/ContentReviewRequestService';
import { DataAppAnalysisService } from './services/DataAppAnalysisService/DataAppAnalysisService';
import { EmbedService } from './services/EmbedService/EmbedService';
import { ExternalConnectionCoderService } from './services/ExternalConnectionCoderService/ExternalConnectionCoderService';
import { ExternalConnectionService } from './services/ExternalConnectionService/ExternalConnectionService';
import { ExternalQuerySource } from './services/ExternalSourceService/ExternalQuerySource';
import { ExternalSourceService } from './services/ExternalSourceService/ExternalSourceService';
import { HomepageRecommendedActionSkipsService } from './services/HomepageRecommendedActionSkipsService';
import { EnterpriseInstanceBrandService } from './services/InstanceBrandService/InstanceBrandService';
import { EnterpriseLicenseService } from './services/LicenseService/LicenseService';
import { LiveSourceCoderService } from './services/LiveSourceCoderService/LiveSourceCoderService';
import { LiveSourceService } from './services/LiveSourceService/LiveSourceService';
import { ManagedAgentService } from './services/ManagedAgentService/ManagedAgentService';
import { McpService } from './services/McpService/McpService';
import { MobilePushNotificationReconciler } from './services/MobilePushNotificationService/MobilePushNotificationReconciler';
import { MobilePushNotificationService } from './services/MobilePushNotificationService/MobilePushNotificationService';
import { ProjectContextService } from './services/ProjectContextService/ProjectContextService';
import { ProjectHomepageService } from './services/ProjectHomepageService';
import { createPlaygroundAppFileStore } from './services/ProjectService/playgroundAppFiles';
import { provisionPlaygroundProject } from './services/ProjectService/provisionPlaygroundProject';
import { seedTrainingCopyAgentDocuments } from './services/ProjectService/seedPlaygroundAgentDocuments';
import { seedPlaygroundContent } from './services/ProjectService/seedPlaygroundContent';
import { seedTrainingCopyDeepResearchDocument } from './services/ProjectService/seedPlaygroundDeepResearchDocument';
import { seedPlaygroundMetricsTrees } from './services/ProjectService/seedPlaygroundMetricsTrees';
import { ReleaseHighlightsService } from './services/ReleaseHighlightsService/ReleaseHighlightsService';
import { ReleasesService } from './services/ReleasesService/ReleasesService';
import { RoadmapService } from './services/RoadmapService/RoadmapService';
import { SchedulerAiAugmentationService } from './services/SchedulerAiAugmentationService/SchedulerAiAugmentationService';
import { ScimService } from './services/ScimService/ScimService';
import { SecurityContactsService } from './services/SecurityContactsService/SecurityContactsService';
import { developmentViewMiddleware } from './services/SemanticStudioService/developmentViewMiddleware';
import { DraftChecker } from './services/SemanticStudioService/DraftChecker';
import { IncrementalDbtCompileService } from './services/SemanticStudioService/IncrementalDbtCompileService';
import { RepoModelSource } from './services/SemanticStudioService/repoModels';
import { SemanticStudioChatService } from './services/SemanticStudioService/SemanticStudioChatService';
import { SemanticStudioCheckoutService } from './services/SemanticStudioService/SemanticStudioCheckoutService';
import { SemanticStudioService } from './services/SemanticStudioService/SemanticStudioService';
import { ServiceAccountService } from './services/ServiceAccountService/ServiceAccountService';
import { CommercialSlackService } from './services/SlackService/SlackService';
import { SupportService } from './services/SupportService/SupportService';

type EnterpriseAppArguments = Pick<
    AppArguments,
    | 'schedulerWorkerFactory'
    | 'clientProviders'
    | 'serviceProviders'
    | 'modelProviders'
    | 'customExpressMiddlewares'
    | 'pgWireServerFactory'
    | 'beforeShutdown'
>;

// Shared instance so the per-key model list cache is shared across resolvers
const aiModelCatalog = new AiModelCatalog();

export async function getEnterpriseAppArguments(): Promise<EnterpriseAppArguments> {
    if (!lightdashConfig.license.licenseKey) {
        return {};
    }

    const licenseClient = new LicenseClient({
        validationProxyEnabled:
            process.env.LIGHTDASH_LICENSE_VALIDATION_PROXY_ENABLED === 'true',
        offlineLicenseCertificate:
            lightdashConfig.license.licenseCertificate ?? undefined,
    });

    const license = await licenseClient.get(lightdashConfig.license.licenseKey);
    if (license.isValid) {
        Logger.info(
            `Enterprise license for ${lightdashConfig.siteUrl} is valid.`,
        );
    } else {
        Logger.warn(
            `Enterprise license for ${lightdashConfig.siteUrl} ${license.detail} [${license.code}]`,
        );
        return {};
    }

    // Register EE-specific NATS streams
    registerPreAggregateStream();

    return {
        beforeShutdown: async (repository) => {
            await failInFlightAiAgentStreams(repository);
        },
        serviceProviders: {
            analyticsProjectService: ({
                repository,
                models,
                clients,
                context,
            }) =>
                new AnalyticsProjectService({
                    analytics: context.lightdashAnalytics,
                    lightdashConfig: context.lightdashConfig,
                    appModel: models.getAppModel(),
                    getAppGenerateService: () =>
                        repository.getAppGenerateService<AppGenerateService>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    getAiAgentService: () =>
                        repository.getAiAgentService<AiAgentService>(),
                    schedulerClient: clients.getSchedulerClient(),
                    contentAsCodeSnapshotModel:
                        models.getContentAsCodeSnapshotModel(),
                    organizationMemberProfileModel:
                        models.getOrganizationMemberProfileModel(),
                    organizationModel: models.getOrganizationModel(),
                    usageDimensionsModel: models.getUsageDimensionsModel(),
                    coderService: repository.getCoderService(),
                    contentVerificationModel:
                        models.getContentVerificationModel(),
                    spaceModel: models.getSpaceModel(),
                    dashboardModel: models.getDashboardModel(),
                    getDashboardService: () => repository.getDashboardService(),
                    getSavedChartService: () =>
                        repository.getSavedChartService(),
                    projectHomepageModel:
                        models.getProjectHomepageModel<ProjectHomepageModel>(),
                    savedChartModel: models.getSavedChartModel(),
                    projectModel: models.getProjectModel(),
                    projectService: repository.getProjectService(),
                    userModel: models.getUserModel(),
                    usageProcessingModel: models.getUsageProcessingModel(),
                }),
            licenseService: () =>
                new EnterpriseLicenseService({
                    licenseKey: lightdashConfig.license.licenseKey,
                }),
            instanceBrandService: () =>
                new EnterpriseInstanceBrandService({
                    logo: process.env.LIGHTDASH_INSTANCE_LOGO,
                    name: process.env.LIGHTDASH_INSTANCE_NAME,
                }),
            mobilePushNotificationService: ({ models, clients, context }) => {
                const notificationStore =
                    models.getMobilePushNotificationModel<MobilePushNotificationModel>();
                const threadStore = models.getAiAgentModel<AiAgentModel>();
                const scheduler =
                    clients.getSchedulerClient() as CommercialSchedulerClient;
                const apnsClient = clients.getApnsClient();
                const isMobileAccessEnabled = (organizationUuid: string) =>
                    isMobileAppAccessEnabled(
                        models.getFeatureFlagModel(),
                        organizationUuid,
                    );
                const reconciler = new MobilePushNotificationReconciler({
                    notificationStore,
                    threadStore,
                    apnsClient,
                    fcmClient: clients.getFcmClient(),
                    scheduler,
                    analytics: context.lightdashAnalytics,
                    isMobileAppAccessEnabled: isMobileAccessEnabled,
                    completionAlert: undefined,
                });
                return new MobilePushNotificationService({
                    mobilePushNotificationStore: notificationStore,
                    threadStore,
                    projectStore: models.getProjectModel(),
                    mobilePushNotificationsConfig:
                        context.lightdashConfig.mobilePushNotifications,
                    scheduler,
                    reconciler,
                    analytics: context.lightdashAnalytics,
                    apnsClient,
                    isMobileAppAccessEnabled: isMobileAccessEnabled,
                });
            },
            oauthService: ({ models, context, repository }) =>
                new OAuthService({
                    userModel: models.getUserModel(),
                    oauthModel: models.getOauthModel(),
                    lightdashConfig: context.lightdashConfig,
                    getManagedSignInService: () =>
                        repository.getManagedSignInService(),
                    getMobileSignInService: () =>
                        repository.getMobileSignInService(),
                    onGrantRevoked: ({ userId, clientId }) =>
                        models
                            .getMobilePushNotificationModel<MobilePushNotificationModel>()
                            .deleteInstallationsWithoutLiveGrant({
                                userId,
                                clientId,
                            }),
                    onMobileAccessDenied: (grant) =>
                        models
                            .getMobilePushNotificationModel<MobilePushNotificationModel>()
                            .deleteInstallationsOfGrant(grant),
                }),
            linearAppService: ({ models, context, utils }) => {
                const aiAgentReviewNotificationModel =
                    models.getAiAgentReviewNotificationModel<AiAgentReviewNotificationModel>();
                return new LinearAppService({
                    linearAppInstallationsModel:
                        models.getLinearAppInstallationsModel(),
                    encryptionUtil: utils.getEncryptionUtil(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    onWorkspaceChanged: (organizationUuid, trx) =>
                        aiAgentReviewNotificationModel.clearLinearDestinations(
                            organizationUuid,
                            trx,
                        ),
                    onInstallationDeleted: (organizationUuid, trx) =>
                        aiAgentReviewNotificationModel.clearLinearDestinations(
                            organizationUuid,
                            trx,
                        ),
                });
            },
            jiraAppService: ({ models, context, utils }) => {
                const aiAgentReviewNotificationModel =
                    models.getAiAgentReviewNotificationModel<AiAgentReviewNotificationModel>();
                return new JiraAppService({
                    jiraAppInstallationsModel:
                        models.getJiraAppInstallationsModel(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    encryptionUtil: utils.getEncryptionUtil(),
                    onWorkspaceChanged: (organizationUuid, trx) =>
                        aiAgentReviewNotificationModel.clearJiraDestinations(
                            organizationUuid,
                            trx,
                        ),
                    onInstallationDeleted: (organizationUuid, trx) =>
                        aiAgentReviewNotificationModel.clearJiraDestinations(
                            organizationUuid,
                            trx,
                        ),
                });
            },
            projectHomepageService: ({
                models,
                repository,
                clients,
                context,
            }) =>
                new ProjectHomepageService({
                    documentService: repository.getDocumentService(),
                    recentContentService: repository.getRecentContentService(),
                    projectHomepageModel:
                        models.getProjectHomepageModel<ProjectHomepageModel>(),
                    analytics: context.lightdashAnalytics,
                    groupsModel: models.getGroupsModel(),
                    projectModel: models.getProjectModel(),
                    userModel: models.getUserModel(),
                    persistentDownloadFileService:
                        repository.getPersistentDownloadFileService(),
                    slackClient: clients.getSlackClient(),
                    slackAuthenticationModel:
                        models.getSlackAuthenticationModel(),
                    lightdashConfig: context.lightdashConfig,
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                }),
            contentReviewNotificationService: ({
                models,
                repository,
                clients,
            }) =>
                new ContentReviewNotificationService({
                    directAccessModel: models.getDirectAccessModel(),
                    groupsModel: models.getGroupsModel(),
                    notificationsModel: models.getNotificationsModel(),
                    schedulerClient: clients.getSchedulerClient(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                }),
            contentReviewRequestService: ({ models, repository, context }) =>
                new ContentReviewRequestService({
                    aiService: repository.getAiService<AiService>(),
                    savedChartModel: models.getSavedChartModel(),
                    analytics: context.lightdashAnalytics,
                    contentReviewNotificationService:
                        repository.getContentReviewNotificationService<ContentReviewNotificationService>(),
                    contentReviewRequestModel:
                        models.getContentReviewRequestModel(),
                    contentReviewSettingsModel:
                        models.getContentReviewSettingsModel(),
                    contentVerificationModel:
                        models.getContentVerificationModel(),
                    dashboardModel: models.getDashboardModel(),
                    dashboardService: repository.getDashboardService(),
                    savedSqlService: repository.getSavedSqlService(),
                    directAccessFeatureGate:
                        repository.getDirectAccessFeatureGate(),
                    directAccessModel: models.getDirectAccessModel(),
                    documentService: repository.getDocumentService(),
                    groupsModel: models.getGroupsModel(),
                    projectModel: models.getProjectModel(),
                    savedChartService: repository.getSavedChartService(),
                    spaceModel: models.getSpaceModel(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                }),
            semanticStudioService: ({ models, repository, clients, context }) =>
                new SemanticStudioService({
                    analytics: context.lightdashAnalytics,
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    featureFlagModel: models.getFeatureFlagModel(),
                    projectModel: models.getProjectModel(),
                    projectModelDocumentModel:
                        models.getProjectModelDocumentModel<ProjectModelDocumentModel>(),
                    workspaceModel:
                        models.getSemanticStudioWorkspaceModel<SemanticStudioWorkspaceModel>(),
                    projectService: repository.getProjectService(),
                    validationService: repository.getValidationService(),
                    repoModels: new RepoModelSource({
                        githubAppInstallationsModel:
                            models.getGithubAppInstallationsModel(),
                    }),
                    savedChartModel: models.getSavedChartModel(),
                    projectContextModel:
                        models.getProjectContextModel<ProjectContextModel>(),
                    aiWritebackService:
                        repository.getAiWritebackService<AiWritebackService>(),
                    fileStorageClient: clients.getFileStorageClient(),
                }),
            semanticStudioChatService: ({ models, repository }) =>
                new SemanticStudioChatService({
                    ai: repository.getAiAgentService<AiAgentService>(),
                    checkout:
                        repository.getSemanticStudioCheckoutService<SemanticStudioCheckoutService>(),
                    studio: repository.getSemanticStudioService<SemanticStudioService>(),
                    aiWriteback:
                        repository.getAiWritebackService<AiWritebackService>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    workspaceModel:
                        models.getSemanticStudioWorkspaceModel<SemanticStudioWorkspaceModel>(),
                }),
            semanticStudioCheckoutService: ({
                models,
                repository,
                clients,
                context,
            }) =>
                new SemanticStudioCheckoutService({
                    analytics: context.lightdashAnalytics,
                    studio: repository.getSemanticStudioService<SemanticStudioService>(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    projectModel: models.getProjectModel(),
                    workspaceModel:
                        models.getSemanticStudioWorkspaceModel<SemanticStudioWorkspaceModel>(),
                    projectService: repository.getProjectService(),
                    fileStorageClient: clients.getFileStorageClient(),
                    jobModel: models.getJobModel(),
                    writebackPreviewService:
                        repository.getWritebackPreviewService<WritebackPreviewService>(),
                    aiWritebackService:
                        repository.getAiWritebackService<AiWritebackService>(),
                    incrementalDbtCompile:
                        repository.getIncrementalDbtCompileService<IncrementalDbtCompileService>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    ai: {
                        getAvailability: (user) =>
                            repository
                                .getAiOrganizationSettingsService<AiOrganizationSettingsService>()
                                .getRuntimeSettings(user),
                        // A default model, or a Claude model the organization is offered.
                        hasModel: async (organizationUuid, projectUuid) => {
                            const { catalogue, copilotConfig } =
                                await new OrgAiCopilotConfigResolver({
                                    lightdashConfig: context.lightdashConfig,
                                    featureFlagModel:
                                        models.getFeatureFlagModel(),
                                    aiOrganizationSettingsModel:
                                        models.getAiOrganizationSettingsModel(),
                                    aiOrganizationProviderCredentialModel:
                                        models.getAiOrganizationProviderCredentialModel(),
                                    aiModelCatalog,
                                }).getOrgModelCatalogue({
                                    organizationUuid,
                                    projectUuid,
                                    credentialUuid: null,
                                });
                            return (
                                getDefaultModel(copilotConfig) !== null ||
                                findSemanticStudioPreset(catalogue, null) !==
                                    null
                            );
                        },
                    },
                }),
            incrementalDbtCompileService: ({ models, repository, clients }) =>
                new IncrementalDbtCompileService({
                    projectModel: models.getProjectModel(),
                    projectService: repository.getProjectService(),
                    checker: new DraftChecker(repository.getProjectService()),
                    fileStorageClient: clients.getFileStorageClient(),
                    projectCompileLogModel: models.getProjectCompileLogModel(),
                    aiWritebackService:
                        repository.getAiWritebackService<AiWritebackService>(),
                }),
            homepageRecommendedActionSkipsService: ({ models }) =>
                new HomepageRecommendedActionSkipsService({
                    homepageRecommendedActionSkipsModel:
                        models.getHomepageRecommendedActionSkipsModel<HomepageRecommendedActionSkipsModel>(),
                    projectModel: models.getProjectModel(),
                }),
            aiDeepResearchService: ({
                context,
                models,
                clients,
                repository,
            }) => {
                const aiDeepResearchRunModel =
                    models.getAiDeepResearchRunModel<AiDeepResearchRunModel>();
                // The executor finalizes from evidence the service rebuilds,
                // and the service runs the executor. The holder lets each
                // reach the other without either having to exist first.
                const executorHolder: {
                    execute?: AiDeepResearchExecutor['execute'];
                } = {};
                const service: AiDeepResearchService =
                    new AiDeepResearchService({
                        analytics: context.lightdashAnalytics,
                        aiDeepResearchRunModel,
                        aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                        aiAgentService:
                            repository.getAiAgentService<AiAgentService>(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel<AiOrganizationSettingsModel>(),
                        projectModel: models.getProjectModel(),
                        schedulerClient:
                            clients.getSchedulerClient() as CommercialSchedulerClient,
                        asyncQueryService: repository.getAsyncQueryService(),
                        queryHistoryModel: models.getQueryHistoryModel(),
                        userModel: models.getUserModel(),
                        featureFlagService: repository.getFeatureFlagService(),
                        documentService: repository.getDocumentService(),
                        executor: (run, executionContext) =>
                            executorHolder.execute!(run, executionContext),
                    });
                executorHolder.execute = new AiDeepResearchExecutor({
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    aiDeepResearchRunModel,
                    userService: repository.getUserService(),
                    buildEvidencePack: (run, sourceForRun) =>
                        service.buildEvidencePack(run, 0, sourceForRun),
                }).execute;
                return service;
            },
            projectContextService: ({ models }) =>
                new ProjectContextService({
                    agentActionLogModel: models.getAgentActionLogModel(),
                    projectModel: models.getProjectModel(),
                    githubAppInstallationsModel:
                        models.getGithubAppInstallationsModel(),
                    projectContextModel:
                        models.getProjectContextModel<ProjectContextModel>(),
                }),
            aiWritebackService: ({
                context,
                models,
                repository,
                prometheusMetrics,
                clients,
            }) =>
                new AiWritebackService({
                    agentPermissionService:
                        repository.getAgentPermissionService(),
                    agentActionLogModel: models.getAgentActionLogModel(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    projectModel: models.getProjectModel(),
                    projectDbtSourcesModel: models.getProjectDbtSourcesModel(),
                    githubAppInstallationsModel:
                        models.getGithubAppInstallationsModel(),
                    githubAppService: repository.getGithubAppService(),
                    gitlabAppInstallationsModel:
                        models.getGitlabAppInstallationsModel(),
                    aiWritebackThreadModel:
                        models.getAiWritebackThreadModel<AiWritebackThreadModel>(),
                    aiWritebackRunModel:
                        models.getAiWritebackRunModel<AiWritebackRunModel>(),
                    sandboxRegistryModel:
                        models.getSandboxRegistryModel<SandboxRegistryModel>(),
                    pullRequestsModel: models.getPullRequestsModel(),
                    prometheusMetrics,
                    ciService: repository.getCiService(),
                    projectService: repository.getProjectService(),
                    userModel: models.getUserModel(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                }),
            writebackPreviewService: ({ context, models, repository }) =>
                new WritebackPreviewService({
                    lightdashConfig: context.lightdashConfig,
                    projectModel: models.getProjectModel(),
                    projectService: repository.getProjectService(),
                    githubAppInstallationsModel:
                        models.getGithubAppInstallationsModel(),
                    githubClient: {
                        createPullRequestComment,
                        getInstallationToken,
                        getPullRequest,
                        getPullRequestComments,
                    },
                }),
            externalSourceService: ({ context, models, clients }) =>
                new ExternalSourceService({
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    externalSourceModel:
                        models.getExternalSourceModel<ExternalSourceModel>(),
                    projectModel: models.getProjectModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    storageClient:
                        clients.getPreAggregateResultsFileStorageClient(),
                    googleDriveClient: clients.getGoogleDriveClient(),
                    userOAuthGrantsModel: models.getUserOAuthGrantsModel(),
                }),
            querySourceService: ({ models, repository, context }) => {
                const registry = QuerySourceRegistry.withBuiltInSources({
                    asyncQueryService: repository.getAsyncQueryService(),
                    projectService: repository.getProjectService(),
                    lightdashConfig: context.lightdashConfig,
                });
                registry.register(
                    new ApiQuerySource({
                        asyncQueryService: repository.getAsyncQueryService(),
                        getLiveSource: (
                            account,
                            projectUuid,
                            connectionUuid,
                            queryContext,
                            userAttributes,
                            accessAccount,
                        ) =>
                            repository
                                .getLiveSourceService<LiveSourceService>()
                                .getLiveSource(
                                    account,
                                    projectUuid,
                                    connectionUuid,
                                    getLiveRateLimitDeadlineMs(queryContext),
                                    userAttributes,
                                    accessAccount,
                                ),
                        listSchemaTables: (account, projectUuid) =>
                            repository
                                .getLiveSourceService<LiveSourceService>()
                                .listApiSourceSchemaTables(
                                    account,
                                    projectUuid,
                                ),
                    }),
                );
                registry.register(
                    new ExternalQuerySource({
                        asyncQueryService: repository.getAsyncQueryService(),
                        projectService: repository.getProjectService(),
                        externalSourceModel:
                            models.getExternalSourceModel<ExternalSourceModel>(),
                        lightdashConfig: context.lightdashConfig,
                    }),
                );
                return new QuerySourceService({
                    analytics: context.lightdashAnalytics,
                    getAsyncQueryService: () =>
                        repository.getAsyncQueryService(),
                    getAgentPermissionService: () =>
                        repository.getAgentPermissionService(),
                    projectModel: models.getProjectModel(),
                    queryHistoryModel: models.getQueryHistoryModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    registry,
                });
            },
            appGenerateService: ({ context, models, clients, repository }) =>
                new AppGenerateService({
                    agentActionLogModel: models.getAgentActionLogModel(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    analyticsModel: models.getAnalyticsModel(),
                    catalogModel: models.getCatalogModel(),
                    appModel: models.getAppModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    organizationDesignModel:
                        models.getOrganizationDesignModel(),
                    organizationSettingsModel:
                        models.getOrganizationSettingsModel(),
                    pinnedListModel: models.getPinnedListModel(),
                    projectModel: models.getProjectModel(),
                    projectParametersModel: models.getProjectParametersModel(),
                    spaceModel: models.getSpaceModel(),
                    userModel: models.getUserModel(),
                    savedChartModel: models.getSavedChartModel(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    savedChartService: repository.getSavedChartService(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    coderService: repository.getCoderService(),
                    documentService: repository.getDocumentService(),
                    composerChartService: repository.getComposerChartService(),
                    dashboardService: repository.getDashboardService(),
                    projectService: repository.getProjectService(),
                    promoteService: repository.getPromoteService(),
                    externalConnectionModel:
                        models.getExternalConnectionModel(),
                    sandboxRegistryModel:
                        models.getSandboxRegistryModel<SandboxRegistryModel>(),
                    aiCreditService:
                        repository.getAiCreditService<AiCreditService>(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                    sandboxManager: null,
                    appRuntimeS3: null,
                    appThumbnailClient: new AppThumbnailClient({
                        lightdashConfig: context.lightdashConfig,
                        appModel: models.getAppModel(),
                        storage: new AppRuntimeThumbnailStorage({
                            lightdashConfig: context.lightdashConfig,
                        }),
                        organizationSettingsModel:
                            models.getOrganizationSettingsModel(),
                    }),
                    chartRegistryClient: new ChartRegistryClient({
                        lightdashConfig: context.lightdashConfig,
                    }),
                    contentVerificationModel:
                        models.getContentVerificationModel(),
                    contentDraftModel: models.getContentDraftModel(),
                }),
            roadmapService: ({ context }) =>
                new RoadmapService({
                    analytics: context.lightdashAnalytics,
                    lightdashConfig: context.lightdashConfig,
                }),
            billingService: ({ context, models }) =>
                new BillingService({
                    analytics: context.lightdashAnalytics,
                    lightdashConfig: context.lightdashConfig,
                    featureFlagModel: models.getFeatureFlagModel(),
                }),
            releasesService: ({ context, models }) =>
                new ReleasesService({
                    featureFlagModel: models.getFeatureFlagModel(),
                    lightdashConfig: context.lightdashConfig,
                }),
            securityContactsService: ({ context }) =>
                new SecurityContactsService({
                    lightdashConfig: context.lightdashConfig,
                }),
            embedService: ({ repository, context, models }) =>
                new EmbedService({
                    analytics: context.lightdashAnalytics,
                    lightdashConfig: context.lightdashConfig,
                    encryptionUtil: new EncryptionUtil({
                        lightdashConfig: context.lightdashConfig,
                    }),
                    projectService: repository.getProjectService(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    asyncQueryService: repository.getAsyncQueryService(),
                    permissionsService: repository.getPermissionsService(),
                    dashboardModel: models.getDashboardModel(),
                    appModel: models.getAppModel(),
                    embedModel: models.getEmbedModel(),
                    projectModel: models.getProjectModel(),
                    savedChartModel: models.getSavedChartModel(),
                    savedSqlModel: models.getSavedSqlModel(),
                    spaceModel: models.getSpaceModel(),
                    userAttributesModel: models.getUserAttributesModel(),
                    userModel: models.getUserModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    organizationModel: models.getOrganizationModel(),
                    externalConnectionModel:
                        models.getExternalConnectionModel(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                }),
            aiService: ({ repository, context, models }) =>
                new AiService({
                    organizationSettingsModel:
                        models.getOrganizationSettingsModel(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    projectService: repository.getProjectService(),
                    featureFlagService: repository.getFeatureFlagService(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                }),
            aiAgentCoderService: ({ models, repository, context }) =>
                new AiAgentCoderService({
                    groupsModel: models.getGroupsModel(),
                    organizationMemberProfileModel:
                        models.getOrganizationMemberProfileModel(),
                    lightdashConfig: context.lightdashConfig,
                    aiAgentModel: models.getAiAgentModel(),
                    aiAgentSkillService:
                        repository.getAiAgentSkillService<AiAgentSkillService>(),
                    aiAgentSkillModel:
                        models.getAiAgentSkillModel<AiAgentSkillModel>(),
                    aiAgentDocumentModel:
                        models.getAiAgentDocumentModel<AiAgentDocumentModel>(),
                    aiAgentDocumentService:
                        repository.getAiAgentDocumentService<AiAgentDocumentService>(),
                    contentAsCodeProjectSettingsModel:
                        models.getContentAsCodeProjectSettingsModel(),
                    contentAsCodeSnapshotModel:
                        models.getContentAsCodeSnapshotModel(),
                    projectModel: models.getProjectModel(),
                    aiOrganizationSettingsService:
                        repository.getAiOrganizationSettingsService(),
                }),
            aiAgentToolsService: ({ models, repository, context }) =>
                new AiAgentToolsService({
                    agentPermissionService:
                        repository.getAgentPermissionService(),
                    agentActionLogModel: models.getAgentActionLogModel(),
                    builtInSkills: BuiltInSkills,
                    lightdashConfig: context.lightdashConfig,
                    appModel: models.getAppModel(),
                    projectModel: models.getProjectModel(),
                    projectParametersModel: models.getProjectParametersModel(),
                    projectService: repository.getProjectService(),
                    jobModel: models.getJobModel(),
                    userAttributesModel: models.getUserAttributesModel(),
                    asyncQueryService: repository.getAsyncQueryService(),
                    querySourceService: repository.getQuerySourceService(),
                    catalogService: repository.getCatalogService(),
                    contentVerificationModel:
                        models.getContentVerificationModel(),
                    searchModel: models.getSearchModel(),
                    searchService: repository.getSearchService(),
                    spaceService: repository.getSpaceService(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    spaceModel: models.getSpaceModel(),
                    dashboardService: repository.getDashboardService(),
                    dashboardModel: models.getDashboardModel(),
                    savedChartService: repository.getSavedChartService(),
                    savedSqlService: repository.getSavedSqlService(),
                    composerChartService: repository.getComposerChartService(),
                    savedChartModel: models.getSavedChartModel(),
                    coderService: repository.getCoderService(),
                    contentService: repository.getContentService(),
                    documentService: repository.getDocumentService(),
                    appGenerateService:
                        repository.getAppGenerateService<AppGenerateService>(),
                    organizationDesignModel:
                        models.getOrganizationDesignModel(),
                    aiAgentContentValidation: new AiAgentContentValidation(),
                    projectContextModel:
                        models.getProjectContextModel<ProjectContextModel>(),
                    aiAgentDocumentModel:
                        models.getAiAgentDocumentModel<AiAgentDocumentModel>(),
                    aiDeepResearchRunModel:
                        models.getAiDeepResearchRunModel<AiDeepResearchRunModel>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    featureFlagService: repository.getFeatureFlagService(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    shareService: repository.getShareService(),
                    userService: repository.getUserService(),
                    getSchedulerAiAugmentationService: () =>
                        repository.getSchedulerAiAugmentationService<SchedulerAiAugmentationService>(),
                }),
            aiAgentService: ({
                models,
                repository,
                clients,
                context,
                prometheusMetrics,
            }) =>
                new AiAgentService({
                    agentActionLogModel: models.getAgentActionLogModel(),
                    agentPermissionService:
                        repository.getAgentPermissionService(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    userModel: models.getUserModel(),
                    aiAgentModel: models.getAiAgentModel(),
                    aiRouterModel: models.getAiRouterModel<AiRouterModel>(),
                    appModel: models.getAppModel(),
                    organizationDesignModel:
                        models.getOrganizationDesignModel(),
                    appGenerateService:
                        repository.getAppGenerateService<AppGenerateService>(),
                    aiAgentDocumentModel:
                        models.getAiAgentDocumentModel<AiAgentDocumentModel>(),
                    aiAgentSkillModel:
                        models.getAiAgentSkillModel<AiAgentSkillModel>(),
                    mcpToolCallModel:
                        models.getMcpToolCallModel<McpToolCallModel>(),
                    externalSourceModel:
                        models.getExternalSourceModel<ExternalSourceModel>(),
                    aiThreadFileModel:
                        models.getAiThreadFileModel<AiThreadFileModel>(),
                    aiDeepResearchRunModel:
                        models.getAiDeepResearchRunModel<AiDeepResearchRunModel>(),
                    projectContextModel:
                        models.getProjectContextModel<ProjectContextModel>(),
                    catalogModel: models.getCatalogModel(),
                    contentVerificationModel:
                        models.getContentVerificationModel(),
                    groupsModel: models.getGroupsModel(),
                    rolesModel: models.getRolesModel(),
                    featureFlagService: repository.getFeatureFlagService(),
                    slackClient: clients.getSlackClient(),
                    unfurlService: repository.getUnfurlService(),
                    projectService: repository.getProjectService(),
                    catalogService: repository.getCatalogService(),
                    asyncQueryService: repository.getAsyncQueryService(),
                    querySourceService: repository.getQuerySourceService(),
                    liveSourceService:
                        repository.getLiveSourceService<LiveSourceService>(),
                    queryHistoryModel: models.getQueryHistoryModel(),
                    userAttributesModel: models.getUserAttributesModel(),
                    searchModel: models.getSearchModel(),
                    searchService: repository.getSearchService(),
                    slackAuthenticationModel:
                        models.getSlackAuthenticationModel() as CommercialSlackAuthenticationModel,
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    openIdIdentityModel: models.getOpenIdIdentityModel(),
                    spaceService: repository.getSpaceService(),
                    spaceModel: models.getSpaceModel(),
                    projectModel: models.getProjectModel(),
                    coderService: repository.getCoderService(),
                    dashboardService: repository.getDashboardService(),
                    documentService: repository.getDocumentService(),
                    savedChartService: repository.getSavedChartService(),
                    savedSqlService: repository.getSavedSqlService(),
                    composerChartService: repository.getComposerChartService(),
                    contentService: repository.getContentService(),
                    aiCreditService:
                        repository.getAiCreditService<AiCreditService>(),
                    aiOrganizationSettingsService:
                        repository.getAiOrganizationSettingsService(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                    shareService: repository.getShareService(),
                    fileStorageClient: clients.getFileStorageClient(),
                    uploadsFileStorageClient:
                        clients.getUploadsFileStorageClient(),
                    slackUnfurlImageModel: models.getSlackUnfurlImageModel(),
                    persistentDownloadFileService:
                        repository.getPersistentDownloadFileService(),
                    aiAgentContentValidation: new AiAgentContentValidation(),
                    aiWritebackService:
                        repository.getAiWritebackService<AiWritebackService>(),
                    projectContextService:
                        repository.getProjectContextService<ProjectContextService>(),
                    // The API and the scheduler worker both build the service here, so both know Studio's saves.
                    findWritebackSetup: (save) =>
                        repository
                            .getSemanticStudioCheckoutService<SemanticStudioCheckoutService>()
                            .findAgentWritebackSetup(save),
                    incrementalDbtCompileService:
                        repository.getIncrementalDbtCompileService<IncrementalDbtCompileService>(),
                    writebackPreviewService:
                        repository.getWritebackPreviewService<WritebackPreviewService>(),
                    githubAppInstallationsModel:
                        models.getGithubAppInstallationsModel(),
                    githubAppService: repository.getGithubAppService(),
                    aiAgentToolsService:
                        repository.getAiAgentToolsService<AiAgentToolsService>(),
                    pullRequestsModel: models.getPullRequestsModel(),
                    aiAgentReviewClassifierModel:
                        models.getAiAgentReviewClassifierModel<AiAgentReviewClassifierModel>(),
                    aiAgentReviewNotificationModel:
                        models.getAiAgentReviewNotificationModel<AiAgentReviewNotificationModel>(),
                    mobilePushNotificationService:
                        repository.getMobilePushNotificationService<MobilePushNotificationService>(),
                    prometheusMetrics,
                }),
            aiAgentAdminService: ({ models, repository, context, clients }) =>
                new AiAgentAdminService({
                    analytics: context.lightdashAnalytics,
                    aiAgentModel: models.getAiAgentModel(),
                    aiAgentReviewClassifierModel:
                        models.getAiAgentReviewClassifierModel<AiAgentReviewClassifierModel>(),
                    aiAgentReviewNotificationModel:
                        models.getAiAgentReviewNotificationModel<AiAgentReviewNotificationModel>(),
                    aiAgentReviewNotificationService:
                        repository.getAiAgentReviewNotificationService<AiAgentReviewNotificationService>(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    featureFlagService: repository.getFeatureFlagService(),
                    aiOrganizationSettingsService:
                        repository.getAiOrganizationSettingsService(),
                    mcpToolCallModel:
                        models.getMcpToolCallModel<McpToolCallModel>(),
                    projectModel: models.getProjectModel(),
                    projectService: repository.getProjectService(),
                    projectContextService:
                        repository.getProjectContextService<ProjectContextService>(),
                    pullRequestsModel: models.getPullRequestsModel(),
                    githubAppInstallationsModel:
                        models.getGithubAppInstallationsModel(),
                    gitlabAppInstallationsModel:
                        models.getGitlabAppInstallationsModel(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    slackClient: clients.getSlackClient(),
                    userModel: models.getUserModel(),
                    agentActionLogModel: models.getAgentActionLogModel(),
                    lightdashConfig: context.lightdashConfig,
                    writebackPreviewService:
                        repository.getWritebackPreviewService<WritebackPreviewService>(),
                    jobModel: models.getJobModel(),
                }),
            aiAgentReviewNotificationService: ({ models, clients }) =>
                new AiAgentReviewNotificationService({
                    notificationsModel: models.getNotificationsModel(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    aiAgentReviewClassifierModel:
                        models.getAiAgentReviewClassifierModel<AiAgentReviewClassifierModel>(),
                    organizationMemberProfileModel:
                        models.getOrganizationMemberProfileModel(),
                }),
            aiRouterService: ({ models, repository, context }) =>
                new AiRouterService({
                    analytics: context.lightdashAnalytics,
                    lightdashConfig: context.lightdashConfig,
                    aiRouterModel: models.getAiRouterModel<AiRouterModel>(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    dashboardService: repository.getDashboardService(),
                    savedChartService: repository.getSavedChartService(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                }),
            aiAgentDocumentService: ({ models, repository, context }) =>
                new AiAgentDocumentService({
                    analytics: context.lightdashAnalytics,
                    aiAgentDocumentModel:
                        models.getAiAgentDocumentModel<AiAgentDocumentModel>(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    lightdashConfig: context.lightdashConfig,
                    contentAsCodeProjectSettingsModel:
                        models.getContentAsCodeProjectSettingsModel(),
                    contentAsCodeSnapshotModel:
                        models.getContentAsCodeSnapshotModel(),
                    aiAgentModel: models.getAiAgentModel(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                }),
            aiThreadFileService: ({ models, repository, clients, context }) =>
                new AiThreadFileService({
                    aiThreadFileModel:
                        models.getAiThreadFileModel<AiThreadFileModel>(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    uploadsFileStorageClient:
                        clients.getUploadsFileStorageClient(),
                    durableUploadsConfigured:
                        context.lightdashConfig.uploads.s3 !== null,
                }),
            aiAgentSkillService: ({ models, repository, context }) =>
                new AiAgentSkillService({
                    analytics: context.lightdashAnalytics,
                    aiAgentSkillModel:
                        models.getAiAgentSkillModel<AiAgentSkillModel>(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    projectModel: models.getProjectModel(),
                    builtInSkills: BuiltInSkills,
                }),
            aiAgentReviewClassifierService: ({ models, repository, context }) =>
                new AiAgentReviewClassifierService({
                    aiAgentReviewClassifierModel:
                        models.getAiAgentReviewClassifierModel<AiAgentReviewClassifierModel>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    aiAgentDocumentModel:
                        models.getAiAgentDocumentModel<AiAgentDocumentModel>(),
                    aiOrganizationSettingsModel:
                        models.getAiOrganizationSettingsModel(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                    catalogModel: models.getCatalogModel(),
                    projectModel: models.getProjectModel(),
                    projectContextModel:
                        models.getProjectContextModel<ProjectContextModel>(),
                    aiAgentSkillModel:
                        models.getAiAgentSkillModel<AiAgentSkillModel>(),
                    lightdashConfig: context.lightdashConfig,
                    aiAgentReviewNotificationService:
                        repository.getAiAgentReviewNotificationService<AiAgentReviewNotificationService>(),
                }),
            aiCreditService: ({ models, context }) =>
                new AiCreditService({
                    aiCreditUsageModel:
                        models.getAiCreditUsageModel<AiCreditUsageModel>(),
                    aiCreditContractModel:
                        models.getAiCreditContractModel<AiCreditContractModel>(),
                    aiCreditHoldModel:
                        models.getAiCreditHoldModel<AiCreditHoldModel>(),
                    siteUrl: context.lightdashConfig.siteUrl,
                }),
            aiOrganizationSettingsService: ({ models, context, repository }) =>
                new AiOrganizationSettingsService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            context.lightdashConfig,
                            repository.getLicenseService(),
                        ),
                    featureFlagModel: models.getFeatureFlagModel(),
                    aiOrganizationSettingsModel:
                        models.getAiOrganizationSettingsModel(),
                    aiOrganizationProviderCredentialModel:
                        models.getAiOrganizationProviderCredentialModel(),
                    organizationModel: models.getOrganizationModel(),
                    projectModel: models.getProjectModel(),
                    commercialFeatureFlagModel:
                        models.getFeatureFlagModel() as CommercialFeatureFlagModel,
                    lightdashConfig: context.lightdashConfig,
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                }),
            schedulerAiAugmentationService: ({ models, repository, context }) =>
                new SchedulerAiAugmentationService({
                    lightdashConfig: context.lightdashConfig,
                    agentPermissionService:
                        repository.getAgentPermissionService(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    agentActionLogModel: models.getAgentActionLogModel(),
                    projectModel: models.getProjectModel(),
                    warehouseConnectionModel:
                        models.getWarehouseConnectionModel(),
                    aiAccessService: repository.getAiAccessService(),
                    schedulerAiAugmentationModel:
                        models.getSchedulerAiAugmentationModel<SchedulerAiAugmentationModel>(),
                    schedulerService: repository.getSchedulerService(),
                    userModel: models.getUserModel(),
                    dashboardModel: models.getDashboardModel(),
                    asyncQueryService: repository.getAsyncQueryService(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    aiService: repository.getAiService<AiService>(),
                }),
            appStateService: ({ models, repository, context }) =>
                new AppStateService({
                    analytics: context.lightdashAnalytics,
                    appStateModel: models.getAppStateModel<AppStateModel>(),
                    appModel: models.getAppModel(),
                    projectModel: models.getProjectModel(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    featureFlagModel: models.getFeatureFlagModel(),
                }),
            dataAppAnalysisService: ({
                models,
                repository,
                clients,
                context,
            }) =>
                new DataAppAnalysisService({
                    projectModel: models.getProjectModel(),
                    warehouseConnectionModel:
                        models.getWarehouseConnectionModel(),
                    aiAccessService: repository.getAiAccessService(),
                    dataAppAnalysisModel:
                        models.getDataAppAnalysisModel<DataAppAnalysisModel>(),
                    appModel: models.getAppModel(),
                    dashboardModel: models.getDashboardModel(),
                    userModel: models.getUserModel(),
                    schedulerService: repository.getSchedulerService(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    externalConnectionModel:
                        models.getExternalConnectionModel<ExternalConnectionModel>(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    asyncQueryService: repository.getAsyncQueryService(),
                    aiService: repository.getAiService<AiService>(),
                    aiAgentService:
                        repository.getAiAgentService<AiAgentService>(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    aiOrganizationSettingsService:
                        repository.getAiOrganizationSettingsService<AiOrganizationSettingsService>(),
                    analytics: context.lightdashAnalytics,
                }),
            scimService: ({ models, context, repository }) =>
                new ScimService({
                    lightdashConfig: context.lightdashConfig,
                    organizationMemberProfileModel:
                        models.getOrganizationMemberProfileModel(),
                    userModel: models.getUserModel(),
                    userService: repository.getUserService(),
                    emailModel: models.getEmailModel(),
                    analytics: context.lightdashAnalytics,
                    groupsModel: models.getGroupsModel(),
                    serviceAccountModel: models.getServiceAccountModel(),
                    commercialFeatureFlagModel:
                        models.getFeatureFlagModel() as CommercialFeatureFlagModel,
                    rolesModel: models.getRolesModel(),
                    projectModel: models.getProjectModel(),
                    openIdIdentityModel: models.getOpenIdIdentityModel(),
                    scimRequestLogModel:
                        models.getScimRequestLogModel<ScimRequestLogModel>(),
                }),
            serviceAccountService: ({ models, context }) =>
                new ServiceAccountService({
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    serviceAccountModel: models.getServiceAccountModel(),
                    commercialFeatureFlagModel:
                        models.getFeatureFlagModel() as CommercialFeatureFlagModel,
                    projectModel: models.getProjectModel(),
                    rolesModel: models.getRolesModel(),
                }),
            liveSourceService: ({
                models,
                context,
                repository,
                utils,
                clients,
                prometheusMetrics,
            }) =>
                new LiveSourceService({
                    allowedPrivateHostCidrs:
                        context.lightdashConfig.appRuntime
                            .externalConnectionAllowedPrivateHostCidrs,
                    analytics: context.lightdashAnalytics,
                    externalConnectionModel:
                        models.getExternalConnectionModel(),
                    liveSourceModel: models.getLiveSourceModel(),
                    schedulerClient:
                        clients.getSchedulerClient() as CommercialSchedulerClient,
                    projectModel: models.getProjectModel(),
                    userAttributesModel: models.getUserAttributesModel(),
                    savedChartModel: models.getSavedChartModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    projectModelDocumentModel:
                        models.getProjectModelDocumentModel<ProjectModelDocumentModel>(),
                    encryptionUtil: utils.getEncryptionUtil(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    googleTokenProvider:
                        new GoogleServiceAccountTokenProvider(),
                    oauthClientCredentialsTokenProvider:
                        new OAuthClientCredentialsTokenProvider({
                            allowedPrivateHostCidrs:
                                context.lightdashConfig.appRuntime
                                    .externalConnectionAllowedPrivateHostCidrs,
                        }),
                    oauthAuthorizationCodeTokenClient:
                        new OAuthAuthorizationCodeTokenClient({
                            allowedPrivateHostCidrs:
                                context.lightdashConfig.appRuntime
                                    .externalConnectionAllowedPrivateHostCidrs,
                        }),
                    lightdashConfig: context.lightdashConfig,
                    prometheusMetrics,
                }),
            externalConnectionService: ({ models, context, repository }) =>
                new ExternalConnectionService({
                    allowedPrivateHostCidrs:
                        context.lightdashConfig.appRuntime
                            .externalConnectionAllowedPrivateHostCidrs,
                    analytics: context.lightdashAnalytics,
                    externalConnectionModel:
                        models.getExternalConnectionModel(),
                    liveSourceService:
                        repository.getLiveSourceService<LiveSourceService>(),
                    appModel: models.getAppModel(),
                    appGenerateService:
                        repository.getAppGenerateService<AppGenerateService>(),
                    embedService: repository.getEmbedService<EmbedService>(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    googleTokenProvider:
                        new GoogleServiceAccountTokenProvider(),
                    oauthClientCredentialsTokenProvider:
                        new OAuthClientCredentialsTokenProvider({
                            allowedPrivateHostCidrs:
                                context.lightdashConfig.appRuntime
                                    .externalConnectionAllowedPrivateHostCidrs,
                        }),
                    oauthAuthorizationCodeTokenClient:
                        new OAuthAuthorizationCodeTokenClient({
                            allowedPrivateHostCidrs:
                                context.lightdashConfig.appRuntime
                                    .externalConnectionAllowedPrivateHostCidrs,
                        }),
                    lightdashConfig: context.lightdashConfig,
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                }),
            externalConnectionCoderService: ({ models, context, repository }) =>
                new ExternalConnectionCoderService({
                    lightdashConfig: context.lightdashConfig,
                    externalConnectionModel:
                        models.getExternalConnectionModel(),
                    externalConnectionService:
                        repository.getExternalConnectionService<ExternalConnectionService>(),
                }),
            liveSourceCoderService: ({ context, repository, models }) =>
                new LiveSourceCoderService({
                    lightdashConfig: context.lightdashConfig,
                    liveSourceService:
                        repository.getLiveSourceService<LiveSourceService>(),
                    userAttributesModel: models.getUserAttributesModel(),
                }),
            slackIntegrationService: ({ models, context, clients }) =>
                new CommercialSlackIntegrationService({
                    slackAuthenticationModel:
                        models.getSlackAuthenticationModel() as CommercialSlackAuthenticationModel,
                    analytics: context.lightdashAnalytics,
                    slackClient: clients.getSlackClient(),
                    aiAgentModel: models.getAiAgentModel(),
                }),
            releaseHighlightsService: ({ models, context, repository }) =>
                new ReleaseHighlightsService({
                    lightdashConfig: context.lightdashConfig,
                    model: models.getReleaseHighlightsModel<ReleaseHighlightsModel>(),
                    githubClient: new GithubReleaseNotesClient(),
                    roadmapService:
                        repository.getRoadmapService<RoadmapService>(),
                    now: null,
                    aiService: repository.getAiService<AiService>(),
                }),
            supportService: ({ models, context, repository, clients }) =>
                new SupportService({
                    analytics: context.lightdashAnalytics,
                    projectModel: models.getProjectModel(),
                    savedChartModel: models.getSavedChartModel(),
                    dashboardModel: models.getDashboardModel(),
                    spaceModel: models.getSpaceModel(),
                    fileStorageClient: clients.getFileStorageClient(),
                    persistentDownloadFileService:
                        repository.getPersistentDownloadFileService(),
                    organizationModel: models.getOrganizationModel(),
                    unfurlService: repository.getUnfurlService(),
                    projectService: repository.getProjectService(),
                    lightdashConfig: context.lightdashConfig,
                }),
            organizationService: ({ models, context, repository }) =>
                new OrganizationService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            context.lightdashConfig,
                            repository.getLicenseService(),
                        ),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    organizationModel: models.getOrganizationModel(),
                    projectModel: models.getProjectModel(),
                    onboardingModel: models.getOnboardingModel(),
                    organizationMemberProfileModel:
                        models.getOrganizationMemberProfileModel(),
                    userModel: models.getUserModel(),
                    organizationAllowedEmailDomainsModel:
                        models.getOrganizationAllowedEmailDomainsModel(),
                    groupsModel: models.getGroupsModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    rolesModel: models.getRolesModel(),
                    organizationSettingsModel:
                        models.getOrganizationSettingsModel(),
                }),
            projectService: ({ models, context, clients, utils, repository }) =>
                new ProjectService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            context.lightdashConfig,
                            repository.getLicenseService(),
                        ),
                    dbtSourceRefCatalogModel:
                        models.getDbtSourceRefCatalogModel(),
                    getAgentConnectionGrantService: () =>
                        repository.getAgentConnectionGrantService(),
                    refreshTokenRotation: models.getRefreshTokenRotation(),
                    aiAccessService: repository.getAiAccessService(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    projectModel: models.getProjectModel(),
                    projectDbtSourcesModel: models.getProjectDbtSourcesModel(),
                    preAggregateModel: models.getPreAggregateModel(),
                    onboardingModel: models.getOnboardingModel(),
                    savedChartModel: models.getSavedChartModel(),
                    jobModel: models.getJobModel(),
                    emailClient: clients.getEmailClient(),
                    spaceModel: models.getSpaceModel(),
                    documentModel: models.getDocumentModel(),
                    sshKeyPairModel: models.getSshKeyPairModel(),
                    userAttributesModel: models.getUserAttributesModel(),
                    s3CacheClient: clients.getS3CacheClient(),
                    analyticsModel: models.getAnalyticsModel(),
                    dashboardModel: models.getDashboardModel(),
                    userWarehouseCredentialsModel:
                        models.getUserWarehouseCredentialsModel(),
                    warehouseAvailableTablesModel:
                        models.getWarehouseAvailableTablesModel(),
                    warehouseConnectionModel:
                        models.getWarehouseConnectionModel(),
                    warehouseConnectionCompileModel:
                        models.getWarehouseConnectionCompileModel(),
                    warehouseConnectionTablesModel:
                        models.getWarehouseConnectionTablesModel(),
                    warehouseConnectionIdentityModel:
                        models.getWarehouseConnectionIdentityModel(),
                    emailModel: models.getEmailModel(),
                    schedulerClient: clients.getSchedulerClient(),
                    natsClient: clients.getNatsClient(),
                    downloadFileModel: models.getDownloadFileModel(),
                    fileStorageClient: clients.getFileStorageClient(),
                    groupsModel: models.getGroupsModel(),
                    tagsModel: models.getTagsModel(),
                    catalogModel: models.getCatalogModel(),
                    contentModel: models.getContentModel(),
                    encryptionUtil: utils.getEncryptionUtil(),
                    userModel: models.getUserModel(),
                    userOAuthGrantsModel: models.getUserOAuthGrantsModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    projectParametersModel: models.getProjectParametersModel(),
                    organizationModel: models.getOrganizationModel(),
                    projectCompileLogModel: models.getProjectCompileLogModel(),
                    adminNotificationService:
                        repository.getAdminNotificationService(),
                    permissionsService: repository.getPermissionsService(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    directAccessService: repository.getDirectAccessService(),
                    contentVerificationModel:
                        models.getContentVerificationModel(),
                    organizationSettingsModel:
                        models.getOrganizationSettingsModel(),
                    githubAppInstallationsModel:
                        models.getGithubAppInstallationsModel(),
                    projectContextModel:
                        models.getProjectContextModel<ProjectContextModel>(),
                    isProjectContextEnabled: async ({ organizationUuid }) =>
                        repository
                            .getAiOrganizationSettingsService<AiOrganizationSettingsService>()
                            .isAiAgentReviewsEnabled({
                                organizationUuid,
                            }),
                    // Lazy accessor (not the instance) to duplicate the
                    // upstream project's data apps when a preview is created.
                    // AppGenerateService depends on ProjectService, so resolving
                    // it eagerly here would cycle. The EE projectService
                    // provider overrides the core one, so the thunk must be
                    // wired here too — otherwise preview app duplication is a
                    // silent no-op in EE builds.
                    getAppGenerateService: () =>
                        repository.getAppGenerateService<AppGenerateService>(),
                    getDataAppCustomSqlProvenance: (args) =>
                        repository
                            .getAppGenerateService<AppGenerateService>()
                            .getCustomSqlProvenance(args),
                    getAiAgentService: () =>
                        repository.getAiAgentService<AiAgentService>(),
                    provisionPlaygroundProject: ({
                        user,
                        projectService,
                        canViewProject,
                        trigger,
                    }) =>
                        provisionPlaygroundProject({
                            user,
                            projectService,
                            canViewProject,
                            trigger,
                            projectModel: models.getProjectModel(),
                            onboardingModel: models.getOnboardingModel(),
                            catalogService: repository.getCatalogService(),
                            seedPlaygroundContent: ({
                                projectUuid,
                                user: seedUser,
                                content,
                            }) =>
                                seedPlaygroundContent({
                                    projectUuid,
                                    user: seedUser,
                                    content,
                                    spaceModel: models.getSpaceModel(),
                                    savedChartModel:
                                        models.getSavedChartModel(),
                                    dashboardModel: models.getDashboardModel(),
                                    pinnedListModel:
                                        models.getPinnedListModel(),
                                    commentModel: models.getCommentModel(),
                                    tagsModel: models.getTagsModel(),
                                    // The onboarding playground seeds no
                                    // app, agent or research run; those
                                    // belong to the training project.
                                }),
                            analytics: context.lightdashAnalytics,
                        }),
                    seedTrainingCopyEnterpriseContent: async (args) => {
                        // Each sample seeds on its own, so one failing still
                        // leaves the other in the copy.
                        const results = await Promise.allSettled([
                            seedTrainingCopyAgentDocuments({
                                ...args,
                                aiAgentModel: models.getAiAgentModel(),
                                aiAgentDocumentModel:
                                    models.getAiAgentDocumentModel<AiAgentDocumentModel>(),
                            }),
                            args.spaceUuid &&
                                seedTrainingCopyDeepResearchDocument({
                                    projectUuid: args.projectUuid,
                                    spaceUuid: args.spaceUuid,
                                    createdByUserUuid: args.createdByUserUuid,
                                    documentModel: models.getDocumentModel(),
                                    aiDeepResearchRunModel:
                                        models.getAiDeepResearchRunModel<AiDeepResearchRunModel>(),
                                    aiAgentModel:
                                        models.getAiAgentModel<AiAgentModel>(),
                                }),
                        ]);
                        const failure = results.find(
                            (result): result is PromiseRejectedResult =>
                                result.status === 'rejected',
                        );
                        if (failure) throw failure.reason;
                    },
                    provisionTrainingProject: ({ user, projectService }) =>
                        provisionTrainingProject({
                            user,
                            projectService,
                            projectModel: models.getProjectModel(),
                            onboardingModel: models.getOnboardingModel(),
                            catalogService: repository.getCatalogService(),
                            analytics: context.lightdashAnalytics,
                            seedTrainingMetricsTrees: ({
                                projectUuid,
                                user: seedUser,
                                content,
                            }) =>
                                seedPlaygroundMetricsTrees({
                                    projectUuid,
                                    userUuid: seedUser.userUuid,
                                    content,
                                    catalogModel: models.getCatalogModel(),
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
                                    spaceModel: models.getSpaceModel(),
                                    savedChartModel:
                                        models.getSavedChartModel(),
                                    dashboardModel: models.getDashboardModel(),
                                    pinnedListModel:
                                        models.getPinnedListModel(),
                                    commentModel: models.getCommentModel(),
                                    tagsModel: models.getTagsModel(),
                                    appModel: models.getAppModel(),
                                    aiAgentModel:
                                        models.getAiAgentModel<AiAgentModel>(),
                                    aiDeepResearchRunModel:
                                        models.getAiDeepResearchRunModel<AiDeepResearchRunModel>(),
                                    appFileStore: createPlaygroundAppFileStore(
                                        lightdashConfig.appRuntime.s3,
                                    ),
                                }),
                        }),
                }),
            instanceConfigurationService: ({
                models,
                context,
                repository,
                utils,
            }) =>
                new InstanceConfigurationService({
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    organizationModel: models.getOrganizationModel(),
                    projectModel: models.getProjectModel(),
                    userModel: models.getUserModel(),
                    organizationAllowedEmailDomainsModel:
                        models.getOrganizationAllowedEmailDomainsModel(),
                    personalAccessTokenModel:
                        models.getPersonalAccessTokenModel(),
                    emailModel: models.getEmailModel(),
                    projectService: repository.getProjectService(),
                    serviceAccountModel: models.getServiceAccountModel(),
                    embedModel: models.getEmbedModel(),
                    encryptionUtil: utils.getEncryptionUtil(),
                    userAttributesModel: models.getUserAttributesModel(),
                    groupsModel: models.getGroupsModel(),
                    rolesModel: models.getRolesModel(),
                    analyticsProjectService:
                        repository.getAnalyticsProjectService<AnalyticsProjectService>(),
                }),
            asyncQueryService: ({
                models,
                context,
                clients,
                utils,
                repository,
                prometheusMetrics,
            }) =>
                new AsyncQueryService({
                    isAnalyticsProjectEnabled: () =>
                        isAnalyticsProjectAvailable(
                            context.lightdashConfig,
                            repository.getLicenseService(),
                        ),
                    dbtSourceRefCatalogModel:
                        models.getDbtSourceRefCatalogModel(),
                    refreshTokenRotation: models.getRefreshTokenRotation(),
                    aiAccessService: repository.getAiAccessService(),
                    getDocumentService: () => repository.getDocumentService(),
                    getUnfurlService: () => repository.getUnfurlService(),
                    getComposerChartService: () =>
                        repository.getComposerChartService(),
                    contentDraftModel: models.getContentDraftModel(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    projectModel: models.getProjectModel(),
                    projectDbtSourcesModel: models.getProjectDbtSourcesModel(),
                    preAggregateModel: models.getPreAggregateModel(),
                    onboardingModel: models.getOnboardingModel(),
                    savedChartModel: models.getSavedChartModel(),
                    jobModel: models.getJobModel(),
                    emailClient: clients.getEmailClient(),
                    spaceModel: models.getSpaceModel(),
                    documentModel: models.getDocumentModel(),
                    sshKeyPairModel: models.getSshKeyPairModel(),
                    userAttributesModel: models.getUserAttributesModel(),
                    s3CacheClient: clients.getS3CacheClient(),
                    analyticsModel: models.getAnalyticsModel(),
                    dashboardModel: models.getDashboardModel(),
                    userWarehouseCredentialsModel:
                        models.getUserWarehouseCredentialsModel(),
                    warehouseAvailableTablesModel:
                        models.getWarehouseAvailableTablesModel(),
                    warehouseConnectionModel:
                        models.getWarehouseConnectionModel(),
                    warehouseConnectionCompileModel:
                        models.getWarehouseConnectionCompileModel(),
                    warehouseConnectionTablesModel:
                        models.getWarehouseConnectionTablesModel(),
                    warehouseConnectionIdentityModel:
                        models.getWarehouseConnectionIdentityModel(),
                    emailModel: models.getEmailModel(),
                    schedulerClient: clients.getSchedulerClient(),
                    queryCompletionNotifier:
                        repository.getQueryCompletionNotifier(),
                    natsClient: clients.getNatsClient(),
                    downloadFileModel: models.getDownloadFileModel(),
                    fileStorageClient: clients.getFileStorageClient(),
                    groupsModel: models.getGroupsModel(),
                    tagsModel: models.getTagsModel(),
                    catalogModel: models.getCatalogModel(),
                    contentModel: models.getContentModel(),
                    encryptionUtil: utils.getEncryptionUtil(),
                    userModel: models.getUserModel(),
                    userOAuthGrantsModel: models.getUserOAuthGrantsModel(),
                    queryHistoryModel: models.getQueryHistoryModel(),
                    downloadAuditModel: models.getDownloadAuditModel(),
                    cacheService: repository.getCacheService(),
                    savedSqlModel: models.getSavedSqlModel(),
                    resultsStorageClient: clients.getResultsFileStorageClient(),
                    composeEngineClient: repository.getComposeEngineClient(),
                    getQuerySourceService: () =>
                        repository.getQuerySourceService(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    projectParametersModel: models.getProjectParametersModel(),
                    organizationModel: models.getOrganizationModel(),
                    pivotTableService: repository.getPivotTableService(),
                    prometheusMetrics,
                    permissionsService: repository.getPermissionsService(),
                    persistentDownloadFileService:
                        repository.getPersistentDownloadFileService(),
                    organizationAccessService:
                        repository.getOrganizationAccessService(),
                    getLiveSourceForExplore: (
                        account,
                        projectUuid,
                        connectionUuid,
                        queryContext,
                        userAttributes,
                    ) =>
                        repository
                            .getLiveSourceService<LiveSourceService>()
                            .getLiveSourceForExplore(
                                account,
                                projectUuid,
                                connectionUuid,
                                getLiveRateLimitDeadlineMs(queryContext),
                                userAttributes,
                            ),
                    externalSourceTableResolver: (
                        projectUuid,
                        tableUuidOrName,
                    ) =>
                        models
                            .getExternalSourceModel<ExternalSourceModel>()
                            .findTableByUuidOrName(
                                projectUuid,
                                tableUuidOrName,
                            ),
                    preAggregateStrategy: new PreAggregateStrategy({
                        preAggregationDuckDbClient:
                            new PreAggregationDuckDbClient({
                                lightdashConfig: context.lightdashConfig,
                                preAggregateModel:
                                    models.getPreAggregateModel(),
                                projectModel: models.getProjectModel(),
                                prometheusMetrics,
                                sharedResourceLimits: context.lightdashConfig
                                    .preAggregates.duckdbQueryMemoryLimit
                                    ? {
                                          memoryLimit:
                                              context.lightdashConfig
                                                  .preAggregates
                                                  .duckdbQueryMemoryLimit,
                                      }
                                    : undefined,
                            }),
                        preAggregationExternalResolver:
                            new PreAggregationExternalResolver({
                                lightdashConfig: context.lightdashConfig,
                                projectModel: models.getProjectModel(),
                            }),
                        preAggregateDailyStatsModel:
                            models.getPreAggregateDailyStatsModel(),
                        preAggregateResultsStorageClient:
                            clients.getPreAggregateResultsFileStorageClient(),
                        isEnabled: async () =>
                            isPreAggregatesEnabled(context.lightdashConfig),
                        dashboardModel: models.getDashboardModel(),
                        savedChartModel: models.getSavedChartModel(),
                        projectService: repository.getProjectService(),
                    }),
                    projectCompileLogModel: models.getProjectCompileLogModel(),
                    adminNotificationService:
                        repository.getAdminNotificationService(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    directAccessService: repository.getDirectAccessService(),
                    organizationSettingsModel:
                        models.getOrganizationSettingsModel(),
                    getAppGenerateService: () =>
                        repository.getAppGenerateService<AppGenerateService>(),
                    getDataAppCustomSqlProvenance: (args) =>
                        repository
                            .getAppGenerateService<AppGenerateService>()
                            .getCustomSqlProvenance(args),
                }),
            cacheService: ({ context, models, clients }) =>
                new CommercialCacheService({
                    lightdashConfig: context.lightdashConfig,
                    queryHistoryModel: models.getQueryHistoryModel(),
                    projectModel: models.getProjectModel(),
                    storageClient: clients.getResultsFileStorageClient(),
                    featureFlagModel: models.getFeatureFlagModel(),
                }),
            mcpService: ({ context, repository, models }) =>
                new McpService({
                    agentActionLogModel: models.getAgentActionLogModel(),
                    aiAgentModel: models.getAiAgentModel<AiAgentModel>(),
                    aiAccessService: repository.getAiAccessService(),
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    asyncQueryService: repository.getAsyncQueryService(),
                    catalogService: repository.getCatalogService(),
                    contentVerificationService:
                        repository.getContentVerificationService(),
                    projectService: repository.getProjectService(),
                    shareService: repository.getShareService(),
                    userAttributesModel: models.getUserAttributesModel(),
                    searchModel: models.getSearchModel(),
                    spaceService: repository.getSpaceService(),
                    mcpContextModel: models.getMcpContextModel(),
                    mcpToolCallModel:
                        models.getMcpToolCallModel<McpToolCallModel>(),
                    projectModel: models.getProjectModel(),
                    featureFlagService: repository.getFeatureFlagService(),
                    aiOrganizationSettingsService:
                        repository.getAiOrganizationSettingsService(),
                    aiAgentService: repository.getAiAgentService(),
                    aiAgentToolsService:
                        repository.getAiAgentToolsService<AiAgentToolsService>(),
                    aiAgentSkillService:
                        repository.getAiAgentSkillService<AiAgentSkillService>(),
                    aiRouterService:
                        repository.getAiRouterService<AiRouterService>(),
                    aiWritebackService: repository.getAiWritebackService(),
                }),
            slackService: ({ repository, clients }) =>
                new CommercialSlackService({
                    slackClient: clients.getSlackClient(),
                    unfurlService: repository.getUnfurlService(),
                    aiAgentService: repository.getAiAgentService(),
                }),
            managedAgentService: ({ context, models, clients, repository }) =>
                new ManagedAgentService({
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    managedAgentModel: models.getManagedAgentModel(),
                    analyticsModel: models.getAnalyticsModel(),
                    projectModel: models.getProjectModel(),
                    validationModel: models.getValidationModel(),
                    savedChartModel: models.getSavedChartModel(),
                    dashboardModel: models.getDashboardModel(),
                    spaceModel: models.getSpaceModel(),
                    spacePermissionService:
                        repository.getSpacePermissionService(),
                    userModel: models.getUserModel(),
                    agentPermissionService:
                        repository.getAgentPermissionService(),
                    agentActionLogModel: models.getAgentActionLogModel(),
                    featureFlagModel: models.getFeatureFlagModel(),
                    schedulerClient: clients.getSchedulerClient(),
                    slackClient: clients.getSlackClient(),
                    orgAiCopilotConfigResolver: new OrgAiCopilotConfigResolver({
                        lightdashConfig: context.lightdashConfig,
                        featureFlagModel: models.getFeatureFlagModel(),
                        aiOrganizationSettingsModel:
                            models.getAiOrganizationSettingsModel(),
                        aiOrganizationProviderCredentialModel:
                            models.getAiOrganizationProviderCredentialModel(),
                        aiModelCatalog,
                    }),
                    aiOrganizationSettingsService:
                        repository.getAiOrganizationSettingsService(),
                    aiAgentToolsService:
                        repository.getAiAgentToolsService<AiAgentToolsService>(),
                    asyncQueryService: repository.getAsyncQueryService(),
                    aiCreditService:
                        repository.getAiCreditService<AiCreditService>(),
                }),
            deployService: ({ models, clients, repository, context }) =>
                new DeployService({
                    deploySessionModel: models.getDeploySessionModel(),
                    projectModel: models.getProjectModel(),
                    projectService: repository.getProjectService(),
                    schedulerClient: clients.getSchedulerClient(),
                    exploreEnhancer: async (
                        explores,
                        { organizationUuid, startOfWeek, startOfWeekByExplore },
                    ) =>
                        enhanceExploresForPreAggregates({
                            explores,
                            enabled: isPreAggregatesEnabled(
                                context.lightdashConfig,
                            ),
                            startOfWeek,
                            startOfWeekByExplore,
                        }),
                }),
        },
        modelProviders: {
            releaseHighlightsModel: ({ database }) =>
                new ReleaseHighlightsModel({ database }),
            externalSourceModel: ({ database, utils }) =>
                new ExternalSourceModel({
                    database,
                    encryptionUtil: utils.getEncryptionUtil(),
                }),
            projectHomepageModel: ({ database }) =>
                new ProjectHomepageModel({ database }),
            homepageRecommendedActionSkipsModel: ({ database }) =>
                new HomepageRecommendedActionSkipsModel({ database }),
            projectModelDocumentModel: ({ database }) =>
                new ProjectModelDocumentModel({ database }),
            semanticStudioWorkspaceModel: ({ database }) =>
                new SemanticStudioWorkspaceModel({ database }),
            aiAgentModel: ({ database, utils }) =>
                new AiAgentModel({
                    database,
                    lightdashConfig,
                    encryptionUtil: utils.getEncryptionUtil(),
                    aiThreadFileModel: new AiThreadFileModel({ database }),
                }),
            aiAgentDocumentModel: ({ database }) =>
                new AiAgentDocumentModel({ database }),
            aiThreadFileModel: ({ database }) =>
                new AiThreadFileModel({ database }),
            aiAgentSkillModel: ({ database }) =>
                new AiAgentSkillModel({ database }),
            aiWritebackThreadModel: ({ database }) =>
                new AiWritebackThreadModel({ database }),
            aiWritebackRunModel: ({ database }) =>
                new AiWritebackRunModel({ database }),
            aiDeepResearchRunModel: ({ database }) =>
                new AiDeepResearchRunModel({ database }),
            sandboxRegistryModel: ({ database }) =>
                new SandboxRegistryModel({ database }),
            aiAgentReviewClassifierModel: ({ database }) =>
                new AiAgentReviewClassifierModel({ database }),
            aiAgentReviewNotificationModel: ({ database }) =>
                new AiAgentReviewNotificationModel({ database }),
            projectContextModel: ({ database }) =>
                new ProjectContextModel({ database }),
            schedulerAiAugmentationModel: ({ database }) =>
                new SchedulerAiAugmentationModel({ database }),
            dataAppAnalysisModel: ({ database }) =>
                new DataAppAnalysisModel({ database }),
            appStateModel: ({ database }) => new AppStateModel({ database }),
            aiRouterModel: ({ database }) => new AiRouterModel({ database }),
            mcpToolCallModel: ({ database }) =>
                new McpToolCallModel({ database }),
            aiOrganizationSettingsModel: ({ database, utils }) =>
                new AiOrganizationSettingsModel({
                    database,
                    encryptionUtil: utils.getEncryptionUtil(),
                }),
            aiOrganizationProviderCredentialModel: ({ database, utils }) =>
                new AiOrganizationProviderCredentialModel({
                    database,
                    encryptionUtil: utils.getEncryptionUtil(),
                }),
            aiCreditRateCardModel: ({ database }) =>
                new AiCreditRateCardModel({ database }),
            aiCreditContractModel: ({ database }) =>
                new AiCreditContractModel({ database }),
            aiCreditHoldModel: ({ database }) =>
                new AiCreditHoldModel({ database }),
            aiCreditAllowanceAlertModel: ({ database }) =>
                new AiCreditAllowanceAlertModel({ database }),
            aiCreditUsageModel: ({ database, repository }) =>
                new AiCreditUsageModel({
                    database,
                    rateCardModel:
                        repository.getAiCreditRateCardModel<AiCreditRateCardModel>(),
                    contractModel:
                        repository.getAiCreditContractModel<AiCreditContractModel>(),
                    holdModel:
                        repository.getAiCreditHoldModel<AiCreditHoldModel>(),
                    allowanceAlertModel:
                        repository.getAiCreditAllowanceAlertModel<AiCreditAllowanceAlertModel>(),
                }),
            embedModel: ({ database }) => new EmbedModel({ database }),
            mcpContextModel: ({ database }) => new McpContextModel(database),
            slackAuthenticationModel: ({ database }) =>
                new CommercialSlackAuthenticationModel({ database }),
            serviceAccountModel: ({ database }) =>
                new ServiceAccountModel({
                    database,
                    lightdashConfig,
                }),
            scimRequestLogModel: ({ database }) =>
                new ScimRequestLogModel({ database }),
            externalConnectionModel: ({ database, utils }) =>
                new ExternalConnectionModel({
                    database,
                    encryptionUtil: utils.getEncryptionUtil(),
                }),
            liveSourceModel: ({ database }) =>
                new LiveSourceModel({ database }),
            managedAgentModel: ({ database }) =>
                new ManagedAgentModel({ database }),
            mobilePushNotificationModel: ({ database, utils }) =>
                new MobilePushNotificationModel({
                    database,
                    encryptionUtil: utils.getEncryptionUtil(),
                }),
            featureFlagModel: ({ database }) =>
                new CommercialFeatureFlagModel({ database, lightdashConfig }),
        },
        customExpressMiddlewares: [
            (expressApp: Express) => {
                expressApp.use(
                    express.json({
                        limit: lightdashConfig.maxPayloadSize,
                        type: ['application/scim+json'],
                    }),
                );
            },
            (expressApp: Express) => {
                expressApp.use('/api/v1/scim/v2', scimRequestLoggingMiddleware);
            },
            (expressApp: Express) => {
                expressApp.use(developmentViewMiddleware);
            },
        ],
        schedulerWorkerFactory: (context) =>
            new CommercialSchedulerWorker({
                apiSourceCallLog:
                    context.models.getLiveSourceModel<LiveSourceModel>(),
                analyticsProjectService:
                    context.serviceRepository.getAnalyticsProjectService<AnalyticsProjectService>(),
                getAgentConnectionGrantService: () =>
                    context.serviceRepository.getAgentConnectionGrantService(),
                agentActionLogModel: context.models.getAgentActionLogModel(),
                usageDimensionsModel: context.models.getUsageDimensionsModel(),
                usageHistoryModel: context.models.getUsageHistoryModel(),
                usageProcessingModel: context.models.getUsageProcessingModel(),
                featureFlagModel: context.models.getFeatureFlagModel(),
                lightdashConfig: context.lightdashConfig,
                analytics: context.analytics,
                slackClient: context.clients.getSlackClient(),
                unfurlService: context.serviceRepository.getUnfurlService(),
                csvService: context.serviceRepository.getCsvService(),
                dashboardService:
                    context.serviceRepository.getDashboardService(),
                deployService: context.serviceRepository.getDeployService(),
                projectService: context.serviceRepository.getProjectService(),
                schedulerService:
                    context.serviceRepository.getSchedulerService(),
                validationService:
                    context.serviceRepository.getValidationService(),
                contentAsCodeWritebackService:
                    context.serviceRepository.getContentAsCodeWritebackService(),
                userService: context.serviceRepository.getUserService(),
                emailClient: context.clients.getEmailClient(),
                googleDriveClient: context.clients.getGoogleDriveClient(),
                fileStorageClient: context.clients.getFileStorageClient(),
                schedulerClient: context.clients.getSchedulerClient(),
                schedulerAiAugmentation:
                    context.serviceRepository.getSchedulerAiAugmentationService<SchedulerAiAugmentationService>(),
                aiAgentService: context.serviceRepository.getAiAgentService(),
                semanticStudioService:
                    context.serviceRepository.getSemanticStudioService<SemanticStudioService>(),
                semanticStudioCheckoutService:
                    context.serviceRepository.getSemanticStudioCheckoutService<SemanticStudioCheckoutService>(),
                incrementalDbtCompileService:
                    context.serviceRepository.getIncrementalDbtCompileService<IncrementalDbtCompileService>(),
                dataAppAnalysisService:
                    context.serviceRepository.getDataAppAnalysisService<DataAppAnalysisService>(),
                aiWritebackService:
                    context.serviceRepository.getAiWritebackService<AiWritebackService>(),
                aiDeepResearchService:
                    context.serviceRepository.getAiDeepResearchService<AiDeepResearchService>(),
                catalogService: context.serviceRepository.getCatalogService(),
                encryptionUtil: context.utils.getEncryptionUtil(),
                msTeamsClient: context.clients.getMsTeamsClient(),
                googleChatClient: context.clients.getGoogleChatClient(),
                renameService: context.serviceRepository.getRenameService(),
                asyncQueryService:
                    context.serviceRepository.getAsyncQueryService(),
                embedService: context.serviceRepository.getEmbedService(),
                persistentDownloadFileService:
                    context.serviceRepository.getPersistentDownloadFileService(),
                preAggregateModel: context.models.getPreAggregateModel(),
                preAggregateMaterializationService:
                    context.serviceRepository.getPreAggregateMaterializationService(),
                organizationSettingsModel:
                    context.models.getOrganizationSettingsModel(),
                emailWhitelabelService:
                    context.serviceRepository.getEmailWhitelabelService(),
                mobileAppLinkModel: context.models.getMobileAppLinkModel(),
                oauthModel: context.models.getOauthModel(),
                warehouseConnectCodeModel:
                    context.models.getWarehouseConnectCodeModel(),
                deprecatedRouteUsageModel:
                    context.models.getDeprecatedRouteUsageModel(),
                mobileSignInCodeModel:
                    context.models.getMobileSignInCodeModel(),
                authRateLimitModel: context.models.getAuthRateLimitModel(),
                agentConnectionApprovalRequestModel:
                    context.models.getAgentConnectionApprovalRequestModel(),
                aiUsageLedgerModel: context.models.getAiUsageLedgerModel(),
                learnSandboxService:
                    context.serviceRepository.getLearnSandboxService(),
                notificationsService:
                    context.serviceRepository.getNotificationService(),
                composerChartService:
                    context.serviceRepository.getComposerChartService(),
                managedAgentService:
                    context.serviceRepository.getManagedAgentService<ManagedAgentService>(),
                appGenerateService:
                    context.serviceRepository.getAppGenerateService(),
                workerHealth: context.workerHealth,
                aiAgentReviewClassifierService:
                    context.serviceRepository.getAiAgentReviewClassifierService(),
                aiAgentReviewClassifierModel:
                    context.models.getAiAgentReviewClassifierModel<AiAgentReviewClassifierModel>(),
                aiAgentReviewNotificationModel:
                    context.models.getAiAgentReviewNotificationModel<AiAgentReviewNotificationModel>(),
                aiOrganizationSettingsModel:
                    context.models.getAiOrganizationSettingsModel<AiOrganizationSettingsModel>(),
                externalConnectionModel:
                    context.models.getExternalConnectionModel<ExternalConnectionModel>(),
                liveSourceModel:
                    context.models.getLiveSourceModel<LiveSourceModel>(),
                aiAgentReviewNotificationService:
                    context.serviceRepository.getAiAgentReviewNotificationService<AiAgentReviewNotificationService>(),
                jiraAppService: context.serviceRepository.getJiraAppService(),
                linearAppService:
                    context.serviceRepository.getLinearAppService(),
                aiAgentAdminService:
                    context.serviceRepository.getAiAgentAdminService<AiAgentAdminService>(),
                projectContextService:
                    context.serviceRepository.getProjectContextService<ProjectContextService>(),
                projectModel: context.models.getProjectModel(),
                openIdIdentityModel: context.models.getOpenIdIdentityModel(),
                mcpToolCallModel:
                    context.models.getMcpToolCallModel<McpToolCallModel>(),
                scimRequestLogModel:
                    context.models.getScimRequestLogModel<ScimRequestLogModel>(),
                appStateModel: context.models.getAppStateModel<AppStateModel>(),
                projectHomepageService:
                    context.serviceRepository.getProjectHomepageService<ProjectHomepageService>(),
                externalSourceService:
                    context.serviceRepository.getExternalSourceService<ExternalSourceService>(),
                liveSourceService:
                    context.serviceRepository.getLiveSourceService<LiveSourceService>(),
                aiThreadFileService:
                    context.serviceRepository.getAiThreadFileService<AiThreadFileService>(),
                mobilePushNotificationService:
                    context.serviceRepository.getMobilePushNotificationService<MobilePushNotificationService>(),
                contentReviewRequestModel:
                    context.models.getContentReviewRequestModel(),
                contentReviewSettingsModel:
                    context.models.getContentReviewSettingsModel(),
                userModel: context.models.getUserModel(),
                sendAiCreditAllowanceAlerts: sendAiCreditAllowanceAlerts({
                    allowanceAlertModel:
                        context.models.getAiCreditAllowanceAlertModel<AiCreditAllowanceAlertModel>(),
                    contractModel:
                        context.models.getAiCreditContractModel<AiCreditContractModel>(),
                    organizationMemberProfileModel:
                        context.models.getOrganizationMemberProfileModel(),
                    notificationsModel: context.models.getNotificationsModel(),
                    analytics: context.analytics,
                }),
                // A contract period of three months or more can outlast the ledger's 90-day retention.
                findAiUsageLedgerRetainedOrganizations: () =>
                    context.models
                        .getAiCreditContractModel<AiCreditContractModel>()
                        .findOrganizationUuidsResettingEvery(3),
                prometheusMetrics: context.prometheusMetrics,
            }),
        clientProviders: {
            schedulerClient: ({ context, models }) =>
                new CommercialSchedulerClient({
                    lightdashConfig: context.lightdashConfig,
                    analytics: context.lightdashAnalytics,
                    schedulerModel: models.getSchedulerModel(),
                }),
            slackClient: ({ context, models, repository }) =>
                new CommercialSlackClient({
                    analytics: context.lightdashAnalytics,
                    lightdashConfig: context.lightdashConfig,
                    slackAuthenticationModel:
                        models.getSlackAuthenticationModel() as CommercialSlackAuthenticationModel,
                    slackChannelCacheModel: models.getSlackChannelCacheModel(),
                    schedulerClient: repository.getSchedulerClient(),
                }),
        },
        pgWireServerFactory: (serviceRepository, analytics) => {
            // parseConfig fail-fasts when PGWIRE_PORT is set in `require` mode
            // without cert/key, so missing paths here can only mean the
            // explicit `disabled` opt-out (plaintext).
            const { ssl } = lightdashConfig.pgWire;
            const tlsOptions =
                ssl.mode === 'require' && ssl.certPath && ssl.keyPath
                    ? { certPath: ssl.certPath, keyPath: ssl.keyPath }
                    : undefined;
            return new PostgresWireServer(
                createLightdashPgWireHandlers(serviceRepository, analytics),
                { tls: tlsOptions },
            );
        },
    };
}
