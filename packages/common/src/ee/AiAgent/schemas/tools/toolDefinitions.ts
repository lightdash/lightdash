import { z } from 'zod';
import { aiDeepResearchReportInputSchema } from '../../../aiDeepResearch/markdown';
import { AI_DEEP_RESEARCH_MAX_WORKERS } from '../../../aiDeepResearch/types';
import {
    aiDeepResearchWorkerFindingsInputSchema,
    aiDeepResearchWorkerTaskInputSchema,
} from '../../../aiDeepResearch/workers';
import {
    MCP_TOOL_GET_AI_WRITEBACK_STATUS_DESCRIPTION,
    MCP_TOOL_RUN_AI_WRITEBACK_DESCRIPTION,
    mcpGetAiWritebackStatusArgsSchema,
    mcpGetAiWritebackStatusStructuredOutputSchema,
    mcpRunAiWritebackArgsSchema,
    mcpRunAiWritebackStructuredOutputSchema,
} from '../../../aiWriteback/types';
import { createAgentInputSchema } from '../agentInputSchema';
import {
    defineTool,
    modelGuidanceSourceByRuntime,
    type AgentToolView,
    type McpToolAnnotations,
    type ToolDefinitionInstance,
    type ToolDefinitionWithMcpOutput,
    type ToolDefinitionWithoutMcpOutput,
    type ToolDescriptionContext,
} from '../defineTool';
import {
    toolRunQueryExpressionArgsSchema,
    toolRunQueryExpressionArgsSchemaV2Mcp,
    toolRunQueryExpressionArgsSchemaV2RejectingMerge,
    type toolRunQueryExpressionArgsSchemaV2FormulaOnly,
} from '../filterExpressions';
import { MCP_FILTER_EXPRESSION_SKILL_INSTRUCTION } from '../filterExpressions/mcpGuidance';
import { structuredToolOutputSchema } from '../outputMetadata';
import {
    DOCUMENT_CREATE_CONTENT_DESCRIPTION,
    DOCUMENT_EDIT_CONTENT_DESCRIPTION,
    documentCreateContentArgsSchema,
    documentEditContentArgsSchema,
    MCP_CREATE_CONTENT_DESCRIPTION,
    MCP_EDIT_CONTENT_DESCRIPTION,
    MCP_READ_CONTENT_DESCRIPTION,
    mcpCreateContentArgsSchema,
    mcpEditContentArgsSchema,
    mcpReadContentArgsSchema,
} from './mcpDocumentContent';
import {
    MCP_TOOL_LIST_EXPLORES_DESCRIPTION,
    mcpToolListExploresArgsSchema,
} from './mcpToolListExploresArgs';
import {
    TOOL_ANALYZE_FIELD_IMPACT_DESCRIPTION,
    toolAnalyzeFieldImpactArgsSchema,
    toolAnalyzeFieldImpactOutputSchema,
} from './toolAnalyzeFieldImpactArgs';
import {
    ASK_USER_TOOL_NAME,
    TOOL_ASK_USER_DESCRIPTION,
    toolAskUserArgsSchema,
    toolAskUserOutputSchema,
} from './toolAskUserArgs';
import {
    TOOL_LIST_SKILLS_DESCRIPTION,
    TOOL_LOAD_SKILL_DESCRIPTION_MCP,
    TOOL_LOAD_SKILL_RESOURCE_DESCRIPTION,
    toolListSkillsArgsSchema,
    toolListSkillsOutputSchema,
    toolLoadSkillMcpArgsSchema,
    toolLoadSkillOutputSchemaMcp,
    toolLoadSkillResourceArgsSchema,
    toolLoadSkillResourceOutputSchema,
} from './toolBuiltInSkillArgs';
import {
    TOOL_CLOSE_PULL_REQUEST_DESCRIPTION,
    toolClosePullRequestArgsSchema,
    toolClosePullRequestOutputSchema,
} from './toolClosePullRequestArgs';
import {
    MCP_TOOL_QUERY_DESCRIPTION,
    mcpQueryStructuredOutputSchema,
    TOOL_COMPOSER_QUERIES_DESCRIPTION,
    toolComposerQueriesArgsSchema,
    toolComposerQueriesOutputSchema,
} from './toolComposerQueryArgs';
import {
    TOOL_CREATE_CONTENT_DESCRIPTION,
    toolCreateContentArgsSchema,
    toolCreateContentOutputSchema,
} from './toolCreateContentArgs';
import {
    MCP_TOOL_CREATE_CUSTOM_CHART_TYPE_DESCRIPTION,
    mcpCreateCustomChartTypeArgsSchema,
    mcpCustomChartTypeBuildStartedOutputSchema,
} from './toolCreateCustomChartTypeArgs';
import {
    TOOL_CREATE_SCHEDULED_DELIVERY_DESCRIPTION,
    toolCreateScheduledDeliveryArgsSchema,
    toolCreateScheduledDeliveryOutputSchema,
} from './toolCreateScheduledDeliveryArgs';
import {
    TOOL_DASHBOARD_V2_DESCRIPTION,
    toolDashboardV2ArgsSchema,
    toolDashboardV2OutputSchema,
} from './toolDashboardV2Args';
import {
    TOOL_DESCRIBE_WAREHOUSE_TABLE_DESCRIPTION,
    toolDescribeWarehouseTableArgsSchema,
    toolDescribeWarehouseTableOutputSchema,
} from './toolDescribeWarehouseTableArgs';
import {
    DISCOVER_FIELDS_DESCRIPTION,
    discoverFieldsInputSchema,
    toolDiscoverFieldsOutputSchema,
} from './toolDiscoverFieldsArgs';
import {
    TOOL_DISCOVER_REPOS_DESCRIPTION,
    toolDiscoverReposArgsSchema,
    toolDiscoverReposOutputSchema,
} from './toolDiscoverReposArgs';
import {
    TOOL_EDIT_CONTENT_DESCRIPTION,
    toolEditContentArgsSchema,
    toolEditContentOutputSchema,
} from './toolEditContentArgs';
import {
    TOOL_EDIT_DBT_PROJECT_DESCRIPTION,
    TOOL_WRITE_DESCRIPTION,
    toolEditDbtProjectArgsSchema,
    toolEditDbtProjectOutputSchema,
    toolWriteArgsSchema,
} from './toolEditDbtProjectArgs';
import {
    TOOL_EDIT_PROJECT_CONTEXT_DESCRIPTION,
    toolEditProjectContextArgsSchema,
    toolEditProjectContextOutputSchema,
} from './toolEditProjectContextArgs';
import {
    TOOL_EXPLORE_REPO_DESCRIPTION,
    toolExploreRepoArgsSchema,
    toolExploreRepoOutputSchema,
} from './toolExploreRepoArgs';
import {
    TOOL_FIND_CHARTS_DESCRIPTION,
    toolFindChartsArgsSchema,
    toolFindChartsOutputSchema,
} from './toolFindChartsArgs';
import {
    TOOL_FIND_CONTENT_DESCRIPTION,
    toolFindContentArgsSchema,
    toolFindContentOutputSchema,
} from './toolFindContentArgs';
import {
    TOOL_FIND_CUSTOM_CHART_TYPES_DESCRIPTION,
    toolFindCustomChartTypesArgsSchema,
    toolFindCustomChartTypesOutputSchema,
} from './toolFindCustomChartTypesArgs';
import {
    MCP_TOOL_FIND_CUSTOM_CHART_TYPES_DESCRIPTION,
    mcpFindCustomChartTypesArgsSchema,
    mcpFindCustomChartTypesOutputSchema,
} from './toolFindCustomChartTypesMcpArgs';
import {
    TOOL_FIND_DASHBOARDS_DESCRIPTION,
    toolFindDashboardsArgsSchema,
    toolFindDashboardsOutputSchema,
} from './toolFindDashboardsArgs';
import {
    TOOL_FIND_EXPLORES_DESCRIPTION,
    toolFindExploresArgsSchemaV3,
    toolFindExploresOutputSchema,
} from './toolFindExploresArgs';
import {
    TOOL_FIND_FIELDS_DESCRIPTION,
    toolFindFieldsArgsSchema,
    toolFindFieldsOutputSchema,
} from './toolFindFieldsArgs';
import {
    MCP_TOOL_GENERATE_DATA_APP_DESCRIPTION,
    mcpDataAppBuildStartedOutputSchema,
    TOOL_GENERATE_DATA_APP_DESCRIPTION,
    toolGenerateDataAppArgsSchema,
    toolGenerateDataAppOutputSchema,
} from './toolGenerateDataAppArgs';
import {
    mcpGenerateHashesStructuredOutputSchema,
    TOOL_GENERATE_HASHES_DESCRIPTION,
    toolGenerateHashesArgsSchema,
    toolGenerateHashesOutputSchema,
} from './toolGenerateHashesArgs';
import {
    TOOL_GENERATE_UUIDS_DESCRIPTION,
    toolGenerateUuidsArgsSchema,
    toolGenerateUuidsOutputSchema,
} from './toolGenerateUuidsArgs';
import {
    TOOL_GET_DASHBOARD_CHARTS_DESCRIPTION,
    toolGetDashboardChartsArgsSchema,
    toolGetDashboardChartsOutputSchema,
} from './toolGetDashboardChartsArgs';
import {
    MCP_TOOL_GET_DATA_APP_BUILD_STATUS_DESCRIPTION,
    mcpGetDataAppBuildStatusArgsSchema,
    mcpGetDataAppBuildStatusStructuredOutputSchema,
} from './toolGetDataAppBuildStatusArgs';
import {
    TOOL_GET_KNOWLEDGE_DOCUMENT_CONTENT_DESCRIPTION,
    toolGetKnowledgeDocumentContentArgsSchema,
    toolGetKnowledgeDocumentContentOutputSchema,
} from './toolGetKnowledgeDocumentContentArgs';
import {
    GET_METADATA_DESCRIPTION,
    getMetadataInputSchema,
    getMetadataResultSchema,
    toolGetMetadataOutputSchema,
} from './toolGetMetadataArgs';
import {
    TOOL_GET_PROJECT_INFO_DESCRIPTION,
    toolGetProjectInfoArgsSchema,
    toolGetProjectInfoOutputSchema,
} from './toolGetProjectInfoArgs';
import {
    TOOL_GET_PULL_REQUEST_DIFF_DESCRIPTION,
    toolGetPullRequestDiffArgsSchema,
    toolGetPullRequestDiffOutputSchema,
} from './toolGetPullRequestDiffArgs';
import {
    TOOL_GET_QUERY_RESULT_DESCRIPTION,
    toolGetQueryResultArgsSchema,
} from './toolGetQueryResultArgs';
import {
    GREP_FIELDS_DESCRIPTION,
    grepFieldsInputSchema,
    grepFieldsResultSchema,
    toolGrepFieldsOutputSchema,
} from './toolGrepFieldsArgs';
import {
    TOOL_GREP_WAREHOUSE_COLUMNS_DESCRIPTION,
    toolGrepWarehouseColumnsArgsSchema,
    toolGrepWarehouseColumnsOutputSchema,
} from './toolGrepWarehouseColumnsArgs';
import {
    MCP_TOOL_ITERATE_CUSTOM_CHART_TYPE_DESCRIPTION,
    mcpIterateCustomChartTypeArgsSchema,
} from './toolIterateCustomChartTypeArgs';
import {
    MCP_TOOL_ITERATE_DATA_APP_DESCRIPTION,
    TOOL_ITERATE_DATA_APP_DESCRIPTION,
    toolIterateDataAppArgsSchema,
    toolIterateDataAppOutputSchema,
} from './toolIterateDataAppArgs';
import {
    TOOL_LIST_CONTENT_DESCRIPTION,
    toolListContentArgsSchema,
    toolListContentOutputSchema,
} from './toolListContentArgs';
import {
    MCP_TOOL_LIST_CUSTOM_CHART_TYPES_DESCRIPTION,
    mcpListCustomChartTypesArgsSchema,
    mcpListCustomChartTypesOutputSchema,
} from './toolListCustomChartTypesMcpArgs';
import {
    MCP_TOOL_LIST_DATA_APP_CONNECTIONS_DESCRIPTION,
    mcpListDataAppConnectionsStructuredOutputSchema,
    TOOL_LIST_DATA_APP_CONNECTIONS_DESCRIPTION,
    toolListDataAppConnectionsArgsSchema,
    toolListDataAppConnectionsOutputSchema,
} from './toolListDataAppConnectionsArgs';
import {
    MCP_TOOL_LIST_DATA_APP_THEMES_DESCRIPTION,
    mcpListDataAppThemesStructuredOutputSchema,
    TOOL_LIST_DATA_APP_THEMES_DESCRIPTION,
    toolListDataAppThemesArgsSchema,
    toolListDataAppThemesOutputSchema,
} from './toolListDataAppThemesArgs';
import {
    TOOL_LIST_KNOWLEDGE_DOCUMENTS_DESCRIPTION,
    toolListKnowledgeDocumentsArgsSchema,
    toolListKnowledgeDocumentsOutputSchema,
} from './toolListKnowledgeDocumentsArgs';
import {
    TOOL_LIST_PROJECTS_DESCRIPTION,
    toolListProjectsArgsSchema,
    toolListProjectsOutputSchema,
} from './toolListProjectsArgs';
import {
    TOOL_LIST_WAREHOUSE_TABLES_DESCRIPTION,
    toolListWarehouseTablesArgsSchema,
    toolListWarehouseTablesOutputSchema,
} from './toolListWarehouseTablesArgs';
import {
    TOOL_LIST_WORKSTREAMS_DESCRIPTION,
    toolListWorkstreamsArgsSchema,
    toolListWorkstreamsOutputSchema,
} from './toolListWorkstreamsArgs';
import {
    TOOL_LOAD_MCP_TOOLS_DESCRIPTION,
    toolLoadMcpToolsArgsSchema,
    toolLoadMcpToolsOutputSchema,
} from './toolLoadMcpToolsArgs';
import {
    TOOL_LOAD_PROJECT_CONTEXT_DESCRIPTION,
    toolLoadProjectContextArgsSchema,
    toolLoadProjectContextOutputSchema,
} from './toolLoadProjectContextArgs';
import {
    TOOL_LOAD_SKILL_DESCRIPTION,
    toolLoadSkillArgsSchema,
    toolLoadSkillOutputSchema,
} from './toolLoadSkillArgs';
import {
    NAVIGATE_TO_TOOL_NAME,
    READ_PAGE_TOOL_NAME,
    SET_DASHBOARD_FILTERS_TOOL_NAME,
    TOOL_NAVIGATE_TO_DESCRIPTION,
    TOOL_READ_PAGE_DESCRIPTION,
    TOOL_SET_DASHBOARD_FILTERS_DESCRIPTION,
    toolNavigateToArgsSchema,
    toolPageOutputSchema,
    toolReadPageArgsSchema,
    toolSetDashboardFiltersArgsSchema,
} from './toolPageArgs';
import {
    mcpGetQueryResultStructuredOutputSchema,
    mcpRenderChartStructuredOutputSchema,
    mcpRunMetricQueryStructuredOutputSchema,
    mcpRunSqlStructuredOutputSchema,
} from './toolQueryResultSchemas';
import {
    TOOL_READ_DESCRIPTION,
    toolReadArgsSchema,
    toolReadOutputSchema,
} from './toolReadArgs';
import {
    TOOL_READ_ATTACHMENTS_DESCRIPTION,
    toolReadAttachmentsArgsSchema,
    toolReadAttachmentsOutputSchema,
} from './toolReadAttachmentsArgs';
import {
    TOOL_READ_CONTENT_DESCRIPTION,
    toolReadContentArgsSchema,
    toolReadContentOutputSchema,
} from './toolReadContentArgs';
import {
    TOOL_READ_PINNED_THREAD_DESCRIPTION,
    toolReadPinnedThreadArgsSchema,
    toolReadPinnedThreadOutputSchema,
} from './toolReadPinnedThreadArgs';
import {
    mcpRenderChartComposerStructuredOutputSchema,
    TOOL_RENDER_CHART_COMPOSER_DESCRIPTION,
    toolRenderChartComposerArgsSchema,
    toolRenderChartComposerArgsSchemaTransformed,
} from './toolRenderChartNodeArgs';
import {
    TOOL_RESOLVE_URL_DESCRIPTION,
    toolResolveUrlArgsSchema,
    toolResolveUrlOutputSchema,
} from './toolResolveUrlArgs';
import {
    TOOL_RUN_CONTENT_QUERY_DESCRIPTION,
    toolRunContentQueryArgsSchema,
    toolRunContentQueryOutputSchema,
} from './toolRunContentQueryArgs';
import {
    TOOL_RUN_METRIC_QUERY_DESCRIPTION,
    toolRunMetricQueryArgsSchema,
    toolRunMetricQueryOutputSchema,
} from './toolRunMetricQueryArgs';
import {
    TOOL_RENDER_CHART_DESCRIPTION,
    TOOL_RUN_QUERY_DESCRIPTION,
    toolRenderChartArgsSchema,
    toolRenderChartArgsSchemaTransformed,
    toolRunQueryArgsSchema,
    toolRunQueryArgsSchemaTransformed,
    toolRunQueryArgsSchemaV2Mcp,
    toolRunQueryArgsSchemaV2RejectingMerge,
    toolRunQueryArgsSchemaV2Transformed,
    toolRunQueryOutputSchema,
    type toolRunQueryArgsSchemaV2FormulaOnly,
} from './toolRunQueryArgs';
import {
    TOOL_RUN_SAVED_CHART_DESCRIPTION,
    toolRunSavedChartArgsSchema,
    toolRunSavedChartOutputSchema,
} from './toolRunSavedChartArgs';
import {
    buildAgentRunSqlDescription,
    buildRunSqlDescription,
    DEFAULT_RUN_SQL_LIMIT,
    DEFAULT_RUN_SQL_MAX_LIMIT,
    toolRunSqlArgsSchema,
    toolRunSqlOutputSchema,
} from './toolRunSqlArgs';
import {
    TOOL_SEARCH_FIELD_VALUES_DESCRIPTION,
    TOOL_SEARCH_FIELD_VALUES_FILTER_EXPRESSION_DESCRIPTION,
    toolSearchFieldValuesArgsSchema,
    toolSearchFieldValuesExpressionArgsSchema,
    toolSearchFieldValuesOutputSchema,
} from './toolSearchFieldValuesArgs';
import {
    TOOL_SEARCH_SEMANTIC_LAYER_DESCRIPTION,
    toolSearchSemanticLayerArgsSchema,
    toolSearchSemanticLayerOutputSchema,
} from './toolSearchSemanticLayerArgs';
import {
    TOOL_DRAFT_PROJECT_CONTEXT_DESCRIPTION,
    TOOL_PROPOSE_SEMANTIC_LAYER_CHANGE_DESCRIPTION,
    TOOL_READ_SEMANTIC_MODEL_DESCRIPTION,
    toolDraftProjectContextArgsSchema,
    toolDraftProjectContextOutputSchema,
    toolListChangesArgsSchema,
    toolListChangesOutputSchema,
    toolProposeSemanticLayerChangeArgsSchema,
    toolProposeSemanticLayerChangeOutputSchema,
    toolReadSemanticModelArgsSchema,
    toolReadSemanticModelOutputSchema,
} from './toolSemanticStudioArgs';
import {
    TOOL_SYNC_DBT_PROJECT_DESCRIPTION,
    toolSyncDbtProjectArgsSchema,
    toolSyncDbtProjectOutputSchema,
} from './toolSyncDbtProjectArgs';
import {
    TOOL_UPDATE_USER_NAME_DESCRIPTION,
    toolUpdateUserNameArgsSchema,
    toolUpdateUserNameOutputSchema,
} from './toolUpdateUserNameArgs';
import {
    TOOL_VERIFY_DESCRIPTION,
    toolVerifyArgsSchema,
    toolVerifyOutputSchema,
} from './toolVerifyArgs';
import {
    TOOL_VISUALIZE_DESCRIPTION,
    toolVisualizeArgsSchema,
    toolVisualizeOutputSchema,
} from './toolVisualizeArgs';

