import {
    AgentActorSurface,
    assertUnreachable,
    ForbiddenError,
    ParameterError,
    type Account,
    type McpProjectAccess,
} from '@lightdash/common';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import { request as httpRequest, type Server, type ServerResponse } from 'http';
import knex from 'knex';
import { getTracker, MockClient } from 'knex-mock-client';
import type { AddressInfo } from 'net';
import {
    fromApiKey,
    fromOauth,
    fromServiceAccount,
    fromSession,
} from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { getAccessLimit } from '../auth/operationAccess/accessLimit';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import { AiOrganizationSettingsModel } from '../ee/models/AiOrganizationSettingsModel';
import {
    MCP_SUPPORTED_PROTOCOL_VERSIONS,
    McpService,
} from '../ee/services/McpService/McpService';
import Logger from '../logging/logger';
import {
    agentExecutionContext,
    getContentWriteAgentIdentity,
} from '../services/AiAccessService/agentExecutionContext';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { MCP_PERSONAL_ACCESS_TOKEN_REFUSAL } from './mcpAuthentication';
import mcpRouter, {
    extractMcpAgentUuid,
    extractMcpProjectUuid,
} from './mcpRouter';

vi.mock('../auth/operationAccess/accessLimit', async (importOriginal) => ({
    ...(await importOriginal<
        typeof import('../auth/operationAccess/accessLimit')
    >()),
    getAccessLimit: vi.fn().mockReturnValue(null),
}));

const SITE_URL = 'https://lightdash.test';
const PROJECT_UUID = 'd15384cb-8326-433a-a9e9-6f6bb22718f6';
const AGENT_UUID = '3f1c2a9e-7b4d-4c8e-9a1f-2d6b5e8c4a71';
const AGENT_PROJECT_UUID = '8a2e4f6b-1c3d-4e5f-8a9b-0c1d2e3f4a5b';

const transport = vi.hoisted(() => ({
    handleRequest: vi.fn(),
}));

vi.mock('@modelcontextprotocol/sdk/server/streamableHttp.js', () => ({
    StreamableHTTPServerTransport: vi.fn().mockImplementation(
        // eslint-disable-next-line prefer-arrow-callback
        function MockStreamableHttpServerTransport() {
            return {
                handleRequest: transport.handleRequest,
            };
        },
    ),
}));

vi.mock('../controllers/authentication', () => ({
    allowApiKeyAuthentication: (
        _request: Request,
        _response: Response,
        next: NextFunction,
    ) => next(),
}));

vi.mock('../logging/logger', () => ({
    default: {
        error: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
    },
}));

type TestAuthentication =
    | { type: 'oauth'; scopes: string[] }
    | { type: 'pat' }
    | { type: 'service-account' }
    | { type: 'session' };

const createAccount = (
    authentication: TestAuthentication,
    isActive = true,
): Account => {
    const user = {
        ...defaultSessionUser,
        userUuid: 'user-uuid',
        organizationUuid: 'organization-uuid',
        isActive,
    };
    switch (authentication.type) {
        case 'oauth':
            return fromOauth(user, {
                accessToken: 'test-token',
                scope: authentication.scopes,
                client: { id: 'authenticated-client' },
            });
        case 'pat':
            return fromApiKey(user, 'test-token');
        case 'service-account':
            return fromServiceAccount(
                {
                    ...user,
                    serviceAccount: { uuid: 'user-uuid', description: 'test' },
                },
                'test-token',
            );
        case 'session':
            return fromSession(user);
        default:
            return assertUnreachable(
                authentication,
                'Unknown test authentication',
            );
    }
};

const createMcpService = () =>
    Object.assign(Object.create(McpService.prototype), {
        aiOrganizationSettingsService: {
            getMcpProjectAccess: vi
                .fn<() => Promise<McpProjectAccess>>()
                .mockResolvedValue({ mode: 'all' }),
        },
        getPinnedAgent: vi.fn().mockResolvedValue({
            uuid: AGENT_UUID,
            projectUuid: AGENT_PROJECT_UUID,
            name: 'Finance',
            instruction: 'Use finance metrics.',
        }),
        createServer: vi.fn().mockResolvedValue({
            connect: vi.fn(),
            _registeredTools: {
                get_context: { enabled: true },
                create_content: { enabled: false },
                run_metric_query: { enabled: true },
            },
        }),
        getLegacyToolScope: vi.fn().mockResolvedValue({
            projectUuid: PROJECT_UUID,
            agentUuid: 'agent-uuid',
        }),
        recordDisabledToolRefusal: vi.fn().mockResolvedValue(undefined),
        captureClientInfo: vi.fn().mockResolvedValue(undefined),
        isContentToolsEnabled: vi.fn().mockResolvedValue(false),
        isCreateScheduledDeliveryEnabled: vi.fn().mockResolvedValue(false),
        isEnabled: vi.fn().mockResolvedValue(true),
        resolveQueryPath: vi.fn().mockResolvedValue({ type: 'contentOnly' }),
        isDataAppBuildsEnabled: vi.fn().mockResolvedValue(false),
        isChartTypeBuildsEnabled: vi.fn().mockResolvedValue(false),
        isCustomChartTypesEnabled: vi.fn().mockResolvedValue(false),
        isAgentIdentityEnabled: vi.fn().mockResolvedValue(false),
        admitPatWithAgentIdentity: vi.fn().mockResolvedValue(false),
        recordToolList: vi.fn(),
    }) as McpService;

const servers: Server[] = [];

type McpResponse = {
    body: string;
    status: number;
    sessionId?: string;
    wwwAuthenticate?: string;
};

