import knex from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
import { DatabaseError } from 'pg';
import { McpToolCallModel, type CreateMcpToolCall } from './McpToolCallModel';

const organizationUuid = '0b0c3a4e-1d6f-4c11-9a52-6f0d2b1c0a01';
const userUuid = '0b0c3a4e-1d6f-4c11-9a52-6f0d2b1c0a02';
const requestedProjectUuid = '0b0c3a4e-1d6f-4c11-9a52-6f0d2b1c0a03';
const requestedAgentUuid = '0b0c3a4e-1d6f-4c11-9a52-6f0d2b1c0a04';

const toolCall = (
    overrides: Partial<CreateMcpToolCall> = {},
): CreateMcpToolCall => ({
    organization_uuid: organizationUuid,
    user_uuid: userUuid,
    project_uuid: requestedProjectUuid,
    agent_uuid: requestedAgentUuid,
    tool_name: 'run_sql',
    tool_args: {
        projectUuid: requestedProjectUuid,
        agentUuid: requestedAgentUuid,
    },
    status: 'error',
    error_message: 'Project not found',
    duration_ms: 3,
    result_metadata: null,
    client_name: null,
    client_version: null,
    user_agent: null,
    auth_type: 'oauth',
    protocol_version: null,
    mcp_session_id: null,
    direction: 'inbound',
    ai_mcp_server_uuid: null,
    ...overrides,
});

const foreignKeyViolation = (constraint: string) => {
    const error = new DatabaseError(
        'insert or update on table "mcp_tool_call" violates foreign key constraint',
        0,
        'error',
    );
    error.code = '23503';
    error.constraint = constraint;
    return error;
};

describe('McpToolCallModel.createToolCall', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    const model = new McpToolCallModel({ database });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    test('attributes project and agent only through rows in the caller organization', async () => {
        tracker.on.insert('mcp_tool_call').response([]);

        await model.createToolCall(toolCall());

        const [insert] = tracker.history.insert;
        expect(insert.sql).toContain(
            'from "projects" inner join "organizations"',
        );
        expect(insert.sql).toMatch(
            /\(select "projects"\."project_uuid" from "projects" inner join "organizations" on "organizations"\."organization_id" = "projects"\."organization_id" where "projects"\."project_uuid" = \$\d+ and "organizations"\."organization_uuid" = \$\d+\)/,
        );
        expect(insert.sql).toMatch(
            /\(select "ai_agent"\."ai_agent_uuid" from "ai_agent" where "ai_agent"\."ai_agent_uuid" = \$\d+ and "ai_agent"\."organization_uuid" = \$\d+\)/,
        );
        expect(
            insert.bindings.filter((value) => value === organizationUuid),
        ).toHaveLength(3);
        expect(insert.bindings).toContain(
            JSON.stringify({
                projectUuid: requestedProjectUuid,
                agentUuid: requestedAgentUuid,
            }),
        );
    });

    test('writes no project or agent attribution for values that are not UUIDs', async () => {
        tracker.on.insert('mcp_tool_call').response([]);

        await model.createToolCall(
            toolCall({
                project_uuid: 'not-a-project',
                agent_uuid: 'not-an-agent',
                tool_args: { projectUuid: 'not-a-project' },
            }),
        );

        const [insert] = tracker.history.insert;
        expect(insert.sql).not.toContain('from "projects"');
        expect(insert.sql).not.toContain('from "ai_agent"');
        expect(insert.bindings).not.toContain('not-a-project');
        expect(insert.bindings).not.toContain('not-an-agent');
        expect(insert.bindings).toContain(
            JSON.stringify({ projectUuid: 'not-a-project' }),
        );
    });

    test.each([
        {
            constraint: 'mcp_tool_call_project_uuid_foreign',
            dropped: 'from "projects"',
            kept: 'from "ai_agent"',
        },
        {
            constraint: 'mcp_tool_call_agent_uuid_foreign',
            dropped: 'from "ai_agent"',
            kept: 'from "projects"',
        },
    ])(
        'still records the call when $constraint loses a deletion race',
        async ({ constraint, dropped, kept }) => {
            tracker.on
                .insert('mcp_tool_call')
                .simulateErrorOnce(foreignKeyViolation(constraint) as never);
            tracker.on.insert('mcp_tool_call').response([]);

            await expect(
                model.createToolCall(toolCall()),
            ).resolves.toBeUndefined();

            expect(tracker.history.insert).toHaveLength(2);
            const [first, retry] = tracker.history.insert;
            expect(first.sql).toContain(dropped);
            expect(first.sql).toContain(kept);
            expect(retry.sql).not.toContain(dropped);
            expect(retry.sql).toContain(kept);
            expect(retry.bindings).toContain(userUuid);
            expect(retry.bindings).toContain(
                JSON.stringify({
                    projectUuid: requestedProjectUuid,
                    agentUuid: requestedAgentUuid,
                }),
            );
        },
    );

    test.each([
        'mcp_tool_call_user_uuid_foreign',
        'mcp_tool_call_organization_uuid_foreign',
    ])('does not mask a %s violation', async (constraint) => {
        tracker.on
            .insert('mcp_tool_call')
            .simulateError(foreignKeyViolation(constraint) as never);

        await expect(model.createToolCall(toolCall())).rejects.toMatchObject({
            code: '23503',
            constraint,
        });
        expect(tracker.history.insert).toHaveLength(1);
    });

    test('gives up after one retry when the optional reference keeps failing', async () => {
        tracker.on
            .insert('mcp_tool_call')
            .simulateError(
                foreignKeyViolation(
                    'mcp_tool_call_project_uuid_foreign',
                ) as never,
            );

        await expect(model.createToolCall(toolCall())).rejects.toMatchObject({
            code: '23503',
        });
        expect(tracker.history.insert).toHaveLength(2);
    });
});
