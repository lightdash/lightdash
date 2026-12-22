import { isStepCount, readUIMessageStream, streamText, tool } from 'ai';
import type { JSONValue, LanguageModel } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { z } from 'zod';
import { lightdashConfigMock } from '../../../../config/lightdashConfig.mock';
import type { LightdashConfig } from '../../../../config/parseConfig';
import { overlayOrgProviderApiKeys } from '../OrgAiCopilotConfigResolver';
import {
    applyStreamingCapability,
    filterModelsForOrg,
    getAvailableModels,
    getCompactionModelMetadata,
    getDefaultModel,
    getFastModelForAccessibleKey,
    getModel,
    getOrgModelCatalogue,
    getOrgModelOptions,
    MODEL_PRESETS,
    pickAmbientAnthropicPreset,
    reconcileInheritedModelConfig,
    resolveModelConfigForPrompt,
    type OrgModelOverrides,
} from './index';
import type { ModelPreset, ModelPresetProvider } from './presets';

const baseCopilotConfig = lightdashConfigMock.ai.copilot;

const noOrgOverrides: OrgModelOverrides = {
    modelVisibility: null,
    keyAccessibleModelIds: null,
};

const orgCatalogue = (
    config: LightdashConfig['ai']['copilot'],
    overrides: OrgModelOverrides,
) => getOrgModelCatalogue(getAvailableModels(config), overrides);

const orgOptions = (
    config: LightdashConfig['ai']['copilot'],
    overrides: OrgModelOverrides,
) =>
    getOrgModelOptions(
        orgCatalogue(config, overrides),
        getDefaultModel(config),
    );

const instanceOptions = (config: LightdashConfig['ai']['copilot']) =>
    orgOptions(config, noOrgOverrides);

const copilotConfigWithStreaming = (supportsStreaming: boolean) => ({
    ...baseCopilotConfig,
    providers: {
        ...baseCopilotConfig.providers,
        openai: {
            ...baseCopilotConfig.providers.openai!,
            supportsStreaming,
        },
    },
});

const azureCopilotConfig = (
    overrides: Partial<
        NonNullable<LightdashConfig['ai']['copilot']['providers']['azure']>
    >,
): LightdashConfig['ai']['copilot'] => ({
    ...baseCopilotConfig,
    defaultProvider: 'azure',
    providers: {
        azure: {
            endpoint: 'https://example.openai.azure.com',
            apiKey: 'test',
            apiVersion: '2025-01-01',
            deploymentName: 'current-deployment',
            deploymentSupportsReasoning: false,
            reasoningEffort: null,
            useDeploymentBasedUrls: true,
            useChatCompletions: false,
            customHeaders: {},
            supportsStreaming: true,
            ...overrides,
        },
    },
});

// Captures the HTTP request a model would send without a real upstream: the
// stubbed fetch fails, so the call rejects after the request has been built.
type V4Model = Extract<
    Exclude<LanguageModel, string>,
    { specificationVersion: 'v4' }
>;
type ModelCallOptions = Parameters<V4Model['doGenerate']>[0];

const captureRequest = async (call: () => PromiseLike<unknown>) => {
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchSpy);
    try {
        await call();
    } catch {
        // The stubbed upstream always fails; only the request matters.
    } finally {
        vi.unstubAllGlobals();
    }
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [
        string | URL,
        RequestInit,
    ];
    return {
        url: url.toString(),
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
    };
};

const asV4Model = (model: Exclude<LanguageModel, string>) => {
    if (model.specificationVersion !== 'v4') {
        throw new Error('expected a v4 language model');
    }
    return model;
};

const captureModelRequest = async (
    model: Exclude<LanguageModel, string>,
    providerOptions: Record<string, Record<string, JSONValue>> | undefined,
    tools: ModelCallOptions['tools'] = [],
    prompt: ModelCallOptions['prompt'] = [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    ],
) =>
    captureRequest(() =>
        asV4Model(model).doGenerate({ prompt, providerOptions, tools }),
    );

const addTool: NonNullable<ModelCallOptions['tools']>[number] = {
    type: 'function',
    name: 'add',
    inputSchema: { type: 'object', properties: {} },
};

const captureStreamRequest = async (model: Exclude<LanguageModel, string>) =>
    captureRequest(() =>
        asV4Model(model).doStream({
            prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        }),
    );

const copilotConfigWithChatCompletions = () => {
    const config = copilotConfigWithStreaming(true);
    return {
        ...config,
        providers: {
            ...config.providers,
            openai: {
                ...config.providers.openai,
                useChatCompletions: true,
            },
        },
    };
};

describe('getDefaultModel', () => {
    it('returns the default model when the configured provider is present', () => {
        expect(getDefaultModel(baseCopilotConfig)).toEqual({
            name: baseCopilotConfig.providers.openai!.modelName,
            provider: 'openai',
        });
    });

    it('returns null when the configured default provider is not set up', () => {
        // Reproduces the blank-Settings-page bug: defaultProvider `openai`
        // with no OPENAI_API_KEY (providers.openai absent) must degrade to
        // null rather than throw, so /aiAgents/admin/settings stays 2xx.
        const configWithoutProvider = {
            ...baseCopilotConfig,
            defaultProvider: 'openai' as const,
            providers: {},
        };

        expect(getDefaultModel(configWithoutProvider)).toBeNull();
    });

    it('returns null when the default azure provider is not configured', () => {
        const configWithoutAzure = {
            ...baseCopilotConfig,
            defaultProvider: 'azure' as const,
            providers: {},
        };

        expect(getDefaultModel(configWithoutAzure)).toBeNull();
    });
});

