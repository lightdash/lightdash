import {
    KnexPaginateArgs,
    KnexPaginatedData,
    McpActivityDirection,
    McpActivityFilters,
    McpActivityItem,
    McpActivitySort,
    McpActivityStats,
    McpActivityStatsFilters,
} from '@lightdash/common';
import { Knex } from 'knex';
import { DatabaseError } from 'pg';
import { validate as isValidUuid } from 'uuid';
import { EmailTableName } from '../../database/entities/emails';
import { OrganizationTableName } from '../../database/entities/organizations';
import { ProjectTableName } from '../../database/entities/projects';
import { UserTableName } from '../../database/entities/users';
import KnexPaginate from '../../database/pagination';
import {
    AiAgentTableName,
    AiMcpServerTableName,
} from '../database/entities/aiAgent';
import {
    DbMcpSessionClientInfo,
    DbMcpToolCall,
    McpSessionClientInfoTableName,
    McpToolCallTableName,
} from '../database/entities/mcpToolCall';

export type CreateMcpToolCall = Omit<
    DbMcpToolCall,
    'mcp_tool_call_uuid' | 'created_at' | 'tool_args' | 'result_metadata'
> & {
    tool_args: object;
    result_metadata: object | null;
};

export type SaveMcpSessionClientInfo = {
    sessionId: string;
    userUuid: string;
    organizationUuid: string;
    clientName: string;
    clientVersion: string | null;
};

// Oversized args are replaced (not truncated mid-JSON) so tool_args stays
// valid jsonb; the original size is kept for the admin UI to explain the gap.
const MAX_TOOL_ARGS_BYTES = 64 * 1024;

const STATS_TOP_TOOLS_LIMIT = 6;
const STATS_AGENTS_LIMIT = 6;
const STATS_RECENT_ERRORS_LIMIT = 5;

// A session left open across sittings is split into display segments at
// this inactivity gap, so old calls aren't hoisted out of their
// chronological neighborhood when the session resumes days later
const SESSION_SEGMENT_INACTIVITY_GAP_HOURS = 1;

const OPTIONAL_REFERENCE_FOREIGN_KEYS = {
    mcp_tool_call_project_uuid_foreign: 'project_uuid',
    mcp_tool_call_agent_uuid_foreign: 'agent_uuid',
} as const;

const getVanishedOptionalReference = (
    error: unknown,
): 'project_uuid' | 'agent_uuid' | undefined => {
    if (
        !(error instanceof DatabaseError) ||
        error.code !== '23503' ||
        error.constraint === undefined ||
        !Object.hasOwn(OPTIONAL_REFERENCE_FOREIGN_KEYS, error.constraint)
    ) {
        return undefined;
    }
    return OPTIONAL_REFERENCE_FOREIGN_KEYS[
        error.constraint as keyof typeof OPTIONAL_REFERENCE_FOREIGN_KEYS
    ];
};

const capToolArgs = (args: object): object => {
    const serialized = JSON.stringify(args);
    if (serialized.length <= MAX_TOOL_ARGS_BYTES) {
        return args;
    }
    return {
        truncated: true,
        originalSizeBytes: serialized.length,
    };
};

export class McpToolCallModel {
    private database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    async createToolCall(data: CreateMcpToolCall): Promise<void> {
        try {
            await this.insertToolCall(data);
        } catch (error) {
            const vanished = getVanishedOptionalReference(error);
            if (vanished === undefined) throw error;
            await this.insertToolCall({ ...data, [vanished]: null });
        }
    }

    private async insertToolCall(data: CreateMcpToolCall): Promise<void> {
        await this.database(McpToolCallTableName).insert({
            ...data,
            project_uuid: this.projectInOrganization(
                data.project_uuid,
                data.organization_uuid,
            ),
            agent_uuid: this.agentInOrganization(
                data.agent_uuid,
                data.organization_uuid,
            ),
            tool_args: capToolArgs(data.tool_args),
        });
    }

    private projectInOrganization(
        projectUuid: string | null,
        organizationUuid: string,
    ): Knex.Raw<string> | null {
        if (projectUuid === null || !isValidUuid(projectUuid)) return null;
        return this.database.raw<string>('?', [
            this.database(ProjectTableName)
                .innerJoin(
                    OrganizationTableName,
                    `${OrganizationTableName}.organization_id`,
                    `${ProjectTableName}.organization_id`,
                )
                .where(`${ProjectTableName}.project_uuid`, projectUuid)
                .andWhere(
                    `${OrganizationTableName}.organization_uuid`,
                    organizationUuid,
                )
                .select(`${ProjectTableName}.project_uuid`),
        ]);
    }

