import {
    EXTERNAL_CONNECTION_DEFAULTS,
    ParameterError,
    type CreateExternalConnection,
    type ExternalConnection,
    type ExternalConnectionAuthType,
    type UpdateExternalConnection,
} from '@lightdash/common';
import {
    normalizeCredentialUrlHref,
    normalizeCredentialUrlOrigin,
} from '../../../utils/credentialDestination';
import {
    validateApiSourceConnection,
    withApiSourceAccessRules,
} from './apiSourceConnection';
import { UNSAVED_CONNECTION_UUID } from './ConnectionFetcher';
import {
    validateExternalConnectionConfig,
    validateServiceAccountKeyfile,
} from './externalConnectionConfigValidation';

/** Signed-in connections are only made by the live source sign-in flows. */
export const assertNotSignInType = (type: ExternalConnectionAuthType) => {
    if (type === 'oauth_authorization_code') {
        throw new ParameterError(
            'Signed-in connections are set up by signing in from Live sources',
        );
    }
};

/**
 * Applies an update to a stored connection and validates the result. A saved
 * secret is kept only while its auth type and credential destinations stay.
 */
export const resolveConnectionUpdate = (
    existing: ExternalConnection,
    data: UpdateExternalConnection,
): ExternalConnection => {
    const resultingType = data.type ?? existing.type;
    const typeChanged = data.type !== undefined && data.type !== existing.type;
    const originChanged =
        data.origin !== undefined &&
        normalizeCredentialUrlOrigin(data.origin) !==
            normalizeCredentialUrlOrigin(existing.origin);
    const keepsOAuthClientCredentialsType =
        existing.type === 'oauth_client_credentials' &&
        resultingType === 'oauth_client_credentials';
    const oauthTokenUrlChanged =
        keepsOAuthClientCredentialsType &&
        data.oauthTokenUrl !== undefined &&
        normalizeCredentialUrlHref(data.oauthTokenUrl ?? '') !==
            normalizeCredentialUrlHref(existing.oauthTokenUrl ?? '');
    const oauthClientIdChanged =
        keepsOAuthClientCredentialsType &&
        data.oauthClientId !== undefined &&
        data.oauthClientId !== existing.oauthClientId;

    // A stored secret is valid only for its current auth type and credential
    // destinations. Changing one requires the caller to supply a new one.
    if (
        originChanged &&
        !typeChanged &&
        data.secret === undefined &&
        existing.hasSecret
    ) {
        throw new ParameterError(
            'Re-enter the secret to change the origin: a saved secret is never sent to a new origin',
        );
    }
    let hasSecretAfter: boolean;
    if (data.secret === null) {
        hasSecretAfter = false;
    } else if (data.secret) {
        hasSecretAfter = true;
    } else {
        hasSecretAfter =
            !typeChanged &&
            !originChanged &&
            !oauthTokenUrlChanged &&
            !oauthClientIdChanged &&
            existing.hasSecret;
    }

    // Type-specific fields never carry across auth type changes and are
    // cleared when they do not belong to the resulting type.
    const resolveTypeField = <T>(
        belongsToResultingType: boolean,
        patchValue: T | undefined,
        existingValue: T,
    ): T | null => {
        if (!belongsToResultingType) return null;
        if (patchValue !== undefined) return patchValue;
        return typeChanged ? null : existingValue;
    };
    const apiKeyName = resolveTypeField(
        resultingType === 'api_key',
        data.apiKeyName,
        existing.apiKeyName,
    );
    const apiKeyLocation = resolveTypeField(
        resultingType === 'api_key',
        data.apiKeyLocation,
        existing.apiKeyLocation,
    );
    const oauthScopes = resolveTypeField(
        resultingType === 'google_service_account' ||
            resultingType === 'oauth_client_credentials',
        data.oauthScopes,
        existing.oauthScopes,
    );
    const usesOAuthClient =
        resultingType === 'oauth_client_credentials' ||
        resultingType === 'oauth_authorization_code';
    const oauthTokenUrl = resolveTypeField(
        usesOAuthClient,
        data.oauthTokenUrl,
        existing.oauthTokenUrl,
    );
    const oauthClientId = resolveTypeField(
        usesOAuthClient,
        data.oauthClientId,
        existing.oauthClientId,
    );
    const oauthClientAuthMethod = resolveTypeField(
        resultingType === 'oauth_client_credentials',
        data.oauthClientAuthMethod,
        existing.oauthClientAuthMethod,
    );

    const resolved = withApiSourceAccessRules<ExternalConnection>({
        ...existing,
        name: data.name ?? existing.name,
        type: resultingType,
        origin: data.origin ?? existing.origin,
        allowBrowserImages:
            data.allowBrowserImages ?? existing.allowBrowserImages,
        allowDataAppBuilderLinking:
            data.allowDataAppBuilderLinking ??
            existing.allowDataAppBuilderLinking,
        forwardUserIdentity:
            data.forwardUserIdentity ?? existing.forwardUserIdentity ?? false,
        instructions:
            data.instructions !== undefined
                ? data.instructions
                : existing.instructions,
        allowedPathPrefixes:
            data.allowedPathPrefixes ?? existing.allowedPathPrefixes,
        allowedMethods: data.allowedMethods ?? existing.allowedMethods,
        allowedContentTypes:
            data.allowedContentTypes ?? existing.allowedContentTypes,
        responseMaxBytes: data.responseMaxBytes ?? existing.responseMaxBytes,
        requestMaxBytes: data.requestMaxBytes ?? existing.requestMaxBytes,
        timeoutMs: data.timeoutMs ?? existing.timeoutMs,
        rateLimitPerMinute:
            data.rateLimitPerMinute !== undefined
                ? data.rateLimitPerMinute
                : existing.rateLimitPerMinute,
        apiKeyName,
        apiKeyLocation,
        oauthScopes,
        oauthTokenUrl,
        oauthClientId,
        oauthClientAuthMethod,
        customHeaders:
            data.customHeaders !== undefined
                ? data.customHeaders
                : existing.customHeaders,
        apiSource:
            data.apiSource !== undefined
                ? data.apiSource
                : (existing.apiSource ?? null),
        hasSecret: hasSecretAfter,
    });

    // A disconnected live source stays valid while its sign-in is left alone
    const staysDisconnected =
        existing.kind === 'live_source' &&
        !existing.hasSecret &&
        !typeChanged &&
        !originChanged &&
        !oauthTokenUrlChanged &&
        !oauthClientIdChanged;
    validateExternalConnectionConfig(
        resolved,
        hasSecretAfter || staysDisconnected,
        { awaitingSignIn: staysDisconnected },
    );
    validateApiSourceConnection({ ...resolved, secret: data.secret });
    // A secret-less same-type update keeps the already-validated stored
    // keyfile; only a replacement keyfile needs parsing again.
    if (resultingType === 'google_service_account' && data.secret) {
        validateServiceAccountKeyfile(data.secret);
    }

    return resolved;
};

