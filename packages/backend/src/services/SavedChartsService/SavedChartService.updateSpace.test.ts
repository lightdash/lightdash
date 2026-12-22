import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    OrganizationMemberRole,
    type PossibleAbilities,
    type SessionUser,
    type SpaceAccess,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import {
    SpacePermissionService,
    type AccessTarget,
} from '../SpaceService/SpacePermissionService';
import { SavedChartService } from './SavedChartService';

const CURRENT_SPACE = 'current-space-uuid';
const EDITABLE_SPACE = 'editable-space-uuid';
const PRIVATE_SPACE = 'private-space-uuid';

const chart = {
    uuid: 'chart-uuid',
    name: 'Chart',
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    spaceUuid: CURRENT_SPACE,
    dashboardUuid: null,
    tableName: 'test_table',
    chartConfig: { type: 'cartesian', config: {} },
    metricQuery: { metrics: [], dimensions: [], tableCalculations: [] },
};

const spaceEditor = {
    userUuid: 'editor-uuid',
    organizationUuid: 'org-uuid',
    role: OrganizationMemberRole.VIEWER,
    ability: new Ability<PossibleAbilities>([
        {
            subject: 'SavedChart',
            action: ['view', 'update'],
            conditions: {
                organizationUuid: 'org-uuid',
                access: {
                    $elemMatch: { userUuid: 'editor-uuid', role: 'editor' },
                },
            },
        },
    ]),
} as unknown as SessionUser;

const editorRow = {
    userUuid: 'editor-uuid',
    role: 'editor',
} as SpaceAccess;

const contextFor = (spaceUuid: string) => ({
    organizationUuid: 'org-uuid',
    projectUuid: 'project-uuid',
    inheritsFromOrgOrProject: false,
    access: spaceUuid === PRIVATE_SPACE ? [] : [editorRow],
    admins: [],
    directOnly: false,
});

const savedChartModel = {
    getSummary: vi.fn(async () => chart),
    update: vi.fn(async () => chart),
};

const spacePermissionService = {
    resolveAccess: vi.fn(async (_userUuid: string, target: AccessTarget) =>
        contextFor(target.type === 'space' ? target.spaceUuid : CURRENT_SPACE),
    ),
};

describe('SavedChartService.update with a spaceUuid', () => {
    const service = new SavedChartService({
        analytics: analyticsMock,
        lightdashConfig: lightdashConfigMock,
        projectModel: {
            getExploreFromCache: vi.fn(async () => null),
        } as unknown as ProjectModel,
        savedChartModel: savedChartModel as unknown as SavedChartModel,
        spacePermissionService:
            spacePermissionService as unknown as SpacePermissionService,
        contentVerificationModel: {
            getByContent: vi.fn(async () => undefined),
            unverify: vi.fn(async () => undefined),
        },
        contentAsCodeProjectSettingsModel: {
            get: vi.fn(async () => undefined),
        },
    } as never);

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('rejects a move into a space the caller cannot edit', async () => {
        await expect(
            service.update(spaceEditor, chart.uuid, {
                name: 'Chart',
                spaceUuid: PRIVATE_SPACE,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(savedChartModel.update).not.toHaveBeenCalled();
    });

    it('moves the chart into a space the caller can edit', async () => {
        await service.update(spaceEditor, chart.uuid, {
            name: 'Chart',
            spaceUuid: EDITABLE_SPACE,
        });
        expect(savedChartModel.update).toHaveBeenCalledWith(
            chart.uuid,
            { name: 'Chart', spaceUuid: EDITABLE_SPACE },
            expect.anything(),
        );
    });

    it('updates the chart when spaceUuid is its current space', async () => {
        await service.update(spaceEditor, chart.uuid, {
            spaceUuid: CURRENT_SPACE,
        });
        expect(savedChartModel.update).toHaveBeenCalledTimes(1);
    });
});
