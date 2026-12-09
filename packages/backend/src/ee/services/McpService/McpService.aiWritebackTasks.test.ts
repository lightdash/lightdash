import {
    ForbiddenError,
    NotFoundError,
    type McpProjectAccess,
} from '@lightdash/common';
import { McpError } from '@modelcontextprotocol/sdk/types.js'; // eslint-disable-line import/extensions
import { getAccessLimit } from '../../../auth/operationAccess/accessLimit';
import { McpService, McpToolName } from './McpService';
import { makeMcpServerOptions } from './McpService.mock';

vi.mock('../../../auth/operationAccess/accessLimit', () => ({
    getAccessLimit: vi.fn().mockReturnValue(null),
}));

afterEach(() => {
    vi.mocked(getAccessLimit).mockReturnValue(null);
});

type RegisteredToolCallback = (
    args: Record<string, unknown>,
    extra: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

type RegisteredRequestHandler = (
    request: { method: string; params: Record<string, unknown> },
    extra: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

const mockRegisteredMcpTools = new Map<string, RegisteredToolCallback>();
const mockRegisteredRequestHandlers = new Map<
    string,
    RegisteredRequestHandler
>();
const mockRegisterCapabilities = vi.fn();

vi.mock('@sentry/node', () => ({
    captureException: vi.fn(),
    addBreadcrumb: vi.fn(),
    getActiveSpan: () => undefined,
    isEnabled: () => false,
    wrapMcpServerWithSentry: (server: unknown) => server,
}));

vi.mock('@modelcontextprotocol/sdk/server/mcp.js', () => ({
    ResourceTemplate: class {},
    McpServer: vi.fn().mockImplementation(
        // eslint-disable-next-line prefer-arrow-callback
        function MockMcpServer() {
            return {
                server: {
                    registerCapabilities: mockRegisterCapabilities,
                    setRequestHandler: vi.fn(
                        (
                            schema: {
                                shape: { method: { value: string } };
                            },
                            handler: RegisteredRequestHandler,
                        ) => {
                            mockRegisteredRequestHandlers.set(
                                schema.shape.method.value,
                                handler,
                            );
                        },
                    ),
                },
                registerResource: vi.fn(),
                registerPrompt: vi.fn(),
                registerTool: vi.fn(
                    (
                        name: string,
                        _config: Record<string, unknown>,
                        callback: RegisteredToolCallback,
                    ) => {
                        mockRegisteredMcpTools.set(name, callback);
                        return {};
                    },
                ),
            };
        },
    ),
}));

const organizationUuid = 'organization-uuid';
const userUuid = 'user-uuid';
const projectUuid = 'project-uuid';
const runUuid = '11111111-1111-4111-8111-111111111111';

const user = {
    userUuid,
    organizationUuid,
    ability: {
        can: vi.fn(() => true),
        cannot: vi.fn(() => false),
        relevantRuleFor: vi.fn(() => ({ inverted: false })),
        rules: [],
    },
};

const account = {
    isRegisteredUser: () => true,
    isServiceAccount: () => false,
    authentication: { type: 'pat' },
    user: { id: userUuid },
};

const tasksOptInMeta = {
    'io.modelcontextprotocol/clientCapabilities': {
        extensions: {
            'io.modelcontextprotocol/tasks': {},
        },
    },
};

const makeExtra = (meta?: Record<string, unknown>) => ({
    signal: new AbortController().signal,
    requestId: 'request-id',
    sendNotification: vi.fn(),
    sendRequest: vi.fn(),
    ...(meta ? { _meta: meta } : {}),
    authInfo: {
        extra: {
            user,
            account,
        },
    },
});

const makeMcpService = ({
    aiWritebackService,
    policy = { mode: 'all' },
}: {
    aiWritebackService: Record<string, unknown>;
    policy?: McpProjectAccess;
}) =>
    new McpService({
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        aiAgentService: {},
        aiAgentToolsService: { createRuntime: vi.fn() },
        aiOrganizationSettingsService: {
            getMcpProjectAccess: vi.fn().mockResolvedValue(policy),
        },
        aiRouterService: {},
        aiWritebackService,
        analytics: { track: vi.fn() },
        asyncQueryService: {},
        catalogService: {},
        contentVerificationService: {},
        featureFlagService: {},
        lightdashConfig: {
            mcp: { runSqlMaxLimit: 500 },
            siteUrl: 'https://lightdash.example',
        },
        mcpContextModel: {
            getContext: vi.fn().mockResolvedValue({
                context: {
                    projectUuid,
                    projectName: 'Project',
                    agentUuid: null,
                    agentName: null,
                    tags: null,
                },
            }),
        },
        mcpToolCallModel: {
            createToolCall: vi.fn(),
            findSessionClientInfo: vi.fn(),
        },
        projectModel: {},
        projectService: {
            getProject: vi.fn().mockResolvedValue({ organizationUuid }),
        },
        searchModel: {},
        shareService: {},
        spaceService: {},
        userAttributesModel: {},
    } as unknown as ConstructorParameters<typeof McpService>[0]);

const runSnapshot = (overrides: Record<string, unknown> = {}) => ({
    status: 'agent',
    projectUuid,
    prUrl: null,
    errorMessage: null,
    createdAt: new Date('2026-07-01T10:00:00Z'),
    updatedAt: new Date('2026-07-01T10:05:00Z'),
    source: 'mcp',
    ...overrides,
});

const createServerWithWriteback = async (
    aiWritebackService: Record<string, unknown>,
    policy?: McpProjectAccess,
) => {
    const mcpService = makeMcpService({
        aiWritebackService: {
            getRunSnapshot: vi.fn().mockResolvedValue(runSnapshot()),
            ...aiWritebackService,
        },
        policy,
    });
    mockRegisteredMcpTools.clear();
    mockRegisteredRequestHandlers.clear();
    mockRegisterCapabilities.mockClear();
    await mcpService.createServer(makeMcpServerOptions());
};

describe('McpService AI writeback MCP tasks', () => {
    describe('registration', () => {
        it('registers tasks/get and tasks/cancel handlers and advertises the extension', async () => {
            await createServerWithWriteback({});

            expect([...mockRegisteredRequestHandlers.keys()]).toEqual(
                expect.arrayContaining(['tasks/get', 'tasks/cancel']),
            );
            expect(mockRegisterCapabilities).toHaveBeenCalledWith(
                expect.objectContaining({
                    tasks: {},
                    extensions: expect.objectContaining({
                        'io.modelcontextprotocol/tasks': {},
                    }),
                }),
            );
        });

        it('registers writeback tools without optional query or content capabilities', async () => {
            const mcpService = makeMcpService({ aiWritebackService: {} });
            mockRegisteredMcpTools.clear();
            mockRegisteredRequestHandlers.clear();
            await mcpService.createServer(
                makeMcpServerOptions(
                    {
                        mcpContentWritesEnabled: false,
                        scheduledDeliveryEnabled: false,
                    },
                    projectUuid,
                ),
            );

            expect(
                mockRegisteredMcpTools.has(McpToolName.RUN_AI_WRITEBACK),
            ).toBe(true);
            expect(
                mockRegisteredMcpTools.has(McpToolName.GET_AI_WRITEBACK_STATUS),
            ).toBe(true);
            expect([...mockRegisteredRequestHandlers.keys()]).toEqual(
                expect.arrayContaining(['tasks/get', 'tasks/cancel']),
            );
        });
    });

    describe('run_ai_writeback task augmentation', () => {
        it.each(['pat', 'oauth', 'session'] as const)(
            'carries %s permission applicability into writeback jobs',
            async (type) => {
                const enqueueWriteback = vi.fn().mockResolvedValue({
                    aiWritebackRunUuid: runUuid,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                });
                await createServerWithWriteback({ enqueueWriteback });
                const extra = makeExtra();
                const result = await mockRegisteredMcpTools.get(
                    McpToolName.RUN_AI_WRITEBACK,
                )!(
                    { prompt: 'add a metric', projectUuid },
                    {
                        ...extra,
                        authInfo: {
                            extra: {
                                ...extra.authInfo.extra,
                                account: {
                                    ...account,
                                    authentication: { type },
                                },
                                getAgentPermissionService: () => ({
                                    loadRequest: vi.fn().mockResolvedValue({
                                        enforcementMode: 'restricted',
                                    }),
                                    assertOperationWithRequest: vi
                                        .fn()
                                        .mockResolvedValue(undefined),
                                }),
                            },
                        },
                    },
                );
                expect(result.isError).not.toBe(true);
                expect(enqueueWriteback).toHaveBeenCalledWith(
                    expect.objectContaining({
                        source: 'mcp',
                        agentPermissionsApply: type !== 'pat',
                    }),
                );
            },
        );

        it.each([false, true])(
            'passes the existing identity flag (%s) to the enqueue',
            async (agentIdentityEnabled) => {
                const enqueueWriteback = vi.fn().mockResolvedValue({
                    aiWritebackRunUuid: runUuid,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                });
                const mcpService = makeMcpService({
                    aiWritebackService: { enqueueWriteback },
                });
                await mcpService.createServer(
                    makeMcpServerOptions({ agentIdentityEnabled }),
                );
                await mockRegisteredMcpTools.get(McpToolName.RUN_AI_WRITEBACK)!(
                    { prompt: 'add a metric', projectUuid },
                    makeExtra(),
                );
                expect(enqueueWriteback).toHaveBeenCalledWith(
                    expect.objectContaining({ agentIdentityEnabled }),
                );
            },
        );

        it('returns the legacy uuid response when the client did not opt in', async () => {
            const enqueueWriteback = vi.fn().mockResolvedValue({
                aiWritebackRunUuid: runUuid,
                createdAt: new Date('2026-07-01T10:00:00Z'),
                updatedAt: new Date('2026-07-01T10:00:00Z'),
            });
            await createServerWithWriteback({ enqueueWriteback });

            const callback = mockRegisteredMcpTools.get(
                McpToolName.RUN_AI_WRITEBACK,
            )!;
            const result = await callback(
                { prompt: 'add a metric', projectUuid },
                makeExtra(),
            );

            expect(result).not.toHaveProperty('resultType');
            expect(result.structuredContent).toEqual({
                aiWritebackRunUuid: runUuid,
            });
        });

        it('returns a CreateTaskResult when the client declared the tasks extension', async () => {
            const enqueueWriteback = vi.fn().mockResolvedValue({
                aiWritebackRunUuid: runUuid,
                createdAt: new Date('2026-07-01T10:00:00Z'),
                updatedAt: new Date('2026-07-01T10:00:00Z'),
            });
            await createServerWithWriteback({ enqueueWriteback });

            const callback = mockRegisteredMcpTools.get(
                McpToolName.RUN_AI_WRITEBACK,
            )!;
            const result = await callback(
                { prompt: 'add a metric', projectUuid },
                makeExtra(tasksOptInMeta),
            );

            expect(result).toEqual(
                expect.objectContaining({
                    resultType: 'task',
                    taskId: runUuid,
                    status: 'working',
                    ttlMs: null,
                    pollIntervalMs: 5000,
                    // Row timestamps, not wall-clock: the handle must match
                    // what tasks/get later reports
                    createdAt: '2026-07-01T10:00:00.000Z',
                    lastUpdatedAt: '2026-07-01T10:00:00.000Z',
                }),
            );
            // A CreateTaskResult replaces the tool result entirely
            expect(result).not.toHaveProperty('content');
        });
    });

    describe('tasks/get', () => {
        const getTask = (taskId: string, extra = makeExtra(tasksOptInMeta)) =>
            mockRegisteredRequestHandlers.get('tasks/get')!(
                { method: 'tasks/get', params: { taskId } },
                extra,
            );

        it('rejects requests that do not declare the tasks capability with -32003', async () => {
            const getRunSnapshot = vi.fn();
            await createServerWithWriteback({ getRunSnapshot });

            await expect(getTask(runUuid, makeExtra())).rejects.toMatchObject({
                code: -32003,
            });
            expect(getRunSnapshot).not.toHaveBeenCalled();
        });

        it('normalizes non-mcp-sourced runs to task-not-found', async () => {
            const getRunSnapshot = vi
                .fn()
                .mockResolvedValue(runSnapshot({ source: 'web' }));
            await createServerWithWriteback({ getRunSnapshot });

            await expect(getTask(runUuid)).rejects.toThrow(
                `Task ${runUuid} not found`,
            );
        });

        it('maps an in-progress run to a working task', async () => {
            const getRunSnapshot = vi.fn().mockResolvedValue(runSnapshot());
            await createServerWithWriteback({ getRunSnapshot });

            const result = await getTask(runUuid);

            expect(result).toEqual({
                resultType: 'complete',
                taskId: runUuid,
                status: 'working',
                statusMessage:
                    'Running the coding agent against the dbt project.',
                createdAt: '2026-07-01T10:00:00.000Z',
                lastUpdatedAt: '2026-07-01T10:05:00.000Z',
                ttlMs: null,
                pollIntervalMs: 5000,
            });
            expect(getRunSnapshot).toHaveBeenCalledWith(user, runUuid);
        });

        it('maps a ready run to a completed task carrying the tool result', async () => {
            const prUrl = 'https://github.com/acme/analytics/pull/1';
            const getRunSnapshot = vi
                .fn()
                .mockResolvedValue(runSnapshot({ status: 'ready', prUrl }));
            await createServerWithWriteback({ getRunSnapshot });

            const result = await getTask(runUuid);

            expect(result).toEqual(
                expect.objectContaining({
                    resultType: 'complete',
                    status: 'completed',
                    result: {
                        content: [
                            {
                                type: 'text',
                                text: `AI writeback complete. Pull request opened: ${prUrl}`,
                            },
                        ],
                        structuredContent: {
                            aiWritebackRunUuid: runUuid,
                            status: 'ready',
                            prUrl,
                            errorMessage: null,
                        },
                        isError: false,
                    },
                }),
            );
        });

        it('maps an errored run to a completed task whose result carries isError', async () => {
            const getRunSnapshot = vi.fn().mockResolvedValue(
                runSnapshot({
                    status: 'error',
                    errorMessage: 'dbt compile failed',
                }),
            );
            await createServerWithWriteback({ getRunSnapshot });

            const result = await getTask(runUuid);

            // Tool-level failures are completed tasks with an isError result;
            // the 'failed' status is reserved for JSON-RPC protocol faults
            expect(result).toEqual(
                expect.objectContaining({
                    status: 'completed',
                    result: {
                        content: [
                            {
                                type: 'text',
                                text: 'AI writeback failed: dbt compile failed',
                            },
                        ],
                        structuredContent: {
                            aiWritebackRunUuid: runUuid,
                            status: 'error',
                            prUrl: null,
                            errorMessage: 'dbt compile failed',
                        },
                        isError: true,
                    },
                }),
            );
            expect(result).not.toHaveProperty('error');
        });

        it('maps a cancelled run to a cancelled task', async () => {
            const getRunSnapshot = vi
                .fn()
                .mockResolvedValue(runSnapshot({ status: 'cancelled' }));
            await createServerWithWriteback({ getRunSnapshot });

            const result = await getTask(runUuid);

            expect(result).toEqual(
                expect.objectContaining({ status: 'cancelled' }),
            );
        });

        it('normalizes unknown and unauthorized runs to a task-not-found invalid-params error', async () => {
            const getRunSnapshot = vi
                .fn()
                .mockRejectedValueOnce(new NotFoundError('missing'))
                .mockRejectedValueOnce(new ForbiddenError());
            await createServerWithWriteback({ getRunSnapshot });

            await expect(getTask(runUuid)).rejects.toThrow(McpError);
            await expect(getTask(runUuid)).rejects.toThrow('not found');
        });

        it('rejects a non-uuid taskId without hitting the service', async () => {
            const getRunSnapshot = vi.fn();
            await createServerWithWriteback({ getRunSnapshot });

            await expect(getTask('not-a-uuid')).rejects.toThrow(McpError);
            expect(getRunSnapshot).not.toHaveBeenCalled();
        });
    });

    describe('tasks/cancel', () => {
        it.each(['log', 'enforce'] as const)(
            'checks the write scope in %s mode',
            async (mode) => {
                const cancelRun = vi.fn().mockResolvedValue({
                    cancelled: true,
                    status: 'cancelled',
                });
                const record = vi.fn();
                await createServerWithWriteback({ cancelRun });
                vi.mocked(getAccessLimit).mockReturnValue({
                    credential: 'oauth',
                    mode,
                    clientId: 'client',
                    scopes: ['mcp:read'],
                    record,
                });
                const result = mockRegisteredRequestHandlers.get(
                    'tasks/cancel',
                )!(
                    { method: 'tasks/cancel', params: { taskId: runUuid } },
                    makeExtra(tasksOptInMeta),
                );
                if (mode === 'enforce') {
                    await expect(result).rejects.toThrow(ForbiddenError);
                    expect(cancelRun).not.toHaveBeenCalled();
                } else {
                    await expect(result).resolves.toEqual({
                        resultType: 'complete',
                    });
                    expect(cancelRun).toHaveBeenCalledOnce();
                }
                expect(record).toHaveBeenCalledWith(
                    'call',
                    'McpTool',
                    'run_ai_writeback',
                );
            },
        );

        const cancelTask = (
            taskId: string,
            extra = makeExtra(tasksOptInMeta),
        ) =>
            mockRegisteredRequestHandlers.get('tasks/cancel')!(
                { method: 'tasks/cancel', params: { taskId } },
                extra,
            );

        it('rejects requests that do not declare the tasks capability with -32003', async () => {
            const cancelRun = vi.fn();
            await createServerWithWriteback({ cancelRun });

            await expect(
                cancelTask(runUuid, makeExtra()),
            ).rejects.toMatchObject({ code: -32003 });
            expect(cancelRun).not.toHaveBeenCalled();
        });

        it('reports a finalizing run as no longer cancellable', async () => {
            const cancelRun = vi
                .fn()
                .mockResolvedValue({ cancelled: false, status: 'push' });
            await createServerWithWriteback({ cancelRun });

            await expect(cancelTask(runUuid)).rejects.toThrow(
                'can no longer be cancelled: its pull request is being finalized',
            );
        });

        it('acknowledges cancellation of a non-terminal run with an empty result', async () => {
            const cancelRun = vi
                .fn()
                .mockResolvedValue({ cancelled: true, status: 'cancelled' });
            await createServerWithWriteback({ cancelRun });

            const result = await cancelTask(runUuid);

            expect(result).toEqual({ resultType: 'complete' });
            expect(cancelRun).toHaveBeenCalledWith(user, runUuid);
        });

        it('rejects cancelling an already-terminal run with invalid params', async () => {
            const cancelRun = vi
                .fn()
                .mockResolvedValue({ cancelled: false, status: 'ready' });
            await createServerWithWriteback({ cancelRun });

            await expect(cancelTask(runUuid)).rejects.toThrow(McpError);
            await expect(cancelTask(runUuid)).rejects.toThrow(
                "terminal status 'completed'",
            );
        });

        it('normalizes unknown runs to a task-not-found invalid-params error', async () => {
            const cancelRun = vi
                .fn()
                .mockRejectedValue(new NotFoundError('missing'));
            await createServerWithWriteback({ cancelRun });

            await expect(cancelTask(runUuid)).rejects.toThrow('not found');
        });

        it('normalizes authorization failures to the identical task-not-found error', async () => {
            const cancelRun = vi.fn().mockRejectedValue(new ForbiddenError());
            await createServerWithWriteback({ cancelRun });

            await expect(cancelTask(runUuid)).rejects.toThrow(McpError);
            await expect(cancelTask(runUuid)).rejects.toThrow(
                `Task ${runUuid} not found`,
            );
        });
    });
});

describe('writeback identifiers obey the MCP project allow-list', () => {
    it('rejects an excluded run behind an allowed status-tool project argument', async () => {
        await createServerWithWriteback(
            {
                getRunSnapshot: vi
                    .fn()
                    .mockResolvedValue(
                        runSnapshot({ projectUuid: 'excluded-project' }),
                    ),
            },
            { mode: 'selected', projectUuids: [projectUuid] },
        );
        const callback = mockRegisteredMcpTools.get(
            McpToolName.GET_AI_WRITEBACK_STATUS,
        );
        if (!callback) throw new Error('Status tool missing');
        await expect(
            callback({ projectUuid, aiWritebackRunUuid: runUuid }, makeExtra()),
        ).resolves.toEqual({
            isError: true,
            content: [
                {
                    type: 'text',
                    text: 'MCP access to this project is disabled for your organization',
                },
            ],
            structuredContent: {
                refusal: {
                    code: 'ai_access_refused',
                    reason: 'mcp_project_not_allowed',
                    message:
                        'MCP access to this project is disabled for your organization',
                    action: null,
                    settingsUrl: null,
                    connectUrl: null,
                    projectUuid: 'excluded-project',
                },
            },
        });
    });

    it.each(['tasks/get', 'tasks/cancel'])(
        'denies %s for an excluded run project before revealing or cancelling the run',
        async (method) => {
            const cancelRun = vi
                .fn()
                .mockResolvedValue({ cancelled: true, status: 'cancelled' });
            await createServerWithWriteback(
                {
                    getRunSnapshot: vi.fn().mockResolvedValue(runSnapshot()),
                    cancelRun,
                },
                { mode: 'selected', projectUuids: [] },
            );
            const handler = mockRegisteredRequestHandlers.get(method);
            if (!handler) throw new Error('Task handler missing');
            await expect(
                handler(
                    { method, params: { taskId: runUuid } },
                    makeExtra(tasksOptInMeta),
                ),
            ).rejects.toThrow(
                'MCP access to this project is disabled for your organization',
            );
            expect(cancelRun).not.toHaveBeenCalled();
        },
    );
});
