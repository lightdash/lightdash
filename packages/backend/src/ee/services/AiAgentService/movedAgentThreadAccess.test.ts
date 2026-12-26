import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    LightdashMode,
    ParameterError,
    type AiAgent,
    type SessionUser,
    type SlackPrompt,
} from '@lightdash/common';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: class MockAiAgentMcpRuntimeClient {},
}));

const ORIGINAL_PROJECT = 'original-project';
const NEW_PROJECT = 'new-project';
const AGENT_UUID = 'agent-uuid';
const THREAD_UUID = '11111111-1111-4111-8111-111111111111';
const OWNER_UUID = 'thread-owner';

const agentIn = (projectUuid: string) =>
    ({
        uuid: AGENT_UUID,
        name: 'Agent',
        kind: 'user',
        projectUuid,
        organizationUuid: defaultSessionUser.organizationUuid!,
        adminOnly: false,
        groupAccess: [],
        userAccess: [],
        tags: null,
    }) as unknown as AiAgent;

const buildService = (agent: AiAgent, rules: object[], models: object = {}) => {
    const ability = new Ability(rules as never);
    const service = new AiAgentService({
        projectModel: {
            getSummaries: vi.fn().mockResolvedValue([]),
            getSummary: vi.fn().mockResolvedValue({ type: 'DEFAULT' }),
        },
        projectService: {
            canAccessAnalyticsProject: vi.fn().mockResolvedValue(true),
        },
        aiAgentModel: {
            getAgent: vi.fn().mockResolvedValue(agent),
            getThread: vi.fn().mockResolvedValue({
                uuid: THREAD_UUID,
                agentUuid: AGENT_UUID,
                createdFrom: 'web_app',
                user: { uuid: OWNER_UUID, name: 'Owner' },
            }),
            findThread: vi.fn().mockResolvedValue({
                aiThreadUuid: THREAD_UUID,
                agentUuid: AGENT_UUID,
                projectUuid: ORIGINAL_PROJECT,
            }),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
            deleteThread: vi.fn().mockResolvedValue({}),
            ...models,
        },
        analytics: { track: vi.fn() },
        featureFlagService: {
            get: vi.fn().mockResolvedValue({ enabled: false }),
        },
        lightdashConfig: { mode: LightdashMode.DEFAULT },
        groupsModel: { findUserInGroups: vi.fn().mockResolvedValue([]) },
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);
    Object.assign(service, {
        getIsCopilotEnabled: vi.fn().mockResolvedValue(true),
        createAuditedAbility: () => ability,
        getThreadForAuthorized: vi
            .fn()
            .mockResolvedValue({ uuid: THREAD_UUID }),
    });
    return service;
};

const manages = (projectUuid: string) => [
    {
        action: ['view', 'manage'],
        subject: 'AiAgent',
        conditions: { projectUuid },
    },
];
const views = (projectUuid: string) => [
    { action: 'view', subject: 'AiAgent', conditions: { projectUuid } },
];
const managesThreads = (projectUuid: string) => [
    {
        action: 'manage',
        subject: 'AiAgentThread',
        conditions: { projectUuid },
    },
];
const manager = defaultSessionUser;
const owner: SessionUser = { ...defaultSessionUser, userUuid: OWNER_UUID };

describe('threads of an agent that moved to another project', () => {
    const read = (agent: AiAgent, rules: object[], user: SessionUser) =>
        buildService(agent, rules).getAgentThread(
            user,
            AGENT_UUID,
            THREAD_UUID,
        );

    it('refuses a manager of the new project only', async () => {
        await expect(
            read(agentIn(NEW_PROJECT), manages(NEW_PROJECT), manager),
        ).rejects.toThrow(ForbiddenError);
    });

    it('refuses the owner once they lost the original project', async () => {
        await expect(
            read(agentIn(NEW_PROJECT), views(NEW_PROJECT), owner),
        ).rejects.toThrow(ForbiddenError);
    });

    it('keeps managers of the original project', async () => {
        await expect(
            read(agentIn(NEW_PROJECT), manages(ORIGINAL_PROJECT), manager),
        ).resolves.toEqual({ uuid: THREAD_UUID });
    });

    it('does not change agents that never moved', async () => {
        await expect(
            read(agentIn(ORIGINAL_PROJECT), manages(ORIGINAL_PROJECT), manager),
        ).resolves.toEqual({ uuid: THREAD_UUID });
    });

    it('refuses an embed token whose agent moved to its project', async () => {
        await expect(
            read(
                agentIn(NEW_PROJECT),
                [...views(ORIGINAL_PROJECT), ...views(NEW_PROJECT)],
                { ...owner, embedActorAccess: 'write' },
            ),
        ).rejects.toThrow(ForbiddenError);
    });

    it.each([
        ['user', { userAccess: [OWNER_UUID] }],
        ['group', { groupAccess: ['group-uuid'] }],
    ])(
        "refuses an owner whose only access is the agent's %s list",
        async (_list, access) => {
            const groupsModel = {
                findUserInGroups: vi.fn().mockResolvedValue(['group-uuid']),
            };
            const agent = { ...agentIn(NEW_PROJECT), ...access };
            const readAs = (rules: object[]) => {
                const service = buildService(agent, rules);
                Object.assign(service, { groupsModel });
                return service.getAgentThread(owner, AGENT_UUID, THREAD_UUID);
            };

            await expect(readAs(views(NEW_PROJECT))).rejects.toThrow(
                ForbiddenError,
            );
            await expect(readAs(views(ORIGINAL_PROJECT))).resolves.toEqual({
                uuid: THREAD_UUID,
            });
        },
    );

    describe.each([
        ['a person', null],
        [
            'a channel service account',
            {
                agentUuid: AGENT_UUID,
                serviceAccountUserUuid: OWNER_UUID,
                isExpired: false,
            },
        ],
    ])('a Slack reply as %s', (_name, serviceAccount) => {
        const both = [...views(ORIGINAL_PROJECT), ...views(NEW_PROJECT)];
        const build = (rules: object[]) => {
            const agent = agentIn(NEW_PROJECT);
            const createSlackPrompt = vi.fn().mockResolvedValue('prompt-uuid');
            const service = buildService(agent, rules, {
                findSlackChannelServiceAccount: vi
                    .fn()
                    .mockResolvedValue(serviceAccount),
                existsSlackPromptByChannelIdAndPromptTs: vi
                    .fn()
                    .mockResolvedValue(false),
                findThreadUuidBySlackChannelIdAndThreadTs: vi
                    .fn()
                    .mockResolvedValue(THREAD_UUID),
                findThreadModelConfig: vi.fn().mockResolvedValue(null),
                createSlackPrompt,
            });
            Object.assign(service, {
                userModel: {
                    findSessionUserAndOrgByUuid: vi
                        .fn()
                        .mockResolvedValue(owner),
                },
                resolvePromptModelConfig: vi.fn().mockResolvedValue(null),
            });
            vi.spyOn(service, 'getAgent').mockResolvedValue(agent);
            return { service, agent, createSlackPrompt };
        };
        const save = (service: AiAgentService) =>
            service.createSlackPrompt({
                userUuid: OWNER_UUID,
                organizationUuid: owner.organizationUuid!,
                projectUuid: NEW_PROJECT,
                slackUserId: 'U1',
                slackChannelId: 'C1',
                slackThreadTs: '1',
                prompt: 'And last month?',
                promptSlackTs: '2',
                agentUuid: AGENT_UUID,
            });
        const answer = (service: AiAgentService) =>
            service['getAgentForSlackPrompt'](
                owner,
                {
                    projectUuid: ORIGINAL_PROJECT,
                    createdByUserUuid: OWNER_UUID,
                } as SlackPrompt,
                AGENT_UUID,
                undefined,
            );

        it('is not saved or answered without the original project', async () => {
            const { service, createSlackPrompt } = build(views(NEW_PROJECT));

            await expect(save(service)).rejects.toThrow(ForbiddenError);
            expect(createSlackPrompt).not.toHaveBeenCalled();
            await expect(answer(service)).rejects.toThrow(ForbiddenError);
        });

        it('still works with access to both projects', async () => {
            const { service, agent, createSlackPrompt } = build(both);

            await save(service);
            expect(createSlackPrompt).toHaveBeenCalledOnce();
            await expect(answer(service)).resolves.toEqual(agent);
        });
    });

    it('reports disabled deletion before looking for the thread', async () => {
        const service = buildService(
            agentIn(ORIGINAL_PROJECT),
            managesThreads(ORIGINAL_PROJECT),
            { findThread: vi.fn().mockResolvedValue(undefined) },
        );
        Object.assign(service, {
            featureFlagService: {
                get: vi.fn().mockResolvedValue({ enabled: true }),
            },
        });

        await expect(
            service.deleteAgentThread(manager, AGENT_UUID, THREAD_UUID),
        ).rejects.toThrow('Thread deletion is disabled');
    });

    const rename = (rules: object[]) =>
        buildService(agentIn(NEW_PROJECT), rules).updateAgentThreadTitle(
            manager,
            { agentUuid: AGENT_UUID, threadUuid: THREAD_UUID, title: 'New' },
        );
    const remove = (rules: object[]) =>
        buildService(agentIn(NEW_PROJECT), rules).deleteAgentThread(
            manager,
            AGENT_UUID,
            THREAD_UUID,
        );

    it.each([
        ['rename', rename],
        ['delete', remove],
    ])('lets only original project admins %s', async (_action, act) => {
        await expect(act(managesThreads(NEW_PROJECT))).rejects.toThrow(
            ForbiddenError,
        );
        await expect(
            act(managesThreads(ORIGINAL_PROJECT)),
        ).resolves.toBeUndefined();
    });

    it('asks for a new thread instead of continuing the old one', async () => {
        await expect(
            buildService(
                agentIn(NEW_PROJECT),
                manages(ORIGINAL_PROJECT),
            ).createAgentThreadMessage(manager, AGENT_UUID, THREAD_UUID, {
                prompt: 'And last month?',
            }),
        ).rejects.toThrow(ParameterError);
    });
});

describe('updating an agent', () => {
    const update = (projectUuid: string) => {
        const updateAgent = vi
            .fn()
            .mockResolvedValue(agentIn(ORIGINAL_PROJECT));
        const service = buildService(
            agentIn(ORIGINAL_PROJECT),
            [...manages(ORIGINAL_PROJECT), ...manages(NEW_PROJECT)],
            { updateAgent },
        );
        return {
            updateAgent,
            result: service.updateAgent(manager, AGENT_UUID, {
                uuid: AGENT_UUID,
                projectUuid,
                description: 'Edited',
            }),
        };
    };

    it('refuses to move it, even for a manager of both projects', async () => {
        const { result, updateAgent } = update(NEW_PROJECT);

        await expect(result).rejects.toThrow(ParameterError);
        expect(updateAgent).not.toHaveBeenCalled();
    });

    it('still edits it under its own project', async () => {
        const { result, updateAgent } = update(ORIGINAL_PROJECT);

        await result;
        expect(updateAgent).toHaveBeenCalledOnce();
    });
});
