import {
    AI_DEEP_RESEARCH_QUERY_HISTORY_RETENTION_DAYS,
    AI_DEFAULT_MAX_QUERY_LIMIT,
    ALL_TASK_NAMES,
    AllowedEmailDomainsRole,
    AllowedEmailDomainsRoles,
    AnyType,
    AuthTokenPrefix,
    cleanColorArray,
    CreateDatabricksCredentials,
    CreateWarehouseCredentials,
    DbtGithubProjectConfig,
    DbtProjectConfig,
    DbtProjectType,
    DbtVersionOption,
    DbtVersionOptionLatest,
    getErrorMessage,
    getInvalidHexColors,
    isLightdashMode,
    isOrganizationMemberRole,
    isSchedulerTaskName,
    isWeekDay,
    LightdashMode,
    MOBILE_APP_STORE_URL,
    MOBILE_GOOGLE_PLAY_URL,
    OrganizationMemberRole,
    ParameterError,
    ParseError,
    SentryConfig,
    SignupMode,
    SNOWFLAKE_AI_CALLBACK_PATH,
    SupportedDbtVersions,
    WarehouseTypes,
    WeekDay,
    type GroupProjectAccessSetupEntry,
    type HealthState,
    type SchedulerTaskName,
    type UserAttributeSetupEntry,
} from '@lightdash/common';
import * as Sentry from '@sentry/core';
import * as ipaddr from 'ipaddr.js';
import { type ClientAuthMethod } from 'openid-client';
import { z } from 'zod';
import { type S3AuthMode } from '../clients/Aws/S3BaseClient';
import { MAX_TRUSTED_PROXY_HOPS } from '../utils/clientAddress';
import { type AllowedPrivateHostCidrs } from '../utils/secureFetch/secureFetch';
import { VERSION } from '../version';
import {
    AI_PROVIDER_KEYS,
    aiCopilotConfigSchema,
    AiCopilotConfigSchemaType,
    DEFAULT_AI_TOOL_DESCRIPTION_MAX_CHARS,
    DEFAULT_ANTHROPIC_MODEL_NAME,
    DEFAULT_BEDROCK_MODEL_NAME,
    DEFAULT_DEFAULT_AI_PROVIDER,
    DEFAULT_GOOGLE_MODEL_NAME,
    DEFAULT_OPENAI_MODEL_NAME,
    DEFAULT_OPENROUTER_MODEL_NAME,
    DEFAULT_VERTEX_MODEL_NAME,
} from './aiConfigSchema';
import {
    normalizeAnthropicGatewayBaseUrl,
    normalizeLlmGatewayBaseUrl,
} from './aiGatewayConfig';
import {
    parseAutopilotValidatedModels,
    type AutopilotValidatedModel,
} from './autopilotConfig';
import {
    OAUTH_MCP_RESOURCE_ALIASES_ENV,
    parseOAuthMcpResourceAliases,
} from './oauthMcpResourceAliases';

enum TokenEnvironmentVariable {
    SERVICE_ACCOUNT = 'LD_SETUP_SERVICE_ACCOUNT_TOKEN',
}

const tokenConfigs = {
    [TokenEnvironmentVariable.SERVICE_ACCOUNT]: {
        prefix: AuthTokenPrefix.SERVICE_ACCOUNT,
    },
};

const isApiValidToken = (tokenVar: TokenEnvironmentVariable) => {
    const { prefix } = tokenConfigs[tokenVar];
    const token = process.env[tokenVar];

    if (!token) return undefined;

    if (token.startsWith(prefix)) {
        return {
            value: token,
        };
    }

    throw new ParseError(
        `Cannot parse API token environment variable ${tokenVar}. The token needs to be prefixed with ${prefix}.`,
        { variant: 'ApiToken' },
    );
};

export const getIntegerFromEnvironmentVariable = (
    name: string,
): number | undefined => {
    const raw = process.env[name];
    if (!raw) {
        return undefined;
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must be an integer but ${name}=${raw}`,
        );
    }
    return parsed;
};

const getTrustProxyHops = (): number | undefined => {
    const hops = getIntegerFromEnvironmentVariable('TRUST_PROXY_HOPS');
    if (hops === undefined) return undefined;
    if (hops < 1 || hops > MAX_TRUSTED_PROXY_HOPS) {
        throw new ParseError(
            `TRUST_PROXY_HOPS must be between 1 and ${MAX_TRUSTED_PROXY_HOPS} but TRUST_PROXY_HOPS=${hops}`,
        );
    }
    return hops;
};

// Timers above 2^31-1 ms fire immediately in Node.
const MAX_TIMER_MS = 2_147_483_647;

export const getPositiveIntegerFromEnvironmentVariable = (
    name: string,
    defaultValue: number,
    max = Number.MAX_SAFE_INTEGER,
): number => {
    const value = getIntegerFromEnvironmentVariable(name) ?? defaultValue;
    if (value < 1 || value > max) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must be an integer between 1 and ${max} but ${name}=${value}`,
        );
    }
    return value;
};

// One capture attempt: page load (150s) + grid, ready and capture waits (up to
// the screenshot timeout each), floored at 15 minutes.
const getDefaultCaptureSessionMaxAgeMs = (
    screenshotTimeoutMs: number,
): number => Math.max(15 * 60_000, 150_000 + 3 * (screenshotTimeoutMs || 0));

const getNonNegativeIntegerFromEnvironmentVariable = (
    name: string,
    defaultValue: number,
): number => {
    const raw = process.env[name];
    if (!raw) {
        return defaultValue;
    }
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value)) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must be a non-negative safe integer but ${name}=${raw}`,
        );
    }
    return value;
};

export const getFloatFromEnvironmentVariable = (
    name: string,
): number | undefined => {
    const raw = process.env[name];
    if (!raw) {
        return undefined;
    }
    const parsed = Number.parseFloat(raw);
    if (Number.isNaN(parsed)) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must be a float but ${name}=${raw}`,
        );
    }
    return parsed;
};

export const getFloatArrayFromEnvironmentVariable = (
    name: string,
): undefined | number[] => {
    const raw = process.env[name];
    if (!raw) {
        return undefined;
    }
    return raw.split(',').map((duration) => {
        const parsed = Number.parseFloat(duration);
        if (Number.isNaN(parsed)) {
            throw new ParseError(
                `Cannot parse environment variable "${name}". All values must be numbers and separated by commas but ${name}=${raw}`,
            );
        }
        return parsed;
    });
};

export const getObjectFromEnvironmentVariable = (
    name: string,
): undefined | object => {
    const raw = process.env[name];
    if (!raw) {
        return undefined;
    }
    try {
        return JSON.parse(raw);
    } catch (e: unknown) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must be valid JSON but ${name}=${raw}. Error: ${getErrorMessage(
                e,
            )}`,
        );
    }
};

export const getStringRecordFromEnvironmentVariable = (
    name: string,
): Record<string, string> | undefined => {
    const value = getObjectFromEnvironmentVariable(name);
    if (value === undefined) {
        return undefined;
    }

    const result = z.record(z.string(), z.string()).safeParse(value);
    if (!result.success) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must be a JSON object with string values. Error: ${result.error.message}`,
        );
    }

    return result.data;
};

const getArrayFromCommaSeparatedList = (envVar: string) => {
    const raw = process.env[envVar];
    if (!raw) {
        return [];
    }

    return raw
        .split(',')
        .map((domain) => domain.trim())
        .filter((domain) => domain.length > 0);
};

const getProviderCustomHeaders = (envVar: string): Record<string, string> =>
    getStringRecordFromEnvironmentVariable(envVar) ?? {};

const MAX_LIGHTDASH_SECRET_FALLBACKS = 3;

// Secret bytes must round-trip unchanged, so entries are never trimmed or
// normalized, and error messages must never include secret material.
export const parseLightdashSecretFallbacks = (
    activeSecret: string,
): string[] => {
    const raw = process.env.LIGHTDASH_SECRET_FALLBACKS;
    if (raw === undefined) {
        return [];
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new ParseError(
            `Cannot parse environment variable "LIGHTDASH_SECRET_FALLBACKS". Must be a JSON array of strings, e.g. '["previous secret"]'`,
            {},
        );
    }
    if (!Array.isArray(parsed)) {
        throw new ParseError(
            `Cannot parse environment variable "LIGHTDASH_SECRET_FALLBACKS". Must be a JSON array of strings`,
            {},
        );
    }
    if (parsed.length > MAX_LIGHTDASH_SECRET_FALLBACKS) {
        throw new ParseError(
            `Cannot parse environment variable "LIGHTDASH_SECRET_FALLBACKS". At most ${MAX_LIGHTDASH_SECRET_FALLBACKS} fallback secrets are supported, but found ${parsed.length}`,
            {},
        );
    }
    parsed.forEach((entry, index) => {
        if (typeof entry !== 'string' || entry.length === 0) {
            throw new ParseError(
                `Cannot parse environment variable "LIGHTDASH_SECRET_FALLBACKS". Entry at position ${index} must be a non-empty string`,
                {},
            );
        }
    });
    const fallbacks = parsed as string[];
    fallbacks.forEach((secret, index) => {
        if (secret === activeSecret) {
            throw new ParseError(
                `Cannot parse environment variable "LIGHTDASH_SECRET_FALLBACKS". Entry at position ${index} duplicates LIGHTDASH_SECRET`,
                {},
            );
        }
        const firstIndex = fallbacks.indexOf(secret);
        if (firstIndex !== index) {
            throw new ParseError(
                `Cannot parse environment variable "LIGHTDASH_SECRET_FALLBACKS". Entry at position ${index} duplicates the entry at position ${firstIndex}`,
                {},
            );
        }
    });
    return fallbacks;
};

export const getHexColorsFromEnvironmentVariable = (
    colorPalette: string | undefined,
): string[] | undefined => {
    if (!colorPalette) {
        return undefined;
    }

    const hexColors = cleanColorArray(colorPalette.split(','));

    // Validate that all colors are valid hex codes
    const invalidColors = getInvalidHexColors(hexColors);

    if (invalidColors.length > 0) {
        throw new ParseError(
            `Cannot parse environment variable "DEFAULT_COLOR_PALETTE_COLORS". All values must be valid hex colors (e.g. #FF0000) but found invalid colors: ${invalidColors.join(
                ', ',
            )}`,
        );
    }

    // Validate that there are exactly 20 colors
    if (hexColors.length !== 20) {
        throw new ParseError(
            `Cannot parse environment variable "DEFAULT_COLOR_PALETTE_COLORS". Must contain exactly 20 colors, but found ${hexColors.length} colors.`,
        );
    }

    return hexColors;
};

/**
 * Given a value, uses the arguments provided to figure out if that value
 * should be decoded as a base64 string.
 *
 * This can be used to circumvent limitations with some secret managers, or to
 * simplify passing some types of values around (e.g file contents)
 */
export const getMaybeBase64EncodedFromEnvironmentVariable = (
    stringContent: string | undefined,
    {
        decodeIfStartsWith,
        decodeUnlessStartsWith,
        stripPrefix = true,
    }: {
        decodeIfStartsWith?: string;
        decodeUnlessStartsWith?: string;
        stripPrefix?: boolean;
    } = {},
) => {
    if (!stringContent) {
        return undefined;
    }

    if (decodeIfStartsWith && decodeUnlessStartsWith) {
        throw new Error(
            'invariant: Cannot use decodeIfstartsWith and decodeUnlessStartsWith in the same check',
        );
    }

    if (
        (decodeIfStartsWith && stringContent.startsWith(decodeIfStartsWith)) ||
        (decodeUnlessStartsWith &&
            !stringContent.startsWith(decodeUnlessStartsWith))
    ) {
        /**
         * If we have a match, figure out if we also want to strip the positive
         * match string from the beginning of the content. This allows us to use
         * things like a `base64:` prefix to tag base64-encoded content, and also
         * strip it from the string to be decoded.
         */
        const contentMaybeWithoutPrefix = stripPrefix
            ? stringContent.substring(decodeIfStartsWith?.length ?? 0)
            : stringContent;

        return Buffer.from(contentMaybeWithoutPrefix, 'base64').toString(
            'utf-8',
        );
    }

    return stringContent;
};

/**
 * Minimal wrapper around getMaybeBase64EncodedFromEnvironmentVariable for PEM-encoded certificates
 * and private keys.
 */
export const getPemFileContent = (certValue: string | undefined) =>
    getMaybeBase64EncodedFromEnvironmentVariable(certValue, {
        /**
         * Use to figure out if we should potentially base64-decode PEM-encoded certificates or not,
         * as part of `private_key_jwt` configuration.
         */
        decodeUnlessStartsWith: '-----BEGIN ', // -----BEGIN CERTIFICATE | -----BEGIN PRIVATE KEY
    });

export type LoggingLevel =
    | 'error'
    | 'warn'
    | 'info'
    | 'http'
    | 'debug'
    | 'audit';
const assertIsLoggingLevel = (x: string): x is LoggingLevel =>
    ['error', 'warn', 'info', 'http', 'debug', 'audit'].includes(x);
const parseLoggingLevel = (raw: string): LoggingLevel => {
    if (!assertIsLoggingLevel(raw)) {
        throw new ParseError(
            `Cannot parse environment variable "LIGHTDASH_LOG_LEVEL". Value must be one of "error", "warn", "info", "debug", "audit" but LIGHTDASH_LOG_LEVEL=${raw}`,
        );
    }
    return raw;
};
type LoggingFormat = 'json' | 'plain' | 'pretty';
const assertIsLoggingFormat = (x: string): x is LoggingFormat =>
    ['json', 'plain', 'pretty'].includes(x);
const parseLoggingFormat = (raw: string): LoggingFormat => {
    if (!assertIsLoggingFormat(raw)) {
        throw new ParseError(
            `Cannot parse environment variable "LIGHTDASH_LOG_FORMAT". Value must be one of "json", "plain", "pretty" but LIGHTDASH_LOG_FORMAT=${raw}`,
        );
    }
    return raw;
};
type LoggingOutput = 'console' | 'file';
const assertIsLoggingOutput = (x: string): x is LoggingOutput =>
    ['console', 'file'].includes(x);
const parseLoggingOutput = (raw: string): LoggingOutput => {
    if (!assertIsLoggingOutput(raw)) {
        throw new ParseError(
            `Cannot parse environment variable "LIGHTDASH_LOG_OUTPUT". Value must be one of "console", "file" but LIGHTDASH_LOG_OUTPUT=${raw}`,
        );
    }
    return raw;
};
export const parseOrganizationMemberRoleArray = (
    envVarName: string,
): OrganizationMemberRole[] | undefined => {
    const raw = process.env[envVarName];
    if (raw === undefined) {
        return undefined;
    }
    return raw.split(',').map((role) => {
        if (!isOrganizationMemberRole(role)) {
            throw new ParseError(
                `Cannot parse environment variable "${envVarName}". Value must be a comma-separated list of OrganizationMemberRole but ${envVarName}=${raw}`,
            );
        }
        return role;
    });
};
const parseApiExpiration = (envVariable: string): Date | null => {
    const apiExpiration = process.env[envVariable];
    const apiExpirationDays = apiExpiration ? parseInt(apiExpiration, 10) : 30; // Convert to number, this might throw an error
    if (apiExpirationDays === 0) return null; // If 0, we return null, which means, no expiration
    if (Number.isNaN(apiExpirationDays)) {
        throw new ParameterError(`${envVariable} must be a valid number`);
    }
    return new Date(Date.now() + 1000 * 60 * 60 * 24 * apiExpirationDays);
};

const parseEnum = <T>(
    value: string | undefined,
    enumObj?: AnyType,
): T | undefined => {
    if (!value) return undefined;

    const enumValues = enumObj ? Object.values(enumObj) : [];
    if (enumValues.length > 0 && !enumValues.includes(value)) {
        throw new ParameterError(
            `Invalid value "${value}". Must be one of ${enumValues.join(', ')}`,
        );
    }
    return value as T;
};

const getMobileMinimumVersionFromEnvironmentVariable = (
    name: string,
): string | null => {
    const value = process.env[name];
    if (value === undefined) return null;

    if (!/^\d+(?:\.\d+)*$/.test(value)) {
        throw new ParseError(
            `Cannot parse environment variable "${name}". Value must contain dot-separated non-negative integer components but ${name}=${value}`,
        );
    }

    return value;
};

const parseSignupMode = (): SignupMode => {
    const value = process.env.SIGNUP_MODE;
    if (value) {
        const mode = Object.values(SignupMode).find((m) => m === value);
        if (mode === undefined) {
            throw new ParseError(
                `Signup mode set by environment variable SIGNUP_MODE=${value} is invalid. Must be one of ${Object.values(
                    SignupMode,
                ).join(', ')}`,
                {},
            );
        }
        return mode;
    }
    return process.env.LIGHTDASH_CLOUD_INSTANCE ||
        process.env.LIGHTDASH_MODE === LightdashMode.CLOUD_BETA
        ? SignupMode.CLOSED
        : SignupMode.OPEN;
};

// WeekDay is a numeric enum, so a generic Object.values check would accept the
// day names as-is and never convert them to the numeric value the app expects.
const parseWeekDay = (value: unknown): WeekDay => {
    if (isWeekDay(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const numeric = Number(value);
        if (isWeekDay(numeric)) return numeric;
        const day = WeekDay[value.toUpperCase() as keyof typeof WeekDay];
        if (isWeekDay(day)) return day;
    }
    throw new ParameterError(
        `Invalid start of week value "${value}". Must be one of ${Object.values(
            WeekDay,
        )
            .filter((day): day is string => typeof day === 'string')
            .join(', ')} or a number from 0 (Monday) to 6 (Sunday)`,
    );
};

const startOfWeekSchema = z
    .union([z.number(), z.string()])
    .nullish()
    .transform((value, ctx) => {
        if (value === null || value === undefined) return value;
        try {
            return parseWeekDay(value);
        } catch (e) {
            ctx.addIssue({
                code: 'custom',
                message: getErrorMessage(e),
            });
            return z.NEVER;
        }
    });

const multiProjectSetupEntrySchema = z.object({
    name: z.string().min(1, 'Project name cannot be empty'),
    warehouseConnection: z
        .object({
            type: z.enum(WarehouseTypes, {
                error: () =>
                    `Invalid warehouse type. Must be one of: ${Object.values(WarehouseTypes).join(', ')}`,
            }),
            startOfWeek: startOfWeekSchema,
        })
        .passthrough(),
    dbtConnection: z
        .object({
            type: z.enum(DbtProjectType, {
                error: () =>
                    `Invalid dbt connection type. Must be one of: ${Object.values(DbtProjectType).join(', ')}`,
            }),
        })
        .passthrough(),
    dbtVersion: z.enum(SupportedDbtVersions).optional(),
    embed: z
        .object({
            secret: z.string().optional(),
            allowAllDashboards: z.boolean().optional(),
        })
        .optional(),
});

const multiProjectSetupSchema = z
    .array(multiProjectSetupEntrySchema)
    .superRefine((entries, ctx) => {
        const names = entries.map((e) => e.name);
        const duplicate = names.find((name, i) => names.indexOf(name) !== i);
        if (duplicate !== undefined) {
            ctx.addIssue({
                code: 'custom',
                message: `Duplicate project name "${duplicate}" in LD_SETUP_PROJECTS`,
            });
        }
    });

export const getMultiProjectSetupConfig = ():
    | MultiProjectSetupEntry[]
    | undefined => {
    const raw = process.env.LD_SETUP_PROJECTS;
    if (!raw) return undefined;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (e) {
        throw new ParseError(
            `Failed to parse LD_SETUP_PROJECTS: ${getErrorMessage(e)}`,
        );
    }

    if (Array.isArray(parsed) && parsed.length === 0) {
        return undefined;
    }

    const result = multiProjectSetupSchema.safeParse(parsed);
    if (!result.success) {
        const errorDetails = result.error.issues
            .map((err) => {
                const path =
                    err.path.length > 0
                        ? `  - ${err.path.join('.')}: ${err.message}`
                        : `  - ${err.message}`;
                return path;
            })
            .join('\n');

        const exampleConfig = JSON.stringify(
            [
                {
                    name: 'My Project',
                    warehouseConnection: {
                        type: 'postgres',
                        host: 'db.example.com',
                        port: 5432,
                        user: 'user',
                        password: 'password',
                        dbname: 'mydb',
                        schema: 'public',
                    },
                    dbtConnection: {
                        type: 'github',
                        authorization_method: 'personal_access_token',
                        personal_access_token: 'ghp_...',
                        repository: 'org/repo',
                        branch: 'main',
                        project_sub_path: '/',
                    },
                },
            ],
            null,
            2,
        );

        throw new ParseError(
            `Invalid LD_SETUP_PROJECTS:\n${errorDetails}\n\n` +
                `Warehouse types: ${Object.values(WarehouseTypes).join(', ')}\n` +
                `dbt connection types: ${Object.values(DbtProjectType).join(', ')}\n\n` +
                `Example:\n${exampleConfig}\n\n` +
                `See https://docs.lightdash.com/self-host/customize-deployment/environment-variables#initialize-instance for details.`,
        );
    }

    // Both connection objects are passthrough schemas, so unvalidated fields
    // survive; returning the zod output applies transforms like startOfWeek.
    return result.data as unknown as MultiProjectSetupEntry[];
};

const userAttributeSetupEntrySchema = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    attributeDefault: z
        .union([z.string(), z.array(z.string()), z.null()])
        .default(null)
        .transform((v) => {
            if (v === null) return null;
            return Array.isArray(v) ? v : [v];
        }),
    groups: z
        .array(
            z
                .object({
                    group: z.string().min(1),
                    // `value` (single string) is deprecated in favour of `values`
                    value: z.string().optional(),
                    values: z.array(z.string()).optional(),
                })
                .transform((g) => ({
                    group: g.group,
                    values:
                        g.values ?? (g.value === undefined ? [] : [g.value]),
                }))
                .refine((g) => g.values.length > 0, {
                    message:
                        'Each group mapping must define a `value` or non-empty `values`',
                }),
        )
        .default([]),
});

const userAttributesSetupSchema = z
    .array(userAttributeSetupEntrySchema)
    .superRefine((entries, ctx) => {
        const names = entries.map((e) => e.name);
        const duplicate = names.find((name, i) => names.indexOf(name) !== i);
        if (duplicate !== undefined) {
            ctx.addIssue({
                code: 'custom',
                message: `Duplicate user attribute name "${duplicate}" in LD_SETUP_USER_ATTRIBUTES`,
            });
        }
    });

export const getUserAttributesSetupConfig = ():
    | UserAttributeSetupEntry[]
    | undefined => {
    const raw = process.env.LD_SETUP_USER_ATTRIBUTES;
    if (!raw) return undefined;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (e) {
        throw new ParseError(
            `Failed to parse LD_SETUP_USER_ATTRIBUTES: ${getErrorMessage(e)}`,
        );
    }

    if (Array.isArray(parsed) && parsed.length === 0) {
        return undefined;
    }

    const result = userAttributesSetupSchema.safeParse(parsed);
    if (!result.success) {
        const errorDetails = result.error.issues
            .map((err) =>
                err.path.length > 0
                    ? `  - ${err.path.join('.')}: ${err.message}`
                    : `  - ${err.message}`,
            )
            .join('\n');
        throw new ParseError(
            `Invalid LD_SETUP_USER_ATTRIBUTES:\n${errorDetails}\n\n` +
                `See https://docs.lightdash.com/self-host/customize-deployment/environment-variables for details.`,
        );
    }

    return result.data;
};

