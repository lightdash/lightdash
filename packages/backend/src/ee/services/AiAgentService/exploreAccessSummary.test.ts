import {
    defineUserAbility,
    ForbiddenError,
    OrganizationMemberRole,
} from '@lightdash/common';
import { fromSession } from '../../../auth/account/account';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import { mockUsersOrdersExplore } from '../ai/utils/validationExplore.mock';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: class MockAiAgentMcpRuntimeClient {},
}));

const projectUuid = 'test-project';
const projectOrganizationUuid = 'test-project-org';

const buildAccount = (organizationUuid: string, role: OrganizationMemberRole) =>
    fromSession({
        ...defaultSessionUser,
        organizationUuid,
        role,
        ability: defineUserAbility(
            { organizationUuid, role, userUuid: defaultSessionUser.userUuid },
            [],
        ),
    });

const buildService = () => {
    const getSummary = vi
        .fn()
        .mockResolvedValue({ organizationUuid: projectOrganizationUuid });
    const getAvailableExplores = vi
        .fn()
        .mockResolvedValue([mockUsersOrdersExplore]);
    const service = new AiAgentService({
        projectModel: { getSummary },
        aiAgentToolsService: { getAvailableExplores },
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);

    return { service, getSummary, getAvailableExplores };
};

describe('AiAgentService.getAgentExploreAccessSummary', () => {
    test.each([
        {
            name: 'an admin of another organization',
            organizationUuid: 'test-other-org',
            role: OrganizationMemberRole.ADMIN,
        },
        {
            name: 'a member without project access',
            organizationUuid: projectOrganizationUuid,
            role: OrganizationMemberRole.MEMBER,
        },
    ])(
        'refuses $name before reading explores',
        async ({ organizationUuid, role }) => {
            const { service, getSummary, getAvailableExplores } =
                buildService();

            await expect(
                service.getAgentExploreAccessSummary(
                    buildAccount(organizationUuid, role),
                    projectUuid,
                    null,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(getSummary).toHaveBeenCalledWith(projectUuid);
            expect(getAvailableExplores).not.toHaveBeenCalled();
        },
    );

    test('returns the explore summary for an authorized caller', async () => {
        const { service, getAvailableExplores } = buildService();
        const account = buildAccount(
            projectOrganizationUuid,
            OrganizationMemberRole.ADMIN,
        );
        const tags = ['test-tag'];

        await expect(
            service.getAgentExploreAccessSummary(account, projectUuid, tags),
        ).resolves.toEqual([
            {
                exploreName: 'Test Explore',
                joinedTables: ['Orders'],
                dimensions: ['User ID', 'User Name'],
                metrics: ['Total Users'],
            },
        ]);
        expect(getAvailableExplores).toHaveBeenCalledWith(
            expect.objectContaining({
                user: expect.objectContaining({
                    organizationUuid: projectOrganizationUuid,
                    userUuid: account.user.userUuid,
                }),
                projectUuid,
                availableTags: tags,
            }),
        );
    });
});
