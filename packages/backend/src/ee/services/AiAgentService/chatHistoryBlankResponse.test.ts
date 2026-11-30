import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: vi
        .fn()
        // eslint-disable-next-line prefer-arrow-callback
        .mockImplementation(function MockAiAgentMcpRuntimeClient() {
            return {};
        }),
}));

const buildHistory = (response: string | null) =>
    new AiAgentService({
        aiAgentModel: {
            getContextForPromptUuids: vi.fn().mockResolvedValue(new Map()),
            getToolCallsAndResultsForPrompt: vi.fn().mockResolvedValue([]),
        },
        lightdashConfig: {},
    } as unknown as ConstructorParameters<
        typeof AiAgentService
    >[0]).getChatHistoryFromThreadMessages(
        [
            {
                ai_prompt_uuid: 'stopped-prompt',
                prompt: 'Save it to my space',
                response,
                error_message: null,
                human_score: null,
                human_feedback: null,
            },
        ] as never,
        {
            projectUuid: 'project-1',
            currentPromptUuid: 'follow-up-prompt',
            threadUuid: 'thread-uuid',
        },
    );

describe('AiAgentService chat history assistant responses', () => {
    it('skips a whitespace-only response from a stopped turn', async () => {
        expect(await buildHistory('\n')).toEqual([
            { role: 'user', content: 'Save it to my space' },
        ]);
    });

    it('keeps a normal response', async () => {
        expect(await buildHistory('Saved the chart.')).toEqual([
            { role: 'user', content: 'Save it to my space' },
            { role: 'assistant', content: 'Saved the chart.' },
        ]);
    });
});
