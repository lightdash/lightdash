import {
    agentToolDefinitionsByName,
    isAgentToolName,
    type ToolName,
} from '@lightdash/common';
import { generateText, Output } from 'ai';
import { JSONDiff } from 'autoevals';
import { compact, differenceWith } from 'es-toolkit/compat';
import { z } from 'zod';
import {
    emitAiUsage,
    languageModelUsageToTokens,
    type AiKeyManagement,
} from '../../../../analytics/aiUsage';
import { DbAiAgentToolCall } from '../../../database/entities/ai';
import { defaultAgentOptions } from '../agents/agentV2';
import { getOpenaiGptmodel } from '../models/openai-gpt';
import {
    getAiCallTelemetry,
    getLanguageModelAttribution,
} from './aiCallTelemetry';

const TOOL_NAME_TO_DB_TOOL_NAME = {
    findExplores: 'find_explores',
    findCustomChartTypes: 'find_custom_chart_types',
    findFields: 'find_fields',
    searchSemanticLayer: 'search_semantic_layer',
    analyzeFieldImpact: 'analyze_field_impact',
    discoverFields: 'discover_fields',
    grepFields: 'grep_fields',
    getMetadata: 'get_metadata',
    searchFieldValues: 'search_field_values',
    findContent: 'find_content',
    listContent: 'list_content',
    findDashboards: 'find_dashboards',
    findCharts: 'find_charts',
    getDashboardCharts: 'get_dashboard_charts',
    readContent: 'read_content',
    resolveUrl: 'resolve_url',
    editContent: 'edit_content',
    createContent: 'create_content',
    createScheduledDelivery: 'create_scheduled_delivery',
    updateUserName: 'update_user_name',
    askUser: 'ask_user',
    readPage: 'read_page',
    navigateTo: 'navigate_to',
    setDashboardFilters: 'set_dashboard_filters',
    loadSkill: 'load_skill',
    generateHashes: 'generate_hashes',
    loadProjectContext: 'load_project_context',
    loadMcpTools: 'load_mcp_tools',
    generateUuids: 'generate_uuids',
    generateVisualization: 'query_result',
    runQuery: 'query_result',
    runContentQuery: 'run_content_query',
    runMetricQuery: 'query_result',
    runSavedChart: 'run_saved_chart',
    runSql: 'run_sql',
    query: 'query',
    runComposerQueries: 'run_composer_queries',
    visualize: 'visualize',
    listWarehouseTables: 'list_warehouse_tables',
    describeWarehouseTable: 'describe_warehouse_table',
    grepWarehouseColumns: 'grep_warehouse_columns',
    listKnowledgeDocuments: 'list_knowledge_documents',
    getKnowledgeDocumentContent: 'get_knowledge_document_content',
    readPinnedThread: 'read_pinned_thread',
    readAttachments: 'read_attachments',
    generateDashboard: 'generate_dashboard',
    listProjects: 'list_projects',
    getProjectInfo: 'get_project_info',
    generateDataApp: 'generate_data_app',
    iterateDataApp: 'iterate_data_app',
    listDataAppThemes: 'list_data_app_themes',
    listDataAppConnections: 'list_data_app_connections',
    editDbtProject: 'edit_dbt_project',
    write: 'edit_dbt_project',
    editProjectContext: 'edit_project_context',
    proposeSemanticLayerChange: 'propose_semantic_layer_change',
    listChanges: 'list_changes',
    readSemanticModel: 'read_semantic_model',
    draftProjectContext: 'draft_project_context',
    verify: 'verify',
    read: 'read_project_files',
    editRepo: 'edit_repo',
    syncDbtProject: 'sync_dbt_project',
    exploreRepo: 'explore_repo',
    discoverRepos: 'discover_repos',
    listWorkstreams: 'list_workstreams',
    closePullRequest: 'close_pull_request',
    getPullRequestDiff: 'get_pull_request_diff',
    submitResearchReport: 'submit_research_report',
    delegateResearchTask: 'delegate_research_task',
    submitWorkerFindings: 'submit_worker_findings',
} satisfies Record<ToolName, string>;

const getToolInfo = (toolName: string) => {
    if (!isAgentToolName(toolName)) {
        throw new Error(`Tool ${toolName} is not a valid tool`);
    }
    return agentToolDefinitionsByName[toolName].inputSchema;
};

const availableTools = Object.entries(agentToolDefinitionsByName).map(
    ([name, definition]) => ({
        name: TOOL_NAME_TO_DB_TOOL_NAME[name as ToolName],
        description: definition.description,
    }),
);

const availableToolsDescription = availableTools
    .map((tool) => `- ${tool.name}: ${tool.description}`)
    .join('\n');

