import { subject } from '@casl/ability';
import {
    Account,
    addDashboardFiltersToMetricQuery,
    addFiltersToMetricQuery,
    AgentCapability,
    AiAccessRefusalReason,
    AiAccessRefusedError,
    AnonymousAccount,
    ApiExecuteAsyncDashboardChartQueryResults,
    ApiExecuteAsyncDashboardSqlChartQueryResults,
    ApiExecuteAsyncSqlQueryResults,
    ApiPreAggregateStatsResults,
    applyChartFilterOverridesToMetricQuery,
    applyDashboardFiltersForTile,
    assertIsAccountWithOrg,
    assertRegisteredAccount,
    assertUnreachable,
    AttachmentNotOwnedError,
    BigqueryTokenError,
    buildMergeQueryFromMergeDefinition,
    buildWarehouseColumnTotals,
    buildWarehouseRowTotals,
    CalculateSubtotalsFromQuery,
    CalculateTotalFromQuery,
    canEmbedViewerResolveTileParameters,
    ChartType,
    CompiledDimension,
    CreateWarehouseCredentials,
    CustomSqlQueryForbiddenError,
    DashboardFilters,
    DashboardPreAggregateAudit,
    DEFAULT_RESULTS_PAGE_SIZE,
    derivePivotConfigurationFromChart,
    Dimension,
    DimensionType,
    DownloadFileType,
    DuckdbConnectionType,
    ExpiredQueryError,
    Explore,
    ExploreCompiler,
    ExploreError,
    ExploreType,
    EXTERNAL_SOURCE_NOT_READY_MESSAGE,
    ExternalSourceScope,
    ExternalSourceStatus,
    FeatureFlags,
    FieldType,
    ForbiddenError,
    formatItemValue,
    formatRawDateValue,
    formatRawRows,
    formatRawValue,
    formatRow,
    formatRows,
    friendlyName,
    getAccountUserTimezone,
    getAgentConnectionGrantRef,
    getAiExecutionCredentialUuid,
    getApiSourceQueryIssues,
    getColumnTimezone,
    getDashboardFiltersForExplore,
    getDateZoomFromRequestParameters,
    getDimensionMapFromTables,
    getDimensions,
    getDimensionsWithValidParameters,
    getDocumentRuntimeChartConfig,
    getEmbedExcludedParameterKeys,
    getEmbedParameterValues,
    getEmbedWriteSpaceUuids,
    getErrorMessage,
    getFieldFormatOverrideProps,
    getFieldsFromMetricQuery,
    getItemId,
    getItemMap,
    getLiveSourceErrorOrigin,
    getMergeColumnTotals,
    getMetricOverridesWithPopInheritance,
    getMetrics,
    getMetricsWithValidParameters,
    getPivotValueColumnName,
    getQueryCostEstimateSettings,
    getSubtotalDimensionGroups,
    getTruncatedLiveResultNotice,
    getUserAttributeQueryTags,
    hasReservedParameterReference,
    isAiAccessQueryContext,
    isAiAgentContent,
    isBigqueryTokenErrorMessage,
    isCartesianChartConfig,
    isCustomBinDimension,
    isCustomDimension,
    isCustomSqlDimension,
    isDashboardChartTileType,
    isDashboardSqlChartTile,
    isDateItem,
    isDateZoomRefusedOnExplore,
    isExecuteAsyncChartRequestParams,
    isExploreError,
    isExternalSourceReady,
    isField,
    isJwtUser,
    isMergeMetricSource,
    isMergeResultSource,
    isMetric,
    isTimestampConversionEnabled,
    isValidTimezone,
    isVizTableConfig,
    ItemsMap,
    KnexPaginateArgs,
    KnexPaginatedData,
    LightdashError,
    limitEmbedActor,
    LiveExploreSwitchedOffError,
    MAX_RESULTS_CACHE_INVALIDATION_EXPLORES,
    MAX_RESULTS_CACHE_TTL_SECONDS,
    MergeQuery,
    MetricQuery,
    MissingConfigError,
    normalizeIndexColumns,
    NotFoundError,
    NotImplementedError,
    NotSupportedError,
    OrganizationAccessStatus,
    OTHER_PIVOT_KEY,
    OTHER_PIVOT_LABEL,
    ParameterError,
    ParseError,
    PersistentDownloadFileAccessMode,
    PivotConfig,
    PivotConfiguration,
    PreviewWarehouseSignInExpiredError,
    ProjectType,
    QueryExecutionContext,
    QueryHistoryListFilters,
    QueryHistoryStatus,
    QuerySourceType,
    resolveQueryTimezone,
    ResultRow,
    ResultsCacheMissReason,
    ResultsCacheStatsContextGroup,
    ResultsExpiredError,
    S3Error,
    SchedulerFormat,
    SortField,
    SqlChart,
    SupportedDbtAdapter,
    TimeFrames,
    toLiveResultNoticesMetadata,
    TrialExpiredError,
    UnexpectedServerError,
    unmarkBraces,
    UserAccessControls,
    WarehouseClient,
    WarehouseConnectionError,
    WarehouseQueryError,
    WarehouseQueryTimeoutError,
    WarehouseTypes,
    withAgentMarkerTag,
    XlsxExportContent,
    type AgentIdentityClaim,
    type AiExecutionPlan,
    type AndFilterGroup,
    type ApiCompiledMergeQueryResults,
    type ApiConnectorType,
    type ApiDownloadAsyncQueryResults,
    type ApiDownloadAsyncQueryResultsAsCsv,
    type ApiDownloadAsyncQueryResultsAsXlsx,
    type ApiExecuteAsyncFieldValueSearchResults,
    type ApiExecuteAsyncMergeQueryResults,
    type ApiExecuteAsyncMetricQueryResults,
    type ApiExecuteAsyncSavedChartQueryResults,
    type ApiGetAsyncQueryResults,
    type ApiQueryHistoryListResponse,
    type ApiSourceExplore,
    type ApiSourcePayload,
    type ApiSourceQueryIssue,
    type CacheMetadata,
    type CalculateTotalKind,
    type CompiledCustomSqlDimension,
    type CompiledMetric,
    type ComposerChartOwner,
    type ComposerChartRunSource,
    type CustomDimension,
    type DashboardDAO,
    type DashboardTileParameterInputs,
    type DateZoom,
    type DocumentQueryReference,
    type DocumentSqlChart,
    type DuckdbSourceQuery,
    type ExecuteAsyncApiQueryRequestParams,
    type ExecuteAsyncComposeMergeQueryRequestParams,
    type ExecuteAsyncComposeSqlQueryRequestParams,
    type ExecuteAsyncDashboardChartRequestParams,
    type ExecuteAsyncExternalSqlQueryRequestParams,
    type ExecuteAsyncFieldValueSearchRequestParams,
    type ExecuteAsyncMetricQueryRequestParams,
    type ExecuteAsyncPythonQueryRequestParams,
    type ExecuteAsyncQueryRequestParams,
    type ExecuteAsyncSavedChartRequestParams,
    type ExecuteAsyncUnderlyingDataRequestParams,
    type ExploresResultsCacheInvalidation,
    type ExternalSourceTableReference,
    type FieldValueSearchResult,
    type Filters,
    type IntrinsicUserAttributes,
    type InvalidateExploresResultsCache,
    type LiveResultNotice,
    type LiveSourceErrorCode,
    type MergeQueryChart,
    type MergeQueryExecutionMode,
    type Organization,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type PivotRowTotalsByIndex,
    type PivotValuesColumn,
    type PreAggregateFallbackReason,
    type Project,
    type QueryCostEstimate,
    type QueryHistory,
    type QueryResultProducer,
    type QueryResultReader,
    type QuerySurface,
    type QueryUsageMetadata,
    type ReadyQueryResultsPage,
    type RegisteredAccount,
    type ResultColumns,
    type ResultsCacheInvalidation,
    type ResultsCacheStats,
    type ResultsCacheStatsDays,
    type ResultsCacheTtlProjections,
    type RunQueryTags,
    type SavedChartDAO,
    type SavedChartVisualization,
    type SavedMergeDefinition,
    type SessionUser,
    type SpaceSummaryBase,
    type UserAttributeValueMap,
    type WarehouseExecuteAsyncQuery,
    type WarehouseExecutionStats,
    type WarehousePhaseTimings,
    type WarehouseResults,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import {
    AnalyticsQueryCancelledError,
    AnalyticsQueryError,
    DuckdbWarehouseClient,
    mapFieldTypeFromDuckdbTypeName,
    warehouseSqlBuilderFromType,
} from '@lightdash/warehouses';
import { trace } from '@opentelemetry/api';
import * as Sentry from '@sentry/node';
import { omit } from 'es-toolkit/compat';
import moment from 'moment';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Readable, Writable } from 'stream';
import { pipeline as pipeStreams } from 'stream/promises';
import { getEmbeddedUsageAttribution } from '../../analytics/embeddedUsage';
import { DownloadCsv } from '../../analytics/LightdashAnalytics';
import { getEmbedActorChartSpaceUuids } from '../../auth/account';
import {
    fromServiceAccount,
    fromSession,
    toSessionUser,
} from '../../auth/account/account';
import { refuseCapture } from '../../auth/operationAccess/accessLimit';
import { destroyS3Body } from '../../clients/Aws/s3Streams';
import { transformAndExportResults } from '../../clients/Aws/transformAndExportResults';
import { type FileStorageClient } from '../../clients/FileStorage/FileStorageClient';
import {
    NatsNoRespondersError,
    type INatsClient,
} from '../../clients/NatsClient';
import { createLocalParquetUploadStream } from '../../clients/ResultsFileStorageClients/LocalParquetUploadStream';
import { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import { type DbExternalSourceTable } from '../../database/entities/externalSources';
import type { DbProjectParameter } from '../../database/entities/projectParameters';
import type { QueryHistoryCacheOutcome } from '../../database/entities/queryHistory';
import { isAgentScopedQueryContext } from '../../ee/services/ai/utils/scopedSqlContexts';
import {
    findSqlScopeViolations,
    formatSqlScopeError,
} from '../../ee/services/ai/utils/sqlScope';
import {
    logQueryResultsExported,
    logQueryResultsPageServed,
    logQueryResultsStreamed,
} from '../../logging/dataAccessAudit';
import Logger from '../../logging/logger';
import { measureTime } from '../../logging/measureTime';
import {
    getStorageAuditContext,
    withStorageAudit,
} from '../../logging/storageAudit';
import {
    getAppContext,
    getQueryRequestContext,
    getSchedulerContext,
} from '../../logging/winston';
import { ContentDraftModel } from '../../models/ContentDraftModel';
import { DownloadAuditModel } from '../../models/DownloadAuditModel';
import {
    mapQueryHistoryRowToListItem,
    QueryHistoryModel,
    QueryPollingTimeoutError,
    type CachedResultsContent,
} from '../../models/QueryHistoryModel/QueryHistoryModel';
import type { SavedSqlModel } from '../../models/SavedSqlModel';
import type { ConnectionRouteWithOriginal } from '../../models/WarehouseConnectionRouter/WarehouseConnectionRouter';
import type { AsyncQueryJobPayload } from '../../nats/natsConfig';
import PrometheusMetrics from '../../prometheus/PrometheusMetrics';
import {
    compileMetricQuery,
    validateMetricQueryFields,
} from '../../queryCompiler';
import type { SchedulerClient } from '../../scheduler/SchedulerClient';
import { markAlreadyReported } from '../../sentry/aiAgentErrors';
import { LIVE_SOURCE_ERROR_CODE_SENTRY_TAG } from '../../sentry/ignoredErrors';
import { traceSpan, type TraceSpan } from '../../tracing/tracing';
import { wrapSentryTransaction } from '../../utils';
import { isAiServiceAccountPermissionError } from '../../utils/aiServiceAccountErrors';
import {
    metricQueryWithLimit as applyMetricQueryLimit,
    isCellLimitTruncated,
} from '../../utils/csvLimitUtils';
import {
    getDuckdbPreAggregateSqlTable,
    getJsonlReferenceSelect,
    quoteDuckdbIdentifier,
} from '../../utils/duckdb/duckdbSqlTables';
import { getDuckdbRuntimeConfig } from '../../utils/duckdb/getDuckdbRuntimeConfig';
import { sanitizeDuckdbError } from '../../utils/duckdb/sanitizeDuckdbError';
import { isAiAgentEmbedAccount } from '../../utils/embedAiAgentAccount';
import { redactItemsMapSql } from '../../utils/embedCompiledSql';
import {
    canSearchEmbedFilterField,
    getEffectiveEmbedDashboardFilters,
    getEmbedFilterValueSearchScope,
    getEmbedSearchSiblingFilters,
    isEmbedParameterOptionsField,
} from '../../utils/embedDashboardFilters';
import { getSavedTileDateZoom } from '../../utils/embedDateZoom';
import {
    generateGenericFileId,
    processFieldsForExport,
    streamJsonlData,
} from '../../utils/FileDownloadUtils/FileDownloadUtils';
import {
    prepareFlatPivotExport,
    unpivotResultsStream,
} from '../../utils/flatPivotExport';
import { composeMergeReferenceTable } from '../../utils/QueryBuilder/composeMergeSql';
import { updateExploreWithDateZoom } from '../../utils/QueryBuilder/dateZoom';
import { getSqlBuilderForExplore } from '../../utils/QueryBuilder/getSqlBuilderForExplore';
import {
    buildMergeResultMetricQuery,
    MergeQueryComposer,
} from '../../utils/QueryBuilder/MergeQueryComposer';
import {
    buildMergeTotalsSql,
    MERGE_TOTALS_REFERENCE_TABLE,
} from '../../utils/QueryBuilder/mergeTotalsSql';
import { safeReplaceParametersWithSqlBuilder } from '../../utils/QueryBuilder/parameters';
import { PivotQueryBuilder } from '../../utils/QueryBuilder/PivotQueryBuilder';
import { QueryComposer } from '../../utils/QueryBuilder/QueryComposer';
import {
    SQL_QUERY_MOCK_EXPLORER_NAME,
    SqlQueryComposer,
    type SqlQueryColumn,
} from '../../utils/QueryBuilder/SqlQueryComposer';
import { TotalQueryBuilder } from '../../utils/QueryBuilder/TotalQueryBuilder';
import {
    applyLimitToSqlQuery,
    hasBlockingTotalFilters,
    replaceUserAttributesAsStrings,
    withValuesMarkedAsData,
} from '../../utils/QueryBuilder/utils';
import {
    assertQueryConnectionBinding,
    isConnectionProducedQuery,
    isSameResultAgent,
    type ResultEntitlementFingerprintForms,
    type ResultEntitlementScope,
} from '../../utils/queryResultProducer';
import { runWithConcurrency } from '../../utils/runWithConcurrency';
import {
    personaliseSharedSignInError,
    personaliseStoredSharedSignInError,
} from '../../utils/sharedSignInExpiry';
import { splitJsonlStream } from '../../utils/streamUtils';
import { type SubtotalExportLevel } from '../../utils/subtotalExport';
import { SubtotalsCalculator } from '../../utils/SubtotalsCalculator';
import { copyWarehouseCredentialVersions } from '../../utils/warehouseCredentialVersion';
import {
    agentExecutionContext,
    buildQueryAgentIdentity,
    buildResultReader,
    getContentWriteAgentIdentity,
} from '../AiAccessService/agentExecutionContext';
import type { AiAccessEvaluation } from '../AiAccessService/AiAccessService';
import {
    getQueryResultEntitlementFingerprint,
    getQueryResultEntitlementFingerprintForms,
    getQueryResultNodeKind,
    getQueryResultRequestParameters,
    getQuerySourceParameters,
    resolveResultEntitlementScope,
    type TrustedQueryResultParameters,
} from '../AiAccessService/queryResultLineage';
import type {
    CacheServiceUser,
    ICacheService,
} from '../CacheService/ICacheService';
import { cacheMiss, CreateCacheResult } from '../CacheService/types';
import type { CacheHitCacheResult } from '../CacheService/types';
import type { ComposerChartService } from '../ComposerChartService/ComposerChartService';
import { CsvService } from '../CsvService/CsvService';
import { DocumentQueryContext } from '../DocumentService/DocumentQueryContext';
import type { DocumentService } from '../DocumentService/DocumentService';
import { ExcelService } from '../ExcelService/ExcelService';
import { OrganizationAccessService } from '../OrganizationAccessService/OrganizationAccessService';
import { resolveOrganizationExportLimits } from '../OrganizationSettingsService/resolveExportLimits';
import { PersistentDownloadFileService } from '../PersistentDownloadFileService/PersistentDownloadFileService';
import { PivotTableService } from '../PivotTableService/PivotTableService';
import { getAnalyticsActivityWindow } from '../ProjectService/analyticsProject/getAnalyticsActivityWindow';
import { developmentView } from '../ProjectService/developmentView';
import {
    getCustomDimensionFieldValuesMetricQuery,
    getFieldValuesMetricQuery,
    matchLiveFieldValues,
    type LiveFieldValuesMatch,
} from '../ProjectService/fieldValuesQueryBuilder';
import {
    convertDashboardParametersToValuesMap,
    getAvailableParameterDefinitions,
    getDashboardTileParameterLayer,
    getEnabledParameterControls,
} from '../ProjectService/parameters';
import {
    ProjectService,
    type ProjectServiceArguments,
} from '../ProjectService/ProjectService';
import {
    getNextAndPreviousPage,
    validatePagination,
} from '../ProjectService/resultsPagination';
import type {
    LiveQueryCall,
    MeteredLiveSource,
} from '../QuerySourceService/live/calls';
import { toLiveQueryError } from '../QuerySourceService/live/explores/definition';
import {
    getMetricQueryReads,
    governLiveQuery,
} from '../QuerySourceService/live/governance';
import { getLiveLimits } from '../QuerySourceService/live/integration';
import {
    runLivePipeline,
    toNarrowedRowLimitError,
} from '../QuerySourceService/live/pipeline/pipeline';
import {
    getSingleLiveFetch,
    planLiveQuery,
    readEveryLiveRow,
} from '../QuerySourceService/live/pipeline/plan';
import { runLiveSqlLocalStep } from '../QuerySourceService/live/pipeline/sqlQuery';
import {
    getLiveSqlNotices,
    getTruncatedNotice,
} from '../QuerySourceService/live/query/notices';
import {
    getLiveQueryFailure,
    getLiveQueryOutcome,
    isLiveSourceErrorReportable,
    type LiveQueryOutcome,
} from '../QuerySourceService/live/query/outcome';
import {
    getLiveQueryShape,
    type LiveQueryShape,
} from '../QuerySourceService/live/query/queryShape';
import { refuseLiveQuery } from '../QuerySourceService/live/query/refuse';
import {
    runLiveRequest,
    type LiveQueryResult,
} from '../QuerySourceService/live/query/run';
import {
    compileLiveSql,
    compileLiveSqlRows,
    describeLiveSql,
    getLiveSqlTables,
    LIVE_SQL_SCHEMA,
    type LiveSqlChart,
    type LiveSqlRun,
} from '../QuerySourceService/live/sqlRunner';
import type { QuerySourceService } from '../QuerySourceService/QuerySourceService';
import type { LiveSourceResolver } from '../QuerySourceService/sources/ApiQuerySource';
import {
    buildResultsCacheStats,
    getContextsInGroup,
    RESULTS_CACHE_RECOMMENDATION_THRESHOLDS,
} from '../ResultsCacheStats/resultsCacheStats';
import {
    buildResultsCacheTtlProjections,
    TTL_PROJECTION_MAX_RUNS,
} from '../ResultsCacheStats/ttlProjections';
import { applyOpenChartDraft } from '../SavedChartsService/chartDraftOverlay';
import { assertCanReplaceChartFilters } from '../SchedulerService/chartFilterOverridesAccess';
import type { UnfurlService } from '../UnfurlService/UnfurlService';
import {
    auditAndFilterExplore,
    auditMetricQueryAttributeAccess,
} from '../UserAttributesService/userAttributeAudit';
import {
    applyUserAccessControlOverrides,
    exploreHasFilteredAttribute,
    getFilteredExplore,
    persistUserAccessControlOverrides,
    restoreUserAccessControlOverrides,
    type UserAccessControlOverrides,
} from '../UserAttributesService/UserAttributeUtils';
import { trustedAgentQueryTags } from '../WarehouseClientFactory/agentQueryTags';
import {
    connectionContextFromAccount,
    connectionContextFromUser,
    connectionSurfaceFromQuerySurface,
    getAccountAgentIdentityFacts,
    querySurfaceFromConnectionSurface,
} from '../WarehouseClientFactory/ConnectionContext';
import { WarehouseClientFactory } from '../WarehouseClientFactory/WarehouseClientFactory';
import { captureAiAgentQueryError } from './captureAiAgentQueryError';
import { getChartImageRenderOverrides } from './chartImageRender';
import { discoverColumns } from './columnDiscovery';
import {
    COMPOSE_ENGINE_MISSING_EXTERNAL_SOURCES_STORAGE_MESSAGE,
    EXTERNAL_SOURCES_OBJECT_PREFIX,
    type ComposeEngineClient,
} from './ComposeEngineClient';
import {
    assertPivotColumnsExist,
    assertPivotWithinColumnLimit,
    getPivotColumnReferences,
} from './composePivot';
import {
    setPhaseTimingAttributes,
    traceComposerQueryStage,
    type ComposerQuerySource,
    type ComposerQueryStage,
    type ComposerStageTimedCallback,
} from './composerQueryStage';
import {
    stageComposerFiles,
    stageComposerResults,
} from './ComposerResultStaging';
import {
    createDashboardFieldResolver,
    resolveDashboardDateFilters,
    type DashboardFieldResolver,
} from './dashboardDateFilters';
import { getValidatedDashboardSorts } from './dashboardSorts';
import { DuckdbQueryRefusal } from './DuckdbQueryRefusal';
import { getPivotedColumns } from './getPivotedColumns';
import { getUnderlyingDataAvailableTables } from './getUnderlyingDataAvailableTables';
import {
    getColumnsFromItemsMap,
    getUnpivotedColumns,
} from './getUnpivotedColumns';
import {
    applyDashboardFiltersToMergeQuery,
    applyFilterOverridesToMergeQuery,
    formatRefusedMergeDashboardFilters,
    formatRefusedMergeSourceMappings,
    type MergeSourceExplores,
} from './mergeDashboardFilters';
import { MergedChartRun } from './MergedChartRun';
import {
    applyMergeExportLimit,
    buildComposeMergeOriginalColumns,
    buildMergeLegNode,
    buildMergeRowCapGuard,
    getMergeResultSourceCutShortError,
    getMergeSourceLabels,
    planMergeSourceTotalLegs,
    withBareCalculationItems,
} from './mergeQueryExecution';
import {
    buildMergeExecutedEvent,
    buildMergeRefusedEvent,
    buildMergeRefusedEventFromErrors,
    describeMergeQueryShape,
    resolveComposeMergeOutcome,
    type MergeSubmission,
} from './mergeQueryTelemetry';
import {
    NoOpPreAggregateStrategy,
    type PreAggregateExecutionResolution,
    type PreAggregateStrategy,
    type PreAggregationRoutingDecision,
} from './PreAggregateStrategy';
import { PythonInputReader } from './python/PythonInputReader';
import {
    parsePythonResultMeta,
    pythonColumnsToFields,
    pythonResultToColumns,
    pythonResultToFields,
    resultColumnsToPythonInput,
    validatePythonCode,
    validatePythonResultRows,
    type PythonInputMeta,
} from './python/pythonQueryHarness';
import {
    PythonExecutionError,
    PythonSandboxRunner,
    type PythonSandboxInput,
} from './python/PythonSandboxRunner';
import { type QueryCompletionNotifier } from './QueryCompletionNotifier';
import {
    assertAgentQueryWithinEstimateLimit,
    QueryEstimateCache,
    type QueryEstimateResult,
} from './queryCostEstimate';
import {
    buildQueryCostEstimateAgentRefusedEvent,
    buildQueryCostEstimateCompletedEvent,
    getInteractiveQueryCostEstimateSource,
    unavailableInteractiveEstimateRecord,
    type InteractiveQueryCostEstimateRecord,
} from './queryCostEstimateTelemetry';
import type { QueryPollingSource } from './queryPollingSource';
import {
    canReuseQueryResult,
    toStoredLiveResult,
    type StoredLiveResult,
} from './queryResultReuse';
import { queryUsageProperties, queryWorkloadOrigin } from './queryUsage';
import {
    EstimateAsyncMetricQueryArgs,
    EstimateAsyncSqlQueryArgs,
    ExecuteAsyncSqlQueryArgs,
    getComposerChartSource,
    getDocumentQueryContext,
    getEmbedViewerAccountId,
    isExecuteAsyncDashboardSqlChartByUuid,
    isExecuteAsyncSqlChartByUuid,
    REQUEST_AUTHORITY,
    type BoundDuckdbQueryReferences,
    type CommonAsyncQueryArgs,
    type ComposerAuthority,
    type DocumentAuthority,
    type DownloadAsyncQueryResultsArgs,
    type DuckdbQueryColumns,
    type DuckdbQueryEngine,
    type DuckdbQueryPlan,
    type DuckdbQueryPlanComposer,
    type DuckdbQueryReferences,
    type ExecuteAsyncApiQueryArgs,
    type ExecuteAsyncComposeSqlQueryArgs,
    type ExecuteAsyncDashboardChartQueryArgs,
    type ExecuteAsyncDashboardSqlChartArgs,
    type ExecuteAsyncDuckdbSourceQueryArgs,
    type ExecuteAsyncExternalSqlQueryArgs,
    type ExecuteAsyncFieldValueSearchArgs,
    type ExecuteAsyncMergeQueryArgs,
    type ExecuteAsyncMetricQueryArgs,
    type ExecuteAsyncPythonQueryArgs,
    type ExecuteAsyncQueryReturn,
    type ExecuteAsyncSavedChartMergeQueryArgs,
    type ExecuteAsyncSavedChartQueryArgs,
    type ExecuteAsyncSqlChartArgs,
    type ExecuteAsyncUnderlyingDataQueryArgs,
    type ExternalSourceQueryFile,
    type GetAsyncQueryResultsArgs,
    type MergeRunAuthority,
    type PollingOptions,
    type PreAggregateExecutionEngine,
    type PreAggregationRoute,
    type QueryHistoryActor,
    type QueryRunAuthority,
    type RequestAuthority,
    type RunAsyncPreAggregateQueryArgs,
    type RunAsyncWarehouseQueryArgs,
    type RunDuckdbQueryArgs,
    type ScheduleDownloadAsyncQueryResultsArgs,
    type UnboundedRerunFromQueryHistoryResult,
    type WarehouseClientOverride,
    type WarehouseExecutionSource,
} from './types';

const COMPOSE_MERGE_JOIN_NODE_ID = 'merge';

/** A compiled merge that can run: no errors, the join core and full metadata. */
export type RunnableCompiledMergeQuery = ApiCompiledMergeQueryResults & {
    coreSql: string;
    terminalWrapper: NonNullable<
        ApiCompiledMergeQueryResults['terminalWrapper']
    >;
    typedColumns: NonNullable<ApiCompiledMergeQueryResults['typedColumns']>;
    columns: NonNullable<ApiCompiledMergeQueryResults['columns']>;
};

const SCHEDULED_CHART_DISPATCH_RETRY_MS = 30_000;

// How long a live query waits for the same request already running before
// calling the integration itself. Covers the slowest integration timeout
// plus its rate limit waits; a row older than this is treated as stuck.
const LIVE_IN_FLIGHT_WAIT_MS = 120_000;

// How often a running live query checks whether it was cancelled
const LIVE_CANCEL_CHECK_MS = 1_000;

/** What a live query can answer from instead of calling its integration. */
type LiveResultReuse =
    | { kind: 'stored'; stored: StoredLiveResult }
    | { kind: 'in_flight'; queryUuid: string };

const isRunnableCompiledMergeQuery = (
    compiled: ApiCompiledMergeQueryResults,
): compiled is RunnableCompiledMergeQuery =>
    compiled.errors.length === 0 &&
    compiled.coreSql !== null &&
    compiled.terminalWrapper !== null &&
    compiled.typedColumns !== null &&
    compiled.columns !== null;

/** What a DuckDB query executes with once its columns are resolved. */
type DuckdbQueryExecution = {
    query: string;
    fieldsMap: ItemsMap;
    usedParameters: ParametersValuesMap | null;
    originalColumns: ResultColumns;
    pivotConfiguration: PivotConfiguration | undefined;
};

type ExecuteMergeQueryInternalArgs = Omit<
    ExecuteAsyncMergeQueryArgs,
    'chart'
> & {
    pivotInput?:
        | { type: 'chart'; chart: MergeQueryChart }
        | { type: 'resolved'; configuration: PivotConfiguration };
};

export const QUEUED_QUERY_EXPIRED_MESSAGE =
    'Your query expired while waiting in the queue. Please try again.';

// Internal-only download result. Adds `s3FileUrl` (the underlying S3
// presigned URL) so the scheduler can hand it to nodemailer for fetching
// attachments — the persistent Lightdash URL in `fileUrl` may not be
// resolvable from the scheduler container. `s3FileUrl` must be stripped
// before returning to public API consumers.
type DownloadAsyncQueryResultsInternal =
    | (ApiDownloadAsyncQueryResults & { s3FileUrl?: string })
    | (ApiDownloadAsyncQueryResultsAsCsv & { s3FileUrl?: string })
    | (ApiDownloadAsyncQueryResultsAsXlsx & { s3FileUrl?: string });

// A source table's ingested file bound as a CTE, or why it cannot be read
type ExternalSourceBinding =
    | {
          cte: string;
          cacheKeySalt: string;
          tableUuid: string;
          file: ExternalSourceQueryFile;
      }
    | { error: string };

const getExternalSourceObjectKey = (
    locator: ExternalSourceQueryFile['locator'],
    expectedBucket: string,
): string => {
    const url = (() => {
        try {
            return new URL(locator.uri);
        } catch {
            throw new UnexpectedServerError(
                'External source data is outside its configured storage',
            );
        }
    })();
    const key = url.pathname.replace(/^\//, '');
    if (
        locator.storage !== 's3' ||
        url.protocol !== 's3:' ||
        url.hostname !== expectedBucket ||
        url.search !== '' ||
        url.hash !== '' ||
        !key.startsWith(EXTERNAL_SOURCES_OBJECT_PREFIX)
    ) {
        throw new UnexpectedServerError(
            'External source data is outside its configured storage',
        );
    }
    return key;
};

type AsyncQueryExecutionPlan =
    | {
          target: 'warehouse';
          warehouseQuery: string;
          preAggregateResolved?: false;
          preAggregateResolveReason?: string;
      }
    | {
          target: 'pre_aggregate';
          preAggregateQuery: string;
          preAggregateExecution: PreAggregateExecutionEngine;
          warehouseQuery: string;
          preAggregateResolved: true;
          resultProducer?: QueryResultProducer;
          preAggregateResolveReason?: undefined;
      }
    | {
          target: 'materialization';
          warehouseQuery: string;
          preAggregateResolved?: false;
          preAggregateResolveReason?: string;
      }
    | {
          target: 'external_source';
          warehouseQuery: string;
          userQuery: string;
          file: ExternalSourceQueryFile;
          preAggregateResolved?: false;
          preAggregateResolveReason?: string;
      }
    | {
          target: 'error';
          error: string;
          preAggregateResolved?: false;
          preAggregateResolveReason?: string;
      };

type AsyncQueryServiceArguments = ProjectServiceArguments & {
    getDocumentService: () => DocumentService;
    /** Lazy: renders chart images for XLSX exports via the headless browser. */
    getUnfurlService: () => UnfurlService;
    getComposerChartService: () => Pick<ComposerChartService, 'assertCanView'>;
    contentDraftModel: ContentDraftModel;
    queryHistoryModel: QueryHistoryModel;
    downloadAuditModel: DownloadAuditModel;
    cacheService?: ICacheService;
    savedSqlModel: SavedSqlModel;
    resultsStorageClient: S3ResultsFileStorageClient;
    pivotTableService: PivotTableService;
    prometheusMetrics?: PrometheusMetrics;
    schedulerClient: SchedulerClient;
    natsClient: INatsClient;
    persistentDownloadFileService: PersistentDownloadFileService;
    organizationAccessService: OrganizationAccessService;
    composeEngineClient: ComposeEngineClient;
    queryCompletionNotifier: QueryCompletionNotifier;
    /** Lazy: the query source registry is built over this service. */
    getQuerySourceService: () => QuerySourceService;
    preAggregateStrategy?: PreAggregateStrategy;
    /** EE resolver for live sources; absent in OSS. */
    getLiveSourceForExplore?: LiveSourceResolver;
    /** EE resolver for external tables; absent in OSS. */
    externalSourceTableResolver?: (
        projectUuid: string,
        tableUuidOrName: ExternalSourceTableReference,
    ) => Promise<
        | (DbExternalSourceTable & {
              external_source_status: ExternalSourceStatus;
              external_source_scope: ExternalSourceScope | null;
              external_source_created_by_user_uuid: string | null;
          })
        | undefined
    >;
};

type ResolvedWarehouseCredentials = CreateWarehouseCredentials & {
    userWarehouseCredentialsUuid: string | undefined;
};

/**
 * Args for the async execute seam. Query/context data (explore, metric query,
 * fields, pivot, timezones, parameters, access controls) is read off the
 * composer — only orchestration inputs travel as args.
 */
type ExecuteAsyncQueryArgs = Pick<
    CommonAsyncQueryArgs,
    'account' | 'projectUuid' | 'invalidateCache' | 'context' | 'querySurface'
> & {
    authority?: QueryRunAuthority;
    queryTags: RunQueryTags;
    // Saved chart (metric or SQL) the query was executed from, for analytics attribution
    chart?: { uuid: string };
    resultSource?: NonNullable<
        QueryHistory['requestParameters']['resultSource']
    >;
    composerChartSource?: ComposerChartRunSource;
    identityEnabled?: boolean;
    // Single SQL seam: metric paths pass a QueryComposer, SQL-chart
    // paths a SqlQueryComposer — getSql() owns pivot wrapping for both.
    queryComposer: QueryComposer;
    originalColumns?: ResultColumns;
    routingTarget?: PreAggregationRoutingDecision['target'];
    preAggregationRoute?: PreAggregationRoute;
    aiPrincipalUuid: string | null;
    inheritedFromProjectUuid: string | null;
    agentIdentity?: AgentIdentityClaim | null;
    warehouseCredentials: ResolvedWarehouseCredentials;
    warehouseConnectionUuid: string | null;
    connectionRoute?: ConnectionRouteWithOriginal | null;
    // Preloaded org from the caller (e.g. saved chart) to skip a redundant getSummary
    organizationUuid?: string;
    // A live field value search's rows, matched to the search on our side
    liveFieldValuesMatch?: LiveFieldValuesMatch | null;
    // SQL on a live table: what runs over the live query's rows
    liveSql?: LiveSqlRun;
};

type ApiShapedResult = {
    rows: Record<string, unknown>[];
    columns: ResultColumns;
    /** A pivoted SQL chart's pivot, stored as the warehouse path stores it. */
    pivot?: {
        valuesColumns: Record<string, PivotValuesColumn>;
        totalColumnCount: number | undefined;
        originalColumns: ResultColumns;
    };
};

/**
 * Turns a live query's rows into the rows and columns a result stores; it
 * can make the calls that depend on them, such as a joined table's fetch.
 */
type ApiResultShaper = (
    result: LiveQueryResult,
) => ApiShapedResult | Promise<ApiShapedResult>;

type PreparedAsyncQueryArgs = Omit<
    ExecuteAsyncQueryArgs,
    'organizationUuid'
> & {
    isPreviewProject: boolean;
};

export class AsyncQueryService extends ProjectService {
    private readonly queryEstimateCache: QueryEstimateCache;

    private readonly mergeSubmissionQueries = new AsyncLocalStorage<
        Map<string, Promise<QueryHistory>>
    >();

    private async getCurrentResultEntitlementFingerprintForms({
        projectUuid,
        parameters,
        controls,
        explore,
        metricQuery,
        getExplore,
        executionScope,
    }: {
        executionScope?: ResultEntitlementScope | null;
        projectUuid: string;
        parameters: QueryHistory['requestParameters'] | undefined;
        controls: UserAccessControls;
        explore: Explore | null;
        metricQuery: MetricQuery | null;
        getExplore?: (name: string) => Promise<Explore | ExploreError>;
    }): Promise<ResultEntitlementFingerprintForms> {
        let scope = executionScope ?? null;
        if (
            executionScope === undefined &&
            getQueryResultNodeKind(parameters) === 'semantic' &&
            explore
        ) {
            scope = await resolveResultEntitlementScope({
                exploreName: explore.name,
                getExplore:
                    getExplore ??
                    ((name) =>
                        this.projectModel.getExploreFromCache(
                            projectUuid,
                            name,
                        )),
                getProjectParameterDefinitions: async () =>
                    Object.fromEntries(
                        (
                            await this.projectParametersModel.find(projectUuid)
                        ).map(({ name, config }) => [name, config]),
                    ),
                parameterValues: parameters?.resultEffectiveParameters ?? {},
            });
        }
        return getQueryResultEntitlementFingerprintForms({
            parameters,
            controls,
            explore,
            metricQuery,
            scope,
        });
    }

    private async getCurrentResultEntitlementFingerprint(
        args: Parameters<
            AsyncQueryService['getCurrentResultEntitlementFingerprintForms']
        >[0],
    ): Promise<string> {
        return (await this.getCurrentResultEntitlementFingerprintForms(args))
            .current;
    }

    private getSubmissionQueryHistory(
        account: Account,
        projectUuid: string,
        queryUuid: string,
    ): Promise<QueryHistory> {
        const queries = this.mergeSubmissionQueries.getStore();
        if (!queries)
            return this.queryHistoryModel.get(queryUuid, projectUuid, account);
        let query = queries.get(queryUuid);
        if (!query) {
            query = this.queryHistoryModel.get(queryUuid, projectUuid, account);
            queries.set(queryUuid, query);
        }
        return query;
    }

    private static sleep(ms: number, signal?: AbortSignal) {
        if (signal?.aborted) {
            throw new Error('Query polling request was aborted');
        }

        return new Promise<void>((resolve, reject) => {
            // eslint-disable-next-line prefer-const -- assigned below; onAbort closure needs the binding first
            let timeout: ReturnType<typeof setTimeout>;
            const onAbort = () => {
                clearTimeout(timeout);
                reject(new Error('Query polling request was aborted'));
            };

            timeout = setTimeout(() => {
                signal?.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            signal?.addEventListener('abort', onAbort, { once: true });
        });
    }

    private async *streamQueryHistoryUntilDeadline({
        account,
        projectUuid,
        queryUuid,
        deadlineMs,
        pollIntervalMs,
        signal,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        deadlineMs: number;
        pollIntervalMs: number;
        signal?: AbortSignal;
    }): AsyncGenerator<QueryHistory> {
        const intervalMs = Math.max(1, pollIntervalMs);

        while (true) {
            // eslint-disable-next-line no-await-in-loop
            yield await this.getAsyncQueryHistory({
                account,
                projectUuid,
                queryUuid,
            });

            const remainingMs = deadlineMs - Date.now();
            if (remainingMs <= 0) return;

            // eslint-disable-next-line no-await-in-loop
            await AsyncQueryService.sleep(
                Math.min(intervalMs, remainingMs),
                signal,
            );
        }
    }

    contentDraftModel: ContentDraftModel;

    queryHistoryModel: QueryHistoryModel;

    downloadAuditModel: DownloadAuditModel;

    cacheService?: ICacheService;

    savedSqlModel: SavedSqlModel;

    resultsStorageClient: S3ResultsFileStorageClient;

    exportsStorageClient: FileStorageClient;

    pivotTableService: PivotTableService;

    prometheusMetrics?: PrometheusMetrics;

    schedulerClient: SchedulerClient;

    natsClient: INatsClient;

    persistentDownloadFileService: PersistentDownloadFileService;

    private readonly organizationAccessService: OrganizationAccessService;

    private readonly composeEngineClient: ComposeEngineClient;

    private readonly queryCompletionNotifier: QueryCompletionNotifier;

    private pythonSandboxRunner: PythonSandboxRunner | undefined;

    private readonly getQuerySourceService: () => QuerySourceService;
    private readonly getDocumentService: () => DocumentService;
    private readonly getUnfurlService: () => UnfurlService;

    private readonly getComposerChartService: AsyncQueryServiceArguments['getComposerChartService'];

    protected readonly preAggregateStrategy: PreAggregateStrategy;

    private readonly externalSourceTableResolver: AsyncQueryServiceArguments['externalSourceTableResolver'];

    private readonly getLiveSourceForExplore: AsyncQueryServiceArguments['getLiveSourceForExplore'];

    constructor(args: AsyncQueryServiceArguments) {
        super(args);
        this.contentDraftModel = args.contentDraftModel;
        this.queryHistoryModel = args.queryHistoryModel;
        this.downloadAuditModel = args.downloadAuditModel;
        this.cacheService = args.cacheService;
        this.savedSqlModel = args.savedSqlModel;
        this.resultsStorageClient = args.resultsStorageClient;
        this.exportsStorageClient = this.fileStorageClient;
        this.pivotTableService = args.pivotTableService;
        this.prometheusMetrics = args.prometheusMetrics;
        this.queryEstimateCache = new QueryEstimateCache(
            args.prometheusMetrics,
        );
        this.schedulerClient = args.schedulerClient;
        this.natsClient = args.natsClient;
        this.persistentDownloadFileService = args.persistentDownloadFileService;
        this.organizationAccessService = args.organizationAccessService;
        this.composeEngineClient = args.composeEngineClient;
        this.queryCompletionNotifier = args.queryCompletionNotifier;
        this.getQuerySourceService = args.getQuerySourceService;
        this.getDocumentService = args.getDocumentService;
        this.getUnfurlService = args.getUnfurlService;
        this.getComposerChartService = args.getComposerChartService;
        this.preAggregateStrategy =
            args.preAggregateStrategy ?? new NoOpPreAggregateStrategy();
        this.externalSourceTableResolver = args.externalSourceTableResolver;
        this.getLiveSourceForExplore = args.getLiveSourceForExplore;
    }

    /**
     * Resolve the late-bound file reference for an external source explore:
     * the CTE that maps the explore's table name onto its ingested file, and
     * a cache-key salt carrying the ingest version (refreshes change results
     * without changing the SQL text).
     */
    private async resolveExternalSourceReference(
        projectUuid: string,
        explore: Explore,
        attachmentOwnerUuid: string | null,
    ): Promise<ExternalSourceBinding> {
        const ref = explore.externalSource;
        if (!ref) {
            return {
                error: 'External source explore is missing its source reference',
            };
        }
        return this.bindExternalSourceTable(
            projectUuid,
            ref.tableUuid,
            explore.baseTable,
            attachmentOwnerUuid,
        );
    }

    /**
     * The file binding for one source table. A worker rebuilds it from the
     * history row, so the private file URI never has to be stored.
     */
    private async bindExternalSourceTable(
        projectUuid: string,
        tableUuid: string,
        baseTable: string,
        attachmentOwnerUuid: string | null,
    ): Promise<ExternalSourceBinding> {
        if (!this.externalSourceTableResolver) {
            return {
                error: 'External source queries need the enterprise DuckDB engine',
            };
        }
        const table = await this.externalSourceTableResolver(
            projectUuid,
            tableUuid,
        );
        if (
            attachmentOwnerUuid !== null &&
            table?.external_source_scope === ExternalSourceScope.ATTACHMENT &&
            table.external_source_created_by_user_uuid !== attachmentOwnerUuid
        ) {
            throw new AttachmentNotOwnedError();
        }
        if (!table || !table.locator || !table.columns) {
            return {
                error: 'The external source table has no ingested data yet. Refresh the source and try again',
            };
        }
        if (!isExternalSourceReady(table.external_source_status)) {
            return {
                error: EXTERNAL_SOURCE_NOT_READY_MESSAGE,
            };
        }
        const cte = `${quoteDuckdbIdentifier(
            baseTable,
        )} AS (SELECT * FROM ${getDuckdbPreAggregateSqlTable(
            table.locator,
            table.columns,
        )})`;
        return {
            cte,
            cacheKeySalt: `esv:${tableUuid}:${table.version}`,
            tableUuid: table.external_source_table_uuid,
            file: {
                tableName: baseTable,
                locator: table.locator,
                columns: table.columns,
            },
        };
    }

    /**
     * External source queries always run on the DuckDB engine with the file
     * reference bound as a CTE. The compiled SQL can carry user-authored
     * fragments (custom metrics, table calculations), so file access is
     * re-validated before the server-built CTE is attached.
     */
    private static async resolveExternalSourceExecutionPlan(
        query: string,
        reference: ExternalSourceBinding,
    ): Promise<
        Extract<
            AsyncQueryExecutionPlan,
            { target: 'external_source' | 'error' }
        >
    > {
        if ('error' in reference) {
            return { target: 'error', error: reference.error };
        }
        try {
            await DuckdbWarehouseClient.validateUserSqlFileAccess(query);
        } catch (e) {
            return { target: 'error', error: getErrorMessage(e) };
        }
        return {
            target: 'external_source',
            warehouseQuery: AsyncQueryService.wrapSqlWithReferenceCtes(query, [
                reference.cte,
            ]),
            userQuery: query,
            file: reference.file,
        };
    }

    private async stageExternalSourceFiles(
        files: ExternalSourceQueryFile[],
    ): Promise<{
        warehouseClient: WarehouseClient;
        referenceCtes: string[];
        cleanup: () => Promise<void>;
    }> {
        const expectedBucket = this.lightdashConfig.preAggregates.s3?.bucket;
        if (!expectedBucket) {
            throw new MissingConfigError(
                COMPOSE_ENGINE_MISSING_EXTERNAL_SOURCES_STORAGE_MESSAGE,
            );
        }
        const storageClient =
            this.preAggregateStrategy.getResultsStorageClient();
        if (!storageClient) {
            throw new MissingConfigError(
                COMPOSE_ENGINE_MISSING_EXTERNAL_SOURCES_STORAGE_MESSAGE,
            );
        }
        const staged = await stageComposerFiles(
            storageClient,
            files.map(({ locator }) => ({
                key: getExternalSourceObjectKey(locator, expectedBucket),
                fileExtension: locator.format,
            })),
        );
        return {
            warehouseClient:
                this.composeEngineClient.createLocalFilesWarehouseClient(
                    Object.values(staged.localPathByKey),
                ),
            referenceCtes: files.map(({ tableName, locator, columns }) => {
                const key = getExternalSourceObjectKey(locator, expectedBucket);
                return `${quoteDuckdbIdentifier(
                    tableName,
                )} AS (SELECT * FROM ${getDuckdbPreAggregateSqlTable(
                    { ...locator, uri: staged.localPathByKey[key] },
                    columns,
                )})`;
            }),
            cleanup: staged.cleanup,
        };
    }

    /**
     * Execute an external source query on the shared DuckDB engine. The
     * wrapped SQL (file CTE attached) travels only here — the stored
     * compiled_sql keeps the plain query against the table name.
     */
    private async runExternalSourceQuery(
        warehouseArgs: RunAsyncWarehouseQueryArgs,
        executionPlan: Extract<
            AsyncQueryExecutionPlan,
            { target: 'external_source' }
        >,
    ): Promise<void> {
        let staged: Awaited<
            ReturnType<AsyncQueryService['stageExternalSourceFiles']>
        > | null = null;
        try {
            staged = await this.stageExternalSourceFiles([executionPlan.file]);
            const { warehouseClient, referenceCtes } = staged;
            await this.runAsyncWarehouseQuery({
                ...warehouseArgs,
                query: AsyncQueryService.wrapSqlWithReferenceCtes(
                    executionPlan.userQuery,
                    referenceCtes,
                ),
                warehouseClientOverride: {
                    client: warehouseClient,
                    executionSource: 'external_source_duckdb',
                },
                resultProducerOverride: {
                    version: 1,
                    warehouseConnectionUuid:
                        warehouseArgs.warehouseConnectionUuid ?? null,
                    credentialOwner: { kind: 'no_warehouse_data' },
                    authMethod: warehouseArgs.authMethod ?? null,
                    agentIdentity: warehouseArgs.agentIdentity ?? null,
                    entitlementFingerprint:
                        warehouseArgs.resultEntitlementFingerprint ?? null,
                },
                warehouseCredentialsTypeOverride:
                    warehouseClient.credentials.type,
            });
        } catch (e) {
            await this.queryHistoryModel.update(
                warehouseArgs.queryUuid,
                warehouseArgs.projectUuid,
                {
                    status: QueryHistoryStatus.ERROR,
                    error: sanitizeDuckdbError(
                        personaliseSharedSignInError(e, null),
                    ),
                    errored_at: new Date(),
                },
                {
                    user: { id: warehouseArgs.userUuid },
                    isRegisteredUser: () => warehouseArgs.isRegisteredUser,
                },
            );
        } finally {
            await staged?.cleanup().catch((error: unknown) => {
                this.logger.warn(
                    'Failed to remove staged external data',
                    error,
                );
            });
        }
    }

    /** Runs a queued external source explore query from its history row: the worker's entry. */
    public async runAsyncExternalSourceQueryFromHistory(
        queryUuid: string,
        workerLabel: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<boolean> {
        const canRun = await this.prepareQueuedQueryForExecution(
            queryUuid,
            workerLabel,
        );
        if (!canRun) {
            return false;
        }
        let args: RunAsyncWarehouseQueryArgs;
        let binding: ExternalSourceBinding;
        let warehouseConnectionUuid: string | null;
        try {
            args = await this.buildWarehouseQueryArgs(
                queryUuid,
                queryTagsOverride,
            );
            const query = await this.getQueryHistoryFromHistory(queryUuid);
            // The result producer is matched on it when a later reader reuses the result
            warehouseConnectionUuid = query.warehouseConnectionUuid ?? null;
            const [tableUuid] =
                query.requestParameters.externalSourceReferences ?? [];
            if (!tableUuid) {
                throw new NotFoundError(
                    `External source reference not found in query_history for ${queryUuid}`,
                );
            }
            // Access was checked at submit; this only rebinds the file
            binding = await this.bindExternalSourceTable(
                args.projectUuid,
                tableUuid,
                query.metricQuery.exploreName,
                null,
            );
        } catch (error) {
            await this.queryHistoryModel.updateClaimedQueryToError(
                queryUuid,
                getErrorMessage(error),
            );
            throw error;
        }
        const executionPlan =
            await AsyncQueryService.resolveExternalSourceExecutionPlan(
                args.query,
                binding,
            );
        if (executionPlan.target === 'error') {
            await this.queryHistoryModel.updateClaimedQueryToError(
                queryUuid,
                executionPlan.error,
            );
            return true;
        }
        await this.runExternalSourceQuery(
            {
                ...args,
                query: executionPlan.warehouseQuery,
                warehouseConnectionUuid,
            },
            executionPlan,
        );
        return true;
    }

    private recordPreAggregateStats(params: {
        projectUuid: string;
        exploreName: string;
        routingDecision: PreAggregationRoutingDecision;
        chartUuid: string | null;
        dashboardUuid: string | null;
        queryContext: string;
    }): void {
        this.preAggregateStrategy.recordStats(params);
    }

    private trackPreAggregateRoutingEvent({
        account,
        projectUuid,
        context,
        exploreName,
        routingTarget,
        preAggregateMetadata,
        preAggregationRoute,
        chartId,
        dashboardId,
    }: {
        account: Account;
        projectUuid: string;
        context: QueryExecutionContext;
        exploreName: string;
        routingTarget: 'warehouse' | 'pre_aggregate' | 'materialization';
        preAggregateMetadata: NonNullable<CacheMetadata['preAggregate']>;
        preAggregationRoute?: PreAggregationRoute;
        chartId?: string;
        dashboardId?: string;
    }): void {
        this.analytics.trackAccount(account, {
            event: preAggregateMetadata.hit
                ? 'pre_aggregate.hit'
                : 'pre_aggregate.miss',
            properties: {
                organizationId: account.organization?.organizationUuid,
                projectId: projectUuid,
                context,
                exploreName,
                routingTarget,
                routeMode: preAggregationRoute?.mode,
                preAggregateName: preAggregateMetadata.name,
                chartId,
                dashboardId,
                missReason: preAggregateMetadata.reason?.reason,
            },
        });
    }

    async cleanupPreAggregateDailyStats(
        retentionDays: number,
    ): Promise<number> {
        return this.preAggregateStrategy.cleanupStats(retentionDays);
    }

    private async assertSavedChartAccess(
        account: Account,
        action: 'view' | 'create' | 'update' | 'delete' | 'manage',
        savedChart: {
            savedSqlUuid: string;
            project: Pick<Project, 'projectUuid'>;
            organization: Pick<Organization, 'organizationUuid'>;
            space: Pick<SpaceSummaryBase, 'uuid'>;
        },
    ) {
        // JWT/embed identities stay on their existing space-scoped contract.
        // Direct user grants are only resolved for registered accounts.
        const ctx = await this.spacePermissionService.resolveAccess(
            account.user.id,
            isJwtUser(account)
                ? { type: 'space', spaceUuid: savedChart.space.uuid }
                : {
                      type: 'sqlChart',
                      savedSqlUuid: savedChart.savedSqlUuid,
                      spaceUuid: savedChart.space.uuid,
                  },
        );

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                action,
                subject('SavedChart', {
                    organizationUuid: savedChart.organization.organizationUuid,
                    projectUuid: savedChart.project.projectUuid,
                    inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                    access: ctx.access,
                    metadata: {
                        spaceUuid: savedChart.space.uuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError("You don't have access to this chart");
        }
    }

    private async assertSavedChartViewAccessForUser(
        user: SessionUser,
        savedChart: {
            organizationUuid: string;
            projectUuid: string;
            spaceUuid: string;
            savedChartUuid?: string;
            savedSqlUuid?: string;
        },
    ) {
        const ctx = await this.spacePermissionService.resolveAccess(
            user.userUuid,
            { type: 'space', spaceUuid: savedChart.spaceUuid },
        );

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    organizationUuid: savedChart.organizationUuid,
                    projectUuid: savedChart.projectUuid,
                    inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                    access: ctx.access,
                    metadata: {
                        spaceUuid: savedChart.spaceUuid,
                        savedChartUuid: savedChart.savedChartUuid,
                        savedSqlUuid: savedChart.savedSqlUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError("You don't have access to this chart");
        }
    }

    private async canUserAccessDashboard(
        user: SessionUser,
        action: 'view' | 'update',
        dashboard: Pick<
            DashboardDAO,
            'uuid' | 'name' | 'organizationUuid' | 'projectUuid' | 'spaceUuid'
        >,
    ): Promise<boolean> {
        const ctx = await this.spacePermissionService.resolveAccess(
            user.userUuid,
            { type: 'space', spaceUuid: dashboard.spaceUuid },
        );

        return this.createAuditedAbility(user).can(
            action,
            subject('Dashboard', {
                organizationUuid: dashboard.organizationUuid,
                projectUuid: dashboard.projectUuid,
                inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                access: ctx.access,
                metadata: {
                    dashboardUuid: dashboard.uuid,
                    dashboardName: dashboard.name,
                },
            }),
        );
    }

    private async assertDashboardViewAccessForUser(
        user: SessionUser,
        dashboard: Pick<
            DashboardDAO,
            'uuid' | 'name' | 'organizationUuid' | 'projectUuid' | 'spaceUuid'
        >,
    ) {
        if (!(await this.canUserAccessDashboard(user, 'view', dashboard))) {
            throw new ForbiddenError(
                "You don't have access to the space this dashboard belongs to",
            );
        }
    }

    private async isResultIdentityEnabled(account: Account): Promise<boolean> {
        if (
            account.authentication.type === 'oauth' &&
            account.authentication.agentConnectionGrant
        ) {
            const execution =
                agentExecutionContext.getStore()?.agentConnectionExecution;
            if (!execution) throw new ForbiddenError();
            const { enabled: subjectEnabled } = await this.featureFlagModel.get(
                {
                    user: {
                        userUuid: account.user.id,
                        organizationUuid: account.organization.organizationUuid,
                    },
                    featureFlagId: FeatureFlags.AgentIdentity,
                },
            );
            const { enabled: organizationEnabled } =
                await this.featureFlagModel.get({
                    user: {
                        organizationUuid: account.organization.organizationUuid,
                    },
                    featureFlagId: FeatureFlags.AgentIdentity,
                });
            if (!subjectEnabled || !organizationEnabled)
                throw new ForbiddenError();
            return true;
        }

        const { enabled } = await this.featureFlagModel.get({
            user: {
                organizationUuid: account.organization.organizationUuid,
                ...(account.isRegisteredUser()
                    ? { userUuid: account.user.id }
                    : {}),
            },
            featureFlagId: FeatureFlags.AgentIdentity,
        });
        return enabled;
    }

    private async isAiAccessCacheBypassEnabled(
        account: Account,
        context: QueryExecutionContext,
    ): Promise<boolean> {
        if (!isAiAccessQueryContext(context)) return false;
        assertIsAccountWithOrg(account);
        const { enabled } = await this.featureFlagModel.get({
            user: {
                organizationUuid: account.organization.organizationUuid,
                ...(account.isRegisteredUser()
                    ? { userUuid: account.user.id }
                    : {}),
            },
            featureFlagId: FeatureFlags.AiAccessSkipResultsCache,
        });
        return enabled;
    }

    private async getPreAggregationRoutingDecision({
        metricQuery,
        explore,
        context,
        forceWarehouse,
        account,
        aiPlan,
        identityEnabled,
        warehouseCredentials,
    }: {
        identityEnabled?: boolean;
        metricQuery: MetricQuery;
        explore: Explore;
        context: QueryExecutionContext;
        forceWarehouse: boolean;
        account: Account;
        aiPlan: AiExecutionPlan | null;
        warehouseCredentials: ResolvedWarehouseCredentials;
    }): Promise<PreAggregationRoutingDecision> {
        // Live explores have no warehouse to materialize into
        if (explore.type === ExploreType.API_SOURCE) {
            return { target: 'warehouse' };
        }
        const identityChecksEnabled =
            identityEnabled ?? (await this.isResultIdentityEnabled(account));
        // Managed pre-aggregates are built with other credentials, so personal ones never read them.
        // External ones run with the viewer's own login.
        const usesPersonalCredentials =
            warehouseCredentials.userWarehouseCredentialsUuid != null;
        const readsSkippedManaged =
            usesPersonalCredentials &&
            explore.type === ExploreType.PRE_AGGREGATE &&
            !explore.preAggregateSource?.externalTable;
        const bypassPreAggregates =
            readsSkippedManaged ||
            (identityChecksEnabled &&
                (buildResultReader(account, context, null).kind === 'agent' ||
                    aiPlan?.agentIdentity != null)) ||
            getAiExecutionCredentialUuid(aiPlan ?? null) !== null ||
            (await this.isAiAccessCacheBypassEnabled(account, context));
        if (forceWarehouse || bypassPreAggregates) {
            if (
                bypassPreAggregates &&
                explore.type === ExploreType.PRE_AGGREGATE
            ) {
                let message =
                    'This pre-aggregate has no compatible producer provenance. Run a warehouse query instead.';
                if (isAiAccessQueryContext(context))
                    message = 'Agents cannot query a pre-aggregate explore.';
                else if (readsSkippedManaged)
                    message =
                        "This pre-aggregate can't be queried with personal warehouse credentials.";
                throw new NotSupportedError(message);
            }
            return { target: 'warehouse' };
        }
        assertIsAccountWithOrg(account);
        return this.preAggregateStrategy.getRoutingDecision({
            organizationUuid: account.organization.organizationUuid,
            metricQuery,
            // A build needs its managed definitions to keep its own route
            explore:
                usesPersonalCredentials &&
                context !== QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
                    ? {
                          ...explore,
                          preAggregates: explore.preAggregates?.filter(
                              ({ table }) => table,
                          ),
                      }
                    : explore,
            context,
        });
    }

    private getResultsStorageClientForContext(
        context?: QueryExecutionContext | null,
    ): S3ResultsFileStorageClient {
        const strategyClient =
            context === QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
                ? this.preAggregateStrategy.getResultsStorageClient()
                : undefined;
        return strategyClient ?? this.resultsStorageClient;
    }

    private async getExploreForMetricQueryExecution({
        account,
        projectUuid,
        exploreName,
        organizationUuid,
        materializationRole,
        userAttributeOverrides,
    }: {
        account: Account;
        projectUuid: string;
        exploreName: string;
        organizationUuid: string;
        materializationRole?: UserAccessControls;
        userAttributeOverrides?: UserAttributeValueMap;
    }): Promise<{ explore: Explore; userAccessControls: UserAccessControls }> {
        if (materializationRole === undefined) {
            return this.getExploreWithUserAccessControls(
                account,
                projectUuid,
                exploreName,
                organizationUuid,
                true,
                userAttributeOverrides,
            );
        }

        const ability = this.createAuditedAbility(account);
        const isForbidden =
            ability.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                }),
            ) &&
            ability.cannot(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    exploreNames: [exploreName],
                    metadata: { exploreName },
                }),
            );

        if (isForbidden) {
            throw new ForbiddenError();
        }

        const explore = await this.projectModel.getExploreFromCache(
            projectUuid,
            exploreName,
        );

        if (isExploreError(explore)) {
            throw new NotFoundError(
                `Explore "${exploreName}" has an error: ${explore.errors
                    .map((error) => error.message)
                    .join(', ')}`,
            );
        }

        if (
            explore.type === ExploreType.PRE_AGGREGATE &&
            ability.cannot(
                'manage',
                subject('PreAggregation', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new NotFoundError(`Explore "${exploreName}" does not exist.`);
        }

        const executionExplore = exploreHasFilteredAttribute(explore)
            ? getFilteredExplore(explore, materializationRole.userAttributes)
            : explore;
        this.unfilteredExploreSnapshots.set(executionExplore, explore);

        return {
            explore: executionExplore,
            userAccessControls: materializationRole,
        };
    }

    public async getCacheExpiresAt(
        projectUuid: string,
        baseDate: Date,
    ): Promise<Date> {
        const ttlSeconds =
            await this.projectModel.getEffectiveResultsCacheTtlSeconds(
                projectUuid,
            );
        return new Date(baseDate.getTime() + ttlSeconds * 1000);
    }

    async findResultsCache(
        projectUuid: string,
        cacheKey: string,
        account: Account,
        invalidateCache: boolean = false,
        requesterProducer: QueryResultProducer | null = null,
        identityEnabled: boolean = false,
        reader: QueryResultReader = buildResultReader(account),
    ): Promise<CreateCacheResult> {
        // CommercialCacheService gates internally on the project setting.
        const lookup = await this.cacheService?.lookupCachedResultsFile(
            projectUuid,
            cacheKey,
            {
                userUuid: account.user.id,
                organizationUuid: account.organization.organizationUuid,
                organizationName: account.organization.name,
            },
            requesterProducer,
            identityEnabled ?? undefined,
        );
        if (!lookup) return cacheMiss(ResultsCacheMissReason.CACHE_DISABLED);
        if (!lookup.cacheHit) return cacheMiss(lookup.missReason);
        if (identityEnabled) {
            if (!lookup.queryUuid || !lookup.queryHistory)
                return cacheMiss(ResultsCacheMissReason.ACCESS_RESTRICTED);
            try {
                await this.assertCanReadStoredResultsForQueries(
                    account,
                    projectUuid,
                    [lookup.queryHistory],
                    reader,
                    identityEnabled,
                    true,
                );
            } catch {
                return cacheMiss(ResultsCacheMissReason.ACCESS_RESTRICTED);
            }
        }
        // Probe only: a forced refresh records that it skipped a readable result.
        if (invalidateCache) return cacheMiss(null);
        return lookup;
    }

    // Same outcome semantics as findResultsCache, for paths without a result reader.
    private async lookupBackgroundResultsCache({
        projectUuid,
        cacheKey,
        user,
        invalidateCache,
        bypassResultsCache,
        requesterProducer = null,
        identityEnabled,
    }: {
        projectUuid: string;
        cacheKey: string;
        user: CacheServiceUser;
        invalidateCache: boolean;
        bypassResultsCache: boolean;
        // With agent identity, only a result from the same producer is reused
        requesterProducer?: QueryResultProducer | null;
        identityEnabled?: boolean;
    }): Promise<{
        cached: CacheHitCacheResult | null;
        outcome: QueryHistoryCacheOutcome;
    }> {
        if (bypassResultsCache)
            return {
                cached: null,
                outcome: {
                    missReason: ResultsCacheMissReason.BYPASSED,
                    refreshRequested: invalidateCache,
                },
            };
        const lookup = await this.cacheService?.lookupCachedResultsFile(
            projectUuid,
            cacheKey,
            user,
            requesterProducer,
            identityEnabled,
        );
        if (!lookup)
            return {
                cached: null,
                outcome: {
                    missReason: ResultsCacheMissReason.CACHE_DISABLED,
                    refreshRequested: invalidateCache,
                },
            };
        if (!lookup.cacheHit)
            return {
                cached: null,
                outcome: {
                    missReason: lookup.missReason,
                    refreshRequested: invalidateCache,
                },
            };
        if (invalidateCache)
            return {
                cached: null,
                outcome: { missReason: null, refreshRequested: true },
            };
        return {
            cached: lookup,
            outcome: { missReason: null, refreshRequested: false },
        };
    }

    private async getResultsPageFromS3(
        queryUuid: string,
        fileName: string | null,
        queryContext: QueryExecutionContext | null | undefined,
        page: number,
        pageSize: number,
        formatter: (row: ResultRow) => ResultRow,
    ) {
        const resultsStorageClient =
            this.getResultsStorageClientForContext(queryContext);

        if (!resultsStorageClient.isEnabled) {
            throw new S3Error('S3 is not enabled');
        }

        if (!fileName) {
            throw new NotFoundError(
                `Result file not found for query ${queryUuid}`,
            );
        }

        const cacheStream =
            await resultsStorageClient.getDownloadStream(fileName);

        const rows: ResultRow[] = [];

        const startLine = (page - 1) * pageSize;
        const endLine = startLine + pageSize;
        let nonEmptyLineCount = 0;

        for await (const line of splitJsonlStream(cacheStream)) {
            if (line.trim()) {
                if (nonEmptyLineCount >= endLine) {
                    destroyS3Body(cacheStream);
                    break;
                }
                if (
                    nonEmptyLineCount >= startLine &&
                    nonEmptyLineCount < endLine
                ) {
                    rows.push(formatter(JSON.parse(line)));
                }
                nonEmptyLineCount += 1;
            }
        }

        return {
            rows,
        };
    }

    async cancelAsyncQuery({
        account,
        projectUuid,
        queryUuid,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
    }): Promise<void> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        this.assertCanViewQueryHistory(
            account,
            projectUuid,
            organizationUuid,
            queryHistory,
        );

        const cancelled = await this.queryHistoryModel.update(
            queryHistory.queryUuid,
            projectUuid,
            {
                status: QueryHistoryStatus.CANCELLED,
            },
            account,
        );
        if (cancelled === 0) {
            // A retry of an already-cancelled merge still finishes a partial cascade
            if (queryHistory.status !== QueryHistoryStatus.CANCELLED) return;
        } else {
            this.trackQueryCancelled(
                queryHistory.status,
                queryHistory.context,
                queryHistory.createdAt,
            );
        }
        await this.cancelMergeLegs(account, projectUuid, queryUuid);
    }

    private trackQueryCancelled(
        previousStatus: QueryHistoryStatus,
        context: QueryExecutionContext,
        createdAt: Date,
    ) {
        const queryContext = context || 'unknown';
        if (
            previousStatus === QueryHistoryStatus.PENDING ||
            previousStatus === QueryHistoryStatus.QUEUED ||
            previousStatus === QueryHistoryStatus.EXECUTING
        ) {
            this.prometheusMetrics?.trackQueryStateTransition(
                previousStatus,
                QueryHistoryStatus.CANCELLED,
                queryContext,
            );
        }
        this.trackQueryTerminalStatus(
            QueryHistoryStatus.CANCELLED,
            createdAt,
            queryContext,
        );
    }

    /** Cancels a merge's running legs; a leg another running query reads is left to finish. */
    private async cancelMergeLegs(
        account: Account,
        projectUuid: string,
        queryUuid: string,
    ): Promise<void> {
        const spec = await this.queryHistoryModel.getDuckdbExecution(queryUuid);
        if (!spec?.guard) return;
        // The guard names exactly the legs the merge ran, not the results it references
        const legUuids = Object.keys(spec.guard.legLabelByReferenceTable)
            .map((tableName) => spec.references[tableName])
            .filter((legUuid): legUuid is string => legUuid !== undefined);
        const cancelledLegs =
            await this.queryHistoryModel.cancelRunningQueriesReadOnlyBy(
                legUuids,
                projectUuid,
                queryUuid,
                account,
            );
        cancelledLegs.forEach((leg) =>
            this.trackQueryCancelled(
                leg.previousStatus,
                leg.context,
                leg.createdAt,
            ),
        );
    }

    /**
     * Get the pivot details from the query history, this is a utility function to get the pivot details from the query history
     * @param queryHistory Query history
     * @returns Pivot details
     */
    private static getPivotDetailsFromQueryHistory(
        queryHistory: QueryHistory,
    ): ReadyQueryResultsPage['pivotDetails'] {
        const {
            pivotConfiguration,
            pivotValuesColumns,
            pivotTotalColumnCount,
            originalColumns,
        } = queryHistory;

        const isPivoted = pivotConfiguration && pivotValuesColumns;

        if (!isPivoted) {
            return null;
        }

        const valueColumnOrder = new Map(
            pivotConfiguration.valuesColumns.map((column, index) => [
                PivotQueryBuilder.getValueColumnFieldName(
                    column.reference,
                    column.aggregation,
                ),
                index,
            ]),
        );
        const getValueColumnOrder = (column: PivotValuesColumn) =>
            valueColumnOrder.get(
                PivotQueryBuilder.getValueColumnFieldName(
                    column.referenceField,
                    column.aggregation,
                ),
            ) ?? Number.MAX_SAFE_INTEGER;
        const sortedValuesColumns = Object.values(pivotValuesColumns).sort(
            (a, b) =>
                (a.columnIndex ?? 0) - (b.columnIndex ?? 0) ||
                getValueColumnOrder(a) - getValueColumnOrder(b),
        );

        return {
            valuesColumns: sortedValuesColumns,
            totalColumnCount: pivotTotalColumnCount,
            indexColumn: pivotConfiguration.indexColumn,
            groupByColumns: pivotConfiguration.groupByColumns,
            sortBy: pivotConfiguration.sortBy,
            originalColumns: originalColumns || {},
            ...(pivotConfiguration.passthroughDimensions &&
                pivotConfiguration.passthroughDimensions.length > 0 && {
                    passthroughDimensions:
                        pivotConfiguration.passthroughDimensions,
                }),
        };
    }

    /**
     * Lists the requesting user's own query history for a project, with
     * per-trigger and per-window counts for the list page's filters.
     */
    async getQueryHistoryList({
        account,
        projectUuid,
        filters,
        paginateArgs,
    }: {
        account: Account;
        projectUuid: string;
        filters: QueryHistoryListFilters;
        paginateArgs: KnexPaginateArgs;
    }): Promise<ApiQueryHistoryListResponse['results']> {
        const project = await this.projectModel.getSummary(projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);
        const { organizationUuid } = project;

        // History is scoped to the requesting user's own runs, so an
        // anonymous (embed) account has nothing to list.
        if (!account.isRegisteredUser()) {
            throw new ForbiddenError(
                'Query history is only available to registered users',
            );
        }

        const auditedAbility = this.createAuditedAbility(account);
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

        const grant =
            account.authentication.type === 'oauth'
                ? account.authentication.agentConnectionGrant
                : null;
        const validateConnection = async () => {
            if (!grant) return;
            const execution =
                agentExecutionContext.getStore()?.agentConnectionExecution;
            if (!execution) throw new ForbiddenError();
            await this.aiAccessService.assertActiveConnectionExecution(
                execution,
                projectUuid,
                [AgentCapability.ReadDiscover],
                false,
            );
        };
        if (grant) await validateConnection();
        const connection = grant
            ? { grantUuid: grant.grantUuid, revision: grant.revision }
            : null;
        const userUuid = account.user.id;
        const [{ data: rows, pagination }, counts] = await Promise.all([
            this.queryHistoryModel.findUserHistory(
                projectUuid,
                userUuid,
                filters,
                paginateArgs,
                connection,
            ),
            this.queryHistoryModel.getUserHistoryCounts(
                projectUuid,
                userUuid,
                filters,
                connection,
            ),
        ]);

        if (grant) await validateConnection();

        return {
            data: rows.map(mapQueryHistoryRowToListItem),
            pagination,
            counts: {
                ...counts,
                // The "All" tab ignores the trigger filter, so it sums the
                // per-trigger totals rather than the trigger-filtered windows.
                total: Object.values(counts.triggers).reduce(
                    (sum, count) => sum + count,
                    0,
                ),
            },
        };
    }

    public async assertCanReadStoredResults(
        account: Account,
        projectUuid: string,
        queryHistory: QueryHistory,
        aiAccessOnly = false,
        reader: QueryResultReader = buildResultReader(account),
        exportResults = false,
        accessControlOverrides: UserAccessControlOverrides = {},
    ): Promise<void> {
        await this.assertCanReadStoredResultsForQueries(
            account,
            projectUuid,
            [queryHistory],
            reader,
            null,
            false,
            aiAccessOnly,
            false,
            exportResults,
            accessControlOverrides,
        );
    }

    private async assertCanReadStoredResultsForQueries(
        account: Account,
        projectUuid: string,
        queries: QueryHistory[],
        reader: QueryResultReader,
        identityEnabled: boolean | null = null,
        internalLookup = false,
        aiAccessOnly = false,
        accountAlreadyRefreshed = false,
        exportResults = false,
        accessControlOverrides: UserAccessControlOverrides = {},
        accessEvaluation: {
            evaluation: AiAccessEvaluation;
            queryContext: QueryExecutionContext;
            onIdentityEnabled: () => void;
        } | null = null,
    ): Promise<void> {
        let projectPromise: ReturnType<
            typeof this.projectModel.getSummary
        > | null = null;
        const getProject = () =>
            (projectPromise ??= this.projectModel.getSummary(projectUuid));
        const { embedActorAccess } = account.user;
        const keepEmbedLimit = (user: SessionUser): SessionUser =>
            embedActorAccess ? limitEmbedActor(user, embedActorAccess) : user;
        let currentAccount: Promise<Account> | null = null;
        const getCurrentAccount = (): Promise<Account> =>
            (currentAccount ??= (async (): Promise<Account> => {
                const project = await getProject();
                if (
                    account.authentication.type === 'oauth' &&
                    account.authentication.agentConnectionGrant
                ) {
                    const execution =
                        agentExecutionContext.getStore()
                            ?.agentConnectionExecution;
                    if (!execution) throw new ForbiddenError();
                    return (
                        await this.aiAccessService.assertActiveConnectionExecution(
                            execution,
                            projectUuid,
                            [AgentCapability.ReadDiscover],
                            false,
                        )
                    ).account;
                }
                if (accountAlreadyRefreshed) return account;
                if (account.isServiceAccount()) {
                    assertRegisteredAccount(account);
                    if (account.authentication.type !== 'service-account')
                        throw new ForbiddenError();
                    const serviceAccount =
                        await this.userModel.findServiceAccountByUserUuid(
                            account.user.id,
                        );
                    if (
                        !serviceAccount ||
                        serviceAccount.uuid !==
                            account.authentication.serviceAccountUuid ||
                        serviceAccount.organizationUuid !==
                            project.organizationUuid ||
                        (serviceAccount.expiresAt &&
                            serviceAccount.expiresAt <= new Date())
                    )
                        throw new ForbiddenError();
                    const user =
                        await this.userModel.findSessionUserAndOrgByUuid(
                            account.user.id,
                            project.organizationUuid,
                        );
                    const fresh = fromServiceAccount(
                        { ...keepEmbedLimit(user), serviceAccount },
                        '',
                    );
                    return { ...fresh, authentication: account.authentication };
                }
                if (!account.isRegisteredUser()) return account;
                assertRegisteredAccount(account);
                const user = keepEmbedLimit(
                    await this.userModel.findSessionUserAndOrgByUuid(
                        account.user.id,
                        project.organizationUuid,
                    ),
                );
                return {
                    ...account,
                    user: {
                        ...account.user,
                        email: user.email,
                        ability: user.ability,
                        abilityRules: user.abilityRules,
                    },
                };
            })());
        let controlsPromise: Promise<UserAccessControls> | null = null;
        const getControls = () =>
            (controlsPromise ??= getCurrentAccount().then(async (fresh) =>
                applyUserAccessControlOverrides(
                    await this.getUserAttributes({ account: fresh }),
                    accessControlOverrides,
                ),
            ));
        const checkedContent = new Set<string>();
        const unfilteredExplorePromises = new Map<
            string,
            Promise<Explore | ExploreError>
        >();
        const getUnfilteredExplore = (name: string) => {
            let explore = unfilteredExplorePromises.get(name);
            if (!explore) {
                // A result run in the development view is checked against the same unpublished models it read.
                explore = (async () => {
                    const inDevelopment =
                        (await developmentView
                            .getStore()
                            ?.findExplores(
                                await getCurrentAccount(),
                                projectUuid,
                            )) ?? null;
                    if (!inDevelopment?.has(name)) {
                        return this.projectModel.getExploreFromCache(
                            projectUuid,
                            name,
                        );
                    }
                    const changed = inDevelopment.get(name);
                    if (!changed) throw new ForbiddenError();
                    return changed;
                })();
                unfilteredExplorePromises.set(name, explore);
            }
            return explore;
        };
        const explorePromises = new Map<string, Promise<Explore>>();
        const semanticExplores = new Map<string, Explore>();
        const parameterDefinitionPromises = new Map<
            string,
            Promise<ParameterDefinitions>
        >();
        const composerOwners = new Map<string, ComposerChartOwner>();
        const authorizeNode = async (node: QueryHistory) => {
            const [project, fresh] = await Promise.all([
                getProject(),
                getCurrentAccount(),
            ]);
            if (
                node.projectUuid !== projectUuid ||
                node.organizationUuid !== project.organizationUuid
            )
                throw new ForbiddenError();
            await this.assertAnalyticsProjectAccess(fresh, project);
            this.assertCanViewQueryHistory(
                fresh,
                projectUuid,
                project.organizationUuid,
                node,
            );
            const parameters = node.requestParameters;
            const { chartUuid } = getQuerySourceParameters(parameters);
            if (parameters?.documentSource) {
                const key = `document:${parameters.documentSource.documentUuid}`;
                if (!checkedContent.has(key)) {
                    assertRegisteredAccount(fresh);
                    await this.getDocumentService().get(
                        fresh,
                        projectUuid,
                        parameters.documentSource.documentUuid,
                    );
                    checkedContent.add(key);
                }
            }
            const composerSource = parameters?.composerChartSource;
            let composerOwner: ComposerChartOwner | undefined;
            if (composerSource) {
                const key = composerSource.composerChartUuid;
                composerOwner = composerOwners.get(key);
                if (!composerOwner) {
                    assertRegisteredAccount(fresh);
                    ({ owner: composerOwner } =
                        await this.getComposerChartService().assertCanView(
                            fresh,
                            projectUuid,
                            key,
                        ));
                    composerOwners.set(key, composerOwner);
                }
            }
            // A space's chart on a tile reads as a classic tile does; a dashboard's own chart is bound at run time
            const composerTile =
                composerOwner?.type === 'space' ? composerSource : undefined;
            if (chartUuid && !checkedContent.has(`chart:${chartUuid}`)) {
                await this.assertSavedChartQuerySourceAccess(
                    fresh,
                    projectUuid,
                    {
                        ...node,
                        requestParameters: { chartUuid },
                    } as QueryHistory,
                );
                checkedContent.add(`chart:${chartUuid}`);
            }
            if (parameters?.externalSourceReferences) {
                await [...new Set(parameters.externalSourceReferences)].reduce(
                    async (previous, reference) => {
                        await previous;
                        const key = `external:${reference}`;
                        if (!checkedContent.has(key)) {
                            const table =
                                await this.externalSourceTableResolver?.(
                                    projectUuid,
                                    reference,
                                );
                            if (
                                !table ||
                                (table.external_source_scope ===
                                    ExternalSourceScope.ATTACHMENT &&
                                    table.external_source_created_by_user_uuid !==
                                        fresh.user.id)
                            )
                                throw new ForbiddenError(
                                    'The source attachment is no longer accessible',
                                );
                            checkedContent.add(key);
                        }
                    },
                    Promise.resolve(),
                );
            }
            const source = parameters?.resultSource;
            if (source && !checkedContent.has(`sql:${source.savedSqlUuid}`)) {
                const chart = await this.savedSqlModel.getByUuid(
                    source.savedSqlUuid,
                    { projectUuid },
                );
                if (isJwtUser(fresh))
                    await this.permissionsService.checkEmbedSqlChartPermissions(
                        fresh,
                        chart.savedSqlUuid,
                    );
                else await this.assertSavedChartAccess(fresh, 'view', chart);
                checkedContent.add(`sql:${source.savedSqlUuid}`);
            }
            const dashboardUuid =
                source?.dashboardUuid ??
                composerTile?.dashboardUuid ??
                (parameters && 'dashboardUuid' in parameters
                    ? parameters.dashboardUuid
                    : null);
            const tileUuid =
                source?.tileUuid ??
                composerTile?.tileUuid ??
                (parameters && 'tileUuid' in parameters
                    ? parameters.tileUuid
                    : null);
            if (dashboardUuid) {
                const key = `dashboard:${dashboardUuid}:${tileUuid ?? ''}`;
                if (!checkedContent.has(key)) {
                    const dashboard = await this.dashboardModel.getByIdOrSlug(
                        dashboardUuid,
                        { projectUuid },
                    );
                    let canEditDashboard = false;
                    if (isJwtUser(fresh)) {
                        await this.getJwtDashboardQueryContext(
                            fresh,
                            projectUuid,
                            dashboardUuid,
                        );
                    } else {
                        const access =
                            await this.spacePermissionService.resolveAccess(
                                fresh.user.id,
                                {
                                    type: 'dashboard',
                                    dashboardUuid: dashboard.uuid,
                                    spaceUuid: dashboard.spaceUuid,
                                },
                            );
                        const dashboardSubject = subject('Dashboard', {
                            organizationUuid: dashboard.organizationUuid,
                            projectUuid,
                            inheritsFromOrgOrProject:
                                access.inheritsFromOrgOrProject,
                            access: access.access,
                            metadata: { dashboardUuid: dashboard.uuid },
                        });
                        const ability = this.createAuditedAbility(fresh);
                        if (ability.cannot('view', dashboardSubject))
                            throw new ForbiddenError(
                                "You don't have access to this dashboard",
                            );
                        canEditDashboard =
                            reader.kind === 'person' &&
                            ability.can('update', dashboardSubject);
                    }
                    const tileIsPersisted =
                        !tileUuid ||
                        dashboard.tiles.some((tile) => tile.uuid === tileUuid);
                    // Unsaved editor tiles exist only client-side; a save that removed the tile postdates the result.
                    const isStagedEditorTile =
                        !tileIsPersisted &&
                        canEditDashboard &&
                        node.createdAt >= dashboard.updatedAt;
                    if (!tileIsPersisted && !isStagedEditorTile)
                        throw new ForbiddenError(
                            'The source dashboard tile is no longer available',
                        );
                    if (tileIsPersisted) checkedContent.add(key);
                }
            }
            const nodeKind = getQueryResultNodeKind(parameters);
            switch (nodeKind) {
                case 'sql':
                case 'derived':
                case 'api':
                    break;
                case 'semantic': {
                    if (!node.metricQuery?.exploreName) break;
                    const name = node.metricQuery.exploreName;
                    let explorePromise = explorePromises.get(name);
                    if (!explorePromise) {
                        explorePromise = (async () => {
                            const [explore, controls] = await Promise.all([
                                getUnfilteredExplore(name),
                                getControls(),
                            ]);
                            if (isExploreError(explore))
                                throw new ForbiddenError();
                            return auditAndFilterExplore({
                                account: fresh,
                                projectUuid,
                                explore,
                                userAttributes: controls.userAttributes,
                            });
                        })();
                        explorePromises.set(name, explorePromise);
                    }
                    const filteredExplore = await explorePromise;
                    if (
                        filteredExplore.type === ExploreType.EXTERNAL_SOURCE &&
                        (!filteredExplore.externalSource ||
                            !parameters?.externalSourceReferences?.includes(
                                filteredExplore.externalSource.tableUuid,
                            ))
                    ) {
                        throw new ForbiddenError(
                            'The source attachment is no longer accessible',
                        );
                    }
                    semanticExplores.set(node.queryUuid, filteredExplore);
                    try {
                        const warehouseSqlBuilder = warehouseSqlBuilderFromType(
                            filteredExplore.targetDatabase ??
                                WarehouseTypes.POSTGRES,
                        );
                        let definitions = parameterDefinitionPromises.get(name);
                        if (!definitions) {
                            definitions = this.getAvailableParameters(
                                projectUuid,
                                filteredExplore,
                            );
                            parameterDefinitionPromises.set(name, definitions);
                        }
                        validateMetricQueryFields({
                            explore: filteredExplore,
                            metricQuery: node.metricQuery,
                            warehouseSqlBuilder,
                            availableParameters: Object.keys(await definitions),
                        });
                    } catch {
                        throw new ForbiddenError(
                            'These results are not compatible with your current access. Run the query again.',
                        );
                    }
                    break;
                }
                default:
                    assertUnreachable(nodeKind, 'Unknown result node kind');
            }
            if (
                node.status === QueryHistoryStatus.READY &&
                node.resultsExpiresAt &&
                node.resultsExpiresAt < new Date()
            )
                throw new ResultsExpiredError();
        };
        const options = {
            reader,
            authorizeNode,
            identityEnabled: identityEnabled ?? undefined,
            refreshAccount: getCurrentAccount,
            entitlementFingerprint: async (node: QueryHistory) =>
                this.getCurrentResultEntitlementFingerprintForms({
                    projectUuid,
                    parameters: node.requestParameters,
                    controls: await getControls(),
                    explore: semanticExplores.get(node.queryUuid) ?? null,
                    metricQuery: node.metricQuery,
                    getExplore: getUnfilteredExplore,
                }),
            internalLookup,
            validateCurrentAccessWhenIdentityDisabled:
                accessEvaluation !== null,
        };
        if (
            queries.length === 1 &&
            identityEnabled === null &&
            !internalLookup &&
            accessEvaluation === null
        ) {
            await this.aiAccessService.assertCanReadResults(
                account,
                projectUuid,
                queries[0],
                {
                    ...options,
                    evaluation: {
                        kind: 'result_read',
                        ...(exportResults &&
                        account.authentication.type === 'oauth' &&
                        account.authentication.agentConnectionGrant
                            ? { export: true }
                            : {}),
                    },
                    agentProducedOnly: !(
                        aiAccessOnly ||
                        isAiAccessQueryContext(queries[0].context)
                    ),
                },
            );
            return;
        }
        await this.aiAccessService.assertCanReadResultsForQueries(
            account,
            projectUuid,
            queries.map((queryHistory) => ({
                queryHistory,
                agentProducedOnly: !(
                    aiAccessOnly || isAiAccessQueryContext(queryHistory.context)
                ),
            })),
            accessEvaluation?.evaluation ?? {
                kind: 'result_read',
                ...(exportResults &&
                account.authentication.type === 'oauth' &&
                account.authentication.agentConnectionGrant
                    ? { export: true }
                    : {}),
            },
            accessEvaluation?.onIdentityEnabled,
            accessEvaluation?.queryContext ?? null,
            options,
        );
    }

    private async assertSavedChartQuerySourceAccess(
        account: Account,
        projectUuid: string,
        queryHistory: QueryHistory,
        checkedQueries = new Set<string>(),
    ): Promise<void> {
        if (isJwtUser(account) || checkedQueries.has(queryHistory.queryUuid)) {
            return;
        }
        checkedQueries.add(queryHistory.queryUuid);
        if (queryHistory.requestParameters?.dataAppSource) {
            const appService = this.getAppGenerateService?.();
            if (!appService) throw new ForbiddenError();
            await appService.assertCanViewQuerySource({
                account,
                projectUuid,
                appUuid: queryHistory.requestParameters.dataAppSource.appUuid,
                version: queryHistory.requestParameters.dataAppSource.version,
            });
        }
        if (queryHistory.requestParameters?.documentSource) {
            assertRegisteredAccount(account);
            await this.getDocumentService().get(
                account,
                projectUuid,
                queryHistory.requestParameters.documentSource.documentUuid,
            );
        }
        const composerSource =
            queryHistory.requestParameters?.composerChartSource;
        if (composerSource) {
            assertRegisteredAccount(account);
            await this.getComposerChartService().assertCanView(
                account,
                projectUuid,
                composerSource.composerChartUuid,
            );
        }
        const { chartUuid, references } = getQuerySourceParameters(
            queryHistory.requestParameters,
        );
        if (!chartUuid) {
            await Promise.all(
                Object.values(references ?? {}).map(async (sourceQueryUuid) => {
                    const source = await this.queryHistoryModel.get(
                        sourceQueryUuid,
                        projectUuid,
                        account,
                    );
                    await this.assertSavedChartQuerySourceAccess(
                        account,
                        projectUuid,
                        source,
                        checkedQueries,
                    );
                }),
            );
            return;
        }

        const chart = await this.savedChartModel.get(chartUuid, undefined, {
            projectUuid,
        });
        const context = await this.spacePermissionService.resolveAccess(
            account.user.id,
            {
                type: 'chart',
                chartUuid: chart.uuid,
                dashboardUuid: chart.dashboardUuid,
                spaceUuid: chart.spaceUuid,
            },
        );
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'view',
                subject('SavedChart', {
                    organizationUuid: chart.organizationUuid,
                    projectUuid: chart.projectUuid,
                    inheritsFromOrgOrProject: context.inheritsFromOrgOrProject,
                    access: context.access,
                    metadata: { savedChartUuid: chart.uuid },
                }),
            )
        ) {
            throw new ForbiddenError("You don't have access to this chart");
        }
    }

    /**
     * The access check for reading a query's results by uuid: the account
     * must be able to view the project, be the embed AI JWT creator of the
     * query, or be able to view the query's explore. Note the query history
     * row itself is already creator-scoped by QueryHistoryModel.get.
     */
    private async throwIfCannotReadQueryHistory(
        account: Account,
        projectUuid: string,
        project: Pick<Project, 'organizationUuid' | 'provisioningSource'>,
        queryHistory: QueryHistory,
    ): Promise<void> {
        await this.assertAnalyticsProjectAccess(account, {
            ...project,
            projectUuid,
        });
        await this.assertQueryHistoryReadAccess(
            account,
            projectUuid,
            project.organizationUuid,
            queryHistory,
        );
    }

    /**
     * Chart embed tokens only hold a project grant scoped to their explores,
     * so a bare project check refuses them; fall back to the query's explore.
     */
    private assertCanViewQueryHistory(
        account: Account,
        projectUuid: string,
        organizationUuid: string,
        queryHistory: QueryHistory,
    ): void {
        const { queryUuid } = queryHistory;
        const auditedAbility = this.createAuditedAbility(account);
        const canViewProject = auditedAbility.can(
            'view',
            subject('Project', {
                organizationUuid,
                projectUuid,
                metadata: { queryUuid },
            }),
        );

        const canReadEmbedAiQuery =
            isJwtUser(account) &&
            account.embedWriteContext?.canUseAiAgent === true &&
            queryHistory.context === QueryExecutionContext.AI &&
            queryHistory.createdByAccount === account.user.id;

        const isForbidden =
            !canReadEmbedAiQuery &&
            !canViewProject &&
            auditedAbility.cannot(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    exploreNames: [queryHistory.metricQuery.exploreName],
                    metadata: {
                        queryUuid,
                        exploreName: queryHistory.metricQuery.exploreName,
                    },
                }),
            );

        if (isForbidden) {
            throw new ForbiddenError();
        }
    }

    private async assertQueryHistoryReadAccess(
        account: Account,
        projectUuid: string,
        organizationUuid: string,
        queryHistory: QueryHistory,
    ): Promise<void> {
        this.assertCanViewQueryHistory(
            account,
            projectUuid,
            organizationUuid,
            queryHistory,
        );
        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            queryHistory,
        );
    }

    redactFieldsSqlForResponse<T extends { fields: ItemsMap }>(
        account: Account,
        projectUuid: string,
        results: T,
    ): T {
        return this.cannotViewEmbedCompiledSql(account, projectUuid)
            ? { ...results, fields: redactItemsMapSql(results.fields) }
            : results;
    }

    /** Whether an embed token may run a dashboard tile past its saved row limit */
    private canEmbedSetTileRowLimit(
        account: Account,
        organizationUuid: string,
        projectUuid: string,
        dashboardUuid: string,
    ): boolean {
        const ability = this.createAuditedAbility(account);
        const target = { organizationUuid, projectUuid };
        // The dashboard-level export runs each tile with the export's row limit
        return (
            ability.can(
                'export',
                subject('Dashboard', { ...target, type: 'csv' }),
            ) ||
            ability.can(
                'manage',
                subject('ExportCsv', {
                    ...target,
                    metadata: { dashboardUuid },
                }),
            )
        );
    }

    private assertEmbedCanDownload(
        account: Account,
        organizationUuid: string,
        projectUuid: string,
        dashboardExportUuid?: string,
    ): void {
        if (!isJwtUser(account)) return;

        const ability = this.createAuditedAbility(account);
        const target = { organizationUuid, projectUuid };
        const { content } = account.authentication.data;
        let canDownload: boolean;
        switch (content.type) {
            case 'aiAgent':
                canDownload = ability.can(
                    'view',
                    subject('EmbedCsvExport', target),
                );
                break;
            case 'chart':
            case 'metricsCatalog':
                canDownload = ability.can(
                    'export',
                    subject('SavedChart', { ...target, type: 'csv' }),
                );
                break;
            case 'dashboard':
                canDownload =
                    ability.can(
                        'export',
                        subject('Dashboard', { ...target, type: 'csv' }),
                    ) ||
                    (dashboardExportUuid !== undefined &&
                        dashboardExportUuid ===
                            account.access.content.dashboardUuid &&
                        ability.can(
                            'manage',
                            subject('ExportCsv', {
                                ...target,
                                metadata: {
                                    dashboardUuid: dashboardExportUuid,
                                },
                            }),
                        ));
                break;
            case 'dataApp':
            case 'apiAccess':
                canDownload = false;
                break;
            default:
                return assertUnreachable(content, 'Unknown embed content type');
        }
        if (!canDownload) {
            throw new ForbiddenError(
                'Embed token is not allowed to download query results',
            );
        }
    }

    async bindQueryToArtifact(
        account: Account,
        projectUuid: string,
        queryUuid: string,
        artifact: NonNullable<
            QueryHistory['requestParameters']['resultArtifact']
        >,
    ): Promise<void> {
        await this.queryHistoryModel.recordResultArtifact(
            queryUuid,
            projectUuid,
            account.user.id,
            artifact,
        );
    }

    async getArtifactBoundQueryResults(
        args: GetAsyncQueryResultsArgs,
        artifact: NonNullable<
            QueryHistory['requestParameters']['resultArtifact']
        >,
    ): Promise<ApiGetAsyncQueryResults> {
        const history = await this.queryHistoryModel.get(
            args.queryUuid,
            args.projectUuid,
            args.account,
        );
        const binding = history.requestParameters.resultArtifact;
        if (!binding)
            throw new ForbiddenError(
                'These results are not compatible with your current access. Run the query again.',
            );
        if (
            binding.agentUuid !== artifact.agentUuid ||
            binding.artifactUuid !== artifact.artifactUuid ||
            binding.versionUuid !== artifact.versionUuid
        )
            throw new ForbiddenError('Artifact results are unavailable');
        return this.getAsyncQueryResults(args);
    }

    async bindQueryToMessageQuery(
        account: Account,
        projectUuid: string,
        queryUuid: string,
        messageQuery: NonNullable<
            QueryHistory['requestParameters']['resultMessageQuery']
        >,
    ): Promise<void> {
        await this.queryHistoryModel.recordResultMessageQuery(
            queryUuid,
            projectUuid,
            account.user.id,
            messageQuery,
        );
    }

    async getMessageQueryBoundQueryResults(
        args: GetAsyncQueryResultsArgs,
        messageQuery: NonNullable<
            QueryHistory['requestParameters']['resultMessageQuery']
        >,
    ): Promise<ApiGetAsyncQueryResults> {
        const history = await this.queryHistoryModel.get(
            args.queryUuid,
            args.projectUuid,
            args.account,
        );
        const binding = history.requestParameters.resultMessageQuery;
        if (!binding)
            throw new ForbiddenError(
                'These results are not compatible with your current access. Run the query again.',
            );
        if (
            binding.agentUuid !== messageQuery.agentUuid ||
            binding.promptUuid !== messageQuery.promptUuid ||
            binding.nodeId !== messageQuery.nodeId
        )
            throw new ForbiddenError('Query results are unavailable');
        return this.getAsyncQueryResults(args);
    }

    async getAsyncQueryResults({
        account,
        projectUuid,
        queryUuid,
        page = 1,
        pageSize,
        aiAccessOnly = false,
        reader,
        maxPageSize = this.lightdashConfig.query.maxPageSize,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: GetAsyncQueryResultsArgs): Promise<ApiGetAsyncQueryResults> {
        assertIsAccountWithOrg(account);
        const accessControlOverrides = {
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        };

        const [project, queryHistory] = await Promise.all([
            this.projectModel.getSummary(projectUuid),
            this.queryHistoryModel.get(queryUuid, projectUuid, account),
        ]);
        const { organizationUuid } = project;

        await this.assertAnalyticsProjectAccess(account, {
            ...project,
            projectUuid,
        });
        this.assertCanViewQueryHistory(
            account,
            projectUuid,
            organizationUuid,
            queryHistory,
        );

        const resultReader = reader ?? buildResultReader(account);
        // A status-only reply carries no results and the row is creator-scoped; embed tokens and agent connections can share a creator
        const needsContentChecks =
            isJwtUser(account) ||
            isConnectionProducedQuery(queryHistory) ||
            (account.authentication.type === 'oauth' &&
                account.authentication.agentConnectionGrant != null) ||
            (resultReader.kind === 'agent' &&
                getAgentConnectionGrantRef(resultReader.claim) !== null);
        if (
            !needsContentChecks &&
            (queryHistory.status === QueryHistoryStatus.PENDING ||
                queryHistory.status === QueryHistoryStatus.QUEUED ||
                queryHistory.status === QueryHistoryStatus.EXECUTING ||
                queryHistory.status === QueryHistoryStatus.CANCELLED)
        ) {
            return { status: queryHistory.status, queryUuid };
        }

        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            queryHistory,
        );

        await this.assertCanReadStoredResults(
            account,
            projectUuid,
            queryHistory,
            aiAccessOnly,
            resultReader,
            false,
            accessControlOverrides,
        );

        const {
            context,
            status,
            totalRowCount,
            cacheKey,
            resultsFileName,
            resultsExpiresAt,
            columns,
            originalColumns,
        } = queryHistory;

        if (
            status === QueryHistoryStatus.ERROR ||
            status === QueryHistoryStatus.EXPIRED
        ) {
            const error = await personaliseStoredSharedSignInError({
                account,
                projectUuid,
                error: queryHistory.error,
                projectModel: this.projectModel,
            });
            if (getAgentConnectionGrantRef(queryHistory.agentIdentity))
                await this.assertCanReadStoredResults(
                    account,
                    projectUuid,
                    queryHistory,
                    aiAccessOnly,
                    resultReader,
                    false,
                    accessControlOverrides,
                );
            return {
                status,
                queryUuid,
                error,
                erroredAt: queryHistory.erroredAt,
            };
        }

        switch (status) {
            case QueryHistoryStatus.CANCELLED:
                return {
                    status,
                    queryUuid,
                };
            case QueryHistoryStatus.PENDING:
            case QueryHistoryStatus.QUEUED:
            case QueryHistoryStatus.EXECUTING:
                return {
                    status,
                    queryUuid,
                };
            case QueryHistoryStatus.READY:
                break;
            default:
                return assertUnreachable(status, 'Unknown query status');
        }

        if (resultsExpiresAt && resultsExpiresAt < new Date()) {
            this.logger.debug(
                `Results expired for file ${resultsFileName} and project ${projectUuid}`,
            );
            throw new ResultsExpiredError();
        }

        const displayTimezone = queryHistory.metricQuery.timezone ?? null;

        const defaultedPageSize =
            pageSize ??
            queryHistory.defaultPageSize ??
            DEFAULT_RESULTS_PAGE_SIZE;

        validatePagination({
            pageSize: defaultedPageSize,
            page,
            queryMaxLimit: maxPageSize,
            totalRowCount,
        });

        const formatter = (row: Record<string, unknown>) =>
            formatRow(
                row,
                queryHistory.fields,
                queryHistory.pivotValuesColumns,
                undefined,
                displayTimezone ?? undefined,
            );

        const {
            result: { rows },
            durationMs,
        } = await measureTime(
            () =>
                this.getResultsPageFromS3(
                    queryUuid,
                    resultsFileName,
                    queryHistory.context,
                    page,
                    defaultedPageSize,
                    formatter,
                ),
            'getCachedResultsPage',
            this.logger,
            context,
        );

        const pageCount = Math.ceil((totalRowCount ?? 0) / defaultedPageSize);

        const roundedDurationMs = Math.round(durationMs);

        const { nextPage, previousPage } = getNextAndPreviousPage(
            page,
            pageCount,
        );

        this.analytics.trackAccount(account, {
            event: 'results_cache.read',
            properties: {
                queryId: queryHistory.queryUuid,
                projectId: projectUuid,
                cacheKey,
                page,
                requestedPageSize: defaultedPageSize,
                rowCount: rows.length,
                resultsPageExecutionMs: roundedDurationMs,
            },
        });

        this.analytics.trackAccount(account, {
            event: 'query_page.fetched',
            properties: {
                queryId: queryHistory.queryUuid,
                projectId: projectUuid,
                warehouseType:
                    queryHistory?.warehouseQueryMetadata?.type ?? null,
                page,
                columnsCount: Object.keys(queryHistory.fields).length,
                totalRowCount: totalRowCount ?? 0,
                totalPageCount: pageCount,
                resultsPageSize: rows.length,
                resultsPageExecutionMs: roundedDurationMs,
                status,
                cacheMetadata: {
                    cacheExpiresAt: resultsExpiresAt ?? undefined,
                    cacheKey,
                },
            },
        });

        /**
         * Update the query history with non null values
         * defaultPageSize is null when user never fetched the results - we don't send pagination params to the query execution endpoint
         */
        if (queryHistory.defaultPageSize === null) {
            await this.queryHistoryModel.update(
                queryHistory.queryUuid,
                projectUuid,
                {
                    default_page_size: defaultedPageSize,
                },
                account,
            );
        }

        if (!columns) {
            throw new UnexpectedServerError(
                `No columns found for query ${queryUuid}`,
            );
        }

        if (getAgentConnectionGrantRef(queryHistory.agentIdentity))
            await this.assertCanReadStoredResults(
                account,
                projectUuid,
                queryHistory,
                aiAccessOnly,
                resultReader,
            );

        logQueryResultsPageServed({
            account,
            organizationUuid,
            projectUuid,
            queryUuid: queryHistory.queryUuid,
            queryContext: context,
            page,
            pageSize: defaultedPageSize,
            rowCount: rows.length,
            totalRowCount,
            totalPageCount: pageCount,
        });

        return {
            rows,
            columns,
            // Display timezone the SQL was built with; mirrors the
            // execute response's resolvedTimezone.
            resolvedTimezone: displayTimezone,
            totalPageCount: pageCount,
            totalResults: totalRowCount ?? 0,
            queryUuid: queryHistory.queryUuid,
            pageSize: rows.length,
            page,
            nextPage,
            previousPage,
            metadata: {
                performance: {
                    initialQueryExecutionMs:
                        queryHistory.warehouseExecutionTimeMs ?? null,
                    resultsPageExecutionMs: roundedDurationMs,
                    queueTimeMs:
                        this.lightdashConfig.natsWorker.enabled &&
                        queryHistory.processingStartedAt
                            ? Math.round(
                                  queryHistory.processingStartedAt.getTime() -
                                      queryHistory.createdAt.getTime(),
                              )
                            : null,
                },
                preAggregate: queryHistory.preAggregateExecution
                    ? {
                          execution: queryHistory.preAggregateExecution,
                          fallbackReason:
                              queryHistory.preAggregateFallbackReason,
                      }
                    : null,
                ...toLiveResultNoticesMetadata(queryHistory.liveResultNotices),
            },
            status,
            pivotDetails:
                AsyncQueryService.getPivotDetailsFromQueryHistory(queryHistory),
        };
    }

    async getAsyncQueryHistory({
        account,
        projectUuid,
        queryUuid,
        aiAccessOnly = false,
        reader,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        aiAccessOnly?: boolean;
        reader?: QueryResultReader;
    }): Promise<QueryHistory> {
        assertIsAccountWithOrg(account);

        const project = await this.projectModel.getSummary(projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);
        const { organizationUuid } = project;

        const auditedAbility = this.createAuditedAbility(account);
        const canViewProject = auditedAbility.can(
            'view',
            subject('Project', {
                organizationUuid,
                projectUuid,
                metadata: { queryUuid },
            }),
        );

        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            queryHistory,
        );

        if (
            !canViewProject &&
            auditedAbility.cannot(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    exploreNames: [queryHistory.metricQuery.exploreName],
                    metadata: {
                        queryUuid,
                        exploreName: queryHistory.metricQuery.exploreName,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.assertCanReadStoredResults(
            account,
            projectUuid,
            queryHistory,
            aiAccessOnly,
            reader,
        );

        return queryHistory;
    }

    private getProtectedResultsStream(
        account: Account,
        projectUuid: string,
        queryHistory: QueryHistory,
        reader: QueryResultReader = buildResultReader(account),
    ): Promise<Readable> {
        const scope = agentExecutionContext.getStore();
        const isBound =
            getAgentConnectionGrantRef(queryHistory.agentIdentity) != null ||
            (reader.kind === 'agent' &&
                getAgentConnectionGrantRef(reader.claim) != null);
        if (!isBound)
            return this.getResultsStorageClientForContext(
                queryHistory.context,
            ).getDownloadStream(queryHistory.resultsFileName!);
        return (async () => {
            const validate = () =>
                this.assertCanReadStoredResults(
                    account,
                    projectUuid,
                    queryHistory,
                    false,
                    reader,
                );
            await validate();
            const source = await this.getResultsStorageClientForContext(
                queryHistory.context,
            ).getDownloadStream(queryHistory.resultsFileName!);
            const check = () =>
                scope ? agentExecutionContext.run(scope, validate) : validate();
            const expiresAt =
                account.authentication.type === 'oauth'
                    ? account.authentication.agentConnectionGrant?.expiresAt
                    : null;
            let timeout: ReturnType<typeof setTimeout> | null = null;
            const checkExpiry = () => {
                if (!expiresAt) return;
                const remaining = expiresAt.getTime() - Date.now();
                if (remaining <= 0) {
                    destroyS3Body(
                        source,
                        new ForbiddenError(
                            'This agent connection has expired.',
                        ),
                    );
                    return;
                }
                timeout = setTimeout(
                    checkExpiry,
                    Math.min(remaining, 2 ** 31 - 1),
                );
                timeout.unref();
            };
            checkExpiry();
            const output = Readable.from(
                (async function* protectedChunks() {
                    try {
                        for await (const chunk of source) {
                            await check();
                            yield chunk;
                        }
                        await check();
                    } finally {
                        if (timeout) clearTimeout(timeout);
                        destroyS3Body(source);
                    }
                })(),
            );
            output.once('close', () => {
                if (timeout) clearTimeout(timeout);
                destroyS3Body(source);
            });
            return output;
        })();
    }

    async getResultsStream({
        account,
        projectUuid,
        queryUuid,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
    }): Promise<Readable> {
        assertIsAccountWithOrg(account);

        const project = await this.projectModel.getSummary(projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);

        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        await this.assertCanReadStoredResults(
            account,
            projectUuid,
            queryHistory,
        );

        await this.assertQueryHistoryReadAccess(
            account,
            projectUuid,
            project.organizationUuid,
            queryHistory,
        );

        const { status, resultsFileName } = queryHistory;

        if (
            status === QueryHistoryStatus.ERROR ||
            status === QueryHistoryStatus.EXPIRED
        ) {
            throw new Error(queryHistory.error ?? 'Warehouse query failed');
        }

        if (
            status === QueryHistoryStatus.PENDING ||
            status === QueryHistoryStatus.QUEUED ||
            status === QueryHistoryStatus.EXECUTING
        ) {
            throw new Error(`Query is ${status}`);
        }

        if (status === QueryHistoryStatus.READY) {
            if (!resultsFileName) {
                throw new Error('Results file name not found for query');
            }

            const stream = await this.getProtectedResultsStream(
                account,
                projectUuid,
                queryHistory,
            );
            logQueryResultsStreamed({
                account,
                organizationUuid: project.organizationUuid,
                projectUuid,
                queryUuid,
                queryContext: queryHistory.context,
                rowCount: queryHistory.totalRowCount,
            });
            return stream;
        }

        throw new Error('Invalid query status');
    }

    // Note: This method should only be used in scheduler worker. It may cause API timeouts.
    async downloadSyncQueryResults(
        args: DownloadAsyncQueryResultsArgs,
        pollingOptions?: PollingOptions,
        // Only server-side dashboard bulk exports supply this authorization context.
        dashboardExportUuid?: string,
    ) {
        const { queryUuid, projectUuid, account } = args;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        this.assertEmbedCanDownload(
            account,
            organizationUuid,
            projectUuid,
            dashboardExportUuid,
        );
        await this.pollForQueryCompletion({
            account,
            projectUuid,
            queryUuid,
            ...pollingOptions,
        });
        return this.downloadAsyncQueryResults(args, dashboardExportUuid);
    }

    async download(
        args: DownloadAsyncQueryResultsArgs,
    ): Promise<
        | ApiDownloadAsyncQueryResults
        | ApiDownloadAsyncQueryResultsAsCsv
        | ApiDownloadAsyncQueryResultsAsXlsx
    > {
        const { account, projectUuid, queryUuid, onlyRaw, type } = args;
        const baseAnalyticsProperties: DownloadCsv['properties'] = {
            organizationId: account.organization.organizationUuid,
            projectId: projectUuid,
            queryId: queryUuid,
            fileType:
                type === DownloadFileType.XLSX
                    ? SchedulerFormat.XLSX
                    : SchedulerFormat.CSV,
            values: onlyRaw ? 'raw' : 'formatted',
            storage: this.exportsStorageClient.isEnabled() ? 's3' : 'local',
        };
        this.analytics.trackAccount(account, {
            event: 'download_results.started',
            userId: account.user.id,
            properties: baseAnalyticsProperties,
        });
        try {
            const { s3FileUrl, ...downloadResult } =
                await this.downloadAsyncQueryResults(args);
            this.analytics.trackAccount(account, {
                event: 'download_results.completed',
                userId: account.user.id,
                properties: baseAnalyticsProperties,
            });
            return downloadResult;
        } catch (error) {
            this.analytics.trackAccount(account, {
                event: 'download_results.error',
                userId: account.user.id,
                properties: {
                    ...baseAnalyticsProperties,
                    error: getErrorMessage(error),
                },
            });
            throw error;
        }
    }

    private assertAnalyticsDownloadSupported(
        project: Pick<Project, 'provisioningSource'>,
        type: DownloadFileType | undefined,
    ): void {
        if (project.provisioningSource !== 'analytics') return;
        if (type !== DownloadFileType.CSV && type !== DownloadFileType.XLSX) {
            throw new ForbiddenError(
                'Managed analytics supports CSV and Excel downloads only',
            );
        }
        // Local export URLs do not recheck managed analytics access.
        if (!this.fileStorageClient.isEnabled()) {
            throw new ForbiddenError(
                'Managed analytics downloads require export storage to be configured',
            );
        }
    }

    async scheduleDownloadAsyncQueryResults(
        args: ScheduleDownloadAsyncQueryResultsArgs,
    ) {
        const { account, ...payload } = args;
        assertIsAccountWithOrg(account);
        if (payload.xlsxContent === XlsxExportContent.CHART_IMAGE)
            refuseCapture(account.user.ability, 'export', 'ChartImageXlsx');
        const project = await this.projectModel.getSummary(payload.projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);
        this.assertAnalyticsDownloadSupported(project, payload.type);
        this.assertEmbedCanDownload(
            account,
            project.organizationUuid,
            payload.projectUuid,
        );

        const { organizationUuid } = account.organization;

        const queryHistory = await this.queryHistoryModel.get(
            payload.queryUuid,
            payload.projectUuid,
            account,
        );
        await this.assertQueryHistoryReadAccess(
            account,
            payload.projectUuid,
            project.organizationUuid,
            queryHistory,
        );

        await this.assertCanReadStoredResults(
            account,
            payload.projectUuid,
            queryHistory,
            false,
            buildResultReader(account),
            true,
        );
        if (
            account.authentication.type === 'oauth' &&
            account.authentication.agentConnectionGrant
        )
            throw new ForbiddenError(
                'Downloads are unavailable for this agent connection.',
            );

        const userUuid = account.user.id;

        // If the account is a JWT user, we need to include the encoded JWT in the payload
        const encodedJwt = account.isJwtUser()
            ? account.authentication.source
            : undefined;

        const personalAccessToken =
            account.authentication.type === 'pat'
                ? account.authentication.reference
                : undefined;
        if (account.authentication.type === 'pat' && !personalAccessToken)
            throw new ForbiddenError(
                'Unable to verify the token for this download',
            );

        return this.schedulerClient.downloadAsyncQueryResults({
            ...payload,
            personalAccessToken,
            organizationUuid,
            userUuid,
            encodedJwt,
        });
    }

    /**
     * Column totals for an export, keyed by field id. For a pivoted source this
     * is one total per rendered value column; for a plain table the
     * `calculate-total` query collapses to a single grand-total row, which is
     * exactly the footer the table chart shows. Returns undefined when the
     * totals query fails so the export still succeeds without them.
     */
    private async getExportColumnTotals({
        account,
        projectUuid,
        sourceQueryUuid,
        kind = 'columnTotal',
    }: {
        account: Account;
        projectUuid: string;
        sourceQueryUuid: string;
        kind?: 'columnTotal' | 'grandTotal';
    }): Promise<Record<string, number> | undefined> {
        try {
            const { rows, fields } =
                await this.executeCalculateTotalAndGetResults({
                    account,
                    projectUuid,
                    queryUuid: sourceQueryUuid,
                    kind,
                });
            return buildWarehouseColumnTotals(formatRows(rows, fields));
        } catch (error) {
            this.logger.warn('Failed to compute column totals for export', {
                projectUuid,
                sourceQueryUuid,
                error: getErrorMessage(error),
            });
            return undefined;
        }
    }

    // Subtotal rows are regrouped in memory, so larger exports go without them
    private static readonly SUBTOTALS_EXPORT_MAX_ROWS = 100_000;

    // Each level runs its own warehouse query and in-memory regroup
    private static readonly SUBTOTALS_EXPORT_MAX_LEVELS = 50;

    private static readonly SUBTOTALS_EXPORT_CONCURRENCY = 4;

    /**
     * Subtotals for an unpivoted table export: one `calculate-total` query per
     * group level, like the table chart runs. A level whose query fails is
     * left out so the export still succeeds.
     */
    private async getExportSubtotalLevels({
        account,
        projectUuid,
        queryHistory,
        columnOrder,
        hiddenFields,
    }: {
        account: Account;
        projectUuid: string;
        queryHistory: QueryHistory;
        columnOrder: string[];
        hiddenFields: string[];
    }): Promise<SubtotalExportLevel[]> {
        const { queryUuid: sourceQueryUuid, metricQuery } = queryHistory;
        if (
            metricQuery.exploreName === SQL_QUERY_MOCK_EXPLORER_NAME ||
            'mergeQuery' in queryHistory.requestParameters
        ) {
            return [];
        }
        const dimensionGroups = getSubtotalDimensionGroups(
            metricQuery.dimensions.filter((id) => !hiddenFields.includes(id)),
            columnOrder,
            [],
        );
        if (dimensionGroups.length === 0) {
            return [];
        }
        if (
            dimensionGroups.length >
            AsyncQueryService.SUBTOTALS_EXPORT_MAX_LEVELS
        ) {
            this.logger.warn('Too many subtotal levels to export', {
                projectUuid,
                sourceQueryUuid,
                levelCount: dimensionGroups.length,
            });
            return [];
        }
        if (
            (queryHistory.totalRowCount ?? 0) >
            AsyncQueryService.SUBTOTALS_EXPORT_MAX_ROWS
        ) {
            this.logger.warn('Too many rows to export with subtotals', {
                projectUuid,
                sourceQueryUuid,
                totalRowCount: queryHistory.totalRowCount,
            });
            return [];
        }

        const levels = await runWithConcurrency(
            dimensionGroups,
            AsyncQueryService.SUBTOTALS_EXPORT_CONCURRENCY,
            async (dimensions) => {
                try {
                    const { rows } =
                        await this.executeCalculateTotalAndGetResults({
                            account,
                            projectUuid,
                            queryUuid: sourceQueryUuid,
                            kind: 'columnSubtotal',
                            subtotalDimensions: dimensions,
                        });
                    return { dimensions, rows };
                } catch (error) {
                    this.logger.warn('Failed to compute subtotals for export', {
                        projectUuid,
                        sourceQueryUuid,
                        dimensions,
                        error: getErrorMessage(error),
                    });
                    return undefined;
                }
            },
        );
        return levels.filter((level) => level !== undefined);
    }

    /**
     * Pivot totals are exclusively warehouse-computed — the export renderer has
     * no client-side fallback, so without this they come out blank. Mirrors the
     * UI: re-run the source query collapsed across the pivot (`calculate-total`)
     * and key the results so the pivot worker can match each rendered cell. A
     * failed totals query (e.g. source can't be totalled) never fails the
     * export — that total is simply left blank, as it is in the UI.
     */
    private async getExportWarehouseTotals({
        account,
        projectUuid,
        sourceQueryUuid,
        pivotConfig,
        pivotDetails,
        displayTimezone,
    }: {
        account: Account;
        projectUuid: string;
        sourceQueryUuid: string;
        pivotConfig: PivotConfig;
        pivotDetails: NonNullable<ReadyQueryResultsPage['pivotDetails']>;
        displayTimezone: string | null;
    }): Promise<{
        warehouseRowTotals?: PivotRowTotalsByIndex;
        warehouseColumnTotals?: Record<string, number>;
        warehouseGrandTotals?: Record<string, number>;
    }> {
        let warehouseColumnTotals: Record<string, number> | undefined;
        let warehouseRowTotals: PivotRowTotalsByIndex | undefined;
        let warehouseGrandTotals: Record<string, number> | undefined;

        if (pivotConfig.columnTotals) {
            warehouseColumnTotals = await this.getExportColumnTotals({
                account,
                projectUuid,
                sourceQueryUuid,
            });
        }

        const { indexColumn } = pivotDetails;
        const indexFieldIds = indexColumn
            ? (Array.isArray(indexColumn) ? indexColumn : [indexColumn]).map(
                  (col) => col.reference,
              )
            : [];
        if (pivotConfig.rowTotals) {
            try {
                const { rows, fields } =
                    await this.executeCalculateTotalAndGetResults({
                        account,
                        projectUuid,
                        queryUuid: sourceQueryUuid,
                        kind: 'rowTotal',
                    });
                // Same timezone as the pivot rows, so date index values match.
                warehouseRowTotals = buildWarehouseRowTotals(
                    formatRows(
                        rows,
                        fields,
                        undefined,
                        undefined,
                        displayTimezone ?? undefined,
                    ),
                    indexFieldIds,
                );
            } catch (error) {
                this.logger.warn(
                    'Failed to compute row totals for pivot export',
                    {
                        projectUuid,
                        sourceQueryUuid,
                        error: getErrorMessage(error),
                    },
                );
            }
        }

        if (pivotConfig.rowTotals && pivotConfig.columnTotals) {
            try {
                const { rows, fields } =
                    await this.executeCalculateTotalAndGetResults({
                        account,
                        projectUuid,
                        queryUuid: sourceQueryUuid,
                        kind: 'grandTotal',
                    });
                warehouseGrandTotals = buildWarehouseColumnTotals(
                    formatRows(rows, fields),
                );
            } catch (error) {
                this.logger.warn(
                    'Failed to compute grand totals for pivot export',
                    {
                        projectUuid,
                        sourceQueryUuid,
                        error: getErrorMessage(error),
                    },
                );
            }
        }

        return {
            warehouseRowTotals,
            warehouseColumnTotals,
            warehouseGrandTotals,
        };
    }

    /**
     * XLSX whose single sheet is a screenshot of the saved chart the query
     * ran for. A dashboard-tile query is replayed as that tile, so the
     * picture matches the data a data export would have returned.
     */
    private async downloadChartImageXlsx({
        account,
        projectUuid,
        queryHistory,
        attachmentDownloadName,
        schedulerFilters,
    }: {
        account: Account;
        projectUuid: string;
        queryHistory: QueryHistory;
        attachmentDownloadName: string | undefined;
        schedulerFilters: Filters | undefined;
    }): Promise<{ fileUrl: string; s3Key: string }> {
        // The headless browser signs in as a registered user to render the chart
        assertRegisteredAccount(account);
        const { requestParameters } = queryHistory;
        if (!isExecuteAsyncChartRequestParams(requestParameters)) {
            throw new ParameterError(
                'Chart image exports are only available for saved charts',
            );
        }
        const chart = await this.savedChartModel.get(
            requestParameters.chartUuid,
            undefined,
            { projectUuid },
        );
        if (chart.chartConfig.type === ChartType.TABLE) {
            throw new ParameterError(
                'Table charts export their data rows, not an image',
            );
        }

        const imageBuffer = await this.getUnfurlService().captureChartImage({
            chartUuid: chart.uuid,
            user: toSessionUser(account),
            projectUuid,
            schedulerFilters,
            ...getChartImageRenderOverrides(requestParameters),
        });

        return ExcelService.downloadChartImageXlsx({
            imageBuffer,
            chartName: chart.name,
            exportsStorageClient: this.exportsStorageClient,
            attachmentDownloadName,
        });
    }

    private async downloadAsyncQueryResults(
        args: DownloadAsyncQueryResultsArgs,
        dashboardExportUuid?: string,
    ): Promise<DownloadAsyncQueryResultsInternal> {
        const { account, projectUuid } = args;
        assertIsAccountWithOrg(account);
        return withStorageAudit(
            getStorageAuditContext() ?? {
                organizationUuid: account.organization.organizationUuid,
                projectUuid,
                userUuid: isJwtUser(account) ? null : account.user.userUuid,
                purpose: 'persistent_download',
            },
            () =>
                this.downloadAsyncQueryResultsWithStorage(
                    args,
                    dashboardExportUuid,
                ),
        );
    }

    private async downloadAsyncQueryResultsWithStorage(
        {
            account,
            projectUuid,
            queryUuid,
            type,
            onlyRaw = false,
            showTableNames = false,
            customLabels = {},
            columnOrder = [],
            hiddenFields = [],
            pivotConfig,
            exportPivotedData = true,
            attachmentDownloadName,
            expirationSecondsOverride,
            conditionalFormattings,
            showColumnTotals = false,
            showSubtotals = false,
            accessMode,
            xlsxContent = XlsxExportContent.DATA,
            chartImageSchedulerFilters,
        }: DownloadAsyncQueryResultsArgs,
        dashboardExportUuid?: string,
    ): Promise<DownloadAsyncQueryResultsInternal> {
        assertIsAccountWithOrg(account);

        const project = await this.projectModel.getSummary(projectUuid);
        await this.assertAnalyticsProjectAccess(account, project);
        this.assertAnalyticsDownloadSupported(project, type);
        const { organizationUuid } = project;
        this.assertEmbedCanDownload(
            account,
            organizationUuid,
            projectUuid,
            dashboardExportUuid,
        );

        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        await this.assertQueryHistoryReadAccess(
            account,
            projectUuid,
            organizationUuid,
            queryHistory,
        );

        await this.assertCanReadStoredResults(
            account,
            projectUuid,
            queryHistory,
            false,
            buildResultReader(account),
            true,
        );
        if (
            account.authentication.type === 'oauth' &&
            account.authentication.agentConnectionGrant
        )
            throw new ForbiddenError(
                'Downloads are unavailable for this agent connection.',
            );

        const displayTimezone = queryHistory.metricQuery.timezone ?? null;

        const { status, resultsFileName, fields, columns } = queryHistory;
        const resultsStorageClient = this.getResultsStorageClientForContext(
            queryHistory.context,
        );

        // First check the query status
        switch (status) {
            case QueryHistoryStatus.CANCELLED:
                throw new Error('Query was cancelled');
            case QueryHistoryStatus.EXPIRED:
            case QueryHistoryStatus.ERROR:
                throw new Error(queryHistory.error ?? 'Warehouse query failed');
            case QueryHistoryStatus.PENDING:
            case QueryHistoryStatus.QUEUED:
            case QueryHistoryStatus.EXECUTING:
                throw new Error(`Query is ${status}`);
            case QueryHistoryStatus.READY:
                // Continue with execution
                break;
            default:
                return assertUnreachable(status, 'Unknown query status');
        }

        // At this point, we know status is READY
        if (!resultsFileName) {
            throw new Error('Results file name not found for query');
        }

        if (!columns) {
            throw new UnexpectedServerError('No columns found for query');
        }

        // If no column order is provided, we will use the first line of the results file to get the column order
        // This is useful for SQL queries, where the column order is not set in the config
        let validColumnOrder: string[] = columnOrder;
        if (columnOrder.length === 0) {
            try {
                const firstLine =
                    await resultsStorageClient.getFirstLine(resultsFileName);
                if (firstLine) {
                    const firstRow = JSON.parse(firstLine);
                    validColumnOrder = Object.keys(firstRow);
                }
            } catch (error) {
                this.logger.error('Failed to get first line of results file', {
                    queryUuid,
                    error: getErrorMessage(error),
                });
                throw new ParseError(
                    `Failed to parse JSON from first line: ${getErrorMessage(error)}`,
                );
            }
        }
        try {
            await this.downloadAuditModel.logDownload({
                queryUuid,
                userUuid: isJwtUser(account) ? null : account.user.userUuid,
                organizationUuid,
                projectUuid: projectUuid || null,
                fileType: type || DownloadFileType.JSONL,
                originalQueryContext: queryHistory.context || null,
            });
        } catch (error) {
            this.logger.error('Failed to log download audit', {
                queryUuid,
                organizationUuid,
                error: getErrorMessage(error),
            });
        }
        const exported = <T extends DownloadAsyncQueryResultsInternal>(
            result: T,
        ): T => {
            logQueryResultsExported({
                account,
                organizationUuid,
                projectUuid,
                queryUuid,
                queryContext: queryHistory.context,
                fileType: type ?? DownloadFileType.JSONL,
                values: onlyRaw ? 'raw' : 'formatted',
                totalRowCount: queryHistory.totalRowCount,
                truncated: 'truncated' in result ? result.truncated : false,
            });
            return result;
        };

        // TODO: We should use the columns data instead of fields. We need to: add format expression to columns type and refactor csv service, etc to use columns instead of fields
        // Note: Generate fields for SQL queries. As a workaround, we check the explore name to identify SQL queries and generate fields from columns.
        const exportColumns =
            !exportPivotedData && queryHistory.pivotConfiguration
                ? (queryHistory.originalColumns ?? columns)
                : columns;
        const resultFields =
            queryHistory.metricQuery.exploreName ===
            SQL_QUERY_MOCK_EXPLORER_NAME
                ? Object.fromEntries(
                      Object.entries(exportColumns).map<[string, Dimension]>(
                          ([key, column]) => [
                              key,
                              {
                                  name: column.reference,
                                  label: column.reference,
                                  type: column.type ?? DimensionType.STRING,
                                  table: '',
                                  fieldType: FieldType.DIMENSION,
                                  sql: '',
                                  tableLabel: '',
                                  hidden: false,
                              },
                          ],
                      ),
                  )
                : fields;
        // Pivot structure (which dimension is pivoted, layout) comes from the
        // query's stored config so the export matches the rendered results;
        // pivotConfig only adds presentation (totals, hidden fields).
        const pivotDetails =
            AsyncQueryService.getPivotDetailsFromQueryHistory(queryHistory);
        const downloadPivotConfig: PivotConfig | undefined =
            exportPivotedData && pivotDetails
                ? {
                      pivotDimensions: (pivotDetails.groupByColumns ?? []).map(
                          (col) => col.reference,
                      ),
                      metricsAsRows:
                          queryHistory.pivotConfiguration?.metricsAsRows ??
                          false,
                      rowFieldIds: pivotConfig?.rowFieldIds,
                      columnOrder: validColumnOrder,
                      hiddenMetricFieldIds: pivotConfig?.hiddenMetricFieldIds,
                      hiddenDimensionFieldIds:
                          pivotConfig?.hiddenDimensionFieldIds,
                      visibleMetricFieldIds: pivotConfig?.visibleMetricFieldIds,
                      rowTotals: pivotConfig?.rowTotals,
                      columnTotals: pivotConfig?.columnTotals,
                  }
                : undefined;

        // Warehouse-computed totals for the pivot export — without these the
        // renderer leaves total cells blank (no client-side fallback).
        const {
            warehouseRowTotals,
            warehouseColumnTotals,
            warehouseGrandTotals,
        } =
            downloadPivotConfig &&
            pivotDetails &&
            (downloadPivotConfig.rowTotals || downloadPivotConfig.columnTotals)
                ? await this.getExportWarehouseTotals({
                      account,
                      projectUuid,
                      sourceQueryUuid: queryUuid,
                      pivotConfig: downloadPivotConfig,
                      pivotDetails,
                      displayTimezone,
                  })
                : {
                      warehouseRowTotals: undefined,
                      warehouseColumnTotals: undefined,
                      warehouseGrandTotals: undefined,
                  };

        // Flat exports stream the stored results file as-is, so a cell-limit
        // cap applied as the query's row limit has to be read from history.
        const withCellLimitTruncation = async <
            T extends { truncated: boolean },
        >(
            result: T,
        ): Promise<T> => {
            if (
                result.truncated ||
                queryHistory.metricQuery.exploreName ===
                    SQL_QUERY_MOCK_EXPLORER_NAME
            ) {
                return result;
            }
            const { csvCellsLimit } = await resolveOrganizationExportLimits(
                this.organizationSettingsModel,
                this.lightdashConfig.query,
                organizationUuid,
            );
            return {
                ...result,
                truncated: isCellLimitTruncated({
                    metricQuery: queryHistory.metricQuery,
                    totalRowCount: queryHistory.totalRowCount,
                    csvCellsLimit,
                }),
            };
        };

        switch (type) {
            case DownloadFileType.CSV: {
                // Check if this is a pivot table download
                if (
                    downloadPivotConfig &&
                    pivotDetails &&
                    queryHistory.metricQuery
                ) {
                    return exported(
                        await this.pivotTableService.downloadAsyncPivotTableCsv(
                            {
                                resultsFileName,
                                fields,
                                metricQuery: queryHistory.metricQuery,
                                projectUuid,
                                storageClient: resultsStorageClient,
                                pivotDetails,
                                warehouseRowTotals,
                                warehouseColumnTotals,
                                warehouseGrandTotals,
                                options: {
                                    onlyRaw,
                                    showTableNames,
                                    customLabels,
                                    columnOrder: validColumnOrder,
                                    hiddenFields,
                                    pivotConfig: downloadPivotConfig,
                                    attachmentDownloadName,
                                },
                                organizationUuid,
                                createdByUserUuid: isJwtUser(account)
                                    ? null
                                    : account.user.userUuid,
                                accessMode,
                                expirationSecondsOverride,
                                timezone: displayTimezone ?? undefined,
                            },
                        ),
                    );
                }
                const csv = await this.downloadAsyncQueryResultsAsFormattedFile(
                    resultsFileName,
                    queryHistory.context,
                    resultFields,
                    {
                        generateFileId: CsvService.generateFileId,
                        streamJsonlRowsToFile: CsvService.streamJsonlRowsToFile,
                    },
                    {
                        onlyRaw,
                        showTableNames,
                        customLabels,
                        columnOrder: validColumnOrder,
                        hiddenFields,
                        pivotConfig: downloadPivotConfig,
                        pivotValuesColumns: !exportPivotedData
                            ? pivotDetails?.valuesColumns
                            : undefined,
                    },
                    attachmentDownloadName,
                    {
                        organizationUuid,
                        projectUuid,
                        createdByUserUuid: isJwtUser(account)
                            ? null
                            : account.user.userUuid,
                        accessMode,
                        fileType: DownloadFileType.CSV,
                        expirationSecondsOverride,
                    },
                    displayTimezone ?? undefined,
                );
                return exported(await withCellLimitTruncation(csv));
            }
            case DownloadFileType.XLSX: {
                if (xlsxContent === XlsxExportContent.CHART_IMAGE) {
                    const chartImageXlsx = await this.downloadChartImageXlsx({
                        account,
                        projectUuid,
                        queryHistory,
                        attachmentDownloadName,
                        schedulerFilters: chartImageSchedulerFilters,
                    });
                    const chartImagePersistentUrl =
                        await this.persistentDownloadFileService.createPersistentUrl(
                            {
                                s3Key: chartImageXlsx.s3Key,
                                fileType: DownloadFileType.XLSX,
                                organizationUuid,
                                projectUuid,
                                createdByUserUuid: isJwtUser(account)
                                    ? null
                                    : account.user.userUuid,
                                accessMode,
                                expirationSeconds: expirationSecondsOverride,
                                source: 'async_query',
                            },
                        );
                    return exported({
                        fileUrl: chartImagePersistentUrl,
                        s3FileUrl: chartImageXlsx.fileUrl,
                        truncated: false,
                    });
                }

                // Check if this is a pivot table download
                const isPivotXlsx =
                    downloadPivotConfig &&
                    pivotDetails &&
                    queryHistory.metricQuery;

                const xlsxResult = isPivotXlsx
                    ? await ExcelService.downloadAsyncPivotTableXlsx({
                          resultsFileName,
                          fields,
                          resultsStorageClient,
                          exportsStorageClient: this.exportsStorageClient,
                          lightdashConfig: this.lightdashConfig,
                          csvCellsLimit: (
                              await resolveOrganizationExportLimits(
                                  this.organizationSettingsModel,
                                  this.lightdashConfig.query,
                                  organizationUuid,
                              )
                          ).csvCellsLimit,
                          pivotDetails,
                          warehouseRowTotals,
                          warehouseColumnTotals,
                          warehouseGrandTotals,
                          options: {
                              onlyRaw,
                              showTableNames,
                              customLabels,
                              columnOrder: validColumnOrder,
                              hiddenFields,
                              pivotConfig: downloadPivotConfig,
                              attachmentDownloadName,
                              conditionalFormattings:
                                  conditionalFormattings ?? [],
                          },
                          timezone: displayTimezone ?? undefined,
                      })
                    : // Use direct Excel export to bypass PassThrough + Upload hanging issues
                      await ExcelService.downloadAsyncExcelDirectly(
                          resultsFileName,
                          resultFields,
                          {
                              resultsStorageClient,
                              exportsStorageClient: this.exportsStorageClient,
                          },
                          {
                              onlyRaw,
                              showTableNames,
                              customLabels,
                              columnOrder: validColumnOrder,
                              hiddenFields,
                              attachmentDownloadName,
                              conditionalFormattings,
                              pivotValuesColumns: !exportPivotedData
                                  ? pivotDetails?.valuesColumns
                                  : undefined,
                              columnTotals: showColumnTotals
                                  ? await this.getExportColumnTotals({
                                        account,
                                        projectUuid,
                                        sourceQueryUuid: queryUuid,
                                        kind: pivotDetails
                                            ? 'grandTotal'
                                            : 'columnTotal',
                                    })
                                  : undefined,
                              subtotalLevels:
                                  showSubtotals && !pivotDetails
                                      ? await this.getExportSubtotalLevels({
                                            account,
                                            projectUuid,
                                            queryHistory,
                                            columnOrder: validColumnOrder,
                                            hiddenFields,
                                        })
                                      : undefined,
                          },
                          displayTimezone ?? undefined,
                      );
                const xlsxPersistentUrl =
                    await this.persistentDownloadFileService.createPersistentUrl(
                        {
                            s3Key: xlsxResult.s3Key,
                            fileType: DownloadFileType.XLSX,
                            organizationUuid,
                            projectUuid,
                            createdByUserUuid: isJwtUser(account)
                                ? null
                                : account.user.userUuid,
                            accessMode,
                            expirationSeconds: expirationSecondsOverride,
                            source: 'async_query',
                        },
                    );
                const { truncated } = isPivotXlsx
                    ? xlsxResult
                    : await withCellLimitTruncation(xlsxResult);
                return exported({
                    fileUrl: xlsxPersistentUrl,
                    s3FileUrl: xlsxResult.fileUrl,
                    truncated,
                });
            }
            case undefined:
            case DownloadFileType.JSONL: {
                const { s3Key } = await transformAndExportResults(
                    resultsFileName,
                    generateGenericFileId({
                        fileName: resultsFileName,
                        fileExtension: DownloadFileType.JSONL,
                        truncated: false,
                        time: moment(),
                    }),
                    async (readStream, writeStream) => {
                        await pipeStreams(readStream, writeStream);
                        return { truncated: false };
                    },
                    {
                        resultsStorageClient,
                        exportsStorageClient: this.exportsStorageClient,
                    },
                    {
                        fileType: DownloadFileType.JSONL,
                        attachmentDownloadName: attachmentDownloadName
                            ? `${attachmentDownloadName}.jsonl`
                            : undefined,
                    },
                );
                return exported({
                    fileUrl:
                        await this.persistentDownloadFileService.createPersistentUrl(
                            {
                                s3Key,
                                fileType: DownloadFileType.JSONL,
                                organizationUuid,
                                projectUuid,
                                createdByUserUuid: isJwtUser(account)
                                    ? null
                                    : account.user.userUuid,
                                accessMode,
                                expirationSeconds: expirationSecondsOverride,
                                source: 'async_query',
                            },
                        ),
                });
            }
            case DownloadFileType.S3_JSONL:
                throw new Error('S3_JSONL download not supported yet');
            case DownloadFileType.IMAGE:
                throw new Error(
                    'IMAGE download not supported for query results',
                );
            default:
                return assertUnreachable(
                    type,
                    `Unsupported file type: ${type}`,
                );
        }
    }

    private async downloadAsyncQueryResultsAsFormattedFile(
        resultsFileName: string,
        queryContext: QueryExecutionContext | null | undefined,
        fields: ItemsMap,
        service: {
            generateFileId: (fileName: string) => string;
            streamJsonlRowsToFile: (
                onlyRaw: boolean,
                itemMap: ItemsMap,
                sortedFieldIds: string[],
                headers: string[],
                streams: { readStream: Readable; writeStream: Writable },
                timezone?: string,
            ) => Promise<{ truncated: boolean }>;
        },
        options?: {
            onlyRaw?: boolean;
            showTableNames?: boolean;
            customLabels?: Record<string, string>;
            columnOrder?: string[];
            hiddenFields?: string[];
            pivotConfig?: PivotConfig;
            pivotValuesColumns?: PivotValuesColumn[];
        },
        attachmentDownloadName?: string,
        persistentUrlContext?: {
            organizationUuid: string;
            projectUuid: string;
            createdByUserUuid: string | null;
            accessMode: Exclude<
                PersistentDownloadFileAccessMode,
                PersistentDownloadFileAccessMode.LEGACY_PUBLIC
            >;
            fileType: DownloadFileType;
            expirationSecondsOverride?: number;
        },
        timezone?: string,
    ): Promise<{ fileUrl: string; s3FileUrl?: string; truncated: boolean }> {
        // Generate a unique filename
        const formattedFileName = service.generateFileId(resultsFileName);

        // Handle column ordering and filtering
        const {
            onlyRaw = false,
            showTableNames = false,
            customLabels = {},
            columnOrder = [],
            hiddenFields = [],
        } = options || {};

        const exportConfig = options?.pivotValuesColumns
            ? prepareFlatPivotExport({
                  fields,
                  pivotValuesColumns: options.pivotValuesColumns,
                  columnOrder,
                  hiddenFields,
                  customLabels,
              })
            : {
                  fields,
                  pivotValuesColumns: undefined,
                  columnOrder,
                  hiddenFields,
                  customLabels,
              };
        const { sortedFieldIds, headers } = processFieldsForExport(
            exportConfig.fields,
            {
                showTableNames,
                customLabels: exportConfig.customLabels,
                columnOrder: exportConfig.columnOrder,
                hiddenFields: exportConfig.hiddenFields,
            },
        );

        // Determine file type based on file extension
        const fileExtension = formattedFileName.toLowerCase().split('.').pop();
        const fileType =
            fileExtension === 'xlsx'
                ? DownloadFileType.XLSX
                : DownloadFileType.CSV;

        // Transform and export the results from results bucket to exports bucket
        const result = await transformAndExportResults(
            resultsFileName,
            formattedFileName,
            async (readStream, writeStream) => {
                // Use streamJsonlRowsToFile which handles JSONL data from S3
                const { truncated } = await service.streamJsonlRowsToFile(
                    onlyRaw,
                    exportConfig.fields,
                    sortedFieldIds,
                    headers,
                    {
                        readStream: exportConfig.pivotValuesColumns
                            ? unpivotResultsStream(
                                  readStream,
                                  exportConfig.pivotValuesColumns,
                              )
                            : readStream,
                        writeStream,
                    },
                    timezone,
                );

                return {
                    truncated,
                };
            },
            {
                resultsStorageClient:
                    this.getResultsStorageClientForContext(queryContext),
                exportsStorageClient: this.fileStorageClient,
            },
            {
                fileType,
                attachmentDownloadName: attachmentDownloadName
                    ? `${attachmentDownloadName}.${fileExtension}`
                    : undefined,
            },
        );

        if (persistentUrlContext) {
            const persistentUrl =
                await this.persistentDownloadFileService.createPersistentUrl({
                    s3Key: formattedFileName,
                    fileType: persistentUrlContext.fileType,
                    organizationUuid: persistentUrlContext.organizationUuid,
                    projectUuid: persistentUrlContext.projectUuid,
                    createdByUserUuid: persistentUrlContext.createdByUserUuid,
                    accessMode: persistentUrlContext.accessMode,
                    expirationSeconds:
                        persistentUrlContext.expirationSecondsOverride,
                    source: 'async_query',
                });
            return {
                fileUrl: persistentUrl,
                s3FileUrl: result.fileUrl,
                truncated: result.truncated,
            };
        }

        return result;
    }

    /**
     * Runs the query and transforms the rows if pivoting is enabled
     */
    static async runQueryAndTransformRows({
        warehouseClient,
        query,
        queryTags,
        write,
        pivotConfiguration,
        itemsMap,
        usedParameters,
        dataTimezone,
        displayTimezone,
        recoverStalledQuery,
        isQueuedQueryCancelled,
    }: {
        warehouseClient: WarehouseClient;
        query: string;
        queryTags: RunQueryTags & { query_uuid?: string };
        write?: (rows: Record<string, unknown>[]) => void | Promise<void>;
        pivotConfiguration?: PivotConfiguration;
        itemsMap: ItemsMap;
        usedParameters?: ParametersValuesMap | null;
        dataTimezone?: string;
        displayTimezone: string | null;
        recoverStalledQuery: boolean;
        isQueuedQueryCancelled?: () => Promise<boolean>;
    }): Promise<{
        columns: ResultColumns;
        /** Pre-pivot columns, so pivoted queries keep a record of the
         *  original result shape (original_columns). */
        unpivotedColumns: ResultColumns;
        warehouseResults: WarehouseExecuteAsyncQuery;
        pivotDetails: {
            valuesColumns: Map<string, PivotValuesColumn>;
            totalColumnCount: number | undefined;
            totalRows: number;
        } | null;
    }> {
        let currentRowIndex = 0;
        let currentTransformedRow: WarehouseResults['rows'][number] | undefined;
        const valuesColumnData = new Map<string, PivotValuesColumn>();

        // Total column count includes the unlimited number of columns that can be pivoted, so we can show a warning in the frontend
        let pivotTotalColumnCount: undefined | number;
        let pivotTotalRows = 0;
        let unpivotedColumns: ResultColumns = {};

        // Passthrough dims should be 1-to-1 with the visible row/pivot dims —
        // they ride along through `group_by_query` GROUP BY but are not in
        // row_ranking, so multiple warehouse rows with the same row_index
        // can carry conflicting passthrough values. We keep the first one
        // (deterministic by warehouse row order) and remember which dims
        // had conflicts for a debug log — useful when devs investigate
        // "wrong image showing in pivot" reports.
        const passthroughCardinalityViolations = new Set<string>();

        const transformRows = pivotConfiguration
            ? async (
                  rows: WarehouseResults['rows'],
                  fields: WarehouseResults['fields'],
              ): Promise<void> => {
                  if (!rows[0]) {
                      // skip if empty
                      return;
                  }
                  if ('total_columns' in rows[0]) {
                      const numberTotalColumns = Number(rows[0].total_columns);
                      pivotTotalColumnCount = Number.isNaN(numberTotalColumns)
                          ? undefined
                          : numberTotalColumns;
                  }

                  unpivotedColumns = getUnpivotedColumns(
                      unpivotedColumns,
                      fields,
                      itemsMap,
                      usedParameters,
                  );

                  const {
                      indexColumn,
                      valuesColumns,
                      groupByColumns,
                      passthroughDimensions,
                  } = pivotConfiguration;

                  if (!groupByColumns || groupByColumns.length === 0) {
                      // When there are no group by columns, we can just derive the value columns from the values columns config
                      valuesColumns.forEach((col) => {
                          const valueColumnField =
                              PivotQueryBuilder.getValueColumnFieldName(
                                  col.reference,
                                  col.aggregation,
                              );
                          const valueColumnReference = `${valueColumnField}`;
                          valuesColumnData.set(valueColumnReference, {
                              referenceField: col.reference,
                              pivotColumnName: valueColumnReference,
                              aggregation: col.aggregation,
                              pivotValues: [],
                              // columnIndex is omitted when no groupBy columns
                          });
                      });
                      pivotTotalRows += rows.length;
                      await write?.(rows);
                      return;
                  }

                  // Process rows sequentially to handle backpressure properly
                  for (const row of rows) {
                      // Write rows to file in order of row_index. This is so that we can pivot the data later
                      if (currentRowIndex !== row.row_index) {
                          if (currentTransformedRow) {
                              pivotTotalRows += 1;
                              // eslint-disable-next-line no-await-in-loop
                              await write?.([currentTransformedRow]);
                          }

                          const indexColumns =
                              normalizeIndexColumns(indexColumn);
                          if (indexColumns.length > 0) {
                              currentTransformedRow =
                                  indexColumns.reduce<ResultRow>(
                                      (acc, indexCol) => {
                                          acc[indexCol.reference] =
                                              row[indexCol.reference];
                                          return acc;
                                      },
                                      {},
                                  );
                          } else {
                              // No index columns - initialize empty row object
                              // All rows have row_index = 1 in this case
                              currentTransformedRow = {};
                          }
                          currentRowIndex = row.row_index;
                      }

                      // Carry passthrough dim values onto the row so that
                      // cross-field richText / image templates can resolve
                      // `row.<table>.<field>.raw` even when the field's own
                      // column is hidden from the rendered pivot. The first
                      // warehouse row for a row_index wins. Run on EVERY
                      // warehouse row (not just on row_index change) so we
                      // can detect cardinality violations: if a later row
                      // with the same row_index carries a different value
                      // for the same passthrough dim, the dim isn't
                      // 1-to-1 with the visible row/pivot dims.
                      // The row that carries the summed values of the groups
                      // past the column limit (foldOverflowGroups). Its
                      // group-by and passthrough values belong to one of the
                      // folded groups, so they are not used.
                      const isOtherGroup =
                          Number(
                              row[PivotQueryBuilder.IS_OTHER_GROUP_COLUMN],
                          ) === 1;

                      if (
                          passthroughDimensions &&
                          currentTransformedRow &&
                          !isOtherGroup
                      ) {
                          for (const dim of passthroughDimensions) {
                              const incoming = row[dim.reference];
                              const existing =
                                  currentTransformedRow[dim.reference];
                              if (incoming === undefined) {
                                  // Warehouse row missing the field — nothing
                                  // to merge. Existing value (if any) wins.
                              } else if (existing === undefined) {
                                  currentTransformedRow[dim.reference] =
                                      incoming;
                              } else if (
                                  !passthroughCardinalityViolations.has(
                                      dim.reference,
                                  )
                              ) {
                                  // Compare raw values to handle the
                                  // `{value: {raw, formatted}}` envelope and
                                  // bare-value warehouse shapes. Normalise via
                                  // JSON.stringify so object-typed warehouse
                                  // values (Dates, JSON columns) are compared
                                  // by content, not reference — reference
                                  // equality would treat every row as a
                                  // violation for those types.
                                  const pickRaw = (v: unknown) => {
                                      if (
                                          v !== null &&
                                          typeof v === 'object' &&
                                          'value' in v &&
                                          v.value !== null &&
                                          typeof v.value === 'object' &&
                                          'raw' in v.value
                                      ) {
                                          return (v.value as { raw: unknown })
                                              .raw;
                                      }
                                      return v;
                                  };
                                  const existingRaw = pickRaw(existing);
                                  const incomingRaw = pickRaw(incoming);
                                  const same =
                                      existingRaw === incomingRaw ||
                                      (existingRaw !== null &&
                                          incomingRaw !== null &&
                                          typeof existingRaw === 'object' &&
                                          typeof incomingRaw === 'object' &&
                                          JSON.stringify(existingRaw) ===
                                              JSON.stringify(incomingRaw));
                                  if (!same) {
                                      passthroughCardinalityViolations.add(
                                          dim.reference,
                                      );
                                  }
                              }
                          }
                      }

                      const pivotValues =
                          groupByColumns?.map((c) => {
                              if (isOtherGroup) {
                                  return {
                                      referenceField: c.reference,
                                      value: OTHER_PIVOT_KEY,
                                      formatted: OTHER_PIVOT_LABEL,
                                  };
                              }
                              const field = itemsMap[c.reference];
                              const rawValue = formatRawValue(
                                  field,
                                  row[c.reference],
                                  displayTimezone ?? undefined,
                              );
                              const formattedValue = field
                                  ? formatItemValue(
                                        field,
                                        row[c.reference],
                                        false,
                                        undefined,
                                        displayTimezone ?? undefined,
                                    )
                                  : String(
                                        formatRawDateValue(
                                            rawValue,
                                            fields[c.reference]?.type,
                                        ),
                                    );
                              return {
                                  referenceField: c.reference,
                                  // value needs to be raw formatted so that dates match the subtotals and the formatted rows
                                  value: rawValue,
                                  // formatted value to match the display value in the frontend
                                  formatted: formattedValue,
                              };
                          }) ?? [];

                      // eslint-disable-next-line @typescript-eslint/no-loop-func -- forEach is synchronous, executes within current loop iteration
                      valuesColumns.forEach((col) => {
                          const valueColumnField =
                              PivotQueryBuilder.getValueColumnFieldName(
                                  col.reference,
                                  col.aggregation,
                              );
                          // Suffix the value column with the group by values to
                          // avoid collisions, e.g. 'value_any_a_b'.
                          const valueColumnReference = getPivotValueColumnName(
                              col.reference,
                              col.aggregation,
                              pivotValues.map((p) => p.value),
                          );

                          valuesColumnData.set(valueColumnReference, {
                              referenceField: col.reference, // The original y field name
                              pivotColumnName: valueColumnReference, // The pivoted y field name and agg eg amount_avg_false
                              aggregation: col.aggregation,
                              pivotValues,
                              columnIndex: row.column_index,
                              ...(isOtherGroup && { isOtherGroup: true }),
                          });

                          currentTransformedRow = currentTransformedRow ?? {};
                          currentTransformedRow[valueColumnReference] =
                              row[valueColumnField];
                      });
                  }
              }
            : async (
                  rows: WarehouseResults['rows'],
                  fields: WarehouseResults['fields'],
              ): Promise<void> => {
                  // Capture columns from the first batch if available
                  unpivotedColumns = getUnpivotedColumns(
                      unpivotedColumns,
                      fields,
                      itemsMap,
                      usedParameters,
                  );
                  await write?.(rows);
              };

        if (dataTimezone && !isValidTimezone(dataTimezone)) {
            throw new ParameterError(`Invalid data timezone: ${dataTimezone}`);
        }

        const warehouseResults = await traceSpan(
            {
                op: 'db.query',
                name: 'warehouse.executeAsyncQuery',
            },
            () =>
                warehouseClient.executeAsyncQuery(
                    {
                        sql: query,
                        tags: queryTags,
                        timezone: dataTimezone,
                        recoverStalledQuery,
                        ...(isQueuedQueryCancelled && {
                            isQueuedQueryCancelled,
                        }),
                    },
                    transformRows,
                ),
        );

        const columns = pivotConfiguration?.groupByColumns?.length
            ? getPivotedColumns(
                  unpivotedColumns,
                  pivotConfiguration,
                  Array.from(valuesColumnData.values()),
                  itemsMap,
                  usedParameters,
              )
            : unpivotedColumns;

        // Write the last row
        if (currentTransformedRow) {
            pivotTotalRows += 1;
            await write?.([currentTransformedRow]);
        }

        const passthroughCardinalityWarnings = Array.from(
            passthroughCardinalityViolations,
        );
        if (passthroughCardinalityWarnings.length > 0) {
            // Debug-level so we don't spam prod logs for misconfigured charts.
            // Surface via Logger.debug for devs investigating user reports of
            // "wrong image showing"; the dim isn't 1-to-1 with the visible
            // pivot/row dims so the first warehouse row's value wins
            // arbitrarily. No user-facing UI consumer yet — see PROD-7873 PR
            // description for the deferred surface.
            Logger.debug(
                `Pivot passthrough dimensions had multiple values per row_index — values rendered in cross-field templates are arbitrary. Fields: ${passthroughCardinalityWarnings.join(
                    ', ',
                )}`,
            );
        }

        return {
            warehouseResults: {
                ...warehouseResults,
                totalRows: Math.max(0, warehouseResults.totalRows),
            },
            columns,
            unpivotedColumns,
            pivotDetails: pivotConfiguration
                ? {
                      valuesColumns: valuesColumnData,
                      totalColumnCount: pivotTotalColumnCount,
                      totalRows: pivotTotalRows,
                  }
                : null,
        };
    }

    /**
     * Shapes a saved SQL chart's rows from a live table as the warehouse path
     * shapes them, pivot included: the wrapping SQL already grouped and
     * ranked them in DuckDB, so this hands them over as one batch.
     */
    private static async shapeLiveSqlChartRows(
        chart: LiveSqlChart,
        {
            rows,
            columns,
        }: { rows: Record<string, unknown>[]; columns: ResultColumns },
    ): Promise<ApiShapedResult> {
        const written: Record<string, unknown>[] = [];
        const batch: Pick<WarehouseClient, 'executeAsyncQuery'> = {
            executeAsyncQuery: async (_args, callback) => {
                await callback?.(
                    rows,
                    Object.fromEntries(
                        Object.values(columns).map(({ reference, type }) => [
                            reference,
                            { type },
                        ]),
                    ),
                );
                return {
                    queryId: null,
                    queryMetadata: null,
                    totalRows: rows.length,
                    durationMs: 0,
                    phaseTimings: {},
                };
            },
        };
        const { columns: shapedColumns, pivotDetails } =
            await AsyncQueryService.runQueryAndTransformRows({
                warehouseClient: batch as WarehouseClient,
                query: '',
                queryTags: { query_context: QueryExecutionContext.SQL_CHART },
                write: (shapedRows) => {
                    written.push(...shapedRows);
                },
                pivotConfiguration: chart.pivotConfiguration,
                itemsMap: chart.itemsMap,
                usedParameters: chart.usedParameters,
                displayTimezone: null,
                recoverStalledQuery: false,
            });
        return {
            rows: written,
            columns: shapedColumns,
            ...(pivotDetails
                ? {
                      pivot: {
                          valuesColumns: Object.fromEntries(
                              pivotDetails.valuesColumns.entries(),
                          ),
                          totalColumnCount: pivotDetails.totalColumnCount,
                          originalColumns: chart.originalColumns,
                      },
                  }
                : {}),
        };
    }

    private async resolveAsyncQueryExecutionPlan({
        projectUuid,
        warehouseQuery,
        metricQuery,
        timezone,
        dateZoom,
        parameters,
        routingTarget,
        preAggregationRoute,
        executionExplore,
        fieldsMap,
        pivotConfiguration,
        pivotDimensions,
        startOfWeek,
        userAccessControls,
        availableParameterDefinitions,
        queryUuid,
        useTimezoneAwareDateTrunc,
        resultProducer,
    }: {
        resultProducer?: QueryResultProducer;
        projectUuid: string;
        warehouseQuery: string;
        metricQuery: MetricQuery;
        timezone: string;
        dateZoom: ExecuteAsyncMetricQueryArgs['dateZoom'];
        parameters: ExecuteAsyncMetricQueryArgs['parameters'];
        routingTarget: PreAggregationRoutingDecision['target'];
        preAggregationRoute?: PreAggregationRoute;
        executionExplore?: (name: string) => Promise<Explore>;
        fieldsMap: ItemsMap;
        pivotConfiguration?: PivotConfiguration;
        pivotDimensions?: string[];
        startOfWeek: CreateWarehouseCredentials['startOfWeek'];
        userAccessControls?: UserAccessControls;
        availableParameterDefinitions?: ParameterDefinitions;
        queryUuid: string;
        useTimezoneAwareDateTrunc?: boolean;
    }): Promise<AsyncQueryExecutionPlan> {
        if (routingTarget === 'materialization') {
            return { target: 'materialization', warehouseQuery };
        }

        if (!preAggregationRoute) {
            return { target: 'warehouse', warehouseQuery };
        }

        const resolution = await this.preAggregateStrategy.resolveExecution({
            projectUuid,
            queryUuid,
            warehouseQuery,
            preAggregationRoute,
            resolveArgs: {
                executionExplore,
                metricQuery,
                timezone,
                dateZoom,
                parameters,
                fieldsMap,
                pivotConfiguration,
                pivotDimensions,
                startOfWeek,
                userAccessControls,
                availableParameterDefinitions,
                useTimezoneAwareDateTrunc,
                ...(resultProducer ? { resultProducer } : {}),
            },
        });

        if (resolution.resolved) {
            this.logger.info(
                `Pre-agg route selected for ${queryUuid} (${resolution.execution}): ${preAggregationRoute.sourceExploreName}/${preAggregationRoute.preAggregateName}`,
            );
            return {
                target: 'pre_aggregate',
                preAggregateQuery: resolution.query,
                preAggregateExecution: resolution.execution,
                warehouseQuery,
                preAggregateResolved: true,
                ...(resolution.execution === 'duckdb' && resultProducer
                    ? { resultProducer }
                    : {}),
            };
        }

        if (resolution.isFatal) {
            this.logger.warn(
                `Required pre-aggregate resolution failed for ${queryUuid}: ${resolution.reason}`,
            );
            return {
                target: 'error',
                error: resolution.reason,
                preAggregateResolved: false,
                preAggregateResolveReason: resolution.reason,
            };
        }

        return {
            target: 'warehouse',
            warehouseQuery,
            preAggregateResolved: false,
            preAggregateResolveReason: resolution.reason,
        };
    }

    private async runAsyncPreAggregateQueryInScope({
        userUuid,
        organizationUuid,
        isRegisteredUser,
        isServiceAccount,
        projectUuid,
        queryUuid,
        queryTags,
        fieldsMap,
        usedParameters,
        cacheKey,
        warehouseCredentialsOverrides,
        pivotConfiguration,
        originalColumns,
        preAggregateQuery,
        warehouseQuery,
        preAggregateExecution,
        queryCreatedAt,
        queryUsage,
        displayTimezone,
        isPreviewProject,
        warehouseConnectionUuid,
        connectionRoute,
        connectionWarehouseType,
        resultProducer,
        authMethod,
        agentIdentity,
        resultEntitlementFingerprint,
    }: RunAsyncPreAggregateQueryArgs) {
        try {
            // Managed pre-aggregates run on the DuckDB client override;
            // external ones run on the normal project warehouse client.
            const duckDbWarehouseClient =
                preAggregateExecution === 'duckdb'
                    ? await this.preAggregateStrategy.createPreAggregateWarehouseClient(
                          projectUuid,
                      )
                    : undefined;

            await this.runAsyncWarehouseQuery({
                authMethod,
                agentIdentity,
                userUuid,
                organizationUuid,
                isPreviewProject,
                isRegisteredUser,
                isServiceAccount,
                projectUuid,
                queryUuid,
                queryTags,
                query: preAggregateQuery,
                fieldsMap,
                usedParameters,
                cacheKey,
                warehouseCredentialsOverrides,
                pivotConfiguration,
                originalColumns,
                queryCreatedAt,
                queryUsage,
                displayTimezone,
                warehouseConnectionUuid,
                connectionRoute,
                connectionWarehouseType,
                resultEntitlementFingerprint,
                rethrowOnError: true,
                ...(duckDbWarehouseClient
                    ? {
                          warehouseClientOverride: {
                              client: duckDbWarehouseClient,
                              executionSource: 'pre_aggregate_duckdb' as const,
                          },
                          resultProducerOverride: resultProducer ?? {
                              version: 1 as const,
                              warehouseConnectionUuid:
                                  warehouseConnectionUuid ?? null,
                              credentialOwner: {
                                  kind: 'shared_connection' as const,
                              },
                              authMethod,
                              agentIdentity: agentIdentity ?? null,
                          },
                          warehouseCredentialsTypeOverride:
                              duckDbWarehouseClient.credentials.type,
                      }
                    : {}),
            });
        } catch (preAggregateError) {
            if (
                !(await this.isPreAggregateExecutionFallbackEnabled(
                    projectUuid,
                ))
            ) {
                Sentry.getActiveSpan()?.setAttribute(
                    'lightdash.preAggregate.fallbackDisabled',
                    true,
                );
                this.logger.warn(
                    `Pre-aggregate execution (${preAggregateExecution}) failed for ${queryUuid} and execution fallback is disabled. Marking query as errored`,
                );
                await this.markAsyncQueryErrored({
                    inheritedFromProjectUuid: null,
                    queryUuid,
                    projectUuid,
                    organizationUuid,
                    userUuid,
                    isRegisteredUser,
                    isPreviewProject,
                    queryTags,
                    queryCreatedAt,
                    queryUsage,
                    errorMessage: `Pre-aggregate execution failed, and execution fallback is disabled for this project ('pre_aggregate_execution_fallback' under 'defaults' in lightdash.config.yml).\nCause: ${sanitizeDuckdbError(
                        personaliseSharedSignInError(preAggregateError, null),
                    )}`,
                    executionSource:
                        preAggregateExecution === 'duckdb'
                            ? 'pre_aggregate_duckdb'
                            : 'pre_aggregate_warehouse',
                    warehouseType: null,
                    warehouseConnectionUuid,
                    connectionRoute,
                    connectionWarehouseType,
                });
                return;
            }

            Sentry.getActiveSpan()?.setAttribute(
                'lightdash.preAggregate.fallback',
                true,
            );
            Sentry.getActiveSpan()?.setAttribute(
                'lightdash.executionSource',
                preAggregateExecution === 'duckdb'
                    ? 'warehouse_after_duckdb_fallback'
                    : 'warehouse_after_pre_aggregate_fallback',
            );
            this.logger.warn(
                `Pre-agg execution (${preAggregateExecution}) failed for ${queryUuid}: ${getErrorMessage(
                    preAggregateError,
                )}. Falling back to warehouse`,
            );
            const fallbackReason: PreAggregateFallbackReason =
                preAggregateExecution === 'duckdb'
                    ? 'duckdb_execution_error'
                    : 'external_execution_error';
            this.prometheusMetrics?.incrementPreAggregateFallback(
                fallbackReason,
            );

            // Persist the fallback before the retry so polling clients and
            // query history reflect the actual execution source.
            try {
                await this.queryHistoryModel.update(
                    queryUuid,
                    projectUuid,
                    { pre_aggregate_fallback_reason: fallbackReason },
                    {
                        isRegisteredUser: () => isRegisteredUser,
                        user: { id: userUuid },
                    },
                );
            } catch (updateError) {
                this.logger.error(
                    `Failed to record pre-aggregate fallback for ${queryUuid}: ${getErrorMessage(
                        updateError,
                    )}`,
                );
            }

            if (queryTags.explore_name) {
                this.preAggregateStrategy.recordExecutionFallback({
                    projectUuid,
                    exploreName: queryTags.explore_name,
                    chartUuid: queryTags.chart_uuid ?? null,
                    dashboardUuid: queryTags.dashboard_uuid ?? null,
                    queryContext: queryTags.query_context,
                });
            }

            await this.runAsyncWarehouseQuery({
                authMethod,
                agentIdentity,
                userUuid,
                organizationUuid,
                isPreviewProject,
                isRegisteredUser,
                isServiceAccount,
                projectUuid,
                queryUuid,
                queryTags,
                query: warehouseQuery,
                fieldsMap,
                usedParameters,
                cacheKey,
                warehouseCredentialsOverrides,
                pivotConfiguration,
                originalColumns,
                queryCreatedAt,
                queryUsage,
                displayTimezone,
                warehouseConnectionUuid,
                connectionRoute,
                connectionWarehouseType,
                resultEntitlementFingerprint,
            });
        }
    }

    // Availability-safe: any read failure keeps the default fallback behavior
    private async isPreAggregateExecutionFallbackEnabled(
        projectUuid: string,
    ): Promise<boolean> {
        try {
            const defaults =
                await this.projectModel.findProjectDefaults(projectUuid);
            return defaults?.pre_aggregate_execution_fallback ?? true;
        } catch (e) {
            this.logger.error(
                `Failed to read project defaults for ${projectUuid}, keeping pre-aggregate execution fallback enabled: ${getErrorMessage(
                    e,
                )}`,
            );
            return true;
        }
    }

    private async createQueryHistory(
        account: Account,
        history: Parameters<QueryHistoryModel['create']>[1],
        binding?: Parameters<QueryHistoryModel['create']>[2],
        semanticUsage?: QueryUsageMetadata['semanticUsage'],
        querySurface?: QuerySurface,
        trustedResultParameters: TrustedQueryResultParameters = {},
        authority?: QueryRunAuthority,
    ) {
        const context = getQueryRequestContext();
        let actorType = 'anonymous';
        if (account.isServiceAccount()) actorType = 'service_account';
        else if (account.isRegisteredUser()) actorType = 'registered_user';
        const embeddedUsage = this.lightdashConfig.usageEvents.enabled
            ? getEmbeddedUsageAttribution(account)
            : undefined;
        const queryUsage: QueryUsageMetadata = {
            ...(embeddedUsage ? { embeddedUsage } : {}),
            querySurface,
            startedAtMs: context.query_request?.startedAtMs ?? Date.now(),
            timingBasis: context.query_request ? 'request' : 'query_submission',
            requestId: context.query_request?.requestId ?? null,
            parentOperationId:
                context.scheduler?.job_id ??
                context.job?.id ??
                context.query_request?.traceId ??
                null,
            actorType,
            appId: context.app_uuid ?? null,
            appVersion: context.app_version ?? null,
            schedulerId: context.scheduler?.scheduler_uuid ?? null,
            ...(this.lightdashConfig.usageEvents.enabled
                ? {
                      semanticUsage: semanticUsage ?? {
                          status: 'unavailable' as const,
                          references: [],
                      },
                  }
                : {}),
            dashboardTileId:
                'tileUuid' in history.requestParameters
                    ? (history.requestParameters.tileUuid ?? null)
                    : (trustedResultParameters.composerChartSource?.tileUuid ??
                      null),
            ...(trustedResultParameters.composerChartSource
                ? { chartKind: 'composer_chart' as const }
                : {}),
        };
        const embedViewerAccountId = authority
            ? getEmbedViewerAccountId(authority)
            : undefined;
        const enriched = {
            ...history,
            ...(embedViewerAccountId
                ? { createdByAccount: embedViewerAccountId }
                : {}),
            requestParameters: {
                ...getQueryResultRequestParameters(
                    history.requestParameters,
                    trustedResultParameters,
                ),
                queryUsage,
            },
        };
        const result = binding
            ? await this.queryHistoryModel.create(account, enriched, binding)
            : await this.queryHistoryModel.create(account, enriched);
        return { ...result, queryUsage };
    }

    // Shared terminal-error path for async queries: analytics, query history
    // status, and prometheus stay consistent across every errored execution.
    private async markAsyncQueryErrored({
        queryUuid,
        projectUuid,
        organizationUuid,
        userUuid,
        isRegisteredUser,
        isPreviewProject,
        queryTags,
        queryCreatedAt,
        queryUsage,
        errorMessage,
        executionSource,
        warehouseType,
        warehouseConnectionUuid,
        connectionRoute,
        connectionWarehouseType,
        inheritedFromProjectUuid,
    }: Pick<
        RunAsyncWarehouseQueryArgs,
        | 'queryUuid'
        | 'projectUuid'
        | 'organizationUuid'
        | 'userUuid'
        | 'isRegisteredUser'
        | 'isPreviewProject'
        | 'queryTags'
        | 'queryCreatedAt'
        | 'queryUsage'
    > & {
        inheritedFromProjectUuid: string | null;
        errorMessage: string;
        executionSource: WarehouseExecutionSource | 'pre_aggregate_warehouse';
        warehouseType: WarehouseTypes | null;
        warehouseConnectionUuid?: string | null;
        connectionRoute?: ConnectionRouteWithOriginal | null;
        connectionWarehouseType?: WarehouseTypes | null;
    }) {
        const analyticsIdentity = isRegisteredUser
            ? { userId: userUuid }
            : { anonymousId: 'embed' };
        const connectionAnalytics = this.getQueryConnectionAnalyticsProperties({
            warehouseConnectionUuid,
            warehouseType: connectionWarehouseType ?? null,
            connectionRoute,
        });
        this.analytics.track({
            ...analyticsIdentity,
            event: 'query.error',
            properties: {
                inheritedFromProjectUuid,
                queryId: queryUuid,
                organizationId: organizationUuid,
                projectId: projectUuid,
                warehouseType: warehouseType ?? undefined,
                executionSource,
                ...(isRegisteredUser ? undefined : { externalId: userUuid }),
            },
        });

        await this.queryHistoryModel.updateStatusToError(
            queryUuid,
            projectUuid,
            errorMessage,
            {
                isRegisteredUser: () => isRegisteredUser,
                user: { id: userUuid },
            },
        );
        this.analytics.track({
            ...analyticsIdentity,
            event: 'query.completed',
            properties: {
                inheritedFromProjectUuid,
                ...queryUsageProperties(queryTags, queryUsage),
                ...connectionAnalytics,
                connectionWarehouseType: connectionWarehouseType ?? null,
                queryId: queryUuid,
                organizationId: organizationUuid,
                projectId: projectUuid,
                isPreviewProject,
                status: 'error',
                errorMessage,
                context: queryTags.query_context,
                onboardingFlow: 'new',
                exploreName: queryTags.explore_name ?? null,
                chartId: queryTags.chart_uuid ?? null,
                dashboardId: queryTags.dashboard_uuid ?? null,
                cacheHit: false,
                executionSource,
                warehouseType,
                warehouseExecutionTimeMs: null,
                // Error path: the query never reported phases.
                warehousePhaseTimings: null,
                totalRowCount: null,
                columnsCount: null,
                ...(isRegisteredUser ? undefined : { externalId: userUuid }),
            },
        });

        this.prometheusMetrics?.trackQueryStateTransition(
            QueryHistoryStatus.EXECUTING,
            QueryHistoryStatus.ERROR,
            queryTags.query_context || 'unknown',
        );
        this.trackQueryTerminalStatus(
            QueryHistoryStatus.ERROR,
            queryCreatedAt,
            queryTags.query_context || 'unknown',
        );
    }

    private withQueryConnectionExecution<T>(
        args: { queryUuid: string; agentIdentity?: AgentIdentityClaim | null },
        execute: (bound: boolean) => Promise<T>,
    ): Promise<T> {
        const submittedBinding = getAgentConnectionGrantRef(args.agentIdentity);
        const scopeBinding = getAgentConnectionGrantRef(
            agentExecutionContext.getStore()?.claim,
        );
        if (!submittedBinding && !scopeBinding) return execute(false);
        return (async () => {
            try {
                const row = await this.queryHistoryModel.getByQueryUuid(
                    args.queryUuid,
                );
                const execution = row
                    ? assertQueryConnectionBinding(row)
                    : null;
                if (execution === null) {
                    if (submittedBinding || scopeBinding)
                        throw new ForbiddenError(
                            'This agent connection is missing its execution binding.',
                        );
                    return await execute(false);
                }
                if (
                    args.agentIdentity &&
                    !isSameResultAgent(
                        row!.agentIdentity,
                        args.agentIdentity,
                        row!.createdByActorType,
                        'oauth',
                    )
                )
                    throw new ForbiddenError();
                const fresh =
                    await this.aiAccessService.assertQueryConnectionExecution(
                        row!,
                    );
                if (!fresh) throw new ForbiddenError();
                return await agentExecutionContext.run(
                    fresh.scope,
                    async () => {
                        await this.assertCanReadStoredResults(
                            fresh.account,
                            row!.projectUuid!,
                            row!,
                        );
                        return execute(true);
                    },
                );
            } catch (error) {
                await this.queryHistoryModel.updateClaimedQueryToError(
                    args.queryUuid,
                    getErrorMessage(error),
                );
                throw error;
            }
        })();
    }

    public runAsyncWarehouseQuery(
        args: RunAsyncWarehouseQueryArgs & {
            warehouseClientOverride?: WarehouseClientOverride;
            resultProducerOverride?: QueryResultProducer | null;
            warehouseCredentialsTypeOverride?: CreateWarehouseCredentials['type'];
            rethrowOnError?: boolean;
            onComposerStageTimed?: ComposerStageTimedCallback;
        },
    ) {
        return this.withQueryConnectionExecution(args, () =>
            this.runAsyncWarehouseQueryInScope(args),
        );
    }

    public runAsyncPreAggregateQuery(args: RunAsyncPreAggregateQueryArgs) {
        return this.withQueryConnectionExecution(args, (bound) =>
            bound
                ? this.runAsyncWarehouseQuery({
                      ...args,
                      query: args.warehouseQuery,
                  })
                : this.runAsyncPreAggregateQueryInScope(args),
        );
    }

    private runDuckdbQuery(
        args: RunDuckdbQueryArgs,
        queueWaitMs: number | null,
    ) {
        return this.traceComposerQueryStage(
            'duckdb',
            'total',
            {
                name: 'duckdb.query.run',
                attributes: {
                    'lightdash.queryUuid': args.queryUuid,
                    'lightdash.projectUuid': args.projectUuid,
                    'lightdash.queryContext': args.context,
                    'lightdash.referenceCount':
                        args.references.kind === 'queries'
                            ? Object.keys(args.references.references).length
                            : args.references.referenceCtes.length,
                    'lightdash.engine': args.engine.kind,
                    ...(queueWaitMs !== null
                        ? { 'lightdash.queueWaitMs': queueWaitMs }
                        : {}),
                },
            },
            (span) =>
                this.withQueryConnectionExecution(args, () =>
                    this.runDuckdbQueryInScope(args, span),
                ),
        );
    }

    public async runAsyncWarehouseQueryFromHistory(
        queryUuid: string,
        workerLabel: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<boolean> {
        let connectionClaimed = false;
        const canRun = await this.prepareQueuedQueryForExecution(
            queryUuid,
            workerLabel,
            undefined,
            () => {
                connectionClaimed = true;
            },
        );

        if (!canRun) {
            return false;
        }

        let args: RunAsyncWarehouseQueryArgs;
        if (connectionClaimed) {
            try {
                args = await this.buildWarehouseQueryArgs(
                    queryUuid,
                    queryTagsOverride,
                );
            } catch (error) {
                await this.queryHistoryModel.updateClaimedQueryToError(
                    queryUuid,
                    getErrorMessage(error),
                );
                throw error;
            }
        } else {
            args = await this.buildWarehouseQueryArgs(
                queryUuid,
                queryTagsOverride,
            );
        }
        await this.runAsyncWarehouseQuery(args);
        return true;
    }

    public async runAsyncPreAggregateQueryFromHistory(
        queryUuid: string,
        workerLabel: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<boolean> {
        const canRun = await this.prepareQueuedQueryForExecution(
            queryUuid,
            workerLabel,
        );

        if (!canRun) {
            return false;
        }

        let args: RunAsyncPreAggregateQueryArgs;
        try {
            args = await this.buildPreAggregateQueryArgs(
                queryUuid,
                queryTagsOverride,
            );
        } catch (error) {
            await this.queryHistoryModel.updateClaimedQueryToError(
                queryUuid,
                getErrorMessage(error),
            );
            throw error;
        }
        await this.runAsyncPreAggregateQuery(args);
        return true;
    }

    public async prepareQueuedQueryForExecution(
        queryUuid: string,
        workerLabel: string,
        // A row may be allowed to queue longer than the default, as a
        // DuckDB query queued behind the legs it references is
        queueTimeoutMs: number = this.lightdashConfig.natsWorker.queueTimeoutMs,
        onConnectionClaimed?: () => void,
    ): Promise<boolean> {
        const queryHistory =
            await this.queryHistoryModel.getByQueryUuid(queryUuid);

        if (!queryHistory) {
            this.logger.error(
                `Worker ${workerLabel} could not find query history for async query ${queryUuid}`,
            );
            return false;
        }

        const isQueuedStatus =
            queryHistory.status === QueryHistoryStatus.PENDING ||
            queryHistory.status === QueryHistoryStatus.QUEUED;

        if (!isQueuedStatus) {
            this.logger.info(
                `Worker ${workerLabel} skipped async query ${queryUuid} because status is ${queryHistory.status}`,
            );
            return false;
        }

        const timeInQueueMs =
            Date.now() - new Date(queryHistory.createdAt).getTime();

        if (timeInQueueMs > queueTimeoutMs) {
            await this.expireQueuedQuery(
                queryHistory,
                timeInQueueMs,
                workerLabel,
            );
            return false;
        }

        const updated =
            await this.queryHistoryModel.updateStatusToExecuting(queryUuid);

        if (updated === 0) {
            this.logger.info(
                `Worker ${workerLabel} skipped async query ${queryUuid} because it could not transition to executing`,
            );
            return false;
        }

        try {
            if (isConnectionProducedQuery(queryHistory)) {
                onConnectionClaimed?.();
                assertQueryConnectionBinding(queryHistory);
                await this.aiAccessService.assertQueryConnectionExecution(
                    queryHistory,
                );
            }
        } catch (error) {
            onConnectionClaimed?.();
            await this.queryHistoryModel.updateClaimedQueryToError(
                queryUuid,
                getErrorMessage(error),
            );
            throw error;
        }

        const queryContext = queryHistory.context || 'unknown';
        // A row claimed in-process never queued: it moves from pending
        this.prometheusMetrics?.trackQueryStateTransition(
            queryHistory.status === QueryHistoryStatus.PENDING
                ? QueryHistoryStatus.PENDING
                : QueryHistoryStatus.QUEUED,
            QueryHistoryStatus.EXECUTING,
            queryContext,
        );
        this.prometheusMetrics?.observeQueueWaitDuration(
            timeInQueueMs,
            queryContext,
        );

        return true;
    }

    private async repairPreviewSignInAfterQueryError({
        error,
        projectUuid,
        isPreviewProject,
        rejectedCredentials,
    }: {
        error: unknown;
        projectUuid: string;
        isPreviewProject: boolean;
        rejectedCredentials: CreateWarehouseCredentials;
    }): Promise<boolean> {
        const isTokenError =
            error instanceof BigqueryTokenError ||
            isBigqueryTokenErrorMessage(getErrorMessage(error));
        if (!isPreviewProject || !isTokenError) return false;
        try {
            return await this.repairPreviewSsoCredentialsAfterRejection({
                projectUuid,
                rejectedCredentials,
            });
        } catch (repairError) {
            if (repairError instanceof PreviewWarehouseSignInExpiredError) {
                throw repairError;
            }
            this.logger.warn(
                'Could not repair a preview sign-in after a query error',
                { projectUuid, error: getErrorMessage(repairError) },
            );
            return false;
        }
    }

    /**
     * Runs the query the warehouse and updates the query history and cache (if cache is enabled and cache is not hit) when complete
     */
    private async runAsyncWarehouseQueryInScope({
        analyticsActivityWindow,
        userUuid,
        organizationUuid,
        isPreviewProject,
        isRegisteredUser,
        isServiceAccount,
        agentIdentity: submittedAgentIdentity,
        authMethod = null,
        resultEntitlementFingerprint = null,
        projectUuid,
        query,
        fieldsMap,
        usedParameters,
        queryTags,
        warehouseCredentialsOverrides,
        queryUuid,
        cacheKey,
        pivotConfiguration,
        originalColumns,
        queryCreatedAt,
        queryUsage,
        displayTimezone,
        warehouseConnectionUuid: resolvedConnectionUuid,
        connectionRoute: resolvedConnectionRoute,
        connectionWarehouseType: resolvedConnectionWarehouseType,
        warehouseClientOverride,
        warehouseCredentialsTypeOverride,
        resultProducerOverride = null,
        rethrowOnError,
        onComposerStageTimed,
    }: RunAsyncWarehouseQueryArgs & {
        warehouseClientOverride?: WarehouseClientOverride;
        resultProducerOverride?: QueryResultProducer | null;
        warehouseCredentialsTypeOverride?: CreateWarehouseCredentials['type'];
        rethrowOnError?: boolean;
        onComposerStageTimed?: ComposerStageTimedCallback;
    }) {
        type StreamMetrics = {
            totalBytesWritten: number;
            totalRowsWritten: number;
            writeCalls: number;
            elapsedMs: number;
        };

        let stream:
            | {
                  write: (rows: Record<string, unknown>[]) => void;
                  close: () => Promise<void | { parquetConversionMs?: number }>;
                  setColumns?: (cols: ResultColumns) => void;
                  getStreamMetrics?: () => StreamMetrics;
              }
            | undefined;

        let warehouseCredentialsType:
            | CreateWarehouseCredentials['type']
            | undefined;
        let warehouseQueryCompletedBeforeCleanup = false;
        let tunnelConnectMs: number | null = null;
        let warehouseConnectionUuid = resolvedConnectionUuid;
        let connectionRoute = resolvedConnectionRoute;
        let connectionWarehouseType = resolvedConnectionWarehouseType ?? null;

        const analyticsIdentity = isRegisteredUser
            ? { userId: userUuid }
            : { anonymousId: 'embed' };
        const queryHistoryAccount = {
            isRegisteredUser: () => isRegisteredUser,
            user: {
                id: userUuid,
            },
        };

        const executionSource: WarehouseExecutionSource =
            warehouseClientOverride?.executionSource ?? 'warehouse';
        let queryStartTime = Date.now();
        let projectCredentials: CreateWarehouseCredentials | null = null;
        let aiQueryTags: Record<string, string> = {};
        const { enabled: identityEnabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.AgentIdentity,
            user: { userUuid, organizationUuid },
        });
        const agentIdentity = identityEnabled
            ? (submittedAgentIdentity ??
              getContentWriteAgentIdentity({ userUuid, organizationUuid }))
            : (submittedAgentIdentity ?? null);
        let executionAgentIdentity: AgentIdentityClaim | null = agentIdentity;
        let inheritedFromProjectUuid: string | null = null;

        type WarehouseQueryAttempt =
            | { kind: 'complete' }
            | { kind: 'cancelled' }
            | {
                  kind: 'retry';
                  execute: (warehouseClient: WarehouseClient) => Promise<void>;
              };

        const withWarehouseAttempt = (
            execute: (
                warehouseClient: WarehouseClient,
                isQueuedQueryCancelled?: () => Promise<boolean>,
            ) => Promise<WarehouseQueryAttempt>,
        ) =>
            this.warehouseClientFactory.withWarehouseClient(
                {
                    kind: 'binding',
                    projectUuid,
                    binding: { kind: 'query', queryUuid },
                    overrides: analyticsActivityWindow
                        ? {
                              ...warehouseCredentialsOverrides,
                              analyticsActivityWindow,
                          }
                        : warehouseCredentialsOverrides,
                },
                connectionContextFromUser(
                    {
                        userUuid,
                        isRegisteredUser,
                        isServiceAccount,
                        ...(agentIdentity?.subject.type === 'service_account'
                            ? { serviceAccountUuid: agentIdentity.subject.uuid }
                            : {}),
                    },
                    {
                        organizationUuid,
                        queryContext: queryTags.query_context,
                        agentIdentity,
                        ...(agentIdentity
                            ? {
                                  agentActor: {
                                      surface: agentIdentity.act.surface,
                                      clientId: agentIdentity.act.client_id,
                                      agentUuid: agentIdentity.act.agent_uuid,
                                  },
                              }
                            : {}),
                        surface:
                            queryUsage?.querySurface === undefined
                                ? undefined
                                : connectionSurfaceFromQuerySurface(
                                      queryUsage.querySurface,
                                      queryTags.query_context,
                                  ),
                    },
                ),
                async (connection) => {
                    const { warehouseClient, warehouseCredentials, aiPlan } =
                        connection;
                    if (getAgentConnectionGrantRef(agentIdentity)) {
                        const current =
                            await this.queryHistoryModel.getByQueryUuid(
                                queryUuid,
                            );
                        if (!current) throw new ForbiddenError();
                        await this.aiAccessService.assertQueryConnectionExecution(
                            current,
                        );
                    }
                    const credentialUuid = getAiExecutionCredentialUuid(
                        aiPlan ?? null,
                    );
                    if (credentialUuid !== null) {
                        await this.queryHistoryModel.recordAiSignInCredential(
                            queryUuid,
                            projectUuid,
                            userUuid,
                            credentialUuid,
                        );
                    }
                    if (identityEnabled) executionAgentIdentity = agentIdentity;
                    else
                        executionAgentIdentity = aiPlan
                            ? (agentIdentity ?? aiPlan.agentIdentity ?? null)
                            : null;
                    await this.queryHistoryModel.recordResultProducer(
                        queryUuid,
                        projectUuid,
                        userUuid,
                        WarehouseClientFactory.getResultProducer(
                            connection,
                            userUuid,
                            agentIdentity ?? null,
                            resultEntitlementFingerprint,
                            authMethod,
                        ),
                    );
                    inheritedFromProjectUuid =
                        aiPlan?.identity === 'ai_service_account'
                            ? aiPlan.inheritedFromProjectUuid
                            : null;
                    aiQueryTags = aiPlan?.audit.queryTags ?? {};
                    if (aiPlan) {
                        this.aiAccessService.recordQuery({
                            queryUuid,
                            projectUuid,
                            warehouseConnectionUuid:
                                connection.warehouseConnectionUuid,
                            plan: aiPlan,
                            context: queryTags.query_context,
                        });
                    }
                    warehouseConnectionUuid =
                        connection.warehouseConnectionUuid;
                    connectionRoute = connection.connectionRoute;
                    connectionWarehouseType = warehouseCredentials.type;
                    tunnelConnectMs = connection.tunnelConnectMs;
                    const usesProjectCredentials =
                        connection.warehouseConnectionUuid === null &&
                        !(
                            'userWarehouseCredentialsUuid' in
                                warehouseCredentials &&
                            warehouseCredentials.userWarehouseCredentialsUuid
                        );
                    projectCredentials = usesProjectCredentials
                        ? warehouseCredentials
                        : null;
                    warehouseCredentialsType ??= warehouseCredentials.type;
                    const isAnalytics =
                        warehouseCredentials.type === WarehouseTypes.DUCKDB &&
                        warehouseCredentials.connectionType ===
                            DuckdbConnectionType.ANALYTICS;
                    const result = await execute(
                        warehouseClient,
                        isAnalytics
                            ? () => this.isQueryCancelled(queryUuid)
                            : undefined,
                    );
                    warehouseQueryCompletedBeforeCleanup =
                        result.kind === 'complete';
                    return result;
                },
            );

        const executeWithWarehouseClient = async (
            warehouseClient: WarehouseClient,
            isQueuedQueryCancelled?: () => Promise<boolean>,
        ): Promise<WarehouseQueryAttempt> => {
            const credentialsType = warehouseCredentialsType;
            if (credentialsType === undefined) {
                throw new UnexpectedServerError(
                    'Warehouse credentials type unavailable for query execution',
                );
            }
            const isTimezoneSupportEnabled =
                await this.isTimezoneSupportEnabled({
                    userUuid,
                    organizationUuid,
                });
            const resolvedDataTimezone = isTimezoneSupportEnabled
                ? warehouseClient.credentials.dataTimezone
                : undefined;
            // Safe for any query: only a query that Redshift has no record
            // of is re-sent, so nothing can run twice
            const recoverStalledQuery =
                credentialsType === WarehouseTypes.REDSHIFT;

            const t0 = Date.now();

            this.logger.info(
                `Running query ${queryUuid} source=${executionSource}`,
            );

            const executionQueryTags = {
                ...queryTags,
                ...aiQueryTags,
                query_uuid: queryUuid,
            };
            const warehouseQueryTags = identityEnabled
                ? trustedAgentQueryTags(
                      executionQueryTags,
                      executionAgentIdentity,
                  )
                : withAgentMarkerTag(
                      executionQueryTags,
                      executionAgentIdentity,
                  );

            if (
                isAiAccessQueryContext(queryTags.query_context) ||
                executionAgentIdentity !== null
            ) {
                await assertAgentQueryWithinEstimateLimit(
                    this.queryEstimateCache,
                    warehouseClient,
                    {
                        sql: query,
                        tags: warehouseQueryTags,
                        timezone: resolvedDataTimezone,
                    },
                    {
                        projectUuid,
                        organizationUuid,
                        onRefused: (refusal) =>
                            this.analytics.track({
                                ...analyticsIdentity,
                                ...buildQueryCostEstimateAgentRefusedEvent({
                                    organizationUuid,
                                    projectUuid,
                                    queryContext: queryTags.query_context,
                                    queryUuid,
                                    warehouseType:
                                        warehouseClient.credentials.type,
                                    ...refusal,
                                }),
                            }),
                    },
                );
            }

            // Create upload stream for storing results
            const isParquetMaterialization =
                this.lightdashConfig.preAggregates.parquetEnabled &&
                queryTags.query_context ===
                    QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION;

            const fileName =
                QueryHistoryModel.createUniqueResultsFileName(cacheKey);
            const resultsStorageClient = this.getResultsStorageClientForContext(
                queryTags.query_context,
            );

            if (isParquetMaterialization) {
                const s3Config = getDuckdbRuntimeConfig(
                    this.lightdashConfig.preAggregates.s3,
                );
                const bucket = this.lightdashConfig.preAggregates.s3?.bucket;
                if (!s3Config || !bucket) {
                    throw new Error(
                        'Missing S3 configuration for stream-to-parquet',
                    );
                }
                const parquetS3Uri = `s3://${bucket}/${fileName}.parquet`;
                this.logger.debug(
                    `Creating LocalParquetUploadStream for query ${queryUuid}: target=${parquetS3Uri}`,
                );
                stream = createLocalParquetUploadStream({
                    parquetS3Uri,
                    s3Config,
                    memoryLimit:
                        this.lightdashConfig.preAggregates
                            .duckdbWriteMemoryLimit,
                    logger: this.logger,
                    prometheusMetrics: this.prometheusMetrics,
                });
            } else if (resultsStorageClient.isEnabled) {
                // Default: stream JSONL to S3
                stream = resultsStorageClient.createUploadStream(
                    S3ResultsFileStorageClient.sanitizeFileExtension(fileName),
                    {
                        contentType: 'application/jsonl',
                    },
                );
            }

            const s3StreamCreatedMs = Date.now() - t0;

            const createdAt = new Date();
            const newExpiresAt = await this.getCacheExpiresAt(
                projectUuid,
                createdAt,
            );
            this.analytics.track({
                ...analyticsIdentity,
                event: 'results_cache.create',
                properties: {
                    projectId: projectUuid,
                    cacheKey,
                    totalRowCount: null,
                    createdAt,
                    expiresAt: newExpiresAt,
                    ...(isRegisteredUser
                        ? undefined
                        : { externalId: userUuid }),
                },
            });
            queryStartTime = Date.now();
            const resultsStream = stream;
            let hasWrittenRows = false;
            const runWarehouseQuery = (client: WarehouseClient) =>
                traceSpan(
                    {
                        op: 'query.execute',
                        name: `query.execute.${executionSource}`,
                        attributes: {
                            'lightdash.executionSource': executionSource,
                            'lightdash.queryContext':
                                queryTags.query_context || 'unknown',
                            'lightdash.projectUuid': projectUuid,
                            'lightdash.isPivoted': !!pivotConfiguration,
                        },
                    },
                    async (span) => {
                        const results =
                            await AsyncQueryService.runQueryAndTransformRows({
                                warehouseClient: client,
                                query,
                                queryTags: warehouseQueryTags,
                                write: resultsStream
                                    ? (rows) => {
                                          hasWrittenRows = true;
                                          return resultsStream.write(rows);
                                      }
                                    : undefined,
                                pivotConfiguration,
                                itemsMap: fieldsMap,
                                usedParameters,
                                dataTimezone: resolvedDataTimezone,
                                displayTimezone,
                                recoverStalledQuery,
                                ...(isQueuedQueryCancelled && {
                                    isQueuedQueryCancelled,
                                }),
                            });
                        setPhaseTimingAttributes(
                            span,
                            results.warehouseResults.phaseTimings,
                        );
                        return results;
                    },
                );
            const completeQuery = async (
                queryResults: Awaited<ReturnType<typeof runWarehouseQuery>>,
                completedClient: WarehouseClient,
            ) => {
                const {
                    warehouseResults: {
                        durationMs,
                        totalRows,
                        queryMetadata,
                        queryId,
                        phaseTimings,
                        executionStats,
                    },
                    pivotDetails,
                    columns,
                    unpivotedColumns,
                } = queryResults;

                const warehousePhaseTimings: WarehousePhaseTimings =
                    tunnelConnectMs !== null
                        ? { ssh_tunnel: tunnelConnectMs, ...phaseTimings }
                        : phaseTimings;

                this.prometheusMetrics?.observeWarehouseDuration(
                    durationMs,
                    credentialsType,
                    queryTags.query_context,
                );

                this.prometheusMetrics?.observeWarehousePhaseDurations(
                    warehousePhaseTimings,
                    credentialsType,
                    queryTags.query_context,
                );

                if (
                    this.lightdashConfig.queryPhaseMetrics.projectUuids.includes(
                        projectUuid,
                    )
                ) {
                    this.prometheusMetrics?.observeProjectQueryPhaseDurations(
                        projectUuid,
                        warehousePhaseTimings,
                        credentialsType,
                        queryTags.query_context,
                    );
                }

                this.analytics.track({
                    ...analyticsIdentity,
                    event: 'query.ready',
                    properties: {
                        inheritedFromProjectUuid,
                        queryId: queryUuid,
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        warehouseType: completedClient.credentials.type,
                        executionSource,
                        warehouseExecutionTimeMs: durationMs,
                        columnsCount:
                            pivotDetails?.totalColumnCount ??
                            Object.keys(fieldsMap).length,
                        totalRowCount: pivotDetails?.totalRows ?? totalRows,
                        isPivoted: pivotDetails !== null,
                        ...(isRegisteredUser
                            ? undefined
                            : { externalId: userUuid }),
                    },
                });

                const queryExecMs = Date.now() - queryStartTime;
                onComposerStageTimed?.('execute', queryExecMs);

                if (stream) {
                    // Wait for the file to be written before marking the query as ready
                    const s3UploadStart = Date.now();
                    const closeResult = await traceSpan(
                        {
                            op: 's3.upload',
                            name: 's3.results.upload',
                            attributes: {
                                'lightdash.executionSource': executionSource,
                                'lightdash.totalRows':
                                    pivotDetails?.totalRows ?? totalRows,
                            },
                        },
                        () => {
                            stream?.setColumns?.(columns);
                            return stream?.close();
                        },
                    );
                    const s3UploadMs = Date.now() - s3UploadStart;
                    onComposerStageTimed?.('upload', s3UploadMs);
                    if (
                        executionSource !== 'warehouse' ||
                        this.lightdashConfig.prometheus.allQueryMetricsEnabled
                    ) {
                        this.prometheusMetrics?.observeS3ResultsUploadDuration(
                            s3UploadMs,
                            executionSource,
                        );
                    }
                    if (
                        closeResult &&
                        typeof closeResult === 'object' &&
                        'parquetConversionMs' in closeResult &&
                        closeResult.parquetConversionMs != null
                    ) {
                        this.prometheusMetrics?.observeParquetConversionDuration(
                            closeResult.parquetConversionMs,
                            'success',
                        );
                    }

                    this.analytics.track({
                        ...analyticsIdentity,
                        event: 'results_cache.write',
                        properties: {
                            queryId: queryUuid,
                            projectId: projectUuid,
                            cacheKey,
                            executionSource,
                            totalRowCount: pivotDetails?.totalRows ?? totalRows,
                            pivotTotalColumnCount:
                                pivotDetails?.totalColumnCount,
                            isPivoted: pivotDetails !== null,
                            ...(isRegisteredUser
                                ? undefined
                                : { externalId: userUuid }),
                        },
                    });
                }

                const dbUpdateStart = Date.now();
                await this.queryHistoryModel.update(
                    queryUuid,
                    projectUuid,
                    {
                        warehouse_query_id: queryId,
                        warehouse_query_metadata: queryMetadata,
                        warehouse_execution_stats: executionStats ?? null,
                        status: QueryHistoryStatus.READY,
                        error: null,
                        warehouse_execution_time_ms: Math.round(durationMs),
                        total_row_count: pivotDetails?.totalRows ?? totalRows,
                        pivot_total_column_count:
                            pivotDetails?.totalColumnCount,
                        pivot_values_columns: pivotDetails
                            ? Object.fromEntries(
                                  pivotDetails.valuesColumns.entries(),
                              )
                            : null,
                        results_file_name: stream ? fileName : null,
                        results_created_at: stream ? createdAt : null,
                        results_updated_at: stream ? new Date() : null,
                        results_expires_at: stream ? newExpiresAt : null,
                        columns,
                        // Metric-path pivots don't receive originalColumns from
                        // preparation, so persist the pre-pivot columns captured
                        // during streaming — consumers need the pre-pivot shape.
                        original_columns:
                            originalColumns ??
                            (pivotDetails ? unpivotedColumns : undefined),
                    },
                    queryHistoryAccount,
                );
                this.queryCompletionNotifier.notify(queryUuid);
                this.analytics.track({
                    ...analyticsIdentity,
                    event: 'query.completed',
                    properties: {
                        inheritedFromProjectUuid,
                        ...queryUsageProperties(queryTags, queryUsage),
                        ...this.getQueryConnectionAnalyticsProperties({
                            warehouseConnectionUuid,
                            warehouseType: connectionWarehouseType,
                            connectionRoute,
                        }),
                        connectionWarehouseType,
                        queryId: queryUuid,
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        isPreviewProject,
                        status: 'success',
                        context: queryTags.query_context,
                        onboardingFlow: 'new',
                        exploreName: queryTags.explore_name ?? null,
                        chartId: queryTags.chart_uuid ?? null,
                        dashboardId: queryTags.dashboard_uuid ?? null,
                        cacheHit: false,
                        executionSource,
                        warehouseType: completedClient.credentials.type,
                        warehouseExecutionTimeMs: Math.round(durationMs),
                        warehousePhaseTimings,
                        totalRowCount: pivotDetails?.totalRows ?? totalRows,
                        columnsCount:
                            pivotDetails?.totalColumnCount ??
                            Object.keys(fieldsMap).length,
                        ...(isRegisteredUser
                            ? undefined
                            : { externalId: userUuid }),
                    },
                });

                const dbUpdateMs = Date.now() - dbUpdateStart;

                const totalMs = Date.now() - t0;
                const s3UploadCloseMs = stream
                    ? Math.round(
                          totalMs -
                              queryExecMs -
                              s3StreamCreatedMs -
                              dbUpdateMs,
                      )
                    : 0;
                const streamMetrics = stream?.getStreamMetrics?.();
                const streamMetricsStr = streamMetrics
                    ? ` stream_bytes=${streamMetrics.totalBytesWritten} stream_rows=${streamMetrics.totalRowsWritten} write_calls=${streamMetrics.writeCalls}`
                    : '';
                const phasesStr = Object.keys(warehousePhaseTimings).length
                    ? ` phases=[${Object.entries(warehousePhaseTimings)
                          .map(([phase, ms]) => `${phase}=${Math.round(ms)}ms`)
                          .join(' ')}]`
                    : '';
                this.logger.info(
                    `Query ${queryUuid} completed: source=${executionSource} s3_stream_create=${s3StreamCreatedMs}ms query_exec=${queryExecMs}ms s3_upload_close=${s3UploadCloseMs}ms db_update=${dbUpdateMs}ms total=${totalMs}ms rows=${pivotDetails?.totalRows ?? totalRows}${streamMetricsStr}${phasesStr}`,
                );

                // Track successful query in Prometheus
                this.prometheusMetrics?.trackQueryStateTransition(
                    QueryHistoryStatus.EXECUTING,
                    QueryHistoryStatus.READY,
                    queryTags.query_context || 'unknown',
                );
                this.trackQueryTerminalStatus(
                    QueryHistoryStatus.READY,
                    queryCreatedAt,
                    queryTags.query_context || 'unknown',
                );
            };
            let queryResults: Awaited<ReturnType<typeof runWarehouseQuery>>;
            try {
                queryResults = await runWarehouseQuery(warehouseClient);
            } catch (e) {
                if (e instanceof AnalyticsQueryCancelledError) {
                    return { kind: 'cancelled' };
                }
                const canRetry =
                    !hasWrittenRows &&
                    projectCredentials !== null &&
                    (await this.repairPreviewSignInAfterQueryError({
                        error: e,
                        projectUuid,
                        isPreviewProject,
                        rejectedCredentials: projectCredentials,
                    }));
                if (!canRetry) throw e;
                this.logger.info(
                    `Retrying query ${queryUuid} with the repaired preview credentials`,
                );
                return {
                    kind: 'retry',
                    execute: async (retryClient) => {
                        await completeQuery(
                            await runWarehouseQuery(retryClient),
                            retryClient,
                        );
                    },
                };
            }
            await completeQuery(queryResults, warehouseClient);
            return { kind: 'complete' };
        };

        try {
            if (warehouseClientOverride) {
                if (!resultProducerOverride)
                    throw new UnexpectedServerError(
                        'Missing result producer for warehouse override',
                    );
                await this.queryHistoryModel.recordResultProducer(
                    queryUuid,
                    projectUuid,
                    userUuid,
                    resultProducerOverride,
                );
                warehouseCredentialsType =
                    warehouseCredentialsTypeOverride ??
                    warehouseClientOverride.client.credentials.type;
                await executeWithWarehouseClient(
                    warehouseClientOverride.client,
                    () => this.isQueryCancelled(queryUuid),
                );
            } else {
                const attempt = await withWarehouseAttempt(
                    executeWithWarehouseClient,
                );
                if (attempt.kind === 'retry') {
                    await withWarehouseAttempt(async (warehouseClient) => {
                        await attempt.execute(warehouseClient);
                        return { kind: 'complete' };
                    });
                }
            }
        } catch (e) {
            if (warehouseQueryCompletedBeforeCleanup) {
                await this.queryHistoryModel.updateStatusToError(
                    queryUuid,
                    projectUuid,
                    sanitizeDuckdbError(personaliseSharedSignInError(e, null)),
                    queryHistoryAccount,
                );
                throw e;
            }
            this.logger.error(
                `Query ${queryUuid} execution error: ${sanitizeDuckdbError(e)}`,
                {
                    queryUuid,
                    projectUuid,
                    organizationUuid,
                    userUuid: isRegisteredUser ? userUuid : undefined,
                    isEmbed: !isRegisteredUser,
                    warehouseType: warehouseCredentialsType,
                    errorName: e instanceof Error ? e.name : undefined,
                    errorCode: (e as { code?: string })?.code,
                    warehouseTimeout:
                        e instanceof WarehouseQueryTimeoutError
                            ? e.data
                            : undefined,
                    // Keep user attribute tags out of Analytics error logs.
                    ...(e instanceof AnalyticsQueryError
                        ? {
                              storageStatus: e.storageStatus ?? undefined,
                              query_context: queryTags.query_context,
                              chart_uuid: queryTags.chart_uuid,
                              dashboard_uuid: queryTags.dashboard_uuid,
                          }
                        : queryTags),
                },
            );

            // Pre-aggregate attempts rethrow so the caller can fall back to the
            // warehouse; keep the query history row non-terminal so polling
            // clients receive the retry result.
            if (
                (warehouseClientOverride || rethrowOnError) &&
                !(e instanceof AiAccessRefusedError)
            ) {
                throw e;
            }

            if (!(e instanceof AiAccessRefusedError)) {
                captureAiAgentQueryError({
                    error: e,
                    queryTags,
                    querySource: 'warehouse',
                });
            }
            await this.markAsyncQueryErrored({
                inheritedFromProjectUuid:
                    inheritedFromProjectUuid ??
                    (e instanceof AiAccessRefusedError
                        ? e.inheritedFromProjectUuid
                        : null),
                queryUuid,
                projectUuid,
                organizationUuid,
                userUuid,
                isRegisteredUser,
                isPreviewProject,
                queryTags,
                queryCreatedAt,
                queryUsage,
                errorMessage: sanitizeDuckdbError(
                    inheritedFromProjectUuid !== null &&
                        !(e instanceof AiAccessRefusedError) &&
                        isAiServiceAccountPermissionError(
                            warehouseCredentialsType ?? null,
                            e,
                        )
                        ? `This preview uses the parent's shared agent account, which can't read this preview's data. Ask an admin to grant it access. ${getErrorMessage(e)}`
                        : personaliseSharedSignInError(e, null),
                ),
                executionSource,
                warehouseType: warehouseCredentialsType ?? null,
                warehouseConnectionUuid,
                connectionRoute,
                connectionWarehouseType,
            });
        }

        try {
            // await for the cleanup functions so that the error is thrown if they fail
            await stream?.close();
        } catch (e) {
            await this.queryHistoryModel.updateStatusToError(
                queryUuid,
                projectUuid,
                getErrorMessage(personaliseSharedSignInError(e, null)),
                queryHistoryAccount,
            );

            // Throw the error again so that it can be added to the span
            throw e;
        }
    }

    /**
     * Resolves both the honest `resolvedTimezone` (always a valid TZ string,
     * used for SQL compilation + cache keys) and the flag-gated
     * `displayTimezone` (null when timezone-aware DATE_TRUNC is off — this is
     * what reaches API responses and the row formatter).
     */
    private async resolveTimezoneContext({
        projectUuid,
        organizationUuid,
        userUuid,
        userTimezone,
        sessionTimezone,
        metricQuery,
        preloadedProjectTimezone,
    }: {
        projectUuid: string | null;
        organizationUuid: string;
        userUuid: string;
        userTimezone: string | null;
        sessionTimezone: string | null;
        metricQuery: MetricQuery;
        preloadedProjectTimezone?: string;
    }): Promise<{
        resolvedTimezone: string;
        displayTimezone: string | null;
        enabled: boolean;
    }> {
        const projectTimezone =
            preloadedProjectTimezone ??
            (projectUuid
                ? await this.getQueryTimezoneForProject(projectUuid)
                : 'UTC');
        const resolvedTimezone = resolveQueryTimezone({
            sessionTimezone,
            metricQuery,
            projectTimezone,
            userTimezone,
        });
        const enabled = await this.isTimezoneSupportEnabled({
            userUuid,
            organizationUuid,
        });
        return {
            resolvedTimezone,
            displayTimezone: enabled ? resolvedTimezone : null,
            enabled,
        };
    }

    private async buildWarehouseQueryArgs(
        queryUuid: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<RunAsyncWarehouseQueryArgs> {
        const query = await this.getQueryHistoryFromHistory(queryUuid);
        const actor = AsyncQueryService.getQueryHistoryActor(query);
        const queryTags =
            queryTagsOverride ?? AsyncQueryService.buildQueryTags(query);
        const warehouseCredentialsOverrides =
            await this.deriveWarehouseCredentialsOverrides(query);
        const displayTimezone = query.metricQuery.timezone ?? null;
        const isPreviewProject = await this.isExcludedFromUsage(
            query.projectUuid,
        );

        return {
            projectUuid: query.projectUuid ?? '',
            userUuid: actor.userUuid,
            organizationUuid: query.organizationUuid,
            isPreviewProject,
            queryUuid: query.queryUuid,
            authMethod: query.createdByActorType,
            agentIdentity: query.agentIdentity ?? null,
            isRegisteredUser: actor.isRegisteredUser,
            isServiceAccount: actor.isServiceAccount,
            queryTags,
            fieldsMap: query.fields,
            usedParameters: query.usedParameters,
            cacheKey: query.cacheKey,
            warehouseCredentialsOverrides,
            pivotConfiguration: query.pivotConfiguration ?? undefined,
            originalColumns: query.originalColumns ?? undefined,
            queryCreatedAt: query.createdAt,
            queryUsage: query.requestParameters.queryUsage,
            resultEntitlementFingerprint:
                query.requestParameters.resultEntitlementFingerprint ?? null,
            query: query.compiledSql,
            displayTimezone,
            analyticsActivityWindow:
                query.requestParameters.analyticsActivityWindow,
        };
    }

    // Preview and sample-data queries are both kept out of the usage event
    // stream. Every path that reports usage has to agree, or the numbers are
    // silently inconsistent rather than uniformly excluded.
    private async isExcludedFromUsage(
        projectUuid: string | null,
    ): Promise<boolean> {
        if (!projectUuid) return false;
        const summary = await this.projectModel.getSummary(projectUuid);
        return (
            summary.type === ProjectType.PREVIEW ||
            summary.provisioningSource === 'playground'
        );
    }

    private async buildPreAggregateQueryArgs(
        queryUuid: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<RunAsyncPreAggregateQueryArgs> {
        const query = await this.getQueryHistoryFromHistory(queryUuid);

        if (!query.preAggregateCompiledSql) {
            throw new NotFoundError(
                `Pre-aggregate query not found in query_history for ${queryUuid}`,
            );
        }

        // The explore may have changed since queueing; reading it leaves out pre-aggregates it no longer supports
        if (query.projectUuid && query.metricQuery.exploreName) {
            const explore = await this.projectModel
                .getExploreFromCache(
                    query.projectUuid,
                    query.metricQuery.exploreName,
                )
                .catch((error) => {
                    if (error instanceof NotFoundError) return undefined;
                    throw error;
                });
            if (
                !explore ||
                isExploreError(explore) ||
                (explore.type !== ExploreType.PRE_AGGREGATE &&
                    !explore.preAggregates?.length)
            ) {
                throw new NotFoundError(
                    "This query used a pre-aggregate that's no longer available for this model. Run the query again.",
                );
            }
        }

        const actor = AsyncQueryService.getQueryHistoryActor(query);
        const queryTags =
            queryTagsOverride ?? AsyncQueryService.buildQueryTags(query);
        const warehouseCredentialsOverrides =
            await this.deriveWarehouseCredentialsOverrides(query);
        const displayTimezone = query.metricQuery.timezone ?? null;
        const isPreviewProject = await this.isExcludedFromUsage(
            query.projectUuid,
        );

        return {
            projectUuid: query.projectUuid ?? '',
            userUuid: actor.userUuid,
            organizationUuid: query.organizationUuid,
            isPreviewProject,
            queryUuid: query.queryUuid,
            isRegisteredUser: actor.isRegisteredUser,
            isServiceAccount: actor.isServiceAccount,
            queryTags,
            fieldsMap: query.fields,
            usedParameters: query.usedParameters,
            cacheKey: query.cacheKey,
            warehouseCredentialsOverrides,
            pivotConfiguration: query.pivotConfiguration ?? undefined,
            originalColumns: query.originalColumns ?? undefined,
            queryCreatedAt: query.createdAt,
            queryUsage: query.requestParameters.queryUsage,
            resultEntitlementFingerprint:
                query.requestParameters.resultEntitlementFingerprint ?? null,
            authMethod: query.createdByActorType,
            agentIdentity: query.agentIdentity,
            resultProducer: query.requestParameters.resultProducer,
            preAggregateQuery: query.preAggregateCompiledSql,
            // Default to duckdb for rows written before the column existed
            preAggregateExecution: query.preAggregateExecution ?? 'duckdb',
            warehouseQuery: query.compiledSql,
            displayTimezone,
        };
    }

    private async getQueryHistoryFromHistory(
        queryUuid: string,
    ): Promise<QueryHistory> {
        const query = await this.queryHistoryModel.getByQueryUuid(queryUuid);

        if (!query) {
            throw new NotFoundError(
                `Query history not found for query ${queryUuid}`,
            );
        }

        try {
            assertQueryConnectionBinding(query);
        } catch (error) {
            await this.queryHistoryModel.updateClaimedQueryToError(
                queryUuid,
                getErrorMessage(error),
            );
            throw error;
        }
        return query;
    }

    private trackQueryTerminalStatus(
        status: QueryHistoryStatus,
        queryCreatedAt: Date | null | undefined,
        context: string,
    ) {
        this.prometheusMetrics?.incrementQueryStatus(status, context);
        if (queryCreatedAt) {
            this.prometheusMetrics?.observeQueryTotalDuration(
                Date.now() - queryCreatedAt.getTime(),
                context,
            );
        }
    }

    private async expireQueuedQuery(
        queryHistory: QueryHistory,
        timeInQueueMs: number,
        workerLabel: string,
    ): Promise<void> {
        await this.queryHistoryModel.updateStatusToExpired(
            queryHistory.queryUuid,
            QUEUED_QUERY_EXPIRED_MESSAGE,
        );

        const queryContext = queryHistory.context || 'unknown';
        this.prometheusMetrics?.trackQueryStateTransition(
            QueryHistoryStatus.QUEUED,
            QueryHistoryStatus.EXPIRED,
            queryContext,
        );
        this.trackQueryTerminalStatus(
            QueryHistoryStatus.EXPIRED,
            queryHistory.createdAt,
            queryContext,
        );

        Sentry.withScope((scope) => {
            scope.setTag('lightdash.queryUuid', queryHistory.queryUuid);
            if (queryHistory.projectUuid) {
                scope.setTag('lightdash.projectUuid', queryHistory.projectUuid);
            }
            scope.setContext('query_queue', {
                organizationUuid: queryHistory.organizationUuid,
                projectUuid: queryHistory.projectUuid,
                status: queryHistory.status,
                queueTimeoutMs: this.lightdashConfig.natsWorker.queueTimeoutMs,
                timeInQueueMs,
            });
            Sentry.captureException(
                new ExpiredQueryError(QUEUED_QUERY_EXPIRED_MESSAGE, {
                    queryUuid: queryHistory.queryUuid,
                    organizationUuid: queryHistory.organizationUuid,
                    projectUuid: queryHistory.projectUuid,
                    timeInQueueMs,
                    queueTimeoutMs:
                        this.lightdashConfig.natsWorker.queueTimeoutMs,
                }),
            );
        });

        this.logger.warn(
            `Worker ${workerLabel} expired async query ${queryHistory.queryUuid} after ${timeInQueueMs}ms in queue`,
            {
                organizationUuid: queryHistory.organizationUuid,
                projectUuid: queryHistory.projectUuid,
                queueTimeoutMs: this.lightdashConfig.natsWorker.queueTimeoutMs,
            },
        );
    }

    private static getQueryHistoryActor(
        query: QueryHistory,
    ): QueryHistoryActor {
        switch (query.createdByActorType) {
            case 'jwt':
                if (!query.createdByAccount) {
                    throw new NotFoundError(
                        `JWT actor identity not found in query_history for ${query.queryUuid}`,
                    );
                }

                return {
                    userUuid: query.createdByAccount,
                    isRegisteredUser: false,
                    isServiceAccount: false,
                };
            case 'service-account':
                if (!query.createdByUserUuid) {
                    throw new NotFoundError(
                        `Registered actor identity not found in query_history for ${query.queryUuid}`,
                    );
                }

                return {
                    userUuid: query.createdByUserUuid,
                    isRegisteredUser: true,
                    isServiceAccount: true,
                };
            case 'session':
            case 'pat':
            case 'oauth':
                if (!query.createdByUserUuid) {
                    throw new NotFoundError(
                        `Registered actor identity not found in query_history for ${query.queryUuid}`,
                    );
                }

                return {
                    userUuid: query.createdByUserUuid,
                    isRegisteredUser: true,
                    isServiceAccount: false,
                };
            case null:
                throw new NotFoundError(
                    `Actor type not found in query_history for ${query.queryUuid}`,
                );
            default:
                return assertUnreachable(
                    query.createdByActorType,
                    'Unknown query actor type',
                );
        }
    }

    /**
     * Reads scheduler/job context from the request-scoped ExecutionContext
     * (populated by SchedulerTask handlers when a scheduled job is running)
     * so warehouse queries can be tagged back to the originating sync/delivery.
     * Returns an empty object outside scheduler execution.
     */
    private static getSchedulerQueryTags(): Partial<RunQueryTags> {
        const ctx = getSchedulerContext();
        if (!ctx) return {};
        const tags: Partial<RunQueryTags> = {};
        if (ctx.scheduler_uuid) tags.scheduler_uuid = ctx.scheduler_uuid;
        if (ctx.scheduler_name) tags.scheduler_name = ctx.scheduler_name;
        if (ctx.saved_sql_uuid) tags.saved_sql_uuid = ctx.saved_sql_uuid;
        if (ctx.job_id) tags.job_id = ctx.job_id;
        return tags;
    }

    /**
     * Reads the originating data app from the request-scoped ExecutionContext
     * (populated by requestExecutionContextMiddleware from the app attribution
     * header) so warehouse queries can be tagged back to the app. Mirrors
     * getSchedulerQueryTags — provenance is carried ambiently, not via query
     * args. Returns an empty object outside an app-originated request. The id
     * is self-reported and not authoritative; tracking only.
     */
    private static getAppQueryTags(): Partial<RunQueryTags> {
        const { app_uuid: appUuid } = getAppContext();
        return appUuid ? { app_uuid: appUuid } : {};
    }

    private static addUserAttributeQueryTags(
        queryTags: RunQueryTags,
        userAccessControls: UserAccessControls | undefined,
    ): RunQueryTags {
        if (!userAccessControls) {
            return queryTags;
        }
        return {
            ...queryTags,
            ...getUserAttributeQueryTags(userAccessControls.userAttributes),
        };
    }

    private static buildQueryTags(query: QueryHistory): RunQueryTags {
        let actorTags: Record<string, string>;
        if (query.createdByActorType === 'jwt') {
            if (!query.createdByAccount) {
                throw new NotFoundError(
                    `JWT actor identity not found in query_history for ${query.queryUuid}`,
                );
            }

            actorTags = {
                embed: 'true',
                external_id: query.createdByAccount,
            };
        } else if (query.createdByUserUuid) {
            actorTags = { user_uuid: query.createdByUserUuid };
        } else {
            throw new NotFoundError(
                `Registered actor identity not found in query_history for ${query.queryUuid}`,
            );
        }

        const params = query.requestParameters;
        // SQL chart runs identify the chart as savedSqlUuid; slug-only runs
        // can't be attributed without a lookup and resolve to undefined.
        let chartUuid: string | undefined;
        if (params && 'chartUuid' in params) {
            chartUuid = params.chartUuid;
        } else if (params && 'savedSqlUuid' in params) {
            chartUuid = params.savedSqlUuid;
        }
        const dashboardUuid =
            params && 'dashboardUuid' in params
                ? params.dashboardUuid
                : undefined;

        return {
            ...actorTags,
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: query.organizationUuid,
            project_uuid: query.projectUuid ?? undefined,
            explore_name: query.metricQuery.exploreName,
            query_context: query.context,
            ...(chartUuid ? { chart_uuid: chartUuid } : {}),
            ...(dashboardUuid ? { dashboard_uuid: dashboardUuid } : {}),
        };
    }

    private async deriveWarehouseCredentialsOverrides(
        query: QueryHistory,
    ): Promise<
        | { snowflakeVirtualWarehouse?: string; databricksCompute?: string }
        | undefined
    > {
        const kind = getQueryResultNodeKind(query.requestParameters);
        switch (kind) {
            case 'derived':
            case 'sql':
            case 'api':
                return undefined;
            case 'semantic':
                break;
            default:
                return assertUnreachable(kind, 'Unknown result node kind');
        }
        const { exploreName } = query.metricQuery;
        if (!exploreName || !query.projectUuid) {
            return undefined;
        }

        try {
            const explore = await this.projectModel.getExploreFromCache(
                query.projectUuid,
                exploreName,
            );

            if (isExploreError(explore)) {
                return undefined;
            }

            if (!explore.warehouse && !explore.databricksCompute) {
                return undefined;
            }

            return {
                snowflakeVirtualWarehouse: explore.warehouse,
                databricksCompute: explore.databricksCompute,
            };
        } catch (error) {
            if (isConnectionProducedQuery(query)) throw error;
            this.logger.warn(
                `Could not derive warehouse credentials overrides for explore "${exploreName}" in project "${query.projectUuid}"`,
            );
            return undefined;
        }
    }

    private async getMetricQueryFields({
        metricQuery,
        dateZoom,
        explore,
        warehouseSqlBuilder,
        projectUuid,
        preloadedProjectParameters,
    }: Pick<
        ExecuteAsyncMetricQueryArgs,
        'metricQuery' | 'dateZoom' | 'projectUuid'
    > & {
        warehouseSqlBuilder: WarehouseSqlBuilder;
        explore: Explore;
        pivotConfiguration?: PivotConfiguration;
        preloadedProjectParameters?: DbProjectParameter[];
    }) {
        const availableParameterDefinitions = await this.getAvailableParameters(
            projectUuid,
            explore,
            preloadedProjectParameters,
        );
        const availableParameters = Object.keys(availableParameterDefinitions);

        const { explore: exploreWithOverride, dateZoomApplied } =
            updateExploreWithDateZoom(
                explore,
                metricQuery,
                warehouseSqlBuilder,
                availableParameters,
                dateZoom,
            );

        const compiledMetricQuery = compileMetricQuery({
            explore: exploreWithOverride,
            metricQuery,
            warehouseSqlBuilder,
            availableParameters,
        });

        const fields = getFieldsFromMetricQuery(
            compiledMetricQuery,
            exploreWithOverride,
        );

        return { fields, dateZoomApplied };
    }

    private async prepareMetricQueryAsyncQueryArgs({
        account,
        metricQuery,
        dateZoom,
        explore,
        warehouseSqlBuilder,
        parameters,
        projectUuid,
        pivotConfiguration,
        totalConfiguration,
        pivotDimensions,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        materializationRole,
        skipModelRequiredFilters,
        columnTimezone,
        dataTimezone,
        convertTimestampsToUtc,
        sessionTimezone,
        applyDateZoomToFilters,
        underlyingDataMetricId,
        context,
        preloadedUserAccessControls,
        preloadedProjectParameters,
        preloadedProjectTimezone,
    }: Pick<
        ExecuteAsyncMetricQueryArgs,
        | 'account'
        | 'metricQuery'
        | 'dateZoom'
        | 'parameters'
        | 'projectUuid'
        | 'userAttributeOverrides'
        | 'intrinsicUserAttributeOverrides'
        | 'materializationRole'
        | 'totalConfiguration'
    > & {
        warehouseSqlBuilder: WarehouseSqlBuilder;
        explore: Explore;
        pivotConfiguration?: PivotConfiguration;
        /**
         * Chart's pivotConfig.columns, for chart types that build no
         * pivotConfiguration (big number, map, sankey) but still need row_total()
         * to resolve — see BuildQueryProps.pivotDimensions. Defaults to the
         * metricQuery's own pivotDimensions (the explorer path).
         */
        pivotDimensions?: string[];
        columnTimezone?: string;
        dataTimezone?: string;
        convertTimestampsToUtc?: boolean;
        sessionTimezone?: string | null;
        /**
         * Opt-in: rewrite WHERE filter LHS to use the zoom-grain dimension
         * for the filter that targets the zoom-rewritten field. Only the
         * underlying-data path sets this (PROD-880).
         */
        applyDateZoomToFilters?: boolean;
        underlyingDataMetricId?: string;
        skipModelRequiredFilters?: boolean;
        preloadedUserAccessControls?: UserAccessControls;
        preloadedProjectParameters?: DbProjectParameter[];
        preloadedProjectTimezone?: string;
        context?: QueryExecutionContext;
    }): Promise<QueryComposer> {
        assertIsAccountWithOrg(account);

        const resolvedUserAccessControls =
            materializationRole ??
            preloadedUserAccessControls ??
            (await this.getUserAttributes({ account }));
        const { userAttributes, intrinsicUserAttributes } =
            materializationRole === undefined
                ? applyUserAccessControlOverrides(resolvedUserAccessControls, {
                      userAttributeOverrides,
                      intrinsicUserAttributeOverrides,
                  })
                : resolvedUserAccessControls;

        if (materializationRole === undefined) {
            auditMetricQueryAttributeAccess({
                account,
                projectUuid,
                explore,
                metricQuery,
            });
        }

        const availableParameterDefinitions = await this.getAvailableParameters(
            projectUuid,
            explore,
            preloadedProjectParameters,
        );

        const {
            resolvedTimezone,
            displayTimezone,
            enabled: useTimezoneAwareDateTrunc,
        } = await this.resolveTimezoneContext({
            projectUuid,
            organizationUuid: account.organization.organizationUuid,
            userUuid: account.user.id,
            // Pre-aggregate materializations build shared tables queried by
            // every viewer — they must compile against the project timezone,
            // not the triggering user's profile preference.
            userTimezone:
                materializationRole !== undefined
                    ? null
                    : getAccountUserTimezone(account),
            sessionTimezone: sessionTimezone ?? null,
            metricQuery,
            preloadedProjectTimezone,
        });

        return new QueryComposer(
            { metricQuery, pivotConfiguration, totalConfiguration },
            {
                explore,
                warehouseSqlBuilder,
                intrinsicUserAttributes,
                userAttributes,
                timezone: resolvedTimezone,
                availableParameterDefinitions,
                // ! TODO: Should validate the parameters to make sure they are valid from the options
                parameters,
                dateZoom,
                pivotDimensions: pivotDimensions ?? metricQuery.pivotDimensions,
                skipModelRequiredFilters,
                useTimezoneAwareDateTrunc,
                columnTimezone,
                dataTimezone,
                convertTimestampsToUtc,
                applyDateZoomToFilters,
                underlyingDataMetricId,
                displayTimezone,
                queryExecutionContext: context,
            },
        );
    }

    private async assertOrganizationNotBlocked(
        account: Account,
    ): Promise<void> {
        const access =
            await this.organizationAccessService.getOrganizationAccess(account);
        if (access.status === OrganizationAccessStatus.TRIAL_EXPIRED) {
            throw new TrialExpiredError();
        }
    }

    private scheduleUnclaimedChartQueryRetry(payload: AsyncQueryJobPayload) {
        const { queryUuid } = payload;
        const { queueTimeoutMs } = this.lightdashConfig.natsWorker;
        if (queueTimeoutMs <= SCHEDULED_CHART_DISPATCH_RETRY_MS) return;

        setTimeout(() => {
            void this.queryHistoryModel
                .getByQueryUuid(queryUuid)
                .then(async (query) => {
                    if (
                        query?.status !== QueryHistoryStatus.QUEUED ||
                        Date.now() - query.createdAt.getTime() >= queueTimeoutMs
                    ) {
                        return;
                    }

                    // Reuse the query UUID so the worker's atomic claim protects against duplicate execution.
                    const { jobId } =
                        await this.natsClient.enqueueWarehouseQuery(payload);
                    this.logger.info(
                        `Re-enqueued unclaimed scheduled chart query ${queryUuid} on NATS with job ${jobId}`,
                    );
                })
                .catch((error) => {
                    this.logger.warn(
                        `Failed to re-enqueue unclaimed scheduled chart query ${queryUuid}`,
                        { error },
                    );
                });
        }, SCHEDULED_CHART_DISPATCH_RETRY_MS).unref();
    }

    private async executePreparedAsyncQuery(
        args: PreparedAsyncQueryArgs,
        requestParameters: ExecuteAsyncQueryRequestParams,
        organizationUuid: string,
    ): Promise<ExecuteAsyncQueryReturn> {
        await this.assertOrganizationNotBlocked(args.account);
        if (args.queryComposer.getExplore().type === ExploreType.API_SOURCE) {
            return this.executePreparedLiveQuery(
                args,
                requestParameters,
                organizationUuid,
            );
        }
        return wrapSentryTransaction(
            'ProjectService.executeAsyncQuery',
            {},
            async (span) => {
                const {
                    account,
                    projectUuid,
                    context,
                    queryTags,
                    chart,
                    isPreviewProject,
                    queryComposer,
                    originalColumns,
                    routingTarget,
                    preAggregationRoute,
                    warehouseCredentials,
                    aiPrincipalUuid,
                    warehouseConnectionUuid,
                    connectionRoute,
                } = args;

                try {
                    assertIsAccountWithOrg(account);

                    const explore = queryComposer.getExplore();
                    const metricQuery = queryComposer.getMetricQuery();
                    const fieldsMap = queryComposer.getFields();
                    const pivotConfiguration =
                        queryComposer.getPivotConfiguration();
                    const missingParameterReferences =
                        queryComposer.getMissingParameterReferences();
                    const dateZoom = queryComposer.getDateZoom();
                    const timezone = queryComposer.getTimezone();
                    const displayTimezone = queryComposer.getDisplayTimezone();

                    const warehouseCredentialsType = warehouseCredentials.type;
                    const analyticsActivityWindow =
                        warehouseCredentials.type === WarehouseTypes.DUCKDB &&
                        warehouseCredentials.connectionType ===
                            DuckdbConnectionType.ANALYTICS &&
                        !dateZoom
                            ? getAnalyticsActivityWindow(metricQuery, timezone)
                            : undefined;
                    const warehouseCredentialsOverrides: RunAsyncWarehouseQueryArgs['warehouseCredentialsOverrides'] =
                        {
                            snowflakeVirtualWarehouse: explore.warehouse,
                            databricksCompute: explore.databricksCompute,
                        };

                    span.setAttribute('lightdash.projectUuid', projectUuid);
                    span.setAttribute(
                        'warehouse.type',
                        warehouseCredentialsType,
                    );
                    span.setAttribute('lightdash.context', context);
                    span.setAttribute('lightdash.exploreName', explore.name);
                    span.setAttribute(
                        'lightdash.preAggregate.hasRoute',
                        !!preAggregationRoute,
                    );
                    if (preAggregationRoute) {
                        span.setAttribute(
                            'lightdash.preAggregate.mode',
                            preAggregationRoute.mode,
                        );
                        span.setAttribute(
                            'lightdash.preAggregate.name',
                            preAggregationRoute.preAggregateName,
                        );
                        span.setAttribute(
                            'lightdash.preAggregate.sourceExplore',
                            preAggregationRoute.sourceExploreName,
                        );
                    }

                    const query = queryComposer.getSql({
                        columnLimit:
                            this.lightdashConfig.pivotTable.maxColumnLimit,
                    });
                    span.setAttribute('generatedSql', query);

                    await this.trackFirstQuery(account);

                    // Mirrors runAsyncWarehouseQuery's resolvedDataTimezone:
                    // the session (data) timezone changes results without
                    // changing the SQL text, so it is part of the cache key.
                    const isTimezoneSupportEnabled =
                        await this.isTimezoneSupportEnabled({
                            userUuid: account.user.id,
                            organizationUuid:
                                account.organization.organizationUuid,
                        });
                    const resolvedDataTimezone = isTimezoneSupportEnabled
                        ? warehouseCredentials.dataTimezone
                        : undefined;
                    // Generate cache key from project and query identifiers
                    // Include user UUID to prevent cache sharing between users when user-specific credentials are in use
                    // Use the resolved timezone (not metricQuery.timezone) because the
                    // resolved value includes project and config fallbacks. Two queries with
                    // the same SQL but different resolved timezones produce different results
                    // (e.g., timezone-aware DATE_TRUNC, filter boundaries) and must not share a cache entry.
                    const identityEnabled =
                        args.identityEnabled ??
                        (await this.isResultIdentityEnabled(account));
                    const agentIdentity = identityEnabled
                        ? buildQueryAgentIdentity(
                              account,
                              context,
                              args.querySurface ?? null,
                          )
                        : (args.agentIdentity ?? null);
                    const externalSourceReference =
                        explore.type === ExploreType.EXTERNAL_SOURCE
                            ? await this.resolveExternalSourceReference(
                                  projectUuid,
                                  explore,
                                  identityEnabled ? account.user.id : null,
                              )
                            : undefined;

                    const semanticResult =
                        getQueryResultNodeKind(requestParameters) ===
                        'semantic';
                    const resultEffectiveParameters =
                        identityEnabled && semanticResult
                            ? (queryComposer.getParameters() ?? {})
                            : undefined;
                    const executionSnapshot =
                        this.unfilteredExploreSnapshots.get(explore);
                    let executionScope:
                        | ResultEntitlementScope
                        | null
                        | undefined;
                    const resolveSnapshotScope = (snapshot: Explore) =>
                        resolveResultEntitlementScope({
                            exploreName: explore.name,
                            initialExplores: [snapshot],
                            executionExplores: [explore],
                            getExplore: (name) =>
                                this.projectModel.getExploreFromCache(
                                    projectUuid,
                                    name,
                                ),
                            getProjectParameterDefinitions: async () =>
                                queryComposer.getAvailableParameterDefinitions() ??
                                {},
                            parameterValues: resultEffectiveParameters ?? {},
                        });
                    if (identityEnabled && semanticResult) {
                        executionScope = executionSnapshot
                            ? await resolveSnapshotScope(executionSnapshot)
                            : null;
                    }
                    // With identity off the scope only feeds the fingerprint;
                    // without a snapshot the fingerprint resolves its own
                    const fingerprintScope =
                        !identityEnabled && semanticResult && executionSnapshot
                            ? await resolveSnapshotScope(executionSnapshot)
                            : executionScope;
                    const executionExplore =
                        executionScope === undefined
                            ? undefined
                            : async (name: string) => {
                                  const snapshot =
                                      executionScope?.explores.find(
                                          (source) => source.name === name,
                                      );
                                  if (!snapshot)
                                      throw new Error(
                                          'Cannot resolve execution entitlement snapshot',
                                      );
                                  return snapshot;
                              };
                    const executionRequestParameters =
                        resultEffectiveParameters === undefined
                            ? requestParameters
                            : {
                                  ...requestParameters,
                                  parameters: resultEffectiveParameters,
                              };
                    // Stamped with identity off too, so a later reuse of the
                    // result can be compared with the reader's current access
                    const entitlementFingerprint =
                        await this.getCurrentResultEntitlementFingerprint({
                            projectUuid,
                            parameters: getQueryResultRequestParameters(
                                executionRequestParameters,
                                {
                                    resultEffectiveParameters,
                                    resultSource: args.resultSource,
                                    composerChartSource:
                                        args.composerChartSource,
                                },
                            ),
                            controls:
                                queryComposer.getUserAccessControls() ??
                                (await this.getUserAttributes({ account })),
                            executionScope: fingerprintScope,
                            explore: queryComposer.getExplore(),
                            metricQuery: queryComposer.getMetricQuery(),
                        });
                    let requesterProducer: QueryResultProducer | null = null;
                    if (identityEnabled) {
                        const claim =
                            agentIdentity ??
                            buildQueryAgentIdentity(
                                account,
                                context,
                                args.querySurface ?? null,
                            );
                        if (
                            externalSourceReference &&
                            'tableUuid' in externalSourceReference
                        ) {
                            requesterProducer = {
                                version: 1,
                                warehouseConnectionUuid:
                                    warehouseConnectionUuid ?? null,
                                credentialOwner: { kind: 'no_warehouse_data' },
                                authMethod: account.authentication.type,
                                agentIdentity: claim,
                                entitlementFingerprint,
                            };
                        } else {
                            requesterProducer =
                                WarehouseClientFactory.getResultProducer(
                                    {
                                        warehouseCredentials,
                                        warehouseConnectionUuid,
                                        aiPlan: null,
                                    },
                                    account.user.id,
                                    claim,
                                    entitlementFingerprint,
                                    account.authentication.type,
                                );
                        }
                    }
                    const bypassResultsCache =
                        (identityEnabled &&
                            (agentIdentity != null ||
                                buildResultReader(
                                    account,
                                    context,
                                    args.querySurface ?? null,
                                ).kind === 'agent')) ||
                        aiPrincipalUuid !== null ||
                        (await this.isAiAccessCacheBypassEnabled(
                            account,
                            context,
                        ));
                    const sharedCacheKey = QueryHistoryModel.getCacheKey(
                        projectUuid,
                        {
                            sql: query,
                            timezone,
                            userUuid:
                                warehouseCredentials.userWarehouseCredentialsUuid
                                    ? account.user.id
                                    : null,
                            dataTimezone: resolvedDataTimezone,
                            externalSourceSalt:
                                externalSourceReference &&
                                'cacheKeySalt' in externalSourceReference
                                    ? externalSourceReference.cacheKeySalt
                                    : undefined,
                            warehouseConnectionUuid:
                                warehouseConnectionUuid ?? undefined,
                            aiPrincipalUuid: aiPrincipalUuid ?? undefined,
                            resultIdentity: requesterProducer
                                ? {
                                      organizationUuid,
                                      producer: requesterProducer,
                                  }
                                : null,
                        },
                    );

                    const cacheKey = bypassResultsCache
                        ? `${sharedCacheKey}.${randomUUID()}`
                        : sharedCacheKey;

                    const cacheCheckStart = Date.now();
                    const refreshRequested =
                        requestParameters.invalidateCache ??
                        args.invalidateCache ??
                        false;
                    const resultsCache = bypassResultsCache
                        ? cacheMiss(ResultsCacheMissReason.BYPASSED)
                        : await this.findResultsCache(
                              projectUuid,
                              cacheKey,
                              account,
                              refreshRequested,
                              ...((identityEnabled
                                  ? [
                                        requesterProducer,
                                        true,
                                        buildResultReader(
                                            account,
                                            context,
                                            args.querySurface ?? null,
                                        ),
                                    ]
                                  : []) as [
                                  QueryResultProducer | null | undefined,
                                  boolean | undefined,
                                  QueryResultReader | undefined,
                              ]),
                          );
                    const cacheCheckMs = Date.now() - cacheCheckStart;

                    const historyCreateStart = Date.now();
                    const queryCreatedAt = new Date();
                    const queryHistory: Parameters<
                        QueryHistoryModel['create']
                    >[1] = {
                        ...(agentIdentity ? { agentIdentity } : {}),
                        projectUuid,
                        organizationUuid,
                        context,
                        fields: fieldsMap,
                        compiledSql: query,
                        requestParameters: executionRequestParameters,
                        usedParameters: queryComposer.getUsedParameters(),
                        // Persist the gated display timezone (matches
                        // what the SQL was built with). Storing the
                        // ungated resolvedTimezone leaks a +TZ shift
                        // through formatTimestamp on flag-off orgs.
                        metricQuery: {
                            ...metricQuery,
                            timezone: displayTimezone ?? undefined,
                        },
                        cacheKey,
                        cacheOutcome: resultsCache.cacheHit
                            ? { missReason: null, refreshRequested: false }
                            : {
                                  missReason: resultsCache.missReason,
                                  refreshRequested,
                              },
                        pivotConfiguration: pivotConfiguration ?? null,
                        originalColumns: originalColumns ?? null,
                    };
                    const { queryUuid: queryHistoryUuid, queryUsage } =
                        await this.createQueryHistory(
                            account,
                            queryHistory,
                            warehouseConnectionUuid
                                ? { warehouseConnectionUuid }
                                : undefined,
                            this.lightdashConfig.usageEvents.enabled &&
                                !isPreviewProject
                                ? queryComposer.getSemanticUsage()
                                : undefined,
                            args.querySurface,
                            {
                                resultEffectiveParameters,
                                resultSource: args.resultSource,
                                composerChartSource: args.composerChartSource,
                                externalSourceReferences:
                                    externalSourceReference &&
                                    'tableUuid' in externalSourceReference
                                        ? [externalSourceReference.tableUuid]
                                        : undefined,
                                resultEntitlementFingerprint:
                                    entitlementFingerprint,
                                analyticsActivityWindow,
                                cacheSourceQueryUuid:
                                    resultsCache.cacheHit && identityEnabled
                                        ? resultsCache.queryUuid
                                        : undefined,
                            },
                            args.authority ?? REQUEST_AUTHORITY,
                        );
                    const historyCreateMs = Date.now() - historyCreateStart;
                    const connectionAnalytics =
                        this.getQueryConnectionAnalyticsProperties({
                            warehouseConnectionUuid,
                            warehouseType: warehouseCredentialsType,
                            connectionRoute,
                        });
                    this.prometheusMetrics?.trackQueryStateTransition(
                        'new',
                        QueryHistoryStatus.PENDING,
                        context,
                    );
                    const queryExecutedProperties = {
                        inheritedFromProjectUuid: args.inheritedFromProjectUuid,
                        ...connectionAnalytics,
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        context,
                        onboardingFlow: 'new' as const,
                        queryId: queryHistoryUuid,
                        warehouseType: warehouseCredentialsType,
                        resolvedQueryTimezone: displayTimezone,
                        dataTimezone: resolvedDataTimezone ?? null,
                        ...ProjectService.getMetricQueryExecutionProperties({
                            metricQuery,
                            queryTags,
                            dateZoom,
                            chartUuid: chart?.uuid,
                            explore,
                            parameters: requestParameters.parameters,
                        }),
                        cacheMetadata: {
                            cacheHit: resultsCache.cacheHit || false,
                            cacheUpdatedTime: resultsCache.updatedAt,
                            cacheExpiresAt: resultsCache.expiresAt,
                        },
                    };
                    const trackQueryExecuted = (
                        executionSource?:
                            | 'warehouse'
                            | 'pre_aggregate_duckdb'
                            | 'pre_aggregate_warehouse'
                            | 'external_source_duckdb',
                    ) =>
                        this.analytics.trackAccount(account, {
                            event: 'query.executed',
                            properties: {
                                ...queryExecutedProperties,
                                ...(executionSource
                                    ? { executionSource }
                                    : undefined),
                            },
                        });
                    // Terminal outcome for queries that never reach the
                    // background executor (cache hits and pre-execution
                    // errors). Warehouse completions emit their own
                    // query.completed in runAsyncWarehouseQuery.
                    const trackQueryCompleted = (outcome: {
                        status: 'success' | 'error';
                        errorMessage?: string;
                        cacheHit: boolean;
                        totalRowCount?: number | null;
                        columnsCount?: number | null;
                    }) =>
                        this.analytics.trackAccount(account, {
                            event: 'query.completed',
                            properties: {
                                inheritedFromProjectUuid:
                                    args.inheritedFromProjectUuid,
                                ...queryUsageProperties(queryTags, queryUsage),
                                ...connectionAnalytics,
                                connectionWarehouseType:
                                    connectionAnalytics.warehouseType,
                                queryId: queryHistoryUuid,
                                organizationId: organizationUuid,
                                projectId: projectUuid,
                                isPreviewProject,
                                status: outcome.status,
                                errorMessage: outcome.errorMessage ?? null,
                                context,
                                onboardingFlow: 'new',
                                exploreName: explore.name,
                                chartId: chart?.uuid ?? null,
                                dashboardId: queryTags.dashboard_uuid ?? null,
                                cacheHit: outcome.cacheHit,
                                executionSource: null,
                                warehouseType: warehouseCredentialsType,
                                warehouseExecutionTimeMs: outcome.cacheHit
                                    ? 0
                                    : null,
                                // Phases come from the executor, not this path.
                                warehousePhaseTimings: null,
                                totalRowCount: outcome.totalRowCount ?? null,
                                columnsCount: outcome.columnsCount ?? null,
                            },
                        });

                    // Track cache hit/miss
                    this.prometheusMetrics?.incrementQueryCacheHit(
                        resultsCache.cacheHit || false,
                        queryTags.query_context || 'unknown',
                        !!preAggregationRoute,
                    );

                    if (resultsCache.cacheHit) {
                        if (resultsCache.resultProducer)
                            await this.queryHistoryModel.recordResultProducer(
                                queryHistoryUuid,
                                projectUuid,
                                account.user.id,
                                resultsCache.resultProducer,
                            );
                        // Before results land, so the row is never a live hit
                        if (resultsCache.queryUuid) {
                            await this.queryHistoryModel.inheritCacheInvalidation(
                                queryHistoryUuid,
                                resultsCache.queryUuid,
                                projectUuid,
                            );
                        }
                        trackQueryExecuted();
                        if (this.lightdashConfig.natsWorker.enabled) {
                            await this.queryHistoryModel.updateStatusToExecuting(
                                queryHistoryUuid,
                            );
                        }
                        await this.queryHistoryModel.update(
                            queryHistoryUuid,
                            projectUuid,
                            {
                                status: QueryHistoryStatus.READY,
                                error: null,
                                total_row_count: resultsCache.totalRowCount,
                                columns: resultsCache.columns,
                                // Cached rows created before original columns were persisted at creation may hold null — don't clobber the value this row was created with
                                original_columns:
                                    resultsCache.originalColumns ??
                                    originalColumns ??
                                    null,
                                results_file_name: resultsCache.fileName,
                                // Cache hits stay in the source's generation
                                cache_generation: resultsCache.cacheGeneration,
                                results_created_at: resultsCache.createdAt,
                                results_updated_at: resultsCache.updatedAt,
                                results_expires_at: resultsCache.expiresAt,
                                pivot_values_columns:
                                    resultsCache.pivotValuesColumns,
                                pivot_total_column_count:
                                    resultsCache.pivotTotalColumnCount,
                                warehouse_execution_time_ms: 0, // When cache is hit, no query is executed
                            },
                            account,
                        );

                        trackQueryCompleted({
                            status: 'success',
                            cacheHit: true,
                            totalRowCount: resultsCache.totalRowCount,
                            columnsCount: resultsCache.columns
                                ? Object.keys(resultsCache.columns).length
                                : null,
                        });
                        // Track successful query in Prometheus
                        this.prometheusMetrics?.trackQueryStateTransition(
                            QueryHistoryStatus.PENDING,
                            QueryHistoryStatus.READY,
                            context,
                        );
                        this.trackQueryTerminalStatus(
                            QueryHistoryStatus.READY,
                            queryCreatedAt,
                            context,
                        );

                        return {
                            queryUuid: queryHistoryUuid,
                            cacheMetadata: {
                                cacheHit: resultsCache.cacheHit,
                                cacheUpdatedTime: resultsCache.updatedAt,
                                cacheExpiresAt: resultsCache.expiresAt,
                            },
                        } satisfies ExecuteAsyncQueryReturn;
                    }

                    if (missingParameterReferences.length > 0) {
                        trackQueryExecuted();
                        await this.queryHistoryModel.updateStatusToError(
                            queryHistoryUuid,
                            projectUuid,
                            `Missing parameters: ${missingParameterReferences.join(', ')}`,
                            account,
                        );
                        trackQueryCompleted({
                            status: 'error',
                            errorMessage: `Missing parameters: ${missingParameterReferences.join(', ')}`,
                            cacheHit: false,
                        });
                        this.prometheusMetrics?.trackQueryStateTransition(
                            QueryHistoryStatus.PENDING,
                            QueryHistoryStatus.ERROR,
                            context,
                        );
                        this.trackQueryTerminalStatus(
                            QueryHistoryStatus.ERROR,
                            queryCreatedAt,
                            context,
                        );

                        return {
                            queryUuid: queryHistoryUuid,
                            cacheMetadata: {
                                cacheHit: false,
                            },
                        } satisfies ExecuteAsyncQueryReturn;
                    }

                    const resolveStart = Date.now();
                    const executionPlan = externalSourceReference
                        ? await AsyncQueryService.resolveExternalSourceExecutionPlan(
                              query,
                              externalSourceReference,
                          )
                        : await this.resolveAsyncQueryExecutionPlan({
                              projectUuid,
                              warehouseQuery: query,
                              metricQuery,
                              timezone: timezone ?? 'UTC',
                              dateZoom,
                              parameters: queryComposer.getParameters(),
                              routingTarget: routingTarget ?? 'warehouse',
                              preAggregationRoute,
                              executionExplore,
                              fieldsMap,
                              pivotConfiguration,
                              pivotDimensions:
                                  queryComposer.getPivotDimensions(),
                              startOfWeek: warehouseCredentials.startOfWeek,
                              userAccessControls:
                                  queryComposer.getUserAccessControls(),
                              availableParameterDefinitions:
                                  queryComposer.getAvailableParameterDefinitions(),
                              queryUuid: queryHistoryUuid,
                              useTimezoneAwareDateTrunc:
                                  queryComposer.getUseTimezoneAwareDateTrunc(),
                              ...(requesterProducer
                                  ? { resultProducer: requesterProducer }
                                  : {}),
                          });
                    const resolveMs = Date.now() - resolveStart;

                    this.logger.info(
                        `Query ${queryHistoryUuid} orchestration: cache_check=${cacheCheckMs}ms history_create=${historyCreateMs}ms resolve_plan=${resolveMs}ms target=${executionPlan.target}`,
                    );

                    if (preAggregationRoute) {
                        span.setAttribute(
                            'lightdash.preAggregate.resolved',
                            executionPlan.preAggregateResolved === true,
                        );
                        if (
                            executionPlan.preAggregateResolveReason !==
                            undefined
                        ) {
                            span.setAttribute(
                                'lightdash.preAggregate.resolveReason',
                                executionPlan.preAggregateResolveReason,
                            );
                        }
                    }
                    if (executionPlan.target === 'pre_aggregate') {
                        span.setAttribute(
                            'lightdash.executionSource',
                            executionPlan.preAggregateExecution === 'duckdb'
                                ? 'pre_aggregate_duckdb'
                                : 'pre_aggregate_warehouse',
                        );
                    }

                    if (executionPlan.target === 'error') {
                        trackQueryExecuted();
                        await this.queryHistoryModel.updateStatusToError(
                            queryHistoryUuid,
                            projectUuid,
                            executionPlan.error,
                            account,
                        );
                        trackQueryCompleted({
                            status: 'error',
                            errorMessage: executionPlan.error,
                            cacheHit: false,
                        });
                        this.prometheusMetrics?.trackQueryStateTransition(
                            QueryHistoryStatus.PENDING,
                            QueryHistoryStatus.ERROR,
                            context,
                        );
                        this.trackQueryTerminalStatus(
                            QueryHistoryStatus.ERROR,
                            queryCreatedAt,
                            context,
                        );

                        return {
                            queryUuid: queryHistoryUuid,
                            cacheMetadata: {
                                cacheHit: false,
                            },
                        } satisfies ExecuteAsyncQueryReturn;
                    }

                    let executedSource: Parameters<
                        typeof trackQueryExecuted
                    >[0] = 'warehouse';
                    if (executionPlan.target === 'pre_aggregate') {
                        executedSource =
                            executionPlan.preAggregateExecution === 'duckdb'
                                ? 'pre_aggregate_duckdb'
                                : 'pre_aggregate_warehouse';
                    } else if (executionPlan.target === 'external_source') {
                        executedSource = 'external_source_duckdb';
                    }
                    trackQueryExecuted(executedSource);

                    const warehouseArgs: RunAsyncWarehouseQueryArgs = {
                        analyticsActivityWindow,
                        authMethod: account.authentication.type,
                        agentIdentity: agentIdentity ?? null,
                        resultEntitlementFingerprint: entitlementFingerprint,
                        userUuid: account.user.id,
                        organizationUuid,
                        isPreviewProject,
                        isRegisteredUser: account.isRegisteredUser(),
                        isServiceAccount: account.isServiceAccount(),
                        projectUuid,
                        query: executionPlan.warehouseQuery,
                        fieldsMap,
                        usedParameters: queryComposer.getUsedParameters(),
                        queryTags,
                        warehouseCredentialsOverrides,
                        queryUuid: queryHistoryUuid,
                        pivotConfiguration,
                        cacheKey,
                        originalColumns,
                        queryCreatedAt,
                        queryUsage,
                        displayTimezone,
                        warehouseConnectionUuid,
                        connectionRoute,
                        connectionWarehouseType: warehouseCredentialsType,
                    };

                    if (executionPlan.target === 'pre_aggregate') {
                        if (executionPlan.resultProducer)
                            await this.queryHistoryModel.recordResultProducer(
                                queryHistoryUuid,
                                projectUuid,
                                account.user.id,
                                executionPlan.resultProducer,
                            );
                        await this.queryHistoryModel.update(
                            queryHistoryUuid,
                            projectUuid,
                            {
                                pre_aggregate_compiled_sql:
                                    executionPlan.preAggregateQuery,
                                pre_aggregate_execution:
                                    executionPlan.preAggregateExecution,
                            },
                            account,
                        );
                    }

                    const runInMainLoop = () => {
                        this.logger.info(
                            `Executing query ${queryHistoryUuid} in the main loop`,
                        );
                        this.prometheusMetrics?.trackQueryStateTransition(
                            QueryHistoryStatus.PENDING,
                            QueryHistoryStatus.EXECUTING,
                            context,
                        );
                        this.prometheusMetrics?.observeQueueWaitDuration(
                            0,
                            context,
                        );

                        const { query: warehouseSql, ...sharedAsyncQueryArgs } =
                            warehouseArgs;
                        const getRunQueryPromise = () => {
                            switch (executionPlan.target) {
                                case 'pre_aggregate':
                                    return this.runAsyncPreAggregateQuery({
                                        ...sharedAsyncQueryArgs,
                                        resultProducer:
                                            executionPlan.resultProducer,
                                        preAggregateQuery:
                                            executionPlan.preAggregateQuery,
                                        warehouseQuery:
                                            executionPlan.warehouseQuery,
                                        preAggregateExecution:
                                            executionPlan.preAggregateExecution,
                                    });
                                case 'external_source':
                                    return this.runExternalSourceQuery(
                                        warehouseArgs,
                                        executionPlan,
                                    );
                                case 'materialization':
                                case 'warehouse':
                                    return this.runAsyncWarehouseQuery(
                                        warehouseArgs,
                                    );
                                default:
                                    return assertUnreachable(
                                        executionPlan,
                                        `Unknown execution target`,
                                    );
                            }
                        };
                        const runQueryPromise = getRunQueryPromise();

                        void runQueryPromise.catch((e) => {
                            this.logger.error(
                                `Async query ${queryHistoryUuid} failed: ${sanitizeDuckdbError(e)}`,
                            );
                        });
                    };

                    if (
                        this.lightdashConfig.natsWorker.enabled &&
                        executionPlan.target === 'external_source'
                    ) {
                        await this.enqueueOnDuckdbWorker({
                            queryUuid: queryHistoryUuid,
                            projectUuid,
                            account,
                            queryTags,
                            queryCreatedAt,
                            context,
                            enqueue: (payload) =>
                                this.natsClient.enqueueExternalSourceQuery(
                                    payload,
                                ),
                            runInProcess: runInMainLoop,
                        });
                    } else if (
                        this.lightdashConfig.natsWorker.enabled &&
                        executionPlan.target !== 'external_source'
                    ) {
                        this.logger.info(
                            `Enqueueing query ${queryHistoryUuid} on NATS JetStream (${executionPlan.target})`,
                        );

                        try {
                            const natsPayload = {
                                queryUuid: queryHistoryUuid,
                                queryTags,
                            };

                            const enqueueQuery = () => {
                                switch (executionPlan.target) {
                                    case 'pre_aggregate':
                                        return this.natsClient.enqueuePreAggregateQuery(
                                            natsPayload,
                                        );
                                    case 'materialization':
                                        return this.natsClient.enqueueMaterializationQuery(
                                            natsPayload,
                                        );
                                    case 'warehouse':
                                        return this.natsClient.enqueueWarehouseQuery(
                                            natsPayload,
                                        );
                                    default:
                                        return assertUnreachable(
                                            executionPlan,
                                            `Unknown execution target`,
                                        );
                                }
                            };
                            const { jobId } = await enqueueQuery();

                            this.logger.info(
                                `Enqueued query ${queryHistoryUuid} on NATS with job ${jobId}`,
                            );

                            const queued =
                                await this.queryHistoryModel.updateStatusToQueued(
                                    queryHistoryUuid,
                                );
                            if (
                                queued > 0 &&
                                executionPlan.target === 'warehouse' &&
                                warehouseCredentialsType ===
                                    WarehouseTypes.SNOWFLAKE &&
                                (context ===
                                    QueryExecutionContext.SCHEDULED_CHART ||
                                    context ===
                                        QueryExecutionContext.SCHEDULED_DELIVERY) &&
                                'chartUuid' in requestParameters &&
                                !('dashboardUuid' in requestParameters)
                            ) {
                                this.scheduleUnclaimedChartQueryRetry(
                                    natsPayload,
                                );
                            }
                            this.prometheusMetrics?.trackQueryStateTransition(
                                QueryHistoryStatus.PENDING,
                                QueryHistoryStatus.QUEUED,
                                context,
                            );
                        } catch (e) {
                            const errorMessage = getErrorMessage(e);
                            this.logger.error(
                                `Failed to enqueue async query ${queryHistoryUuid} on NATS`,
                                e,
                            );

                            await this.queryHistoryModel.updateStatusToError(
                                queryHistoryUuid,
                                projectUuid,
                                `Failed to enqueue ${executionPlan.target} query: ${errorMessage}`,
                                account,
                            );

                            this.prometheusMetrics?.trackQueryStateTransition(
                                QueryHistoryStatus.PENDING,
                                QueryHistoryStatus.ERROR,
                                context,
                            );
                            this.trackQueryTerminalStatus(
                                QueryHistoryStatus.ERROR,
                                queryCreatedAt,
                                context,
                            );

                            return {
                                queryUuid: queryHistoryUuid,
                                cacheMetadata: {
                                    cacheHit: false,
                                },
                            } satisfies ExecuteAsyncQueryReturn;
                        }
                    } else {
                        runInMainLoop();
                    }

                    return {
                        queryUuid: queryHistoryUuid,
                        cacheMetadata: {
                            cacheHit: false,
                        },
                    } satisfies ExecuteAsyncQueryReturn;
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

    private async executeAsyncQuery(
        args: ExecuteAsyncQueryArgs,
        requestParameters: ExecuteAsyncQueryRequestParams,
    ): Promise<ExecuteAsyncQueryReturn> {
        assertIsAccountWithOrg(args.account);

        const projectSummary = await this.projectModel.getSummary(
            args.projectUuid,
        );
        const organizationUuid =
            args.organizationUuid ?? projectSummary.organizationUuid;
        // Preview and sample-data queries are excluded from the usage event
        // stream while the query.completed product analytics event is retained.
        const isPreviewProject =
            projectSummary.type === ProjectType.PREVIEW ||
            projectSummary.provisioningSource === 'playground';

        const exploreName = args.queryComposer.getExplore().name;
        const auditedAbility = this.createAuditedAbility(args.account);
        const isForbidden =
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid: args.projectUuid,
                }),
            ) &&
            auditedAbility.cannot(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid: args.projectUuid,
                    exploreNames: [exploreName],
                    metadata: {
                        exploreName,
                    },
                }),
            );

        if (isForbidden) {
            throw new ForbiddenError();
        }

        return this.executePreparedAsyncQuery(
            { ...args, isPreviewProject },
            requestParameters,
            organizationUuid,
        );
    }

    // Callers MUST authorize the account for this query first.
    private async executeAsyncQueryWithoutPermissionCheck(
        args: ExecuteAsyncQueryArgs & { organizationUuid: string },
        requestParameters: ExecuteAsyncQueryRequestParams,
    ): Promise<ExecuteAsyncQueryReturn> {
        assertIsAccountWithOrg(args.account);
        const projectSummary = await this.projectModel.getSummary(
            args.projectUuid,
        );
        return this.executePreparedAsyncQuery(
            {
                ...args,
                isPreviewProject:
                    projectSummary.type === ProjectType.PREVIEW ||
                    projectSummary.provisioningSource === 'playground',
            },
            requestParameters,
            args.organizationUuid,
        );
    }

    // execute
    async executeAsyncDocumentChartQuery({
        account,
        projectUuid,
        reference,
    }: {
        account: RegisteredAccount;
        projectUuid: string;
        reference: DocumentQueryReference;
    }): Promise<
        ApiExecuteAsyncMetricQueryResults | ApiExecuteAsyncSqlQueryResults
    > {
        const content = await this.getDocumentService().getChart(
            account,
            projectUuid,
            reference,
        );
        if (content.source === 'sql') {
            return this.executeAsyncDocumentSqlChartQuery({
                account,
                projectUuid,
                reference,
                chart: content.chart,
            });
        }
        const documentQueryContext = DocumentQueryContext.fromChart({
            account,
            projectUuid,
            reference,
            content,
            sourceRowCap: this.lightdashConfig.query.maxLimit,
        });
        const { chart } = content;
        if (documentQueryContext.mergeQuery) {
            const outcome = await this.executeAsyncMergeQuery({
                account,
                projectUuid,
                context: QueryExecutionContext.CHART,
                mergeQuery: documentQueryContext.mergeQuery,
                parameters: chart.parameters,
                userAttributeOverrides: {},
                authority: { kind: 'document', context: documentQueryContext },
                mode: { type: 'interactive' },
                chart: {
                    chartConfig: getDocumentRuntimeChartConfig(
                        chart.chartConfig,
                    ),
                    pivotConfig: chart.pivotConfig,
                },
            });
            return AsyncQueryService.assertSavedMergeStarted(outcome);
        }
        return this.executeAsyncMetricQuery({
            account,
            projectUuid,
            context: QueryExecutionContext.CHART,
            metricQuery: documentQueryContext.metricQuery,
            parameters: chart.parameters,
            userAttributeOverrides: {},
            authority: { kind: 'document', context: documentQueryContext },
        });
    }

    /**
     * Runs a SQL chart stored in a Document. Viewing the Document authorizes
     * it, as viewing a saved SQL chart does: only the stored SQL runs, so no
     * SQL Runner access is needed.
     */
    private async executeAsyncDocumentSqlChartQuery({
        account,
        projectUuid,
        reference,
        chart,
    }: {
        account: RegisteredAccount;
        projectUuid: string;
        reference: DocumentQueryReference;
        chart: DocumentSqlChart;
    }): Promise<ApiExecuteAsyncSqlQueryResults> {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const context = QueryExecutionContext.CHART;
        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
            queryTags,
            metricQuery,
            queryComposer,
            originalColumns,
            parameterReferences,
            usedParameters,
        } = await this.prepareSqlChartAsyncQueryArgs({
            account,
            context,
            projectUuid,
            organizationUuid,
            sql: chart.sql,
            config: chart.config,
            limit: chart.limit,
            parameters: await this.combineParameters(projectUuid),
            requestedConnectionUuid: chart.warehouseConnectionUuid ?? null,
        });
        const { queryUuid, cacheMetadata } =
            await this.executeAsyncQueryWithoutPermissionCheck(
                {
                    account,
                    projectUuid,
                    organizationUuid,
                    queryTags,
                    context,
                    queryComposer,
                    originalColumns,
                    warehouseCredentials,
                    inheritedFromProjectUuid:
                        aiPlan?.identity === 'ai_service_account'
                            ? aiPlan.inheritedFromProjectUuid
                            : null,
                    aiPrincipalUuid:
                        aiPlan?.identity === 'connected_person'
                            ? aiPlan.identityUuid
                            : null,
                    warehouseConnectionUuid,
                    connectionRoute,
                },
                {
                    sql: chart.sql,
                    invalidateCache: false,
                    documentSource: reference,
                },
            );
        return {
            queryUuid,
            cacheMetadata,
            parameterReferences,
            usedParametersValues: usedParameters,
            resolvedTimezone: null,
        };
    }

    async executeAsyncMetricQuery(
        requestArgs: ExecuteAsyncMetricQueryArgs,
        reuseQueryUuid?: string,
    ): Promise<ApiExecuteAsyncMetricQueryResults> {
        // Explore and data app tiles reach this with a dashboard embed token; its fixed values must hold
        const args = {
            ...requestArgs,
            parameters: AsyncQueryService.lockEmbedParameterValues(
                requestArgs.account,
                requestArgs.parameters,
            ),
        };
        const {
            account,
            projectUuid,
            context,
            metricQuery: inputMetricQuery,
            materializationRole,
        } = args;
        assertIsAccountWithOrg(account);

        if (args.totalConfiguration && args.dashboardFilters) {
            throw new UnexpectedServerError(
                'totalConfiguration and dashboardFilters are mutually exclusive',
            );
        }

        if (
            materializationRole !== undefined &&
            context !== QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
        ) {
            throw new ForbiddenError(
                'materializationRole is only supported for pre-aggregate materialization',
            );
        }

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        // We only check `exploreName` for chart embeds. Otherwise, CASL doesn't match
        // on condition checks that aren't set. If no `exploreName` is set in conditions,
        // CASL ignores it.
        const authority = args.authority ?? REQUEST_AUTHORITY;
        switch (authority.kind) {
            case 'composer':
                // Its author's checks ran at save; the explore still loads under the viewer's attributes
                authority.binding.assertExecution(account, projectUuid);
                return this.runAsyncMetricQueryWithoutPermissionCheck(
                    args,
                    organizationUuid,
                );
            case 'document':
                authority.context.assertMetricQuery(
                    account,
                    projectUuid,
                    inputMetricQuery,
                    args.parameters,
                );
                return this.runAsyncMetricQueryWithoutPermissionCheck(
                    args,
                    organizationUuid,
                );
            case 'mergedChart':
                // Checked at save as a plain tile is; like a plain tile, no view-Explore check
                authority.run.assertExecution(account, projectUuid);
                // Materialization skips model-required filters; a plain tile never runs in it
                if (
                    context ===
                    QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
                ) {
                    throw new ForbiddenError();
                }
                return this.runAsyncMetricQueryWithoutPermissionCheck(
                    args,
                    organizationUuid,
                );
            case 'request':
                break;
            default:
                return assertUnreachable(authority, 'Unknown query authority');
        }
        const auditedAbility = this.createAuditedAbility(account);
        const isForbidden = auditedAbility.cannot(
            'view',
            subject('Explore', {
                organizationUuid,
                projectUuid,
                exploreNames: [inputMetricQuery.exploreName],
                metadata: {
                    exploreName: inputMetricQuery.exploreName,
                },
            }),
        );
        let dataAppSource: ExecuteAsyncQueryRequestParams['dataAppSource'];
        if (isForbidden) {
            const appService = this.getAppGenerateService?.();
            // Materialization skips model-required filters; an app token must
            // never authorize it.
            if (
                !appService ||
                !args.dataAppPreviewToken ||
                context === QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
            ) {
                throw new ForbiddenError();
            }
            dataAppSource = await appService.authorizeConsumerQuery({
                account,
                projectUuid,
                organizationUuid,
                previewToken: args.dataAppPreviewToken,
                metricQuery: inputMetricQuery,
                parameters: args.parameters,
                dashboardFilters: args.dashboardFilters,
                dateZoom: args.dateZoom,
                pivotConfiguration: args.pivotConfiguration,
            });
        }

        await this.assertCustomSqlAuthorizedForQuery({
            account,
            projectUuid,
            organizationUuid,
            exploreName: inputMetricQuery.exploreName,
            metricQuery: inputMetricQuery,
            dataAppPreviewToken: args.dataAppPreviewToken,
            customSqlProvenanceChartUuid: args.customSqlProvenanceChartUuid,
        });

        return this.runAsyncMetricQueryWithoutPermissionCheck(
            args,
            organizationUuid,
            undefined,
            reuseQueryUuid,
            dataAppSource,
        );
    }

    // Callers MUST authorize the account for this explore/query first.
    private async runAsyncMetricQueryWithoutPermissionCheck(
        {
            account,
            projectUuid,
            dateZoom,
            context,
            querySurface,
            metricQuery: inputMetricQuery,
            limit,
            invalidateCache,
            usePreAggregateCache,
            parameters,
            pivotConfiguration,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            materializationRole,
            dashboardFilters,
            totalConfiguration,
            authority = REQUEST_AUTHORITY,
            liveSql,
        }: ExecuteAsyncMetricQueryArgs,
        organizationUuid: string,
        sourceQueryHistory?: QueryHistory,
        reuseQueryUuid?: string,
        dataAppSource?: ExecuteAsyncQueryRequestParams['dataAppSource'],
    ): Promise<ApiExecuteAsyncMetricQueryResults> {
        assertIsAccountWithOrg(account);
        const documentQueryContext = getDocumentQueryContext(authority);

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            ...AsyncQueryService.getAppQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            explore_name: inputMetricQuery.exploreName,
            query_context: context,
        });

        const metricQueryStart = Date.now();

        // Load project warehouse config once, shared by warehouse credentials and timezone resolution
        const { queryTimezone } =
            await this.projectModel.getProjectWarehouseConfig(projectUuid);
        const projectTimezone =
            queryTimezone ?? this.lightdashConfig.query.timezone ?? 'UTC';

        // Run independent data loads in parallel to minimize Postgres round-trips
        const [
            { explore, userAccessControls: preloadedUserAccessControls },
            {
                warehouseCredentials,
                warehouseConnectionUuid,
                connectionRoute,
                aiPlan,
            },
            projectParameters,
            exportLimits,
        ] = await Promise.all([
            this.getExploreForMetricQueryExecution({
                account,
                projectUuid,
                exploreName: inputMetricQuery.exploreName,
                organizationUuid,
                userAttributeOverrides,
                materializationRole:
                    context ===
                    QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
                        ? materializationRole
                        : undefined,
            }),
            this.getWarehouseCredentialsWithConnection({
                querySurface,
                context,
                projectUuid,
                binding: {
                    kind: 'explore',
                    exploreName: inputMetricQuery.exploreName,
                },
                userId: account.user.id,
                isRegisteredUser: account.isRegisteredUser(),
                isServiceAccount: account.isServiceAccount(),
                ...getAccountAgentIdentityFacts(account),
            }),
            this.projectParametersModel.find(projectUuid),
            limit === undefined
                ? undefined
                : resolveOrganizationExportLimits(
                      this.organizationSettingsModel,
                      this.lightdashConfig.query,
                      organizationUuid,
                  ),
        ]);
        const parallelLoadMs = Date.now() - metricQueryStart;

        const metricQueryWithExportLimit = exportLimits
            ? applyMetricQueryLimit(
                  inputMetricQuery,
                  limit,
                  exportLimits.csvCellsLimit,
                  exportLimits.maxLimit,
              )
            : inputMetricQuery;

        // Dashboard filters (e.g. from a data-app tile) are merged once the
        // explore is known so we can drop filters that target fields outside
        // it — silent drop is intentional, see ExecuteAsyncMetricQueryRequestParams.
        let metricQuery: MetricQuery = metricQueryWithExportLimit;
        if (dashboardFilters) {
            metricQuery = addDashboardFiltersToMetricQuery(
                metricQueryWithExportLimit,
                getDashboardFiltersForExplore(
                    explore,
                    dashboardFilters,
                    metricQueryWithExportLimit.customDimensions,
                ),
                explore,
            );
        }

        const warehouseSqlBuilder = getSqlBuilderForExplore(
            explore,
            warehouseCredentials,
        );

        // Combine default parameter values with request parameters first
        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            parameters,
            undefined,
            projectParameters,
        );

        const prepareStart = Date.now();
        const documentChart = documentQueryContext?.content.chart;
        const documentChartConfig = documentChart?.chartConfig;
        const documentPivot =
            documentQueryContext?.content.source === 'semantic' &&
            documentChartConfig
                ? derivePivotConfigurationFromChart(
                      {
                          chartConfig:
                              getDocumentRuntimeChartConfig(
                                  documentChartConfig,
                              ),
                          pivotConfig: documentChart.pivotConfig,
                      },
                      metricQuery,
                      getItemMap(
                          explore,
                          metricQuery.additionalMetrics,
                          metricQuery.tableCalculations,
                          metricQuery.customDimensions,
                      ),
                  )
                : undefined;
        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery,
            dateZoom,
            explore,
            warehouseSqlBuilder,
            parameters: combinedParameters,
            projectUuid,
            pivotConfiguration: documentPivot ?? pivotConfiguration,
            totalConfiguration,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            materializationRole,
            context,
            ...(context === QueryExecutionContext.PRE_AGGREGATE_MATERIALIZATION
                ? { skipModelRequiredFilters: true }
                : {}),
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
            preloadedUserAccessControls,
            preloadedProjectParameters: projectParameters,
            preloadedProjectTimezone: projectTimezone,
        });
        const fields = queryComposer.getFields();
        const prepareMs = Date.now() - prepareStart;

        const effectiveMetricQuery = queryComposer.getMetricQuery();

        const queryTagsWithUserAttributes =
            AsyncQueryService.addUserAttributeQueryTags(
                queryTags,
                queryComposer.getUserAccessControls(),
            );

        const sourceParameters = getQuerySourceParameters(
            sourceQueryHistory?.requestParameters,
        );
        const references =
            sourceQueryHistory &&
            (sourceParameters.chartUuid ||
                sourceQueryHistory.requestParameters?.documentSource ||
                sourceQueryHistory.requestParameters?.dataAppSource)
                ? { source: sourceQueryHistory.queryUuid }
                : sourceParameters.references;
        const requestParameters: ExecuteAsyncQueryRequestParams = {
            ...(dataAppSource ? { dataAppSource } : {}),
            ...(documentQueryContext
                ? { documentSource: documentQueryContext.reference }
                : {}),
            ...(references ? { references } : {}),
            context,
            query: effectiveMetricQuery,
            parameters: combinedParameters,
            dateZoom,
        };

        const identityEnabled = await this.isResultIdentityEnabled(account);
        const routingDecision = await this.getPreAggregationRoutingDecision({
            identityEnabled,
            account,
            aiPlan,
            warehouseCredentials,
            metricQuery: effectiveMetricQuery,
            explore,
            context,
            forceWarehouse: usePreAggregateCache === false,
        });

        this.logger.info(
            `Metric query prep for ${metricQuery.exploreName}: parallel_load=${parallelLoadMs}ms prepare_query=${prepareMs}ms routing=${routingDecision.target} total=${Date.now() - metricQueryStart}ms`,
        );

        if (routingDecision.preAggregateMetadata) {
            this.prometheusMetrics?.incrementPreAggregateMatch(
                routingDecision.preAggregateMetadata.hit,
                routingDecision.preAggregateMetadata.reason?.reason,
            );
        }

        const reuseReader = buildResultReader(
            account,
            context,
            querySurface ?? null,
        );
        const reuseAgentIdentity =
            aiPlan?.agentIdentity ??
            buildQueryAgentIdentity(account, context, querySurface ?? null);
        const reuseIdentityEnabled = identityEnabled;
        if (
            reuseQueryUuid &&
            !(
                reuseIdentityEnabled &&
                (reuseReader.kind === 'agent' || reuseAgentIdentity !== null)
            ) &&
            getAiExecutionCredentialUuid(aiPlan ?? null) === null &&
            !invalidateCache &&
            !documentQueryContext &&
            !(await this.isAiAccessCacheBypassEnabled(account, context))
        ) {
            const previous = await this.getAsyncQueryHistory({
                account,
                projectUuid,
                queryUuid: reuseQueryUuid,
                ...(reuseIdentityEnabled ? { reader: reuseReader } : {}),
            }).catch((error: unknown) => {
                if (
                    error instanceof AiAccessRefusedError ||
                    error instanceof NotFoundError ||
                    error instanceof ForbiddenError
                )
                    return null;
                throw error;
            });
            if (
                previous &&
                canReuseQueryResult(previous, {
                    userUuid: account.user.id,
                    sql: queryComposer.getSql({
                        columnLimit:
                            this.lightdashConfig.pivotTable.maxColumnLimit,
                    }),
                    parameters: queryComposer.getUsedParameters(),
                })
            ) {
                return {
                    queryUuid: previous.queryUuid,
                    cacheMetadata: {
                        cacheHit: true,
                        queryReuseHit: true,
                    },
                    metricQuery: effectiveMetricQuery,
                    fields,
                    warnings: queryComposer.getWarnings(),
                    parameterReferences: queryComposer.getParameterReferences(),
                    usedParametersValues: queryComposer.getUsedParameters(),
                    resolvedTimezone: queryComposer.getDisplayTimezone(),
                };
            }
        }

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid,
                context,
                querySurface,
                queryTags: queryTagsWithUserAttributes,
                invalidateCache,
                queryComposer,
                originalColumns: undefined,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
                routingTarget: routingDecision.target,
                authority,
                composerChartSource: getComposerChartSource(authority),
                identityEnabled,
                ...(liveSql ? { liveSql } : {}),
                ...(routingDecision.target === 'pre_aggregate' && {
                    preAggregationRoute: routingDecision.route,
                }),
            },
            requestParameters,
        );

        return {
            queryUuid,
            cacheMetadata: {
                ...cacheMetadata,
                preAggregate: routingDecision.preAggregateMetadata,
            },
            metricQuery: effectiveMetricQuery,
            fields,
            warnings: queryComposer.getWarnings(),
            parameterReferences: queryComposer.getParameterReferences(),
            usedParametersValues: queryComposer.getUsedParameters(),
            resolvedTimezone: queryComposer.getDisplayTimezone(),
        };
    }

    /**
     * Re-runs a previously-executed query without its row limit — used by app
     * deliveries to upgrade a capped (limitReached) captured query to a
     * complete result set. Reads the source's metricQuery/pivotConfiguration/
     * parameters from query_history (never a browser-transported payload) and
     * stores its own row, so it inherits cancellation, polling, download, and
     * analytics for free. `queryHistoryModel.get` enforces the source belongs
     * to this project and account, which authorizes the rerun — same as
     * `executeAsyncCalculateTotalFromQueryHistory` — so no separate CASL
     * explore check is needed. `invalidateCache: true` isn't needed to avoid
     * colliding with the capped run's cache entry (the compiled SQL embeds
     * the resolved LIMIT, so the cache key already differs) — it matches
     * every other scheduled-delivery execution path in SchedulerTask, which
     * all invalidate the cache on the same "never serve stale data" policy.
     *
     * Does NOT execute when the computed unbounded limit wouldn't beat the
     * source's own limit (a wide query's cell-based cap can land at or below
     * it) — the caller must keep delivering the already-capped result in
     * that case, not a same-or-smaller "upgrade". The applied limit is
     * returned alongside the new queryUuid so the caller can, after
     * downloading, tell whether the rerun itself still hit that cap.
     */
    async executeAsyncUnboundedRerunFromQueryHistory({
        account,
        projectUuid,
        queryUuid,
        context,
        invalidateCache,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        context: QueryExecutionContext;
        invalidateCache?: boolean;
    }): Promise<UnboundedRerunFromQueryHistoryResult> {
        assertIsAccountWithOrg(account);

        const [source, { organizationUuid }] = await Promise.all([
            this.queryHistoryModel.get(queryUuid, projectUuid, account),
            this.projectModel.getSummary(projectUuid),
        ]);
        await this.assertCanReadStoredResults(account, projectUuid, source);
        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            source,
        );
        await this.projectModel.resolveWarehouseCredentialRead(projectUuid, {
            kind: 'query',
            queryUuid,
        });

        const { csvCellsLimit, maxLimit } =
            await resolveOrganizationExportLimits(
                this.organizationSettingsModel,
                this.lightdashConfig.query,
                organizationUuid,
            );

        const unboundedMetricQuery = applyMetricQueryLimit(
            source.metricQuery,
            null,
            csvCellsLimit,
            maxLimit,
        );

        if (unboundedMetricQuery.limit <= source.metricQuery.limit) {
            return { outcome: 'noImprovementPossible' };
        }

        const { queryUuid: rerunQueryUuid } =
            await this.runAsyncMetricQueryWithoutPermissionCheck(
                {
                    account,
                    projectUuid,
                    context,
                    metricQuery: unboundedMetricQuery,
                    pivotConfiguration: source.pivotConfiguration ?? undefined,
                    parameters: source.requestParameters?.parameters,
                    dateZoom: getDateZoomFromRequestParameters(
                        source.requestParameters,
                    ),
                    invalidateCache,
                },
                organizationUuid,
                source,
            );

        return {
            outcome: 'executed',
            queryUuid: rerunQueryUuid,
            appliedLimit: unboundedMetricQuery.limit,
        };
    }

    /**
     * Calculate totals for a previously-executed async query referenced by
     * its queryUuid. The source query's metricQuery + pivotConfiguration are
     * read from query_history; this endpoint stores its own row in query_history
     * so it inherits cancellation, polling, download, and analytics for free.
     */
    async executeAsyncCalculateTotalFromQueryHistory({
        account,
        projectUuid,
        queryUuid,
        kind,
        subtotalDimensions,
        invalidateCache,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        kind: CalculateTotalKind;
        subtotalDimensions?: string[];
        invalidateCache?: boolean;
    }): Promise<ApiExecuteAsyncMetricQueryResults> {
        assertIsAccountWithOrg(account);

        // Preserve the embed JWT contract without requiring explore-level access.
        const [source, { organizationUuid }] = await Promise.all([
            this.queryHistoryModel.get(queryUuid, projectUuid, account),
            this.projectModel.getSummary(projectUuid),
        ]);
        await this.assertCanReadStoredResults(account, projectUuid, source);
        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            source,
        );

        // A merged result has no single metric query to collapse: its totals
        // are aggregated over the merged rows on the compose engine
        if ('mergeQuery' in source.requestParameters) {
            return this.executeAsyncCalculateMergeTotal({
                account,
                projectUuid,
                source,
                mergeQuery: source.requestParameters.mergeQuery,
                kind,
                invalidateCache,
            });
        }

        // Reuse the source's parameter values so the totals query sees the
        // same parameter context as the original. The execution path
        // re-combines these against project defaults.
        const sourceParameters: ParametersValuesMap | undefined =
            source.requestParameters?.parameters;

        // The totals re-query must reproduce the source's grain. Date Zoom is a
        // runtime override not baked into the stored metricQuery, so recover it
        // from the persisted request echo.
        const sourceDateZoom = getDateZoomFromRequestParameters(
            source.requestParameters,
        );

        return this.runAsyncMetricQueryWithoutPermissionCheck(
            {
                account,
                projectUuid,
                context: QueryExecutionContext.CALCULATE_TOTAL,
                metricQuery: source.metricQuery,
                pivotConfiguration: source.pivotConfiguration ?? undefined,
                totalConfiguration: { kind, subtotalDimensions },
                parameters: sourceParameters,
                dateZoom: sourceDateZoom,
                invalidateCache,
            },
            organizationUuid,
            source,
        );
    }

    /**
     * Totals over a merged result, on the compose engine. Every source value
     * appears once per key, because fan-out is refused, so a sum, count,
     * minimum or maximum over the merged rows is exact. A column with no
     * exact aggregate over the rows, such as a distinct count or a repeated
     * source's values, is totalled by its own query instead when the join
     * keeps every row of that query: the query collapses to one row as a leg
     * of the same DAG, and the totals statement reads it. The response's
     * fields say which columns were totalled; the table says why the rest
     * were not.
     */
    private async executeAsyncCalculateMergeTotal({
        account,
        projectUuid,
        source,
        mergeQuery,
        kind,
        invalidateCache,
    }: {
        account: Account;
        projectUuid: string;
        source: QueryHistory;
        mergeQuery: MergeQuery;
        kind: CalculateTotalKind;
        invalidateCache?: boolean;
    }): Promise<ApiExecuteAsyncMetricQueryResults> {
        if (kind !== 'columnTotal' && kind !== 'grandTotal') {
            throw new NotSupportedError(
                `A merged result has column totals only, not ${kind}`,
            );
        }
        if (source.pivotConfiguration) {
            throw new NotSupportedError(
                'Totals over a pivoted merged result are not computed yet',
            );
        }
        const fieldIds = source.metricQuery.metrics;
        const columnTotals = getMergeColumnTotals({
            mergeQuery,
            fieldIds,
            itemsMap: source.fields,
        });
        const sourceTotalLegs = planMergeSourceTotalLegs({
            mergeQuery,
            columnTotals,
        });
        const statement = buildMergeTotalsSql({
            fieldIds,
            columnTotals,
            sourceTotalTables: sourceTotalLegs.map((leg) => ({
                sourceId: leg.sourceId,
                table: leg.nodeId,
                sourceFieldIds: leg.columns.map(
                    ({ sourceFieldId }) => sourceFieldId,
                ),
            })),
        });
        if (!statement) {
            throw new NotSupportedError(
                'None of the merged columns can be totalled exactly over the merged rows',
            );
        }

        // The statement reads the merged result by queryUuid and each source
        // total by node id, which the DAG binds once that leg is submitted
        const totalsNodeId = 'merge_totals';
        const totalsNode: DuckdbSourceQuery = {
            sourceType: QuerySourceType.DUCKDB,
            nodeId: totalsNodeId,
            sql: statement.sql,
            references: {
                [MERGE_TOTALS_REFERENCE_TABLE]: source.queryUuid,
                ...Object.fromEntries(
                    sourceTotalLegs.map((leg) => [leg.nodeId, leg.nodeId]),
                ),
            },
        };
        const plan: DuckdbQueryPlan = {
            columns: { mode: 'discover' },
            engine: 'scopedToReferencedResults',
            guard: null,
            referenceLabels: {
                [MERGE_TOTALS_REFERENCE_TABLE]: 'Merged result',
                ...Object.fromEntries(
                    sourceTotalLegs.map((leg) => [leg.nodeId, leg.label]),
                ),
            },
        };
        const { queries } = await this.getQuerySourceService().submitQueries({
            account,
            projectUuid,
            context: QueryExecutionContext.CALCULATE_TOTAL,
            queries: [...sourceTotalLegs.map((leg) => leg.node), totalsNode],
            parameters: source.requestParameters.parameters ?? {},
            userAttributeOverrides: {},
            intrinsicUserAttributeOverrides: null,
            invalidateCache: invalidateCache ?? false,
            plans: { [totalsNodeId]: plan },
            authority: REQUEST_AUTHORITY,
            aiAttribution: null,
        });
        const totals = queries.find((query) => query.nodeId === totalsNodeId);
        if (!totals) {
            throw new UnexpectedServerError(
                'The merge totals node was not submitted',
            );
        }

        return {
            queryUuid: totals.queryUuid,
            cacheMetadata: { cacheHit: false },
            metricQuery: {
                ...source.metricQuery,
                dimensions: [],
                metrics: statement.fieldIds,
                sorts: [],
                limit: 1,
            },
            fields: Object.fromEntries(
                statement.fieldIds.map((fieldId) => [
                    fieldId,
                    source.fields[fieldId],
                ]),
            ),
            warnings: [],
            parameterReferences: [],
            usedParametersValues: source.requestParameters.parameters ?? {},
            resolvedTimezone: null,
        };
    }

    /**
     * Embed JWTs may only search fields reachable from their dashboard's
     * chart explores — parity with the embed searchFilterValues endpoint.
     * Other JWT content types must use the embed-specific search endpoint.
     * Returns the dashboard's saved parameter values, the trusted defaults
     * merged under any viewer-supplied parameters, and the sibling filters
     * the token may narrow the search with.
     */
    private async getEmbedFieldValueSearchScope({
        account,
        projectUuid,
        table,
        fieldId,
        savedChartUuid,
        filters,
    }: {
        account: AnonymousAccount;
        projectUuid: string;
        table: string;
        fieldId: string;
        savedChartUuid: string | undefined;
        filters: AndFilterGroup | undefined;
    }): Promise<{
        dashboardParameterValues: ParametersValuesMap | undefined;
        filters: AndFilterGroup | undefined;
    }> {
        const { dashboardUuid } = account.access.content;
        if (!dashboardUuid) {
            throw new ForbiddenError(
                'Embedded field value search is only available for dashboard embeds',
            );
        }
        const { dashboardUuids, allowAllDashboards } = account.embed;
        if (!allowAllDashboards && !dashboardUuids.includes(dashboardUuid)) {
            throw new ForbiddenError(
                `Dashboard ${dashboardUuid} is not embedded`,
            );
        }
        const searchScope = getEmbedFilterValueSearchScope(
            account,
            this.createAuditedAbility(account),
            projectUuid,
        );
        const filterInteractivityError = new ForbiddenError(
            searchScope === 'none'
                ? 'Filter interactivity is not enabled for this embedded dashboard'
                : `Field ${fieldId} is not an allowed filter on this embedded dashboard`,
        );

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            { projectUuid },
        );
        const canSearchFilterValues = canSearchEmbedFilterField(
            searchScope,
            account,
            dashboard,
            fieldId,
        );
        const siblingFilters = getEmbedSearchSiblingFilters(
            searchScope,
            account,
            dashboard,
            filters,
        );
        if (savedChartUuid) {
            // Chart custom dimensions are only searched by dashboard filters
            if (!canSearchFilterValues) throw filterInteractivityError;
            // A chart custom dimension is scoped by its chart being on the dashboard
            await this.permissionsService.checkEmbedPermissions(
                account,
                savedChartUuid,
            );
            return {
                dashboardParameterValues: convertDashboardParametersToValuesMap(
                    dashboard.parameters,
                ),
                filters: siblingFilters,
            };
        }
        const savedChartUuids = [
            ...new Set(
                dashboard.tiles
                    .filter(isDashboardChartTileType)
                    .map((tile) => tile.properties.savedChartUuid)
                    .filter((uuid): uuid is string => Boolean(uuid)),
            ),
        ];
        const savedCharts =
            await this.savedChartModel.getInfoForAvailableFilters(
                savedChartUuids,
            );
        const explores = await Promise.all(
            [
                ...new Set(savedCharts.flatMap((chart) => chart.exploreNames)),
            ].map((exploreName) =>
                this.projectModel.getExploreFromCache(projectUuid, exploreName),
            ),
        );
        const isFieldInDashboardExplores = explores.some(
            (explore) =>
                !isExploreError(explore) &&
                table in explore.tables &&
                fieldId in getDimensionMapFromTables(explore.tables),
        );
        if (!isFieldInDashboardExplores) {
            throw new ForbiddenError(
                `Field ${fieldId} is not available on this dashboard`,
            );
        }
        if (!canSearchFilterValues) {
            // Parameter controls still load options from their dimension
            const projectParameters =
                await this.projectParametersModel.find(projectUuid);
            const isParameterOptionsField = explores.some(
                (explore) =>
                    !isExploreError(explore) &&
                    isEmbedParameterOptionsField(
                        account,
                        getAvailableParameterDefinitions(
                            projectParameters,
                            explore,
                        ),
                        table,
                        fieldId,
                    ),
            );
            if (!isParameterOptionsField) throw filterInteractivityError;
        }

        return {
            dashboardParameterValues: convertDashboardParametersToValuesMap(
                dashboard.parameters,
            ),
            filters: siblingFilters,
        };
    }

    async executeAsyncFieldValueSearch({
        account,
        projectUuid,
        table,
        fieldId: initialFieldId,
        search,
        limit = 50,
        filters,
        forceRefresh,
        invalidateCache,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        savedChartUuid,
    }: ExecuteAsyncFieldValueSearchArgs): Promise<ApiExecuteAsyncFieldValueSearchResults> {
        assertIsAccountWithOrg(account);

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { fieldId: initialFieldId },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        let acceptedParameters = parameters;
        let acceptedFilters = filters;
        let dashboardParameterValues: ParametersValuesMap | undefined;
        if (isJwtUser(account)) {
            ({ dashboardParameterValues, filters: acceptedFilters } =
                await this.getEmbedFieldValueSearchScope({
                    account,
                    projectUuid,
                    table,
                    fieldId: initialFieldId,
                    savedChartUuid,
                    filters,
                }));
            // Viewer-supplied parameters are only trusted when the JWT
            // grants parameter interactivity — parity with the embed
            // search endpoint.
            acceptedParameters = getEmbedParameterValues(
                account.access.parameters,
                parameters,
            );
        }

        const context = QueryExecutionContext.FILTER_AUTOCOMPLETE;

        const { maxLimit } = await resolveOrganizationExportLimits(
            this.organizationSettingsModel,
            this.lightdashConfig.query,
            organizationUuid,
        );

        const userAccessControls = await this.getUserAttributes({ account });
        const { userAttributes } = userAccessControls;
        const mergedUserAttributes = userAttributeOverrides
            ? { ...userAttributes, ...userAttributeOverrides }
            : userAttributes;

        // Embed access was checked in getEmbedFieldValueSearchScope
        const getChart = (chartUuid: string) =>
            isJwtUser(account)
                ? this.savedChartModel.get(chartUuid, undefined, {
                      projectUuid,
                  })
                : this.getViewableSavedChart({
                      account,
                      projectUuid,
                      chartUuid,
                  });
        const chart = savedChartUuid ? await getChart(savedChartUuid) : null;
        if (chart && chart.projectUuid !== projectUuid) {
            throw new ForbiddenError('Chart does not belong to project');
        }
        const customDimension = chart?.metricQuery.customDimensions
            ?.filter(isCustomSqlDimension)
            .find((cd) => cd.id === initialFieldId);
        if (chart && !customDimension) {
            throw new NotFoundError(
                `Custom dimension ${initialFieldId} not found on chart ${savedChartUuid}`,
            );
        }

        const fieldValuesQuery =
            chart && customDimension
                ? await getCustomDimensionFieldValuesMetricQuery({
                      account,
                      projectUuid,
                      exploreName: chart.metricQuery.exploreName,
                      customDimension,
                      search,
                      limit,
                      maxLimit,
                      filters: acceptedFilters,
                      exploreResolver: this.projectModel,
                      userAttributes: mergedUserAttributes,
                  })
                : await getFieldValuesMetricQuery({
                      account,
                      projectUuid,
                      table,
                      initialFieldId,
                      search,
                      limit,
                      maxLimit,
                      filters: acceptedFilters,
                      exploreResolver: this.projectModel,
                      userAttributes: mergedUserAttributes,
                  });
        const { metricQuery, explore, fieldId, labelFieldId, liveMatch } =
            fieldValuesQuery;
        this.unfilteredExploreSnapshots.set(
            explore,
            customDimension ? fieldValuesQuery.initialExplore : explore,
        );

        // The field's config turns warehouse fetching off: serve curated
        // values (empty when none) as an immediately-READY query instead of
        // running a distinct-value scan in the warehouse.
        if (fieldValuesQuery.staticResults) {
            const { field, staticResults } = fieldValuesQuery;
            const combinedParameters = await this.combineParameters(
                projectUuid,
                explore,
                acceptedParameters,
                dashboardParameterValues,
            );
            const staticRequestParameters: ExecuteAsyncFieldValueSearchRequestParams =
                {
                    context,
                    table,
                    fieldId: initialFieldId,
                    search,
                    limit,
                    filters: acceptedFilters,
                    forceRefresh,
                    parameters: combinedParameters,
                };
            const identityEnabled = await this.isResultIdentityEnabled(account);
            const resultEffectiveParameters = identityEnabled
                ? combinedParameters
                : undefined;
            const executionScope = identityEnabled
                ? await resolveResultEntitlementScope({
                      exploreName: explore.name,
                      initialExplores: [explore],
                      executionExplores: [explore],
                      getExplore: (name) =>
                          this.projectModel.getExploreFromCache(
                              projectUuid,
                              name,
                          ),
                      getProjectParameterDefinitions: async () =>
                          Object.fromEntries(
                              (
                                  await this.projectParametersModel.find(
                                      projectUuid,
                                  )
                              ).map(({ name, config }) => [name, config]),
                          ),
                      parameterValues: combinedParameters,
                  })
                : undefined;
            const { queryUuid } = await this.createQueryHistory(
                account,
                {
                    projectUuid,
                    organizationUuid,
                    context,
                    fields: { [fieldId]: field },
                    compiledSql:
                        '-- served from curated filter_autocomplete values, no warehouse query',
                    requestParameters: staticRequestParameters,
                    usedParameters: null,
                    metricQuery,
                    cacheKey: `static-autocomplete-${fieldId}`,
                    pivotConfiguration: null,
                    originalColumns: null,
                },
                undefined,
                undefined,
                undefined,
                { resultEffectiveParameters },
            );

            const fileName = QueryHistoryModel.createUniqueResultsFileName(
                `static-autocomplete-${fieldId}`,
            );
            const resultsStorageClient =
                this.getResultsStorageClientForContext(context);
            const stream = resultsStorageClient.createUploadStream(
                S3ResultsFileStorageClient.sanitizeFileExtension(fileName),
                { contentType: 'application/jsonl' },
            );
            const staticRows = staticResults.map(({ value }) => ({
                [fieldId]: value,
            }));
            await stream.write(staticRows);
            await stream.close();

            if (this.lightdashConfig.natsWorker.enabled) {
                await this.queryHistoryModel.updateStatusToExecuting(queryUuid);
            }
            const createdAt = new Date();
            const resultsExpiresAt = await this.getCacheExpiresAt(
                projectUuid,
                createdAt,
            );
            const entitlementFingerprintForms =
                await this.getCurrentResultEntitlementFingerprintForms({
                    projectUuid,
                    parameters: getQueryResultRequestParameters(
                        staticRequestParameters,
                        {
                            resultEffectiveParameters,
                        },
                    ),
                    controls: {
                        ...userAccessControls,
                        userAttributes: mergedUserAttributes,
                    },
                    explore,
                    metricQuery,
                    executionScope,
                });
            await this.queryHistoryModel.recordResultProducer(
                queryUuid,
                projectUuid,
                account.user.id,
                {
                    version: 1,
                    warehouseConnectionUuid: null,
                    credentialOwner: { kind: 'no_warehouse_data' },
                    authMethod: account.authentication.type,
                    agentIdentity: buildQueryAgentIdentity(
                        account,
                        context,
                        null,
                    ),
                    entitlementFingerprint: identityEnabled
                        ? entitlementFingerprintForms.current
                        : entitlementFingerprintForms.valueOrderDependent,
                },
            );
            const staticColumns: ResultColumns = {
                [fieldId]: { reference: fieldId, type: field.type },
            };
            await this.queryHistoryModel.update(
                queryUuid,
                projectUuid,
                {
                    status: QueryHistoryStatus.READY,
                    error: null,
                    total_row_count: staticRows.length,
                    columns: staticColumns,
                    results_file_name: fileName,
                    results_created_at: createdAt,
                    results_updated_at: createdAt,
                    results_expires_at: resultsExpiresAt,
                },
                account,
            );

            this.analytics.track({
                event: 'field_value.search',
                userId: account.user.id,
                properties: {
                    projectId: projectUuid,
                    fieldId,
                    searchCharCount: search.length,
                    resultsCount: staticRows.length,
                    searchLimit: limit,
                },
            });

            return {
                queryUuid,
                cacheMetadata: { cacheHit: false },
                valueFieldId: fieldId,
                labelFieldId: null,
            };
        }

        const baseQueryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            explore_name: explore.name,
            query_context: context,
        });

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
        } = await this.getWarehouseCredentialsWithConnection({
            context,
            projectUuid,
            binding: { kind: 'explore', exploreName: explore.name },
            userId: account.user.id,
            isRegisteredUser: account.isRegisteredUser(),
            isServiceAccount: account.isServiceAccount(),
            ...getAccountAgentIdentityFacts(account),
        });

        const warehouseSqlBuilder = getSqlBuilderForExplore(
            explore,
            warehouseCredentials,
        );

        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            acceptedParameters,
            dashboardParameterValues,
        );

        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery,
            explore,
            warehouseSqlBuilder,
            parameters: combinedParameters,
            projectUuid,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
        });

        const queryTagsWithUserAttributes =
            AsyncQueryService.addUserAttributeQueryTags(
                baseQueryTags,
                queryComposer.getUserAccessControls(),
            );

        const requestParameters: ExecuteAsyncFieldValueSearchRequestParams = {
            context,
            table,
            fieldId: initialFieldId,
            search,
            limit,
            filters: acceptedFilters,
            forceRefresh,
            parameters: combinedParameters,
            savedChartUuid,
        };

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid,
                context,
                queryTags: queryTagsWithUserAttributes,
                invalidateCache: invalidateCache || forceRefresh,
                queryComposer,
                originalColumns: undefined,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
                routingTarget: 'warehouse',
                liveFieldValuesMatch: liveMatch,
            },
            requestParameters,
        );

        this.analytics.track({
            event: 'field_value.search',
            userId: account.user.id,
            properties: {
                projectId: projectUuid,
                fieldId,
                searchCharCount: search.length,
                resultsCount: 0, // not known at execute time — tracked via query.executed
                searchLimit: limit,
            },
        });

        return {
            queryUuid,
            cacheMetadata,
            valueFieldId: fieldId,
            labelFieldId,
        };
    }

    /** Field values for callers that cannot poll, like agent tools on live sources */
    async searchFieldValuesAndWait(
        args: ExecuteAsyncFieldValueSearchArgs,
    ): Promise<FieldValueSearchResult> {
        const { queryUuid, cacheMetadata, valueFieldId } =
            await this.executeAsyncFieldValueSearch(args);
        await this.pollForQueryCompletion({
            account: args.account,
            projectUuid: args.projectUuid,
            queryUuid,
        });
        const page = await this.getAsyncQueryResults({
            account: args.account,
            projectUuid: args.projectUuid,
            queryUuid,
            pageSize: args.limit,
            reader: buildResultReader(
                args.account,
                args.context,
                args.querySurface ?? null,
            ),
        });
        if (page.status !== QueryHistoryStatus.READY) {
            throw new UnexpectedServerError(
                `Field value search ended with status ${page.status}`,
            );
        }
        return {
            search: args.search,
            results: page.rows.map((row) => row[valueFieldId]?.value.raw),
            cached: cacheMetadata.cacheHit,
            refreshedAt: new Date(),
        };
    }

    async invalidateSavedChartResultsCache(
        user: SessionUser,
        chartUuid: string,
    ): Promise<ResultsCacheInvalidation> {
        const chart = await this.savedChartModel.getSummary(chartUuid);
        const { organizationUuid } = await this.assertCanInvalidateResultsCache(
            user,
            chart.projectUuid,
        );
        return this.invalidateContentResultsCache(user, {
            organizationUuid,
            projectUuid: chart.projectUuid,
            contentUuid: chart.uuid,
            content: { type: 'chart', identifiers: [chart.uuid, chart.slug] },
        });
    }

    async invalidateDashboardResultsCache(
        user: SessionUser,
        dashboardUuid: string,
    ): Promise<ResultsCacheInvalidation> {
        const { projectUuid } =
            await this.dashboardModel.getSummaryByUuid(dashboardUuid);
        const { organizationUuid } = await this.assertCanInvalidateResultsCache(
            user,
            projectUuid,
        );
        return this.invalidateContentResultsCache(user, {
            organizationUuid,
            projectUuid,
            contentUuid: dashboardUuid,
            content: { type: 'dashboard', identifiers: [dashboardUuid] },
        });
    }

    async invalidateExploresResultsCache(
        user: SessionUser,
        projectUuid: string,
        {
            exploreNames,
            includeJoinedExplores = false,
        }: InvalidateExploresResultsCache,
    ): Promise<ExploresResultsCacheInvalidation> {
        const { organizationUuid } = await this.assertCanInvalidateResultsCache(
            user,
            projectUuid,
        );
        const uniqueExploreNames = [...new Set(exploreNames)];
        if (uniqueExploreNames.length === 0) {
            throw new ParameterError('Provide at least one explore name');
        }
        if (
            uniqueExploreNames.length > MAX_RESULTS_CACHE_INVALIDATION_EXPLORES
        ) {
            throw new ParameterError(
                `Provide at most ${MAX_RESULTS_CACHE_INVALIDATION_EXPLORES} explore names`,
            );
        }
        const knownExploreNames = new Set(
            await this.projectModel.findExistingExploreNames(
                projectUuid,
                uniqueExploreNames,
            ),
        );
        const unknownExploreNames = uniqueExploreNames.filter(
            (exploreName) => !knownExploreNames.has(exploreName),
        );
        if (unknownExploreNames.length > 0) {
            throw new NotFoundError(
                `Explores not found: ${unknownExploreNames.join(', ')}`,
                { exploreNames: unknownExploreNames },
            );
        }
        const exploreNamesToInvalidate = includeJoinedExplores
            ? [
                  ...new Set([
                      ...uniqueExploreNames,
                      ...(await this.projectModel.findExploreNamesReadingBaseTables(
                          projectUuid,
                          uniqueExploreNames,
                      )),
                  ]),
              ]
            : uniqueExploreNames;
        const invalidatedAt = new Date();
        await this.queryHistoryModel.invalidateCachedResultsForExplores(
            projectUuid,
            exploreNamesToInvalidate,
            this.getResultsCacheInvalidationWindowStart(invalidatedAt),
        );
        this.analytics.track({
            event: 'results_cache.invalidated',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                scope: 'explores',
                contentUuid: null,
                exploreNames: exploreNamesToInvalidate,
            },
        });
        return {
            projectUuid,
            invalidatedAt,
            exploreNames: exploreNamesToInvalidate,
        };
    }

    // Longest TTL any project can have: the per-project cap or the instance default, whichever is larger.
    private getMaxResultsCacheTtlSeconds(): number {
        return Math.max(
            this.lightdashConfig.results.cacheStateTimeSeconds,
            MAX_RESULTS_CACHE_TTL_SECONDS,
        );
    }

    // Wide enough that a later TTL increase cannot revive older results
    private getResultsCacheInvalidationWindowStart(invalidatedAt: Date): Date {
        return new Date(
            invalidatedAt.getTime() -
                this.getMaxResultsCacheTtlSeconds() * 1000,
        );
    }

    private async invalidateContentResultsCache(
        user: SessionUser,
        {
            organizationUuid,
            projectUuid,
            contentUuid,
            content,
        }: {
            organizationUuid: string;
            projectUuid: string;
            contentUuid: string;
            content: CachedResultsContent;
        },
    ): Promise<ResultsCacheInvalidation> {
        const invalidatedAt = new Date();
        await this.queryHistoryModel.invalidateCachedResultsForContent(
            projectUuid,
            content,
            this.getResultsCacheInvalidationWindowStart(invalidatedAt),
        );
        this.analytics.track({
            event: 'results_cache.invalidated',
            userId: user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                scope: content.type,
                contentUuid,
            },
        });
        return { projectUuid, invalidatedAt };
    }

    /** Loads a saved chart (or the caller's open draft of it) and refuses a caller who cannot view it. */
    private async getViewableSavedChart({
        account,
        projectUuid,
        chartUuid,
        versionUuid,
        includeUnpublishedDraft,
    }: Pick<
        ExecuteAsyncSavedChartQueryArgs,
        | 'account'
        | 'projectUuid'
        | 'chartUuid'
        | 'versionUuid'
        | 'includeUnpublishedDraft'
    >): Promise<SavedChartDAO> {
        assertIsAccountWithOrg(account);
        const publishedChart = await this.savedChartModel.get(
            chartUuid,
            versionUuid,
            {
                projectUuid,
            },
        );
        // A chart version is a fixed point in history, never the draft
        const savedChart =
            includeUnpublishedDraft && !versionUuid
                ? await this.applyOpenChartDraft(account, publishedChart)
                : publishedChart;

        // Check chart belongs to project
        if (savedChart.projectUuid !== projectUuid) {
            throw new ForbiddenError('Chart does not belong to project');
        }

        // An embedded AI agent previews saved charts from its write and source
        // spaces (chat chips, saved answers) as the write actor, the same gate
        // the dashboard tile path applies in checkDashboardChartQueryPermissions.
        // Any other JWT needs a chart token for this chart, or a data app
        // token whose app links it.
        const embedAiAgentWriteActor =
            isJwtUser(account) &&
            isAiAgentContent(account.authentication.data.content) &&
            account.embedWriteContext?.canUseAiAgent === true &&
            getEmbedActorChartSpaceUuids(account).includes(savedChart.spaceUuid)
                ? account.embedWriteUser
                : undefined;

        let access;
        let inheritsFromOrgOrProject;
        if (isJwtUser(account) && !embedAiAgentWriteActor) {
            if (
                !ProjectService.isChartEmbed(account) &&
                account.access.content.type !== 'dataApp'
            ) {
                throw new ForbiddenError();
            }
            await this.permissionsService.checkEmbedPermissions(
                account,
                savedChart.uuid,
            );
            // We pass this access everytime, but we only define the ability
            // rule for this chart only if the JWT is type: 'chart'.
            // Dashboards won't have `access` defined in their abilityRules,
            // so this CASL check will pass for them.
            // TODO: Get all chartUuids for a given dashboard in the middleware.
            //       https://linear.app/lightdash/issue/CENG-110/front-load-available-charts-for-dashboard-requests
            access = [{ chartUuid: savedChart.uuid }];
            const spaceCtx =
                await this.spacePermissionService.getAllSpaceAccessContext(
                    savedChart.spaceUuid,
                );
            inheritsFromOrgOrProject = spaceCtx.inheritsFromOrgOrProject;
        } else {
            const ctx = await this.spacePermissionService.resolveAccess(
                embedAiAgentWriteActor?.userUuid ?? account.user.id,
                {
                    type: 'chart',
                    chartUuid: savedChart.uuid,
                    dashboardUuid: savedChart.dashboardUuid,
                    spaceUuid: savedChart.spaceUuid,
                },
            );
            access = ctx.access;
            inheritsFromOrgOrProject = ctx.inheritsFromOrgOrProject;
        }

        const auditedAbility = this.createAuditedAbility(
            embedAiAgentWriteActor ?? account,
        );
        if (
            auditedAbility.cannot(
                'view',
                subject('SavedChart', {
                    organizationUuid: savedChart.organizationUuid,
                    projectUuid,
                    inheritsFromOrgOrProject,
                    access,
                    metadata: {
                        savedChartUuid: savedChart.uuid,
                        savedChartName: savedChart.name,
                    },
                }),
            ) ||
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: savedChart.organizationUuid,
                    projectUuid,
                    exploreNames: [savedChart.tableName],
                    metadata: {
                        savedChartUuid: savedChart.uuid,
                        savedChartName: savedChart.name,
                        exploreName: savedChart.tableName,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return savedChart;
    }

    async executeAsyncSavedChartQuery({
        account,
        projectUuid,
        chartUuid,
        versionUuid,
        context,
        querySurface,
        invalidateCache,
        limit,
        parameters,
        pivotResults,
        pivotConfiguration: requestedPivotConfiguration,
        filterOverrides,
        schedulerFilters,
        dashboardFilters,
        includeUnpublishedDraft,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: ExecuteAsyncSavedChartQueryArgs): Promise<ApiExecuteAsyncSavedChartQueryResults> {
        assertIsAccountWithOrg(account);
        const storedChart = await this.getViewableSavedChart({
            account,
            projectUuid,
            chartUuid,
            versionUuid,
            includeUnpublishedDraft,
        });
        // Applied to the stored chart so merge queries built from it see the
        // delivery's filters too. The delivery runs as its creator, so this is
        // where a creator who lost explore access stops widening the chart.
        assertCanReplaceChartFilters({
            ability: this.createAuditedAbility(account),
            chart: storedChart,
            schedulerFilters,
        });
        const savedChart = schedulerFilters
            ? {
                  ...storedChart,
                  metricQuery: applyChartFilterOverridesToMetricQuery(
                      storedChart.metricQuery,
                      schedulerFilters,
                  ),
              }
            : storedChart;
        const {
            uuid: savedChartUuid,
            organizationUuid: savedChartOrganizationUuid,
            tableName: savedChartTableName,
            parameters: savedChartParameters,
        } = savedChart;

        const metricQuery = filterOverrides
            ? addFiltersToMetricQuery(savedChart.metricQuery, filterOverrides)
            : savedChart.metricQuery;

        // Fire-and-forget: analytics tracking is non-critical and shouldn't block query execution
        void this.analyticsModel
            .addChartViewEvent(
                savedChartUuid,
                account.isRegisteredUser() ? account.user.id : null,
            )
            .catch((e) =>
                this.logger.warn('Failed to track chart view event', {
                    error: e,
                }),
            );

        const requestParameters: ExecuteAsyncSavedChartRequestParams = {
            context,
            chartUuid,
            versionUuid,
            limit,
            parameters,
            pivotResults,
            pivotConfiguration: requestedPivotConfiguration,
            filters: filterOverrides,
            dashboardFilters,
        };

        const chartVisualization: SavedChartVisualization = {
            chartConfig: savedChart.chartConfig,
            pivotConfig: savedChart.pivotConfig,
            tableConfig: savedChart.tableConfig,
        };

        if (savedChart.merge) {
            const outcome = await this.executeAsyncSavedMergeQuery({
                account,
                projectUuid,
                savedChart,
                merge: savedChart.merge,
                context,
                querySurface,
                invalidateCache,
                mode: AsyncQueryService.getSavedMergeExecutionMode(limit),
                parameters,
                pivotResults,
                pivotConfiguration: requestedPivotConfiguration,
                filterOverrides,
                dashboardFilters,
                userAttributeOverrides,
                intrinsicUserAttributeOverrides,
            });
            return {
                ...AsyncQueryService.assertSavedMergeStarted(outcome),
                chartVisualization,
            };
        }

        const { maxLimit, csvCellsLimit } =
            await resolveOrganizationExportLimits(
                this.organizationSettingsModel,
                this.lightdashConfig.query,
                savedChartOrganizationUuid,
            );

        const limitedMetricQuery = applyMetricQueryLimit(
            metricQuery,
            limit,
            csvCellsLimit,
            maxLimit,
        );

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: savedChartOrganizationUuid,
            project_uuid: projectUuid,
            chart_uuid: chartUuid,
            explore_name: savedChartTableName,
            query_context: context,
        });

        const { explore, userAccessControls: preloadedUserAccessControls } =
            await this.getExploreWithUserAccessControls(
                account,
                projectUuid,
                savedChartTableName,
                savedChartOrganizationUuid,
                true,
                userAttributeOverrides,
            );

        // Dashboard filters (from a data-app tile) are merged once the explore
        // is known so filters targeting fields outside it are dropped silently
        // — mirrors executeAsyncMetricQuery; see ExecuteAsyncSavedChartRequestParams.
        let metricQueryWithLimit = limitedMetricQuery;
        if (dashboardFilters) {
            metricQueryWithLimit = addDashboardFiltersToMetricQuery(
                limitedMetricQuery,
                getDashboardFiltersForExplore(
                    explore,
                    dashboardFilters,
                    limitedMetricQuery.customDimensions,
                ),
                explore,
            );
        }

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
        } = await this.getWarehouseCredentialsWithConnection({
            querySurface,
            context,
            projectUuid,
            binding: { kind: 'explore', exploreName: explore.name },
            userId: account.user.id,
            isRegisteredUser: account.isRegisteredUser(),
            isServiceAccount: account.isServiceAccount(),
            ...getAccountAgentIdentityFacts(account),
        });

        const warehouseSqlBuilder = getSqlBuilderForExplore(
            explore,
            warehouseCredentials,
        );

        // Combine default parameter values, saved chart parameters, and request parameters first
        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            parameters,
            savedChartParameters,
        );

        const { fields } = await this.getMetricQueryFields({
            metricQuery: metricQueryWithLimit,
            explore,
            warehouseSqlBuilder,
            projectUuid,
        });

        const pivotConfiguration =
            requestedPivotConfiguration ??
            (pivotResults
                ? derivePivotConfigurationFromChart(
                      savedChart,
                      metricQueryWithLimit,
                      fields,
                  )
                : undefined);

        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery: metricQueryWithLimit,
            explore,
            warehouseSqlBuilder,
            parameters: combinedParameters,
            projectUuid,
            pivotConfiguration,
            pivotDimensions: savedChart.pivotConfig?.columns,
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
            preloadedUserAccessControls,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        });
        const fieldsWithOverrides = queryComposer.getFields();

        const identityEnabled = await this.isResultIdentityEnabled(account);
        const routingDecision = await this.getPreAggregationRoutingDecision({
            identityEnabled,
            account,
            aiPlan,
            warehouseCredentials,
            metricQuery: metricQueryWithLimit,
            explore,
            context,
            // TODO: allow per-chart preference to bypass pre-aggregate cache
            forceWarehouse: false,
        });

        if (routingDecision.preAggregateMetadata) {
            this.prometheusMetrics?.incrementPreAggregateMatch(
                routingDecision.preAggregateMetadata.hit,
                routingDecision.preAggregateMetadata.reason?.reason,
            );
            this.trackPreAggregateRoutingEvent({
                account,
                projectUuid,
                context,
                exploreName: explore.name,
                routingTarget: routingDecision.target,
                preAggregateMetadata: routingDecision.preAggregateMetadata,
                preAggregationRoute:
                    routingDecision.target === 'pre_aggregate'
                        ? routingDecision.route
                        : undefined,
                chartId: savedChart.uuid,
            });
        }

        this.recordPreAggregateStats({
            projectUuid,
            exploreName: explore.name,
            routingDecision,
            chartUuid: savedChart.uuid,
            dashboardUuid: null,
            queryContext: context,
        });

        const queryTagsWithUserAttributes =
            AsyncQueryService.addUserAttributeQueryTags(
                queryTags,
                queryComposer.getUserAccessControls(),
            );

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid: savedChartOrganizationUuid,
                chart: { uuid: savedChart.uuid },
                context,
                querySurface,
                queryTags: queryTagsWithUserAttributes,
                invalidateCache,
                queryComposer,
                originalColumns: undefined,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
                routingTarget: routingDecision.target,
                identityEnabled,
                ...(routingDecision.target === 'pre_aggregate' && {
                    preAggregationRoute: routingDecision.route,
                }),
            },
            requestParameters,
        );

        return {
            queryUuid,
            cacheMetadata: {
                ...cacheMetadata,
                preAggregate: routingDecision.preAggregateMetadata,
            },
            metricQuery: queryComposer.getMetricQuery(),
            fields: fieldsWithOverrides,
            warnings: queryComposer.getWarnings(),
            parameterReferences: queryComposer.getParameterReferences(),
            usedParametersValues: queryComposer.getUsedParameters(),
            resolvedTimezone: queryComposer.getDisplayTimezone(),
            chartVisualization,
        };
    }

    private async checkDashboardChartQueryPermissions(
        account: Account,
        projectUuid: string,
        savedChartUuid: string,
        space: SpaceSummaryBase,
        // Set when the chart is owned by a dashboard, whose direct grants
        // then cover running it.
        owningDashboardUuid: string | null,
    ) {
        if (isJwtUser(account)) {
            if (
                account.embedWriteUser &&
                getEmbedActorChartSpaceUuids(account).includes(space.uuid)
            ) {
                const auditedAbility = this.createAuditedAbility(
                    account.embedWriteUser,
                );
                await this.assertSavedChartViewAccessForUser(
                    account.embedWriteUser,
                    {
                        organizationUuid: space.organizationUuid,
                        projectUuid,
                        spaceUuid: space.uuid,
                        savedChartUuid,
                    },
                );
                if (
                    auditedAbility.cannot(
                        'view',
                        subject('Project', {
                            organizationUuid: space.organizationUuid,
                            projectUuid,
                            metadata: { savedChartUuid },
                        }),
                    )
                ) {
                    throw new ForbiddenError();
                }
                return;
            }

            await this.permissionsService.checkEmbedPermissions(
                account,
                savedChartUuid,
            );
        } else {
            const auditedAbility = this.createAuditedAbility(account);
            const ctx = await this.spacePermissionService.resolveAccess(
                account.user.id,
                {
                    type: 'chart',
                    chartUuid: savedChartUuid,
                    dashboardUuid: owningDashboardUuid,
                    spaceUuid: space.uuid,
                },
            );

            if (
                auditedAbility.cannot(
                    'view',
                    subject('SavedChart', {
                        organizationUuid: space.organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                        access: ctx.access,
                        metadata: { savedChartUuid },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
        }

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: space.organizationUuid,
                    projectUuid,
                    metadata: { savedChartUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
    }

    private async getJwtDashboardQueryContext(
        account: AnonymousAccount,
        projectUuid: string,
        requestDashboardUuid: string | undefined,
    ): Promise<{
        dashboardUuid: string | undefined;
    }> {
        const { embedWriteUser } = account;
        const writeSpaceUuids = embedWriteUser
            ? getEmbedWriteSpaceUuids(account.authentication.data.writeActions)
            : [];

        if (writeSpaceUuids.length > 0 && requestDashboardUuid) {
            try {
                const dashboard = await this.dashboardModel.getByIdOrSlug(
                    requestDashboardUuid,
                    { projectUuid },
                );

                if (
                    embedWriteUser &&
                    writeSpaceUuids.includes(dashboard.spaceUuid)
                ) {
                    await this.assertDashboardViewAccessForUser(
                        embedWriteUser,
                        dashboard,
                    );
                    return {
                        dashboardUuid: dashboard.uuid,
                    };
                }
            } catch (error) {
                if (!(error instanceof NotFoundError)) {
                    throw error;
                }
            }
        }

        return {
            dashboardUuid:
                account.access.content.type === 'dashboard'
                    ? account.access.content.dashboardUuid
                    : undefined,
        };
    }

    private async applyOpenChartDraft(
        account: Account,
        chart: SavedChartDAO,
    ): Promise<SavedChartDAO> {
        if (isJwtUser(account)) return chart;
        const withDraft = await applyOpenChartDraft(
            this.contentDraftModel,
            account.user.userUuid,
            chart,
            (draftUuid, error) =>
                this.logger.warn(
                    `Ignoring invalid chart draft ${draftUuid} while running its query`,
                    error,
                ),
        );
        // Access follows the published space, not a move the draft holds
        return { ...withDraft, spaceUuid: chart.spaceUuid };
    }

    /** Explores of every metric source, so filters can be resolved per side. */
    private async getMergeSourceExplores({
        account,
        projectUuid,
        organizationUuid,
        mergeQuery,
        preloadedExploresByName,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        mergeQuery: MergeQuery;
        preloadedExploresByName: Record<string, Explore>;
    }): Promise<MergeSourceExplores> {
        const entries = await Promise.all(
            mergeQuery.sources
                .filter(isMergeMetricSource)
                .map(async (source): Promise<[string, Explore]> => [
                    source.id,
                    preloadedExploresByName[source.metricQuery.exploreName] ??
                        (await this.getExplore(
                            account,
                            projectUuid,
                            source.metricQuery.exploreName,
                            organizationUuid,
                        )),
                ]),
        );
        return Object.fromEntries(entries);
    }

    private static getSavedMergeExecutionMode(
        limit: number | null | undefined,
    ): MergeQueryExecutionMode {
        return limit === undefined
            ? { type: 'interactive' }
            : { type: 'export', limit };
    }

    private static getSavedMergeChart(
        savedChart: SavedChartDAO,
        pivotResults: boolean | undefined,
    ): MergeQueryChart | undefined {
        return pivotResults
            ? {
                  chartConfig: savedChart.chartConfig,
                  pivotConfig: savedChart.pivotConfig,
              }
            : undefined;
    }

    private static assertSavedMergeStarted(
        outcome: ApiExecuteAsyncMergeQueryResults,
    ): ApiExecuteAsyncMetricQueryResults {
        if (outcome.outcome === 'refused') {
            throw new ParameterError(
                `This saved merge cannot be run: ${outcome.errors
                    .map((error) => error.message)
                    .join(' ')}`,
                { errors: outcome.errors },
            );
        }
        return outcome.query;
    }

    /**
     * A saved chart's merge on its own page or as a chart delivery. Filter
     * overrides and data-app dashboard filters reach every source that has
     * the field, so the join stays aligned.
     */
    private async executeAsyncSavedMergeQuery({
        account,
        projectUuid,
        savedChart,
        merge,
        context,
        querySurface,
        invalidateCache,
        mode,
        parameters,
        pivotResults,
        pivotConfiguration,
        filterOverrides,
        dashboardFilters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: Pick<
        ExecuteAsyncSavedChartQueryArgs,
        | 'account'
        | 'projectUuid'
        | 'context'
        | 'querySurface'
        | 'invalidateCache'
        | 'parameters'
        | 'pivotResults'
        | 'pivotConfiguration'
        | 'filterOverrides'
        | 'dashboardFilters'
        | 'userAttributeOverrides'
        | 'intrinsicUserAttributeOverrides'
    > & {
        savedChart: SavedChartDAO;
        merge: SavedMergeDefinition;
        mode: MergeQueryExecutionMode;
    }): Promise<ApiExecuteAsyncMergeQueryResults> {
        const baseMergeQuery = buildMergeQueryFromMergeDefinition(
            savedChart.metricQuery,
            merge,
        );
        const exploreBySourceId = await this.getMergeSourceExplores({
            account,
            projectUuid,
            organizationUuid: savedChart.organizationUuid,
            mergeQuery: baseMergeQuery,
            preloadedExploresByName: {},
        });
        const withOverrides = filterOverrides
            ? applyFilterOverridesToMergeQuery({
                  mergeQuery: baseMergeQuery,
                  filterOverrides,
                  exploreBySourceId,
              })
            : baseMergeQuery;
        const { mergeQuery, refusedDashboardFilters } = dashboardFilters
            ? await applyDashboardFiltersToMergeQuery({
                  tileUuid: null,
                  mergeQuery: withOverrides,
                  dashboardFilters,
                  exploreBySourceId,
                  resolveField: this.getMergeFieldResolver(
                      projectUuid,
                      exploreBySourceId,
                  ),
              })
            : { mergeQuery: withOverrides, refusedDashboardFilters: [] };
        if (refusedDashboardFilters.length > 0) {
            throw new ParameterError(
                formatRefusedMergeDashboardFilters(refusedDashboardFilters),
            );
        }
        return this.executeAsyncMergeQuery({
            authority: {
                kind: 'mergedChart',
                run: MergedChartRun.fromLoadedChart({ account, savedChart }),
            },
            account,
            projectUuid,
            mergeQuery,
            context,
            querySurface,
            invalidateCache,
            parameters: { ...savedChart.parameters, ...parameters },
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            mode,
            chart: AsyncQueryService.getSavedMergeChart(
                savedChart,
                pivotResults,
            ),
            pivotConfiguration,
        });
    }

    /** The chart page in view mode: names the saved chart, so its merge runs as saved, never as sent. */
    async executeAsyncSavedChartMergeQuery({
        account,
        projectUuid,
        savedChartUuid,
        includeUnpublishedDraft,
        context,
        querySurface,
        invalidateCache,
        parameters,
        mode,
        pivotResults,
    }: ExecuteAsyncSavedChartMergeQueryArgs): Promise<ApiExecuteAsyncMergeQueryResults> {
        const savedChart = await this.getViewableSavedChart({
            account,
            projectUuid,
            chartUuid: savedChartUuid,
            versionUuid: undefined,
            includeUnpublishedDraft,
        });
        if (!savedChart.merge) {
            throw new ParameterError('This chart has no merge');
        }
        return this.executeAsyncSavedMergeQuery({
            account,
            projectUuid,
            savedChart,
            merge: savedChart.merge,
            context,
            querySurface,
            invalidateCache,
            mode,
            parameters,
            pivotResults,
        });
    }

    private async getDashboardTileParameterLayer({
        dashboardUuid,
        projectUuid,
        organizationUuid,
        appResolved,
        ...tile
    }: Omit<
        Parameters<typeof getDashboardTileParameterLayer>[0],
        'parameterControls' | 'dashboardParameters' | 'userParameterNames'
    > & {
        dashboardUuid: string;
        projectUuid: string;
        organizationUuid: string;
        /** The app resolved this tile's controls (signed-in users, and embeds with parameter interactivity): its values stand as sent */
        appResolved: {
            account: Account;
            parameters: ParametersValuesMap | undefined;
            excludedParameterKeys: string[] | undefined;
        };
    }) {
        const { parameters, spaceUuid, ...config } =
            await this.dashboardModel.getDashboardParameterStateByIdOrSlug(
                dashboardUuid,
                projectUuid,
            );
        const parameterControls = getEnabledParameterControls({ config });
        const controlsEnabled =
            parameterControls !== null ||
            appResolved.excludedParameterKeys !== undefined;
        // Controls require dashboard access; embeds are scoped by their token.
        if (controlsEnabled && appResolved.account.isRegisteredUser()) {
            const ctx = await this.spacePermissionService.resolveAccess(
                appResolved.account.user.id,
                { type: 'dashboard', dashboardUuid, spaceUuid },
            );
            if (
                this.createAuditedAbility(appResolved.account).cannot(
                    'view',
                    subject('Dashboard', {
                        organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject: ctx.inheritsFromOrgOrProject,
                        access: ctx.access,
                        metadata: { dashboardUuid },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    "You don't have access to the space this dashboard belongs to",
                );
            }
        }
        if (
            controlsEnabled &&
            appResolved.excludedParameterKeys !== undefined &&
            (appResolved.account.isRegisteredUser() ||
                (isJwtUser(appResolved.account) &&
                    canEmbedViewerResolveTileParameters(
                        appResolved.account.access.parameters,
                    )))
        ) {
            return {
                dashboardValues: appResolved.parameters ?? {},
                excludedKeys: appResolved.excludedParameterKeys,
            };
        }
        return getDashboardTileParameterLayer({
            ...tile,
            requestParameters:
                parameterControls === null
                    ? tile.requestParameters
                    : appResolved.parameters,
            dashboardParameters: parameters,
            parameterControls,
            userParameterNames:
                parameterControls === null
                    ? []
                    : (await this.projectParametersModel.find(projectUuid)).map(
                          ({ name }) => name,
                      ),
        });
    }

    /** A composer tile's dashboard filters and parameter layer, resolved as for any tile. */
    async getComposerTileContext({
        account,
        projectUuid,
        organizationUuid,
        dashboardUuid,
        tileUuid,
        dashboardFilters,
        chartSavedValues,
        parameters,
        excludedParameterKeys,
    }: {
        account: RegisteredAccount;
        projectUuid: string;
        organizationUuid: string;
        dashboardUuid: string;
        tileUuid: string;
        dashboardFilters: DashboardFilters;
        chartSavedValues: ParametersValuesMap;
        // Undefined: the dashboard's saved parameter state, as for a run with no app state.
        parameters: ParametersValuesMap | undefined;
        excludedParameterKeys: string[] | undefined;
    }): Promise<
        Pick<
            DashboardTileParameterInputs,
            'dashboardValues' | 'excludedKeys'
        > & {
            dashboardFilters: DashboardFilters;
            projectDefinitions: ParameterDefinitions;
        }
    > {
        const [resolvedFilters, layer, projectParameters] = await Promise.all([
            resolveDashboardDateFilters({
                tileUuid,
                dashboardFilters,
                findExploreContainingTable: (tableName) =>
                    this.projectModel.findExploreContainingTable(
                        projectUuid,
                        tableName,
                    ),
            }),
            this.getDashboardTileParameterLayer({
                dashboardUuid,
                projectUuid,
                organizationUuid,
                tileUuid,
                chartSavedValues,
                requestParameters: parameters,
                appResolved: { account, parameters, excludedParameterKeys },
            }),
            this.projectParametersModel.find(projectUuid),
        ]);
        return {
            ...layer,
            dashboardFilters: resolvedFilters,
            projectDefinitions: Object.fromEntries(
                projectParameters.map(({ name, config }) => [name, config]),
            ),
        };
    }

    private getMergeFieldResolver(
        projectUuid: string,
        exploreBySourceId: MergeSourceExplores,
    ): DashboardFieldResolver {
        return createDashboardFieldResolver({
            explores: Object.values(exploreBySourceId),
            findExploreContainingTable: (tableName) =>
                this.projectModel.findExploreContainingTable(
                    projectUuid,
                    tableName,
                ),
        });
    }

    /**
     * A merged chart on a dashboard tile: the tile's dashboard filters are
     * pushed into each source before the join and the chart's own sort rides
     * on the merge. Dashboard sort overrides and date zoom have no
     * merge-level input yet, so they are left unapplied rather than applied
     * to one side only.
     */
    private async executeAsyncDashboardMergeQuery({
        account,
        projectUuid,
        savedChart,
        merge,
        primaryExplore,
        tileUuid,
        dashboardUuid,
        dashboardFilters,
        context,
        querySurface,
        invalidateCache,
        limit,
        parameters,
        excludedParameterKeys,
        pivotResults,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: Pick<
        ExecuteAsyncDashboardChartQueryArgs,
        | 'account'
        | 'projectUuid'
        | 'tileUuid'
        | 'dashboardUuid'
        | 'dashboardFilters'
        | 'context'
        | 'querySurface'
        | 'invalidateCache'
        | 'limit'
        | 'parameters'
        | 'excludedParameterKeys'
        | 'pivotResults'
        | 'userAttributeOverrides'
        | 'intrinsicUserAttributeOverrides'
    > & {
        savedChart: SavedChartDAO;
        merge: SavedMergeDefinition;
        primaryExplore: Explore;
    }): Promise<ApiExecuteAsyncDashboardChartQueryResults> {
        const baseMergeQuery = buildMergeQueryFromMergeDefinition(
            savedChart.metricQuery,
            merge,
        );
        const exploreBySourceId = await this.getMergeSourceExplores({
            account,
            projectUuid,
            organizationUuid: savedChart.organizationUuid,
            mergeQuery: baseMergeQuery,
            preloadedExploresByName: { [primaryExplore.name]: primaryExplore },
        });
        const {
            mergeQuery,
            appliedDashboardFilters,
            appliedDashboardFiltersBySourceId,
            refusedDashboardFilters,
            refusedSourceMappings,
        } = await applyDashboardFiltersToMergeQuery({
            tileUuid,
            mergeQuery: baseMergeQuery,
            dashboardFilters,
            exploreBySourceId,
            resolveField: this.getMergeFieldResolver(
                projectUuid,
                exploreBySourceId,
            ),
        });
        if (refusedDashboardFilters.length > 0) {
            throw new ParameterError(
                formatRefusedMergeDashboardFilters(refusedDashboardFilters),
            );
        }
        if (refusedSourceMappings.length > 0) {
            throw new ParameterError(
                formatRefusedMergeSourceMappings(refusedSourceMappings),
            );
        }
        const chartSavedValues = savedChart.parameters ?? {};
        const tileParameters = await this.getDashboardTileParameterOverrides({
            projectUuid,
            explores: Object.values(exploreBySourceId),
            ...(await this.getDashboardTileParameterLayer({
                dashboardUuid,
                projectUuid,
                organizationUuid: savedChart.organizationUuid,
                tileUuid,
                chartSavedValues,
                requestParameters: parameters,
                appResolved: { account, parameters, excludedParameterKeys },
            })),
            chartSavedValues,
        });
        const outcome = await this.executeAsyncMergeQuery({
            authority: {
                kind: 'mergedChart',
                run: MergedChartRun.fromLoadedChart({ account, savedChart }),
            },
            account,
            projectUuid,
            mergeQuery,
            context,
            querySurface,
            invalidateCache,
            parameters: tileParameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            mode: AsyncQueryService.getSavedMergeExecutionMode(limit),
            chart: AsyncQueryService.getSavedMergeChart(
                savedChart,
                pivotResults,
            ),
        });
        const {
            queryUuid,
            cacheMetadata,
            metricQuery,
            fields,
            parameterReferences,
            usedParametersValues,
            resolvedTimezone,
        } = AsyncQueryService.assertSavedMergeStarted(outcome);
        return {
            queryUuid,
            cacheMetadata,
            metricQuery,
            fields,
            parameterReferences,
            usedParametersValues,
            resolvedTimezone,
            appliedDashboardFilters,
            appliedDashboardFiltersBySourceId,
            dateZoomApplied: false,
        };
    }

    /** A viewer's parameter values and per-tile exclusions, as an embed token allows them */
    static getAccountParameterInputs(
        account: Account,
        parameters: ParametersValuesMap | undefined,
        excludedParameterKeys: string[] | undefined,
    ): {
        parameters: ParametersValuesMap | undefined;
        excludedParameterKeys: string[] | undefined;
    } {
        if (!isJwtUser(account)) return { parameters, excludedParameterKeys };
        return {
            parameters: getEmbedParameterValues(
                account.access.parameters,
                parameters,
            ),
            excludedParameterKeys: getEmbedExcludedParameterKeys(
                account.access.parameters,
                excludedParameterKeys,
            ),
        };
    }

    // Keeps the given values but a dashboard embed token's fixed values win, unless the viewer may change them
    static lockEmbedParameterValues(
        account: Account,
        parameters: ParametersValuesMap | undefined,
    ): ParametersValuesMap | undefined {
        if (!isJwtUser(account) || account.access.content.type !== 'dashboard')
            return parameters;
        return {
            ...parameters,
            ...getEmbedParameterValues(account.access.parameters, parameters),
        };
    }

    async executeAsyncDashboardChartQuery({
        account,
        projectUuid,
        tileUuid,
        chartUuid,
        dashboardUuid,
        dashboardFilters: requestedDashboardFilters,
        dashboardSorts,
        dateZoom: requestedDateZoom,
        context,
        querySurface,
        invalidateCache,
        limit: requestedLimit,
        parameters: requestedParameters,
        excludedParameterKeys: requestedExcludedParameterKeys,
        pivotResults,
        includeUnpublishedDraft,
        sessionTimezone,
        preloadedSavedChart,
        preloadedProjectParameters,
        preloadedDashboard,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: ExecuteAsyncDashboardChartQueryArgs): Promise<ApiExecuteAsyncDashboardChartQueryResults> {
        assertIsAccountWithOrg(account);
        // An embed token can call this route directly, so its parameter rules apply here too
        const { parameters, excludedParameterKeys } =
            AsyncQueryService.getAccountParameterInputs(
                account,
                requestedParameters,
                requestedExcludedParameterKeys,
            );

        const publishedChart =
            preloadedSavedChart ??
            (await this.savedChartModel.get(chartUuid, undefined, {
                projectUuid,
            }));
        const savedChart = includeUnpublishedDraft
            ? await this.applyOpenChartDraft(account, publishedChart)
            : publishedChart;
        const { organizationUuid, projectUuid: savedChartProjectUuid } =
            savedChart;

        if (savedChartProjectUuid !== projectUuid) {
            throw new ForbiddenError('Chart does not belong to project');
        }

        const [space, { explore, userAccessControls }] = await Promise.all([
            this.spaceModel.getSpaceSummary(savedChart.spaceUuid),
            this.getExploreWithUserAccessControls(
                account,
                projectUuid,
                savedChart.tableName,
                organizationUuid,
                true,
                userAttributeOverrides,
            ),
        ]);

        let effectiveDashboardUuid: string | undefined = dashboardUuid;
        let dashboardFilters = requestedDashboardFilters;
        let tileDateZoom = requestedDateZoom;
        let limit = requestedLimit;

        if (isJwtUser(account)) {
            const jwtDashboardContext = await this.getJwtDashboardQueryContext(
                account,
                projectUuid,
                dashboardUuid,
            );
            effectiveDashboardUuid = jwtDashboardContext.dashboardUuid;
            // Tile-scoped filters and controls only hold if the tile shows this chart
            if (effectiveDashboardUuid) {
                const dashboard =
                    preloadedDashboard?.uuid === effectiveDashboardUuid
                        ? preloadedDashboard
                        : await this.dashboardModel.getByIdOrSlug(
                              effectiveDashboardUuid,
                              { projectUuid },
                          );
                const tile = dashboard.tiles.find(
                    ({ uuid }) => uuid === tileUuid,
                );
                if (
                    !tile ||
                    !isDashboardChartTileType(tile) ||
                    tile.properties.savedChartUuid !== savedChart.uuid
                ) {
                    throw new ForbiddenError(
                        'This dashboard tile does not show the requested chart',
                    );
                }
                // Every embed token runs a saved tile under its stored dashboard filters
                const { filters, droppedCount, tileTabUuid } =
                    getEffectiveEmbedDashboardFilters(
                        dashboard,
                        tileUuid,
                        account.access.filtering,
                        requestedDashboardFilters,
                    );
                if (droppedCount > 0) {
                    this.logger.debug(
                        `Stripped ${droppedCount} embed filter override(s) targeting filters locked on tab ${tileTabUuid} or outside allowedFilters (dashboard ${dashboard.uuid})`,
                    );
                }
                dashboardFilters = filters;

                // Row limits and date zoom are viewer controls the token must allow
                if (
                    !this.canEmbedSetTileRowLimit(
                        account,
                        organizationUuid,
                        projectUuid,
                        dashboard.uuid,
                    )
                ) {
                    limit = undefined;
                }
                if (
                    this.createAuditedAbility(account).cannot(
                        'view',
                        subject('Dashboard', {
                            organizationUuid,
                            projectUuid,
                            dateZoom: true,
                        }),
                    )
                ) {
                    tileDateZoom = getSavedTileDateZoom({
                        dashboard,
                        tileUuid,
                        chartConfig: savedChart.chartConfig,
                        explore,
                    });
                }
            }
        }

        if (!effectiveDashboardUuid) {
            throw new ForbiddenError(
                'JWT does not grant access to a dashboard',
            );
        }
        const resolvedDashboardUuid = effectiveDashboardUuid;

        // A live source whose integration refuses date zoom keeps its
        // saved grain, so one zoom never fails its tiles. Direct metric
        // queries still refuse the zoom.
        const dateZoom = isDateZoomRefusedOnExplore(explore)
            ? undefined
            : tileDateZoom;

        await this.checkDashboardChartQueryPermissions(
            account,
            projectUuid,
            savedChart.uuid,
            space,
            savedChart.dashboardUuid,
        );

        // Fire-and-forget: analytics tracking is non-critical and shouldn't block query execution
        void this.analyticsModel
            .addChartViewEvent(
                savedChart.uuid,
                account.isRegisteredUser() ? account.user.id : null,
                resolvedDashboardUuid
                    ? {
                          source: 'dashboard',
                          dashboardUuid: resolvedDashboardUuid,
                      }
                    : undefined,
            )
            .catch((e) =>
                this.logger.warn('Failed to track chart view event', {
                    error: e,
                }),
            );

        const resolvedDashboardFilters = await resolveDashboardDateFilters({
            tileUuid,
            dashboardFilters,
            explore,
            findExploreContainingTable: (tableName) =>
                this.projectModel.findExploreContainingTable(
                    projectUuid,
                    tableName,
                ),
        });

        if (savedChart.merge) {
            return this.executeAsyncDashboardMergeQuery({
                account,
                projectUuid,
                savedChart,
                merge: savedChart.merge,
                primaryExplore: explore,
                tileUuid,
                dashboardUuid: resolvedDashboardUuid,
                dashboardFilters: resolvedDashboardFilters,
                context,
                querySurface,
                invalidateCache,
                limit,
                parameters,
                excludedParameterKeys,
                pivotResults,
                userAttributeOverrides,
                intrinsicUserAttributeOverrides,
            });
        }

        const { metricQuery: metricQueryWithFilters, appliedDashboardFilters } =
            applyDashboardFiltersForTile({
                tileUuid,
                metricQuery: savedChart.metricQuery,
                dashboardFilters: resolvedDashboardFilters,
                explore,
            });

        const validatedDashboardSorts = getValidatedDashboardSorts(
            dashboardSorts,
            metricQueryWithFilters,
        );

        const metricQueryWithDashboardOverrides: MetricQuery = {
            ...metricQueryWithFilters,
            sorts: validatedDashboardSorts ?? savedChart.metricQuery.sorts,
        };

        const { maxLimit, csvCellsLimit } =
            await resolveOrganizationExportLimits(
                this.organizationSettingsModel,
                this.lightdashConfig.query,
                organizationUuid,
            );

        const metricQueryWithLimit = applyMetricQueryLimit(
            metricQueryWithDashboardOverrides,
            limit,
            csvCellsLimit,
            maxLimit,
        );

        const exploreDimensions = getDimensions(explore);

        const metricQueryDimensions = [
            ...metricQueryWithLimit.dimensions,
            ...(metricQueryWithLimit.customDimensions ?? []),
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
            metricQueryWithLimit.metadata = {
                hasADateDimension: {
                    name: hasADateDimension.name,
                    label: hasADateDimension.label,
                    table: hasADateDimension.table,
                },
            };
        }

        const baseQueryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            chart_uuid: chartUuid,
            dashboard_uuid: resolvedDashboardUuid,
            explore_name: explore.name,
            query_context: context,
        });

        // Load project warehouse config once, shared by warehouse credentials and timezone resolution
        const { queryTimezone } =
            await this.projectModel.getProjectWarehouseConfig(projectUuid);
        const projectTimezone =
            queryTimezone ?? this.lightdashConfig.query.timezone ?? 'UTC';

        // Run independent data loads in parallel to minimize Postgres round-trips
        const [
            {
                warehouseCredentials,
                warehouseConnectionUuid,
                connectionRoute,
                aiPlan,
            },
            tileParameterLayer,
            projectParameters,
        ] = await Promise.all([
            this.getWarehouseCredentialsWithConnection({
                querySurface,
                context,
                projectUuid,
                binding: { kind: 'explore', exploreName: explore.name },
                userId: account.user.id,
                isRegisteredUser: account.isRegisteredUser(),
                isServiceAccount: account.isServiceAccount(),
                ...getAccountAgentIdentityFacts(account),
            }),
            this.getDashboardTileParameterLayer({
                dashboardUuid: resolvedDashboardUuid,
                projectUuid,
                organizationUuid: savedChart.organizationUuid,
                tileUuid,
                chartSavedValues: savedChart.parameters ?? {},
                requestParameters: parameters,
                appResolved: { account, parameters, excludedParameterKeys },
            }),
            preloadedProjectParameters ??
                this.projectParametersModel.find(projectUuid),
        ]);

        const warehouseSqlBuilder = getSqlBuilderForExplore(
            explore,
            warehouseCredentials,
        );

        const combinedParameters = await this.resolveDashboardTileParameters({
            projectUuid,
            explore,
            ...tileParameterLayer,
            chartSavedValues: savedChart.parameters ?? {},
            preloadedProjectParameters: projectParameters,
        });

        const requestParameters: ExecuteAsyncDashboardChartRequestParams = {
            tileUuid,
            chartUuid,
            context,
            dashboardUuid: resolvedDashboardUuid,
            dashboardFilters,
            dashboardSorts,
            dateZoom,
            limit,
            parameters: combinedParameters,
        };

        const { fields, dateZoomApplied } = await this.getMetricQueryFields({
            metricQuery: metricQueryWithLimit,
            explore,
            warehouseSqlBuilder,
            projectUuid,
            dateZoom,
            preloadedProjectParameters: projectParameters,
        });

        const pivotConfiguration = pivotResults
            ? derivePivotConfigurationFromChart(
                  savedChart,
                  metricQueryWithLimit,
                  fields,
              )
            : undefined;

        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery: metricQueryWithLimit,
            explore,
            dateZoom,
            warehouseSqlBuilder,
            parameters: combinedParameters,
            projectUuid,
            pivotConfiguration,
            pivotDimensions: savedChart.pivotConfig?.columns,
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
            sessionTimezone,
            preloadedUserAccessControls: userAccessControls,
            preloadedProjectParameters: projectParameters,
            preloadedProjectTimezone: projectTimezone,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        });
        const fieldsWithOverrides = queryComposer.getFields();
        const parameterReferences = queryComposer.getParameterReferences();

        const identityEnabled = await this.isResultIdentityEnabled(account);
        const routingDecision = await this.getPreAggregationRoutingDecision({
            identityEnabled,
            account,
            aiPlan,
            warehouseCredentials,
            metricQuery: metricQueryWithLimit,
            explore,
            context,
            // TODO: allow dashboard-level option to bypass pre-aggregate cache
            forceWarehouse: false,
        });

        if (routingDecision.preAggregateMetadata) {
            this.prometheusMetrics?.incrementPreAggregateMatch(
                routingDecision.preAggregateMetadata.hit,
                routingDecision.preAggregateMetadata.reason?.reason,
            );
            this.trackPreAggregateRoutingEvent({
                account,
                projectUuid,
                context,
                exploreName: explore.name,
                routingTarget: routingDecision.target,
                preAggregateMetadata: routingDecision.preAggregateMetadata,
                preAggregationRoute:
                    routingDecision.target === 'pre_aggregate'
                        ? routingDecision.route
                        : undefined,
                chartId: savedChart.uuid,
                dashboardId: resolvedDashboardUuid,
            });
        }

        this.recordPreAggregateStats({
            projectUuid,
            exploreName: explore.name,
            routingDecision,
            chartUuid: savedChart.uuid,
            dashboardUuid: resolvedDashboardUuid,
            queryContext: context,
        });

        const queryTagsWithUserAttributes =
            AsyncQueryService.addUserAttributeQueryTags(
                baseQueryTags,
                queryComposer.getUserAccessControls(),
            );

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid,
                chart: { uuid: savedChart.uuid },
                context,
                querySurface,
                queryTags: queryTagsWithUserAttributes,
                invalidateCache,
                queryComposer,
                originalColumns: undefined,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
                routingTarget: routingDecision.target,
                identityEnabled,
                ...(routingDecision.target === 'pre_aggregate' && {
                    preAggregationRoute: routingDecision.route,
                }),
            },
            requestParameters,
        );

        return {
            queryUuid,
            cacheMetadata: {
                ...cacheMetadata,
                preAggregate: routingDecision.preAggregateMetadata,
            },
            appliedDashboardFilters,
            metricQuery: queryComposer.getMetricQuery(),
            fields: fieldsWithOverrides,
            parameterReferences,
            usedParametersValues: queryComposer.getUsedParameters(),
            // In effect when a date dimension was overridden, or a grain is selected and
            // the chart references a reserved date-zoom parameter.
            dateZoomApplied:
                dateZoomApplied ||
                (!!dateZoom?.granularity &&
                    hasReservedParameterReference(parameterReferences)),
            resolvedTimezone: queryComposer.getDisplayTimezone(),
        };
    }

    async executeAsyncUnderlyingDataQuery({
        account,
        projectUuid,
        underlyingDataSourceQueryUuid,
        filters,
        underlyingDataItemId,
        context,
        invalidateCache,
        dateZoom,
        limit,
        parameters: requestedParameters,
        sorts,
    }: ExecuteAsyncUnderlyingDataQueryArgs): Promise<ApiExecuteAsyncMetricQueryResults> {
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
                    metadata: {
                        underlyingDataSourceQueryUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const source = await this.queryHistoryModel.get(
            underlyingDataSourceQueryUuid,
            projectUuid,
            account,
        );
        await this.assertCanReadStoredResults(account, projectUuid, source);
        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            source,
        );
        // A dashboard embed drill-down runs with its source query's values, under the token's fixed values
        const parameters =
            isJwtUser(account) && account.access.content.type === 'dashboard'
                ? AsyncQueryService.lockEmbedParameterValues(
                      account,
                      source.requestParameters?.parameters ??
                          requestedParameters,
                  )
                : requestedParameters;

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
        } = await this.getWarehouseCredentialsWithConnection({
            projectUuid,
            binding: {
                kind: 'query',
                queryUuid: underlyingDataSourceQueryUuid,
            },
            userId: account.user.id,
            isRegisteredUser: account.isRegisteredUser(),
            isServiceAccount: account.isServiceAccount(),
            ...getAccountAgentIdentityFacts(account),
            context,
        });

        const { metricQuery, fields: metricQueryFields } = source;

        const { exploreName } = metricQuery;

        const { explore, userAccessControls: preloadedUserAccessControls } =
            await this.getExploreWithUserAccessControls(
                account,
                projectUuid,
                exploreName,
                organizationUuid,
            );
        if (explore.type === ExploreType.API_SOURCE) {
            throw new ParameterError(
                "Underlying data isn't available from live sources: their integrations only return aggregated rows.",
            );
        }

        const warehouseSqlBuilder = getSqlBuilderForExplore(
            explore,
            warehouseCredentials,
        );

        // Combine parameters early so we can filter dimensions by parameter availability
        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            parameters,
        );

        const underlyingDataItem = underlyingDataItemId
            ? metricQueryFields[underlyingDataItemId]
            : undefined;

        const availableTables = getUnderlyingDataAvailableTables(
            explore,
            metricQueryFields,
        );

        const itemShowUnderlyingValues =
            isField(underlyingDataItem) && isMetric(underlyingDataItem)
                ? underlyingDataItem.showUnderlyingValues
                : undefined;

        const baseTableDefault =
            explore.tables[explore.baseTable]?.defaultShowUnderlyingValues;

        const effectiveShowUnderlyingValues =
            itemShowUnderlyingValues ?? baseTableDefault;

        // When using the base table default, scope unqualified names to the base table
        let effectiveShowUnderlyingTable: string | undefined;
        if (itemShowUnderlyingValues !== undefined) {
            effectiveShowUnderlyingTable = isField(underlyingDataItem)
                ? underlyingDataItem.table
                : undefined;
        } else if (baseTableDefault !== undefined) {
            effectiveShowUnderlyingTable = explore.baseTable;
        }

        const hasMissingParameters = (
            field:
                | CompiledDimension
                | CompiledCustomSqlDimension
                | CompiledMetric,
        ) =>
            field.parameterReferences?.some(
                (paramRef) => !combinedParameters[paramRef],
            ) ?? false;

        // Compile custom sql dimensions early so we can filter dimensions by parameter availability
        const compiler = new ExploreCompiler(warehouseSqlBuilder);
        const availableCustomDimensions =
            metricQuery.customDimensions?.reduce<CompiledCustomSqlDimension[]>(
                (acc, dimension) => {
                    try {
                        const compiledCustomDimension =
                            compiler.compileCustomDimension(
                                dimension,
                                explore.tables,
                                Object.keys(combinedParameters),
                            );

                        if (
                            !isCustomBinDimension(compiledCustomDimension) &&
                            !hasMissingParameters(compiledCustomDimension)
                        ) {
                            acc.push(compiledCustomDimension);
                        }
                    } catch (error) {
                        // when custom sql dimension has missing parameters it will fail compilation and we will ignore it
                        // no-op
                    }

                    return acc;
                },
                [],
            ) || [];

        const allDimensions = [
            ...availableCustomDimensions,
            ...getDimensionsWithValidParameters(explore, combinedParameters),
        ];

        const isValidNonCustomDimension = (
            dimension: CustomDimension | CompiledDimension,
        ) => !isCustomDimension(dimension) && !dimension.hidden;

        let validDimensionsCount = 0;
        const availableDimensions = allDimensions.filter((dimension) => {
            const isValid =
                availableTables.has(dimension.table) &&
                (isValidNonCustomDimension(dimension) ||
                    isCustomDimension(dimension));
            const hasExplicitColumnList =
                effectiveShowUnderlyingValues !== undefined;
            const isInExplicitColumnList =
                hasExplicitColumnList &&
                ((effectiveShowUnderlyingValues.includes(dimension.name) &&
                    effectiveShowUnderlyingTable === dimension.table) ||
                    effectiveShowUnderlyingValues.includes(
                        `${dimension.table}.${dimension.name}`,
                    ));

            if (isValid) {
                if (hasExplicitColumnList) {
                    return isInExplicitColumnList;
                }

                validDimensionsCount += 1;
                return (
                    validDimensionsCount <=
                    this.lightdashConfig.query.underlyingDataMaxDimensions
                );
            }
            return false;
        });

        const availableMetrics = getMetricsWithValidParameters(
            explore,
            combinedParameters,
        ).filter((metric) => {
            const isValid = availableTables.has(metric.table) && !metric.hidden;
            const hasExplicitColumnList =
                effectiveShowUnderlyingValues !== undefined;
            const isInExplicitColumnList =
                hasExplicitColumnList &&
                ((effectiveShowUnderlyingValues?.includes(metric.name) &&
                    effectiveShowUnderlyingTable === metric.table) ||
                    effectiveShowUnderlyingValues?.includes(
                        `${metric.table}.${metric.name}`,
                    ));
            if (isValid) {
                // If there is no explicit column list, we DON'T show all metrics
                return hasExplicitColumnList ? isInExplicitColumnList : false;
            }
            return false;
        });

        const requestParameters: ExecuteAsyncUnderlyingDataRequestParams = {
            context,
            underlyingDataSourceQueryUuid,
            filters,
            underlyingDataItemId,
            sorts,
        };

        const baseQueryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            explore_name: exploreName,
            query_context: context,
        });

        // An embed token cannot drop the row filters its source query ran with
        const underlyingDataFilters = isJwtUser(account)
            ? addFiltersToMetricQuery(
                  {
                      ...metricQuery,
                      filters: { dimensions: metricQuery.filters?.dimensions },
                  },
                  filters,
              ).filters
            : filters;

        const underlyingDataMetricQuery: MetricQuery = {
            exploreName,
            dimensions: availableDimensions.map(getItemId),
            customDimensions: availableCustomDimensions,
            filters: underlyingDataFilters,
            metrics: availableMetrics.map(getItemId),
            sorts: sorts ?? [],
            limit: 500,
            tableCalculations: [],
            additionalMetrics: [],
            timezone: metricQuery.timezone,
        };

        const { maxLimit, csvCellsLimit } =
            await resolveOrganizationExportLimits(
                this.organizationSettingsModel,
                this.lightdashConfig.query,
                organizationUuid,
            );

        const underlyingDataMetricQueryWithLimit = applyMetricQueryLimit(
            underlyingDataMetricQuery,
            limit,
            csvCellsLimit,
            maxLimit,
        );

        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery: underlyingDataMetricQueryWithLimit,
            explore,
            dateZoom,
            warehouseSqlBuilder,
            parameters: combinedParameters,
            projectUuid,
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
            // PROD-880: rewrite WHERE LHS to zoom grain (safe here — filters are click-only)
            applyDateZoomToFilters: true,
            underlyingDataMetricId: underlyingDataItemId,
            preloadedUserAccessControls,
        });

        const queryTagsWithUserAttributes =
            AsyncQueryService.addUserAttributeQueryTags(
                baseQueryTags,
                queryComposer.getUserAccessControls(),
            );

        const { queryUuid: underlyingDataQueryUuid, cacheMetadata } =
            await this.executeAsyncQuery(
                {
                    account,
                    projectUuid,
                    organizationUuid,
                    context,
                    queryTags: queryTagsWithUserAttributes,
                    invalidateCache,
                    queryComposer,
                    originalColumns: undefined,
                    warehouseCredentials,
                    agentIdentity: aiPlan?.agentIdentity ?? null,
                    inheritedFromProjectUuid:
                        aiPlan?.identity === 'ai_service_account'
                            ? aiPlan.inheritedFromProjectUuid
                            : null,
                    aiPrincipalUuid: getAiExecutionCredentialUuid(
                        aiPlan ?? null,
                    ),
                    warehouseConnectionUuid,
                    connectionRoute,
                },
                requestParameters,
            );

        return {
            queryUuid: underlyingDataQueryUuid,
            cacheMetadata,
            metricQuery: queryComposer.getMetricQuery(),
            fields: queryComposer.getFields(),
            warnings: queryComposer.getWarnings(),
            parameterReferences: queryComposer.getParameterReferences(),
            usedParametersValues: queryComposer.getUsedParameters(),
            resolvedTimezone: queryComposer.getDisplayTimezone(),
        };
    }

    async executeAsyncSqlQuery({
        account,
        projectUuid,
        sql,
        context,
        querySurface,
        invalidateCache,
        pivotConfiguration,
        limit,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        warehouseConnectionUuid: requestedConnectionUuid,
        authority = REQUEST_AUTHORITY,
    }: ExecuteAsyncSqlQueryArgs): Promise<ApiExecuteAsyncSqlQueryResults> {
        const { organizationUuid, provisioningSource } =
            await this.projectModel.getSummary(projectUuid);

        switch (authority.kind) {
            case 'composer':
                // Runs its author's stored SQL, as a saved SQL chart tile does
                authority.binding.assertExecution(account, projectUuid);
                break;
            case 'request':
                if (
                    this.createAuditedAbility(account).cannot(
                        'manage',
                        subject('SqlRunner', {
                            organizationUuid,
                            projectUuid,
                        }),
                    )
                ) {
                    throw new ForbiddenError();
                }
                break;
            default:
                return assertUnreachable(authority, 'Unknown query authority');
        }

        if (provisioningSource === 'analytics') {
            throw new ForbiddenError(
                'SQL Runner is unavailable for managed analytics projects',
            );
        }

        // Agent-run SQL is additionally constrained to the project's agent SQL
        // scope. AI, MCP, and OAuth query-source execution lands here, so this
        // is the shared enforcement point. The human SQL Runner is not scoped.
        if (isAgentScopedQueryContext(context, account.authentication.type)) {
            const sqlScope =
                await this.projectModel.getAgentSqlScope(projectUuid);
            const violations = findSqlScopeViolations(sql, sqlScope);
            if (violations.length > 0 && sqlScope) {
                this.logger.warn('Blocked out-of-scope agent SQL', {
                    projectUuid,
                    context,
                    references: violations.map((v) => v.reference),
                });
                throw new ForbiddenError(
                    formatSqlScopeError(violations, sqlScope),
                );
            }
        }

        // Combine default parameter values with request parameters first
        const combinedParameters = await this.combineParameters(
            projectUuid,
            undefined,
            parameters,
        );

        // `FROM live.<table>` on a live source runs as that source's live query, not on the warehouse
        const liveExploreName =
            authority.kind === 'request'
                ? await this.findLiveSqlExploreName(projectUuid, sql)
                : null;
        if (liveExploreName) {
            // A chart's pivot runs as a saved SQL chart's does
            if (pivotConfiguration) {
                const { appliedDashboardFilters: _, ...liveResult } =
                    await this.executeLiveSqlChartQuery({
                        account,
                        projectUuid,
                        organizationUuid,
                        exploreName: liveExploreName,
                        sql,
                        pivotConfiguration,
                        context,
                        querySurface,
                        invalidateCache,
                        limit,
                        parameters: combinedParameters,
                        userAttributeOverrides,
                        intrinsicUserAttributeOverrides,
                    });
                return liveResult;
            }
            const { resolvedSql, parameterReferences } =
                await this.resolveLiveSqlReferences({
                    account,
                    sql,
                    parameters: combinedParameters,
                    userAttributeOverrides,
                    intrinsicUserAttributeOverrides,
                });
            const { metricQuery, ...liveSql } = await compileLiveSql({
                sql: resolvedSql,
                // Compiled against what this user can see, so a refusal names no hidden field
                explore: (
                    await this.getExploreWithUserAccessControls(
                        account,
                        projectUuid,
                        liveExploreName,
                        organizationUuid,
                        true,
                        userAttributeOverrides,
                    )
                ).explore,
                limit,
            });
            const result = await this.executeAsyncMetricQuery({
                account,
                projectUuid,
                context,
                querySurface,
                invalidateCache,
                parameters,
                userAttributeOverrides,
                intrinsicUserAttributeOverrides,
                metricQuery,
                liveSql,
            });
            return {
                queryUuid: result.queryUuid,
                cacheMetadata: result.cacheMetadata,
                parameterReferences,
                usedParametersValues: Object.fromEntries(
                    parameterReferences.flatMap((name) =>
                        Object.hasOwn(combinedParameters, name)
                            ? [[name, combinedParameters[name]]]
                            : [],
                    ),
                ),
                resolvedTimezone: null,
            };
        }

        if (
            requestedConnectionUuid !== undefined &&
            requestedConnectionUuid !== null &&
            (await this.projectModel.getConnectionRoute(projectUuid, {
                kind: 'connection',
                warehouseConnectionUuid: requestedConnectionUuid,
            })) !== 'multi'
        ) {
            throw new ParameterError(
                'A SQL query can name a connection only in a project with multiple connections',
            );
        }

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
            queryTags,
            queryComposer,
            originalColumns,
            parameterReferences,
            usedParameters,
        } = await this.prepareSqlChartAsyncQueryArgs({
            account,
            context,
            querySurface,
            projectUuid,
            organizationUuid,
            sql,
            limit,
            parameters: combinedParameters,
            pivotConfiguration,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            requestedConnectionUuid,
            // A composer tile's SQL node applies its column targets, as a SQL chart tile does
            ...(authority.kind === 'composer' && {
                dashboardFilters: authority.binding.dashboardFilters,
                tileUuid: authority.binding.stamp.tileUuid ?? undefined,
            }),
        });

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid,
                queryTags,
                context,
                querySurface,
                queryComposer,
                originalColumns,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
                composerChartSource: getComposerChartSource(authority),
            },
            {
                sql,
                limit,
                pivotConfiguration,
                invalidateCache,
                parameters: combinedParameters,
                context,
            },
        );

        return {
            queryUuid,
            cacheMetadata,
            parameterReferences,
            usedParametersValues: usedParameters,
            resolvedTimezone: null,
        };
    }

    private async estimateQueryCostWithCredentials({
        account,
        organizationUuid,
        projectUuid,
        context,
        sql,
        warehouseCredentials,
        aiPlan,
        warehouseConnectionUuid,
        connectionRoute,
    }: {
        account: Account;
        organizationUuid: string;
        projectUuid: string;
        context: QueryExecutionContext;
        sql: string;
        warehouseCredentials: ResolvedWarehouseCredentials;
        aiPlan: AiExecutionPlan | null;
        warehouseConnectionUuid: string | null;
        connectionRoute: ConnectionRouteWithOriginal | null;
    }): Promise<QueryCostEstimate> {
        const settings = getQueryCostEstimateSettings(warehouseCredentials);
        const telemetry = {
            source: getInteractiveQueryCostEstimateSource(context),
            projectUuid,
            organizationUuid,
        };
        const base = {
            ...telemetry,
            warehouseType: warehouseCredentials.type,
            thresholdBytes: settings?.confirmEstimatedBytesAbove ?? null,
        };
        if (!settings?.estimateQueryBytes) {
            this.recordInteractiveQueryCostEstimate(
                account,
                unavailableInteractiveEstimateRecord(base),
            );
            return { status: 'unavailable' };
        }
        let result: QueryEstimateResult;
        try {
            result = await this.warehouseClientFactory.withWarehouseClient(
                {
                    kind: 'resolved',
                    projectUuid,
                    credentials: warehouseCredentials,
                    aiPlan,
                    warehouseConnectionUuid,
                    connectionRoute,
                },
                connectionContextFromAccount(account, {
                    organizationUuid,
                    queryContext: context,
                }),
                ({ warehouseClient }) =>
                    this.queryEstimateCache.estimate(
                        warehouseClient,
                        {
                            sql,
                            tags: withAgentMarkerTag({
                                user_uuid: account.user.id,
                                organization_uuid: organizationUuid,
                                project_uuid: projectUuid,
                                query_context: context,
                            }),
                        },
                        telemetry,
                    ),
            );
        } catch (error) {
            result = { kind: 'failed', error, dryRunDurationMs: null };
        }
        if (result.kind === 'unavailable') {
            this.recordInteractiveQueryCostEstimate(
                account,
                unavailableInteractiveEstimateRecord(base),
            );
            return { status: 'unavailable' };
        }
        if (result.kind === 'failed') {
            const { error } = result;
            this.recordInteractiveQueryCostEstimate(account, {
                ...base,
                outcome: 'error',
                cache: result.dryRunDurationMs === null ? 'none' : 'miss',
                dryRunDurationMs: result.dryRunDurationMs,
                estimatedBytes: null,
                requiresConfirmation: null,
                error,
            });
            if (
                error instanceof WarehouseQueryError ||
                error instanceof WarehouseConnectionError
            ) {
                return { status: 'error', message: getErrorMessage(error) };
            }
            throw error;
        }
        const { totalBytesProcessed } = result.estimate;
        const { confirmEstimatedBytesAbove } = settings;
        const requiresConfirmation =
            confirmEstimatedBytesAbove !== null &&
            totalBytesProcessed > confirmEstimatedBytesAbove;
        this.recordInteractiveQueryCostEstimate(account, {
            ...base,
            outcome: 'ok',
            cache: result.cacheHit ? 'hit' : 'miss',
            dryRunDurationMs: result.dryRunDurationMs,
            estimatedBytes: totalBytesProcessed,
            requiresConfirmation,
            error: null,
        });
        return {
            status: 'estimated',
            totalBytesProcessed,
            confirmEstimatedBytesAbove,
            requiresConfirmation,
        };
    }

    private recordInteractiveQueryCostEstimate(
        account: Account,
        record: InteractiveQueryCostEstimateRecord,
    ): void {
        this.queryEstimateCache.record(record);
        this.analytics.trackAccount(
            account,
            buildQueryCostEstimateCompletedEvent(record),
        );
    }

    /**
     * Dry-run estimate of the SQL a metric query would run, for the explorer.
     * Mirrors executeAsyncMetricQuery's authorization and compilation.
     */
    async estimateAsyncMetricQuery({
        account,
        projectUuid,
        metricQuery,
        parameters,
        pivotConfiguration,
        dateZoom,
        usePreAggregateCache,
    }: EstimateAsyncMetricQueryArgs): Promise<QueryCostEstimate> {
        assertIsAccountWithOrg(account);
        const context = QueryExecutionContext.EXPLORE;
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
                'view',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                    exploreNames: [metricQuery.exploreName],
                    metadata: { exploreName: metricQuery.exploreName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        await this.assertCustomSqlAuthorizedForQuery({
            account,
            projectUuid,
            organizationUuid,
            exploreName: metricQuery.exploreName,
            metricQuery,
        });

        const [
            { explore, userAccessControls },
            {
                warehouseCredentials,
                warehouseConnectionUuid,
                connectionRoute,
                aiPlan,
            },
        ] = await Promise.all([
            this.getExploreForMetricQueryExecution({
                account,
                projectUuid,
                exploreName: metricQuery.exploreName,
                organizationUuid,
            }),
            this.getWarehouseCredentialsWithConnection({
                context,
                projectUuid,
                binding: {
                    kind: 'explore',
                    exploreName: metricQuery.exploreName,
                },
                userId: account.user.id,
                isRegisteredUser: account.isRegisteredUser(),
                isServiceAccount: account.isServiceAccount(),
                ...getAccountAgentIdentityFacts(account),
            }),
        ]);
        const estimateSettings =
            getQueryCostEstimateSettings(warehouseCredentials);
        const unavailableRecord = unavailableInteractiveEstimateRecord({
            source: 'explorer',
            projectUuid,
            organizationUuid,
            warehouseType: warehouseCredentials.type,
            thresholdBytes:
                estimateSettings?.confirmEstimatedBytesAbove ?? null,
        });
        if (estimateSettings === null) {
            this.recordInteractiveQueryCostEstimate(account, unavailableRecord);
            return { status: 'unavailable' };
        }

        const routingDecision = await this.getPreAggregationRoutingDecision({
            account,
            aiPlan,
            warehouseCredentials,
            metricQuery,
            explore,
            context,
            forceWarehouse: usePreAggregateCache === false,
        });
        // Pre-aggregate hits are served without scanning the warehouse.
        if (routingDecision.target !== 'warehouse') {
            this.recordInteractiveQueryCostEstimate(account, unavailableRecord);
            return { status: 'unavailable' };
        }

        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery,
            dateZoom,
            explore,
            warehouseSqlBuilder: getSqlBuilderForExplore(
                explore,
                warehouseCredentials,
            ),
            parameters: await this.combineParameters(
                projectUuid,
                explore,
                parameters,
            ),
            projectUuid,
            pivotConfiguration,
            context,
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
            preloadedUserAccessControls: userAccessControls,
        });

        return this.estimateQueryCostWithCredentials({
            account,
            organizationUuid,
            projectUuid,
            context,
            sql: queryComposer.getSql({
                columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
            }),
            warehouseCredentials,
            aiPlan,
            warehouseConnectionUuid,
            connectionRoute,
        });
    }

    /**
     * Dry-run estimate of a SQL runner query. Mirrors executeAsyncSqlQuery's
     * authorization and SQL wrapping.
     */
    async estimateAsyncSqlQuery({
        account,
        projectUuid,
        sql,
        limit,
        parameters,
        warehouseConnectionUuid: requestedConnectionUuid,
    }: EstimateAsyncSqlQueryArgs): Promise<QueryCostEstimate> {
        const context = QueryExecutionContext.SQL_RUNNER;
        const { organizationUuid, provisioningSource } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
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

        // Column discovery runs the user's SQL, so check the setting first
        const { warehouseCredentials: connectionCredentials } =
            await this.warehouseClientFactory.resolveWarehouseCredentials(
                {
                    kind: 'binding',
                    projectUuid,
                    binding: {
                        kind: 'connection',
                        warehouseConnectionUuid:
                            requestedConnectionUuid ?? null,
                    },
                },
                connectionContextFromAccount(account, {
                    organizationUuid,
                    queryContext: context,
                }),
            );
        if (
            !getQueryCostEstimateSettings(connectionCredentials)
                ?.estimateQueryBytes
        ) {
            return { status: 'unavailable' };
        }

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
            queryComposer,
        } = await this.prepareSqlChartAsyncQueryArgs({
            account,
            context,
            projectUuid,
            organizationUuid,
            sql,
            limit,
            parameters: await this.combineParameters(
                projectUuid,
                undefined,
                parameters,
            ),
            requestedConnectionUuid,
        });

        return this.estimateQueryCostWithCredentials({
            account,
            organizationUuid,
            projectUuid,
            context,
            sql: queryComposer.getSql({
                columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
            }),
            warehouseCredentials,
            aiPlan: aiPlan ?? null,
            warehouseConnectionUuid,
            connectionRoute,
        });
    }

    /**
     * Validates and authorizes a compose query's references at submit time:
     * well-formed table names and query uuids, and each referenced query
     * authorized with the same current access and entitlement checks used
     * when fetching its results by uuid. The referenced query does NOT need to
     * be finished — waiting for results happens in the background execution
     * phase (waitForQueryReferences).
     */
    private async authorizeQueryReferences({
        account,
        projectUuid,
        references,
        context,
        querySurface,
    }: {
        account: Account;
        projectUuid: string;
        references: Record<string, string>;
        context: QueryExecutionContext;
        querySurface?: QuerySurface;
    }): Promise<AgentIdentityClaim | null> {
        const validTableName = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;
        const validUuid =
            /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

        const MAX_REFERENCES = 20;
        if (Object.keys(references).length > MAX_REFERENCES) {
            throw new ParameterError(
                `Too many references: maximum allowed is ${MAX_REFERENCES}`,
            );
        }

        for (const [tableName, queryUuid] of Object.entries(references)) {
            if (!validTableName.test(tableName)) {
                throw new ParameterError(
                    `Invalid reference table name "${tableName}": use letters, digits and underscores, starting with a letter or underscore`,
                );
            }
            if (!validUuid.test(queryUuid)) {
                throw new ParameterError(
                    `Invalid query uuid "${queryUuid}" for reference "${tableName}"`,
                );
            }
        }
        const project = await this.projectModel.getSummary(projectUuid);
        const queries = await Promise.all(
            [...new Set(Object.values(references))].map(async (queryUuid) => {
                const queryHistory = await this.getSubmissionQueryHistory(
                    account,
                    projectUuid,
                    queryUuid,
                );
                await this.throwIfCannotReadQueryHistory(
                    account,
                    projectUuid,
                    project,
                    queryHistory,
                );
                return queryHistory;
            }),
        );
        const connectionContext = connectionContextFromAccount(account, {
            organizationUuid: project.organizationUuid,
            queryContext: context,
            surface:
                querySurface === undefined
                    ? undefined
                    : connectionSurfaceFromQuerySurface(querySurface, context),
        });
        let agentIdentity: AgentIdentityClaim | null = null;
        await this.assertCanReadStoredResultsForQueries(
            account,
            projectUuid,
            queries,
            buildResultReader(account, context, querySurface ?? null),
            null,
            false,
            false,
            false,
            false,
            {},
            {
                evaluation: {
                    kind: 'query',
                    surface: querySurfaceFromConnectionSurface(
                        connectionContext.actor.surface,
                    ),
                },
                queryContext: context,
                onIdentityEnabled: () => {
                    agentIdentity = buildQueryAgentIdentity(
                        account,
                        context,
                        querySurface ?? null,
                    );
                },
            },
        );
        return agentIdentity;
    }

    /**
     * Waits for every referenced query to complete and returns what each one
     * produced, keyed by the table name it is exposed under. This is the
     * whole of pipeline orchestration: a query that reads another query's
     * results starts once those results exist, and fails if the referenced
     * query fails. References must already be authorized
     * (authorizeQueryReferences).
     */
    /**
     * References were authorized against the submitting account at submit;
     * the wait reads them by uuid alone, so a worker with no session can run
     * it.
     */
    private async waitForQueryReferences({
        projectUuid,
        references,
        labelByTable,
        startOnCompletion = false,
    }: {
        projectUuid: string;
        references: Record<string, string>;
        labelByTable: Record<string, string>;
        startOnCompletion?: boolean;
    }): Promise<Record<string, QueryHistory>> {
        const queries = new Map<string, Promise<QueryHistory>>();
        const completed = await Promise.all(
            Object.entries(references).map(async ([tableName, queryUuid]) => {
                try {
                    let pending = queries.get(queryUuid);
                    if (!pending) {
                        pending = startOnCompletion
                            ? this.waitForAnnouncedQuery(queryUuid, projectUuid)
                            : this.queryHistoryModel.pollForQueryCompletion({
                                  queryUuid,
                                  account: null,
                                  projectUuid,
                                  timeoutMs:
                                      AsyncQueryService.REFERENCE_WAIT_TIMEOUT_MS,
                              });
                        queries.set(queryUuid, pending);
                    }
                    const queryHistory = await pending;
                    return [tableName, queryHistory] as const;
                } catch (e) {
                    // The message names what the user knows; the uuid goes to the log
                    const label = labelByTable[tableName];
                    this.logger.info(
                        `Referenced query ${queryUuid} (${tableName}) did not complete: ${getErrorMessage(
                            e,
                        )}`,
                    );
                    const error = new ParameterError(
                        `${
                            label ?? `Referenced query "${tableName}"`
                        } did not complete: ${getErrorMessage(e)}`,
                    );
                    error.cause = e;
                    // The referenced query's own failure is the one to report
                    throw markAlreadyReported(error);
                }
            }),
        );
        // A join or SQL over a live result cut off at its integration's cap
        // would count and match only the rows read, so it needs every row. A
        // result cut at the node's own limit is the top rows it asked for.
        completed.forEach(([tableName, queryHistory]) => {
            const truncated = getTruncatedLiveResultNotice(
                queryHistory.liveResultNotices,
            );
            if (truncated && truncated.rowCount >= truncated.maxRows) {
                throw refuseLiveQuery(
                    'live_source.refused.row_limit',
                    `${
                        labelByTable[tableName] ?? `"${tableName}"`
                    } returned only its first ${truncated.rowCount.toLocaleString(
                        'en-US',
                    )} rows, and a query built on it needs every row. Add filters or remove a dimension so it returns fewer rows.`,
                );
            }
        });
        return Object.fromEntries(completed);
    }

    /** Polls as usual, and reads the row early once its completion is announced. */
    private async waitForAnnouncedQuery(
        queryUuid: string,
        projectUuid: string,
    ): Promise<QueryHistory> {
        const settled = new AbortController();
        const poll = () =>
            this.queryHistoryModel.pollForQueryCompletion({
                queryUuid,
                account: null,
                projectUuid,
                timeoutMs: AsyncQueryService.REFERENCE_WAIT_TIMEOUT_MS,
                abortSignal: settled.signal,
            });
        const completion = Promise.withResolvers<void>();
        const unsubscribe = this.queryCompletionNotifier.subscribe(
            queryUuid,
            completion.resolve,
        );
        try {
            return await Promise.race([poll(), completion.promise.then(poll)]);
        } finally {
            unsubscribe();
            settled.abort();
        }
    }

    /**
     * Builds one CTE per completed reference so the user SQL can select from
     * semantically-named tables: {"orders": "<queryUuid>"} exposes that
     * query's results as `orders`. Also returns the result file each CTE
     * reads, which is the whole of what a scoped session may reach.
     */
    private buildQueryReferenceCtes(
        queryHistoryByTableName: Record<string, QueryHistory>,
    ): BoundDuckdbQueryReferences {
        const bound = Object.entries(queryHistoryByTableName).map(
            ([tableName, queryHistory]) => {
                if (
                    queryHistory.resultsExpiresAt &&
                    queryHistory.resultsExpiresAt < new Date()
                ) {
                    throw new ResultsExpiredError();
                }

                if (!queryHistory.resultsFileName) {
                    throw new NotFoundError(
                        `Result file not found for query ${queryHistory.queryUuid}`,
                    );
                }

                const storageClient = this.getResultsStorageClientForContext(
                    queryHistory.context,
                );
                const bucket = storageClient.configuration?.bucket;
                if (!storageClient.isEnabled || !bucket) {
                    throw new S3Error('S3 is not enabled');
                }

                const key = S3ResultsFileStorageClient.sanitizeFileExtension(
                    queryHistory.resultsFileName,
                );
                const resultFileUri = `s3://${bucket}/${key}`;
                // A result with no rows recorded no columns, because they
                // come from the first batch the warehouse sends. Its fields
                // still say what the file's columns are; without them the
                // read infers none from the empty file and the join cannot
                // bind the key.
                const columns =
                    Object.keys(queryHistory.columns ?? {}).length === 0 &&
                    queryHistory.totalRowCount === 0
                        ? getColumnsFromItemsMap(queryHistory.fields)
                        : queryHistory.columns;
                const select = getJsonlReferenceSelect(resultFileUri, columns);

                return {
                    referenceCte: `${quoteDuckdbIdentifier(tableName)} AS (${select})`,
                    resultFileUri,
                    resultFile: { tableName, key, columns, storageClient },
                };
            },
        );
        const credentialUuids = Object.values(queryHistoryByTableName).map(
            (history) => history.requestParameters?.aiSignInCredentialUuid,
        );
        const credentialUuid = credentialUuids[0];
        return {
            referenceCtes: bound.map(({ referenceCte }) => referenceCte),
            resultFileUris: bound.map(({ resultFileUri }) => resultFileUri),
            resultFiles: bound.map(({ resultFile }) => resultFile),
            ...(credentialUuids.some(Boolean) ? { hasAgentResults: true } : {}),
            ...(credentialUuid &&
            credentialUuids.every((uuid) => uuid === credentialUuid)
                ? { aiSignInCredentialUuid: credentialUuid }
                : {}),
        };
    }

    /**
     * Runs raw SQL directly on the compose engine and streams results
     * through the standard async query pipeline, so results are polled with
     * getAsyncQueryResults like any other async query.
     *
     * The references map ({"orders": "<queryUuid>"}) exposes previous
     * queries' results files as named tables, gated by the exact access
     * checks of the results-by-uuid endpoint. Direct file access
     * (read_parquet, read_json, ...) in the user SQL is rejected, so
     * referenced results are the only data this endpoint can reach — which
     * is why run-queries access (interactive viewer and up) suffices.
     *
     * Threat model: the user authors the whole statement by design, so SQL
     * injection in the classic sense does not apply — the boundaries are
     * which data the statement can reach and what statement kinds run. The
     * textual file-access block on the raw SQL is backed by execution-time
     * validation inside the DuckDB client, which parses the final statement
     * with DuckDB itself (extractStatements) and rejects multiple
     * statements, non-SELECT statement types, and blocked functions;
     * escaping the CTE wrapper still lands inside that same sandbox on a
     * hardened instance (no extension autoload, no attach/install).
     */
    async executeAsyncComposeSqlQuery({
        account,
        projectUuid,
        sql,
        context,
        querySurface,
        limit,
        references,
        parameters,
        pivotConfiguration,
        invalidateCache,
        authority = REQUEST_AUTHORITY,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: ExecuteAsyncComposeSqlQueryArgs): Promise<ApiExecuteAsyncSqlQueryResults> {
        await this.assertCanRunComposeQueries(
            account,
            projectUuid,
            authority,
            'Fusion queries are not enabled',
        );

        // User SQL runs on a session whose credentials reach only the results
        // it references, so a query that references nothing has nothing to
        // run on: it is refused rather than given the whole bucket
        if (references === undefined || Object.keys(references).length === 0) {
            throw new ParameterError(
                'SQL on the fusion query engine must reference at least one query result. Run SQL against the warehouse in the SQL runner instead.',
            );
        }

        const { queryUuid } = await this.executeAsyncDuckdbSourceQuery({
            account,
            projectUuid,
            sql,
            context,
            querySurface,
            limit,
            references,
            parameters,
            pivotConfiguration,
            invalidateCache,
            authority,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            plan: {
                columns: { mode: 'discover' },
                engine: 'scopedToReferencedResults',
                guard: null,
                referenceLabels: {},
            },
        });

        return {
            queryUuid,
            cacheMetadata: { cacheHit: false },
            parameterReferences: [],
            usedParametersValues: {},
            resolvedTimezone: null,
        };
    }

    /** The compose flag, and the ability that gates running a metric query from the explorer. */
    private async assertCanRunComposeQueries(
        account: Account,
        projectUuid: string,
        authority: RequestAuthority | ComposerAuthority,
        disabledMessage: string,
    ): Promise<void> {
        assertIsAccountWithOrg(account);
        switch (authority.kind) {
            case 'composer':
                // The author's Explore access was checked at save; per-source switches still apply
                authority.binding.assertExecution(account, projectUuid);
                return;
            case 'request':
                break;
            default:
                assertUnreachable(authority, 'Unknown query authority');
        }
        const { enabled } = await this.featureFlagModel.get({
            user: {
                userUuid: account.user.id,
                organizationUuid: account.organization.organizationUuid,
            },
            featureFlagId: FeatureFlags.ComposeSqlRunner,
        });
        if (!enabled) {
            throw new ForbiddenError(disabledMessage);
        }
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        // Interactive viewers and up, but not plain viewers
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Explore', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
    }

    /** Python queries run for at most this long inside the sandbox. */
    static readonly PYTHON_RUN_TIMEOUT_MS = 5 * 60 * 1000;

    private traceComposerQueryStage<S extends ComposerQuerySource, T>(
        source: S,
        stage: ComposerQueryStage<S>,
        options: Parameters<typeof traceComposerQueryStage>[3],
        fn: (span: TraceSpan) => Promise<T>,
    ): Promise<T> {
        return traceComposerQueryStage(
            this.prometheusMetrics,
            source,
            stage,
            options,
            fn,
        );
    }

    private getPythonSandboxRunner(): PythonSandboxRunner {
        this.pythonSandboxRunner ??= new PythonSandboxRunner({
            lightdashConfig: this.lightdashConfig,
            logger: this.logger,
            metrics: this.prometheusMetrics ?? null,
        });
        return this.pythonSandboxRunner;
    }

    /**
     * Runs python `run(inputs, params)` over other queries' results in a
     * sandbox and streams the returned DataFrame through the standard async
     * query pipeline, so results are polled with getAsyncQueryResults like
     * any other async query. Mirrors executeAsyncComposeSqlQuery: the same
     * flag, the same ability, the same reference authorization. The sandbox
     * holds no credentials and has no egress; the referenced result files
     * are pushed in and the one result file is read back and re-validated
     * here before it is written as a result.
     */
    async executeAsyncPythonQuery({
        account,
        projectUuid,
        code,
        context,
        querySurface,
        limit,
        references,
        parameters,
        invalidateCache,
        authority = REQUEST_AUTHORITY,
    }: ExecuteAsyncPythonQueryArgs): Promise<ApiExecuteAsyncSqlQueryResults> {
        assertIsAccountWithOrg(account);

        await this.assertCanRunComposeQueries(
            account,
            projectUuid,
            authority,
            'Python queries are not enabled',
        );
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        if (Object.keys(references).length === 0) {
            throw new ParameterError(
                'A python query must reference at least one query result.',
            );
        }
        validatePythonCode(code);

        const { maxLimit, defaultLimit } = this.lightdashConfig.query;
        const effectiveLimit = limit ?? defaultLimit;
        if (!Number.isInteger(effectiveLimit) || effectiveLimit < 1) {
            throw new ParameterError('limit must be a positive integer');
        }
        if (effectiveLimit > maxLimit) {
            throw new ParameterError(`limit must be at most ${maxLimit} rows`);
        }

        const identityEnabled = await this.isResultIdentityEnabled(account);
        const agentIdentity = await this.authorizeQueryReferences({
            account,
            projectUuid,
            references,
            context,
            querySurface,
        });

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            query_context: context,
        });

        const effectiveParameters = parameters ?? {};
        const requestParameters: ExecuteAsyncPythonQueryRequestParams = {
            code,
            limit: effectiveLimit,
            context,
            references,
            parameters: effectiveParameters,
        };
        const metricQuery: MetricQuery = {
            exploreName: SQL_QUERY_MOCK_EXPLORER_NAME,
            dimensions: [],
            metrics: [],
            filters: {},
            sorts: [],
            limit: effectiveLimit,
            tableCalculations: [],
            additionalMetrics: [],
        };
        // A python result is derived from the results it reads, so it is
        // stamped like a DuckDB result over references: the agent reader
        // check refuses a derived row that carries no producer
        const resultEntitlementFingerprint =
            getQueryResultEntitlementFingerprint({
                parameters: getQueryResultRequestParameters(
                    requestParameters,
                    {},
                ),
                controls: await this.getUserAttributes({ account }),
                explore: null,
                metricQuery,
            });
        const reader = buildResultReader(
            account,
            context,
            querySurface ?? null,
        );
        const resultProducer: QueryResultProducer = {
            entitlementFingerprint: resultEntitlementFingerprint,
            version: 1,
            warehouseConnectionUuid: null,
            credentialOwner: { kind: 'derived' },
            authMethod: account.authentication.type,
            agentIdentity: reader.kind === 'agent' ? reader.claim : null,
        };
        // Replaced by the key over the result files once the references resolve
        const cacheKey = QueryHistoryModel.getCacheKey(projectUuid, {
            sql: JSON.stringify({
                code,
                references,
                limit: effectiveLimit,
                parameters: effectiveParameters,
            }),
            userUuid: null,
        });

        const queryCreatedAt = new Date();
        const { queryUuid } = await this.createQueryHistory(
            account,
            {
                projectUuid,
                organizationUuid,
                context,
                ...(agentIdentity ? { agentIdentity } : {}),
                fields: {},
                compiledSql: code,
                requestParameters,
                usedParameters: {},
                metricQuery,
                cacheKey,
                pivotConfiguration: null,
                originalColumns: {},
            },
            undefined,
            undefined,
            querySurface,
            {
                resultEntitlementFingerprint,
                composerChartSource: getComposerChartSource(authority),
            },
            authority,
        );
        await this.queryHistoryModel.recordResultProducer(
            queryUuid,
            projectUuid,
            account.user.id,
            resultProducer,
        );
        this.prometheusMetrics?.trackQueryStateTransition(
            'new',
            QueryHistoryStatus.PENDING,
            context,
        );

        void this.runPythonQuery({
            account,
            queryUuid,
            projectUuid,
            organizationUuid,
            code,
            references,
            limit: effectiveLimit,
            parameters: effectiveParameters,
            invalidateCache: invalidateCache ?? false,
            identityEnabled,
            resultProducer,
            context,
            queryTags,
            queryCreatedAt,
        }).catch((e) => {
            this.logger.error(
                `Async python query ${queryUuid} failed outside its error path: ${getErrorMessage(
                    e,
                )}`,
            );
        });

        return {
            queryUuid,
            cacheMetadata: { cacheHit: false },
            parameterReferences: [],
            usedParametersValues: {},
            resolvedTimezone: null,
        };
    }

    /**
     * The background phase of a python query: wait for the referenced
     * results, push their files into a sandbox, run the harness, re-validate
     * what comes back and write it as a regular JSONL result. Every phase is
     * a span under python.query.run.
     */
    private async runPythonQuery({
        account,
        queryUuid,
        projectUuid,
        organizationUuid,
        code,
        references,
        limit,
        parameters,
        invalidateCache,
        identityEnabled,
        resultProducer,
        context,
        queryTags,
        queryCreatedAt,
    }: {
        account: Account;
        queryUuid: string;
        projectUuid: string;
        organizationUuid: string;
        code: string;
        references: Record<string, string>;
        limit: number;
        parameters: ParametersValuesMap;
        invalidateCache: boolean;
        identityEnabled: boolean;
        resultProducer: QueryResultProducer;
        context: QueryExecutionContext;
        queryTags: RunQueryTags;
        queryCreatedAt: Date;
    }): Promise<void> {
        const attributes = {
            'lightdash.queryUuid': queryUuid,
            'lightdash.projectUuid': projectUuid,
            'lightdash.queryContext': queryTags.query_context,
            'lightdash.referenceCount': Object.keys(references).length,
            'lightdash.limit': limit,
        };
        await this.traceComposerQueryStage(
            'python',
            'total',
            { name: 'python.query.run', attributes },
            async (span) => {
                const startedAt = Date.now();
                try {
                    const histories = await this.traceComposerQueryStage(
                        'python',
                        'wait_references',
                        { name: 'python.query.wait_references', attributes },
                        () =>
                            this.waitForQueryReferences({
                                projectUuid,
                                references,
                                labelByTable: {},
                            }),
                    );

                    const inputResultFiles = Object.entries(histories)
                        .sort(([a], [b]) => (a < b ? -1 : 1))
                        .map(([name, history]) => {
                            if (
                                history.resultsExpiresAt &&
                                history.resultsExpiresAt < new Date()
                            ) {
                                throw new ResultsExpiredError();
                            }
                            if (!history.resultsFileName) {
                                throw new NotFoundError(
                                    `Result file not found for query ${history.queryUuid}`,
                                );
                            }
                            return {
                                name,
                                history,
                                resultsFileName: history.resultsFileName,
                            };
                        });
                    const sandbox = this.getPythonSandboxRunner();
                    // Keyed on the files it reads, not the rows it referenced:
                    // an input served from cache mints a new row over the same file
                    const sharedResultsKey = QueryHistoryModel.getCacheKey(
                        projectUuid,
                        {
                            sql: JSON.stringify({
                                code,
                                files: inputResultFiles.map(
                                    ({ name, resultsFileName }) => [
                                        name,
                                        resultsFileName,
                                    ],
                                ),
                                limit,
                                parameters,
                                sandboxVersion: sandbox.version,
                            }),
                            userUuid: null,
                            resultIdentity: identityEnabled
                                ? { organizationUuid, producer: resultProducer }
                                : null,
                        },
                    );
                    // The inputs were authorized for this reader at submit,
                    // and the key carries their files and the reader's
                    // producer, so a person reuses a matching result; an
                    // agent always runs its own
                    const bypassResultsCache =
                        (identityEnabled &&
                            resultProducer.agentIdentity !== null) ||
                        (isAiAccessQueryContext(context) &&
                            (inputResultFiles.some(
                                ({ history }) =>
                                    history.requestParameters
                                        ?.aiSignInCredentialUuid,
                            ) ||
                                (await this.isAiAccessCacheBypassEnabled(
                                    account,
                                    context,
                                ))));
                    const resultsKey = bypassResultsCache
                        ? `${sharedResultsKey}.${queryUuid}`
                        : sharedResultsKey;
                    const { cached, outcome } =
                        await this.lookupBackgroundResultsCache({
                            projectUuid,
                            cacheKey: resultsKey,
                            user: {
                                userUuid: account.user.id,
                                organizationUuid,
                                organizationName: undefined,
                            },
                            invalidateCache,
                            bypassResultsCache,
                            requesterProducer: resultProducer,
                            identityEnabled,
                        });
                    this.prometheusMetrics?.incrementQueryCacheHit(
                        cached !== null,
                        context,
                        false,
                    );
                    span.setAttribute('lightdash.cacheHit', cached !== null);
                    if (cached !== null) {
                        await this.landPythonCacheHit({
                            account,
                            queryUuid,
                            projectUuid,
                            resultsKey,
                            cached,
                            context,
                            queryCreatedAt,
                        });
                        return;
                    }
                    await this.queryHistoryModel.recordCacheOutcome(
                        queryUuid,
                        projectUuid,
                        outcome,
                    );

                    const inputMeta: PythonInputMeta = {
                        inputs: {},
                        params: parameters,
                        limit,
                    };
                    const inputReader = new PythonInputReader();
                    const inputs = await this.traceComposerQueryStage(
                        'python',
                        'read_inputs',
                        { name: 'python.query.read_inputs', attributes },
                        () =>
                            Promise.all(
                                inputResultFiles.map(
                                    async ({
                                        name,
                                        history,
                                        resultsFileName,
                                    }): Promise<PythonSandboxInput> => {
                                        const columns =
                                            Object.keys(history.columns ?? {})
                                                .length === 0 &&
                                            history.totalRowCount === 0
                                                ? getColumnsFromItemsMap(
                                                      history.fields,
                                                  )
                                                : (history.columns ?? {});
                                        inputMeta.inputs[name] = {
                                            columns: resultColumnsToPythonInput(
                                                columns,
                                                history.fields,
                                            ),
                                        };
                                        const storageClient =
                                            this.getResultsStorageClientForContext(
                                                history.context,
                                            );
                                        const stream =
                                            await storageClient.getDownloadStream(
                                                resultsFileName,
                                            );
                                        return {
                                            name,
                                            jsonl: await inputReader.read(
                                                stream,
                                            ),
                                        };
                                    },
                                ),
                            ).catch((error: unknown) => {
                                inputReader.abort(error);
                                throw error;
                            }),
                    );

                    const run = await sandbox.run({
                        queryUuid,
                        code,
                        inputs,
                        inputMeta,
                        timeoutMs: AsyncQueryService.PYTHON_RUN_TIMEOUT_MS,
                    });

                    const { meta, rows } = await this.traceComposerQueryStage(
                        'python',
                        'validate_output',
                        {
                            name: 'python.query.validate_output',
                            attributes: {
                                ...attributes,
                                'lightdash.resultBytes':
                                    run.resultJsonl.byteLength,
                            },
                        },
                        async () => {
                            const parsedMeta = parsePythonResultMeta(
                                run.resultMeta,
                            );
                            return {
                                meta: parsedMeta,
                                rows: validatePythonResultRows(
                                    run.resultJsonl,
                                    parsedMeta,
                                    limit,
                                ),
                            };
                        },
                    );
                    span.setAttributes({
                        'lightdash.rowCount': rows.length,
                        'lightdash.truncated': meta.truncated,
                        ...Object.fromEntries(
                            Object.entries(meta.timings).map(
                                ([name, durationMs]) => [
                                    `lightdash.python.${name}`,
                                    Math.round(durationMs),
                                ],
                            ),
                        ),
                    });

                    const resultsStorageClient =
                        this.getResultsStorageClientForContext(context);
                    if (!resultsStorageClient.isEnabled) {
                        throw new S3Error('S3 is not enabled');
                    }
                    const fileName =
                        QueryHistoryModel.createUniqueResultsFileName(
                            resultsKey,
                        );
                    const createdAt = new Date();
                    await this.traceComposerQueryStage(
                        'python',
                        'upload_result',
                        {
                            op: 's3.upload',
                            name: 'python.query.upload_result',
                            attributes: {
                                ...attributes,
                                'lightdash.totalRows': rows.length,
                            },
                        },
                        async () => {
                            const upload =
                                resultsStorageClient.createUploadStream(
                                    S3ResultsFileStorageClient.sanitizeFileExtension(
                                        fileName,
                                    ),
                                    { contentType: 'application/jsonl' },
                                );
                            await upload.write(rows);
                            await upload.close();
                        },
                    );

                    const expiresAt = await this.getCacheExpiresAt(
                        projectUuid,
                        createdAt,
                    );
                    await this.queryHistoryModel.update(
                        queryUuid,
                        projectUuid,
                        {
                            status: QueryHistoryStatus.READY,
                            error: null,
                            warehouse_execution_time_ms: Date.now() - startedAt,
                            total_row_count: rows.length,
                            cache_key: resultsKey,
                            results_file_name: fileName,
                            results_created_at: createdAt,
                            results_updated_at: new Date(),
                            results_expires_at: expiresAt,
                            columns: pythonResultToColumns(meta),
                            fields: pythonResultToFields(meta),
                        },
                        account,
                    );
                    this.queryCompletionNotifier.notify(queryUuid);
                    this.prometheusMetrics?.trackQueryStateTransition(
                        QueryHistoryStatus.PENDING,
                        QueryHistoryStatus.READY,
                        context,
                    );
                    this.trackQueryTerminalStatus(
                        QueryHistoryStatus.READY,
                        queryCreatedAt,
                        context,
                    );
                    this.logger.info(
                        `Python query ${queryUuid} ready: ${rows.length} rows${
                            meta.truncated ? ' (truncated)' : ''
                        } in ${Date.now() - startedAt}ms`,
                    );
                } catch (e) {
                    const message =
                        e instanceof PythonExecutionError
                            ? e.message
                            : getErrorMessage(e);
                    span.setAttributes({ 'lightdash.error': message });
                    this.logger.warn(
                        `Python query ${queryUuid} failed: ${message}`,
                    );
                    captureAiAgentQueryError({
                        error: e,
                        queryTags,
                        querySource: 'python',
                    });
                    await this.queryHistoryModel.updateStatusToError(
                        queryUuid,
                        projectUuid,
                        message,
                        account,
                    );
                    this.prometheusMetrics?.trackQueryStateTransition(
                        QueryHistoryStatus.PENDING,
                        QueryHistoryStatus.ERROR,
                        context,
                    );
                    this.trackQueryTerminalStatus(
                        QueryHistoryStatus.ERROR,
                        queryCreatedAt,
                        context,
                    );
                }
            },
        );
    }

    /**
     * Sends a query live to an external API and lands its rows as a regular
     * async query result. An api query reads no other results.
     */
    async executeAsyncApiQuery({
        account,
        projectUuid,
        connectionUuid,
        source,
        payload,
        context,
        querySurface,
        limit,
        parameters,
        authority = REQUEST_AUTHORITY,
    }: ExecuteAsyncApiQueryArgs): Promise<{ queryUuid: string }> {
        assertIsAccountWithOrg(account);
        this.getLiveSourceResolver();

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const { maxLimit, defaultLimit } = this.lightdashConfig.query;
        const effectiveLimit = limit ?? defaultLimit;
        if (!Number.isInteger(effectiveLimit) || effectiveLimit < 1) {
            throw new ParameterError('limit must be a positive integer');
        }
        if (effectiveLimit > maxLimit) {
            throw new ParameterError(`limit must be at most ${maxLimit} rows`);
        }
        await this.trackFirstQuery(account);
        const requestParameters: ExecuteAsyncApiQueryRequestParams = {
            connectionUuid,
            payload,
            limit: effectiveLimit,
            context,
            parameters: parameters ?? {},
        };
        const { queryUuid } = await this.submitLiveQuery({
            account,
            projectUuid,
            organizationUuid,
            source,
            payload,
            limit: effectiveLimit,
            cacheKeySql: JSON.stringify({
                connectionUuid,
                payload,
                limit: effectiveLimit,
            }),
            context,
            querySurface,
            invalidateCache: false,
            authority,
            history: {
                fields: null,
                requestParameters,
                metricQuery: {
                    exploreName: SQL_QUERY_MOCK_EXPLORER_NAME,
                    dimensions: [],
                    metrics: [],
                    filters: {},
                    sorts: [],
                    limit: effectiveLimit,
                    tableCalculations: [],
                    additionalMetrics: [],
                },
                explore: null,
            },
            toResult: (result) => ({
                rows: result.rows,
                columns: Object.fromEntries(
                    result.columns.map((column) => [
                        column.name,
                        { reference: column.name, type: column.type },
                    ]),
                ),
            }),
        });
        return { queryUuid };
    }

    /**
     * The live explore a SQL query reads as `live.<table>`, or null when it
     * reads none, so a warehouse schema named `live` keeps working.
     */
    private async findLiveSqlExploreName(
        projectUuid: string,
        sql: string,
    ): Promise<string | null> {
        const [tableName, ...others] = await getLiveSqlTables(sql);
        if (tableName === undefined) return null;
        const explore = await this.projectModel
            .getExploreFromCache(projectUuid, tableName)
            .catch((e) => {
                // A switched-off live source says so, rather than the warehouse missing the table
                if (
                    e instanceof NotFoundError &&
                    !(e instanceof LiveExploreSwitchedOffError)
                ) {
                    return null;
                }
                throw e;
            });
        if (!explore || isExploreError(explore) || !explore.apiSource) {
            return null;
        }
        if (others.length > 0) {
            throw refuseLiveQuery(
                'live_source.refused.sql',
                `A SQL query reads one live table, but this one reads ${[
                    tableName,
                    ...others,
                ]
                    .map((name) => `${LIVE_SQL_SCHEMA}.${name}`)
                    .join(' and ')}. Query each on its own.`,
            );
        }
        return explore.name;
    }

    /** A SQL chart's pivot: from the request (SQL runner) or the chart config (saved and dashboard SQL charts). */
    private static getSqlChartPivotConfiguration(
        pivotConfiguration: PivotConfiguration | undefined,
        config: SqlChart['config'] | undefined,
    ): PivotConfiguration | undefined {
        return (
            pivotConfiguration ??
            (config && !isVizTableConfig(config) && config.fieldConfig
                ? {
                      indexColumn: config.fieldConfig.x,
                      valuesColumns: config.fieldConfig.y,
                      groupByColumns: config.fieldConfig.groupBy,
                      sortBy: config.fieldConfig.sortBy,
                  }
                : undefined)
        );
    }

    /**
     * A saved SQL chart, dashboard SQL tile or SQL runner pivot on a live table, as a thin
     * layer: the chart's wrapping SQL (grouping, pivot, sort, dashboard
     * filters, parameters) runs over the user's SQL as its CTE, and the whole
     * runs as SQL on a live table does. Callers authorize the chart first.
     */
    /**
     * SQL on a live table with its user attribute and parameter references
     * replaced by their values, as DuckDB quotes them. `userSql` replaces
     * only the user attributes, for a chart's composer to replace the
     * parameters itself. Refuses when a parameter has no value.
     */
    private async resolveLiveSqlReferences({
        account,
        sql,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: {
        account: Account;
        sql: string;
        parameters: ParametersValuesMap;
        userAttributeOverrides?: UserAttributeValueMap;
        intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
    }) {
        const { userAttributes, intrinsicUserAttributes } =
            applyUserAccessControlOverrides(
                await this.getUserAttributes({ account }),
                { userAttributeOverrides, intrinsicUserAttributeOverrides },
            );
        const sqlBuilder = warehouseSqlBuilderFromType(
            SupportedDbtAdapter.DUCKDB,
        );
        const userSql = replaceUserAttributesAsStrings(
            sql,
            intrinsicUserAttributes,
            userAttributes,
            withValuesMarkedAsData(sqlBuilder),
            { noWrap: true },
        );
        const { replacedSql, references, missingReferences } =
            safeReplaceParametersWithSqlBuilder(
                userSql,
                parameters,
                sqlBuilder,
            );
        if (missingReferences.size > 0) {
            const missing = Array.from(missingReferences);
            throw new ParameterError(
                `Missing values for SQL parameter(s): ${missing.join(', ')}`,
                { missingReferences: missing },
            );
        }
        return {
            sqlBuilder,
            userSql,
            resolvedSql: unmarkBraces(replacedSql),
            parameterReferences: Array.from(references),
            userAttributes,
            intrinsicUserAttributes,
        };
    }

    private async executeLiveSqlChartQuery({
        account,
        projectUuid,
        organizationUuid,
        exploreName,
        sql,
        config,
        pivotConfiguration,
        context,
        querySurface,
        invalidateCache,
        limit,
        parameters,
        dashboardFilters,
        dashboardSorts,
        tileUuid,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        exploreName: string;
        sql: string;
        /** A saved chart's config, or the SQL runner's pivot */
        config?: SqlChart['config'];
        pivotConfiguration?: PivotConfiguration;
        context: QueryExecutionContext;
        querySurface?: QuerySurface;
        invalidateCache?: boolean;
        limit: number | undefined;
        parameters: ParametersValuesMap;
        dashboardFilters?: DashboardFilters;
        dashboardSorts?: SortField[];
        tileUuid?: string;
        userAttributeOverrides?: UserAttributeValueMap;
        intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
    }): Promise<
        ApiExecuteAsyncSqlQueryResults & {
            appliedDashboardFilters: DashboardFilters | undefined;
        }
    > {
        const [{ explore }, references] = await Promise.all([
            // Compiled against what this user can see, so a refusal names no hidden field
            this.getExploreWithUserAccessControls(
                account,
                projectUuid,
                exploreName,
                organizationUuid,
                true,
                userAttributeOverrides,
            ),
            this.resolveLiveSqlReferences({
                account,
                sql,
                parameters,
                userAttributeOverrides,
                intrinsicUserAttributeOverrides,
            }),
        ]);
        const {
            sqlBuilder,
            userSql,
            resolvedSql,
            userAttributes,
            intrinsicUserAttributes,
        } = references;
        const columns = await describeLiveSql({
            sql: resolvedSql,
            explore,
        });
        const composer = new SqlQueryComposer(
            {
                userSql,
                columns,
                warehouseClient: sqlBuilder,
                pivotConfiguration:
                    AsyncQueryService.getSqlChartPivotConfiguration(
                        pivotConfiguration,
                        config,
                    ),
                limit,
                parameters,
                dashboardFilters,
                tileUuid,
                dashboardSorts,
            },
            { userAttributes, intrinsicUserAttributes },
        );
        const compiled = composer.compile();
        const { metricQuery, ...liveSql } = await compileLiveSqlRows({
            sql: composer.getSql({
                columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
            }),
            explore,
            limit: undefined,
        });
        const { queryUuid, cacheMetadata } =
            await this.runAsyncMetricQueryWithoutPermissionCheck(
                {
                    account,
                    projectUuid,
                    context,
                    querySurface,
                    invalidateCache,
                    parameters,
                    userAttributeOverrides,
                    intrinsicUserAttributeOverrides,
                    metricQuery,
                    liveSql: {
                        ...liveSql,
                        chart: {
                            pivotConfiguration:
                                composer.getPivotConfiguration(),
                            itemsMap: composer.getFields(),
                            usedParameters: compiled.usedParameters,
                            originalColumns: Object.fromEntries(
                                columns.map(({ name, type }) => [
                                    name,
                                    { reference: name, type },
                                ]),
                            ),
                        },
                    },
                },
                organizationUuid,
            );
        return {
            queryUuid,
            cacheMetadata,
            parameterReferences: Array.from(compiled.parameterReferences),
            usedParametersValues: compiled.usedParameters,
            resolvedTimezone: null,
            appliedDashboardFilters: composer.getAppliedDashboardFilters(),
        };
    }

    // Live sources are wired only with a valid Enterprise licence
    private getLiveSourceResolver(): LiveSourceResolver {
        if (!this.getLiveSourceForExplore) {
            throw new ForbiddenError('Live sources need an Enterprise licence');
        }
        return this.getLiveSourceForExplore;
    }

    /**
     * Logs every refusal of a live source query by code, so the team
     * sees which limits users hit. Never fails the query it describes.
     */
    private trackApiSourceRefusals({
        account,
        organizationUuid,
        projectUuid,
        exploreName,
        apiSource,
        issues,
        queryShape,
        context,
        querySurface,
    }: {
        account: Account;
        organizationUuid: string;
        projectUuid: string;
        exploreName: string;
        apiSource: ApiSourceExplore;
        issues: ApiSourceQueryIssue[];
        queryShape: LiveQueryShape;
        context: QueryExecutionContext;
        querySurface: QuerySurface | undefined;
    }): void {
        issues.forEach(({ code, fieldId }) => {
            this.logger.info(
                `Live source query refused: code=${code} integration=${apiSource.integration} connection=${apiSource.connectionUuid} explore=${exploreName} field=${fieldId ?? '-'} surface=${querySurface ?? '-'} context=${context}`,
            );
            this.analytics.trackAccount(account, {
                event: 'live_source.query_refused',
                properties: {
                    organizationId: organizationUuid,
                    projectId: projectUuid,
                    externalConnectionUuid: apiSource.connectionUuid,
                    integration: apiSource.integration,
                    exploreName,
                    errorOrigin: 'refused',
                    errorCode: code,
                    fieldId,
                    queryShape,
                    querySurface: querySurface ?? null,
                    context,
                },
            });
        });
    }

    private async executePreparedLiveQuery(
        args: PreparedAsyncQueryArgs,
        requestParameters: ExecuteAsyncQueryRequestParams,
        organizationUuid: string,
    ): Promise<ExecuteAsyncQueryReturn> {
        const {
            account,
            projectUuid,
            context,
            queryComposer,
            querySurface,
            liveFieldValuesMatch,
            liveSql,
        } = args;
        const explore = queryComposer.getExplore();
        const { apiSource } = explore;
        if (!apiSource) {
            throw new UnexpectedServerError(
                `"${explore.name}" isn't a live source explore`,
            );
        }
        if (!account.isRegisteredUser()) {
            throw new ForbiddenError(
                "Live sources can't be queried from embedded content yet",
            );
        }
        assertRegisteredAccount(account);
        // The shared check, with what only the composer knows: the same
        // refusals as the Explore controls, before any call or flag lookup
        const issues = getApiSourceQueryIssues(
            apiSource,
            queryComposer.getMetricQuery(),
            {
                isPivoted: !!queryComposer.getPivotConfiguration(),
                dateZoomGranularity: queryComposer.getDateZoom()?.granularity,
                itemsMap: getItemMap(explore),
            },
        );
        if (issues.length > 0) {
            this.trackApiSourceRefusals({
                account,
                organizationUuid,
                projectUuid,
                exploreName: explore.name,
                apiSource,
                issues,
                queryShape: getLiveQueryShape(queryComposer.getMetricQuery(), {
                    isPivoted: !!queryComposer.getPivotConfiguration(),
                    dateZoomGranularity:
                        queryComposer.getDateZoom()?.granularity,
                }),
                context,
                querySurface,
            });
            throw toLiveQueryError(issues);
        }
        const getLiveSource = this.getLiveSourceResolver();
        await this.trackFirstQuery(account);

        const metricQuery = queryComposer.getMetricQuery();
        // Permissions, once for every way a live query is written: SQL
        // passed the same step on its parse tree
        governLiveQuery({ explore, reads: getMetricQueryReads(metricQuery) });
        const fields = queryComposer.getFields();
        const source = await getLiveSource(
            account,
            projectUuid,
            apiSource.connectionUuid,
            context,
            queryComposer.getUserAccessControls()?.userAttributes,
        );
        // The planner splits the query into vendor fetches and a composer
        // step. One fetch is the recorded call; fetches that depend on its
        // rows, such as a joined table's, run as it is shaped
        const plan = planLiveQuery({
            explore,
            metricQuery,
            timezone: queryComposer.getTimezone() ?? 'UTC',
            now: new Date(),
        });
        // SQL reading the rows itself gets all of them, or a refusal
        const pipeline = liveSql?.readsEveryRow
            ? readEveryLiveRow(explore, plan)
            : plan;
        const fetch = getSingleLiveFetch(pipeline);
        const sqlLocal = liveSql?.local ?? null;
        const sqlChart = liveSql?.chart ?? null;
        // SQL shows no default date filter, so its result says which dates a source read
        const notices = liveSql
            ? getLiveSqlNotices({
                  explore,
                  metricQuery,
                  label: source.integration.label,
              })
            : [];
        const { compiled } = fetch;
        const { queryUuid, reusable } = await this.submitLiveQuery({
            account,
            projectUuid,
            organizationUuid,
            source,
            payload: fetch.query.payload,
            limit: compiled.requestLimit,
            // The compiled request has every relative date resolved, so it
            // names exactly the rows the API returns.
            cacheKeySql: JSON.stringify({
                connectionUuid: fetch.query.connectionUuid,
                compiled,
                // The local step shapes the cached rows unless it passes
                // them through, which keeps today's keys
                ...(pipeline.local.kind === 'pass_through'
                    ? {}
                    : { local: pipeline.local }),
                // What each dependent fetch reads; its keys come from the rows
                ...(pipeline.dependentFetches?.length
                    ? {
                          dependentFetches: pipeline.dependentFetches.map(
                              ({ nodeId, metricQuery: query, key }) => ({
                                  nodeId,
                                  metricQuery: query,
                                  key,
                              }),
                          ),
                      }
                    : {}),
                ...(liveFieldValuesMatch ? { liveFieldValuesMatch } : {}),
                ...(sqlLocal ? { sql: sqlLocal } : {}),
                ...(sqlChart
                    ? {
                          pivotConfiguration:
                              sqlChart.pivotConfiguration ?? null,
                      }
                    : {}),
            }),
            context,
            querySurface,
            authority: args.authority ?? REQUEST_AUTHORITY,
            invalidateCache:
                requestParameters.invalidateCache ??
                args.invalidateCache ??
                false,
            // The SQL's own columns, derived from its result, or a chart's fields
            history: {
                fields: sqlChart?.itemsMap ?? (sqlLocal ? null : fields),
                requestParameters,
                metricQuery,
                explore,
                ...(sqlChart?.pivotConfiguration
                    ? { pivotConfiguration: sqlChart.pivotConfiguration }
                    : {}),
            },
            notices,
            toResult: async (result) => {
                const {
                    label,
                    query: {
                        limits: { maxRows },
                    },
                } = source.integration;
                const shaped = await runLivePipeline({
                    pipeline,
                    resultsByNodeId: { [fetch.query.nodeId]: result },
                    runFetch: ({ query }) =>
                        runLiveRequest(source, {
                            query: query.payload.query,
                            limit: query.limit ?? maxRows,
                        }),
                    // Fetches also read fields the query doesn't select,
                    // such as what a custom field reads: type them too
                    fields: { ...getItemMap(explore), ...fields },
                    label,
                    maxRows,
                });
                if (sqlLocal) {
                    const sqlRows = await runLiveSqlLocalStep({
                        local: sqlLocal,
                        rows: shaped,
                        limit: sqlLocal.limit,
                        label,
                    });
                    return sqlChart
                        ? AsyncQueryService.shapeLiveSqlChartRows(
                              sqlChart,
                              sqlRows,
                          )
                        : sqlRows;
                }
                return liveFieldValuesMatch
                    ? {
                          ...shaped,
                          rows: matchLiveFieldValues(
                              shaped.rows,
                              liveFieldValuesMatch,
                          ),
                      }
                    : shaped;
            },
            // A refusal for too many rows names the filters that narrow it
            toError: (error) => toNarrowedRowLimitError(fetch, error),
        });
        return {
            queryUuid,
            cacheMetadata: {
                cacheHit: reusable !== null,
                cacheUpdatedTime: reusable?.resultsUpdatedAt ?? undefined,
                cacheExpiresAt: reusable?.resultsExpiresAt ?? undefined,
            },
        };
    }

    /**
     * Records an api query and runs it, or reuses this user's latest rows
     * for the same request. `history.fields` null derives fields from the
     * result columns.
     */
    private async submitLiveQuery({
        account,
        projectUuid,
        organizationUuid,
        source,
        payload,
        limit,
        cacheKeySql,
        context,
        querySurface,
        invalidateCache,
        history,
        authority = REQUEST_AUTHORITY,
        notices = [],
        toResult,
        toError,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        source: MeteredLiveSource;
        payload: ApiSourcePayload;
        limit: number;
        cacheKeySql: string;
        context: QueryExecutionContext;
        querySurface: QuerySurface | undefined;
        invalidateCache: boolean;
        authority?: QueryRunAuthority;
        history: {
            fields: ItemsMap | null;
            requestParameters: ExecuteAsyncQueryRequestParams;
            metricQuery: MetricQuery;
            /** The live explore a metric query reads; null for a raw api query. */
            explore: Explore | null;
            /** A SQL chart's pivot, which its results are read back with. */
            pivotConfiguration?: PivotConfiguration;
        };
        /**
         * What the result says besides its rows, such as the dates a source
         * read by default; the truncated notice is added when rows were left out.
         */
        notices?: LiveResultNotice[];
        toResult: ApiResultShaper;
        /** Rewrites an error the request fails with, such as a refusal. */
        toError?: (error: unknown) => unknown;
    }): Promise<{
        queryUuid: string;
        reusable: StoredLiveResult | null;
    }> {
        assertIsAccountWithOrg(account);
        const identityEnabled = await this.isResultIdentityEnabled(account);
        // Same inputs as the result read check, which fingerprints a live
        // explore's results with the explore and its scope.
        const resultEntitlementFingerprint =
            await this.getCurrentResultEntitlementFingerprint({
                projectUuid,
                parameters: getQueryResultRequestParameters(
                    history.requestParameters,
                    {},
                ),
                controls: await this.getUserAttributes({ account }),
                explore: history.explore,
                metricQuery: history.metricQuery,
            });
        const reader = buildResultReader(
            account,
            context,
            querySurface ?? null,
        );
        // API rows never touch the warehouse, like external source results.
        const resultProducer: QueryResultProducer = {
            entitlementFingerprint: resultEntitlementFingerprint,
            version: 1,
            warehouseConnectionUuid: null,
            credentialOwner: { kind: 'no_warehouse_data' },
            authMethod: account.authentication.type,
            agentIdentity: reader.kind === 'agent' ? reader.claim : null,
        };
        // Rows come straight from the source, unfiltered by anything Lightdash
        // checks per reader, so the key holds everything that decides them:
        // the source and the compiled request. A source signed in with one
        // credential answers everyone alike and shares its results; one that
        // queries as each viewer keeps them per user.
        const cacheKey = QueryHistoryModel.getCacheKey(projectUuid, {
            sql: cacheKeySql,
            userUuid:
                source.cache.scope.kind === 'viewer'
                    ? source.cache.scope.userUuid
                    : null,
        });
        // Live results follow the project's result caching, like warehouse
        // results: with it off, every query calls the integration.
        const { cacheEnabled } =
            await this.projectModel.getResultsCacheSettings(projectUuid);
        const reuse =
            invalidateCache || !cacheEnabled
                ? null
                : await this.findReusableApiResult(
                      projectUuid,
                      cacheKey,
                      source,
                  );
        const reusable = reuse?.kind === 'stored' ? reuse.stored : null;

        const queryCreatedAt = new Date();
        const { queryUuid } = await this.createQueryHistory(
            account,
            {
                projectUuid,
                organizationUuid,
                context,
                fields: history.fields ?? {},
                compiledSql: payload.query,
                requestParameters: history.requestParameters,
                usedParameters: {},
                metricQuery: history.metricQuery,
                cacheKey,
                pivotConfiguration: history.pivotConfiguration ?? null,
                originalColumns: {},
            },
            undefined,
            undefined,
            querySurface,
            { resultEntitlementFingerprint },
            authority,
        );
        await this.queryHistoryModel.recordResultProducer(
            queryUuid,
            projectUuid,
            account.user.id,
            resultProducer,
        );
        this.prometheusMetrics?.trackQueryStateTransition(
            'new',
            QueryHistoryStatus.PENDING,
            context,
        );

        if (reusable) {
            await this.completeLiveQueryFromStored({
                account,
                queryUuid,
                projectUuid,
                organizationUuid,
                source,
                payload,
                limit,
                cacheKey,
                context,
                queryCreatedAt,
                fields: history.fields,
                stored: reusable,
            });
            return { queryUuid, reusable };
        }

        const run = () =>
            this.runLiveQuery({
                account,
                queryUuid,
                projectUuid,
                organizationUuid,
                source,
                payload,
                limit,
                cacheKey,
                context,
                queryCreatedAt,
                fields: history.fields,
                exploreName: history.explore?.name ?? null,
                notices,
                toResult,
                toError,
            });
        const answer =
            reuse?.kind === 'in_flight'
                ? this.answerAfterInFlightLiveQuery({
                      inFlightQueryUuid: reuse.queryUuid,
                      projectUuid,
                      source,
                      complete: (stored) =>
                          this.completeLiveQueryFromStored({
                              account,
                              queryUuid,
                              projectUuid,
                              organizationUuid,
                              source,
                              payload,
                              limit,
                              cacheKey,
                              context,
                              queryCreatedAt,
                              fields: history.fields,
                              stored,
                          }),
                      run,
                  })
                : run();
        void answer.catch((e) => {
            this.logger.error(
                `Async api query ${queryUuid} failed outside its error path: ${getErrorMessage(
                    e,
                )}`,
            );
        });

        return { queryUuid, reusable: null };
    }

    /**
     * Waits for the same request already running and answers from its rows,
     * so tiles loading together make one integration call. Calls the
     * integration itself when that query fails, is cancelled or outlasts
     * the wait.
     */
    private async answerAfterInFlightLiveQuery({
        inFlightQueryUuid,
        projectUuid,
        source,
        complete,
        run,
    }: {
        inFlightQueryUuid: string;
        projectUuid: string;
        source: MeteredLiveSource;
        complete: (stored: StoredLiveResult) => Promise<void>;
        run: () => Promise<void>;
    }): Promise<void> {
        const finished = await this.queryHistoryModel
            .pollForQueryCompletion({
                queryUuid: inFlightQueryUuid,
                account: null,
                projectUuid,
                timeoutMs: LIVE_IN_FLIGHT_WAIT_MS,
                throwOnCancelled: false,
                throwOnError: false,
            })
            .catch(() => null);
        const stored = finished
            ? toStoredLiveResult(finished, source.cache)
            : null;
        return stored ? complete(stored) : run();
    }

    /** Answers a live query with rows another query already fetched, without calling the integration. */
    private async completeLiveQueryFromStored({
        account,
        queryUuid,
        projectUuid,
        organizationUuid,
        source,
        payload,
        limit,
        cacheKey,
        context,
        queryCreatedAt,
        fields,
        stored,
    }: {
        account: Account;
        queryUuid: string;
        projectUuid: string;
        organizationUuid: string;
        source: MeteredLiveSource;
        payload: ApiSourcePayload;
        limit: number;
        cacheKey: string;
        context: QueryExecutionContext;
        queryCreatedAt: Date;
        fields: ItemsMap | null;
        stored: StoredLiveResult;
    }): Promise<void> {
        await this.queryHistoryModel.update(
            queryUuid,
            projectUuid,
            {
                status: QueryHistoryStatus.READY,
                error: null,
                // Reuse keeps the original fetch time instead of 0 ms.
                warehouse_execution_time_ms: stored.warehouseExecutionTimeMs,
                total_row_count: stored.totalRowCount,
                cache_key: cacheKey,
                results_file_name: stored.resultsFileName,
                results_created_at: stored.resultsCreatedAt,
                results_updated_at: stored.resultsUpdatedAt,
                results_expires_at: stored.resultsExpiresAt,
                live_result_notices: stored.liveResultNotices,
                columns: stored.columns,
                fields: fields ?? pythonColumnsToFields(stored.columns ?? {}),
                pivot_values_columns: stored.pivotValuesColumns,
                pivot_total_column_count: stored.pivotTotalColumnCount,
                ...(stored.originalColumns
                    ? { original_columns: stored.originalColumns }
                    : {}),
            },
            account,
        );
        this.queryCompletionNotifier.notify(queryUuid);
        this.prometheusMetrics?.trackQueryStateTransition(
            QueryHistoryStatus.PENDING,
            QueryHistoryStatus.READY,
            context,
        );
        this.trackQueryTerminalStatus(
            QueryHistoryStatus.READY,
            queryCreatedAt,
            context,
        );
        const columnCount = stored.columns
            ? Object.keys(stored.columns).length
            : null;
        this.trackApiQueryCompleted({
            account,
            queryUuid,
            projectUuid,
            organizationUuid,
            context,
            connector: source.integration.connector,
            queryCreatedAt,
            outcome: 'ok',
            errorMessage: null,
            totalRowCount: stored.totalRowCount,
            columnsCount: columnCount,
            truncated: null,
            cacheHit: true,
        });
        // Logged as a cache hit with no API calls: it never reached the
        // integration or its call limiter.
        void source.logCall({
            queryUuid,
            context,
            query: payload.query,
            rowLimit: limit,
            outcome: 'ok',
            errorCode: null,
            errorMessage: null,
            durationMs: Date.now() - queryCreatedAt.getTime(),
            rowCount: stored.totalRowCount,
            columnCount,
            truncated: null,
            cacheHit: true,
        });
        this.prometheusMetrics?.incrementLiveSourceCacheHit(
            source.integration.connector,
        );
    }

    private async runLiveQuery({
        account,
        queryUuid,
        projectUuid,
        organizationUuid,
        source,
        payload,
        limit,
        cacheKey,
        context,
        queryCreatedAt,
        fields,
        exploreName,
        notices: resultNotices = [],
        toResult,
        toError,
    }: {
        account: Account;
        queryUuid: string;
        projectUuid: string;
        organizationUuid: string;
        source: MeteredLiveSource;
        payload: ApiSourcePayload;
        limit: number;
        cacheKey: string;
        context: QueryExecutionContext;
        queryCreatedAt: Date;
        fields: ItemsMap | null;
        /** The live explore a compiled metric query reads; null for a raw api query. */
        exploreName: string | null;
        notices?: LiveResultNotice[];
        toResult: ApiResultShaper;
        toError?: (error: unknown) => unknown;
    }): Promise<void> {
        const connectorType = source.integration.connector;
        const attributes = {
            'lightdash.queryUuid': queryUuid,
            'lightdash.projectUuid': projectUuid,
            'lightdash.queryContext': context,
            'lightdash.integration': connectorType,
            'lightdash.limit': limit,
        };
        await this.traceComposerQueryStage(
            'api',
            'total',
            { name: 'api.query.run', attributes },
            async (span) => {
                const startedAt = Date.now();
                // The API's share of the run; uploading the rows is ours.
                let executeMs: number | null = null;
                const logCall = (
                    call: Pick<
                        LiveQueryCall,
                        | 'outcome'
                        | 'errorCode'
                        | 'errorMessage'
                        | 'rowCount'
                        | 'columnCount'
                        | 'truncated'
                    >,
                ) =>
                    void source.logCall({
                        queryUuid,
                        context,
                        query: payload.query,
                        rowLimit: limit,
                        durationMs: executeMs ?? Date.now() - startedAt,
                        cacheHit: false,
                        ...call,
                    });
                const cancellation = this.cancelLiveSourceWithQuery(
                    queryUuid,
                    source,
                );
                try {
                    const { result, shaped } =
                        await this.traceComposerQueryStage(
                            'api',
                            'execute',
                            {
                                op: 'http.client',
                                name: 'api.query.execute',
                                attributes,
                            },
                            () =>
                                this.executeLiveRequest(
                                    source,
                                    payload,
                                    limit,
                                    toResult,
                                    toError,
                                ),
                        ).finally(cancellation.stop);
                    executeMs = Date.now() - startedAt;
                    span.setAttributes({
                        'lightdash.rowCount': result.rows.length,
                        'lightdash.truncated': result.hasMoreRows,
                        'lightdash.apiCalls': source.usage().apiCalls,
                        ...(result.bytesRead !== null
                            ? { 'lightdash.bytesRead': result.bytesRead }
                            : {}),
                    });

                    const resultsStorageClient =
                        this.getResultsStorageClientForContext(context);
                    if (!resultsStorageClient.isEnabled) {
                        throw new S3Error('S3 is not enabled');
                    }
                    const fileName =
                        QueryHistoryModel.createUniqueResultsFileName(cacheKey);
                    const createdAt = new Date();
                    await this.traceComposerQueryStage(
                        'api',
                        'upload_result',
                        {
                            op: 's3.upload',
                            name: 'api.query.upload_result',
                            attributes: {
                                ...attributes,
                                'lightdash.totalRows': shaped.rows.length,
                            },
                        },
                        async () => {
                            const upload =
                                resultsStorageClient.createUploadStream(
                                    S3ResultsFileStorageClient.sanitizeFileExtension(
                                        fileName,
                                    ),
                                    { contentType: 'application/jsonl' },
                                );
                            await upload.write(shaped.rows);
                            await upload.close();
                        },
                    );

                    const { columns } = shaped;
                    // Rows past the ones read are never dropped silently
                    const truncated = result.hasMoreRows
                        ? [
                              getTruncatedNotice({
                                  label: source.integration.label,
                                  rowCount: shaped.rows.length,
                                  limit,
                                  maxRows: Math.min(
                                      getLiveLimits(
                                          source.integration,
                                          source.settings,
                                      ).maxRows,
                                      this.lightdashConfig.query.maxLimit,
                                  ),
                              }),
                          ]
                        : [];
                    const notices = [...resultNotices, ...truncated];
                    await this.queryHistoryModel.update(
                        queryUuid,
                        projectUuid,
                        {
                            status: QueryHistoryStatus.READY,
                            error: null,
                            warehouse_execution_time_ms: Date.now() - startedAt,
                            total_row_count: shaped.rows.length,
                            cache_key: cacheKey,
                            results_file_name: fileName,
                            results_created_at: createdAt,
                            results_updated_at: new Date(),
                            results_expires_at: await this.getCacheExpiresAt(
                                projectUuid,
                                createdAt,
                            ),
                            columns,
                            fields: fields ?? pythonColumnsToFields(columns),
                            live_result_notices:
                                notices.length > 0 ? notices : null,
                            ...(shaped.pivot
                                ? {
                                      pivot_values_columns:
                                          shaped.pivot.valuesColumns,
                                      pivot_total_column_count:
                                          shaped.pivot.totalColumnCount,
                                      original_columns:
                                          shaped.pivot.originalColumns,
                                  }
                                : {}),
                        },
                        account,
                    );
                    this.queryCompletionNotifier.notify(queryUuid);
                    this.prometheusMetrics?.trackQueryStateTransition(
                        QueryHistoryStatus.PENDING,
                        QueryHistoryStatus.READY,
                        context,
                    );
                    this.trackQueryTerminalStatus(
                        QueryHistoryStatus.READY,
                        queryCreatedAt,
                        context,
                    );
                    this.trackApiQueryCompleted({
                        account,
                        queryUuid,
                        projectUuid,
                        organizationUuid,
                        context,
                        connector: connectorType,
                        queryCreatedAt,
                        outcome: 'ok',
                        errorMessage: null,
                        totalRowCount: shaped.rows.length,
                        columnsCount: Object.keys(shaped.columns).length,
                        truncated: result.hasMoreRows,
                    });
                    logCall({
                        outcome: 'ok',
                        errorCode: null,
                        errorMessage: null,
                        rowCount: shaped.rows.length,
                        columnCount: Object.keys(shaped.columns).length,
                        truncated: result.hasMoreRows,
                    });
                    this.logger.info(
                        `Api query ${queryUuid} ready: ${shaped.rows.length} rows${
                            result.hasMoreRows
                                ? ' (more rows past the limit)'
                                : ''
                        } from ${connectorType} in ${Date.now() - startedAt}ms`,
                    );
                } catch (e) {
                    if (cancellation.isCancelled()) {
                        // The query is already marked cancelled; this only
                        // records the calls it made before it stopped
                        this.logger.info(
                            `Api query ${queryUuid} stopped after ${source.usage().apiCalls} calls: it was cancelled`,
                        );
                        logCall({
                            outcome: 'cancelled',
                            errorCode: null,
                            errorMessage: null,
                            rowCount: null,
                            columnCount: null,
                            truncated: null,
                        });
                        return;
                    }
                    const message = getErrorMessage(e);
                    const { outcome, errorCode } = getLiveQueryFailure(e);
                    span.setAttributes({
                        'lightdash.error': message,
                        ...(errorCode
                            ? {
                                  'lightdash.errorCode': errorCode,
                                  'lightdash.errorOrigin':
                                      getLiveSourceErrorOrigin(errorCode),
                              }
                            : {}),
                    });
                    this.logger.warn(
                        `Api query ${queryUuid} failed: code=${errorCode ?? '-'} integration=${connectorType} explore=${exploreName ?? '-'} context=${context}: ${message}`,
                    );
                    // Our own failures always; the integration's only for
                    // compiled queries, since a request the agent wrote itself
                    // failing is the agent's to fix, not ours
                    if (
                        errorCode !== null &&
                        isLiveSourceErrorReportable(errorCode)
                    ) {
                        const errorOrigin = getLiveSourceErrorOrigin(errorCode);
                        if (
                            errorOrigin === 'internal' ||
                            exploreName !== null
                        ) {
                            Sentry.withScope((scope) => {
                                scope.setTag(
                                    'lightdash.integration',
                                    connectorType,
                                );
                                scope.setTag(
                                    'lightdash.errorOrigin',
                                    errorOrigin,
                                );
                                scope.setTag(
                                    LIVE_SOURCE_ERROR_CODE_SENTRY_TAG,
                                    errorCode,
                                );
                                scope.setFingerprint([
                                    'live-source',
                                    errorOrigin,
                                    connectorType,
                                    errorCode,
                                ]);
                                scope.setContext('live_source', {
                                    queryUuid,
                                    projectUuid,
                                    exploreName,
                                    context,
                                });
                                Sentry.captureException(e);
                            });
                        }
                    }
                    await this.queryHistoryModel.updateStatusToError(
                        queryUuid,
                        projectUuid,
                        message,
                        account,
                    );
                    this.prometheusMetrics?.trackQueryStateTransition(
                        QueryHistoryStatus.PENDING,
                        QueryHistoryStatus.ERROR,
                        context,
                    );
                    this.trackQueryTerminalStatus(
                        QueryHistoryStatus.ERROR,
                        queryCreatedAt,
                        context,
                    );
                    this.trackApiQueryCompleted({
                        account,
                        queryUuid,
                        projectUuid,
                        organizationUuid,
                        context,
                        connector: connectorType,
                        queryCreatedAt,
                        outcome,
                        errorCode,
                        errorMessage: message,
                        totalRowCount: null,
                        columnsCount: null,
                        truncated: null,
                    });
                    logCall({
                        outcome,
                        errorCode,
                        errorMessage: message,
                        rowCount: null,
                        columnCount: null,
                        truncated: null,
                    });
                }
            },
        );
    }

    /**
     * Stops a live source's calls once its query is cancelled, so a query
     * nobody waits for stops spending the vendor's rate limit. Cancelling
     * only marks the query's row, possibly from another process, so the
     * row is read while the query runs.
     */
    private cancelLiveSourceWithQuery(
        queryUuid: string,
        source: Pick<MeteredLiveSource, 'cancel'>,
    ): { isCancelled: () => boolean; stop: () => void } {
        let cancelled = false;
        let checking = false;
        const timer = setInterval(() => {
            if (checking) return;
            checking = true;
            void this.isQueryCancelled(queryUuid)
                .then((isCancelled) => {
                    if (!isCancelled) return;
                    cancelled = true;
                    clearInterval(timer);
                    source.cancel();
                })
                // A failed read is tried again on the next tick
                .catch(() => undefined)
                .finally(() => {
                    checking = false;
                });
        }, LIVE_CANCEL_CHECK_MS);
        return {
            isCancelled: () => cancelled,
            stop: () => clearInterval(timer),
        };
    }

    /**
     * The latest result for the same live query when its rows are fresh
     * enough to reuse, otherwise the same request still running.
     */
    private async findReusableApiResult(
        projectUuid: string,
        cacheKey: string,
        source: MeteredLiveSource,
    ): Promise<LiveResultReuse | null> {
        // Only finished rows: a newer running or failed row for the same
        // request must not hide a fresh result
        const latest = await this.queryHistoryModel.findMostRecentByCacheKey(
            cacheKey,
            projectUuid,
            {
                excludeAgentProduced: false,
                statuses: [QueryHistoryStatus.READY],
                requireResultsFile: true,
            },
        );
        const stored = latest
            ? toStoredLiveResult(latest.queryHistory, source.cache)
            : null;
        if (stored) {
            return { kind: 'stored', stored };
        }
        const running = await this.queryHistoryModel.findMostRecentByCacheKey(
            cacheKey,
            projectUuid,
            {
                excludeAgentProduced: false,
                statuses: [
                    QueryHistoryStatus.PENDING,
                    QueryHistoryStatus.QUEUED,
                    QueryHistoryStatus.EXECUTING,
                ],
                createdAfter: new Date(Date.now() - LIVE_IN_FLIGHT_WAIT_MS),
            },
        );
        return running
            ? { kind: 'in_flight', queryUuid: running.queryUuid }
            : null;
    }

    /**
     * One live query, shaped into result rows and measured by outcome, so a
     * refusal of the rows read counts as one; rethrows what it caught.
     */
    private async executeLiveRequest(
        source: MeteredLiveSource,
        payload: ApiSourcePayload,
        limit: number,
        toResult: ApiResultShaper,
        toError: (error: unknown) => unknown = (error) => error,
    ): Promise<{
        result: LiveQueryResult;
        shaped: ApiShapedResult;
    }> {
        const connectorType = source.integration.connector;
        const startedAt = Date.now();
        this.prometheusMetrics?.trackApiSourceInflight(connectorType, 1);
        try {
            const result = await runLiveRequest(source, {
                query: payload.query,
                limit,
            });
            const shaped = await toResult(result);
            this.prometheusMetrics?.observeApiSourceRequest(
                connectorType,
                'ok',
                Date.now() - startedAt,
            );
            if (result.hasMoreRows) {
                this.prometheusMetrics?.incrementApiSourceTruncated(
                    connectorType,
                );
            }
            return { result, shaped };
        } catch (error) {
            this.prometheusMetrics?.observeApiSourceRequest(
                connectorType,
                getLiveQueryOutcome(error),
                Date.now() - startedAt,
            );
            throw toError(error);
        } finally {
            this.prometheusMetrics?.trackApiSourceInflight(connectorType, -1);
        }
    }

    /** Usage for one api query; never fails the query it describes. */
    private trackApiQueryCompleted({
        account,
        queryUuid,
        projectUuid,
        organizationUuid,
        context,
        connector,
        queryCreatedAt,
        outcome,
        errorCode = null,
        errorMessage,
        totalRowCount,
        columnsCount,
        truncated,
        cacheHit = false,
    }: {
        account: Account;
        queryUuid: string;
        projectUuid: string;
        organizationUuid: string;
        context: QueryExecutionContext;
        connector: ApiConnectorType;
        queryCreatedAt: Date;
        outcome: LiveQueryOutcome;
        errorCode?: LiveSourceErrorCode | null;
        errorMessage: string | null;
        totalRowCount: number | null;
        columnsCount: number | null;
        truncated: boolean | null;
        cacheHit?: boolean;
    }): void {
        const responseTimeMs = Date.now() - queryCreatedAt.getTime();
        void this.isExcludedFromUsage(projectUuid)
            .then((isPreviewProject) => {
                this.analytics.trackAccount(account, {
                    event: 'query.completed',
                    properties: {
                        inheritedFromProjectUuid: null,
                        queryId: queryUuid,
                        organizationId: organizationUuid,
                        projectId: projectUuid,
                        isPreviewProject,
                        status: outcome === 'ok' ? 'success' : 'error',
                        context,
                        onboardingFlow: 'new',
                        exploreName: null,
                        chartId: null,
                        dashboardId: null,
                        cacheHit,
                        executionSource: 'live_source',
                        ...this.getQueryConnectionAnalyticsProperties({
                            warehouseConnectionUuid: null,
                            warehouseType: null,
                        }),
                        connectionWarehouseType: null,
                        workloadOrigin: queryWorkloadOrigin(context),
                        responseTimeMs,
                        responseTimingBasis: 'query_submission',
                        errorMessage,
                        warehouseExecutionTimeMs: null,
                        warehousePhaseTimings: null,
                        totalRowCount,
                        columnsCount,
                        integration: connector,
                        apiQueryOutcome: outcome,
                        ...(errorCode
                            ? {
                                  errorCode,
                                  errorOrigin:
                                      getLiveSourceErrorOrigin(errorCode),
                              }
                            : {}),
                        ...(truncated !== null ? { truncated } : {}),
                    },
                });
            })
            .catch((error) => {
                this.logger.warn(
                    `Could not track api query ${queryUuid}: ${getErrorMessage(
                        error,
                    )}`,
                );
            });
    }

    /**
     * The execution tail every DuckDB query over other results shares,
     * below any feature flag or ability gate: the caller has authorized the
     * submission. The plan decides whether columns are probed or supplied
     * and which engine session runs the statement; the statement itself is
     * still checked for file access and its references for read access.
     */
    async executeAsyncDuckdbSourceQuery({
        account,
        projectUuid,
        sql,
        context,
        querySurface,
        limit,
        references,
        parameters,
        pivotConfiguration,
        plan,
        invalidateCache,
        authority = REQUEST_AUTHORITY,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: ExecuteAsyncDuckdbSourceQueryArgs): Promise<{ queryUuid: string }> {
        assertIsAccountWithOrg(account);
        switch (authority.kind) {
            case 'composer':
                authority.binding.assertExecution(account, projectUuid);
                break;
            case 'request':
                // Callers gate their own entry; the duckdb engine trusts what it is handed
                break;
            default:
                return assertUnreachable(authority, 'Unknown query authority');
        }

        const projectSummary = await this.projectModel.getSummary(projectUuid);
        const { organizationUuid } = projectSummary;
        const identityEnabled = await this.isResultIdentityEnabled(account);
        // Blocks read_parquet/read_json/... and file table paths in the raw
        // user SQL; the only file reads in the executed SQL are the reference
        // CTEs injected below after authorizing them.
        try {
            await DuckdbWarehouseClient.validateUserSqlFileAccess(sql);
            DuckdbWarehouseClient.validateSqlFunctions(sql);
        } catch (e) {
            throw new ParameterError(getErrorMessage(e));
        }

        const { maxLimit, defaultLimit } = this.lightdashConfig.query;
        const effectiveLimit = limit ?? defaultLimit;
        if (plan.columns.mode === 'discover') {
            if (!Number.isInteger(effectiveLimit) || effectiveLimit < 1) {
                throw new ParameterError('limit must be a positive integer');
            }
            if (effectiveLimit > maxLimit) {
                throw new ParameterError(
                    `limit must be at most ${maxLimit} rows`,
                );
            }
        }

        const normalizedReferences =
            references && Object.keys(references).length > 0
                ? references
                : undefined;
        const agentIdentity = normalizedReferences
            ? await this.authorizeQueryReferences({
                  account,
                  projectUuid,
                  references: normalizedReferences,
                  context,
                  querySurface,
              })
            : null;

        // Throws MissingConfigError when results storage is not configured:
        // a query without an engine is refused here, never in the background.
        // A scoped plan still needs the dialect, and its own session is
        // built once the referenced result files are known.
        const warehouseClient =
            this.composeEngineClient.createExecutionWarehouseClient({
                storage: 'results',
                scope: null,
            });

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            query_context: context,
        });

        // The row is created before references are resolved so the queryUuid
        // returns immediately even when referenced queries are still running;
        // a discover plan has the background phase fill in compiled sql,
        // fields and columns once referenced results exist.
        const resolved = await this.resolveDuckdbQueryPlan({
            plan,
            account,
            projectUuid,
            context,
            sql,
            limit: effectiveLimit,
            references,
            parameters,
            pivotConfiguration,
            warehouseClient,
            queryTags,
        });
        const accessControlOverrides = {
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        };
        const resultEntitlementFingerprint =
            getQueryResultEntitlementFingerprint({
                parameters: getQueryResultRequestParameters(
                    resolved.requestParameters,
                    {},
                ),
                controls: applyUserAccessControlOverrides(
                    await this.getUserAttributes({ account }),
                    accessControlOverrides,
                ),
                explore: null,
                metricQuery: resolved.metricQuery,
            });
        // The statement that runs is the composed one, so it is checked too:
        // a plan's composer must not be able to reach a file the raw SQL could not
        try {
            await DuckdbWarehouseClient.validateUserSqlFileAccess(resolved.sql);
            DuckdbWarehouseClient.validateSqlFunctions(resolved.sql);
        } catch (e) {
            throw new ParameterError(getErrorMessage(e));
        }

        await this.trackFirstQuery(account);

        // Parameter values change the executed SQL without changing its text
        const sharedCacheKey = QueryHistoryModel.getCacheKey(projectUuid, {
            sql: JSON.stringify({
                sql: resolved.sql,
                references: normalizedReferences ?? null,
                parameters: resolved.parameters,
                ...AsyncQueryService.getDiscoveredPivotCacheSalt(
                    resolved.columns,
                ),
            }),
            userUuid: null,
        });
        const cacheKey = (await this.isAiAccessCacheBypassEnabled(
            account,
            context,
        ))
            ? `${sharedCacheKey}.${randomUUID()}`
            : sharedCacheKey;

        const queryCreatedAt = new Date();
        const { queryUuid } = await this.createQueryHistory(
            account,
            {
                projectUuid,
                organizationUuid,
                context,
                ...(agentIdentity ? { agentIdentity } : {}),
                fields: resolved.fields,
                compiledSql: resolved.sql,
                requestParameters: resolved.requestParameters,
                usedParameters: resolved.usedParameters,
                metricQuery: resolved.metricQuery,
                cacheKey,
                pivotConfiguration: resolved.pivotConfiguration,
                originalColumns: resolved.originalColumns,
            },
            undefined,
            undefined,
            querySurface,
            {
                resultEntitlementFingerprint,
                composerChartSource: getComposerChartSource(authority),
            },
            authority,
        );
        await this.queryHistoryModel.recordResultProducer(
            queryUuid,
            projectUuid,
            account.user.id,
            AsyncQueryService.getDuckdbResultProducer({
                entitlementFingerprint: resultEntitlementFingerprint,
                hasQueryReferences: normalizedReferences !== undefined,
                authMethod: account.authentication.type,
                agentIdentity: agentIdentity ?? null,
            }),
        );
        this.prometheusMetrics?.trackQueryStateTransition(
            'new',
            QueryHistoryStatus.PENDING,
            context,
        );

        // Everything the run needs beyond the row lives in the spec, so the
        // run rebuilds itself from the row wherever it executes
        await this.queryHistoryModel.setDuckdbExecution(queryUuid, {
            references: normalizedReferences ?? {},
            engine: plan.engine,
            columns:
                resolved.columns.mode === 'discover'
                    ? {
                          mode: 'discover',
                          limit: resolved.columns.limit ?? null,
                          parameters: resolved.columns.parameters,
                      }
                    : { mode: 'supplied' },
            guard: plan.guard,
            storedCompiledSql: null,
            referenceLabels: plan.referenceLabels,
            invalidateCache: invalidateCache ?? false,
            cacheHit: false,
            refusal: null,
            accessControlOverrides: persistUserAccessControlOverrides(
                accessControlOverrides,
            ),
        });

        if (this.lightdashConfig.natsWorker.enabled) {
            await this.enqueueOnDuckdbWorker({
                queryUuid,
                projectUuid,
                account,
                queryTags,
                queryCreatedAt,
                context,
                enqueue: (payload) =>
                    this.natsClient.enqueueDuckdbQuery(payload),
                runInProcess: () =>
                    this.runDuckdbQueryInProcess(queryUuid, queryTags),
            });
        } else {
            this.runDuckdbQueryInProcess(queryUuid, queryTags);
        }

        return { queryUuid };
    }

    /** Runs a submitted DuckDB source query on this process, as a worker would. */
    private runDuckdbQueryInProcess(
        queryUuid: string,
        queryTags: RunQueryTags,
    ): void {
        void this.runAsyncDuckdbQueryFromHistory(
            queryUuid,
            'main-loop',
            queryTags,
        ).catch((e) => {
            this.logger.error(
                `Async DuckDB source query ${queryUuid} failed: ${sanitizeDuckdbError(e)}`,
            );
        });
    }

    /**
     * Hands a DuckDB source query to the worker, as a warehouse query is. A
     * deployment whose workers do not take the subject yet runs it here
     * instead, so a merge never waits on a worker that will not come.
     */
    private async enqueueOnDuckdbWorker({
        queryUuid,
        projectUuid,
        account,
        queryTags,
        queryCreatedAt,
        context,
        enqueue,
        runInProcess,
    }: {
        queryUuid: string;
        projectUuid: string;
        account: Account;
        queryTags: RunQueryTags;
        queryCreatedAt: Date;
        context: QueryExecutionContext;
        enqueue: (payload: {
            queryUuid: string;
            queryTags: RunQueryTags;
        }) => Promise<{ jobId: string }>;
        runInProcess: () => void;
    }): Promise<void> {
        try {
            const { jobId } = await enqueue({
                queryUuid,
                queryTags,
            });
            this.logger.info(
                `Enqueued DuckDB source query ${queryUuid} on NATS with job ${jobId}`,
            );
            await this.queryHistoryModel.updateStatusToQueued(queryUuid);
            this.prometheusMetrics?.trackQueryStateTransition(
                QueryHistoryStatus.PENDING,
                QueryHistoryStatus.QUEUED,
                context,
            );
        } catch (e) {
            if (e instanceof NatsNoRespondersError) {
                this.logger.warn(
                    `No NATS worker takes DuckDB source query ${queryUuid} on ${e.subject}; running it in this process`,
                );
                runInProcess();
                return;
            }
            const errorMessage = getErrorMessage(e);
            this.logger.error(
                `Failed to enqueue DuckDB source query ${queryUuid} on NATS`,
                e,
            );
            await this.queryHistoryModel.updateStatusToError(
                queryUuid,
                projectUuid,
                `Failed to enqueue DuckDB query: ${errorMessage}`,
                account,
            );
            this.prometheusMetrics?.trackQueryStateTransition(
                QueryHistoryStatus.PENDING,
                QueryHistoryStatus.ERROR,
                context,
            );
            this.trackQueryTerminalStatus(
                QueryHistoryStatus.ERROR,
                queryCreatedAt,
                context,
            );
        }
    }

    /**
     * Runs a DuckDB source query from its history row alone: the worker's
     * entry, and the in-process path when there is no worker, so both run
     * exactly the same rebuild.
     */
    public async runAsyncDuckdbQueryFromHistory(
        queryUuid: string,
        workerLabel: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<boolean> {
        const pickedUpAt = Date.now();
        // A DuckDB query may queue behind the legs it references, so it is
        // allowed their wait on top of the ordinary queue timeout
        let connectionClaimed = false;
        const canRun = await this.prepareQueuedQueryForExecution(
            queryUuid,
            workerLabel,
            this.lightdashConfig.natsWorker.queueTimeoutMs +
                AsyncQueryService.REFERENCE_WAIT_TIMEOUT_MS,
            () => {
                connectionClaimed = true;
            },
        );
        if (!canRun) {
            return false;
        }
        let args: RunDuckdbQueryArgs;
        try {
            args = await this.buildDuckdbQueryArgsFromHistory(
                queryUuid,
                queryTagsOverride,
            );
        } catch (e) {
            // The row is already claimed: a rebuild that fails must not
            // leave it executing forever
            if (connectionClaimed)
                await this.queryHistoryModel.updateClaimedQueryToError(
                    queryUuid,
                    sanitizeDuckdbError(e),
                );
            else
                await this.markClaimedQueryAsErrored(
                    queryUuid,
                    sanitizeDuckdbError(personaliseSharedSignInError(e, null)),
                );
            throw e;
        }
        const queueWaitMs = pickedUpAt - args.queryCreatedAt.getTime();
        this.prometheusMetrics?.observeComposerQueryStageDuration(
            'duckdb',
            'queue_wait',
            queueWaitMs,
        );
        await this.runDuckdbQuery(args, queueWaitMs);
        return true;
    }

    public async markClaimedQueryAsErrored(
        queryUuid: string,
        error: string,
    ): Promise<void> {
        const query = await this.queryHistoryModel.getByQueryUuid(queryUuid);
        if (!query || !query.projectUuid) return;
        const actor = AsyncQueryService.getQueryHistoryActor(query);
        await this.queryHistoryModel.updateStatusToError(
            queryUuid,
            query.projectUuid,
            error,
            {
                user: { id: actor.userUuid },
                isRegisteredUser: () => actor.isRegisteredUser,
            },
        );
    }

    private async buildDuckdbQueryArgsFromHistory(
        queryUuid: string,
        queryTagsOverride?: RunQueryTags,
    ): Promise<RunDuckdbQueryArgs> {
        const query = await this.getQueryHistoryFromHistory(queryUuid);
        const spec = await this.queryHistoryModel.getDuckdbExecution(queryUuid);
        if (spec === null) {
            throw new NotFoundError(
                `DuckDB execution spec not found in query_history for ${queryUuid}`,
            );
        }
        if (!query.projectUuid) {
            throw new NotFoundError(
                `Project not found in query_history for ${queryUuid}`,
            );
        }
        const actor = AsyncQueryService.getQueryHistoryActor(query);

        return {
            actor,
            authMethod: query.createdByActorType,
            agentIdentity: query.agentIdentity,
            invalidateCache: spec.invalidateCache,
            projectUuid: query.projectUuid,
            organizationUuid: query.organizationUuid,
            isPreviewProject: await this.isExcludedFromUsage(query.projectUuid),
            queryUuid,
            sql: query.compiledSql,
            references: {
                kind: 'queries',
                references: spec.references,
                guard:
                    spec.guard === null
                        ? null
                        : buildMergeRowCapGuard(spec.guard),
                labelByTable: spec.referenceLabels,
            },
            columns:
                spec.columns.mode === 'discover'
                    ? {
                          mode: 'discover',
                          limit: spec.columns.limit ?? undefined,
                          parameters: spec.columns.parameters,
                          pivotConfiguration:
                              query.pivotConfiguration ?? undefined,
                      }
                    : {
                          mode: 'supplied',
                          fieldsMap: query.fields,
                          usedParameters: query.usedParameters ?? null,
                          originalColumns: query.originalColumns ?? {},
                          pivotConfiguration:
                              query.pivotConfiguration ?? undefined,
                      },
            storedCompiledSql: spec.storedCompiledSql,
            engine: { kind: spec.engine },
            queryTags:
                queryTagsOverride ?? AsyncQueryService.buildQueryTags(query),
            queryCreatedAt: query.createdAt,
            queryUsage: query.requestParameters.queryUsage,
            resultEntitlementFingerprint:
                query.requestParameters.resultEntitlementFingerprint ?? null,
            accessControlOverrides: restoreUserAccessControlOverrides(
                spec.accessControlOverrides,
            ),
            cacheKey: query.cacheKey,
            context: query.context,
        };
    }

    /**
     * What the history row and the run need from a plan. Discovered columns
     * come from a placeholder composer over the raw SQL, which is also where
     * a missing parameter value refuses before any row is written. Supplied
     * columns come from the composer the plan builds, with the node's own
     * pivot stage composed on it, so the statement that runs is the
     * composer's and the column limit refuses here, before any row exists.
     */
    private async resolveDuckdbQueryPlan({
        plan,
        account,
        projectUuid,
        context,
        sql,
        limit,
        references,
        parameters,
        pivotConfiguration,
        warehouseClient,
        queryTags,
    }: {
        plan: DuckdbQueryPlan;
        account: Account;
        projectUuid: string;
        context: QueryExecutionContext;
        sql: string;
        limit: number | undefined;
        references: ExecuteAsyncDuckdbSourceQueryArgs['references'];
        parameters: ParametersValuesMap | undefined;
        pivotConfiguration: PivotConfiguration | undefined;
        warehouseClient: WarehouseClient;
        queryTags: RunQueryTags;
    }): Promise<{
        /** The statement that runs: composed for a supplied plan, raw otherwise. */
        sql: string;
        columns: DuckdbQueryColumns;
        parameters: ParametersValuesMap;
        fields: ItemsMap;
        usedParameters: ParametersValuesMap;
        metricQuery: MetricQuery;
        pivotConfiguration: PivotConfiguration | null;
        originalColumns: ResultColumns;
        requestParameters: ExecuteAsyncQueryRequestParams;
    }> {
        if (plan.columns.mode === 'supplied') {
            const composer = plan.columns.compose({
                warehouseClient,
                pivotConfiguration,
            });
            const fieldsMap = composer.getFields();
            const usedParameters = composer.getUsedParameters();
            return {
                sql: composer.getSql({
                    columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
                }),
                columns: {
                    mode: 'supplied',
                    fieldsMap,
                    usedParameters,
                    originalColumns: plan.columns.originalColumns,
                    pivotConfiguration,
                },
                parameters: usedParameters,
                fields: fieldsMap,
                usedParameters,
                metricQuery: composer.getMetricQuery(),
                pivotConfiguration: pivotConfiguration ?? null,
                originalColumns: plan.columns.originalColumns,
                requestParameters: {
                    ...plan.columns.requestParameters,
                    sql,
                    parameters: usedParameters ?? {},
                },
            };
        }

        const combinedParameters = await this.combineParameters(
            projectUuid,
            undefined,
            parameters,
        );
        const placeholderComposer = new SqlQueryComposer({
            userSql: sql,
            columns: [],
            warehouseClient,
            pivotConfiguration: undefined,
            limit,
            parameters: combinedParameters,
            dashboardFilters: undefined,
            tileUuid: undefined,
            dashboardSorts: undefined,
        });
        AsyncQueryService.throwIfMissingParameterValues(placeholderComposer);
        if (pivotConfiguration) {
            await this.preflightDiscoveredPivot({
                account,
                projectUuid,
                sql,
                limit,
                references: references ?? {},
                parameters: combinedParameters,
                pivotConfiguration,
                warehouseClient,
                queryTags,
            });
        }

        const requestParameters: ExecuteAsyncComposeSqlQueryRequestParams = {
            sql,
            limit,
            context,
            references,
            parameters: combinedParameters,
        };
        return {
            sql,
            columns: {
                mode: 'discover',
                limit,
                parameters: combinedParameters,
                pivotConfiguration,
            },
            parameters: combinedParameters,
            fields: {},
            usedParameters: placeholderComposer.getUsedParameters(),
            metricQuery: placeholderComposer.getMetricQuery(),
            pivotConfiguration: pivotConfiguration ?? null,
            originalColumns: {},
            requestParameters,
        };
    }

    /**
     * Probes a discovered-columns pivot at submission when every reference is
     * ready; otherwise the run checks it once columns exist.
     */
    private async preflightDiscoveredPivot({
        account,
        projectUuid,
        sql,
        limit,
        references,
        parameters,
        pivotConfiguration,
        warehouseClient,
        queryTags,
    }: {
        account: Account;
        projectUuid: string;
        sql: string;
        limit: number | undefined;
        references: Record<string, string>;
        parameters: ParametersValuesMap;
        pivotConfiguration: PivotConfiguration;
        warehouseClient: WarehouseClient;
        queryTags: RunQueryTags;
    }): Promise<void> {
        const columnLimit = this.lightdashConfig.pivotTable.maxColumnLimit;
        assertPivotWithinColumnLimit(pivotConfiguration, columnLimit);

        const referenced = await Promise.all(
            Object.entries(references).map(
                async ([tableName, queryUuid]) =>
                    [
                        tableName,
                        await this.queryHistoryModel.get(
                            queryUuid,
                            projectUuid,
                            account,
                        ),
                    ] as const,
            ),
        );
        const allReady = referenced.every(
            ([, queryHistory]) =>
                queryHistory.status === QueryHistoryStatus.READY,
        );
        let columns: SqlQueryColumn[];
        if (allReady) {
            const execution =
                agentExecutionContext.getStore()?.agentConnectionExecution;
            if (execution)
                await this.aiAccessService.assertActiveConnectionExecution(
                    execution,
                    projectUuid,
                    [
                        AgentCapability.ReadDiscover,
                        AgentCapability.Query,
                        AgentCapability.RawSql,
                    ],
                    true,
                );
            if (
                execution ||
                referenced.some(([, history]) =>
                    isConnectionProducedQuery(history),
                )
            )
                await this.assertCanReadStoredResultsForQueries(
                    account,
                    projectUuid,
                    referenced.map(([, history]) => history),
                    buildResultReader(account),
                );

            const bound = this.buildQueryReferenceCtes(
                Object.fromEntries(referenced),
            );
            columns = await this.probeDuckdbQueryColumns({
                sql,
                referenceCtes: bound.referenceCtes,
                parameters,
                warehouseClient:
                    this.composeEngineClient.createExecutionWarehouseClient({
                        storage: 'results',
                        scope: bound.resultFileUris,
                    }),
                queryTags,
            });
            assertPivotColumnsExist(
                pivotConfiguration,
                columns.map((column) => column.name),
            );
        } else {
            columns = getPivotColumnReferences(pivotConfiguration).map(
                (name) => ({ name, type: DimensionType.STRING }),
            );
        }

        new SqlQueryComposer({
            userSql: sql,
            columns,
            warehouseClient,
            pivotConfiguration,
            limit,
            parameters,
            dashboardFilters: undefined,
            tileUuid: undefined,
            dashboardSorts: undefined,
        }).getSql({ columnLimit });
    }

    /** A discovered pivot is not in the raw SQL, so it keys the results itself. */
    private static getDiscoveredPivotCacheSalt(columns: DuckdbQueryColumns): {
        pivotConfiguration?: PivotConfiguration;
    } {
        return columns.mode === 'discover' && columns.pivotConfiguration
            ? { pivotConfiguration: columns.pivotConfiguration }
            : {};
    }

    /** Executes DuckDB SQL over versioned external tables without persisting file URIs. */
    async executeAsyncExternalSqlQuery({
        account,
        projectUuid,
        sql,
        context,
        querySurface,
        limit,
        tables,
        parameters,
        authority = REQUEST_AUTHORITY,
    }: ExecuteAsyncExternalSqlQueryArgs): Promise<ApiExecuteAsyncSqlQueryResults> {
        assertIsAccountWithOrg(account);

        const user = {
            userUuid: account.user.id,
            organizationUuid: account.organization.organizationUuid,
        };
        const composeSqlFlag = await this.featureFlagModel.get({
            user,
            featureFlagId: FeatureFlags.ComposeSqlRunner,
        });
        if (!composeSqlFlag.enabled) {
            throw new ForbiddenError('Fusion queries are not enabled');
        }

        const projectSummary = await this.projectModel.getSummary(projectUuid);
        const { organizationUuid } = projectSummary;
        const identityEnabled = await this.isResultIdentityEnabled(account);
        // External SQL uses the same ability as compose SQL.
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Explore', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        try {
            await DuckdbWarehouseClient.validateUserSqlFileAccess(sql);
        } catch (e) {
            throw new ParameterError(getErrorMessage(e));
        }

        const tableEntries = Object.entries(tables);
        if (tableEntries.length === 0) {
            throw new ParameterError(
                'External SQL queries must name at least one external source table',
            );
        }
        const resolver = this.externalSourceTableResolver;
        if (!resolver) {
            throw new NotImplementedError(
                'External source queries need the enterprise DuckDB engine',
            );
        }

        const resolvedTables = await Promise.all(
            tableEntries.map(async ([tableName, reference]) => {
                const table = await resolver(projectUuid, reference);
                if (!table) {
                    throw new ParameterError(
                        `Unknown external source table "${reference}"`,
                    );
                }
                if (
                    table.external_source_scope ===
                        ExternalSourceScope.ATTACHMENT &&
                    table.external_source_created_by_user_uuid !==
                        account.user.id
                ) {
                    throw new AttachmentNotOwnedError();
                }
                if (!isExternalSourceReady(table.external_source_status)) {
                    throw new ParameterError(EXTERNAL_SOURCE_NOT_READY_MESSAGE);
                }
                if (!table.locator || !table.columns) {
                    throw new ParameterError(
                        `External source table "${reference}" has no ingested data yet. Refresh the source and try again`,
                    );
                }
                return {
                    tableName,
                    tableUuid: table.external_source_table_uuid,
                    version: table.version,
                    locator: table.locator,
                    columns: table.columns,
                };
            }),
        );

        const referenceCtes = resolvedTables.map(
            ({ tableName, locator, columns }) =>
                `${quoteDuckdbIdentifier(
                    tableName,
                )} AS (SELECT * FROM ${getDuckdbPreAggregateSqlTable(
                    locator,
                    columns,
                )})`,
        );

        const combinedParameters = await this.combineParameters(
            projectUuid,
            undefined,
            parameters,
        );

        await this.trackFirstQuery(account);

        // Table versions invalidate cached SQL results after refresh.
        const externalSourceSalt = resolvedTables
            .map(({ tableUuid, version }) => `esv:${tableUuid}:${version}`)
            .sort()
            .join('|');
        const sharedCacheKey = QueryHistoryModel.getCacheKey(projectUuid, {
            sql: JSON.stringify({
                sql,
                tables: [...tableEntries].sort(([a], [b]) =>
                    a.localeCompare(b),
                ),
                parameters: combinedParameters,
            }),
            userUuid: null,
            externalSourceSalt,
        });
        const cacheKey = (await this.isAiAccessCacheBypassEnabled(
            account,
            context,
        ))
            ? `${sharedCacheKey}.${randomUUID()}`
            : sharedCacheKey;

        // External-source files live in the pre-aggregates bucket, so the
        // session is that bucket's. Throws MissingConfigError without it
        const warehouseClient =
            this.composeEngineClient.createExecutionWarehouseClient({
                storage: 'externalSources',
                scope: resolvedTables.map(({ locator }) => locator.uri),
            });

        const queryTags: RunQueryTags = withAgentMarkerTag({
            ...this.getUserQueryTags(account),
            ...AsyncQueryService.getSchedulerQueryTags(),
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            query_context: context,
        });

        const placeholderComposer = new SqlQueryComposer({
            userSql: sql,
            columns: [],
            warehouseClient,
            pivotConfiguration: undefined,
            limit,
            parameters: combinedParameters,
            dashboardFilters: undefined,
            tileUuid: undefined,
            dashboardSorts: undefined,
        });

        AsyncQueryService.throwIfMissingParameterValues(placeholderComposer);

        const requestParameters: ExecuteAsyncExternalSqlQueryRequestParams = {
            sql,
            limit,
            context,
            tables,
            parameters: combinedParameters,
        };

        const resultEntitlementFingerprint =
            getQueryResultEntitlementFingerprint({
                parameters: getQueryResultRequestParameters(
                    requestParameters,
                    {},
                ),
                controls: await this.getUserAttributes({ account }),
                explore: null,
                metricQuery: placeholderComposer.getMetricQuery(),
            });

        const queryCreatedAt = new Date();
        const { queryUuid, queryUsage } = await this.createQueryHistory(
            account,
            {
                projectUuid,
                organizationUuid,
                context,
                fields: {},
                compiledSql: sql,
                requestParameters,
                usedParameters: placeholderComposer.getUsedParameters(),
                metricQuery: placeholderComposer.getMetricQuery(),
                cacheKey,
                pivotConfiguration: null,
                originalColumns: {},
            },
            undefined,
            undefined,
            querySurface,
            {
                resultEntitlementFingerprint,
                externalSourceReferences: resolvedTables.map(
                    ({ tableUuid }) => tableUuid,
                ),
            },
            authority,
        );
        const reader = buildResultReader(
            account,
            context,
            querySurface ?? null,
        );
        await this.queryHistoryModel.recordResultProducer(
            queryUuid,
            projectUuid,
            account.user.id,
            AsyncQueryService.getDuckdbResultProducer({
                entitlementFingerprint: resultEntitlementFingerprint,
                hasQueryReferences: false,
                authMethod: account.authentication.type,
                agentIdentity: reader.kind === 'agent' ? reader.claim : null,
            }),
        );
        this.prometheusMetrics?.trackQueryStateTransition(
            'new',
            QueryHistoryStatus.PENDING,
            context,
        );

        // External SQL always runs in-process: its references are bound to
        // private file URIs that only this process resolved
        this.prometheusMetrics?.trackQueryStateTransition(
            QueryHistoryStatus.PENDING,
            QueryHistoryStatus.EXECUTING,
            context,
        );
        this.prometheusMetrics?.observeQueueWaitDuration(0, context);
        void this.runDuckdbQuery(
            {
                identityEnabled,
                resultEntitlementFingerprint,
                accessControlOverrides: {},
                authMethod: account.authentication.type,
                agentIdentity: reader.kind === 'agent' ? reader.claim : null,
                actor: {
                    userUuid: account.user.id,
                    isRegisteredUser: account.isRegisteredUser(),
                    isServiceAccount: account.isServiceAccount(),
                },
                // Bound references have no results to be served from
                invalidateCache: true,
                projectUuid,
                organizationUuid,
                isPreviewProject:
                    projectSummary.type === ProjectType.PREVIEW ||
                    projectSummary.provisioningSource === 'playground',
                queryUuid,
                sql,
                references: { kind: 'bound', referenceCtes },
                columns: {
                    mode: 'discover',
                    limit,
                    parameters: combinedParameters,
                    pivotConfiguration: undefined,
                },
                // Only persist the user SQL; resolved SQL contains private URIs.
                storedCompiledSql: sql,
                engine: {
                    kind: 'externalSources',
                    files: resolvedTables,
                },
                queryTags,
                queryCreatedAt,
                queryUsage,
                cacheKey,
                context,
            },
            null,
        ).catch((e) => {
            this.logger.error(
                `Async external SQL query ${queryUuid} failed: ${sanitizeDuckdbError(e)}`,
            );
        });

        return {
            queryUuid,
            cacheMetadata: { cacheHit: false },
            parameterReferences: [],
            usedParametersValues: {},
            resolvedTimezone: null,
        };
    }

    /** How long a compose query waits for a referenced query's results. */
    private static readonly REFERENCE_WAIT_TIMEOUT_MS = 15 * 60 * 1000;

    /** The wrap keeps reference CTEs valid for SQL that starts with its own WITH chain. */
    private static wrapSqlWithReferenceCtes(
        sql: string,
        referenceCtes: string[],
    ): string {
        return referenceCtes.length > 0
            ? `WITH ${referenceCtes.join(
                  ',\n',
              )}\nSELECT * FROM (\n${sql}\n) AS lightdash_user_query`
            : sql;
    }

    /** Refuses at submit time, before a query history row exists. */
    private static throwIfMissingParameterValues(
        composer: SqlQueryComposer,
    ): void {
        const missing = composer.getMissingParameterReferences();
        if (missing.length > 0) {
            throw new ParameterError(
                `Missing values for SQL parameter(s): ${missing.join(', ')}`,
                { missingReferences: missing },
            );
        }
    }

    /**
     * The one execution tail for DuckDB queries over referenced results,
     * whatever submitted them: bind the references, resolve the output
     * columns, then execute through the standard async pipeline. Failures
     * before execution mark the query history row errored so pollers see
     * them through the standard status lifecycle.
     */
    /**
     * A DuckDB result reads only other results or bound files, never a
     * warehouse, so who produced it is known before it runs. Recording it
     * with the row keeps a read of the unfinished row from being taken for
     * a warehouse query.
     */
    private static getDuckdbResultProducer({
        entitlementFingerprint,
        hasQueryReferences,
        authMethod,
        agentIdentity,
    }: {
        entitlementFingerprint: string | null;
        hasQueryReferences: boolean;
        authMethod: QueryResultProducer['authMethod'];
        agentIdentity: QueryResultProducer['agentIdentity'];
    }): QueryResultProducer {
        return {
            entitlementFingerprint,
            version: 1,
            warehouseConnectionUuid: null,
            credentialOwner: {
                kind: hasQueryReferences ? 'derived' : 'no_warehouse_data',
            },
            authMethod,
            agentIdentity,
        };
    }

    private async runDuckdbQueryInScope(
        {
            identityEnabled: requestedIdentityEnabled = null,
            agentIdentity,
            authMethod = null,
            resultEntitlementFingerprint = null,
            accessControlOverrides,
            actor,
            invalidateCache,
            projectUuid,
            organizationUuid,
            isPreviewProject,
            queryUuid,
            sql,
            references,
            columns,
            storedCompiledSql,
            engine,
            queryTags,
            queryCreatedAt,
            queryUsage,
            cacheKey,
            context,
        }: RunDuckdbQueryArgs,
        runSpan: TraceSpan,
    ): Promise<void> {
        // The row's creator, as the model scopes writes: a worker has no
        // session, only what the row records
        const account = {
            user: { id: actor.userUuid },
            isRegisteredUser: () => actor.isRegisteredUser,
        };
        let localResults: Awaited<
            ReturnType<AsyncQueryService['downloadReferencedResults']>
        > = null;
        try {
            let resolvedIdentityEnabled: boolean | null =
                requestedIdentityEnabled;
            const fastReferences =
                references.kind === 'queries' &&
                (
                    await this.featureFlagModel.get({
                        user: { organizationUuid },
                        featureFlagId: FeatureFlags.FastDuckdbReferences,
                    })
                ).enabled;
            const bound = await this.bindDuckdbQueryReferences({
                projectUuid,
                references,
                organizationUuid,
                actor,
                agentIdentity,
                authMethod,
                fastReferences,
                accessControlOverrides,
                onIdentityResolved: (enabled) => {
                    resolvedIdentityEnabled = enabled;
                },
            });
            // A query cancelled while it waited on its references never runs
            if (
                references.kind === 'queries' &&
                (await this.isQueryCancelled(queryUuid))
            )
                return;
            if (bound.aiSignInCredentialUuid) {
                await this.queryHistoryModel.recordAiSignInCredential(
                    queryUuid,
                    projectUuid,
                    actor.userUuid,
                    bound.aiSignInCredentialUuid,
                );
            }
            localResults =
                engine.kind === 'externalSources'
                    ? await this.stageExternalSourceFiles(engine.files)
                    : null;
            const warehouseClient =
                localResults?.warehouseClient ??
                this.resolveDuckdbQueryEngine(engine, bound);
            const identityEnabled =
                resolvedIdentityEnabled ??
                (
                    await this.featureFlagModel.get({
                        user: {
                            organizationUuid,
                            ...(actor.isRegisteredUser
                                ? { userUuid: actor.userUuid }
                                : {}),
                        },
                        featureFlagId: FeatureFlags.AgentIdentity,
                    })
                ).enabled;
            const resultProducer = AsyncQueryService.getDuckdbResultProducer({
                entitlementFingerprint: resultEntitlementFingerprint,
                hasQueryReferences:
                    references.kind === 'queries' &&
                    Object.keys(references.references).length > 0,
                authMethod,
                agentIdentity,
            });
            // The results a query over other results depends on are the
            // files it reads, not the rows it referenced: a leg served from
            // cache mints a new row over the same file, so the file-based key
            // is what a later run finds
            const sharedResultsKey =
                references.kind === 'queries'
                    ? QueryHistoryModel.getCacheKey(projectUuid, {
                          sql: JSON.stringify({
                              sql,
                              files: bound.resultFileUris,
                              parameters:
                                  columns.mode === 'discover'
                                      ? columns.parameters
                                      : (columns.usedParameters ?? {}),
                              ...AsyncQueryService.getDiscoveredPivotCacheSalt(
                                  columns,
                              ),
                          }),
                          userUuid: null,
                          resultIdentity: identityEnabled
                              ? { organizationUuid, producer: resultProducer }
                              : null,
                      })
                    : cacheKey;
            // Binding has authorized this reader for every file in the key,
            // and the key carries the reader's producer, so a person reuses
            // a matching result; an agent always runs its own
            const bypassResultsCache =
                (identityEnabled && agentIdentity !== null) ||
                (isAiAccessQueryContext(context)
                    ? Boolean(bound.hasAgentResults) ||
                      (
                          await this.featureFlagModel.get({
                              user: {
                                  organizationUuid,
                                  ...(actor.isRegisteredUser
                                      ? { userUuid: actor.userUuid }
                                      : {}),
                              },
                              featureFlagId:
                                  FeatureFlags.AiAccessSkipResultsCache,
                          })
                      ).enabled
                    : false);
            const resultsKey = bypassResultsCache
                ? `${sharedResultsKey}.${queryUuid}`
                : sharedResultsKey;
            if (references.kind === 'queries') {
                const { cached, outcome } =
                    await this.lookupBackgroundResultsCache({
                        projectUuid,
                        cacheKey: resultsKey,
                        user: {
                            userUuid: actor.userUuid,
                            organizationUuid,
                            organizationName: undefined,
                        },
                        invalidateCache,
                        bypassResultsCache,
                        requesterProducer: resultProducer,
                        identityEnabled,
                    });
                this.prometheusMetrics?.incrementQueryCacheHit(
                    cached !== null,
                    context,
                    false,
                );
                runSpan.setAttribute('lightdash.cacheHit', cached !== null);
                if (cached !== null) {
                    await this.landDuckdbCacheHit({
                        actor,
                        account,
                        projectUuid,
                        organizationUuid,
                        isPreviewProject,
                        queryUuid,
                        sql,
                        columns,
                        storedCompiledSql,
                        resultsKey,
                        cached,
                        queryTags,
                        queryCreatedAt,
                        queryUsage,
                        context,
                        warehouseType: warehouseClient.credentials.type,
                    });
                    return;
                }
                await this.queryHistoryModel.recordCacheOutcome(
                    queryUuid,
                    projectUuid,
                    outcome,
                );
            }
            localResults ??=
                fastReferences && engine.kind === 'scopedToReferencedResults'
                    ? await this.downloadReferencedResults(bound.resultFiles)
                    : null;
            const queryClient =
                localResults?.warehouseClient ?? warehouseClient;
            const referenceCtes =
                localResults?.referenceCtes ?? bound.referenceCtes;
            const execution = await this.traceComposerQueryStage(
                'duckdb',
                'resolve_columns',
                {
                    name: 'duckdb.query.resolve_columns',
                    attributes: {
                        'lightdash.queryUuid': queryUuid,
                        'lightdash.columnsMode':
                            columns.mode === 'discover'
                                ? 'describe'
                                : columns.mode,
                    },
                },
                () =>
                    this.resolveDuckdbQueryColumns({
                        sql,
                        referenceCtes,
                        columns,
                        warehouseClient: queryClient,
                        queryTags,
                        isQueuedQueryCancelled: () =>
                            this.isQueryCancelled(queryUuid),
                    }),
            );

            await this.queryHistoryModel.update(
                queryUuid,
                projectUuid,
                {
                    compiled_sql:
                        storedCompiledSql ??
                        AsyncQueryService.wrapSqlWithReferenceCtes(
                            execution.query,
                            bound.referenceCtes,
                        ),
                    fields: execution.fieldsMap,
                    original_columns: execution.originalColumns,
                    // The results land under the file-based key, so the next
                    // run over the same files finds them
                    cache_key: resultsKey,
                },
                account,
            );

            // Always with the DuckDB client override, never through the NATS
            // pre-aggregate consumer, which falls back to the project
            // warehouse on DuckDB errors: that must never happen for SQL
            // written for DuckDB.
            await this.runAsyncWarehouseQuery({
                userUuid: actor.userUuid,
                organizationUuid,
                isPreviewProject,
                isRegisteredUser: actor.isRegisteredUser,
                isServiceAccount: actor.isServiceAccount,
                projectUuid,
                queryUuid,
                queryTags,
                query: AsyncQueryService.wrapSqlWithReferenceCtes(
                    execution.query,
                    referenceCtes,
                ),
                fieldsMap: execution.fieldsMap,
                usedParameters: execution.usedParameters,
                cacheKey: resultsKey,
                pivotConfiguration: execution.pivotConfiguration,
                originalColumns: execution.originalColumns,
                queryCreatedAt,
                queryUsage,
                displayTimezone: null,
                warehouseClientOverride: {
                    client: queryClient,
                    executionSource: 'composer_duckdb',
                },
                resultProducerOverride: resultProducer,
                warehouseCredentialsTypeOverride: queryClient.credentials.type,
                onComposerStageTimed: (stage, durationMs) =>
                    this.prometheusMetrics?.observeComposerQueryStageDuration(
                        'duckdb',
                        stage,
                        durationMs,
                    ),
            });
        } catch (e) {
            if (e instanceof AnalyticsQueryCancelledError) {
                return;
            }
            // A refusal is the feature working, and whoever reports the
            // outcome must tell it from a failure by reading the row alone,
            // so the refusal lands with the error status in one write
            if (e instanceof DuckdbQueryRefusal) {
                await this.queryHistoryModel.recordDuckdbRefusal(
                    queryUuid,
                    projectUuid,
                    e.refusal,
                    sanitizeDuckdbError(e),
                    account,
                );
                return;
            }
            captureAiAgentQueryError({
                error: e,
                queryTags,
                querySource: 'duckdb',
            });
            await this.queryHistoryModel.update(
                queryUuid,
                projectUuid,
                {
                    status: QueryHistoryStatus.ERROR,
                    error: sanitizeDuckdbError(
                        personaliseSharedSignInError(e, null),
                    ),
                    errored_at: new Date(),
                },
                account,
            );
        } finally {
            await localResults?.cleanup().catch((e: unknown) => {
                this.logger.warn('Failed to remove local query results', e);
            });
        }
    }

    private async isQueryCancelled(queryUuid: string): Promise<boolean> {
        const query = await this.queryHistoryModel.getByQueryUuid(queryUuid);
        return query?.status === QueryHistoryStatus.CANCELLED;
    }

    /** Lands a python query on another run's results over the same files. */
    private async landPythonCacheHit({
        account,
        queryUuid,
        projectUuid,
        resultsKey,
        cached,
        context,
        queryCreatedAt,
    }: {
        account: Account;
        queryUuid: string;
        projectUuid: string;
        resultsKey: string;
        cached: CacheHitCacheResult;
        context: QueryExecutionContext;
        queryCreatedAt: Date;
    }): Promise<void> {
        if (cached.resultProducer)
            await this.queryHistoryModel.recordResultProducer(
                queryUuid,
                projectUuid,
                account.user.id,
                cached.resultProducer,
            );
        const columns = cached.columns ?? {};
        await this.queryHistoryModel.update(
            queryUuid,
            projectUuid,
            {
                status: QueryHistoryStatus.READY,
                error: null,
                cache_key: resultsKey,
                total_row_count: cached.totalRowCount,
                columns,
                fields: pythonColumnsToFields(columns),
                results_file_name: cached.fileName,
                cache_generation: cached.cacheGeneration,
                results_created_at: cached.createdAt,
                results_updated_at: cached.updatedAt,
                results_expires_at: cached.expiresAt,
                warehouse_execution_time_ms: 0,
            },
            account,
        );
        this.queryCompletionNotifier.notify(queryUuid);
        this.prometheusMetrics?.trackQueryStateTransition(
            QueryHistoryStatus.PENDING,
            QueryHistoryStatus.READY,
            context,
        );
        this.trackQueryTerminalStatus(
            QueryHistoryStatus.READY,
            queryCreatedAt,
            context,
        );
        this.logger.info(
            `Python query ${queryUuid} served from the results cache`,
        );
    }

    /** Lands a DuckDB source query on another run's results over the same files. */
    private async landDuckdbCacheHit({
        actor,
        account,
        projectUuid,
        organizationUuid,
        isPreviewProject,
        queryUuid,
        sql,
        columns,
        storedCompiledSql,
        resultsKey,
        cached,
        queryTags,
        queryCreatedAt,
        queryUsage,
        context,
        warehouseType,
    }: {
        actor: QueryHistoryActor;
        account: Pick<Account, 'isRegisteredUser'> & {
            user: Pick<Account['user'], 'id'>;
        };
        projectUuid: string;
        organizationUuid: string;
        isPreviewProject: boolean;
        queryUuid: string;
        sql: string;
        columns: DuckdbQueryColumns;
        storedCompiledSql: string | null;
        resultsKey: string;
        cached: CacheHitCacheResult;
        queryTags: RunQueryTags;
        queryCreatedAt: Date;
        queryUsage?: QueryUsageMetadata;
        context: QueryExecutionContext;
        warehouseType: WarehouseTypes;
    }): Promise<void> {
        // The hit is on the spec before the row turns ready, so whoever polls
        // the row reads them together
        if (cached.resultProducer)
            await this.queryHistoryModel.recordResultProducer(
                queryUuid,
                projectUuid,
                actor.userUuid,
                cached.resultProducer,
            );
        await this.queryHistoryModel.markDuckdbCacheHit(queryUuid);
        await this.queryHistoryModel.update(
            queryUuid,
            projectUuid,
            {
                status: QueryHistoryStatus.READY,
                error: null,
                cache_key: resultsKey,
                compiled_sql: storedCompiledSql ?? sql,
                ...(columns.mode === 'supplied'
                    ? { fields: columns.fieldsMap }
                    : {}),
                total_row_count: cached.totalRowCount,
                columns: cached.columns,
                original_columns:
                    cached.originalColumns ??
                    (columns.mode === 'supplied'
                        ? columns.originalColumns
                        : null),
                results_file_name: cached.fileName,
                cache_generation: cached.cacheGeneration,
                results_created_at: cached.createdAt,
                results_updated_at: cached.updatedAt,
                results_expires_at: cached.expiresAt,
                pivot_values_columns: cached.pivotValuesColumns,
                pivot_total_column_count: cached.pivotTotalColumnCount,
                warehouse_execution_time_ms: 0,
            },
            account,
        );
        this.queryCompletionNotifier.notify(queryUuid);
        this.prometheusMetrics?.trackQueryStateTransition(
            QueryHistoryStatus.EXECUTING,
            QueryHistoryStatus.READY,
            context,
        );
        this.trackQueryTerminalStatus(
            QueryHistoryStatus.READY,
            queryCreatedAt,
            context,
        );
        this.analytics.track({
            ...(actor.isRegisteredUser
                ? { userId: actor.userUuid }
                : { anonymousId: 'embed' }),
            event: 'query.completed',
            properties: {
                inheritedFromProjectUuid: null,
                ...queryUsageProperties(queryTags, queryUsage),
                ...this.getQueryConnectionAnalyticsProperties({
                    warehouseConnectionUuid: null,
                    warehouseType: null,
                }),
                connectionWarehouseType: null,
                queryId: queryUuid,
                organizationId: organizationUuid,
                projectId: projectUuid,
                isPreviewProject,
                status: 'success',
                context,
                onboardingFlow: 'new',
                exploreName: queryTags.explore_name ?? null,
                chartId: queryTags.chart_uuid ?? null,
                dashboardId: queryTags.dashboard_uuid ?? null,
                cacheHit: true,
                executionSource: 'composer_duckdb',
                warehouseType,
                warehouseExecutionTimeMs: 0,
                // Served from cache — no warehouse phases to report.
                warehousePhaseTimings: null,
                totalRowCount: cached.totalRowCount,
                columnsCount: cached.columns
                    ? Object.keys(cached.columns).length
                    : null,
            },
        });
    }

    /**
     * The session a DuckDB query runs on. A scoped session is built only
     * once the references are bound, because the result files it may reach
     * are not known before the referenced queries complete.
     */
    private resolveDuckdbQueryEngine(
        engine: DuckdbQueryEngine,
        bound: BoundDuckdbQueryReferences,
    ): WarehouseClient {
        switch (engine.kind) {
            case 'client':
                return engine.warehouseClient;
            case 'externalSources':
                throw new UnexpectedServerError(
                    'External source files must be staged before execution',
                );
            case 'scopedToReferencedResults':
                return this.composeEngineClient.createExecutionWarehouseClient({
                    storage: 'results',
                    scope: bound.resultFileUris,
                });
            default:
                return assertUnreachable(engine, 'Unknown DuckDB query engine');
        }
    }

    /**
     * Copies the referenced results to a private directory for DuckDB to read.
     * Returns null when they should be read from storage instead.
     */
    private async downloadReferencedResults(
        files: BoundDuckdbQueryReferences['resultFiles'],
    ): Promise<{
        warehouseClient: WarehouseClient;
        referenceCtes: string[];
        cleanup: () => Promise<void>;
    } | null> {
        const [storageClient, ...others] = new Set(
            files.map((file) => file.storageClient),
        );
        if (!storageClient || others.length > 0) return null;
        try {
            const staged = await this.traceComposerQueryStage(
                'duckdb',
                'download_references',
                { name: 'duckdb.query.download_references', attributes: {} },
                () =>
                    stageComposerResults(
                        storageClient,
                        files.map(({ key }) => key),
                    ),
            );
            return {
                warehouseClient:
                    this.composeEngineClient.createLocalFilesWarehouseClient(
                        Object.values(staged.localPathByKey),
                    ),
                referenceCtes: files.map(({ tableName, key, columns }) => {
                    const select = getJsonlReferenceSelect(
                        staged.localPathByKey[key],
                        columns,
                    );
                    return `${quoteDuckdbIdentifier(tableName)} AS (${select})`;
                }),
                cleanup: staged.cleanup,
            };
        } catch (e) {
            this.logger.warn(
                `Reading referenced results from storage, the download failed: ${getErrorMessage(e)}`,
            );
            return null;
        }
    }

    /**
     * Resolves a query's references to the CTEs that expose them. Referenced
     * queries are waited on, then the guard runs before anything is built,
     * so a refusal never costs an execution.
     */
    private async bindDuckdbQueryReferences({
        projectUuid,
        references,
        organizationUuid,
        actor,
        agentIdentity,
        authMethod,
        fastReferences,
        accessControlOverrides,
        onIdentityResolved,
    }: {
        projectUuid: string;
        references: DuckdbQueryReferences;
        organizationUuid: string;
        actor: QueryHistoryActor;
        agentIdentity: AgentIdentityClaim | null;
        authMethod: QueryResultProducer['authMethod'];
        fastReferences: boolean;
        accessControlOverrides: UserAccessControlOverrides;
        onIdentityResolved?: (enabled: boolean) => void;
    }): Promise<BoundDuckdbQueryReferences> {
        switch (references.kind) {
            case 'bound':
                return {
                    referenceCtes: references.referenceCtes,
                    resultFileUris: [],
                    resultFiles: [],
                };
            case 'queries': {
                const referenceCount = Object.keys(
                    references.references,
                ).length;
                const completed = await this.traceComposerQueryStage(
                    'duckdb',
                    'wait_references',
                    {
                        name: 'duckdb.query.wait_references',
                        attributes: {
                            'lightdash.referenceCount': referenceCount,
                        },
                    },
                    () =>
                        this.waitForQueryReferences({
                            projectUuid,
                            references: references.references,
                            labelByTable: references.labelByTable,
                            startOnCompletion: fastReferences,
                        }),
                );
                return this.traceComposerQueryStage(
                    'duckdb',
                    'bind_references',
                    {
                        name: 'duckdb.query.bind_references',
                        attributes: {
                            'lightdash.referenceCount': referenceCount,
                            'lightdash.referenceRows': Object.values(
                                completed,
                            ).reduce(
                                (total, query) =>
                                    total + (query.totalRowCount ?? 0),
                                0,
                            ),
                        },
                    },
                    async () => {
                        const { enabled: identityEnabled } =
                            await this.featureFlagModel.get({
                                user: {
                                    organizationUuid,
                                    ...(actor.isRegisteredUser
                                        ? { userUuid: actor.userUuid }
                                        : {}),
                                },
                                featureFlagId: FeatureFlags.AgentIdentity,
                            });
                        onIdentityResolved?.(identityEnabled);
                        const execution =
                            agentExecutionContext.getStore()
                                ?.agentConnectionExecution;
                        const freshConnection = execution
                            ? await this.aiAccessService.assertActiveConnectionExecution(
                                  execution,
                                  projectUuid,
                                  [
                                      AgentCapability.ReadDiscover,
                                      AgentCapability.Query,
                                      AgentCapability.RawSql,
                                  ],
                                  true,
                              )
                            : null;
                        if (
                            Object.keys(completed).length > 0 &&
                            (identityEnabled ||
                                freshConnection ||
                                Object.values(completed).some(
                                    isConnectionProducedQuery,
                                ))
                        ) {
                            if (!actor.isRegisteredUser)
                                throw new ForbiddenError();
                            const user =
                                await this.userModel.findSessionUserAndOrgByUuid(
                                    actor.userUuid,
                                    organizationUuid,
                                );
                            let account: Account;
                            if (actor.isServiceAccount) {
                                const serviceAccount =
                                    await this.userModel.findServiceAccountByUserUuid(
                                        actor.userUuid,
                                    );
                                if (
                                    !serviceAccount ||
                                    serviceAccount.organizationUuid !==
                                        organizationUuid ||
                                    (serviceAccount.expiresAt &&
                                        serviceAccount.expiresAt <=
                                            new Date()) ||
                                    (agentIdentity &&
                                        (agentIdentity.subject.type !==
                                            'service_account' ||
                                            agentIdentity.subject.uuid !==
                                                serviceAccount.uuid))
                                ) {
                                    throw new ForbiddenError();
                                }
                                account = fromServiceAccount(
                                    { ...user, serviceAccount },
                                    '',
                                );
                            } else {
                                account =
                                    freshConnection?.account ??
                                    fromSession(user);
                            }
                            await this.assertCanReadStoredResultsForQueries(
                                account,
                                projectUuid,
                                [
                                    ...new Map(
                                        Object.values(completed).map(
                                            (reference) => [
                                                reference.queryUuid,
                                                reference,
                                            ],
                                        ),
                                    ).values(),
                                ],
                                agentIdentity
                                    ? {
                                          kind: 'agent',
                                          claim: agentIdentity,
                                          authMethod: authMethod ?? null,
                                      }
                                    : {
                                          kind: 'person',
                                          authMethod: authMethod ?? null,
                                      },
                                identityEnabled,
                                false,
                                false,
                                true,
                                false,
                                accessControlOverrides,
                            );
                        }
                        const refusal = references.guard?.(completed) ?? null;
                        if (refusal !== null) {
                            throw new DuckdbQueryRefusal(refusal, {
                                kind: 'row_cap',
                            });
                        }
                        return this.buildQueryReferenceCtes(completed);
                    },
                );
            }
            default:
                return assertUnreachable(
                    references,
                    'Unknown DuckDB query reference kind',
                );
        }
    }

    /**
     * Discover mode probes the SQL and compiles it around the columns found;
     * supplied mode executes with the caller's compile-time fields, columns
     * and pivot as they are.
     */
    private async resolveDuckdbQueryColumns({
        sql,
        referenceCtes,
        columns,
        warehouseClient,
        queryTags,
        isQueuedQueryCancelled,
    }: {
        sql: string;
        referenceCtes: string[];
        columns: DuckdbQueryColumns;
        warehouseClient: WarehouseClient;
        queryTags: RunQueryTags;
        isQueuedQueryCancelled?: () => Promise<boolean>;
    }): Promise<DuckdbQueryExecution> {
        switch (columns.mode) {
            case 'supplied':
                return {
                    query: sql,
                    fieldsMap: columns.fieldsMap,
                    usedParameters: columns.usedParameters,
                    originalColumns: columns.originalColumns,
                    pivotConfiguration: columns.pivotConfiguration,
                };
            case 'discover':
                return this.discoverDuckdbQueryColumns({
                    sql,
                    referenceCtes,
                    limit: columns.limit,
                    parameters: columns.parameters,
                    pivotConfiguration: columns.pivotConfiguration,
                    warehouseClient,
                    queryTags,
                    isQueuedQueryCancelled,
                });
            default:
                return assertUnreachable(
                    columns,
                    'Unknown DuckDB query columns mode',
                );
        }
    }

    /** Resolve parameters before DESCRIBE validates the SQL. */
    private async probeDuckdbQueryColumns({
        sql,
        referenceCtes,
        parameters,
        warehouseClient,
        queryTags,
        isQueuedQueryCancelled,
    }: {
        sql: string;
        referenceCtes: string[];
        parameters: ParametersValuesMap;
        warehouseClient: WarehouseClient;
        queryTags: RunQueryTags;
        isQueuedQueryCancelled?: () => Promise<boolean>;
    }): Promise<SqlQueryColumn[]> {
        const { replacedSql: sqlWithParameters, missingReferences } =
            safeReplaceParametersWithSqlBuilder(
                sql,
                parameters,
                warehouseClient,
            );
        if (missingReferences.size > 0) {
            const missing = Array.from(missingReferences);
            throw new ParameterError(
                `Missing values for SQL parameter(s): ${missing.join(', ')}`,
                { missingReferences: missing },
            );
        }
        const columns: SqlQueryColumn[] = [];
        const phaseTimings: WarehousePhaseTimings = {};
        const columnDiscoverySql = `DESCRIBE ${AsyncQueryService.wrapSqlWithReferenceCtes(
            applyLimitToSqlQuery({
                sqlQuery: sqlWithParameters,
                limit: undefined,
                adapterType: warehouseClient.getAdapterType(),
            }),
            referenceCtes,
        )}`;
        try {
            await warehouseClient.streamQuery(
                columnDiscoverySql,
                (chunk) => {
                    chunk.rows.forEach((row) => {
                        columns.push({
                            name: String(row.column_name),
                            type: mapFieldTypeFromDuckdbTypeName(
                                String(row.column_type),
                            ),
                        });
                    });
                },
                {
                    tags: queryTags,
                    ...(isQueuedQueryCancelled && {
                        isQueuedQueryCancelled,
                    }),
                    onPhaseTiming: (phase, durationMs) => {
                        phaseTimings[phase] =
                            (phaseTimings[phase] ?? 0) + durationMs;
                    },
                },
            );
            setPhaseTimingAttributes(trace.getActiveSpan(), phaseTimings);
        } catch (e) {
            // The DuckDB client throws raw errors (validation + engine)
            if (
                e instanceof LightdashError ||
                e instanceof AnalyticsQueryCancelledError
            ) {
                throw e;
            }
            const error = new WarehouseQueryError(getErrorMessage(e));
            error.cause = e;
            throw error;
        }
        return Object.values(
            Object.fromEntries(columns.map((column) => [column.name, column])),
        );
    }

    private async discoverDuckdbQueryColumns({
        sql,
        referenceCtes,
        limit,
        parameters,
        pivotConfiguration,
        warehouseClient,
        queryTags,
        isQueuedQueryCancelled,
    }: {
        sql: string;
        referenceCtes: string[];
        limit: number | undefined;
        parameters: ParametersValuesMap;
        pivotConfiguration: PivotConfiguration | undefined;
        warehouseClient: WarehouseClient;
        queryTags: RunQueryTags;
        isQueuedQueryCancelled?: () => Promise<boolean>;
    }): Promise<DuckdbQueryExecution> {
        const columns = await this.probeDuckdbQueryColumns({
            sql,
            referenceCtes,
            parameters,
            warehouseClient,
            queryTags,
            isQueuedQueryCancelled,
        });
        if (pivotConfiguration) {
            assertPivotColumnsExist(
                pivotConfiguration,
                columns.map((column) => column.name),
            );
        }

        // The composer sanitizes the statement it is given the way the SQL
        // runner does, so it sees the user's statement alone; the reference
        // CTEs wrap what it composes
        const composer = new SqlQueryComposer({
            userSql: sql,
            columns,
            warehouseClient,
            pivotConfiguration,
            limit,
            parameters,
            dashboardFilters: undefined,
            tileUuid: undefined,
            dashboardSorts: undefined,
        });

        // Compose columns carry only the reference, the probed type, and
        // a label derived from the reference. Metadata is never inferred
        // from the referenced queries' columns.
        const originalColumns: ResultColumns = columns.reduce((acc, col) => {
            acc[col.name] = {
                reference: col.name,
                type: col.type,
                label: friendlyName(col.name),
            };
            return acc;
        }, {} as ResultColumns);

        return {
            query: composer.getSql({
                columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
            }),
            fieldsMap: composer.getFields(),
            usedParameters: composer.getUsedParameters(),
            originalColumns,
            pivotConfiguration,
        };
    }

    /**
     * Validates, prepares and starts a merge through one interface.
     *
     * Validation is data rather than an HTTP failure so the editor can attach
     * errors to the source that caused them. A valid compilation is passed
     * into execution and never repeated.
     */
    async executeAsyncMergeQuery(
        args: ExecuteAsyncMergeQueryArgs,
    ): Promise<ApiExecuteAsyncMergeQueryResults> {
        const { chart, pivotConfiguration, ...execution } = args;
        if (pivotConfiguration) {
            return this.executeAsyncMergeQueryInternal({
                ...execution,
                pivotInput: {
                    type: 'resolved',
                    configuration: pivotConfiguration,
                },
            });
        }
        return this.executeAsyncMergeQueryInternal({
            ...execution,
            pivotInput: chart ? { type: 'chart', chart } : undefined,
        });
    }

    /** Compatibility seam for the v1 endpoint's already-derived pivot. */
    async executeLegacyAsyncMergeQuery({
        pivotConfiguration,
        ...execution
    }: Omit<ExecuteAsyncMergeQueryArgs, 'chart'> & {
        pivotConfiguration?: PivotConfiguration;
    }): Promise<ApiExecuteAsyncMergeQueryResults> {
        return this.executeAsyncMergeQueryInternal({
            ...execution,
            pivotInput: pivotConfiguration
                ? { type: 'resolved', configuration: pivotConfiguration }
                : undefined,
        });
    }

    /** Every merge surface passes through here; executed events fire from the engine that ran it. */
    private async executeAsyncMergeQueryInternal(
        args: ExecuteMergeQueryInternalArgs,
    ): Promise<ApiExecuteAsyncMergeQueryResults> {
        const { account, projectUuid, mergeQuery, context, mode } = args;
        assertIsAccountWithOrg(account);
        const submission: MergeSubmission = {
            organizationUuid: account.organization.organizationUuid,
            projectUuid,
            context,
            mergeQuery,
        };
        // A span, not wrapSentryTransaction: refusals throw and must not become Sentry issues
        return traceSpan(
            {
                op: 'merge_query.submit',
                name: 'merge_query.submit',
                attributes: {
                    'lightdash.projectUuid': projectUuid,
                    'lightdash.queryContext': context,
                    'lightdash.mergeMode': mode.type,
                    'lightdash.joinType': mergeQuery.joinType,
                    'lightdash.sourceCount': mergeQuery.sources.length,
                },
            },
            async () => {
                const outcome = await this.submitAsyncMergeQuery(args);
                if (outcome.outcome === 'refused') {
                    const refused = buildMergeRefusedEventFromErrors({
                        submission,
                        errors: outcome.errors,
                    });
                    if (refused) this.analytics.trackAccount(account, refused);
                }
                return outcome;
            },
        );
    }

    private async submitAsyncMergeQuery(
        args: ExecuteMergeQueryInternalArgs,
    ): Promise<ApiExecuteAsyncMergeQueryResults> {
        return this.mergeSubmissionQueries.run(new Map(), () =>
            this.submitAsyncMergeQueryWithCachedSources(args),
        );
    }

    private async submitAsyncMergeQueryWithCachedSources({
        account,
        projectUuid,
        mergeQuery,
        context,
        querySurface,
        invalidateCache,
        parameters,
        mode,
        pivotInput,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        authority = REQUEST_AUTHORITY,
    }: ExecuteMergeQueryInternalArgs): Promise<ApiExecuteAsyncMergeQueryResults> {
        assertIsAccountWithOrg(account);
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const effectiveMergeQuery =
            mode.type === 'export'
                ? applyMergeExportLimit({
                      mergeQuery,
                      requestedRows: mode.limit,
                      csvCellsLimit: (
                          await resolveOrganizationExportLimits(
                              this.organizationSettingsModel,
                              this.lightdashConfig.query,
                              organizationUuid,
                          )
                      ).csvCellsLimit,
                  })
                : mergeQuery;
        const compiledMerge = await this.compileMergeQuery({
            authority,
            account,
            projectUuid,
            mergeQuery: effectiveMergeQuery,
            parameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        });
        if (!isRunnableCompiledMergeQuery(compiledMerge)) {
            return {
                outcome: 'refused',
                errors: compiledMerge.errors,
                parameterReferences: compiledMerge.parameterReferences,
                fieldOrigins: compiledMerge.fieldOrigins,
            };
        }

        const columnOrder = Object.values(compiledMerge.fieldIdByColumn);
        const pivotConfiguration = (() => {
            if (pivotInput?.type === 'resolved') {
                return pivotInput.configuration;
            }
            if (pivotInput?.type === 'chart') {
                return derivePivotConfigurationFromChart(
                    pivotInput.chart,
                    buildMergeResultMetricQuery({
                        itemsMap: compiledMerge.itemsMap,
                        columnOrder,
                        sorts: compiledMerge.sorts,
                        limit: effectiveMergeQuery.limit,
                    }),
                    compiledMerge.itemsMap,
                );
            }
            return undefined;
        })();

        const query = await this.submitMergeDag({
            authority,
            account,
            projectUuid,
            organizationUuid,
            mergeQuery: effectiveMergeQuery,
            context,
            querySurface,
            invalidateCache,
            parameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides:
                intrinsicUserAttributeOverrides ?? null,
            pivotConfiguration,
            compiledMerge,
        });

        return {
            outcome: 'started',
            query,
            parameterReferences: compiledMerge.parameterReferences,
            fieldOrigins: compiledMerge.fieldOrigins,
        };
    }

    /**
     * Submits a compiled merge as a query source DAG: one semantic-layer node
     * per metric source, inheriting that query's access rules and result
     * cache, and one duckdb node that joins the materialized results with
     * the compile's join statement. Submission never blocks on the legs: the
     * join waits for their results through the standard reference wait.
     */
    private async submitMergeDag({
        account,
        projectUuid,
        organizationUuid,
        mergeQuery,
        context,
        querySurface,
        invalidateCache,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        pivotConfiguration,
        compiledMerge,
        authority,
    }: {
        authority: MergeRunAuthority;
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        mergeQuery: MergeQuery;
        context: QueryExecutionContext;
        querySurface?: QuerySurface;
        invalidateCache: boolean | undefined;
        parameters: ParametersValuesMap | undefined;
        userAttributeOverrides: UserAttributeValueMap | undefined;
        intrinsicUserAttributeOverrides: IntrinsicUserAttributes | null;
        pivotConfiguration: PivotConfiguration | undefined;
        compiledMerge: RunnableCompiledMergeQuery;
    }): Promise<ApiExecuteAsyncMetricQueryResults> {
        assertIsAccountWithOrg(account);

        const sourceRowCap = this.lightdashConfig.query.maxLimit;

        // Metric sources run whole as semantic-layer nodes (the merged
        // statement sorts and limits, and a side is never silently truncated
        // below the source row cap); result sources are already materialized
        // and the join references them by queryUuid, costing no query at all
        const metricSources = mergeQuery.sources.filter(isMergeMetricSource);
        const legNodeIdBySourceId = Object.fromEntries(
            metricSources.map((source, index) => [source.id, `leg_${index}`]),
        );
        // A leg runs the query the compile resolved, not the one submitted:
        // the compile widens a source by a join key it did not select, and
        // the join statement expects that column in the leg's results.
        const compiledLegQueryBySourceId = Object.fromEntries(
            compiledMerge.legs.flatMap((leg) =>
                leg.metricQuery ? [[leg.sourceId, leg.metricQuery]] : [],
            ),
        );
        const legNodes = metricSources.map((source) =>
            buildMergeLegNode({
                nodeId: legNodeIdBySourceId[source.id],
                metricQuery:
                    compiledLegQueryBySourceId[source.id] ?? source.metricQuery,
                sourceRowCap,
            }),
        );
        const legReferenceBySourceId = Object.fromEntries(
            mergeQuery.sources.map((source) => [
                source.id,
                isMergeResultSource(source)
                    ? source.queryUuid
                    : legNodeIdBySourceId[source.id],
            ]),
        );

        const requestParameters: ExecuteAsyncQueryRequestParams = {
            ...(authority.kind === 'document'
                ? { documentSource: authority.context.reference }
                : {}),
            context,
            invalidateCache,
            mergeQuery,
            parameters,
            pivotConfiguration,
        };
        const joinNodeId = COMPOSE_MERGE_JOIN_NODE_ID;
        const { joinNode, plan } = await this.buildMergeJoin({
            nodeId: joinNodeId,
            mergeQuery,
            compiledMerge,
            legReferenceBySourceId,
            labelBySourceId: getMergeSourceLabels({
                sources: mergeQuery.sources,
                typedColumns: compiledMerge.typedColumns,
                itemsMap: compiledMerge.itemsMap,
            }),
            legsRunAtOwnLimit: false,
            requestParameters,
            pivotConfiguration,
        });

        const columnOrder = Object.values(compiledMerge.fieldIdByColumn);

        // The DAG submits the legs, then the join with its references
        // rewritten to their queryUuids; the join waits for the legs itself
        const submittedAt = new Date();
        const { queries } = await traceSpan(
            {
                op: 'merge_query.execute',
                name: 'merge_query.execute.compose',
                attributes: {
                    'lightdash.projectUuid': projectUuid,
                    'lightdash.queryContext': context,
                    'lightdash.joinType': mergeQuery.joinType,
                },
            },
            () =>
                this.getQuerySourceService().submitQueries({
                    authority,
                    account,
                    projectUuid,
                    context,
                    querySurface,
                    queries: [...legNodes, joinNode],
                    parameters: parameters ?? {},
                    userAttributeOverrides: userAttributeOverrides ?? {},
                    intrinsicUserAttributeOverrides,
                    invalidateCache: invalidateCache ?? false,
                    plans: { [joinNodeId]: plan },
                    aiAttribution: null,
                }),
        );
        const join = queries.find((query) => query.nodeId === joinNodeId);
        if (!join) {
            throw new UnexpectedServerError(
                'The merge join node was not submitted',
            );
        }
        const legCacheHits = queries
            .filter((query) => query.nodeId !== joinNodeId)
            .map((query) => query.cacheHit);

        const submission: MergeSubmission = {
            organizationUuid,
            projectUuid,
            context,
            mergeQuery,
        };
        void this.reportComposeMergeOutcome({
            account,
            submission,
            queryUuid: join.queryUuid,
            submittedAt,
            legCacheHits,
        }).catch((e) => {
            this.logger.error(
                `Async compose merge query ${
                    join.queryUuid
                } outcome was not reported: ${getErrorMessage(e)}`,
            );
        });

        // The merged result's identity comes from the compile; the node's
        // composer carries the same items map and parameters
        return {
            queryUuid: join.queryUuid,
            cacheMetadata: { cacheHit: false },
            metricQuery: buildMergeResultMetricQuery({
                itemsMap: compiledMerge.itemsMap,
                columnOrder,
                sorts: compiledMerge.sorts,
                limit: mergeQuery.limit,
            }),
            fields: compiledMerge.itemsMap,
            warnings: [],
            parameterReferences: compiledMerge.parameterReferences,
            usedParametersValues: compiledMerge.usedParametersValues,
            resolvedTimezone: null,
        };
    }

    /** Compiles a composer merge node; a refusal throws with every reason. */
    async compileComposerMerge({
        account,
        projectUuid,
        nodeId,
        mergeQuery,
        parameters,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        sourceTitleById,
        dateZoomBySourceId,
        authority,
    }: {
        authority: RequestAuthority | ComposerAuthority;
        account: Account;
        projectUuid: string;
        nodeId: string | null;
        mergeQuery: MergeQuery;
        parameters: ParametersValuesMap;
        userAttributeOverrides: UserAttributeValueMap;
        intrinsicUserAttributeOverrides: IntrinsicUserAttributes | null;
        sourceTitleById: Record<string, string>;
        dateZoomBySourceId: Record<string, DateZoom>;
    }): Promise<RunnableCompiledMergeQuery> {
        const compiled = await this.compileMergeQuery({
            account,
            projectUuid,
            mergeQuery,
            parameters,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
            sourceTitleById,
            dateZoomBySourceId,
            authority,
            sourcesRunAsNodes: true,
        });
        if (!isRunnableCompiledMergeQuery(compiled)) {
            throw new ParameterError(
                `Merge node${nodeId ? ` "${nodeId}"` : ''} cannot run: ${compiled.errors
                    .map((error) => error.message)
                    .join(' ')}`,
            );
        }
        return {
            ...compiled,
            itemsMap: withBareCalculationItems(compiled.itemsMap, mergeQuery),
        };
    }

    /** Submits a composer merge node's join over its already-submitted source nodes. */
    async submitComposerMergeJoin({
        account,
        projectUuid,
        context,
        querySurface,
        mergeQuery,
        compiledMerge,
        legQueryUuidBySourceId,
        labelBySourceId,
        parameters,
        invalidateCache,
        authority,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: {
        account: Account;
        projectUuid: string;
        context: QueryExecutionContext;
        querySurface?: QuerySurface;
        mergeQuery: MergeQuery;
        compiledMerge: RunnableCompiledMergeQuery;
        legQueryUuidBySourceId: Record<string, string>;
        labelBySourceId: Record<string, string>;
        parameters: ParametersValuesMap;
        invalidateCache: boolean;
        authority: RequestAuthority | ComposerAuthority;
        userAttributeOverrides: UserAttributeValueMap;
        intrinsicUserAttributeOverrides: IntrinsicUserAttributes | null;
    }): Promise<{ queryUuid: string }> {
        const { joinNode, references, plan } = await this.buildMergeJoin({
            nodeId: COMPOSE_MERGE_JOIN_NODE_ID,
            mergeQuery,
            compiledMerge,
            legReferenceBySourceId: legQueryUuidBySourceId,
            labelBySourceId,
            requestParameters: {
                context,
                invalidateCache,
                mergeQuery,
                parameters,
            },
            legsRunAtOwnLimit: true,
            pivotConfiguration: undefined,
        });
        return this.executeAsyncDuckdbSourceQuery({
            account,
            projectUuid,
            sql: joinNode.sql,
            references,
            context,
            querySurface,
            parameters,
            invalidateCache,
            plan,
            authority,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        });
    }

    /** A compiled merge's join as a duckdb node and its supplied-columns plan; the caller submits the legs. */
    private async buildMergeJoin({
        nodeId,
        mergeQuery,
        compiledMerge,
        legReferenceBySourceId,
        labelBySourceId,
        legsRunAtOwnLimit,
        requestParameters,
        pivotConfiguration,
    }: {
        nodeId: string;
        mergeQuery: MergeQuery;
        compiledMerge: RunnableCompiledMergeQuery;
        legReferenceBySourceId: Record<string, string>;
        labelBySourceId: Record<string, string>;
        /** Composer legs run at their node's limit; the Explorer's at the cap. */
        legsRunAtOwnLimit: boolean;
        requestParameters: ExecuteAsyncQueryRequestParams;
        pivotConfiguration: PivotConfiguration | undefined;
    }): Promise<{
        joinNode: DuckdbSourceQuery;
        references: Record<string, string>;
        plan: DuckdbQueryPlan;
    }> {
        const sourceRowCap = this.lightdashConfig.query.maxLimit;
        const columnOrder = Object.values(compiledMerge.fieldIdByColumn);
        const referenceTableBySourceId = Object.fromEntries(
            mergeQuery.sources.map((source, index) => [
                source.id,
                composeMergeReferenceTable(index),
            ]),
        );

        // Each reference table binds to a leg node, or to an existing result
        const references = Object.fromEntries(
            Object.entries(referenceTableBySourceId).map(
                ([sourceId, tableName]) => [
                    tableName,
                    legReferenceBySourceId[sourceId],
                ],
            ),
        );
        // Only the legs this merge ran are checked against the cap; a
        // referenced result's row count is its own query's concern
        const legLabelByReferenceTable = Object.fromEntries(
            mergeQuery.sources
                .filter(isMergeMetricSource)
                .map((source) => [
                    referenceTableBySourceId[source.id],
                    labelBySourceId[source.id],
                ]),
        );
        const originalColumns: ResultColumns = buildComposeMergeOriginalColumns(
            {
                typedColumns: compiledMerge.typedColumns,
                itemsMap: compiledMerge.itemsMap,
                usedParametersValues: compiledMerge.usedParametersValues,
                legReferenceBySourceId,
            },
        );

        // The join node carries the compile's core and its own pivot; the
        // node composes the pivot stage and terminal wrapper for the engine,
        // so nothing here knows whether the merge is pivoted
        const joinNode: DuckdbSourceQuery = {
            sourceType: QuerySourceType.DUCKDB,
            nodeId,
            sql: compiledMerge.coreSql,
            references,
            pivotConfiguration,
        };
        const compose: DuckdbQueryPlanComposer = ({
            warehouseClient,
            pivotConfiguration: pivot,
        }) =>
            new MergeQueryComposer({
                coreSql: compiledMerge.coreSql,
                terminalWrapper: compiledMerge.terminalWrapper,
                itemsMap: compiledMerge.itemsMap,
                typedColumns: compiledMerge.typedColumns,
                columnOrder,
                sorts: compiledMerge.sorts,
                limit: mergeQuery.limit,
                parameterReferences: compiledMerge.parameterReferences,
                usedParametersValues: compiledMerge.usedParametersValues,
                warehouseClient,
                pivotConfiguration: pivot,
            });
        // A pivot the composer refuses fails here, before any leg runs; the
        // join node composes again with the same inputs when it executes
        compose({
            warehouseClient:
                this.composeEngineClient.createExecutionWarehouseClient({
                    storage: 'results',
                    scope: null,
                }),
            pivotConfiguration,
        }).getSql({
            columnLimit: this.lightdashConfig.pivotTable.maxColumnLimit,
        });
        const plan: DuckdbQueryPlan = {
            columns: {
                mode: 'supplied',
                compose,
                originalColumns,
                requestParameters,
            },
            // A merge calculation is user SQL: it runs on a session that
            // reaches only the leg files it joins
            engine: 'scopedToReferencedResults',
            // Only the legs this merge ran are checked against the cap; a
            // referenced result's row count is its own query's concern
            guard: {
                legLabelByReferenceTable,
                sourceRowCap,
                ...(legsRunAtOwnLimit
                    ? {
                          legLimitByReferenceTable: Object.fromEntries(
                              mergeQuery.sources
                                  .filter(isMergeMetricSource)
                                  .map((source) => [
                                      referenceTableBySourceId[source.id],
                                      source.metricQuery.limit,
                                  ]),
                          ),
                      }
                    : {}),
            },
            referenceLabels: legLabelByReferenceTable,
        };

        // A statement that reads files is refused before any leg runs; the
        // join node checks it again when it submits
        try {
            await DuckdbWarehouseClient.validateUserSqlFileAccess(
                compiledMerge.coreSql,
            );
        } catch (e) {
            throw new ParameterError(getErrorMessage(e));
        }

        return { joinNode, references, plan };
    }

    /**
     * Reads the join's terminal state once it lands in query history. Polling
     * rather than awaiting the run keeps this correct wherever the join
     * executes; the wait covers the legs' own wait plus the join.
     */
    private async reportComposeMergeOutcome({
        account,
        submission,
        queryUuid,
        submittedAt,
        legCacheHits,
    }: {
        account: Account;
        submission: MergeSubmission;
        queryUuid: string;
        submittedAt: Date;
        legCacheHits: boolean[];
    }): Promise<void> {
        const history = await this.queryHistoryModel.pollForQueryCompletion({
            queryUuid,
            account,
            projectUuid: submission.projectUuid,
            throwOnCancelled: false,
            throwOnError: false,
            timeoutMs: 2 * AsyncQueryService.REFERENCE_WAIT_TIMEOUT_MS,
        });
        // The run records a refusal on the row, wherever it ran
        const spec = await this.queryHistoryModel.getDuckdbExecution(queryUuid);
        const outcome = resolveComposeMergeOutcome({
            history,
            rowCapRefused: spec?.refusal?.kind === 'row_cap',
        });
        const durationMs = Date.now() - submittedAt.getTime();
        switch (outcome.kind) {
            case 'refused_row_cap':
                this.analytics.trackAccount(
                    account,
                    buildMergeRefusedEvent({
                        submission,
                        kinds: ['row_cap'],
                        queryId: queryUuid,
                    }),
                );
                return;
            case 'ready':
                this.analytics.trackAccount(
                    account,
                    buildMergeExecutedEvent({
                        submission,
                        queryId: queryUuid,
                        engine: 'compose',
                        status: 'ready',
                        cacheHit: spec?.cacheHit ?? false,
                        legCacheHits,
                        rowCount: outcome.rowCount,
                        durationMs,
                        joinExecutionTimeMs: outcome.joinExecutionTimeMs,
                    }),
                );
                return;
            case 'cancelled':
            case 'error':
                this.analytics.trackAccount(
                    account,
                    buildMergeExecutedEvent({
                        submission,
                        queryId: queryUuid,
                        engine: 'compose',
                        status: outcome.kind,
                        cacheHit: false,
                        legCacheHits,
                        rowCount: null,
                        durationMs,
                        joinExecutionTimeMs: null,
                    }),
                );
                return;
            default:
                assertUnreachable(outcome, 'Unknown compose merge outcome');
        }
    }

    /**
     * Result sources resolve from the caller's own query history: creator-
     * scoped lookup, READY with unexpired results, and stored field metadata
     * to validate and type the merge against. Failures phrase as fragments —
     * the compiler prefixes them with the source at fault.
     */
    protected async getMergeResultSourceMetadata(
        account: Account,
        projectUuid: string,
        queryUuid: string,
    ): Promise<{ metricQuery: MetricQuery; fields: ItemsMap }> {
        const queryHistory = await this.getSubmissionQueryHistory(
            account,
            projectUuid,
            queryUuid,
        );
        if (!this.mergeSubmissionQueries.getStore()) {
            await this.assertCanReadStoredResults(
                account,
                projectUuid,
                queryHistory,
            );
        }
        await this.assertSavedChartQuerySourceAccess(
            account,
            projectUuid,
            queryHistory,
        );
        if (queryHistory.status !== QueryHistoryStatus.READY) {
            throw new ParameterError(
                `its results are not ready (status: ${queryHistory.status}).`,
            );
        }
        if (
            queryHistory.resultsExpiresAt &&
            queryHistory.resultsExpiresAt < new Date()
        ) {
            throw new ParameterError(
                'its results have expired. Re-run the query and merge the new result.',
            );
        }
        const cutShortError = getMergeResultSourceCutShortError({
            limit: queryHistory.metricQuery.limit,
            totalRowCount: queryHistory.totalRowCount,
        });
        if (cutShortError !== null) {
            throw new ParameterError(cutShortError);
        }
        if (Object.keys(queryHistory.fields).length === 0) {
            throw new ParameterError(
                'its results carry no field metadata to merge on.',
            );
        }
        return {
            metricQuery: queryHistory.metricQuery,
            fields: queryHistory.fields,
        };
    }

    private async prepareSqlChartAsyncQueryArgs({
        account,
        projectUuid,
        organizationUuid,
        sql,
        config,
        context,
        querySurface,
        dashboardFilters,
        dashboardSorts,
        limit,
        tileUuid,
        parameters,
        pivotConfiguration,
        chartUuid,
        dashboardUuid,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
        requestedConnectionUuid = null,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        sql: string;
        config?: SqlChart['config'];
        context: QueryExecutionContext;
        querySurface?: QuerySurface;
        dashboardFilters?: ExecuteAsyncDashboardSqlChartArgs['dashboardFilters'];
        dashboardSorts?: ExecuteAsyncDashboardSqlChartArgs['dashboardSorts'];
        limit?: number;
        tileUuid?: string;
        parameters?: ParametersValuesMap;
        pivotConfiguration?: PivotConfiguration;
        chartUuid?: string;
        dashboardUuid?: string;
        userAttributeOverrides?: UserAttributeValueMap;
        intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
        requestedConnectionUuid?: string | null;
    }) {
        const startTime = performance.now();

        // 1. Warehouse Client & Credentials + 2. User Attributes
        // These are independent, so load them in parallel.
        const sectionStartWarehouse = performance.now();
        const userAttributesPromise = this.getUserAttributes({ account });
        const [result] = await Promise.all([
            this.warehouseClientFactory.withWarehouseClient(
                {
                    kind: 'binding',
                    projectUuid,
                    binding: chartUuid
                        ? { kind: 'sqlChart', savedSqlUuid: chartUuid }
                        : {
                              kind: 'connection',
                              warehouseConnectionUuid: requestedConnectionUuid,
                          },
                },
                connectionContextFromAccount(account, {
                    organizationUuid,
                    queryContext: context,
                    surface:
                        querySurface === undefined
                            ? undefined
                            : connectionSurfaceFromQuerySurface(
                                  querySurface,
                                  context,
                              ),
                }),
                async ({
                    warehouseClient,
                    warehouseCredentials,
                    warehouseConnectionUuid,
                    connectionRoute,
                    aiPlan,
                }) => {
                    const { userAttributes, intrinsicUserAttributes } =
                        applyUserAccessControlOverrides(
                            await userAttributesPromise,
                            {
                                userAttributeOverrides,
                                intrinsicUserAttributeOverrides,
                            },
                        );
                    const warehouseSqlBuilder = warehouseSqlBuilderFromType(
                        warehouseCredentials.type,
                        warehouseCredentials.startOfWeek,
                    );
                    const baseQueryTags: RunQueryTags = withAgentMarkerTag(
                        {
                            ...this.getUserQueryTags(account),
                            ...AsyncQueryService.getSchedulerQueryTags(),
                            organization_uuid: organizationUuid,
                            project_uuid: projectUuid,
                            query_context: context,
                            ...(chartUuid ? { chart_uuid: chartUuid } : {}),
                            ...(dashboardUuid
                                ? { dashboard_uuid: dashboardUuid }
                                : {}),
                        },
                        aiPlan?.agentIdentity ?? null,
                    );
                    const queryTags =
                        AsyncQueryService.addUserAttributeQueryTags(
                            baseQueryTags,
                            { userAttributes, intrinsicUserAttributes },
                        );
                    const durationWarehouseAndUserAttributes =
                        performance.now() - sectionStartWarehouse;

                    // 3. Column Discovery
                    const sectionStartColumnDiscovery = performance.now();
                    // Replace user attributes first
                    const sqlWithUserAttributes =
                        replaceUserAttributesAsStrings(
                            sql,
                            intrinsicUserAttributes,
                            userAttributes,
                            withValuesMarkedAsData(warehouseSqlBuilder),
                            { noWrap: true },
                        );

                    // Then replace parameters in SQL before running column discovery query
                    const {
                        replacedSql: columnDiscoverySql,
                        missingReferences: columnDiscoveryMissingParameters,
                    } = safeReplaceParametersWithSqlBuilder(
                        sqlWithUserAttributes,
                        parameters ?? {},
                        warehouseSqlBuilder,
                    );

                    if (columnDiscoveryMissingParameters.size > 0) {
                        const missing = Array.from(
                            columnDiscoveryMissingParameters,
                        );
                        throw new ParameterError(
                            `Missing values for SQL parameter(s): ${missing.join(', ')}`,
                            { missingReferences: missing },
                        );
                    }

                    const columns = await discoverColumns({
                        warehouseClient,
                        sql: unmarkBraces(columnDiscoverySql),
                        tags: queryTags,
                        projectUuid,
                        context,
                        logger: this.logger,
                        prometheusMetrics: this.prometheusMetrics,
                    });
                    const durationColumnDiscovery =
                        performance.now() - sectionStartColumnDiscovery;

                    // 4. Query Building
                    const sectionStartQueryBuilding = performance.now();
                    // Convert to ResultColumns format for storing as original columns
                    const originalColumns: ResultColumns = columns.reduce(
                        (acc, col) => {
                            acc[col.name] = {
                                reference: col.name,
                                type: col.type,
                            };
                            return acc;
                        },
                        {} as ResultColumns,
                    );

                    // Pivot comes from the request (SQL runner) or the chart config
                    // (saved/dashboard SQL charts).
                    const resolvedPivotConfiguration =
                        AsyncQueryService.getSqlChartPivotConfiguration(
                            pivotConfiguration,
                            config,
                        );

                    const composer = new SqlQueryComposer(
                        {
                            userSql: sqlWithUserAttributes,
                            columns,
                            warehouseClient,
                            pivotConfiguration: resolvedPivotConfiguration,
                            limit,
                            parameters,
                            dashboardFilters,
                            tileUuid,
                            dashboardSorts,
                        },
                        { userAttributes, intrinsicUserAttributes },
                    );
                    const durationQueryBuilding =
                        performance.now() - sectionStartQueryBuilding;

                    const sectionStartSqlGeneration = performance.now();
                    const compiled = composer.compile();
                    const durationSqlGeneration =
                        performance.now() - sectionStartSqlGeneration;

                    const totalTime = performance.now() - startTime;

                    this.logger.info(
                        `prepareSqlChartAsyncQueryArgs completed in ${totalTime.toFixed(2)}`,
                        {
                            event: 'prepare_sql_chart_async_query_args.completed',
                            projectUuid,
                            totalTimeMs: totalTime,
                            warehouseAndUserAttributesMs:
                                durationWarehouseAndUserAttributes,
                            columnDiscoveryMs: durationColumnDiscovery,
                            queryBuildingMs: durationQueryBuilding,
                            sqlGenerationMs: durationSqlGeneration,
                            ...queryTags,
                        },
                    );

                    return {
                        metricQuery: composer.getMetricQuery(),
                        pivotConfiguration: composer.getPivotConfiguration(),
                        virtualView: composer.getExplore(),
                        queryTags,
                        warehouseCredentials: copyWarehouseCredentialVersions(
                            {
                                ...warehouseCredentials,
                                userWarehouseCredentialsUuid:
                                    warehouseCredentials.userWarehouseCredentialsUuid,
                            },
                            warehouseCredentials,
                        ),
                        warehouseConnectionUuid,
                        connectionRoute,
                        aiPlan,
                        queryComposer: composer,
                        parameterReferences: Array.from(
                            compiled.parameterReferences,
                        ),
                        missingParameterReferences: Array.from(
                            compiled.missingParameterReferences,
                        ),
                        appliedDashboardFilters:
                            composer.getAppliedDashboardFilters(),
                        originalColumns,
                        usedParameters: compiled.usedParameters,
                    };
                },
            ),
            userAttributesPromise,
        ]);
        return result;
    }

    async executeAsyncSqlChartQuery(
        args: ExecuteAsyncSqlChartArgs,
    ): Promise<ApiExecuteAsyncSqlQueryResults> {
        const sqlChart = isExecuteAsyncSqlChartByUuid(args)
            ? await this.savedSqlModel.getByUuid(args.savedSqlUuid, {
                  projectUuid: args.projectUuid,
              })
            : await this.savedSqlModel.getBySlug(args.projectUuid, args.slug);

        if (!sqlChart) {
            throw new Error('Either chartUuid or slug must be provided');
        }

        const {
            account,
            projectUuid,
            context,
            querySurface,
            invalidateCache,
            limit,
        } = args;

        await this.assertSavedChartAccess(account, 'view', sqlChart);

        // Combine default parameter values with request parameters first
        const combinedParameters = await this.combineParameters(
            projectUuid,
            undefined,
            args.parameters,
        );

        // `FROM live.<table>` runs as SQL on that live table, not on the warehouse
        const liveExploreName = await this.findLiveSqlExploreName(
            projectUuid,
            sqlChart.sql,
        );
        if (liveExploreName) {
            const { appliedDashboardFilters: _, ...liveResult } =
                await this.executeLiveSqlChartQuery({
                    account,
                    projectUuid,
                    organizationUuid: sqlChart.organization.organizationUuid,
                    exploreName: liveExploreName,
                    sql: sqlChart.sql,
                    config: sqlChart.config,
                    context,
                    querySurface,
                    invalidateCache,
                    limit: limit ?? sqlChart.limit,
                    parameters: combinedParameters,
                    userAttributeOverrides: args.userAttributeOverrides,
                    intrinsicUserAttributeOverrides:
                        args.intrinsicUserAttributeOverrides,
                });
            return liveResult;
        }

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
            queryTags,
            metricQuery,
            queryComposer,
            originalColumns,
            parameterReferences,
            usedParameters,
        } = await this.prepareSqlChartAsyncQueryArgs({
            account,
            context,
            querySurface,
            projectUuid: sqlChart.project.projectUuid,
            organizationUuid: sqlChart.organization.organizationUuid,
            sql: sqlChart.sql,
            config: sqlChart.config,
            limit: limit ?? sqlChart.limit,
            parameters: combinedParameters,
            chartUuid: sqlChart.savedSqlUuid,
            userAttributeOverrides: args.userAttributeOverrides,
            intrinsicUserAttributeOverrides:
                args.intrinsicUserAttributeOverrides,
        });

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid: sqlChart.organization.organizationUuid,
                chart: { uuid: sqlChart.savedSqlUuid },
                resultSource: {
                    savedSqlUuid: sqlChart.savedSqlUuid,
                    dashboardUuid: null,
                    tileUuid: null,
                },
                queryTags,
                context,
                querySurface,
                queryComposer,
                originalColumns,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
            },
            {
                sql: sqlChart.sql,
                query: metricQuery,
                parameters: combinedParameters,
                invalidateCache,
            },
        );

        return {
            queryUuid,
            cacheMetadata,
            parameterReferences,
            usedParametersValues: usedParameters,
            resolvedTimezone: null,
        };
    }

    async executeAsyncDashboardSqlChartQuery(
        args: ExecuteAsyncDashboardSqlChartArgs,
        embedDashboard?: DashboardDAO,
    ): Promise<ApiExecuteAsyncDashboardSqlChartQueryResults> {
        // An embed token can call this route directly, so its parameter rules apply here too
        const { parameters, excludedParameterKeys } =
            AsyncQueryService.getAccountParameterInputs(
                args.account,
                args.parameters,
                args.excludedParameterKeys,
            );
        const savedChart = isExecuteAsyncDashboardSqlChartByUuid(args)
            ? await this.savedSqlModel.getByUuid(args.savedSqlUuid, {
                  projectUuid: args.projectUuid,
              })
            : await this.savedSqlModel.getBySlug(args.projectUuid, args.slug);

        if (!savedChart) {
            throw new Error('Either chartUuid or slug must be provided');
        }

        const {
            account,
            projectUuid,
            tileUuid: requestedTileUuid,
            dashboardUuid: requestDashboardUuid,
            context,
            querySurface,
            invalidateCache,
            dashboardFilters: requestedDashboardFilters,
            dashboardSorts,
        } = args;

        let dashboardUuid: string | undefined = requestDashboardUuid;
        let tileUuid = requestedTileUuid;
        let dashboardFilters = requestedDashboardFilters;
        let { limit } = args;

        // For JWT users without write actions, the dashboard scope is bound to
        // the token. Write-action embeds may also use a dashboard from their write space.
        if (isJwtUser(account)) {
            const jwtDashboardContext = await this.getJwtDashboardQueryContext(
                account,
                projectUuid,
                requestDashboardUuid,
            );
            dashboardUuid = jwtDashboardContext.dashboardUuid;
        }

        if (!dashboardUuid) {
            throw new ForbiddenError(
                'JWT does not grant access to a dashboard',
            );
        }
        const resolvedDashboardUuid = dashboardUuid;

        if (isJwtUser(account)) {
            const { embedWriteUser } = account;
            const canUseWriteDashboard =
                embedWriteUser &&
                getEmbedWriteSpaceUuids(
                    account.authentication.data.writeActions,
                ).includes(savedChart.space.uuid);

            if (canUseWriteDashboard) {
                await this.assertSavedChartViewAccessForUser(embedWriteUser, {
                    organizationUuid: savedChart.organization.organizationUuid,
                    projectUuid: savedChart.project.projectUuid,
                    spaceUuid: savedChart.space.uuid,
                    savedSqlUuid: savedChart.savedSqlUuid,
                });
            } else {
                await this.permissionsService.checkEmbedSqlChartPermissions(
                    account,
                    savedChart.savedSqlUuid,
                );
            }

            // Every embed token runs a saved tile under its stored dashboard filters
            const dashboard =
                embedDashboard ??
                (await this.dashboardModel.getByIdOrSlug(
                    resolvedDashboardUuid,
                    { projectUuid },
                ));
            // Tile-scoped filters and controls only hold if the tile shows this chart
            const matchingTiles = dashboard.tiles.filter(
                (tile) =>
                    isDashboardSqlChartTile(tile) &&
                    tile.properties.savedSqlUuid === savedChart.savedSqlUuid &&
                    (!requestedTileUuid || tile.uuid === requestedTileUuid),
            );
            if (matchingTiles.length === 1) {
                tileUuid = matchingTiles[0].uuid;
                dashboardFilters = getEffectiveEmbedDashboardFilters(
                    dashboard,
                    tileUuid,
                    account.access.filtering,
                    requestedDashboardFilters,
                ).filters;
            } else {
                // Only an actor who can edit the dashboard may preview a tile it has not saved yet
                const canPreviewUnsavedTile =
                    !!embedWriteUser &&
                    canUseWriteDashboard &&
                    !!requestedTileUuid &&
                    !dashboard.tiles.some(
                        (tile) => tile.uuid === requestedTileUuid,
                    ) &&
                    getEmbedWriteSpaceUuids(
                        account.authentication.data.writeActions,
                    ).includes(dashboard.spaceUuid) &&
                    (await this.canUserAccessDashboard(
                        embedWriteUser,
                        'update',
                        dashboard,
                    ));
                if (!canPreviewUnsavedTile) {
                    throw new ParameterError(
                        'Select a matching dashboard tile for this SQL chart',
                    );
                }
            }
            if (
                !this.canEmbedSetTileRowLimit(
                    account,
                    savedChart.organization.organizationUuid,
                    projectUuid,
                    dashboard.uuid,
                )
            ) {
                limit = undefined;
            }
        } else {
            await this.assertSavedChartAccess(account, 'view', savedChart);
        }

        const [tileParameterLayer, projectParameters] = await Promise.all([
            this.getDashboardTileParameterLayer({
                dashboardUuid: resolvedDashboardUuid,
                projectUuid,
                organizationUuid: savedChart.organization.organizationUuid,
                tileUuid,
                chartSavedValues: {},
                requestParameters: undefined,
                appResolved: {
                    account,
                    parameters,
                    excludedParameterKeys,
                },
            }),
            this.projectParametersModel.find(projectUuid),
        ]);

        // Combine default parameter values, dashboard parameters, and request parameters first
        const combinedParameters = await this.combineParameters(
            projectUuid,
            undefined,
            omit(parameters, tileParameterLayer.excludedKeys),
            tileParameterLayer.dashboardValues,
            projectParameters,
        );
        const resolvedDashboardFilters = await resolveDashboardDateFilters({
            tileUuid,
            dashboardFilters,
            findExploreContainingTable: (tableName) =>
                this.projectModel.findExploreContainingTable(
                    projectUuid,
                    tableName,
                ),
        });

        // `FROM live.<table>` runs as SQL on that live table, not on the warehouse
        const liveExploreName = await this.findLiveSqlExploreName(
            projectUuid,
            savedChart.sql,
        );
        if (liveExploreName) {
            const liveResult = await this.executeLiveSqlChartQuery({
                account,
                projectUuid,
                organizationUuid: savedChart.organization.organizationUuid,
                exploreName: liveExploreName,
                sql: savedChart.sql,
                config: savedChart.config,
                context,
                querySurface,
                invalidateCache,
                limit: limit ?? savedChart.limit,
                parameters: combinedParameters,
                dashboardFilters: resolvedDashboardFilters,
                dashboardSorts,
                tileUuid,
                userAttributeOverrides: args.userAttributeOverrides,
                intrinsicUserAttributeOverrides:
                    args.intrinsicUserAttributeOverrides,
            });
            return {
                ...liveResult,
                appliedDashboardFilters: liveResult.appliedDashboardFilters ?? {
                    metrics: [],
                    dimensions: [],
                    tableCalculations: [],
                },
            };
        }

        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
            queryTags,
            metricQuery,
            queryComposer,
            appliedDashboardFilters,
            originalColumns,
            parameterReferences,
            usedParameters,
        } = await this.prepareSqlChartAsyncQueryArgs({
            account,
            context,
            querySurface,
            projectUuid: savedChart.project.projectUuid,
            organizationUuid: savedChart.organization.organizationUuid,
            sql: savedChart.sql,
            config: savedChart.config,
            tileUuid,
            dashboardFilters: resolvedDashboardFilters,
            dashboardSorts,
            limit: limit ?? savedChart.limit,
            parameters: combinedParameters,
            chartUuid: savedChart.savedSqlUuid,
            dashboardUuid,
            userAttributeOverrides: args.userAttributeOverrides,
            intrinsicUserAttributeOverrides:
                args.intrinsicUserAttributeOverrides,
        });

        const { queryUuid, cacheMetadata } = await this.executeAsyncQuery(
            {
                account,
                projectUuid,
                organizationUuid: savedChart.organization.organizationUuid,
                chart: { uuid: savedChart.savedSqlUuid },
                resultSource: {
                    savedSqlUuid: savedChart.savedSqlUuid,
                    dashboardUuid: resolvedDashboardUuid,
                    tileUuid,
                },
                queryTags,
                context,
                querySurface,
                queryComposer,
                originalColumns,
                warehouseCredentials,
                agentIdentity: aiPlan?.agentIdentity ?? null,
                inheritedFromProjectUuid:
                    aiPlan?.identity === 'ai_service_account'
                        ? aiPlan.inheritedFromProjectUuid
                        : null,
                aiPrincipalUuid: getAiExecutionCredentialUuid(aiPlan ?? null),
                warehouseConnectionUuid,
                connectionRoute,
            },
            {
                sql: savedChart.sql,
                query: metricQuery,
                parameters: combinedParameters,
                invalidateCache,
            },
        );

        return {
            queryUuid,
            cacheMetadata,
            appliedDashboardFilters: appliedDashboardFilters || {
                metrics: [],
                dimensions: [],
                tableCalculations: [],
            },
            parameterReferences,
            usedParametersValues: usedParameters,
            resolvedTimezone: null,
        };
    }

    /**
     * Poll for query completion with exponential backoff.
     * Throws on CANCELLED, ERROR, or timeout. A timeout cancels the query
     * if it is still running.
     */
    async pollForQueryCompletion({
        account,
        projectUuid,
        queryUuid,
        initialBackoffMs = 500,
        maxBackoffMs = 2000,
        timeoutMs = 5 * 60 * 1000, // 5 min default
        abortSignal,
        source = 'other',
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        initialBackoffMs?: number;
        maxBackoffMs?: number;
        timeoutMs?: number;
        abortSignal?: AbortSignal;
        source?: QueryPollingSource;
    }): Promise<void> {
        try {
            await this.queryHistoryModel.pollForQueryCompletion({
                queryUuid,
                account,
                projectUuid,
                initialBackoffMs,
                maxBackoffMs,
                timeoutMs,
                abortSignal,
            });
        } catch (error) {
            if (error instanceof QueryPollingTimeoutError) {
                this.prometheusMetrics?.incrementQueryPollingTimeout(source);
                await this.cancelTimedOutQuery({
                    account,
                    projectUuid,
                    queryUuid,
                });
                throw new QueryPollingTimeoutError(error.timeoutMs, source);
            }
            throw error;
        }
    }

    private async cancelTimedOutQuery({
        account,
        projectUuid,
        queryUuid,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
    }): Promise<void> {
        try {
            const history = await this.queryHistoryModel.get(
                queryUuid,
                projectUuid,
                account,
            );
            if (
                [
                    QueryHistoryStatus.PENDING,
                    QueryHistoryStatus.QUEUED,
                    QueryHistoryStatus.EXECUTING,
                ].includes(history.status)
            ) {
                await this.cancelAsyncQuery({
                    account,
                    projectUuid,
                    queryUuid,
                });
            }
        } catch (error) {
            this.logger.warn(
                `Failed to cancel query ${queryUuid} after polling timed out: ${getErrorMessage(
                    error,
                )}`,
            );
        }
    }

    async pollQueryHistoryUntilDeadline({
        account,
        projectUuid,
        queryUuid,
        deadlineMs,
        pollIntervalMs,
        signal,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        deadlineMs: number;
        pollIntervalMs: number;
        signal?: AbortSignal;
    }): Promise<QueryHistory> {
        let lastQueryHistory: QueryHistory | undefined;

        for await (const queryHistory of this.streamQueryHistoryUntilDeadline({
            account,
            projectUuid,
            queryUuid,
            deadlineMs,
            pollIntervalMs,
            signal,
        })) {
            lastQueryHistory = queryHistory;

            switch (queryHistory.status) {
                case QueryHistoryStatus.PENDING:
                case QueryHistoryStatus.QUEUED:
                case QueryHistoryStatus.EXECUTING:
                    break;
                case QueryHistoryStatus.CANCELLED:
                case QueryHistoryStatus.ERROR:
                case QueryHistoryStatus.EXPIRED:
                case QueryHistoryStatus.READY:
                    return queryHistory;
                default:
                    return assertUnreachable(
                        queryHistory.status,
                        'Unknown query status',
                    );
            }
        }

        if (!lastQueryHistory) {
            throw new UnexpectedServerError('Query polling did not run');
        }

        return lastQueryHistory;
    }

    /**
     * Execute metric query and wait for all results.
     * Returns raw rows from warehouse
     */
    async executeMetricQueryAndGetResults(
        args: ExecuteAsyncMetricQueryArgs,
        pollingOptions?: PollingOptions,
        reuseQueryUuid?: string,
    ): Promise<{
        queryUuid: string;
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        executionStats: WarehouseExecutionStats | null;
        /** What a live source result leaves out; empty for other queries. */
        liveResultNotices: LiveResultNotice[];
    }> {
        const { account, projectUuid } = args;
        const abortSignal = pollingOptions?.abortSignal;
        abortSignal?.throwIfAborted();

        const { queryUuid, cacheMetadata, fields } =
            await this.executeAsyncMetricQuery(
                args,
                ...(reuseQueryUuid ? ([reuseQueryUuid] as const) : []),
            );

        try {
            await this.pollForQueryCompletion({
                account,
                projectUuid,
                queryUuid,
                ...pollingOptions,
            });
            abortSignal?.throwIfAborted();
        } catch (error) {
            if (abortSignal?.aborted) {
                const history = await this.queryHistoryModel.get(
                    queryUuid,
                    projectUuid,
                    account,
                );
                if (
                    [
                        QueryHistoryStatus.PENDING,
                        QueryHistoryStatus.QUEUED,
                        QueryHistoryStatus.EXECUTING,
                    ].includes(history.status)
                ) {
                    await this.cancelAsyncQuery({
                        account,
                        projectUuid,
                        queryUuid,
                    });
                }
            }
            throw error;
        }

        try {
            const results = await this.getReadyQueryResults({
                reader: buildResultReader(
                    account,
                    args.context,
                    args.querySurface ?? null,
                ),
                account,
                projectUuid,
                queryUuid,
                cacheMetadata,
                fields,
                userAttributeOverrides: args.userAttributeOverrides,
                intrinsicUserAttributeOverrides:
                    args.intrinsicUserAttributeOverrides,
            });
            return { queryUuid, ...results };
        } catch (error) {
            abortSignal?.throwIfAborted();
            if (
                reuseQueryUuid === queryUuid &&
                error instanceof ResultsExpiredError
            ) {
                return this.executeMetricQueryAndGetResults(
                    args,
                    pollingOptions,
                );
            }
            throw error;
        }
    }

    async getQueryExecutionStats({
        account,
        projectUuid,
        queryUuid,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
    }): Promise<WarehouseExecutionStats | null> {
        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        return queryHistory.warehouseExecutionStats;
    }

    async extendQueryResultsExpiration({
        account,
        projectUuid,
        queryUuid,
        expiresAt,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        expiresAt: Date;
    }): Promise<void> {
        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        if (
            !queryHistory.resultsFileName ||
            (queryHistory.resultsExpiresAt &&
                queryHistory.resultsExpiresAt >= expiresAt)
        ) {
            return;
        }

        await this.queryHistoryModel.update(
            queryUuid,
            projectUuid,
            { results_expires_at: expiresAt },
            account,
        );
    }

    /**
     * Execute a calculate-total query (row/column totals) derived from a source
     * query and wait for all results. Mirrors `executeMetricQueryAndGetResults`
     * but starts from `executeAsyncCalculateTotalFromQueryHistory`.
     */
    private async executeCalculateTotalAndGetResults(
        args: {
            account: Account;
            projectUuid: string;
            queryUuid: string;
            kind: CalculateTotalKind;
            subtotalDimensions?: string[];
            invalidateCache?: boolean;
        },
        pollingOptions?: PollingOptions,
    ): Promise<{
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        executionStats: WarehouseExecutionStats | null;
        /** What a live source result leaves out; empty for other queries. */
        liveResultNotices: LiveResultNotice[];
    }> {
        const { account, projectUuid } = args;

        const {
            queryUuid: totalsQueryUuid,
            cacheMetadata,
            fields,
        } = await this.executeAsyncCalculateTotalFromQueryHistory(args);

        await this.pollForQueryCompletion({
            account,
            projectUuid,
            queryUuid: totalsQueryUuid,
            ...pollingOptions,
        });

        return this.getReadyQueryResults({
            account,
            projectUuid,
            queryUuid: totalsQueryUuid,
            cacheMetadata,
            fields,
        });
    }

    private async getReadyQueryResults({
        account,
        projectUuid,
        queryUuid,
        cacheMetadata,
        fields,
        reader,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        reader?: QueryResultReader;
    } & UserAccessControlOverrides): Promise<{
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        executionStats: WarehouseExecutionStats | null;
        /** What a live source result leaves out; empty for other queries. */
        liveResultNotices: LiveResultNotice[];
    }> {
        const accessControlOverrides = {
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        };
        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        await this.assertCanReadStoredResults(
            account,
            projectUuid,
            queryHistory,
            false,
            reader,
            false,
            accessControlOverrides,
        );

        const resultsStream = await this.getProtectedResultsStream(
            account,
            projectUuid,
            queryHistory,
            reader,
        );

        const rows: Record<string, unknown>[] = [];
        await streamJsonlData<void>({
            readStream: resultsStream,
            onRow: (rawRow) => {
                rows.push(rawRow);
            },
        });

        const displayTimezone = queryHistory.metricQuery.timezone ?? null;

        if (getAgentConnectionGrantRef(queryHistory.agentIdentity))
            await this.assertCanReadStoredResults(
                account,
                projectUuid,
                queryHistory,
                false,
                reader,
                false,
                accessControlOverrides,
            );

        return {
            rows,
            cacheMetadata,
            fields,
            pivotDetails:
                AsyncQueryService.getPivotDetailsFromQueryHistory(queryHistory),
            displayTimezone,
            executionStats: queryHistory.warehouseExecutionStats,
            liveResultNotices: queryHistory.liveResultNotices ?? [],
        };
    }

    async getRawAsyncQueryResults({
        account,
        projectUuid,
        queryUuid,
        maxRows,
        aiAccessOnly = false,
        reader,
    }: {
        account: Account;
        projectUuid: string;
        queryUuid: string;
        maxRows?: number;
        aiAccessOnly?: boolean;
        reader?: QueryResultReader;
    }): Promise<{
        rows: Record<string, unknown>[];
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        truncated: boolean;
        metricQuery: MetricQuery;
    }> {
        const queryHistory = await this.getAsyncQueryHistory({
            account,
            projectUuid,
            queryUuid,
            aiAccessOnly,
            reader,
        });
        assertIsAccountWithOrg(account);

        if (queryHistory.status !== QueryHistoryStatus.READY) {
            throw new UnexpectedServerError(
                `Query ${queryUuid} is not ready to fetch results`,
            );
        }

        if (
            queryHistory.resultsExpiresAt &&
            queryHistory.resultsExpiresAt < new Date()
        ) {
            throw new ResultsExpiredError();
        }

        if (!queryHistory.resultsFileName) {
            throw new UnexpectedServerError(
                `No results file found for query ${queryUuid}`,
            );
        }

        const resultsStream = await this.getProtectedResultsStream(
            account,
            projectUuid,
            queryHistory,
            reader,
        );

        const rows: Record<string, unknown>[] = [];
        const { truncated } = await streamJsonlData<void>({
            readStream: resultsStream,
            onRow: (rawRow) => {
                rows.push(rawRow);
            },
            maxLines: maxRows,
        });

        if (getAgentConnectionGrantRef(queryHistory.agentIdentity))
            await this.assertCanReadStoredResults(
                account,
                projectUuid,
                queryHistory,
                false,
                reader,
            );

        return {
            rows,
            fields: queryHistory.fields,
            pivotDetails:
                AsyncQueryService.getPivotDetailsFromQueryHistory(queryHistory),
            displayTimezone: queryHistory.metricQuery.timezone ?? null,
            truncated,
            metricQuery: queryHistory.metricQuery,
        };
    }

    private async executeMetricQueryAndGetResultsForTotals({
        account,
        projectUuid,
        organizationUuid,
        metricQuery,
        explore,
        context,
        queryTags,
        parameters,
        dateZoom,
        invalidateCache,
        userAccessControls,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        metricQuery: MetricQuery;
        explore: Explore;
        context: QueryExecutionContext;
        queryTags: RunQueryTags & {
            embed?: string;
            external_id?: string;
            chart_uuid?: string;
            dashboard_uuid?: string;
        };
        parameters?: ParametersValuesMap;
        dateZoom?: ExecuteAsyncMetricQueryArgs['dateZoom'];
        invalidateCache?: boolean;
        userAccessControls?: UserAccessControls;
    }): Promise<{
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
    }> {
        const {
            warehouseCredentials,
            warehouseConnectionUuid,
            connectionRoute,
            aiPlan,
        } = await this.getWarehouseCredentialsWithConnection({
            projectUuid,
            binding: { kind: 'explore', exploreName: explore.name },
            userId: account.user.id,
            isRegisteredUser: account.isRegisteredUser(),
            isServiceAccount: account.isServiceAccount(),
            ...getAccountAgentIdentityFacts(account),
            context,
        });

        const warehouseSqlBuilder = getSqlBuilderForExplore(
            explore,
            warehouseCredentials,
        );

        const queryComposer = await this.prepareMetricQueryAsyncQueryArgs({
            account,
            metricQuery,
            dateZoom,
            explore,
            warehouseSqlBuilder,
            parameters,
            projectUuid,
            materializationRole: userAccessControls,
            columnTimezone: getColumnTimezone(warehouseCredentials),
            convertTimestampsToUtc:
                isTimestampConversionEnabled(warehouseCredentials),
            dataTimezone: warehouseCredentials.dataTimezone,
        });
        const fields = queryComposer.getFields();

        const identityEnabled = await this.isResultIdentityEnabled(account);
        const routingDecision = await this.getPreAggregationRoutingDecision({
            identityEnabled,
            account,
            aiPlan,
            warehouseCredentials,
            metricQuery,
            explore,
            context,
            forceWarehouse: false,
        });

        if (routingDecision.preAggregateMetadata) {
            this.prometheusMetrics?.incrementPreAggregateMatch(
                routingDecision.preAggregateMetadata.hit,
                routingDecision.preAggregateMetadata.reason?.reason,
            );
        }

        const queryTagsWithUserAttributes =
            AsyncQueryService.addUserAttributeQueryTags(
                queryTags,
                queryComposer.getUserAccessControls(),
            );

        const { queryUuid, cacheMetadata } =
            await this.executePreparedAsyncQuery(
                {
                    account,
                    projectUuid,
                    isPreviewProject:
                        await this.isExcludedFromUsage(projectUuid),
                    context,
                    queryTags: queryTagsWithUserAttributes,
                    invalidateCache,
                    queryComposer,
                    originalColumns: undefined,
                    warehouseCredentials,
                    agentIdentity: aiPlan?.agentIdentity ?? null,
                    inheritedFromProjectUuid:
                        aiPlan?.identity === 'ai_service_account'
                            ? aiPlan.inheritedFromProjectUuid
                            : null,
                    aiPrincipalUuid: getAiExecutionCredentialUuid(
                        aiPlan ?? null,
                    ),
                    warehouseConnectionUuid,
                    connectionRoute,
                    routingTarget: routingDecision.target,
                    identityEnabled,
                    ...(routingDecision.target === 'pre_aggregate' && {
                        preAggregationRoute: routingDecision.route,
                    }),
                },
                {
                    context,
                    query: metricQuery,
                    parameters,
                },
                organizationUuid,
            );

        await this.pollForQueryCompletion({
            account,
            projectUuid,
            queryUuid,
        });

        return this.getReadyQueryResults({
            reader: buildResultReader(account, context),
            account,
            projectUuid,
            queryUuid,
            cacheMetadata,
            fields,
        });
    }

    /**
     * Execute saved chart query and wait for all results.
     * Returns raw rows from warehouse with pivot details.
     */
    async executeSavedChartQueryAndGetResults(
        args: ExecuteAsyncSavedChartQueryArgs,
        pollingOptions?: PollingOptions,
        onQueryPrepared?: (
            execution: Pick<
                ApiExecuteAsyncMetricQueryResults,
                'metricQuery' | 'usedParametersValues' | 'resolvedTimezone'
            >,
        ) => void,
    ): Promise<{
        queryUuid: string;
        execution: Pick<
            ApiExecuteAsyncMetricQueryResults,
            'metricQuery' | 'usedParametersValues' | 'resolvedTimezone'
        >;
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        executionStats: WarehouseExecutionStats | null;
        /** What a live source result leaves out; empty for other queries. */
        liveResultNotices: LiveResultNotice[];
    }> {
        const { account, projectUuid } = args;

        const executed = await this.executeAsyncSavedChartQuery(args);
        const { queryUuid, cacheMetadata, fields } = executed;
        const execution = {
            metricQuery: executed.metricQuery,
            usedParametersValues: executed.usedParametersValues,
            resolvedTimezone: executed.resolvedTimezone,
        };
        try {
            onQueryPrepared?.(execution);
        } catch {
            this.logger.debug('Optional query observation failed.');
        }

        await this.pollForQueryCompletion({
            account,
            projectUuid,
            queryUuid,
            ...pollingOptions,
        });

        const ready = await this.getReadyQueryResults({
            reader: buildResultReader(
                account,
                args.context,
                args.querySurface ?? null,
            ),
            account,
            projectUuid,
            queryUuid,
            cacheMetadata,
            fields,
            userAttributeOverrides: args.userAttributeOverrides,
            intrinsicUserAttributeOverrides:
                args.intrinsicUserAttributeOverrides,
        });
        return {
            queryUuid,
            ...ready,
            execution,
        };
    }

    /**
     * Execute saved SQL chart query and wait for all results.
     * Uses the chart's visualization config to produce the pivoted/aggregated query.
     */
    async executeSqlChartQueryAndGetResults(
        args: ExecuteAsyncSqlChartArgs,
        pollingOptions?: PollingOptions,
    ): Promise<{
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
    }> {
        const { account, projectUuid } = args;

        const { queryUuid, cacheMetadata } =
            await this.executeAsyncSqlChartQuery(args);

        await this.pollForQueryCompletion({
            account,
            projectUuid,
            queryUuid,
            ...pollingOptions,
        });

        const queryHistory = await this.queryHistoryModel.get(
            queryUuid,
            projectUuid,
            account,
        );
        await this.assertCanReadStoredResults(
            account,
            projectUuid,
            queryHistory,
            false,
            buildResultReader(account, args.context, args.querySurface ?? null),
            false,
            {
                userAttributeOverrides: args.userAttributeOverrides,
                intrinsicUserAttributeOverrides:
                    args.intrinsicUserAttributeOverrides,
            },
        );

        if (!queryHistory.resultsFileName) {
            throw new Error('Results file name not found for query');
        }

        const resultsStream = await this.getProtectedResultsStream(
            account,
            projectUuid,
            queryHistory,
            buildResultReader(account, args.context, args.querySurface ?? null),
        );

        const rows: Record<string, unknown>[] = [];
        await streamJsonlData<void>({
            readStream: resultsStream,
            onRow: (rawRow) => {
                rows.push(rawRow);
            },
        });

        return {
            rows,
            cacheMetadata,
        };
    }

    /**
     * Execute dashboard chart query and wait for all results.
     * Returns raw rows from warehouse with pivot details.
     */
    async executeDashboardChartQueryAndGetResults(
        args: ExecuteAsyncDashboardChartQueryArgs,
        pollingOptions?: PollingOptions,
        onQueryPrepared?: (
            execution: Pick<
                ApiExecuteAsyncMetricQueryResults,
                'metricQuery' | 'usedParametersValues' | 'resolvedTimezone'
            >,
        ) => void,
    ): Promise<{
        queryUuid: string;
        execution: Pick<
            ApiExecuteAsyncMetricQueryResults,
            'metricQuery' | 'usedParametersValues' | 'resolvedTimezone'
        >;
        rows: Record<string, unknown>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
        pivotDetails: ReadyQueryResultsPage['pivotDetails'];
        displayTimezone: string | null;
        executionStats: WarehouseExecutionStats | null;
        /** What a live source result leaves out; empty for other queries. */
        liveResultNotices: LiveResultNotice[];
    }> {
        const { account, projectUuid } = args;

        const executed = await this.executeAsyncDashboardChartQuery(args);
        const { queryUuid, cacheMetadata, fields } = executed;
        const execution = {
            metricQuery: executed.metricQuery,
            usedParametersValues: executed.usedParametersValues,
            resolvedTimezone: executed.resolvedTimezone,
        };
        try {
            onQueryPrepared?.(execution);
        } catch {
            this.logger.debug('Optional query observation failed.');
        }

        await this.pollForQueryCompletion({
            account,
            projectUuid,
            queryUuid,
            ...pollingOptions,
        });

        const ready = await this.getReadyQueryResults({
            reader: buildResultReader(
                account,
                args.context,
                args.querySurface ?? null,
            ),
            account,
            projectUuid,
            queryUuid,
            cacheMetadata,
            fields,
            userAttributeOverrides: args.userAttributeOverrides,
            intrinsicUserAttributeOverrides:
                args.intrinsicUserAttributeOverrides,
        });
        return {
            queryUuid,
            ...ready,
            execution,
        };
    }

    async calculateMetricQueryTotal({
        account,
        projectUuid,
        organizationUuid,
        metricQuery,
        explore,
        context,
        queryTags,
        parameters,
        invalidateCache,
        userAccessControls,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        metricQuery: MetricQuery;
        explore: Explore;
        context: QueryExecutionContext;
        queryTags: RunQueryTags & {
            embed?: string;
            external_id?: string;
            chart_uuid?: string;
            dashboard_uuid?: string;
        };
        parameters?: ParametersValuesMap;
        invalidateCache?: boolean;
        userAccessControls?: UserAccessControls;
    }): Promise<Record<string, unknown> | undefined> {
        const { metricQuery: totalMetricQuery } = new TotalQueryBuilder({
            metricQuery,
            pivotConfiguration: null,
            kind: 'grandTotal',
        }).compileQuery();

        // This legacy path hand-compiles the collapsed query, so it can't
        // embed the source query to enforce metric / table-calc filters;
        // callers catch this error and return empty totals, matching the old
        // behavior. (Sum-of-rows calc totals just stay blank here.)
        if (hasBlockingTotalFilters(metricQuery)) {
            throw new NotSupportedError(
                'Totals cannot be correctly calculated with metric filters or table calculation filters',
            );
        }

        const { rows } = await this.executeMetricQueryAndGetResultsForTotals({
            account,
            projectUuid,
            organizationUuid,
            metricQuery: totalMetricQuery,
            explore,
            context,
            queryTags,
            parameters,
            invalidateCache,
            userAccessControls,
        });

        return rows[0];
    }

    /** @deprecated Superseded by executeAsyncCalculateTotalFromQueryHistory (kind 'columnSubtotal'). */
    async calculateMetricQuerySubtotals({
        account,
        projectUuid,
        organizationUuid,
        metricQuery,
        explore,
        context,
        queryTags,
        columnOrder,
        pivotDimensions,
        parameters,
        dateZoom,
        invalidateCache,
        userAccessControls,
    }: {
        account: Account;
        projectUuid: string;
        organizationUuid: string;
        metricQuery: MetricQuery;
        explore: Explore;
        context: QueryExecutionContext;
        queryTags: RunQueryTags & {
            embed?: string;
            external_id?: string;
            chart_uuid?: string;
            dashboard_uuid?: string;
        };
        columnOrder: string[];
        pivotDimensions?: string[];
        parameters?: ParametersValuesMap;
        dateZoom?: ExecuteAsyncMetricQueryArgs['dateZoom'];
        invalidateCache?: boolean;
        userAccessControls?: UserAccessControls;
    }) {
        const { dimensionGroupsToSubtotal } =
            SubtotalsCalculator.prepareDimensionGroups(
                metricQuery,
                columnOrder,
                pivotDimensions,
            );

        // GLITCH-452: format subtotal raw values with the same resolved display
        // timezone as the main rows so DATE dimensions compare and render
        // identically (null when the timezone flag is off → legacy ISO output).
        const { displayTimezone } = await this.resolveTimezoneContext({
            projectUuid,
            organizationUuid,
            userUuid: account.user.id,
            userTimezone: getAccountUserTimezone(account),
            // Only used as a presence gate for DATE raw formatting; the flag
            // null-vs-set gating is independent of sessionTimezone.
            sessionTimezone: null,
            metricQuery,
        });

        const subtotalsPromises = dimensionGroupsToSubtotal.map<
            Promise<[string, Record<string, unknown>[]]>
        >(async (subtotalDimensions) => {
            let subtotals: Record<string, unknown>[] = [];

            try {
                const { metricQuery: subtotalMetricQuery } =
                    SubtotalsCalculator.createSubtotalQueryConfig(
                        metricQuery,
                        subtotalDimensions,
                        pivotDimensions,
                    );

                const { rows, fields } =
                    await this.executeMetricQueryAndGetResultsForTotals({
                        account,
                        projectUuid,
                        organizationUuid,
                        metricQuery: subtotalMetricQuery,
                        explore,
                        context,
                        queryTags,
                        parameters,
                        dateZoom,
                        invalidateCache,
                        userAccessControls,
                    });

                subtotals = formatRawRows(
                    rows,
                    fields,
                    displayTimezone ?? undefined,
                );
            } catch (e) {
                this.logger.error(
                    `Error running subtotal query for dimensions ${subtotalDimensions.join(
                        ',',
                    )}`,
                );
            }

            return [
                SubtotalsCalculator.getSubtotalKey(subtotalDimensions),
                subtotals,
            ] satisfies [string, Record<string, unknown>[]];
        });

        const subtotalsEntries = await Promise.all(subtotalsPromises);
        return SubtotalsCalculator.formatSubtotalEntries(subtotalsEntries);
    }

    /** @deprecated Superseded by executeAsyncCalculateTotalFromQueryHistory. */
    async calculateTotalFromSavedChart(
        account: Account,
        chartUuid: string,
        dashboardFilters?: DashboardFilters,
        invalidateCache: boolean = false,
        parameters?: ParametersValuesMap,
    ) {
        assertIsAccountWithOrg(account);

        const savedChart = await this.savedChartModel.get(chartUuid, undefined);
        const { organizationUuid, projectUuid } = savedChart;

        const explore = await this.getExplore(
            account,
            projectUuid,
            savedChart.tableName,
            organizationUuid,
        );
        const appliedDashboardFilters = dashboardFilters
            ? getDashboardFiltersForExplore(
                  explore,
                  dashboardFilters,
                  savedChart.metricQuery.customDimensions,
              )
            : undefined;

        const metricQuery: MetricQuery = appliedDashboardFilters
            ? addDashboardFiltersToMetricQuery(
                  savedChart.metricQuery,
                  appliedDashboardFilters,
              )
            : savedChart.metricQuery;

        const spaceCtx = await this.spacePermissionService.resolveAccess(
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
                    ...spaceCtx,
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
                    metadata: {
                        savedChartUuid: chartUuid,
                        savedChartName: savedChart.name,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            parameters,
            savedChart.parameters,
        );

        try {
            return (await this.calculateMetricQueryTotal({
                account,
                projectUuid,
                organizationUuid: savedChart.organizationUuid,
                metricQuery,
                explore,
                context: QueryExecutionContext.CALCULATE_TOTAL,
                queryTags: {
                    ...this.getUserQueryTags(account),
                    ...AsyncQueryService.getSchedulerQueryTags(),
                    organization_uuid: savedChart.organizationUuid,
                    project_uuid: projectUuid,
                    explore_name: explore.name,
                    query_context: QueryExecutionContext.CALCULATE_TOTAL,
                },
                parameters: combinedParameters,
                invalidateCache,
            })) as Record<string, number>;
        } catch (e) {
            if (e instanceof NotSupportedError) {
                this.logger.warn(e.message);
                return {};
            }
            throw e;
        }
    }

    /** @deprecated Superseded by executeAsyncCalculateTotalFromQueryHistory. */
    async calculateTotalFromQuery(
        account: Account,
        projectUuid: string,
        data: CalculateTotalFromQuery,
    ) {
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
                    metadata: {
                        exploreName: data.explore,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.assertCustomSqlAuthorizedForQuery({
            account,
            projectUuid,
            organizationUuid,
            exploreName: data.explore,
            metricQuery: data.metricQuery,
        });

        const explore = await this.getExplore(
            account,
            projectUuid,
            data.explore,
            organizationUuid,
        );

        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            data.parameters,
        );

        try {
            return (await this.calculateMetricQueryTotal({
                account,
                projectUuid,
                organizationUuid,
                metricQuery: data.metricQuery,
                explore,
                context: QueryExecutionContext.CALCULATE_TOTAL,
                queryTags: {
                    ...this.getUserQueryTags(account),
                    ...AsyncQueryService.getSchedulerQueryTags(),
                    organization_uuid: account.organization.organizationUuid,
                    project_uuid: projectUuid,
                    explore_name: data.explore,
                    query_context: QueryExecutionContext.CALCULATE_TOTAL,
                },
                parameters: combinedParameters,
                invalidateCache: data.invalidateCache,
            })) as Record<string, number>;
        } catch (e) {
            if (e instanceof NotSupportedError) {
                this.logger.warn(e.message);
                return {};
            }
            throw e;
        }
    }

    /** @deprecated Superseded by the V2 calculate-total path (kind 'columnSubtotal'). */
    async calculateSubtotalsFromQuery(
        account: Account,
        projectUuid: string,
        data: CalculateSubtotalsFromQuery,
    ) {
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
                    metadata: {
                        exploreName: data.explore,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        await this.assertCustomSqlAuthorizedForQuery({
            account,
            projectUuid,
            organizationUuid,
            exploreName: data.explore,
            metricQuery: data.metricQuery,
        });

        const explore = await this.getExplore(
            account,
            projectUuid,
            data.explore,
            organizationUuid,
        );

        const combinedParameters = await this.combineParameters(
            projectUuid,
            explore,
            data.parameters,
        );

        const { dimensionGroupsToSubtotal, analyticsData } =
            SubtotalsCalculator.prepareDimensionGroups(
                data.metricQuery,
                data.columnOrder,
                data.pivotDimensions,
            );

        this.analytics.trackAccount(account, {
            event: 'query.subtotal',
            properties: {
                context: QueryExecutionContext.CALCULATE_SUBTOTAL,
                organizationId: organizationUuid,
                projectId: projectUuid,
                exploreName: data.explore,
                ...analyticsData,
            },
        });

        if (dimensionGroupsToSubtotal.length === 0) {
            return {};
        }

        return this.calculateMetricQuerySubtotals({
            account,
            projectUuid,
            organizationUuid,
            metricQuery: data.metricQuery,
            explore,
            context: QueryExecutionContext.CALCULATE_SUBTOTAL,
            queryTags: {
                ...this.getUserQueryTags(account),
                ...AsyncQueryService.getSchedulerQueryTags(),
                organization_uuid: account.organization.organizationUuid,
                project_uuid: projectUuid,
                explore_name: data.explore,
                query_context: QueryExecutionContext.CALCULATE_SUBTOTAL,
            },
            columnOrder: data.columnOrder,
            pivotDimensions: data.pivotDimensions,
            parameters: combinedParameters,
            dateZoom: data.dateZoom,
            invalidateCache: data.invalidateCache,
        });
    }

    async getPreAggregateStats(
        account: Account,
        projectUuid: string,
        days: number = 3,
        paginateArgs?: KnexPaginateArgs,
        filters?: {
            exploreName?: string;
            queryType?: 'chart' | 'dashboard' | 'explorer';
        },
    ): Promise<KnexPaginatedData<ApiPreAggregateStatsResults>> {
        assertIsAccountWithOrg(account);

        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: {
                        exploreName: filters?.exploreName,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        return this.preAggregateStrategy.getStats(
            projectUuid,
            days,
            paginateArgs,
            filters,
        );
    }

    private async assertCanViewResultsCacheStats(
        account: Account,
        projectUuid: string,
    ): Promise<{ organizationUuid: string }> {
        assertIsAccountWithOrg(account);
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Project', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid };
    }

    async getResultsCacheStats(
        account: Account,
        projectUuid: string,
        days: ResultsCacheStatsDays,
    ): Promise<ResultsCacheStats> {
        const { organizationUuid } = await this.assertCanViewResultsCacheStats(
            account,
            projectUuid,
        );
        const { contextRows, recommendationRows } =
            await this.queryHistoryModel.getResultsCacheStatsRows(
                projectUuid,
                days,
                {
                    scheduledContexts: getContextsInGroup(
                        ResultsCacheStatsContextGroup.SCHEDULED,
                    ),
                    ...RESULTS_CACHE_RECOMMENDATION_THRESHOLDS,
                    maxTtlSeconds: this.getMaxResultsCacheTtlSeconds(),
                },
            );
        const stats = buildResultsCacheStats({
            days,
            contextRows,
            recommendationRows,
        });
        this.analytics.trackAccount(account, {
            event: 'results_cache.stats_viewed',
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                days,
            },
        });
        return stats;
    }

    async getResultsCacheTtlProjections(
        account: Account,
        projectUuid: string,
        days: ResultsCacheStatsDays,
    ): Promise<ResultsCacheTtlProjections> {
        await this.assertCanViewResultsCacheStats(account, projectUuid);
        const currentTtlSeconds =
            await this.projectModel.getEffectiveResultsCacheTtlSeconds(
                projectUuid,
            );
        const { totals, runs } =
            await this.queryHistoryModel.getResultsCacheTtlReplayRows(
                projectUuid,
                days,
                TTL_PROJECTION_MAX_RUNS + 1,
            );
        return buildResultsCacheTtlProjections({
            currentTtlSeconds,
            totals,
            replayRuns: runs,
        });
    }

    async getDashboardPreAggregateAudit(
        account: Account,
        projectUuid: string,
        dashboardUuid: string,
        runtimeFilters?: DashboardFilters,
    ): Promise<DashboardPreAggregateAudit> {
        assertIsAccountWithOrg(account);

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuid,
            {
                projectUuid,
            },
        );

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('Dashboard', {
                    ...dashboard,
                    metadata: {
                        dashboardUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        return this.preAggregateStrategy.auditDashboard({
            account,
            projectUuid,
            runtimeFilters,
            dashboard,
        });
    }
}
