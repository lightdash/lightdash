import {
    AdditionalMetric,
    AgentToolOutput,
    AiAgentDocumentContent,
    AiAgentDocumentSummary,
    AiAgentJudgeProjectContextEntry,
    AiAgentPromptLoadout,
    AiArtifact,
    AiMetricQueryWithFilters,
    AiPromptSteer,
    AiWebAppPrompt,
    AllChartsSearchResult,
    AnyType,
    ApiExecuteAsyncMetricQueryResults,
    CacheMetadata,
    CatalogField,
    ChartAsCode,
    ComposerChartAsCode,
    ComposerChartSearchResult,
    ComposerNodeColumn,
    CreateSchedulerAndTargetsWithoutIds,
    CustomChartType,
    CustomChartTypeLibrary,
    DashboardAsCode,
    DashboardChartSummary,
    DashboardSearchResult,
    DataAppBuildTemplate,
    DataAppSearchResult,
    DataAppVizSchema,
    DbtProjectType,
    Explore,
    ExternalConnectionAuthType,
    FieldImpactReport,
    Filters,
    ItemsMap,
    KnexPaginateArgs,
    LiveResultNotice,
    McpDocumentAsCode,
    McpDocumentEdit,
    McpDocumentRead,
    ParameterDefinitions,
    ParametersValuesMap,
    ProjectType,
    QueryExecutionContext,
    QueryHistoryStatus,
    ReadContentType,
    ResultColumns,
    SavedChart,
    SchedulerAndTargets,
    SemanticLayerDraftModelInput,
    SlackPrompt,
    SourceQuery,
    SourceQuerySubmission,
    SqlChartAsCode,
    TablePartitioning,
    ThreadComposerQueryNode,
    ToolComposerChartAsCodeContent,
    ToolComposerChartFromNode,
    ToolFindContentArgs,
    ToolFindFieldsArgs,
    ToolListContentArgs,
    ToolListContentItem,
    UpdateSlackResponse,
    UpdateWebAppResponse,
    WarehouseExecutionStats,
    WarehouseTableMetadata,
    WarehouseTablesCatalog,
    WarehouseTypes,
    type PageToolBrowserResult,
    type ProjectContextWritebackEntry,
    type SqlApprovalNode,
    type SqlApprovalToolName,
    type UuidOrSlug,
} from '@lightdash/common';
import {
    AiAgentFindContentCoverageEvent,
    AiAgentResponseStreamed,
    AiAgentSqlApprovalDecidedEvent,
    AiAgentStepCompletedEvent,
    AiAgentToolCallCompletedEvent,
    AiAgentToolCallEvent,
    AiAgentToolCallFailedEvent,
} from '../../../../analytics/LightdashAnalytics';
import { PostSlackFile } from '../../../../clients/Slack/SlackClient';
import type { DbAiPromptTurnDecision } from '../../../database/entities/ai';
import type { DataAppRead } from '../../AiAgentToolsService/dataAppRead';
import type { ScriptRead } from '../../AiWritebackService/AiWritebackService';
import type { CodeModeLibraries } from '../../AiWritebackService/codeMode';
import type { DataAppBuildStatusSource } from '../../AppGenerateService/AppGenerateService';
import type { BranchCompileCheck } from '../../SemanticStudioService/branchCompileCheck';
import type { SemanticLayerDraftProposal } from '../../SemanticStudioService/SemanticStudioService';
import type { RepoCodeSearchMatch } from '../repoFs/RepoFs';
import { AiAgentSkill } from '../skills/types';
import type {
    ApproveSqlFn,
    SqlApprovalDecisionOnCall,
    SqlAutoApprovalSource,
} from '../tools/sqlApprovals';

type Pagination = KnexPaginateArgs & {
    totalPageCount: number;
    totalResults: number;
};

export type AiAgentRequiredFilterMetadata = {
    fieldId: string;
    fieldRef: string;
    tableName: string;
    operator: string;
    values?: unknown[];
    settings?: unknown;
    required: boolean;
};

export type ListExploresFn = () => Promise<Explore[]>;

// Project-level parameter definitions (the project_parameters table);
// model-level definitions live on the explores themselves.
export type GetProjectParameterDefinitionsFn =
    () => Promise<ParameterDefinitions>;

export type FindExploresFn = (args: {
    fieldSearchSize: number;
    searchQuery?: string;
}) => Promise<{
    exploreSearchResults?: Array<{
        name: string;
        label: string;
        description?: string;
        aiHints?: string[];
        searchRank?: number;
        joinedTables?: string[] | null;
        requiredFilters?: AiAgentRequiredFilterMetadata[];
    }>;
    topMatchingFields?: Array<{
        name: string;
        label: string;
        tableName: string;
        fieldType: string;
        searchRank?: number;
        description?: string;
        chartUsage?: number;
        verifiedChartUsage?: number;
    }>;
}>;

