import { Ability, RawRuleOf } from '@casl/ability';
import {
    ForbiddenError,
    OrganizationMemberRole,
    ParameterError,
    PossibleAbilities,
    SchedulerAndTargets,
    SchedulerFormat,
    SessionUser,
    SpaceMemberRole,
    ThresholdOperator,
    UnexpectedGoogleSheetsError,
    type ChartScheduler,
    type SendNowScheduler,
    type UpdateSchedulerAndTargetsWithoutId,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import EmailClient from '../../clients/EmailClient/EmailClient';
import { GoogleDriveClient } from '../../clients/Google/GoogleDriveClient';
import { SlackClient } from '../../clients/Slack/SlackClient';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { AppModel } from '../../models/AppModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { JobModel } from '../../models/JobModel/JobModel';
import type { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SavedSqlModel } from '../../models/SavedSqlModel';
import { SchedulerModel } from '../../models/SchedulerModel';
import { UserModel } from '../../models/UserModel';
import { SchedulerClient } from '../../scheduler/SchedulerClient';
import { REDACTED_WEBHOOK_URL } from '../../utils/redactWebhookUrl';
import { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { UserService } from '../UserService';
import { SchedulerService } from './SchedulerService';

const projectUuid = 'projectUuid';
const organizationUuid = 'organizationUuid';
const privateSpaceUuid = 'private-space-uuid';
const savedChartUuid = 'savedChartUuid';

// An interactive_viewer can `create` ScheduledDeliveries unconditionally within
// a project, but can only `view` charts in spaces they inherit or have access to.
const interactiveViewer: SessionUser = {
    userUuid: 'userUuid',
    email: 'email',
    firstName: 'firstName',
    lastName: 'lastName',
    organizationUuid,
    organizationName: 'organizationName',
    organizationCreatedAt: new Date(),
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    timezone: null,
    isSetupComplete: true,
    userId: 0,
    role: OrganizationMemberRole.MEMBER,
    ability: new Ability<PossibleAbilities>([
        {
            subject: 'ScheduledDeliveries',
            action: ['create'],
            conditions: { projectUuid },
        },
        {
            subject: 'SavedChart',
            action: ['view'],
            conditions: { projectUuid, inheritsFromOrgOrProject: true },
        },
    ]),
    isActive: true,
    abilityRules: [],
    createdAt: new Date(),
    updatedAt: new Date(),
};

const chartSchedulerInPrivateSpace: ChartScheduler = {
    schedulerUuid: 'schedulerUuid',
    slug: 'scheduler',
    name: 'scheduler',
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'otherUserUuid',
    createdByName: 'other user',
    format: SchedulerFormat.CSV,
    cron: '0 0 * * *',
    savedChartUuid,
    savedChartName: 'chart',
    dashboardUuid: null,
    dashboardName: null,
    savedSqlUuid: null,
    savedSqlName: null,
    appUuid: null,
    appName: null,
    options: { formatted: true, limit: 'table' },
    enabled: true,
    includeLinks: true,
    plainTextEmail: false,
    useCachedResults: false,
};

const dashboardScheduler = {
    schedulerUuid: 'schedulerUuid',
    name: 'scheduler name',
    dashboardUuid: 'dashboardUuid',
    savedChartUuid: null,
    savedSqlUuid: null,
    appUuid: null,
    targets: [],
} as unknown as SchedulerAndTargets;

const dashboardSummary = {
    organizationUuid,
    projectUuid,
    spaceUuid: 'spaceUuid',
};

const schedulerModel = {
    getRunsForSchedulers: vi.fn(),
    getScheduler: vi.fn(async () => chartSchedulerInPrivateSpace),
    getSchedulerAndTargets: vi.fn(async () => dashboardScheduler),
};

const schedulerProjectModel = {
    get: vi.fn(async () => ({ schedulerTimezone: 'Europe/London' })),
    getSummary: vi.fn(async () => ({ projectUuid, organizationUuid })),
};

const savedChartModel = {
    getSummary: vi.fn(async () => ({
        organizationUuid,
        projectUuid,
        spaceUuid: privateSpaceUuid,
    })),
};

const dashboardModel = {
    getByIdOrSlug: vi.fn(async () => dashboardSummary),
    getSummaryByUuid: vi.fn(async () => dashboardSummary),
};

const savedSqlModel = {
    getByUuid: vi.fn(async () => ({
        savedSqlUuid: 'savedSqlUuid',
        organization: { organizationUuid },
        project: { projectUuid },
        space: { uuid: privateSpaceUuid },
    })),
};

const spacePermissionService = {
    resolveAccess: vi.fn(async () => ({
        organizationUuid,
        projectUuid,
        inheritsFromOrgOrProject: false,
        access: [],
        admins: [],
        directOnly: false,
    })),
};

const schedulerClient = {
    addScheduledDeliveryJob: vi.fn(async () => ({})),
};

const slackClient = {
    joinChannels: vi.fn(async () => {}),
};

const buildUser = (
    abilities: RawRuleOf<Ability<PossibleAbilities>>[],
): SessionUser =>
    ({
        userUuid: 'userUuid',
        isActive: true,
        organizationUuid,
        organizationName: 'organizationName',
        organizationCreatedAt: new Date(),
        role: OrganizationMemberRole.VIEWER,
        ability: new Ability<PossibleAbilities>(abilities),
    }) as unknown as SessionUser;

const buildService = (sendSchedulerNotice = vi.fn()) =>
    new SchedulerService({
        sendSchedulerNotice,
        lightdashConfig: lightdashConfigMock,
        analytics: analyticsMock,
        schedulerModel: schedulerModel as unknown as SchedulerModel,
        dashboardModel: dashboardModel as unknown as DashboardModel,
        savedChartModel: savedChartModel as unknown as SavedChartModel,
        savedSqlModel: savedSqlModel as unknown as SavedSqlModel,
        appModel: {} as AppModel,
        projectModel: schedulerProjectModel as unknown as ProjectModel,
        schedulerClient: schedulerClient as unknown as SchedulerClient,
        slackClient: slackClient as unknown as SlackClient,
        emailClient: {} as EmailClient,
        userModel: {} as UserModel,
        googleDriveClient: {} as GoogleDriveClient,
        userService: {} as UserService,
        jobModel: {} as JobModel,
        spacePermissionService:
            spacePermissionService as unknown as SpacePermissionService,
    });

describe('SchedulerService', () => {
    const service = buildService();

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('delivers the pause reason with a settings link when its source cannot be read', async () => {
        const send = vi.fn();
        const scheduler = {
            ...chartSchedulerInPrivateSpace,
            projectUuid,
            name: 'Sales (EU) & Ops',
            savedChartName: null,
        };
        schedulerModel.getScheduler.mockResolvedValueOnce(scheduler);
        const event = {
            type: 'paused',
            scheduledTime: '2026-11-26T12:00:00.000Z',
            reason: 'A resource required by this Google Sheets sync could not be found.',
        } as const;
        await buildService(send).deliverSchedulerNotice({
            schedulerUuid: scheduler.schedulerUuid,
            event,
            channel: 'email',
        });
        expect(savedChartModel.getSummary).not.toHaveBeenCalled();
        expect(schedulerProjectModel.getSummary).toHaveBeenCalledWith(
            projectUuid,
        );
        expect(send).toHaveBeenCalledExactlyOnceWith(
            {
                schedulerUuid: scheduler.schedulerUuid,
                ownerUuid: scheduler.createdBy,
                schedulerName: scheduler.name,
                event,
                organizationUuid,
                deliveryUrl: `${lightdashConfigMock.siteUrl}/generalSettings/projectManagement/${projectUuid}/scheduledDeliveries?needsAttention=true&nameSearch=Sales+%28EU%29+%26+Ops`,
            },
            'email',
        );
    });

    it('links a paused delivery directly to its scheduler editor', async () => {
        const send = vi.fn();
        const scheduler = { ...chartSchedulerInPrivateSpace, projectUuid };
        schedulerModel.getScheduler.mockResolvedValueOnce(scheduler);
        await buildService(send).deliverSchedulerNotice({
            schedulerUuid: scheduler.schedulerUuid,
            event: {
                type: 'deliveryPaused',
                notificationId: 'pause-id',
                reason: 'No destinations',
            },
            channel: 'inApp',
        });
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
                ownerUuid: scheduler.createdBy,
                deliveryUrl: `/projects/${projectUuid}/saved/${scheduler.savedChartUuid}/view?scheduler_uuid=${scheduler.schedulerUuid}`,
            }),
            'inApp',
        );
    });

    describe('getSingleSchedulerRuns', () => {
        const scheduler = { ...chartSchedulerInPrivateSpace, targets: [] };
        const viewer = {
            subject: 'SavedChart',
            action: 'view',
            conditions: { projectUuid },
        } as const;
        it('queries only the requested scheduler when the caller can view the chart and manage the scheduler', async () => {
            schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                scheduler,
            );
            const user = buildUser([
                viewer,
                {
                    subject: 'ScheduledDeliveries',
                    action: 'manage',
                    conditions: { projectUuid, userUuid: scheduler.createdBy },
                },
            ]);
            await service.getSingleSchedulerRuns(
                user,
                scheduler.schedulerUuid,
                { page: 2, pageSize: 5 },
            );
            expect(
                schedulerModel.getRunsForSchedulers,
            ).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    schedulers: [scheduler],
                    paginateArgs: { page: 2, pageSize: 5 },
                }),
            );
        });
        it('requires management of the scheduler owner even with chart access', async () => {
            schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                scheduler,
            );
            const user = buildUser([
                viewer,
                {
                    subject: 'ScheduledDeliveries',
                    action: 'manage',
                    conditions: { projectUuid, userUuid: 'another-owner' },
                },
            ]);
            await expect(
                service.getSingleSchedulerRuns(user, scheduler.schedulerUuid),
            ).rejects.toThrow(ForbiddenError);
            expect(schedulerModel.getRunsForSchedulers).not.toHaveBeenCalled();
        });
        it('requires access to the underlying resource', async () => {
            schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                scheduler,
            );
            const user = buildUser([
                {
                    subject: 'ScheduledDeliveries',
                    action: 'manage',
                    conditions: { projectUuid },
                },
            ]);
            await expect(
                service.getSingleSchedulerRuns(user, scheduler.schedulerUuid),
            ).rejects.toThrow(ForbiddenError);
            expect(schedulerModel.getRunsForSchedulers).not.toHaveBeenCalled();
        });
    });

    describe('getSchedulerProjectContext', () => {
        test('uses the dashboard summary lookup', async () => {
            await expect(
                service.getSchedulerProjectContext(dashboardScheduler),
            ).resolves.toEqual(dashboardSummary);

            expect(dashboardModel.getSummaryByUuid).toHaveBeenCalledWith(
                dashboardScheduler.dashboardUuid,
            );
            expect(dashboardModel.getByIdOrSlug).not.toHaveBeenCalled();
        });
    });

    describe('getSchedulerDefaultTimezoneForScheduler', () => {
        test('uses the loaded scheduler and project context', async () => {
            await expect(
                service.getSchedulerDefaultTimezoneForScheduler(
                    dashboardScheduler,
                    dashboardSummary,
                ),
            ).resolves.toBe('Europe/London');

            expect(schedulerProjectModel.get).toHaveBeenCalledWith(projectUuid);
            expect(
                schedulerModel.getSchedulerAndTargets,
            ).not.toHaveBeenCalled();
            expect(dashboardModel.getSummaryByUuid).not.toHaveBeenCalled();
        });
    });

    describe('sendSchedulerByUuid', () => {
        const userWhoCanSendPersistedScheduler = buildUser([
            { subject: 'ScheduledDeliveries', action: ['create'] },
            { subject: 'SavedChart', action: ['view'] },
        ]);

        test('should throw ForbiddenError when user cannot view the underlying resource', async () => {
            await expect(
                service.sendSchedulerByUuid(
                    interactiveViewer,
                    chartSchedulerInPrivateSpace.schedulerUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(
                schedulerClient.addScheduledDeliveryJob,
            ).not.toHaveBeenCalled();
        });

        test('executes send-now deliveries as the authenticated user', async () => {
            await service.sendSchedulerByUuid(
                userWhoCanSendPersistedScheduler,
                chartSchedulerInPrivateSpace.schedulerUuid,
            );

            expect(
                schedulerClient.addScheduledDeliveryJob,
            ).toHaveBeenCalledWith(
                expect.any(Date),
                expect.objectContaining({
                    executionUserUuid:
                        userWhoCanSendPersistedScheduler.userUuid,
                    userUuid: userWhoCanSendPersistedScheduler.userUuid,
                }),
                chartSchedulerInPrivateSpace.schedulerUuid,
            );
        });
    });

    describe('sendScheduler', () => {
        const sendNowPayload = {
            name: 'send now delivery',
            format: SchedulerFormat.CSV,
            cron: '0 0 * * *',
            options: { formatted: true, limit: 'table' },
            savedChartUuid,
            dashboardUuid: null,
            savedSqlUuid: null,
            appUuid: null,
            createdBy: 'userUuid',
            enabled: true,
            includeLinks: true,
            plainTextEmail: false,
            useCachedResults: false,
            targets: [{ recipient: 'recipient@example.com' }],
        } as unknown as SendNowScheduler;

        const userWhoCanSend = buildUser([
            { subject: 'ScheduledDeliveries', action: ['create'] },
            { subject: 'SavedChart', action: ['view'] },
            { subject: 'Dashboard', action: ['view'] },
        ]);

        test('passes sourceSchedulerUuid to the delivery job when it matches the saved scheduler resource', async () => {
            await service.sendScheduler(userWhoCanSend, {
                ...sendNowPayload,
                sourceSchedulerUuid: chartSchedulerInPrivateSpace.schedulerUuid,
            });

            expect(schedulerModel.getScheduler).toHaveBeenCalledWith(
                chartSchedulerInPrivateSpace.schedulerUuid,
            );
            expect(
                schedulerClient.addScheduledDeliveryJob,
            ).toHaveBeenCalledWith(
                expect.any(Date),
                expect.objectContaining({
                    sourceSchedulerUuid:
                        chartSchedulerInPrivateSpace.schedulerUuid,
                }),
                undefined,
            );
        });

        test('throws ParameterError when sourceSchedulerUuid belongs to a different resource', async () => {
            await expect(
                service.sendScheduler(userWhoCanSend, {
                    ...sendNowPayload,
                    savedChartUuid: null,
                    dashboardUuid: 'dashboardUuid',
                    savedSqlUuid: null,
                    appUuid: null,
                    filters: undefined,
                    selectedTabs: null,
                    sourceSchedulerUuid:
                        chartSchedulerInPrivateSpace.schedulerUuid,
                }),
            ).rejects.toThrowError(ParameterError);

            expect(
                schedulerClient.addScheduledDeliveryJob,
            ).not.toHaveBeenCalled();
        });

        test('does not look up a saved scheduler when no sourceSchedulerUuid is given', async () => {
            await service.sendScheduler(userWhoCanSend, sendNowPayload);

            expect(schedulerModel.getScheduler).not.toHaveBeenCalled();
            expect(
                schedulerClient.addScheduledDeliveryJob,
            ).toHaveBeenCalledWith(
                expect.any(Date),
                expect.not.objectContaining({
                    sourceSchedulerUuid: expect.anything(),
                }),
                undefined,
            );
        });

        test('drops empty per-control values before enqueueing, as saving does', async () => {
            await service.sendScheduler(userWhoCanSend, {
                ...sendNowPayload,
                savedChartUuid: null,
                dashboardUuid: 'dashboardUuid',
                filters: undefined,
                selectedTabs: null,
                parameterControlValues: { empty: '', cleared: [], kept: 'US' },
            } as unknown as SendNowScheduler);

            expect(
                schedulerClient.addScheduledDeliveryJob,
            ).toHaveBeenCalledWith(
                expect.any(Date),
                expect.objectContaining({
                    parameterControlValues: { kept: 'US' },
                }),
                undefined,
            );
        });

        test.each([
            { webhook: 'https://169.254.169.254/latest/meta-data' },
            { googleChatWebhook: 'https://127.0.0.1/hook' },
        ])(
            'rejects an unsafe webhook before enqueueing a send-now job',
            async (target) => {
                await expect(
                    service.sendScheduler(userWhoCanSend, {
                        ...sendNowPayload,
                        targets: [target],
                    }),
                ).rejects.toThrowError(ParameterError);

                expect(
                    schedulerClient.addScheduledDeliveryJob,
                ).not.toHaveBeenCalled();
            },
        );

        describe('app payloads', () => {
            const sendAppUuid = 'appUuid';
            const sendAppRow = {
                app_uuid: sendAppUuid,
                organization_uuid: organizationUuid,
                project_uuid: projectUuid,
                space_uuid: null,
                created_by_user_uuid: 'userUuid',
                name: 'Sales App',
            };

            const buildAppSendService = ({
                storedRegistersPdfExport,
                getAppVersionDataReferences,
            }: {
                // Undefined = the stored scan predates the PDF flag.
                storedRegistersPdfExport?: boolean;
                getAppVersionDataReferences?: ReturnType<typeof vi.fn>;
            } = {}) => {
                const appSendSchedulerClient = {
                    addOneTimeSheetsJob: vi.fn(async () => ({
                        jobId: 'upload-job',
                    })),
                    addScheduledDeliveryJob: vi.fn(async () => ({})),
                };
                const appSendSlackClient = {
                    joinChannels: vi.fn(async () => {}),
                };
                const appSendService = new SchedulerService({
                    sendSchedulerNotice: vi.fn(),
                    lightdashConfig: lightdashConfigMock,
                    analytics: analyticsMock,
                    schedulerModel: {} as SchedulerModel,
                    dashboardModel: {} as DashboardModel,
                    savedChartModel: {} as SavedChartModel,
                    savedSqlModel: {} as SavedSqlModel,
                    appModel: {
                        findAppByUuid: vi.fn(async () => sendAppRow),
                        getLatestReadyVersion: vi.fn(async () => ({
                            version: 3,
                            data_references: {
                                registersPdfExport: storedRegistersPdfExport,
                            },
                        })),
                    } as unknown as AppModel,
                    projectModel: {} as ProjectModel,
                    schedulerClient:
                        appSendSchedulerClient as unknown as SchedulerClient,
                    slackClient: appSendSlackClient as unknown as SlackClient,
                    emailClient: {} as EmailClient,
                    userModel: {} as UserModel,
                    googleDriveClient: {} as GoogleDriveClient,
                    userService: {} as UserService,
                    jobModel: {} as JobModel,
                    spacePermissionService:
                        spacePermissionService as unknown as SpacePermissionService,
                    getAppVersionDataReferences:
                        getAppVersionDataReferences as ConstructorParameters<
                            typeof SchedulerService
                        >[0]['getAppVersionDataReferences'],
                });
                return { appSendService, appSendSchedulerClient };
            };

            const appSendActor = buildUser([
                {
                    subject: 'DataApp',
                    action: ['view'],
                    conditions: { organizationUuid },
                },
                {
                    subject: 'ScheduledDeliveries',
                    action: ['create'],
                    conditions: { organizationUuid },
                },
            ]);

            const appSendPayload = (
                format: SchedulerFormat,
                options: unknown,
            ) =>
                ({
                    name: 'send now app delivery',
                    format,
                    cron: '0 0 * * *',
                    timezone: 'UTC',
                    options,
                    savedChartUuid: null,
                    dashboardUuid: null,
                    savedSqlUuid: null,
                    appUuid: sendAppUuid,
                    createdBy: 'userUuid',
                    enabled: true,
                    includeLinks: true,
                    plainTextEmail: false,
                    useCachedResults: false,
                    targets: [{ recipient: 'recipient@example.com' }],
                }) as unknown as SendNowScheduler;

            test('runs an inline Sheets upload as the authenticated caller with no delivery targets', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService();
                const payload = {
                    ...appSendPayload(SchedulerFormat.GSHEETS, {
                        gdriveId: 'draft-sheet',
                    }),
                    targets: [],
                    createdBy: 'form-author',
                };
                await expect(
                    appSendService.sendScheduler(appSendActor, payload),
                ).rejects.toThrow(ForbiddenError);
                expect(
                    appSendSchedulerClient.addOneTimeSheetsJob,
                ).not.toHaveBeenCalled();
                const caller = buildUser([
                    { subject: 'DataApp', action: ['view'] },
                    { subject: 'ScheduledDeliveries', action: ['create'] },
                    { subject: 'GoogleSheets', action: ['create'] },
                ]);
                await expect(
                    appSendService.sendScheduler(caller, {
                        ...payload,
                        targets: [{ recipient: 'recipient@example.com' }],
                    }),
                ).rejects.toThrow(ParameterError);
                await expect(
                    appSendService.sendScheduler(caller, payload),
                ).resolves.toEqual({ jobId: 'upload-job' });
                expect(
                    appSendSchedulerClient.addOneTimeSheetsJob,
                ).toHaveBeenCalledWith(
                    { ...payload, createdBy: caller.userUuid },
                    {
                        organizationUuid,
                        projectUuid,
                        userUuid: caller.userUuid,
                    },
                );
                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).not.toHaveBeenCalled();
            });

            test.each([SchedulerFormat.GSHEETS])(
                'rejects a %s send-now app payload',
                async (format) => {
                    const { appSendService, appSendSchedulerClient } =
                        buildAppSendService();

                    await expect(
                        appSendService.sendScheduler(
                            appSendActor,
                            appSendPayload(format, {}),
                        ),
                    ).rejects.toThrowError(ParameterError);

                    expect(
                        appSendSchedulerClient.addScheduledDeliveryJob,
                    ).not.toHaveBeenCalled();
                },
            );

            test('rejects a send-now pdf payload for an app with no PDF export', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService({ storedRegistersPdfExport: false });

                await expect(
                    appSendService.sendScheduler(
                        appSendActor,
                        appSendPayload(SchedulerFormat.PDF, {}),
                    ),
                ).rejects.toThrowError(ParameterError);

                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).not.toHaveBeenCalled();
            });

            // The PDF answer describes the app, so it must not leak to a
            // caller who cannot view it.
            test('checks app access before reporting a missing PDF export', async () => {
                const { appSendService } = buildAppSendService({
                    storedRegistersPdfExport: false,
                });
                const actorWithoutAppAccess = buildUser([
                    {
                        subject: 'ScheduledDeliveries',
                        action: ['create'],
                        conditions: { organizationUuid },
                    },
                ]);

                await expect(
                    appSendService.sendScheduler(
                        actorWithoutAppAccess,
                        appSendPayload(SchedulerFormat.PDF, {}),
                    ),
                ).rejects.toThrowError(ForbiddenError);
            });

            test('re-scans a version whose stored scan predates the PDF flag', async () => {
                const getAppVersionDataReferences = vi.fn(async () => ({
                    registersPdfExport: false,
                }));
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService({ getAppVersionDataReferences });

                await expect(
                    appSendService.sendScheduler(
                        appSendActor,
                        appSendPayload(SchedulerFormat.PDF, {}),
                    ),
                ).rejects.toThrowError(ParameterError);

                expect(getAppVersionDataReferences).toHaveBeenCalledWith(
                    sendAppUuid,
                    3,
                );
                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).not.toHaveBeenCalled();
            });

            test('still sends when the source scan is unavailable', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService({
                        getAppVersionDataReferences: vi.fn(async () => {
                            throw new Error('scan failed');
                        }),
                    });

                await appSendService.sendScheduler(
                    appSendActor,
                    appSendPayload(SchedulerFormat.PDF, {}),
                );

                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).toHaveBeenCalled();
            });

            test('accepts a send-now pdf app payload', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService();

                await appSendService.sendScheduler(
                    appSendActor,
                    appSendPayload(SchedulerFormat.PDF, {}),
                );

                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).toHaveBeenCalledWith(
                    expect.any(Date),
                    expect.objectContaining({
                        format: SchedulerFormat.PDF,
                        appUuid: sendAppUuid,
                    }),
                    undefined,
                );
            });

            test.each([
                ['msteams', { webhook: 'https://example.com/hook' }],
                [
                    'google chat',
                    { googleChatWebhook: 'https://example.com/hook' },
                ],
            ])(
                'rejects a send-now pdf app payload with a %s destination',
                async (_label, target) => {
                    const { appSendService, appSendSchedulerClient } =
                        buildAppSendService();

                    await expect(
                        appSendService.sendScheduler(appSendActor, {
                            ...appSendPayload(SchedulerFormat.PDF, {}),
                            targets: [target],
                        } as unknown as SendNowScheduler),
                    ).rejects.toThrowError(ParameterError);

                    expect(
                        appSendSchedulerClient.addScheduledDeliveryJob,
                    ).not.toHaveBeenCalled();
                },
            );

            test('rejects a send-now app payload with a numeric csv limit', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService();

                await expect(
                    appSendService.sendScheduler(
                        appSendActor,
                        appSendPayload(SchedulerFormat.CSV, {
                            formatted: true,
                            limit: 500,
                        }),
                    ),
                ).rejects.toThrowError(ParameterError);

                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).not.toHaveBeenCalled();
            });

            test('accepts a send-now csv app payload with limit table', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService();

                await appSendService.sendScheduler(
                    appSendActor,
                    appSendPayload(SchedulerFormat.CSV, {
                        formatted: true,
                        limit: 'table',
                    }),
                );

                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).toHaveBeenCalledWith(
                    expect.any(Date),
                    expect.objectContaining({
                        format: SchedulerFormat.CSV,
                        appUuid: sendAppUuid,
                    }),
                    undefined,
                );
            });

            test('accepts a send-now csv app payload with limit all', async () => {
                const { appSendService, appSendSchedulerClient } =
                    buildAppSendService();

                await appSendService.sendScheduler(
                    appSendActor,
                    appSendPayload(SchedulerFormat.CSV, {
                        formatted: true,
                        limit: 'all',
                    }),
                );

                expect(
                    appSendSchedulerClient.addScheduledDeliveryJob,
                ).toHaveBeenCalledWith(
                    expect.any(Date),
                    expect.objectContaining({
                        format: SchedulerFormat.CSV,
                        appUuid: sendAppUuid,
                    }),
                    undefined,
                );
            });
        });
    });

    describe('getScheduler', () => {
        test('returns the scheduler when the user can view the underlying resource', async () => {
            const user = buildUser([
                { subject: 'Dashboard', action: ['view'] },
            ]);

            const result = await service.getScheduler(user, 'schedulerUuid');

            expect(result).toEqual(dashboardScheduler);
            expect(schedulerModel.getSchedulerAndTargets).toHaveBeenCalledWith(
                'schedulerUuid',
            );
        });

        test('throws ForbiddenError when the user cannot view the underlying resource', async () => {
            const user = buildUser([]);

            await expect(
                service.getScheduler(user, 'schedulerUuid'),
            ).rejects.toThrowError(ForbiddenError);
        });

        test('throws ForbiddenError when the user is not part of an organization', async () => {
            const user = {
                ...buildUser([{ subject: 'Dashboard', action: ['view'] }]),
                organizationUuid: undefined,
            } as unknown as SessionUser;

            await expect(
                service.getScheduler(user, 'schedulerUuid'),
            ).rejects.toThrowError(ForbiddenError);
            expect(
                schedulerModel.getSchedulerAndTargets,
            ).not.toHaveBeenCalled();
        });

        test('views a dashboard-owned chart scheduler through the dashboard grant', async () => {
            const chartScheduler = {
                ...dashboardScheduler,
                dashboardUuid: null,
                savedChartUuid,
            } as unknown as SchedulerAndTargets;
            schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                chartScheduler,
            );
            savedChartModel.getSummary.mockResolvedValueOnce({
                organizationUuid,
                projectUuid,
                spaceUuid: privateSpaceUuid,
                dashboardUuid: 'owningDashboardUuid',
            } as never);
            // Grant-only user: no space access, only a viewer grant row.
            spacePermissionService.resolveAccess.mockResolvedValueOnce({
                inheritsFromOrgOrProject: false,
                access: [
                    {
                        userUuid: 'userUuid',
                        role: SpaceMemberRole.VIEWER,
                        hasDirectAccess: true,
                        grantedVia: 'dashboard',
                    },
                ],
                directOnly: true,
            } as never);
            const user = buildUser([
                {
                    subject: 'SavedChart',
                    action: ['view'],
                    conditions: {
                        access: { $elemMatch: { userUuid: 'userUuid' } },
                    },
                },
            ]);

            await expect(
                service.getScheduler(user, 'schedulerUuid'),
            ).resolves.toEqual(chartScheduler);
            expect(spacePermissionService.resolveAccess).toHaveBeenCalledWith(
                'userUuid',
                {
                    type: 'chart',
                    chartUuid: savedChartUuid,
                    dashboardUuid: 'owningDashboardUuid',
                    spaceUuid: privateSpaceUuid,
                },
            );
        });

        test('views a saved SQL scheduler through the SQL chart grant', async () => {
            const sqlScheduler = {
                ...dashboardScheduler,
                dashboardUuid: null,
                savedSqlUuid: 'savedSqlUuid',
            } as unknown as SchedulerAndTargets;
            schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                sqlScheduler,
            );
            spacePermissionService.resolveAccess.mockResolvedValueOnce({
                inheritsFromOrgOrProject: false,
                access: [
                    {
                        userUuid: 'userUuid',
                        role: SpaceMemberRole.VIEWER,
                        hasDirectAccess: true,
                        grantedVia: 'sql_chart',
                    },
                ],
                directOnly: true,
            } as never);
            const user = buildUser([
                {
                    subject: 'SavedChart',
                    action: ['view'],
                    conditions: {
                        access: { $elemMatch: { userUuid: 'userUuid' } },
                    },
                },
            ]);

            await expect(
                service.getScheduler(user, 'schedulerUuid'),
            ).resolves.toEqual(sqlScheduler);
            expect(spacePermissionService.resolveAccess).toHaveBeenCalledWith(
                'userUuid',
                {
                    type: 'sqlChart',
                    savedSqlUuid: 'savedSqlUuid',
                    spaceUuid: privateSpaceUuid,
                },
            );
        });

        test('denies a dashboard-owned chart scheduler without a grant', async () => {
            const chartScheduler = {
                ...dashboardScheduler,
                dashboardUuid: null,
                savedChartUuid,
            } as unknown as SchedulerAndTargets;
            schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                chartScheduler,
            );
            savedChartModel.getSummary.mockResolvedValueOnce({
                organizationUuid,
                projectUuid,
                spaceUuid: privateSpaceUuid,
                dashboardUuid: 'owningDashboardUuid',
            } as never);
            const user = buildUser([
                {
                    subject: 'SavedChart',
                    action: ['view'],
                    conditions: {
                        access: { $elemMatch: { userUuid: 'userUuid' } },
                    },
                },
            ]);

            await expect(
                service.getScheduler(user, 'schedulerUuid'),
            ).rejects.toThrowError(ForbiddenError);
        });

        describe('webhook targets', () => {
            const teamsUrl =
                'https://example.webhook.office.com/webhook/secret';
            const googleChatUrl =
                'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=secret';
            const webhookScheduler = {
                ...dashboardScheduler,
                createdBy: 'creatorUuid',
                targets: [
                    { schedulerMsTeamsTargetUuid: 't', webhook: teamsUrl },
                    {
                        schedulerGoogleChatTargetUuid: 'g',
                        googleChatWebhook: googleChatUrl,
                    },
                    { schedulerEmailTargetUuid: 'e', recipient: 'a@b.com' },
                ],
            } as unknown as SchedulerAndTargets;
            const dashboardViewer = {
                subject: 'Dashboard',
                action: 'view',
            } as const;
            const getAs = (user: SessionUser) => {
                schedulerModel.getSchedulerAndTargets.mockResolvedValueOnce(
                    webhookScheduler,
                );
                return service.getScheduler(user, 'schedulerUuid');
            };

            test('redacts Teams and Google Chat URLs for a viewer', async () => {
                const result = await getAs(buildUser([dashboardViewer]));

                expect(result.targets).toEqual([
                    {
                        schedulerMsTeamsTargetUuid: 't',
                        webhook: REDACTED_WEBHOOK_URL,
                    },
                    {
                        schedulerGoogleChatTargetUuid: 'g',
                        googleChatWebhook: REDACTED_WEBHOOK_URL,
                    },
                    { schedulerEmailTargetUuid: 'e', recipient: 'a@b.com' },
                ]);
                expect(JSON.stringify(result)).not.toContain('secret');
            });

            test('redacts for a user who manages only their own deliveries', async () => {
                const editor = buildUser([
                    dashboardViewer,
                    {
                        subject: 'ScheduledDeliveries',
                        action: 'manage',
                        conditions: { projectUuid, userUuid: 'userUuid' },
                    },
                ]);

                const result = await getAs(editor);

                expect(JSON.stringify(result)).not.toContain('secret');
            });

            test('returns full URLs to the delivery creator', async () => {
                const creator = {
                    ...buildUser([
                        dashboardViewer,
                        {
                            subject: 'ScheduledDeliveries',
                            action: 'manage',
                            conditions: {
                                projectUuid,
                                userUuid: 'creatorUuid',
                            },
                        },
                    ]),
                    userUuid: 'creatorUuid',
                } as SessionUser;

                await expect(getAs(creator)).resolves.toEqual(webhookScheduler);
            });

            test('returns full URLs to an admin', async () => {
                const admin = buildUser([
                    dashboardViewer,
                    {
                        subject: 'ScheduledDeliveries',
                        action: 'manage',
                        conditions: { organizationUuid },
                    },
                ]);

                await expect(getAs(admin)).resolves.toEqual(webhookScheduler);
            });
        });
    });

    describe('getAppSchedulers', () => {
        const listAppUuid = 'listAppUuid';
        const listAppRow = {
            app_uuid: listAppUuid,
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            space_uuid: null,
            created_by_user_uuid: 'otherUserUuid',
            name: 'Sales App',
        };

        const viewDataApp: RawRuleOf<Ability<PossibleAbilities>> = {
            subject: 'DataApp',
            action: ['view'],
            conditions: { organizationUuid },
        };
        const createDeliveries: RawRuleOf<Ability<PossibleAbilities>> = {
            subject: 'ScheduledDeliveries',
            action: ['create'],
            conditions: { organizationUuid },
        };

        const buildAppListService = () => {
            const appListSchedulerModel = {
                getAppSchedulers: vi.fn(
                    async (): Promise<SchedulerAndTargets[]> => [],
                ),
                attachLatestRunToSchedulerList: vi.fn(
                    async (schedulers: SchedulerAndTargets[]) => schedulers,
                ),
            };
            const appListService = new SchedulerService({
                sendSchedulerNotice: vi.fn(),
                lightdashConfig: lightdashConfigMock,
                analytics: analyticsMock,
                schedulerModel:
                    appListSchedulerModel as unknown as SchedulerModel,
                dashboardModel: {} as DashboardModel,
                savedChartModel: {} as SavedChartModel,
                savedSqlModel: {} as SavedSqlModel,
                appModel: {
                    findAppByUuid: vi.fn(async () => listAppRow),
                    getLatestReadyVersion: vi.fn(async () => null),
                } as unknown as AppModel,
                projectModel: {} as ProjectModel,
                schedulerClient: {} as SchedulerClient,
                slackClient: {} as SlackClient,
                emailClient: {} as EmailClient,
                userModel: {} as UserModel,
                googleDriveClient: {} as GoogleDriveClient,
                userService: {} as UserService,
                jobModel: {} as JobModel,
                spacePermissionService:
                    spacePermissionService as unknown as SpacePermissionService,
            });
            return { appListService, appListSchedulerModel };
        };

        test('returns only the requesting user’s schedulers when they cannot manage all deliveries', async () => {
            const { appListService, appListSchedulerModel } =
                buildAppListService();
            const user = buildUser([viewDataApp, createDeliveries]);

            await appListService.getAppSchedulers(user, listAppUuid);

            expect(appListSchedulerModel.getAppSchedulers).toHaveBeenCalledWith(
                listAppUuid,
                user.userUuid,
            );
        });

        test('returns every scheduler when the user can manage all deliveries', async () => {
            const { appListService, appListSchedulerModel } =
                buildAppListService();
            const user = buildUser([
                viewDataApp,
                createDeliveries,
                {
                    subject: 'ScheduledDeliveries',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
            ]);

            await appListService.getAppSchedulers(user, listAppUuid);

            expect(appListSchedulerModel.getAppSchedulers).toHaveBeenCalledWith(
                listAppUuid,
                undefined,
            );
        });

        test('includes the latest run when requested', async () => {
            const { appListService, appListSchedulerModel } =
                buildAppListService();
            const user = buildUser([viewDataApp, createDeliveries]);
            const appScheduler = {
                schedulerUuid: 'appSchedulerUuid',
                appUuid: listAppUuid,
                targets: [],
            } as unknown as SchedulerAndTargets;
            appListSchedulerModel.getAppSchedulers.mockResolvedValueOnce([
                appScheduler,
            ]);

            const result = await appListService.getAppSchedulers(
                user,
                listAppUuid,
                true,
            );

            expect(
                appListSchedulerModel.attachLatestRunToSchedulerList,
            ).toHaveBeenCalledWith([appScheduler]);
            expect(result).toEqual([appScheduler]);
        });

        test('throws ForbiddenError before listing when the user cannot create deliveries', async () => {
            const { appListService, appListSchedulerModel } =
                buildAppListService();
            const user = buildUser([viewDataApp]);

            await expect(
                appListService.getAppSchedulers(user, listAppUuid),
            ).rejects.toThrowError(ForbiddenError);
            expect(
                appListSchedulerModel.getAppSchedulers,
            ).not.toHaveBeenCalled();
        });
    });

    describe('reassignSchedulerOwner', () => {
        const gsheetsScheduler: ChartScheduler = {
            ...chartSchedulerInPrivateSpace,
            schedulerUuid: 'gsheetsSchedulerUuid',
            createdBy: 'currentOwnerUuid',
            format: SchedulerFormat.GSHEETS,
        };

        // manage:ScheduledDeliveries but NOT manage:GoogleSheets (custom role)
        const actorWithoutGoogleSheets = buildUser([
            {
                subject: 'ScheduledDeliveries',
                action: ['manage'],
                conditions: { organizationUuid },
            },
        ]);

        const actorWithGoogleSheets = buildUser([
            {
                subject: 'ScheduledDeliveries',
                action: ['manage'],
                conditions: { organizationUuid },
            },
            {
                subject: 'GoogleSheets',
                action: ['manage'],
                conditions: { organizationUuid },
            },
        ]);

        // create:ScheduledDeliveries but NOT create:GoogleSheets (custom role)
        const newOwnerWithoutGoogleSheets = buildUser([
            {
                subject: 'ScheduledDeliveries',
                action: ['create'],
                conditions: { projectUuid },
            },
        ]);

        const newOwnerWithGoogleSheets = buildUser([
            {
                subject: 'ScheduledDeliveries',
                action: ['create'],
                conditions: { projectUuid },
            },
            {
                subject: 'GoogleSheets',
                action: ['create'],
                conditions: { projectUuid },
            },
        ]);

        const buildReassignService = (newOwner: SessionUser) => {
            const projectModel = {
                getSummary: vi.fn(async () => ({
                    organizationUuid,
                    projectUuid,
                })),
            };
            const reassignSchedulerModel = {
                getSchedulersByUuid: vi.fn(async () => [gsheetsScheduler]),
                getSchedulersSummaryByOwner: vi.fn(async () => ({
                    totalCount: 1,
                    byProject: [
                        { projectUuid, projectName: 'Project', count: 1 },
                    ],
                    hasGsheetsSchedulers: false,
                })),
                updateOwner: vi.fn(async () => {}),
                updateOwnerByUser: vi.fn(async () => 1),
            };
            const userModel = {
                findSessionUserAndOrgByUuid: vi.fn(async () => newOwner),
            };
            const userService = {
                getRefreshToken: vi.fn(async () => 'refresh-token'),
            };
            const reassignEmailClient = {
                canSendEmail: vi.fn(() => true),
                sendGenericNotificationEmail: vi.fn(async () => {}),
            };

            const reassignService = new SchedulerService({
                sendSchedulerNotice: vi.fn(),
                lightdashConfig: lightdashConfigMock,
                analytics: analyticsMock,
                schedulerModel:
                    reassignSchedulerModel as unknown as SchedulerModel,
                dashboardModel: {} as DashboardModel,
                savedChartModel: savedChartModel as unknown as SavedChartModel,
                savedSqlModel: {} as SavedSqlModel,
                appModel: {} as AppModel,
                projectModel: projectModel as unknown as ProjectModel,
                schedulerClient: schedulerClient as unknown as SchedulerClient,
                slackClient: {} as SlackClient,
                emailClient: reassignEmailClient as unknown as EmailClient,
                userModel: userModel as unknown as UserModel,
                googleDriveClient: {} as GoogleDriveClient,
                userService: userService as unknown as UserService,
                jobModel: {} as JobModel,
                spacePermissionService:
                    spacePermissionService as unknown as SpacePermissionService,
            });

            return {
                reassignService,
                reassignSchedulerModel,
                reassignEmailClient,
            };
        };

        const otherUser = (user: SessionUser): SessionUser => ({
            ...user,
            userUuid: 'newOwnerUuid',
            email: 'new-owner@example.com',
        });
        const projectAdminRules: RawRuleOf<Ability<PossibleAbilities>>[] = [
            {
                subject: 'ScheduledDeliveries',
                action: ['manage'],
                conditions: { organizationUuid },
            },
            {
                subject: 'GoogleSheets',
                action: ['manage'],
                conditions: { organizationUuid },
            },
            {
                subject: 'ScheduledDeliveries',
                action: ['create'],
                conditions: { projectUuid },
            },
            {
                subject: 'GoogleSheets',
                action: ['create'],
                conditions: { projectUuid },
            },
        ];
        const projectAdmin = buildUser(projectAdminRules);
        const orgAdmin = buildUser([
            ...projectAdminRules,
            {
                subject: 'Organization',
                action: ['manage'],
                conditions: { organizationUuid },
            },
        ]);

        test('should throw ForbiddenError when a non-admin names another user as the new owner', async () => {
            const newOwner = otherUser(newOwnerWithGoogleSheets);
            const { reassignService, reassignSchedulerModel } =
                buildReassignService(newOwner);

            await expect(
                reassignService.reassignSchedulerOwner(
                    projectAdmin,
                    projectUuid,
                    [gsheetsScheduler.schedulerUuid],
                    newOwner.userUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(reassignSchedulerModel.updateOwner).not.toHaveBeenCalled();
        });

        test('should let an org admin name another user and notify the new owner', async () => {
            const newOwner = otherUser(newOwnerWithGoogleSheets);
            const {
                reassignService,
                reassignSchedulerModel,
                reassignEmailClient,
            } = buildReassignService(newOwner);

            await reassignService.reassignSchedulerOwner(
                orgAdmin,
                projectUuid,
                [gsheetsScheduler.schedulerUuid],
                newOwner.userUuid,
            );

            expect(reassignSchedulerModel.updateOwner).toHaveBeenCalledWith(
                [gsheetsScheduler.schedulerUuid],
                newOwner.userUuid,
                { actorUserUuid: orgAdmin.userUuid, organizationUuid },
            );
            expect(
                reassignEmailClient.sendGenericNotificationEmail,
            ).toHaveBeenCalledWith(
                [newOwner.email],
                expect.any(String),
                expect.any(String),
                expect.stringContaining('1 scheduled delivery'),
            );
        });

        test('should let a non-admin take ownership themselves without a notification', async () => {
            const {
                reassignService,
                reassignSchedulerModel,
                reassignEmailClient,
            } = buildReassignService(projectAdmin);

            await reassignService.reassignSchedulerOwner(
                projectAdmin,
                projectUuid,
                [gsheetsScheduler.schedulerUuid],
                projectAdmin.userUuid,
            );

            expect(reassignSchedulerModel.updateOwner).toHaveBeenCalledWith(
                [gsheetsScheduler.schedulerUuid],
                projectAdmin.userUuid,
                { actorUserUuid: projectAdmin.userUuid, organizationUuid },
            );
            expect(
                reassignEmailClient.sendGenericNotificationEmail,
            ).not.toHaveBeenCalled();
        });

        test('should throw ForbiddenError when a service account names another user, even with org admin abilities', async () => {
            const newOwner = otherUser(newOwnerWithGoogleSheets);
            const { reassignService, reassignSchedulerModel } =
                buildReassignService(newOwner);

            await expect(
                reassignService.reassignSchedulerOwner(
                    { ...orgAdmin, serviceAccount: { uuid: 'saUuid' } },
                    projectUuid,
                    [gsheetsScheduler.schedulerUuid],
                    newOwner.userUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(reassignSchedulerModel.updateOwner).not.toHaveBeenCalled();
        });

        test.each([
            ['a non-admin', projectAdmin],
            [
                'a service account',
                { ...orgAdmin, serviceAccount: { uuid: 'saUuid' } },
            ],
        ])(
            'should throw ForbiddenError on the bulk path when %s names another user',
            async (_, actor) => {
                const { reassignService } = buildReassignService(
                    otherUser(newOwnerWithGoogleSheets),
                );

                await expect(
                    reassignService.reassignUserSchedulers(
                        actor,
                        'currentOwnerUuid',
                        'newOwnerUuid',
                    ),
                ).rejects.toThrowError(ForbiddenError);
            },
        );

        test('uses the session organization for both offboarding delivery reads and the update', async () => {
            const newOwner = otherUser(newOwnerWithGoogleSheets);
            const { reassignService, reassignSchedulerModel } =
                buildReassignService(newOwner);

            await reassignService.getUserSchedulersSummary(
                orgAdmin,
                'currentOwnerUuid',
            );
            await expect(
                reassignService.reassignUserSchedulers(
                    orgAdmin,
                    'currentOwnerUuid',
                    newOwner.userUuid,
                ),
            ).resolves.toEqual({ reassignedCount: 1 });

            expect(
                reassignSchedulerModel.getSchedulersSummaryByOwner.mock.calls,
            ).toEqual([
                [organizationUuid, 'currentOwnerUuid'],
                [organizationUuid, 'currentOwnerUuid'],
            ]);
            expect(
                reassignSchedulerModel.updateOwnerByUser,
            ).toHaveBeenCalledWith(
                organizationUuid,
                'currentOwnerUuid',
                newOwner.userUuid,
                [projectUuid],
                orgAdmin.userUuid,
            );
        });

        test('should throw ForbiddenError when actor lacks manage:GoogleSheets for a GSHEETS scheduler', async () => {
            const { reassignService, reassignSchedulerModel } =
                buildReassignService(newOwnerWithGoogleSheets);

            await expect(
                reassignService.reassignSchedulerOwner(
                    actorWithoutGoogleSheets,
                    projectUuid,
                    [gsheetsScheduler.schedulerUuid],
                    newOwnerWithGoogleSheets.userUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(reassignSchedulerModel.updateOwner).not.toHaveBeenCalled();
        });

        test('should throw ForbiddenError when new owner lacks manage:GoogleSheets for a GSHEETS scheduler', async () => {
            const { reassignService, reassignSchedulerModel } =
                buildReassignService(newOwnerWithoutGoogleSheets);

            await expect(
                reassignService.reassignSchedulerOwner(
                    actorWithGoogleSheets,
                    projectUuid,
                    [gsheetsScheduler.schedulerUuid],
                    newOwnerWithoutGoogleSheets.userUuid,
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(reassignSchedulerModel.updateOwner).not.toHaveBeenCalled();
        });

        test('should throw ForbiddenError when the new owner is deactivated', async () => {
            const { reassignService, reassignSchedulerModel } =
                buildReassignService({
                    ...newOwnerWithGoogleSheets,
                    isActive: false,
                });

            await expect(
                reassignService.reassignSchedulerOwner(
                    actorWithGoogleSheets,
                    projectUuid,
                    [gsheetsScheduler.schedulerUuid],
                    newOwnerWithGoogleSheets.userUuid,
                ),
            ).rejects.toThrowError('New owner must be an active user');

            expect(reassignSchedulerModel.updateOwner).not.toHaveBeenCalled();
        });

        test('should reassign GSHEETS scheduler when both actor and new owner have manage:GoogleSheets', async () => {
            const { reassignService, reassignSchedulerModel } =
                buildReassignService(newOwnerWithGoogleSheets);

            await reassignService.reassignSchedulerOwner(
                actorWithGoogleSheets,
                projectUuid,
                [gsheetsScheduler.schedulerUuid],
                newOwnerWithGoogleSheets.userUuid,
            );

            expect(reassignSchedulerModel.updateOwner).toHaveBeenCalledWith(
                [gsheetsScheduler.schedulerUuid],
                newOwnerWithGoogleSheets.userUuid,
                {
                    actorUserUuid: actorWithGoogleSheets.userUuid,
                    organizationUuid,
                },
            );
        });
    });

    describe('updateScheduler', () => {
        // The existing scheduler is CSV; the update switches it to GSHEETS
        const gsheetsUpdate = {
            name: 'scheduler',
            cron: '0 0 * * *',
            timezone: 'UTC',
            format: SchedulerFormat.GSHEETS,
            options: { gdriveId: 'gdriveId' },
            targets: [],
            savedChartUuid,
        } as unknown as UpdateSchedulerAndTargetsWithoutId;

        // manage:ScheduledDeliveries but NOT manage:GoogleSheets (custom role)
        const actorWithoutGoogleSheets = buildUser([
            {
                subject: 'ScheduledDeliveries',
                action: ['manage'],
                conditions: { organizationUuid },
            },
        ]);

        const actorWithGoogleSheets = buildUser([
            {
                subject: 'ScheduledDeliveries',
                action: ['manage'],
                conditions: { organizationUuid },
            },
            {
                subject: 'GoogleSheets',
                action: ['manage'],
                conditions: { organizationUuid },
            },
        ]);

        const buildUpdateService = () => {
            const updateSchedulerModel = {
                getScheduler: vi.fn(async () => chartSchedulerInPrivateSpace),
                deleteScheduledLogs: vi.fn(async () => {}),
                updateScheduler: vi.fn(async () => ({
                    ...chartSchedulerInPrivateSpace,
                    format: SchedulerFormat.GSHEETS,
                    targets: [],
                    enabled: false,
                })),
            };
            const updateSchedulerClient = {
                deleteScheduledJobs: vi.fn(async () => {}),
            };

            const updateService = new SchedulerService({
                sendSchedulerNotice: vi.fn(),
                lightdashConfig: lightdashConfigMock,
                analytics: analyticsMock,
                schedulerModel:
                    updateSchedulerModel as unknown as SchedulerModel,
                dashboardModel: {} as DashboardModel,
                savedChartModel: savedChartModel as unknown as SavedChartModel,
                savedSqlModel: {} as SavedSqlModel,
                appModel: {} as AppModel,
                projectModel: {} as ProjectModel,
                schedulerClient:
                    updateSchedulerClient as unknown as SchedulerClient,
                slackClient: {
                    joinChannels: vi.fn(async () => {}),
                } as unknown as SlackClient,
                emailClient: {
                    canSendEmail: vi.fn(() => false),
                } as unknown as EmailClient,
                userModel: {} as UserModel,
                googleDriveClient: {} as GoogleDriveClient,
                userService: {} as UserService,
                jobModel: {} as JobModel,
                spacePermissionService:
                    spacePermissionService as unknown as SpacePermissionService,
            });

            return { updateService, updateSchedulerModel };
        };

        test('should throw ForbiddenError when switching format to GSHEETS without manage:GoogleSheets', async () => {
            const { updateService, updateSchedulerModel } =
                buildUpdateService();

            await expect(
                updateService.updateScheduler(
                    actorWithoutGoogleSheets,
                    chartSchedulerInPrivateSpace.schedulerUuid,
                    gsheetsUpdate,
                    { validateGoogleSheet: false },
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(updateSchedulerModel.updateScheduler).not.toHaveBeenCalled();
        });

        test('should switch format to GSHEETS when user has manage:GoogleSheets', async () => {
            const { updateService, updateSchedulerModel } =
                buildUpdateService();

            await updateService.updateScheduler(
                actorWithGoogleSheets,
                chartSchedulerInPrivateSpace.schedulerUuid,
                gsheetsUpdate,
                { validateGoogleSheet: false },
            );

            expect(updateSchedulerModel.updateScheduler).toHaveBeenCalledWith(
                {
                    ...gsheetsUpdate,
                    schedulerUuid: chartSchedulerInPrivateSpace.schedulerUuid,
                },
                {
                    actorUserUuid: actorWithGoogleSheets.userUuid,
                    organizationUuid,
                    projectUuid,
                },
            );
        });

        test.each([
            [
                [
                    {
                        fieldId: 'orders_count',
                        operator: ThresholdOperator.GREATER_THAN,
                        value: 10,
                    },
                ],
                true,
            ],
            [[], false],
            [undefined, false],
        ])(
            'should track scheduler.updated with thresholds %j as isThresholdAlert %s',
            async (thresholds, isThresholdAlert) => {
                const trackSpy = vi.spyOn(analyticsMock, 'track');
                const { updateService, updateSchedulerModel } =
                    buildUpdateService();
                updateSchedulerModel.updateScheduler.mockResolvedValueOnce({
                    ...chartSchedulerInPrivateSpace,
                    format: SchedulerFormat.GSHEETS,
                    targets: [],
                    enabled: false,
                    thresholds,
                });

                await updateService.updateScheduler(
                    actorWithGoogleSheets,
                    chartSchedulerInPrivateSpace.schedulerUuid,
                    gsheetsUpdate,
                    { validateGoogleSheet: false },
                );

                expect(trackSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: 'scheduler.updated',
                        properties: expect.objectContaining({
                            isThresholdAlert,
                        }),
                    }),
                );
            },
        );

        test.each([true, false])(
            'should track scheduler.updated with useCachedResults %s',
            async (useCachedResults) => {
                const trackSpy = vi.spyOn(analyticsMock, 'track');
                const { updateService, updateSchedulerModel } =
                    buildUpdateService();
                updateSchedulerModel.updateScheduler.mockResolvedValueOnce({
                    ...chartSchedulerInPrivateSpace,
                    format: SchedulerFormat.GSHEETS,
                    targets: [],
                    enabled: false,
                    useCachedResults,
                });

                await updateService.updateScheduler(
                    actorWithGoogleSheets,
                    chartSchedulerInPrivateSpace.schedulerUuid,
                    gsheetsUpdate,
                    { validateGoogleSheet: false },
                );

                expect(trackSpy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        event: 'scheduler.updated',
                        properties: expect.objectContaining({
                            useCachedResults,
                        }),
                    }),
                );
            },
        );
    });

    describe('createAppScheduler', () => {
        const appUuid = 'appUuid';
        const appRow = {
            app_uuid: appUuid,
            organization_uuid: organizationUuid,
            project_uuid: projectUuid,
            space_uuid: null,
            created_by_user_uuid: 'userUuid',
            name: 'Sales App',
        };

        const appActor = buildUser([
            {
                subject: 'DataApp',
                action: ['view'],
                conditions: { organizationUuid },
            },
            {
                subject: 'ScheduledDeliveries',
                action: ['create'],
                conditions: { organizationUuid },
            },
            {
                subject: 'GoogleSheets',
                action: ['manage'],
                conditions: { organizationUuid },
            },
        ]);

        // Same base grants as appActor, minus GoogleSheets — for asserting
        // the gsheets-only ability gate.
        const appActorWithoutGoogleSheetsAbility = buildUser([
            {
                subject: 'DataApp',
                action: ['view'],
                conditions: { organizationUuid },
            },
            {
                subject: 'ScheduledDeliveries',
                action: ['create'],
                conditions: { organizationUuid },
            },
        ]);

        // Defaults to a passing live Drive-file check, same as a real gsheets
        // file — tests that care about the check itself override it.
        const buildAppService = ({
            assertFileIsGoogleSheet = vi.fn().mockResolvedValue(undefined),
            registersPdfExport,
        }: {
            assertFileIsGoogleSheet?: ReturnType<typeof vi.fn>;
            // Undefined = the latest ready version has no source scan yet.
            registersPdfExport?: boolean;
        } = {}) => {
            const appSchedulerModel = {
                createScheduler: vi.fn(async (scheduler) => ({
                    ...scheduler,
                    schedulerUuid: 'newSchedulerUuid',
                })),
            };
            const appSchedulerClient = {
                generateDailyJobsForScheduler: vi.fn(async () => {}),
            };
            const getRefreshToken = vi.fn().mockResolvedValue('refresh-token');
            const appService = new SchedulerService({
                sendSchedulerNotice: vi.fn(),
                lightdashConfig: lightdashConfigMock,
                analytics: analyticsMock,
                schedulerModel: appSchedulerModel as unknown as SchedulerModel,
                dashboardModel: {} as DashboardModel,
                savedChartModel: {} as SavedChartModel,
                savedSqlModel: {} as SavedSqlModel,
                appModel: {
                    findAppByUuid: vi.fn(async () => appRow),
                    getLatestReadyVersion: vi.fn(async () => ({
                        data_references: { registersPdfExport },
                    })),
                } as unknown as AppModel,
                projectModel: {
                    get: vi.fn(async () => ({ schedulerTimezone: 'UTC' })),
                } as unknown as ProjectModel,
                schedulerClient:
                    appSchedulerClient as unknown as SchedulerClient,
                slackClient: {
                    joinChannels: vi.fn(async () => {}),
                } as unknown as SlackClient,
                emailClient: {} as EmailClient,
                userModel: {} as UserModel,
                googleDriveClient: {
                    assertFileIsGoogleSheet,
                } as unknown as GoogleDriveClient,
                userService: {
                    getRefreshToken,
                } as unknown as UserService,
                jobModel: {} as JobModel,
                spacePermissionService:
                    spacePermissionService as unknown as SpacePermissionService,
            });
            return {
                appService,
                appSchedulerModel,
                appSchedulerClient,
                assertFileIsGoogleSheet,
                getRefreshToken,
            };
        };

        const appSchedulerPayload = (
            format: SchedulerFormat,
            options: unknown,
        ) =>
            ({
                name: 'App delivery',
                cron: '0 9 * * *',
                timezone: 'UTC',
                format,
                options,
                enabled: true,
                includeLinks: true,
                plainTextEmail: false,
                useCachedResults: false,
                targets: [],
            }) as unknown as Parameters<
                SchedulerService['createAppScheduler']
            >[2];

        test.each([
            SchedulerFormat.IMAGE,
            SchedulerFormat.CSV,
            SchedulerFormat.XLSX,
        ])('should accept %s deliveries', async (format) => {
            const { appService, appSchedulerModel } = buildAppService();

            await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(
                    format,
                    format === SchedulerFormat.IMAGE
                        ? {}
                        : { formatted: true, limit: 'table' },
                ),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({ format, appUuid }),
            );
        });

        // Chart/dashboard creation enqueues the remaining same-day fires right
        // away; without this an app scheduler stayed dormant until the nightly
        // cron (or an enable toggle) generated its jobs.
        it('generates the daily jobs for the new scheduler', async () => {
            const { appService, appSchedulerClient } = buildAppService();

            const scheduler = await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.CSV, {
                    formatted: true,
                    limit: 'table',
                }),
            );

            expect(
                appSchedulerClient.generateDailyJobsForScheduler,
            ).toHaveBeenCalledWith(
                scheduler,
                {
                    organizationUuid,
                    projectUuid,
                    userUuid: appActor.userUuid,
                },
                'UTC',
            );
        });

        // The scheduler row exists either way; the nightly cron or an enable
        // toggle recovers today's jobs.
        it('still creates the scheduler when job generation fails', async () => {
            const { appService, appSchedulerClient } = buildAppService();
            appSchedulerClient.generateDailyJobsForScheduler.mockRejectedValue(
                new Error('graphile unavailable'),
            );

            const scheduler = await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.CSV, {
                    formatted: true,
                    limit: 'table',
                }),
            );

            expect(scheduler.schedulerUuid).toBe('newSchedulerUuid');
        });

        test('should accept pdf deliveries', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.PDF, {}),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({
                    format: SchedulerFormat.PDF,
                    appUuid,
                }),
            );
        });

        // Both delivery handlers reject PDFs for webhook destinations at run
        // time, so creation must refuse to save them.
        test.each([
            ['msteams', { webhook: 'https://example.com/hook' }],
            ['google chat', { googleChatWebhook: 'https://example.com/hook' }],
        ])(
            'should reject pdf deliveries with a %s destination',
            async (_label, target) => {
                const { appService, appSchedulerModel } = buildAppService();

                await expect(
                    appService.createAppScheduler(appActor, appUuid, {
                        ...appSchedulerPayload(SchedulerFormat.PDF, {}),
                        targets: [target],
                    } as unknown as Parameters<
                        SchedulerService['createAppScheduler']
                    >[2]),
                ).rejects.toThrowError(ParameterError);

                expect(
                    appSchedulerModel.createScheduler,
                ).not.toHaveBeenCalled();
            },
        );

        // The format gate lift makes app+GSHEETS schedulers possible via API;
        // no UI creates them yet.
        test('should accept gsheets deliveries with valid gsheets options', async () => {
            const { appService, appSchedulerModel, assertFileIsGoogleSheet } =
                buildAppService();

            await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.GSHEETS, {
                    gdriveId: 'gdrive-1',
                    gdriveName: 'My sheet',
                    gdriveOrganizationName: 'My org',
                    url: 'https://docs.google.com/spreadsheets/d/gdrive-1',
                }),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({
                    format: SchedulerFormat.GSHEETS,
                    appUuid,
                }),
            );
            expect(assertFileIsGoogleSheet).toHaveBeenCalledWith(
                'refresh-token',
                'gdrive-1',
            );
        });

        // Mirrors SavedChartService.createScheduler's live check for chart
        // gsheets schedulers, so PR 2 only has to build UI, not add
        // creation-time validation.
        test('should reject a gsheets delivery whose gdriveId is not a real Google Sheet', async () => {
            const { appService, appSchedulerModel, assertFileIsGoogleSheet } =
                buildAppService({
                    assertFileIsGoogleSheet: vi
                        .fn()
                        .mockRejectedValue(
                            new UnexpectedGoogleSheetsError(
                                'This operation is not supported for the provided file.',
                            ),
                        ),
                });

            await expect(
                appService.createAppScheduler(
                    appActor,
                    appUuid,
                    appSchedulerPayload(SchedulerFormat.GSHEETS, {
                        gdriveId: 'not-a-sheet',
                        gdriveName: 'My sheet',
                        gdriveOrganizationName: 'My org',
                        url: 'https://docs.google.com/spreadsheets/d/not-a-sheet',
                    }),
                ),
            ).rejects.toThrowError(UnexpectedGoogleSheetsError);

            expect(assertFileIsGoogleSheet).toHaveBeenCalledWith(
                'refresh-token',
                'not-a-sheet',
            );
            expect(appSchedulerModel.createScheduler).not.toHaveBeenCalled();
        });

        test.each([
            [SchedulerFormat.IMAGE, {}],
            [SchedulerFormat.CSV, { formatted: true, limit: 'table' }],
            [SchedulerFormat.XLSX, { formatted: true, limit: 'table' }],
        ] as const)(
            'does not run the live Drive-file check for %s app schedulers',
            async (format, options) => {
                const { appService, assertFileIsGoogleSheet } =
                    buildAppService();

                await appService.createAppScheduler(
                    appActor,
                    appUuid,
                    appSchedulerPayload(format, options),
                );

                expect(assertFileIsGoogleSheet).not.toHaveBeenCalled();
            },
        );

        test('should reject gsheets deliveries with non-gsheets options', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await expect(
                appService.createAppScheduler(
                    appActor,
                    appUuid,
                    appSchedulerPayload(SchedulerFormat.GSHEETS, {
                        formatted: true,
                        limit: 'table',
                    }),
                ),
            ).rejects.toThrowError(ParameterError);

            expect(appSchedulerModel.createScheduler).not.toHaveBeenCalled();
        });

        test('should reject a PDF delivery for an app with no PDF export', async () => {
            const { appService, appSchedulerModel } = buildAppService({
                registersPdfExport: false,
            });

            await expect(
                appService.createAppScheduler(
                    appActor,
                    appUuid,
                    appSchedulerPayload(SchedulerFormat.PDF, {}),
                ),
            ).rejects.toThrowError(ParameterError);

            expect(appSchedulerModel.createScheduler).not.toHaveBeenCalled();
        });

        test('should keep other formats available for an app with no PDF export', async () => {
            const { appService, appSchedulerModel } = buildAppService({
                registersPdfExport: false,
            });

            await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.IMAGE, {}),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalled();
        });

        test('should accept a PDF delivery for an app that registers a PDF export', async () => {
            const { appService, appSchedulerModel } = buildAppService({
                registersPdfExport: true,
            });

            await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.PDF, {}),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalled();
        });

        // Gsheets syncs are stateless — enforced here so the sync edit
        // path's clear-on-omit write to app_state stays a provable
        // null -> null no-op instead of an accidental invariant.
        test('should reject a gsheets delivery that carries app state', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await expect(
                appService.createAppScheduler(appActor, appUuid, {
                    ...appSchedulerPayload(SchedulerFormat.GSHEETS, {
                        gdriveId: 'gdrive-1',
                        gdriveName: 'My sheet',
                        gdriveOrganizationName: 'My org',
                        url: 'https://docs.google.com/spreadsheets/d/gdrive-1',
                    }),
                    appState: { tab: 'revenue' },
                } as unknown as Parameters<
                    SchedulerService['createAppScheduler']
                >[2]),
            ).rejects.toThrowError(ParameterError);

            expect(appSchedulerModel.createScheduler).not.toHaveBeenCalled();
        });

        test('should accept a gsheets delivery with app state explicitly null', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await appService.createAppScheduler(appActor, appUuid, {
                ...appSchedulerPayload(SchedulerFormat.GSHEETS, {
                    gdriveId: 'gdrive-1',
                    gdriveName: 'My sheet',
                    gdriveOrganizationName: 'My org',
                    url: 'https://docs.google.com/spreadsheets/d/gdrive-1',
                }),
                appState: null,
            } as unknown as Parameters<
                SchedulerService['createAppScheduler']
            >[2]);

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({ format: SchedulerFormat.GSHEETS }),
            );
        });

        test('should still accept app state on csv/xlsx deliveries', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await appService.createAppScheduler(appActor, appUuid, {
                ...appSchedulerPayload(SchedulerFormat.CSV, {
                    formatted: true,
                    limit: 'table',
                }),
                appState: { tab: 'revenue' },
            } as unknown as Parameters<
                SchedulerService['createAppScheduler']
            >[2]);

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({
                    format: SchedulerFormat.CSV,
                    appState: { tab: 'revenue' },
                }),
            );
        });

        // The sync entry point already gates on this ability client-side;
        // this makes the raw API enforce it too.
        test('should reject gsheets creation without the GoogleSheets ability', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await expect(
                appService.createAppScheduler(
                    appActorWithoutGoogleSheetsAbility,
                    appUuid,
                    appSchedulerPayload(SchedulerFormat.GSHEETS, {
                        gdriveId: 'gdrive-1',
                        gdriveName: 'My sheet',
                        gdriveOrganizationName: 'My org',
                        url: 'https://docs.google.com/spreadsheets/d/gdrive-1',
                    }),
                ),
            ).rejects.toThrowError(ForbiddenError);

            expect(appSchedulerModel.createScheduler).not.toHaveBeenCalled();
        });

        test('should not require the GoogleSheets ability for csv app scheduler creation', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await appService.createAppScheduler(
                appActorWithoutGoogleSheetsAbility,
                appUuid,
                appSchedulerPayload(SchedulerFormat.CSV, {
                    formatted: true,
                    limit: 'table',
                }),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({ format: SchedulerFormat.CSV }),
            );
        });

        test.each([500, 0, -1])(
            'should reject a numeric csv limit of %s',
            async (limit) => {
                const { appService, appSchedulerModel } = buildAppService();

                await expect(
                    appService.createAppScheduler(
                        appActor,
                        appUuid,
                        appSchedulerPayload(SchedulerFormat.CSV, {
                            formatted: true,
                            limit,
                        }),
                    ),
                ).rejects.toThrowError(ParameterError);

                expect(
                    appSchedulerModel.createScheduler,
                ).not.toHaveBeenCalled();
            },
        );

        test('should accept a csv limit of all', async () => {
            const { appService, appSchedulerModel } = buildAppService();

            await appService.createAppScheduler(
                appActor,
                appUuid,
                appSchedulerPayload(SchedulerFormat.CSV, {
                    formatted: true,
                    limit: 'all',
                }),
            );

            expect(appSchedulerModel.createScheduler).toHaveBeenCalledWith(
                expect.objectContaining({
                    format: SchedulerFormat.CSV,
                    appUuid,
                }),
            );
        });

        // The generic PATCH /schedulers path is the only way to edit an app
        // scheduler, so the format gate has to hold there too.
        const buildAppUpdateService = ({
            existingFormat = SchedulerFormat.IMAGE,
            registersPdfExport,
        }: {
            existingFormat?: SchedulerFormat;
            registersPdfExport?: boolean;
        } = {}) => {
            const existingAppScheduler = {
                ...chartSchedulerInPrivateSpace,
                savedChartUuid: null,
                appUuid,
                appName: 'Sales App',
                format: existingFormat,
                options: {},
            };
            const appUpdateSchedulerModel = {
                getScheduler: vi.fn(async () => existingAppScheduler),
                updateScheduler: vi.fn(async () => ({
                    ...existingAppScheduler,
                    targets: [],
                })),
                deleteScheduledLogs: vi.fn(async () => {}),
            };
            const addScheduledDeliveryJob = vi.fn(async () => ({}));
            const appUpdateService = new SchedulerService({
                sendSchedulerNotice: vi.fn(),
                lightdashConfig: lightdashConfigMock,
                analytics: analyticsMock,
                schedulerModel:
                    appUpdateSchedulerModel as unknown as SchedulerModel,
                dashboardModel: {} as DashboardModel,
                savedChartModel: {} as SavedChartModel,
                savedSqlModel: {} as SavedSqlModel,
                appModel: {
                    findAppByUuid: vi.fn(async () => appRow),
                    getLatestReadyVersion: vi.fn(async () => ({
                        data_references: { registersPdfExport },
                    })),
                } as unknown as AppModel,
                projectModel: {
                    get: vi.fn(async () => ({ schedulerTimezone: 'UTC' })),
                } as unknown as ProjectModel,
                schedulerClient: {
                    deleteScheduledJobs: vi.fn(async () => {}),
                    generateDailyJobsForScheduler: vi.fn(async () => {}),
                    addScheduledDeliveryJob,
                } as unknown as SchedulerClient,
                slackClient: {
                    joinChannels: vi.fn(async () => {}),
                } as unknown as SlackClient,
                emailClient: {
                    canSendEmail: vi.fn(() => false),
                } as unknown as EmailClient,
                userModel: {} as UserModel,
                googleDriveClient: {} as GoogleDriveClient,
                userService: {} as UserService,
                jobModel: {} as JobModel,
                spacePermissionService:
                    spacePermissionService as unknown as SpacePermissionService,
            });
            return {
                appUpdateService,
                appUpdateSchedulerModel,
                addScheduledDeliveryJob,
            };
        };

        const appUpdateActor = () =>
            buildUser([
                {
                    subject: 'ScheduledDeliveries',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
            ]);

        const appUpdatePayload = (format: SchedulerFormat, options: unknown) =>
            ({
                name: 'scheduler',
                cron: '0 0 * * *',
                timezone: 'UTC',
                format,
                options,
                targets: [],
            }) as unknown as UpdateSchedulerAndTargetsWithoutId;

        test('should accept a PDF format change on the generic update path', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            await appUpdateService.updateScheduler(
                appUpdateActor(),
                'schedulerUuid',
                appUpdatePayload(SchedulerFormat.PDF, {}),
            );

            expect(appUpdateSchedulerModel.updateScheduler).toHaveBeenCalled();
        });

        test('should reject a switch to PDF for an app with no PDF export', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService({ registersPdfExport: false });

            await expect(
                appUpdateService.updateScheduler(
                    appUpdateActor(),
                    'schedulerUuid',
                    appUpdatePayload(SchedulerFormat.PDF, {}),
                ),
            ).rejects.toThrowError(ParameterError);

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).not.toHaveBeenCalled();
        });

        test('should keep an existing PDF delivery editable after the app drops its PDF export', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService({
                    existingFormat: SchedulerFormat.PDF,
                    registersPdfExport: false,
                });

            await appUpdateService.updateScheduler(
                appUpdateActor(),
                'schedulerUuid',
                appUpdatePayload(SchedulerFormat.PDF, {}),
            );

            expect(appUpdateSchedulerModel.updateScheduler).toHaveBeenCalled();
        });

        test('should not queue a saved PDF delivery once the app has dropped its PDF export', async () => {
            const { appUpdateService, addScheduledDeliveryJob } =
                buildAppUpdateService({
                    existingFormat: SchedulerFormat.PDF,
                    registersPdfExport: false,
                });
            const actor = buildUser([
                {
                    subject: 'ScheduledDeliveries',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
                {
                    subject: 'DataApp',
                    action: ['view'],
                    conditions: { organizationUuid },
                },
            ]);

            await expect(
                appUpdateService.sendSchedulerByUuid(actor, 'schedulerUuid'),
            ).rejects.toThrowError(ParameterError);

            expect(addScheduledDeliveryJob).not.toHaveBeenCalled();
        });

        test('should reject a PDF update with a webhook destination', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            await expect(
                appUpdateService.updateScheduler(
                    appUpdateActor(),
                    'schedulerUuid',
                    {
                        ...appUpdatePayload(SchedulerFormat.PDF, {}),
                        targets: [{ webhook: 'https://example.com/hook' }],
                    } as unknown as UpdateSchedulerAndTargetsWithoutId,
                ),
            ).rejects.toThrowError(ParameterError);

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).not.toHaveBeenCalled();
        });

        test('should reject a numeric csv limit change on the generic update path', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            await expect(
                appUpdateService.updateScheduler(
                    appUpdateActor(),
                    'schedulerUuid',
                    appUpdatePayload(SchedulerFormat.CSV, {
                        formatted: true,
                        limit: 500,
                    }),
                ),
            ).rejects.toThrowError(ParameterError);

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).not.toHaveBeenCalled();
        });

        test('should allow a csv limit of all on the generic update path', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            await appUpdateService.updateScheduler(
                appUpdateActor(),
                'schedulerUuid',
                appUpdatePayload(SchedulerFormat.CSV, {
                    formatted: true,
                    limit: 'all',
                }),
            );

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    schedulerUuid: 'schedulerUuid',
                    format: SchedulerFormat.CSV,
                }),
                expect.objectContaining({
                    actorUserUuid: appUpdateActor().userUuid,
                    organizationUuid,
                    projectUuid,
                }),
            );
        });

        test('should allow an image app scheduler update on the generic update path', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            await appUpdateService.updateScheduler(
                appUpdateActor(),
                'schedulerUuid',
                appUpdatePayload(SchedulerFormat.IMAGE, { withPdf: false }),
            );

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    schedulerUuid: 'schedulerUuid',
                    format: SchedulerFormat.IMAGE,
                }),
                expect.objectContaining({
                    actorUserUuid: appUpdateActor().userUuid,
                    organizationUuid,
                    projectUuid,
                }),
            );
        });

        // validateGoogleSheet: false isolates the format-gate check from the
        // live Drive file check, which isn't part of this validation matrix.
        test('should allow a gsheets app scheduler update on the generic update path', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            const actor = buildUser([
                {
                    subject: 'ScheduledDeliveries',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
                {
                    subject: 'GoogleSheets',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
            ]);

            await appUpdateService.updateScheduler(
                actor,
                'schedulerUuid',
                appUpdatePayload(SchedulerFormat.GSHEETS, {
                    gdriveId: 'gdrive-1',
                    gdriveName: 'My sheet',
                    gdriveOrganizationName: 'My org',
                    url: 'https://docs.google.com/spreadsheets/d/gdrive-1',
                }),
                { validateGoogleSheet: false },
            );

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    schedulerUuid: 'schedulerUuid',
                    format: SchedulerFormat.GSHEETS,
                }),
                expect.objectContaining({
                    actorUserUuid: appUpdateActor().userUuid,
                    organizationUuid,
                    projectUuid,
                }),
            );
        });

        test('should reject a gsheets app scheduler update that carries app state', async () => {
            const { appUpdateService, appUpdateSchedulerModel } =
                buildAppUpdateService();

            const actor = buildUser([
                {
                    subject: 'ScheduledDeliveries',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
                {
                    subject: 'GoogleSheets',
                    action: ['manage'],
                    conditions: { organizationUuid },
                },
            ]);

            await expect(
                appUpdateService.updateScheduler(
                    actor,
                    'schedulerUuid',
                    {
                        ...appUpdatePayload(SchedulerFormat.GSHEETS, {
                            gdriveId: 'gdrive-1',
                            gdriveName: 'My sheet',
                            gdriveOrganizationName: 'My org',
                            url: 'https://docs.google.com/spreadsheets/d/gdrive-1',
                        }),
                        appState: { tab: 'revenue' },
                    },
                    { validateGoogleSheet: false },
                ),
            ).rejects.toThrowError(ParameterError);

            expect(
                appUpdateSchedulerModel.updateScheduler,
            ).not.toHaveBeenCalled();
        });
    });
});