const readOnlyAnnotations: McpToolAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
};

// Every tool that writes user data declares destructiveHint so hosts ask
// before running it; the directory review requires one of the two hints.
const writeAnnotations: McpToolAnnotations = {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
};

// Only changes the session's active project or agent, never user data.
const contextWriteAnnotations: McpToolAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
};

const externalWriteAnnotations: McpToolAnnotations = {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
};

const emptyInputSchema = z.object({});

const mcpGetContextOutputSchema = z.object({
    activeProject: z
        .object({
            projectUuid: z.string(),
            projectName: z.string(),
            type: z.string(),
            isPinned: z.boolean(),
            selectedTags: z.array(z.string()).nullable(),
            timezone: z
                .string()
                .nullable()
                .describe(
                    'Project time zone (IANA name or UTC offset) that date-only filter values on timestamp fields are read in; null means UTC.',
                ),
        })
        .nullable(),
    activeAgent: z
        .object({
            agentUuid: z.string(),
            agentName: z.string(),
            projectUuid: z.string(),
        })
        .nullable(),
    availableProjects: z.array(
        z.object({
            projectUuid: z.string(),
            name: z.string(),
            type: z.string(),
            expiresAt: z.string().nullable(),
            availableAgents: z.array(
                z.object({
                    agentUuid: z.string(),
                    name: z.string(),
                    description: z.string().nullable(),
                    tags: z.array(z.string()).nullable(),
                }),
            ),
        }),
    ),
});

const routeAgentArgsSchema = z.object({
    prompt: z.string(),
    projectUuid: z.string().optional(),
});

const routeAgentStructuredOutputSchema = z.object({
    agentUuid: z.string(),
    agentName: z.string(),
    agentDescription: z.string().nullable(),
    agentTags: z.array(z.string()).nullable(),
    agentSpaceAccess: z.array(z.string()),
    agentProjectUuid: z.string(),
    explores: z.array(z.string()),
    instruction: z.string().nullable(),
    confidence: z.enum(['high', 'medium', 'low']),
    reasoning: z.string(),
    candidates: z.array(
        z.object({
            agentUuid: z.string(),
            name: z.string(),
            description: z.string().nullable(),
        }),
    ),
});

/** @deprecated Legacy agent tool kept for historical tool calls. */
export const findExploresToolDefinition: ToolDefinitionWithoutMcpOutput<
    'findExplores',
    typeof toolFindExploresArgsSchemaV3,
    typeof toolFindExploresArgsSchemaV3,
    typeof toolFindExploresOutputSchema
> = defineTool({
    name: 'findExplores',
    title: 'Find explores',
    description: TOOL_FIND_EXPLORES_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolFindExploresArgsSchemaV3,
    agent: { outputSchema: toolFindExploresOutputSchema },
});

export const findCustomChartTypesToolDefinition: ToolDefinitionWithoutMcpOutput<
    'findCustomChartTypes',
    typeof toolFindCustomChartTypesArgsSchema,
    typeof toolFindCustomChartTypesArgsSchema,
    typeof toolFindCustomChartTypesOutputSchema
> = defineTool({
    name: 'findCustomChartTypes',
    title: 'Find custom chart types',
    description: TOOL_FIND_CUSTOM_CHART_TYPES_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolFindCustomChartTypesArgsSchema,
    agent: { outputSchema: toolFindCustomChartTypesOutputSchema },
});

/** @deprecated Legacy agent tool kept for historical tool calls. */
export const findFieldsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'findFields',
    typeof toolFindFieldsArgsSchema,
    typeof toolFindFieldsArgsSchema,
    typeof toolFindFieldsOutputSchema
> = defineTool({
    name: 'findFields',
    title: 'Find fields',
    description: TOOL_FIND_FIELDS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolFindFieldsArgsSchema,
    agent: { outputSchema: toolFindFieldsOutputSchema },
});

export const searchSemanticLayerToolDefinition: ToolDefinitionWithoutMcpOutput<
    'searchSemanticLayer',
    typeof toolSearchSemanticLayerArgsSchema,
    typeof toolSearchSemanticLayerArgsSchema,
    typeof toolSearchSemanticLayerOutputSchema
> = defineTool({
    name: 'searchSemanticLayer',
    title: 'Search semantic layer',
    description: TOOL_SEARCH_SEMANTIC_LAYER_DESCRIPTION,
    // Agent-only for now: exposed on the agent ToolSet but not on the MCP
    // surface.
    availability: ['agent'],
    inputSchema: toolSearchSemanticLayerArgsSchema,
    agent: { outputSchema: toolSearchSemanticLayerOutputSchema },
});

