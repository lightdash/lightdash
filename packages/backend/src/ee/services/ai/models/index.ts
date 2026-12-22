import {
    assertUnreachable,
    isBedrockModelServedIn,
    isByoAiProvider,
    ParameterError,
    type AiAgentModelConfig,
    type AiModelOption,
    type AiOrgModelVisibility,
    type ByoAiProvider,
} from '@lightdash/common';
import { simulateStreamingMiddleware, wrapLanguageModel } from 'ai';
import type { AiKeyManagement } from '../../../../analytics/aiUsage';
import {
    DEFAULT_ANTHROPIC_FAST_MODEL_NAME,
    DEFAULT_GOOGLE_FAST_MODEL_NAME,
    DEFAULT_OPENAI_FAST_MODEL_NAME,
} from '../../../../config/aiConfigSchema';
import { LightdashConfig } from '../../../../config/parseConfig';
import Logger from '../../../../logging/logger';
import { getAnthropicModel } from './anthropic-claude';
import { getAzureGpt41Model } from './azure-openai-gpt-4.1';
import { getBedrockModel, getBedrockModelPrefix } from './bedrock';
import { getGoogleGeminiModel } from './google-gemini';
import { getGoogleVertexModel } from './google-vertex';
import { getOpenaiGptmodel } from './openai-gpt';
import { getOpenRouterModel } from './openrouter';
import {
    customGatewayPreset,
    keyGrantsModel,
    matchesPreset,
    MODEL_PRESETS,
    ModelPreset,
    ModelPresetProvider,
    ModelTier,
    openRouterPreset,
    ReasoningEffort,
    SelectableModelProvider,
    vertexPreset,
} from './presets';
import { withModelErrorRedaction } from './redactModelError';
import { AiModel, AiProvider } from './types';

export { MODEL_PRESETS };

/**
 * Copilot config as consumed by the model builders. `byoProviders` is stamped
 * by the resolver (OrgAiCopilotConfigResolver) listing the providers whose
 * apiKey came from the org's own key entered in the UI; absent/empty when the
 * org falls through to the instance config. Whether an instance key is
 * Lightdash's is declared by Lightdash infrastructure via
 * `lightdashManagedProviders` (AI_COPILOT_LIGHTDASH_MANAGED_PROVIDERS); any
 * key not declared there is the customer's.
 */
export type CopilotConfigForModel = LightdashConfig['ai']['copilot'] & {
    byoProviders?: ByoAiProvider[];
};

/**
 * Who pays for the key that serves a call. A key the org entered in the UI is
 * always the customer's. An instance key is Lightdash's only when Lightdash
 * infrastructure has declared the provider in `lightdashManagedProviders`;
 * otherwise (self-hosted installs, dedicated instances running on a
 * customer's key) it is the customer's. The default therefore errs towards
 * self-managed: a missing declaration under-reports Lightdash's spend, which
 * the console reconciliation catches, rather than silently billing customers'
 * usage to Lightdash.
 */
export const resolveKeyManagement = (
    config: CopilotConfigForModel,
    provider: AiProvider,
): AiKeyManagement =>
    !(
        isByoAiProvider(provider) &&
        (config.byoProviders ?? []).includes(provider)
    ) && (config.lightdashManagedProviders ?? []).includes(provider)
        ? 'lightdash-managed'
        : 'self-managed';

const withKeyManagement = <P extends AiProvider>(
    modelProperties: AiModel<P>,
    keyManagement: AiKeyManagement,
): AiModel<P> & { keyManagement: AiKeyManagement } => ({
    ...modelProperties,
    model: withModelErrorRedaction(modelProperties.model),
    keyManagement,
});

// Fast models for lightweight tasks (text generation, summaries, etc.)
// These are cheaper and faster than default models
export const FAST_MODELS = {
    openai: DEFAULT_OPENAI_FAST_MODEL_NAME,
    anthropic: DEFAULT_ANTHROPIC_FAST_MODEL_NAME,
    google: DEFAULT_GOOGLE_FAST_MODEL_NAME,
    bedrock: 'claude-haiku-4-5',
} satisfies Record<ModelPresetProvider, string | undefined>;

