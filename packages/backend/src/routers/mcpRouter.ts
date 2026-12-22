import {
    AgentActorSurface,
    ApiKeyAccount,
    assertUnreachable,
    ForbiddenError,
    getErrorMessage,
    LightdashError,
    MissingConfigError,
    OauthAccount,
    ParameterError,
    ServiceAcctAccount,
    UserAttributeValueMap,
} from '@lightdash/common';
// eslint-disable-next-line import/extensions
import { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
// eslint-disable-next-line import/extensions
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
// eslint-disable-next-line import/extensions
import { isInitializeRequest as isSdkInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'crypto';
import express, { type RequestHandler, type Router } from 'express';
import { IncomingMessage } from 'http';
import { validate as isValidUuid } from 'uuid';
import { z } from 'zod';
import { assertOAuthMcpToolAllowed } from '../auth/oauthScopes/mcpTools';
import { requireOperationAccess } from '../auth/operationAccess/guardedOperations';
import { allowApiKeyAuthentication } from '../controllers/authentication';
import {
    isAuthenticated,
    unauthorisedInDemo,
} from '../controllers/authentication/middlewares';
import {
    ExtraContext,
    isProjectScopedMcpTool,
    MCP_SUPPORTED_PROTOCOL_VERSIONS,
    McpService,
    type McpServerToolOptions,
} from '../ee/services/McpService/McpService';
import Logger from '../logging/logger';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../services/AiAccessService/agentExecutionContext';
import { userAttributeOverridesSchema } from '../services/UserAttributesService/UserAttributeUtils';
import {
    aliasMcpBearerPersonalAccessToken,
    getMcpResourceMetadataChallenge,
    refuseMcpPersonalAccessToken,
} from './mcpAuthentication';
import {
    formatMcpRequestLogFields,
    getMcpRequestLogFields,
} from './mcpRequestLog';

const mcpRouter: Router = express.Router({ mergeParams: true });

function getMcpService(req: express.Request): McpService {
    try {
        return req.services.getMcpService();
    } catch (e) {
        throw new MissingConfigError('MCP service not available');
    }
}

const MCP_USER_ATTRIBUTE_HEADER = 'X-Lightdash-User-Attributes';
const MCP_AGENT_HEADER = 'X-Lightdash-Agent';
const MCP_PROJECT_HEADER = 'X-Lightdash-Project';

/**
 * Extracts the project binding from the project-specific route or the legacy
 * X-Lightdash-Project header. Project-level permissions are enforced by the
 * services invoked by each MCP tool.
 */
export function extractMcpProjectUuid(
    req: Pick<express.Request, 'headers' | 'params'>,
    invalidHeader: 'ignore' | 'reject',
): string | undefined {
    const routeProjectUuid = req.params.projectUuid;
    if (routeProjectUuid !== undefined) {
        if (!isValidUuid(routeProjectUuid)) {
            throw new ParameterError('Invalid project UUID in MCP URL');
        }
        return routeProjectUuid;
    }

    const headerValue = req.headers[MCP_PROJECT_HEADER.toLowerCase()];
    if (!headerValue || typeof headerValue !== 'string') {
        return undefined;
    }
    if (isValidUuid(headerValue)) {
        return headerValue;
    }
    switch (invalidHeader) {
        case 'ignore':
            Logger.warn(`Invalid ${MCP_PROJECT_HEADER} header: not a UUID`);
            return undefined;
        case 'reject':
            throw new ParameterError(
                'Invalid X-Lightdash-Project header: expected a project UUID',
            );
        default:
            return assertUnreachable(
                invalidHeader,
                'Unknown invalid header policy',
            );
    }
}

export function extractMcpAgentUuid(
    req: Pick<express.Request, 'headers'>,
): string | undefined {
    const headerValue = req.headers[MCP_AGENT_HEADER.toLowerCase()];
    if (typeof headerValue !== 'string') {
        return undefined;
    }
    if (!isValidUuid(headerValue)) {
        throw new ParameterError(
            'Invalid X-Lightdash-Agent header: expected an AI agent UUID',
        );
    }
    return headerValue;
}

/**
 * Extracts user attribute overrides from the X-Lightdash-User-Attributes header.
 * Header value should be a JSON object with string or string[] values.
 * Example: {"organizer_id": "123"} or {"organizer_id": ["123", "456"]}
 */
function extractUserAttributesFromHeader(
    req: express.Request,
): UserAttributeValueMap | undefined {
    const headerValue = req.headers[MCP_USER_ATTRIBUTE_HEADER.toLowerCase()];
    if (!headerValue || typeof headerValue !== 'string') {
        return undefined;
    }

    try {
        const parsed = JSON.parse(headerValue);
        const result = userAttributeOverridesSchema.safeParse(parsed);

        if (!result.success) {
            Logger.warn(
                `Invalid ${MCP_USER_ATTRIBUTE_HEADER} header: ${result.error.message}`,
            );
            return undefined;
        }

        return Object.keys(result.data).length > 0 ? result.data : undefined;
    } catch (e) {
        Logger.warn(
            `Failed to parse ${MCP_USER_ATTRIBUTE_HEADER} header: ${getErrorMessage(
                e,
            )}`,
        );
        return undefined;
    }
}

const legacyToolCallSchema = z
    .object({
        method: z.literal('tools/call'),
        params: z
            .object({
                name: z.string(),
                arguments: z.record(z.string(), z.unknown()).optional(),
            })
            .passthrough(),
    })
    .passthrough();

const injectLegacyToolScope = (
    body: unknown,
    scope: { projectUuid: string; agentUuid: string | null },
): { body: unknown; injected: boolean } => {
    const toolCall = legacyToolCallSchema.safeParse(body);
    if (
        !toolCall.success ||
        !isProjectScopedMcpTool(toolCall.data.params.name) ||
        toolCall.data.params.arguments?.projectUuid !== undefined
    ) {
        return { body, injected: false };
    }

    return {
        body: {
            ...toolCall.data,
            params: {
                ...toolCall.data.params,
                arguments: {
                    projectUuid: scope.projectUuid,
                    ...(scope.agentUuid ? { agentUuid: scope.agentUuid } : {}),
                    ...toolCall.data.params.arguments,
                },
            },
        },
        injected: true,
    };
};

const MCP_PROTOCOL_VERSION_HEADER = 'MCP-Protocol-Version';

function extractProtocolVersionFromHeader(
    req: express.Request,
): string | undefined {
    const headerValue = req.headers[MCP_PROTOCOL_VERSION_HEADER.toLowerCase()];
    return typeof headerValue === 'string' ? headerValue : undefined;
}

// Mirrors the transport's own check, which skips initialize and otherwise
// reports the rejection to Sentry through the wrapped MCP server.
export function isUnsupportedProtocolVersion(
    body: unknown,
    protocolVersion: string | undefined,
): protocolVersion is string {
    if (
        protocolVersion === undefined ||
        MCP_SUPPORTED_PROTOCOL_VERSIONS.includes(protocolVersion)
    ) {
        return false;
    }
    const messages: unknown[] = Array.isArray(body) ? body : [body];
    return !messages.some(isSdkInitializeRequest);
}

/**
 * Only single-message bodies are inspected: a method inside a JSON-RPC batch
 * array is missed (batching was removed in protocol 2025-06-18, so this only
 * affects older clients).
 */
function getJsonRpcMethod(req: express.Request): string | undefined {
    const { body }: { body: unknown } = req;
    return typeof body === 'object' &&
        body !== null &&
        'method' in body &&
        typeof body.method === 'string'
        ? body.method
        : undefined;
}

function isInitializeRequest(req: express.Request): boolean {
    return getJsonRpcMethod(req) === 'initialize';
}

function isToolsListRequest(req: express.Request): boolean {
    return getJsonRpcMethod(req) === 'tools/list';
}

const MCP_SESSION_ID_HEADER = 'Mcp-Session-Id';

/**
 * The transport is stateless, so the session id is purely an analytics
 * correlation token: minted on initialize, echoed back by spec-compliant
 * clients on every subsequent request, never used as server-side state.
 * Only UUIDs (the shape we mint) are accepted back — anything else is
 * dropped rather than persisted.
 */
function extractSessionIdFromHeader(req: express.Request): string | undefined {
    const headerValue = req.headers[MCP_SESSION_ID_HEADER.toLowerCase()];
    if (typeof headerValue !== 'string' || !isValidUuid(headerValue)) {
        return undefined;
    }
    return headerValue;
}

/**
 * Reads the client identity from an MCP initialize request body
 * ({ method: 'initialize', params: { clientInfo: { name, version } } }).
 * Non-initialize requests never carry clientInfo (stateless transport).
 */
function extractClientInfoFromInitialize(
    req: express.Request,
): { name: string; version: string | null } | undefined {
    if (!isInitializeRequest(req)) {
        return undefined;
    }
    const { body } = req as { body: object };
    const params =
        'params' in body && typeof body.params === 'object'
            ? (body.params as { clientInfo?: unknown })
            : undefined;
    const clientInfo = params?.clientInfo;
    if (
        typeof clientInfo !== 'object' ||
        clientInfo === null ||
        !('name' in clientInfo) ||
        typeof clientInfo.name !== 'string' ||
        clientInfo.name.length === 0
    ) {
        return undefined;
    }
    const version =
        'version' in clientInfo && typeof clientInfo.version === 'string'
            ? clientInfo.version
            : null;
    return { name: clientInfo.name, version };
}

/*
MCP servers MUST use the HTTP header WWW-Authenticate when returning a 401 Unauthorized to indicate
the location of the resource server metadata URL as described in RFC9728 Section 5.1 "WWW-Authenticate Response".
https://www.rfc-editor.org/rfc/rfc9728#section-5.1
*/
const returnHeaderIfUnauthenticated = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
) => {
    if (req.account?.isAuthenticated()) {
        next();
    } else {
        const authHeaderPresent = !!req.headers.authorization;
        Logger.warn(
            `[MCP] Auth failed — header present: ${authHeaderPresent}, account: ${req.account?.authentication?.type ?? 'none'}`,
        );
        res.set(
            'WWW-Authenticate',
            getMcpResourceMetadataChallenge(
                req.services.getOauthService().getSiteUrl(),
            ),
        );
        res.status(401).json({ error: 'Unauthorized' });
    }
};

// Passport 401s credential-less requests itself, hiding the WWW-Authenticate header OAuth discovery needs
const authenticateOnlyWithCredentials: RequestHandler = (req, res, next) => {
    if (!req.headers.authorization && !req.isAuthenticated()) {
        next();
        return;
    }
    allowApiKeyAuthentication(req, res, next);
};

// MCP endpoint - supports Streamable HTTP
// Keep the MCP router as raw Express because:
// - MCP protocol requirements don't align with REST/TSOA patterns
// - We need full control over HTTP streaming and headers
// - It follows the same pattern as other protocol-specific endpoints (OAuth)
mcpRouter.all(
    ['/', '/projects/:projectUuid'],
    // Demo mode shares one logged-in user; MCP would let it write content and
    // run raw SQL, so refuse the whole endpoint.
    unauthorisedInDemo,
    aliasMcpBearerPersonalAccessToken,
    authenticateOnlyWithCredentials,
    requireOperationAccess('mcpRouter.handle'),
    returnHeaderIfUnauthenticated,
    // After the 401 above, so discovery still gets its header; this refuses a
    // deactivated user, whichever credential it presents.
    isAuthenticated,
    async (req, res) => {
        try {
            const authType = req.account?.authentication?.type ?? 'none';
            const userEmail = req.user?.email ?? 'unknown';
            const requestLogFields = getMcpRequestLogFields(req.body);
            Logger.info(
                `[MCP] ${req.method} request — auth: ${authType}, user: ${userEmail}, ${formatMcpRequestLogFields(requestLogFields)}`,
                requestLogFields,
            );

            const mcpService = getMcpService(req);
            const { account } = req;
            if (!account) {
                throw new ForbiddenError('MCP request is missing an account');
            }
            mcpService.canAccessMcp(account);

            // Check if MCP is enabled (either via config or AI Copilot flag)
            const isEnabled = await mcpService.isEnabled(req.user!);
            if (!isEnabled) {
                throw new ForbiddenError('MCP is not enabled');
            }

            // MCP always runs as an agent; a PAT only identifies the person
            if (
                account.isPatUser() &&
                (await mcpService.isAgentIdentityEnabled(req.user!)) &&
                !(await mcpService.admitPatWithAgentIdentity(account))
            ) {
                Logger.warn(
                    '[MCP] Refused personal access token: agent identity is on',
                );
                refuseMcpPersonalAccessToken(
                    res,
                    req.services.getOauthService().getSiteUrl(),
                );
                return undefined;
            }

            const requestedProject = extractMcpProjectUuid(req, 'ignore');
            if (requestedProject) {
                await mcpService.assertMcpProjectAllowed(
                    req.user!,
                    requestedProject,
                );
            }

            if (req.method === 'GET') {
                // Handle SSE transport for MCP
                res.writeHead(200, {
                    'Content-Type': 'text/event-stream',
                    'Cache-Control': 'no-cache',
                    Connection: 'keep-alive',
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Headers': 'Cache-Control',
                });

                // Keep connection alive with periodic heartbeat
                const heartbeat = setInterval(() => {
                    res.write('event: heartbeat\ndata: {}\n\n');
                }, 30000);

                // Clean up on connection close
                req.on('close', () => {
                    clearInterval(heartbeat);
                });

                // Send initial connection event
                res.write('event: connect\ndata: {"type": "connect"}\n\n');
                return await Promise.resolve();
            }

            if (req.method === 'POST') {
                const protocolVersion = extractProtocolVersionFromHeader(req);
                if (isUnsupportedProtocolVersion(req.body, protocolVersion)) {
                    return res.status(400).json({
                        error: `Unsupported MCP protocol version: ${protocolVersion}`,
                        supportedProtocolVersions:
                            MCP_SUPPORTED_PROTOCOL_VERSIONS,
                    });
                }

                const { user } = req;
                if (!user) {
                    throw new ForbiddenError('MCP request is missing a user');
                }
                // SDK 1.26.0 requires a new server+transport per request in stateless mode
                // to prevent cross-client response data leaks (CVE-2026-25536)
                // See: https://github.com/advisories/GHSA-345p-7cg4-v4c7
                const requestedAgentUuid = extractMcpAgentUuid(req);
                const requestedProjectUuid = extractMcpProjectUuid(
                    req,
                    requestedAgentUuid ? 'reject' : 'ignore',
                );
                const pinnedAgent = requestedAgentUuid
                    ? await mcpService.getPinnedAgent(user, {
                          agentUuid: requestedAgentUuid,
                          projectUuid: requestedProjectUuid,
                      })
                    : null;
                const pinnedProjectUuid =
                    pinnedAgent?.projectUuid ?? requestedProjectUuid;
                if (pinnedProjectUuid) {
                    await mcpService.assertMcpProjectAllowed(
                        user,
                        pinnedProjectUuid,
                    );
                }
                const parsedToolCall = legacyToolCallSchema.safeParse(req.body);
                if (parsedToolCall.success) {
                    assertOAuthMcpToolAllowed(
                        req.user!.ability,
                        parsedToolCall.data.params.name,
                    );
                }
                let legacyContextInjected = false;
                if (
                    parsedToolCall.success &&
                    isProjectScopedMcpTool(parsedToolCall.data.params.name) &&
                    parsedToolCall.data.params.arguments?.projectUuid ===
                        undefined
                ) {
                    const legacyScope = await mcpService.getLegacyToolScope(
                        req.user!,
                        pinnedProjectUuid,
                        pinnedAgent?.uuid,
                    );
                    if (legacyScope) {
                        const injectedRequest = injectLegacyToolScope(
                            req.body,
                            legacyScope,
                        );
                        req.body = injectedRequest.body;
                        legacyContextInjected = injectedRequest.injected;
                    }
                }
                const userAgent = req.account?.requestContext?.userAgent;

                // Minted on initialize and echoed by clients; ties tool calls to
                // the clientInfo their session declared.
                const isInitialize = isInitializeRequest(req);
                const sessionId = isInitialize
                    ? randomUUID()
                    : extractSessionIdFromHeader(req);
                if (isInitialize && sessionId) {
                    res.setHeader(MCP_SESSION_ID_HEADER, sessionId);
                    const clientInfo = extractClientInfoFromInitialize(req);
                    if (clientInfo) {
                        await mcpService.captureClientInfo({
                            user,
                            sessionId,
                            clientName: clientInfo.name,
                            clientVersion: clientInfo.version,
                        });
                    }
                }
                // Content-write tools are only registered when the org-level
                // setting allows it, so admins can lock down MCP edits.
                // run_sql is only registered when the caller has
                // manage:SqlRunner, so viewers don't see (and the LLM doesn't
                // loop on) a tool they can never invoke.
                // These lookups are independent, so resolve them together
                // rather than paying each round trip serially per request.
                const [
                    mcpContentWritesEnabled,
                    scheduledDeliveryEnabled,
                    queryPath,
                    dataAppBuildsEnabled,
                    chartTypeBuildsEnabled,
                    customChartTypesEnabled,
                    agentIdentityEnabled,
                ] = await Promise.all([
                    mcpService.isContentToolsEnabled(
                        req.user!,
                        pinnedProjectUuid,
                    ),
                    mcpService.isCreateScheduledDeliveryEnabled(req.user!),
                    mcpService.resolveQueryPath(
                        req.user!,
                        pinnedProjectUuid ?? null,
                        pinnedAgent,
                    ),
                    mcpService.isDataAppBuildsEnabled(
                        req.user!,
                        pinnedProjectUuid,
                    ),
                    mcpService.isChartTypeBuildsEnabled(
                        req.user!,
                        pinnedProjectUuid,
                    ),
                    mcpService.isCustomChartTypesEnabled(
                        req.user!,
                        pinnedProjectUuid,
                    ),
                    mcpService.isAgentIdentityEnabled(req.user!),
                ]);
                const toolOptions: McpServerToolOptions = {
                    req: {
                        pinnedAgent,
                        pinnedProjectUuid,
                        user: req.user,
                        account: req.account,
                    },
                    featureAvailability: {
                        mcpContentWritesEnabled,
                        scheduledDeliveryEnabled,
                        queryPath,
                        documentsEnabled: true,
                        dataAppBuildsEnabled,
                        chartTypeBuildsEnabled,
                        customChartTypesEnabled,
                        agentIdentityEnabled,
                    },
                };
                const mcpServer = await mcpService.createServer(toolOptions);
                const transport = new StreamableHTTPServerTransport({
                    enableJsonResponse: true,
                    sessionIdGenerator: undefined,
                });
                await mcpServer.connect(transport);
                // The SDK rejects these before any tool wrapper runs, so log them here.
                const servedToolNames = new Set(
                    McpService.getServedToolNames(mcpServer),
                );
                requestLogFields.mcpToolNames
                    .filter((name) => !servedToolNames.has(name))
                    .forEach((mcpRejectedToolName) => {
                        Logger.warn(
                            `[MCP] tools/call rejected — tool not offered: ${mcpRejectedToolName}`,
                            { mcpRejectedToolName },
                        );
                    });

                // Extract user attributes from header (for row-level security)
                const headerUserAttributes =
                    extractUserAttributesFromHeader(req);

                // Add auth info to request for the transport
                // The token details is loaded on the authentication middleware allowApiKeyAuthentication
                const authReq: IncomingMessage & {
                    auth?: AuthInfo;
                } = req;

                if (req.user && req.account?.isOauthUser()) {
                    const oauthAuth = req.account as OauthAccount;
                    const extra: ExtraContext = {
                        user: req.user,
                        account: oauthAuth,
                        getAgentPermissionService: () =>
                            req.services.getAgentPermissionService(),
                        headerUserAttributes,
                        headerProjectUuid: pinnedProjectUuid,
                        headerAgentUuid: pinnedAgent?.uuid,
                        legacyContextInjected,
                        userAgent,
                        protocolVersion,
                        sessionId,
                    };
                    authReq.auth = {
                        token: oauthAuth.authentication.token,
                        clientId: oauthAuth.authentication.clientId,
                        scopes: oauthAuth.authentication.scopes,
                        extra,
                    };
                }

                if (req.user && req.account?.isPatUser()) {
                    const apiKeyAuth = req.account as ApiKeyAccount;
                    const extra: ExtraContext = {
                        user: req.user,
                        account: apiKeyAuth,
                        headerUserAttributes,
                        headerProjectUuid: pinnedProjectUuid,
                        headerAgentUuid: pinnedAgent?.uuid,
                        legacyContextInjected,
                        userAgent,
                        protocolVersion,
                        sessionId,
                    };
                    authReq.auth = {
                        token: apiKeyAuth.authentication.source,
                        clientId: 'API key', // hardcoded client and scopes for PAT authentication
                        scopes: ['mcp:read', 'mcp:write'],
                        extra,
                    };
                }

                if (req.user && req.account?.isServiceAccount()) {
                    const serviceAccountAuth =
                        req.account as ServiceAcctAccount;
                    const extra: ExtraContext = {
                        user: req.user,
                        account: serviceAccountAuth,
                        headerUserAttributes,
                        headerProjectUuid: pinnedProjectUuid,
                        headerAgentUuid: pinnedAgent?.uuid,
                        legacyContextInjected,
                        userAgent,
                        protocolVersion,
                        sessionId,
                    };
                    authReq.auth = {
                        token: serviceAccountAuth.authentication.source,
                        clientId: 'Service account', // hardcoded client and scopes for Service Account authentication
                        scopes: ['mcp:read', 'mcp:write'],
                        extra,
                    };
                }

                const startedAt = Date.now();
                if (!req.account)
                    throw new Error('Authenticated account not found');
                await agentExecutionContext.run(
                    createAgentExecutionContext({
                        account: req.account,
                        surface: AgentActorSurface.MCP,
                        clientId: null,
                        agentUuid: null,
                        agentIdentityEnabled,
                    }),
                    async () => {
                        await mcpService.recordDisabledToolRefusal(
                            req.user!,
                            req.body,
                            toolOptions.featureAvailability,
                        );
                        return transport.handleRequest(authReq, res, req.body);
                    },
                );
                if (authReq.auth && isToolsListRequest(req)) {
                    mcpService.recordToolList({
                        catalogue: toolOptions,
                        servedTools: McpService.getServedToolNames(mcpServer),
                        authInfo: authReq.auth,
                        durationMs: Date.now() - startedAt,
                    });
                }
                return undefined;
            }

            res.status(405).json({ error: 'Method not allowed' });
            return await Promise.resolve();
        } catch (error) {
            Logger.error(`MCP endpoint error: ${getErrorMessage(error)}`);
            if (error instanceof LightdashError) {
                return res
                    .status(error.statusCode)
                    .json({ error: error.message });
            }

            return res.status(500).json({ error: 'Internal server error' });
        }
    },
);

export default mcpRouter;