    private agentInOrganization(
        agentUuid: string | null,
        organizationUuid: string,
    ): Knex.Raw<string> | null {
        if (agentUuid === null || !isValidUuid(agentUuid)) return null;
        return this.database.raw<string>('?', [
            this.database(AiAgentTableName)
                .where(`${AiAgentTableName}.ai_agent_uuid`, agentUuid)
                .andWhere(
                    `${AiAgentTableName}.organization_uuid`,
                    organizationUuid,
                )
                .select(`${AiAgentTableName}.ai_agent_uuid`),
        ]);
    }

    async saveSessionClientInfo(data: SaveMcpSessionClientInfo): Promise<void> {
        await this.database(McpSessionClientInfoTableName).insert({
            mcp_session_id: data.sessionId,
            user_uuid: data.userUuid,
            organization_uuid: data.organizationUuid,
            client_name: data.clientName,
            client_version: data.clientVersion,
        });
    }

    // Scoped to the caller so an echoed session id of another user reads nothing
    async findSessionClientInfo(
        sessionId: string,
        userUuid: string,
        organizationUuid: string,
    ): Promise<DbMcpSessionClientInfo | undefined> {
        return this.database(McpSessionClientInfoTableName)
            .where({
                mcp_session_id: sessionId,
                user_uuid: userUuid,
                organization_uuid: organizationUuid,
            })
            .first();
    }

    private buildActivityQuery(
        organizationUuid: string,
        filters: McpActivityFilters | undefined,
        excludedProjectUuids: string[],
    ): Knex.QueryBuilder {
        const query = this.database(McpToolCallTableName).where(
            `${McpToolCallTableName}.organization_uuid`,
            organizationUuid,
        );

        // Calls with no project stay visible: NOT IN alone would drop them.
        if (excludedProjectUuids.length > 0) {
            void query.where((builder) => {
                void builder
                    .whereNull(`${McpToolCallTableName}.project_uuid`)
                    .orWhereNotIn(
                        `${McpToolCallTableName}.project_uuid`,
                        excludedProjectUuids,
                    );
            });
        }

        if (filters?.projectUuids && filters.projectUuids.length > 0) {
            void query.whereIn(
                `${McpToolCallTableName}.project_uuid`,
                filters.projectUuids,
            );
        }
        if (filters?.userUuids && filters.userUuids.length > 0) {
            void query.whereIn(
                `${McpToolCallTableName}.user_uuid`,
                filters.userUuids,
            );
        }
        if (filters?.agentUuids && filters.agentUuids.length > 0) {
            void query.whereIn(
                `${McpToolCallTableName}.agent_uuid`,
                filters.agentUuids,
            );
        }
        if (filters?.toolNames && filters.toolNames.length > 0) {
            void query.whereIn(
                `${McpToolCallTableName}.tool_name`,
                filters.toolNames,
            );
        }
        if (filters?.clientNames && filters.clientNames.length > 0) {
            void query.whereIn(
                `${McpToolCallTableName}.client_name`,
                filters.clientNames,
            );
        }
        if (filters?.status) {
            void query.where(`${McpToolCallTableName}.status`, filters.status);
        }
        if (filters?.dateFrom) {
            void query.where(
                `${McpToolCallTableName}.created_at`,
                '>=',
                filters.dateFrom,
            );
        }
        if (filters?.dateTo) {
            void query.where(
                `${McpToolCallTableName}.created_at`,
                '<=',
                filters.dateTo,
            );
        }

        return query;
    }