// Picks the model an ambient/fast task should use on a BYO Anthropic key:
// the fast model when the key can serve it, otherwise the first shipped preset
// the key can access (e.g. an org whose key only unlocks claude-opus-4-8).
// A null accessible list means the models probe failed — fall back to the fast
// model optimistically and let the request itself surface any access error.
// Returns null only when the key can access no shipped Anthropic preset.
export const pickAmbientAnthropicPreset = (
    accessibleModelIds: string[] | null,
): ModelPreset<'anthropic'> | null => {
    const fast =
        MODEL_PRESETS.anthropic.find((preset) =>
            matchesPreset(preset, FAST_MODELS.anthropic),
        ) ?? null;
    if (accessibleModelIds === null) return fast;
    if (fast && keyGrantsModel(accessibleModelIds, fast.modelId)) return fast;
    return (
        MODEL_PRESETS.anthropic.find((preset) =>
            keyGrantsModel(accessibleModelIds, preset.modelId),
        ) ?? null
    );
};

// Returns null when the configured default provider isn't set up (e.g. the
// default `openai` provider with no OPENAI_API_KEY). Callers use this only to
// flag which preset is the default, so a missing provider should degrade to
// "no default" rather than throw — otherwise endpoints that list models (and
// the whole Settings page that depends on them) break for that config.
export const getDefaultModel = (
    config: LightdashConfig['ai']['copilot'],
): {
    name: string;
    provider: typeof config.defaultProvider;
} | null => {
    switch (config.defaultProvider) {
        case 'azure': {
            const azureConfig = config.providers.azure;
            if (!azureConfig) {
                Logger.warn(
                    'getDefaultModel: default AI provider is not configured',
                    { defaultProvider: 'azure' },
                );
                return null;
            }

            return {
                name: azureConfig.deploymentName,
                provider: 'azure',
            };
        }
        default: {
            const defaultProvider = config.providers[config.defaultProvider];
            if (!defaultProvider) {
                Logger.warn(
                    'getDefaultModel: default AI provider is not configured',
                    { defaultProvider: config.defaultProvider },
                );
                return null;
            }
            return {
                name: defaultProvider.modelName,
                provider: config.defaultProvider,
            };
        }
    }
};

const isServedByBedrockConfig = (
    config: NonNullable<
        LightdashConfig['ai']['copilot']['providers']['bedrock']
    >,
    preset: ModelPreset<SelectableModelProvider>,
): boolean =>
    isBedrockModelServedIn(
        preset.modelId,
        getBedrockModelPrefix(config.region, config.inferenceProfilePrefix),
    );

export const getAvailableModels = (
    config: LightdashConfig['ai']['copilot'],
): ModelPreset<SelectableModelProvider>[] => {
    const { defaultProvider, providers } = config;

    if (defaultProvider === 'azure') {
        return [];
    }

    const configuredProviders = [
        'openai',
        'anthropic',
        'google',
        'openrouter',
        'bedrock',
        'vertex',
    ] as const;
    return configuredProviders.flatMap<ModelPreset<SelectableModelProvider>>(
        (provider) => {
            if (provider === 'vertex') {
                if (!providers.vertex) return [];
                const { modelName, fastModelName } = providers.vertex;
                return [
                    ...new Set([modelName, fastModelName ?? modelName]),
                ].map(vertexPreset);
            }

            const providerConfig = providers[provider];
            if (!providerConfig) return [];

            if (provider === 'openrouter') {
                return [
                    ...new Set([
                        providerConfig.modelName,
                        ...(providerConfig.availableModels ?? []),
                    ]),
                ].map(openRouterPreset);
            }

            const { availableModels, modelName } = providerConfig;

            const { bedrock } = providers;
            const providerPresets =
                provider === 'bedrock' && bedrock
                    ? MODEL_PRESETS.bedrock.filter((preset) =>
                          isServedByBedrockConfig(bedrock, preset),
                      )
                    : MODEL_PRESETS[provider];

            const allowCustomModels =
                provider === 'openai' && !!providers.openai?.baseUrl;

            // Filter by availableModels if specified, otherwise include all
            if (availableModels && availableModels.length > 0) {
                const matchedPresets = providerPresets.filter((preset) =>
                    availableModels.some((model) =>
                        matchesPreset(preset, model),
                    ),
                );
                const customPresets = allowCustomModels
                    ? availableModels
                          .filter(
                              (model) =>
                                  !providerPresets.some((preset) =>
                                      matchesPreset(preset, model),
                                  ),
                          )
                          .map(customGatewayPreset)
                    : [];
                return [...matchedPresets, ...customPresets];
            }

            // Surface the configured default model first so preset fallbacks
            // resolve to it rather than to an arbitrary preset the gateway may
            // not serve
            if (
                allowCustomModels &&
                !providerPresets.some((preset) =>
                    matchesPreset(preset, modelName),
                )
            ) {
                return [customGatewayPreset(modelName), ...providerPresets];
            }

            return providerPresets;
        },
    );
};