// Project-wide verified-chart usage per field, keyed `table_field::fieldType`.
// Used to rank verified/governed fields first in grep discovery.
export type GetVerifiedFieldUsageFn = () => Promise<Map<string, number>>;

export type ListCustomChartTypesFn = () => Promise<CustomChartTypeLibrary>;

export type FindCustomChartTypesFn = (
    args: { query: string } | { slug: string },
) => Promise<CustomChartType[]>;

// Resolves a project-scoped custom chart type slug to the data it takes to
// validate and persist an answer rendered through it. Null when the slug does
// not resolve to a schema-bearing custom chart type in this project.
export type ResolveCustomChartTypeFn = (slug: string) => Promise<{
    dataAppVizUuid: string;
    name: string;
    dataAppVizVersion: number;
    schema: DataAppVizSchema;
} | null>;

export type FindFieldResult = {
    fields: CatalogField[];
    pagination: Pagination | undefined;
};

export type FindFieldFn = (
    args: KnexPaginateArgs & {
        table: ToolFindFieldsArgs['table'];
        fieldSearchQuery: ToolFindFieldsArgs['fieldSearchQueries'][number];
        explore: Explore;
    },
) => Promise<FindFieldResult>;

export type FindFieldsSearchQuerySuccess = FindFieldResult & {
    status: 'success';
    searchQuery: string;
};

export type FindFieldsSearchQueryError = {
    status: 'error';
    searchQuery: string;
    error: string;
};

export type FindFieldsSearchQueryResult =
    | FindFieldsSearchQuerySuccess
    | FindFieldsSearchQueryError;

export type FindFieldsFn = (
    args: KnexPaginateArgs & {
        table: ToolFindFieldsArgs['table'];
        fieldSearchQueries: ToolFindFieldsArgs['fieldSearchQueries'];
        explore: Explore;
    },
) => Promise<FindFieldsSearchQueryResult[]>;

export type SearchSemanticLayerFn = (args: {
    searchQuery: string | null;
    type: 'metric' | 'dimension' | null;
    page: number;
    pageSize: number;
}) => Promise<{
    fields: Array<{
        name: string;
        label: string;
        tableName: string;
        fieldType: string;
        description?: string;
        chartUsage?: number;
        searchRank?: number;
    }>;
    pagination: Pagination | undefined;
}>;

export type AnalyzeFieldImpactFn = (args: {
    fieldId: string;
}) => Promise<FieldImpactReport>;

export type SyncDbtProjectResult = {
    status: 'success' | 'in_progress' | 'error';
    jobUuid: string;
    message: string;
};

export type SyncDbtProjectFn = (args: {
    reason: string | null;
}) => Promise<SyncDbtProjectResult>;

export type GetExploreFn = (args: { table: string }) => Promise<Explore>;

export type FindContentSpaceBreadcrumb = {
    uuid: string;
    name: string;
    slug: string;
};

export type FindContentSpaceMetadata = {
    uuid: string;
    name: string;
    slug: string;
    breadcrumbs: FindContentSpaceBreadcrumb[];
};

export type FindContentChartResult = AllChartsSearchResult & {
    contentType: 'chart';
    space: FindContentSpaceMetadata;
};

/** A space-owned composer chart; found as a chart row with chartSource composer. */
export type FindContentComposerChartResult = ComposerChartSearchResult & {
    contentType: 'composer_chart';
    space: FindContentSpaceMetadata;
    verification: null;
};

export type FindContentDashboardResult = DashboardSearchResult & {
    contentType: 'dashboard';
    space: FindContentSpaceMetadata;
};

export type FindContentSpaceResult = {
    contentType: 'space';
    uuid: string;
    name: string;
    slug: string;
    search_rank: number;
    chartCount: number;
    dashboardCount: number;
    childSpaceCount: number;
    appCount: number;
    directAccess: boolean;
    canEdit: boolean;
    space: FindContentSpaceMetadata;
    verification: null;
};

export type FindContentDataAppResult = DataAppSearchResult & {
    contentType: 'data_app';
    space: FindContentSpaceMetadata | null;
    verification: null;
};

export type FindContentResult =
    | FindContentChartResult
    | FindContentComposerChartResult
    | FindContentDashboardResult
    | FindContentSpaceResult
    | FindContentDataAppResult
    | {
          contentType: 'document';
          uuid: string;
          name: string;
          slug: string;
          href: string;
          description: string | null;
          search_rank: number;
          space: FindContentSpaceMetadata | null;
          verification: null;
      };

export type FindContentFn = (args: {
    searchQuery: ToolFindContentArgs['searchQueries'][number];
    spaceSlug: ToolFindContentArgs['spaceSlug'];
    verifiedOnly: boolean;
}) => Promise<{
    content: FindContentResult[];
}>;

