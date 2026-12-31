import { type ExploreWarningReport } from '../compiler/compilationReport';
import { type ApiComposerChartParametersResponse } from '../composer/composerChart';
// Note: EE types removed from direct import to avoid circular module resolution
// They are still available via the re-export below: export * from './ee';
import type {
    ApiAgentAsCodeListResponse,
    ApiAgentAsCodeUpsertResponse,
    ApiAgentSkillsListingResponse,
    ApiAgentSuggestionsResponse,
    ApiAiAgentAdminConversationsResponse,
    ApiAiAgentAdminEvalPromptsResponse,
    ApiAiAgentAdminEvalsResponse,
    ApiAiAgentAdminPromptActivityResponse,
    ApiAiAgentArtifactResponse,
    ApiAiAgentArtifactVizQueryResponse,
    ApiAiAgentEvaluationResponse,
    ApiAiAgentEvaluationRunResponse,
    ApiAiAgentEvaluationRunResultsResponse,
    ApiAiAgentEvaluationRunSummaryListResponse,
    ApiAiAgentEvaluationSummaryListResponse,
    ApiAiAgentNodeCitationPipelineResponse,
    ApiAiAgentProjectThreadSummaryListResponse,
    ApiAiAgentReviewItemActivityResponse,
    ApiAiAgentReviewItemPrDiffResponse,
    ApiAiAgentReviewItemWritebackPreviewResponse,
    ApiAiAgentSkillResponse,
    ApiAiAgentSkillSummaryListResponse,
    ApiAiAgentSkillValidationResponse,
    ApiAiAgentSkillVersionListResponse,
    ApiAiAgentThreadCreateResponse,
    ApiAiAgentThreadDumpResponse,
    ApiAiAgentThreadGenerateTitleResponse,
    ApiAiAgentThreadMessageCreateResponse,
    ApiAiAgentThreadMessageInterruptResponse,
    ApiAiAgentThreadMessageSteerResponse,
    ApiAiAgentThreadMessageVizQueryResponse,
    ApiAiAgentThreadMessageVizResponse,
    ApiAiAgentThreadPullRequestResponse,
    ApiAiAgentThreadResponse,
    ApiAiAgentThreadShareResponse,
    ApiAiAgentThreadSummaryListResponse,
    ApiAiAgentThreadWorkstreamsResponse,
    ApiAiCreditDailyUsageResponse,
    ApiAiCreditUsageResponse,
    ApiAiGenerateChartMetadataResponse,
    ApiAiGenerateCustomDimensionResponse,
    ApiAiGenerateFormulaTableCalculationResponse,
    ApiAiGenerateTableCalculationResponse,
    ApiAiOrganizationRuntimeSettingsResponse,
    ApiAiOrganizationSettingsResponse,
    ApiAiProviderCredentialCreatedResponse,
    ApiAiProviderCredentialsResponse,
    ApiAiReviewNotificationSettingsResponse,
    ApiAiRouterDecisionCommitResponse,
    ApiAiRouterDecisionListResponse,
    ApiAiRouterInstructionResponse,
    ApiAiRouterResponse,
    ApiAiRouterRouteResponse,
    ApiAiSuggestChartTypeExploreResponse,
    ApiAiSuggestChartTypeFieldsResponse,
    ApiAiWritebackRunStatusResponse,
    ApiAnnouncementResponse,
    ApiAnnouncementsResponse,
    ApiAppendInstructionResponse,
    ApiAppImageUploadResponse,
    ApiAppThumbnailUrlResponse,
    ApiCaptureTranscriptResponse,
    ApiCloneAiAgentThreadShareResponse,
    ApiCreateEvaluationResponse,
    ApiDataAppActivityResponse,
    ApiDataAppAnalysisLookupResponse,
    ApiDataAppAnalysisResponse,
    ApiDataAppDetectResponse,
    ApiDataAppInvestigateResponse,
    ApiDataAppPromptResponse,
    ApiDataAppVizDeleteImpactResponse,
    ApiDataAppVizPreviewTokenResponse,
    ApiDataAppVizRenderMetadataResponse,
    ApiDataAppVizUpgradeImpactResponse,
    ApiExplorePrefixCheckResponse,
    ApiExternalConnectionAsCodeListResponse,
    ApiExternalConnectionAsCodeUpsertResponse,
    ApiGenerateAppResponse,
    ApiGetAppCodeResponse,
    ApiGetAppResponse,
    ApiGetDataAppAuthoringContextResponse,
    ApiGetDataAppVizResponse,
    ApiGetUserAgentPreferencesResponse,
    ApiHomepageLinkMetadataResponse,
    ApiHomepageViewAsResponse,
    ApiInstallRegistryChartTypeResponse,
    ApiListDataAppVizsResponse,
    ApiListRegistryChartTypesResponse,
    ApiLiveSourceAccessResponse,
    ApiLiveSourceAsCodeListResponse,
    ApiLiveSourceContentUsageResponse,
    ApiLiveSourceFieldsResponse,
    ApiLiveSourceModelAsCodeUpsertResponse,
    ApiLiveSourceModelResponse,
    ApiLiveSourceModelsAsCodeResponse,
    ApiLiveSourceModelsResponse,
    ApiLiveSourceRefreshResponse,
    ApiManagedAgentActionResponse,
    ApiManagedAgentRunResponse,
    ApiManagedAgentRunsListResponse,
    ApiMcpActivityResponse,
    ApiMcpActivityStatsResponse,
    ApiMyAppsResponse,
    ApiOrganizationDesignFileResponse,
    ApiOrganizationDesignResponse,
    ApiOrganizationDesignsResponse,
    ApiOrganizationHomepageSettingsResponse,
    ApiPreviewTokenResponse,
    ApiProjectAiCredentialResponse,
    ApiProjectHomepageOrNullResponse,
    ApiProjectHomepageResponse,
    ApiPromoteAppDiffResponse,
    ApiPromoteAppResponse,
    ApiReattachableLiveSourcesResponse,
    ApiReplaceProjectContextResults,
    ApiResolvedHomepageResponse,
    ApiSkillsAsCodeListResponse,
    ApiSkillsAsCodeUpsertResponse,
    ApiUpdateAiOrganizationSettingsResponse,
    ApiUpdateUserAgentPreferencesResponse,
    AppExternalConnectionLink,
    DecodedEmbed,
    EmbedUrl,
    ExternalConnection,
    ExternalConnectionLinkedApps,
    ExternalConnectionRateLimitUsage,
    ExternalConnectionSample,
    ExternalFetchResponse,
    ManagedAgentRuntimeInfo,
} from '../ee';
import type { ApiAiThreadFileResponse } from '../ee/AiAgent/threadFileTypes';
import type {
    ApiAppStateAdminOverviewResponse,
    ApiAppStateHistoryResponse,
} from '../ee/apps/appState';
import type { AppClarifyResult } from '../ee/apps/types';
import type { DashboardPreAggregateAudit } from '../ee/preAggregates/audit';
import type { ApiScimRequestLogListResponse } from '../ee/scim/requestLogs';
import type { ApiQueryCostEstimateResponse } from '../utils/queryCostEstimate';
import { type WeekDay } from '../utils/timeFrames';
import type { PivotValuesColumn } from '../visualizations/types';
import {
    type AgentCapabilityPolicy,
    type AgentCapabilityPolicyOverview,
    type AgentProjectCapabilityPolicy,
} from './agentCapabilityPolicy';
import {
    type AgentConnectionApprovalDecisionResponse,
    type AgentConnectionApprovalReviewResponse,
} from './agentConnectionApprovals';
import type {
    ApiAiServiceAccountSlotResponse,
    ApiAiServiceAccountTestResponse,
    ApiOrganizationAgentIdentityOverviewResponse,
    ApiOrganizationAgentIdentityProjectsWithoutAiServiceAccountResponse,
    ApiOrganizationAgentIdentityRuleResponse,
    ApiOrganizationAgentIdentitySnowflakeSetupResponse,
    ApiOrganizationAgentIdentitySnowflakeVerifyResponse,
} from './agentIdentity';
import type {
    ApiAiAccessForUserResponse,
    ApiAiMarkerTestResponse,
    ApiAiWarehouseCapabilitiesResponse,
    OrganizationAgentIdentitySettings,
} from './aiPrincipal';
import {
    type ApiUserActivityDownloadCsv,
    type QueryExecutionContext,
    type UserActivity,
    type ViewStatistics,
} from './analytics';
import {
    type AnalyticsHistoryBackfillStatus,
    type AnalyticsProjectStatus,
    type EnsureAnalyticsProjectResult,
} from './analyticsProject';
import { type AnyType } from './any';
import {
    type ApiCreateComment,
    type ApiDeleteComment,
    type ApiGetComments,
} from './api/comments';
import { type Email } from './api/email';
import type { ExecuteAsyncMergeQueryRequestParams } from './api/paginatedQuery';
import {
    type ApiGetProjectParametersListResults,
    type ApiGetProjectParametersResults,
} from './api/parameters';
import { type ApiGetSpotlightTableConfig } from './api/spotlight';
import { type ApiSuccessEmpty } from './api/success';
import { type UUID } from './api/uuid';
import { type ApiLiveSqlTables } from './apiSourceExplore';
import { type Account } from './auth';
import {
    type ApiAwsWebIdentityAudienceResponse,
    type ApiAwsWebIdentityResponse,
} from './awsWebIdentity';
import { type BigqueryProjectRecommendation } from './bigQuerySSO';
import { type ApiBillingPortalLinkResponse } from './billing';
import {
    type ApiCatalogAnalyticsResults,
    type ApiCatalogMetadataResults,
    type ApiGetMetricsTree,
    type ApiGetMetricsTreeResponse,
    type ApiGetMetricsTreesResponse,
    type ApiMetricsCatalog,
    type ApiMetricsTreeLockResponse,
    type ApiUpdateMetricsTreeResponse,
} from './catalog';
import {
    type CiChecks,
    type ClosePullRequestResult,
    type MergePullRequestResult,
} from './ci';
import {
    type ApiAlertAsCodeListResponse,
    type ApiAlertAsCodeUpsertResponse,
    type ApiChartAsCodeListResponse,
    type ApiChartAsCodeUpsertResponse,
    type ApiComposerChartAsCodeListResponse,
    type ApiComposerChartAsCodeUpsertResponse,
    type ApiContentAsCodeProposeResponse,
    type ApiContentAsCodePullResponse,
    type ApiContentAsCodeSettingsResponse,
    type ApiContentAsCodeUploadAdvisoryResponse,
    type ApiContentAsCodeWritebacksResponse,
    type ApiContentDraftRebaseResponse,
    type ApiContentDraftReopenResponse,
    type ApiContentDraftReviewResponse,
    type ApiContentDraftsResponse,
    type ApiContentDraftStalenessResponse,
    type ApiContentDraftWriteBackResponse,
    type ApiDashboardAsCodeListResponse,
    type ApiGoogleSheetsSyncAsCodeListResponse,
    type ApiGoogleSheetsSyncAsCodeUpsertResponse,
    type ApiScheduledDeliveryAsCodeListResponse,
    type ApiScheduledDeliveryAsCodeUpsertResponse,
    type ApiSpaceAsCodeListResponse,
    type ApiSpaceAsCodeUpsertResponse,
    type ApiSqlChartAsCodeListResponse,
    type ApiVirtualViewAsCodeListResponse,
    type ApiVirtualViewAsCodeUpsertResponse,
} from './coder';
import {
    type ApiChartContentResponse,
    type ApiContentResponse,
} from './content';
import type { ApiHomepageAsCodeListResponse } from './contentAsCode/homepages';
import {
    type ContentReviewRequest,
    type ContentReviewRequestDetail,
    type ContentReviewRequestListItem,
    type ContentReviewSettings,
    type ContentReviewSimilarContentItem,
} from './contentReviewRequests';
import {
    type ApiContentVerificationDeleteResponse,
    type ApiContentVerificationResponse,
    type ApiVerifiedContentListResponse,
} from './contentVerification';
import {
    type ApiReassignUserDashboardsResponse,
    type ApiUserDashboardsSummaryResponse,
    type Dashboard,
    type DashboardAvailableFilters,
    type DashboardBasicDetails,
    type DashboardCustomMetricUpdateResult,
    type DashboardHistory,
    type DashboardVersion,
} from './dashboard';
import { type ApiDataTimezonePreviewResults } from './dataTimezonePreview';
import { type DbtExposure } from './dbt';
import {
    type ApiDeprecatedApiUsageCredentialCallsResponse,
    type ApiDeprecatedApiUsageCredentialFixesResponse,
    type ApiDeprecatedApiUsageCredentialsResponse,
    type ApiDeprecatedApiUsageFilterOptionsResponse,
} from './deprecatedApiUsage';
import type {
    Document,
    DocumentAsCodeList,
    DocumentList,
    DocumentVersionList,
} from './document';
import { type EmailStatusExpiring } from './email';
import {
    type Explore,
    type ExploreError,
    type SummaryExplore,
} from './explore';
import {
    type ExternalSource,
    type ExternalSourceTablePreview,
    type StagedExternalSourceUpload,
} from './externalSources';
import { type ApiFavoriteItems, type ApiToggleFavorite } from './favorites';
import {
    type DimensionType,
    type FilterableField,
    type ItemsMap,
} from './field';
import { type FieldValueSearchResult } from './fieldMatch';
import { type DashboardFilters } from './filter';
import {
    type ApiGitFileContent,
    type ApiPullRequestsResponse,
    type GitBranch,
    type GitFileOrDirectory,
    type GithubUserCredential,
    type GitIntegrationConfiguration,
    type GitRepo,
    type ProjectFiles,
    type PullRequestCreated,
    type PullRequestPreview,
} from './gitIntegration';
import type {
    ApiGroupAsCodeListResponse,
    ApiGroupAsCodeUpsertResponse,
    ApiGroupListResponse,
} from './groups';
import { type ApiImpersonationOrganizationSettingsResponse } from './impersonationOrganizationSettings';
import type {
    JiraInstallation,
    JiraInstallUrl,
    JiraIssueType,
    JiraProject,
    JiraSite,
} from './jira';
import { type KnexPaginatedData } from './knex-paginate';
import { type LearnProgress } from './learnProgress';
import {
    type ApiLearnCommandCreatedResponse,
    type ApiLearnCommandOutputResponse,
    type ApiLearnWorkspaceFileResponse,
    type ApiLearnWorkspaceFilesResponse,
} from './learnSandbox';
import type {
    LinearInstallation,
    LinearInstallUrl,
    LinearProject,
    LinearTeam,
} from './linear';
import {
    type LiveDefaultDateRangeNotice,
    type LiveTruncatedNotice,
} from './liveResultNotices';
import {
    type ApiCompiledMergeQueryResults,
    type MergeFieldOrigins,
    type MergeQuery,
    type MergeQueryError,
} from './mergeQuery';
import { type MetricQuery, type QueryWarning } from './metricQuery';
import type {
    ApiMetricsExplorerQueryResults,
    ApiMetricsExplorerTotalResults,
} from './metricsExplorer';
import {
    type ApiMobileAppLinkResponse,
    type ApiMobileAppLinkStatusResponse,
} from './mobileAppLink';
import {
    type ApiMobileSignInCodeResponse,
    type ApiMobileSignInCodeStateResponse,
    type ApiMobileSignInDecisionResponse,
} from './mobileSignIn';
import {
    type CreateOAuthClientResponse,
    type OAuthClientSummary,
} from './oauth';
import {
    type DeleteOpenIdentity,
    type OpenIdIdentityIssuerType,
    type OpenIdIdentitySummary,
} from './openIdIdentity';
import {
    type AllowedEmailDomains,
    type ApiProjectColorPaletteResponse,
    type OnboardingStatus,
    type Organization,
    type OrganizationProject,
    type UpdateAllowedEmailDomains,
} from './organization';
import { type OrganizationAccess } from './organizationAccess';
import {
    type ApiOrganizationBrandResponse,
    type InstanceBrand,
} from './organizationBrand';
import {
    type DomainVerificationStatus,
    type VerifiedDomain,
} from './organizationDomainVerification';
import {
    type ApiOrganizationMemberProfiles,
    type OrganizationMemberProfile,
    type OrganizationMemberRole,
} from './organizationMemberProfile';
import { type OrganizationSettings } from './organizationSettings';
import {
    type AzureAdSsoConfigSummary,
    type GenericOidcSsoConfigSummary,
    type OktaSsoConfigSummary,
    type OneLoginSsoConfigSummary,
} from './organizationSso';
import type { ResultsPaginationMetadata } from './paginateResults';
import type { ParametersValuesMap } from './parameters';
import {
    type CreatePersonalAccessToken,
    type PersonalAccessToken,
} from './personalAccessToken';
import { type ApiTogglePinnedItem, type PinnedItems } from './pinning';
import { type PivotConfiguration } from './pivot';
import type {
    ApiGetPreAggregateMaterializationsResponse,
    ApiGetPreAggregateStatsResponse,
    ApiPreAggregateCheckResponse,
    PreAggregateMatchMiss,
} from './preAggregate';
import {
    type ApiPreviewExpirationProjectSettingsResponse,
    type ApiPreviewExpiresAtResponse,
} from './previewExpirationProjectSettings';
import { type ApiPrivateReleasesResponse } from './privateReleases';
import {
    type ApiProjectCompileLogResponse,
    type ApiProjectCompileLogsResponse,
} from './projectCompileLogs';
import { type ProjectGroupAccess } from './projectGroupAccess';
import { type ProjectMemberProfile } from './projectMemberProfile';
import { type ProjectMemberRole } from './projectMemberRole';
import {
    DbtProjectType,
    type CreateTrainingPreviewResults,
    type CreateWarehouseCredentials,
    type DbtProjectConfig,
    type EnsurePlaygroundProjectResults,
    type Project,
    type WarehouseCredentials,
    type WarehouseTypes,
} from './projects';
import { type ApiPromotionChangesResponse } from './promotion';
import {
    type PreAggregateExecutionEngine,
    type PreAggregateFallbackReason,
    type QueryHistoryStatus,
} from './queryHistory';
import { type ApiQueryHistoryListResponse } from './queryHistoryList';
import {
    type ApiExecuteSourceQueriesResults,
    type ApiGetSourceQueryStatusResults,
    type ApiListQuerySourcesResults,
    type ApiScanQuerySourceSchemaResults,
} from './querySources';
import { type ReleaseHighlightsResult } from './releaseHighlights';
import { type ApiRenameFieldsResponse, type ApiRenameResponse } from './rename';
import { type MostPopularAndRecentlyUpdated } from './resourceViewItem';
import { type ResultColumns, type ResultRow } from './results';
import {
    type ApiResultsCacheInvalidationResponse,
    type ApiResultsCacheProjectSettingsResponse,
    type ApiResultsCacheStatsResponse,
    type ApiResultsCacheStatusResponse,
    type ApiResultsCacheTtlProjectionsResponse,
} from './resultsCacheProjectSettings';
import {
    type ApiRoadmapFollowProjectResponse,
    type ApiRoadmapProjectResponse,
    type ApiRoadmapResponse,
} from './roadmap';
import {
    type ApiCustomRoleAsCodeListResponse,
    type ApiCustomRoleAsCodeUpsertResponse,
    type ApiOrganizationRoleSetResponse,
    type ApiProjectRoleSetResponse,
} from './roles';
import {
    type ApiCalculateSubtotalsResponse,
    type ApiCalculateTotalResponse,
    type ChartConfig,
    type ChartHistory,
    type ChartVersion,
    type SavedChart,
} from './savedCharts';
import {
    type ApiJobScheduledResponse,
    type ApiJobStatusResponse,
    type ApiReassignUserSchedulersResponse,
    type ApiSchedulersResponse,
    type ApiUserSchedulersSummaryResponse,
    type GsheetExportProgress,
    type SchedulerAiAugmentation,
    type SchedulerAndTargets,
    type SchedulerJobStatus,
} from './scheduler';
import { type SchedulerWithLogs } from './schedulerLog';
import { type SearchResults } from './search';
import { type ApiSecurityContactsResponse } from './securityContacts';
import {
    type ApiSemanticLayerDraftApplyResponse,
    type ApiSemanticLayerDraftedModelsResponse,
    type ApiSemanticLayerDraftImpactResponse,
    type ApiSemanticLayerDraftModelSaveResponse,
    type ApiSemanticLayerDraftResponse,
    type ApiSemanticLayerDraftStateResponse,
    type ApiSemanticLayerDraftUsageResponse,
    type ApiSemanticLayerOthersDraftModelResponse,
    type ApiSemanticStudioBranchCompileFollowUpResponse,
    type ApiSemanticStudioCheckoutResponse,
    type ApiSemanticStudioSourceFileResponse,
    type ApiSemanticStudioSourceSaveResponse,
    type ApiSemanticStudioSourcesResponse,
    type ApiSemanticStudioWorkspaceResponse,
    type ApiSemanticStudioWorkspacesResponse,
} from './semanticStudio';
import { type ShareUrl } from './share';
import { type SharedSignInStatus } from './sharedSignIn';
import { type ApiSlackChannelsResponse } from './slack';
import { type SlackSettings } from './slackSettings';
import {
    type ApiSpaceAccessListResponse,
    type ApiSpaceDeleteImpactResponse,
    type Space,
} from './space';
import {
    type ApiCreateSqlChart,
    type ApiCreateVirtualView,
    type ApiCustomDimensionWriteBackPreview,
    type ApiGithubDbtWritePreview,
    type ApiSqlChart,
    type ApiSqlRunnerJobStatusResponse,
    type ApiUpdateSqlChart,
    type GroupByColumn,
    type SortBy,
} from './sqlRunner';
import { type ApiSshKeyPairResponse } from './SshKeyPair';
import { type WarehouseConnectionTestResults } from './sshTunnel';
import { type GroupType, type TableBase } from './table';
import { type ApiCreateTagResponse } from './tags';
import { type ApiUpstreamDiffResults } from './upstreamDiff';
import {
    type ApiUserAsCodeListResponse,
    type ApiUserAsCodeUpsertResponse,
    type LightdashUser,
    type LoginOptions,
    type PendingSignup,
    type UserAllowedOrganization,
} from './user';
import type {
    ApiUserAttributeAsCodeListResponse,
    ApiUserAttributeAsCodeUpsertResponse,
} from './userAttributes';
import { type UserAvatarColorValue } from './userAvatars';
import { type UserOnboarding } from './userOnboarding';
import {
    type RedshiftAwsSsoCompleteResults,
    type RedshiftAwsSsoStartResults,
    type UserWarehouseCredentials,
} from './userWarehouseCredentials';
import {
    type ApiChartValidationResponse,
    type ApiDashboardValidationResponse,
    type ApiPaginatedValidateResponse,
    type ApiSingleValidationResponse,
    type ApiValidationSummaryResponse,
    type ValidationResponse,
} from './validation';
import {
    type ApiWarehouseDatabaseListing,
    type ApiWarehouseTableFields,
    type ApiWarehouseTablesCatalog,
    type ApiWarehouseTablesFields,
} from './warehouse';
import {
    type ApiWarehouseConnectCodeClaimResponse,
    type ApiWarehouseConnectCodeResponse,
} from './warehouseConnectCode';
import { type ApiDbtSourceBindingsResponse } from './warehouseConnectionBindings';
import {
    type ApiWarehouseConnectionResponse,
    type ApiWarehouseConnectionsForUserCredentialsResponse,
    type ApiWarehouseConnectionsResponse,
    type ApiWarehouseConnectionUserCredentialsResponse,
    type ApiWarehouseConnectionWithCredentialsResponse,
} from './warehouseConnections';
import { type ApiSqlRunnerWarehouseConnectionsResponse } from './warehouseConnectionSqlRunner';
import {
    type ApiWarehouseConnectionSwitchAvailabilityResponse,
    type ApiWarehouseConnectionSwitchPlanResponse,
    type ApiWarehouseConnectionSwitchResponse,
} from './warehouseConnectionSwitch';

