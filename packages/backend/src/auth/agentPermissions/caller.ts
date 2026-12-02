import { type AuthType } from '@lightdash/common';

// PATs reach MCP only with agent identity off, or while the temporary
// `mcp-pat-with-agent-identity` flag admits the caller, and skip MCP agent policy.
// Personal CLI logins stay OAuth on this surface
// and need MCP scopes; the CLI browser login only requests REST read/write.
export const mcpAgentPermissionsApply = (
    authenticationType: AuthType | undefined,
): boolean =>
    authenticationType === 'oauth' || authenticationType === 'session';