const sendHttpRequest = ({
    method,
    path = '/api/v1/mcp',
    port,
    requestBody,
    sessionId,
    headers,
}: {
    method: 'DELETE' | 'GET' | 'POST';
    path?: string;
    port: number;
    requestBody?: Record<string, unknown>;
    sessionId?: string;
    headers?: Record<string, string>;
}) =>
    new Promise<McpResponse>((resolve, reject) => {
        const request = httpRequest(
            {
                headers: {
                    ...headers,
                    authorization: 'Bearer test-token',
                    'content-type': 'application/json',
                    'x-agent-uuid': 'spoofed-agent',
                    'x-client-id': 'spoofed-client',
                    'user-agent': 'spoofed-agent',
                    ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
                },
                hostname: '127.0.0.1',
                method,
                path,
                port,
            },
            (response) => {
                const chunks: Buffer[] = [];
                response.on('data', (chunk: Buffer) => chunks.push(chunk));
                response.on('end', () =>
                    resolve({
                        body: Buffer.concat(chunks).toString('utf8'),
                        status: response.statusCode ?? 0,
                        ...(typeof response.headers['mcp-session-id'] ===
                        'string'
                            ? {
                                  sessionId: response.headers['mcp-session-id'],
                              }
                            : {}),
                        ...(typeof response.headers['www-authenticate'] ===
                        'string'
                            ? {
                                  wwwAuthenticate:
                                      response.headers['www-authenticate'],
                              }
                            : {}),
                    }),
                );
            },
        );
        request.on('error', reject);
        request.end(requestBody ? JSON.stringify(requestBody) : undefined);
    });

const requestMcp = async ({
    account,
    userIsActive = true,
    agentIdentityEnabled = false,
    patAdmitted = false,
    configureService,
    method,
    path,
    requestBody,
    headers,
}: {
    account: Account;
    userIsActive?: boolean;
    agentIdentityEnabled?: boolean;
    patAdmitted?: boolean;
    configureService?: (service: McpService) => void;
    method: 'DELETE' | 'GET' | 'POST';
    path?: string;
    requestBody?: Record<string, unknown>;
    headers?: Record<string, string>;
}) => {
    const app = express();
    const mcpService = createMcpService();
    configureService?.(mcpService);
    vi.mocked(mcpService.isAgentIdentityEnabled).mockResolvedValue(
        agentIdentityEnabled,
    );
    vi.mocked(mcpService.admitPatWithAgentIdentity).mockResolvedValue(
        patAdmitted,
    );
    app.use(express.json());
    app.use((request, _response, next) => {
        request.account = account;
        request.user = {
            ...defaultSessionUser,
            email: 'test@lightdash.com',
            userUuid: 'user-uuid',
            organizationUuid: 'organization-uuid',
            isActive: userIsActive,
        } as Express.User;
        request.session = {
            destroy: (done: (error?: unknown) => void) => done(),
        } as never;
        request.services = {
            getMcpService: () => mcpService,
            getOauthService: () => ({ getSiteUrl: () => SITE_URL }),
        } as unknown as Express.Request['services'];
        next();
    });
    app.use('/api/v1/mcp', mcpRouter);

    const server = app.listen(0);
    servers.push(server);
    const address = server.address() as AddressInfo;
    const { sessionId, ...response } = await sendHttpRequest({
        method,
        path,
        port: address.port,
        headers,
        requestBody,
    });

    return { response, mcpService, port: address.port, sessionId };
};

afterEach(async () => {
    vi.clearAllMocks();
    vi.mocked(getAccessLimit).mockReturnValue(null);
    await Promise.all(
        servers.splice(0).map(
            (server) =>
                new Promise<void>((resolve, reject) => {
                    server.close((error) => {
                        if (error) {
                            reject(error);
                            return;
                        }
                        resolve();
                    });
                }),
        ),
    );
});

describe('MCP deactivated users', () => {
    it.each<TestAuthentication>([
        { type: 'oauth', scopes: ['mcp:read'] },
        { type: 'pat' },
        { type: 'session' },
    ])('refuses a deactivated user with $type', async (authentication) => {
        const { response, mcpService } = await requestMcp({
            account: createAccount(authentication, false),
            userIsActive: false,
            method: 'POST',
            requestBody: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        });

        expect(response.status).toBe(403);
        expect(mcpService.createServer).not.toHaveBeenCalled();
    });

    // Service accounts run on a user row that is inactive by design
    it('still serves a service account', async () => {
        transport.handleRequest.mockImplementation(
            async (_request: unknown, response: ServerResponse) =>
                response.end(),
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }, false),
            userIsActive: false,
            method: 'POST',
            requestBody: {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: {
                    protocolVersion: '2025-03-26',
                    capabilities: {},
                    clientInfo: { name: 'test-client', version: '1' },
                },
            },
        });

        expect(response.status).toBe(200);
        expect(mcpService.createServer).toHaveBeenCalled();
    });
});

