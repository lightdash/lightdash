import {
    AiAgentNotFoundError,
    ForbiddenError,
    LightdashMode,
    type AiAgent,
    type SessionUser,
} from '@lightdash/common';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import type { AiAgentModel } from '../../models/AiAgentModel';
import { AiAgentService } from './AiAgentService';
import { DEMO_VISITOR_KEY_METADATA_KEY } from './threadMetadata';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: class MockAiAgentMcpRuntimeClient {},
}));

const PROJECT_UUID = 'project-uuid';
const AGENT_UUID = 'agent-uuid';
const THREAD_UUID = '11111111-1111-4111-8111-111111111111';
const VISITOR_A_KEY = 'a'.repeat(64);
const VISITOR_B_KEY = 'b'.repeat(64);

const agent = {
    uuid: AGENT_UUID,
    name: 'Agent',
    kind: 'user',
    projectUuid: PROJECT_UUID,
    organizationUuid: defaultSessionUser.organizationUuid!,
    adminOnly: false,
    groupAccess: [],
    userAccess: [],
    tags: null,
} as unknown as AiAgent;

// Every demo visitor is the same user: only the visitor key tells them apart.
const visitor = (demoVisitorKey?: string): SessionUser => ({
    ...defaultSessionUser,
    demoVisitorKey,
});

const thread = {
    uuid: THREAD_UUID,
    agentUuid: AGENT_UUID,
    createdFrom: 'web_app',
    user: { uuid: defaultSessionUser.userUuid, name: 'Demo user' },
};

const stop = new Error('stop after the thread row is written');

