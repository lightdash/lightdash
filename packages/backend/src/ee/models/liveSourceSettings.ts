import {
    isLiveSourceAccessRuleEmpty,
    type ExternalConnectionApiSource,
    type LiveSourceAccessRule,
    type LiveSourceRateLimitSettings,
} from '@lightdash/common';
import { z } from 'zod';
import { parseLiveSourceFieldState } from '../../services/QuerySourceService/live/explores/source';
import {
    getLiveIntegration,
    parseStoredApiSource,
} from '../../services/QuerySourceService/live/registry';

// A stored shape no connector understands reads as no api source, so the
// connection fails with a clear error instead of reaching a connector.
export const parseApiSource = (
    value: unknown,
): ExternalConnectionApiSource | null =>
    value === null ? null : parseStoredApiSource(value);

/**
 * Keys the server keeps inside `api_source` next to the connector settings.
 * Settings writes replace the settings only, so these survive every update.
 */
export const SERVER_OWNED_API_SOURCE_KEYS = [
    'sourceName',
    'lastScan',
    'scan',
    'fields',
    'explores',
    'aiHint',
    'targetLabel',
    'tags',
    'cache',
    'access',
    'rateLimits',
    'models',
] as const;

const conditionsSchema = z.record(z.string(), z.array(z.string()));
const liveSourceAccessSchema = z.object({
    access: z
        .object({ required: conditionsSchema, any: conditionsSchema })
        .nullish()
        .catch(null),
});

/** Who can query a live source, kept under `access` in `api_source`; null when everyone can. */
export const readLiveSourceAccessRule = (
    value: unknown,
): LiveSourceAccessRule | null => {
    const parsed = liveSourceAccessSchema.safeParse(value);
    const access = parsed.success ? parsed.data.access : null;
    return access && !isLiveSourceAccessRuleEmpty(access) ? access : null;
};

const liveSourceCacheSchema = z.object({
    cache: z
        .object({
            ttlSeconds: z.number().int().nonnegative().nullish().catch(null),
            purgedAt: z.coerce.date().nullish().catch(null),
        })
        .nullish()
        .catch(null),
});

/** A live source's cache settings, kept under `cache` in `api_source`. */
export const readLiveSourceCacheSettings = (
    value: unknown,
): { cacheTtlSeconds: number | null; cachePurgedAt: Date | null } => {
    const parsed = liveSourceCacheSchema.safeParse(value);
    const cache = parsed.success ? parsed.data.cache : null;
    return {
        cacheTtlSeconds: cache?.ttlSeconds ?? null,
        cachePurgedAt: cache?.purgedAt ?? null,
    };
};

const rateLimitValueSchema = z.number().int().positive();

const liveSourceRateLimitsSchema = z.object({
    rateLimits: z.object({
        buckets: z.record(z.string(), rateLimitValueSchema),
        callsPerSecond: rateLimitValueSchema.nullable(),
        concurrentCalls: rateLimitValueSchema.nullable(),
    }),
});

/** The rate limits an admin set on a live source, kept under `rateLimits` in `api_source`. */
export const readLiveSourceRateLimits = (
    value: unknown,
): LiveSourceRateLimitSettings | null => {
    const parsed = liveSourceRateLimitsSchema.safeParse(value);
    return parsed.success ? parsed.data.rateLimits : null;
};

export const readSourceName = (value: unknown): string | null => {
    const parsed = z.object({ sourceName: z.string() }).safeParse(value);
    return parsed.success ? parsed.data.sourceName : null;
};

export const readSourceDetails = (value: unknown) => {
    const { aiHint, targetLabel, tags } = parseLiveSourceFieldState(value);
    return { aiHint, targetLabel, tags };
};

/** Connector settings only: drops any server-owned key a caller sent. */
export const toApiSourceSettingsJson = (
    apiSource: ExternalConnectionApiSource,
) =>
    JSON.stringify(
        getLiveIntegration(apiSource.connector).connection.settings.parse(
            apiSource,
        ),
    );