describe('MCP organization access', () => {
    const authentications: TestAuthentication[] = [
        { type: 'oauth', scopes: ['mcp:read'] },
        { type: 'oauth', scopes: ['mcp:write'] },
        { type: 'pat' },
        { type: 'service-account' },
        { type: 'session' },
    ];
    const cases = authentications.flatMap((authentication) =>
        (['GET', 'POST', 'DELETE'] as const).flatMap((method) =>
            ['/api/v1/mcp', `/api/v1/mcp/projects/${PROJECT_UUID}`].map(
                (path) => ({
                    authentication,
                    method,
                    path,
                }),
            ),
        ),
    );

    it.each(cases)(
        'rejects $method on $path for $authentication.type when the organization disables MCP',
        async ({ authentication, method, path }) => {
            transport.handleRequest.mockImplementation(
                async (_request: unknown, response: ServerResponse) => {
                    response.end();
                },
            );
            const getSettings = vi.fn().mockResolvedValue(false);
            const { response, mcpService } = await requestMcp({
                account: createAccount(authentication),
                method,
                path,
                requestBody:
                    method === 'POST'
                        ? {
                              jsonrpc: '2.0',
                              id: 1,
                              method: 'tools/call',
                              params: { name: 'get_context', arguments: {} },
                          }
                        : undefined,
                configureService: (service) => {
                    Object.assign(service, {
                        lightdashConfig: { mcp: { enabled: true } },
                        aiOrganizationSettingsService: {
                            isMcpEnabled: getSettings,
                        },
                        isEnabled: McpService.prototype.isEnabled,
                    });
                },
            });

            expect(response).toEqual({
                body: '{"error":"MCP is not enabled"}',
                status: 403,
            });
            expect(getSettings).toHaveBeenCalledExactlyOnceWith(
                'organization-uuid',
            );
            expect(mcpService.createServer).not.toHaveBeenCalled();
            expect(transport.handleRequest).not.toHaveBeenCalled();
        },
    );

    it('blocks an initialized client after saving organization settings and restores it without restart', async () => {
        const database = knex({ client: MockClient, dialect: 'pg' });
        const tracker = getTracker();
        const config = {
            ...lightdashConfigMock,
            mcp: { ...lightdashConfigMock.mcp, enabled: true },
            previewFeatureFlags: { enabled: false },
            enabledFeatureFlags: new Set<string>(),
            disabledFeatureFlags: new Set<string>(),
        };
        const settings = new AiOrganizationSettingsModel({
            database,
            encryptionUtil: new EncryptionUtil({ lightdashConfig: config }),
        });
        tracker.on.select('ai_organization_settings').responseOnce([]);
        tracker.on
            .select('ai_organization_settings')
            .responseOnce({ mcp_enabled: false });
        tracker.on
            .select('ai_organization_settings')
            .responseOnce({ mcp_enabled: true });
        transport.handleRequest.mockImplementation(
            async (_request: unknown, response: ServerResponse) =>
                response.end(),
        );

        try {
            const {
                response: initialized,
                mcpService,
                port,
                sessionId,
            } = await requestMcp({
                account: createAccount({ type: 'pat' }),
                method: 'POST',
                requestBody: {
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'initialize',
                    params: {
                        protocolVersion: '2025-03-26',
                        capabilities: {},
                        clientInfo: { name: 'test-client', version: '1' },
                    },
                },
                configureService: (service) =>
                    Object.assign(service, {
                        lightdashConfig: config,
                        aiOrganizationSettingsService: {
                            isMcpEnabled: async (organizationUuid: string) =>
                                (await settings.findMcpEnabled(
                                    organizationUuid,
                                )) ?? true,
                        },
                        isEnabled: McpService.prototype.isEnabled,
                    }),
            });
            expect(initialized.status).toBe(200);
            expect(sessionId).toBeDefined();

            const request = {
                port,
                method: 'POST' as const,
                sessionId,
                requestBody: {
                    jsonrpc: '2.0',
                    id: 2,
                    method: 'tools/call',
                    params: { name: 'get_context', arguments: {} },
                },
            };
            expect(await sendHttpRequest(request)).toEqual({
                body: '{"error":"MCP is not enabled"}',
                status: 403,
            });
            expect(mcpService.createServer).toHaveBeenCalledOnce();
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect((await sendHttpRequest(request)).status).toBe(200);
            expect(mcpService.createServer).toHaveBeenCalledTimes(2);
        } finally {
            tracker.reset();
            await database.destroy();
        }
    });
});

describe('MCP protocol version compatibility', () => {
    const initializeBody = {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'test-client', version: '1' },
        },
    };

    beforeEach(() => {
        transport.handleRequest.mockImplementation(
            async (_request: unknown, response: ServerResponse) =>
                response.end(),
        );
    });

    it.each([
        { protocolVersion: '2026-07-28', method: 'server/discover' },
        { protocolVersion: '2026-07-28', method: 'tools/list' },
        { protocolVersion: '2026-06-18', method: 'tools/call' },
    ])(
        'answers $method on $protocolVersion with a 400 that is not a JSON-RPC error, before the MCP server runs',
        async ({ protocolVersion, method }) => {
            const { response, mcpService } = await requestMcp({
                account: createAccount({ type: 'service-account' }),
                method: 'POST',
                headers: { 'mcp-protocol-version': protocolVersion },
                requestBody: {
                    jsonrpc: '2.0',
                    id: 1,
                    method,
                    params: { name: 'get_context', arguments: {} },
                },
            });

            expect(response).toEqual({
                body: JSON.stringify({
                    error: `Unsupported MCP protocol version: ${protocolVersion}`,
                    supportedProtocolVersions: MCP_SUPPORTED_PROTOCOL_VERSIONS,
                }),
                status: 400,
            });
            expect(mcpService.createServer).not.toHaveBeenCalled();
            expect(transport.handleRequest).not.toHaveBeenCalled();
            expect(Logger.error).not.toHaveBeenCalled();
        },
    );

    it.each([
        '2026-07-28',
        ...MCP_SUPPORTED_PROTOCOL_VERSIONS,
        'not-a-version',
    ])(
        'passes initialize with protocol version header %s to the MCP server',
        async (protocolVersion) => {
            const { response, mcpService, sessionId } = await requestMcp({
                account: createAccount({ type: 'service-account' }),
                method: 'POST',
                headers: { 'mcp-protocol-version': protocolVersion },
                requestBody: initializeBody,
            });

            expect(response).toEqual({ body: '', status: 200 });
            expect(sessionId).toBeDefined();
            expect(mcpService.createServer).toHaveBeenCalledOnce();
            expect(transport.handleRequest).toHaveBeenCalledOnce();
        },
    );

    it('passes initialize without a protocol version header to the MCP server', async () => {
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            method: 'POST',
            requestBody: initializeBody,
        });

        expect(response).toEqual({ body: '', status: 200 });
        expect(mcpService.createServer).toHaveBeenCalledOnce();
        expect(transport.handleRequest).toHaveBeenCalledOnce();
    });

    it.each(MCP_SUPPORTED_PROTOCOL_VERSIONS)(
        'passes tools/list on supported protocol version %s to the MCP server',
        async (protocolVersion) => {
            const { response, mcpService } = await requestMcp({
                account: createAccount({ type: 'service-account' }),
                method: 'POST',
                headers: { 'mcp-protocol-version': protocolVersion },
                requestBody: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
            });

            expect(response).toEqual({ body: '', status: 200 });
            expect(mcpService.createServer).toHaveBeenCalledOnce();
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect(
                vi.mocked(transport.handleRequest).mock.calls[0][0].headers[
                    'mcp-protocol-version'
                ],
            ).toBe(protocolVersion);
        },
    );

    it('passes tools/list without a protocol version header to the MCP server', async () => {
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            method: 'POST',
            requestBody: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        });

        expect(response).toEqual({ body: '', status: 200 });
        expect(mcpService.createServer).toHaveBeenCalledOnce();
        expect(transport.handleRequest).toHaveBeenCalledOnce();
    });
});

