import {
    EXTERNAL_CONNECTION_IDENTITY_HEADERS,
    getErrorMessage,
    ParameterError,
    UnexpectedServerError,
    WarehouseConnectionError,
    type Account,
    type ExternalConnection,
    type ExternalConnectionMethod,
    type ExternalFetchResponse,
} from '@lightdash/common';
import { type LightdashConfig } from '../../../config/parseConfig';
import type { BaseService } from '../../../services/BaseService';
import { findAccessRule } from '../../../services/QuerySourceService/live/integration';
import { type LiveAccessRule } from '../../../services/QuerySourceService/live/types';
import {
    secureFetch,
    SecureFetchError,
    type AllowedPrivateHostCidrs,
} from '../../../utils/secureFetch/secureFetch';
import { type ExternalConnectionModel } from '../../models/ExternalConnectionModel';
import { type GoogleServiceAccountTokenProvider } from './GoogleServiceAccountTokenProvider';
import {
    isAccessTokenFresh,
    OAuthGrantRejectedError,
    parseStoredOAuthTokens,
    serializeStoredOAuthTokens,
    type OAuthAuthorizationCodeClientConfig,
    type OAuthAuthorizationCodeTokenClient,
} from './OAuthAuthorizationCodeTokenClient';
import {
    type OAuthClientCredentialsConfig,
    type OAuthClientCredentialsTokenProvider,
} from './OAuthClientCredentialsTokenProvider';
import { getOAuthClientSecret } from './oauthClients';
import {
    assertSafeApiKeyHeaderName,
    buildOutboundUrl,
    filterExternalResponseHeaders,
    normalizeAndValidatePath,
    serializeRequestBody,
    validateCustomHeaders,
} from './proxyValidation';
import { redactCredentials } from './redactCredentials';

/** Stands in for the uuid of a connection tested before it is saved. */
export const UNSAVED_CONNECTION_UUID = 'unsaved';

type ConnectionFetcherArguments = {
    allowedPrivateHostCidrs: AllowedPrivateHostCidrs;
    externalConnectionModel: Pick<
        ExternalConnectionModel,
        'updateSecretLocked'
    >;
    googleTokenProvider: GoogleServiceAccountTokenProvider;
    oauthClientCredentialsTokenProvider: OAuthClientCredentialsTokenProvider;
    oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;
    lightdashConfig: Pick<LightdashConfig, 'liveSources' | 'auth'>;
    /** A live source's access rules, for callers that did not read them. */
    getLiveAccessRules: (
        connection: ExternalConnection,
    ) => Promise<LiveAccessRule[]>;
    logger: BaseService['logger'];
};

/**
 * The guarded HTTP fetch shared by data app proxy calls, connection tests and
 * live source queries: path allowlist, auth, sign-in token refresh and the
 * private-host guard.
 */
export class ConnectionFetcher {
    private readonly allowedPrivateHostCidrs: AllowedPrivateHostCidrs;

    private readonly externalConnectionModel: ConnectionFetcherArguments['externalConnectionModel'];

    private readonly googleTokenProvider: GoogleServiceAccountTokenProvider;

    private readonly oauthClientCredentialsTokenProvider: OAuthClientCredentialsTokenProvider;

    private readonly oauthAuthorizationCodeTokenClient: OAuthAuthorizationCodeTokenClient;

    private readonly lightdashConfig: ConnectionFetcherArguments['lightdashConfig'];

    private readonly getLiveAccessRules: ConnectionFetcherArguments['getLiveAccessRules'];

    private readonly logger: ConnectionFetcherArguments['logger'];

    constructor(args: ConnectionFetcherArguments) {
        this.allowedPrivateHostCidrs = args.allowedPrivateHostCidrs;
        this.externalConnectionModel = args.externalConnectionModel;
        this.googleTokenProvider = args.googleTokenProvider;
        this.oauthClientCredentialsTokenProvider =
            args.oauthClientCredentialsTokenProvider;
        this.oauthAuthorizationCodeTokenClient =
            args.oauthAuthorizationCodeTokenClient;
        this.lightdashConfig = args.lightdashConfig;
        this.getLiveAccessRules = args.getLiveAccessRules;
        this.logger = args.logger;
    }

    private static signInExpiredError(connection: ExternalConnection) {
        return new WarehouseConnectionError(
            `The sign-in for live source "${connection.name}" expired or was revoked. Reconnect it in Live sources.`,
        );
    }