export type ListContentFn = (args: {
    spaceSlug: string | null;
    page: NonNullable<ToolListContentArgs['page']>;
}) => Promise<{
    spaceSlug: string | null;
    items: ToolListContentItem[];
    pagination:
        | {
              page: number;
              pageSize: number;
              totalResults: number;
              totalPageCount: number;
          }
        | undefined;
}>;

export type GetDashboardChartsFn = (args: {
    dashboardUuid: string;
    page: number;
    pageSize: number;
}) => Promise<{
    dashboardName: string;
    charts: DashboardChartSummary[];
    pagination: {
        page: number;
        pageSize: number;
        totalResults: number;
        totalPageCount: number;
    };
}>;

export type DocumentContentResult = {
    type: 'document';
    content: McpDocumentRead;
    uuid: string;
    href: string;
    versionUuid: string;
};

export type ReadContentFn = (
    args:
        | { slug: string; type: ReadContentType }
        | { type: 'document'; slug: string; chartId: string | null },
) => Promise<
    | DocumentContentResult
    | {
          type: 'dashboard';
          content: DashboardAsCode;
          href: string;
      }
    | {
          type: 'chart';
          content: ChartAsCode;
          href: string;
      }
    | {
          type: 'sql_chart';
          content: SqlChartAsCode;
          href: string;
      }
    | {
          type: 'composer_chart';
          content: ComposerChartAsCode;
          href: string;
      }
    | {
          type: 'data_app';
          content: DataAppRead;
          href: string;
      }
>;

export type ResolveUrlFn = (args: {
    url: string;
}) => Promise<{ isShareLink: true; url: string } | { isShareLink: false }>;

export type EditContentFn = (
    args:
        | {
              slug: string;
              type: 'dashboard' | 'chart';
              patch: unknown;
          }
        | {
              slug: string;
              type: 'sql_chart';
              patch: unknown;
              // Runs only when the patch changes the SQL, before saving.
              approveSql: ApproveSqlFn;
          }
        | {
              slug: string;
              type: 'composer_chart';
              patch: unknown;
              // Null without SQL mode: an edit that adds warehouse SQL is refused.
              approveSql: ApproveSqlFn | null;
          }
        | { slug: string; type: 'document'; documentEdit: McpDocumentEdit },
) => Promise<
    | DocumentContentResult
    | {
          type: 'dashboard';
          content: DashboardAsCode;
          uuid: string;
          href: string;
          versionUuids: {
              before: string | null;
              after: string | null;
          };
      }
    | {
          type: 'chart';
          content: ChartAsCode;
          uuid: string;
          href: string;
          versionUuids: {
              before: string | null;
              after: string | null;
          };
      }
    | {
          type: 'sql_chart';
          content: SqlChartAsCode;
          uuid: string;
          href: string;
          versionUuids: {
              before: string | null;
              after: string | null;
          };
      }
    | {
          type: 'composer_chart';
          content: ComposerChartAsCode;
          uuid: string;
          href: string;
          versionUuids: {
              before: string | null;
              after: string | null;
          };
          /** Dashboards a space-owned chart shows on, which the edit reaches too. */
          warnings: string[];
      }
>;

/** Runs a composer chart edit's checks without saving; `sqlNodes` is the new warehouse SQL, empty when it adds none. */
export type PrepareComposerChartEditFn = (args: {
    /** The chart's slug or uuid; the tool field keeps its name. */
    slug: UuidOrSlug;
    patch: unknown;
}) => Promise<{ sqlNodes: SqlApprovalNode[] }>;

type CreateContentArgs =
    | {
          type: 'dashboard';
          content: DashboardAsCode;
      }
    | {
          type: 'chart';
          content: ChartAsCode;
      }
    | {
          type: 'sql_chart';
          content: SqlChartAsCode;
      };

type CreateSqlChartArgs = {
    type: 'sql_chart';
    content: SqlChartAsCode;
    // Runs after validation and permission checks, before anything is saved.
    approveSql: ApproveSqlFn;
};

/** A composer chart from a query node or from full JSON; SQL in the JSON waits on approveSql. */
export type CreateComposerChartArgs = {
    type: 'composer_chart';
    content: ToolComposerChartFromNode | ToolComposerChartAsCodeContent;
    // Null without SQL mode: JSON with warehouse SQL is refused.
    approveSql: ApproveSqlFn | null;
};

export type CreateContentFn = (
    args:
        | Exclude<CreateContentArgs, { type: 'sql_chart' }>
        | CreateSqlChartArgs
        | CreateComposerChartArgs
        | { type: 'document'; content: McpDocumentAsCode },
) => Promise<
    | DocumentContentResult
    | {
          type: 'dashboard';
          content: DashboardAsCode;
          uuid: string;
          href: string;
      }
    | {
          type: 'chart';
          content: ChartAsCode;
          uuid: string;
          href: string;
      }
    | {
          type: 'sql_chart';
          content: SqlChartAsCode;
          uuid: string;
          href: string;
      }
    | {
          type: 'composer_chart';
          content: ComposerChartAsCode;
          uuid: string;
          href: string;
      }