describe('checkForStuckJobs', () => {
    const HOUR_MS = 60 * 60 * 1000;
    const runningJob = (id: string, lockedHoursAgo: number) => ({
        id,
        taskIdentifier: 'handleScheduledDelivery',
        lockedAt: new Date(Date.now() - lockedHoursAgo * HOUR_MS),
        lockedBy: `worker-${id}`,
        runAt: new Date(Date.now() - lockedHoursAgo * HOUR_MS),
        schedulerUuid: null,
        projectUuid: null,
        organizationUuid,
        userUuid: null,
        jobUuid: null,
    });
    const buildStuckJobService = (
        jobs: ReturnType<typeof runningJob>[],
        stuckJobCheckBatchSize = 500,
    ) => {
        const client = {
            getRecentRunningJobs: vi.fn(
                async ({
                    afterId,
                    limit,
                }: {
                    afterId: string | null;
                    limit: number;
                }) =>
                    jobs
                        .filter(
                            ({ id }) =>
                                afterId === null ||
                                Number(id) > Number(afterId),
                        )
                        .slice(0, limit),
            ),
            failJobs: vi.fn(async (released: { id: string }[]) =>
                released.map(({ id }) => id),
            ),
        };
        const model = { logSchedulerJob: vi.fn(async () => {}) };
        const service = new SchedulerService({
            sendSchedulerNotice: vi.fn(),
            lightdashConfig: {
                ...lightdashConfigMock,
                scheduler: {
                    ...lightdashConfigMock.scheduler,
                    stuckJobCheckBatchSize,
                },
            },
            analytics: analyticsMock,
            schedulerModel: model as unknown as SchedulerModel,
            dashboardModel: {} as DashboardModel,
            savedChartModel: {} as SavedChartModel,
            savedSqlModel: {} as SavedSqlModel,
            appModel: {} as AppModel,
            projectModel: {} as ProjectModel,
            schedulerClient: client as unknown as SchedulerClient,
            slackClient: {} as SlackClient,
            emailClient: {} as EmailClient,
            userModel: {} as UserModel,
            googleDriveClient: {} as GoogleDriveClient,
            userService: {} as UserService,
            jobModel: {} as JobModel,
            spacePermissionService: {} as SpacePermissionService,
        });
        return { service, client, model };
    };

    it('releases a stuck job locked past graphile job expiry with its stored worker id', async () => {
        const { service, client, model } = buildStuckJobService([
            runningJob('old', 5),
        ]);
        await expect(service.checkForStuckJobs()).resolves.toEqual({
            runningCount: 1,
            warningCount: 0,
            errorCount: 1,
        });
        expect(client.failJobs).toHaveBeenCalledExactlyOnceWith(
            [{ id: 'old', lockedBy: 'worker-old' }],
            expect.stringContaining('4 hours'),
        );
        expect(model.logSchedulerJob).toHaveBeenCalledOnce();
    });

    it('logs but does not release a stuck job that may still be running', async () => {
        const { service, client, model } = buildStuckJobService([
            runningJob('young', 1.2),
            runningJob('fresh', 0.6),
        ]);
        await expect(service.checkForStuckJobs()).resolves.toEqual({
            runningCount: 2,
            warningCount: 1,
            errorCount: 1,
        });
        expect(model.logSchedulerJob).toHaveBeenCalledOnce();
        expect(client.failJobs).not.toHaveBeenCalled();
    });

    it('releases every dead lock in batches of the configured size', async () => {
        const jobs = Array.from({ length: 251 }, (_, i) =>
            runningJob(String(i + 1), 5),
        );
        const { service, client } = buildStuckJobService(jobs, 100);
        await expect(service.checkForStuckJobs()).resolves.toEqual({
            runningCount: 251,
            warningCount: 0,
            errorCount: 251,
        });
        const released = client.failJobs.mock.calls.flatMap(([batch]) =>
            batch.map(({ id }) => id),
        );
        expect(new Set(released)).toEqual(new Set(jobs.map(({ id }) => id)));
        for (const [batch] of client.failJobs.mock.calls) {
            expect(batch.length).toBeLessThanOrEqual(100);
        }
    });
});
