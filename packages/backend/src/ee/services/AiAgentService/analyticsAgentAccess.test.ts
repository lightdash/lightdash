import {
    defineUserAbility,
    ForbiddenError,
    LightdashMode,
    OrganizationMemberRole,
    ProjectType,
    type AiAgent,
    type ProjectSummary,
    type SessionUser,
} from '@lightdash/common';
import { ProjectService } from '../../../services/ProjectService/ProjectService';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: class MockAiAgentMcpRuntimeClient {},
}));

const ORGANIZATION_UUID = 'org-uuid';
const ANALYTICS_PROJECT_UUID = 'analytics-project-uuid';
const PROJECT_UUID = 'project-uuid';
const OWNER_UUID = 'owner-user-uuid';
const THREAD_UUID = '11111111-1111-4111-8111-111111111111';

const buildUser = (
    role: OrganizationMemberRole,
    userUuid = 'caller-user-uuid',
): SessionUser =>
    ({
        userUuid,
        organizationUuid: ORGANIZATION_UUID,
        organizationName: 'Org',
        role,
        ability: defineUserAbility(
            { organizationUuid: ORGANIZATION_UUID, userUuid, role },
            [],
        ),
    }) as unknown as SessionUser;

const slackAdmin = buildUser(OrganizationMemberRole.ADMIN, 'slack-admin-uuid');
const slackDeveloper = buildUser(
    OrganizationMemberRole.DEVELOPER,
    'slack-developer-uuid',
);

const buildAgent = (uuid: string, projectUuid: string) =>
    ({
        uuid,
        name: uuid,
        kind: 'user',
        projectUuid,
        organizationUuid: ORGANIZATION_UUID,
        adminOnly: false,
        groupAccess: [],
        userAccess: [],
        tags: null,
    }) as unknown as AiAgent;

const analyticsAgent = buildAgent('analytics-agent', ANALYTICS_PROJECT_UUID);
const regularAgent = buildAgent('regular-agent', PROJECT_UUID);

const projects: Record<string, ProjectSummary> = {
    [ANALYTICS_PROJECT_UUID]: {
        name: 'Analytics',
        projectUuid: ANALYTICS_PROJECT_UUID,
        organizationUuid: ORGANIZATION_UUID,
        type: ProjectType.DEFAULT,
        createdByUserUuid: null,
        provisioningSource: 'analytics',
    },
    [PROJECT_UUID]: {
        name: 'Jaffle',
        projectUuid: PROJECT_UUID,
        organizationUuid: ORGANIZATION_UUID,
        type: ProjectType.DEFAULT,
        createdByUserUuid: null,
        provisioningSource: null,
    },
};

