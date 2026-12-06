import type { ContentAsCodeType } from '../../types/coder';
import type { PromotionAction } from '../../types/promotion';
import type { ApiConnectorType } from '../../types/querySources';
import type { LiveSourceAccessRule } from './liveSourceAccess';
import type { LiveSourceRateLimitSettings } from './liveSourceRateLimits';
import type {
    ApiKeyLocation,
    ExternalConnectionAuthType,
    ExternalConnectionMethod,
    OAuthClientAuthMethod,
} from './types';

/**
 * Portable document for an external connection, stored as
 * `lightdash/external-connections/<slug>.yml`. Never carries the secret —
 * uploads resolve it from the LIGHTDASH_EXTERNAL_CONNECTION_SECRET_<SLUG>
 * environment variable on the CLI side.
 */
export type ExternalConnectionAsCode = {
    contentType: ContentAsCodeType.EXTERNAL_CONNECTION;
    version: number;
    slug: string;
    name: string;
    authType: ExternalConnectionAuthType;
    origin: string;
    /** Optional for compatibility with documents created before this field. */
    allowBrowserImages?: boolean;
    /** Optional for compatibility with documents created before this field. */
    allowDataAppBuilderLinking?: boolean;
    /** Optional for compatibility with documents created before this field. */
    forwardUserIdentity?: boolean;
    instructions: string | null;
    allowedPathPrefixes: string[];
    allowedMethods: ExternalConnectionMethod[];
    allowedContentTypes: string[];
    responseMaxBytes: number;
    requestMaxBytes: number;
    timeoutMs: number;
    rateLimitPerMinute: number | null;
    apiKeyName: string | null;
    apiKeyLocation: ApiKeyLocation | null;
    oauthScopes: string[] | null;
    /** Optional for compatibility with documents from older servers. */
    oauthTokenUrl?: string | null;
    /** Optional for compatibility with documents from older servers. */
    oauthClientId?: string | null;
    /** Optional for compatibility with documents from older servers. */
    oauthClientAuthMethod?: OAuthClientAuthMethod | null;
    customHeaders: Record<string, string> | null;
};

export type ApiExternalConnectionAsCodeListResponse = {
    status: 'ok';
    results: {
        externalConnections: ExternalConnectionAsCode[];
        missingSlugs: string[];
        total: number;
        offset: number;
    };
};

/**
 * Deliberately a flat wrapper, NOT `ExternalConnectionAsCode & { secret }`:
 * TSOA validates intersection bodies in remove-extras mode, which empties
 * Record<string, string> fields (customHeaders). Same workaround as
 * ApiTestExternalConnectionConfigRequest.
 */
export type ApiExternalConnectionAsCodeUpsertRequest = {
    connection: ExternalConnectionAsCode;
    /**
     * Resolved by the CLI from LIGHTDASH_EXTERNAL_CONNECTION_SECRET_<SLUG> at
     * upload time. Omitted = leave any stored secret unchanged.
     */
    secret?: string;
};

export type ApiExternalConnectionAsCodeUpsertResponse = {
    status: 'ok';
    results: {
        action:
            | PromotionAction.CREATE
            | PromotionAction.UPDATE
            | PromotionAction.NO_CHANGES;
    };
};

/**
 * How a live source signs in, without the credential itself. Enough to
 * create it disconnected; connecting it in the app replaces it.
 */
/**
 * Portable document for a live source, stored as
 * `lightdash/live-sources/<slug>.yml`. Never carries credentials, tokens
 * or OAuth state: an upload that creates the live source leaves it
 * disconnected until someone connects it in the app.
 */
export type LiveSourceAsCode = {
    contentType: ContentAsCodeType.LIVE_SOURCE;
    version: number;
    /**
     * Immutable project-scoped explore prefix used by downstream content:
     * the app's "Explore prefix", and the name model files use in
     * `live_source:`.
     */
    slug: string;
    /** Mutable display label. */
    name: string;
    integration: ApiConnectorType;
    origin: string;
    /** How it signs in; the credential itself is added in the app. */
    authType: ExternalConnectionAuthType;
    /** The integration's own settings, such as the GA4 property. */
    settings: Record<string, unknown>;
    /**
     * The admin settings below are optional on upload: a field left out
     * keeps what the live source has, and null clears it.
     */
    /** What the source is for, for the AI agent. */
    aiHint?: string | null;
    /** Tags its explores carry, so AI agents limited to tags can use it. */
    tags?: string[] | null;
    /** How results are reused; null resets every cache setting to the integration's. */
    cache?: LiveSourceCacheAsCode | null;
    /** Limits lower than the integration's own; null keeps the integration's. */
    rateLimits?: LiveSourceRateLimitSettings | null;
    /** Who can query it, as user attribute conditions; null lets the whole project. */
    access?: LiveSourceAccessRule | null;
};

/** A live source's cache settings; a setting left out keeps what the source has. */
export type LiveSourceCacheAsCode = {
    /** How long results answer the same query; null uses the integration's default. */
    ttlSeconds?: number | null;
};

export type ApiLiveSourceAsCodeListResponse = {
    status: 'ok';
    results: {
        liveSources: LiveSourceAsCode[];
        missingSlugs: string[];
        total: number;
        offset: number;
    };
};

/** A flat wrapper, for the same TSOA reason as ApiExternalConnectionAsCodeUpsertRequest. */
export type ApiLiveSourceAsCodeUpsertRequest = {
    liveSource: LiveSourceAsCode;
};

export type ApiLiveSourceAsCodeUpsertResponse = {
    status: 'ok';
    results: {
        action:
            | PromotionAction.CREATE
            | PromotionAction.UPDATE
            | PromotionAction.NO_CHANGES;
    };
};

/**
 * One explore's model file of a live source: the YAML saved for it, or the
 * generated YAML while nothing is saved.
 */
export type LiveSourceModelAsCode = {
    /** The model's name, which names its file. */
    model: string;
    exploreName: string;
    yaml: string;
    /** Whether someone saved this YAML, rather than it being generated. */
    stored: boolean;
    /** The model document's version, sent back as `baseVersion` on upload; 0 when it has none. */
    version: number;
};

export type ApiLiveSourceModelsAsCodeResponse = {
    status: 'ok';
    results: {
        models: LiveSourceModelAsCode[];
    };
};

export type ApiLiveSourceModelAsCodeUpsertRequest = {
    yaml: string;
    /** The `version` the file was downloaded at; an upload over a newer version is refused. */
    baseVersion?: number;
};

export type ApiLiveSourceModelAsCodeUpsertResponse = {
    status: 'ok';
    results: {
        action: PromotionAction.UPDATE | PromotionAction.NO_CHANGES;
        /** Fields saved charts use that the upload removed or redefined, and fields whose column is missing upstream. */
        warnings: string[];
        /** The model document's version after the upload; 0 when it has none. */
        version: number;
    };
};