export type ApiGetDashboardPreAggregateAuditResponse = {
    status: 'ok';
    results: DashboardPreAggregateAudit;
};

export type ApiRunDashboardPreAggregateAuditBody = {
    dashboardFilters?: DashboardFilters;
};

export enum RequestMethod {
    CLI = 'CLI',
    CLI_CI = 'CLI_CI',
    WEB_APP = 'WEB_APP',
    SDK = 'SDK',
    GSHEETS_ADDON = 'GSHEETS_ADDON',
    HEADLESS_BROWSER = 'HEADLESS_BROWSER',
    UNKNOWN = 'UNKNOWN',
    BACKEND = 'BACKEND',
    DESKTOP = 'DESKTOP',
}

export const isRequestMethod = (
    value: string | undefined,
): value is RequestMethod =>
    !!value && Object.values(RequestMethod).includes(value as AnyType);

export type CreateProjectMember = {
    email: string;
    role: ProjectMemberRole;
    sendEmail: boolean;
};

export type UpdateProjectMember = {
    role: ProjectMemberRole;
};

export type UpdateMetadata = {
    upstreamProjectUuid?: string | null; // null means we unset this value
};

export type UpdateDefaultUserSpaces = {
    hasDefaultUserSpaces: boolean;
};
export type ApiFormulaValidationResults =
    | { valid: true; compiledSql: string }
    | { valid: false; error: string };

