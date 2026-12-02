const MAX_MESSAGES = 20;
const MAX_NAME_LENGTH = 128;

export type McpRequestLogFields = {
    mcpMethods: string[];
    mcpToolNames: string[];
};

const getString = (value: unknown, key: string): string | null => {
    if (typeof value !== 'object' || value === null || !(key in value)) {
        return null;
    }
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'string' ? field.slice(0, MAX_NAME_LENGTH) : null;
};

// Only JSON-RPC method and tool names: bodies carry customer data.
export const getMcpRequestLogFields = (body: unknown): McpRequestLogFields => {
    const messages = (Array.isArray(body) ? body : [body]).slice(
        0,
        MAX_MESSAGES,
    );
    const mcpMethods: string[] = [];
    const mcpToolNames: string[] = [];
    messages.forEach((message) => {
        const method = getString(message, 'method');
        if (method === null) return;
        mcpMethods.push(method);
        if (method !== 'tools/call') return;
        const params =
            typeof message === 'object' && message !== null
                ? (message as { params?: unknown }).params
                : undefined;
        const toolName = getString(params, 'name');
        if (toolName !== null) mcpToolNames.push(toolName);
    });
    return { mcpMethods, mcpToolNames };
};

export const formatMcpRequestLogFields = ({
    mcpMethods,
    mcpToolNames,
}: McpRequestLogFields): string =>
    `methods: ${mcpMethods.join(',') || 'none'}${
        mcpToolNames.length > 0 ? `, tools: ${mcpToolNames.join(',')}` : ''
    }`;
