import { subject } from '@casl/ability';
import {
    Account,
    AgentActorSurface,
    AnyType,
    AppVizBuildContext,
    assertRegisteredAccount,
    assertUnreachable,
    buildComposerArtifactPipeline,
    CatalogFilter,
    CatalogType,
    ChartSourceType,
    ChartType,
    COMPOSER_NODE_SAMPLE_ROW_LIMIT,
    COMPOSER_QUERY_PREVIEW_ROW_LIMIT,
    ConflictError,
    ContentType,
    DashboardTileTypes,
    DATA_APP_VIZ_TEMPLATE,
    dataAppVizSchema,
    DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
    DimensionType,
    DOCUMENT_CONVERSATION_TAGS,
    documentAsCodeSchema,
    doesPatchTouchSqlChartSql,
    Explore,
    ExploreType,
    FeatureFlags,
    filterExploreByTags,
    filterStaticFilterAutocompleteValues,
    findFieldByIdInExplore,
    ForbiddenError,
    fromLiveResultNoticesMetadata,
    getAppDisplayName,
    getCatalogTable,
    getComposerChartPatchSql,
    getComposerChartSaveDraft,
    getConnectionDefaults,
    getContentAsCodePathFromLtreePath,
    getDateZoomXAxisFieldId,
    getDefaultChartTileSize,
    getDocumentSummaryMarkdown,
    getDocumentUrl,
    getErrorMessage,
    getItemMap,
    getLtreePathFromContentAsCodePath,
    getOwnProperty,
    getSqlApprovalNodes,
    getTileControl,
    getValidAiQueryLimit,
    IntrinsicUserAttributes,
    isDashboardChartTileType,
    isDashboardComposerChartTile,
    isDashboardSqlChartTile,
    isDimension,
    isExploreError,
    isExploreIncludedInTableSelection,
    isFilterAutocompleteManualOnly,
    isGitProjectType,
    JobStatusType,
    mcpDocumentEditSchema,
    normalizeDateZoomConfig,
    NotFoundError,
    ParameterError,
    parseComposerPipeline,
    parseDocumentBlocks,
    parseDocumentContent,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    QuerySurface,
    RequestMethod,
    resolveTileDateZoom,
    SessionUser,
    shouldUseStaticFilterAutocomplete,
    SourceQuerySubmission,
    TimeoutError,
    toComposerChartArtifactVersion,
    toMcpCustomChartTypeVizSchema,
    UnexpectedServerError,
    UserAttributeValueMap,
    UUID,
    UuidOrSlug,
    WarehouseQueryError,
    type AgentSqlScope,
    type AgentToolName,
    type AiAgentDocumentSummary,
    type AiThreadBinding,
    type AppChartReference,
    type AppDashboardReference,
    type AppExternalConnectionLink,
    type ChartAsCode,
    type ComposerChartAsCode,
    type ComposerChartOwner,
    type ComposerChartPipeline,
    type ComposerStoredChart,
    type ComposerStoredChartAsCode,
    type ComposerStoredChartVizConfig,
    type CreateDashboardComposerChartTile,
    type CustomChartType,
    type Dashboard,
    type DashboardAsCode,
    type DataAppCreationExperience,
    type DataAppVizSchema,
    type DateZoom,
    type Document,
    type FieldValueSearchResult,
    type McpCustomChartType,
    type McpListCustomChartTypesOutput,
    type ParameterDefinitions,
    type PersistedDataAppDataReferences,
    type RegisteredAccount,
    type ResultColumn,
    type SavedChartDAO,
    type SchedulerAiAugmentation,
    type SourceQuery,
    type SqlApprovalNode,
    type SqlChart,
    type SqlChartAsCode,
    type ToolComposerChartAsCodeContent,
    type ToolComposerChartFromNode,
} from '@lightdash/common';
import { randomUUID } from 'crypto';
import { isEqual } from 'es-toolkit/compat';
import * as JsonPatch from 'fast-json-patch';
import NodeCache from 'node-cache';
import { fromSession } from '../../../auth/account';
import { mcpAgentPermissionsApply } from '../../../auth/agentPermissions/caller';
import { type AgentToolEffect } from '../../../auth/agentPermissions/capabilityMap';
import { type DbApp } from '../../../database/entities/apps';
import Logger from '../../../logging/logger';
import { type AgentActionLogModel } from '../../../models/AgentActionLogModel';
import {
    AppModel,
    type DbDataAppVizWithLatestReadyVersion,
} from '../../../models/AppModel';
import { CatalogSearchContext } from '../../../models/CatalogModel/CatalogModel';
import { ContentVerificationModel } from '../../../models/ContentVerificationModel';
import { DashboardModel } from '../../../models/DashboardModel/DashboardModel';
import { type FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import { JobModel } from '../../../models/JobModel/JobModel';
import { OrganizationDesignModel } from '../../../models/OrganizationDesignModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { ProjectParametersModel } from '../../../models/ProjectParametersModel';
import { SavedChartModel } from '../../../models/SavedChartModel';
import { SearchModel } from '../../../models/SearchModel';
import { SpaceModel } from '../../../models/SpaceModel';
import { UserAttributesModel } from '../../../models/UserAttributesModel';
import { markAlreadyReported } from '../../../sentry/aiAgentErrors';
import { type AgentPermissionService } from '../../../services/AgentPermissionService/AgentPermissionService';
import {
    agentExecutionContext,
    buildResultReader,
    getContentWriteAgentIdentity,
} from '../../../services/AiAccessService/agentExecutionContext';
import {
    isAgentActionForbiddenError,
    logAgentContentWrite,
    recordAgentRefusal,
} from '../../../services/AiAccessService/logAgentContentWrite';
import { AsyncQueryService } from '../../../services/AsyncQueryService/AsyncQueryService';
import { BaseService } from '../../../services/BaseService';
import { CatalogService } from '../../../services/CatalogService/CatalogService';
import { CoderService } from '../../../services/CoderService/CoderService';
import type { ComposerChartService } from '../../../services/ComposerChartService/ComposerChartService';
import { ContentService } from '../../../services/ContentService/ContentService';
import { DashboardService } from '../../../services/DashboardService/DashboardService';
import {
    DocumentService,
    type DocumentChangeContext,
} from '../../../services/DocumentService/DocumentService';
import { FeatureFlagService } from '../../../services/FeatureFlag/FeatureFlagService';
import { developmentView } from '../../../services/ProjectService/developmentView';
import { ProjectService } from '../../../services/ProjectService/ProjectService';
import { QuerySourceService } from '../../../services/QuerySourceService/QuerySourceService';
import { SavedChartService } from '../../../services/SavedChartsService/SavedChartService';
import { SavedSqlService } from '../../../services/SavedSqlService/SavedSqlService';
import { SearchService } from '../../../services/SearchService/SearchService';
import { ShareService } from '../../../services/ShareService/ShareService';
import { SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import { SpaceService } from '../../../services/SpaceService/SpaceService';
import { matchShareUrlNanoid } from '../../../services/UnfurlService/UnfurlService';
import {
    doesExploreMatchRequiredAttributes,
    getFilteredExplore,
    mergeUserAttributes,
} from '../../../services/UserAttributesService/UserAttributeUtils';
import type { UserService } from '../../../services/UserService';
import { wrapSentryTransaction } from '../../../utils';
import { isExploreOfDisabledLiveIntegration } from '../../../utils/disabledLiveIntegrations';
import { type DbAiDeepResearchRun } from '../../database/entities/aiDeepResearch';
import {
    composerSessionScope,
    threadComposerQueryScope,
    type ComposerQueryNodeScope,
} from '../../database/entities/composerQueryNodes';
import { AiAgentDocumentModel } from '../../models/AiAgentDocumentModel';
import { type AiAgentModel } from '../../models/AiAgentModel';
import { AiDeepResearchRunModel } from '../../models/AiDeepResearchRunModel';
import { ProjectContextModel } from '../../models/ProjectContextModel';
import type { BuiltInSkills } from '../ai/skills/builtInSkills';
import type { ApproveSqlFn } from '../ai/tools/sqlApprovals';
import {
    AnalyzeFieldImpactFn,
    ComposerChartSummary,
    ComposerNodeStatus,
    ComposerNodeStatusUpdate,
    ComposerRunningOutcome,
    ComposerRunOutcome,
    CreateComposerChartArgs,
    CreateContentFn,
    CreateScheduledDeliveryFn,
    DescribeWarehouseTableFn,
    DocumentContentResult,
    EditContentFn,
    FindContentFn,
    FindContentResult,
    FindContentSpaceBreadcrumb,
    FindContentSpaceMetadata,
    FindCustomChartTypesFn,
    FindExploresFn,
    FindFieldFn,
    FindFieldsFn,
    GenerateDataAppFn,
    GetComposerChartFn,
    GetDashboardChartsFn,
    GetDataAppBuildStatusFn,
    GetExploreFn,
    GetProjectInfoFn,
    GetSavedChartFn,
    GetSqlChartFn,
    GetVerifiedFieldUsageFn,
    IterateDataAppFn,
    ListContentFn,
    ListCustomChartTypesFn,
    ListDataAppConnectionsFn,
    ListDataAppThemesFn,
    ListExploresFn,
    ListKnowledgeDocumentsFn,
    ListProjectsFn,
    ListWarehouseColumnsFn,
    ListWarehouseTablesFn,
    LoadAgentSkillFn,
    PrepareComposerChartEditFn,
    ReadContentFn,
    ResolveCustomChartTypeFn,
    ResolveUrlFn,
    RunAsyncQueryFn,
    RunComposerChartQueryFn,
    RunComposerQueriesFn,
    RunComposerQueriesUntilDeadlineFn,
    RunSavedChartQueryFn,
    RunSqlChartQueryFn,
    RunSqlJobFn,
    SearchFieldValuesFn,
    SearchSemanticLayerFn,
    SqlChartSummary,
    SqlQueryRows,
    SyncDbtProjectFn,
    UpdateUserNameFn,
    ValidateContentFn,
    WarehouseColumn,
} from '../ai/types/aiAgentDependencies';
import {
    assertAgentKeepsChartMerge,
    assertAgentKeepsDocumentMerges,
} from '../ai/utils/agentMergeGuard';
import { AiAgentContentValidation } from '../ai/utils/AiAgentContentValidation';
import { assertComposerApiNodesInScope } from '../ai/utils/composerApiScope';
import { readWithContentTypeFallback } from '../ai/utils/contentTypeFallback';
import {
    expandMetricsWithPopAdditionalMetrics,
    populateCustomMetricsSQL,
} from '../ai/utils/populateCustomMetricsSQL';
import { getExploreRequiredFilters } from '../ai/utils/requiredFilters';
import {
    filterWarehouseCatalogToScope,
    findSqlScopeViolations,
    findWarehouseTableScopeViolation,
    formatSqlScopeError,
    formatWarehouseTableScopeError,
} from '../ai/utils/sqlScope';
import { truncateMiddle } from '../ai/utils/truncation';
import { findAiDeepResearchRunDocuments } from '../AiDeepResearchService/runDocument';
import type {
    AppGenerateService,
    DataAppReadSource,
} from '../AppGenerateService/AppGenerateService';
import { getProjectCapabilityScope } from '../projectCapabilityScope';
import type { SchedulerAiAugmentationService } from '../SchedulerAiAugmentationService/SchedulerAiAugmentationService';
import {
    findUnlinkedConnectionMentions,
    planConnectionLinks,
} from './dataAppConnections';
import type {
    DataAppRead,
    DataAppReadDataReferences,
    DataAppReadExploreReferences,
} from './dataAppRead';

type AgentListContentResult = Awaited<ReturnType<ListContentFn>>;
type AgentListContentItem = AgentListContentResult['items'][number];
type ProjectSpace = Awaited<ReturnType<ProjectService['getSpaces']>>[number];
type ContentAsCodeType = Parameters<ValidateContentFn>[0]['type'];
type SearchContentResult = Awaited<
    ReturnType<SearchService['findContent']>
>['content'][number];

// A failed node's error, e.g. a Python traceback, as the model sees it.
const COMPOSER_NODE_ERROR_MAX_CHARS = 4096;

const composerChartChangedWhileWaiting = (slug: string) =>
    `Fusion query "${slug}" changed while this edit waited, so it was not saved. Read it again and reapply the change.`;

/** What an agent edit of a space-owned composer chart writes. */
type SpaceComposerChartEdit = {
    composerChartUuid: UUID;
    write: 'version' | 'rename' | 'none';
    targetSpaceUuid: UUID | null;
    /** As read, so a rename or move while approval waits is not overwritten. */
    read: Pick<ComposerChartAsCode, 'name' | 'description' | 'spaceSlug'>;
};
const WAREHOUSE_COLUMNS_TTL_SECONDS = 10 * 60;
const MAX_KEPT_TABLE_COLUMNS = 20_000;

const isDataAppSearchResult = (
    item: SearchContentResult,
): item is Extract<SearchContentResult, { contentType: 'data_app' }> =>
    item.contentType === 'data_app';

const CONTENT_AS_CODE_TYPE_LABELS = {
    dashboard: 'Dashboard',
    chart: 'Chart',
    sql_chart: 'SQL chart',
} as const satisfies Record<ContentAsCodeType, string>;

export const SQL_CHART_SAVE_PERMISSION_MESSAGE =
    'You do not have the SQL chart save permission (manage custom SQL) in this project, so SQL charts cannot be saved. Do not retry; ask the user to get this permission or save a chart built from an explore instead.';

const COMPOSER_CHART_SQL_DISABLED_MESSAGE =
    'Adding warehouse SQL to a fusion query needs SQL mode, which is not enabled for this agent. Do not retry; change the chart without new SQL, or ask an admin to enable SQL mode.';

const READ_ONLY_SPACE_MESSAGE =
    'This space is read-only for this agent. Save the content to one of its writable spaces instead.';

export type AiAgentToolsSource = 'ai_agent' | 'mcp';

type BoundResource = {
    type: AiThreadBinding['type'];
    uuid: string;
    slug: string;
};

export type AiAgentToolsRuntimeContext = {
    user: SessionUser;
    account: Account;
    isEmbedActor: boolean;
    organizationUuid: string;
    projectUuid: string;
    source: AiAgentToolsSource;
    enableDocuments?: boolean;
    catalogSearchContext: CatalogSearchContext;
    defaultQueryExecutionContext: QueryExecutionContext;
    querySurface: QuerySurface;
    tags: string[] | null;
    spaceAccess: string[] | null;
    /** Spaces in spaceAccess the agent may read but never create or update content in. */
    readOnlySpaceUuids: string[];
    /** Resource the thread is bound to; writes are limited to it. Null outside bound threads. */
    threadBinding: AiThreadBinding | null;
    sqlScope?: AgentSqlScope | null;
    userAttributeOverrides?: UserAttributeValueMap;
    /** Replaces the actor's intrinsic attributes (e.g. an embed viewer's email). */
    intrinsicUserAttributeOverrides?: IntrinsicUserAttributes | null;
    agentUuid?: string;
    threadUuid?: string;
    promptUuid?: string;
    onWarehouseQuery?: () => void | Promise<void>;
    queryResultsExpirationMs?: number;
    enableRuntimeCache?: boolean;
    invalidateQueryCache?: boolean;
};

export type McpRuntimeSuccess<TData> = {
    status: 'success';
    data: TData;
};

export type McpRuntimeError = {
    status: 'error';
    error: unknown;
};

export type McpRuntimeResult<TData> =
    | McpRuntimeSuccess<TData>
    | McpRuntimeError;

export const unwrapMcpRuntimeResult = <TData>(
    result: McpRuntimeResult<TData>,
): TData => {
    if (result.status === 'error') {
        throw result.error;
    }
    return result.data;
};

type FindExploresRuntimeResult = Awaited<ReturnType<FindExploresFn>>;

type FindFieldsRuntimeResult = Awaited<ReturnType<FindFieldsFn>>;

type GetExploreRuntimeResult = Awaited<ReturnType<GetExploreFn>>;

export type AiAgentToolsRuntime = {
    recordSqlChartRefusal: (
        action: 'create' | 'update',
        reasonCode: string,
    ) => Promise<void>;
    listExplores: ListExploresFn;
    getProjectParameterDefinitions: () => Promise<ParameterDefinitions>;
    getQueryTimezone: () => Promise<string>;
    getExplore: GetExploreFn;
    findExplores: FindExploresFn;
    listCustomChartTypes: ListCustomChartTypesFn;
    findCustomChartTypes: FindCustomChartTypesFn;
    resolveCustomChartType: ResolveCustomChartTypeFn;
    getVerifiedFieldUsage: GetVerifiedFieldUsageFn;
    findFields: FindFieldsFn;
    findContent: FindContentFn;
    searchFieldValues: SearchFieldValuesFn;
    searchSemanticLayer: SearchSemanticLayerFn;
    analyzeFieldImpact: AnalyzeFieldImpactFn;
    syncDbtProject: SyncDbtProjectFn;
    runAsyncQuery: RunAsyncQueryFn;
    runSavedChartQuery: RunSavedChartQueryFn;
    runSqlChartQuery: RunSqlChartQueryFn;
    runComposerChartQuery: RunComposerChartQueryFn;
    runSqlJob: RunSqlJobFn;
    runComposerQueries: RunComposerQueriesFn;
    runComposerQueriesUntilDeadline: RunComposerQueriesUntilDeadlineFn;
    listWarehouseTables: ListWarehouseTablesFn;
    describeWarehouseTable: DescribeWarehouseTableFn;
    listWarehouseColumns: ListWarehouseColumnsFn;
    listContent: ListContentFn;
    getDashboardCharts: GetDashboardChartsFn;
    readContent: ReadContentFn;
    resolveUrl: ResolveUrlFn;
    editContent: EditContentFn;
    createContent: CreateContentFn;
    createScheduledDelivery: CreateScheduledDeliveryFn;
    updateUserName: UpdateUserNameFn;
    generateDataApp: GenerateDataAppFn;
    iterateDataApp: IterateDataAppFn;
    listDataAppThemes: ListDataAppThemesFn;
    listDataAppConnections: ListDataAppConnectionsFn;
    validateContent: ValidateContentFn;
    listKnowledgeDocuments: ListKnowledgeDocumentsFn;
    getKnowledgeDocumentContent: (args: {
        documentUuid: string;
    }) => ReturnType<
        import('../ai/types/aiAgentDependencies').GetKnowledgeDocumentContentFn
    >;
    getSavedChart: GetSavedChartFn;
    getSqlChart: GetSqlChartFn;
    getComposerChart: GetComposerChartFn;
    prepareComposerChartEdit: PrepareComposerChartEditFn;
    listProjects: ListProjectsFn;
    getProjectInfo: GetProjectInfoFn;
    loadSkill: LoadAgentSkillFn;
};

const AGENT_RUNTIME_TOOL_NAMES = {
    recordSqlChartRefusal: null,
    listExplores: 'findExplores',
    getProjectParameterDefinitions: 'getProjectInfo',
    getQueryTimezone: 'getProjectInfo',
    getExplore: 'findExplores',
    findExplores: 'findExplores',
    listCustomChartTypes: 'findCustomChartTypes',
    findCustomChartTypes: 'findCustomChartTypes',
    resolveCustomChartType: 'findCustomChartTypes',
    getVerifiedFieldUsage: 'findFields',
    findFields: 'findFields',
    findContent: 'findContent',
    searchFieldValues: 'searchFieldValues',
    searchSemanticLayer: 'searchSemanticLayer',
    analyzeFieldImpact: 'analyzeFieldImpact',
    syncDbtProject: 'syncDbtProject',
    runAsyncQuery: 'runQuery',
    runSavedChartQuery: 'runSavedChart',
    runSqlChartQuery: 'runSql',
    runComposerChartQuery: 'runContentQuery',
    runSqlJob: 'runSql',
    runComposerQueries: 'query',
    runComposerQueriesUntilDeadline: 'query',
    listWarehouseTables: 'listWarehouseTables',
    describeWarehouseTable: 'describeWarehouseTable',
    listWarehouseColumns: 'grepWarehouseColumns',
    listContent: 'listContent',
    getDashboardCharts: 'getDashboardCharts',
    readContent: 'readContent',
    resolveUrl: 'resolveUrl',
    editContent: 'editContent',
    createContent: 'createContent',
    createScheduledDelivery: 'createScheduledDelivery',
    updateUserName: 'updateUserName',
    generateDataApp: 'generateDataApp',
    iterateDataApp: 'iterateDataApp',
    listDataAppThemes: 'listDataAppThemes',
    listDataAppConnections: 'listDataAppConnections',
    validateContent: null,
    listKnowledgeDocuments: 'listKnowledgeDocuments',
    getKnowledgeDocumentContent: 'getKnowledgeDocumentContent',
    getSavedChart: 'readContent',
    getSqlChart: 'readContent',
    getComposerChart: 'readContent',
    prepareComposerChartEdit: 'editContent',
    listProjects: 'listProjects',
    getProjectInfo: 'getProjectInfo',
    loadSkill: 'loadSkill',
} satisfies Record<keyof AiAgentToolsRuntime, AgentToolName | null>;

export type CreateCustomChartTypeFn = (args: {
    name: string;
    prompt: string;
    themeSlug: string | null;
    vizContext: AppVizBuildContext | null;
}) => Promise<{ appUuid: string; slug: string; version: number }>;

export type IterateCustomChartTypeFn = (args: {
    slug: string;
    prompt: string;
    themeSlug: string | null;
    vizContext: AppVizBuildContext | null;
}) => Promise<{ appUuid: string; slug: string; version: number; name: string }>;

export type SearchCustomChartTypesFn = (
    args: { query: string } | { slug: string },
) => Promise<McpCustomChartType[]>;

export type ListCustomChartTypesPageFn = (args: { page: number }) => Promise<{
    output: McpListCustomChartTypesOutput;
    /** Rows on this page dropped because their stored viz_schema failed validation. */
    skippedOnPage: number;
}>;

export type McpAiAgentToolsRuntime = Omit<
    AiAgentToolsRuntime,
    'getExplore' | 'findExplores' | 'findFields' | 'updateUserName'
> & {
    getDataAppBuildStatus: GetDataAppBuildStatusFn;
    createCustomChartType: CreateCustomChartTypeFn;
    iterateCustomChartType: IterateCustomChartTypeFn;
    searchCustomChartTypes: SearchCustomChartTypesFn;
    listCustomChartTypesPage: ListCustomChartTypesPageFn;
    createDocumentContent: (content: unknown) => Promise<DocumentContentResult>;
    readDocumentContent: (
        slug: string,
        chartId: string | null,
    ) => Promise<DocumentContentResult>;
    editDocumentContent: (
        slug: string,
        edit: unknown,
    ) => Promise<DocumentContentResult>;
    getExplore: (
        args: Parameters<GetExploreFn>[0],
    ) => Promise<McpRuntimeResult<GetExploreRuntimeResult>>;
    findExplores: (
        args: Parameters<FindExploresFn>[0],
    ) => Promise<McpRuntimeResult<FindExploresRuntimeResult>>;
    findFields: (
        args: Parameters<FindFieldsFn>[0],
    ) => Promise<McpRuntimeResult<FindFieldsRuntimeResult>>;
};

type BuiltInSkillsClient = Pick<
    typeof BuiltInSkills,
    | 'getAiAgentSkills'
    | 'getAiAgentSkill'
    | 'listSkillToolReferences'
    | 'readSkillTool'
    | 'readSkillToolResource'
    | 'listMcpResources'
    | 'getMcpResourceBody'
>;

type AiAgentToolsServiceDependencies = {
    agentPermissionService: Pick<
        AgentPermissionService,
        'loadRequest' | 'assertOperationWithRequest'
    >;
    agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;
    builtInSkills: BuiltInSkillsClient;
    appModel: AppModel;
    projectModel: ProjectModel;
    projectParametersModel: ProjectParametersModel;
    projectService: ProjectService;
    jobModel: JobModel;
    userAttributesModel: UserAttributesModel;
    asyncQueryService: AsyncQueryService;
    querySourceService: QuerySourceService;
    catalogService: CatalogService;
    contentVerificationModel: ContentVerificationModel;
    searchModel: SearchModel;
    searchService: SearchService;
    spaceService: SpaceService;
    spacePermissionService: SpacePermissionService;
    spaceModel: SpaceModel;
    dashboardService: DashboardService;
    dashboardModel: DashboardModel;
    savedChartService: SavedChartService;
    savedSqlService: SavedSqlService;
    composerChartService: Pick<
        ComposerChartService,
        | 'get'
        | 'create'
        | 'runWithSavedDashboardState'
        | 'runChart'
        | 'isEnabled'
        | 'preflightPipeline'
        | 'preflightCreate'
        | 'preflightSpaceChartEdit'
        | 'preflightWrite'
        | 'update'
        | 'moveToSpace'
        | 'getDashboardsShowing'
        | 'writeFromCode'
    >;
    savedChartModel: SavedChartModel;
    coderService: CoderService;
    contentService: ContentService;
    documentService: DocumentService;
    appGenerateService: AppGenerateService;
    organizationDesignModel: Pick<
        OrganizationDesignModel,
        'listByOrganization' | 'findByIdOrSlug'
    >;
    aiAgentContentValidation: AiAgentContentValidation;
    projectContextModel: ProjectContextModel;
    aiAgentDocumentModel: AiAgentDocumentModel;
    aiDeepResearchRunModel: AiDeepResearchRunModel;
    aiAgentModel: Pick<
        AiAgentModel,
        | 'findToolResultsByToolCallIds'
        | 'getAgent'
        | 'findThreadDashboardRuntimeOverrides'
        | 'listComposerQueryNodes'
        | 'findComposerQueryNodeColumns'
        | 'useComposerSession'
    >;
    featureFlagService: FeatureFlagService;
    featureFlagModel: Pick<FeatureFlagModel, 'getDisabledLiveIntegrations'>;
    shareService: ShareService;
    userService: UserService;
    // Lazy to break the construction cycle: schedulerAiAugmentationService →
    // aiAgentService → aiAgentToolsService.
    getSchedulerAiAugmentationService: () => SchedulerAiAugmentationService;
    lightdashConfig: {
        siteUrl: string;
        ai: { copilot: { maxQueryLimit: number } };
    };
};

export class AiAgentToolsService extends BaseService {
    private readonly agentPermissionService: AiAgentToolsServiceDependencies['agentPermissionService'];
    private readonly agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;

    private readonly runtimePromiseCache = new WeakMap<
        AiAgentToolsRuntimeContext,
        Map<string, Promise<unknown>>
    >();

    // Kept in this process only: another instance reads the warehouse again.
    private readonly warehouseColumns = new NodeCache({
        stdTTL: WAREHOUSE_COLUMNS_TTL_SECONDS,
        useClones: false,
    });

    private readonly appModel: AppModel;

    private readonly projectModel: ProjectModel;

    private readonly projectParametersModel: ProjectParametersModel;

    private readonly projectService: ProjectService;

    private readonly jobModel: JobModel;

    private readonly userAttributesModel: UserAttributesModel;

    private readonly asyncQueryService: AsyncQueryService;

    private readonly querySourceService: QuerySourceService;

    private readonly catalogService: CatalogService;

    private readonly contentVerificationModel: ContentVerificationModel;

    private readonly searchModel: SearchModel;

    private readonly searchService: SearchService;

    private readonly spaceService: SpaceService;

    private readonly spacePermissionService: SpacePermissionService;

    private readonly spaceModel: SpaceModel;

    private readonly dashboardService: DashboardService;

    private readonly dashboardModel: DashboardModel;

    private readonly savedChartService: SavedChartService;

    private readonly savedSqlService: SavedSqlService;

    private readonly composerChartService: AiAgentToolsServiceDependencies['composerChartService'];

    private readonly savedChartModel: SavedChartModel;

    private readonly coderService: CoderService;

    private readonly contentService: ContentService;
    private readonly documentService: DocumentService;

    private readonly appGenerateService: AppGenerateService;

    private readonly organizationDesignModel: Pick<
        OrganizationDesignModel,
        'listByOrganization' | 'findByIdOrSlug'
    >;

    private readonly aiAgentContentValidation: AiAgentContentValidation;

    private readonly aiAgentDocumentModel: AiAgentDocumentModel;

    private readonly aiDeepResearchRunModel: AiDeepResearchRunModel;

    private readonly aiAgentModel: AiAgentToolsServiceDependencies['aiAgentModel'];

    private readonly featureFlagService: FeatureFlagService;

    private readonly featureFlagModel: AiAgentToolsServiceDependencies['featureFlagModel'];

    private getRuntimeCached<T>(
        context: AiAgentToolsRuntimeContext,
        key: string,
        load: () => Promise<T>,
    ): Promise<T> {
        if (context.source !== 'ai_agent' || !context.enableRuntimeCache)
            return load();
        let cache = this.runtimePromiseCache.get(context);
        if (!cache) {
            cache = new Map();
            this.runtimePromiseCache.set(context, cache);
        }
        const cached = cache.get(key);
        if (cached) return cached as Promise<T>;
        const pending = load().catch((error) => {
            if (cache?.get(key) === pending) cache.delete(key);
            throw error;
        });
        cache.set(key, pending);
        return pending;
    }

    private readonly shareService: ShareService;

    private readonly userService: UserService;

    private readonly getSchedulerAiAugmentationService: () => SchedulerAiAugmentationService;

    private readonly lightdashConfig: AiAgentToolsServiceDependencies['lightdashConfig'];

    private readonly builtInSkills: BuiltInSkillsClient;

    listAgentSkills() {
        return this.builtInSkills.getAiAgentSkills();
    }

    loadAgentSkill(name: string) {
        return this.builtInSkills.getAiAgentSkill(name);
    }

    listMcpSkills() {
        return this.builtInSkills.listSkillToolReferences();
    }

    loadMcpSkill(name: string) {
        return this.builtInSkills.readSkillTool(name);
    }

    loadMcpSkillResource(args: { name: string; path: string }) {
        return this.builtInSkills.readSkillToolResource({
            name: args.name,
            resourcePath: args.path,
        });
    }

    listMcpSkillResources() {
        return this.builtInSkills.listMcpResources();
    }

    getMcpSkillResourceBody(uri: string) {
        return this.builtInSkills.getMcpResourceBody(uri);
    }

    constructor({
        agentPermissionService,
        agentActionLogModel,
        builtInSkills,
        appModel,
        projectModel,
        projectParametersModel,
        projectService,
        jobModel,
        userAttributesModel,
        asyncQueryService,
        querySourceService,
        catalogService,
        contentVerificationModel,
        searchModel,
        searchService,
        spaceService,
        spacePermissionService,
        spaceModel,
        dashboardService,
        dashboardModel,
        savedChartService,
        savedSqlService,
        composerChartService,
        savedChartModel,
        coderService,
        contentService,
        documentService,
        appGenerateService,
        organizationDesignModel,
        aiAgentContentValidation,
        aiAgentDocumentModel,
        aiDeepResearchRunModel,
        aiAgentModel,
        featureFlagService,
        featureFlagModel,
        shareService,
        userService,
        getSchedulerAiAugmentationService,
        lightdashConfig,
    }: AiAgentToolsServiceDependencies) {
        super();
        this.agentPermissionService = agentPermissionService;
        this.agentActionLogModel = agentActionLogModel;
        this.builtInSkills = builtInSkills;
        this.appModel = appModel;
        this.projectModel = projectModel;
        this.projectParametersModel = projectParametersModel;
        this.projectService = projectService;
        this.jobModel = jobModel;
        this.userAttributesModel = userAttributesModel;
        this.asyncQueryService = asyncQueryService;
        this.querySourceService = querySourceService;
        this.catalogService = catalogService;
        this.contentVerificationModel = contentVerificationModel;
        this.searchModel = searchModel;
        this.searchService = searchService;
        this.spaceService = spaceService;
        this.spacePermissionService = spacePermissionService;
        this.spaceModel = spaceModel;
        this.dashboardService = dashboardService;
        this.dashboardModel = dashboardModel;
        this.savedChartService = savedChartService;
        this.savedSqlService = savedSqlService;
        this.composerChartService = composerChartService;
        this.savedChartModel = savedChartModel;
        this.coderService = coderService;
        this.contentService = contentService;
        this.documentService = documentService;
        this.appGenerateService = appGenerateService;
        this.organizationDesignModel = organizationDesignModel;
        this.aiAgentContentValidation = aiAgentContentValidation;
        this.aiAgentDocumentModel = aiAgentDocumentModel;
        this.aiDeepResearchRunModel = aiDeepResearchRunModel;
        this.aiAgentModel = aiAgentModel;
        this.featureFlagService = featureFlagService;
        this.featureFlagModel = featureFlagModel;
        this.shareService = shareService;
        this.userService = userService;
        this.getSchedulerAiAugmentationService =
            getSchedulerAiAugmentationService;
        this.lightdashConfig = lightdashConfig;
    }

    async getAvailableExplores({
        user,
        projectUuid,
        availableTags,
        userAttributeOverrides,
        exploreNames,
    }: {
        user: SessionUser;
        projectUuid: string;
        availableTags: string[] | null;
        userAttributeOverrides?: UserAttributeValueMap;
        exploreNames?: string[];
    }) {
        return wrapSentryTransaction(
            'AiAgentTools.getAvailableExplores',
            { projectUuid, availableTags, exploreNames },
            async () => {
                const { organizationUuid } = user;
                if (!organizationUuid) {
                    throw new ForbiddenError('Organization not found');
                }

                const [
                    dbAttributes,
                    { tableSelection },
                    liveExplores,
                    inDevelopment,
                    disabledIntegrations,
                ] = await Promise.all([
                    this.userAttributesModel.getAttributeValuesForOrgMember({
                        organizationUuid,
                        userUuid: user.userUuid,
                    }),
                    this.projectModel.getTablesConfiguration(projectUuid),
                    this.projectModel.findExploresFromCache(
                        projectUuid,
                        'name',
                        exploreNames,
                    ),
                    developmentView
                        .getStore()
                        ?.findExplores(fromSession(user), projectUuid) ?? null,
                    this.featureFlagModel.getDisabledLiveIntegrations(
                        organizationUuid,
                    ),
                ]);
                const userAttributes = mergeUserAttributes(
                    dbAttributes,
                    userAttributeOverrides,
                );
                // In the development view the person's own unpublished models are read over the live ones.
                const cachedExplores = inDevelopment
                    ? [
                          ...Object.values(liveExplores).filter(
                              ({ name }) => !inDevelopment.has(name),
                          ),
                          ...[...inDevelopment].flatMap(([name, explore]) =>
                              explore &&
                              (!exploreNames || exploreNames.includes(name))
                                  ? [explore]
                                  : [],
                          ),
                      ]
                    : Object.values(liveExplores);

                return cachedExplores
                    .filter(
                        (explore): explore is Explore =>
                            !isExploreError(explore),
                    )
                    .filter(
                        (explore) =>
                            !isExploreOfDisabledLiveIntegration(
                                explore,
                                disabledIntegrations,
                            ),
                    )
                    .filter((explore) =>
                        // Pre-aggregate explores follow their source explore's selection
                        isExploreIncludedInTableSelection(
                            {
                                name:
                                    explore.preAggregateSource
                                        ?.sourceExploreName ?? explore.name,
                                tags: explore.tags,
                                type: explore.type,
                            },
                            tableSelection,
                        ),
                    )
                    .filter((explore) =>
                        doesExploreMatchRequiredAttributes(
                            explore.tables[explore.baseTable]
                                .requiredAttributes,
                            explore.tables[explore.baseTable].anyAttributes,
                            userAttributes,
                        ),
                    )
                    .map((explore) =>
                        getFilteredExplore(explore, userAttributes),
                    )
                    .map((explore) =>
                        filterExploreByTags({
                            explore,
                            availableTags,
                        }),
                    )
                    .filter((explore): explore is Explore => !!explore);
            },
        );
    }

    async getExplore({
        user,
        projectUuid,
        availableTags,
        exploreName,
        userAttributeOverrides,
    }: {
        user: SessionUser;
        projectUuid: string;
        availableTags: string[] | null;
        exploreName: string;
        userAttributeOverrides?: UserAttributeValueMap;
    }) {
        const [explore] = await this.getAvailableExplores({
            user,
            projectUuid,
            availableTags,
            userAttributeOverrides,
            exploreNames: [exploreName],
        });
        if (!explore) {
            throw new NotFoundError(
                `Explore "${exploreName}" is not available. It may not exist, or the project's Tables configuration, user attributes or agent tags may hide it. Do not retry this explore: choose one from the available explores.`,
            );
        }
        return explore;
    }

    private async assertToolEffectAllowed(
        context: AiAgentToolsRuntimeContext,
        key: AgentToolEffect,
    ): Promise<void> {
        if (
            context.source === 'mcp' &&
            !mcpAgentPermissionsApply(context.account.authentication.type)
        )
            return;
        const request = await this.agentPermissionService.loadRequest(
            context.organizationUuid,
        );
        if (request.enforcementMode === 'off') return;
        assertRegisteredAccount(context.account);
        await this.agentPermissionService.assertOperationWithRequest({
            request,
            operation: {
                account: context.account,
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
                kind: 'tool_effect',
                key,
                surface:
                    agentExecutionContext.getStore()?.surface ??
                    (context.source === 'mcp'
                        ? AgentActorSurface.MCP
                        : AgentActorSurface.IN_APP_AGENT),
            },
        });
    }

    private withAgentRuntimePermissions(
        runtime: AiAgentToolsRuntime,
        context: AiAgentToolsRuntimeContext,
    ): AiAgentToolsRuntime {
        return Object.fromEntries(
            Object.entries(runtime).map(([name, execute]) => {
                const key =
                    AGENT_RUNTIME_TOOL_NAMES[name as keyof AiAgentToolsRuntime];
                if (key === null) return [name, execute];
                return [
                    name,
                    async (...args: unknown[]) => {
                        const request =
                            await this.agentPermissionService.loadRequest(
                                context.organizationUuid,
                            );
                        if (request.enforcementMode !== 'off') {
                            assertRegisteredAccount(context.account);
                            await this.agentPermissionService.assertOperationWithRequest(
                                {
                                    request,
                                    operation: {
                                        account: context.account,
                                        organizationUuid:
                                            context.organizationUuid,
                                        projectUuid: context.projectUuid,
                                        kind: 'agent_tool',
                                        key,
                                        surface:
                                            agentExecutionContext.getStore()
                                                ?.surface ??
                                            AgentActorSurface.IN_APP_AGENT,
                                    },
                                },
                            );
                        }
                        return (
                            execute as (...input: unknown[]) => Promise<unknown>
                        )(...args);
                    },
                ];
            }),
        ) as AiAgentToolsRuntime;
    }

    createRuntime(
        context: AiAgentToolsRuntimeContext & { source: 'mcp' },
    ): McpAiAgentToolsRuntime;
    createRuntime(
        context: AiAgentToolsRuntimeContext & { source: 'ai_agent' },
    ): AiAgentToolsRuntime;
    createRuntime(
        context: AiAgentToolsRuntimeContext,
    ): AiAgentToolsRuntime | McpAiAgentToolsRuntime {
        const runtime: Omit<AiAgentToolsRuntime, 'updateUserName'> = {
            recordSqlChartRefusal: (action, reasonCode) =>
                this.recordRefusal(
                    context,
                    'sql_chart',
                    action,
                    'sql_approval',
                    reasonCode,
                ),
            generateDataApp: (args) =>
                this.withWriteRefusal(context, 'app', 'create', () =>
                    this.generateDataApp(context, args),
                ),
            iterateDataApp: (args) =>
                this.withWriteRefusal(context, 'app', 'update', () =>
                    this.iterateDataApp(context, args),
                ),
            listDataAppThemes: () => this.listDataAppThemes(context),
            listDataAppConnections: (args) =>
                this.listDataAppConnections(context, args),
            listExplores: () => this.listExplores(context),
            getProjectParameterDefinitions: () =>
                this.getProjectParameterDefinitions(context),
            getQueryTimezone: () =>
                this.projectService.getQueryTimezoneForProject(
                    context.projectUuid,
                ),
            getExplore: (args) => this.getExploreForRuntime(context, args),
            findExplores: (args) => this.findExplores(context, args),
            listCustomChartTypes: () => this.listCustomChartTypes(context),
            findCustomChartTypes: (args) =>
                this.findCustomChartTypes(context, args),
            resolveCustomChartType: (slug) =>
                this.resolveCustomChartType(context, slug),
            getVerifiedFieldUsage: () => this.getVerifiedFieldUsage(context),
            findFields: (args) => this.findFields(context, args),
            findContent: (args) => this.findContent(context, args),
            searchFieldValues: (args) => this.searchFieldValues(context, args),
            searchSemanticLayer: (args) =>
                this.searchSemanticLayer(context, args),
            analyzeFieldImpact: (args) =>
                this.analyzeFieldImpact(context, args),
            syncDbtProject: (args) =>
                this.withWriteRefusal(
                    context,
                    'project_compile',
                    'enqueue',
                    () => this.syncDbtProject(context, args),
                ),
            runAsyncQuery: (
                metricQuery,
                additionalMetrics,
                parameters,
                abortSignal,
                reuseQueryUuid,
            ) =>
                this.runAsyncQuery(
                    context,
                    metricQuery,
                    additionalMetrics,
                    parameters,
                    abortSignal,
                    reuseQueryUuid,
                ),
            runSavedChartQuery: (args) =>
                this.runSavedChartQuery(context, args),
            runSqlJob: (args) => this.runSqlJob(context, args),
            runSqlChartQuery: (args) => this.runSqlChartQuery(context, args),
            runComposerChartQuery: (args) =>
                this.runComposerChartQuery(context, args),
            runComposerQueries: async (args) => {
                const run = await this.runComposerQueries(context, {
                    ...args,
                    deadlineMs: Date.now() + 5 * 60 * 1000,
                    timeoutMessage: 'Pipeline timed out after 5 minutes.',
                });
                if (run.status === 'running') {
                    throw new UnexpectedServerError(
                        'Pipeline returned running after its timeout',
                    );
                }
                return run;
            },
            runComposerQueriesUntilDeadline: (args) =>
                this.runComposerQueries(context, args),
            listWarehouseTables: (queryContext) =>
                this.listWarehouseTables(context, queryContext),
            describeWarehouseTable: (args) =>
                this.describeWarehouseTable(context, args),
            listWarehouseColumns: (args) =>
                this.listWarehouseColumns(context, args),
            listContent: (args) => this.listContent(context, args),
            getDashboardCharts: (args) =>
                this.getDashboardCharts(context, args),
            readContent: (args) => this.readContent(context, args),
            resolveUrl: (args) => this.resolveUrl(context, args),
            editContent: (args) =>
                this.withWriteRefusal(context, 'content', 'update', () =>
                    this.editContent(context, args),
                ),
            createContent: (args) =>
                this.withWriteRefusal(context, 'content', 'create', () =>
                    this.createContent(context, args),
                ),
            createScheduledDelivery: (args) =>
                this.withWriteRefusal(context, 'scheduler', 'create', () =>
                    this.createScheduledDelivery(context, args),
                ),
            validateContent: (args) => this.validateContent(args),
            listKnowledgeDocuments: () => this.listKnowledgeDocuments(context),
            getKnowledgeDocumentContent: (args) =>
                this.getKnowledgeDocumentContent(context, args),
            getSavedChart: (chartUuid) =>
                this.getSavedChartForRuntime(context, chartUuid),
            getSqlChart: (slug) => this.getSqlChartForRuntime(context, slug),
            prepareComposerChartEdit: (args) =>
                this.prepareComposerChartEdit(context, args).then(
                    ({ sqlNodes }) => ({ sqlNodes }),
                ),
            getComposerChart: (args) =>
                this.getComposerChartForRuntime(context, args).then(
                    ({ summary }) => summary,
                ),
            listProjects: () => this.listProjects(context),
            getProjectInfo: () => this.getProjectInfo(context),
            loadSkill: (name) => this.loadAgentSkill(name),
        };

        return context.source === 'mcp'
            ? this.withMcpRuntimeResults(runtime, context)
            : this.withAgentRuntimePermissions(
                  {
                      ...runtime,
                      updateUserName: (args) =>
                          this.withWriteRefusal(context, 'user', 'update', () =>
                              this.updateUserName(context, args),
                          ),
                  },
                  context,
              );
    }

    private withMcpRuntimeResults(
        runtime: Omit<AiAgentToolsRuntime, 'updateUserName'>,
        context: AiAgentToolsRuntimeContext,
    ): McpAiAgentToolsRuntime {
        return {
            ...runtime,
            getDataAppBuildStatus: (args) =>
                this.getDataAppBuildStatus(context, args),
            createCustomChartType: (args) =>
                this.withWriteRefusal(context, 'app', 'create', () =>
                    this.createCustomChartType(context, args),
                ),
            iterateCustomChartType: (args) =>
                this.withWriteRefusal(context, 'app', 'update', () =>
                    this.iterateCustomChartType(context, args),
                ),
            searchCustomChartTypes: (args) =>
                this.searchCustomChartTypes(context, args),
            listCustomChartTypesPage: (args) =>
                this.listCustomChartTypesPage(context, args),
            createDocumentContent: (content) =>
                this.withWriteRefusal(context, 'document', 'create', () =>
                    this.createDocumentContent(context, content),
                ),
            readDocumentContent: (slug, chartId) =>
                this.readDocumentContent(context, slug, chartId),
            editDocumentContent: (slug, edit) =>
                this.withWriteRefusal(context, 'document', 'update', () =>
                    this.editDocumentContent(context, slug, edit),
                ),
            getExplore: this.withMcpRuntimeResult(
                'get_explore',
                runtime.getExplore,
            ),
            findExplores: this.withMcpRuntimeResult(
                'find_explores',
                runtime.findExplores,
            ),
            findFields: this.withMcpRuntimeResult(
                'find_fields',
                runtime.findFields,
            ),
        };
    }

    /** Tools reserved for a registered account acting directly. */
    private async assertRegisteredToolActor(
        context: AiAgentToolsRuntimeContext,
        objectType: string,
        action: string,
        message: string,
    ): Promise<void> {
        if (context.isEmbedActor) {
            await this.recordRefusal(
                context,
                objectType,
                action,
                'agent_scope',
                'embed_actor_forbidden',
            );
            throw new ForbiddenError(message);
        }
        assertRegisteredAccount(context.account);
    }

    private recordRefusal(
        context: AiAgentToolsRuntimeContext,
        objectType: string,
        action: string,
        policyLayer: 'casl' | 'agent_scope' | 'sql_approval',
        reasonCode: string,
        error?: object,
        objectUuid: string | null = null,
    ) {
        return recordAgentRefusal({
            model: this.agentActionLogModel,
            userUuid: context.user.userUuid,
            organizationUuid: context.organizationUuid,
            projectUuid: context.projectUuid,
            objectType,
            objectUuid,
            action,
            policyLayer,
            reasonCode,
            error,
        });
    }

    private async withWriteRefusal<T>(
        context: AiAgentToolsRuntimeContext,
        objectType: string,
        action: string,
        run: () => Promise<T>,
    ): Promise<T> {
        try {
            return await run();
        } catch (error) {
            if (isAgentActionForbiddenError(error)) {
                await this.recordRefusal(
                    context,
                    objectType,
                    action,
                    'casl',
                    'content_write_forbidden',
                    error,
                );
            }
            throw error;
        }
    }

    private withMcpRuntimeResult<TArgs extends unknown[], TData>(
        toolName: string,
        run: (...args: TArgs) => Promise<TData>,
    ) {
        return (...args: TArgs) =>
            this.runMcpRuntimeTool(toolName, () => run(...args));
    }

    private async runMcpRuntimeTool<TData>(
        toolName: string,
        getData: () => Promise<TData>,
    ): Promise<McpRuntimeResult<TData>> {
        try {
            return { status: 'success', data: await getData() };
        } catch (error) {
            const message = getErrorMessage(error);
            this.logger.error(
                `[AiAgentToolsService] Error in MCP ${toolName}: ${message}`,
                { error },
            );
            return { status: 'error', error };
        }
    }

    private listExplores(
        context: AiAgentToolsRuntimeContext,
    ): ReturnType<ListExploresFn> {
        return this.getRuntimeCached(context, 'listExplores', () =>
            this.getAvailableExplores({
                user: context.user,
                projectUuid: context.projectUuid,
                availableTags: context.tags,
                userAttributeOverrides: context.userAttributeOverrides,
            }),
        );
    }

    private async getProjectParameterDefinitions(
        context: AiAgentToolsRuntimeContext,
    ): Promise<ParameterDefinitions> {
        return this.getRuntimeCached(context, 'projectParameters', async () => {
            const projectParameters = await this.projectParametersModel.find(
                context.projectUuid,
            );
            return Object.fromEntries(
                projectParameters.map((parameter) => [
                    parameter.name,
                    {
                        ...parameter.config,
                        type: parameter.config.type ?? 'string',
                    },
                ]),
            );
        });
    }

    private getExploreForRuntime(
        context: AiAgentToolsRuntimeContext,
        { table }: Parameters<GetExploreFn>[0],
    ): ReturnType<GetExploreFn> {
        return this.getExplore({
            user: context.user,
            projectUuid: context.projectUuid,
            availableTags: context.tags,
            exploreName: table,
            userAttributeOverrides: context.userAttributeOverrides,
        });
    }

    private findExplores(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<FindExploresFn>[0],
    ): ReturnType<FindExploresFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.findExplores`,
            args,
            async () => {
                const [userAttributes, filteredExplores] = await Promise.all([
                    this.getRuntimeUserAttributes(context),
                    this.listExplores(context),
                ]);
                const filteredExploresByName = new Map(
                    filteredExplores.map((explore) => [explore.name, explore]),
                );

                const [
                    tableSearchResults,
                    fieldSearchResults,
                    verifiedFieldUsage,
                ] = await Promise.all([
                    this.catalogService.searchCatalog({
                        projectUuid: context.projectUuid,
                        userAttributes,
                        catalogSearch: {
                            searchQuery: args.searchQuery,
                            type: CatalogType.Table,
                        },
                        context: context.catalogSearchContext,
                        paginateArgs: {
                            page: 1,
                            pageSize: context.source === 'mcp' ? 15 : 10,
                        },
                        fullTextSearchOperator: 'OR',
                        filteredExplores,
                    }),
                    this.catalogService.searchCatalog({
                        projectUuid: context.projectUuid,
                        userAttributes,
                        catalogSearch: {
                            searchQuery: args.searchQuery,
                            type: CatalogType.Field,
                        },
                        context: context.catalogSearchContext,
                        paginateArgs: { page: 1, pageSize: 50 },
                        fullTextSearchOperator: 'OR',
                        filteredExplores,
                    }),
                    context.source === 'ai_agent'
                        ? this.getVerifiedFieldUsage(context)
                        : Promise.resolve(null),
                ]);

                const exploreSearchResults = tableSearchResults.data
                    .filter((item) => item.type === CatalogType.Table)
                    .map((table) => {
                        const requiredFilters = getExploreRequiredFilters(
                            filteredExploresByName.get(table.name),
                        );

                        return {
                            name: table.name,
                            label: table.label,
                            description: table.description,
                            aiHints: table.aiHints ?? undefined,
                            searchRank: table.searchRank,
                            joinedTables: table.joinedTables ?? undefined,
                            ...(requiredFilters.length > 0
                                ? { requiredFilters }
                                : {}),
                        };
                    });

                const topMatchingFields = fieldSearchResults.data
                    .filter((item) => item.type === CatalogType.Field)
                    .map((field) => ({
                        name: field.name,
                        label: field.label,
                        tableName: field.tableName,
                        fieldType: field.fieldType,
                        searchRank: field.searchRank,
                        description: field.description,
                        chartUsage: field.chartUsage ?? 0,
                        ...(verifiedFieldUsage
                            ? {
                                  verifiedChartUsage:
                                      AiAgentToolsService.lookupVerifiedChartUsage(
                                          verifiedFieldUsage,
                                          field.tableName,
                                          field.name,
                                          field.fieldType,
                                      ),
                              }
                            : {}),
                    }));

                return { exploreSearchResults, topMatchingFields };
            },
        );
    }

    // Custom chart types (data app vizs) are a project-level library, not
    // space content — agent spaceAccess deliberately does not filter them.

    // Persisted schemas may predate configOptions/colorPalette; the
    // permissive parser backfills defaults and rejects malformed rows.
    private parseCustomChartTypes(
        rows: (DbApp & { viz_schema: DataAppVizSchema })[],
    ): CustomChartType[] {
        const types: CustomChartType[] = [];
        for (const row of rows) {
            const parsed = dataAppVizSchema.safeParse(row.viz_schema);
            if (parsed.success) {
                types.push({
                    slug: row.slug,
                    name: row.name,
                    description: row.description,
                    schema: parsed.data,
                });
            } else {
                this.logger.warn(
                    `Dropping custom chart type "${row.slug}": persisted viz_schema failed validation`,
                );
            }
        }
        return types;
    }

    static readonly CUSTOM_CHART_TYPES_INLINE_LIMIT = 10;

    static readonly CUSTOM_CHART_TYPES_SEARCH_LIMIT = 10;

    private async listCustomChartTypes(
        context: AiAgentToolsRuntimeContext,
    ): ReturnType<ListCustomChartTypesFn> {
        return this.getRuntimeCached(context, 'customChartTypes', async () => {
            const { data, pagination } =
                await this.appModel.listDataAppVisualizations(
                    context.projectUuid,
                    {
                        page: 1,
                        pageSize:
                            AiAgentToolsService.CUSTOM_CHART_TYPES_INLINE_LIMIT,
                    },
                );
            const types = this.parseCustomChartTypes(data);
            return {
                types,
                totalCount: pagination?.totalResults ?? types.length,
            };
        });
    }

    private findCustomChartTypes(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<FindCustomChartTypesFn>[0],
    ): ReturnType<FindCustomChartTypesFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.findCustomChartTypes`,
            args,
            async () => {
                if ('slug' in args) {
                    const row =
                        await this.appModel.findDataAppVisualizationBySlug(
                            context.projectUuid,
                            args.slug,
                        );
                    return this.parseCustomChartTypes(row ? [row] : []);
                }
                const { data } = await this.appModel.listDataAppVisualizations(
                    context.projectUuid,
                    {
                        page: 1,
                        pageSize:
                            AiAgentToolsService.CUSTOM_CHART_TYPES_SEARCH_LIMIT,
                    },
                    args.query,
                );
                return this.parseCustomChartTypes(data);
            },
        );
    }

    /** The chart type usage gate: chart types usable and manage:Explore. */
    async canUseCustomChartTypes(context: {
        user: SessionUser;
        projectUuid: string | null;
    }): Promise<boolean> {
        return this.appGenerateService.canUseChartTypes(
            context.user,
            context.projectUuid,
        );
    }

    /** MCP chart view: a preview token for a chart type version, minted at display time. */
    async getMcpCustomChartTypePreviewToken(context: {
        user: SessionUser;
        projectUuid: string;
        dataAppVizUuid: string;
        version: number;
    }): Promise<string> {
        return this.appGenerateService.getDataAppVizPreviewToken(
            context.user,
            context.projectUuid,
            context.dataAppVizUuid,
            context.version,
            'mcp',
        );
    }

    /** MCP-only: the agent's lookups behind the gallery gate, with version and Chart Studio link. */
    private searchCustomChartTypes(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<SearchCustomChartTypesFn>[0],
    ): ReturnType<SearchCustomChartTypesFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.searchCustomChartTypes`,
            args,
            async () => {
                if (!(await this.canUseCustomChartTypes(context))) {
                    throw new ForbiddenError(
                        'You do not have permission to use chart types in this project',
                    );
                }
                const rows =
                    'slug' in args
                        ? [
                              await this.appModel.findDataAppVisualizationBySlug(
                                  context.projectUuid,
                                  args.slug,
                              ),
                          ].filter((row) => row !== undefined)
                        : (
                              await this.appModel.listDataAppVisualizations(
                                  context.projectUuid,
                                  {
                                      page: 1,
                                      pageSize:
                                          AiAgentToolsService.CUSTOM_CHART_TYPES_SEARCH_LIMIT,
                                  },
                                  args.query,
                              )
                          ).data;
                return this.toMcpCustomChartTypes(context, rows);
            },
        );
    }

    static readonly CUSTOM_CHART_TYPES_LIST_PAGE_SIZE = 10;

    /** MCP-only: browse the project's chart types newest first, behind the gallery gate. */
    private listCustomChartTypesPage(
        context: AiAgentToolsRuntimeContext,
        { page }: Parameters<ListCustomChartTypesPageFn>[0],
    ): ReturnType<ListCustomChartTypesPageFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.listCustomChartTypesPage`,
            { page },
            async () => {
                if (!(await this.canUseCustomChartTypes(context))) {
                    throw new ForbiddenError(
                        'You do not have permission to use chart types in this project',
                    );
                }
                const pageSize =
                    AiAgentToolsService.CUSTOM_CHART_TYPES_LIST_PAGE_SIZE;
                const { data, pagination } =
                    await this.appModel.listDataAppVisualizations(
                        context.projectUuid,
                        { page, pageSize },
                    );
                if (pagination === undefined) {
                    throw new UnexpectedServerError(
                        'Custom chart types page returned without pagination',
                    );
                }
                const results = this.toMcpCustomChartTypes(context, data);
                return {
                    output: {
                        pagination: {
                            page,
                            pageSize,
                            totalResults: pagination.totalResults,
                            totalPageCount: pagination.totalPageCount,
                        },
                        results,
                    },
                    skippedOnPage: data.length - results.length,
                };
            },
        );
    }

    private toMcpCustomChartTypes(
        context: AiAgentToolsRuntimeContext,
        rows: DbDataAppVizWithLatestReadyVersion[],
    ): McpCustomChartType[] {
        return rows.flatMap((row) => {
            const parsed = dataAppVizSchema.safeParse(row.viz_schema);
            if (!parsed.success) {
                this.logger.warn(
                    `Dropping custom chart type "${row.slug}": persisted viz_schema failed validation`,
                );
                return [];
            }
            return [
                {
                    slug: row.slug,
                    name: row.name,
                    description: row.description || null,
                    version: row.latest_ready_version,
                    chartStudioUrl: `${this.lightdashConfig.siteUrl}/projects/${context.projectUuid}/chart-studio/${row.slug}`,
                    vizSchema: toMcpCustomChartTypeVizSchema(parsed.data),
                },
            ];
        });
    }

    // Slug → the data needed to validate and persist an answer rendered
    // through a custom chart type. Null when the slug doesn't resolve.
    private async resolveCustomChartType(
        context: AiAgentToolsRuntimeContext,
        slug: string,
    ): ReturnType<ResolveCustomChartTypeFn> {
        const row = await this.appModel.findDataAppVisualizationBySlug(
            context.projectUuid,
            slug,
        );
        if (!row) return null;
        const version =
            await this.appModel.getLatestRenderableDataAppVizVersion(
                row.app_id,
            );
        if (!version) return null;
        const parsed = dataAppVizSchema.safeParse(version.viz_schema);
        if (!parsed.success) {
            this.logger.warn(
                `Cannot resolve custom chart type "${slug}": persisted viz_schema failed validation`,
            );
            return null;
        }
        return {
            dataAppVizUuid: row.app_id,
            name: row.name,
            dataAppVizVersion: version.version,
            schema: parsed.data,
        };
    }

    private findFields(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<FindFieldsFn>[0],
    ): ReturnType<FindFieldsFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.findFields`,
            args,
            async () =>
                Promise.all(
                    args.fieldSearchQueries.map(async (fieldSearchQuery) => {
                        try {
                            const result = await this.findField(context, {
                                table: args.table,
                                fieldSearchQuery,
                                page: args.page,
                                pageSize: args.pageSize,
                                explore: args.explore,
                            });
                            return {
                                status: 'success',
                                searchQuery: fieldSearchQuery.label,
                                ...result,
                            };
                        } catch (error) {
                            return {
                                status: 'error',
                                searchQuery: fieldSearchQuery.label,
                                error: getErrorMessage(error),
                            };
                        }
                    }),
                ),
        );
    }

    private findField(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<FindFieldFn>[0],
    ): ReturnType<FindFieldFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.findField`,
            args,
            async () => {
                const { data: catalogItems, pagination } =
                    await this.catalogService.searchCatalog({
                        projectUuid: context.projectUuid,
                        catalogSearch: {
                            type: CatalogType.Field,
                            searchQuery: args.fieldSearchQuery.label,
                        },
                        context: context.catalogSearchContext,
                        paginateArgs: {
                            page: args.page,
                            pageSize: args.pageSize,
                        },
                        userAttributes:
                            await this.getRuntimeUserAttributes(context),
                        fullTextSearchOperator: 'OR',
                        filteredExplores: [args.explore],
                    });

                const catalogFields = catalogItems.filter(
                    (item) => item.type === CatalogType.Field,
                );
                if (context.source !== 'ai_agent') {
                    return { fields: catalogFields, pagination };
                }

                const verifiedFieldUsage =
                    await this.getVerifiedFieldUsage(context);
                return {
                    fields: catalogFields.map((field) => ({
                        ...field,
                        verifiedChartUsage:
                            AiAgentToolsService.lookupVerifiedChartUsage(
                                verifiedFieldUsage,
                                field.tableName,
                                field.name,
                                field.fieldType,
                            ),
                    })),
                    pagination,
                };
            },
        );
    }

    private searchSemanticLayer(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<SearchSemanticLayerFn>[0],
    ): ReturnType<SearchSemanticLayerFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.searchSemanticLayer`,
            args,
            async () => {
                this.assertCanViewProject(context);
                const hasQuery = !!args.searchQuery?.trim();
                const filterByType = {
                    metric: CatalogFilter.Metrics,
                    dimension: CatalogFilter.Dimensions,
                };
                const filter = args.type ? filterByType[args.type] : undefined;

                const { data: catalogItems, pagination } =
                    await this.catalogService.searchCatalog({
                        projectUuid: context.projectUuid,
                        userAttributes:
                            await this.getRuntimeUserAttributes(context),
                        catalogSearch: {
                            searchQuery: args.searchQuery ?? '',
                            type: CatalogType.Field,
                            filter,
                        },
                        context: context.catalogSearchContext,
                        paginateArgs: {
                            page: args.page,
                            pageSize: args.pageSize,
                        },
                        excludeUnmatched: hasQuery,
                        fullTextSearchOperator: 'OR',
                        filteredExplores: await this.listExplores(context),
                    });

                const fields = catalogItems
                    .filter((item) => item.type === CatalogType.Field)
                    .map((field) => ({
                        name: field.name,
                        label: field.label,
                        tableName: field.tableName,
                        fieldType: field.fieldType,
                        description: field.description,
                        chartUsage: field.chartUsage ?? 0,
                        searchRank: field.searchRank,
                    }));

                return { fields, pagination };
            },
        );
    }

    private analyzeFieldImpact(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<AnalyzeFieldImpactFn>[0],
    ): ReturnType<AnalyzeFieldImpactFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.analyzeFieldImpact`,
            args,
            async () => {
                this.assertCanViewProject(context);
                return this.savedChartModel.analyzeFieldImpact(
                    context.projectUuid,
                    args.fieldId,
                );
            },
        );
    }

    private syncDbtProject(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<SyncDbtProjectFn>[0],
    ): ReturnType<SyncDbtProjectFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.syncDbtProject`,
            args,
            async () => {
                // scheduleCompileProject runs its own CASL check (create Job +
                // manage CompileProject) for the runtime user, so we delegate
                // permission enforcement to it rather than checking here.
                const { jobUuid } =
                    await this.projectService.scheduleCompileProject(
                        context.user,
                        context.projectUuid,
                        RequestMethod.BACKEND,
                    );

                await logAgentContentWrite({
                    model: this.agentActionLogModel,
                    agentIdentity: getContentWriteAgentIdentity({
                        userUuid: context.user.userUuid,
                        organizationUuid: context.user.organizationUuid,
                    }),
                    projectUuid: context.projectUuid,
                    objectType: 'project_compile',
                    objectUuid: jobUuid,
                    versionUuid: null,
                    action: 'enqueue',
                });
                const timeoutMs = 90_000;
                const pollIntervalMs = 2_000;
                const deadline = Date.now() + timeoutMs;

                let job = await this.jobModel.get(jobUuid);
                while (
                    (job.jobStatus === JobStatusType.STARTED ||
                        job.jobStatus === JobStatusType.RUNNING) &&
                    Date.now() < deadline
                ) {
                    // eslint-disable-next-line no-await-in-loop
                    await new Promise<void>((resolve) => {
                        setTimeout(resolve, pollIntervalMs);
                    });
                    // eslint-disable-next-line no-await-in-loop
                    job = await this.jobModel.get(jobUuid);
                }

                switch (job.jobStatus) {
                    case JobStatusType.DONE:
                        return {
                            status: 'success',
                            jobUuid,
                            message:
                                'The dbt project compiled successfully and is now up to date.',
                        };
                    case JobStatusType.ERROR: {
                        const stepError = job.steps
                            .map((step) => step.stepError)
                            .filter((error): error is string => Boolean(error))
                            .join('; ');
                        return {
                            status: 'error',
                            jobUuid,
                            message: stepError
                                ? `The dbt project sync failed: ${stepError}`
                                : 'The dbt project sync failed during compilation.',
                        };
                    }
                    case JobStatusType.STARTED:
                    case JobStatusType.RUNNING:
                        return {
                            status: 'in_progress',
                            jobUuid,
                            message:
                                'The dbt project is still syncing — the compile has not finished yet.',
                        };
                    default:
                        return assertUnreachable(
                            job.jobStatus,
                            `Unknown job status ${job.jobStatus}`,
                        );
                }
            },
        );
    }

    private static getSpaceMetadata(
        space: ProjectSpace,
        spacesByPath: Map<string, ProjectSpace>,
    ): FindContentSpaceMetadata {
        const pathParts = space.path.split('.');
        const breadcrumbs = pathParts.reduce<FindContentSpaceBreadcrumb[]>(
            (acc, _pathPart, index) => {
                const path = pathParts.slice(0, index + 1).join('.');
                const breadcrumbSpace = spacesByPath.get(path);
                if (!breadcrumbSpace) {
                    return acc;
                }

                acc.push({
                    uuid: breadcrumbSpace.uuid,
                    name: breadcrumbSpace.name,
                    slug: getContentAsCodePathFromLtreePath(
                        breadcrumbSpace.path,
                    ),
                });
                return acc;
            },
            [],
        );

        return {
            uuid: space.uuid,
            name: space.name,
            slug: getContentAsCodePathFromLtreePath(space.path),
            breadcrumbs,
        };
    }

    private async getFindContentSpaceScope(
        context: AiAgentToolsRuntimeContext,
        spaceSlug: string | null,
    ): Promise<{
        spaces: ProjectSpace[];
        scopedSpaceUuids: Set<string> | null;
    }> {
        const spaces = (
            await this.projectService.getSpaces(
                context.user,
                context.projectUuid,
            )
        ).filter((space) =>
            AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                space.uuid,
            ),
        );

        if (spaceSlug === null) {
            return { spaces, scopedSpaceUuids: null };
        }

        const ltreePath = getLtreePathFromContentAsCodePath(spaceSlug);
        const scopedSpaces = spaces.filter(
            (space) =>
                space.path === ltreePath ||
                space.path.startsWith(`${ltreePath}.`),
        );

        if (scopedSpaces.length === 0) {
            throw new NotFoundError(`Space "${spaceSlug}" was not found`);
        }

        return {
            spaces,
            scopedSpaceUuids: new Set(scopedSpaces.map((space) => space.uuid)),
        };
    }

    private findContent(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<FindContentFn>[0],
    ): ReturnType<FindContentFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.findContent`,
            args,
            async () => {
                const { spaces, scopedSpaceUuids } =
                    await this.getFindContentSpaceScope(
                        context,
                        args.spaceSlug ?? null,
                    );
                const spacesByUuid = new Map<string, ProjectSpace>(
                    spaces.map((space) => [space.uuid, space]),
                );
                const spacesByPath = new Map<string, ProjectSpace>(
                    spaces.map((space) => [space.path, space]),
                );
                const searchQuery = args.searchQuery.label.toLowerCase();
                const { verifiedOnly } = args;
                const { content } = await this.searchService.findContent(
                    context.user,
                    context.projectUuid,
                    args.searchQuery.label,
                    verifiedOnly,
                );
                const unrestrictedProjectSearch =
                    scopedSpaceUuids === null &&
                    (!context.spaceAccess || context.spaceAccess.length === 0);
                const hasFindContentSpaceScope = (spaceUuid: string) =>
                    AiAgentToolsService.hasAgentSpaceAccess(
                        context.spaceAccess,
                        spaceUuid,
                    ) &&
                    (scopedSpaceUuids === null ||
                        scopedSpaceUuids.has(spaceUuid));

                const contentResults = content.flatMap(
                    (item): FindContentResult[] => {
                        if (isDataAppSearchResult(item)) {
                            if (item.spaceUuid === null) {
                                return unrestrictedProjectSearch
                                    ? [
                                          {
                                              ...item,
                                              space: null,
                                              verification: null,
                                          },
                                      ]
                                    : [];
                            }

                            if (!hasFindContentSpaceScope(item.spaceUuid)) {
                                return [];
                            }

                            const appSpace = spacesByUuid.get(item.spaceUuid);
                            if (!appSpace) {
                                return [];
                            }

                            return [
                                {
                                    ...item,
                                    space: AiAgentToolsService.getSpaceMetadata(
                                        appSpace,
                                        spacesByPath,
                                    ),
                                    verification: null,
                                },
                            ];
                        }

                        const { spaceUuid } = item;
                        if (!hasFindContentSpaceScope(spaceUuid)) {
                            return [];
                        }

                        const space = spacesByUuid.get(spaceUuid);
                        if (!space) {
                            return [];
                        }

                        const spaceMetadata =
                            AiAgentToolsService.getSpaceMetadata(
                                space,
                                spacesByPath,
                            );
                        if (item.contentType === 'dashboard') {
                            return [
                                {
                                    ...item,
                                    contentType: 'dashboard',
                                    space: spaceMetadata,
                                },
                            ];
                        }
                        if (item.contentType === 'composer_chart') {
                            return [
                                {
                                    ...item,
                                    space: spaceMetadata,
                                    verification: null,
                                },
                            ];
                        }

                        return [
                            {
                                ...item,
                                contentType: 'chart',
                                space: spaceMetadata,
                            },
                        ];
                    },
                );

                const editableSpaceUuids = await this.getEditableSpaceUuids(
                    context.user,
                    spaces.map((space) => space.uuid),
                );
                // Spaces cannot be verified, so they are omitted from
                // verified-only searches.
                const spaceResults = (verifiedOnly ? [] : spaces)
                    .filter(
                        (space) =>
                            scopedSpaceUuids === null ||
                            scopedSpaceUuids.has(space.uuid),
                    )
                    .filter((space) => {
                        const slug = getContentAsCodePathFromLtreePath(
                            space.path,
                        ).toLowerCase();
                        return (
                            space.name.toLowerCase().includes(searchQuery) ||
                            slug.includes(searchQuery)
                        );
                    })
                    .map((space): FindContentResult => ({
                        contentType: 'space',
                        uuid: space.uuid,
                        name: space.name,
                        slug: getContentAsCodePathFromLtreePath(space.path),
                        search_rank:
                            space.name.toLowerCase() === searchQuery ? 1 : 0,
                        chartCount: space.chartCount,
                        dashboardCount: space.dashboardCount,
                        childSpaceCount: space.childSpaceCount,
                        appCount: space.appCount,
                        directAccess:
                            space.userAccess?.hasDirectAccess === true,
                        canEdit: editableSpaceUuids.has(space.uuid),
                        space: AiAgentToolsService.getSpaceMetadata(
                            space,
                            spacesByPath,
                        ),
                        verification: null,
                    }));

                const documentResults =
                    context.source === 'mcp' || context.enableDocuments
                        ? await this.findDocumentContent(
                              context,
                              args.searchQuery.label,
                              scopedSpaceUuids,
                              spacesByUuid,
                              spacesByPath,
                              verifiedOnly,
                          )
                        : [];
                return {
                    content: [
                        ...spaceResults,
                        ...contentResults,
                        ...documentResults,
                    ],
                };
            },
        );
    }

    private listContent(
        context: AiAgentToolsRuntimeContext,
        { spaceSlug, page }: Parameters<ListContentFn>[0],
    ): ReturnType<ListContentFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.listContent`,
            { spaceSlug, page },
            async () => {
                const pageSize = 25;
                const agentSpaceAccess =
                    context.spaceAccess && context.spaceAccess.length > 0
                        ? new Set(context.spaceAccess)
                        : null;

                if (spaceSlug === null) {
                    return this.getRootSpacesForAgent(
                        context,
                        context.user,
                        context.projectUuid,
                        agentSpaceAccess,
                        page,
                        pageSize,
                    );
                }

                return this.getSpaceContentsForAgent(
                    context,
                    context.user,
                    context.projectUuid,
                    spaceSlug,
                    agentSpaceAccess,
                    page,
                    pageSize,
                );
            },
        );
    }

    private static getContentUrl(
        context: AiAgentToolsRuntimeContext,
        type: 'dashboard' | 'chart',
        uuid: string,
    ) {
        switch (type) {
            case 'dashboard':
                return `/projects/${context.projectUuid}/dashboards/${uuid}/view#dashboard-link`;
            case 'chart':
                return `/projects/${context.projectUuid}/saved/${uuid}/view#chart-link`;
            default:
                return assertUnreachable(type, 'Invalid content type');
        }
    }

    private static getSqlChartUrl(
        context: AiAgentToolsRuntimeContext,
        slug: string,
    ) {
        return `/projects/${context.projectUuid}/sql-runner/${slug}#chart-link`;
    }

    private static getSpaceUrl(
        context: AiAgentToolsRuntimeContext,
        uuid: string,
    ) {
        return `/projects/${context.projectUuid}/spaces/${uuid}`;
    }

    private static getComposerChartUrl(
        context: AiAgentToolsRuntimeContext,
        slug: string,
    ) {
        return `/projects/${context.projectUuid}/composer-charts/${slug}`;
    }

    private static getScheduledDeliveryUrl(
        context: AiAgentToolsRuntimeContext,
        type: 'dashboard' | 'chart',
        resourceUuid: string,
        schedulerUuid: string,
    ) {
        const basePath =
            type === 'dashboard'
                ? `/projects/${context.projectUuid}/dashboards/${resourceUuid}/view`
                : `/projects/${context.projectUuid}/saved/${resourceUuid}/view`;
        return `${basePath}?scheduler_uuid=${schedulerUuid}`;
    }

    private static getDataAppUrl(
        context: AiAgentToolsRuntimeContext,
        uuid: string,
    ) {
        return `/projects/${context.projectUuid}/apps/${uuid}/view`;
    }

    private static getContentTypeLabel(type: ContentAsCodeType) {
        return CONTENT_AS_CODE_TYPE_LABELS[type];
    }

    private validateContentAsCode(
        type: 'dashboard',
        content: unknown,
    ): asserts content is DashboardAsCode;

    private validateContentAsCode(
        type: 'chart',
        content: unknown,
    ): asserts content is ChartAsCode;

    private validateContentAsCode(
        type: 'sql_chart',
        content: unknown,
    ): asserts content is SqlChartAsCode;

    private validateContentAsCode(
        type: ContentAsCodeType,
        content: unknown,
    ): asserts content is DashboardAsCode | ChartAsCode | SqlChartAsCode {
        this.aiAgentContentValidation.validateContent(type, content);
    }

    private async assertContentSpaceInScope(
        context: AiAgentToolsRuntimeContext,
        spaceSlug: string,
        notFoundMessage: string,
        action: 'read' | 'create' | 'update',
    ) {
        if (!context.spaceAccess || context.spaceAccess.length === 0) {
            return;
        }

        const hasSpaceAccess = await this.spaceModel.hasSpaceWithPathAndUuids({
            projectUuid: context.projectUuid,
            path: getLtreePathFromContentAsCodePath(spaceSlug),
            spaceUuids: context.spaceAccess,
        });

        if (!hasSpaceAccess) {
            await this.recordRefusal(
                context,
                'content',
                action,
                'agent_scope',
                'content_outside_agent_scope',
                undefined,
                null,
            );
            throw new NotFoundError(notFoundMessage);
        }

        if (
            action !== 'read' &&
            (await this.spaceModel.hasSpaceWithPathAndUuids({
                projectUuid: context.projectUuid,
                path: getLtreePathFromContentAsCodePath(spaceSlug),
                spaceUuids: context.readOnlySpaceUuids,
            }))
        ) {
            await this.recordRefusal(
                context,
                'content',
                action,
                'agent_scope',
                'content_in_read_only_space',
                undefined,
                null,
            );
            throw new ForbiddenError(READ_ONLY_SPACE_MESSAGE);
        }
    }

    private async assertDashboardSpaceInScope(
        context: AiAgentToolsRuntimeContext,
        dashboardUuidOrSlug: string,
        notFoundMessage: string,
        action: 'read' | 'update',
    ) {
        if (!context.spaceAccess || context.spaceAccess.length === 0) {
            return;
        }

        const dashboard = await this.dashboardService.getByIdOrSlug(
            context.user,
            dashboardUuidOrSlug,
            { projectUuid: context.projectUuid },
        );

        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                dashboard.spaceUuid,
            )
        ) {
            await this.recordRefusal(
                context,
                'dashboard',
                action,
                'agent_scope',
                'content_outside_agent_scope',
                undefined,
                dashboard.uuid,
            );
            throw new NotFoundError(notFoundMessage);
        }
        await this.assertSpaceWritable(
            context,
            'dashboard',
            action,
            dashboard.spaceUuid,
            dashboard.uuid,
        );
    }

    private async assertSavedChartSpaceInScope(
        context: AiAgentToolsRuntimeContext,
        chartUuid: string,
        notFoundMessage: string,
        action: 'read' | 'update',
    ) {
        if (!context.spaceAccess || context.spaceAccess.length === 0) {
            return;
        }

        const savedChart = await this.savedChartService.get(
            chartUuid,
            context.account,
            { projectUuid: context.projectUuid },
        );

        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                savedChart.spaceUuid,
            )
        ) {
            await this.recordRefusal(
                context,
                'chart',
                action,
                'agent_scope',
                'content_outside_agent_scope',
                undefined,
                savedChart.uuid,
            );
            throw new NotFoundError(notFoundMessage);
        }
        await this.assertSpaceWritable(
            context,
            'chart',
            action,
            savedChart.spaceUuid,
            savedChart.uuid,
        );
    }

    // Resolved per write so a slug renamed earlier in the thread still matches.
    private async getBoundResource(
        context: AiAgentToolsRuntimeContext,
    ): Promise<BoundResource | null> {
        const { threadBinding } = context;
        if (threadBinding === null) return null;
        try {
            switch (threadBinding.type) {
                case 'dashboard': {
                    const dashboard = await this.dashboardModel.getByIdOrSlug(
                        threadBinding.dashboardUuid,
                        { projectUuid: context.projectUuid },
                    );
                    return {
                        type: 'dashboard',
                        uuid: dashboard.uuid,
                        slug: dashboard.slug,
                    };
                }
                case 'chart': {
                    const chart = await this.savedChartModel.getSummary(
                        threadBinding.chartUuid,
                    );
                    if (chart.projectUuid !== context.projectUuid) {
                        throw new NotFoundError('Chart not found');
                    }
                    return {
                        type: 'chart',
                        uuid: chart.uuid,
                        slug: chart.slug,
                    };
                }
                default:
                    return assertUnreachable(
                        threadBinding,
                        'Unknown thread binding type',
                    );
            }
        } catch (error) {
            if (error instanceof NotFoundError) {
                throw new ParameterError(
                    `This conversation is bound to a ${threadBinding.type} that no longer exists, so content cannot be created or changed here.`,
                );
            }
            throw error;
        }
    }

    private async refuseOutsideThreadBinding(
        context: AiAgentToolsRuntimeContext,
        {
            objectType,
            action,
            bound,
            reason,
        }: {
            objectType: string;
            action: 'create' | 'update';
            bound: BoundResource;
            reason: string;
        },
    ): Promise<never> {
        await this.recordRefusal(
            context,
            objectType,
            action,
            'agent_scope',
            'content_outside_thread_binding',
        );
        throw new ParameterError(
            `This conversation is bound to the ${bound.type} "${bound.slug}". ${reason}`,
        );
    }

    /** The coding agent resolves its key per organization, so it cannot honor an agent's own AI credential. */
    private async assertAgentCanStartBuild(
        context: AiAgentToolsRuntimeContext,
    ): Promise<void> {
        if (!context.agentUuid) return;
        const agent = await this.aiAgentModel.getAgent({
            organizationUuid: context.organizationUuid,
            agentUuid: context.agentUuid,
        });
        if (agent.providerCredentialUuid) {
            throw new ForbiddenError(
                'Data app and chart type builds are not yet supported for an agent that uses its own AI provider credential.',
            );
        }
    }

    private async assertThreadNotBound(
        context: AiAgentToolsRuntimeContext,
        objectType: string,
        action: 'create' | 'update',
        reason: string,
    ) {
        const bound = await this.getBoundResource(context);
        if (bound) {
            await this.refuseOutsideThreadBinding(context, {
                objectType,
                action,
                bound,
                reason,
            });
        }
    }

    // Data apps enabled and the user may create them in the project. Without a
    // project a coarse check keeps tools/list stable across stored context.
    async canGenerateDataApp(context: {
        user: SessionUser;
        projectUuid: string | undefined;
    }): Promise<boolean> {
        if (!(await this.appGenerateService.dataAppsEnabledFor(context.user))) {
            return false;
        }
        return this.canCreateApps(context);
    }

    isChartStudioAvailable(): boolean {
        return this.appGenerateService.isChartStudioAvailable();
    }

    // Chart Studio available and the user may create apps; coarse without a project.
    async canAuthorCustomChartTypes(context: {
        user: SessionUser;
        projectUuid: string | undefined;
    }): Promise<boolean> {
        if (!this.isChartStudioAvailable()) {
            return false;
        }
        return this.canCreateApps(context);
    }

    private async canCreateApps(context: {
        user: SessionUser;
        projectUuid: string | undefined;
    }): Promise<boolean> {
        return context.projectUuid === undefined
            ? this.appGenerateService.canCreateAnyDataApp(context.user)
            : this.appGenerateService.canCreateDataApp(
                  context.user,
                  context.projectUuid,
              );
    }

    /** Spaces the user can save charts (or Documents) into, as the app's save modal would list them. */
    private async getEditableSpaceUuids(
        user: SessionUser,
        spaceUuids: string[],
        subjectType: 'SavedChart' | 'Document' = 'SavedChart',
    ): Promise<Set<string>> {
        if (spaceUuids.length === 0) {
            return new Set();
        }
        return new Set(
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'create',
                user,
                spaceUuids,
                { subjectType },
            ),
        );
    }

    /**
     * Mirrors the app's save button, not the project role: with a project, a space the user can save into
     * (or the right to create one) is enough; without one, only the role is known, as before a project is chosen.
     * `spaceUuids` limits the check to the spaces the run may write to, such as an embed token's write spaces.
     */
    private async canSaveIntoProject(
        context: {
            user: SessionUser;
            projectUuid: UUID | undefined;
            spaceUuids: string[] | null;
        },
        roleSubjects: ('SavedChart' | 'Dashboard' | 'Document')[],
        spaceSubject: 'SavedChart' | 'Document',
    ): Promise<boolean> {
        const { user, projectUuid, spaceUuids } = context;
        const { organizationUuid } = user;
        const ability = this.createAuditedAbility(user);
        const roleCanSave =
            organizationUuid !== undefined &&
            roleSubjects.some((roleSubject) =>
                ability.can('create', roleSubject),
            );
        if (!roleCanSave || projectUuid === undefined) {
            return roleCanSave;
        }
        const scope = await getProjectCapabilityScope(
            this.projectModel,
            user,
            projectUuid,
        );
        if (!scope) return false;
        if (spaceUuids !== null) {
            return (
                (
                    await this.getEditableSpaceUuids(
                        user,
                        spaceUuids,
                        spaceSubject,
                    )
                ).size > 0
            );
        }
        if (ability.can('create', subject('Space', scope))) {
            return true;
        }
        const spaces = await this.spaceModel.find({ projectUuid });
        const editableSpaceUuids = await this.getEditableSpaceUuids(
            user,
            spaces.map((space) => space.uuid),
            spaceSubject,
        );
        return editableSpaceUuids.size > 0;
    }

    /** Whether the user can save a chart or dashboard in the project. */
    async canAuthorContent(context: {
        user: SessionUser;
        projectUuid: UUID | undefined;
        spaceUuids: string[] | null;
    }): Promise<boolean> {
        return this.canSaveIntoProject(
            context,
            ['SavedChart', 'Dashboard'],
            'SavedChart',
        );
    }

    /** Whether the user can save a Document in one of the project's Spaces; personal Documents don't count. */
    async canAuthorDocuments(context: {
        user: SessionUser;
        projectUuid: UUID | undefined;
        spaceUuids: string[] | null;
    }): Promise<boolean> {
        return this.canSaveIntoProject(context, ['Document'], 'Document');
    }

    private async listDataAppThemes(
        context: AiAgentToolsRuntimeContext,
    ): ReturnType<ListDataAppThemesFn> {
        const designs = await this.organizationDesignModel.listByOrganization(
            context.organizationUuid,
        );
        return designs.map(({ slug, name, isDefault, description }) => ({
            slug,
            name,
            isDefault,
            description,
        }));
    }

    /** Resolves a theme slug within the agent's organization; an unknown slug names the valid ones. */
    private async resolveDataAppThemeReference(
        context: AiAgentToolsRuntimeContext,
        themeSlug: string,
    ): Promise<string> {
        const design = await this.organizationDesignModel.findByIdOrSlug(
            context.organizationUuid,
            themeSlug,
        );
        if (design) {
            return design.designUuid;
        }
        const validSlugs = (
            await this.organizationDesignModel.listByOrganization(
                context.organizationUuid,
            )
        ).map((d) => d.slug);
        throw new NotFoundError(
            validSlugs.length === 0
                ? `Theme "${themeSlug}" was not found: the organization has no themes. Omit themeSlug.`
                : `Theme "${themeSlug}" was not found. Valid theme slugs: ${validSlugs.join(', ')}`,
        );
    }

    /**
     * Who started this build. An MCP build carries no agent tool-call
     * reference, so nothing is patched onto a thread; the caller polls instead.
     */
    private static getDataAppBuildAttribution(
        context: AiAgentToolsRuntimeContext,
        toolCallId: string | null,
        toolName: 'generateDataApp' | 'iterateDataApp',
    ): {
        creationExperience: DataAppCreationExperience;
        aiAgentToolCall?: { promptUuid: string; toolCallId: string };
    } {
        if (context.source === 'mcp') {
            return { creationExperience: 'mcp' };
        }
        const { promptUuid } = context;
        if (!promptUuid) {
            throw new UnexpectedServerError(`${toolName} requires a prompt`);
        }
        if (toolCallId === null) {
            throw new UnexpectedServerError(
                `${toolName} requires a tool call id`,
            );
        }
        return {
            creationExperience: 'ai_agent',
            aiAgentToolCall: { promptUuid, toolCallId },
        };
    }

    /** Ask AI thread recorded on a new app; an MCP app keeps the default builder thread. */
    private static getDataAppBuildThread(context: AiAgentToolsRuntimeContext): {
        thread?: { origin: 'ai_thread'; aiThreadUuid: string };
    } {
        if (context.source === 'mcp') {
            return {};
        }
        const { threadUuid } = context;
        if (!threadUuid) {
            throw new UnexpectedServerError(
                'generateDataApp requires a thread',
            );
        }
        return { thread: { origin: 'ai_thread', aiThreadUuid: threadUuid } };
    }

    private generateDataApp(
        context: AiAgentToolsRuntimeContext,
        {
            name,
            prompt,
            template,
            dashboardSlug,
            chartSlugs,
            themeSlug,
            externalConnectionSlugs,
            toolCallId,
        }: Parameters<GenerateDataAppFn>[0],
    ): ReturnType<GenerateDataAppFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.generateDataApp`,
            {
                template,
                fromDashboard: dashboardSlug !== null,
                chartCount: chartSlugs?.length ?? 0,
                withTheme: themeSlug !== null,
            },
            async () => {
                await this.assertAgentCanStartBuild(context);
                await this.assertRegisteredToolActor(
                    context,
                    'app',
                    'create',
                    'Data apps cannot be generated from an embedded AI agent thread.',
                );
                await this.assertThreadNotBound(
                    context,
                    'data_app',
                    'create',
                    'Data apps cannot be generated here.',
                );
                const attribution =
                    AiAgentToolsService.getDataAppBuildAttribution(
                        context,
                        toolCallId,
                        'generateDataApp',
                    );
                const designUuid =
                    themeSlug === null
                        ? undefined
                        : await this.resolveDataAppThemeReference(
                              context,
                              themeSlug,
                          );
                const dashboard =
                    dashboardSlug === null
                        ? undefined
                        : await this.resolveDataAppDashboardReference(
                              context,
                              dashboardSlug,
                          );
                const charts =
                    chartSlugs === null || chartSlugs.length === 0
                        ? undefined
                        : await Promise.all(
                              chartSlugs.map((chartSlug) =>
                                  this.resolveDataAppChartReference(
                                      context,
                                      chartSlug,
                                  ),
                              ),
                          );
                const externalConnections =
                    await this.planDataAppConnectionLinks(
                        context,
                        externalConnectionSlugs,
                        [],
                    );
                const warnings = await this.getDataAppConnectionWarnings(
                    context,
                    prompt,
                    externalConnections,
                );
                const build = await this.appGenerateService.generateApp(
                    context.user,
                    context.projectUuid,
                    prompt,
                    [],
                    undefined,
                    charts,
                    dashboard,
                    template ?? undefined,
                    undefined,
                    undefined,
                    undefined,
                    {
                        name,
                        ...attribution,
                        ...AiAgentToolsService.getDataAppBuildThread(context),
                        ...(designUuid === undefined
                            ? {}
                            : { designUuidInput: designUuid }),
                        ...(externalConnections.length === 0
                            ? {}
                            : { externalConnections }),
                    },
                );
                return { ...build, warnings };
            },
        );
    }

    /** Resolves requested connection slugs to new links; fails on any unusable slug. */
    private async planDataAppConnectionLinks(
        context: AiAgentToolsRuntimeContext,
        slugs: string[] | null,
        existingLinks: AppExternalConnectionLink[],
    ): Promise<AppExternalConnectionLink[]> {
        if (slugs === null || slugs.length === 0) return [];
        const lookups =
            await this.appGenerateService.lookupExternalConnectionSlugs(
                context.user,
                context.projectUuid,
                slugs,
            );
        return planConnectionLinks(lookups, existingLinks);
    }

    private async getDataAppConnectionWarnings(
        context: AiAgentToolsRuntimeContext,
        prompt: string,
        links: AppExternalConnectionLink[],
    ): Promise<string[]> {
        const visible =
            await this.appGenerateService.listLinkableExternalConnections(
                context.user,
                context.projectUuid,
            );
        return findUnlinkedConnectionMentions(
            prompt,
            visible,
            links.map((link) => link.externalConnectionUuid),
        );
    }

    private async listDataAppConnections(
        context: AiAgentToolsRuntimeContext,
        { appSlug }: Parameters<ListDataAppConnectionsFn>[0],
    ): ReturnType<ListDataAppConnectionsFn> {
        const connections =
            await this.appGenerateService.listLinkableExternalConnections(
                context.user,
                context.projectUuid,
            );
        const links =
            appSlug === null
                ? []
                : await this.getDataAppConnectionLinks(context, appSlug);
        return connections.map((connection) => ({
            slug: connection.slug,
            name: connection.name,
            authType: connection.type,
            origin: connection.origin,
            instructions: connection.instructions,
            linkedAliases: links
                .filter(
                    (link) =>
                        link.externalConnectionUuid ===
                        connection.externalConnectionUuid,
                )
                .map((link) => link.alias),
        }));
    }

    private async getDataAppConnectionLinks(
        context: AiAgentToolsRuntimeContext,
        appSlug: string,
    ): Promise<AppExternalConnectionLink[]> {
        const app = await this.appModel.findAppBySlug(
            context.projectUuid,
            appSlug,
        );
        if (!app) {
            throw new NotFoundError(`Data app "${appSlug}" was not found`);
        }
        await this.assertDataAppInAgentScope(
            context,
            app.space_uuid,
            appSlug,
            'read',
            'Data app',
        );
        return this.appGenerateService.listAppExternalConnectionLinks(
            context.user,
            app,
        );
    }

    /** Starts a chart type build the way Chart Studio does; MCP-only. */
    private createCustomChartType(
        context: AiAgentToolsRuntimeContext,
        {
            name,
            prompt,
            themeSlug,
            vizContext,
        }: Parameters<CreateCustomChartTypeFn>[0],
    ): ReturnType<CreateCustomChartTypeFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.createCustomChartType`,
            { withTheme: themeSlug !== null },
            async () => {
                await this.assertAgentCanStartBuild(context);
                const designUuid =
                    themeSlug === null
                        ? undefined
                        : await this.resolveDataAppThemeReference(
                              context,
                              themeSlug,
                          );
                return this.appGenerateService.generateApp(
                    context.user,
                    context.projectUuid,
                    prompt,
                    [],
                    undefined,
                    undefined,
                    undefined,
                    DATA_APP_VIZ_TEMPLATE,
                    undefined,
                    undefined,
                    undefined,
                    {
                        name,
                        creationExperience: 'mcp',
                        ...(designUuid === undefined
                            ? {}
                            : { designUuidInput: designUuid }),
                        ...(vizContext === null ? {} : { vizContext }),
                    },
                );
            },
        );
    }

    /** Adds a chart type version the way Chart Studio does, keeping its field contract; MCP-only. */
    private iterateCustomChartType(
        context: AiAgentToolsRuntimeContext,
        {
            slug,
            prompt,
            themeSlug,
            vizContext,
        }: Parameters<IterateCustomChartTypeFn>[0],
    ): ReturnType<IterateCustomChartTypeFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.iterateCustomChartType`,
            {
                withSampleRows: vizContext !== null,
                withTheme: themeSlug !== null,
            },
            async () => {
                await this.assertAgentCanStartBuild(context);
                const app = await this.appModel.findAppBySlug(
                    context.projectUuid,
                    slug,
                );
                if (!app) {
                    throw new NotFoundError(
                        `Chart type "${slug}" was not found`,
                    );
                }
                await this.assertDataAppInAgentScope(
                    context,
                    app.space_uuid,
                    slug,
                    'update',
                    'Chart type',
                );
                await this.appGenerateService.assertCanIterateApp(
                    context.user,
                    context.projectUuid,
                    app.app_id,
                );
                if (app.template !== DATA_APP_VIZ_TEMPLATE) {
                    throw new ParameterError(
                        `"${slug}" is a data app, not a custom chart type. Use iterate_data_app to change it`,
                    );
                }
                const designUuid =
                    themeSlug === null
                        ? undefined
                        : await this.resolveDataAppThemeReference(
                              context,
                              themeSlug,
                          );
                const readyVersion = await this.appModel.getLatestReadyVersion(
                    app.app_id,
                );
                const schema = readyVersion?.viz_schema ?? null;
                const buildContext: AppVizBuildContext = {
                    ...(schema === null ? {} : { schema }),
                    ...(vizContext ?? {}),
                };
                const build = await this.appGenerateService.iterateApp(
                    context.user,
                    context.projectUuid,
                    app.app_id,
                    prompt,
                    [],
                    undefined,
                    undefined,
                    undefined,
                    {
                        creationExperience: 'mcp',
                        ...(Object.keys(buildContext).length === 0
                            ? {}
                            : { vizContext: buildContext }),
                        ...(designUuid === undefined
                            ? {}
                            : {
                                  designUuidInput: designUuid,
                                  themeChangePrompt: 'append' as const,
                              }),
                    },
                );
                return {
                    ...build,
                    name: getAppDisplayName(app.name, app.app_id),
                };
            },
        );
    }

    private iterateDataApp(
        context: AiAgentToolsRuntimeContext,
        {
            appSlug,
            prompt,
            dashboardSlug,
            chartSlugs,
            themeSlug,
            externalConnectionSlugs,
            toolCallId,
        }: Parameters<IterateDataAppFn>[0],
    ): ReturnType<IterateDataAppFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.iterateDataApp`,
            {
                fromDashboard: dashboardSlug !== null,
                chartCount: chartSlugs?.length ?? 0,
                withTheme: themeSlug !== null,
            },
            async () => {
                await this.assertAgentCanStartBuild(context);
                await this.assertRegisteredToolActor(
                    context,
                    'app',
                    'update',
                    'Data apps cannot be changed from an embedded AI agent thread.',
                );
                await this.assertThreadNotBound(
                    context,
                    'data_app',
                    'update',
                    'Data apps cannot be changed here.',
                );
                const attribution =
                    AiAgentToolsService.getDataAppBuildAttribution(
                        context,
                        toolCallId,
                        'iterateDataApp',
                    );
                const app = await this.appModel.findAppBySlug(
                    context.projectUuid,
                    appSlug,
                );
                if (!app) {
                    throw new NotFoundError(
                        `Data app "${appSlug}" was not found`,
                    );
                }
                await this.assertDataAppInAgentScope(
                    context,
                    app.space_uuid,
                    appSlug,
                    'update',
                    'Data app',
                );
                await this.appGenerateService.assertCanIterateApp(
                    context.user,
                    context.projectUuid,
                    app.app_id,
                );
                if (
                    context.source === 'mcp' &&
                    app.template === DATA_APP_VIZ_TEMPLATE
                ) {
                    throw new ParameterError(
                        `"${appSlug}" is a custom chart type. Use iterate_custom_chart_type to change it`,
                    );
                }
                const designUuid =
                    themeSlug === null
                        ? undefined
                        : await this.resolveDataAppThemeReference(
                              context,
                              themeSlug,
                          );
                const dashboard =
                    dashboardSlug === null
                        ? undefined
                        : await this.resolveDataAppDashboardReference(
                              context,
                              dashboardSlug,
                          );
                const charts =
                    chartSlugs === null || chartSlugs.length === 0
                        ? undefined
                        : await Promise.all(
                              chartSlugs.map((chartSlug) =>
                                  this.resolveDataAppChartReference(
                                      context,
                                      chartSlug,
                                  ),
                              ),
                          );
                const existingLinks =
                    await this.appGenerateService.listAppExternalConnectionLinks(
                        context.user,
                        app,
                    );
                const externalConnections =
                    await this.planDataAppConnectionLinks(
                        context,
                        externalConnectionSlugs,
                        existingLinks,
                    );
                const warnings = await this.getDataAppConnectionWarnings(
                    context,
                    prompt,
                    [...existingLinks, ...externalConnections],
                );
                const build = await this.appGenerateService.iterateApp(
                    context.user,
                    context.projectUuid,
                    app.app_id,
                    prompt,
                    [],
                    charts,
                    dashboard,
                    undefined,
                    {
                        ...attribution,
                        ...(externalConnections.length === 0
                            ? {}
                            : { externalConnections }),
                        // The brief is a real change request, so the restyle
                        // rides along with it instead of replacing it.
                        ...(designUuid === undefined
                            ? {}
                            : {
                                  designUuidInput: designUuid,
                                  themeChangePrompt: 'append' as const,
                              }),
                    },
                );
                return { ...build, warnings };
            },
        );
    }

    /** Build status for any version the caller can see, within the agent's space scope. */
    private async getDataAppBuildStatus(
        context: AiAgentToolsRuntimeContext,
        { appSlug, version }: Parameters<GetDataAppBuildStatusFn>[0],
    ): ReturnType<GetDataAppBuildStatusFn> {
        const source = await this.appGenerateService.getDataAppBuildStatus(
            context.user,
            context.projectUuid,
            appSlug,
            version,
        );
        await this.assertDataAppInAgentScope(
            context,
            source.app.spaceUuid,
            appSlug,
            'read',
            'Data app',
        );
        return source;
    }

    private async resolveDataAppDashboardReference(
        context: AiAgentToolsRuntimeContext,
        slug: string,
    ): Promise<AppDashboardReference> {
        const notFound = `Dashboard "${slug}" was not found`;
        let dashboard: Awaited<ReturnType<DashboardService['getByIdOrSlug']>>;
        try {
            dashboard = await this.dashboardService.getByIdOrSlug(
                context.user,
                slug,
                { projectUuid: context.projectUuid },
            );
        } catch (error) {
            if (error instanceof NotFoundError) {
                throw new NotFoundError(notFound);
            }
            throw error;
        }
        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                dashboard.spaceUuid,
            )
        ) {
            throw new NotFoundError(notFound);
        }
        return { uuid: dashboard.uuid, includeSampleData: true };
    }

    private async resolveDataAppChartReference(
        context: AiAgentToolsRuntimeContext,
        slug: string,
    ): Promise<AppChartReference> {
        const notFound = `Chart "${slug}" was not found`;
        let chart: Awaited<ReturnType<SavedChartService['get']>>;
        try {
            chart = await this.savedChartService.get(slug, context.account, {
                projectUuid: context.projectUuid,
            });
        } catch (error) {
            if (error instanceof NotFoundError) {
                throw new NotFoundError(notFound);
            }
            throw error;
        }
        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                chart.spaceUuid,
            )
        ) {
            throw new NotFoundError(notFound);
        }
        return { uuid: chart.uuid, includeSampleData: true, linkLive: true };
    }

    private readContent(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<ReadContentFn>[0],
    ): ReturnType<ReadContentFn> {
        if (args.type === 'document') {
            return this.readDocumentContent(context, args.slug, args.chartId);
        }
        const { slug, type } = args;
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.readContent`,
            { slug, type },
            async () => {
                switch (type) {
                    case 'dashboard':
                    case 'chart':
                    case 'sql_chart':
                        return this.readContentAsCode(context, { slug, type });
                    case 'composer_chart':
                        return this.readComposerChartAsCode(context, slug);
                    case 'data_app': {
                        const source =
                            await this.appGenerateService.readDataApp(
                                context.user,
                                context.projectUuid,
                                slug,
                            );
                        await this.assertDataAppInAgentScope(
                            context,
                            source.app.spaceUuid,
                            slug,
                            'read',
                            'Data app',
                        );
                        return {
                            type: 'data_app',
                            content: await this.buildDataAppRead(source),
                            href: AiAgentToolsService.getDataAppUrl(
                                context,
                                source.app.uuid,
                            ),
                        };
                    }
                    default:
                        return assertUnreachable(type, 'Invalid content type');
                }
            },
        );
    }

    // Not found with the flag off, so a chart read that misses never falls back to one.
    private async assertComposerChartsEnabled(
        context: AiAgentToolsRuntimeContext,
        notFoundMessage: string,
    ) {
        if (
            !(await this.composerChartService.isEnabled({
                userUuid: context.user.userUuid,
                organizationUuid: context.organizationUuid,
            }))
        ) {
            throw new NotFoundError(notFoundMessage);
        }
    }

    private async readComposerChartAsCode(
        context: AiAgentToolsRuntimeContext,
        composerChartUuidOrSlug: UuidOrSlug,
        action: 'read' | 'update' = 'read',
    ): Promise<
        Extract<Awaited<ReturnType<ReadContentFn>>, { type: 'composer_chart' }>
    > {
        const { current } = await this.readComposerChartForAgent(
            context,
            composerChartUuidOrSlug,
            action,
        );
        return current;
    }

    private async readComposerChartForAgent(
        context: AiAgentToolsRuntimeContext,
        composerChartUuidOrSlug: UuidOrSlug,
        action: 'read' | 'update',
    ): Promise<{
        current: Extract<
            Awaited<ReturnType<ReadContentFn>>,
            { type: 'composer_chart' }
        >;
        composerChartUuid: UUID;
    }> {
        const { composerChart, composerChartUuid } =
            await this.findComposerChartForAgent(
                context,
                composerChartUuidOrSlug,
                action,
            );
        if (!composerChart.dashboardSlug) {
            return {
                current: {
                    type: 'composer_chart',
                    content: composerChart,
                    href: AiAgentToolsService.getComposerChartUrl(
                        context,
                        composerChart.slug,
                    ),
                },
                composerChartUuid,
            };
        }
        const dashboard = await this.dashboardService.getByIdOrSlug(
            context.user,
            composerChart.dashboardSlug,
            { projectUuid: context.projectUuid },
        );
        return {
            current: {
                type: 'composer_chart',
                content: composerChart,
                href: AiAgentToolsService.getContentUrl(
                    context,
                    'dashboard',
                    dashboard.uuid,
                ),
            },
            composerChartUuid,
        };
    }

    /** A composer chart the caller can view and the agent's spaces reach, by slug or uuid. */
    private async findComposerChartForAgent(
        context: AiAgentToolsRuntimeContext,
        composerChartUuidOrSlug: UuidOrSlug,
        action: 'read' | 'update',
    ) {
        const notFound = `Fusion query "${composerChartUuidOrSlug}" was not found`;
        await this.assertComposerChartsEnabled(context, notFound);
        const { account } = context;
        assertRegisteredAccount(account);
        const read = await this.coderService.getComposerChartForRead(
            account,
            context.projectUuid,
            composerChartUuidOrSlug,
        );
        if (!read) {
            throw new NotFoundError(notFound);
        }
        const { spaceUuid } = read;
        // By uuid: two spaces can share a path
        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                spaceUuid,
            )
        ) {
            await this.recordRefusal(
                context,
                'content',
                action,
                'agent_scope',
                'content_outside_agent_scope',
                undefined,
                null,
            );
            throw new NotFoundError(notFound);
        }
        await this.assertSpaceWritable(
            context,
            'content',
            action,
            spaceUuid,
            null,
        );
        return read;
    }

    private async readContentAsCode(
        context: AiAgentToolsRuntimeContext,
        { slug, type }: { slug: string; type: ContentAsCodeType },
        action: 'read' | 'update' = 'read',
    ): Promise<
        Extract<Awaited<ReturnType<ReadContentFn>>, { type: ContentAsCodeType }>
    > {
        switch (type) {
            case 'dashboard': {
                const { dashboards } =
                    await this.coderService.getDashboardsForRead(
                        context.user,
                        context.projectUuid,
                        [slug],
                    );
                const dashboard = dashboards[0];
                if (!dashboard) {
                    throw new NotFoundError(
                        `Dashboard "${slug}" was not found`,
                    );
                }
                await this.assertContentSpaceInScope(
                    context,
                    dashboard.spaceSlug,
                    `Dashboard "${slug}" was not found`,
                    action,
                );
                const savedDashboard =
                    await this.dashboardService.getByIdOrSlug(
                        context.user,
                        dashboard.slug,
                        { projectUuid: context.projectUuid },
                    );
                return {
                    type: 'dashboard',
                    content: dashboard,
                    href: AiAgentToolsService.getContentUrl(
                        context,
                        'dashboard',
                        savedDashboard.uuid,
                    ),
                };
            }
            case 'chart': {
                const { charts } = await this.coderService.getChartsForRead(
                    context.user,
                    context.projectUuid,
                    [slug],
                );
                const chart = charts[0];
                if (!chart) {
                    throw new NotFoundError(`Chart "${slug}" was not found`);
                }
                await this.assertContentSpaceInScope(
                    context,
                    chart.spaceSlug,
                    `Chart "${slug}" was not found`,
                    action,
                );
                const savedChart = await this.savedChartService.get(
                    chart.slug,
                    context.account,
                    { projectUuid: context.projectUuid },
                );
                return {
                    type: 'chart',
                    content: chart,
                    href: AiAgentToolsService.getContentUrl(
                        context,
                        'chart',
                        savedChart.uuid,
                    ),
                };
            }
            case 'sql_chart': {
                const notFound = `SQL chart "${slug}" was not found`;
                const { sqlCharts } =
                    await this.coderService.getSqlChartsForRead(
                        context.user,
                        context.projectUuid,
                        [slug],
                    );
                const sqlChart = sqlCharts[0];
                if (!sqlChart) {
                    throw new NotFoundError(notFound);
                }
                await this.assertContentSpaceInScope(
                    context,
                    sqlChart.spaceSlug,
                    notFound,
                    action,
                );
                await this.savedSqlService.assertCanViewSqlChartBySlug(
                    context.user,
                    context.projectUuid,
                    sqlChart.slug,
                );
                return {
                    type: 'sql_chart',
                    content: sqlChart,
                    href: AiAgentToolsService.getSqlChartUrl(
                        context,
                        sqlChart.slug,
                    ),
                };
            }
            default:
                return assertUnreachable(type, 'Invalid content type');
        }
    }

    /** Same scoping as findContent: personal apps only under unrestricted search. */
    private async assertDataAppInAgentScope(
        context: AiAgentToolsRuntimeContext,
        spaceUuid: string | null,
        slug: string,
        action: 'read' | 'update',
        noun: 'Data app' | 'Chart type',
    ) {
        const scoped =
            context.spaceAccess !== null && context.spaceAccess.length > 0;
        const inScope =
            spaceUuid === null
                ? !scoped
                : AiAgentToolsService.hasAgentSpaceAccess(
                      context.spaceAccess,
                      spaceUuid,
                  );
        if (!inScope) {
            await this.recordRefusal(
                context,
                'app',
                action,
                'agent_scope',
                'content_outside_agent_scope',
            );
            throw new NotFoundError(`${noun} "${slug}" was not found`);
        }
        if (spaceUuid !== null) {
            await this.assertSpaceWritable(
                context,
                'app',
                action,
                spaceUuid,
                null,
            );
        }
    }

    // Per-call-site references → per-explore summary. Locations and custom SQL
    // text are dropped; charts missing from `chartSlugsByUuid` (deleted) too.
    static aggregateDataAppDataReferences(
        { references, stats }: PersistedDataAppDataReferences,
        chartSlugsByUuid: Readonly<Record<string, string>>,
    ): DataAppReadDataReferences {
        const pushUnique = (target: string[], values: string[]) => {
            const seen = new Set(target);
            for (const value of values) {
                if (!seen.has(value)) {
                    target.push(value);
                    seen.add(value);
                }
            }
        };
        const explores = new Map<string, DataAppReadExploreReferences>();
        const linkedCharts = new Map<string, string[]>();
        const externalConnections = new Map<string, string[]>();
        const unresolved = new Set<string>();

        const exploreFor = (name: string) => {
            const existing = explores.get(name);
            if (existing) return existing;
            const created: DataAppReadExploreReferences = {
                name,
                dimensions: [],
                metrics: [],
                filterFields: [],
                sortFields: [],
                parameterKeys: [],
                localFields: [],
                customSqlFieldCount: 0,
            };
            explores.set(name, created);
            return created;
        };

        for (const ref of references) {
            ref.unresolved.forEach((part) => unresolved.add(part));
            switch (ref.kind) {
                case 'query': {
                    if (ref.explore === null) break;
                    const explore = exploreFor(ref.explore);
                    pushUnique(explore.dimensions, ref.dimensions);
                    pushUnique(explore.metrics, ref.metrics);
                    pushUnique(explore.filterFields, [
                        ...ref.dimensionFilterFields,
                        ...ref.metricFilterFields,
                    ]);
                    pushUnique(explore.sortFields, ref.sortFields);
                    pushUnique(explore.parameterKeys, ref.parameterKeys);
                    pushUnique(explore.localFields, ref.localFields);
                    if (ref.customSql) {
                        explore.customSqlFieldCount +=
                            ref.customSql.tableCalculations.length +
                            ref.customSql.customDimensions.length +
                            ref.customSql.additionalMetrics.length;
                    }
                    break;
                }
                case 'globalFilter': {
                    if (ref.explore === null) break;
                    const fields = ref.fields ?? (ref.field ? [ref.field] : []);
                    pushUnique(exploreFor(ref.explore).filterFields, fields);
                    break;
                }
                case 'savedChart': {
                    const slug =
                        ref.chartUuid === null
                            ? undefined
                            : chartSlugsByUuid[ref.chartUuid];
                    if (slug === undefined) break;
                    const filterFields = linkedCharts.get(slug) ?? [];
                    pushUnique(filterFields, ref.filterFields);
                    linkedCharts.set(slug, filterFields);
                    break;
                }
                case 'externalFetch': {
                    if (ref.alias === null) break;
                    const paths = externalConnections.get(ref.alias) ?? [];
                    if (ref.path !== null) pushUnique(paths, [ref.path]);
                    externalConnections.set(ref.alias, paths);
                    break;
                }
                default:
                    assertUnreachable(ref, 'Unknown data reference kind');
            }
        }

        return {
            explores: [...explores.values()],
            linkedCharts: [...linkedCharts].map(([slug, filterFields]) => ({
                slug,
                filterFields,
            })),
            externalConnections: [...externalConnections].map(
                ([alias, paths]) => ({ alias, paths }),
            ),
            stats,
            unresolved: [...unresolved].sort(),
        };
    }

    private async buildDataAppRead(
        source: DataAppReadSource,
    ): Promise<DataAppRead> {
        const { resources, dataReferences } = source;
        const contextCharts = resources?.charts ?? [];
        const linkedChartUuids = (dataReferences?.references ?? []).flatMap(
            (ref) =>
                ref.kind === 'savedChart' && ref.chartUuid !== null
                    ? [ref.chartUuid]
                    : [],
        );
        const chartUuids = [
            ...new Set([
                ...contextCharts.map((chart) => chart.chartUuid),
                ...linkedChartUuids,
            ]),
        ];
        const [chartSlugsByUuid, dashboardSlugsByUuid] = await Promise.all([
            chartUuids.length > 0
                ? this.savedChartModel.getSlugsByUuids(chartUuids)
                : Promise.resolve<Record<string, string>>({}),
            resources?.dashboardUuid
                ? this.dashboardModel.getSlugsForUuids([
                      resources.dashboardUuid,
                  ])
                : Promise.resolve<Record<string, string>>({}),
        ]);
        const dashboardSlug = resources?.dashboardUuid
            ? dashboardSlugsByUuid[resources.dashboardUuid]
            : undefined;

        return {
            slug: source.app.slug,
            name: source.app.name,
            description: source.app.description,
            template: source.app.template,
            version: source.version,
            spaceSlug: source.spaceSlug,
            externalConnections: source.externalConnections,
            vizSchema: source.vizSchema,
            createdBy: source.createdBy,
            versionCount: source.versionCount,
            newerVersion: source.newerVersion,
            context: {
                charts: contextCharts.flatMap((chart) => {
                    const chartSlug = chartSlugsByUuid[chart.chartUuid];
                    return chartSlug === undefined
                        ? []
                        : [
                              {
                                  slug: chartSlug,
                                  name: chart.chartName,
                                  kind: chart.chartKind,
                                  linkLive: chart.linkLive ?? false,
                              },
                          ];
                }),
                dashboard:
                    dashboardSlug !== undefined && resources?.dashboardName
                        ? { slug: dashboardSlug, name: resources.dashboardName }
                        : null,
                files: (resources?.files ?? []).map((file) => file.filename),
                imageCount: resources?.images.length ?? 0,
                externalConnectionAliases: (
                    resources?.externalConnections ?? []
                ).map((connection) => connection.alias),
            },
            dataReferences: dataReferences
                ? AiAgentToolsService.aggregateDataAppDataReferences(
                      dataReferences,
                      chartSlugsByUuid,
                  )
                : null,
        };
    }

    private resolveUrl(
        context: AiAgentToolsRuntimeContext,
        { url }: Parameters<ResolveUrlFn>[0],
    ): ReturnType<ResolveUrlFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.resolveUrl`,
            { url },
            async () => {
                const siteOrigin = new URL(this.lightdashConfig.siteUrl).origin;
                if (/^https?:\/\//i.test(url)) {
                    let origin: string;
                    try {
                        origin = new URL(url).origin;
                    } catch {
                        throw new ParameterError(`"${url}" is not a valid URL`);
                    }
                    if (origin !== siteOrigin) {
                        throw new ParameterError(
                            `"${url}" does not belong to this instance (${siteOrigin}), so it cannot be resolved`,
                        );
                    }
                }

                const shareNanoid = matchShareUrlNanoid(url);
                if (shareNanoid === null) {
                    return { isShareLink: false };
                }

                // Resolving through ShareService enforces the caller's org
                // membership before revealing the destination.
                const share = await this.shareService.getShareUrl(
                    context.account,
                    shareNanoid,
                );
                return {
                    isShareLink: true,
                    url: new URL(
                        `${share.path}${share.params}`,
                        this.lightdashConfig.siteUrl,
                    ).href,
                };
            },
        );
    }

    private editContent(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<EditContentFn>[0],
    ): ReturnType<EditContentFn> {
        if (args.type === 'document') {
            return this.assertThreadNotBound(
                context,
                'document',
                'update',
                'Documents cannot be edited here.',
            ).then(() =>
                this.editDocumentContent(context, args.slug, args.documentEdit),
            );
        }
        if (args.type === 'composer_chart') {
            return wrapSentryTransaction(
                `${AiAgentToolsService.transactionPrefix(context)}.editContent`,
                { slug: args.slug, type: args.type },
                () => this.editComposerChart(context, args),
            );
        }
        const { slug, type, patch } = args;
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.editContent`,
            { slug, type },
            async () => {
                if (!Array.isArray(patch)) {
                    throw new ParameterError(
                        'Patch must be an RFC6902 patch array',
                    );
                }
                this.aiAgentContentValidation.validatePatch(type, patch);

                const bound = await this.getBoundResource(context);
                const boundDashboard =
                    bound?.type === 'dashboard' ? bound : null;
                if (boundDashboard && type === 'sql_chart') {
                    await this.refuseOutsideThreadBinding(context, {
                        objectType: 'sql_chart',
                        action: 'update',
                        bound: boundDashboard,
                        reason: 'SQL charts cannot be saved in a dashboard, so they cannot be edited here.',
                    });
                }
                if (
                    boundDashboard &&
                    type === 'dashboard' &&
                    slug !== boundDashboard.slug
                ) {
                    await this.refuseOutsideThreadBinding(context, {
                        objectType: 'dashboard',
                        action: 'update',
                        bound: boundDashboard,
                        reason: 'Only that dashboard can be edited.',
                    });
                }
                if (
                    bound?.type === 'chart' &&
                    (type !== 'chart' || slug !== bound.slug)
                ) {
                    await this.refuseOutsideThreadBinding(context, {
                        objectType: type,
                        action: 'update',
                        bound,
                        reason: 'Only that chart can be edited.',
                    });
                }

                // Never edit another type in place; name it so the agent retries.
                const { value: currentContent, type: foundType } =
                    await readWithContentTypeFallback({
                        slug,
                        type,
                        types: ['dashboard', 'chart', 'sql_chart'],
                        read: (readType) =>
                            this.readContentAsCode(
                                context,
                                { slug, type: readType },
                                readType === type ? 'update' : 'read',
                            ),
                    });
                if (foundType !== type) {
                    throw new NotFoundError(
                        `No ${type} "${slug}" could be edited; "${slug}" is a ${foundType}. Edit it with type ${foundType}.`,
                    );
                }
                // Charts can be persisted with a null `chartConfig.config` (e.g.
                // table charts with no viz settings). The chart-as-code schema
                // accepts an object or an absent config but rejects null, so
                // normalize null -> absent before patching/validating — matching
                // how the i18n chart-as-code schema coalesces it.
                if (
                    currentContent.type === 'chart' &&
                    currentContent.content.chartConfig.config == null
                ) {
                    delete currentContent.content.chartConfig.config;
                }
                const versionBefore =
                    await this.coderService.getCurrentContentVersionBySlug(
                        context.user,
                        context.projectUuid,
                        type,
                        slug,
                    );
                const patchedContent: unknown = JsonPatch.applyPatch(
                    structuredClone(currentContent.content),
                    patch,
                    true,
                ).newDocument;
                let patchedSlug = slug;
                let uuid: string | undefined;

                switch (type) {
                    case 'dashboard': {
                        this.validateContentAsCode(type, patchedContent);
                        await this.assertContentSpaceInScope(
                            context,
                            patchedContent.spaceSlug,
                            `${AiAgentToolsService.getContentTypeLabel(
                                type,
                            )} "${slug}" was not found`,
                            'update',
                        );
                        patchedSlug =
                            patchedContent.slug.length > 0
                                ? patchedContent.slug
                                : slug;
                        const promotionChanges =
                            await this.coderService.upsertDashboard(
                                context.user,
                                context.projectUuid,
                                slug,
                                patchedContent,
                                {
                                    force: true,
                                    authorization: 'space_access',
                                    syncEnabled: false,
                                },
                            );
                        uuid = promotionChanges.dashboards[0]?.data.uuid;
                        break;
                    }
                    case 'chart': {
                        this.validateContentAsCode(type, patchedContent);
                        if (context.source === 'ai_agent') {
                            assertAgentKeepsChartMerge(
                                patchedContent,
                                currentContent.type === 'chart'
                                    ? currentContent.content
                                    : undefined,
                            );
                        }
                        if (
                            boundDashboard &&
                            ((currentContent.content as ChartAsCode)
                                .dashboardSlug !== boundDashboard.slug ||
                                patchedContent.dashboardSlug !==
                                    boundDashboard.slug)
                        ) {
                            await this.refuseOutsideThreadBinding(context, {
                                objectType: 'chart',
                                action: 'update',
                                bound: boundDashboard,
                                reason: 'Only charts saved in that dashboard can be edited, and they must stay in it. To change another chart, create a new chart saved in the dashboard instead.',
                            });
                        }
                        await this.assertContentSpaceInScope(
                            context,
                            patchedContent.spaceSlug,
                            `${AiAgentToolsService.getContentTypeLabel(
                                type,
                            )} "${slug}" was not found`,
                            'update',
                        );
                        patchedSlug =
                            patchedContent.slug.length > 0
                                ? patchedContent.slug
                                : slug;
                        const promotionChanges =
                            await this.coderService.upsertChart(
                                context.user,
                                context.projectUuid,
                                slug,
                                patchedContent,
                                {
                                    force: true,
                                    authorization: 'space_access',
                                    syncEnabled: false,
                                },
                            );
                        uuid = promotionChanges.charts[0]?.data.uuid;
                        break;
                    }
                    case 'sql_chart': {
                        if (args.type !== 'sql_chart') {
                            throw new ParameterError('Invalid content type');
                        }
                        uuid = await this.saveEditedSqlChart(context, {
                            slug,
                            current: currentContent.content as SqlChartAsCode,
                            patch,
                            patched: patchedContent,
                            approveSql: args.approveSql,
                        });
                        break;
                    }
                    default:
                        return assertUnreachable(type, 'Invalid content type');
                }

                const editedContent = await this.readContentAsCode(context, {
                    slug: patchedSlug,
                    type,
                });
                const versionAfter =
                    await this.coderService.getCurrentContentVersionBySlug(
                        context.user,
                        context.projectUuid,
                        type,
                        patchedSlug,
                    );

                if (!uuid) {
                    throw new NotFoundError(
                        `Edited ${type} "${patchedSlug}" was not found`,
                    );
                }

                return {
                    ...editedContent,
                    uuid,
                    href:
                        editedContent.type === 'sql_chart'
                            ? editedContent.href
                            : AiAgentToolsService.getContentUrl(
                                  context,
                                  editedContent.type,
                                  uuid,
                              ),
                    versionUuids: {
                        before: versionBefore?.versionUuid ?? null,
                        after: versionAfter?.versionUuid ?? null,
                    },
                } as Awaited<ReturnType<EditContentFn>>;
            },
        );
    }

    private createContent(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<CreateContentFn>[0],
    ): ReturnType<CreateContentFn> {
        if (args.type === 'document') {
            return this.assertThreadNotBound(
                context,
                'document',
                'create',
                'Documents cannot be created here.',
            ).then(() => this.createDocumentContent(context, args.content));
        }
        if (args.type === 'composer_chart') {
            return wrapSentryTransaction(
                `${AiAgentToolsService.transactionPrefix(context)}.createContent`,
                { slug: args.content.name, type: args.type },
                () => this.createComposerChart(context, args),
            );
        }
        const { type, content } = args;
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.createContent`,
            { slug: content.slug, type },
            async () => {
                this.aiAgentContentValidation.validateNewContent(type, content);
                if (context.source === 'ai_agent' && type === 'chart') {
                    assertAgentKeepsChartMerge(content, undefined);
                }
                const bound = await this.getBoundResource(context);
                if (bound?.type === 'chart') {
                    await this.refuseOutsideThreadBinding(context, {
                        objectType: type,
                        action: 'create',
                        bound,
                        reason: 'New content cannot be created here. Edit that chart instead.',
                    });
                }
                if (bound?.type === 'dashboard') {
                    switch (type) {
                        case 'dashboard':
                            await this.refuseOutsideThreadBinding(context, {
                                objectType: 'dashboard',
                                action: 'create',
                                bound,
                                reason: 'New dashboards cannot be created here. Edit that dashboard instead.',
                            });
                            break;
                        case 'chart':
                            if (
                                (content as ChartAsCode).dashboardSlug !==
                                bound.slug
                            ) {
                                await this.refuseOutsideThreadBinding(context, {
                                    objectType: 'chart',
                                    action: 'create',
                                    bound,
                                    reason: `New charts must be saved in it. Set dashboardSlug to "${bound.slug}".`,
                                });
                            }
                            break;
                        case 'sql_chart':
                            await this.refuseOutsideThreadBinding(context, {
                                objectType: 'sql_chart',
                                action: 'create',
                                bound,
                                reason: 'SQL charts cannot be saved in a dashboard, so they cannot be created here.',
                            });
                            break;
                        default:
                            assertUnreachable(type, 'Invalid content type');
                    }
                }
                await this.assertContentSpaceInScope(
                    context,
                    content.spaceSlug,
                    `Space "${content.spaceSlug}" was not found`,
                    'create',
                );

                switch (type) {
                    case 'dashboard': {
                        const promotionChanges =
                            await this.coderService.upsertDashboard(
                                context.user,
                                context.projectUuid,
                                content.slug,
                                content,
                                {
                                    mode: 'create',
                                    authorization: 'space_access',
                                    syncEnabled: false,
                                },
                            );
                        const finalSlug =
                            promotionChanges.dashboards[0]?.data.slug ??
                            content.slug;
                        const uuid = promotionChanges.dashboards[0]?.data.uuid;
                        if (!uuid) {
                            throw new NotFoundError(
                                `Created dashboard "${finalSlug}" was not found`,
                            );
                        }
                        const createdContent = await this.readContentAsCode(
                            context,
                            {
                                slug: finalSlug,
                                type,
                            },
                        );
                        return {
                            ...createdContent,
                            uuid,
                            href: AiAgentToolsService.getContentUrl(
                                context,
                                'dashboard',
                                uuid,
                            ),
                        };
                    }
                    case 'chart': {
                        const promotionChanges =
                            await this.coderService.upsertChart(
                                context.user,
                                context.projectUuid,
                                content.slug,
                                content,
                                {
                                    mode: 'create',
                                    authorization: 'space_access',
                                    syncEnabled: false,
                                },
                            );
                        const finalSlug =
                            promotionChanges.charts[0]?.data.slug ??
                            content.slug;
                        const uuid = promotionChanges.charts[0]?.data.uuid;
                        if (!uuid) {
                            throw new NotFoundError(
                                `Created chart "${finalSlug}" was not found`,
                            );
                        }
                        const createdContent = await this.readContentAsCode(
                            context,
                            {
                                slug: finalSlug,
                                type,
                            },
                        );
                        return {
                            ...createdContent,
                            uuid,
                            href: AiAgentToolsService.getContentUrl(
                                context,
                                'chart',
                                uuid,
                            ),
                        };
                    }
                    case 'sql_chart':
                        return this.createSqlChart(
                            context,
                            content,
                            args.approveSql,
                        );
                    default:
                        return assertUnreachable(type, 'Invalid content type');
                }
            },
        );
    }

    /** Every check of a composer chart edit short of saving it, so approval asks only for a save that can happen. */
    private async prepareComposerChartEdit(
        context: AiAgentToolsRuntimeContext,
        {
            slug: composerChartUuidOrSlug,
            patch,
        }: Parameters<PrepareComposerChartEditFn>[0],
    ): Promise<{
        slug: string;
        edited: ComposerChartAsCode;
        versionUuid: string | null;
        sqlNodes: SqlApprovalNode[];
        spaceEdit: SpaceComposerChartEdit | null;
    }> {
        if (!Array.isArray(patch)) {
            throw new ParameterError('Patch must be an RFC6902 patch array');
        }
        const { account } = context;
        assertRegisteredAccount(account);
        this.aiAgentContentValidation.validatePatch('composer_chart', patch);
        const bound = await this.getBoundResource(context);
        if (bound?.type === 'chart') {
            await this.refuseOutsideThreadBinding(context, {
                objectType: 'composer_chart',
                action: 'update',
                bound,
                reason: 'Only that chart can be edited.',
            });
        }
        const { current, composerChartUuid } =
            await this.readComposerChartForAgent(
                context,
                composerChartUuidOrSlug,
                'update',
            );
        const { slug } = current.content;
        if (
            bound?.type === 'dashboard' &&
            current.content.dashboardSlug !== bound.slug
        ) {
            await this.refuseOutsideThreadBinding(context, {
                objectType: 'composer_chart',
                action: 'update',
                bound,
                reason: 'Only fusion queries on that dashboard can be edited.',
            });
        }
        const patched: unknown = JsonPatch.applyPatch(
            structuredClone(current.content),
            patch,
            true,
        ).newDocument;
        this.aiAgentContentValidation.validateContent(
            'composer_chart',
            patched,
        );
        const edited = patched as ComposerChartAsCode;
        // A root replace skips the banned-path check
        if (
            edited.slug !== current.content.slug ||
            edited.contentType !== current.content.contentType ||
            (edited.dashboardSlug ?? null) !==
                (current.content.dashboardSlug ?? null)
        ) {
            throw new ParameterError(
                'slug, contentType and dashboardSlug of a fusion query cannot change.',
            );
        }
        const { versionUuid } =
            await this.coderService.getCurrentContentVersionBySlug(
                context.user,
                context.projectUuid,
                'composer_chart',
                slug,
            );
        const spaceEdit =
            current.content.dashboardSlug === null
                ? await this.prepareSpaceComposerChartEdit(context, {
                      composerChartUuid,
                      current: current.content,
                      edited,
                  })
                : null;

        const newSqlNodes = AiAgentToolsService.getNewWarehouseSqlNodes(
            current.content.pipeline,
            edited.pipeline,
        );
        if (newSqlNodes.length > 0) {
            // Approval previews the patch, so new SQL must be written there as text.
            const patchSql = getComposerChartPatchSql(patch);
            const unseen = newSqlNodes.filter(
                ({ sql }) => !patchSql.includes(sql),
            );
            if (unseen.length > 0) {
                throw new ParameterError(
                    `Set the sql of node ${unseen
                        .map(({ nodeId }) => `"${nodeId}"`)
                        .join(
                            ', ',
                        )} as a string value in the patch; SQL moved or copied from elsewhere cannot be approved.`,
                );
            }
            await this.assertToolEffectAllowed(
                context,
                'editContent.composer_chart_sql',
            );
        }
        const project = {
            organizationUuid: context.organizationUuid,
            projectUuid: context.projectUuid,
        };
        if (spaceEdit?.write === 'version') {
            await this.composerChartService.preflightWrite(account, project, {
                pipeline: edited.pipeline,
                chart: await this.coderService.toStoredComposerChart(
                    context.projectUuid,
                    edited.chart,
                ),
            });
        } else if (newSqlNodes.length > 0) {
            await this.composerChartService.preflightPipeline(
                account,
                project,
                edited.pipeline,
            );
        }
        return {
            slug,
            edited,
            versionUuid,
            spaceEdit,
            sqlNodes: newSqlNodes,
        };
    }

    /** What an edit of a space-owned chart writes, after every write check it needs. */
    private async prepareSpaceComposerChartEdit(
        context: AiAgentToolsRuntimeContext,
        {
            composerChartUuid,
            current,
            edited,
        }: {
            composerChartUuid: UUID;
            current: ComposerChartAsCode;
            edited: ComposerChartAsCode;
        },
    ): Promise<SpaceComposerChartEdit> {
        const { account } = context;
        assertRegisteredAccount(account);
        const targetSpaceUuid =
            edited.spaceSlug === current.spaceSlug
                ? null
                : await this.findTargetSpace(
                      context,
                      edited.spaceSlug,
                      'update',
                  );
        await this.composerChartService.preflightSpaceChartEdit(
            account,
            context.projectUuid,
            composerChartUuid,
            { targetSpaceUuid },
        );
        const getWrite = (): SpaceComposerChartEdit['write'] => {
            if (
                !isEqual(current.pipeline, edited.pipeline) ||
                !isEqual(current.chart, edited.chart)
            ) {
                return 'version';
            }
            return edited.name !== current.name ||
                (edited.description ?? null) !== (current.description ?? null)
                ? 'rename'
                : 'none';
        };
        return {
            composerChartUuid,
            write: getWrite(),
            targetSpaceUuid,
            read: {
                name: current.name,
                description: current.description ?? null,
                spaceSlug: current.spaceSlug,
            },
        };
    }

    /** The one space at a path that the agent reaches and may write to. */
    private async findTargetSpace(
        context: AiAgentToolsRuntimeContext,
        spaceSlug: string,
        action: 'create' | 'update',
    ): Promise<UUID> {
        const notFound = `Space "${spaceSlug}" was not found`;
        const spaces = await this.spaceModel.find({
            projectUuid: context.projectUuid,
            path: getLtreePathFromContentAsCodePath(spaceSlug),
        });
        const [space] = spaces;
        if (!space) {
            throw new NotFoundError(notFound);
        }
        if (spaces.length > 1) {
            throw new ParameterError(
                action === 'create'
                    ? `More than one space has the path "${spaceSlug}", so the chart cannot be saved there by path.`
                    : `More than one space has the path "${spaceSlug}", so this edit cannot move the chart there. Move the chart from its page instead.`,
            );
        }
        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                space.uuid,
            )
        ) {
            await this.recordRefusal(
                context,
                'content',
                action,
                'agent_scope',
                'content_outside_agent_scope',
                undefined,
                null,
            );
            throw new NotFoundError(notFound);
        }
        await this.assertSpaceWritable(
            context,
            'content',
            action,
            space.uuid,
            null,
        );
        return space.uuid;
    }

    /** The query node store this conversation reads: an agent thread, or an MCP query session the caller owns. */
    private async getComposerNodeScope(
        context: AiAgentToolsRuntimeContext,
        sessionId: string | null,
    ): Promise<{ scope: ComposerQueryNodeScope; scopeName: string }> {
        if (context.source === 'mcp') {
            if (sessionId === null) {
                throw new ParameterError(
                    'sessionId is required: pass the sessionId the query result returned for this node.',
                );
            }
            const owned = await this.aiAgentModel.useComposerSession({
                sessionUuid: sessionId,
                userUuid: context.user.userUuid,
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
            });
            if (!owned) {
                throw new ParameterError(
                    `sessionId "${sessionId}" is unknown or belongs to another user or project: pass the sessionId the query result returned for this node.`,
                );
            }
            return {
                scope: composerSessionScope(sessionId),
                scopeName: 'session',
            };
        }
        if (!context.threadUuid) {
            throw new ParameterError(
                'Fusion queries can only be saved from a query node inside a conversation.',
            );
        }
        return {
            scope: threadComposerQueryScope(context.threadUuid),
            scopeName: 'conversation',
        };
    }

    /** The node's result columns as stored when query ran it; runs the node only for nodes stored without them. */
    private async getComposerNodeResultColumns(
        context: AiAgentToolsRuntimeContext,
        scope: ComposerQueryNodeScope,
        queries: SourceQuery[],
        nodeId: string,
    ): Promise<ResultColumn[]> {
        const stored = await this.aiAgentModel.findComposerQueryNodeColumns({
            scope,
            nodeId,
        });
        if (stored) return stored;
        const run = await this.runComposerQueries(context, {
            queries,
            terminalNodeId: nodeId,
            otherUnreadNodeIds: [],
            sampleNodeIds: [],
            deadlineMs: Date.now() + 5 * 60 * 1000,
            timeoutMessage: 'Pipeline timed out after 5 minutes.',
        });
        if (run.status !== 'success') {
            throw new ParameterError(
                `Node "${nodeId}" did not run, so nothing was saved: ${
                    run.status === 'failure' ? run.error : 'it timed out'
                }`,
            );
        }
        return Object.values(run.terminal.columns);
    }

    /** Builds the pipeline and chart from a query node as the UI's Save does; the node's SQL was approved when query ran it. */
    private async buildComposerChartFromNode(
        context: AiAgentToolsRuntimeContext,
        content: ToolComposerChartFromNode,
    ): Promise<{
        pipeline: ComposerChartPipeline;
        chart: ComposerStoredChart;
    }> {
        const { nodeId, vizConfig, name, description } = content;
        const { scope, scopeName } = await this.getComposerNodeScope(
            context,
            content.sessionId,
        );
        const nodes = await this.aiAgentModel.listComposerQueryNodes(scope);
        const node = nodes.find((n) => n.nodeId === nodeId);
        if (!node) {
            throw new ParameterError(
                `Node "${nodeId}" is not a node of this ${scopeName}; run it with query first.`,
            );
        }
        const queries = buildComposerArtifactPipeline({
            queries: [node],
            threadNodes: nodes,
        });
        const resolved =
            vizConfig.type === 'custom'
                ? await this.resolveCustomChartType(
                      context,
                      vizConfig.customChartTypeSlug,
                  )
                : null;
        let storedVizConfig: ComposerStoredChartVizConfig;
        if (vizConfig.type !== 'custom') {
            storedVizConfig = vizConfig;
        } else if (resolved) {
            storedVizConfig = {
                ...vizConfig,
                dataAppVizUuid: resolved.dataAppVizUuid,
                dataAppVizVersion: resolved.dataAppVizVersion,
            };
        } else {
            throw new ParameterError(
                `Custom chart type "${vizConfig.customChartTypeSlug}" was not found in this project.`,
            );
        }
        const draft = getComposerChartSaveDraft({
            config: toComposerChartArtifactVersion({
                title: name,
                description,
                queries,
                terminalNodeId: nodeId,
                vizConfig: storedVizConfig,
            }).vizConfig,
            columns: await this.getComposerNodeResultColumns(
                context,
                scope,
                queries,
                nodeId,
            ),
            metadata: { title: name, description: description ?? '' },
            customChartType: resolved && {
                status: 'ready',
                slots: resolved.schema.fields,
            },
        });
        if (draft.status === 'unavailable') {
            throw new ParameterError(
                `Node "${nodeId}" cannot be saved as a fusion query: ${draft.reason}.`,
            );
        }
        return { pipeline: draft.pipeline, chart: draft.chart };
    }

    /** Full JSON: its warehouse SQL waits on approval after every other check. */
    private async buildComposerChartFromJson(
        context: AiAgentToolsRuntimeContext,
        account: RegisteredAccount,
        owner: ComposerChartOwner,
        content: ToolComposerChartAsCodeContent,
        approveSql: ApproveSqlFn | null,
    ): Promise<{
        pipeline: ComposerChartPipeline;
        chart: ComposerStoredChart;
    }> {
        const pipeline = parseComposerPipeline(content.pipeline);
        const chart = await this.coderService.toStoredComposerChart(
            context.projectUuid,
            content.chart as ComposerStoredChartAsCode,
        );
        // The same SQL the approval check read from the call.
        const sqlNodes = getSqlApprovalNodes({
            type: 'composer_chart',
            content,
        });
        if (sqlNodes.length === 0) return { pipeline, chart };
        if (!approveSql) {
            throw new ForbiddenError(COMPOSER_CHART_SQL_DISABLED_MESSAGE);
        }
        await this.assertToolEffectAllowed(
            context,
            'createContent.composer_chart_sql',
        );
        await this.composerChartService.preflightCreate(
            account,
            context.projectUuid,
            { owner, pipeline, chart },
        );
        await approveSql({
            nodes: sqlNodes,
            chartName: content.name,
            sqlChanged: true,
        });
        return { pipeline, chart };
    }

    /** The owner a create names: a dashboard (the bound one in a dashboard thread), or else a space. */
    private async getComposerChartCreateOwner(
        context: AiAgentToolsRuntimeContext,
        {
            dashboardSlug = null,
            spaceSlug = null,
        }: Pick<
            CreateComposerChartArgs['content'],
            'dashboardSlug' | 'spaceSlug'
        >,
    ): Promise<ComposerChartOwner> {
        const bound = await this.getBoundResource(context);
        if (dashboardSlug === null) {
            if (bound !== null) {
                await this.refuseOutsideThreadBinding(context, {
                    objectType: 'composer_chart',
                    action: 'create',
                    bound,
                    reason:
                        bound.type === 'dashboard'
                            ? `Fusion queries can only be saved to that dashboard. Set dashboardSlug to "${bound.slug}".`
                            : 'New content cannot be created here. Edit that chart instead.',
                });
            }
            if (spaceSlug === null) {
                throw new ParameterError(
                    'A fusion query saved without a dashboard needs a spaceSlug.',
                );
            }
            return {
                type: 'space',
                spaceUuid: await this.findTargetSpace(
                    context,
                    spaceSlug,
                    'create',
                ),
            };
        }
        const dashboard = await this.dashboardService.getByIdOrSlug(
            context.user,
            dashboardSlug,
            { projectUuid: context.projectUuid },
        );
        if (
            bound !== null &&
            (bound.type !== 'dashboard' || bound.slug !== dashboard.slug)
        ) {
            await this.refuseOutsideThreadBinding(context, {
                objectType: 'composer_chart',
                action: 'create',
                bound,
                reason: 'Fusion queries can only be saved to that dashboard.',
            });
        }
        await this.assertDashboardSpaceInScope(
            context,
            dashboard.uuid,
            `Dashboard "${dashboardSlug}" was not found`,
            'update',
        );
        return { type: 'dashboard', dashboardUuid: dashboard.uuid };
    }

    /** Saves as the UI's Save does: into a space, or onto a dashboard with its tile at the bottom of the first tab. */
    private async createComposerChart(
        context: AiAgentToolsRuntimeContext,
        { content, approveSql }: CreateComposerChartArgs,
    ): Promise<
        Extract<
            Awaited<ReturnType<CreateContentFn>>,
            { type: 'composer_chart' }
        >
    > {
        const { account } = context;
        assertRegisteredAccount(account);
        const { name, description } = content;
        await this.assertComposerChartsEnabled(
            context,
            'Saved fusion queries are not enabled for this organization',
        );
        const owner = await this.getComposerChartCreateOwner(context, content);

        const { pipeline, chart } =
            content.from === 'node'
                ? await this.buildComposerChartFromNode(context, content)
                : await this.buildComposerChartFromJson(
                      context,
                      account,
                      owner,
                      content,
                      approveSql,
                  );
        const composerChart = await this.composerChartService.create(
            account,
            context.projectUuid,
            {
                dashboardUuid:
                    owner.type === 'dashboard' ? owner.dashboardUuid : null,
                spaceUuid: owner.type === 'space' ? owner.spaceUuid : null,
                name,
                description,
                pipeline,
                chart,
            },
        );
        if (owner.type === 'space') {
            const saved = await this.readComposerChartAsCode(
                context,
                composerChart.uuid,
            );
            return { ...saved, uuid: composerChart.uuid };
        }
        // Re-read, unrecorded as a view: the layout may have changed while the SQL awaited approval.
        const current = await this.dashboardModel.getByIdOrSlug(
            owner.dashboardUuid,
            { projectUuid: context.projectUuid },
        );
        const tabUuid = [...current.tabs].sort((a, b) => a.order - b.order)[0]
            ?.uuid;
        const tile: CreateDashboardComposerChartTile = {
            uuid: randomUUID(),
            type: DashboardTileTypes.COMPOSER_CHART,
            tabUuid,
            properties: {
                title: name,
                hideTitle: chart.chartConfig.type === ChartType.BIG_NUMBER,
                composerChartUuid: composerChart.uuid,
                chartName: name,
            },
            ...getDefaultChartTileSize(chart.chartConfig.type),
            // Each tab is its own canvas, so the tile goes below its own tab's tiles.
            y: current.tiles
                .filter((t) => (t.tabUuid ?? null) === (tabUuid ?? null))
                .reduce((bottom, t) => Math.max(bottom, t.y + t.h), 0),
        };
        await this.dashboardService.update(
            context.user,
            owner.dashboardUuid,
            {
                filters: current.filters,
                tiles: [...current.tiles, tile],
                tabs: current.tabs,
            },
            { projectUuid: context.projectUuid },
        );
        const saved = await this.readComposerChartAsCode(
            context,
            composerChart.slug,
        );
        return { ...saved, uuid: composerChart.uuid };
    }

    /** Saved in place as a new version; only new warehouse SQL waits for approval. */
    private async editComposerChart(
        context: AiAgentToolsRuntimeContext,
        {
            slug: composerChartUuidOrSlug,
            patch,
            approveSql,
        }: Extract<Parameters<EditContentFn>[0], { type: 'composer_chart' }>,
    ): Promise<
        Extract<Awaited<ReturnType<EditContentFn>>, { type: 'composer_chart' }>
    > {
        const { slug, edited, versionUuid, sqlNodes, spaceEdit } =
            await this.prepareComposerChartEdit(context, {
                slug: composerChartUuidOrSlug,
                patch,
            });
        if (sqlNodes.length > 0) {
            if (!approveSql) {
                throw new ForbiddenError(COMPOSER_CHART_SQL_DISABLED_MESSAGE);
            }
            await approveSql({
                nodes: sqlNodes,
                chartName: edited.name,
                sqlChanged: true,
            });
        }

        // Approval can wait minutes; never save over a version this edit did not read.
        const versionBeforeSave =
            await this.coderService.getCurrentContentVersionBySlug(
                context.user,
                context.projectUuid,
                'composer_chart',
                slug,
            );
        if (versionBeforeSave.versionUuid !== versionUuid) {
            throw new ParameterError(composerChartChangedWhileWaiting(slug));
        }
        const { account } = context;
        assertRegisteredAccount(account);
        if (spaceEdit !== null) {
            return this.saveSpaceComposerChartEdit(context, {
                slug,
                edited,
                versionUuid,
                spaceEdit,
            });
        }
        const { composerChartUuid } =
            await this.coderService.upsertComposerChart(
                context.user,
                account,
                context.projectUuid,
                slug,
                edited,
                { authorization: 'space_access' },
            );
        return this.readEditedComposerChart(context, {
            slug,
            composerChartUuid,
            versionUuid,
            warnings: [],
        });
    }

    private async readEditedComposerChart(
        context: AiAgentToolsRuntimeContext,
        {
            slug,
            composerChartUuid,
            versionUuid,
            warnings,
        }: {
            slug: string;
            composerChartUuid: UUID;
            versionUuid: string | null;
            warnings: string[];
        },
    ): Promise<
        Extract<Awaited<ReturnType<EditContentFn>>, { type: 'composer_chart' }>
    > {
        // By uuid: a slug can look like a uuid
        const saved = await this.readComposerChartAsCode(
            context,
            composerChartUuid,
        );
        const versionAfter =
            await this.coderService.getCurrentContentVersionBySlug(
                context.user,
                context.projectUuid,
                'composer_chart',
                slug,
            );
        return {
            ...saved,
            uuid: composerChartUuid,
            versionUuids: {
                before: versionUuid,
                after: versionAfter.versionUuid,
            },
            warnings,
        };
    }

    private async saveSpaceComposerChartEdit(
        context: AiAgentToolsRuntimeContext,
        {
            slug,
            edited,
            versionUuid,
            spaceEdit,
        }: {
            slug: string;
            edited: ComposerChartAsCode;
            versionUuid: string | null;
            spaceEdit: SpaceComposerChartEdit;
        },
    ): Promise<
        Extract<Awaited<ReturnType<EditContentFn>>, { type: 'composer_chart' }>
    > {
        const { account } = context;
        assertRegisteredAccount(account);
        const { composerChartUuid, targetSpaceUuid, read } = spaceEdit;
        const { composerChart: now, spaceUuid } =
            await this.findComposerChartForAgent(
                context,
                composerChartUuid,
                'update',
            );
        if (
            now.name !== read.name ||
            (now.description ?? null) !== read.description ||
            now.spaceSlug !== read.spaceSlug
        ) {
            throw new ParameterError(composerChartChangedWhileWaiting(slug));
        }
        if (spaceEdit.write === 'version') {
            // In place, in the space just checked: a moved or deleted chart is refused
            await this.composerChartService.writeFromCode(
                account,
                context.projectUuid,
                {
                    slug,
                    owner: null,
                    liveOwner: { type: 'space', spaceUuid },
                    name: edited.name,
                    description: edited.description ?? null,
                    pipeline: edited.pipeline,
                    chart: await this.coderService.toStoredComposerChart(
                        context.projectUuid,
                        edited.chart,
                    ),
                },
            );
        } else if (spaceEdit.write === 'rename') {
            await this.composerChartService.update(
                account,
                context.projectUuid,
                composerChartUuid,
                {
                    name: edited.name,
                    description: edited.description ?? null,
                },
            );
        }
        if (targetSpaceUuid !== null) {
            await this.composerChartService.moveToSpace(account, {
                projectUuid: context.projectUuid,
                itemUuid: composerChartUuid,
                targetSpaceUuid,
            });
        }
        const dashboards = await this.composerChartService.getDashboardsShowing(
            account,
            context.projectUuid,
            composerChartUuid,
        );
        return this.readEditedComposerChart(context, {
            slug,
            composerChartUuid,
            versionUuid,
            warnings:
                dashboards.length === 0
                    ? []
                    : [
                          `This chart shows on ${dashboards.length} dashboard${
                              dashboards.length === 1 ? '' : 's'
                          }: ${dashboards
                              .map(({ name }) => `"${name}"`)
                              .join(
                                  ', ',
                              )}. Those dashboards show the change too.`,
                      ],
        });
    }

    /** Warehouse SQL nodes whose SQL text the chart did not already run. */
    private static getNewWarehouseSqlNodes(
        before: ComposerChartPipeline,
        after: ComposerChartPipeline,
    ): SqlApprovalNode[] {
        const warehouseSql = (pipeline: ComposerChartPipeline) =>
            pipeline.nodes.flatMap((node) =>
                node.sourceType === QuerySourceType.SQL
                    ? [{ nodeId: node.nodeId, sql: node.sql }]
                    : [],
            );
        const existing = warehouseSql(before);
        return warehouseSql(after).filter(
            ({ sql }) => !existing.some((node) => node.sql === sql),
        );
    }

    /** Saves an edited SQL chart, asking for approval only when its SQL changed. */
    private async saveEditedSqlChart(
        context: AiAgentToolsRuntimeContext,
        {
            slug,
            current,
            patch,
            patched,
            approveSql,
        }: {
            slug: string;
            current: SqlChartAsCode;
            patch: unknown;
            patched: unknown;
            approveSql: ApproveSqlFn;
        },
    ): Promise<string | undefined> {
        await this.assertToolEffectAllowed(context, 'editContent.sql_chart');
        this.validateContentAsCode('sql_chart', patched);
        await this.assertContentSpaceInScope(
            context,
            patched.spaceSlug,
            `SQL chart "${slug}" was not found`,
            'update',
        );
        this.assertCanSaveSqlCharts(context);
        const sqlChanged = patched.sql !== current.sql;
        if (sqlChanged || doesPatchTouchSqlChartSql(patch)) {
            await approveSql({
                nodes: [{ nodeId: null, sql: patched.sql }],
                chartName: patched.name,
                sqlChanged,
            });
        }
        const promotionChanges = await this.coderService.upsertSqlChart(
            context.user,
            context.projectUuid,
            slug,
            patched,
            { authorization: 'space_access' },
        );
        return promotionChanges.charts[0]?.data.uuid;
    }

    private assertCanSaveSqlCharts(context: AiAgentToolsRuntimeContext) {
        if (
            this.createAuditedAbility(context.user).cannot(
                'manage',
                subject('CustomSql', {
                    organizationUuid: context.organizationUuid,
                    projectUuid: context.projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(SQL_CHART_SAVE_PERMISSION_MESSAGE);
        }
    }

    private async createSqlChart(
        context: AiAgentToolsRuntimeContext,
        content: SqlChartAsCode,
        approveSql: ApproveSqlFn,
    ) {
        await this.assertToolEffectAllowed(context, 'createContent.sql_chart');
        this.assertCanSaveSqlCharts(context);
        await approveSql({
            nodes: [{ nodeId: null, sql: content.sql }],
            chartName: content.name,
            sqlChanged: true,
        });

        const promotionChanges = await this.coderService.upsertSqlChart(
            context.user,
            context.projectUuid,
            content.slug,
            content,
            { mode: 'create', authorization: 'space_access' },
        );
        const created = promotionChanges.charts[0]?.data;
        if (!created?.uuid) {
            throw new NotFoundError(
                `Created SQL chart "${content.slug}" was not found`,
            );
        }
        const createdContent = await this.readContentAsCode(context, {
            slug: created.slug,
            type: 'sql_chart',
        });
        return { ...createdContent, uuid: created.uuid };
    }

    private validateContent({
        type,
        content,
    }: Parameters<ValidateContentFn>[0]): ReturnType<ValidateContentFn> {
        return this.aiAgentContentValidation.validateContent(type, content);
    }

    private createScheduledDelivery(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<CreateScheduledDeliveryFn>[0],
    ): ReturnType<CreateScheduledDeliveryFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(
                context,
            )}.createScheduledDelivery`,
            {
                resourceType: args.resourceType,
                resourceUuidOrSlug: args.resourceUuidOrSlug,
            },
            async () => {
                await this.assertRegisteredToolActor(
                    context,
                    'scheduler',
                    'create',
                    'Scheduled deliveries cannot be created from an embedded AI agent thread.',
                );
                const notFoundMessage = `${
                    args.resourceType === 'chart' ? 'Chart' : 'Dashboard'
                } "${args.resourceUuidOrSlug}" was not found`;
                // Model-level lookups: the service getters record a view event
                // per call. User authz is enforced by createScheduler.
                const bound = await this.getBoundResource(context);
                const refuseOutsideBinding = (resource: BoundResource) =>
                    this.refuseOutsideThreadBinding(context, {
                        objectType: 'scheduler',
                        action: 'create',
                        bound: resource,
                        reason:
                            resource.type === 'chart'
                                ? 'Scheduled deliveries can only be created for that chart.'
                                : 'Scheduled deliveries can only be created for that dashboard and the charts saved in it.',
                    });
                let scheduler;
                let resourceUuid;
                switch (args.resourceType) {
                    case 'chart': {
                        const chart = await this.savedChartModel.get(
                            args.resourceUuidOrSlug,
                            undefined,
                            { projectUuid: context.projectUuid },
                        );
                        if (
                            !AiAgentToolsService.hasAgentSpaceAccess(
                                context.spaceAccess,
                                chart.spaceUuid,
                            )
                        ) {
                            await this.recordRefusal(
                                context,
                                'scheduler',
                                'create',
                                'agent_scope',
                                'content_outside_agent_scope',
                            );
                            throw new NotFoundError(notFoundMessage);
                        }
                        if (
                            (bound?.type === 'dashboard' &&
                                chart.dashboardUuid !== bound.uuid) ||
                            (bound?.type === 'chart' &&
                                chart.uuid !== bound.uuid)
                        ) {
                            await refuseOutsideBinding(bound);
                        }
                        resourceUuid = chart.uuid;
                        scheduler =
                            await this.savedChartService.createScheduler(
                                context.user,
                                chart.uuid,
                                args.scheduler,
                            );
                        break;
                    }
                    case 'dashboard': {
                        const dashboard =
                            await this.dashboardModel.getByIdOrSlug(
                                args.resourceUuidOrSlug,
                                { projectUuid: context.projectUuid },
                            );
                        if (
                            !AiAgentToolsService.hasAgentSpaceAccess(
                                context.spaceAccess,
                                dashboard.spaceUuid,
                            )
                        ) {
                            await this.recordRefusal(
                                context,
                                'scheduler',
                                'create',
                                'agent_scope',
                                'content_outside_agent_scope',
                            );
                            throw new NotFoundError(notFoundMessage);
                        }
                        if (
                            bound &&
                            (bound.type === 'chart' ||
                                dashboard.uuid !== bound.uuid)
                        ) {
                            await refuseOutsideBinding(bound);
                        }
                        resourceUuid = dashboard.uuid;
                        scheduler = await this.dashboardService.createScheduler(
                            context.user,
                            dashboard.uuid,
                            args.scheduler,
                        );
                        break;
                    }
                    default:
                        return assertUnreachable(
                            args.resourceType,
                            'Invalid resource type',
                        );
                }
                await logAgentContentWrite({
                    model: this.agentActionLogModel,
                    agentIdentity: getContentWriteAgentIdentity({
                        userUuid: context.user.userUuid,
                        organizationUuid: context.user.organizationUuid,
                    }),
                    projectUuid: context.projectUuid,
                    objectType: 'scheduler',
                    objectUuid: scheduler.schedulerUuid,
                    versionUuid: null,
                    action: 'create',
                });
                const href = AiAgentToolsService.getScheduledDeliveryUrl(
                    context,
                    args.resourceType,
                    resourceUuid,
                    scheduler.schedulerUuid,
                );

                if (args.aiAugmentationPrompt === null) {
                    return {
                        scheduler,
                        resourceUuid,
                        href,
                        aiAugmentationAttached: false,
                        warnings: [],
                    };
                }

                const augmentation: SchedulerAiAugmentation = context.agentUuid
                    ? {
                          type: 'agent',
                          prompt: args.aiAugmentationPrompt,
                          agentUuid: context.agentUuid,
                          sourceThreadUuid: null,
                      }
                    : {
                          type: 'fast_model',
                          prompt: args.aiAugmentationPrompt,
                      };

                try {
                    await this.getSchedulerAiAugmentationService().upsertAugmentation(
                        context.user,
                        scheduler.schedulerUuid,
                        augmentation,
                    );
                    return {
                        scheduler,
                        resourceUuid,
                        href,
                        aiAugmentationAttached: true,
                        warnings: [],
                    };
                } catch (error) {
                    if (isAgentActionForbiddenError(error))
                        await this.recordRefusal(
                            context,
                            'scheduler_ai_augmentation',
                            'update',
                            'casl',
                            'scheduler_augmentation_forbidden',
                            error,
                        );
                    return {
                        scheduler,
                        resourceUuid,
                        href,
                        aiAugmentationAttached: false,
                        warnings: [
                            `AI augmentation could not be attached: ${getErrorMessage(
                                error,
                            )}. The delivery was created WITHOUT it — the user can add or fix the augmentation from the Scheduled deliveries UI, or remove the delivery there.`,
                        ],
                    };
                }
            },
        );
    }

    private async updateUserName(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<UpdateUserNameFn>[0],
    ): ReturnType<UpdateUserNameFn> {
        if (context.user.serviceAccount) {
            throw new ForbiddenError(
                'A service account name cannot be changed from an agent session',
            );
        }
        await this.userService.updateUser(context.user, {
            firstName: args.firstName.trim(),
            lastName: args.lastName.trim(),
        });
        await logAgentContentWrite({
            model: this.agentActionLogModel,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: context.user.userUuid,
                organizationUuid: context.user.organizationUuid,
            }),
            projectUuid: null,
            objectType: 'user',
            objectUuid: context.user.userUuid,
            versionUuid: null,
            action: 'update',
        });
    }

    private runAsyncQuery(
        context: AiAgentToolsRuntimeContext,
        metricQuery: Parameters<RunAsyncQueryFn>[0],
        _additionalMetrics: Parameters<RunAsyncQueryFn>[1],
        parameters: Parameters<RunAsyncQueryFn>[2],
        abortSignal?: AbortSignal,
        reuseQueryUuid?: string,
    ): ReturnType<RunAsyncQueryFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.runAsyncQuery`,
            metricQuery,
            async () => {
                abortSignal?.throwIfAborted();
                const explore = await this.getExploreForRuntime(context, {
                    table: metricQuery.exploreName,
                });
                const metricQueryFields = [
                    ...metricQuery.dimensions,
                    ...metricQuery.metrics,
                ];
                AiAgentToolsService.assertSelectedFieldsExist(
                    explore,
                    metricQueryFields,
                    (metricQuery.additionalMetrics ?? []) as Parameters<
                        typeof getItemMap
                    >[1],
                    metricQuery.customDimensions ?? [],
                );

                const isUnboundedDimensionScan =
                    context.source === 'ai_agent' &&
                    metricQuery.dimensions.length > 0 &&
                    metricQuery.metrics.length === 0 &&
                    Object.keys(metricQuery.filters ?? {}).length === 0;
                if (isUnboundedDimensionScan) {
                    throw new Error(
                        'This query would scan distinct values across an entire field. ' +
                            'Add a metric, a filter, or a narrower dimension before querying.',
                    );
                }

                await context.onWarehouseQuery?.();
                const result =
                    await this.asyncQueryService.executeMetricQueryAndGetResults(
                        {
                            account: context.account,
                            projectUuid: context.projectUuid,
                            metricQuery: {
                                ...metricQuery,
                                additionalMetrics: populateCustomMetricsSQL(
                                    metricQuery.additionalMetrics,
                                    explore,
                                ),
                            },
                            context: context.defaultQueryExecutionContext,
                            querySurface: context.querySurface,
                            parameters,
                            userAttributeOverrides:
                                context.userAttributeOverrides,
                            intrinsicUserAttributeOverrides:
                                context.intrinsicUserAttributeOverrides,
                            ...(context.invalidateQueryCache
                                ? { invalidateCache: true }
                                : {}),
                        },
                        { abortSignal },
                        ...(context.source === 'ai_agent' &&
                        context.enableRuntimeCache &&
                        reuseQueryUuid
                            ? ([reuseQueryUuid] as const)
                            : []),
                    );

                if (context.queryResultsExpirationMs) {
                    await this.asyncQueryService.extendQueryResultsExpiration({
                        account: context.account,
                        projectUuid: context.projectUuid,
                        queryUuid: result.queryUuid,
                        expiresAt: new Date(
                            Date.now() + context.queryResultsExpirationMs,
                        ),
                    });
                }

                return result;
            },
        );
    }

    private runSavedChartQuery(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<RunSavedChartQueryFn>[0],
    ): ReturnType<RunSavedChartQueryFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.runSavedChartQuery`,
            args,
            async () => {
                const limit = getValidAiQueryLimit(
                    args.limit,
                    this.lightdashConfig.ai.copilot.maxQueryLimit,
                );

                if (!args.dashboardSlug) {
                    await this.assertSavedChartSpaceInScope(
                        context,
                        args.chartUuid,
                        `Chart not found: ${args.chartUuid}`,
                        'read',
                    );
                    await this.assertSavedChartFieldsInScope(
                        context,
                        args.chartUuid,
                    );

                    await context.onWarehouseQuery?.();
                    return this.asyncQueryService.executeSavedChartQueryAndGetResults(
                        {
                            account: context.account,
                            projectUuid: context.projectUuid,
                            chartUuid: args.chartUuid,
                            limit,
                            context: context.defaultQueryExecutionContext,
                            querySurface: context.querySurface,
                            userAttributeOverrides:
                                context.userAttributeOverrides,
                            intrinsicUserAttributeOverrides:
                                context.intrinsicUserAttributeOverrides,
                            ...(context.invalidateQueryCache
                                ? { invalidateCache: true }
                                : {}),
                        },
                        undefined,
                        args.onQueryPrepared,
                    );
                }

                const dashboard = await this.dashboardService.getByIdOrSlug(
                    context.user,
                    args.dashboardSlug,
                    { projectUuid: context.projectUuid },
                );
                if (
                    !AiAgentToolsService.hasAgentSpaceAccess(
                        context.spaceAccess,
                        dashboard.spaceUuid,
                    )
                ) {
                    throw new NotFoundError(
                        `Dashboard not found: ${args.dashboardSlug}`,
                    );
                }
                const tile = dashboard.tiles.find(
                    (dashboardTile) =>
                        isDashboardChartTileType(dashboardTile) &&
                        dashboardTile.properties.savedChartUuid ===
                            args.chartUuid,
                );

                if (!tile) {
                    throw new NotFoundError(
                        `Chart ${args.chartUuid} not found on dashboard ${args.dashboardSlug}`,
                    );
                }
                await this.assertSavedChartFieldsInScope(
                    context,
                    args.chartUuid,
                );

                const { dateZoom, savedChart } =
                    await this.resolveDashboardTileDateZoom(
                        context,
                        dashboard,
                        tile.uuid,
                        args.chartUuid,
                    );

                await context.onWarehouseQuery?.();
                return this.asyncQueryService.executeDashboardChartQueryAndGetResults(
                    {
                        account: context.account,
                        projectUuid: context.projectUuid,
                        chartUuid: args.chartUuid,
                        dashboardUuid: dashboard.uuid,
                        tileUuid: tile.uuid,
                        dashboardFilters: dashboard.filters,
                        dashboardSorts: [],
                        ...(dateZoom ? { dateZoom } : {}),
                        ...(savedChart
                            ? { preloadedSavedChart: savedChart }
                            : {}),
                        limit,
                        context: context.defaultQueryExecutionContext,
                        querySurface: context.querySurface,
                        userAttributeOverrides: context.userAttributeOverrides,
                        intrinsicUserAttributeOverrides:
                            context.intrinsicUserAttributeOverrides,
                        ...(context.invalidateQueryCache
                            ? { invalidateCache: true }
                            : {}),
                    },
                    undefined,
                    args.onQueryPrepared,
                );
            },
        );
    }

    /** A tag-scoped agent may only run a saved chart whose explore and fields its tags expose. */
    private async assertSavedChartFieldsInScope(
        context: AiAgentToolsRuntimeContext,
        chartUuid: string,
    ) {
        if (!context.tags || context.tags.length === 0) return;

        const { metricQuery } = await this.savedChartService.get(
            chartUuid,
            context.account,
            { projectUuid: context.projectUuid },
        );
        const explore = await this.getExploreForRuntime(context, {
            table: metricQuery.exploreName,
        });
        AiAgentToolsService.assertSelectedFieldsExist(
            explore,
            [...metricQuery.dimensions, ...metricQuery.metrics],
            metricQuery.additionalMetrics ?? [],
            metricQuery.customDimensions ?? [],
        );
    }

    /** The date zoom the dashboard applies to the tile: the viewer's picks attached to the thread, else the saved grains. */
    private async resolveDashboardTileDateZoom(
        context: AiAgentToolsRuntimeContext,
        dashboard: Pick<Dashboard, 'uuid' | 'config'>,
        tileUuid: string,
        chartUuid: string,
    ): Promise<{
        dateZoom: DateZoom | undefined;
        /** Loaded for the x-axis field, so the query need not load it again */
        savedChart: SavedChartDAO | null;
    }> {
        // A viewer can pick a zoom on a dashboard that saves none, so a thread is always read
        const overrides = context.threadUuid
            ? await this.aiAgentModel.findThreadDashboardRuntimeOverrides(
                  context.threadUuid,
                  dashboard.uuid,
              )
            : null;
        const config = normalizeDateZoomConfig(dashboard.config);
        const savedGranularity = dashboard.config?.isDateZoomDisabled
            ? undefined
            : dashboard.config?.defaultDateZoomGranularity;
        // Absent: as saved. Null: the viewer cleared it.
        const globalGranularity =
            overrides?.dateZoom === undefined
                ? savedGranularity
                : overrides.dateZoom?.granularity;

        let savedChart: SavedChartDAO | null = null;
        let defaultXAxisFieldId: string | undefined;
        if (
            globalGranularity !== undefined &&
            getTileControl(config, tileUuid) === undefined
        ) {
            savedChart = await this.savedChartModel.get(chartUuid, undefined, {
                projectUuid: context.projectUuid,
            });
            defaultXAxisFieldId = getDateZoomXAxisFieldId(
                savedChart.chartConfig,
                await this.projectService.getExplore(
                    context.account,
                    context.projectUuid,
                    savedChart.metricQuery.exploreName,
                ),
            );
        }

        const dateZoom = resolveTileDateZoom({
            config,
            tileUuid,
            // A grain stored as saved gives way to the config, which may have changed since
            runtimeGranularities: Object.fromEntries(
                (overrides?.dateZoomControls ?? [])
                    .filter((control) => control.isViewerPick === true)
                    .map((control) => [control.uuid, control.granularity]),
            ),
            globalGranularity,
            defaultXAxisFieldId,
        });
        return { dateZoom, savedChart };
    }

    private runSqlJob(
        context: AiAgentToolsRuntimeContext,
        { sql, limit }: Parameters<RunSqlJobFn>[0],
    ): ReturnType<RunSqlJobFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.runSqlJob`,
            { sql: sql.slice(0, 500), limit },
            async () => {
                // Authoritative scope check. The runSql tool also checks, so
                // the model gets a well-worded error it can act on; this one
                // is what actually guarantees the query never reaches the
                // warehouse, whatever the tool layer does.
                await this.assertSqlInAgentScope(context, sql);

                await context.onWarehouseQuery?.();
                const { queryUuid } =
                    await this.asyncQueryService.executeAsyncSqlQuery({
                        account: context.account,
                        projectUuid: context.projectUuid,
                        sql,
                        limit,
                        context: context.defaultQueryExecutionContext,
                        querySurface: context.querySurface,
                        userAttributeOverrides: context.userAttributeOverrides,
                        intrinsicUserAttributeOverrides:
                            context.intrinsicUserAttributeOverrides,
                    });

                return this.waitForSqlResults(context, queryUuid, limit);
            },
        );
    }

    private getSqlChartForRuntime(
        context: AiAgentToolsRuntimeContext,
        slug: string,
    ): ReturnType<GetSqlChartFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.getSqlChart`,
            { slug },
            async () => {
                const sqlChart = await this.savedSqlService.getSqlChart(
                    context.user,
                    context.projectUuid,
                    undefined,
                    slug,
                );
                AiAgentToolsService.assertSpaceInAgentScope(
                    context,
                    sqlChart.space.uuid,
                    `SQL chart "${slug}" was not found`,
                );
                return AiAgentToolsService.toSqlChartSummary(sqlChart);
            },
        );
    }

    private runSqlChartQuery(
        context: AiAgentToolsRuntimeContext,
        { chartSlug, dashboardSlug }: Parameters<RunSqlChartQueryFn>[0],
    ): ReturnType<RunSqlChartQueryFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.runSqlChartQuery`,
            { chartSlug, dashboardSlug },
            async () => {
                const sqlChart = await this.savedSqlService.getSqlChart(
                    context.user,
                    context.projectUuid,
                    undefined,
                    chartSlug,
                );
                // Saved SQL is not the agent's own, but it still reads only what the agent may read.
                await this.assertSqlInAgentScope(context, sqlChart.sql);

                const effectiveLimit = getValidAiQueryLimit(
                    sqlChart.limit,
                    this.lightdashConfig.ai.copilot.maxQueryLimit,
                );
                const sqlChartQueryArgs = {
                    account: context.account,
                    projectUuid: context.projectUuid,
                    savedSqlUuid: sqlChart.savedSqlUuid,
                    limit: effectiveLimit,
                    context: context.defaultQueryExecutionContext,
                    querySurface: context.querySurface,
                    userAttributeOverrides: context.userAttributeOverrides,
                    intrinsicUserAttributeOverrides:
                        context.intrinsicUserAttributeOverrides,
                    ...(context.invalidateQueryCache
                        ? { invalidateCache: true }
                        : {}),
                };
                const summary = AiAgentToolsService.toSqlChartSummary(sqlChart);

                if (!dashboardSlug) {
                    AiAgentToolsService.assertSpaceInAgentScope(
                        context,
                        sqlChart.space.uuid,
                        `SQL chart "${chartSlug}" was not found`,
                    );
                    await context.onWarehouseQuery?.();
                    const { queryUuid } =
                        await this.asyncQueryService.executeAsyncSqlChartQuery(
                            sqlChartQueryArgs,
                        );
                    return {
                        ...(await this.waitForSqlResults(
                            context,
                            queryUuid,
                            effectiveLimit,
                        )),
                        sqlChart: summary,
                        limit: effectiveLimit,
                    };
                }

                // As for explore chart tiles, the dashboard's space grants access to its tiles.
                const dashboard = await this.dashboardService.getByIdOrSlug(
                    context.user,
                    dashboardSlug,
                    { projectUuid: context.projectUuid },
                );
                AiAgentToolsService.assertSpaceInAgentScope(
                    context,
                    dashboard.spaceUuid,
                    `Dashboard not found: ${dashboardSlug}`,
                );
                const tile = dashboard.tiles.find(
                    (dashboardTile) =>
                        isDashboardSqlChartTile(dashboardTile) &&
                        dashboardTile.properties.savedSqlUuid ===
                            sqlChart.savedSqlUuid,
                );
                if (!tile) {
                    throw new NotFoundError(
                        `SQL chart ${chartSlug} not found on dashboard ${dashboardSlug}`,
                    );
                }

                await context.onWarehouseQuery?.();
                const { queryUuid } =
                    await this.asyncQueryService.executeAsyncDashboardSqlChartQuery(
                        {
                            ...sqlChartQueryArgs,
                            dashboardUuid: dashboard.uuid,
                            tileUuid: tile.uuid,
                            dashboardFilters: dashboard.filters,
                            dashboardSorts: [],
                        },
                    );
                return {
                    ...(await this.waitForSqlResults(
                        context,
                        queryUuid,
                        effectiveLimit,
                    )),
                    sqlChart: summary,
                    limit: effectiveLimit,
                };
            },
        );
    }

    private getComposerChartForRuntime(
        context: AiAgentToolsRuntimeContext,
        { chartSlug, dashboardSlug }: Parameters<GetComposerChartFn>[0],
    ): Promise<{
        summary: ComposerChartSummary;
        tile: { dashboardUuid: string; tileUuid: string } | null;
    }> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.getComposerChart`,
            { chartSlug, dashboardSlug },
            async () => {
                const { composerChartUuid, tile } =
                    dashboardSlug === null
                        ? await this.findSpaceComposerChartForRun(
                              context,
                              chartSlug,
                          )
                        : await this.findComposerChartTileForRun(
                              context,
                              chartSlug,
                              dashboardSlug,
                          );
                const { account } = context;
                assertRegisteredAccount(account);
                const chart = await this.composerChartService.get(
                    account,
                    context.projectUuid,
                    composerChartUuid,
                );
                await this.assertComposerChartExploresInScope(
                    context,
                    chart.pipeline,
                );
                const summary: ComposerChartSummary = {
                    uuid: chart.uuid,
                    slug: chart.slug,
                    name: chart.name,
                    terminalNodeId: chart.pipeline.terminalNodeId,
                };
                return { summary, tile };
            },
        );
    }

    /** A chart run takes a chart a space owns; a dashboard's chart runs on its tile. */
    private async findSpaceComposerChartForRun(
        context: AiAgentToolsRuntimeContext,
        chartSlug: string,
    ) {
        const { composerChart, composerChartUuid } =
            await this.findComposerChartForAgent(context, chartSlug, 'read');
        if (composerChart.dashboardSlug) {
            throw new ParameterError(
                `Fusion query "${chartSlug}" belongs to the dashboard "${composerChart.dashboardSlug}". To run it, use source type "dashboardChart" with dashboardSlug "${composerChart.dashboardSlug}".`,
            );
        }
        return { composerChartUuid, tile: null };
    }

    private async findComposerChartTileForRun(
        context: AiAgentToolsRuntimeContext,
        chartSlug: string,
        dashboardSlug: string,
    ) {
        const notFound = `Fusion query ${chartSlug} not found on dashboard ${dashboardSlug}`;
        await this.assertComposerChartsEnabled(context, notFound);
        const dashboard = await this.dashboardService.getByIdOrSlug(
            context.user,
            dashboardSlug,
            { projectUuid: context.projectUuid },
        );
        AiAgentToolsService.assertSpaceInAgentScope(
            context,
            dashboard.spaceUuid,
            `Dashboard not found: ${dashboardSlug}`,
        );
        const tile = dashboard.tiles
            .filter(isDashboardComposerChartTile)
            .find(
                (composerTile) =>
                    composerTile.properties.chartSlug === chartSlug,
            );
        const composerChartUuid = tile?.properties.composerChartUuid;
        if (!tile || !composerChartUuid) {
            throw new NotFoundError(notFound);
        }
        return {
            composerChartUuid,
            tile: { dashboardUuid: dashboard.uuid, tileUuid: tile.uuid },
        };
    }

    /** A tag-scoped agent may only open a composer chart whose explores and fields its tags expose. */
    private async assertComposerChartExploresInScope(
        context: AiAgentToolsRuntimeContext,
        pipeline: ComposerChartPipeline,
    ) {
        if (!context.tags || context.tags.length === 0) return;
        await Promise.all(
            pipeline.nodes.map(async (node) => {
                if (node.sourceType !== QuerySourceType.SEMANTIC_LAYER) return;
                const explore = await this.getExploreForRuntime(context, {
                    table: node.exploreName,
                });
                AiAgentToolsService.assertSelectedFieldsExist(
                    explore,
                    [...node.dimensions, ...node.metrics],
                    node.additionalMetrics ?? [],
                    node.customDimensions ?? [],
                );
            }),
        );
    }

    private runComposerChartQuery(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<RunComposerChartQueryFn>[0],
    ): ReturnType<RunComposerChartQueryFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.runComposerChartQuery`,
            args,
            async () => {
                const { summary, tile } = await this.getComposerChartForRuntime(
                    context,
                    args,
                );
                const { account } = context;
                assertRegisteredAccount(account);
                await context.onWarehouseQuery?.();
                const invalidateCache = context.invalidateQueryCache ?? false;
                const attributeOverrides = {
                    userAttributeOverrides: context.userAttributeOverrides,
                    intrinsicUserAttributeOverrides:
                        context.intrinsicUserAttributeOverrides,
                };
                const { queries } =
                    tile === null
                        ? await this.composerChartService.runChart(
                              account,
                              context.projectUuid,
                              {
                                  composerChartUuid: summary.uuid,
                                  invalidateCache,
                              },
                              QueryExecutionContext.AI,
                              attributeOverrides,
                          )
                        : await this.composerChartService.runWithSavedDashboardState(
                              account,
                              context.projectUuid,
                              summary.uuid,
                              { ...tile, invalidateCache },
                              attributeOverrides,
                          );
                const terminal = queries.find(
                    ({ nodeId }) => nodeId === summary.terminalNodeId,
                );
                if (!terminal) {
                    throw new UnexpectedServerError(
                        `Fusion query "${summary.slug}" ran without its final node`,
                    );
                }
                const limit = this.lightdashConfig.ai.copilot.maxQueryLimit;
                return {
                    ...(await this.waitForSqlResults(
                        context,
                        terminal.queryUuid,
                        limit,
                    )),
                    composerChart: summary,
                    limit,
                };
            },
        );
    }

    private static toSqlChartSummary(sqlChart: SqlChart): SqlChartSummary {
        return {
            uuid: sqlChart.savedSqlUuid,
            slug: sqlChart.slug,
            name: sqlChart.name,
            sql: sqlChart.sql,
        };
    }

    private static assertSpaceInAgentScope(
        context: AiAgentToolsRuntimeContext,
        spaceUuid: string,
        notFoundMessage: string,
    ): void {
        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                spaceUuid,
            )
        ) {
            throw new NotFoundError(notFoundMessage);
        }
    }

    private async assertSqlInAgentScope(
        context: AiAgentToolsRuntimeContext,
        sql: string,
    ): Promise<void> {
        const violations = findSqlScopeViolations(sql, context.sqlScope);
        if (violations.length > 0 && context.sqlScope) {
            this.logger.warn(
                `Blocked out-of-scope agent SQL for project ${
                    context.projectUuid
                } (agent ${context.agentUuid ?? 'unknown'}): ${violations
                    .map((v) => v.reference)
                    .join(', ')}`,
            );
            throw new ForbiddenError(
                formatSqlScopeError(violations, context.sqlScope),
            );
        }
    }

    private async waitForSqlResults(
        context: AiAgentToolsRuntimeContext,
        queryUuid: string,
        limit: number,
    ): Promise<SqlQueryRows> {
        const maxWaitMs = 5 * 60 * 1000;
        const startTime = Date.now();
        let delayMs = 500;

        // eslint-disable-next-line no-constant-condition
        while (true) {
            if (Date.now() - startTime > maxWaitMs) {
                throw new TimeoutError('SQL query timed out after 5 minutes');
            }

            const queryResults =
                // eslint-disable-next-line no-await-in-loop
                await this.asyncQueryService.getAsyncQueryResults({
                    account: context.account,
                    reader: buildResultReader(
                        context.account,
                        context.defaultQueryExecutionContext,
                        context.querySurface ?? null,
                    ),
                    projectUuid: context.projectUuid,
                    queryUuid,
                    page: 1,
                    aiAccessOnly: true,
                    pageSize: limit,
                    // limit is already validated against the AI row limit
                    maxPageSize: limit,
                    userAttributeOverrides: context.userAttributeOverrides,
                    intrinsicUserAttributeOverrides:
                        context.intrinsicUserAttributeOverrides,
                });

            if (queryResults.status === QueryHistoryStatus.READY) {
                const wrappedRows = (queryResults.rows ?? []) as Record<
                    string,
                    AnyType
                >[];
                const rows = wrappedRows.map((row) =>
                    Object.fromEntries(
                        Object.entries(row).map(([k, v]) => [
                            k,
                            AiAgentToolsService.unwrapCell(v),
                        ]),
                    ),
                );
                const executionStats =
                    // eslint-disable-next-line no-await-in-loop
                    await this.asyncQueryService.getQueryExecutionStats({
                        account: context.account,
                        projectUuid: context.projectUuid,
                        queryUuid,
                    });
                return {
                    queryUuid,
                    rows,
                    columns: Object.keys(queryResults.columns),
                    rowCount: rows.length,
                    executionStats,
                    ...(queryResults.metadata?.liveResultNotices ||
                    queryResults.metadata?.liveDefaultDateRange
                        ? {
                              liveResultNotices: fromLiveResultNoticesMetadata(
                                  queryResults.metadata,
                              ),
                          }
                        : {}),
                };
            }

            if (queryResults.status === QueryHistoryStatus.ERROR) {
                const error = new WarehouseQueryError(
                    `SQL query failed: ${queryResults.error ?? 'Unknown error'}`,
                );
                // AsyncQueryService reports the query's own error
                throw markAlreadyReported(error);
            }

            if (queryResults.status === QueryHistoryStatus.CANCELLED) {
                throw new WarehouseQueryError('SQL query was cancelled');
            }

            const localDelay = delayMs;
            // eslint-disable-next-line no-await-in-loop
            await new Promise<void>((resolve) => {
                setTimeout(resolve, localDelay);
            });
            delayMs = Math.min(delayMs * 2, 2000);
        }
    }

    /**
     * Api nodes name their integration directly, so no explore list hides it:
     * an agent limited to tags may only use an integration whose explores its
     * tags expose.
     */
    private async assertComposerApiNodesInScope(
        context: AiAgentToolsRuntimeContext,
        queries: Parameters<RunComposerQueriesFn>[0]['queries'],
    ) {
        return assertComposerApiNodesInScope({
            user: context.user,
            projectUuid: context.projectUuid,
            availableTags: context.tags,
            userAttributeOverrides: context.userAttributeOverrides,
            queries,
            getAvailableExplores: (args) => this.getAvailableExplores(args),
        });
    }

    private runComposerQueries(
        context: AiAgentToolsRuntimeContext,
        {
            queries,
            terminalNodeId,
            otherUnreadNodeIds,
            sampleNodeIds,
            onNodeStatus,
            deadlineMs,
            timeoutMessage,
            readAllTerminalRows = false,
        }: Parameters<RunComposerQueriesFn>[0] & {
            deadlineMs: number;
            /** Fails the run at the deadline instead of returning running. */
            timeoutMessage?: string;
            readAllTerminalRows?: boolean;
        },
    ): ReturnType<RunComposerQueriesUntilDeadlineFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.runComposerQueries`,
            { projectUuid: context.projectUuid, queryCount: queries.length },
            async () => {
                await this.assertComposerApiNodesInScope(context, queries);
                await context.onWarehouseQuery?.();

                // Per-node status emission is best-effort UI telemetry: only
                // transitions are emitted, and a listener error never breaks
                // execution.
                const emittedNodeStatuses = new Map<
                    string,
                    ComposerNodeStatusUpdate['status']
                >();
                const emitNodeStatus = (update: ComposerNodeStatusUpdate) => {
                    if (
                        emittedNodeStatuses.get(update.nodeId) === update.status
                    )
                        return;
                    emittedNodeStatuses.set(update.nodeId, update.status);
                    try {
                        onNodeStatus?.(update);
                    } catch {
                        // never let a status listener break the query
                    }
                };

                // Feature flag + CASL checks (and per-source checks, incl. the
                // agent SQL scope for `sql` nodes via the AI execution context)
                // are enforced inside the service. A submission failure fails
                // every node, before any queryUuid exists.
                let submissions: Awaited<
                    ReturnType<QuerySourceService['executeSourceQueries']>
                >['queries'];
                try {
                    ({ queries: submissions } =
                        await this.querySourceService.executeSourceQueries({
                            account: context.account,
                            projectUuid: context.projectUuid,
                            queries,
                            context: context.defaultQueryExecutionContext,
                            querySurface: context.querySurface,
                            parameters: {},
                            userAttributeOverrides:
                                context.userAttributeOverrides ?? {},
                            intrinsicUserAttributeOverrides:
                                context.intrinsicUserAttributeOverrides ?? null,
                            invalidateCache:
                                context.invalidateQueryCache ?? false,
                            aiAttribution: {
                                aiAgentUuid: context.agentUuid ?? null,
                                threadUuid: context.threadUuid ?? null,
                                promptUuid: context.promptUuid ?? null,
                            },
                        }));
                } catch (error) {
                    const message =
                        error instanceof Error ? error.message : null;
                    queries.forEach((query) => {
                        if (!query.nodeId) return;
                        emitNodeStatus({
                            nodeId: query.nodeId,
                            queryUuid: null,
                            status: 'error',
                            errorMessage: message,
                        });
                    });
                    throw error;
                }
                submissions.forEach((submission) =>
                    emitNodeStatus({
                        nodeId: submission.nodeId,
                        queryUuid: submission.queryUuid,
                        status: 'running',
                        errorMessage: null,
                    }),
                );
                // Only a ready, errored or cancelled query has settled.
                const emitSettledNodeStatus = (
                    { nodeId, queryUuid }: SourceQuerySubmission,
                    state: QueryHistoryStatus,
                    error: string | null,
                ) => {
                    if (state === QueryHistoryStatus.READY) {
                        emitNodeStatus({
                            nodeId,
                            queryUuid,
                            status: 'success',
                            errorMessage: null,
                        });
                    } else if (
                        state === QueryHistoryStatus.ERROR ||
                        state === QueryHistoryStatus.CANCELLED
                    ) {
                        emitNodeStatus({
                            nodeId,
                            queryUuid,
                            status: 'error',
                            errorMessage: error,
                        });
                    }
                };
                const pollNodeStatuses = async () => {
                    if (!onNodeStatus) return;
                    const pending = submissions.filter((submission) => {
                        const emitted = emittedNodeStatuses.get(
                            submission.nodeId,
                        );
                        return emitted !== 'success' && emitted !== 'error';
                    });
                    if (pending.length === 0) return;
                    try {
                        const { statuses } =
                            await this.querySourceService.getSourceQueryStatuses(
                                context.account,
                                context.projectUuid,
                                pending.map(
                                    (submission) => submission.queryUuid,
                                ),
                            );
                        statuses.forEach((status) => {
                            const submission = pending.find(
                                (candidate) =>
                                    candidate.queryUuid === status.queryUuid,
                            );
                            if (!submission) return;
                            emitSettledNodeStatus(
                                submission,
                                status.status,
                                status.error ?? null,
                            );
                        });
                    } catch {
                        // status polling is best-effort; keep executing
                    }
                };

                const terminalSubmission = submissions.find(
                    (submission) => submission.nodeId === terminalNodeId,
                );
                if (!terminalSubmission) {
                    throw new ParameterError(
                        `Terminal node "${terminalNodeId}" was not part of the submission`,
                    );
                }

                const terminalQuery = queries.find(
                    (query) => query.nodeId === terminalNodeId,
                );
                const terminalLimit =
                    terminalQuery?.limit ??
                    this.lightdashConfig.ai.copilot.maxQueryLimit;
                // Previews leave rowCount to the stored total.
                const pageSize = readAllTerminalRows
                    ? terminalLimit
                    : Math.min(terminalLimit, COMPOSER_QUERY_PREVIEW_ROW_LIMIT);

                const otherUnreadSubmissions = submissions.filter(
                    (submission) =>
                        otherUnreadNodeIds.includes(submission.nodeId),
                );

                // A failed run marks the nodes its status read did not settle.
                const emitUnfinishedAsError = (message: string) => {
                    submissions.forEach((submission) => {
                        const emitted = emittedNodeStatuses.get(
                            submission.nodeId,
                        );
                        if (emitted === 'success' || emitted === 'error')
                            return;
                        emitNodeStatus({
                            nodeId: submission.nodeId,
                            queryUuid: submission.queryUuid,
                            status: 'error',
                            errorMessage: message,
                        });
                    });
                };

                const withSamples = async <
                    T extends { nodeStatuses: ComposerNodeStatus[] },
                >(
                    settled: T,
                ): Promise<T> => ({
                    ...settled,
                    nodeStatuses: await this.readComposerNodeSamples(
                        context,
                        submissions,
                        settled.nodeStatuses,
                        sampleNodeIds,
                    ),
                });

                let outcome: ComposerRunOutcome;
                try {
                    // Polling the unread nodes suffices: a node waits on every
                    // result it reads and fails if any of them fails.
                    const polled = await this.pollComposerResultNodes({
                        context,
                        submissions,
                        otherUnreadSubmissions,
                        sampleNodeIds,
                        terminalSubmission,
                        pageSize,
                        deadlineMs,
                        pollNodeStatuses,
                    });
                    if (polled.status === 'running') {
                        if (timeoutMessage === undefined)
                            return await withSamples(polled);
                        outcome = await this.failComposerRun(
                            context,
                            submissions,
                            timeoutMessage,
                            { cause: null, reportedAtSource: false },
                        );
                    } else {
                        outcome = polled;
                    }
                } catch (error) {
                    // Results fetching throws for errored queries.
                    outcome = await this.failComposerRun(
                        context,
                        submissions,
                        getErrorMessage(error),
                        {
                            cause: error instanceof Error ? error : null,
                            reportedAtSource: false,
                        },
                    );
                }
                outcome.nodeStatuses.forEach(({ nodeId, state, error }) => {
                    const submission = submissions.find(
                        (candidate) => candidate.nodeId === nodeId,
                    );
                    if (submission)
                        emitSettledNodeStatus(submission, state, error);
                });
                if (outcome.status === 'failure') {
                    emitUnfinishedAsError(outcome.error);
                }
                return withSamples(outcome);
            },
        );
    }

    /** Reads the composer terminal rows and node samples alike, so both get the same AI access checks. */
    private readComposerResultsPage(
        context: AiAgentToolsRuntimeContext,
        queryUuid: string,
        pageSize: number,
    ) {
        return this.asyncQueryService.getAsyncQueryResults({
            account: context.account,
            reader: buildResultReader(
                context.account,
                context.defaultQueryExecutionContext,
                context.querySurface ?? null,
            ),
            projectUuid: context.projectUuid,
            queryUuid,
            page: 1,
            aiAccessOnly: true,
            pageSize,
            maxPageSize: DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
            userAttributeOverrides: context.userAttributeOverrides,
            intrinsicUserAttributeOverrides:
                context.intrinsicUserAttributeOverrides,
        });
    }

    private static unwrapComposerRows(
        rows: unknown[] | undefined,
    ): Record<string, AnyType>[] {
        return ((rows ?? []) as Record<string, AnyType>[]).map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([k, v]) => [
                    k,
                    AiAgentToolsService.unwrapCell(v),
                ]),
            ),
        );
    }

    /** A failed sample read gives a null sample and never fails the run; a status with a sample already keeps it. */
    private async readComposerNodeSamples(
        context: AiAgentToolsRuntimeContext,
        submissions: SourceQuerySubmission[],
        nodeStatuses: ComposerNodeStatus[],
        sampleNodeIds: string[],
    ): Promise<ComposerNodeStatus[]> {
        return Promise.all(
            nodeStatuses.map(async (status) => {
                const submission = submissions.find(
                    ({ nodeId }) => nodeId === status.nodeId,
                );
                if (
                    !submission ||
                    status.state !== QueryHistoryStatus.READY ||
                    !sampleNodeIds.includes(status.nodeId) ||
                    status.sample !== null
                )
                    return status;
                try {
                    const page = await this.readComposerResultsPage(
                        context,
                        submission.queryUuid,
                        COMPOSER_NODE_SAMPLE_ROW_LIMIT,
                    );
                    return {
                        ...status,
                        sample:
                            page.status === QueryHistoryStatus.READY
                                ? AiAgentToolsService.unwrapComposerRows(
                                      page.rows,
                                  )
                                : null,
                    };
                } catch (error) {
                    this.logger.warn(
                        `Failed to read composer node sample for node ${
                            status.nodeId
                        } (query ${submission.queryUuid}): ${getErrorMessage(
                            error,
                        )}`,
                    );
                    return status;
                }
            }),
        );
    }

    /**
     * Waits for the other unread nodes first, so the terminal's status read sees them settled.
     * Their rows come from that wait, so a failed read fails the run instead of dropping rows.
     */
    private async pollComposerResultNodes({
        otherUnreadSubmissions,
        sampleNodeIds,
        ...args
    }: Parameters<AiAgentToolsService['pollComposerTerminal']>[0] & {
        otherUnreadSubmissions: SourceQuerySubmission[];
        sampleNodeIds: string[];
    }): Promise<ComposerRunOutcome | ComposerRunningOutcome> {
        const samplesByNodeId = new Map<string, Record<string, AnyType>[]>();
        const withUnreadNodeSamples = <
            T extends ComposerRunOutcome | ComposerRunningOutcome,
        >(
            outcome: T,
        ): T => ({
            ...outcome,
            nodeStatuses: outcome.nodeStatuses.map((status) => {
                const rows = samplesByNodeId.get(status.nodeId);
                return rows && sampleNodeIds.includes(status.nodeId)
                    ? { ...status, sample: rows }
                    : status;
            }),
        });
        for (const terminalSubmission of otherUnreadSubmissions) {
            // eslint-disable-next-line no-await-in-loop
            const polled = await this.pollComposerTerminal({
                ...args,
                terminalSubmission,
                pageSize: sampleNodeIds.includes(terminalSubmission.nodeId)
                    ? COMPOSER_QUERY_PREVIEW_ROW_LIMIT
                    : 1,
            });
            if (polled.status !== 'success')
                return withUnreadNodeSamples(polled);
            samplesByNodeId.set(
                terminalSubmission.nodeId,
                polled.terminal.rows,
            );
        }
        return withUnreadNodeSamples(await this.pollComposerTerminal(args));
    }

    private async pollComposerTerminal({
        context,
        submissions,
        terminalSubmission,
        pageSize,
        deadlineMs,
        pollNodeStatuses,
    }: {
        context: AiAgentToolsRuntimeContext;
        submissions: Awaited<
            ReturnType<QuerySourceService['executeSourceQueries']>
        >['queries'];
        terminalSubmission: Awaited<
            ReturnType<QuerySourceService['executeSourceQueries']>
        >['queries'][number];
        pageSize: number;
        deadlineMs: number;
        pollNodeStatuses: () => Promise<void>;
    }): Promise<ComposerRunOutcome | ComposerRunningOutcome> {
        let delayMs = 500;
        // eslint-disable-next-line no-constant-condition
        while (true) {
            if (Date.now() > deadlineMs) {
                return {
                    status: 'running',
                    submissions,
                    // eslint-disable-next-line no-await-in-loop
                    nodeStatuses: await this.readComposerNodeStatuses(
                        context,
                        submissions,
                    ).catch(() => []),
                };
            }

            const queryResults =
                // eslint-disable-next-line no-await-in-loop
                await this.readComposerResultsPage(
                    context,
                    terminalSubmission.queryUuid,
                    pageSize,
                );

            if (queryResults.status === QueryHistoryStatus.READY) {
                // eslint-disable-next-line no-await-in-loop
                const nodeStatuses = await this.readComposerNodeStatuses(
                    context,
                    submissions,
                );
                const rows = AiAgentToolsService.unwrapComposerRows(
                    queryResults.rows,
                );
                return {
                    status: 'success',
                    submissions,
                    terminal: {
                        queryUuid: terminalSubmission.queryUuid,
                        columns: queryResults.columns,
                        rows,
                        rowCount: queryResults.totalResults,
                    },
                    nodeStatuses,
                };
            }

            if (queryResults.status === QueryHistoryStatus.ERROR) {
                // eslint-disable-next-line no-await-in-loop
                const failed = await this.failComposerRun(
                    context,
                    submissions,
                    'Pipeline failed.',
                    // AsyncQueryService reports the query's own error
                    { cause: null, reportedAtSource: true },
                );
                // Node statuses carry each node's error; the terminal's is the fallback.
                return failed.nodeStatuses.some(({ error }) => error !== null)
                    ? failed
                    : {
                          ...failed,
                          error: `Pipeline failed: ${truncateMiddle(
                              queryResults.error ?? 'Unknown error',
                              COMPOSER_NODE_ERROR_MAX_CHARS,
                          )}`,
                      };
            }

            if (queryResults.status === QueryHistoryStatus.CANCELLED) {
                return this.failComposerRun(
                    context,
                    submissions,
                    'Pipeline was cancelled.',
                    { cause: null, reportedAtSource: false },
                );
            }

            // Terminal still running: surface upstream nodes that have
            // already finished so the pipeline shows live per-node
            // progress.
            // eslint-disable-next-line no-await-in-loop
            await pollNodeStatuses();

            const localDelay = delayMs;
            // eslint-disable-next-line no-await-in-loop
            await new Promise<void>((resolve) => {
                setTimeout(resolve, localDelay);
            });
            delayMs = Math.min(delayMs * 2, 2000);
        }
    }

    /** A failure outcome with one status read of every node; an unreadable read yields none. */
    private async failComposerRun(
        context: AiAgentToolsRuntimeContext,
        submissions: SourceQuerySubmission[],
        error: string,
        {
            cause,
            reportedAtSource,
        }: { cause: Error | null; reportedAtSource: boolean },
    ): Promise<Extract<ComposerRunOutcome, { status: 'failure' }>> {
        return {
            status: 'failure',
            error,
            cause,
            reportedAtSource,
            nodeStatuses: await this.readComposerNodeStatuses(
                context,
                submissions,
            ).catch(() => []),
        };
    }

    private async readComposerNodeStatuses(
        context: AiAgentToolsRuntimeContext,
        submissions: SourceQuerySubmission[],
    ): Promise<ComposerNodeStatus[]> {
        const { statuses } =
            await this.querySourceService.getSourceQueryStatuses(
                context.account,
                context.projectUuid,
                submissions.map((submission) => submission.queryUuid),
            );
        return submissions.flatMap(({ nodeId, queryUuid }) => {
            const status = statuses.find(
                (candidate) => candidate.queryUuid === queryUuid,
            );
            if (!status) return [];
            return [
                {
                    nodeId,
                    state: status.status,
                    error:
                        status.error === null
                            ? null
                            : truncateMiddle(
                                  status.error,
                                  COMPOSER_NODE_ERROR_MAX_CHARS,
                              ),
                    rowCount: status.totalRowCount,
                    columns: status.columns,
                    sample: null,
                },
            ];
        });
    }

    private listWarehouseTables(
        context: AiAgentToolsRuntimeContext,
        queryContext: QueryExecutionContext = QueryExecutionContext.AI,
    ): ReturnType<ListWarehouseTablesFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.listWarehouseTables`,
            { projectUuid: context.projectUuid },
            async () => {
                const catalog = await this.projectService.getWarehouseTables(
                    context.user,
                    context.projectUuid,
                    context.source === 'mcp'
                        ? context.defaultQueryExecutionContext
                        : queryContext,
                    context.querySurface,
                );
                return filterWarehouseCatalogToScope(catalog, context.sqlScope);
            },
        );
    }

    private describeWarehouseTable(
        context: AiAgentToolsRuntimeContext,
        { table, schema, database }: Parameters<DescribeWarehouseTableFn>[0],
    ): ReturnType<DescribeWarehouseTableFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.describeWarehouseTable`,
            {
                projectUuid: context.projectUuid,
                table,
                schema,
                database,
            },
            async () => {
                let resolvedSchema = schema?.trim() || null;
                let resolvedDatabase = database?.trim() || null;
                if (!resolvedSchema || resolvedDatabase === null) {
                    const creds =
                        await this.projectModel.getWarehouseCredentialsForBinding(
                            context.projectUuid,
                            {
                                kind: 'connection',
                                warehouseConnectionUuid: null,
                            },
                        );
                    const defaults = getConnectionDefaults(creds);
                    resolvedSchema = resolvedSchema ?? defaults.schema ?? null;
                    resolvedDatabase =
                        resolvedDatabase ?? defaults.database ?? null;
                }

                const violation = findWarehouseTableScopeViolation(
                    context.sqlScope,
                    {
                        table,
                        schema: resolvedSchema,
                        database: resolvedDatabase,
                    },
                );
                if (violation && context.sqlScope) {
                    throw new ForbiddenError(
                        formatWarehouseTableScopeError(
                            violation,
                            context.sqlScope,
                        ),
                    );
                }

                const {
                    fields,
                    nativeTypes,
                    partitioning,
                    metadata,
                    warehouseType,
                } = await this.projectService.describeWarehouseTable(
                    context.user,
                    context.projectUuid,
                    context.defaultQueryExecutionContext,
                    {
                        tableName: table,
                        schemaName: resolvedSchema ?? undefined,
                        databaseName: resolvedDatabase ?? undefined,
                    },
                    context.querySurface,
                );
                return {
                    columns: Object.entries(fields).map(([name, type]) => ({
                        name,
                        type: String(type),
                        nativeType: getOwnProperty(nativeTypes, name) ?? null,
                    })),
                    resolvedSchema,
                    resolvedDatabase,
                    partitioning,
                    metadata,
                    warehouseType,
                };
            },
        );
    }

    /** The columns of the tables the agent may list, kept after the first read so a second search reads nothing. */
    private listWarehouseColumns(
        context: AiAgentToolsRuntimeContext,
        { schema }: Parameters<ListWarehouseColumnsFn>[0],
    ): ReturnType<ListWarehouseColumnsFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.listWarehouseColumns`,
            { projectUuid: context.projectUuid, schema },
            async () => {
                // Listed fresh each time, so a table that left the agent's scope leaves the search too.
                const listed = Object.entries(
                    await this.listWarehouseTables(context),
                ).flatMap(([database, schemas]) =>
                    Object.entries(schemas)
                        .filter(([name]) => !schema || name === schema)
                        .flatMap(([schemaName, tables]) =>
                            Object.keys(tables).map((table) => ({
                                database,
                                schema: schemaName,
                                table,
                            })),
                        ),
                );
                type Table = (typeof listed)[number];
                // Columns were read with this person's credentials, so they are kept for this person only.
                const keyOf = (table: Table) =>
                    [
                        context.projectUuid,
                        context.user.userUuid,
                        table.database,
                        table.schema,
                        table.table,
                    ].join('|');
                const keptColumns = (table: Table) =>
                    this.warehouseColumns.get<WarehouseColumn[]>(keyOf(table));
                const unread = listed.filter(
                    (table) => keptColumns(table) === undefined,
                );
                if (unread.length > 0) {
                    const read = await this.projectService.getWarehouseColumns(
                        context.user,
                        context.projectUuid,
                        context.defaultQueryExecutionContext,
                        unread,
                        context.querySurface,
                    );
                    if (
                        this.warehouseColumns.getStats().keys +
                            read.tables.length >
                        MAX_KEPT_TABLE_COLUMNS
                    ) {
                        this.warehouseColumns.flushAll();
                    }
                    this.warehouseColumns.mset(
                        read.tables.map((table) => ({
                            key: keyOf(table),
                            val: Object.entries(
                                getCatalogTable(
                                    read.catalog,
                                    table.database,
                                    table.schema,
                                    table.table,
                                ) ?? {},
                            ).map(([name, type]): WarehouseColumn => ({
                                name,
                                type: String(type),
                            })),
                        })),
                    );
                }
                // Only a warehouse read table by table leaves any unread.
                const tables = listed.flatMap((table) => {
                    const columns = keptColumns(table);
                    return columns ? [{ ...table, columns }] : [];
                });
                return {
                    tables,
                    unreadTableCount: listed.length - tables.length,
                };
            },
        );
    }

    private getDashboardCharts(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<GetDashboardChartsFn>[0],
    ): ReturnType<GetDashboardChartsFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.getDashboardCharts`,
            args,
            async () => {
                await this.assertDashboardSpaceInScope(
                    context,
                    args.dashboardUuid,
                    `Dashboard not found: ${args.dashboardUuid}`,
                    'read',
                );

                return this.dashboardService.getDashboardCharts(
                    context.user,
                    context.projectUuid,
                    args.dashboardUuid,
                    args.page,
                    args.pageSize,
                );
            },
        );
    }

    private searchFieldValues(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<SearchFieldValuesFn>[0],
    ): ReturnType<SearchFieldValuesFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.searchFieldValues`,
            args,
            async () => {
                // Every source may only search fields of an explore in its scope.
                const explore = await this.getExploreForRuntime(context, {
                    table: args.table,
                });
                AiAgentToolsService.assertFieldInExplore(args.fieldId, explore);

                const query = args.query ?? '';
                const isEmptyQuery = query.trim() === '';

                // Serve values known from field metadata before the warehouse guard.
                const curatedResult = AiAgentToolsService.getStaticFieldValues(
                    explore,
                    args,
                    query,
                );
                if (curatedResult) {
                    Logger.info(
                        `[ai-field-values] served ${curatedResult.results.length} ` +
                            `static values source=${context.source} ` +
                            `table=${args.table} fieldId=${args.fieldId}`,
                    );
                    if (context.source === 'mcp') return curatedResult;
                    return curatedResult.note
                        ? {
                              results: curatedResult.results,
                              note: curatedResult.note,
                          }
                        : curatedResult.results;
                }

                // An empty search compiles as `LIKE '%%'`, an unbounded
                // distinct scan and a predictable warehouse-limit failure on
                // large tables. Refuse it up front so the caller can retry
                // with a narrower value instead of spending a warehouse slot.
                Logger.info(
                    `[ai-field-values] search source=${context.source} ` +
                        `table=${args.table} fieldId=${args.fieldId} ` +
                        `isEmptyQuery=${isEmptyQuery} queryLen=${query.length}`,
                );

                if (isEmptyQuery) {
                    Logger.warn(
                        `[ai-field-values] guard blocked empty-query scan ` +
                            `source=${context.source} table=${args.table} ` +
                            `fieldId=${args.fieldId}`,
                    );
                    throw new Error(
                        'Listing all values for this field is disabled because ' +
                            'it requires a full-column scan that is too slow on ' +
                            'large tables. Search for a specific value instead ' +
                            '(e.g. part of a name, status or code), or filter by ' +
                            'an exact value you already know.',
                    );
                }

                await context.onWarehouseQuery?.();
                const dimensionFilters = args.filters?.dimensions;
                const andFilters =
                    dimensionFilters && 'and' in dimensionFilters
                        ? dimensionFilters
                        : undefined;

                const startedAt = Date.now();
                const queryContext =
                    context.source === 'mcp'
                        ? QueryExecutionContext.MCP_SEARCH_FIELD_VALUES
                        : QueryExecutionContext.AI;
                // Live sources answer through their API, which only the async query path reaches
                const results =
                    explore.type === ExploreType.API_SOURCE
                        ? await this.asyncQueryService.searchFieldValuesAndWait(
                              {
                                  account: context.account,
                                  projectUuid: context.projectUuid,
                                  table: args.table,
                                  fieldId: args.fieldId,
                                  search: args.query,
                                  limit: 100,
                                  filters: andFilters,
                                  context: queryContext,
                                  querySurface: context.querySurface,
                                  userAttributeOverrides:
                                      context.userAttributeOverrides,
                                  intrinsicUserAttributeOverrides:
                                      context.intrinsicUserAttributeOverrides,
                              },
                          )
                        : await this.projectService.searchFieldUniqueValues(
                              context.account,
                              context.projectUuid,
                              args.table,
                              args.fieldId,
                              args.query,
                              100,
                              andFilters,
                              false,
                              undefined,
                              context.userAttributeOverrides,
                              queryContext,
                              context.querySurface,
                              context.intrinsicUserAttributeOverrides,
                          );
                const output =
                    context.source === 'mcp' ? results : results.results;
                Logger.info(
                    `[ai-field-values] done source=${context.source} ` +
                        `fieldId=${args.fieldId} elapsedMs=${
                            Date.now() - startedAt
                        } resultCount=${Array.isArray(output) ? output.length : 'n/a'}`,
                );
                return output;
            },
        );
    }

    /** Serve values known from field metadata without querying the warehouse. */
    private static getStaticFieldValues(
        explore: Explore,
        args: Parameters<SearchFieldValuesFn>[0],
        query: string,
    ): FieldValueSearchResult<string | boolean> | undefined {
        const field = findFieldByIdInExplore(explore, args.fieldId);
        if (!field || !isDimension(field)) return undefined;
        if (
            shouldUseStaticFilterAutocomplete(field.filterAutocomplete, query)
        ) {
            const results = filterStaticFilterAutocompleteValues(
                field.filterAutocomplete?.values ?? [],
                query,
            ).slice(0, 100);
            return {
                search: query,
                results,
                cached: false,
                refreshedAt: new Date(),
                ...(isFilterAutocompleteManualOnly(field.filterAutocomplete)
                    ? {
                          note: 'Value suggestions are disabled for this field, so an empty result does NOT mean the value is missing. Filter using the exact value from the user request instead of relying on this search.',
                      }
                    : {}),
            };
        }
        if (field.type === DimensionType.BOOLEAN) {
            return {
                search: query,
                results: [true, false],
                cached: false,
                refreshedAt: new Date(),
            };
        }
        return undefined;
    }

    private listKnowledgeDocuments(
        context: AiAgentToolsRuntimeContext,
    ): ReturnType<ListKnowledgeDocumentsFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.listKnowledgeDocuments`,
            {},
            async () => {
                if (!context.agentUuid) {
                    return [];
                }
                const [documents, researchDocuments] = await Promise.all([
                    this.aiAgentDocumentModel.findAllForAgent({
                        organizationUuid: context.organizationUuid,
                        agentUuid: context.agentUuid,
                        projectUuid: context.projectUuid,
                    }),
                    this.findThreadResearchDocuments(context),
                ]);
                const publishedResearchDocuments: AiAgentDocumentSummary[] =
                    researchDocuments.map(({ run, document }) => ({
                        uuid: run.ai_deep_research_run_uuid,
                        organizationUuid: run.organization_uuid,
                        projectUuid: run.project_uuid,
                        name: document.name,
                        originalFilename: `${run.ai_deep_research_run_uuid}.md`,
                        mimeType: 'text/markdown',
                        contentSizeBytes: Buffer.byteLength(
                            getDocumentSummaryMarkdown(
                                document.version.content,
                            ),
                        ),
                        alwaysIncludeInContext: false,
                        summary: {
                            description: `Deep Research report from this conversation, published as the Document with slug "${document.slug}".`,
                            definedTerms: [],
                            relatedExploreNames: [],
                            useWhen: `Answering follow-up questions about: ${run.prompt}`,
                            relevance: 'high',
                            warning: null,
                        },
                        agentAccess: [],
                        createdByUserUuid: run.created_by_user_uuid,
                        updatedByUserUuid: null,
                        createdAt: run.created_at,
                        updatedAt: document.updatedAt,
                    }));
                return [...documents, ...publishedResearchDocuments];
            },
        );
    }

    private getKnowledgeDocumentContent(
        context: AiAgentToolsRuntimeContext,
        args: Parameters<
            NonNullable<AiAgentToolsRuntime['getKnowledgeDocumentContent']>
        >[0],
    ): ReturnType<AiAgentToolsRuntime['getKnowledgeDocumentContent']> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.getKnowledgeDocumentContent`,
            args,
            async () => {
                if (!context.agentUuid) {
                    throw new NotFoundError(
                        `Knowledge document ${args.documentUuid} is not accessible to this agent.`,
                    );
                }
                const content =
                    await this.aiAgentDocumentModel.getContentForAgent({
                        organizationUuid: context.organizationUuid,
                        agentUuid: context.agentUuid,
                        projectUuid: context.projectUuid,
                        documentUuid: args.documentUuid,
                    });
                if (content) {
                    return content;
                }
                if (context.threadUuid) {
                    const published = (
                        await this.findThreadResearchDocuments(context)
                    ).find(
                        ({ run: researchRun }) =>
                            researchRun.ai_deep_research_run_uuid ===
                            args.documentUuid,
                    );
                    if (published) {
                        return {
                            uuid: published.run.ai_deep_research_run_uuid,
                            name: published.document.name,
                            mimeType: 'text/markdown',
                            content: getDocumentSummaryMarkdown(
                                published.document.version.content,
                            ),
                        };
                    }
                }
                throw new NotFoundError(
                    `Knowledge document ${args.documentUuid} is not accessible to this agent.`,
                );
            },
        );
    }

    /** Deep Research reports from this thread that the user can read as Documents. */
    private async findThreadResearchDocuments(
        context: AiAgentToolsRuntimeContext,
    ): Promise<Array<{ run: DbAiDeepResearchRun; document: Document }>> {
        const { account } = context;
        // Personal Documents are only readable by the registered user who made them.
        if (!context.threadUuid || account?.user.type !== 'registered') {
            return [];
        }
        assertRegisteredAccount(account);
        const runs = await this.aiDeepResearchRunModel.findByThreadScoped({
            aiThreadUuid: context.threadUuid,
            organizationUuid: context.organizationUuid,
            projectUuid: context.projectUuid,
            createdByUserUuid: context.user.userUuid,
        });
        const references = await findAiDeepResearchRunDocuments(
            this.aiAgentModel,
            runs,
        );
        const published = await Promise.all(
            runs.map(async (run) => {
                const reference = references.get(run.ai_deep_research_run_uuid);
                if (!reference) {
                    return null;
                }
                try {
                    const document = await this.documentService.get(
                        account,
                        context.projectUuid,
                        reference.documentUuid,
                    );
                    return { run, document };
                } catch (error) {
                    // Deleted, or no longer readable by this user.
                    if (
                        error instanceof NotFoundError ||
                        error instanceof ForbiddenError
                    ) {
                        return null;
                    }
                    throw error;
                }
            }),
        );
        return published.filter((entry) => entry !== null);
    }

    private getSavedChartForRuntime(
        context: AiAgentToolsRuntimeContext,
        chartUuid: Parameters<GetSavedChartFn>[0],
    ): ReturnType<GetSavedChartFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.getSavedChart`,
            { chartUuid },
            async () => {
                const savedChart = await this.savedChartService.get(
                    chartUuid,
                    context.account,
                    {
                        projectUuid: context.projectUuid,
                    },
                );

                if (
                    !AiAgentToolsService.hasAgentSpaceAccess(
                        context.spaceAccess,
                        savedChart.spaceUuid,
                    )
                ) {
                    throw new NotFoundError(`Chart not found: ${chartUuid}`);
                }

                return savedChart;
            },
        );
    }

    private listProjects(
        context: AiAgentToolsRuntimeContext,
    ): ReturnType<ListProjectsFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.listProjects`,
            {},
            async () => {
                const projects =
                    await this.projectModel.getAllByOrganizationUuid(
                        context.organizationUuid,
                    );
                const auditedAbility = this.createAuditedAbility(context.user);
                return projects
                    .filter((project) =>
                        auditedAbility.can(
                            'view',
                            subject('Project', {
                                organizationUuid: context.organizationUuid,
                                projectUuid: project.projectUuid,
                            }),
                        ),
                    )
                    .map((project) => ({
                        projectUuid: project.projectUuid,
                        name: project.name,
                        type: project.type,
                        isActive: project.projectUuid === context.projectUuid,
                    }));
            },
        );
    }

    private getProjectInfo(
        context: AiAgentToolsRuntimeContext,
    ): ReturnType<GetProjectInfoFn> {
        return wrapSentryTransaction(
            `${AiAgentToolsService.transactionPrefix(context)}.getProjectInfo`,
            {},
            async () => {
                this.assertCanViewProject(context);
                const project = await this.projectModel.get(
                    context.projectUuid,
                );
                const { dbtConnection } = project;
                return {
                    projectName: project.name,
                    projectType: project.type,
                    dbtConnectionType: dbtConnection.type,
                    dbtVersion: project.dbtVersion,
                    warehouseType: project.warehouseConnection?.type ?? null,
                    connections:
                        await this.projectModel.getWarehouseConnectionsMetadata(
                            context.projectUuid,
                        ),
                    git: isGitProjectType(dbtConnection)
                        ? {
                              repository: dbtConnection.repository,
                              branch: dbtConnection.branch,
                              projectSubPath: dbtConnection.project_sub_path,
                              hostDomain: dbtConnection.host_domain ?? null,
                          }
                        : null,
                };
            },
        );
    }

    private getVerifiedFieldUsage(context: AiAgentToolsRuntimeContext) {
        return this.getRuntimeCached(context, 'verifiedFieldUsage', () =>
            this.contentVerificationModel.getVerifiedFieldUsage(
                context.projectUuid,
            ),
        );
    }

    private static lookupVerifiedChartUsage(
        verifiedUsage: Map<string, number>,
        tableName: string,
        fieldName: string,
        fieldType: string,
    ) {
        return (
            verifiedUsage.get(`${tableName}_${fieldName}::${fieldType}`) ?? 0
        );
    }

    private async getRuntimeUserAttributes(
        context: AiAgentToolsRuntimeContext,
    ) {
        return this.getRuntimeCached(
            context,
            'runtimeUserAttributes',
            async () => {
                const dbAttributes =
                    await this.userAttributesModel.getAttributeValuesForOrgMember(
                        {
                            organizationUuid: context.organizationUuid,
                            userUuid: context.user.userUuid,
                        },
                    );
                return mergeUserAttributes(
                    dbAttributes,
                    context.userAttributeOverrides,
                );
            },
        );
    }

    private assertCanViewProject(context: AiAgentToolsRuntimeContext) {
        const auditedAbility = this.createAuditedAbility(context.user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid: context.organizationUuid,
                    projectUuid: context.projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You do not have permission to view this project',
            );
        }
    }

    private async assertSpaceWritable(
        context: AiAgentToolsRuntimeContext,
        objectType: string,
        action: 'read' | 'create' | 'update',
        spaceUuid: string,
        objectUuid: string | null,
    ) {
        if (
            action === 'read' ||
            !context.readOnlySpaceUuids.includes(spaceUuid)
        ) {
            return;
        }
        await this.recordRefusal(
            context,
            objectType,
            action,
            'agent_scope',
            'content_in_read_only_space',
            undefined,
            objectUuid,
        );
        throw new ForbiddenError(READ_ONLY_SPACE_MESSAGE);
    }

    private static hasAgentSpaceAccess(
        agentSpaceAccess: string[] | Set<string> | null | undefined,
        spaceUuid: string,
    ): boolean {
        if (
            !agentSpaceAccess ||
            (agentSpaceAccess instanceof Set
                ? agentSpaceAccess.size === 0
                : agentSpaceAccess.length === 0)
        ) {
            return true;
        }
        return agentSpaceAccess instanceof Set
            ? agentSpaceAccess.has(spaceUuid)
            : agentSpaceAccess.includes(spaceUuid);
    }

    private static assertFieldInExplore(fieldId: string, explore: Explore) {
        const itemMap = getItemMap(explore);
        if (!itemMap[fieldId]) {
            throw new NotFoundError(`Field not found: ${fieldId}`);
        }
    }

    private static assertSelectedFieldsExist(
        explore: Explore,
        fieldIds: string[],
        additionalMetrics: Parameters<typeof getItemMap>[1] = [],
        customDimensions: Parameters<typeof getItemMap>[3] = [],
    ) {
        const itemMap = getItemMap(
            explore,
            additionalMetrics,
            [],
            customDimensions,
        );
        fieldIds.forEach((fieldId) => {
            if (!itemMap[fieldId]) {
                throw new NotFoundError(`Field not found: ${fieldId}`);
            }
        });
    }

    private static unwrapCell(cell: AnyType): AnyType {
        if (cell && typeof cell === 'object' && 'value' in cell) {
            const inner = (cell as { value: AnyType }).value;
            if (inner && typeof inner === 'object' && 'raw' in inner) {
                return (inner as { raw: AnyType }).raw;
            }
            return inner;
        }
        return cell;
    }

    private static paginateListContent(
        items: AgentListContentItem[],
        page: number,
        pageSize: number,
    ): AgentListContentResult {
        const offset = (page - 1) * pageSize;
        return {
            spaceSlug: null,
            items: items.slice(offset, offset + pageSize),
            pagination: {
                page,
                pageSize,
                totalResults: items.length,
                totalPageCount: Math.ceil(items.length / pageSize),
            },
        };
    }

    private async getRootSpacesForAgent(
        context: AiAgentToolsRuntimeContext,
        user: SessionUser,
        projectUuid: string,
        agentSpaceAccess: Set<string> | null,
        page: number,
        pageSize: number,
    ): Promise<AgentListContentResult> {
        const spaces = (
            await this.projectService.getSpaces(user, projectUuid)
        ).filter((space) =>
            AiAgentToolsService.hasAgentSpaceAccess(
                agentSpaceAccess,
                space.uuid,
            ),
        );
        const visibleSpaceUuids = new Set(spaces.map((space) => space.uuid));
        const editableSpaceUuids = await this.getEditableSpaceUuids(user, [
            ...visibleSpaceUuids,
        ]);
        const items = spaces
            .filter(
                (space) =>
                    !space.parentSpaceUuid ||
                    !visibleSpaceUuids.has(space.parentSpaceUuid),
            )
            .map((space): AgentListContentItem => ({
                contentType: ContentType.SPACE,
                name: space.name,
                slug: getContentAsCodePathFromLtreePath(space.path),
                href: AiAgentToolsService.getSpaceUrl(context, space.uuid),
                chartCount: space.chartCount,
                dashboardCount: space.dashboardCount,
                childSpaceCount: space.childSpaceCount,
                appCount: space.appCount,
                directAccess: space.userAccess?.hasDirectAccess === true,
                canEdit: editableSpaceUuids.has(space.uuid),
            }));

        return AiAgentToolsService.paginateListContent(items, page, pageSize);
    }

    private async getSpaceContentsForAgent(
        context: AiAgentToolsRuntimeContext,
        user: SessionUser,
        projectUuid: string,
        spaceSlug: string,
        agentSpaceAccess: Set<string> | null,
        page: number,
        pageSize: number,
    ): Promise<AgentListContentResult> {
        const [space] = await this.spaceModel.find({
            projectUuid,
            path: getLtreePathFromContentAsCodePath(spaceSlug),
        });
        if (
            !space ||
            !AiAgentToolsService.hasAgentSpaceAccess(
                agentSpaceAccess,
                space.uuid,
            )
        ) {
            throw new NotFoundError(`Space "${spaceSlug}" was not found`);
        }

        const results = await this.contentService.find(
            user,
            {
                projectUuids: [projectUuid],
                spaceUuids: [space.uuid],
                contentTypes: [
                    ContentType.DASHBOARD,
                    ContentType.CHART,
                    ContentType.COMPOSER_CHART,
                    ContentType.SPACE,
                    ContentType.DATA_APP,
                    ...(context.source === 'mcp' || context.enableDocuments
                        ? [ContentType.DOCUMENT]
                        : []),
                ],
            },
            {},
            { page, pageSize },
        );

        const projectSlug = results.data.some(
            (item) => item.contentType === ContentType.DOCUMENT,
        )
            ? (await this.projectModel.getSummary(projectUuid)).slug
            : projectUuid;
        const editableSpaceUuids = await this.getEditableSpaceUuids(
            user,
            results.data.flatMap((item) =>
                item.contentType === ContentType.SPACE ? [item.uuid] : [],
            ),
        );

        return {
            spaceSlug,
            items: results.data
                .filter(
                    (item) =>
                        context.source === 'mcp' ||
                        context.enableDocuments ||
                        item.contentType !== ContentType.DOCUMENT,
                )
                .filter(
                    (item) =>
                        item.contentType !== ContentType.SPACE ||
                        AiAgentToolsService.hasAgentSpaceAccess(
                            agentSpaceAccess,
                            item.uuid,
                        ),
                )
                .map((item): AgentListContentItem => {
                    if (item.contentType === ContentType.SPACE) {
                        return {
                            contentType: ContentType.SPACE,
                            name: item.name,
                            slug: getContentAsCodePathFromLtreePath(item.path),
                            href: AiAgentToolsService.getSpaceUrl(
                                context,
                                item.uuid,
                            ),
                            chartCount: item.chartCount,
                            dashboardCount: item.dashboardCount,
                            childSpaceCount: item.childSpaceCount,
                            appCount: item.appCount,
                            directAccess: item.access.includes(user.userUuid),
                            canEdit: editableSpaceUuids.has(item.uuid),
                        };
                    }

                    switch (item.contentType) {
                        case ContentType.DOCUMENT: {
                            return {
                                contentType: ContentType.DOCUMENT,
                                uuid: item.uuid,
                                name: item.name,
                                slug: item.slug,
                                href: getDocumentUrl(
                                    projectSlug ?? projectUuid,
                                    item.uuid,
                                    item.slug,
                                ),
                            };
                        }
                        case ContentType.DASHBOARD:
                            return {
                                contentType: item.contentType,
                                name: item.name,
                                slug: item.slug,
                                href: AiAgentToolsService.getContentUrl(
                                    context,
                                    'dashboard',
                                    item.uuid,
                                ),
                            };
                        case ContentType.CHART:
                            return item.source === ChartSourceType.SQL
                                ? {
                                      contentType: item.contentType,
                                      name: item.name,
                                      slug: item.slug,
                                      href: AiAgentToolsService.getSqlChartUrl(
                                          context,
                                          item.slug,
                                      ),
                                      chartSource: 'sql',
                                  }
                                : {
                                      contentType: item.contentType,
                                      name: item.name,
                                      slug: item.slug,
                                      href: AiAgentToolsService.getContentUrl(
                                          context,
                                          'chart',
                                          item.uuid,
                                      ),
                                      chartSource: 'saved',
                                  };
                        case ContentType.COMPOSER_CHART:
                            return {
                                contentType: ContentType.CHART,
                                name: item.name,
                                slug: item.slug,
                                href: AiAgentToolsService.getComposerChartUrl(
                                    context,
                                    item.slug,
                                ),
                                chartSource: 'composer',
                            };
                        case ContentType.DATA_APP:
                            return {
                                contentType: item.contentType,
                                name: item.name,
                                slug: item.slug,
                                href: AiAgentToolsService.getDataAppUrl(
                                    context,
                                    item.uuid,
                                ),
                            };
                        default:
                            return assertUnreachable(
                                item,
                                'Invalid content type',
                            );
                    }
                }),
            pagination: results.pagination,
        };
    }

    private async findDocumentContent(
        context: AiAgentToolsRuntimeContext,
        search: string,
        scopedSpaceUuids: Set<string> | null,
        spacesByUuid: Map<string, ProjectSpace>,
        spacesByPath: Map<string, ProjectSpace>,
        verifiedOnly: boolean,
    ): Promise<FindContentResult[]> {
        const agentSpaceUuids = context.spaceAccess?.length
            ? context.spaceAccess
            : undefined;
        const allowedSpaceUuids =
            scopedSpaceUuids === null
                ? agentSpaceUuids
                : [...scopedSpaceUuids].filter((uuid) =>
                      AiAgentToolsService.hasAgentSpaceAccess(
                          context.spaceAccess,
                          uuid,
                      ),
                  );
        if (allowedSpaceUuids?.length === 0) {
            return [];
        }
        const results = await this.contentService.find(
            context.user,
            {
                projectUuids: [context.projectUuid],
                contentTypes: [ContentType.DOCUMENT],
                spaceUuids: allowedSpaceUuids,
                search,
            },
            {},
            { page: 1, pageSize: 25 },
        );
        const documents = results.data.filter(
            (item) =>
                item.contentType === ContentType.DOCUMENT &&
                (!context.isEmbedActor || item.space !== null) &&
                (!verifiedOnly || item.verification !== null),
        );
        if (documents.length === 0) {
            return [];
        }
        const project = await this.projectModel.getSummary(context.projectUuid);
        return documents.map((item): FindContentResult => {
            const space = item.space
                ? spacesByUuid.get(item.space.uuid)
                : undefined;
            return {
                contentType: 'document',
                uuid: item.uuid,
                name: item.name,
                slug: item.slug,
                href: getDocumentUrl(
                    project.slug ?? context.projectUuid,
                    item.uuid,
                    item.slug,
                ),
                description: item.description,
                search_rank: 0,
                space: space
                    ? AiAgentToolsService.getSpaceMetadata(space, spacesByPath)
                    : null,
                verification: null,
            };
        });
    }

    private async documentContentResult(
        context: AiAgentToolsRuntimeContext,
        document: Document,
        chartId: string | null = null,
        action: 'read' | 'create' | 'update' = 'read',
    ): Promise<DocumentContentResult> {
        const spaceSlug = await this.getDocumentSpaceSlug(
            context,
            document,
            action,
        );
        const project = await this.projectModel.getSummary(context.projectUuid);
        const metadata = {
            name: document.name,
            slug: document.slug,
            description: document.description,
            spaceSlug,
            schemaVersion: document.version.schemaVersion,
        };
        const { charts } = document.version.content;
        const chart =
            chartId !== null && Object.hasOwn(charts, chartId)
                ? charts[chartId]
                : undefined;
        if (chartId !== null && chart === undefined) {
            throw new NotFoundError(
                `Document chart "${chartId}" not found. Chart ids: ${Object.keys(charts).join(', ') || 'none'}`,
            );
        }
        return {
            type: 'document',
            uuid: document.documentUuid,
            href: getDocumentUrl(
                project.slug ?? context.projectUuid,
                document.documentUuid,
                document.slug,
            ),
            versionUuid: document.version.versionUuid,
            content:
                chart === undefined
                    ? {
                          ...metadata,
                          markdown: getDocumentSummaryMarkdown(
                              document.version.content,
                          ),
                          chart: null,
                      }
                    : {
                          ...metadata,
                          markdown: null,
                          chart: { id: chartId as string, ...chart },
                      },
        };
    }

    /**
     * The Space slug an agent may reach the Document through, or null for a
     * personal Document. Agents reach personal Documents of their own user
     * only, whatever Space scope they have.
     */
    private async getDocumentSpaceSlug(
        context: AiAgentToolsRuntimeContext,
        document: Document,
        action: 'read' | 'create' | 'update',
    ): Promise<string | null> {
        if (document.spaceUuid === null) {
            // An embed shares its actor between viewers, so it has no personal Documents.
            if (
                context.isEmbedActor ||
                document.createdByUserUuid !== context.user.userUuid
            ) {
                await this.recordRefusal(
                    context,
                    'document',
                    action,
                    'agent_scope',
                    'personal_document_outside_agent_scope',
                    undefined,
                    document.documentUuid,
                );
                throw new NotFoundError('Document not found');
            }
            return null;
        }
        if (
            !AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                document.spaceUuid,
            )
        ) {
            await this.recordRefusal(
                context,
                'document',
                action,
                'agent_scope',
                'document_outside_agent_scope',
                undefined,
                document.documentUuid,
            );
            throw new NotFoundError('Document not found');
        }
        await this.assertSpaceWritable(
            context,
            'document',
            action,
            document.spaceUuid,
            document.documentUuid,
        );
        const [space] = await this.spaceModel.find({
            projectUuid: context.projectUuid,
            spaceUuids: [document.spaceUuid],
        });
        if (!space) {
            throw new NotFoundError('Document not found');
        }
        return getContentAsCodePathFromLtreePath(space.path);
    }

    /** Space scopes narrow shared Spaces; personal Documents are checked by creator. */
    private static getDocumentScope(
        context: AiAgentToolsRuntimeContext,
        document: Document,
    ): string[] | undefined {
        return document.spaceUuid === null
            ? undefined
            : (context.spaceAccess ?? undefined);
    }

    private async readDocumentContent(
        context: AiAgentToolsRuntimeContext,
        slug: string,
        chartId: string | null = null,
    ) {
        assertRegisteredAccount(context.account);
        const document = await this.documentService.getBySlug(
            context.account,
            context.projectUuid,
            slug,
        );
        return this.documentContentResult(context, document, chartId);
    }

    /** Conversation tags must be resolved by the agent before content reaches here. */
    private static assertNoConversationTags(markdown: string): void {
        const [tag] = parseDocumentBlocks(
            markdown,
            DOCUMENT_CONVERSATION_TAGS,
        ).flatMap((block) => (block.type === 'tag' ? [block.tag] : []));
        if (tag) {
            throw new ParameterError(
                `<${tag.name}> is only available inside an AI agent conversation. Place the chart with <document-chart id="KEY"> and its full definition in charts.`,
            );
        }
    }

    private async createDocumentContent(
        context: AiAgentToolsRuntimeContext,
        raw: unknown,
    ) {
        assertRegisteredAccount(context.account);
        const input = documentAsCodeSchema.parse(raw);
        AiAgentToolsService.assertNoConversationTags(input.markdown);
        const content = parseDocumentContent(input.schemaVersion, {
            markdown: input.markdown,
            charts: input.charts,
        });
        if (context.source === 'ai_agent') {
            assertAgentKeepsDocumentMerges(content.charts, {});
        }
        if (input.spaceSlug === null && context.isEmbedActor) {
            await this.recordRefusal(
                context,
                'document',
                'create',
                'agent_scope',
                'personal_document_outside_agent_scope',
            );
            throw new ForbiddenError(
                'Documents here need a Space. Save it to one of the writable spaces.',
            );
        }
        const space =
            input.spaceSlug === null
                ? null
                : await this.resolveDocumentSpace(
                      context,
                      input.spaceSlug,
                      'create',
                  );
        const document = await this.documentService.create(
            context.account,
            context.projectUuid,
            {
                name: input.name,
                slug: input.slug,
                description: input.description,
                spaceUuid: space?.uuid,
                schemaVersion: input.schemaVersion,
                content,
            },
            AiAgentToolsService.documentChange(context),
            // Like AI chart and dashboard creates, a taken slug gets a suffix.
            { uniqueSlug: true },
        );
        return this.documentContentResult(context, document);
    }

    private async resolveDocumentSpace(
        context: AiAgentToolsRuntimeContext,
        spaceSlugOrName: string,
        action: 'create' | 'update',
        documentUuid: string | null = null,
    ): Promise<{ uuid: string }> {
        const space = await this.findDocumentSpace(
            context,
            spaceSlugOrName,
            action,
            documentUuid,
        );
        await this.assertSpaceWritable(
            context,
            'document',
            action,
            space.uuid,
            documentUuid,
        );
        return space;
    }

    /** A Space by slug, or by the exact name the user gave. */
    private async findDocumentSpace(
        context: AiAgentToolsRuntimeContext,
        spaceSlugOrName: string,
        action: 'create' | 'update',
        documentUuid: string | null = null,
    ): Promise<{ uuid: string }> {
        const requested = spaceSlugOrName.trim();
        if (/^[\w-]+(\/[\w-]+)*$/u.test(requested)) {
            const [bySlug] = await this.spaceModel.find({
                projectUuid: context.projectUuid,
                path: getLtreePathFromContentAsCodePath(requested),
            });
            if (
                bySlug &&
                !AiAgentToolsService.hasAgentSpaceAccess(
                    context.spaceAccess,
                    bySlug.uuid,
                )
            ) {
                await this.recordRefusal(
                    context,
                    'document',
                    action,
                    'agent_scope',
                    'document_destination_outside_agent_scope',
                    undefined,
                    documentUuid,
                );
                throw new NotFoundError('Space not found');
            }
            if (
                bySlug &&
                AiAgentToolsService.hasAgentSpaceAccess(
                    context.spaceAccess,
                    bySlug.uuid,
                )
            ) {
                return bySlug;
            }
        }
        const allSpaces = await this.projectService.getSpaces(
            context.user,
            context.projectUuid,
        );
        const outsideNamed = allSpaces.find(
            (space) =>
                space.name.trim().toLowerCase() === requested.toLowerCase() &&
                !AiAgentToolsService.hasAgentSpaceAccess(
                    context.spaceAccess,
                    space.uuid,
                ),
        );
        const spaces = allSpaces.filter((space) =>
            AiAgentToolsService.hasAgentSpaceAccess(
                context.spaceAccess,
                space.uuid,
            ),
        );
        const wanted = requested.toLowerCase();
        const named = spaces.filter(
            (space) => space.name.trim().toLowerCase() === wanted,
        );
        if (named.length === 1) return named[0];
        if (named.length === 0 && outsideNamed) {
            await this.recordRefusal(
                context,
                'document',
                action,
                'agent_scope',
                'document_destination_outside_agent_scope',
                undefined,
                documentUuid,
            );
            throw new NotFoundError('Space not found');
        }
        const describe = (list: typeof spaces) =>
            list
                .slice(0, 5)
                .map(
                    (space) =>
                        `- ${space.name} (spaceSlug: ${getContentAsCodePathFromLtreePath(space.path)})`,
                )
                .join('\n');
        if (named.length > 1) {
            throw new NotFoundError(
                `Several Spaces are named "${requested}". Ask the user which one:\n${describe(named)}`,
            );
        }
        const closest = spaces
            .filter(
                (space) =>
                    space.name.toLowerCase().includes(wanted) ||
                    wanted.includes(space.name.toLowerCase()),
            )
            .concat(spaces)
            .filter((space, index, list) => list.indexOf(space) === index);
        throw new NotFoundError(
            closest.length > 0
                ? `Space "${requested}" was not found. Closest Spaces; confirm one with the user before using it:\n${describe(closest)}`
                : `Space "${requested}" was not found.`,
        );
    }

    private async editDocumentContent(
        context: AiAgentToolsRuntimeContext,
        slug: string,
        raw: unknown,
    ) {
        assertRegisteredAccount(context.account);
        const edit = mcpDocumentEditSchema.parse(raw);
        const existing = await this.documentService.getBySlug(
            context.account,
            context.projectUuid,
            slug,
        );
        const current = await this.documentContentResult(
            context,
            existing,
            null,
            'update',
        );
        if (edit.type === 'metadata') {
            const { type: _type, spaceSlug, ...metadata } = edit;
            const saved =
                spaceSlug === undefined
                    ? existing
                    : await this.saveDocumentToSpace(
                          context,
                          existing,
                          spaceSlug,
                      );
            const document = Object.values(metadata).some(
                (value) => value !== undefined,
            )
                ? await this.documentService.updateMetadata(
                      context.account,
                      context.projectUuid,
                      current.uuid,
                      metadata,
                      {
                          allowedSpaceUuids:
                              AiAgentToolsService.getDocumentScope(
                                  context,
                                  saved,
                              ),
                          change: AiAgentToolsService.documentChange(context),
                      },
                  )
                : saved;
            return this.documentContentResult(context, document);
        }
        if (existing.version.versionUuid !== edit.baseVersionUuid) {
            throw new ConflictError(
                'Document has changed. Read it again and retry with the latest version UUID',
            );
        }
        const { content: stored } = existing.version;
        const getContent = (): unknown => {
            if (edit.type === 'content') {
                AiAgentToolsService.assertNoConversationTags(edit.markdown);
                // Charts placed by tag alone keep their current definition.
                return {
                    markdown: edit.markdown,
                    charts: { ...stored.charts, ...edit.charts },
                };
            }
            const chart = Object.hasOwn(stored.charts, edit.chartId)
                ? stored.charts[edit.chartId]
                : undefined;
            if (chart === undefined) {
                throw new NotFoundError(
                    `Document chart "${edit.chartId}" not found`,
                );
            }
            const patched: unknown = JsonPatch.applyPatch(
                structuredClone(chart),
                edit.patch as JsonPatch.Operation[],
                true,
            ).newDocument;
            return {
                ...stored,
                charts: { ...stored.charts, [edit.chartId]: patched },
            };
        };
        const content = parseDocumentContent(
            existing.version.schemaVersion,
            getContent(),
            { previous: stored },
        );
        if (context.source === 'ai_agent') {
            assertAgentKeepsDocumentMerges(content.charts, stored.charts);
        }
        const document = await this.documentService.updateContent(
            context.account,
            context.projectUuid,
            current.uuid,
            { baseVersionUuid: edit.baseVersionUuid, content },
            {
                allowedSpaceUuids: AiAgentToolsService.getDocumentScope(
                    context,
                    existing,
                ),
                change: AiAgentToolsService.documentChange(context),
            },
        );
        return this.documentContentResult(context, document);
    }

    private async saveDocumentToSpace(
        context: AiAgentToolsRuntimeContext,
        document: Document,
        spaceSlug: string,
    ): Promise<Document> {
        assertRegisteredAccount(context.account);
        if (document.spaceUuid !== null) {
            throw new ParameterError(
                'This Document is already in a Space. Only personal Documents can be saved to a Space.',
            );
        }
        const space = await this.resolveDocumentSpace(
            context,
            spaceSlug,
            'update',
            document.documentUuid,
        );
        await this.documentService.moveToSpace(
            context.account,
            {
                projectUuid: context.projectUuid,
                itemUuid: document.documentUuid,
                targetSpaceUuid: space.uuid,
            },
            { change: AiAgentToolsService.documentChange(context) },
        );
        return this.documentService.get(
            context.account,
            context.projectUuid,
            document.documentUuid,
        );
    }

    private static documentChange(
        context: AiAgentToolsRuntimeContext,
    ): DocumentChangeContext {
        return {
            source: context.source,
            aiPromptUuid: context.promptUuid,
            aiThreadUuid: context.threadUuid,
        };
    }

    private static transactionPrefix(context: AiAgentToolsRuntimeContext) {
        return context.source === 'mcp' ? 'McpService' : 'AiAgent';
    }
}
