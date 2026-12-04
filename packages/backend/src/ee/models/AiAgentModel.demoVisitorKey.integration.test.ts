import { SEED_ORG_1, SEED_ORG_1_VIEWER, SEED_PROJECT } from '@lightdash/common';
import { type Knex } from 'knex';
import { getModels, getTestContext } from '../../vitest.setup.integration';
import { AiAgentTableName } from '../database/entities/aiAgent';
import { type AiAgentModel } from './AiAgentModel';

const DEMO_VISITOR_KEY_METADATA_KEY = 'lightdashDemoVisitorKey';
const VISITOR_A_KEY = 'a'.repeat(64);
const VISITOR_B_KEY = 'b'.repeat(64);

/**
 * In demo mode every visitor is the same user, so thread lists are narrowed
 * to the threads whose metadata holds the caller's visitor key.
 */
describe('AiAgentModel demo visitor key', () => {
    let database: Knex;
    let model: AiAgentModel;
    let agentUuid: string;
    let visitorAThreadUuid: string;
    let visitorBThreadUuid: string;
    let untaggedThreadUuid: string;

    const organizationUuid = SEED_ORG_1.organization_uuid;
    const projectUuid = SEED_PROJECT.project_uuid;
    const userUuid = SEED_ORG_1_VIEWER.user_uuid;

    const createThread = async (demoVisitorKey: string | null) => {
        const { threadUuid } = await model.createWebAppThreadWithPrompt({
            thread: {
                organizationUuid,
                projectUuid,
                userUuid,
                createdFrom: 'web_app',
                agentUuid,
                metadata: demoVisitorKey
                    ? {
                          team: 'growth',
                          [DEMO_VISITOR_KEY_METADATA_KEY]: demoVisitorKey,
                      }
                    : null,
            },
            prompt: {
                createdByUserUuid: userUuid,
                prompt: 'How many orders?',
                modelConfig: null,
            },
        });
        return threadUuid;
    };

    beforeAll(async () => {
        const context = getTestContext();
        database = context.db;
        model = getModels(context.app).aiAgentModel;

        const agent = await model.createAgent({
            name: `demo visitor key ${Date.now()}`,
            description: null,
            projectUuid,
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
        agentUuid = agent.uuid;

        visitorAThreadUuid = await createThread(VISITOR_A_KEY);
        visitorBThreadUuid = await createThread(VISITOR_B_KEY);
        untaggedThreadUuid = await createThread(null);
    });

    afterAll(async () => {
        await database(AiAgentTableName)
            .where('ai_agent_uuid', agentUuid)
            .delete();
    });

    it('reads the visitor key of a thread', async () => {
        await expect(
            model.findThreadDemoVisitorKey(visitorAThreadUuid),
        ).resolves.toBe(VISITOR_A_KEY);
        await expect(
            model.findThreadDemoVisitorKey(untaggedThreadUuid),
        ).resolves.toBeNull();
        await expect(
            model.findThreadDemoVisitorKey(
                '00000000-0000-4000-8000-000000000000',
            ),
        ).resolves.toBeNull();
    });

    it('lists agent threads for one visitor key only', async () => {
        const everyone = await model.findThreads({
            organizationUuid,
            agentUuid,
            userUuid,
        });
        expect(everyone.map((thread) => thread.uuid).sort()).toEqual(
            [visitorAThreadUuid, visitorBThreadUuid, untaggedThreadUuid].sort(),
        );

        const visitorA = await model.findThreads({
            organizationUuid,
            agentUuid,
            userUuid,
            demoVisitorKey: VISITOR_A_KEY,
        });
        expect(visitorA.map((thread) => thread.uuid)).toEqual([
            visitorAThreadUuid,
        ]);
    });

    it('lists project threads for one visitor key only', async () => {
        const { data } = await model.findThreadsPaginated({
            organizationUuid,
            projectUuid,
            userUuid,
            agentUuids: [agentUuid],
            demoVisitorKey: VISITOR_B_KEY,
            paginateArgs: { page: 1, pageSize: 50 },
        });
        expect(data.map((thread) => thread.uuid)).toEqual([visitorBThreadUuid]);
    });

    it('returns live state for one visitor key only', async () => {
        const threadUuids = [
            visitorAThreadUuid,
            visitorBThreadUuid,
            untaggedThreadUuid,
        ];
        const scope = {
            organizationUuid,
            threadUuids,
            projectUuid,
            userUuid,
            agentUuids: [agentUuid],
        };

        const everyone = await model.findThreadLiveStateSignals(scope);
        expect(everyone.map((signals) => signals.threadUuid).sort()).toEqual(
            [...threadUuids].sort(),
        );

        const visitorA = await model.findThreadLiveStateSignals({
            ...scope,
            demoVisitorKey: VISITOR_A_KEY,
        });
        expect(visitorA.map((signals) => signals.threadUuid)).toEqual([
            visitorAThreadUuid,
        ]);
    });

    it('matches nothing for a key no thread holds', async () => {
        await expect(
            model.findThreads({
                organizationUuid,
                agentUuid,
                userUuid,
                demoVisitorKey: 'c'.repeat(64),
            }),
        ).resolves.toEqual([]);
    });
});
