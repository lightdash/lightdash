import { type AiAgentMessageAssistant } from '@lightdash/common';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useContext, useSyncExternalStore, type FC } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../../../testing/testUtils';
import EmbedProviderContext from '../../../../providers/Embed/context';
import { type AiAgentThreadStreamingState } from '../../store/aiAgentThreadStreamSlice';
import { AssistantBubble } from './AgentChatAssistantBubble';
import type * as RehypeAiAgentContentLinks from './rehypeContentLinks';

const stream = vi.hoisted(() => {
    let state: AiAgentThreadStreamingState | null = null;
    const listeners = new Set<() => void>();
    return {
        parses: 0,
        get: () => state,
        set: (next: AiAgentThreadStreamingState | null) => {
            state = next;
            listeners.forEach((listener) => listener());
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
});

vi.mock('../../streaming/useAiAgentThreadStreamQuery', () => ({
    useAiAgentMessageStream: () =>
        useSyncExternalStore(stream.subscribe, stream.get),
    useAiAgentThreadMessageStreaming: () =>
        useSyncExternalStore(stream.subscribe, stream.get)?.connection
            .status === 'streaming',
}));
// Runs once per markdown block parse.
vi.mock('./rehypeContentLinks', async (importOriginal) => {
    const actual = await importOriginal<typeof RehypeAiAgentContentLinks>();
    return {
        rehypeAiAgentContentLinks: () => {
            const transform = actual.rehypeAiAgentContentLinks();
            return (tree: Parameters<typeof transform>[0]) => {
                stream.parses += 1;
                return transform(tree);
            };
        },
    };
});
vi.mock('../../store/hooks', () => ({
    useAiAgentStoreDispatch: () => vi.fn(),
    useAiAgentStoreSelector: () => null,
}));
vi.mock('../../../../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: { enabled: false } }),
}));
vi.mock('../../hooks/useProjectAiAgents', () => ({
    useRetryAiAgentThreadMessageMutation: () => ({ mutate: vi.fn() }),
    useUpdatePromptFeedbackMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../../../../providers/Ability/useAbilityContext', () => ({
    useAbilityContext: () => ({ can: () => true }),
}));
vi.mock('../../../../../providers/App/useApp', () => ({
    default: () => ({
        health: {},
        user: {
            data: { organizationUuid: 'org', ability: { can: () => true } },
        },
    }),
}));
vi.mock('./AgentChatDebugDrawer', () => ({ default: () => null }));
vi.mock('./AiDocumentCards', () => ({ default: () => null }));
vi.mock('./MessageTimingIndicator', () => ({
    MessageTimingIndicator: () => null,
}));
vi.mock('./ToolCalls/WritebackDiffModal', () => ({
    WritebackDiffModal: () => null,
}));

const message: AiAgentMessageAssistant = {
    role: 'assistant',
    status: 'pending',
    uuid: 'message',
    threadUuid: 'thread',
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
};

const streamOf = (content: string): AiAgentThreadStreamingState => ({
    threadUuid: 'thread',
    messageUuid: 'message',
    projectUuid: 'project',
    agentUuid: 'agent',
    autoApproveSql: false,
    content,
    parts: [{ type: 'text', text: content }],
    connection: { status: 'streaming' },
    wasInterrupted: false,
    toolCalls: [],
    reasoning: [],
    decidedToolCallIds: [],
    stepProgressMessages: [],
    timing: { startedAt: 0, firstTokenAt: 0, finishedAt: null },
});

const renderBubble = () =>
    renderWithProviders(
        <MemoryRouter>
            <AssistantBubble
                message={message}
                hiddenSibling={null}
                isLastMessage
                canRetry
                projectUuid="project"
                agentUuid="agent"
            />
        </MemoryRouter>,
    );

describe('streaming an answer', () => {
    it('renders sanitized HTML in the answer', async () => {
        stream.set(
            streamOf(
                '| Region |\n| --- |\n| North<br>South |\n\n' +
                    'See [details](data:text/plain,details). ' +
                    '<ld-mem-cite id="old-source"></ld-mem-cite>',
            ),
        );
        renderBubble();

        const cell = await screen.findByRole('cell');
        expect(cell.querySelector('br')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'details' })).toBeNull();
        expect(document.body).not.toHaveTextContent('ld-mem-cite');
    });

    it('parses only the block still being written on each frame', async () => {
        const finished = Array.from(
            { length: 10 },
            (_, i) =>
                `Finished paragraph ${i} with [a link](https://x.io/${i}).`,
        ).join('\n\n');
        let lastParagraph = 'Still writing';
        stream.set(streamOf(`${finished}\n\n${lastParagraph}`));
        renderBubble();
        expect(await screen.findAllByRole('link')).toHaveLength(10);

        stream.parses = 0;
        const frames = 5;
        for (let frame = 0; frame < frames; frame += 1) {
            lastParagraph += ' more words';
            const next = streamOf(`${finished}\n\n${lastParagraph}`);
            // eslint-disable-next-line no-await-in-loop
            await act(async () => stream.set(next));
        }

        await waitFor(() =>
            expect(document.body).toHaveTextContent(lastParagraph),
        );
        expect(stream.parses).toBeGreaterThan(0);
        expect(stream.parses).toBeLessThanOrEqual(frames);
    });
});