const groupProjectAccessSetupEntrySchema = z
    .object({
        groupName: z.string().min(1),
        projectName: z.string().min(1).optional(),
        projectUuid: z.string().min(1).optional(),
        role: z.string().min(1),
    })
    .refine((entry) => Boolean(entry.projectName || entry.projectUuid), {
        message: 'Each entry must specify either projectName or projectUuid',
    });

const groupProjectAccessSetupSchema = z
    .array(groupProjectAccessSetupEntrySchema)
    .superRefine((entries, ctx) => {
        const keys = entries.map(
            (e) => `${e.groupName}::${e.projectUuid ?? e.projectName}`,
        );
        const duplicate = keys.find((k, i) => keys.indexOf(k) !== i);
        if (duplicate !== undefined) {
            ctx.addIssue({
                code: 'custom',
                message: `Duplicate group/project pair "${duplicate}" in LD_SETUP_GROUP_PROJECT_ACCESS`,
            });
        }
    });

export const getGroupProjectAccessSetupConfig = ():
    | GroupProjectAccessSetupEntry[]
    | undefined => {
    const raw = process.env.LD_SETUP_GROUP_PROJECT_ACCESS;
    if (!raw) return undefined;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (e) {
        throw new ParseError(
            `Failed to parse LD_SETUP_GROUP_PROJECT_ACCESS: ${getErrorMessage(
                e,
            )}`,
        );
    }

    if (Array.isArray(parsed) && parsed.length === 0) {
        return undefined;
    }

    const result = groupProjectAccessSetupSchema.safeParse(parsed);
    if (!result.success) {
        const errorDetails = result.error.issues
            .map((err) =>
                err.path.length > 0
                    ? `  - ${err.path.join('.')}: ${err.message}`
                    : `  - ${err.message}`,
            )
            .join('\n');
        throw new ParseError(
            `Invalid LD_SETUP_GROUP_PROJECT_ACCESS:\n${errorDetails}\n\n` +
                `See https://docs.lightdash.com/self-host/customize-deployment/environment-variables for details.`,
        );
    }

    return result.data as GroupProjectAccessSetupEntry[];
};

const getInitialSetupConfig = (): LightdashConfig['initialSetup'] => {
    const parseCompute = (): CreateDatabricksCredentials['compute'] => {
        // This is a stringified array of objects, in JSON format
        // If format is not correct, it will throw an error
        const compute = process.env.LD_SETUP_PROJECT_COMPUTE;
        if (!compute) return undefined;
        return JSON.parse(compute) as CreateDatabricksCredentials['compute'];
    };

    try {
        if (!process.env.LD_SETUP_ADMIN_EMAIL) return undefined;

        // Build project list: either from LD_SETUP_PROJECTS or legacy single-project env vars
        const multiProjectConfig = getMultiProjectSetupConfig();
        let projects: MultiProjectSetupEntry[];

        if (multiProjectConfig) {
            projects = multiProjectConfig;
        } else {
            const projectPat = process.env.LD_SETUP_PROJECT_PAT;
            if (!projectPat) {
                throw new ParameterError(
                    `LD_SETUP_PROJECT_PAT is required for initial setup. Set LD_SETUP_PROJECT_PAT for single-project setup, or use LD_SETUP_PROJECTS for multi-project setup.`,
                    { variant: 'ApiToken' },
                );
            }

            projects = [
                {
                    name: process.env.LD_SETUP_PROJECT_NAME!,
                    warehouseConnection: {
                        type: WarehouseTypes.DATABRICKS,
                        catalog: process.env.LD_SETUP_PROJECT_CATALOG,
                        database: process.env.LD_SETUP_PROJECT_SCHEMA!,
                        serverHostName: process.env.LD_SETUP_PROJECT_HOST!,
                        httpPath: process.env.LD_SETUP_PROJECT_HTTP_PATH!,
                        personalAccessToken: projectPat,
                        requireUserCredentials: undefined,
                        startOfWeek: process.env.LD_SETUP_START_OF_WEEK
                            ? parseWeekDay(process.env.LD_SETUP_START_OF_WEEK)
                            : undefined,
                        compute: parseCompute(),
                    },
                    dbtConnection: {
                        type: DbtProjectType.GITHUB,
                        authorization_method: 'personal_access_token',
                        personal_access_token: process.env.LD_SETUP_GITHUB_PAT!,
                        repository: process.env.LD_SETUP_GITHUB_REPOSITORY!,
                        branch: process.env.LD_SETUP_GITHUB_BRANCH!,
                        project_sub_path:
                            process.env.LD_SETUP_GITHUB_PATH || '/',
                        host_domain: undefined,
                    },
                    dbtVersion:
                        parseEnum<SupportedDbtVersions>(
                            process.env.LD_SETUP_DBT_VERSION,
                            SupportedDbtVersions,
                        ) || DbtVersionOptionLatest.LATEST,
                },
            ];
        }

        return {
            organization: {
                admin: {
                    name: process.env.LD_SETUP_ADMIN_NAME || 'Admin User',
                    email: process.env.LD_SETUP_ADMIN_EMAIL!,
                },
                emailDomains: getArrayFromCommaSeparatedList(
                    'LD_SETUP_ORGANIZATION_EMAIL_DOMAIN',
                ),
                defaultRole:
                    parseEnum<AllowedEmailDomainsRole>(
                        process.env.LD_SETUP_ORGANIZATION_DEFAULT_ROLE,
                        AllowedEmailDomainsRoles,
                    ) || OrganizationMemberRole.VIEWER,
                name: process.env.LD_SETUP_ORGANIZATION_NAME!,
            },
            // TODO: Does this need validation as well?
            apiKey: process.env.LD_SETUP_ADMIN_API_KEY
                ? {
                      token: process.env.LD_SETUP_ADMIN_API_KEY,
                      expirationTime: parseApiExpiration(
                          'LD_SETUP_API_KEY_EXPIRATION',
                      ),
                  }
                : undefined,
            serviceAccount: isApiValidToken(
                TokenEnvironmentVariable.SERVICE_ACCOUNT,
            )
                ? {
                      token: process.env.LD_SETUP_SERVICE_ACCOUNT_TOKEN!,
                      expirationTime: parseApiExpiration(
                          'LD_SETUP_SERVICE_ACCOUNT_EXPIRATION',
                      ),
                  }
                : undefined,
            projects,
        };
    } catch (e) {
        // If a variable is not set, we will skip the initial setup
        // log an error, but don't throw an error, to avoid blocking the backend.
        //
        // Unless it's related to API tokens, in which case we throw an error to get
        // a proper token. Otherwise, the CLI will not work and the app will be in a state
        // that needs to be recovered.
        if (
            (e instanceof ParseError && e.data.variant === 'ApiToken') ||
            (e instanceof ParameterError && e.data.variant === 'ApiToken')
        ) {
            throw e;
        }

        console.error('Error parsing initial setup config', e);
        return undefined;
    }
};

/**
 * This method is some kind of subset of the initial setup config
 * and it is used to update some of the values on server restart
 */
export const getUpdateSetupConfig = (): LightdashConfig['updateSetup'] => {
    if (
        process.env.LD_SETUP_ADMIN_API_KEY &&
        !process.env.LD_SETUP_ADMIN_EMAIL
    ) {
        throw new ParameterError(
            `LD_SETUP_ADMIN_API_KEY is present, but there is no LD_SETUP_ADMIN_EMAIL to create a PAT for`,
        );
    }

    return {
        organizationUuid: process.env.LD_SETUP_ORGANIZATION_UUID,
        projectUuid: process.env.LD_SETUP_PROJECT_UUID,
        organization: {
            admin: {
                email: process.env.LD_SETUP_ADMIN_EMAIL,
            },
            emailDomains: getArrayFromCommaSeparatedList(
                'LD_SETUP_ORGANIZATION_EMAIL_DOMAIN',
            ),
            defaultRole: parseEnum<AllowedEmailDomainsRole>(
                process.env.LD_SETUP_ORGANIZATION_DEFAULT_ROLE,
                AllowedEmailDomainsRoles,
            ),
        },
        apiKey: {
            token: process.env.LD_SETUP_ADMIN_API_KEY,
            expirationTime: parseApiExpiration('LD_SETUP_API_KEY_EXPIRATION'),
        },
        project: {
            httpPath: process.env.LD_SETUP_PROJECT_HTTP_PATH,
            dbtVersion: parseEnum<SupportedDbtVersions>(
                process.env.LD_SETUP_DBT_VERSION,
                SupportedDbtVersions,
            ),
            personalAccessToken: process.env.LD_SETUP_PROJECT_PAT,
        },
        serviceAccount: isApiValidToken(
            TokenEnvironmentVariable.SERVICE_ACCOUNT,
        )
            ? {
                  token: process.env.LD_SETUP_SERVICE_ACCOUNT_TOKEN!,
                  expirationTime: parseApiExpiration(
                      'LD_SETUP_SERVICE_ACCOUNT_EXPIRATION',
                  ),
              }
            : undefined,
        dbt: {
            personal_access_token: process.env.LD_SETUP_GITHUB_PAT,
        },
        projects: getMultiProjectSetupConfig(),
        userAttributes: getUserAttributesSetupConfig(),
        groupProjectAccess: getGroupProjectAccessSetupConfig(),
        analyticsProject: process.env.LD_SETUP_ANALYTICS_PROJECT === 'true',
        embed: {
            allowAllDashboards:
                process.env.LD_SETUP_EMBED_ALLOW_ALL_DASHBOARDS === 'true',
            secret: process.env.LD_SETUP_EMBED_SECRET,
        },
    };
};

/** GCS does not sign a URL that lasts longer than 7 days. */
const GCS_MAX_EXPIRATION_TIME_SECONDS = 604800;

const parseS3AuthMode = (
    value: string | undefined,
    envVarName = 'S3_AUTH_MODE',
): S3AuthMode => {
    const authMode = value?.trim().toLowerCase();
    if (!authMode || authMode === 'default') {
        return 'default';
    }
    if (authMode === 'gcp_oauth') {
        return 'gcp_oauth';
    }
    throw new ParseError(
        `Invalid ${envVarName}: "${value}". Expected "default" or "gcp_oauth".`,
        {},
    );
};

export const parseBaseS3Config = (): LightdashConfig['s3'] => {
    const endpoint = process.env.S3_ENDPOINT;
    const bucket = process.env.S3_BUCKET;
    const region = process.env.S3_REGION;
    const accessKey = process.env.S3_ACCESS_KEY;
    const secretKey = process.env.S3_SECRET_KEY;
    // Browser-facing S3 endpoint used when minting presigned URLs that the
    // browser will fetch directly (e.g. PUT uploads for app images). In local
    // dev the internal Docker hostname (http://minio:9000) is unreachable from
    // the browser, so set this to http://localhost:9000. In production with
    // real S3 this is typically unnecessary — omit it and the internal endpoint
    // is used for signing, which already resolves publicly.
    const publicEndpoint = process.env.S3_PUBLIC_ENDPOINT || undefined;
    const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === 'true';
    const expirationTime = parseInt(
        process.env.S3_EXPIRATION_TIME || '259200', // 3 days in seconds
        10,
    );
    const useCredentialsFromRaw = getArrayFromCommaSeparatedList(
        'S3_USE_CREDENTIALS_FROM',
    );
    const useCredentialsFrom = useCredentialsFromRaw
        .map((v) => v.trim().toLowerCase())
        .filter((v) => v.length > 0);
    const authMode = parseS3AuthMode(process.env.S3_AUTH_MODE);

    if (!endpoint || !bucket || !region) {
        throw new ParseError(
            'S3-compatible storage is required. Set S3_ENDPOINT, S3_BUCKET and S3_REGION (AWS S3, GCS, MinIO, etc.) - https://docs.lightdash.com/self-host/customize-deployment/environment-variables#s3',
            {},
        );
    }

    // Fail at startup instead of letting the deployment create URLs that
    // GCS rejects when a user opens them.
    if (
        authMode === 'gcp_oauth' &&
        expirationTime > GCS_MAX_EXPIRATION_TIME_SECONDS
    ) {
        throw new ParseError(
            `S3_EXPIRATION_TIME is ${expirationTime} seconds, but Google Cloud Storage signed URLs cannot last longer than ${GCS_MAX_EXPIRATION_TIME_SECONDS} seconds (7 days) when S3_AUTH_MODE is gcp_oauth.`,
            {},
        );
    }

    return {
        endpoint,
        publicEndpoint,
        bucket,
        region,
        accessKey,
        secretKey,
        expirationTime,
        forcePathStyle,
        authMode,
        useCredentialsFrom: useCredentialsFrom.length
            ? useCredentialsFrom
            : undefined,
    };
};

export const parseStaticAssetsS3Config = ():
    | Omit<S3Config, 'expirationTime'>
    | undefined => {
    const bucket = process.env.ASSETS_S3_BUCKET;
    if (!bucket) {
        return undefined;
    }
    const base = parseBaseS3Config();
    if (!base) {
        return undefined;
    }
    return {
        ...base,
        bucket,
        endpoint: process.env.ASSETS_S3_ENDPOINT || base.endpoint,
        region: process.env.ASSETS_S3_REGION || base.region,
        accessKey: process.env.ASSETS_S3_ACCESS_KEY || base.accessKey,
        secretKey: process.env.ASSETS_S3_SECRET_KEY || base.secretKey,
    };
};

// Null means no dedicated bucket: uploads then stay in S3_BUCKET and are
// recorded as exports, so enabling this later never orphans earlier uploads.
export const parseUploadsS3Config = (): LightdashConfig['uploads']['s3'] => {
    const bucket = process.env.UPLOADS_S3_BUCKET;
    const base = parseBaseS3Config();
    if (!bucket || !base) {
        return null;
    }
    return { ...base, bucket };
};

export const parseResultsS3Config = (): LightdashConfig['results']['s3'] => {
    const baseS3Config = parseBaseS3Config();

    if (!baseS3Config) {
        return undefined;
    }

    const {
        endpoint: baseEndpoint,
        bucket: baseBucket,
        region: baseRegion,
        accessKey: baseAccessKey,
        secretKey: baseSecretKey,
        forcePathStyle: baseForcePathStyle,
        authMode: baseAuthMode,
        useCredentialsFrom: baseUseCredentialsFrom,
    } = baseS3Config;

    const bucket =
        process.env.RESULTS_S3_BUCKET ||
        process.env.RESULTS_CACHE_S3_BUCKET || // Deprecated
        baseBucket;
    const region =
        process.env.RESULTS_S3_REGION ||
        process.env.RESULTS_CACHE_S3_REGION || // Deprecated
        baseRegion;
    const accessKey =
        process.env.RESULTS_S3_ACCESS_KEY ||
        process.env.RESULTS_CACHE_S3_ACCESS_KEY || // Deprecated
        baseAccessKey;
    const secretKey =
        process.env.RESULTS_S3_SECRET_KEY ||
        process.env.RESULTS_CACHE_S3_SECRET_KEY || // Deprecated
        baseSecretKey;
    const endpoint = process.env.RESULTS_S3_ENDPOINT || baseEndpoint;
    const resultsForcePathStyle = process.env.RESULTS_S3_FORCE_PATH_STYLE;
    const forcePathStyle = resultsForcePathStyle
        ? resultsForcePathStyle === 'true'
        : baseForcePathStyle;
    // The results bucket can live outside the base object store, such as a
    // customer's own AWS S3 bucket while the rest of the deployment uses GCS
    // through workload identity. Each store then needs its own signing mode.
    const authMode = process.env.RESULTS_S3_AUTH_MODE?.trim()
        ? parseS3AuthMode(
              process.env.RESULTS_S3_AUTH_MODE,
              'RESULTS_S3_AUTH_MODE',
          )
        : baseAuthMode;

    return {
        endpoint,
        forcePathStyle,
        bucket,
        region,
        accessKey,
        secretKey,
        authMode,
        useCredentialsFrom: baseUseCredentialsFrom,
    };
};

export const parsePreAggregateResultsS3Config = ():
    | Omit<S3Config, 'expirationTime'>
    | undefined => {
    const baseS3Config = parseBaseS3Config();

    if (!baseS3Config) {
        return undefined;
    }

    const bucket = process.env.PRE_AGGREGATE_RESULTS_S3_BUCKET;
    const region = process.env.PRE_AGGREGATE_RESULTS_S3_REGION;
    const accessKey = process.env.PRE_AGGREGATE_RESULTS_S3_ACCESS_KEY;
    const secretKey = process.env.PRE_AGGREGATE_RESULTS_S3_SECRET_KEY;

    const hasAnyPreAggregateS3Config =
        bucket || region || accessKey || secretKey;

    if (!hasAnyPreAggregateS3Config) {
        return undefined;
    }

    const {
        endpoint,
        forcePathStyle,
        authMode,
        useCredentialsFrom,
        accessKey: baseAccessKey,
        secretKey: baseSecretKey,
    } = baseS3Config;

    if (!endpoint || !bucket || !region) {
        throw new ParseError(
            'PRE_AGGREGATE_RESULTS_S3_BUCKET, PRE_AGGREGATE_RESULTS_S3_REGION, and S3_ENDPOINT must be set when configuring pre-aggregate result storage.',
            {},
        );
    }

    return {
        endpoint,
        forcePathStyle,
        bucket,
        region,
        accessKey: accessKey || baseAccessKey,
        secretKey: secretKey || baseSecretKey,
        authMode,
        useCredentialsFrom,
    };
};

const parsePreAggregateDuckdbWriteMemoryLimit = (): string => {
    const value =
        process.env.PRE_AGGREGATE_DUCKDB_WRITE_MEMORY_LIMIT ?? '256MB';
    const match = /^(\d+)(MB|GB)$/i.exec(value);
    const amount = Number(match?.[1]);
    const bytesPerUnit = match?.[2].toUpperCase() === 'GB' ? 1e9 : 1e6;
    // DuckDB uses an unsigned 64-bit byte count for memory limits.
    if (!match || amount <= 0 || amount * bytesPerUnit >= 2 ** 64) {
        throw new ParseError(
            'PRE_AGGREGATE_DUCKDB_WRITE_MEMORY_LIMIT must be a positive whole number followed by MB or GB (e.g. 256MB or 1GB) within DuckDB’s memory limit range.',
        );
    }
    return value;
};

export const parseUsageEventsS3Config = (): Omit<
    S3Config,
    'expirationTime'
> | null => {
    const baseS3Config = parseBaseS3Config();

    if (!baseS3Config) {
        return null;
    }

    const {
        endpoint,
        forcePathStyle,
        authMode,
        useCredentialsFrom,
        bucket: baseBucket,
        region: baseRegion,
        accessKey: baseAccessKey,
        secretKey: baseSecretKey,
    } = baseS3Config;

    return {
        endpoint: process.env.USAGE_EVENTS_S3_ENDPOINT || endpoint,
        forcePathStyle,
        bucket: process.env.USAGE_EVENTS_S3_BUCKET || baseBucket,
        region: process.env.USAGE_EVENTS_S3_REGION || baseRegion,
        accessKey: process.env.USAGE_EVENTS_S3_ACCESS_KEY || baseAccessKey,
        secretKey: process.env.USAGE_EVENTS_S3_SECRET_KEY || baseSecretKey,
        authMode,
        useCredentialsFrom,
    };
};

const validateTaskList = (tasks: string[], envVarName: string) => {
    const validTasks: SchedulerTaskName[] = [];
    const invalidTasks: string[] = [];

    for (const task of tasks) {
        if (isSchedulerTaskName(task)) {
            validTasks.push(task as SchedulerTaskName);
        } else {
            invalidTasks.push(task);
        }
    }

    if (invalidTasks.length > 0) {
        console.warn(
            `Invalid scheduler tasks found in ${envVarName} environment variable: ${invalidTasks.join(
                ', ',
            )}. These tasks will be ignored.`,
        );
    }

    return validTasks;
};

const parseAndSanitizeSchedulerTasks = (): Array<SchedulerTaskName> => {
    const includeTasks = getArrayFromCommaSeparatedList(
        'SCHEDULER_INCLUDE_TASKS',
    );
    const excludeTasks = getArrayFromCommaSeparatedList(
        'SCHEDULER_EXCLUDE_TASKS',
    );

    if (includeTasks.length === 0 && excludeTasks.length === 0) {
        return ALL_TASK_NAMES;
    }

    if (includeTasks.length > 0 && excludeTasks.length > 0) {
        throw new ParseError(
            `Cannot set both SCHEDULER_INCLUDE_TASKS and SCHEDULER_EXCLUDE_TASKS environment variables. Please use only one of them.`,
        );
    }

    // Validate include tasks
    const validIncludeTasks = validateTaskList(
        includeTasks,
        'SCHEDULER_INCLUDE_TASKS',
    );

    // Validate exclude tasks
    const validExcludeTasks = validateTaskList(
        excludeTasks,
        'SCHEDULER_EXCLUDE_TASKS',
    );

    // Handle different scenarios
    if (validIncludeTasks.length > 0 && validExcludeTasks.length === 0) {
        return validIncludeTasks;
    }

    if (validIncludeTasks.length === 0 && validExcludeTasks.length > 0) {
        // Only exclude set: include all and exclude the ones from the variable
        return ALL_TASK_NAMES.filter(
            (task) => !validExcludeTasks.includes(task),
        );
    }

    return ALL_TASK_NAMES;
};

// Default-on: streaming is disabled only when the env var is the literal 'false'
const getProviderSupportsStreaming = (envVar: string): boolean =>
    process.env[envVar] !== 'false';

const isEnabledBoolean = (value: string | undefined): boolean =>
    value !== undefined && ['1', 'true'].includes(value.trim().toLowerCase());

// Default-on: disabled by 'false' or '0', ignoring case and surrounding whitespace
const isDisabledBoolean = (value: string | undefined): boolean =>
    value !== undefined && ['0', 'false'].includes(value.trim().toLowerCase());