    /**
     * Wraps the filtered calls in a window-function CTE chain that assigns
     * each call to a display block (its session id, or a shared no-session
     * block), splits blocks into segments on inactivity gaps, and anchors
     * each segment at its latest (or earliest, for asc) call. Ordering by
     * the anchor keeps segments contiguous in the stream while sessionless
     * calls stay in their chronological position. The final CTE is aliased
     * back to the tool-call table name so the caller's joins and selects
     * work unchanged.
     */
    private buildSessionGroupedQuery(
        organizationUuid: string,
        filters: McpActivityFilters | undefined,
        excludedProjectUuids: string[],
        direction: 'asc' | 'desc',
    ): Knex.QueryBuilder {
        const filteredCalls = this.buildActivityQuery(
            organizationUuid,
            filters,
            excludedProjectUuids,
        )
            .select(`${McpToolCallTableName}.*`)
            .select(
                this.database.raw(
                    `COALESCE(${McpToolCallTableName}.mcp_session_id::text, 'no-session') AS session_block_key`,
                ),
            );

        const anchorFn = direction === 'asc' ? 'min' : 'max';

        return this.database
            .with('filtered_calls', filteredCalls)
            .with(
                'gapped_calls',
                this.database.raw(
                    `
                    SELECT *,
                        CASE
                            WHEN created_at - lag(created_at) OVER (
                                PARTITION BY session_block_key ORDER BY created_at
                            ) > make_interval(hours => ?)
                            THEN 1 ELSE 0
                        END AS gap_start
                    FROM filtered_calls
                `,
                    [SESSION_SEGMENT_INACTIVITY_GAP_HOURS],
                ),
            )
            .with(
                'segmented_calls',
                this.database.raw(`
                    SELECT *,
                        sum(gap_start) OVER (
                            PARTITION BY session_block_key ORDER BY created_at
                        ) AS session_segment
                    FROM gapped_calls
                `),
            )
            .with(
                'session_blocks',
                this.database.raw(`
                    SELECT *,
                        ${anchorFn}(created_at) OVER (
                            PARTITION BY session_block_key, session_segment
                        ) AS session_anchor_at,
                        (count(*) OVER (
                            PARTITION BY session_block_key, session_segment
                        ))::int AS session_call_count,
                        (count(*) FILTER (WHERE status = 'error') OVER (
                            PARTITION BY session_block_key, session_segment
                        ))::int AS session_error_count
                    FROM segmented_calls
                `),
            )
            .from({ [McpToolCallTableName]: 'session_blocks' });
    }

    async findActivityPaginated({
        organizationUuid,
        paginateArgs,
        filters,
        excludedProjectUuids,
        sort,
        groupBySession = false,
    }: {
        organizationUuid: string;
        paginateArgs?: KnexPaginateArgs;
        filters?: McpActivityFilters;
        excludedProjectUuids: string[];
        sort?: McpActivitySort;
        groupBySession?: boolean;
    }): Promise<KnexPaginatedData<McpActivityItem[]>> {
        const sortColumn =
            sort?.field === 'durationMs' ? 'duration_ms' : 'created_at';
        const direction = sort?.direction ?? 'desc';
        // Session grouping reorders rows around segment anchors, which only
        // makes sense for the time sort
        const isSessionGrouped = groupBySession && sortColumn === 'created_at';

        const query = (
            isSessionGrouped
                ? this.buildSessionGroupedQuery(
                      organizationUuid,
                      filters,
                      excludedProjectUuids,
                      direction,
                  )
                : this.buildActivityQuery(
                      organizationUuid,
                      filters,
                      excludedProjectUuids,
                  )
        )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${McpToolCallTableName}.user_uuid`,
            )
            .leftJoin(EmailTableName, function joinPrimaryEmail() {
                void this.on(
                    `${EmailTableName}.user_id`,
                    '=',
                    `${UserTableName}.user_id`,
                ).andOnVal(`${EmailTableName}.is_primary`, true);
            })
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${McpToolCallTableName}.project_uuid`,
            )
            .leftJoin(
                AiAgentTableName,
                `${AiAgentTableName}.ai_agent_uuid`,
                `${McpToolCallTableName}.agent_uuid`,
            )
            .leftJoin(
                AiMcpServerTableName,
                `${AiMcpServerTableName}.ai_mcp_server_uuid`,
                `${McpToolCallTableName}.ai_mcp_server_uuid`,
            )
            .select<
                {
                    mcp_tool_call_uuid: string;
                    created_at: Date;
                    user_uuid: string;
                    user_name: string;
                    user_email: string | null;
                    project_uuid: string | null;
                    project_name: string | null;
                    agent_uuid: string | null;
                    agent_name: string | null;
                    tool_name: string;
                    tool_args: Record<string, unknown>;
                    status: 'success' | 'error';
                    error_message: string | null;
                    duration_ms: number;
                    client_name: string | null;
                    client_version: string | null;
                    user_agent: string | null;
                    auth_type: string;
                    protocol_version: string | null;
                    mcp_session_id: string | null;
                    direction: McpActivityDirection;
                    ai_mcp_server_uuid: string | null;
                    mcp_server_name: string | null;
                    session_group_key?: string;
                    session_call_count?: number;
                    session_error_count?: number;
                }[]
            >([
                `${McpToolCallTableName}.mcp_tool_call_uuid`,
                `${McpToolCallTableName}.created_at`,
                `${McpToolCallTableName}.user_uuid`,
                this.database.raw(
                    `COALESCE(NULLIF(TRIM(CONCAT(${UserTableName}.first_name, ' ', ${UserTableName}.last_name)), ''), ${EmailTableName}.email, 'Unknown user') as user_name`,
                ),
                `${EmailTableName}.email as user_email`,
                `${McpToolCallTableName}.project_uuid`,
                `${ProjectTableName}.name as project_name`,
                `${McpToolCallTableName}.agent_uuid`,
                `${AiAgentTableName}.name as agent_name`,
                `${McpToolCallTableName}.tool_name`,
                `${McpToolCallTableName}.tool_args`,
                `${McpToolCallTableName}.status`,
                `${McpToolCallTableName}.error_message`,
                `${McpToolCallTableName}.duration_ms`,
                `${McpToolCallTableName}.client_name`,
                `${McpToolCallTableName}.client_version`,
                `${McpToolCallTableName}.user_agent`,
                `${McpToolCallTableName}.auth_type`,
                `${McpToolCallTableName}.protocol_version`,
                `${McpToolCallTableName}.mcp_session_id`,
                `${McpToolCallTableName}.direction`,
                `${McpToolCallTableName}.ai_mcp_server_uuid`,
                `${AiMcpServerTableName}.name as mcp_server_name`,
            ]);

