import {
    ChartKind,
    defineUserAbility,
    ForbiddenError,
    OrganizationMemberRole,
    ProjectMemberRole,
    type ComposerChartSearchResult,
    type SearchFilters,
    type SearchResults,
    type SessionUser,
} from '@lightdash/common';
import { SearchService } from './SearchService';

const projectUuid = 'project';
const organizationUuid = 'organization';
const userUuid = 'reader';
const ability = defineUserAbility(
    {
        userUuid,
        organizationUuid,
        role: OrganizationMemberRole.VIEWER,
        roleUuid: undefined,
    },
    [],
);
const user = {
    userUuid,
    organizationUuid,
    ability,
    abilityRules: ability.rules,
} as SessionUser;

const composerChart = (
    uuid: string,
    spaceUuid: string,
): ComposerChartSearchResult => ({
    uuid,
    slug: uuid,
    name: `Revenue ${uuid}`,
    description: null,
    spaceUuid,
    projectUuid,
    chartType: ChartKind.LINE,
    createdBy: null,
    search_rank: 1,
});
const visible = composerChart('visible', 'shared-space');
const hidden = composerChart('hidden', 'private-space');

const spaceContext = (spaceUuid: string) => ({
    organizationUuid,
    projectUuid,
    inheritsFromOrgOrProject: false,
    access:
        spaceUuid === 'shared-space'
            ? [{ userUuid, role: 'viewer', hasDirectAccess: true }]
            : [],
});

const setup = ({ enabled }: { enabled: boolean }) => {
    const results: SearchResults = {
        composerCharts: [visible, hidden],
        documents: [],
        dashboards: [],
        dashboardTabs: [],
        savedCharts: [],
        sqlCharts: [],
        spaces: [],
        fields: [],
        tables: [],
        pages: [],
        dataApps: [],
    };
    const search = vi.fn(
        async (...args: unknown[]): Promise<SearchResults> =>
            args[5] === true ? results : { ...results, composerCharts: [] },
    );
    const projectModel = {
        getSummary: vi
            .fn()
            .mockResolvedValue({ projectUuid, organizationUuid }),
    };
    const searchComposerCharts = vi.fn().mockResolvedValue([visible, hidden]);
    const featureFlagModel = {
        get: vi.fn().mockResolvedValue({ enabled }),
        getDisabledLiveIntegrations: vi.fn().mockResolvedValue(new Set()),
    };
    const resolveAccessBatch = vi.fn(
        async (_userUuid: string, targets: { spaceUuid: string }[]) =>
            targets.map(({ spaceUuid }) => ({
                context: spaceContext(spaceUuid),
            })),
    );
    const service = new SearchService({
        documentService: {} as never,
        projectModel: projectModel as never,
        searchModel: {
            search,
            searchDashboards: vi.fn().mockResolvedValue([]),
            searchAllCharts: vi.fn().mockResolvedValue([]),
            searchComposerCharts,
        } as never,
        analytics: { track: vi.fn() } as never,
        spaceModel: {} as never,
        featureFlagModel: featureFlagModel as never,
        userAttributesModel: {} as never,
        spacePermissionService: {
            getAccessibleSpaceUuids: vi.fn().mockResolvedValue([]),
            resolveAccessBatch,
        } as never,
    });
    return {
        service,
        search,
        searchComposerCharts,
        featureFlagModel,
        projectModel,
    };
};

