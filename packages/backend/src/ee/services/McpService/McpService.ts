import { subject } from '@casl/ability';
import {
    Account,
    AgentActorSurface,
    AgentIdentityConnectEntryPoint,
    AiAccessRefusal,
    AiAccessRefusalReason,
    AiAccessRefusedError,
    AiAgent,
    AiAgentWithContext,
    AiResultType,
    AiWritebackRunStatus,
    aiWritebackRunStatusToMcpTaskStatus,
    AiWritebackSource,
    AnyType,
    assertRegisteredAccount,
    assertUnreachable,
    buildComposerArtifactPipeline,
    buildRunSqlDescription,
    ChartType,
    clientSupportsMcpTasks,
    CommercialFeatureFlags,
    connectAgentToolDefinition,
    convertAiTableCalcsSchemaToTableCalcs,
    convertFieldRefToFieldId,
    createContentToolDefinition,
    createCustomChartTypeToolDefinition,
    createMcpCompatibleInputShape,
    createScheduledDeliveryToolDefinition,
    createToolComposerQueriesArgsSchema,
    createToolRunSqlArgsSchema,
    DATA_APP_BUILD_POLL_INTERVAL_MS,
    DATA_APP_VIZ_TEMPLATE,
    DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
    derivePivotConfigurationFromChart,
    editContentToolDefinition,
    Explore,
    FeatureFlags,
    findContentToolDefinition,
    ForbiddenError,
    generateDataAppToolDefinition,
    generateHashesToolDefinition,
    getAgentPermissionRefusalDetails,
    getAiAccessRefusalSettingsUrl,
    getAiWritebackStatusToolDefinition,
    getAiWritebackTaskStatusMessage,
    getComposerRunQueryToolChart,
    getComposerVizConfigReferenceErrors,
    getContextToolDefinition,
    getDataAppBuildStatusResponse,
    getDataAppBuildStatusToolDefinition,
    getErrorMessage,
    getExploreParameterDefinitions,
    getItemLabelWithoutTableName,
    getItemMap,
    getLightdashVersionToolDefinition,
    getMetadataToolDefinition,
    getQueryResultToolDefinition,
    getRunQueryChartConfig,
    getRunSqlDefaultLimit,
    getSlackAiEchartsConfig,
    getTotalFilterRules,
    getValidAiQueryLimit,
    getWarehousePivotedResults,
    grepFieldsToolDefinition,
    hashStringToBase36,
    isAiAccessRefusal,
    isCustomChartTypeSlugChartConfig,
    ItemsMap,
    iterateCustomChartTypeToolDefinition,
    iterateDataAppToolDefinition,
    listAgentsToolDefinition,
    listContentToolDefinition,
    listDataAppConnectionsToolDefinition,
    listDataAppThemesToolDefinition,
    listExploresToolDefinition,
    listSkillsToolDefinition,
    listVerifiedContentToolDefinition,
    LiveResultNotice,
    MAX_APP_VIZ_BUILD_SAMPLE_ROWS,
    MCP_AI_WRITEBACK_TASK_POLL_INTERVAL_MS,
    MCP_ERROR_CODE_MISSING_REQUIRED_CAPABILITY,
    MCP_QUERY_POLL_INTERVAL_MS,
    MCP_QUERY_SYNC_WAIT_MS,
    MCP_QUERY_TIMING_NOTE,
    MCP_TASKS_EXTENSION_NAME,
    McpCancelTaskResult,
    mcpCreateContentToolDefinition,
    McpCreateTaskResult,
    mcpEditContentToolDefinition,
    mcpFindCustomChartTypesToolDefinition,
    McpGetTaskResult,
    mcpListCustomChartTypesToolDefinition,
    mcpListProjectsToolDefinition,
    McpQueryStructuredContent,
    mcpReadContentToolDefinition,
    MetricQuery,
    NotFoundError,
    ParameterError,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    QuerySurface,
    queryToolDefinition,
    readContentToolDefinition,
    readSkillResourceToolDefinition,
    readSkillToolDefinition,
    renderChartComposerToolDefinition,
    renderChartToolDefinition,
    resolveUrlToolDefinition,
    routeAgentToolDefinition,
    runAiWritebackToolDefinition,
    runQueryFilterExpressionToolDefinition,
    runQueryToolDefinition,
    runSqlToolDefinition,
    searchFieldValuesFilterExpressionToolDefinition,
    searchFieldValuesToolDefinition,
    SemanticLayerSourceQuery,
    SessionUser,
    toComposerNodeColumns,
    toolRenderChartArgsSchemaTransformed,
    ToolRenderChartArgsTransformed,
    toolRenderChartComposerArgsSchemaTransformed,
    toolRunQueryArgsSchemaPersisted,
    toolRunQueryArgsSchemaTransformed,
    ToolRunQueryCustomChartTypeConfig,
    toolRunQueryExpressionArgsSchemaV2Mcp,
    UnexpectedServerError,
    UserAttributeValueMap,
    UUID,
    type AiAgentSkill,
    type GetPivotedResultsFn,
    type ParametersValuesMap,
    type PivotConfiguration,
    type QueryHistory,
    type ReadyQueryResultsPage,
    type RegisteredAccount,
    type SourceQuery,
    type ToolComposerQueriesArgs,
    type ToolRenderChartTarget,
    type ToolRunQueryArgsTransformed,
    type ToolRunQueryArgsV2,
    type ToolRunQueryExpressionArgsMcp,
    type ToolSearchFieldValuesArgs,
    type ToolSearchFieldValuesExpressionArgs,
} from '@lightdash/common';
// eslint-disable-next-line import/extensions
import { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
// eslint-disable-next-line import/extensions
import {
    McpServer,
    ResourceTemplate,
    type RegisteredTool,
} from '@modelcontextprotocol/sdk/server/mcp.js';
// eslint-disable-next-line import/extensions
import { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import {
    CallToolResult,
    CancelTaskRequestSchema,
    ErrorCode,
    GetTaskRequestSchema,
    McpError,
    ServerNotification,
    ServerRequest,
    SUPPORTED_PROTOCOL_VERSIONS,
    // eslint-disable-next-line import/extensions
} from '@modelcontextprotocol/sdk/types.js';
import * as Sentry from '@sentry/node';
import crypto from 'crypto';
import { stringify } from 'csv-stringify/sync';
import fs from 'fs/promises';
import path from 'path';
import { validate as isValidUuid } from 'uuid';
import { z } from 'zod';
import {
    LightdashAnalytics,
    McpToolCallEvent,
} from '../../../analytics/LightdashAnalytics';
import { assertAgentConnectionGrantOperation } from '../../../auth/agentConnectionGrants/evaluateGrant';
import { mcpAgentPermissionsApply } from '../../../auth/agentPermissions/caller';
import {
    assertOAuthMcpToolAllowed,
    isMcpToolAllowed,
} from '../../../auth/oauthScopes/mcpTools';
import { getOAuthScopeContext } from '../../../auth/oauthScopes/scopedAbility';
import { LightdashConfig } from '../../../config/parseConfig';
import { type AgentActionLogModel } from '../../../models/AgentActionLogModel';
import { CatalogSearchContext } from '../../../models/CatalogModel/CatalogModel';
import { McpContextModel } from '../../../models/McpContextModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { SearchModel } from '../../../models/SearchModel';
import { UserAttributesModel } from '../../../models/UserAttributesModel';
import { buildCspHeader } from '../../../routers/appPreviewRouter';
import { verifyPreviewToken } from '../../../routers/appPreviewToken';
import type { AgentPermissionService } from '../../../services/AgentPermissionService/AgentPermissionService';
import {
    buildResultReader,
    getContentWriteAgentIdentity,
} from '../../../services/AiAccessService/agentExecutionContext';
import { AiAccessService } from '../../../services/AiAccessService/AiAccessService';
import {
    isAgentActionForbiddenError,
    recordAgentRefusal,
} from '../../../services/AiAccessService/logAgentContentWrite';
import { AsyncQueryService } from '../../../services/AsyncQueryService/AsyncQueryService';
import { BaseService } from '../../../services/BaseService';
import { CatalogService } from '../../../services/CatalogService/CatalogService';
import { ContentVerificationService } from '../../../services/ContentVerificationService';
import { CsvService } from '../../../services/CsvService/CsvService';
import { FeatureFlagService } from '../../../services/FeatureFlag/FeatureFlagService';
import { OAuthScope } from '../../../services/OAuthService/OAuthService';
import { ProjectService } from '../../../services/ProjectService/ProjectService';
import { ShareService } from '../../../services/ShareService/ShareService';
import { SpaceService } from '../../../services/SpaceService/SpaceService';
import {
    mergeUserAttributes,
    validateUserAttributeOverrides,
} from '../../../services/UserAttributesService/UserAttributeUtils';
import { wrapSentryTransaction } from '../../../utils';
import { VERSION } from '../../../version';
import { composerSessionScope } from '../../database/entities/composerQueryNodes';
import { DbMcpSessionClientInfo } from '../../database/entities/mcpToolCall';
import type { AiAgentModel } from '../../models/AiAgentModel';
import { McpToolCallModel } from '../../models/McpToolCallModel';
import {
    getMcpAnalystPrompt,
    getMcpPinnedAgentPrompt,
} from '../ai/prompts/mcpAnalyst';
import type {
    BuiltInSkillToolReference,
    BuiltInSkillToolResource,
} from '../ai/skills/builtInSkills';
import {
    buildComposerPreview,
    buildComposerQueryPipeline,
    getFailedRunNodes,
    hasReachedLimit,
    isSaved,
    renderComposerNodeListing,
    renderOtherUnreadNodesNote,
    shareComposerPreview,
    toNodeColumns,
    toNodeSummary,
} from '../ai/tools/composerQueryPipeline';
import { getCreateContent } from '../ai/tools/createContent';
import { getCreateScheduledDelivery } from '../ai/tools/createScheduledDelivery';
import { getEditContent } from '../ai/tools/editContent';
import { getFindContent } from '../ai/tools/findContent';
import { executeGetMetadata } from '../ai/tools/getMetadata';
import { executeGrepFields } from '../ai/tools/grepFields';
import { getListContent } from '../ai/tools/listContent';
import { getMcpListExplores } from '../ai/tools/mcpListExplores';
import { getReadContent } from '../ai/tools/readContent';
import { getResolveUrl } from '../ai/tools/resolveUrl';
import { validateRunQueryTool } from '../ai/tools/runQuery';
import { getSearchFieldValues } from '../ai/tools/searchFieldValues';
import { formatToolJsonOutput } from '../ai/tools/toolOutputFormat';
import type { DocumentContentResult } from '../ai/types/aiAgentDependencies';
import { toAbsoluteHref } from '../ai/utils/absoluteHref';
import { anchorStructuredFilterDates } from '../ai/utils/anchorStructuredFilterDates';
import {
    getAppliedParameters,
    getQueryTimezoneIfNeeded,
    renderAppliedParameters,
} from '../ai/utils/appliedParameters';
import {
    formatFilterExpressionError,
    resolveFilterExpressionArgs,
} from '../ai/utils/filterExpressions';
import { getPivotedResults as pivotRowsInMemory } from '../ai/utils/getPivotedResults';
import {
    expandMetricsWithPopAdditionalMetrics,
    populateCustomMetricsSQL,
} from '../ai/utils/populateCustomMetricsSQL';
import { getLiveResultNoticesNote } from '../ai/utils/queryResultSummary';
import { serializeData } from '../ai/utils/serializeData';
import { validateQueryParameters } from '../ai/utils/validators';
import { withBuildWarnings } from '../ai/utils/withBuildWarnings';
import { AiAgentService } from '../AiAgentService/AiAgentService';
import { type AiAgentSkillService } from '../AiAgentSkillService';
import {
    AiAgentToolsService,
    McpAiAgentToolsRuntime,
    unwrapMcpRuntimeResult,
} from '../AiAgentToolsService/AiAgentToolsService';
import { AiOrganizationSettingsService } from '../AiOrganizationSettingsService';
import { AiRouterService } from '../AiRouterService/AiRouterService';
import { AiWritebackService } from '../AiWritebackService/AiWritebackService';
import {
    buildMcpCustomChartTypeIndexUrl,
    buildMcpCustomChartTypeVizContext,
    getMcpCustomChartTypeConfigErrors,
    getMcpPreviewOrigin,
} from './buildMcpCustomChartTypeRender';
import {
    buildMcpCustomChartSavedChart,
    buildMcpExploreConfigState,
    type McpExploreCustomChart,
} from './buildMcpExploreConfigState';
import { buildVizBuildSampleRows } from './buildVizBuildSampleRows';
import {
    registerAppResource,
    registerAppTool,
    RESOURCE_MIME_TYPE,
} from './mcpAppHelpers';
import { toMetaContentSecurityPolicy } from './mcpCustomChartFrameHtml';
import { isProjectAllowedForMcp } from './mcpProjectAccess';
import {
    agentAllowsComposerQueries,
    getMcpQueryTools,
    type McpComposerAgentSettings,
    type McpQueryPath,
} from './mcpQueryPath';

export const MCP_SUPPORTED_PROTOCOL_VERSIONS = SUPPORTED_PROTOCOL_VERSIONS;

export enum McpToolName {
    CONNECT_AGENT = 'connect_agent',
    GET_LIGHTDASH_VERSION = 'get_lightdash_version',
    GENERATE_HASHES = 'generate_hashes',
    LIST_EXPLORES = 'list_explores',
    GREP_FIELDS = 'grep_fields',
    GET_METADATA = 'get_metadata',
    FIND_CONTENT = 'find_content',
    LIST_CONTENT = 'list_content',
    READ_CONTENT = 'read_content',
    RESOLVE_URL = 'resolve_url',
    CREATE_CONTENT = 'create_content',
    EDIT_CONTENT = 'edit_content',
    CREATE_SCHEDULED_DELIVERY = 'create_scheduled_delivery',
    LIST_PROJECTS = 'list_projects',
    GET_CONTEXT = 'get_context',
    LIST_AGENTS = 'list_agents',
    ROUTE_AGENT = 'route_agent',
    RUN_METRIC_QUERY = 'run_metric_query',
    QUERY = 'query',
    RENDER_CHART = 'render_chart',
    GET_CUSTOM_CHART_TYPE_FRAME = 'get_custom_chart_type_frame',
    RUN_SQL = 'run_sql',
    GET_QUERY_RESULT = 'get_query_result',
    SEARCH_FIELD_VALUES = 'search_field_values',
    LIST_VERIFIED_CONTENT = 'list_verified_content',
    RUN_AI_WRITEBACK = 'run_ai_writeback',
    GET_AI_WRITEBACK_STATUS = 'get_ai_writeback_status',
    GENERATE_DATA_APP = 'generate_data_app',
    ITERATE_DATA_APP = 'iterate_data_app',
    LIST_DATA_APP_THEMES = 'list_data_app_themes',
    GET_DATA_APP_BUILD_STATUS = 'get_data_app_build_status',
    LIST_DATA_APP_CONNECTIONS = 'list_data_app_connections',
    CREATE_CUSTOM_CHART_TYPE = 'create_custom_chart_type',
    ITERATE_CUSTOM_CHART_TYPE = 'iterate_custom_chart_type',
    FIND_CUSTOM_CHART_TYPES = 'find_custom_chart_types',
    LIST_CUSTOM_CHART_TYPES = 'list_custom_chart_types',
    LIST_SKILLS = 'list_skills',
    READ_SKILL = 'read_skill',
    READ_SKILL_RESOURCE = 'read_skill_resource',
}

const projectIndependentMcpToolNames = new Set<string>([
    McpToolName.GET_LIGHTDASH_VERSION,
    McpToolName.GENERATE_HASHES,
    McpToolName.LIST_PROJECTS,
    McpToolName.GET_CONTEXT,
    McpToolName.LIST_SKILLS,
    McpToolName.READ_SKILL,
    McpToolName.READ_SKILL_RESOURCE,
]);
const knownMcpToolNames = new Set<string>(Object.values(McpToolName));

export const isProjectScopedMcpTool = (toolName: string): boolean =>
    knownMcpToolNames.has(toolName) &&
    !projectIndependentMcpToolNames.has(toolName);

// Skills-over-MCP extension identifier (SEP-2640).
const MCP_SKILLS_EXTENSION_NAME = 'io.modelcontextprotocol/skills';

const projectUuidInput = z
    .string()
    .uuid()
    .describe('Project UUID for this operation.');

const agentUuidInput = z
    .string()
    .uuid()
    .optional()
    .describe(
        'Optional AI agent UUID for this operation. Omit it to use the full project scope.',
    );

const withProjectUuidInput = <
    T extends { inputSchema: z.ZodObject<z.ZodRawShape> },
>(
    tool: T,
) => ({
    ...tool,
    inputSchema: tool.inputSchema.extend({ projectUuid: projectUuidInput }),
});

const withProjectScopeInput = <
    T extends { inputSchema: z.ZodObject<z.ZodRawShape> },
>(
    tool: T,
) => ({
    ...tool,
    inputSchema: tool.inputSchema.extend({
        projectUuid: projectUuidInput,
        agentUuid: agentUuidInput,
    }),
});

const mcpRunAiWritebackTool = withProjectUuidInput(
    runAiWritebackToolDefinition.for('mcp'),
);
const mcpGetAiWritebackStatusTool = withProjectUuidInput(
    getAiWritebackStatusToolDefinition.for('mcp'),
);
const mcpGetDataAppBuildStatusTool = withProjectScopeInput(
    getDataAppBuildStatusToolDefinition.for('mcp'),
);
const mcpGenerateDataAppTool = withProjectScopeInput(
    generateDataAppToolDefinition.for('mcp'),
);
const mcpListDataAppConnectionsTool = withProjectScopeInput(
    listDataAppConnectionsToolDefinition.for('mcp'),
);

type SampleRowsOutcome =
    | { kind: 'not_requested' }
    | { kind: 'shared'; sampleRows: Record<string, string>[] }
    | { kind: 'sample_data_off' }
    | { kind: 'no_rows' };

const describeSampleRows = (outcome: SampleRowsOutcome): string => {
    switch (outcome.kind) {
        case 'not_requested':
            return '';
        case 'shared':
            return ` Shared ${outcome.sampleRows.length} sample ${
                outcome.sampleRows.length === 1 ? 'row' : 'rows'
            } from the query.`;
        case 'sample_data_off':
            return ' Sample data is switched off on this instance, so no rows were shared.';
        case 'no_rows':
            return ' The query returned no rows, so none were shared.';
        default:
            return assertUnreachable(outcome, 'Unknown sample rows outcome');
    }
};

const mcpCreateCustomChartTypeTool = withProjectScopeInput(
    createCustomChartTypeToolDefinition.for('mcp'),
);
const mcpIterateCustomChartTypeTool = withProjectScopeInput(
    iterateCustomChartTypeToolDefinition.for('mcp'),
);
const mcpFindCustomChartTypesTool = withProjectScopeInput(
    mcpFindCustomChartTypesToolDefinition.for('mcp'),
);
const mcpListCustomChartTypesTool = withProjectScopeInput(
    mcpListCustomChartTypesToolDefinition.for('mcp'),
);
const mcpIterateDataAppTool = withProjectScopeInput(
    iterateDataAppToolDefinition.for('mcp'),
);
const mcpListDataAppThemesTool = withProjectScopeInput(
    listDataAppThemesToolDefinition.for('mcp'),
);
const mcpGetLightdashVersionTool = getLightdashVersionToolDefinition.for('mcp');
const mcpGenerateHashesTool = generateHashesToolDefinition.for('mcp');
const mcpListExploresTool = withProjectScopeInput(
    listExploresToolDefinition.for('mcp'),
);
const mcpGrepFieldsTool = withProjectScopeInput(
    grepFieldsToolDefinition.for('mcp'),
);
const mcpGetMetadataTool = withProjectScopeInput(
    getMetadataToolDefinition.for('mcp'),
);
const mcpFindContentTool = withProjectScopeInput(
    findContentToolDefinition.for('mcp'),
);
const mcpListContentTool = withProjectScopeInput(
    listContentToolDefinition.for('mcp'),
);
const mcpReadContentTool = withProjectScopeInput(
    mcpReadContentToolDefinition.for('mcp'),
);
const mcpResolveUrlTool = withProjectScopeInput(
    resolveUrlToolDefinition.for('mcp'),
);
const mcpCreateContentDocumentTool = withProjectScopeInput(
    mcpCreateContentToolDefinition.for('mcp'),
);
const mcpCreateContentTool = {
    ...mcpCreateContentDocumentTool,
    description: `${mcpCreateContentDocumentTool.description} After a multi-step investigation (two or more queries or charts), offer once to save it as a Document the user can share, and create it when they agree.`,
};
const mcpEditContentTool = withProjectScopeInput(
    mcpEditContentToolDefinition.for('mcp'),
);
const mcpCreateScheduledDeliveryTool = withProjectScopeInput(
    createScheduledDeliveryToolDefinition.for('mcp'),
);
const mcpListProjectsTool = mcpListProjectsToolDefinition.for('mcp');
const mcpConnectAgentTool = withProjectUuidInput(
    connectAgentToolDefinition.for('mcp'),
);

const MCP_AGENT_CONNECT_GUIDANCE =
    ' If agent identity is required, offer connect_agent first; on refusal, show the connect link for warehouse approval once per person, then retry the same call.';

const mcpGetContextTool = getContextToolDefinition.for('mcp');
const mcpListAgentsTool = withProjectUuidInput(
    listAgentsToolDefinition.for('mcp'),
);
const mcpRouteAgentTool = withProjectUuidInput(
    routeAgentToolDefinition.for('mcp'),
);
const mcpRunMetricQueryTool = withProjectScopeInput(
    runQueryToolDefinition.for('mcp'),
);
const mcpRunMetricQueryFilterExpressionTool = withProjectScopeInput(
    runQueryFilterExpressionToolDefinition.for('mcp'),
);
const mcpRenderChartTool = withProjectScopeInput(
    renderChartToolDefinition.for('mcp'),
);
const mcpRenderChartComposerTool = withProjectScopeInput(
    renderChartComposerToolDefinition.for('mcp'),
);
// App-only: the chart view loads a custom chart type with it at display time.
const mcpGetCustomChartTypeFrameTool = {
    name: McpToolName.GET_CUSTOM_CHART_TYPE_FRAME,
    title: 'Get custom chart type frame',
    description:
        'Used by the chart view to display a custom chart type returned by render_chart. Do not call it directly.',
    inputSchema: z.object({
        projectUuid: projectUuidInput,
        agentUuid: agentUuidInput,
        dataAppVizUuid: z
            .string()
            .uuid()
            .describe('Chart type UUID from the render_chart result.'),
        version: z
            .number()
            .int()
            .positive()
            .describe('Chart type version from the render_chart result.'),
    }),
    outputSchema: z.object({
        indexUrl: z.string(),
        contentSecurityPolicy: z.string(),
    }),
    annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
    },
};
type McpChartPivot = {
    rows: Record<string, unknown>[];
    fieldsMap: ItemsMap;
    pivotDetails: NonNullable<ReadyQueryResultsPage['pivotDetails']>;
    parameters: ParametersValuesMap | null;
    timezone: string | null;
};
type McpChartPivotResult =
    | { status: 'running' }
    | { status: 'done'; pivot: McpChartPivot };
// Charts whose builders draw groupBy series from a pivot
const MCP_PIVOTED_CHART_TYPES: ReadonlyArray<string> = [
    'bar',
    'horizontal',
    'line',
    'scatter',
];
type McpSearchFieldValuesArgs = (
    | ToolSearchFieldValuesArgs
    | ToolSearchFieldValuesExpressionArgs
) & {
    projectUuid: string;
    agentUuid?: string;
};

const mcpSearchFieldValuesTool = withProjectScopeInput(
    searchFieldValuesToolDefinition.for('mcp'),
);
const mcpSearchFieldValuesFilterExpressionTool = withProjectScopeInput(
    searchFieldValuesFilterExpressionToolDefinition.for('mcp'),
);
const mcpRunSqlTool = withProjectUuidInput(runSqlToolDefinition.for('mcp'));
const mcpQueryTool = queryToolDefinition.for('mcp');
const mcpGetQueryResultTool = withProjectScopeInput(
    getQueryResultToolDefinition.for('mcp'),
);
const mcpListVerifiedContentTool = withProjectScopeInput(
    listVerifiedContentToolDefinition.for('mcp'),
);
const mcpListSkillsTool = listSkillsToolDefinition.for('mcp');
const mcpReadSkillTool = readSkillToolDefinition.for('mcp');
const mcpReadSkillResourceTool = readSkillResourceToolDefinition.for('mcp');

type McpComposerSessionModel = Pick<
    AiAgentModel,
    | 'createComposerSession'
    | 'useComposerSession'
    | 'listComposerQueryNodes'
    | 'registerComposerQueryNodes'
>;

type McpServiceArguments = {
    agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;
    aiAgentModel: McpComposerSessionModel;
    aiAccessService: AiAccessService;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    asyncQueryService: AsyncQueryService;
    catalogService: CatalogService;
    contentVerificationService: ContentVerificationService;
    projectModel: ProjectModel;
    projectService: ProjectService;
    shareService: ShareService;
    userAttributesModel: UserAttributesModel;
    searchModel: SearchModel;
    spaceService: SpaceService;
    mcpContextModel: McpContextModel;
    mcpToolCallModel: McpToolCallModel;
    featureFlagService: FeatureFlagService;
    aiOrganizationSettingsService: AiOrganizationSettingsService;
    aiAgentService: AiAgentService;
    aiAgentToolsService: AiAgentToolsService;
    aiAgentSkillService: AiAgentSkillService;
    aiRouterService: AiRouterService;
    aiWritebackService: AiWritebackService;
};

export type McpPinnedAgent = Pick<
    AiAgent,
    | 'uuid'
    | 'name'
    | 'projectUuid'
    | 'instruction'
    | 'enableDataAccess'
    | 'enableComposerQueries'
>;

export type ExtraContext = {
    user: SessionUser;
    account: RegisteredAccount;
    getAgentPermissionService?: () => Pick<
        AgentPermissionService,
        'loadRequest' | 'assertOperationWithRequest'
    >;
    /** User attribute overrides passed via X-Lightdash-User-Attributes header */
    headerUserAttributes?: UserAttributeValueMap;
    /** Project UUID passed via X-Lightdash-Project header; overrides stored context */
    headerProjectUuid?: string;
    /** Agent UUID pinned via X-Lightdash-Agent header */
    headerAgentUuid?: string;
    /** Legacy shared context was injected for a cached pre-migration tool contract. */
    legacyContextInjected?: boolean;
    /** User-Agent of the MCP client request, used to attach client identity to tool calls */
    userAgent?: string;
    /** Negotiated protocol version from the MCP-Protocol-Version header */
    protocolVersion?: string;
    /** Correlation id minted on initialize and echoed via the Mcp-Session-Id header; groups tool calls from one client connection */
    sessionId?: string;
};

type McpEffectiveScope = {
    tags: string[] | null;
    spaceAccess: string[] | null;
    agentUuid: string | null;
    agentName: string | null;
};

type McpRunMetricQueryArgs = (
    | ToolRunQueryArgsV2
    | ToolRunQueryExpressionArgsMcp
) & {
    projectUuid: string;
    agentUuid?: string;
};

// Narrows the SDK's loosely-typed `RequestHandlerExtra` into the shape the
// McpService methods expect. The MCP router (mcpRouter.ts) populates
// `authInfo.extra` with ExtraContext before the SDK invokes any tool
// callback; this parses that out so call sites don't need type casts.
// `z.custom<T>()` is used for types we don't want to mirror as Zod schemas —
// it asserts the type without runtime validation of the inner shape.
const extraContextSchema = z.object({
    user: z.custom<SessionUser>(),
    account: z.custom<RegisteredAccount>(),
    getAgentPermissionService: z
        .custom<ExtraContext['getAgentPermissionService']>()
        .optional(),
    headerUserAttributes: z.custom<UserAttributeValueMap>().optional(),
    headerProjectUuid: z.string().optional(),
    headerAgentUuid: z.string().optional(),
    legacyContextInjected: z.boolean().optional(),
    userAgent: z.string().optional(),
    protocolVersion: z.string().optional(),
    sessionId: z.string().optional(),
});

const mcpToolScopeArgsSchema = z
    .object({
        projectUuid: z.string(),
        agentUuid: z.string().optional(),
    })
    .passthrough();

const mcpProtocolContextSchema = z.object({
    authInfo: z
        .intersection(
            z.custom<AuthInfo>(),
            z.object({ extra: extraContextSchema }),
        )
        .optional(),
});

type McpProtocolContext = z.infer<typeof mcpProtocolContextSchema>;

type CustomMcpSkill = {
    reference: BuiltInSkillToolReference;
    body: string;
    resourceBodies: { reference: BuiltInSkillToolResource; body: string }[];
};

const getMcpContext = (
    extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
): McpProtocolContext => mcpProtocolContextSchema.parse(extra);

const DEFAULT_QUERY_PATH: McpQueryPath = {
    type: 'classic',
    sqlRunnerEnabled: false,
    filterExpressionsEnabled: false,
};

export type McpServerToolOptions = {
    req: {
        pinnedProjectUuid: string | undefined;
        pinnedAgent: McpPinnedAgent | null;
        // The caller, so per-organization skill resources can be registered
        // on the request's server instance.
        user: SessionUser | undefined;
        account: Account | undefined;
    };
    featureAvailability: {
        mcpContentWritesEnabled: boolean;
        scheduledDeliveryEnabled: boolean;
        queryPath: McpQueryPath;
        documentsEnabled: boolean;
        dataAppBuildsEnabled: boolean;
        chartTypeBuildsEnabled: boolean;
        customChartTypesEnabled: boolean;
        agentIdentityEnabled: boolean;
    };
};

export class McpService extends BaseService {
    private readonly agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;

    private readonly aiAgentModel: McpComposerSessionModel;

    private lightdashConfig: LightdashConfig;

    private aiAccessService: AiAccessService;

    private analytics: LightdashAnalytics;

    private asyncQueryService: AsyncQueryService;

    private catalogService: CatalogService;

    private contentVerificationService: ContentVerificationService;

    private projectService: ProjectService;

    private projectModel: ProjectModel;

    private userAttributesModel: UserAttributesModel;

    private searchModel: SearchModel;

    private spaceService: SpaceService;

    private mcpContextModel: McpContextModel;

    private mcpToolCallModel: McpToolCallModel;

    private shareService: ShareService;

    private featureFlagService: FeatureFlagService;

    private aiOrganizationSettingsService: AiOrganizationSettingsService;

    private aiAgentService: AiAgentService;

    private aiAgentToolsService: AiAgentToolsService;

    private aiAgentSkillService: AiAgentSkillService;

    private aiRouterService: AiRouterService;

    private aiWritebackService: AiWritebackService;

    private mcpServer: McpServer;

    constructor({
        agentActionLogModel,
        aiAgentModel,
        aiAccessService,
        lightdashConfig,
        analytics,
        asyncQueryService,
        catalogService,
        contentVerificationService,
        projectService,
        shareService,
        userAttributesModel,
        searchModel,
        spaceService,
        projectModel,
        mcpContextModel,
        mcpToolCallModel,
        featureFlagService,
        aiOrganizationSettingsService,
        aiAgentService,
        aiAgentToolsService,
        aiAgentSkillService,
        aiRouterService,
        aiWritebackService,
    }: McpServiceArguments) {
        super();
        this.agentActionLogModel = agentActionLogModel;
        this.aiAgentModel = aiAgentModel;
        this.aiAccessService = aiAccessService;
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.asyncQueryService = asyncQueryService;
        this.catalogService = catalogService;
        this.contentVerificationService = contentVerificationService;
        this.projectService = projectService;
        this.shareService = shareService;
        this.userAttributesModel = userAttributesModel;
        this.searchModel = searchModel;
        this.projectModel = projectModel;
        this.spaceService = spaceService;
        this.mcpContextModel = mcpContextModel;
        this.mcpToolCallModel = mcpToolCallModel;
        this.featureFlagService = featureFlagService;
        this.aiOrganizationSettingsService = aiOrganizationSettingsService;
        this.aiAgentService = aiAgentService;
        this.aiAgentToolsService = aiAgentToolsService;
        this.aiAgentSkillService = aiAgentSkillService;
        this.aiRouterService = aiRouterService;
        this.aiWritebackService = aiWritebackService;
        try {
            this.mcpServer = this.buildMcpServer({
                pinnedAgent: null,
                queryPath: DEFAULT_QUERY_PATH,
                documentsEnabled: false,
                agentIdentityEnabled: false,
            });
            this.setupHandlers();
        } catch (error) {
            this.logger.error('Error initializing MCP server:', error);
            throw error;
        }
    }

    private buildMcpServer(args: {
        pinnedAgent: McpPinnedAgent | null;
        queryPath: McpQueryPath;
        documentsEnabled: boolean;
        agentIdentityEnabled: boolean;
    }): McpServer {
        const analystPrompt = getMcpAnalystPrompt({
            queryPath: args.queryPath,
            documentsEnabled: args.documentsEnabled,
            agentIdentityEnabled: args.agentIdentityEnabled,
        });
        return Sentry.wrapMcpServerWithSentry(
            new McpServer(
                {
                    name: 'Lightdash MCP Server',
                    version: VERSION,
                    websiteUrl: this.lightdashConfig.siteUrl,
                    icons: [
                        {
                            src: `${this.lightdashConfig.siteUrl}/logo-icon.svg`,
                            mimeType: 'image/svg+xml',
                        },
                        {
                            src: `${this.lightdashConfig.siteUrl}/favicon-32x32.png`,
                            mimeType: 'image/png',
                            sizes: ['32x32'],
                        },
                        {
                            src: `${this.lightdashConfig.siteUrl}/apple-touch-icon.png`,
                            mimeType: 'image/png',
                            sizes: ['152x152'],
                        },
                    ],
                },
                {
                    instructions: args.pinnedAgent
                        ? `${analystPrompt}\n\n${getMcpPinnedAgentPrompt(args.pinnedAgent)}`
                        : analystPrompt,
                },
            ),
        );
    }

    public async assertMcpProjectAllowed(
        user: Pick<SessionUser, 'organizationUuid'>,
        projectUuid: string,
    ): Promise<void> {
        return this.assertMcpProjectsAllowed(user, [projectUuid]);
    }

    private async assertMcpProjectsAllowed(
        user: Pick<SessionUser, 'organizationUuid'>,
        projectUuids: (string | null | undefined)[],
    ): Promise<void> {
        const projects = projectUuids.filter(
            (uuid): uuid is string => uuid !== null && uuid !== undefined,
        );
        if (projects.length === 0) return;
        if (!user.organizationUuid)
            throw new ForbiddenError('User must belong to an organization');
        const policy =
            await this.aiOrganizationSettingsService.getMcpProjectAccess(
                user.organizationUuid,
            );
        const deniedProjectUuid = projects.find(
            (projectUuid) => !isProjectAllowedForMcp(policy, projectUuid),
        );
        if (deniedProjectUuid !== undefined) {
            throw new AiAccessRefusedError(
                AiAccessRefusalReason.MCP_PROJECT_NOT_ALLOWED,
                { projectUuid: deniedProjectUuid },
            );
        }
    }

    private async getAccessibleProjects(context: McpProtocolContext) {
        const { user, organizationUuid } = McpService.getAccount(context);
        const allProjects = await wrapSentryTransaction(
            'McpService.getAccessibleProjects.getAllByOrganizationUuid',
            { organizationUuid },
            async () =>
                this.projectModel.getAllByOrganizationUuid(organizationUuid),
        );
        const auditedAbility = this.createAuditedAbility(user);

        const policy =
            await this.aiOrganizationSettingsService.getMcpProjectAccess(
                organizationUuid,
            );
        return allProjects
            .filter((project) =>
                isProjectAllowedForMcp(policy, project.projectUuid),
            )
            .filter((project) =>
                auditedAbility.can(
                    'view',
                    subject('Project', {
                        organizationUuid,
                        projectUuid: project.projectUuid,
                    }),
                ),
            )
            .map((project) => ({
                name: project.name,
                projectUuid: project.projectUuid,
                type: project.type,
                expiresAt: project.expiresAt?.toISOString() ?? null,
            }));
    }

    private async getAvailableProjects(context: McpProtocolContext) {
        const { user, organizationUuid } = McpService.getAccount(context);
        const [projects, mcpAgentsEnabled, aiCopilotEnabled] =
            await Promise.all([
                this.getAccessibleProjects(context),
                this.aiOrganizationSettingsService.isMcpAgentsEnabled(
                    organizationUuid,
                ),
                this.aiAgentService.getIsCopilotEnabled(user),
            ]);
        if (!mcpAgentsEnabled || !aiCopilotEnabled) {
            return projects.map((project) => ({
                ...project,
                availableAgents: [],
            }));
        }

        const availableAgents = await this.aiAgentService.listAgents(user);
        return projects.map((project) => ({
            ...project,
            availableAgents: availableAgents
                .filter((agent) => agent.projectUuid === project.projectUuid)
                .map((agent) => ({
                    agentUuid: agent.uuid,
                    name: agent.name,
                    description: agent.description,
                    tags: agent.tags,
                })),
        }));
    }

    private async getScopeInfo(
        context: McpProtocolContext,
        projectUuid: string,
        agentUuid?: string,
    ) {
        try {
            const metadata = await this.getEffectiveScope(
                context,
                projectUuid,
                agentUuid,
            );
            return [
                metadata.agentName
                    ? `Active agent: ${metadata.agentName}`
                    : null,
                metadata.tags
                    ? `Filtered by tags: ${metadata.tags.join(', ')}`
                    : null,
            ]
                .filter(Boolean)
                .join('. ');
        } catch (error) {
            this.logger.warn('Failed to build MCP scope label', { error });
            return '';
        }
    }

    private documentToolText(document: DocumentContentResult): string {
        const href = toAbsoluteHref(
            this.lightdashConfig.siteUrl,
            document.href,
        );
        return `<document href="${href}" />\n---\n${JSON.stringify({ ...document, href }, null, 2)}`;
    }

    private async buildScopedResponse(
        context: McpProtocolContext,
        toolResult: string,
        structuredContent: Record<string, unknown> | undefined,
        projectUuid: string,
        agentUuid?: string,
    ) {
        const scopeInfo = await this.getScopeInfo(
            context,
            projectUuid,
            agentUuid,
        );

        const content = [{ type: 'text' as const, text: toolResult }];

        if (scopeInfo) {
            content.push({
                type: 'text',
                text: `[Scope: ${scopeInfo}]`,
            });
        }

        return structuredContent !== undefined
            ? { content, structuredContent }
            : { content };
    }

    private static buildAgentContextResponse(agent: AiAgentWithContext) {
        return {
            agentUuid: agent.uuid,
            agentName: agent.name,
            agentDescription: agent.description,
            agentTags: agent.tags,
            agentSpaceAccess: agent.spaceAccess,
            agentProjectUuid: agent.projectUuid,
            explores: agent.context.explores,
            instruction: agent.context.instruction,
        };
    }

    private async setActiveAgentContext(
        user: SessionUser,
        organizationUuid: string,
        {
            projectUuid,
            projectName,
            agentUuid,
            agentName,
        }: {
            projectUuid: string;
            projectName: string;
            agentUuid: string;
            agentName: string;
        },
    ) {
        await this.assertMcpProjectAllowed(user, projectUuid);
        const existingContext = await this.mcpContextModel.getContext(
            user.userUuid,
            organizationUuid,
        );

        await this.mcpContextModel.setContext({
            userUuid: user.userUuid,
            organizationUuid,
            context: {
                projectUuid,
                projectName,
                tags:
                    existingContext?.context.projectUuid === projectUuid
                        ? existingContext.context.tags || null
                        : null,
                agentUuid,
                agentName,
            },
        });
    }

    static async streamToolResult<T extends { result: string }>(
        result: T | AsyncIterable<T>,
    ) {
        if (Symbol.asyncIterator in result) {
            let out = '';
            for await (const chunk of result) {
                out += McpService.getToolResultText(chunk);
            }
            return out;
        }
        return McpService.getToolResultText(result);
    }

    private static getToolResultText(result: { result: string }): string {
        const parsed = z
            .object({
                structuredContent: z.object({
                    refusal: z.custom<AiAccessRefusal>(isAiAccessRefusal),
                }),
            })
            .safeParse(result);
        if (parsed.success) {
            const { refusal } = parsed.data.structuredContent;
            throw new AiAccessRefusedError(refusal.reason, refusal);
        }
        return result.result;
    }

    private static getMcpQueryWaitMs(
        _extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
    ) {
        // MCP SDK request timeouts are client-side RequestOptions and are not
        // exposed to server tool handlers. If a standard server-visible timeout
        // is added later, resolve it here and fall back to Lightdash's default.
        return MCP_QUERY_SYNC_WAIT_MS;
    }

    private static isQueryRunningStatus(status: QueryHistoryStatus) {
        return (
            status === QueryHistoryStatus.PENDING ||
            status === QueryHistoryStatus.QUEUED ||
            status === QueryHistoryStatus.EXECUTING
        );
    }

    private static getPollingStatus(status: QueryHistoryStatus) {
        switch (status) {
            case QueryHistoryStatus.PENDING:
            case QueryHistoryStatus.QUEUED:
            case QueryHistoryStatus.EXECUTING:
                return 'running' as const;
            case QueryHistoryStatus.READY:
                return 'done' as const;
            case QueryHistoryStatus.ERROR:
                return 'error' as const;
            case QueryHistoryStatus.CANCELLED:
                return 'cancelled' as const;
            case QueryHistoryStatus.EXPIRED:
                return 'expired' as const;
            default:
                return assertUnreachable(status, 'Unknown query status');
        }
    }

    private static getRunningQueryResponse(queryUuid: string) {
        const heartbeatAt = new Date().toISOString();

        return {
            content: [
                {
                    type: 'text' as const,
                    text: `Query is still running, not failed. Wait ${MCP_QUERY_POLL_INTERVAL_MS} ms, then call get_query_result with queryUuid: ${queryUuid}. Do not resubmit the original query. ${MCP_QUERY_TIMING_NOTE} Last checked at ${heartbeatAt}.`,
                },
            ],
            structuredContent: {
                result: {
                    status: 'running' as const,
                    queryUuid,
                    nextPollAfterMs: MCP_QUERY_POLL_INTERVAL_MS,
                    heartbeatAt,
                },
            },
        };
    }

    private async buildMcpMetricQuery({
        ctx,
        projectUuid,
        agentUuid,
        queryTool,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        agentUuid?: string;
        queryTool: ToolRunQueryArgsTransformed;
    }): Promise<{
        query: MetricQuery;
        userAttributeOverrides: UserAttributeValueMap | undefined;
        getAppliedParametersNote: (used: ParametersValuesMap) => string;
    }> {
        const toolsRuntime = await this.getToolsRuntime(
            ctx,
            projectUuid,
            agentUuid,
        );
        const explore = unwrapMcpRuntimeResult(
            await toolsRuntime.getExplore({
                table: queryTool.queryConfig.exploreName,
            }),
        );

        // Full validation including groupBy, axis, and tableCalcs
        validateRunQueryTool(queryTool, explore);
        const projectParameterDefinitions =
            await toolsRuntime.getProjectParameterDefinitions();
        validateQueryParameters(
            queryTool.queryConfig.parameters,
            explore,
            projectParameterDefinitions,
        );

        const maxLimit = this.lightdashConfig.ai.copilot.maxQueryLimit;

        const additionalMetrics = populateCustomMetricsSQL(
            queryTool.queryConfig.customMetrics,
            explore,
        );

        const query = {
            exploreName: queryTool.queryConfig.exploreName,
            dimensions: queryTool.queryConfig.dimensions,
            metrics: expandMetricsWithPopAdditionalMetrics(
                queryTool.queryConfig.metrics,
                additionalMetrics,
            ),
            sorts: queryTool.queryConfig.sorts.map((sort) => ({
                ...sort,
                nullsFirst: sort.nullsFirst ?? undefined,
            })),
            limit: getValidAiQueryLimit(queryTool.queryConfig.limit, maxLimit),
            filters: queryTool.queryConfig.filters,
            additionalMetrics,
            tableCalculations: convertAiTableCalcsSchemaToTableCalcs(
                queryTool.queryConfig.tableCalculations,
            ),
        };
        const queryTimezone = await getQueryTimezoneIfNeeded(
            projectParameterDefinitions,
            [explore],
            toolsRuntime.getQueryTimezone,
        );
        return {
            query,
            userAttributeOverrides:
                await this.getUserAttributeOverridesFromContext(ctx),
            getAppliedParametersNote: (used) =>
                renderAppliedParameters(
                    getAppliedParameters(
                        explore,
                        projectParameterDefinitions,
                        query,
                        queryTool.queryConfig.parameters,
                        queryTimezone,
                        used,
                    ),
                ),
        };
    }

    /** Notes the looked-up data defaults a SQL query ran with; static defaults stay unreported as before. */
    private async getSqlDataDefaultsNote(
        ctx: McpProtocolContext,
        projectUuid: string,
        used: ParametersValuesMap,
    ): Promise<string> {
        if (Object.keys(used).length === 0) return '';
        const definitions = await (
            await this.getToolsRuntime(
                ctx,
                projectUuid,
                undefined,
                QueryExecutionContext.MCP_RUN_SQL,
            )
        ).getProjectParameterDefinitions();
        const defaulted = Object.fromEntries(
            Object.entries(used).filter(
                ([name]) =>
                    definitions[name]?.default_from_dimension !== undefined,
            ),
        );
        return Object.keys(defaulted).length === 0
            ? ''
            : renderAppliedParameters({
                  applied: {},
                  defaulted,
                  unset: [],
              }).trim();
    }

    /** The note run_metric_query gives, for a polled query that ran with a data default. */
    private async getPolledMetricQueryNote(
        ctx: McpProtocolContext,
        projectUuid: string,
        agentUuid: string | undefined,
        queryHistory: QueryHistory,
    ): Promise<string> {
        const used = queryHistory.usedParameters ?? {};
        if (Object.keys(used).length === 0) return '';
        const toolsRuntime = await this.getToolsRuntime(
            ctx,
            projectUuid,
            agentUuid,
        );
        const explore = unwrapMcpRuntimeResult(
            await toolsRuntime.getExplore({
                table: queryHistory.metricQuery.exploreName,
            }),
        );
        const projectParameterDefinitions =
            await toolsRuntime.getProjectParameterDefinitions();
        const definitions = {
            ...projectParameterDefinitions,
            ...getExploreParameterDefinitions(explore),
        };
        if (
            !Object.keys(used).some(
                (name) =>
                    definitions[name]?.default_from_dimension !== undefined,
            )
        ) {
            return '';
        }
        return renderAppliedParameters(
            getAppliedParameters(
                explore,
                projectParameterDefinitions,
                queryHistory.metricQuery,
                queryHistory.requestParameters.parameters ?? null,
                await getQueryTimezoneIfNeeded(
                    projectParameterDefinitions,
                    [explore],
                    toolsRuntime.getQueryTimezone,
                ),
                used,
            ),
        );
    }

    private static withNoteAfterRows<
        T extends { content: { type: 'text'; text: string }[] },
    >(response: T, note: string): T {
        return note
            ? {
                  ...response,
                  content: [
                      response.content[0],
                      { type: 'text' as const, text: note },
                      ...response.content.slice(1),
                  ],
              }
            : response;
    }

    private async getToolsRuntime(
        context: McpProtocolContext,
        projectUuid: string,
        agentUuid?: string,
        defaultQueryExecutionContext = QueryExecutionContext.MCP_RUN_METRIC_QUERY,
    ): Promise<McpAiAgentToolsRuntime> {
        const { user, account, organizationUuid } =
            McpService.getAccount(context);

        const project = await this.projectService.getProject(
            projectUuid,
            account,
        );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    projectUuid,
                    organizationUuid: project.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const effectiveScope = await this.getEffectiveScope(
            context,
            projectUuid,
            agentUuid,
        );

        return this.aiAgentToolsService.createRuntime({
            user,
            account,
            organizationUuid,
            projectUuid,
            source: 'mcp',
            querySurface: QuerySurface.MCP,
            catalogSearchContext: CatalogSearchContext.MCP,
            defaultQueryExecutionContext,
            tags: effectiveScope.tags,
            spaceAccess: effectiveScope.spaceAccess,
            readOnlySpaceUuids: [],
            threadBinding: null,
            userAttributeOverrides:
                await this.getUserAttributeOverridesFromContext(context),
            agentUuid: effectiveScope.agentUuid ?? undefined,
        });
    }

    private async assertMetricQueryInEffectiveScope({
        ctx,
        user,
        projectUuid,
        agentUuid,
        metricQuery,
    }: {
        ctx: McpProtocolContext;
        user: SessionUser;
        projectUuid: string;
        agentUuid?: string;
        metricQuery: MetricQuery;
    }) {
        const toolsRuntime = await this.getToolsRuntime(
            ctx,
            projectUuid,
            agentUuid,
        );
        const explore = unwrapMcpRuntimeResult(
            await toolsRuntime.getExplore({
                table: metricQuery.exploreName,
            }),
        );
        McpService.assertMetricQueryFieldsInExplore(metricQuery, explore);
    }

    private static assertMetricQueryFieldsInExplore(
        metricQuery: Pick<
            MetricQuery,
            'dimensions' | 'metrics' | 'sorts' | 'filters'
        > &
            Partial<
                Pick<
                    MetricQuery,
                    | 'additionalMetrics'
                    | 'tableCalculations'
                    | 'customDimensions'
                    | 'pivotDimensions'
                >
            >,
        explore: Explore,
    ) {
        const filterFieldIds = getTotalFilterRules(metricQuery.filters).map(
            (rule) => rule.target.fieldId,
        );
        const additionalMetricFieldIds = (
            metricQuery.additionalMetrics ?? []
        ).flatMap((metric) => [
            metric.baseDimensionName
                ? `${metric.table}_${metric.baseDimensionName}`
                : null,
            metric.baseMetricId ?? null,
            metric.timeDimensionId ?? null,
            ...(metric.distinctKeys ?? []).map((fieldRef) =>
                convertFieldRefToFieldId(fieldRef, metric.table),
            ),
            ...(metric.filters ?? []).map((filter) =>
                convertFieldRefToFieldId(filter.target.fieldRef, metric.table),
            ),
        ]);

        const referencedFieldIds = [
            ...metricQuery.dimensions,
            ...metricQuery.metrics,
            ...metricQuery.sorts.map((sort) => sort.fieldId),
            ...filterFieldIds,
            ...(metricQuery.pivotDimensions ?? []),
            ...additionalMetricFieldIds,
        ].filter((fieldId): fieldId is string => !!fieldId);

        const itemMap = getItemMap(
            explore,
            metricQuery.additionalMetrics ?? [],
            metricQuery.tableCalculations ?? [],
            metricQuery.customDimensions ?? [],
        );
        referencedFieldIds.forEach((fieldId) => {
            if (!itemMap[fieldId]) {
                throw new NotFoundError(`Field not found: ${fieldId}`);
            }
        });
    }

    private static buildRenderChartQueryTool({
        renderTool,
        metricQuery,
    }: {
        renderTool: ToolRenderChartArgsTransformed;
        metricQuery: MetricQuery;
    }): ToolRunQueryArgsTransformed {
        return {
            title: renderTool.title,
            description: renderTool.description,
            queryConfig: {
                exploreName: metricQuery.exploreName,
                dimensions: metricQuery.dimensions,
                metrics: metricQuery.metrics,
                sorts: metricQuery.sorts.map((sort) => ({
                    ...sort,
                    nullsFirst: sort.nullsFirst ?? null,
                })),
                limit: metricQuery.limit,
                parameters: null,
                customMetrics: null,
                tableCalculations: null,
                filters: metricQuery.filters,
            },
            chartConfig: renderTool.chartConfig,
            mergeConfig: null,
        };
    }

    private async buildMetricExploreUrl({
        ctx,
        projectUuid,
        metricQuery,
        fieldsMap,
        columnOrder,
        queryTool,
        customChart,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        metricQuery: MetricQuery;
        fieldsMap: ItemsMap;
        columnOrder: string[];
        queryTool?: ToolRunQueryArgsTransformed;
        customChart: McpExploreCustomChart | null;
    }) {
        try {
            const exploreConfigState = queryTool
                ? buildMcpExploreConfigState({
                      queryTool,
                      metricQuery,
                      fieldsMap,
                      columnOrder,
                      customChart,
                  })
                : {
                      tableName: metricQuery.exploreName,
                      metricQuery,
                      tableConfig: {
                          columnOrder,
                      },
                      chartConfig: {
                          type: ChartType.TABLE,
                      },
                  };

            const explorePath = `/projects/${projectUuid}/tables/${metricQuery.exploreName}`;
            const exploreParams = `?create_saved_chart_version=${encodeURIComponent(
                JSON.stringify(exploreConfigState),
            )}&isExploreFromHere=true`;

            const { user } = McpService.getAccount(ctx);
            const shareUrl = await this.shareService.createShareUrl(
                user,
                explorePath,
                exploreParams,
            );
            return `${this.lightdashConfig.siteUrl}/share/${shareUrl.nanoid}`;
        } catch (error) {
            this.logger.warn('Failed to build MCP explore URL', { error });
            return null;
        }
    }

    private async buildSqlRunnerUrl({
        ctx,
        projectUuid,
        sql,
        limit,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        sql: string;
        limit?: number;
    }) {
        try {
            const sqlRunnerPath = `/projects/${projectUuid}/sql-runner`;
            const sqlRunnerParams = JSON.stringify({
                sqlRunnerState: {
                    projectUuid,
                    sql,
                    limit,
                },
                chartConfig: null,
            });

            const { user } = McpService.getAccount(ctx);
            const shareUrl = await this.shareService.createShareUrl(
                user,
                sqlRunnerPath,
                sqlRunnerParams,
            );
            return `${this.lightdashConfig.siteUrl}${sqlRunnerPath}?share=${shareUrl.nanoid}`;
        } catch (error) {
            this.logger.warn('Failed to build MCP SQL Runner URL', { error });
            return null;
        }
    }

    private static getRenderChartRunningResponse(
        queryUuid: string,
        runningText = `The chart's grouped query is still running, not failed. Wait ${MCP_QUERY_POLL_INTERVAL_MS} ms, then call render_chart again with the same arguments.`,
    ) {
        const heartbeatAt = new Date().toISOString();

        return {
            content: [
                {
                    type: 'text' as const,
                    text: `${runningText} Last checked at ${heartbeatAt}.`,
                },
            ],
            structuredContent: {
                result: {
                    status: 'running' as const,
                    queryUuid,
                    nextPollAfterMs: MCP_QUERY_POLL_INTERVAL_MS,
                    heartbeatAt,
                },
            },
        };
    }

    private async runMcpQuery({
        ctx,
        projectUuid,
        agentUuid,
        args,
        deadlineMs,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        agentUuid?: string;
        args: ToolComposerQueriesArgs & { sessionId?: string };
        deadlineMs: number;
    }): Promise<CallToolResult> {
        const { user, organizationUuid } = McpService.getAccount(ctx);
        const sessionOwner = {
            userUuid: user.userUuid,
            organizationUuid,
            projectUuid,
        };
        await this.assertComposerQueriesEnabled(user, projectUuid, agentUuid);
        const toolsRuntime = await this.getToolsRuntime(
            ctx,
            projectUuid,
            agentUuid,
            QueryExecutionContext.MCP_QUERY,
        );
        const explores = await McpService.loadComposerNodeExplores(
            toolsRuntime,
            args.queries,
        );
        if (
            args.sessionId !== undefined &&
            !(await this.aiAgentModel.useComposerSession({
                sessionUuid: args.sessionId,
                ...sessionOwner,
            }))
        ) {
            return mcpQueryTool.result.error(
                `sessionId "${args.sessionId}" is unknown or belongs to another user or project. Its nodes cannot be read: omit sessionId to start a new session and resubmit every node this pipeline reads.`,
            );
        }
        const reusableNodes =
            args.sessionId === undefined
                ? []
                : await this.aiAgentModel.listComposerQueryNodes(
                      composerSessionScope(args.sessionId),
                  );
        const projectParameterDefinitions =
            await toolsRuntime.getProjectParameterDefinitions();
        const built = buildComposerQueryPipeline({
            args,
            explores,
            projectParameterDefinitions,
            queryTimezone: await getQueryTimezoneIfNeeded(
                projectParameterDefinitions,
                explores,
                toolsRuntime.getQueryTimezone,
            ),
            reusableNodes,
            scopeName: 'session',
            enablePythonNodes: true,
            canRunSql: await this.isRunSqlEnabled(user, projectUuid),
            sqlDisabledMessage:
                'This pipeline contains "sql" nodes, which need SQL Runner access this user lacks in this project. Rebuild the pipeline without sql nodes (semanticLayer and duckdb nodes are still available).',
            filterTimezone: await this.projectService.getAiFilterTimezone(
                user,
                projectUuid,
            ),
        });
        if ('error' in built) return mcpQueryTool.result.error(built.error);
        const {
            queries,
            terminalNodeId,
            otherUnreadNodeIds,
            getAppliedParameters: getNodeAppliedParameters,
        } = built.pipeline;
        // Reused nodes are held to this call's scope too.
        await McpService.assertComposerNodesInScope(
            toolsRuntime,
            queries,
            explores,
        );

        const submittedNodeIds = new Set(
            args.queries.map(({ nodeId }) => nodeId),
        );
        const run = await toolsRuntime.runComposerQueriesUntilDeadline({
            queries,
            terminalNodeId,
            otherUnreadNodeIds,
            sampleNodeIds: [...submittedNodeIds].filter(
                (nodeId) => nodeId !== terminalNodeId,
            ),
            deadlineMs,
            readAllTerminalRows: true,
        });
        // Only ready nodes are saved, as in the agent; other node ids stay free to resubmit.
        const saved = run.nodeStatuses.filter(isSaved);
        const sessionId =
            args.sessionId ??
            (saved.length > 0
                ? await this.aiAgentModel.createComposerSession(sessionOwner)
                : null);
        if (sessionId !== null && saved.length > 0) {
            await this.aiAgentModel.registerComposerQueryNodes({
                scope: composerSessionScope(sessionId),
                nodes: queries.filter((node) =>
                    saved.some(({ nodeId }) => nodeId === node.nodeId),
                ),
                nodeColumns: {
                    ...toNodeColumns(saved),
                    ...(run.status === 'success'
                        ? {
                              [terminalNodeId]: toComposerNodeColumns(
                                  run.terminal.columns,
                              ),
                          }
                        : {}),
                },
            });
        }
        const sessionNote =
            sessionId === null
                ? 'No sessionId: no node was saved.'
                : `sessionId: ${sessionId} (pass it back to read saved nodes by node id).`;
        if (run.status === 'failure') {
            const nodeListing = renderComposerNodeListing({
                queries,
                nodes: getFailedRunNodes(
                    queries,
                    run.nodeStatuses,
                    submittedNodeIds,
                ),
                nodeStatuses: run.nodeStatuses,
                reusableNodes,
                submittedNodeIds,
                maxQueryLimit: DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
            });
            return mcpQueryTool.result.error(
                `${run.error}\nNodes in this pipeline, failed nodes first:\n${nodeListing}\n${sessionNote}`,
            );
        }
        const queryUuids = new Map(
            run.submissions.map(({ nodeId, queryUuid }) => [nodeId, queryUuid]),
        );
        const { nodeStatuses } = shareComposerPreview(
            run.nodeStatuses,
            otherUnreadNodeIds,
            run.status === 'success' ? run.terminal.rowCount : 0,
        );
        const nodes = queries.map((node) => {
            const nodeStatus = nodeStatuses.find(
                ({ nodeId }) => nodeId === node.nodeId,
            );
            const summary = toNodeSummary(
                node,
                nodeStatus,
                submittedNodeIds.has(node.nodeId),
            );
            let status: McpQueryStructuredContent['nodes'][number]['status'] =
                'running';
            if (nodeStatus?.state === QueryHistoryStatus.READY) status = 'done';
            else if (
                nodeStatus?.state === QueryHistoryStatus.ERROR ||
                nodeStatus?.state === QueryHistoryStatus.CANCELLED
            )
                status = 'failed';
            return {
                ...summary,
                queryUuid: queryUuids.get(node.nodeId) ?? '',
                status,
                reachedLimit: hasReachedLimit(summary),
                columns:
                    run.status === 'success' && node.nodeId === terminalNodeId
                        ? toComposerNodeColumns(run.terminal.columns)
                        : summary.columns,
            };
        });
        const nodeSummary = renderComposerNodeListing({
            queries,
            nodes,
            nodeStatuses,
            reusableNodes,
            submittedNodeIds,
            maxQueryLimit: DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
            queryUuids,
        });
        const terminalQueryUuid = queryUuids.get(terminalNodeId) ?? '';

        if (run.status === 'running') {
            // The terminal's rows come only from get_query_result, even when it is done.
            const pollQueryUuids = [
                terminalNodeId,
                ...otherUnreadNodeIds.filter((nodeId) =>
                    nodes.some(
                        (node) =>
                            node.nodeId === nodeId && node.status === 'running',
                    ),
                ),
            ].map((nodeId) => queryUuids.get(nodeId) ?? '');
            const structuredContent: McpQueryStructuredContent = {
                sessionId,
                status: 'running',
                terminalNodeId,
                rowCount: null,
                rows: null,
                nodes,
            };
            return mcpQueryTool.result.structured(
                `Query is still running, not failed. Wait ${MCP_QUERY_POLL_INTERVAL_MS} ms, then call get_query_result with ${pollQueryUuids.length > 1 ? 'each queryUuid' : 'queryUuid'}: ${pollQueryUuids.join(', ')}. Do not resubmit the pipeline. ${MCP_QUERY_TIMING_NOTE}\n${sessionNote}\nNodes in this pipeline:\n${nodeSummary}`,
                structuredContent,
            );
        }

        const preview = buildComposerPreview(
            run.terminal,
            run.terminal.rowCount,
        );
        const structuredContent: McpQueryStructuredContent = {
            sessionId,
            status: 'done',
            terminalNodeId,
            rowCount: run.terminal.rowCount,
            rows: preview.rows,
            nodes,
        };
        const text = [
            `Query complete. Terminal node "${terminalNodeId}" returned ${run.terminal.rowCount} rows.${renderOtherUnreadNodesNote(
                otherUnreadNodeIds,
            )}`,
            sessionNote,
            ...(sessionId === null
                ? []
                : [
                      `To chart a node, call render_chart with node: { sessionId: "${sessionId}", nodeId: "${terminalNodeId}", vizConfig }. Any saved nodeId works.`,
                  ]),
            `Nodes in this pipeline:\n${nodeSummary}`,
            ...getNodeAppliedParameters(run.nodeStatuses).map(
                ({ nodeId, ...applied }) =>
                    `Node "${nodeId}":${renderAppliedParameters(applied)}`,
            ),
            ...(run.terminal.rowCount > 0
                ? [serializeData(preview.csv, 'csv')]
                : []),
        ].join('\n');
        return mcpQueryTool.result.structured(text, structuredContent);
    }

    private async assertComposerQueriesEnabled(
        user: SessionUser,
        projectUuid: string,
        agentUuid: string | undefined,
    ): Promise<void> {
        const agent = agentUuid
            ? await this.aiAgentService.getAgent(user, agentUuid, projectUuid)
            : null;
        if (!(await this.isQueryEnabled(user, projectUuid, agent))) {
            throw new ForbiddenError(
                'Fusion queries are not enabled for this project or agent',
            );
        }
    }

    // Out-of-scope explores fail here, as in run_metric_query.
    private static async loadComposerNodeExplores(
        toolsRuntime: McpAiAgentToolsRuntime,
        nodes: { sourceType: QuerySourceType; exploreName?: string }[],
    ): Promise<Explore[]> {
        const names = nodes.flatMap((node) =>
            node.sourceType === QuerySourceType.SEMANTIC_LAYER &&
            node.exploreName
                ? [node.exploreName]
                : [],
        );
        return Promise.all(
            [...new Set(names)].map(async (table) =>
                unwrapMcpRuntimeResult(
                    await toolsRuntime.getExplore({ table }),
                ),
            ),
        );
    }

    /** Every semanticLayer node of a pipeline must stay inside the agent's explores and their fields. */
    private static async assertComposerNodesInScope(
        toolsRuntime: McpAiAgentToolsRuntime,
        queries: SourceQuery[],
        loadedExplores: Explore[],
    ): Promise<void> {
        const explores = [
            ...loadedExplores,
            ...(await McpService.loadComposerNodeExplores(
                toolsRuntime,
                queries.filter(
                    (node) =>
                        node.sourceType !== QuerySourceType.SEMANTIC_LAYER ||
                        !loadedExplores.some(
                            ({ name }) => name === node.exploreName,
                        ),
                ),
            )),
        ];
        queries.forEach((node) => {
            if (node.sourceType !== QuerySourceType.SEMANTIC_LAYER) return;
            const explore = explores.find(
                ({ name }) => name === node.exploreName,
            );
            if (!explore) {
                throw new NotFoundError(
                    `Explore not found: ${node.exploreName}`,
                );
            }
            McpService.assertMetricQueryFieldsInExplore(
                McpService.toScopedMetricQuery(node),
                explore,
            );
        });
    }

    private static parseRenderChartTarget(
        args: unknown,
        nodesEnabled: boolean,
    ): ToolRenderChartTarget {
        if (!nodesEnabled) {
            return {
                source: 'query',
                args: toolRenderChartArgsSchemaTransformed.parse(args),
            };
        }
        const parsed =
            toolRenderChartComposerArgsSchemaTransformed.safeParse(args);
        if (!parsed.success) {
            throw new ParameterError(
                parsed.error.issues
                    .map(({ path: issuePath, message }) =>
                        issuePath.length > 0
                            ? `${issuePath.join('.')}: ${message}`
                            : message,
                    )
                    .join('; '),
            );
        }
        return parsed.data;
    }

    /** Draws a composer session node: its pipeline runs again (usually a results cache hit) under this call's scope. */
    private async renderComposerNodeChart({
        ctx,
        projectUuid,
        agentUuid,
        target: { node, title, description },
        deadlineMs,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        agentUuid?: string;
        target: Extract<ToolRenderChartTarget, { source: 'node' }>;
        deadlineMs: number;
    }) {
        const { vizConfig, nodeId, sessionId } = node;
        if (vizConfig.type === 'big_number') {
            throw new ParameterError(
                'render_chart does not draw big_number for a node. Give the figure in your answer, or chart the breakdown behind it with another type.',
            );
        }
        // Runs the node's pipeline, so it needs what query needs, not just export.
        await this.assertAgentToolAllowed(ctx, McpToolName.QUERY, {
            projectUuid,
            agentUuid,
        });
        const { user, organizationUuid } = McpService.getAccount(ctx);
        await this.assertComposerQueriesEnabled(user, projectUuid, agentUuid);
        if (
            !(await this.aiAgentModel.useComposerSession({
                sessionUuid: sessionId,
                userUuid: user.userUuid,
                organizationUuid,
                projectUuid,
            }))
        ) {
            throw new ParameterError(
                `sessionId "${sessionId}" is unknown or belongs to another user or project. Pass the sessionId returned by the query call that ran the node.`,
            );
        }
        const sessionNodes = await this.aiAgentModel.listComposerQueryNodes(
            composerSessionScope(sessionId),
        );
        const sessionNode = sessionNodes.find((n) => n.nodeId === nodeId);
        if (!sessionNode) {
            throw new ParameterError(
                `Node "${nodeId}" is not a saved node of session "${sessionId}". Saved nodes: ${
                    sessionNodes.map((n) => n.nodeId).join(', ') || 'none'
                }. A query call saves a node only if it finishes before the call returns. If you polled the node to completion, build the visual from the rows get_query_result returned.`,
            );
        }
        const queries = buildComposerArtifactPipeline({
            queries: [sessionNode],
            threadNodes: sessionNodes,
            scopeName: 'session',
        });
        if (
            queries.some((q) => q.sourceType === QuerySourceType.SQL) &&
            !(await this.isRunSqlEnabled(user, projectUuid))
        ) {
            throw new ForbiddenError(
                `Node "${nodeId}" reads a sql node, which needs SQL Runner access this user lacks in this project.`,
            );
        }
        const toolsRuntime = await this.getToolsRuntime(
            ctx,
            projectUuid,
            agentUuid,
            QueryExecutionContext.MCP_QUERY,
        );
        await McpService.assertComposerNodesInScope(toolsRuntime, queries, []);

        const run = await toolsRuntime.runComposerQueriesUntilDeadline({
            queries,
            terminalNodeId: nodeId,
            otherUnreadNodeIds: [],
            sampleNodeIds: [],
            deadlineMs,
            readAllTerminalRows: true,
        });
        if (run.status === 'failure') {
            throw new UnexpectedServerError(run.error);
        }
        if (run.status === 'running') {
            const queryUuid =
                run.submissions.find((sub) => sub.nodeId === nodeId)
                    ?.queryUuid ?? '';
            return McpService.getRenderChartRunningResponse(
                queryUuid,
                `Node "${nodeId}" is still running, not failed. Poll get_query_result with queryUuid ${queryUuid} until it is done, then build the visual from the rows it returns.`,
            );
        }
        const columns = Object.values(run.terminal.columns);
        // An empty sql result reports no columns, so there is nothing to check or draw.
        const hasColumns = columns.length > 0;
        const referenceErrors = hasColumns
            ? getComposerVizConfigReferenceErrors({
                  columns: toComposerNodeColumns(run.terminal.columns),
                  vizConfig,
                  customChartTypeSlots: [],
              })
            : [];
        if (referenceErrors.length > 0) {
            throw new ParameterError(
                `vizConfig does not match node "${nodeId}": ${referenceErrors.join('; ')}. Columns of node "${nodeId}": ${columns
                    .map(({ reference, type }) => `${reference} (${type})`)
                    .join(', ')}.`,
            );
        }
        const chart = getComposerRunQueryToolChart({
            columns,
            rows: run.terminal.rows,
            vizConfig: hasColumns ? vizConfig : { ...vizConfig, type: 'table' },
            metadata: {
                title: title ?? sessionNode.title ?? nodeId,
                description,
            },
        });
        if (!chart) {
            throw new UnexpectedServerError(
                `Cannot draw a ${vizConfig.type} chart of node "${nodeId}"`,
            );
        }
        return this.buildRenderChartResponse({
            ctx,
            queryUuid: run.terminal.queryUuid,
            projectUuid,
            agentUuid,
            queryTool: chart.tool,
            rows: chart.rows,
            fields: chart.fields,
            getPivotedResults: pivotRowsInMemory,
            exploreUrl: null,
        });
    }

    private static toScopedMetricQuery(node: SemanticLayerSourceQuery) {
        return {
            dimensions: node.dimensions,
            metrics: node.metrics,
            sorts: node.sorts ?? [],
            filters: node.filters ?? {},
            additionalMetrics: node.additionalMetrics,
            tableCalculations: node.tableCalculations,
            customDimensions: node.customDimensions,
        };
    }

    // Runs the chart's source query again with the chart pivot, keeping its parameters and the session's user attribute overrides.
    private async getPivotedChartResults({
        ctx,
        projectUuid,
        sourceQueryHistory,
        pivotConfiguration,
        deadlineMs,
        signal,
        noSeriesMessage,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        sourceQueryHistory: QueryHistory;
        pivotConfiguration: PivotConfiguration;
        deadlineMs: number;
        signal: AbortSignal;
        noSeriesMessage: string;
    }): Promise<McpChartPivotResult> {
        const { account } = McpService.getAccount(ctx);
        const parameters =
            sourceQueryHistory.requestParameters?.parameters ?? null;
        const { queryUuid } =
            await this.asyncQueryService.executeAsyncMetricQuery({
                account,
                projectUuid,
                metricQuery: sourceQueryHistory.metricQuery,
                context: QueryExecutionContext.MCP_RUN_METRIC_QUERY,
                userAttributeOverrides:
                    await this.getUserAttributeOverridesFromContext(ctx),
                parameters: parameters ?? undefined,
                pivotConfiguration,
            });
        const queryHistory =
            await this.asyncQueryService.pollQueryHistoryUntilDeadline({
                account,
                projectUuid,
                queryUuid,
                deadlineMs,
                pollIntervalMs: MCP_QUERY_POLL_INTERVAL_MS,
                signal,
            });
        if (McpService.isQueryRunningStatus(queryHistory.status)) {
            return { status: 'running' };
        }
        if (queryHistory.status !== QueryHistoryStatus.READY) {
            throw new UnexpectedServerError(
                queryHistory.error ??
                    `Grouped query finished with status ${queryHistory.status}`,
            );
        }
        const results = await this.asyncQueryService.getRawAsyncQueryResults({
            account,
            reader: buildResultReader(
                account,
                QueryExecutionContext.MCP_RUN_SQL,
                QuerySurface.MCP,
            ),
            projectUuid,
            queryUuid,
            aiAccessOnly: true,
        });
        if (!results.pivotDetails) {
            throw new ParameterError(noSeriesMessage);
        }
        return {
            status: 'done',
            pivot: {
                rows: results.rows,
                fieldsMap: results.fields,
                pivotDetails: results.pivotDetails,
                parameters,
                timezone: results.displayTimezone,
            },
        };
    }

    private async buildRenderChartResponse({
        ctx,
        queryUuid,
        projectUuid,
        agentUuid,
        queryTool,
        rows,
        fields,
        getPivotedResults,
        exploreUrl,
    }: {
        ctx: McpProtocolContext;
        queryUuid: string;
        projectUuid: string;
        agentUuid?: string;
        queryTool: ToolRunQueryArgsTransformed;
        rows: Record<string, unknown>[];
        fields: ItemsMap;
        getPivotedResults: GetPivotedResultsFn;
        exploreUrl: string | null;
    }) {
        if (rows.length === 0) {
            return {
                content: [
                    {
                        type: 'text' as const,
                        text: `Result rendered for queryUuid: ${queryUuid}, but the query returned 0 rows.${
                            exploreUrl
                                ? ` Explore from here: ${exploreUrl}`
                                : ''
                        }`,
                    },
                ],
                structuredContent: {
                    result: {
                        status: 'done' as const,
                        queryUuid,
                        echartsOption: null,
                        exploreUrl,
                    },
                },
                _meta: {
                    result: {
                        rows: [],
                        fields,
                        echartsOption: null,
                        exploreUrl,
                    },
                },
            };
        }

        const echartsOption = await getSlackAiEchartsConfig({
            toolArgs: {
                type: AiResultType.QUERY_RESULT,
                tool: queryTool,
            },
            queryResults: {
                rows,
                fields,
            },
            getPivotedResults,
        });

        const mcpEchartsOption = echartsOption
            ? {
                  ...echartsOption,
                  animation: true,
                  backgroundColor: 'transparent',
                  tooltip: {
                      ...(typeof echartsOption.tooltip === 'object'
                          ? echartsOption.tooltip
                          : {}),
                      show: true,
                  },
              }
            : null;

        const scopeInfo = await this.getScopeInfo(ctx, projectUuid, agentUuid);

        const content = [
            {
                type: 'text' as const,
                text: `${mcpEchartsOption ? 'Chart' : 'Result table'} sent to the chart app for queryUuid: ${queryUuid}. Only MCP App-capable clients display it; echartsOption in structuredContent is a placeholder, not a failed render. If your client cannot display MCP Apps, the user has not seen it: build the visual from the query rows.${
                    exploreUrl ? ` Explore from here: ${exploreUrl}` : ''
                }`,
            },
        ];
        if (scopeInfo) {
            content.push({
                type: 'text' as const,
                text: `[Scope: ${scopeInfo}]`,
            });
        }

        return {
            content,
            structuredContent: {
                result: {
                    status: 'done' as const,
                    queryUuid,
                    echartsOption: mcpEchartsOption ? {} : null,
                    exploreUrl,
                },
            },
            _meta: {
                result: {
                    rows,
                    fields,
                    echartsOption: mcpEchartsOption,
                    exploreUrl,
                },
            },
        };
    }

    private async buildCustomChartTypeRenderResponse({
        ctx,
        projectUuid,
        agentUuid,
        renderTool,
        chartConfig,
        queryTool,
        sourceQueryHistory,
        deadlineMs,
        signal,
    }: {
        ctx: McpProtocolContext;
        projectUuid: string;
        agentUuid?: string;
        renderTool: ToolRenderChartArgsTransformed;
        chartConfig: ToolRunQueryCustomChartTypeConfig;
        queryTool: ToolRunQueryArgsTransformed;
        sourceQueryHistory: QueryHistory;
        deadlineMs: number;
        signal: AbortSignal;
    }) {
        const { user, account } = McpService.getAccount(ctx);
        const { metricQuery } = sourceQueryHistory;
        const slug = chartConfig.customChartTypeSlug;
        if (
            !(await this.aiAgentToolsService.canUseCustomChartTypes({
                user,
                projectUuid,
            }))
        ) {
            throw new ForbiddenError(
                "Chart types aren't available in this project, or you don't have permission to use them.",
            );
        }
        const toolsRuntime = await this.getToolsRuntime(
            ctx,
            projectUuid,
            agentUuid,
        );
        const resolved = await toolsRuntime.resolveCustomChartType(slug);
        if (!resolved) {
            throw new NotFoundError(
                `Custom chart type "${slug}" was not found in this project. Use find_custom_chart_types or list_custom_chart_types to look up chart type slugs.`,
            );
        }
        const configErrors = getMcpCustomChartTypeConfigErrors(
            chartConfig,
            resolved.schema,
            metricQuery,
        );
        if (configErrors.length > 0) {
            throw new ParameterError(
                `Invalid configuration for custom chart type "${slug}":\n\n${configErrors.join(
                    '\n\n',
                )}\n\nCall find_custom_chart_types with slug "${slug}" to see its slots and options, then bind each slot to a field selected by run_metric_query.`,
            );
        }

        const [results, palette] = await Promise.all([
            this.asyncQueryService.getRawAsyncQueryResults({
                account,
                reader: buildResultReader(
                    account,
                    QueryExecutionContext.MCP_RUN_SQL,
                    QuerySurface.MCP,
                ),
                projectUuid,
                queryUuid: renderTool.queryUuid,
                aiAccessOnly: true,
            }),
            this.projectService.getResolvedColorPalette(user, projectUuid),
        ]);
        const customChart: McpExploreCustomChart = {
            config: chartConfig,
            chartType: {
                dataAppVizUuid: resolved.dataAppVizUuid,
                dataAppVizVersion: resolved.dataAppVizVersion,
                fields: resolved.schema.fields,
            },
        };
        const pivotConfiguration =
            results.rows.length > 0
                ? derivePivotConfigurationFromChart(
                      buildMcpCustomChartSavedChart(customChart),
                      metricQuery,
                      results.fields,
                  )
                : undefined;
        const pivotResult = pivotConfiguration
            ? await this.getPivotedChartResults({
                  ctx,
                  projectUuid,
                  sourceQueryHistory,
                  pivotConfiguration,
                  deadlineMs,
                  signal,
                  noSeriesMessage: `Custom chart type "${slug}" returned no series to draw. Bind its series slot to a different query dimension, or leave it unbound.`,
              })
            : null;
        if (pivotResult?.status === 'running') {
            return McpService.getRenderChartRunningResponse(
                renderTool.queryUuid,
            );
        }
        const pivot = pivotResult?.pivot ?? null;
        const vizResult = pivot
            ? {
                  rows: pivot.rows,
                  fields: pivot.fieldsMap,
                  pivotDetails: pivot.pivotDetails,
                  parameters: pivot.parameters,
                  displayTimezone: pivot.timezone,
              }
            : {
                  rows: results.rows,
                  fields: results.fields,
                  pivotDetails: null,
                  parameters:
                      sourceQueryHistory.requestParameters?.parameters ?? null,
                  displayTimezone: results.displayTimezone,
              };

        const fieldIds = results.rows[0]
            ? Object.keys(results.rows[0])
            : Object.keys(results.fields);
        const exploreUrl = await this.buildMetricExploreUrl({
            ctx,
            projectUuid,
            metricQuery,
            fieldsMap: results.fields,
            columnOrder: fieldIds,
            queryTool,
            customChart,
        });
        const previewOrigin = getMcpPreviewOrigin(this.lightdashConfig);

        const content = [
            {
                type: 'text' as const,
                text: `Custom chart type "${resolved.name}" (${slug}, version ${resolved.dataAppVizVersion}) sent to the chart app for queryUuid: ${renderTool.queryUuid}. Only MCP App-capable clients display it; echartsOption in structuredContent is a placeholder, not a failed render. If your client cannot display MCP Apps, the user has not seen it: build the visual from the query rows.${
                    results.rows.length === 0
                        ? ' The query returned 0 rows.'
                        : ''
                }${exploreUrl ? ` Explore from here: ${exploreUrl}` : ''}`,
            },
        ];
        const scopeInfo = await this.getScopeInfo(ctx, projectUuid, agentUuid);
        if (scopeInfo) {
            content.push({
                type: 'text' as const,
                text: `[Scope: ${scopeInfo}]`,
            });
        }

        return {
            content,
            structuredContent: {
                result: {
                    status: 'done' as const,
                    queryUuid: renderTool.queryUuid,
                    echartsOption: {},
                    exploreUrl,
                },
            },
            _meta: {
                result: {
                    rows: results.rows,
                    fields: results.fields,
                    echartsOption: null,
                    exploreUrl,
                    customChartType: {
                        dataAppVizUuid: resolved.dataAppVizUuid,
                        previewOrigin,
                        vizContext: buildMcpCustomChartTypeVizContext({
                            chartConfig,
                            schema: resolved.schema,
                            ...vizResult,
                            colorPalette: palette.colors,
                        }),
                        slug,
                        version: resolved.dataAppVizVersion,
                        renderArgs: {
                            projectUuid,
                            ...(agentUuid ? { agentUuid } : {}),
                            queryUuid: renderTool.queryUuid,
                            chartConfig,
                            title: renderTool.title,
                            description: renderTool.description,
                        },
                    },
                },
            },
        };
    }

    private registerGetCustomChartTypeFrameTool(): void {
        registerAppTool(
            this.mcpServer,
            mcpGetCustomChartTypeFrameTool.name,
            {
                title: mcpGetCustomChartTypeFrameTool.title,
                description: mcpGetCustomChartTypeFrameTool.description,
                inputSchema: mcpGetCustomChartTypeFrameTool.inputSchema.shape,
                outputSchema: mcpGetCustomChartTypeFrameTool.outputSchema.shape,
                annotations: mcpGetCustomChartTypeFrameTool.annotations,
                _meta: { ui: { visibility: ['app'] } },
            },
            this.wrapToolCallback(
                mcpGetCustomChartTypeFrameTool.name,
                async (
                    args: z.infer<
                        typeof mcpGetCustomChartTypeFrameTool.inputSchema
                    >,
                    extra,
                ) => this.getCustomChartTypeFrame(getMcpContext(extra), args),
            ),
        );
    }

    private async getCustomChartTypeFrame(
        ctx: McpProtocolContext,
        args: z.infer<typeof mcpGetCustomChartTypeFrameTool.inputSchema>,
    ) {
        const projectUuid = await this.resolveToolProjectUuid(
            ctx,
            args.projectUuid,
        );
        const { user } = McpService.getAccount(ctx);
        // Applies the same project and agent scope checks as render_chart.
        await this.getToolsRuntime(ctx, projectUuid, args.agentUuid);
        const token =
            await this.aiAgentToolsService.getMcpCustomChartTypePreviewToken({
                user,
                projectUuid,
                dataAppVizUuid: args.dataAppVizUuid,
                version: args.version,
            });
        const contentSecurityPolicy =
            this.getCustomChartTypeContentSecurityPolicy({
                dataAppVizUuid: args.dataAppVizUuid,
                version: args.version,
                token,
            });
        if (contentSecurityPolicy === null) {
            throw new UnexpectedServerError(
                'Cannot build the chart type policy',
            );
        }
        const structuredContent = {
            indexUrl: buildMcpCustomChartTypeIndexUrl({
                previewOrigin: getMcpPreviewOrigin(this.lightdashConfig),
                dataAppVizUuid: args.dataAppVizUuid,
                version: args.version,
                token,
            }),
            contentSecurityPolicy,
        };
        return {
            content: [
                { type: 'text' as const, text: 'Chart type frame ready.' },
            ],
            structuredContent,
        };
    }

    /** The policy the preview router serves with the bundle, in the form a <meta> tag accepts. */
    private getCustomChartTypeContentSecurityPolicy({
        dataAppVizUuid,
        version,
        token,
    }: {
        dataAppVizUuid: string;
        version: number;
        token: string;
    }): string | null {
        const { appRuntime, lightdashSecrets } = this.lightdashConfig;
        const verified = verifyPreviewToken(
            token,
            lightdashSecrets,
            dataAppVizUuid,
            version,
        );
        if (!verified.ok) {
            this.logger.warn(
                'Cannot build custom chart type policy for MCP render',
                {
                    dataAppVizUuid,
                    version,
                },
            );
            return null;
        }
        return toMetaContentSecurityPolicy(
            buildCspHeader(
                appRuntime,
                [],
                verified.payload.browserImageOrigins,
            ),
        );
    }

    private static buildMetricQueryPollResult({
        queryUuid,
        rows,
        fields,
        exploreUrl,
        appliedParametersNote,
        liveResultNotices,
    }: {
        queryUuid: string;
        rows: Record<string, unknown>[];
        fields: ItemsMap;
        exploreUrl: string | null;
        appliedParametersNote?: string;
        liveResultNotices?: LiveResultNotice[] | null;
    }) {
        const liveResultNoticesNote = getLiveResultNoticesNote(
            liveResultNotices ?? undefined,
        ).trim();
        const fieldIds = rows[0] ? Object.keys(rows[0]) : Object.keys(fields);
        const csvHeaders = fieldIds.map((fieldId) => {
            const item = fields[fieldId];
            if (!item) return fieldId;
            return getItemLabelWithoutTableName(item);
        });
        const csvRows = rows.map((row) =>
            CsvService.convertRowToCsv(row, fields, true, fieldIds),
        );
        const csv = stringify(csvRows, {
            header: true,
            columns: csvHeaders,
        });

        // render_chart needs the queryUuid, and clients that only surface
        // `content` (not structuredContent) can't otherwise recover it and may
        // invent an invalid id. Emit it as a separate text block so the result
        // block stays untouched for clients that render it directly.
        const body = rows.length === 0 ? 'Query returned 0 rows.' : csv;

        return {
            content: [
                {
                    type: 'text' as const,
                    text: body,
                },
                ...(appliedParametersNote
                    ? [
                          {
                              type: 'text' as const,
                              text: appliedParametersNote.trim(),
                          },
                      ]
                    : []),
                ...(liveResultNoticesNote
                    ? [{ type: 'text' as const, text: liveResultNoticesNote }]
                    : []),
                {
                    type: 'text' as const,
                    text: `queryUuid: ${queryUuid}`,
                },
            ],
            structuredContent: {
                result: {
                    status: 'done' as const,
                    queryUuid,
                    rows,
                    fields,
                    exploreUrl,
                },
            },
        };
    }

    private async buildSqlQueryResultResponse({
        ctx,
        queryUuid,
        projectUuid,
        agentUuid,
        pageSize,
        maxPageSize = this.lightdashConfig.mcp.runSqlMaxLimit,
        includeStatus,
        sqlRunnerUrl,
    }: {
        ctx: McpProtocolContext;
        queryUuid: string;
        projectUuid: string;
        agentUuid?: string;
        pageSize?: number;
        maxPageSize?: number;
        includeStatus: boolean;
        sqlRunnerUrl: string | null;
    }) {
        const { account } = McpService.getAccount(ctx);
        const result = await this.asyncQueryService.getAsyncQueryResults({
            account,
            reader: buildResultReader(
                account,
                QueryExecutionContext.MCP_RUN_SQL,
                QuerySurface.MCP,
            ),
            projectUuid,
            queryUuid,
            page: 1,
            pageSize,
            maxPageSize,
            aiAccessOnly: true,
        });

        if (result.status !== QueryHistoryStatus.READY) {
            throw new UnexpectedServerError(
                `SQL query is not ready: ${result.status}`,
            );
        }

        const rows = result.rows.map((row) =>
            Object.fromEntries(
                Object.entries(row).map(([key, cell]) => [key, cell.value.raw]),
            ),
        );
        const columns = Object.values(result.columns).map(
            (column) => column.reference,
        );

        if (rows.length === 0) {
            const header =
                columns.length > 0 ? `Columns: ${columns.join(', ')}` : '';
            return this.buildScopedResponse(
                ctx,
                `Query returned 0 rows.${header ? ` ${header}` : ''}`,
                {
                    result: {
                        ...(includeStatus ? { queryUuid } : {}),
                        status: 'done' as const,
                        rows: [],
                        columns,
                        rowCount: 0,
                        sqlRunnerUrl,
                    },
                },
                projectUuid,
                agentUuid,
            );
        }

        const csv = stringify(rows, {
            header: true,
            columns,
        });

        return this.buildScopedResponse(
            ctx,
            csv,
            {
                result: {
                    ...(includeStatus ? { queryUuid } : {}),
                    status: 'done' as const,
                    rows,
                    columns,
                    rowCount: rows.length,
                    sqlRunnerUrl,
                },
            },
            projectUuid,
            agentUuid,
        );
    }

    /**
     * Registers the run_ai_writeback tool on the current server. Kept separate
     * so setupHandlers can register it conditionally (dark launch — see the
     * AiWriteback gate in setupHandlers).
     */
    private registerRunAiWritebackTool(agentIdentityEnabled: boolean): void {
        this.registerTrackedTool(
            mcpRunAiWritebackTool.name,
            {
                title: mcpRunAiWritebackTool.title,
                description: mcpRunAiWritebackTool.description,
                inputSchema: mcpRunAiWritebackTool.inputSchema.shape,
                outputSchema: mcpRunAiWritebackTool.outputSchema.shape,
                annotations: mcpRunAiWritebackTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);

                const { user, account } = McpService.getAccount(ctx);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                try {
                    const { aiWritebackRunUuid, createdAt, updatedAt } =
                        await this.aiWritebackService.enqueueWriteback({
                            agentIdentityEnabled,
                            user,
                            projectUuid,
                            prompt: args.prompt,
                            source: 'mcp',
                            agentPermissionsApply: mcpAgentPermissionsApply(
                                account.authentication.type,
                            ),
                        });

                    // Server-directed task augmentation (MCP Tasks extension):
                    // only clients that declared the extension in this
                    // request's _meta get a task handle instead of the legacy
                    // uuid + poll-tool response.
                    if (clientSupportsMcpTasks(extra._meta)) {
                        return McpService.buildAiWritebackCreateTaskResult(
                            aiWritebackRunUuid,
                            createdAt,
                            updatedAt,
                            // The SDK types tool results as CallToolResult; the
                            // tasks extension replaces it with a CreateTaskResult,
                            // which the SDK passes through unvalidated.
                        ) as unknown as CallToolResult;
                    }

                    return await this.buildScopedResponse(
                        ctx,
                        `Started AI writeback (run ${aiWritebackRunUuid}). This can take several minutes — call get_ai_writeback_status with this id to check progress and get the pull request URL once it's ready.`,
                        { aiWritebackRunUuid },
                        projectUuid,
                    );
                } catch (e) {
                    if (e instanceof AiAccessRefusedError) throw e;
                    const errorMessage =
                        e instanceof Error ? e.message : String(e);
                    this.logger.error(
                        `[McpService] Error in run_ai_writeback tool: ${errorMessage}`,
                    );
                    return {
                        content: [
                            {
                                type: 'text' as const,
                                text: `Error starting AI writeback: ${errorMessage}`,
                            },
                        ],
                        isError: true,
                    };
                }
            },
        );
    }

    /**
     * Data app and Chart Studio build tools, each group gated on its own. The
     * theme and build status tools serve both groups, so they register once
     * when either is on. Registration order keeps tools/list stable.
     */
    private registerAppBuildTools({
        dataAppBuildsEnabled,
        chartTypeBuildsEnabled,
    }: {
        dataAppBuildsEnabled: boolean;
        chartTypeBuildsEnabled: boolean;
    }): void {
        const anyBuildsEnabled = dataAppBuildsEnabled || chartTypeBuildsEnabled;
        if (dataAppBuildsEnabled) {
            this.registerGenerateDataAppTool();
            this.registerIterateDataAppTool();
        }
        if (anyBuildsEnabled) this.registerListDataAppThemesTool();
        if (dataAppBuildsEnabled) this.registerListDataAppConnectionsTool();
        if (anyBuildsEnabled) this.registerGetDataAppBuildStatusTool();
        if (chartTypeBuildsEnabled) {
            this.registerCreateCustomChartTypeTool();
            this.registerIterateCustomChartTypeTool();
        }
    }

    /**
     * Shared shape of a data app build tool: resolve the project, run against
     * the tools runtime, and surface a failure as a tool error rather than a
     * protocol error. `run` returns what the caller sees.
     */
    private async callDataAppBuildTool<
        TStructuredContent extends Record<string, unknown>,
    >(
        extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
        args: { projectUuid: string; agentUuid?: string },
        errorLogContext: string,
        run: (
            toolsRuntime: McpAiAgentToolsRuntime,
            projectUuid: string,
        ) => Promise<{
            summary: string;
            structuredContent: TStructuredContent;
        }>,
    ) {
        const ctx = getMcpContext(extra);
        const projectUuid = await this.resolveToolProjectUuid(
            ctx,
            args.projectUuid,
        );
        try {
            const toolsRuntime = await this.getToolsRuntime(
                ctx,
                projectUuid,
                args.agentUuid,
            );
            const { summary, structuredContent } = await run(
                toolsRuntime,
                projectUuid,
            );
            return await this.buildScopedResponse(
                ctx,
                summary,
                structuredContent,
                projectUuid,
                args.agentUuid,
            );
        } catch (e) {
            if (e instanceof AiAccessRefusedError) throw e;
            const errorMessage = getErrorMessage(e);
            this.logger.error(
                `[McpService] ${errorLogContext}: ${errorMessage}`,
            );
            return {
                content: [{ type: 'text' as const, text: errorMessage }],
                isError: true,
            };
        }
    }

    private registerGenerateDataAppTool(): void {
        this.registerTrackedTool(
            mcpGenerateDataAppTool.name,
            {
                title: mcpGenerateDataAppTool.title,
                description: mcpGenerateDataAppTool.description,
                inputSchema: mcpGenerateDataAppTool.inputSchema.shape,
                outputSchema: mcpGenerateDataAppTool.outputSchema.shape,
                annotations: mcpGenerateDataAppTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error starting the data app build. No app was created',
                    async (toolsRuntime) => {
                        const { slug, version, warnings } =
                            await toolsRuntime.generateDataApp({
                                name: args.name,
                                prompt: args.prompt,
                                template: args.template ?? null,
                                dashboardSlug: args.dashboardSlug ?? null,
                                chartSlugs: args.chartSlugs ?? null,
                                themeSlug: args.themeSlug ?? null,
                                externalConnectionSlugs:
                                    args.externalConnectionSlugs,
                                toolCallId: null,
                            });
                        return {
                            summary: withBuildWarnings(
                                `Started building the data app "${args.name}" as slug "${slug}", version ${version}. Poll get_data_app_build_status with that slug every ${DATA_APP_BUILD_POLL_INTERVAL_MS / 1000} seconds until it reports a terminal status.`,
                                warnings,
                            ),
                            structuredContent: { slug, version, warnings },
                        };
                    },
                ),
        );
    }

    private registerCreateCustomChartTypeTool(): void {
        this.registerTrackedTool(
            mcpCreateCustomChartTypeTool.name,
            {
                title: mcpCreateCustomChartTypeTool.title,
                description: mcpCreateCustomChartTypeTool.description,
                inputSchema: mcpCreateCustomChartTypeTool.inputSchema.shape,
                outputSchema: mcpCreateCustomChartTypeTool.outputSchema.shape,
                annotations: mcpCreateCustomChartTypeTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error starting the chart type build. No chart type was created',
                    async (toolsRuntime, projectUuid) => {
                        const sampleRows = await this.getSampleRows(
                            getMcpContext(extra),
                            projectUuid,
                            args.agentUuid,
                            args.queryUuid ?? null,
                            mcpCreateCustomChartTypeTool.name,
                        );
                        const vizContext =
                            sampleRows.kind === 'shared'
                                ? { sampleRows: sampleRows.sampleRows }
                                : null;
                        const { slug, version } =
                            await toolsRuntime.createCustomChartType({
                                name: args.name,
                                prompt: args.prompt,
                                themeSlug: args.themeSlug ?? null,
                                vizContext,
                            });
                        const chartStudioUrl = `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/chart-studio/${slug}`;
                        return {
                            summary: `Started building the chart type "${args.name}" as slug "${slug}", version ${version}. Poll get_data_app_build_status with appSlug "${slug}" every ${DATA_APP_BUILD_POLL_INTERVAL_MS / 1000} seconds until it reports a terminal status. Then open it in Chart Studio at ${chartStudioUrl}.${describeSampleRows(sampleRows)}`,
                            structuredContent: { slug, version },
                        };
                    },
                ),
        );
    }

    private registerIterateCustomChartTypeTool(): void {
        this.registerTrackedTool(
            mcpIterateCustomChartTypeTool.name,
            {
                title: mcpIterateCustomChartTypeTool.title,
                description: mcpIterateCustomChartTypeTool.description,
                inputSchema: mcpIterateCustomChartTypeTool.inputSchema.shape,
                outputSchema: mcpIterateCustomChartTypeTool.outputSchema.shape,
                annotations: mcpIterateCustomChartTypeTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error starting the chart type build. No version was added',
                    async (toolsRuntime, projectUuid) => {
                        const sampleRows = await this.getSampleRows(
                            getMcpContext(extra),
                            projectUuid,
                            args.agentUuid,
                            args.queryUuid ?? null,
                            mcpIterateCustomChartTypeTool.name,
                        );
                        const vizContext =
                            sampleRows.kind === 'shared'
                                ? { sampleRows: sampleRows.sampleRows }
                                : null;
                        const { slug, version, name } =
                            await toolsRuntime.iterateCustomChartType({
                                slug: args.slug,
                                prompt: args.prompt,
                                themeSlug: args.themeSlug ?? null,
                                vizContext,
                            });
                        const chartStudioUrl = `${this.lightdashConfig.siteUrl}/projects/${projectUuid}/chart-studio/${slug}`;
                        return {
                            summary: `Started building version ${version} of the chart type "${name}" (slug "${slug}"). Poll get_data_app_build_status with appSlug "${slug}" every ${DATA_APP_BUILD_POLL_INTERVAL_MS / 1000} seconds until it reports a terminal status. Then open it in Chart Studio at ${chartStudioUrl}.${describeSampleRows(sampleRows)}`,
                            structuredContent: { slug, version },
                        };
                    },
                ),
        );
    }

    private registerFindCustomChartTypesTool(): void {
        this.registerTrackedTool(
            mcpFindCustomChartTypesTool.name,
            {
                title: mcpFindCustomChartTypesTool.title,
                description: mcpFindCustomChartTypesTool.description,
                inputSchema: mcpFindCustomChartTypesTool.inputSchema.shape,
                outputSchema: mcpFindCustomChartTypesTool.outputSchema.shape,
                annotations: mcpFindCustomChartTypesTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error finding custom chart types',
                    async (toolsRuntime) => {
                        const query = args.query?.trim() || null;
                        const slug = args.slug?.trim() || null;
                        const request = (() => {
                            if (query !== null && slug === null)
                                return { query };
                            if (slug !== null && query === null)
                                return { slug };
                            throw new ParameterError(
                                'Set exactly one of query (search) or slug (fetch one chart type).',
                            );
                        })();
                        const results =
                            await toolsRuntime.searchCustomChartTypes(request);
                        const listed = results
                            .map((match) => `${match.name} (${match.slug})`)
                            .join(', ');
                        const truncated =
                            results.length >=
                            AiAgentToolsService.CUSTOM_CHART_TYPES_SEARCH_LIMIT
                                ? ' More may match: refine the query or browse with list_custom_chart_types.'
                                : '';
                        return {
                            summary:
                                results.length === 0
                                    ? `No custom chart type matched ${'slug' in request ? `slug "${request.slug}"` : `"${request.query}"`}.`
                                    : `Found ${results.length} custom chart type(s): ${listed}. Slots, options and versions are in structuredContent.${truncated}`,
                            structuredContent: { results },
                        };
                    },
                ),
        );
    }

    private registerListCustomChartTypesTool(): void {
        this.registerTrackedTool(
            mcpListCustomChartTypesTool.name,
            {
                title: mcpListCustomChartTypesTool.title,
                description: mcpListCustomChartTypesTool.description,
                inputSchema: mcpListCustomChartTypesTool.inputSchema.shape,
                outputSchema: mcpListCustomChartTypesTool.outputSchema.shape,
                annotations: mcpListCustomChartTypesTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error listing custom chart types',
                    async (toolsRuntime) => {
                        const { output, skippedOnPage } =
                            await toolsRuntime.listCustomChartTypesPage({
                                page: args.page ?? 1,
                            });
                        const { pagination, results } = output;
                        const listed = results
                            .map((match) => `${match.name} (${match.slug})`)
                            .join(', ');
                        const pageSummary = (() => {
                            if (pagination.totalResults === 0)
                                return 'This project has no custom chart types.';
                            if (results.length === 0)
                                return `No custom chart types on page ${pagination.page} of ${pagination.totalPageCount}.`;
                            return `Page ${pagination.page} of ${pagination.totalPageCount} (${pagination.totalResults} custom chart types): ${listed}. Slots, options and versions are in structuredContent.`;
                        })();
                        const skipped =
                            skippedOnPage > 0
                                ? ` ${skippedOnPage} chart type(s) on this page could not be read and were left out.`
                                : '';
                        return {
                            summary: `${pageSummary}${skipped}`,
                            structuredContent: output,
                        };
                    },
                ),
        );
    }

    /** Sample rows from a completed run_metric_query, the way Chart Studio shares them. */
    private async getSampleRows(
        ctx: McpProtocolContext,
        projectUuid: string,
        agentUuid: string | undefined,
        queryUuid: string | null,
        toolName: string,
    ): Promise<SampleRowsOutcome> {
        if (queryUuid === null) {
            return { kind: 'not_requested' };
        }
        if (!this.lightdashConfig.appRuntime.sampleDataEnabled) {
            return { kind: 'sample_data_off' };
        }
        const { user, account } = McpService.getAccount(ctx);
        const reader = buildResultReader(
            account,
            QueryExecutionContext.MCP_RUN_SQL,
            QuerySurface.MCP,
        );
        const queryHistory = await this.asyncQueryService.getAsyncQueryHistory({
            account,
            reader,
            projectUuid,
            queryUuid,
        });
        if (
            queryHistory.context !== QueryExecutionContext.MCP_RUN_METRIC_QUERY
        ) {
            throw new ParameterError(
                `${toolName} currently supports queries started by run_metric_query`,
            );
        }
        if (queryHistory.status !== QueryHistoryStatus.READY) {
            throw new UnexpectedServerError(
                queryHistory.error ??
                    `Query is not ready to share sample rows; current status is ${queryHistory.status}`,
            );
        }
        await this.assertMetricQueryInEffectiveScope({
            ctx,
            user,
            projectUuid,
            agentUuid,
            metricQuery: queryHistory.metricQuery,
        });
        const { rows, fields, displayTimezone } =
            await this.asyncQueryService.getRawAsyncQueryResults({
                account,
                reader,
                projectUuid,
                queryUuid,
                maxRows: MAX_APP_VIZ_BUILD_SAMPLE_ROWS,
                aiAccessOnly: true,
            });
        const sampleRows = buildVizBuildSampleRows(
            rows,
            fields,
            displayTimezone,
        );
        return sampleRows.length > 0
            ? { kind: 'shared', sampleRows }
            : { kind: 'no_rows' };
    }

    private registerIterateDataAppTool(): void {
        this.registerTrackedTool(
            mcpIterateDataAppTool.name,
            {
                title: mcpIterateDataAppTool.title,
                description: mcpIterateDataAppTool.description,
                inputSchema: mcpIterateDataAppTool.inputSchema.shape,
                outputSchema: mcpIterateDataAppTool.outputSchema.shape,
                annotations: mcpIterateDataAppTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error starting the data app build. No version was added',
                    async (toolsRuntime) => {
                        const { slug, version, warnings } =
                            await toolsRuntime.iterateDataApp({
                                appSlug: args.appSlug,
                                prompt: args.prompt,
                                dashboardSlug: args.dashboardSlug ?? null,
                                chartSlugs: args.chartSlugs ?? null,
                                themeSlug: args.themeSlug ?? null,
                                externalConnectionSlugs:
                                    args.externalConnectionSlugs,
                                toolCallId: null,
                            });
                        return {
                            summary: withBuildWarnings(
                                `Started building version ${version} of the data app "${slug}". Poll get_data_app_build_status with that slug every ${DATA_APP_BUILD_POLL_INTERVAL_MS / 1000} seconds until it reports a terminal status.`,
                                warnings,
                            ),
                            structuredContent: { slug, version, warnings },
                        };
                    },
                ),
        );
    }

    private registerListDataAppConnectionsTool(): void {
        this.registerTrackedTool(
            mcpListDataAppConnectionsTool.name,
            {
                title: mcpListDataAppConnectionsTool.title,
                description: mcpListDataAppConnectionsTool.description,
                inputSchema: mcpListDataAppConnectionsTool.inputSchema.shape,
                outputSchema: mcpListDataAppConnectionsTool.outputSchema.shape,
                annotations: mcpListDataAppConnectionsTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error listing data app connections',
                    async (toolsRuntime) => {
                        const connections =
                            await toolsRuntime.listDataAppConnections({
                                appSlug: args.appSlug,
                            });
                        return {
                            summary:
                                connections.length === 0
                                    ? 'No external connections are available to link in this project. Omit externalConnectionSlugs.'
                                    : connections
                                          .map(
                                              (connection) =>
                                                  `${connection.slug}: ${connection.name} (${connection.origin})${
                                                      connection.linkedAliases
                                                          .length > 0
                                                          ? ` — linked as ${connection.linkedAliases.join(', ')}`
                                                          : ''
                                                  }`,
                                          )
                                          .join('\n'),
                            structuredContent: { connections },
                        };
                    },
                ),
        );
    }

    private registerListDataAppThemesTool(): void {
        this.registerTrackedTool(
            mcpListDataAppThemesTool.name,
            {
                title: mcpListDataAppThemesTool.title,
                description: mcpListDataAppThemesTool.description,
                inputSchema: mcpListDataAppThemesTool.inputSchema.shape,
                outputSchema: mcpListDataAppThemesTool.outputSchema.shape,
                annotations: mcpListDataAppThemesTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error listing data app themes',
                    async (toolsRuntime) => {
                        const themes = await toolsRuntime.listDataAppThemes();
                        return {
                            summary:
                                themes.length === 0
                                    ? 'The organization has no data app themes. Omit themeSlug when starting a build.'
                                    : themes
                                          .map(
                                              (theme) =>
                                                  `${theme.slug}: ${theme.name}${
                                                      theme.isDefault
                                                          ? ' (organization default)'
                                                          : ''
                                                  }${
                                                      theme.description
                                                          ? ` — ${theme.description}`
                                                          : ''
                                                  }`,
                                          )
                                          .join('\n'),
                            structuredContent: { themes },
                        };
                    },
                ),
        );
    }

    private registerGetDataAppBuildStatusTool(): void {
        this.registerTrackedTool(
            mcpGetDataAppBuildStatusTool.name,
            {
                title: mcpGetDataAppBuildStatusTool.title,
                description: mcpGetDataAppBuildStatusTool.description,
                inputSchema: mcpGetDataAppBuildStatusTool.inputSchema.shape,
                outputSchema: mcpGetDataAppBuildStatusTool.outputSchema.shape,
                annotations: mcpGetDataAppBuildStatusTool.annotations,
            },
            async (args, extra) =>
                this.callDataAppBuildTool(
                    extra,
                    args,
                    'Error getting data app build status',
                    async (toolsRuntime, projectUuid) => {
                        const { app, version } =
                            await toolsRuntime.getDataAppBuildStatus({
                                appSlug: args.appSlug,
                                version: args.version,
                            });
                        const response = getDataAppBuildStatusResponse({
                            siteUrl: this.lightdashConfig.siteUrl,
                            projectUuid,
                            appUuid: app.uuid,
                            name: app.name,
                            slug: app.slug,
                            version: version.version,
                            status: version.status,
                            error: version.error,
                            statusMessage: version.statusMessage,
                            isCustomChartType:
                                app.template === DATA_APP_VIZ_TEMPLATE,
                        });
                        return {
                            summary:
                                response.status === 'ready'
                                    ? `${response.statusMessage} Open it at ${response.href}`
                                    : `${response.statusMessage}${
                                          response.errorMessage
                                              ? ` ${response.errorMessage}`
                                              : ''
                                      }`,
                            structuredContent: response,
                        };
                    },
                ),
        );
    }

    private registerGetAiWritebackStatusTool(): void {
        this.registerTrackedTool(
            mcpGetAiWritebackStatusTool.name,
            {
                title: mcpGetAiWritebackStatusTool.title,
                description: mcpGetAiWritebackStatusTool.description,
                inputSchema: mcpGetAiWritebackStatusTool.inputSchema.shape,
                outputSchema: mcpGetAiWritebackStatusTool.outputSchema.shape,
                annotations: mcpGetAiWritebackStatusTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);

                const { user } = McpService.getAccount(ctx);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                try {
                    const { status, prUrl, errorMessage } =
                        await this.getAiWritebackTaskSnapshot(
                            user,
                            args.aiWritebackRunUuid,
                        );

                    let summary: string;
                    if (status === 'ready') {
                        summary = prUrl
                            ? `AI writeback complete. Pull request opened: ${prUrl}`
                            : 'AI writeback complete. The agent made no file changes, so no pull request was opened.';
                    } else if (status === 'error') {
                        summary = `AI writeback failed: ${errorMessage ?? 'unknown error'}`;
                    } else if (status === 'cancelled') {
                        summary = 'AI writeback cancelled.';
                    } else {
                        summary = `AI writeback still running (stage: ${status}). Check back in 10-15 seconds.`;
                    }

                    return await this.buildScopedResponse(
                        ctx,
                        summary,
                        { status, prUrl, errorMessage },
                        projectUuid,
                    );
                } catch (e) {
                    if (
                        e instanceof AiAccessRefusedError ||
                        e instanceof ForbiddenError
                    )
                        throw e;
                    const errorMessage =
                        e instanceof Error ? e.message : String(e);
                    this.logger.error(
                        `[McpService] Error in get_ai_writeback_status tool: ${errorMessage}`,
                    );
                    return {
                        content: [
                            {
                                type: 'text' as const,
                                text: `Error getting AI writeback status: ${errorMessage}`,
                            },
                        ],
                        isError: true,
                    };
                }
            },
        );
    }

    /**
     * MCP Tasks extension (io.modelcontextprotocol/tasks) surface for AI
     * writeback runs: tasks/get and tasks/cancel handlers backed by the
     * ai_writeback_run rows, with the run uuid doubling as the taskId. The
     * installed SDK predates the 2026-07-28 extension, so the handlers are
     * registered as raw JSON-RPC request handlers and the responses are
     * shaped by hand.
     */
    private registerAiWritebackTaskHandlers(): void {
        // The SDK refuses tasks/* request handlers unless a core `tasks`
        // capability is registered, so it unavoidably appears on the wire
        // even though this server speaks the 2026-07-28 extension shapes,
        // not the SDK's draft-era task protocol. Draft-era clients are not
        // drawn in by it in practice: the draft gates task-augmented calls
        // on per-tool execution.taskSupport, which no tool here declares.
        // Also advertise the extension itself (under `extensions` per the
        // final SEP, and `experimental` for draft-era clients, mirroring
        // the skills extension above).
        this.mcpServer.server.registerCapabilities({
            tasks: {},
            experimental: {
                [MCP_TASKS_EXTENSION_NAME]: {},
            },
            extensions: {
                [MCP_TASKS_EXTENSION_NAME]: {},
            },
        });

        this.mcpServer.server.setRequestHandler(
            GetTaskRequestSchema,
            async (request, ctx) =>
                this.handleGetAiWritebackTask(request.params.taskId, ctx),
        );

        this.mcpServer.server.setRequestHandler(
            CancelTaskRequestSchema,
            async (request, ctx) =>
                this.handleCancelAiWritebackTask(request.params.taskId, ctx),
        );
    }

    private async handleGetAiWritebackTask(
        taskId: string,
        extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
    ): Promise<McpGetTaskResult> {
        McpService.requireTasksCapability(extra);
        const ctx = getMcpContext(extra);
        const { user } = McpService.getAccount(ctx);

        const snapshot = await this.getAiWritebackTaskSnapshot(user, taskId);
        // The task namespace covers exactly the runs handles were issued for
        // ('mcp'-sourced); other surfaces' runs read as not found here even
        // though the legacy get_ai_writeback_status tool still serves them
        if (snapshot.source !== 'mcp') {
            throw McpService.taskNotFoundError(taskId);
        }

        const base: McpGetTaskResult = {
            resultType: 'complete',
            taskId,
            status: aiWritebackRunStatusToMcpTaskStatus(snapshot.status),
            statusMessage: getAiWritebackTaskStatusMessage(snapshot.status),
            createdAt: snapshot.createdAt.toISOString(),
            lastUpdatedAt: snapshot.updatedAt.toISOString(),
            // Run rows are retained indefinitely, so the handle never expires
            ttlMs: null,
            pollIntervalMs: MCP_AI_WRITEBACK_TASK_POLL_INTERVAL_MS,
        };

        switch (base.status) {
            case 'working':
            case 'cancelled':
            case 'input_required':
                return base;
            case 'completed': {
                // A run error is a tool-level failure: per the extension it
                // is a completed task whose result carries isError: true —
                // 'failed' is reserved for JSON-RPC protocol faults
                const runFailed = snapshot.status === 'error';
                let text: string;
                if (runFailed) {
                    text = `AI writeback failed: ${snapshot.errorMessage ?? 'unknown error'}`;
                } else if (snapshot.prUrl) {
                    text = `AI writeback complete. Pull request opened: ${snapshot.prUrl}`;
                } else {
                    text =
                        'AI writeback complete. The agent made no file changes, so no pull request was opened.';
                }
                return {
                    ...base,
                    result: {
                        content: [{ type: 'text', text }],
                        structuredContent: {
                            aiWritebackRunUuid: taskId,
                            status: snapshot.status,
                            prUrl: runFailed ? null : snapshot.prUrl,
                            errorMessage: runFailed
                                ? (snapshot.errorMessage ??
                                  'AI writeback failed')
                                : null,
                        },
                        isError: runFailed,
                    },
                };
            }
            case 'failed':
                // Unreachable: run statuses never map to 'failed' (reserved
                // for protocol faults), but the task vocabulary includes it
                return base;
            default:
                return assertUnreachable(
                    base.status,
                    `Unknown MCP task status: ${base.status}`,
                );
        }
    }

    private async handleCancelAiWritebackTask(
        taskId: string,
        extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
    ): Promise<McpCancelTaskResult> {
        McpService.requireTasksCapability(extra);
        const ctx = getMcpContext(extra);
        const { user } = McpService.getAccount(ctx);
        assertOAuthMcpToolAllowed(user.ability, McpToolName.RUN_AI_WRITEBACK);

        let outcome: {
            cancelled: boolean;
            status: AiWritebackRunStatus;
        };
        if (!isValidUuid(taskId)) {
            throw McpService.taskNotFoundError(taskId);
        }
        await this.getAiWritebackTaskSnapshot(user, taskId);
        try {
            outcome = await this.aiWritebackService.cancelRun(user, taskId);
        } catch (error) {
            throw McpService.toTaskMcpError(error, taskId);
        }

        if (!outcome.cancelled) {
            const taskStatus = aiWritebackRunStatusToMcpTaskStatus(
                outcome.status,
            );
            // Cancellation lost the finalize claim: the run is still working
            // but its git side effects are underway and can't be recalled
            if (taskStatus === 'working') {
                throw new McpError(
                    ErrorCode.InvalidParams,
                    `Task ${taskId} can no longer be cancelled: its pull request is being finalized`,
                );
            }
            throw new McpError(
                ErrorCode.InvalidParams,
                `Task ${taskId} is already in terminal status '${taskStatus}' and cannot be cancelled`,
            );
        }

        return { resultType: 'complete' };
    }

    /**
     * The extension mandates -32003 for tasks/* requests from clients that
     * did not declare the tasks capability in this request's _meta.
     */
    private static requireTasksCapability(
        extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
    ): void {
        if (!clientSupportsMcpTasks(extra._meta)) {
            throw new McpError(
                MCP_ERROR_CODE_MISSING_REQUIRED_CAPABILITY,
                `This request requires the ${MCP_TASKS_EXTENSION_NAME} capability to be declared in the request's _meta`,
                {
                    requiredCapabilities: {
                        extensions: { [MCP_TASKS_EXTENSION_NAME]: {} },
                    },
                },
            );
        }
    }

    /**
     * Resolves a taskId to its writeback run snapshot, normalizing every
     * lookup/authorization failure to the same task-not-found protocol error
     * so foreign task ids don't leak run existence.
     */
    private async getAiWritebackTaskSnapshot(
        user: SessionUser,
        taskId: string,
    ): Promise<{
        status: AiWritebackRunStatus;
        prUrl: string | null;
        errorMessage: string | null;
        createdAt: Date;
        updatedAt: Date;
        source: AiWritebackSource;
    }> {
        if (!isValidUuid(taskId)) {
            throw McpService.taskNotFoundError(taskId);
        }
        const snapshot = await this.aiWritebackService
            .getRunSnapshot(user, taskId)
            .catch((error) => {
                throw McpService.toTaskMcpError(error, taskId);
            });
        await this.assertMcpProjectAllowed(user, snapshot.projectUuid);
        return snapshot;
    }

    private static taskNotFoundError(taskId: string): McpError {
        return new McpError(
            ErrorCode.InvalidParams,
            `Task ${taskId} not found`,
        );
    }

    private static toTaskMcpError(error: unknown, taskId: string): Error {
        if (error instanceof NotFoundError || error instanceof ForbiddenError) {
            return McpService.taskNotFoundError(taskId);
        }
        return error instanceof Error ? error : new Error(String(error));
    }

    private static buildAiWritebackCreateTaskResult(
        aiWritebackRunUuid: string,
        createdAt: Date,
        updatedAt: Date,
    ): McpCreateTaskResult {
        return {
            resultType: 'task',
            taskId: aiWritebackRunUuid,
            status: 'working',
            statusMessage: getAiWritebackTaskStatusMessage('pending'),
            // Row timestamps, so the handle matches what tasks/get reports
            createdAt: createdAt.toISOString(),
            lastUpdatedAt: updatedAt.toISOString(),
            // Run rows are retained indefinitely, so the handle never expires
            ttlMs: null,
            pollIntervalMs: MCP_AI_WRITEBACK_TASK_POLL_INTERVAL_MS,
        };
    }

    private registerContentWriteTools(documentsEnabled: boolean): void {
        const createTool = documentsEnabled
            ? mcpCreateContentTool
            : withProjectScopeInput(createContentToolDefinition.for('mcp'));
        const editTool = documentsEnabled
            ? mcpEditContentTool
            : withProjectScopeInput(editContentToolDefinition.for('mcp'));
        this.registerTrackedTool(
            mcpCreateContentTool.name,
            {
                title: mcpCreateContentTool.title,
                description: createTool.description,
                inputSchema: createTool.inputSchema
                    .shape as typeof mcpCreateContentTool.inputSchema.shape,
                annotations: mcpCreateContentTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );
                const argsWithProject = { ...args, projectUuid };

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const createContentTool = getCreateContent({
                    createContent: toolsRuntime.createContent,
                    siteUrl: this.lightdashConfig.siteUrl,
                    sqlChartSaving: { mode: 'client_approved' },
                });
                if (args.type === 'document') {
                    const document = await toolsRuntime.createDocumentContent(
                        args.content,
                    );
                    return this.buildScopedResponse(
                        ctx,
                        this.documentToolText(document),
                        document,
                        projectUuid,
                        args.agentUuid,
                    );
                }
                const result = await createContentTool.execute!(
                    { ...argsWithProject, type: args.type } as Parameters<
                        NonNullable<typeof createContentTool.execute>
                    >[0],
                    {
                        toolCallId: '',
                        context: {},
                        messages: [],
                    },
                );

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );

        this.registerTrackedTool(
            mcpEditContentTool.name,
            {
                title: mcpEditContentTool.title,
                description: editTool.description,
                inputSchema: editTool.inputSchema
                    .shape as typeof mcpEditContentTool.inputSchema.shape,
                annotations: mcpEditContentTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );
                const argsWithProject = { ...args, projectUuid };

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const editContentTool = getEditContent({
                    prepareComposerChartEdit: null,
                    editContent: toolsRuntime.editContent,
                    siteUrl: this.lightdashConfig.siteUrl,
                    sqlChartSaving: { mode: 'client_approved' },
                });
                // Clients send null for the one of these they leave unused
                const patch = args.patch ?? null;
                const documentEdit = args.documentEdit ?? null;
                if (args.type === 'document') {
                    if (patch !== null || documentEdit === null) {
                        throw new ParameterError(
                            'Documents require documentEdit instead of patch',
                        );
                    }
                    const document = await toolsRuntime.editDocumentContent(
                        args.slug,
                        documentEdit,
                    );
                    return this.buildScopedResponse(
                        ctx,
                        this.documentToolText(document),
                        document,
                        projectUuid,
                        args.agentUuid,
                    );
                }
                if (documentEdit !== null || patch === null) {
                    throw new ParameterError(
                        'Charts and dashboards require patch instead of documentEdit',
                    );
                }
                const result = await editContentTool.execute!(
                    { ...argsWithProject, type: args.type, patch },
                    {
                        toolCallId: '',
                        context: {},
                        messages: [],
                    },
                );

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );
    }

    private registerCreateScheduledDeliveryTool(): void {
        this.registerTrackedTool(
            mcpCreateScheduledDeliveryTool.name,
            {
                title: mcpCreateScheduledDeliveryTool.title,
                description: mcpCreateScheduledDeliveryTool.description,
                inputSchema: mcpCreateScheduledDeliveryTool.inputSchema.shape,
                annotations: mcpCreateScheduledDeliveryTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const createScheduledDeliveryTool = getCreateScheduledDelivery({
                    createScheduledDelivery:
                        toolsRuntime.createScheduledDelivery,
                    siteUrl: this.lightdashConfig.siteUrl,
                });
                const result = await createScheduledDeliveryTool.execute!(
                    args,
                    {
                        toolCallId: '',
                        context: {},
                        messages: [],
                    },
                );

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );
    }

    private withAbsoluteRefusalSettingsUrl(
        refusal: AiAccessRefusal,
        projectUuid: string | null,
    ): AiAccessRefusal {
        const settingsUrl =
            refusal.settingsUrl ??
            getAiAccessRefusalSettingsUrl(refusal.reason, projectUuid);
        return {
            ...refusal,
            settingsUrl: settingsUrl
                ? new URL(settingsUrl, this.lightdashConfig.siteUrl).href
                : null,
            ...(refusal.explanationUrl
                ? {
                      explanationUrl: new URL(
                          refusal.explanationUrl,
                          this.lightdashConfig.siteUrl,
                      ).href,
                  }
                : {}),
            ...(refusal.blockers
                ? {
                      blockers: refusal.blockers.map((blocker) => ({
                          ...blocker,
                          settingsUrl: blocker.settingsUrl
                              ? new URL(
                                    blocker.settingsUrl,
                                    this.lightdashConfig.siteUrl,
                                ).href
                              : null,
                      })),
                  }
                : {}),
        };
    }

    private buildToolError(
        error: unknown,
        prefix: string | null,
        projectUuid: string | null,
    ): CallToolResult {
        if (error instanceof AiAccessRefusedError) {
            const refusal = this.withAbsoluteRefusalSettingsUrl(
                error.refusal,
                projectUuid,
            );
            const message = refusal.connectUrl
                ? `${refusal.message}\n\nConnect your agent (once per person): ${refusal.connectUrl}\nThen run the same call again.`
                : `${prefix && !refusal.settingsUrl ? `${prefix}: ` : ''}${refusal.message}`;
            const details = getAgentPermissionRefusalDetails(refusal);
            return {
                isError: true,
                content: [
                    {
                        type: 'text',
                        text: `${message}${refusal.settingsUrl ? `\n\n${refusal.settingsUrl}` : ''}${details ? `\n\n${details}` : ''}`,
                    },
                ],
                structuredContent: { refusal },
            };
        }
        return {
            isError: true,
            content: [
                {
                    type: 'text',
                    text: `${prefix}: ${error instanceof Error ? error.message : String(error)}`,
                },
            ],
        };
    }

    private async getAgentConnectionStatus(
        ctx: McpProtocolContext,
        requestedProjectUuid: string,
        resourceRequest = false,
    ) {
        const { account } = McpService.getAccount(ctx);
        const projectUuid = await this.resolveToolProjectUuid(
            ctx,
            requestedProjectUuid,
        );
        if (resourceRequest) {
            await this.assertAgentResourceAllowed(
                ctx,
                McpToolName.CONNECT_AGENT,
                {
                    projectUuid,
                },
            );
        }
        const access = await this.aiAccessService.getMyAccess(
            account,
            projectUuid,
            null,
        );
        if (access.refusal === null && access.identity === 'connected_person') {
            return {
                status: 'connected' as const,
                message: 'Your agent is connected to the warehouse.',
                connectUrl: null,
                settingsUrl: null,
                expiresAt: access.expiresAt?.toISOString() ?? null,
            };
        }
        if (
            access.refusal === null &&
            access.identity === 'ai_service_account'
        ) {
            return {
                status: 'not_required' as const,
                message:
                    "Agents run as the project's shared agent account. Nothing to connect.",
                connectUrl: null,
                settingsUrl: null,
                expiresAt: null,
            };
        }
        if (
            access.refusal?.reason === AiAccessRefusalReason.NEEDS_SIGN_IN ||
            access.refusal?.reason === AiAccessRefusalReason.SIGN_IN_EXPIRED
        ) {
            const connectUrl = access.refusal.connectUrl
                ? new URL(access.refusal.connectUrl)
                : null;
            connectUrl?.searchParams.set(
                'entryPoint',
                AgentIdentityConnectEntryPoint.MCP_CONNECT_LINK,
            );
            return {
                status: 'needs_sign_in' as const,
                message: access.refusal.message,
                connectUrl: connectUrl?.href ?? null,
                settingsUrl: null,
                expiresAt: null,
            };
        }
        if (access.requirementSource === null) {
            return {
                status: 'not_required' as const,
                message: 'Agent sign-in is not required for this project.',
                connectUrl: null,
                settingsUrl: null,
                expiresAt: null,
            };
        }
        return {
            status: 'unavailable' as const,
            message:
                access.refusal?.message ??
                'Agent sign-in is not available for this project.',
            connectUrl: null,
            settingsUrl: access.refusal
                ? this.withAbsoluteRefusalSettingsUrl(
                      access.refusal,
                      projectUuid,
                  ).settingsUrl
                : null,
            expiresAt: null,
        };
    }

    setupHandlers(
        { req, featureAvailability: options }: McpServerToolOptions = {
            req: {
                pinnedProjectUuid: undefined,
                pinnedAgent: null,
                user: undefined,
                account: undefined,
            },
            featureAvailability: {
                mcpContentWritesEnabled: true,
                scheduledDeliveryEnabled: true,
                queryPath: DEFAULT_QUERY_PATH,
                documentsEnabled: false,
                agentIdentityEnabled: false,
                dataAppBuildsEnabled: false,
                chartTypeBuildsEnabled: false,
                customChartTypesEnabled: false,
            },
        },
    ): void {
        const queryTools = getMcpQueryTools(options.queryPath);
        if (options.agentIdentityEnabled) {
            this.registerTrackedTool(
                mcpConnectAgentTool.name,
                {
                    title: mcpConnectAgentTool.title,
                    description: mcpConnectAgentTool.description,
                    inputSchema: mcpConnectAgentTool.inputSchema.shape,
                    outputSchema: mcpConnectAgentTool.outputSchema.shape,
                    annotations: mcpConnectAgentTool.annotations,
                },
                async (args, extra) => {
                    const status = await this.getAgentConnectionStatus(
                        getMcpContext(extra),
                        args.projectUuid,
                    );
                    return mcpConnectAgentTool.result.structured(
                        `${status.status}: ${status.message}${status.connectUrl ? ` ${status.connectUrl}` : ''}${status.settingsUrl ? ` ${status.settingsUrl}` : ''}`,
                        status,
                    );
                },
            );
            this.mcpServer.registerResource(
                'agent-status',
                new ResourceTemplate(
                    'lightdash://projects/{projectUuid}/agent-status',
                    { list: undefined },
                ),
                { mimeType: 'application/json' },
                async (uri, variables, extra) => {
                    const requestedProjectUuid = z
                        .string()
                        .parse(variables.projectUuid);
                    const status = await this.getAgentConnectionStatus(
                        getMcpContext(extra),
                        requestedProjectUuid,
                        true,
                    );
                    return {
                        contents: [
                            {
                                uri: uri.href,
                                mimeType: 'application/json',
                                text: JSON.stringify(status),
                            },
                        ],
                    };
                },
            );
        }
        this.registerTrackedTool(
            mcpGetLightdashVersionTool.name,
            {
                title: mcpGetLightdashVersionTool.title,
                description: mcpGetLightdashVersionTool.description,
                inputSchema: mcpGetLightdashVersionTool.inputSchema.shape,
                annotations: mcpGetLightdashVersionTool.annotations,
            },
            async (_args, extra) => {
                const ctx = getMcpContext(extra);

                return {
                    content: [
                        {
                            type: 'text',
                            text: this.getLightdashVersion(ctx),
                        },
                    ],
                };
            },
        );

        this.registerTrackedTool(
            mcpGenerateHashesTool.name,
            {
                title: mcpGenerateHashesTool.title,
                description: mcpGenerateHashesTool.description,
                inputSchema: mcpGenerateHashesTool.inputSchema.shape,
                outputSchema: mcpGenerateHashesTool.outputSchema.shape,
                annotations: mcpGenerateHashesTool.annotations,
            },
            ({ inputs }) => {
                const structuredContent = {
                    hashes: inputs.map(hashStringToBase36),
                };
                return mcpGenerateHashesTool.result.structured(
                    JSON.stringify(structuredContent),
                    structuredContent,
                );
            },
        );

        if (queryTools.discovery) {
            this.registerTrackedTool(
                mcpListExploresTool.name,
                {
                    title: mcpListExploresTool.title,
                    description: mcpListExploresTool.description,
                    inputSchema: mcpListExploresTool.inputSchema.shape,
                    annotations: mcpListExploresTool.annotations,
                },
                async (args, extra) => {
                    try {
                        const ctx = getMcpContext(extra);

                        const projectUuid = await this.resolveToolProjectUuid(
                            ctx,
                            args.projectUuid,
                        );
                        await this.assertCanExploreProject(ctx, projectUuid);

                        const toolsRuntime = await this.getToolsRuntime(
                            ctx,
                            projectUuid,
                            args.agentUuid,
                        );

                        const listExploresTool = getMcpListExplores({
                            listExplores: toolsRuntime.listExplores,
                        });

                        const result = await listExploresTool.execute!(
                            {},
                            {
                                toolCallId: '',
                                context: {},
                                messages: [],
                            },
                        );

                        return await this.buildScopedResponse(
                            ctx,
                            await McpService.streamToolResult(result),
                            undefined,
                            projectUuid,
                            args.agentUuid,
                        );
                    } catch (error) {
                        this.logger.error(
                            '[McpService] Error in LIST_EXPLORES tool',
                            error,
                        );
                        throw error;
                    }
                },
            );

            this.registerTrackedTool(
                mcpGrepFieldsTool.name,
                {
                    title: mcpGrepFieldsTool.title,
                    description: mcpGrepFieldsTool.description,
                    inputSchema: mcpGrepFieldsTool.inputSchema.shape,
                    outputSchema: mcpGrepFieldsTool.outputSchema.shape,
                    annotations: mcpGrepFieldsTool.annotations,
                },
                async (args, extra) => {
                    const ctx = getMcpContext(extra);
                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        args.projectUuid,
                    );
                    await this.assertCanExploreProject(ctx, projectUuid);

                    try {
                        const toolsRuntime = await this.getToolsRuntime(
                            ctx,
                            projectUuid,
                            args.agentUuid,
                        );
                        const [availableExplores, verifiedFieldUsage] =
                            await Promise.all([
                                toolsRuntime.listExplores(),
                                toolsRuntime
                                    .getVerifiedFieldUsage()
                                    .catch(() => new Map<string, number>()),
                            ]);
                        const result = await executeGrepFields(args, {
                            availableExplores,
                            verifiedFieldUsage,
                            findExplores: async (findExploresArgs) =>
                                unwrapMcpRuntimeResult(
                                    await toolsRuntime.findExplores(
                                        findExploresArgs,
                                    ),
                                ),
                        });
                        const { structuredContent } = result;

                        return await this.buildScopedResponse(
                            ctx,
                            formatToolJsonOutput(structuredContent),
                            structuredContent,
                            projectUuid,
                            args.agentUuid,
                        );
                    } catch (error) {
                        if (error instanceof AiAccessRefusedError) throw error;
                        return mcpGrepFieldsTool.result.error(
                            `Error grepping fields: ${getErrorMessage(error)}`,
                        );
                    }
                },
            );

            this.registerTrackedTool(
                mcpGetMetadataTool.name,
                {
                    title: mcpGetMetadataTool.title,
                    description: mcpGetMetadataTool.description,
                    inputSchema: mcpGetMetadataTool.inputSchema.shape,
                    outputSchema: mcpGetMetadataTool.outputSchema.shape,
                    annotations: mcpGetMetadataTool.annotations,
                },
                async (args, extra) => {
                    const ctx = getMcpContext(extra);
                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        args.projectUuid,
                    );
                    await this.assertCanExploreProject(ctx, projectUuid);

                    try {
                        const toolsRuntime = await this.getToolsRuntime(
                            ctx,
                            projectUuid,
                            args.agentUuid,
                        );
                        const [
                            availableExplores,
                            projectParameterDefinitions,
                            queryTimezone,
                        ] = await Promise.all([
                            toolsRuntime.listExplores(),
                            toolsRuntime.getProjectParameterDefinitions(),
                            toolsRuntime.getQueryTimezone(),
                        ]);
                        const result = executeGetMetadata(args, {
                            availableExplores,
                            projectParameterDefinitions,
                            queryTimezone,
                        });

                        return await this.buildScopedResponse(
                            ctx,
                            formatToolJsonOutput(result.structuredContent),
                            result.structuredContent,
                            projectUuid,
                            args.agentUuid,
                        );
                    } catch (error) {
                        if (error instanceof AiAccessRefusedError) throw error;
                        return mcpGetMetadataTool.result.error(
                            `Error getting metadata: ${getErrorMessage(error)}`,
                        );
                    }
                },
            );
        }

        this.registerTrackedTool(
            mcpFindContentTool.name,
            {
                title: mcpFindContentTool.title,
                description: mcpFindContentTool.description,
                inputSchema: mcpFindContentTool.inputSchema.shape,
                annotations: mcpFindContentTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);

                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );
                const argsWithProject = { ...args, projectUuid };

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const findContentTool = getFindContent({
                    findContent: toolsRuntime.findContent,
                    siteUrl: this.lightdashConfig.siteUrl,
                    toolDescriptionMaxChars:
                        this.lightdashConfig.ai.copilot.toolDescriptionMaxChars,
                    dashboardDetailsToolName: 'readContent',
                    trackCoverage: () => {},
                });
                const result = await findContentTool.execute!(argsWithProject, {
                    toolCallId: '',
                    context: {},
                    messages: [],
                });

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );

        this.registerTrackedTool(
            mcpListContentTool.name,
            {
                title: mcpListContentTool.title,
                description: mcpListContentTool.description,
                inputSchema: mcpListContentTool.inputSchema.shape,
                annotations: mcpListContentTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);

                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );
                const argsWithProject = { ...args, projectUuid };

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const listContentTool = getListContent({
                    listContent: toolsRuntime.listContent,
                    siteUrl: this.lightdashConfig.siteUrl,
                });
                const result = await listContentTool.execute!(argsWithProject, {
                    toolCallId: '',
                    context: {},
                    messages: [],
                });

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );

        const readTool = options.documentsEnabled
            ? mcpReadContentTool
            : withProjectScopeInput(readContentToolDefinition.for('mcp'));
        this.registerTrackedTool(
            mcpReadContentTool.name,
            {
                title: mcpReadContentTool.title,
                description: readTool.description,
                inputSchema: readTool.inputSchema
                    .shape as typeof mcpReadContentTool.inputSchema.shape,
                annotations: mcpReadContentTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );
                const argsWithProject = { ...args, projectUuid };

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const readContentTool = getReadContent({
                    readContent: toolsRuntime.readContent,
                    siteUrl: this.lightdashConfig.siteUrl,
                });
                if (args.type === 'document') {
                    const document = await toolsRuntime.readDocumentContent(
                        args.slug,
                        args.chartId ?? null,
                    );
                    return this.buildScopedResponse(
                        ctx,
                        this.documentToolText(document),
                        document,
                        projectUuid,
                        args.agentUuid,
                    );
                }
                const result = await readContentTool.execute!(
                    { ...argsWithProject, type: args.type, slug: args.slug },
                    {
                        toolCallId: '',
                        context: {},
                        messages: [],
                    },
                );

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );

        this.registerTrackedTool(
            mcpResolveUrlTool.name,
            {
                title: mcpResolveUrlTool.title,
                description: mcpResolveUrlTool.description,
                inputSchema: mcpResolveUrlTool.inputSchema.shape,
                annotations: mcpResolveUrlTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                const toolsRuntime = await this.getToolsRuntime(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );

                const resolved = await toolsRuntime.resolveUrl(args);
                if (resolved.isShareLink) {
                    const destination = new URL(
                        resolved.url,
                        this.lightdashConfig.siteUrl,
                    );
                    const destinationProject =
                        destination.pathname.match(/\/projects\/([^/]+)/)?.[1];
                    if (destinationProject) {
                        await this.assertMcpProjectAllowed(
                            McpService.getAccount(ctx).user,
                            decodeURIComponent(destinationProject),
                        );
                    }
                }
                const resolveUrlTool = getResolveUrl({
                    resolveUrl: async () => resolved,
                });
                const result = await resolveUrlTool.execute!(args, {
                    toolCallId: '',
                    context: {},
                    messages: [],
                });

                return this.buildScopedResponse(
                    ctx,
                    await McpService.streamToolResult(result),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );

        // Content writes (create/edit) are gated by an org-level setting so
        // admins can prevent MCP clients from modifying managed content.
        if (options.mcpContentWritesEnabled) {
            this.registerContentWriteTools(options.documentsEnabled);
        }

        if (options.scheduledDeliveryEnabled) {
            this.registerCreateScheduledDeliveryTool();
        }

        this.registerTrackedTool(
            mcpGetContextTool.name,
            {
                title: mcpGetContextTool.title,
                description: mcpGetContextTool.description,
                inputSchema: mcpGetContextTool.inputSchema.shape,
                outputSchema: mcpGetContextTool.outputSchema.shape,
                annotations: mcpGetContextTool.annotations,
            },
            async (_args, extra) => {
                const ctx = getMcpContext(extra);
                const [availableProjects, metadata, activeProjectUuid] =
                    await Promise.all([
                        this.getAvailableProjects(ctx),
                        this.getActiveContextMetadata(ctx),
                        this.getProjectUuidFromContext(ctx),
                    ]);
                const activeProject = activeProjectUuid
                    ? availableProjects.find(
                          (project) =>
                              project.projectUuid === activeProjectUuid,
                      )
                    : undefined;
                const activeAgentUuid =
                    ctx.authInfo?.extra.headerAgentUuid ??
                    (metadata.projectUuid === activeProjectUuid
                        ? metadata.agentUuid
                        : null);
                const activeAgent = activeProject?.availableAgents.find(
                    (agent) => agent.agentUuid === activeAgentUuid,
                );
                const activeProjectTimezone = activeProject
                    ? await this.projectService.getAiFilterTimezone(
                          McpService.getAccount(ctx).user,
                          activeProject.projectUuid,
                      )
                    : null;
                const structuredContent = {
                    activeProject: activeProject
                        ? {
                              projectUuid: activeProject.projectUuid,
                              projectName: activeProject.name,
                              type: activeProject.type,
                              isPinned: Boolean(
                                  ctx.authInfo?.extra.headerProjectUuid,
                              ),
                              selectedTags:
                                  metadata.projectUuid === activeProjectUuid
                                      ? metadata.tags
                                      : null,
                              timezone: activeProjectTimezone,
                          }
                        : null,
                    activeAgent:
                        activeProject && activeAgent
                            ? {
                                  projectUuid: activeProject.projectUuid,
                                  agentUuid: activeAgent.agentUuid,
                                  agentName: activeAgent.name,
                              }
                            : null,
                    availableProjects,
                };

                return mcpGetContextTool.result.structured(
                    JSON.stringify(structuredContent, null, 2),
                    structuredContent,
                );
            },
        );

        // When the project is pinned via header, hide project listing so
        // clients are not steered towards another project.
        if (req.pinnedProjectUuid === undefined) {
            this.registerTrackedTool(
                mcpListProjectsTool.name,
                {
                    title: mcpListProjectsTool.title,
                    description: mcpListProjectsTool.description,
                    inputSchema: mcpListProjectsTool.inputSchema.shape,
                    annotations: mcpListProjectsTool.annotations,
                },
                async (
                    _args,
                    extra: RequestHandlerExtra<
                        ServerRequest,
                        ServerNotification
                    >,
                ) => {
                    const ctx = getMcpContext(extra);
                    const projectList = await this.getAccessibleProjects(ctx);

                    return {
                        content: [
                            {
                                type: 'text',
                                text: JSON.stringify(projectList, null, 2),
                            },
                        ],
                    };
                },
            );
        }

        this.registerTrackedTool(
            mcpListAgentsTool.name,
            {
                title: mcpListAgentsTool.title,
                description: mcpListAgentsTool.description,
                inputSchema: mcpListAgentsTool.inputSchema.shape,
                annotations: mcpListAgentsTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);

                const { user } = McpService.getAccount(ctx);

                await this.checkMcpAgentsEnabled(user);

                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                const agents = await this.aiAgentService.listAgents(
                    user,
                    projectUuid,
                );

                const agentList = agents
                    .filter(
                        (agent) =>
                            !ctx.authInfo?.extra.headerAgentUuid ||
                            agent.uuid === ctx.authInfo.extra.headerAgentUuid,
                    )
                    .map((agent) => ({
                        uuid: agent.uuid,
                        name: agent.name,
                        description: agent.description,
                        tags: agent.tags,
                        projectUuid: agent.projectUuid,
                    }));

                return {
                    content: [
                        {
                            type: 'text',
                            text: JSON.stringify(agentList, null, 2),
                        },
                    ],
                };
            },
        );

        this.registerTrackedTool(
            mcpRouteAgentTool.name,
            {
                title: mcpRouteAgentTool.title,
                description: mcpRouteAgentTool.description,
                inputSchema: mcpRouteAgentTool.inputSchema.shape,
                annotations: mcpRouteAgentTool.annotations,
                outputSchema: mcpRouteAgentTool.outputSchema.shape,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);
                const { user, organizationUuid, account } =
                    McpService.getAccount(ctx);

                await this.checkMcpAgentsEnabled(user);

                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                const pinnedAgentUuid = ctx.authInfo?.extra.headerAgentUuid;
                if (pinnedAgentUuid) {
                    const agent = await this.aiAgentService.getAgent(
                        user,
                        pinnedAgentUuid,
                        projectUuid,
                        { includeSummaryContext: true },
                    );
                    const structuredContent = {
                        ...McpService.buildAgentContextResponse(agent),
                        confidence: 'high',
                        reasoning:
                            'This MCP connection is pinned to this agent.',
                        candidates: [
                            {
                                agentUuid: agent.uuid,
                                name: agent.name,
                                description: agent.description,
                            },
                        ],
                    } satisfies z.infer<typeof mcpRouteAgentTool.outputSchema>;
                    return mcpRouteAgentTool.result.structured(
                        JSON.stringify(structuredContent, null, 2),
                        structuredContent,
                    );
                }

                let selection;
                try {
                    selection = await this.aiRouterService.routePromptToAgent(
                        account,
                        {
                            prompt: args.prompt,
                            projectUuid,
                            mode: 'mcp',
                        },
                    );
                } catch (error) {
                    if (error instanceof NotFoundError) {
                        throw new ParameterError(
                            'AI router is not enabled for this organization. Pick an agent from list_agents and pass its agentUuid explicitly, or ask an admin to enable the AI router.',
                        );
                    }
                    throw error;
                }

                const project = await this.projectService.getProject(
                    projectUuid,
                    account,
                );

                await this.setActiveAgentContext(user, organizationUuid, {
                    projectUuid: selection.suggestedAgent.projectUuid,
                    projectName: project.name,
                    agentUuid: selection.suggestedAgent.uuid,
                    agentName: selection.suggestedAgent.name,
                });

                const structuredContent = {
                    ...McpService.buildAgentContextResponse(
                        selection.suggestedAgent,
                    ),
                    confidence: selection.confidence,
                    reasoning: selection.reasoning,
                    candidates: selection.candidates.map((candidate) => ({
                        agentUuid: candidate.uuid,
                        name: candidate.name,
                        description: candidate.description ?? null,
                    })),
                };

                return {
                    content: [
                        {
                            type: 'text',
                            text: JSON.stringify(structuredContent, null, 2),
                        },
                    ],
                    structuredContent,
                };
            },
        );

        // Register chart app resource for the MCP App UI
        const chartResourceUri = 'ui://render-chart/chart.html';
        registerAppResource(
            this.mcpServer,
            chartResourceUri,
            chartResourceUri,
            { mimeType: RESOURCE_MIME_TYPE },
            async () => {
                const htmlPath = path.join(
                    __dirname,
                    'mcp-chart-app',
                    'dist',
                    'chart-app.html',
                );
                const html = await fs.readFile(htmlPath, 'utf-8');
                const previewDomains = [
                    getMcpPreviewOrigin(this.lightdashConfig),
                ];
                return {
                    contents: [
                        {
                            uri: chartResourceUri,
                            mimeType: RESOURCE_MIME_TYPE,
                            text: html,
                            _meta: {
                                ui: {
                                    prefersBorder: false,
                                    csp: {
                                        connectDomains: previewDomains,
                                        resourceDomains: previewDomains,
                                        baseUriDomains: previewDomains,
                                        // Custom chart types run in a blob: frame; hosts that build
                                        // frame-src from this list block it otherwise.
                                        frameDomains: [
                                            ...previewDomains,
                                            'blob:',
                                        ],
                                    },
                                },
                            },
                        },
                    ],
                };
            },
        );

        if (queryTools.runMetricQuery) {
            const runMetricQueryTool = queryTools.filterExpressionsEnabled
                ? mcpRunMetricQueryFilterExpressionTool
                : mcpRunMetricQueryTool;
            this.registerTrackedTool(
                runMetricQueryTool.name,
                {
                    title: runMetricQueryTool.title,
                    // The filter-expression description sits at the client text cap.
                    description:
                        options.agentIdentityEnabled &&
                        !queryTools.filterExpressionsEnabled
                            ? runMetricQueryTool.description +
                              MCP_AGENT_CONNECT_GUIDANCE
                            : runMetricQueryTool.description,
                    inputSchema: runMetricQueryTool.inputSchema.shape,
                    outputSchema: runMetricQueryTool.outputSchema,
                    annotations: runMetricQueryTool.annotations,
                },
                async (
                    args: McpRunMetricQueryArgs,
                    extra: RequestHandlerExtra<
                        ServerRequest,
                        ServerNotification
                    >,
                ) => {
                    const ctx = getMcpContext(extra);

                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        args.projectUuid,
                    );
                    const argsWithProject = { ...args, projectUuid };

                    try {
                        const deadlineMs =
                            Date.now() + McpService.getMcpQueryWaitMs(extra);
                        const { account, user } = McpService.getAccount(ctx);
                        const filterTimezone =
                            await this.projectService.getAiFilterTimezone(
                                user,
                                projectUuid,
                            );
                        let queryTool: ToolRunQueryArgsTransformed;
                        if (queryTools.filterExpressionsEnabled) {
                            const expressionToolArgs =
                                toolRunQueryExpressionArgsSchemaV2Mcp.parse(
                                    argsWithProject,
                                );
                            const toolsRuntime = await this.getToolsRuntime(
                                ctx,
                                projectUuid,
                                args.agentUuid,
                            );
                            // Model Context Protocol (MCP) does not advertise
                            // mergeConfig; resolution consumes one normalized
                            // current shape after the boundary parse.
                            const resolution =
                                await resolveFilterExpressionArgs({
                                    toolArgs: {
                                        ...expressionToolArgs,
                                        mergeConfig: null,
                                    },
                                    getExplore: async (exploreName) =>
                                        unwrapMcpRuntimeResult(
                                            await toolsRuntime.getExplore({
                                                table: exploreName,
                                            }),
                                        ),
                                    timezone: filterTimezone,
                                });
                            if (!resolution.success) {
                                return runMetricQueryTool.result.error(
                                    formatFilterExpressionError(
                                        resolution.error,
                                    ),
                                );
                            }
                            queryTool = resolution.data.transformed;
                        } else {
                            const structuredArgs =
                                toolRunQueryArgsSchemaPersisted.parse(
                                    argsWithProject,
                                );
                            const toolsRuntime = await this.getToolsRuntime(
                                ctx,
                                projectUuid,
                                args.agentUuid,
                            );
                            const explore = unwrapMcpRuntimeResult(
                                await toolsRuntime.getExplore({
                                    table: structuredArgs.queryConfig
                                        .exploreName,
                                }),
                            );
                            queryTool = toolRunQueryArgsSchemaTransformed.parse(
                                {
                                    ...structuredArgs,
                                    queryConfig: anchorStructuredFilterDates(
                                        structuredArgs.queryConfig,
                                        explore,
                                        filterTimezone,
                                    ),
                                },
                            );
                        }
                        const {
                            query,
                            userAttributeOverrides,
                            getAppliedParametersNote,
                        } = await this.buildMcpMetricQuery({
                            ctx,
                            projectUuid,
                            agentUuid: args.agentUuid,
                            queryTool,
                        });

                        const { queryUuid, usedParametersValues } =
                            await this.asyncQueryService.executeAsyncMetricQuery(
                                {
                                    account,
                                    projectUuid,
                                    metricQuery: query,
                                    context:
                                        QueryExecutionContext.MCP_RUN_METRIC_QUERY,
                                    userAttributeOverrides,
                                    parameters:
                                        queryTool.queryConfig.parameters ??
                                        undefined,
                                },
                            );

                        const queryHistory =
                            await this.asyncQueryService.pollQueryHistoryUntilDeadline(
                                {
                                    account,
                                    projectUuid,
                                    queryUuid,
                                    deadlineMs,
                                    pollIntervalMs: MCP_QUERY_POLL_INTERVAL_MS,
                                    signal: extra.signal,
                                },
                            );

                        if (
                            McpService.isQueryRunningStatus(queryHistory.status)
                        ) {
                            return McpService.getRunningQueryResponse(
                                queryUuid,
                            );
                        }

                        if (queryHistory.status !== QueryHistoryStatus.READY) {
                            throw new UnexpectedServerError(
                                queryHistory.error ??
                                    `Metric query finished with status ${queryHistory.status}`,
                            );
                        }

                        const results =
                            await this.asyncQueryService.getRawAsyncQueryResults(
                                {
                                    account,
                                    reader: buildResultReader(
                                        account,
                                        QueryExecutionContext.MCP_RUN_SQL,
                                        QuerySurface.MCP,
                                    ),
                                    projectUuid,
                                    queryUuid,
                                    aiAccessOnly: true,
                                },
                            );
                        const exploreUrl = await this.buildMetricExploreUrl({
                            ctx,
                            projectUuid,
                            metricQuery: query,
                            fieldsMap: results.fields,
                            columnOrder: results.rows[0]
                                ? Object.keys(results.rows[0])
                                : Object.keys(results.fields),
                            queryTool,
                            customChart: null,
                        });

                        return McpService.buildMetricQueryPollResult({
                            queryUuid,
                            rows: results.rows,
                            fields: results.fields,
                            exploreUrl,
                            appliedParametersNote:
                                getAppliedParametersNote(usedParametersValues),
                            liveResultNotices: queryHistory.liveResultNotices,
                        });
                    } catch (e) {
                        const errorMessage =
                            e instanceof Error ? e.message : String(e);
                        this.logger.error(
                            `[McpService] Error in run_metric_query tool: ${errorMessage}`,
                        );
                        return this.buildToolError(
                            e,
                            'Error running metric query',
                            projectUuid,
                        );
                    }
                },
            );
        }

        // render_chart follows the run_metric_query gate; the composer path also draws query nodes.
        if (queryTools.runMetricQuery) {
            this.registerGetCustomChartTypeFrameTool();
            const renderChartTool = queryTools.query
                ? mcpRenderChartComposerTool
                : mcpRenderChartTool;
            registerAppTool(
                this.mcpServer,
                renderChartTool.name,
                {
                    title: renderChartTool.title,
                    description: renderChartTool.description,
                    inputSchema: renderChartTool.inputSchema.shape,
                    outputSchema: renderChartTool.outputSchema,
                    annotations: renderChartTool.annotations,
                    _meta: { ui: { resourceUri: chartResourceUri } },
                },
                this.wrapToolCallback(
                    renderChartTool.name,
                    async (args, extra) => {
                        const ctx = getMcpContext(extra);

                        const projectUuid = await this.resolveToolProjectUuid(
                            ctx,
                            args.projectUuid,
                        );
                        const argsWithProject = { ...args, projectUuid };

                        try {
                            const deadlineMs =
                                Date.now() +
                                McpService.getMcpQueryWaitMs(extra);
                            const { user, account } =
                                McpService.getAccount(ctx);
                            const target = McpService.parseRenderChartTarget(
                                argsWithProject,
                                queryTools.query,
                            );
                            if (target.source === 'node') {
                                return await this.renderComposerNodeChart({
                                    ctx,
                                    projectUuid,
                                    agentUuid: args.agentUuid,
                                    target,
                                    deadlineMs,
                                });
                            }
                            const renderTool = target.args;

                            const queryHistory =
                                await this.asyncQueryService.getAsyncQueryHistory(
                                    {
                                        account,
                                        reader: buildResultReader(
                                            account,
                                            QueryExecutionContext.MCP_RUN_SQL,
                                            QuerySurface.MCP,
                                        ),
                                        projectUuid,
                                        queryUuid: renderTool.queryUuid,
                                    },
                                );

                            if (
                                queryHistory.context !==
                                QueryExecutionContext.MCP_RUN_METRIC_QUERY
                            ) {
                                throw new ParameterError(
                                    'render_chart currently supports queries started by run_metric_query',
                                );
                            }

                            if (
                                queryHistory.status !== QueryHistoryStatus.READY
                            ) {
                                throw new UnexpectedServerError(
                                    queryHistory.error ??
                                        `Query is not ready to render; current status is ${queryHistory.status}`,
                                );
                            }

                            await this.assertMetricQueryInEffectiveScope({
                                ctx,
                                user,
                                projectUuid,
                                agentUuid: args.agentUuid,
                                metricQuery: queryHistory.metricQuery,
                            });

                            const queryTool =
                                McpService.buildRenderChartQueryTool({
                                    renderTool,
                                    metricQuery: queryHistory.metricQuery,
                                });

                            if (
                                isCustomChartTypeSlugChartConfig(
                                    renderTool.chartConfig,
                                )
                            ) {
                                return await this.buildCustomChartTypeRenderResponse(
                                    {
                                        ctx,
                                        projectUuid,
                                        agentUuid: args.agentUuid,
                                        renderTool,
                                        chartConfig: renderTool.chartConfig,
                                        queryTool,
                                        sourceQueryHistory: queryHistory,
                                        deadlineMs,
                                        signal: extra.signal,
                                    },
                                );
                            }

                            const results =
                                await this.asyncQueryService.getRawAsyncQueryResults(
                                    {
                                        account,
                                        reader: buildResultReader(
                                            account,
                                            QueryExecutionContext.MCP_RUN_SQL,
                                            QuerySurface.MCP,
                                        ),
                                        projectUuid,
                                        queryUuid: renderTool.queryUuid,
                                        aiAccessOnly: true,
                                    },
                                );

                            const groupBy =
                                renderTool.chartConfig?.groupBy ?? [];
                            const isGroupedChart =
                                results.rows.length > 0 &&
                                groupBy.length > 0 &&
                                MCP_PIVOTED_CHART_TYPES.includes(
                                    renderTool.chartConfig?.defaultVizType ??
                                        'table',
                                );
                            const pivotConfiguration = isGroupedChart
                                ? derivePivotConfigurationFromChart(
                                      {
                                          chartConfig: getRunQueryChartConfig({
                                              queryTool,
                                              metricQuery:
                                                  queryHistory.metricQuery,
                                              fieldsMap: results.fields,
                                          }),
                                          pivotConfig: { columns: groupBy },
                                      },
                                      queryHistory.metricQuery,
                                      results.fields,
                                  )
                                : undefined;
                            if (isGroupedChart && !pivotConfiguration) {
                                throw new ParameterError(
                                    `chartConfig.groupBy ${groupBy.join(', ')} cannot group this chart. Group by query dimensions other than xAxisDimension, plot at least one metric, or remove groupBy.`,
                                );
                            }
                            const pivotResult = pivotConfiguration
                                ? await this.getPivotedChartResults({
                                      ctx,
                                      projectUuid,
                                      sourceQueryHistory: queryHistory,
                                      pivotConfiguration,
                                      deadlineMs,
                                      signal: extra.signal,
                                      noSeriesMessage:
                                          'The grouped query returned no series to draw. Call render_chart without chartConfig.groupBy, or with defaultVizType table.',
                                  })
                                : null;
                            if (pivotResult?.status === 'running') {
                                return McpService.getRenderChartRunningResponse(
                                    renderTool.queryUuid,
                                );
                            }

                            const pivot = pivotResult?.pivot ?? null;
                            return await this.buildRenderChartResponse({
                                ctx,
                                queryUuid: renderTool.queryUuid,
                                projectUuid,
                                agentUuid: args.agentUuid,
                                queryTool,
                                rows: results.rows,
                                fields: results.fields,
                                // Builders only pivot grouped charts, so ungrouped ones get an empty pivot
                                getPivotedResults: getWarehousePivotedResults(
                                    pivot
                                        ? {
                                              ...pivot,
                                              valuesColumns:
                                                  pivot.pivotDetails
                                                      .valuesColumns,
                                          }
                                        : {
                                              rows: [],
                                              fieldsMap: results.fields,
                                              valuesColumns: [],
                                              parameters: null,
                                              timezone: null,
                                          },
                                ),
                                exploreUrl: await this.buildMetricExploreUrl({
                                    ctx,
                                    projectUuid,
                                    metricQuery: queryHistory.metricQuery,
                                    fieldsMap: results.fields,
                                    columnOrder: results.rows[0]
                                        ? Object.keys(results.rows[0])
                                        : Object.keys(results.fields),
                                    queryTool,
                                    customChart: null,
                                }),
                            });
                        } catch (e) {
                            const errorMessage =
                                e instanceof Error ? e.message : String(e);
                            this.logger.error(
                                `[McpService] Error in render_chart tool: ${errorMessage}`,
                            );
                            return this.buildToolError(
                                e,
                                'Error rendering chart',
                                projectUuid,
                            );
                        }
                    },
                ),
            );
        }

        if (queryTools.discovery) {
            const searchFieldValuesToolView =
                queryTools.filterExpressionsEnabled
                    ? mcpSearchFieldValuesFilterExpressionTool
                    : mcpSearchFieldValuesTool;
            this.registerTrackedTool(
                searchFieldValuesToolView.name,
                {
                    title: searchFieldValuesToolView.title,
                    description: searchFieldValuesToolView.description,
                    inputSchema: searchFieldValuesToolView.inputSchema.shape,
                    annotations: searchFieldValuesToolView.annotations,
                },
                async (
                    args: McpSearchFieldValuesArgs,
                    extra: RequestHandlerExtra<
                        ServerRequest,
                        ServerNotification
                    >,
                ) => {
                    const ctx = getMcpContext(extra);
                    const {
                        projectUuid: requestedProjectUuid,
                        agentUuid,
                        ...searchFieldValuesArgs
                    } = args;
                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        requestedProjectUuid,
                    );
                    await this.assertCanExploreProject(ctx, projectUuid);

                    const toolsRuntime = await this.getToolsRuntime(
                        ctx,
                        projectUuid,
                        agentUuid,
                    );

                    const searchFieldValuesTool = getSearchFieldValues({
                        searchFieldValues: toolsRuntime.searchFieldValues,
                        getExplore: async ({ table }) =>
                            unwrapMcpRuntimeResult(
                                await toolsRuntime.getExplore({ table }),
                            ),
                        enableFilterExpressions:
                            queryTools.filterExpressionsEnabled,
                        filterTimezone: queryTools.filterExpressionsEnabled
                            ? await this.projectService.getAiFilterTimezone(
                                  McpService.getAccount(ctx).user,
                                  projectUuid,
                              )
                            : null,
                    });
                    const result = await searchFieldValuesTool.execute!(
                        searchFieldValuesArgs,
                        {
                            toolCallId: '',
                            context: {},
                            messages: [],
                        },
                    );

                    if (
                        'structuredContent' in result &&
                        'refusal' in result.structuredContent &&
                        isAiAccessRefusal(result.structuredContent.refusal)
                    ) {
                        const { refusal } = result.structuredContent;
                        return this.buildToolError(
                            new AiAccessRefusedError(refusal.reason, refusal),
                            'Error searching field values',
                            projectUuid,
                        );
                    }

                    return this.buildScopedResponse(
                        ctx,
                        await McpService.streamToolResult(result),
                        undefined,
                        projectUuid,
                        agentUuid,
                    );
                },
            );
        }

        // run_sql is only registered (and thus only listed/invocable) when the
        // caller has manage:SqlRunner. executeAsyncSqlQuery still enforces the
        // permission per-project at invocation time; gating registration keeps
        // the tool out of tools/list for users who can never run SQL, so the
        // LLM doesn't loop on a tool it isn't allowed to call.
        if (queryTools.runSql) {
            // TODO: move config-dependent tool contracts into defineTool so
            // description and inputSchema can be resolved from one runtime-aware
            // definition instead of being rebuilt here.
            const runSqlArgsSchema = createToolRunSqlArgsSchema({
                maxLimit: this.lightdashConfig.mcp.runSqlMaxLimit,
            }).extend({ projectUuid: projectUuidInput });
            this.registerTrackedTool(
                mcpRunSqlTool.name,
                {
                    title: mcpRunSqlTool.title,
                    description:
                        buildRunSqlDescription(
                            getRunSqlDefaultLimit(
                                this.lightdashConfig.mcp.runSqlMaxLimit,
                            ),
                            this.lightdashConfig.mcp.runSqlMaxLimit,
                        ) +
                        (options.agentIdentityEnabled
                            ? MCP_AGENT_CONNECT_GUIDANCE
                            : ''),
                    inputSchema:
                        createMcpCompatibleInputShape(runSqlArgsSchema),
                    outputSchema: mcpRunSqlTool.outputSchema,
                    annotations: mcpRunSqlTool.annotations,
                },
                async (args, extra) => {
                    const ctx = getMcpContext(extra);

                    const { account } = McpService.getAccount(ctx);
                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        args.projectUuid,
                    );

                    try {
                        const deadlineMs =
                            Date.now() + McpService.getMcpQueryWaitMs(extra);
                        const { queryUuid, usedParametersValues } =
                            await this.asyncQueryService.executeAsyncSqlQuery({
                                account,
                                projectUuid,
                                sql: args.sql,
                                limit: args.limit ?? 500,
                                context: QueryExecutionContext.MCP_RUN_SQL,
                            });

                        const queryHistory =
                            await this.asyncQueryService.pollQueryHistoryUntilDeadline(
                                {
                                    account,
                                    projectUuid,
                                    queryUuid,
                                    deadlineMs,
                                    pollIntervalMs: MCP_QUERY_POLL_INTERVAL_MS,
                                    signal: extra.signal,
                                },
                            );

                        if (
                            McpService.isQueryRunningStatus(queryHistory.status)
                        ) {
                            return McpService.getRunningQueryResponse(
                                queryUuid,
                            );
                        }

                        if (queryHistory.status !== QueryHistoryStatus.READY) {
                            throw new UnexpectedServerError(
                                queryHistory.error ??
                                    `SQL query finished with status ${queryHistory.status}`,
                            );
                        }

                        const sqlRunnerUrl = await this.buildSqlRunnerUrl({
                            ctx,
                            projectUuid,
                            sql: args.sql,
                            limit: args.limit ?? 500,
                        });

                        const response = await this.buildSqlQueryResultResponse(
                            {
                                ctx,
                                queryUuid,
                                projectUuid,
                                pageSize: args.limit ?? 500,
                                includeStatus: false,
                                sqlRunnerUrl,
                            },
                        );
                        const appliedParametersNote =
                            await this.getSqlDataDefaultsNote(
                                ctx,
                                projectUuid,
                                usedParametersValues,
                            );
                        return McpService.withNoteAfterRows(
                            response,
                            appliedParametersNote,
                        );
                    } catch (e) {
                        const errorMessage =
                            e instanceof Error ? e.message : String(e);
                        this.logger.error(
                            `[McpService] Error in run_sql tool: ${errorMessage}`,
                        );
                        return this.buildToolError(
                            e,
                            'Error running SQL query',
                            projectUuid,
                        );
                    }
                },
            );
        }

        if (queryTools.query) {
            const queryArgsSchema = createToolComposerQueriesArgsSchema({
                enablePythonNodes: true,
            }).extend({
                projectUuid: projectUuidInput,
                agentUuid: agentUuidInput,
                sessionId: z
                    .string()
                    .optional()
                    .describe(
                        'The sessionId of an earlier query result: pass it to reuse that session\'s nodes by node id in "references" or merge "sources". Omit it to start a new session.',
                    ),
            });
            this.registerTrackedTool(
                mcpQueryTool.name,
                {
                    title: mcpQueryTool.title,
                    description: mcpQueryTool.description,
                    inputSchema: createMcpCompatibleInputShape(queryArgsSchema),
                    outputSchema: mcpQueryTool.outputSchema,
                    annotations: mcpQueryTool.annotations,
                },
                async (args, extra) => {
                    const ctx = getMcpContext(extra);
                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        args.projectUuid,
                    );
                    try {
                        return await this.runMcpQuery({
                            ctx,
                            projectUuid,
                            agentUuid: args.agentUuid,
                            args,
                            deadlineMs:
                                Date.now() +
                                McpService.getMcpQueryWaitMs(extra),
                        });
                    } catch (e) {
                        this.logger.error(
                            `[McpService] Error in query tool: ${
                                e instanceof Error ? e.message : String(e)
                            }`,
                        );
                        return this.buildToolError(
                            e,
                            'Error running query',
                            projectUuid,
                        );
                    }
                },
            );
        }

        // get_query_result only polls queries started by the execution tools.
        if (
            queryTools.runSql ||
            queryTools.runMetricQuery ||
            queryTools.query
        ) {
            this.registerTrackedTool(
                mcpGetQueryResultTool.name,
                {
                    title: mcpGetQueryResultTool.title,
                    description: mcpGetQueryResultTool.description,
                    inputSchema: mcpGetQueryResultTool.inputSchema.shape,
                    outputSchema: mcpGetQueryResultTool.outputSchema,
                    annotations: mcpGetQueryResultTool.annotations,
                },
                async (args, extra) => {
                    const ctx = getMcpContext(extra);

                    const { user, account } = McpService.getAccount(ctx);
                    const projectUuid = await this.resolveToolProjectUuid(
                        ctx,
                        args.projectUuid,
                    );

                    try {
                        let queryHistory =
                            await this.asyncQueryService.getAsyncQueryHistory({
                                account,
                                reader: buildResultReader(
                                    account,
                                    QueryExecutionContext.MCP_RUN_SQL,
                                    QuerySurface.MCP,
                                ),
                                projectUuid,
                                queryUuid: args.queryUuid,
                            });
                        const isMcpSqlQuery =
                            queryHistory.context ===
                            QueryExecutionContext.MCP_RUN_SQL;
                        const isMcpMetricQuery =
                            queryHistory.context ===
                            QueryExecutionContext.MCP_RUN_METRIC_QUERY;
                        const isMcpComposerQuery =
                            queryTools.query &&
                            queryHistory.context ===
                                QueryExecutionContext.MCP_QUERY;

                        if (
                            !isMcpSqlQuery &&
                            !isMcpMetricQuery &&
                            !isMcpComposerQuery
                        ) {
                            throw new ParameterError(
                                'Query was not started by an MCP query tool',
                            );
                        }

                        if (
                            McpService.isQueryRunningStatus(queryHistory.status)
                        ) {
                            queryHistory =
                                await this.asyncQueryService.pollQueryHistoryUntilDeadline(
                                    {
                                        account,
                                        projectUuid,
                                        queryUuid: args.queryUuid,
                                        deadlineMs:
                                            Date.now() +
                                            McpService.getMcpQueryWaitMs(extra),
                                        pollIntervalMs:
                                            MCP_QUERY_POLL_INTERVAL_MS,
                                        signal: extra.signal,
                                    },
                                );

                            if (
                                McpService.isQueryRunningStatus(
                                    queryHistory.status,
                                )
                            ) {
                                return McpService.getRunningQueryResponse(
                                    args.queryUuid,
                                );
                            }
                        }

                        if (
                            queryHistory.status === QueryHistoryStatus.ERROR ||
                            queryHistory.status ===
                                QueryHistoryStatus.CANCELLED ||
                            queryHistory.status === QueryHistoryStatus.EXPIRED
                        ) {
                            return await this.buildScopedResponse(
                                ctx,
                                queryHistory.error ??
                                    `Query ${queryHistory.status}`,
                                {
                                    result: {
                                        status: McpService.getPollingStatus(
                                            queryHistory.status,
                                        ),
                                        queryUuid: args.queryUuid,
                                        error: queryHistory.error ?? null,
                                    },
                                },
                                projectUuid,
                                args.agentUuid,
                            );
                        }

                        if (isMcpSqlQuery) {
                            const { requestParameters } = queryHistory;
                            const sqlRequestParameters =
                                requestParameters && 'sql' in requestParameters
                                    ? requestParameters
                                    : null;
                            const sqlRunnerUrl = sqlRequestParameters
                                ? await this.buildSqlRunnerUrl({
                                      ctx,
                                      projectUuid,
                                      sql: sqlRequestParameters.sql,
                                      limit: sqlRequestParameters.limit,
                                  })
                                : null;

                            return McpService.withNoteAfterRows(
                                await this.buildSqlQueryResultResponse({
                                    ctx,
                                    queryUuid: args.queryUuid,
                                    projectUuid,
                                    agentUuid: args.agentUuid,
                                    pageSize: sqlRequestParameters?.limit,
                                    includeStatus: true,
                                    sqlRunnerUrl,
                                }),
                                await this.getSqlDataDefaultsNote(
                                    ctx,
                                    projectUuid,
                                    queryHistory.usedParameters ?? {},
                                ),
                            );
                        }

                        if (isMcpComposerQuery) {
                            const { requestParameters } = queryHistory;
                            if (
                                requestParameters &&
                                'query' in requestParameters
                            ) {
                                await this.assertMetricQueryInEffectiveScope({
                                    ctx,
                                    user,
                                    projectUuid,
                                    agentUuid: args.agentUuid,
                                    metricQuery: queryHistory.metricQuery,
                                });
                            }
                            // A node holds at most its limit, so one max-size page is every row.
                            return await this.buildSqlQueryResultResponse({
                                ctx,
                                queryUuid: args.queryUuid,
                                projectUuid,
                                agentUuid: args.agentUuid,
                                pageSize: DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
                                maxPageSize: DEFAULT_COMPOSER_QUERY_MAX_LIMIT,
                                includeStatus: true,
                                sqlRunnerUrl: null,
                            });
                        }

                        if (isMcpMetricQuery) {
                            await this.assertMetricQueryInEffectiveScope({
                                ctx,
                                user,
                                projectUuid,
                                agentUuid: args.agentUuid,
                                metricQuery: queryHistory.metricQuery,
                            });

                            const results =
                                await this.asyncQueryService.getRawAsyncQueryResults(
                                    {
                                        account,
                                        reader: buildResultReader(
                                            account,
                                            QueryExecutionContext.MCP_RUN_SQL,
                                            QuerySurface.MCP,
                                        ),
                                        projectUuid,
                                        queryUuid: args.queryUuid,
                                        aiAccessOnly: true,
                                    },
                                );
                            const exploreUrl = await this.buildMetricExploreUrl(
                                {
                                    ctx,
                                    projectUuid,
                                    metricQuery: queryHistory.metricQuery,
                                    fieldsMap: results.fields,
                                    columnOrder: results.rows[0]
                                        ? Object.keys(results.rows[0])
                                        : Object.keys(results.fields),
                                    customChart: null,
                                },
                            );

                            return McpService.buildMetricQueryPollResult({
                                queryUuid: args.queryUuid,
                                rows: results.rows,
                                fields: results.fields,
                                exploreUrl,
                                appliedParametersNote:
                                    await this.getPolledMetricQueryNote(
                                        ctx,
                                        projectUuid,
                                        args.agentUuid,
                                        queryHistory,
                                    ),
                                liveResultNotices:
                                    queryHistory.liveResultNotices,
                            });
                        }

                        throw new ParameterError(
                            'Query was not started by an MCP query tool',
                        );
                    } catch (e) {
                        const errorMessage =
                            e instanceof Error ? e.message : String(e);
                        this.logger.error(
                            `[McpService] Error in get_query_result tool: ${errorMessage}`,
                        );
                        return this.buildToolError(
                            e,
                            'Error getting query result',
                            projectUuid,
                        );
                    }
                },
            );
        }

        this.registerTrackedTool(
            mcpListVerifiedContentTool.name,
            {
                title: mcpListVerifiedContentTool.title,
                description: mcpListVerifiedContentTool.description,
                inputSchema: mcpListVerifiedContentTool.inputSchema.shape,
                annotations: mcpListVerifiedContentTool.annotations,
            },
            async (args, extra) => {
                const ctx = getMcpContext(extra);

                const { user } = McpService.getAccount(ctx);
                const projectUuid = await this.resolveToolProjectUuid(
                    ctx,
                    args.projectUuid,
                );

                const effectiveScope = await this.getEffectiveScope(
                    ctx,
                    projectUuid,
                    args.agentUuid,
                );
                const verifiedContent =
                    await this.contentVerificationService.listVerifiedContent(
                        user,
                        projectUuid,
                    );
                const scopedVerifiedContent = verifiedContent.filter(
                    ({ spaceUuid }) =>
                        McpService.hasAgentSpaceAccess(
                            effectiveScope.spaceAccess,
                            spaceUuid,
                        ),
                );

                return this.buildScopedResponse(
                    ctx,
                    JSON.stringify(scopedVerifiedContent, null, 2),
                    undefined,
                    projectUuid,
                    args.agentUuid,
                );
            },
        );

        this.registerSkillToolHandlers();

        this.registerRunAiWritebackTool(options.agentIdentityEnabled);
        this.registerGetAiWritebackStatusTool();
        this.registerAiWritebackTaskHandlers();

        this.registerAppBuildTools(options);

        if (options.customChartTypesEnabled) {
            this.registerFindCustomChartTypesTool();
            this.registerListCustomChartTypesTool();
        }

        this.mcpServer.registerPrompt(
            'lightdash-analyst',
            {
                title: 'Lightdash Data Analyst',
                description:
                    'Guidelines for querying Lightdash data using MCP tools. Call get_context first, pass projectUuid to every project-scoped tool, and pass route_agent results as agentUuid when scoped agent behavior is desired. Includes explore selection, query building, and visualization rules. Inject this into your system prompt for best results.',
                argsSchema: {},
            },
            async () => {
                const promptText = getMcpAnalystPrompt({
                    queryPath: options.queryPath,
                    documentsEnabled: options.documentsEnabled,
                    agentIdentityEnabled: options.agentIdentityEnabled,
                });

                return {
                    messages: [
                        {
                            role: 'user' as const,
                            content: {
                                type: 'text' as const,
                                text: promptText,
                            },
                        },
                    ],
                };
            },
        );
    }

    public async getPinnedAgent(
        user: SessionUser,
        {
            agentUuid,
            projectUuid,
        }: {
            agentUuid: string;
            projectUuid: string | undefined;
        },
    ): Promise<McpPinnedAgent> {
        await this.checkMcpAgentsEnabled(user);
        const agent = await this.aiAgentService.getAgent(
            user,
            agentUuid,
            projectUuid,
        );
        await this.assertMcpProjectsAllowed(user, [
            projectUuid,
            agent.projectUuid,
        ]);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    projectUuid: agent.projectUuid,
                    organizationUuid: agent.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError('You do not have access to this project');
        }
        return {
            uuid: agent.uuid,
            name: agent.name,
            projectUuid: agent.projectUuid,
            instruction: agent.instruction,
            enableDataAccess: agent.enableDataAccess,
            enableComposerQueries: agent.enableComposerQueries,
        };
    }

    public async getLegacyToolScope(
        user: SessionUser,
        pinnedProjectUuid?: string,
        pinnedAgentUuid?: string,
    ): Promise<{ projectUuid: string; agentUuid: string | null } | null> {
        if (!user.organizationUuid) {
            return null;
        }
        const contextRow = await this.mcpContextModel.getContext(
            user.userUuid,
            user.organizationUuid,
        );
        const projectUuid =
            pinnedProjectUuid ?? contextRow?.context.projectUuid;
        if (!projectUuid) {
            return null;
        }

        await this.assertMcpProjectAllowed(user, projectUuid);
        if (pinnedAgentUuid) {
            return { projectUuid, agentUuid: pinnedAgentUuid };
        }

        const contextAgentUuid =
            contextRow?.context.projectUuid === projectUuid
                ? (contextRow.context.agentUuid ?? null)
                : null;

        const agentUuid =
            contextAgentUuid &&
            (await this.aiOrganizationSettingsService.isMcpAgentsEnabled(
                user.organizationUuid,
            ))
                ? contextAgentUuid
                : null;

        return {
            projectUuid,
            agentUuid,
        };
    }

    async getProjectUuidFromContext(context: McpProtocolContext) {
        const user = context.authInfo?.extra.user;
        const headerProjectUuid = context.authInfo?.extra.headerProjectUuid;

        if (!user || !user.organizationUuid) {
            return undefined;
        }

        if (headerProjectUuid) {
            return headerProjectUuid;
        }

        const contextRow = await this.mcpContextModel.getContext(
            user.userUuid,
            user.organizationUuid,
        );

        return contextRow?.context.projectUuid;
    }

    private async getEffectiveScope(
        context: McpProtocolContext,
        projectUuid: string,
        agentUuid?: string,
    ): Promise<McpEffectiveScope> {
        const user = context.authInfo?.extra.user;
        if (user) await this.assertMcpProjectAllowed(user, projectUuid);
        if (!user || !agentUuid) {
            return {
                tags: null,
                spaceAccess: null,
                agentUuid: null,
                agentName: null,
            };
        }

        await this.checkMcpAgentsEnabled(user);

        const agent = await this.aiAgentService.getAgent(
            user,
            agentUuid,
            projectUuid,
        );
        return {
            tags: agent.tags,
            spaceAccess: agent.spaceAccess,
            agentUuid: agent.uuid,
            agentName: agent.name,
        };
    }

    private static hasAgentSpaceAccess(
        agentSpaceAccess: string[] | null | undefined,
        spaceUuid: string,
    ): boolean {
        return (
            !agentSpaceAccess ||
            agentSpaceAccess.length === 0 ||
            agentSpaceAccess.includes(spaceUuid)
        );
    }

    async getAgentUuidFromContext(context: McpProtocolContext) {
        const user = context.authInfo?.extra.user;

        if (!user || !user.organizationUuid) {
            return null;
        }

        const contextRow = await this.mcpContextModel.getContext(
            user.userUuid,
            user.organizationUuid,
        );

        return contextRow?.context.agentUuid ?? null;
    }

    async getActiveContextMetadata(context: McpProtocolContext) {
        const user = context.authInfo?.extra.user;

        if (!user || !user.organizationUuid) {
            return {
                projectUuid: null,
                projectName: null,
                agentUuid: null,
                agentName: null,
                tags: null,
            };
        }

        const contextRow = await this.mcpContextModel.getContext(
            user.userUuid,
            user.organizationUuid,
        );

        if (!contextRow) {
            return {
                projectUuid: null,
                projectName: null,
                agentUuid: null,
                agentName: null,
                tags: null,
            };
        }

        const { projectUuid, projectName, agentUuid, agentName, tags } =
            contextRow.context;
        if (projectUuid) await this.assertMcpProjectAllowed(user, projectUuid);

        return {
            projectUuid,
            projectName,
            agentUuid,
            agentName,
            tags,
        };
    }

    async getMergedUserAttributes(
        context: McpProtocolContext,
    ): Promise<UserAttributeValueMap> {
        const user = context.authInfo?.extra.user;
        const headerUserAttributes =
            context.authInfo?.extra.headerUserAttributes;

        if (!user || !user.organizationUuid) {
            return {};
        }

        // Get database defaults
        const dbAttributes =
            await this.userAttributesModel.getAttributeValuesForOrgMember({
                organizationUuid: user.organizationUuid,
                userUuid: user.userUuid,
            });

        // Validate header attributes if present (admin + narrowing check)
        if (headerUserAttributes) {
            const auditedAbility = this.createAuditedAbility(user);
            validateUserAttributeOverrides(
                user,
                auditedAbility,
                headerUserAttributes,
                dbAttributes,
            );
        }

        return mergeUserAttributes(dbAttributes, headerUserAttributes);
    }

    async getUserAttributeOverridesFromContext(
        context: McpProtocolContext,
    ): Promise<UserAttributeValueMap | undefined> {
        const user = context.authInfo?.extra.user;
        const headerUserAttributes =
            context.authInfo?.extra.headerUserAttributes;

        if (!user || !user.organizationUuid) {
            return undefined;
        }

        if (!headerUserAttributes) {
            return undefined;
        }

        // Validate header attributes (admin + narrowing check)
        const dbAttributes =
            await this.userAttributesModel.getAttributeValuesForOrgMember({
                organizationUuid: user.organizationUuid,
                userUuid: user.userUuid,
            });
        const auditedAbility = this.createAuditedAbility(user);
        validateUserAttributeOverrides(
            user,
            auditedAbility,
            headerUserAttributes,
            dbAttributes,
        );

        return headerUserAttributes;
    }

    async resolveProjectUuid(context: McpProtocolContext) {
        const headerProjectUuid = context.authInfo?.extra.headerProjectUuid;

        const projectUuid = await this.getProjectUuidFromContext(context);
        if (!projectUuid) {
            throw new ForbiddenError(
                'No project context set. Provide the projectUuid parameter.',
            );
        }
        await this.assertMcpProjectAllowed(
            McpService.getAccount(context).user,
            projectUuid,
        );
        // UUIDs from mcp_context were view-checked when the context was written.
        // The X-Lightdash-Project header skips that path, so gate it here —
        // otherwise any tool that doesn't re-check (e.g. list_explores) would
        // leak project metadata cross-tenant.
        if (headerProjectUuid && headerProjectUuid === projectUuid) {
            const { user, account } = McpService.getAccount(context);

            const project = await this.projectService.getProject(
                projectUuid,
                account,
            );

            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('Project', {
                        projectUuid,
                        organizationUuid: project.organizationUuid,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    'You do not have access to this project',
                );
            }
        }
        return projectUuid;
    }

    private async resolveToolProjectUuid(
        context: McpProtocolContext,
        requestedProjectUuid: string,
    ): Promise<string> {
        await this.assertMcpProjectAllowed(
            McpService.getAccount(context).user,
            requestedProjectUuid,
        );
        const pinnedProjectUuid = context.authInfo?.extra.headerProjectUuid;
        if (pinnedProjectUuid && requestedProjectUuid !== pinnedProjectUuid) {
            throw new ForbiddenError(
                'The requested project does not match the pinned MCP project',
            );
        }

        const { user, account } = McpService.getAccount(context);
        const project = await this.projectService.getProject(
            requestedProjectUuid,
            account,
        );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    projectUuid: requestedProjectUuid,
                    organizationUuid: project.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError('You do not have access to this project');
        }

        return requestedProjectUuid;
    }

    public getServer(): McpServer {
        return this.mcpServer;
    }

    public static getServedToolNames(server: McpServer): string[] {
        const { _registeredTools: registeredTools } = server as unknown as {
            _registeredTools?: Record<string, RegisteredTool>;
        };
        return Object.entries(registeredTools ?? {})
            .filter(([, tool]) => tool.enabled)
            .map(([name]) => name);
    }

    /**
     * Creates a new McpServer instance with all handlers registered.
     * Required for SDK 1.26.0+ stateful mode where each session needs its own server.
     * See: https://github.com/advisories/GHSA-345p-7cg4-v4c7
     */
    public async createServer(
        options: McpServerToolOptions,
    ): Promise<McpServer> {
        const newServer = this.buildMcpServer({
            ...options.featureAvailability,
            pinnedAgent: options.req.pinnedAgent,
        });
        const scopeContext = options.req.user
            ? getOAuthScopeContext(options.req.user.ability)
            : null;
        if (scopeContext?.mode === 'enforce') {
            const registerTool = newServer.registerTool.bind(newServer);
            newServer.registerTool = (name, config, handler) => {
                const tool = registerTool(name, config, handler);
                if (!isMcpToolAllowed(scopeContext.scopes, name)) {
                    tool.disable();
                }
                return tool;
            };
        }

        // Temporarily swap the server to register handlers on the new instance.
        // Kept synchronous so concurrent createServer calls can't observe each
        // other's swapped this.mcpServer across an await.
        const originalServer = this.mcpServer;
        this.mcpServer = newServer;
        this.setupHandlers(options);
        this.mcpServer = originalServer;

        // Skill resources load asynchronously; register them directly on the
        // new server so no server swap spans the await.
        await this.setupSkillResourceHandlers(
            newServer,
            options.req.user,
            options.req.account,
        );

        return newServer;
    }

    private registerSkillToolHandlers(): void {
        this.registerTrackedTool(
            mcpListSkillsTool.name,
            {
                title: mcpListSkillsTool.title,
                description: mcpListSkillsTool.description,
                inputSchema: mcpListSkillsTool.inputSchema.shape,
                outputSchema: mcpListSkillsTool.outputSchema.shape,
                annotations: mcpListSkillsTool.annotations,
            },
            async (_args, extra) => {
                const [builtIn, custom] = await Promise.all([
                    this.aiAgentToolsService.listMcpSkills(),
                    this.getCustomMcpSkills(getMcpContext(extra)),
                ]);
                const skills = [
                    ...builtIn,
                    ...custom.map((skill) => skill.reference),
                ];
                return mcpListSkillsTool.result.structured(
                    JSON.stringify({ skills }, null, 2),
                    { skills },
                );
            },
        );

        this.registerTrackedTool(
            mcpReadSkillTool.name,
            {
                title: mcpReadSkillTool.title,
                description: mcpReadSkillTool.description,
                inputSchema: mcpReadSkillTool.inputSchema.shape,
                outputSchema: mcpReadSkillTool.outputSchema.shape,
                annotations: mcpReadSkillTool.annotations,
            },
            async (args, extra) => {
                const result =
                    (await this.aiAgentToolsService.loadMcpSkill(args.name)) ??
                    (await this.readCustomMcpSkill(
                        getMcpContext(extra),
                        args.name,
                    ));
                if (!result) {
                    throw new NotFoundError(
                        `Skill "${args.name}" was not found`,
                    );
                }
                const { skill, body } = result;

                return mcpReadSkillTool.result.structured(body, {
                    skill,
                    body,
                });
            },
        );

        this.registerTrackedTool(
            mcpReadSkillResourceTool.name,
            {
                title: mcpReadSkillResourceTool.title,
                description: mcpReadSkillResourceTool.description,
                inputSchema: mcpReadSkillResourceTool.inputSchema.shape,
                outputSchema: mcpReadSkillResourceTool.outputSchema.shape,
                annotations: mcpReadSkillResourceTool.annotations,
            },
            async (args, extra) => {
                const result =
                    (await this.aiAgentToolsService.loadMcpSkillResource(
                        args,
                    )) ??
                    (await this.readCustomMcpSkillResource(
                        getMcpContext(extra),
                        args,
                    ));
                if (!result) {
                    throw new NotFoundError(
                        `Skill resource "${args.path}" was not found for skill "${args.name}"`,
                    );
                }

                return mcpReadSkillResourceTool.result.structured(result.body, {
                    skill: result.skill,
                    resource: result.resource,
                    body: result.body,
                });
            },
        );
    }

    /**
     * The caller's custom skills shaped like built-ins for the MCP surface,
     * under the `custom` authority so a customer name never shadows a
     * built-in URI. The digest is the version's content hash, so a client
     * that cached a skill can tell it changed.
     */
    private async getCustomMcpSkills(
        ctx: McpProtocolContext,
    ): Promise<CustomMcpSkill[]> {
        try {
            const { user, account, organizationUuid } =
                McpService.getAccount(ctx);
            assertRegisteredAccount(account);
            const contextRow = await this.mcpContextModel.getContext(
                user.userUuid,
                organizationUuid,
            );
            if (contextRow?.context.projectUuid) {
                await this.assertMcpProjectAllowed(
                    user,
                    contextRow.context.projectUuid,
                );
            }
            const skills = await this.aiAgentSkillService.listMcpSkills(
                account,
                {
                    agentUuid: contextRow?.context.agentUuid ?? null,
                },
            );
            const policy =
                await this.aiOrganizationSettingsService.getMcpProjectAccess(
                    organizationUuid,
                );
            return skills
                .filter(
                    (skill) =>
                        skill.projectUuid === null ||
                        isProjectAllowedForMcp(policy, skill.projectUuid),
                )
                .map((skill) => McpService.toCustomMcpSkill(skill));
        } catch (error) {
            this.logger.warn('Failed to list custom skills for MCP', { error });
            return [];
        }
    }

    static toCustomMcpSkill(skill: AiAgentSkill): CustomMcpSkill {
        const base = `skill://custom/${skill.name}`;
        const skillBody = skill.content.files['SKILL.md'] ?? '';
        const title = skill.title ?? skill.name;
        const digestOf = (text: string) =>
            `sha256:${crypto.createHash('sha256').update(text).digest('hex')}`;
        const resources = skill.parsed.resources.map((resource) => {
            const raw =
                skill.content.files[`resources/${resource.fileName}`] ?? '';
            return {
                reference: {
                    path: `resources/${resource.fileName}`,
                    uri: `${base}/resources/${resource.fileName}`,
                    name: `${skill.name}/resources/${resource.fileName.replace(/\.md$/, '')}`,
                    title: `${title} / ${resource.name}`,
                    description: resource.description,
                    mimeType: 'text/markdown',
                    size: Buffer.byteLength(raw, 'utf8'),
                    digest: digestOf(raw),
                },
                body: raw,
            };
        });
        return {
            reference: {
                name: skill.name,
                uri: `${base}/SKILL.md`,
                title,
                description: skill.parsed.frontmatter.argumentHint
                    ? `${skill.description} Arguments: ${skill.parsed.frontmatter.argumentHint}`
                    : skill.description,
                mimeType: 'text/markdown',
                size: Buffer.byteLength(skillBody, 'utf8'),
                digest: skill.currentVersion.contentHash,
                resources: resources.map((resource) => resource.reference),
            },
            body: skillBody,
            resourceBodies: resources,
        };
    }

    private async readCustomMcpSkill(
        ctx: McpProtocolContext,
        name: string,
    ): Promise<{ skill: BuiltInSkillToolReference; body: string } | undefined> {
        const skill = (await this.getCustomMcpSkills(ctx)).find(
            (item) => item.reference.name === name.trim().toLowerCase(),
        );
        return skill ? { skill: skill.reference, body: skill.body } : undefined;
    }

    private async readCustomMcpSkillResource(
        ctx: McpProtocolContext,
        args: { name: string; path: string },
    ): Promise<
        | {
              skill: BuiltInSkillToolReference;
              resource: BuiltInSkillToolResource;
              body: string;
          }
        | undefined
    > {
        const skill = (await this.getCustomMcpSkills(ctx)).find(
            (item) => item.reference.name === args.name.trim().toLowerCase(),
        );
        const resource = skill?.resourceBodies.find(
            (item) => item.reference.path === args.path,
        );
        return skill && resource
            ? {
                  skill: skill.reference,
                  resource: resource.reference,
                  body: resource.body,
              }
            : undefined;
    }

    private async setupSkillResourceHandlers(
        mcpServer: McpServer,
        user: SessionUser | undefined,
        account: Account | undefined,
    ): Promise<void> {
        if (user && account?.isRegisteredUser()) {
            assertRegisteredAccount(account);
            await this.setupCustomSkillResourceHandlers(
                mcpServer,
                user,
                account,
            );
        }
        // Built-in skills are optional context, not core MCP functionality.
        // This runs per request (createServer is per-request), so a skill load
        // or registration failure must never reject and 500 the whole endpoint
        // — log it and serve the server without skill resources.
        try {
            const resources =
                await this.aiAgentToolsService.listMcpSkillResources();

            resources.forEach((resource) => {
                mcpServer.registerResource(
                    resource.name,
                    resource.uri,
                    {
                        title: resource.title,
                        description: resource.description,
                        mimeType: resource.mimeType,
                        size: resource.size,
                    },
                    async (_uri, extra) => {
                        await this.assertAgentResourceAllowed(
                            getMcpContext(extra),
                            McpToolName.READ_SKILL_RESOURCE,
                        );
                        const text =
                            await this.aiAgentToolsService.getMcpSkillResourceBody(
                                resource.uri,
                            );
                        if (text === undefined) {
                            throw new NotFoundError(
                                `Resource "${resource.uri}" was not found`,
                            );
                        }
                        return {
                            contents: [
                                {
                                    uri: resource.uri,
                                    mimeType: resource.mimeType,
                                    text,
                                },
                            ],
                        };
                    },
                );
            });

            // The SDK auto-advertises `listChanged: true` for tools and
            // resources as they are registered, but the transport is stateless
            // so we never emit list_changed notifications; clients must not
            // wait for one. We also declare the skills extension so clients can
            // detect built-in skill support.
            mcpServer.server.registerCapabilities({
                tools: { listChanged: false },
                resources: { subscribe: false, listChanged: false },
                // Advertise under both: `extensions` per the final SEP, and
                // `experimental` for draft-era clients (the de-facto wild form).
                experimental: {
                    [MCP_SKILLS_EXTENSION_NAME]: {},
                },
                extensions: {
                    [MCP_SKILLS_EXTENSION_NAME]: {},
                },
            });
        } catch (error) {
            this.logger.warn('Failed to register built-in skill resources', {
                error,
            });
        }
    }

    static getAccount(context: McpProtocolContext) {
        const user = context.authInfo?.extra.user;
        const account = context.authInfo?.extra.account;

        if (!user || !user.organizationUuid || !account) {
            throw new ForbiddenError(
                'MCP request is missing authenticated user context',
            );
        }
        return { user, account, organizationUuid: user.organizationUuid };
    }

    public canAccessMcp(account: Account): boolean {
        if (account.authentication.type === 'oauth') {
            const { scopes } = account.authentication;
            if (
                !scopes.includes(OAuthScope.MCP_READ) &&
                !scopes.includes(OAuthScope.MCP_WRITE)
            ) {
                throw new ForbiddenError('You are not allowed to access MCP');
            }
        }

        return true;
    }

    // Organization disablement takes precedence over every MCP enablement path.
    public async isEnabled(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
    ) {
        if (!user.organizationUuid) {
            return false;
        }
        if (
            !(await this.aiOrganizationSettingsService.isMcpEnabled(
                user.organizationUuid,
            ))
        ) {
            return false;
        }

        // MCP is enabled if MCP_ENABLED is true, AI Copilot is enabled, or user is on trial
        if (this.lightdashConfig.mcp.enabled) {
            return true;
        }

        const aiCopilotFlag = await this.featureFlagService.get({
            user,
            featureFlagId: CommercialFeatureFlags.AiCopilot,
        });

        if (aiCopilotFlag.enabled) {
            return true;
        }

        return this.aiOrganizationSettingsService.isEligibleForTrial(
            aiCopilotFlag.enabled,
            user.organizationUuid,
        );
    }

    public async isMcpContentWritesEnabled(
        user: Pick<SessionUser, 'organizationUuid'>,
    ): Promise<boolean> {
        return this.aiOrganizationSettingsService.isMcpContentWritesEnabled(
            user,
        );
    }

    public async recordDisabledToolRefusal(
        user: SessionUser,
        request: unknown,
        availability: McpServerToolOptions['featureAvailability'],
    ): Promise<void> {
        if (
            !getContentWriteAgentIdentity({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            })
        )
            return;
        const call = z
            .object({
                method: z.literal('tools/call'),
                params: z.object({
                    name: z.enum([
                        'create_content',
                        'edit_content',
                        'create_scheduled_delivery',
                        'generate_data_app',
                        'iterate_data_app',
                        'create_custom_chart_type',
                        'iterate_custom_chart_type',
                    ]),
                }),
            })
            .safeParse(request);
        if (!call.success) return;
        const chartType = [
            'create_custom_chart_type',
            'iterate_custom_chart_type',
        ].includes(call.data.params.name);
        if (chartType) {
            if (availability.chartTypeBuildsEnabled) return;
            const available = this.aiAgentToolsService.isChartStudioAvailable();
            await recordAgentRefusal({
                model: this.agentActionLogModel,
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
                projectUuid: null,
                objectType: 'app',
                action:
                    call.data.params.name === 'iterate_custom_chart_type'
                        ? 'update'
                        : 'create',
                policyLayer: available ? 'casl' : 'organization_setting',
                reasonCode: available
                    ? 'data_app_create_forbidden'
                    : 'chart_studio_unavailable',
            });
            return;
        }
        const dataApp = ['generate_data_app', 'iterate_data_app'].includes(
            call.data.params.name,
        );
        if (dataApp) {
            if (availability.dataAppBuildsEnabled) return;
            const { enabled } = await this.featureFlagService.get({
                user,
                featureFlagId: FeatureFlags.EnableDataApps,
            });
            await recordAgentRefusal({
                model: this.agentActionLogModel,
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
                projectUuid: null,
                objectType: 'app',
                action:
                    call.data.params.name === 'iterate_data_app'
                        ? 'update'
                        : 'create',
                policyLayer: enabled ? 'casl' : 'organization_setting',
                reasonCode: enabled
                    ? 'data_app_create_forbidden'
                    : 'data_apps_disabled',
            });
            return;
        }
        const scheduler = call.data.params.name === 'create_scheduled_delivery';
        if (
            scheduler
                ? availability.scheduledDeliveryEnabled
                : availability.mcpContentWritesEnabled
        )
            return;
        const settingEnabled = await this.isMcpContentWritesEnabled(user);
        await recordAgentRefusal({
            model: this.agentActionLogModel,
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
            projectUuid: null,
            objectType: scheduler ? 'scheduler' : 'content',
            action:
                call.data.params.name === 'edit_content' ? 'update' : 'create',
            policyLayer: settingEnabled ? 'casl' : 'organization_setting',
            reasonCode: settingEnabled
                ? 'content_write_forbidden'
                : 'mcp_content_writes_disabled',
        });
    }

    /** Content write tools follow the app's save rule, not the project role; coarse without a pinned project. */
    public async isContentToolsEnabled(
        user: SessionUser,
        headerProjectUuid?: UUID,
    ): Promise<boolean> {
        const settingEnabled = await this.isMcpContentWritesEnabled(user);
        return (
            settingEnabled &&
            this.aiAgentToolsService.canAuthorContent({
                user,
                projectUuid: headerProjectUuid,
                spaceUuids: null,
            })
        );
    }

    public async isCreateScheduledDeliveryEnabled(
        user: SessionUser,
    ): Promise<boolean> {
        const settingEnabled = await this.isMcpContentWritesEnabled(user);
        return (
            settingEnabled &&
            this.createAuditedAbility(user).can('create', 'ScheduledDeliveries')
        );
    }

    /**
     * Whether the data app build tools should be registered for this caller:
     * data apps enabled and the caller may create them. A project-pinned
     * endpoint checks that concrete project; the unpinned endpoint uses a
     * coarse check because tools/list must not vary with stored context.
     */
    public async isDataAppBuildsEnabled(
        user: SessionUser,
        headerProjectUuid?: string,
    ): Promise<boolean> {
        return this.aiAgentToolsService.canGenerateDataApp({
            user,
            projectUuid: headerProjectUuid,
        });
    }

    /** Whether the chart type build tools should be registered: Chart Studio available and the caller may create apps. */
    public async isChartTypeBuildsEnabled(
        user: SessionUser,
        headerProjectUuid?: string,
    ): Promise<boolean> {
        return this.aiAgentToolsService.canAuthorCustomChartTypes({
            user,
            projectUuid: headerProjectUuid,
        });
    }

    /** The chart type usage gate; coarse without a pinned project, like isDataAppBuildsEnabled. */
    public async isCustomChartTypesEnabled(
        user: SessionUser,
        headerProjectUuid?: string,
    ): Promise<boolean> {
        return this.aiAgentToolsService.canUseCustomChartTypes({
            user,
            projectUuid: headerProjectUuid ?? null,
        });
    }

    public async isAgentIdentityEnabled(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
    ): Promise<boolean> {
        const { enabled } = await this.featureFlagService.get({
            user,
            featureFlagId: FeatureFlags.AgentIdentity,
        });
        return enabled;
    }

    /**
     * Temporary: whether MCP admits this caller's personal access token while
     * agent identity is on. An admitted token skips agent limits, so each
     * admission is written to the audit log. Remove with the flag.
     */
    public async admitPatWithAgentIdentity(account: Account): Promise<boolean> {
        assertRegisteredAccount(account);
        const { userUuid } = account.user;
        const { organizationUuid } = account.organization;
        const { enabled } = await this.featureFlagService.get({
            user: { userUuid, organizationUuid },
            featureFlagId: FeatureFlags.McpPatWithAgentIdentity,
        });
        if (enabled) {
            this.logger.warn(
                `[MCP] Admitted personal access token: ${FeatureFlags.McpPatWithAgentIdentity} is on`,
            );
            this.logBypassEvent(account, 'login', {
                type: 'Mcp',
                organizationUuid: organizationUuid ?? 'unknown',
                metadata: {
                    bypassed: 'personal access token refusal',
                    featureFlag: FeatureFlags.McpPatWithAgentIdentity,
                },
            });
        }
        return enabled;
    }

    public async isFilterExpressionsEnabled(
        user: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
    ): Promise<boolean> {
        const { enabled } = await this.featureFlagService.get({
            user,
            featureFlagId: FeatureFlags.AiFilterExpressions,
        });
        return enabled;
    }

    /**
     * Whether the run_sql tool should be registered for this caller.
     *
     * run_sql is gated on manage:SqlRunner. A project-pinned endpoint checks
     * that concrete project. The unpinned endpoint uses a coarse capability
     * check because tools/list must not vary with stored context;
     * executeAsyncSqlQuery still enforces permission for the required
     * projectUuid at invocation time.
     */
    public async isRunSqlEnabled(
        user: SessionUser,
        headerProjectUuid?: string,
    ): Promise<boolean> {
        const ability = this.createAuditedAbility(user);

        if (headerProjectUuid && user.organizationUuid) {
            return ability.can(
                'manage',
                subject('SqlRunner', {
                    organizationUuid: user.organizationUuid,
                    projectUuid: headerProjectUuid,
                }),
            );
        }

        return ability.can('manage', 'SqlRunner');
    }

    /**
     * Whether the run_metric_query tool should be registered for this caller.
     *
     * Query execution performs a more specific explore-level authorization
     * check. A project-pinned endpoint checks that concrete project. The
     * unpinned endpoint uses a coarse capability check because tools/list must
     * not vary as a side effect of legacy shared context.
     */
    public async isRunMetricQueryEnabled(
        user: SessionUser,
        headerProjectUuid?: string,
    ): Promise<boolean> {
        const ability = this.createAuditedAbility(user);

        if (headerProjectUuid && user.organizationUuid) {
            return ability.can(
                'manage',
                subject('Explore', {
                    organizationUuid: user.organizationUuid,
                    projectUuid: headerProjectUuid,
                }),
            );
        }

        return ability.can('manage', 'Explore');
    }

    /**
     * The session's query path, from explore and SQL Runner permission (coarse
     * without a pinned project), the compose SQL runner flag and pinned agent.
     */
    public async resolveQueryPath(
        user: SessionUser,
        projectUuid: string | null,
        pinnedAgent: McpComposerAgentSettings | null,
    ): Promise<McpQueryPath> {
        if (pinnedAgent && !pinnedAgent.enableDataAccess) {
            return { type: 'contentOnly' };
        }
        const [
            canExplore,
            sqlRunnerEnabled,
            { enabled: composeSqlRunnerEnabled },
            filterExpressionsEnabled,
        ] = await Promise.all([
            this.isRunMetricQueryEnabled(user, projectUuid ?? undefined),
            this.isRunSqlEnabled(user, projectUuid ?? undefined),
            this.featureFlagService.get({
                user,
                featureFlagId: FeatureFlags.ComposeSqlRunner,
            }),
            this.isFilterExpressionsEnabled(user),
        ]);
        if (!canExplore) {
            return { type: sqlRunnerEnabled ? 'sqlOnly' : 'contentOnly' };
        }
        if (
            composeSqlRunnerEnabled &&
            agentAllowsComposerQueries(pinnedAgent)
        ) {
            return {
                type: 'composer',
                sqlRunnerEnabled,
                filterExpressionsEnabled,
            };
        }
        return { type: 'classic', sqlRunnerEnabled, filterExpressionsEnabled };
    }

    /** Whether the query tool may run; the composer rule without the full path. */
    public async isQueryEnabled(
        user: SessionUser,
        projectUuid: string | null,
        agent: McpComposerAgentSettings | null,
    ): Promise<boolean> {
        if (!agentAllowsComposerQueries(agent)) {
            return false;
        }
        const { enabled } = await this.featureFlagService.get({
            user,
            featureFlagId: FeatureFlags.ComposeSqlRunner,
        });
        return (
            enabled &&
            (await this.isRunMetricQueryEnabled(user, projectUuid ?? undefined))
        );
    }

    private async assertCanExploreProject(
        context: McpProtocolContext,
        projectUuid: string,
    ): Promise<void> {
        const { user } = McpService.getAccount(context);
        if (!(await this.isRunMetricQueryEnabled(user, projectUuid))) {
            throw new ForbiddenError(
                'You do not have permission to explore data in this project',
            );
        }
    }

    public getLightdashVersion(context: McpProtocolContext): string {
        const { account } = McpService.getAccount(context);
        this.canAccessMcp(account);
        return VERSION;
    }

    private async checkMcpAgentsEnabled(user: SessionUser) {
        if (!user.organizationUuid) {
            throw new ForbiddenError('Organization not found');
        }
        const mcpAgentsEnabled =
            await this.aiOrganizationSettingsService.isMcpAgentsEnabled(
                user.organizationUuid,
            );
        if (!mcpAgentsEnabled) {
            throw new ForbiddenError(
                'Agent access over MCP is disabled for this organization. Ask an admin to enable it, or use Ask AI in the app.',
            );
        }
    }

    /**
     * Registers a tool with its handler wrapped in activity tracking
     * (mcp_tool_call row + analytics per invocation). New tools must go
     * through this — a direct mcpServer.registerTool call still works but
     * silently skips recording.
     */
    /**
     * Custom skills are registered per request for the caller, so the
     * resource list is exactly what list_skills returns for them. Same
     * failure policy as built-ins: never 500 the endpoint over optional context.
     */
    private async setupCustomSkillResourceHandlers(
        mcpServer: McpServer,
        user: SessionUser,
        account: RegisteredAccount,
    ): Promise<void> {
        try {
            if (!user.organizationUuid) return;
            const contextRow = await this.mcpContextModel.getContext(
                user.userUuid,
                user.organizationUuid,
            );
            if (contextRow?.context.projectUuid) {
                await this.assertMcpProjectAllowed(
                    user,
                    contextRow.context.projectUuid,
                );
            }
            const skills = await this.aiAgentSkillService.listMcpSkills(
                account,
                {
                    agentUuid: contextRow?.context.agentUuid ?? null,
                },
            );
            const policy =
                await this.aiOrganizationSettingsService.getMcpProjectAccess(
                    user.organizationUuid,
                );
            const custom = skills
                .filter(
                    (skill) =>
                        skill.projectUuid === null ||
                        isProjectAllowedForMcp(policy, skill.projectUuid),
                )
                .map((skill) => ({
                    ...McpService.toCustomMcpSkill(skill),
                    projectUuid: skill.projectUuid,
                }));
            const entries = custom.flatMap((skill) => [
                {
                    resource: skill.reference,
                    body: skill.body,
                    projectUuid: skill.projectUuid,
                },
                ...skill.resourceBodies.map((item) => ({
                    resource: item.reference,
                    body: item.body,
                    projectUuid: skill.projectUuid,
                })),
            ]);
            entries.forEach(({ resource, body, projectUuid }) => {
                mcpServer.registerResource(
                    resource.name,
                    resource.uri,
                    {
                        title: resource.title,
                        description: resource.description,
                        mimeType: resource.mimeType,
                        size: resource.size,
                    },
                    async (_uri, extra) => {
                        await this.assertMcpProjectsAllowed(
                            McpService.getAccount(getMcpContext(extra)).user,
                            [projectUuid, contextRow?.context.projectUuid],
                        );
                        await this.assertAgentResourceAllowed(
                            getMcpContext(extra),
                            McpToolName.READ_SKILL_RESOURCE,
                        );
                        return {
                            contents: [
                                {
                                    uri: resource.uri,
                                    mimeType: resource.mimeType,
                                    text: body,
                                },
                            ],
                        };
                    },
                );
            });
            if (custom.length > 0) {
                const index = JSON.stringify(
                    {
                        $schema:
                            'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
                        skills: custom.map((skill) => ({
                            name: skill.reference.name,
                            type: 'skill-md',
                            description: skill.reference.description,
                            url: skill.reference.uri,
                            digest: skill.reference.digest,
                        })),
                    },
                    null,
                    2,
                );
                mcpServer.registerResource(
                    'custom-skills-index',
                    'skill://custom/index.json',
                    {
                        title: 'Custom skills index',
                        description:
                            'Agent Skills discovery index of the custom skills available to this caller.',
                        mimeType: 'application/json',
                        size: Buffer.byteLength(index, 'utf8'),
                    },
                    async (_uri, extra) => {
                        await this.assertMcpProjectsAllowed(
                            McpService.getAccount(getMcpContext(extra)).user,
                            [
                                contextRow?.context.projectUuid,
                                ...custom.map((skill) => skill.projectUuid),
                            ],
                        );
                        await this.assertAgentResourceAllowed(
                            getMcpContext(extra),
                            McpToolName.READ_SKILL_RESOURCE,
                        );
                        return {
                            contents: [
                                {
                                    uri: 'skill://custom/index.json',
                                    mimeType: 'application/json',
                                    text: index,
                                },
                            ],
                        };
                    },
                );
            }
        } catch (error) {
            this.logger.warn('Failed to register custom skill resources', {
                error,
            });
        }
    }

    private registerTrackedTool: McpServer['registerTool'] = (
        name,
        config,
        handler,
    ) =>
        this.mcpServer.registerTool(
            name,
            config,
            this.wrapToolCallback(name, handler),
        );

    /**
     * Records the tool names a tools/list request served, and the flags that
     * decided them, as an mcp_tool_call row, so a session's claimed tool set can be
     * checked against what it was actually given. Kept out of analytics: it
     * is not tool usage.
     */
    public recordToolList(params: {
        catalogue: McpServerToolOptions;
        servedTools: string[];
        authInfo: AuthInfo;
        durationMs: number;
    }): void {
        const { queryPath, ...featureAvailability } =
            params.catalogue.featureAvailability;
        const queryTools = getMcpQueryTools(queryPath);
        void Promise.resolve()
            .then(() =>
                this.persistToolCall({
                    context: mcpProtocolContextSchema.parse({
                        authInfo: params.authInfo,
                    }),
                    toolName: 'tools/list',
                    toolArgs: {},
                    durationMs: params.durationMs,
                    status: 'success',
                    errorMessage: null,
                    resultMetadata: {
                        catalogue: {
                            agentPinned:
                                params.catalogue.req.pinnedAgent !== null,
                            projectPinned:
                                params.catalogue.req.pinnedProjectUuid !==
                                undefined,
                            ...featureAvailability,
                            queryPath: queryPath.type,
                            runSqlEnabled: queryTools.runSql,
                            runMetricQueryEnabled: queryTools.runMetricQuery,
                            queryEnabled: queryTools.query,
                            filterExpressionsEnabled:
                                queryTools.filterExpressionsEnabled,
                        },
                        servedTools: params.servedTools,
                    },
                    trackAnalytics: false,
                }),
            )
            .catch((error) => {
                this.logger.warn(
                    `Failed to record MCP tool list: ${getErrorMessage(error)}`,
                );
            });
    }

    private static agentWriteTarget(
        toolName: string,
    ): { objectType: string; action: string } | null {
        switch (toolName) {
            case 'create_content':
                return { objectType: 'content', action: 'create' };
            case 'edit_content':
                return { objectType: 'content', action: 'update' };
            case 'create_scheduled_delivery':
                return { objectType: 'scheduler', action: 'create' };
            case 'generate_data_app':
            case 'create_custom_chart_type':
                return { objectType: 'app', action: 'create' };
            case 'iterate_data_app':
            case 'iterate_custom_chart_type':
                return { objectType: 'app', action: 'update' };
            case 'run_ai_writeback':
                return { objectType: 'ai_writeback_run', action: 'enqueue' };
            default:
                return null;
        }
    }

    private async assertAgentResourceAllowed(
        context: McpProtocolContext,
        toolName: McpToolName,
        toolArgs: object = {},
    ): Promise<void> {
        try {
            await this.assertAgentToolAllowed(context, toolName, toolArgs);
        } catch (error) {
            if (!(error instanceof AiAccessRefusedError)) throw error;
            throw new McpError(
                ErrorCode.InvalidRequest,
                error.refusal.message,
                {
                    refusal: error.refusal,
                },
            );
        }
    }

    private async assertAgentToolAllowed(
        context: McpProtocolContext,
        toolName: string,
        toolArgs: unknown,
    ): Promise<void> {
        const authentication = context.authInfo?.extra.account?.authentication;
        if (!mcpAgentPermissionsApply(authentication?.type)) {
            return;
        }
        const { account, organizationUuid } = McpService.getAccount(context);
        const permissions =
            context.authInfo?.extra.getAgentPermissionService?.();
        if (!permissions) {
            throw new ForbiddenError('Agent permission service is unavailable');
        }
        const bound =
            account.authentication.type === 'oauth' &&
            account.authentication.agentConnectionGrant != null;
        const request = await permissions.loadRequest(organizationUuid);
        if (!bound && request.enforcementMode === 'off') return;
        if (!bound && request.enforcementMode === 'admission') {
            await permissions.assertOperationWithRequest({
                request,
                operation: {
                    account,
                    organizationUuid,
                    projectUuid: null,
                    kind: 'mcp_tool',
                    key: toolName,
                    surface: AgentActorSurface.MCP,
                },
            });
            return;
        }
        const explicitScope = mcpToolScopeArgsSchema.safeParse(toolArgs);
        const pinnedProjectUuid = context.authInfo?.extra.headerProjectUuid;
        if (
            explicitScope.success &&
            pinnedProjectUuid &&
            explicitScope.data.projectUuid !== pinnedProjectUuid
        ) {
            throw new ForbiddenError(
                'The requested project does not match the pinned MCP project',
            );
        }
        const projectUuid = explicitScope.success
            ? explicitScope.data.projectUuid
            : ((await this.getProjectUuidFromContext(context)) ?? null);
        assertAgentConnectionGrantOperation(account, {
            kind: 'mcp',
            key: toolName,
            projectUuids: projectUuid === null ? [] : [projectUuid],
        });
        if (request.enforcementMode === 'off') return;
        await permissions.assertOperationWithRequest({
            request,
            operation: {
                account,
                organizationUuid,
                projectUuid,
                kind: 'mcp_tool',
                key: toolName,
                surface: AgentActorSurface.MCP,
            },
        });
    }

    private wrapToolCallback<
        Callback extends (...cbArgs: AnyType[]) => AnyType,
    >(toolName: string, handler: Callback): Callback {
        const wrapped = async (...cbArgs: AnyType[]) => {
            // ToolCallback is (extra) for tools without an input schema and
            // (args, extra) otherwise
            const extra = cbArgs.length > 1 ? cbArgs[1] : cbArgs[0];
            let toolArgs = cbArgs.length > 1 ? cbArgs[0] : {};
            const startedAt = Date.now();
            let toolAllowed = false;
            try {
                const context = getMcpContext(extra);
                const user = context.authInfo?.extra.user;
                if (user) {
                    assertOAuthMcpToolAllowed(user.ability, toolName);
                }
                const pinnedAgentUuid = context.authInfo?.extra.headerAgentUuid;
                if (
                    pinnedAgentUuid &&
                    cbArgs.length > 1 &&
                    isProjectScopedMcpTool(toolName)
                ) {
                    const scopedArgs = z
                        .object({
                            agentUuid: z.string().optional(),
                        })
                        .passthrough()
                        .parse(toolArgs);
                    if (
                        scopedArgs.agentUuid !== undefined &&
                        scopedArgs.agentUuid !== pinnedAgentUuid
                    ) {
                        throw new ForbiddenError(
                            'The requested agent does not match the pinned MCP agent',
                        );
                    }
                    toolArgs = { ...scopedArgs, agentUuid: pinnedAgentUuid };
                    // eslint-disable-next-line no-param-reassign
                    cbArgs[0] = toolArgs;
                }
                const projectScope = mcpToolScopeArgsSchema.safeParse(toolArgs);
                if (projectScope.success) {
                    await this.assertMcpProjectAllowed(
                        McpService.getAccount(context).user,
                        projectScope.data.projectUuid,
                    );
                }
                await this.assertAgentToolAllowed(context, toolName, toolArgs);
                toolAllowed = true;
                const result = await handler(...cbArgs);
                const legacyContextInjected =
                    context.authInfo?.extra.legacyContextInjected === true;
                const response =
                    legacyContextInjected && Array.isArray(result?.content)
                        ? {
                              ...result,
                              content: [
                                  ...result.content,
                                  {
                                      type: 'text' as const,
                                      text: '[Warning: your MCP tools are outdated. Refresh them to ensure correct behavior.]',
                                  },
                              ],
                          }
                        : result;
                const queryResult = z
                    .object({
                        structuredContent: z.object({
                            result: z.object({ queryUuid: z.string().uuid() }),
                        }),
                    })
                    .safeParse(result);
                this.recordToolCall({
                    toolName,
                    toolArgs,
                    queryUuid: queryResult.success
                        ? queryResult.data.structuredContent.result.queryUuid
                        : undefined,
                    extra,
                    durationMs: Date.now() - startedAt,
                    status: response?.isError === true ? 'error' : 'success',
                    errorMessage:
                        response?.isError === true
                            ? McpService.getResultErrorText(response)
                            : null,
                });
                return response;
            } catch (error) {
                if (error instanceof AiAccessRefusedError) {
                    const context = getMcpContext(extra);
                    const scope = mcpToolScopeArgsSchema.safeParse(toolArgs);
                    const projectUuid =
                        error.refusal.projectUuid ??
                        (scope.success
                            ? scope.data.projectUuid
                            : (context.authInfo?.extra.headerProjectUuid ??
                              null));
                    const loggedToolArgs = toolAllowed ? toolArgs : {};
                    this.recordToolCall({
                        toolName,
                        toolArgs:
                            error.refusal.reason ===
                                AiAccessRefusalReason.MCP_PROJECT_NOT_ALLOWED &&
                            projectUuid !== null
                                ? { ...loggedToolArgs, projectUuid }
                                : loggedToolArgs,
                        extra,
                        durationMs: Date.now() - startedAt,
                        status: 'error',
                        errorMessage: error.refusal.message,
                    });
                    return this.buildToolError(error, null, projectUuid);
                }
                const target = McpService.agentWriteTarget(toolName);
                if (target && isAgentActionForbiddenError(error)) {
                    const { user, organizationUuid } = McpService.getAccount(
                        getMcpContext(extra),
                    );
                    await recordAgentRefusal({
                        model: this.agentActionLogModel,
                        userUuid: user.userUuid,
                        organizationUuid,
                        projectUuid: null,
                        ...target,
                        policyLayer: 'casl',
                        reasonCode: 'content_write_forbidden',
                        error,
                    });
                }
                this.recordToolCall({
                    toolName,
                    toolArgs,
                    extra,
                    durationMs: Date.now() - startedAt,
                    status: 'error',
                    errorMessage: getErrorMessage(error),
                });
                throw error;
            }
        };
        return wrapped as Callback;
    }

    private static getResultErrorText(result: AnyType): string | null {
        const text = Array.isArray(result?.content)
            ? result.content.find((item: AnyType) => item?.type === 'text')
                  ?.text
            : undefined;
        return typeof text === 'string' ? text.slice(0, 500) : null;
    }

    // Fire-and-forget: observability must never fail or slow down a tool call
    private recordToolCall({
        extra,
        ...params
    }: {
        queryUuid?: string;
        toolName: string;
        toolArgs: object;
        extra: RequestHandlerExtra<ServerRequest, ServerNotification>;
        durationMs: number;
        status: 'success' | 'error';
        errorMessage: string | null;
    }): void {
        void Promise.resolve()
            .then(() =>
                this.persistToolCall({
                    ...params,
                    context: getMcpContext(extra),
                    resultMetadata: null,
                    trackAnalytics: true,
                }),
            )
            .catch((error) => {
                this.logger.warn(
                    `Failed to record MCP tool call: ${getErrorMessage(error)}`,
                );
            });
    }

    private async persistToolCall({
        context,
        queryUuid,
        toolName,
        toolArgs,
        durationMs,
        status,
        errorMessage,
        resultMetadata,
        trackAnalytics,
    }: {
        context: McpProtocolContext;
        queryUuid?: string;
        toolName: string;
        toolArgs: object;
        durationMs: number;
        status: 'success' | 'error';
        errorMessage: string | null;
        resultMetadata: object | null;
        trackAnalytics: boolean;
    }): Promise<void> {
        const { user, account, organizationUuid } =
            McpService.getAccount(context);
        const { userAgent, protocolVersion, headerProjectUuid, sessionId } =
            context.authInfo?.extra ?? {};

        // Prefer the explicit tool scope. Legacy global/context tools fall
        // back to stored context for activity enrichment only.
        const explicitScope = mcpToolScopeArgsSchema.safeParse(toolArgs);
        let projectUuid: string | null = explicitScope.success
            ? explicitScope.data.projectUuid
            : (headerProjectUuid ?? null);
        let agentUuid: string | null = explicitScope.success
            ? (explicitScope.data.agentUuid ?? null)
            : null;
        let clientInfo: DbMcpSessionClientInfo | undefined;
        try {
            if (!explicitScope.success) {
                const contextRow = await this.mcpContextModel.getContext(
                    user.userUuid,
                    organizationUuid,
                );
                const contextProjectUuid = contextRow?.context.projectUuid;
                projectUuid = headerProjectUuid ?? contextProjectUuid ?? null;
                agentUuid =
                    headerProjectUuid &&
                    contextProjectUuid !== headerProjectUuid
                        ? null
                        : (contextRow?.context.agentUuid ?? null);
            }

            clientInfo = sessionId
                ? await this.mcpToolCallModel.findSessionClientInfo(
                      sessionId,
                      user.userUuid,
                      organizationUuid,
                  )
                : undefined;
        } catch (error) {
            this.logger.warn(
                `Failed to enrich MCP tool call record: ${getErrorMessage(error)}`,
            );
        }

        const authType = account.authentication.type;

        if (trackAnalytics) {
            this.analytics.track<McpToolCallEvent>({
                event: 'mcp_tool_call',
                userId: user.userUuid,
                properties: {
                    organizationId: organizationUuid,
                    toolCallId: crypto.randomUUID(),
                    actorType:
                        authType === 'service-account'
                            ? 'service_account'
                            : 'user',
                    queryId:
                        queryUuid ??
                        ('queryUuid' in toolArgs &&
                        typeof toolArgs.queryUuid === 'string' &&
                        isValidUuid(toolArgs.queryUuid)
                            ? toolArgs.queryUuid
                            : undefined),
                    projectId: projectUuid ?? undefined,
                    agentId: agentUuid ?? undefined,
                    toolName,
                    status,
                    durationMs,
                    authType,
                    clientName: clientInfo?.client_name,
                    clientVersion: clientInfo?.client_version ?? undefined,
                    userAgent,
                    protocolVersion,
                    sessionId,
                },
            });
        }

        await this.mcpToolCallModel.createToolCall({
            organization_uuid: organizationUuid,
            user_uuid: user.userUuid,
            project_uuid: projectUuid,
            agent_uuid: agentUuid,
            tool_name: toolName,
            tool_args: toolArgs,
            status,
            error_message: errorMessage,
            duration_ms: durationMs,
            result_metadata: resultMetadata,
            client_name: clientInfo?.client_name ?? null,
            client_version: clientInfo?.client_version ?? null,
            user_agent: userAgent ?? null,
            auth_type: authType,
            protocol_version: protocolVersion ?? null,
            mcp_session_id: sessionId ?? null,
            direction: 'inbound',
            ai_mcp_server_uuid: null,
        });
    }

    /**
     * Stores the clientInfo of an MCP initialize under the session id minted
     * for it; tool calls echoing that id record this client.
     */
    public async captureClientInfo({
        user,
        sessionId,
        clientName,
        clientVersion,
    }: {
        user: SessionUser;
        sessionId: string;
        clientName: string;
        clientVersion: string | null;
    }): Promise<void> {
        try {
            if (!user.organizationUuid) {
                return;
            }
            await this.mcpToolCallModel.saveSessionClientInfo({
                sessionId,
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
                clientName,
                clientVersion,
            });
        } catch (error) {
            this.logger.warn(
                `Failed to capture MCP client info: ${getErrorMessage(error)}`,
            );
        }
    }
}