describe('MCP router OAuth scope authorization', () => {
    it.each(['GET', 'POST'] as const)(
        'rejects %s requests without an MCP scope',
        async (method) => {
            const { response, mcpService } = await requestMcp({
                account: createAccount({ type: 'oauth', scopes: ['read'] }),
                method,
            });

            expect(response).toEqual({
                body: '{"error":"You are not allowed to access MCP"}',
                status: 403,
            });
            expect(mcpService.isEnabled).not.toHaveBeenCalled();
        },
    );

    const authorizedCases: Array<{ authentication: TestAuthentication }> = [
        { authentication: { type: 'oauth', scopes: ['mcp:read'] } },
        { authentication: { type: 'oauth', scopes: ['mcp:write'] } },
        { authentication: { type: 'pat' } },
        { authentication: { type: 'service-account' } },
    ];

    it.each(authorizedCases)(
        'continues for authorized authentication: $authentication.type',
        async ({ authentication }) => {
            const { response, mcpService } = await requestMcp({
                account: createAccount(authentication),
                method: 'DELETE',
            });

            expect(response).toEqual({
                body: '{"error":"Method not allowed"}',
                status: 405,
            });
            expect(mcpService.isEnabled).toHaveBeenCalledOnce();
        },
    );
});

describe('MCP tool catalogue activity', () => {
    beforeEach(() => {
        transport.handleRequest.mockImplementation(
            async (_request: unknown, response: ServerResponse) => {
                response.end();
            },
        );
    });

    it('records the catalogue served by tools/list with Documents enabled', async () => {
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            requestBody: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        });

        expect(response.status).toBe(200);
        expect(mcpService.createServer).toHaveBeenCalledWith(
            expect.objectContaining({
                featureAvailability: expect.objectContaining({
                    documentsEnabled: true,
                }),
            }),
        );
        expect(mcpService.recordToolList).toHaveBeenCalledWith({
            catalogue: {
                req: expect.objectContaining({
                    pinnedProjectUuid: undefined,
                }),
                featureAvailability: expect.objectContaining({
                    queryPath: { type: 'contentOnly' },
                    documentsEnabled: true,
                }),
            },
            servedTools: ['get_context', 'run_metric_query'],
            authInfo: expect.objectContaining({ clientId: 'API key' }),
            durationMs: expect.any(Number),
        });
    });

    it('does not record tool calls as a served catalogue', async () => {
        const { mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            requestBody: {
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/call',
                params: { name: 'get_context', arguments: {} },
            },
        });

        expect(mcpService.recordToolList).not.toHaveBeenCalled();
    });
});