describe('getModel', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it.each(MODEL_PRESETS.openai.map((preset) => preset.name))(
        'forces sequential tool execution for OpenAI preset %s',
        (modelName) => {
            // Parallel tool calls in one step dropped some executions on OpenAI
            // models; each preset is the only place this flag is set.
            const { providerOptions } = getModel(
                copilotConfigWithStreaming(true),
                { modelName },
            );

            if (!providerOptions || !('openai' in providerOptions)) {
                throw new Error('expected openai provider options');
            }
            expect(providerOptions.openai.parallelToolCalls).toBe(false);
        },
    );

    it('uses low OpenAI reasoning without summaries when extended reasoning is disabled', () => {
        const { callOptions, providerOptions } = getModel(
            copilotConfigWithStreaming(true),
            {
                enableReasoning: false,
                modelName: 'gpt-5.5',
            },
        );

        if (!providerOptions || !('openai' in providerOptions)) {
            throw new Error('expected openai provider options');
        }
        expect(callOptions).toEqual({});
        expect(providerOptions.openai.reasoningEffort).toBe('low');
        expect(providerOptions.openai.reasoningSummary).toBeUndefined();
    });

    it.each([
        ['gpt-6-luna', 'none'],
        ['gpt-5.5', 'low'],
    ])(
        'applies %s minimal reasoning options only where the preset defines them',
        (modelName, expectedEffort) => {
            const { providerOptions } = getModel(
                copilotConfigWithStreaming(true),
                { enableReasoning: false, minimalReasoning: true, modelName },
            );

            if (!providerOptions || !('openai' in providerOptions)) {
                throw new Error('expected openai provider options');
            }
            expect(providerOptions.openai.reasoningEffort).toBe(expectedEffort);
        },
    );

    it('keeps OpenAI Responses requests stateless when callers pass no provider options', async () => {
        // e.g. agent routing and eval judges call with the model alone.
        const { model } = getModel(copilotConfigWithStreaming(true), {
            modelName: 'gpt-5.5',
        });

        const { body } = await captureModelRequest(model, undefined);
        expect(body.store).toBe(false);
        expect(body.include).toEqual(['reasoning.encrypted_content']);
    });

    it('enables OpenAI reasoning only when requested', () => {
        const { providerOptions } = getModel(copilotConfigWithStreaming(true), {
            enableReasoning: true,
            modelName: 'gpt-5.5',
        });

        if (!providerOptions || !('openai' in providerOptions)) {
            throw new Error('expected openai provider options');
        }
        expect(providerOptions.openai.reasoningEffort).toBe('medium');
        expect(providerOptions.openai.reasoningSummary).toBe('auto');
    });

    it('keeps a preset-pinned reasoning effort on Chat Completions', async () => {
        const { model, providerOptions } = getModel(
            copilotConfigWithChatCompletions(),
            { enableReasoning: true, modelName: 'gpt-5-mini' },
        );

        const { body } = await captureModelRequest(model, providerOptions);
        expect(body.reasoning_effort).toBe('minimal');
    });

    it('keeps preset-specific reasoning effort when enabled', () => {
        const { providerOptions } = getModel(copilotConfigWithStreaming(true), {
            enableReasoning: true,
            modelName: 'gpt-5-mini',
        });

        if (!providerOptions || !('openai' in providerOptions)) {
            throw new Error('expected openai provider options');
        }
        expect(providerOptions.openai.parallelToolCalls).toBe(false);
        expect(providerOptions.openai.reasoningEffort).toBe('minimal');
    });

    it('resends earlier steps in full instead of by item ID', async () => {
        // Zero Data Retention accounts reject `item_reference` inputs.
        const { model, providerOptions } = getModel(
            copilotConfigWithStreaming(true),
            { modelName: 'gpt-6.1-sol' },
        );

        const { body } = await captureModelRequest(
            model,
            providerOptions,
            [],
            [
                { role: 'user', content: [{ type: 'text', text: 'hi' }] },
                {
                    role: 'assistant',
                    content: [
                        {
                            type: 'reasoning',
                            text: '',
                            providerOptions: {
                                openai: {
                                    itemId: 'rs_1',
                                    reasoningEncryptedContent: 'encrypted',
                                },
                            },
                        },
                        {
                            type: 'text',
                            text: 'Looking it up.',
                            providerOptions: { openai: { itemId: 'msg_1' } },
                        },
                    ],
                },
                { role: 'user', content: [{ type: 'text', text: 'go on' }] },
            ],
        );

        expect(body.input).toEqual([
            { role: 'user', content: [{ type: 'input_text', text: 'hi' }] },
            {
                type: 'reasoning',
                id: 'rs_1',
                encrypted_content: 'encrypted',
                summary: [],
            },
            { role: 'assistant', content: 'Looking it up.' },
            { role: 'user', content: [{ type: 'input_text', text: 'go on' }] },
        ]);
    });

    it('sends OpenAI requests to the Responses API by default', async () => {
        const { model, providerOptions } = getModel(
            copilotConfigWithStreaming(true),
            { enableReasoning: true, modelName: 'gpt-5.5' },
        );

        const { url, body } = await captureModelRequest(model, providerOptions);
        expect(url).toBe('https://api.openai.com/v1/responses');
        expect(body.input).toBeDefined();
        expect(body.reasoning).toEqual({
            effort: 'medium',
            summary: 'auto',
        });
        expect(body.store).toBe(false);
        expect(body.include).toEqual(['reasoning.encrypted_content']);
        expect(body.parallel_tool_calls).toBe(false);
    });

    it('sends OpenAI requests to Chat Completions when useChatCompletions is on', async () => {
        const { model, providerOptions } = getModel(
            copilotConfigWithChatCompletions(),
            { enableReasoning: true, modelName: 'gpt-5.5' },
        );

        const { url, body } = await captureModelRequest(model, providerOptions);
        expect(url).toBe('https://api.openai.com/v1/chat/completions');
        expect(body.messages).toBeDefined();
        expect(body.input).toBeUndefined();
        expect(body.reasoning_effort).toBe('none');
        expect(body.reasoning).toBeUndefined();
        expect(body.store).toBeUndefined();
        expect(body.include).toBeUndefined();
    });

    it('only sends parallel_tool_calls on Chat Completions requests that carry tools', async () => {
        const { model, providerOptions } = getModel(
            copilotConfigWithChatCompletions(),
            { modelName: 'gpt-5.5' },
        );

        const withTools = await captureModelRequest(model, providerOptions, [
            addTool,
        ]);
        expect(withTools.body.parallel_tool_calls).toBe(false);

        const withoutTools = await captureModelRequest(model, providerOptions);
        expect(withoutTools.body.parallel_tool_calls).toBeUndefined();
        expect(withoutTools.body.reasoning_effort).toBe('none');
    });

    it('sends Azure requests to the Responses API by default', async () => {
        // The Responses model only forwards reasoning for ids it recognises
        // as reasoning models, so a custom deployment name would hide it.
        const { model, providerOptions } = getModel(
            azureCopilotConfig({
                deploymentName: 'gpt-5.5',
                deploymentSupportsReasoning: true,
            }),
        );

        const { url, body } = await captureModelRequest(model, providerOptions);
        expect(url).toBe(
            'https://example.openai.azure.com/deployments/gpt-5.5/responses?api-version=2025-01-01',
        );
        expect(body.input).toBeDefined();
        expect(body.reasoning).toEqual({
            effort: 'medium',
            summary: 'auto',
        });
    });

    it('sends Azure requests to Chat Completions when useChatCompletions is on', async () => {
        const { model, providerOptions } = getModel(
            azureCopilotConfig({
                deploymentSupportsReasoning: true,
                useChatCompletions: true,
            }),
        );

        const { url, body } = await captureModelRequest(model, providerOptions);
        expect(url).toBe(
            'https://example.openai.azure.com/deployments/current-deployment/chat/completions?api-version=2025-01-01',
        );
        expect(body.messages).toBeDefined();
        expect(body.input).toBeUndefined();
        expect(body.reasoning_effort).toBe('none');
        expect(body.reasoning).toBeUndefined();
    });

    it('sends a configured Azure reasoning effort instead of the Chat Completions default', async () => {
        const { model, providerOptions } = getModel(
            azureCopilotConfig({
                deploymentSupportsReasoning: true,
                useChatCompletions: true,
                reasoningEffort: 'minimal',
            }),
        );

        const { body } = await captureModelRequest(model, providerOptions);
        expect(body.reasoning_effort).toBe('minimal');
    });

    it('sends a configured Azure reasoning effort on the Responses API', async () => {
        const { model, providerOptions } = getModel(
            azureCopilotConfig({
                deploymentName: 'gpt-5.5',
                deploymentSupportsReasoning: true,
                reasoningEffort: 'low',
            }),
        );

        const { body } = await captureModelRequest(model, providerOptions);
        expect(body.reasoning).toEqual({ effort: 'low', summary: 'auto' });
    });

    it('streams natively when the provider supports streaming', async () => {
        const { model } = getModel(copilotConfigWithStreaming(true));

        const { body } = await captureStreamRequest(model);
        expect(body.stream).toBe(true);
        expect(body.store).toBe(false);
    });

    it('stamps lightdash-managed when the resolved provider is declared Lightdash-managed and not BYO', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            lightdashManagedProviders: ['openai'],
        });
        expect(keyManagement).toBe('lightdash-managed');
    });

    it('stamps self-managed when the resolved provider is in byoProviders', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            byoProviders: ['openai'],
        });
        expect(keyManagement).toBe('self-managed');
    });

    it('stamps lightdash-managed when a different provider is BYO', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            lightdashManagedProviders: ['openai'],
            byoProviders: ['anthropic'],
        });
        expect(keyManagement).toBe('lightdash-managed');
    });

    it('honors a pinned Azure deployment name', () => {
        const { model } = getModel(
            {
                ...baseCopilotConfig,
                defaultProvider: 'azure',
                providers: {
                    azure: {
                        endpoint: 'https://example.openai.azure.com',
                        apiKey: 'test',
                        apiVersion: '2025-01-01',
                        deploymentName: 'current-deployment',
                        deploymentSupportsReasoning: false,
                        reasoningEffort: null,
                        useDeploymentBasedUrls: true,
                        useChatCompletions: false,
                        customHeaders: {},
                        supportsStreaming: true,
                    },
                },
            },
            {
                provider: 'azure',
                modelName: 'run-selected-deployment',
                trustPinnedModelName: true,
            },
        );

        expect(model.modelId).toBe('run-selected-deployment');
    });

    it('honors a pinned OpenRouter model name', () => {
        const { model } = getModel(
            {
                ...baseCopilotConfig,
                defaultProvider: 'openrouter',
                providers: {
                    openrouter: {
                        apiKey: 'test',
                        modelName: 'current/model',
                        allowedProviders: ['openai'],
                        providerOrder: [],
                        sortOrder: 'latency',
                        customHeaders: {},
                        supportsStreaming: true,
                    },
                },
            },
            {
                provider: 'openrouter',
                modelName: 'run-selected/model',
                trustPinnedModelName: true,
            },
        );

        expect(model.modelId).toBe('run-selected/model');
    });

    it('honors an allowlisted OpenRouter model selection', () => {
        const { model } = getModel(
            {
                ...baseCopilotConfig,
                defaultProvider: 'openrouter',
                providers: {
                    openrouter: {
                        apiKey: 'test',
                        modelName: 'qwen/qwen3.8-flash',
                        availableModels: [
                            'qwen/qwen3.8-flash',
                            'moonshotai/kimi-k3',
                        ],
                        allowedProviders: [],
                        providerOrder: [],
                        sortOrder: 'latency',
                        customHeaders: {},
                        supportsStreaming: true,
                    },
                },
            },
            {
                provider: 'openrouter',
                modelName: 'moonshotai/kimi-k3',
            },
        );

        expect(model.modelId).toBe('moonshotai/kimi-k3');
    });

    it('ignores untrusted Azure and OpenRouter model-name overrides', () => {
        const azure = getModel(
            {
                ...baseCopilotConfig,
                defaultProvider: 'azure',
                providers: {
                    azure: {
                        endpoint: 'https://example.openai.azure.com',
                        apiKey: 'test',
                        apiVersion: '2025-01-01',
                        deploymentName: 'configured-deployment',
                        deploymentSupportsReasoning: false,
                        reasoningEffort: null,
                        useDeploymentBasedUrls: true,
                        useChatCompletions: false,
                        customHeaders: {},
                        supportsStreaming: true,
                    },
                },
            },
            { provider: 'azure', modelName: 'caller-controlled-deployment' },
        );
        const openrouter = getModel(
            {
                ...baseCopilotConfig,
                defaultProvider: 'openrouter',
                providers: {
                    openrouter: {
                        apiKey: 'test',
                        modelName: 'configured/model',
                        allowedProviders: ['openai'],
                        providerOrder: [],
                        sortOrder: 'latency',
                        customHeaders: {},
                        supportsStreaming: true,
                    },
                },
            },
            {
                provider: 'openrouter',
                modelName: 'caller-controlled/model',
            },
        );

        expect(azure.model.modelId).toBe('configured-deployment');
        expect(openrouter.model.modelId).toBe('configured/model');
    });

    it.each(['claude-opus-5', 'claude-opus-5-5'])(
        'resolves a pinned Bedrock inference-profile model id for %s',
        (modelName) => {
            const { model } = getModel(
                {
                    ...baseCopilotConfig,
                    defaultProvider: 'bedrock',
                    providers: {
                        bedrock: {
                            apiKey: 'test',
                            region: 'eu-west-1',
                            inferenceProfilePrefix: 'jp',
                            modelName: 'claude-sonnet-5',
                            customHeaders: {},
                            supportsStreaming: true,
                        },
                    },
                },
                {
                    provider: 'bedrock',
                    modelName: `jp.anthropic.${modelName}`,
                },
            );

            expect(model.modelId).toBe(`jp.anthropic.${modelName}`);
        },
    );

    it('stamps lightdash-managed only when Lightdash infrastructure declared the provider', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            lightdashManagedProviders: ['openai'],
        });
        expect(keyManagement).toBe('lightdash-managed');
    });

    it('stamps self-managed when the resolved provider is not declared as Lightdash-managed', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            lightdashManagedProviders: ['anthropic'],
        });
        expect(keyManagement).toBe('self-managed');
    });

    it('stamps self-managed by default (self-hosted, or a dedicated instance on a customer key)', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            lightdashManagedProviders: [],
        });
        expect(keyManagement).toBe('self-managed');
    });

    it('stamps self-managed for an org UI key even when the instance key is Lightdash-managed', () => {
        const { keyManagement } = getModel({
            ...copilotConfigWithStreaming(true),
            lightdashManagedProviders: ['openai'],
            byoProviders: ['openai'],
        });
        expect(keyManagement).toBe('self-managed');
    });

    it('serves streams as non-streaming requests when the provider does not support streaming', async () => {
        const { model } = getModel(copilotConfigWithStreaming(false));

        const { body } = await captureStreamRequest(model);
        expect(body.stream).toBeUndefined();
        expect(body.store).toBe(false);
    });
});

