import { BuiltInSkills } from '../ai/skills/builtInSkills';
import { McpService } from './McpService';
import { classicQueryPath, makeMcpServerOptions } from './McpService.mock';

vi.mock('@sentry/node', () => ({
    getActiveSpan: () => undefined,
    wrapMcpServerWithSentry: (server: unknown) => server,
}));

const incrementMcpToolInputAdaptation = vi.fn();
const PROJECT = '3675b69e-8324-4110-bdca-059031aa8da3';

const makeMcpService = (): McpService =>
    new McpService({
        agentActionLogModel: { insert: vi.fn() },
        aiAgentToolsService: {
            canAuthorContent: vi.fn().mockResolvedValue(true),
            listMcpSkillResources: () => BuiltInSkills.listMcpResources(),
            getMcpSkillResourceBody: (uri: string) =>
                BuiltInSkills.getMcpResourceBody(uri),
        },
        aiOrganizationSettingsService: {
            getMcpProjectAccess: vi.fn().mockResolvedValue({ mode: 'all' }),
        },
        featureFlagService: {
            get: vi.fn().mockResolvedValue({ enabled: false }),
        },
        lightdashConfig: {
            mcp: { runSqlMaxLimit: 500 },
            siteUrl: 'https://lightdash.example',
        },
        prometheusMetrics: { incrementMcpToolInputAdaptation },
    } as unknown as ConstructorParameters<typeof McpService>[0]);

const toolCall = (name: string, args: Record<string, unknown>) => ({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
});

describe('recordToolInputAdaptations', () => {
    beforeEach(() => incrementMcpToolInputAdaptation.mockClear());

    it.each([
        [
            'list_content',
            { projectUuid: PROJECT, spaceSlug: null, page: 1 },
            [],
        ],
        [
            'list_content',
            { projectUuid: PROJECT, page: 1 },
            ['nullableKeyOmitted'],
        ],
        ['list_content', { projectUuid: PROJECT, page: 0 }, []],
        [
            'get_data_app_build_status',
            { projectUuid: PROJECT, appSlug: 'a', version: 2 },
            [],
        ],
        [
            'get_data_app_build_status',
            { projectUuid: PROJECT, appSlug: 'a', version: '2' },
            ['numberCoerced'],
        ],
    ])('counts %s %j as %j', async (tool, args, expected) => {
        const service = makeMcpService();
        const server = await service.createServer(
            makeMcpServerOptions({
                queryPath: classicQueryPath(true, false),
                dataAppBuildsEnabled: true,
            }),
        );
        await service.recordToolInputAdaptations(server, toolCall(tool, args));
        expect(incrementMcpToolInputAdaptation.mock.calls).toEqual(
            expected.map((adaptation) => [tool, adaptation]),
        );
    });

    it('ignores tools the server does not offer', async () => {
        const service = makeMcpService();
        const server = await service.createServer(makeMcpServerOptions());
        await service.recordToolInputAdaptations(
            server,
            toolCall('not_a_tool', { page: '2' }),
        );
        expect(incrementMcpToolInputAdaptation).not.toHaveBeenCalled();
    });
});