>;

export type ValidateContentFn = (args: CreateContentArgs) => void;

export type CreateScheduledDeliveryFn = (args: {
    resourceType: 'chart' | 'dashboard';
    resourceUuidOrSlug: string;
    scheduler: CreateSchedulerAndTargetsWithoutIds;
    aiAugmentationPrompt: string | null;
}) => Promise<{
    scheduler: SchedulerAndTargets;
    resourceUuid: string;
    href: string;
    aiAugmentationAttached: boolean;
    warnings: string[];
}>;

export type UpdateUserNameFn = (args: {
    firstName: string;
    lastName: string;
}) => Promise<void>;

export type UpdateProgressFn = (
    progress: string,
    // The tool the progress belongs to. Web step-progress rendering uses this
    // to scope an inline progress row to the active tool, so a concurrently
    // running tool's message can't surface under another tool's header. Slack
    // ignores it (single pinned message). Omitted by tools that don't need
    // attribution.
    toolName?: string,
    progressId?: string,
    progressStatus?: 'in_progress' | 'complete' | 'error',
) => Promise<void>;

export type GetPromptFn = () => Promise<SlackPrompt | AiWebAppPrompt>;

export type RunAsyncQueryFn = (
    metricQuery: AiMetricQueryWithFilters,
    additionalMetrics?: AdditionalMetric[],
    parameters?: ParametersValuesMap,
    abortSignal?: AbortSignal,
    reuseQueryUuid?: string,
) => Promise<{
    queryUuid: string;
    rows: Record<string, AnyType>[];
    cacheMetadata: CacheMetadata;
    fields: ItemsMap;
    executionStats: WarehouseExecutionStats | null;
    /** What a live source result leaves out; absent for other queries. */
    liveResultNotices?: LiveResultNotice[];
    /** Parameter values the query ran with, including looked-up data defaults. */
    usedParametersValues?: ParametersValuesMap;
}>;

export type RunSavedChartQueryFn = (args: {
    chartUuid: string;
    dashboardSlug: string | null;
    /** The chart's saved limit; clamped to the AI max. */
    limit: number;
    onQueryPrepared?: (
        execution: Pick<
            ApiExecuteAsyncMetricQueryResults,
            'metricQuery' | 'usedParametersValues' | 'resolvedTimezone'
        >,
    ) => void;
}) => Promise<{
    queryUuid: string;
    execution: Pick<
        ApiExecuteAsyncMetricQueryResults,
        'metricQuery' | 'usedParametersValues' | 'resolvedTimezone'
    >;
    rows: Record<string, AnyType>[];
    cacheMetadata: CacheMetadata;
    fields: ItemsMap;
    executionStats: WarehouseExecutionStats | null;
}>;

export type GetSavedChartFn = (chartUuidOrSlug: string) => Promise<SavedChart>;

export type SqlChartSummary = {
    uuid: string;
    slug: string;
    name: string;
    sql: string;
};

/** A saved SQL chart the agent may view; checks view and agent space access, like readContent. */
export type GetSqlChartFn = (slug: string) => Promise<SqlChartSummary>;

/** Runs a saved SQL chart at its saved limit (clamped to the AI max), on its own or as a dashboard tile with the dashboard's filters. */
export type RunSqlChartQueryFn = (args: {
    chartSlug: string;
    dashboardSlug: string | null;
}) => Promise<SqlQueryRows & { sqlChart: SqlChartSummary; limit: number }>;

export type ComposerChartSummary = {
    uuid: string;
    slug: string;
    name: string;
    terminalNodeId: string;
};

/** A chart a space owns when dashboardSlug is null, else its tile on that dashboard. */
export type ComposerChartRunRef = {
    chartSlug: string;
    dashboardSlug: string | null;
};

export type GetComposerChartFn = (
    ref: ComposerChartRunRef,
) => Promise<ComposerChartSummary>;

/** Runs a space's composer chart as its page does, or a tile as its dashboard does; returns its terminal node's rows, not a series-split stage. */
export type RunComposerChartQueryFn = (
    ref: ComposerChartRunRef,
) => Promise<
    SqlQueryRows & { composerChart: ComposerChartSummary; limit: number }
>;

export type SendFileFn = (args: PostSlackFile) => Promise<string | undefined>;

export type DeferSlackVisualizationFn = (
    input: import('../../../database/entities/aiSlackArtifactDeliveries').SlackArtifactRenderInput,
) => Promise<boolean>;

// Renders a custom chart type artifact version to a PNG buffer via the
// headless browser, as the requesting user.
export type ExportCustomChartTypeImageFn = (
    artifact: AiArtifact,
) => Promise<Buffer>;

