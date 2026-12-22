import { AgentActorSurface, ForbiddenError } from '@lightdash/common';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { Request, Response } from 'express';
import { fromApiKey, fromSession } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { McpService } from '../ee/services/McpService/McpService';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../services/AiAccessService/agentExecutionContext';
import mcpRouter from './mcpRouter';

interface AuthenticatedMcpRequest extends Request {
    auth?: AuthInfo;
}

const transport = vi.hoisted(() => ({ handleRequest: vi.fn() }));
vi.mock('@modelcontextprotocol/sdk/server/streamableHttp.js', () => ({
    StreamableHTTPServerTransport: class {
        handleRequest = transport.handleRequest;
    },
}));

const user = defaultSessionUser;
const requestedProjectUuid = '5d2f0c6e-8f3a-4b7e-9c1d-2a4b6c8d0e1f';
const missingContextMessage =
    'MCP request is missing authenticated user context';

const buildService = () => {
    const mcpToolCallModel = {
        findSessionClientInfo: vi.fn().mockResolvedValue(undefined),
        saveSessionClientInfo: vi.fn(),
        createToolCall: vi.fn().mockResolvedValue(undefined),
    };
    const logger = { warn: vi.fn() };
    const service = Object.assign(Object.create(McpService.prototype), {
        aiOrganizationSettingsService: {
            getMcpProjectAccess: vi.fn().mockResolvedValue({ mode: 'all' }),
        },
        lightdashConfig: { mcp: { enabled: true } },
        mcpToolCallModel,
        analytics: { track: vi.fn() },
        logger,
        createServer: vi.fn().mockResolvedValue({ connect: vi.fn() }),
        recordDisabledToolRefusal: vi.fn(),
        recordToolList: vi.fn(),
        isEnabled: vi.fn().mockResolvedValue(true),
        isContentToolsEnabled: vi.fn().mockResolvedValue(true),
        isCreateScheduledDeliveryEnabled: vi.fn().mockResolvedValue(true),
        resolveQueryPath: vi.fn().mockResolvedValue({
            type: 'classic',
            sqlRunnerEnabled: true,
            filterExpressionsEnabled: false,
        }),
        isDataAppBuildsEnabled: vi.fn().mockResolvedValue(false),
        isChartTypeBuildsEnabled: vi.fn().mockResolvedValue(false),
        isCustomChartTypesEnabled: vi.fn().mockResolvedValue(false),
        isAgentIdentityEnabled: vi.fn().mockResolvedValue(false),
    }) as McpService;
    return { service, mcpToolCallModel, logger };
};

const callTool = async (
    service: McpService,
    account: ReturnType<typeof fromSession> | ReturnType<typeof fromApiKey>,
) => {
    const response = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
        setHeader: vi.fn(),
    };
    const routeHandler = mcpRouter.stack[0].route.stack.at(-1).handle;
    await routeHandler(
        {
            method: 'POST',
            headers: {},
            params: {},
            user,
            account,
            services: { getMcpService: () => service },
            body: {
                jsonrpc: '2.0',
                id: 2,
                method: 'tools/call',
                params: {
                    name: 'run_sql',
                    arguments: { projectUuid: requestedProjectUuid },
                },
            },
        } as unknown as Request,
        response as unknown as Response,
        vi.fn(),
    );
    return response;
};

const wireTool = (service: McpService) => {
    const handler = vi.fn().mockResolvedValue({ content: [] });
    const callback = service['wrapToolCallback']('run_sql', handler);
    const outcomes: PromiseSettledResult<unknown>[] = [];
    transport.handleRequest.mockImplementation(
        async (request: AuthenticatedMcpRequest) => {
            const [outcome] = await Promise.allSettled([
                callback(
                    { projectUuid: requestedProjectUuid },
                    { authInfo: request.auth },
                ),
            ]);
            outcomes.push(outcome);
        },
    );
    return { handler, outcomes };
};

beforeEach(() => {
    vi.clearAllMocks();
});