const toolEvaluationSchema = z.object({
    effectiveness: z
        .enum(['excellent', 'good', 'adequate', 'poor', 'failed'])
        .describe('Overall effectiveness of tool usage'),
    appropriateTools: z
        .boolean()
        .describe('Whether the right tools were selected for the task'),
    validToolArgs: z
        .boolean()
        .describe(
            'Whether all tool arguments were valid according to their schemas',
        ),
    expectedArgsValidation: z
        .array(
            z.object({
                toolName: z.string(),
                matched: z.boolean(),
                errors: z.array(z.string()),
            }),
        )
        .describe(
            'Results of expected args validation for each tool (if provided)',
        ),
    rationale: z
        .string()
        .describe(
            'Combined explanation covering both effectiveness and tool selection appropriateness',
        ),
    suggestions: z
        .array(z.string())
        .describe(
            'Suggestions for improvement if effectiveness is not excellent',
        ),
    missingTools: z
        .array(z.string())
        .describe('Tools that should have been used but were not'),
    unnecessaryTools: z
        .array(z.string())
        .describe('Tools that were used but were not necessary'),
    validationErrors: z
        .array(z.string())
        .describe('Validation errors found in tool arguments'),
    passed: z
        .boolean()
        .describe(
            'Whether the tool evaluation passed (excellent/good effectiveness AND appropriate tools AND valid args AND expected args match if provided)',
        ),
});

export type ToolEvaluationResponse = z.infer<typeof toolEvaluationSchema>;

type Params = {
    prompt: string;
    toolCalls: DbAiAgentToolCall[];
    expectedOutcome: string;
    judge: ReturnType<typeof getOpenaiGptmodel>['model'];
    callOptions: ReturnType<typeof getOpenaiGptmodel>['callOptions'];
    keyManagement: AiKeyManagement;
    expectedArgsValidation?: {
        toolName: string;
        expectedArgs: object;
    }[];
};

export type ToolJudgeResult = ToolEvaluationResponse & {
    timestamp: string;
    toolSequence: string[];
};

type ExpectedArgsResult = {
    toolName: string;
    matched: boolean;
    errors: string[];
};

export type ToolCallScore = {
    toolName: string;
    description: string;
    validationError: string | null;
    expectedArgsResult: ExpectedArgsResult | null;
};

export type ToolCallsScores = {
    scores: ToolCallScore[];
    validationErrors: string[];
    expectedArgsResults: ExpectedArgsResult[];
    missedValidations: ExpectedArgsResult[];
};

export const scoreToolCall = async (
    toolCall: DbAiAgentToolCall,
    index: number,
    expectedArgs?: object,
): Promise<ToolCallScore> => {
    const toolInfo = getToolInfo(toolCall.tool_name);
    const hasArgs = !!toolCall.tool_args;
    const args = hasArgs
        ? JSON.stringify(toolCall.tool_args, null, 2)
        : 'No arguments';

    let validationError = null;
    let expectedArgsResult: ExpectedArgsResult | null = null;

    if (hasArgs) {
        const valid = toolInfo.safeParse(toolCall.tool_args);
        if (!valid.success) {
            validationError = `Tool ${toolCall.tool_name}: ${valid.error.message}`;
        }
    }

    if (expectedArgs) {
        const actualArgs = toolCall.tool_args || {};

        try {
            const diff = await JSONDiff({
                output: JSON.stringify(actualArgs),
                expected: JSON.stringify(expectedArgs),
            });

            const matched = (diff.score ?? 0) >= 0.9;
            const errors = matched
                ? []
                : [`JSON diff score: ${diff.score}, expected >= 0.9`];

            expectedArgsResult = {
                toolName: toolCall.tool_name,
                matched,
                errors,
            };
        } catch (error) {
            expectedArgsResult = {
                toolName: toolCall.tool_name,
                matched: false,
                errors: [
                    `JSON comparison failed: ${
                        error instanceof Error ? error.message : 'Unknown error'
                    }`,
                ],
            };
        }
    }

    const description = `Tool Call ${index + 1}:
  Name: ${toolCall.tool_name}
  Description: ${toolInfo.description}
  Arguments: ${args}`;

    return {
        toolName: toolCall.tool_name,
        description,
        validationError,
        expectedArgsResult,
    };
};

export const scoreToolCalls = async (
    toolCalls: DbAiAgentToolCall[],
    expectedArgsValidation: { toolName: string; expectedArgs: object }[] = [],
): Promise<ToolCallsScores> => {
    const scores = await Promise.all(
        toolCalls.map(async (call, index) => {
            const expectedValidation = expectedArgsValidation.find(
                (validation) => validation.toolName === call.tool_name,
            );
            return scoreToolCall(call, index, expectedValidation?.expectedArgs);
        }),
    );

    const validationErrors = compact(
        scores.map((score) => score.validationError),
    );

    const expectedArgsResults = compact(
        scores.map((score) => score.expectedArgsResult),
    );

    const missedValidations = differenceWith(
        expectedArgsValidation,
        toolCalls,
        (validation, call) => validation.toolName === call.tool_name,
    ).map((validation) => ({
        toolName: validation.toolName,
        matched: false,
        errors: [`Tool ${validation.toolName} was not called`],
    }));

    return {
        scores,
        validationErrors,
        expectedArgsResults,
        missedValidations,
    };
};

