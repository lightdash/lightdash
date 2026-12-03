import { describe, expect, it } from 'vitest';
import {
    AGENT_TOOL_NAMES,
    getStudioAbilities,
    resolveLoadout,
    type AgentToolName,
    type LoadoutInput,
} from '../loadout';
import { READ_LIBRARIES } from '../tools/readLibraries';
import { type StudioProjectMode } from '../types/aiAgent';
import { getSystemPromptV2 } from './systemV2';
import {
    getSemanticStudioSystemPrompt,
    getSemanticStudioTurn,
    type SemanticStudioTurn,
} from './systemV2SemanticStudio';

const studio = {
    filterSection: null,
    kind: 'dbt',
    mode: 'build',
    projectMap: null,
    sections: [],
} satisfies SemanticStudioTurn;

const base = {
    agentName: 'Agent',
    date: '2026-01-01',
    instructions: undefined,
    projectContext: null,
    warehouse: { type: 'postgres', schema: null },
    studio,
};

const draft = {
    filterSection: null,
    kind: 'draft',
    canQueryDraft: false,
    canDraftContext: false,
} satisfies SemanticStudioTurn;

const proposing = {
    ...studio,
    mode: 'propose',
} satisfies SemanticStudioTurn;

const studioMode: StudioProjectMode = {
    enabled: true,
    drafts: true,
    keepsContext: false,
    projectMap: null,
};

const studioInput: LoadoutInput = {
    execution: { mode: 'standard', maxSteps: 10 },
    decisions: undefined,
    enableDataAccess: true,
    enableComposerQueries: false,
    canRunSql: true,
    canCreateDashboards: false,
    canCreateScheduledDeliveries: false,
    enableContentReads: false,
    enableContentTools: false,
    enableDocuments: false,
    enableGenerateDataApp: false,
    enableAiWriteback: true,
    enableRepoDiscovery: true,
    enableEditProjectContext: false,
    studio: studioMode,
    enableReadAttachments: false,
    enableReadPinnedThread: false,
    enableAskUser: true,
    customSkills: [],
    projectContextEnabled: true,
    aiAgentMemoryEnabled: false,
    requestingUser: null,
    mcpToolNames: [],
    attachedMcpServerCount: 0,
    customChartTypeCount: 0,
};

const READ_FUNCTIONS = new Map<string, AgentToolName>(
    Object.entries(READ_LIBRARIES).flatMap(([lib, fns]) =>
        Object.entries<AgentToolName>(fns).map(
            ([fn, tool]) => [`${lib}.${fn}`, tool] as const,
        ),
    ),
);

// Lowercase tool names such as read or write are also plain words, so only camelCase names are matched in prose.
const NAMED_TOOLS = AGENT_TOOL_NAMES.filter((name) => /[A-Z]/.test(name));

