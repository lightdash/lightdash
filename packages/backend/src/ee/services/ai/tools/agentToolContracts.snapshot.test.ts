import {
    agentToolDefinitions,
    agentToolDefinitionsByName,
    AI_DEFAULT_MAX_QUERY_LIMIT,
    queryConfigBaseSchema,
} from '@lightdash/common';
import { asSchema, type FlexibleSchema, type ToolSet } from 'ai';
import { DISTILL_TOOL_POLICIES } from '../../AiAgentMemoryService/transcriptToolPolicy';
import type { PromptSection } from '../loadout';
import { getSystemPromptV2 } from '../prompts/systemV2';
import { AgentContext } from '../utils/AgentContext';
import { getStaticToolDescription } from '../utils/toolDescription';
import { getAnalyzeFieldImpact } from './analyzeFieldImpact';
import { getClosePullRequest } from './closePullRequest';
import { getCreateContent } from './createContent';
import { getCreateScheduledDelivery } from './createScheduledDelivery';
import { getDescribeWarehouseTable } from './describeWarehouseTable';
import { getDiscoverRepos } from './discoverRepos';
import { getEditContent } from './editContent';
import { getEditDbtProject, getWrite } from './editDbtProject';
import { getEditProjectContext } from './editProjectContext';
import { getExploreRepo } from './exploreRepo';
import { getExportChartAsCode } from './exportChartAsCode';
import { getFindContent } from './findContent';
import { getFindCustomChartTypes } from './findCustomChartTypes';
import { getGenerateDashboardV2 } from './generateDashboardV2';
import { getGenerateDataApp } from './generateDataApp';
import { getGenerateHashes } from './generateHashes';
import { getGenerateUuids } from './generateUuids';
import { getGetDashboardCharts } from './getDashboardCharts';
import { getGetKnowledgeDocumentContent } from './getKnowledgeDocumentContent';
import { getGetMetadata } from './getMetadata';
import { getGetProjectInfo } from './getProjectInfo';
import { getGetPullRequestDiff } from './getPullRequestDiff';
import { getGrepFields } from './grepFields';
import { getIterateDataApp } from './iterateDataApp';
import { getListContent } from './listContent';
import { getListDataAppConnections } from './listDataAppConnections';
import { getListDataAppThemes } from './listDataAppThemes';
import { getListKnowledgeDocuments } from './listKnowledgeDocuments';
import { getListProjects } from './listProjects';
import { getListWarehouseTables } from './listWarehouseTables';
import { getListWorkstreams } from './listWorkstreams';
import { getLoadAgentTools } from './loadAgentTools';
import { getLoadMcpTools } from './loadMcpTools';
import { getLoadSkill } from './loadSkill';
import { getReadContent } from './readContent';
import { getRunComposerQueries } from './runComposerQueries';
import { getRunContentQuery } from './runContentQuery';
import { getRunQuery } from './runQuery';
import { getRunSavedChart } from './runSavedChart';
import { getRunSql } from './runSql';
import { getSearchFieldValues } from './searchFieldValues';
import { getSearchSemanticLayer } from './searchSemanticLayer';
import { getUpdateUserName } from './updateUserName';
import { getVisualize } from './visualize';

const schemaToJson = (schema: FlexibleSchema | undefined): unknown => {
    if (!schema) {
        return null;
    }

    return asSchema(schema).jsonSchema;
};

type SnapshotTool = {
    description?: ToolSet[string]['description'];
    inputSchema?: FlexibleSchema;
    outputSchema?: FlexibleSchema;
};

const agentToolSnapshot = (name: string, toolDefinition: SnapshotTool) => ({
    name,
    description: getStaticToolDescription(toolDefinition),
    inputSchema: schemaToJson(toolDefinition.inputSchema),
    ...(toolDefinition.outputSchema
        ? { outputSchema: schemaToJson(toolDefinition.outputSchema) }
        : {}),
});

const sharedAgentToolDefinitionNames = agentToolDefinitions.map(
    (toolDefinition) => toolDefinition.for('agent').name,
);

