import { QueryExecutionContext, type AuthType } from '@lightdash/common';

/**
 * Query execution contexts whose raw SQL is subject to the project's agent SQL
 * scope.
 *
 * The human SQL Runner is deliberately absent: the scope narrows what an agent
 * will read, it does not narrow what a person with `manage SqlRunner` may
 * query. Restricting the SQL Runner here would silently shrink a surface
 * customers rely on.
 *
 * Agent-facing entry points funnel through
 * `AsyncQueryService.executeAsyncSqlQuery`. Query-sources shares its default
 * context with people, so OAuth authentication identifies the agent surface
 * there without narrowing human query-sources.
 */
const AGENT_SCOPED_QUERY_CONTEXTS: ReadonlySet<QueryExecutionContext> = new Set(
    [
        QueryExecutionContext.AI,
        QueryExecutionContext.MCP_RUN_SQL,
        QueryExecutionContext.MCP_QUERY,
    ],
);

export const isAgentScopedQueryContext = (
    context: QueryExecutionContext | undefined,
    authenticationType: AuthType,
): boolean =>
    !!context &&
    (AGENT_SCOPED_QUERY_CONTEXTS.has(context) ||
        (context === QueryExecutionContext.MULTI_SOURCE_QUERY &&
            authenticationType === 'oauth'));