describe('project-scoped MCP route', () => {
    it('extracts and validates the project UUID from the route', () => {
        expect(
            extractMcpProjectUuid(
                {
                    headers: {},
                    params: { projectUuid: PROJECT_UUID },
                },
                'ignore',
            ),
        ).toBe(PROJECT_UUID);
        expect(() =>
            extractMcpProjectUuid(
                {
                    headers: {},
                    params: { projectUuid: 'not-a-uuid' },
                },
                'ignore',
            ),
        ).toThrow('Invalid project UUID in MCP URL');
    });

    it.each(['ignore', 'reject'] satisfies Array<'ignore' | 'reject'>)(
        'extracts project headers with the %s policy',
        (invalidHeader) => {
            expect(
                extractMcpProjectUuid(
                    { headers: {}, params: {} },
                    invalidHeader,
                ),
            ).toBeUndefined();
            expect(
                extractMcpProjectUuid(
                    {
                        headers: { 'x-lightdash-project': PROJECT_UUID },
                        params: {},
                    },
                    invalidHeader,
                ),
            ).toBe(PROJECT_UUID);
            expect(
                extractMcpProjectUuid(
                    {
                        headers: { 'x-lightdash-project': 'bad' },
                        params: { projectUuid: PROJECT_UUID },
                    },
                    invalidHeader,
                ),
            ).toBe(PROJECT_UUID);
        },
    );

    it('ignores malformed project headers with the ignore policy', () => {
        expect(
            extractMcpProjectUuid(
                { headers: { 'x-lightdash-project': 'bad' }, params: {} },
                'ignore',
            ),
        ).toBeUndefined();
    });

    it('rejects malformed project headers with the reject policy', () => {
        const extract = () =>
            extractMcpProjectUuid(
                { headers: { 'x-lightdash-project': 'bad' }, params: {} },
                'reject',
            );
        expect(extract).toThrow(ParameterError);
        expect(extract).toThrow(
            'Invalid X-Lightdash-Project header: expected a project UUID',
        );
    });

    it('accepts the project-specific MCP endpoint', async () => {
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            method: 'DELETE',
            path: `/api/v1/mcp/projects/${PROJECT_UUID}`,
        });

        expect(response).toEqual({
            body: '{"error":"Method not allowed"}',
            status: 405,
        });
        expect(mcpService.isEnabled).toHaveBeenCalledOnce();
    });

    it('injects legacy scope into cached project-scoped calls', async () => {
        transport.handleRequest.mockImplementation(
            async (request: Request, response) => {
                expect(request.body).toMatchObject({
                    params: {
                        arguments: {
                            projectUuid: PROJECT_UUID,
                            agentUuid: 'agent-uuid',
                            slug: 'orders',
                        },
                    },
                });
                response.status(200).json({ status: 'ok' });
            },
        );

        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            method: 'POST',
            requestBody: {
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/call',
                params: {
                    name: 'read_content',
                    arguments: { slug: 'orders' },
                },
            },
        });

        expect(response.status).toBe(200);
        expect(mcpService.getLegacyToolScope).toHaveBeenCalledOnce();
    });

    it('pins POST requests to the route project', async () => {
        transport.handleRequest.mockImplementation(
            async (_request, response) => {
                response.status(200).json({ status: 'ok' });
            },
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            method: 'POST',
            path: `/api/v1/mcp/projects/${PROJECT_UUID}`,
            requestBody: {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: {},
            },
        });

        expect(response).toEqual({
            body: '{"status":"ok"}',
            status: 200,
        });
        expect(mcpService.isContentToolsEnabled).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: 'user-uuid' }),
            PROJECT_UUID,
        );
        expect(mcpService.isCustomChartTypesEnabled).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: 'user-uuid' }),
            PROJECT_UUID,
        );
        expect(mcpService.createServer).toHaveBeenCalledWith({
            req: expect.objectContaining({
                pinnedProjectUuid: PROJECT_UUID,
            }),
            featureAvailability: expect.objectContaining({
                queryPath: { type: 'contentOnly' },
            }),
        });
        expect(transport.handleRequest).toHaveBeenCalledOnce();
    });

    it('offers chart type builds without data app builds', async () => {
        transport.handleRequest.mockImplementation(
            async (_request, response) => {
                response.status(200).json({ status: 'ok' });
            },
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            configureService: (service) => {
                vi.mocked(service.isChartTypeBuildsEnabled).mockResolvedValue(
                    true,
                );
            },
            method: 'POST',
            path: `/api/v1/mcp/projects/${PROJECT_UUID}`,
            requestBody: {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: {},
            },
        });

        expect(response.status).toBe(200);
        expect(mcpService.isChartTypeBuildsEnabled).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: 'user-uuid' }),
            PROJECT_UUID,
        );
        expect(mcpService.createServer).toHaveBeenCalledWith(
            expect.objectContaining({
                featureAvailability: expect.objectContaining({
                    chartTypeBuildsEnabled: true,
                    dataAppBuildsEnabled: false,
                }),
            }),
        );
    });
});

describe('MCP call-time OAuth scope enforcement', () => {
    it.each([
        { mode: null, name: 'create_content', status: 200, records: 0 },
        {
            mode: 'log' as const,
            name: 'create_content',
            status: 200,
            records: 1,
        },
        {
            mode: 'enforce' as const,
            name: 'create_content',
            status: 403,
            records: 1,
        },
        {
            mode: 'enforce' as const,
            name: 'get_context',
            status: 200,
            records: 0,
        },
        {
            mode: 'enforce' as const,
            name: 'unknown_tool',
            status: 403,
            records: 1,
        },
    ])(
        'checks $name in mode=$mode',
        async ({ mode, name, status, records }) => {
            const record = vi.fn();
            vi.mocked(getAccessLimit).mockReturnValue(
                mode === null
                    ? null
                    : {
                          credential: 'oauth',
                          mode,
                          clientId: 'client',
                          scopes: ['mcp:read'],
                          record,
                      },
            );
            transport.handleRequest.mockImplementation(
                async (_request, response) => {
                    response.status(200).json({ status: 'ok' });
                },
            );
            const { response, mcpService } = await requestMcp({
                account: createAccount({ type: 'oauth', scopes: ['mcp:read'] }),
                method: 'POST',
                requestBody: {
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'tools/call',
                    params: {
                        name,
                        arguments: { sensitive: 'must-not-be-recorded' },
                    },
                },
            });
            expect(response.status).toBe(status);
            expect(record).toHaveBeenCalledTimes(records);
            if (records)
                expect(record).toHaveBeenCalledWith(
                    'call',
                    'McpTool',
                    name === 'unknown_tool' ? '[unknown]' : name,
                );
            if (status === 403) {
                expect(mcpService.createServer).not.toHaveBeenCalled();
                expect(transport.handleRequest).not.toHaveBeenCalled();
            }
        },
    );
});

describe('trusted MCP execution identity', () => {
    test.each(['oauth', 'service-account'] as const)(
        '%s derives identity only from the authenticated account',
        async (type) => {
            const account = createAccount(
                type === 'oauth'
                    ? { type, scopes: ['mcp:read', 'mcp:write'] }
                    : { type },
            );
            transport.handleRequest.mockImplementationOnce(
                (_req: unknown, res: Response) => {
                    expect(
                        getContentWriteAgentIdentity({
                            userUuid: 'user-uuid',
                            organizationUuid: 'organization-uuid',
                        }),
                    ).toMatchObject({
                        subject: {
                            type:
                                type === 'service-account'
                                    ? 'service_account'
                                    : 'user',
                            uuid: 'user-uuid',
                        },
                        act: {
                            surface: AgentActorSurface.MCP,
                            client_id:
                                type === 'oauth'
                                    ? 'authenticated-client'
                                    : null,
                            agent_uuid: null,
                        },
                    });
                    res.status(200).json({ ok: true });
                },
            );
            const { response } = await requestMcp({
                account,
                agentIdentityEnabled: true,
                method: 'POST',
                requestBody: {
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'tools/call',
                    params: {
                        name: 'create_content',
                        clientInfo: { name: 'spoof' },
                        arguments: {
                            agentUuid: 'spoof',
                            clientId: 'spoof',
                            subject: 'spoof',
                        },
                    },
                },
            });
            expect(response.status).toBe(200);
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect(agentExecutionContext.getStore()).toBeUndefined();
        },
    );
    test('flag off leaves authenticated MCP writes unattributed', async () => {
        transport.handleRequest.mockImplementationOnce(
            (_req: unknown, res: Response) => {
                expect(
                    getContentWriteAgentIdentity({
                        userUuid: 'user-uuid',
                        organizationUuid: 'organization-uuid',
                    }),
                ).toBeNull();
                res.status(200).json({ ok: true });
            },
        );
        const { response } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            requestBody: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        });
        expect(response.status).toBe(200);
    });
});