const makeAgentTools = (enableFilterExpressions = false) => {
    const noop = vi.fn();
    const noopAsync = vi.fn().mockResolvedValue(undefined);

    return {
        describeWarehouseTable: getDescribeWarehouseTable({
            describeWarehouseTable: noop,
        }),
        // Historical contract retained so persisted discoverFields calls still
        // parse and render, although the agent no longer executes this tool.
        discoverFields: agentToolDefinitionsByName.discoverFields.for('agent'),
        createContent: getCreateContent({
            siteUrl: 'https://app.lightdash.cloud',
            createContent: noop,
        }),
        createScheduledDelivery: getCreateScheduledDelivery({
            siteUrl: 'https://app.lightdash.cloud',
            createScheduledDelivery: noop,
        }),
        updateUserName: getUpdateUserName({ updateUserName: noopAsync }),
        editContent: getEditContent({
            prepareComposerChartEdit: null,
            siteUrl: 'https://app.lightdash.cloud',
            editContent: noop,
        }),
        findContent: getFindContent({
            findContent: noop,
            siteUrl: 'https://lightdash.example',
            toolDescriptionMaxChars: 600,
            dashboardDetailsToolName: 'readContent',
            trackCoverage: noop,
        }),
        findCustomChartTypes: getFindCustomChartTypes({
            findCustomChartTypes: noop,
            updateProgress: noopAsync,
        }),
        generateDashboard: getGenerateDashboardV2({
            agentContext: new AgentContext([]),
            createOrUpdateArtifact: noop,
            getPrompt: noop,
            enableFilterExpressions,
        }),
        generateHashes: getGenerateHashes(),
        generateUuids: getGenerateUuids(),
        getDashboardCharts: getGetDashboardCharts({
            getDashboardCharts: noop,
            pageSize: 25,
            siteUrl: 'https://lightdash.example',
        }),
        getKnowledgeDocumentContent: getGetKnowledgeDocumentContent({
            getKnowledgeDocumentContent: noop,
        }),
        getProjectInfo: getGetProjectInfo({ getProjectInfo: noop }),
        listContent: getListContent({
            siteUrl: 'https://app.lightdash.cloud',
            listContent: noop,
        }),
        listKnowledgeDocuments: getListKnowledgeDocuments({
            listKnowledgeDocuments: noop,
        }),
        listProjects: getListProjects({ listProjects: noop }),
        listWarehouseTables: getListWarehouseTables({
            listWarehouseTables: noop,
        }),
        loadSkill: getLoadSkill({ loadSkill: noop }),
        loadMcpTools: getLoadMcpTools(['mcp_linear__get_issue']),
        generateDataApp: getGenerateDataApp({ generateDataApp: noop }),
        iterateDataApp: getIterateDataApp({ iterateDataApp: noop }),
        listDataAppThemes: getListDataAppThemes({ listDataAppThemes: noop }),
        listDataAppConnections: getListDataAppConnections({
            listDataAppConnections: noop,
        }),
        editDbtProject: getEditDbtProject({ editDbtProject: noop }),
        write: getWrite({ editDbtProject: noop }),
        editProjectContext: getEditProjectContext({
            editProjectContext: noop,
        }),
        exploreRepo: getExploreRepo({ exploreRepo: noop, question: '' }),
        discoverRepos: getDiscoverRepos({ discoverRepos: noop }),
        listWorkstreams: getListWorkstreams({
            listWorkstreams: noop,
            savesWithWrite: false,
        }),
        closePullRequest: getClosePullRequest({ closePullRequest: noopAsync }),
        getPullRequestDiff: getGetPullRequestDiff({
            getPullRequestDiff: noop,
        }),
        readContent: getReadContent({
            siteUrl: 'https://app.lightdash.cloud',
            readContent: noop,
        }),
        runContentQuery: getRunContentQuery({
            enableDataAccess: true,
            getSavedChart: noop,
            getSqlChart: noop,
            runSqlChartQuery: noop,
            getComposerChart: noop,
            runComposerChartQuery: noop,
            maxLimit: 500,
            maxContextRows: Number.POSITIVE_INFINITY,
            runAsyncQuery: noop,
            runSavedChartQuery: noop,
            updateProgress: noopAsync,
            validateContent: noop,
            sqlQuerying: null,
        }),
        generateVisualization: getRunQuery({
            agentContext: new AgentContext([]),
            createOrUpdateArtifact: noop,
            enableDataAccess: true,
            slackLinksOnly: false,
            enableFilterExpressions,
            getPrompt: noop,
            maxLimit: 500,
            projectParameterDefinitions: {},
            queryTimezone: 'UTC',
            maxContextRows: Number.POSITIVE_INFINITY,
            exposeQueryUuid: false,
            runAsyncQuery: noop,
            sendFile: noop,
            updateProgress: noopAsync,
            resolveCustomChartType: noop,
            exportCustomChartTypeImage: noop,
        }),
        runSavedChart: getRunSavedChart({
            enableDataAccess: true,
            getSavedChart: noop,
            maxLimit: 500,
            maxContextRows: Number.POSITIVE_INFINITY,
            runAsyncQuery: noop,
            updateProgress: noopAsync,
        }),
        runSql: getRunSql({
            createOrUpdateArtifact: noop,
            enableDataAccess: true,
            slackLinksOnly: false,
            getPrompt: noop,
            recordSqlApproval: noop,
            isThreadSqlAutoApproved: noop,
            listSqlApprovalDecisions: noop,
            trackSqlApprovalTimeout: noop,
            storeToolResults: noop,
            runSqlJob: noop,
            sendFile: noop,
            siteUrl: 'https://lightdash.example',
            // The runSqlMaxLimit production ships when AI_COPILOT_RUN_SQL_MAX_LIMIT is unset.
            maxQueryLimit: AI_DEFAULT_MAX_QUERY_LIMIT,
            updateProgress: noopAsync,
            updateSlackMessage: noop,
            waitForSqlApproval: noop,
        }),
        query: getRunComposerQueries({
            agentContext: new AgentContext([]),
            filterValueHints: null,
            listThreadComposerQueryNodes: noop,
            registerThreadComposerQueryNodes: noop,
            enableDataAccess: true,
            canRunSql: true,
            enablePythonNodes: false,
            getPrompt: noop,
            recordSqlApproval: noop,
            isThreadSqlAutoApproved: noop,
            listSqlApprovalDecisions: noop,
            trackSqlApprovalTimeout: noop,
            storeToolResults: noop,
            siteUrl: 'https://lightdash.example',
            updateSlackMessage: noop,
            runComposerQueries: noop,
            maxQueryLimit: 500,
            updateProgress: noopAsync,
            waitForSqlApproval: noop,
            projectParameterDefinitions: {},
            queryTimezone: 'UTC',
        }),
        visualize: getVisualize({
            getPrompt: noop,
            getExplore: noop,
            listThreadComposerQueryNodes: noop,
            getThreadComposerNodeColumns: noop,
            runComposerQueries: noop,
            resolveCustomChartType: noop,
            createOrUpdateArtifact: noop,
            updateProgress: noopAsync,
            slackLinksOnly: false,
            maxQueryLimit: 500,
        }),
        searchFieldValues: getSearchFieldValues({
            searchFieldValues: noop,
            getExplore: noop,
            enableFilterExpressions,
        }),
        grepFields: getGrepFields({
            availableExplores: [],
            findExplores: noop,
            verifiedFieldUsage: new Map(),
        }),
        getMetadata: getGetMetadata({
            availableExplores: [],
            projectParameterDefinitions: {},
            queryTimezone: null,
        }),
        analyzeFieldImpact: getAnalyzeFieldImpact({
            analyzeFieldImpact: noop,
            updateProgress: noopAsync,
        }),
        searchSemanticLayer: getSearchSemanticLayer({
            searchSemanticLayer: noop,
            updateProgress: noopAsync,
            maxPageSize: 500,
            toolDescriptionMaxChars: 600,
        }),
    };
};

