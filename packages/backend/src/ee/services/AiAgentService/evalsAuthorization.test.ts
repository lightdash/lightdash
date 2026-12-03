import {
    defineUserAbility,
    ForbiddenError,
    NotFoundError,
    OrganizationMemberRole,
    ProjectMemberRole,
    type ProjectMemberProfile,
    type SessionUser,
} from '@lightdash/common';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: vi
        .fn()
        // eslint-disable-next-line prefer-arrow-callback
        .mockImplementation(function MockAiAgentMcpRuntimeClient() {
            return {};
        }),
}));

const ORGANIZATION_UUID = 'org-uuid';
const PROJECT_UUID = 'project-uuid';
const OTHER_PROJECT_UUID = 'other-project-uuid';
const AGENT_UUID = 'agent-uuid';
const EVAL_UUID = 'eval-uuid';
const RUN_UUID = 'run-uuid';
const THREAD_UUID = 'thread-uuid';
const PROMPT_UUID = 'prompt-uuid';
const FOREIGN_THREAD_UUID = 'foreign-thread-uuid';
const FOREIGN_PROMPT_UUID = 'foreign-prompt-uuid';

const buildUser = (
    role: OrganizationMemberRole,
    projectProfiles: Array<
        Pick<ProjectMemberProfile, 'projectUuid' | 'role'>
    > = [],
): SessionUser =>
    ({
        userUuid: 'user-uuid',
        organizationUuid: ORGANIZATION_UUID,
        organizationName: 'Org',
        ability: defineUserAbility(
            {
                organizationUuid: ORGANIZATION_UUID,
                userUuid: 'user-uuid',
                role,
            },
            projectProfiles.map((profile) => ({
                userUuid: 'user-uuid',
                projectUuid: profile.projectUuid,
                role: profile.role,
                roleUuid: undefined,
                email: 'user@example.com',
                firstName: 'Test',
                lastName: 'User',
            })),
        ),
    }) as unknown as SessionUser;

const agent = {
    uuid: AGENT_UUID,
    name: 'Test agent',
    organizationUuid: ORGANIZATION_UUID,
    projectUuid: PROJECT_UUID,
    groupAccess: [],
    userAccess: [],
    adminOnly: false,
};

const evaluationSummary = {
    evalUuid: EVAL_UUID,
    agentUuid: AGENT_UUID,
    title: 'Locked eval',
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
};

const evaluation = {
    ...evaluationSummary,
    prompts: [
        {
            evalPromptUuid: 'eval-prompt-uuid',
            type: 'string' as const,
            prompt: 'What is revenue?',
            expectedResponse: '$42M',
            createdAt: new Date(),
        },
    ],
};

const evalRun = {
    runUuid: RUN_UUID,
    evalUuid: EVAL_UUID,
    status: 'completed' as const,
    completedAt: new Date(),
    createdAt: new Date(),
    passedAssessments: 1,
    failedAssessments: 0,
    results: [],
};