describe('GPT Sol, Terra and Luna model lifecycle', () => {
    it.each(['gpt-6-sol', 'gpt-5.6-sol'])(
        'upgrades new threads using %s to GPT-6.1 Sol',
        (modelName) => {
            expect(
                resolveModelConfigForPrompt(
                    orgCatalogue(baseCopilotConfig, noOrgOverrides),
                    {
                        modelName,
                        modelProvider: 'openai',
                        reasoning: true,
                    },
                ),
            ).toEqual({
                modelName: 'gpt-6.1-sol',
                modelProvider: 'openai',
                reasoning: true,
            });
        },
    );

    it.each(['gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-luna'])(
        'deprecates %s without changing saved model resolution',
        (modelName) => {
            const config = {
                ...baseCopilotConfig,
                providers: {
                    openai: {
                        ...baseCopilotConfig.providers.openai!,
                        modelName,
                    },
                },
            };
            const options = instanceOptions(config);
            expect(options).toContainEqual(
                expect.objectContaining({
                    name: modelName,
                    deprecated: true,
                    default: true,
                }),
            );
            expect(getModel(config).model.modelId).toBe(modelName);
            expect(
                getModel(baseCopilotConfig, {
                    provider: 'openai',
                    modelName,
                }).model.modelId,
            ).toBe(modelName);
        },
    );

    it.each([
        ['gpt-6.1-sol', 'GPT-6.1 Sol'],
        ['gpt-6.1-terra', 'GPT-6.1 Terra'],
        ['gpt-6-luna', 'GPT-6 Luna'],
    ])('offers %s for agent selection', (modelName, displayName) => {
        const options = instanceOptions(baseCopilotConfig);
        expect(options).toContainEqual(
            expect.objectContaining({
                name: modelName,
                modelId: modelName,
                displayName,
                provider: 'openai',
                supportsReasoning: true,
                deprecated: false,
            }),
        );
        const { model, providerOptions } = getModel(baseCopilotConfig, {
            provider: 'openai',
            modelName,
            enableReasoning: true,
        });
        expect(model.modelId).toBe(modelName);
        expect(providerOptions).toMatchObject({
            openai: { reasoningEffort: 'medium', parallelToolCalls: false },
        });
    });
});