export type SendSlackBlocksFn = (args: {
    channelId: string;
    threadTs: string;
    organizationUuid: string;
    text: string;
    blocks: AnyType[];
}) => Promise<{ ts: string }>;

export type UpdateSlackMessageFn = (args: {
    channelId: string;
    organizationUuid: string;
    ts: string;
    text: string;
    blocks: AnyType[];
}) => Promise<void>;

export type UpdatePromptFn = (
    prompt: UpdateWebAppResponse | UpdateSlackResponse,
) => Promise<void>;

export type StoreToolCallFn = (data: {
    promptUuid: string;
    toolCallId: string;
    toolName: string;
    toolArgs: object;
    mcpServerUuid?: string | null;
    parentToolCallId: string | null;
}) => Promise<void>;

// Records a finished call to a connected external MCP server for the admin
// MCP activity log. Observability only: never throws into the turn.
export type RecordMcpToolCallFn = (data: {
    toolCallId: string;
    toolName: string;
    toolArgs: object;
    mcpServerUuid: string;
    status: 'success' | 'error';
    errorMessage: string | null;
    durationMs: number;
}) => Promise<void>;

// Persists tool-call attempts the AI SDK rejected before execution
// (schema-invalid args, unparsable JSON) — debugging aid, not shown in UI.
export type StoreToolCallErrorFn = (data: {
    promptUuid: string;
    toolCallId: string;
    toolName: string;
    errorMessage: string;
    rawArgs: string | null;
}) => Promise<void>;

export type StoreToolResultsFn = (
    data: Array<{
        promptUuid: string;
        toolCallId: string;
        toolName: string;
        result: string;
        metadata?: AgentToolOutput['metadata'] | Record<string, unknown> | null;
    }>,
) => Promise<void>;

export type StoreReasoningFn = (
    promptUuid: string,
    reasonings: Array<{
        reasoningId: string;
        text: string;
    }>,
) => Promise<void>;

export type StoreLoadoutFn = (
    promptUuid: string,
    loadout: AiAgentPromptLoadout,
) => Promise<void>;

export type IsPromptInterruptedFn = (promptUuid: string) => Promise<boolean>;

export type ConsumePromptSteersFn = (args: {
    promptUuid: string;
    stepNumber: number;
}) => Promise<AiPromptSteer[]>;

export type TrackEventFn = (
    event:
        | AiAgentResponseStreamed
        | AiAgentStepCompletedEvent
        | AiAgentToolCallEvent
        | AiAgentToolCallCompletedEvent
        | AiAgentToolCallFailedEvent
        | AiAgentFindContentCoverageEvent
        | AiAgentSqlApprovalDecidedEvent,
) => void;

export type SearchFieldValuesFn = (args: {
    table: string;
    fieldId: string;
    query: string;
    filters?: Filters;
}) => Promise<
    | Array<string | number | boolean>
    | { results: Array<string | number | boolean>; note: string }
>;

export type CreateOrUpdateArtifactFn = (data: {
    threadUuid: string;
    promptUuid: string;
    artifactType: 'chart' | 'dashboard';
    title?: string;
    description?: string;
    vizConfig: Record<string, unknown>;
}) => Promise<AiArtifact>;

export type ListThreadComposerQueryNodesFn = (
    threadUuid: string,
) => Promise<ThreadComposerQueryNode[]>;

/** Null when the node was registered without node columns. */
export type GetThreadComposerNodeColumnsFn = (args: {
    threadUuid: string;
    nodeId: string;
}) => Promise<ComposerNodeColumn[] | null>;

/** Throws on a different definition under a registered node id. */
export type RegisterThreadComposerQueryNodesFn = (args: {
    threadUuid: string;
    nodes: ThreadComposerQueryNode[];
    /** Columns by node id; a node without an entry keeps the columns it has. */
    nodeColumns: Record<string, ComposerNodeColumn[]>;
}) => Promise<void>;

type RecordedPromptDecisionField =
    | 'operation'
    | 'outcome'
    | 'intent'
    | 'applied'
    | 'answers'
    | 'thresholds'
    | 'latency_ms'
    | 'jev_service_ms';

/** Records a fast decision for the current prompt; failures are logged, never thrown. */
export type RecordPromptDecisionFn = (
    decision: Pick<DbAiPromptTurnDecision, RecordedPromptDecisionField>,
) => Promise<void>;

export type CheckUserPermissionFn = (args: {
    userId: string;
    organizationId: string;
    permission: string;
}) => Promise<boolean>;

export type SqlQueryRows = {
    queryUuid: string;
    rows: Record<string, AnyType>[];
    columns: string[];
    rowCount: number;
    executionStats: WarehouseExecutionStats | null;
};