const buildService = (mode: LightdashMode) => {
    const aiAgentModel = {
        findThreads: vi.fn<AiAgentModel['findThreads']>().mockResolvedValue([]),
        findThreadsPaginated: vi
            .fn<AiAgentModel['findThreadsPaginated']>()
            .mockResolvedValue({ data: [], pagination: undefined }),
        findThreadLiveStateSignals: vi
            .fn<AiAgentModel['findThreadLiveStateSignals']>()
            .mockResolvedValue([]),
        findThreadDemoVisitorKey: vi
            .fn<AiAgentModel['findThreadDemoVisitorKey']>()
            .mockResolvedValue(VISITOR_A_KEY),
        findThreadOwnership: vi.fn().mockResolvedValue({
            threadUuid: THREAD_UUID,
            projectUuid: PROJECT_UUID,
            agentUuid: AGENT_UUID,
            ownerUserUuid: defaultSessionUser.userUuid,
            createdFrom: 'web_app',
            ownerIsServiceAccount: false,
        }),
        findThreadMessages: vi.fn().mockResolvedValue([]),
        getAgent: vi.fn().mockResolvedValue(agent),
        getThread: vi.fn().mockResolvedValue(thread),
        findThread: vi.fn().mockResolvedValue({ projectUuid: PROJECT_UUID }),
        createWebAppThread: vi.fn().mockRejectedValue(stop),
    };
    const service = new AiAgentService({
        projectModel: { getSummaries: vi.fn().mockResolvedValue([]) },
        projectService: {
            canAccessAnalyticsProject: vi.fn().mockResolvedValue(true),
        },
        aiAgentModel,
        lightdashConfig: { mode },
        groupsModel: { findUserInGroups: vi.fn().mockResolvedValue([]) },
        slackClient: { getUserInfo: vi.fn() },
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);
    const authorized = { marker: 'authorized thread' };
    Object.assign(service, {
        getIsCopilotEnabled: vi.fn().mockResolvedValue(true),
        // A viewer: may use agents, may not manage them.
        createAuditedAbility: vi.fn().mockReturnValue({
            can: (action: string) => action === 'view',
            cannot: (action: string) => action !== 'view',
        }),
        getLiveStatusesForVisibleThreads: vi.fn().mockResolvedValue([]),
        withVisibleThreadContext: vi.fn((_user, _scope, threads) => threads),
        validatePromptContextAccess: vi.fn().mockResolvedValue(undefined),
        getThreadForAuthorized: vi.fn().mockResolvedValue(authorized),
    });
    vi.spyOn(service, 'listAgents').mockResolvedValue([agent] as never);
    return { service, aiAgentModel, authorized };
};

describe('AI agent threads in demo mode', () => {
    describe('thread lists', () => {
        it('lists only the agent threads tagged with the caller visitor key', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);

            await service.listAgentThreads(visitor(VISITOR_A_KEY), AGENT_UUID);

            expect(aiAgentModel.findThreads).toHaveBeenCalledWith(
                expect.objectContaining({
                    agentUuid: AGENT_UUID,
                    userUuid: defaultSessionUser.userUuid,
                    demoVisitorKey: VISITOR_A_KEY,
                }),
            );
        });

        it('keeps the visitor filter when an agent manager asks for all users', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);
            Object.assign(service, {
                createAuditedAbility: vi
                    .fn()
                    .mockReturnValue({ can: () => true, cannot: () => false }),
            });

            await service.listAgentThreads(
                visitor(VISITOR_A_KEY),
                AGENT_UUID,
                true,
            );

            expect(aiAgentModel.findThreads).toHaveBeenCalledWith(
                expect.objectContaining({ demoVisitorKey: VISITOR_A_KEY }),
            );
        });

        it('lists only the project threads tagged with the caller visitor key', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);

            await service.listProjectThreads(
                visitor(VISITOR_A_KEY),
                PROJECT_UUID,
                {},
            );

            expect(aiAgentModel.findThreadsPaginated).toHaveBeenCalledWith(
                expect.objectContaining({
                    projectUuid: PROJECT_UUID,
                    demoVisitorKey: VISITOR_A_KEY,
                }),
            );
        });

        it('looks up live statuses only for threads with the caller visitor key', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);

            await service.getAgentThreadLiveStatuses(
                visitor(VISITOR_A_KEY),
                PROJECT_UUID,
                [THREAD_UUID],
            );

            expect(
                aiAgentModel.findThreadLiveStateSignals,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    threadUuids: [THREAD_UUID],
                    demoVisitorKey: VISITOR_A_KEY,
                }),
            );
        });

        it('feeds suggestions only the caller visitor recent conversations', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);
            const fetchRecent = (
                service as unknown as {
                    fetchSuggestionsRecentConversations: (args: {
                        user: SessionUser;
                        organizationUuid: string;
                        agentUuid: string;
                    }) => Promise<unknown[]>;
                }
            ).fetchSuggestionsRecentConversations.bind(service);

            await fetchRecent({
                user: visitor(VISITOR_A_KEY),
                organizationUuid: agent.organizationUuid,
                agentUuid: AGENT_UUID,
            });
            expect(aiAgentModel.findThreads).toHaveBeenCalledWith(
                expect.objectContaining({ demoVisitorKey: VISITOR_A_KEY }),
            );

            aiAgentModel.findThreads.mockClear();
            await expect(
                fetchRecent({
                    user: visitor(undefined),
                    organizationUuid: agent.organizationUuid,
                    agentUuid: AGENT_UUID,
                }),
            ).resolves.toEqual([]);
            expect(aiAgentModel.findThreads).not.toHaveBeenCalled();
        });

        it('returns nothing, without querying, when the caller has no session', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);
            const noSession = visitor(undefined);

            await expect(
                service.listAgentThreads(noSession, AGENT_UUID),
            ).resolves.toEqual([]);
            await expect(
                service.listProjectThreads(noSession, PROJECT_UUID, {
                    paginateArgs: { page: 1, pageSize: 10 },
                }),
            ).resolves.toEqual({
                data: [],
                pagination: {
                    page: 1,
                    pageSize: 10,
                    totalPageCount: 0,
                    totalResults: 0,
                },
            });
            await expect(
                service.getAgentThreadLiveStatuses(noSession, PROJECT_UUID, [
                    THREAD_UUID,
                ]),
            ).resolves.toEqual([]);

            expect(aiAgentModel.findThreads).not.toHaveBeenCalled();
            expect(aiAgentModel.findThreadsPaginated).not.toHaveBeenCalled();
            expect(
                aiAgentModel.findThreadLiveStateSignals,
            ).not.toHaveBeenCalled();
        });
    });

    describe('opening a thread by id', () => {
        it('opens a thread tagged with the caller visitor key', async () => {
            const { service, aiAgentModel, authorized } = buildService(
                LightdashMode.DEMO,
            );

            await expect(
                service.getAgentThread(
                    visitor(VISITOR_A_KEY),
                    AGENT_UUID,
                    THREAD_UUID,
                ),
            ).resolves.toBe(authorized);
            expect(aiAgentModel.findThreadDemoVisitorKey).toHaveBeenCalledWith(
                THREAD_UUID,
            );
        });

        it.each([
            ['another visitor key', VISITOR_B_KEY, VISITOR_A_KEY],
            ['no session', undefined, VISITOR_A_KEY],
            ['a thread from before visitor keys', VISITOR_A_KEY, null],
            ['no session and an untagged thread', undefined, null],
        ])(
            'answers exactly as for a thread that does not exist: %s',
            async (_case, callerKey, threadKey) => {
                const { service, aiAgentModel } = buildService(
                    LightdashMode.DEMO,
                );
                aiAgentModel.findThreadDemoVisitorKey.mockResolvedValue(
                    threadKey,
                );
                const getThreadForAuthorized = vi.spyOn(
                    service,
                    'getThreadForAuthorized',
                );

                const refusal = await service
                    .getAgentThread(visitor(callerKey), AGENT_UUID, THREAD_UUID)
                    .catch((error: unknown) => error);

                // The model's own answer for a missing thread.
                expect(refusal).toBeInstanceOf(AiAgentNotFoundError);
                expect(refusal).toHaveProperty(
                    'message',
                    `AI agent thread not found for uuid: ${AGENT_UUID}/${THREAD_UUID}`,
                );
                expect(refusal).not.toBeInstanceOf(ForbiddenError);
                expect(getThreadForAuthorized).not.toHaveBeenCalled();
            },
        );

        it('refuses another visitor thread attached as context', async () => {
            const { service } = buildService(LightdashMode.DEMO);

            await expect(
                service.validateThreadContextAccess(
                    visitor(VISITOR_B_KEY),
                    { threadUuid: THREAD_UUID },
                    agent,
                ),
            ).rejects.toBeInstanceOf(AiAgentNotFoundError);
            await expect(
                service.validateThreadContextAccess(
                    visitor(VISITOR_A_KEY),
                    { threadUuid: THREAD_UUID },
                    agent,
                ),
            ).resolves.toBeUndefined();
        });

        it.each([
            ['a different AI credential', 'other-credential', false],
            ['the same AI credential', 'credential', true],
            ['no stored credential', null, false],
        ])(
            'attaching a thread to an agent in another project on %s',
            async (_case, readerCredential, allowed) => {
                const { service } = buildService(LightdashMode.DEMO);
                const reader = { ...agent, projectUuid: 'other-project' };
                Object.assign(service, {
                    orgAiCopilotConfigResolver: {
                        getCopilotConfigWithCredential: async (scope: {
                            projectUuid: string;
                        }) => ({
                            credentialUuid:
                                scope.projectUuid === reader.projectUuid
                                    ? readerCredential
                                    : 'credential',
                        }),
                    },
                });

                const attach = service.validateThreadContextAccess(
                    visitor(VISITOR_A_KEY),
                    { threadUuid: THREAD_UUID },
                    reader,
                );
                await (allowed
                    ? expect(attach).resolves.toBeUndefined()
                    : expect(attach).rejects.toBeInstanceOf(ForbiddenError));
            },
        );

        it('judges a thread by the project it ran in after its agent moved', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);
            const moved = { ...agent, projectUuid: 'other-project' };
            aiAgentModel.getAgent.mockResolvedValue(moved);
            Object.assign(service, {
                orgAiCopilotConfigResolver: {
                    getCopilotConfigWithCredential: async (scope: {
                        projectUuid: string;
                    }) => ({ credentialUuid: scope.projectUuid }),
                },
            });

            await expect(
                service.validateThreadContextAccess(
                    visitor(VISITOR_A_KEY),
                    { threadUuid: THREAD_UUID },
                    moved,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
        });

        it('refuses suggestions for another visitor thread before reading its messages', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);
            Object.assign(service, {
                getAgent: vi.fn().mockResolvedValue(agent),
                analytics: { track: vi.fn() },
            });

            await expect(
                service.getAgentSuggestions(visitor(VISITOR_B_KEY), {
                    projectUuid: PROJECT_UUID,
                    agentUuid: AGENT_UUID,
                    threadUuid: THREAD_UUID,
                    client: {} as never,
                }),
            ).rejects.toBeInstanceOf(AiAgentNotFoundError);
            expect(aiAgentModel.findThreadMessages).not.toHaveBeenCalled();
        });
    });

    describe('starting a thread', () => {
        const createThread = (
            service: AiAgentService,
            user: SessionUser,
            metadata?: Record<string, string>,
        ) =>
            service.createThreadForAgent(
                user,
                agent,
                { prompt: 'How many orders?', metadata },
                'web_app',
            );

        it('tags the thread with the server visitor key, not the one the client sent', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);

            await expect(
                createThread(service, visitor(VISITOR_A_KEY), {
                    team: 'growth',
                    [DEMO_VISITOR_KEY_METADATA_KEY]: VISITOR_B_KEY,
                }),
            ).rejects.toBe(stop);

            expect(aiAgentModel.createWebAppThread).toHaveBeenCalledWith(
                expect.objectContaining({
                    metadata: {
                        team: 'growth',
                        [DEMO_VISITOR_KEY_METADATA_KEY]: VISITOR_A_KEY,
                    },
                }),
            );
        });

        it('cannot start a thread without a session', async () => {
            const { service, aiAgentModel } = buildService(LightdashMode.DEMO);

            await expect(
                createThread(service, visitor(undefined)),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(aiAgentModel.createWebAppThread).not.toHaveBeenCalled();
        });
    });
});