        if (isSessionGrouped) {
            void query.select(
                this.database.raw(
                    `${McpToolCallTableName}.session_block_key || ':' || ${McpToolCallTableName}.session_segment AS session_group_key`,
                ),
                `${McpToolCallTableName}.session_call_count`,
                `${McpToolCallTableName}.session_error_count`,
            );
            // Anchor ordering keeps each segment's calls contiguous;
            // block-key tie-break keeps whole segments intact when anchors
            // collide
            void query.orderBy([
                {
                    column: `${McpToolCallTableName}.session_anchor_at`,
                    order: direction,
                },
                {
                    column: `${McpToolCallTableName}.session_block_key`,
                    order: 'asc',
                },
                {
                    column: `${McpToolCallTableName}.created_at`,
                    order: direction,
                },
                {
                    column: `${McpToolCallTableName}.mcp_tool_call_uuid`,
                    order: 'asc',
                },
            ]);
        } else {
            // uuid tie-breaker keeps pagination stable when sort values collide
            void query.orderBy([
                {
                    column: `${McpToolCallTableName}.${sortColumn}`,
                    order: direction,
                },
                {
                    column: `${McpToolCallTableName}.mcp_tool_call_uuid`,
                    order: 'asc',
                },
            ]);
        }

        // Counting the un-joined base query skips the window-function passes
        // (and the 1:1 display joins) the count doesn't need
        const { data, pagination } = await KnexPaginate.paginate(
            query,
            paginateArgs,
            this.buildActivityQuery(
                organizationUuid,
                filters,
                excludedProjectUuids,
            ),
        );