const getBedrockConfig = (customHeaders: Record<string, string>) => {
    const maxOutputTokens = getIntegerFromEnvironmentVariable(
        'BEDROCK_MAX_OUTPUT_TOKENS',
    );
    if (maxOutputTokens !== undefined && maxOutputTokens < 1) {
        throw new ParseError(
            `Cannot parse environment variable "BEDROCK_MAX_OUTPUT_TOKENS". Value must be a positive integer but BEDROCK_MAX_OUTPUT_TOKENS=${maxOutputTokens}`,
        );
    }
    const baseUrl = process.env.BEDROCK_BASE_URL
        ? normalizeLlmGatewayBaseUrl(
              process.env.BEDROCK_BASE_URL,
              'BEDROCK_BASE_URL',
          )
        : undefined;
    const gateway = {
        baseUrl,
        claudeCodeSkipAuth: isEnabledBoolean(
            process.env.CLAUDE_CODE_SKIP_BEDROCK_AUTH,
        ),
    };

    if (process.env.BEDROCK_API_KEY) {
        return {
            apiKey: process.env.BEDROCK_API_KEY,
            region: process.env.BEDROCK_REGION,
            ...gateway,
            inferenceProfilePrefix:
                process.env.BEDROCK_INFERENCE_PROFILE_PREFIX,
            maxOutputTokens,
            modelName:
                process.env.BEDROCK_MODEL_NAME || DEFAULT_BEDROCK_MODEL_NAME,
            availableModels: getArrayFromCommaSeparatedList(
                'BEDROCK_AVAILABLE_MODELS',
            ),
            customHeaders,
            supportsStreaming: getProviderSupportsStreaming(
                'BEDROCK_SUPPORTS_STREAMING',
            ),
        } as const;
    }
    if (process.env.BEDROCK_ACCESS_KEY_ID) {
        return {
            accessKeyId: process.env.BEDROCK_ACCESS_KEY_ID,
            secretAccessKey: process.env.BEDROCK_SECRET_ACCESS_KEY,
            sessionToken: process.env.BEDROCK_SESSION_TOKEN,
            region: process.env.BEDROCK_REGION,
            ...gateway,
            inferenceProfilePrefix:
                process.env.BEDROCK_INFERENCE_PROFILE_PREFIX,
            maxOutputTokens,
            modelName:
                process.env.BEDROCK_MODEL_NAME || DEFAULT_BEDROCK_MODEL_NAME,
            availableModels: getArrayFromCommaSeparatedList(
                'BEDROCK_AVAILABLE_MODELS',
            ),
            customHeaders,
            supportsStreaming: getProviderSupportsStreaming(
                'BEDROCK_SUPPORTS_STREAMING',
            ),
        } as const;
    }
    if (process.env.BEDROCK_USE_DEFAULT_CREDENTIALS === 'true') {
        return {
            useDefaultCredentials: true as const,
            region: process.env.BEDROCK_REGION,
            ...gateway,
            inferenceProfilePrefix:
                process.env.BEDROCK_INFERENCE_PROFILE_PREFIX,
            maxOutputTokens,
            modelName:
                process.env.BEDROCK_MODEL_NAME || DEFAULT_BEDROCK_MODEL_NAME,
            availableModels: getArrayFromCommaSeparatedList(
                'BEDROCK_AVAILABLE_MODELS',
            ),
            customHeaders,
            supportsStreaming: getProviderSupportsStreaming(
                'BEDROCK_SUPPORTS_STREAMING',
            ),
        } as const;
    }

    if (gateway.baseUrl) {
        throw new ParseError(
            'BEDROCK_BASE_URL requires BEDROCK_API_KEY, BEDROCK_ACCESS_KEY_ID, or BEDROCK_USE_DEFAULT_CREDENTIALS=true for the backend Bedrock provider. CLAUDE_CODE_SKIP_BEDROCK_AUTH only skips credentials for Claude Code.',
            {},
        );
    }

    return undefined;
};

export const getAiConfig = () => ({
    enabled: process.env.AI_COPILOT_ENABLED === 'true',
    debugLoggingEnabled:
        process.env.AI_COPILOT_DEBUG_LOGGING_ENABLED === 'true',
    telemetryEnabled: process.env.AI_COPILOT_TELEMETRY_ENABLED === 'true',
    threadDumpEnabled: process.env.AI_COPILOT_THREAD_DUMP_ENABLED === 'true',
    requiresFeatureFlag:
        process.env.AI_COPILOT_REQUIRES_FEATURE_FLAG === 'true',
    askAiButtonEnabled: process.env.ASK_AI_BUTTON_ENABLED === 'true',
    defaultProvider:
        process.env.AI_DEFAULT_PROVIDER || DEFAULT_DEFAULT_AI_PROVIDER,
    // Which instance-level provider keys are Lightdash's. Set by Lightdash's
    // own infrastructure on Lightdash Cloud deployments that run on Lightdash
    // keys; never set by customers. Everything else — self-hosted installs,
    // dedicated instances configured with a customer's key, org keys entered
    // in the UI — is the customer's, so the default is "none". Only affects
    // the `keyManagement` dimension on AI usage analytics. Unknown names are
    // dropped (with a log) rather than passed through so a typo can't fail
    // schema validation and discard the whole parsed config.
    lightdashManagedProviders: getArrayFromCommaSeparatedList(
        'AI_COPILOT_LIGHTDASH_MANAGED_PROVIDERS',
    ).filter((provider): provider is (typeof AI_PROVIDER_KEYS)[number] => {
        if ((AI_PROVIDER_KEYS as readonly string[]).includes(provider)) {
            return true;
        }
        console.error(
            `Ignoring unknown provider "${provider}" in AI_COPILOT_LIGHTDASH_MANAGED_PROVIDERS`,
        );
        return false;
    }),
    providers: {
        azure: process.env.AZURE_AI_API_KEY
            ? {
                  endpoint: process.env.AZURE_AI_ENDPOINT,
                  apiKey: process.env.AZURE_AI_API_KEY,
                  apiVersion: process.env.AZURE_AI_API_VERSION,
                  deploymentName: process.env.AZURE_AI_DEPLOYMENT_NAME,
                  deploymentSupportsReasoning:
                      process.env.AZURE_AI_DEPLOYMENT_SUPPORTS_REASONING ===
                      'true',
                  reasoningEffort:
                      process.env.AZURE_AI_REASONING_EFFORT || null,
                  useDeploymentBasedUrls:
                      process.env.AZURE_USE_DEPLOYMENT_BASED_URLS !== 'false',
                  useChatCompletions:
                      process.env.AZURE_AI_USE_CHAT_COMPLETIONS === 'true',
                  customHeaders: getProviderCustomHeaders(
                      'AZURE_AI_CUSTOM_HEADERS',
                  ),
                  supportsStreaming: getProviderSupportsStreaming(
                      'AZURE_AI_SUPPORTS_STREAMING',
                  ),
              }
            : undefined,
        openai: process.env.OPENAI_API_KEY
            ? {
                  apiKey: process.env.OPENAI_API_KEY,
                  modelName:
                      process.env.OPENAI_MODEL_NAME ||
                      DEFAULT_OPENAI_MODEL_NAME,
                  baseUrl: process.env.OPENAI_BASE_URL?.trim() || undefined,
                  availableModels: getArrayFromCommaSeparatedList(
                      'OPENAI_AVAILABLE_MODELS',
                  ),
                  useChatCompletions:
                      process.env.OPENAI_USE_CHAT_COMPLETIONS === 'true',
                  customHeaders: getProviderCustomHeaders(
                      'OPENAI_CUSTOM_HEADERS',
                  ),
                  supportsStreaming: getProviderSupportsStreaming(
                      'OPENAI_SUPPORTS_STREAMING',
                  ),
              }
            : undefined,
        anthropic:
            process.env.ANTHROPIC_API_KEY &&
            process.env.ANTHROPIC_API_KEY !== 'undefined'
                ? {
                      apiKey: process.env.ANTHROPIC_API_KEY,
                      modelName:
                          process.env.ANTHROPIC_MODEL_NAME ||
                          DEFAULT_ANTHROPIC_MODEL_NAME,
                      baseUrl: process.env.ANTHROPIC_BASE_URL
                          ? normalizeAnthropicGatewayBaseUrl(
                                process.env.ANTHROPIC_BASE_URL,
                            )
                          : undefined,
                      availableModels: getArrayFromCommaSeparatedList(
                          'ANTHROPIC_AVAILABLE_MODELS',
                      ),
                      customHeaders: getProviderCustomHeaders(
                          'ANTHROPIC_CUSTOM_HEADERS',
                      ),
                      supportsStreaming: getProviderSupportsStreaming(
                          'ANTHROPIC_SUPPORTS_STREAMING',
                      ),
                      supportsContextManagement: !isDisabledBoolean(
                          process.env.ANTHROPIC_SUPPORTS_CONTEXT_MANAGEMENT,
                      ),
                  }
                : undefined,
        google: process.env.GEMINI_API_KEY
            ? {
                  apiKey: process.env.GEMINI_API_KEY,
                  modelName:
                      process.env.GEMINI_MODEL_NAME ||
                      DEFAULT_GOOGLE_MODEL_NAME,
                  baseUrl: process.env.GEMINI_BASE_URL
                      ? normalizeLlmGatewayBaseUrl(
                            process.env.GEMINI_BASE_URL,
                            'GEMINI_BASE_URL',
                        )
                      : undefined,
                  availableModels: getArrayFromCommaSeparatedList(
                      'GEMINI_AVAILABLE_MODELS',
                  ),
                  supportsStreaming: getProviderSupportsStreaming(
                      'GEMINI_SUPPORTS_STREAMING',
                  ),
              }
            : undefined,
        vertex:
            process.env.GOOGLE_VERTEX_API_KEY ||
            process.env.GOOGLE_VERTEX_PROJECT
                ? {
                      auth: process.env.GOOGLE_VERTEX_API_KEY
                          ? {
                                type: 'api-key',
                                apiKey: process.env.GOOGLE_VERTEX_API_KEY,
                            }
                          : {
                                type: 'adc',
                                project: process.env.GOOGLE_VERTEX_PROJECT,
                                location:
                                    process.env.GOOGLE_VERTEX_LOCATION ||
                                    'global',
                            },
                      modelName:
                          process.env.GOOGLE_VERTEX_MODEL_NAME ||
                          DEFAULT_VERTEX_MODEL_NAME,
                      fastModelName:
                          process.env.GOOGLE_VERTEX_FAST_MODEL_NAME ||
                          undefined,
                      supportsStreaming: getProviderSupportsStreaming(
                          'GOOGLE_VERTEX_SUPPORTS_STREAMING',
                      ),
                  }
                : undefined,
        openrouter: process.env.OPENROUTER_API_KEY
            ? {
                  apiKey: process.env.OPENROUTER_API_KEY,
                  modelName:
                      process.env.OPENROUTER_MODEL_NAME ||
                      DEFAULT_OPENROUTER_MODEL_NAME,
                  availableModels: getArrayFromCommaSeparatedList(
                      'OPENROUTER_AVAILABLE_MODELS',
                  ),
                  sortOrder: process.env.OPENROUTER_SORT_ORDER,
                  allowedProviders: getArrayFromCommaSeparatedList(
                      'OPENROUTER_ALLOWED_PROVIDERS',
                  ),
                  providerOrder: getArrayFromCommaSeparatedList(
                      'OPENROUTER_PROVIDER_ORDER',
                  ),
                  customHeaders: getProviderCustomHeaders(
                      'OPENROUTER_CUSTOM_HEADERS',
                  ),
                  supportsStreaming: getProviderSupportsStreaming(
                      'OPENROUTER_SUPPORTS_STREAMING',
                  ),
              }
            : undefined,
        bedrock: getBedrockConfig(
            getProviderCustomHeaders('BEDROCK_CUSTOM_HEADERS'),
        ),
    },
    maxQueryLimit:
        getIntegerFromEnvironmentVariable('AI_COPILOT_MAX_QUERY_LIMIT') ||
        AI_DEFAULT_MAX_QUERY_LIMIT,
    runSqlMaxLimit:
        getIntegerFromEnvironmentVariable('AI_COPILOT_RUN_SQL_MAX_LIMIT') ||
        getIntegerFromEnvironmentVariable('AI_COPILOT_MAX_QUERY_LIMIT') ||
        AI_DEFAULT_MAX_QUERY_LIMIT,
    mcpConnectionTimeoutMs:
        getIntegerFromEnvironmentVariable('AI_COPILOT_MCP_TIMEOUT_MS') ||
        20_000,
    mcpAllowPrivateAddresses:
        process.env.AI_AGENT_MCP_ALLOW_PRIVATE_ADDRESSES === 'true',
    toolDescriptionMaxChars:
        getIntegerFromEnvironmentVariable('AI_TOOL_DESCRIPTION_MAX_CHARS') ??
        DEFAULT_AI_TOOL_DESCRIPTION_MAX_CHARS,
});

export type LoggingConfig = {
    level: LoggingLevel;
    format: LoggingFormat;
    outputs: LoggingOutput[];
    consoleFormat: LoggingFormat | undefined;
    consoleLevel: LoggingLevel | undefined;
    fileFormat: LoggingFormat | undefined;
    fileLevel: LoggingLevel | undefined;
    filePath: string;
    auditActorAsString: boolean;
};

export type MultiProjectSetupEntry = {
    name: string;
    warehouseConnection: CreateWarehouseCredentials;
    dbtConnection: DbtProjectConfig;
    dbtVersion?: DbtVersionOption;
    embed?: {
        secret?: string;
        allowAllDashboards?: boolean;
    };
};

export type LightdashSecrets = {
    readonly active: string;
    readonly fallbacks: readonly string[];
    readonly all: readonly string[];
};

export type MobilePushNotificationsConfig = {
    enabled: boolean;
    bundleId: string;
    teamId: string | undefined;
    sandbox:
        | {
              keyId: string;
              privateKey: string;
          }
        | undefined;
    production:
        | {
              keyId: string;
              privateKey: string;
          }
        | undefined;
    fcm:
        | {
              projectId: string;
              clientEmail: string;
              privateKey: string;
          }
        | undefined;
};

export type MobileAppAssociationConfig = {
    appleTeamId: string;
    appleBundleId: string;
    androidPackageName: string;
    androidCertificateFingerprints: string[];
};

export type AiDecisionProviderConfig = {
    apiKey: string | null;
    model: string;
    timeoutMs: number;
};

const parseDecisionTimeoutMs = (envVar: string): number =>
    Math.max(
        100,
        Math.min(2_000, getIntegerFromEnvironmentVariable(envVar) || 900),
    );

/** `log` scores callers and records bans; only `block` refuses requests. */
export type CreditGreylistMode = 'off' | 'log' | 'block';

const parseCreditGreylistMode = (
    value: string | undefined,
): CreditGreylistMode => (value === 'log' || value === 'block' ? value : 'off');

export type LightdashConfig = {
    /** Always equals `lightdashSecrets.active`; kept for compatibility */
    lightdashSecret: string;
    lightdashSecrets: LightdashSecrets;
    secureCookies: boolean;
    cookieSameSite?: 'lax' | 'none';
    /**
     * The API server polls Docker Hub for the newest published tag so the UI
     * can show an "update available" badge. `LIGHTDASH_DISABLE_UPDATE_CHECK=true`
     * stops every call to hub.docker.com, for deployments with an egress
     * allowlist.
     */
    updateCheck: {
        enabled: boolean;
    };
    security: {
        contentSecurityPolicy: {
            reportOnly: boolean;
            allowedDomains: string[];
            reportUri?: string;
            frameAncestors: string[];
        };
        crossOriginResourceSharingPolicy: {
            enabled: boolean;
            allowedDomains: string[];
        };
        creditGreylist: {
            mode: CreditGreylistMode;
        };
    };
    cookiesMaxAgeHours?: number;
    trustProxy: boolean;
    // Proxies in front of Lightdash that append to X-Forwarded-For, counting the one that connects to it.
    trustProxyHops?: number;
    databaseConnectionUri?: string;
    smtp: SmtpConfig | undefined;
    postmark: PostmarkConfig;
    rudder: RudderConfig;
    mode: LightdashMode;
    demo: {
        /** Projects the demo's project picker offers, in display order */
        projectPickerProjectUuids: string[];
    };
    mobile: HealthState['mobile'];
    mobilePushNotifications: MobilePushNotificationsConfig;
    mobileAppAssociation: MobileAppAssociationConfig;
    mobileAppStores: {
        appStoreUrl: string;
        googlePlayUrl: string;
    };
    license: {
        licenseKey: string | null;
        licenseCertificate: string | null;
    };
    roadmap: {
        baseUrl: string;
    };
    sentry: SentryConfig;
    auth: AuthConfig;
    pylon: PylonConfig;
    headway: HeadwayConfig;
    carto: {
        apiKey: string | null;
    };
    siteUrl: string;
    staticIp: string;
    signupUrl: string | undefined;
    helpMenuUrl: string | undefined;
    lightdashCloudInstance: string | undefined;
    openaiAppsChallengeToken: string | undefined;
    k8s: {
        nodeName: string | undefined;
        podName: string | undefined;
        podNamespace: string | undefined;
    };
    prometheus: {
        enabled: boolean;
        port: string | number;
        path: string;
        prefix?: string;
        gcDurationBuckets?: number[];
        eventLoopMonitoringPrecision?: number;
        labels?: Object;
        eventMetricsEnabled: boolean;
        eventMetricsConfigPath?: string;
        allQueryMetricsEnabled: boolean;
        extendedMetricsEnabled: boolean;
        httpMetricsEnabled: boolean;
    };
    queryPhaseMetrics: {
        projectUuids: string[];
    };
    dbt: {
        environmentVariableAllowlist: string[];
        sourceFetchConcurrency: number | undefined;
        sourceFetchDiskBudgetBytes: number | undefined;
        sourceFetchDiskPerSourceBytes: number;
    };
    database: {
        connectionUri: string | undefined;
        maxConnections: number | undefined;
        minConnections: number | undefined;
        acquireConnectionTimeout: number | undefined;
        readinessProbeTtlMs: number;
        allowMissingMigrations: boolean;
        logTransactionRollbacks: boolean;
        slowTransactionThresholdMs: number | null;
    };
    allowMultiOrgs: boolean;
    signupMode: SignupMode;
    // Sign-ups that may start per hour; 0 turns a limit off
    signupRateLimits: {
        maxPerDomainPerHour: number;
        maxPerInstancePerHour: number;
    };
    maxPayloadSize: string;
    httpServer: {
        keepAliveTimeoutMs: number;
        responseCompressionEnabled: boolean;
    };
    query: {
        maxLimit: number;
        defaultLimit: number;
        underlyingDataMaxDimensions: number;
        csvCellsLimit: number;
        csvMaxLimit: number;
        timezone: string | undefined;
        maxPageSize: number;
        retryQueryOnTransientErrors: boolean;
        enableTimezoneSupport: boolean | undefined;
        exploreSummaryProjectionMinStoredBytesPerExplore: number;
    };
    pivotTable: {
        maxColumnLimit: number;
    };
    enableImprovedExcelDates: boolean;
    dashboard: {
        maxTilesPerTab: number;
        maxTabsPerDashboard: number;
        maxConcurrentTileQueries: number | null;
        disableSentryTracking: boolean;
    };
    // This is the override color palette for the organization
    // TODO: allow override for dark theme
    appearance: {
        overrideColorPalette?: string[];
        overrideColorPaletteName?: string;
    };
    s3?: S3Config;
    headlessBrowser: HeadlessBrowserConfig;
    results: {
        /** @deprecated When set, forces results caching on or off for every project. */
        cacheEnabled: boolean | null;
        cacheStateTimeSeconds: number;
        s3?: Omit<S3Config, 'expirationTime'>;
    };
    staticAssets: { s3?: Omit<S3Config, 'expirationTime'> };
    uploads: { s3: S3Config | null };
    natsWorker: {
        enabled: boolean;
        url: string | undefined;
        workerConcurrency: number;
        queueTimeoutMs: number;
    };
    slack?: SlackConfig;
    brandfetch?: {
        apiKey: string;
    };
    scheduler: {
        enabled: boolean;
        concurrency: number;
        // Maximum delivery schedules processed concurrently within one daily generation job.
        dailyJobGenerationConcurrency: number;
        pollInterval: number;
        jobTimeout: number;
        queryPollingTimeout: number;
        screenshotTimeout?: number;
        shutdownTimeout: number;
        stuckJobCheckBatchSize: number;
        tasks: Array<SchedulerTaskName>;
        quiesce: {
            pollInterval: number;
            gracePeriod: number;
            resumeJitter: number;
            resumeRampPeriod: number;
        };
        queryHistory: {
            cleanup: {
                enabled: boolean;
                retentionDays: number;
                batchSize: number;
                delayMs: number;
                maxBatches: number;
                schedule: string;
            };
        };
        scimRequestLogs: {
            cleanup: {
                enabled: boolean;
                retentionDays: number;
                batchSize: number;
                delayMs: number;
                maxBatches: number;
            };
        };
        appStateHistory: {
            cleanup: {
                enabled: boolean;
                retentionDays: number;
                keepVersions: number;
                batchSize: number;
                delayMs: number;
                maxBatches: number;
            };
        };
    };
    persistentDownloadUrls: {
        enabled: boolean;
        expirationSeconds: number;
        expirationSecondsEmail: number | undefined;
        expirationSecondsSlack: number | undefined;
        expirationSecondsMsTeams: number | undefined;
    };
    extendedUsageAnalytics: {
        enabled: boolean;
    };
    logging: LoggingConfig;
    ai: {
        agentResultIdentityCheckEnabled: boolean;
        copilot: AiCopilotConfigSchemaType;
        decisions: AiDecisionProviderConfig;
        analyticsProjectUuid?: string;
        analyticsDashboardUuid?: string;
        promptInputRequestClassifier: {
            enabled: boolean;
        };
    };
    embedding: {
        allowAll: {
            dashboards: boolean;
            charts: boolean;
            apps: boolean;
        };
        events?: {
            enabled: boolean;
            rateLimiting: {
                maxEventsPerWindow: number;
                windowDurationMs: number;
            };
            allowedOrigins: string[];
            enablePostMessage: boolean;
        };
    };
    athenaWarehouseIamRoleAuth: {
        enabled: boolean;
    };
    saveCredentialsForm: {
        enabled: boolean;
    };
    github: {
        appName: string;
        redirectDomain: string;
    };
    gitlab: {
        clientId: string | undefined;
        clientSecret: string | undefined;
        redirectDomain: string;
    };
    liveSources: {
        posthog: {
            /** A registered client ID, or the URL of a client metadata document. */
            oauthClientId: string | undefined;
            oauthClientSecret: string | undefined;
        };
        linkedinAds: {
            oauthClientId: string | undefined;
            oauthClientSecret: string | undefined;
        };
        /** The consumer key and secret of a Salesforce Connected App. */
        salesforce: {
            oauthClientId: string | undefined;
            oauthClientSecret: string | undefined;
        };
    };
    contentAsCode: {
        maxDownloads: number;
    };
    microsoftTeams: {
        enabled: boolean;
    };
    googleCloudPlatform: {
        projectId?: string;
    };
    managedAgent: {
        schedule: string;
        sessionTimeoutMs: number;
        maxSteps: number;
        validatedModels: AutopilotValidatedModel[];
    };
    aiWriteback: {
        /**
         * @deprecated Writeback runs on the shared data-apps Anthropic
         * credentials (`ANTHROPIC_API_KEY`). Only read when those are unset, so
         * instances still setting the writeback-specific key keep working.
         */
        legacyAnthropicApiKey: string | null;
    };

    initialSetup?: {
        organization: {
            admin: {
                email: string;
                name: string;
            };
            emailDomains: string[];
            name: string;
            defaultRole: AllowedEmailDomainsRole;
        };
        apiKey?: {
            token: string;
            expirationTime: Date | null;
        };
        serviceAccount?: {
            token: string;
            expirationTime: Date | null;
        };
        projects: MultiProjectSetupEntry[];
    };
    updateSetup?: {
        organizationUuid?: string;
        projectUuid?: string;
        organization?: {
            admin: {
                email?: string;
            };
            emailDomains: string[];
            defaultRole?: AllowedEmailDomainsRole;
        };
        apiKey: {
            token?: string;
            expirationTime: Date | null;
        };
        dbt: {
            personal_access_token?: string;
        };
        project: {
            httpPath?: CreateDatabricksCredentials['httpPath'];
            dbtVersion?: DbtVersionOption;
            personalAccessToken?: CreateDatabricksCredentials['personalAccessToken'];
        };
        projects?: MultiProjectSetupEntry[];
        userAttributes?: UserAttributeSetupEntry[];
        groupProjectAccess?: GroupProjectAccessSetupEntry[];
        /** Create the usage analytics project on startup when it is missing. */
        analyticsProject?: boolean;
        serviceAccount?: {
            token: string;
            expirationTime: Date | null;
        };
        embed?: {
            allowAllDashboards?: boolean;
            secret?: string;
        };
    };
    mcp: {
        enabled: boolean;
        runSqlMaxLimit: number;
    };
    customRoles: {
        enabled: boolean;
    };
    analyticsEmbedSecret?: string;

    funnelBuilder: {
        enabled: boolean;
    };
    softDelete: {
        enabled: boolean;
        retentionDays: number;
    };
    pgWire: {
        /** TCP port the Postgres wire protocol server listens on. `undefined`
         * disables the feature. */
        port: number | undefined;
        /** Hostname clients should use to reach the pgwire server. Display-only
         * override; falls back to the site URL hostname. */
        host: string | undefined;
        ssl: {
            /** `require` (default): the server terminates TLS itself and
             * rejects plaintext connections before ever requesting a password.
             * `disabled`: explicit opt-out for local dev or behind a pg-aware
             * TLS-terminating proxy — credentials cross the network in
             * plaintext. */
            mode: 'require' | 'disabled';
            /** Path to the PEM server certificate (leaf first, then chain). */
            certPath: string | undefined;
            /** Path to the PEM private key. */
            keyPath: string | undefined;
        };
    };
    dashboardComments: {
        enabled: boolean;
    };
    mergeQueryAuthoring: {
        enabled: boolean;
    };
    preAggregates: {
        enabled: boolean;
        parquetEnabled: boolean;
        materializationMaxRows: number | null;
        /** Max memory DuckDB can use for caching parquet data and query intermediates on the shared query instance (e.g. '256MB', '1GB', '2GB'). Only affects pre-aggregate reads, not materializations which use isolated instances. */
        duckdbQueryMemoryLimit: string | null;
        duckdbWriteMemoryLimit: string;
        /** How long the scheduler polls a materialization query before giving up, in ms. */
        materializationTimeout: number;
        s3?: Omit<S3Config, 'expirationTime'>;
    };
    externalSources: {
        /** Upload cap for external source files (CSV). Stored in the pre-aggregates bucket. */
        maxFileSizeBytes: number;
        maxRows: number;
        maxOrganizationBytes: number;
        maxConcurrentIngestsPerOrganization: number;
        maxConcurrentDuckdbQueriesPerOrganization: number;
        /** How long a DuckDB query waits for a free per-organization slot before it fails. */
        duckdbQuerySlotWaitTimeoutMs: number;
        /** Per-process cap on concurrent external source DuckDB queries, across organizations. */
        maxConcurrentDuckdbQueries: number;
        googleSheetsBatchRows: number;
        stagedUploadTtlHours: number;
        ingestLeaseMs: number;
        garbageCollectionBatchSize: number;
    };
    warehouseClient: {
        /** DuckLake may use a catalog file or data path on this server. */
        allowDucklakeServerFiles: boolean;
        /** DuckLake storage without stored keys may use this server's cloud identity. */
        allowDucklakeAmbientCredentials: boolean;
        allowRedshiftAmbientCredentials: boolean;
        allowedBigqueryApiEndpointHosts: string[];
        /** Exact origins a Snowflake connection may use as its custom URL. */
        allowedSnowflakeAccessUrlOrigins: string[];
        releaseSshTunnelOnScopeExit: boolean;
        resolveCompileCredentials: boolean;
        resolveDbtCloudPreviewCredentials: boolean;
        resolveTimezonePreviewCredentials: boolean;
        resolveTestAndCompileCredentials: boolean;
    };
    motherduckInstanceCache: {
        enabled: boolean;
        projectUuids: string[];
        idleTtlMs: number;
        maxAgeMs: number;
        maxEntries: number;
        maxConsecutiveFailures: number;
    };
    usageEvents: {
        enabled: boolean;
        flushIntervalMs: number;
        flushBatchSize: number;
        bufferMaxSize: number;
        s3: Omit<S3Config, 'expirationTime'> | null;
    };
    appRuntime: AppRuntimeConfig;
    enabledFeatureFlags: Set<string>;
    disabledFeatureFlags: Set<string>;
    previewFeatureFlags: {
        /**
         * Preview environments only: enables `PREVIEW_ENABLED_FEATURE_FLAGS`
         * by default and exposes the feature-flag management API so QA can toggle
         * flags at runtime. Defaults on in PR mode.
         */
        enabled: boolean;
    };
};