describe('Opus model lifecycle', () => {
    const config = {
        ...baseCopilotConfig,
        providers: {
            anthropic: {
                apiKey: 'test',
                modelName: 'claude-opus-5',
                customHeaders: {},
                supportsStreaming: true,
                supportsContextManagement: true,
            },
            bedrock: {
                apiKey: 'test',
                region: 'us-east-1',
                modelName: 'claude-opus-5',
                customHeaders: {},
                supportsStreaming: true,
            },
        },
    };

    it.each(['anthropic', 'bedrock'] as const)(
        'resolves saved Opus 5 configurations and enables adaptive reasoning for Opus 5.5 on %s',
        (provider) => {
            const oldModel = getModel(config, { provider });
            expect(oldModel.model.modelId).toBe(
                provider === 'anthropic'
                    ? 'claude-opus-5'
                    : 'us.anthropic.claude-opus-5',
            );
            const newModel = getModel(config, {
                provider,
                modelName: 'claude-opus-5-5',
                enableReasoning: true,
            });
            expect(newModel.model.modelId).toBe(
                provider === 'anthropic'
                    ? 'claude-opus-5-5'
                    : 'us.anthropic.claude-opus-5-5',
            );
            expect(newModel.callOptions.temperature).toBeUndefined();
            expect(newModel.providerOptions).toMatchObject(
                provider === 'anthropic'
                    ? {
                          anthropic: {
                              thinking: { type: 'adaptive' },
                              effort: 'high',
                          },
                      }
                    : {
                          bedrock: {
                              reasoningConfig: {
                                  type: 'adaptive',
                                  maxReasoningEffort: 'high',
                              },
                          },
                      },
            );
        },
    );
});

describe('Sonnet model lifecycle', () => {
    const config = {
        ...baseCopilotConfig,
        providers: {
            anthropic: {
                apiKey: 'test',
                modelName: 'claude-sonnet-5',
                customHeaders: {},
                supportsStreaming: true,
                supportsContextManagement: true,
            },
            bedrock: {
                apiKey: 'test',
                region: 'us-east-1',
                modelName: 'claude-sonnet-5',
                customHeaders: {},
                supportsStreaming: true,
            },
        },
    };

    it.each(['anthropic', 'bedrock'] as const)(
        'resolves saved Sonnet 5 configurations and enables adaptive reasoning for Sonnet 5.5 on %s',
        (provider) => {
            const oldModel = getModel(config, { provider });
            expect(oldModel.model.modelId).toBe(
                provider === 'anthropic'
                    ? 'claude-sonnet-5'
                    : 'us.anthropic.claude-sonnet-5',
            );
            const newModel = getModel(config, {
                provider,
                modelName: 'claude-sonnet-5-5',
                enableReasoning: true,
            });
            expect(newModel.model.modelId).toBe(
                provider === 'anthropic'
                    ? 'claude-sonnet-5-5'
                    : 'us.anthropic.claude-sonnet-5-5',
            );
            expect(newModel.callOptions.temperature).toBeUndefined();
            expect(newModel.providerOptions).toMatchObject(
                provider === 'anthropic'
                    ? {
                          anthropic: {
                              thinking: { type: 'adaptive' },
                              effort: 'high',
                          },
                      }
                    : {
                          bedrock: {
                              reasoningConfig: {
                                  type: 'adaptive',
                                  maxReasoningEffort: 'high',
                              },
                          },
                      },
            );
        },
    );
});

describe('Haiku model lifecycle', () => {
    it.each(['anthropic', 'bedrock'] as const)(
        'enables adaptive reasoning for Haiku 5.5 on %s',
        (provider) => {
            const config = {
                ...baseCopilotConfig,
                providers: {
                    anthropic: {
                        apiKey: 'test',
                        modelName: 'claude-haiku-5-5',
                        customHeaders: {},
                        supportsStreaming: true,
                        supportsContextManagement: true,
                    },
                    bedrock: {
                        apiKey: 'test',
                        region: 'us-east-1',
                        modelName: 'claude-haiku-5-5',
                        customHeaders: {},
                        supportsStreaming: true,
                    },
                },
            };
            const model = getModel(config, { provider, enableReasoning: true });
            expect(model.model.modelId).toBe(
                provider === 'anthropic'
                    ? 'claude-haiku-5-5'
                    : 'us.anthropic.claude-haiku-5-5',
            );
            expect(model.callOptions.temperature).toBeUndefined();
            expect(model.providerOptions).toMatchObject(
                provider === 'anthropic'
                    ? {
                          anthropic: {
                              thinking: { type: 'adaptive' },
                              effort: 'high',
                          },
                      }
                    : {
                          bedrock: {
                              reasoningConfig: {
                                  type: 'adaptive',
                                  maxReasoningEffort: 'high',
                              },
                          },
                      },
            );
        },
    );
});

