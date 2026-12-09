import {
    assertUnreachable,
    ForbiddenError,
    type MemberAbility,
} from '@lightdash/common';
import {
    ACCESS_LIMIT_REFUSAL,
    getAccessLimit,
} from '../operationAccess/accessLimit';
import { type OperationAccess } from '../operationAccess/classification';

export const MCP_TOOL_SCOPE_MAP: Readonly<Record<string, OperationAccess>> = {
    connect_agent: 'read',
    get_lightdash_version: 'read',
    generate_hashes: 'read',
    list_explores: 'read',
    grep_fields: 'read',
    get_metadata: 'read',
    find_content: 'read',
    list_content: 'read',
    read_content: 'read',
    resolve_url: 'read',
    create_content: 'write',
    edit_content: 'write',
    create_scheduled_delivery: 'write',
    list_projects: 'read',
    get_context: 'read',
    list_agents: 'read',
    route_agent: 'read',
    run_metric_query: 'read',
    query: 'read',
    render_chart: 'read',
    get_custom_chart_type_frame: 'read',
    run_sql: 'read',
    get_query_result: 'read',
    search_field_values: 'read',
    list_verified_content: 'read',
    run_ai_writeback: 'write',
    get_ai_writeback_status: 'read',
    generate_data_app: 'write',
    iterate_data_app: 'write',
    list_data_app_themes: 'read',
    list_data_app_connections: 'read',
    get_data_app_build_status: 'read',
    create_custom_chart_type: 'write',
    iterate_custom_chart_type: 'write',
    find_custom_chart_types: 'read',
    list_custom_chart_types: 'read',
    list_skills: 'read',
    read_skill: 'read',
    read_skill_resource: 'read',
};

export const isMcpToolAllowed = (
    scopes: readonly string[],
    toolName: string,
): boolean => {
    if (!Object.hasOwn(MCP_TOOL_SCOPE_MAP, toolName)) return false;
    return (
        scopes.includes('mcp:write') ||
        (scopes.includes('mcp:read') && MCP_TOOL_SCOPE_MAP[toolName] === 'read')
    );
};

export const assertOAuthMcpToolAllowed = (
    ability: MemberAbility,
    toolName: string,
): void => {
    const limit = getAccessLimit(ability);
    if (limit === null) return;
    if (
        limit.credential === 'oauth' &&
        isMcpToolAllowed(limit.scopes, toolName)
    )
        return;
    limit.record(
        'call',
        'McpTool',
        Object.hasOwn(MCP_TOOL_SCOPE_MAP, toolName) ? toolName : '[unknown]',
    );
    switch (limit.credential) {
        case 'oauth':
            if (limit.mode === 'enforce')
                throw new ForbiddenError(
                    'OAuth scope does not allow this MCP tool',
                );
            return;
        case 'capture':
            throw new ForbiddenError(ACCESS_LIMIT_REFUSAL);
        default:
            assertUnreachable(limit, 'Unknown access limit');
    }
};