export type SlackConfig = {
    signingSecret?: string;
    clientId?: string;
    clientSecret?: string;
    stateSecret: string;
    appToken?: string;
    port: number;
    socketMode?: boolean;
    channelsCachedTime: number;
    supportUrl: string;
    /*
     This is the setting that controls whether we generate image previews for link shares in Slack
     @default true
    */
    linkShareImagePreviewEnabled: boolean;
};
export type HeadlessBrowserConfig = {
    host?: string;
    port?: string;
    internalLightdashHost: string;
    internalLightdashHostIgnoreHttpsErrors: boolean;
    browserEndpoint: string;
    // Sent when connecting to the browser; carries its access token when one is set
    connectHeaders: Record<string, string>;
    maxScreenshotRetries: number;
    retryBaseDelayMs: number;
    // How long to wait for page content (tiles/charts) to be ready before
    // screenshotting. The browser container's own session timeout (browserless
    // TIMEOUT env) must be >= this value or it becomes the binding limit.
    screenshotTimeoutMs: number;
    // Fixed lifetime of a capture session; one is minted per capture attempt
    captureSessionMaxAgeMs: number;
};
export type S3Config = {
    region: string;
    endpoint: string;
    /**
     * Browser-facing S3 endpoint for presigned URLs that the browser fetches
     * directly (e.g. image uploads via PUT). In local dev with MinIO, the
     * internal endpoint (http://minio:9000) isn't reachable from the browser,
     * so this can be set to http://localhost:9000. In production with real
     * S3/GCS, this is unnecessary since the endpoint is already public.
     */
    publicEndpoint?: string;
    bucket: string;
    expirationTime?: number;
    accessKey?: string;
    secretKey?: string;
    forcePathStyle?: boolean;
    /**
     * Selects how Lightdash authenticates requests. `default` signs requests
     * with SigV4. `gcp_oauth` sends a Google OAuth bearer token instead, which
     * lets Lightdash reach GCS from a workload identity service account
     * without static keys. Set this value with S3_AUTH_MODE. Every storage
     * configuration shares it, except the results cache, which
     * RESULTS_S3_AUTH_MODE can override.
     */
    authMode?: S3AuthMode;
    /**
     * Ordered list of credential sources to use for AWS SDK credential resolution.
     * Comma-separated env var S3_USE_CREDENTIALS_FROM -> ["env","token_file","ini","container_metadata","instance_metadata"], etc.
     */
    useCredentialsFrom?: string[];
};
export type AppRuntimeConfig = {
    /** Coding agent invoked by the data-app generation pipeline. */
    dataAppCodingAgent: 'claude' | 'codex';
    dataAppGatewayBaseUrls: {
        anthropic: string | null;
        bedrock: string | null;
        openai: string | null;
    };
    lightdashOrigin: string;
    cdnOrigin: string | null;
    /**
     * Origin where data-app preview iframes are served, distinct from the
     * Lightdash app origin (e.g., `https://acme.lightdash.app`). When null,
     * previews are served same-origin — dev / pre-cutover behavior. The
     * host filter rejects requests on this hostname unless the path matches
     * the preview-router prefix.
     */
    previewOrigin: string | null;
    /**
     * Additional origins allowed in the preview iframe CSP for style-src
     * and font-src directives. Parsed from a comma-separated env var
     * (e.g. `https://fonts.googleapis.com,https://fonts.gstatic.com`).
     */
    cspAllowedOrigins: string[];
    /**
     * Origins allowed to frame a data app outside JWT embeds: the
     * `APP_RUNTIME_FRAME_ANCESTORS` list plus this instance's own origins.
     * Empty keeps the embed allowlist.
     */
    frameAncestors: string[];
    s3: S3Config | null;
    e2bApiKey: string | null;
    e2bTemplateName: string;
    /**
     * Tag identifying which build of `e2bTemplateName` to launch sandboxes
     * from. Composed into `name:tag` for `Sandbox.create`. Empty string falls
     * back to E2B's implicit `default` tag — used as a transition state for
     * deployments that haven't picked up a version-tagged build yet.
     */
    e2bTemplateTag: string;
    /**
     * Separate template name+tag for the AI writeback sandbox. Decoupled from
     * the data-app template so operators can pin or roll back the writeback
     * image independently (e.g. roll back writeback without disturbing data
     * apps). Defaults match the release workflow's build target.
     */
    e2bAiWritebackTemplateName: string;
    e2bAiWritebackTemplateTag: string;
    /**
     * Which sandbox backend the data-app pipeline launches sandboxes on.
     * `e2b` keeps today's hosted path; `docker` runs a plain local container
     * (dev / self-host testbed — see docs/sandbox-runtime.md);
     * `lambda-microvm` runs AWS Lambda MicroVMs (native suspend/resume);
     * `azure-sandboxes` runs Azure Container Apps Sandboxes (native
     * suspend/resume — the Azure analog of E2B / Lambda MicroVMs);
     * `gcp-cloud-run` runs Google Cloud Run Sandboxes behind a gateway service
     * deployed with `--sandbox-launcher` (object-store snapshots, like Docker).
     * Later: kubernetes | ecs | microsandbox.
     */
    sandboxProvider:
        | 'e2b'
        | 'docker'
        | 'lambda-microvm'
        | 'azure-sandboxes'
        | 'gcp-cloud-run';
    /**
     * OCI image the `docker` sandbox provider launches data-app containers
     * from. Built locally from sandboxes/data-apps (e.g. `lightdash-sandbox:local`).
     */
    sandboxDockerImage: string;
    /**
     * OCI image the `docker` sandbox provider launches AI writeback containers
     * from. Decoupled from the data-app image (different toolchain: dbt venvs +
     * Lightdash CLI + Claude Code) — the Docker analog of the separate E2B
     * writeback template. Built locally from sandboxes/ai-writeback (e.g.
     * `lightdash-ai-writeback:local`).
     */
    sandboxAiWritebackDockerImage: string;
    /**
     * OCI image the `docker` sandbox provider launches python query runners
     * from. Built locally from sandboxes/python-runner (e.g.
     * `lightdash-python-runner:local`).
     */
    sandboxPythonDockerImage: string;
    /** E2B template name+tag for the python query runner sandbox. */
    e2bPythonTemplateName: string;
    e2bPythonTemplateTag: string;
    /** OCI image used by managed project onboarding with the Docker provider. */
    /**
     * How long a *running* sandbox can be idle before the backend suspends it.
     * Feeds the native-pause provider's own idle policy (Lambda MicroVMs'
     * AWS-side auto-suspend); ignored by E2B (which has its own timeout) and
     * Docker. Defaults to 30 minutes.
     */
    sandboxIdleTimeoutMs: number;
    /**
     * How long a *suspended* sandbox snapshot is kept (resumable) before it is
     * reclaimed. Feeds the native-pause provider's idle policy (Lambda MicroVMs'
     * AWS-side auto-terminate). Defaults to 7 days.
     */
    sandboxSnapshotRetentionMs: number;
    /**
     * Static config the `lambda-microvm` sandbox provider needs (region, IAM
     * execution role, network connectors, idle policy). Idle/suspended durations
     * are derived from `sandboxIdleTimeoutMs`/`sandboxSnapshotRetentionMs` so the
     * AWS-side `idlePolicy` (auto-suspend / auto-terminate) governs idle expiry.
     * Always populated (with defaults); only read when the provider is
     * `lambda-microvm`.
     */
    lambdaMicroVm: {
        region: string;
        executionRoleArn: string | null;
        ingressConnectorArn: string;
        egressConnectorArn: string;
        maxIdleDurationSeconds: number;
        suspendedDurationSeconds: number;
    };
    /**
     * Lambda MicroVM image ARN the data-app pipeline runs from (the
     * `lambda-microvm` analog of the Docker data-app image).
     * Built out-of-band by the image pipeline (see sandboxes/). Required only
     * when `sandboxProvider === 'lambda-microvm'`.
     */
    lambdaMicroVmDataAppImageArn: string | null;
    /**
     * Lambda MicroVM image ARN the AI writeback pipeline runs from (decoupled
     * from the data-app image, mirroring the split Docker images).
     * Required only when `sandboxProvider === 'lambda-microvm'`.
     */
    lambdaMicroVmAiWritebackImageArn: string | null;
    /**
     * Shared config for the `azure-sandboxes` provider (subscription / resource
     * group / region + ADC data-plane API version, Entra token scope, and sandbox
     * resource tier). The per-feature sandbox group + disk image are separate
     * fields below. Always populated (with defaults); `subscriptionId`/`resourceGroup`
     * are only required when the provider is `azure-sandboxes`.
     */
    azureSandboxes: {
        subscriptionId: string | null;
        resourceGroup: string | null;
        region: string;
        apiVersion: string;
        tokenScope: string;
        resourceTier: string;
    };
    /**
     * Sandbox group the data-app pipeline runs sandboxes in (one group + disk
     * image per feature, mirroring the split Docker images / Lambda ARNs).
     * Required only when `sandboxProvider === 'azure-sandboxes'`.
     */
    azureSandboxesDataAppGroup: string | null;
    /** Disk image **id** (UUID assigned at registration) the data-app pipeline
     * launches from — passed as `sourcesRef.diskImage.id`. Required only when
     * `azure-sandboxes`. */
    azureSandboxesDataAppDiskImage: string | null;
    /**
     * Sandbox group the AI writeback pipeline runs sandboxes in (decoupled from
     * the data-app group). Required only when `sandboxProvider === 'azure-sandboxes'`.
     */
    azureSandboxesAiWritebackGroup: string | null;
    /** Disk image the AI writeback pipeline launches (decoupled from the data-app
     * image). Required only when `azure-sandboxes`. */
    azureSandboxesAiWritebackDiskImage: string | null;
    /**
     * Sandbox group python query nodes run one-shot sandboxes in (decoupled from
     * the data-app/writeback groups). Required only when `sandboxProvider === 'azure-sandboxes'`.
     */
    azureSandboxesPythonGroup: string | null;
    /** Disk image the python runner launches (built from `sandboxes/python-runner`).
     * Required only when `azure-sandboxes`. */
    azureSandboxesPythonDiskImage: string | null;
    /**
     * Config for the `gcp-cloud-run` provider: URL + shared secret of the
     * sandbox gateway Cloud Run service (deployed with `--sandbox-launcher`,
     * data-app toolchain image baked in). Required only when
     * `sandboxProvider === 'gcp-cloud-run'`.
     */
    gcpCloudRun: {
        sandboxUrl: string | null;
        sandboxSecret: string | null;
    };
    /**
     * Config for python query nodes on `gcp-cloud-run`: URL + shared secret of
     * a separate gateway service (python-runner image baked in). Required only
     * when `sandboxProvider === 'gcp-cloud-run'` and python nodes run.
     */
    gcpCloudRunPython: {
        sandboxUrl: string | null;
        sandboxSecret: string | null;
    };
    /** E2B template used by managed project onboarding. */
    /**
     * Claude Code OpenTelemetry tracing for data-app builds. When enabled, the
     * `claude` CLI in the sandbox exports OTLP traces (a span per LLM request /
     * tool call) to `endpoint`, nested under the backend's `DataApp.generate`
     * parent span. The endpoint/protocol/interval are generic OTLP settings;
     * `auth` selects how export headers are minted (see `gcpOtelAuth.ts`).
     */
    otel: DataAppOtelConfig;
    /**
     * NPM registry hosts added to the sandbox egress allowlist when a version
     * has a custom dependency set (`app_versions.dependencies` non-null).
     * Template-only builds never gain these hosts. Comma-separated env var
     * `LIGHTDASH_APP_DEPENDENCY_REGISTRY_HOSTS`; defaults to the public npm
     * registry.
     */
    dependencyRegistryHosts: string[];
    /**
     * Timeout in milliseconds for the `pnpm install` step that runs before the
     * Vite build when a version has custom dependencies. Defaults to 2 minutes.
     */
    dependencyInstallTimeoutMs: number;
    /**
     * Minimum age (in days) a declared custom dependency's resolved version
     * must have since publication, checked against npm registry metadata at
     * upload time. Guards against freshly-published (potentially compromised)
     * versions. Env var `LIGHTDASH_APP_DEPENDENCY_MIN_RELEASE_AGE_DAYS`.
     *
     * `0` (default) disables the check — deliberately off, matching the rest
     * of the custom-dependencies feature, since enabling it adds registry
     * round-trips and can block legitimate recent releases. When you do turn
     * it on, `3` is a sensible starting point: it mirrors this repo's own
     * `minimum-release-age=3d` npm policy.
     */
    dependencyMinReleaseAgeDays: number;
    /**
     * When true, every resolved package in a custom-dependency upload's
     * lockfile (direct + transitive) is checked against the OSV
     * malicious-packages feed at upload time; known-malicious versions are
     * rejected. Only runs for uploads that already passed the custom-deps
     * gates, so orgs not using custom deps are unaffected.
     *
     * Env var `LIGHTDASH_APP_DEPENDENCY_MALWARE_CHECK_ENABLED`; defaults to
     * `true`. It is precise (matches only OSV `MAL-` advisories, so
     * near-zero false positives), which is why it is the one dependency guard
     * that defaults on. The check FAILS CLOSED — if OSV can't be reached the
     * upload is rejected — so an instance whose backend has no egress to
     * `api.osv.dev` (air-gapped, or during an OSV outage) must set this to
     * `false` to keep uploading custom-dependency apps.
     */
    dependencyMalwareCheckEnabled: boolean;
    /**
     * When false, app generation never runs chart sample queries, so no
     * warehouse row values are sent to the sandbox or the LLM — the per-chart
     * "include sample data" opt-in is disabled instance-wide and hidden in
     * the UI. Env var `LIGHTDASH_APP_SAMPLE_DATA_ENABLED`; defaults to `true`.
     */
    sampleDataEnabled: boolean;
    /**
     * When false, nothing may capture an image of a running data app or attach
     * a file to a build anywhere on the instance: the prompt-bar screenshot
     * button, file attachments sent to the coding agent, manual and automatic
     * thumbnails, and the Slack build-outcome image are all disabled and
     * hidden. This is the ceiling for the per-org "allow screenshots and
     * attachments" setting — an org can turn captures off, never back on past
     * it. Env var `LIGHTDASH_APP_CAPTURES_ENABLED`; defaults to `true`.
     */
    capturesEnabled: boolean;
    /** Instance-wide hostname@CIDR exceptions for external connections only. */
    externalConnectionAllowedPrivateHostCidrs: AllowedPrivateHostCidrs;
    chartRegistry: {
        /** null disables the chart type library entirely */
        url: string | null;
        /**
         * Dev-only: allow http and private addresses and skip connection
         * pinning, for a local fixture registry. Implies allowPrivateHosts.
         */
        allowInsecure: boolean;
        /** Full Authorization header value (e.g. "Basic ..." or "Bearer ...") sent with every registry request; null sends none */
        authorizationHeader: string | null;
        /**
         * Allow a registry on a private/internal address (a self-hosted
         * mirror behind the customer's firewall). Transport stays https-only
         * and the connection stays pinned to the resolved address.
         */
        allowPrivateHosts: boolean;
        /** which index the client reads: stable (index.json) or next (index-next.json, includes beta charts) */
        channel: 'stable' | 'next';
    };
};

export type DataAppOtelConfig = {
    enabled: boolean;
    /** OTLP collector endpoint the sandbox exports traces to. */
    endpoint: string;
    /** OTEL_EXPORTER_OTLP_PROTOCOL value (e.g. `http/protobuf`, `grpc`). */
    protocol: string;
    /** OTEL_TRACES_EXPORT_INTERVAL (ms) — short so spans flush before teardown. */
    exportIntervalMs: number;
    /**
     * How OTLP export auth headers are resolved per build. `none` exports with
     * no auth headers; `gcp` mints a fresh bearer token at execute time. Keep
     * provider-specific behaviour out of this config — it only selects a path.
     */
    auth: DataAppOtelAuthConfig;
};

export type DataAppOtelAuthConfig =
    | { type: 'none' }
    | { type: 'gcp'; quotaProjectId: string | null };

type PylonConfig = {
    appId: string;
    identityVerificationSecret?: string;
};

type HeadwayConfig = {
    enabled: boolean;
};

export type RudderConfig = {
    writeKey: string | undefined;
    dataPlaneUrl: string | undefined;
};

type JwtKeySetConfig = {
    /**
     * Path or content of the x509 pem-encoded public key certificate for use as part of
     * private_key_jwt token auth,
     */
    x509PublicKeyCertPath: string | undefined;
    x509PublicKeyCert: string | undefined;

    /**
     * Path or content of the private key file used as part of private_key_jwt. Must be a
     * valid key for x509PublicKeyCert[Path] defined above.
     */
    privateKeyFilePath: string | undefined;
    privateKeyFile: string | undefined;
};

export type AuthAzureADConfig = {
    oauth2ClientId: string | undefined;
    oauth2ClientSecret: string | undefined;
    oauth2TenantId: string | undefined;
    loginPath: string;
    callbackPath: string;

    /**
     * OpenID Connect metadata endpoint, available under the Azure application's
     * Endpoints section.
     *
     * Inferred from the tenantID, if not specified (and the tenantID is available)
     */
    openIdConnectMetadataEndpoint: string | undefined;
} & JwtKeySetConfig;

export type AuthGoogleConfig = {
    oauth2ClientId: string | undefined;
    oauth2ClientSecret: string | undefined;
    loginPath: string;
    callbackPath: string;
    googleDriveApiKey: string | undefined;
    enabled: boolean;
    enableGCloudADC: boolean;
    /**
     * When true, the Google login flow also requests the BigQuery scope so
     * users on BigQuery SSO complete a single consent screen instead of two
     * separate OAuth flows (one for login, one for BigQuery warehouse access).
     * See PROD-7783.
     */
    includeBigqueryScope: boolean;
};

