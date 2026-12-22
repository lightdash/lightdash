import { DefaultSupportedDbtVersion, ProjectType } from '@lightdash/common';
import { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../testing/migratedDatabase';
import { AiAgentModel } from './AiAgentModel';
import { McpToolCallModel } from './McpToolCallModel';

/**
 * AI admin reads can leave out projects the caller may not read (managed
 * analytics) while still returning rows that belong to no project.
 */
describe('AI admin reads with excluded projects (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let mcpToolCallModel: McpToolCallModel;
    let aiAgentModel: AiAgentModel;
    let organizationUuid: string;
    let userUuid: string;
    let regularProjectUuid: string;
    let excludedProjectUuid: string;

    const createProject = async (organizationId: number, name: string) => {
        const [project] = await database('projects')
            .insert({
                name,
                organization_id: organizationId,
                project_type: ProjectType.DEFAULT,
                dbt_connection: null,
                dbt_connection_type: null,
                copied_from_project_uuid: null,
                dbt_version: DefaultSupportedDbtVersion,
                organization_warehouse_credentials_uuid: null,
                created_by_user_uuid: null,
            })
            .returning('project_uuid');
        return project.project_uuid as string;
    };

    const createToolCall = (toolName: string, projectUuid: string | null) =>
        mcpToolCallModel.createToolCall({
            organization_uuid: organizationUuid,
            user_uuid: userUuid,
            project_uuid: projectUuid,
            agent_uuid: null,
            tool_name: toolName,
            tool_args: {},
            status: 'success',
            error_message: null,
            duration_ms: 1,
            result_metadata: null,
            client_name: null,
            client_version: null,
            user_agent: null,
            auth_type: 'oauth',
            protocol_version: null,
        } as Parameters<McpToolCallModel['createToolCall']>[0]);

    const createAgentWithThreadAndEval = async (
        projectUuid: string,
        name: string,
    ) => {
        const [agent] = await database('ai_agent')
            .insert({
                organization_uuid: organizationUuid,
                project_uuid: projectUuid,
                name,
                slug: `${name}-${randomUUID()}`,
            } as never)
            .returning('ai_agent_uuid');
        const [thread] = await database('ai_thread')
            .insert({
                organization_uuid: organizationUuid,
                project_uuid: projectUuid,
                created_from: 'web_app',
                agent_uuid: agent.ai_agent_uuid,
            })
            .returning('ai_thread_uuid');
        await database('ai_prompt').insert({
            ai_thread_uuid: thread.ai_thread_uuid,
            created_by_user_uuid: userUuid,
            prompt: 'question',
        });
        await database('ai_eval').insert({
            agent_uuid: agent.ai_agent_uuid,
            title: name,
            description: null,
            created_by_user_uuid: userUuid,
        });
    };

    beforeAll(async () => {
        migrated = await createMigratedDatabase(undefined, { min: 0, max: 4 });
        database = migrated.database;
        mcpToolCallModel = new McpToolCallModel({ database });
        aiAgentModel = new AiAgentModel({ database } as ConstructorParameters<
            typeof AiAgentModel
        >[0]);

        const [organization] = await database('organizations')
            .insert({ organization_name: `ai admin ${randomUUID()}` })
            .returning(['organization_id', 'organization_uuid']);
        organizationUuid = organization.organization_uuid;
        const [user] = await database('users')
            .insert({
                first_name: 'Test',
                last_name: 'User',
                is_active: true,
                is_marketing_opted_in: false,
                is_setup_complete: true,
                is_tracking_anonymized: false,
            })
            .returning('user_uuid');
        userUuid = user.user_uuid;
        regularProjectUuid = await createProject(
            organization.organization_id,
            'Regular',
        );
        excludedProjectUuid = await createProject(
            organization.organization_id,
            'Excluded',
        );

        await createToolCall('regular_call', regularProjectUuid);
        await createToolCall('excluded_call', excludedProjectUuid);
        await createToolCall('projectless_call', null);
        await createAgentWithThreadAndEval(regularProjectUuid, 'regular');
        await createAgentWithThreadAndEval(excludedProjectUuid, 'excluded');
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    describe('MCP activity', () => {
        const listToolNames = async (
            excludedProjectUuids: string[],
            groupBySession: boolean,
        ) => {
            const { data } = await mcpToolCallModel.findActivityPaginated({
                organizationUuid,
                excludedProjectUuids,
                groupBySession,
            });
            return data.map((call) => call.toolName).sort();
        };

        test.each([{ groupBySession: false }, { groupBySession: true }])(
            'keeps calls with no project when a project is excluded (groupBySession: $groupBySession)',
            async ({ groupBySession }) => {
                await expect(
                    listToolNames([excludedProjectUuid], groupBySession),
                ).resolves.toEqual(['projectless_call', 'regular_call']);
            },
        );

        test('returns every call when nothing is excluded', async () => {
            await expect(listToolNames([], false)).resolves.toEqual([
                'excluded_call',
                'projectless_call',
                'regular_call',
            ]);
        });

        test('counts calls with no project in the stats', async () => {
            const stats = await mcpToolCallModel.getActivityStats({
                organizationUuid,
                excludedProjectUuids: [excludedProjectUuid],
            });

            expect(stats.totalCalls).toBe(2);
            expect(stats.topTools.map((tool) => tool.toolName).sort()).toEqual([
                'projectless_call',
                'regular_call',
            ]);
        });
    });

    test('leaves out threads of an excluded project', async () => {
        const { data } = await aiAgentModel.findAdminThreadsPaginated({
            organizationUuid,
            excludedProjectUuids: [excludedProjectUuid],
        });

        expect(data.threads.map((thread) => thread.project.uuid)).toEqual([
            regularProjectUuid,
        ]);
    });

    test('leaves out evals of an excluded project', async () => {
        const { data } = await aiAgentModel.findAdminEvalsPaginated({
            organizationUuid,
            excludedProjectUuids: [excludedProjectUuid],
        });

        expect(data.evals.map((evaluation) => evaluation.title)).toEqual([
            'regular',
        ]);
    });
});
