import { createHash, randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import {
    ApiClient,
    fetchWithConnectionRetry,
    SITE_URL,
    type Body,
} from './api-client';
import { getRedirectLocation } from './auth';

const mcpHeaders = { Accept: 'application/json, text/event-stream' };

export type McpResult = {
    isError?: boolean;
    content: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
};
export type McpResponse<T> = { jsonrpc: string; id: number; result: T };

export function parseMcpResponse<T>(
    body: McpResponse<T> | string,
): McpResponse<T> {
    if (typeof body !== 'string') return body;
    const data = body
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .at(-1);
    if (!data) throw new Error('MCP response contains no SSE data');
    try {
        return JSON.parse(data.slice(5).trim()) as McpResponse<T>;
    } catch {
        throw new Error('MCP response contains invalid SSE JSON');
    }
}

export const mcpText = (result: McpResult) =>
    result.content
        .filter((content) => content.type === 'text')
        .map((content) => content.text ?? '')
        .join('\n');

// MCP refuses personal access tokens with agent identity on (the preview default), so sign in as an MCP client would
export async function createMcpOAuthToken(client: ApiClient): Promise<string> {
    const redirectUri = 'http://127.0.0.1:4321/callback';
    const resource = `${SITE_URL.replace(/\/+$/, '')}/api/v1/mcp`;
    const scope = 'mcp:read mcp:write';
    const registered = await new ApiClient().post<{
        client_id: string;
        client_secret: string;
    }>('/api/v1/oauth/register', {
        client_name: 'mcp-api-test',
        redirect_uris: [redirectUri],
        scope,
    });
    expect(registered.status).toBe(201);
    const { client_id: clientId, client_secret: clientSecret } =
        registered.body;
    const verifier = randomBytes(32).toString('base64url');
    const authorized = await client.post<string>(
        '/api/v1/oauth/authorize',
        {
            response_type: 'code',
            client_id: clientId,
            redirect_uri: redirectUri,
            scope,
            state: 'mcp-api-test',
            code_challenge: createHash('sha256')
                .update(verifier)
                .digest('base64url'),
            code_challenge_method: 'S256',
            resource,
            approve: 'true',
        },
        { headers: { Origin: new URL(SITE_URL).origin } },
    );
    const code = new URL(getRedirectLocation(authorized)).searchParams.get(
        'code',
    );
    if (!code) throw new Error('OAuth authorize returned no code');
    const tokenResponse = await fetchWithConnectionRetry(
        `${SITE_URL}/api/v1/oauth/token`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                redirect_uri: redirectUri,
                client_id: clientId,
                client_secret: clientSecret,
                code_verifier: verifier,
                resource,
            }),
        },
    );
    const tokenBody = (await tokenResponse.json()) as { access_token?: string };
    if (!tokenResponse.ok || !tokenBody.access_token)
        throw new Error(
            `OAuth token request failed with status ${tokenResponse.status}: ${JSON.stringify(tokenBody)}`,
        );
    return tokenBody.access_token;
}

export async function openMcpSession(client: ApiClient) {
    const authHeaders = {
        ...mcpHeaders,
        Authorization: `Bearer ${await createMcpOAuthToken(client)}`,
    };
    const mcp = new ApiClient();
    const response = await mcp.post<McpResponse<unknown> | string>(
        '/api/v1/mcp',
        {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
                protocolVersion: '2025-03-26',
                capabilities: {},
                clientInfo: { name: 'mcp-api-test', version: '1.0.0' },
            },
        },
        { headers: authHeaders },
    );
    expect(response.status).toBe(200);
    expect(parseMcpResponse(response.body).result).toHaveProperty(
        'protocolVersion',
    );
    const sessionId = response.headers.get('mcp-session-id');
    expect(sessionId).toBeTruthy();
    const headers = { ...authHeaders, 'Mcp-Session-Id': sessionId! };
    let requestId = 1;
    const callTool = async (name: string, args: Record<string, unknown>) => {
        requestId += 1;
        const called = await mcp.post<McpResponse<McpResult> | string>(
            '/api/v1/mcp',
            {
                jsonrpc: '2.0',
                id: requestId,
                method: 'tools/call',
                params: { name, arguments: args },
            },
            { headers },
        );
        expect(called.status).toBe(200);
        const parsed = parseMcpResponse(called.body);
        expect(parsed.id).toBe(requestId);
        return parsed.result;
    };
    const readResource = async (uri: string) => {
        requestId += 1;
        const resourceResponse = await mcp.post<
            | McpResponse<{
                  contents: Array<{
                      uri: string;
                      mimeType: string;
                      text: string;
                  }>;
              }>
            | string
        >(
            '/api/v1/mcp',
            {
                jsonrpc: '2.0',
                id: requestId,
                method: 'resources/read',
                params: { uri },
            },
            { headers },
        );
        expect(resourceResponse.status).toBe(200);
        const parsed = parseMcpResponse(resourceResponse.body);
        expect(parsed.id).toBe(requestId);
        return parsed.result;
    };
    let toolNames: Promise<string[]> | null = null;
    const listToolNames = () => {
        toolNames ??= (async () => {
            requestId += 1;
            const listed = await mcp.post<
                McpResponse<{ tools: Array<{ name: string }> }> | string
            >(
                '/api/v1/mcp',
                { jsonrpc: '2.0', id: requestId, method: 'tools/list' },
                { headers },
            );
            expect(listed.status).toBe(200);
            return parseMcpResponse(listed.body).result.tools.map(
                ({ name }) => name,
            );
        })();
        return toolNames;
    };
    return Object.assign(callTool, { readResource, listToolNames });
}

export type McpSession = Awaited<ReturnType<typeof openMcpSession>>;

type McpSqlRun = { result: McpResult; rows: Record<string, unknown>[] | null };

const rowsOf = (result: McpResult) =>
    (result.structuredContent?.result as { rows?: Record<string, unknown>[] })
        ?.rows ?? null;

/** Runs one SQL statement as the agent: run_sql when listed, else a one-node query. */
export async function runMcpSql(
    callTool: McpSession,
    args: { projectUuid: string; sql: string; limit: number },
): Promise<McpSqlRun> {
    if ((await callTool.listToolNames()).includes('run_sql')) {
        const result = await callTool('run_sql', args);
        return { result, rows: result.isError ? null : rowsOf(result) };
    }
    const result = await callTool('query', {
        projectUuid: args.projectUuid,
        queries: [
            {
                sourceType: 'sql',
                nodeId: 'agent_sql',
                title: 'Agent SQL',
                description: 'Runs the test statement.',
                sql: args.sql,
                limit: args.limit,
            },
        ],
    });
    if (result.isError) return { result, rows: null };
    const content = result.structuredContent as {
        status: 'done' | 'running';
        rows: Record<string, unknown>[] | null;
        nodes: Array<{ queryUuid: string }>;
    };
    if (content.status === 'done') return { result, rows: content.rows };
    const { queryUuid } = content.nodes[0];
    for (let attempt = 0; attempt < 60; attempt += 1) {
        const polled = await callTool('get_query_result', {
            projectUuid: args.projectUuid,
            queryUuid,
        });
        const status = (polled.structuredContent?.result as { status?: string })
            ?.status;
        if (polled.isError || (status !== 'running' && status !== 'done'))
            return { result: { ...polled, isError: true }, rows: null };
        if (status === 'done') return { result: polled, rows: rowsOf(polled) };
    }
    throw new Error(`MCP query ${queryUuid} still running after polling`);
}
