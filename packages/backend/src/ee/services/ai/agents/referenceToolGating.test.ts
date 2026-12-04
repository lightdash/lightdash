import { generateText, isStepCount, tool, type ToolSet } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { z } from 'zod';
import { getLoadAgentTools } from '../tools/loadAgentTools';
import {
    createIntentToolGate,
    getDeferredPromptSections,
    getIntentToolNames,
} from './referenceToolGating';

const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const tools = () => ({
    loadAgentTools: getLoadAgentTools(),
    getKnowledgeDocumentContent: tool({ inputSchema: z.object({}) }),
    runQuery: tool({ inputSchema: z.object({}) }),
    generateVisualization: tool({ inputSchema: z.object({}) }),
    exportChartAsCode: tool({ inputSchema: z.object({}) }),
    findContent: tool({ inputSchema: z.object({}) }),
    readContent: tool({ inputSchema: z.object({}) }),
    generateDataApp: tool({ inputSchema: z.object({}) }),
    iterateDataApp: tool({ inputSchema: z.object({}) }),
    listDataAppThemes: tool({ inputSchema: z.object({}) }),
    listDataAppConnections: tool({ inputSchema: z.object({}) }),
    createContent: tool({ inputSchema: z.object({}) }),
    editContent: tool({ inputSchema: z.object({}) }),
    runContentQuery: tool({ inputSchema: z.object({}) }),
    runSql: tool({ inputSchema: z.object({}) }),
    editDbtProject: tool({ inputSchema: z.object({}) }),
    loadSkill: tool({ inputSchema: z.object({}) }),
    readPage: tool({ inputSchema: z.object({}) }),
    navigateTo: tool({ inputSchema: z.object({}) }),
    setDashboardFilters: tool({ inputSchema: z.object({}) }),
});

describe('intent toolbox', () => {
    it('sends smaller schemas to the SDK and restores only registered tools after loading', async () => {
        const gate = createIntentToolGate(tools(), 'reference_answer');
        let calls = 0;
        const result = await generateText({
            model: new MockLanguageModelV3({
                doGenerate: async (options) => {
                    calls += 1;
                    const names = options.tools?.map(({ name }) => name);
                    if (calls === 1) {
                        expect(names).not.toContain('editDbtProject');
                        expect(names).toEqual([
                            'loadAgentTools',
                            'getKnowledgeDocumentContent',
                            'findContent',
                            'readContent',
                            'readPage',
                        ]);
                        return {
                            content: [
                                {
                                    type: 'tool-call',
                                    toolCallId: 'load-1',
                                    toolName: 'loadAgentTools',
                                    input: '{}',
                                },
                            ],
                            finishReason: {
                                unified: 'tool-calls',
                                raw: undefined,
                            },
                            usage,
                            warnings: [],
                        };
                    }
                    expect(names).toContain('generateVisualization');
                    expect(names).toContain('editDbtProject');
                    return {
                        content: [
                            { type: 'text', text: 'Full toolbox restored.' },
                        ],
                        finishReason: { unified: 'stop', raw: undefined },
                        usage,
                        warnings: [],
                    };
                },
            }),
            tools: gate.tools,
            prompt: 'Use another tool if needed.',
            prepareStep: () => ({ activeTools: gate.activeTools() }),
            stopWhen: isStepCount(3),
        });
        expect(result.text).toBe('Full toolbox restored.');
        expect(calls).toBe(2);
    });

    it('keeps normal tools when disabled or the loader is not authorized', () => {
        expect(
            createIntentToolGate(tools(), null).activeTools(),
        ).toBeUndefined();
        const restricted: ToolSet = {
            getKnowledgeDocumentContent: tools().getKnowledgeDocumentContent,
        };
        const gate = createIntentToolGate(restricted, 'reference_answer');
        expect(gate.activeTools()).toBeUndefined();
        expect(gate.tools).toBe(restricted);
    });

    it('isolates loaded state between turns and can restore after a user steer', () => {
        const first = createIntentToolGate(tools(), 'reference_answer');
        const second = createIntentToolGate(tools(), 'reference_answer');
        first.restore();
        expect(first.activeTools()).toBeUndefined();
        expect(second.activeTools()).not.toContain('generateVisualization');
        second.restore();
        expect(second.activeTools()).toBeUndefined();
    });

    it('separates answer, chart, data app, export and repository outcomes', () => {
        expect(
            createIntentToolGate(tools(), 'data_answer').activeTools(),
        ).toEqual(expect.arrayContaining(['loadAgentTools', 'runQuery']));
        expect(
            createIntentToolGate(tools(), 'data_answer').activeTools(),
        ).not.toContain('generateVisualization');
        expect(createIntentToolGate(tools(), 'chart').activeTools()).toEqual(
            expect.arrayContaining(['generateVisualization']),
        );
        expect(
            createIntentToolGate(tools(), 'chart_from_previous').activeTools(),
        ).toEqual(expect.arrayContaining(['generateVisualization']));
        expect(
            createIntentToolGate(tools(), 'chart').activeTools(),
        ).not.toContain('runQuery');
        expect(
            createIntentToolGate(tools(), 'chart_export').activeTools(),
        ).toEqual(['loadAgentTools', 'exportChartAsCode']);
        expect(
            createIntentToolGate(tools(), 'data_app_create').activeTools(),
        ).toEqual(
            expect.arrayContaining([
                'findContent',
                'generateDataApp',
                'listDataAppThemes',
                'listDataAppConnections',
            ]),
        );
        expect(
            createIntentToolGate(tools(), 'data_app_create').activeTools(),
        ).not.toContain('iterateDataApp');
        expect(
            createIntentToolGate(tools(), 'data_app_iterate').activeTools(),
        ).toEqual(
            expect.arrayContaining([
                'findContent',
                'iterateDataApp',
                'listDataAppThemes',
                'listDataAppConnections',
            ]),
        );
        expect(
            createIntentToolGate(tools(), 'data_app_iterate').activeTools(),
        ).not.toContain('generateDataApp');
        expect(
            createIntentToolGate(tools(), 'data_app_read').activeTools(),
        ).toEqual(expect.arrayContaining(['findContent', 'readContent']));
        expect(
            createIntentToolGate(tools(), 'data_app_read').activeTools(),
        ).not.toContain('createContent');
        expect(
            createIntentToolGate(tools(), 'document_write').activeTools(),
        ).toEqual(
            expect.arrayContaining([
                'findContent',
                'loadSkill',
                'runContentQuery',
                'createContent',
            ]),
        );
        expect(
            createIntentToolGate(tools(), 'document_write').activeTools(),
        ).not.toContain('generateDataApp');
        expect(
            createIntentToolGate(tools(), 'repository_change').activeTools(),
        ).toEqual(expect.arrayContaining(['editDbtProject', 'loadSkill']));
        expect(
            createIntentToolGate(tools(), 'repository_change').activeTools(),
        ).not.toContain('generateVisualization');
    });
});