describe('Claude reasoning toggle', () => {
    const config = {
        ...baseCopilotConfig,
        providers: {
            anthropic: {
                apiKey: 'test',
                modelName: 'claude-sonnet-5-5',
                customHeaders: {},
                supportsStreaming: true,
                supportsContextManagement: true,
            },
            bedrock: {
                apiKey: 'test',
                region: 'us-east-1',
                modelName: 'claude-sonnet-5-5',
                customHeaders: {},
                supportsStreaming: true,
            },
        },
    };
    const requestSchema = z.object({
        thinking: z
            .object({ type: z.string(), budget_tokens: z.number().optional() })
            .optional(),
        output_config: z.object({ effort: z.string() }).optional(),
    });

    const captureReasoning = async (
        { provider, name }: { provider: 'anthropic' | 'bedrock'; name: string },
        enableReasoning: boolean,
    ) => {
        const { model, providerOptions } = getModel(config, {
            provider,
            modelName: name,
            enableReasoning,
        });
        const { body } = await captureModelRequest(model, providerOptions);
        const { thinking, output_config: outputConfig } = requestSchema.parse(
            provider === 'bedrock'
                ? (body.additionalModelRequestFields ?? {})
                : body,
        );
        return {
            thinking: thinking?.type ?? null,
            budget: thinking?.budget_tokens ?? null,
            effort: outputConfig?.effort ?? null,
        };
    };

    it.each(
        [...MODEL_PRESETS.anthropic, ...MODEL_PRESETS.bedrock].filter(
            (preset) =>
                preset.name.startsWith('claude-') && preset.supportsReasoning,
        ),
    )('reasons more when on than when off: $provider $name', async (preset) => {
        const off = await captureReasoning(preset, false);
        const on = await captureReasoning(preset, true);

        if (preset.reasoningStyle === 'adaptive') {
            expect(off).toEqual({
                thinking: null,
                budget: null,
                effort: 'medium',
            });
            expect(on).toEqual({
                thinking: 'adaptive',
                budget: null,
                effort: 'high',
            });
        } else {
            // These models take a thinking budget; some reject an effort.
            expect(off).toEqual({
                thinking: null,
                budget: null,
                effort: null,
            });
            expect(on).toEqual({
                thinking: 'enabled',
                budget: 2048,
                effort: null,
            });
        }
    });
});

describe('OpenRouter model options', () => {
    it('surfaces the default and allowlisted models for the picker', () => {
        const models = getAvailableModels({
            ...baseCopilotConfig,
            defaultProvider: 'openrouter',
            providers: {
                openrouter: {
                    apiKey: 'test',
                    modelName: 'qwen/qwen3.5-9b',
                    availableModels: [
                        'qwen/qwen3.5-9b',
                        'moonshotai/kimi-k3',
                        'z-ai/glm-5.3-flash',
                    ],
                    allowedProviders: [],
                    providerOrder: [],
                    sortOrder: 'latency',
                    customHeaders: {},
                    supportsStreaming: true,
                },
            },
        });

        expect(models).toMatchObject([
            {
                provider: 'openrouter',
                name: 'qwen/qwen3.5-9b',
                displayName: 'Qwen3.5 9B',
                groupLabel: 'Qwen',
                description:
                    'Compact multimodal model for affordable reasoning, coding, and visual analysis',
            },
            {
                provider: 'openrouter',
                name: 'moonshotai/kimi-k3',
                displayName: 'Kimi K3',
                groupLabel: 'Moonshot AI',
                description:
                    'Open-weight multimodal model for complex coding and long-running agents',
            },
            {
                provider: 'openrouter',
                name: 'z-ai/glm-5.3-flash',
                displayName: 'GLM 5.3 Flash',
                groupLabel: 'Z.ai',
                description:
                    'Efficient multimodal model for coding and long-context agent tasks',
            },
        ]);
    });
});

describe('Google Gemini models', () => {
    const googleCopilotConfig = {
        ...baseCopilotConfig,
        defaultProvider: 'google' as const,
        providers: {
            google: {
                apiKey: 'fake-gemini-key',
                modelName: 'gemini-3.8-flash',
                availableModels: undefined,
                supportsStreaming: true,
            },
        },
    };

    it('lists the shipped Gemini presets', () => {
        expect(
            getAvailableModels(googleCopilotConfig).map((model) => model.name),
        ).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    });

    it('resolves Gemini through the Interactions-backed model factory', () => {
        const { model, providerOptions } = getModel(googleCopilotConfig);

        expect(model.modelId).toBe('gemini-3.8-flash');
        expect(providerOptions).toEqual({
            google: { store: false, thinkingLevel: 'low' },
        });
    });

    it('uses Flash-Lite for lightweight work', () => {
        const { model } = getFastModelForAccessibleKey(
            { ...googleCopilotConfig, byoProviders: ['google'] },
            null,
        );

        expect(model.modelId).toBe('gemini-3.5-flash-lite');
    });

    it('uses the Gemini context window for compaction', () => {
        expect(getCompactionModelMetadata(googleCopilotConfig)).toEqual({
            supportsCompaction: true,
            contextWindowTokens: 400_000,
        });
    });
});

describe('custom OpenAI-compatible gateway models', () => {
    const gatewayConfig = (
        openaiOverrides: Partial<
            NonNullable<typeof baseCopilotConfig.providers.openai>
        > & { baseUrl?: string },
    ) => ({
        ...baseCopilotConfig,
        providers: {
            openai: {
                ...baseCopilotConfig.providers.openai!,
                baseUrl: 'https://litellm.example.com',
                ...openaiOverrides,
            },
        },
    });

    const customModelName = 'bedrock/eu.anthropic.claude-sonnet-4-6';

    it('surfaces a non-preset OPENAI_MODEL_NAME as a selectable pass-through model', () => {
        const models = getAvailableModels(
            gatewayConfig({ modelName: customModelName }),
        );

        expect(models[0]).toMatchObject({
            provider: 'openai',
            name: customModelName,
            modelId: customModelName,
            contextWindowTokens: null,
        });
        // presets remain available alongside the configured model
        expect(models.map((m) => m.name)).toContain('gpt-5.5');
    });

    it('resolves OPENAI_AVAILABLE_MODELS entries to presets or pass-through models', () => {
        const models = getAvailableModels(
            gatewayConfig({
                modelName: customModelName,
                availableModels: ['gpt-5.5', customModelName],
            }),
        );

        expect(models).toHaveLength(2);
        expect(models.find((m) => m.name === 'gpt-5.5')?.modelId).toBe(
            'gpt-5.5-2026-04-23',
        );
        expect(models.find((m) => m.name === customModelName)?.modelId).toBe(
            customModelName,
        );
    });

    it('keeps dropping unknown names when no custom base URL is configured', () => {
        const withoutBaseUrl = getAvailableModels(
            gatewayConfig({
                baseUrl: undefined,
                modelName: customModelName,
                availableModels: [customModelName, 'gpt-5.5'],
            }),
        );

        expect(withoutBaseUrl.map((m) => m.name)).toEqual(['gpt-5.5']);
    });

    it('sends the configured custom model name to the endpoint', () => {
        const { model } = getModel(
            gatewayConfig({ modelName: customModelName }),
        );

        expect(model.modelId).toBe(customModelName);
    });

    it('sends non-reasoning gateway models stateless without asking for encrypted reasoning', async () => {
        const { model, providerOptions } = getModel(
            gatewayConfig({ modelName: customModelName }),
        );

        const { url, body } = await captureModelRequest(model, providerOptions);
        expect(url).toBe('https://litellm.example.com/responses');
        expect(body.store).toBe(false);
        expect(body.include).toBeUndefined();
        expect(body).not.toHaveProperty('parallel_tool_calls');
    });

    it.each([
        ['Responses', false, 'https://litellm.example.com/responses'],
        [
            'Chat Completions',
            true,
            'https://litellm.example.com/chat/completions',
        ],
    ])(
        'leaves parallel_tool_calls to the gateway on %s requests with tools',
        async (_route, useChatCompletions, expectedUrl) => {
            const { model, providerOptions } = getModel(
                gatewayConfig({
                    modelName: customModelName,
                    useChatCompletions,
                }),
            );

            const { url, body } = await captureModelRequest(
                model,
                providerOptions,
                [addTool],
            );
            expect(url).toBe(expectedUrl);
            expect(body.tools).toHaveLength(1);
            expect(body).not.toHaveProperty('parallel_tool_calls');
        },
    );

    it('resolves a custom model requested by name (e.g. from an agent setting)', () => {
        const { model } = getModel(
            gatewayConfig({
                availableModels: [customModelName, 'gpt-5.5'],
            }),
            { modelName: customModelName },
        );

        expect(model.modelId).toBe(customModelName);
    });

    it('disables compaction for custom models with unknown context windows', () => {
        expect(
            getCompactionModelMetadata(
                gatewayConfig({ modelName: customModelName }),
            ),
        ).toEqual({
            supportsCompaction: false,
            contextWindowTokens: null,
        });
    });

    it('keeps compaction metadata for preset models on a custom gateway', () => {
        expect(
            getCompactionModelMetadata(gatewayConfig({ modelName: 'gpt-5.5' })),
        ).toEqual({
            supportsCompaction: true,
            contextWindowTokens: 265000,
        });
    });
});

