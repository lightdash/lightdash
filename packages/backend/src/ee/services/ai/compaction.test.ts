import { type AiAgentToolResult } from '@lightdash/common';
import { Compaction } from './compaction';

describe('AI context compaction helpers', () => {
    it('triggers compaction when the final step exceeds the reserved budget', () => {
        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: {
                    totalTokens: 184000,
                    finalStepTotalTokens: 184000,
                },
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(true);

        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: {
                    totalTokens: 180000,
                    finalStepTotalTokens: 180000,
                },
                contextWindowTokens: 200000,
                reserveTokens: 30000,
            }),
        ).toBe(true);

        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: {
                    totalTokens: 150000,
                    finalStepTotalTokens: 150000,
                },
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(false);
    });

    it('ignores the cumulative billing total when a final-step figure exists', () => {
        // Deep research sums every step into totalTokens; only the final step
        // reflects resident context.
        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: {
                    totalTokens: 1_200_000,
                    finalStepTotalTokens: 42_000,
                },
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(false);
    });

    it('falls back to totalTokens on rows persisted without a final-step figure', () => {
        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: { totalTokens: 184000 },
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(true);

        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: { totalTokens: 150000 },
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(false);
    });

    it('never compacts when no usage was persisted', () => {
        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: null,
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(false);

        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: undefined,
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(false);
    });

    it('does not compact when the final step reports zero tokens', () => {
        expect(
            Compaction.shouldCompactPrompt({
                tokenUsage: { totalTokens: 500, finalStepTotalTokens: 0 },
                contextWindowTokens: 200000,
                reserveTokens: 16384,
            }),
        ).toBe(false);
    });

    it('serializes messages and truncates large tool results', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Summarize this thread',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'chart',
                        chartUuid: 'chart-1',
                        chartSlug: null,
                        displayName: 'Revenue',
                        pinnedVersionUuid: null,
                        runtimeOverrides: null,
                        chartKind: null,
                    },
                ],
                steers: [],
                hidden: false,
            },
            {
                role: 'assistant',
                status: 'idle',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Running checks',
                errorMessage: null,
                interrupted: false,
                createdAt: new Date().toISOString(),
                humanScore: null,
                toolCalls: [
                    {
                        uuid: 'tool-call-row-1',
                        promptUuid: 'prompt-1',
                        toolCallId: 'tool-1',
                        parentToolCallId: null,
                        createdAt: new Date(),
                        toolType: 'built-in',
                        toolName: 'findContent',
                        toolArgs: { query: 'revenue' },
                    },
                ],
                toolResults: [
                    {
                        uuid: 'tool-result-row-1',
                        promptUuid: 'prompt-1',
                        toolCallId: 'tool-1',
                        createdAt: new Date(),
                        toolType: 'built-in',
                        toolName: 'findContent',
                        result: 'x'.repeat(2500),
                        metadata: null,
                    } as unknown as AiAgentToolResult,
                ],
                reasoning: [],
                savedQueryUuid: null,
                artifacts: null,
                modelConfig: null,
                tokenUsage: null,
                responseTiming: null,
                jevDecision: null,
                loadout: null,
            },
        ]);

        expect(serialized).toContain('[User]: Summarize this thread');
        expect(serialized).toContain('[Pinned context]:');
        expect(serialized).toContain('[Assistant tool calls]:');
        expect(serialized).toContain('[Tool result: findContent]:');
        expect(serialized).toContain('[truncated 500 chars]');
    });

    it('does not include Deep Research report Markdown in compaction input', () => {
        const reportSentinel = 'DEEP_RESEARCH_REPORT_SENTINEL';
        const messages: Parameters<typeof Compaction.serializeConversation>[0] =
            [
                {
                    role: 'assistant',
                    status: 'idle',
                    uuid: 'research-prompt',
                    threadUuid: 'thread-1',
                    message: null,
                    errorMessage: null,
                    interrupted: false,
                    createdAt: new Date().toISOString(),
                    humanScore: null,
                    toolCalls: [],
                    toolResults: [],
                    reasoning: [],
                    savedQueryUuid: null,
                    artifacts: null,
                    modelConfig: null,
                    tokenUsage: null,
                    responseTiming: null,
                    jevDecision: null,
                    loadout: null,
                },
            ];
        const serializeWithLegacyReportOption =
            Compaction.serializeConversation as unknown as (
                input: typeof messages,
                legacyOptions: {
                    deepResearchReportsByPromptUuid: ReadonlyMap<
                        string,
                        string
                    >;
                },
            ) => string;

        const serialized = serializeWithLegacyReportOption(messages, {
            deepResearchReportsByPromptUuid: new Map([
                ['research-prompt', reportSentinel],
            ]),
        });

        expect(serialized).not.toContain(reportSentinel);
    });

    it('serializes a same-named file and repository as distinct, unambiguous lines', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Look at hello/world',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    { type: 'file', path: 'hello/world' },
                    { type: 'repository', fullName: 'hello/world' },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        // The bare text 'hello/world' is ambiguous, but the pinned context
        // names each one's repo-filesystem mount path so they can't be confused.
        expect(serialized).toContain('file /dbt/hello/world');
        expect(serialized).toContain(
            'repository hello/world (mounted at /hello/world',
        );
    });

    it('preserves the active dashboard tab in compacted context', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Summarize this dashboard',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'dashboard',
                        dashboardUuid: 'dashboard-1',
                        dashboardSlug: 'dashboard-1',
                        displayName: 'Executive dashboard',
                        pinnedVersionUuid: null,
                        runtimeOverrides: {
                            activeTab: {
                                uuid: 'tab-1',
                                name: 'Customers',
                            },
                        },
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain('active tab "Customers"');
    });

    it('serializes an element reference with its wire string and app', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Make this bigger',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'data_app_element',
                        appUuid: 'app-1',
                        version: 3,
                        tag: 'button',
                        text: 'Send',
                        loc: '',
                        appSlug: 'f1-standings',
                        displayName: 'F1 standings',
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain(
            'element reference [button "Send"] in data app F1 standings (f1-standings, version 3',
        );
    });

    it('serializes a pinned data app by name and slug', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'What data does this app use?',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'data_app',
                        appUuid: 'app-1',
                        appSlug: 'f1-standings',
                        displayName: 'F1 standings',
                        pinnedVersion: 3,
                        isPersonal: false,
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain('data app F1 standings (f1-standings)');
    });

    it('serializes a pinned Document so the summary keeps its uuid', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Add a summary paragraph to this.',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'document',
                        documentUuid: 'doc-1',
                        documentSlug: 'q3-revenue-review',
                        displayName: 'Q3 revenue review',
                        pinnedVersionUuid: null,
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain(
            'Document Q3 revenue review (doc-1; read it with readContent)',
        );
    });

    it('serializes a pinned conversation without its name', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Check this against the earlier answer.',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'thread',
                        threadUuid: 'thread-2',
                        promptUuid: null,
                        displayName: 'What was churn for our largest account?',
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain('conversation thread-2');
        expect(serialized).not.toContain('largest account');
    });

    it('serializes a pinned SQL chart so the summary keeps its slug', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Make this a bar chart.',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'sql_chart',
                        sqlChartUuid: 'sql-1',
                        sqlChartSlug: 'revenue-sql',
                        displayName: 'Revenue SQL',
                        pinnedVersionUuid: null,
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain(
            'SQL chart Revenue SQL (revenue-sql; read it with readContent type sql_chart)',
        );
    });

    it('serializes a pinned composer chart so the summary keeps its slug', () => {
        const serialized = Compaction.serializeConversation([
            {
                role: 'user',
                uuid: 'prompt-1',
                threadUuid: 'thread-1',
                message: 'Make this a bar chart.',
                createdAt: new Date().toISOString(),
                user: { uuid: 'user-1', name: 'Test User' },
                context: [
                    {
                        type: 'composer_chart',
                        composerChartUuid: 'composer-1',
                        composerChartSlug: 'revenue-vs-target',
                        composerChartOwnerType: 'dashboard',
                        displayName: 'Revenue vs target',
                        pinnedVersionUuid: null,
                    },
                ],
                steers: [],
                hidden: false,
            },
        ]);

        expect(serialized).toContain(
            '(revenue-vs-target; read it with readContent type composer_chart)',
        );
    });

    it('filters raw prompt rows after the latest compaction boundary', () => {
        const filtered = Compaction.filterThreadMessagesAfterCompaction(
            [
                { ai_prompt_uuid: 'prompt-1' },
                { ai_prompt_uuid: 'prompt-2' },
                { ai_prompt_uuid: 'prompt-3' },
            ],
            'prompt-2',
        );

        expect(filtered).toEqual([{ ai_prompt_uuid: 'prompt-3' }]);
    });

    it('selects the raw message range to compact', () => {
        const messagesToCompact = Compaction.getMessagesToCompact(
            [{ uuid: 'prompt-1' }, { uuid: 'prompt-2' }, { uuid: 'prompt-3' }],
            {
                compactedThroughPromptUuid: 'prompt-1',
                compactThroughPromptUuid: 'prompt-3',
            },
        );

        expect(messagesToCompact).toEqual([
            { uuid: 'prompt-2' },
            { uuid: 'prompt-3' },
        ]);
    });

    it('matches the triggering prompt for compaction UI events', () => {
        expect(
            Compaction.isCompactionPrompt(
                { triggering_ai_prompt_uuid: 'prompt-2' },
                { promptUuid: 'prompt-2' },
            ),
        ).toBe(true);

        expect(
            Compaction.isCompactionPrompt(
                { triggering_ai_prompt_uuid: 'prompt-2' },
                { promptUuid: 'prompt-3' },
            ),
        ).toBe(false);
    });
});
