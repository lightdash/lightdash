import {
    AgentActionLogTable,
    AgentActionLogTableName,
} from '../database/entities/agentActionLog';
import {
    AgentCapabilityPoliciesTable,
    AgentCapabilityPoliciesTableName,
    AgentSystemRoleCapabilitiesTable,
    AgentSystemRoleCapabilitiesTableName,
    ProjectAgentCapabilityPoliciesTable,
    ProjectAgentCapabilityPoliciesTableName,
} from '../database/entities/agentCapabilityPolicies';
import {
    AgentConnectionApprovalRequestsTable,
    AgentConnectionApprovalRequestsTableName,
} from '../database/entities/agentConnectionApprovalRequests';
import {
    AgentConnectionGrantsTable,
    AgentConnectionGrantsTableName,
} from '../database/entities/agentConnectionGrants';
import {
    AiAgentReasoningTable,
    AiAgentReasoningTableName,
} from '../database/entities/aiAgentReasoning';
import {
    AiAgentWarehouseTableListsTable,
    AiAgentWarehouseTableListsTableName,
} from '../database/entities/aiAgentWarehouseTableLists';
import {
    AiServiceAccountCredentialsTable,
    AiServiceAccountCredentialsTableName,
} from '../database/entities/aiServiceAccountCredentials';
import {
    AiUsageLedgerTable,
    AiUsageLedgerTableName,
} from '../database/entities/aiUsageLedger';
import {
    AnalyticsAppViews,
    AnalyticsAppViewsTableName,
    AnalyticsChartViews,
    AnalyticsChartViewsTableName,
    AnalyticsDashboardViews,
    AnalyticsDashboardViewsTableName,
} from '../database/entities/analytics';
import {
    AppGroupAccessTable,
    AppGroupAccessTableName,
    AppUserAccessTable,
    AppUserAccessTableName,
} from '../database/entities/appAccess';
import {
    AppsTable,
    AppsTableName,
    AppThreadsTable,
    AppThreadsTableName,
    AppVersionsTable,
    AppVersionsTableName,
} from '../database/entities/apps';
import {
    AppSlugMappingsTableName,
    AppSlugMappingTable,
} from '../database/entities/appSlugMappings';
import {
    AuthRateLimitEventsTable,
    AuthRateLimitEventsTableName,
} from '../database/entities/authRateLimitEvents';
import {
    AwsWebIdentityAudiencesTable,
    AwsWebIdentityAudiencesTableName,
} from '../database/entities/awsWebIdentityAudiences';
import {
    CatalogTable,
    CatalogTableName,
    CatalogTagsTable,
    CatalogTagsTableName,
    MetricsTreeEdgesTableName,
    MetricsTreeLocksTableName,
    MetricsTreeNodesTableName,
    MetricsTreesTableName,
    type MetricsTreeEdgesTable,
    type MetricsTreeLocksTable,
    type MetricsTreeNodesTable,
    type MetricsTreesTable,
} from '../database/entities/catalog';
import {
    DashboardTileCommentsTable,
    DashboardTileCommentsTableName,
} from '../database/entities/comments';
import {
    ComposerChartsTable,
    ComposerChartsTableName,
    ComposerChartVersionsTable,
    ComposerChartVersionsTableName,
    DashboardTileComposerChartsTable,
    DashboardTileComposerChartsTableName,
} from '../database/entities/composerCharts';
import {
    ContentAsCodeSnapshotsTableName,
    ContentAsCodeSnapshotTable,
} from '../database/entities/contentAsCodeSnapshots';
import {
    ContentAsCodeProjectSettingsTable,
    ContentAsCodeProjectSettingsTableName,
    ContentAsCodeWritebacksTableName,
    ContentAsCodeWritebackTable,
} from '../database/entities/contentAsCodeWritebacks';
import {
    ContentDraftsTable,
    ContentDraftsTableName,
} from '../database/entities/contentDrafts';
import {
    ContentReviewRequestsTable,
    ContentReviewRequestsTableName,
} from '../database/entities/contentReviewRequests';
import {
    ContentReviewSettingsTable,
    ContentReviewSettingsTableName,
} from '../database/entities/contentReviewSettings';
import {
    ContentVerificationTable,
    ContentVerificationTableName,
} from '../database/entities/contentVerification';
import {
    CredentialBindingsTable,
    CredentialBindingsTableName,
} from '../database/entities/credentialBindings';
import {
    CredentialsTable,
    CredentialsTableName,
} from '../database/entities/credentials';
import {
    CredentialTokenStateTable,
    CredentialTokenStateTableName,
} from '../database/entities/credentialTokenState';
import {
    DashboardGroupAccessTable,
    DashboardGroupAccessTableName,
    DashboardUserAccessTable,
    DashboardUserAccessTableName,
} from '../database/entities/dashboardAccess';
import {
    DashboardsTableName,
    DashboardTable,
    DashboardTabsTable,
    DashboardTabsTableName,
    DashboardTileChartTable,
    DashboardTileChartTableName,
    DashboardTileDataAppsTable,
    DashboardTileDataAppsTableName,
    DashboardTileHeadingsTable,
    DashboardTileHeadingsTableName,
    DashboardTileLoomsTable,
    DashboardTileLoomsTableName,
    DashboardTileMarkdownsTable,
    DashboardTileMarkdownsTableName,
    DashboardTilesTableName,
    DashboardTileTable,
    DashboardTileTypesTableName,
    DashboardVersionsTableName,
    DashboardVersionTable,
    DashboardViewsTableName,
    DashboardViewTable,
} from '../database/entities/dashboards';
import {
    DashboardSlugMappingsTableName,
    DashboardSlugMappingTable,
} from '../database/entities/dashboardSlugMappings';
import {
    DbtSourceRefCatalogsTableName,
    type DbtSourceRefCatalogsTable,
} from '../database/entities/dbtSourceRefCatalogs';
import {
    DeprecatedRouteUsageTableName,
    type DeprecatedRouteUsageTable,
} from '../database/entities/deprecatedRouteUsage';
import {
    DocumentGroupAccessTable,
    DocumentGroupAccessTableName,
    DocumentUserAccessTable,
    DocumentUserAccessTableName,
} from '../database/entities/documentAccess';
import {
    DocumentsTable,
    DocumentsTableName,
    DocumentVersionsTable,
    DocumentVersionsTableName,
} from '../database/entities/documents';
import {
    DownloadAuditTable,
    DownloadAuditTableName,
} from '../database/entities/downloadAudit';
import {
    DownloadFileTable,
    DownloadFileTableName,
} from '../database/entities/downloadFile';
import {
    EmailOneTimePasscodesTableName,
    EmailOneTimePasscodeTable,
} from '../database/entities/emailOneTimePasscodes';
import { EmailTable, EmailTableName } from '../database/entities/emails';
import {
    ExploreNameAllocationsTable,
    ExploreNameAllocationsTableName,
} from '../database/entities/exploreNameAllocations';
import {
    ExternalSourceCredentialsTable,
    ExternalSourceCredentialsTableName,
    ExternalSourceIngestAttemptsTable,
    ExternalSourceIngestAttemptsTableName,
    ExternalSourceObjectsTable,
    ExternalSourceObjectsTableName,
    ExternalSourcesTable,
    ExternalSourcesTableName,
    ExternalSourceTablesTable,
    ExternalSourceTablesTableName,
} from '../database/entities/externalSources';
import {
    FeatureFlagOverridesTable,
    FeatureFlagOverridesTableName,
    FeatureFlagsTable,
    FeatureFlagsTableName,
} from '../database/entities/featureFlags';
import {
    GithubAppInstallationTable,
    GithubAppInstallationTableName,
} from '../database/entities/githubAppInstallation';
import {
    GitlabAppInstallationTable,
    GitlabAppInstallationTableName,
} from '../database/entities/gitlabAppInstallation';
import {
    GitUserCredentialsTable,
    GitUserCredentialsTableName,
} from '../database/entities/gitUserCredentials';
import {
    GroupMembershipTable,
    GroupMembershipTableName,
} from '../database/entities/groupMemberships';
import { GroupTable, GroupTableName } from '../database/entities/groups';
import {
    HeadlessBrowserLoginGrantsTableName,
    HeadlessBrowserLoginGrantTable,
} from '../database/entities/headlessBrowserLoginGrants';
import {
    InviteLinkTable,
    InviteLinkTableName,
} from '../database/entities/inviteLinks';
import {
    JiraAppInstallationTable,
    JiraAppInstallationTableName,
} from '../database/entities/jiraAppInstallation';
import {
    JobsTable,
    JobsTableName,
    JobStepsTable,
    JobStepsTableName,
} from '../database/entities/jobs';
import {
    LearnCommandOutputTable,
    LearnCommandOutputTableName,
    LearnCommandsTable,
    LearnCommandsTableName,
    LearnWorkspaceFilesTable,
    LearnWorkspaceFilesTableName,
} from '../database/entities/learnSandbox';
import {
    LinearAppInstallationTable,
    LinearAppInstallationTableName,
} from '../database/entities/linearAppInstallation';
import {
    ManagedSignInTokenUsesTable,
    ManagedSignInTokenUsesTableName,
} from '../database/entities/managedSignInTokenUses';
import {
    MobileAppLinkRateCountersTable,
    MobileAppLinkRateCountersTableName,
    MobileAppLinksTable,
    MobileAppLinksTableName,
} from '../database/entities/mobileAppLinks';
import {
    MobileSignInCodesTable,
    MobileSignInCodesTableName,
} from '../database/entities/mobileSignInCodes';
import {
    NotificationPreferencesTable,
    NotificationPreferencesTableName,
} from '../database/entities/notificationPreferences';
import {
    NotificationMessagesTable,
    NotificationMessagesTableName,
    NotificationsTable,
    NotificationsTableName,
} from '../database/entities/notifications';
import {
    OAuth2AccessTokensTable,
    OAuth2AccessTokensTableName,
    OAuth2AuthorizationCodesTable,
    OAuth2AuthorizationCodesTableName,
    OAuth2RefreshTokensTable,
    OAuth2RefreshTokensTableName,
} from '../database/entities/oauth2';
import {
    OnboardingTable,
    OnboardingTableName,
} from '../database/entities/onboarding';
import {
    OpenIdIdentitiesTable,
    OpenIdIdentitiesTableName,
} from '../database/entities/openIdIdentities';
import {
    OrganizationAgentIdentityRulesTable,
    OrganizationAgentIdentityRulesTableName,
} from '../database/entities/organizationAgentIdentityRules';
import {
    OrganizationColorPaletteTable,
    OrganizationColorPaletteTableName,
} from '../database/entities/organizationColorPalettes';
import {
    OrganizationDesignFilesTable,
    OrganizationDesignFilesTableName,
} from '../database/entities/organizationDesignFiles';
import {
    OrganizationDesignsTable,
    OrganizationDesignsTableName,
} from '../database/entities/organizationDesigns';
import {
    OrganizationDomainVerificationsTable,
    OrganizationDomainVerificationsTableName,
} from '../database/entities/organizationDomainVerifications';
import {
    OrganizationEmailDomainsTable,
    OrganizationEmailDomainsTableName,
} from '../database/entities/organizationEmailDomains';
import {
    OrganizationMembershipCustomRolesTable,
    OrganizationMembershipCustomRolesTableName,
} from '../database/entities/organizationMembershipCustomRoles';
import {
    OrganizationMembershipsTable,
    OrganizationMembershipsTableName,
} from '../database/entities/organizationMemberships';
import {
    OrganizationTable,
    OrganizationTableName,
} from '../database/entities/organizations';
import {
    OrganizationAllowedEmailDomainProjectsTable,
    OrganizationAllowedEmailDomainProjectsTableName,
    OrganizationAllowedEmailDomainsTable,
    OrganizationAllowedEmailDomainsTableName,
} from '../database/entities/organizationsAllowedEmailDomains';
import {
    OrganizationSettingsTable,
    OrganizationSettingsTableName,
} from '../database/entities/organizationSettings';
import {
    OrganizationSnowflakeAgentClientsTable,
    OrganizationSnowflakeAgentClientsTableName,
} from '../database/entities/organizationSnowflakeAgentClients';
import {
    OrganizationSsoConfigurationsTable,
    OrganizationSsoConfigurationsTableName,
} from '../database/entities/organizationSsoConfigurations';
import {
    OrganizationWarehouseCredentialsTable,
    OrganizationWarehouseCredentialsTableName,
} from '../database/entities/organizationWarehouseCredentials';
import {
    PasswordLoginTable,
    PasswordLoginTableName,
} from '../database/entities/passwordLogins';
import {
    PasswordResetTable,
    PasswordResetTableName,
} from '../database/entities/passwordResetLinks';
import {
    PendingSignupsTable,
    PendingSignupsTableName,
} from '../database/entities/pendingSignups';
import {
    PersistentDownloadFileTable,
    PersistentDownloadFileTableName,
} from '../database/entities/persistentDownloadFile';
import {
    PersonalAccessTokenTable,
    PersonalAccessTokenTableName,
} from '../database/entities/personalAccessTokens';
import {
    PinnedAppTable,
    PinnedAppTableName,
    PinnedChartTable,
    PinnedChartTableName,
    PinnedDashboardTable,
    PinnedDashboardTableName,
    PinnedDocumentTable,
    PinnedDocumentTableName,
    PinnedListTable,
    PinnedListTableName,
    PinnedSpaceTable,
    PinnedSpaceTableName,
} from '../database/entities/pinnedList';
import {
    ProjectDbtSourcesTable,
    ProjectDbtSourcesTableName,
} from '../database/entities/projectDbtSources';
import {
    ProjectGroupAccessTable,
    ProjectGroupAccessTableName,
} from '../database/entities/projectGroupAccess';
import {
    ProjectGroupAccessCustomRolesTable,
    ProjectGroupAccessCustomRolesTableName,
} from '../database/entities/projectGroupAccessCustomRoles';
import {
    ProjectMembershipCustomRolesTable,
    ProjectMembershipCustomRolesTableName,
} from '../database/entities/projectMembershipCustomRoles';
import {
    ProjectMembershipsTable,
    ProjectMembershipsTableName,
} from '../database/entities/projectMemberships';
import {
    ProjectModelChangeSetsTable,
    ProjectModelChangeSetsTableName,
    ProjectModelRevisionsTable,
    ProjectModelRevisionsTableName,
} from '../database/entities/projectModelChangeSets';
import {
    ProjectModelDocumentsTable,
    ProjectModelDocumentsTableName,
} from '../database/entities/projectModelDocuments';
import {
    ProjectModelDraftChangesTable,
    ProjectModelDraftChangesTableName,
} from '../database/entities/projectModelDraftChanges';
import {
    ProjectModelDraftImpactsTable,
    ProjectModelDraftImpactsTableName,
} from '../database/entities/projectModelDraftImpacts';
import {
    ProjectParametersTable,
    ProjectParametersTableName,
} from '../database/entities/projectParameters';
import {
    CachedExploresTable,
    CachedExploresTableName,
    CachedExploreTable,
    CachedExploreTableName,
    CachedWarehouseTable,
    CachedWarehouseTableName,
    PlaygroundBundleVersionsTable,
    PlaygroundBundleVersionsTableName,
    ProjectTable,
    ProjectTableName,
} from '../database/entities/projects';
import {
    ProvisionedOrganizationsTable,
    ProvisionedOrganizationsTableName,
} from '../database/entities/provisionedOrganizations';
import {
    PullRequestsTable,
    PullRequestsTableName,
} from '../database/entities/pullRequests';
import {
    QueryHistoryTable,
    QueryHistoryTableName,
} from '../database/entities/queryHistory';
import {
    RecentContentTable,
    RecentContentTableName,
} from '../database/entities/recentContent';
import {
    RolesTableName,
    RoleTable,
    ScopedRolesTableName,
    ScopedRoleTable,
} from '../database/entities/roles';
import {
    SavedChartAdditionalMetricTable,
    SavedChartAdditionalMetricTableName,
    SavedChartCustomDimensionsTable,
    SavedChartCustomDimensionsTableName,
    SavedChartCustomSqlDimensionsTable,
    SavedChartCustomSqlDimensionsTableName,
    SavedChartsTableName,
    SavedChartTable,
    SavedChartTableCalculationTable,
    SavedChartTableCalculationTableName,
    SavedChartVersionFieldsTable,
    SavedChartVersionFieldsTableName,
    SavedChartVersionSortsTable,
    SavedChartVersionSortsTableName,
    SavedChartVersionsTable,
    SavedChartVersionsTableName,
} from '../database/entities/savedCharts';
import {
    SavedChartSlugMappingsTableName,
    SavedChartSlugMappingTable,
} from '../database/entities/savedChartSlugMappings';
import {
    SavedSqlTable,
    SavedSqlTableName,
    SavedSqlVersionsTable,
    SavedSqlVersionsTableName,
} from '../database/entities/savedSql';
import {
    SavedSqlGroupAccessTable,
    SavedSqlGroupAccessTableName,
    SavedSqlUserAccessTable,
    SavedSqlUserAccessTableName,
} from '../database/entities/savedSqlAccess';
import {
    SchedulerEmailTargetTable,
    SchedulerEmailTargetTableName,
    SchedulerGoogleChatTargetTable,
    SchedulerGoogleChatTargetTableName,
    SchedulerLogTable,
    SchedulerLogTableName,
    SchedulerMsTeamsTargetTable,
    SchedulerMsTeamsTargetTableName,
    SchedulerSlackTargetTable,
    SchedulerSlackTargetTableName,
    SchedulerTable,
    SchedulerTableName,
} from '../database/entities/scheduler';
import { SessionTable, SessionTableName } from '../database/entities/sessions';
import { ShareTable, ShareTableName } from '../database/entities/share';
import {
    SlackAuthTokensTable,
    SlackAuthTokensTableName,
} from '../database/entities/slackAuthentication';
import {
    SlackChannelsTable,
    SlackChannelsTableName,
} from '../database/entities/slackChannels';
import {
    SpaceTable,
    SpaceTableName,
    SpaceUserAccessTable,
    SpaceUserAccessTableName,
} from '../database/entities/spaces';
import {
    SpotlightTableConfigTable,
    SpotlightTableConfigTableName,
} from '../database/entities/spotlightTableConfig';
import {
    SshKeyPairTable,
    SshKeyPairTableName,
} from '../database/entities/sshKeyPairs';
import { TagsTable, TagsTableName } from '../database/entities/tags';
import {
    UsageProcessingStatusTable,
    UsageProcessingStatusTableName,
} from '../database/entities/usageProcessingStatus';
import {
    GroupUserAttributesTable,
    GroupUserAttributeTable,
    OrganizationMemberUserAttributesTable,
    OrganizationMemberUserAttributeTable,
    UserAttributesTable,
    UserAttributeTable,
} from '../database/entities/userAttributes';
import {
    UserAvatarsTable,
    UserAvatarsTableName,
} from '../database/entities/userAvatars';
import {
    UserFavoritesTable,
    UserFavoritesTableName,
} from '../database/entities/userFavorites';
import {
    UserOAuthGrantsTable,
    UserOAuthGrantsTableName,
} from '../database/entities/userOAuthGrants';
import {
    UserOnboardingTable,
    UserOnboardingTableName,
} from '../database/entities/userOnboarding';
import { UserTable, UserTableName } from '../database/entities/users';
import {
    ProjectUserWarehouseCredentialPreferenceTable,
    ProjectUserWarehouseCredentialPreferenceTableName,
    UserWarehouseCredentialsTable,
    UserWarehouseCredentialsTableName,
} from '../database/entities/userWarehouseCredentials';
import {
    ValidationTable,
    ValidationTableName,
} from '../database/entities/validation';
import {
    WarehouseAvailableTablesTable,
    WarehouseAvailableTablesTableName,
} from '../database/entities/warehouseAvailableTables';
import {
    WarehouseConnectCodeTable,
    WarehouseConnectCodeTableName,
} from '../database/entities/warehouseConnectCode';
import {
    WarehouseCredentialTable,
    WarehouseCredentialTableName,
} from '../database/entities/warehouseCredentials';
import {
    AiAgentToolCallErrorTable,
    AiAgentToolCallErrorTableName,
    AiAgentToolCallTable,
    AiAgentToolCallTableName,
    AiAgentToolResultTable,
    AiAgentToolResultTableName,
    AiOrganizationMcpProjectsTable,
    AiOrganizationMcpProjectsTableName,
    AiPageToolResultTable,
    AiPageToolResultTableName,
    AiPromptContextTable,
    AiPromptContextTableName,
    AiPromptDecisionShadowTable,
    AiPromptDecisionShadowTableName,
    AiPromptDecisionTable,
    AiPromptDecisionTableName,
    AiPromptInterruptTable,
    AiPromptInterruptTableName,
    AiPromptSteerTable,
    AiPromptSteerTableName,
    AiPromptTable,
    AiPromptTableName,
    AiSlackPromptTable,
    AiSlackPromptTableName,
    AiSlackThreadTable,
    AiSlackThreadTableName,
    AiSqlApprovalTable,
    AiSqlApprovalTableName,
    AiThreadCompactionTable,
    AiThreadCompactionTableName,
    AiThreadShareTable,
    AiThreadShareTableName,
    AiThreadTable,
    AiThreadTableName,
    AiWebAppPromptTable,
    AiWebAppPromptTableName,
    AiWebAppThreadTable,
    AiWebAppThreadTableName,
    AiWritebackThreadTable,
    AiWritebackThreadTableName,
} from '../ee/database/entities/ai';
import {
    AiAgentGroupAccessTable,
    AiAgentGroupAccessTableName,
    AiAgentInstructionVersionsTable,
    AiAgentInstructionVersionsTableName,
    AiAgentIntegrationTable,
    AiAgentIntegrationTableName,
    AiAgentMcpServerTable,
    AiAgentMcpServerTableName,
    AiAgentSlackIntegrationTable,
    AiAgentSlackIntegrationTableName,
    AiAgentTable,
    AiAgentTableName,
    AiMcpServerCredentialTable,
    AiMcpServerCredentialTableName,
    AiMcpServerTable,
    AiMcpServerTableName,
} from '../ee/database/entities/aiAgent';
import {
    AiAgentDocumentAccessTable,
    AiAgentDocumentAccessTableName,
    AiAgentDocumentTable,
    AiAgentDocumentTableName,
} from '../ee/database/entities/aiAgentDocument';
import {
    AiAgentReviewClassifierRunTable,
    AiAgentReviewClassifierRunTableName,
    AiAgentReviewItemTable,
    AiAgentReviewItemTableName,
    AiAgentReviewRemediationEventsTable,
    AiAgentReviewRemediationEventsTableName,
    AiAgentReviewRemediationTable,
    AiAgentReviewRemediationTableName,
    AiAgentTurnSignalTable,
    AiAgentTurnSignalTableName,
} from '../ee/database/entities/aiAgentReviewClassifier';
import {
    AiAgentSkillAccessTable,
    AiAgentSkillAccessTableName,
    AiAgentSkillTable,
    AiAgentSkillTableName,
    AiAgentSkillVersionTable,
    AiAgentSkillVersionTableName,
} from '../ee/database/entities/aiAgentSkill';
import {
    AiAgentUserPreferencesTable,
    AiAgentUserPreferencesTableName,
} from '../ee/database/entities/aiAgentUserPreferences';
import {
    AiArtifactsTable,
    AiArtifactsTableName,
    AiArtifactVersionsTable,
    AiArtifactVersionsTableName,
} from '../ee/database/entities/aiArtifacts';
import {
    AiCreditAllowanceAlertsTable,
    AiCreditAllowanceAlertsTableName,
    AiCreditContractsTable,
    AiCreditContractsTableName,
    AiCreditHoldsTable,
    AiCreditHoldsTableName,
    AiCreditRateCardTable,
    AiCreditRateCardTableName,
} from '../ee/database/entities/aiCredits';
import {
    AiEvalPromptTable,
    AiEvalPromptTableName,
    AiEvalRunResultAssessmentTable,
    AiEvalRunResultAssessmentTableName,
    AiEvalRunResultTable,
    AiEvalRunResultTableName,
    AiEvalRunTable,
    AiEvalRunTableName,
    AiEvalTable,
    AiEvalTableName,
} from '../ee/database/entities/aiEvals';
import {
    AiReviewJiraDestinationTable,
    AiReviewJiraDestinationTableName,
    AiReviewLinearDestinationTable,
    AiReviewLinearDestinationTableName,
    AiReviewNotificationLogTable,
    AiReviewNotificationLogTableName,
    AiReviewNotificationSettingsTable,
    AiReviewNotificationSettingsTableName,
} from '../ee/database/entities/aiReviewNotifications';
import {
    AiRouterDecisionTable,
    AiRouterDecisionTableName,
    AiRouterTable,
    AiRouterTableName,
} from '../ee/database/entities/aiRouter';
import {
    AiSlackArtifactDeliveriesTable,
    AiSlackArtifactDeliveriesTableName,
} from '../ee/database/entities/aiSlackArtifactDeliveries';
import {
    AiThreadFileTable,
    AiThreadFileTableName,
    AiThreadImageObjectTable,
    AiThreadImageObjectTableName,
} from '../ee/database/entities/aiThreadFile';
import {
    AppSharedStateHistoryTable,
    AppSharedStateHistoryTableName,
    AppSharedStateTable,
    AppSharedStateTableName,
    AppUserStateTable,
    AppUserStateTableName,
} from '../ee/database/entities/appState';
import {
    ComposerQueryNodesTable,
    ComposerQueryNodesTableName,
    ComposerSessionsTable,
    ComposerSessionsTableName,
} from '../ee/database/entities/composerQueryNodes';
import {
    DataAppAnalysesTable,
    DataAppAnalysesTableName,
    DataAppAnalysisDailyCountersTable,
    DataAppAnalysisDailyCountersTableName,
    DataAppAnalysisRateCountersTable,
    DataAppAnalysisRateCountersTableName,
} from '../ee/database/entities/dataAppAnalyses';
import {
    ApiSourceCallsTable,
    ApiSourceCallsTableName,
    ApiSourceRateBucketsTable,
    ApiSourceRateBucketsTableName,
    ApiSourceRatePacingTable,
    ApiSourceRatePacingTableName,
    ApiSourceRateSlotsTable,
    ApiSourceRateSlotsTableName,
    AppExternalConnectionsTable,
    AppExternalConnectionsTableName,
    ExternalConnectionRateCountersTable,
    ExternalConnectionRateCountersTableName,
    ExternalConnectionSamplesTable,
    ExternalConnectionSamplesTableName,
    ExternalConnectionSecretsTable,
    ExternalConnectionSecretsTableName,
    ExternalConnectionsTable,
    ExternalConnectionsTableName,
} from '../ee/database/entities/externalConnections';
import {
    HomepageRecommendedActionSkipsTable,
    HomepageRecommendedActionSkipsTableName,
} from '../ee/database/entities/homepageRecommendedActionSkips';
import {
    LiveSourceModelChangesTable,
    LiveSourceModelChangesTableName,
} from '../ee/database/entities/liveSourceModelChanges';
import {
    LiveSourceRefreshesTable,
    LiveSourceRefreshesTableName,
} from '../ee/database/entities/liveSourceRefreshes';
import {
    ManagedAgentActionsTable,
    ManagedAgentActionsTableName,
    ManagedAgentProtectionsTable,
    ManagedAgentProtectionsTableName,
    ManagedAgentRunsTable,
    ManagedAgentRunsTableName,
    ManagedAgentSettingsTable,
    ManagedAgentSettingsTableName,
} from '../ee/database/entities/managedAgent';
import {
    ManagedAgentQueryUsageDailyTable,
    ManagedAgentQueryUsageDailyTableName,
    ManagedAgentQueryUsageSummarizedDaysTable,
    ManagedAgentQueryUsageSummarizedDaysTableName,
} from '../ee/database/entities/managedAgentQueryUsage';
import {
    McpSessionClientInfoTable,
    McpSessionClientInfoTableName,
    McpToolCallTable,
    McpToolCallTableName,
} from '../ee/database/entities/mcpToolCall';
import {
    AiAgentLiveActivitiesTableName,
    AiAgentLiveActivityStartAttemptsTableName,
    AiAgentLiveActivityStartAttemptTable,
    AiAgentLiveActivityTable,
    MobilePushInstallationsTableName,
    MobilePushInstallationTable,
} from '../ee/database/entities/mobilePushNotifications';
import {
    OrganizationBrandLogoFilesTable,
    OrganizationBrandLogoFilesTableName,
} from '../ee/database/entities/organizationBrand';
import {
    OrganizationHomepageSettingsTable,
    OrganizationHomepageSettingsTableName,
} from '../ee/database/entities/organizationHomepageSettings';
import {
    PreAggregateDailyStatsTable,
    PreAggregateDailyStatsTableName,
} from '../ee/database/entities/preAggregateDailyStats';
import {
    PreAggregateDefinitionsTable,
    PreAggregateDefinitionsTableName,
    PreAggregateMaterializationsTable,
    PreAggregateMaterializationsTableName,
} from '../ee/database/entities/preAggregates';
import {
    AnnouncementsTable,
    AnnouncementsTableName,
    HomepageAssignmentsTable,
    HomepageAssignmentsTableName,
    HomepagesTableName,
    ProjectHomepagesTable,
} from '../ee/database/entities/projectHomepages';
import {
    ReleaseHighlightsTable,
    ReleaseHighlightsTableName,
} from '../ee/database/entities/releaseHighlights';
import {
    SchedulerAiAugmentationTable,
    SchedulerAiAugmentationTableName,
} from '../ee/database/entities/schedulerAiAugmentation';
import {
    ScimRequestLogsTableName,
    ScimRequestLogTable,
} from '../ee/database/entities/scimRequestLogs';
import {
    SemanticStudioBranchCompilesTable,
    SemanticStudioBranchCompilesTableName,
} from '../ee/database/entities/semanticStudioBranchCompiles';
import {
    SemanticStudioWorkspacesTable,
    SemanticStudioWorkspacesTableName,
} from '../ee/database/entities/semanticStudioWorkspaces';
import {
    ServiceAccountsTableName,
    ServiceAccountTable,
} from '../ee/database/entities/serviceAccounts';
import {
    SlackChannelProjectMappingsTable,
    SlackChannelProjectMappingsTableName,
} from '../ee/database/entities/slackChannelProjectMappings';