describe('filterModelsForOrg', () => {
    const preset = (
        overrides: Pick<
            ModelPreset<ModelPresetProvider>,
            'name' | 'provider' | 'modelId'
        > & { hiddenUnlessKeyAccess?: boolean },
    ): ModelPreset<ModelPresetProvider> => ({
        displayName: overrides.name,
        description: 'test preset',
        contextWindowTokens: 200000,
        supportsReasoning: true,
        callOptions: {},
        providerOptions: undefined,
        ...overrides,
    });

    const presets = [
        preset({
            name: 'claude-opus-4-8',
            provider: 'anthropic',
            modelId: 'claude-opus-4-8',
            hiddenUnlessKeyAccess: true,
        }),
        preset({
            name: 'claude-sonnet-5',
            provider: 'anthropic',
            modelId: 'claude-sonnet-5',
        }),
        preset({
            name: 'gpt-5.5',
            provider: 'openai',
            modelId: 'gpt-5.5-2026-04-23',
        }),
        preset({
            name: 'claude-haiku-4-5',
            provider: 'bedrock',
            modelId: 'anthropic.claude-haiku-4-5-20251001-v1:0',
        }),
    ];

    it('excludes hidden presets when there is no key access', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: null,
            keyAccessibleModelIds: null,
        });
        expect(result.map((p) => p.name)).toEqual([
            'claude-sonnet-5',
            'gpt-5.5',
            'claude-haiku-4-5',
        ]);
    });

    it('includes hidden presets when the provider key can access them', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: null,
            keyAccessibleModelIds: { anthropic: ['claude-opus-4-8'] },
        });
        expect(result.map((p) => p.name)).toContain('claude-opus-4-8');
    });

    it('unlocks a hidden preset when the key lists a dated variant of it', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: null,
            keyAccessibleModelIds: {
                anthropic: ['claude-opus-4-8-20260115'],
            },
        });
        expect(result.map((p) => p.name)).toContain('claude-opus-4-8');
    });

    it('does not unlock a hidden preset on a false-prefix model id', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: null,
            keyAccessibleModelIds: { anthropic: ['claude-opus-4-80'] },
        });
        expect(result.map((p) => p.name)).not.toContain('claude-opus-4-8');
    });

    it('does not unlock hidden presets via another provider key', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: null,
            keyAccessibleModelIds: { openai: ['claude-opus-4-8'] },
        });
        expect(result.map((p) => p.name)).not.toContain('claude-opus-4-8');
    });

    it('drops disabled providers entirely', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: { openai: { enabled: false } },
            keyAccessibleModelIds: null,
        });
        expect(result.map((p) => p.name)).toEqual([
            'claude-sonnet-5',
            'claude-haiku-4-5',
        ]);
    });

    it('intersects with allowedModels when set', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: {
                anthropic: {
                    enabled: true,
                    allowedModels: ['claude-opus-4-8'],
                },
            },
            keyAccessibleModelIds: { anthropic: ['claude-opus-4-8'] },
        });
        expect(result.map((p) => p.name)).toEqual([
            'claude-opus-4-8',
            'gpt-5.5',
            'claude-haiku-4-5',
        ]);
    });

    it('treats empty allowedModels as all models of the provider', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: {
                anthropic: { enabled: true, allowedModels: [] },
            },
            keyAccessibleModelIds: null,
        });
        expect(result.map((p) => p.name)).toEqual([
            'claude-sonnet-5',
            'gpt-5.5',
            'claude-haiku-4-5',
        ]);
    });

    it('never filters bedrock presets by visibility', () => {
        const result = filterModelsForOrg(presets, {
            modelVisibility: {
                anthropic: { enabled: false },
                openai: { enabled: false },
            },
            keyAccessibleModelIds: null,
        });
        expect(result.map((p) => p.name)).toEqual(['claude-haiku-4-5']);
    });

    // Guards the core promise against the real preset table, not fixtures
    it('hides claude-opus-4-8 by default but surfaces it when the anthropic key unlocks it', () => {
        const realPresets = MODEL_PRESETS.anthropic;
        expect(realPresets.some((p) => p.name === 'claude-opus-4-8')).toBe(
            true,
        );

        const noKey = filterModelsForOrg(realPresets, {
            modelVisibility: null,
            keyAccessibleModelIds: null,
        });
        expect(noKey.map((p) => p.name)).not.toContain('claude-opus-4-8');

        const withKey = filterModelsForOrg(realPresets, {
            modelVisibility: null,
            keyAccessibleModelIds: { anthropic: ['claude-opus-4-8'] },
        });
        expect(withKey.map((p) => p.name)).toContain('claude-opus-4-8');
    });
});

