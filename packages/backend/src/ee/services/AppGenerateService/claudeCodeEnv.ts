import { MissingConfigError } from '@lightdash/common';
import {
    getLlmGatewayHostname,
    normalizeAnthropicGatewayBaseUrl,
    normalizeLlmGatewayBaseUrl,
} from '../../../config/aiGatewayConfig';
import { getBedrockModelPrefix } from '../ai/models/bedrock';
import { matchesPreset, MODEL_PRESETS } from '../ai/models/presets';

/**
 * The subset of the Bedrock provider config the `claude` CLI needs: a region
 * plus either a bearer token (API key) or static IAM credentials. This is
 * structurally a subset of `lightdashConfig.ai.copilot.providers.bedrock`, so
 * that config can be passed straight through without remapping.
 */
export type ClaudeCodeBedrockConfig = {
    region: string;
    baseUrl?: string;
    claudeCodeSkipAuth?: boolean;
} & (
    | { apiKey: string }
    | {
          accessKeyId: string;
          secretAccessKey: string;
          sessionToken?: string;
      }
    | { useDefaultCredentials: true }
);

export type ClaudeCodeAnthropicConfig = {
    apiKey: string;
    baseUrl?: string;
};

// Exactly the values Claude Code accepts: any other string turns caching off.
export type ClaudeCodePromptCacheTtl = '5m' | '1h';

export type ClaudeCodeSessionConfig = {
    /** `null` leaves the CLI default (5m). */
    promptCacheTtl: ClaudeCodePromptCacheTtl | null;
};

/**
 * The slice of the AI copilot config the Claude CLI env depends on: the active
 * provider switch (`AI_DEFAULT_PROVIDER`) and the Bedrock credentials.
 * Structurally a subset of `lightdashConfig.ai.copilot`, so it can be passed
 * straight through.
 */
export type ClaudeCodeProviderConfig = {
    defaultProvider: string;
    providers: {
        anthropic?: ClaudeCodeAnthropicConfig;
        bedrock?: ClaudeCodeBedrockConfig;
    };
};

export const CLAUDE_CODE_SECRET_ENV_KEYS = [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'AWS_BEARER_TOKEN_BEDROCK',
] as const;

export const buildAnthropicClaudeCodeEnv = (
    apiKey: string,
    baseUrl?: string | null,
): Record<string, string> =>
    baseUrl
        ? {
              ANTHROPIC_BASE_URL: normalizeAnthropicGatewayBaseUrl(baseUrl),
              ANTHROPIC_AUTH_TOKEN: apiKey,
          }
        : { ANTHROPIC_API_KEY: apiKey };

export const anthropicClaudeCodeAllowedHosts = (
    baseUrl?: string | null,
): string[] =>
    baseUrl
        ? [getLlmGatewayHostname(baseUrl, 'ANTHROPIC_BASE_URL')]
        : ['api.anthropic.com'];

/**
 * Resolves the Bedrock config the data-apps pipeline should use:
 * - not on Bedrock (`AI_DEFAULT_PROVIDER` ≠ bedrock) → null (use the Anthropic API)
 * - on Bedrock with credentials + region → the config
 * - on Bedrock but missing credentials or region → throws, rather than silently
 *   falling back to Anthropic or injecting an undefined region (which fails
 *   opaquely at runtime). The AI config schema is parsed leniently
 *   (safeParse → Sentry), so these checks can't be relied on at startup.
 */
const resolveBedrockConfig = (
    copilot: ClaudeCodeProviderConfig,
): ClaudeCodeBedrockConfig | null => {
    if (copilot.defaultProvider !== 'bedrock') {
        return null;
    }
    const { bedrock } = copilot.providers;
    if (!bedrock) {
        throw new MissingConfigError(
            'AI_DEFAULT_PROVIDER is set to "bedrock" but no Bedrock credentials are configured. Set BEDROCK_API_KEY, BEDROCK_ACCESS_KEY_ID and BEDROCK_SECRET_ACCESS_KEY, or BEDROCK_USE_DEFAULT_CREDENTIALS (with BEDROCK_REGION).',
        );
    }
    if (!bedrock.region) {
        throw new MissingConfigError(
            'AI_DEFAULT_PROVIDER is set to "bedrock" but BEDROCK_REGION is not set.',
        );
    }
    return bedrock;
};

/**
 * Builds the environment variables passed to the `claude` CLI inside the E2B
 * sandbox. Data apps follow the same provider switch as the AI copilot: when
 * `AI_DEFAULT_PROVIDER` is `bedrock` they route through Bedrock (bearer token or
 * IAM credentials); for any other provider they use the Anthropic API, since
 * Claude Code only supports Anthropic and Bedrock.
 *
 * `resolveAnthropicApiKey` is a thunk so the Anthropic key is only resolved
 * (and validated) when we actually need it — in Bedrock mode it is never called.
 */