describe('Semantic Studio prompt names only what its loadout offers', () => {
    it.each<[string, Partial<LoadoutInput>]>([
        ['a draft project', {}],
        [
            'a draft project with no repository',
            { studio: { ...studioMode, keepsContext: true } },
        ],
        [
            'a draft project with no repository and project context off',
            {
                studio: { ...studioMode, keepsContext: true },
                projectContextEnabled: false,
                aiAgentMemoryEnabled: true,
            },
        ],
        ['a draft project without data access', { enableDataAccess: false }],
        ['a draft project without SQL', { canRunSql: false }],
        ['the dbt builder', { studio: { ...studioMode, drafts: false } }],
        [
            'the dbt builder without SQL',
            { studio: { ...studioMode, drafts: false }, canRunSql: false },
        ],
        [
            'a dbt project without writeback',
            {
                studio: { ...studioMode, drafts: false },
                enableAiWriteback: false,
            },
        ],
        [
            'a dbt project without writeback or repository access',
            {
                studio: { ...studioMode, drafts: false },
                enableAiWriteback: false,
                enableRepoDiscovery: false,
            },
        ],
    ])('%s', (_, overrides) => {
        const loadout = resolveLoadout({ ...studioInput, ...overrides });
        const { builder } = getStudioAbilities(loadout);
        const prompt = getSystemPromptV2({
            availableExplores: [],
            date: '2026-01-01',
            promptSections: loadout.promptSections,
            hasProjectContext: true,
            canRunSql: loadout.toolNames.has('runSql'),
            repoFsRoot: '.',
            studio: getSemanticStudioTurn(loadout, {
                drafts:
                    { ...studioInput, ...overrides }.studio?.drafts ?? false,
                projectMap: null,
                repoFsRoot: '.',
                repoFsSupportsCodeSearch: true,
            }),
            projectContextInRead: builder,
        }).content;

        const named = NAMED_TOOLS.filter((tool) =>
            new RegExp(`\\b${tool}\\b`).test(prompt),
        );
        expect(named.filter((tool) => !loadout.toolNames.has(tool))).toEqual(
            [],
        );

        const readPaths = [...prompt.matchAll(/`?(\w+\.\w+)`? in read/g)].map(
            ([, path]) => path,
        );
        if (readPaths.length > 0)
            expect(loadout.toolNames.has('read')).toBe(true);
        expect(
            readPaths.filter((path) => {
                const tool = READ_FUNCTIONS.get(path);
                return (
                    tool === undefined || !loadout.withheldToolNames.has(tool)
                );
            }),
        ).toEqual([]);
    });
});