declare module 'knex/types/tables' {
    interface Tables {
        [OAuth2AuthorizationCodesTableName]: OAuth2AuthorizationCodesTable;
        [OAuth2AccessTokensTableName]: OAuth2AccessTokensTable;
        [OAuth2RefreshTokensTableName]: OAuth2RefreshTokensTable;
        [AiOrganizationMcpProjectsTableName]: AiOrganizationMcpProjectsTable;
        [ExploreNameAllocationsTableName]: ExploreNameAllocationsTable;
        [DbtSourceRefCatalogsTableName]: DbtSourceRefCatalogsTable;
        [ReleaseHighlightsTableName]: ReleaseHighlightsTable;
        [AgentCapabilityPoliciesTableName]: AgentCapabilityPoliciesTable;
        [ProjectAgentCapabilityPoliciesTableName]: ProjectAgentCapabilityPoliciesTable;
        [AgentConnectionGrantsTableName]: AgentConnectionGrantsTable;
        [AgentConnectionApprovalRequestsTableName]: AgentConnectionApprovalRequestsTable;
        [AgentSystemRoleCapabilitiesTableName]: AgentSystemRoleCapabilitiesTable;
        [AgentActionLogTableName]: AgentActionLogTable;
        [CredentialBindingsTableName]: CredentialBindingsTable;
        [CredentialTokenStateTableName]: CredentialTokenStateTable;
        [CredentialsTableName]: CredentialsTable;
        [OrganizationAgentIdentityRulesTableName]: OrganizationAgentIdentityRulesTable;
        [AiServiceAccountCredentialsTableName]: AiServiceAccountCredentialsTable;
        [AiAgentWarehouseTableListsTableName]: AiAgentWarehouseTableListsTable;
        [OrganizationSnowflakeAgentClientsTableName]: OrganizationSnowflakeAgentClientsTable;
        [DocumentsTableName]: DocumentsTable;
        [DocumentVersionsTableName]: DocumentVersionsTable;
        [InviteLinkTableName]: InviteLinkTable;
        [OrganizationTableName]: OrganizationTable;
        [UserTableName]: UserTable;
        [UserAvatarsTableName]: UserAvatarsTable;
        [UserOnboardingTableName]: UserOnboardingTable;
        [EmailTableName]: EmailTable;
        [ExternalSourcesTableName]: ExternalSourcesTable;
        [ExternalSourceTablesTableName]: ExternalSourceTablesTable;
        [ExternalSourceCredentialsTableName]: ExternalSourceCredentialsTable;
        [ExternalSourceIngestAttemptsTableName]: ExternalSourceIngestAttemptsTable;
        [ExternalSourceObjectsTableName]: ExternalSourceObjectsTable;
        [FeatureFlagsTableName]: FeatureFlagsTable;
        [FeatureFlagOverridesTableName]: FeatureFlagOverridesTable;
        [SessionTableName]: SessionTable;
        [WarehouseCredentialTableName]: WarehouseCredentialTable;
        [UserWarehouseCredentialsTableName]: UserWarehouseCredentialsTable;
        [ProjectUserWarehouseCredentialPreferenceTableName]: ProjectUserWarehouseCredentialPreferenceTable;
        [ProjectTableName]: ProjectTable;
        [PlaygroundBundleVersionsTableName]: PlaygroundBundleVersionsTable;
        [ProjectDbtSourcesTableName]: ProjectDbtSourcesTable;
        [SavedChartsTableName]: SavedChartTable;
        [SavedChartSlugMappingsTableName]: SavedChartSlugMappingTable;
        [DashboardSlugMappingsTableName]: DashboardSlugMappingTable;
        [AppSlugMappingsTableName]: AppSlugMappingTable;
        [SavedChartVersionsTableName]: SavedChartVersionsTable;
        [SavedChartVersionFieldsTableName]: SavedChartVersionFieldsTable;
        [SavedChartVersionSortsTableName]: SavedChartVersionSortsTable;
        [SavedChartTableCalculationTableName]: SavedChartTableCalculationTable;
        [SavedChartAdditionalMetricTableName]: SavedChartAdditionalMetricTable;
        [SavedSqlTableName]: SavedSqlTable;
        [SavedSqlVersionsTableName]: SavedSqlVersionsTable;
        [SavedSqlUserAccessTableName]: SavedSqlUserAccessTable;
        [SavedSqlGroupAccessTableName]: SavedSqlGroupAccessTable;
        [SpaceTableName]: SpaceTable;
        [DashboardsTableName]: DashboardTable;
        [DashboardUserAccessTableName]: DashboardUserAccessTable;
        [DocumentUserAccessTableName]: DocumentUserAccessTable;
        [DocumentGroupAccessTableName]: DocumentGroupAccessTable;
        [DashboardGroupAccessTableName]: DashboardGroupAccessTable;
        [DashboardVersionsTableName]: DashboardVersionTable;
        [DashboardViewsTableName]: DashboardViewTable;
        [DashboardTilesTableName]: DashboardTileTable;
        [DashboardTileTypesTableName]: DashboardTileTypesTable;
        [DashboardTileChartTableName]: DashboardTileChartTable;
        [DashboardTileLoomsTableName]: DashboardTileLoomsTable;
        [DashboardTileMarkdownsTableName]: DashboardTileMarkdownsTable;
        [DashboardTileHeadingsTableName]: DashboardTileHeadingsTable;
        [DashboardTileDataAppsTableName]: DashboardTileDataAppsTable;
        [DashboardTileComposerChartsTableName]: DashboardTileComposerChartsTable;
        [ComposerChartsTableName]: ComposerChartsTable;
        [ComposerChartVersionsTableName]: ComposerChartVersionsTable;
        [OnboardingTableName]: OnboardingTable;
        [OpenIdIdentitiesTableName]: OpenIdIdentitiesTable;
        [OrganizationMembershipsTableName]: OrganizationMembershipsTable;
        [OrganizationMembershipCustomRolesTableName]: OrganizationMembershipCustomRolesTable;
        [PasswordResetTableName]: PasswordResetTable;
        [PendingSignupsTableName]: PendingSignupsTable;
        [ProvisionedOrganizationsTableName]: ProvisionedOrganizationsTable;
        [AuthRateLimitEventsTableName]: AuthRateLimitEventsTable;
        [PasswordLoginTableName]: PasswordLoginTable;
        [CachedExploresTableName]: CachedExploresTable;
        [CachedExploreTableName]: CachedExploreTable;
        [CachedWarehouseTableName]: CachedWarehouseTable;
        [JobsTableName]: JobsTable;
        [JobStepsTableName]: JobStepsTable;
        [PersonalAccessTokenTableName]: PersonalAccessTokenTable;
        [ProjectMembershipsTableName]: ProjectMembershipsTable;
        [ProjectMembershipCustomRolesTableName]: ProjectMembershipCustomRolesTable;
        [ProjectGroupAccessTableName]: ProjectGroupAccessTable;
        [ProjectGroupAccessCustomRolesTableName]: ProjectGroupAccessCustomRolesTable;
        [ShareTableName]: ShareTable;
        [SpaceUserAccessTableName]: SpaceUserAccessTable;
        [SlackAuthTokensTableName]: SlackAuthTokensTable;
        [SlackChannelsTableName]: SlackChannelsTable;
        [AnalyticsChartViewsTableName]: AnalyticsChartViews;
        [RecentContentTableName]: RecentContentTable;
        [AnalyticsDashboardViewsTableName]: AnalyticsDashboardViews;
        [AnalyticsAppViewsTableName]: AnalyticsAppViews;
        [PinnedListTableName]: PinnedListTable;
        [PinnedChartTableName]: PinnedChartTable;
        [PinnedDashboardTableName]: PinnedDashboardTable;
        [PinnedSpaceTableName]: PinnedSpaceTable;
        [PinnedAppTableName]: PinnedAppTable;
        [PinnedDocumentTableName]: PinnedDocumentTable;
        [SchedulerTableName]: SchedulerTable;
        [SchedulerSlackTargetTableName]: SchedulerSlackTargetTable;
        [SchedulerEmailTargetTableName]: SchedulerEmailTargetTable;
        [SchedulerMsTeamsTargetTableName]: SchedulerMsTeamsTargetTable;
        [SchedulerGoogleChatTargetTableName]: SchedulerGoogleChatTargetTable;
        [EmailOneTimePasscodesTableName]: EmailOneTimePasscodeTable;
        [SchedulerLogTableName]: SchedulerLogTable;
        [OrganizationAllowedEmailDomainsTableName]: OrganizationAllowedEmailDomainsTable;
        [OrganizationAllowedEmailDomainProjectsTableName]: OrganizationAllowedEmailDomainProjectsTable;
        [OrganizationSettingsTableName]: OrganizationSettingsTable;
        [OrganizationSsoConfigurationsTableName]: OrganizationSsoConfigurationsTable;
        [OrganizationDomainVerificationsTableName]: OrganizationDomainVerificationsTable;
        [OrganizationEmailDomainsTableName]: OrganizationEmailDomainsTable;
        [ValidationTableName]: ValidationTable;
        [GroupTableName]: GroupTable;
        [GroupMembershipTableName]: GroupMembershipTable;
        [HeadlessBrowserLoginGrantsTableName]: HeadlessBrowserLoginGrantTable;
        [MobileSignInCodesTableName]: MobileSignInCodesTable;
        [SshKeyPairTableName]: SshKeyPairTable;
        [AwsWebIdentityAudiencesTableName]: AwsWebIdentityAudiencesTable;
        [UserAttributesTable]: UserAttributeTable;
        [OrganizationMemberUserAttributesTable]: OrganizationMemberUserAttributeTable;
        [GroupUserAttributesTable]: GroupUserAttributeTable;
        [SavedChartCustomDimensionsTableName]: SavedChartCustomDimensionsTable;
        [SavedChartCustomSqlDimensionsTableName]: SavedChartCustomSqlDimensionsTable;
        [DownloadFileTableName]: DownloadFileTable;
        [PersistentDownloadFileTableName]: PersistentDownloadFileTable;
        [DownloadAuditTableName]: DownloadAuditTable;
        [GithubAppInstallationTableName]: GithubAppInstallationTable;
        [GitlabAppInstallationTableName]: GitlabAppInstallationTable;
        [JiraAppInstallationTableName]: JiraAppInstallationTable;
        [LinearAppInstallationTableName]: LinearAppInstallationTable;
        [GitUserCredentialsTableName]: GitUserCredentialsTable;
        [UserOAuthGrantsTableName]: UserOAuthGrantsTable;
        [ManagedSignInTokenUsesTableName]: ManagedSignInTokenUsesTable;
        [PullRequestsTableName]: PullRequestsTable;
        [DashboardTileCommentsTableName]: DashboardTileCommentsTable;
        [AiThreadTableName]: AiThreadTable;
        [AiThreadShareTableName]: AiThreadShareTable;
        [AiSlackThreadTableName]: AiSlackThreadTable;
        [AiWebAppThreadTableName]: AiWebAppThreadTable;
        [AiPromptTableName]: AiPromptTable;
        [AiPromptInterruptTableName]: AiPromptInterruptTable;
        [AiPromptSteerTableName]: AiPromptSteerTable;
        [AiPromptContextTableName]: AiPromptContextTable;
        [AiPromptDecisionTableName]: AiPromptDecisionTable;
        [AiPromptDecisionShadowTableName]: AiPromptDecisionShadowTable;
        [AiThreadCompactionTableName]: AiThreadCompactionTable;
        [AiArtifactsTableName]: AiArtifactsTable;
        [AiArtifactVersionsTableName]: AiArtifactVersionsTable;
        [ComposerQueryNodesTableName]: ComposerQueryNodesTable;
        [ComposerSessionsTableName]: ComposerSessionsTable;
        [AiSlackPromptTableName]: AiSlackPromptTable;
        [AiSlackArtifactDeliveriesTableName]: AiSlackArtifactDeliveriesTable;
        [AiWebAppPromptTableName]: AiWebAppPromptTable;
        [AiWritebackThreadTableName]: AiWritebackThreadTable;
        [MobilePushInstallationsTableName]: MobilePushInstallationTable;
        [AiAgentLiveActivitiesTableName]: AiAgentLiveActivityTable;
        [AiAgentLiveActivityStartAttemptsTableName]: AiAgentLiveActivityStartAttemptTable;
        [HomepageRecommendedActionSkipsTableName]: HomepageRecommendedActionSkipsTable;
        [ProjectModelDocumentsTableName]: ProjectModelDocumentsTable;
        [ProjectModelChangeSetsTableName]: ProjectModelChangeSetsTable;
        [ProjectModelRevisionsTableName]: ProjectModelRevisionsTable;
        [ProjectModelDraftChangesTableName]: ProjectModelDraftChangesTable;
        [SemanticStudioWorkspacesTableName]: SemanticStudioWorkspacesTable;
        [LiveSourceModelChangesTableName]: LiveSourceModelChangesTable;
        [LiveSourceRefreshesTableName]: LiveSourceRefreshesTable;
        [SemanticStudioBranchCompilesTableName]: SemanticStudioBranchCompilesTable;
        [ProjectModelDraftImpactsTableName]: ProjectModelDraftImpactsTable;
        [AiAgentTableName]: AiAgentTable;
        [AiAgentDocumentTableName]: AiAgentDocumentTable;
        [AiAgentDocumentAccessTableName]: AiAgentDocumentAccessTable;
        [AiThreadFileTableName]: AiThreadFileTable;
        [AiThreadImageObjectTableName]: AiThreadImageObjectTable;
        [AiAgentSkillTableName]: AiAgentSkillTable;
        [AiAgentSkillVersionTableName]: AiAgentSkillVersionTable;
        [AiAgentSkillAccessTableName]: AiAgentSkillAccessTable;
        [AiAgentReviewClassifierRunTableName]: AiAgentReviewClassifierRunTable;
        [AiAgentTurnSignalTableName]: AiAgentTurnSignalTable;
        [AiAgentReviewItemTableName]: AiAgentReviewItemTable;
        [AiAgentReviewRemediationTableName]: AiAgentReviewRemediationTable;
        [AiAgentReviewRemediationEventsTableName]: AiAgentReviewRemediationEventsTable;
        [AiAgentGroupAccessTableName]: AiAgentGroupAccessTable;
        [AiAgentIntegrationTableName]: AiAgentIntegrationTable;
        [AiAgentSlackIntegrationTableName]: AiAgentSlackIntegrationTable;
        [AiAgentInstructionVersionsTableName]: AiAgentInstructionVersionsTable;
        [AiMcpServerTableName]: AiMcpServerTable;
        [AiMcpServerCredentialTableName]: AiMcpServerCredentialTable;
        [AiAgentMcpServerTableName]: AiAgentMcpServerTable;
        [AiAgentUserPreferencesTableName]: AiAgentUserPreferencesTable;
        [HomepagesTableName]: ProjectHomepagesTable;
        [HomepageAssignmentsTableName]: HomepageAssignmentsTable;
        [OrganizationHomepageSettingsTableName]: OrganizationHomepageSettingsTable;
        [AnnouncementsTableName]: AnnouncementsTable;
        [AiAgentReasoningTableName]: AiAgentReasoningTable;
        [AiAgentToolCallTableName]: AiAgentToolCallTable;
        [AiAgentToolCallErrorTableName]: AiAgentToolCallErrorTable;
        [AiAgentToolResultTableName]: AiAgentToolResultTable;
        [McpToolCallTableName]: McpToolCallTable;
        [McpSessionClientInfoTableName]: McpSessionClientInfoTable;
        [AiSqlApprovalTableName]: AiSqlApprovalTable;
        [AiPageToolResultTableName]: AiPageToolResultTable;
        [DashboardTabsTableName]: DashboardTabsTable;
        [NotificationsTableName]: NotificationsTable;
        [NotificationMessagesTableName]: NotificationMessagesTable;
        [NotificationPreferencesTableName]: NotificationPreferencesTable;
        [AiReviewNotificationLogTableName]: AiReviewNotificationLogTable;
        [AiReviewNotificationSettingsTableName]: AiReviewNotificationSettingsTable;
        [AiReviewJiraDestinationTableName]: AiReviewJiraDestinationTable;
        [AiReviewLinearDestinationTableName]: AiReviewLinearDestinationTable;
        [CatalogTableName]: CatalogTable;
        [SlackChannelProjectMappingsTableName]: SlackChannelProjectMappingsTable;
        [WarehouseAvailableTablesTableName]: WarehouseAvailableTablesTable;
        [WarehouseConnectCodeTableName]: WarehouseConnectCodeTable;
        [DeprecatedRouteUsageTableName]: DeprecatedRouteUsageTable;
        [MobileAppLinksTableName]: MobileAppLinksTable;
        [MobileAppLinkRateCountersTableName]: MobileAppLinkRateCountersTable;
        [AiUsageLedgerTableName]: AiUsageLedgerTable;
        [UsageProcessingStatusTableName]: UsageProcessingStatusTable;
        [AiCreditRateCardTableName]: AiCreditRateCardTable;
        [AiCreditContractsTableName]: AiCreditContractsTable;
        [AiCreditHoldsTableName]: AiCreditHoldsTable;
        [AiCreditAllowanceAlertsTableName]: AiCreditAllowanceAlertsTable;
        [TagsTableName]: TagsTable;
        [CatalogTagsTableName]: CatalogTagsTable;
        [ServiceAccountsTableName]: ServiceAccountTable;
        [ScimRequestLogsTableName]: ScimRequestLogTable;
        [DataAppAnalysesTableName]: DataAppAnalysesTable;
        [DataAppAnalysisRateCountersTableName]: DataAppAnalysisRateCountersTable;
        [DataAppAnalysisDailyCountersTableName]: DataAppAnalysisDailyCountersTable;
        [MetricsTreeEdgesTableName]: MetricsTreeEdgesTable;
        [MetricsTreeLocksTableName]: MetricsTreeLocksTable;
        [MetricsTreesTableName]: MetricsTreesTable;
        [MetricsTreeNodesTableName]: MetricsTreeNodesTable;
        [SpotlightTableConfigTableName]: SpotlightTableConfigTable;
        [OrganizationColorPaletteTableName]: OrganizationColorPaletteTable;
        [OrganizationDesignsTableName]: OrganizationDesignsTable;
        [OrganizationDesignFilesTableName]: OrganizationDesignFilesTable;
        [OrganizationBrandLogoFilesTableName]: OrganizationBrandLogoFilesTable;
        [OrganizationWarehouseCredentialsTableName]: OrganizationWarehouseCredentialsTable;
        [QueryHistoryTableName]: QueryHistoryTable;
        [PreAggregateDefinitionsTableName]: PreAggregateDefinitionsTable;
        [PreAggregateDailyStatsTableName]: PreAggregateDailyStatsTable;
        [ManagedAgentQueryUsageDailyTableName]: ManagedAgentQueryUsageDailyTable;
        [ManagedAgentQueryUsageSummarizedDaysTableName]: ManagedAgentQueryUsageSummarizedDaysTable;
        [PreAggregateMaterializationsTableName]: PreAggregateMaterializationsTable;
        [ProjectParametersTableName]: ProjectParametersTable;
        [RolesTableName]: RoleTable;
        [ScopedRolesTableName]: ScopedRoleTable;
        [AiEvalTableName]: AiEvalTable;
        [AiEvalPromptTableName]: AiEvalPromptTable;
        [AiEvalRunTableName]: AiEvalRunTable;
        [AiEvalRunResultTableName]: AiEvalRunResultTable;
        [AiEvalRunResultAssessmentTableName]: AiEvalRunResultAssessmentTable;
        [ManagedAgentSettingsTableName]: ManagedAgentSettingsTable;
        [ManagedAgentActionsTableName]: ManagedAgentActionsTable;
        [ManagedAgentRunsTableName]: ManagedAgentRunsTable;
        [ManagedAgentProtectionsTableName]: ManagedAgentProtectionsTable;
        [UserFavoritesTableName]: UserFavoritesTable;
        [ContentAsCodeSnapshotsTableName]: ContentAsCodeSnapshotTable;
        [ContentDraftsTableName]: ContentDraftsTable;
        [ContentAsCodeProjectSettingsTableName]: ContentAsCodeProjectSettingsTable;
        [ContentAsCodeWritebacksTableName]: ContentAsCodeWritebackTable;
        [ContentVerificationTableName]: ContentVerificationTable;
        [ContentReviewRequestsTableName]: ContentReviewRequestsTable;
        [ContentReviewSettingsTableName]: ContentReviewSettingsTable;
        [AppsTableName]: AppsTable;
        [AppVersionsTableName]: AppVersionsTable;
        [AppThreadsTableName]: AppThreadsTable;
        [AppUserAccessTableName]: AppUserAccessTable;
        [AppGroupAccessTableName]: AppGroupAccessTable;
        [AiRouterTableName]: AiRouterTable;
        [AiRouterDecisionTableName]: AiRouterDecisionTable;
        [ExternalConnectionsTableName]: ExternalConnectionsTable;
        [ExternalConnectionSecretsTableName]: ExternalConnectionSecretsTable;
        [AppExternalConnectionsTableName]: AppExternalConnectionsTable;
        [ExternalConnectionRateCountersTableName]: ExternalConnectionRateCountersTable;
        [ExternalConnectionSamplesTableName]: ExternalConnectionSamplesTable;
        [ApiSourceCallsTableName]: ApiSourceCallsTable;
        [ApiSourceRateBucketsTableName]: ApiSourceRateBucketsTable;
        [ApiSourceRatePacingTableName]: ApiSourceRatePacingTable;
        [ApiSourceRateSlotsTableName]: ApiSourceRateSlotsTable;
        [AppUserStateTableName]: AppUserStateTable;
        [AppSharedStateTableName]: AppSharedStateTable;
        [AppSharedStateHistoryTableName]: AppSharedStateHistoryTable;
        [SchedulerAiAugmentationTableName]: SchedulerAiAugmentationTable;
        [LearnWorkspaceFilesTableName]: LearnWorkspaceFilesTable;
        [LearnCommandsTableName]: LearnCommandsTable;
        [LearnCommandOutputTableName]: LearnCommandOutputTable;
    }
}