export const analyzeFieldImpactToolDefinition: ToolDefinitionWithoutMcpOutput<
    'analyzeFieldImpact',
    typeof toolAnalyzeFieldImpactArgsSchema,
    typeof toolAnalyzeFieldImpactArgsSchema,
    typeof toolAnalyzeFieldImpactOutputSchema
> = defineTool({
    name: 'analyzeFieldImpact',
    title: 'Analyze field impact',
    description: TOOL_ANALYZE_FIELD_IMPACT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolAnalyzeFieldImpactArgsSchema,
    agent: { outputSchema: toolAnalyzeFieldImpactOutputSchema },
});

export const findContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'findContent',
    typeof toolFindContentArgsSchema,
    typeof toolFindContentArgsSchema,
    typeof toolFindContentOutputSchema
> = defineTool({
    name: 'findContent',
    title: 'Find content',
    description: TOOL_FIND_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolFindContentArgsSchema,
    agent: { outputSchema: toolFindContentOutputSchema },
    mcp: { annotations: readOnlyAnnotations },
});

export const searchFieldValuesToolDefinition: ToolDefinitionWithoutMcpOutput<
    'searchFieldValues',
    typeof toolSearchFieldValuesArgsSchema,
    typeof toolSearchFieldValuesArgsSchema,
    typeof toolSearchFieldValuesOutputSchema
> = defineTool({
    name: 'searchFieldValues',
    title: 'Search field values',
    description: TOOL_SEARCH_FIELD_VALUES_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolSearchFieldValuesArgsSchema,
    agent: { outputSchema: toolSearchFieldValuesOutputSchema },
    mcp: { annotations: readOnlyAnnotations },
});

export const searchFieldValuesFilterExpressionToolDefinition: ToolDefinitionWithoutMcpOutput<
    'searchFieldValues',
    typeof toolSearchFieldValuesExpressionArgsSchema,
    typeof toolSearchFieldValuesExpressionArgsSchema,
    typeof toolSearchFieldValuesOutputSchema
> = defineTool({
    name: 'searchFieldValues',
    title: 'Search field values',
    description: TOOL_SEARCH_FIELD_VALUES_FILTER_EXPRESSION_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolSearchFieldValuesExpressionArgsSchema,
    agent: { outputSchema: toolSearchFieldValuesOutputSchema },
    mcp: { annotations: readOnlyAnnotations },
});

export const generateVisualizationToolDefinition: ToolDefinitionWithoutMcpOutput<
    'generateVisualization',
    typeof toolRunQueryArgsSchema,
    typeof toolRunQueryArgsSchemaTransformed,
    typeof toolRunQueryOutputSchema
> = defineTool({
    name: 'generateVisualization',
    title: 'Generate visualization',
    description: TOOL_RUN_QUERY_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolRunQueryArgsSchema,
    inputSchemaTransformed: toolRunQueryArgsSchemaTransformed,
    agent: { outputSchema: toolRunQueryOutputSchema },
});

const queryFilterGuidanceByRuntime = {
    agent: `Filter expressions use \`<fieldId> <operator>[=<value>...]\`. The input schema defines category placement and nullability; for supported operators, quoting, arity, connectors, and examples, follow ${modelGuidanceSourceByRuntime.agent}.`,
    mcp: `Filter expressions use \`<fieldId> <operator>[=<value>...]\`. The input schema defines category placement and nullability. Each category uses AND or OR, never both; categories combine with AND. Conditional custom metric filters are AND-only. ${MCP_FILTER_EXPRESSION_SKILL_INSTRUCTION}`,
} satisfies Record<ToolDescriptionContext['runtime'], string>;

const TOOL_RUN_QUERY_FILTER_EXPRESSION_DESCRIPTION = (
    context: ToolDescriptionContext,
): string =>
    `${TOOL_RUN_QUERY_DESCRIPTION(context)}\n${queryFilterGuidanceByRuntime[context.runtime]}`;

export const generateVisualizationFilterExpressionToolDefinition: ToolDefinitionWithoutMcpOutput<
    'generateVisualization',
    typeof toolRunQueryExpressionArgsSchema,
    typeof toolRunQueryExpressionArgsSchema,
    typeof toolRunQueryOutputSchema
> = defineTool({
    name: 'generateVisualization',
    title: 'Generate visualization',
    description: TOOL_RUN_QUERY_FILTER_EXPRESSION_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolRunQueryExpressionArgsSchema,
    inputSchemaTransformed: toolRunQueryExpressionArgsSchema,
    agent: { outputSchema: toolRunQueryOutputSchema },
});

export const runQueryToolDefinition: ToolDefinitionWithMcpOutput<
    'runQuery',
    typeof toolRunQueryArgsSchemaV2Mcp,
    typeof toolRunQueryArgsSchemaV2Transformed,
    typeof toolRunQueryOutputSchema,
    typeof mcpRunMetricQueryStructuredOutputSchema
> = defineTool({
    name: 'runQuery',
    title: 'Run metric query',
    description: TOOL_RUN_QUERY_DESCRIPTION,
    availability: ['agent', 'mcp'],
    // MCP contract: formula-only table calcs (template calls fail at the
    // boundary with an error the model can correct) and builtin-only chart
    // config (custom chart types are agent-only for the PoC). The
    // transformed parse stays wide for persisted-args replay.
    inputSchema: toolRunQueryArgsSchemaV2Mcp,
    inputSchemaTransformed: toolRunQueryArgsSchemaV2Transformed,
    agent: { outputSchema: toolRunQueryOutputSchema },
    mcp: {
        name: 'run_metric_query',
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpRunMetricQueryStructuredOutputSchema,
    },
});

export const runQueryFilterExpressionToolDefinition: ToolDefinitionWithMcpOutput<
    'runQuery',
    typeof toolRunQueryExpressionArgsSchemaV2Mcp,
    typeof toolRunQueryExpressionArgsSchemaV2Mcp,
    typeof toolRunQueryOutputSchema,
    typeof mcpRunMetricQueryStructuredOutputSchema
> = defineTool({
    name: 'runQuery',
    title: 'Run metric query',
    description: TOOL_RUN_QUERY_FILTER_EXPRESSION_DESCRIPTION,
    availability: ['agent', 'mcp'],
    // Match the legacy MCP boundary: formula-only table calculations and
    // builtin chart configs. Persisted expression V2 parsing remains wide.
    inputSchema: toolRunQueryExpressionArgsSchemaV2Mcp,
    inputSchemaTransformed: toolRunQueryExpressionArgsSchemaV2Mcp,
    agent: { outputSchema: toolRunQueryOutputSchema },
    mcp: {
        name: 'run_metric_query',
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpRunMetricQueryStructuredOutputSchema,
    },
});

// The agent view of runQuery (the agent cannot build merges): identical
// contract, but a merge-shaped payload fails validation instead of being
// stripped to the primary query by Zod. Lazy, like `.for('agent')`.
export const getRunQueryAgentViewRejectingMerge = (): AgentToolView<
    'runQuery',
    typeof toolRunQueryArgsSchemaV2FormulaOnly,
    typeof toolRunQueryOutputSchema
> => ({
    ...runQueryToolDefinition.for('agent'),
    inputSchema: createAgentInputSchema(toolRunQueryArgsSchemaV2RejectingMerge),
});

export const getRunQueryFilterExpressionAgentViewRejectingMerge =
    (): AgentToolView<
        'runQuery',
        typeof toolRunQueryExpressionArgsSchemaV2FormulaOnly,
        typeof toolRunQueryOutputSchema
    > => ({
        ...runQueryFilterExpressionToolDefinition.for('agent'),
        inputSchema: createAgentInputSchema(
            toolRunQueryExpressionArgsSchemaV2RejectingMerge,
        ),
    });

export const runSqlToolDefinition: ToolDefinitionWithMcpOutput<
    'runSql',
    typeof toolRunSqlArgsSchema,
    typeof toolRunSqlArgsSchema,
    typeof toolRunSqlOutputSchema,
    typeof mcpRunSqlStructuredOutputSchema
> = defineTool({
    name: 'runSql',
    title: 'Run SQL',
    description: ({ runtime }) =>
        (
            {
                agent: buildAgentRunSqlDescription,
                mcp: buildRunSqlDescription,
            } satisfies Record<
                ToolDescriptionContext['runtime'],
                typeof buildRunSqlDescription
            >
        )[runtime](DEFAULT_RUN_SQL_LIMIT, DEFAULT_RUN_SQL_MAX_LIMIT),
    availability: ['agent', 'mcp'],
    inputSchema: toolRunSqlArgsSchema,
    agent: { outputSchema: toolRunSqlOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpRunSqlStructuredOutputSchema,
    },
});

export const queryToolDefinition: ToolDefinitionWithMcpOutput<
    'query',
    typeof toolComposerQueriesArgsSchema,
    typeof toolComposerQueriesArgsSchema,
    typeof toolComposerQueriesOutputSchema,
    typeof mcpQueryStructuredOutputSchema
> = defineTool({
    name: 'query',
    title: 'Run fusion queries',
    description: ({ runtime }) =>
        runtime === 'mcp'
            ? MCP_TOOL_QUERY_DESCRIPTION
            : TOOL_COMPOSER_QUERIES_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolComposerQueriesArgsSchema,
    agent: { outputSchema: toolComposerQueriesOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpQueryStructuredOutputSchema,
    },
});

/** @deprecated The composer query tool's name before `query`; kept for historical tool calls. */
export const runComposerQueriesToolDefinition: ToolDefinitionWithoutMcpOutput<
    'runComposerQueries',
    typeof toolComposerQueriesArgsSchema,
    typeof toolComposerQueriesArgsSchema,
    typeof toolComposerQueriesOutputSchema
> = defineTool({
    name: 'runComposerQueries',
    title: 'Run fusion queries',
    description: TOOL_COMPOSER_QUERIES_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolComposerQueriesArgsSchema,
    agent: { outputSchema: toolComposerQueriesOutputSchema },
});

export const visualizeToolDefinition: ToolDefinitionWithoutMcpOutput<
    'visualize',
    typeof toolVisualizeArgsSchema,
    typeof toolVisualizeArgsSchema,
    typeof toolVisualizeOutputSchema
> = defineTool({
    name: 'visualize',
    title: 'Visualize',
    description: TOOL_VISUALIZE_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolVisualizeArgsSchema,
    agent: { outputSchema: toolVisualizeOutputSchema },
});

export const getQueryResultToolDefinition: ToolDefinitionWithMcpOutput<
    'getQueryResult',
    typeof toolGetQueryResultArgsSchema,
    typeof toolGetQueryResultArgsSchema,
    undefined,
    typeof mcpGetQueryResultStructuredOutputSchema
> = defineTool({
    name: 'getQueryResult',
    title: 'Get query result',
    description: TOOL_GET_QUERY_RESULT_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: toolGetQueryResultArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpGetQueryResultStructuredOutputSchema,
    },
});

export const renderChartToolDefinition: ToolDefinitionWithMcpOutput<
    'renderChart',
    typeof toolRenderChartArgsSchema,
    typeof toolRenderChartArgsSchemaTransformed,
    undefined,
    typeof mcpRenderChartStructuredOutputSchema
> = defineTool({
    name: 'renderChart',
    title: 'Render chart',
    description: TOOL_RENDER_CHART_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: toolRenderChartArgsSchema,
    inputSchemaTransformed: toolRenderChartArgsSchemaTransformed,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpRenderChartStructuredOutputSchema,
    },
});

/** render_chart on the composer query path: also draws a node of a query result. */
export const renderChartComposerToolDefinition: ToolDefinitionWithMcpOutput<
    'renderChart',
    typeof toolRenderChartComposerArgsSchema,
    typeof toolRenderChartComposerArgsSchemaTransformed,
    undefined,
    typeof mcpRenderChartComposerStructuredOutputSchema
> = defineTool({
    name: 'renderChart',
    title: 'Render chart',
    description: TOOL_RENDER_CHART_COMPOSER_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: toolRenderChartComposerArgsSchema,
    inputSchemaTransformed: toolRenderChartComposerArgsSchemaTransformed,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpRenderChartComposerStructuredOutputSchema,
    },
});

/** Metric query that returns CSV only, for agents that check numbers and show no charts. */
export const runMetricQueryToolDefinition: ToolDefinitionWithoutMcpOutput<
    'runMetricQuery',
    typeof toolRunMetricQueryArgsSchema,
    typeof toolRunMetricQueryArgsSchema,
    typeof toolRunMetricQueryOutputSchema