type AuthOktaConfig = {
    oauth2Issuer: string | undefined;
    oauth2ClientId: string | undefined;
    oauth2ClientSecret: string | undefined;
    authorizationServerId: string | undefined;
    extraScopes: string | undefined;
    oktaDomain: string | undefined;
    callbackPath: string;
    loginPath: string;
};

type AuthOneLoginConfig = {
    oauth2Issuer: string | undefined;
    oauth2ClientId: string | undefined;
    oauth2ClientSecret: string | undefined;
    callbackPath: string;
    loginPath: string;
};

type AuthMicrosoftManagedSignInConfig = {
    iosClientId: string | undefined;
    androidClientId: string | undefined;
};

export type AuthTrustedProvisionerAdminEmailDomains =
    | { type: 'any' }
    | { type: 'only'; domains: string[] };

export type AuthTrustedProvisionerConfig = {
    issuer: string;
    audience: string;
    subjects: string[];
    ownerEmailDomain: string | null;
    adminEmailDomains: AuthTrustedProvisionerAdminEmailDomains | null;
};

const parseTrustedProvisionerAdminEmailDomains =
    (): AuthTrustedProvisionerAdminEmailDomains | null => {
        const value =
            process.env.TRUSTED_PROVISIONER_ADMIN_EMAIL_DOMAINS?.trim() ?? '';
        if (value === '*') return { type: 'any' };
        const domains = value
            .split(',')
            .map((domain) => domain.trim().toLowerCase())
            .filter((domain) => domain.length > 0);
        return domains.length > 0 ? { type: 'only', domains } : null;
    };

const parseTrustedProvisionerConfig =
    (): AuthTrustedProvisionerConfig | null => {
        const issuer = process.env.TRUSTED_PROVISIONER_ISSUER?.trim();
        const audience = process.env.TRUSTED_PROVISIONER_AUDIENCE?.trim();
        const ownerEmailDomain =
            process.env.TRUSTED_PROVISIONER_OWNER_EMAIL_DOMAIN?.trim().toLowerCase() ||
            null;
        const adminEmailDomains = parseTrustedProvisionerAdminEmailDomains();
        const subjects = (process.env.TRUSTED_PROVISIONER_SUBJECTS ?? '')
            .split(',')
            .map((subject) => subject.trim())
            .filter((subject) => subject.length > 0);
        if (
            !issuer ||
            !audience ||
            (ownerEmailDomain === null && adminEmailDomains === null) ||
            subjects.length === 0
        ) {
            return null;
        }
        return {
            issuer,
            audience,
            subjects,
            ownerEmailDomain,
            adminEmailDomains,
        };
    };

type AuthOidcConfig = {
    callbackPath: string;
    loginPath: string;
    clientId: string | undefined;
    clientSecret: string | undefined;
    metadataDocumentEndpoint: string | undefined;
    authSigningAlg: string | undefined;
    authMethod: ClientAuthMethod | undefined;
    scopes: string | undefined;
} & JwtKeySetConfig;

type AuthSnowflakeConfig = {
    clientId: string | undefined;
    clientSecret: string | undefined;
    authorizationEndpoint: string | undefined;
    tokenEndpoint: string | undefined;
    callbackPath: string;
    loginPath: string;
};

const parseSnowflakeAiTestAccountUrlOrigin = (): string | null => {
    const value = process.env.SNOWFLAKE_AI_TEST_ACCOUNT_URL_ORIGIN;
    if (!value) return null;
    try {
        if (new URL(value).origin !== value || value.includes('*'))
            throw new Error('Invalid origin');
        return value;
    } catch {
        throw new ParseError(
            'SNOWFLAKE_AI_TEST_ACCOUNT_URL_ORIGIN must be an exact URL origin with no wildcard, trailing slash, path, credentials, query or fragment.',
        );
    }
};

const parseSnowflakeAllowedAccessUrlOrigins = (
    testAccountUrlOrigin: string | null,
): string[] => [
    ...getArrayFromCommaSeparatedList('SNOWFLAKE_ALLOWED_ACCESS_URL_HOSTS').map(
        (value) => {
            const host = value.toLowerCase();
            try {
                if (
                    !host.includes('*') &&
                    new URL(`https://${host}`).hostname === host
                )
                    return `https://${host}`;
            } catch {
                // Reported below
            }
            throw new ParseError(
                'SNOWFLAKE_ALLOWED_ACCESS_URL_HOSTS must be a comma-separated list of host names with no scheme, port, path, credentials or wildcard.',
            );
        },
    ),
    ...(testAccountUrlOrigin === null ? [] : [testAccountUrlOrigin]),
];

type AuthSnowflakeAiConfig = {
    loginPath: string;
    callbackPath: string;
    testAccountUrlOrigin: string | null;
};

type AuthDatabricksConfig = {
    clientId: string | undefined;
    clientSecret: string | undefined;
    authorizationEndpoint: string | undefined;
    tokenEndpoint: string | undefined;
    callbackPath: string;
    loginPath: string;
};

export type AuthConfig = {
    disablePasswordAuthentication: boolean;
    recaptcha?: {
        siteKey: string;
        projectId: string;
        enabled: boolean;
    };
    firstAdminEmail: string | undefined;
    mobileLogin: {
        enabled: boolean;
    };
    /**
     * @deprecated Group Sync is deprecated. https://github.com/lightdash/lightdash/issues/12430
     */
    enableGroupSync: boolean;
    enableOidcLinking: boolean;
    enableOidcToEmailLinking: boolean;
    google: AuthGoogleConfig;
    okta: AuthOktaConfig;
    oneLogin: AuthOneLoginConfig;
    azuread: AuthAzureADConfig;
    microsoftManagedSignIn: AuthMicrosoftManagedSignInConfig;
    trustedProvisioner: AuthTrustedProvisionerConfig | null;
    oidc: AuthOidcConfig;
    snowflake: AuthSnowflakeConfig;
    snowflakeAi: AuthSnowflakeAiConfig;
    databricks: AuthDatabricksConfig;
    pat: {
        enabled: boolean;
        allowedOrgRoles: OrganizationMemberRole[];
        maxExpirationTimeInDays: number | undefined;
    };
    oauthServer?: {
        accessTokenLifetime: number; // in seconds (default = 1 hour)
        refreshTokenLifetime: number; // in seconds (default = 2 weeks)
        mobileRefreshTokenLifetime: number; // in seconds (default = 90 days)
        refreshTokenRotationGrace: number; // in seconds (default = 1 minute)
        dynamicRegistrationLifetime?: number; // in seconds (default = 5 minutes)
        mcpResourceAliases?: string[];
    };
};

export type SmtpConfig = {
    host: string;
    port: number;
    secure: boolean;
    allowInvalidCertificate: boolean;
    useAuth: boolean;
    auth: {
        user: string;
        pass: string | undefined;
        accessToken: string | undefined;
    };
    sender: {
        name: string;
        email: string;
    };
    inlineImageCid: boolean;
};

/**
 * Cloud-only email whitelabelling (see FeatureFlags.EmailWhitelabel).
 *
 * `accountToken` is the Postmark *account*-level API token used to drive the
 * Domains API (create a sender domain, fetch its DKIM + return-path DNS
 * records, trigger verification). Sending itself stays over SMTP; this token is
 * only for provisioning. When it is undefined the feature is unavailable
 * (self-hosted instances that don't own a Postmark account can't self-serve).
 */
export type PostmarkConfig = {
    accountToken: string | undefined;
    /**
     * The default return-path subdomain label Postmark uses for custom
     * return-paths (its CNAME points at `pm.mtasv.net`). Configurable so a
     * customer with an existing `pm-bounces` record can be given a different
     * label.
     */
    returnPathSubdomain: string;
};

const DEFAULT_JOB_TIMEOUT = 1000 * 60 * 10; // 10 minutes
const DEFAULT_SCHEDULER_QUERY_POLLING_TIMEOUT = 1000 * 60 * 5; // 5 minutes
const SCHEDULER_QUERY_POLLING_MAX_SHARE_OF_JOB_TIMEOUT = 0.9;

const parseSchedulerTimeouts = (): {
    jobTimeout: number;
    queryPollingTimeout: number;
} => {
    const rawJobTimeout = process.env.SCHEDULER_JOB_TIMEOUT;
    const jobTimeout = rawJobTimeout
        ? parseInt(rawJobTimeout, 10)
        : DEFAULT_JOB_TIMEOUT;
    if (!Number.isSafeInteger(jobTimeout) || jobTimeout < 1) {
        throw new ParseError(
            `Cannot parse environment variable "SCHEDULER_JOB_TIMEOUT". Value must be a positive integer but SCHEDULER_JOB_TIMEOUT=${rawJobTimeout}`,
        );
    }
    const maxQueryPollingTimeout = Math.max(
        1,
        Math.floor(
            jobTimeout * SCHEDULER_QUERY_POLLING_MAX_SHARE_OF_JOB_TIMEOUT,
        ),
    );
    if (!process.env.SCHEDULER_QUERY_POLLING_TIMEOUT) {
        return {
            jobTimeout,
            queryPollingTimeout: Math.min(
                DEFAULT_SCHEDULER_QUERY_POLLING_TIMEOUT,
                maxQueryPollingTimeout,
            ),
        };
    }
    const queryPollingTimeout = getPositiveIntegerFromEnvironmentVariable(
        'SCHEDULER_QUERY_POLLING_TIMEOUT',
        DEFAULT_SCHEDULER_QUERY_POLLING_TIMEOUT,
        MAX_TIMER_MS,
    );
    if (queryPollingTimeout > maxQueryPollingTimeout) {
        throw new ParseError(
            `Cannot parse environment variable "SCHEDULER_QUERY_POLLING_TIMEOUT". Value must be at most ${maxQueryPollingTimeout} (90% of SCHEDULER_JOB_TIMEOUT=${jobTimeout}) but SCHEDULER_QUERY_POLLING_TIMEOUT=${queryPollingTimeout}`,
        );
    }
    return { jobTimeout, queryPollingTimeout };
};

// 300k rows a night: twice the insert rate of the busiest known instance, so
// retention catches up without one night ever deleting an unbounded amount
const DEFAULT_QUERY_HISTORY_CLEANUP_MAX_BATCHES = 300;
// Must stay below the orchestrator's termination grace period (helm: 90s)
// so the fail_job fallback runs before SIGKILL.
const DEFAULT_SCHEDULER_SHUTDOWN_TIMEOUT = 1000 * 60; // 1 minute
const DEFAULT_SCHEDULER_STUCK_JOB_CHECK_BATCH_SIZE = 1000;

// The official chart type registry (lightdash/lightdash-library, GitHub Pages).
const DEFAULT_CHART_REGISTRY_URL: string | null =
    'https://lightdash.github.io/lightdash-library';

const parseSandboxProvider = (
    value: string | undefined,
): AppRuntimeConfig['sandboxProvider'] => {
    // Normalized so deploy-tooling artifacts (case, stray whitespace) don't
    // crash boot; real typos still throw rather than silently running on e2b.
    const normalized = value?.trim().toLowerCase();
    if (!normalized) return 'e2b';
    if (normalized === 'e2b') return 'e2b';
    if (normalized === 'docker') return 'docker';
    if (normalized === 'lambda-microvm') return 'lambda-microvm';
    if (normalized === 'azure-sandboxes') return 'azure-sandboxes';
    if (normalized === 'gcp-cloud-run') return 'gcp-cloud-run';
    throw new ParseError(
        `Cannot parse environment variable "SANDBOX_PROVIDER". Value must be one of e2b, docker, lambda-microvm, azure-sandboxes, gcp-cloud-run but SANDBOX_PROVIDER=${value}`,
    );
};

const parseDataAppOtelConfig = (): DataAppOtelConfig => {
    const exportIntervalMs = Number(
        process.env.DATA_APP_OTEL_EXPORT_INTERVAL_MS || '1000',
    );
    return {
        enabled: process.env.DATA_APP_OTEL_TRACES_ENABLED === 'true',
        endpoint: process.env.DATA_APP_OTEL_EXPORTER_ENDPOINT || '',
        protocol:
            process.env.DATA_APP_OTEL_EXPORTER_PROTOCOL || 'http/protobuf',
        exportIntervalMs: Number.isFinite(exportIntervalMs)
            ? exportIntervalMs
            : 1000,
        auth:
            process.env.DATA_APP_OTEL_AUTH === 'gcp'
                ? {
                      type: 'gcp',
                      quotaProjectId:
                          process.env.DATA_APP_OTEL_GCP_QUOTA_PROJECT || null,
                  }
                : { type: 'none' },
    };
};

const parseChartRegistryAllowInsecure = (): boolean => {
    const enabled =
        process.env.LIGHTDASH_CHART_REGISTRY_ALLOW_INSECURE === 'true';
    if (enabled) {
        console.warn(
            'SECURITY WARNING: LIGHTDASH_CHART_REGISTRY_ALLOW_INSECURE is enabled. ' +
                'SSRF defenses for chart registry fetches are OFF (http:// and ' +
                'private addresses allowed, IP pinning skipped). Only use this ' +
                'with a local dev fixture. For an internal registry mirror on a ' +
                'private network use LIGHTDASH_CHART_REGISTRY_ALLOW_PRIVATE_HOSTS ' +
                'instead, which keeps https and connection pinning.',
        );
    }
    return enabled;
};

// Host with an optional wildcard subdomain and port: nothing that can end a CSP directive.
const FRAME_ANCESTOR_HOST = /^(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*(:\d+)?$/;

const toHttpOriginOrNull = (value: string): string | null => {
    try {
        const { protocol, host, origin } = new URL(value);
        if (protocol !== 'http:' && protocol !== 'https:') return null;
        return FRAME_ANCESTOR_HOST.test(host) ? origin : null;
    } catch {
        return null;
    }
};

const parseAppFrameAncestors = (siteUrl: string): string[] => {
    const raw = process.env.APP_RUNTIME_FRAME_ANCESTORS;
    const listed = getArrayFromCommaSeparatedList(
        'APP_RUNTIME_FRAME_ANCESTORS',
    );
    if (listed.length === 0) {
        // Set but empty would quietly keep the broad default.
        if (raw && raw.trim().length > 0) {
            throw new ParseError(
                `Cannot parse environment variable "APP_RUNTIME_FRAME_ANCESTORS". It must list at least one origin such as https://app.example.com but got "${raw}"`,
            );
        }
        return [];
    }

    // A path makes browsers refuse the frame, so keep only the origin.
    const listedOrigins = listed.map((value) => {
        const origin = toHttpOriginOrNull(value);
        if (!origin) {
            throw new ParseError(
                `Cannot parse environment variable "APP_RUNTIME_FRAME_ANCESTORS". Each value must be an http(s) origin such as https://app.example.com but got "${value}"`,
            );
        }
        return origin;
    });
    // The host page, and the host scheduled deliveries render it from.
    const instanceOrigins = [
        process.env.APP_RUNTIME_LIGHTDASH_ORIGIN || siteUrl,
        process.env.INTERNAL_LIGHTDASH_HOST || siteUrl,
    ]
        .map(toHttpOriginOrNull)
        .filter((origin): origin is string => origin !== null);

    return [...new Set([...listedOrigins, ...instanceOrigins])];
};

const parseAppRuntimeConfig = (siteUrl: string): AppRuntimeConfig => {
    const dataAppCodingAgent = (() => {
        const value = process.env.APPS_CODING_AGENT?.trim().toLowerCase();
        if (!value || value === 'claude') return 'claude' as const;
        if (value === 'codex') return 'codex' as const;
        throw new ParseError(
            `Cannot parse environment variable "APPS_CODING_AGENT". Value must be one of claude, codex but APPS_CODING_AGENT=${process.env.APPS_CODING_AGENT}`,
        );
    })();
    const appsBucket = process.env.APPS_S3_BUCKET;

    const baseS3Config = parseBaseS3Config();

    let s3: S3Config | null = null;

    if (baseS3Config) {
        const {
            endpoint: baseEndpoint,
            publicEndpoint: basePublicEndpoint,
            bucket: baseBucket,
            region: baseRegion,
            accessKey: baseAccessKey,
            secretKey: baseSecretKey,
            forcePathStyle: baseForcePathStyle,
            authMode: baseAuthMode,
            useCredentialsFrom: baseUseCredentialsFrom,
        } = baseS3Config;

        const bucket = appsBucket || baseBucket;
        const region = process.env.APPS_S3_REGION || baseRegion;
        const accessKey = process.env.APPS_S3_ACCESS_KEY || baseAccessKey;
        const secretKey = process.env.APPS_S3_SECRET_KEY || baseSecretKey;

        s3 = {
            endpoint: baseEndpoint,
            publicEndpoint: basePublicEndpoint,
            forcePathStyle: baseForcePathStyle,
            bucket,
            region,
            accessKey,
            secretKey,
            authMode: baseAuthMode,
            useCredentialsFrom: baseUseCredentialsFrom,
        };
    }

    const sandboxIdleTimeoutMs = process.env.SANDBOX_IDLE_TIMEOUT_MS
        ? parseInt(process.env.SANDBOX_IDLE_TIMEOUT_MS, 10)
        : 30 * 60 * 1000;
    const sandboxSnapshotRetentionMs = process.env.SANDBOX_SNAPSHOT_RETENTION_MS
        ? parseInt(process.env.SANDBOX_SNAPSHOT_RETENTION_MS, 10)
        : 7 * 24 * 60 * 60 * 1000;
    // Lambda MicroVMs run in eu-west-1 (Ireland) — the EU launch region.
    const lambdaMicroVmRegion =
        process.env.LAMBDA_MICROVM_REGION || 'eu-west-1';

    return {
        dataAppCodingAgent,
        dataAppGatewayBaseUrls: {
            anthropic: process.env.DATA_APPS_ANTHROPIC_BASE_URL
                ? normalizeAnthropicGatewayBaseUrl(
                      process.env.DATA_APPS_ANTHROPIC_BASE_URL,
                      'DATA_APPS_ANTHROPIC_BASE_URL',
                  )
                : null,
            bedrock: process.env.DATA_APPS_BEDROCK_BASE_URL
                ? normalizeLlmGatewayBaseUrl(
                      process.env.DATA_APPS_BEDROCK_BASE_URL,
                      'DATA_APPS_BEDROCK_BASE_URL',
                  )
                : null,
            openai: process.env.DATA_APPS_OPENAI_BASE_URL
                ? normalizeLlmGatewayBaseUrl(
                      process.env.DATA_APPS_OPENAI_BASE_URL,
                      'DATA_APPS_OPENAI_BASE_URL',
                  )
                : null,
        },
        lightdashOrigin: process.env.APP_RUNTIME_LIGHTDASH_ORIGIN || siteUrl,
        cdnOrigin: process.env.APP_RUNTIME_CDN_ORIGIN || null,
        previewOrigin: process.env.APP_RUNTIME_PREVIEW_ORIGIN || null,
        cspAllowedOrigins: (process.env.APP_RUNTIME_CSP_ALLOWED_ORIGINS || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        frameAncestors: parseAppFrameAncestors(siteUrl),
        s3,
        e2bApiKey: process.env.E2B_API_KEY || null,
        e2bTemplateName:
            process.env.E2B_TEMPLATE_NAME || 'lightdash/lightdash-data-app',
        // Default to the running Lightdash version so prod always launches
        // sandboxes from the matching template build (the release workflow
        // guarantees this tag exists). Operators can override to roll back
        // or pin during incidents.
        e2bTemplateTag: process.env.E2B_TEMPLATE_TAG ?? (VERSION as string),
        e2bAiWritebackTemplateName:
            process.env.E2B_AI_WRITEBACK_TEMPLATE_NAME ||
            'lightdash-ai-writeback',
        e2bAiWritebackTemplateTag:
            process.env.E2B_AI_WRITEBACK_TEMPLATE_TAG ?? (VERSION as string),
        sandboxProvider: parseSandboxProvider(process.env.SANDBOX_PROVIDER),
        sandboxDockerImage:
            process.env.SANDBOX_DOCKER_IMAGE || 'lightdash-sandbox:local',
        sandboxAiWritebackDockerImage:
            process.env.SANDBOX_AI_WRITEBACK_DOCKER_IMAGE ||
            'lightdash-ai-writeback:local',
        sandboxPythonDockerImage:
            process.env.SANDBOX_PYTHON_DOCKER_IMAGE ||
            'lightdash-python-runner:local',
        e2bPythonTemplateName:
            process.env.E2B_PYTHON_TEMPLATE_NAME || 'lightdash-python-runner',
        e2bPythonTemplateTag:
            process.env.E2B_PYTHON_TEMPLATE_TAG ?? (VERSION as string),
        sandboxIdleTimeoutMs,
        sandboxSnapshotRetentionMs,
        lambdaMicroVm: {
            region: lambdaMicroVmRegion,
            executionRoleArn:
                process.env.LAMBDA_MICROVM_EXECUTION_ROLE_ARN || null,
            // Managed connectors are fixed, region-scoped ARNs (no list op). The
            // open `INTERNET_EGRESS` connector is the MVP egress; a custom VPC
            // connector (egress allowlist) is a later hardening.
            ingressConnectorArn:
                process.env.LAMBDA_MICROVM_INGRESS_CONNECTOR_ARN ||
                `arn:aws:lambda:${lambdaMicroVmRegion}:aws:network-connector:aws-network-connector:ALL_INGRESS`,
            egressConnectorArn:
                process.env.LAMBDA_MICROVM_EGRESS_CONNECTOR_ARN ||
                `arn:aws:lambda:${lambdaMicroVmRegion}:aws:network-connector:aws-network-connector:INTERNET_EGRESS`,
            maxIdleDurationSeconds: Math.floor(sandboxIdleTimeoutMs / 1000),
            suspendedDurationSeconds: Math.floor(
                sandboxSnapshotRetentionMs / 1000,
            ),
        },
        lambdaMicroVmDataAppImageArn:
            process.env.LAMBDA_MICROVM_DATA_APP_IMAGE_ARN || null,
        lambdaMicroVmAiWritebackImageArn:
            process.env.LAMBDA_MICROVM_AI_WRITEBACK_IMAGE_ARN || null,
        azureSandboxes: {
            subscriptionId: process.env.AZURE_SANDBOXES_SUBSCRIPTION_ID || null,
            resourceGroup: process.env.AZURE_SANDBOXES_RESOURCE_GROUP || null,
            region: process.env.AZURE_SANDBOXES_REGION || 'eastus2',
            apiVersion:
                process.env.AZURE_SANDBOXES_API_VERSION || '2026-02-01-preview',
            // AAD resource for the Sandboxes ADC data plane.
            tokenScope:
                process.env.AZURE_SANDBOXES_TOKEN_SCOPE ||
                'https://management.azuredevcompute.io/.default',
            resourceTier: process.env.AZURE_SANDBOXES_RESOURCE_TIER || 'M',
        },
        azureSandboxesDataAppGroup:
            process.env.AZURE_SANDBOXES_DATA_APP_GROUP || null,
        azureSandboxesDataAppDiskImage:
            process.env.AZURE_SANDBOXES_DATA_APP_DISK_IMAGE || null,
        gcpCloudRun: {
            sandboxUrl: process.env.GCP_CLOUD_RUN_SANDBOX_URL || null,
            sandboxSecret: process.env.GCP_CLOUD_RUN_SANDBOX_SECRET || null,
        },
        gcpCloudRunPython: {
            sandboxUrl: process.env.GCP_CLOUD_RUN_PYTHON_SANDBOX_URL || null,
            sandboxSecret:
                process.env.GCP_CLOUD_RUN_PYTHON_SANDBOX_SECRET || null,
        },
        azureSandboxesAiWritebackGroup:
            process.env.AZURE_SANDBOXES_AI_WRITEBACK_GROUP || null,
        azureSandboxesAiWritebackDiskImage:
            process.env.AZURE_SANDBOXES_AI_WRITEBACK_DISK_IMAGE || null,
        azureSandboxesPythonGroup:
            process.env.AZURE_SANDBOXES_PYTHON_GROUP || null,
        azureSandboxesPythonDiskImage:
            process.env.AZURE_SANDBOXES_PYTHON_DISK_IMAGE || null,
        otel: parseDataAppOtelConfig(),
        dependencyRegistryHosts: (
            process.env.LIGHTDASH_APP_DEPENDENCY_REGISTRY_HOSTS ||
            'registry.npmjs.org'
        )
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((host) => {
                // These feed the sandbox egress allowlist — fail loudly on
                // anything that isn't a plain hostname.
                if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host)) {
                    throw new ParseError(
                        `Cannot parse environment variable "LIGHTDASH_APP_DEPENDENCY_REGISTRY_HOSTS". "${host}" is not a valid hostname`,
                    );
                }
                return host;
            }),
        dependencyInstallTimeoutMs:
            getIntegerFromEnvironmentVariable(
                'LIGHTDASH_APP_DEPENDENCY_INSTALL_TIMEOUT_MS',
            ) ?? 120_000,
        dependencyMinReleaseAgeDays:
            getIntegerFromEnvironmentVariable(
                'LIGHTDASH_APP_DEPENDENCY_MIN_RELEASE_AGE_DAYS',
            ) ?? 0,
        dependencyMalwareCheckEnabled:
            process.env.LIGHTDASH_APP_DEPENDENCY_MALWARE_CHECK_ENABLED !==
            'false',
        sampleDataEnabled:
            process.env.LIGHTDASH_APP_SAMPLE_DATA_ENABLED !== 'false',
        capturesEnabled: process.env.LIGHTDASH_APP_CAPTURES_ENABLED !== 'false',
        externalConnectionAllowedPrivateHostCidrs: (() => {
            const name =
                'APP_RUNTIME_EXTERNAL_CONNECTION_ALLOWED_PRIVATE_HOST_CIDRS';
            const allowlist: Record<string, string[]> = Object.create(null);
            try {
                for (const entry of (process.env[name] ?? '')
                    .split(',')
                    .filter((part) => part.trim())) {
                    const parts = entry.split('@').map((part) => part.trim());
                    const [rawHost, cidr] = parts;
                    if (
                        parts.length !== 2 ||
                        !/^[a-z\d][a-z\d.-]*$/i.test(rawHost)
                    ) {
                        throw new Error(
                            'Expected comma-separated hostname@CIDR entries',
                        );
                    }
                    ipaddr.parseCIDR(cidr);
                    const host = rawHost.toLowerCase().replace(/\.$/, '');
                    const cidrs = allowlist[host] ?? [];
                    if (!cidrs.includes(cidr)) cidrs.push(cidr);
                    allowlist[host] = cidrs;
                }
                return allowlist;
            } catch (error) {
                throw new ParseError(
                    `Cannot parse environment variable "${name}": ${getErrorMessage(error)}`,
                );
            }
        })(),
        chartRegistry: {
            // Unset → official registry once the repo exists; explicit '' → disabled.
            url: ((raw) => {
                if (raw === undefined) return DEFAULT_CHART_REGISTRY_URL;
                const trimmed = raw.trim();
                return trimmed === '' ? null : trimmed.replace(/\/$/, '');
            })(process.env.LIGHTDASH_CHART_REGISTRY_URL),
            // Disables the registry client's SSRF defenses (allows http://
            // and private/loopback addresses, skips IP pinning). Only for
            // local dev fixtures — never with a registry URL you do not
            // fully control.
            allowInsecure: parseChartRegistryAllowInsecure(),
            authorizationHeader:
                process.env.LIGHTDASH_CHART_REGISTRY_AUTHORIZATION_HEADER?.trim() ||
                null,
            // Admits a registry on a private/internal address (self-hosted
            // mirror) while keeping https-only transport and IP pinning.
            allowPrivateHosts:
                process.env.LIGHTDASH_CHART_REGISTRY_ALLOW_PRIVATE_HOSTS ===
                'true',
            channel: ((raw) => {
                const normalized = raw?.trim().toLowerCase();
                if (!normalized || normalized === 'stable')
                    return 'stable' as const;
                if (normalized === 'next') return 'next' as const;
                throw new ParseError(
                    `Cannot parse environment variable "LIGHTDASH_CHART_REGISTRY_CHANNEL". Value must be one of stable, next but LIGHTDASH_CHART_REGISTRY_CHANNEL=${raw}`,
                );
            })(process.env.LIGHTDASH_CHART_REGISTRY_CHANNEL),
        },
    };
};