describe('personal access tokens on MCP', () => {
    const paths = ['/api/v1/mcp', `/api/v1/mcp/projects/${PROJECT_UUID}`];
    const requests = [
        { name: 'initialize', method: 'POST', rpc: 'initialize' },
        { name: 'tools/call', method: 'POST', rpc: 'tools/call' },
        { name: 'resources/read', method: 'POST', rpc: 'resources/read' },
        { name: 'session resume', method: 'POST', rpc: 'tools/list' },
        { name: 'GET stream', method: 'GET', rpc: null },
        { name: 'DELETE', method: 'DELETE', rpc: null },
    ] as const;
    const cases = paths.flatMap((path) =>
        requests.map((request) => ({ path, ...request })),
    );
    const send = (
        type: 'oauth' | 'pat' | 'service-account' | 'session',
        agentIdentityEnabled: boolean,
        { path, method, rpc, name }: (typeof cases)[number],
        patAdmitted = false,
    ) => {
        transport.handleRequest.mockImplementation(
            async (_request: unknown, response: ServerResponse) => {
                response.statusCode = 200;
                response.end('{}');
            },
        );
        return requestMcp({
            account: createAccount(
                type === 'oauth'
                    ? { type, scopes: ['mcp:read', 'mcp:write'] }
                    : { type },
            ),
            agentIdentityEnabled,
            patAdmitted,
            method,
            path,
            headers:
                name === 'session resume'
                    ? {
                          'mcp-session-id':
                              'd15384cb-8326-433a-a9e9-6f6bb22718f6',
                      }
                    : undefined,
            requestBody: rpc
                ? {
                      jsonrpc: '2.0',
                      id: 1,
                      method: rpc,
                      params:
                          rpc === 'tools/call'
                              ? { name: 'get_context', arguments: {} }
                              : {},
                  }
                : undefined,
        });
    };

    it.each(cases)(
        'refuses $name on $path when agent identity is on',
        async (testCase) => {
            const { response, mcpService, sessionId } = await send(
                'pat',
                true,
                testCase,
            );

            expect(response).toEqual({
                status: 401,
                body: JSON.stringify({
                    error: MCP_PERSONAL_ACCESS_TOKEN_REFUSAL,
                }),
                wwwAuthenticate: `Bearer resource_metadata="${SITE_URL}/api/v1/oauth/.well-known/oauth-protected-resource", error="invalid_token", error_description="${MCP_PERSONAL_ACCESS_TOKEN_REFUSAL}"`,
            });
            expect(sessionId).toBeUndefined();
            expect(mcpService.createServer).not.toHaveBeenCalled();
            expect(mcpService.captureClientInfo).not.toHaveBeenCalled();
            expect(transport.handleRequest).not.toHaveBeenCalled();
        },
    );

    it.each(cases.filter(({ method }) => method === 'POST'))(
        'allows $name on $path when agent identity is off',
        async (testCase) => {
            const { response, mcpService } = await send('pat', false, testCase);

            expect(response.status).toBe(200);
            expect(response.wwwAuthenticate).toBeUndefined();
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect(mcpService.admitPatWithAgentIdentity).not.toHaveBeenCalled();
        },
    );

    it.each(cases.filter(({ method }) => method === 'POST'))(
        'admits $name on $path when agent identity is on and the caller is exempted',
        async (testCase) => {
            const { response, mcpService } = await send(
                'pat',
                true,
                testCase,
                true,
            );

            expect(response.status).toBe(200);
            expect(response.wwwAuthenticate).toBeUndefined();
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect(mcpService.admitPatWithAgentIdentity).toHaveBeenCalledOnce();
        },
    );

    it.each(
        (['oauth', 'service-account', 'session'] as const).flatMap((type) =>
            cases
                .filter(({ method }) => method === 'POST')
                .map((testCase) => ({ type, ...testCase })),
        ),
    )(
        'keeps $type working for $name on $path when agent identity is on',
        async ({ type, ...testCase }) => {
            const { response, mcpService } = await send(type, true, testCase);

            expect(response.status).toBe(200);
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect(mcpService.admitPatWithAgentIdentity).not.toHaveBeenCalled();
        },
    );

    it('keeps the organization MCP switch ahead of the refusal', async () => {
        const { response } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            agentIdentityEnabled: true,
            method: 'POST',
            requestBody: { jsonrpc: '2.0', id: 1, method: 'initialize' },
            configureService: (service) => {
                vi.mocked(service.isEnabled).mockResolvedValue(false);
            },
        });

        expect(response).toEqual({
            status: 403,
            body: JSON.stringify({ error: 'MCP is not enabled' }),
        });
    });
});

const dataAppsFlag = (enabled: boolean) => ({
    featureFlagService: { get: vi.fn().mockResolvedValue({ enabled }) },
});
const chartStudio = (available: boolean) => ({
    aiAgentToolsService: { isChartStudioAvailable: () => available },
});

