import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    mcpToolDefinitions,
    type Account,
    type PossibleAbilities,
} from '@lightdash/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fromSession } from '../../../auth/account';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import {
    isMcpToolAllowed,
    MCP_TOOL_SCOPE_MAP,
} from '../../../auth/oauthScopes/mcpTools';
import { getAccessLimit } from '../../../auth/operationAccess/accessLimit';
import {
    agentActionTestCases,
    withAgentActionScope,
} from '../../../services/AiAccessService/agentActionTestUtils.mock';
import { recordAgentRefusal } from '../../../services/AiAccessService/logAgentContentWrite';
import { McpService } from './McpService';
import { makeMcpServerOptions } from './McpService.mock';

vi.mock('../../../auth/operationAccess/accessLimit', () => ({
    getAccessLimit: vi.fn().mockReturnValue(null),
}));

vi.mock('@sentry/node', () => ({
    getActiveSpan: () => undefined,
    wrapMcpServerWithSentry: (server: unknown) => server,
}));

const createService = ({
    mcpEnabled = true,
    organizationMcpEnabled = null,
    aiCopilotEnabled = false,
    trialEligible = false,
}: {
    mcpEnabled?: boolean;
    organizationMcpEnabled?: boolean | null;
    aiCopilotEnabled?: boolean;
    trialEligible?: boolean;
} = {}) =>
    Object.assign(Object.create(McpService.prototype), {
        lightdashConfig: { mcp: { enabled: mcpEnabled } },
        featureFlagService: {
            get: vi.fn(
                async ({ featureFlagId }: { featureFlagId: string }) => ({
                    id: featureFlagId,
                    enabled: aiCopilotEnabled,
                }),
            ),
        },
        aiOrganizationSettingsService: {
            getMcpProjectAccess: vi.fn().mockResolvedValue({ mode: 'all' }),
            isMcpEnabled: vi
                .fn()
                .mockResolvedValue(organizationMcpEnabled ?? true),
            isEligibleForTrial: vi.fn().mockResolvedValue(trialEligible),
        },
    }) as McpService;

const createAccount = ({
    isOauthUser,
    scopes = [],
}: {
    isOauthUser: boolean;
    scopes?: string[];
}) =>
    ({
        authentication: {
            type: isOauthUser ? 'oauth' : 'pat',
            scopes,
        },
        isOauthUser: () => isOauthUser,
    }) as unknown as Account;

describe('McpService organization MCP availability', () => {
    it('checks the organization setting before instance, copilot and trial enablement', async () => {
        const service = createService({
            organizationMcpEnabled: false,
            aiCopilotEnabled: true,
            trialEligible: true,
        });

        await expect(service.isEnabled(defaultSessionUser)).resolves.toBe(
            false,
        );
        expect(
            service['aiOrganizationSettingsService'].isMcpEnabled,
        ).toHaveBeenCalledExactlyOnceWith(defaultSessionUser.organizationUuid);
        expect(service['featureFlagService'].get).not.toHaveBeenCalled();
        expect(
            service['aiOrganizationSettingsService'].isEligibleForTrial,
        ).not.toHaveBeenCalled();
    });

    it.each([
        {
            mcpEnabled: true,
            aiCopilotEnabled: false,
            trialEligible: false,
            expected: true,
        },
        {
            mcpEnabled: false,
            aiCopilotEnabled: true,
            trialEligible: false,
            expected: true,
        },
        {
            mcpEnabled: false,
            aiCopilotEnabled: false,
            trialEligible: true,
            expected: true,
        },
        {
            mcpEnabled: false,
            aiCopilotEnabled: false,
            trialEligible: false,
            expected: false,
        },
    ])(
        'preserves normal availability: %j',
        async ({ expected, ...options }) => {
            const service = createService(options);
            await expect(service.isEnabled(defaultSessionUser)).resolves.toBe(
                expected,
            );
        },
    );

    it('rechecks the setting on the same running service', async () => {
        const service = createService();
        vi.mocked(service['aiOrganizationSettingsService'].isMcpEnabled)
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false)
            .mockResolvedValueOnce(true);

        await expect(service.isEnabled(defaultSessionUser)).resolves.toBe(true);
        await expect(service.isEnabled(defaultSessionUser)).resolves.toBe(
            false,
        );
        await expect(service.isEnabled(defaultSessionUser)).resolves.toBe(true);
    });

    it('refuses to proceed when the organization settings cannot be read', async () => {
        const service = createService();
        vi.mocked(
            service['aiOrganizationSettingsService'].isMcpEnabled,
        ).mockRejectedValueOnce(new Error('Settings unavailable'));
        await expect(service.isEnabled(defaultSessionUser)).rejects.toThrow(
            'Settings unavailable',
        );
    });

    it('requires an organization even when the instance enables MCP', async () => {
        const service = createService({ organizationMcpEnabled: false });
        await expect(
            service.isEnabled({
                ...defaultSessionUser,
                organizationUuid: undefined,
            }),
        ).resolves.toBe(false);
        expect(
            service['aiOrganizationSettingsService'].isMcpEnabled,
        ).not.toHaveBeenCalled();
    });
});