export type ApiCompiledQueryResults = {
    query: string;
    pivotQuery?: string;
    parameterReferences: string[];
    compilationErrors?: string[];
};

export type ApiExploresResults = SummaryExplore[];

export interface ApiExploreResults extends Omit<Explore, 'unfilteredTables'> {
    warehouseConnectionUuid: string | null;
    warehouseConnection: {
        warehouseConnectionUuid: string | null;
        warehouseType: WarehouseTypes;
        startOfWeek: WeekDay | null;
    };
}

export type ApiTableGroupsResults = Record<string, GroupType>;

export type ApiStatusResults = 'loading' | 'ready' | 'error';

export type ApiRefreshResults = {
    jobUuid: string;
};

// Optional so callers that send no body (the CLI, API clients) keep working
export type ApiRefreshBody = {
    // Run the content-as-code pull as a job step after compiling
    syncContent?: boolean;
};

export type ApiCreatePreviewResults = {
    projectUuid: string;
    compileJobUuid: string;
    contentCopyJobUuid?: string;
};

export type ApiJobStartedResults = {
    jobUuid: string;
};

export type ApiCreateUserTokenResults = {
    token: string;
    expiresAt: Date;
};

export type ActivateUser = {
    firstName: string;
    lastName: string;
    password: string;
};

export type CreateUserArgs = {
    firstName: string;
    lastName: string;
    email: Email;
    password: string;
    recaptchaToken?: string;
};

export type CreateUserWithRole = {
    firstName: string;
    lastName: string;
    email: Email;
    password?: string;
    role: OrganizationMemberRole;
};

export type ActivateUserWithInviteCode = ActivateUser & {
    inviteCode: string;
};

export type CreateEmailOnlyUserArgs = {
    email: Email;
    recaptchaToken?: string;
};

export type RegisterOrActivateUser =
    | ActivateUserWithInviteCode
    | CreateUserArgs
    | CreateEmailOnlyUserArgs;

export const hasInviteCode = (
    data: RegisterOrActivateUser,
): data is ActivateUserWithInviteCode =>
    'inviteCode' in data &&
    typeof data.inviteCode === 'string' &&
    data.inviteCode.length > 0;

export const isEmailOnlyUser = (
    data: RegisterOrActivateUser,
): data is CreateEmailOnlyUserArgs =>
    !('inviteCode' in data) &&
    !('password' in data) &&
    !('firstName' in data) &&
    !('lastName' in data);

export type SentryConfig = {
    backend: {
        dsn: string;
        securityReportUri: string;
    };
    frontend: {
        dsn: string;
    };
    release: string;
    environment: string;
    tracesSampleRate: number;
    queryTracesSampleRate: number | null;
    profilesSampleRate: number;
    anr: {
        enabled: boolean;
        timeout?: number;
        captureStacktrace: boolean;
    };
};