describe('streaming text after a tool call', () => {
    it('mounts the new text fresh so its words fade in', async () => {
        const toolCall = {
            type: 'toolCall' as const,
            toolCallId: 'call',
            toolName: 'loadSkill' as const,
            toolArgs: { name: 'research' },
            toolResult: null,
            isPreliminary: false,
        };
        stream.set(streamOf('Looking for the right explore'));
        renderBubble();
        await waitFor(() =>
            expect(document.body).toHaveTextContent(
                'Looking for the right explore',
            ),
        );
        const firstWord = document.querySelector('[data-sd-animate]');
        expect(firstWord).not.toBeNull();

        const answer = 'Revenue grew last quarter';
        await act(async () =>
            stream.set({
                ...streamOf(answer),
                parts: [
                    { type: 'text', text: 'Looking for the right explore' },
                    toolCall,
                    { type: 'text', text: answer },
                ],
            }),
        );

        await waitFor(() => expect(document.body).toHaveTextContent(answer));
        expect(firstWord?.isConnected).toBe(false);
        expect(
            Array.from(document.querySelectorAll('[data-sd-animate]')).map(
                (span) => span.textContent,
            ),
        ).toStrictEqual(answer.split(' '));
    });
});

const EmbeddedAnswer: FC<{
    agentActivity: 'summary' | 'hidden' | undefined;
    answer: AiAgentMessageAssistant;
}> = ({ agentActivity, answer }) => {
    const context = useContext(EmbedProviderContext);
    return (
        <EmbedProviderContext.Provider
            value={{
                ...context,
                embedToken: 'token',
                content: { type: 'aiAgent', agentUuid: 'agent', agentActivity },
            }}
        >
            <MemoryRouter>
                <AssistantBubble
                    message={answer}
                    hiddenSibling={null}
                    isLastMessage
                    canRetry
                    projectUuid="project"
                    agentUuid="agent"
                />
            </MemoryRouter>
        </EmbedProviderContext.Provider>
    );
};