describe('McpService MCP scope authorization', () => {
    it.each([
        { scopes: [] },
        { scopes: ['read'] },
        { scopes: ['write'] },
        { scopes: ['read', 'write'] },
    ])('rejects OAuth clients without an MCP scope: %j', ({ scopes }) => {
        const service = createService();

        expect(() =>
            service.canAccessMcp(createAccount({ isOauthUser: true, scopes })),
        ).toThrow('You are not allowed to access MCP');
    });

    it.each([['mcp:read'], ['mcp:write']])(
        'allows OAuth clients with the %s scope',
        (scope) => {
            const service = createService();

            expect(
                service.canAccessMcp(
                    createAccount({ isOauthUser: true, scopes: [scope] }),
                ),
            ).toBe(true);
        },
    );

    it('does not require OAuth scopes for other account types', () => {
        const service = createService();

        expect(
            service.canAccessMcp(createAccount({ isOauthUser: false })),
        ).toBe(true);
    });
});

describe('MCP scoped tool catalogue', () => {
    afterEach(() => {
        vi.mocked(getAccessLimit).mockReset().mockReturnValue(null);
    });

    const listTools = async () => {
        const service = new McpService({
            lightdashConfig: {
                mcp: { runSqlMaxLimit: 500 },
                siteUrl: 'https://example.com',
            },
            aiAgentToolsService: {
                createRuntime: vi.fn(),
                listMcpSkillResources: () => [],
            },
        } as unknown as ConstructorParameters<typeof McpService>[0]);
        const options = makeMcpServerOptions({
            queryPath: {
                type: 'classic',
                sqlRunnerEnabled: true,
                filterExpressionsEnabled: false,
            },
            dataAppBuildsEnabled: true,
            chartTypeBuildsEnabled: true,
            customChartTypesEnabled: true,
            agentIdentityEnabled: true,
            documentsEnabled: true,
        });
        options.req.user = {
            ...defaultSessionUser,
            ability: new Ability<PossibleAbilities>([]),
        };
        const server = await service.createServer(options);
        const client = new Client({ name: 'scope-test', version: '1' });
        const [clientTransport, serverTransport] =
            InMemoryTransport.createLinkedPair();
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        try {
            return (await client.listTools()).tools.map(({ name }) => name);
        } finally {
            await client.close();
            await server.close();
        }
    };

    it('classifies every registered tool and shared tool definition', async () => {
        const names = await listTools();
        expect(names.length).toBeGreaterThan(30);
        for (const name of [
            ...names,
            ...mcpToolDefinitions.map((tool) => tool.for('mcp').name),
        ]) {
            expect(MCP_TOOL_SCOPE_MAP).toHaveProperty(name);
        }
    });

    it.each(['log', 'enforce'] as const)(
        'guards a direct tool callback in %s mode',
        async (mode) => {
            const service = createService();
            service['recordToolCall'] = vi.fn();
            const handler = vi.fn().mockResolvedValue({ content: [] });
            const record = vi.fn();
            vi.mocked(getAccessLimit).mockReturnValue({
                credential: 'oauth',
                mode,
                clientId: 'client',
                scopes: ['mcp:read'],
                record,
            });
            const callback = service['wrapToolCallback'](
                'create_content',
                handler,
            );
            const result = callback(
                { secret: 'must-not-be-recorded' },
                {
                    authInfo: {
                        extra: {
                            user: defaultSessionUser,
                            getAgentPermissionService: () => ({
                                loadRequest: vi.fn().mockResolvedValue({
                                    enforcementMode: 'off',
                                }),
                                assertOperationWithRequest: vi.fn(),
                            }),
                            account: createAccount({
                                isOauthUser: true,
                                scopes: ['mcp:read'],
                            }),
                        },
                    },
                },
            );
            if (mode === 'enforce') {
                await expect(result).rejects.toThrow(
                    'OAuth scope does not allow this MCP tool',
                );
                expect(handler).not.toHaveBeenCalled();
            } else {
                await expect(result).resolves.toEqual({ content: [] });
                expect(handler).toHaveBeenCalledOnce();
            }
            expect(record).toHaveBeenCalledExactlyOnceWith(
                'call',
                'McpTool',
                'create_content',
            );
        },
    );

    it('follows read annotations and the explicit context-write exceptions', () => {
        const contextWrites = new Set(['route_agent']);
        for (const definition of mcpToolDefinitions) {
            const tool = definition.for('mcp');
            expect([tool.name, MCP_TOOL_SCOPE_MAP[tool.name]]).toEqual([
                tool.name,
                tool.annotations.readOnlyHint || contextWrites.has(tool.name)
                    ? 'read'
                    : 'write',
            ]);
        }
    });

    it.each([
        { mode: null, scopes: ['mcp:read'], filtered: false },
        { mode: 'log' as const, scopes: ['mcp:read'], filtered: false },
        { mode: 'enforce' as const, scopes: ['mcp:read'], filtered: true },
        { mode: 'enforce' as const, scopes: ['mcp:write'], filtered: false },
        {
            mode: 'enforce' as const,
            scopes: ['mcp:read', 'write'],
            filtered: true,
        },
        {
            mode: 'enforce' as const,
            scopes: ['mcp:read', 'mcp:write'],
            filtered: false,
        },
    ])(
        'lists tools with mode=$mode scopes=$scopes',
        async ({ mode, scopes, filtered }) => {
            const baseline = await listTools();
            const record = vi.fn();
            vi.mocked(getAccessLimit).mockReturnValue(
                mode === null
                    ? null
                    : {
                          credential: 'oauth',
                          mode,
                          clientId: 'client',
                          scopes,
                          record,
                      },
            );
            const names = await listTools();
            expect(names).toEqual(
                filtered
                    ? baseline.filter(
                          (name) => MCP_TOOL_SCOPE_MAP[name] === 'read',
                      )
                    : baseline,
            );
            expect(names).toContain('list_projects');
            expect(names).toContain('route_agent');
            expect(record).not.toHaveBeenCalled();
        },
    );

    const listServedCatalogue = async (
        featureAvailability: Parameters<typeof makeMcpServerOptions>[0],
    ) => {
        const service = new McpService({
            lightdashConfig: {
                mcp: { runSqlMaxLimit: 500 },
                siteUrl: 'https://example.com',
            },
            aiAgentToolsService: {
                createRuntime: vi.fn(),
                listMcpSkillResources: () => [],
            },
        } as unknown as ConstructorParameters<typeof McpService>[0]);
        const options = makeMcpServerOptions(featureAvailability);
        options.req.user = {
            ...defaultSessionUser,
            ability: new Ability<PossibleAbilities>([]),
        };
        const server = await service.createServer(options);
        const client = new Client({ name: 'catalogue-test', version: '1' });
        const [clientTransport, serverTransport] =
            InMemoryTransport.createLinkedPair();
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        try {
            return {
                tools: (await client.listTools()).tools,
                servedToolNames: McpService.getServedToolNames(server),
            };
        } finally {
            await client.close();
            await server.close();
        }
    };

    const fullCatalogue = {
        queryPath: {
            type: 'composer',
            sqlRunnerEnabled: true,
            filterExpressionsEnabled: true,
        },
        dataAppBuildsEnabled: true,
        chartTypeBuildsEnabled: true,
        customChartTypesEnabled: true,
        agentIdentityEnabled: true,
        documentsEnabled: true,
    } as const;

    it.each([
        { mode: null, scopes: ['mcp:read', 'mcp:write'] },
        { mode: 'enforce' as const, scopes: ['mcp:read'] },
    ])(
        'reports the tools tools/list served with mode=$mode scopes=$scopes',
        async ({ mode, scopes }) => {
            vi.mocked(getAccessLimit).mockReturnValue(
                mode === null
                    ? null
                    : {
                          credential: 'oauth',
                          mode,
                          clientId: 'client',
                          scopes,
                          record: vi.fn(),
                      },
            );
            const { tools, servedToolNames } =
                await listServedCatalogue(fullCatalogue);

            expect(servedToolNames).toEqual(tools.map(({ name }) => name));
            expect(servedToolNames.includes('create_content')).toBe(
                mode === null,
            );
        },
    );

    it.each([
        { scopes: ['mcp:read'], name: 'route_agent', allowed: true },
        { scopes: ['mcp:read'], name: 'run_sql', allowed: true },
        { scopes: ['mcp:read'], name: 'create_content', allowed: false },
        {
            scopes: ['mcp:read'],
            name: 'create_scheduled_delivery',
            allowed: false,
        },
        { scopes: ['mcp:read'], name: 'run_ai_writeback', allowed: false },
        { scopes: ['mcp:write'], name: 'create_content', allowed: true },
        { scopes: ['write'], name: 'create_content', allowed: false },
        { scopes: [], name: 'get_context', allowed: false },
        { scopes: ['mcp:write'], name: 'unknown_tool', allowed: false },
    ])('classifies $name for $scopes', ({ scopes, name, allowed }) => {
        expect(isMcpToolAllowed(scopes, name)).toBe(allowed);
    });
});
describe.each(agentActionTestCases)(
    'MCP agent refusal records: %s',
    (_, surface, enabled, count) => {
        test.each([
            'create_content',
            'edit_content',
            'create_scheduled_delivery',
        ])('hidden %s', async (name) => {
            const service = createService();
            const model = { insert: vi.fn().mockResolvedValue(undefined) };
            Object.assign(service, { agentActionLogModel: model });
            vi.spyOn(service, 'isMcpContentWritesEnabled').mockResolvedValue(
                false,
            );
            await withAgentActionScope(
                defaultSessionUser,
                surface,
                enabled,
                () =>
                    service.recordDisabledToolRefusal(
                        defaultSessionUser,
                        {
                            method: 'tools/call',
                            params: {
                                name,
                                arguments: {
                                    sql: 'secret SQL',
                                    uuid: 'caller-id',
                                },
                            },
                        },
                        {
                            mcpContentWritesEnabled: false,
                            scheduledDeliveryEnabled: false,
                        } as never,
                    ),
            );
            expect(model.insert).toHaveBeenCalledTimes(count);
            if (count)
                expect(model.insert).toHaveBeenCalledWith(
                    expect.objectContaining({
                        outcome: 'denied',
                        policy_layer: 'organization_setting',
                        reason_code: 'mcp_content_writes_disabled',
                        object_uuid: null,
                        project_uuid: null,
                    }),
                );
            expect(JSON.stringify(model.insert.mock.calls)).not.toContain(
                'secret',
            );
            expect(JSON.stringify(model.insert.mock.calls)).not.toContain(
                'caller-id',
            );
        });
    },
);