export const findPreset = (
    presets: ModelPreset<SelectableModelProvider>[],
    provider: string,
    modelName: string,
): ModelPreset<SelectableModelProvider> | undefined =>
    presets.find(
        (preset) =>
            preset.provider === provider && matchesPreset(preset, modelName),
    );

export type OrgModelOverrides = {
    modelVisibility: AiOrgModelVisibility | null;
    // Model ids each org BYO key can access; missing/null = unknown → fail closed
    keyAccessibleModelIds: Partial<
        Record<ByoAiProvider, string[] | null>
    > | null;
};

/**
 * Org-level filter for model LISTINGS only — never applied in getModelPreset
 * resolution, so agents already configured with a hidden or disallowed model
 * keep working (grandfathered); they just can't be selected again.
 */
export const filterModelsForOrg = (
    presets: ModelPreset<SelectableModelProvider>[],
    overrides: OrgModelOverrides,
): ModelPreset<SelectableModelProvider>[] =>
    presets.filter((preset) => {
        // Only BYO-able providers can unlock hidden models or be restricted
        const byoProvider = isByoAiProvider(preset.provider)
            ? preset.provider
            : null;
        if (preset.hiddenUnlessKeyAccess) {
            const accessibleIds = byoProvider
                ? overrides.keyAccessibleModelIds?.[byoProvider]
                : null;
            if (
                !accessibleIds ||
                !keyGrantsModel(accessibleIds, preset.modelId)
            )
                return false;
        }
        if (!byoProvider) return true;
        const visibility = overrides.modelVisibility?.[byoProvider];
        if (!visibility) return true;
        if (!visibility.enabled) return false;
        if (visibility.allowedModels && visibility.allowedModels.length > 0) {
            return visibility.allowedModels.some((model) =>
                matchesPreset(preset, model),
            );
        }
        return true;
    });

// The presets this instance ships, and the subset an org may pick from
export type ModelCatalogue = {
    instancePresets: ModelPreset<SelectableModelProvider>[];
    offeredPresets: ModelPreset<SelectableModelProvider>[];
};

export const getOrgModelCatalogue = (
    instancePresets: ModelPreset<SelectableModelProvider>[],
    overrides: OrgModelOverrides,
): ModelCatalogue => ({
    instancePresets,
    offeredPresets: filterModelsForOrg(instancePresets, overrides),
});

const shippedPresets = (
    provider: SelectableModelProvider,
): ModelPreset<SelectableModelProvider>[] =>
    provider === 'openrouter' || provider === 'vertex'
        ? []
        : MODEL_PRESETS[provider];

// Walks every preset the code ships, not the env-filtered list, so an
// instance `availableModels` list that omits an intermediate still reaches
// the end of the chain; only that end must be offered to the org.
export const resolveSupersedingPreset = (
    preset: ModelPreset<SelectableModelProvider>,
    { offeredPresets }: ModelCatalogue,
): ModelPreset<SelectableModelProvider> | null => {
    let current = preset;
    while (current.deprecated && current.supersededBy) {
        const next = findPreset(
            shippedPresets(current.provider),
            current.provider,
            current.supersededBy,
        );
        if (!next) return null;
        current = next;
    }
    if (current === preset || current.deprecated) return null;
    return findPreset(offeredPresets, current.provider, current.name) ?? null;
};

export const presetToModelOption = (
    preset: ModelPreset<SelectableModelProvider>,
    defaultModel: { name: string; provider: string } | null,
    catalogue: ModelCatalogue,
): AiModelOption => ({
    name: preset.name,
    modelId: preset.modelId,
    displayName: preset.displayName,
    description: preset.description,
    provider: preset.provider,
    ...(preset.groupLabel ? { groupLabel: preset.groupLabel } : {}),
    default:
        defaultModel !== null &&
        preset.provider === defaultModel.provider &&
        matchesPreset(preset, defaultModel.name),
    supportsReasoning: preset.supportsReasoning,
    deprecated: preset.deprecated ?? false,
    supersededBy: resolveSupersedingPreset(preset, catalogue)?.name ?? null,
});