export const buildClaudeCodeEnv = (
    copilot: ClaudeCodeProviderConfig & ClaudeCodeSessionConfig,
    resolveAnthropicApiKey: () => string,
): Record<string, string> => {
    const bedrock = resolveBedrockConfig(copilot);

    if (!bedrock) {
        return {
            ...buildAnthropicClaudeCodeEnv(
                resolveAnthropicApiKey(),
                copilot.providers.anthropic?.baseUrl,
            ),
            ...(copilot.promptCacheTtl
                ? { CLAUDE_CODE_PROMPT_CACHE_TTL: copilot.promptCacheTtl }
                : {}),
            // CLIs before 2.1.272 ignore CLAUDE_CODE_PROMPT_CACHE_TTL and only
            // honour this switch; resumed sandboxes keep the CLI they were born with.
            ...(copilot.promptCacheTtl === '1h'
                ? { ENABLE_PROMPT_CACHING_1H: '1' }
                : {}),
        };
    }
    if (bedrock.claudeCodeSkipAuth && !bedrock.baseUrl) {
        throw new MissingConfigError(
            'CLAUDE_CODE_SKIP_BEDROCK_AUTH=1 requires BEDROCK_BASE_URL so Claude Code cannot make unauthenticated requests to the public Bedrock endpoint.',
        );
    }

    const base: Record<string, string> = {
        CLAUDE_CODE_USE_BEDROCK: '1',
        AWS_REGION: bedrock.region,
        ...(bedrock.baseUrl
            ? {
                  ANTHROPIC_BEDROCK_BASE_URL: normalizeLlmGatewayBaseUrl(
                      bedrock.baseUrl,
                      'BEDROCK_BASE_URL',
                  ),
              }
            : {}),
        ...(bedrock.claudeCodeSkipAuth
            ? { CLAUDE_CODE_SKIP_BEDROCK_AUTH: '1' }
            : {}),
    };

    if (bedrock.claudeCodeSkipAuth) {
        return base;
    }

    if ('apiKey' in bedrock) {
        return { ...base, AWS_BEARER_TOKEN_BEDROCK: bedrock.apiKey };
    }

    if ('accessKeyId' in bedrock) {
        return {
            ...base,
            AWS_ACCESS_KEY_ID: bedrock.accessKeyId,
            AWS_SECRET_ACCESS_KEY: bedrock.secretAccessKey,
            ...(bedrock.sessionToken
                ? { AWS_SESSION_TOKEN: bedrock.sessionToken }
                : {}),
        };
    }

    return base;
};

const CLAUDE_CODE_MODEL_ALIASES = ['opus', 'sonnet', 'haiku'] as const;

/**
 * Pins every model alias the `claude` CLI knows to a model the organization's
 * Bedrock credential allows, so no turn (including background tasks) reaches a
 * model outside that list. An alias with no allowed model of its own family
 * uses the credential's first allowed Claude model.
 */
export const buildBedrockModelPinEnv = (bedrock: {
    region: string;
    inferenceProfilePrefix?: string;
    availableModels?: string[];
}): Record<string, string> => {
    // In the credential's order: its first model is the admin's default.
    const allowed = (bedrock.availableModels ?? []).flatMap((name) =>
        MODEL_PRESETS.bedrock.filter(
            (preset) =>
                preset.name.startsWith('claude-') &&
                matchesPreset(preset, name),
        ),
    );
    if (allowed.length === 0) {
        throw new MissingConfigError(
            "The organization's Amazon Bedrock credential allows no model that data app builds support.",
        );
    }
    const prefix = getBedrockModelPrefix(
        bedrock.region,
        bedrock.inferenceProfilePrefix,
    );
    return Object.fromEntries(
        CLAUDE_CODE_MODEL_ALIASES.map((alias) => {
            const preset =
                allowed.find((p) => p.name.startsWith(`claude-${alias}-`)) ??
                allowed[0];
            return [
                `ANTHROPIC_DEFAULT_${alias.toUpperCase()}_MODEL`,
                `${prefix}.${preset.modelId}`,
            ];
        }),
    );
};

/**
 * A non-secret, human-readable summary of the env from `buildClaudeCodeEnv`,
 * for logging which provider the sandbox launched with. Never includes the
 * credential values — only the mode and (for Bedrock) the auth method + region.
 */
export const describeClaudeCodeEnv = (env: Record<string, string>): string => {
    if (env.CLAUDE_CODE_USE_BEDROCK !== '1') {
        const mode = env.ANTHROPIC_BASE_URL
            ? 'Anthropic API via gateway'
            : 'Anthropic API';
        const ttl = env.CLAUDE_CODE_PROMPT_CACHE_TTL;
        return ttl ? `${mode} (prompt cache ${ttl})` : mode;
    }
    let method = 'IAM';
    if (env.CLAUDE_CODE_SKIP_BEDROCK_AUTH === '1') {
        method = 'gateway-managed auth';
    } else if ('AWS_BEARER_TOKEN_BEDROCK' in env) {
        method = 'API key';
    }
    const gateway = env.ANTHROPIC_BEDROCK_BASE_URL ? ' via gateway' : '';
    return `Bedrock (${method}, region=${env.AWS_REGION})${gateway}`;
};

/**
 * The egress allowlist for the E2B sandbox firewall. Data apps deny all
 * outbound traffic except the LLM endpoint, so this must follow the same
 * provider switch as the env: the Bedrock runtime + control-plane hosts for
 * the region in Bedrock mode, otherwise the Anthropic API host.
 */
export const claudeCodeAllowedHosts = (
    copilot: ClaudeCodeProviderConfig,
): string[] => {
    const bedrock = resolveBedrockConfig(copilot);
    if (!bedrock) {
        return anthropicClaudeCodeAllowedHosts(
            copilot.providers.anthropic?.baseUrl,
        );
    }
    if (bedrock.baseUrl) {
        return [getLlmGatewayHostname(bedrock.baseUrl, 'BEDROCK_BASE_URL')];
    }
    return [
        `bedrock-runtime.${bedrock.region}.amazonaws.com`,
        `bedrock.${bedrock.region}.amazonaws.com`,
    ];
};