test('MCP catch/rethrow does not duplicate a lower policy refusal', async () => {
    const service = createService();
    const model = { insert: vi.fn().mockResolvedValue(undefined) };
    Object.assign(service, {
        agentActionLogModel: model,
        recordToolCall: vi.fn(),
    });
    const error = new ForbiddenError('secret argument');
    const handler = service['wrapToolCallback'](
        'create_content',
        async (_extra: unknown) => {
            await recordAgentRefusal({
                model,
                userUuid: defaultSessionUser.userUuid,
                organizationUuid: defaultSessionUser.organizationUuid,
                projectUuid: null,
                objectType: 'content',
                action: 'create',
                policyLayer: 'agent_scope',
                reasonCode: 'content_outside_agent_scope',
                error,
            });
            throw error;
        },
    );
    await expect(
        withAgentActionScope(
            defaultSessionUser,
            agentActionTestCases[0][1],
            true,
            () =>
                handler({
                    authInfo: {
                        extra: {
                            user: defaultSessionUser,
                            getAgentPermissionService: () => ({
                                loadRequest: vi.fn().mockResolvedValue({
                                    enforcementMode: 'off',
                                }),
                                assertOperationWithRequest: vi.fn(),
                            }),
                            account: fromSession(defaultSessionUser),
                        },
                    },
                }),
        ),
    ).rejects.toBe(error);
    expect(model.insert).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ policy_layer: 'agent_scope' }),
    );
});