export type RunSqlJobFn = (args: {
    sql: string;
    limit: number;
}) => Promise<SqlQueryRows & { appliedParametersNote: string }>;

/**
 * Per-node lifecycle event emitted while a composer pipeline executes, so the
 * UI can show each node's status live. Best-effort: emission failures must
 * never affect query execution.
 */
export type ComposerNodeStatusUpdate = {
    nodeId: string;
    /** Null when the pipeline failed before this node was submitted. */
    queryUuid: string | null;
    status: 'running' | 'success' | 'error';
    errorMessage: string | null;
};

/** How one node did in a run, read from its query history row. */
export type ComposerNodeStatus = {
    nodeId: string;
    state: QueryHistoryStatus;
    error: string | null;
    /** Null until the node's query is ready. */
    rowCount: number | null;
    /** Result columns; null until the node's query is ready. */
    columns: ResultColumns | null;
    /** First rows of a node asked to be sampled; null otherwise or when the read fails. */
    sample: Record<string, AnyType>[] | null;
    /** Parameter values the node's query ran with; null when not recorded. */
    usedParameters: ParametersValuesMap | null;
};

/** Every submitted node's status, read once after the terminal node settles. */
export type ComposerRunOutcome =
    | {
          status: 'success';
          submissions: SourceQuerySubmission[];
          terminal: {
              queryUuid: string;
              columns: ResultColumns;
              /** First COMPOSER_QUERY_PREVIEW_ROW_LIMIT rows unless readAllTerminalRows; rowCount is the full count. */
              rows: Record<string, AnyType>[];
              rowCount: number;
          };
          nodeStatuses: ComposerNodeStatus[];
      }
    | {
          status: 'failure';
          error: string;
          /** The in-process error behind the failure; null when it only came back as a stored query error. */
          cause: Error | null;
          /** True when the failure is a stored query error, which AsyncQueryService reports where it is thrown. */
          reportedAtSource: boolean;
          nodeStatuses: ComposerNodeStatus[];
      };

/**
 * Submits a composer query (multi-source pipeline) and waits for the terminal
 * node and the other unread nodes to settle. Submissions carry the pinned nodeId → queryUuid mapping for
 * every node; the terminal snapshot is the first page of the terminal node's
 * results, capped at that node's limit. `onNodeStatus` receives per-node
 * lifecycle transitions (running on submission, then success/error) while the
 * pipeline executes. Throws only when submission fails before any query id exists.
 */
export type RunComposerQueriesFn = (args: {
    queries: SourceQuery[];
    terminalNodeId: string;
    /** Nodes the run also waits for; when sampled, their node sample holds up to COMPOSER_QUERY_PREVIEW_ROW_LIMIT rows read by that wait. */
    otherUnreadNodeIds: string[];
    /** Nodes whose node sample is read through the terminal rows' reader once the terminal settles. */
    sampleNodeIds: string[];
    onNodeStatus?: (update: ComposerNodeStatusUpdate) => void;
}) => Promise<ComposerRunOutcome>;

/** Terminal or another unread node still running at the deadline; statuses are read once then. */
export type ComposerRunningOutcome = {
    status: 'running';
    submissions: SourceQuerySubmission[];
    nodeStatuses: ComposerNodeStatus[];
};

/** RunComposerQueriesFn that returns running once deadlineMs passes instead of failing. */
export type RunComposerQueriesUntilDeadlineFn = (args: {
    queries: SourceQuery[];
    terminalNodeId: string;
    /** Nodes the run also waits for; when sampled, their node sample holds up to COMPOSER_QUERY_PREVIEW_ROW_LIMIT rows read by that wait. */
    otherUnreadNodeIds: string[];
    /** Ready nodes to read a node sample of, also when the terminal is still running. */
    sampleNodeIds: string[];
    deadlineMs: number;
    /** Reads every terminal row instead of a preview. */
    readAllTerminalRows?: boolean;
}) => Promise<ComposerRunOutcome | ComposerRunningOutcome>;

export type ListWarehouseTablesFn = (
    context?: QueryExecutionContext,
) => Promise<WarehouseTablesCatalog>;

export type DescribeWarehouseTableFn = (args: {
    table: string;
    schema: string | null;
    database: string | null;
}) => Promise<{
    columns: Array<{ name: string; type: string; nativeType: string | null }>;
    resolvedSchema: string | null;
    resolvedDatabase: string | null;
    partitioning: TablePartitioning | null;
    metadata: WarehouseTableMetadata | null;
    warehouseType: WarehouseTypes;
}>;

export type WarehouseColumn = { name: string; type: string };

export type ListWarehouseColumnsFn = (args: {
    /** Null reads every schema. */
    schema: string | null;
}) => Promise<{
    tables: {
        database: string;
        schema: string;
        table: string;
        columns: WarehouseColumn[];
    }[];
    /** Tables left out because one call reads a bounded number of them. */
    unreadTableCount: number;
}>;