const buildService = () => {
    const aiAgentModel = {
        getAgent: vi.fn().mockResolvedValue(agent),
        createEval: vi.fn().mockResolvedValue(evaluation),
        getEval: vi.fn().mockResolvedValue(evaluation),
        getEvalsByAgent: vi.fn().mockResolvedValue([evaluationSummary]),
        createEvalRun: vi.fn().mockResolvedValue(evalRun),
        updateEvalRunStatus: vi.fn().mockResolvedValue(undefined),
        createEvalRunResult: vi.fn().mockResolvedValue('result-uuid'),
        updateEvalRunResult: vi.fn().mockResolvedValue(undefined),
        getEvalRuns: vi.fn().mockResolvedValue({ data: { runs: [evalRun] } }),
        getEvalRunWithResults: vi.fn().mockResolvedValue(evalRun),
        updateEval: vi.fn().mockResolvedValue(evaluation),
        appendToEval: vi.fn().mockResolvedValue(evaluation),
        deleteEval: vi.fn().mockResolvedValue(undefined),
        findExistingThreadPromptPairs: vi.fn().mockResolvedValue([]),
    };
    const schedulerClient = {
        aiAgentEvalResult: vi.fn().mockResolvedValue(undefined),
    };
    const featureFlagService = {
        get: vi.fn().mockResolvedValue({ enabled: true }),
    };
    const service = new AiAgentService({
        aiAgentModel,
        schedulerClient,
        featureFlagService,
        analytics: { track: vi.fn() },
        lightdashConfig: { ai: { copilot: {} } },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    // Grant chat-level access so tests specifically exercise the manage:AiAgent gate.
    (
        service as unknown as { checkAgentAccess: () => Promise<boolean> }
    ).checkAgentAccess = vi.fn().mockResolvedValue(true);
    (
        service as unknown as {
            createAgentThread: () => Promise<{ uuid: string }>;
        }
    ).createAgentThread = vi.fn().mockResolvedValue({ uuid: THREAD_UUID });

    return { service, aiAgentModel, schedulerClient };
};

const evalOperations: Array<{
    name: string;
    invoke: (service: AiAgentService, user: SessionUser) => Promise<unknown>;
    modelMethod: keyof ReturnType<typeof buildService>['aiAgentModel'];
}> = [
    {
        name: 'createEval',
        invoke: (service, user) =>
            service.createEval(user, PROJECT_UUID, AGENT_UUID, {
                title: 'New eval',
                prompts: [{ prompt: 'Hi', expectedResponse: null }],
            }),
        modelMethod: 'createEval',
    },
    {
        name: 'getEval',
        invoke: (service, user) =>
            service.getEval(user, PROJECT_UUID, AGENT_UUID, EVAL_UUID),
        modelMethod: 'getEval',
    },
    {
        name: 'getEvalsByAgent',
        invoke: (service, user) =>
            service.getEvalsByAgent(user, PROJECT_UUID, AGENT_UUID),
        modelMethod: 'getEvalsByAgent',
    },
    {
        name: 'runEval',
        invoke: (service, user) =>
            service.runEval(user, PROJECT_UUID, AGENT_UUID, EVAL_UUID),
        modelMethod: 'createEvalRun',
    },
    {
        name: 'getEvalRuns',
        invoke: (service, user) =>
            service.getEvalRuns(user, PROJECT_UUID, AGENT_UUID, EVAL_UUID),
        modelMethod: 'getEvalRuns',
    },
    {
        name: 'getEvalRunWithResults',
        invoke: (service, user) =>
            service.getEvalRunWithResults(
                user,
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
                RUN_UUID,
            ),
        modelMethod: 'getEvalRunWithResults',
    },
    {
        name: 'updateEval',
        invoke: (service, user) =>
            service.updateEval(user, PROJECT_UUID, AGENT_UUID, EVAL_UUID, {
                title: 'Renamed',
            }),
        modelMethod: 'updateEval',
    },
    {
        name: 'appendToEval',
        invoke: (service, user) =>
            service.appendToEval(user, PROJECT_UUID, AGENT_UUID, EVAL_UUID, {
                prompts: [{ prompt: 'Follow-up', expectedResponse: null }],
            }),
        modelMethod: 'appendToEval',
    },
    {
        name: 'deleteEval',
        invoke: (service, user) =>
            service.deleteEval(user, PROJECT_UUID, AGENT_UUID, EVAL_UUID),
        modelMethod: 'deleteEval',
    },
];

describe('AI agent evaluation authorization', () => {
    describe.each(evalOperations)('$name', ({ invoke, modelMethod }) => {
        it('rejects org viewers who can chat with the agent', async () => {
            const { service, aiAgentModel, schedulerClient } = buildService();
            const viewer = buildUser(OrganizationMemberRole.VIEWER);

            await expect(invoke(service, viewer)).rejects.toThrow(
                ForbiddenError,
            );
            expect(aiAgentModel[modelMethod]).not.toHaveBeenCalled();
            expect(schedulerClient.aiAgentEvalResult).not.toHaveBeenCalled();
        });

        it('rejects org editors who can view but not manage the agent', async () => {
            const { service, aiAgentModel } = buildService();
            const editor = buildUser(OrganizationMemberRole.EDITOR);

            await expect(invoke(service, editor)).rejects.toThrow(
                ForbiddenError,
            );
            expect(aiAgentModel[modelMethod]).not.toHaveBeenCalled();
        });

        it('rejects project developers on a different project', async () => {
            const { service, aiAgentModel } = buildService();
            const otherProjectDev = buildUser(OrganizationMemberRole.MEMBER, [
                {
                    projectUuid: OTHER_PROJECT_UUID,
                    role: ProjectMemberRole.DEVELOPER,
                },
            ]);

            await expect(invoke(service, otherProjectDev)).rejects.toThrow(
                ForbiddenError,
            );
            expect(aiAgentModel[modelMethod]).not.toHaveBeenCalled();
        });

        it('allows org developers with manage:AiAgent', async () => {
            const { service, aiAgentModel } = buildService();
            const developer = buildUser(OrganizationMemberRole.DEVELOPER);

            await invoke(service, developer);
            expect(aiAgentModel[modelMethod]).toHaveBeenCalled();
        });

        it('allows project developers with manage:AiAgent on the agent project', async () => {
            const { service, aiAgentModel } = buildService();
            const projectDev = buildUser(OrganizationMemberRole.MEMBER, [
                {
                    projectUuid: PROJECT_UUID,
                    role: ProjectMemberRole.DEVELOPER,
                },
            ]);

            await invoke(service, projectDev);
            expect(aiAgentModel[modelMethod]).toHaveBeenCalled();
        });
    });

    it('rejects getEvalRuns when the evaluation does not belong to the agent', async () => {
        const { service, aiAgentModel } = buildService();
        aiAgentModel.getEval.mockRejectedValueOnce(
            new NotFoundError(`Evaluation not found for uuid: ${EVAL_UUID}`),
        );

        await expect(
            service.getEvalRuns(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow(NotFoundError);

        expect(aiAgentModel.getEval).toHaveBeenCalledWith({
            agentUuid: AGENT_UUID,
            evalUuid: EVAL_UUID,
        });
        expect(aiAgentModel.getEvalRuns).not.toHaveBeenCalled();
    });

    it('rejects thread prompts that do not belong to the agent across create, update, and append', async () => {
        const { service, aiAgentModel } = buildService();
        const developer = buildUser(OrganizationMemberRole.DEVELOPER);
        const foreignPrompt = {
            threadUuid: FOREIGN_THREAD_UUID,
            promptUuid: FOREIGN_PROMPT_UUID,
            expectedResponse: null,
        };

        await expect(
            service.createEval(developer, PROJECT_UUID, AGENT_UUID, {
                title: 'Foreign ref',
                prompts: [foreignPrompt],
            }),
        ).rejects.toThrow(NotFoundError);
        expect(aiAgentModel.createEval).not.toHaveBeenCalled();

        await expect(
            service.updateEval(developer, PROJECT_UUID, AGENT_UUID, EVAL_UUID, {
                prompts: [foreignPrompt],
            }),
        ).rejects.toThrow(NotFoundError);
        expect(aiAgentModel.updateEval).not.toHaveBeenCalled();

        await expect(
            service.appendToEval(
                developer,
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
                {
                    prompts: [foreignPrompt],
                },
            ),
        ).rejects.toThrow(NotFoundError);
        expect(aiAgentModel.appendToEval).not.toHaveBeenCalled();
    });

    it('allows thread prompts that belong to the agent and skips lookup for string-only prompts', async () => {
        const { service, aiAgentModel } = buildService();
        const developer = buildUser(OrganizationMemberRole.DEVELOPER);

        await service.createEval(developer, PROJECT_UUID, AGENT_UUID, {
            title: 'String only',
            prompts: [{ prompt: 'Hello', expectedResponse: null }],
        });
        expect(
            aiAgentModel.findExistingThreadPromptPairs,
        ).not.toHaveBeenCalled();

        aiAgentModel.findExistingThreadPromptPairs.mockResolvedValueOnce([
            { threadUuid: THREAD_UUID, promptUuid: PROMPT_UUID },
        ]);
        await service.appendToEval(
            developer,
            PROJECT_UUID,
            AGENT_UUID,
            EVAL_UUID,
            {
                prompts: [
                    {
                        threadUuid: THREAD_UUID,
                        promptUuid: PROMPT_UUID,
                        expectedResponse: 'Expected',
                    },
                ],
            },
        );
        expect(aiAgentModel.findExistingThreadPromptPairs).toHaveBeenCalledWith(
            {
                organizationUuid: ORGANIZATION_UUID,
                agentUuid: AGENT_UUID,
                pairs: [{ threadUuid: THREAD_UUID, promptUuid: PROMPT_UUID }],
            },
        );
        expect(aiAgentModel.appendToEval).toHaveBeenCalled();
    });

    it('accepts uppercase thread and prompt UUIDs when the database returns lowercase UUIDs', async () => {
        const { service, aiAgentModel } = buildService();
        const developer = buildUser(OrganizationMemberRole.DEVELOPER);
        const lowercaseThreadUuid = '11111111-1111-1111-1111-1111111111aa';
        const lowercasePromptUuid = '22222222-2222-2222-2222-2222222222bb';

        aiAgentModel.findExistingThreadPromptPairs.mockResolvedValueOnce([
            {
                threadUuid: lowercaseThreadUuid,
                promptUuid: lowercasePromptUuid,
            },
        ]);

        await service.createEval(developer, PROJECT_UUID, AGENT_UUID, {
            title: 'Uppercase UUIDs',
            prompts: [
                {
                    threadUuid: lowercaseThreadUuid.toUpperCase(),
                    promptUuid: lowercasePromptUuid.toUpperCase(),
                    expectedResponse: null,
                },
            ],
        });

        expect(aiAgentModel.createEval).toHaveBeenCalled();
    });

    it('allows project developers when projectUuid has uppercase characters', async () => {
        const { service, aiAgentModel } = buildService();
        const projectDev = buildUser(OrganizationMemberRole.MEMBER, [
            {
                projectUuid: PROJECT_UUID,
                role: ProjectMemberRole.DEVELOPER,
            },
        ]);

        await service.getEvalsByAgent(
            projectDev,
            PROJECT_UUID.toUpperCase(),
            AGENT_UUID,
        );

        expect(aiAgentModel.getEvalsByAgent).toHaveBeenCalledWith(AGENT_UUID);
    });

    it('rejects runEval before creating a run when a stored thread prompt does not belong to the agent', async () => {
        const { service, aiAgentModel, schedulerClient } = buildService();
        aiAgentModel.getEval.mockResolvedValueOnce({
            ...evaluationSummary,
            prompts: [
                {
                    evalPromptUuid: 'eval-prompt-uuid',
                    type: 'thread' as const,
                    threadUuid: FOREIGN_THREAD_UUID,
                    promptUuid: FOREIGN_PROMPT_UUID,
                    expectedResponse: null,
                    createdAt: new Date(),
                },
            ],
        });

        await expect(
            service.runEval(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow(NotFoundError);

        expect(aiAgentModel.createEvalRun).not.toHaveBeenCalled();
        expect(schedulerClient.aiAgentEvalResult).not.toHaveBeenCalled();
    });

    it('marks the evaluation run as failed if prompt setup throws after creating the run', async () => {
        const { service, aiAgentModel } = buildService();
        (
            service as unknown as {
                createAgentThread: () => Promise<never>;
            }
        ).createAgentThread = vi
            .fn()
            .mockRejectedValueOnce(new Error('Thread creation failed'));

        await expect(
            service.runEval(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow('Thread creation failed');

        expect(aiAgentModel.updateEvalRunStatus).toHaveBeenCalledWith(
            RUN_UUID,
            'failed',
            expect.any(Date),
        );
    });

    it('rejects malformed thread prompts with empty IDs as NotFoundError', async () => {
        const { service, aiAgentModel } = buildService();
        aiAgentModel.getEval.mockResolvedValueOnce({
            ...evaluationSummary,
            prompts: [
                {
                    evalPromptUuid: 'eval-prompt-uuid',
                    type: 'thread' as const,
                    threadUuid: '',
                    promptUuid: '',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
            ],
        });

        await expect(
            service.runEval(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow(NotFoundError);

        expect(
            aiAgentModel.findExistingThreadPromptPairs,
        ).not.toHaveBeenCalled();
        expect(aiAgentModel.createEvalRun).not.toHaveBeenCalled();
    });

    it('creates all eval run result rows before enqueuing any jobs and fails un-enqueued results on enqueue error', async () => {
        const { service, aiAgentModel, schedulerClient } = buildService();
        const events: string[] = [];
        aiAgentModel.getEval.mockResolvedValueOnce({
            ...evaluationSummary,
            prompts: [
                {
                    evalPromptUuid: 'ep-1',
                    type: 'string' as const,
                    prompt: 'Q1',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
                {
                    evalPromptUuid: 'ep-2',
                    type: 'string' as const,
                    prompt: 'Q2',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
            ],
        });
        aiAgentModel.createEvalRunResult
            .mockImplementationOnce(async () => {
                events.push('create-1');
                return 'result-1';
            })
            .mockImplementationOnce(async () => {
                events.push('create-2');
                return 'result-2';
            });
        schedulerClient.aiAgentEvalResult
            .mockImplementationOnce(async () => {
                events.push('enqueue-1');
            })
            .mockImplementationOnce(async () => {
                events.push('enqueue-2');
                throw new Error('Queue unavailable');
            });

        await expect(
            service.runEval(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow('Queue unavailable');

        expect(events).toEqual([
            'create-1',
            'create-2',
            'enqueue-1',
            'enqueue-2',
        ]);
        expect(aiAgentModel.updateEvalRunResult).toHaveBeenCalledWith(
            'result-2',
            {
                status: 'failed',
                errorMessage: 'Queue unavailable',
                completedAt: expect.any(Date),
            },
        );
        expect(aiAgentModel.updateEvalRunResult).toHaveBeenCalledTimes(1);
        expect(aiAgentModel.updateEvalRunStatus).toHaveBeenCalledWith(
            RUN_UUID,
            'failed',
            expect.any(Date),
        );
    });

    it('waits for delayed sibling operations to settle before cleanup and preserves the original error if cleanup fails', async () => {
        const { service, aiAgentModel, schedulerClient } = buildService();
        aiAgentModel.getEval.mockResolvedValueOnce({
            ...evaluationSummary,
            prompts: [
                {
                    evalPromptUuid: 'ep-1',
                    type: 'string' as const,
                    prompt: 'Q1',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
                {
                    evalPromptUuid: 'ep-2',
                    type: 'string' as const,
                    prompt: 'Q2',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
            ],
        });
        aiAgentModel.createEvalRunResult
            .mockResolvedValueOnce('result-1')
            .mockResolvedValueOnce('result-2');

        // Sibling 1 settles after sibling 2 rejects; cleanup must preserve the original error.
        schedulerClient.aiAgentEvalResult
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        setTimeout(resolve, 20);
                    }),
            )
            .mockRejectedValueOnce(new Error('Queue unavailable'));
        aiAgentModel.updateEvalRunResult.mockRejectedValueOnce(
            new Error('Cleanup DB error'),
        );

        await expect(
            service.runEval(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow('Queue unavailable');

        expect(aiAgentModel.updateEvalRunResult).toHaveBeenCalledTimes(1);
        expect(aiAgentModel.updateEvalRunResult).toHaveBeenCalledWith(
            'result-2',
            {
                status: 'failed',
                errorMessage: 'Queue unavailable',
                completedAt: expect.any(Date),
            },
        );
        expect(aiAgentModel.updateEvalRunStatus).toHaveBeenCalledWith(
            RUN_UUID,
            'failed',
            expect.any(Date),
        );
    });

    it('waits for delayed sibling inserts during phase 1 before failing un-enqueued results', async () => {
        const { service, aiAgentModel, schedulerClient } = buildService();
        aiAgentModel.getEval.mockResolvedValueOnce({
            ...evaluationSummary,
            prompts: [
                {
                    evalPromptUuid: 'ep-1',
                    type: 'string' as const,
                    prompt: 'Q1',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
                {
                    evalPromptUuid: 'ep-2',
                    type: 'string' as const,
                    prompt: 'Q2',
                    expectedResponse: null,
                    createdAt: new Date(),
                },
            ],
        });
        (
            service as unknown as {
                createAgentThread: () => Promise<{ uuid: string }>;
            }
        ).createAgentThread = vi
            .fn()
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        setTimeout(() => resolve({ uuid: 'thread-1' }), 20);
                    }),
            )
            .mockRejectedValueOnce(new Error('Thread setup failed'));
        aiAgentModel.createEvalRunResult.mockResolvedValueOnce('result-1');

        await expect(
            service.runEval(
                buildUser(OrganizationMemberRole.DEVELOPER),
                PROJECT_UUID,
                AGENT_UUID,
                EVAL_UUID,
            ),
        ).rejects.toThrow('Thread setup failed');

        expect(schedulerClient.aiAgentEvalResult).not.toHaveBeenCalled();
        expect(aiAgentModel.updateEvalRunResult).toHaveBeenCalledWith(
            'result-1',
            {
                status: 'failed',
                errorMessage: 'Thread setup failed',
                completedAt: expect.any(Date),
            },
        );
        expect(aiAgentModel.updateEvalRunStatus).toHaveBeenCalledWith(
            RUN_UUID,
            'failed',
            expect.any(Date),
        );
    });
});