test.each(agentActionTestCases)(
    'MCP dispatch CASL refusal: %s',
    async (_, surface, enabled, count) => {
        const service = createService();
        const model = { insert: vi.fn().mockResolvedValue(undefined) };
        Object.assign(service, {
            agentActionLogModel: model,
            recordToolCall: vi.fn(),
        });
        const error = new ForbiddenError('private permission details');
        const handler = service['wrapToolCallback'](
            'create_content',
            async (_extra: unknown) => {
                throw error;
            },
        );
        await expect(
            withAgentActionScope(defaultSessionUser, surface, enabled, () =>
                handler({
                    authInfo: {
                        extra: {
                            user: defaultSessionUser,
                            getAgentPermissionService: () => ({
                                loadRequest: vi.fn().mockResolvedValue({
                                    enforcementMode: 'off',
                                }),
                                assertOperationWithRequest: vi.fn(),
                            }),
                            account: fromSession(defaultSessionUser),
                        },
                    },
                }),
            ),
        ).rejects.toBe(error);
        expect(model.insert).toHaveBeenCalledTimes(count);
        if (count)
            expect(model.insert).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'create',
                    outcome: 'denied',
                    policy_layer: 'casl',
                    object_uuid: null,
                }),
            );
        expect(JSON.stringify(model.insert.mock.calls)).not.toContain(
            'private permission details',
        );
    },
);