export enum LightdashMode {
    DEFAULT = 'default',
    DEMO = 'demo',
    PR = 'pr',
    CLOUD_BETA = 'cloud_beta',
    DEV = 'development',
}

export enum SignupMode {
    OPEN = 'open',
    CLOSED = 'closed',
}

export type MigrationReadinessWarning =
    | 'migration_parked'
    | 'migration_ledger_unavailable';

export type HealthState = {
    healthy: boolean;
    requiresMigration: boolean;
    migrationWarnings?: MigrationReadinessWarning[];
    license?: {
        hasLicenseKey: boolean;
        valid: boolean;
    };
    mode: LightdashMode;
    /** Public demo settings. Empty unless `mode` is `demo`. */
    demo: {
        /**
         * Projects the demo's project picker offers, in display order
         * (`DEMO_PROJECT_PICKER_PROJECT_UUIDS`). Empty turns the picker off.
         */
        projectPickerProjectUuids: string[];
    };
    version: string;
    mobile: {
        minimumSupportedVersion: {
            android: string | null;
            ios: string | null;
        };
    };
    localDbtEnabled: boolean;
    defaultProject?: DbtProjectConfig;
    isAuthenticated: boolean;
    requiresOrgRegistration: boolean;
    instanceBrand: InstanceBrand | null;
    hasEmailClient: boolean;
    /**
     * Instance can provision the sample-data playground project (enterprise
     * builds only).
     */
    hasPlaygroundProjects: boolean;
    /**
     * Instance has a Postmark account token, so email whitelabelling can be
     * offered (the org still needs the EmailWhitelabel feature flag).
     */
    hasEmailWhitelabel: boolean;
    hasMicrosoftTeams: boolean;
    isAthenaWarehouseIamRoleAuthEnabled: boolean;
    isSaveCredentialsFormEnabled: boolean;
    latest: {
        version?: string;
    };
    rudder: {
        writeKey: string | undefined;
        dataPlaneUrl: string | undefined;
    };
    sentry: Pick<
        SentryConfig,
        | 'frontend'
        | 'release'
        | 'environment'
        | 'tracesSampleRate'
        | 'profilesSampleRate'
    >;
    auth: {
        disablePasswordAuthentication: boolean;
        recaptchaSiteKey?: string;
        /** @deprecated Use recaptchaSiteKey. */
        passwordResetRecaptchaSiteKey?: string;
        google: {
            oauth2ClientId: string | undefined;
            loginPath: string;
            googleDriveApiKey: string | undefined;
            enabled: boolean;
            enableGCloudADC: boolean;
        };
        okta: {
            enabled: boolean;
            loginPath: string;
        };
        oneLogin: {
            enabled: boolean;
            loginPath: string;
        };
        azuread: {
            enabled: boolean;
            loginPath: string;
        };
        oidc: {
            enabled: boolean;
            loginPath: string;
        };
        pat: {
            maxExpirationTimeInDays: number | undefined;
        };
        snowflake: {
            enabled: boolean;
        };
        snowflakeAi: {
            enabled: boolean;
        };
        databricks: {
            /** An instance-wide OAuth client is configured */
            enabled: boolean;
            /** Projects may set their own OAuth client for user sign-in */
            allowProjectOauthClient: boolean;
        };
        mobileLogin?: {
            loginExperienceVersion: 1;
            available: boolean;
        };
    };
    siteUrl: string;
    pylon: {
        appId: string;
        verificationHash?: string;
    };
    headway: {
        enabled: boolean;
    };
    staticIp: string;
    signupUrl: string | undefined;
    signupMode: SignupMode;
    helpMenuUrl: string | undefined;
    query: {
        /** Effective max query rows for the requesting org (the org's
         *  `query_limit` override, else LIGHTDASH_QUERY_MAX_LIMIT). Drives the
         *  explorer/SQL-runner row-limit clamp. */
        maxLimit: number;
        /** Effective new-query default for the org, never above `maxLimit`. */
        defaultLimit: number;
        /** Effective CSV/Excel cells limit for the requesting org. */
        csvCellsLimit: number;
        /** Scheduler job timeout (SCHEDULER_JOB_TIMEOUT). Exports must
         *  finish within this time. */
        exportTimeoutMs: number;
        /** Instance ceiling an org admin can set the per-org query rows limit
         *  to: LIGHTDASH_QUERY_MAX_LIMIT. */
        queryMaxLimit: number;
        /** Instance ceiling an org admin can set the per-org CSV cells limit
         *  to: max(LIGHTDASH_CSV_MAX_LIMIT, LIGHTDASH_CSV_CELLS_LIMIT). */
        csvMaxLimit: number;
        maxPageSize: number;
        retryQueryOnTransientErrors: boolean;
    };
    dashboard: {
        maxTilesPerTab: number;
        maxTabsPerDashboard: number;
        /** Per-viewer cap on in-flight dashboard tile queries; null means unlimited */
        maxConcurrentTileQueries: number | null;
        disableSentryTracking: boolean;
    };
    pivotTable: {
        maxColumnLimit: number;
    };
    hasSlack: boolean;
    hasGithub: boolean;
    hasGitlab: boolean;
    hasJira: boolean;
    hasLinear: boolean;
    hasPostHogOAuth: boolean;
    hasLinkedInAdsOAuth: boolean;
    hasSalesforceOAuth: boolean;
    hasGoogleLiveSources: boolean;
    hasHeadlessBrowser: boolean;
    hasManagedAnalytics?: boolean;
    hasExtendedUsageAnalytics: boolean;
    /** @deprecated Always false. Autocomplete caching follows each project's results cache setting. */
    hasCacheAutocompleResults: boolean;
    appearance: {
        overrideColorPalette: string[] | undefined;
        overrideColorPaletteName: string | undefined;
    };
    hasBrandfetch: boolean;
    isCustomRolesEnabled: boolean;
    embedding: {
        events:
            | {
                  enabled: boolean;
                  rateLimiting: {
                      maxEventsPerWindow: number;
                      windowDurationMs: number;
                  };
                  allowedOrigins: string[];
                  enablePostMessage: boolean;
              }
            | undefined;
    };
    ai: {
        analyticsProjectUuid?: string;
        analyticsDashboardUuid?: string;
        isAmbientAiEnabled: boolean;
        threadDumpEnabled: boolean;
        fastDecisionsEnabled: boolean;
        /** Instance can turn recorded speech into text (Design Mode). */
        voiceTranscriptionAvailable: boolean;
    };
    echarts6: {
        enabled: boolean;
    };
    funnelBuilder: {
        enabled: boolean;
    };
    softDelete: {
        enabled: boolean;
        retentionDays: number;
    };
    learnSandbox: {
        enabled: boolean;
    };
    dashboardComments: {
        enabled: boolean;
    };
    mergeQueryAuthoring: {
        enabled: boolean;
    };
    preAggregates: {
        enabled: boolean;
    };
    externalSources: {
        /** Whether the DuckDB engine external sources ingest into is configured. */
        engineAvailable: boolean;
    };
    dataApps: {
        /**
         * Origin where data-app preview iframes are served (e.g.,
         * `https://analytics.lightdash.app`). Used by the frontend to construct
         * the iframe URL and to validate postMessage origins. `null` means
         * previews are served same-origin (dev / pre-cutover).
         */
        previewOrigin: string | null;
        /**
         * Whether app authors may attach chart row samples during app
         * generation. When false the instance never runs sample queries and
         * the frontend hides the per-chart "include sample data" opt-in.
         */
        sampleDataEnabled: boolean;
        /**
         * Instance-wide ceiling for data app captures (prompt-bar screenshots,
         * file attachments, thumbnails, Slack build-outcome images). When false
         * no org can enable them; the org-level switch is on `GET /org` and
         * `GET /org/settings`.
         */
        capturesEnabled: boolean;
        /**
         * Whether app builds can run here: a valid licence and a configured
         * sandbox provider. Data apps also need the enable-data-apps flag.
         */
        runtimeAvailable: boolean;
    };
};

// Deploy Session Types
export enum DeploySessionStatus {
    UPLOADING = 'uploading',
    FINALIZING = 'finalizing',
    COMPLETED = 'completed',
    FAILED = 'failed',
}

export type DeploySession = {
    deploySessionUuid: string;
    projectUuid: string;
    userUuid: string;
    status: DeploySessionStatus;
    batchCount: number;
    exploreCount: number;
    createdAt: Date;
};

export type ApiStartDeploySessionResponse = {
    status: 'ok';
    results: {
        deploySessionUuid: string;
    };
};

export type ApiAddDeployBatchRequest = {
    explores: (Explore | ExploreError)[];
    batchNumber: number;
    complete?: boolean;
};

export type ApiAddDeployBatchResponse = {
    status: 'ok';
    results: {
        batchNumber: number;
        exploreCount: number;
    };
};

export type DeployTarget = {
    database: string;
    region?: string;
};

export type ApiDeployExploresResults = {
    exploreCount: number;
    warnings: ExploreWarningReport;
};

export type ApiSetExploresResponse = {
    status: 'ok';
    results: ApiDeployExploresResults;
};

export type ApiFinalizeDeployResponse = {
    status: 'ok';
    results: ApiDeployExploresResults & {
        status: DeploySessionStatus;
    };
};

export enum DBFieldTypes {
    DIMENSION = 'dimension',
    METRIC = 'metric',
}