describe.each([true, false])(
    'hidden app build dispatch refusals identity=%s',
    (enabled) => {
        describe.each([true, false])('available=%s', (available) => {
            test.each([
                [
                    'generate_data_app',
                    'create',
                    dataAppsFlag,
                    'data_apps_disabled',
                ],
                [
                    'iterate_data_app',
                    'update',
                    dataAppsFlag,
                    'data_apps_disabled',
                ],
                [
                    'create_custom_chart_type',
                    'create',
                    chartStudio,
                    'chart_studio_unavailable',
                ],
                [
                    'iterate_custom_chart_type',
                    'update',
                    chartStudio,
                    'chart_studio_unavailable',
                ],
            ] as const)(
                '%s is recorded before SDK dispatch',
                async (name, action, configure, unavailableReason) => {
                    const insert = vi.fn().mockResolvedValue(undefined);
                    transport.handleRequest.mockImplementationOnce(
                        (_req: unknown, res: Response) => {
                            expect(insert).toHaveBeenCalledTimes(
                                enabled ? 1 : 0,
                            );
                            res.status(200).json({
                                error: {
                                    code: -32602,
                                    message: 'Tool not found',
                                },
                            });
                        },
                    );
                    const { response } = await requestMcp({
                        account: createAccount({
                            type: 'oauth',
                            scopes: ['mcp:write'],
                        }),
                        agentIdentityEnabled: enabled,
                        method: 'POST',
                        configureService: (service) =>
                            Object.assign(service, {
                                recordDisabledToolRefusal:
                                    McpService.prototype
                                        .recordDisabledToolRefusal,
                                agentActionLogModel: { insert },
                                ...configure(available),
                            }),
                        requestBody: {
                            jsonrpc: '2.0',
                            id: 1,
                            method: 'tools/call',
                            params: {
                                name,
                                arguments: {
                                    prompt: 'private prompt',
                                    projectUuid: PROJECT_UUID,
                                },
                            },
                        },
                    });
                    expect(response.status).toBe(200);
                    expect(insert).toHaveBeenCalledTimes(enabled ? 1 : 0);
                    if (enabled)
                        expect(insert).toHaveBeenCalledExactlyOnceWith(
                            expect.objectContaining({
                                action,
                                object_type: 'app',
                                outcome: 'denied',
                                policy_layer: available
                                    ? 'casl'
                                    : 'organization_setting',
                                reason_code: available
                                    ? 'data_app_create_forbidden'
                                    : unavailableReason,
                                agent_identity: expect.objectContaining({
                                    act: expect.objectContaining({
                                        surface: AgentActorSurface.MCP,
                                        client_id: 'authenticated-client',
                                    }),
                                }),
                            }),
                        );
                    expect(JSON.stringify(insert.mock.calls)).not.toContain(
                        'private prompt',
                    );
                },
            );
        });
    },
);