> = defineTool({
    name: 'runMetricQuery',
    title: 'Run metric query',
    description: TOOL_RUN_METRIC_QUERY_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolRunMetricQueryArgsSchema,
    agent: { outputSchema: toolRunMetricQueryOutputSchema },
});

/**
 * @deprecated Historical contract for persisted calls. New agent runs use
 * grepFields and getMetadata.
 */
export const discoverFieldsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'discoverFields',
    typeof discoverFieldsInputSchema,
    typeof discoverFieldsInputSchema,
    typeof toolDiscoverFieldsOutputSchema
> = defineTool({
    name: 'discoverFields',
    title: 'Discover fields',
    description: DISCOVER_FIELDS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: discoverFieldsInputSchema,
    agent: { outputSchema: toolDiscoverFieldsOutputSchema },
});

export const grepFieldsToolDefinition: ToolDefinitionWithMcpOutput<
    'grepFields',
    typeof grepFieldsInputSchema,
    typeof grepFieldsInputSchema,
    typeof toolGrepFieldsOutputSchema,
    typeof grepFieldsResultSchema
> = defineTool({
    name: 'grepFields',
    title: 'Search fields',
    description: GREP_FIELDS_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: grepFieldsInputSchema,
    agent: { outputSchema: toolGrepFieldsOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: grepFieldsResultSchema,
    },
});

export const getMetadataToolDefinition: ToolDefinitionWithMcpOutput<
    'getMetadata',
    typeof getMetadataInputSchema,
    typeof getMetadataInputSchema,
    typeof toolGetMetadataOutputSchema,
    typeof getMetadataResultSchema
> = defineTool({
    name: 'getMetadata',
    title: 'Get metadata',
    description: GET_METADATA_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: getMetadataInputSchema,
    agent: { outputSchema: toolGetMetadataOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: getMetadataResultSchema,
    },
});

export const generateDashboardToolDefinition: ToolDefinitionWithoutMcpOutput<
    'generateDashboard',
    typeof toolDashboardV2ArgsSchema,
    typeof toolDashboardV2ArgsSchema,
    typeof toolDashboardV2OutputSchema
> = defineTool({
    name: 'generateDashboard',
    title: 'Generate dashboard',
    description: TOOL_DASHBOARD_V2_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolDashboardV2ArgsSchema,
    agent: { outputSchema: toolDashboardV2OutputSchema },
});

export const generateUuidsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'generateUuids',
    typeof toolGenerateUuidsArgsSchema,
    typeof toolGenerateUuidsArgsSchema,
    typeof toolGenerateUuidsOutputSchema
> = defineTool({
    name: 'generateUuids',
    title: 'Generate UUIDs',
    description: TOOL_GENERATE_UUIDS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolGenerateUuidsArgsSchema,
    agent: { outputSchema: toolGenerateUuidsOutputSchema },
});

export const generateHashesToolDefinition: ToolDefinitionWithMcpOutput<
    'generateHashes',
    typeof toolGenerateHashesArgsSchema,
    typeof toolGenerateHashesArgsSchema,
    typeof toolGenerateHashesOutputSchema,
    typeof mcpGenerateHashesStructuredOutputSchema
> = defineTool({
    name: 'generateHashes',
    title: 'Generate hashes',
    description: TOOL_GENERATE_HASHES_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolGenerateHashesArgsSchema,
    agent: { outputSchema: toolGenerateHashesOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpGenerateHashesStructuredOutputSchema,
    },
});

export const getDashboardChartsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'getDashboardCharts',
    typeof toolGetDashboardChartsArgsSchema,
    typeof toolGetDashboardChartsArgsSchema,
    typeof toolGetDashboardChartsOutputSchema
> = defineTool({
    name: 'getDashboardCharts',
    title: 'Get dashboard charts',
    description: TOOL_GET_DASHBOARD_CHARTS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolGetDashboardChartsArgsSchema,
    agent: { outputSchema: toolGetDashboardChartsOutputSchema },
});

export const readContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'readContent',
    typeof toolReadContentArgsSchema,
    typeof toolReadContentArgsSchema,
    typeof toolReadContentOutputSchema
> = defineTool({
    name: 'readContent',
    title: 'Read content',
    description: TOOL_READ_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolReadContentArgsSchema,
    agent: { outputSchema: toolReadContentOutputSchema },
    mcp: {
        name: 'read_content',
        annotations: readOnlyAnnotations,
    },
});

export const resolveUrlToolDefinition: ToolDefinitionWithoutMcpOutput<
    'resolveUrl',
    typeof toolResolveUrlArgsSchema,
    typeof toolResolveUrlArgsSchema,
    typeof toolResolveUrlOutputSchema
> = defineTool({
    name: 'resolveUrl',
    title: 'Resolve URL',
    description: TOOL_RESOLVE_URL_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolResolveUrlArgsSchema,
    agent: { outputSchema: toolResolveUrlOutputSchema },
    mcp: {
        name: 'resolve_url',
        annotations: readOnlyAnnotations,
    },
});

export const editContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'editContent',
    typeof toolEditContentArgsSchema,
    typeof toolEditContentArgsSchema,
    typeof toolEditContentOutputSchema
> = defineTool({
    name: 'editContent',
    title: 'Edit content',
    description: TOOL_EDIT_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolEditContentArgsSchema,
    agent: { outputSchema: toolEditContentOutputSchema },
    mcp: {
        name: 'edit_content',
        annotations: writeAnnotations,
    },
});

export const createContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'createContent',
    typeof toolCreateContentArgsSchema,
    typeof toolCreateContentArgsSchema,
    typeof toolCreateContentOutputSchema
> = defineTool({
    name: 'createContent',
    title: 'Create content',
    description: TOOL_CREATE_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolCreateContentArgsSchema,
    agent: { outputSchema: toolCreateContentOutputSchema },
    mcp: {
        name: 'create_content',
        annotations: writeAnnotations,
    },
});

export const createScheduledDeliveryToolDefinition: ToolDefinitionWithoutMcpOutput<
    'createScheduledDelivery',
    typeof toolCreateScheduledDeliveryArgsSchema,
    typeof toolCreateScheduledDeliveryArgsSchema,
    typeof toolCreateScheduledDeliveryOutputSchema
> = defineTool({
    name: 'createScheduledDelivery',
    title: 'Create scheduled delivery',
    description: TOOL_CREATE_SCHEDULED_DELIVERY_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolCreateScheduledDeliveryArgsSchema,
    agent: { outputSchema: toolCreateScheduledDeliveryOutputSchema },
    mcp: {
        name: 'create_scheduled_delivery',
        annotations: externalWriteAnnotations,
    },
});

export const updateUserNameToolDefinition: ToolDefinitionWithoutMcpOutput<
    'updateUserName',
    typeof toolUpdateUserNameArgsSchema,
    typeof toolUpdateUserNameArgsSchema,
    typeof toolUpdateUserNameOutputSchema
> = defineTool({
    name: 'updateUserName',
    title: 'Update user name',
    description: TOOL_UPDATE_USER_NAME_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolUpdateUserNameArgsSchema,
    agent: { outputSchema: toolUpdateUserNameOutputSchema },
});

export const askUserToolDefinition: ToolDefinitionWithoutMcpOutput<
    'askUser',
    typeof toolAskUserArgsSchema,
    typeof toolAskUserArgsSchema,
    typeof toolAskUserOutputSchema
> = defineTool({
    name: ASK_USER_TOOL_NAME,
    title: 'Ask user',
    description: TOOL_ASK_USER_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolAskUserArgsSchema,
    agent: { outputSchema: toolAskUserOutputSchema },
});

export const readPageToolDefinition: ToolDefinitionWithoutMcpOutput<
    'readPage',
    typeof toolReadPageArgsSchema,
    typeof toolReadPageArgsSchema,
    typeof toolPageOutputSchema
> = defineTool({
    name: READ_PAGE_TOOL_NAME,
    title: 'Read page',
    description: TOOL_READ_PAGE_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolReadPageArgsSchema,
    agent: { outputSchema: toolPageOutputSchema },
});

export const navigateToToolDefinition: ToolDefinitionWithoutMcpOutput<
    'navigateTo',
    typeof toolNavigateToArgsSchema,
    typeof toolNavigateToArgsSchema,
    typeof toolPageOutputSchema
> = defineTool({
    name: NAVIGATE_TO_TOOL_NAME,
    title: 'Navigate to',
    description: TOOL_NAVIGATE_TO_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolNavigateToArgsSchema,
    agent: { outputSchema: toolPageOutputSchema },
});

export const setDashboardFiltersToolDefinition: ToolDefinitionWithoutMcpOutput<
    'setDashboardFilters',
    typeof toolSetDashboardFiltersArgsSchema,
    typeof toolSetDashboardFiltersArgsSchema,
    typeof toolPageOutputSchema
> = defineTool({
    name: SET_DASHBOARD_FILTERS_TOOL_NAME,
    title: 'Set dashboard filters',
    description: TOOL_SET_DASHBOARD_FILTERS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolSetDashboardFiltersArgsSchema,
    agent: { outputSchema: toolPageOutputSchema },
});

export const runContentQueryToolDefinition: ToolDefinitionWithoutMcpOutput<
    'runContentQuery',
    typeof toolRunContentQueryArgsSchema,
    typeof toolRunContentQueryArgsSchema,
    typeof toolRunContentQueryOutputSchema
> = defineTool({
    name: 'runContentQuery',
    title: 'Run content query',
    description: TOOL_RUN_CONTENT_QUERY_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolRunContentQueryArgsSchema,
    agent: { outputSchema: toolRunContentQueryOutputSchema },
});

export const listContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listContent',
    typeof toolListContentArgsSchema,
    typeof toolListContentArgsSchema,
    typeof toolListContentOutputSchema
> = defineTool({
    name: 'listContent',
    title: 'List content',
    description: TOOL_LIST_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: toolListContentArgsSchema,
    agent: { outputSchema: toolListContentOutputSchema },
    mcp: {
        name: 'list_content',
        annotations: readOnlyAnnotations,
    },
});

export const listProjectsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listProjects',
    typeof toolListProjectsArgsSchema,
    typeof toolListProjectsArgsSchema,
    typeof toolListProjectsOutputSchema
> = defineTool({
    name: 'listProjects',
    title: 'List projects',
    description: TOOL_LIST_PROJECTS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolListProjectsArgsSchema,
    agent: { outputSchema: toolListProjectsOutputSchema },
});

export const getProjectInfoToolDefinition: ToolDefinitionWithoutMcpOutput<
    'getProjectInfo',
    typeof toolGetProjectInfoArgsSchema,
    typeof toolGetProjectInfoArgsSchema,
    typeof toolGetProjectInfoOutputSchema
> = defineTool({
    name: 'getProjectInfo',
    title: 'Get project info',
    description: TOOL_GET_PROJECT_INFO_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolGetProjectInfoArgsSchema,
    agent: { outputSchema: toolGetProjectInfoOutputSchema },
});

export const loadSkillToolDefinition: ToolDefinitionWithoutMcpOutput<
    'loadSkill',
    typeof toolLoadSkillArgsSchema,
    typeof toolLoadSkillArgsSchema,
    typeof toolLoadSkillOutputSchema
> = defineTool({
    name: 'loadSkill',
    title: 'Load skill',
    description: TOOL_LOAD_SKILL_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolLoadSkillArgsSchema,
    agent: { outputSchema: toolLoadSkillOutputSchema },
});

export const loadProjectContextToolDefinition: ToolDefinitionWithoutMcpOutput<
    'loadProjectContext',
    typeof toolLoadProjectContextArgsSchema,
    typeof toolLoadProjectContextArgsSchema,
    typeof toolLoadProjectContextOutputSchema
> = defineTool({
    name: 'loadProjectContext',
    title: 'Load project context',
    description: TOOL_LOAD_PROJECT_CONTEXT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolLoadProjectContextArgsSchema,
    agent: { outputSchema: toolLoadProjectContextOutputSchema },
});

export const loadMcpToolsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'loadMcpTools',
    typeof toolLoadMcpToolsArgsSchema,
    typeof toolLoadMcpToolsArgsSchema,
    typeof toolLoadMcpToolsOutputSchema
