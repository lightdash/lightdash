import { Ability } from '@casl/ability';
import {
    ChartType,
    ForbiddenError,
    PossibleAbilities,
    type AnyType,
    type SessionUser,
} from '@lightdash/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { SavedChartService } from './SavedChartService';

const ATTACKER_CHART_UUID = '11111111-1111-4111-8111-111111111111';
const VICTIM_CHART_UUID = '22222222-2222-4222-8222-222222222222';
const PROJECT_UUID = '33333333-3333-4333-8333-333333333333';
const ORG_UUID = '44444444-4444-4444-8444-444444444444';
const SPACE_UUID = '55555555-5555-4555-8555-555555555555';

const makeChart = (overrides: Record<string, unknown> = {}) => ({
    uuid: ATTACKER_CHART_UUID,
    projectUuid: PROJECT_UUID,
    organizationUuid: ORG_UUID,
    slug: VICTIM_CHART_UUID,
    name: 'Chart',
    description: undefined,
    tableName: 'orders',
    metricQuery: {
        metrics: [],
        dimensions: [],
        filters: { dimensions: {}, metrics: {}, tableCalculations: {} },
        sorts: [],
        limit: 500,
        tableCalculations: [],
    },
    chartConfig: { type: ChartType.CARTESIAN, config: {} },
    tableConfig: { columnOrder: [] },
    merge: null,
    updatedAt: new Date(),
    updatedByUser: undefined,
    spaceUuid: SPACE_UUID,
    spaceName: 'Space',
    dashboardUuid: null,
    dashboardName: null,
    pinnedListUuid: null,
    pinnedListOrder: null,
    colorPalette: [],
    colorPaletteUuid: null,
    resolvedColorPalette: { colors: [] },
    verification: null,
    deletedAt: new Date(),
    deletedBy: {
        userUuid: 'editor-uuid',
        firstName: 'Ed',
        lastName: 'Itor',
    },
    ...overrides,
});

const editor = {
    userUuid: 'editor-uuid',
    organizationUuid: ORG_UUID,
    ability: new Ability<PossibleAbilities>([
        { action: 'view', subject: 'Project' },
        { action: 'delete', subject: 'SavedChart' },
    ]),
    abilityRules: [],
} as unknown as SessionUser;

const admin = {
    userUuid: 'admin-uuid',
    organizationUuid: ORG_UUID,
    ability: new Ability<PossibleAbilities>([
        { action: 'view', subject: 'Project' },
        { action: 'manage', subject: 'DeletedContent' },
        { action: 'delete', subject: 'SavedChart' },
    ]),
    abilityRules: [],
} as unknown as SessionUser;

const buildService = (resolvedChart: ReturnType<typeof makeChart>) => {
    const analytics = { track: vi.fn() };
    const savedChartModel = {
        get: vi.fn().mockResolvedValue(resolvedChart),
        permanentDelete: vi.fn().mockResolvedValue(resolvedChart),
        softDelete: vi.fn().mockResolvedValue(resolvedChart),
        restore: vi.fn().mockResolvedValue(undefined),
    };
    const schedulerService = {
        softDeleteByChartUuid: vi.fn().mockResolvedValue(undefined),
        restoreByChartUuid: vi.fn().mockResolvedValue(undefined),
    };
    const contentVerificationModel = {
        getByContent: vi.fn().mockResolvedValue(null),
    };
    const service = new SavedChartService({
        analytics,
        lightdashConfig: {
            ...lightdashConfigMock,
            softDelete: { enabled: true, retentionDays: 30 },
        },
        projectModel: {},
        savedChartModel,
        spaceModel: {},
        analyticsModel: {},
        pinnedListModel: {},
        schedulerModel: {},
        schedulerService,
        schedulerClient: {},
        slackClient: {},
        dashboardModel: {},
        catalogModel: {},
        permissionsService: {},
        googleDriveClient: {},
        userService: {},
        spacePermissionService: {
            resolveAccess: vi.fn().mockResolvedValue({
                inheritsFromOrgOrProject: true,
                access: [],
                directOnly: false,
            }),
        },
        featureFlagModel: {
            get: vi.fn().mockResolvedValue({ enabled: false }),
        },
        contentVerificationModel,
        contentAsCodeProjectSettingsModel: {
            get: vi.fn().mockResolvedValue(undefined),
        },
        contentAsCodeSnapshotModel: {
            get: vi.fn().mockResolvedValue(undefined),
        },
    } as unknown as AnyType);

    return {
        service,
        analytics,
        savedChartModel,
        schedulerService,
        contentVerificationModel,
    };
};