        return {
            data: data.map((row) => ({
                uuid: row.mcp_tool_call_uuid,
                createdAt: row.created_at.toISOString(),
                user: {
                    uuid: row.user_uuid,
                    name: row.user_name,
                    email: row.user_email,
                },
                project: row.project_uuid
                    ? {
                          uuid: row.project_uuid,
                          name: row.project_name ?? 'Unknown project',
                      }
                    : null,
                agent: row.agent_uuid
                    ? {
                          uuid: row.agent_uuid,
                          name: row.agent_name ?? 'Unknown agent',
                      }
                    : null,
                toolName: row.tool_name,
                toolArgs: row.tool_args,
                status: row.status,
                errorMessage: row.error_message,
                durationMs: row.duration_ms,
                clientName: row.client_name,
                clientVersion: row.client_version,
                userAgent: row.user_agent,
                authType: row.auth_type,
                protocolVersion: row.protocol_version,
                sessionId: row.mcp_session_id,
                direction: row.direction,
                mcpServer: row.ai_mcp_server_uuid
                    ? {
                          uuid: row.ai_mcp_server_uuid,
                          name: row.mcp_server_name ?? 'Unknown MCP server',
                      }
                    : null,
                sessionGroup:
                    row.session_group_key !== undefined
                        ? {
                              key: row.session_group_key,
                              callCount: row.session_call_count ?? 0,
                              errorCount: row.session_error_count ?? 0,
                          }
                        : null,
            })),
            pagination,
        };
    }

    async getActivityStats({
        organizationUuid,
        filters,
        excludedProjectUuids,
    }: {
        organizationUuid: string;
        filters?: McpActivityStatsFilters;
        excludedProjectUuids: string[];
    }): Promise<McpActivityStats> {
        const countsQuery = this.buildActivityQuery(
            organizationUuid,
            filters,
            excludedProjectUuids,
        )
            .select<{ total_calls: number; error_calls: number }[]>(
                this.database.raw('count(*)::int as total_calls'),
                this.database.raw(
                    `count(*) filter (where ${McpToolCallTableName}.status = 'error')::int as error_calls`,
                ),
            )
            .first();

        const topToolsQuery = this.buildActivityQuery(
            organizationUuid,
            filters,
            excludedProjectUuids,
        )
            .select<{ tool_name: string; count: number }[]>(
                `${McpToolCallTableName}.tool_name`,
                this.database.raw('count(*)::int as count'),
            )
            .groupBy(`${McpToolCallTableName}.tool_name`)
            .orderBy([
                { column: 'count', order: 'desc' },
                { column: 'tool_name', order: 'asc' },
            ])
            .limit(STATS_TOP_TOOLS_LIMIT);

        const agentsQuery = this.buildActivityQuery(
            organizationUuid,
            filters,
            excludedProjectUuids,
        )
            .leftJoin(
                AiAgentTableName,
                `${AiAgentTableName}.ai_agent_uuid`,
                `${McpToolCallTableName}.agent_uuid`,
            )
            .select<
                {
                    agent_uuid: string | null;
                    agent_name: string | null;
                    count: number;
                }[]
            >(
                `${McpToolCallTableName}.agent_uuid`,
                `${AiAgentTableName}.name as agent_name`,
                this.database.raw('count(*)::int as count'),
            )
            .groupBy([
                `${McpToolCallTableName}.agent_uuid`,
                `${AiAgentTableName}.name`,
            ])
            .orderBy([
                { column: 'count', order: 'desc' },
                { column: 'agent_name', order: 'asc' },
            ])
            .limit(STATS_AGENTS_LIMIT);

        const recentErrorsQuery = this.findActivityPaginated({
            organizationUuid,
            paginateArgs: { page: 1, pageSize: STATS_RECENT_ERRORS_LIMIT },
            filters: { ...filters, status: 'error' },
            excludedProjectUuids,
            sort: { field: 'createdAt', direction: 'desc' },
        });

        const [counts, topTools, agents, recentErrors] = await Promise.all([
            countsQuery,
            topToolsQuery,
            agentsQuery,
            recentErrorsQuery,
        ]);

        return {
            totalCalls: counts?.total_calls ?? 0,
            errorCalls: counts?.error_calls ?? 0,
            topTools: topTools.map((row) => ({
                toolName: row.tool_name,
                count: row.count,
            })),
            agents: agents.map((row) => ({
                agent: row.agent_uuid
                    ? {
                          uuid: row.agent_uuid,
                          name: row.agent_name ?? 'Unknown agent',
                      }
                    : null,
                count: row.count,
            })),
            recentErrors: recentErrors.data,
        };
    }

    async deleteToolCallsOlderThan(days: number): Promise<number> {
        return this.deleteOlderThan(McpToolCallTableName, days);
    }

    async deleteSessionClientInfoOlderThan(days: number): Promise<number> {
        return this.deleteOlderThan(McpSessionClientInfoTableName, days);
    }

    private async deleteOlderThan(
        tableName:
            | typeof McpToolCallTableName
            | typeof McpSessionClientInfoTableName,
        days: number,
    ): Promise<number> {
        // A non-positive retention would compute a future cutoff and delete
        // everything
        if (!Number.isInteger(days) || days <= 0) {
            throw new Error(`Invalid retention days: ${days}`);
        }
        return this.database(tableName)
            .where(
                'created_at',
                '<',
                this.database.raw('now() - make_interval(days => ?)', [days]),
            )
            .delete();
    }
}