> = defineTool({
    name: 'loadMcpTools',
    title: 'Load MCP tools',
    description: TOOL_LOAD_MCP_TOOLS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolLoadMcpToolsArgsSchema,
    agent: { outputSchema: toolLoadMcpToolsOutputSchema },
});

/** Picks the runtime's wording for a tool that reads differently over MCP. */
const descriptionByRuntime =
    (byRuntime: Record<ToolDescriptionContext['runtime'], string>) =>
    ({ runtime }: ToolDescriptionContext): string =>
        byRuntime[runtime];

export const generateDataAppToolDefinition: ToolDefinitionWithMcpOutput<
    'generateDataApp',
    typeof toolGenerateDataAppArgsSchema,
    typeof toolGenerateDataAppArgsSchema,
    typeof toolGenerateDataAppOutputSchema,
    typeof mcpDataAppBuildStartedOutputSchema
> = defineTool({
    name: 'generateDataApp',
    title: 'Generate data app',
    description: descriptionByRuntime({
        agent: TOOL_GENERATE_DATA_APP_DESCRIPTION,
        mcp: MCP_TOOL_GENERATE_DATA_APP_DESCRIPTION,
    }),
    availability: ['agent', 'mcp'],
    inputSchema: toolGenerateDataAppArgsSchema,
    agent: { outputSchema: toolGenerateDataAppOutputSchema },
    mcp: {
        annotations: writeAnnotations,
        structuredContentSchema: mcpDataAppBuildStartedOutputSchema,
    },
});

export const iterateDataAppToolDefinition: ToolDefinitionWithMcpOutput<
    'iterateDataApp',
    typeof toolIterateDataAppArgsSchema,
    typeof toolIterateDataAppArgsSchema,
    typeof toolIterateDataAppOutputSchema,
    typeof mcpDataAppBuildStartedOutputSchema
> = defineTool({
    name: 'iterateDataApp',
    title: 'Iterate on data app',
    description: descriptionByRuntime({
        agent: TOOL_ITERATE_DATA_APP_DESCRIPTION,
        mcp: MCP_TOOL_ITERATE_DATA_APP_DESCRIPTION,
    }),
    availability: ['agent', 'mcp'],
    inputSchema: toolIterateDataAppArgsSchema,
    agent: { outputSchema: toolIterateDataAppOutputSchema },
    mcp: {
        annotations: writeAnnotations,
        structuredContentSchema: mcpDataAppBuildStartedOutputSchema,
    },
});

export const listDataAppConnectionsToolDefinition: ToolDefinitionWithMcpOutput<
    'listDataAppConnections',
    typeof toolListDataAppConnectionsArgsSchema,
    typeof toolListDataAppConnectionsArgsSchema,
    typeof toolListDataAppConnectionsOutputSchema,
    typeof mcpListDataAppConnectionsStructuredOutputSchema
> = defineTool({
    name: 'listDataAppConnections',
    title: 'List data app connections',
    description: descriptionByRuntime({
        agent: TOOL_LIST_DATA_APP_CONNECTIONS_DESCRIPTION,
        mcp: MCP_TOOL_LIST_DATA_APP_CONNECTIONS_DESCRIPTION,
    }),
    availability: ['agent', 'mcp'],
    inputSchema: toolListDataAppConnectionsArgsSchema,
    agent: { outputSchema: toolListDataAppConnectionsOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema:
            mcpListDataAppConnectionsStructuredOutputSchema,
    },
});

export const listDataAppThemesToolDefinition: ToolDefinitionWithMcpOutput<
    'listDataAppThemes',
    typeof toolListDataAppThemesArgsSchema,
    typeof toolListDataAppThemesArgsSchema,
    typeof toolListDataAppThemesOutputSchema,
    typeof mcpListDataAppThemesStructuredOutputSchema
> = defineTool({
    name: 'listDataAppThemes',
    title: 'List data app themes',
    description: descriptionByRuntime({
        agent: TOOL_LIST_DATA_APP_THEMES_DESCRIPTION,
        mcp: MCP_TOOL_LIST_DATA_APP_THEMES_DESCRIPTION,
    }),
    availability: ['agent', 'mcp'],
    inputSchema: toolListDataAppThemesArgsSchema,
    agent: { outputSchema: toolListDataAppThemesOutputSchema },
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpListDataAppThemesStructuredOutputSchema,
    },
});

export const editDbtProjectToolDefinition: ToolDefinitionWithoutMcpOutput<
    'editDbtProject',
    typeof toolEditDbtProjectArgsSchema,
    typeof toolEditDbtProjectArgsSchema,
    typeof toolEditDbtProjectOutputSchema
> = defineTool({
    name: 'editDbtProject',
    title: 'Edit semantic layer',
    description: TOOL_EDIT_DBT_PROJECT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolEditDbtProjectArgsSchema,
    agent: { outputSchema: toolEditDbtProjectOutputSchema },
});

export const writeToolDefinition: ToolDefinitionWithoutMcpOutput<
    'write',
    typeof toolWriteArgsSchema,
    typeof toolWriteArgsSchema,
    typeof toolEditDbtProjectOutputSchema
> = defineTool({
    name: 'write',
    title: 'Save dbt change',
    description: TOOL_WRITE_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolWriteArgsSchema,
    agent: { outputSchema: toolEditDbtProjectOutputSchema },
});

export const editProjectContextToolDefinition: ToolDefinitionWithoutMcpOutput<
    'editProjectContext',
    typeof toolEditProjectContextArgsSchema,
    typeof toolEditProjectContextArgsSchema,
    typeof toolEditProjectContextOutputSchema
> = defineTool({
    name: 'editProjectContext',
    title: 'Edit project context',
    description: TOOL_EDIT_PROJECT_CONTEXT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolEditProjectContextArgsSchema,
    agent: { outputSchema: toolEditProjectContextOutputSchema },
});

export const proposeSemanticLayerChangeToolDefinition: ToolDefinitionWithoutMcpOutput<
    'proposeSemanticLayerChange',
    typeof toolProposeSemanticLayerChangeArgsSchema,
    typeof toolProposeSemanticLayerChangeArgsSchema,
    typeof toolProposeSemanticLayerChangeOutputSchema
> = defineTool({
    name: 'proposeSemanticLayerChange',
    title: 'Propose semantic layer change',
    description: TOOL_PROPOSE_SEMANTIC_LAYER_CHANGE_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolProposeSemanticLayerChangeArgsSchema,
    agent: { outputSchema: toolProposeSemanticLayerChangeOutputSchema },
});

export const listChangesToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listChanges',
    typeof toolListChangesArgsSchema,
    typeof toolListChangesArgsSchema,
    typeof toolListChangesOutputSchema
> = defineTool({
    name: 'listChanges',
    title: 'List changes',
    description:
        'List your open changes in this project, the current checkout and the native models drafted in each change, with whether each model was edited by hand, in this chat or in another chat.',
    availability: ['agent'],
    inputSchema: toolListChangesArgsSchema,
    agent: { outputSchema: toolListChangesOutputSchema },
});

export const readSemanticModelToolDefinition: ToolDefinitionWithoutMcpOutput<
    'readSemanticModel',
    typeof toolReadSemanticModelArgsSchema,
    typeof toolReadSemanticModelArgsSchema,
    typeof toolReadSemanticModelOutputSchema
> = defineTool({
    name: 'readSemanticModel',
    title: 'Read semantic model',
    description: TOOL_READ_SEMANTIC_MODEL_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolReadSemanticModelArgsSchema,
    agent: { outputSchema: toolReadSemanticModelOutputSchema },
});

export const draftProjectContextToolDefinition: ToolDefinitionWithoutMcpOutput<
    'draftProjectContext',
    typeof toolDraftProjectContextArgsSchema,
    typeof toolDraftProjectContextArgsSchema,
    typeof toolDraftProjectContextOutputSchema
> = defineTool({
    name: 'draftProjectContext',
    title: 'Draft project context',
    description: TOOL_DRAFT_PROJECT_CONTEXT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolDraftProjectContextArgsSchema,
    agent: { outputSchema: toolDraftProjectContextOutputSchema },
});

export const syncDbtProjectToolDefinition: ToolDefinitionWithoutMcpOutput<
    'syncDbtProject',
    typeof toolSyncDbtProjectArgsSchema,
    typeof toolSyncDbtProjectArgsSchema,
    typeof toolSyncDbtProjectOutputSchema
> = defineTool({
    name: 'syncDbtProject',
    title: 'Sync dbt project',
    description: TOOL_SYNC_DBT_PROJECT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolSyncDbtProjectArgsSchema,
    agent: { outputSchema: toolSyncDbtProjectOutputSchema },
});

export const exploreRepoToolDefinition: ToolDefinitionWithoutMcpOutput<
    'exploreRepo',
    typeof toolExploreRepoArgsSchema,
    typeof toolExploreRepoArgsSchema,
    typeof toolExploreRepoOutputSchema
> = defineTool({
    name: 'exploreRepo',
    title: 'Explore repository',
    description: TOOL_EXPLORE_REPO_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolExploreRepoArgsSchema,
    agent: { outputSchema: toolExploreRepoOutputSchema },
});

export const discoverReposToolDefinition: ToolDefinitionWithoutMcpOutput<
    'discoverRepos',
    typeof toolDiscoverReposArgsSchema,
    typeof toolDiscoverReposArgsSchema,
    typeof toolDiscoverReposOutputSchema
> = defineTool({
    name: 'discoverRepos',
    title: 'Discover repositories',
    description: TOOL_DISCOVER_REPOS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolDiscoverReposArgsSchema,
    agent: { outputSchema: toolDiscoverReposOutputSchema },
});

export const listWorkstreamsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listWorkstreams',
    typeof toolListWorkstreamsArgsSchema,
    typeof toolListWorkstreamsArgsSchema,
    typeof toolListWorkstreamsOutputSchema
> = defineTool({
    name: 'listWorkstreams',
    title: 'List pull requests',
    description: TOOL_LIST_WORKSTREAMS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolListWorkstreamsArgsSchema,
    agent: { outputSchema: toolListWorkstreamsOutputSchema },
});

export const closePullRequestToolDefinition: ToolDefinitionWithoutMcpOutput<
    'closePullRequest',
    typeof toolClosePullRequestArgsSchema,
    typeof toolClosePullRequestArgsSchema,
    typeof toolClosePullRequestOutputSchema
> = defineTool({
    name: 'closePullRequest',
    title: 'Close pull request',
    description: TOOL_CLOSE_PULL_REQUEST_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolClosePullRequestArgsSchema,
    agent: { outputSchema: toolClosePullRequestOutputSchema },
});

export const getPullRequestDiffToolDefinition: ToolDefinitionWithoutMcpOutput<
    'getPullRequestDiff',
    typeof toolGetPullRequestDiffArgsSchema,
    typeof toolGetPullRequestDiffArgsSchema,
    typeof toolGetPullRequestDiffOutputSchema
> = defineTool({
    name: 'getPullRequestDiff',
    title: 'Read pull request diff',
    description: TOOL_GET_PULL_REQUEST_DIFF_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolGetPullRequestDiffArgsSchema,
    agent: { outputSchema: toolGetPullRequestDiffOutputSchema },
});

export const runSavedChartToolDefinition: ToolDefinitionWithoutMcpOutput<
    'runSavedChart',
    typeof toolRunSavedChartArgsSchema,
    typeof toolRunSavedChartArgsSchema,
    typeof toolRunSavedChartOutputSchema
> = defineTool({
    name: 'runSavedChart',
    title: 'Run saved chart',
    description: TOOL_RUN_SAVED_CHART_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolRunSavedChartArgsSchema,
    agent: { outputSchema: toolRunSavedChartOutputSchema },
});

export const listWarehouseTablesToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listWarehouseTables',
    typeof toolListWarehouseTablesArgsSchema,
    typeof toolListWarehouseTablesArgsSchema,
    typeof toolListWarehouseTablesOutputSchema
> = defineTool({
    name: 'listWarehouseTables',
    title: 'List warehouse tables',
    description: TOOL_LIST_WAREHOUSE_TABLES_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolListWarehouseTablesArgsSchema,
    agent: { outputSchema: toolListWarehouseTablesOutputSchema },
});

export const grepWarehouseColumnsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'grepWarehouseColumns',
    typeof toolGrepWarehouseColumnsArgsSchema,
    typeof toolGrepWarehouseColumnsArgsSchema,
    typeof toolGrepWarehouseColumnsOutputSchema
