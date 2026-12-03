import type { ToolSet } from 'ai';
import type { TurnIntent } from '../decisions/prepareContext';
import { DEFERRED_SECTION_TOOLS, type DeferredPromptSection } from '../loadout';
import { getLoadAgentTools } from '../tools/loadAgentTools';

const REFERENCE_TOOLS = new Set([
    'loadAgentTools',
    'askUser',
    'listKnowledgeDocuments',
    'getKnowledgeDocumentContent',
    'loadProjectContext',
    'readPinnedThread',
    'readAttachments',
    'resolveUrl',
    'getProjectInfo',
    'listProjects',
    'readContent',
    'listContent',
    'findContent',
    'grepFields',
    'getMetadata',
    'searchSemanticLayer',
    'readPage',
]);

const DATA_ANSWER_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'runQuery',
    'query',
    'visualize',
    'runSavedChart',
    'searchFieldValues',
]);

const CHART_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'generateVisualization',
    'query',
    'visualize',
    'exportChartAsCode',
    'findCustomChartTypes',
    'getDashboardCharts',
    'runSavedChart',
    'runContentQuery',
    'searchFieldValues',
    'editContent',
]);

const CHART_EXPORT_TOOLS = new Set(['loadAgentTools', 'exportChartAsCode']);

const DATA_APP_CREATE_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'generateDataApp',
    'listDataAppThemes',
    'listDataAppConnections',
]);

const DATA_APP_ITERATE_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'iterateDataApp',
    'listDataAppThemes',
    'listDataAppConnections',
]);

const DATA_APP_READ_TOOLS = new Set(REFERENCE_TOOLS);

const DOCUMENT_WRITE_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'loadSkill',
    'createContent',
    'editContent',
    'runContentQuery',
    'runSavedChart',
    'runQuery',
    'query',
    'searchFieldValues',
    'exportChartAsCode',
    'getDashboardCharts',
    'findCustomChartTypes',
    'generateUuids',
]);

const REPOSITORY_CHANGE_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'loadSkill',
    'analyzeFieldImpact',
    'editDbtProject',
    'editProjectContext',
    'syncDbtProject',
    'exploreRepo',
    'discoverRepos',
    'listWorkstreams',
    'closePullRequest',
    'getPullRequestDiff',
    'generateHashes',
    'generateUuids',
]);

const APP_PAGE_TOOLS = new Set([
    ...REFERENCE_TOOLS,
    'loadSkill',
    'navigateTo',
    'setDashboardFilters',
]);

export const toolsForIntent = (
    intent: TurnIntent | null,
): Set<string> | null => {
    switch (intent) {
        case 'reference_answer':
            return REFERENCE_TOOLS;
        case 'data_answer':
            return DATA_ANSWER_TOOLS;
        case 'chart':
        case 'chart_from_previous':
            return CHART_TOOLS;
        case 'chart_export':
            return CHART_EXPORT_TOOLS;
        case 'data_app_create':
            return DATA_APP_CREATE_TOOLS;
        case 'data_app_iterate':
            return DATA_APP_ITERATE_TOOLS;
        case 'data_app_read':
            return DATA_APP_READ_TOOLS;
        case 'document_write':
            return DOCUMENT_WRITE_TOOLS;
        case 'repository_change':
            return REPOSITORY_CHANGE_TOOLS;
        case 'app_page':
            return APP_PAGE_TOOLS;
        case 'other':
        case null:
            return null;
        default:
            return intent satisfies never;
    }
};

/** Prompt sections whose tools are all outside the turn's initial toolbox. */
export const getDeferredPromptSections = (
    initialToolNames: ReadonlySet<string> | null,
): Set<DeferredPromptSection> => {
    if (!initialToolNames) return new Set();
    return new Set(
        [...DEFERRED_SECTION_TOOLS]
            .filter(([, names]) =>
                names.every((name) => !initialToolNames.has(name)),
            )
            .map(([section]) => section),
    );
};

/** Union of the likely turn types' tools; null when any of them does not narrow the toolbox. */
const toolsForIntents = (intents: TurnIntent[]): Set<string> | null => {
    if (intents.length === 0) return null;
    const sets = intents.map(toolsForIntent);
    if (sets.some((set) => set === null)) return null;
    return new Set(sets.flatMap((set) => [...(set ?? [])]));
};

/** The tools a turn starts with, or null when the intents do not narrow the toolbox. */
export const getIntentToolNames = (
    tools: ToolSet,
    intents: TurnIntent[],
): Set<string> | null => {
    const intentTools = toolsForIntents(intents);
    if (!intentTools || !tools.loadAgentTools) return null;
    return new Set(Object.keys(tools).filter((name) => intentTools.has(name)));
};

/** `intent` is the confident turn type; `toolIntents` decide the starting toolbox. */
export const createIntentToolGate = (
    tools: ToolSet,
    intent: TurnIntent | null,
    toolIntents: TurnIntent[] = intent ? [intent] : [],
    deferredInstructions = '',
) => {
    const intentTools = toolsForIntents(toolIntents);
    let loaded = !intentTools || !tools.loadAgentTools;
    const restore = () => {
        loaded = true;
    };
    const gatedTools: ToolSet = loaded
        ? tools
        : {
              ...tools,
              loadAgentTools: getLoadAgentTools(restore, deferredInstructions),
          };
    return {
        tools: gatedTools,
        intent,
        restore,
        activeTools: (): string[] | undefined =>
            loaded
                ? undefined
                : Object.keys(tools).filter((name) => intentTools?.has(name)),
    };
};

export type IntentToolGate = ReturnType<typeof createIntentToolGate>;