const buildService = () => {
    const aiAgentModel = {
        findAllAgents: vi
            .fn()
            .mockResolvedValue([analyticsAgent, regularAgent]),
        getAgent: vi.fn().mockResolvedValue(analyticsAgent),
        getThread: vi.fn().mockResolvedValue({
            uuid: THREAD_UUID,
            agentUuid: analyticsAgent.uuid,
            createdFrom: 'web_app',
            user: { uuid: OWNER_UUID, name: 'Owner' },
        }),
        findThread: vi
            .fn()
            .mockResolvedValue({ projectUuid: ANALYTICS_PROJECT_UUID }),
        findThreads: vi.fn().mockResolvedValue([]),
        findThreadMessages: vi.fn().mockResolvedValue([]),
        findThreadCompactions: vi.fn().mockResolvedValue([]),
    };
    // The real managed analytics guard, with managed analytics turned on.
    const projectService = Object.assign(
        Object.create(ProjectService.prototype),
        {
            isAnalyticsProjectEnabled: () => true,
            logger: { debug: vi.fn() },
        },
    );
    const service = new AiAgentService({
        aiAgentModel,
        lightdashConfig: { mode: LightdashMode.DEFAULT },
        groupsModel: { findUserInGroups: vi.fn().mockResolvedValue([]) },
        slackClient: { getUserInfo: vi.fn() },
        userModel: {
            findSessionUserAndOrgByUuid: vi.fn(async (userUuid: string) =>
                userUuid === slackAdmin.userUuid ? slackAdmin : slackDeveloper,
            ),
        },
        projectModel: {
            getSummaries: vi.fn(async (uuids: string[]) =>
                uuids.map((uuid) => projects[uuid]),
            ),
        },
        projectService,
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);
    Object.assign(service, {
        getIsCopilotEnabled: vi.fn().mockResolvedValue(true),
        getLiveStatusesForVisibleThreads: vi.fn().mockResolvedValue([]),
        withVisibleThreadContext: vi.fn((_user, _scope, threads) => threads),
        getAgentSummaryContext: vi.fn().mockResolvedValue({}),
    });
    return { service, aiAgentModel };
};

describe('AI agents on the managed analytics project', () => {
    describe('a developer without managed analytics access', () => {
        const developer = buildUser(OrganizationMemberRole.DEVELOPER);

        it('does not list the analytics agent', async () => {
            const { service } = buildService();

            const agents = await service.listAgents(developer);

            expect(agents.map((agent) => agent.uuid)).toEqual([
                regularAgent.uuid,
            ]);
        });

        it('cannot open the analytics agent', async () => {
            const { service } = buildService();

            await expect(
                service.getAgent(developer, analyticsAgent.uuid),
            ).rejects.toThrow(ForbiddenError);
        });

        it('cannot list the analytics agent threads', async () => {
            const { service, aiAgentModel } = buildService();

            await expect(
                service.listAgentThreads(developer, analyticsAgent.uuid, true),
            ).rejects.toThrow(ForbiddenError);
            expect(aiAgentModel.findThreads).not.toHaveBeenCalled();
        });

        it("cannot read another user's analytics thread", async () => {
            const { service, aiAgentModel } = buildService();

            await expect(
                service.getAgentThread(
                    developer,
                    analyticsAgent.uuid,
                    THREAD_UUID,
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(aiAgentModel.findThreadMessages).not.toHaveBeenCalled();
            expect(aiAgentModel.findThreadCompactions).not.toHaveBeenCalled();
        });
    });

    describe('an organization admin', () => {
        const admin = buildUser(OrganizationMemberRole.ADMIN);

        it('lists the analytics agent', async () => {
            const { service } = buildService();

            const agents = await service.listAgents(admin);

            expect(agents.map((agent) => agent.uuid)).toEqual([
                analyticsAgent.uuid,
                regularAgent.uuid,
            ]);
        });

        it('reads an analytics thread', async () => {
            const { service, aiAgentModel } = buildService();

            await service.getAgentThread(
                admin,
                analyticsAgent.uuid,
                THREAD_UUID,
            );

            expect(aiAgentModel.findThreadMessages).toHaveBeenCalled();
        });
    });

    describe('in Slack', () => {
        const availableAgentUuids = async (
            user: SessionUser,
            aiRequireOAuth: boolean,
        ) => {
            const { service } = buildService();
            const agents = await service.getAvailableAgents(
                ORGANIZATION_UUID,
                user.userUuid,
                { aiRequireOAuth },
            );
            return agents.map((agent) => agent.uuid);
        };
        const verifyAnalyticsAgent = (
            user: SessionUser,
            aiRequireOAuth: boolean,
        ) =>
            (
                buildService().service as unknown as {
                    verifyAgentAccess: (
                        agent: AiAgent,
                        userUuid: string,
                        slackSettings: { aiRequireOAuth: boolean },
                    ) => Promise<void>;
                }
            ).verifyAgentAccess(analyticsAgent, user.userUuid, {
                aiRequireOAuth,
            });

        it('never offers the analytics agent when requesters are not verified', async () => {
            // Without OAuth the actor is the installer, here an org admin.
            await expect(
                availableAgentUuids(slackAdmin, false),
            ).resolves.toEqual([regularAgent.uuid]);
            await expect(
                verifyAnalyticsAgent(slackAdmin, false),
            ).rejects.toThrow(ForbiddenError);
        });

        it('checks the verified requester when OAuth is required', async () => {
            await expect(
                availableAgentUuids(slackDeveloper, true),
            ).resolves.toEqual([regularAgent.uuid]);
            await expect(
                verifyAnalyticsAgent(slackDeveloper, true),
            ).rejects.toThrow(ForbiddenError);

            await expect(
                availableAgentUuids(slackAdmin, true),
            ).resolves.toEqual([analyticsAgent.uuid, regularAgent.uuid]);
            await expect(
                verifyAnalyticsAgent(slackAdmin, true),
            ).resolves.toBeUndefined();
        });
    });
});
