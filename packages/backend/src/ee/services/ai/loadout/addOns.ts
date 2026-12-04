import {
    DEFERRED_PROMPT_SECTIONS,
    type AddOnDefinition,
    type AddOnName,
    type AgentToolName,
    type DeferredPromptSection,
    type LoadoutInput,
} from './types';

const hasContentReads = (input: LoadoutInput): boolean =>
    input.enableDataAccess && input.enableContentReads;

const hasContentTools = (input: LoadoutInput): boolean =>
    input.enableDataAccess && input.enableContentTools;

const hasDocumentTools = (input: LoadoutInput): boolean =>
    input.enableDataAccess && input.enableDocuments;

export const hasProjectContextTool = (input: LoadoutInput): boolean =>
    input.projectContextEnabled || input.aiAgentMemoryEnabled;

export const hasDecisionsInStandardMode = (
    input: Pick<LoadoutInput, 'decisions' | 'execution'>,
): boolean => !!input.decisions && input.execution.mode === 'standard';

export const ADD_ONS: Record<AddOnName, AddOnDefinition> = {
    contentReads: {
        description: 'Read and query saved charts and dashboards',
        when: hasContentReads,
        tools: ['readContent', 'listContent', 'runContentQuery'],
        section: null,
        skills: [],
    },
    contentTools: {
        description:
            'Edit and create saved charts and dashboards, or Documents alone',
        when: (input) => hasContentTools(input) || hasDocumentTools(input),
        tools: ['editContent', 'createContent'],
        section: {
            id: 'contentTools',
            documents: ['createContent', 'editContent'],
        },
        skills: ['developing-in-lightdash'],
    },
    scheduling: {
        description: 'Schedule deliveries of saved content',
        when: (input) =>
            hasContentTools(input) && input.canCreateScheduledDeliveries,
        tools: ['createScheduledDelivery'],
        section: {
            id: 'schedulingTools',
            documents: ['createScheduledDelivery'],
        },
        skills: [],
    },
    legacyDashboards: {
        description: 'Read dashboard charts when content reads are off',
        when: (input) => !hasContentReads(input),
        tools: ['getDashboardCharts'],
        section: null,
        skills: [],
    },
    generateDashboard: {
        description:
            'Build dashboards when content tools are off and the user can save one',
        when: (input) => !hasContentTools(input) && input.canCreateDashboards,
        tools: ['generateDashboard'],
        section: null,
        skills: [],
    },
    documents: {
        description: 'Document authoring guidance inside the content section',
        when: hasDocumentTools,
        tools: [],
        section: { id: 'documents', documents: [] },
        skills: [],
    },
    generateDataApp: {
        description: 'Start and iterate data app builds',
        when: (input) => input.enableGenerateDataApp,
        tools: [
            'generateDataApp',
            'iterateDataApp',
            'listDataAppThemes',
            'listDataAppConnections',
        ],
        section: {
            id: 'generateDataApp',
            documents: ['generateDataApp', 'iterateDataApp'],
        },
        skills: [],
    },
    sqlCatalog: {
        description: 'Browse warehouse tables and the raw SQL guidance',
        when: (input) => input.canRunSql,
        tools: ['listWarehouseTables', 'describeWarehouseTable'],
        // The base owns runSql or query; this section explains both.
        section: {
            id: 'runSql',
            documents: [
                'runSql',
                'query',
                'listWarehouseTables',
                'describeWarehouseTable',
            ],
        },
        skills: [],
    },
    writeback: {
        description: 'Edit and sync the dbt project through pull requests',
        when: (input) => input.enableAiWriteback,
        tools: ['editDbtProject', 'syncDbtProject'],
        section: {
            id: 'aiWriteback',
            documents: ['editDbtProject', 'syncDbtProject'],
        },
        skills: ['repository-writeback'],
    },
    pullRequests: {
        description: 'List, inspect and close the pull requests of a thread',
        when: (input) => input.enableAiWriteback,
        tools: ['listWorkstreams', 'closePullRequest', 'getPullRequestDiff'],
        section: null,
        skills: [],
    },
    repoDiscovery: {
        description: 'Read repositories the user can access',
        when: (input) => input.enableRepoDiscovery,
        tools: ['exploreRepo', 'discoverRepos'],
        section: { id: 'repoFs', documents: ['exploreRepo', 'discoverRepos'] },
        skills: ['reading-source-code'],
    },
    editProjectContext: {
        description:
            'Change the project context pull request in review threads',
        when: (input) => input.enableEditProjectContext,
        tools: ['editProjectContext'],
        section: null,
        skills: [],
    },
    readAttachments: {
        description: 'Read files attached to the thread',
        when: (input) => input.enableReadAttachments,
        tools: ['readAttachments'],
        section: null,
        skills: [],
    },
    readPinnedThread: {
        description: 'Read conversations pinned as context on the thread',
        when: (input) => input.enableReadPinnedThread,
        tools: ['readPinnedThread'],
        section: null,
        skills: [],
    },
    intentRouting: {
        description: 'Start each turn with the tools its intent needs',
        when: hasDecisionsInStandardMode,
        tools: ['loadAgentTools'],
        section: null,
        skills: [],
    },
    skills: {
        description: 'Load built-in skills of active add-ons and agent skills',
        when: (input) => input.customSkills.length > 0,
        tools: ['loadSkill'],
        section: { id: 'skills', documents: ['loadSkill'] },
        skills: [],
    },
    mcp: {
        description: 'Load tools from attached MCP servers on demand',
        when: (input) => input.mcpToolNames.length > 0,
        tools: ['loadMcpTools'],
        section: null,
        skills: [],
    },
    mcpInventory: {
        description:
            'List attached MCP servers and their tools, even when none can run',
        when: (input) => input.attachedMcpServerCount > 0,
        tools: [],
        section: { id: 'mcpTools', documents: [] },
        skills: [],
    },
    projectContext: {
        description: 'Load curated project context and memories',
        when: hasProjectContextTool,
        tools: ['loadProjectContext'],
        section: { id: 'projectContext', documents: ['loadProjectContext'] },
        skills: [],
    },
    memories: {
        description: 'Guidance for saving and using agent memories',
        when: (input) => input.aiAgentMemoryEnabled,
        tools: [],
        section: { id: 'memories', documents: [] },
        skills: [],
    },
    customChartTypes: {
        description: "Find the project's custom chart types",
        when: (input) => input.customChartTypeCount > 0,
        tools: ['findCustomChartTypes'],
        section: {
            id: 'availableCustomChartTypes',
            documents: ['findCustomChartTypes'],
        },
        skills: [],
    },
    userIdentity: {
        description:
            'Tell the agent who it is talking to and let it fix their name',
        when: (input) =>
            !!input.requestingUser && !input.requestingUser.isServiceAccount,
        tools: ['updateUserName'],
        section: { id: 'requestingUser', documents: ['updateUserName'] },
        skills: [],
    },
    askUser: {
        description: 'Ask the user clarifying questions with clickable options',
        when: (input) => input.enableAskUser,
        tools: ['askUser'],
        section: null,
        skills: [],
    },
    pageTools: {
        description:
            'Read the page the user has open, take them to other pages and filter the dashboard they are viewing',
        when: (input) => input.enablePageTools,
        tools: ['readPage', 'navigateTo', 'setDashboardFilters'],
        section: null,
        skills: ['using-the-app'],
    },
};

export const ADD_ON_NAMES = Object.keys(ADD_ONS) as AddOnName[];

/** Adds `skills` when an add-on declares a skill, since skills load through its tool. */
export const withImpliedAddOns = (names: readonly AddOnName[]): AddOnName[] => {
    const impliesSkills = names.some((name) => ADD_ONS[name].skills.length > 0);
    return ADD_ON_NAMES.filter(
        (name) => names.includes(name) || (name === 'skills' && impliesSkills),
    );
};

/** Add-ons whose condition holds, before a base filters them. */
export const applicableAddOns = (input: LoadoutInput): AddOnName[] =>
    withImpliedAddOns(ADD_ON_NAMES.filter((name) => ADD_ONS[name].when(input)));

/** Tools each deferrable section explains, derived from the add-on that owns it. */
export const DEFERRED_SECTION_TOOLS: ReadonlyMap<
    DeferredPromptSection,
    readonly AgentToolName[]
> = new Map(
    DEFERRED_PROMPT_SECTIONS.map((id) => [
        id,
        Object.values(ADD_ONS).flatMap(({ section }) =>
            section?.id === id ? section.documents : [],
        ),
    ]),
);