export type ListKnowledgeDocumentsFn = () => Promise<AiAgentDocumentSummary[]>;

export type GetKnowledgeDocumentContentFn = (args: {
    documentUuid: string;
}) => Promise<AiAgentDocumentContent>;

export type ReadPinnedThreadFn = (args: { threadUuid: string }) => Promise<
    {
        role: 'user' | 'assistant';
        message: string;
        createdAt: string;
    }[]
>;

/** Adds or replaces one project context entry in the person's draft. */
export type DraftProjectContextFn = (
    entry: ProjectContextWritebackEntry,
    changeName: string | null,
) => Promise<{
    entryId: string;
    op: 'create' | 'update';
    draftChangeUuid: string;
    startedChange: { workspaceUuid: string; name: string } | null;
}>;

/**
 * Run one read-only shell command over the documents the user attached to
 * this thread, mounted at `/attachments/<file name>`. The filesystem is built
 * from the server-resolved thread, never from a model-chosen id.
 */
export type ReadAttachmentsFn = (args: { command: string }) => Promise<string>;

/** Waits for the browser's report on a page tool call; `null` when none arrives in time. */
export type TakePageToolResultFn = (
    toolCallId: string,
    timeoutMs: number,
) => Promise<PageToolBrowserResult | null>;

export type WaitForSqlApprovalFn = (
    toolCallId: string,
    timeoutMs?: number,
) => Promise<'approved' | 'rejected' | 'timeout'>;

/** Records an automatic approval; human decisions are recorded by the service. */
export type RecordSqlApprovalFn = (args: {
    toolCallId: string;
    toolName: SqlApprovalToolName;
    decidedByUserUuid: string | null;
    source: SqlAutoApprovalSource;
}) => Promise<boolean>;

export type IsThreadSqlAutoApprovedFn = (
    threadUuid: string,
) => Promise<boolean>;

/** The SQL approval decisions recorded for a prompt's tool calls. */
export type ListSqlApprovalDecisionsFn = (
    promptUuid: string,
) => Promise<SqlApprovalDecisionOnCall[]>;

export type LoadAgentSkillFn = (
    name: string,
    options: { arguments: string | null },
) => Promise<AiAgentSkill | undefined>;

export type EditDbtProjectFn = (args: {
    prompt: string;
    prUrl: string | null;
    /** Open a new PR instead of continuing the thread's existing one. */
    startNewPullRequest: boolean | null;
    progressId?: string;
    /** A code mode script; null runs the change in the sandbox. */
    script: string | null;
}) => Promise<
    | {
          status: 'started';
          aiWritebackRunUuid: string;
          /** Saved by a sandbox that runs dbt, which takes minutes rather than seconds. */
          inSandbox: boolean;
          /** What a script save writes, one unified diff per file; null in the sandbox. */
          diffs: string[] | null;
      }
    | { status: 'script_failed'; error: string; logs: string[] }
>;

// Starts a personal data app build; the worker patches the tool result
// (keyed by toolCallId) when the build ends.
export type GenerateDataAppFn = (args: {
    /** Fixes the app's name and slug at creation; never changes after. */
    name: string;
    prompt: string;
    template: DataAppBuildTemplate | null;
    dashboardSlug: string | null;
    chartSlugs: string[] | null;
    themeSlug: string | null;
    /** Connections to link before the build. */
    externalConnectionSlugs: string[] | null;
    /** Agent tool call the build outcome is patched onto; null over MCP. */
    toolCallId: string | null;
}) => Promise<DataAppBuildStarted>;

export type DataAppBuildStarted = {
    appUuid: string;
    slug: string;
    version: number;
    /** Non-blocking issues, e.g. a connection the brief names that the app does not link. */
    warnings: string[];
};

export type DataAppConnectionSummary = {
    slug: string;
    name: string;
    authType: ExternalConnectionAuthType;
    origin: string;
    instructions: string | null;
    linkedAliases: string[];
};

// Connections the caller may link; with appSlug, also that app's aliases.
export type ListDataAppConnectionsFn = (args: {
    appSlug: string | null;
}) => Promise<DataAppConnectionSummary[]>;

export type DataAppThemeSummary = {
    slug: string;
    name: string;
    isDefault: boolean;
    description: string | null;
};

// Themes of the agent's organization, for matching a theme named in prose.
export type ListDataAppThemesFn = () => Promise<DataAppThemeSummary[]>;

// Starts a build that appends a version to an existing data app; the worker
// patches the tool result (keyed by toolCallId) when the build ends.
export type IterateDataAppFn = (args: {
    appSlug: string;
    prompt: string;
    dashboardSlug: string | null;
    chartSlugs: string[] | null;
    themeSlug: string | null;
    /** Connections to link before the build. */
    externalConnectionSlugs: string[] | null;
    /** Agent tool call the build outcome is patched onto; null over MCP. */
    toolCallId: string | null;
}) => Promise<DataAppBuildStarted>;

