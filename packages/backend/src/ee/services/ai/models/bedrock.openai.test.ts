import { generateText, isStepCount, tool } from 'ai';
import { z } from 'zod';
import { getAvailableModels, getModel, type CopilotConfigForModel } from '.';
import { lightdashConfigMock } from '../../../../config/lightdashConfig.mock';

const copilotConfig = (
    region: string,
    inferenceProfilePrefix?: string,
): CopilotConfigForModel => ({
    ...lightdashConfigMock.ai.copilot,
    defaultProvider: 'bedrock',
    providers: {
        bedrock: {
            apiKey: 'test',
            region,
            inferenceProfilePrefix,
            modelName: 'gpt-6.1-terra',
            customHeaders: {},
            supportsStreaming: true,
        },
    },
});

const converseResponse = (content: unknown[], stopReason: string) =>
    new Response(
        JSON.stringify({
            output: { message: { role: 'assistant', content } },
            stopReason,
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        }),
        { headers: { 'content-type': 'application/json' } },
    );

describe('OpenAI models on Bedrock', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('runs a tool loop over Converse without prompt cache points', async () => {
        const requests: { url: string; body: string }[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string | URL, init: RequestInit) => {
                requests.push({ url: String(url), body: String(init.body) });
                return requests.length === 1
                    ? converseResponse(
                          [
                              {
                                  reasoningContent: {
                                      redactedContent: 'encrypted',
                                  },
                              },
                              {
                                  toolUse: {
                                      toolUseId: 'call_1',
                                      name: 'countOrders',
                                      input: { status: 'paid' },
                                  },
                              },
                          ],
                          'tool_use',
                      )
                    : converseResponse([{ text: '42 orders' }], 'end_turn');
            }),
        );
        const { model, callOptions, providerOptions } = getModel(
            copilotConfig('ap-northeast-1', 'global'),
            { enableReasoning: true },
        );

        const result = await generateText({
            model,
            ...callOptions,
            providerOptions,
            instructions: {
                role: 'system',
                content: 'You are an analyst',
                providerOptions: {
                    bedrock: { cachePoint: { type: 'default' } },
                },
            },
            prompt: 'How many paid orders?',
            tools: {
                countOrders: tool({
                    inputSchema: z.object({ status: z.string() }),
                    execute: async () => '42',
                }),
            },
            stopWhen: isStepCount(2),
            maxRetries: 0,
        });

        expect(result.text).toBe('42 orders');
        expect(requests).toHaveLength(2);
        expect(decodeURIComponent(requests[0].url)).toContain(
            '/model/global.openai.gpt-6.1-terra/converse',
        );
        expect(JSON.parse(requests[0].body)).toMatchObject({
            system: [{ text: 'You are an analyst' }],
            additionalModelRequestFields: {
                reasoning: { effort: 'medium', summary: 'auto' },
            },
            toolConfig: { tools: [{ toolSpec: { name: 'countOrders' } }] },
        });
        requests.forEach(({ body }) =>
            expect(body).not.toContain('cachePoint'),
        );
        expect(requests[1].body).toContain('"redactedContent":"encrypted"');
        expect(requests[1].body).toContain('"toolUseId":"call_1"');
    });

    it.each([
        ['us-east-1', undefined, 'us.openai.gpt-6.1-terra'],
        ['ap-northeast-1', 'global', 'global.openai.gpt-6.1-terra'],
    ])('serves %s with prefix %s', (region, prefix, modelId) => {
        const config = copilotConfig(region, prefix);
        expect(getModel(config).model.modelId).toBe(modelId);
        expect(getAvailableModels(config).map(({ name }) => name)).toEqual(
            expect.arrayContaining([
                'gpt-6.1-sol',
                'gpt-6.1-terra',
                'gpt-6-luna',
            ]),
        );
    });

    it.each([
        ['ap-northeast-1', undefined],
        ['ap-northeast-1', 'jp'],
        ['eu-west-1', undefined],
    ])('never widens the geography of %s with prefix %s', (region, prefix) => {
        const config = copilotConfig(region, prefix);
        expect(() => getModel(config)).toThrow(/"us" or "global"/);
        const names = getAvailableModels(config).map(({ name }) => name);
        expect(names).toContain('claude-sonnet-5-5');
        expect(names.filter((name) => name.startsWith('gpt-'))).toEqual([]);
        expect(
            getModel(config, { useFastModel: true }).model.modelId,
        ).toContain('claude-haiku');
    });
});