export const sensitiveDbtCredentialsFieldNames = [
    'personal_access_token',
    'api_key',
    'webhook_hmac_secret',
] as const;

export const DbtProjectTypeLabels: Record<DbtProjectType, string> = {
    [DbtProjectType.DBT]: 'dbt local server',
    [DbtProjectType.DBT_CLOUD_IDE]: 'dbt cloud',
    [DbtProjectType.GITHUB]: 'Github',
    [DbtProjectType.GITLAB]: 'GitLab',
    [DbtProjectType.BITBUCKET]: 'BitBucket',
    [DbtProjectType.AZURE_DEVOPS]: 'Azure DevOps',
    [DbtProjectType.NONE]: 'CLI',
    [DbtProjectType.MANIFEST]: 'Manifest',
};

export enum CreateProjectTableConfiguration {
    PROD = 'prod',
    ALL = 'all',
}

export type CreateProject = Omit<
    Project,
    | 'projectUuid'
    | 'slug'
    | 'organizationUuid'
    | 'schedulerTimezone'
    | 'queryTimezone'
    | 'useProjectTimezoneInFilters'
    | 'schedulerFailureNotifyRecipients'
    | 'schedulerFailureIncludeContact'
    | 'schedulerFailureContactOverride'
    | 'createdByUserUuid'
    | 'hasDefaultUserSpaces'
    | 'colorPaletteUuid'
    | 'expiresAt'
    | 'provisioningSource'
    | 'agentSqlScope'
    | 'connectionRoute'
> & {
    warehouseConnection: CreateWarehouseCredentials;
    copyWarehouseConnectionFromUpstreamProject?: boolean;
    tableConfiguration?: CreateProjectTableConfiguration;
    copyContent?: boolean;
    asyncCopyContent?: boolean;
    expiresInHours?: number;
};

export type CreateProjectOptionalCredentials = Omit<
    CreateProject,
    'warehouseConnection'
> & {
    warehouseConnection?: CreateWarehouseCredentials;
};

export const hasWarehouseCredentials = (
    createProject: CreateProjectOptionalCredentials,
): createProject is CreateProjectOptionalCredentials & {
    warehouseConnection: CreateWarehouseCredentials;
} =>
    !!createProject.warehouseConnection &&
    Object.keys(createProject.warehouseConnection).length > 0;

export type UpdateProject = Omit<
    Project,
    | 'projectUuid'
    | 'slug'
    | 'organizationUuid'
    | 'type'
    | 'schedulerTimezone'
    | 'queryTimezone'
    | 'useProjectTimezoneInFilters'
    | 'schedulerFailureNotifyRecipients'
    | 'schedulerFailureIncludeContact'
    | 'schedulerFailureContactOverride'
    | 'createdByUserUuid'
    | 'hasDefaultUserSpaces'
    | 'colorPaletteUuid'
    | 'expiresAt'
    | 'agentSqlScope'
    | 'connectionRoute'
> & {
    warehouseConnection: CreateWarehouseCredentials;
};

export type CacheMetadata = {
    cacheUpdatedTime?: Date;
    cacheExpiresAt?: Date;
    cacheKey?: string;
    cacheHit: boolean;
    /** Result came from an explicitly reused prior query, not cache lookup. */
    queryReuseHit?: boolean;
    preAggregate?: {
        hit: boolean;
        name?: string;
        reason?: PreAggregateMatchMiss;
    };
};

export type ApiQueryResults = {
    metricQuery: MetricQuery;
    cacheMetadata: CacheMetadata;
    rows: ResultRow[];
    fields: ItemsMap;
};

type ApiExecuteAsyncQueryResultsCommon = {
    queryUuid: string;
    cacheMetadata: CacheMetadata;
    parameterReferences: string[]; // params needed for query to run
    usedParametersValues: ParametersValuesMap; // params values used
    resolvedTimezone: string | null; // resolved display timezone, null for SQL queries
};

export type ApiExecuteAsyncMetricQueryResults =
    ApiExecuteAsyncQueryResultsCommon & {
        metricQuery: MetricQuery;
        fields: ItemsMap;
        warnings: QueryWarning[];
    };

/** How a saved chart is drawn, as stored on the chart. */
export type SavedChartVisualization = Pick<
    SavedChart,
    'chartConfig' | 'pivotConfig' | 'tableConfig'
>;

// Flat (not `ApiExecuteAsyncMetricQueryResults & …`) so the OpenAPI schema
// keeps its shape; nesting the intersection reads as a breaking change.
export type ApiExecuteAsyncSavedChartQueryResults =
    ApiExecuteAsyncQueryResultsCommon & {
        metricQuery: MetricQuery;
        fields: ItemsMap;
        warnings: QueryWarning[];
        chartVisualization: SavedChartVisualization;
    };

type ApiExecuteAsyncMergeQueryMetadata = {
    parameterReferences: string[];
    fieldOrigins: MergeFieldOrigins;
};

export type ApiExecuteAsyncMergeQueryResults =
    | (ApiExecuteAsyncMergeQueryMetadata & {
          outcome: 'started';
          query: ApiExecuteAsyncMetricQueryResults;
      })
    | (ApiExecuteAsyncMergeQueryMetadata & {
          outcome: 'refused';
          errors: MergeQueryError[];
      });

export type MergeQueryExecutionMode =
    | { type: 'interactive' }
    | { type: 'export'; limit: number | null };

export type MergeQueryChart = {
    chartConfig: ChartConfig;
    pivotConfig?: SavedChart['pivotConfig'];
};

/** One-call merge execution request. Derived pivot SQL remains server-owned. */
export type ApiExecuteAsyncMergeQueryRequest = Omit<
    ExecuteAsyncMergeQueryRequestParams,
    'pivotConfiguration' | 'usePreAggregateCache'
> & {
    mode?: MergeQueryExecutionMode;
    chart?: MergeQueryChart;
};

/** Runs a saved chart's own merge, named by the chart rather than sent. */
export type ApiExecuteAsyncSavedMergeQueryRequest = {
    savedChartUuid: UUID;
    invalidateCache?: boolean;
    parameters: ParametersValuesMap;
    mode: MergeQueryExecutionMode;
    /** Pivot the result with the chart's saved pivot config */
    pivotResults: boolean;
    /** Run the caller's own open draft of the chart, as the chart page shows it */
    includeUnpublishedDraft: boolean;
};

/**
 * Merge execution request for the compose endpoint, which accepts the full
 * MergeQuerySource union (including references to existing query results).
 * A separate endpoint keeps the original merge-query contract untouched for
 * existing clients while compose-only capabilities evolve on their own path.
 */
export type ApiExecuteAsyncComposeMergeQueryRequest = {
    context?: QueryExecutionContext;
    invalidateCache?: boolean;
    parameters?: ParametersValuesMap;
    mergeQuery: MergeQuery;
    mode?: MergeQueryExecutionMode;
    chart?: MergeQueryChart;
};

export type ApiExecuteAsyncDashboardChartQueryResults =
    ApiExecuteAsyncQueryResultsCommon & {
        metricQuery: MetricQuery;
        fields: ItemsMap;
        appliedDashboardFilters: DashboardFilters;
        /**
         * For a merged chart, the applied filters keyed by the merge source
         * they were pushed into (source ids match `fieldOrigins`). Absent on
         * ordinary tiles.
         */
        appliedDashboardFiltersBySourceId?: Record<string, DashboardFilters>;
        dateZoomApplied: boolean;
    };

export type ApiExecuteAsyncSqlQueryResults =
    ApiExecuteAsyncQueryResultsCommon & {
        // leaving empty for now
    };

export type ApiExecuteAsyncDashboardSqlChartQueryResults =
    ApiExecuteAsyncQueryResultsCommon & {
        appliedDashboardFilters: DashboardFilters;
    };

export type ApiExecuteAsyncFieldValueSearchResults = {
    queryUuid: string;
    cacheMetadata: CacheMetadata;
    valueFieldId: string;
    labelFieldId: string | null;
};

export type QueryResultsPerformance = {
    initialQueryExecutionMs: number | null;
    resultsPageExecutionMs: number;
    queueTimeMs: number | null;
};

// Post-execution truth for pre-aggregate queries: which engine was planned and
// whether execution failed and the results were served from the source warehouse.
export type QueryResultsPreAggregate = {
    execution: PreAggregateExecutionEngine;
    fallbackReason: PreAggregateFallbackReason | null;
};

export type QueryResultsMetadata = {
    performance: QueryResultsPerformance;
    preAggregate: QueryResultsPreAggregate | null;
    /**
     * What a live source result leaves out, such as rows past the
     * integration's cap; absent for other queries.
     */
    liveResultNotices?: LiveTruncatedNotice[];
    /** The dates a live source read by default, when the query named none. */
    liveDefaultDateRange?: LiveDefaultDateRangeNotice;
};

export type ReadyQueryResultsPage = ResultsPaginationMetadata<ResultRow> & {
    queryUuid: string;
    columns: ResultColumns;
    rows: ResultRow[];
    /**
     * Resolved display timezone the query was built with (what execute
     * responses return as `resolvedTimezone`); null for SQL queries and when
     * timezone support is off. Temporal column formats cannot be rendered
     * from the page without it.
     */
    resolvedTimezone?: string | null;
    metadata: QueryResultsMetadata;
    status: QueryHistoryStatus.READY;
    pivotDetails: {
        // Unlimited total column count, this is used to display a warning to the user in the frontend when the number of columns is over maxColumnLimit
        totalColumnCount: number | null;
        indexColumn: PivotConfiguration['indexColumn'] | undefined;
        valuesColumns: PivotValuesColumn[];
        groupByColumns: GroupByColumn[] | undefined;
        sortBy: SortBy | undefined;
        originalColumns: ResultColumns;
        // Hidden pivot-column dims that are carried through the SQL pipeline
        // for cross-field richText/image templates (`row.<table>.<field>.raw`)
        // but are not rendered as pivot column headers. Their raw values are
        // attached to each result row under their fieldId.
        passthroughDimensions?: GroupByColumn[];
    } | null;
};