describe('getSemanticStudioSystemPrompt', () => {
    it('explains running a metric on the draft only when the thread can', () => {
        expect(
            getSemanticStudioSystemPrompt({ ...base, studio: draft }),
        ).not.toContain('runMetricQuery');
        expect(
            getSemanticStudioSystemPrompt({
                ...base,
                studio: { ...draft, canQueryDraft: true },
            }),
        ).toContain('runMetricQuery');
    });

    it.each<{
        thread: string;
        drafts: boolean;
        toolNames: AgentToolName[];
        withheldToolNames: AgentToolName[];
        names: string[];
    }>([
        {
            thread: 'a draft that runs metrics',
            drafts: true,
            toolNames: ['runMetricQuery', 'searchFieldValues'],
            withheldToolNames: [],
            names: ['`runMetricQuery`', 'of searchFieldValues '],
        },
        {
            thread: 'a dbt thread that searches values',
            drafts: false,
            toolNames: ['searchFieldValues'],
            withheldToolNames: [],
            names: ['of searchFieldValues ', 'OR is not supported'],
        },
        {
            thread: 'a builder that searches values inside read',
            drafts: false,
            toolNames: ['read'],
            withheldToolNames: ['searchFieldValues'],
            names: ['of layer.values in read '],
        },
    ])(
        'teaches filter expressions to $thread',
        ({ drafts, toolNames, withheldToolNames, names }) => {
            const prompt = getSemanticStudioSystemPrompt({
                ...base,
                studio: getSemanticStudioTurn(
                    {
                        toolNames: new Set(toolNames),
                        withheldToolNames: new Set(withheldToolNames),
                        promptSections: new Set(),
                    },
                    {
                        drafts,
                        projectMap: null,
                        repoFsRoot: null,
                        repoFsSupportsCodeSearch: false,
                    },
                ),
            });
            expect(prompt).toContain('## Filter expressions');
            names.forEach((name) => expect(prompt).toContain(name));
        },
    );

    it('leaves filter expressions out when the thread reads no data', () => {
        expect(
            getSemanticStudioTurn(
                {
                    toolNames: new Set<AgentToolName>(),
                    withheldToolNames: new Set<AgentToolName>(),
                    promptSections: new Set(),
                },
                {
                    drafts: true,
                    projectMap: null,
                    repoFsRoot: null,
                    repoFsSupportsCodeSearch: false,
                },
            ).filterSection,
        ).toBeNull();
    });

    it('ends the turn on the card only once the request is finished', () => {
        const prompt = getSemanticStudioSystemPrompt({
            ...base,
            studio: draft,
        });
        expect(prompt).toContain(
            'After a proposal that finishes what the person asked, the card is your reply',
        );
        expect(prompt).toContain('set moreToDo and carry them out next');
    });

    it('bounds every check on the draft by a date filter', () => {
        expect(
            getSemanticStudioSystemPrompt({
                ...base,
                studio: { ...draft, canQueryDraft: true },
            }),
        ).toContain('never run its metrics without a date filter');
    });

    it('leaves out drafting project context when project context is off', () => {
        const prompt = (projectContextEnabled: boolean) => {
            const loadout = resolveLoadout({
                ...studioInput,
                studio: { ...studioMode, keepsContext: true },
                projectContextEnabled,
            });
            return getSemanticStudioSystemPrompt({
                ...base,
                studio: getSemanticStudioTurn(loadout, {
                    drafts: true,
                    projectMap: null,
                    repoFsRoot: null,
                    repoFsSupportsCodeSearch: false,
                }),
            });
        };
        expect(prompt(true)).toContain('add it with draftProjectContext');
        expect(prompt(false)).not.toContain('draftProjectContext');
    });

    it('explains drafting project context only when the thread can', () => {
        expect(
            getSemanticStudioSystemPrompt({ ...base, studio: draft }),
        ).not.toContain('draftProjectContext');
        expect(
            getSemanticStudioSystemPrompt({
                ...base,
                studio: { ...draft, canDraftContext: true },
            }),
        ).toContain('add it with draftProjectContext');
    });

    it('leaves out the published explore list, since models are read from the draft or the repository', () => {
        expect(
            getSemanticStudioSystemPrompt({ ...base, studio: draft }),
        ).not.toContain('## Available explores');
    });

    it('tells only a draft project where each model was edited', () => {
        expect(
            getSemanticStudioSystemPrompt({ ...base, studio: draft }),
        ).toContain('by_hand');
        expect(getSemanticStudioSystemPrompt(base)).not.toContain('by_hand');
    });

    it('has a dbt project propose a diff when the person cannot save to the repository', () => {
        const prompt = getSemanticStudioSystemPrompt({
            ...base,
            studio: {
                ...proposing,
                sections: ['## Repository context\nroot hint'],
            },
        });
        expect(prompt).toContain('```diff');
        expect(prompt).toContain('## Repository context');
        expect(prompt).not.toContain('editDbtProject');
        expect(prompt).not.toContain('Save with write');
    });

    it('names the warehouse only when the person can run SQL', () => {
        const prompt = getSemanticStudioSystemPrompt({
            ...base,
            studio: proposing,
        });
        expect(prompt).toContain("This project's warehouse is postgres.");

        const noSql = getSemanticStudioSystemPrompt({
            ...base,
            warehouse: null,
            studio: proposing,
        });
        expect(noSql).not.toContain('## Warehouse');
        expect(noSql).not.toContain('runSql');
    });

    it('explains metric views only to a draft on Databricks', () => {
        const onDatabricks = getSemanticStudioSystemPrompt({
            ...base,
            warehouse: { type: 'databricks', schema: null },
            studio: draft,
        });
        expect(onDatabricks).toContain('## Metric views');
        expect(onDatabricks).toContain('fromMetricView');

        const elsewhere = getSemanticStudioSystemPrompt({
            ...base,
            studio: draft,
        });
        expect(elsewhere).not.toContain('Metric views');
    });

    it('includes the project layout only when one is stored', () => {
        expect(
            getSemanticStudioSystemPrompt({
                ...base,
                studio: { ...studio, projectMap: 'dbt project shop' },
            }),
        ).toContain('## Project layout\n\ndbt project shop');
        expect(getSemanticStudioSystemPrompt(base)).not.toContain(
            '## Project layout',
        );
    });

    it('explains the script API only when the thread saves', () => {
        expect(getSemanticStudioSystemPrompt(base)).toContain('yaml.set');
        expect(
            getSemanticStudioSystemPrompt({ ...base, studio: proposing }),
        ).not.toContain('yaml.set');
    });
});