describe('turns about the app', () => {
    it('starts with the tools that read and move between pages, and no data tools', () => {
        const active = createIntentToolGate(tools(), 'app_page').activeTools();
        expect(active).toEqual(
            expect.arrayContaining([
                'readPage',
                'navigateTo',
                'setDashboardFilters',
                'loadSkill',
                'loadAgentTools',
            ]),
        );
        expect(active).not.toContain('runQuery');
        expect(active).not.toContain('generateVisualization');
    });

    it('lets a data turn read the open page but not move the user away from it', () => {
        const active = createIntentToolGate(
            tools(),
            'data_answer',
        ).activeTools();
        expect(active).toContain('readPage');
        expect(active).not.toContain('navigateTo');
        expect(active).not.toContain('setDashboardFilters');
    });
});

describe('deferred prompt sections', () => {
    it('starts with the union of likely turn types when none is confident', () => {
        const active = createIntentToolGate(tools(), null, [
            'data_answer',
            'chart_from_previous',
        ]).activeTools();
        expect(active).toEqual(
            expect.arrayContaining(['runQuery', 'generateVisualization']),
        );
        expect(active).not.toContain('createContent');
        expect(active).not.toContain('editDbtProject');
    });

    it('keeps the full toolbox when a likely turn type does not narrow it', () => {
        expect(
            createIntentToolGate(tools(), null, [
                'data_answer',
                'other',
            ]).activeTools(),
        ).toBeUndefined();
    });

    it('keeps visualize beside query in composer answer and chart toolboxes', () => {
        const composerTools = {
            ...tools(),
            query: tool({ inputSchema: z.object({}) }),
            visualize: tool({ inputSchema: z.object({}) }),
        };
        expect(
            createIntentToolGate(composerTools, 'data_answer').activeTools(),
        ).toEqual(expect.arrayContaining(['query', 'visualize']));
        expect(
            createIntentToolGate(composerTools, 'chart').activeTools(),
        ).toEqual(expect.arrayContaining(['query', 'visualize']));
    });

    it('starts chart turns with editContent and its prompt section', () => {
        for (const intent of ['chart', 'chart_from_previous'] as const) {
            expect(
                createIntentToolGate(tools(), intent).activeTools(),
            ).toContain('editContent');
            expect(
                getDeferredPromptSections(
                    getIntentToolNames(tools(), [intent]),
                ),
            ).not.toContain('contentTools');
        }
    });

    it('keeps runContentQuery out of the data answer toolbox', () => {
        expect(
            createIntentToolGate(tools(), 'data_answer').activeTools(),
        ).not.toContain('runContentQuery');
    });

    it('defers sections whose tools are outside the initial toolbox', () => {
        expect([
            ...getDeferredPromptSections(
                getIntentToolNames(tools(), ['data_answer']),
            ),
        ]).toEqual(
            expect.arrayContaining([
                'runSql',
                'contentTools',
                'generateDataApp',
            ]),
        );
        expect(
            getDeferredPromptSections(
                getIntentToolNames(tools(), ['data_app_create']),
            ),
        ).not.toContain('generateDataApp');
        expect(
            getDeferredPromptSections(getIntentToolNames(tools(), ['other']))
                .size,
        ).toBe(0);
    });

    it('returns deferred instructions when the remaining tools load', async () => {
        const gate = createIntentToolGate(
            tools(),
            'data_answer',
            ['data_answer'],
            '## Content tools',
        );
        let secondPrompt = '';
        let calls = 0;
        await generateText({
            model: new MockLanguageModelV3({
                doGenerate: async (options) => {
                    calls += 1;
                    if (calls === 1) {
                        return {
                            content: [
                                {
                                    type: 'tool-call',
                                    toolCallId: 'load-1',
                                    toolName: 'loadAgentTools',
                                    input: '{}',
                                },
                            ],
                            finishReason: {
                                unified: 'tool-calls',
                                raw: undefined,
                            },
                            usage,
                            warnings: [],
                        };
                    }
                    secondPrompt = JSON.stringify(options.prompt);
                    return {
                        content: [{ type: 'text', text: 'done' }],
                        finishReason: { unified: 'stop', raw: undefined },
                        usage,
                        warnings: [],
                    };
                },
            }),
            tools: gate.tools,
            prompt: 'Save this as a chart.',
            prepareStep: () => ({ activeTools: gate.activeTools() }),
            stopWhen: isStepCount(3),
        });
        expect(secondPrompt).toContain('## Content tools');
    });
});