export type ApiGetAsyncQueryResults =
    | ReadyQueryResultsPage
    | {
          status:
              | QueryHistoryStatus.PENDING
              | QueryHistoryStatus.QUEUED
              | QueryHistoryStatus.EXECUTING
              | QueryHistoryStatus.CANCELLED;
          queryUuid: string;
      }
    | {
          status: QueryHistoryStatus.ERROR | QueryHistoryStatus.EXPIRED;
          queryUuid: string;
          error: string | null;
          erroredAt?: Date | null;
      };

export type ApiDownloadAsyncQueryResults = {
    fileUrl: string;
};

export type ApiDownloadAsyncQueryResultsAsCsv = {
    fileUrl: string;
    truncated: boolean;
};

export type ApiDownloadAsyncQueryResultsAsXlsx = {
    fileUrl: string;
    truncated: boolean;
};

export type ApiChartAndResults = {
    chart: SavedChart;
    explore: Explore;
    appliedDashboardFilters: DashboardFilters | undefined;
    metricQuery: MetricQuery;
    cacheMetadata: CacheMetadata;
    rows: ResultRow[];
    fields: ItemsMap;
};

export type ApiSqlQueryResults = {
    fields: Record<string, { type: DimensionType }>;
    rows: Record<string, unknown>[];
};

export type ApiScheduledDownloadCsv = {
    jobId: string;
};
export type ApiDownloadCsv = {
    url: string;
    status: SchedulerJobStatus;
    truncated: boolean;
    progress: GsheetExportProgress | null;
};

export type ProjectCatalog = {
    [database: string]: {
        [schema: string]: {
            [table: string]: Pick<TableBase, 'description' | 'sqlTable'>;
        };
    };
};

export enum TableSelectionType {
    ALL = 'ALL',
    WITH_TAGS = 'WITH_TAGS',
    WITH_NAMES = 'WITH_NAMES',
}

export type TablesConfiguration = {
    tableSelection: {
        type: TableSelectionType;
        value: string[] | null;
    };
};

export type UpdateUserArgs = {
    firstName: string;
    lastName: string;
    email: string;
    isMarketingOptedIn: boolean;
    isTrackingAnonymized: boolean;
    isSetupComplete: boolean;
    isActive: boolean;
    /* IANA timezone (e.g. 'America/New_York') used as the user's per-viewer
       default. Null clears the preference and falls back to the project. */
    timezone: string | null;
    /* Explicit gradient placeholder override; null falls back to the deterministic gradient. */
    avatarGradient: UserAvatarColorValue | null;
    howDidYouHearAboutUs: string;
};

export type ApiUserAvatarResponse = {
    status: 'ok';
    results: { avatarUrl: string };
};

export type PasswordResetLink = {
    expiresAt: Date;
    code: string;
    email: string;
    url: string;
    isExpired: boolean;
};

export type CreatePasswordResetLink = Pick<PasswordResetLink, 'email'> & {
    recaptchaToken?: string;
};

export type PasswordReset = {
    code: string;
    newPassword: string;
};

export type ApiHealthResults = HealthState;
export enum InviteLinkPurpose {
    Member = 'member',
    Setup = 'setup',
}
export type InviteLink = {
    expiresAt: Date;
    inviteCode: string;
    inviteUrl: string;
    organizationUuid: string;
    userUuid: string;
    email: string;
    purpose: InviteLinkPurpose;
};
export type InviteLinkAuthenticationOptions = {
    allowOneClickActivation: boolean;
    allowPasswordSignup: boolean;
    ssoProviders: OpenIdIdentityIssuerType[];
    // The invited email already has an account that can sign in. Password and
    // one-click acceptance are rejected for these recipients; they join by
    // signing in (SSO still works), so the page offers that instead.
    accountAlreadyExists: boolean;
};
export interface InviteLinkWithAuthenticationOptions extends InviteLink {
    authentication: InviteLinkAuthenticationOptions;
}
export type CreateInviteLink = {
    email: string;
    expiresAt?: Date;
    role?: OrganizationMemberRole;
    purpose?: InviteLinkPurpose;
};

export type ApiInviteLinkResponse = {
    status: 'ok';
    results: InviteLink;
};

export type ApiGetInviteLinkResponse = {
    status: 'ok';
    results: InviteLinkWithAuthenticationOptions;
};

export type ApiCreateProjectResults = {
    project: Project;
    hasContentCopy: boolean;
    contentCopyJobUuid?: string;
    accessCopyError?: string;
    contentCopyError?: string;
};

export type ProjectSavedChartStatus = boolean;

export type ApiFlashResults = Record<string, string[]>;