describe('AI agent threads outside demo mode', () => {
    // A key on the user must change nothing when the instance is not a demo.
    const user = visitor(VISITOR_B_KEY);

    it('lists threads without a visitor filter', async () => {
        const { service, aiAgentModel } = buildService(LightdashMode.DEFAULT);

        await service.listAgentThreads(user, AGENT_UUID);
        await service.listProjectThreads(user, PROJECT_UUID, {});
        await service.getAgentThreadLiveStatuses(user, PROJECT_UUID, [
            THREAD_UUID,
        ]);

        expect(aiAgentModel.findThreads).toHaveBeenCalledWith({
            organizationUuid: user.organizationUuid,
            agentUuid: AGENT_UUID,
            userUuid: user.userUuid,
            createdFrom: expect.any(Array),
        });
        expect(aiAgentModel.findThreadsPaginated).toHaveBeenCalledWith({
            organizationUuid: user.organizationUuid,
            projectUuid: PROJECT_UUID,
            userUuid: user.userUuid,
            agentUuids: [AGENT_UUID],
            createdFrom: expect.any(Array),
            search: undefined,
            paginateArgs: undefined,
        });
        expect(aiAgentModel.findThreadLiveStateSignals).toHaveBeenCalledWith({
            organizationUuid: user.organizationUuid,
            threadUuids: [THREAD_UUID],
            projectUuid: PROJECT_UUID,
            userUuid: user.userUuid,
            agentUuids: [AGENT_UUID],
        });
    });

    it('opens a thread without looking at visitor keys', async () => {
        const { service, aiAgentModel, authorized } = buildService(
            LightdashMode.DEFAULT,
        );
        aiAgentModel.findThreadDemoVisitorKey.mockResolvedValue(VISITOR_A_KEY);

        await expect(
            service.getAgentThread(user, AGENT_UUID, THREAD_UUID),
        ).resolves.toBe(authorized);
        expect(aiAgentModel.findThreadDemoVisitorKey).not.toHaveBeenCalled();
    });

    it("still refuses another user's thread as forbidden", async () => {
        const { service, aiAgentModel } = buildService(LightdashMode.DEFAULT);
        aiAgentModel.getThread.mockResolvedValue({
            ...thread,
            user: { uuid: 'someone-else', name: 'Someone else' },
        });

        await expect(
            service.getAgentThread(user, AGENT_UUID, THREAD_UUID),
        ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('saves caller metadata as before, minus any visitor key the client sent', async () => {
        const { service, aiAgentModel } = buildService(LightdashMode.DEFAULT);

        await expect(
            service.createThreadForAgent(
                user,
                agent,
                {
                    prompt: 'How many orders?',
                    metadata: {
                        team: 'growth',
                        [DEMO_VISITOR_KEY_METADATA_KEY]: VISITOR_A_KEY,
                    },
                },
                'web_app',
            ),
        ).rejects.toBe(stop);
        expect(aiAgentModel.createWebAppThread).toHaveBeenCalledWith(
            expect.objectContaining({ metadata: { team: 'growth' } }),
        );

        await expect(
            service.createThreadForAgent(
                user,
                agent,
                { prompt: 'How many orders?' },
                'web_app',
            ),
        ).rejects.toBe(stop);
        expect(aiAgentModel.createWebAppThread).toHaveBeenLastCalledWith(
            expect.objectContaining({ metadata: null }),
        );
    });
});