> = defineTool({
    name: 'grepWarehouseColumns',
    title: 'Search warehouse columns',
    description: TOOL_GREP_WAREHOUSE_COLUMNS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolGrepWarehouseColumnsArgsSchema,
    agent: { outputSchema: toolGrepWarehouseColumnsOutputSchema },
});

export const readToolDefinition: ToolDefinitionWithoutMcpOutput<
    'read',
    typeof toolReadArgsSchema,
    typeof toolReadArgsSchema,
    typeof toolReadOutputSchema
> = defineTool({
    name: 'read',
    title: 'Read project files',
    description: TOOL_READ_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolReadArgsSchema,
    agent: { outputSchema: toolReadOutputSchema },
});

export const verifyToolDefinition: ToolDefinitionWithoutMcpOutput<
    'verify',
    typeof toolVerifyArgsSchema,
    typeof toolVerifyArgsSchema,
    typeof toolVerifyOutputSchema
> = defineTool({
    name: 'verify',
    title: 'Check dbt change',
    description: TOOL_VERIFY_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolVerifyArgsSchema,
    agent: { outputSchema: toolVerifyOutputSchema },
});

export const describeWarehouseTableToolDefinition: ToolDefinitionWithoutMcpOutput<
    'describeWarehouseTable',
    typeof toolDescribeWarehouseTableArgsSchema,
    typeof toolDescribeWarehouseTableArgsSchema,
    typeof toolDescribeWarehouseTableOutputSchema
> = defineTool({
    name: 'describeWarehouseTable',
    title: 'Describe warehouse table',
    description: TOOL_DESCRIBE_WAREHOUSE_TABLE_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolDescribeWarehouseTableArgsSchema,
    agent: { outputSchema: toolDescribeWarehouseTableOutputSchema },
});

export const listKnowledgeDocumentsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listKnowledgeDocuments',
    typeof toolListKnowledgeDocumentsArgsSchema,
    typeof toolListKnowledgeDocumentsArgsSchema,
    typeof toolListKnowledgeDocumentsOutputSchema
> = defineTool({
    name: 'listKnowledgeDocuments',
    title: 'List knowledge documents',
    description: TOOL_LIST_KNOWLEDGE_DOCUMENTS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolListKnowledgeDocumentsArgsSchema,
    agent: { outputSchema: toolListKnowledgeDocumentsOutputSchema },
});

export const getKnowledgeDocumentContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'getKnowledgeDocumentContent',
    typeof toolGetKnowledgeDocumentContentArgsSchema,
    typeof toolGetKnowledgeDocumentContentArgsSchema,
    typeof toolGetKnowledgeDocumentContentOutputSchema
> = defineTool({
    name: 'getKnowledgeDocumentContent',
    title: 'Get knowledge document content',
    description: TOOL_GET_KNOWLEDGE_DOCUMENT_CONTENT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolGetKnowledgeDocumentContentArgsSchema,
    agent: { outputSchema: toolGetKnowledgeDocumentContentOutputSchema },
});

export const readAttachmentsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'readAttachments',
    typeof toolReadAttachmentsArgsSchema,
    typeof toolReadAttachmentsArgsSchema,
    typeof toolReadAttachmentsOutputSchema
> = defineTool({
    name: 'readAttachments',
    title: 'Read attached documents',
    description: TOOL_READ_ATTACHMENTS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolReadAttachmentsArgsSchema,
    agent: { outputSchema: toolReadAttachmentsOutputSchema },
});

export const readPinnedThreadToolDefinition: ToolDefinitionWithoutMcpOutput<
    'readPinnedThread',
    typeof toolReadPinnedThreadArgsSchema,
    typeof toolReadPinnedThreadArgsSchema,
    typeof toolReadPinnedThreadOutputSchema
> = defineTool({
    name: 'readPinnedThread',
    title: 'Read pinned conversation',
    description: TOOL_READ_PINNED_THREAD_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolReadPinnedThreadArgsSchema,
    agent: { outputSchema: toolReadPinnedThreadOutputSchema },
});

const researchToolOutputMetadataSchema = z.object({
    status: z.enum(['success', 'error']),
});

const researchSubmissionReceiptSchema = z.object({
    submitted: z
        .literal(true)
        .describe('The submission was accepted; nothing else is returned.'),
});

export const toolSubmitResearchReportStructuredContentSchema =
    researchSubmissionReceiptSchema;

export type ToolSubmitResearchReportStructuredContent = z.infer<
    typeof toolSubmitResearchReportStructuredContentSchema
>;

export const toolSubmitResearchReportOutputSchema = structuredToolOutputSchema({
    metadata: researchToolOutputMetadataSchema,
    structuredContent: toolSubmitResearchReportStructuredContentSchema,
});

export type ToolSubmitResearchReportOutput = z.infer<
    typeof toolSubmitResearchReportOutputSchema
>;

export const toolDelegateResearchTaskStructuredContentSchema =
    aiDeepResearchWorkerFindingsInputSchema.extend({
        taskId: z
            .string()
            .describe('Ordinal id of the delegated task, e.g. `task-1`'),
    });

export type ToolDelegateResearchTaskStructuredContent = z.infer<
    typeof toolDelegateResearchTaskStructuredContentSchema
>;

export const toolDelegateResearchTaskOutputSchema = structuredToolOutputSchema({
    metadata: researchToolOutputMetadataSchema,
    structuredContent: toolDelegateResearchTaskStructuredContentSchema,
});

export type ToolDelegateResearchTaskOutput = z.infer<
    typeof toolDelegateResearchTaskOutputSchema
>;

export const toolSubmitWorkerFindingsStructuredContentSchema =
    researchSubmissionReceiptSchema;

export type ToolSubmitWorkerFindingsStructuredContent = z.infer<
    typeof toolSubmitWorkerFindingsStructuredContentSchema
>;

export const toolSubmitWorkerFindingsOutputSchema = structuredToolOutputSchema({
    metadata: researchToolOutputMetadataSchema,
    structuredContent: toolSubmitWorkerFindingsStructuredContentSchema,
});

export type ToolSubmitWorkerFindingsOutput = z.infer<
    typeof toolSubmitWorkerFindingsOutputSchema
>;

export const AI_DEEP_RESEARCH_REPORT_TOOL_NAME = 'submitResearchReport';

export const submitResearchReportToolDefinition: ToolDefinitionWithoutMcpOutput<
    typeof AI_DEEP_RESEARCH_REPORT_TOOL_NAME,
    typeof aiDeepResearchReportInputSchema,
    typeof aiDeepResearchReportInputSchema,
    typeof toolSubmitResearchReportOutputSchema
> = defineTool({
    name: AI_DEEP_RESEARCH_REPORT_TOOL_NAME,
    title: 'Submit research report',
    description:
        'Save the best current Deep Research report. Submit once useful findings are available and again when the investigation is complete.',
    availability: ['agent'],
    inputSchema: aiDeepResearchReportInputSchema,
    agent: {
        outputSchema: toolSubmitResearchReportOutputSchema,
    },
});

export const AI_DEEP_RESEARCH_DELEGATE_TOOL_NAME = 'delegateResearchTask';

export const delegateResearchTaskToolDefinition: ToolDefinitionWithoutMcpOutput<
    typeof AI_DEEP_RESEARCH_DELEGATE_TOOL_NAME,
    typeof aiDeepResearchWorkerTaskInputSchema,
    typeof aiDeepResearchWorkerTaskInputSchema,
    typeof toolDelegateResearchTaskOutputSchema
> = defineTool({
    name: AI_DEEP_RESEARCH_DELEGATE_TOOL_NAME,
    title: 'Delegate a research task',
    description: `Hand one narrow data question to an isolated worker with warehouse-only tools and get back a bounded findings packet. Use it only when the task is genuinely separable from your own line of investigation; at most ${AI_DEEP_RESEARCH_MAX_WORKERS} delegations are available per run.`,
    availability: ['agent'],
    inputSchema: aiDeepResearchWorkerTaskInputSchema,
    agent: {
        outputSchema: toolDelegateResearchTaskOutputSchema,
    },
});

export const AI_DEEP_RESEARCH_WORKER_FINDINGS_TOOL_NAME =
    'submitWorkerFindings';

export const submitWorkerFindingsToolDefinition: ToolDefinitionWithoutMcpOutput<
    typeof AI_DEEP_RESEARCH_WORKER_FINDINGS_TOOL_NAME,
    typeof aiDeepResearchWorkerFindingsInputSchema,
    typeof aiDeepResearchWorkerFindingsInputSchema,
    typeof toolSubmitWorkerFindingsOutputSchema
> = defineTool({
    name: AI_DEEP_RESEARCH_WORKER_FINDINGS_TOOL_NAME,
    title: 'Submit worker findings',
    description:
        'Submit the bounded findings packet for the single task this worker was given, with the queryUuid of every warehouse query it relied on.',
    availability: ['agent'],
    inputSchema: aiDeepResearchWorkerFindingsInputSchema,
    agent: {
        outputSchema: toolSubmitWorkerFindingsOutputSchema,
    },
});

/** @deprecated Legacy agent tool kept for historical tool calls. */
export const findChartsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'findCharts',
    typeof toolFindChartsArgsSchema,
    typeof toolFindChartsArgsSchema,
    typeof toolFindChartsOutputSchema
> = defineTool({
    name: 'findCharts',
    title: 'Find charts',
    description: TOOL_FIND_CHARTS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolFindChartsArgsSchema,
    agent: { outputSchema: toolFindChartsOutputSchema },
});

/** @deprecated Legacy agent tool kept for historical tool calls. */
export const findDashboardsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'findDashboards',
    typeof toolFindDashboardsArgsSchema,
    typeof toolFindDashboardsArgsSchema,
    typeof toolFindDashboardsOutputSchema
> = defineTool({
    name: 'findDashboards',
    title: 'Find dashboards',
    description: TOOL_FIND_DASHBOARDS_DESCRIPTION,
    availability: ['agent'],
    inputSchema: toolFindDashboardsArgsSchema,
    agent: { outputSchema: toolFindDashboardsOutputSchema },
});

export const getLightdashVersionToolDefinition: ToolDefinitionWithoutMcpOutput<
    'getLightdashVersion',
    typeof emptyInputSchema,
    typeof emptyInputSchema,
    undefined
> = defineTool({
    name: 'getLightdashVersion',
    title: 'Get Lightdash version',
    description: 'Get the current Lightdash version',
    availability: ['mcp'],
    inputSchema: emptyInputSchema,
    mcp: { annotations: readOnlyAnnotations },
});

export const listExploresToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listExplores',
    typeof mcpToolListExploresArgsSchema,
    typeof mcpToolListExploresArgsSchema,
    undefined
> = defineTool({
    name: 'listExplores',
    title: 'List explores',
    description: MCP_TOOL_LIST_EXPLORES_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpToolListExploresArgsSchema,
    mcp: { annotations: readOnlyAnnotations },
});

export const listSkillsToolDefinition: ToolDefinitionWithMcpOutput<
    'listSkills',
    typeof toolListSkillsArgsSchema,
    typeof toolListSkillsArgsSchema,
    undefined,
    typeof toolListSkillsOutputSchema
> = defineTool({
    name: 'listSkills',
    title: 'List Skills',
    description: TOOL_LIST_SKILLS_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: toolListSkillsArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: toolListSkillsOutputSchema,
    },
});

export const readSkillToolDefinition: ToolDefinitionWithMcpOutput<
    'readSkill',
    typeof toolLoadSkillMcpArgsSchema,
    typeof toolLoadSkillMcpArgsSchema,
    undefined,
    typeof toolLoadSkillOutputSchemaMcp
> = defineTool({
    name: 'readSkill',
    title: 'Read Skill',
    description: TOOL_LOAD_SKILL_DESCRIPTION_MCP,
    availability: ['mcp'],
    inputSchema: toolLoadSkillMcpArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: toolLoadSkillOutputSchemaMcp,
    },
});

export const readSkillResourceToolDefinition: ToolDefinitionWithMcpOutput<
    'readSkillResource',
    typeof toolLoadSkillResourceArgsSchema,
    typeof toolLoadSkillResourceArgsSchema,
    undefined,
    typeof toolLoadSkillResourceOutputSchema
> = defineTool({
    name: 'readSkillResource',
    title: 'Read Skill Resource',
    description: TOOL_LOAD_SKILL_RESOURCE_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: toolLoadSkillResourceArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: toolLoadSkillResourceOutputSchema,
    },
});

