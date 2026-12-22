import {
    Account,
    DownloadFileType,
    MergeQuery,
    MergeQueryChart,
    MergeQueryExecutionMode,
    MetricQuery,
    PersistentDownloadFileAccessMode,
    PivotConfig,
    PivotConfiguration,
    RegisteredAccount,
    type AgentIdentityClaim,
    type AnalyticsActivityWindow,
    type AndFilterGroup,
    type ApiExecuteAsyncMetricQueryResults,
    type ApiSourcePayload,
    type CacheMetadata,
    type ComposerChartRunSource,
    type ConditionalFormattingConfig,
    type DashboardDAO,
    type DashboardFilters,
    type DateZoom,
    type DownloadAsyncQueryResultsPayload,
    type DuckdbExecutionSpec,
    type ExecuteAsyncQueryRequestParams,
    type ExternalSourceTableReference,
    type Filters,
    type IntrinsicUserAttributes,
    type ItemsMap,
    type ParametersValuesMap,
    type PreAggregateExecutionEngine,
    type QueryExecutionContext,
    type QueryHistory,
    type QueryResultProducer,
    type QueryResultReader,
    type QuerySourceTableName,
    type QuerySurface,
    type QueryUsageMetadata,
    type ResultColumns,
    type ResultsPaginationArgs,
    type RunQueryTags,
    type SavedChartDAO,
    type SortField,
    type UserAccessControls,
    type UserAttributeValueMap,
    type UUID,
    type WarehouseClient,
    type WarehouseTypes,
    type XlsxExportContent,
} from '@lightdash/common';
import type { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import type { LightdashConfig } from '../../config/parseConfig';
import type { DbProjectParameter } from '../../database/entities/projectParameters';
import type { ConnectionRouteWithOriginal } from '../../models/WarehouseConnectionRouter/WarehouseConnectionRouter';
import type { PreAggregateDuckdbLocator } from '../../utils/duckdb/duckdbSqlTables';
import type {
    QueryComposer,
    TotalConfiguration,
} from '../../utils/QueryBuilder/QueryComposer';
import type { ComposerRunBinding } from '../ComposerChartService/ComposerRunBinding';
import type { DocumentQueryContext } from '../DocumentService/DocumentQueryContext';
import type { MeteredLiveSource } from '../QuerySourceService/live/calls';
import type { LiveSqlRun } from '../QuerySourceService/live/sqlRunner';
import type { UserAccessControlOverrides } from '../UserAttributesService/UserAttributeUtils';
import type { MergedChartRun } from './MergedChartRun';
import type { QueryPollingSource } from './queryPollingSource';

/** Who vouches for a query's content: the caller, or a stored chart the caller may view. */
export type RequestAuthority = {
    kind: 'request';
    /** Anonymous viewer whose token authorized an embedded AI run. */
    embedViewerAccountId?: string;
};
export type DocumentAuthority = {
    kind: 'document';
    context: DocumentQueryContext;
};
export type ComposerAuthority = {
    kind: 'composer';
    binding: ComposerRunBinding;
};
/** A merged chart's saved merge definition, loaded by the server for a viewer of the chart. */
export type MergedChartAuthority = {
    kind: 'mergedChart';
    run: MergedChartRun;
};
export type QueryRunAuthority =
    | RequestAuthority
    | DocumentAuthority
    | ComposerAuthority
    | MergedChartAuthority;
/** Authorities a merge can run under; a composer merge node runs as its own source. */
export type MergeRunAuthority =
    | RequestAuthority
    | DocumentAuthority
    | MergedChartAuthority;

export const REQUEST_AUTHORITY: RequestAuthority = { kind: 'request' };

export const getEmbedViewerAccountId = (
    authority: QueryRunAuthority,
): string | undefined =>
    authority.kind === 'request' ? authority.embedViewerAccountId : undefined;

export const getDocumentQueryContext = (
    authority: QueryRunAuthority,
): DocumentQueryContext | undefined =>
    authority.kind === 'document' ? authority.context : undefined;

/** The trusted stamp a bound composer run leaves on its query history row. */
export const getComposerChartSource = (
    authority: QueryRunAuthority,
): ComposerChartRunSource | undefined =>
    authority.kind === 'composer' ? authority.binding.stamp : undefined;

export type CommonAsyncQueryArgs = {
    querySurface?: QuerySurface;
    account: Account;
    projectUuid: string;
    invalidateCache?: boolean;
    usePreAggregateCache?: boolean;
    context: QueryExecutionContext;
    parameters?: ParametersValuesMap;
    userAttributeOverrides?: UserAttributeValueMap;
    /** Replaces the account's intrinsic attributes, e.g. an embed viewer's email. */
    intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
};

export type GetAsyncQueryResultsArgs = Omit<
    CommonAsyncQueryArgs,
    'context' | 'invalidateCache' | 'parameters'
> &
    ResultsPaginationArgs & {
        queryUuid: string;
        aiAccessOnly?: boolean;
        reader?: QueryResultReader;
        // Defaults to query.maxPageSize
        maxPageSize?: number;
    };

export type DownloadAsyncQueryResultsArgs = Omit<
    CommonAsyncQueryArgs,
    'invalidateCache' | 'context' | 'parameters'
> & {
    accessMode: Exclude<
        PersistentDownloadFileAccessMode,
        PersistentDownloadFileAccessMode.LEGACY_PUBLIC
    >;
    queryUuid: string;
    type?: DownloadFileType;
    onlyRaw?: boolean;
    showTableNames?: boolean;
    customLabels?: Record<string, string>;
    columnOrder?: string[];
    hiddenFields?: string[];
    pivotConfig?: PivotConfig;
    exportPivotedData?: boolean;
    attachmentDownloadName?: string;
    expirationSecondsOverride?: number;
    conditionalFormattings?: ConditionalFormattingConfig[];
    showColumnTotals?: boolean;
    xlsxContent?: XlsxExportContent;
    // Chart-image exports of a scheduled chart delivery: the delivery's filter
    // overrides, so the picture matches the rows the delivery's query returned.
    // Server-side only, never accepted from the API.
    chartImageSchedulerFilters?: Filters;
    showSubtotals?: boolean;
};

export type ScheduleDownloadAsyncQueryResultsArgs = Omit<
    CommonAsyncQueryArgs,
    'invalidateCache' | 'context' | 'parameters'
> &
    Omit<
        DownloadAsyncQueryResultsPayload,
        'userUuid' | 'organizationUuid' | 'personalAccessToken'
    >;

export type ExecuteAsyncFieldValueSearchArgs = CommonAsyncQueryArgs & {
    table: string;
    fieldId: string;
    search: string;
    limit?: number;
    filters?: AndFilterGroup;
    forceRefresh?: boolean;
    savedChartUuid?: string;
};

export type ExecuteAsyncMetricQueryArgs = CommonAsyncQueryArgs & {
    /** Absent means the caller's own query, under every write gate. */
    authority?: QueryRunAuthority;
    metricQuery: MetricQuery;
    /** SQL on a live table, which this live query answers (`compileLiveSql`). */
    liveSql?: LiveSqlRun;
    limit?: number | null | undefined;
    dataAppPreviewToken?: string;
    customSqlProvenanceChartUuid?: UUID;
    dateZoom?: DateZoom;
    pivotConfiguration?: PivotConfiguration;
    materializationRole?: UserAccessControls;
    dashboardFilters?: DashboardFilters;
    /**
     * Collapse the query into a totals grain (calculate-total path only).
     * Mutually exclusive with `dashboardFilters`.
     */
    totalConfiguration?: TotalConfiguration;
};

export type ExecuteAsyncSavedChartQueryArgs = CommonAsyncQueryArgs & {
    chartUuid: string;
    versionUuid?: string;
    limit?: number | null | undefined;
    pivotResults?: boolean;
    /** A caller-derived pivot layout takes precedence over the saved chart's layout. */
    pivotConfiguration?: PivotConfiguration;
    // ANDed onto the chart's filters: callers (including embeds) can only narrow.
    filterOverrides?: Filters;
    // Scheduled-delivery overrides: replace the chart's saved rules by id,
    // AND the rest. Server-side only, never accepted from the API.
    schedulerFilters?: Filters;
    // Silent-drop semantics for fields outside the chart's explore — unlike
    // filterOverrides, which fails the run on unknown fields.
    dashboardFilters?: DashboardFilters;
    includeUnpublishedDraft?: boolean;
};

export type ExecuteAsyncDashboardChartQueryArgs = CommonAsyncQueryArgs & {
    chartUuid: string;
    tileUuid: string;
    dashboardUuid: string;
    dashboardFilters: DashboardFilters;
    dashboardSorts: SortField[];
    dateZoom?: DateZoom;
    limit?: number | null | undefined;
    pivotResults?: boolean;
    includeUnpublishedDraft?: boolean;
    /** Keys the app's own per-tile resolution leaves to the chart; used for signed-in users only */
    excludedParameterKeys?: string[];
    sessionTimezone?: string | null;
    preloadedSavedChart?: SavedChartDAO;
    preloadedProjectParameters?: DbProjectParameter[];
    preloadedDashboard?: DashboardDAO;
};

export type ExecuteAsyncUnderlyingDataQueryArgs = CommonAsyncQueryArgs & {
    underlyingDataSourceQueryUuid: string;
    filters: Filters;
    underlyingDataItemId?: string;
    dateZoom?: DateZoom;
    limit?: number | null;
    sorts?: SortField[];
};

export type ExecuteAsyncQueryReturn = {
    queryUuid: string;
    cacheMetadata: CacheMetadata;
};

// The export's cell-based cap (floor(csvCellsLimit / columnCount)) can land
// at or below a wide query's own already-applied limit — rerunning would
// then return no more rows than the capped result already has, so the
// caller must skip execution rather than deliver a same-or-smaller "upgrade".
export type UnboundedRerunFromQueryHistoryResult =
    | {
          outcome: 'executed';
          queryUuid: string;
          appliedLimit: number;
      }
    | {
          outcome: 'noImprovementPossible';
      };

export type PreAggregationRouteMode = 'required' | 'opportunistic';

export type { PreAggregateExecutionEngine };

export type PreAggregationRoute = {
    sourceExploreName: string;
    preAggregateName: string;
    mode: PreAggregationRouteMode;
    // Present ⇒ external pre-aggregate served from this table on the project warehouse
    externalTable?: string;
};

export type ExecuteAsyncSqlQueryArgs = CommonAsyncQueryArgs & {
    authority?: RequestAuthority | ComposerAuthority;
    sql: string;
    limit?: number;
    pivotConfiguration?: PivotConfiguration;
    warehouseConnectionUuid?: string | null;
};

export type EstimateAsyncMetricQueryArgs = Pick<
    ExecuteAsyncMetricQueryArgs,
    | 'account'
    | 'projectUuid'
    | 'metricQuery'
    | 'parameters'
    | 'pivotConfiguration'
    | 'dateZoom'
    | 'usePreAggregateCache'
>;

export type EstimateAsyncSqlQueryArgs = Pick<
    ExecuteAsyncSqlQueryArgs,
    | 'account'
    | 'projectUuid'
    | 'sql'
    | 'limit'
    | 'parameters'
    | 'warehouseConnectionUuid'
>;

export type ExecuteAsyncComposeSqlQueryArgs = CommonAsyncQueryArgs & {
    authority?: RequestAuthority | ComposerAuthority;
    sql: string;
    limit?: number;
    /** Table name -> queryUuid of a previous async query to expose as that table. */
    references?: Record<string, UUID>;
    /** Pivots the result over the columns discovered from the SQL. */
    pivotConfiguration?: PivotConfiguration;
};

export type ExecuteAsyncPythonQueryArgs = CommonAsyncQueryArgs & {
    authority?: RequestAuthority | ComposerAuthority;
    /** Python source defining run(inputs, params) -> pandas.DataFrame. */
    code: string;
    limit?: number;
    /** Input name -> queryUuid of a previous async query exposed as that DataFrame. */
    references: Record<string, UUID>;
};

export type ExecuteAsyncApiQueryArgs = CommonAsyncQueryArgs & {
    authority?: RequestAuthority | ComposerAuthority;
    connectionUuid: string;
    /** Resolved through the connection, which checks the caller may use it. */
    source: MeteredLiveSource;
    payload: ApiSourcePayload;
    limit?: number;
};

export type ExecuteAsyncExternalSqlQueryArgs = CommonAsyncQueryArgs & {
    authority?: RequestAuthority | ComposerAuthority;
    sql: string;
    limit?: number;
    /** Table name -> external source table (name or uuid) to expose as that table. */
    tables: Record<QuerySourceTableName, ExternalSourceTableReference>;
};

export type ExecuteAsyncMergeQueryArgs = CommonAsyncQueryArgs & {
    authority?: MergeRunAuthority;
    mergeQuery: MergeQuery;
    mode: MergeQueryExecutionMode;
    chart?: MergeQueryChart;
    /** A caller-derived pivot layout takes precedence over a chart-derived layout. */
    pivotConfiguration?: PivotConfiguration;
};

export type ExecuteAsyncSavedChartMergeQueryArgs = Omit<
    CommonAsyncQueryArgs,
    'account'
> & {
    account: RegisteredAccount;
    savedChartUuid: UUID;
    mode: MergeQueryExecutionMode;
    pivotResults: boolean;
    includeUnpublishedDraft: boolean;
};

export type ExecuteAsyncDashboardSqlChartCommonArgs = CommonAsyncQueryArgs & {
    dashboardUuid: string;
    tileUuid: string;
    dashboardFilters: DashboardFilters;
    dashboardSorts: SortField[];
    excludedParameterKeys?: string[];
};

export type ExecuteAsyncDashboardSqlChartByUuidArgs =
    ExecuteAsyncDashboardSqlChartCommonArgs & {
        savedSqlUuid: string;
        limit?: number;
    };

export type ExecuteAsyncDashboardSqlChartBySlugArgs =
    ExecuteAsyncDashboardSqlChartCommonArgs & {
        slug: string;
        limit?: number;
    };

export type ExecuteAsyncDashboardSqlChartArgs =
    | ExecuteAsyncDashboardSqlChartByUuidArgs
    | ExecuteAsyncDashboardSqlChartBySlugArgs;

export const isExecuteAsyncDashboardSqlChartByUuid = (
    args: ExecuteAsyncDashboardSqlChartArgs,
): args is ExecuteAsyncDashboardSqlChartByUuidArgs => 'savedSqlUuid' in args;

export type ExecuteAsyncSqlChartByUuidArgs = CommonAsyncQueryArgs & {
    limit?: number;
    savedSqlUuid: string;
};

export type ExecuteAsyncSqlChartBySlugArgs = CommonAsyncQueryArgs & {
    limit?: number;
    slug: string;
};

export type ExecuteAsyncSqlChartArgs =
    | ExecuteAsyncSqlChartByUuidArgs
    | ExecuteAsyncSqlChartBySlugArgs;

export const isExecuteAsyncSqlChartByUuid = (
    args: ExecuteAsyncSqlChartArgs,
): args is ExecuteAsyncSqlChartByUuidArgs => 'savedSqlUuid' in args;

export type PollingOptions = {
    abortSignal?: AbortSignal;
    initialBackoffMs?: number;
    maxBackoffMs?: number;
    timeoutMs?: number;
    source?: QueryPollingSource;
};

/**
 * Polling options tuned for scheduled/background tasks (e.g. GSheet syncs, email deliveries).
 * Slower polling reduces DB round-trips through cloud-sql-proxy, preventing OOM under load.
 */
export const SCHEDULER_POLLING_OPTIONS: PollingOptions = {
    initialBackoffMs: 2000,
    maxBackoffMs: 5000,
};

export const getSchedulerPollingOptions = (
    lightdashConfig: Pick<LightdashConfig, 'scheduler'>,
): PollingOptions => ({
    ...SCHEDULER_POLLING_OPTIONS,
    timeoutMs: lightdashConfig.scheduler.queryPollingTimeout,
    source: 'scheduler',
});

/** A pre-built client that runs the query instead of the project warehouse. */
export type WarehouseClientOverride = {
    client: WarehouseClient;
    executionSource:
        | 'pre_aggregate_duckdb'
        | 'external_source_duckdb'
        | 'composer_duckdb';
};

export type WarehouseExecutionSource =
    | 'warehouse'
    | WarehouseClientOverride['executionSource'];

export type RunAsyncWarehouseQueryArgs = {
    analyticsActivityWindow?: AnalyticsActivityWindow;
    authMethod?: QueryResultProducer['authMethod'];
    resultEntitlementFingerprint?: string | null;
    agentIdentity?: AgentIdentityClaim | null;
    projectUuid: string;
    userUuid: string;
    organizationUuid: string;
    isPreviewProject: boolean;
    queryUuid: string;
    isRegisteredUser: boolean;
    isServiceAccount?: boolean;
    queryTags: RunQueryTags;
    fieldsMap: ItemsMap;
    /** Resolved parameter values for this execution — interpolates parameter
     *  placeholders in column format expressions at column-build time. */
    usedParameters: ParametersValuesMap | null;
    cacheKey: string;
    warehouseCredentialsOverrides?: {
        snowflakeVirtualWarehouse?: string;
        databricksCompute?: string;
    };
    pivotConfiguration?: PivotConfiguration;
    originalColumns?: ResultColumns;
    query: string;
    queryCreatedAt: Date;
    queryUsage?: QueryUsageMetadata;
    displayTimezone: string | null;
    warehouseConnectionUuid?: string | null;
    connectionRoute?: ConnectionRouteWithOriginal | null;
    connectionWarehouseType?: WarehouseTypes | null;
};

export type RunAsyncPreAggregateQueryArgs = Omit<
    RunAsyncWarehouseQueryArgs,
    'query'
> & {
    resultProducer?: QueryResultProducer;
    preAggregateQuery: string;
    warehouseQuery: string;
    preAggregateExecution: PreAggregateExecutionEngine;
};

/** Known at compile time, so nothing is probed and nothing overwritten. */
export type SuppliedDuckdbQueryColumns = {
    mode: 'supplied';
    fieldsMap: ItemsMap;
    usedParameters: ParametersValuesMap | null;
    originalColumns: ResultColumns;
    pivotConfiguration: PivotConfiguration | undefined;
};

/** Where a DuckDB query's output columns come from. */
export type DuckdbQueryColumns =
    | {
          /** Probe the SQL with a one-row query: raw SQL has no known shape. */
          mode: 'discover';
          limit: number | undefined;
          parameters: ParametersValuesMap;
          /** Composed over the discovered columns. */
          pivotConfiguration: PivotConfiguration | undefined;
      }
    | SuppliedDuckdbQueryColumns;

/**
 * Runs once every referenced query has completed and before anything
 * executes. Returns the refusal message, or null to proceed.
 */
export type DuckdbQueryReferenceGuard = (
    completed: Record<string, QueryHistory>,
) => string | null;

/** How a DuckDB query binds the results it reads. */
export type DuckdbQueryReferences =
    | {
          /** CTEs built at submit time, such as over ingested external tables. */
          kind: 'bound';
          referenceCtes: string[];
      }
    | {
          /** Other queries' results, waited on and bound once they complete. */
          kind: 'queries';
          references: Record<string, string>;
          guard: DuckdbQueryReferenceGuard | null;
          /** What the user calls each referenced table, for messages that name one. */
          labelByTable: Record<string, string>;
      };

export type ExternalSourceQueryFile = {
    tableName: string;
    locator: PreAggregateDuckdbLocator;
    columns: ResultColumns | null;
};

/** Which compose engine session executes a DuckDB query. */
export type DuckdbQueryEngine =
    | { kind: 'client'; warehouseClient: WarehouseClient }
    | { kind: 'externalSources'; files: ExternalSourceQueryFile[] }
    | {
          /** An isolated results session whose credentials reach only the bound result files. */
          kind: 'scopedToReferencedResults';
      };

/**
 * How a DuckDB source query executes, decided by whoever built it. A public
 * submission discovers its columns on the shared results session; an
 * internal caller such as a merge supplies its compile-time columns, a
 * session scoped to the results it reads, and a guard over those results.
 *
 * Supplied columns come from a composer the node builds over its own SQL,
 * for the engine's dialect and with the node's own pivot, so the pivot stage
 * belongs to the node and nothing upstream of it needs to know. The
 * composer's fields, metric query and parameters are recorded on the history
 * row as they are, with the request that produced them. A supplied column's
 * provenance may name a node of the same submission instead of a queryUuid;
 * it resolves to that node's query at submit time, the way a table
 * reference does.
 */
export type DuckdbQueryPlanComposer = (args: {
    warehouseClient: WarehouseClient;
    pivotConfiguration: PivotConfiguration | undefined;
}) => QueryComposer;

export type DuckdbQueryPlan = {
    columns:
        | { mode: 'discover' }
        | {
              mode: 'supplied';
              compose: DuckdbQueryPlanComposer;
              originalColumns: ResultColumns;
              requestParameters: ExecuteAsyncQueryRequestParams;
          };
    /** A planned node runs on a session scoped to what it references. */
    engine: 'scopedToReferencedResults';
    /** Persisted with the row, so a worker rebuilds the same guard. */
    guard: DuckdbExecutionSpec['guard'];
    /** What the user calls each referenced table; empty when nothing names them. */
    referenceLabels: Record<string, string>;
};

/** Who a history row was created by, as a worker sees it without a session. */
export type QueryHistoryActor = {
    userUuid: string;
    isRegisteredUser: boolean;
    isServiceAccount: boolean;
};

export type ExecuteAsyncDuckdbSourceQueryArgs = CommonAsyncQueryArgs & {
    authority?: RequestAuthority | ComposerAuthority;
    sql: string;
    limit?: number;
    /** Table name -> queryUuid of a previous async query to expose as that table. */
    references?: Record<string, UUID>;
    /** The node's own pivot stage, composed by a supplied plan or over discovered columns. */
    pivotConfiguration?: PivotConfiguration;
    plan: DuckdbQueryPlan;
};

/** A query's references, bound: the CTEs to attach and the result files they read. */
export type BoundDuckdbQueryReferences = {
    hasAgentResults?: boolean;
    aiSignInCredentialUuid?: string;
    referenceCtes: string[];
    resultFileUris: string[];
    resultFiles: {
        tableName: string;
        key: string;
        columns: QueryHistory['columns'];
        storageClient: S3ResultsFileStorageClient;
    }[];
};

export type RunDuckdbQueryArgs = {
    authMethod?: QueryResultProducer['authMethod'];
    identityEnabled?: boolean | null;
    resultEntitlementFingerprint?: string | null;
    /** Applied when its referenced results are checked, as they were run with them. */
    accessControlOverrides: UserAccessControlOverrides;
    agentIdentity: AgentIdentityClaim | null;
    actor: QueryHistoryActor;
    /** Skip the lookup by result files and run regardless. */
    invalidateCache: boolean;
    projectUuid: string;
    organizationUuid: string;
    isPreviewProject: boolean;
    queryUuid: string;
    /** The statement before its reference CTEs are attached. */
    sql: string;
    references: DuckdbQueryReferences;
    columns: DuckdbQueryColumns;
    /** Persisted instead of the executed SQL when that carries private URIs. */
    storedCompiledSql: string | null;
    engine: DuckdbQueryEngine;
    queryTags: RunQueryTags;
    queryCreatedAt: Date;
    queryUsage?: QueryUsageMetadata;
    cacheKey: string;
    context: QueryExecutionContext;
};