/**
 * Map of legacy per-flag env vars to their feature-flag IDs. Deprecated —
 * operators should migrate to LIGHTDASH_ENABLE_FEATURE_FLAGS /
 * LIGHTDASH_DISABLE_FEATURE_FLAGS. Entries here translate the legacy var into
 * the unified allowlists for backward compatibility, so self-hosted
 * deployments don't regress when a per-flag handler is removed.
 * Once an entry has soaked for ~6 months after the
 * unified pattern is documented, delete it.
 */
const LEGACY_ENABLE_ENV_VARS: ReadonlyArray<
    readonly [envVar: string, flagId: string]
> = [
    // Add per migration; truthy env value enables the flag.
    ['USER_IMPERSONATION_ENABLED', 'user-impersonation'],
    ['SHOW_EXECUTION_TIME', 'show-execution-time'],
    ['EMBEDDING_ENABLED', 'embedding'],
    ['SCIM_ENABLED', 'scim-token-management'],
    // Self-hosted switch for data apps; forces the flag on.
    ['APPS_RUNTIME_ENABLED', 'enable-data-apps'],
];

const LEGACY_DISABLE_ENV_VARS: ReadonlyArray<
    readonly [envVar: string, flagId: string]
> = [
    // Add per migration; truthy env value disables the flag.
];

// Unset means each project decides; any other value forces caching on or off for every project
const parseResultsCacheEnabled = (
    value: string | undefined,
): boolean | null => {
    const normalized = value?.trim().toLowerCase();
    if (!normalized) return null;
    return ['1', 'true'].includes(normalized);
};

const LIGHTDASH_ANDROID_APP_SIGNING_FINGERPRINT =
    'EB:2C:4B:A2:0C:21:91:EB:9A:47:DF:1C:09:69:36:80:89:95:93:F5:6A:E5:AF:E8:9F:3D:4B:B0:C1:E2:8C:90';

const parseCertificateFingerprints = (value: string | undefined): string[] =>
    (value ?? '')
        .split(',')
        .map((fingerprint) => fingerprint.trim())
        .filter((fingerprint) => fingerprint.length > 0);

