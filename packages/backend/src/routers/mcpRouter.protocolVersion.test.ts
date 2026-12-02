// eslint-disable-next-line import/extensions
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
// eslint-disable-next-line import/extensions
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { MCP_SUPPORTED_PROTOCOL_VERSIONS } from '../ee/services/McpService/McpService';
import { isUnsupportedProtocolVersion } from './mcpRouter';

const transportReportsUnsupportedVersion = async (
    body: unknown,
    protocolVersion: string | undefined,
) => {
    const server = new McpServer({ name: 'test', version: '1' });
    const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
        sessionIdGenerator: undefined,
    });
    const onerror = vi.fn<(error: Error) => void>();
    transport.onerror = onerror;
    await server.connect(transport);
    try {
        await transport.handleRequest(
            new Request('http://localhost/api/v1/mcp', {
                method: 'POST',
                headers: {
                    accept: 'application/json, text/event-stream',
                    'content-type': 'application/json',
                    ...(protocolVersion
                        ? { 'mcp-protocol-version': protocolVersion }
                        : {}),
                },
                body: JSON.stringify(body),
            }),
        );
    } finally {
        await server.close();
    }
    return onerror.mock.calls.some(([error]) =>
        error.message.includes('Unsupported protocol version'),
    );
};

const initialize = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1' },
    },
};

const bodies: Record<string, unknown> = {
    initialize,
    'initialize without clientInfo': {
        ...initialize,
        params: { protocolVersion: '2025-11-25', capabilities: {} },
    },
    'server/discover': {
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {},
    },
    'tools/list': { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    'notifications/initialized': {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
    },
};

const protocolVersions = [
    '2026-07-28',
    'not-a-version',
    ...MCP_SUPPORTED_PROTOCOL_VERSIONS,
    undefined,
];

describe('isUnsupportedProtocolVersion', () => {
    it.each(
        Object.entries(bodies).flatMap(([name, body]) =>
            protocolVersions.map((protocolVersion) => ({
                name,
                body,
                protocolVersion,
            })),
        ),
    )(
        'matches the SDK transport for $name on $protocolVersion',
        async ({ body, protocolVersion }) => {
            expect(isUnsupportedProtocolVersion(body, protocolVersion)).toBe(
                await transportReportsUnsupportedVersion(body, protocolVersion),
            );
        },
    );

    it('answers the 2026-07-28 probe early', () => {
        expect(
            isUnsupportedProtocolVersion(
                bodies['server/discover'],
                '2026-07-28',
            ),
        ).toBe(true);
    });
});