export const mcpListProjectsToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listProjects',
    typeof emptyInputSchema,
    typeof emptyInputSchema,
    undefined
> = defineTool({
    name: 'listProjects',
    title: 'List projects',
    description:
        'List all accessible projects in the organization. Projects contain explores, fields, and content. Prefer get_context for bootstrap, then pass the selected projectUuid explicitly to every project-scoped operation. Each project includes a "type": prefer DEFAULT projects, which are live production environments. PREVIEW projects are ephemeral CI/PR environments that may be decommissioned — their warehouse credentials are often gone, so queries can fail with 403 errors even when the schema is still visible. For ordinary business analysis, select a PREVIEW project only if the user explicitly requests or confirms it. If the appropriate DEFAULT project is ambiguous, ask which project to use rather than substituting an unrelated project. Preserve any pinned project scope.',
    availability: ['mcp'],
    inputSchema: emptyInputSchema,
    mcp: { annotations: readOnlyAnnotations },
});

const connectAgentOutputSchema = z.object({
    status: z.enum([
        'connected',
        'needs_sign_in',
        'not_required',
        'unavailable',
    ]),
    message: z.string(),
    connectUrl: z.string().nullable(),
    settingsUrl: z.string().nullable(),
    expiresAt: z.string().nullable(),
});

export const connectAgentToolDefinition = defineTool({
    name: 'connectAgent',
    title: 'Connect agent',
    description:
        "Returns whether the person's agent is connected to the warehouse for this project and, when needed, the link to connect once. Call before queries when get_context shows the organisation requires agent identity, or after a refusal.",
    availability: ['mcp'],
    inputSchema: emptyInputSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: connectAgentOutputSchema,
    },
});

export const getContextToolDefinition: ToolDefinitionWithMcpOutput<
    'getContext',
    typeof emptyInputSchema,
    typeof emptyInputSchema,
    undefined,
    typeof mcpGetContextOutputSchema
> = defineTool({
    name: 'getContext',
    title: 'Get context',
    description:
        'Call this first to discover available projects, the agents you can access in each project, and Lightdash-configured context. Pass the selected projectUuid to every project-scoped tool call. When agent-specific scope is useful and routing is available, use route_agent and pass its returned agentUuid explicitly. If routing is unavailable, pick an agent from list_agents and pass its agentUuid explicitly; omit agentUuid when full project scope is desired. This tool reports context but does not establish implicit execution state. Project type identifies DEFAULT (production) and PREVIEW (temporary development/testing) environments. When activeProject.isPinned is true, activeProject is the only allowed project; if it is a PREVIEW, identify it as a preview and ask for confirmation before ordinary business analysis unless the user explicitly requested it. Otherwise activeProject is a stored default, not a restriction or evidence of intent to analyze a preview. Use the project the user requested, including an explicitly requested preview. For ordinary business analysis in an unpinned session without a requested project, use activeProject only if its type is DEFAULT; otherwise use the only DEFAULT project in availableProjects, or ask which to use when there are several. If none are available, explain that no production project is available. Do not silently select a preview or substitute an unrelated project. If the requested project is unavailable or rejected, explain rather than substitute another project.',
    availability: ['mcp'],
    inputSchema: emptyInputSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpGetContextOutputSchema,
    },
});

export const listAgentsToolDefinition = defineTool({
    name: 'listAgents',
    title: 'List agents',
    description:
        'List accessible AI agents for the required projectUuid. Each agent is pre-configured with specific explores, tags, and instructions that define its domain expertise. Prefer route_agent for automatic selection.',
    availability: ['mcp'],
    inputSchema: z.object({
        projectUuid: z.string().optional(),
    }),
    mcp: { annotations: readOnlyAnnotations },
});

export const routeAgentToolDefinition: ToolDefinitionWithMcpOutput<
    'routeAgent',
    typeof routeAgentArgsSchema,
    typeof routeAgentArgsSchema,
    undefined,
    typeof routeAgentStructuredOutputSchema
> = defineTool({
    name: 'routeAgent',
    title: 'Route agent',
    description:
        'Select the best AI agent for a user request within the required projectUuid when agent-specific scope is useful and routing is available. Pass the returned agentUuid explicitly to subsequent scoped tools. If routing is unavailable, pick an agent from list_agents and pass its agentUuid explicitly; omit agentUuid when full project scope is desired. Also updates shared agent context for clients that use it.',
    availability: ['mcp'],
    inputSchema: routeAgentArgsSchema,
    mcp: {
        annotations: contextWriteAnnotations,
        structuredContentSchema: routeAgentStructuredOutputSchema,
    },
});

export const listVerifiedContentToolDefinition: ToolDefinitionWithoutMcpOutput<
    'listVerifiedContent',
    typeof emptyInputSchema,
    typeof emptyInputSchema,
    undefined
> = defineTool({
    name: 'listVerifiedContent',
    title: 'List verified content',
    description:
        'List all verified charts, dashboards, and data apps in the required projectUuid. Verified content has been reviewed and marked as trusted — use this to discover reference examples of sanctioned metrics and visualizations when building new content. Each item includes contentType (chart, dashboard, or data_app), contentUuid, name, description, space, view count, last update time, and verification metadata (who verified it and when); charts also include chartKind and exploreName. To learn the full structure of a verified item (dimensions, metrics, filters), drill into it with find_content or MCP schema-discovery tools on its explore.',
    availability: ['mcp'],
    inputSchema: emptyInputSchema,
    mcp: { annotations: readOnlyAnnotations },
});

export const runAiWritebackToolDefinition: ToolDefinitionWithMcpOutput<
    'runAiWriteback',
    typeof mcpRunAiWritebackArgsSchema,
    typeof mcpRunAiWritebackArgsSchema,
    undefined,
    typeof mcpRunAiWritebackStructuredOutputSchema
> = defineTool({
    name: 'runAiWriteback',
    title: 'Run AI writeback',
    description: MCP_TOOL_RUN_AI_WRITEBACK_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpRunAiWritebackArgsSchema,
    mcp: {
        annotations: externalWriteAnnotations,
        structuredContentSchema: mcpRunAiWritebackStructuredOutputSchema,
    },
});

export const getAiWritebackStatusToolDefinition: ToolDefinitionWithMcpOutput<
    'getAiWritebackStatus',
    typeof mcpGetAiWritebackStatusArgsSchema,
    typeof mcpGetAiWritebackStatusArgsSchema,
    undefined,
    typeof mcpGetAiWritebackStatusStructuredOutputSchema
> = defineTool({
    name: 'getAiWritebackStatus',
    title: 'Get AI writeback status',
    description: MCP_TOOL_GET_AI_WRITEBACK_STATUS_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpGetAiWritebackStatusArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpGetAiWritebackStatusStructuredOutputSchema,
    },
});

export const getDataAppBuildStatusToolDefinition: ToolDefinitionWithMcpOutput<
    'getDataAppBuildStatus',
    typeof mcpGetDataAppBuildStatusArgsSchema,
    typeof mcpGetDataAppBuildStatusArgsSchema,
    undefined,
    typeof mcpGetDataAppBuildStatusStructuredOutputSchema
> = defineTool({
    name: 'getDataAppBuildStatus',
    title: 'Get data app build status',
    description: MCP_TOOL_GET_DATA_APP_BUILD_STATUS_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpGetDataAppBuildStatusArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpGetDataAppBuildStatusStructuredOutputSchema,
    },
});

export const createCustomChartTypeToolDefinition: ToolDefinitionWithMcpOutput<
    'createCustomChartType',
    typeof mcpCreateCustomChartTypeArgsSchema,
    typeof mcpCreateCustomChartTypeArgsSchema,
    undefined,
    typeof mcpCustomChartTypeBuildStartedOutputSchema
> = defineTool({
    name: 'createCustomChartType',
    title: 'Create custom chart type',
    description: MCP_TOOL_CREATE_CUSTOM_CHART_TYPE_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpCreateCustomChartTypeArgsSchema,
    mcp: {
        annotations: writeAnnotations,
        structuredContentSchema: mcpCustomChartTypeBuildStartedOutputSchema,
    },
});

// MCP counterpart of findCustomChartTypes: structured output, read-only.
export const mcpFindCustomChartTypesToolDefinition: ToolDefinitionWithMcpOutput<
    'findCustomChartTypes',
    typeof mcpFindCustomChartTypesArgsSchema,
    typeof mcpFindCustomChartTypesArgsSchema,
    undefined,
    typeof mcpFindCustomChartTypesOutputSchema
> = defineTool({
    name: 'findCustomChartTypes',
    title: 'Find custom chart types',
    description: MCP_TOOL_FIND_CUSTOM_CHART_TYPES_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpFindCustomChartTypesArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpFindCustomChartTypesOutputSchema,
    },
});

export const mcpListCustomChartTypesToolDefinition: ToolDefinitionWithMcpOutput<
    'listCustomChartTypes',
    typeof mcpListCustomChartTypesArgsSchema,
    typeof mcpListCustomChartTypesArgsSchema,
    undefined,
    typeof mcpListCustomChartTypesOutputSchema
> = defineTool({
    name: 'listCustomChartTypes',
    title: 'List custom chart types',
    description: MCP_TOOL_LIST_CUSTOM_CHART_TYPES_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpListCustomChartTypesArgsSchema,
    mcp: {
        annotations: readOnlyAnnotations,
        structuredContentSchema: mcpListCustomChartTypesOutputSchema,
    },
});

export const iterateCustomChartTypeToolDefinition: ToolDefinitionWithMcpOutput<
    'iterateCustomChartType',
    typeof mcpIterateCustomChartTypeArgsSchema,
    typeof mcpIterateCustomChartTypeArgsSchema,
    undefined,
    typeof mcpCustomChartTypeBuildStartedOutputSchema
> = defineTool({
    name: 'iterateCustomChartType',
    title: 'Iterate on custom chart type',
    description: MCP_TOOL_ITERATE_CUSTOM_CHART_TYPE_DESCRIPTION,
    availability: ['mcp'],
    inputSchema: mcpIterateCustomChartTypeArgsSchema,
    mcp: {
        annotations: writeAnnotations,
        structuredContentSchema: mcpCustomChartTypeBuildStartedOutputSchema,
    },
});