const normalizeCredentialEnvironmentVariable = (
    value: string | undefined,
): string | undefined => {
    if (value === undefined) {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
};

const parseMobilePushFcmCredential = ():
    | MobilePushNotificationsConfig['fcm']
    | undefined => {
    const projectId = normalizeCredentialEnvironmentVariable(
        process.env.MOBILE_PUSH_NOTIFICATIONS_FCM_PROJECT_ID,
    );
    const clientEmail = normalizeCredentialEnvironmentVariable(
        process.env.MOBILE_PUSH_NOTIFICATIONS_FCM_CLIENT_EMAIL,
    );
    const privateKey = normalizeCredentialEnvironmentVariable(
        process.env.MOBILE_PUSH_NOTIFICATIONS_FCM_PRIVATE_KEY,
    );

    if (
        projectId !== undefined &&
        clientEmail !== undefined &&
        privateKey !== undefined
    ) {
        return { projectId, clientEmail, privateKey };
    }

    const missingVariables = [
        projectId === undefined && 'MOBILE_PUSH_NOTIFICATIONS_FCM_PROJECT_ID',
        clientEmail === undefined &&
            'MOBILE_PUSH_NOTIFICATIONS_FCM_CLIENT_EMAIL',
        privateKey === undefined && 'MOBILE_PUSH_NOTIFICATIONS_FCM_PRIVATE_KEY',
    ].filter((name): name is string => name !== false);

    if (missingVariables.length < 3) {
        console.warn(
            `Mobile push FCM credential is missing: ${missingVariables.join(
                ', ',
            )}`,
        );
    }

    return undefined;
};

const parseMobilePushCredential = (
    environment: 'SANDBOX' | 'PRODUCTION',
): MobilePushNotificationsConfig['sandbox'] => {
    const keyIdVariable =
        `MOBILE_PUSH_NOTIFICATIONS_APNS_${environment}_KEY_ID` as const;
    const privateKeyVariable =
        `MOBILE_PUSH_NOTIFICATIONS_APNS_${environment}_PRIVATE_KEY` as const;
    const keyId = process.env[keyIdVariable];
    const privateKey = process.env[privateKeyVariable];

    return keyId === undefined || privateKey === undefined
        ? undefined
        : { keyId, privateKey };
};

const parseRecaptchaConfig = (): AuthConfig['recaptcha'] => {
    const sharedSiteKey = process.env.RECAPTCHA_SITE_KEY?.trim();
    const sharedProjectId = process.env.RECAPTCHA_PROJECT_ID?.trim();
    const legacySiteKey =
        process.env.AUTH_PASSWORD_RESET_RECAPTCHA_SITE_KEY?.trim();
    const legacyProjectId =
        process.env.AUTH_PASSWORD_RESET_RECAPTCHA_PROJECT_ID?.trim();
    const useLegacyConfig = !sharedSiteKey && !sharedProjectId;
    const siteKey = useLegacyConfig ? legacySiteKey : sharedSiteKey;
    const projectId = useLegacyConfig ? legacyProjectId : sharedProjectId;

    const enabledSetting = process.env.RECAPTCHA_ENABLED?.trim() || undefined;
    if (
        enabledSetting !== undefined &&
        enabledSetting !== 'true' &&
        enabledSetting !== 'false'
    ) {
        throw new Error('RECAPTCHA_ENABLED must be true or false');
    }
    const enabled =
        enabledSetting === 'true' ||
        (enabledSetting === undefined && !!legacySiteKey && !!legacyProjectId);

    if (!siteKey && !projectId && !enabled) {
        return undefined;
    }
    if (!siteKey || !projectId) {
        throw new Error('Set both RECAPTCHA_SITE_KEY and RECAPTCHA_PROJECT_ID');
    }
    return { siteKey, projectId, enabled };
};

export const parseConfig = (): LightdashConfig => {
    if (process.env.MANAGED_AGENT_RUNTIME) {
        console.warn(
            'WARNING: MANAGED_AGENT_RUNTIME is set but no longer selects a runtime. Autopilot always runs on the AI SDK; remove the variable.',
        );
    }
    // Still read for one release so operators are told to remove them and the
    // release-safety config diff does not report them as removed.
    const retiredManagedAgentVariables = [
        process.env.MANAGED_AGENT_ANTHROPIC_API_KEY
            ? 'MANAGED_AGENT_ANTHROPIC_API_KEY'
            : null,
        (process.env.MANAGED_AGENT_SKILL_IDS || '') !== ''
            ? 'MANAGED_AGENT_SKILL_IDS'
            : null,
    ].filter((name): name is string => name !== null);
    for (const name of retiredManagedAgentVariables) {
        console.warn(
            `WARNING: ${name} is set but no longer used. Autopilot runs on the organization's AI provider; remove the variable.`,
        );
    }
    const lightdashSecret = process.env.LIGHTDASH_SECRET;
    if (!lightdashSecret) {
        throw new ParseError(
            `Must specify environment variable LIGHTDASH_SECRET. Keep this value hidden!`,
            {},
        );
    }
    const lightdashSecretFallbacks =
        parseLightdashSecretFallbacks(lightdashSecret);
    const lightdashSecrets: LightdashSecrets = Object.freeze({
        active: lightdashSecret,
        fallbacks: Object.freeze([...lightdashSecretFallbacks]),
        all: Object.freeze([lightdashSecret, ...lightdashSecretFallbacks]),
    });
    if (
        lightdashSecretFallbacks.length > 0 &&
        process.env.SLACK_CLIENT_ID &&
        !process.env.SLACK_STATE_SECRET
    ) {
        throw new ParseError(
            'SLACK_STATE_SECRET must be set explicitly when LIGHTDASH_SECRET_FALLBACKS is configured and Slack is enabled. Set it to the pre-rotation LIGHTDASH_SECRET so already-issued Slack OAuth state remains valid.',
            {},
        );
    }
    const lightdashMode = process.env.LIGHTDASH_MODE;
    if (lightdashMode !== undefined && !isLightdashMode(lightdashMode)) {
        throw new ParseError(
            `Lightdash mode set by environment variable LIGHTDASH_MODE=${lightdashMode} is invalid. Must be one of ${Object.values(
                LightdashMode,
            )}`,
            {},
        );
    }

    const mode = lightdashMode || LightdashMode.DEFAULT;

    const siteUrl = process.env.SITE_URL || 'http://localhost:8080';
    if (
        process.env.NODE_ENV !== 'development' &&
        siteUrl.includes('localhost')
    ) {
        console.log(
            `WARNING: Using ${siteUrl} as the base SITE_URL for Lightdash. This is not suitable for production. Update with a top-level domain using https such as https://lightdash.mycompany.com`,
        );
    }

    const iframeAllowedDomains = getArrayFromCommaSeparatedList(
        'LIGHTDASH_IFRAME_EMBEDDING_DOMAINS',
    );
    const corsAllowedDomains = getArrayFromCommaSeparatedList(
        'LIGHTDASH_CORS_ALLOWED_DOMAINS',
    );
    const iframeEmbeddingEnabled = iframeAllowedDomains.length > 0;
    const corsEnabled = process.env.LIGHTDASH_CORS_ENABLED !== 'false';
    const secureCookies = process.env.SECURE_COOKIES === 'true';
    const useSecureBrowser = process.env.USE_SECURE_BROWSER === 'true';
    const browserProtocol = useSecureBrowser ? 'wss' : 'ws';
    const browserEndpoint = useSecureBrowser
        ? `${browserProtocol}://${process.env.HEADLESS_BROWSER_HOST}`
        : `${browserProtocol}://${process.env.HEADLESS_BROWSER_HOST}:${process.env.HEADLESS_BROWSER_PORT}`;
    const headlessScreenshotTimeoutMs = parseInt(
        process.env.HEADLESS_BROWSER_SCREENSHOT_TIMEOUT_MS || '180000',
        10,
    );

    if (iframeEmbeddingEnabled && !secureCookies) {
        throw new ParameterError(
            'To enable iframe embedding, SECURE_COOKIES must be set to true',
        );
    }

    const pgWirePort = getIntegerFromEnvironmentVariable('PGWIRE_PORT');
    const pgWireSslMode = process.env.PGWIRE_SSL_MODE ?? 'require';
    if (pgWireSslMode !== 'require' && pgWireSslMode !== 'disabled') {
        throw new ParseError(
            `PGWIRE_SSL_MODE must be "require" or "disabled", got "${pgWireSslMode}"`,
            {},
        );
    }
    const pgWireSslCertPath = process.env.PGWIRE_SSL_CERT_PATH;
    const pgWireSslKeyPath = process.env.PGWIRE_SSL_KEY_PATH;
    if (
        pgWirePort !== undefined &&
        pgWireSslMode === 'require' &&
        (!pgWireSslCertPath || !pgWireSslKeyPath)
    ) {
        throw new ParseError(
            'PGWIRE_PORT is set but TLS is not configured. Set PGWIRE_SSL_CERT_PATH and PGWIRE_SSL_KEY_PATH (PEM files), or explicitly opt out with PGWIRE_SSL_MODE=disabled (credentials will cross the network in plaintext).',
            {},
        );
    }

    if (process.env.ANTHROPIC_BASE_URL) {
        normalizeAnthropicGatewayBaseUrl(process.env.ANTHROPIC_BASE_URL);
    }
    const rawCopilotConfig = getAiConfig();
    const copilotConfigParse =
        aiCopilotConfigSchema.safeParse(rawCopilotConfig);

    let copilotConfig: AiCopilotConfigSchemaType;
    if (!copilotConfigParse.success) {
        copilotConfig = rawCopilotConfig as AiCopilotConfigSchemaType;
        Sentry.captureException(copilotConfigParse.error);
        console.error(
            `Invalid AI copilot configuration: ${copilotConfigParse.error.message}`,
        );
    } else {
        copilotConfig = copilotConfigParse.data;
    }

    const licenseKey = process.env.LIGHTDASH_LICENSE_KEY || null;
    const licenseCertificate =
        process.env.LIGHTDASH_LICENSE_CERTIFICATE || null;
    if (licenseCertificate !== null && licenseKey === null) {
        throw new ParseError(
            'LIGHTDASH_LICENSE_KEY is required when LIGHTDASH_LICENSE_CERTIFICATE is set',
            {},
        );
    }
    const preAggregatesEnabled =
        licenseKey !== null && process.env.PRE_AGGREGATES_ENABLED === 'true';
    const preAggregatesS3 = parsePreAggregateResultsS3Config();
    const usageEventsS3 = parseUsageEventsS3Config();
    const usageEventsEnabled = licenseKey !== null && usageEventsS3 !== null;
    const resultsCacheEnabled = parseResultsCacheEnabled(
        process.env.RESULTS_CACHE_ENABLED,
    );
    if (resultsCacheEnabled !== null) {
        console.warn(
            'RESULTS_CACHE_ENABLED is deprecated. Unset it and enable results caching per project in project settings.',
        );
    }
    const natsWorkerEnabled = process.env.NATS_ENABLED === 'true';
    const natsWorkerUrl = process.env.NATS_URL;
    const natsWorkerConcurrency =
        getIntegerFromEnvironmentVariable('NATS_WORKER_CONCURRENCY') ?? 1;
    const natsWorkerQueueTimeoutMs =
        getIntegerFromEnvironmentVariable('NATS_QUEUE_TIMEOUT_MS') ?? 180000;
    const schedulerTimeouts = parseSchedulerTimeouts();
    const lightdashCloudInstance = process.env.LIGHTDASH_CLOUD_INSTANCE;
    const mobilePushSandbox = parseMobilePushCredential('SANDBOX');
    const mobilePushProduction = parseMobilePushCredential('PRODUCTION');
    const mobilePushTeamId = process.env.MOBILE_PUSH_NOTIFICATIONS_APNS_TEAM_ID;
    const mobilePushFcm = parseMobilePushFcmCredential();
    const motherduckInstanceCache = {
        enabled: process.env.MOTHERDUCK_INSTANCE_CACHE_ENABLED === 'true',
        projectUuids: getArrayFromCommaSeparatedList(
            'MOTHERDUCK_INSTANCE_CACHE_PROJECT_UUIDS',
        ),
        idleTtlMs:
            getIntegerFromEnvironmentVariable(
                'MOTHERDUCK_INSTANCE_CACHE_IDLE_TTL_MS',
            ) ?? 10 * 60_000,
        maxAgeMs:
            getIntegerFromEnvironmentVariable(
                'MOTHERDUCK_INSTANCE_CACHE_MAX_AGE_MS',
            ) ?? 60 * 60_000,
        maxEntries:
            getIntegerFromEnvironmentVariable(
                'MOTHERDUCK_INSTANCE_CACHE_MAX_ENTRIES',
            ) ?? 8,
        maxConsecutiveFailures:
            getIntegerFromEnvironmentVariable(
                'MOTHERDUCK_INSTANCE_CACHE_MAX_CONSECUTIVE_FAILURES',
            ) ?? 3,
    };

    if (
        motherduckInstanceCache.enabled &&
        motherduckInstanceCache.projectUuids.length === 0
    ) {
        console.warn(
            lightdashCloudInstance === undefined
                ? 'WARNING: MotherDuck instance cache is enabled with an empty project allowlist on a self-hosted deployment. All projects will use the cache.'
                : 'WARNING: MotherDuck instance cache is enabled with an empty project allowlist on a Lightdash Cloud deployment. No projects will use the cache.',
        );
    }

    if (preAggregatesEnabled && !preAggregatesS3) {
        throw new ParseError('Pre-aggregates require S3 configuration', {});
    }
    if (natsWorkerEnabled && !natsWorkerUrl) {
        throw new ParseError('NATS_URL is required when NATS_ENABLED=true', {});
    }
    if (natsWorkerConcurrency <= 0) {
        throw new ParseError(
            'NATS_WORKER_CONCURRENCY must be greater than 0',
            {},
        );
    }
    if (natsWorkerQueueTimeoutMs <= 0) {
        throw new ParseError(
            'NATS_QUEUE_TIMEOUT_MS must be greater than 0',
            {},
        );
    }

    const queryHistoryCleanupEnabled =
        process.env.QUERY_HISTORY_CLEANUP_ENABLED !== 'false';
    const queryHistoryRetentionDays =
        getIntegerFromEnvironmentVariable('QUERY_HISTORY_RETENTION_DAYS') ||
        AI_DEEP_RESEARCH_QUERY_HISTORY_RETENTION_DAYS;

    const snowflakeAiTestAccountUrlOrigin =
        parseSnowflakeAiTestAccountUrlOrigin();
    if (snowflakeAiTestAccountUrlOrigin !== null) {
        console.warn(
            'WARNING: SNOWFLAKE_AI_TEST_ACCOUNT_URL_ORIGIN is set. This account URL allowance is for tests only.',
        );
    }

    return {
        mode,
        mobile: {
            minimumSupportedVersion: {
                android: getMobileMinimumVersionFromEnvironmentVariable(
                    'LIGHTDASH_MOBILE_MINIMUM_ANDROID_VERSION',
                ),
                ios: getMobileMinimumVersionFromEnvironmentVariable(
                    'LIGHTDASH_MOBILE_MINIMUM_IOS_VERSION',
                ),
            },
        },
        mobileAppStores: {
            appStoreUrl:
                process.env.MOBILE_APP_STORE_URL || MOBILE_APP_STORE_URL,
            googlePlayUrl:
                process.env.MOBILE_GOOGLE_PLAY_URL || MOBILE_GOOGLE_PLAY_URL,
        },
        mobileAppAssociation: {
            appleTeamId: process.env.MOBILE_APPLE_TEAM_ID ?? 'AF5SF5H727',
            appleBundleId:
                process.env.MOBILE_APPLE_BUNDLE_ID ?? 'com.lightdash.mobile',
            androidPackageName:
                process.env.MOBILE_ANDROID_PACKAGE_NAME ??
                'com.lightdash.mobile',
            androidCertificateFingerprints: parseCertificateFingerprints(
                process.env.MOBILE_ANDROID_CERT_FINGERPRINTS ??
                    LIGHTDASH_ANDROID_APP_SIGNING_FINGERPRINT,
            ),
        },
        mobilePushNotifications: {
            enabled:
                lightdashCloudInstance !== undefined &&
                ((mobilePushTeamId !== undefined &&
                    (mobilePushSandbox !== undefined ||
                        mobilePushProduction !== undefined)) ||
                    mobilePushFcm !== undefined),
            bundleId:
                process.env.MOBILE_PUSH_NOTIFICATIONS_APNS_BUNDLE_ID ??
                'com.lightdash.mobile',
            teamId: mobilePushTeamId,
            sandbox: mobilePushSandbox,
            production: mobilePushProduction,
            fcm: mobilePushFcm,
        },
        cookieSameSite: iframeEmbeddingEnabled ? 'none' : 'lax',
        license: {
            licenseKey,
            licenseCertificate,
        },
        roadmap: {
            baseUrl:
                process.env.LIGHTDASH_ROADMAP_API_URL ||
                'https://roadmap.lightdash.com',
        },
        security: {
            contentSecurityPolicy: {
                reportOnly: process.env.LIGHTDASH_CSP_REPORT_ONLY !== 'false', // defaults to true
                allowedDomains: getArrayFromCommaSeparatedList(
                    'LIGHTDASH_CSP_ALLOWED_DOMAINS',
                ),
                frameAncestors: iframeEmbeddingEnabled
                    ? iframeAllowedDomains
                    : [],
                reportUri: process.env.LIGHTDASH_CSP_REPORT_URI,
            },
            crossOriginResourceSharingPolicy: {
                enabled: corsEnabled,
                allowedDomains: corsEnabled ? corsAllowedDomains : [],
            },
            creditGreylist: {
                mode: parseCreditGreylistMode(
                    process.env.LIGHTDASH_CREDIT_GREYLIST_MODE,
                ),
            },
        },
        smtp: process.env.EMAIL_SMTP_HOST
            ? {
                  host: process.env.EMAIL_SMTP_HOST,
                  port: parseInt(process.env.EMAIL_SMTP_PORT || '587', 10),
                  secure: process.env.EMAIL_SMTP_SECURE !== 'false', // defaults to true
                  allowInvalidCertificate:
                      process.env.EMAIL_SMTP_ALLOW_INVALID_CERT === 'true',
                  useAuth: process.env.EMAIL_SMTP_USE_AUTH !== 'false', // defaults to true
                  auth: {
                      user: process.env.EMAIL_SMTP_USER || '',
                      pass: process.env.EMAIL_SMTP_PASSWORD,
                      accessToken: process.env.EMAIL_SMTP_ACCESS_TOKEN,
                  },
                  sender: {
                      name: process.env.EMAIL_SMTP_SENDER_NAME || 'Lightdash',
                      email: process.env.EMAIL_SMTP_SENDER_EMAIL || '',
                  },
                  inlineImageCid:
                      process.env.EMAIL_SMTP_IMAGE_INLINE_CID === 'true',
              }
            : undefined,
        postmark: {
            accountToken: process.env.POSTMARK_ACCOUNT_TOKEN || undefined,
            returnPathSubdomain:
                process.env.POSTMARK_RETURN_PATH_SUBDOMAIN || 'pm-bounces',
        },
        rudder: {
            writeKey:
                process.env.RUDDERSTACK_ANALYTICS_DISABLED === 'true'
                    ? undefined
                    : process.env.RUDDERSTACK_WRITE_KEY ||
                      '1vqkSlWMVtYOl70rk3QSE0v1fqY',
            dataPlaneUrl:
                process.env.RUDDERSTACK_ANALYTICS_DISABLED === 'true'
                    ? undefined
                    : process.env.RUDDERSTACK_DATA_PLANE_URL ||
                      'https://analytics.lightdash.com',
        },
        sentry: {
            backend: {
                dsn: process.env.SENTRY_BE_DSN || process.env.SENTRY_DSN || '',
                securityReportUri:
                    process.env.SENTRY_BE_SECURITY_REPORT_URI || '',
            },
            frontend: {
                dsn: process.env.SENTRY_FE_DSN || process.env.SENTRY_DSN || '',
            },
            release: VERSION,
            environment:
                process.env.NODE_ENV === 'development' ? 'development' : mode,
            tracesSampleRate:
                getFloatFromEnvironmentVariable('SENTRY_TRACES_SAMPLE_RATE') ||
                0.1,
            queryTracesSampleRate:
                getFloatFromEnvironmentVariable(
                    'SENTRY_QUERY_TRACES_SAMPLE_RATE',
                ) ?? null, // defaults to null (use global tracesSampleRate), set to 1.0 to capture all query traces
            profilesSampleRate:
                getFloatFromEnvironmentVariable(
                    'SENTRY_PROFILES_SAMPLE_RATE',
                ) || 0.2,
            anr: {
                enabled: process.env.SENTRY_ANR_ENABLED === 'true',
                captureStacktrace:
                    process.env.SENTRY_ANR_CAPTURE_STACKTRACE === 'true',
                timeout:
                    getIntegerFromEnvironmentVariable('SENTRY_ANR_TIMEOUT'),
            },
        },
        lightdashSecret,
        lightdashSecrets,
        secureCookies,
        updateCheck: {
            enabled: process.env.LIGHTDASH_DISABLE_UPDATE_CHECK !== 'true',
        },
        cookiesMaxAgeHours: getIntegerFromEnvironmentVariable(
            'COOKIES_MAX_AGE_HOURS',
        ),
        trustProxy: process.env.TRUST_PROXY === 'true',
        trustProxyHops: getTrustProxyHops(),
        database: {
            connectionUri: process.env.PGCONNECTIONURI,
            maxConnections:
                getIntegerFromEnvironmentVariable('PGMAXCONNECTIONS'),
            minConnections:
                getIntegerFromEnvironmentVariable('PGMINCONNECTIONS'),
            acquireConnectionTimeout: getIntegerFromEnvironmentVariable(
                'PGACQUIRECONNECTIONTIMEOUT',
            ),
            readinessProbeTtlMs:
                getIntegerFromEnvironmentVariable('READINESS_PROBE_TTL_MS') ??
                10_000,
            allowMissingMigrations:
                process.env.ALLOW_MISSING_MIGRATIONS === 'true',
            logTransactionRollbacks:
                process.env.PG_LOG_TRANSACTION_ROLLBACKS === 'true',
            slowTransactionThresholdMs:
                getIntegerFromEnvironmentVariable(
                    'PG_SLOW_TRANSACTION_THRESHOLD_MS',
                ) || null,
        },
        auth: {
            mobileLogin: {
                enabled: process.env.AUTH_MOBILE_LOGIN_ENABLED !== 'false',
            },
            pat: {
                enabled: process.env.DISABLE_PAT !== 'true',
                allowedOrgRoles:
                    parseOrganizationMemberRoleArray('PAT_ALLOWED_ORG_ROLES') ??
                    Object.values(OrganizationMemberRole),
                maxExpirationTimeInDays:
                    getIntegerFromEnvironmentVariable(
                        'PAT_MAX_EXPIRATION_TIME_IN_DAYS',
                    ) ?? undefined,
            },
            disablePasswordAuthentication:
                process.env.AUTH_DISABLE_PASSWORD_AUTHENTICATION === 'true',
            recaptcha: parseRecaptchaConfig(),
            firstAdminEmail:
                process.env.AUTH_FIRST_ADMIN_EMAIL?.trim().toLowerCase() ||
                undefined,
            enableGroupSync: process.env.AUTH_ENABLE_GROUP_SYNC === 'true',
            enableOidcLinking: process.env.AUTH_ENABLE_OIDC_LINKING === 'true',
            enableOidcToEmailLinking:
                process.env.AUTH_ENABLE_OIDC_TO_EMAIL_LINKING === 'true',
            google: {
                oauth2ClientId: process.env.AUTH_GOOGLE_OAUTH2_CLIENT_ID,
                oauth2ClientSecret:
                    process.env.AUTH_GOOGLE_OAUTH2_CLIENT_SECRET,
                loginPath: '/login/google',
                callbackPath: '/oauth/redirect/google',
                googleDriveApiKey: process.env.GOOGLE_DRIVE_API_KEY,
                enabled: process.env.AUTH_GOOGLE_ENABLED === 'true',
                enableGCloudADC: process.env.AUTH_ENABLE_GCLOUD_ADC === 'true',
                includeBigqueryScope:
                    process.env.AUTH_GOOGLE_INCLUDE_BIGQUERY_SCOPE === 'true',
            },
            okta: {
                oauth2Issuer: process.env.AUTH_OKTA_OAUTH_ISSUER,
                oauth2ClientId: process.env.AUTH_OKTA_OAUTH_CLIENT_ID,
                oauth2ClientSecret: process.env.AUTH_OKTA_OAUTH_CLIENT_SECRET,
                authorizationServerId:
                    process.env.AUTH_OKTA_AUTHORIZATION_SERVER_ID,
                extraScopes: process.env.AUTH_OKTA_EXTRA_SCOPES,
                oktaDomain: process.env.AUTH_OKTA_DOMAIN,
                callbackPath: '/oauth/redirect/okta',
                loginPath: '/login/okta',
            },
            oneLogin: {
                oauth2Issuer: process.env.AUTH_ONE_LOGIN_OAUTH_ISSUER,
                oauth2ClientId: process.env.AUTH_ONE_LOGIN_OAUTH_CLIENT_ID,
                oauth2ClientSecret:
                    process.env.AUTH_ONE_LOGIN_OAUTH_CLIENT_SECRET,
                callbackPath: '/oauth/redirect/oneLogin',
                loginPath: '/login/oneLogin',
            },
            azuread: {
                oauth2ClientId: process.env.AUTH_AZURE_AD_OAUTH_CLIENT_ID,
                oauth2ClientSecret:
                    process.env.AUTH_AZURE_AD_OAUTH_CLIENT_SECRET,
                oauth2TenantId: process.env.AUTH_AZURE_AD_OAUTH_TENANT_ID,
                callbackPath: '/oauth/redirect/azuread',
                loginPath: '/login/azuread',
                x509PublicKeyCertPath: process.env.AUTH_AZURE_AD_X509_CERT_PATH,
                x509PublicKeyCert: getPemFileContent(
                    process.env.AUTH_AZURE_AD_X509_CERT,
                ),
                privateKeyFilePath: process.env.AUTH_AZURE_AD_PRIVATE_KEY_PATH,
                privateKeyFile: getPemFileContent(
                    process.env.AUTH_AZURE_AD_PRIVATE_KEY,
                ),
                openIdConnectMetadataEndpoint:
                    process.env.AUTH_AZURE_AD_OIDC_METADATA_ENDPOINT ||
                    process.env.AUTH_AZURE_AD_OAUTH_TENANT_ID
                        ? `https://login.microsoftonline.com/${process.env.AUTH_AZURE_AD_OAUTH_TENANT_ID}/v2.0/.well-known/openid-configuration`
                        : undefined,
            },
            microsoftManagedSignIn: {
                iosClientId:
                    process.env.AUTH_MICROSOFT_MANAGED_SIGNIN_IOS_CLIENT_ID,
                androidClientId:
                    process.env.AUTH_MICROSOFT_MANAGED_SIGNIN_ANDROID_CLIENT_ID,
            },
            trustedProvisioner: parseTrustedProvisionerConfig(),
            oidc: {
                callbackPath: '/oauth/redirect/oidc',
                loginPath: '/login/oidc',
                clientId: process.env.AUTH_OIDC_CLIENT_ID,
                clientSecret: process.env.AUTH_OIDC_CLIENT_SECRET,
                metadataDocumentEndpoint:
                    process.env.AUTH_OIDC_METADATA_DOCUMENT_URL,
                x509PublicKeyCertPath: process.env.AUTH_OIDC_X509_CERT_PATH,
                x509PublicKeyCert: getPemFileContent(
                    process.env.AUTH_OIDC_X509_CERT,
                ),
                privateKeyFilePath: process.env.AUTH_OIDC_PRIVATE_KEY_PATH,
                privateKeyFile: getPemFileContent(
                    process.env.AUTH_OIDC_PRIVATE_KEY,
                ),
                authSigningAlg:
                    process.env.AUTH_OIDC_AUTH_SIGNING_ALG || 'RS256',
                authMethod:
                    (process.env.AUTH_OIDC_AUTH_METHOD as ClientAuthMethod) ||
                    'client_secret_basic',
                scopes: process.env.AUTH_OIDC_SCOPES,
            },
            snowflake: {
                clientId: process.env.SNOWFLAKE_OAUTH_CLIENT_ID,
                clientSecret: process.env.SNOWFLAKE_OAUTH_CLIENT_SECRET,
                authorizationEndpoint:
                    process.env.SNOWFLAKE_OAUTH_AUTHORIZATION_ENDPOINT,
                tokenEndpoint: process.env.SNOWFLAKE_OAUTH_TOKEN_ENDPOINT,
                loginPath: '/login/snowflake',
                callbackPath: '/oauth/redirect/snowflake',
            },
            snowflakeAi: {
                loginPath: '/login/snowflake-ai',
                callbackPath: SNOWFLAKE_AI_CALLBACK_PATH,
                testAccountUrlOrigin: snowflakeAiTestAccountUrlOrigin,
            },
            databricks: {
                clientId: process.env.DATABRICKS_OAUTH_CLIENT_ID,
                clientSecret: process.env.DATABRICKS_OAUTH_CLIENT_SECRET,
                authorizationEndpoint:
                    process.env.DATABRICKS_OAUTH_AUTHORIZATION_ENDPOINT,
                tokenEndpoint: process.env.DATABRICKS_OAUTH_TOKEN_ENDPOINT,
                loginPath: '/login/databricks',
                callbackPath: '/oauth/redirect/databricks',
            },
            oauthServer: {
                accessTokenLifetime:
                    getIntegerFromEnvironmentVariable(
                        'AUTH_OAUTH_SERVER_ACCESS_TOKEN_LIFETIME',
                    ) || 60 * 60, // 1 hour
                refreshTokenLifetime:
                    getIntegerFromEnvironmentVariable(
                        'AUTH_OAUTH_SERVER_REFRESH_TOKEN_LIFETIME',
                    ) || 60 * 60 * 24 * 14, // 2 weeks
                mobileRefreshTokenLifetime:
                    getIntegerFromEnvironmentVariable(
                        'AUTH_OAUTH_SERVER_MOBILE_REFRESH_TOKEN_LIFETIME',
                    ) || 60 * 60 * 24 * 90, // 90 days
                refreshTokenRotationGrace:
                    getIntegerFromEnvironmentVariable(
                        'AUTH_OAUTH_SERVER_REFRESH_TOKEN_ROTATION_GRACE',
                    ) || 60, // 1 minute
                dynamicRegistrationLifetime:
                    getPositiveIntegerFromEnvironmentVariable(
                        'OAUTH_DCR_TTL_SECONDS',
                        300,
                    ),
                mcpResourceAliases: parseOAuthMcpResourceAliases(
                    process.env[OAUTH_MCP_RESOURCE_ALIASES_ENV],
                    siteUrl,
                ),
            },
        },
        pylon: {
            appId: process.env.PYLON_APP_ID || '',
            identityVerificationSecret:
                process.env.PYLON_IDENTITY_VERIFICATION_SECRET,
        },
        headway: {
            enabled: process.env.HEADWAY_ENABLED !== 'false',
        },
        demo: {
            projectPickerProjectUuids: getArrayFromCommaSeparatedList(
                'DEMO_PROJECT_PICKER_PROJECT_UUIDS',
            ),
        },
        carto: {
            apiKey: process.env.CARTO_API_KEY?.trim() || null,
        },
        siteUrl,
        helpMenuUrl: process.env.HELP_MENU_URL,
        staticIp: process.env.STATIC_IP || '',
        signupUrl: process.env.SIGNUP_URL,
        lightdashCloudInstance,
        openaiAppsChallengeToken: process.env.OPENAI_APPS_CHALLENGE_TOKEN,
        k8s: {
            nodeName: process.env.K8S_NODE_NAME,
            podName: process.env.K8S_POD_NAME,
            podNamespace: process.env.K8S_POD_NAMESPACE,
        },
        prometheus: {
            enabled: process.env.LIGHTDASH_PROMETHEUS_ENABLED === 'true',
            port:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_PROMETHEUS_PORT',
                ) ?? 9090,
            path: process.env.LIGHTDASH_PROMETHEUS_PATH || '/metrics',
            prefix: process.env.LIGHTDASH_PROMETHEUS_PREFIX,
            gcDurationBuckets: getFloatArrayFromEnvironmentVariable(
                'LIGHTDASH_GC_DURATION_BUCKETS',
            ),
            eventLoopMonitoringPrecision: getIntegerFromEnvironmentVariable(
                'LIGHTDASH_EVENT_LOOP_MONITORING_PRECISION',
            ),
            labels: getObjectFromEnvironmentVariable(
                'LIGHTDASH_PROMETHEUS_LABELS',
            ),
            eventMetricsEnabled:
                process.env.LIGHTDASH_PROMETHEUS_EVENT_METRICS_ENABLED ===
                'true', // defaults to false
            eventMetricsConfigPath:
                process.env.LIGHTDASH_CUSTOM_METRICS_CONFIG_PATH ||
                process.env.CUSTOM_METRICS_CONFIG_PATH,
            allQueryMetricsEnabled:
                process.env.LIGHTDASH_PROMETHEUS_ALL_QUERY_METRICS_ENABLED ===
                'true', // defaults to false, tracks execution duration & S3 upload for all queries (not just pre-aggregate)
            extendedMetricsEnabled:
                process.env.LIGHTDASH_PROMETHEUS_EXTENDED_METRICS_ENABLED ===
                'true', // defaults to false
            httpMetricsEnabled:
                process.env.LIGHTDASH_PROMETHEUS_HTTP_METRICS_ENABLED ===
                'true', // defaults to false
        },
        queryPhaseMetrics: {
            projectUuids: getArrayFromCommaSeparatedList(
                'QUERY_PHASE_METRICS_PROJECT_UUIDS',
            ),
        },
        dbt: {
            environmentVariableAllowlist: getArrayFromCommaSeparatedList(
                'ALLOW_DBT_COMMANDS_ACCESS_TO_ENV_VARS',
            ),
            sourceFetchDiskBudgetBytes: getIntegerFromEnvironmentVariable(
                'DBT_SOURCE_FETCH_DISK_BUDGET_BYTES',
            ),
            sourceFetchDiskPerSourceBytes:
                getPositiveIntegerFromEnvironmentVariable(
                    'DBT_SOURCE_FETCH_DISK_PER_SOURCE_BYTES',
                    256 * 1024 ** 2,
                ),
            sourceFetchConcurrency: getIntegerFromEnvironmentVariable(
                'DBT_SOURCE_FETCH_CONCURRENCY',
            ),
        },
        allowMultiOrgs: process.env.ALLOW_MULTIPLE_ORGS === 'true',
        signupMode: parseSignupMode(),
        signupRateLimits: {
            maxPerDomainPerHour: getNonNegativeIntegerFromEnvironmentVariable(
                'SIGNUP_MAX_PER_DOMAIN_PER_HOUR',
                20,
            ),
            maxPerInstancePerHour: getNonNegativeIntegerFromEnvironmentVariable(
                'SIGNUP_MAX_PER_INSTANCE_PER_HOUR',
                200,
            ),
        },
        maxPayloadSize: process.env.LIGHTDASH_MAX_PAYLOAD || '5mb',
        httpServer: {
            keepAliveTimeoutMs:
                getIntegerFromEnvironmentVariable(
                    'HTTP_KEEP_ALIVE_TIMEOUT_MS',
                ) ?? 620_000,
            responseCompressionEnabled:
                process.env.HTTP_RESPONSE_COMPRESSION_ENABLED !== 'false',
        },
        query: {
            underlyingDataMaxDimensions:
                getPositiveIntegerFromEnvironmentVariable(
                    'LIGHTDASH_UNDERLYING_DATA_MAX_DIMENSIONS',
                    50,
                ),
            maxLimit:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_QUERY_MAX_LIMIT',
                ) || 5000,
            defaultLimit:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_QUERY_DEFAULT_LIMIT',
                ) || 500,
            csvCellsLimit:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_CSV_CELLS_LIMIT',
                ) || 100000,
            // Ceiling an org admin can set the per-org CSV cells limit to. The
            // effective cap is max(this, csvCellsLimit) so an instance whose
            // default already exceeds it is never forced below its own default.
            csvMaxLimit:
                getIntegerFromEnvironmentVariable('LIGHTDASH_CSV_MAX_LIMIT') ||
                5000000,
            timezone: process.env.LIGHTDASH_QUERY_TIMEZONE,
            maxPageSize:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_QUERY_MAX_PAGE_SIZE',
                ) || 2500, // Defaults to default limit * 5
            retryQueryOnTransientErrors: process.env
                .LIGHTDASH_QUERY_RETRY_ON_TRANSIENT_ERRORS
                ? process.env.LIGHTDASH_QUERY_RETRY_ON_TRANSIENT_ERRORS ===
                  'true'
                : false,
            enableTimezoneSupport: process.env.LIGHTDASH_ENABLE_TIMEZONE_SUPPORT
                ? process.env.LIGHTDASH_ENABLE_TIMEZONE_SUPPORT === 'true'
                : undefined,
            exploreSummaryProjectionMinStoredBytesPerExplore:
                getNonNegativeIntegerFromEnvironmentVariable(
                    'LIGHTDASH_EXPLORE_SUMMARY_PROJECTION_MIN_STORED_BYTES_PER_EXPLORE',
                    2048,
                ),
        },
        dashboard: {
            maxTilesPerTab:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_DASHBOARD_MAX_TILES_PER_TAB',
                ) || 50,
            maxTabsPerDashboard:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_DASHBOARD_MAX_TABS_PER_DASHBOARD',
                ) || 20,
            maxConcurrentTileQueries: process.env
                .LIGHTDASH_DASHBOARD_MAX_CONCURRENT_TILE_QUERIES
                ? getPositiveIntegerFromEnvironmentVariable(
                      'LIGHTDASH_DASHBOARD_MAX_CONCURRENT_TILE_QUERIES',
                      1,
                  )
                : null,
            disableSentryTracking:
                process.env.LIGHTDASH_DASHBOARD_DISABLE_SENTRY_TRACKING ===
                'true',
        },
        pivotTable: {
            maxColumnLimit:
                getIntegerFromEnvironmentVariable(
                    'LIGHTDASH_PIVOT_TABLE_MAX_COLUMN_LIMIT',
                ) || 200,
        },
        enableImprovedExcelDates:
            process.env.LIGHTDASH_ENABLE_IMPROVED_EXCEL_DATES === 'true',
        headlessBrowser: {
            port: process.env.HEADLESS_BROWSER_PORT,
            host: process.env.HEADLESS_BROWSER_HOST,
            internalLightdashHost:
                process.env.INTERNAL_LIGHTDASH_HOST || siteUrl,
            internalLightdashHostIgnoreHttpsErrors:
                process.env.INTERNAL_LIGHTDASH_HOST_IGNORE_HTTPS_ERRORS ===
                'true',
            browserEndpoint,
            connectHeaders: process.env.HEADLESS_BROWSER_TOKEN
                ? {
                      Authorization: `Bearer ${process.env.HEADLESS_BROWSER_TOKEN}`,
                  }
                : {},
            maxScreenshotRetries: parseInt(
                process.env.HEADLESS_BROWSER_MAX_SCREENSHOT_RETRIES || '5',
                10,
            ),
            screenshotTimeoutMs: headlessScreenshotTimeoutMs,
            retryBaseDelayMs: parseInt(
                process.env.HEADLESS_BROWSER_RETRY_BASE_DELAY_MS || '3000',
                10,
            ),
            captureSessionMaxAgeMs: getPositiveIntegerFromEnvironmentVariable(
                'HEADLESS_BROWSER_CAPTURE_SESSION_MAX_AGE_MS',
                getDefaultCaptureSessionMaxAgeMs(headlessScreenshotTimeoutMs),
                24 * 60 * 60 * 1000,
            ),
        },
        s3: parseBaseS3Config(),
        results: {
            cacheEnabled: resultsCacheEnabled,
            cacheStateTimeSeconds: parseInt(
                process.env.CACHE_STALE_TIME_SECONDS || '86400', // A day in seconds
                10,
            ),
            s3: parseResultsS3Config(),
        },
        staticAssets: { s3: parseStaticAssetsS3Config() },
        uploads: { s3: parseUploadsS3Config() },
        natsWorker: {
            enabled: natsWorkerEnabled,
            url: natsWorkerUrl,
            workerConcurrency: natsWorkerConcurrency,
            queueTimeoutMs: natsWorkerQueueTimeoutMs,
        },
        slack: {
            signingSecret:
                process.env.SLACK_SIGNING_SECRET?.trim() || undefined,
            clientId: process.env.SLACK_CLIENT_ID,
            clientSecret: process.env.SLACK_CLIENT_SECRET,
            stateSecret: process.env.SLACK_STATE_SECRET || lightdashSecret,
            appToken: process.env.SLACK_APP_TOKEN,
            port: parseInt(process.env.SLACK_PORT || '4351', 10),
            socketMode: process.env.SLACK_SOCKET_MODE === 'true',
            channelsCachedTime: parseInt(
                process.env.SLACK_CHANNELS_CACHED_TIME || '600000',
                10,
            ), // 10 minutes
            supportUrl: process.env.SLACK_SUPPORT_URL || '',
            linkShareImagePreviewEnabled:
                process.env.SLACK_LINK_SHARE_IMAGE_PREVIEW_ENABLED !== 'false',
        },
        brandfetch: process.env.BRANDFETCH_API_KEY
            ? {
                  apiKey: process.env.BRANDFETCH_API_KEY,
              }
            : undefined,
        scheduler: {
            enabled: process.env.SCHEDULER_ENABLED !== 'false',
            concurrency: parseInt(process.env.SCHEDULER_CONCURRENCY || '3', 10),
            dailyJobGenerationConcurrency:
                getPositiveIntegerFromEnvironmentVariable(
                    'SCHEDULER_DAILY_JOB_GENERATION_CONCURRENCY',
                    10,
                ),
            pollInterval:
                getIntegerFromEnvironmentVariable('SCHEDULER_POLL_INTERVAL') ||
                1000,
            jobTimeout: schedulerTimeouts.jobTimeout,
            queryPollingTimeout: schedulerTimeouts.queryPollingTimeout,
            screenshotTimeout: process.env.SCHEDULER_SCREENSHOT_TIMEOUT
                ? parseInt(process.env.SCHEDULER_SCREENSHOT_TIMEOUT, 10)
                : undefined,
            shutdownTimeout:
                getIntegerFromEnvironmentVariable(
                    'SCHEDULER_SHUTDOWN_TIMEOUT',
                ) ?? DEFAULT_SCHEDULER_SHUTDOWN_TIMEOUT,
            stuckJobCheckBatchSize: getPositiveIntegerFromEnvironmentVariable(
                'SCHEDULER_STUCK_JOB_CHECK_BATCH_SIZE',
                DEFAULT_SCHEDULER_STUCK_JOB_CHECK_BATCH_SIZE,
            ),
            tasks: parseAndSanitizeSchedulerTasks(),
            quiesce: {
                pollInterval:
                    getIntegerFromEnvironmentVariable(
                        'SCHEDULER_QUIESCE_POLL_INTERVAL',
                    ) ?? 2_000,
                gracePeriod:
                    getIntegerFromEnvironmentVariable(
                        'SCHEDULER_QUIESCE_GRACE_PERIOD',
                    ) ?? 180_000,
                resumeJitter:
                    getIntegerFromEnvironmentVariable(
                        'SCHEDULER_RESUME_JITTER',
                    ) ?? 60_000,
                resumeRampPeriod:
                    getIntegerFromEnvironmentVariable(
                        'SCHEDULER_RESUME_RAMP_PERIOD',
                    ) ?? 180_000,
            },
            queryHistory: {
                cleanup: {
                    enabled: queryHistoryCleanupEnabled,
                    retentionDays: queryHistoryRetentionDays,
                    batchSize:
                        getIntegerFromEnvironmentVariable(
                            'QUERY_HISTORY_CLEANUP_BATCH_SIZE',
                        ) || 1000,
                    delayMs:
                        getIntegerFromEnvironmentVariable(
                            'QUERY_HISTORY_CLEANUP_DELAY_MS',
                        ) || 100,
                    maxBatches:
                        getIntegerFromEnvironmentVariable(
                            'QUERY_HISTORY_CLEANUP_MAX_BATCHES',
                        ) || DEFAULT_QUERY_HISTORY_CLEANUP_MAX_BATCHES,
                    schedule:
                        process.env.QUERY_HISTORY_CLEANUP_SCHEDULE ||
                        '0 2 * * *',
                },
            },
            scimRequestLogs: {
                cleanup: {
                    enabled:
                        process.env.SCIM_REQUEST_LOG_CLEANUP_ENABLED !==
                        'false', // true by default
                    retentionDays:
                        getIntegerFromEnvironmentVariable(
                            'SCIM_REQUEST_LOG_RETENTION_DAYS',
                        ) ?? 30,
                    batchSize:
                        getIntegerFromEnvironmentVariable(
                            'SCIM_REQUEST_LOG_CLEANUP_BATCH_SIZE',
                        ) ?? 1000,
                    delayMs:
                        getIntegerFromEnvironmentVariable(
                            'SCIM_REQUEST_LOG_CLEANUP_DELAY_MS',
                        ) ?? 100,
                    maxBatches:
                        getIntegerFromEnvironmentVariable(
                            'SCIM_REQUEST_LOG_CLEANUP_MAX_BATCHES',
                        ) ?? 100,
                },
            },
            appStateHistory: {
                cleanup: {
                    enabled:
                        process.env.APP_STATE_HISTORY_CLEANUP_ENABLED !==
                        'false', // true by default
                    retentionDays:
                        getIntegerFromEnvironmentVariable(
                            'APP_STATE_HISTORY_RETENTION_DAYS',
                        ) ?? 90,
                    keepVersions:
                        getIntegerFromEnvironmentVariable(
                            'APP_STATE_HISTORY_KEEP_VERSIONS',
                        ) ?? 50,
                    batchSize:
                        getIntegerFromEnvironmentVariable(
                            'APP_STATE_HISTORY_CLEANUP_BATCH_SIZE',
                        ) ?? 1000,
                    delayMs:
                        getIntegerFromEnvironmentVariable(
                            'APP_STATE_HISTORY_CLEANUP_DELAY_MS',
                        ) ?? 100,
                    maxBatches:
                        getIntegerFromEnvironmentVariable(
                            'APP_STATE_HISTORY_CLEANUP_MAX_BATCHES',
                        ) ?? 100,
                },
            },
        },
        persistentDownloadUrls: {
            // Protected links always use the persistent URL service. Signed
            // links can retain the direct S3 behavior when this is disabled.
            enabled: process.env.PERSISTENT_DOWNLOAD_URLS_ENABLED === 'true',
            expirationSeconds:
                getIntegerFromEnvironmentVariable(
                    'PERSISTENT_DOWNLOAD_URL_EXPIRATION_SECONDS',
                ) ?? 259200, // 3 days, matches S3_EXPIRATION_TIME default
            expirationSecondsEmail: getIntegerFromEnvironmentVariable(
                'PERSISTENT_DOWNLOAD_URL_EXPIRATION_SECONDS_EMAIL',
            ),
            expirationSecondsSlack: getIntegerFromEnvironmentVariable(
                'PERSISTENT_DOWNLOAD_URL_EXPIRATION_SECONDS_SLACK',
            ),
            expirationSecondsMsTeams: getIntegerFromEnvironmentVariable(
                'PERSISTENT_DOWNLOAD_URL_EXPIRATION_SECONDS_MSTEAMS',
            ),
        },
        extendedUsageAnalytics: {
            enabled: process.env.EXTENDED_USAGE_ANALYTICS === 'true',
        },
        logging: {
            level: parseLoggingLevel(
                process.env.LIGHTDASH_LOG_LEVEL ||
                    ((process.env.NODE_ENV || 'development') === 'development'
                        ? 'debug'
                        : 'http'),
            ),
            format: parseLoggingFormat(
                process.env.LIGHTDASH_LOG_FORMAT || 'pretty',
            ),
            outputs: (process.env.LIGHTDASH_LOG_OUTPUTS
                ? process.env.LIGHTDASH_LOG_OUTPUTS.split(',')
                : ['console']
            ).map(parseLoggingOutput),
            consoleFormat:
                process.env.LIGHTDASH_LOG_CONSOLE_FORMAT === undefined
                    ? undefined
                    : parseLoggingFormat(
                          process.env.LIGHTDASH_LOG_CONSOLE_FORMAT,
                      ),
            consoleLevel:
                process.env.LIGHTDASH_LOG_CONSOLE_LEVEL === undefined
                    ? undefined
                    : parseLoggingLevel(
                          process.env.LIGHTDASH_LOG_CONSOLE_LEVEL,
                      ),
            fileFormat:
                process.env.LIGHTDASH_LOG_FILE_FORMAT === undefined
                    ? undefined
                    : parseLoggingFormat(process.env.LIGHTDASH_LOG_FILE_FORMAT),
            fileLevel:
                process.env.LIGHTDASH_LOG_FILE_LEVEL === undefined
                    ? undefined
                    : parseLoggingLevel(process.env.LIGHTDASH_LOG_FILE_LEVEL),
            filePath: process.env.LIGHTDASH_LOG_FILE_PATH || './logs/all.log',
            auditActorAsString:
                process.env.LIGHTDASH_LOG_AUDIT_ACTOR_AS_STRING === 'true',
        },
        ai: {
            agentResultIdentityCheckEnabled:
                process.env.AGENT_RESULT_IDENTITY_CHECK_ENABLED !== 'false',
            copilot: copilotConfig,
            decisions: {
                apiKey: process.env.JEV_API_KEY?.trim() || null,
                model: process.env.JEV_MODEL || 'jev-1.13.0',
                timeoutMs: parseDecisionTimeoutMs('JEV_TIMEOUT_MS'),
            },
            analyticsProjectUuid: process.env.AI_ANALYTICS_PROJECT_UUID,
            analyticsDashboardUuid: process.env.AI_ANALYTICS_DASHBOARD_UUID,
            promptInputRequestClassifier: {
                enabled:
                    process.env
                        .AI_AGENT_PROMPT_INPUT_REQUEST_CLASSIFIER_ENABLED ===
                    'true',
            },
        },
        embedding: {
            allowAll: {
                dashboards:
                    process.env.EMBED_ALLOW_ALL_DASHBOARDS_BY_DEFAULT ===
                    'true',
                charts:
                    process.env.EMBED_ALLOW_ALL_CHARTS_BY_DEFAULT === 'true',
                apps: process.env.EMBED_ALLOW_ALL_APPS_BY_DEFAULT === 'true',
            },
            events: {
                enabled: process.env.EMBED_EVENT_SYSTEM_ENABLED === 'true',
                rateLimiting: {
                    maxEventsPerWindow:
                        getIntegerFromEnvironmentVariable(
                            'EMBED_EVENT_RATE_LIMIT_MAX_EVENTS',
                        ) || 10,
                    windowDurationMs:
                        getIntegerFromEnvironmentVariable(
                            'EMBED_EVENT_RATE_LIMIT_WINDOW_MS',
                        ) || 1000,
                },
                allowedOrigins: iframeAllowedDomains,
                enablePostMessage:
                    process.env.EMBED_EVENT_SYSTEM_POST_MESSAGE_ENABLED ===
                    'true',
            },
        },
        athenaWarehouseIamRoleAuth: {
            enabled: process.env.ATHENA_WAREHOUSE_IAM_ROLE_AUTH === 'true',
        },
        saveCredentialsForm: {
            enabled: process.env.SAVE_CREDENTIALS_FORM_ENABLED === 'true',
        },
        github: {
            appName: process.env.GITHUB_APP_NAME || 'lightdash-app-dev',
            redirectDomain:
                process.env.GITHUB_REDIRECT_DOMAIN ||
                siteUrl.split('.')[0].split('//')[1],
        },
        gitlab: {
            clientId: process.env.GITLAB_CLIENT_ID,
            clientSecret: process.env.GITLAB_CLIENT_SECRET,
            redirectDomain:
                process.env.GITLAB_REDIRECT_DOMAIN ||
                siteUrl.split('.')[0].split('//')[1],
        },
        liveSources: {
            posthog: {
                oauthClientId: process.env.POSTHOG_OAUTH_CLIENT_ID || undefined,
                oauthClientSecret:
                    process.env.POSTHOG_OAUTH_CLIENT_SECRET || undefined,
            },
            linkedinAds: {
                oauthClientId:
                    process.env.LINKEDIN_ADS_OAUTH_CLIENT_ID || undefined,
                oauthClientSecret:
                    process.env.LINKEDIN_ADS_OAUTH_CLIENT_SECRET || undefined,
            },
            salesforce: {
                oauthClientId:
                    process.env.SALESFORCE_OAUTH_CLIENT_ID || undefined,
                oauthClientSecret:
                    process.env.SALESFORCE_OAUTH_CLIENT_SECRET || undefined,
            },
        },
        contentAsCode: {
            maxDownloads:
                getIntegerFromEnvironmentVariable('MAX_DOWNLOADS_AS_CODE') ||
                100,
        },
        appearance: {
            overrideColorPalette: getHexColorsFromEnvironmentVariable(
                process.env.OVERRIDE_COLOR_PALETTE_COLORS || undefined,
            ),
            // not required if overrideColorPalette is set
            overrideColorPaletteName: process.env.OVERRIDE_COLOR_PALETTE_NAME,
        },
        microsoftTeams: {
            enabled: process.env.MICROSOFT_TEAMS_ENABLED === 'true',
        },
        googleCloudPlatform: {
            projectId: process.env.GOOGLE_CLOUD_PROJECT_ID,
        },
        managedAgent: {
            validatedModels: parseAutopilotValidatedModels(
                process.env.MANAGED_AGENT_VALIDATED_MODELS,
            ),
            schedule: process.env.MANAGED_AGENT_SCHEDULE || '0 0 * * *',
            sessionTimeoutMs: getPositiveIntegerFromEnvironmentVariable(
                'MANAGED_AGENT_SESSION_TIMEOUT_MS',
                600_000,
                MAX_TIMER_MS,
            ),
            maxSteps: getPositiveIntegerFromEnvironmentVariable(
                'MANAGED_AGENT_MAX_STEPS',
                120,
            ),
        },
        aiWriteback: {
            legacyAnthropicApiKey:
                process.env.AI_WRITEBACK_ANTHROPIC_API_KEY || null,
        },
        initialSetup: getInitialSetupConfig(),
        updateSetup: getUpdateSetupConfig(),
        mcp: {
            enabled: process.env.MCP_ENABLED === 'true',
            runSqlMaxLimit:
                getIntegerFromEnvironmentVariable('MCP_RUN_SQL_MAX_LIMIT') ||
                AI_DEFAULT_MAX_QUERY_LIMIT,
        },
        customRoles: {
            enabled: process.env.CUSTOM_ROLES_ENABLED === 'true',
        },
        analyticsEmbedSecret: process.env.ANALYTICS_EMBED_SECRET,
        funnelBuilder: {
            enabled:
                process.env.FUNNEL_BUILDER_ENABLED === 'true' ||
                lightdashMode === LightdashMode.PR,
        },
        dashboardComments: {
            enabled: process.env.DISABLE_DASHBOARD_COMMENTS !== 'true',
        },
        mergeQueryAuthoring: {
            enabled: process.env.DISABLE_MERGE_QUERY_AUTHORING !== 'true',
        },
        softDelete: {
            enabled: process.env.SOFT_DELETE_ENABLED === 'true',
            retentionDays:
                getIntegerFromEnvironmentVariable(
                    'SOFT_DELETE_RETENTION_DAYS',
                ) ?? 30,
        },
        pgWire: {
            port: pgWirePort,
            host: process.env.PGWIRE_HOST,
            ssl: {
                mode: pgWireSslMode,
                certPath: pgWireSslCertPath,
                keyPath: pgWireSslKeyPath,
            },
        },
        preAggregates: {
            enabled: preAggregatesEnabled,
            parquetEnabled:
                process.env.PRE_AGGREGATES_PARQUET_ENABLED === 'true',
            materializationMaxRows:
                getIntegerFromEnvironmentVariable('PRE_AGGREGATES_MAX_ROWS') ??
                null,
            duckdbQueryMemoryLimit:
                process.env.PRE_AGGREGATE_DUCKDB_QUERY_MEMORY_LIMIT ?? null,
            duckdbWriteMemoryLimit: parsePreAggregateDuckdbWriteMemoryLimit(),
            materializationTimeout: getPositiveIntegerFromEnvironmentVariable(
                'PRE_AGGREGATE_MATERIALIZATION_TIMEOUT_MS',
                30 * 60 * 1000,
                MAX_TIMER_MS,
            ),
            s3: preAggregatesS3,
        },
        externalSources: {
            maxFileSizeBytes:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_MAX_FILE_SIZE_BYTES',
                ) ?? 100 * 1024 * 1024,
            maxRows:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_MAX_ROWS',
                ) ?? 1_000_000,
            maxOrganizationBytes:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_MAX_ORGANIZATION_BYTES',
                ) ?? 5 * 1024 * 1024 * 1024,
            maxConcurrentIngestsPerOrganization:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_MAX_CONCURRENT_INGESTS_PER_ORGANIZATION',
                ) ?? 2,
            maxConcurrentDuckdbQueriesPerOrganization:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_MAX_CONCURRENT_DUCKDB_QUERIES_PER_ORGANIZATION',
                ) ?? 2,
            duckdbQuerySlotWaitTimeoutMs:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_DUCKDB_QUERY_SLOT_WAIT_TIMEOUT_MS',
                ) ?? 15_000,
            maxConcurrentDuckdbQueries:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_MAX_CONCURRENT_DUCKDB_QUERIES',
                ) ?? 4,
            googleSheetsBatchRows:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_GOOGLE_SHEETS_BATCH_ROWS',
                ) ?? 5_000,
            stagedUploadTtlHours:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_STAGED_UPLOAD_TTL_HOURS',
                ) ?? 24,
            ingestLeaseMs:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_INGEST_LEASE_MS',
                ) ?? 35 * 60 * 1000,
            garbageCollectionBatchSize:
                getIntegerFromEnvironmentVariable(
                    'EXTERNAL_SOURCES_GC_BATCH_SIZE',
                ) ?? 100,
        },
        warehouseClient: {
            allowDucklakeServerFiles:
                process.env.DUCKLAKE_SERVER_FILES_ENABLED === 'true',
            allowDucklakeAmbientCredentials:
                process.env.DUCKLAKE_AMBIENT_CREDENTIALS_ENABLED === 'true',
            allowRedshiftAmbientCredentials:
                process.env.REDSHIFT_AMBIENT_CREDENTIALS_ENABLED === 'true',
            allowedBigqueryApiEndpointHosts: getArrayFromCommaSeparatedList(
                'BIGQUERY_ALLOWED_API_ENDPOINT_HOSTS',
            ),
            allowedSnowflakeAccessUrlOrigins:
                parseSnowflakeAllowedAccessUrlOrigins(
                    snowflakeAiTestAccountUrlOrigin,
                ),
            releaseSshTunnelOnScopeExit:
                process.env.SSH_TUNNEL_SCOPED_RELEASE_ENABLED !== 'false',
            resolveCompileCredentials:
                process.env.COMPILE_CREDENTIAL_RESOLUTION_ENABLED !== 'false',
            resolveDbtCloudPreviewCredentials:
                process.env.DBT_CLOUD_PREVIEW_CREDENTIAL_RESOLUTION_ENABLED !==
                'false',
            resolveTestAndCompileCredentials:
                process.env.TEST_AND_COMPILE_CREDENTIAL_RESOLUTION_ENABLED !==
                'false',
            resolveTimezonePreviewCredentials:
                process.env.TIMEZONE_PREVIEW_CREDENTIAL_RESOLUTION_ENABLED !==
                'false',
        },
        motherduckInstanceCache,
        usageEvents: {
            enabled: usageEventsEnabled,
            flushIntervalMs:
                getIntegerFromEnvironmentVariable(
                    'USAGE_EVENTS_FLUSH_INTERVAL_MS',
                ) ?? 60000,
            flushBatchSize:
                getIntegerFromEnvironmentVariable(
                    'USAGE_EVENTS_FLUSH_BATCH_SIZE',
                ) ?? 1000,
            bufferMaxSize:
                getIntegerFromEnvironmentVariable(
                    'USAGE_EVENTS_BUFFER_MAX_SIZE',
                ) ?? 10000,
            s3: usageEventsS3,
        },
        appRuntime: parseAppRuntimeConfig(siteUrl),
        enabledFeatureFlags: new Set([
            ...(process.env.LIGHTDASH_ENABLE_FEATURE_FLAGS ?? '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            ...LEGACY_ENABLE_ENV_VARS.filter(
                ([envVar]) => process.env[envVar] === 'true',
            ).map(([, flagId]) => flagId),
        ]),
        disabledFeatureFlags: new Set([
            ...(process.env.LIGHTDASH_DISABLE_FEATURE_FLAGS ?? '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            ...LEGACY_DISABLE_ENV_VARS.filter(
                ([envVar]) => process.env[envVar] === 'true',
            ).map(([, flagId]) => flagId),
        ]),
        previewFeatureFlags: {
            enabled:
                process.env.LIGHTDASH_PREVIEW_FEATURE_FLAGS_ENABLED ===
                    'true' ||
                (process.env.LIGHTDASH_PREVIEW_FEATURE_FLAGS_ENABLED !==
                    'false' &&
                    lightdashMode === LightdashMode.PR),
        },
    };
};