    /**
     * A usable access token. Refreshes run under the secret's row lock:
     * refresh tokens rotate, so two concurrent refreshes would lock each other out.
     */
    async getAuthorizationCodeAccessToken(
        connection: ExternalConnection,
        secret: string | null,
        rejectedAccessToken: string | null,
    ): Promise<string> {
        const stored = parseStoredOAuthTokens(secret);
        if (!stored || !connection.oauthTokenUrl || !connection.oauthClientId) {
            throw ConnectionFetcher.signInExpiredError(connection);
        }
        if (
            rejectedAccessToken === null &&
            isAccessTokenFresh(stored, Date.now())
        ) {
            return stored.accessToken;
        }
        const knownAccessToken = rejectedAccessToken ?? stored.accessToken;
        const client: OAuthAuthorizationCodeClientConfig = {
            tokenUrl: connection.oauthTokenUrl,
            clientId: connection.oauthClientId,
            clientSecret: getOAuthClientSecret(
                this.lightdashConfig,
                connection.oauthClientId,
            ),
        };

        let latestSecret: string | null;
        try {
            latestSecret =
                await this.externalConnectionModel.updateSecretLocked(
                    connection.externalConnectionUuid,
                    async (current) => {
                        const latest = parseStoredOAuthTokens(current);
                        // Another request refreshed while this one waited for the lock.
                        if (
                            latest &&
                            latest.accessToken !== knownAccessToken &&
                            isAccessTokenFresh(latest, Date.now())
                        ) {
                            return null;
                        }
                        if (!latest?.refreshToken) {
                            throw new OAuthGrantRejectedError(
                                'No refresh token is stored',
                            );
                        }
                        return serializeStoredOAuthTokens(
                            await this.oauthAuthorizationCodeTokenClient.refresh(
                                client,
                                latest.refreshToken,
                            ),
                        );
                    },
                );
        } catch (error) {
            if (error instanceof OAuthGrantRejectedError) {
                throw ConnectionFetcher.signInExpiredError(connection);
            }
            this.logger.warn(
                `Refreshing the access token of connection ${
                    connection.externalConnectionUuid
                } failed: ${getErrorMessage(error)}`,
            );
            throw new UnexpectedServerError(
                `Could not refresh the sign-in for live source "${connection.name}". Try again shortly.`,
            );
        }
        const latest = parseStoredOAuthTokens(latestSecret);
        if (!latest) {
            throw ConnectionFetcher.signInExpiredError(connection);
        }
        return latest.accessToken;
    }