describe('applyStreamingCapability', () => {
    const usage = {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
        totalTokens: 15,
    };

    const createNonStreamingMockModel = () => {
        let generateCallCount = 0;
        return new MockLanguageModelV3({
            modelId: 'mock-gateway-model',
            doStream: async () => {
                throw new Error(
                    'doStream called — gateway stream endpoint hit!',
                );
            },
            doGenerate: async () => {
                generateCallCount += 1;
                return generateCallCount === 1
                    ? {
                          content: [
                              {
                                  type: 'tool-call' as const,
                                  toolCallId: 'tc1',
                                  toolName: 'getWeather',
                                  input: JSON.stringify({ city: 'Tallinn' }),
                              },
                          ],
                          finishReason: {
                              unified: 'tool-calls' as const,
                              raw: undefined,
                          },
                          usage,
                          warnings: [],
                      }
                    : {
                          content: [
                              {
                                  type: 'text' as const,
                                  text: 'The weather in Tallinn is sunny.',
                              },
                          ],
                          finishReason: {
                              unified: 'stop' as const,
                              raw: undefined,
                          },
                          usage,
                          warnings: [],
                      };
            },
        });
    };

    const toModelProperties = (model: MockLanguageModelV3) => ({
        model,
        callOptions: {},
        providerOptions: undefined,
    });

    it('returns the model unwrapped when streaming is supported', () => {
        const mockModel = createNonStreamingMockModel();
        const modelProperties = toModelProperties(mockModel);

        expect(applyStreamingCapability(modelProperties, true)).toBe(
            modelProperties,
        );
    });

    it('serves streamText through doGenerate only, preserving multi-step tool calls', async () => {
        const mockModel = createNonStreamingMockModel();
        const { model } = applyStreamingCapability(
            toModelProperties(mockModel),
            false,
        );

        const getWeather = tool({
            description: 'Get weather',
            inputSchema: z.object({ city: z.string() }),
            execute: async ({ city }) => ({ city, forecast: 'sunny' }),
        });

        const result = streamText({
            model,
            tools: { getWeather },
            stopWhen: isStepCount(5),
            prompt: 'Weather in Tallinn?',
        });

        let lastUiMessage;
        // eslint-disable-next-line no-restricted-syntax
        for await (const uiMessage of readUIMessageStream({
            stream: result.toUIMessageStream(),
        })) {
            lastUiMessage = uiMessage;
        }

        expect(mockModel.doStreamCalls).toHaveLength(0);
        expect(mockModel.doGenerateCalls).toHaveLength(2);
        expect(await result.text).toBe('The weather in Tallinn is sunny.');
        expect(lastUiMessage?.parts.map((part) => part.type)).toEqual([
            'step-start',
            'tool-getWeather',
            'step-start',
            'text',
        ]);
    });
});

describe('pickAmbientAnthropicPreset', () => {
    it('falls back to an accessible model when the key lacks the fast one', () => {
        const preset = pickAmbientAnthropicPreset(['claude-opus-4-8']);
        expect(preset?.modelId).toBe('claude-opus-4-8');
    });

    it('returns null when the key can access no shipped preset', () => {
        const preset = pickAmbientAnthropicPreset(['some-unknown-model']);
        expect(preset).toBeNull();
    });
});

describe('getFastModelForAccessibleKey', () => {
    const anthropicByoConfig = {
        ...baseCopilotConfig,
        defaultProvider: 'anthropic' as const,
        byoProviders: ['anthropic' as const],
        providers: {
            ...baseCopilotConfig.providers,
            anthropic: {
                apiKey: 'sk-ant-x',
                modelName: 'claude-sonnet-5',
                supportsStreaming: false,
                supportsContextManagement: true,
                customHeaders: {},
            },
        },
    };

    it('falls back to an accessible model (opus 4.8) when the key lacks the fast one', () => {
        const { model } = getFastModelForAccessibleKey(anthropicByoConfig, [
            'claude-opus-4-8',
        ]);
        expect(model.modelId).toBe('claude-opus-4-8');
    });

    it('preserves the managed-instance Anthropic fast path', () => {
        const { model } = getFastModelForAccessibleKey(
            {
                ...anthropicByoConfig,
                defaultProvider: 'openai',
                byoProviders: [],
            },
            ['claude-haiku-4-5-20251001'],
        );

        expect(model.provider).toContain('anthropic');
    });

    it('never uses the instance Anthropic key for a Google-only BYO org', () => {
        const { model } = getFastModelForAccessibleKey(
            {
                ...anthropicByoConfig,
                defaultProvider: 'google',
                byoProviders: ['google'],
                providers: {
                    ...anthropicByoConfig.providers,
                    google: {
                        apiKey: 'fake-gemini-key',
                        modelName: 'gemini-3.8-flash',
                        supportsStreaming: true,
                    },
                },
            },
            ['claude-haiku-4-5-20251001'],
        );

        expect(model.modelId).toBe('gemini-3.5-flash-lite');
        expect(model.provider).toContain('google');
    });
});

describe('organization Bedrock routing', () => {
    const configForRegion = (region: string, allowedModels: string[]) =>
        overlayOrgProviderApiKeys(baseCopilotConfig, {
            bedrock: { apiKey: 'org-bedrock-key', region, allowedModels },
        });

    it('routes Japanese regions to jp inference profiles', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(getModel(config).model.modelId).toBe(
            'jp.anthropic.claude-sonnet-4-5-20250929-v1:0',
        );
    });

    it('routes Osaka to jp as well, never the wider apac profile', () => {
        const config = configForRegion('ap-northeast-3', ['claude-sonnet-4-5']);
        expect(getModel(config).model.modelId).toContain('jp.');
    });

    it('routes US regions to us inference profiles', () => {
        const config = configForRegion('us-east-1', ['claude-sonnet-4-5']);
        expect(getModel(config).model.modelId).toBe(
            'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
        );
    });

    it('keeps background tasks on the org region', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(
            getFastModelForAccessibleKey(config, null).model.modelId,
        ).toContain('jp.');
    });

    it('makes bedrock the default provider and the only BYO provider', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(config.defaultProvider).toBe('bedrock');
        expect(config.byoProviders).toEqual(['bedrock']);
    });

    it('fails closed for an agent pinned to another provider', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(config.providers.anthropic).toBeUndefined();
        expect(config.providers.openai).toBeUndefined();
        expect(() => getModel(config, { provider: 'anthropic' })).toThrow(
            'anthropic provider configuration is required',
        );
    });

    it('wins over an existing org key from another provider', () => {
        const config = overlayOrgProviderApiKeys(baseCopilotConfig, {
            anthropic: 'sk-ant-org',
            bedrock: {
                apiKey: 'org-bedrock-key',
                region: 'ap-northeast-1',
                allowedModels: ['claude-sonnet-4-5'],
            },
        });
        expect(config.defaultProvider).toBe('bedrock');
        expect(config.byoProviders).toEqual(['bedrock']);
        expect(config.providers.anthropic).toBeUndefined();
        expect(getModel(config).model.modelId).toContain('jp.');
    });

    it('falls back to an allowed model when a pinned model is not allowed', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(
            getModel(config, {
                modelName: 'claude-haiku-4-5',
                trustPinnedModelName: true,
            }).model.modelId,
        ).toBe('jp.anthropic.claude-sonnet-4-5-20250929-v1:0');
    });

    it('offers only the allowed models to the picker', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(
            getAvailableModels(config)
                .filter((preset) => preset.provider === 'bedrock')
                .map((preset) => preset.name),
        ).toEqual(['claude-sonnet-4-5']);
    });

    // A project pinned to a Bedrock credential resolves a Bedrock-only config
    // while the org default model may still point at the instance provider.
    it('repoints an inherited model at the scoped default when its provider is not served', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(
            reconcileInheritedModelConfig(config, {
                modelProvider: 'openai',
                modelName: 'gpt-sol',
            }),
        ).toEqual({
            modelProvider: 'bedrock',
            modelName: 'claude-sonnet-4-5',
        });
    });

    it('keeps an inherited model whose provider the scoped config serves', () => {
        const config = configForRegion('ap-northeast-1', ['claude-sonnet-4-5']);
        expect(
            reconcileInheritedModelConfig(config, {
                modelProvider: 'bedrock',
                modelName: 'claude-sonnet-4-5',
                reasoning: true,
            }),
        ).toEqual({
            modelProvider: 'bedrock',
            modelName: 'claude-sonnet-4-5',
            reasoning: true,
        });
    });
});