export const getOrgModelOptions = (
    catalogue: ModelCatalogue,
    defaultModel: { name: string; provider: string } | null,
): AiModelOption[] =>
    catalogue.offeredPresets.map((preset) =>
        presetToModelOption(preset, defaultModel, catalogue),
    );

/**
 * An inherited organization-default model can name a provider the scoped
 * config does not serve — a project pinned to a Bedrock credential while the
 * organization default model points at the instance provider. An explicit
 * agent or thread pick must fail closed in `getModelPreset`, but an inherited
 * default was never a deliberate choice for this scope, so it falls back to
 * the scoped config's own default model and the prompt runs inside the
 * pinned provider.
 */
export const reconcileInheritedModelConfig = (
    config: LightdashConfig['ai']['copilot'],
    modelConfig: AiAgentModelConfig,
): AiAgentModelConfig => {
    if (
        config.providers[
            modelConfig.modelProvider as keyof typeof config.providers
        ]
    ) {
        return modelConfig;
    }
    const fallback = getDefaultModel(config);
    if (!fallback) return modelConfig;
    Logger.info(
        `Inherited default model provider "${modelConfig.modelProvider}" is not served by the resolved config, running the prompt on "${fallback.provider}/${fallback.name}"`,
    );
    return {
        ...modelConfig,
        modelProvider: fallback.provider,
        modelName: fallback.name,
    };
};

/** A provider's latest preset of a tier, among those the org is offered; null when it has none. */
export const findPreferredPreset = (
    catalogue: ModelCatalogue,
    provider: string,
    tier: ModelTier,
): ModelPreset<SelectableModelProvider> | null =>
    catalogue.offeredPresets.find(
        (preset) =>
            preset.provider === provider &&
            preset.tier === tier &&
            !preset.deprecated,
    ) ?? null;

// The returned config is what gets recorded on the prompt, so the swap must
// happen before the prompt is stored.
export const resolveModelConfigForPrompt = (
    catalogue: ModelCatalogue,
    modelConfig: AiAgentModelConfig,
): AiAgentModelConfig => {
    const pinned = findPreset(
        catalogue.instancePresets,
        modelConfig.modelProvider,
        modelConfig.modelName,
    );
    const replacement = pinned
        ? resolveSupersedingPreset(pinned, catalogue)
        : null;
    if (!pinned || !replacement) return modelConfig;
    Logger.info(
        `Model preset "${pinned.name}" is deprecated, running the prompt on "${replacement.name}"`,
    );
    return { ...modelConfig, modelName: replacement.name };
};

export const getModelPreset = <T extends ModelPresetProvider>(
    provider: T,
    config: LightdashConfig['ai']['copilot'],
    modelName?: string,
): {
    config: NonNullable<LightdashConfig['ai']['copilot']['providers'][T]>;
    preset: ModelPreset<T>;
} => {
    const providerConfig = config.providers[provider];
    if (!providerConfig) {
        throw new ParameterError(
            `${provider} provider configuration is required`,
        );
    }

    const modelNameToFind = modelName ?? providerConfig.modelName;
    const availableModels = getAvailableModels(config);
    let preset = findPreset(availableModels, provider, modelNameToFind);

    // Fallback to first available model for provider if requested model not found
    // This handles deprecated models in env vars or stored in conversations
    if (!preset) {
        const fallbackPreset = availableModels.find(
            (p) => p.provider === provider,
        );
        if (!fallbackPreset) {
            throw new ParameterError(
                `No model presets available for provider: ${provider}`,
            );
        }
        Logger.warn(
            `Model preset not found for "${modelNameToFind}", falling back to "${fallbackPreset.name}"`,
        );
        preset = fallbackPreset;
    }

    return {
        config: providerConfig,
        preset: preset as ModelPreset<T>,
    };
};

/**
 * Some LLM gateways don't support streaming (SSE) completions. When a provider
 * is marked `supportsStreaming: false`, wrap its model with the AI SDK's
 * simulateStreamingMiddleware: `streamText` then issues a single non-streaming
 * `doGenerate` request per step and replays the result as a simulated stream,
 * so call sites (and the browser-facing SSE endpoint) are unaffected.
 */