type AgentToolDefinitionsByName = {
    findExplores: typeof findExploresToolDefinition;
    findCustomChartTypes: typeof findCustomChartTypesToolDefinition;
    findFields: typeof findFieldsToolDefinition;
    searchSemanticLayer: typeof searchSemanticLayerToolDefinition;
    analyzeFieldImpact: typeof analyzeFieldImpactToolDefinition;
    findContent: typeof findContentToolDefinition;
    searchFieldValues: typeof searchFieldValuesToolDefinition;
    generateVisualization: typeof generateVisualizationToolDefinition;
    runQuery: typeof runQueryToolDefinition;
    runSql: typeof runSqlToolDefinition;
    query: typeof queryToolDefinition;
    runComposerQueries: typeof runComposerQueriesToolDefinition;
    visualize: typeof visualizeToolDefinition;
    discoverFields: typeof discoverFieldsToolDefinition;
    grepFields: typeof grepFieldsToolDefinition;
    getMetadata: typeof getMetadataToolDefinition;
    generateDashboard: typeof generateDashboardToolDefinition;
    generateHashes: typeof generateHashesToolDefinition;
    generateUuids: typeof generateUuidsToolDefinition;
    getDashboardCharts: typeof getDashboardChartsToolDefinition;
    readContent: typeof readContentToolDefinition;
    resolveUrl: typeof resolveUrlToolDefinition;
    editContent: typeof editContentToolDefinition;
    createContent: typeof createContentToolDefinition;
    createScheduledDelivery: typeof createScheduledDeliveryToolDefinition;
    updateUserName: typeof updateUserNameToolDefinition;
    askUser: typeof askUserToolDefinition;
    readPage: typeof readPageToolDefinition;
    navigateTo: typeof navigateToToolDefinition;
    setDashboardFilters: typeof setDashboardFiltersToolDefinition;
    runContentQuery: typeof runContentQueryToolDefinition;
    listContent: typeof listContentToolDefinition;
    loadSkill: typeof loadSkillToolDefinition;
    loadProjectContext: typeof loadProjectContextToolDefinition;
    loadMcpTools: typeof loadMcpToolsToolDefinition;
    generateDataApp: typeof generateDataAppToolDefinition;
    iterateDataApp: typeof iterateDataAppToolDefinition;
    listDataAppThemes: typeof listDataAppThemesToolDefinition;
    listDataAppConnections: typeof listDataAppConnectionsToolDefinition;
    editDbtProject: typeof editDbtProjectToolDefinition;
    write: typeof writeToolDefinition;
    editProjectContext: typeof editProjectContextToolDefinition;
    proposeSemanticLayerChange: typeof proposeSemanticLayerChangeToolDefinition;
    listChanges: typeof listChangesToolDefinition;
    readSemanticModel: typeof readSemanticModelToolDefinition;
    draftProjectContext: typeof draftProjectContextToolDefinition;
    syncDbtProject: typeof syncDbtProjectToolDefinition;
    exploreRepo: typeof exploreRepoToolDefinition;
    discoverRepos: typeof discoverReposToolDefinition;
    listWorkstreams: typeof listWorkstreamsToolDefinition;
    closePullRequest: typeof closePullRequestToolDefinition;
    getPullRequestDiff: typeof getPullRequestDiffToolDefinition;
    runMetricQuery: typeof runMetricQueryToolDefinition;
    runSavedChart: typeof runSavedChartToolDefinition;
    listWarehouseTables: typeof listWarehouseTablesToolDefinition;
    describeWarehouseTable: typeof describeWarehouseTableToolDefinition;
    grepWarehouseColumns: typeof grepWarehouseColumnsToolDefinition;
    verify: typeof verifyToolDefinition;
    read: typeof readToolDefinition;
    listKnowledgeDocuments: typeof listKnowledgeDocumentsToolDefinition;
    getKnowledgeDocumentContent: typeof getKnowledgeDocumentContentToolDefinition;
    readPinnedThread: typeof readPinnedThreadToolDefinition;
    readAttachments: typeof readAttachmentsToolDefinition;
    submitResearchReport: typeof submitResearchReportToolDefinition;
    delegateResearchTask: typeof delegateResearchTaskToolDefinition;
    submitWorkerFindings: typeof submitWorkerFindingsToolDefinition;
    findCharts: typeof findChartsToolDefinition;
    findDashboards: typeof findDashboardsToolDefinition;
    listProjects: typeof listProjectsToolDefinition;
    getProjectInfo: typeof getProjectInfoToolDefinition;
};

export const agentToolDefinitionsByName: AgentToolDefinitionsByName = {
    findExplores: findExploresToolDefinition,
    findCustomChartTypes: findCustomChartTypesToolDefinition,
    findFields: findFieldsToolDefinition,
    searchSemanticLayer: searchSemanticLayerToolDefinition,
    analyzeFieldImpact: analyzeFieldImpactToolDefinition,
    findContent: findContentToolDefinition,
    searchFieldValues: searchFieldValuesToolDefinition,
    generateVisualization: generateVisualizationToolDefinition,
    runQuery: runQueryToolDefinition,
    runSql: runSqlToolDefinition,
    query: queryToolDefinition,
    runComposerQueries: runComposerQueriesToolDefinition,
    visualize: visualizeToolDefinition,
    discoverFields: discoverFieldsToolDefinition,
    grepFields: grepFieldsToolDefinition,
    getMetadata: getMetadataToolDefinition,
    generateDashboard: generateDashboardToolDefinition,
    generateHashes: generateHashesToolDefinition,
    generateUuids: generateUuidsToolDefinition,
    getDashboardCharts: getDashboardChartsToolDefinition,
    readContent: readContentToolDefinition,
    resolveUrl: resolveUrlToolDefinition,
    editContent: editContentToolDefinition,
    createContent: createContentToolDefinition,
    createScheduledDelivery: createScheduledDeliveryToolDefinition,
    updateUserName: updateUserNameToolDefinition,
    askUser: askUserToolDefinition,
    readPage: readPageToolDefinition,
    navigateTo: navigateToToolDefinition,
    setDashboardFilters: setDashboardFiltersToolDefinition,
    runContentQuery: runContentQueryToolDefinition,
    listContent: listContentToolDefinition,
    loadSkill: loadSkillToolDefinition,
    loadProjectContext: loadProjectContextToolDefinition,
    loadMcpTools: loadMcpToolsToolDefinition,
    generateDataApp: generateDataAppToolDefinition,
    iterateDataApp: iterateDataAppToolDefinition,
    listDataAppThemes: listDataAppThemesToolDefinition,
    listDataAppConnections: listDataAppConnectionsToolDefinition,
    editDbtProject: editDbtProjectToolDefinition,
    write: writeToolDefinition,
    editProjectContext: editProjectContextToolDefinition,
    proposeSemanticLayerChange: proposeSemanticLayerChangeToolDefinition,
    listChanges: listChangesToolDefinition,
    readSemanticModel: readSemanticModelToolDefinition,
    draftProjectContext: draftProjectContextToolDefinition,
    syncDbtProject: syncDbtProjectToolDefinition,
    exploreRepo: exploreRepoToolDefinition,
    discoverRepos: discoverReposToolDefinition,
    listWorkstreams: listWorkstreamsToolDefinition,
    closePullRequest: closePullRequestToolDefinition,
    getPullRequestDiff: getPullRequestDiffToolDefinition,
    runMetricQuery: runMetricQueryToolDefinition,
    runSavedChart: runSavedChartToolDefinition,
    listWarehouseTables: listWarehouseTablesToolDefinition,
    describeWarehouseTable: describeWarehouseTableToolDefinition,
    grepWarehouseColumns: grepWarehouseColumnsToolDefinition,
    verify: verifyToolDefinition,
    read: readToolDefinition,
    listKnowledgeDocuments: listKnowledgeDocumentsToolDefinition,
    getKnowledgeDocumentContent: getKnowledgeDocumentContentToolDefinition,
    readPinnedThread: readPinnedThreadToolDefinition,
    readAttachments: readAttachmentsToolDefinition,
    submitResearchReport: submitResearchReportToolDefinition,
    delegateResearchTask: delegateResearchTaskToolDefinition,
    submitWorkerFindings: submitWorkerFindingsToolDefinition,
    findCharts: findChartsToolDefinition,
    findDashboards: findDashboardsToolDefinition,
    listProjects: listProjectsToolDefinition,
    getProjectInfo: getProjectInfoToolDefinition,
};

export type AgentToolName = keyof typeof agentToolDefinitionsByName;

export const isAgentToolName = (toolName: string): toolName is AgentToolName =>
    Object.prototype.hasOwnProperty.call(agentToolDefinitionsByName, toolName);

export const builtInToolDefinitions: readonly ToolDefinitionInstance[] = [
    findExploresToolDefinition,
    findCustomChartTypesToolDefinition,
    findFieldsToolDefinition,
    searchSemanticLayerToolDefinition,
    analyzeFieldImpactToolDefinition,
    findContentToolDefinition,
    searchFieldValuesToolDefinition,
    generateVisualizationToolDefinition,
    runQueryToolDefinition,
    runSqlToolDefinition,
    queryToolDefinition,
    runComposerQueriesToolDefinition,
    visualizeToolDefinition,
    getQueryResultToolDefinition,
    renderChartToolDefinition,
    discoverFieldsToolDefinition,
    grepFieldsToolDefinition,
    getMetadataToolDefinition,
    generateDashboardToolDefinition,
    generateHashesToolDefinition,
    generateUuidsToolDefinition,
    getDashboardChartsToolDefinition,
    readContentToolDefinition,
    resolveUrlToolDefinition,
    editContentToolDefinition,
    createContentToolDefinition,
    createScheduledDeliveryToolDefinition,
    updateUserNameToolDefinition,
    askUserToolDefinition,
    readPageToolDefinition,
    navigateToToolDefinition,
    setDashboardFiltersToolDefinition,
    runContentQueryToolDefinition,
    listContentToolDefinition,
    loadSkillToolDefinition,
    loadProjectContextToolDefinition,
    loadMcpToolsToolDefinition,
    generateDataAppToolDefinition,
    iterateDataAppToolDefinition,
    listDataAppThemesToolDefinition,
    listDataAppConnectionsToolDefinition,
    editDbtProjectToolDefinition,
    writeToolDefinition,
    editProjectContextToolDefinition,
    proposeSemanticLayerChangeToolDefinition,
    listChangesToolDefinition,
    readSemanticModelToolDefinition,
    draftProjectContextToolDefinition,
    syncDbtProjectToolDefinition,
    exploreRepoToolDefinition,
    discoverReposToolDefinition,
    listWorkstreamsToolDefinition,
    closePullRequestToolDefinition,
    getPullRequestDiffToolDefinition,
    runMetricQueryToolDefinition,
    runSavedChartToolDefinition,
    listWarehouseTablesToolDefinition,
    describeWarehouseTableToolDefinition,
    grepWarehouseColumnsToolDefinition,
    verifyToolDefinition,
    readToolDefinition,
    listKnowledgeDocumentsToolDefinition,
    getKnowledgeDocumentContentToolDefinition,
    readPinnedThreadToolDefinition,
    readAttachmentsToolDefinition,
    submitResearchReportToolDefinition,
    delegateResearchTaskToolDefinition,
    submitWorkerFindingsToolDefinition,
    findChartsToolDefinition,
    findDashboardsToolDefinition,
    getLightdashVersionToolDefinition,
    listExploresToolDefinition,
    listSkillsToolDefinition,
    readSkillToolDefinition,
    readSkillResourceToolDefinition,
    listProjectsToolDefinition,
    mcpListProjectsToolDefinition,
    getProjectInfoToolDefinition,
    getContextToolDefinition,
    listAgentsToolDefinition,
    routeAgentToolDefinition,
    listVerifiedContentToolDefinition,
    runAiWritebackToolDefinition,
    getAiWritebackStatusToolDefinition,
    getDataAppBuildStatusToolDefinition,
    createCustomChartTypeToolDefinition,
    iterateCustomChartTypeToolDefinition,
    mcpFindCustomChartTypesToolDefinition,
    mcpListCustomChartTypesToolDefinition,
] as const;

export type BuiltInToolDefinition = ToolDefinitionInstance;

export const agentToolDefinitions: readonly ToolDefinitionInstance[] =
    builtInToolDefinitions.filter((tool) =>
        tool.availability.includes('agent'),
    );

export type AgentToolDefinition = (typeof agentToolDefinitions)[number];

export const mcpCreateContentToolDefinition = defineTool({
    name: 'createContent',
    title: 'Create content',
    description: MCP_CREATE_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: mcpCreateContentArgsSchema,
    mcp: { name: 'create_content', annotations: writeAnnotations },
});

export const mcpReadContentToolDefinition = defineTool({
    name: 'readContent',
    title: 'Read content',
    description: MCP_READ_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: mcpReadContentArgsSchema,
    mcp: { name: 'read_content', annotations: readOnlyAnnotations },
});

export const mcpEditContentToolDefinition = defineTool({
    name: 'editContent',
    title: 'Edit content',
    description: MCP_EDIT_CONTENT_DESCRIPTION,
    availability: ['agent', 'mcp'],
    inputSchema: mcpEditContentArgsSchema,
    mcp: { name: 'edit_content', annotations: writeAnnotations },
});

// Agent tools for an actor who can save Documents but not charts or dashboards.
export const documentCreateContentToolDefinition = defineTool({
    name: 'createContent',
    title: 'Create content',
    description: DOCUMENT_CREATE_CONTENT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: documentCreateContentArgsSchema,
});

export const documentEditContentToolDefinition = defineTool({
    name: 'editContent',
    title: 'Edit content',
    description: DOCUMENT_EDIT_CONTENT_DESCRIPTION,
    availability: ['agent'],
    inputSchema: documentEditContentArgsSchema,
});

export const mcpToolDefinitions: readonly ToolDefinitionInstance[] =
    builtInToolDefinitions.filter((tool) => tool.availability.includes('mcp'));

export type McpToolDefinition = (typeof mcpToolDefinitions)[number];

export const agentToolNames = agentToolDefinitions.map((tool) => tool.name) as [
    string,
    ...string[],
];

export const mcpToolNames = mcpToolDefinitions.map(
    (tool) => tool.for('mcp').name,
) as [string, ...string[]];

export const mcpToolDefinitionsByName = Object.fromEntries(
    mcpToolDefinitions.map((tool) => [tool.for('mcp').name, tool]),
) as Record<string, McpToolDefinition>;
