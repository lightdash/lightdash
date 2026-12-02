import { Ability } from '@casl/ability';
import {
    ContentAsCodeType,
    FilterOperator,
    NotificationFrequency,
    OrganizationMemberRole,
    PossibleAbilities,
    PromotionAction,
    SchedulerFormat,
    ThresholdOperator,
    type AlertAsCode,
    type DashboardDAO,
    type DashboardFilterRule,
    type DashboardParameterControl,
    type Filters,
    type FiltersInput,
    type GoogleSheetsSyncAsCode,
    type ScheduledDeliveryAsCode,
    type SchedulerAndTargets,
    type SessionUser,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { CoderService } from './CoderService';
import { getDashboardScheduledDeliveryFiltersWithTileUuids } from './scheduledContent';

const projectUuid = 'project-uuid';
const organizationUuid = 'organization-uuid';
const chartUuid = 'chart-uuid';
const dashboardUuid = 'dashboard-uuid';

const user: SessionUser = {
    userUuid: 'uploader-uuid',
    email: 'uploader@example.com',
    firstName: 'Code',
    lastName: 'Uploader',
    organizationUuid,
    organizationName: 'Test organization',
    organizationCreatedAt: new Date(),
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    timezone: null,
    isSetupComplete: true,
    userId: 0,
    role: OrganizationMemberRole.ADMIN,
    isActive: true,
    abilityRules: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ability: new Ability<PossibleAbilities>([
        {
            action: ['view', 'manage'],
            subject: 'ContentAsCode',
            conditions: { projectUuid, organizationUuid },
        },
        {
            action: 'manage',
            subject: 'ScheduledDeliveries',
            conditions: { projectUuid, organizationUuid },
        },
        {
            action: 'manage',
            subject: 'GoogleSheets',
            conditions: { projectUuid, organizationUuid },
        },
    ]),
};

const scheduler: SchedulerAndTargets = {
    schedulerUuid: 'scheduler-uuid',
    slug: 'weekly-orders',
    name: 'Weekly orders',
    message: 'Here are the orders',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    createdBy: 'original-owner-uuid',
    createdByName: 'Original owner',
    format: SchedulerFormat.CSV,
    cron: '0 9 * * 1',
    timezone: 'Europe/Madrid',
    savedChartUuid: chartUuid,
    savedChartName: 'Orders',
    dashboardUuid: null,
    dashboardName: null,
    savedSqlUuid: null,
    savedSqlName: null,
    appUuid: null,
    appName: null,
    options: { formatted: true, limit: 'table' },
    filters: undefined,
    parameters: undefined,
    enabled: true,
    includeLinks: true,
    plainTextEmail: false,
    useCachedResults: false,
    targets: [
        {
            schedulerEmailTargetUuid: 'email-target-uuid',
            schedulerUuid: 'scheduler-uuid',
            recipient: 'data@example.com',
            createdAt: new Date('2026-01-01T00:00:00Z'),
            updatedAt: new Date('2026-01-01T00:00:00Z'),
        },
    ],
};

const delivery: ScheduledDeliveryAsCode = {
    contentType: ContentAsCodeType.SCHEDULED_DELIVERY,
    version: 1,
    slug: 'weekly-orders',
    name: 'Weekly orders',
    message: 'Here are the orders',
    cron: '0 9 * * 1',
    timezone: 'Europe/Madrid',
    enabled: true,
    includeLinks: true,
    plainTextEmail: false,
    useCachedResults: false,
    targets: [{ type: 'email', recipient: 'data@example.com' }],
    resource: { type: 'chart', slug: 'orders' },
    format: SchedulerFormat.CSV,
    options: { formatted: true, limit: 'table' },
    filters: null,
    parameters: null,
    customViewportWidth: null,
    selectedTabs: null,
};

const alertScheduler: SchedulerAndTargets = {
    ...scheduler,
    schedulerUuid: 'alert-scheduler-uuid',
    slug: 'revenue-alert',
    name: 'Revenue alert',
    message: undefined,
    format: SchedulerFormat.IMAGE,
    options: { withPdf: false },
    thresholds: [
        {
            fieldId: 'orders_total_revenue',
            operator: ThresholdOperator.GREATER_THAN,
            value: 1000,
        },
    ],
    notificationFrequency: NotificationFrequency.ONCE,
};

const alert: AlertAsCode = {
    contentType: ContentAsCodeType.ALERT,
    version: 1,
    slug: 'revenue-alert',
    name: 'Revenue alert',
    message: null,
    cron: '0 9 * * 1',
    timezone: 'Europe/Madrid',
    enabled: true,
    includeLinks: true,
    plainTextEmail: false,
    useCachedResults: false,
    targets: [{ type: 'email', recipient: 'data@example.com' }],
    resource: { type: 'chart', slug: 'orders' },
    thresholds: [
        {
            fieldId: 'orders_total_revenue',
            operator: ThresholdOperator.GREATER_THAN,
            value: 1000,
        },
    ],
    notificationFrequency: NotificationFrequency.ONCE,
    filters: null,
    parameters: null,
};

const googleSheetsScheduler: SchedulerAndTargets = {
    ...scheduler,
    schedulerUuid: 'google-sheets-scheduler-uuid',
    slug: 'orders-sheet',
    name: 'Orders sheet',
    message: undefined,
    format: SchedulerFormat.GSHEETS,
    options: {
        gdriveId: 'spreadsheet-id',
        gdriveName: 'Orders',
        gdriveOrganizationName: 'Test organization',
        url: 'https://docs.google.com/spreadsheets/d/spreadsheet-id/edit',
        tabName: 'Orders data',
    },
    includeLinks: false,
    plainTextEmail: false,
    useCachedResults: false,
    targets: [],
};

const googleSheetsSync: GoogleSheetsSyncAsCode = {
    contentType: ContentAsCodeType.GOOGLE_SHEETS_SYNC,
    version: 1,
    slug: 'orders-sheet',
    name: 'Orders sheet',
    message: null,
    cron: '0 9 * * 1',
    timezone: 'Europe/Madrid',
    enabled: true,
    includeLinks: false,
    plainTextEmail: false,
    useCachedResults: false,
    destination: {
        spreadsheetId: 'spreadsheet-id',
        spreadsheetName: 'Orders',
        organizationName: 'Test organization',
        url: 'https://docs.google.com/spreadsheets/d/spreadsheet-id/edit',
        tabName: 'Orders data',
    },
    resource: { type: 'chart', slug: 'orders' },
    filters: null,
    parameters: null,
    customViewportWidth: null,
    selectedTabs: null,
};

const dashboardGoogleSheetsScheduler: SchedulerAndTargets = {
    ...googleSheetsScheduler,
    schedulerUuid: 'dashboard-google-sheets-scheduler-uuid',
    slug: 'dashboard-sheet',
    name: 'Dashboard sheet',
    savedChartUuid: null,
    savedChartName: null,
    dashboardUuid,
    dashboardName: 'Orders dashboard',
    filters: undefined,
    customViewportWidth: undefined,
    selectedTabs: null,
};

const dashboardGoogleSheetsSync: GoogleSheetsSyncAsCode = {
    ...googleSheetsSync,
    slug: 'dashboard-sheet',
    name: 'Dashboard sheet',
    resource: { type: 'dashboard', slug: 'orders-dashboard' },
    filters: null,
    customViewportWidth: null,
    selectedTabs: null,
};

const parameterControls: DashboardParameterControl[] = [
    {
        id: 'region-control-id',
        label: 'Region',
        value: 'EMEA',
        valueType: { type: 'string', multiple: false },
        parameters: { region: 'all' },
    },
    {
        id: 'currency-control-id',
        label: null,
        value: null,
        valueType: { type: 'string', multiple: false },
        parameters: { currency: 'all' },
    },
];

const dashboardDeliveryScheduler: SchedulerAndTargets = {
    ...scheduler,
    savedChartUuid: null,
    savedChartName: null,
    dashboardUuid,
    dashboardName: 'Orders dashboard',
    filters: undefined,
    customViewportWidth: undefined,
    selectedTabs: null,
};

const dashboardDelivery: ScheduledDeliveryAsCode = {
    ...delivery,
    resource: { type: 'dashboard', slug: 'orders-dashboard' },
    filters: null,
    customViewportWidth: null,
    selectedTabs: null,
};

const runtimeFilters: Filters = {
    dimensions: {
        id: 'runtime-group-id',
        or: [
            {
                id: 'runtime-rule-id',
                operator: FilterOperator.EQUALS,
                target: { fieldId: 'payments_payment_method' },
                values: ['credit_card'],
            },
        ],
    },
};

const portableFilters: FiltersInput = {
    dimensions: {
        or: [
            {
                operator: FilterOperator.EQUALS,
                target: { fieldId: 'payments_payment_method' },
                values: ['credit_card'],
            },
        ],
    },
};

const buildService = ({
    existing = null,
    schedulers = [scheduler],
    dashboardConfig = undefined,
    controlsEnabled = true,
}: {
    existing?: SchedulerAndTargets | null;
    schedulers?: SchedulerAndTargets[];
    dashboardConfig?: DashboardDAO['config'];
    controlsEnabled?: boolean;
} = {}) => {
    const schedulerModel = {
        getSchedulerForProject: vi.fn(async () => schedulers),
        findSchedulerByProjectSlug: vi.fn(async () => existing),
    };
    const schedulerService = {
        updateScheduler: vi.fn(async () => scheduler),
        setSchedulerEnabled: vi.fn(async () => scheduler),
    };
    const savedChartService = {
        createScheduler: vi.fn(async () => scheduler),
    };
    const dashboardService = {
        createScheduler: vi.fn(async () => dashboardGoogleSheetsScheduler),
        areDashboardControlsEnabled: vi.fn(async () => controlsEnabled),
    };

    const service = new CoderService({
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        directAccessService: {} as never,
        lightdashConfig: lightdashConfigMock,
        analytics: analyticsMock,
        projectModel: {
            getSummary: vi.fn(async () => ({
                projectUuid,
                organizationUuid,
            })),
        } as never,
        savedChartModel: {
            getSummary: vi.fn(async () => ({
                uuid: chartUuid,
                slug: 'orders',
            })),
            find: vi.fn(async () => [{ uuid: chartUuid, slug: 'orders' }]),
        } as never,
        savedSqlModel: {} as never,
        appModel: {} as never,
        dashboardModel: {
            find: vi.fn(async () => [
                { uuid: dashboardUuid, slug: 'orders-dashboard' },
            ]),
            getByIdOrSlug: vi.fn(async () => ({
                uuid: dashboardUuid,
                slug: 'orders-dashboard',
                tabs: [],
                tiles: [],
                config: dashboardConfig,
            })),
        } as never,
        spaceModel: {} as never,
        schedulerModel: schedulerModel as never,
        schedulerService: schedulerService as never,
        savedChartService: savedChartService as never,
        dashboardService: dashboardService as never,
        schedulerClient: {} as never,
        promoteService: {} as never,
        spacePermissionService: {} as never,
        contentAsCodeSnapshotModel: { upsert: vi.fn() } as never,
        contentAsCodeProjectSettingsModel: { upsert: vi.fn() } as never,
        contentVerificationModel: {} as never,
        groupsModel: {} as never,
        organizationMemberProfileModel: {} as never,
        userModel: {} as never,
        warehouseConnectionModel: {} as never,
        composerChartModel: {} as never,
        composerChartService: {} as never,
    });

    return {
        service,
        schedulerService,
        savedChartService,
        dashboardService,
    };
};

describe('CoderService scheduled deliveries as code', () => {
    it('round-trips dashboard tab UUIDs through portable slugs', () => {
        const dashboard = {
            tabs: [
                { uuid: 'overview-uuid', name: 'Overview', order: 0 },
                {
                    uuid: 'revenue-costs-uuid',
                    name: 'Revenue / Costs',
                    order: 1,
                },
                {
                    uuid: 'revenue-costs-duplicate-uuid',
                    name: 'Revenue - Costs',
                    order: 2,
                },
            ],
        };

        expect(
            CoderService.getDashboardTabSlug(dashboard, 'overview-uuid'),
        ).toBe('overview');
        expect(
            CoderService.getDashboardTabSlug(dashboard, 'revenue-costs-uuid'),
        ).toBe('revenue-costs-1');
        expect(
            CoderService.getDashboardTabSlug(
                dashboard,
                'revenue-costs-duplicate-uuid',
            ),
        ).toBe('revenue-costs-2');
        expect(
            CoderService.getDashboardTabUuid(dashboard, 'revenue-costs-2'),
        ).toBe('revenue-costs-duplicate-uuid');
        expect(
            CoderService.getDashboardTabUuid(dashboard, 'overview-uuid'),
        ).toBe('overview-uuid');
    });

    it('exports a chart delivery by content slug without its owner', async () => {
        const { service } = buildService();

        const result = await service.getScheduledDeliveries(user, projectUuid);

        expect(result.skipped).toEqual([]);
        expect(result.scheduledDeliveries).toHaveLength(1);
        expect(result.scheduledDeliveries[0]).toMatchObject({
            slug: 'weekly-orders',
            resource: { type: 'chart', slug: 'orders' },
            targets: [{ type: 'email', recipient: 'data@example.com' }],
        });
        expect(result.scheduledDeliveries[0]).not.toHaveProperty('createdBy');
        expect(result.scheduledDeliveries[0]).not.toHaveProperty(
            'parameterControlValues',
        );
    });

    it("exports a dashboard delivery's values by control slug, without removed controls", async () => {
        const { service } = buildService({
            schedulers: [
                {
                    ...dashboardDeliveryScheduler,
                    parameterControlValues: {
                        'region-control-id': 'APAC',
                        'currency-control-id': 'USD',
                        'removed-control-id': 'stale',
                    },
                },
            ],
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        const result = await service.getScheduledDeliveries(user, projectUuid);

        expect(result.scheduledDeliveries[0]).toMatchObject({
            parameterControlValues: { region: 'APAC', currency: 'USD' },
        });
        const [exported] = result.scheduledDeliveries;
        expect(
            Object.keys(
                'parameterControlValues' in exported
                    ? (exported.parameterControlValues ?? {})
                    : {},
            ),
        ).toEqual(['region', 'currency']);
    });

    it('omits per-control values from delivery and sync files when controls are off, and re-uploading one changes nothing', async () => {
        const values = { 'region-control-id': 'APAC' };
        const { service, schedulerService } = buildService({
            schedulers: [
                {
                    ...dashboardDeliveryScheduler,
                    parameterControlValues: values,
                },
                {
                    ...dashboardGoogleSheetsScheduler,
                    parameterControlValues: values,
                },
            ],
            existing: {
                ...dashboardDeliveryScheduler,
                parameterControlValues: values,
            },
            dashboardConfig: { isDateZoomDisabled: false, parameterControls },
            controlsEnabled: false,
        });

        const deliveries = await service.getScheduledDeliveries(
            user,
            projectUuid,
        );
        const syncs = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.GOOGLE_SHEETS_SYNC,
        );

        expect(deliveries.scheduledDeliveries).toHaveLength(1);
        expect(deliveries.scheduledDeliveries[0]).not.toHaveProperty(
            'parameterControlValues',
        );
        expect(syncs.googleSheetsSyncs).toHaveLength(1);
        expect(syncs.googleSheetsSyncs[0]).not.toHaveProperty(
            'parameterControlValues',
        );
        expect(
            await service.upsertScheduledDelivery(
                user,
                projectUuid,
                dashboardDelivery.slug,
                deliveries.scheduledDeliveries[0],
            ),
        ).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('keeps stored per-control values when controls are off for the uploader', async () => {
        const values = { 'region-control-id': 'APAC' };
        const build = () =>
            buildService({
                existing: {
                    ...dashboardDeliveryScheduler,
                    parameterControlValues: values,
                },
                dashboardConfig: {
                    isDateZoomDisabled: false,
                    parameterControls,
                },
                controlsEnabled: false,
            });

        const edited = build();
        await edited.service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            { ...dashboardDelivery, cron: '0 7 * * 2' },
        );
        expect(edited.schedulerService.updateScheduler).toHaveBeenCalledWith(
            user,
            dashboardDeliveryScheduler.schedulerUuid,
            expect.objectContaining({
                cron: '0 7 * * 2',
                parameterControlValues: values,
            }),
        );

        const withValues = build();
        expect(
            await withValues.service.upsertScheduledDelivery(
                user,
                projectUuid,
                dashboardDelivery.slug,
                {
                    ...dashboardDelivery,
                    parameterControlValues: { region: 'LATAM' },
                } as ScheduledDeliveryAsCode,
            ),
        ).toEqual({ action: PromotionAction.NO_CHANGES });
    });

    it.each([
        ['no stored values', undefined],
        ['only values of removed controls', { 'removed-control-id': 'stale' }],
    ])(
        'omits the per-control values from the file with %s',
        async (_name, parameterControlValues) => {
            const { service } = buildService({
                schedulers: [
                    { ...dashboardDeliveryScheduler, parameterControlValues },
                ],
                dashboardConfig: {
                    parameterControls,
                } as DashboardDAO['config'],
            });

            const result = await service.getScheduledDeliveries(
                user,
                projectUuid,
            );

            expect(result.scheduledDeliveries).toHaveLength(1);
            expect(result.scheduledDeliveries[0]).not.toHaveProperty(
                'parameterControlValues',
            );
        },
    );

    it("resolves a file's control slugs to the dashboard's control ids on upload, dropping a null entry", async () => {
        const { service, dashboardService } = buildService({
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        await service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            {
                ...dashboardDelivery,
                parameterControlValues: { region: 'APAC', currency: null },
            } as unknown as ScheduledDeliveryAsCode,
        );

        expect(dashboardService.createScheduler).toHaveBeenCalledWith(
            user,
            dashboardUuid,
            expect.objectContaining({
                parameterControlValues: { 'region-control-id': 'APAC' },
            }),
        );
    });

    it('stores no per-control values from a file with only null entries', async () => {
        const { service, dashboardService } = buildService({
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        await service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            {
                ...dashboardDelivery,
                parameterControlValues: { currency: null },
            } as unknown as ScheduledDeliveryAsCode,
        );

        expect(dashboardService.createScheduler).toHaveBeenCalledWith(
            user,
            dashboardUuid,
            expect.not.objectContaining({
                parameterControlValues: expect.anything(),
            }),
        );
    });

    it('rejects a control slug the dashboard does not have', async () => {
        const { service, dashboardService } = buildService({
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        await expect(
            service.upsertScheduledDelivery(
                user,
                projectUuid,
                dashboardDelivery.slug,
                {
                    ...dashboardDelivery,
                    parameterControlValues: { segment: 'B2B' },
                } as ScheduledDeliveryAsCode,
            ),
        ).rejects.toThrow(
            "Dashboard parameter control 'segment' referenced by scheduled delivery was not found on dashboard 'orders-dashboard'. Valid controls: region, currency",
        );
        expect(dashboardService.createScheduler).not.toHaveBeenCalled();
    });

    it.each([[[]], [null], ['']])(
        'rejects an unknown control slug even when its value is empty (%j)',
        async (empty) => {
            const { service, dashboardService } = buildService({
                dashboardConfig: {
                    isDateZoomDisabled: false,
                    parameterControls,
                },
            });

            await expect(
                service.upsertScheduledDelivery(
                    user,
                    projectUuid,
                    dashboardDelivery.slug,
                    {
                        ...dashboardDelivery,
                        parameterControlValues: { typo: empty },
                    } as unknown as ScheduledDeliveryAsCode,
                ),
            ).rejects.toThrow(
                "Dashboard parameter control 'typo' referenced by scheduled delivery was not found on dashboard 'orders-dashboard'. Valid controls: region, currency",
            );
            expect(dashboardService.createScheduler).not.toHaveBeenCalled();
        },
    );

    it('does not update a delivery from a file whose per-control values are all empty', async () => {
        const { service, schedulerService } = buildService({
            existing: dashboardDeliveryScheduler,
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            {
                ...dashboardDelivery,
                parameterControlValues: { region: [], currency: null },
            } as unknown as ScheduledDeliveryAsCode,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('rejects an unknown control slug on an otherwise unchanged delivery', async () => {
        const { service, schedulerService } = buildService({
            existing: dashboardDeliveryScheduler,
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        await expect(
            service.upsertScheduledDelivery(
                user,
                projectUuid,
                dashboardDelivery.slug,
                {
                    ...dashboardDelivery,
                    parameterControlValues: { typo: null },
                } as unknown as ScheduledDeliveryAsCode,
            ),
        ).rejects.toThrow("Dashboard parameter control 'typo'");
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('says when the dashboard has no parameter controls for a file slug', async () => {
        const { service } = buildService();

        await expect(
            service.upsertScheduledDelivery(
                user,
                projectUuid,
                dashboardDelivery.slug,
                {
                    ...dashboardDelivery,
                    parameterControlValues: { region: 'APAC' },
                } as ScheduledDeliveryAsCode,
            ),
        ).rejects.toThrow(
            "Dashboard parameter control 'region' referenced by scheduled delivery was not found on dashboard 'orders-dashboard'. This dashboard has no parameter controls",
        );
    });

    it('uploads a dashboard delivery without per-control values as before', async () => {
        const { service, dashboardService } = buildService({
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        await service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            dashboardDelivery,
        );

        const [[, , input]] = dashboardService.createScheduler.mock
            .calls as unknown as [[unknown, unknown, Record<string, unknown>]];
        expect(input.parameterControlValues).toBeUndefined();
    });

    it('treats an empty per-control map in a file as no values', async () => {
        const { service, schedulerService, dashboardService } = buildService({
            existing: dashboardDeliveryScheduler,
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });
        const emptyValuesDelivery = {
            ...dashboardDelivery,
            parameterControlValues: {},
        } as ScheduledDeliveryAsCode;

        expect(
            await service.upsertScheduledDelivery(
                user,
                projectUuid,
                dashboardDelivery.slug,
                emptyValuesDelivery,
            ),
        ).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();

        const created = buildService({
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });
        await created.service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            emptyValuesDelivery,
        );
        const [[, , input]] = created.dashboardService.createScheduler.mock
            .calls as unknown as [[unknown, unknown, Record<string, unknown>]];
        expect(input.parameterControlValues).toBeUndefined();
        expect(dashboardService.createScheduler).not.toHaveBeenCalled();
    });

    it('does not reschedule a dashboard delivery with unchanged per-control values', async () => {
        const { service, schedulerService } = buildService({
            existing: {
                ...dashboardDeliveryScheduler,
                parameterControlValues: { 'region-control-id': 'APAC' },
            },
            dashboardConfig: {
                isDateZoomDisabled: false,
                parameterControls,
            },
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardDelivery.slug,
            {
                ...dashboardDelivery,
                parameterControlValues: { region: 'APAC' },
            } as ScheduledDeliveryAsCode,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('exports a delivery without targets so they can be added as code', async () => {
        const { service } = buildService({
            schedulers: [{ ...scheduler, targets: [] }],
        });

        const result = await service.getScheduledDeliveries(user, projectUuid);

        expect(result.skipped).toEqual([]);
        expect(result.scheduledDeliveries[0]).toMatchObject({ targets: [] });
    });

    it('makes the uploader the owner when creating a delivery', async () => {
        const { service, savedChartService } = buildService();

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            delivery,
        );

        expect(result).toEqual({ action: PromotionAction.CREATE });
        expect(savedChartService.createScheduler).toHaveBeenCalledWith(
            user,
            chartUuid,
            expect.not.objectContaining({ createdBy: expect.anything() }),
        );
    });

    it('preserves the existing owner when updating a delivery', async () => {
        const { service, schedulerService } = buildService({
            existing: scheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            { ...delivery, name: 'Renamed weekly orders' },
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(schedulerService.updateScheduler).toHaveBeenCalledWith(
            user,
            scheduler.schedulerUuid,
            expect.not.objectContaining({ createdBy: expect.anything() }),
        );
    });

    it('rejects a project-scoped slug already used by another resource', async () => {
        const dashboardScheduler: SchedulerAndTargets = {
            ...scheduler,
            savedChartUuid: null,
            savedChartName: null,
            dashboardUuid: 'dashboard-uuid',
            dashboardName: 'Orders dashboard',
            filters: undefined,
            customViewportWidth: undefined,
            selectedTabs: null,
        };
        const { service, schedulerService } = buildService({
            existing: dashboardScheduler,
        });

        await expect(
            service.upsertScheduledDelivery(
                user,
                projectUuid,
                delivery.slug,
                delivery,
            ),
        ).rejects.toThrow(
            "Scheduled delivery slug 'weekly-orders' is already used by another resource in this project",
        );
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('does not reschedule an unchanged delivery', async () => {
        const { service, schedulerService } = buildService({
            existing: scheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            delivery,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it.each([
        ['delivery', () => scheduler, () => delivery],
        ['alert', () => alertScheduler, () => alert],
        ['sync', () => googleSheetsScheduler, () => googleSheetsSync],
    ] as const)(
        'does not update a %s from a file written before the optional settings',
        async (_name, getExisting, getContent) => {
            const { service, schedulerService } = buildService({
                existing: getExisting(),
            });
            const {
                plainTextEmail: _plainTextEmail,
                useCachedResults: _useCachedResults,
                ...legacyContent
            } = getContent();

            const result = await service.upsertScheduledDelivery(
                user,
                projectUuid,
                legacyContent.slug,
                legacyContent,
            );

            expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
            expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
        },
    );

    it('still updates a delivery when a file changes useCachedResults', async () => {
        const { service, schedulerService } = buildService({
            existing: scheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            { ...delivery, useCachedResults: true },
        );

        expect(result.action).toBe(PromotionAction.UPDATE);
        expect(schedulerService.updateScheduler).toHaveBeenCalledOnce();
    });

    it('ignores generated filter IDs when detecting delivery changes', async () => {
        const { service, schedulerService } = buildService({
            existing: { ...scheduler, filters: runtimeFilters },
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            { ...delivery, filters: portableFilters },
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('ignores target order and YAML key order when detecting changes', async () => {
        const slackTarget = {
            schedulerSlackTargetUuid: 'slack-target-uuid',
            schedulerUuid: 'scheduler-uuid',
            channel: 'slack-channel',
            createdAt: new Date('2026-01-01T00:00:00Z'),
            updatedAt: new Date('2026-01-01T00:00:00Z'),
        };
        const schedulerWithMixedTargets: SchedulerAndTargets = {
            ...scheduler,
            targets: [slackTarget, ...scheduler.targets],
        };
        const deliveryWithYamlOrderedTargets: ScheduledDeliveryAsCode = {
            ...delivery,
            targets: [
                { recipient: 'data@example.com', type: 'email' },
                { channel: 'slack-channel', type: 'slack' },
            ],
        };
        const { service, schedulerService } = buildService({
            existing: schedulerWithMixedTargets,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            deliveryWithYamlOrderedTargets,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('updates an unchanged delivery when forced', async () => {
        const { service, schedulerService } = buildService({
            existing: scheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            delivery.slug,
            delivery,
            true,
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(schedulerService.updateScheduler).toHaveBeenCalledOnce();
    });
});

describe('dashboard scheduled delivery filter ids', () => {
    const status = { fieldId: 'orders_status', tableName: 'orders' };
    const amount = { fieldId: 'orders_amount', tableName: 'orders' };
    const dashboard = {
        tiles: [],
        filters: {
            dimensions: [
                { id: 'status-id', target: status },
                { id: 'amount-id', target: amount },
            ],
        },
    } as unknown as DashboardDAO;
    const upload = (targets: (typeof status)[]) =>
        (
            getDashboardScheduledDeliveryFiltersWithTileUuids(
                dashboard,
                targets.map(
                    (target) =>
                        ({
                            target,
                            operator: FilterOperator.EQUALS,
                            values: ['x'],
                        }) as Omit<DashboardFilterRule, 'id'>,
                ),
            ) ?? []
        ).map(({ id }) => id);

    it("carries the delivery's dashboard filter id on matching overrides", () => {
        expect(upload([amount, status])).toEqual(['amount-id', 'status-id']);
    });

    it('mints ids for new or ambiguous overrides', () => {
        const ids = upload([
            status,
            status,
            { fieldId: 'orders_date', tableName: 'orders' },
        ]);
        expect(new Set(ids).size).toBe(3);
        expect(ids).not.toContain('status-id');
        expect(ids).not.toContain('amount-id');
    });

    it('carries no ids from a dashboard without that filter', () => {
        const ids = getDashboardScheduledDeliveryFiltersWithTileUuids(
            {
                tiles: [],
                filters: { dimensions: [{ id: 'amount-id', target: amount }] },
            } as unknown as DashboardDAO,
            [{ target: status, operator: FilterOperator.EQUALS }] as Omit<
                DashboardFilterRule,
                'id'
            >[],
        );
        expect(ids?.[0].id).not.toBe('amount-id');
    });

    it('keeps the remaining id when an override is removed', () => {
        expect(upload([amount])).toEqual(['amount-id']);
    });
});

describe('CoderService alerts as code', () => {
    it('exports alerts separately from scheduled deliveries', async () => {
        const { service } = buildService({ schedulers: [alertScheduler] });

        const alerts = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.ALERT,
        );
        const deliveries = await service.getScheduledDeliveries(
            user,
            projectUuid,
        );

        expect(alerts.skipped).toEqual([]);
        expect(alerts.alerts).toHaveLength(1);
        expect(alerts.alerts[0]).toMatchObject(alert);
        expect(deliveries).toEqual({ scheduledDeliveries: [], skipped: [] });
    });

    it('exports an alert without targets so they can be added as code', async () => {
        const { service } = buildService({
            schedulers: [{ ...alertScheduler, targets: [] }],
        });

        const result = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.ALERT,
        );

        expect(result.skipped).toEqual([]);
        expect(result.alerts[0]).toMatchObject({ targets: [] });
    });

    it('updates a targetless alert when a target is added as code', async () => {
        const { service, schedulerService } = buildService({
            existing: { ...alertScheduler, targets: [] },
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            alert.slug,
            alert,
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(schedulerService.updateScheduler).toHaveBeenCalledWith(
            user,
            alertScheduler.schedulerUuid,
            expect.objectContaining({
                targets: [{ recipient: 'data@example.com' }],
            }),
        );
    });

    it('creates an alert with scheduler implementation details', async () => {
        const { service, savedChartService } = buildService();

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            alert.slug,
            alert,
        );

        expect(result).toEqual({ action: PromotionAction.CREATE });
        expect(savedChartService.createScheduler).toHaveBeenCalledWith(
            user,
            chartUuid,
            expect.objectContaining({
                format: SchedulerFormat.IMAGE,
                options: { withPdf: false },
                thresholds: alert.thresholds,
                notificationFrequency: NotificationFrequency.ONCE,
            }),
        );
    });

    it('does not reschedule an unchanged alert', async () => {
        const { service, schedulerService } = buildService({
            existing: alertScheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            alert.slug,
            alert,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('exports portable filters and ignores their generated IDs', async () => {
        const alertWithFilters = { ...alert, filters: portableFilters };
        const schedulerWithFilters = {
            ...alertScheduler,
            filters: runtimeFilters,
        };
        const { service, schedulerService } = buildService({
            existing: schedulerWithFilters,
            schedulers: [schedulerWithFilters],
        });

        const exported = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.ALERT,
        );
        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            alert.slug,
            alertWithFilters,
        );

        expect(exported.alerts[0].filters).toEqual(portableFilters);
        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });
});

describe('CoderService Google Sheets syncs as code', () => {
    it('exports Google Sheets syncs separately from deliveries and alerts', async () => {
        const { service } = buildService({
            schedulers: [googleSheetsScheduler],
        });

        const googleSheets = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.GOOGLE_SHEETS_SYNC,
        );
        const deliveries = await service.getScheduledDeliveries(
            user,
            projectUuid,
        );
        const alerts = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.ALERT,
        );

        expect(googleSheets.skipped).toEqual([]);
        expect(googleSheets.googleSheetsSyncs).toHaveLength(1);
        expect(googleSheets.googleSheetsSyncs[0]).toMatchObject(
            googleSheetsSync,
        );
        expect(deliveries).toEqual({ scheduledDeliveries: [], skipped: [] });
        expect(alerts).toEqual({ alerts: [], skipped: [] });
    });

    it('reports unsupported SQL syncs without mixing them into other domains', async () => {
        const sqlSync: SchedulerAndTargets = {
            ...googleSheetsScheduler,
            savedChartUuid: null,
            savedChartName: null,
            savedSqlUuid: 'saved-sql-uuid',
            savedSqlName: 'Saved SQL',
        };
        const { service } = buildService({ schedulers: [sqlSync] });

        const result = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.GOOGLE_SHEETS_SYNC,
        );

        expect(result.googleSheetsSyncs).toEqual([]);
        expect(result.skipped).toEqual([
            {
                name: sqlSync.name,
                reason: 'Google Sheets sync as code supports chart and dashboard resources',
            },
        ]);
    });

    it('creates a sync without requiring Google Sheets validation', async () => {
        const { service, savedChartService } = buildService();

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            googleSheetsSync.slug,
            googleSheetsSync,
        );

        expect(result).toEqual({ action: PromotionAction.CREATE });
        expect(savedChartService.createScheduler).toHaveBeenCalledWith(
            user,
            chartUuid,
            expect.objectContaining({
                format: SchedulerFormat.GSHEETS,
                options: {
                    gdriveId: 'spreadsheet-id',
                    gdriveName: 'Orders',
                    gdriveOrganizationName: 'Test organization',
                    url: 'https://docs.google.com/spreadsheets/d/spreadsheet-id/edit',
                    tabName: 'Orders data',
                },
                targets: [],
            }),
            { validateGoogleSheet: false },
        );
    });

    it('round-trips dashboard syncs through dashboard slugs', async () => {
        const { service, dashboardService } = buildService({
            schedulers: [dashboardGoogleSheetsScheduler],
        });

        const exported = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.GOOGLE_SHEETS_SYNC,
        );
        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            dashboardGoogleSheetsSync.slug,
            dashboardGoogleSheetsSync,
        );

        expect(exported.googleSheetsSyncs[0]).toMatchObject(
            dashboardGoogleSheetsSync,
        );
        expect(result).toEqual({ action: PromotionAction.CREATE });
        expect(dashboardService.createScheduler).toHaveBeenCalledWith(
            user,
            dashboardUuid,
            expect.objectContaining({
                format: SchedulerFormat.GSHEETS,
                targets: [],
            }),
        );
    });

    it("round-trips a dashboard sync's per-control values through control slugs", async () => {
        const dashboardConfig = {
            isDateZoomDisabled: false,
            parameterControls,
        };
        const syncWithValues = {
            ...dashboardGoogleSheetsSync,
            parameterControlValues: { region: 'APAC' },
        } as GoogleSheetsSyncAsCode;
        const stored = {
            ...dashboardGoogleSheetsScheduler,
            parameterControlValues: {
                'region-control-id': 'APAC',
                'removed-control-id': 'stale',
            },
        };
        const { service, dashboardService } = buildService({
            schedulers: [stored],
            dashboardConfig,
        });

        const exported = await service.getScheduledDeliveries(
            user,
            projectUuid,
            undefined,
            ContentAsCodeType.GOOGLE_SHEETS_SYNC,
        );
        await service.upsertScheduledDelivery(
            user,
            projectUuid,
            syncWithValues.slug,
            syncWithValues,
        );

        expect(exported.googleSheetsSyncs[0]).toMatchObject({
            parameterControlValues: { region: 'APAC' },
        });
        expect(dashboardService.createScheduler).toHaveBeenCalledWith(
            user,
            dashboardUuid,
            expect.objectContaining({
                parameterControlValues: { 'region-control-id': 'APAC' },
            }),
        );

        const unchanged = buildService({ existing: stored, dashboardConfig });
        expect(
            await unchanged.service.upsertScheduledDelivery(
                user,
                projectUuid,
                syncWithValues.slug,
                syncWithValues,
            ),
        ).toEqual({ action: PromotionAction.NO_CHANGES });
    });

    it('does not reschedule an unchanged sync', async () => {
        const { service, schedulerService } = buildService({
            existing: googleSheetsScheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            googleSheetsSync.slug,
            googleSheetsSync,
        );

        expect(result).toEqual({ action: PromotionAction.NO_CHANGES });
        expect(schedulerService.updateScheduler).not.toHaveBeenCalled();
    });

    it('updates the destination and preserves ownership semantics', async () => {
        const { service, schedulerService } = buildService({
            existing: googleSheetsScheduler,
        });
        const updated = {
            ...googleSheetsSync,
            destination: {
                ...googleSheetsSync.destination,
                tabName: 'Updated orders',
            },
        };

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            updated.slug,
            updated,
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(schedulerService.updateScheduler).toHaveBeenCalledWith(
            user,
            googleSheetsScheduler.schedulerUuid,
            expect.objectContaining({
                options: expect.objectContaining({
                    tabName: 'Updated orders',
                }),
            }),
            { validateGoogleSheet: false },
        );
        expect(schedulerService.updateScheduler).toHaveBeenCalledWith(
            user,
            googleSheetsScheduler.schedulerUuid,
            expect.not.objectContaining({ createdBy: expect.anything() }),
            { validateGoogleSheet: false },
        );
    });

    it('forces an unchanged sync update', async () => {
        const { service, schedulerService } = buildService({
            existing: googleSheetsScheduler,
        });

        const result = await service.upsertScheduledDelivery(
            user,
            projectUuid,
            googleSheetsSync.slug,
            googleSheetsSync,
            true,
        );

        expect(result).toEqual({ action: PromotionAction.UPDATE });
        expect(schedulerService.updateScheduler).toHaveBeenCalledOnce();
    });
});