/** An in-memory connection for testing settings before they are saved. */
export const toUnsavedConnection = (
    projectUuid: string,
    organizationUuid: string,
    data: CreateExternalConnection,
): ExternalConnection => ({
    externalConnectionUuid: UNSAVED_CONNECTION_UUID,
    projectUuid,
    organizationUuid,
    name: data.name,
    slug: 'unsaved',
    type: data.type,
    origin: data.origin,
    allowBrowserImages: data.allowBrowserImages ?? false,
    allowDataAppBuilderLinking: data.allowDataAppBuilderLinking ?? false,
    forwardUserIdentity: data.forwardUserIdentity ?? false,
    instructions: data.instructions ?? null,
    allowedPathPrefixes: data.allowedPathPrefixes,
    allowedMethods: data.allowedMethods,
    allowedContentTypes: data.allowedContentTypes,
    responseMaxBytes:
        data.responseMaxBytes ?? EXTERNAL_CONNECTION_DEFAULTS.responseMaxBytes,
    requestMaxBytes:
        data.requestMaxBytes ?? EXTERNAL_CONNECTION_DEFAULTS.requestMaxBytes,
    timeoutMs: data.timeoutMs ?? EXTERNAL_CONNECTION_DEFAULTS.timeoutMs,
    rateLimitPerMinute: data.rateLimitPerMinute ?? null,
    apiKeyName: data.apiKeyName ?? null,
    apiKeyLocation: data.apiKeyLocation ?? null,
    oauthScopes: data.oauthScopes ?? null,
    oauthTokenUrl: data.oauthTokenUrl ?? null,
    oauthClientId: data.oauthClientId ?? null,
    oauthClientAuthMethod: data.oauthClientAuthMethod ?? null,
    customHeaders: data.customHeaders ?? null,
    apiSource: data.apiSource ?? null,
    hasSecret: Boolean(data.secret),
    createdByUserUuid: null,
    updatedByUserUuid: null,
    createdAt: new Date(),
    updatedAt: new Date(),
});
