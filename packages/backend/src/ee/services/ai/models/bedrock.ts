import {
    AmazonBedrockProvider,
    createAmazonBedrock,
} from '@ai-sdk/amazon-bedrock';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { wrapLanguageModel } from 'ai';
import { LightdashConfig } from '../../../../config/parseConfig';
import {
    BEDROCK_MAX_OUTPUT_TOKENS,
    ModelPreset,
    ReasoningEffort,
    XHIGH_THINKING_BUDGET_TOKENS,
} from './presets';
import {
    createRequestSizeGuardedFetch,
    IMAGE_MODEL_REQUEST_MAX_BYTES,
} from './requestSizeGuard';
import { AiModel } from './types';

const PROVIDER = 'bedrock';

/**
 * Maps AWS region codes to Bedrock cross-region inference profile prefixes.
 * @ref https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html
 */
function getBedrockModelPrefix(
    region: string,
    overridePrefix?: string,
): string {
    if (overridePrefix) return overridePrefix;

    if (region.startsWith('us-')) return 'us';
    if (region.startsWith('eu-')) return 'eu';
    if (region.startsWith('ap-')) return 'apac';
    return 'global';
}

export const getBedrockProvider = (
    config: NonNullable<
        LightdashConfig['ai']['copilot']['providers']['bedrock']
    >,
    fetch?: typeof globalThis.fetch,
): AmazonBedrockProvider => {
    if ('apiKey' in config) {
        return createAmazonBedrock({
            fetch,
            apiKey: config.apiKey,
            region: config.region,
            ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
            headers: config.customHeaders,
        });
    }
    if ('accessKeyId' in config) {
        return createAmazonBedrock({
            fetch,
            region: config.region,
            ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
            headers: config.customHeaders,
            ...(config.sessionToken
                ? { sessionToken: config.sessionToken }
                : {}),
        });
    }
    return createAmazonBedrock({
        fetch,
        region: config.region,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
        headers: config.customHeaders,
        credentialProvider: fromNodeProviderChain(),
    });
};

// Converse has no explicit prompt caching for OpenAI models; they cache implicitly.
const withoutSystemCachePoints = (
    model: Parameters<typeof wrapLanguageModel>[0]['model'],
) =>
    wrapLanguageModel({
        model,
        middleware: {
            specificationVersion: 'v4',
            transformParams: async ({ params }) => ({
                ...params,
                prompt: params.prompt.map((message) =>
                    message.role === 'system'
                        ? { ...message, providerOptions: undefined }
                        : message,
                ),
            }),
        },
    });

export const getBedrockModel = (
    config: NonNullable<
        LightdashConfig['ai']['copilot']['providers']['bedrock']
    >,
    preset: ModelPreset<'bedrock'>,
    options?: { enableReasoning?: boolean; reasoningEffort?: ReasoningEffort },
): AiModel<typeof PROVIDER> => {
    const bedrock = getBedrockProvider(
        config,
        createRequestSizeGuardedFetch(IMAGE_MODEL_REQUEST_MAX_BYTES.bedrock),
    );
    /** @ref https://platform.claude.com/docs/en/build-with-claude/claude-on-amazon-bedrock#api-model-ids */
    const modelPrefix = getBedrockModelPrefix(
        config.region,
        config.inferenceProfilePrefix,
    );
    const model = bedrock(`${modelPrefix}.${preset.modelId}`);

    const reasoningEnabled =
        options?.enableReasoning && preset.supportsReasoning;

    if (preset.modelId.startsWith('openai.')) {
        return {
            model: withoutSystemCachePoints(model),
            callOptions: {
                ...preset.callOptions,
                maxOutputTokens:
                    config.maxOutputTokens ?? BEDROCK_MAX_OUTPUT_TOKENS,
            },
            providerOptions: {
                [PROVIDER]: {
                    reasoningConfig: {
                        maxReasoningEffort:
                            options?.reasoningEffort ??
                            (reasoningEnabled ? 'medium' : 'low'),
                    },
                    ...(reasoningEnabled && {
                        additionalModelRequestFields: {
                            reasoning: { summary: 'auto' },
                        },
                    }),
                },
            },
        };
    }

    const acceptsEffort =
        preset.supportsReasoning && preset.reasoningStyle === 'adaptive';
    const effort =
        options?.reasoningEffort ?? (reasoningEnabled ? 'high' : 'medium');

    return {
        model,
        callOptions: {
            ...preset.callOptions,
            // For budget-style presets, the SDK adds the thinking budget
            // on top of this cap.
            maxOutputTokens:
                config.maxOutputTokens ??
                preset.callOptions.maxOutputTokens ??
                BEDROCK_MAX_OUTPUT_TOKENS,
            ...(reasoningEnabled && { temperature: undefined }),
        },
        providerOptions: {
            [PROVIDER]: {
                ...(preset.providerOptions || {}),
                // Omitting the effort would leave it to the model's own default.
                ...(acceptsEffort && {
                    reasoningConfig: {
                        // Claude 4.7+ models reject `budget_tokens` and
                        // require adaptive thinking.
                        ...(reasoningEnabled && { type: 'adaptive' as const }),
                        maxReasoningEffort: effort,
                        ...preset.providerOptions?.reasoningConfig,
                    },
                }),
                ...(reasoningEnabled &&
                    !acceptsEffort && {
                        reasoningConfig: {
                            type: 'enabled' as const,
                            budgetTokens:
                                effort === 'xhigh'
                                    ? XHIGH_THINKING_BUDGET_TOKENS
                                    : 2048,
                        },
                    }),
            },
        },
    };
};

export { getBedrockModelPrefix };