describe('composer chart search', () => {
    it('returns only charts whose space lets the user view charts', async () => {
        const { service } = setup({ enabled: true });
        const results = await service.getSearchResults(
            user,
            projectUuid,
            'revenue',
        );
        expect(results.composerCharts).toEqual([visible]);
    });

    it('asks the search to include composer charts when composer-charts is on', async () => {
        const { service, search } = setup({ enabled: true });
        await service.getSearchResults(user, projectUuid, 'revenue');
        expect(search).toHaveBeenCalledWith(
            projectUuid,
            'revenue',
            undefined,
            expect.anything(),
            new Set(),
            true,
        );
    });

    it('does not search composer charts when composer-charts is off', async () => {
        const { service, search } = setup({ enabled: false });
        const results = await service.getSearchResults(
            user,
            projectUuid,
            'revenue',
        );
        expect(results.composerCharts).toEqual([]);
        expect(search).toHaveBeenCalledWith(
            projectUuid,
            'revenue',
            undefined,
            expect.anything(),
            new Set(),
            false,
        );
    });

    it('looks the flag up while the project summary loads', async () => {
        const { service, featureFlagModel, projectModel } = setup({
            enabled: true,
        });
        let resolveSummary!: (value: unknown) => void;
        projectModel.getSummary.mockReturnValue(
            new Promise((resolve) => {
                resolveSummary = resolve;
            }),
        );
        const pending = service.getSearchResults(user, projectUuid, 'revenue');
        await Promise.resolve();
        expect(featureFlagModel.get).toHaveBeenCalledOnce();
        resolveSummary({ projectUuid, organizationUuid });
        await pending;
    });

    it("resolves the flag for the project's organization when the session's differs", async () => {
        const { service, search, featureFlagModel, projectModel } = setup({
            enabled: false,
        });
        projectModel.getSummary.mockResolvedValue({
            projectUuid,
            organizationUuid: 'other-organization',
        });
        featureFlagModel.get.mockImplementation(async ({ user: flagUser }) => ({
            enabled: flagUser.organizationUuid === 'other-organization',
        }));
        const projectMemberAbility = defineUserAbility(
            {
                userUuid,
                organizationUuid,
                role: OrganizationMemberRole.MEMBER,
                roleUuid: undefined,
            },
            [
                {
                    projectUuid,
                    userUuid,
                    role: ProjectMemberRole.VIEWER,
                    roleUuid: undefined,
                },
            ],
        );
        await service.getSearchResults(
            {
                ...user,
                ability: projectMemberAbility,
                abilityRules: projectMemberAbility.rules,
            },
            projectUuid,
            'revenue',
        );
        expect(featureFlagModel.get).toHaveBeenLastCalledWith({
            user: { userUuid, organizationUuid: 'other-organization' },
            featureFlagId: 'composer-charts',
        });
        expect(search.mock.calls[0]?.[5]).toBe(true);
    });

    it('denies a forbidden project without waiting on the flag lookup', async () => {
        const { service, featureFlagModel, projectModel } = setup({
            enabled: true,
        });
        projectModel.getSummary.mockResolvedValue({
            projectUuid,
            organizationUuid: 'other-organization',
        });
        featureFlagModel.get.mockReturnValue(new Promise(() => {}));
        await expect(
            service.getSearchResults(user, projectUuid, 'revenue'),
        ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it.each<[string, SearchFilters]>([
        ['verified only', { verifiedOnly: true }],
        ['a type composer charts are not part of', { type: 'dashboard' }],
    ])(
        'skips the flag lookup and composer charts for %s',
        async (_case, filters) => {
            const { service, search, featureFlagModel } = setup({
                enabled: true,
            });
            await service.getSearchResults(
                user,
                projectUuid,
                'revenue',
                undefined,
                filters,
            );
            expect(featureFlagModel.get).not.toHaveBeenCalled();
            expect(search.mock.calls[0][5]).toBe(false);
        },
    );
});

describe('composer charts in the agent find', () => {
    it('finds only charts whose space lets the user view charts, with OR search', async () => {
        const { service, searchComposerCharts } = setup({ enabled: true });
        const { content } = await service.findContent(
            user,
            projectUuid,
            'monthly revenue',
            false,
        );
        expect(content).toEqual([
            { ...visible, contentType: 'composer_chart' },
        ]);
        expect(searchComposerCharts).toHaveBeenCalledWith(
            projectUuid,
            'monthly revenue',
            undefined,
            { fullTextSearchOperator: 'OR' },
        );
    });

    it.each([
        ['composer-charts is off', false, false],
        ['the search is verified only', true, true],
    ])('finds none when %s', async (_case, enabled, verifiedOnly) => {
        const { service, searchComposerCharts } = setup({ enabled });
        const { content } = await service.findContent(
            user,
            projectUuid,
            'revenue',
            verifiedOnly,
        );
        expect(content).toEqual([]);
        expect(searchComposerCharts).not.toHaveBeenCalled();
    });
});