describe('deprecated model superseding', () => {
    const anthropicConfig = {
        ...baseCopilotConfig,
        providers: {
            anthropic: {
                apiKey: 'test',
                modelName: 'claude-sonnet-5-5',
                customHeaders: {},
                supportsStreaming: true,
                supportsContextManagement: true,
            },
        },
    };
    const restrictedToSonnet5: OrgModelOverrides = {
        modelVisibility: {
            anthropic: {
                enabled: true,
                allowedModels: ['claude-sonnet-5', 'claude-haiku-4-5'],
            },
        },
        keyAccessibleModelIds: null,
    };
    const pinnedSonnet5 = {
        modelName: 'claude-sonnet-5',
        modelProvider: 'anthropic',
    };

    it('names the current replacement on a deprecated model option', () => {
        const options = instanceOptions(anthropicConfig);
        expect(options).toContainEqual(
            expect.objectContaining({
                name: 'claude-sonnet-5',
                deprecated: true,
                supersededBy: 'claude-sonnet-5-5',
            }),
        );
        expect(options).toContainEqual(
            expect.objectContaining({
                name: 'claude-sonnet-5-5',
                deprecated: false,
                supersededBy: null,
            }),
        );
    });

    it('follows the replacement chain past retired intermediates', () => {
        const options = instanceOptions(anthropicConfig);
        expect(options).toContainEqual(
            expect.objectContaining({
                name: 'claude-sonnet-4',
                supersededBy: 'claude-sonnet-5-5',
            }),
        );
        expect(options).toContainEqual(
            expect.objectContaining({
                name: 'claude-opus-4-6',
                supersededBy: 'claude-opus-5-5',
            }),
        );
    });

    it('offers no replacement when the chain ends on a model this instance does not ship', () => {
        const restricted = {
            ...anthropicConfig,
            providers: {
                anthropic: {
                    ...anthropicConfig.providers.anthropic,
                    availableModels: ['claude-sonnet-5', 'claude-haiku-4-5'],
                },
            },
        };
        expect(instanceOptions(restricted)).toContainEqual(
            expect.objectContaining({
                name: 'claude-sonnet-5',
                deprecated: true,
                supersededBy: null,
            }),
        );
    });

    it('runs a prompt pinned to a deprecated model on its replacement, keeping the reasoning choice', () => {
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(anthropicConfig, noOrgOverrides),
                {
                    ...pinnedSonnet5,
                    reasoning: true,
                },
            ),
        ).toEqual({
            modelName: 'claude-sonnet-5-5',
            modelProvider: 'anthropic',
            reasoning: true,
        });
    });

    it('keeps a prompt on a current model or an unknown one untouched', () => {
        const current = {
            modelName: 'claude-sonnet-5-5',
            modelProvider: 'anthropic',
            reasoning: false,
        };
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(anthropicConfig, noOrgOverrides),
                current,
            ),
        ).toBe(current);
        const unknown = {
            modelName: 'not-a-preset',
            modelProvider: 'anthropic',
        };
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(anthropicConfig, noOrgOverrides),
                unknown,
            ),
        ).toBe(unknown);
    });

    it('keeps a deprecated model when the instance ships no replacement for it', () => {
        const restricted = {
            ...anthropicConfig,
            providers: {
                anthropic: {
                    ...anthropicConfig.providers.anthropic,
                    availableModels: ['claude-sonnet-5'],
                },
            },
        };
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(restricted, noOrgOverrides),
                pinnedSonnet5,
            ),
        ).toBe(pinnedSonnet5);
    });

    it('keeps a prompt on the pinned model when the org has not allowed the replacement', () => {
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(anthropicConfig, restrictedToSonnet5),
                pinnedSonnet5,
            ),
        ).toBe(pinnedSonnet5);
    });

    it('does not offer a replacement the org has not allowed', () => {
        const options = orgOptions(anthropicConfig, restrictedToSonnet5);
        expect(options).toContainEqual(
            expect.objectContaining({
                name: 'claude-sonnet-5',
                deprecated: true,
                supersededBy: null,
            }),
        );
        expect(options.map((option) => option.name)).not.toContain(
            'claude-sonnet-5-5',
        );
    });

    it('neither swaps nor offers a replacement when the org disabled the provider', () => {
        const anthropicDisabled: OrgModelOverrides = {
            modelVisibility: { anthropic: { enabled: false } },
            keyAccessibleModelIds: null,
        };
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(anthropicConfig, anthropicDisabled),
                pinnedSonnet5,
            ),
        ).toBe(pinnedSonnet5);
        expect(orgOptions(anthropicConfig, anthropicDisabled)).toEqual([]);
    });

    it('still reaches the replacement when only an intermediate is hidden from the org', () => {
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(anthropicConfig, noOrgOverrides),
                {
                    modelName: 'claude-opus-4-7',
                    modelProvider: 'anthropic',
                },
            ),
        ).toEqual({
            modelName: 'claude-opus-5-5',
            modelProvider: 'anthropic',
        });
    });

    it('still reaches the replacement when the instance ships only the two ends of the chain', () => {
        const endsOnly = {
            ...anthropicConfig,
            providers: {
                anthropic: {
                    ...anthropicConfig.providers.anthropic,
                    availableModels: ['claude-opus-4-7', 'claude-opus-5-5'],
                },
            },
        };
        expect(instanceOptions(endsOnly)).toContainEqual(
            expect.objectContaining({
                name: 'claude-opus-4-7',
                deprecated: true,
                supersededBy: 'claude-opus-5-5',
            }),
        );
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(endsOnly, noOrgOverrides),
                {
                    modelName: 'claude-opus-4-7',
                    modelProvider: 'anthropic',
                },
            ),
        ).toEqual({
            modelName: 'claude-opus-5-5',
            modelProvider: 'anthropic',
        });
    });

    it('resolves a Bedrock pin by preset name to the Bedrock replacement', () => {
        const bedrockConfig = {
            ...baseCopilotConfig,
            providers: {
                bedrock: {
                    apiKey: 'test',
                    region: 'us-east-1',
                    modelName: 'claude-sonnet-5-5',
                    customHeaders: {},
                    supportsStreaming: true,
                },
            },
        };
        expect(
            resolveModelConfigForPrompt(
                orgCatalogue(bedrockConfig, noOrgOverrides),
                {
                    modelName: 'claude-sonnet-4-5',
                    modelProvider: 'bedrock',
                },
            ),
        ).toEqual({
            modelName: 'claude-sonnet-5-5',
            modelProvider: 'bedrock',
        });
    });
});
