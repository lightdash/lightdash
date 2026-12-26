import {
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_PROJECT,
    type AiAgent,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { getModels, getTestContext } from '../../vitest.setup.integration';
import { AiPromptTableName, AiThreadTableName } from '../database/entities/ai';
import { AiAgentTableName } from '../database/entities/aiAgent';
import { type AiAgentModel } from './AiAgentModel';

/** An agent that moved leaves its threads in the project they ran in. */
describe('AiAgentModel threads of a moved agent', () => {
    let database: Knex;
    let model: AiAgentModel;
    let agent: AiAgent;
    let otherProjectUuid: string;
    let oldThreadUuid: string;
    let newThreadUuid: string;

    const organizationUuid = SEED_ORG_1.organization_uuid;

    const createThread = async (projectUuid: string) => {
        const [thread] = await database(AiThreadTableName)
            .insert({
                organization_uuid: organizationUuid,
                project_uuid: projectUuid,
                created_from: 'web_app',
                agent_uuid: agent.uuid,
            })
            .returning('ai_thread_uuid');
        await database(AiPromptTableName).insert({
            ai_thread_uuid: thread.ai_thread_uuid,
            created_by_user_uuid: SEED_ORG_1_ADMIN.user_uuid,
            prompt: 'question',
        });
        return thread.ai_thread_uuid;
    };

    beforeAll(async () => {
        const context = getTestContext();
        database = context.db;
        model = getModels(context.app).aiAgentModel;

        const [project] = await database('projects')
            .insert({
                name: `moved agent ${Date.now()}`,
                organization_id: database('organizations')
                    .select('organization_id')
                    .where('organization_uuid', organizationUuid),
            } as never)
            .returning('project_uuid');
        otherProjectUuid = project.project_uuid;

        agent = await model.createAgent({
            name: `moved agent ${Date.now()}`,
            description: null,
            projectUuid: SEED_PROJECT.project_uuid,
            organizationUuid,
            tags: null,
            integrations: [],
            instruction: null,
            imageUrl: null,
            groupAccess: [],
            userAccess: [],
            spaceAccess: [],
            enableDataAccess: false,
            enableSelfImprovement: false,
            version: 1,
        });
        oldThreadUuid = await createThread(SEED_PROJECT.project_uuid);
        await database(AiAgentTableName)
            .where('ai_agent_uuid', agent.uuid)
            .update({
                project_uuid: otherProjectUuid,
                updated_at: database.fn.now(),
            });
        newThreadUuid = await createThread(otherProjectUuid);
    });

    afterAll(async () => {
        await database(AiAgentTableName)
            .where('ai_agent_uuid', agent.uuid)
            .delete();
        await database('projects')
            .where('project_uuid', otherProjectUuid)
            .delete();
    });

    it('lists only threads from the project the agent is in', async () => {
        const threads = await model.findThreads({
            organizationUuid,
            agentUuid: agent.uuid,
        });

        expect(threads.map((thread) => thread.uuid)).toEqual([newThreadUuid]);
    });

    it('still finds an old thread by its id', async () => {
        const threads = await model.findThreads({
            organizationUuid,
            agentUuid: agent.uuid,
            threadUuid: oldThreadUuid,
        });

        expect(threads.map((thread) => thread.uuid)).toEqual([oldThreadUuid]);
    });

    it.each([
        ['original', () => SEED_PROJECT.project_uuid, () => oldThreadUuid],
        ['new', () => otherProjectUuid, () => newThreadUuid],
    ])(
        'shows admins the thread under its %s project',
        async (_name, projectUuid, threadUuid) => {
            const { data } = await model.findAdminThreadsPaginated({
                organizationUuid,
                paginateArgs: { page: 1, pageSize: 50 },
                filters: {
                    agentUuids: [agent.uuid],
                    projectUuids: [projectUuid()],
                },
                excludedProjectUuids: [],
            });

            expect(data.threads.map((thread) => thread.uuid)).toEqual([
                threadUuid(),
            ]);
        },
    );
});