describe('SavedChartService delete lifecycle identifier resolution', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('permanentDelete mutates the resolved chart uuid, not a colliding slug input', async () => {
        const { service, savedChartModel } = buildService(makeChart());

        await service.permanentDelete(editor, VICTIM_CHART_UUID, {
            projectUuid: PROJECT_UUID,
        });

        expect(savedChartModel.permanentDelete).toHaveBeenCalledWith(
            ATTACKER_CHART_UUID,
            { projectUuid: PROJECT_UUID, deleted: true },
        );
    });

    it('permanentDelete resolves a non-uuid slug to the canonical chart uuid', async () => {
        const resolvedChart = makeChart({
            slug: 'my-deleted-chart',
        });
        const { service, savedChartModel } = buildService(resolvedChart);

        await service.permanentDelete(editor, 'my-deleted-chart', {
            projectUuid: PROJECT_UUID,
        });

        expect(savedChartModel.permanentDelete).toHaveBeenCalledWith(
            ATTACKER_CHART_UUID,
            { projectUuid: PROJECT_UUID, deleted: true },
        );
    });

    it('permanentDelete rejects a non-admin deleting another user deleted chart', async () => {
        const otherDeleted = makeChart({
            uuid: VICTIM_CHART_UUID,
            deletedBy: {
                userUuid: 'other-user-uuid',
                firstName: 'Other',
                lastName: 'User',
            },
        });
        const { service, savedChartModel } = buildService(otherDeleted);

        await expect(
            service.permanentDelete(editor, VICTIM_CHART_UUID, {
                projectUuid: PROJECT_UUID,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(savedChartModel.permanentDelete).not.toHaveBeenCalled();
    });

    it('permanentDelete lets an admin delete another user deleted chart by resolved uuid', async () => {
        const otherDeleted = makeChart({
            uuid: VICTIM_CHART_UUID,
            slug: 'other-deleted-chart',
            deletedBy: {
                userUuid: 'other-user-uuid',
                firstName: 'Other',
                lastName: 'User',
            },
        });
        const { service, savedChartModel } = buildService(otherDeleted);

        await service.permanentDelete(admin, 'other-deleted-chart', {
            projectUuid: PROJECT_UUID,
        });

        expect(savedChartModel.permanentDelete).toHaveBeenCalledWith(
            VICTIM_CHART_UUID,
            { projectUuid: PROJECT_UUID, deleted: true },
        );
    });

    it('restore mutates, restores schedulers, and tracks analytics for the resolved chart uuid', async () => {
        const { service, analytics, savedChartModel, schedulerService } =
            buildService(makeChart());

        await service.restore(editor, VICTIM_CHART_UUID, {
            projectUuid: PROJECT_UUID,
        });

        expect(savedChartModel.restore).toHaveBeenCalledWith(
            ATTACKER_CHART_UUID,
            { projectUuid: PROJECT_UUID },
        );
        expect(schedulerService.restoreByChartUuid).toHaveBeenCalledWith(
            editor,
            ATTACKER_CHART_UUID,
            { projectUuid: PROJECT_UUID, organizationUuid: ORG_UUID },
            { bypassPermissions: true },
        );
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'saved_chart.restored',
                properties: expect.objectContaining({
                    savedQueryId: ATTACKER_CHART_UUID,
                    projectId: PROJECT_UUID,
                }),
            }),
        );
    });

    it('softDelete mutates and cascades schedulers using the resolved chart uuid', async () => {
        const resolvedChart = makeChart({
            deletedAt: undefined,
            deletedBy: undefined,
        });
        const { service, savedChartModel, schedulerService } =
            buildService(resolvedChart);

        await service.softDelete(editor, VICTIM_CHART_UUID, {
            projectUuid: PROJECT_UUID,
        });

        expect(savedChartModel.softDelete).toHaveBeenCalledWith(
            ATTACKER_CHART_UUID,
            editor.userUuid,
            { projectUuid: PROJECT_UUID },
        );
        expect(schedulerService.softDeleteByChartUuid).toHaveBeenCalledWith(
            editor,
            ATTACKER_CHART_UUID,
            { projectUuid: PROJECT_UUID, organizationUuid: ORG_UUID },
            { bypassPermissions: true },
        );
    });
});
