import { createAnthropic } from '@ai-sdk/anthropic';
import type { ToolName } from '@lightdash/common';
import { getAnthropicApiBaseUrl } from '../../../../config/aiGatewayConfig';
import { LightdashConfig } from '../../../../config/parseConfig';
import Logger from '../../../../logging/logger';
import {
    ModelPreset,
    ReasoningEffort,
    XHIGH_MAX_OUTPUT_TOKENS,
    XHIGH_THINKING_BUDGET_TOKENS,
} from './presets';
import {
    createRequestSizeGuardedFetch,
    IMAGE_MODEL_GATEWAY_REQUEST_MAX_BYTES,
    IMAGE_MODEL_REQUEST_MAX_BYTES,
} from './requestSizeGuard';
import { AiModel } from './types';

const PROVIDER = 'anthropic';

const TOOL_RESULT_CLEARING_TRIGGER_INPUT_TOKENS = 120_000;
const TOOL_RESULT_CLEARING_MIN_INPUT_TOKENS = 5_000;
// Covers the charts inspected just before an edit; earlier reads can still be cleared.
const TOOL_RESULTS_KEPT_AFTER_CLEARING = 10;
// Skills are instructions the agent follows until the end of the run; content reads
// are pruned by the agent loop itself so the latest read of each item survives.
const TOOL_RESULTS_EXEMPT_FROM_CLEARING: ToolName[] = [
    'loadSkill',
    'readContent',
];

export const getAnthropicModel = (
    config: NonNullable<
        LightdashConfig['ai']['copilot']['providers']['anthropic']
    >,
    preset: ModelPreset<'anthropic'>,
    options?: {
        enableReasoning?: boolean;
        reasoningEffort?: ReasoningEffort;
        minimalReasoning?: boolean;
    },
): AiModel<typeof PROVIDER> => {
    const anthropic = config.baseUrl
        ? createAnthropic({
              fetch: createRequestSizeGuardedFetch(
                  IMAGE_MODEL_GATEWAY_REQUEST_MAX_BYTES,
              ),
              authToken: config.apiKey,
              baseURL: getAnthropicApiBaseUrl(config.baseUrl),
              headers: config.customHeaders,
          })
        : createAnthropic({
              fetch: createRequestSizeGuardedFetch(
                  IMAGE_MODEL_REQUEST_MAX_BYTES.anthropic,
              ),
              apiKey: config.apiKey,
              baseURL: getAnthropicApiBaseUrl(),
              headers: config.customHeaders,
          });

    const model = anthropic(preset.modelId);

    const reasoningEnabled =
        options?.enableReasoning && preset.supportsReasoning;

    // Default-on: only an explicit false disables it
    const contextManagementEnabled = config.supportsContextManagement !== false;
    if (!contextManagementEnabled) {
        Logger.debug(
            `Provider does not support context management: sending "${preset.modelId}" requests without server-side context clearing`,
        );
    }

    const acceptsEffort =
        preset.supportsReasoning && preset.reasoningStyle === 'adaptive';
    const effort =
        options?.reasoningEffort ?? (reasoningEnabled ? 'medium' : 'low');

    return {
        model,
        callOptions: {
            ...preset.callOptions,
            ...(reasoningEnabled && { temperature: undefined }),
            // A large thinking budget needs room in max_tokens.
            ...(reasoningEnabled &&
                effort === 'xhigh' && {
                    maxOutputTokens: XHIGH_MAX_OUTPUT_TOKENS,
                }),
        },
        providerOptions: {
            [PROVIDER]: {
                // Omitting the effort would leave it to the model's own default.
                ...(acceptsEffort && { effort }),
                ...(preset.providerOptions || {}),
                ...(contextManagementEnabled && {
                    contextManagement: {
                        edits: [
                            ...(reasoningEnabled
                                ? [{ type: 'clear_thinking_20251015' as const }]
                                : []),
                            {
                                type: 'clear_tool_uses_20250919',
                                trigger: {
                                    type: 'input_tokens',
                                    value: TOOL_RESULT_CLEARING_TRIGGER_INPUT_TOKENS,
                                },
                                keep: {
                                    type: 'tool_uses',
                                    value: TOOL_RESULTS_KEPT_AFTER_CLEARING,
                                },
                                clearAtLeast: {
                                    type: 'input_tokens',
                                    value: TOOL_RESULT_CLEARING_MIN_INPUT_TOKENS,
                                },
                                excludeTools: TOOL_RESULTS_EXEMPT_FROM_CLEARING,
                            },
                        ],
                    },
                }),
                ...(reasoningEnabled &&
                    (acceptsEffort
                        ? {
                              // Claude Opus 4.7 (and newer adaptive-thinking
                              // models) reject `thinking.type: 'enabled'` and
                              // require `thinking.type: 'adaptive'` paired with
                              // `output_config.effort`. The `clear_thinking_20251015`
                              // context-management edit added above also
                              // requires a `thinking` field on the request, so
                              // we MUST set adaptive here — sending neither, or
                              // sending enabled, both produce a 400.
                              // @ai-sdk/anthropic exposes the adaptive variant
                              // from 3.0.62+.
                              thinking: {
                                  type: 'adaptive' as const,
                                  display: 'summarized' as const,
                              },
                          }
                        : {
                              thinking: {
                                  type: 'enabled' as const,
                                  /** @ref https://platform.claude.com/docs/en/build-with-claude/extended-thinking#working-with-thinking-budgets */
                                  budgetTokens:
                                      effort === 'xhigh'
                                          ? XHIGH_THINKING_BUDGET_TOKENS
                                          : 2048,
                              },
                          })),
                ...(!reasoningEnabled &&
                    options?.minimalReasoning &&
                    preset.minimalReasoningProviderOptions),
            },
        },
    };
};