// Reports on a build an external agent started; MCP-only, since the AI agent
// gets its outcome patched onto the tool result instead of polling.
export type GetDataAppBuildStatusFn = (args: {
    appSlug: string;
    version?: number;
}) => Promise<DataAppBuildStatusSource>;

// Applies a structured project-context entry to lightdash.project_context.yml
// via the deterministic GitHub-API merge (no sandbox) and opens/updates a PR.
export type EditProjectContextFn = (
    entry: AiAgentJudgeProjectContextEntry,
) => Promise<{ prUrl: string; prAction: 'opened' | 'updated' }>;

/** Checks a change on top of the person's draft and adds what passes to it. */
export type ProposeSemanticLayerChangeFn = (
    models: SemanticLayerDraftModelInput[],
    changeName: string | null,
) => Promise<SemanticLayerDraftProposal>;

/** Waits for the agent's latest save to its pull request and the branch compile after it. */
export type VerifyFn = (args: {
    check: 'compile';
}) => Promise<BranchCompileCheck>;

/** Runs a read-only script over the files of this chat's pull request, or what is published. */
export type ReadFn = (
    script: string,
    libraries: CodeModeLibraries,
) => Promise<ScriptRead>;

/** The YAML of one model as the person's draft leaves it, and every model's name so a wrong name can be corrected. */
export type ReadSemanticModelFn = (name: string) => Promise<{
    content: string | null;
    inDraft: boolean;
    modelNames: string[];
}>;

/**
 * Run one read-only shell command (ls/cat/find/grep/head/wc) against a repo
 * virtual filesystem and return combined stdout. With no `target` this reads the
 * project's dbt repo (subPath-scoped, as before); with an `"owner/repo"` target
 * it reads that whole repository on its default branch.
 */
export type ExploreRepoFn = (args: {
    command: string;
    target?: string | null;
    /** Reorders what the shell's `search` found, most useful first; null leaves the order as found. */
    rankMatches: RankRepoMatchesFn | null;
}) => Promise<string>;

export type RankRepoMatchesFn = (
    matches: RepoCodeSearchMatch[],
) => Promise<RepoCodeSearchMatch[]>;

/**
 * List every repository the org's GitHub App installation can read, so the agent
 * can pick one to inspect with {@link ExploreRepoFn}.
 */
export type DiscoverReposFn = () => Promise<
    {
        owner: string;
        repo: string;
        defaultBranch: string;
        private: boolean;
    }[]
>;

/**
 * List the pull requests (workstreams) the current chat thread has opened with
 * {@link EditDbtProjectFn}, so the agent can route a follow-up to the right one or
 * decide to open a new one. Optionally scoped to a single `owner/repo`.
 */
export type AiWritebackWorkstream = {
    repository: string;
    provider: string;
    prUrl: string;
    prNumber: number;
    summary: string | null;
};

export type AiWritebackWorkstreams = {
    /** Pull requests this thread opened. */
    workstreams: AiWritebackWorkstream[];
    /** Start time of each run in this thread whose pull request is not open yet. */
    pendingStartedAt: Date[];
    /** Pull requests other threads opened on the same project. */
    otherThreads: AiWritebackWorkstream[];
};

export type ListWorkstreamsFn = (args: {
    repoTarget: string | null;
}) => Promise<AiWritebackWorkstreams>;

/**
 * Close (without merging) a pull request the chat thread opened with
 * {@link EditDbtProjectFn}. Thin wrapper over the same write-back close path the chat
 * PR card's "Close PR" button uses; the underlying service enforces
 * `manage:SourceCode` and that the URL targets this project's own repo.
 */
export type ClosePullRequestFn = (args: { prUrl: string }) => Promise<void>;

export type GetPullRequestDiffFn = (args: {
    prUrl: string;
}) => Promise<string | null>;

export type ListProjectsFn = () => Promise<
    {
        projectUuid: string;
        name: string;
        type: ProjectType;
        isActive: boolean;
    }[]
>;

// Safe, non-sensitive snapshot of the active project's dbt + warehouse setup.
// Deliberately excludes any credentials (tokens, keys, installation ids) and
// dbt environment variables, which can hold secrets.
export type GetProjectInfoFn = () => Promise<{
    projectName: string;
    projectType: ProjectType;
    dbtConnectionType: DbtProjectType;
    dbtVersion: string;
    warehouseType: WarehouseTypes | null;
    connections: {
        name: string;
        warehouseConnectionUuid: string | null;
        warehouseType: WarehouseTypes;
        isOriginal: boolean;
    }[];
    git: {
        repository: string;
        branch: string;
        projectSubPath: string;
        hostDomain: string | null;
    } | null;
}>;