describe('AI agent tool contracts', () => {
    it('matches the opt-in agent toolbox loader contract', () => {
        expect(
            agentToolSnapshot('loadAgentTools', getLoadAgentTools()),
        ).toMatchSnapshot();
        expect(DISTILL_TOOL_POLICIES.loadAgentTools.result.type).toBe(
            'omit_call',
        );
    });
    it('matches the opt-in chart-as-code export contract', () => {
        expect(
            agentToolSnapshot(
                'exportChartAsCode',
                getExportChartAsCode(new AgentContext([])),
            ),
        ).toMatchSnapshot();
    });
    it.each([false, true])(
        'keeps MCP polling out of Agent query guidance: expressions=%s',
        (enableFilterExpressions) => {
            const { generateVisualization, runSql } = makeAgentTools(
                enableFilterExpressions,
            );
            const runQueryDescription =
                agentToolDefinitionsByName.runQuery.for('agent').description;
            for (const description of [
                generateVisualization.description,
                runSql.description,
                runQueryDescription,
                agentToolDefinitionsByName.runSql.for('agent').description,
            ]) {
                expect(description).not.toMatch(
                    /get_query_result|render_chart|structuredContent|nextPollAfterMs|heartbeatAt|~50s/,
                );
            }
            expect(generateVisualization.description).toContain('execution');
            expect(runQueryDescription).toContain('execution');
            expect(
                queryConfigBaseSchema.shape.parameters.description,
            ).toContain('requires parameters');
            expect(runSql.description).toContain(
                `max ${AI_DEFAULT_MAX_QUERY_LIMIT}`,
            );
        },
    );

    it('keeps artifact skill pointers out of every Agent description', () => {
        for (const definition of Object.values(agentToolDefinitionsByName)) {
            expect(definition.for('agent').description).not.toContain(
                'mcp-artifact-integration',
            );
        }
        for (const tool of Object.values(makeAgentTools(true))) {
            expect(tool.description).not.toContain('mcp-artifact-integration');
        }
    });

    it('matches the shared agent tool definition names snapshot', () => {
        expect(sharedAgentToolDefinitionNames).toMatchSnapshot();
    });

    it.each([
        {
            name: 'structured-filter',
            enableFilterExpressions: false,
            enableGenerateDataApp: false,
        },
        {
            name: 'filter-expression',
            enableFilterExpressions: true,
            enableGenerateDataApp: false,
        },
        {
            name: 'data-app',
            enableFilterExpressions: true,
            enableGenerateDataApp: true,
        },
        {
            name: 'structured-filter-with-composer',
            enableFilterExpressions: false,
            enableGenerateDataApp: false,
            composer: true,
        },
    ])(
        'matches the $name Agent system prompt snapshot',
        ({ enableFilterExpressions, enableGenerateDataApp, composer }) => {
            expect(
                getSystemPromptV2({
                    availableExplores: [],
                    date: '2026-08-27',
                    enableFilterExpressions,
                    canRunQuery: !composer,
                    promptSections: new Set<PromptSection>([
                        ...(enableGenerateDataApp
                            ? ([
                                  'contentTools',
                                  'schedulingTools',
                                  'generateDataApp',
                              ] as const)
                            : []),
                        ...(composer ? (['queryingComposer'] as const) : []),
                    ]),
                }).content,
            ).toMatchSnapshot();
        },
    );

    it('matches the current agent tool contract snapshot', () => {
        const agentTools = makeAgentTools();

        expect(
            Object.entries(agentTools).map(([name, definition]) =>
                agentToolSnapshot(name, definition as SnapshotTool),
            ),
        ).toMatchSnapshot();
    });

    it('matches the filter-expression visualization contract snapshot', () => {
        const { generateVisualization } = makeAgentTools(true);

        expect(
            agentToolSnapshot('generateVisualization', generateVisualization),
        ).toMatchSnapshot();
    });

    it('matches the filter-expression dashboard contract snapshot', () => {
        const { generateDashboard } = makeAgentTools(true);

        expect(
            agentToolSnapshot('generateDashboard', generateDashboard),
        ).toMatchSnapshot();
    });

    it('matches the filter-expression field-value contract snapshot', () => {
        const { searchFieldValues } = makeAgentTools(true);

        expect(
            agentToolSnapshot('searchFieldValues', searchFieldValues),
        ).toMatchSnapshot();
    });

    it('has an explicit memory distill policy for every shared agent tool', () => {
        expect(
            sharedAgentToolDefinitionNames.filter(
                (name) => !(name in DISTILL_TOOL_POLICIES),
            ),
        ).toEqual([]);
    });
});