test('a signed-in session refused for missing MCP context is audited under its trusted router identity', async () => {
    const { service, mcpToolCallModel } = buildService();
    const { handler, outcomes } = wireTool(service);

    const response = await callTool(service, fromSession(user));

    expect(response.status).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].status).toBe('rejected');
    const { reason } = outcomes[0] as PromiseRejectedResult;
    expect(reason).toBeInstanceOf(ForbiddenError);
    expect(reason.message).toBe(missingContextMessage);
    await vi.waitFor(() =>
        expect(mcpToolCallModel.createToolCall).toHaveBeenCalledTimes(1),
    );
    expect(mcpToolCallModel.createToolCall).toHaveBeenCalledWith(
        expect.objectContaining({
            organization_uuid: user.organizationUuid,
            user_uuid: user.userUuid,
            auth_type: 'session',
            tool_name: 'run_sql',
            tool_args: { projectUuid: requestedProjectUuid },
            project_uuid: requestedProjectUuid,
            status: 'error',
            error_message: missingContextMessage,
        }),
    );
});

test('a personal access token call keeps the identity the router gave the SDK', async () => {
    const { service, mcpToolCallModel } = buildService();
    const { handler, outcomes } = wireTool(service);

    const response = await callTool(service, fromApiKey(user, 'token'));

    expect(response.status).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(outcomes[0].status).toBe('fulfilled');
    await vi.waitFor(() =>
        expect(mcpToolCallModel.createToolCall).toHaveBeenCalledTimes(1),
    );
    expect(mcpToolCallModel.createToolCall).toHaveBeenCalledWith(
        expect.objectContaining({
            organization_uuid: user.organizationUuid,
            user_uuid: user.userUuid,
            auth_type: 'pat',
            status: 'success',
        }),
    );
});

describe('calls with no trusted identity', () => {
    const invokeWithoutAuthInfo = async (service: McpService) => {
        const handler = vi.fn();
        const callback = service['wrapToolCallback']('run_sql', handler);
        await expect(
            callback({ projectUuid: requestedProjectUuid }, {}),
        ).rejects.toThrow(missingContextMessage);
        expect(handler).not.toHaveBeenCalled();
    };

    const expectSkippedWithoutRawError = async (
        logger: { warn: ReturnType<typeof vi.fn> },
        mcpToolCallModel: { createToolCall: ReturnType<typeof vi.fn> },
    ) => {
        await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledTimes(1));
        expect(mcpToolCallModel.createToolCall).not.toHaveBeenCalled();
        const [message, fields] = logger.warn.mock.calls[0];
        expect(message).not.toContain(missingContextMessage);
        expect(fields).toEqual({ mcpToolName: 'run_sql' });
    };

    test('outside any request context records nothing and logs a structured skip', async () => {
        const { service, mcpToolCallModel, logger } = buildService();

        await invokeWithoutAuthInfo(service);

        await expectSkippedWithoutRawError(logger, mcpToolCallModel);
    });

    test('an embed token context records nothing and logs a structured skip', async () => {
        const { service, mcpToolCallModel, logger } = buildService();
        const sessionScope = createAgentExecutionContext({
            account: fromSession(user),
            surface: AgentActorSurface.MCP,
            clientId: null,
            agentUuid: null,
            agentIdentityEnabled: false,
        });

        await agentExecutionContext.run(
            { ...sessionScope, authenticationType: 'jwt' },
            () => invokeWithoutAuthInfo(service),
        );

        await expectSkippedWithoutRawError(logger, mcpToolCallModel);
    });

    test('a non-MCP agent context records nothing and logs a structured skip', async () => {
        const { service, mcpToolCallModel, logger } = buildService();

        await agentExecutionContext.run(
            createAgentExecutionContext({
                account: fromSession(user),
                surface: AgentActorSurface.CLI,
                clientId: null,
                agentUuid: null,
                agentIdentityEnabled: false,
            }),
            () => invokeWithoutAuthInfo(service),
        );

        await expectSkippedWithoutRawError(logger, mcpToolCallModel);
    });
});