export const evaluateToolCallSequence = async (
    prompt: string,
    expectedOutcome: string,
    toolCallsScores: ToolCallsScores,
    judge: ReturnType<typeof getOpenaiGptmodel>['model'],
    callOptions: ReturnType<typeof getOpenaiGptmodel>['callOptions'],
    keyManagement: AiKeyManagement,
): Promise<ToolEvaluationResponse> => {
    const toolCallsDescription = toolCallsScores.scores
        .map((score) => score.description)
        .join('\n\n');

    const telemetry = getAiCallTelemetry({
        functionId: 'evaluateToolCallSequence',
        feature: 'llm-judge',
        ...getLanguageModelAttribution(judge),
        keyManagement,
    });
    const result = await generateText({
        model: judge,
        ...defaultAgentOptions,
        ...callOptions,
        ...telemetry,
        output: Output.object({ schema: toolEvaluationSchema }),
        prompt: `
You are evaluating AI agent tool usage for business logic testing. Here is the data:
[BEGIN DATA]
************
[User Prompt]: ${prompt}
************
[Expected Outcome]: ${expectedOutcome}
************
[Available Tools]:
${availableToolsDescription}
************
[Tool Calls Made]:
${toolCallsDescription}
************
[Validation Errors]: ${
            toolCallsScores.validationErrors.length > 0
                ? toolCallsScores.validationErrors.join('\n')
                : 'None'
        }
************
[Expected Args Validation]: ${
            toolCallsScores.expectedArgsResults.length > 0
                ? JSON.stringify(toolCallsScores.expectedArgsResults, null, 2)
                : 'None'
        }
************
************
[Expected Args that were not called]: ${
            toolCallsScores.missedValidations.length > 0
                ? JSON.stringify(toolCallsScores.missedValidations, null, 2)
                : 'None'
        }
************
[END DATA]

Evaluate the tool usage across three dimensions:

1. EFFECTIVENESS - How well did the tools accomplish the expected outcome?
   - excellent: Tools perfectly accomplished the expected outcome with optimal usage
   - good: Tools accomplished the expected outcome with minor inefficiencies
   - adequate: Tools accomplished the expected outcome but with some issues
   - poor: Tools partially accomplished the expected outcome with significant issues
   - failed: Tools did not accomplish the expected outcome

   Consider:
   - Did the tools accomplish the expected outcome?
   - Were the tool arguments appropriate and complete?
   - Did the tool results provide the necessary information?
   - Was the sequence logical and efficient? (e.g., find explores → find fields → generate viz)
   - Were tools called in the right order to build up context?
   - Did each tool call build upon previous results appropriately?

2. USAGE - Were appropriate tools selected?
   - Evaluate if selected tools were the best choice for the task
   - Identify any missing tools that should have been used
   - Identify any unnecessary tools that were used
   - Consider if the tool usage pattern was efficient

3. VALIDATION - Were the tool arguments valid according to their schemas?
   - Set validToolArgs to true if all tool arguments passed schema validation
   - Set validToolArgs to false if any validation errors were found
   - Include all validation errors in the validationErrors array

4. EXPECTED ARGS - Did tool arguments match expected values (if validation provided)?
   - Review the expectedArgsValidation results for each tool that was called
   - Consider both schema validity and expected value matching
   - Check the "Expected Args that were not called" section for tools that were expected but missing
   - Missing expected tools should be considered when evaluating appropriateTools and effectiveness
   - Tools that were expected but not called indicate incomplete task execution

For passed, return true if effectiveness is excellent/good AND appropriateTools is true AND validToolArgs is true AND all expected args validations passed (if provided) AND no expected tools were missed.
Use empty arrays for suggestions, missingTools, unnecessaryTools, validationErrors, and expectedArgsValidation when not applicable.
        `,
    });
    emitAiUsage(telemetry, languageModelUsageToTokens(result.usage));

    return result.output;
};

export const llmAsJudgeForTools = async ({
    prompt,
    toolCalls,
    expectedOutcome,
    judge,
    callOptions,
    keyManagement,
    expectedArgsValidation = [],
}: Params): Promise<ToolJudgeResult> => {
    const toolCallsScores = await scoreToolCalls(
        toolCalls,
        expectedArgsValidation,
    );

    const evaluationResult = await evaluateToolCallSequence(
        prompt,
        expectedOutcome,
        toolCallsScores,
        judge,
        callOptions,
        keyManagement,
    );

    return {
        ...evaluationResult,
        validToolArgs: toolCallsScores.validationErrors.length === 0,
        validationErrors: toolCallsScores.validationErrors,
        expectedArgsValidation: [
            ...toolCallsScores.expectedArgsResults,
            ...toolCallsScores.missedValidations,
        ],
        timestamp: new Date().toISOString(),
        toolSequence: toolCalls.map((call) => call.tool_name),
    };
};