describe('embedded agent activity', () => {
    const skill = {
        toolCallId: 'skill',
        toolName: 'loadSkill' as const,
        toolArgs: { name: 'private-skill' },
    };

    it('shows only one working indicator through narration and tool calls in hidden mode', async () => {
        stream.set({ ...streamOf(''), parts: [] });
        renderWithProviders(
            <EmbeddedAnswer agentActivity="hidden" answer={message} />,
        );
        expect(screen.getByRole('status', { name: 'Working' })).toBeVisible();

        await act(async () =>
            stream.set({
                ...streamOf('Checking private-slug'),
                parts: [
                    { type: 'text', text: 'Checking private-slug' },
                    { ...skill, type: 'toolCall', toolResult: null },
                ],
            } satisfies AiAgentThreadStreamingState),
        );
        expect(screen.getByRole('status', { name: 'Working' })).toBeVisible();
        expect(document.body).not.toHaveTextContent(
            /private-slug|private-skill/,
        );
    });

    it.each([
        { status: 'recovering' },
        { status: 'polling' },
        { status: 'complete' },
        { status: 'error', error: 'Connection lost' },
    ] as const)(
        'keeps narration hidden when the connection is $status',
        async (connection) => {
            const narration = 'Checking the dashboard';
            stream.set({
                ...streamOf(narration),
                connection,
                parts: [
                    { type: 'text', text: narration },
                    { ...skill, type: 'toolCall', toolResult: null },
                ],
            });
            const { rerender } = renderWithProviders(
                <EmbeddedAnswer agentActivity="hidden" answer={message} />,
            );
            expect(document.body).not.toHaveTextContent(narration);
            if (connection.status !== 'error') {
                expect(
                    screen.getByRole('status', { name: 'Working' }),
                ).toBeVisible();
                rerender(
                    <EmbeddedAnswer
                        agentActivity="hidden"
                        answer={{
                            ...message,
                            status: 'idle',
                            message: 'Saved reply',
                        }}
                    />,
                );
                await waitFor(() =>
                    expect(document.body).toHaveTextContent('Saved reply'),
                );
                expect(document.body).not.toHaveTextContent(narration);
                expect(
                    screen.queryByRole('status', { name: 'Working' }),
                ).toBeNull();
            } else {
                expect(
                    screen.queryByRole('status', { name: 'Working' }),
                ).toBeNull();
            }
        },
    );

    it('keeps a single progress indicator while only internal tools are running', () => {
        stream.set({
            ...streamOf(''),
            reasoning: [{ reasoningId: 'r', parts: ['Internal reasoning'] }],
            parts: [
                {
                    type: 'toolCall',
                    toolCallId: 'call',
                    toolName: 'loadMcpTools',
                    toolArgs: { names: ['tool'] },
                    toolResult: null,
                },
            ],
        });
        renderWithProviders(
            <EmbeddedAnswer agentActivity="summary" answer={message} />,
        );
        expect(screen.getByRole('status', { name: 'Working' })).toBeVisible();
        expect(document.body).not.toHaveTextContent('Internal reasoning');
    });

    it.each(['summary', 'hidden'] as const)(
        'marks a stopped %s turn with no visible output',
        (agentActivity) => {
            stream.set(null);
            renderWithProviders(
                <EmbeddedAnswer
                    agentActivity={agentActivity}
                    answer={{
                        ...message,
                        status: 'idle',
                        message: '',
                        interrupted: true,
                    }}
                />,
            );
            expect(screen.getByText('Stopped')).toBeVisible();
            expect(screen.queryByText('Working')).toBeNull();
        },
    );

    it.each(['summary', 'hidden', undefined] as const)(
        'streams with %s activity',
        (agentActivity) => {
            stream.set({
                ...streamOf(''),
                reasoning: [{ reasoningId: 'r', parts: ['private reasoning'] }],
                parts: [{ ...skill, type: 'toolCall', toolResult: null }],
            } satisfies AiAgentThreadStreamingState);
            renderWithProviders(
                <EmbeddedAnswer
                    agentActivity={agentActivity}
                    answer={message}
                />,
            );
            if (!agentActivity) {
                expect(document.body).toHaveTextContent('private-skill');
                return;
            }
            expect(document.body).not.toHaveTextContent(
                /private-skill|private reasoning/,
            );
            if (agentActivity === 'hidden') {
                expect(
                    screen.getByRole('status', { name: 'Working' }),
                ).toBeVisible();
                expect(document.body).not.toHaveTextContent('Loading skill');
            } else {
                expect(screen.getByText('Loading skill')).toBeVisible();
            }
        },
    );

    it.each(['summary', 'hidden'] as const)(
        'keeps the reloaded answer with %s activity',
        async (agentActivity) => {
            stream.set(null);
            const answer: AiAgentMessageAssistant = {
                ...message,
                status: 'idle',
                message: 'The final answer',
                toolCalls: [
                    skill,
                    {
                        toolCallId: 'read',
                        toolName: 'readContent',
                        toolArgs: { type: 'dashboard', slug: 'private-slug' },
                    },
                ].map((call) => ({
                    ...call,
                    uuid: call.toolCallId,
                    promptUuid: 'prompt',
                    createdAt: new Date(),
                    toolType: 'built-in',
                    parentToolCallId: null,
                })),
                reasoning: [
                    {
                        uuid: 'r',
                        promptUuid: 'prompt',
                        createdAt: new Date(),
                        reasoningId: 'r',
                        text: 'private reasoning',
                    },
                ],
            };
            renderWithProviders(
                <EmbeddedAnswer
                    agentActivity={agentActivity}
                    answer={answer}
                />,
            );
            await waitFor(() =>
                expect(document.body).toHaveTextContent('The final answer'),
            );
            expect(document.body).not.toHaveTextContent(
                /private-skill|private-slug|private reasoning|Working/,
            );
            const card = screen.queryByRole('button', { name: /Steps taken/ });
            if (agentActivity === 'hidden') {
                expect(card).toBeNull();
                expect(document.body).not.toHaveTextContent('Loaded skill');
            } else {
                expect(card).toHaveAttribute('aria-expanded', 'false');
                await userEvent.click(
                    screen.getByRole('button', { name: /Steps taken/ }),
                );
                expect(card).toHaveAttribute('aria-expanded', 'true');
                expect(screen.getByText('Loaded skill')).toBeVisible();
                expect(screen.getByText('Read dashboard')).toBeVisible();
                expect(
                    screen.queryByRole('button', {
                        name: /Loaded skill|Read dashboard/,
                    }),
                ).toBeNull();
                expect(document.body).not.toHaveTextContent(
                    /private-skill|private-slug|private reasoning/,
                );
            }
        },
    );
});