export const applyStreamingCapability = <P extends AiProvider>(
    modelProperties: AiModel<P>,
    supportsStreaming: boolean,
): AiModel<P> => {
    if (supportsStreaming) {
        return modelProperties;
    }
    const { model } = modelProperties;
    Logger.debug(
        `Provider does not support streaming: serving "${model.modelId}" calls as non-streaming requests via simulated streaming`,
    );
    return {
        ...modelProperties,
        model: wrapLanguageModel({
            model,
            middleware: simulateStreamingMiddleware(),
        }),
    };
};

export const getModel = (
    config: CopilotConfigForModel,
    options?: {
        enableReasoning?: boolean;
        /** Anthropic and Bedrock only; other providers keep their preset effort. */
        reasoningEffort?: ReasoningEffort;
        modelName?: string;
        provider?: typeof config.defaultProvider;
        /** Only server-generated immutable snapshots may pin non-preset names. */
        trustPinnedModelName?: boolean;
        /**
         * Use a fast, cost-effective model for lightweight tasks
         * (text generation, summaries, simple structured output)
         */
        useFastModel?: boolean;
        /** For latency-bound calls; Anthropic and OpenAI presets only. */
        minimalReasoning?: boolean;
    },
) => {
    const provider = options?.provider ?? config.defaultProvider;
    const keyManagement = resolveKeyManagement(config, provider);

    // Resolve model name: explicit > fast > default
    const resolveModelName = (
        providerKey: ModelPresetProvider,
    ): string | undefined =>
        options?.modelName ??
        (options?.useFastModel ? FAST_MODELS[providerKey] : undefined);

    switch (provider) {
        case 'openai': {
            const { config: openaiConfig, preset } = getModelPreset(
                'openai',
                config,
                resolveModelName('openai'),
            );
            return withKeyManagement(
                applyStreamingCapability(
                    getOpenaiGptmodel(openaiConfig, preset, {
                        enableReasoning: options?.enableReasoning,
                        minimalReasoning: options?.minimalReasoning,
                    }),
                    openaiConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        case 'azure': {
            const azureConfig = config.providers.azure;
            if (!azureConfig) {
                throw new ParameterError('Azure configuration is required');
            }
            // Azure doesn't use presets - uses deployment name directly
            return withKeyManagement(
                applyStreamingCapability(
                    getAzureGpt41Model({
                        ...azureConfig,
                        deploymentName: options?.trustPinnedModelName
                            ? (options.modelName ?? azureConfig.deploymentName)
                            : azureConfig.deploymentName,
                    }),
                    azureConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        case 'anthropic': {
            const { config: anthropicConfig, preset } = getModelPreset(
                'anthropic',
                config,
                resolveModelName('anthropic'),
            );
            return withKeyManagement(
                applyStreamingCapability(
                    getAnthropicModel(anthropicConfig, preset, {
                        enableReasoning: options?.enableReasoning,
                        reasoningEffort: options?.reasoningEffort,
                        minimalReasoning: options?.minimalReasoning,
                    }),
                    anthropicConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        case 'google': {
            const { config: googleConfig, preset } = getModelPreset(
                'google',
                config,
                resolveModelName('google'),
            );
            return withKeyManagement(
                applyStreamingCapability(
                    getGoogleGeminiModel(googleConfig, preset, {
                        enableReasoning: options?.enableReasoning,
                    }),
                    googleConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        case 'vertex': {
            const vertexConfig = config.providers.vertex;
            if (!vertexConfig) {
                throw new ParameterError('Vertex configuration is required');
            }
            const configuredModelName = options?.useFastModel
                ? (vertexConfig.fastModelName ?? vertexConfig.modelName)
                : vertexConfig.modelName;
            const requestedModelName = options?.modelName;
            const canUseRequestedModel =
                requestedModelName !== undefined &&
                (options?.trustPinnedModelName === true ||
                    (!options?.useFastModel &&
                        (requestedModelName === vertexConfig.modelName ||
                            requestedModelName ===
                                vertexConfig.fastModelName)));
            return withKeyManagement(
                applyStreamingCapability(
                    getGoogleVertexModel({
                        ...vertexConfig,
                        modelName: canUseRequestedModel
                            ? requestedModelName
                            : configuredModelName,
                    }),
                    vertexConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        case 'openrouter': {
            const openrouterConfig = config.providers.openrouter;
            if (!openrouterConfig) {
                throw new ParameterError(
                    'OpenRouter configuration is required',
                );
            }
            const requestedModelName = options?.modelName;
            const configuredModelNames = new Set([
                openrouterConfig.modelName,
                ...(openrouterConfig.availableModels ?? []),
            ]);
            const canUseRequestedModel =
                requestedModelName !== undefined &&
                (options?.trustPinnedModelName === true ||
                    configuredModelNames.has(requestedModelName));

            return withKeyManagement(
                applyStreamingCapability(
                    getOpenRouterModel({
                        ...openrouterConfig,
                        modelName: canUseRequestedModel
                            ? requestedModelName
                            : openrouterConfig.modelName,
                    }),
                    openrouterConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        case 'bedrock': {
            const requestedBedrockModel = resolveModelName('bedrock');
            const bedrockModelName = requestedBedrockModel
                ? (MODEL_PRESETS.bedrock.find(
                      (preset) =>
                          requestedBedrockModel === preset.name ||
                          requestedBedrockModel === preset.modelId ||
                          requestedBedrockModel.endsWith(`.${preset.modelId}`),
                  )?.modelId ?? requestedBedrockModel)
                : undefined;
            // Fail rather than fall back to a different model or widen where
            // the request may be processed.
            const bedrockProvider = config.providers.bedrock;
            const selectedPreset = MODEL_PRESETS.bedrock.find((preset) =>
                matchesPreset(
                    preset,
                    bedrockModelName ?? bedrockProvider?.modelName ?? '',
                ),
            );
            if (
                bedrockProvider &&
                selectedPreset &&
                !isServedByBedrockConfig(bedrockProvider, selectedPreset)
            ) {
                throw new ParameterError(
                    `${selectedPreset.displayName} on Amazon Bedrock requires the "us" or "global" inference geography. Change the credential's inference geography or BEDROCK_INFERENCE_PROFILE_PREFIX, or pick another model.`,
                );
            }
            const { config: bedrockConfig, preset } = getModelPreset(
                'bedrock',
                config,
                bedrockModelName,
            );
            return withKeyManagement(
                applyStreamingCapability(
                    getBedrockModel(bedrockConfig, preset, {
                        enableReasoning: options?.enableReasoning,
                        reasoningEffort: options?.reasoningEffort,
                    }),
                    bedrockConfig.supportsStreaming,
                ),
                keyManagement,
            );
        }
        default:
            return assertUnreachable(provider, `Invalid provider: ${provider}`);
    }
};

// Fast/lightweight-task model resolution that is BYO-key-aware. When the config
// resolves to a BYO Anthropic key, pick a fast model the key can serve (falling
// back to any accessible preset like opus 4.8 instead of erroring on haiku).
// Otherwise fall back to the standard fast-model selection. Never resolves to a
// provider the org didn't supply (defaultProvider is already switched upstream).
export const getFastModelForAccessibleKey = (
    config: CopilotConfigForModel,
    accessibleModelIds: string[] | null,
    options?: { enableReasoning?: boolean },
) => {
    const { anthropic } = config.providers;
    const byoProviders = config.byoProviders ?? [];
    const anthropicAllowed =
        byoProviders.length === 0 || byoProviders.includes('anthropic');
    if (anthropic?.apiKey && anthropicAllowed) {
        const preset = pickAmbientAnthropicPreset(accessibleModelIds);
        if (preset) {
            return withKeyManagement(
                applyStreamingCapability(
                    getAnthropicModel(anthropic, preset, {
                        enableReasoning: options?.enableReasoning,
                    }),
                    anthropic.supportsStreaming,
                ),
                resolveKeyManagement(config, 'anthropic'),
            );
        }
    }
    return getModel(config, {
        useFastModel: true,
        enableReasoning: options?.enableReasoning,
    });
};

export const getCompactionModelMetadata = (
    config: LightdashConfig['ai']['copilot'],
    options?: {
        modelName?: string;
        provider?: typeof config.defaultProvider;
    },
):
    | { supportsCompaction: true; contextWindowTokens: number }
    | { supportsCompaction: false; contextWindowTokens: null } => {
    const provider = options?.provider ?? config.defaultProvider;

    if (
        provider === 'azure' ||
        provider === 'openrouter' ||
        provider === 'vertex'
    ) {
        return {
            supportsCompaction: false,
            contextWindowTokens: null,
        };
    }

    const { preset } = getModelPreset(provider, config, options?.modelName);

    return preset.contextWindowTokens !== null
        ? {
              supportsCompaction: true,
              contextWindowTokens: preset.contextWindowTokens,
          }
        : {
              supportsCompaction: false,
              contextWindowTokens: null,
          };
};
