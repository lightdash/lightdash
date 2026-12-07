import { subject } from '@casl/ability';
import {
    Account,
    addDashboardFiltersToMetricQuery,
    AdditionalMetric,
    AgentCapability,
    AiAccessRefusedError,
    allowsOptionalUserCredentials,
    AlreadyExistsError,
    AMBIGUOUS_CLI_PREVIEW_SOURCE_CODE,
    AndFilterGroup,
    AnyType,
    ApiChartAndResults,
    ApiCompiledMergeQueryResults,
    ApiCompiledQueryResults,
    ApiConnectorType,
    ApiCreatePreviewResults,
    ApiDataTimezonePreviewResults,
    ApiDeployExploresResults,
    ApiExploreResults,
    ApiFormulaValidationResults,
    ApiQueryResults,
    ApiReplaceProjectContextResults,
    ApiSqlQueryResults,
    ApiUpstreamDiffResults,
    applyWarehouseLocation,
    assertEmbeddedAuth,
    assertIsAccountWithOrg,
    assertRegisteredAccount,
    assertUnreachable,
    assertValidBigqueryKeyfile,
    assertValidDbtManifestIdentifiers,
    AthenaAuthenticationType,
    BigqueryAuthenticationType,
    buildDataTimezonePreviewResponse,
    buildDataTimezonePreviewSql,
    buildMergeItems,
    CacheMetadata,
    calculateExploreWarningReport,
    ChartSourceType,
    ChartSummary,
    combineManifestSources,
    CompilationSource,
    compilationSourceStatuses,
    CompiledDimension,
    CompileJobSkippedSource,
    ComposerAvailableFilterSource,
    ConflictError,
    ContentType,
    convertCustomMetricToDbt,
    convertExplores,
    convertItemTypeToDimensionType,
    CopyPreviewContentPayload,
    countCustomDimensionsInMetricQuery,
    countTotalFilterRules,
    CreateJob,
    CreateProject,
    CreateProjectMember,
    CreateProjectOptionalCredentials,
    CreateProjectTableConfiguration,
    CreateSnowflakeCredentials,
    CreateTrainingPreviewResults,
    CreateVirtualViewPayload,
    CreateWarehouseCredentials,
    CreateWarehouseCredentialsWithOptionalSecrets,
    currentUtcWallClock,
    CustomDimension,
    CustomFormatType,
    CustomSqlDimension,
    CustomSqlQueryForbiddenError,
    DashboardAvailableFilters,
    DashboardAvailableFiltersTile,
    DashboardBasicDetails,
    DashboardFilters,
    DatabricksAuthenticationType,
    DatabricksTokenError,
    DateZoom,
    DbtExposure,
    DbtExposureType,
    DbtManifest,
    DbtManifestVersion,
    DbtProjectConfig,
    DbtProjectEnvironmentVariable,
    DbtProjectType,
    DbtRawModelNode,
    DbtVersionOption,
    DEFAULT_SPOTLIGHT_CONFIG,
    DefaultSupportedDbtVersion,
    DimensionType,
    DirectAccessResourceType,
    DownloadFileType,
    DuckdbConnectionType,
    EnableLearnResults,
    EnsurePlaygroundProjectResults,
    Explore,
    ExploreError,
    ExploreType,
    FeatureFlags,
    Field,
    FieldType,
    fillOmittedSecrets,
    FilterableDimension,
    FilterAutocompleteValue,
    findReplaceableCustomMetrics,
    flattenFilterGroup,
    ForbiddenError,
    formatRows,
    getAccountUserTimezone,
    getAiExecutionCredentialUuid,
    getAvailableCustomDimensionFilters,
    getAvailableParametersFromTables,
    getBigqueryKeyfileCredentials,
    getCatalogTableNativeTypes,
    getColumnTimezone,
    getCompiledModels,
    getCustomSqlFieldKey,
    getDashboardFilterableFieldKey,
    getDashboardFiltersForExplore,
    getDashboardTileParameterOverrides,
    getDbtEnvironmentVariableKeyError,
    getDefaultStartOfWeek,
    getDeployRefusalActor,
    getDeployRefusalMessage,
    getDimensionMapFromTables,
    getDimensions,
    getEffectiveParameterDefinitions,
    getErrorMessage,
    getFieldFormatOverrideProps,
    getHandWrittenAdditionalMetrics,
    getHiddenFilterableFieldIds,
    getIntrinsicUserAttributes,
    getItemId,
    getItemMap,
    getLiveIntegrationCatalogEntry,
    getMergeSourceTableLabels,
    getMetricOverridesWithPopInheritance,
    getMetrics,
    getModelInventoryFromManifest,
    getModelsFromManifest,
    getNewHandWrittenAdditionalMetrics,
    getNextResultsCacheClearAt,
    getParameterReferences,
    getPersonSignIn,
    getPreAggregateExploreName,
    getRequestMethod,
    getTimezoneLabel,
    getUnaccountedDimensions,
    GroupType,
    hasConnectionChanges,
    hasWarehouseCredentials,
    IntrinsicUserAttributes,
    isAdditionalMetric,
    isAiAccessQueryContext,
    isAwsIamRoleArn,
    isCartesianChartConfig,
    isComposerChartTileRequest,
    isCustomDimension,
    isCustomSqlDimension,
    isDateItem,
    isDimension,
    isExploreError,
    isExploreIncludedInTableSelection,
    isField,
    isFilterableDimension,
    isJwtUser,
    isMergeMetricSource,
    isMergeResultSource,
    isMetric,
    isMissingBigqueryKeyfile,
    isNotNull,
    isPeriodOverPeriodAdditionalMetric,
    isRelativeParameterDefault,
    isReservedParameterName,
    isSqlTableCalculation,
    isSshTunnelErrorData,
    isTimestampConversionEnabled,
    isUserManagedExplore,
    isUserWithOrg,
    isValidTimezone,
    ItemsMap,
    Job,
    JobStatusType,
    JobStepStatusType,
    JobStepType,
    JobType,
    LightdashError,
    LightdashProjectConfig,
    LightdashUser,
    loadProjectContextFile,
    ManifestCollision,
    ManifestSource,
    MAX_RESULTS_CACHE_TTL_SECONDS,
    maybeOverrideDbtConnection,
    maybeOverrideWarehouseConnection,
    maybeReplaceFieldsInChartVersion,
    MERGE_TABLE_NAME,
    mergeCalculationReferencePattern,
    MergeFieldTypes,
    MergeJoinKeyPart,
    MergeQuery,
    MergeQueryColumns,
    MergeQueryError,
    MergeQueryErrorKind,
    MergeQueryField,
    MergeQueryMetricSource,
    mergeReservedDefinitions,
    mergeWarehouseCredentials,
    METRIC_VIEW_TABLE_TYPE,
    MetricQuery,
    MetricType,
    MIN_RESULTS_CACHE_TTL_SECONDS,
    MissingWarehouseCredentialsError,
    MostPopularAndRecentlyUpdated,
    normalizeIndexColumns,
    normalizeWarehouseCredentials,
    NotFoundError,
    omitDisallowedParameterValues,
    OpenIdIdentityIssuerType,
    ParameterError,
    parseResultsCacheClearCron,
    parseTableCalculationFunctions,
    PersonSignInProvider,
    PivotChartData,
    PivotConfiguration,
    PivotValuesColumn,
    placeMergeSortNulls,
    PlaygroundProjectTrigger,
    PreAggregateCheckResult,
    PreAggregateMatchMiss,
    preAggregateMaterialization,
    PreAggregateMissReason,
    preAggregateUtils,
    PreviewExpiresAt,
    PreviewWarehouseSignInExpiredError,
    Project,
    ProjectCatalog,
    ProjectContextEntry,
    ProjectDbtSource,
    ProjectDefaults,
    ProjectGroupAccess,
    ProjectMemberProfile,
    ProjectMemberRole,
    ProjectSummary,
    ProjectType,
    QueryExecutionContext,
    QuerySurface,
    RedshiftAuthenticationType,
    RegisteredAccount,
    ReplaceableCustomFields,
    ReplaceCustomFields,
    ReplaceCustomFieldsPayload,
    RequestMethod,
    resolveDashboardTileParameters,
    resolveDbtVersion,
    ResolvedProjectColorPalette,
    resolveFallbackParameterValues,
    resolveMergeSorts,
    resolveQueryTimezone,
    ResultRow,
    ResultsCacheInvalidation,
    ResultsCacheProjectSettings,
    ResultsCacheStatus,
    SavedChartDAO,
    SessionUser,
    SignInSubjectBasis,
    SingleConnectionProjectError,
    snakeCaseName,
    SnowflakeAuthenticationType,
    SortField,
    SpaceQuery,
    SpaceSummary,
    SqlRunnerPayload,
    SqlRunnerPivotQueryPayload,
    SqlRunnerWarehouseConnection,
    SshTunnelError,
    stripExternalDbtNodes,
    SummaryExplore,
    SupportedDbtAdapter,
    supportsConnectionDatabaseListing,
    TablePartitioning,
    TablesConfiguration,
    TimeFrames,
    TooManyRequestsError,
    UnexpectedServerError,
    UpdateAgentSqlScope,
    UpdateDefaultUserSpaces,
    UpdateMetadata,
    UpdateProject,
    UpdateProjectDetails,
    UpdateProjectMember,
    UpdateQueryTimezoneSettings,
    UpdateResultsCacheClearSchedule,
    UpdateResultsCacheProjectSettings,
    UpdateSchedulerSettings,
    UpdateVirtualViewPayload,
    UserAccessControls,
    UserAttributeValueMap,
    UserWarehouseCredentialPurpose,
    UserWarehouseCredentials,
    UserWarehouseCredentialsWithSecrets,
    usesAwsWebIdentity,
    usesBigqueryWorkloadIdentity,
    validateMergeQuery,
    VizAggregationOptions,
    VizColumn,
    WarehouseCatalog,
    WarehouseClient,
    WarehouseConnection,
    WarehouseConnectionError,
    WarehouseConnectionTestResults,
    WarehouseCredentials,
    WarehouseDatabaseListing,
    WarehouseTableMetadata,
    WarehouseTables,
    WarehouseTablesCatalog,
    WarehouseTableSchema,
    WarehouseTypes,
    withAgentMarkerTag,
    withUniqueLightdashYamlProjectNames,
    type AgentConnectionTaskEffect,
    type AgentSqlScope,
    type ApiCreateProjectResults,
    type ChartUsageIn,
    type CompilationDeployReport,
    type DashboardTileParameterInputs,
    type DataTimezonePreviewRequest,
    type LiveSqlTable,
    type MergeCompiledLeg,
    type MergeItemEntry,
    type MergeTypedColumn,
    type Metric,
    type OrganizationProject,
    type ParameterDefinitions,
    type ParameterFallbackSources,
    type ParametersValuesMap,
    type QueryResultProducer,
    type RunQueryTags,
    type SharedSignInStatus,
    type SignInSubject,
    type StoredMergeSources,
    type Tag,
    type UUID,
    type WarehouseLocation,
    type WarehouseSqlBuilder,
    type WeekDay,
} from '@lightdash/common';
import { extractColumnRefs, parse as parseFormula } from '@lightdash/formula';
import {
    BigqueryWarehouseClient,
    getGoogleOauthTokenError,
    warehouseSqlBuilderFromType,
} from '@lightdash/warehouses';
import * as Sentry from '@sentry/node';
import { createHmac, timingSafeEqual } from 'crypto';
import { isEqual, uniq, uniqBy } from 'es-toolkit/compat';
import * as fs from 'fs';
import { GoogleAuth } from 'google-auth-library';
import * as yaml from 'js-yaml';
import { type Knex } from 'knex';
import fetch from 'node-fetch';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { URL } from 'url';
import { promisify } from 'util';
import { v4 as uuidv4 } from 'uuid';
import v8 from 'v8';
import { Worker } from 'worker_threads';
import { gzip } from 'zlib';
import {
    ANONYMOUS_TRACKING_UUID,
    LightdashAnalytics,
    MetricQueryExecutionProperties,
    ProjectEvent,
} from '../../analytics/LightdashAnalytics';
import { trackSafely } from '../../analytics/trackSafely';
import {
    fromServiceAccount,
    fromSession,
    toSessionUser,
} from '../../auth/account/account';
import { type AgentConnectionGrantService } from '../../auth/agentConnectionGrants/AgentConnectionGrantService';
import { grantAllowsCapabilities } from '../../auth/agentConnectionGrants/resourceConstraints';
import { S3CacheClient } from '../../clients/Aws/S3CacheClient';
import EmailClient from '../../clients/EmailClient/EmailClient';
import { type FileStorageClient } from '../../clients/FileStorage/FileStorageClient';
import type { INatsClient } from '../../clients/NatsClient';
import { resolveDbtSourceFetchConcurrency } from '../../config/dbtSourceFetchConcurrency';
import { LightdashConfig } from '../../config/parseConfig';
import { normalizeDatabricksHostLenient } from '../../controllers/authentication/strategies/databricksStrategy';
import type { DbProjectParameter } from '../../database/entities/projectParameters';
import type { DbTagUpdate } from '../../database/entities/tags';
import {
    getDbtPartialParseBaseline,
    type DbtPartialParseBaseline,
} from '../../dbt/dbtPartialParseBaseline';
import { type DbPreAggregateDefinitionIn } from '../../ee/database/entities/preAggregates';
import { PreAggregateModel } from '../../ee/models/PreAggregateModel';
import { enhanceExploresForPreAggregates } from '../../ee/preAggregates/enhanceExploresForPreAggregates';
import { isPreAggregatesEnabled } from '../../ee/preAggregates/isPreAggregatesEnabled';
import { computeMaterializationFingerprint } from '../../ee/preAggregates/materializationFingerprint';
import { preAggregatePostProcessor } from '../../ee/preAggregates/postProcessor';
import type { AiAgentService } from '../../ee/services/AiAgentService/AiAgentService';
import type { AppGenerateService } from '../../ee/services/AppGenerateService/AppGenerateService';
import { seedTrainingCopyDocuments } from '../../ee/services/ProjectService/seedPlaygroundDocuments';
import { seedMissingTrainingCopyMetricsTrees } from '../../ee/services/ProjectService/seedPlaygroundMetricsTrees';
import { errorHandler } from '../../errors';
import {
    newExploreCacheReadContext,
    summarizeExploreCacheRead,
} from '../../logging/exploreCacheReadMetrics';
import Logger from '../../logging/logger';
import { measureTime } from '../../logging/measureTime';
import { AnalyticsModel } from '../../models/AnalyticsModel';
import type { CatalogModel } from '../../models/CatalogModel/CatalogModel';
import { ContentModel } from '../../models/ContentModel/ContentModel';
import { ContentVerificationModel } from '../../models/ContentVerificationModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { type DbtSourceRefCatalogModel } from '../../models/DbtSourceRefCatalogModel';
import type { DocumentModel } from '../../models/DocumentModel';
import { DownloadFileModel } from '../../models/DownloadFileModel';
import { EmailModel } from '../../models/EmailModel';
import {
    FeatureFlagModel,
    getDisabledLiveIntegrations,
} from '../../models/FeatureFlagModel/FeatureFlagModel';
import { GithubAppInstallationsModel } from '../../models/GithubAppInstallations/GithubAppInstallationsModel';
import { GroupsModel } from '../../models/GroupsModel';
import { JobModel } from '../../models/JobModel/JobModel';
import { OnboardingModel } from '../../models/OnboardingModel/OnboardingModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { ProjectCompileLogModel } from '../../models/ProjectCompileLogModel';
import {
    PREVIEW_CANNOT_KEEP_FIRST_SOURCE_BINDING_MESSAGE,
    ProjectDbtSourcesModel,
    type BoundProjectDbtSource,
    type PreviewSourceCopyOptions,
} from '../../models/ProjectDbtSourcesModel';
import { type SavedExplores } from '../../models/ProjectModel/carriedExplores';
import {
    getExploreIdentities,
    type ExploreNaming,
} from '../../models/ProjectModel/exploreNameAllocation';
import {
    ProjectModel,
    type ExploreWriteCheck,
    type PushToPreview,
    type StagedExploreWriteCheck,
} from '../../models/ProjectModel/ProjectModel';
import { ProjectParametersModel } from '../../models/ProjectParametersModel';
import type { RefreshTokenRotation } from '../../models/RefreshTokenRotation/RefreshTokenRotation';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SpaceModel } from '../../models/SpaceModel';
import { SshKeyPairModel } from '../../models/SshKeyPairModel';
import type { TagsModel } from '../../models/TagsModel';
import { UserAttributesModel } from '../../models/UserAttributesModel';
import { UserModel } from '../../models/UserModel';
import { UserOAuthGrantsModel } from '../../models/UserOAuthGrantsModel';
import type { PersonalCredentialPersistencePolicy } from '../../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { UserWarehouseCredentialsModel } from '../../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import {
    WarehouseAvailableTablesModel,
    type AgentTableListOwner,
} from '../../models/WarehouseAvailableTablesModel/WarehouseAvailableTablesModel';
import { type WarehouseConnectionCompileModel } from '../../models/WarehouseConnectionCompileModel/WarehouseConnectionCompileModel';
import {
    type WarehouseConnectionIdentityModel,
    type WarehouseConnectionMap,
} from '../../models/WarehouseConnectionIdentityModel/WarehouseConnectionIdentityModel';
import {
    WarehouseConnectionModel,
    type WarehouseConnectionProject,
} from '../../models/WarehouseConnectionModel/WarehouseConnectionModel';
import {
    type ConnectionBinding,
    type ConnectionRouteWithOriginal,
} from '../../models/WarehouseConnectionRouter/WarehouseConnectionRouter';
import { WarehouseConnectionTablesModel } from '../../models/WarehouseConnectionTablesModel/WarehouseConnectionTablesModel';
import {
    compileGroupAvailability,
    withSingleSourceName,
    type CompilableDbtSource,
} from '../../projectAdapters/CompileGroup';
import { DbtBaseProjectAdapter } from '../../projectAdapters/dbtBaseProjectAdapter';
import { DbtGitProjectAdapter } from '../../projectAdapters/dbtGitProjectAdapter';
import { DbtManifestProjectAdapter } from '../../projectAdapters/dbtManifestProjectAdapter';
import { DbtSourceSetProjectAdapter } from '../../projectAdapters/dbtSourceSetProjectAdapter';
import { assertGithubInstallationResolved } from '../../projectAdapters/githubAuthorization';
import { NativeGitProjectAdapter } from '../../projectAdapters/nativeGitProjectAdapter';
import { projectAdapterFromConfig } from '../../projectAdapters/projectAdapter';
import {
    CompileSecretValues,
    isFatalSourceFailure,
    SourceFailureIsolation,
    validateDbtSourceManifest,
} from '../../projectAdapters/sourceFailureIsolation';
import { markSourcePreparationFailure } from '../../projectAdapters/sourcePreparationFailure';
import { readSourceProjectFiles } from '../../projectAdapters/sourceProjectFiles';
import { UnbuiltProjectAdapter } from '../../projectAdapters/unbuiltProjectAdapter';
import {
    compileFormulaTableCalculation,
    compileMetricQuery,
} from '../../queryCompiler';
import {
    armCompileShutdown,
    CompileInterruptedError,
    disarmCompileShutdown,
    getCompileShutdownSignal,
    markCompilePublished,
    throwIfCompileAborted,
} from '../../scheduler/compileShutdown';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import { traceSpan } from '../../tracing/tracing';
import {
    CachedWarehouse,
    DbtManifestFetchTimings,
    ProjectAdapter,
    TrackingParams,
} from '../../types';
import {
    type DbtManifestFetchResult,
    type DbtSourcePreparation,
} from '../../types';
import { runWorkerThread, wrapSentryTransaction } from '../../utils';
import {
    captureAgentConnectionTask,
    getAgentConnectionEffectCapabilities,
    normalizeAgentConnectionExecution,
} from '../../utils/agentConnectionExecution';
import { AWS_WEB_IDENTITY_MESSAGES } from '../../utils/awsWebIdentity/messages';
import { assertValidPersistedBigquerySsoKeyfile } from '../../utils/bigquerySsoCredentials';
import { buildCacheHash, getCacheUserUuid } from '../../utils/cacheUtils';
import { metricQueryWithLimit as applyMetricQueryLimit } from '../../utils/csvLimitUtils';
import { getProjectDatabricksUserOauthClientId } from '../../utils/databricksUserOAuthClient';
import { omitDbtEnvironment } from '../../utils/dbtProjectConfig';
import { isExploreOfDisabledLiveIntegration } from '../../utils/disabledLiveIntegrations';
import { redactExploreSql, redactFieldSql } from '../../utils/embedCompiledSql';
import { pickEmbedProject } from '../../utils/embedProject';
import { EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import {
    ExploreCompilationSummary,
    type CompiledSourceSet,
} from '../../utils/ExploreCompilationSummary';
import { inheritUpstreamSshTunnelPrivateKey } from '../../utils/inheritUpstreamSshTunnelPrivateKey';
import { createComposeMergeQueryBuilder } from '../../utils/QueryBuilder/composeMergeSql';
import { updateExploreWithDateZoom } from '../../utils/QueryBuilder/dateZoom';
import { applyMergeTerminalWrapper } from '../../utils/QueryBuilder/MergeQueryBuilder';
import { PivotQueryBuilder } from '../../utils/QueryBuilder/PivotQueryBuilder';
import { QueryComposer } from '../../utils/QueryBuilder/QueryComposer';
import { applyLimitToSqlQuery } from '../../utils/QueryBuilder/utils';
import {
    getResultEntitlementFingerprint,
    getResultEntitlementFingerprintForms,
    isSameResultProducer,
    isSameResultProducerOwner,
    isSameResultReader,
    matchesResultEntitlementFingerprint,
} from '../../utils/queryResultProducer';
import { runWithConcurrency } from '../../utils/runWithConcurrency';
import { stripSensitiveWarehouseCredentials } from '../../utils/stripSensitiveWarehouseCredentials';
import { SubtotalsCalculator } from '../../utils/SubtotalsCalculator';
import { copyWarehouseCredentialVersions } from '../../utils/warehouseCredentialVersion';
import { AdminNotificationService } from '../AdminNotificationService/AdminNotificationService';
import { assertHumanOnlyMutation } from '../AgentPermissionService/assertHumanOnlyMutation';
import {
    agentExecutionContext,
    buildQueryAgentIdentity,
    buildResultReader,
    getContentWriteAgentIdentity,
} from '../AiAccessService/agentExecutionContext';
import { AiAccessService } from '../AiAccessService/AiAccessService';
import {
    REQUEST_AUTHORITY,
    type QueryRunAuthority,
} from '../AsyncQueryService/types';
import { BaseService } from '../BaseService';
import {
    NO_CLI_DEPLOY_SELECTION,
    resolveCliDeploySource,
    stampCliDeployExplore,
    withoutClientBindings,
    type CliDeploySelection,
} from '../cliDeploy';
import {
    listUnlistedProjectSources,
    splitCliDeployedSources,
} from '../cliDeployedSource';
import { assertDeploySourceStillPresent } from '../deploySourcePresence';
import type { DirectAccessService } from '../DirectAccess/DirectAccessService';
import {
    inferCliDeploySource,
    resolveLegacyPrimaryPartialDeploy,
} from '../inferCliDeploySource';
import {
    isNoDbtConnectionError,
    loadModelSourceCompileState,
    NO_MODEL_SOURCES_MESSAGE,
} from '../modelSourceCompile';
import {
    MultiConnectionCompiler,
    type MultiConnectionCompilation,
    type MultiConnectionSave,
} from '../MultiConnectionCompiler/MultiConnectionCompiler';
import { resolveOrganizationExportLimits } from '../OrganizationSettingsService/resolveExportLimits';
import { type PermissionsService } from '../PermissionsService/PermissionsService';
import {
    assertFlagOffCompileSupported,
    assertFlagOffPreviewCopySupported,
} from '../perSourceCompileState';
import { remapPreviewExploreSources } from '../previewExploreSources';
import { assertLiveQuery } from '../QuerySourceService/live/explores/definition';
import {
    getSingleLiveFetch,
    planLiveQuery,
} from '../QuerySourceService/live/pipeline/plan';
import { getLiveIntegration } from '../QuerySourceService/live/registry';
import { toLiveSqlTable } from '../QuerySourceService/live/sqlTables';
import {
    AmbiguousCliPreviewSourceError,
    resolveCliPreviewDeploy,
} from '../resolveCliPreviewDeploy';
import { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { keepsSourceWithUnreadProjectConfig } from '../unreadSourceProjectConfig';
import {
    auditAndFilterExplore,
    auditMetricQueryAttributeAccess,
} from '../UserAttributesService/userAttributeAudit';
import {
    applyUserAccessControlOverrides,
    doesExploreMatchRequiredAttributes,
    exploreHasFilteredAttribute,
    mergeUserAttributes,
} from '../UserAttributesService/UserAttributeUtils';
import { UserService } from '../UserService';
import {
    aiClientFromQueryContext,
    connectionContextFromAccount,
    connectionContextFromUser,
    ConnectionSurface,
    connectionSurfaceFromAgentSurface,
    connectionSurfaceFromQuerySurface,
    surfaceFromQueryContext,
    WarehouseCredentialKind,
    type ConnectionContext,
} from '../WarehouseClientFactory/ConnectionContext';
import {
    type CredentialOwner,
    type CredentialRefreshSource,
    type CredentialSelection,
    type CredentialSelectionSource,
    type DbtTargetPolicy,
} from '../WarehouseClientFactory/CredentialResolver';
import { createCredentialResolverRegistry } from '../WarehouseClientFactory/credentialResolvers';
import {
    composePersonalWarehouseCredentials,
    projectPersonalWarehouseCredentials,
} from '../WarehouseClientFactory/personalCredentialOverlay';
import { resolvePersonalCredentialPolicy } from '../WarehouseClientFactory/personalCredentialPolicy';
import { prepareWarehouseOAuthCredentials } from '../WarehouseClientFactory/preparedOAuthCredentials';
import { DatabricksOAuthCredentialResolver } from '../WarehouseClientFactory/resolvers/DatabricksOAuthCredentialResolver';
import { SnowflakeOAuthCredentialResolver } from '../WarehouseClientFactory/resolvers/SnowflakeOAuthCredentialResolver';
import {
    WarehouseClientConstructionError,
    WarehouseClientFactory,
    type ResolvedWarehouseConnection,
    type ScopedWarehouseConnection,
    type WarehouseClientRef,
    type WarehouseConnectionLease,
    type WarehouseConnectionLeaseRef,
} from '../WarehouseClientFactory/WarehouseClientFactory';
import type {
    ResolvedWarehouseCredentials,
    WarehouseCredentialBase,
    WarehouseCredentialResolutionContext,
    WarehouseCredentialSource,
} from '../WarehouseClientFactory/WarehouseCredentialSource';
import { assertOptionalUserCredentialsHaveSharedCredentials } from '../WarehouseConnectionService/extraConnectionAuthentication';
import {
    EXTRA_CONNECTION_SELECT_CREDENTIALS_MESSAGE,
    getExtraConnectionRequireUserCredentials,
} from '../WarehouseConnectionService/extraConnectionUserCredentials';
import {
    getAgentTableListOwner,
    getAgentTableListScopeFingerprint,
} from './agentTableList';
import {
    assertAnalyticsProjectEnabled,
    createAnalyticsClient,
} from './analyticsProject/analyticsProjectClient';
import { createAnalyticsExplores } from './analyticsProject/createAnalyticsExplores';
import { classifyConnectionTestError } from './classifyConnectionTestError';
import { saveCompiledDbtManifest } from './compiledDbtManifest';
import {
    credentialsForListedDatabase,
    findListedCatalogDatabase,
    findListedDatabase,
    getDatabaseListFailureReason,
    listConnectionDatabases,
} from './connectionSqlRunner';
import { developmentView, toExploreSummaryWithAccess } from './developmentView';
import { getFieldValuesMetricQuery } from './fieldValuesQueryBuilder';
import { getSourcesByTile } from './joinKeySuggestions';
import { getAvailableParameterDefinitions } from './parameters';
import { mergePersonalWarehouseCredentials } from './personalWarehouseCredentials';
import {
    reconcilePlaygroundBundles,
    type ReconcilePlaygroundBundlesResult,
} from './playgroundBundle';
import {
    assertIncomingPreAggregateRefresh,
    assertPreAggregateRefresh,
    EMPTY_PRE_AGGREGATE_REFRESH,
} from './preAggregateRefresh';
import {
    checkGoogleRefreshTokenCached,
    getBigquerySsoCredentials,
    getPreviewOwnsBigquerySsoCredentials,
    getPushedPreviewCredentials,
    recheckGoogleRefreshToken,
    repairStalePreviewBigquerySso,
    type CheckGoogleRefreshToken,
} from './previewBigquerySsoCredentials';
import { projectMergedManifest } from './projectMergedManifest';
import { TRAINING_SPACE } from './provisionTrainingProject';
import { applyCurrentGithubInstallationId } from './resolveGithubInstallationId';
import { trackFirstQuery } from './trackFirstQuery';
import {
    buildConnectionTestResults,
    tunnelHopsAllOk,
    tunnelHopsFailedAt,
} from './warehouseConnectionHops';
import {
    toWarehouseSqlBuilderSettings,
    type WarehouseSqlBuilderSettings,
} from './warehouseSqlBuilderSettings';

const manifestWithCompilationSelection = (
    manifest: DbtManifest,
    selectedModelIds?: string[],
): DbtManifest => {
    const compiledModelIds = new Set(
        getCompiledModels(getModelsFromManifest(manifest), selectedModelIds)
            .filter((node) => node.resource_type === 'model')
            .map((node) => node.unique_id),
    );

    return {
        ...manifest,
        nodes: Object.fromEntries(
            Object.entries(manifest.nodes).map(([uniqueId, node]) => [
                uniqueId,
                node.resource_type === 'model'
                    ? { ...node, compiled: compiledModelIds.has(uniqueId) }
                    : node,
            ]),
        ) as DbtManifest['nodes'],
    };
};

/** The same git connection, reading another branch. */
const withGitBranch = (
    connection: DbtProjectConfig,
    branch: string,
): DbtProjectConfig => {
    switch (connection.type) {
        case DbtProjectType.GITHUB:
        case DbtProjectType.GITLAB:
        case DbtProjectType.BITBUCKET:
        case DbtProjectType.AZURE_DEVOPS:
            return { ...connection, branch };
        case DbtProjectType.DBT:
        case DbtProjectType.DBT_CLOUD_IDE:
        case DbtProjectType.NONE:
        case DbtProjectType.MANIFEST:
            throw new ParameterError(
                'Only a project connected to a git repository can compile a branch',
            );
        default:
            return assertUnreachable(connection, 'Unknown dbt connection');
    }
};

const gzipAsync = promisify(gzip);

// Reading columns table by table costs one warehouse request each.
const MAX_TABLES_READ_ONE_BY_ONE = 500;

type WarehouseTableRef = { database: string; schema: string; table: string };

type TestProjectAdapterCredentials =
    | { kind: 'submitted_resolved'; credentials: CreateWarehouseCredentials }
    | {
          kind: 'stored';
          projectUuid: string;
          credentials: CreateWarehouseCredentials;
      };

type RefreshTokenRotationSource =
    | { kind: 'project'; projectUuid: string }
    | {
          kind: 'user';
          userWarehouseCredentialsUuid: string;
          refreshSource: CredentialRefreshSource;
      }
    | {
          kind: 'warehouseConnection';
          project: WarehouseConnectionProject;
          warehouseConnectionUuid: string;
      };

/**
 * Projects created by Lightdash itself rather than by a user: the onboarding
 * playground and the training project. Only these may use embedded DuckDB
 * credentials or the `TRAINING` project type.
 */
export type InternalProvisioningSource =
    | 'playground'
    | 'training'
    | 'analytics';
export type InternalProvisioning = { source: InternalProvisioningSource };

export type ProjectServiceArguments = {
    getAgentConnectionGrantService?: () => AgentConnectionGrantService;
    refreshTokenRotation: Pick<RefreshTokenRotation, 'run'>;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    dbtSourceRefCatalogModel: DbtSourceRefCatalogModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;
    preAggregateModel: PreAggregateModel;
    onboardingModel: OnboardingModel;
    savedChartModel: SavedChartModel;
    jobModel: JobModel;
    emailClient: EmailClient;
    spaceModel: SpaceModel;
    documentModel: DocumentModel;
    sshKeyPairModel: SshKeyPairModel;
    userAttributesModel: UserAttributesModel;
    s3CacheClient: S3CacheClient;
    analyticsModel: AnalyticsModel;
    dashboardModel: DashboardModel;
    emailModel: EmailModel;
    userWarehouseCredentialsModel: UserWarehouseCredentialsModel;
    warehouseAvailableTablesModel: WarehouseAvailableTablesModel;
    warehouseConnectionModel: WarehouseConnectionModel;
    warehouseConnectionCompileModel: WarehouseConnectionCompileModel;
    warehouseConnectionTablesModel: WarehouseConnectionTablesModel;
    warehouseConnectionIdentityModel: WarehouseConnectionIdentityModel;
    schedulerClient: SchedulerClient;
    downloadFileModel: DownloadFileModel;
    fileStorageClient: FileStorageClient;
    groupsModel: GroupsModel;
    tagsModel: TagsModel;
    catalogModel: CatalogModel;
    contentModel: ContentModel;
    encryptionUtil: EncryptionUtil;
    userModel: UserModel;
    userOAuthGrantsModel: UserOAuthGrantsModel;
    isAnalyticsProjectEnabled?: () => boolean;
    featureFlagModel: FeatureFlagModel;
    aiAccessService: AiAccessService;
    projectParametersModel: ProjectParametersModel;
    organizationModel: OrganizationModel;
    projectCompileLogModel: ProjectCompileLogModel;
    adminNotificationService: AdminNotificationService;
    permissionsService: PermissionsService;
    spacePermissionService: SpacePermissionService;
    directAccessService: DirectAccessService;
    natsClient?: INatsClient;
    contentVerificationModel?: ContentVerificationModel;
    organizationSettingsModel: OrganizationSettingsModel;
    githubAppInstallationsModel?: GithubAppInstallationsModel;
    projectContextModel?: {
        replaceEntriesForProject(
            projectUuid: string,
            entries: ProjectContextEntry[],
        ): Promise<void>;
    };
    isProjectContextEnabled?: (args: {
        user: Pick<SessionUser, 'userUuid'> &
            Partial<Pick<SessionUser, 'organizationName'>>;
        organizationUuid: string;
    }) => Promise<boolean>;
    // Lazily resolves the EE data-app service so preview creation can duplicate
    // the upstream project's data apps. A thunk — not the instance — because
    // AppGenerateService depends on ProjectService, so eager injection would
    // create a construction cycle. Resolves undefined in core (non-EE) builds.
    getAppGenerateService?: () => AppGenerateService | undefined;
    getDataAppCustomSqlProvenance: (args: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        exploreName: string;
        previewToken: string;
    }) => Promise<{
        tableCalculations: Set<string>;
        customDimensions: Set<string>;
        additionalMetrics: Set<string>;
    }>;
    getAiAgentService?: () => AiAgentService | undefined;
    provisionPlaygroundProject?: (args: {
        user: SessionUser;
        projectService: ProjectService;
        canViewProject: (project: OrganizationProject) => boolean;
        trigger: PlaygroundProjectTrigger;
    }) => Promise<EnsurePlaygroundProjectResults>;
    /**
     * Creates the org's training project when an admin enables Learn
     * (CS-257). Wired by the service repository (core seeds what core can)
     * and overridden by EE (adds the data app, agent and research run).
     */
    provisionTrainingProject?: (args: {
        user: SessionUser;
        projectService: ProjectService;
    }) => Promise<EnableLearnResults>;
    /**
     * Seeds a fresh training copy with the Enterprise samples copies do not
     * carry (the training agent's knowledge document and the deep research
     * report's Document). Set by EE; core has none.
     */
    seedTrainingCopyEnterpriseContent?: (args: {
        organizationUuid: string;
        projectUuid: string;
        /** The copy's training space; null when the copy has none. */
        spaceUuid: string | null;
        createdByUserUuid: string | null;
    }) => Promise<void>;
};

const isValidDbtCloudWebhookSignature = (
    secret: string,
    rawBody: Buffer,
    signature: string,
): boolean => {
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    const signatureBuffer = Buffer.from(signature, 'utf8');
    if (expectedBuffer.length !== signatureBuffer.length) {
        return false;
    }
    return timingSafeEqual(expectedBuffer, signatureBuffer);
};

const WINDOW_CLAUSE_PATTERN = /\bover\s*\(/i;

type ResolvedCompileAdapter = {
    adapter: ProjectAdapter;
    stagedMergedManifest?: Buffer;
    connectionWarnings?: string[];
    failedDbtSourceUuids?: string[];
    skippedSources?: CompileJobSkippedSource[];
    exploreNaming?: PendingExploreNaming;
    compiledSources?: CompiledSourceSet;
};
/** Explore naming whose models are null until the compile reports the models it compiled. */
type PendingExploreNaming = Omit<ExploreNaming, 'models'> & {
    models: ExploreNaming['models'] | null;
};
/** What a compile that saved only the explores a change reaches reports to its job. */
export type IncrementalCompileResult = {
    indexCatalogJobUuid: string;
    errorCount: number;
    total: number;
};

type SaveCompiledExploresArgs = {
    userUuid: string;
    projectUuid: string;
    compilationSource: CompilationSource;
    jobUuid?: string | null;
    requestMethod?: string | null;
    projectConfigDefaults?: ProjectDefaults;
    cliVersion?: string | null;
    complete?: boolean;
    dbtModelNames?: string[];
    connectionWarnings?: string[];
    failedDbtSourceUuids?: string[];
    skippedSources?: CompileJobSkippedSource[];
    compiledSources?: CompiledSourceSet;
    deploy?: CompilationDeployReport;
};

const connectionCheckedExploreStreams = new WeakSet<
    AsyncIterable<Explore | ExploreError>
>();

type WriteProjectContextAfterNaming = (
    publishedExplores: readonly (Explore | ExploreError)[],
) => Promise<void>;

type PreparedExploreStream = {
    exploreStream: AsyncIterable<Explore | ExploreError>;
    lightdashProjectConfig: LightdashProjectConfig;
    projectContext: ProjectContextEntry[] | undefined;
    writeProjectContextAfterNaming?: WriteProjectContextAfterNaming;
    stagedMergedManifest?: Buffer;
    connectionWarnings?: string[];
    failedDbtSourceUuids?: string[];
    skippedSources?: CompileJobSkippedSource[];
    compiledSources?: CompiledSourceSet;
    onCompiled?: (summary: ExploreCompilationSummary) => void;
    exploreNaming?: ExploreNaming;
    multiConnection: PreparedMultiConnectionSave | null;
};

type PreparedMultiConnectionSave = MultiConnectionSave & {
    warnings: string[];
    skippedSources?: CompileJobSkippedSource[];
    compiledSources?: CompiledSourceSet;
};

type WarehouseTableFields = {
    fields: WarehouseTableSchema;
    nativeTypes: Record<string, string>;
};

/**
 * A live source explore names a vendor table no warehouse has, so SQL built
 * from it runs against whatever table of that name the warehouse holds
 */
export const assertWarehouseExplore = (
    explore: Pick<Explore, 'type' | 'label'>,
): void => {
    if (explore.type === ExploreType.API_SOURCE) {
        throw new ParameterError(
            `"${explore.label}" is a live source; its queries run on its integration, not as SQL.`,
        );
    }
};

export class ProjectService
    extends BaseService
    implements WarehouseCredentialSource
{
    protected readonly unfilteredExploreSnapshots = new WeakMap<
        Explore,
        Explore
    >();

    static CREATE_PROJECT_JOB_ENQUEUE_GRACE_MS = 15 * 60 * 1000;

    lightdashConfig: LightdashConfig;

    analytics: LightdashAnalytics;

    projectModel: ProjectModel;

    dbtSourceRefCatalogModel: DbtSourceRefCatalogModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;

    preAggregateModel: PreAggregateModel;

    onboardingModel: OnboardingModel;

    public readonly warehouseClientFactory: WarehouseClientFactory;

    public readonly isAnalyticsProjectEnabled: () => boolean;

    savedChartModel: SavedChartModel;

    jobModel: JobModel;

    emailClient: EmailClient;

    spaceModel: SpaceModel;

    documentModel: DocumentModel;

    userAttributesModel: UserAttributesModel;

    s3CacheClient: S3CacheClient;

    analyticsModel: AnalyticsModel;

    dashboardModel: DashboardModel;

    userWarehouseCredentialsModel: UserWarehouseCredentialsModel;

    warehouseAvailableTablesModel: WarehouseAvailableTablesModel;

    warehouseConnectionModel: WarehouseConnectionModel;

    warehouseConnectionIdentityModel: WarehouseConnectionIdentityModel;

    multiConnectionCompiler: MultiConnectionCompiler;
    warehouseConnectionTablesModel: WarehouseConnectionTablesModel;

    emailModel: EmailModel;

    schedulerClient: SchedulerClient;

    downloadFileModel: DownloadFileModel;

    fileStorageClient: FileStorageClient;

    groupsModel: GroupsModel;

    tagsModel: TagsModel;

    catalogModel: CatalogModel;

    contentModel: ContentModel;

    encryptionUtil: EncryptionUtil;

    userModel: UserModel;

    userOAuthGrantsModel: UserOAuthGrantsModel;

    featureFlagModel: FeatureFlagModel;
    aiAccessService: AiAccessService;

    projectParametersModel: ProjectParametersModel;

    projectCompileLogModel: ProjectCompileLogModel;

    organizationModel: OrganizationModel;

    adminNotificationService: AdminNotificationService;

    permissionsService: PermissionsService;

    spacePermissionService: SpacePermissionService;

    directAccessService: DirectAccessService;

    contentVerificationModel: ContentVerificationModel | undefined;

    organizationSettingsModel: OrganizationSettingsModel;

    githubAppInstallationsModel: GithubAppInstallationsModel | undefined;

    projectContextModel:
        | {
              replaceEntriesForProject(
                  projectUuid: string,
                  entries: ProjectContextEntry[],
              ): Promise<void>;
          }
        | undefined;

    isProjectContextEnabled:
        | ProjectServiceArguments['isProjectContextEnabled']
        | undefined;

    getAppGenerateService: (() => AppGenerateService | undefined) | undefined;

    getDataAppCustomSqlProvenance: ProjectServiceArguments['getDataAppCustomSqlProvenance'];

    getAiAgentService: (() => AiAgentService | undefined) | undefined;

    provisionPlaygroundProject: ProjectServiceArguments['provisionPlaygroundProject'];

    provisionTrainingProject: ProjectServiceArguments['provisionTrainingProject'];

    seedTrainingCopyEnterpriseContent: ProjectServiceArguments['seedTrainingCopyEnterpriseContent'];

    private readonly databricksOAuthCredentialResolver: DatabricksOAuthCredentialResolver;

    private readonly snowflakeOAuthCredentialResolver: SnowflakeOAuthCredentialResolver;

    private readonly getAgentConnectionGrantService: ProjectServiceArguments['getAgentConnectionGrantService'];

    constructor({
        getAgentConnectionGrantService,
        refreshTokenRotation,
        lightdashConfig,
        analytics,
        projectModel,
        projectDbtSourcesModel,
        dbtSourceRefCatalogModel,
        preAggregateModel,
        onboardingModel,
        savedChartModel,
        jobModel,
        emailClient,
        spaceModel,
        documentModel,
        sshKeyPairModel,
        userAttributesModel,
        s3CacheClient,
        analyticsModel,
        dashboardModel,
        userWarehouseCredentialsModel,
        warehouseAvailableTablesModel,
        warehouseConnectionModel,
        warehouseConnectionCompileModel,
        warehouseConnectionTablesModel,
        warehouseConnectionIdentityModel,
        emailModel,
        schedulerClient,
        downloadFileModel,
        fileStorageClient,
        groupsModel,
        tagsModel,
        catalogModel,
        contentModel,
        encryptionUtil,
        userModel,
        userOAuthGrantsModel,
        featureFlagModel,
        isAnalyticsProjectEnabled = () => false,
        aiAccessService,
        projectParametersModel,
        projectCompileLogModel,
        organizationModel,
        adminNotificationService,
        permissionsService,
        spacePermissionService,
        directAccessService,
        contentVerificationModel,
        organizationSettingsModel,
        githubAppInstallationsModel,
        projectContextModel,
        isProjectContextEnabled,
        getAppGenerateService,
        getDataAppCustomSqlProvenance,
        getAiAgentService,
        provisionPlaygroundProject,
        provisionTrainingProject,
        seedTrainingCopyEnterpriseContent,
    }: ProjectServiceArguments) {
        super();
        this.getAgentConnectionGrantService = getAgentConnectionGrantService;
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.projectModel = projectModel;
        this.projectDbtSourcesModel = projectDbtSourcesModel;
        this.dbtSourceRefCatalogModel = dbtSourceRefCatalogModel;
        this.preAggregateModel = preAggregateModel;
        this.onboardingModel = onboardingModel;
        this.snowflakeOAuthCredentialResolver =
            new SnowflakeOAuthCredentialResolver({
                refreshTokenRotation,
                featureFlagModel,
                projectModel,
                userWarehouseCredentialsModel,
                warehouseConnectionModel,
                userOAuthGrantsModel,
                logger: this.logger,
                attributeSharedSignInExpiry: (
                    projectUuid,
                    credentials,
                    error,
                ) =>
                    this.warehouseClientFactory.attributeSharedSignInExpiry(
                        projectUuid,
                        credentials,
                        error,
                    ),
            });
        this.databricksOAuthCredentialResolver =
            new DatabricksOAuthCredentialResolver({
                refreshTokenRotation,
                featureFlagModel,
                projectModel,
                userWarehouseCredentialsModel,
                warehouseConnectionModel,
                lightdashConfig,
                logger: this.logger,
                attributeSharedSignInExpiry: (
                    projectUuid,
                    credentials,
                    error,
                ) =>
                    this.warehouseClientFactory.attributeSharedSignInExpiry(
                        projectUuid,
                        credentials,
                        error,
                    ),
            });
        const credentialResolvers = createCredentialResolverRegistry({
            lightdashConfig,
            userOAuthGrantsModel,
            sshKeyPairModel,
            snowflakeOAuthCredentialResolver:
                this.snowflakeOAuthCredentialResolver,
            databricksOAuthCredentialResolver:
                this.databricksOAuthCredentialResolver,
        });
        this.warehouseClientFactory = new WarehouseClientFactory({
            isAnalyticsProjectEnabled,
            credentialResolvers,
            lightdashConfig,
            projectModel,
            featureFlagModel,
            aiAccessService,
            credentialSource: this,
            logger: this.logger,
        });
        this.savedChartModel = savedChartModel;
        this.jobModel = jobModel;
        this.emailClient = emailClient;
        this.spaceModel = spaceModel;
        this.documentModel = documentModel;
        this.userAttributesModel = userAttributesModel;
        this.s3CacheClient = s3CacheClient;
        this.analyticsModel = analyticsModel;
        this.dashboardModel = dashboardModel;
        this.userWarehouseCredentialsModel = userWarehouseCredentialsModel;
        this.warehouseAvailableTablesModel = warehouseAvailableTablesModel;
        this.warehouseConnectionModel = warehouseConnectionModel;
        this.warehouseConnectionIdentityModel =
            warehouseConnectionIdentityModel;
        this.multiConnectionCompiler = new MultiConnectionCompiler({
            projectModel,
            projectDbtSourcesModel,
            warehouseConnectionCompileModel,
            warehouseClientFactory: this.warehouseClientFactory,
        });
        this.warehouseConnectionTablesModel = warehouseConnectionTablesModel;
        this.emailModel = emailModel;
        this.schedulerClient = schedulerClient;
        this.downloadFileModel = downloadFileModel;
        this.fileStorageClient = fileStorageClient;
        this.groupsModel = groupsModel;
        this.tagsModel = tagsModel;
        this.catalogModel = catalogModel;
        this.contentModel = contentModel;
        this.encryptionUtil = encryptionUtil;
        this.userModel = userModel;
        this.userOAuthGrantsModel = userOAuthGrantsModel;
        this.featureFlagModel = featureFlagModel;
        this.isAnalyticsProjectEnabled = isAnalyticsProjectEnabled;
        this.aiAccessService = aiAccessService;
        this.projectParametersModel = projectParametersModel;
        this.projectCompileLogModel = projectCompileLogModel;
        this.organizationModel = organizationModel;
        this.adminNotificationService = adminNotificationService;
        this.permissionsService = permissionsService;
        this.spacePermissionService = spacePermissionService;
        this.directAccessService = directAccessService;
        this.contentVerificationModel = contentVerificationModel;
        this.organizationSettingsModel = organizationSettingsModel;
        this.githubAppInstallationsModel = githubAppInstallationsModel;
        this.projectContextModel = projectContextModel;
        this.isProjectContextEnabled = isProjectContextEnabled;
        this.getAppGenerateService = getAppGenerateService;
        this.getDataAppCustomSqlProvenance = getDataAppCustomSqlProvenance;
        this.getAiAgentService = getAiAgentService;
        this.provisionPlaygroundProject = provisionPlaygroundProject;
        this.provisionTrainingProject = provisionTrainingProject;
        this.seedTrainingCopyEnterpriseContent =
            seedTrainingCopyEnterpriseContent;
    }

    /**
     * Enable Learn for the user's organization (CS-257): create the training
     * project, seeded, with the caller as its assigned admin. Idempotent.
     * Org admins only.
     */
    /** Run by the scheduler; moves sample-data projects to this server's playground bundle. */
    async reconcilePlaygroundBundles(): Promise<ReconcilePlaygroundBundlesResult> {
        return reconcilePlaygroundBundles({ projectModel: this.projectModel });
    }

    async enableLearn(user: SessionUser): Promise<EnableLearnResults> {
        await this.assertCanViewLearn(user);
        if (!this.provisionTrainingProject) {
            throw new NotFoundError('Learn is not available');
        }
        const { organizationUuid } = user;
        if (!organizationUuid) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Organization', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError(
                'Only an organization admin can enable Learn',
            );
        }
        const result = await this.provisionTrainingProject({
            user,
            projectService: this,
        });
        // The admin's cached abilities predate the project; other users'
        // entries expire on their own (per-pod TTL).
        this.userModel.invalidateSessionUserCache(user.userUuid);
        return result;
    }

    async ensureAnalyticsProject(user: SessionUser): Promise<{
        projectUuid: string;
        url: string;
        created: boolean;
    }> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const { organizationUuid } = user;
        await this.assertAnalyticsProjectAdministration(user);
        // Fail before creating a project if the signed file reads cannot authenticate.
        const analyticsClient = await createAnalyticsClient(
            organizationUuid,
            this.isAnalyticsProjectEnabled,
            { allowEmpty: true },
        );
        await analyticsClient.test();
        // Both models are backend-owned. Compilation itself needs no warehouse IO.
        const explores = createAnalyticsExplores();
        return this.projectModel.runInAnalyticsProvisioningLock(
            organizationUuid,
            async () => {
                const existing = (
                    await this.projectModel.getAllByOrganizationUuid(
                        organizationUuid,
                    )
                ).find((project) => project.provisioningSource === 'analytics');
                const projectUuid =
                    existing?.projectUuid ??
                    (
                        await this.createWithoutCompile(
                            user,
                            {
                                name: 'Lightdash analytics',
                                type: ProjectType.DEFAULT,
                                dbtConnection: { type: DbtProjectType.NONE },
                                dbtVersion: DefaultSupportedDbtVersion,
                                warehouseConnection: {
                                    type: WarehouseTypes.DUCKDB,
                                    connectionType:
                                        DuckdbConnectionType.ANALYTICS,
                                    database: 'memory',
                                    schema: 'main',
                                },
                            },
                            RequestMethod.BACKEND,
                            { source: 'analytics' },
                        )
                    ).project.projectUuid;
                // Also repairs a previous attempt that created the project but
                // failed while saving models; never delete existing content.
                await this.projectModel.saveExploresToCache(
                    projectUuid,
                    explores,
                    true,
                );
                this.userModel.invalidateSessionUserCache(user.userUuid);
                const project = await this.projectModel.getSummary(projectUuid);
                if (!existing) {
                    try {
                        await this.schedulerClient.scheduleInitialUsageProcessing(
                            {
                                organizationUuid,
                                projectUuid,
                                userUuid: user.userUuid,
                            },
                        );
                    } catch {
                        // Persistence succeeded; the nightly job remains the fallback.
                        this.logger.error(
                            'Failed to enqueue initial usage processing',
                            { organizationUuid, projectUuid },
                        );
                    }
                }
                return {
                    projectUuid,
                    url: `/projects/${project.slug ?? projectUuid}/tables`,
                    created: !existing,
                };
            },
        );
    }

    async ensurePlaygroundProject(
        user: SessionUser,
        trigger: PlaygroundProjectTrigger = 'invite_expert',
    ): Promise<EnsurePlaygroundProjectResults> {
        if (!this.provisionPlaygroundProject) {
            throw new NotFoundError('Playground projects are not available');
        }
        const { organizationUuid } = user;
        if (!organizationUuid) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('Project', {
                    organizationUuid,
                    type: ProjectType.DEFAULT,
                }),
            )
        ) {
            throw new ForbiddenError(
                "You don't have permission to create projects in this organization. Please contact your organization admin.",
                {
                    requiredPermission: 'create:project',
                    projectType: ProjectType.DEFAULT,
                    organizationUuid,
                },
            );
        }
        return this.provisionPlaygroundProject({
            user,
            projectService: this,
            canViewProject: (project) =>
                auditedAbility.can(
                    'view',
                    subject('Project', {
                        organizationUuid,
                        projectUuid: project.projectUuid,
                        type: project.type,
                        upstreamProjectUuid:
                            project.upstreamProjectUuid ?? undefined,
                        createdByUserUuid: project.createdByUserUuid,
                    }),
                ),
            trigger,
        });
    }

    protected async trackFirstQuery(account: Account): Promise<void> {
        assertIsAccountWithOrg(account);
        const { organizationUuid } = account.organization;
        // Analytics only: never fail the query
        try {
            await trackFirstQuery({
                account,
                organizationUuid,
                onboardingModel: this.onboardingModel,
                analytics: this.analytics,
            });
        } catch (error) {
            this.logger.warn(
                `Failed to track first query for organization ${organizationUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    private async provisionDefaultAiAgent(
        user: SessionUser,
        projectUuid: string,
        projectType: ProjectType,
        provisioningSource?: InternalProvisioningSource,
    ): Promise<void> {
        if (projectType === ProjectType.PREVIEW) {
            return;
        }
        // The training project's agent comes with its seeded content (the
        // walkthroughs name it); a second, default agent would make Ask AI
        // land on either.
        if (
            provisioningSource === 'training' ||
            provisioningSource === 'analytics'
        ) {
            return;
        }

        const { organizationUuid } = user;
        if (!organizationUuid) {
            return;
        }

        try {
            // Playgrounds are provisioned alongside a user's own project, so
            // they never pass the first-project check but still need an agent
            if (provisioningSource === undefined) {
                const projects =
                    await this.projectModel.getAllByOrganizationUuid(
                        organizationUuid,
                    );
                const nonPreviewProjects = projects.filter(
                    (project) => project.type !== ProjectType.PREVIEW,
                );
                if (
                    nonPreviewProjects.length !== 1 ||
                    nonPreviewProjects[0].projectUuid !== projectUuid
                ) {
                    return;
                }
            }

            await this.getAiAgentService?.()?.provisionDefaultAgent(
                user,
                projectUuid,
            );
        } catch (error) {
            const errorMessage =
                error instanceof Error ? error.message : String(error);
            this.analytics.track({
                event: 'ai_agent.provisioning_failed',
                userId: user.userUuid,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    error: errorMessage,
                },
            });
            this.logger.warn(
                `Failed to provision default AI agent for project ${projectUuid}: ${errorMessage}`,
            );
        }
    }

    // Lets SQL Runner and agent suggestions read the table list without a live warehouse call
    private async scheduleWarehouseTablesCacheWarmUp(
        user: SessionUser,
        projectUuid: string,
        projectType: ProjectType,
        provisioningSource: InternalProvisioningSource | undefined,
    ): Promise<void> {
        const { organizationUuid } = user;
        if (
            !organizationUuid ||
            projectType === ProjectType.PREVIEW ||
            provisioningSource !== undefined
        ) {
            return;
        }
        try {
            await this.schedulerClient.warmWarehouseTablesCache({
                organizationUuid,
                projectUuid,
                userUuid: user.userUuid,
            });
        } catch (error) {
            this.logger.warn(
                `Failed to schedule warehouse tables cache warm-up for project ${projectUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    private async runPostProjectCreationProvisioning(
        user: SessionUser,
        projectUuid: string,
        projectType: ProjectType,
        provisioningSource?: InternalProvisioningSource,
    ): Promise<void> {
        if (provisioningSource === 'analytics') return;
        await this.provisionDefaultAiAgent(
            user,
            projectUuid,
            projectType,
            provisioningSource,
        );
        await this.scheduleWarehouseTablesCacheWarmUp(
            user,
            projectUuid,
            projectType,
            provisioningSource,
        );
    }

    private static countConvertTimezoneOptOutFilters(
        explore: Explore,
        metricQuery: MetricQuery,
    ): number {
        const rules = metricQuery.filters.dimensions
            ? flattenFilterGroup(metricQuery.filters.dimensions).filter(
                  (rule) => !rule.disabled,
              )
            : [];
        if (rules.length === 0) return 0;
        const dimensions = getDimensionMapFromTables(explore.tables);
        return rules.filter((rule) => {
            const dimension = dimensions[rule.target.fieldId];
            if (!dimension) return false;
            const baseName = dimension.timeIntervalBaseDimensionName;
            return Boolean(
                dimension.skipTimezoneConversion ||
                (baseName &&
                    explore.tables[dimension.table]?.dimensions[baseName]
                        ?.skipTimezoneConversion),
            );
        }).length;
    }

    static getMetricQueryExecutionProperties({
        metricQuery,
        dateZoom,
        chartUuid,
        queryTags,
        explore,
        parameters,
    }: {
        metricQuery: MetricQuery;
        dateZoom: DateZoom | undefined;
        chartUuid: string | undefined;
        queryTags: Omit<RunQueryTags, 'query_context'>;
        explore: Explore;
        parameters: ParametersValuesMap | undefined;
    }): MetricQueryExecutionProperties {
        const queriedMetrics = getMetrics(explore).filter((metric) =>
            metricQuery.metrics.includes(getItemId(metric)),
        );
        return {
            exploreName: explore.name,
            dashboardId: queryTags.dashboard_uuid ?? null,
            dimensionsCount: metricQuery.dimensions.length,
            metricsCount: metricQuery.metrics.length,
            filtersCount: countTotalFilterRules(metricQuery.filters),
            convertTimezoneOptOutFiltersCount:
                ProjectService.countConvertTimezoneOptOutFilters(
                    explore,
                    metricQuery,
                ),
            sortsCount: metricQuery.sorts.length,
            tableCalculationsCount: metricQuery.tableCalculations.length,
            tableCalculationsPercentFormatCount:
                metricQuery.tableCalculations.filter(
                    (tableCalculation) =>
                        tableCalculation.format?.type ===
                        CustomFormatType.PERCENT,
                ).length,
            tableCalculationsCurrencyFormatCount:
                metricQuery.tableCalculations.filter(
                    (tableCalculation) =>
                        tableCalculation.format?.type ===
                        CustomFormatType.CURRENCY,
                ).length,
            tableCalculationsNumberFormatCount:
                metricQuery.tableCalculations.filter(
                    (tableCalculation) =>
                        tableCalculation.format?.type ===
                        CustomFormatType.NUMBER,
                ).length,
            tableCalculationCustomFormatCount:
                metricQuery.tableCalculations.filter(
                    (tableCalculation) =>
                        tableCalculation.format?.type ===
                        CustomFormatType.CUSTOM,
                ).length,
            additionalMetricsCount: (
                metricQuery.additionalMetrics || []
            ).filter((metric) =>
                metricQuery.metrics.includes(getItemId(metric)),
            ).length,
            additionalMetricsFilterCount: (
                metricQuery.additionalMetrics || []
            ).filter(
                (metric) =>
                    metricQuery.metrics.includes(getItemId(metric)) &&
                    metric.filters &&
                    metric.filters.length > 0,
            ).length,
            additionalMetricsPercentFormatCount: (
                metricQuery.additionalMetrics || []
            ).filter(
                (metric) =>
                    metricQuery.metrics.includes(getItemId(metric)) &&
                    metric.formatOptions &&
                    metric.formatOptions.type === CustomFormatType.PERCENT,
            ).length,
            additionalMetricsCurrencyFormatCount: (
                metricQuery.additionalMetrics || []
            ).filter(
                (metric) =>
                    metricQuery.metrics.includes(getItemId(metric)) &&
                    metric.formatOptions &&
                    metric.formatOptions.type === CustomFormatType.CURRENCY,
            ).length,
            additionalMetricsNumberFormatCount: (
                metricQuery.additionalMetrics || []
            ).filter(
                (metric) =>
                    metricQuery.metrics.includes(getItemId(metric)) &&
                    metric.formatOptions &&
                    metric.formatOptions.type === CustomFormatType.NUMBER,
            ).length,
            additionalMetricsCustomFormatCount: (
                metricQuery.additionalMetrics || []
            ).filter(
                (metric) =>
                    metricQuery.metrics.includes(getItemId(metric)) &&
                    metric.formatOptions &&
                    metric.formatOptions.type === CustomFormatType.CUSTOM,
            ).length,
            periodOverPeriodMetricsCount: (
                metricQuery.additionalMetrics || []
            ).filter(
                (metric) =>
                    metricQuery.metrics.includes(getItemId(metric)) &&
                    isPeriodOverPeriodAdditionalMetric(metric),
            ).length,
            ...countCustomDimensionsInMetricQuery(metricQuery),
            dateZoomGranularity: dateZoom?.granularity || null,
            timezone: metricQuery.timezone,
            chartId: chartUuid,
            ...(explore.type === ExploreType.VIRTUAL
                ? { virtualViewId: explore.name }
                : {}),
            metricOverridesCount: Object.keys(
                metricQuery.metricOverrides || {},
            ).filter((metricOverrideKey) =>
                metricQuery.metrics.includes(metricOverrideKey),
            ).length,
            limit: metricQuery.limit,
            parametersCount: Object.keys(parameters || {}).length,
            semiAdditiveMetricsCount: queriedMetrics.filter(
                ({ semiAdditive }) => semiAdditive !== undefined,
            ).length,
            levelOfDetailMetricsCount: queriedMetrics.filter(
                ({ levelOfDetail }) => levelOfDetail !== undefined,
            ).length,
        };
    }

    private async validateProjectCreationPermissions(
        user: SessionUser,
        data: Pick<CreateProject, 'type' | 'upstreamProjectUuid'>,
        internalProvisioning?: InternalProvisioning,
    ) {
        if (!data.type) {
            throw new ParameterError('Project type must be provided');
        }

        if (data.type === ProjectType.DEFAULT && data.upstreamProjectUuid) {
            throw new ParameterError(
                'upstreamProjectUuid must not be provided for default projects',
            );
        }

        const auditedAbility = this.createAuditedAbility(user);

        switch (data.type) {
            case ProjectType.DEFAULT:
                // checks if user has permission to create project on an organization level
                if (
                    auditedAbility.can(
                        'create',
                        subject('Project', {
                            organizationUuid: user.organizationUuid!,
                            type: ProjectType.DEFAULT,
                        }),
                    )
                ) {
                    return true;
                }

                throw new ForbiddenError(
                    `You don't have permission to create projects in this organization. Please contact your organization admin.`,
                    {
                        requiredPermission: 'create:project',
                        projectType: ProjectType.DEFAULT,
                        organizationUuid: user.organizationUuid,
                    },
                );

            case ProjectType.TRAINING:
                // Only reachable from internal provisioning; see
                // assertTrainingTypeIsInternal at both creation entry points.
                return true;

            case ProjectType.PREVIEW: {
                let upstreamProject: Awaited<
                    ReturnType<ProjectModel['get']>
                > | null = null;

                if (data.upstreamProjectUuid) {
                    upstreamProject = await this.projectModel.get(
                        data.upstreamProjectUuid,
                    );
                    if (
                        auditedAbility.cannot(
                            'view',
                            subject('Project', {
                                organizationUuid:
                                    upstreamProject.organizationUuid,
                                projectUuid: upstreamProject.projectUuid,
                            }),
                        )
                    ) {
                        throw new ForbiddenError(
                            `You don't have permission to access the upstream project "${upstreamProject.name}". You need view access to create a preview from this project.`,
                            {
                                requiredPermission: 'view:project',
                                upstreamProjectUuid:
                                    upstreamProject.projectUuid,
                                upstreamProjectName: upstreamProject.name,
                            },
                        );
                    }
                    if (upstreamProject.provisioningSource === 'analytics') {
                        throw new ForbiddenError(
                            'Cannot create a preview from a managed analytics project',
                        );
                    }
                    if (upstreamProject.type === ProjectType.PREVIEW) {
                        throw new ForbiddenError(
                            'Cannot create a preview project from a preview project',
                        );
                    }
                    // A learner's own copy of the training project for a
                    // walkthrough: provisioned internally, so the trainee
                    // needs no preview-creation scope. See createTrainingPreview.
                    if (
                        internalProvisioning?.source === 'training' &&
                        upstreamProject.type === ProjectType.TRAINING
                    ) {
                        return true;
                    }
                    // Any other preview of the training project would look
                    // like a training copy without being one.
                    if (upstreamProject.type === ProjectType.TRAINING) {
                        throw new ForbiddenError(
                            'Previews of the training project are made by starting a walkthrough',
                        );
                    }
                    if (
                        // checks if user has permission to create project from an upstream project on a project level
                        auditedAbility.can(
                            'create',
                            subject('Project', {
                                organizationUuid:
                                    upstreamProject.organizationUuid,
                                upstreamProjectUuid:
                                    upstreamProject.projectUuid,
                                type: ProjectType.PREVIEW,
                                metadata: {
                                    upstreamProjectUuid:
                                        upstreamProject.projectUuid,
                                    upstreamProjectName: upstreamProject.name,
                                },
                            }),
                        )
                    ) {
                        return true;
                    }
                }

                if (
                    // checks if user has permission to create project on an organization level
                    auditedAbility.can(
                        'create',
                        subject('Project', {
                            organizationUuid: user.organizationUuid!,
                            type: ProjectType.PREVIEW,
                        }),
                    )
                ) {
                    return true;
                }

                const errorMessage = upstreamProject
                    ? `You don't have permission to create preview projects from "${upstreamProject.name}". Contact your admin to request access.`
                    : `You don't have permission to create preview projects in this organization. Contact your admin to request access.`;

                throw new ForbiddenError(errorMessage, {
                    requiredPermission: 'create:preview_project',
                    projectType: ProjectType.PREVIEW,
                    organizationUuid: user.organizationUuid,
                    ...(upstreamProject && {
                        upstreamProjectUuid: upstreamProject.projectUuid,
                        upstreamProjectName: upstreamProject.name,
                    }),
                });
            }

            default:
                return assertUnreachable(
                    data.type,
                    `Unknown project type: ${data.type}`,
                );
        }
    }

    /** Single interface for getting user attributes for session and embedded users */
    async getUserAttributes({
        account,
        user,
    }:
        | {
              account: Account;
              user?: never;
          }
        | {
              user: SessionUser;
              account?: never;
          }): Promise<UserAccessControls> {
        // Embedded JWT users may come with an email, but they aren't customers
        // within Lightdash that have verified their email.
        if (account?.isJwtUser()) {
            assertEmbeddedAuth(account);
            if (account.access.controls) {
                return account.access.controls;
            }
        }

        if (!user && !account) {
            throw new ForbiddenError('User or account must be provided');
        }

        const userId = user ? user.userUuid : account.user.id;
        const organizationUuid = user
            ? user.organizationUuid
            : account.organization.organizationUuid;
        const email = user ? user.email : account.user.email;
        const isServiceAccountPrincipal =
            account?.isServiceAccount() || !!user?.serviceAccount;

        // Service-account principals have no email row, so they have no
        // intrinsic email attributes to attach.
        if (isServiceAccountPrincipal || !email) {
            const userAttributes =
                await this.userAttributesModel.getAttributeValuesForOrgMember({
                    organizationUuid: organizationUuid || '',
                    userUuid: userId || '',
                });
            return { userAttributes, intrinsicUserAttributes: {} };
        }

        // Run attribute queries and email status in parallel (independent)
        const [userAttributes, emailStatus] = await Promise.all([
            this.userAttributesModel.getAttributeValuesForOrgMember({
                organizationUuid: organizationUuid || '',
                userUuid: userId || '',
            }),
            this.emailModel.getPrimaryEmailStatus(userId),
        ]);
        const intrinsicUserAttributes = emailStatus.isVerified
            ? getIntrinsicUserAttributes({ email })
            : {};

        return { userAttributes, intrinsicUserAttributes };
    }

    /*
    This method is used to refresh the credentials for the warehouse client
    This runs on every request to the warehouse, to refresh the token if needed when an accessToken is requested
    Bigquery uses the refresh token directly on the warehouse connection, so there is no need to refresh it

    */
    private async refreshCredentialsAndPersistRotation<
        T extends CreateWarehouseCredentials,
    >(
        args: T,
        userUuid: string,
        source: RefreshTokenRotationSource,
    ): Promise<T> {
        if (
            (args.type === WarehouseTypes.SNOWFLAKE &&
                args.authenticationType === SnowflakeAuthenticationType.SSO) ||
            (args.type === WarehouseTypes.DATABRICKS &&
                (args.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_U2M ||
                    args.authenticationType ===
                        DatabricksAuthenticationType.OAUTH_M2M))
        ) {
            const selectionSource =
                ProjectService.getCredentialSelectionSource(source);
            let projectUuid: string | null = null;
            if (source.kind === 'project') projectUuid = source.projectUuid;
            if (source.kind === 'warehouseConnection')
                projectUuid = source.project.projectUuid;
            const selection = {
                connection: args,
                stored: args,
                ...selectionSource,
                context: {
                    organizationUuid: null,
                    actor: {
                        surface: ConnectionSurface.APP,
                        person: {
                            userUuid,
                            isRegisteredUser: true,
                            isServiceAccount: false,
                        },
                        aiClient: null,
                    },
                    purpose: 'query',
                    queryContext: null,
                    aiAccess: 'enforce',
                },
                projectUuid,
                warehouseConnectionUuid:
                    source.kind === 'warehouseConnection'
                        ? source.warehouseConnectionUuid
                        : null,
                credentialKind: WarehouseCredentialKind.SHARED,
                aiPlan: null,
            } satisfies CredentialSelection<CreateWarehouseCredentials>;
            const resolved =
                args.type === WarehouseTypes.SNOWFLAKE
                    ? await this.snowflakeOAuthCredentialResolver.resolve({
                          ...selection,
                          connection: args,
                          stored: args,
                      })
                    : await this.databricksOAuthCredentialResolver.resolve({
                          ...selection,
                          connection: args,
                          stored: args,
                      });
            return { ...args, ...resolved.clientCredentials };
        }

        return args;
    }

    private static getRotationSourceUuid(
        source: RefreshTokenRotationSource,
    ): string {
        switch (source.kind) {
            case 'project':
                return source.projectUuid;
            case 'user':
                return source.userWarehouseCredentialsUuid;
            case 'warehouseConnection':
                return source.warehouseConnectionUuid;
            default:
                return assertUnreachable(source, 'Unknown source kind');
        }
    }

    protected checkGoogleRefreshToken: CheckGoogleRefreshToken = (keyfile) =>
        checkGoogleRefreshTokenCached(
            keyfile,
            this.lightdashConfig.auth.google,
        );

    protected recheckGoogleRefreshToken: CheckGoogleRefreshToken = (keyfile) =>
        recheckGoogleRefreshToken(keyfile, this.lightdashConfig.auth.google);

    private async getSsoPushToPreviews({
        savedProject,
        updatedProject,
    }: {
        savedProject: Pick<
            Project,
            'projectUuid' | 'organizationUuid' | 'type'
        >;
        updatedProject: UpdateProject;
    }): Promise<PushToPreview | null> {
        if (
            savedProject.type === ProjectType.PREVIEW ||
            !getBigquerySsoCredentials(updatedProject.warehouseConnection)
        ) {
            return null;
        }
        return ({ previewCredentials, previousUpstreamCredentials }) =>
            getPushedPreviewCredentials({
                previewCredentials,
                previousUpstreamCredentials,
                nextUpstreamCredentials: updatedProject.warehouseConnection,
            });
    }

    private async updateAndPushSsoCredentialsToPreviews({
        projectUuid,
        savedProject,
        updatedProject,
        actorUserUuid,
    }: {
        projectUuid: string;
        savedProject: Pick<
            Project,
            'projectUuid' | 'organizationUuid' | 'type'
        >;
        updatedProject: UpdateProject;
        actorUserUuid: string | null;
    }): Promise<void> {
        const pushToPreview = await this.getSsoPushToPreviews({
            savedProject,
            updatedProject,
        });
        if (!pushToPreview) {
            await this.projectModel.update(
                projectUuid,
                updatedProject,
                actorUserUuid,
            );
            return;
        }
        const push = await this.projectModel.updateAndPushToPreviews(
            projectUuid,
            updatedProject,
            pushToPreview,
            actorUserUuid,
        );
        switch (push.kind) {
            case 'skipped':
                return;
            case 'pushed':
                if (push.previewProjectUuids.length > 0) {
                    this.logger.info('Pushed SSO credentials to previews', {
                        projectUuid,
                        previewProjectUuids: push.previewProjectUuids,
                    });
                }
                return;
            case 'failed':
                this.logger.error(
                    'Failed to push SSO credentials to previews',
                    {
                        projectUuid,
                        error: getErrorMessage(push.error),
                    },
                );
                return;
            default:
                assertUnreachable(push, 'Unknown preview credentials push');
        }
    }

    private async getPreviewCredentialMergeOptions(
        organizationUuid: string,
    ): Promise<{ inheritAcrossSnowflakeWarehouses: boolean }> {
        const { enabled } = await this.featureFlagModel.get({
            user: { organizationUuid },
            featureFlagId: FeatureFlags.PreviewInheritsAcrossWarehouses,
        });
        return { inheritAcrossSnowflakeWarehouses: enabled };
    }

    private async recordPreviewCredentialOwnership({
        previewProjectUuid,
        upstreamProjectUuid,
        previewCredentials,
    }: {
        previewProjectUuid: string;
        upstreamProjectUuid: string;
        /** Defaults to the preview's stored credentials. */
        previewCredentials?: CreateWarehouseCredentials;
    }): Promise<void> {
        try {
            const previewOwnsCredentials = getPreviewOwnsBigquerySsoCredentials(
                {
                    previewCredentials:
                        previewCredentials ??
                        (await this.projectModel.getWarehouseCredentialsForBinding(
                            previewProjectUuid,
                            { kind: 'original' },
                        )),
                    upstreamCredentials:
                        await this.projectModel.getWarehouseCredentialsForBinding(
                            upstreamProjectUuid,
                            { kind: 'original' },
                        ),
                },
            );
            if (previewOwnsCredentials === null) return;
            await this.projectModel.setPreviewOwnsCredentials(
                previewProjectUuid,
                previewOwnsCredentials,
            );
        } catch (error) {
            this.logger.error('Failed to record preview credential ownership', {
                projectUuid: previewProjectUuid,
                upstreamProjectUuid,
                error: getErrorMessage(error),
            });
        }
    }

    protected async repairStalePreviewSsoCredentials(
        projectUuid: string,
        credentials: CreateWarehouseCredentials,
        checkRefreshToken: CheckGoogleRefreshToken = this.checkGoogleRefreshToken,
    ): Promise<CreateWarehouseCredentials> {
        if (!getBigquerySsoCredentials(credentials)) return credentials;
        const preview = await this.projectModel.getSummary(projectUuid);
        if (
            preview.type !== ProjectType.PREVIEW ||
            !preview.upstreamProjectUuid ||
            (await this.projectModel.getPreviewOwnsCredentials(projectUuid))
        ) {
            return credentials;
        }
        const { upstreamProjectUuid } = preview;
        let upstreamCredentials: CreateWarehouseCredentials;
        try {
            upstreamCredentials =
                await this.projectModel.getWarehouseCredentialsForBinding(
                    upstreamProjectUuid,
                    { kind: 'original' },
                );
        } catch (error) {
            this.logger.warn(
                'Could not load upstream credentials for a preview',
                {
                    projectUuid,
                    upstreamProjectUuid,
                    error: getErrorMessage(error),
                },
            );
            return credentials;
        }
        const repair = await repairStalePreviewBigquerySso({
            previewCredentials: credentials,
            upstreamCredentials,
            checkRefreshToken,
        });
        switch (repair.kind) {
            case 'unchanged':
                return credentials;
            case 'expired': {
                const upstream =
                    await this.projectModel.getSummary(upstreamProjectUuid);
                throw new PreviewWarehouseSignInExpiredError({
                    upstreamProjectUuid,
                    upstreamProjectName: upstream.name,
                });
            }
            case 'repaired': {
                const swapped =
                    await this.projectModel.updateWarehouseCredentialsIf(
                        projectUuid,
                        (stored) =>
                            getBigquerySsoCredentials(stored)?.refreshToken ===
                            repair.staleRefreshToken
                                ? {
                                      ...stored,
                                      keyfileContents:
                                          repair.credentials.keyfileContents,
                                  }
                                : null,
                        'token_sync',
                    );
                if (!swapped) {
                    return this.projectModel.getWarehouseCredentialsForBinding(
                        projectUuid,
                        { kind: 'original' },
                    );
                }
                this.logger.info(
                    'Repaired a stale preview SSO credential from its upstream project',
                    { projectUuid, upstreamProjectUuid },
                );
                return copyWarehouseCredentialVersions(
                    repair.credentials,
                    credentials,
                );
            }
            default:
                return assertUnreachable(repair, 'Unknown preview repair');
        }
    }

    protected async repairPreviewSsoCredentialsAfterRejection({
        projectUuid,
        rejectedCredentials,
    }: {
        projectUuid: string;
        rejectedCredentials: CreateWarehouseCredentials;
    }): Promise<boolean> {
        const rejectedRefreshToken =
            getBigquerySsoCredentials(rejectedCredentials)?.refreshToken;
        if (!rejectedRefreshToken) {
            return false;
        }
        const storedCredentials =
            await this.projectModel.getWarehouseCredentialsForBinding(
                projectUuid,
                {
                    kind: 'original',
                },
            );
        const repairedCredentials = await this.repairStalePreviewSsoCredentials(
            projectUuid,
            storedCredentials,
            this.recheckGoogleRefreshToken,
        );
        const repairedRefreshToken =
            getBigquerySsoCredentials(repairedCredentials)?.refreshToken;
        return (
            repairedRefreshToken !== undefined &&
            repairedRefreshToken !== rejectedRefreshToken
        );
    }

    private async findUserCredentialsForExtraConnection({
        projectUuid,
        warehouseConnectionUuid,
        userUuid,
        warehouseType,
        requireUserCredentials,
        policy,
    }: {
        projectUuid: string;
        warehouseConnectionUuid: string;
        userUuid: string;
        warehouseType: WarehouseTypes;
        requireUserCredentials: boolean;
        policy: PersonalCredentialPersistencePolicy;
    }): Promise<UserWarehouseCredentialsWithSecrets | undefined> {
        const lookup = {
            userUuid,
            projectUuid,
            warehouseConnectionUuid,
            warehouseType,
        };
        let userWarehouseCredentialsUuid =
            await this.warehouseConnectionModel.findPreferredUserCredentialsUuid(
                lookup,
                policy,
            );
        if (userWarehouseCredentialsUuid === null && requireUserCredentials) {
            userWarehouseCredentialsUuid =
                await this.warehouseConnectionModel.findSoleUnclaimedUserCredentialsUuid(
                    lookup,
                );
            if (userWarehouseCredentialsUuid !== null) {
                await this.warehouseConnectionModel.upsertUserCredentialsPreference(
                    {
                        userUuid,
                        warehouseConnectionUuid,
                        userWarehouseCredentialsUuid,
                    },
                );
            }
        }
        if (userWarehouseCredentialsUuid === null) {
            return undefined;
        }
        const userWarehouseCredentials =
            await this.userWarehouseCredentialsModel.getByUuidWithSecrets(
                userWarehouseCredentialsUuid,
                undefined,
                policy,
            );
        if (policy.strictPersonalOverlay) return userWarehouseCredentials;
        const validationError =
            UserWarehouseCredentialsModel.getQueryTimeValidationError(
                userWarehouseCredentials.credentials,
            );
        if (validationError) {
            throw validationError;
        }
        return userWarehouseCredentials;
    }

    async getWarehouseSqlBuilderSettings(
        projectUuid: string,
        binding: ConnectionBinding,
    ): Promise<WarehouseSqlBuilderSettings> {
        const target = await this.projectModel.resolveWarehouseCredentialRead(
            projectUuid,
            binding,
        );
        if (target.kind === 'original') {
            return toWarehouseSqlBuilderSettings(
                await this.projectModel.getWarehouseCredentialsForBinding(
                    projectUuid,
                    binding,
                ),
            );
        }
        return toWarehouseSqlBuilderSettings(
            await this.warehouseConnectionModel.getCredentials(
                await this.warehouseConnectionModel.getProject(projectUuid),
                target.warehouseConnectionUuid,
            ),
        );
    }

    protected async getExtraConnectionWarehouseCredentials({
        projectUuid,
        warehouseConnectionUuid,
        userId,
        isRegisteredUser,
        context,
        querySurface,
        isServiceAccount = false,
        serviceAccountUuid,
        oauthClientId,
        purpose = 'query',
    }: {
        projectUuid: string;
        warehouseConnectionUuid: string;
        userId: string;
        isRegisteredUser: boolean;
        context?: QueryExecutionContext;
        querySurface?: QuerySurface;
        isServiceAccount?: boolean;
        serviceAccountUuid?: string | null;
        oauthClientId?: string | null;
        purpose?: 'query' | 'compile';
    }): Promise<ResolvedWarehouseCredentials> {
        const base = await this.loadExtraConnectionCredentialBase({
            projectUuid,
            userId,
            isRegisteredUser,
            isServiceAccount,
            context,
            warehouseConnectionUuid,
            purpose,
        });
        return this.resolveLegacyWarehouseCredentials(base, {
            serviceAccountUuid,
            oauthClientId,
            userId,
            isRegisteredUser,
            isServiceAccount,
            context,
            querySurface,
            purpose,
        });
    }

    private async loadExtraConnectionCredentialBase({
        projectUuid,
        warehouseConnectionUuid,
        userId,
        isRegisteredUser,
        context,
        isServiceAccount = false,
        purpose = 'query',
    }: {
        projectUuid: string;
        warehouseConnectionUuid: string;
        userId: string;
        isRegisteredUser: boolean;
        context?: QueryExecutionContext;
        isServiceAccount?: boolean;
        purpose?: 'query' | 'compile';
    }): Promise<WarehouseCredentialBase> {
        const project =
            await this.warehouseConnectionModel.getProject(projectUuid);
        const source =
            await this.warehouseConnectionModel.getExtraCredentialSource(
                project,
                warehouseConnectionUuid,
            );
        const originalCredentials =
            await this.projectModel.getWarehouseCredentialsForProject(
                projectUuid,
            );
        if (
            source.credentials.type === WarehouseTypes.DUCKDB &&
            source.credentials.connectionType === DuckdbConnectionType.ANALYTICS
        ) {
            throw new ForbiddenError(
                'Local analytics cannot run on an extra warehouse connection',
            );
        }
        const credentials = copyWarehouseCredentialVersions(
            {
                ...source.credentials,
                requireUserCredentials:
                    getExtraConnectionRequireUserCredentials(
                        originalCredentials,
                        source,
                    ),
            } as CreateWarehouseCredentials,
            source.credentials,
        );

        return {
            kind: 'extra',
            projectUuid,
            credentials,
            organizationUuid: project.organizationUuid,
            warehouseConnectionUuid,
            connectionRoute: null,
            project,
        };
    }

    private static getCredentialSelectionSource(
        source: RefreshTokenRotationSource,
    ): CredentialSelectionSource {
        return source.kind === 'user'
            ? {
                  owner: {
                      kind: 'user',
                      uuid: source.userWarehouseCredentialsUuid,
                      purpose: UserWarehouseCredentialPurpose.DEFAULT,
                  },
                  refreshSource: source.refreshSource,
              }
            : {
                  owner: {
                      kind: source.kind,
                      uuid: ProjectService.getRotationSourceUuid(source),
                  },
              };
    }

    private async materializeSelectedCredentials(
        base: WarehouseCredentialBase,
        context: WarehouseCredentialResolutionContext,
        credentials: CreateWarehouseCredentials,
        userUuid: string,
        source: RefreshTokenRotationSource,
    ): Promise<CreateWarehouseCredentials> {
        const selectionSource =
            ProjectService.getCredentialSelectionSource(source);
        const materialized =
            await this.warehouseClientFactory.materializeCredentials(
                credentials,
                context,
                base.projectUuid,
                base.warehouseConnectionUuid,
                selectionSource,
                null,
                () =>
                    this.refreshCredentialsAndPersistRotation(
                        credentials,
                        userUuid,
                        source,
                    ),
            );
        return copyWarehouseCredentialVersions(materialized, credentials);
    }

    private async finishExtraConnectionCredentials(
        base: Extract<WarehouseCredentialBase, { kind: 'extra' }>,
        context: WarehouseCredentialResolutionContext,
    ): Promise<ResolvedWarehouseCredentials> {
        const { person } = context.actor;
        if (person === null)
            throw new ForbiddenError(
                'Warehouse credentials require a connection person',
            );
        const { userUuid: userId, isRegisteredUser, isServiceAccount } = person;
        const { projectUuid } = base;
        let { credentials } = base;
        let userWarehouseCredentialsUuid: string | undefined;
        const { project, warehouseConnectionUuid } = base;
        const connectionRotationSource: RefreshTokenRotationSource = {
            kind: 'warehouseConnection',
            project,
            warehouseConnectionUuid,
        };

        if (isServiceAccount && credentials.requireUserCredentials) {
            this.trackExtraConnectionCredentialsRequired({
                organizationUuid: project.organizationUuid,
                projectUuid,
                warehouseConnectionUuid,
                warehouseType: credentials.type,
                userId,
                reason: 'service_account_requires_personal_credentials',
            });
            throw new ForbiddenError(
                'Service accounts cannot run queries when user credentials are required.',
            );
        }

        const shouldFetchUserCredentials =
            credentials.requireUserCredentials ||
            allowsOptionalUserCredentials(credentials);

        if (isRegisteredUser) {
            const policy = shouldFetchUserCredentials
                ? await resolvePersonalCredentialPolicy(this.featureFlagModel, {
                      organizationUuid: project.organizationUuid,
                      userUuid: userId,
                  })
                : { strictPersonalOverlay: false };
            const userWarehouseCredentials = shouldFetchUserCredentials
                ? await this.findUserCredentialsForExtraConnection({
                      projectUuid,
                      warehouseConnectionUuid,
                      userUuid: userId,
                      warehouseType: credentials.type,
                      requireUserCredentials:
                          credentials.requireUserCredentials === true,
                      policy,
                  })
                : undefined;

            const userCredHost =
                !policy.strictPersonalOverlay &&
                userWarehouseCredentials?.credentials.type ===
                    WarehouseTypes.DATABRICKS &&
                'serverHostName' in userWarehouseCredentials.credentials
                    ? normalizeDatabricksHostLenient(
                          userWarehouseCredentials.credentials.serverHostName,
                      )
                    : undefined;
            const projectHost =
                !policy.strictPersonalOverlay &&
                credentials.type === WarehouseTypes.DATABRICKS
                    ? normalizeDatabricksHostLenient(credentials.serverHostName)
                    : undefined;
            const hostMismatch =
                !policy.strictPersonalOverlay &&
                userCredHost &&
                projectHost &&
                userCredHost !== projectHost;

            if (userWarehouseCredentials && !hostMismatch) {
                const refreshSource = {
                    credentials: userWarehouseCredentials.credentials,
                    fallback: credentials,
                    personalCredentialPolicy: policy,
                };
                credentials = policy.strictPersonalOverlay
                    ? composePersonalWarehouseCredentials(
                          credentials,
                          projectPersonalWarehouseCredentials(
                              userWarehouseCredentials.credentials,
                          ),
                      )
                    : mergePersonalWarehouseCredentials(
                          credentials,
                          userWarehouseCredentials,
                      );
                credentials = await this.materializeSelectedCredentials(
                    base,
                    context,
                    credentials,
                    userId,
                    {
                        kind: 'user',
                        userWarehouseCredentialsUuid:
                            userWarehouseCredentials.uuid,
                        refreshSource,
                    },
                );
                userWarehouseCredentialsUuid = userWarehouseCredentials.uuid;
            } else if (credentials.requireUserCredentials) {
                this.trackExtraConnectionCredentialsRequired({
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                    warehouseConnectionUuid,
                    warehouseType: credentials.type,
                    userId,
                    reason: hostMismatch
                        ? 'host_mismatch'
                        : 'missing_personal_credentials',
                });
                if (credentials.type === WarehouseTypes.DATABRICKS) {
                    throw new DatabricksTokenError(
                        'Please authenticate to access Databricks',
                    );
                }
                throw new MissingWarehouseCredentialsError(
                    (await this.warehouseConnectionModel.hasUserCredentialsOfType(
                        userId,
                        credentials.type,
                    ))
                        ? EXTRA_CONNECTION_SELECT_CREDENTIALS_MESSAGE
                        : "You don't have warehouse credentials set up for this project. Add them under 'User settings' → 'My warehouse connections', or refresh the page to sign in again.",
                );
            } else {
                credentials = await this.materializeSelectedCredentials(
                    base,
                    context,
                    credentials,
                    userId,
                    connectionRotationSource,
                );
            }
        } else if (credentials.requireUserCredentials) {
            throw new ForbiddenError(
                'Embedded users cannot use personal warehouse credentials',
            );
        } else {
            credentials = await this.materializeSelectedCredentials(
                base,
                context,
                credentials,
                userId,
                connectionRotationSource,
            );
        }

        return copyWarehouseCredentialVersions(
            {
                ...credentials,
                userWarehouseCredentialsUuid,
            },
            credentials,
        );
    }

    /*
    This method is used when the user is creating a project
    This does not depend on `requireUserCredentials` flag (check getWarehouseCredentials for more details about that)
    In here, we will load on runtime SSH credentials or refresh tokens for SSO

    */
    private async _resolveWarehouseClientCredentials<
        T extends {
            warehouseConnection: CreateWarehouseCredentials;
            organizationWarehouseCredentialsUuid?: string;
        },
    >(rawArgs: T, userUuid: string, organizationUuid: string): Promise<T> {
        ProjectService.assertOrganizationWarehouseCredentialsRemoved(rawArgs);
        // Normalize submitted credentials so in-flight connection tests and
        // compiles never see legacy values that violate the credentials types
        const args: T = {
            ...rawArgs,
            warehouseConnection: normalizeWarehouseCredentials(
                rawArgs.warehouseConnection,
            ),
        };
        await this.assertWarehouseIdentityAllowed(
            args.warehouseConnection,
            organizationUuid,
        );
        if (
            this.warehouseClientFactory.credentialResolvers.has(
                args.warehouseConnection,
            )
        ) {
            const connection = args.warehouseConnection;
            const validated =
                await this.warehouseClientFactory.credentialResolvers.validateOnSave(
                    {
                        connection,
                        stored: connection,
                        owner: null,
                        context: connectionContextFromUser(
                            { userUuid },
                            { organizationUuid, queryContext: null },
                        ),
                        projectUuid: null,
                        warehouseConnectionUuid: null,
                        credentialKind: WarehouseCredentialKind.SHARED,
                        aiPlan: null,
                        intent:
                            connection.type === WarehouseTypes.SNOWFLAKE ||
                            (connection.type === WarehouseTypes.BIGQUERY &&
                                connection.keyfileContents?.type !==
                                    'authorized_user')
                                ? { kind: 'linkCurrentPerson', userUuid }
                                : { kind: 'preserve' },
                    },
                );
            return { ...args, warehouseConnection: validated.connection };
        }

        return args;
    }

    private static assertOrganizationWarehouseCredentialsRemoved(data: {
        warehouseConnection?: CreateWarehouseCredentials;
        organizationWarehouseCredentialsUuid?: string;
    }): void {
        if (
            data.organizationWarehouseCredentialsUuid != null ||
            (data.warehouseConnection?.type === WarehouseTypes.SNOWFLAKE &&
                data.warehouseConnection.organizationWarehouseCredentialsUuid !=
                    null)
        ) {
            throw new ParameterError(
                'Organization warehouse credentials are no longer supported. Configure credentials on the project instead.',
            );
        }
    }

    assertCanWriteWarehouseConnection(
        account: Account,
        project: Pick<
            ProjectSummary,
            'organizationUuid' | 'provisioningSource'
        >,
        data: {
            warehouseConnection?: CreateWarehouseCredentials;
            organizationWarehouseCredentialsUuid?: string;
        },
    ): void {
        ProjectService.assertConnectionIsNotManagedInternally(project);
        ProjectService.assertEmbeddedCredentialsAreInternal(
            data.warehouseConnection,
        );
        ProjectService.assertPersistableSnowflakeAuthentication(
            data.warehouseConnection,
        );
        ProjectService.assertSupportedBigqueryKeyfile(data.warehouseConnection);
        ProjectService.assertOrganizationWarehouseCredentialsRemoved(data);
    }

    // The project-update form sends masked secrets (placeholder values), so
    // merge them in from the saved project before
    // _resolveWarehouseClientCredentials runs the Databricks M2M token
    // exchange or attaches the SSH tunnel key. No-op for anything else.
    // eslint-disable-next-line class-methods-use-this
    private mergeSavedSecretsForResolution<
        T extends { warehouseConnection: CreateWarehouseCredentials },
    >(
        data: T,
        savedProject: { warehouseConnection?: CreateWarehouseCredentials },
    ): T {
        const { warehouseConnection } = data;
        const isDatabricksM2M =
            warehouseConnection.type === WarehouseTypes.DATABRICKS &&
            warehouseConnection.authenticationType ===
                DatabricksAuthenticationType.OAUTH_M2M;
        const isSshTunnel =
            (warehouseConnection.type === WarehouseTypes.POSTGRES ||
                warehouseConnection.type === WarehouseTypes.REDSHIFT) &&
            warehouseConnection.useSshTunnel === true;
        if (
            (isDatabricksM2M || isSshTunnel) &&
            savedProject.warehouseConnection
        ) {
            return {
                ...data,
                warehouseConnection: ProjectModel.mergeMissingWarehouseSecrets(
                    data.warehouseConnection,
                    savedProject.warehouseConnection,
                ),
            };
        }
        return data;
    }

    private async inheritTrustedUpstreamSshTunnelPrivateKey<
        T extends { warehouseConnection: CreateWarehouseCredentials },
    >(
        data: T,
        savedProject: {
            organizationUuid: string;
            upstreamProjectUuid?: string | null;
        },
        upstreamCredentials: CreateWarehouseCredentials | undefined,
    ): Promise<T> {
        if (!upstreamCredentials || !savedProject.upstreamProjectUuid) {
            return data;
        }
        const warehouseConnection = inheritUpstreamSshTunnelPrivateKey(
            data.warehouseConnection,
            upstreamCredentials,
        );
        if (warehouseConnection === data.warehouseConnection) return data;
        const upstreamProject = await this.projectModel
            .getSummary(savedProject.upstreamProjectUuid)
            .catch((error) => {
                if (error instanceof NotFoundError) return undefined;
                throw error;
            });
        if (
            upstreamProject?.organizationUuid !== savedProject.organizationUuid
        ) {
            return data;
        }
        return { ...data, warehouseConnection };
    }

    // TODO: getWarehouseCredentials could be moved to a client WarehouseClientManager. However, this client shouldn't be using a model. Perhaps this information can be passed as a prop to the client so that other services can use the warehouse client credentials logic?
    /*
        This method is used when the user is making requests to the warehouse
        and .
        Then if `requireUserCredentials` flag is enabled, we load the tokens from `userWarehouseCredentials` and replace them with the credentials from the project.
        If `requireUserCredentials` flag is disabled, we just get access token if needed for the warehouse (like Snowflake on SSO).
    */
    protected async getWarehouseCredentials(
        args: Parameters<
            ProjectService['getSingleRouteWarehouseCredentials']
        >[0] & {
            binding: ConnectionBinding;
        },
    ) {
        const { warehouseCredentials } =
            await this.getWarehouseCredentialsWithConnection(args);
        return warehouseCredentials;
    }

    private resolveLegacyWarehouseCredentials(
        base: WarehouseCredentialBase,
        {
            userId,
            isRegisteredUser,
            isServiceAccount = false,
            serviceAccountUuid,
            oauthClientId,
            context = null,
            purpose = 'query',
            querySurface,
        }: {
            userId: string;
            isRegisteredUser: boolean;
            isServiceAccount?: boolean;
            serviceAccountUuid?: string | null;
            oauthClientId?: string | null;
            context?: QueryExecutionContext | null;
            purpose?: 'query' | 'compile';
            querySurface?: QuerySurface;
        },
    ): Promise<ResolvedWarehouseCredentials> {
        return this.warehouseClientFactory.resolveLoadedCredentials(base, {
            organizationUuid: base.organizationUuid,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: userId,
                organizationUuid: base.organizationUuid,
            }),
            actor: {
                surface:
                    querySurface === undefined
                        ? surfaceFromQueryContext(context)
                        : connectionSurfaceFromQuerySurface(
                              querySurface,
                              context,
                          ),
                person: {
                    userUuid: userId,
                    isRegisteredUser,
                    isServiceAccount,
                    serviceAccountUuid: serviceAccountUuid ?? null,
                    oauthClientId: oauthClientId ?? null,
                },
                aiClient: aiClientFromQueryContext(context),
            },
            queryContext: context,
            purpose,
            aiAccess: 'enforce',
        });
    }

    async loadBase(
        ref: Extract<WarehouseClientRef, { kind: 'binding' }>,
        context: ConnectionContext,
    ): Promise<WarehouseCredentialBase> {
        const { person } = context.actor;
        if (person === null)
            throw new ForbiddenError(
                'Warehouse credentials require a connection person',
            );
        const { route, target, originalWarehouseConnectionUuid } =
            await this.projectModel.resolveWarehouseCredentialReadWithRoute(
                ref.projectUuid,
                ref.binding,
            );
        const args = {
            projectUuid: ref.projectUuid,
            userId: person.userUuid,
            isRegisteredUser: person.isRegisteredUser,
            isServiceAccount: person.isServiceAccount,
            context: context.queryContext ?? undefined,
        };
        let base: WarehouseCredentialBase;
        switch (target.kind) {
            case 'original':
                base = await this.loadSingleRouteCredentialBase({
                    ...args,
                    purpose: context.purpose,
                });
                break;
            case 'extra':
                base = await this.loadExtraConnectionCredentialBase({
                    ...args,
                    warehouseConnectionUuid: target.warehouseConnectionUuid,
                    purpose: context.purpose,
                });
                break;
            default:
                return assertUnreachable(target, 'Unknown credential target');
        }
        return {
            ...base,
            connectionRoute: { route, originalWarehouseConnectionUuid },
        };
    }

    async finish(
        base: WarehouseCredentialBase,
        context: WarehouseCredentialResolutionContext,
    ): Promise<ResolvedWarehouseCredentials> {
        if (context.purpose === 'compile' && base.kind !== 'final') {
            return this.finishCompileCredentials(base, context);
        }
        switch (base.kind) {
            case 'final':
                return copyWarehouseCredentialVersions(
                    {
                        ...base.credentials,
                        userWarehouseCredentialsUuid: undefined,
                    },
                    base.credentials,
                );
            case 'original':
                return this.finishSingleRouteCredentials(base, context);
            case 'extra':
                return this.finishExtraConnectionCredentials(base, context);
            default:
                return assertUnreachable(
                    base,
                    'Unknown warehouse credential phase',
                );
        }
    }

    private async finishCompileCredentials(
        base: Exclude<WarehouseCredentialBase, { kind: 'final' }>,
        context: WarehouseCredentialResolutionContext,
    ): Promise<ResolvedWarehouseCredentials> {
        const { person } = context.actor;
        if (person === null) {
            throw new ForbiddenError(
                'Warehouse credentials require a connection person',
            );
        }
        const { projectUuid } = base;
        let { credentials } = base;
        let source: RefreshTokenRotationSource = {
            kind: 'project',
            projectUuid,
        };
        if (base.kind === 'extra') {
            source = {
                kind: 'warehouseConnection',
                project: base.project,
                warehouseConnectionUuid: base.warehouseConnectionUuid,
            };
        }
        let userWarehouseCredentialsUuid: string | undefined;

        if (base.kind === 'original') {
            credentials = await this.repairStalePreviewSsoCredentials(
                projectUuid,
                credentials,
            );
            if (
                credentials.type === WarehouseTypes.DATABRICKS &&
                credentials.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_U2M &&
                !credentials.refreshToken
            ) {
                const policy = await resolvePersonalCredentialPolicy(
                    this.featureFlagModel,
                    {
                        organizationUuid:
                            base.organizationUuid ??
                            (await this.projectModel.getSummary(projectUuid))
                                .organizationUuid,
                        userUuid: person.userUuid,
                    },
                );
                const userCredentials =
                    await this.userWarehouseCredentialsModel.findForProjectWithSecrets(
                        projectUuid,
                        person.userUuid,
                        WarehouseTypes.DATABRICKS,
                        policy,
                    );
                if (policy.strictPersonalOverlay && userCredentials) {
                    const refreshSource = {
                        credentials: userCredentials.credentials,
                        fallback: credentials,
                        personalCredentialPolicy: policy,
                    };
                    credentials = composePersonalWarehouseCredentials(
                        credentials,
                        projectPersonalWarehouseCredentials(
                            userCredentials.credentials,
                        ),
                    );
                    userWarehouseCredentialsUuid = userCredentials.uuid;
                    source = {
                        kind: 'user',
                        userWarehouseCredentialsUuid,
                        refreshSource,
                    };
                } else if (
                    userCredentials?.credentials.type ===
                        WarehouseTypes.DATABRICKS &&
                    userCredentials.credentials.authenticationType ===
                        DatabricksAuthenticationType.OAUTH_U2M &&
                    userCredentials.credentials.refreshToken
                ) {
                    const userHost = normalizeDatabricksHostLenient(
                        userCredentials.credentials.serverHostName,
                    );
                    const projectHost = normalizeDatabricksHostLenient(
                        credentials.serverHostName,
                    );
                    if (userHost && projectHost && userHost !== projectHost) {
                        throw new DatabricksTokenError(
                            'Please authenticate to access Databricks for this workspace',
                        );
                    }
                    const refreshSource = {
                        credentials: userCredentials.credentials,
                        fallback: credentials,
                        personalCredentialPolicy: policy,
                    };
                    credentials = copyWarehouseCredentialVersions(
                        {
                            ...credentials,
                            refreshToken:
                                userCredentials.credentials.refreshToken,
                            oauthClientId:
                                userCredentials.credentials.oauthClientId ||
                                credentials.oauthClientId,
                        },
                        credentials,
                        userCredentials.credentials,
                    );
                    userWarehouseCredentialsUuid = userCredentials.uuid;
                    source = {
                        kind: 'user',
                        userWarehouseCredentialsUuid,
                        refreshSource,
                    };
                }
            }
        }
        const materialized = await this.materializeSelectedCredentials(
            base,
            context,
            credentials,
            person.userUuid,
            source,
        );
        return copyWarehouseCredentialVersions(
            { ...materialized, userWarehouseCredentialsUuid },
            materialized,
        );
    }

    protected async getWarehouseCredentialsWithConnection({
        binding,
        ...args
    }: Parameters<ProjectService['getSingleRouteWarehouseCredentials']>[0] & {
        binding: ConnectionBinding;
    }) {
        const { route, target, originalWarehouseConnectionUuid } =
            await this.projectModel.resolveWarehouseCredentialReadWithRoute(
                args.projectUuid,
                binding,
            );
        const connectionRoute: ConnectionRouteWithOriginal = {
            route,
            originalWarehouseConnectionUuid,
        };
        switch (target.kind) {
            case 'original': {
                const resolvedCredentials: ResolvedWarehouseCredentials =
                    await this.getSingleRouteWarehouseCredentials(args).catch(
                        async (error: unknown) => {
                            if (!(error instanceof NotFoundError)) throw error;
                            return {
                                ...(await this.projectModel.liveSourceCredentialsOrThrow(
                                    error,
                                    args.projectUuid,
                                    binding,
                                )),
                                userWarehouseCredentialsUuid: undefined,
                            };
                        },
                    );
                const { aiPlan, ...warehouseCredentials } = resolvedCredentials;
                return {
                    warehouseCredentials: copyWarehouseCredentialVersions(
                        warehouseCredentials,
                        resolvedCredentials,
                    ),
                    warehouseConnectionUuid: null,
                    connectionRoute,
                    aiPlan: aiPlan ?? null,
                };
            }
            case 'extra': {
                const resolvedCredentials =
                    await this.getExtraConnectionWarehouseCredentials({
                        projectUuid: args.projectUuid,
                        warehouseConnectionUuid: target.warehouseConnectionUuid,
                        userId: args.userId,
                        isRegisteredUser: args.isRegisteredUser,
                        isServiceAccount: args.isServiceAccount,
                        serviceAccountUuid: args.serviceAccountUuid,
                        oauthClientId: args.oauthClientId,
                        context: args.context,
                        querySurface: args.querySurface,
                    });
                const { aiPlan, ...warehouseCredentials } = resolvedCredentials;
                return {
                    warehouseCredentials: copyWarehouseCredentialVersions(
                        warehouseCredentials,
                        resolvedCredentials,
                    ),
                    warehouseConnectionUuid: target.warehouseConnectionUuid,
                    connectionRoute,
                    aiPlan: aiPlan ?? null,
                };
            }
            default:
                return assertUnreachable(target, 'Unknown credential target');
        }
    }

    protected async getConnectionAnalyticsProperties({
        projectUuid,
        warehouseConnectionUuid,
        warehouseType,
    }: {
        projectUuid: string;
        warehouseConnectionUuid: string | null;
        warehouseType: WarehouseTypes | null;
    }): Promise<{
        warehouseConnectionId: string | null;
        connectionKind: 'primary' | 'extra' | null;
        warehouseType: WarehouseTypes | null;
        connectionCount: number | null;
    }> {
        try {
            const route = await this.projectModel.getConnectionRoute(
                projectUuid,
                {
                    kind: 'connection',
                    warehouseConnectionUuid,
                },
            );
            if (route === 'single') {
                let connectionWarehouseType = warehouseType;
                if (warehouseType === WarehouseTypes.DUCKDB) {
                    try {
                        connectionWarehouseType =
                            (
                                await this.warehouseConnectionModel.getProject(
                                    projectUuid,
                                )
                            ).originalWarehouseType ?? warehouseType;
                    } catch {
                        connectionWarehouseType = null;
                    }
                }
                return {
                    warehouseConnectionId: null,
                    connectionKind: null,
                    warehouseType: connectionWarehouseType,
                    connectionCount: 1,
                };
            }

            const project =
                await this.warehouseConnectionModel.getProject(projectUuid);
            const connections =
                await this.warehouseConnectionModel.list(project);
            const connection = warehouseConnectionUuid
                ? connections.find(
                      (item) =>
                          item.warehouseConnectionUuid ===
                          warehouseConnectionUuid,
                  )
                : connections.find((item) => item.isOriginal);
            let connectionKind: 'primary' | 'extra' | null = null;
            if (connection) {
                connectionKind = connection.isOriginal ? 'primary' : 'extra';
            }
            return {
                warehouseConnectionId:
                    connection?.warehouseConnectionUuid ?? null,
                connectionKind,
                warehouseType: connection?.warehouseType ?? warehouseType,
                connectionCount: connections.length,
            };
        } catch (error) {
            this.logger.warn('Failed to resolve query connection analytics', {
                error: getErrorMessage(error),
            });
            return {
                warehouseConnectionId: null,
                connectionKind: null,
                warehouseType,
                connectionCount: null,
            };
        }
    }

    protected getQueryConnectionAnalyticsProperties({
        warehouseConnectionUuid,
        warehouseType,
        connectionRoute,
    }: {
        warehouseConnectionUuid: string | null | undefined;
        warehouseType: WarehouseTypes | null;
        connectionRoute?: ConnectionRouteWithOriginal | null;
    }) {
        let connectionKind: 'primary' | 'extra' | null = null;
        let warehouseConnectionId = warehouseConnectionUuid ?? null;
        if (warehouseConnectionUuid) {
            connectionKind = 'extra';
        } else if (
            warehouseConnectionUuid === null &&
            connectionRoute?.route === 'multi'
        ) {
            connectionKind = 'primary';
            warehouseConnectionId =
                connectionRoute.originalWarehouseConnectionUuid;
        }
        return {
            warehouseConnectionId,
            connectionKind,
            warehouseType,
            connectionCount: null,
        };
    }

    private trackExtraConnectionCredentialsRequired({
        organizationUuid,
        projectUuid,
        warehouseConnectionUuid,
        warehouseType,
        userId,
        reason,
    }: {
        organizationUuid: string;
        projectUuid: string;
        warehouseConnectionUuid: string;
        warehouseType: WarehouseTypes;
        userId: string;
        reason:
            | 'missing_personal_credentials'
            | 'host_mismatch'
            | 'service_account_requires_personal_credentials';
    }): void {
        trackSafely(() => {
            this.analytics.track({
                userId,
                event: 'warehouse_connection.credentials_required',
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    warehouseConnectionId: warehouseConnectionUuid,
                    connectionKind: 'extra',
                    warehouseType,
                    connectionCount: null,
                    entryPoint: 'query',
                    reason,
                },
            });
        });
    }

    private async getSingleRouteWarehouseCredentials({
        projectUuid,
        userId,
        isRegisteredUser,
        context,
        querySurface,
        isServiceAccount = false,
        serviceAccountUuid,
        oauthClientId,
    }: {
        projectUuid: string;
        userId: string;
        isRegisteredUser: boolean;
        context?: QueryExecutionContext;
        querySurface?: QuerySurface;
        isServiceAccount?: boolean;
        serviceAccountUuid?: string | null;
        oauthClientId?: string | null;
    }): Promise<ResolvedWarehouseCredentials> {
        const base = await this.loadSingleRouteCredentialBase({
            projectUuid,
            userId,
            isRegisteredUser,
            isServiceAccount,
            context,
        });
        return this.resolveLegacyWarehouseCredentials(base, {
            serviceAccountUuid,
            oauthClientId,
            userId,
            isRegisteredUser,
            isServiceAccount,
            context,
            querySurface,
        });
    }

    private async loadSingleRouteCredentialBase({
        projectUuid,
        userId,
        isRegisteredUser,
        context,
        isServiceAccount = false,
        purpose = 'query',
    }: {
        projectUuid: string;
        userId: string;
        isRegisteredUser: boolean;
        context?: QueryExecutionContext;
        isServiceAccount?: boolean;
        purpose?: ConnectionContext['purpose'];
    }): Promise<WarehouseCredentialBase> {
        const credentials: CreateWarehouseCredentials =
            purpose === 'compile'
                ? await this.projectModel.getWarehouseCredentialsForProjectUncached(
                      projectUuid,
                  )
                : await this.projectModel.getWarehouseCredentialsForProject(
                      projectUuid,
                  );

        if (
            credentials.type === WarehouseTypes.DUCKDB &&
            credentials.connectionType === DuckdbConnectionType.ANALYTICS
        ) {
            if (!isRegisteredUser)
                throw new ForbiddenError(
                    'Managed analytics requires an authenticated organization member',
                );
            const project = await this.projectModel.getSummary(projectUuid);
            const user = await this.userModel.findSessionUserAndOrgByUuid(
                userId,
                project.organizationUuid,
            );
            await this.assertAnalyticsProjectAccess(user, project);
            return {
                kind: 'final',
                projectUuid,
                credentials,
                organizationUuid: project.organizationUuid,
                warehouseConnectionUuid: null,
                connectionRoute: null,
            };
        }

        return {
            kind: 'original',
            projectUuid,
            credentials,
            organizationUuid:
                context && isAiAccessQueryContext(context)
                    ? (await this.projectModel.getSummary(projectUuid))
                          .organizationUuid
                    : null,
            warehouseConnectionUuid: null,
            connectionRoute: null,
        };
    }

    private async finishSingleRouteCredentials(
        base: Extract<WarehouseCredentialBase, { kind: 'original' }>,
        context: WarehouseCredentialResolutionContext,
    ): Promise<ResolvedWarehouseCredentials> {
        const { person } = context.actor;
        if (person === null)
            throw new ForbiddenError(
                'Warehouse credentials require a connection person',
            );
        const { userUuid: userId, isRegisteredUser, isServiceAccount } = person;
        const { projectUuid } = base;
        let { credentials } = base;
        let userWarehouseCredentialsUuid: string | undefined;

        if (isServiceAccount && credentials.requireUserCredentials) {
            throw new ForbiddenError(
                'Service accounts cannot run queries when user credentials are required.',
            );
        }

        const shouldFetchUserCredentials =
            credentials.requireUserCredentials ||
            allowsOptionalUserCredentials(credentials);

        if (isRegisteredUser) {
            const policy = shouldFetchUserCredentials
                ? await resolvePersonalCredentialPolicy(this.featureFlagModel, {
                      organizationUuid:
                          base.organizationUuid ??
                          (await this.projectModel.getSummary(projectUuid))
                              .organizationUuid,
                      userUuid: userId,
                  })
                : { strictPersonalOverlay: false };
            const userWarehouseCredentials = shouldFetchUserCredentials
                ? await this.userWarehouseCredentialsModel.findForProjectWithSecrets(
                      projectUuid,
                      userId,
                      credentials.type,
                      policy,
                  )
                : undefined;

            const userCredHost =
                !policy.strictPersonalOverlay &&
                userWarehouseCredentials?.credentials.type ===
                    WarehouseTypes.DATABRICKS &&
                'serverHostName' in userWarehouseCredentials.credentials
                    ? normalizeDatabricksHostLenient(
                          userWarehouseCredentials.credentials.serverHostName,
                      )
                    : undefined;
            const projectHost =
                !policy.strictPersonalOverlay &&
                credentials.type === WarehouseTypes.DATABRICKS
                    ? normalizeDatabricksHostLenient(credentials.serverHostName)
                    : undefined;
            const hostMismatch =
                !policy.strictPersonalOverlay &&
                userCredHost &&
                projectHost &&
                userCredHost !== projectHost;

            if (userWarehouseCredentials && !hostMismatch) {
                const refreshSource = {
                    credentials: userWarehouseCredentials.credentials,
                    fallback: credentials,
                    personalCredentialPolicy: policy,
                };
                credentials = policy.strictPersonalOverlay
                    ? composePersonalWarehouseCredentials(
                          credentials,
                          projectPersonalWarehouseCredentials(
                              userWarehouseCredentials.credentials,
                          ),
                      )
                    : mergePersonalWarehouseCredentials(
                          credentials,
                          userWarehouseCredentials,
                      );

                this.logger.debug(
                    `Using user warehouse credentials for user ${userId}`,
                );
                credentials = await this.materializeSelectedCredentials(
                    base,
                    context,
                    credentials,
                    userId,
                    {
                        kind: 'user',
                        userWarehouseCredentialsUuid:
                            userWarehouseCredentials.uuid,
                        refreshSource,
                    },
                );
                userWarehouseCredentialsUuid = userWarehouseCredentials.uuid;
            } else if (credentials.requireUserCredentials) {
                this.logger.warn(
                    `No ${credentials.type} user warehouse credentials found for user ${userId} on project ${projectUuid} (requireUserCredentials enabled, host mismatch: ${!!hostMismatch})`,
                );
                if (credentials.type === WarehouseTypes.DATABRICKS) {
                    throw new DatabricksTokenError(
                        'Please authenticate to access Databricks',
                    );
                }
                throw new MissingWarehouseCredentialsError(
                    "You don't have warehouse credentials set up for this project. Add them under 'User settings' → 'My warehouse connections', or refresh the page to sign in again.",
                );
            } else {
                this.logger.debug(
                    `Refreshing warehouse credentials for session user ${userId}`,
                );
                credentials = await this.materializeSelectedCredentials(
                    base,
                    context,
                    await this.repairStalePreviewSsoCredentials(
                        projectUuid,
                        credentials,
                    ),
                    userId,
                    { kind: 'project', projectUuid },
                );
            }
        } else if (credentials.requireUserCredentials) {
            throw new ForbiddenError(
                'Embedded users cannot use personal warehouse credentials',
            );
        } else {
            this.logger.debug(
                `Refreshing warehouse credentials for embed user ${userId}`,
            );
            credentials = await this.materializeSelectedCredentials(
                base,
                context,
                await this.repairStalePreviewSsoCredentials(
                    projectUuid,
                    credentials,
                ),
                userId,
                { kind: 'project', projectUuid },
            );
        }

        return copyWarehouseCredentialVersions(
            {
                ...credentials,
                userWarehouseCredentialsUuid,
            },
            credentials,
        );
    }

    async getSharedSignInStatus(
        account: Account,
        projectUuid: string,
    ): Promise<SharedSignInStatus | null> {
        assertIsAccountWithOrg(account);
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        const ability = this.createAuditedAbility(account);
        const resource = subject('Project', {
            organizationUuid: project.organizationUuid,
            projectUuid: project.projectUuid,
            upstreamProjectUuid: project.upstreamProjectUuid,
            type: project.type,
            createdByUserUuid: project.createdByUserUuid,
        });
        if (ability.cannot('view', resource)) throw new ForbiddenError();
        const credentials = project.warehouseConnection;
        const signIn = credentials ? getPersonSignIn(credentials) : null;
        if (!signIn) return null;
        const {
            provider,
            subject: owner,
            basis,
        } = (await this.projectModel.getSharedSignInSubjectForToken(
            projectUuid,
            signIn.refreshToken,
        )) ?? { provider: signIn.provider, subject: null, basis: null };
        const expired =
            provider === PersonSignInProvider.GOOGLE &&
            credentials?.type === WarehouseTypes.BIGQUERY
                ? await this.isGoogleSharedSignInExpired(
                      credentials.keyfileContents,
                  )
                : false;
        return {
            provider,
            subject: owner,
            subjectBasis: basis,
            expired,
            canReconnect:
                provider === PersonSignInProvider.GOOGLE &&
                ability.can('update', resource) &&
                this.canReconnectSharedSignIn(owner, basis, account.user.id),
        };
    }

    private canReconnectSharedSignIn(
        owner: SignInSubject | null,
        basis: SignInSubjectBasis | null,
        userUuid: string,
    ): boolean {
        return (
            basis !== SignInSubjectBasis.RECORDED ||
            owner?.userUuid === userUuid
        );
    }

    private async isGoogleSharedSignInExpired(
        keyfileContents: Record<string, string>,
    ): Promise<boolean> {
        try {
            await new GoogleAuth({
                credentials: getBigqueryKeyfileCredentials(keyfileContents),
                scopes: ['https://www.googleapis.com/auth/bigquery'],
            }).getAccessToken();
            return false;
        } catch (error) {
            return getGoogleOauthTokenError(error)?.error === 'invalid_grant';
        }
    }

    async reconnectSharedSignIn(
        account: Account,
        projectUuid: string,
    ): Promise<void> {
        assertIsAccountWithOrg(account);
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'update',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                    type: project.type,
                    createdByUserUuid: project.createdByUserUuid,
                }),
            )
        )
            throw new ForbiddenError();
        const credentials = project.warehouseConnection;
        const signIn = credentials ? getPersonSignIn(credentials) : null;
        if (
            credentials?.type !== WarehouseTypes.BIGQUERY ||
            signIn?.provider !== PersonSignInProvider.GOOGLE
        ) {
            throw new ParameterError(
                'This project does not use a shared Google sign-in for BigQuery.',
            );
        }
        const owner = await this.projectModel.getSharedSignInSubjectForToken(
            projectUuid,
            signIn.refreshToken,
        );
        if (
            !this.canReconnectSharedSignIn(
                owner?.subject ?? null,
                owner?.basis ?? null,
                account.user.id,
            )
        ) {
            throw new ForbiddenError(
                `Only ${owner?.subject?.name || 'the sign-in owner'} can reconnect this project's sign-in`,
            );
        }
        const newToken = await this.userOAuthGrantsModel
            .getRefreshToken(account.user.id, OpenIdIdentityIssuerType.GOOGLE)
            .catch(() => null);
        if (!newToken || newToken === signIn.refreshToken) {
            throw new ParameterError(
                'Sign in with Google did not finish. Try again.',
            );
        }
        const resolved = await this._resolveWarehouseClientCredentials(
            {
                warehouseConnection: {
                    ...credentials,
                    authenticationType: BigqueryAuthenticationType.SSO,
                    keyfileContents: {},
                },
            },
            account.user.id,
            project.organizationUuid,
        );
        const resolvedCredentials = resolved.warehouseConnection;
        if (resolvedCredentials.type !== WarehouseTypes.BIGQUERY) {
            throw new UnexpectedServerError(
                'Could not resolve BigQuery sign-in.',
            );
        }
        const pushToPreview = await this.getSsoPushToPreviews({
            savedProject: project,
            updatedProject: {
                name: project.name,
                dbtConnection: project.dbtConnection,
                dbtVersion: project.dbtVersion,
                warehouseConnection: resolvedCredentials,
            },
        });
        const push = await this.projectModel.reconnectSharedSignIn(
            projectUuid,
            signIn.refreshToken,
            owner?.basis === SignInSubjectBasis.RECORDED
                ? (owner.subject?.userUuid ?? null)
                : null,
            resolvedCredentials.keyfileContents,
            account.user.id,
            pushToPreview
                ? (next) =>
                      ({ previewCredentials, previousUpstreamCredentials }) =>
                          getPushedPreviewCredentials({
                              previewCredentials,
                              previousUpstreamCredentials,
                              nextUpstreamCredentials: next,
                          })
                : null,
        );
        if (push.kind === 'failed') {
            this.logger.error('Failed to push SSO credentials to previews', {
                projectUuid,
                error: getErrorMessage(push.error),
            });
        }
    }

    async assertAgentConnectionEffect(
        projectUuid: string,
        effect: AgentConnectionTaskEffect,
    ): Promise<RegisteredAccount | null> {
        const scope = agentExecutionContext.getStore();
        if (
            !scope?.claim?.act.agent_connection_grant &&
            !scope?.agentConnectionExecution
        )
            return null;
        const execution = normalizeAgentConnectionExecution(
            scope.agentConnectionExecution,
        );
        if (!execution || !this.getAgentConnectionGrantService)
            throw new ForbiddenError(
                'This agent connection is no longer available for this operation.',
            );
        const { account } =
            await this.getAgentConnectionGrantService().assertActiveExecution(
                execution,
                {
                    projectUuid,
                    capabilities: getAgentConnectionEffectCapabilities(
                        effect,
                        execution,
                    ),
                    recheckOperation: true,
                },
            );
        const project = await this.projectModel.getSummary(projectUuid);
        const resource =
            execution.operation.key === 'ProjectController.refresh'
                ? 'CompileProject'
                : 'DeployProject';
        if (
            project.organizationUuid !== execution.organizationUuid ||
            this.createAuditedAbility(account).cannot(
                'manage',
                subject(resource, { ...project, projectUuid }),
            )
        )
            throw new ForbiddenError();
        return account;
    }

    async assertConnectionPreAggregateRefresh(
        projectUuid: string,
        explores: (Explore | ExploreError)[] = [],
    ): Promise<void> {
        if (!agentExecutionContext.getStore()?.agentConnectionExecution) return;
        const stored =
            await this.projectModel.getPreAggregateRefreshSummary(projectUuid);
        assertPreAggregateRefresh(stored, explores);
    }

    private getConnectionExploreWriteChecks(
        projectUuid: string,
    ):
        | []
        | [
              (
                  trx: Knex.Transaction,
                  explores?: (Explore | ExploreError)[],
              ) => Promise<void>,
          ] {
        if (!agentExecutionContext.getStore()?.agentConnectionExecution)
            return [];
        return [
            async (trx, explores = []) => {
                const stored =
                    await this.projectModel.getPreAggregateRefreshSummary(
                        projectUuid,
                        trx,
                    );
                assertPreAggregateRefresh(stored, explores);
            },
        ];
    }

    private getConnectionStagedWriteChecks(
        projectUuid: string,
    ): [] | [StagedExploreWriteCheck] {
        const signal = getCompileShutdownSignal();
        const checkConnection =
            !!agentExecutionContext.getStore()?.agentConnectionExecution;
        if (!checkConnection && !signal) return [];
        return [
            async (trx, saveUuid) => {
                signal?.throwIfAborted();
                if (!checkConnection) return;
                const stored =
                    await this.projectModel.getPreAggregateRefreshSummary(
                        projectUuid,
                        trx,
                    );
                assertPreAggregateRefresh(stored, []);
                const incoming =
                    await this.projectModel.getStagedPreAggregateRefreshSummary(
                        projectUuid,
                        saveUuid,
                        trx,
                    );
                assertIncomingPreAggregateRefresh(incoming);
                signal?.throwIfAborted();
            },
        ];
    }

    private async prepareConnectionExploreStream(
        projectUuid: string,
        stream: AsyncIterable<Explore | ExploreError>,
    ): Promise<AsyncIterable<Explore | ExploreError>> {
        await this.assertConnectionPreAggregateRefresh(projectUuid);
        if (connectionCheckedExploreStreams.has(stream)) return stream;
        const explores: (Explore | ExploreError)[] = [];
        for await (const explore of stream) explores.push(explore);
        assertPreAggregateRefresh(EMPTY_PRE_AGGREGATE_REFRESH, explores);
        const checked = (async function* checkedExplores() {
            yield* explores;
        })();
        connectionCheckedExploreStreams.add(checked);
        return checked;
    }

    private async syncPreAggregateDefinitionsRegistry(
        projectUuid: string,
    ): Promise<{ changedDefinitionUuids: string[] }> {
        const exploresByUuid =
            await this.projectModel.getAllExploresFromCache(projectUuid);

        const preAggregateExploreUuidByName = new Map<string, string>(
            Object.entries(exploresByUuid)
                .filter(
                    ([, explore]) =>
                        !isExploreError(explore) &&
                        explore.type === ExploreType.PRE_AGGREGATE,
                )
                .map(([cachedExploreUuid, explore]) => [
                    explore.name,
                    cachedExploreUuid,
                ]),
        );

        const definitionRows: DbPreAggregateDefinitionIn[] = [];

        Object.entries(exploresByUuid).forEach(
            ([sourceCachedExploreUuid, sourceExplore]) => {
                if (
                    isExploreError(sourceExplore) ||
                    !sourceExplore.preAggregates ||
                    sourceExplore.preAggregates.length === 0
                ) {
                    return;
                }

                sourceExplore.preAggregates.forEach(
                    (preAggregateDefinition) => {
                        const preAggregateExploreName =
                            getPreAggregateExploreName(
                                sourceExplore.name,
                                preAggregateDefinition.name,
                            );
                        const preAggCachedExploreUuid =
                            preAggregateExploreUuidByName.get(
                                preAggregateExploreName,
                            );

                        if (!preAggCachedExploreUuid) {
                            this.logger.warn(
                                `Skipping pre-aggregate definition "${preAggregateDefinition.name}" for source explore "${sourceExplore.name}" in project ${projectUuid}: generated pre-aggregate explore "${preAggregateExploreName}" not found in cache`,
                            );
                            return;
                        }

                        // External pre-aggregates are never materialized: null
                        // metric query + null cron keep every enqueue/cron path away.
                        const isExternal =
                            preAggregateDefinition.table !== undefined;

                        let materializationMetricQuery = null;
                        let materializationQueryError = null;
                        let definitionFingerprint = null;

                        if (!isExternal) {
                            try {
                                materializationMetricQuery =
                                    preAggregateMaterialization.buildMaterializationMetricQuery(
                                        {
                                            sourceExplore,
                                            preAggregateDef:
                                                preAggregateDefinition,
                                            materializationConfig: {
                                                maxRows:
                                                    this.lightdashConfig
                                                        .preAggregates
                                                        .materializationMaxRows,
                                            },
                                        },
                                    );
                                definitionFingerprint =
                                    computeMaterializationFingerprint({
                                        sourceExplore,
                                        preAggregateDef: preAggregateDefinition,
                                        materializationMetricQuery,
                                    });
                            } catch (error) {
                                materializationQueryError =
                                    getErrorMessage(error);
                            }
                        }

                        definitionRows.push({
                            project_uuid: projectUuid,
                            source_cached_explore_uuid: sourceCachedExploreUuid,
                            pre_agg_cached_explore_uuid:
                                preAggCachedExploreUuid,
                            pre_aggregate_definition: preAggregateDefinition,
                            materialization_metric_query:
                                materializationMetricQuery,
                            materialization_query_error:
                                materializationQueryError,
                            refresh_cron: isExternal
                                ? null
                                : (preAggregateDefinition.refresh?.cron ??
                                  null),
                            materialize_on_change:
                                preAggregateDefinition.refresh?.onChange !==
                                false,
                            definition_fingerprint: definitionFingerprint,
                        });
                    },
                );
            },
        );

        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'compileProject',
            );
        const { changedDefinitionUuids, supersededDefinitionUuids } =
            await this.preAggregateModel.upsertPreAggregateDefinitions(
                definitionRows,
            );

        const invalidDefinitionsCount = definitionRows.filter(
            (row) => row.materialization_query_error !== null,
        ).length;
        this.logger.info(
            `Upserted ${definitionRows.length} pre-aggregate definition registry row(s) for project ${projectUuid}`,
            {
                invalidDefinitionsCount,
                changedDefinitionUuids,
                supersededDefinitionUuids,
            },
        );
        if (changedDefinitionUuids.length > 0) {
            this.logger.info(
                `${changedDefinitionUuids.length} pre-aggregate definition(s) in project ${projectUuid} changed; superseded ${supersededDefinitionUuids.length} active materialization(s)`,
            );
        }
        return { changedDefinitionUuids };
    }

    private async syncAndEnqueuePreAggregateMaterializations(args: {
        projectUuid: string;
        organizationUuid: string;
        userUuid: string;
        skipMaterialization: boolean;
    }): Promise<void> {
        try {
            if (agentExecutionContext.getStore()?.agentConnectionExecution)
                await this.assertAgentConnectionEffect(
                    args.projectUuid,
                    'compileProject',
                );
            const { changedDefinitionUuids } =
                await this.syncPreAggregateDefinitionsRegistry(
                    args.projectUuid,
                );

            if (args.skipMaterialization) {
                this.logger.info(
                    `Skipping pre-aggregate materialization enqueue for preview project ${args.projectUuid}`,
                );
                return;
            }

            const preAggregateDefinitions =
                await this.preAggregateModel.getPreAggregateDefinitionsForProject(
                    args.projectUuid,
                );
            const materializableDefinitions = preAggregateDefinitions.filter(
                (definition) => definition.materializationMetricQuery !== null,
            );

            // A compile builds a definition that has never completed a
            // materialization, so a new pre-aggregate is live without waiting
            // for cron, and one whose definition just changed unless it opted
            // out with refresh.on_change: false. Everything else is left to
            // cron or a manual refresh.
            const changed = new Set(changedDefinitionUuids);
            const everMaterialized =
                materializableDefinitions.length > 0
                    ? await this.preAggregateModel.getDefinitionUuidsEverMaterialized(
                          args.projectUuid,
                      )
                    : new Set<string>();
            const compileDefinitions = materializableDefinitions.filter(
                (definition) =>
                    !everMaterialized.has(
                        definition.preAggregateDefinitionUuid,
                    ) ||
                    (definition.materializeOnChange &&
                        changed.has(definition.preAggregateDefinitionUuid)),
            );
            const skippedCount =
                materializableDefinitions.length - compileDefinitions.length;
            if (skippedCount > 0) {
                this.logger.info(
                    `Leaving ${skippedCount} pre-aggregate definition(s) in project ${args.projectUuid} to cron or manual refresh on this compile`,
                );
            }

            if (materializableDefinitions.length > 0) {
                await Promise.all(
                    compileDefinitions.map((definition) => {
                        const enqueue = () =>
                            this.schedulerClient.materializePreAggregate({
                                ...captureAgentConnectionTask(
                                    'materializePreAggregate',
                                    args,
                                ),
                                organizationUuid: args.organizationUuid,
                                projectUuid: args.projectUuid,
                                userUuid: args.userUuid,
                                preAggregateDefinitionUuid:
                                    definition.preAggregateDefinitionUuid,
                                trigger: 'compile',
                            });
                        return agentExecutionContext.getStore()
                            ?.agentConnectionExecution
                            ? this.assertAgentConnectionEffect(
                                  args.projectUuid,
                                  'materializePreAggregate',
                              ).then(enqueue)
                            : enqueue();
                    }),
                );

                if (
                    !agentExecutionContext.getStore()
                        ?.agentConnectionExecution &&
                    !agentExecutionContext.getStore()?.claim?.act
                        .agent_connection_grant
                ) {
                    const { schedulerTimezone } = await this.projectModel.get(
                        args.projectUuid,
                    );

                    await this.schedulerClient.schedulePreAggregateCronJobs(
                        materializableDefinitions
                            .filter(
                                (definition) => definition.refreshCron !== null,
                            )
                            .map((definition) => ({
                                organizationUuid: args.organizationUuid,
                                projectUuid: args.projectUuid,
                                createdByUserUuid: args.userUuid,
                                preAggregateDefinitionUuid:
                                    definition.preAggregateDefinitionUuid,
                                refreshCron: definition.refreshCron!,
                                schedulerTimezone,
                                preAggExploreName: undefined,
                            })),
                        new Date(),
                    );
                }
            }
        } catch (error) {
            if (agentExecutionContext.getStore()?.agentConnectionExecution)
                throw error;
            this.logger.error(
                `Failed to sync/enqueue pre-aggregate materializations for project ${args.projectUuid}: ${getErrorMessage(
                    error,
                )}`,
            );
        }
    }

    saveExploresToCacheAndIndexCatalog(
        args: SaveCompiledExploresArgs & {
            explores: (Explore | ExploreError)[];
        },
    ) {
        return this.saveExploresToCacheAndIndexCatalogWithRefreshCheck(
            args,
            true,
        );
    }

    private async saveExploresToCacheAndIndexCatalogWithRefreshCheck(
        args: SaveCompiledExploresArgs & {
            explores: (Explore | ExploreError)[];
        },
        checkRefresh: boolean,
        hasAdditionalDbtSources: boolean | null = null,
        assertSourcePresent?: (trx: Knex.Transaction) => Promise<void>,
    ) {
        const { explores, ...metadata } = args;
        const hasDbtSources =
            args.dbtModelNames !== undefined &&
            (hasAdditionalDbtSources ??
                (await this.projectDbtSourcesModel.hasSources(
                    args.projectUuid,
                )));
        const dbtModelNames = hasDbtSources ? undefined : args.dbtModelNames;
        if (
            checkRefresh &&
            agentExecutionContext.getStore()?.agentConnectionExecution
        )
            await this.assertConnectionPreAggregateRefresh(
                args.projectUuid,
                explores,
            );
        const result = await this.saveExploresAndIndexCatalog({
            ...metadata,
            connectionWarnings: [],
            saveExplores: async (summary) => {
                const [checkConnection] = this.getConnectionExploreWriteChecks(
                    args.projectUuid,
                );
                const beforeWrite: ExploreWriteCheck | undefined =
                    assertSourcePresent
                        ? async (trx, pending) => {
                              await checkConnection?.(trx, pending);
                              await assertSourcePresent(trx);
                          }
                        : checkConnection;
                const writeCheckArgs: [undefined?, ExploreWriteCheck?] =
                    beforeWrite ? [undefined, beforeWrite] : [];
                const saved = await this.projectModel.saveExploresToCache(
                    args.projectUuid,
                    explores,
                    args.complete,
                    dbtModelNames,
                    ...writeCheckArgs,
                );
                explores.forEach((explore) => summary.add(explore));
                return saved;
            },
        });
        return result.indexCatalogJobUuid;
    }

    async trackCliSourceDeploy(
        args: {
            userUuid: string;
            projectUuid: string;
            cliDeploy: CliDeploySelection;
        },
        outcome: { status: 'success' } | { status: 'error'; error: unknown },
    ): Promise<void> {
        if (args.cliDeploy.sourceUuid === null) return;
        try {
            const { organizationUuid } = await this.projectModel.getSummary(
                args.projectUuid,
            );
            const project = await this.warehouseConnectionModel.getProject(
                args.projectUuid,
            );
            const { sourceUuid } = args.cliDeploy;
            const identity = await this.projectModel.getDbtSourceIdentity(
                args.projectUuid,
            );
            const isPrimary = sourceUuid === identity.dbtSourceUuid;
            const source = isPrimary
                ? undefined
                : (
                      await this.projectDbtSourcesModel.getSourcesWithBindings(
                          args.projectUuid,
                      )
                  ).find((item) => item.projectDbtSourceUuid === sourceUuid);
            const connectionAnalytics =
                await this.getConnectionAnalyticsProperties({
                    projectUuid: args.projectUuid,
                    warehouseConnectionUuid:
                        source?.warehouseConnectionUuid ?? null,
                    warehouseType: project.originalWarehouseType,
                });
            const properties = {
                organizationId: organizationUuid,
                projectId: args.projectUuid,
                ...connectionAnalytics,
                ...(isPrimary || source
                    ? undefined
                    : {
                          warehouseConnectionId: null,
                          connectionKind: null,
                          warehouseType: null,
                      }),
                entryPoint: 'cli_source' as const,
            };
            if (outcome.status === 'success') {
                this.analytics.track({
                    userId: args.userUuid,
                    event: 'project.deployment_succeeded',
                    properties: {
                        ...properties,
                        reason: null,
                    },
                });
            } else {
                const message = getErrorMessage(outcome.error);
                let reason:
                    | 'source_not_found'
                    | 'target_mismatch'
                    | 'incomplete_source'
                    | 'other' = 'other';
                if (message.includes('selected dbt source does not belong')) {
                    reason = 'source_not_found';
                } else if (message.includes('dbt target compiles against')) {
                    reason = 'target_mismatch';
                } else if (message.includes('must send every explore')) {
                    reason = 'incomplete_source';
                }
                this.analytics.track({
                    userId: args.userUuid,
                    event: 'project.deployment_failed',
                    properties: {
                        ...properties,
                        reason,
                    },
                });
            }
        } catch {
            this.logger.warn('Failed to track CLI source deploy');
        }
    }

    private checkFirstSourceAtPublication(
        projectUuid: string,
        message?: string,
    ): (trx: Knex.Transaction) => Promise<void> {
        return async (trx) => {
            assertDeploySourceStillPresent(
                'first_source_with_dbt_connection',
                await this.projectModel.getDeploySourcePresence(
                    projectUuid,
                    null,
                    trx,
                ),
                message,
            );
        };
    }

    async saveDeployExplores(
        args: SaveCompiledExploresArgs & {
            explores: (Explore | ExploreError)[];
            cliDeploy: CliDeploySelection;
        },
        project?: Pick<
            Project,
            | 'type'
            | 'upstreamProjectUuid'
            | 'organizationUuid'
            | 'dbtConnection'
        >,
    ): Promise<string> {
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionPreAggregateRefresh(
                args.projectUuid,
                args.explores,
            );
        const { cliDeploy, ...deployArgs } = args;
        const deploy = {
            ...deployArgs,
            deploy: { complete: args.complete === true },
        };
        const connectionRoute = await this.projectModel.getConnectionRoute(
            args.projectUuid,
            { kind: 'original' },
        );
        const isComplete = args.complete === true;
        const hasAdditionalDbtSources = isComplete
            ? await this.projectDbtSourcesModel.hasSources(args.projectUuid)
            : null;
        const deployProject =
            project ?? (await this.projectModel.getSummary(args.projectUuid));
        const individualCompile =
            (!isComplete ||
                hasAdditionalDbtSources === true ||
                project?.dbtConnection.type !== DbtProjectType.NONE) &&
            (await this.isIndividualDbtSourceCompileEnabled(
                args.userUuid,
                deployProject.organizationUuid,
            ));
        const incompleteDeployError =
            'A deploy to a project with multiple connections must send every explore of its dbt source';
        const hasAdditionalSourcesForPartialDeploy =
            !isComplete &&
            individualCompile &&
            (await this.projectDbtSourcesModel.hasSources(args.projectUuid));
        if (!isComplete && individualCompile) {
            if (
                hasAdditionalSourcesForPartialDeploy &&
                (connectionRoute === 'multi' || cliDeploy.sourceUuid !== null)
            )
                throw new ParameterError(incompleteDeployError);
            if (cliDeploy.sourceUuid !== null)
                throw new ParameterError(
                    'A deploy with --source must send every explore of its dbt source',
                );
        }
        const presenceAtStart =
            individualCompile && (cliDeploy.sourceUuid !== null || !project)
                ? await this.projectModel.getDeploySourcePresence(
                      args.projectUuid,
                      cliDeploy.sourceUuid,
                  )
                : null;
        const firstSourceHadDbtConnection =
            individualCompile &&
            (project
                ? project.dbtConnection.type !== DbtProjectType.NONE
                : presenceAtStart === 'first_source_with_dbt_connection');
        const assertFirstSourcePresent = firstSourceHadDbtConnection
            ? this.checkFirstSourceAtPublication(args.projectUuid)
            : undefined;
        const canRecoverLegacyOwnership =
            firstSourceHadDbtConnection &&
            connectionRoute !== 'multi' &&
            deployProject.type !== ProjectType.PREVIEW;
        if (hasAdditionalSourcesForPartialDeploy) {
            const legacy =
                canRecoverLegacyOwnership &&
                !(await this.projectModel.hasExploreNameAllocations(
                    args.projectUuid,
                ))
                    ? await resolveLegacyPrimaryPartialDeploy(
                          {
                              projectModel: this.projectModel,
                              projectDbtSourcesModel:
                                  this.projectDbtSourcesModel,
                          },
                          args.projectUuid,
                          args.explores,
                      )
                    : null;
            if (legacy === 'needs_full_deploy')
                throw new ParameterError(
                    'This project has several sources. Run the deploy without --select to send every explore. If that deploy also fails to identify the source, refresh the project and try again.',
                );
            if (!legacy) throw new ParameterError(incompleteDeployError);
            return this.saveExploresToCacheAndIndexCatalogWithRefreshCheck(
                {
                    ...deploy,
                    explores: deploy.explores.map((explore) =>
                        stampCliDeployExplore(
                            withoutClientBindings(explore),
                            legacy.primary,
                        ),
                    ),
                },
                false,
                true,
                async (trx) => {
                    await assertFirstSourcePresent?.(trx);
                    await this.projectModel.checkLegacyDeployExploreOwners(
                        args.projectUuid,
                        legacy.owners,
                        trx,
                        'verify',
                    );
                },
            );
        }
        const { upstreamProjectUuid } = deployProject;
        const previewResolution =
            hasAdditionalDbtSources === true &&
            deployProject.type === ProjectType.PREVIEW &&
            args.dbtModelNames === undefined
                ? await resolveCliPreviewDeploy(
                      {
                          projectModel: this.projectModel,
                          projectDbtSourcesModel: this.projectDbtSourcesModel,
                          dbtSourceRefCatalogModel:
                              this.dbtSourceRefCatalogModel,
                      },
                      {
                          projectUuid: args.projectUuid,
                          upstreamProjectUuid,
                          explores: args.explores,
                          sourceUuid: cliDeploy.sourceUuid,
                      },
                  ).catch(async (error: unknown) => {
                      if (
                          individualCompile &&
                          error instanceof AmbiguousCliPreviewSourceError &&
                          upstreamProjectUuid &&
                          (await this.projectModel.getDbtConnectionType(
                              upstreamProjectUuid,
                          )) === DbtProjectType.NONE
                      ) {
                          throw new AmbiguousCliPreviewSourceError(
                              error.message,
                              {
                                  ...error.data,
                                  code: AMBIGUOUS_CLI_PREVIEW_SOURCE_CODE,
                              },
                          );
                      }
                      throw error;
                  })
                : null;
        const previewSources = previewResolution?.sourcesByPackage ?? null;
        const sourceSelection =
            hasAdditionalDbtSources === true && previewSources === null
                ? await inferCliDeploySource(
                      {
                          projectModel: this.projectModel,
                          projectDbtSourcesModel: this.projectDbtSourcesModel,
                          dbtSourceRefCatalogModel:
                              this.dbtSourceRefCatalogModel,
                          warehouseConnectionModel:
                              this.warehouseConnectionModel,
                          isIndividualDbtSourceCompileEnabled: async () =>
                              individualCompile,
                          ...(canRecoverLegacyOwnership && {
                              canRecoverLegacyOwnership: async () =>
                                  !(await this.projectModel.hasExploreNameAllocations(
                                      args.projectUuid,
                                  )),
                          }),
                          loadCompileState: async () => {
                              const configuredProject =
                                  await this.projectModel.get(args.projectUuid);
                              return loadModelSourceCompileState(
                                  {
                                      featureFlagModel: this.featureFlagModel,
                                      projectDbtSourcesModel:
                                          this.projectDbtSourcesModel,
                                  },
                                  {
                                      projectUuid: args.projectUuid,
                                      dbtConnectionType:
                                          configuredProject.dbtConnection.type,
                                      userUuid: args.userUuid,
                                      organizationUuid:
                                          configuredProject.organizationUuid,
                                      includeCliDeployedSources: true,
                                      compileSourcesIndividually:
                                          individualCompile,
                                  },
                              );
                          },
                      },
                      {
                          projectUuid: args.projectUuid,
                          explores: args.explores,
                          dbtModelNames: args.dbtModelNames,
                          cliDeploy,
                      },
                  )
                : null;
        if (connectionRoute !== 'multi' && hasAdditionalDbtSources !== true) {
            const hasAllocations =
                await this.projectModel.hasExploreNameAllocations(
                    args.projectUuid,
                );
            const stampPartialDeploy = !isComplete && individualCompile;
            const savedModelNames =
                hasAllocations && stampPartialDeploy
                    ? await this.projectModel.getPlainPrimaryExploreModelNames(
                          args.projectUuid,
                      )
                    : null;
            if (
                !hasAllocations ||
                (savedModelNames &&
                    args.explores.every((explore) =>
                        savedModelNames.has(
                            explore.preAggregateSource?.sourceExploreName ??
                                explore.baseTable ??
                                explore.name,
                        ),
                    ))
            ) {
                const identity = stampPartialDeploy
                    ? await this.projectModel.getDbtSourceIdentity(
                          args.projectUuid,
                      )
                    : null;
                return this.saveExploresToCacheAndIndexCatalogWithRefreshCheck(
                    identity
                        ? {
                              ...deploy,
                              explores: deploy.explores.map((explore) =>
                                  isUserManagedExplore(explore)
                                      ? explore
                                      : stampCliDeployExplore(
                                            explore,
                                            identity,
                                        ),
                              ),
                          }
                        : deploy,
                    false,
                    individualCompile ? false : hasAdditionalDbtSources,
                    assertFirstSourcePresent,
                );
            }
        }
        if (args.complete !== true) {
            throw new ParameterError(incompleteDeployError);
        }
        const previewSourceUuids = previewResolution?.sourceUuids ?? [];
        if (
            previewSources &&
            previewSourceUuids.length > 1 &&
            cliDeploy.sourceUuid === null &&
            cliDeploy.target !== null
        ) {
            const targets = await Promise.allSettled(
                previewSourceUuids.map((sourceUuid) =>
                    resolveCliDeploySource(
                        {
                            projectModel: this.projectModel,
                            projectDbtSourcesModel: this.projectDbtSourcesModel,
                            warehouseConnectionModel:
                                this.warehouseConnectionModel,
                        },
                        args.projectUuid,
                        { ...cliDeploy, sourceUuid },
                    ),
                ),
            );
            if (!targets.some((target) => target.status === 'fulfilled')) {
                const failed = targets.find(
                    (target) => target.status === 'rejected',
                );
                if (failed?.status === 'rejected') throw failed.reason;
            }
        }
        let selection = cliDeploy;
        if (sourceSelection)
            selection = {
                ...cliDeploy,
                sourceUuid: sourceSelection.sourceUuid,
            };
        else if (
            previewSources &&
            cliDeploy.sourceUuid === null &&
            previewSourceUuids.length === 1
        ) {
            selection = { ...cliDeploy, sourceUuid: previewSourceUuids[0] };
        }
        const projectDbtSourceUuid =
            previewSources &&
            previewSourceUuids.length > 1 &&
            cliDeploy.sourceUuid === null
                ? null
                : await resolveCliDeploySource(
                      {
                          projectModel: this.projectModel,
                          projectDbtSourcesModel: this.projectDbtSourcesModel,
                          warehouseConnectionModel:
                              this.warehouseConnectionModel,
                      },
                      args.projectUuid,
                      selection,
                  );
        const sourcePresence = individualCompile
            ? await Promise.all(
                  (previewSources
                      ? previewSourceUuids
                      : [projectDbtSourceUuid]
                  ).map(async (sourceUuid) => {
                      const presence =
                          sourceUuid === cliDeploy.sourceUuid && presenceAtStart
                              ? presenceAtStart
                              : await this.projectModel.getDeploySourcePresence(
                                    args.projectUuid,
                                    sourceUuid,
                                );
                      return {
                          sourceUuid,
                          presence:
                              firstSourceHadDbtConnection &&
                              presence === 'first_source_without_dbt_connection'
                                  ? ('first_source_with_dbt_connection' as const)
                                  : presence,
                      };
                  }),
              )
            : [];
        const { explores: uploadedExplores, ...metadata } = deploy;
        const uploadedExploreCount = uploadedExplores.length;
        const explores = sourceSelection?.explores ?? uploadedExplores;
        const sourceDeploy = previewSources
            ? await this.multiConnectionCompiler.preparePreviewDeploy({
                  projectUuid: args.projectUuid,
                  explores: explores.map(withoutClientBindings),
                  sourcesByPackage: previewSources,
                  sourceAliases: previewResolution!.sourceAliases,
              })
            : await this.multiConnectionCompiler.prepareSourceDeploy({
                  projectUuid: args.projectUuid,
                  projectDbtSourceUuid,
                  explores: explores.map(withoutClientBindings),
              });
        const checkDeploySources: StagedExploreWriteCheck = async (trx) => {
            await Promise.all(
                sourcePresence.map(async ({ sourceUuid, presence }) =>
                    assertDeploySourceStillPresent(
                        presence,
                        await this.projectModel.getDeploySourcePresence(
                            args.projectUuid,
                            sourceUuid,
                            trx,
                        ),
                    ),
                ),
            );
        };
        if (sourceDeploy.naming) {
            const legacyOwners = sourceSelection?.legacyOwners;
            if (sourcePresence.length || legacyOwners) {
                sourceDeploy.naming.beforeAllocate = async (trx, saveUuid) => {
                    await checkDeploySources(trx, saveUuid);
                    if (legacyOwners)
                        await this.projectModel.checkLegacyDeployExploreOwners(
                            args.projectUuid,
                            legacyOwners,
                            trx,
                            'stamp',
                        );
                };
            }
            const { onPublished } = sourceDeploy.naming;
            sourceDeploy.naming.onPublished = (published) => {
                onPublished?.(published);
                uploadedExplores.splice(
                    0,
                    uploadedExplores.length,
                    ...published,
                );
                if (explores !== uploadedExplores)
                    explores.splice(0, explores.length, ...published);
            };
        }
        const result = await this.saveExploresAndIndexCatalog({
            ...metadata,
            deploy: {
                ...sourceDeploy.deployedSource,
                selection: cliDeploy.sourceUuid !== null ? 'named' : 'inferred',
                complete: true,
            },
            connectionWarnings: sourceDeploy.naming?.warnings ?? [],
            readSavedExploreNames: true,
            saveExplores: async (summary) => {
                let writeChecks = this.getConnectionStagedWriteChecks(
                    args.projectUuid,
                );
                if (
                    sourcePresence.length ||
                    sourceSelection ||
                    previewSources
                ) {
                    const [checkWrite] = writeChecks;
                    writeChecks = [
                        async (trx, saveUuid) => {
                            await checkWrite?.(trx, saveUuid);
                            if (!sourceDeploy.naming)
                                await checkDeploySources(trx, saveUuid);
                            if (!sourceSelection && !previewSources) return;
                            await this.projectModel.assertSourceDeployOwnership(
                                args.projectUuid,
                                sourceSelection?.sourceUuid ?? null,
                                saveUuid,
                                trx,
                                previewResolution === null &&
                                    cliDeploy.sourceUuid !== null,
                                previewResolution ?? undefined,
                            );
                        },
                    ];
                }
                const saved = await this.multiConnectionCompiler.save(
                    args.projectUuid,
                    sourceDeploy,
                    ...writeChecks,
                );
                explores.forEach((explore) => summary.add(explore));
                return saved;
            },
        });
        if (previewSources) {
            this.logger.info('cli.deploy.preview_sources_inferred', {
                projectUuid: args.projectUuid,
                dbtSourceUuids: previewSourceUuids,
                method: 'preview_package_match',
                uploadedExploreCount,
            });
        }
        if (sourceSelection) {
            this.logger.info(
                sourceSelection.method === 'explicit'
                    ? 'cli.deploy.source_selected'
                    : 'cli.deploy.source_inferred',
                {
                    projectUuid: args.projectUuid,
                    dbtSourceUuid: sourceSelection.sourceUuid,
                    method: sourceSelection.method,
                    uploadedExploreCount,
                    droppedExploreCount: sourceSelection.droppedExploreCount,
                },
            );
            if (sourceSelection.droppedExploreCount > 0) {
                this.logger.warn(
                    'CLI deploy dropped explores from other dbt sources',
                    {
                        projectUuid: args.projectUuid,
                        dbtSourceUuid: sourceSelection.sourceUuid,
                        droppedExploreCount:
                            sourceSelection.droppedExploreCount,
                    },
                );
            }
        }
        return result.indexCatalogJobUuid;
    }

    private async saveExploresKeepingExtraConnections(
        args: SaveCompiledExploresArgs & {
            explores: (Explore | ExploreError)[];
        },
    ): Promise<void> {
        const { explores, ...metadata } = args;
        const warehouseConnectionUuids =
            await this.warehouseConnectionIdentityModel.getExtraConnectionUuids(
                args.projectUuid,
            );
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionPreAggregateRefresh(
                args.projectUuid,
                explores,
            );
        await this.saveExploresAndIndexCatalog({
            ...metadata,
            connectionWarnings: [],
            saveExplores: async (summary) => {
                const saved = await this.multiConnectionCompiler.save(
                    args.projectUuid,
                    {
                        exploreStream: (async function* webhookExplores() {
                            yield* explores;
                        })(),
                        bindingOf: () => null,
                        carry: {
                            kind: 'connections',
                            warehouseConnectionUuids,
                        },
                        persistArtifacts: async () => {},
                    },
                    ...this.getConnectionStagedWriteChecks(args.projectUuid),
                );
                explores.forEach((explore) => summary.add(explore));
                return saved;
            },
        });
    }

    private async saveExploreStreamToCacheAndIndexCatalog(
        args: Omit<SaveCompiledExploresArgs, 'complete'> & {
            exploreStream: AsyncIterable<Explore | ExploreError>;
            onCompiled?: (summary: ExploreCompilationSummary) => void;
            multiConnection: PreparedMultiConnectionSave | null;
            exploreNaming?: ExploreNaming;
            writeProjectContextAfterNaming?: WriteProjectContextAfterNaming;
            beforeWrite?: StagedExploreWriteCheck;
        },
    ) {
        const {
            exploreStream: incomingStream,
            onCompiled,
            multiConnection: preparedMultiConnection,
            exploreNaming,
            connectionWarnings = [],
            failedDbtSourceUuids = [],
            skippedSources = [],
            compiledSources,
            writeProjectContextAfterNaming,
            beforeWrite,
            ...metadata
        } = args;
        const multiConnection =
            preparedMultiConnection ??
            (exploreNaming
                ? {
                      exploreStream: incomingStream,
                      bindingOf: () => null,
                      carry: {
                          kind: 'connections' as const,
                          warehouseConnectionUuids: [],
                          ...(failedDbtSourceUuids.length > 0
                              ? { dbtSourceUuids: failedDbtSourceUuids }
                              : {}),
                      },
                      naming: exploreNaming,
                      warnings: exploreNaming.warnings,
                      persistArtifacts: async () => {},
                  }
                : null);
        const publishedWarnings = [
            ...connectionWarnings,
            ...(multiConnection?.warnings ?? []),
        ];
        const exploreStream = agentExecutionContext.getStore()
            ?.agentConnectionExecution
            ? await this.prepareConnectionExploreStream(
                  args.projectUuid,
                  incomingStream,
              )
            : incomingStream;
        const saving = this.saveExploresAndIndexCatalog({
            ...metadata,
            complete: true,
            connectionWarnings: publishedWarnings,
            skippedSources: [
                ...skippedSources,
                ...(multiConnection?.skippedSources ?? []),
            ],
            compiledSources:
                compiledSources ?? preparedMultiConnection?.compiledSources,
            saveExplores: async (summary) => {
                const [checkConnection] = this.getConnectionStagedWriteChecks(
                    args.projectUuid,
                );
                const publicationCheck: StagedExploreWriteCheck | undefined =
                    beforeWrite
                        ? async (trx, saveUuid) => {
                              await checkConnection?.(trx, saveUuid);
                              await beforeWrite(trx, saveUuid);
                          }
                        : checkConnection;
                async function* observedExplores() {
                    for await (const explore of exploreStream) {
                        if (!multiConnection?.naming)
                            summary.add(explore, onCompiled !== undefined);
                        yield explore;
                    }
                    if (!multiConnection?.naming) onCompiled?.(summary);
                }
                if (multiConnection) {
                    let publishedExplores: (Explore | ExploreError)[] = [];
                    const saved = await this.multiConnectionCompiler.save(
                        args.projectUuid,
                        {
                            ...multiConnection,
                            ...(multiConnection.naming
                                ? {
                                      naming: {
                                          ...multiConnection.naming,
                                          onPublished: (published, save) => {
                                              publishedExplores = published;
                                              multiConnection.naming?.onPublished?.(
                                                  published,
                                                  save,
                                              );
                                              if (save)
                                                  summary.recordSave(save);
                                              published.forEach((explore) =>
                                                  summary.add(
                                                      explore,
                                                      onCompiled !== undefined,
                                                  ),
                                              );
                                              onCompiled?.(summary);
                                          },
                                      },
                                  }
                                : {}),
                            exploreStream: observedExplores(),
                            ...(agentExecutionContext.getStore()
                                ?.agentConnectionExecution
                                ? { persistArtifacts: async () => {} }
                                : {}),
                        },
                        ...(publicationCheck
                            ? ([publicationCheck] as const)
                            : []),
                    );
                    await writeProjectContextAfterNaming?.(publishedExplores);
                    publishedWarnings.splice(
                        0,
                        publishedWarnings.length,
                        ...connectionWarnings,
                        ...multiConnection.warnings,
                    );
                    return saved;
                }
                throwIfCompileAborted();
                const saved = await this.projectModel.saveExploreStreamToCache(
                    args.projectUuid,
                    observedExplores(),
                    publicationCheck,
                    failedDbtSourceUuids,
                );
                await writeProjectContextAfterNaming?.([]);
                return saved;
            },
        });
        if (
            multiConnection &&
            agentExecutionContext.getStore()?.agentConnectionExecution
        ) {
            const result = await saving;
            await this.assertAgentConnectionEffect(
                args.projectUuid,
                'compileProject',
            );
            await multiConnection.persistArtifacts({ exploresCommitted: true });
            return result;
        }
        return saving;
    }

    private async saveExploresAndIndexCatalog(
        args: SaveCompiledExploresArgs & {
            saveExplores: (
                summary: ExploreCompilationSummary,
            ) => Promise<SavedExplores>;
            connectionWarnings: string[];
            readSavedExploreNames?: boolean;
        },
    ) {
        const {
            userUuid,
            projectUuid,
            saveExplores,
            connectionWarnings,
            compilationSource,
            jobUuid,
            requestMethod,
            projectConfigDefaults,
            cliVersion,
            complete,
            readSavedExploreNames = false,
            skippedSources = [],
            compiledSources,
            deploy,
        } = args;
        const summary = new ExploreCompilationSummary(skippedSources.length);
        const prevCatalogItemsWithTags =
            await this.catalogModel.getCatalogItemsWithTags(projectUuid, {
                onlyTagged: true, // We only need the tagged catalog items
                includeYamlTags: false, // we don't need the yaml tags as they are being recreated by the indexCatalog job
            });

        const prevCatalogItemsWithIcons =
            await this.catalogModel.getCatalogItemsWithIcons(projectUuid);

        const prevMetricTreeEdges =
            await this.catalogModel.getAllMetricsTreeEdges(projectUuid);

        const prevMetricsTreeNodes =
            await this.catalogModel.getAllMetricsTreeNodes(projectUuid);

        // Best-effort: capture the explore names already in cache so we can
        // emit an added/removed diff after the new explores are written
        // (PROD-5931). Wrapped because this fetch must never interrupt the
        // compile flow if the DB has a transient error.
        let previousExploreNames: string[] | null = null;
        try {
            previousExploreNames =
                await this.projectModel.getCachedExploreNames(projectUuid);
        } catch (err) {
            this.logger.warn('compile.completed previous-names fetch failed', {
                projectUuid,
                err: err instanceof Error ? err.message : String(err),
            });
        }

        const connectionProject = agentExecutionContext.getStore()
            ?.agentConnectionExecution
            ? await this.projectModel.getSummary(projectUuid)
            : null;
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'compileProject',
            );
        throwIfCompileAborted();
        const { cachedExploreUuids, ...savedExplores } =
            await saveExplores(summary);
        summary.recordSave(savedExplores);
        markCompilePublished();
        const connectionIndexCatalogJob = connectionProject
            ? await this.schedulerClient.indexCatalog({
                  projectUuid,
                  userUuid,
                  organizationUuid: connectionProject.organizationUuid,
                  prevCatalogItemsWithTags,
                  prevCatalogItemsWithIcons,
                  prevMetricTreeEdges,
                  prevMetricsTreeNodes,
              })
            : null;
        const { organizationUuid } =
            connectionProject ??
            (await this.projectModel.getSummary(projectUuid));

        this.logger.info(
            `Saved ${cachedExploreUuids.length} explores to cache for project ${projectUuid}`,
        );

        // Wide observability event for explore lifecycle. Pair with the
        // `dashboard.loaded` event to correlate "table removed at T1" with
        // "dashboard loaded with stale reference at T2".
        try {
            const NAME_SAMPLE_CAP = 50;
            const reconciled = complete || args.dbtModelNames !== undefined;
            const newNames =
                args.dbtModelNames !== undefined || readSavedExploreNames
                    ? await this.projectModel.getCachedExploreNames(projectUuid)
                    : (savedExplores.exploreNames ?? summary.names);
            const previousNameSet = new Set(previousExploreNames ?? []);
            const newNameSet = new Set(newNames);
            const removed = reconciled
                ? (previousExploreNames ?? []).filter(
                      (name) => !newNameSet.has(name),
                  )
                : [];
            const added = newNames.filter((name) => !previousNameSet.has(name));
            const resultingExploreCount = reconciled
                ? newNameSet.size
                : new Set([...(previousExploreNames ?? []), ...newNames]).size;

            this.logger.info('compile.completed', {
                projectUuid,
                organizationUuid,
                jobUuid: jobUuid ?? null,
                compilationSource,
                requestMethod: requestMethod ?? null,
                cliVersion: cliVersion ?? null,
                // null distinguishes "fetch failed" from "no previous explores"
                previousExploreCount: previousExploreNames?.length ?? null,
                newExploreCount: resultingExploreCount,
                addedExploreCount:
                    previousExploreNames === null ? null : added.length,
                removedExploreCount:
                    previousExploreNames === null ? null : removed.length,
                addedExploreNames:
                    previousExploreNames === null
                        ? null
                        : added.slice(0, NAME_SAMPLE_CAP),
                removedExploreNames:
                    previousExploreNames === null
                        ? null
                        : removed.slice(0, NAME_SAMPLE_CAP),
            });
        } catch (err) {
            this.logger.warn('compile.completed log failed', {
                projectUuid,
                err: err instanceof Error ? err.message : String(err),
            });
        }

        const skippedSourcesFailRefresh =
            skippedSources.length > 0
                ? compiledSources?.strategy === 'individual_sources'
                : undefined;
        const compilationReport = summary.historyReport({
            connectionWarnings,
            skippedSources,
            compiledSources,
            deploy,
            failsRefresh: skippedSourcesFailRefresh,
            cliVersion,
        });
        const skippedJoins =
            compiledSources?.strategy === 'individual_sources'
                ? summary.getSkippedJoinWarnings()
                : [];
        const project = await this.projectModel.get(projectUuid);

        Logger.info('compile.case_sensitive_resolution', {
            projectUuid,
            organizationUuid,
            compilationSource,
            cliVersion: cliVersion ?? null,
            projectDefault: projectConfigDefaults?.case_sensitive ?? null,
            exploreCount: summary.report.totalExploresCount,
            exploresWithFlag: summary.caseSensitiveExplores,
            dimensionsWithFlag: summary.caseSensitiveDimensions,
        });

        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'compileProject',
            );
        await this.projectCompileLogModel.insert({
            projectUuid,
            jobUuid: jobUuid ?? null,
            userUuid,
            organizationUuid,
            compilationSource,
            dbtConnectionType: project.dbtConnection.type,
            requestMethod: requestMethod ?? null,
            warehouseType: project.warehouseConnection?.type ?? null,
            report: compilationReport,
        });

        this.logger.info(
            `Inserted compilation log for project ${projectUuid}: ${compilationReport.totalExploresCount} explores, ${compilationReport.errorExploresCount} errors`,
        );

        const indexCatalogJob =
            connectionIndexCatalogJob ??
            (await this.schedulerClient.indexCatalog({
                projectUuid,
                userUuid,
                organizationUuid,
                prevCatalogItemsWithTags,
                prevCatalogItemsWithIcons,
                prevMetricTreeEdges,
                prevMetricsTreeNodes,
            }));

        if (isPreAggregatesEnabled(this.lightdashConfig)) {
            await this.syncAndEnqueuePreAggregateMaterializations({
                projectUuid,
                organizationUuid,
                userUuid,
                skipMaterialization: project.type === ProjectType.PREVIEW,
            });
        }

        return {
            indexCatalogJobUuid: indexCatalogJob,
            errorCount: summary.report.errorExploresCount,
            total: summary.report.totalExploresCount,
            ...(connectionWarnings.length > 0 ? { connectionWarnings } : {}),
            ...(skippedJoins.length > 0 ? { skippedJoins } : {}),
            ...(skippedSourcesFailRefresh !== undefined
                ? { skippedSources, skippedSourcesFailRefresh }
                : {}),
        };
    }

    async getProject(projectUuid: string, account: Account): Promise<Project> {
        const project = await this.projectModel.get(projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);
        const auditedAbility = this.createAuditedAbility(account);
        const projectSubject = subject('Project', {
            organizationUuid: project.organizationUuid,
            projectUuid,
            exploreNames:
                isJwtUser(account) && account.access.content.type === 'chart'
                    ? account.access.content.explores
                    : undefined,
        });
        if (auditedAbility.cannot('view', projectSubject)) {
            throw new ForbiddenError();
        }

        if (account.isJwtUser()) {
            return pickEmbedProject(project);
        }

        if (auditedAbility.cannot('update', projectSubject)) {
            return {
                ...project,
                dbtConnection: omitDbtEnvironment(project.dbtConnection),
            };
        }

        return project;
    }

    async assertAnalyticsProjectAccess(
        account: Account | SessionUser,
        project: Pick<
            Project,
            'provisioningSource' | 'organizationUuid' | 'projectUuid'
        >,
    ): Promise<void> {
        if (project.provisioningSource !== 'analytics') return;
        const organizationUuid =
            'organization' in account
                ? account.organization.organizationUuid
                : account.organizationUuid;
        if (organizationUuid !== project.organizationUuid) {
            throw new ForbiddenError(
                'Analytics project belongs to another organization',
            );
        }
        await assertAnalyticsProjectEnabled(this.isAnalyticsProjectEnabled);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'view',
                subject('SystemAnalytics', {
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                }),
            ) &&
            ability.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: project.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'Managed analytics requires the View managed analytics permission',
            );
        }
    }

    // Reading analytics does not grant provisioning, content sync or deletion.
    async assertAnalyticsProjectAdministration(
        user: SessionUser,
    ): Promise<void> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        await assertAnalyticsProjectEnabled(this.isAnalyticsProjectEnabled);
        if (
            this.createAuditedAbility(user).cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: user.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'Managing analytics requires organization administration access',
            );
        }
    }

    async getMergedManifest(
        account: Account,
        projectUuid: string,
    ): Promise<Buffer> {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('DeployProject', {
                    projectUuid,
                    organizationUuid: project.organizationUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                    type: project.type,
                    createdByUserUuid: project.createdByUserUuid,
                    metadata: {
                        projectUuid,
                        projectName: project.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError(
                getDeployRefusalMessage(
                    getDeployRefusalActor(account),
                    project,
                ),
            );
        }
        return this.projectModel.getMergedManifest(projectUuid);
    }

    private async getUpstreamProjectUuid(
        projectUuid: string,
        account: Account,
    ): Promise<string> {
        const { organizationUuid, upstreamProjectUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (!upstreamProjectUuid) {
            throw new ParameterError(
                'Project is not a preview and has no upstream project to compare against',
            );
        }
        await this.getViewableUpstreamProject(
            account,
            organizationUuid,
            upstreamProjectUuid,
        );
        return upstreamProjectUuid;
    }

    /**
     * An upstream link is trusted by previews, promotion and the upstream
     * diff, so it must name a project in the same organization that the
     * caller can view.
     */
    private async getViewableUpstreamProject(
        account: Account | SessionUser,
        organizationUuid: string,
        upstreamProjectUuid: string,
    ): Promise<ProjectSummary> {
        const upstream =
            await this.projectModel.getSummary(upstreamProjectUuid);
        if (
            upstream.organizationUuid !== organizationUuid ||
            this.createAuditedAbility(account).cannot(
                'view',
                subject('Project', {
                    organizationUuid: upstream.organizationUuid,
                    projectUuid: upstream.projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                "You don't have access to the upstream project",
            );
        }
        return upstream;
    }

    /**
     * Field-level diff of a preview against its upstream, computed in SQL over
     * `catalog_search`. Detects added/removed fields and label changes; misses
     * SQL-only changes.
     */
    async getUpstreamDiff(
        projectUuid: string,
        account: Account,
    ): Promise<ApiUpstreamDiffResults> {
        const upstreamProjectUuid = await this.getUpstreamProjectUuid(
            projectUuid,
            account,
        );
        const fields = await this.catalogModel.getUpstreamDiff(
            projectUuid,
            upstreamProjectUuid,
        );
        return { upstreamProjectUuid, fields };
    }

    async getDatabricksOAuthConfigForProject(
        projectUuid: string,
        account: Account,
    ): Promise<{
        projectName: string;
        serverHostName: string;
        userOauthClientId: string | null;
    }> {
        const project = await this.getProject(projectUuid, account);
        const credentials =
            await this.projectModel.getWarehouseCredentialsForBinding(
                projectUuid,
                {
                    kind: 'original',
                },
            );
        if (credentials.type !== WarehouseTypes.DATABRICKS) {
            throw new ParameterError(
                'Project is not configured with Databricks credentials',
            );
        }
        return {
            projectName: project.name,
            serverHostName: credentials.serverHostName,
            userOauthClientId:
                getProjectDatabricksUserOauthClientId(credentials),
        };
    }

    /**
     * Signing in with an OAuth client that is not saved on the project is how
     * an admin tries a client out, so it needs the right to configure one.
     */
    async assertCanUseUnsavedDatabricksOauthClient(
        account: Account,
        projectUuid: string | undefined,
    ): Promise<void> {
        assertIsAccountWithOrg(account);
        const ability = this.createAuditedAbility(account);
        if (projectUuid === undefined) {
            if (
                ability.cannot(
                    'create',
                    subject('Project', {
                        organizationUuid: account.organization.organizationUuid,
                        type: ProjectType.DEFAULT,
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            return;
        }
        const project = await this.projectModel.getSummary(projectUuid);
        if (
            ability.cannot(
                'update',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                    type: project.type,
                    createdByUserUuid: project.createdByUserUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
    }

    private async copyPreviewDbtSources({
        upstreamProjectUuid,
        previewProjectUuid,
        warehouseConnectionUuidMap,
        copyExploreNames = false,
        isCliPreview = false,
    }: {
        upstreamProjectUuid: string;
        previewProjectUuid: string;
        warehouseConnectionUuidMap: ReadonlyMap<string, string>;
        copyExploreNames?: boolean;
        isCliPreview?: boolean;
    }): Promise<void> {
        const copyCliExplores = copyExploreNames && isCliPreview;
        const copyAllSourceExplores =
            copyCliExplores &&
            (await this.projectModel.getDbtConnectionType(
                upstreamProjectUuid,
            )) === DbtProjectType.NONE;
        const options: [PreviewSourceCopyOptions] | [] = copyExploreNames
            ? [
                  {
                      copyExploreNames: true,
                      ...(copyCliExplores && { copyCliExplores: true }),
                      ...(copyAllSourceExplores && {
                          copyAllSourceExplores: true,
                      }),
                  },
              ]
            : [];
        if (
            (await this.projectModel.getConnectionRoute(upstreamProjectUuid, {
                kind: 'original',
            })) === 'multi'
        ) {
            await this.projectDbtSourcesModel.copySourcesWithConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
                warehouseConnectionUuidMap,
                ...options,
            );
            await this.projectDbtSourcesModel.copyPrimarySourceBindingWithConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
                warehouseConnectionUuidMap,
            );
            return;
        }
        await this.projectDbtSourcesModel.copySources(
            upstreamProjectUuid,
            previewProjectUuid,
            ...options,
        );
    }

    private async copyConnectionsFromMultiUpstream(
        upstreamProjectUuid: string,
        previewProjectUuid: string,
    ): Promise<WarehouseConnectionMap | null> {
        if (
            (await this.projectModel.getConnectionRoute(upstreamProjectUuid, {
                kind: 'original',
            })) !== 'multi'
        ) {
            return null;
        }
        return this.warehouseConnectionIdentityModel.copyConnectionsToPreview(
            upstreamProjectUuid,
            previewProjectUuid,
        );
    }

    private async getMultiUpstreamExplores(
        upstreamProjectUuid: string,
        previewProjectUuid: string,
    ): Promise<PreparedMultiConnectionSave | null> {
        if (
            (await this.projectModel.getConnectionRoute(upstreamProjectUuid, {
                kind: 'original',
            })) !== 'multi'
        ) {
            return null;
        }
        const [connectionMap, upstreamExplores] = await Promise.all([
            this.warehouseConnectionIdentityModel.getPreviewConnectionMap(
                upstreamProjectUuid,
                previewProjectUuid,
            ),
            this.warehouseConnectionIdentityModel.getExploresWithBindings(
                upstreamProjectUuid,
            ),
        ]);
        const bindings = new Map(
            upstreamExplores.map(({ explore, warehouseConnectionUuid }) => [
                explore.name,
                connectionMap.remap(warehouseConnectionUuid),
            ]),
        );
        if (
            (await this.projectModel.getConnectionRoute(previewProjectUuid, {
                kind: 'original',
            })) !== 'multi'
        ) {
            return null;
        }
        return {
            exploreStream: (async function* upstreamStream() {
                yield* upstreamExplores.map(({ explore }) => explore);
            })(),
            bindingOf: (exploreName) => bindings.get(exploreName) ?? null,
            carry: { kind: 'connections', warehouseConnectionUuids: [] },
            persistArtifacts: async () => {},
            warnings: [],
        };
    }

    async createWithoutCompile(
        user: SessionUser,
        data: CreateProjectOptionalCredentials,
        method: RequestMethod,
        internalProvisioning?: InternalProvisioning,
        previewCopy:
            | { mode: 'sync' }
            | {
                  mode: 'async';
                  compile: CopyPreviewContentPayload['compile'];
              } = { mode: 'sync' },
    ): Promise<ApiCreateProjectResults> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        ProjectService.assertTrainingTypeIsInternal(
            data.type,
            internalProvisioning,
        );
        await this.validateProjectCreationPermissions(
            user,
            data,
            internalProvisioning,
        );
        ProjectService.assertEmbeddedCredentialsAreInternal(
            data.warehouseConnection,
            internalProvisioning,
        );
        ProjectService.assertPersistableSnowflakeAuthentication(
            data.warehouseConnection,
        );
        ProjectService.assertSupportedBigqueryKeyfile(data.warehouseConnection);

        ProjectService.assertOrganizationWarehouseCredentialsRemoved(data);
        if (
            data.type === ProjectType.PREVIEW &&
            data.upstreamProjectUuid &&
            data.dbtConnection.type === DbtProjectType.NONE &&
            (await this.projectModel.getPrimaryDbtSourceBinding(
                data.upstreamProjectUuid,
            )) !== null
        ) {
            throw new ParameterError(
                PREVIEW_CANNOT_KEEP_FIRST_SOURCE_BINDING_MESSAGE,
            );
        }

        const newProjectData = data;
        ProjectService.validateDbtEnvironmentVariables(
            newProjectData.dbtConnection,
        );
        newProjectData.dbtConnection =
            await this.resolveGithubInstallationForSave(
                newProjectData.dbtConnection,
                user.organizationUuid,
            );

        if (
            newProjectData.type === ProjectType.PREVIEW &&
            data.copyWarehouseConnectionFromUpstreamProject &&
            data.upstreamProjectUuid
        ) {
            newProjectData.warehouseConnection =
                await this.projectModel.getWarehouseCredentialsForBinding(
                    data.upstreamProjectUuid,
                    { kind: 'original' },
                );
        } else if (
            newProjectData.type === ProjectType.PREVIEW &&
            data.upstreamProjectUuid &&
            data.warehouseConnection &&
            !data.copyWarehouseConnectionFromUpstreamProject
        ) {
            // When creating a preview from CLI with credentials, merge with upstream credentials
            // to preserve advanced settings like requireUserCredentials
            const upstreamCredentials =
                await this.projectModel.getWarehouseCredentialsForBinding(
                    data.upstreamProjectUuid,
                    { kind: 'original' },
                );
            if (upstreamCredentials) {
                const inherited =
                    await this.inheritTrustedUpstreamSshTunnelPrivateKey(
                        {
                            warehouseConnection: mergeWarehouseCredentials(
                                upstreamCredentials,
                                data.warehouseConnection,
                                await this.getPreviewCredentialMergeOptions(
                                    user.organizationUuid,
                                ),
                            ),
                        },
                        {
                            organizationUuid: user.organizationUuid,
                            upstreamProjectUuid: data.upstreamProjectUuid,
                        },
                        upstreamCredentials,
                    );
                newProjectData.warehouseConnection =
                    inherited.warehouseConnection;
            }
        }

        // Re-check after the copy/merge above: the guard at the top only saw
        // the credentials the caller sent, and a preview can inherit embedded
        // ones from its upstream project without ever naming them.
        ProjectService.assertEmbeddedCredentialsAreInternal(
            newProjectData.warehouseConnection,
            internalProvisioning,
        );
        if (newProjectData.warehouseConnection) {
            assertOptionalUserCredentialsHaveSharedCredentials(
                newProjectData.warehouseConnection,
            );
        }
        const createProject: CreateProjectOptionalCredentials =
            hasWarehouseCredentials(newProjectData)
                ? await this._resolveWarehouseClientCredentials(
                      newProjectData,
                      user.userUuid,
                      user.organizationUuid,
                  )
                : newProjectData;

        const projectUuid =
            await this.projectModel.createWithOptionalCredentials(
                user.userUuid,
                user.organizationUuid,
                createProject,
                internalProvisioning?.source === 'analytics'
                    ? null
                    : await this.getPreviewExpiresAt(
                          createProject.type,
                          createProject.upstreamProjectUuid,
                          createProject.expiresInHours,
                      ),
                internalProvisioning?.source,
            );

        if (
            createProject.type === ProjectType.PREVIEW &&
            createProject.upstreamProjectUuid
        ) {
            const { enabled: compileSourcesIndividually } =
                await this.featureFlagModel.get({
                    featureFlagId: FeatureFlags.IndividualDbtSourceCompile,
                    user: {
                        userUuid: user.userUuid,
                        organizationUuid: user.organizationUuid,
                    },
                });
            const connectionMap = await this.copyConnectionsFromMultiUpstream(
                createProject.upstreamProjectUuid,
                projectUuid,
            );
            await this.copyPreviewDbtSources({
                upstreamProjectUuid: createProject.upstreamProjectUuid,
                previewProjectUuid: projectUuid,
                warehouseConnectionUuidMap: connectionMap?.uuids ?? new Map(),
                copyExploreNames: compileSourcesIndividually,
                isCliPreview:
                    method === RequestMethod.CLI ||
                    method === RequestMethod.CLI_CI,
            });
            if (
                compileSourcesIndividually &&
                method === RequestMethod.WEB_APP &&
                createProject.dbtConnection.type === DbtProjectType.NONE &&
                (await this.projectDbtSourcesModel.hasServerCompiledSources(
                    projectUuid,
                ))
            ) {
                await this.projectModel.copyProjectCliExploresToPreview(
                    createProject.upstreamProjectUuid,
                    projectUuid,
                );
            }
            if (createProject.warehouseConnection) {
                await this.recordPreviewCredentialOwnership({
                    previewProjectUuid: projectUuid,
                    upstreamProjectUuid: createProject.upstreamProjectUuid,
                    previewCredentials: createProject.warehouseConnection,
                });
            }
        }

        // Do not give this user admin permissions on this new project,
        // as it could be an interactive viewer creating a preview
        // and we don't want to allow users to acces sql runner or leak admin data
        await this.trackProjectCreated(
            createProject,
            projectUuid,
            user,
            method,
            internalProvisioning?.source ?? null,
        );

        await this.runPostProjectCreationProvisioning(
            user,
            projectUuid,
            createProject.type,
            internalProvisioning?.source,
        );

        // For preview projects: if the upstream requires user warehouse credentials
        // and the request includes CLI-obtained tokens, create user warehouse
        // credentials so the user doesn't have to re-authenticate in the UI
        if (
            createProject.type === ProjectType.PREVIEW &&
            createProject.warehouseConnection?.requireUserCredentials
        ) {
            try {
                const { warehouseConnection } = createProject;
                const warehouseType = warehouseConnection.type;
                switch (warehouseType) {
                    case WarehouseTypes.DATABRICKS: {
                        if (!warehouseConnection.refreshToken) break;
                        const policy = await resolvePersonalCredentialPolicy(
                            this.featureFlagModel,
                            {
                                organizationUuid: user.organizationUuid,
                                userUuid: user.userUuid,
                            },
                        );
                        const userWarehouseCredentialsUuid =
                            await this.userWarehouseCredentialsModel.create(
                                user.userUuid,
                                {
                                    name: `Databricks (${warehouseConnection.serverHostName || createProject.name})`,
                                    credentials: {
                                        type: WarehouseTypes.DATABRICKS,
                                        authenticationType:
                                            DatabricksAuthenticationType.OAUTH_U2M,
                                        refreshToken:
                                            warehouseConnection.refreshToken,
                                        oauthClientId:
                                            warehouseConnection.oauthClientId,
                                        ...(policy.strictPersonalOverlay
                                            ? {
                                                  serverHostName:
                                                      warehouseConnection.serverHostName,
                                              }
                                            : {}),
                                    },
                                },
                                policy,
                                projectUuid,
                            );
                        await this.userWarehouseCredentialsModel.upsertUserCredentialsPreference(
                            user.userUuid,
                            projectUuid,
                            userWarehouseCredentialsUuid,
                        );
                        this.logger.info(
                            `Created user warehouse credentials for Databricks on project ${projectUuid}`,
                        );
                        break;
                    }
                    case WarehouseTypes.BIGQUERY:
                    case WarehouseTypes.SNOWFLAKE:
                    case WarehouseTypes.POSTGRES:
                    case WarehouseTypes.REDSHIFT:
                    case WarehouseTypes.TRINO:
                    case WarehouseTypes.CLICKHOUSE:
                    case WarehouseTypes.ATHENA:
                    case WarehouseTypes.DUCKDB:
                        break;
                    default:
                        assertUnreachable(
                            warehouseType,
                            `Unknown warehouse type for user credentials`,
                        );
                }
            } catch (e) {
                this.logger.error(
                    `Failed to create user warehouse credentials: ${e instanceof Error ? e.message : String(e)}`,
                );
            }
        }

        let hasContentCopy = false;
        let contentCopyJobUuid: string | undefined;
        let accessCopyError: string | undefined;
        let contentCopyError: string | undefined;

        if (data.type === ProjectType.PREVIEW && data.upstreamProjectUuid) {
            try {
                await this.copyUserAccessOnPreview(
                    data.upstreamProjectUuid,
                    projectUuid,
                );
            } catch (e) {
                Sentry.captureException(e);
                accessCopyError = getErrorMessage(e);
                this.logger.error(
                    `Unable to copy access on preview from ${data.upstreamProjectUuid} to ${projectUuid}`,
                    {
                        error: accessCopyError,
                        stack: e instanceof Error ? e.stack : undefined,
                        errorData:
                            e instanceof LightdashError ? e.data : undefined,
                    },
                );
            }

            if ((data.copyContent ?? true) && previewCopy.mode === 'async') {
                if (accessCopyError) {
                    await this.throwIfPreviewCopyFailed({
                        project: await this.projectModel.get(projectUuid),
                        hasContentCopy: false,
                        accessCopyError,
                    });
                }
            } else if (data.copyContent ?? true) {
                try {
                    await this.copyContentOnPreview(
                        data.upstreamProjectUuid,
                        projectUuid,
                        user,
                    );

                    hasContentCopy = true;
                } catch (e) {
                    Sentry.captureException(e);
                    contentCopyError = getErrorMessage(e);
                    this.logger.error(
                        `Unable to copy content on preview from ${data.upstreamProjectUuid} to ${projectUuid}`,
                        {
                            error: contentCopyError,
                            stack: e instanceof Error ? e.stack : undefined,
                            errorData:
                                e instanceof LightdashError
                                    ? e.data
                                    : undefined,
                        },
                    );
                }
            }
        }

        if (
            data.tableConfiguration === CreateProjectTableConfiguration.PROD &&
            data.upstreamProjectUuid
        ) {
            try {
                const prodTablesConfiguration =
                    await this.projectModel.getTablesConfiguration(
                        data.upstreamProjectUuid,
                    );
                this.logger.info(
                    `Copying table configuration to preview project ${projectUuid} from prod: ${JSON.stringify(
                        data.upstreamProjectUuid,
                    )}`,
                );
                await this.projectModel.updateTablesConfiguration(
                    projectUuid,
                    prodTablesConfiguration,
                );
            } catch (e) {
                Sentry.captureException(e);
                this.logger.error(
                    `Unable to copy table configuration on preview ${e}`,
                    {
                        error: e instanceof Error ? e.message : String(e),
                        stack: e instanceof Error ? e.stack : undefined,
                        errorData:
                            e instanceof LightdashError ? e.data : undefined,
                    },
                );
            }
        }

        const project = await this.projectModel.get(projectUuid);

        if (
            data.type === ProjectType.PREVIEW &&
            data.upstreamProjectUuid &&
            (data.copyContent ?? true) &&
            previewCopy.mode === 'async'
        ) {
            contentCopyJobUuid = uuidv4();
            const payload: CopyPreviewContentPayload = {
                jobUuid: contentCopyJobUuid,
                projectUuid,
                upstreamProjectUuid: data.upstreamProjectUuid,
                organizationUuid: user.organizationUuid,
                userUuid: user.userUuid,
                requestMethod: method,
                compile: previewCopy.compile,
            };
            try {
                await this.jobModel.create(
                    {
                        jobUuid: contentCopyJobUuid,
                        jobType: JobType.CREATE_PROJECT,
                        jobStatus: JobStatusType.STARTED,
                        userUuid: user.userUuid,
                        // Keep the status readable after a failed preview is deleted.
                        projectUuid: undefined,
                        steps: [
                            { stepType: JobStepType.COPYING_PREVIEW_CONTENT },
                        ],
                    },
                    true,
                );
                if (payload.compile) {
                    await this.jobModel.create(
                        {
                            jobUuid: payload.compile.jobUuid,
                            jobType: JobType.COMPILE_PROJECT,
                            jobStatus: JobStatusType.STARTED,
                            userUuid: user.userUuid,
                            projectUuid,
                            steps: [{ stepType: JobStepType.COMPILING }],
                        },
                        true,
                    );
                }
                await this.schedulerClient.copyPreviewContent(payload);
            } catch (error) {
                await this.failPreviewContentCopy(payload, error);
                throw error;
            }
        }

        return {
            hasContentCopy,
            project,
            accessCopyError,
            contentCopyError,
            ...(contentCopyJobUuid ? { contentCopyJobUuid } : {}),
        };
    }

    async scheduleCreate(
        user: SessionUser,
        data: CreateProject,
        method: RequestMethod,
    ): Promise<{ jobUuid: string }> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        ProjectService.assertTrainingTypeIsInternal(data.type);
        await this.validateProjectCreationPermissions(user, data);
        ProjectService.assertEmbeddedCredentialsAreInternal(
            data.warehouseConnection,
        );
        ProjectService.assertPersistableSnowflakeAuthentication(
            data.warehouseConnection,
        );
        ProjectService.assertSupportedBigqueryKeyfile(data.warehouseConnection);
        const warehouseConnection = normalizeWarehouseCredentials(
            data.warehouseConnection,
        );
        await this.assertWarehouseIdentityAllowed(
            warehouseConnection,
            user.organizationUuid,
        );

        ProjectService.assertOrganizationWarehouseCredentialsRemoved(data);
        ProjectService.validateDbtEnvironmentVariables(data.dbtConnection);

        let encryptedData: string;
        try {
            encryptedData = this.encryptionUtil
                .encrypt(JSON.stringify({ ...data, warehouseConnection }))
                .toString('base64');
        } catch {
            throw new UnexpectedServerError('Failed to load project data');
        }

        const job: CreateJob = {
            jobUuid: uuidv4(),
            jobType: JobType.CREATE_PROJECT,
            jobStatus: JobStatusType.STARTED,
            projectUuid: undefined,
            userUuid: user.userUuid,
            steps: [
                { stepType: JobStepType.TESTING_ADAPTOR },
                ...(data.dbtConnection.type === DbtProjectType.NONE
                    ? []
                    : [{ stepType: JobStepType.COMPILING }]),
                { stepType: JobStepType.CREATING_PROJECT },
            ],
        };

        // create legacy job steps that UI expects
        if (data.type === ProjectType.PREVIEW) {
            await this.jobModel.create(job, true);
        } else {
            await this.reapStaleCreateProjectJobs(user.organizationUuid);
            const result = await this.jobModel.createProjectJobIfNoActive({
                job,
                organizationUuid: user.organizationUuid,
            });
            if (!result.isCreated) {
                if (result.activeJob.userUuid !== user.userUuid) {
                    throw new ConflictError(
                        'A project creation is already in progress for the organization',
                    );
                }
                throw new ConflictError(
                    'A project creation is already in progress',
                    {
                        jobUuid: result.activeJob.jobUuid,
                    },
                );
            }
        }
        try {
            await this.schedulerClient.createProjectWithCompile({
                createdByUserUuid: user.userUuid,
                isPreview: data.type === ProjectType.PREVIEW,
                organizationUuid: user.organizationUuid,
                requestMethod: method,
                jobUuid: job.jobUuid,
                data: encryptedData,
                userUuid: user.userUuid,
                projectUuid: undefined,
            });
        } catch (error) {
            await this.jobModel.update(job.jobUuid, {
                jobStatus: JobStatusType.ERROR,
            });
            throw error;
        }
        return { jobUuid: job.jobUuid };
    }

    private async reapStaleCreateProjectJobs(
        organizationUuid: string,
    ): Promise<void> {
        const updatedBefore = new Date(
            Date.now() - ProjectService.CREATE_PROJECT_JOB_ENQUEUE_GRACE_MS,
        );
        const staleJobUuids =
            await this.jobModel.findStaleCreateProjectJobUuids({
                organizationUuid,
                updatedBefore,
            });
        const schedulerJobExists = await Promise.all(
            staleJobUuids.map((jobUuid) =>
                this.schedulerClient.hasCreateProjectWithCompileJob(
                    jobUuid,
                    updatedBefore,
                ),
            ),
        );
        await this.jobModel.markCreateProjectJobsAsError(
            staleJobUuids.filter((_, index) => !schedulerJobExists[index]),
        );
    }

    async getActiveCreateProjectJob(user: SessionUser): Promise<Job | null> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        await this.reapStaleCreateProjectJobs(user.organizationUuid);
        return this.jobModel.findActiveCreateProjectJob({
            organizationUuid: user.organizationUuid,
            userUuid: user.userUuid,
        });
    }

    static PREVIEW_PROJECT_FALLBACK_TTL_HOURS = 720;

    async getPreviewExpiresAt(
        type: ProjectType,
        upstreamProjectUuid: string | undefined,
        expiresInHours?: number,
    ): Promise<Date | null> {
        if (type !== ProjectType.PREVIEW) return null;

        let defaultHours = ProjectService.PREVIEW_PROJECT_FALLBACK_TTL_HOURS;
        let maxHours: number | null = null;
        if (upstreamProjectUuid) {
            const settings =
                await this.projectModel.getPreviewExpirationSettings(
                    upstreamProjectUuid,
                );
            defaultHours = settings.defaultPreviewExpirationHours;
            maxHours = settings.maxPreviewExpirationHours;
        }

        const requestedHours = expiresInHours
            ? Number(expiresInHours)
            : defaultHours;
        const clampedHours =
            maxHours !== null
                ? Math.min(requestedHours, maxHours)
                : requestedHours;
        return new Date(Date.now() + clampedHours * 60 * 60 * 1000);
    }

    // Onboarding can start from a live source and add the warehouse later.
    // Fires on save, before the worker tests the connection, as project creation does.
    private async trackWarehouseAddedToProject(
        account: Account,
        savedProject: Pick<
            Project,
            'projectUuid' | 'type' | 'provisioningSource'
        > & { warehouseConnection?: unknown },
    ): Promise<void> {
        // Analytics only: never fail the save
        try {
            if (
                savedProject.warehouseConnection ||
                savedProject.type !== ProjectType.DEFAULT ||
                savedProject.provisioningSource
            ) {
                return;
            }
            assertIsAccountWithOrg(account);
            const { organizationUuid } = account.organization;
            const projects =
                await this.projectModel.getAllByOrganizationUuid(
                    organizationUuid,
                );
            const hasOtherWarehouse = projects.some(
                (project) =>
                    project.projectUuid !== savedProject.projectUuid &&
                    project.type === ProjectType.DEFAULT &&
                    !project.provisioningSource &&
                    project.warehouseType,
            );
            if (hasOtherWarehouse) return;
            this.analytics.trackAccount(account, {
                event: 'onboarding.step_completed',
                properties: {
                    step: 'warehouse_connected',
                    stepIndex: 4,
                    onboardingFlow: 'new',
                    organizationId: organizationUuid,
                },
            });
        } catch (error) {
            this.logger.warn(
                `Failed to track warehouse added to project ${savedProject.projectUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    private async trackProjectCreated(
        createProject: Pick<
            CreateProjectOptionalCredentials,
            'warehouseConnection' | 'name' | 'dbtConnection' | 'type'
        >,
        projectUuid: string,
        user: SessionUser,
        method: RequestMethod,
        provisioningSource: InternalProvisioningSource | null,
    ): Promise<void> {
        // Analytics only: never fail project creation
        try {
            const customerProjects =
                createProject.type === ProjectType.DEFAULT &&
                provisioningSource === null &&
                user.organizationUuid
                    ? (
                          await this.projectModel.getAllByOrganizationUuid(
                              user.organizationUuid,
                          )
                      ).filter(
                          (project) =>
                              project.type === ProjectType.DEFAULT &&
                              !project.provisioningSource,
                      )
                    : [];
            const isFirstProject =
                customerProjects.length === 1 &&
                customerProjects[0].projectUuid === projectUuid;
            this.analytics.track({
                event: 'project.created',
                userId: user.userUuid,
                properties: {
                    ...ProjectService.getAnalyticProperties(
                        createProject,
                        projectUuid,
                        user,
                        method,
                    ),
                    provisioningSource,
                    isFirstProject,
                },
            });
            if (isFirstProject && createProject.warehouseConnection) {
                this.analytics.track({
                    event: 'onboarding.step_completed',
                    userId: user.userUuid,
                    properties: {
                        step: 'warehouse_connected',
                        stepIndex: 4,
                        onboardingFlow: 'new',
                        organizationId: user.organizationUuid,
                    },
                });
            }
        } catch (error) {
            this.logger.warn(
                `Failed to track project creation for ${projectUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    static getWarehouseAuthenticationType(
        warehouseConnection: CreateProjectOptionalCredentials['warehouseConnection'],
    ): string | undefined {
        const warehouseType = warehouseConnection?.type;
        return warehouseType === WarehouseTypes.BIGQUERY ||
            warehouseType === WarehouseTypes.SNOWFLAKE ||
            warehouseType === WarehouseTypes.REDSHIFT
            ? (warehouseConnection?.authenticationType ??
                  (warehouseType === WarehouseTypes.REDSHIFT
                      ? RedshiftAuthenticationType.PASSWORD
                      : undefined))
            : undefined;
    }

    static getAnalyticProperties(
        createProject: Pick<
            CreateProjectOptionalCredentials,
            'warehouseConnection' | 'name' | 'dbtConnection' | 'type'
        >,
        projectUuid: string,
        user: SessionUser,
        method: RequestMethod,
    ): ProjectEvent['properties'] {
        const authenticationType =
            ProjectService.getWarehouseAuthenticationType(
                createProject.warehouseConnection,
            );
        return {
            projectName: createProject.name,
            projectId: projectUuid,
            projectType: createProject.dbtConnection.type,
            warehouseConnectionType: createProject.warehouseConnection?.type,
            organizationId: user.organizationUuid!,
            dbtConnectionType: createProject.dbtConnection.type,
            isPreview: createProject.type === ProjectType.PREVIEW,
            method,
            authenticationType,
            requireUserCredentials:
                createProject.warehouseConnection?.requireUserCredentials,
            onboardingFlow: 'new',
        };
    }

    async _create(
        user: SessionUser,
        data: CreateProject,
        jobUuid: string,
        method: RequestMethod,
    ): Promise<{ projectUuid: string }> {
        const cleanup: {
            adapter: ProjectAdapter | null;
            lease: WarehouseConnectionLease | null;
            started: boolean;
        } = { adapter: null, lease: null, started: false };
        try {
            if (!isUserWithOrg(user)) {
                throw new ForbiddenError('User is not part of an organization');
            }
            const createProject = await this._resolveWarehouseClientCredentials(
                data,
                user.userUuid,
                user.organizationUuid,
            );

            await this.jobModel.update(jobUuid, {
                jobStatus: JobStatusType.RUNNING,
            });
            const { adapter, lease } = await this.jobModel.tryJobStep(
                jobUuid,
                JobStepType.TESTING_ADAPTOR,
                async () => {
                    const tested = await this.testProjectAdapter(
                        {
                            ...createProject,
                            warehouseConnection: {
                                kind: 'submitted_resolved',
                                credentials: createProject.warehouseConnection,
                            },
                        },
                        user,
                        'project_create',
                        method,
                        null,
                        null,
                    );
                    cleanup.adapter = tested.adapter;
                    cleanup.lease = tested.lease;
                    return tested;
                },
            );

            const { explores, lightdashProjectConfig, projectContext } =
                createProject.dbtConnection.type === DbtProjectType.NONE
                    ? await (async () => {
                          try {
                              return {
                                  explores: [],
                                  lightdashProjectConfig:
                                      await adapter.getLightdashProjectConfig(
                                          undefined,
                                      ),
                                  projectContext: [],
                              };
                          } finally {
                              cleanup.started = true;
                              try {
                                  await adapter.destroy();
                              } finally {
                                  await lease.release();
                              }
                          }
                      })()
                    : await this.jobModel.tryJobStep(
                          jobUuid,
                          JobStepType.COMPILING,
                          async () => {
                              try {
                                  // There's no project yet, so we don't track
                                  const trackingParams = undefined;

                                  const compiledExplores =
                                      await adapter.compileAllExplores(
                                          trackingParams,
                                          false, // loadSources
                                          true, // allowPartialCompilation
                                      );
                                  const compiledProjectConfig =
                                      await adapter.getLightdashProjectConfig(
                                          trackingParams,
                                      );
                                  const compiledProjectContext =
                                      await this.getProjectContextFromAdapter({
                                          adapter,
                                          user,
                                          organizationUuid:
                                              user.organizationUuid,
                                      });

                                  return {
                                      explores: compiledExplores,
                                      lightdashProjectConfig:
                                          compiledProjectConfig,
                                      projectContext: compiledProjectContext,
                                  };
                              } finally {
                                  cleanup.started = true;
                                  try {
                                      await adapter.destroy();
                                  } finally {
                                      await lease.release();
                                  }
                              }
                          },
                      );

            const { projectUuid, connectionMap } =
                await this.jobModel.tryJobStep(
                    jobUuid,
                    JobStepType.CREATING_PROJECT,
                    async () => {
                        const newProjectUuid = await this.projectModel.create(
                            user.userUuid,
                            user.organizationUuid,
                            createProject,
                            await this.getPreviewExpiresAt(
                                createProject.type,
                                createProject.upstreamProjectUuid,
                                createProject.expiresInHours,
                            ),
                        );
                        const newConnectionMap =
                            createProject.upstreamProjectUuid
                                ? await this.copyConnectionsFromMultiUpstream(
                                      createProject.upstreamProjectUuid,
                                      newProjectUuid,
                                  )
                                : null;
                        if (
                            createProject.upstreamProjectUuid &&
                            newConnectionMap
                        ) {
                            await this.copyPreviewDbtSources({
                                upstreamProjectUuid:
                                    createProject.upstreamProjectUuid,
                                previewProjectUuid: newProjectUuid,
                                warehouseConnectionUuidMap:
                                    newConnectionMap.uuids,
                                copyExploreNames: (
                                    await this.featureFlagModel.get({
                                        featureFlagId:
                                            FeatureFlags.IndividualDbtSourceCompile,
                                        user: {
                                            userUuid: user.userUuid,
                                            organizationUuid:
                                                user.organizationUuid,
                                        },
                                    })
                                ).enabled,
                            });
                        }
                        // Give admin user permissions to user who created this project even if he is an admin
                        if (user.email) {
                            await this.projectModel.createProjectAccess(
                                newProjectUuid,
                                user.email,
                                ProjectMemberRole.ADMIN,
                            );
                        }

                        await this.replaceYamlTagsWithoutPermissionCheck(
                            user,
                            user.organizationUuid,
                            newProjectUuid,
                            // Create util to generate categories from lightdashProjectConfig - this is used as well in deploy.ts
                            Object.entries(
                                lightdashProjectConfig.spotlight?.categories ||
                                    {},
                            ).map(([key, category]) => ({
                                yamlReference: key,
                                name: category.label,
                                color: category.color ?? 'gray',
                            })),
                        );
                        if (lightdashProjectConfig.parameters !== undefined) {
                            await this.replaceProjectParameters({
                                user,
                                projectUuid: newProjectUuid,
                                parameters: lightdashProjectConfig.parameters,
                            });
                        }
                        await this.projectModel.setTableGroups(
                            newProjectUuid,
                            lightdashProjectConfig.table_groups,
                        );
                        // Mirrors CLI deploy semantics: only overwrite stored
                        // defaults when the config file defines them
                        if (lightdashProjectConfig.defaults) {
                            await this.projectModel.updateProjectDefaults(
                                newProjectUuid,
                                lightdashProjectConfig.defaults,
                            );
                        }
                        await this.replaceProjectContext(
                            newProjectUuid,
                            projectContext,
                        );
                        if (explores.length > 0 && newConnectionMap === null) {
                            await this.saveExploresToCacheAndIndexCatalog({
                                userUuid: user.userUuid,
                                projectUuid: newProjectUuid,
                                explores,
                                compilationSource: 'create_project',
                                jobUuid,
                                requestMethod: method,
                                projectConfigDefaults:
                                    lightdashProjectConfig.defaults,
                                complete: true,
                            });
                        }
                        return {
                            projectUuid: newProjectUuid,
                            connectionMap: newConnectionMap,
                        };
                    },
                );

            await this.jobModel.update(jobUuid, {
                jobStatus: JobStatusType.DONE,
                jobResults: {
                    projectUuid,
                },
            });
            if (connectionMap) {
                await this.scheduleCompileProject(
                    user,
                    projectUuid,
                    method,
                    true,
                );
            }
            await this.trackProjectCreated(
                createProject,
                projectUuid,
                user,
                method,
                null,
            );

            await this.runPostProjectCreationProvisioning(
                user,
                projectUuid,
                createProject.type,
            );

            return { projectUuid };
        } catch (error) {
            await this._markJobAsFailed(jobUuid);
            if (!(error instanceof LightdashError)) {
                Sentry.captureException(error);
            }
            this.logger.error(`Error running background job: ${error}`);
            throw error;
        } finally {
            if (!cleanup.started && cleanup.adapter && cleanup.lease) {
                try {
                    await cleanup.adapter.destroy();
                } catch (destroyError) {
                    this.logger.warn(
                        'Failed to destroy a project adapter after job step failure',
                        { error: destroyError },
                    );
                } finally {
                    await cleanup.lease.release();
                }
            }
        }
    }

    async _markInterruptedCompileAsFailed(jobUuid: string, error: string) {
        await this.jobModel.failRunningJob(jobUuid, error);
    }

    async _markJobAsFailed(jobUuid: string) {
        await this.jobModel.setPendingJobsToSkipped(jobUuid);
        await this.jobModel.update(jobUuid, {
            jobStatus: JobStatusType.ERROR,
        });
    }

    async setExplores(
        user: SessionUser,
        projectUuid: string,
        explores: (Explore | ExploreError)[],
        cliVersion?: string | null,
        complete?: boolean,
        dbtModelNames?: string[],
        cliDeploy: CliDeploySelection = NO_CLI_DEPLOY_SELECTION,
    ): Promise<ApiDeployExploresResults> {
        const deployAnalytics = {
            userUuid: user.userUuid,
            projectUuid,
            cliDeploy,
        };
        try {
            const result = await this.setExploresInternal(
                user,
                projectUuid,
                explores,
                cliVersion,
                complete,
                dbtModelNames,
                cliDeploy,
            );
            await this.trackCliSourceDeploy(deployAnalytics, {
                status: 'success',
            });
            return result;
        } catch (error) {
            await this.trackCliSourceDeploy(deployAnalytics, {
                status: 'error',
                error,
            });
            throw error;
        }
    }

    async getDeployStartOfWeekByExplore(args: {
        userUuid: string;
        organizationUuid: string;
        projectUuid: string;
        explores: (Explore | ExploreError)[];
        sourceUuid: string | null;
    }): Promise<Map<string, WeekDay | null>> {
        const withPreAggregates = args.explores.filter(
            (explore) => explore.preAggregates?.length,
        );
        if (withPreAggregates.length === 0) return new Map();
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.MixedWarehouseConnections,
            user: {
                userUuid: args.userUuid,
                organizationUuid: args.organizationUuid,
            },
        });
        if (!enabled) return new Map();
        const entries = await Promise.all(
            withPreAggregates.map(async (explore) => {
                const deployStartOfWeek =
                    await this.projectModel.getDeployStartOfWeek(
                        args.projectUuid,
                        explore.name,
                        args.sourceUuid,
                    );
                return deployStartOfWeek.kind === 'extra'
                    ? [[explore.name, deployStartOfWeek.startOfWeek] as const]
                    : [];
            }),
        );
        return new Map(entries.flat());
    }

    private async setExploresInternal(
        user: SessionUser,
        projectUuid: string,
        explores: (Explore | ExploreError)[],
        cliVersion?: string | null,
        complete?: boolean,
        dbtModelNames?: string[],
        cliDeploy: CliDeploySelection = NO_CLI_DEPLOY_SELECTION,
    ): Promise<ApiDeployExploresResults> {
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        if (project.provisioningSource === 'analytics')
            throw new ForbiddenError(
                'Internal analytics models are managed by the backend',
            );

        const auditedAbility = this.createAuditedAbility(user);

        // manage:DeployProject for non-preview projects (restrictable via custom roles)
        // manage:DeployProject@self for preview projects created by the user
        if (
            auditedAbility.cannot(
                'manage',
                subject('DeployProject', {
                    projectUuid,
                    organizationUuid: project.organizationUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                    type: project.type,
                    createdByUserUuid: project.createdByUserUuid,
                    metadata: {
                        createdByUserUuid: project.createdByUserUuid,
                        type: project.type,
                    },
                }),
            )
        ) {
            throw new ForbiddenError(
                getDeployRefusalMessage(getDeployRefusalActor(user), project),
            );
        }

        const preAggregatesEnabled = isPreAggregatesEnabled(
            this.lightdashConfig,
        );
        const startOfWeekByExplore = preAggregatesEnabled
            ? await this.getDeployStartOfWeekByExplore({
                  userUuid: user.userUuid,
                  organizationUuid: project.organizationUuid,
                  projectUuid,
                  explores,
                  sourceUuid: cliDeploy.sourceUuid,
              })
            : new Map<string, WeekDay | null>();
        const exploresWithPreAggregates = enhanceExploresForPreAggregates({
            explores,
            enabled: preAggregatesEnabled,
            startOfWeek: project.warehouseConnection?.startOfWeek ?? null,
            startOfWeekByExplore,
        });

        await this.saveDeployExplores(
            {
                userUuid: user.userUuid,
                projectUuid,
                explores: exploresWithPreAggregates,
                // TODO: Do not hardcode CLI information here
                compilationSource: 'cli_deploy',
                jobUuid: null,
                requestMethod: 'cli',
                cliVersion,
                complete,
                dbtModelNames,
                cliDeploy,
            },
            project,
        );

        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'validateProject',
            );
        await this.schedulerClient.generateValidation({
            ...captureAgentConnectionTask('validateProject', {
                userUuid: user.userUuid,
                organizationUuid: project.organizationUuid,
            }),
            userUuid: user.userUuid,
            projectUuid,
            context: 'cli',
            organizationUuid: project.organizationUuid,
        });

        return {
            exploreCount: exploresWithPreAggregates.length,
            warnings: calculateExploreWarningReport({
                explores: exploresWithPreAggregates,
            }),
        };
    }

    /* When editing a project, most fields are optional
    but if the user switches from one authentication type to another,
    we need to validate the secrets are present */
    static validateDbtEnvironmentVariables(dbtConnection: DbtProjectConfig) {
        if (!('environment' in dbtConnection) || !dbtConnection.environment) {
            return;
        }

        const keys = new Set<string>();
        dbtConnection.environment.forEach(({ key }) => {
            const error = getDbtEnvironmentVariableKeyError(key);
            if (error) {
                throw new ParameterError(error);
            }

            if (key.length === 0) {
                return;
            }

            if (keys.has(key)) {
                throw new ParameterError(
                    `Environment variable "${key}" is duplicated`,
                );
            }
            keys.add(key);
        });
    }

    /**
     * `TRAINING` projects are created by the training provisioner only. The
     * public API must never create one, because every org member is granted
     * the trainee scope set on a project of that type.
     */
    /**
     * Analytics and training projects are provisioned with a connection the
     * backend owns. For the training project the point is that every org
     * member, viewers included, gets SQL runner, custom SQL and CSV export on
     * their own copy of it, and each copy inherits the training project's
     * connection. Re-pointing it at a real warehouse would hand that access
     * to everyone, so the connection cannot be changed once provisioned.
     */
    private static assertConnectionIsNotManagedInternally(
        project: Pick<ProjectSummary, 'provisioningSource'>,
    ): void {
        if (project.provisioningSource === 'analytics')
            throw new ForbiddenError(
                'Internal analytics configuration is managed by the backend',
            );
        if (project.provisioningSource === 'training')
            throw new ForbiddenError(
                ProjectService.TRAINING_CONNECTION_MANAGED_MESSAGE,
            );
        // Seeded charts and explores only match the sample data; a real
        // warehouse belongs on a separate project.
        if (project.provisioningSource === 'playground')
            throw new ForbiddenError(
                ProjectService.PLAYGROUND_CONNECTION_MANAGED_MESSAGE,
            );
    }

    private static readonly PLAYGROUND_CONNECTION_MANAGED_MESSAGE =
        "The sample data project can't be reconnected. Connect your data to create your own project";

    private static readonly TRAINING_CONNECTION_MANAGED_MESSAGE =
        'The training project keeps the sample data it shipped with; its connection cannot be changed';

    private static assertTrainingTypeIsInternal(
        type: ProjectType | undefined,
        internalProvisioning?: InternalProvisioning,
    ): void {
        if (
            type === ProjectType.TRAINING &&
            internalProvisioning?.source !== 'training'
        ) {
            throw new ForbiddenError(
                'Training projects can only be provisioned internally',
            );
        }
    }

    /**
     * Refuses web identity audiences generated for another organization.
     * Also validates BigQuery workload identity settings and the organization's flag.
     */
    private async assertWarehouseIdentityAllowed(
        credentials: CreateWarehouseCredentials | undefined,
        organizationUuid: string,
    ): Promise<void> {
        if (usesBigqueryWorkloadIdentity(credentials)) {
            ProjectService.assertSupportedBigqueryKeyfile(credentials);
            await this.projectModel.bigqueryWorkloadIdentity.assertAllowedFor(
                credentials,
                organizationUuid,
            );
        }
        if (!usesAwsWebIdentity(credentials)) return;
        await this.projectModel.awsWebIdentity.assertAudienceBelongsTo(
            credentials,
            organizationUuid,
        );
    }

    private static assertEmbeddedCredentialsAreInternal(
        credentials: CreateWarehouseCredentialsWithOptionalSecrets | undefined,
        internalProvisioning?: InternalProvisioning,
    ): void {
        if (
            credentials?.type === WarehouseTypes.DUCKDB &&
            credentials.connectionType === DuckdbConnectionType.ANALYTICS &&
            internalProvisioning?.source !== 'analytics'
        ) {
            throw new ParameterError(
                'Analytics connections can only be provisioned internally',
            );
        }
        if (
            credentials?.type === WarehouseTypes.DUCKDB &&
            credentials.connectionType === DuckdbConnectionType.EMBEDDED &&
            internalProvisioning === undefined
        ) {
            throw new ParameterError(
                'Embedded DuckDB connections can only be provisioned internally',
            );
        }
    }

    /*
    Interactive Snowflake authentication types need a browser on every
    connect, so they cannot be used from headless backend/scheduler runs.
    External browser is still allowed when `requireUserCredentials` is set,
    since each user then connects with their own credentials and the
    project-level authentication type is never used to connect.
    */
    private static assertPersistableSnowflakeAuthentication(
        credentials: CreateWarehouseCredentials | undefined,
    ): void {
        if (credentials?.type !== WarehouseTypes.SNOWFLAKE) {
            return;
        }
        if (
            credentials.authenticationType ===
            SnowflakeAuthenticationType.OAUTH_AUTHORIZATION_CODE
        ) {
            throw new ParameterError(
                'Snowflake OAuth authorization code authentication is only supported in the CLI and cannot be saved on a project',
            );
        }
        if (
            credentials.authenticationType ===
                SnowflakeAuthenticationType.EXTERNAL_BROWSER &&
            !credentials.requireUserCredentials
        ) {
            throw new ParameterError(
                'Snowflake external browser authentication is only supported in the CLI and cannot be saved on a project',
            );
        }
        assertOptionalUserCredentialsHaveSharedCredentials(credentials);
    }

    /*
    Checks the BigQuery key file sent with a request. Workload identity
    federation allows only an omitted or empty key file, normalized to {} on
    write. For keyfile authentication, empty key files are skipped here because
    saved secrets or the Google sign-in fill them in before validateConfigSecrets.
    */
    private static assertSupportedBigqueryKeyfile(
        credentials: CreateWarehouseCredentials | undefined,
    ): void {
        if (usesBigqueryWorkloadIdentity(credentials)) {
            if (
                credentials.keyfileContents &&
                Object.keys(credentials.keyfileContents).length > 0
            ) {
                throw new ParameterError(
                    'BigQuery workload identity federation does not accept a keyfile.',
                );
            }
            return;
        }
        if (
            credentials?.type !== WarehouseTypes.BIGQUERY ||
            credentials.authenticationType === BigqueryAuthenticationType.ADC
        ) {
            return;
        }
        const keyfile: unknown = credentials.keyfileContents;
        if (
            keyfile === undefined ||
            keyfile === null ||
            keyfile === '' ||
            (typeof keyfile === 'object' && Object.keys(keyfile).length === 0)
        ) {
            return;
        }
        // SSO key files that are not user credentials are replaced by the
        // user's Google sign-in.
        if (
            credentials.authenticationType === BigqueryAuthenticationType.SSO &&
            credentials.keyfileContents.type !== 'authorized_user'
        ) {
            return;
        }
        if (credentials.authenticationType === BigqueryAuthenticationType.SSO) {
            assertValidPersistedBigquerySsoKeyfile(keyfile);
        } else {
            assertValidBigqueryKeyfile(keyfile);
        }
    }

    validateConfigSecrets(project: UpdateProject) {
        switch (project.warehouseConnection?.type) {
            case WarehouseTypes.SNOWFLAKE:
                ProjectService.assertPersistableSnowflakeAuthentication(
                    project.warehouseConnection,
                );
                break;
            case WarehouseTypes.BIGQUERY:
                const keyFileContents =
                    project.warehouseConnection?.keyfileContents;
                const authenticationType =
                    project.warehouseConnection?.authenticationType;
                switch (authenticationType) {
                    case undefined: // Default, for backwards compatibility
                    case BigqueryAuthenticationType.PRIVATE_KEY:
                        // The CLI sends gcloud user logins (dbt `method: oauth`) as an
                        // authorized_user keyfile without an authentication type.
                        const hasPrivateKey =
                            keyFileContents?.private_key !== undefined;
                        const hasUserRefreshToken =
                            keyFileContents?.type === 'authorized_user' &&
                            keyFileContents.refresh_token !== undefined;
                        if (!hasPrivateKey && !hasUserRefreshToken) {
                            throw new ParameterError(
                                'Bigquery key file is required for private key authentication',
                            );
                        }
                        assertValidBigqueryKeyfile(keyFileContents);
                        break;
                    case BigqueryAuthenticationType.SSO:
                        if (keyFileContents?.refresh_token === undefined) {
                            throw new ParameterError(
                                'Bigquery refresh token is required for SSO authentication',
                            );
                        }
                        assertValidPersistedBigquerySsoKeyfile(keyFileContents);
                        break;
                    case BigqueryAuthenticationType.WORKLOAD_IDENTITY_FEDERATION:
                        ProjectService.assertSupportedBigqueryKeyfile(
                            project.warehouseConnection,
                        );
                        break;
                    case BigqueryAuthenticationType.ADC:
                        if (keyFileContents) {
                            throw new ParameterError(
                                'Bigquery ADC authentication should not have any sensitive fields set',
                            );
                        }
                        if (!this.lightdashConfig.auth.google.enableGCloudADC) {
                            throw new ParameterError(
                                'Bigquery ADC authentication is not enabled in the configuration',
                            );
                        }
                        break;
                    default:
                        assertUnreachable(
                            authenticationType,
                            `Unknown authentication type: ${authenticationType}`,
                        );
                }
                break;
            case WarehouseTypes.ATHENA:
                const athenaAuthenticationType =
                    project.warehouseConnection.authenticationType ??
                    AthenaAuthenticationType.ACCESS_KEY;

                if (
                    athenaAuthenticationType ===
                        AthenaAuthenticationType.ACCESS_KEY &&
                    (!project.warehouseConnection.accessKeyId ||
                        !project.warehouseConnection.secretAccessKey)
                ) {
                    throw new ParameterError(
                        'Athena access key authentication requires accessKeyId and secretAccessKey',
                    );
                }
                if (
                    athenaAuthenticationType ===
                    AthenaAuthenticationType.WEB_IDENTITY
                ) {
                    if (!project.warehouseConnection.assumeRoleArn) {
                        throw new ParameterError(
                            AWS_WEB_IDENTITY_MESSAGES.missingRoleArn,
                        );
                    }
                    if (
                        !isAwsIamRoleArn(
                            project.warehouseConnection.assumeRoleArn,
                        )
                    ) {
                        throw new ParameterError(
                            AWS_WEB_IDENTITY_MESSAGES.invalidRoleArn,
                        );
                    }
                    if (!project.warehouseConnection.webIdentityAudience) {
                        throw new ParameterError(
                            AWS_WEB_IDENTITY_MESSAGES.missingAudience,
                        );
                    }
                }
                break;
            default:
                break;
        }
    }

    async updateAndScheduleAsyncWork(
        projectUuid: string,
        account: Account,
        data: UpdateProject,
        method: RequestMethod,
    ): Promise<{ jobUuid: string }> {
        assertIsAccountWithOrg(account);
        ProjectService.assertEmbeddedCredentialsAreInternal(
            data.warehouseConnection,
        );
        ProjectService.assertSupportedBigqueryKeyfile(data.warehouseConnection);
        const savedProject =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        ProjectService.assertConnectionIsNotManagedInternally(savedProject);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid: savedProject.organizationUuid,
                    projectUuid: savedProject.projectUuid,
                    upstreamProjectUuid: savedProject.upstreamProjectUuid,
                    type: savedProject.type,
                    createdByUserUuid: savedProject.createdByUserUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        ProjectService.assertOrganizationWarehouseCredentialsRemoved(data);

        let updateData = data;
        let upstreamCredentials: CreateWarehouseCredentials | undefined;
        if (
            savedProject.type === ProjectType.PREVIEW &&
            savedProject.upstreamProjectUuid &&
            (method === RequestMethod.CLI || method === RequestMethod.CLI_CI) &&
            data.warehouseConnection
        ) {
            upstreamCredentials = await this.projectModel
                .getWarehouseCredentialsForBinding(
                    savedProject.upstreamProjectUuid,
                    { kind: 'original' },
                )
                .catch((error) => {
                    if (error instanceof NotFoundError) return undefined;
                    throw error;
                });
            const mergeOptions = await this.getPreviewCredentialMergeOptions(
                savedProject.organizationUuid,
            );
            const refreshedCredentials = savedProject.warehouseConnection
                ? mergeWarehouseCredentials(
                      savedProject.warehouseConnection,
                      data.warehouseConnection,
                      mergeOptions,
                  )
                : data.warehouseConnection;
            updateData = {
                ...data,
                warehouseConnection: upstreamCredentials
                    ? mergeWarehouseCredentials(
                          upstreamCredentials,
                          refreshedCredentials,
                          mergeOptions,
                      )
                    : refreshedCredentials,
            };
            this.assertCanWriteWarehouseConnection(
                account,
                savedProject,
                updateData,
            );
        }

        const job: CreateJob = {
            jobUuid: uuidv4(),
            jobType: JobType.COMPILE_PROJECT,
            jobStatus: JobStatusType.STARTED,
            projectUuid: undefined,
            userUuid: account.user.id,
            steps: [
                { stepType: JobStepType.TESTING_ADAPTOR },
                ...((await this.serverCompilesProject(
                    savedProject,
                    account.user.id,
                ))
                    ? [{ stepType: JobStepType.COMPILING }]
                    : []),
            ],
        };
        const createProject = await this._resolveWarehouseClientCredentials(
            await this.inheritTrustedUpstreamSshTunnelPrivateKey(
                this.mergeSavedSecretsForResolution(updateData, savedProject),
                savedProject,
                upstreamCredentials,
            ),
            account.user.id,
            savedProject.organizationUuid,
        );
        const mergedProject = ProjectModel.mergeMissingProjectConfigSecrets(
            createProject,
            savedProject,
        );
        const updatedProject = {
            ...mergedProject,
            dbtConnection: await this.resolveGithubInstallationForSave(
                mergedProject.dbtConnection,
                savedProject.organizationUuid,
            ),
        };

        this.validateConfigSecrets(updatedProject);
        ProjectService.validateDbtEnvironmentVariables(
            updatedProject.dbtConnection,
        );

        await this.updateAndPushSsoCredentialsToPreviews({
            projectUuid,
            savedProject,
            updatedProject,
            actorUserUuid: account.user.id,
        });
        if (
            savedProject.dbtConnection.type !== DbtProjectType.NONE &&
            updatedProject.dbtConnection.type === DbtProjectType.NONE
        ) {
            this.logger.info(
                'Project dbt connection set to "none": its explores stay until the next CLI deploy',
                {
                    projectUuid,
                    previousDbtConnectionType: savedProject.dbtConnection.type,
                },
            );
        }
        if (
            savedProject.type === ProjectType.PREVIEW &&
            savedProject.upstreamProjectUuid
        ) {
            await this.recordPreviewCredentialOwnership({
                previewProjectUuid: projectUuid,
                upstreamProjectUuid: savedProject.upstreamProjectUuid,
                previewCredentials: updatedProject.warehouseConnection,
            });
        }

        if (
            savedProject.type !== ProjectType.PREVIEW &&
            hasConnectionChanges(
                {
                    warehouseConnection: savedProject.warehouseConnection,
                    dbtConnection: savedProject.dbtConnection,
                },
                {
                    warehouseConnection: updatedProject.warehouseConnection,
                    dbtConnection: updatedProject.dbtConnection,
                },
            )
        ) {
            this.adminNotificationService
                .notifyConnectionSettingsChange({
                    organizationUuid: savedProject.organizationUuid,
                    projectUuid,
                    projectName: savedProject.name,
                    changedBy: account,
                })
                .catch((error) => {
                    this.logger.error(
                        'Failed to send connection settings change notification',
                        {
                            error,
                            projectUuid,
                        },
                    );
                });
        }

        await this.jobModel.create(
            job,
            savedProject.type === ProjectType.PREVIEW,
        );

        // CLI projects have nothing to compile, but the warehouse connection
        // (and its SSH tunnel) is still tested by the worker, so "Save and
        // test" reports a broken tunnel instead of a green save.
        await this.schedulerClient.testAndCompileProject({
            organizationUuid: account.organization.organizationUuid,
            createdByUserUuid: account.user.id,
            projectUuid,
            requestMethod: method,
            jobUuid: job.jobUuid,
            isPreview: savedProject.type === ProjectType.PREVIEW,
            userUuid: account.user.id,
            compilationSource: 'project_connection_form',
        });
        if (updatedProject.warehouseConnection?.type) {
            await this.trackWarehouseAddedToProject(account, savedProject);
        }
        return {
            jobUuid: job.jobUuid,
        };
    }

    async updateProjectDetails(
        projectUuid: string,
        account: Account,
        details: UpdateProjectDetails,
    ): Promise<ProjectSummary> {
        assertIsAccountWithOrg(account);
        const updatedDetails = { ...details };
        if (details.name !== undefined) {
            const trimmedName = details.name.trim();
            if (trimmedName.length === 0) {
                throw new ParameterError('Project name cannot be empty');
            }
            updatedDetails.name = trimmedName;
        }
        if (Object.keys(updatedDetails).length === 0) {
            throw new ParameterError('No project details to update');
        }

        const project = await this.projectModel.getSummary(projectUuid);
        if (project.provisioningSource === 'analytics')
            throw new ForbiddenError(
                'Internal analytics configuration is managed by the backend',
            );
        const auditedAbility = this.createAuditedAbility(account);
        if (auditedAbility.cannot('update', subject('Project', project))) {
            throw new ForbiddenError();
        }

        await this.projectModel.updateDetails(projectUuid, updatedDetails);

        return { ...project, ...updatedDetails };
    }

    /*
    Similar code to updateAndScheduleAsyncWork, but only for warehouse credentials
    This will not trigger any job
    We could reuse this method in updateAndScheduleAsyncWork to avoid code duplication
    */
    async updateWarehouseCredentials(
        projectUuid: string,
        account: Account,
        data: { warehouseConnection: CreateWarehouseCredentials },
    ): Promise<void> {
        assertIsAccountWithOrg(account);
        ProjectService.assertEmbeddedCredentialsAreInternal(
            data.warehouseConnection,
        );
        ProjectService.assertSupportedBigqueryKeyfile(data.warehouseConnection);
        const savedProject =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        ProjectService.assertConnectionIsNotManagedInternally(savedProject);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid: savedProject.organizationUuid,
                    projectUuid: savedProject.projectUuid,
                    upstreamProjectUuid: savedProject.upstreamProjectUuid,
                    type: savedProject.type,
                    createdByUserUuid: savedProject.createdByUserUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        ProjectService.assertOrganizationWarehouseCredentialsRemoved(data);

        const updatedProjectData: UpdateProject = {
            name: savedProject.name,
            dbtConnection: savedProject.dbtConnection,
            dbtVersion: savedProject.dbtVersion,
            warehouseConnection: data.warehouseConnection,
        };

        const resolvedData = await this._resolveWarehouseClientCredentials(
            this.mergeSavedSecretsForResolution(
                updatedProjectData,
                savedProject,
            ),
            account.user.id,
            savedProject.organizationUuid,
        );

        const updatedProject = ProjectModel.mergeMissingProjectConfigSecrets(
            resolvedData,
            savedProject,
        );

        // extra security measure, let's remove all sensitive credentials when authentication type is NONE on Snowflake
        if (
            updatedProject.warehouseConnection.type ===
                WarehouseTypes.SNOWFLAKE &&
            updatedProject.warehouseConnection.authenticationType ===
                SnowflakeAuthenticationType.NONE
        ) {
            updatedProject.warehouseConnection =
                stripSensitiveWarehouseCredentials(
                    updatedProject.warehouseConnection,
                ) as CreateWarehouseCredentials;
        }

        this.validateConfigSecrets(updatedProject);

        await this.updateAndPushSsoCredentialsToPreviews({
            projectUuid,
            savedProject,
            updatedProject,
            actorUserUuid: account.user.id,
        });
        if (
            savedProject.type === ProjectType.PREVIEW &&
            savedProject.upstreamProjectUuid
        ) {
            await this.recordPreviewCredentialOwnership({
                previewProjectUuid: projectUuid,
                upstreamProjectUuid: savedProject.upstreamProjectUuid,
                previewCredentials: updatedProject.warehouseConnection,
            });
        }

        if (
            savedProject.type !== ProjectType.PREVIEW &&
            hasConnectionChanges(
                { warehouseConnection: savedProject.warehouseConnection },
                { warehouseConnection: updatedProject.warehouseConnection },
            )
        ) {
            this.adminNotificationService
                .notifyConnectionSettingsChange({
                    organizationUuid: savedProject.organizationUuid,
                    projectUuid,
                    projectName: savedProject.name,
                    changedBy: account,
                })
                .catch((error) => {
                    this.logger.error(
                        'Failed to send connection settings change notification',
                        {
                            error,
                            projectUuid,
                        },
                    );
                });
        }
        if (updatedProject.warehouseConnection?.type) {
            await this.trackWarehouseAddedToProject(account, savedProject);
        }
    }

    async testAndCompileProject(
        user: SessionUser,
        projectUuid: string,
        method: RequestMethod,
        jobUuid: string,
        compilationSource: CompilationSource = 'refresh_dbt',
    ) {
        const totalStartTime = performance.now();

        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        const updatedProject =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        const compileSourcesIndividually =
            await this.isIndividualDbtSourceCompileEnabled(
                user.userUuid,
                updatedProject.organizationUuid,
            );
        const compilesSources = await this.serverCompilesProject(
            updatedProject,
            user.userUuid,
            compileSourcesIndividually,
        );

        // This job is the job model we use to compile projects
        // This is not the graphile Job id we use on scheduler
        // TODO: remove this old job method and replace with scheduler log details
        const job: CreateJob = {
            jobUuid,
            jobType: JobType.COMPILE_PROJECT,
            jobStatus: JobStatusType.STARTED,
            projectUuid: undefined,
            userUuid: user.userUuid,
            steps: [
                { stepType: JobStepType.TESTING_ADAPTOR },
                ...(compilesSources
                    ? [{ stepType: JobStepType.COMPILING }]
                    : []),
            ],
        };

        const timings = {
            testAdapter: { start: 0, end: 0 },
            compileExplores: { start: 0, end: 0 },
            getConfig: { start: 0, end: 0 },
            yaml: { start: 0, end: 0 },
            parameters: { start: 0, end: 0 },
            cacheExplores: { start: 0, end: 0 },
        };

        const cleanup: {
            adapter: ProjectAdapter | null;
            lease: WarehouseConnectionLease | null;
            started: boolean;
        } = { adapter: null, lease: null, started: false };
        try {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'update',
                    subject('Project', updatedProject),
                )
            ) {
                throw new ForbiddenError();
            }

            if (updatedProject.warehouseConnection === undefined) {
                throw new Error(
                    `Missing warehouseConnection details on project ${projectUuid}'}`,
                );
            }
            if (
                !this.lightdashConfig.warehouseClient
                    .resolveTestAndCompileCredentials
            ) {
                updatedProject.warehouseConnection =
                    await this.repairStalePreviewSsoCredentials(
                        projectUuid,
                        updatedProject.warehouseConnection,
                    );
            }

            const storedCredentials = updatedProject.warehouseConnection;
            await this.jobModel.update(job.jobUuid, {
                jobStatus: JobStatusType.RUNNING,
            });
            timings.testAdapter.start = performance.now();
            const {
                adapter: primaryAdapter,
                lease,
                warehouseCredentials,
                cachedWarehouse,
                dbtVersionOption,
                dbtPartialParse,
                dbtTargetPolicy,
            } = await this.jobModel.tryJobStep(
                job.jobUuid,
                JobStepType.TESTING_ADAPTOR,
                async () => {
                    const tested = await this.testProjectAdapter(
                        {
                            ...updatedProject,
                            warehouseConnection: {
                                kind: 'stored',
                                projectUuid,
                                credentials: storedCredentials,
                            },
                        },
                        user,
                        'project_update',
                        method,
                        projectUuid,
                        updatedProject.organizationUuid,
                        compileSourcesIndividually,
                    );
                    cleanup.adapter = tested.adapter;
                    cleanup.lease = tested.lease;
                    return tested;
                },
            );
            timings.testAdapter.end = performance.now();
            // Source git clones built only to read manifests for the merge.
            const manifestFetchAdapters: ProjectAdapter[] = [];
            if (compilesSources) {
                const compileResult = await this.jobModel.tryJobStep(
                    job.jobUuid,
                    JobStepType.COMPILING,
                    async () => {
                        if (!compileSourcesIndividually)
                            await this.assertProjectCompilesWithFlagOff(
                                projectUuid,
                                updatedProject.dbtConnection.type,
                            );
                        // Merge additional dbt sources (flag-gated, N=0
                        // short-circuit) so "Test & deploy" yields the same
                        // combined explore set as "Refresh dbt".
                        let compileAdapter = primaryAdapter;
                        let stagedMergedManifest: Buffer | undefined;
                        let connectionWarnings: string[] | undefined;
                        let failedDbtSourceUuids: string[] | undefined;
                        let skippedSources:
                            | CompileJobSkippedSource[]
                            | undefined;
                        let pendingNaming: PendingExploreNaming | undefined;
                        let compiledSources: CompiledSourceSet | undefined;
                        let multiConnection: MultiConnectionCompilation | null =
                            null;
                        try {
                            const trackingParams = {
                                projectUuid,
                                organizationUuid: user.organizationUuid,
                                userUuid: user.userUuid,
                                jobUuid: job.jobUuid,
                            };
                            const primary = {
                                adapter: primaryAdapter,
                                connection: lease,
                                warehouseCredentials,
                                cachedWarehouse,
                                dbtVersionOption,
                                dbtPartialParse,
                                dbtTargetPolicy,
                            };
                            if (
                                (await this.projectModel.getConnectionRoute(
                                    projectUuid,
                                    {
                                        kind: 'original',
                                    },
                                )) === 'multi'
                            ) {
                                multiConnection =
                                    await this.compileMultiConnectionProject({
                                        compileSourcesIndividually,
                                        projectUuid,
                                        jobUuid: job.jobUuid,
                                        organizationUuid: user.organizationUuid,
                                        userUuid: user.userUuid,
                                        primary,
                                        manifestFetchAdapters,
                                        trackingParams,
                                    });
                                manifestFetchAdapters.push(primaryAdapter);
                                compileAdapter =
                                    multiConnection.originalAdapter;
                            } else {
                                ({
                                    adapter: compileAdapter,
                                    stagedMergedManifest,
                                    connectionWarnings,
                                    failedDbtSourceUuids,
                                    skippedSources,
                                    exploreNaming: pendingNaming,
                                    compiledSources,
                                } = await this.resolveCompileAdapter({
                                    compileSourcesIndividually,
                                    projectUuid,
                                    jobUuid: job.jobUuid,
                                    organizationUuid: user.organizationUuid,
                                    userUuid: user.userUuid,
                                    primary,
                                    manifestFetchAdapters,
                                }));
                            }
                            timings.compileExplores.start = performance.now();
                            const { exploreStream, exploreNaming } =
                                multiConnection
                                    ? {
                                          exploreStream:
                                              multiConnection.exploreStream,
                                          exploreNaming: undefined,
                                      }
                                    : await ProjectService.prepareNamedExploreStream(
                                          compileAdapter,
                                          trackingParams,
                                          pendingNaming,
                                      );
                            await this.saveCompiledDbtManifestBestEffort(
                                projectUuid,
                                user.organizationUuid,
                                compileAdapter,
                                ProjectService.isWholeCacheCompile({
                                    multiConnection,
                                    stagedMergedManifest,
                                    exploreNaming,
                                })
                                    ? job.jobUuid
                                    : null,
                            );
                            timings.compileExplores.end = performance.now();
                            timings.getConfig.start = performance.now();
                            const lightdashProjectConfig =
                                await ProjectService.getLightdashProjectConfigForSave(
                                    compileAdapter,
                                    trackingParams,
                                );
                            const projectContext =
                                await this.getProjectContextFromAdapter({
                                    adapter: compileAdapter,
                                    user,
                                    organizationUuid: user.organizationUuid,
                                });
                            const writeProjectContextAfterNaming =
                                this.prepareProjectContextAfterNaming(
                                    projectUuid,
                                    compileAdapter,
                                    projectContext,
                                );
                            timings.getConfig.end = performance.now();

                            throwIfCompileAborted();
                            timings.yaml.start = performance.now();
                            await this.replaceYamlTagsWithoutPermissionCheck(
                                user,
                                user.organizationUuid,
                                projectUuid,
                                // TODO: Create util to generate categories from lightdashProjectConfig - this is used as well in deploy.ts
                                Object.entries(
                                    lightdashProjectConfig.spotlight
                                        ?.categories || {},
                                ).map(([key, category]) => ({
                                    yamlReference: key,
                                    name: category.label,
                                    color: category.color ?? 'gray',
                                })),
                            );
                            timings.yaml.end = performance.now();
                            timings.parameters.start = performance.now();
                            if (
                                lightdashProjectConfig.parameters !== undefined
                            ) {
                                await this.replaceProjectParameters({
                                    user,
                                    projectUuid,
                                    parameters:
                                        lightdashProjectConfig.parameters,
                                });
                            }
                            await this.projectModel.setTableGroups(
                                projectUuid,
                                lightdashProjectConfig.table_groups,
                            );
                            // Mirrors CLI deploy semantics: only overwrite
                            // stored defaults when the config file defines them
                            if (lightdashProjectConfig.defaults) {
                                await this.projectModel.updateProjectDefaults(
                                    projectUuid,
                                    lightdashProjectConfig.defaults,
                                );
                            }
                            if (!writeProjectContextAfterNaming) {
                                await this.replaceProjectContext(
                                    projectUuid,
                                    projectContext,
                                );
                            }
                            timings.parameters.end = performance.now();
                            timings.cacheExplores.start = performance.now();
                            const assertFirstSourcePresent =
                                compileSourcesIndividually &&
                                updatedProject.dbtConnection.type !==
                                    DbtProjectType.NONE
                                    ? this.checkFirstSourceAtPublication(
                                          projectUuid,
                                          'A source was removed while this project compiled. Run Test & deploy again.',
                                      )
                                    : undefined;
                            const result =
                                await this.saveExploreStreamToCacheAndIndexCatalog(
                                    {
                                        userUuid: user.userUuid,
                                        projectUuid,
                                        exploreStream,
                                        multiConnection,
                                        connectionWarnings,
                                        failedDbtSourceUuids,
                                        skippedSources,
                                        compiledSources,
                                        exploreNaming,
                                        writeProjectContextAfterNaming,
                                        beforeWrite: assertFirstSourcePresent,
                                        compilationSource,
                                        jobUuid: job.jobUuid,
                                        requestMethod: method,
                                        projectConfigDefaults:
                                            lightdashProjectConfig.defaults,
                                    },
                                );
                            await this.persistMergedManifest(
                                projectUuid,
                                stagedMergedManifest,
                            );
                            timings.cacheExplores.end = performance.now();

                            return result;
                        } finally {
                            cleanup.started = true;
                            try {
                                await compileAdapter.destroy();
                            } finally {
                                await lease.release();
                            }
                            // Clean up the per-source git clones used only to
                            // read manifests for the merge.
                            await Promise.all(
                                manifestFetchAdapters.map((manifestAdapter) =>
                                    manifestAdapter
                                        .destroy()
                                        .catch((destroyError) => {
                                            this.logger.warn(
                                                'Failed to destroy a dbt source adapter after manifest merge',
                                                { error: destroyError },
                                            );
                                        }),
                                ),
                            );
                        }
                    },
                );
                await this.jobModel.update(job.jobUuid, {
                    jobStatus: JobStatusType.DONE,
                    jobResults: compileResult,
                });
                disarmCompileShutdown();
            } else {
                try {
                    await this.jobModel.update(job.jobUuid, {
                        jobStatus: JobStatusType.DONE,
                        jobResults: { projectUuid },
                    });
                } finally {
                    cleanup.started = true;
                    try {
                        await primaryAdapter.destroy();
                    } finally {
                        await lease.release();
                    }
                }
            }
            const projectWithWarehouse = {
                ...updatedProject,
                warehouseConnection: updatedProject.warehouseConnection,
            };
            this.analytics.track({
                event: 'project.updated',
                userId: user.userUuid,
                properties: ProjectService.getAnalyticProperties(
                    projectWithWarehouse,
                    projectUuid,
                    user,
                    method,
                ),
            });
            const totalTime = performance.now() - totalStartTime;
            const durationTestAdapter =
                timings.testAdapter.end - timings.testAdapter.start;
            const durationCompileExplores =
                timings.compileExplores.end - timings.compileExplores.start;
            const durationGetConfig =
                timings.getConfig.end - timings.getConfig.start;
            const durationYaml = timings.yaml.end - timings.yaml.start;
            const durationParameters =
                timings.parameters.end - timings.parameters.start;
            const durationCacheExplores =
                timings.cacheExplores.end - timings.cacheExplores.start;

            this.logger.info(
                `testAndCompileProject completed in ${totalTime.toFixed(2)}ms`,
                {
                    totalTimeMs: totalTime,
                    sections: {
                        testAdapterMs: durationTestAdapter.toFixed(2),
                        compileExploresMs: durationCompileExplores.toFixed(2),
                        getConfigMs: durationGetConfig.toFixed(2),
                        yamlMs: durationYaml.toFixed(2),
                        parametersMs: durationParameters.toFixed(2),
                        cacheExploresMs: durationCacheExplores.toFixed(2),
                    },
                },
            );
        } catch (error) {
            if (error instanceof CompileInterruptedError) {
                await this._markInterruptedCompileAsFailed(
                    job.jobUuid,
                    error.message,
                );
            } else {
                await this.jobModel.setPendingJobsToSkipped(job.jobUuid);
                await this.jobModel.update(job.jobUuid, {
                    jobStatus: JobStatusType.ERROR,
                });
            }
            throw error;
        } finally {
            if (!cleanup.started && cleanup.adapter && cleanup.lease) {
                try {
                    await cleanup.adapter.destroy();
                } catch (destroyError) {
                    this.logger.warn(
                        'Failed to destroy a project adapter after job step failure',
                        { error: destroyError },
                    );
                } finally {
                    await cleanup.lease.release();
                }
            }
            disarmCompileShutdown();
        }
    }

    /**
     * Resolves the org's GitHub App installation into the connection and
     * refuses to persist an OAuth connection that has none. Without this,
     * "OAuth" could be saved with an empty installation id and the adapter
     * would quietly use whatever PAT was merged back from the previous save
     * (PROD-11711).
     */
    private async resolveGithubInstallationForSave(
        dbtConnection: DbtProjectConfig,
        organizationUuid: string | undefined,
    ): Promise<DbtProjectConfig> {
        const resolved = await this.resolveDbtConnectionInstallationId(
            dbtConnection,
            organizationUuid,
        );
        assertGithubInstallationResolved(resolved);
        return resolved;
    }

    /**
     * Looks up the org's current GitHub installation_id and applies it to the
     * connection (see applyCurrentGithubInstallationId) before building the
     * adapter.
     */
    private async resolveDbtConnectionInstallationId(
        dbtConnection: DbtProjectConfig,
        organizationUuid: string | undefined,
    ): Promise<DbtProjectConfig> {
        if (
            dbtConnection.type !== DbtProjectType.GITHUB ||
            dbtConnection.authorization_method !== 'installation_id' ||
            !organizationUuid ||
            !this.githubAppInstallationsModel
        ) {
            return dbtConnection;
        }
        const currentInstallationId =
            await this.githubAppInstallationsModel.findInstallationId(
                organizationUuid,
            );
        const resolved = applyCurrentGithubInstallationId(
            dbtConnection,
            currentInstallationId,
        );
        if (resolved !== dbtConnection) {
            this.logger.info(
                'Using current org GitHub installation_id instead of stale project value',
                { organizationUuid },
            );
        }
        return resolved;
    }

    private async testProjectAdapter(
        data: Omit<UpdateProject, 'warehouseConnection'> & {
            warehouseConnection: TestProjectAdapterCredentials;
        },
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        context: 'project_create' | 'project_update',
        method: RequestMethod,
        projectUuid: string | null,
        projectOrganizationUuid: string | null,
        compileSourcesIndividually = false,
    ): Promise<{
        adapter: ProjectAdapter;
        lease: WarehouseConnectionLease;
        warehouseCredentials: CreateWarehouseCredentials;
        cachedWarehouse: CachedWarehouse;
        dbtVersionOption: DbtVersionOption;
        dbtPartialParse: boolean;
        dbtTargetPolicy: DbtTargetPolicy;
    }> {
        const testedConnectionProperties = {
            organizationId:
                projectOrganizationUuid ?? user.organizationUuid ?? null,
            projectId: projectUuid,
            warehouseType: data.warehouseConnection.credentials.type,
            authenticationType:
                ProjectService.getWarehouseAuthenticationType(
                    data.warehouseConnection.credentials,
                ) ?? null,
            context,
            method,
            onboardingFlow: 'new' as const,
        };
        let lease: WarehouseConnectionLease | null = null;
        let adapter: ProjectAdapter | undefined;
        try {
            const organizationUuid =
                user.organizationUuid ??
                (projectUuid === null
                    ? undefined
                    : (await this.projectModel.getSummary(projectUuid))
                          .organizationUuid);
            if (organizationUuid === undefined) {
                throw new ForbiddenError('User is not part of an organization');
            }
            const connectionContext = connectionContextFromUser(
                { userUuid: user.userUuid },
                { organizationUuid, queryContext: null, purpose: 'compile' },
            );
            const input = data.warehouseConnection;
            let connectionRef: WarehouseConnectionLeaseRef;
            switch (input.kind) {
                case 'submitted_resolved':
                    connectionRef = {
                        kind: 'compile',
                        projectUuid,
                        credentials: input.credentials,
                        tunnelOptions: this.connectionTestTunnelOptions(),
                    };
                    break;
                case 'stored':
                    if (
                        this.lightdashConfig.warehouseClient
                            .resolveTestAndCompileCredentials
                    ) {
                        const resolution =
                            await this.warehouseClientFactory.resolveWarehouseCredentials(
                                {
                                    kind: 'binding',
                                    projectUuid: input.projectUuid,
                                    binding: { kind: 'original' },
                                },
                                connectionContext,
                            );
                        connectionRef = {
                            kind: 'compile',
                            projectUuid: input.projectUuid,
                            credentials: resolution.warehouseCredentials,
                            tunnelOptions: this.connectionTestTunnelOptions(),
                        };
                    } else {
                        connectionRef = {
                            kind: 'bypass',
                            mode: 'test_and_compile',
                            projectUuid: input.projectUuid,
                            credentials: prepareWarehouseOAuthCredentials(
                                input.credentials,
                            ),
                            tunnelOptions: this.connectionTestTunnelOptions(),
                        };
                    }
                    break;
                default:
                    return assertUnreachable(
                        input,
                        'Unknown test adapter credentials',
                    );
            }
            lease =
                await this.warehouseClientFactory.acquireWarehouseConnection(
                    connectionRef,
                    connectionContext,
                );
            const dbtConnection = await this.resolveDbtConnectionInstallationId(
                data.dbtConnection,
                user.organizationUuid,
            );
            const warehouseCredentials = lease.connectionCredentials;
            const cachedWarehouse: CachedWarehouse = {
                warehouseCatalog: undefined,
                onWarehouseCatalogChange: () => {},
            };
            const dbtVersionOption =
                data.dbtVersion || DefaultSupportedDbtVersion;
            const dbtPartialParse =
                projectUuid !== null &&
                (await this.isDbtPartialParseEnabled(user));
            const dbtTargetPolicy = await this.getDbtTargetPolicy(
                projectOrganizationUuid ?? user.organizationUuid,
            );
            const resolvedLease = lease;
            adapter = await projectAdapterFromConfig(
                dbtConnection,
                lease.warehouseClient,
                cachedWarehouse,
                dbtVersionOption,
                this.lightdashConfig.dbt.environmentVariableAllowlist,
                dbtPartialParse && projectUuid !== null
                    ? getDbtPartialParseBaseline({
                          projectUuid,
                          dbtSourceUuid: null,
                          access: 'read-write',
                      })
                    : null,
                {
                    resolve: () =>
                        this.warehouseClientFactory.toDbtTarget(
                            resolvedLease.warehouseCredentials,
                            warehouseCredentials,
                            dbtTargetPolicy,
                        ),
                    policy: dbtTargetPolicy,
                },
                this.analytics,
            );
            if (
                await this.compilesWithOtherSources(
                    dbtConnection,
                    projectUuid,
                    compileSourcesIndividually,
                )
            )
                await adapter.test({ compilesWithOtherSources: true });
            else await adapter.test();
            if (usesAwsWebIdentity(warehouseCredentials)) {
                await this.projectModel.awsWebIdentity.assertRoleRequiresAudience(
                    warehouseCredentials,
                );
            }
            this.analytics.track({
                event: 'warehouse_connection.tested',
                userId: user.userUuid,
                properties: {
                    ...testedConnectionProperties,
                    result: 'success',
                    stage:
                        data.dbtConnection.type === DbtProjectType.NONE
                            ? 'warehouse'
                            : 'dbt',
                    errorCategory: null,
                },
            });
            return {
                adapter,
                lease,
                warehouseCredentials,
                cachedWarehouse,
                dbtVersionOption,
                dbtPartialParse,
                dbtTargetPolicy,
            };
        } catch (error) {
            const errorType =
                error instanceof Error && error.constructor.name
                    ? error.constructor.name
                    : 'UnknownError';
            this.analytics.track({
                event: 'warehouse_connection.tested',
                userId: user.userUuid,
                properties: {
                    ...testedConnectionProperties,
                    result: 'failure',
                    errorType,
                    ...classifyConnectionTestError(error),
                },
            });
            Logger.error(`Error testing project adapter: ${error}`);
            try {
                await adapter?.destroy();
            } finally {
                await lease?.release();
            }
            throw error;
        }
    }

    private async compilesWithOtherSources(
        dbtConnection: DbtProjectConfig,
        projectUuid: string | null,
        compileSourcesIndividually: boolean,
    ): Promise<boolean> {
        if (
            !compileSourcesIndividually ||
            projectUuid === null ||
            !(
                dbtConnection.type === DbtProjectType.GITHUB ||
                dbtConnection.type === DbtProjectType.BITBUCKET
            ) ||
            dbtConnection.semanticLayer !== 'lightdash'
        )
            return false;
        return this.projectDbtSourcesModel.hasSources(projectUuid);
    }

    private connectionTestTunnelOptions() {
        return {
            staticIp: this.lightdashConfig.staticIp || null,
            probeForward: true,
        };
    }

    /**
     * Tests warehouse credentials hop by hop without saving them. Secrets the
     * form does not send are taken from the saved project, as on save.
     */
    async testWarehouseConnection(
        account: RegisteredAccount,
        projectUuid: string,
        warehouseConnection: CreateWarehouseCredentialsWithOptionalSecrets,
    ): Promise<WarehouseConnectionTestResults> {
        assertIsAccountWithOrg(account);
        const savedProject =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
                'update',
                subject('Project', {
                    organizationUuid: savedProject.organizationUuid,
                    projectUuid: savedProject.projectUuid,
                    upstreamProjectUuid: savedProject.upstreamProjectUuid,
                    type: savedProject.type,
                    createdByUserUuid: savedProject.createdByUserUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        ProjectService.assertEmbeddedCredentialsAreInternal(
            warehouseConnection,
        );
        const merged = savedProject.warehouseConnection
            ? ProjectModel.mergeMissingWarehouseSecrets(
                  warehouseConnection,
                  savedProject.warehouseConnection,
              )
            : warehouseConnection;
        if (isMissingBigqueryKeyfile(merged)) {
            return buildConnectionTestResults([
                {
                    stage: 'database',
                    status: 'failed',
                    message:
                        'No service account key file. Paste the key file, or save the connection with one first.',
                },
            ]);
        }
        const resolved = await this._resolveWarehouseClientCredentials(
            { warehouseConnection: fillOmittedSecrets(merged) },
            account.user.userUuid,
            savedProject.organizationUuid,
        );
        return this.runWarehouseConnectionHops(
            resolved.warehouseConnection,
            connectionContextFromAccount(account, {
                organizationUuid: savedProject.organizationUuid,
                queryContext: null,
                purpose: 'query',
            }),
        );
    }

    async testWarehouseConnectionCredentials(
        account: RegisteredAccount,
        organizationUuid: string,
        warehouseConnection: CreateWarehouseCredentials,
    ): Promise<WarehouseConnectionTestResults> {
        const { result } = await this.testWarehouseConnectionCredentialsForSave(
            account,
            organizationUuid,
            warehouseConnection,
        );
        return result;
    }

    async testWarehouseConnectionCredentialsForSave(
        account: RegisteredAccount,
        organizationUuid: string,
        warehouseConnection: CreateWarehouseCredentials,
    ): Promise<{
        credentials: CreateWarehouseCredentials;
        result: WarehouseConnectionTestResults;
    }> {
        if (isMissingBigqueryKeyfile(warehouseConnection)) {
            return {
                credentials: warehouseConnection,
                result: buildConnectionTestResults([
                    {
                        stage: 'database',
                        status: 'failed',
                        message:
                            'No service account key file. Paste the key file, or save the connection with one first.',
                    },
                ]),
            };
        }
        const resolved = await this._resolveWarehouseClientCredentials(
            { warehouseConnection },
            account.user.userUuid,
            organizationUuid,
        );
        return {
            credentials: resolved.warehouseConnection,
            result: await this.runWarehouseConnectionHops(
                resolved.warehouseConnection,
                connectionContextFromAccount(account, {
                    organizationUuid,
                    queryContext: null,
                    purpose: 'query',
                }),
            ),
        };
    }

    private async runWarehouseConnectionHops(
        credentials: CreateWarehouseCredentials,
        context: ConnectionContext,
    ): Promise<WarehouseConnectionTestResults> {
        const usesTunnel =
            (credentials.type === WarehouseTypes.POSTGRES ||
                credentials.type === WarehouseTypes.REDSHIFT) &&
            !!credentials.useSshTunnel;
        const tunnelHops = usesTunnel ? tunnelHopsAllOk() : [];
        const databaseFailure = (error: unknown) =>
            buildConnectionTestResults([
                ...tunnelHops,
                {
                    stage: 'database',
                    status: 'failed',
                    message: getErrorMessage(error),
                },
            ]);
        try {
            return await this.warehouseClientFactory.withWarehouseClient(
                {
                    kind: 'bypass',
                    mode: 'connection_test',
                    projectUuid: null,
                    credentials: prepareWarehouseOAuthCredentials(credentials),
                    tunnelOptions: this.connectionTestTunnelOptions(),
                },
                context,
                async ({ warehouseClient }) => {
                    try {
                        await warehouseClient.test();
                        if (usesAwsWebIdentity(credentials)) {
                            await this.projectModel.awsWebIdentity.assertRoleRequiresAudience(
                                credentials,
                            );
                        }
                        return buildConnectionTestResults([
                            ...tunnelHops,
                            { stage: 'database', status: 'ok', message: null },
                        ]);
                    } catch (error) {
                        return databaseFailure(error);
                    }
                },
            );
        } catch (error) {
            if (error instanceof WarehouseClientConstructionError) {
                return databaseFailure(error.originalError);
            }
            if (
                error instanceof SshTunnelError &&
                isSshTunnelErrorData(error.data)
            ) {
                return buildConnectionTestResults([
                    ...tunnelHopsFailedAt(error.data.stage, error.message),
                    { stage: 'database', status: 'skipped', message: null },
                ]);
            }
            throw error;
        }
    }

    async previewDataTimezone(
        account: RegisteredAccount,
        body: DataTimezonePreviewRequest,
    ): Promise<ApiDataTimezonePreviewResults> {
        assertIsAccountWithOrg(account);
        if (
            !(await this.isTimezoneSupportEnabled({
                userUuid: account.user.userUuid,
                organizationUuid: account.organization.organizationUuid,
            }))
        ) {
            throw new ForbiddenError('Timezone support is not enabled');
        }

        const auditedAbility = this.createAuditedAbility(account);

        // Edit flow sources secrets from storage and overrides only the unsaved
        // data timezone - the frontend never sends credentials. Create flow uses
        // the just-typed credentials.
        let effectiveCredentials: CreateWarehouseCredentials;
        let projectTimezone = 'UTC';
        // The organization that owns the connection being previewed.
        let connectionOrganizationUuid = account.organization.organizationUuid;
        if (body.mode === 'edit') {
            const stored = await this.projectModel.getWithSensitiveFields(
                body.projectUuid,
            );
            if (auditedAbility.cannot('update', subject('Project', stored))) {
                throw new ForbiddenError();
            }
            // A switched-but-unsaved warehouse type can't be merged with stored
            // secrets, so ask for a save rather than failing mid-connect.
            if (
                !stored.warehouseConnection ||
                stored.warehouseConnection.type !== body.warehouseType
            ) {
                throw new ParameterError(
                    'Save the warehouse connection before previewing a different warehouse type.',
                );
            }
            effectiveCredentials = {
                ...stored.warehouseConnection,
                dataTimezone: body.dataTimezone ?? undefined,
            };
            connectionOrganizationUuid = stored.organizationUuid;
            projectTimezone = await this.getQueryTimezoneForProject(
                body.projectUuid,
            );
        } else {
            if (
                auditedAbility.cannot(
                    'create',
                    subject('Project', {
                        organizationUuid: account.organization.organizationUuid,
                        type: ProjectType.DEFAULT,
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            ProjectService.assertEmbeddedCredentialsAreInternal(
                body.credentials,
            );
            effectiveCredentials = body.credentials;
        }

        // The data timezone is set as the warehouse session timezone (the
        // client interpolates it raw), so validate it before connecting.
        const { dataTimezone } = effectiveCredentials;
        if (dataTimezone && !isValidTimezone(dataTimezone)) {
            throw new ParameterError('Invalid data timezone');
        }

        const connectionContext = connectionContextFromAccount(account, {
            organizationUuid: connectionOrganizationUuid,
            queryContext: QueryExecutionContext.API,
        });
        let warehouseRef: WarehouseClientRef;
        if (
            this.lightdashConfig.warehouseClient
                .resolveTimezonePreviewCredentials
        ) {
            if (body.mode === 'edit') {
                const resolution =
                    await this.warehouseClientFactory.resolveWarehouseCredentials(
                        {
                            kind: 'binding',
                            projectUuid: body.projectUuid,
                            binding: { kind: 'original' },
                        },
                        connectionContext,
                    );
                warehouseRef = {
                    kind: 'resolved',
                    projectUuid: body.projectUuid,
                    credentials: {
                        ...resolution.warehouseCredentials,
                        dataTimezone,
                    },
                    aiPlan: resolution.aiPlan,
                    warehouseConnectionUuid: resolution.warehouseConnectionUuid,
                    connectionRoute: resolution.connectionRoute,
                    cachePolicy: 'disabled',
                };
            } else {
                ProjectService.assertOrganizationWarehouseCredentialsRemoved({
                    warehouseConnection: body.credentials,
                });
                const { warehouseConnection } =
                    await this._resolveWarehouseClientCredentials(
                        { warehouseConnection: body.credentials },
                        account.user.userUuid,
                        connectionOrganizationUuid,
                    );
                warehouseRef = {
                    kind: 'resolved',
                    projectUuid: null,
                    credentials: { ...warehouseConnection, dataTimezone },
                    aiPlan: null,
                    warehouseConnectionUuid: null,
                    connectionRoute: null,
                    cachePolicy: 'disabled',
                };
            }
        } else {
            warehouseRef = {
                kind: 'bypass',
                mode: 'timezone_preview',
                projectUuid: body.mode === 'edit' ? body.projectUuid : null,
                credentials:
                    prepareWarehouseOAuthCredentials(effectiveCredentials),
            };
        }
        return this.warehouseClientFactory.withWarehouseClient(
            warehouseRef,
            connectionContext,
            async ({ warehouseClient }) => {
                const adapterType = warehouseClient.getAdapterType();
                // A fixed wall-clock, read through the session timezone the client
                // sets from dataTimezone (the third runQuery arg below).
                const nowWallClock = currentUtcWallClock();
                const sql = buildDataTimezonePreviewSql(
                    adapterType,
                    nowWallClock,
                );
                const queryTags: RunQueryTags = withAgentMarkerTag({
                    organization_uuid: account.organization.organizationUuid,
                    user_uuid: account.user.userUuid,
                    query_context: QueryExecutionContext.API,
                });
                const { rows } = await warehouseClient.runQuery(
                    sql,
                    queryTags,
                    dataTimezone,
                );
                if (rows.length === 0) {
                    throw new UnexpectedServerError(
                        'Data timezone preview query returned no rows',
                    );
                }
                return buildDataTimezonePreviewResponse({
                    row: rows[0],
                    nowWallClock,
                    projectTimezone,
                    dataTimezone,
                });
            },
        );
    }

    async delete(projectUuid: string, user: SessionUser): Promise<void> {
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'delete',
                subject('Project', {
                    type: project.type,
                    organizationUuid: project.organizationUuid,
                    projectUuid: project.projectUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                    createdByUserUuid: project.createdByUserUuid,
                    metadata: {
                        createdByUserUuid: project.createdByUserUuid,
                        type: project.type,
                    },
                }),
            )
        ) {
            throw new ForbiddenError(
                `User does not have permission to delete project`,
            );
        }

        if (project.type === ProjectType.TRAINING) {
            // Deleting the playground takes every learner's copy with it and
            // switches Learn off for the org, so it is an org admin's call
            // (the same permission Enable Learn needs), not a project
            // admin's.
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('Organization', {
                        organizationUuid: project.organizationUuid,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    'Only an organization admin can delete the training playground',
                );
            }
            // The copies exist only as sandboxes of this project; without it
            // they would linger as ordinary previews until they expire.
            const copies = (
                await this.projectModel.getAllByOrganizationUuid(
                    project.organizationUuid,
                )
            ).filter(
                (candidate) =>
                    candidate.type === ProjectType.PREVIEW &&
                    candidate.provisioningSource === 'training' &&
                    candidate.upstreamProjectUuid === projectUuid,
            );
            await Promise.all(
                copies.map((copy) =>
                    this.deletePreviewAndAppFiles(copy.projectUuid),
                ),
            );
        }

        if (project.provisioningSource === 'playground') {
            await this.projectModel.deleteContentInBatches(projectUuid);
            await this.onboardingModel.runInPlaygroundProvisioningLock(
                project.organizationUuid,
                async (trx) => {
                    await this.onboardingModel.getByOrganizationUuid(
                        project.organizationUuid,
                        trx,
                    );
                    await this.onboardingModel.update(
                        project.organizationUuid,
                        { playgroundProjectDeletedAt: new Date() },
                        trx,
                    );
                    await this.projectModel.delete(projectUuid, trx);
                },
            );
        } else {
            await this.projectModel.delete(projectUuid);
        }

        this.analytics.track({
            event: 'project.deleted',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                isPreview: project.type === ProjectType.PREVIEW,
            },
        });
    }

    async deleteExpiredPreviewProjects(): Promise<number> {
        const expiredProjects =
            await this.projectModel.getExpiredPreviewProjects();

        let deletedCount = 0;
        // Each preview deletion cascades through shared content tables. Keep
        // only one in flight so an expiry sweep cannot multiply that work.
        for (const { projectUuid } of expiredProjects) {
            try {
                // A preview can carry copied data apps (every training copy
                // does); deleting the rows alone leaves their bundles in the
                // bucket for good.
                // eslint-disable-next-line no-await-in-loop -- Each preview must finish before the next cascade starts.
                await this.deletePreviewAndAppFiles(projectUuid);
                deletedCount += 1;
                this.logger.info(
                    `Deleted expired preview project: ${projectUuid}`,
                );
            } catch (error) {
                this.logger.error(
                    `Failed to delete expired preview project ${projectUuid}`,
                    { error },
                );
            }
        }

        return deletedCount;
    }

    private async prepareCompileAdapter(
        projectUuid: string,
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
    ) {
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'compileProject',
            );
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        if (!project.warehouseConnection) {
            throw new MissingWarehouseCredentialsError(
                'Warehouse credentials must be provided to connect to your dbt project',
            );
        }
        const warehouseCredentials = this.lightdashConfig.warehouseClient
            .resolveCompileCredentials
            ? (
                  await this.warehouseClientFactory.resolveWarehouseCredentials(
                      {
                          kind: 'binding',
                          projectUuid,
                          binding: { kind: 'original' },
                      },
                      connectionContextFromUser(
                          { userUuid: user.userUuid },
                          {
                              organizationUuid: project.organizationUuid,
                              queryContext: null,
                              purpose: 'compile',
                          },
                      ),
                  )
              ).warehouseCredentials
            : await this.prepareLegacyCompileCredentials(project, user);
        const cachedWarehouseCatalog =
            await this.projectModel.getWarehouseFromCache(projectUuid);

        const dbtConnection = await this.resolveDbtConnectionInstallationId(
            project.dbtConnection,
            user.organizationUuid,
        );

        const cachedWarehouse: CachedWarehouse = {
            warehouseCatalog: cachedWarehouseCatalog,
            onWarehouseCatalogChange: async (warehouseCatalog) => {
                await this.projectModel.saveWarehouseToCache(
                    projectUuid,
                    warehouseCatalog,
                );
            },
        };
        const dbtVersionOption =
            project.dbtVersion || DefaultSupportedDbtVersion;
        const dbtPartialParse = await this.isDbtPartialParseEnabled(user);
        return {
            project,
            dbtConnection,
            warehouseCredentials,
            cachedWarehouse,
            dbtVersionOption,
            dbtPartialParse,
        };
    }

    private async prepareLegacyCompileCredentials(
        project: Awaited<ReturnType<ProjectModel['getWithSensitiveFields']>>,
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
    ): Promise<CreateWarehouseCredentials> {
        const { projectUuid } = project;
        if (!project.warehouseConnection) {
            throw new MissingWarehouseCredentialsError(
                'Warehouse credentials must be provided to connect to your dbt project',
            );
        }
        let { warehouseConnection } = project;
        warehouseConnection = await this.repairStalePreviewSsoCredentials(
            projectUuid,
            warehouseConnection,
        );
        if (
            warehouseConnection.type === WarehouseTypes.SNOWFLAKE &&
            warehouseConnection.authenticationType === 'sso' &&
            warehouseConnection.refreshToken
        ) {
            const owner: CredentialOwner = {
                kind: 'project',
                uuid: projectUuid,
            };
            const resolved =
                await this.snowflakeOAuthCredentialResolver.refresh(
                    {
                        connection: warehouseConnection,
                        stored: warehouseConnection,
                        owner,
                        context: connectionContextFromUser(user, {
                            organizationUuid: project.organizationUuid,
                            queryContext: null,
                            purpose: 'compile',
                        }),
                        projectUuid,
                        warehouseConnectionUuid: null,
                        credentialKind: WarehouseCredentialKind.COMPILE,
                        aiPlan: null,
                    },
                    {
                        errorPolicy: 'raw',
                        legacyOwner: { kind: 'project', uuid: projectUuid },
                    },
                );
            warehouseConnection = prepareWarehouseOAuthCredentials(
                resolved.clientCredentials,
            );
        }

        if (
            warehouseConnection.type === WarehouseTypes.DATABRICKS &&
            (warehouseConnection.authenticationType ===
                DatabricksAuthenticationType.OAUTH_M2M ||
                warehouseConnection.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_U2M)
        ) {
            let selectionSource: CredentialSelectionSource = {
                owner: { kind: 'project', uuid: projectUuid },
            };
            let selected = warehouseConnection;
            if (
                selected.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_U2M &&
                !selected.refreshToken
            ) {
                const policy = await resolvePersonalCredentialPolicy(
                    this.featureFlagModel,
                    {
                        organizationUuid: project.organizationUuid,
                        userUuid: user.userUuid,
                    },
                );
                const userCreds =
                    await this.userWarehouseCredentialsModel.findForProjectWithSecrets(
                        projectUuid,
                        user.userUuid,
                        WarehouseTypes.DATABRICKS,
                        policy,
                    );
                if (policy.strictPersonalOverlay && userCreds) {
                    const refreshSource = {
                        credentials: userCreds.credentials,
                        fallback: selected,
                        personalCredentialPolicy: policy,
                    };
                    const composed = composePersonalWarehouseCredentials(
                        selected,
                        projectPersonalWarehouseCredentials(
                            userCreds.credentials,
                        ),
                    );
                    if (composed.type !== WarehouseTypes.DATABRICKS)
                        throw new ParameterError(
                            'Personal warehouse credentials do not match this connection.',
                        );
                    selected = composed;
                    selectionSource = {
                        owner: {
                            kind: 'user',
                            uuid: userCreds.uuid,
                            purpose: UserWarehouseCredentialPurpose.DEFAULT,
                        },
                        refreshSource,
                    };
                } else if (
                    userCreds?.credentials.type === WarehouseTypes.DATABRICKS &&
                    userCreds.credentials.authenticationType ===
                        DatabricksAuthenticationType.OAUTH_U2M &&
                    userCreds.credentials.refreshToken
                ) {
                    const refreshSource = {
                        credentials: userCreds.credentials,
                        fallback: selected,
                        personalCredentialPolicy: policy,
                    };
                    selected = {
                        ...selected,
                        refreshToken: userCreds.credentials.refreshToken,
                        oauthClientId:
                            userCreds.credentials.oauthClientId ||
                            selected.oauthClientId,
                    };
                    selectionSource = {
                        owner: {
                            kind: 'user',
                            uuid: userCreds.uuid,
                            purpose: UserWarehouseCredentialPurpose.DEFAULT,
                        },
                        refreshSource,
                    };
                }
            }
            if (
                selected.refreshToken ||
                (selected.authenticationType ===
                    DatabricksAuthenticationType.OAUTH_M2M &&
                    selected.oauthClientId &&
                    selected.oauthClientSecret)
            ) {
                const resolved =
                    await this.databricksOAuthCredentialResolver.refresh(
                        {
                            connection: selected,
                            stored: selected,
                            ...selectionSource,
                            context: connectionContextFromUser(user, {
                                organizationUuid: project.organizationUuid,
                                queryContext: null,
                                purpose: 'compile',
                            }),
                            projectUuid,
                            warehouseConnectionUuid: null,
                            credentialKind: WarehouseCredentialKind.COMPILE,
                            aiPlan: null,
                        },
                        {
                            errorPolicy: 'raw',
                            legacyOwner: null,
                            refreshTokenFallback: 'response',
                        },
                    );
                warehouseConnection = {
                    ...warehouseConnection,
                    token: resolved.clientCredentials.token,
                    refreshToken: resolved.clientCredentials.refreshToken,
                };
            }
        }

        return prepareWarehouseOAuthCredentials(warehouseConnection);
    }

    private async withCompileAdapter<T>(
        projectUuid: string,
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        fn: (primary: {
            adapter: ProjectAdapter;
            connection: ScopedWarehouseConnection;
            warehouseCredentials: CreateWarehouseCredentials;
            cachedWarehouse: CachedWarehouse;
            dbtVersionOption: DbtVersionOption;
            dbtPartialParse: boolean;
            dbtTargetPolicy: DbtTargetPolicy;
            secretValues?: CompileSecretValues;
        }) => Promise<T>,
        manifestFetchAdapters: ProjectAdapter[],
        {
            branch = null,
            compileSourcesIndividually = false,
        }: {
            branch?: string | null;
            compileSourcesIndividually?: boolean;
        } = {},
    ): Promise<T> {
        const prepared = await this.prepareCompileAdapter(projectUuid, user);
        const {
            project,
            warehouseCredentials,
            dbtVersionOption,
            dbtPartialParse,
        } = prepared;
        const dbtConnection =
            branch === null
                ? prepared.dbtConnection
                : withGitBranch(prepared.dbtConnection, branch);
        // Columns a branch adds stay out of the live project's warehouse cache.
        const cachedWarehouse: CachedWarehouse =
            branch === null
                ? prepared.cachedWarehouse
                : {
                      ...prepared.cachedWarehouse,
                      onWarehouseCatalogChange: async () => {},
                  };
        const dbtTargetPolicy = await this.getDbtTargetPolicy(
            project.organizationUuid,
        );
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'compileProject',
            );
        const skipsUnbuiltPrimary =
            branch === null && compileSourcesIndividually;
        return this.warehouseClientFactory.withWarehouseClient(
            { kind: 'compile', projectUuid, credentials: warehouseCredentials },
            connectionContextFromUser(
                { userUuid: user.userUuid },
                {
                    organizationUuid: project.organizationUuid,
                    queryContext: null,
                    purpose: 'compile',
                },
            ),
            async (connection) => {
                const secretValues = new CompileSecretValues();
                secretValues.addDbtConnection(dbtConnection);
                secretValues.addWarehouseCredentials(
                    connection.warehouseCredentials,
                );
                secretValues.addWarehouseCredentials(
                    connection.connectionCredentials,
                );
                const adapter = await projectAdapterFromConfig(
                    dbtConnection,
                    connection.warehouseClient,
                    cachedWarehouse,
                    dbtVersionOption,
                    this.lightdashConfig.dbt.environmentVariableAllowlist,
                    dbtPartialParse
                        ? getDbtPartialParseBaseline({
                              projectUuid,
                              dbtSourceUuid: null,
                              access:
                                  branch === null ? 'read-write' : 'read-only',
                          })
                        : null,
                    {
                        resolve: () => {
                            const target =
                                this.warehouseClientFactory.toDbtTarget(
                                    connection.warehouseCredentials,
                                    connection.connectionCredentials,
                                    dbtTargetPolicy,
                                );
                            secretValues.addDbtTarget(target);
                            return target;
                        },
                        policy: dbtTargetPolicy,
                    },
                    this.analytics,
                ).catch((error: unknown) => {
                    if (!skipsUnbuiltPrimary) throw error;
                    return new UnbuiltProjectAdapter(error);
                });
                try {
                    return await fn({
                        adapter,
                        connection,
                        warehouseCredentials: connection.connectionCredentials,
                        cachedWarehouse,
                        dbtVersionOption,
                        dbtPartialParse,
                        dbtTargetPolicy,
                        secretValues,
                    });
                } finally {
                    await this.destroyPrimaryCompileAdapter(
                        adapter,
                        manifestFetchAdapters,
                    );
                }
            },
        );
    }

    /**
     * Compiles a branch of a git-connected project's repository the way a refresh
     * compiles its own branch, without saving anything; only the primary dbt source.
     */
    async compileExploresFromBranch(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        projectUuid: string,
        branch: string,
    ): Promise<{
        explores: (Explore | ExploreError)[];
        timings: DbtSourcePreparation['timings'] & { dbtCompileMs: number };
    }> {
        return this.withCompileAdapter(
            projectUuid,
            user,
            async ({ adapter }) => {
                const { timings } = await adapter.prepareDbtSource();
                const startedAt = Date.now();
                const explores = await adapter.compileAllExplores(
                    undefined,
                    false,
                    true,
                );
                return {
                    explores,
                    timings: {
                        ...timings,
                        dbtCompileMs: Date.now() - startedAt,
                    },
                };
            },
            [],
            { branch },
        );
    }

    /**
     * Compiles explores from a dbt manifest made elsewhere against this project's
     * warehouse, without saving them: the live project is left as it is.
     */
    async compileExploresFromManifest(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        projectUuid: string,
        manifest: DbtManifest,
        lightdashConfigYaml: string | null,
        /** The models to compile by unique id; null compiles them all. */
        selectedModelIds: string[] | null = null,
    ): Promise<(Explore | ExploreError)[]> {
        const {
            project,
            warehouseCredentials,
            cachedWarehouse,
            dbtVersionOption,
        } = await this.prepareCompileAdapter(projectUuid, user);
        // The adapter reads the project's lightdash.config.yml from a directory.
        const projectDir =
            lightdashConfigYaml === null
                ? undefined
                : await fs.promises.mkdtemp(
                      path.join(os.tmpdir(), 'ld-manifest-config-'),
                  );
        try {
            if (projectDir !== undefined && lightdashConfigYaml !== null) {
                await fs.promises.writeFile(
                    path.join(projectDir, 'lightdash.config.yml'),
                    lightdashConfigYaml,
                );
            }
            return await this.warehouseClientFactory.withWarehouseClient(
                {
                    kind: 'compile',
                    projectUuid,
                    credentials: warehouseCredentials,
                },
                connectionContextFromUser(
                    { userUuid: user.userUuid },
                    {
                        organizationUuid: project.organizationUuid,
                        queryContext: null,
                        purpose: 'compile',
                    },
                ),
                async (connection) => {
                    const adapter = new DbtManifestProjectAdapter({
                        parsedManifest: manifest,
                        dbtProjectDir: projectDir,
                        warehouseClient: connection.warehouseClient,
                        // Columns new to the catalog stay out of the live project's cache.
                        cachedWarehouse: {
                            ...cachedWarehouse,
                            onWarehouseCatalogChange: async () => {},
                        },
                        dbtVersion: resolveDbtVersion(dbtVersionOption),
                        analytics: this.analytics,
                        ...(selectedModelIds === null
                            ? {}
                            : { selectedModelIds }),
                    });
                    try {
                        return await adapter.compileAllExplores(
                            undefined,
                            false,
                            true,
                        );
                    } finally {
                        await adapter.destroy();
                    }
                },
            );
        } finally {
            if (projectDir !== undefined) {
                await fs.promises.rm(projectDir, {
                    recursive: true,
                    force: true,
                });
            }
        }
    }

    private async destroyPrimaryCompileAdapter(
        adapter: ProjectAdapter,
        manifestFetchAdapters: ProjectAdapter[],
    ): Promise<void> {
        try {
            await adapter.destroy();
        } catch (error) {
            if (!manifestFetchAdapters.includes(adapter)) throw error;
            this.logger.warn(
                'Failed to destroy a dbt source adapter after manifest merge',
                { error },
            );
        }
    }

    /**
     * Build an adapter for an additional dbt source, reusing the project's already
     * resolved warehouse setup (so we don't re-resolve and re-rotate credentials per
     * source). Used only to read the source's manifest, not to compile. The source
     * compiles against its own database and schema when it has them: its models can
     * live elsewhere in the same warehouse, and the project's location would resolve
     * every one of them to a table holding different data or none.
     */
    private async buildSourceAdapter(
        dbtConnection: DbtProjectConfig,
        warehouseLocation: WarehouseLocation,
        organizationUuid: string | undefined,
        shared: {
            warehouseCredentials: CreateWarehouseCredentials;
            cachedWarehouse: CachedWarehouse;
            dbtVersionOption: DbtVersionOption;
            connection: ScopedWarehouseConnection;
        },
        partialParseBaseline: DbtPartialParseBaseline | null,
        dbtTargetPolicy: DbtTargetPolicy,
        secretValues: CompileSecretValues = new CompileSecretValues(),
    ): Promise<ProjectAdapter> {
        secretValues.addDbtConnection(dbtConnection);
        secretValues.addWarehouseCredentials(
            shared.connection.warehouseCredentials,
        );
        secretValues.addWarehouseCredentials(
            shared.connection.connectionCredentials,
        );
        const resolvedConnection =
            await this.resolveDbtConnectionInstallationId(
                dbtConnection,
                organizationUuid,
            );
        const warehouseCredentials = applyWarehouseLocation(
            shared.connection.connectionCredentials,
            warehouseLocation,
        );
        return projectAdapterFromConfig(
            resolvedConnection,
            shared.connection.deriveClient(warehouseCredentials),
            shared.cachedWarehouse,
            shared.dbtVersionOption,
            this.lightdashConfig.dbt.environmentVariableAllowlist,
            partialParseBaseline,
            {
                resolve: () => {
                    const target = this.warehouseClientFactory.toDbtTarget(
                        shared.connection.warehouseCredentials,
                        warehouseCredentials,
                        dbtTargetPolicy,
                    );
                    secretValues.addDbtTarget(target);
                    return target;
                },
                policy: dbtTargetPolicy,
            },
            this.analytics,
        );
    }

    private async getDbtTargetPolicy(
        organizationUuid: string | undefined,
    ): Promise<DbtTargetPolicy> {
        if (organizationUuid === undefined)
            throw new ForbiddenError(
                'Project organization is required to run dbt.',
            );
        const { enabled } = await this.featureFlagModel.get({
            user: { organizationUuid },
            featureFlagId: FeatureFlags.DbtExplicitCredentials,
        });
        return { explicitCredentials: enabled };
    }

    private async isDbtPartialParseEnabled(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
    ): Promise<boolean> {
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.DbtPartialParse,
            user: {
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            },
        });
        return enabled;
    }

    /**
     * Formats collisions where two sources use the same manifest unique_id,
     * identifying shared dbt project names when model ids reveal them.
     */
    private static formatManifestCollisionsError(
        collisions: ManifestCollision[],
    ): string {
        const MAX_COLLISIONS_IN_ERROR = 10;
        const shown = collisions.slice(0, MAX_COLLISIONS_IN_ERROR);
        const remainder = collisions.length - shown.length;
        const details = shown
            .map(
                (c) =>
                    `${c.section === 'nodes' ? 'Model' : 'Entry'} "${
                        c.key
                    }" is defined in both "${c.winningSource}" and "${
                        c.supersededSource
                    }"`,
            )
            .join('; ');
        const packageNames = collisions.map(
            (collision) => collision.key.match(/^[^.]+\.([^.]+)\./)?.[1],
        );
        const sharedPackageNames = [
            ...new Set(packageNames.filter((name) => name !== undefined)),
        ].sort();
        const allCollisionsIdentifyPackages =
            packageNames.length > 0 &&
            packageNames.every((name) => name !== undefined);

        if (allCollisionsIdentifyPackages) {
            const formatQuotedList = (values: string[]) => {
                const shownValues = values.slice(0, MAX_COLLISIONS_IN_ERROR);
                const quotedValues = shownValues.map((value) => `"${value}"`);
                const formattedValues =
                    quotedValues.length <= 2
                        ? quotedValues.join(' and ')
                        : `${quotedValues.slice(0, -1).join(', ')}, and ${
                              quotedValues.at(-1) ?? ''
                          }`;
                const omittedValues = values.length - shownValues.length;
                return omittedValues > 0
                    ? `${formattedValues} and ${omittedValues} more`
                    : formattedValues;
            };
            const sourceNames = [
                ...new Set(
                    collisions.flatMap((collision) => [
                        collision.winningSource,
                        collision.supersededSource,
                    ]),
                ),
            ].sort();

            return (
                `The dbt sources ${formatQuotedList(
                    sourceNames,
                )} use the same dbt project name${
                    sharedPackageNames.length === 1 ? '' : 's'
                } ${formatQuotedList(
                    sharedPackageNames,
                )}. Change the name: value in one repository's dbt_project.yml and deploy again. ` +
                `${details}${remainder > 0 ? `; and ${remainder} more` : ''}.`
            );
        }

        return (
            `Merging dbt sources found ${collisions.length} naming collision${
                collisions.length === 1 ? '' : 's'
            }: ${details}${remainder > 0 ? `; and ${remainder} more` : ''}. ` +
            `Rename or remove the duplicate(s) before deploying.`
        );
    }

    private async stageMergedManifest(
        projectUuid: string,
        manifest: DbtManifest,
    ): Promise<Buffer | undefined> {
        try {
            return await gzipAsync(
                JSON.stringify(projectMergedManifest(manifest)),
            );
        } catch (error) {
            this.logger.warn(
                `Failed to serialize merged dbt manifest for project ${projectUuid}: ${getErrorMessage(error)}`,
            );
            return undefined;
        }
    }

    private async persistMergedManifest(
        projectUuid: string,
        stagedMergedManifest: Buffer | undefined,
    ): Promise<void> {
        if (!stagedMergedManifest) {
            return;
        }
        try {
            await this.projectModel.upsertMergedManifest(
                projectUuid,
                stagedMergedManifest,
            );
        } catch (error) {
            this.logger.warn(
                `Failed to persist merged dbt manifest for project ${projectUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    /** Whether the explores a compile saves are exactly what its one dbt manifest compiles to, the whole cache over. */
    private static isWholeCacheCompile(compile: {
        multiConnection: MultiConnectionCompilation | null;
        stagedMergedManifest: Buffer | undefined;
        exploreNaming: ExploreNaming | undefined;
    }): boolean {
        return (
            compile.multiConnection === null &&
            compile.stagedMergedManifest === undefined &&
            compile.exploreNaming === undefined &&
            !agentExecutionContext.getStore()?.agentConnectionExecution
        );
    }

    /** Keeps what a single-source dbt compile parsed, so Semantic Studio's code mode can change its YAML without running dbt. */
    private async saveCompiledDbtManifestBestEffort(
        projectUuid: string,
        organizationUuid: string,
        adapter: ProjectAdapter,
        exploresJobUuid: string | null,
    ): Promise<void> {
        if (
            !(adapter instanceof DbtGitProjectAdapter) ||
            adapter.lastManifest === null ||
            !this.fileStorageClient.isEnabled()
        ) {
            return;
        }
        try {
            const { enabled } = await this.featureFlagModel.get({
                user: { organizationUuid },
                featureFlagId: FeatureFlags.SemanticStudioEditing,
            });
            if (!enabled) return;
            const commitSha = await adapter.findHeadCommit();
            if (commitSha === null) return;
            await saveCompiledDbtManifest(this.fileStorageClient, projectUuid, {
                commitSha,
                manifest: projectMergedManifest(adapter.lastManifest),
                exploresJobUuid,
            });
        } catch (error) {
            this.logger.warn(
                `Failed to keep the compiled dbt manifest for project ${projectUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    private async deleteMergedManifestBestEffort(
        projectUuid: string,
        afterCompile = false,
    ): Promise<void> {
        if (
            agentExecutionContext.getStore()?.agentConnectionExecution &&
            !afterCompile
        )
            return;
        try {
            await this.projectModel.deleteMergedManifest(projectUuid);
        } catch (error) {
            this.logger.warn(
                `Failed to delete merged dbt manifest for project ${projectUuid}: ${getErrorMessage(error)}`,
            );
        }
    }

    private logDbtSourceFetched({
        event,
        projectUuid,
        jobUuid,
        sourceName,
        durationMs,
        manifest,
        selectedModelIds,
        timings,
    }: {
        event: 'dbt.compile.sourceFetched' | 'dbt.compile.primarySourceFetched';
        projectUuid: string;
        jobUuid: string | null;
        sourceName: string;
        durationMs: number;
        manifest: DbtManifest;
        selectedModelIds: string[] | undefined;
        timings: DbtManifestFetchTimings;
    }): void {
        const modelCount = Object.values(manifest.nodes).filter(
            (node) => node.resource_type === 'model',
        ).length;
        this.logger.info(
            `${event} projectUuid=${projectUuid} sourceName=${sourceName} durationMs=${durationMs} models=${modelCount} gitRefreshMs=${
                timings.gitRefreshMs ?? 'none'
            } depsMs=${timings.depsMs ?? 'none'} manifestMs=${timings.manifestMs}`,
            {
                event,
                projectUuid,
                jobUuid,
                sourceName,
                durationMs,
                modelCount,
                selectedModelCount: selectedModelIds?.length ?? null,
                gitRefreshMs: timings.gitRefreshMs,
                depsMs: timings.depsMs,
                manifestMs: timings.manifestMs,
            },
        );
    }

    private async buildMergedManifestAdapter({
        compileSourcesIndividually,
        projectUuid,
        organizationUuid,
        userUuid,
        primary,
        sources,
        manifestFetchAdapters,
        jobUuid,
    }: {
        compileSourcesIndividually: boolean;
        projectUuid: string;
        organizationUuid: string | undefined;
        userUuid: string;
        jobUuid?: string;
        primary: {
            adapter: ProjectAdapter;
            connection: ScopedWarehouseConnection;
            warehouseCredentials: CreateWarehouseCredentials;
            cachedWarehouse: CachedWarehouse;
            dbtVersionOption: DbtVersionOption;
            dbtPartialParse: boolean;
            dbtTargetPolicy: DbtTargetPolicy;
            secretValues?: CompileSecretValues;
        };
        sources: ProjectDbtSource[];
        manifestFetchAdapters: ProjectAdapter[];
    }): Promise<ResolvedCompileAdapter> {
        const shared = {
            warehouseCredentials: primary.warehouseCredentials,
            cachedWarehouse: primary.cachedWarehouse,
            dbtVersionOption: primary.dbtVersionOption,
            connection: primary.connection,
        };

        // The primary git adapter is only read for its manifest here; the merged
        // MANIFEST adapter is what compiles, so destroy the primary clone in finally.
        manifestFetchAdapters.push(primary.adapter);

        const lightdashYamlOption = compileSourcesIndividually
            ? { allowLightdashYaml: true }
            : {};
        const withProjectFiles = await this.getSourceProjectFilesReader({
            compileSourcesIndividually,
            userUuid,
            organizationUuid,
            projectUuid,
            jobUuid,
        });

        const compilableSources = sources.filter(
            (
                source,
            ): source is ProjectDbtSource & {
                dbtConnection: DbtProjectConfig;
            } => source.dbtConnection !== null,
        );
        sources
            .filter(
                (source) =>
                    source.dbtConnection === null && !source.hasCredentialError,
            )
            .forEach((source) => {
                this.logger.warn(
                    `Skipping dbt source "${source.name}" (${source.projectDbtSourceUuid}) — it has no dbt connection configured`,
                );
            });

        const identity =
            await this.projectModel.getDbtSourceIdentity(projectUuid);

        const appendCompileWarning = async (warning: string) => {
            if (jobUuid)
                await this.jobModel.appendJobStepWarning(
                    jobUuid,
                    JobStepType.COMPILING,
                    warning,
                );
        };
        const secretValues = primary.secretValues ?? new CompileSecretValues();
        sources.forEach((source) =>
            secretValues.addDbtConnection(source.dbtConnection),
        );
        const isolation = new SourceFailureIsolation(
            this.projectModel,
            projectUuid,
            compileSourcesIndividually ? null : identity.dbtSourceUuid,
            appendCompileWarning,
            secretValues,
            compileSourcesIndividually,
        );

        await Promise.all(
            sources
                .filter(
                    (source) =>
                        source.hasCredentialError &&
                        source.dbtConnection === null,
                )
                .map((source) =>
                    isolation.skip(
                        source.projectDbtSourceUuid,
                        source.name,
                        new ParameterError(
                            'The stored dbt credentials could not be decrypted.',
                        ),
                        compileSourcesIndividually
                            ? 'connection_settings'
                            : 'prepare',
                    ),
                ),
        );

        const concurrencyDecision = resolveDbtSourceFetchConcurrency(
            this.lightdashConfig.dbt.sourceFetchConcurrency,
            undefined,
            this.lightdashConfig.dbt,
        );
        // The default log format renders the message and drops metadata, so the decisive
        // values ride in both. Typed fields stay for instances on the json format.
        this.logger.info(
            `dbt.compile.sourceFetchStart projectUuid=${projectUuid} sources=${
                compilableSources.length
            } concurrency=${concurrencyDecision.chosen} cores=${
                concurrencyDecision.availableParallelism
            } memoryDerivedLimit=${
                concurrencyDecision.memoryDerivedLimit ?? 'none'
            } envOverride=${concurrencyDecision.override ?? 'none'} diskAvailableBytes=${concurrencyDecision.diskAvailableBytes ?? 'unknown'} diskBudgetSource=${concurrencyDecision.diskBudgetSource} diskDerivedLimit=${concurrencyDecision.diskDerivedLimit ?? 'none'} diskEvictions=0 diskRecreations=0`,
            {
                event: 'dbt.compile.sourceFetchStart',
                projectUuid,
                jobUuid: jobUuid ?? null,
                sourceCount: compilableSources.length,
                concurrency: concurrencyDecision.chosen,
                envOverride: concurrencyDecision.override ?? null,
                availableParallelism: concurrencyDecision.availableParallelism,
                constrainedMemoryBytes:
                    concurrencyDecision.constrainedMemoryBytes ?? null,
                memoryDerivedLimit: concurrencyDecision.memoryDerivedLimit,
                diskAvailableBytes: concurrencyDecision.diskAvailableBytes,
                diskBudgetSource: concurrencyDecision.diskBudgetSource,
                diskDerivedLimit: concurrencyDecision.diskDerivedLimit,
                diskEvictions: 0,
                diskRecreations: 0,
                nodeHeapLimitBytes: v8.getHeapStatistics().heap_size_limit,
            },
        );

        const activeFetches = new Set<Promise<DbtManifestFetchResult>>();
        const sourceAdapterBuilds = new Set<Promise<ProjectAdapter>>();
        const logFetched = async (
            event:
                | 'dbt.compile.primarySourceFetched'
                | 'dbt.compile.sourceFetched',
            sourceName: string,
            fetchManifest: () => Promise<DbtManifestFetchResult>,
        ): Promise<DbtManifestFetchResult> => {
            const startedAt = Date.now();
            const manifestFetch = fetchManifest();
            activeFetches.add(manifestFetch);
            let result: DbtManifestFetchResult;
            try {
                result = await manifestFetch;
                assertValidDbtManifestIdentifiers(result.manifest, sourceName);
            } finally {
                activeFetches.delete(manifestFetch);
            }
            this.logDbtSourceFetched({
                event,
                projectUuid,
                jobUuid: jobUuid ?? null,
                sourceName,
                durationMs: Date.now() - startedAt,
                manifest: result.manifest,
                selectedModelIds: result.selectedModelIds,
                timings: result.timings,
            });
            return result;
        };
        const sourceFetchStartedAt = Date.now();
        const signal = armCompileShutdown();
        const primarySourceTask = (
            source: Pick<
                BoundProjectDbtSource,
                'name' | 'precedence' | 'projectDbtSourceUuid'
            >,
        ) => ({
            key: source.name,
            context: {
                name: source.name,
                precedence: source.precedence,
                uuid: source.projectDbtSourceUuid,
            },
            fetch: () =>
                logFetched(
                    'dbt.compile.primarySourceFetched',
                    source.name,
                    async () => {
                        const manifestResult =
                            await primary.adapter.getDbtManifest({
                                signal,
                                ...lightdashYamlOption,
                            });
                        if (compileSourcesIndividually)
                            validateDbtSourceManifest(
                                manifestResult.manifest,
                                source.name,
                            );
                        const result = await withProjectFiles(
                            primary.adapter,
                            manifestResult,
                        );
                        await primary.adapter.releaseDisk({
                            keepProject: true,
                        });
                        return result;
                    },
                ),
        });
        const additionalSourceTask = (
            source: ProjectDbtSource & { dbtConnection: DbtProjectConfig },
        ) => {
            let adapter: ProjectAdapter | null = null;
            const repoSuffix =
                'repository' in source.dbtConnection &&
                source.dbtConnection.repository
                    ? ` (${source.dbtConnection.repository})`
                    : '';
            const getAdapter = async (): Promise<ProjectAdapter> => {
                if (source.hasCredentialError)
                    throw new ParameterError(
                        'The stored dbt credentials could not be decrypted.',
                    );
                if (adapter === null) {
                    try {
                        const build = this.buildSourceAdapter(
                            source.dbtConnection,
                            source.warehouseLocation,
                            organizationUuid,
                            shared,
                            primary.dbtPartialParse
                                ? getDbtPartialParseBaseline({
                                      projectUuid,
                                      dbtSourceUuid:
                                          source.projectDbtSourceUuid,
                                      access: 'read-write',
                                  })
                                : null,
                            primary.dbtTargetPolicy,
                            secretValues,
                        );
                        sourceAdapterBuilds.add(build);
                        try {
                            adapter = await build;
                        } finally {
                            sourceAdapterBuilds.delete(build);
                        }
                        manifestFetchAdapters.push(adapter);
                    } catch (error) {
                        markSourcePreparationFailure(error);
                        throw isolation.sourceError(
                            `Failed to connect dbt source "${source.name}"${repoSuffix}: ${getErrorMessage(error)}`,
                            error,
                        );
                    }
                }
                return adapter!;
            };
            return {
                key: source.name,
                context: {
                    name: source.name,
                    precedence: source.precedence,
                    uuid: source.projectDbtSourceUuid,
                },
                fetch: () =>
                    logFetched(
                        'dbt.compile.sourceFetched',
                        source.name,
                        async () => {
                            const sourceAdapter = await getAdapter();
                            try {
                                const result =
                                    await sourceAdapter.getDbtManifest({
                                        signal,
                                        ...lightdashYamlOption,
                                    });
                                validateDbtSourceManifest(
                                    result.manifest,
                                    source.name,
                                );
                                const resultWithProjectFiles =
                                    await withProjectFiles(
                                        sourceAdapter,
                                        result,
                                    );
                                await sourceAdapter.releaseDisk();
                                return resultWithProjectFiles;
                            } catch (error) {
                                throw isolation.sourceError(
                                    `Failed to load dbt source "${source.name}"${repoSuffix}: ${getErrorMessage(error)}`,
                                    error,
                                );
                            }
                        },
                    ),
            };
        };
        const dbtSources = compileSourcesIndividually
            ? await this.getDbtSources(
                  projectUuid,
                  sources.map((source) => ({
                      ...source,
                      warehouseConnectionUuid: null,
                  })),
              )
            : null;
        const { compiledSources, cliDeployedSources } = splitCliDeployedSources(
            dbtSources ?? [],
        );
        const unlistedProjectSources = await listUnlistedProjectSources(
            dbtSources,
            identity,
            (sourceUuid) =>
                this.projectModel.countCachedExploresForDbtSource(
                    projectUuid,
                    sourceUuid,
                ),
        );
        const unreadSources = [
            ...unlistedProjectSources,
            ...cliDeployedSources,
        ];
        const carriedDbtSourceUuids = unreadSources.map(
            (source) => source.projectDbtSourceUuid,
        );
        const tasks = dbtSources
            ? compiledSources
                  .filter(
                      (source): source is CompilableDbtSource =>
                          source.dbtConnection !== null,
                  )
                  .map((source) =>
                      source.isPrimary
                          ? primarySourceTask(source)
                          : additionalSourceTask(source),
                  )
            : [
                  primarySourceTask({
                      name: identity.dbtSourceName,
                      precedence: 0,
                      projectDbtSourceUuid: identity.dbtSourceUuid,
                  }),
                  ...compilableSources.map(additionalSourceTask),
              ];
        const results = await runWithConcurrency(
            tasks,
            concurrencyDecision.chosen,
            async (task) => {
                try {
                    signal?.throwIfAborted();
                    return { task, result: await task.fetch() };
                } catch (error) {
                    signal?.throwIfAborted();
                    if (
                        !isFatalSourceFailure(error) &&
                        (await isolation.skip(
                            task.context.uuid,
                            task.key,
                            error,
                            'manifest',
                        ))
                    )
                        return null;
                    throw error;
                }
            },
        ).catch(async (error: unknown) => {
            const cleanup = (async () => {
                await Promise.allSettled([
                    ...activeFetches,
                    ...sourceAdapterBuilds,
                ]);
                await Promise.allSettled(
                    manifestFetchAdapters.map((adapter) =>
                        adapter.releaseDisk(),
                    ),
                );
            })();
            await cleanup;
            throw error;
        });
        const successful = withUniqueLightdashYamlProjectNames(
            results
                .filter((entry) => entry !== null)
                .map((entry) => ({
                    ...entry,
                    name: entry.task.context.name,
                    precedence: entry.task.context.precedence,
                    dbtSourceUuid: entry.task.context.uuid,
                    manifest: entry.result.manifest,
                })),
        ).map(({ task, result, manifest }) => ({
            task,
            result: { ...result, manifest },
        }));
        if (successful.length === 0) {
            throw isolation.failedSourceUuids.length > 0
                ? isolation.everySourceFailedError()
                : new ParameterError('No dbt source could be compiled.');
        }
        const fetched = successful.map(({ task, result }) => {
            const manifest = stripExternalDbtNodes(result.manifest);
            const selectedModelIds = result.selectedModelIds?.filter(
                (id) => id in manifest.nodes,
            );
            const selectedManifest = manifestWithCompilationSelection(
                manifest,
                selectedModelIds,
            );
            return {
                name: task.context.name,
                precedence: task.context.precedence,
                selectedModelIds,
                manifest: {
                    ...selectedManifest,
                    nodes: Object.fromEntries(
                        Object.entries(selectedManifest.nodes).map(
                            ([id, node]) => [
                                id,
                                node.resource_type === 'model' ||
                                node.resource_type === 'seed'
                                    ? {
                                          ...node,
                                          lightdash_source_uuid:
                                              task.context.uuid,
                                      }
                                    : node,
                            ],
                        ),
                    ),
                },
            };
        });
        const sourceFetchDurationMs = Date.now() - sourceFetchStartedAt;
        const memoryAfterFetch = process.memoryUsage();
        this.logger.info(
            `dbt.compile.sourceFetchComplete projectUuid=${projectUuid} sources=${
                compilableSources.length
            } concurrency=${
                concurrencyDecision.chosen
            } durationMs=${sourceFetchDurationMs} nodeRssMb=${Math.round(
                memoryAfterFetch.rss / 1024 / 1024,
            )}`,
            {
                event: 'dbt.compile.sourceFetchComplete',
                projectUuid,
                jobUuid: jobUuid ?? null,
                sourceCount: compilableSources.length,
                concurrency: concurrencyDecision.chosen,
                durationMs: sourceFetchDurationMs,
                nodeRssBytes: memoryAfterFetch.rss,
                nodeHeapUsedBytes: memoryAfterFetch.heapUsed,
            },
        );

        const manifestSources: ManifestSource[] = fetched.map((b) => ({
            name: b.name,
            precedence: b.precedence,
            manifest: b.manifest,
        }));

        const { manifest: mergedManifest, collisions } =
            combineManifestSources(manifestSources);

        // One line that says whether type attachment is a factor for this project: the cost is
        // quadratic in models per warehouse schema, and nothing today reports how they spread.
        const modelsBySchema = new Map<string, number>();
        let mergedColumnCount = 0;
        Object.values(mergedManifest.nodes).forEach((node) => {
            if (node.resource_type !== 'model' && node.resource_type !== 'seed')
                return;
            const model = node as DbtRawModelNode;
            const pair = `${model.database}.${model.schema}`;
            modelsBySchema.set(pair, (modelsBySchema.get(pair) ?? 0) + 1);
            mergedColumnCount += Object.keys(model.columns ?? {}).length;
        });
        this.logger.info(
            `dbt.compile.mergedManifestShape projectUuid=${projectUuid} sources=${
                manifestSources.length
            } models=${[...modelsBySchema.values()].reduce(
                (sum, count) => sum + count,
                0,
            )} columns=${mergedColumnCount} distinctSchemas=${modelsBySchema.size}`,
            {
                event: 'dbt.compile.mergedManifestShape',
                projectUuid,
                jobUuid: jobUuid ?? null,
                sourceCount: manifestSources.length,
                modelsPerSource: manifestSources.map((source) => ({
                    sourceName: source.name,
                    models: Object.values(source.manifest.nodes).filter(
                        (node) =>
                            node.resource_type === 'model' ||
                            node.resource_type === 'seed',
                    ).length,
                })),
                totalModels: [...modelsBySchema.values()].reduce(
                    (sum, count) => sum + count,
                    0,
                ),
                totalColumns: mergedColumnCount,
                distinctSchemaCount: modelsBySchema.size,
                schemaPairs: [...modelsBySchema.entries()]
                    .map(([databaseSchema, models]) => ({
                        databaseSchema,
                        models,
                    }))
                    .sort((a, b) => b.models - a.models)
                    .slice(0, 20),
                collisions: collisions.length,
            },
        );
        if (collisions.length > 0) {
            this.logger.warn(
                `Merged ${manifestSources.length} dbt sources for project ${projectUuid} with ${collisions.length} name collision(s)`,
                { projectUuid, collisions },
            );
            throw new ParameterError(
                ProjectService.formatManifestCollisionsError(collisions),
            );
        }

        const sourceSelections = fetched.map(
            ({ manifest, selectedModelIds }) => ({
                manifest,
                selectedModelIds,
            }),
        );
        // Selector-less sources contribute every model when any source uses a selector.
        const selectedModelIds = sourceSelections.every(
            (source) => source.selectedModelIds === undefined,
        )
            ? undefined
            : Array.from(
                  new Set(
                      sourceSelections.flatMap((source) =>
                          source.selectedModelIds === undefined
                              ? getCompiledModels(
                                    getModelsFromManifest(source.manifest),
                                )
                                    .filter(
                                        (model) =>
                                            model.resource_type === 'model',
                                    )
                                    .map((model) => model.unique_id)
                              : source.selectedModelIds,
                      ),
                  ),
              );

        const stagedMergedManifest = await this.stageMergedManifest(
            projectUuid,
            mergedManifest,
        );
        const joinAvailability = compileGroupAvailability(
            dbtSources ? compiledSources : sources,
            isolation.failedSourceUuids,
            unreadSources,
        );
        const compileWarehouseClient = shared.connection.deriveClient(
            shared.connection.connectionCredentials,
        );
        this.logger.info(
            `dbt.compile.strategy projectUuid=${projectUuid} strategy=${compileSourcesIndividually ? 'individual_sources' : 'merged_manifest'} sources=${successful.length}`,
            {
                event: 'dbt.compile.strategy',
                projectUuid,
                jobUuid: jobUuid ?? null,
                strategy: compileSourcesIndividually
                    ? 'individual_sources'
                    : 'merged_manifest',
                sourceCount: successful.length,
            },
        );
        const compileAdapter = compileSourcesIndividually
            ? new DbtSourceSetProjectAdapter({
                  sources: successful.map(({ task, result }) => ({
                      name: task.context.name,
                      precedence: task.context.precedence,
                      dbtSourceUuid: task.context.uuid,
                      manifest: result.manifest,
                      selectedModelIds: result.selectedModelIds,
                      projectFiles: result.projectFiles,
                  })),
                  lastSavedProjectConfig:
                      isolation.failedSourceUuids.length > 0 ||
                      keepsSourceWithUnreadProjectConfig(dbtSources ?? [])
                          ? await this.getLastSavedLightdashProjectConfig(
                                projectUuid,
                            )
                          : undefined,
                  joinAvailability,
                  plainExploreNameOwners:
                      await this.projectModel.getPlainExploreNameOwners(
                          projectUuid,
                          identity.dbtSourceUuid,
                          [...(dbtSources ?? []), ...unlistedProjectSources],
                      ),
                  prefixedExploreNames:
                      await this.projectModel.getPrefixedExploreNames(
                          projectUuid,
                          identity.dbtSourceUuid,
                          dbtSources ?? [],
                      ),
                  warehouseClient: compileWarehouseClient,
                  cachedWarehouse: shared.cachedWarehouse,
                  dbtVersion: resolveDbtVersion(shared.dbtVersionOption),
                  analytics: this.analytics,
                  dbtProjectDir: primary.adapter.dbtProjectDir,
                  nameSingleSource: true,
              })
            : await projectAdapterFromConfig(
                  {
                      type: DbtProjectType.MANIFEST,
                      parsedManifest: mergedManifest,
                      hideRefreshButton: true,
                  },
                  compileWarehouseClient,
                  shared.cachedWarehouse,
                  shared.dbtVersionOption,
                  this.lightdashConfig.dbt.environmentVariableAllowlist,
                  null,
                  null,
                  this.analytics,
                  // Keep the primary source's lightdash.config.yml / project_context.yml
                  // (spotlight categories, table_groups, parameters, AI context). The
                  // primary clone is alive until the caller destroys manifestFetchAdapters
                  // after compile, so the merged adapter can read these during compile.
                  {
                      projectDir: primary.adapter.dbtProjectDir,
                      selectedModelIds,
                      joinAvailability,
                  },
              );
        const projectFileWarnings =
            compileAdapter instanceof DbtSourceSetProjectAdapter
                ? compileAdapter.getProjectFileWarnings()
                : [];
        await projectFileWarnings.reduce(async (previous, warning) => {
            await previous;
            await appendCompileWarning(warning);
        }, Promise.resolve());
        const failedSources = compileSourcesIndividually
            ? (dbtSources ?? [])
                  .filter((source) =>
                      isolation.failedSourceUuids.includes(
                          source.projectDbtSourceUuid,
                      ),
                  )
                  .map((source) => ({
                      sourceUuid: source.projectDbtSourceUuid,
                      sourceName: source.name,
                  }))
            : [];
        return {
            adapter: compileAdapter,
            stagedMergedManifest,
            connectionWarnings: [...isolation.warnings, ...projectFileWarnings],
            failedDbtSourceUuids: [
                ...isolation.failedSourceUuids,
                ...carriedDbtSourceUuids,
            ],
            skippedSources: isolation.skippedSources,
            compiledSources: {
                strategy: compileSourcesIndividually
                    ? 'individual_sources'
                    : 'merged_manifest',
                sources: compilationSourceStatuses({
                    sources: (
                        dbtSources ?? [
                            {
                                projectDbtSourceUuid: identity.dbtSourceUuid,
                                name: identity.dbtSourceName,
                            },
                            ...sources,
                        ]
                    ).map((source) => ({
                        sourceUuid: source.projectDbtSourceUuid,
                        sourceName: source.name,
                    })),
                    compiledSourceUuids: successful.map(
                        ({ task }) => task.context.uuid,
                    ),
                    skippedSourceUuids: isolation.failedSourceUuids,
                }),
            },
            exploreNaming: {
                mode: 'refresh',
                compileSourcesIndividually,
                warnings: [],
                ...(failedSources.length > 0 ? { failedSources } : {}),
                refreshedSourceUuids: successful.map(
                    ({ task }) => task.context.uuid,
                ),
                models: getExploreIdentities(
                    getModelsFromManifest(
                        compileSourcesIndividually
                            ? withSingleSourceName(
                                  mergedManifest,
                                  manifestSources,
                              )
                            : mergedManifest,
                    ),
                ),
            },
        };
    }

    private async getLastSavedLightdashProjectConfig(
        projectUuid: string,
    ): Promise<LightdashProjectConfig> {
        const [yamlTags, parameters, tableGroups, defaults] = await Promise.all(
            [
                this.tagsModel.getYamlTags(projectUuid),
                this.projectParametersModel.find(projectUuid),
                this.projectModel.getTableGroups(projectUuid),
                this.projectModel.findProjectDefaults(projectUuid),
            ],
        );
        return {
            spotlight: {
                ...DEFAULT_SPOTLIGHT_CONFIG,
                categories: Object.fromEntries(
                    yamlTags.flatMap((tag) =>
                        tag.yaml_reference === null
                            ? []
                            : [
                                  [
                                      tag.yaml_reference,
                                      { label: tag.name, color: tag.color },
                                  ],
                              ],
                    ),
                ),
            },
            parameters: Object.fromEntries(
                parameters.map(({ name, config }) => [name, config]),
            ),
            table_groups: tableGroups,
            ...(defaults === null ? {} : { defaults }),
        };
    }

    private async getDbtSources(
        projectUuid: string,
        additionalSources?: BoundProjectDbtSource[],
    ): Promise<BoundProjectDbtSource[]> {
        await this.projectDbtSourcesModel.syncPrimarySource(projectUuid);
        const sources =
            await this.projectDbtSourcesModel.getAllSourcesWithBindings(
                projectUuid,
            );
        if (additionalSources === undefined) return sources;
        return [
            ...sources.filter((source) => source.isPrimary),
            ...additionalSources,
        ].sort((left, right) => left.precedence - right.precedence);
    }

    private async getSourceProjectFilesReader({
        compileSourcesIndividually,
        userUuid,
        organizationUuid,
        projectUuid,
        jobUuid,
    }: {
        compileSourcesIndividually: boolean;
        userUuid: string;
        organizationUuid: string | undefined;
        projectUuid: string;
        jobUuid: string | undefined;
    }): Promise<
        (
            adapter: ProjectAdapter,
            result: DbtManifestFetchResult,
        ) => Promise<DbtManifestFetchResult>
    > {
        if (!compileSourcesIndividually)
            return async (_adapter, result) => result;
        const readProjectContext =
            organizationUuid !== undefined &&
            (await this.getProjectContextStore({
                user: { userUuid },
                organizationUuid,
            })) !== null;
        const trackingParams =
            organizationUuid === undefined
                ? undefined
                : { userUuid, organizationUuid, projectUuid, jobUuid };
        return async (adapter, result) => ({
            ...result,
            projectFiles: await readSourceProjectFiles(adapter, {
                readProjectContext,
                trackingParams,
            }),
        });
    }

    private async compileMultiConnectionProject({
        compileSourcesIndividually,
        projectUuid,
        organizationUuid,
        userUuid,
        primary,
        manifestFetchAdapters,
        trackingParams,
        jobUuid,
    }: {
        compileSourcesIndividually: boolean;
        projectUuid: string;
        organizationUuid: string | undefined;
        userUuid: string;
        jobUuid?: string;
        primary: {
            adapter: ProjectAdapter;
            connection: ScopedWarehouseConnection;
            warehouseCredentials: CreateWarehouseCredentials;
            cachedWarehouse: CachedWarehouse;
            dbtVersionOption: DbtVersionOption;
            dbtPartialParse: boolean;
            dbtTargetPolicy: DbtTargetPolicy;
            secretValues?: CompileSecretValues;
        };
        manifestFetchAdapters: ProjectAdapter[];
        trackingParams: TrackingParams;
    }): Promise<MultiConnectionCompilation> {
        if (primary.adapter instanceof UnbuiltProjectAdapter)
            throw primary.adapter.buildError;
        const { enabled: mixedWarehouseConnectionsEnabled } =
            await this.featureFlagModel.get({
                featureFlagId: FeatureFlags.MixedWarehouseConnections,
                user: { userUuid, organizationUuid },
            });
        this.logger.info(
            `dbt.compile.strategy projectUuid=${projectUuid} strategy=${compileSourcesIndividually ? 'individual_sources' : 'merged_manifest'} route=multi_connection`,
            {
                event: 'dbt.compile.strategy',
                projectUuid,
                jobUuid: jobUuid ?? null,
                strategy: compileSourcesIndividually
                    ? 'individual_sources'
                    : 'merged_manifest',
            },
        );
        const sourceAdapters = new Map<string, ProjectAdapter>();
        const sourceAdapterBuilds = new Set<Promise<ProjectAdapter>>();
        const compileContext = connectionContextFromUser(
            { userUuid },
            {
                organizationUuid:
                    organizationUuid ??
                    (await this.projectModel.getSummary(projectUuid))
                        .organizationUuid,
                queryContext: null,
                purpose: 'compile',
            },
        );
        const dbtSources = compileSourcesIndividually
            ? await this.getDbtSources(projectUuid)
            : undefined;
        const secretValues = primary.secretValues ?? new CompileSecretValues();
        dbtSources?.forEach((source) =>
            secretValues.addDbtConnection(source.dbtConnection),
        );
        const usesPrimaryAdapter = (source: CompilableDbtSource) =>
            source.isPrimary && source.warehouseConnectionUuid === null;
        const getSourceAdapter = async (
            source: CompilableDbtSource,
            warehouseCredentials: CreateWarehouseCredentials,
            connection: ScopedWarehouseConnection,
        ): Promise<ProjectAdapter> => {
            if (usesPrimaryAdapter(source)) return primary.adapter;
            let sourceAdapter = sourceAdapters.get(source.projectDbtSourceUuid);
            if (!sourceAdapter) {
                const build = this.buildSourceAdapter(
                    source.dbtConnection,
                    source.warehouseLocation,
                    organizationUuid,
                    {
                        warehouseCredentials,
                        connection,
                        cachedWarehouse: primary.cachedWarehouse,
                        dbtVersionOption: primary.dbtVersionOption,
                    },
                    primary.dbtPartialParse
                        ? getDbtPartialParseBaseline({
                              projectUuid,
                              dbtSourceUuid: source.projectDbtSourceUuid,
                              access: 'read-write',
                          })
                        : null,
                    primary.dbtTargetPolicy,
                    secretValues,
                );
                sourceAdapterBuilds.add(build);
                try {
                    sourceAdapter = await build;
                } catch (error) {
                    markSourcePreparationFailure(error);
                    throw error;
                } finally {
                    sourceAdapterBuilds.delete(build);
                }
                sourceAdapters.set(source.projectDbtSourceUuid, sourceAdapter);
                manifestFetchAdapters.push(sourceAdapter);
            }
            return sourceAdapter;
        };
        const concurrencyDecision = resolveDbtSourceFetchConcurrency(
            this.lightdashConfig.dbt.sourceFetchConcurrency,
            undefined,
            this.lightdashConfig.dbt,
        );
        this.logger.info(
            `dbt.compile.sourceFetchStart projectUuid=${projectUuid} concurrency=${concurrencyDecision.chosen} diskAvailableBytes=${concurrencyDecision.diskAvailableBytes ?? 'unknown'} diskBudgetSource=${concurrencyDecision.diskBudgetSource} diskDerivedLimit=${concurrencyDecision.diskDerivedLimit ?? 'none'} diskEvictions=0 diskRecreations=0`,
            {
                event: 'dbt.compile.sourceFetchStart',
                projectUuid,
                ...concurrencyDecision,
                diskEvictions: 0,
                diskRecreations: 0,
            },
        );
        const lightdashYamlOptions: [] | [{ allowLightdashYaml: true }] =
            compileSourcesIndividually ? [{ allowLightdashYaml: true }] : [];
        const withProjectFiles = await this.getSourceProjectFilesReader({
            compileSourcesIndividually,
            userUuid,
            organizationUuid,
            projectUuid,
            jobUuid,
        });
        let primaryFetch: Promise<DbtManifestFetchResult> | null = null;
        const fetchPrimaryManifest = (): Promise<DbtManifestFetchResult> => {
            primaryFetch ??= (async () =>
                withProjectFiles(
                    primary.adapter,
                    await primary.adapter.getDbtManifest(
                        ...lightdashYamlOptions,
                    ),
                ))();
            return primaryFetch;
        };
        if (!compileSourcesIndividually || dbtSources?.length === 0)
            await fetchPrimaryManifest();
        return this.multiConnectionCompiler.compile({
            secretValues,
            onSourceWarning: async (warning) => {
                if (jobUuid)
                    await this.jobModel.appendJobStepWarning(
                        jobUuid,
                        JobStepType.COMPILING,
                        warning,
                    );
            },
            projectUuid,
            concurrency: concurrencyDecision.chosen,
            releaseAllSourceDisk: async () => {
                const cleanup = (async () => {
                    await Promise.allSettled([...sourceAdapterBuilds]);
                    await Promise.allSettled(
                        [primary.adapter, ...sourceAdapters.values()].map(
                            (adapter) => adapter.releaseDisk(),
                        ),
                    );
                })();
                await cleanup;
            },
            releaseSourceDisk: (source) =>
                usesPrimaryAdapter(source)
                    ? primary.adapter.releaseDisk({ keepProject: true })
                    : (sourceAdapters
                          .get(source.projectDbtSourceUuid)
                          ?.releaseDisk() ?? Promise.resolve()),
            primary: {
                releaseDisk: () =>
                    primary.adapter.releaseDisk({ keepProject: true }),
                fetchManifest: fetchPrimaryManifest,
                connection: primary.connection,
                dbtProjectDir: primary.adapter.dbtProjectDir,
                warehouseCredentials: primary.warehouseCredentials,
                cachedWarehouse: primary.cachedWarehouse,
            },
            context: compileContext,
            dbtVersion: resolveDbtVersion(primary.dbtVersionOption),
            mixedWarehouseConnectionsEnabled,
            compileSourcesIndividually,
            ...(dbtSources ? { dbtSources } : {}),
            ...(compileSourcesIndividually
                ? {
                      loadLastSavedProjectConfig: () =>
                          this.getLastSavedLightdashProjectConfig(projectUuid),
                  }
                : {}),
            fetchSourceManifest: async (source, credentials, connection) => {
                const sourceAdapter = await getSourceAdapter(
                    source,
                    credentials,
                    connection,
                );
                return withProjectFiles(
                    sourceAdapter,
                    await sourceAdapter.getDbtManifest(...lightdashYamlOptions),
                );
            },
            ...(agentExecutionContext.getStore()?.agentConnectionExecution
                ? {
                      beforeLoadExtraCredentials: async () => {
                          await this.assertAgentConnectionEffect(
                              projectUuid,
                              'compileProject',
                          );
                      },
                  }
                : {}),
            loadExtraCredentials: async (warehouseConnectionUuid) => {
                const { userWarehouseCredentialsUuid, ...credentials } =
                    await this.getExtraConnectionWarehouseCredentials({
                        projectUuid,
                        warehouseConnectionUuid,
                        userId: userUuid,
                        isRegisteredUser: true,
                        purpose: 'compile',
                    });
                secretValues.addWarehouseCredentials(credentials);
                return credentials;
            },
            trackingParams,
            analytics: this.analytics,
        });
    }

    private static getLightdashProjectConfigForSave(
        adapter: ProjectAdapter,
        trackingParams: TrackingParams,
    ): Promise<LightdashProjectConfig> {
        return adapter instanceof DbtSourceSetProjectAdapter
            ? adapter.getLightdashProjectConfigForSave(trackingParams)
            : adapter.getLightdashProjectConfig(trackingParams);
    }

    /** Compiles explores; with naming deferred, the naming lists every model the compile named, including ones that get no explore. */
    private static async prepareNamedExploreStream(
        adapter: ProjectAdapter,
        trackingParams: TrackingParams,
        naming: PendingExploreNaming | undefined,
    ): Promise<{
        exploreStream: AsyncIterable<Explore | ExploreError>;
        exploreNaming: ExploreNaming | undefined;
    }> {
        const exploreStream = await adapter.prepareExploreStream(
            trackingParams,
            false, // loadSources
            true, // allowPartialCompilation
            naming !== undefined,
        );
        if (naming === undefined)
            return { exploreStream, exploreNaming: undefined };
        if (naming.models !== null)
            return {
                exploreStream,
                exploreNaming: { ...naming, models: naming.models },
            };
        if (!(adapter instanceof DbtBaseProjectAdapter)) {
            // Only dbt adapters defer naming; the others compile final names.
            return { exploreStream, exploreNaming: { ...naming, models: [] } };
        }
        if (adapter.lastCompiledModels === null) {
            throw new UnexpectedServerError(
                'The compile did not keep the models it named',
            );
        }
        return {
            exploreStream,
            exploreNaming: {
                ...naming,
                models: getExploreIdentities(adapter.lastCompiledModels),
            },
        };
    }

    private async resolveCompileAdapter({
        compileSourcesIndividually,
        projectUuid,
        organizationUuid,
        userUuid,
        primary,
        manifestFetchAdapters,
        onDbtSourceCount,
        jobUuid,
    }: {
        compileSourcesIndividually: boolean;
        projectUuid: string;
        organizationUuid: string | undefined;
        userUuid: string;
        jobUuid?: string;
        primary: {
            adapter: ProjectAdapter;
            connection: ScopedWarehouseConnection;
            warehouseCredentials: CreateWarehouseCredentials;
            cachedWarehouse: CachedWarehouse;
            dbtVersionOption: DbtVersionOption;
            dbtPartialParse: boolean;
            dbtTargetPolicy: DbtTargetPolicy;
            secretValues?: CompileSecretValues;
        };
        manifestFetchAdapters: ProjectAdapter[];
        onDbtSourceCount?: (dbtSourceCount: number) => void;
    }): Promise<ResolvedCompileAdapter> {
        const existingNaming = async (): Promise<
            PendingExploreNaming | undefined
        > => {
            if (
                !(await this.projectModel.hasExploreNameAllocations(
                    projectUuid,
                ))
            )
                return undefined;
            const identity =
                await this.projectModel.getDbtSourceIdentity(projectUuid);
            const standaloneYamlProjectName =
                primary.adapter instanceof NativeGitProjectAdapter &&
                compileSourcesIndividually
                    ? primary.adapter.yamlProjectName
                    : undefined;
            return {
                mode: 'refresh',
                ...(standaloneYamlProjectName !== undefined
                    ? { standaloneYamlProjectName }
                    : {}),
                warnings: [],
                refreshedSourceUuids: [identity.dbtSourceUuid],
                models: null,
            };
        };
        const sources =
            await this.projectDbtSourcesModel.getSources(projectUuid);
        if (sources.length === 0) {
            if (primary.adapter instanceof UnbuiltProjectAdapter)
                throw primary.adapter.buildError;
            await this.deleteMergedManifestBestEffort(projectUuid);
            onDbtSourceCount?.(1);
            return {
                adapter: primary.adapter,
                exploreNaming: await existingNaming(),
            };
        }
        onDbtSourceCount?.(sources.length + 1);
        return this.buildMergedManifestAdapter({
            compileSourcesIndividually,
            projectUuid,
            organizationUuid,
            userUuid,
            primary,
            sources,
            manifestFetchAdapters,
            jobUuid,
        });
    }

    /**
     * Get all available parameter definitions for a project and explore
     * @param projectUuid - The UUID of the project
     * @param explore - The explore to get the parameters for
     * @returns Parameter definitions object
     */
    protected async getAvailableParameters(
        projectUuid: string,
        explore: Explore,
        preloadedProjectParameters?: DbProjectParameter[],
    ): Promise<ParameterDefinitions> {
        const projectParameters =
            preloadedProjectParameters ??
            (await this.projectParametersModel.find(projectUuid));

        return getAvailableParameterDefinitions(projectParameters, explore);
    }

    /** Custom metrics whose SQL is not a modelled field of the explore as `account` sees it. */
    private async getHandWrittenAdditionalMetricsForExplore(
        account: Account,
        projectUuid: string,
        exploreName: string,
        additionalMetrics: AdditionalMetric[],
    ): Promise<AdditionalMetric[]> {
        const explore = await this.getExplore(
            account,
            projectUuid,
            exploreName,
        );
        return getHandWrittenAdditionalMetrics(
            additionalMetrics,
            explore.tables,
        );
    }

    public async assertAgentCustomSqlAuthorizedForQuery({
        account,
        projectUuid,
        exploreName,
        metricQuery,
    }: {
        account: Account;
        projectUuid: UUID;
        exploreName: string;
        metricQuery: Pick<
            MetricQuery,
            'tableCalculations' | 'customDimensions' | 'additionalMetrics'
        >;
    }): Promise<NonNullable<MetricQuery['additionalMetrics']> | null> {
        const sqlTableCalculations = (
            metricQuery.tableCalculations ?? []
        ).filter(isSqlTableCalculation);
        const sqlCustomDimensions = (metricQuery.customDimensions ?? []).filter(
            isCustomSqlDimension,
        );
        const additionalMetrics = metricQuery.additionalMetrics ?? [];
        const grant =
            account.authentication.type === 'oauth'
                ? account.authentication.agentConnectionGrant
                : null;
        const needsGrantSqlCheck =
            grant != null &&
            !grantAllowsCapabilities(
                grant,
                [projectUuid],
                [AgentCapability.RawSql],
            );
        let unmodelledAdditionalMetrics: typeof additionalMetrics | null = null;
        if (needsGrantSqlCheck) {
            if (additionalMetrics.length > 0) {
                unmodelledAdditionalMetrics =
                    await this.getHandWrittenAdditionalMetricsForExplore(
                        account,
                        projectUuid,
                        exploreName,
                        additionalMetrics,
                    );
            }
            if (
                sqlTableCalculations.length > 0 ||
                sqlCustomDimensions.length > 0 ||
                (unmodelledAdditionalMetrics?.length ?? 0) > 0
            )
                throw new ForbiddenError(
                    'This agent connection is not approved for Raw SQL.',
                );
        }

        return unmodelledAdditionalMetrics;
    }

    /**
     * Custom SQL on the current version of a chart `account` can view, in the
     * same project and explore. A dashboard-owned chart counts through its
     * dashboard's space.
     */
    private async findViewableCustomSqlProvenance({
        account,
        auditedAbility,
        projectUuid,
        exploreName,
        tableCalculationSqls,
        customSqlDimensions,
        additionalMetrics,
    }: {
        account: Account;
        auditedAbility: ReturnType<ProjectService['createAuditedAbility']>;
        projectUuid: string;
        exploreName: string;
        tableCalculationSqls: string[];
        customSqlDimensions: { sql: string; table: string }[];
        additionalMetrics: { sql: string; table: string }[];
    }): Promise<{
        tableCalculationSqls: Set<string>;
        customDimensionKeys: Set<string>;
        additionalMetricKeys: Set<string>;
    }> {
        const provenance = await this.savedChartModel.findCustomSqlProvenance({
            projectUuid,
            exploreName,
            tableCalculationSqls,
            customSqlDimensions: customSqlDimensions.map((cd) => ({
                sql: cd.sql,
                table: cd.table,
            })),
            additionalMetrics: additionalMetrics.map((metric) => ({
                sql: metric.sql,
                table: metric.table,
            })),
        });

        const candidateSpaceUuids = [
            ...new Set([
                ...provenance.tableCalculations.map((r) => r.spaceUuid),
                ...provenance.customSqlDimensions.map((r) => r.spaceUuid),
                ...provenance.additionalMetrics.map((r) => r.spaceUuid),
            ]),
        ];
        const viewableSpaceUuids = new Set<string>();
        if (candidateSpaceUuids.length > 0) {
            const resolvedSpaceContexts =
                await this.spacePermissionService.resolveAccessBatch(
                    account.user.id,
                    candidateSpaceUuids.map((spaceUuid) => ({
                        type: 'space',
                        spaceUuid,
                    })),
                );
            const spaceContexts = resolvedSpaceContexts.flatMap(
                ({ target, context }) =>
                    context ? [[target.spaceUuid, context] as const] : [],
            );
            const accessResults = auditedAbility.canBulk(
                'view',
                spaceContexts.map(([spaceUuid, context]) =>
                    subject('Space', {
                        ...context,
                        metadata: { spaceUuid },
                    }),
                ),
            );
            spaceContexts.forEach(([spaceUuid], index) => {
                if (accessResults[index]) viewableSpaceUuids.add(spaceUuid);
            });
        }

        return {
            tableCalculationSqls: new Set(
                provenance.tableCalculations
                    .filter((r) => viewableSpaceUuids.has(r.spaceUuid))
                    .map((r) => r.sql),
            ),
            customDimensionKeys: new Set(
                provenance.customSqlDimensions
                    .filter((r) => viewableSpaceUuids.has(r.spaceUuid))
                    .map(getCustomSqlFieldKey),
            ),
            additionalMetricKeys: new Set(
                provenance.additionalMetrics
                    .filter((r) => viewableSpaceUuids.has(r.spaceUuid))
                    .map(getCustomSqlFieldKey),
            ),
        };
    }

    /**
     * Custom metrics a user without manage:CustomFields may not save: SQL that is
     * not a modelled field, not already saved on this chart, and not saved on a
     * chart `account` can view in the same project and explore.
     */
    public async getCustomMetricsNeedingPermission({
        account,
        projectUuid,
        exploreName,
        additionalMetrics,
        savedAdditionalMetrics,
    }: {
        account: Account;
        projectUuid: string;
        exploreName: string;
        additionalMetrics: AdditionalMetric[];
        savedAdditionalMetrics: AdditionalMetric[];
    }): Promise<AdditionalMetric[]> {
        const savedKeys = new Set(
            savedAdditionalMetrics.map(getCustomSqlFieldKey),
        );
        if (
            additionalMetrics.every((metric) =>
                savedKeys.has(getCustomSqlFieldKey(metric)),
            )
        ) {
            return [];
        }
        let tables: Explore['tables'] = {};
        try {
            ({ tables } = await this.getExplore(
                account,
                projectUuid,
                exploreName,
            ));
        } catch (error) {
            if (!(error instanceof NotFoundError)) throw error;
        }
        const handWritten = getNewHandWrittenAdditionalMetrics(
            additionalMetrics,
            savedAdditionalMetrics,
            tables,
        );
        if (handWritten.length === 0 || !account.isRegisteredUser()) {
            return handWritten;
        }
        const { additionalMetricKeys } =
            await this.findViewableCustomSqlProvenance({
                account,
                auditedAbility: this.createAuditedAbility(account),
                projectUuid,
                exploreName,
                tableCalculationSqls: [],
                customSqlDimensions: [],
                additionalMetrics: handWritten,
            });
        return handWritten.filter(
            (metric) => !additionalMetricKeys.has(getCustomSqlFieldKey(metric)),
        );
    }

    /**
     * Custom SQL table calculations, custom SQL dimensions, and custom metrics are
     * authoring features gated behind manage:CustomSqlTableCalculations (table
     * calculations) or manage:CustomFields (dimensions and metrics). The ad-hoc
     * query and compile endpoints accept a client-supplied metric query, so
     * without this check a user denied those scopes could still run arbitrary
     * warehouse SQL by embedding it in tableCalculations[].sql,
     * customDimensions[].sql, or additionalMetrics[].sql, bypassing the semantic
     * layer.
     *
     * Custom metrics are a viewer-available feature: a metric whose SQL is exactly
     * a modelled field's definition (the only shape the UI produces, plus
     * period-over-period metrics) is always allowed without a scope. Only a metric
     * with hand-authored SQL is gated like a custom SQL dimension.
     *
     * A caller who lacks the scope may still run SQL that is byte-identical to SQL
     * on the current version of a saved chart they can view (same project + explore), so
     * editors can re-run and filter existing saved charts in Explore edit mode
     * without gaining authoring rights. That general exemption is only granted to
     * registered users. Embedded Explore has a narrower path: it may use only the
     * current SQL from the exact saved chart it was opened from, after the backend
     * verifies that the chart is part of the dashboard (or standalone chart)
     * authorized by the JWT.
     */
    protected async assertCustomSqlAuthorizedForQuery({
        account,
        projectUuid,
        organizationUuid,
        exploreName,
        metricQuery,
        dataAppPreviewToken,
        customSqlProvenanceChartUuid,
    }: {
        account: Account;
        projectUuid: UUID;
        organizationUuid: string;
        exploreName: string;
        metricQuery: Pick<
            MetricQuery,
            'tableCalculations' | 'customDimensions' | 'additionalMetrics'
        >;
        dataAppPreviewToken?: string;
        customSqlProvenanceChartUuid?: UUID;
    }): Promise<void> {
        const sqlTableCalculations = (
            metricQuery.tableCalculations ?? []
        ).filter(isSqlTableCalculation);
        const sqlCustomDimensions = (metricQuery.customDimensions ?? []).filter(
            isCustomSqlDimension,
        );
        const additionalMetrics = metricQuery.additionalMetrics ?? [];
        if (
            sqlTableCalculations.length === 0 &&
            sqlCustomDimensions.length === 0 &&
            additionalMetrics.length === 0
        ) {
            return;
        }

        const unmodelledAdditionalMetrics =
            await this.assertAgentCustomSqlAuthorizedForQuery({
                account,
                projectUuid,
                exploreName,
                metricQuery,
            });

        const auditedAbility = this.createAuditedAbility(account);
        const canAuthorTableCalculations = auditedAbility.can(
            'manage',
            subject('CustomSqlTableCalculations', {
                organizationUuid,
                projectUuid,
            }),
        );
        const canAuthorCustomFields = auditedAbility.can(
            'manage',
            subject('CustomFields', { organizationUuid, projectUuid }),
        );

        const tableCalculationsToAuthorize = canAuthorTableCalculations
            ? []
            : sqlTableCalculations;
        const customDimensionsToAuthorize = canAuthorCustomFields
            ? []
            : sqlCustomDimensions;
        // Custom metrics that are a plain modelled-field reference are always
        // allowed; only hand-authored SQL needs the scope or a provenance match.
        let additionalMetricsToAuthorize: typeof additionalMetrics = [];
        if (additionalMetrics.length > 0 && !canAuthorCustomFields) {
            if (unmodelledAdditionalMetrics !== null) {
                additionalMetricsToAuthorize = unmodelledAdditionalMetrics;
            } else {
                additionalMetricsToAuthorize =
                    await this.getHandWrittenAdditionalMetricsForExplore(
                        account,
                        projectUuid,
                        exploreName,
                        additionalMetrics,
                    );
            }
        }
        if (
            tableCalculationsToAuthorize.length === 0 &&
            customDimensionsToAuthorize.length === 0 &&
            additionalMetricsToAuthorize.length === 0
        ) {
            return;
        }

        let viewableTableCalculationSqls = new Set<string>();
        let viewableCustomDimensionKeys = new Set<string>();
        let viewableAdditionalMetricKeys = new Set<string>();
        // The provenance exemption trusts saved-chart SQL the caller can view.
        if (account.isRegisteredUser()) {
            ({
                tableCalculationSqls: viewableTableCalculationSqls,
                customDimensionKeys: viewableCustomDimensionKeys,
                additionalMetricKeys: viewableAdditionalMetricKeys,
            } = await this.findViewableCustomSqlProvenance({
                account,
                auditedAbility,
                projectUuid,
                exploreName,
                tableCalculationSqls: tableCalculationsToAuthorize.map(
                    (tc) => tc.sql,
                ),
                customSqlDimensions: customDimensionsToAuthorize,
                additionalMetrics: additionalMetricsToAuthorize,
            }));

            const appProvenance = dataAppPreviewToken
                ? await this.getDataAppCustomSqlProvenance({
                      account,
                      projectUuid,
                      organizationUuid,
                      exploreName,
                      previewToken: dataAppPreviewToken,
                  })
                : undefined;
            for (const sql of appProvenance?.tableCalculations ?? []) {
                viewableTableCalculationSqls.add(sql);
            }
            for (const key of appProvenance?.customDimensions ?? []) {
                viewableCustomDimensionKeys.add(key);
            }
            for (const key of appProvenance?.additionalMetrics ?? []) {
                viewableAdditionalMetricKeys.add(key);
            }
        } else if (
            isJwtUser(account) &&
            customSqlProvenanceChartUuid !== undefined
        ) {
            await this.permissionsService.checkEmbedPermissions(
                account,
                customSqlProvenanceChartUuid,
            );
            const provenance =
                await this.savedChartModel.getCustomSqlProvenanceForChart({
                    projectUuid,
                    savedChartUuid: customSqlProvenanceChartUuid,
                });

            if (provenance.exploreName === exploreName) {
                viewableTableCalculationSqls = new Set(
                    provenance.tableCalculations.map((tc) => tc.sql),
                );
                viewableCustomDimensionKeys = new Set(
                    provenance.customSqlDimensions.map(getCustomSqlFieldKey),
                );
                viewableAdditionalMetricKeys = new Set(
                    provenance.additionalMetrics.map(getCustomSqlFieldKey),
                );
            }
        }

        if (
            tableCalculationsToAuthorize.some(
                (tc) => !viewableTableCalculationSqls.has(tc.sql),
            )
        ) {
            throw new ForbiddenError(
                'User cannot run queries with custom SQL table calculations',
            );
        }
        if (
            customDimensionsToAuthorize.some(
                (cd) =>
                    !viewableCustomDimensionKeys.has(getCustomSqlFieldKey(cd)),
            ) ||
            additionalMetricsToAuthorize.some(
                (metric) =>
                    !viewableAdditionalMetricKeys.has(
                        getCustomSqlFieldKey(metric),
                    ),
            )
        ) {
            throw new CustomSqlQueryForbiddenError(
                'User cannot run queries with custom SQL fields',
            );
        }
    }

    async compileQueryForResponse(args: {
        account: Account;
        body: MetricQuery & {
            parameters?: ParametersValuesMap;
            pivotConfiguration?: PivotConfiguration;
        };
        projectUuid: string;
        exploreName: string;
        usePreAggregateCache?: boolean;
    }): Promise<ApiCompiledQueryResults> {
        const explore = await this.getExplore(
            args.account,
            args.projectUuid,
            args.exploreName,
        );
        if (explore.type === ExploreType.API_SOURCE) {
            return this.compileApiSourceQueryForResponse({ ...args, explore });
        }
        const { parameterReferences, query, pivotQuery } =
            await this.compileQuery({ ...args, explore });
        if (this.cannotViewEmbedCompiledSql(args.account, args.projectUuid)) {
            return { query: '', parameterReferences };
        }
        return {
            query,
            parameterReferences,
            ...(pivotQuery && { pivotQuery }),
        };
    }

    /** The request a live source explore sends its integration, shown where SQL would be. */
    private async compileApiSourceQueryForResponse({
        account,
        projectUuid,
        explore,
        body: { parameters, pivotConfiguration, ...metricQuery },
    }: {
        account: Account;
        projectUuid: string;
        explore: Explore;
        body: MetricQuery & {
            parameters?: ParametersValuesMap;
            pivotConfiguration?: PivotConfiguration;
        };
    }): Promise<ApiCompiledQueryResults> {
        const timezone = resolveQueryTimezone({
            sessionTimezone: null,
            metricQuery,
            projectTimezone: await this.getQueryTimezoneForProject(projectUuid),
            userTimezone: getAccountUserTimezone(account),
        });
        // The same refusals the query itself gets
        assertLiveQuery(explore, metricQuery, {
            isPivoted: !!pivotConfiguration,
        });
        // The vendor's request as the planner sends it: bins become the
        // dimensions they bin, which the local step regroups
        const {
            compiled: { query },
        } = getSingleLiveFetch(
            planLiveQuery({ explore, metricQuery, timezone, now: new Date() }),
        );
        if (this.cannotViewEmbedCompiledSql(account, projectUuid)) {
            return { query: '', parameterReferences: [] };
        }
        return { query, parameterReferences: [] };
    }

    async compileQuery(
        args: {
            authority?: QueryRunAuthority;
            account: Account;
            // ! TODO: we need to fix this type
            body: MetricQuery & {
                parameters?: ParametersValuesMap;
                pivotConfiguration?: PivotConfiguration;
                pivotDimensions?: string[];
            };
            projectUuid: string;
            usePreAggregateCache?: boolean;
            /**
             * Compile without ORDER BY / LIMIT, for embedding as a CTE body
             * in an outer statement (a merge) that orders and limits once.
             */
            asCteBody?: boolean;
            userAttributeOverrides?: UserAttributeValueMap;
            intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
            /** Saved chart whose custom SQL an embed viewer may compile */
            customSqlProvenanceChartUuid?: UUID;
            dateZoom?: DateZoom;
        } & ({ exploreName: string } | { explore: Explore }),
    ) {
        const {
            account,
            body: {
                parameters,
                pivotConfiguration,
                pivotDimensions,
                ...metricQuery
            },
            projectUuid,
        } = args;

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const sourceExplore =
            'explore' in args
                ? args.explore
                : await this.getExplore(account, projectUuid, args.exploreName);
        assertWarehouseExplore(sourceExplore);
        auditMetricQueryAttributeAccess({
            account,
            projectUuid,
            explore: sourceExplore,
            metricQuery,
        });

        // Authorize custom SQL against the explore the query actually runs on
        // (the resolved source explore), not the client-supplied
        // metricQuery.exploreName, which may differ.
        const authority = args.authority ?? REQUEST_AUTHORITY;
        switch (authority.kind) {
            case 'composer':
                // The author's custom SQL rights were checked at save
                authority.binding.assertExecution(account, projectUuid);
                break;
            case 'mergedChart':
                // Each source's SQL was checked at save, as a plain chart's is
                authority.run.assertExecution(account, projectUuid);
                break;
            case 'document':
                authority.context.assertMetricQuery(
                    account,
                    projectUuid,
                    metricQuery,
                    parameters,
                );
                break;
            case 'request':
                await this.assertCustomSqlAuthorizedForQuery({
                    account,
                    projectUuid,
                    organizationUuid,
                    exploreName: sourceExplore.name,
                    metricQuery,
                    customSqlProvenanceChartUuid:
                        args.customSqlProvenanceChartUuid,
                });
                break;
            default:
                return assertUnreachable(authority, 'Unknown query authority');
        }

        // Pre-aggregate routing: compile against the pre-agg explore when cache is enabled and there's a match
        let explore = sourceExplore;
        if (args.usePreAggregateCache !== false) {
            const matchResult = preAggregateUtils.findMatch(
                metricQuery,
                sourceExplore,
            );
            if (matchResult.hit) {
                const preAggExploreName = getPreAggregateExploreName(
                    sourceExplore.name,
                    matchResult.preAggregateName,
                );
                try {
                    explore = await this.getExplore(
                        account,
                        projectUuid,
                        preAggExploreName,
                    );
                } catch {
                    this.logger.warn(
                        `Pre-aggregate explore "${preAggExploreName}" not found, falling back to source explore`,
                    );
                }
            }
        }

        const sqlBuilderSettings = await this.getWarehouseSqlBuilderSettings(
            projectUuid,
            { kind: 'explore', exploreName: sourceExplore.name },
        );

        const warehouseSqlBuilder = warehouseSqlBuilderFromType(
            sqlBuilderSettings.type,
            sqlBuilderSettings.startOfWeek,
        );

        const { userAttributes, intrinsicUserAttributes } =
            applyUserAccessControlOverrides(
                await this.getUserAttributes({ account }),
                args,
            );

        const availableParameterDefinitions = await this.getAvailableParameters(
            projectUuid,
            explore,
        );

        // Combine default parameter values with request parameters
        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            parameters,
        );

        const projectTimezone =
            await this.getQueryTimezoneForProject(projectUuid);
        const timezone = resolveQueryTimezone({
            sessionTimezone: null,
            metricQuery,
            projectTimezone,
            userTimezone: getAccountUserTimezone(account),
        });
        const useTimezoneAwareDateTrunc = await this.isTimezoneSupportEnabled({
            userUuid: account.user.id,
            organizationUuid: account.organization.organizationUuid,
        });

        const queryComposer = new QueryComposer(
            { metricQuery, pivotConfiguration, asCteBody: args.asCteBody },
            {
                explore,
                warehouseSqlBuilder,
                intrinsicUserAttributes,
                userAttributes,
                timezone,
                availableParameterDefinitions,
                parameters: combinedParameters,
                dateZoom: args.dateZoom,
                pivotDimensions,
                pivotItemsMap: undefined,
                continueOnError: true, // Return SQL even with compilation errors for debugging
                useTimezoneAwareDateTrunc,
                columnTimezone: sqlBuilderSettings.columnTimezone,
                convertTimestampsToUtc:
                    sqlBuilderSettings.convertTimestampsToUtc,
                dataTimezone: sqlBuilderSettings.dataTimezone ?? undefined,
                applyDateZoomToFilters: undefined,
            },
        );

        const compiledQuery = queryComposer.compile();

        // Include pivot query only when a pivot configuration was provided
        const pivotQuery = pivotConfiguration
            ? queryComposer.getSql({
                  columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
              })
            : undefined;

        return {
            ...compiledQuery,
            // Convert to array so TSOA can serialize it when using in controllers
            parameterReferences: Array.from(compiledQuery.parameterReferences),
            // Only include compilationErrors if there are any
            ...(compiledQuery.compilationErrors.length > 0 && {
                compilationErrors: compiledQuery.compilationErrors,
            }),
            // Include pivot query if pivot configuration was provided
            ...(pivotQuery && { pivotQuery }),
        };
    }

    /**
     * Field metadata for every field a join key names, so the validator can
     * tell whether the two sides are actually comparable.
     */
    protected getMergeJoinFieldTypes(
        mergeQuery: MergeQuery,
        itemMapBySourceId: Record<string, ItemsMap>,
    ): MergeFieldTypes {
        const fieldTypes: MergeFieldTypes = {};
        mergeQuery.joinKey.forEach((part) => {
            Object.entries(part.fieldIdBySourceId).forEach(
                ([sourceId, fieldId]) => {
                    const dimension = itemMapBySourceId[sourceId]?.[fieldId];
                    if (
                        !dimension ||
                        (!isDimension(dimension) &&
                            !isCustomDimension(dimension))
                    )
                        return;
                    fieldTypes[sourceId] ??= {};
                    fieldTypes[sourceId][fieldId] = {
                        type: convertItemTypeToDimensionType(dimension),
                        timeInterval: isDimension(dimension)
                            ? (dimension.timeInterval ?? null)
                            : null,
                        timestampDomain: isDimension(dimension)
                            ? dimension.timestampDomain
                            : undefined,
                    };
                },
            );
        });
        return fieldTypes;
    }

    /**
     * Metadata backing a merge result source: the stored fields and the
     * metric query that produced them. The base service has no query-history
     * access, so merges over existing results are only compilable through
     * services that override this (AsyncQueryService).
     */
    // eslint-disable-next-line class-methods-use-this
    protected async getMergeResultSourceMetadata(
        _account: Account,
        _projectUuid: string,
        _queryUuid: string,
    ): Promise<{ metricQuery: MetricQuery; fields: ItemsMap }> {
        throw new ParameterError(
            'Merging existing query results is not available on this endpoint',
        );
    }

    /**
     * Join-key field metadata straight from a merge query, for callers that
     * need the key types without the full compile (the compose execution
     * path derives dialect-specific null placeholders from them).
     */
    protected async getMergeFieldTypesForQuery(
        account: Account,
        projectUuid: string,
        mergeQuery: MergeQuery,
    ): Promise<MergeFieldTypes> {
        const itemMapBySourceId = Object.fromEntries(
            await Promise.all(
                mergeQuery.sources.map(async (source) => {
                    if (isMergeResultSource(source)) {
                        const stored = await this.getMergeResultSourceMetadata(
                            account,
                            projectUuid,
                            source.queryUuid,
                        );
                        return [source.id, stored.fields] as const;
                    }
                    const explore = await this.getExplore(
                        account,
                        projectUuid,
                        source.metricQuery.exploreName,
                    );
                    return [
                        source.id,
                        getItemMap(
                            explore,
                            source.metricQuery.additionalMetrics,
                            source.metricQuery.tableCalculations,
                            source.metricQuery.customDimensions,
                        ),
                    ] as const;
                }),
            ),
        );
        return this.getMergeJoinFieldTypes(mergeQuery, itemMapBySourceId);
    }

    /**
     * Table calculations whose value depends on the query's whole row set.
     * Merging changes that row set, so they cannot be carried across it: a
     * running total would be frozen at its pre-merge value and a pivot-function
     * calc compiles to a literal null column.
     */
    /**
     * A join key may name a dimension of the source's explore that the query
     * does not select: the leg groups by it, so the join has the column, and
     * the merged result shows it once, as the key. Only the explore's own
     * dimensions qualify; a custom dimension exists only where the query
     * defines it, and a key the explore lacks is left for the validator.
     */
    private static selectJoinKeyDimensions(
        source: MergeQueryMetricSource,
        joinKey: MergeJoinKeyPart[],
        itemMap: ItemsMap,
    ): MetricQuery {
        const missing = joinKey.flatMap((part) => {
            const fieldId = part.fieldIdBySourceId[source.id];
            if (
                fieldId === undefined ||
                source.metricQuery.dimensions.includes(fieldId)
            ) {
                return [];
            }
            const item = itemMap[fieldId];
            return item && isDimension(item) ? [fieldId] : [];
        });
        if (missing.length === 0) return source.metricQuery;
        return {
            ...source.metricQuery,
            dimensions: [
                ...source.metricQuery.dimensions,
                ...missing.filter((id, index) => missing.indexOf(id) === index),
            ],
        };
    }

    private static getUnsupportedTableCalculations(
        source: MergeQueryMetricSource,
    ): string[] {
        return source.metricQuery.tableCalculations
            .filter((calculation) => {
                const sql = isSqlTableCalculation(calculation)
                    ? calculation.sql
                    : undefined;
                if (sql === undefined) {
                    // Template and formula calcs are not row-set safe to carry.
                    return true;
                }
                const functions = parseTableCalculationFunctions(sql);
                return functions.length > 0 || WINDOW_CLAUSE_PATTERN.test(sql);
            })
            .map((calculation) => calculation.name);
    }

    /** The explore with one dimension re-grained under its own name, as a dashboard tile's metric query is zoomed. */
    private async getDateZoomedExplore(
        projectUuid: string,
        explore: Explore,
        metricQuery: MetricQuery,
        dateZoom: DateZoom,
    ): Promise<Explore> {
        const settings = await this.getWarehouseSqlBuilderSettings(
            projectUuid,
            { kind: 'explore', exploreName: explore.name },
        );
        // As QueryComposer: the reserved parameters, such as date_zoom, are available too
        const availableParameters = Object.keys(
            mergeReservedDefinitions(
                await this.getAvailableParameters(projectUuid, explore),
            ),
        );
        return updateExploreWithDateZoom(
            explore,
            metricQuery,
            warehouseSqlBuilderFromType(settings.type, settings.startOfWeek),
            availableParameters,
            dateZoom,
        ).explore;
    }

    /**
     * Compiles a merge of several metric queries into one warehouse statement.
     *
     * Compilation only — the caller runs the returned SQL through the normal
     * SQL execution path, so the merge does not duplicate limits, caching or
     * result handling. Validation errors are returned rather than thrown: the
     * explorer shows them against the offending query row.
     */
    async compileMergeQuery(args: {
        authority?: QueryRunAuthority;
        account: Account;
        projectUuid: string;
        mergeQuery: MergeQuery;
        /** One map for every source: sides of one question share their values. */
        parameters?: ParametersValuesMap;
        userAttributeOverrides?: UserAttributeValueMap;
        intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
        /** Composer only: names a source of a shared explore by its node title, not its slot. */
        sourceTitleById?: Record<string, string>;
        /**
         * Composer only: each source is a node that already runs at its own
         * limit, so a live source can be a source; its rows are joined
         * in DuckDB.
         */
        sourcesRunAsNodes?: boolean;
        /** Composer only: the date zoom each metric source's leg runs with. */
        dateZoomBySourceId?: Record<string, DateZoom>;
    }): Promise<ApiCompiledMergeQueryResults> {
        const {
            account,
            projectUuid,
            mergeQuery,
            parameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        } = args;

        const authority = args.authority ?? REQUEST_AUTHORITY;
        switch (authority.kind) {
            case 'document':
                authority.context.assertMergeQuery(
                    account,
                    projectUuid,
                    mergeQuery,
                    parameters,
                );
                break;
            case 'composer':
                authority.binding.assertExecution(account, projectUuid);
                break;
            case 'mergedChart':
                authority.run.assertExecution(account, projectUuid);
                break;
            case 'request':
                break;
            default:
                return assertUnreachable(authority, 'Unknown query authority');
        }

        // One metadata load feeds validation, output typing and display
        // labels. Metric sources resolve through their explore (query-defined
        // fields join the same item map, so custom dimensions and metrics
        // follow the canonical lookup path); result sources resolve structure
        // and fields from the stored query metadata, after which validation
        // and typing treat both alike.
        const resolutionErrors: MergeQueryError[] = [];
        const maybeResolvedSources = await Promise.all(
            mergeQuery.sources.map(async (source) => {
                if (isMergeResultSource(source)) {
                    try {
                        const stored = await this.getMergeResultSourceMetadata(
                            account,
                            projectUuid,
                            source.queryUuid,
                        );
                        return {
                            id: source.id,
                            metricQuery: stored.metricQuery,
                            itemMap: stored.fields,
                            explore: null,
                        };
                    } catch (e) {
                        // Access denial surfaces as the same 403 that fetching the results would
                        if (e instanceof ForbiddenError) throw e;
                        resolutionErrors.push({
                            kind: MergeQueryErrorKind.RESULT_SOURCE_UNAVAILABLE,
                            sourceId: source.id,
                            fieldIds: [],
                            message: `Query "${source.id}" cannot back a merge: ${getErrorMessage(
                                e,
                            )}`,
                        });
                        return null;
                    }
                }
                const savedExplore = await this.getExplore(
                    account,
                    projectUuid,
                    source.metricQuery.exploreName,
                );
                const dateZoom = args.dateZoomBySourceId?.[source.id];
                const explore = dateZoom
                    ? await this.getDateZoomedExplore(
                          projectUuid,
                          savedExplore,
                          source.metricQuery,
                          dateZoom,
                      )
                    : savedExplore;
                const itemMap = getItemMap(
                    explore,
                    source.metricQuery.additionalMetrics,
                    source.metricQuery.tableCalculations,
                    source.metricQuery.customDimensions,
                );
                return {
                    id: source.id,
                    metricQuery: ProjectService.selectJoinKeyDimensions(
                        source,
                        mergeQuery.joinKey,
                        itemMap,
                    ),
                    itemMap,
                    explore,
                };
            }),
        );
        if (resolutionErrors.length > 0) {
            return {
                sql: null,
                coreSql: null,
                typedColumns: null,
                terminalWrapper: null,
                sorts: [],
                columns: null,
                fields: [],
                itemsMap: {},
                fieldOrigins: {},
                parameterReferences: [],
                usedParametersValues: {},
                fieldIdByColumn: {},
                legs: [],
                requiresCompose: false,
                errors: resolutionErrors,
            };
        }
        const resolvedSources = maybeResolvedSources.filter(
            (source): source is NonNullable<typeof source> => source !== null,
        );
        const resolvedMetricQueryBySourceId = Object.fromEntries(
            resolvedSources.map((source) => [source.id, source.metricQuery]),
        );
        const repeatValuesBySourceId = Object.fromEntries(
            mergeQuery.sources.map((source) => [
                source.id,
                source.repeatValues === true,
            ]),
        );
        const exploreBySourceId = Object.fromEntries(
            resolvedSources.map((source) => [source.id, source.explore]),
        );
        const itemMapBySourceId = Object.fromEntries(
            resolvedSources.map((source) => [source.id, source.itemMap]),
        );
        // The resolved form: every source metric-query-shaped, so the checks
        // a result source defers from the shared validator run here.
        const resolvedMergeQuery: MergeQuery = {
            ...mergeQuery,
            sources: resolvedSources.map(({ id, metricQuery }) => ({
                id,
                metricQuery,
                ...(repeatValuesBySourceId[id] ? { repeatValues: true } : {}),
            })),
        };
        const fieldTypes = this.getMergeJoinFieldTypes(
            resolvedMergeQuery,
            itemMapBySourceId,
        );

        const errors = [
            ...validateMergeQuery(resolvedMergeQuery, fieldTypes),
            // Result sources are exempt: their calculations already ran, so
            // the merged row carries materialized values, not re-compiled SQL.
            ...mergeQuery.sources
                .filter(isMergeMetricSource)
                .flatMap((source) => {
                    const unsupported =
                        ProjectService.getUnsupportedTableCalculations(source);
                    return unsupported.length === 0
                        ? []
                        : [
                              {
                                  kind: MergeQueryErrorKind.UNSUPPORTED_TABLE_CALCULATION,
                                  sourceId: source.id,
                                  fieldIds: unsupported,
                                  message: `Query "${source.id}" uses ${unsupported.join(
                                      ', ',
                                  )}, which depend on the rows of that query alone. Merging changes those rows, so the value cannot be carried across the join.`,
                              },
                          ];
                }),
        ];
        if (errors.length > 0) {
            return {
                sql: null,
                coreSql: null,
                typedColumns: null,
                terminalWrapper: null,
                sorts: [],
                columns: null,
                fields: [],
                itemsMap: {},
                fieldOrigins: {},
                parameterReferences: [],
                usedParametersValues: {},
                fieldIdByColumn: {},
                legs: [],
                requiresCompose: false,
                errors,
            };
        }

        // Merge SQL calculations pass the custom SQL gate; formulas compile
        // against the known merged columns and need no custom-SQL permission.
        // Each source's own calculations are gated by that source's compile.
        const mergeSqlTableCalculations = mergeQuery.tableCalculations.filter(
            (calculation) => !calculation.formula,
        );
        switch (authority.kind) {
            case 'document':
            case 'composer':
            case 'mergedChart':
                // Checked as the author at save: a document compiles its merge, a chart runs its write check
                break;
            case 'request':
                if (mergeSqlTableCalculations.length > 0) {
                    const { organizationUuid } =
                        await this.projectModel.getSummary(projectUuid);
                    await this.assertCustomSqlAuthorizedForQuery({
                        account,
                        projectUuid,
                        organizationUuid,
                        exploreName: resolvedSources[0].metricQuery.exploreName,
                        metricQuery: {
                            tableCalculations: mergeSqlTableCalculations,
                            customDimensions: [],
                            additionalMetrics: [],
                        },
                    });
                }
                break;
            default:
                return assertUnreachable(authority, 'Unknown query authority');
        }

        // Each leg runs whole: the merged statement sorts and limits, and a
        // side is never silently truncated below the source row cap
        const sourceRowCap = this.lightdashConfig.query.maxLimit;

        const sources = await Promise.all(
            mergeQuery.sources.map(async (source) => {
                const resolvedMetricQuery: MetricQuery =
                    resolvedMetricQueryBySourceId[source.id];
                // A dimension that is not a join key reaches the compile
                // only when every other source repeats its values; the leg
                // groups by it, so it is a column of every merged row.
                const valueColumns = [
                    ...getUnaccountedDimensions(
                        { id: source.id, metricQuery: resolvedMetricQuery },
                        mergeQuery.joinKey,
                    ),
                    ...resolvedMetricQuery.metrics,
                    ...resolvedMetricQuery.tableCalculations.map(
                        (calculation) => calculation.name,
                    ),
                ];
                const originBySourceColumn = Object.fromEntries(
                    valueColumns.map((column) => [column, { fieldId: column }]),
                );

                // A result source is already materialized: it contributes
                // columns and rows, never SQL
                if (isMergeResultSource(source)) {
                    return {
                        id: source.id,
                        sql: null,
                        metricQuery: null,
                        valueColumns,
                        missingParameters: [],
                        parameterReferences: [],
                        usedParametersValues: {},
                        originBySourceColumn,
                    };
                }

                // A live source leg runs on its integration as its own
                // query, and the join reads its rows in DuckDB like a stored
                // result; it has no SQL. It gets the refusals it would get alone.
                const explore = exploreBySourceId[source.id];
                if (
                    args.sourcesRunAsNodes &&
                    explore?.type === ExploreType.API_SOURCE
                ) {
                    const { integration } = assertLiveQuery(
                        explore,
                        resolvedMetricQuery,
                        {
                            dateZoomGranularity:
                                args.dateZoomBySourceId?.[source.id]
                                    ?.granularity,
                        },
                    );
                    // A leg cut short at the integration's cap would join
                    // as if its missing rows did not exist
                    const {
                        label,
                        query: { limits },
                    } = getLiveIntegration(integration);
                    if (resolvedMetricQuery.limit > limits.maxRows) {
                        throw new ParameterError(
                            `Merge source "${source.id}" asks for ${resolvedMetricQuery.limit.toLocaleString(
                                'en-US',
                            )} rows, but one ${label} query returns at most ${limits.maxRows.toLocaleString(
                                'en-US',
                            )}. Lower its limit or narrow it with a filter.`,
                        );
                    }
                    return {
                        id: source.id,
                        sql: null,
                        metricQuery: resolvedMetricQuery,
                        valueColumns,
                        missingParameters: [],
                        parameterReferences: [],
                        usedParametersValues: {},
                        originBySourceColumn,
                    };
                }

                // Each metric source compiles exactly as it would on its own,
                // so a merged query inherits the same access rules, required
                // filters and parameter handling as the query it was built
                // from. This is the statement the leg runs: whole, at the
                // source row cap, unsorted.
                const compiled = await this.compileQuery({
                    authority,
                    account,
                    projectUuid,
                    exploreName: resolvedMetricQuery.exploreName,
                    dateZoom: args.dateZoomBySourceId?.[source.id],
                    body: {
                        ...resolvedMetricQuery,
                        sorts: [],
                        limit: sourceRowCap,
                        parameters,
                    },
                    userAttributeOverrides,
                    intrinsicUserAttributeOverrides,
                    usePreAggregateCache: false,
                });
                // The single-query path refuses to run with an unvalued
                // parameter; the compile-for-embedding path only warns.
                // Carry the gap so the merge refuses the same way instead
                // of shipping a literal placeholder to the warehouse.
                // A compiled metric query aliases every output column by field
                // id, so the field ids are the column names — value columns
                // need no special case for custom dimensions or metrics.
                return {
                    id: source.id,
                    sql: compiled.query,
                    metricQuery: resolvedMetricQuery,
                    valueColumns,
                    missingParameters: Array.from(
                        compiled.missingParameterReferences,
                    ),
                    parameterReferences: Array.from(
                        compiled.parameterReferences,
                    ),
                    usedParametersValues: compiled.usedParameters,
                    originBySourceColumn,
                };
            }),
        );

        const parameterErrors: MergeQueryError[] = sources.flatMap((source) =>
            source.missingParameters.length === 0
                ? []
                : [
                      {
                          kind: MergeQueryErrorKind.MISSING_PARAMETERS,
                          sourceId: source.id,
                          fieldIds: source.missingParameters,
                          message: `Query "${source.id}" is missing values for: ${source.missingParameters.join(
                              ', ',
                          )}. Supply them with the merge, or set parameter defaults.`,
                      },
                  ],
        );
        const parameterReferences = Array.from(
            new Set(sources.flatMap((source) => source.parameterReferences)),
        );
        const usedParametersValues = Object.assign(
            {},
            ...sources.map((source) => source.usedParametersValues),
        );
        const legs: MergeCompiledLeg[] = sources.map((source) => ({
            sourceId: source.id,
            sql: source.sql,
            metricQuery: source.metricQuery,
        }));
        if (parameterErrors.length > 0) {
            return {
                sql: null,
                coreSql: null,
                typedColumns: null,
                terminalWrapper: null,
                sorts: [],
                columns: null,
                fields: [],
                itemsMap: {},
                fieldOrigins: {},
                parameterReferences,
                usedParametersValues,
                fieldIdByColumn: {},
                legs: [],
                requiresCompose: false,
                errors: parameterErrors,
            };
        }

        // The join, in the compose engine's dialect over the legs' results.
        // Clamped like any other query: the merged statement is the one
        // that actually returns rows, so the instance row cap applies to it
        // rather than to the queries it was assembled from.
        const { builder: mergeQueryBuilder } = createComposeMergeQueryBuilder({
            sources: sources.map((source) => ({
                id: source.id,
                valueColumns: source.valueColumns,
            })),
            joinKey: mergeQuery.joinKey,
            joinType: mergeQuery.joinType,
            tableCalculations: mergeQuery.tableCalculations,
            fieldTypes,
            limit: Math.min(mergeQuery.limit, sourceRowCap),
        });

        // Resolve calculation references against the columns the merge
        // actually produces. A pre-pivoted source replaces one metric column
        // with one per value, so this is the only place the real names exist.
        const columns = mergeQueryBuilder.getColumns();
        const availableReferences = [
            ...columns.joinKeyColumns,
            ...Object.entries(columns.valueColumnBySourceColumn).flatMap(
                ([sourceId, bySourceColumn]) =>
                    Object.keys(bySourceColumn).map(
                        (sourceColumn) => `${sourceId}.${sourceColumn}`,
                    ),
            ),
        ];
        const availableFormulaReferences = [
            ...columns.joinKeyColumns.map((column) =>
                getItemId({ table: MERGE_TABLE_NAME, name: column }),
            ),
            ...Object.entries(columns.valueColumnBySourceColumn).flatMap(
                ([sourceId, bySourceColumn]) =>
                    Object.keys(bySourceColumn).map((sourceColumn) =>
                        getItemId({ table: sourceId, name: sourceColumn }),
                    ),
            ),
        ];
        const referenceErrors = mergeQuery.tableCalculations.flatMap(
            (calculation) => {
                let references: string[];
                try {
                    references = calculation.formula
                        ? extractColumnRefs(parseFormula(calculation.formula))
                        : [
                              ...calculation.sql.matchAll(
                                  mergeCalculationReferencePattern,
                              ),
                          ].map((match) => match[1]);
                } catch (error) {
                    return [
                        {
                            kind: MergeQueryErrorKind.UNRESOLVED_CALCULATION_REFERENCE,
                            sourceId: null,
                            fieldIds: [],
                            message: `Calculation "${calculation.name}" has an invalid formula: ${getErrorMessage(
                                error,
                            )}`,
                        },
                    ];
                }
                const available = calculation.formula
                    ? availableFormulaReferences
                    : availableReferences;
                const unresolved = references.filter(
                    (reference) => !available.includes(reference),
                );
                return unresolved.length === 0
                    ? []
                    : [
                          {
                              kind: MergeQueryErrorKind.UNRESOLVED_CALCULATION_REFERENCE,
                              sourceId: null,
                              fieldIds: unresolved,
                              message: `Calculation "${calculation.name}" references ${unresolved.join(
                                  ', ',
                              )}. The merged result has: ${available.join(', ')}.`,
                          },
                      ];
            },
        );
        if (referenceErrors.length > 0) {
            return {
                sql: null,
                coreSql: null,
                typedColumns: null,
                terminalWrapper: null,
                sorts: [],
                columns: null,
                fields: [],
                itemsMap: {},
                fieldOrigins: {},
                parameterReferences,
                usedParametersValues,
                fieldIdByColumn: {},
                legs: [],
                requiresCompose: false,
                errors: referenceErrors,
            };
        }

        // Describe every merged column well enough to be selected, sorted and
        // formatted. Labels come from the field each column originated in;
        // a widened column also carries the value it holds, since one metric
        // becomes several columns and the name alone cannot say which is which.
        const metricQueryBySourceId = resolvedMetricQueryBySourceId;

        // Custom dimensions and additional metrics are defined on the query
        // rather than the explore, so a lookup that only walks the explore
        // mis-types every one of them as a string dimension.
        const mergedLabel = (
            origin: Field | AdditionalMetric | CustomDimension | undefined,
        ): string | undefined => {
            if (!origin) return undefined;
            return isCustomDimension(origin) ? origin.name : origin.label;
        };

        const findField = (
            sourceId: string,
            fieldId: string,
        ): Field | AdditionalMetric | CustomDimension | undefined => {
            const item = itemMapBySourceId[sourceId]?.[fieldId];
            return item && (isField(item) || isCustomDimension(item))
                ? item
                : undefined;
        };

        const joinKeyFields: MergeQueryField[] = mergeQuery.joinKey.map(
            (part) => {
                const [sourceId, fieldId] =
                    Object.entries(part.fieldIdBySourceId)[0] ?? [];
                const field =
                    sourceId && fieldId
                        ? findField(sourceId, fieldId)
                        : undefined;
                return {
                    column: part.name,
                    label: mergedLabel(field) ?? part.name,
                    kind: 'dimension' as const,
                    type: field
                        ? convertItemTypeToDimensionType(field)
                        : DimensionType.STRING,
                    sourceId: null,
                    sourceFieldId: null,
                };
            },
        );

        const originBySourceId = Object.fromEntries(
            sources.map((source) => [source.id, source.originBySourceColumn]),
        );

        const valueFields: MergeQueryField[] = Object.entries(
            columns.valueColumnBySourceColumn,
        ).flatMap(([sourceId, bySourceColumn]) =>
            Object.entries(bySourceColumn).map(
                ([sourceColumn, mergedColumn]) => {
                    const origin = originBySourceId[sourceId]?.[sourceColumn];
                    const field = origin
                        ? findField(sourceId, origin.fieldId)
                        : undefined;
                    return {
                        column: mergedColumn,
                        label:
                            mergedLabel(field) ??
                            origin?.fieldId ??
                            sourceColumn,
                        kind: (field && isMetric(field)
                            ? 'metric'
                            : 'dimension') as 'dimension' | 'metric',
                        type: field
                            ? convertItemTypeToDimensionType(field)
                            : DimensionType.STRING,
                        sourceId,
                        sourceFieldId: origin?.fieldId ?? null,
                    };
                },
            ),
        );

        const calculationFields: MergeQueryField[] =
            mergeQuery.tableCalculations.map((calculation) => ({
                column: calculation.name,
                label: calculation.displayName,
                kind: 'metric' as const,
                type: 'number',
                sourceId: null,
                sourceFieldId: null,
            }));

        // Present every merged column as an ordinary field. Downstream code
        // looks fields up by `getItemId`, so the items map is keyed by it and
        // the warehouse alias is kept only as the way back to the column.
        const mergedItem = (itemArgs: {
            table: string;
            tableLabel: string;
            name: string;
            label: string;
            origin: Field | AdditionalMetric | CustomDimension | undefined;
            /** Used when there is no origin field to read a type from. */
            fallback:
                | { fieldType: FieldType.METRIC; type: MetricType }
                | { fieldType: FieldType.DIMENSION; type: DimensionType };
        }): ItemsMap[string] => {
            const { table, tableLabel, name, label, origin, fallback } =
                itemArgs;
            const field =
                origin && !isCustomDimension(origin) ? origin : undefined;
            const shared = {
                name,
                label,
                table,
                tableLabel,
                // The column already exists in a compiled statement, so
                // nothing has to compile it again. This is a display
                // identity, not a query fragment.
                sql: '',
                hidden: false,
                description: field?.description,
                format: field?.format,
                compact: field?.compact,
                round: field?.round,
                urls: field && isField(field) ? field.urls : undefined,
            };
            if (origin && (isMetric(origin) || isAdditionalMetric(origin))) {
                return {
                    ...shared,
                    fieldType: FieldType.METRIC,
                    type: origin.type,
                    formatOptions: origin.formatOptions,
                };
            }
            if (origin && isDimension(origin)) {
                return {
                    ...shared,
                    fieldType: FieldType.DIMENSION,
                    type: origin.type,
                };
            }
            return { ...shared, ...fallback };
        };

        const joinKeyEntries: MergeItemEntry[] = mergeQuery.joinKey.map(
            (part) => {
                const [sourceId, fieldId] =
                    Object.entries(part.fieldIdBySourceId)[0] ?? [];
                const origin =
                    sourceId && fieldId
                        ? findField(sourceId, fieldId)
                        : undefined;
                return {
                    column: part.name,
                    // The key's own name is stable for the life of the key, so
                    // renaming it for display never rewrites the field id a
                    // saved chart config refers to.
                    item: mergedItem({
                        table: MERGE_TABLE_NAME,
                        tableLabel: 'Merged',
                        name: part.name,
                        label: mergedLabel(origin) ?? part.name,
                        origin,
                        fallback: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                        },
                    }),
                    origin: {
                        kind: 'joinKey',
                        fieldIdBySourceId: part.fieldIdBySourceId,
                    },
                };
            },
        );

        const tableLabelBySourceId = getMergeSourceTableLabels({
            sources: mergeQuery.sources.map((source) => ({
                id: source.id,
                exploreLabel:
                    exploreBySourceId[source.id]?.label ??
                    resolvedMetricQueryBySourceId[source.id].exploreName,
            })),
            sourceTitleById: args.sourceTitleById ?? null,
        });
        const valueEntries: MergeItemEntry[] = valueFields.flatMap((field) => {
            const { sourceId, sourceFieldId } = field;
            if (!sourceId || !sourceFieldId) return [];
            const origin = findField(sourceId, sourceFieldId);
            return [
                {
                    column: field.column,
                    item: mergedItem({
                        // Attributed to the query it came from, so two sources
                        // of the same explore cannot collide.
                        table: sourceId,
                        tableLabel: tableLabelBySourceId[sourceId],
                        // The origin field id, not its bare name: within one
                        // query two joined tables can both expose a `status`.
                        name: sourceFieldId,
                        label: field.label,
                        origin,
                        fallback: {
                            fieldType: FieldType.DIMENSION,
                            type: DimensionType.STRING,
                        },
                    }),
                    origin: {
                        kind: 'source',
                        sourceId,
                        sourceFieldId,
                    },
                },
            ];
        });

        const calculationEntries: MergeItemEntry[] =
            mergeQuery.tableCalculations.map((calculation) => ({
                column: calculation.name,
                item: {
                    ...mergedItem({
                        table: MERGE_TABLE_NAME,
                        tableLabel: 'Merged',
                        name: calculation.name,
                        label: calculation.displayName,
                        origin: undefined,
                        fallback: {
                            fieldType: FieldType.METRIC,
                            type: MetricType.NUMBER,
                        },
                    }),
                    formatOptions: calculation.format,
                },
                origin: { kind: 'tableCalculation' },
            }));

        const mergeEntries = [
            ...joinKeyEntries,
            ...valueEntries,
            ...calculationEntries,
        ];
        const { itemsMap, fieldOrigins, fieldIdByColumn } =
            buildMergeItems(mergeEntries);

        // The output contract's typed field list: every core column with an
        // accurate value type, in the order the statement returns them. A
        // column whose type cannot be resolved is refused — a guessed
        // "string" poisons filters, formatting and re-aggregation over
        // everything built on the merged result.
        const findSourceTableCalculation = (sourceId: string, name: string) =>
            metricQueryBySourceId[sourceId]?.tableCalculations.find(
                (calculation) => calculation.name === name,
            );
        const typeErrors: MergeQueryError[] = [];
        const typedColumns: MergeTypedColumn[] = mergeEntries.map((entry) => {
            const reference = fieldIdByColumn[entry.column];
            const resolvedType = (): DimensionType | null => {
                switch (entry.origin.kind) {
                    case 'joinKey': {
                        const part = mergeQuery.joinKey.find(
                            (candidate) => candidate.name === entry.column,
                        );
                        const meta = Object.entries(
                            part?.fieldIdBySourceId ?? {},
                        )
                            .map(
                                ([sourceId, fieldId]) =>
                                    fieldTypes[sourceId]?.[fieldId],
                            )
                            .find((candidate) => candidate !== undefined);
                        return meta?.type ?? null;
                    }
                    case 'source': {
                        const { sourceId, sourceFieldId } = entry.origin;
                        const origin =
                            findField(sourceId, sourceFieldId) ??
                            findSourceTableCalculation(sourceId, sourceFieldId);
                        return origin
                            ? convertItemTypeToDimensionType(origin)
                            : null;
                    }
                    case 'tableCalculation':
                        // Declared, not guessed: a merge calculation is
                        // arithmetic over the merged row.
                        return DimensionType.NUMBER;
                    default:
                        return assertUnreachable(
                            entry.origin,
                            'Unknown merge field origin',
                        );
                }
            };
            const type = resolvedType();
            if (type === null) {
                typeErrors.push({
                    kind: MergeQueryErrorKind.UNRESOLVED_COLUMN_TYPE,
                    sourceId:
                        entry.origin.kind === 'source'
                            ? entry.origin.sourceId
                            : null,
                    fieldIds:
                        entry.origin.kind === 'source'
                            ? [entry.origin.sourceFieldId]
                            : [reference],
                    message: `The type of "${reference}" cannot be resolved from the field it came from, so the merged column cannot be described.`,
                });
            }
            return {
                reference,
                type: type ?? DimensionType.STRING,
                origin: entry.origin,
            };
        });
        if (typeErrors.length > 0) {
            return {
                sql: null,
                coreSql: null,
                typedColumns: null,
                terminalWrapper: null,
                sorts: [],
                columns: null,
                fields: [],
                itemsMap: {},
                fieldOrigins: {},
                parameterReferences,
                usedParametersValues,
                fieldIdByColumn: {},
                legs: [],
                requiresCompose: false,
                errors: typeErrors,
            };
        }

        const columnByFieldId = Object.fromEntries(
            Object.entries(fieldIdByColumn).map(([column, fieldId]) => [
                fieldId,
                column,
            ]),
        );
        // Null placement is stated per sort so the compose engine keeps the
        // rows the project warehouse would keep under a limit. A merge over
        // result sources alone has no explore to read the warehouse from.
        const sorts = placeMergeSortNulls(
            resolveMergeSorts(mergeQuery.sorts, Object.values(fieldIdByColumn)),
            resolvedSources.find((source) => source.explore !== null)?.explore
                ?.targetDatabase ?? SupportedDbtAdapter.DUCKDB,
        );
        const mergeSorts = sorts.map(({ fieldId, descending, nullsFirst }) => ({
            column: columnByFieldId[fieldId],
            descending,
            nullsFirst: nullsFirst ?? false,
        }));
        // Named by field id, so results are keyed by the same ids the
        // items map is keyed by and every lookup downstream resolves
        const coreSql = mergeQueryBuilder.toCoreSql(
            fieldIdByColumn,
            mergeSorts,
        );
        const terminalWrapper = mergeQueryBuilder.buildTerminalWrapper(
            fieldIdByColumn,
            mergeSorts,
        );

        return {
            sql: applyMergeTerminalWrapper(coreSql, terminalWrapper),
            legs,
            coreSql,
            typedColumns,
            terminalWrapper,
            sorts,
            columns,
            // The guard column is not data and is deliberately absent from
            // fields: callers act on it, they do not display it.
            fields: [...joinKeyFields, ...valueFields, ...calculationFields],
            itemsMap,
            fieldOrigins,
            parameterReferences,
            usedParametersValues,
            fieldIdByColumn,
            requiresCompose: false,
            errors: [],
        };
    }

    async validateFormula(args: {
        account: Account;
        projectUuid: string;
        exploreName: string;
        formula: string;
        metricQuery: MetricQuery;
        tableCalculationName: string | null;
    }): Promise<ApiFormulaValidationResults> {
        const {
            account,
            projectUuid,
            exploreName,
            formula,
            metricQuery,
            tableCalculationName,
        } = args;

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        // Refuses an explore the account cannot access.
        await this.getExplore(account, projectUuid, exploreName);

        const sqlBuilderSettings = await this.getWarehouseSqlBuilderSettings(
            projectUuid,
            { kind: 'explore', exploreName },
        );

        const warehouseSqlBuilder = warehouseSqlBuilderFromType(
            sqlBuilderSettings.type,
            sqlBuilderSettings.startOfWeek,
        );

        try {
            const compiled = compileFormulaTableCalculation({
                formula,
                editedName: tableCalculationName,
                metricQuery,
                warehouseSqlBuilder,
            });
            return { valid: true, compiledSql: compiled.compiledSql };
        } catch (e) {
            return {
                valid: false,
                error: e instanceof Error ? e.message : String(e),
            };
        }
    }

    async checkPreAggregateMatch(args: {
        account: Account;
        projectUuid: string;
        exploreName: string;
        metricQuery: MetricQuery;
        usePreAggregateCache: boolean;
    }): Promise<PreAggregateCheckResult> {
        const { account, projectUuid, exploreName, metricQuery } = args;

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (!isPreAggregatesEnabled(this.lightdashConfig)) {
            throw new ForbiddenError('Pre-aggregates are not enabled');
        }

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const sourceExplore = await this.getExplore(
            account,
            projectUuid,
            exploreName,
        );

        const matchResult = preAggregateUtils.findMatch(
            metricQuery,
            sourceExplore,
        );

        const isUserBypass = args.usePreAggregateCache === false;
        if (isUserBypass || !matchResult.hit) {
            const miss =
                isUserBypass && matchResult.hit
                    ? ({
                          reason: PreAggregateMissReason.USER_BYPASS,
                          preAggregateName: matchResult.preAggregateName,
                      } satisfies PreAggregateMatchMiss)
                    : matchResult.miss;

            if (!miss) {
                throw new UnexpectedServerError(
                    'Pre-aggregate miss metadata is missing',
                );
            }

            return {
                hit: false,
                reason: miss,
            };
        }

        const preAggExploreName = getPreAggregateExploreName(
            sourceExplore.name,
            matchResult.preAggregateName,
        );
        try {
            await this.getExplore(account, projectUuid, preAggExploreName);

            // External pre-aggregates serve from their external table; no materialization required
            const matchedDefinition = sourceExplore.preAggregates?.find(
                (def) => def.name === matchResult.preAggregateName,
            );
            if (matchedDefinition?.table === undefined) {
                const activeMaterialization =
                    await this.preAggregateModel.getActiveMaterialization(
                        projectUuid,
                        preAggExploreName,
                    );

                if (!activeMaterialization) {
                    return {
                        hit: false,
                        reason: {
                            reason: PreAggregateMissReason.NO_ACTIVE_MATERIALIZATION,
                        },
                    };
                }
            }

            return {
                hit: true,
                preAggregateName: matchResult.preAggregateName,
                preAggregateExploreName: preAggExploreName,
            };
        } catch (error) {
            this.logger.error(
                `Failed to resolve pre-aggregate explore "${preAggExploreName}", falling back to source explore`,
                {
                    projectUuid,
                    sourceExploreName: sourceExplore.name,
                    preAggregateName: matchResult.preAggregateName,
                    preAggExploreName,
                    error: getErrorMessage(error),
                },
            );
            Sentry.captureException(error, {
                tags: {
                    projectUuid,
                    sourceExploreName: sourceExplore.name,
                    preAggregateName: matchResult.preAggregateName,
                },
                extra: { preAggExploreName },
            });
            return {
                hit: false,
                reason: {
                    reason: PreAggregateMissReason.EXPLORE_RESOLUTION_ERROR,
                },
            };
        }
    }

    /** @deprecated Only used by the deprecated runUnderlyingDataQuery endpoint; use AsyncQueryService.executeAsyncUnderlyingDataQuery instead. */
    async runUnderlyingDataQuery(
        account: Account,
        metricQuery: MetricQuery,
        projectUuid: string,
        exploreName: string,
        csvLimit: number | null | undefined,
        context: QueryExecutionContext = QueryExecutionContext.VIEW_UNDERLYING_DATA,
    ): Promise<ApiQueryResults> {
        assertIsAccountWithOrg(account);
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('UnderlyingData', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            explore_name: exploreName,
            query_context: context,
        });

        return this.runQueryAndFormatRows({
            account,
            metricQuery,
            projectUuid,
            exploreName,
            csvLimit,
            context,
            queryTags,
            chartUuid: undefined,
        });
    }

    async runViewChartQuery({
        account,
        chartUuid,
        versionUuid,
        invalidateCache,
        context = QueryExecutionContext.CHART,
    }: {
        account: Account;
        chartUuid: string;
        versionUuid?: string;
        invalidateCache?: boolean;
        context?: QueryExecutionContext;
    }): Promise<ApiQueryResults> {
        assertIsAccountWithOrg(account);

        const savedChart = await this.savedChartModel.get(
            chartUuid,
            versionUuid,
        );
        const { organizationUuid, projectUuid } = savedChart;

        const [spaceCtx, explore] = await Promise.all([
            this.spacePermissionService.resolveAccess(account.user.id, {
                type: 'chart',
                chartUuid: savedChart.uuid,
                dashboardUuid: savedChart.dashboardUuid,
                spaceUuid: savedChart.spaceUuid,
            }),
            this.getExplore(
                account,
                projectUuid,
                savedChart.tableName,
                organizationUuid,
            ),
        ]);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    organizationUuid: spaceCtx.organizationUuid,
                    projectUuid: spaceCtx.projectUuid,
                    inheritsFromOrgOrProject: spaceCtx.inheritsFromOrgOrProject,
                    access: spaceCtx.access,
                    metadata: {
                        savedChartUuid: chartUuid,
                        savedChartName: savedChart.name,
                    },
                }),
            ) ||
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { chartUuid, versionUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const { metricQuery } = savedChart;

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            chart_uuid: chartUuid,
            explore_name: savedChart.tableName,
            query_context: context,
        });

        const { cacheMetadata, rows, fields } =
            await this.runQueryAndFormatRows({
                account,
                metricQuery,
                projectUuid,
                exploreName: savedChart.tableName,
                csvLimit: undefined,
                context,
                queryTags,
                invalidateCache,
                explore,
                chartUuid,
                storedChartSql: true,
            });

        return {
            metricQuery,
            cacheMetadata,
            rows,
            fields,
        };
    }

    /** @deprecated Only used by the deprecated chart-and-results endpoint; use AsyncQueryService.executeAsyncDashboardChartQuery instead. */
    async getChartAndResults({
        account,
        chartUuid,
        dashboardFilters,
        invalidateCache,
        dashboardSorts,
        dateZoom,
        dashboardUuid,
        autoRefresh,
        context = QueryExecutionContext.DASHBOARD,
    }: {
        account: Account;
        chartUuid: string;
        dashboardUuid: string;
        dashboardFilters: DashboardFilters;
        invalidateCache?: boolean;
        dashboardSorts: SortField[];
        dateZoom?: DateZoom;
        autoRefresh?: boolean;
        context?: QueryExecutionContext;
    }): Promise<ApiChartAndResults> {
        assertIsAccountWithOrg(account);

        const savedChart = await this.savedChartModel.get(chartUuid);
        const { organizationUuid, projectUuid } = savedChart;

        const [spaceCtx, explore] = await Promise.all([
            this.spacePermissionService.resolveAccess(account.user.id, {
                type: 'chart',
                chartUuid: savedChart.uuid,
                dashboardUuid: savedChart.dashboardUuid,
                spaceUuid: savedChart.spaceUuid,
            }),
            this.getExplore(
                account,
                projectUuid,
                savedChart.tableName,
                organizationUuid,
            ),
        ]);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    organizationUuid: spaceCtx.organizationUuid,
                    projectUuid: spaceCtx.projectUuid,
                    inheritsFromOrgOrProject: spaceCtx.inheritsFromOrgOrProject,
                    access: spaceCtx.access,
                    metadata: {
                        savedChartUuid: chartUuid,
                        savedChartName: savedChart.name,
                        dashboardUuid,
                    },
                }),
            ) ||
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { chartUuid, dashboardUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.analyticsModel.addChartViewEvent(
            savedChart.uuid,
            account.user.id,
            dashboardUuid ? { source: 'dashboard', dashboardUuid } : undefined,
        );

        const appliedDashboardFilters = getDashboardFiltersForExplore(
            explore,
            dashboardFilters,
            savedChart.metricQuery.customDimensions,
        );

        const metricQueryWithDashboardOverrides: MetricQuery = {
            ...addDashboardFiltersToMetricQuery(
                savedChart.metricQuery,
                appliedDashboardFilters,
                explore,
            ),
            sorts:
                dashboardSorts && dashboardSorts.length > 0
                    ? dashboardSorts
                    : savedChart.metricQuery.sorts,
        };

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            chart_uuid: chartUuid,
            dashboard_uuid: dashboardUuid,
            explore_name: explore.name,
            query_context: context,
        });

        const exploreDimensions = getDimensions(explore);

        const { cacheMetadata, rows, fields } =
            await this.runQueryAndFormatRows({
                account,
                metricQuery: metricQueryWithDashboardOverrides,
                projectUuid,
                exploreName: savedChart.tableName,
                csvLimit: undefined,
                context: autoRefresh
                    ? QueryExecutionContext.AUTOREFRESHED_DASHBOARD
                    : context,
                queryTags,
                invalidateCache,
                explore,
                dateZoom,
                chartUuid,
            });

        const metricQueryDimensions = [
            ...metricQueryWithDashboardOverrides.dimensions,
            ...(metricQueryWithDashboardOverrides.customDimensions ?? []),
        ];

        const xAxisField = isCartesianChartConfig(savedChart.chartConfig.config)
            ? savedChart.chartConfig.config.layout.xField
            : undefined;

        const hasADateDimension = xAxisField
            ? exploreDimensions.find(
                  (c) => getItemId(c) === xAxisField && isDateItem(c),
              )
            : exploreDimensions.find(
                  (c) =>
                      metricQueryDimensions.includes(getItemId(c)) &&
                      isDateItem(c),
              );

        if (hasADateDimension) {
            metricQueryWithDashboardOverrides.metadata = {
                hasADateDimension: {
                    name: hasADateDimension.name,
                    label: hasADateDimension.label,
                    table: hasADateDimension.table,
                },
            };
        }

        return {
            chart: {
                ...savedChart,
                inheritsFromOrgOrProject: spaceCtx.inheritsFromOrgOrProject,
                access: spaceCtx.access,
            },
            explore,
            metricQuery: metricQueryWithDashboardOverrides,
            cacheMetadata,
            rows,
            appliedDashboardFilters,
            fields,
        };
    }

    async runExploreQuery(
        account: Account,
        metricQuery: MetricQuery,
        projectUuid: string,
        exploreName: string,
        csvLimit: number | null | undefined,
        dateZoom?: DateZoom,
        context: QueryExecutionContext = QueryExecutionContext.EXPLORE,
    ): Promise<ApiQueryResults> {
        assertIsAccountWithOrg(account);

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            explore_name: exploreName,
            query_context: context,
        });

        const explore = await this.getExplore(
            account,
            projectUuid,
            exploreName,
            organizationUuid,
        );

        return this.runQueryAndFormatRows({
            account,
            metricQuery,
            projectUuid,
            exploreName,
            explore,
            csvLimit,
            context: QueryExecutionContext.EXPLORE,
            queryTags,
            dateZoom,
            chartUuid: undefined,
            invalidateCache: true, // Do not cache results for explore queries
        });
    }

    private async runQueryAndFormatRows({
        account,
        metricQuery,
        projectUuid,
        exploreName,
        csvLimit,
        context,
        queryTags,
        invalidateCache,
        explore: validExplore,
        dateZoom,
        chartUuid,
        storedChartSql = false,
    }: {
        account: Account;
        metricQuery: MetricQuery;
        projectUuid: string;
        exploreName: string;
        csvLimit: number | null | undefined;
        context: QueryExecutionContext;
        queryTags: RunQueryTags;
        invalidateCache?: boolean;
        explore?: Explore;
        dateZoom?: DateZoom;
        chartUuid: string | undefined;
        storedChartSql?: boolean;
    }): Promise<ApiQueryResults> {
        return wrapSentryTransaction(
            'ProjectService.runQueryAndFormatRows',
            {},
            async (span) => {
                const explore =
                    validExplore ??
                    (await this.getExplore(account, projectUuid, exploreName));

                const {
                    rows,
                    cacheMetadata,
                    fields,
                    displayTimezone,
                    warehouseType,
                } = await this.runMetricQuery({
                    account,
                    metricQuery,
                    projectUuid,
                    exploreName,
                    csvLimit,
                    context,
                    queryTags,
                    invalidateCache,
                    explore,
                    dateZoom,
                    chartUuid,
                    storedChartSql,
                });
                span.setAttribute('rows', rows.length);

                this.logger.info(
                    `Query returned ${rows.length} rows and ${
                        Object.keys(rows?.[0] || {}).length
                    } columns with querytags ${JSON.stringify(queryTags)}`,
                );
                span.setAttribute('warehouse', warehouseType);

                // If there are more than 500 rows, we need to format them in a background job
                const formattedRows = await wrapSentryTransaction<ResultRow[]>(
                    'ProjectService.runQueryAndFormatRows.formatRows',
                    {
                        rows: rows.length,
                        warehouse: warehouseType,
                    },
                    async (formatRowsSpan) => {
                        const useWorker = rows.length > 500;
                        this.logger.info(`Formatting ${rows.length} rows`);
                        const { result } = await measureTime(
                            async () => {
                                formatRowsSpan.setAttribute(
                                    'useWorker',
                                    useWorker,
                                );

                                return useWorker
                                    ? runWorkerThread<ResultRow[]>(
                                          new Worker(
                                              './dist/services/ProjectService/formatRows.js',
                                              {
                                                  workerData: {
                                                      rows,
                                                      itemMap: fields,
                                                      timezone: displayTimezone,
                                                  },
                                              },
                                          ),
                                      )
                                    : formatRows(
                                          rows,
                                          fields,
                                          undefined,
                                          undefined,
                                          displayTimezone,
                                      );
                            },
                            'formatRows',
                            this.logger,
                            {
                                useWorker,
                            },
                        );

                        return result;
                    },
                );

                this.logger.info(
                    `Formatted rows returned ${formattedRows.length} rows and ${
                        Object.keys(formattedRows?.[0] || {}).length
                    } columns`,
                );
                return {
                    rows: formattedRows,
                    metricQuery,
                    cacheMetadata,
                    fields,
                };
            },
        );
    }

    async getResultsFromCacheOrWarehouse({
        projectUuid,
        userUuid,
        user,
        context,
        warehouseClient,
        query,
        metricQuery,
        resolvedTimezone,
        queryTags,
        invalidateCache,
        bypassResultsCache = false,
        resultProducer = null,
    }: {
        projectUuid: string;
        userUuid: string | null;
        resolvedTimezone: string;
        user: Pick<
            LightdashUser,
            'userUuid' | 'organizationUuid' | 'organizationName'
        >;
        context: QueryExecutionContext;
        warehouseClient: WarehouseClient;
        query: AnyType;
        metricQuery: MetricQuery;
        queryTags: Omit<RunQueryTags, 'query_context'>; // We already have context in the context parameter
        invalidateCache?: boolean;
        bypassResultsCache?: boolean;
        resultProducer?: QueryResultProducer | null;
    }): Promise<{
        rows: Record<string, AnyType>[];
        cacheMetadata: CacheMetadata;
    }> {
        return wrapSentryTransaction(
            'ProjectService.getResultsFromCacheOrWarehouse',
            {},
            async (span) => {
                // Key on the resolved timezone (not the raw setting) so the
                // cache reflects project/user fallbacks and invalidates when the
                // project timezone changes.
                const { enabled: identityEnabled } =
                    await this.featureFlagModel.get({
                        user,
                        featureFlagId: FeatureFlags.AgentIdentity,
                    });
                const bypassCache =
                    bypassResultsCache ||
                    (identityEnabled &&
                        (!user.organizationUuid ||
                            resultProducer === null ||
                            resultProducer.agentIdentity !== null));
                const resultsCacheState =
                    await this.projectModel.getResultsCacheState(projectUuid);
                const resultsCacheEnabled = resultsCacheState.enabled;
                const cacheGeneration = resultsCacheEnabled
                    ? resultsCacheState.cacheGeneration
                    : 0;
                const hashParts = [
                    projectUuid,
                    userUuid,
                    query,
                    resolvedTimezone,
                    ...(cacheGeneration > 0 ? [`gen:${cacheGeneration}`] : []),
                ];
                const queryHash = buildCacheHash(
                    hashParts,
                    identityEnabled && resultProducer && user.organizationUuid
                        ? {
                              organizationUuid: user.organizationUuid,
                              producer: resultProducer,
                          }
                        : null,
                );

                span.setAttribute('queryHash', queryHash);
                span.setAttribute('cacheHit', false);

                if (resultsCacheEnabled && !bypassCache && !invalidateCache) {
                    const cacheEntryMetadata = await this.s3CacheClient
                        .getResultsMetadata(queryHash)
                        .catch((e) => undefined); // ignore since error is tracked in fileStorageClient
                    const isCacheEntryFresh = async () => {
                        if (!cacheEntryMetadata?.LastModified) return false;
                        return (
                            Date.now() -
                                cacheEntryMetadata.LastModified.getTime() <
                            resultsCacheState.ttlSeconds * 1000
                        );
                    };

                    if (await isCacheEntryFresh()) {
                        this.logger.debug(
                            `Getting data from cache, key: ${queryHash}`,
                        );
                        const { result: cacheEntry } = await measureTime(
                            () => this.s3CacheClient.getResults(queryHash),
                            'getResultsFromCache',
                            this.logger,
                        );
                        const stringResults =
                            await cacheEntry.Body?.transformToString();
                        if (stringResults) {
                            try {
                                const cached = JSON.parse(stringResults);
                                if (
                                    !identityEnabled ||
                                    (resultProducer &&
                                        cached.resultProducer &&
                                        cached.resultProducer.agentIdentity ===
                                            null &&
                                        isSameResultProducer(
                                            cached.resultProducer,
                                            resultProducer,
                                        ))
                                ) {
                                    span.setAttribute('cacheHit', true);
                                    return {
                                        rows: (identityEnabled
                                            ? cached.payload
                                            : cached
                                        ).rows,
                                        cacheMetadata: {
                                            cacheHit: true,
                                            cacheUpdatedTime:
                                                cacheEntryMetadata?.LastModified,
                                        },
                                    };
                                }
                            } catch (e) {
                                this.logger.error(
                                    'Error parsing cache results:',
                                    e,
                                );
                            }
                        }
                    }
                }

                this.logger.debug(
                    `Run query against warehouse warehouse with timezone ${metricQuery.timezone}`,
                );

                const warehouseResults = await wrapSentryTransaction(
                    'runWarehouseQuery',
                    {
                        query,
                        queryTags: JSON.stringify(queryTags),
                        context,
                        metricQuery: JSON.stringify(metricQuery),
                        type: warehouseClient.credentials.type,
                    },
                    async () => {
                        try {
                            const { result } = await measureTime(
                                () =>
                                    warehouseClient.runQuery(
                                        query,
                                        queryTags,
                                        // metricQuery.timezone,
                                    ),
                                'runWarehouseQuery',
                                this.logger,
                                context,
                            );

                            return result;
                        } catch (e) {
                            this.logger.warn(
                                `Error running "${
                                    warehouseClient.credentials.type
                                }" warehouse query:
                                "${query}"
                                with query tags:
                                ${JSON.stringify(queryTags)}`,
                            );
                            throw e;
                        }
                    },
                );

                if (resultsCacheEnabled && !bypassCache) {
                    this.logger.debug(
                        `Writing data to cache with key ${queryHash}`,
                    );
                    const buffer = Buffer.from(
                        JSON.stringify(
                            identityEnabled
                                ? { resultProducer, payload: warehouseResults }
                                : warehouseResults,
                        ),
                    );
                    // fire and forget
                    this.s3CacheClient
                        .uploadResults(queryHash, buffer, queryTags)
                        .catch((e) => undefined); // ignore since error is tracked in fileStorageClient
                }

                return {
                    rows: warehouseResults.rows,
                    cacheMetadata: { cacheHit: false },
                };
            },
        );
    }

    async runMetricQuery({
        account,
        metricQuery,
        projectUuid,
        exploreName,
        csvLimit,
        context,
        queryTags,
        invalidateCache,
        explore: loadedExplore,
        dateZoom,
        chartUuid,
        parameters,
        userAttributeOverrides,
        storedChartSql = false,
    }: {
        account: Account;
        metricQuery: MetricQuery;
        projectUuid: string;
        exploreName: string;
        csvLimit: number | null | undefined;
        context: QueryExecutionContext;
        queryTags: Omit<RunQueryTags, 'query_context'>; // We already have context in the context parameter
        invalidateCache?: boolean;
        explore?: Explore;
        dateZoom?: DateZoom;
        chartUuid: string | undefined; // for analytics
        // A saved chart version the caller may view runs its stored SQL, as saved chart runs do
        storedChartSql?: boolean;
        parameters?: ParametersValuesMap;
        userAttributeOverrides?: UserAttributeValueMap; // EXPERIMENTAL: used to override user attributes for MCP
    }): Promise<{
        rows: Record<string, AnyType>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        displayTimezone: string | undefined;
        warehouseType: WarehouseTypes;
    }> {
        return wrapSentryTransaction(
            'ProjectService.runMetricQuery',
            {},
            async (span) => {
                try {
                    assertIsAccountWithOrg(account);

                    const { organizationUuid } =
                        await this.projectModel.getSummary(projectUuid);

                    const auditedAbility = this.createAuditedAbility(account);
                    if (
                        account.isJwtUser() ||
                        auditedAbility.cannot(
                            'view',
                            subject('Project', {
                                organizationUuid,
                                projectUuid,
                                metadata: { chartUuid, exploreName },
                            }),
                        )
                    ) {
                        throw new ForbiddenError();
                    }

                    if (storedChartSql) {
                        await this.assertAgentCustomSqlAuthorizedForQuery({
                            account,
                            projectUuid,
                            exploreName,
                            metricQuery,
                        });
                    } else {
                        await this.assertCustomSqlAuthorizedForQuery({
                            account,
                            projectUuid,
                            organizationUuid,
                            exploreName,
                            metricQuery,
                        });
                    }

                    const { maxLimit, csvCellsLimit } =
                        await resolveOrganizationExportLimits(
                            this.organizationSettingsModel,
                            this.lightdashConfig.query,
                            organizationUuid,
                        );

                    const metricQueryWithLimit = applyMetricQueryLimit(
                        metricQuery,
                        csvLimit,
                        csvCellsLimit,
                        maxLimit,
                    );

                    const explore =
                        loadedExplore ??
                        (await this.getExplore(
                            account,
                            projectUuid,
                            exploreName,
                        ));
                    assertWarehouseExplore(explore);
                    auditMetricQueryAttributeAccess({
                        account,
                        projectUuid,
                        explore,
                        metricQuery: metricQueryWithLimit,
                    });

                    return await this.warehouseClientFactory.withWarehouseClient(
                        {
                            kind: 'binding',
                            projectUuid,
                            binding: { kind: 'explore', exploreName },
                            overrides: {
                                snowflakeVirtualWarehouse: explore.warehouse,
                                databricksCompute: explore.databricksCompute,
                            },
                        },
                        connectionContextFromAccount(account, {
                            organizationUuid,
                            queryContext: context,
                        }),
                        async ({
                            aiPlan,
                            warehouseClient,
                            warehouseCredentials,
                            warehouseConnectionUuid,
                            connectionRoute,
                        }) => {
                            const { userAttributes, intrinsicUserAttributes } =
                                await this.getUserAttributes({
                                    account,
                                });

                            const mergedUserAttributes = userAttributeOverrides
                                ? {
                                      ...userAttributes,
                                      ...userAttributeOverrides,
                                  }
                                : userAttributes;

                            const availableParameterDefinitions =
                                await this.getAvailableParameters(
                                    projectUuid,
                                    explore,
                                );

                            const projectTimezone =
                                await this.getQueryTimezoneForProject(
                                    projectUuid,
                                );
                            const timezone = resolveQueryTimezone({
                                sessionTimezone: null,
                                metricQuery: metricQueryWithLimit,
                                projectTimezone,
                                userTimezone: getAccountUserTimezone(account),
                            });
                            const useTimezoneAwareDateTrunc =
                                await this.isTimezoneSupportEnabled({
                                    userUuid: account.user.id,
                                    organizationUuid:
                                        account.organization.organizationUuid,
                                });

                            const fullQuery = new QueryComposer(
                                { metricQuery: metricQueryWithLimit },
                                {
                                    explore,
                                    warehouseSqlBuilder: warehouseClient,
                                    intrinsicUserAttributes,
                                    userAttributes: mergedUserAttributes,
                                    timezone,
                                    dateZoom,
                                    parameters,
                                    availableParameterDefinitions,
                                    pivotDimensions:
                                        metricQueryWithLimit.pivotDimensions,
                                    useTimezoneAwareDateTrunc,
                                    columnTimezone: getColumnTimezone(
                                        warehouseClient.credentials,
                                    ),
                                    convertTimestampsToUtc:
                                        isTimestampConversionEnabled(
                                            warehouseClient.credentials,
                                        ),
                                    dataTimezone:
                                        warehouseClient.credentials
                                            .dataTimezone,
                                },
                            ).compile();

                            const { query } = fullQuery;

                            const resolvedMetricOverrides =
                                getMetricOverridesWithPopInheritance(
                                    metricQuery,
                                );

                            const fieldsWithOverrides: ItemsMap =
                                Object.fromEntries(
                                    Object.entries(fullQuery.fields).map(
                                        ([key, value]) => {
                                            // Check for metric or dimension overrides. PoP
                                            // metric overrides are inherited from their base
                                            // metric by the shared util above.
                                            const override =
                                                resolvedMetricOverrides[key] ||
                                                metricQuery
                                                    .dimensionOverrides?.[key];
                                            const formatOptions =
                                                override?.formatOptions;
                                            if (formatOptions) {
                                                return [
                                                    key,
                                                    {
                                                        ...value,
                                                        ...getFieldFormatOverrideProps(
                                                            formatOptions,
                                                        ),
                                                    },
                                                ];
                                            }
                                            return [key, value];
                                        },
                                    ),
                                );

                            await this.trackFirstQuery(account);

                            this.analytics.trackAccount(account, {
                                event: 'query.executed',
                                properties: {
                                    inheritedFromProjectUuid:
                                        aiPlan?.identity ===
                                        'ai_service_account'
                                            ? aiPlan.inheritedFromProjectUuid
                                            : null,
                                    ...this.getQueryConnectionAnalyticsProperties(
                                        {
                                            warehouseConnectionUuid,
                                            warehouseType:
                                                warehouseCredentials.type,
                                            connectionRoute,
                                        },
                                    ),
                                    organizationId: organizationUuid,
                                    projectId: projectUuid,
                                    context,
                                    onboardingFlow: 'new',
                                    ...ProjectService.getMetricQueryExecutionProperties(
                                        {
                                            metricQuery: metricQueryWithLimit,
                                            queryTags,
                                            chartUuid,
                                            dateZoom,
                                            explore,
                                            parameters,
                                        },
                                    ),
                                },
                            });
                            this.logger.debug(
                                `Fetch query results from cache or warehouse`,
                            );
                            span.setAttribute('generatedSql', query);

                            span.setAttribute(
                                'lightdash.projectUuid',
                                projectUuid,
                            );
                            span.setAttribute(
                                'warehouse.type',
                                warehouseClient.credentials.type,
                            );
                            const userUuid = getCacheUserUuid(
                                warehouseCredentials,
                                account.user.id,
                            );
                            const { rows, cacheMetadata } =
                                await this.getResultsFromCacheOrWarehouse({
                                    projectUuid,
                                    userUuid,
                                    user: {
                                        userUuid: account.user.id,
                                        organizationUuid:
                                            account.organization
                                                .organizationUuid,
                                        organizationName:
                                            account.organization.name,
                                    },
                                    context,
                                    warehouseClient,
                                    metricQuery: metricQueryWithLimit,
                                    resolvedTimezone: timezone,
                                    query,
                                    queryTags,
                                    invalidateCache,
                                    resultProducer:
                                        WarehouseClientFactory.getResultProducer(
                                            {
                                                warehouseCredentials,
                                                warehouseConnectionUuid,
                                                aiPlan: aiPlan ?? null,
                                            },
                                            account.user.id,
                                            buildQueryAgentIdentity(
                                                account,
                                                context,
                                                null,
                                            ),
                                            getResultEntitlementFingerprint(
                                                {
                                                    userAttributes:
                                                        mergedUserAttributes,
                                                    intrinsicUserAttributes,
                                                },
                                                explore,
                                                metricQueryWithLimit,
                                            ),
                                            account.authentication.type,
                                        ),
                                    bypassResultsCache:
                                        aiPlan?.identity ===
                                        'ai_service_account',
                                });
                            return {
                                rows,
                                cacheMetadata,
                                fields: fieldsWithOverrides,
                                displayTimezone: useTimezoneAwareDateTrunc
                                    ? timezone
                                    : undefined,
                                warehouseType: warehouseClient.credentials.type,
                            };
                        },
                    );
                } catch (e) {
                    span.setStatus({
                        code: 2, // ERROR
                        message: getErrorMessage(e),
                    });
                    throw e;
                }
            },
        );
    }

    async runAgentMarkerProbe(
        account: Account,
        projectUuid: string,
        warehouseConnectionUuid: string | null,
        sql: string,
    ): Promise<Record<string, unknown>[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Project', { organizationUuid, projectUuid }),
            )
        )
            throw new ForbiddenError();
        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid },
            },
            connectionContextFromAccount(account, {
                organizationUuid,
                queryContext: QueryExecutionContext.AI,
                aiAccess: 'diagnostic',
            }),
            async ({ warehouseClient, aiPlan }) => {
                const { rows } = await warehouseClient.runQuery(
                    sql,
                    withAgentMarkerTag({
                        ...aiPlan?.audit.queryTags,
                        query_context: QueryExecutionContext.AI,
                        user_uuid: account.user.id,
                        organization_uuid: organizationUuid,
                    }),
                );
                return rows;
            },
        );
    }

    async runSqlQuery(
        user: SessionUser,
        projectUuid: string,
        sql: string,
        binding: ConnectionBinding,
    ): Promise<ApiSqlQueryResults> {
        const { organizationUuid, provisioningSource } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (provisioningSource === 'analytics') {
            throw new ForbiddenError(
                'SQL Runner is unavailable for managed analytics projects',
            );
        }

        return this.warehouseClientFactory.withWarehouseClient(
            { kind: 'binding', projectUuid, binding },
            connectionContextFromUser(
                { userUuid: user.userUuid, isRegisteredUser: true },
                { organizationUuid, queryContext: null },
            ),
            async ({
                aiPlan,
                warehouseClient,
                warehouseCredentials,
                warehouseConnectionUuid,
                connectionRoute,
            }) => {
                const connectionAnalytics =
                    this.getQueryConnectionAnalyticsProperties({
                        warehouseConnectionUuid,
                        warehouseType: warehouseCredentials.type,
                        connectionRoute,
                    });
                this.analytics.track({
                    userId: user.userUuid,
                    event: 'query.executed',
                    properties: {
                        inheritedFromProjectUuid:
                            aiPlan?.identity === 'ai_service_account'
                                ? aiPlan.inheritedFromProjectUuid
                                : null,
                        ...connectionAnalytics,
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        context: QueryExecutionContext.SQL_RUNNER,
                        usingStreaming: false,
                        onboardingFlow: 'new',
                    },
                });

                this.logger.debug(`Run query against warehouse`);
                const queryTags: RunQueryTags = withAgentMarkerTag({
                    organization_uuid: organizationUuid,
                    user_uuid: user.userUuid,
                    query_context: QueryExecutionContext.SQL_RUNNER,
                });

                const { maxLimit } = await resolveOrganizationExportLimits(
                    this.organizationSettingsModel,
                    this.lightdashConfig.query,
                    organizationUuid,
                );

                // enforce limit for current SQL queries as it may crash server. We are working on a new SQL runner that supports streaming
                const cteWithLimit = applyLimitToSqlQuery({
                    sqlQuery: sql,
                    limit: maxLimit,
                    adapterType: warehouseClient.getAdapterType(),
                });

                const results = await warehouseClient.runQuery(
                    cteWithLimit,
                    queryTags,
                );
                return results;
            },
        );
    }

    // TODO: consider removing this method in milestone #212
    // TODO: getWarehouseCredentials could be moved to a client WarehouseClientManager. However, this client shouldn't be using a model. We know that the warehouse client method shouldn't be in a model, but instead it should be its own client.
    async streamSqlQueryIntoFile({
        userUuid,
        projectUuid,
        sql,
        limit,
        sqlChartUuid,
        context,
        authMethod = null,
    }: SqlRunnerPayload): Promise<{
        fileUrl: string;
        columns: VizColumn[];
    }> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid: null },
            },
            connectionContextFromUser(
                { userUuid, isRegisteredUser: true },
                { organizationUuid, queryContext: context },
            ),
            async ({
                aiPlan,
                warehouseClient,
                warehouseCredentials,
                warehouseConnectionUuid,
                connectionRoute,
            }) => {
                const connectionAnalytics =
                    this.getQueryConnectionAnalyticsProperties({
                        warehouseConnectionUuid,
                        warehouseType: warehouseCredentials.type,
                        connectionRoute,
                    });
                this.analytics.track({
                    userId: userUuid,
                    event: 'query.executed',
                    properties: {
                        inheritedFromProjectUuid:
                            aiPlan?.identity === 'ai_service_account'
                                ? aiPlan.inheritedFromProjectUuid
                                : null,
                        ...connectionAnalytics,
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        context,
                        sqlChartId: sqlChartUuid,
                        usingStreaming: true,
                        onboardingFlow: 'new',
                    },
                });

                const query = applyLimitToSqlQuery({
                    sqlQuery: sql,
                    limit,
                    adapterType: warehouseClient.getAdapterType(),
                });

                this.logger.debug(`Stream query against warehouse`);
                const queryTags: RunQueryTags = withAgentMarkerTag({
                    organization_uuid: organizationUuid,
                    user_uuid: userUuid,
                    query_context: context,
                });

                const columns: VizColumn[] = [];

                const { enabled: identityEnabled } =
                    await this.featureFlagModel.get({
                        user: { userUuid, organizationUuid },
                        featureFlagId: FeatureFlags.AgentIdentity,
                    });
                const resultEntitlementFingerprint = identityEnabled
                    ? getResultEntitlementFingerprint(
                          await this.getUserAttributes({
                              user: await this.userModel.findSessionUserAndOrgByUuid(
                                  userUuid,
                                  organizationUuid,
                              ),
                          }),
                      )
                    : null;
                const fileUrl = await this.downloadFileModel.streamFunction(
                    this.fileStorageClient,
                    projectUuid,
                    identityEnabled
                        ? {
                              version: 1,
                              userUuid,
                              organizationUuid,
                              projectUuid,
                              resultProducer:
                                  WarehouseClientFactory.getResultProducer(
                                      {
                                          warehouseCredentials,
                                          warehouseConnectionUuid,
                                          aiPlan: aiPlan ?? null,
                                      },
                                      userUuid,
                                      null,
                                      resultEntitlementFingerprint,
                                      authMethod,
                                  ),
                          }
                        : null,
                )(
                    `${this.lightdashConfig.siteUrl}/api/v1/projects/${projectUuid}/sqlRunner/results`,
                    async (writer) => {
                        await warehouseClient.streamQuery(
                            query,
                            async ({ rows, fields }) => {
                                if (!columns.length) {
                                    // Get column types from first row of results
                                    columns.push(
                                        ...Object.keys(fields).map(
                                            (fieldName) => ({
                                                reference: fieldName,
                                                type: fields[fieldName].type,
                                            }),
                                        ),
                                    );
                                }

                                rows.forEach(writer);
                            },
                            {
                                tags: queryTags,
                            },
                        );
                    },
                );

                return { fileUrl, columns };
            },
        );
    }

    async pivotQueryWorkerTask({
        userUuid,
        projectUuid,
        sql,
        limit,
        sqlChartUuid,
        context,
        indexColumn,
        valuesColumns,
        groupByColumns,
        sortBy,
        authMethod = null,
    }: SqlRunnerPivotQueryPayload): Promise<
        Omit<PivotChartData, 'results' | 'columns'>
    > {
        const indexColumns = normalizeIndexColumns(indexColumn);
        if (indexColumns.length === 0) {
            throw new ParameterError('Index column is required');
        }
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: sqlChartUuid
                    ? { kind: 'sqlChart', savedSqlUuid: sqlChartUuid }
                    : { kind: 'connection', warehouseConnectionUuid: null },
            },
            connectionContextFromUser(
                { userUuid, isRegisteredUser: true },
                { organizationUuid, queryContext: context },
            ),
            async ({
                aiPlan,
                warehouseClient,
                warehouseCredentials,
                warehouseConnectionUuid,
                connectionRoute,
            }) => {
                this.analytics.track({
                    userId: userUuid,
                    event: 'query.executed',
                    properties: {
                        inheritedFromProjectUuid:
                            aiPlan?.identity === 'ai_service_account'
                                ? aiPlan.inheritedFromProjectUuid
                                : null,
                        ...this.getQueryConnectionAnalyticsProperties({
                            warehouseConnectionUuid,
                            warehouseType: warehouseCredentials.type,
                            connectionRoute,
                        }),
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        context,
                        sqlChartId: sqlChartUuid,
                        usingStreaming: true,
                        onboardingFlow: 'new',
                    },
                });

                // Apply limit and pivot to the SQL query
                const pivotQueryBuilder = new PivotQueryBuilder(
                    sql,
                    {
                        indexColumn: indexColumns,
                        valuesColumns,
                        groupByColumns,
                        sortBy,
                    },
                    warehouseClient,
                    limit,
                );

                const pivotedSql = pivotQueryBuilder.toSql({
                    columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
                });

                this.logger.debug(`Stream query against warehouse`);
                const queryTags: RunQueryTags = withAgentMarkerTag({
                    organization_uuid: organizationUuid,
                    user_uuid: userUuid,
                    query_context: context,
                });

                const columns: VizColumn[] = [];
                let currentRowIndex = 0;
                let currentTransformedRow: ResultRow | undefined;
                const valuesColumnData = new Map<string, PivotValuesColumn>();

                let columnCount: undefined | number;

                const { enabled: identityEnabled } =
                    await this.featureFlagModel.get({
                        user: { userUuid, organizationUuid },
                        featureFlagId: FeatureFlags.AgentIdentity,
                    });
                const resultEntitlementFingerprint = identityEnabled
                    ? getResultEntitlementFingerprint(
                          await this.getUserAttributes({
                              user: await this.userModel.findSessionUserAndOrgByUuid(
                                  userUuid,
                                  organizationUuid,
                              ),
                          }),
                      )
                    : null;
                const fileUrl = await this.downloadFileModel.streamFunction(
                    this.fileStorageClient,
                    projectUuid,
                    identityEnabled
                        ? {
                              version: 1,
                              userUuid,
                              organizationUuid,
                              projectUuid,
                              resultProducer:
                                  WarehouseClientFactory.getResultProducer(
                                      {
                                          warehouseCredentials,
                                          warehouseConnectionUuid,
                                          aiPlan: aiPlan ?? null,
                                      },
                                      userUuid,
                                      null,
                                      resultEntitlementFingerprint,
                                      authMethod,
                                  ),
                          }
                        : null,
                )(
                    `${this.lightdashConfig.siteUrl}/api/v1/projects/${projectUuid}/sqlRunner/results`,
                    async (writer) => {
                        try {
                            await warehouseClient.streamQuery(
                                pivotedSql,
                                async ({ rows, fields }) => {
                                    if ('total_columns' in rows[0]) {
                                        columnCount = rows[0].total_columns;
                                    }
                                    if (
                                        !groupByColumns ||
                                        groupByColumns.length === 0
                                    ) {
                                        rows.forEach(writer);
                                        return;
                                    }

                                    // columns appears unused
                                    if (!columns.length) {
                                        // Get column types from first row of results
                                        columns.push(
                                            ...Object.keys(fields).map(
                                                (fieldName) => ({
                                                    reference: fieldName,
                                                    type: fields[fieldName]
                                                        .type,
                                                }),
                                            ),
                                        );
                                    }

                                    rows.forEach((row) => {
                                        // Write rows to file in order of row_index. This is so that we can pivot the data later
                                        if (currentRowIndex !== row.row_index) {
                                            if (currentTransformedRow) {
                                                writer(currentTransformedRow);
                                            }

                                            currentTransformedRow =
                                                indexColumns.reduce<ResultRow>(
                                                    (acc, indexCol) => {
                                                        acc[
                                                            indexCol.reference
                                                        ] =
                                                            row[
                                                                indexCol.reference
                                                            ];
                                                        return acc;
                                                    },
                                                    {},
                                                );

                                            currentRowIndex = row.row_index;
                                        }
                                        // Suffix the value column with the group by columns to avoid collisions.
                                        // E.g. if we have a row with the value 1 and the group by columns are ['a', 'b'],
                                        // then the value column will be 'value_1_a_b'
                                        const valueSuffix = groupByColumns
                                            ?.map((col) => row[col.reference])
                                            .join('_');
                                        valuesColumns.forEach((col) => {
                                            const valueColumnReference = `${col.reference}_${col.aggregation}_${valueSuffix}`;
                                            valuesColumnData.set(
                                                valueColumnReference,
                                                {
                                                    referenceField:
                                                        col.reference, // The original y field name
                                                    pivotColumnName:
                                                        valueColumnReference, // The pivoted y field name and agg eg amount_avg_false
                                                    aggregation:
                                                        col.aggregation,
                                                    pivotValues:
                                                        groupByColumns?.map(
                                                            (c) => ({
                                                                referenceField:
                                                                    c.reference,
                                                                value: row[
                                                                    c.reference
                                                                ],
                                                            }),
                                                        ),
                                                },
                                            );
                                            currentTransformedRow =
                                                currentTransformedRow ?? {};
                                            currentTransformedRow[
                                                valueColumnReference
                                            ] =
                                                row[
                                                    `${col.reference}_${col.aggregation}`
                                                ];
                                        });
                                    });
                                },
                                {
                                    tags: queryTags,
                                },
                            );
                        } catch (error) {
                            this.logger.error(
                                `Error running pivot query: ${error}\nSQL: ${pivotedSql}`,
                            );
                            throw error;
                        }
                        // Write the last row
                        if (currentTransformedRow) {
                            writer(currentTransformedRow);
                        }
                    },
                );

                const processedColumns =
                    groupByColumns && groupByColumns.length > 0
                        ? Array.from(valuesColumnData.values())
                        : valuesColumns.map((col) => ({
                              referenceField: col.reference,
                              pivotColumnName: `${col.reference}_${col.aggregation}`,
                              aggregation: col.aggregation,
                              pivotValues: [],
                          }));

                return {
                    queryUuid: undefined,
                    fileUrl,
                    valuesColumns: processedColumns,
                    indexColumn: indexColumns,
                    columnCount: Number(columnCount) || undefined,
                };
            },
        );
    }

    /** @deprecated Only used by the deprecated SQL runner results endpoint; use AsyncQueryService.getAsyncQueryResults instead. */
    async getFileStream(
        user: SessionUser,
        projectUuid: string,
        fileId: string,
        authenticatedAccount: RegisteredAccount | null = null,
    ): Promise<Readable> {
        const project = await this.projectModel.getSummary(projectUuid);
        await this.assertAnalyticsProjectAccess(user, project);
        const { organizationUuid } = project;
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { fileId },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const downloadFile =
            await this.downloadFileModel.getDownloadFile(fileId);
        if (downloadFile.projectUuid !== projectUuid) {
            throw new NotFoundError('Cannot find file');
        }
        const { enabled: identityEnabled } = await this.featureFlagModel.get({
            user: { userUuid: user.userUuid, organizationUuid },
            featureFlagId: FeatureFlags.AgentIdentity,
        });
        if (identityEnabled) {
            const provenance = await this.downloadFileModel.getProvenance(
                downloadFile,
                this.fileStorageClient,
            );
            if (!provenance) {
                throw new ForbiddenError(
                    'These results are not compatible with your current access. Run the query again.',
                );
            }
            if (
                provenance.organizationUuid !== organizationUuid ||
                provenance.projectUuid !== projectUuid
            ) {
                throw new ForbiddenError();
            }
            let currentUser = await this.userModel.findSessionUserAndOrgByUuid(
                user.userUuid,
                organizationUuid,
            );
            if (user.serviceAccount) {
                const serviceAccount =
                    await this.userModel.findServiceAccountByUserUuid(
                        user.userUuid,
                    );
                if (
                    !serviceAccount ||
                    serviceAccount.uuid !== user.serviceAccount.uuid ||
                    serviceAccount.organizationUuid !== organizationUuid ||
                    (serviceAccount.expiresAt &&
                        serviceAccount.expiresAt <= new Date())
                )
                    throw new ForbiddenError();
                currentUser = { ...currentUser, serviceAccount };
            }
            await this.assertAnalyticsProjectAccess(currentUser, project);
            if (
                this.createAuditedAbility(currentUser).cannot(
                    'view',
                    subject('Project', { organizationUuid, projectUuid }),
                )
            ) {
                throw new ForbiddenError();
            }
            const refreshedAccount = currentUser.serviceAccount
                ? fromServiceAccount(currentUser, '')
                : fromSession(currentUser);
            const account: Account = authenticatedAccount
                ? {
                      ...authenticatedAccount,
                      user: {
                          ...authenticatedAccount.user,
                          email: currentUser.email,
                          ability: refreshedAccount.user.ability,
                          abilityRules: refreshedAccount.user.abilityRules,
                      },
                  }
                : refreshedAccount;
            const reader = buildResultReader(account);
            const controls = await this.getUserAttributes({ account });
            const entitlementFingerprint =
                getResultEntitlementFingerprintForms(controls);
            if (
                !matchesResultEntitlementFingerprint(
                    provenance.resultProducer.entitlementFingerprint ?? null,
                    entitlementFingerprint,
                )
            )
                throw new ForbiddenError(
                    'These results are not compatible with your current access. Run the query again.',
                );
            if (
                this.lightdashConfig.ai.agentResultIdentityCheckEnabled !==
                false
            ) {
                const connection =
                    await this.warehouseClientFactory.resolveWarehouseCredentials(
                        {
                            kind: 'binding',
                            projectUuid,
                            binding: {
                                kind: 'connection',
                                warehouseConnectionUuid:
                                    provenance.resultProducer
                                        .warehouseConnectionUuid,
                            },
                        },
                        connectionContextFromAccount(account, {
                            organizationUuid,
                            queryContext:
                                reader.kind === 'agent'
                                    ? QueryExecutionContext.AI
                                    : null,
                            surface:
                                reader.kind === 'agent'
                                    ? connectionSurfaceFromAgentSurface(
                                          reader.claim.act.surface,
                                      )
                                    : undefined,
                            agentActor:
                                reader.kind === 'agent'
                                    ? {
                                          surface: reader.claim.act.surface,
                                          clientId: reader.claim.act.client_id,
                                      }
                                    : undefined,
                        }),
                    );
                const producer = WarehouseClientFactory.getResultProducer(
                    connection,
                    user.userUuid,
                    reader.kind === 'agent' ? reader.claim : null,
                    entitlementFingerprint.current,
                    account.authentication.type,
                );
                if (
                    !isSameResultProducerOwner(
                        provenance.resultProducer,
                        producer,
                    ) ||
                    !isSameResultReader(provenance.resultProducer, reader)
                )
                    throw new ForbiddenError(
                        'These results are not compatible with your current access. Run the query again.',
                    );
            }
        }
        switch (downloadFile.type) {
            case DownloadFileType.JSONL:
                return fs.createReadStream(downloadFile.path);
            case DownloadFileType.S3_JSONL:
                return (
                    await this.fileStorageClient.getFileStream(
                        downloadFile.path,
                    )
                ).stream;
            default:
                throw new ParameterError('File is not a valid JSONL file');
        }
    }

    // Note: can't be private method as it is used in EE
    async _getFieldValuesMetricQuery({
        account,
        projectUuid,
        table,
        initialFieldId,
        search,
        limit,
        filters,
        organizationUuid: organizationUuidArg,
        userAttributes,
        authorizeInitialExplore,
    }: {
        account: Account;
        projectUuid: string;
        table: string;
        initialFieldId: string;
        search: string;
        limit: unknown;
        filters: AndFilterGroup | undefined;
        organizationUuid?: string;
        userAttributes: UserAttributeValueMap;
        authorizeInitialExplore?: (explore: Explore) => void;
    }) {
        const { organizationUuid } = organizationUuidArg
            ? { organizationUuid: organizationUuidArg }
            : await this.projectModel.getSummary(projectUuid);
        const { maxLimit } = await resolveOrganizationExportLimits(
            this.organizationSettingsModel,
            this.lightdashConfig.query,
            organizationUuid,
        );
        return getFieldValuesMetricQuery({
            account,
            projectUuid,
            table,
            initialFieldId,
            search,
            limit,
            maxLimit,
            filters,
            exploreResolver: this.projectModel,
            userAttributes,
            authorizeInitialExplore,
        });
    }

    async searchFieldUniqueValues(
        account: Account,
        projectUuid: string,
        table: string,
        initialFieldId: string,
        search: string,
        limit: unknown,
        filters: AndFilterGroup | undefined,
        forceRefresh: boolean = false,
        parameters?: ParametersValuesMap,
        userAttributeOverrides?: UserAttributeValueMap, // EXPERIMENTAL: used to override user attributes for MCP
        context: QueryExecutionContext = QueryExecutionContext.FILTER_AUTOCOMPLETE,
        querySurface?: QuerySurface,
        intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null,
    ) {
        assertRegisteredAccount(account);
        const user = toSessionUser(account);
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const {
            userAttributes: mergedUserAttributes,
            intrinsicUserAttributes,
        } = applyUserAccessControlOverrides(
            await this.getUserAttributes({ user }),
            { userAttributeOverrides, intrinsicUserAttributeOverrides },
        );

        const { metricQuery, explore, field, labelFieldId, staticResults } =
            await this._getFieldValuesMetricQuery({
                account,
                projectUuid,
                table,
                initialFieldId,
                search,
                limit,
                filters,
                organizationUuid,
                userAttributes: mergedUserAttributes,
            });

        // The field's config turns warehouse fetching off: serve curated
        // values (empty when none) instead of running a distinct-value scan.
        if (staticResults) {
            this.analytics.track({
                event: 'field_value.search',
                userId: user.userUuid,
                properties: {
                    projectId: projectUuid,
                    fieldId: getItemId(field),
                    searchCharCount: search.length,
                    resultsCount: staticResults.length,
                    searchLimit: metricQuery.limit,
                },
            });
            return {
                search,
                results: staticResults.map(({ value }) => value),
                resultsWithLabels: staticResults.map(({ value, label }) => ({
                    value,
                    label: label ?? value,
                })),
                refreshedAt: new Date(),
                cached: false,
            };
        }
        // Live fields search through the async field-values query instead
        assertWarehouseExplore(explore);

        const [
            availableParameterDefinitions,
            combinedParameters,
            projectTimezone,
            useTimezoneAwareDateTrunc,
        ] = await Promise.all([
            this.getAvailableParameters(projectUuid, explore),
            this.combineParameters(projectUuid, explore, parameters),
            this.getQueryTimezoneForProject(projectUuid),
            this.isTimezoneSupportEnabled(user),
        ]);

        return this.warehouseClientFactory.withWarehouseClient(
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
                { userUuid: user.userUuid, isRegisteredUser: true },
                {
                    organizationUuid,
                    queryContext: context,
                    surface:
                        querySurface === undefined
                            ? undefined
                            : connectionSurfaceFromQuerySurface(
                                  querySurface,
                                  context,
                              ),
                },
            ),
            async ({
                warehouseClient,
                warehouseCredentials,
                warehouseConnectionUuid,
                aiPlan,
            }) => {
                const timezone = resolveQueryTimezone({
                    sessionTimezone: null,
                    metricQuery,
                    projectTimezone,
                    userTimezone: user.timezone,
                });

                const { query } = new QueryComposer(
                    { metricQuery },
                    {
                        explore,
                        warehouseSqlBuilder: warehouseClient,
                        intrinsicUserAttributes,
                        userAttributes: mergedUserAttributes,
                        timezone,
                        parameters: combinedParameters,
                        availableParameterDefinitions,
                        useTimezoneAwareDateTrunc,
                        columnTimezone: getColumnTimezone(
                            warehouseClient.credentials,
                        ),
                        convertTimestampsToUtc: isTimestampConversionEnabled(
                            warehouseClient.credentials,
                        ),
                    },
                ).compile();

                const { enabled: skipAiAccessCache } = isAiAccessQueryContext(
                    context,
                )
                    ? await this.featureFlagModel.get({
                          user: { userUuid: user.userUuid, organizationUuid },
                          featureFlagId: FeatureFlags.AiAccessSkipResultsCache,
                      })
                    : { enabled: false };
                const { enabled: identityEnabled } =
                    await this.featureFlagModel.get({
                        user: { userUuid: user.userUuid, organizationUuid },
                        featureFlagId: FeatureFlags.AgentIdentity,
                    });
                const resultProducer = WarehouseClientFactory.getResultProducer(
                    {
                        warehouseCredentials,
                        warehouseConnectionUuid,
                        aiPlan: aiPlan ?? null,
                    },
                    user.userUuid,
                    buildQueryAgentIdentity(
                        account,
                        context,
                        querySurface ?? null,
                    ),
                    getResultEntitlementFingerprint(
                        {
                            userAttributes: mergedUserAttributes,
                            intrinsicUserAttributes,
                        },
                        explore,
                        metricQuery,
                    ),
                    account.authentication.type,
                );
                const canUseCache =
                    !!user.userUuid &&
                    !skipAiAccessCache &&
                    (!identityEnabled ||
                        resultProducer.agentIdentity === null) &&
                    getAiExecutionCredentialUuid(aiPlan ?? null) === null;
                const cacheState = canUseCache
                    ? await this.projectModel.getResultsCacheState(projectUuid)
                    : null;
                // Autocomplete caching follows the project's results cache setting
                const autocompleteCache = cacheState?.enabled
                    ? cacheState
                    : null;
                const isUserCacheEnabled = autocompleteCache !== null;

                const userUuid = getCacheUserUuid(
                    warehouseCredentials,
                    user.userUuid,
                );

                const cacheGeneration = autocompleteCache?.cacheGeneration ?? 0;
                const hashParts = [
                    projectUuid,
                    userUuid,
                    'cache_autocomplete',
                    query,
                    timezone,
                    ...(cacheGeneration > 0 ? [`gen:${cacheGeneration}`] : []),
                ];
                const queryHash = buildCacheHash(
                    hashParts,
                    identityEnabled
                        ? { organizationUuid, producer: resultProducer }
                        : null,
                );

                if (!forceRefresh && autocompleteCache !== null) {
                    const stringResults = await this.s3CacheClient
                        .getIfFresh(queryHash, autocompleteCache.ttlSeconds)
                        .catch(() => undefined);
                    if (stringResults) {
                        try {
                            const cached = JSON.parse(stringResults);
                            if (!identityEnabled) return cached;
                            if (
                                cached.payload &&
                                cached.resultProducer &&
                                cached.resultProducer.agentIdentity === null &&
                                isSameResultProducer(
                                    cached.resultProducer,
                                    resultProducer,
                                )
                            ) {
                                return cached.payload;
                            }
                        } catch (e) {
                            this.logger.error(
                                'Error parsing autocomplete cache results:',
                                e,
                            );
                        }
                    }
                }

                const queryTags: RunQueryTags = withAgentMarkerTag({
                    organization_uuid: organizationUuid,
                    user_uuid: user.userUuid,
                    project_uuid: projectUuid,
                    explore_name: explore.name,
                    query_context: context,
                });

                const { rows } = await warehouseClient.runQuery(
                    query,
                    queryTags,
                );
                const valueFieldId = getItemId(field);
                const allResults: Set<string | number | boolean> = new Set();
                const resultsWithLabels: FilterAutocompleteValue[] = [];
                const seenLabeledValues = new Set<string>();
                for (const row of rows) {
                    const value = row[valueFieldId];
                    if (value !== null && value !== undefined) {
                        allResults.add(value);
                        if (labelFieldId) {
                            const valueKey = String(value);
                            if (!seenLabeledValues.has(valueKey)) {
                                seenLabeledValues.add(valueKey);
                                const rawLabel = row[labelFieldId];
                                resultsWithLabels.push({
                                    value: valueKey,
                                    label:
                                        rawLabel !== null &&
                                        rawLabel !== undefined
                                            ? String(rawLabel)
                                            : valueKey,
                                });
                            }
                        }
                    }
                }

                const resultsArray = Array.from(allResults);

                if (isUserCacheEnabled) {
                    const searchResults = {
                        search,
                        results: resultsArray,
                        ...(labelFieldId ? { resultsWithLabels } : {}),
                        refreshedAt: new Date(),
                        cached: true,
                    };
                    const buffer = Buffer.from(
                        JSON.stringify(
                            identityEnabled
                                ? { resultProducer, payload: searchResults }
                                : searchResults,
                        ),
                    );
                    this.s3CacheClient
                        .uploadResults(queryHash, buffer, queryTags)
                        .catch(() => undefined);
                }

                this.analytics.track({
                    event: 'field_value.search',
                    userId: user.userUuid,
                    properties: {
                        projectId: projectUuid,
                        fieldId: valueFieldId,
                        searchCharCount: search.length,
                        resultsCount: resultsArray.length,
                        searchLimit: metricQuery.limit,
                    },
                });

                return {
                    search,
                    results: resultsArray,
                    ...(labelFieldId ? { resultsWithLabels } : {}),
                    refreshedAt: new Date(),
                    cached: false,
                };
            },
        );
    }

    private async getProjectContextFromAdapter({
        adapter,
        user,
        organizationUuid,
    }: {
        adapter: ProjectAdapter;
        user: Pick<SessionUser, 'userUuid'> &
            Partial<Pick<SessionUser, 'organizationName'>>;
        organizationUuid: string;
    }): Promise<ProjectContextEntry[] | undefined> {
        const projectContextModel = await this.getProjectContextStore({
            user,
            organizationUuid,
        });
        if (!projectContextModel) {
            return undefined;
        }
        return adapter.getProjectContext();
    }

    // Context can only be stored when the EE model is wired and the org has
    // agent reviews on; both paths that write it share this gate.
    private async getProjectContextStore({
        user,
        organizationUuid,
    }: {
        user: Pick<SessionUser, 'userUuid'> &
            Partial<Pick<SessionUser, 'organizationName'>>;
        organizationUuid: string;
    }): Promise<NonNullable<ProjectService['projectContextModel']> | null> {
        if (!this.projectContextModel || !this.isProjectContextEnabled) {
            return null;
        }
        const enabled = await this.isProjectContextEnabled({
            user,
            organizationUuid,
        });
        return enabled ? this.projectContextModel : null;
    }

    private async replaceProjectContext(
        projectUuid: string,
        entries: ProjectContextEntry[] | undefined,
    ): Promise<void> {
        if (!this.projectContextModel || entries === undefined) {
            return;
        }
        await this.projectContextModel.replaceEntriesForProject(
            projectUuid,
            entries,
        );
    }

    private prepareProjectContextAfterNaming(
        projectUuid: string,
        adapter: ProjectAdapter,
        entries: ProjectContextEntry[] | undefined,
    ): WriteProjectContextAfterNaming | undefined {
        if (
            !(adapter instanceof DbtSourceSetProjectAdapter) ||
            !entries?.length
        )
            return undefined;
        return async (publishedExplores) => {
            if (agentExecutionContext.getStore()?.agentConnectionExecution)
                await this.assertAgentConnectionEffect(
                    projectUuid,
                    'compileProject',
                );
            await this.replaceProjectContext(
                projectUuid,
                await adapter.getProjectContext(publishedExplores),
            );
        };
    }

    private async isIndividualDbtSourceCompileEnabled(
        userUuid: string,
        organizationUuid: string,
    ): Promise<boolean> {
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.IndividualDbtSourceCompile,
            user: { userUuid, organizationUuid },
        });
        return enabled;
    }

    private async assertProjectCompilesWithFlagOff(
        projectUuid: string,
        dbtConnectionType: DbtProjectType,
    ) {
        const sources =
            await this.projectDbtSourcesModel.getAllSourcesWithBindings(
                projectUuid,
            );
        assertFlagOffCompileSupported({
            sources,
            firstSourceRemoved:
                dbtConnectionType === DbtProjectType.NONE &&
                sources.some(
                    ({ dbtConnection }) =>
                        dbtConnection !== null &&
                        dbtConnection.type !== DbtProjectType.NONE,
                ) &&
                (await this.projectModel.hasRemovedPrimaryDbtSource(
                    projectUuid,
                )),
        });
    }

    private async serverCompilesProject(
        project: Pick<
            Project,
            'projectUuid' | 'organizationUuid' | 'dbtConnection'
        >,
        userUuid: string,
        compileSourcesIndividually?: boolean,
    ): Promise<boolean> {
        return (
            (await loadModelSourceCompileState(
                {
                    featureFlagModel: this.featureFlagModel,
                    projectDbtSourcesModel: this.projectDbtSourcesModel,
                },
                {
                    projectUuid: project.projectUuid,
                    dbtConnectionType: project.dbtConnection.type,
                    userUuid,
                    organizationUuid: project.organizationUuid,
                    compileSourcesIndividually,
                },
            )) !== 'cli_only'
        );
    }

    private async previewCopiesUpstreamExplores(
        preview: Pick<
            Project,
            'projectUuid' | 'organizationUuid' | 'dbtConnection'
        >,
        upstreamProjectUuid: string,
        user: Pick<SessionUser, 'userUuid'>,
        compileSourcesIndividually: boolean,
    ): Promise<boolean> {
        const models = {
            featureFlagModel: this.featureFlagModel,
            projectDbtSourcesModel: this.projectDbtSourcesModel,
        };
        const previewState = await loadModelSourceCompileState(models, {
            projectUuid: preview.projectUuid,
            dbtConnectionType: preview.dbtConnection.type,
            userUuid: user.userUuid,
            organizationUuid: preview.organizationUuid,
            compileSourcesIndividually,
        });
        if (previewState !== 'model_sources')
            return previewState === 'cli_only';
        const upstream = await this.projectModel.get(upstreamProjectUuid);
        return upstream.dbtConnection.type !== DbtProjectType.NONE;
    }

    private async refreshTablesAndProjectConfig<T>(
        user: Pick<SessionUser, 'userUuid'>,
        projectUuid: string,
        requestMethod: RequestMethod,
        jobUuid: string | undefined,
        consumePrepared: (prepared: PreparedExploreStream) => Promise<T>,
    ): Promise<T> {
        const consume = agentExecutionContext.getStore()
            ?.agentConnectionExecution
            ? async (prepared: PreparedExploreStream) => {
                  const exploreStream =
                      await this.prepareConnectionExploreStream(
                          projectUuid,
                          prepared.exploreStream,
                      );
                  if (
                      agentExecutionContext.getStore()?.agentConnectionExecution
                  )
                      await this.assertAgentConnectionEffect(
                          projectUuid,
                          'compileProject',
                      );
                  return consumePrepared({ ...prepared, exploreStream });
              }
            : consumePrepared;
        // Checks that project exists
        const project = await this.projectModel.get(projectUuid);
        const compileSourcesIndividually =
            await this.isIndividualDbtSourceCompileEnabled(
                user.userUuid,
                project.organizationUuid,
            );

        // A preview of a CLI/NONE project has no dbt files to compile from.
        // Reuse the upstream project's already-compiled explores and config
        // so the preview mirrors the main project.
        if (
            project.upstreamProjectUuid &&
            (await this.previewCopiesUpstreamExplores(
                project,
                project.upstreamProjectUuid,
                user,
                compileSourcesIndividually,
            ))
        ) {
            if (!compileSourcesIndividually)
                assertFlagOffPreviewCopySupported(
                    await this.projectDbtSourcesModel.getAllSourcesWithBindings(
                        projectUuid,
                    ),
                );
            const { upstreamProjectUuid } = project;
            const multiUpstreamExplores = await this.getMultiUpstreamExplores(
                upstreamProjectUuid,
                projectUuid,
            );
            const [
                upstreamExplores,
                upstreamProject,
                upstreamParameters,
                upstreamTableGroups,
            ] = await Promise.all([
                this.projectModel.getAllExploresFromCache(upstreamProjectUuid),
                this.projectModel.get(upstreamProjectUuid),
                this.projectParametersModel.find(upstreamProjectUuid),
                this.projectModel.getTableGroups(upstreamProjectUuid),
            ]);
            const upstreamStream =
                multiUpstreamExplores?.exploreStream ??
                (async function* cachedUpstreamExplores() {
                    yield* Object.values(upstreamExplores);
                })();
            const exploreStream = compileSourcesIndividually
                ? remapPreviewExploreSources(
                      {
                          projectModel: this.projectModel,
                          projectDbtSourcesModel: this.projectDbtSourcesModel,
                      },
                      upstreamProjectUuid,
                      projectUuid,
                      upstreamStream,
                  )
                : upstreamStream;
            return consume({
                exploreStream,
                lightdashProjectConfig: {
                    spotlight: DEFAULT_SPOTLIGHT_CONFIG,
                    parameters: Object.fromEntries(
                        upstreamParameters.map(({ name, config }) => [
                            name,
                            config,
                        ]),
                    ),
                    table_groups: upstreamTableGroups,
                    defaults: upstreamProject.projectDefaults,
                },
                projectContext: undefined,
                multiConnection: multiUpstreamExplores,
            });
        }

        if (!compileSourcesIndividually)
            await this.assertProjectCompilesWithFlagOff(
                projectUuid,
                project.dbtConnection.type,
            );

        // Force refresh adapter (refetch git repos, check for changed credentials, etc.)
        // Might want to cache parts of this in future if slow
        // Adapters built only to read a source's manifest (git clones); destroyed in finally.
        const manifestFetchAdapters: ProjectAdapter[] = [];
        let primaryAdapter: ProjectAdapter | null = null;
        try {
            return await this.withCompileAdapter(
                projectUuid,
                user,
                async (buildResult) => {
                    primaryAdapter = buildResult.adapter;
                    let { adapter } = buildResult;
                    try {
                        let dbtSourceCount = 1;
                        let stagedMergedManifest: Buffer | undefined;
                        let connectionWarnings: string[] | undefined;
                        let failedDbtSourceUuids: string[] | undefined;
                        let skippedSources:
                            | CompileJobSkippedSource[]
                            | undefined;
                        let pendingNaming: PendingExploreNaming | undefined;
                        let compiledSources: CompiledSourceSet | undefined;
                        const trackingParams = {
                            projectUuid,
                            organizationUuid: project.organizationUuid,
                            userUuid: user.userUuid,
                            jobUuid,
                        };
                        let multiConnection: MultiConnectionCompilation | null =
                            null;
                        if (
                            (await this.projectModel.getConnectionRoute(
                                projectUuid,
                                {
                                    kind: 'original',
                                },
                            )) === 'multi'
                        ) {
                            multiConnection =
                                await this.compileMultiConnectionProject({
                                    compileSourcesIndividually,
                                    projectUuid,
                                    jobUuid,
                                    organizationUuid: project.organizationUuid,
                                    userUuid: user.userUuid,
                                    primary: buildResult,
                                    manifestFetchAdapters,
                                    trackingParams,
                                });
                            manifestFetchAdapters.push(adapter);
                            adapter = multiConnection.originalAdapter;
                            dbtSourceCount =
                                (
                                    await this.projectDbtSourcesModel.getSources(
                                        projectUuid,
                                    )
                                ).length + 1;
                        } else {
                            ({
                                adapter,
                                stagedMergedManifest,
                                connectionWarnings,
                                failedDbtSourceUuids,
                                skippedSources,
                                exploreNaming: pendingNaming,
                                compiledSources,
                            } = await this.resolveCompileAdapter({
                                compileSourcesIndividually,
                                projectUuid,
                                jobUuid,
                                organizationUuid: project.organizationUuid,
                                userUuid: user.userUuid,
                                primary: buildResult,
                                manifestFetchAdapters,
                                onDbtSourceCount: (count) => {
                                    dbtSourceCount = count;
                                },
                            }));
                        }
                        const packages = await adapter.getDbtPackages();
                        const { exploreStream, exploreNaming } = multiConnection
                            ? {
                                  exploreStream: multiConnection.exploreStream,
                                  exploreNaming: undefined,
                              }
                            : await ProjectService.prepareNamedExploreStream(
                                  adapter,
                                  trackingParams,
                                  pendingNaming,
                              );
                        await this.saveCompiledDbtManifestBestEffort(
                            projectUuid,
                            project.organizationUuid,
                            adapter,
                            ProjectService.isWholeCacheCompile({
                                multiConnection,
                                stagedMergedManifest,
                                exploreNaming,
                            })
                                ? (jobUuid ?? null)
                                : null,
                        );
                        const lightdashProjectConfig =
                            await ProjectService.getLightdashProjectConfigForSave(
                                adapter,
                                trackingParams,
                            );
                        const projectContext =
                            await this.getProjectContextFromAdapter({
                                adapter,
                                user,
                                organizationUuid: project.organizationUuid,
                            });
                        const onCompiled = (
                            summary: ExploreCompilationSummary,
                        ) => {
                            this.analytics.track({
                                event: 'project.compiled',
                                userId: user.userUuid,
                                properties: {
                                    requestMethod,
                                    projectId: projectUuid,
                                    projectName: project.name,
                                    projectType: project.dbtConnection.type,
                                    warehouseType:
                                        project.warehouseConnection?.type,
                                    ...summary.analytics,
                                    ...summary.sourceAnalytics,
                                    hasProjectContext:
                                        (projectContext?.length ?? 0) > 0,
                                    packagesCount: packages
                                        ? Object.keys(packages).length
                                        : undefined,
                                    dbtSourceCount,
                                },
                            });
                        };

                        return await consume({
                            exploreStream,
                            lightdashProjectConfig,
                            projectContext,
                            writeProjectContextAfterNaming:
                                this.prepareProjectContextAfterNaming(
                                    projectUuid,
                                    adapter,
                                    projectContext,
                                ),
                            stagedMergedManifest,
                            connectionWarnings,
                            failedDbtSourceUuids,
                            skippedSources,
                            compiledSources,
                            exploreNaming,
                            onCompiled,
                            multiConnection,
                        });
                    } catch (e) {
                        if (!(e instanceof LightdashError)) {
                            Sentry.captureException(e);
                        }
                        this.logger.error(
                            `Failed to compile all explores:${e instanceof Error ? e.stack : e}`,
                        );
                        const errorResponse =
                            e instanceof Error
                                ? errorHandler(e)
                                : new UnexpectedServerError(
                                      `Unknown error during refreshAllTables: ${typeof e}`,
                                  );
                        this.analytics.track({
                            event: 'project.error',
                            userId: user.userUuid,
                            properties: {
                                requestMethod,
                                projectId: projectUuid,
                                name: errorResponse.name,
                                statusCode: errorResponse.statusCode,
                                projectType: project.dbtConnection.type,
                                warehouseType:
                                    project.warehouseConnection?.type,
                            },
                        });
                        throw errorResponse;
                    } finally {
                        if (adapter !== buildResult.adapter)
                            await adapter.destroy();
                    }
                },
                manifestFetchAdapters,
                { compileSourcesIndividually },
            );
        } catch (e) {
            if (compileSourcesIndividually && isNoDbtConnectionError(e)) {
                throw new ParameterError(NO_MODEL_SOURCES_MESSAGE);
            }
            throw e;
        } finally {
            // Clean up the per-source git clones used only to read manifests.
            await Promise.all(
                manifestFetchAdapters
                    .filter(
                        (manifestAdapter) => manifestAdapter !== primaryAdapter,
                    )
                    .map((manifestAdapter) =>
                        manifestAdapter.destroy().catch((destroyError) => {
                            this.logger.warn(
                                'Failed to destroy a dbt source adapter after manifest merge',
                                { error: destroyError },
                            );
                        }),
                    ),
            );
        }
    }

    async getJobStatus(jobUuid: string, user: SessionUser): Promise<Job> {
        const job = await this.jobModel.get(jobUuid);
        const isOwnPreviewCopyJob =
            job.userUuid === user.userUuid &&
            job.jobType === JobType.CREATE_PROJECT &&
            job.steps.some(
                (step) => step.stepType === JobStepType.COPYING_PREVIEW_CONTENT,
            );

        const auditedAbility = this.createAuditedAbility(user);
        if (job.projectUuid) {
            const { organizationUuid } = await this.projectModel.getSummary(
                job.projectUuid,
            );
            if (
                auditedAbility.cannot(
                    'view',
                    subject('Project', {
                        organizationUuid,
                        projectUuid: job.projectUuid,
                        metadata: { jobUuid },
                    }),
                )
            ) {
                throw new NotFoundError(`Cannot find job`);
            }
        } else if (
            !isOwnPreviewCopyJob &&
            auditedAbility.cannot(
                'view',
                subject('Job', {
                    userUuid: job.userUuid,
                    organizationUuid: user.organizationUuid!,
                    metadata: { jobUuid },
                }),
            )
        ) {
            throw new NotFoundError(`Cannot find job`);
        }

        return job;
    }

    private async assertCanRefreshPreAggregates(
        user: SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const { organizationUuid, type } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('Job', { organizationUuid, projectUuid }),
            ) ||
            auditedAbility.cannot(
                'manage',
                subject('CompileProject', {
                    organizationUuid,
                    projectUuid,
                    type,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (!isPreAggregatesEnabled(this.lightdashConfig)) {
            throw new ForbiddenError('Pre-aggregates are not enabled');
        }

        return { organizationUuid };
    }

    async refreshPreAggregates(
        user: SessionUser,
        projectUuid: string,
    ): Promise<{ jobIds: string[] }> {
        const { organizationUuid } = await this.assertCanRefreshPreAggregates(
            user,
            projectUuid,
        );

        const preAggregateDefinitions =
            await this.preAggregateModel.getPreAggregateDefinitionsForProject(
                projectUuid,
            );

        if (preAggregateDefinitions.length === 0) {
            throw new NotFoundError(
                'No pre-aggregate definitions found for this project. Recompile the project to populate the registry.',
            );
        }

        const materializableDefinitions = preAggregateDefinitions.filter(
            (definition) => definition.materializationMetricQuery !== null,
        );

        preAggregateDefinitions
            .filter(
                (definition) =>
                    definition.materializationMetricQuery === null &&
                    definition.preAggregateDefinition.table === undefined,
            )
            .forEach((definition) => {
                this.logger.warn(
                    `Skipping manual refresh for pre-aggregate definition ${definition.preAggregateDefinitionUuid} in project ${projectUuid}: ${
                        definition.materializationQueryError ||
                        'materialization query is missing'
                    }`,
                );
            });

        if (materializableDefinitions.length === 0) {
            throw new ParameterError(
                'No valid pre-aggregate definitions are materializable. Recompile the project and fix definition errors first.',
            );
        }

        const jobs = await Promise.all(
            materializableDefinitions.map((definition) =>
                this.schedulerClient.materializePreAggregate({
                    organizationUuid,
                    projectUuid,
                    userUuid: user.userUuid,
                    preAggregateDefinitionUuid:
                        definition.preAggregateDefinitionUuid,
                    trigger: 'manual',
                }),
            ),
        );

        return {
            jobIds: jobs.map((job) => job.jobId),
        };
    }

    async refreshPreAggregateByDefinitionName(
        user: SessionUser,
        projectUuid: string,
        preAggregateDefinitionName: string,
    ): Promise<{ jobIds: string[] }> {
        const { organizationUuid } = await this.assertCanRefreshPreAggregates(
            user,
            projectUuid,
        );

        const preAggregateDefinition =
            await this.preAggregateModel.getPreAggregateDefinitionByDefinitionName(
                {
                    projectUuid,
                    preAggregateDefinitionName,
                },
            );

        if (!preAggregateDefinition) {
            throw new NotFoundError(
                `Pre-aggregate definition "${preAggregateDefinitionName}" not found`,
            );
        }

        if (preAggregateDefinition.preAggregateDefinition.table) {
            throw new ParameterError(
                `Pre-aggregate "${preAggregateDefinitionName}" is external and is never materialized`,
            );
        }

        if (!preAggregateDefinition.materializationMetricQuery) {
            throw new ParameterError(
                `Pre-aggregate definition "${preAggregateDefinitionName}" cannot be materialized: ${
                    preAggregateDefinition.materializationQueryError ||
                    'materialization query is missing'
                }`,
            );
        }

        const { jobId } = await this.schedulerClient.materializePreAggregate({
            organizationUuid,
            projectUuid,
            userUuid: user.userUuid,
            preAggregateDefinitionUuid:
                preAggregateDefinition.preAggregateDefinitionUuid,
            trigger: 'manual',
        });

        return {
            jobIds: [jobId],
        };
    }

    async scheduleCompileProject(
        user: SessionUser,
        projectUuid: string,
        requestMethod: RequestMethod,
        skipPermissionCheck: boolean = false,
        validateAfterCompile: boolean = false,
        syncContentAfterCompile: boolean = false,
        existingJobUuid?: string,
        incremental: boolean = false,
    ): Promise<{ jobUuid: string }> {
        const { organizationUuid, type } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            !skipPermissionCheck &&
            (auditedAbility.cannot(
                'create',
                subject('Job', { organizationUuid, projectUuid }),
            ) ||
                auditedAbility.cannot(
                    'manage',
                    subject('CompileProject', {
                        organizationUuid,
                        projectUuid,
                        type,
                    }),
                ))
        ) {
            throw new ForbiddenError();
        }

        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionPreAggregateRefresh(projectUuid);
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertAgentConnectionEffect(
                projectUuid,
                'compileProject',
            );
        const connectionTask = captureAgentConnectionTask('compileProject', {
            userUuid: user.userUuid,
            organizationUuid,
        });
        const syncContent = connectionTask.agentConnectionExecution
            ? false
            : syncContentAfterCompile;

        // This job is the job model we use to compile projects
        // This is not the graphile Job id we use on scheduler
        // TODO: remove this old job method and replace with scheduler log details
        const job: CreateJob = {
            jobUuid: existingJobUuid ?? uuidv4(),
            jobType: JobType.COMPILE_PROJECT,
            jobStatus: JobStatusType.STARTED,
            userUuid: user.userUuid,
            projectUuid,
            steps: [
                { stepType: JobStepType.COMPILING },
                ...(syncContent
                    ? [{ stepType: JobStepType.SYNCING_CONTENT }]
                    : []),
            ],
        };

        // Preview creation reserves a pending compile job before queuing content copy.
        if (!existingJobUuid) {
            await this.jobModel.create(job, type === ProjectType.PREVIEW);
        }

        await this.schedulerClient.compileProject({
            createdByUserUuid: user.userUuid,
            organizationUuid,
            projectUuid,
            requestMethod,
            jobUuid: job.jobUuid,
            isPreview: type === ProjectType.PREVIEW,
            validateAfterCompile,
            syncContentAfterCompile: syncContent,
            incremental,
            ...connectionTask,
            userUuid: user.userUuid,
        });

        return { jobUuid: job.jobUuid };
    }

    // afterCompile runs as its own job step inside the project lock, before
    // the job is marked done, so callers polling the job see the whole run
    async compileProject(
        user: SessionUser,
        projectUuid: string,
        requestMethod: RequestMethod,
        jobUuid: string,
        afterCompile?: { stepType: JobStepType; run: () => Promise<void> },
        /** Saves only what changed since the last compile; null runs the full compile. */
        compileIncrementally?: () => Promise<IncrementalCompileResult | null>,
    ) {
        if (agentExecutionContext.getStore()?.agentConnectionExecution) {
            try {
                await this.assertConnectionPreAggregateRefresh(projectUuid);
            } catch (error) {
                await this._markJobAsFailed(jobUuid);
                throw error;
            }
        }
        const totalStartTime = performance.now();

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('Job', { organizationUuid, projectUuid }),
            ) ||
            auditedAbility.cannot(
                'manage',
                subject('CompileProject', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            await this._markJobAsFailed(jobUuid).catch((e) => {
                this.logger.error(
                    `Failed to mark compile job as failed: ${
                        e instanceof Error ? e.stack : e
                    }`,
                );
            });
            throw new ForbiddenError();
        }

        const job: CreateJob = {
            jobUuid,
            jobType: JobType.COMPILE_PROJECT,
            jobStatus: JobStatusType.STARTED,
            userUuid: user.userUuid,
            projectUuid,
            steps: [{ stepType: JobStepType.COMPILING }],
        };

        let connectionFailure: unknown = null;
        const onLockFailed = async () => {
            connectionFailure = new ForbiddenError(
                'The project compilation did not run',
            );
            const holder = await this.projectModel
                .getProjectLockHolder(projectUuid)
                .catch(() => null);
            const heldFor = holder
                ? ` The compile holding it started ${Math.round(
                      holder.heldForSeconds / 60,
                  )} minutes ago.`
                : '';
            this.logger.warn(
                `dbt.compile.lockBlocked projectUuid=${projectUuid} jobUuid=${
                    job.jobUuid
                } lockHeldForSeconds=${holder?.heldForSeconds ?? 'unknown'}`,
                {
                    event: 'dbt.compile.lockBlocked',
                    projectUuid,
                    jobUuid: job.jobUuid,
                    lockHeldForSeconds: holder?.heldForSeconds ?? null,
                    lockHolderBackendPid: holder?.backendPid ?? null,
                    lockHolderApplicationName: holder?.applicationName ?? null,
                },
            );
            await this.jobModel.updateJobStep(
                job.jobUuid,
                JobStepStatusType.ERROR,
                JobStepType.COMPILING,
                `Compilation is already in progress for this project.${heldFor}`,
            );
        };

        const timings = {
            yaml: { start: 0, end: 0 },
            parameters: { start: 0, end: 0 },
            cacheExplores: { start: 0, end: 0 },
        };

        let compileFailed = false;
        // Called from both catches. The inner one marks the job ERROR and does not rethrow, so
        // a failure inside the compiling step never reaches the outer catch, and that is the
        // common case: a bad dbt connection, a dbt error, a warehouse error, a merge failure.
        const recordCompileFailure = (e: unknown) => {
            compileFailed = true;
            connectionFailure = e;
            if (!(e instanceof LightdashError)) {
                Sentry.captureException(e);
            }
            // The default log format renders the message only and drops metadata, so the
            // decisive numbers ride in the message too. Typed fields stay for json format.
            this.logger.error(
                `dbt.compile.failed projectUuid=${projectUuid} jobUuid=${
                    job.jobUuid
                } elapsedMs=${Math.round(
                    performance.now() - totalStartTime,
                )} error=${getErrorMessage(e)}`,
                {
                    event: 'dbt.compile.failed',
                    projectUuid,
                    jobUuid: job.jobUuid,
                    organizationUuid,
                    error: getErrorMessage(e),
                    stack: e instanceof Error ? e.stack : undefined,
                    elapsedMs: performance.now() - totalStartTime,
                    sections: {
                        yamlMs: timings.yaml.end - timings.yaml.start,
                        parametersMs:
                            timings.parameters.end - timings.parameters.start,
                        cacheExploresMs:
                            timings.cacheExplores.end -
                            timings.cacheExplores.start,
                    },
                },
            );
        };

        const onLockAcquired = async () => {
            try {
                await this.jobModel.update(job.jobUuid, {
                    jobStatus: JobStatusType.RUNNING,
                });
                const compileResult = await this.jobModel.tryJobStep(
                    job.jobUuid,
                    JobStepType.COMPILING,
                    async () =>
                        (await compileIncrementally?.()) ??
                        this.refreshTablesAndProjectConfig(
                            user,
                            projectUuid,
                            requestMethod,
                            job.jobUuid,
                            async ({
                                exploreStream,
                                lightdashProjectConfig,
                                projectContext,
                                writeProjectContextAfterNaming,
                                stagedMergedManifest,
                                connectionWarnings,
                                failedDbtSourceUuids,
                                skippedSources,
                                compiledSources,
                                exploreNaming,
                                onCompiled,
                                multiConnection,
                            }) => {
                                throwIfCompileAborted();
                                timings.yaml.start = performance.now();
                                if (
                                    agentExecutionContext.getStore()
                                        ?.agentConnectionExecution
                                )
                                    await this.assertAgentConnectionEffect(
                                        projectUuid,
                                        'compileProject',
                                    );
                                await this.replaceYamlTagsWithoutPermissionCheck(
                                    user,
                                    organizationUuid,
                                    projectUuid,
                                    // TODO: Create util to generate categories from lightdashProjectConfig - this is used as well in deploy.ts
                                    Object.entries(
                                        lightdashProjectConfig.spotlight
                                            ?.categories || {},
                                    ).map(([key, category]) => ({
                                        yamlReference: key,
                                        name: category.label,
                                        color: category.color ?? 'gray',
                                    })),
                                );
                                timings.yaml.end = performance.now();
                                timings.parameters.start = performance.now();
                                if (
                                    agentExecutionContext.getStore()
                                        ?.agentConnectionExecution
                                )
                                    await this.assertAgentConnectionEffect(
                                        projectUuid,
                                        'compileProject',
                                    );
                                if (
                                    lightdashProjectConfig.parameters !==
                                    undefined
                                ) {
                                    await this.replaceProjectParameters({
                                        user,
                                        projectUuid,
                                        parameters:
                                            lightdashProjectConfig.parameters,
                                    });
                                }
                                if (
                                    agentExecutionContext.getStore()
                                        ?.agentConnectionExecution
                                )
                                    await this.assertAgentConnectionEffect(
                                        projectUuid,
                                        'compileProject',
                                    );
                                await this.projectModel.setTableGroups(
                                    projectUuid,
                                    lightdashProjectConfig.table_groups,
                                );
                                // Mirrors CLI deploy semantics: only overwrite stored
                                // defaults when the config file defines them
                                if (lightdashProjectConfig.defaults) {
                                    if (
                                        agentExecutionContext.getStore()
                                            ?.agentConnectionExecution
                                    )
                                        await this.assertAgentConnectionEffect(
                                            projectUuid,
                                            'compileProject',
                                        );
                                    await this.projectModel.updateProjectDefaults(
                                        projectUuid,
                                        lightdashProjectConfig.defaults,
                                    );
                                }
                                if (
                                    agentExecutionContext.getStore()
                                        ?.agentConnectionExecution
                                )
                                    await this.assertAgentConnectionEffect(
                                        projectUuid,
                                        'compileProject',
                                    );
                                if (!writeProjectContextAfterNaming) {
                                    await this.replaceProjectContext(
                                        projectUuid,
                                        projectContext,
                                    );
                                }
                                timings.parameters.end = performance.now();
                                timings.cacheExplores.start = performance.now();
                                const result =
                                    await this.saveExploreStreamToCacheAndIndexCatalog(
                                        {
                                            userUuid: user.userUuid,
                                            projectUuid,
                                            exploreStream,
                                            onCompiled,
                                            multiConnection,
                                            connectionWarnings,
                                            failedDbtSourceUuids,
                                            skippedSources,
                                            compiledSources,
                                            exploreNaming,
                                            writeProjectContextAfterNaming,
                                            compilationSource: 'refresh_dbt',
                                            jobUuid: job.jobUuid,
                                            requestMethod,
                                            projectConfigDefaults:
                                                lightdashProjectConfig.defaults,
                                        },
                                    );
                                if (
                                    agentExecutionContext.getStore()
                                        ?.agentConnectionExecution
                                )
                                    await this.assertAgentConnectionEffect(
                                        projectUuid,
                                        'compileProject',
                                    );
                                if (
                                    !multiConnection &&
                                    stagedMergedManifest === undefined &&
                                    agentExecutionContext.getStore()
                                        ?.agentConnectionExecution
                                ) {
                                    await this.deleteMergedManifestBestEffort(
                                        projectUuid,
                                        true,
                                    );
                                }
                                await this.persistMergedManifest(
                                    projectUuid,
                                    stagedMergedManifest,
                                );
                                timings.cacheExplores.end = performance.now();

                                return result;
                            },
                        ),
                );

                if (afterCompile) {
                    await this.jobModel.tryJobStep(
                        job.jobUuid,
                        afterCompile.stepType,
                        afterCompile.run,
                    );
                }

                if (agentExecutionContext.getStore()?.agentConnectionExecution)
                    await this.assertAgentConnectionEffect(
                        projectUuid,
                        'compileProject',
                    );
                await this.jobModel.update(job.jobUuid, {
                    jobStatus: JobStatusType.DONE,
                    jobResults: compileResult,
                });
                disarmCompileShutdown();
            } catch (e) {
                recordCompileFailure(e);
                if (e instanceof CompileInterruptedError) {
                    await this._markInterruptedCompileAsFailed(
                        job.jobUuid,
                        e.message,
                    );
                } else {
                    await this.jobModel.update(job.jobUuid, {
                        jobStatus: JobStatusType.ERROR,
                    });
                }
            } finally {
                disarmCompileShutdown();
            }
        };
        await this.projectModel
            .tryAcquireProjectLock(projectUuid, onLockAcquired, onLockFailed)
            .catch(recordCompileFailure);
        const totalTime = performance.now() - totalStartTime;
        const durationYaml = timings.yaml.end - timings.yaml.start;
        const durationParameters =
            timings.parameters.end - timings.parameters.start;
        const durationCacheExplores =
            timings.cacheExplores.end - timings.cacheExplores.start;

        this.logger.info(
            `compileProject ${
                compileFailed ? 'failed after' : 'completed in'
            } ${totalTime.toFixed(2)}ms projectUuid=${projectUuid} jobUuid=${
                job.jobUuid
            }`,
            {
                event: compileFailed
                    ? 'dbt.compile.end.failed'
                    : 'dbt.compile.end.ok',
                projectUuid,
                jobUuid: job.jobUuid,
                totalTimeMs: totalTime,
                sections: {
                    yamlMs: durationYaml.toFixed(2),
                    parametersMs: durationParameters.toFixed(2),
                    cacheExploresMs: durationCacheExplores.toFixed(2),
                },
            },
        );
        if (
            connectionFailure instanceof CompileInterruptedError ||
            (connectionFailure !== null &&
                agentExecutionContext.getStore()?.agentConnectionExecution)
        )
            throw connectionFailure;
    }

    private async getExploreSummaries(
        account: Account,
        projectUuid: string,
        disabledIntegrations: ReadonlySet<ApiConnectorType>,
        includeErrors: boolean,
        withBaseTableFieldTags: boolean,
        withDbtSourceUuid: boolean,
    ) {
        // Use optimized query that only fetches summary fields instead of full explore JSON
        const [liveSummaries, inDevelopment] = await Promise.all([
            this.projectModel.getAllExploreSummaries(projectUuid, {
                withBaseTableFieldTags,
                ...(withDbtSourceUuid ? { withDbtSourceUuid } : {}),
            }),
            developmentView.getStore()?.findExplores(account, projectUuid) ??
                null,
        ]);
        // In the development view the list is the person's own: their new models join it and the ones they removed leave.
        const exploreSummaries = inDevelopment
            ? [
                  ...(liveSummaries ?? []).filter(
                      ({ name }) => !inDevelopment.has(name),
                  ),
                  ...[...inDevelopment.values()].flatMap((explore) =>
                      explore
                          ? [
                                toExploreSummaryWithAccess(
                                    explore,
                                    withDbtSourceUuid,
                                ),
                            ]
                          : [],
                  ),
              ]
            : liveSummaries;

        if (!exploreSummaries || exploreSummaries.length === 0) {
            return [];
        }
        const { userAttributes } = await this.getUserAttributes({ account });

        return exploreSummaries.reduce<SummaryExplore[]>((acc, summary) => {
            const {
                baseTableRequiredAttributes,
                baseTableAnyAttributes,
                apiSourceIntegration,
                baseTableFieldTags,
                ...rest
            } = summary;
            const summaryExplore: SummaryExplore =
                withBaseTableFieldTags && baseTableFieldTags
                    ? { ...rest, baseTableFieldTags }
                    : rest; // Just type assertion to remove the baseTableRequiredAttributes and baseTableAnyAttributes

            if (!includeErrors && 'errors' in summaryExplore) {
                return acc;
            }

            if (
                apiSourceIntegration &&
                disabledIntegrations.has(apiSourceIntegration)
            ) {
                return acc;
            }

            // Check user attribute access
            if (
                !doesExploreMatchRequiredAttributes(
                    baseTableRequiredAttributes,
                    baseTableAnyAttributes,
                    userAttributes,
                )
            ) {
                return acc;
            }

            // Add valid explore summary (databaseName and schemaName are required for non-error explores)
            acc.push(summaryExplore);
            return acc;
        }, []);
    }

    private async canViewPreAggregateExplores(
        account: Account,
        organizationUuid: string,
        projectUuid: string,
    ): Promise<boolean> {
        if (!isPreAggregatesEnabled(this.lightdashConfig)) {
            return false;
        }

        const auditedAbility = this.createAuditedAbility(account);
        return auditedAbility.can(
            'manage',
            subject('PreAggregation', {
                organizationUuid,
                projectUuid,
            }),
        );
    }

    async getAllExploresSummary(
        account: Account,
        projectUuid: string,
        filtered: boolean,
        includeErrors: boolean = true,
        includePreAggregates: boolean = false,
        includeBaseTableFieldTags: boolean = false,
    ): Promise<SummaryExplore[]> {
        const project = await this.projectModel.getSummary(projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);
        const { organizationUuid } = project;

        const auditedAbility = this.createAuditedAbility(account);
        if (
            ProjectService.isChartEmbed(account) ||
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const [disabledIntegrations, withDbtSourceUuid] = await Promise.all([
            getDisabledLiveIntegrations(
                this.featureFlagModel,
                organizationUuid,
            ),
            account.user.type === 'registered' &&
                this.isIndividualDbtSourceCompileEnabled(
                    account.user.userUuid,
                    organizationUuid,
                ),
        ]);
        const allExploreSummaries = await this.getExploreSummaries(
            account,
            projectUuid,
            disabledIntegrations,
            includeErrors,
            includeBaseTableFieldTags,
            withDbtSourceUuid,
        );
        const shouldIncludePreAggregateExplores =
            includePreAggregates &&
            (await this.canViewPreAggregateExplores(
                account,
                organizationUuid,
                projectUuid,
            ));
        // An embed that cannot see compiled SQL gets no table identifier either, as on a single explore
        const hidesRelations = this.cannotViewEmbedCompiledSql(
            account,
            projectUuid,
        );
        const shownSummaries = shouldIncludePreAggregateExplores
            ? allExploreSummaries
            : allExploreSummaries.filter(
                  (explore) => explore.type !== ExploreType.PRE_AGGREGATE,
              );
        const visibleExploreSummaries = hidesRelations
            ? shownSummaries.map((explore) => ({
                  ...explore,
                  sqlTable: undefined,
              }))
            : shownSummaries;

        if (filtered) {
            const { tableSelection } = await this.getTablesConfiguration(
                account,
                projectUuid,
            );
            return visibleExploreSummaries.filter(
                (explore) =>
                    isExploreIncludedInTableSelection(
                        explore,
                        tableSelection,
                    ) ||
                    (shouldIncludePreAggregateExplores &&
                        explore.type === ExploreType.PRE_AGGREGATE),
            );
        }

        return visibleExploreSummaries;
    }

    async getExplore(
        account: Account,
        projectUuid: string,
        exploreName: string,
        organizationUuid?: string,
        includeUnfilteredTables: boolean = true,
    ): Promise<Explore> {
        const { explore } = await this.getExploreWithUserAccessControls(
            account,
            projectUuid,
            exploreName,
            organizationUuid,
            includeUnfilteredTables,
        );
        return explore;
    }

    async getExploreResponse(
        account: Account,
        projectUuid: string,
        exploreName: string,
    ): Promise<ApiExploreResults> {
        const explore = await this.getExplore(
            account,
            projectUuid,
            exploreName,
            undefined,
            false,
        );
        const [warehouseConnectionUuid, settings, target] = await Promise.all([
            this.projectModel.getExploreWarehouseConnectionUuid(
                projectUuid,
                exploreName,
            ),
            this.getWarehouseSqlBuilderSettings(projectUuid, {
                kind: 'explore',
                exploreName,
            }),
            this.projectModel.resolveWarehouseCredentialRead(projectUuid, {
                kind: 'explore',
                exploreName,
            }),
        ]);
        return {
            ...(this.cannotViewEmbedCompiledSql(account, projectUuid)
                ? redactExploreSql(explore)
                : explore),
            warehouseConnectionUuid,
            warehouseConnection: {
                warehouseConnectionUuid:
                    target.kind === 'extra'
                        ? target.warehouseConnectionUuid
                        : null,
                warehouseType:
                    explore.type === ExploreType.EXTERNAL_SOURCE
                        ? WarehouseTypes.DUCKDB
                        : settings.type,
                startOfWeek: settings.startOfWeek,
            },
        };
    }

    async getExploreWithUserAccessControls(
        account: Account,
        projectUuid: string,
        exploreName: string,
        organizationUuid?: string,
        includeUnfilteredTables: boolean = true,
        userAttributeOverrides?: UserAttributeValueMap,
    ): Promise<{ explore: Explore; userAccessControls: UserAccessControls }> {
        await this.assertAnalyticsProjectAccess(
            account,
            await this.projectModel.getSummary(projectUuid),
        );
        return traceSpan(
            {
                op: 'ProjectService.getExplore',
                name: 'ProjectService.getExplore',
            },
            async () => {
                const {
                    explores: exploresMap,
                    userAccessControls,
                    disabledIntegrationByExplore,
                } = await this.findExploresWithUserAccessControls({
                    account,
                    projectUuid,
                    exploreNames: [exploreName],
                    organizationUuid,
                    userAttributeOverrides,
                });
                const explore = exploresMap[exploreName];

                const disabledIntegration =
                    disabledIntegrationByExplore[exploreName];
                if (disabledIntegration) {
                    const { messageLabel } =
                        getLiveIntegrationCatalogEntry(disabledIntegration);
                    throw new ForbiddenError(
                        `The ${messageLabel} integration is turned off for this organization`,
                    );
                }
                if (!explore) {
                    throw await this.projectModel.getMissingExploreError(
                        projectUuid,
                        exploreName,
                    );
                }
                if (isExploreError(explore)) {
                    throw new NotFoundError(
                        `Explore "${exploreName}" has an error: ${explore.errors
                            .map((error) => error.message)
                            .join(', ')}`,
                    );
                }
                const finalExplore = includeUnfilteredTables
                    ? explore
                    : { ...explore, unfilteredTables: undefined };
                return { explore: finalExplore, userAccessControls };
            },
        );
    }

    async findExplores({
        account,
        projectUuid,
        exploreNames,
        organizationUuid,
        omitDeniedExplores,
    }: {
        account: Account;
        projectUuid: string;
        exploreNames: string[];
        organizationUuid?: string;
        /** Leaves out explores the account's user attributes deny, instead of refusing them all. */
        omitDeniedExplores?: boolean;
    }): Promise<Record<string, Explore | ExploreError>> {
        const { explores } = await this.findExploresWithUserAccessControls({
            account,
            projectUuid,
            exploreNames,
            organizationUuid,
            omitDeniedExplores,
        });
        return explores;
    }

    async findExploresWithUserAccessControls({
        account,
        projectUuid,
        exploreNames,
        organizationUuid,
        userAttributeOverrides,
        omitDeniedExplores = false,
    }: {
        account: Account;
        projectUuid: string;
        exploreNames: string[];
        organizationUuid?: string;
        userAttributeOverrides?: UserAttributeValueMap;
        /** Leaves out explores the account's user attributes deny, instead of refusing them all. */
        omitDeniedExplores?: boolean;
    }): Promise<{
        explores: Record<string, Explore | ExploreError>;
        userAccessControls: UserAccessControls;
        /** Explores left out because their live source integration is turned off, with it. */
        disabledIntegrationByExplore: Partial<Record<string, ApiConnectorType>>;
    }> {
        return traceSpan(
            {
                op: 'ProjectService.findExplores',
                name: 'ProjectService.findExplores',
                attributes: {
                    projectUuid,
                    exploreNames,
                    organizationUuid,
                },
            },

            async () => {
                const project = organizationUuid
                    ? { organizationUuid }
                    : await this.projectModel.getSummary(projectUuid);

                const auditedAbility = this.createAuditedAbility(account);
                const isForbidden =
                    auditedAbility.cannot(
                        'view',
                        subject('Project', {
                            organizationUuid: project.organizationUuid,
                            projectUuid,
                            metadata: { exploreNames },
                        }),
                    ) &&
                    auditedAbility.cannot(
                        'view',
                        subject('Explore', {
                            organizationUuid: project.organizationUuid,
                            projectUuid,
                            exploreNames,
                            metadata: { exploreNames },
                        }),
                    );

                if (isForbidden) {
                    throw new ForbiddenError();
                }
                const [
                    liveExplores,
                    baseUserAccessControls,
                    inDevelopment,
                    disabledIntegrations,
                ] = await Promise.all([
                    this.projectModel.findExploresFromCache(
                        projectUuid,
                        'name',
                        exploreNames,
                    ),
                    this.getUserAttributes({ account }),
                    developmentView
                        .getStore()
                        ?.findExplores(account, projectUuid) ?? null,
                    getDisabledLiveIntegrations(
                        this.featureFlagModel,
                        project.organizationUuid,
                    ),
                ]);
                // A request in the development view reads this person's own unpublished models over the live ones.
                const explores = inDevelopment
                    ? [
                          ...Object.values(liveExplores).filter(
                              ({ name }) => !inDevelopment.has(name),
                          ),
                          ...exploreNames.flatMap((name) => {
                              const explore = inDevelopment.get(name);
                              return explore ? [explore] : [];
                          }),
                      ]
                    : liveExplores;
                const userAccessControls = {
                    ...baseUserAccessControls,
                    userAttributes: mergeUserAttributes(
                        baseUserAccessControls.userAttributes,
                        userAttributeOverrides,
                    ),
                };
                const canViewPreAggregateExplores =
                    await this.canViewPreAggregateExplores(
                        account,
                        project.organizationUuid,
                        projectUuid,
                    );

                const disabledIntegrationByExplore: Partial<
                    Record<string, ApiConnectorType>
                > = {};
                const filteredExplores = Object.values(explores).reduce<
                    Record<string, Explore | ExploreError>
                >((acc, explore) => {
                    if (
                        explore.type === ExploreType.PRE_AGGREGATE &&
                        !canViewPreAggregateExplores
                    ) {
                        return acc;
                    }
                    if (
                        isExploreOfDisabledLiveIntegration(
                            explore,
                            disabledIntegrations,
                        )
                    ) {
                        disabledIntegrationByExplore[explore.name] =
                            explore.apiSource?.integration;
                        return acc;
                    }
                    if (isExploreError(explore)) {
                        acc[explore.name] = explore;
                    } else {
                        const shouldFilterExplore =
                            exploreHasFilteredAttribute(explore);
                        if (!shouldFilterExplore) {
                            acc[explore.name] = explore;
                        } else {
                            try {
                                acc[explore.name] = auditAndFilterExplore({
                                    account,
                                    projectUuid,
                                    explore,
                                    userAttributes:
                                        userAccessControls.userAttributes,
                                });
                            } catch (error) {
                                if (
                                    omitDeniedExplores &&
                                    error instanceof ForbiddenError
                                ) {
                                    return acc;
                                }
                                throw error;
                            }
                        }
                    }
                    if (!isExploreError(explore)) {
                        const filtered = acc[explore.name];
                        if (filtered && !isExploreError(filtered)) {
                            this.unfilteredExploreSnapshots.set(
                                filtered,
                                explore,
                            );
                        }
                    }
                    return acc;
                }, {});

                return {
                    explores: filteredExplores,
                    userAccessControls,
                    disabledIntegrationByExplore,
                };
            },
        );
    }

    async getCatalog(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ProjectCatalog> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const catalogReadContext = newExploreCacheReadContext(
            'catalog',
            undefined,
        );
        const { result: cachedExplores } = await measureTime(
            async () => {
                const explores =
                    await this.projectModel.findExploreTableSummariesFromCache(
                        projectUuid,
                        undefined,
                        catalogReadContext,
                    );
                Object.assign(catalogReadContext, {
                    ...summarizeExploreCacheRead(explores),
                });
                return explores;
            },
            'ProjectService.getCatalog.cachedExploreRead',
            this.logger,
            catalogReadContext,
        );
        const disabledIntegrations = await getDisabledLiveIntegrations(
            this.featureFlagModel,
            organizationUuid,
        );
        const hiddenExploreNames = new Set(
            disabledIntegrations.size === 0
                ? []
                : await this.projectModel.findApiSourceExploreNamesByIntegration(
                      projectUuid,
                      [...disabledIntegrations],
                  ),
        );
        const explores = Object.values(cachedExplores).filter(
            ({ name }) => !hiddenExploreNames.has(name),
        );

        return (explores || []).reduce<ProjectCatalog>((acc, explore) => {
            if (!('errors' in explore)) {
                Object.values(explore.tables).forEach(
                    ({ database, schema, name, description, sqlTable }) => {
                        acc[database] = acc[database] || {};
                        acc[database][schema] = acc[database][schema] || {};
                        acc[database][schema][name] = {
                            description,
                            sqlTable,
                        };
                    },
                );
            }
            return acc;
        }, {});
    }

    private static getWarehouseSchema(
        credentials: WarehouseCredentials,
    ): string | undefined {
        switch (credentials.type) {
            case WarehouseTypes.BIGQUERY:
                return credentials.dataset;
            case WarehouseTypes.DATABRICKS:
                return credentials.catalog;
            default:
                return credentials.schema;
        }
    }

    private static getWarehouseDatabase(
        credentials: WarehouseCredentials,
    ): string | undefined {
        switch (credentials.type) {
            case WarehouseTypes.BIGQUERY:
                return credentials.project;
            case WarehouseTypes.REDSHIFT:
            case WarehouseTypes.POSTGRES:
            case WarehouseTypes.TRINO:
                return credentials.dbname;
            case WarehouseTypes.CLICKHOUSE:
                return ''; // Clickhouse doesn't have a database
            case WarehouseTypes.SNOWFLAKE:
                return credentials.database.toLowerCase();
            case WarehouseTypes.DATABRICKS:
                return credentials.catalog;
            case WarehouseTypes.ATHENA:
                return credentials.database; // Athena uses database as catalog name
            case WarehouseTypes.DUCKDB:
                if (
                    credentials.connectionType ===
                    DuckdbConnectionType.ANALYTICS
                ) {
                    return 'memory';
                }
                if (
                    credentials.connectionType === DuckdbConnectionType.DUCKLAKE
                ) {
                    return credentials.catalogAlias ?? 'ducklake';
                }
                if (
                    credentials.connectionType === DuckdbConnectionType.EMBEDDED
                ) {
                    return credentials.dataset;
                }
                return credentials.database;
            default:
                return assertUnreachable(credentials, 'Unknown warehouse type');
        }
    }

    private async assertConnectionDiscovery(
        user: SessionUser,
        projectUuid: string,
    ): Promise<void> {
        const scope = agentExecutionContext.getStore();
        if (
            !scope?.claim?.act.agent_connection_grant &&
            !scope?.agentConnectionExecution
        )
            return;
        const execution = normalizeAgentConnectionExecution(
            scope.agentConnectionExecution,
        );
        if (
            !execution ||
            !this.getAgentConnectionGrantService ||
            execution.subjectUserUuid !== user.userUuid ||
            execution.organizationUuid !== user.organizationUuid ||
            execution.grantUuid !==
                scope.claim?.act.agent_connection_grant?.grantUuid ||
            execution.revision !==
                scope.claim?.act.agent_connection_grant?.revision
        )
            throw new ForbiddenError(
                'This agent connection is no longer available for this operation.',
            );
        const { account } =
            await this.getAgentConnectionGrantService().assertActiveExecution(
                execution,
                {
                    projectUuid,
                    capabilities: [
                        AgentCapability.ReadDiscover,
                        AgentCapability.RawSql,
                    ],
                    recheckOperation: true,
                },
            );
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('SqlRunner', {
                    projectUuid,
                    organizationUuid: execution.organizationUuid,
                }),
            )
        )
            throw new ForbiddenError();
    }

    async populateWarehouseTablesCache(
        user: SessionUser,
        projectUuid: string,
    ): Promise<WarehouseTablesCatalog> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (
            agentExecutionContext.getStore()?.claim?.act
                .agent_connection_grant ||
            agentExecutionContext.getStore()?.agentConnectionExecution
        ) {
            return this.getWarehouseTables(
                user,
                projectUuid,
                QueryExecutionContext.SQL_RUNNER,
            );
        }
        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid: null },
            },
            connectionContextFromUser(
                { userUuid: user.userUuid, isRegisteredUser: true },
                { organizationUuid, queryContext: null },
            ),
            async ({ warehouseClient, warehouseCredentials: credentials }) => {
                const warehouseTables = await warehouseClient.getAllTables();

                const catalog =
                    WarehouseAvailableTablesModel.toWarehouseCatalog(
                        warehouseTables.map((t) => ({
                            ...t,
                            partition_column: t.partitionColumn || null,
                            table_type: t.tableType,
                        })),
                    );

                await this.saveWarehouseTables(
                    projectUuid,
                    credentials.userWarehouseCredentialsUuid ?? null,
                    warehouseTables,
                );

                return catalog;
            },
        );
    }

    /**
     * The live tables SQL may read as `live.<table>`, with their columns, as
     * the user sees them: explores their user attributes deny are left out,
     * and denied fields are not listed.
     */
    async getLiveSqlTables(
        account: Account,
        projectUuid: string,
    ): Promise<LiveSqlTable[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const summaries =
            (await this.projectModel.getAllExploreSummaries(projectUuid)) ?? [];
        const exploreNames = summaries.flatMap(
            ({ name, apiSourceIntegration }) =>
                apiSourceIntegration ? [name] : [],
        );
        if (exploreNames.length === 0) return [];
        const explores = await this.findExplores({
            account,
            projectUuid,
            exploreNames,
            organizationUuid,
            omitDeniedExplores: true,
        });
        return Object.values(explores)
            .flatMap((explore) => {
                if (isExploreError(explore)) return [];
                const table = toLiveSqlTable(explore);
                return table ? [table] : [];
            })
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    async getWarehouseTables(
        user: SessionUser,
        projectUuid: string,
        context?: QueryExecutionContext,
        querySurface?: QuerySurface,
    ): Promise<WarehouseTablesCatalog> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const bound = Boolean(
            agentExecutionContext.getStore()?.claim?.act
                .agent_connection_grant ||
            agentExecutionContext.getStore()?.agentConnectionExecution,
        );
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionDiscovery(user, projectUuid);
        const queryContext = context ?? QueryExecutionContext.SQL_RUNNER;
        if (bound || isAiAccessQueryContext(queryContext)) {
            const bindingRef = {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid: null },
            } as const;
            const connectionContext = connectionContextFromUser(
                { userUuid: user.userUuid, isRegisteredUser: true },
                {
                    organizationUuid,
                    queryContext,
                    surface:
                        querySurface === undefined
                            ? undefined
                            : connectionSurfaceFromQuerySurface(
                                  querySurface,
                                  context ?? null,
                              ),
                },
            );
            let liveRef: WarehouseClientRef = bindingRef;
            let savedListKey: {
                userWarehouseCredentialsUuid: UUID | null;
            } | null = null;
            if (!bound) {
                const resolution =
                    await this.warehouseClientFactory.resolveWarehouseCredentials(
                        bindingRef,
                        connectionContext,
                    );
                // Agents running as the person see what the SQL runner sees
                if (
                    resolution.aiPlan === null ||
                    resolution.aiPlan.identity === 'marked_person'
                ) {
                    savedListKey = {
                        userWarehouseCredentialsUuid:
                            resolution.warehouseCredentials
                                .userWarehouseCredentialsUuid ?? null,
                    };
                    const saved = await this.getSavedWarehouseTables(
                        projectUuid,
                        savedListKey.userWarehouseCredentialsUuid,
                    );
                    if (saved) return saved;
                }
                liveRef = {
                    kind: 'resolved',
                    projectUuid,
                    credentials: resolution.warehouseCredentials,
                    aiPlan: resolution.aiPlan,
                    warehouseConnectionUuid: resolution.warehouseConnectionUuid,
                    connectionRoute: resolution.connectionRoute,
                };
                const agentOwner = getAgentTableListOwner(resolution.aiPlan);
                if (agentOwner)
                    return this.getAgentWarehouseTables({
                        owner: agentOwner,
                        projectUuid,
                        resolution,
                        liveRef,
                        connectionContext,
                        queryContext,
                    });
            }
            return this.warehouseClientFactory.withWarehouseClient(
                liveRef,
                connectionContext,
                async ({ warehouseClient }) => {
                    const tables = await warehouseClient.getAllTables(
                        undefined,
                        withAgentMarkerTag({ query_context: queryContext }),
                    );
                    if (
                        agentExecutionContext.getStore()
                            ?.agentConnectionExecution
                    )
                        await this.assertConnectionDiscovery(user, projectUuid);
                    if (savedListKey)
                        await this.saveWarehouseTables(
                            projectUuid,
                            savedListKey.userWarehouseCredentialsUuid,
                            tables,
                        );
                    return WarehouseAvailableTablesModel.toWarehouseCatalog(
                        tables.map((table) => ({
                            ...table,
                            partition_column: table.partitionColumn || null,
                            table_type: table.tableType,
                        })),
                    );
                },
            );
        }
        const { warehouseCredentials: credentials } =
            await this.getWarehouseCredentialsWithConnection({
                context,
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid: null },
                userId: user.userUuid,
                isRegisteredUser: true,
            });

        return (
            (await this.getSavedWarehouseTables(
                projectUuid,
                credentials.userWarehouseCredentialsUuid ?? null,
            )) ?? this.populateWarehouseTablesCache(user, projectUuid)
        );
    }

    private async getSavedWarehouseTables(
        projectUuid: UUID,
        userWarehouseCredentialsUuid: UUID | null,
    ): Promise<WarehouseTablesCatalog | null> {
        const catalog = userWarehouseCredentialsUuid
            ? await this.warehouseAvailableTablesModel.getTablesForUserWarehouseCredentials(
                  userWarehouseCredentialsUuid,
              )
            : await this.warehouseAvailableTablesModel.getTablesForProjectWarehouseCredentials(
                  projectUuid,
              );
        return catalog && Object.keys(catalog).length > 0 ? catalog : null;
    }

    private async getAgentWarehouseTables({
        owner,
        projectUuid,
        resolution,
        liveRef,
        connectionContext,
        queryContext,
    }: {
        owner: AgentTableListOwner;
        projectUuid: string;
        resolution: ResolvedWarehouseConnection;
        liveRef: WarehouseClientRef;
        connectionContext: ConnectionContext;
        queryContext: QueryExecutionContext;
    }): Promise<WarehouseTablesCatalog> {
        const key = {
            owner,
            projectUuid,
            scopeFingerprint: getAgentTableListScopeFingerprint({
                warehouseConnectionUuid: resolution.warehouseConnectionUuid,
                credentials: resolution.warehouseCredentials,
            }),
        };
        const saved =
            await this.warehouseAvailableTablesModel.getAgentTableList(key);
        if (saved !== null && Object.keys(saved).length > 0) return saved;
        const tables = await this.warehouseClientFactory.withWarehouseClient(
            liveRef,
            connectionContext,
            ({ warehouseClient }) =>
                warehouseClient.getAllTables(
                    undefined,
                    withAgentMarkerTag({ query_context: queryContext }),
                ),
        );
        const catalog = WarehouseAvailableTablesModel.toWarehouseCatalog(
            tables.map((table) => ({
                ...table,
                partition_column: table.partitionColumn || null,
                table_type: table.tableType,
            })),
        );
        if (Object.keys(catalog).length > 0)
            await this.warehouseAvailableTablesModel
                .saveAgentTableList(key, catalog)
                .catch((error: unknown) =>
                    Logger.warn(
                        `Could not save the agent table list for ${owner.kind}: ${getErrorMessage(error)}`,
                    ),
                );
        return catalog;
    }

    private async saveWarehouseTables(
        projectUuid: UUID,
        userWarehouseCredentialsUuid: UUID | null,
        tables: WarehouseTables,
    ): Promise<void> {
        if (userWarehouseCredentialsUuid) {
            await this.warehouseAvailableTablesModel.createAvailableTablesForUserWarehouseCredentials(
                userWarehouseCredentialsUuid,
                tables,
            );
        } else {
            await this.warehouseAvailableTablesModel.createAvailableTablesForProjectWarehouseCredentials(
                projectUuid,
                tables,
            );
        }
    }

    async getWarehouseFields(
        user: SessionUser,
        projectUuid: string,
        queryContext: QueryExecutionContext,
        tableName?: string,
        schemaName?: string,
        databaseName?: string,
        querySurface?: QuerySurface,
    ): Promise<WarehouseTableFields> {
        return this.withWarehouseTable(
            user,
            projectUuid,
            queryContext,
            { tableName, schemaName, databaseName },
            querySurface,
            ({ warehouseClient, table, queryTags }) =>
                this.getTableFields(warehouseClient, table, queryTags),
        );
    }

    async describeWarehouseTable(
        user: SessionUser,
        projectUuid: string,
        queryContext: QueryExecutionContext,
        table: {
            tableName: string;
            schemaName?: string;
            databaseName?: string;
        },
        querySurface?: QuerySurface,
    ): Promise<
        WarehouseTableFields & {
            partitioning: TablePartitioning | null;
            metadata: WarehouseTableMetadata | null;
            warehouseType: WarehouseTypes;
        }
    > {
        return this.withWarehouseTable(
            user,
            projectUuid,
            queryContext,
            table,
            querySurface,
            async ({
                warehouseClient,
                warehouseType,
                table: resolved,
                queryTags,
            }) => {
                const [listed, partitioning, metadata] = await Promise.all([
                    this.getTableFields(
                        warehouseClient,
                        resolved,
                        queryTags,
                    ).then(
                        (columns) => ({ columns, error: null }),
                        (error: unknown) => ({ columns: null, error }),
                    ),
                    warehouseClient
                        .getTablePartitioning(
                            resolved.tableName,
                            resolved.schemaName,
                            resolved.database,
                        )
                        .catch((error: unknown) => {
                            this.logger.warn(
                                'Error fetching warehouse table partitioning',
                                { error },
                            );
                            return null;
                        }),
                    warehouseClient.getTableMetadata
                        ? warehouseClient
                              .getTableMetadata(
                                  resolved.tableName,
                                  resolved.schemaName,
                                  resolved.database,
                              )
                              .catch((error: unknown) => {
                                  this.logger.warn(
                                      'Error fetching warehouse table metadata',
                                      { error },
                                  );
                                  return null;
                              })
                        : null,
                ]);
                if (metadata?.tableType === METRIC_VIEW_TABLE_TYPE) {
                    // Columns come from the describe, so a metric view needs no probe that selects from it
                    return {
                        fields: Object.fromEntries(
                            metadata.columns.map((column) => [
                                column.name,
                                listed.columns?.fields[column.name] ??
                                    column.type,
                            ]),
                        ),
                        nativeTypes: listed.columns?.nativeTypes ?? {},
                        partitioning,
                        metadata,
                        warehouseType,
                    };
                }
                if (listed.columns === null) throw listed.error;
                return {
                    ...listed.columns,
                    partitioning,
                    metadata,
                    warehouseType,
                };
            },
        );
    }

    /**
     * The columns of many tables the caller has already been allowed to list,
     * read a schema at a time where the warehouse can, and table by table for a
     * bounded number of them where it cannot. Says which tables it read.
     */
    async getWarehouseColumns(
        user: SessionUser,
        projectUuid: string,
        queryContext: QueryExecutionContext,
        tables: WarehouseTableRef[],
        querySurface?: QuerySurface,
    ): Promise<{ catalog: WarehouseCatalog; tables: WarehouseTableRef[] }> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(user).cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionDiscovery(user, projectUuid);
        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid: null },
            },
            connectionContextFromUser(
                { userUuid: user.userUuid, isRegisteredUser: true },
                {
                    organizationUuid,
                    queryContext,
                    surface:
                        querySurface === undefined
                            ? undefined
                            : connectionSurfaceFromQuerySurface(
                                  querySurface,
                                  queryContext,
                              ),
                },
            ),
            async ({ warehouseClient }) => {
                if (warehouseClient.getSchemaColumns) {
                    const schemas = uniqBy(
                        tables.map(({ database, schema }) => ({
                            database,
                            schema,
                        })),
                        ({ database, schema }) => `${database}.${schema}`,
                    );
                    try {
                        const catalog =
                            await warehouseClient.getSchemaColumns(schemas);
                        // A read that names tables differently from the listing would look like no columns anywhere.
                        if (
                            tables.some(
                                ({ database, schema, table }) =>
                                    catalog[database]?.[schema]?.[table],
                            )
                        ) {
                            return { catalog, tables };
                        }
                    } catch (error) {
                        this.logger.warn(
                            `Reading columns by schema failed, reading by table instead: ${getErrorMessage(error)}`,
                        );
                    }
                }
                const read = tables.slice(0, MAX_TABLES_READ_ONE_BY_ONE);
                return {
                    catalog: await warehouseClient.getCatalog(read),
                    tables: read,
                };
            },
        );
    }

    private async getTableFields(
        warehouseClient: WarehouseClient,
        {
            tableName,
            schemaName,
            database,
        }: { tableName: string; schemaName: string; database: string },
        queryTags: RunQueryTags,
    ): Promise<WarehouseTableFields> {
        try {
            const warehouseCatalog = await warehouseClient.getFields(
                tableName,
                schemaName,
                database,
                queryTags,
            );
            return {
                fields: warehouseCatalog[database][schemaName][tableName],
                nativeTypes: getCatalogTableNativeTypes(
                    warehouseCatalog,
                    database,
                    schemaName,
                    tableName,
                ),
            };
        } catch (error) {
            this.logger.error('Error fetching warehouse fields', {
                error,
            });
            if (
                error instanceof AiAccessRefusedError ||
                (error instanceof ForbiddenError &&
                    agentExecutionContext.getStore()?.agentConnectionExecution)
            ) {
                throw error;
            }
            if (error instanceof WarehouseConnectionError) {
                throw error;
            }
            throw new NotFoundError(
                `Could not find table "${tableName}" in schema "${schemaName}" of database "${database}". Please verify the table exists and you have access to it.`,
            );
        }
    }

    private async withWarehouseTable<T>(
        user: SessionUser,
        projectUuid: string,
        queryContext: QueryExecutionContext,
        {
            tableName,
            schemaName,
            databaseName,
        }: { tableName?: string; schemaName?: string; databaseName?: string },
        querySurface: QuerySurface | undefined,
        fn: (args: {
            warehouseClient: WarehouseClient;
            warehouseType: WarehouseTypes;
            table: { tableName: string; schemaName: string; database: string };
            queryTags: RunQueryTags;
        }) => Promise<T>,
    ): Promise<T> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SqlRunner', {
                    organizationUuid,
                    projectUuid,
                    metadata: {
                        tableName,
                        schemaName,
                        databaseName,
                        queryContext,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionDiscovery(user, projectUuid);
        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'binding',
                projectUuid,
                binding: { kind: 'connection', warehouseConnectionUuid: null },
            },
            connectionContextFromUser(
                { userUuid: user.userUuid, isRegisteredUser: true },
                {
                    organizationUuid,
                    queryContext,
                    surface:
                        querySurface === undefined
                            ? undefined
                            : connectionSurfaceFromQuerySurface(
                                  querySurface,
                                  queryContext,
                              ),
                },
            ),
            async ({ warehouseClient, warehouseCredentials: credentials }) => {
                const queryTags: RunQueryTags = withAgentMarkerTag({
                    organization_uuid: user.organizationUuid,
                    project_uuid: projectUuid,
                    user_uuid: user.userUuid,
                    query_context: queryContext,
                });

                let database =
                    databaseName ??
                    ProjectService.getWarehouseDatabase(credentials);
                if (database === undefined) {
                    throw new NotFoundError(
                        'Database not found in warehouse credentials',
                    );
                }
                if (credentials.type === WarehouseTypes.SNOWFLAKE) {
                    // TODO: credentials returning a lower case database name for snowflake (bug) - this hack works for unquoted database names
                    database = database.toUpperCase();
                }
                if (!schemaName) {
                    throw new ParameterError('Schema name is required');
                }
                if (!tableName) {
                    throw new ParameterError('Table name is required');
                }

                const result = await fn({
                    warehouseClient,
                    warehouseType: credentials.type,
                    table: { tableName, schemaName, database },
                    queryTags,
                });
                if (agentExecutionContext.getStore()?.agentConnectionExecution)
                    await this.assertConnectionDiscovery(user, projectUuid);
                return result;
            },
        );
    }

    private async getConnectionSqlRunnerContext(
        account: RegisteredAccount,
        projectUuid: string,
        warehouseConnectionUuid: string,
        metadata?: Record<string, unknown>,
        context?: QueryExecutionContext,
    ) {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SqlRunner', {
                    organizationUuid,
                    projectUuid,
                    ...(metadata ? { metadata } : {}),
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (
            (await this.projectModel.getConnectionRoute(projectUuid, {
                kind: 'connection',
                warehouseConnectionUuid,
            })) !== 'multi'
        ) {
            throw new SingleConnectionProjectError();
        }
        const project =
            await this.warehouseConnectionModel.getProject(projectUuid);
        const connection = await this.warehouseConnectionModel.get(
            project,
            warehouseConnectionUuid,
        );
        const connectionContext = connectionContextFromUser(
            { userUuid: account.user.userUuid, isRegisteredUser: true },
            { organizationUuid, queryContext: context ?? null },
        );
        const resolution =
            await this.warehouseClientFactory.resolveWarehouseCredentials(
                {
                    kind: 'binding',
                    projectUuid,
                    binding: {
                        kind: 'connection',
                        warehouseConnectionUuid:
                            connection.warehouseConnectionUuid,
                    },
                },
                connectionContext,
            );
        return {
            connection,
            resolution,
            credentials: resolution.warehouseCredentials,
            organizationUuid,
            connectionContext,
        };
    }

    private async withConnectionWarehouseClient<T>(
        projectUuid: string,
        resolution: ResolvedWarehouseConnection,
        run: (warehouseClient: WarehouseClient) => Promise<T>,
        connectionContext: ConnectionContext,
        context: QueryExecutionContext = QueryExecutionContext.SQL_RUNNER,
    ): Promise<T> {
        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'resolved',
                projectUuid,
                credentials: resolution.warehouseCredentials,
                aiPlan: null,
                warehouseConnectionUuid: resolution.warehouseConnectionUuid,
                connectionRoute: resolution.connectionRoute,
            },
            { ...connectionContext, queryContext: context },
            ({ warehouseClient }) => run(warehouseClient),
        );
    }

    private async listConnectionSqlRunnerDatabases(
        projectUuid: string,
        connection: WarehouseConnection,
        resolution: ResolvedWarehouseConnection,
        connectionContext: ConnectionContext,
        context: QueryExecutionContext = QueryExecutionContext.SQL_RUNNER,
    ): Promise<WarehouseDatabaseListing> {
        return listConnectionDatabases({
            connection,
            credentials: resolution.warehouseCredentials,
            listAllDatabases: () =>
                this.withConnectionWarehouseClient(
                    projectUuid,
                    resolution,
                    (warehouseClient) =>
                        warehouseClient.listDatabases(
                            withAgentMarkerTag({ query_context: context }),
                        ),
                    connectionContext,
                    context,
                ),
        });
    }

    async getSqlRunnerConnections(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<SqlRunnerWarehouseConnection[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SqlRunner', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (
            (await this.projectModel.getConnectionRoute(projectUuid, {
                kind: 'connection',
                warehouseConnectionUuid: null,
            })) !== 'multi'
        ) {
            throw new SingleConnectionProjectError();
        }
        const project =
            await this.warehouseConnectionModel.getProject(projectUuid);
        const connections = await this.warehouseConnectionModel.list(project);
        return connections.map(
            ({ warehouseConnectionUuid, name, isOriginal, warehouseType }) => ({
                warehouseConnectionUuid,
                name,
                isOriginal,
                warehouseType,
            }),
        );
    }

    async getConnectionDatabases(
        account: RegisteredAccount,
        projectUuid: string,
        warehouseConnectionUuid: string,
        context?: QueryExecutionContext,
    ): Promise<WarehouseDatabaseListing> {
        const {
            connection,
            credentials,
            resolution,
            organizationUuid,
            connectionContext,
        } = await this.getConnectionSqlRunnerContext(
            account,
            projectUuid,
            warehouseConnectionUuid,
            undefined,
            context,
        );
        const connectionAnalytics = await this.getConnectionAnalyticsProperties(
            {
                projectUuid,
                warehouseConnectionUuid: connection.warehouseConnectionUuid,
                warehouseType: credentials.type,
            },
        );
        const properties = {
            organizationId: organizationUuid,
            projectId: projectUuid,
            ...connectionAnalytics,
            entryPoint: 'sql_runner_sidebar' as const,
        };
        try {
            const listing = await this.listConnectionSqlRunnerDatabases(
                projectUuid,
                connection,
                resolution,
                connectionContext,
                context,
            );
            trackSafely(() => {
                this.analytics.trackAccount(account, {
                    event: 'sql_runner.database_list_succeeded',
                    properties: {
                        ...properties,
                        databaseCount: listing.databases.length,
                        truncated: listing.truncated,
                        limit: listing.limit,
                    },
                });
            });
            return listing;
        } catch (error) {
            trackSafely(() => {
                this.analytics.trackAccount(account, {
                    event: 'sql_runner.database_list_failed',
                    properties: {
                        ...properties,
                        reason: getDatabaseListFailureReason(
                            error,
                            credentials.type,
                        ),
                    },
                });
            });
            throw error;
        }
    }

    async getConnectionTables(
        account: RegisteredAccount,
        projectUuid: string,
        warehouseConnectionUuid: string,
        listedDatabaseName: string,
        context?: QueryExecutionContext,
    ): Promise<WarehouseTablesCatalog> {
        const { connection, credentials, resolution, connectionContext } =
            await this.getConnectionSqlRunnerContext(
                account,
                projectUuid,
                warehouseConnectionUuid,
                undefined,
                context,
            );
        const listedDatabase = findListedDatabase(
            await this.listConnectionSqlRunnerDatabases(
                projectUuid,
                connection,
                resolution,
                connectionContext,
                context,
            ),
            listedDatabaseName,
        );
        const scope = {
            projectUuid,
            warehouseConnectionUuid: connection.warehouseConnectionUuid,
            userWarehouseCredentialsUuid:
                credentials.userWarehouseCredentialsUuid ?? null,
        };
        const cached = await this.warehouseConnectionTablesModel.getTables(
            scope,
            listedDatabase.name,
        );
        if (cached) return cached;

        const warehouseTables = await this.withConnectionWarehouseClient(
            projectUuid,
            resolution,
            (warehouseClient) =>
                supportsConnectionDatabaseListing(credentials.type)
                    ? warehouseClient.getTablesForDatabase(
                          listedDatabase,
                          withAgentMarkerTag({
                              query_context:
                                  context ?? QueryExecutionContext.SQL_RUNNER,
                          }),
                      )
                    : warehouseClient.getAllTables(
                          undefined,
                          withAgentMarkerTag({
                              query_context:
                                  context ?? QueryExecutionContext.SQL_RUNNER,
                          }),
                      ),
            connectionContext,
            context,
        );
        await this.warehouseConnectionTablesModel.replaceTables(
            scope,
            listedDatabase.name,
            warehouseTables,
        );
        return WarehouseAvailableTablesModel.toWarehouseCatalog(
            warehouseTables.map((table) => ({
                ...table,
                partition_column: table.partitionColumn || null,
                table_type: table.tableType,
            })),
        );
    }

    async refreshConnectionTables(
        account: RegisteredAccount,
        projectUuid: string,
        warehouseConnectionUuid: string,
        context?: QueryExecutionContext,
    ): Promise<void> {
        const { connection, credentials } =
            await this.getConnectionSqlRunnerContext(
                account,
                projectUuid,
                warehouseConnectionUuid,
                undefined,
                context,
            );
        await this.warehouseConnectionTablesModel.clearTables({
            projectUuid,
            warehouseConnectionUuid: connection.warehouseConnectionUuid,
            userWarehouseCredentialsUuid:
                credentials.userWarehouseCredentialsUuid ?? null,
        });
    }

    async getConnectionTableFields(
        account: RegisteredAccount,
        projectUuid: string,
        warehouseConnectionUuid: string,
        {
            databaseName,
            schemaName,
            tableName,
        }: { databaseName: string; schemaName: string; tableName: string },
        queryContext: QueryExecutionContext = QueryExecutionContext.SQL_RUNNER,
    ): Promise<WarehouseTableSchema> {
        const { connection, credentials, resolution, connectionContext } =
            await this.getConnectionSqlRunnerContext(
                account,
                projectUuid,
                warehouseConnectionUuid,
                { tableName, schemaName, databaseName, queryContext },
                queryContext,
            );
        const listedDatabase = findListedCatalogDatabase(
            await this.listConnectionSqlRunnerDatabases(
                projectUuid,
                connection,
                resolution,
                connectionContext,
                queryContext,
            ),
            databaseName,
            credentials.type,
        );
        const queryTags: RunQueryTags = withAgentMarkerTag({
            organization_uuid: account.organization.organizationUuid,
            project_uuid: projectUuid,
            user_uuid: account.user.userUuid,
            query_context: queryContext,
        });
        const listedDatabaseCredentials = credentialsForListedDatabase(
            credentials,
            listedDatabase,
        );
        try {
            const warehouseCatalog = await this.withConnectionWarehouseClient(
                projectUuid,
                {
                    ...resolution,
                    warehouseCredentials: listedDatabaseCredentials,
                },
                (warehouseClient) =>
                    warehouseClient.getFields(
                        tableName,
                        schemaName,
                        databaseName,
                        queryTags,
                    ),
                connectionContext,
                queryContext,
            );
            const catalogDatabase =
                (credentials.type === WarehouseTypes.SNOWFLAKE &&
                !Object.hasOwn(warehouseCatalog, databaseName)
                    ? Object.keys(warehouseCatalog).find(
                          (key) =>
                              key.toLowerCase() === databaseName.toLowerCase(),
                      )
                    : undefined) ?? databaseName;
            const fields =
                warehouseCatalog[catalogDatabase]?.[schemaName]?.[tableName];
            if (!fields) throw new NotFoundError('Table not found');
            return fields;
        } catch (error) {
            this.logger.error('Error fetching connection warehouse fields', {
                error: getErrorMessage(error),
            });
            if (error instanceof WarehouseConnectionError) throw error;
            throw new NotFoundError(
                `Could not find table "${tableName}" in schema "${schemaName}" of database "${databaseName}". Please verify the table exists and you have access to it.`,
            );
        }
    }

    async getTablesConfiguration(
        account: Account,
        projectUuid: string,
    ): Promise<TablesConfiguration> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            ProjectService.isChartEmbed(account) ||
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        return this.projectModel.getTablesConfiguration(projectUuid);
    }

    async updateTablesConfiguration(
        user: SessionUser,
        projectUuid: string,
        data: TablesConfiguration,
    ): Promise<TablesConfiguration> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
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
        await this.projectModel.updateTablesConfiguration(projectUuid, data);
        this.analytics.track({
            event: 'project_tables_configuration.updated',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                project_table_selection_type: data.tableSelection.type,
            },
        });
        return this.projectModel.getTablesConfiguration(projectUuid);
    }

    async getProjectPreviewExpirationSettings(
        user: SessionUser,
        projectUuid: string,
    ): Promise<{
        projectUuid: string;
        defaultPreviewExpirationHours: number;
        maxPreviewExpirationHours: number;
    }> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const settings =
            await this.projectModel.getPreviewExpirationSettings(projectUuid);
        return { projectUuid, ...settings };
    }

    async updateProjectPreviewExpirationSettings(
        user: SessionUser,
        projectUuid: string,
        settings: {
            defaultPreviewExpirationHours: number;
            maxPreviewExpirationHours: number;
        },
    ): Promise<{
        projectUuid: string;
        defaultPreviewExpirationHours: number;
        maxPreviewExpirationHours: number;
    }> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const { defaultPreviewExpirationHours, maxPreviewExpirationHours } =
            settings;
        if (
            !Number.isInteger(defaultPreviewExpirationHours) ||
            !Number.isInteger(maxPreviewExpirationHours)
        ) {
            throw new ParameterError(
                'Preview expiration hours must be whole numbers',
            );
        }
        if (
            defaultPreviewExpirationHours < 1 ||
            maxPreviewExpirationHours < 1
        ) {
            throw new ParameterError(
                'Preview expiration hours must be at least 1',
            );
        }
        if (defaultPreviewExpirationHours > maxPreviewExpirationHours) {
            throw new ParameterError(
                'Default preview expiration cannot exceed the maximum',
            );
        }
        await this.projectModel.updatePreviewExpirationSettings(projectUuid, {
            defaultPreviewExpirationHours,
            maxPreviewExpirationHours,
        });
        const persisted =
            await this.projectModel.getPreviewExpirationSettings(projectUuid);
        return { projectUuid, ...persisted };
    }

    async getProjectResultsCacheSettings(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ResultsCacheProjectSettings> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return this.buildResultsCacheProjectSettings(projectUuid);
    }

    async updateProjectResultsCacheSettings(
        user: SessionUser,
        projectUuid: string,
        settings: UpdateResultsCacheProjectSettings,
    ): Promise<ResultsCacheProjectSettings> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const { cacheEnabled, cacheTtlSeconds } = settings;
        if (cacheEnabled === undefined && cacheTtlSeconds === undefined) {
            throw new ParameterError('No results cache settings to update');
        }
        if (cacheEnabled !== undefined && typeof cacheEnabled !== 'boolean') {
            throw new ParameterError('cacheEnabled must be true or false');
        }
        const current =
            await this.projectModel.getResultsCacheSettings(projectUuid);
        const cacheEnabledChanged =
            cacheEnabled !== undefined && cacheEnabled !== current.cacheEnabled;
        if (cacheEnabledChanged) {
            if (current.cacheEnabledSetByInstance) {
                throw new ForbiddenError(
                    'Results caching is set for every project by the RESULTS_CACHE_ENABLED environment variable',
                );
            }
            // Turning caching on or off clears the cache, so it needs the same access as clearing it
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('Project', { organizationUuid, projectUuid }),
                )
            ) {
                throw new ForbiddenError(
                    'Only project admins can turn results caching on or off',
                );
            }
        }
        if (cacheTtlSeconds !== undefined && cacheTtlSeconds !== null) {
            if (!Number.isInteger(cacheTtlSeconds)) {
                throw new ParameterError(
                    'Cache duration must be a whole number of seconds',
                );
            }
            if (
                cacheTtlSeconds < MIN_RESULTS_CACHE_TTL_SECONDS ||
                cacheTtlSeconds > MAX_RESULTS_CACHE_TTL_SECONDS
            ) {
                throw new ParameterError(
                    `Cache duration must be between ${MIN_RESULTS_CACHE_TTL_SECONDS} and ${MAX_RESULTS_CACHE_TTL_SECONDS} seconds (30 days)`,
                );
            }
        }
        if (cacheEnabledChanged || cacheTtlSeconds !== undefined) {
            await this.projectModel.updateResultsCacheSettings(projectUuid, {
                cacheEnabled: cacheEnabledChanged ? cacheEnabled : undefined,
                cacheTtlSeconds,
            });
        }
        if (cacheEnabledChanged) {
            this.analytics.track({
                event: 'results_cache.toggled',
                userId: user.userUuid,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    enabled: cacheEnabled === true,
                },
            });
        }
        if (
            cacheTtlSeconds !== undefined &&
            cacheTtlSeconds !== current.cacheTtlSeconds
        ) {
            this.analytics.track({
                event: 'results_cache.ttl_updated',
                userId: user.userUuid,
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    ttlSeconds: cacheTtlSeconds,
                    previousTtlSeconds: current.cacheTtlSeconds,
                },
            });
        }
        return this.buildResultsCacheProjectSettings(projectUuid);
    }

    async getProjectResultsCacheStatus(
        account: Account,
        projectUuid: UUID,
    ): Promise<ResultsCacheStatus> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        const { enabled } =
            await this.projectModel.getResultsCacheState(projectUuid);
        return { enabled };
    }

    private async buildResultsCacheProjectSettings(
        projectUuid: string,
    ): Promise<ResultsCacheProjectSettings> {
        const {
            cacheEnabled,
            cacheEnabledSetByInstance,
            cacheTtlSeconds,
            lastInvalidatedAt,
            clearCron,
            clearNextRunAt,
            schedulerTimezone,
        } = await this.projectModel.getResultsCacheSettings(projectUuid);
        return {
            projectUuid,
            cacheEnabled,
            cacheEnabledSetByInstance,
            cacheTtlSeconds,
            instanceDefaultTtlSeconds:
                this.lightdashConfig.results.cacheStateTimeSeconds,
            lastInvalidatedAt,
            clearSchedule: clearCron
                ? {
                      cron: clearCron,
                      enabled: clearNextRunAt !== null,
                      nextRunAt: clearNextRunAt,
                  }
                : null,
            schedulerTimezone,
        };
    }

    private async assertCanManageResultsCache(
        user: SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid };
    }

    protected async assertCanInvalidateResultsCache(
        user: SessionUser,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        const { organizationUuid } = await this.assertCanManageResultsCache(
            user,
            projectUuid,
        );
        const { enabled } =
            await this.projectModel.getResultsCacheState(projectUuid);
        if (!enabled) {
            throw new ForbiddenError('Results caching is not enabled');
        }
        return { organizationUuid };
    }

    async invalidateProjectResultsCache(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ResultsCacheInvalidation> {
        const { organizationUuid } = await this.assertCanInvalidateResultsCache(
            user,
            projectUuid,
        );
        const { invalidatedAt } =
            await this.projectModel.invalidateResultsCache(projectUuid);
        this.analytics.track({
            event: 'results_cache.invalidated',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                scope: 'project',
                contentUuid: null,
            },
        });
        return { projectUuid, invalidatedAt };
    }

    async updateProjectResultsCacheClearSchedule(
        user: SessionUser,
        projectUuid: string,
        { cron, enabled }: UpdateResultsCacheClearSchedule,
    ): Promise<ResultsCacheProjectSettings> {
        const { organizationUuid } = await this.assertCanManageResultsCache(
            user,
            projectUuid,
        );
        if (enabled) {
            const { enabled: cacheEnabled } =
                await this.projectModel.getResultsCacheState(projectUuid);
            if (!cacheEnabled) {
                throw new ParameterError(
                    'Turn on results caching before scheduling cache clears',
                );
            }
        }
        if (parseResultsCacheClearCron(cron) === null) {
            throw new ParameterError(
                'Schedule must run daily or weekly at one or more hours, on the hour',
            );
        }
        const { schedulerTimezone } =
            await this.projectModel.getResultsCacheSettings(projectUuid);
        await this.projectModel.updateResultsCacheClearSchedule(projectUuid, {
            cron,
            nextRunAt: enabled
                ? getNextResultsCacheClearAt(
                      cron,
                      schedulerTimezone,
                      new Date(),
                  )
                : null,
        });
        this.analytics.track({
            event: 'results_cache.clear_schedule_updated',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                enabled,
                cron,
            },
        });
        return this.buildResultsCacheProjectSettings(projectUuid);
    }

    /** Runs from the hourly scheduler task. A failed project stays due and retries on the next sweep. */
    async clearDueResultsCaches(now: Date = new Date()): Promise<void> {
        const dueClears = await this.projectModel.getDueResultsCacheClears(now);
        await Promise.all(
            dueClears.map(async (due) => {
                try {
                    const clear = due.cacheEnabled;
                    const claimed =
                        await this.projectModel.claimDueResultsCacheClear(
                            due.projectUuid,
                            {
                                expectedNextRunAt: due.nextRunAt,
                                nextRunAt: getNextResultsCacheClearAt(
                                    due.cron,
                                    due.schedulerTimezone,
                                    now,
                                ),
                                clear,
                            },
                        );
                    if (claimed && clear) {
                        this.analytics.track({
                            event: 'results_cache.invalidated',
                            userId: ANONYMOUS_TRACKING_UUID,
                            properties: {
                                organizationId: due.organizationUuid,
                                projectId: due.projectUuid,
                                scope: 'project',
                                contentUuid: null,
                                trigger: 'schedule',
                            },
                        });
                    }
                } catch (error) {
                    this.logger.error(
                        `Failed to run scheduled results cache clear for project ${due.projectUuid}: ${getErrorMessage(error)}`,
                    );
                }
            }),
        );
    }

    async updatePreviewExpiresAt(
        user: SessionUser,
        projectUuid: string,
        expiresInHours?: number,
    ): Promise<PreviewExpiresAt> {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                    type: project.type,
                    createdByUserUuid: project.createdByUserUuid,
                    upstreamProjectUuid: project.upstreamProjectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (project.type !== ProjectType.PREVIEW) {
            throw new ParameterError(
                'Expiration can only be updated on preview projects',
            );
        }
        if (
            expiresInHours !== undefined &&
            (!Number.isInteger(expiresInHours) || expiresInHours < 1)
        ) {
            throw new ParameterError(
                'expiresInHours must be a whole number of at least 1',
            );
        }
        const expiresAt = await this.getPreviewExpiresAt(
            ProjectType.PREVIEW,
            project.upstreamProjectUuid,
            expiresInHours,
        );
        if (expiresAt === null) {
            throw new UnexpectedServerError(
                'Failed to compute preview expiration',
            );
        }
        await this.projectModel.updateExpiresAt(projectUuid, expiresAt);
        return { projectUuid, expiresAt };
    }

    async getFilterableDimensionsForExplore(
        projectUuid: string,
        explore: Explore,
    ): Promise<FilterableDimension[]> {
        const filters = getDimensions(explore).filter(
            (field) => isFilterableDimension(field) && !field.hidden,
        );
        if (!filters.some((field) => field.timeInterval === TimeFrames.WEEK)) {
            return filters;
        }

        const settings = await this.getWarehouseSqlBuilderSettings(
            projectUuid,
            {
                kind: 'explore',
                exploreName: explore.name,
            },
        );
        const warehouseType =
            explore.type === ExploreType.EXTERNAL_SOURCE
                ? WarehouseTypes.DUCKDB
                : settings.type;
        const filterStartOfWeek =
            settings.startOfWeek ?? getDefaultStartOfWeek(warehouseType);

        return filters.map((field) =>
            field.timeInterval === TimeFrames.WEEK
                ? { ...field, filterStartOfWeek }
                : field,
        );
    }

    async getAvailableFiltersForSavedQuery(
        account: Account,
        savedChartUuid: string,
    ): Promise<FilterableDimension[]> {
        return traceSpan(
            {
                op: 'projectService.getAvailableFiltersForSavedQuery',
                name: 'ProjectService.getAvailableFiltersForSavedQuery',
            },
            async () => {
                const [savedChart] =
                    await this.savedChartModel.getInfoForAvailableFilters([
                        savedChartUuid,
                    ]);

                const spaceCtx =
                    await this.spacePermissionService.resolveAccess(
                        account.user.id,
                        {
                            type: 'chart',
                            chartUuid: savedChart.uuid,
                            dashboardUuid: savedChart.dashboardUuid,
                            spaceUuid: savedChart.spaceUuid,
                        },
                    );

                const auditedAbility = this.createAuditedAbility(account);
                if (
                    auditedAbility.cannot(
                        'view',
                        subject('SavedChart', {
                            organizationUuid: spaceCtx.organizationUuid,
                            projectUuid: spaceCtx.projectUuid,
                            inheritsFromOrgOrProject:
                                spaceCtx.inheritsFromOrgOrProject,
                            access: spaceCtx.access,
                            metadata: {
                                savedChartUuid,
                                savedChartName: savedChart.name,
                            },
                        }),
                    )
                ) {
                    throw new ForbiddenError();
                }

                const explore = await this.getExplore(
                    account,
                    savedChart.projectUuid,
                    savedChart.tableName,
                );

                const filters = await this.getFilterableDimensionsForExplore(
                    savedChart.projectUuid,
                    explore,
                );
                return this.cannotViewEmbedCompiledSql(
                    account,
                    savedChart.projectUuid,
                )
                    ? filters.map(redactFieldSql)
                    : filters;
            },
        );
    }

    /** `composerSources` are composer charts the caller already authorized, each with its semantic-layer nodes' explores. */
    async getAvailableFiltersForSavedQueries(
        account: Account,
        tiles: DashboardAvailableFiltersTile[],
        composerSources: ComposerAvailableFilterSource[] = [],
    ): Promise<DashboardAvailableFilters> {
        type ChartFilters = {
            uuid: string;
            filters: FilterableDimension[];
            metricFilters: Metric[];
            hiddenFieldIds: string[];
            customDimensions: CustomSqlDimension[];
            merge: {
                sources: StoredMergeSources;
                exploresByName: Record<string, Explore>;
                filterableFieldsByExplore: Record<
                    string,
                    FilterableDimension[]
                >;
            } | null;
        };

        let allFilters: ChartFilters[] = [];
        let shouldRedactSql = false;

        allFilters = await traceSpan(
            {
                op: 'projectService.getAvailableFiltersForSavedQueries',
                name: 'ProjectService.getAvailableFiltersForSavedQueries',
            },
            async () => {
                const savedQueryUuids = tiles.flatMap((tile) =>
                    isComposerChartTileRequest(tile)
                        ? []
                        : [tile.savedChartUuid],
                );

                const savedCharts =
                    savedQueryUuids.length > 0
                        ? await this.savedChartModel.getInfoForAvailableFilters(
                              savedQueryUuids,
                          )
                        : [];

                const projectUuid =
                    savedCharts[0]?.projectUuid ??
                    composerSources[0]?.projectUuid;
                if (projectUuid === undefined) {
                    return [];
                }

                const savedChartsByUuid = new Map(
                    savedCharts.map((chart) => [chart.uuid, chart]),
                );

                const [chartContexts, exploresMap] = await Promise.all([
                    this.spacePermissionService.resolveAccessBatch(
                        account.user.id,
                        savedCharts.map((chart) => ({
                            type: 'chart' as const,
                            chartUuid: chart.uuid,
                            dashboardUuid: chart.dashboardUuid,
                            spaceUuid: chart.spaceUuid,
                        })),
                    ),
                    this.findExplores({
                        account,
                        projectUuid, // TODO: route should be updated to be project/dashboard specific. For now we pick it from first chart as they all should be from the same project
                        exploreNames: uniq(
                            [...savedCharts, ...composerSources].flatMap(
                                (chart) => chart.exploreNames,
                            ),
                        ),
                        organizationUuid: account.organization.organizationUuid,
                        // A tile the viewer can't access offers no filters; the others still do.
                        omitDeniedExplores: true,
                    }),
                ]);

                const chartsWithSpaceContext = chartContexts.flatMap(
                    ({ target, context: spaceCtx }) => {
                        if (!spaceCtx) {
                            return [];
                        }
                        const savedChart = savedChartsByUuid.get(
                            target.chartUuid,
                        );
                        return savedChart ? [{ savedChart, spaceCtx }] : [];
                    },
                );
                const auditedAbility = this.createAuditedAbility(account);
                const accessResults = auditedAbility.canBulk(
                    'view',
                    chartsWithSpaceContext.map(({ savedChart, spaceCtx }) =>
                        subject('SavedChart', {
                            organizationUuid: spaceCtx.organizationUuid,
                            projectUuid: spaceCtx.projectUuid,
                            inheritsFromOrgOrProject:
                                spaceCtx.inheritsFromOrgOrProject,
                            access: spaceCtx.access,
                            metadata: {
                                savedChartUuid: savedChart.uuid,
                                savedChartName: savedChart.name,
                            },
                        }),
                    ),
                );
                const chartAccess = new Map([
                    ...chartsWithSpaceContext.map(
                        ({ savedChart }, index) =>
                            [savedChart.uuid, accessResults[index]] as const,
                    ),
                    ...composerSources.map(({ uuid }) => [uuid, true] as const),
                ]);
                shouldRedactSql = this.cannotViewEmbedCompiledSql(
                    account,
                    projectUuid,
                );

                const filterSources = [...savedCharts, ...composerSources];
                const filtersByExplore = new Map<
                    string,
                    Promise<FilterableDimension[]>
                >();
                return Promise.all(
                    filterSources.map(async (savedChart) => {
                        if (!chartAccess.get(savedChart.uuid)) {
                            return {
                                uuid: savedChart.uuid,
                                filters: [],
                                metricFilters: [],
                                hiddenFieldIds: [],
                                customDimensions: [],
                                merge: null,
                            };
                        }

                        // A merged chart filters on the fields of every query it merges
                        const explores = savedChart.exploreNames.flatMap(
                            (exploreName) => {
                                const cachedExplore = exploresMap[exploreName];
                                if (
                                    !cachedExplore ||
                                    isExploreError(cachedExplore)
                                ) {
                                    return [];
                                }
                                return [
                                    {
                                        exploreName,
                                        explore: shouldRedactSql
                                            ? redactExploreSql(cachedExplore)
                                            : cachedExplore,
                                    },
                                ];
                            },
                        );
                        const filters = await Promise.all(
                            explores.map(({ exploreName, explore }) => {
                                const filtersPromise =
                                    filtersByExplore.get(exploreName) ??
                                    this.getFilterableDimensionsForExplore(
                                        savedChart.projectUuid,
                                        explore,
                                    );
                                filtersByExplore.set(
                                    exploreName,
                                    filtersPromise,
                                );
                                return filtersPromise;
                            }),
                        );
                        const metricFilters = explores.flatMap(({ explore }) =>
                            getMetrics(explore).filter(
                                (field) => !field.hidden,
                            ),
                        );
                        const hiddenFieldIds = explores.flatMap(({ explore }) =>
                            getHiddenFilterableFieldIds(explore),
                        );
                        const mergeSources =
                            savedChartsByUuid.get(savedChart.uuid)
                                ?.mergeSources ?? null;
                        const customDimensions =
                            savedChartsByUuid.get(savedChart.uuid)
                                ?.customSqlDimensions ?? [];

                        return {
                            uuid: savedChart.uuid,
                            filters: uniqBy(
                                filters.flat(),
                                getDashboardFilterableFieldKey,
                            ),
                            metricFilters: uniqBy(
                                metricFilters,
                                getDashboardFilterableFieldKey,
                            ),
                            hiddenFieldIds,
                            customDimensions,
                            merge:
                                mergeSources === null
                                    ? null
                                    : {
                                          sources: mergeSources,
                                          exploresByName: Object.fromEntries(
                                              explores.map(
                                                  ({
                                                      exploreName,
                                                      explore,
                                                  }) => [exploreName, explore],
                                              ),
                                          ),
                                          filterableFieldsByExplore:
                                              Object.fromEntries(
                                                  explores.map(
                                                      (
                                                          { exploreName },
                                                          index,
                                                      ) => [
                                                          exploreName,
                                                          filters[index],
                                                      ],
                                                  ),
                                              ),
                                      },
                        };
                    }),
                );
            },
        );
        const chartUuidOf = (tile: DashboardAvailableFiltersTile) =>
            isComposerChartTileRequest(tile)
                ? tile.composerChartUuid
                : tile.savedChartUuid;

        // Explores that relabel a shared join alias keep their own entries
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

        const allFilterableMetrics: Metric[] = [];
        const metricIndexMap: Record<string, number> = {};

        allFilters.forEach((filterSet) => {
            filterSet.metricFilters.forEach((metric) => {
                const fieldId = getDashboardFilterableFieldKey(metric);
                if (!(fieldId in metricIndexMap)) {
                    metricIndexMap[fieldId] = allFilterableMetrics.length;
                    allFilterableMetrics.push(metric);
                }
            });
        });

        const savedQueryFilters = tiles.reduce<
            DashboardAvailableFilters['savedQueryFilters']
        >((acc, tile) => {
            const filterResult = allFilters.find(
                (result) => result.uuid === chartUuidOf(tile),
            );
            if (!filterResult || !filterResult.filters.length) return acc;

            const filterIndexes = filterResult.filters.map(
                (filter) =>
                    filterIndexMap[getDashboardFilterableFieldKey(filter)],
            );
            return {
                ...acc,
                [tile.tileUuid]: filterIndexes,
            };
        }, {});

        const savedQueryMetricFilters = tiles.reduce<
            DashboardAvailableFilters['savedQueryMetricFilters']
        >((acc, tile) => {
            const filterResult = allFilters.find(
                (result) => result.uuid === chartUuidOf(tile),
            );
            if (!filterResult || !filterResult.metricFilters.length) return acc;

            const metricIndexes = filterResult.metricFilters.map(
                (metric) =>
                    metricIndexMap[getDashboardFilterableFieldKey(metric)],
            );
            return {
                ...acc,
                [tile.tileUuid]: metricIndexes,
            };
        }, {});

        const sourcesByTile = getSourcesByTile({
            tiles: tiles.map((tile) => {
                const merge = allFilters.find(
                    (result) => result.uuid === chartUuidOf(tile),
                )?.merge;
                return {
                    tileUuid: tile.tileUuid,
                    mergeSources: merge?.sources ?? null,
                    exploresByName: merge?.exploresByName ?? {},
                    filterableFieldsByExplore:
                        merge?.filterableFieldsByExplore ?? {},
                };
            }),
            filterIndexMap,
        });

        return {
            savedQueryFilters,
            allFilterableFields,
            allFilterableMetrics,
            savedQueryMetricFilters,
            sourcesByTile,
            ...getAvailableCustomDimensionFilters(
                tiles.map((tile) => ({
                    tileUuid: tile.tileUuid,
                    customDimensions:
                        allFilters.find(
                            (result) => result.uuid === chartUuidOf(tile),
                        )?.customDimensions ?? [],
                })),
                shouldRedactSql,
            ),
            hiddenFilterableFieldIds: Array.from(
                new Set(
                    allFilters.flatMap(({ hiddenFieldIds }) => hiddenFieldIds),
                ),
            ),
        };
    }

    async hasSavedCharts(
        user: SessionUser,
        projectUuid: string,
    ): Promise<boolean> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        try {
            const charts = await this.contentModel.findSummaryContents(
                {
                    projectUuids: [projectUuid],
                    contentTypes: [ContentType.CHART],
                    chart: {
                        sources: [ChartSourceType.DBT_EXPLORE],
                    },
                },
                {},
                {
                    pageSize: 1,
                    page: 1,
                },
            );
            return charts.data.length > 0;
        } catch (e: AnyType) {
            return false;
        }
    }

    /** @deprecated Only used by the deprecated project access endpoint; use RolesService.getProjectRoleAssignments instead. */
    async getProjectMemberAccess(
        user: SessionUser,
        projectUuid: string,
        userUuid: string,
    ): Promise<ProjectMemberProfile> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { userUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const projectMemberProfile =
            await this.projectModel.getProjectMemberAccess(
                projectUuid,
                userUuid,
            );
        if (projectMemberProfile !== undefined) {
            return projectMemberProfile;
        }
        throw new NotFoundError(
            `User UUID ${userUuid} is not found in project ${projectUuid}`,
        );
    }

    async getProjectAccess(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ProjectMemberProfile[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const members = await this.projectModel.getProjectAccess(projectUuid);
        // Emails are only for users who manage project access (the same check
        // as granting, updating and revoking it). Everyone else who can view
        // the project still gets the list, without emails.
        if (
            auditedAbility.can(
                'manage',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            return members;
        }
        return members.map((member) => ({ ...member, email: '' }));
    }

    async createProjectAccess(
        user: SessionUser,
        projectUuid: string,
        data: CreateProjectMember,
    ): Promise<void> {
        await assertHumanOnlyMutation({
            organizationUuid: user.organizationUuid,
            ability: user.ability,
            oauth: false,
            database: this.groupsModel.database,
            featureFlagModel: this.featureFlagModel,
        });
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { role: data.role },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.projectModel.createProjectAccess(
            projectUuid,
            data.email,
            data.role,
        );
        const project = await this.projectModel.getSummary(projectUuid);
        const projectUrl = new URL(
            `/projects/${projectUuid}/home`,
            this.lightdashConfig.siteUrl,
        ).href;

        if (data.sendEmail)
            await this.emailClient.sendProjectAccessEmail(
                user,
                data,
                project.name,
                projectUrl,
            );
    }

    /** @deprecated Only used by the deprecated project access endpoint; use RolesService.upsertProjectUserRoleAssignment instead. */
    async updateProjectAccess(
        user: SessionUser,
        projectUuid: string,
        userUuid: string,
        data: UpdateProjectMember,
    ): Promise<void> {
        await assertHumanOnlyMutation({
            organizationUuid: user.organizationUuid,
            ability: user.ability,
            oauth: false,
            database: this.groupsModel.database,
            featureFlagModel: this.featureFlagModel,
        });
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { userUuid, role: data.role },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.projectModel.updateProjectAccess(
            projectUuid,
            userUuid,
            data.role,
        );
    }

    async updateMetadata(
        user: SessionUser,
        projectUuid: string,
        data: UpdateMetadata,
    ): Promise<void> {
        const { organizationUuid, type } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const isPreview = type === ProjectType.PREVIEW;
        if (data.upstreamProjectUuid) {
            if (data.upstreamProjectUuid === projectUuid) {
                throw new ParameterError(
                    'A project cannot be its own upstream project',
                );
            }
            const upstream = await this.getViewableUpstreamProject(
                user,
                organizationUuid,
                data.upstreamProjectUuid,
            );
            // Pointing a preview at the training project would dress it up
            // as a training copy; only the training service makes those.
            if (upstream.type === ProjectType.TRAINING) {
                throw new ForbiddenError(
                    'A preview cannot be re-parented to the training project',
                );
            }
            // Linking a preview needs the same access as creating a preview
            // of that project.
            if (isPreview) {
                await this.validateProjectCreationPermissions(user, {
                    type: ProjectType.PREVIEW,
                    upstreamProjectUuid: upstream.projectUuid,
                });
            }
        }

        await this.projectModel.updateMetadata(projectUuid, data);

        if (isPreview && data.upstreamProjectUuid) {
            await this.recordPreviewCredentialOwnership({
                previewProjectUuid: projectUuid,
                upstreamProjectUuid: data.upstreamProjectUuid,
            });
        }
    }

    async updateDefaultUserSpaces(
        user: SessionUser,
        projectUuid: string,
        data: UpdateDefaultUserSpaces,
    ): Promise<void> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.projectModel.updateDefaultUserSpaces(
            projectUuid,
            data.hasDefaultUserSpaces,
        );

        this.analytics.track({
            event: 'default_user_spaces.updated',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                hasDefaultUserSpaces: data.hasDefaultUserSpaces,
            },
        });

        if (data.hasDefaultUserSpaces) {
            await this.schedulerClient.backfillDefaultUserSpaces({
                organizationUuid,
                projectUuid,
                userUuid: user.userUuid,
            });
        }
    }

    async updateColorPalette(
        user: SessionUser,
        projectUuid: string,
        colorPaletteUuid: string | null,
    ): Promise<void> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { colorPaletteUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (colorPaletteUuid !== null) {
            const palette = await this.organizationModel.findColorPalette(
                organizationUuid,
                colorPaletteUuid,
            );
            if (!palette) {
                throw new ParameterError(
                    'Color palette does not belong to this organization',
                );
            }
        }

        await this.projectModel.updateColorPalette(
            projectUuid,
            colorPaletteUuid,
        );
    }

    async getResolvedColorPalette(
        user: SessionUser,
        projectUuid: string,
        context: {
            spaceUuid?: string;
            dashboardUuid?: string;
            chartUuid?: string;
        } = {},
    ): Promise<ResolvedProjectColorPalette> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: {
                        spaceUuid: context.spaceUuid,
                        dashboardUuid: context.dashboardUuid,
                        chartUuid: context.chartUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const [spaceUuid, dashboardUuid, chartUuid] = await Promise.all([
            this.filterViewablePaletteContext(context.spaceUuid, (uuid) =>
                this.canViewSpaceInProject(user, projectUuid, uuid),
            ),
            this.filterViewablePaletteContext(context.dashboardUuid, (uuid) =>
                this.canViewDashboardInProject(user, projectUuid, uuid),
            ),
            this.filterViewablePaletteContext(context.chartUuid, (uuid) =>
                this.canViewChartInProject(user, projectUuid, uuid),
            ),
        ]);

        return this.savedChartModel.resolveColorPalette({
            projectUuid,
            spaceUuid,
            dashboardUuid,
            chartUuid,
        });
    }

    // Context the user can't view is dropped, so the palette falls back to the next level.
    private async filterViewablePaletteContext(
        uuid: string | undefined,
        canView: (uuid: string) => Promise<boolean>,
    ): Promise<string | undefined> {
        if (uuid === undefined) return undefined;
        try {
            return (await canView(uuid)) ? uuid : undefined;
        } catch (error) {
            if (error instanceof NotFoundError) return undefined;
            throw error;
        }
    }

    private async canViewSpaceInProject(
        user: SessionUser,
        projectUuid: string,
        spaceUuid: string,
    ): Promise<boolean> {
        await this.spaceModel.getSpaceSummary(spaceUuid, { projectUuid });
        return this.spacePermissionService.can('view', user, spaceUuid);
    }

    private async canViewDashboardInProject(
        user: SessionUser,
        projectUuid: string,
        dashboardUuid: string,
    ): Promise<boolean> {
        const dashboard =
            await this.dashboardModel.getSummaryByUuid(dashboardUuid);
        if (dashboard.projectUuid !== projectUuid) return false;
        const { inheritsFromOrgOrProject, access } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'dashboard',
                dashboardUuid,
                spaceUuid: dashboard.spaceUuid,
            });
        return this.createAuditedAbility(user).can(
            'view',
            subject('Dashboard', {
                organizationUuid: dashboard.organizationUuid,
                projectUuid,
                inheritsFromOrgOrProject,
                access,
                metadata: { dashboardUuid },
            }),
        );
    }

    private async canViewChartInProject(
        user: SessionUser,
        projectUuid: string,
        chartUuid: string,
    ): Promise<boolean> {
        const chart = await this.savedChartModel.getSummary(chartUuid);
        if (chart.projectUuid !== projectUuid) return false;
        const { inheritsFromOrgOrProject, access } =
            await this.spacePermissionService.resolveAccess(user.userUuid, {
                type: 'chart',
                chartUuid,
                dashboardUuid: chart.dashboardUuid,
                spaceUuid: chart.spaceUuid,
            });
        return this.createAuditedAbility(user).can(
            'view',
            subject('SavedChart', {
                organizationUuid: chart.organizationUuid,
                projectUuid,
                inheritsFromOrgOrProject,
                access,
                metadata: { savedChartUuid: chartUuid },
            }),
        );
    }

    /** @deprecated Only used by the deprecated project access endpoint; use RolesService.deleteProjectRoleAssignment instead. */
    async deleteProjectAccess(
        user: SessionUser,
        projectUuid: string,
        userUuid: string,
    ): Promise<void> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { userUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.projectModel.deleteProjectAccess(projectUuid, userUuid);
    }

    async getProjectGroupAccesses(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ProjectGroupAccess[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return this.projectModel.getProjectGroupAccesses(projectUuid);
    }

    async getCharts(
        user: SessionUser,
        projectUuid: string,
    ): Promise<SpaceQuery[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const spaces = await this.spaceModel.find({ projectUuid });
        const allowedSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaces.map((s) => s.uuid),
            );

        const savedQueries =
            await this.spaceModel.getSpaceQueries(allowedSpaceUuids);
        const savedSqlCharts =
            await this.spaceModel.getSpaceSqlCharts(allowedSpaceUuids);

        return [...savedQueries, ...savedSqlCharts];
    }

    /** @deprecated Only used by the deprecated chart summaries endpoint. */
    async getChartSummaries(
        user: SessionUser,
        projectUuid: string,
        excludeChartsSavedInDashboard: boolean = false,
    ): Promise<ChartSummary[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const spaces = await this.spaceModel.find({ projectUuid });
        const allowedSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaces.map((s) => s.uuid),
            );

        return this.savedChartModel.find({
            projectUuid,
            spaceUuids: allowedSpaceUuids,
            excludeChartsSavedInDashboard,
        });
    }

    async getChartsByExploreName(
        user: SessionUser,
        projectUuid: string,
        exploreName: string,
    ): Promise<ChartSummary[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const spaces = await this.spaceModel.find({ projectUuid });
        const allowedSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaces.map((s) => s.uuid),
            );

        return this.savedChartModel.find({
            projectUuid,
            spaceUuids: allowedSpaceUuids,
            exploreName,
        });
    }

    async getMostPopularAndRecentlyUpdated(
        user: SessionUser,
        projectUuid: string,
    ): Promise<MostPopularAndRecentlyUpdated> {
        const projectSummary = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const spaces = await this.spaceModel.find({ projectUuid });
        const [allowedSpaceUuids, granted] = await Promise.all([
            this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaces.map((s) => s.uuid),
            ),
            // Directly granted content joins the homepage rails even without
            // any space access path.
            user.organizationUuid
                ? this.directAccessService.findSharedWithMeUuids(
                      {
                          userUuid: user.userUuid,
                          organizationUuid: user.organizationUuid,
                      },
                      [projectUuid],
                  )
                : undefined,
        ]);

        const allowedSpaceUuidsSet = new Set(allowedSpaceUuids);
        const allowedSpaces = spaces.filter((space) =>
            allowedSpaceUuidsSet.has(space.uuid),
        );

        const spaceUuids = allowedSpaces.map(({ uuid }) => uuid);
        const grantedChartUuids = granted?.[DirectAccessResourceType.CHART];
        const grantedSqlChartUuids =
            granted?.[DirectAccessResourceType.SQL_CHART];
        const grantedDashboardUuids =
            granted?.[DirectAccessResourceType.DASHBOARD];
        const [
            popularCharts,
            popularSqlCharts,
            popularDashboards,
            popularApps,
            recentCharts,
            recentSqlCharts,
            recentDashboards,
        ] = await Promise.all([
            this.spaceModel.getSpaceQueries(
                spaceUuids,
                { mostPopular: true },
                grantedChartUuids,
            ),
            this.spaceModel.getSpaceSqlCharts(
                spaceUuids,
                { mostPopular: true },
                grantedSqlChartUuids,
            ),
            this.spaceModel.getSpaceDashboards(
                spaceUuids,
                { mostPopular: true },
                grantedDashboardUuids,
            ),
            this.spaceModel.getMostPopularApps(
                projectUuid,
                spaceUuids,
                granted?.[DirectAccessResourceType.APP],
            ),
            this.spaceModel.getSpaceQueries(
                spaceUuids,
                { recentlyUpdated: true },
                grantedChartUuids,
            ),
            this.spaceModel.getSpaceSqlCharts(
                spaceUuids,
                { recentlyUpdated: true },
                grantedSqlChartUuids,
            ),
            this.spaceModel.getSpaceDashboards(
                spaceUuids,
                { recentlyUpdated: true },
                grantedDashboardUuids,
            ),
        ]);

        return {
            mostPopular: [
                ...popularCharts,
                ...popularSqlCharts,
                ...popularDashboards,
                ...popularApps,
            ]
                .sort((a, b) => b.views - a.views)
                .slice(
                    0,
                    this.spaceModel.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT,
                ),
            recentlyUpdated: [
                ...recentCharts,
                ...recentSqlCharts,
                ...recentDashboards,
            ]
                .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt))
                .slice(
                    0,
                    this.spaceModel.MOST_POPULAR_OR_RECENTLY_UPDATED_LIMIT,
                ),
        };
    }

    async getVerifiedContentForHomepage(
        user: SessionUser,
        projectUuid: string,
    ): Promise<(DashboardBasicDetails | SpaceQuery)[]> {
        if (!this.contentVerificationModel) {
            return [];
        }

        const projectSummary = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        // Get verified content UUIDs
        const verifiedItems =
            await this.contentVerificationModel.getAllForProject(projectUuid);

        if (verifiedItems.length === 0) return [];

        const verifiedChartUuids = new Set(
            verifiedItems
                .filter((item) => item.contentType === ContentType.CHART)
                .map((item) => item.contentUuid),
        );
        const verifiedDashboardUuids = new Set(
            verifiedItems
                .filter((item) => item.contentType === ContentType.DASHBOARD)
                .map((item) => item.contentUuid),
        );

        // Get accessible spaces for user
        const spaces = await this.spaceModel.find({ projectUuid });
        const allowedSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaces.map((s) => s.uuid),
            );

        // Fetch full chart and dashboard details (same shape as most-popular)
        const [charts, sqlCharts, dashboards] = await Promise.all([
            verifiedChartUuids.size > 0
                ? this.spaceModel.getSpaceQueries(allowedSpaceUuids)
                : Promise.resolve([]),
            verifiedChartUuids.size > 0
                ? this.spaceModel.getSpaceSqlCharts(allowedSpaceUuids)
                : Promise.resolve([]),
            verifiedDashboardUuids.size > 0
                ? this.spaceModel.getSpaceDashboards(allowedSpaceUuids)
                : Promise.resolve([]),
        ]);

        // Filter to only verified items
        const verifiedCharts = [...charts, ...sqlCharts].filter((chart) =>
            verifiedChartUuids.has(chart.uuid),
        );
        const verifiedDashboards = dashboards.filter((dashboard) =>
            verifiedDashboardUuids.has(dashboard.uuid),
        );

        return [...verifiedCharts, ...verifiedDashboards];
    }

    async getSpaces(
        user: SessionUser,
        projectUuid: string,
    ): Promise<SpaceSummary[]> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        const spaces = await this.spaceModel.find({ projectUuid });
        const spaceUuids = spaces.map((s) => s.uuid);
        const [userSpaceContexts, directAccessMap] = await Promise.all([
            this.spacePermissionService.resolveAccessBatch(
                user.userUuid,
                spaceUuids.map((spaceUuid) => ({
                    type: 'space' as const,
                    spaceUuid,
                })),
            ),
            this.spacePermissionService.getDirectAccessUserUuids(spaceUuids),
        ]);

        const spacesByUuid = new Map(
            spaces.map((space) => [space.uuid, space]),
        );
        const spacesWithContext = userSpaceContexts.flatMap(
            ({ target, context: ctx }) => {
                const space = spacesByUuid.get(target.spaceUuid);
                return space && ctx ? [{ space, ctx }] : [];
            },
        );
        const accessResults = auditedAbility.canBulk(
            'view',
            spacesWithContext.map(({ space, ctx }) =>
                subject('Space', {
                    organizationUuid: ctx.organizationUuid,
                    projectUuid: ctx.projectUuid,
                    inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                    access: ctx.access,
                    metadata: {
                        spaceUuid: space.uuid,
                        spaceName: space.name,
                    },
                }),
            ),
        );

        const documentCounts = await this.spaceModel.getDocumentCounts(
            spacesWithContext
                .filter(
                    ({ ctx }, index) =>
                        accessResults[index] &&
                        auditedAbility.can('view', subject('Document', ctx)),
                )
                .map(({ space }) => space.uuid),
        );

        return spacesWithContext
            .filter((_, index) => accessResults[index])
            .map(({ space: spaceSummary, ctx }) => {
                const directAccessUuids =
                    directAccessMap[spaceSummary.uuid] ?? [];
                return {
                    ...spaceSummary,
                    documentCount: documentCounts[spaceSummary.uuid] ?? 0,
                    inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                    access: directAccessUuids,
                    userAccess: ctx?.access.find(
                        (a) => a.userUuid === user.userUuid,
                    ),
                };
            });
    }

    private async throwIfPreviewCopyFailed(
        previewProject: ApiCreateProjectResults,
    ): Promise<void> {
        if (
            !previewProject.accessCopyError &&
            !previewProject.contentCopyError
        ) {
            return;
        }

        try {
            await this.projectModel.delete(previewProject.project.projectUuid);
        } catch (e) {
            Sentry.captureException(e);
            this.logger.error(
                `Failed to clean up preview project ${previewProject.project.projectUuid} after copy failure`,
                {
                    error: getErrorMessage(e),
                    stack: e instanceof Error ? e.stack : undefined,
                },
            );
        }

        throw new UnexpectedServerError('Failed to copy preview project');
    }

    async createPreview(
        user: SessionUser,
        projectUuid: string,
        data: {
            name: string;
            copyContent: boolean;
            dbtConnectionOverrides?: {
                branch?: string;
                environment?: DbtProjectEnvironmentVariable[];
                manifest?: string;
            };
            warehouseConnectionOverrides?: { schema?: string };
            validateAfterCompile?: boolean;
        },
        context: RequestMethod,
        asyncCopyContent: boolean = false,
    ): Promise<ApiCreatePreviewResults> {
        // create preview project permissions are checked in `createWithoutCompile`
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);

        if (!project.warehouseConnection) {
            throw new ParameterError(
                `Missing warehouse connection for project ${projectUuid}`,
            );
        }
        const previewData: CreateProject = {
            name: data.name,
            type: ProjectType.PREVIEW,
            warehouseConnection: maybeOverrideWarehouseConnection(
                project.warehouseConnection,
                data.warehouseConnectionOverrides ?? {},
            ),
            dbtConnection: maybeOverrideDbtConnection(
                project.dbtConnection,
                data.dbtConnectionOverrides ?? {},
            ),
            upstreamProjectUuid: projectUuid,
            copyContent: data.copyContent,
            dbtVersion: project.dbtVersion,
        };

        const compileJobUuid = uuidv4();
        const previewProject = await this.createWithoutCompile(
            user,
            previewData,
            context,
            undefined,
            asyncCopyContent
                ? {
                      mode: 'async',
                      compile: {
                          jobUuid: compileJobUuid,
                          validateAfterCompile:
                              data.validateAfterCompile ?? false,
                      },
                  }
                : { mode: 'sync' },
        );
        await this.throwIfPreviewCopyFailed(previewProject);
        if (previewProject.contentCopyJobUuid) {
            return {
                projectUuid: previewProject.project.projectUuid,
                compileJobUuid,
                contentCopyJobUuid: previewProject.contentCopyJobUuid,
            };
        }

        // Since the project is new, and we have copied some permissions,
        // it is possible that the user `abilities` are not uptodate
        // Before we check permissions on scheduleCompileProject
        // Permissions will be checked again with the uptodate user on scheduler

        const { jobUuid } = await this.scheduleCompileProject(
            user,
            previewProject.project.projectUuid,
            context,
            true, // Skip permission check
            data.validateAfterCompile ?? false,
        );
        return {
            projectUuid: previewProject.project.projectUuid,
            compileJobUuid: jobUuid,
        };
    }

    /**
     * A learner's own copy of the training project, where walkthroughs run
     * without touching what other learners are doing. One copy per learner:
     * a walkthrough starts in the copy the learner already has, so what
     * earlier walkthroughs built is still there, and only makes a new one
     * when there is none or it has expired. Each start moves the expiry out
     * again; the scheduler removes a copy nobody has come back to. Removing
     * the copy (`deleteTrainingPreviews`) is how a learner starts clean.
     */
    async createTrainingPreview(
        user: SessionUser,
        trainingProjectUuid: string,
    ): Promise<CreateTrainingPreviewResults> {
        await this.assertCanViewLearn(user);
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const training = await this.projectModel.get(trainingProjectUuid);
        if (
            training.type !== ProjectType.TRAINING ||
            training.organizationUuid !== user.organizationUuid
        ) {
            throw new ForbiddenError(
                "Training copies can only be made from your organization's training project",
            );
        }

        // One copy at a time per learner, not more often than a person
        // clicks, and only so many per organization at once: a copy is a
        // whole project duplicate, and a loop of them is the cheapest way to
        // load the instance.
        return this.onboardingModel.runInTrainingCopyLock(
            {
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
                maxConcurrentPerOrganization:
                    ProjectService.TRAINING_COPY_ORG_CONCURRENCY,
            },
            async () => {
                const existing = (
                    await this.projectModel.getAllByOrganizationUuid(
                        user.organizationUuid,
                    )
                ).filter(
                    (project) =>
                        project.type === ProjectType.PREVIEW &&
                        project.provisioningSource === 'training' &&
                        project.upstreamProjectUuid === trainingProjectUuid &&
                        project.createdByUserUuid === user.userUuid,
                );
                // The learner's live copy is handed back rather than
                // replaced, with another day before it expires. A copy past
                // its expiry that the scheduler has not swept yet counts as
                // gone: the new copy's creation removes it.
                const live = existing
                    .filter(
                        (project) =>
                            project.expiresAt === null ||
                            new Date(project.expiresAt).getTime() > Date.now(),
                    )
                    .sort(
                        (a, b) =>
                            new Date(b.createdAt).getTime() -
                            new Date(a.createdAt).getTime(),
                    )[0];
                if (live) {
                    const expiresAt = new Date(
                        Date.now() +
                            ProjectService.TRAINING_PREVIEW_EXPIRES_IN_HOURS *
                                60 *
                                60 *
                                1000,
                    );
                    await this.projectModel.updateExpiresAt(
                        live.projectUuid,
                        expiresAt,
                    );
                    return {
                        projectUuid: live.projectUuid,
                        expiresAt,
                        reused: true,
                    };
                }
                const newest = existing
                    .map((project) => new Date(project.createdAt).getTime())
                    .sort((a, b) => b - a)[0];
                if (
                    newest !== undefined &&
                    Date.now() - newest <
                        ProjectService.TRAINING_COPY_COOLDOWN_MS
                ) {
                    throw new TooManyRequestsError(
                        'A training copy was made moments ago; try again shortly',
                    );
                }
                return this.makeTrainingCopy(user, training);
            },
        );
    }

    private static readonly TRAINING_COPY_COOLDOWN_MS = 15_000;

    /**
     * Copies one organization may have in flight at once. A copy is a whole
     * project duplicate, so a workshop clicking Start together is asked to
     * retry rather than allowed to pile onto the instance.
     */
    private static readonly TRAINING_COPY_ORG_CONCURRENCY = 5;

    private async makeTrainingCopy(
        user: SessionUser & { organizationUuid: string },
        training: Awaited<ReturnType<ProjectModel['get']>>,
    ): Promise<CreateTrainingPreviewResults> {
        const trainingProjectUuid = training.projectUuid;
        // The copy inherits the training project's connection and grants
        // the learner SQL runner and export on it, so the copy is only safe
        // while that connection is the shipped sample data. Fail closed
        // rather than fall back to anything else.
        const upstreamCredentials =
            await this.projectModel.getWarehouseCredentialsForBinding(
                trainingProjectUuid,
                { kind: 'original' },
            );
        const isShippedSampleData =
            upstreamCredentials.type === WarehouseTypes.DUCKDB &&
            upstreamCredentials.connectionType ===
                DuckdbConnectionType.EMBEDDED;
        if (!isShippedSampleData) {
            throw new ForbiddenError(
                ProjectService.TRAINING_CONNECTION_MANAGED_MESSAGE,
            );
        }
        await this.deleteTrainingPreviews(user, trainingProjectUuid);

        const creation = await this.createWithoutCompile(
            user,
            {
                // No personal data in the name: it lands in analytics.
                name: 'Training copy',
                type: ProjectType.PREVIEW,
                upstreamProjectUuid: trainingProjectUuid,
                copyContent: true,
                copyWarehouseConnectionFromUpstreamProject: true,
                dbtConnection: { type: DbtProjectType.NONE },
                dbtVersion: training.dbtVersion,
                expiresInHours:
                    ProjectService.TRAINING_PREVIEW_EXPIRES_IN_HOURS,
            },
            RequestMethod.BACKEND,
            { source: 'training' },
            { mode: 'sync' },
        );
        await this.throwIfPreviewCopyFailed(creation);
        const { projectUuid } = creation.project;
        // Comments are keyed by tile uuid, which a copy would share with the
        // training project; the copy gets its own tiles and its own comments.
        await this.projectModel.giveTrainingCopyOwnTiles(
            projectUuid,
            training.createdByUserUuid,
        );
        // The seeded research thread becomes the learner's own.
        await this.projectModel.copyDeepResearchForTrainingCopy(
            trainingProjectUuid,
            projectUuid,
            user.userUuid,
            training.createdByUserUuid,
        );

        // The training project's explores are a shipped bundle, never
        // compiled from dbt, so copy the cache instead of scheduling a compile.
        const multiUpstreamExplores = await this.getMultiUpstreamExplores(
            trainingProjectUuid,
            projectUuid,
        );
        if (multiUpstreamExplores) {
            await this.multiConnectionCompiler.save(
                projectUuid,
                multiUpstreamExplores,
            );
        } else {
            const explores = Object.values(
                await this.projectModel.getAllExploresFromCache(
                    trainingProjectUuid,
                ),
            );
            await this.projectModel.saveExploresToCache(
                projectUuid,
                explores,
                true,
            );
        }
        // The metrics catalog is built from that cache before the copy is
        // handed over, so its first page already knows it has metrics (the
        // Metrics link in the bar depends on it). The copied YAML tags are
        // assigned to metrics by reference; a fresh copy has nothing from a
        // previous index to migrate, so no scheduler job is needed.
        const cachedExploresMap = await this.projectModel.findExploresFromCache(
            projectUuid,
            'uuid',
        );
        const projectYamlTags = await this.tagsModel.getYamlTags(projectUuid);
        const { catalogFieldMap } = await this.catalogModel.indexCatalog(
            projectUuid,
            cachedExploresMap,
            projectYamlTags,
            user.userUuid,
        );
        await this.projectModel.copyMetricsTreesForTrainingCopy(
            trainingProjectUuid,
            projectUuid,
            user.userUuid,
        );
        await seedMissingTrainingCopyMetricsTrees({
            projectUuid,
            userUuid: user.userUuid,
            catalogModel: this.catalogModel,
        });
        // Popularity (chart usage) orders the catalog; the copied charts
        // count the same way the index job counts them.
        const chartUsages = await this.savedChartModel.getChartCountPerField(
            projectUuid,
            Object.keys(catalogFieldMap),
        );
        await this.catalogModel.setChartUsages(
            projectUuid,
            chartUsages.flatMap<ChartUsageIn>(({ fieldId, count }) => {
                const field = catalogFieldMap[fieldId];
                if (!field || Number.isNaN(count)) return [];
                return [
                    {
                        fieldName: field.fieldName,
                        fieldType: field.fieldType,
                        chartUsage: count,
                        cachedExploreUuid: field.cachedExploreUuid,
                    },
                ];
            }),
        );

        await this.seedSamplesInCopy(
            user,
            user.organizationUuid,
            projectUuid,
            training.createdByUserUuid,
        );

        // The trainee layer on the new copy only exists in a freshly built
        // ability; the cached session user still reflects the old copies.
        this.userModel.invalidateSessionUserCache(user.userUuid);

        const preview = await this.projectModel.get(projectUuid);
        return {
            projectUuid,
            expiresAt: preview.expiresAt ?? null,
            reused: false,
        };
    }

    /**
     * Samples a copy does not carry over from the training project. Best
     * effort, each on its own: a sample that fails to seed leaves the copy
     * usable for every other walkthrough, the other sample included, rather
     * than failing a copy that now exists. A failure is reported as well as
     * logged, because the learner only sees a walkthrough step waiting for
     * something that is not there.
     */
    private async seedSamplesInCopy(
        user: SessionUser,
        organizationUuid: string,
        projectUuid: string,
        createdByUserUuid: string | null,
    ): Promise<void> {
        const bestEffort = async (
            sample: string,
            seed: () => Promise<void> | undefined,
        ) => {
            try {
                await seed();
            } catch (error) {
                Logger.error(
                    `Training copy ${projectUuid}: the sample ${sample} could not be seeded`,
                    error,
                );
                Sentry.captureException(error);
            }
        };
        let spaceUuid: string | null = null;
        await bestEffort('document', async () => {
            spaceUuid = await this.seedSampleDocumentsInCopy(
                user,
                projectUuid,
                createdByUserUuid,
            );
        });
        await bestEffort('Enterprise samples', () =>
            this.seedTrainingCopyEnterpriseContent?.({
                organizationUuid,
                projectUuid,
                spaceUuid,
                createdByUserUuid,
            }),
        );
    }

    /**
     * Copies carry no documents, so the sample a learner reads in the
     * documents walkthrough is made in each copy, in the seeded space and
     * credited to whoever enabled Learn. Returns that space, or null when
     * the copy has none.
     */
    private async seedSampleDocumentsInCopy(
        user: SessionUser,
        projectUuid: string,
        createdByUserUuid: string | null,
    ): Promise<string | null> {
        const [space] = await this.spaceModel.find({
            projectUuid,
            path: TRAINING_SPACE.path,
        });
        if (!space) {
            Logger.warn(
                `Training copy ${projectUuid} has no "${TRAINING_SPACE.path}" space; skipping its sample documents`,
            );
            return null;
        }
        await seedTrainingCopyDocuments({
            projectUuid,
            spaceUuid: space.uuid,
            createdByUserUuid,
            documentModel: this.documentModel,
        });
        return space.uuid;
    }

    private static readonly TRAINING_PREVIEW_EXPIRES_IN_HOURS = 24;

    private async assertCanViewLearn(user: SessionUser): Promise<void> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const ability = this.createAuditedAbility(user);
        if (
            ability.cannot(
                'view',
                subject('Learn', { organizationUuid: user.organizationUuid }),
            )
        ) {
            throw new ForbiddenError('You do not have access to Learn');
        }
    }

    /**
     * Remove the caller's own copies of the training project (a finished or
     * abandoned walkthrough). Other learners' copies are untouched.
     */
    async deleteTrainingPreviews(
        user: SessionUser,
        trainingProjectUuid: string,
    ): Promise<{ deleted: number }> {
        await this.assertCanViewLearn(user);
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const training = await this.projectModel.get(trainingProjectUuid);
        if (
            training.type !== ProjectType.TRAINING ||
            training.organizationUuid !== user.organizationUuid
        ) {
            throw new ForbiddenError(
                "Only copies of your organization's training project can be removed this way",
            );
        }
        const projects = await this.projectModel.getAllByOrganizationUuid(
            user.organizationUuid,
        );
        const copies = projects.filter(
            (project) =>
                project.type === ProjectType.PREVIEW &&
                project.provisioningSource === 'training' &&
                project.upstreamProjectUuid === trainingProjectUuid &&
                project.createdByUserUuid === user.userUuid,
        );
        await Promise.all(
            copies.map((copy) =>
                this.deletePreviewAndAppFiles(copy.projectUuid),
            ),
        );
        this.userModel.invalidateSessionUserCache(user.userUuid);
        return { deleted: copies.length };
    }

    /**
     * Remove a preview (a training copy, or any preview that aged out) and
     * the app files it duplicated into the bucket, which deleting the
     * project rows alone would leave behind. A bucket failure is reported
     * but never keeps the project alive.
     */
    private async deletePreviewAndAppFiles(
        previewProjectUuid: string,
    ): Promise<void> {
        try {
            await this.getAppGenerateService?.()?.deleteProjectAppFiles(
                previewProjectUuid,
            );
        } catch (error) {
            Sentry.captureException(error);
            this.logger.warn(
                `Could not remove the app files of preview ${previewProjectUuid}: ${
                    error instanceof Error ? error.message : String(error)
                }`,
            );
        }
        await this.projectModel.delete(previewProjectUuid);
    }

    /*
        Copy user permissions from upstream project
        if the user is a viewer in the org, but an editor in a project
        we want the user to also be an editor in the preview project
    */
    async copyUserAccessOnPreview(
        upstreamProjectUuid: string,
        previewProjectUuid: string,
    ): Promise<void> {
        this.logger.info(
            `Copying access from project ${upstreamProjectUuid} to preview project ${previewProjectUuid}`,
        );
        await wrapSentryTransaction<void>(
            'duplicateUserAccess',
            {
                previewProjectUuid,
                upstreamProjectUuid,
            },
            async () => {
                const {
                    userAccessCount,
                    skippedUserAccessCount,
                    groupAccessCount,
                } = await this.projectModel.copyProjectAccess(
                    upstreamProjectUuid,
                    previewProjectUuid,
                );

                this.logger.info(
                    `Copied ${userAccessCount} user access grants on ${previewProjectUuid}; skipped ${skippedUserAccessCount} ineligible grants`,
                );
                this.logger.info(
                    `Copied ${groupAccessCount} group access grants on ${previewProjectUuid}`,
                );
            },
        );
    }

    async runPreviewContentCopy(
        user: SessionUser,
        payload: CopyPreviewContentPayload,
        signal?: AbortSignal,
    ): Promise<void> {
        try {
            signal?.throwIfAborted();
            await this.jobModel.tryJobStep(
                payload.jobUuid,
                JobStepType.COPYING_PREVIEW_CONTENT,
                async () => {
                    await this.copyContentOnPreview(
                        payload.upstreamProjectUuid,
                        payload.projectUuid,
                        user,
                    );
                    signal?.throwIfAborted();
                    if (payload.compile) {
                        await this.scheduleCompileProject(
                            user,
                            payload.projectUuid,
                            getRequestMethod(payload.requestMethod),
                            true,
                            payload.compile.validateAfterCompile,
                            false,
                            payload.compile.jobUuid,
                        );
                    }
                    signal?.throwIfAborted();
                },
            );
            signal?.throwIfAborted();
            await this.jobModel.update(payload.jobUuid, {
                jobStatus: JobStatusType.DONE,
                jobResults: { projectUuid: payload.projectUuid },
            });
            signal?.throwIfAborted();
        } catch (error) {
            await this.failPreviewContentCopy(payload, error);
            throw error;
        }
    }

    async failPreviewContentCopy(
        payload: CopyPreviewContentPayload,
        error: unknown,
    ): Promise<void> {
        Sentry.captureException(error);
        await this.jobModel.updateJobStep(
            payload.jobUuid,
            JobStepStatusType.ERROR,
            JobStepType.COPYING_PREVIEW_CONTENT,
            getErrorMessage(error),
        );
        await this.jobModel.update(payload.jobUuid, {
            jobStatus: JobStatusType.ERROR,
        });
        try {
            await this.projectModel.delete(payload.projectUuid);
        } catch (cleanupError) {
            Sentry.captureException(cleanupError);
            this.logger.error(
                'Failed to clean up preview after content copy failure',
                {
                    projectUuid: payload.projectUuid,
                    error: getErrorMessage(cleanupError),
                },
            );
        }
    }

    async copyContentOnPreview(
        projectUuid: string,
        previewProjectUuid: string,
        user: SessionUser,
    ): Promise<void> {
        const warehouseConnectionMap =
            (await this.projectModel.getConnectionRoute(projectUuid, {
                kind: 'original',
            })) === 'multi'
                ? await this.warehouseConnectionIdentityModel.getPreviewConnectionMap(
                      projectUuid,
                      previewProjectUuid,
                  )
                : null;
        this.logger.info(
            `Copying content from project ${projectUuid} to preview project ${previewProjectUuid}`,
        );
        await wrapSentryTransaction<void>(
            'duplicateContent',
            {
                projectUuid,
            },
            async () => {
                const spaces = await this.spaceModel.find({ projectUuid }); // Get all spaces in the project

                const { spaceMapping } =
                    await this.projectModel.duplicateContent(
                        projectUuid,
                        previewProjectUuid,
                        spaces,
                        warehouseConnectionMap,
                    );

                // Duplicate the upstream project's data apps into the preview
                // and remap the copied dashboard tiles onto them. EE-only —
                // resolves undefined in core builds. Best-effort: a failure
                // here must not undo the content copy that already committed,
                // so swallow and log rather than propagate.
                const appGenerateService = this.getAppGenerateService?.();
                if (appGenerateService) {
                    try {
                        await appGenerateService.duplicateAppsForPreview(
                            projectUuid,
                            previewProjectUuid,
                            spaceMapping,
                        );
                    } catch (e) {
                        this.logger.error(
                            `Failed to duplicate data apps from ${projectUuid} to preview ${previewProjectUuid}: ${getErrorMessage(
                                e,
                            )}`,
                        );
                    }
                }
            },
        );
    }

    async getDbtExposures(
        user: SessionUser,
        projectUuid: string,
    ): Promise<Record<string, DbtExposure>> {
        const projectSummary = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot('manage', subject('Project', projectSummary))
        ) {
            throw new ForbiddenError();
        }
        const charts =
            await this.savedChartModel.findInfoForDbtExposures(projectUuid);
        const exploreNames = uniq(charts.map((chart) => chart.tableName));
        const dbtExposuresReadContext = newExploreCacheReadContext(
            'dbt-exposures',
            exploreNames.length,
        );
        const { result: cachedExplores } = await measureTime(
            async () => {
                const explores =
                    await this.projectModel.findExploreTableSummariesFromCache(
                        projectUuid,
                        exploreNames,
                        dbtExposuresReadContext,
                    );
                Object.assign(dbtExposuresReadContext, {
                    ...summarizeExploreCacheRead(explores),
                });
                return explores;
            },
            'ProjectService.getDbtExposures.cachedExploreRead',
            this.logger,
            dbtExposuresReadContext,
        );
        const allExplores = Object.values(cachedExplores);

        const validExplores = allExplores?.filter(
            (explore) =>
                !isUserManagedExplore(explore) &&
                explore.type !== ExploreType.PRE_AGGREGATE,
        );

        const chartExposures = charts.reduce<DbtExposure[]>((acc, chart) => {
            const dependsOn = Object.values(
                validExplores.find(({ name }) => name === chart.tableName)
                    ?.tables || {},
            ).map((table) => `ref('${table.originalName || table.name}')`);
            // Only create dbt exposure if the chart has a corresponding explore
            // This means charts from virtual explors will not be included
            if (dependsOn.length > 0) {
                acc.push({
                    name: `ld_chart_${snakeCaseName(chart.uuid)}`,
                    type: DbtExposureType.ANALYSIS,
                    owner: {
                        name: `${chart.firstName} ${chart.lastName}`,
                        email: '', // omit for now to avoid heavier query
                    },
                    label: chart.name,
                    description: chart.description ?? '',
                    url: `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/saved/${chart.uuid}/view`,
                    dependsOn,
                    tags: ['lightdash', 'chart'],
                });
            }
            return acc;
        }, []);
        const dashboards =
            await this.dashboardModel.findInfoForDbtExposures(projectUuid);

        const dashboardExposures = dashboards.reduce<DbtExposure[]>(
            (acc, dashboard) => {
                acc.push({
                    name: `ld_dashboard_${snakeCaseName(dashboard.uuid)}`,
                    type: DbtExposureType.DASHBOARD,
                    owner: {
                        name: `${dashboard.firstName} ${dashboard.lastName}`,
                        email: '', // omit for now to avoid heavier query
                    },
                    label: dashboard.name,
                    description: dashboard.description ?? '',
                    url: `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/dashboards/${dashboard.uuid}/view`,
                    dependsOn: dashboard.chartUuids
                        ? uniq(
                              dashboard.chartUuids
                                  .map((chartUuid) => {
                                      const chartExposureId = `ld_chart_${snakeCaseName(
                                          chartUuid,
                                      )}`;
                                      const chartExposure = chartExposures.find(
                                          ({ name }) =>
                                              name === chartExposureId,
                                      );
                                      return chartExposure
                                          ? chartExposure.dependsOn
                                          : [];
                                  })
                                  .flat(),
                          )
                        : [],
                    tags: ['lightdash', 'dashboard'],
                });
                return acc;
            },
            [],
        );

        const projectExposure: DbtExposure = {
            name: `ld_project_${snakeCaseName(projectSummary.projectUuid)}`,
            type: DbtExposureType.APPLICATION,
            owner: {
                name: `${user.firstName} ${user.lastName}`,
                email: user.email || '',
            },
            label: `Lightdash - ${projectSummary.name}`,
            description: 'Lightdash project',
            url: `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/home`,
            dependsOn: uniq(
                chartExposures.map(({ dependsOn }) => dependsOn).flat(),
            ),
            tags: ['lightdash', 'project'],
        };

        return [
            projectExposure,
            ...chartExposures,
            ...dashboardExposures,
        ].reduce<Record<string, DbtExposure>>((acc, exposure) => {
            acc[exposure.name] = exposure;
            return acc;
        }, {});
    }

    async getProjectCredentialsPreference(
        user: SessionUser,
        projectUuid: string,
    ): Promise<UserWarehouseCredentials | undefined> {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (auditedAbility.cannot('view', subject('Project', project))) {
            throw new ForbiddenError();
        }
        const credentials =
            await this.projectModel.getWarehouseCredentialsForBinding(
                projectUuid,
                {
                    kind: 'original',
                },
            );
        return this.userWarehouseCredentialsModel.findForProject(
            project.projectUuid,
            user.userUuid,
            credentials.type,
        );
    }

    async getProjectWarehouseAuthInfo(
        user: SessionUser,
        projectUuid: string,
    ): Promise<{
        type: WarehouseTypes;
        authenticationType?: string;
    }> {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (auditedAbility.cannot('view', subject('Project', project))) {
            throw new ForbiddenError();
        }
        const credentials =
            await this.projectModel.getWarehouseCredentialsForBinding(
                projectUuid,
                {
                    kind: 'original',
                },
            );
        return {
            type: credentials.type,
            authenticationType:
                'authenticationType' in credentials
                    ? credentials.authenticationType
                    : undefined,
        };
    }

    async getProjectUserWarehouseCredentials(
        user: SessionUser,
        projectUuid: string,
    ): Promise<UserWarehouseCredentials[]> {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (auditedAbility.cannot('view', subject('Project', project))) {
            throw new ForbiddenError();
        }
        return this.userWarehouseCredentialsModel.getAllByUserUuidForProject(
            user.userUuid,
            projectUuid,
        );
    }

    async upsertProjectCredentialsPreference(
        user: SessionUser,
        projectUuid: string,
        userWarehouseCredentialsUuid: string,
    ) {
        const userWarehouseCredentials =
            await this.userWarehouseCredentialsModel.getByUuid(
                userWarehouseCredentialsUuid,
            );
        if (userWarehouseCredentials.userUuid !== user.userUuid) {
            throw new ForbiddenError();
        }
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    ...project,
                    metadata: { userWarehouseCredentialsUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const policy = await resolvePersonalCredentialPolicy(
            this.featureFlagModel,
            {
                organizationUuid: project.organizationUuid,
                userUuid: user.userUuid,
            },
        );
        if (policy.strictPersonalOverlay) {
            const connection =
                await this.projectModel.getWarehouseCredentialsForBinding(
                    projectUuid,
                    {
                        kind: 'original',
                    },
                );
            if (
                (userWarehouseCredentials.project !== null &&
                    userWarehouseCredentials.project.projectUuid !==
                        projectUuid) ||
                userWarehouseCredentials.credentials.type !== connection.type
            ) {
                throw new ParameterError(
                    'Personal warehouse credentials must match the project and warehouse type.',
                );
            }
        }
        await this.userWarehouseCredentialsModel.upsertUserCredentialsPreference(
            user.userUuid,
            projectUuid,
            userWarehouseCredentialsUuid,
        );
    }

    /** @deprecated Only used by the deprecated custom metrics endpoint, which will be removed without replacement. */
    async getCustomMetrics(
        user: SessionUser,
        projectUuid: string,
    ): Promise<
        {
            name: string;
            label: string;
            modelName: string;
            yml: string;
            chartLabel: string;
            chartUrl: string;
        }[]
    > {
        const project = await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const chartSummaries = await this.savedChartModel.find({
            projectUuid,
        });
        const chartPromises = chartSummaries.map((summary) =>
            this.savedChartModel.get(summary.uuid, undefined),
        );

        const charts = await Promise.all(chartPromises);
        return charts.reduce<AnyType[]>((acc, chart) => {
            const customMetrics = chart.metricQuery.additionalMetrics;

            if (customMetrics === undefined || customMetrics.length === 0)
                return acc;
            const metrics = [
                ...acc,
                ...customMetrics.map((metric) => ({
                    name: metric.uuid,
                    label: metric.label,
                    modelName: metric.table,
                    yml: yaml.dump(convertCustomMetricToDbt(metric), {
                        quotingType: "'",
                    }),
                    chartLabel: chart.name,
                    chartUrl: `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/saved/${chart.uuid}/view`,
                })),
            ];

            return metrics;
        }, []);
    }

    private async getVirtualViewConnectionUuid(
        projectUuid: string,
        warehouseConnectionUuid: string | null,
    ): Promise<string | null> {
        if (warehouseConnectionUuid === null) return null;
        if (
            (await this.projectModel.getConnectionRoute(projectUuid, {
                kind: 'original',
            })) !== 'multi'
        ) {
            throw new ParameterError(
                'A virtual view can name a connection only in a project with multiple connections',
            );
        }
        const target = await this.projectModel.resolveWarehouseCredentialRead(
            projectUuid,
            { kind: 'connection', warehouseConnectionUuid },
        );
        return target.kind === 'extra' ? target.warehouseConnectionUuid : null;
    }

    async createVirtualView(
        account: Account,
        projectUuid: string,
        payload: CreateVirtualViewPayload,
        resolveParameterValues = true,
    ) {
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionPreAggregateRefresh(projectUuid);
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'create',
                subject('VirtualView', {
                    organizationUuid,
                    projectUuid,
                    metadata: { name: payload.name },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const explore = await this.findExplores({
            account,
            projectUuid,
            exploreNames: [snakeCaseName(payload.name)],
        });

        if (Object.keys(explore).length > 0) {
            throw new AlreadyExistsError(
                'Virtual view with this name already exists',
            );
        }
        const boundConnectionUuid = await this.getVirtualViewConnectionUuid(
            projectUuid,
            payload.warehouseConnectionUuid ?? null,
        );
        const settings = await this.getWarehouseSqlBuilderSettings(
            projectUuid,
            {
                kind: 'connection',
                warehouseConnectionUuid: boundConnectionUuid,
            },
        );
        const warehouseSqlBuilder = warehouseSqlBuilderFromType(
            settings.type,
            settings.startOfWeek ?? undefined,
        );
        const effectiveParameterValues = resolveParameterValues
            ? await this.resolveVirtualViewParameters(
                  projectUuid,
                  payload.sql,
                  payload.parameterValues,
              )
            : payload.parameterValues;

        const virtualView = await this.projectModel.createVirtualView(
            projectUuid,
            {
                ...payload,
                parameterValues: effectiveParameterValues,
            },
            warehouseSqlBuilder,
            boundConnectionUuid,
            ...this.getConnectionExploreWriteChecks(projectUuid),
        );

        this.analytics.trackAccount(account, {
            event: 'virtual_view.created',
            userId: account.user.id,
            properties: {
                virtualViewId: virtualView.name,
                name: virtualView.label,
                projectId: projectUuid,
                organizationId: organizationUuid,
            },
        });

        return { name: virtualView.name };
    }

    async updateVirtualView(
        account: Account,
        projectUuid: string,
        exploreName: string,
        payload: UpdateVirtualViewPayload,
        resolveParameterValues = true,
        expectedExplore?: Explore,
    ) {
        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionPreAggregateRefresh(projectUuid);
        const explores = await this.findExplores({
            account,
            projectUuid,
            exploreNames: [exploreName],
        });
        const virtualView = explores[exploreName];

        if (
            !virtualView ||
            isExploreError(virtualView) ||
            virtualView.type !== ExploreType.VIRTUAL
        ) {
            throw new NotFoundError('Virtual view not found');
        }

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'create',
                subject('VirtualView', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const boundConnectionUuid =
            await this.projectModel.getExploreWarehouseConnectionUuid(
                projectUuid,
                exploreName,
            );
        const settings = await this.getWarehouseSqlBuilderSettings(
            projectUuid,
            {
                kind: 'connection',
                warehouseConnectionUuid: boundConnectionUuid,
            },
        );
        const warehouseSqlBuilder = warehouseSqlBuilderFromType(
            settings.type,
            settings.startOfWeek ?? undefined,
        );

        const effectiveParameterValues = resolveParameterValues
            ? await this.resolveVirtualViewParameters(
                  projectUuid,
                  payload.sql,
                  payload.parameterValues,
              )
            : payload.parameterValues;

        const updatedExplore = await this.projectModel.updateVirtualView(
            projectUuid,
            exploreName,
            {
                ...payload,
                parameterValues: effectiveParameterValues,
            },
            warehouseSqlBuilder,
            expectedExplore,
            ...this.getConnectionExploreWriteChecks(projectUuid),
        );

        this.analytics.trackAccount(account, {
            event: 'virtual_view.updated',
            userId: account.user.id,
            properties: {
                virtualViewId: updatedExplore.name,
                name: updatedExplore.label,
                projectId: projectUuid,
                organizationId: organizationUuid,
            },
        });

        return { name: updatedExplore.name };
    }

    async deleteVirtualView(
        user: SessionUser,
        projectUuid: string,
        name: string,
    ) {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'delete',
                subject('VirtualView', {
                    organizationUuid,
                    projectUuid,
                    metadata: { exploreName: name },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.projectModel.deleteVirtualView(projectUuid, name);

        this.analytics.track({
            event: 'virtual_view.deleted',
            userId: user.userUuid,
            properties: {
                virtualViewId: name,
                projectId: projectUuid,
                organizationId: organizationUuid,
            },
        });
    }

    /**
     * Reads project-level scheduler settings for the background scheduler
     * worker. Intentionally unauthenticated: the worker runs in a system
     * context (no `SessionUser`) and only consumes project config flags +
     * an admin-authored contact sentence — no sensitive data is exposed.
     * Mutation paths (`updateSchedulerSettings`) keep the standard CASL
     * `update Project` check.
     */
    async getSchedulerSettingsForWorker(projectUuid: string): Promise<{
        schedulerTimezone: string;
        schedulerFailureNotifyRecipients: boolean;
        schedulerFailureIncludeContact: boolean;
        schedulerFailureContactOverride: string | null;
    }> {
        const project = await this.projectModel.get(projectUuid);
        return {
            schedulerTimezone: project.schedulerTimezone,
            schedulerFailureNotifyRecipients:
                project.schedulerFailureNotifyRecipients,
            schedulerFailureIncludeContact:
                project.schedulerFailureIncludeContact,
            schedulerFailureContactOverride:
                project.schedulerFailureContactOverride,
        };
    }

    async updateSchedulerSettings(
        user: SessionUser,
        projectUuid: string,
        settings: UpdateSchedulerSettings,
    ) {
        const project = await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (auditedAbility.cannot('update', subject('Project', project))) {
            throw new ForbiddenError();
        }

        const updatedProject = await this.projectModel.updateSchedulerSettings(
            projectUuid,
            settings,
        );

        if (settings.schedulerTimezone !== undefined) {
            const { clearCron, clearNextRunAt } =
                await this.projectModel.getResultsCacheSettings(projectUuid);
            if (clearCron && clearNextRunAt) {
                await this.projectModel.updateResultsCacheClearSchedule(
                    projectUuid,
                    {
                        cron: clearCron,
                        nextRunAt: getNextResultsCacheClearAt(
                            clearCron,
                            settings.schedulerTimezone,
                            new Date(),
                        ),
                    },
                );
            }
            this.analytics.track({
                event: 'default_scheduler_timezone.updated',
                userId: user.userUuid,
                properties: {
                    projectId: projectUuid,
                    organizationUuid: project.organizationUuid,
                    timeZone: getTimezoneLabel(settings.schedulerTimezone),
                },
            });
        }

        return updatedProject;
    }

    async getAgentSqlScope(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<AgentSqlScope | null> {
        const project = await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (auditedAbility.cannot('update', subject('Project', project))) {
            throw new ForbiddenError();
        }

        return this.projectModel.getAgentSqlScope(projectUuid);
    }

    async updateAgentSqlScope(
        account: RegisteredAccount,
        projectUuid: string,
        { agentSqlScope }: UpdateAgentSqlScope,
    ): Promise<void> {
        const project = await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (auditedAbility.cannot('update', subject('Project', project))) {
            throw new ForbiddenError();
        }

        if (agentSqlScope) {
            const blank = [
                ...agentSqlScope.schemas,
                ...(agentSqlScope.catalogs ?? []),
                ...(agentSqlScope.deniedSchemas ?? []),
                ...(agentSqlScope.deniedCatalogs ?? []),
            ].some((name) => name.trim() === '');
            if (blank) {
                throw new ParameterError(
                    'Schema and catalog names cannot be blank',
                );
            }
        }

        await this.projectModel.updateAgentSqlScope(projectUuid, agentSqlScope);

        this.analytics.track({
            event: 'agent_sql_scope.updated',
            userId: account.user.id,
            properties: {
                projectId: projectUuid,
                organizationUuid: project.organizationUuid,
                schemaCount: agentSqlScope?.schemas.length ?? 0,
                catalogCount: agentSqlScope?.catalogs?.length ?? 0,
                deniedSchemaCount: agentSqlScope?.deniedSchemas?.length ?? 0,
                deniedCatalogCount: agentSqlScope?.deniedCatalogs?.length ?? 0,
            },
        });
    }

    async updateQueryTimezone(
        user: SessionUser,
        projectUuid: string,
        settings: UpdateQueryTimezoneSettings,
    ) {
        const project = await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (auditedAbility.cannot('update', subject('Project', project))) {
            throw new ForbiddenError();
        }

        const { queryTimezone, useProjectTimezoneInFilters } = settings;

        if (
            queryTimezone === undefined &&
            useProjectTimezoneInFilters === undefined
        ) {
            throw new ParameterError(
                'Must provide queryTimezone or useProjectTimezoneInFilters',
            );
        }

        if (
            queryTimezone !== null &&
            queryTimezone !== undefined &&
            !isValidTimezone(queryTimezone)
        ) {
            throw new ParameterError(`Invalid timezone: "${queryTimezone}"`);
        }

        const updatedProject = await this.projectModel.updateQueryTimezone(
            projectUuid,
            settings,
        );

        this.analytics.track({
            event: 'query_timezone.updated',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                organizationUuid: project.organizationUuid,
                queryTimezone: updatedProject.query_timezone
                    ? getTimezoneLabel(updatedProject.query_timezone)
                    : null,
                useProjectTimezoneInFilters:
                    updatedProject.use_project_timezone_in_filters,
            },
        });
    }

    async isTimezoneSupportEnabled(user: {
        userUuid: string;
        organizationUuid?: string;
    }): Promise<boolean> {
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.EnableTimezoneSupport,
            user,
        });

        return enabled;
    }

    async getQueryTimezoneForProject(projectUuid: string): Promise<string> {
        const projectTimezone =
            await this.projectModel.getQueryTimezone(projectUuid);
        return projectTimezone ?? this.lightdashConfig.query.timezone ?? 'UTC';
    }

    // Zone AI tools read bare filter dates in; null (UTC) without timezone support.
    async getAiFilterTimezone(
        user: { userUuid: string; organizationUuid?: string },
        projectUuid: string,
    ): Promise<string | null> {
        if (!(await this.isTimezoneSupportEnabled(user))) return null;
        return this.getQueryTimezoneForProject(projectUuid);
    }

    async createTag(
        user: SessionUser,
        {
            projectUuid,
            name,
            color,
        }: Pick<Tag, 'projectUuid' | 'name' | 'color'>,
    ): Promise<Pick<Tag, 'tagUuid'>> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Tags', {
                    projectUuid,
                    organizationUuid,
                    metadata: { name },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const createdTagUuid = await this.tagsModel.create({
            project_uuid: projectUuid,
            name,
            color,
            created_by_user_uuid: user.userUuid,
            yaml_reference: null,
        });

        this.analytics.track({
            event: 'category.created',
            userId: user.userUuid,
            properties: {
                name,
                projectId: projectUuid,
                organizationId: organizationUuid,
                context: 'ui',
            },
        });

        return { tagUuid: createdTagUuid.tag_uuid };
    }

    async deleteTag(user: SessionUser, tagUuid: string) {
        const tag = await this.tagsModel.get(tagUuid);

        if (!tag) {
            throw new NotFoundError('Tag not found');
        }

        const { organizationUuid } = await this.projectModel.getSummary(
            tag.projectUuid,
        );

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Tags', {
                    projectUuid: tag.projectUuid,
                    organizationUuid,
                    metadata: { tagUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.tagsModel.delete(tagUuid);
    }

    async updateTag(
        user: SessionUser,
        tagUuid: string,
        tagUpdate: DbTagUpdate,
    ) {
        const tag = await this.tagsModel.get(tagUuid);

        if (!tag) {
            throw new NotFoundError('Tag not found');
        }

        const { organizationUuid } = await this.projectModel.getSummary(
            tag.projectUuid,
        );

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Tags', {
                    projectUuid: tag.projectUuid,
                    organizationUuid,
                    metadata: { tagUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.tagsModel.update(tagUuid, tagUpdate);
    }

    async getTags(user: Account, projectUuid: string) {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Tags', { projectUuid, organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }

        return this.tagsModel.list(projectUuid);
    }

    async getTableGroups(
        account: Account,
        projectUuid: string,
    ): Promise<Record<string, GroupType>> {
        const { organizationUuid, type } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    projectUuid,
                    organizationUuid,
                    type,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return this.projectModel.getTableGroups(projectUuid);
    }

    async replaceProjectContextFromFile({
        user,
        projectUuid,
        fileContents,
    }: {
        user: SessionUser;
        projectUuid: string;
        fileContents: string;
    }): Promise<ApiReplaceProjectContextResults> {
        const { organizationUuid, type } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('CompileProject', {
                    organizationUuid,
                    projectUuid,
                    type,
                }),
            )
        ) {
            throw new ForbiddenError(
                'User does not have permission to update project context',
            );
        }

        const projectContextModel = await this.getProjectContextStore({
            user,
            organizationUuid,
        });
        if (!projectContextModel) {
            return { ingested: false, reason: 'ai_agent_reviews_disabled' };
        }

        const entries = loadProjectContextFile(fileContents);
        await projectContextModel.replaceEntriesForProject(
            projectUuid,
            entries,
        );
        return { ingested: true, entryCount: entries.length };
    }

    async replaceProjectTableGroups({
        user,
        projectUuid,
        tableGroups,
    }: {
        user: SessionUser;
        projectUuid: string;
        tableGroups: Record<string, GroupType>;
    }) {
        const { organizationUuid, type, createdByUserUuid } =
            await this.projectModel.getWithSensitiveFields(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    projectUuid,
                    organizationUuid,
                    type,
                    createdByUserUuid,
                    metadata: { createdByUserUuid },
                }),
            )
        ) {
            throw new ForbiddenError(
                `User does not have permission to update project table groups`,
            );
        }

        await this.projectModel.setTableGroups(projectUuid, tableGroups);
    }

    async replaceProjectParameters({
        user,
        projectUuid,
        parameters,
    }: {
        user: SessionUser;
        projectUuid: string;
        parameters: LightdashProjectConfig['parameters'];
    }) {
        const { organizationUuid, type, createdByUserUuid } =
            await this.projectModel.getWithSensitiveFields(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    projectUuid,
                    organizationUuid,
                    type,
                    createdByUserUuid,
                    metadata: { createdByUserUuid },
                }),
            )
        ) {
            throw new ForbiddenError(
                `User does not have permission to update project parameters`,
            );
        }

        if (agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.assertConnectionPreAggregateRefresh(projectUuid);
        await this.projectParametersModel.replace(
            projectUuid,
            parameters ?? {},
            ...this.getConnectionExploreWriteChecks(projectUuid),
        );
    }

    async replaceProjectDefaults({
        user,
        projectUuid,
        defaults,
    }: {
        user: SessionUser;
        projectUuid: string;
        defaults: ProjectDefaults;
    }) {
        const { organizationUuid, type, createdByUserUuid } =
            await this.projectModel.getWithSensitiveFields(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    projectUuid,
                    organizationUuid,
                    type,
                    createdByUserUuid,
                    metadata: { createdByUserUuid },
                }),
            )
        ) {
            throw new ForbiddenError(
                `User does not have permission to update project defaults`,
            );
        }

        await this.projectModel.updateProjectDefaults(projectUuid, defaults);
    }

    async replaceYamlTags(
        user: SessionUser,
        projectUuid: string,
        yamlTags: (Pick<Tag, 'name' | 'color'> & {
            yamlReference: NonNullable<Tag['yamlReference']>;
        })[],
    ) {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Tags', {
                    projectUuid,
                    organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                `User does not have permission to manage YAML tags in project`,
            );
        }

        const prevCatalogItemsWithTags =
            await this.catalogModel.getCatalogItemsWithTags(projectUuid, {
                onlyTagged: true,
                includeYamlTags: false,
            });
        const prevCatalogItemsWithIcons =
            await this.catalogModel.getCatalogItemsWithIcons(projectUuid);
        const prevMetricTreeEdges =
            await this.catalogModel.getAllMetricsTreeEdges(projectUuid);
        const prevMetricsTreeNodes =
            await this.catalogModel.getAllMetricsTreeNodes(projectUuid);

        await this.replaceYamlTagsWithoutPermissionCheck(
            user,
            organizationUuid,
            projectUuid,
            yamlTags,
        );
        await this.schedulerClient.indexCatalog({
            projectUuid,
            userUuid: user.userUuid,
            organizationUuid,
            refreshMetadataBeforeIndex: true,
            prevCatalogItemsWithTags,
            prevCatalogItemsWithIcons,
            prevMetricTreeEdges,
            prevMetricsTreeNodes,
        });
    }

    private async replaceYamlTagsWithoutPermissionCheck(
        user: SessionUser,
        organizationUuid: string,
        projectUuid: string,
        yamlTags: (Pick<Tag, 'name' | 'color'> & {
            yamlReference: NonNullable<Tag['yamlReference']>;
        })[],
    ) {
        const yamlTagsIn = yamlTags.map((tag) => ({
            project_uuid: projectUuid,
            name: tag.name,
            color: tag.color,
            created_by_user_uuid: user.userUuid, // we always pass the userUuid although when updating a tag it's going to be ignored
            yaml_reference: tag.yamlReference,
        }));

        const { yamlTagsToCreateOrUpdate } =
            await this.tagsModel.replaceYamlTags(projectUuid, yamlTagsIn);

        yamlTagsToCreateOrUpdate.forEach((name) => {
            this.analytics.track({
                event: 'category.created',
                userId: user.userUuid,
                properties: {
                    name,
                    projectId: projectUuid,
                    organizationId: organizationUuid,
                    context: 'yaml',
                },
            });
        });
    }

    async findReplaceableCustomFields({
        projectUuid,
    }: ReplaceCustomFieldsPayload): Promise<ReplaceableCustomFields> {
        const charts =
            await this.savedChartModel.findChartsWithCustomFields(projectUuid);
        const explores = await this.projectModel.findExploresFromCache(
            projectUuid,
            'name',
            charts.map((chart) => chart.tableName),
        );
        const replaceableFields = charts.reduce<ReplaceableCustomFields>(
            (acc, chart) => {
                const explore = explores[chart.tableName];
                if (!explore || isExploreError(explore)) {
                    return acc;
                }
                const replaceableCustomMetrics = findReplaceableCustomMetrics({
                    customMetrics: chart.customMetrics,
                    metrics: getMetrics(explore),
                });
                if (Object.keys(replaceableCustomMetrics).length > 0) {
                    acc[chart.uuid] = {
                        uuid: chart.uuid,
                        label: chart.name,
                        customMetrics: replaceableCustomMetrics,
                    };
                }
                return acc;
            },
            {},
        );

        this.logger.info(
            `Found ${
                Object.keys(replaceableFields).length
            } charts with replaceable/suggested fields in project ${projectUuid}`,
        );
        return replaceableFields;
    }

    async replaceCustomFields({
        beforeEffect,
        userUuid,
        projectUuid,
        organizationUuid,
        replaceFields,
        skipChartsUpdatedAfter,
    }: {
        beforeEffect?: () => Promise<void>;
        userUuid: string;
        organizationUuid: string;
        projectUuid: string;
        replaceFields: ReplaceCustomFields;
        skipChartsUpdatedAfter: Date;
    }): Promise<Array<Pick<SavedChartDAO, 'uuid' | 'name'>>> {
        const updatedChartPromises = Object.entries(replaceFields).map(
            async ([chartUuid, fieldsToReplace]) => {
                const chart = await this.savedChartModel.get(chartUuid);
                if (chart.updatedAt > skipChartsUpdatedAfter) {
                    this.logger.info(
                        `Skipped replace custom fields in chart ${chart.uuid} as it was recently updated.`,
                    );
                    return null;
                }
                const { hasChanges, chartVersion, skippedFields } =
                    maybeReplaceFieldsInChartVersion({
                        fieldsToReplace,
                        chartVersion: chart,
                    });
                if (Object.keys(skippedFields.customMetrics).length > 0) {
                    const skippedReasons: string[] = Object.entries(
                        skippedFields.customMetrics,
                    ).map(([key, { reason }]) => `[${key}] ${reason}`);
                    this.logger.info(
                        `Skipped replace custom fields in chart ${
                            chart.uuid
                        }:\n ${skippedReasons.join('\n')}`,
                    );
                }
                // create new version if any fields were replaced
                if (hasChanges) {
                    if (beforeEffect) await beforeEffect();
                    const connectionAccount = agentExecutionContext.getStore()
                        ?.agentConnectionExecution
                        ? await this.assertAgentConnectionEffect(
                              projectUuid,
                              'replaceCustomFields',
                          )
                        : null;
                    if (
                        connectionAccount &&
                        this.createAuditedAbility(connectionAccount).cannot(
                            'update',
                            subject('SavedChart', {
                                ...chart,
                                projectUuid,
                                organizationUuid,
                            }),
                        )
                    )
                        throw new ForbiddenError();
                    if (connectionAccount) {
                        await this.savedChartModel.createVersion(
                            chartUuid,
                            chartVersion,
                            toSessionUser(connectionAccount),
                            undefined,
                            undefined,
                            getContentWriteAgentIdentity({
                                userUuid,
                                organizationUuid,
                            }),
                        );
                    } else {
                        await this.savedChartModel.createVersion(
                            chartUuid,
                            chartVersion,
                            undefined,
                        );
                    }
                    return { uuid: chart.uuid, name: chart.name };
                }
                return null;
            },
        );
        const updatedCharts = (await Promise.all(updatedChartPromises)).filter(
            isNotNull,
        );
        this.logger.info(
            `Replaced fields in ${updatedCharts.length} charts in project ${projectUuid}`,
        );
        this.analytics.track({
            event: 'custom_fields.replaced',
            userId: userUuid,
            properties: {
                projectId: projectUuid,
                organizationId: organizationUuid,
                chartsCount: Object.keys(updatedCharts).length,
            },
        });
        return updatedCharts;
    }

    async createPreviewFromDbtCloudWebhook(
        projectUuid: string,
        accountId: number,
        runId: number,
        webhookAuth: { rawBody: Buffer | null; signature: string | null },
    ): Promise<string> {
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);

        if (!project.warehouseConnection) {
            throw new ParameterError(
                `Missing warehouse connection for project ${projectUuid}`,
            );
        }

        if (project.dbtConnection.type !== DbtProjectType.DBT_CLOUD_IDE) {
            throw new ParameterError(
                `Project ${projectUuid} is not a dbt Cloud IDE project`,
            );
        }

        const webhookSecret = project.dbtConnection.webhook_hmac_secret;
        if (webhookSecret) {
            if (
                !webhookAuth.rawBody ||
                !webhookAuth.signature ||
                !isValidDbtCloudWebhookSignature(
                    webhookSecret,
                    webhookAuth.rawBody,
                    webhookAuth.signature,
                )
            ) {
                throw new ForbiddenError('Invalid dbt Cloud webhook signature');
            }
        } else {
            this.logger.info(
                `dbt Cloud webhook for project ${projectUuid} processed without signature verification (no webhook_hmac_secret configured)`,
            );
        }

        // todo: fix this
        if (!project.createdByUserUuid) {
            throw new ParameterError(
                `Didn't find user for project ${projectUuid}`,
            );
        }

        // todo: fix this
        const user = await this.userModel.findSessionUserByUUID(
            project.createdByUserUuid,
        );

        const response = await fetch(
            `https://cloud.getdbt.com/api/v2/accounts/${accountId}/runs/${runId}/artifacts/manifest.json`,
            {
                headers: {
                    Authorization: `Bearer ${project.dbtConnection.api_key}`,
                },
            },
        );
        const manifest = await response.json();

        const prId = manifest.metadata.env.DBT_CLOUD_PR_ID;
        const jobId = manifest.metadata.env.DBT_CLOUD_JOB_ID;

        const nodes = Object.values(manifest.nodes);
        Logger.info(`Manifest models ${nodes.length}`);
        // todo: does it error if they use a selector in the job? check logic in dbtBaseProjectAdapter.compileAllExplores
        const models = nodes.filter(
            (node: AnyType) =>
                ['model', 'seed'].includes(node.resource_type) && node.meta,
        ) as DbtRawModelNode[];

        const disableTimestampConversion =
            project.warehouseConnection.type === 'snowflake' &&
            project.warehouseConnection.disableTimestampConversion === true;
        const compileContext = connectionContextFromUser(
            { userUuid: user.userUuid, isRegisteredUser: true },
            {
                organizationUuid: project.organizationUuid,
                queryContext: null,
                purpose: 'compile',
            },
        );
        const resolveCredentials =
            this.lightdashConfig.warehouseClient
                .resolveDbtCloudPreviewCredentials;
        const previewName = `preview_${jobId}_${prId}`;
        const findPreview = async () => {
            Logger.info(`Preview name: ${previewName}`);
            Logger.info(`Find all project for: ${project.organizationUuid}`);
            const allProjects =
                await this.projectModel.getAllByOrganizationUuid(
                    project.organizationUuid,
                );
            return allProjects.find(
                (p) => p.name === previewName && p.type === ProjectType.PREVIEW,
            );
        };
        const createPreviewData = (
            credentials: CreateWarehouseCredentials,
        ): CreateProject => ({
            name: previewName,
            type: ProjectType.PREVIEW,
            warehouseConnection: maybeOverrideWarehouseConnection(credentials, {
                schema: `dbt_cloud_pr_${jobId}_${prId}`,
            }),
            dbtConnection: { type: DbtProjectType.NONE },
            upstreamProjectUuid: projectUuid,
            dbtVersion: project.dbtVersion,
        });
        let previewExists = resolveCredentials
            ? await findPreview()
            : undefined;
        let previewData: CreateProject | null = null;
        let warehouseRef: WarehouseClientRef;
        if (resolveCredentials) {
            if (!previewExists) {
                previewData = createPreviewData(project.warehouseConnection);
                await this.validateProjectCreationPermissions(
                    user,
                    previewData,
                );
            }
            const { warehouseCredentials } =
                await this.warehouseClientFactory.resolveWarehouseCredentials(
                    {
                        kind: 'binding',
                        projectUuid,
                        binding: { kind: 'original' },
                    },
                    compileContext,
                );
            if (previewData) {
                const {
                    userWarehouseCredentialsUuid: _userWarehouseCredentialsUuid,
                    ...credentials
                } = warehouseCredentials;
                previewData.warehouseConnection =
                    maybeOverrideWarehouseConnection(credentials, {
                        schema: `dbt_cloud_pr_${jobId}_${prId}`,
                    });
            }
            warehouseRef = {
                kind: 'compile',
                projectUuid,
                credentials: warehouseCredentials,
            };
        } else {
            warehouseRef = {
                kind: 'bypass',
                mode: 'dbt_cloud_preview_webhook',
                projectUuid,
                credentials: prepareWarehouseOAuthCredentials(
                    project.warehouseConnection,
                ),
            };
        }
        const { convertedExplores, exploreErrors } =
            await this.warehouseClientFactory.withWarehouseClient(
                warehouseRef,
                compileContext,
                async ({ warehouseClient }) => {
                    const [dbtModelNode, validationErrors] =
                        DbtBaseProjectAdapter._validateDbtModel(
                            warehouseClient.getAdapterType(),
                            models,
                            DbtManifestVersion.V12,
                        );
                    const explores = await convertExplores(
                        dbtModelNode,
                        false,
                        warehouseClient.getAdapterType(),
                        warehouseClient,
                        {
                            spotlight: {
                                default_visibility: 'hide', // todo: pass correct config
                            },
                            defaults: project.projectDefaults,
                        },
                        {
                            disableTimestampConversion,
                            modelInventory:
                                getModelInventoryFromManifest(manifest),
                            allowCrossSourceJoinFallback:
                                manifest.lightdash_model_inventory_complete !==
                                false,
                            postProcessors: [preAggregatePostProcessor],
                        },
                    );
                    return {
                        convertedExplores: explores,
                        exploreErrors: validationErrors,
                    };
                },
            );
        Logger.info(`Explore count: ${convertedExplores.length}`);
        if (!resolveCredentials) {
            previewExists = await findPreview();
        }
        let projectToSetExplores: string;
        Logger.info(`Preview exists: ${previewExists}`);
        if (previewExists) {
            projectToSetExplores = previewExists.projectUuid;
        } else {
            const newPreview = await this.createWithoutCompile(
                user,
                previewData ?? createPreviewData(project.warehouseConnection),
                RequestMethod.WEB_APP, // TODO: fix context
                undefined,
                { mode: 'sync' },
            );
            await this.throwIfPreviewCopyFailed(newPreview);
            projectToSetExplores = newPreview.project.projectUuid;
        }

        Logger.info(`Set explores for: ${projectToSetExplores}`);
        const webhookSave = {
            userUuid: user.userUuid,
            projectUuid: projectToSetExplores,
            explores: [...convertedExplores, ...exploreErrors],
            compilationSource: 'refresh_dbt' as const,
            jobUuid: null,
            requestMethod: 'api' as const,
            projectConfigDefaults: project.projectDefaults,
            complete: true,
        };
        if (
            (await this.projectModel.getConnectionRoute(projectToSetExplores, {
                kind: 'original',
            })) === 'multi'
        ) {
            await this.saveExploresKeepingExtraConnections(webhookSave);
        } else {
            await this.saveExploresToCacheAndIndexCatalog(webhookSave);
        }

        Logger.info(`Schedule validation:`, {
            userUuid: user.userUuid,
            projectUuid: projectToSetExplores,
            context: 'cli', // todo: fix me
            organizationUuid: project.organizationUuid,
        });
        await this.schedulerClient.generateValidation({
            userUuid: user.userUuid,
            projectUuid: projectToSetExplores,
            context: 'cli', // todo: fix me
            organizationUuid: project.organizationUuid,
        });
        return projectToSetExplores;
    }

    async getBigqueryDatasets(user: SessionUser, projectId: string) {
        // At this point, there might not be any projects
        // so we can't check any permissions here.
        // Bigquery will handle the permissions
        const refreshToken = await this.userOAuthGrantsModel.getRefreshToken(
            user.userUuid,
            OpenIdIdentityIssuerType.GOOGLE,
        );

        if (projectId.length === 0) {
            // Need to provide a projectId to get datasets
            return [];
        }
        // Validate refresh token has the right bigquery scopes
        await UserService.generateGoogleAccessToken(refreshToken, 'bigquery');
        try {
            const datasets = await BigqueryWarehouseClient.getDatabases(
                projectId,
                refreshToken,
            );
            return datasets;
        } catch (error) {
            this.logger.error(
                `getBigqueryDatasets error: ${JSON.stringify(error)}`,
            );

            if (BigqueryWarehouseClient.isBigqueryError(error)) {
                // This can throw other errors, like for example, if you use a projectId you don't have access
                // Or this projectId does not have bigquery enabled
                if (error.errors[0].reason === 'notFound') {
                    throw new NotFoundError(
                        `Project ${projectId} not found on BigQuery`,
                    );
                }
                throw new WarehouseConnectionError(
                    `Failed to get datasets from BigQuery`,
                );
            }
            throw new UnexpectedServerError('Failed to get datasets');
        }
    }

    async getBigqueryDatasetsFromKeyfile(
        user: SessionUser,
        keyfileContents: Record<string, unknown>,
    ) {
        const { organizationUuid } = user;
        if (!organizationUuid) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('Project', {
                    organizationUuid,
                    type: ProjectType.DEFAULT,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        try {
            return await BigqueryWarehouseClient.getDatasetsWithKeyfile(
                keyfileContents,
            );
        } catch (error) {
            if (error instanceof ParameterError) throw error;
            this.logger.warn(
                `getBigqueryDatasetsFromKeyfile error: ${getErrorMessage(error)}`,
            );
            throw new WarehouseConnectionError(
                'Could not list datasets with this key file',
            );
        }
    }

    async getBigqueryProjects(user: SessionUser) {
        // At this point, there might not be any projects
        // so we can't check any permissions here.
        // Bigquery will handle the permissions
        const refreshToken = await this.userOAuthGrantsModel.getRefreshToken(
            user.userUuid,
            OpenIdIdentityIssuerType.GOOGLE,
        );

        // Validate refresh token has the right bigquery scopes and get access token
        const accessToken = await UserService.generateGoogleAccessToken(
            refreshToken,
            'bigquery',
        );

        try {
            const projects =
                await BigqueryWarehouseClient.getProjects(accessToken);
            return projects;
        } catch (error) {
            this.logger.error(
                `getBigqueryProjects error: ${JSON.stringify(error)}`,
            );

            if (BigqueryWarehouseClient.isBigqueryError(error)) {
                throw new WarehouseConnectionError(
                    `Failed to get projects from BigQuery`,
                );
            }
            throw new UnexpectedServerError('Failed to get projects');
        }
    }

    async getBigqueryProjectRecommendation(user: SessionUser) {
        // At this point, there might not be any projects
        // so we can't check any permissions here.
        // Bigquery will handle the permissions
        const refreshToken = await this.userOAuthGrantsModel.getRefreshToken(
            user.userUuid,
            OpenIdIdentityIssuerType.GOOGLE,
        );
        const accessToken = await UserService.generateGoogleAccessToken(
            refreshToken,
            'bigquery',
        );

        try {
            const projects =
                await BigqueryWarehouseClient.getProjects(accessToken);
            return await BigqueryWarehouseClient.getProjectRecommendation(
                projects,
                refreshToken,
            );
        } catch (error) {
            this.logger.error(
                `getBigqueryProjectRecommendation error: ${JSON.stringify(error)}`,
            );

            if (BigqueryWarehouseClient.isBigqueryError(error)) {
                throw new WarehouseConnectionError(
                    'Failed to get a project recommendation from BigQuery',
                );
            }
            throw new UnexpectedServerError(
                'Failed to get a project recommendation',
            );
        }
    }

    // eslint-disable-next-line class-methods-use-this
    getUserQueryTags(account: Account) {
        if (account.isJwtUser()) {
            return {
                embed: 'true',
                external_id: account.user.id,
            };
        }
        return {
            user_uuid: account.user.id,
        };
    }

    private async getParameterDefinitionSources(
        projectUuid: string,
        explores: Explore[],
        preloadedProjectParameters?: DbProjectParameter[],
    ): Promise<
        Pick<
            ParameterFallbackSources,
            'projectDefinitions' | 'exploreDefinitions'
        >
    > {
        const parameterConfigs =
            preloadedProjectParameters ??
            (await this.projectParametersModel.find(projectUuid));
        return {
            projectDefinitions: Object.fromEntries(
                parameterConfigs.map((p) => [p.name, p.config]),
            ),
            exploreDefinitions: explores.reduce<ParameterDefinitions>(
                (acc, explore) => ({
                    ...acc,
                    ...getAvailableParametersFromTables(
                        Object.values(explore.tables),
                    ),
                }),
                {},
            ),
        };
    }

    private async getParameterFallbackSources(
        projectUuid: string,
        explores: Explore[],
        preloadedProjectParameters?: DbProjectParameter[],
    ): Promise<ParameterFallbackSources> {
        const { projectDefinitions, exploreDefinitions } =
            await this.getParameterDefinitionSources(
                projectUuid,
                explores,
                preloadedProjectParameters,
            );

        // A `today` or relative default is taken in the project's query timezone, so "today" means
        // the same day the project's date dimensions report. Only look the zone up when
        // a definition actually needs it.
        const hasRelativeDefault = [
            ...Object.values(projectDefinitions),
            ...Object.values(exploreDefinitions),
        ].some(isRelativeParameterDefault);
        const now = new Date();
        const timezone = hasRelativeDefault
            ? await this.getQueryTimezoneForProject(projectUuid)
            : null;

        return {
            projectDefinitions,
            exploreDefinitions,
            virtualViewSavedValues: explores.reduce<ParametersValuesMap>(
                (acc, explore) => ({
                    ...acc,
                    ...explore.savedParameterValues,
                }),
                {},
            ),
            now,
            timezone,
        };
    }

    /**
     * Combines parameter values from multiple sources in order of priority:
     * 1. Request parameters (highest priority)
     * 2. Saved chart/dashboard parameters
     * 3. Virtual view saved parameter values
     * 4. Default explore parameters values
     * 5. Default project parameters values (lowest priority)
     */
    public async combineParameters(
        projectUuid: string,
        explore?: Explore,
        requestParameters?: ParametersValuesMap,
        savedParameters?: ParametersValuesMap,
        preloadedProjectParameters?: DbProjectParameter[],
    ): Promise<ParametersValuesMap> {
        const fallbackSources = await this.getParameterFallbackSources(
            projectUuid,
            explore ? [explore] : [],
            preloadedProjectParameters,
        );
        // Values outside a parameter's fixed options fall through to the next source
        const definitions = getEffectiveParameterDefinitions(fallbackSources);
        return {
            ...resolveFallbackParameterValues(fallbackSources),
            ...omitDisallowedParameterValues(
                savedParameters || {},
                definitions,
            ),
            ...omitDisallowedParameterValues(
                requestParameters || {},
                definitions,
            ),
        };
    }

    // Dashboard value, else definition default, else chart-saved value, else fallback chain
    public async resolveDashboardTileParameters({
        projectUuid,
        explore,
        dashboardValues,
        chartSavedValues,
        excludedKeys,
        preloadedProjectParameters,
    }: DashboardTileParameterInputs & {
        projectUuid: string;
        explore: Explore;
        preloadedProjectParameters: DbProjectParameter[] | null;
    }): Promise<ParametersValuesMap> {
        const fallbackSources = await this.getParameterFallbackSources(
            projectUuid,
            [explore],
            preloadedProjectParameters ?? undefined,
        );
        return resolveDashboardTileParameters({
            fallbackSources,
            dashboardValues,
            chartSavedValues,
            excludedKeys,
        });
    }

    // Tile overrides only, for queries that apply the fallback chain themselves (merge sources)
    public async getDashboardTileParameterOverrides({
        projectUuid,
        explores,
        dashboardValues,
        chartSavedValues,
        excludedKeys,
    }: DashboardTileParameterInputs & {
        projectUuid: string;
        explores: Explore[];
    }): Promise<ParametersValuesMap> {
        const definitionSources = await this.getParameterDefinitionSources(
            projectUuid,
            explores,
        );
        return getDashboardTileParameterOverrides({
            definitions: getEffectiveParameterDefinitions(definitionSources),
            dashboardValues,
            chartSavedValues,
            excludedKeys,
        });
    }

    /**
     * Resolves effective parameter values for a virtual view by merging
     * project defaults with explicitly provided values, filtered to only
     * parameters referenced in the SQL.
     */
    private async resolveVirtualViewParameters(
        projectUuid: string,
        sql: string,
        parameterValues?: ParametersValuesMap,
    ): Promise<ParametersValuesMap | undefined> {
        const referencedParams = getParameterReferences(sql);
        if (referencedParams.length === 0) return undefined;

        const allValues = await this.combineParameters(
            projectUuid,
            undefined,
            parameterValues,
        );
        const filtered = Object.fromEntries(
            Object.entries(allValues).filter(([key]) =>
                referencedParams.includes(key),
            ),
        );
        return Object.keys(filtered).length > 0 ? filtered : undefined;
    }

    async validateVirtualViewParameterReferences(
        projectUuid: string,
        sql: string,
        parameterValues?: ParametersValuesMap,
    ): Promise<void> {
        const references = getParameterReferences(sql);
        const definitions = await this.projectParametersModel.find(projectUuid);
        const definitionsByName = new Map(
            definitions.map((definition) => [definition.name, definition]),
        );
        const unknown = references.filter(
            (name) =>
                !definitionsByName.has(name) && !isReservedParameterName(name),
        );
        if (unknown.length > 0) {
            throw new ParameterError(
                `Virtual view references unknown parameters: ${unknown.join(', ')}`,
            );
        }
        const missing = references.filter((name) => {
            const definition = definitionsByName.get(name);
            if (!definition && isReservedParameterName(name)) return false;
            return (
                !(name in (parameterValues ?? {})) &&
                definition?.config.default === undefined
            );
        });
        if (missing.length > 0) {
            throw new ParameterError(
                `Virtual view is missing values for required parameters: ${missing.join(', ')}`,
            );
        }
    }

    static isChartEmbed(account: Account) {
        if (!isJwtUser(account)) return false;

        return account.access.content.type === 'chart';
    }
}