    /**
     * Validate + build + inject + fetch + bound. NO authz, NO rate limit, NO
     * alias resolution — those live in the caller so M5's testConnection can
     * reuse this exact path with an admin-supplied connection.
     */
    async executeExternalFetch(
        connection: ExternalConnection,
        secret: string | null,
        req: {
            method: ExternalConnectionMethod;
            path: string;
            query?: Record<string, string>;
            /** Set only by connectors, never by a proxy caller. */
            rawQuery?: string;
            body?: unknown;
        },
        context: {
            account: Account;
            appUuid: string | null;
            /** A live source's rules, when the caller already read them. */
            liveAccessRules?: LiveAccessRule[];
            /** Set by the integration transport, which may wait longer than other callers. */
            maxTimeoutMs?: number;
        },
    ): Promise<{
        response: ExternalFetchResponse;
        requestBytes: number;
        responseBytes: number;
    }> {
        // Validate + normalize the path against the allowlist. A live
        // source allows a method and path together, by its access rules.
        const liveAccessRules = connection.apiSource
            ? (context.liveAccessRules ??
              (await this.getLiveAccessRules(connection)))
            : null;
        const validatedPath = normalizeAndValidatePath(
            req.path,
            liveAccessRules
                ? (path) =>
                      findAccessRule(liveAccessRules, {
                          method: req.method as LiveAccessRule['method'],
                          path,
                      }) !== undefined
                : connection.allowedPathPrefixes,
        );

        // Start from the app's query; add api_key-in-query if configured.
        const query: Record<string, string> = { ...(req.query ?? {}) };
        const headers: Record<string, string> = {};
        let oauthAccessToken: string | null = null;
        // Every credential this request carries, to keep out of the response
        const sentCredentials = new Set<string>();

        // Admin-configured static headers (e.g. anthropic-version), applied
        // BEFORE auth and Content-Type so proxy-set headers always win.
        // Re-validated at send time so a bad stored row fails closed.
        if (connection.customHeaders) {
            validateCustomHeaders(
                connection.customHeaders,
                connection.apiKeyLocation === 'header'
                    ? connection.apiKeyName
                    : null,
            );
            Object.assign(headers, connection.customHeaders);
        }

        if (connection.type === 'bearer_token') {
            // Fail closed: an authenticated connection must never fall through
            // to an unauthenticated upstream call.
            if (!secret) {
                throw new ParameterError(
                    'Connection is missing its bearer token',
                );
            }
            headers.Authorization = `Bearer ${secret}`;
            sentCredentials.add(secret);
        } else if (connection.type === 'api_key') {
            if (!secret || !connection.apiKeyName) {
                throw new ParameterError(
                    'Connection is missing its api key configuration',
                );
            }
            sentCredentials.add(secret);
            if (connection.apiKeyLocation === 'header') {
                // Stored config controls this header name, and the proxy is
                // where it becomes an outbound request — reject sensitive and
                // hop-by-hop headers (Host, Cookie, Content-Length, ...).
                assertSafeApiKeyHeaderName(connection.apiKeyName);
                headers[connection.apiKeyName] = secret;
            } else if (connection.apiKeyLocation === 'query') {
                query[connection.apiKeyName] = secret;
            } else {
                throw new ParameterError(
                    'Connection has an invalid api key location',
                );
            }
        } else if (connection.type === 'google_service_account') {
            // Fail closed: mint a short-lived Google access token from the stored
            // service account keyfile + scopes and inject it as a bearer token.
            if (!secret) {
                throw new ParameterError(
                    'Connection is missing its service account key',
                );
            }
            const scopes = connection.oauthScopes ?? [];
            if (scopes.length === 0) {
                throw new ParameterError(
                    'Connection is missing its OAuth scopes',
                );
            }
            let accessToken: string;
            try {
                accessToken = await this.googleTokenProvider.getAccessToken(
                    secret,
                    scopes,
                );
            } catch {
                // No library/upstream detail reaches the client.
                throw new ParameterError(
                    'Failed to obtain Google access token',
                );
            }
            headers.Authorization = `Bearer ${accessToken}`;
            sentCredentials.add(accessToken);
        } else if (connection.type === 'oauth_client_credentials') {
            if (
                !secret ||
                !connection.oauthTokenUrl ||
                !connection.oauthClientId ||
                !connection.oauthClientAuthMethod
            ) {
                throw new ParameterError(
                    'Connection is missing its OAuth client credentials configuration',
                );
            }
            try {
                oauthAccessToken =
                    await this.oauthClientCredentialsTokenProvider.getAccessToken(
                        {
                            tokenUrl: connection.oauthTokenUrl,
                            clientId: connection.oauthClientId,
                            clientAuthMethod: connection.oauthClientAuthMethod,
                            scopes: connection.oauthScopes ?? [],
                        },
                        secret,
                    );
                headers.Authorization = `Bearer ${oauthAccessToken}`;
                sentCredentials.add(oauthAccessToken);
            } catch {
                throw new ParameterError('Failed to obtain OAuth access token');
            }
        } else if (connection.type === 'oauth_authorization_code') {
            oauthAccessToken = await this.getAuthorizationCodeAccessToken(
                connection,
                secret,
                null,
            );
            headers.Authorization = `Bearer ${oauthAccessToken}`;
            sentCredentials.add(oauthAccessToken);
        }
        // type === 'none' → no auth injected.

        // Identity comes only from the authenticated principal and the resolved
        // connection/app context. Missing attributes are omitted, not invented.
        // In particular, embed user IDs are not Lightdash user UUIDs.
        if (connection.forwardUserIdentity === true) {
            const { user } = context.account;
            headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.organizationId] =
                connection.organizationUuid;
            headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.projectId] =
                connection.projectUuid;
            if (context.appUuid) {
                headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.appId] =
                    context.appUuid;
            }
            if (user.type === 'registered') {
                headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.userId] =
                    user.userUuid;
            }
            if (user.email) {
                headers[EXTERNAL_CONNECTION_IDENTITY_HEADERS.userEmail] =
                    user.email;
            }
        }

        // Build the outbound URL server-side (host pinned to origin).
        let url: string;
        try {
            url = buildOutboundUrl(
                connection.origin,
                validatedPath,
                query,
                req.rawQuery,
            );
        } catch (error) {
            if (error instanceof ParameterError) {
                throw error;
            }
            throw new ParameterError('Failed to build outbound URL');
        }

        // Cap the serialized query string length for all methods (incl. GET).
        const urlObj = new URL(url);
        if (
            Buffer.byteLength(urlObj.search, 'utf8') >
            connection.requestMaxBytes
        ) {
            throw new ParameterError(
                `Query string exceeds the maximum of ${connection.requestMaxBytes} bytes`,
            );
        }

        // Non-GET body: server-serialized JSON with server-set Content-Type.
        let body: string | undefined;
        let requestBytes = 0;
        if (req.method !== 'GET') {
            const serialized = serializeRequestBody(req.body);
            if (serialized.bytes > connection.requestMaxBytes) {
                throw new ParameterError(
                    `Request body exceeds the maximum of ${connection.requestMaxBytes} bytes`,
                );
            }
            body = serialized.json;
            requestBytes = serialized.bytes;
            headers['Content-Type'] = 'application/json';
        }

        // Delegate to the SSRF-hardened fetch
        const fetchResource = () =>
            secureFetch(url, {
                method: req.method,
                body,
                headers,
                timeoutMs: connection.timeoutMs,
                maxTimeoutMs: context.maxTimeoutMs,
                maxResponseBytes: connection.responseMaxBytes,
                allowedContentTypes: connection.allowedContentTypes,
                allowedPrivateHostCidrs: this.allowedPrivateHostCidrs,
            });

        let fetched;
        try {
            fetched = await fetchResource();

            // A resource server can revoke a cached token before its advertised
            // expiry. Refresh and replay once; never loop on persistent 401s.
            if (
                fetched.status === 401 &&
                connection.type === 'oauth_client_credentials' &&
                secret &&
                connection.oauthTokenUrl &&
                connection.oauthClientId &&
                connection.oauthClientAuthMethod
            ) {
                const oauthConfig: OAuthClientCredentialsConfig = {
                    tokenUrl: connection.oauthTokenUrl,
                    clientId: connection.oauthClientId,
                    clientAuthMethod: connection.oauthClientAuthMethod,
                    scopes: connection.oauthScopes ?? [],
                };
                if (oauthAccessToken) {
                    this.oauthClientCredentialsTokenProvider.invalidateAccessToken(
                        oauthConfig,
                        secret,
                        oauthAccessToken,
                    );
                }
                oauthAccessToken =
                    await this.oauthClientCredentialsTokenProvider.getAccessToken(
                        oauthConfig,
                        secret,
                    );
                headers.Authorization = `Bearer ${oauthAccessToken}`;
                sentCredentials.add(oauthAccessToken);
                fetched = await fetchResource();
            } else if (
                fetched.status === 401 &&
                connection.type === 'oauth_authorization_code' &&
                oauthAccessToken
            ) {
                oauthAccessToken = await this.getAuthorizationCodeAccessToken(
                    connection,
                    secret,
                    oauthAccessToken,
                );
                headers.Authorization = `Bearer ${oauthAccessToken}`;
                sentCredentials.add(oauthAccessToken);
                fetched = await fetchResource();
            }
        } catch (error) {
            // SecureFetchError propagates: the caller decides how much detail
            // to expose (runtime proxy: reason only; admin test tool: message).
            if (error instanceof SecureFetchError) {
                throw error;
            }
            throw new ParameterError('Upstream request failed');
        }

        // Parse body by content type. Recognize application/json and any
        // structured-syntax "+json" suffix (RFC 6839), e.g. application/geo+json.
        const mediaType = fetched.contentType
            .split(';')[0]
            .trim()
            .toLowerCase();
        const isJson =
            mediaType === 'application/json' || mediaType.endsWith('+json');
        // An upstream can echo a request's headers or URL. Remove every
        // credential it was sent, stored or minted, before any response
        // reaches an app, browser, or saved test sample.
        const safeBodyText = redactCredentials(
            fetched.bodyText,
            sentCredentials,
        );
        let parsedBody: unknown = safeBodyText;
        if (isJson) {
            try {
                parsedBody = JSON.parse(safeBodyText);
            } catch {
                parsedBody = safeBodyText; // fall back to raw string
            }
        }

        return {
            response: {
                status: fetched.status,
                contentType: fetched.contentType,
                headers: Object.fromEntries(
                    Object.entries(
                        filterExternalResponseHeaders({
                            headers: fetched.headers,
                            requestUrl: url,
                            queryApiKeyName:
                                connection.type === 'api_key' &&
                                connection.apiKeyLocation === 'query'
                                    ? connection.apiKeyName
                                    : null,
                        }),
                    ).map(([name, value]) => [
                        name,
                        redactCredentials(value, sentCredentials),
                    ]),
                ),
                body: parsedBody,
            },
            requestBytes,
            responseBytes: Buffer.byteLength(fetched.bodyText, 'utf8'),
        };
    }

    /**
     * Runs one request for the admin-only test endpoints, forwarding the
     * blocked reason's detail the runtime proxy withholds: the caller manages
     * the connection, so the detail helps them fix it.
     */
    async executeTestFetch(
        connection: ExternalConnection,
        secret: string | null,
        req: {
            method: ExternalConnectionMethod;
            path: string;
            query?: Record<string, string>;
            body?: unknown;
        },
        account: Account,
    ): Promise<ExternalFetchResponse> {
        try {
            const { response } = await this.executeExternalFetch(
                connection,
                secret,
                req,
                { account, appUuid: null },
            );
            return response;
        } catch (error) {
            if (error instanceof SecureFetchError) {
                throw new ParameterError(
                    `Upstream request was blocked (${error.reason}): ${error.message}`,
                );
            }
            throw error;
        }
    }
}