type ApiResults =
    | ApiQueryCostEstimateResponse['results']
    | ApiAppStateAdminOverviewResponse['results']
    | ApiAppStateHistoryResponse['results']
    | AppClarifyResult
    | ReleaseHighlightsResult
    | AgentConnectionApprovalReviewResponse['results']
    | AgentConnectionApprovalDecisionResponse['results']
    | AgentCapabilityPolicy
    | AgentCapabilityPolicyOverview
    | AgentProjectCapabilityPolicy
    | AgentProjectCapabilityPolicy[]
    | OrganizationAgentIdentitySettings
    | ApiAiThreadFileResponse['results']
    | SharedSignInStatus
    | ApiDbtSourceBindingsResponse['results']
    | ApiWarehouseConnectionSwitchAvailabilityResponse['results']
    | ApiWarehouseConnectionSwitchPlanResponse['results']
    | ApiWarehouseConnectionSwitchResponse['results']
    | ApiWarehouseConnectionsResponse['results']
    | ApiWarehouseConnectionResponse['results']
    | ApiWarehouseConnectionWithCredentialsResponse['results']
    | ApiWarehouseConnectionUserCredentialsResponse['results']
    | ApiWarehouseConnectionsForUserCredentialsResponse['results']
    | ApiSqlRunnerWarehouseConnectionsResponse['results']
    | ApiWarehouseDatabaseListing['results']
    | Document
    | DocumentList
    | DocumentAsCodeList
    | DocumentVersionList
    | ContentReviewRequest
    | ContentReviewRequestDetail
    | ContentReviewSettings
    | ContentReviewSimilarContentItem[]
    | KnexPaginatedData<ContentReviewRequestListItem[]>
    | BigqueryProjectRecommendation
    | ApiScimRequestLogListResponse['results']
    | EnsurePlaygroundProjectResults
    | AnalyticsProjectStatus
    | AnalyticsHistoryBackfillStatus
    | EnsureAnalyticsProjectResult
    | CreateTrainingPreviewResults
    | ApiWarehouseConnectCodeResponse['results']
    | ApiWarehouseConnectCodeClaimResponse['results']
    | ApiMobileAppLinkResponse['results']
    | ApiMobileAppLinkStatusResponse['results']
    | ApiMobileSignInCodeResponse['results']
    | ApiMobileSignInCodeStateResponse['results']
    | ApiMobileSignInDecisionResponse['results']
    | ApiQueryResults
    | ApiSqlQueryResults
    | ApiCompiledQueryResults
    | ApiCompiledMergeQueryResults
    | ApiExecuteAsyncMergeQueryResults
    | ApiFormulaValidationResults
    | ApiExploresResults
    | ApiExploreResults
    | ApiStatusResults
    | ApiRefreshResults
    | ApiReplaceProjectContextResults
    | ApiCreatePreviewResults
    | ApiDataTimezonePreviewResults
    | WarehouseConnectionTestResults
    | ApiUpstreamDiffResults
    | ApiHealthResults
    | OrganizationAccess
    | Organization
    | LightdashUser
    | LoginOptions
    | SavedChart
    | SavedChart[]
    | Space[]
    | InviteLink
    | OrganizationProject[]
    | Project
    | WarehouseCredentials
    | OrganizationMemberProfile[]
    | ProjectCatalog
    | TablesConfiguration
    | Dashboard
    | DashboardBasicDetails[]
    | OnboardingStatus
    | Dashboard[]
    | DeleteOpenIdentity
    | ApiFlashResults
    | Record<OpenIdIdentitySummary['issuerType'], OpenIdIdentitySummary[]>
    | FilterableField[]
    | DashboardAvailableFilters
    | ProjectSavedChartStatus
    | null
    | Array<unknown>
    | ApiJobStartedResults
    | ApiCreateUserTokenResults
    | CreatePersonalAccessToken
    | PersonalAccessToken
    | ProjectMemberProfile[]
    | ProjectGroupAccess
    | SearchResults
    | Space
    | ShareUrl
    | SlackSettings
    | ApiSlackChannelsResponse['results']
    | UserActivity
    | SchedulerAndTargets
    | SchedulerAndTargets[]
    | SchedulerAiAugmentation
    | FieldValueSearchResult
    | ApiDownloadCsv
    | AllowedEmailDomains
    | AzureAdSsoConfigSummary
    | OktaSsoConfigSummary
    | GenericOidcSsoConfigSummary
    | OneLoginSsoConfigSummary
    | OrganizationSettings
    | UpdateAllowedEmailDomains
    | UserAllowedOrganization[]
    | EmailStatusExpiring
    | PendingSignup
    | DomainVerificationStatus
    | VerifiedDomain[]
    | ApiScheduledDownloadCsv
    | PinnedItems
    | ViewStatistics
    | SchedulerWithLogs
    | ValidationResponse[]
    | ApiPaginatedValidateResponse['results']
    | ApiValidationSummaryResponse['results']
    | ApiRoadmapResponse['results']
    | ApiRoadmapProjectResponse['results']
    | ApiRoadmapFollowProjectResponse['results']
    | ApiBillingPortalLinkResponse['results']
    | ApiPrivateReleasesResponse['results']
    | ApiSecurityContactsResponse['results']
    | ChartHistory
    | ChartVersion
    | DashboardHistory
    | DashboardCustomMetricUpdateResult
    | DashboardVersion
    | EmbedUrl
    | DecodedEmbed
    | Array<GitRepo>
    | PullRequestCreated
    | PullRequestPreview
    | ProjectFiles
    | ApiGitFileContent
    | GitIntegrationConfiguration
    | GithubUserCredential
    | JiraInstallation
    | JiraInstallUrl
    | Array<JiraSite>
    | Array<JiraProject>
    | Array<JiraIssueType>
    | LinearInstallation
    | LinearInstallUrl
    | Array<LinearTeam>
    | Array<LinearProject>
    | CiChecks
    | ApiAiWritebackRunStatusResponse['results']
    | MergePullRequestResult
    | ClosePullRequestResult
    | { diff: string }
    | GitBranch
    | GitBranch[]
    | GitFileOrDirectory
    | { sha: string; path: string }
    | { filePath: string }
    | UserWarehouseCredentials
    | RedshiftAwsSsoStartResults
    | RedshiftAwsSsoCompleteResults
    | ApiJobStatusResponse['results']
    | ApiJobScheduledResponse['results']
    | ApiSshKeyPairResponse['results']
    | ApiAwsWebIdentityAudienceResponse['results']
    | ApiAwsWebIdentityResponse['results']
    | MostPopularAndRecentlyUpdated
    | ApiCalculateTotalResponse['results']
    | Record<string, DbtExposure>
    | ApiCreateComment['results']
    | ApiGetComments['results']
    | ApiDeleteComment
    | ApiUserAvatarResponse['results']
    | UserOnboarding
    | LearnProgress
    | ApiSuccessEmpty
    | ApiCreateProjectResults
    | ApiDeployExploresResults
    | ApiAiGenerateChartMetadataResponse['results']
    | ApiAiSuggestChartTypeFieldsResponse['results']
    | ApiAiSuggestChartTypeExploreResponse['results']
    | ApiAiGenerateCustomDimensionResponse['results']
    | ApiAiGenerateFormulaTableCalculationResponse['results']
    | ApiAiGenerateTableCalculationResponse['results']
    | ApiCatalogMetadataResults
    | ApiCatalogAnalyticsResults
    | ApiPromotionChangesResponse['results']
    | ApiWarehouseTableFields['results']
    | ApiWarehouseTablesFields['results']
    | ApiWarehouseTablesCatalog['results']
    | ApiLiveSqlTables['results']
    | ApiTogglePinnedItem['results']
    | ApiOrganizationMemberProfiles['results']
    | ApiSqlChart['results']
    | ApiCreateSqlChart['results']
    | ApiUpdateSqlChart['results']
    | ApiContentResponse['results']
    | ApiChartContentResponse['results']
    | ApiSqlRunnerJobStatusResponse['results']
    | ApiCreateVirtualView['results']
    | ApiCustomDimensionWriteBackPreview['results']
    | ApiGithubDbtWritePreview['results']
    | ApiMetricsCatalog['results']
    | ApiMetricsExplorerQueryResults['results']
    | ApiGroupListResponse['results']
    | ApiDeprecatedApiUsageCredentialsResponse['results']
    | ApiDeprecatedApiUsageCredentialCallsResponse['results']
    | ApiDeprecatedApiUsageCredentialFixesResponse['results']
    | ApiDeprecatedApiUsageFilterOptionsResponse['results']
    | ApiUserAttributeAsCodeListResponse['results']
    | ApiUserAttributeAsCodeUpsertResponse['results']
    | ApiGroupAsCodeListResponse['results']
    | ApiGroupAsCodeUpsertResponse['results']
    | ApiPullRequestsResponse['results']
    | ApiCreateTagResponse['results']
    | ApiAgentAsCodeListResponse['results']
    | ApiAgentAsCodeUpsertResponse['results']
    | ApiSkillsAsCodeListResponse['results']
    | ApiAgentSkillsListingResponse['results']
    | ApiAiAgentSkillValidationResponse['results']
    | ApiAiAgentSkillResponse['results']
    | ApiAiAgentSkillSummaryListResponse['results']
    | ApiAiAgentSkillVersionListResponse['results']
    | ApiSkillsAsCodeUpsertResponse['results']
    | ApiCustomRoleAsCodeListResponse['results']
    | ApiCustomRoleAsCodeUpsertResponse['results']
    | ApiAiWarehouseCapabilitiesResponse['results']
    | ApiAiMarkerTestResponse
    | ApiAiAccessForUserResponse['results']
    | ApiOrganizationAgentIdentityOverviewResponse['results']
    | ApiOrganizationAgentIdentityProjectsWithoutAiServiceAccountResponse['results']
    | ApiOrganizationAgentIdentityRuleResponse['results']
    | ApiOrganizationAgentIdentitySnowflakeSetupResponse['results']
    | ApiOrganizationAgentIdentitySnowflakeVerifyResponse['results']
    | ApiAiServiceAccountSlotResponse['results']
    | ApiAiServiceAccountTestResponse['results']
    | ApiOrganizationRoleSetResponse['results']
    | ApiProjectRoleSetResponse['results']
    | ApiUserAsCodeListResponse['results']
    | ApiUserAsCodeUpsertResponse['results']
    | ApiAlertAsCodeListResponse['results']
    | ApiAlertAsCodeUpsertResponse['results']
    | ApiChartAsCodeListResponse['results']
    | ApiSqlChartAsCodeListResponse['results']
    | ApiComposerChartAsCodeListResponse['results']
    | ApiComposerChartParametersResponse['results']
    | ApiComposerChartAsCodeUpsertResponse['results']
    | ApiDashboardAsCodeListResponse['results']
    | ApiGoogleSheetsSyncAsCodeListResponse['results']
    | ApiGoogleSheetsSyncAsCodeUpsertResponse['results']
    | ApiScheduledDeliveryAsCodeListResponse['results']
    | ApiScheduledDeliveryAsCodeUpsertResponse['results']
    | ApiVirtualViewAsCodeListResponse['results']
    | ApiHomepageAsCodeListResponse['results']
    | ApiVirtualViewAsCodeUpsertResponse['results']
    | ApiExternalConnectionAsCodeListResponse['results']
    | ApiExternalConnectionAsCodeUpsertResponse['results']
    | ApiLiveSourceAsCodeListResponse['results']
    | ApiLiveSourceModelsAsCodeResponse['results']
    | ApiLiveSourceModelAsCodeUpsertResponse['results']
    | ApiLiveSourceContentUsageResponse['results']
    | ApiLiveSourceFieldsResponse['results']
    | ApiLiveSourceModelsResponse['results']
    | ApiLiveSourceModelResponse['results']
    | ApiLiveSourceRefreshResponse['results']
    | ApiLiveSourceAccessResponse['results']
    | ApiExplorePrefixCheckResponse['results']
    | ApiReattachableLiveSourcesResponse['results']
    | ApiSpaceAsCodeListResponse['results']
    | ApiSpaceAsCodeUpsertResponse['results']
    | ApiChartAsCodeUpsertResponse['results']
    | ApiContentAsCodeWritebacksResponse['results']
    | ApiContentDraftsResponse['results']
    | ApiContentDraftReviewResponse['results']
    | ApiContentDraftRebaseResponse['results']
    | ApiContentDraftStalenessResponse['results']
    | ApiContentDraftReopenResponse['results']
    | ApiContentDraftWriteBackResponse['results']
    | ApiContentAsCodeProposeResponse['results']
    | ApiContentAsCodePullResponse['results']
    | ApiContentAsCodeSettingsResponse['results']
    | ApiContentAsCodeUploadAdvisoryResponse['results']
    | ApiGetMetricsTree['results']
    | ApiGetMetricsTreeResponse['results']
    | ApiGetMetricsTreesResponse['results']
    | ApiMetricsTreeLockResponse['results']
    | ApiUpdateMetricsTreeResponse['results']
    | ApiMetricsExplorerTotalResults['results']
    | ApiGetSpotlightTableConfig['results']
    | ApiCalculateSubtotalsResponse['results']
    | ApiExecuteAsyncFieldValueSearchResults
    | ApiExecuteAsyncSqlQueryResults
    | ApiExecuteSourceQueriesResults
    | ApiGetSourceQueryStatusResults
    | ApiListQuerySourcesResults
    | ApiScanQuerySourceSchemaResults
    | ApiExecuteAsyncDashboardSqlChartQueryResults
    | ApiExecuteAsyncMetricQueryResults
    | ApiExecuteAsyncSavedChartQueryResults
    | ApiQueryHistoryListResponse['results']
    | ApiExecuteAsyncDashboardChartQueryResults
    | ApiGetAsyncQueryResults
    | ApiSchedulersResponse['results']
    | ApiUserSchedulersSummaryResponse['results']
    | ApiReassignUserSchedulersResponse['results']
    | ApiUserDashboardsSummaryResponse['results']
    | ApiReassignUserDashboardsResponse['results']
    | ApiUserActivityDownloadCsv['results']
    | ApiRenameFieldsResponse['results']
    | ApiRenameResponse['results']
    | ApiDownloadAsyncQueryResults
    | ApiDownloadAsyncQueryResultsAsXlsx
    | ApiAiAgentThreadResponse['results']
    | ApiAiAgentThreadMessageVizResponse['results']
    | ApiAiAgentThreadMessageVizQueryResponse['results']
    | ApiAiAgentArtifactVizQueryResponse['results']
    | ApiAiAgentNodeCitationPipelineResponse['results']
    | ApiUpdateUserAgentPreferencesResponse['results']
    | ApiGetUserAgentPreferencesResponse[`results`]
    | ApiGetProjectParametersResults
    | ApiGetProjectParametersListResults
    | ApiAiAgentThreadCreateResponse['results']
    | ApiAiAgentThreadShareResponse['results']
    | ApiCloneAiAgentThreadShareResponse['results']
    | ApiAiAgentThreadMessageCreateResponse['results']
    | ApiAiAgentThreadMessageInterruptResponse['results']
    | ApiAiAgentThreadMessageSteerResponse['results']
    | ApiAiAgentArtifactResponse['results']
    | ApiAiAgentThreadGenerateTitleResponse['results']
    | ApiAiAgentThreadSummaryListResponse['results']
    | ApiAiAgentProjectThreadSummaryListResponse['results']
    | Account
    | ApiAiAgentAdminConversationsResponse['results']
    | ApiAiAgentThreadDumpResponse['results']
    | ApiAiAgentAdminEvalPromptsResponse['results']
    | ApiAiAgentAdminEvalsResponse['results']
    | ApiAiAgentAdminPromptActivityResponse['results']
    | ApiMcpActivityResponse['results']
    | ApiMcpActivityStatsResponse['results']
    | ApiAiAgentReviewItemWritebackPreviewResponse['results']
    | ApiAiAgentReviewItemPrDiffResponse['results']
    | ApiAiAgentReviewItemActivityResponse['results']
    | ApiAiAgentThreadPullRequestResponse['results']
    | ApiAiAgentThreadWorkstreamsResponse['results']
    | ApiAiAgentEvaluationSummaryListResponse['results']
    | ApiAiAgentEvaluationResponse['results']
    | ApiAiAgentEvaluationRunResponse['results']
    | ApiAiAgentEvaluationRunSummaryListResponse['results']
    | ApiAiAgentEvaluationRunResultsResponse['results']
    | ApiCreateEvaluationResponse['results']
    | ApiAgentSuggestionsResponse['results']
    | ApiAppendInstructionResponse['results']
    | ApiAiOrganizationSettingsResponse['results']
    | ApiAiOrganizationRuntimeSettingsResponse['results']
    | ApiAiCreditUsageResponse['results']
    | ApiAiCreditDailyUsageResponse['results']
    | ApiDataAppDetectResponse['results']
    | ApiDataAppAnalysisLookupResponse['results']
    | ApiDataAppAnalysisResponse['results']
    | ApiDataAppInvestigateResponse['results']
    | ApiDataAppPromptResponse['results']
    | ApiUpdateAiOrganizationSettingsResponse['results']
    | ApiAiReviewNotificationSettingsResponse['results']
    | ApiAiRouterResponse['results']
    | ApiAiRouterRouteResponse['results']
    | ApiAiRouterInstructionResponse['results']
    | ApiAiRouterDecisionCommitResponse['results']
    | ApiAiRouterDecisionListResponse['results']
    | ApiProjectCompileLogsResponse['results']
    | ApiProjectCompileLogResponse['results']
    | ApiSingleValidationResponse['results']
    | ApiFavoriteItems['results']
    | ApiChartValidationResponse['results']
    | ApiDashboardValidationResponse['results']
    | ApiToggleFavorite['results']
    | ApiSpaceDeleteImpactResponse['results']
    | ApiSpaceAccessListResponse['results']
    | ApiGetPreAggregateStatsResponse['results']
    | ApiGetPreAggregateMaterializationsResponse['results']
    | ApiPreAggregateCheckResponse['results']
    | ApiImpersonationOrganizationSettingsResponse['results']
    | ApiPreviewExpirationProjectSettingsResponse['results']
    | ApiResultsCacheProjectSettingsResponse['results']
    | ApiResultsCacheStatusResponse['results']
    | ApiResultsCacheInvalidationResponse['results']
    | ApiResultsCacheStatsResponse['results']
    | ApiResultsCacheTtlProjectionsResponse['results']
    | ApiPreviewExpiresAtResponse['results']
    | ApiContentVerificationResponse['results']
    | ApiContentVerificationDeleteResponse['results']
    | ApiVerifiedContentListResponse['results']
    | OAuthClientSummary[]
    | OAuthClientSummary
    | CreateOAuthClientResponse
    | ApiGenerateAppResponse['results']
    | ApiGetAppCodeResponse['results']
    | ApiGetDataAppAuthoringContextResponse['results']
    | ApiGetAppResponse['results']
    | ApiListDataAppVizsResponse['results']
    | ApiListRegistryChartTypesResponse['results']
    | ApiInstallRegistryChartTypeResponse['results']
    | ApiGetDataAppVizResponse['results']
    | ApiDataAppVizDeleteImpactResponse['results']
    | ApiDataAppVizUpgradeImpactResponse['results']
    | ApiDataAppVizRenderMetadataResponse['results']
    | ApiDataAppVizPreviewTokenResponse['results']
    | ApiMyAppsResponse['results']
    | ApiDataAppActivityResponse['results']
    | ApiPromoteAppResponse['results']
    | ApiPromoteAppDiffResponse['results']
    | ApiPreviewTokenResponse['results']
    | ApiAppImageUploadResponse['results']
    | ApiCaptureTranscriptResponse['results']
    | ApiAppThumbnailUrlResponse['results']
    | ApiOrganizationDesignResponse['results']
    | ApiOrganizationDesignsResponse['results']
    | ApiOrganizationDesignFileResponse['results']
    | ApiProjectHomepageResponse['results']
    | ApiProjectHomepageOrNullResponse['results']
    | ApiOrganizationHomepageSettingsResponse['results']
    | ApiResolvedHomepageResponse['results']
    | ApiAnnouncementsResponse['results']
    | ApiAnnouncementResponse['results']
    | ApiHomepageViewAsResponse['results']
    | ApiHomepageLinkMetadataResponse['results']
    | ApiProjectColorPaletteResponse['results']
    | ApiOrganizationBrandResponse['results']
    | ManagedAgentRuntimeInfo
    | ApiManagedAgentRunResponse['results']
    | ApiManagedAgentRunsListResponse['results']
    | ApiManagedAgentActionResponse['results']
    | DashboardPreAggregateAudit
    | ExternalConnection
    | ExternalConnection[]
    | ExternalConnectionLinkedApps
    | ExternalConnectionRateLimitUsage
    | ExternalConnectionSample
    | ExternalConnectionSample[]
    | AppExternalConnectionLink
    | AppExternalConnectionLink[]
    | ExternalFetchResponse
    | ExternalSource
    | ExternalSource[]
    | ExternalSourceTablePreview
    | StagedExternalSourceUpload
    | ApiLearnWorkspaceFilesResponse['results']
    | ApiLearnWorkspaceFileResponse['results']
    | ApiLearnCommandCreatedResponse['results']
    | ApiLearnCommandOutputResponse['results']
    | ApiAiProviderCredentialsResponse['results']
    | ApiAiProviderCredentialCreatedResponse['results']
    | ApiProjectAiCredentialResponse['results']
    | ApiSemanticLayerDraftResponse['results']
    | ApiSemanticLayerOthersDraftModelResponse['results']
    | ApiSemanticLayerDraftModelSaveResponse['results']
    | ApiSemanticLayerDraftedModelsResponse['results']
    | ApiSemanticLayerDraftStateResponse['results']
    | ApiSemanticStudioWorkspacesResponse['results']
    | ApiSemanticStudioCheckoutResponse['results']
    | ApiSemanticStudioBranchCompileFollowUpResponse['results']
    | ApiSemanticStudioSourcesResponse['results']
    | ApiSemanticStudioSourceFileResponse['results']
    | ApiSemanticStudioSourceSaveResponse['results']
    | ApiSemanticStudioWorkspaceResponse['results']
    | ApiSemanticLayerDraftApplyResponse['results']
    | ApiSemanticLayerDraftImpactResponse['results']
    | ApiSemanticLayerDraftUsageResponse['results'];
// Note: EE API types removed from ApiResults to avoid circular imports
// They can still be used with ApiResponse<T> by importing from '@lightdash/common'

export type ApiResponse<T extends ApiResults = ApiResults> = {
    status: 'ok';
    results: T;
};

export type ApiErrorDetail = {
    name: string;
    statusCode: number;
    message: string;
    data: { [key: string]: AnyType };
    sentryTraceId?: string;
    sentryEventId?: string;
};
export type ApiError = {
    status: 'error';
    error: ApiErrorDetail;
};

export const isApiError = (error: unknown): error is ApiError =>
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    error.status === 'error';