describe('agent-pinned MCP route', () => {
    const initializeBody = {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {},
    };

    it('validates the agent header', () => {
        expect(extractMcpAgentUuid({ headers: {} })).toBeUndefined();
        expect(
            extractMcpAgentUuid({
                headers: { 'x-lightdash-agent': AGENT_UUID },
            }),
        ).toBe(AGENT_UUID);
        expect(() =>
            extractMcpAgentUuid({ headers: { 'x-lightdash-agent': 'bad' } }),
        ).toThrow(ParameterError);
    });

    it.each([
        { type: 'pat' },
        { type: 'service-account' },
        { type: 'oauth', scopes: ['mcp:read'] },
    ] satisfies TestAuthentication[])(
        'pins the agent and its project for $type authentication',
        async (authentication) => {
            transport.handleRequest.mockImplementation(
                async (request, response) => {
                    expect(request.auth.extra).toMatchObject({
                        headerAgentUuid: AGENT_UUID,
                        headerProjectUuid: AGENT_PROJECT_UUID,
                    });
                    response.status(200).json({ status: 'ok' });
                },
            );
            const { response, mcpService } = await requestMcp({
                account: createAccount(authentication),
                method: 'POST',
                headers: { 'x-lightdash-agent': AGENT_UUID },
                requestBody: initializeBody,
            });
            expect(response.status).toBe(200);
            expect(transport.handleRequest).toHaveBeenCalledOnce();
            expect(mcpService.getPinnedAgent).toHaveBeenCalledWith(
                expect.objectContaining({ userUuid: 'user-uuid' }),
                { agentUuid: AGENT_UUID, projectUuid: undefined },
            );
            expect(mcpService.createServer).toHaveBeenCalledWith(
                expect.objectContaining({
                    req: expect.objectContaining({
                        pinnedProjectUuid: AGENT_PROJECT_UUID,
                        pinnedAgent: expect.objectContaining({
                            uuid: AGENT_UUID,
                        }),
                    }),
                }),
            );
            expect(mcpService.resolveQueryPath).toHaveBeenCalledWith(
                expect.objectContaining({ userUuid: 'user-uuid' }),
                AGENT_PROJECT_UUID,
                expect.objectContaining({ uuid: AGENT_UUID }),
            );
        },
    );

    it('leaves requests without the header unpinned', async () => {
        transport.handleRequest.mockImplementation(
            async (request, response) => {
                expect(request.auth.extra.headerAgentUuid).toBeUndefined();
                response.status(200).json({ status: 'ok' });
            },
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            requestBody: initializeBody,
        });
        expect(response.status).toBe(200);
        expect(transport.handleRequest).toHaveBeenCalledOnce();
        expect(mcpService.getPinnedAgent).not.toHaveBeenCalled();
        expect(mcpService.createServer).toHaveBeenCalledWith(
            expect.objectContaining({
                req: expect.objectContaining({
                    pinnedAgent: null,
                    pinnedProjectUuid: undefined,
                }),
            }),
        );
    });

    it.each([
        { header: AGENT_UUID, status: 403 },
        { header: 'bad', status: 400 },
    ])('fails closed with status $status', async ({ header, status }) => {
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            headers: { 'x-lightdash-agent': header },
            configureService: (service) => {
                vi.mocked(service.getPinnedAgent).mockRejectedValue(
                    new ForbiddenError('Forbidden'),
                );
            },
            requestBody: initializeBody,
        });
        expect(response.status).toBe(status);
        expect(mcpService.createServer).not.toHaveBeenCalled();
    });

    it('passes the project header to agent authorization', async () => {
        transport.handleRequest.mockImplementation(async (_request, response) =>
            response.status(200).json({}),
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            headers: {
                'x-lightdash-agent': AGENT_UUID,
                'x-lightdash-project': PROJECT_UUID,
            },
            requestBody: initializeBody,
        });
        expect(response.status).toBe(200);
        expect(mcpService.getPinnedAgent).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: 'user-uuid' }),
            { agentUuid: AGENT_UUID, projectUuid: PROJECT_UUID },
        );
    });

    it('rejects malformed project headers when an agent is pinned', async () => {
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            headers: {
                'x-lightdash-agent': AGENT_UUID,
                'x-lightdash-project': 'bad',
            },
            requestBody: initializeBody,
        });
        expect(response.status).toBe(400);
        expect(mcpService.getPinnedAgent).not.toHaveBeenCalled();
        expect(mcpService.createServer).not.toHaveBeenCalled();
    });

    it('ignores malformed project headers without an agent pin', async () => {
        transport.handleRequest.mockImplementation(async (_request, response) =>
            response.status(200).json({}),
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            headers: { 'x-lightdash-project': 'bad' },
            requestBody: initializeBody,
        });
        expect(response.status).toBe(200);
        expect(mcpService.getPinnedAgent).not.toHaveBeenCalled();
        expect(mcpService.createServer).toHaveBeenCalledWith(
            expect.objectContaining({
                req: expect.objectContaining({
                    pinnedProjectUuid: undefined,
                    pinnedAgent: null,
                }),
            }),
        );
    });

    it('passes the route project to agent authorization', async () => {
        transport.handleRequest.mockImplementation(async (_request, response) =>
            response.status(200).json({}),
        );
        const { mcpService } = await requestMcp({
            account: createAccount({ type: 'pat' }),
            method: 'POST',
            path: `/api/v1/mcp/projects/${PROJECT_UUID}`,
            headers: { 'x-lightdash-agent': AGENT_UUID },
            requestBody: initializeBody,
        });
        expect(mcpService.getPinnedAgent).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: 'user-uuid' }),
            { agentUuid: AGENT_UUID, projectUuid: PROJECT_UUID },
        );
    });

    it('injects the pinned agent into cached project-scoped calls', async () => {
        transport.handleRequest.mockImplementation(async (_request, response) =>
            response.status(200).json({ status: 'ok' }),
        );
        const { response, mcpService } = await requestMcp({
            account: createAccount({ type: 'service-account' }),
            method: 'POST',
            headers: { 'x-lightdash-agent': AGENT_UUID },
            requestBody: {
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/call',
                params: {
                    name: 'read_content',
                    arguments: { slug: 'orders' },
                },
            },
        });
        expect(response.status).toBe(200);
        expect(mcpService.getLegacyToolScope).toHaveBeenCalledWith(
            expect.objectContaining({ userUuid: 'user-uuid' }),
            AGENT_PROJECT_UUID,
            AGENT_UUID,
        );
    });
});

describe('organization MCP project policy at HTTP boundary', () => {
    it.each(['oauth', 'pat', 'service-account', 'session'] as const)(
        'denies excluded URL, header and agent pins for %s callers',
        async (type) => {
            const authentication =
                type === 'oauth' ? { type, scopes: ['mcp:read'] } : { type };
            const targets: {
                path?: string;
                headers?: Record<string, string>;
                requestBody?: Record<string, unknown>;
                savedContext?: boolean;
            }[] = [
                { path: `/api/v1/mcp/projects/${PROJECT_UUID}` },
                { headers: { 'X-Lightdash-Project': PROJECT_UUID } },
                { headers: { 'X-Lightdash-Agent': AGENT_UUID } },
                {
                    savedContext: true,
                    requestBody: {
                        jsonrpc: '2.0',
                        id: 1,
                        method: 'tools/call',
                        params: { name: 'list_explores', arguments: {} },
                    },
                },
            ];
            await Promise.all(
                targets.map(async (target) => {
                    const { response, mcpService } = await requestMcp({
                        account: createAccount(authentication),
                        method: 'POST',
                        requestBody: {
                            jsonrpc: '2.0',
                            id: 1,
                            method: 'tools/list',
                        },
                        ...target,
                        configureService: (service) => {
                            Object.assign(
                                service['aiOrganizationSettingsService'],
                                {
                                    getMcpProjectAccess: vi
                                        .fn()
                                        .mockResolvedValue({
                                            mode: 'selected',
                                            projectUuids: [],
                                        }),
                                },
                            );
                            if (target.savedContext) {
                                Object.assign(service, {
                                    getLegacyToolScope:
                                        McpService.prototype.getLegacyToolScope,
                                    mcpContextModel: {
                                        getContext: vi.fn().mockResolvedValue({
                                            context: {
                                                projectUuid: PROJECT_UUID,
                                            },
                                        }),
                                    },
                                });
                            }
                        },
                    });
                    expect(response.status).toBe(403);
                    expect(JSON.parse(response.body)).toEqual({
                        error: 'MCP access to this project is disabled for your organization',
                    });
                    expect(mcpService.createServer).not.toHaveBeenCalled();
                }),
            );
        },
    );
});
