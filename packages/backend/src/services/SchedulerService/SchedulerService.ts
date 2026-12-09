import { subject } from '@casl/ability';
import {
    APP_PDF_EXPORT_UNSUPPORTED_ERROR,
    assertIsAccountWithOrg,
    CreateSchedulerAndTargets,
    CreateSchedulerLog,
    DATA_APP_VIZ_TEMPLATE,
    ForbiddenError,
    getErrorMessage,
    getSchedulerResourcePath,
    getSchedulerResourceTypeAndId,
    getStoredParameterControlValues,
    getTimezoneLabel,
    getTotalFilterRules,
    getTzMinutesOffset,
    GoogleSheetsScopeError,
    GoogleSheetsTransientError,
    GsheetExportProgress,
    InvalidUser,
    isAppScheduler,
    isChartScheduler,
    isCreateSchedulerGoogleChatTarget,
    isCreateSchedulerMsTeamsTarget,
    isCreateSchedulerSlackTarget,
    isDashboardScheduler,
    isSchedulerCsvOptions,
    isSchedulerGsheetsOptions,
    isSqlChartScheduler,
    isUserWithOrg,
    isValidFrequency,
    isValidSchedulerAppState,
    isValidTimezone,
    JobStatusType,
    KnexPaginateArgs,
    KnexPaginatedData,
    MAX_SCHEDULER_APP_STATE_CHARS,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    ScheduledJobs,
    Scheduler,
    SchedulerAndTargets,
    SchedulerCronUpdate,
    SchedulerFilters,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerOptions,
    SchedulerResourceType,
    SchedulerRun,
    SchedulerRunLogsResponse,
    SchedulerRunStatus,
    SchedulerTaskName,
    SchedulerWithLogs,
    SendNowScheduler,
    SessionUser,
    UnexpectedGoogleSheetsError,
    UpdateSchedulerAndTargetsWithoutId,
    UserSchedulersSummary,
    type Account,
    type PersistedDataAppDataReferences,
    type SchedulerAppState,
} from '@lightdash/common';
import cronstrue from 'cronstrue';
import {
    LightdashAnalytics,
    SchedulerDashboardUpsertEvent,
    SchedulerUpsertEvent,
} from '../../analytics/LightdashAnalytics';
import EmailClient from '../../clients/EmailClient/EmailClient';
import { GoogleDriveClient } from '../../clients/Google/GoogleDriveClient';
import { SlackClient } from '../../clients/Slack/SlackClient';
import { LightdashConfig } from '../../config/parseConfig';
import {
    getSchedulerTargetType,
    SchedulerLogDb,
} from '../../database/entities/scheduler';
import { AppModel } from '../../models/AppModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { JobModel } from '../../models/JobModel/JobModel';
import type { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SavedSqlModel } from '../../models/SavedSqlModel';
import { SchedulerModel } from '../../models/SchedulerModel';
import { UserModel } from '../../models/UserModel';
import {
    SchedulerClient,
    type RunningJob,
} from '../../scheduler/SchedulerClient';
import { getAdjustedCronByOffset } from '../../utils/cronUtils';
import {
    matchesSchedulerEmailUnsubscribeSignature,
    parseSchedulerEmailUnsubscribeToken,
    SCHEDULER_EMAIL_UNSUBSCRIBE_PATH,
    signSchedulerEmailUnsubscribe,
} from '../../utils/schedulerEmailUnsubscribe';
import { validateSchedulerWebhookTargets } from '../../utils/schedulerWebhookValidation';
import { BaseService } from '../BaseService';
import type { SoftDeleteOptions } from '../SoftDeletableService';
import type { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { UserService } from '../UserService';
import { assertCanReplaceChartFilters } from './chartFilterOverridesAccess';
import type {
    SchedulerNoticeChannel,
    SchedulerNoticeDelivery,
    SchedulerNotification,
} from './SchedulerNotifications';

type SendSchedulerNotice = (
    notice: SchedulerNotification,
    channel: SchedulerNoticeChannel,
) => Promise<void>;

type SchedulerServiceArguments = {
    sendSchedulerNotice: SendSchedulerNotice;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    schedulerModel: SchedulerModel;
    dashboardModel: DashboardModel;
    savedChartModel: SavedChartModel;
    savedSqlModel: SavedSqlModel;
    appModel: AppModel;
    projectModel: ProjectModel;
    schedulerClient: SchedulerClient;
    slackClient: SlackClient;
    emailClient: EmailClient;
    userModel: UserModel;
    googleDriveClient: GoogleDriveClient;
    userService: UserService;
    jobModel: JobModel;
    spacePermissionService: SpacePermissionService;
    // EE only: the app source scan, re-run lazily when the stored one is
    // stale. Core builds have no data apps and leave it undefined.
    getAppVersionDataReferences?: (
        appUuid: string,
        version: number,
    ) => Promise<PersistedDataAppDataReferences | null>;
};

type GoogleSheetValidationOptions = {
    validateGoogleSheet: boolean;
};

export type SchedulerProjectContext = {
    projectUuid: string;
    organizationUuid: string;
    spaceUuid: string | null;
};

export class SchedulerService extends BaseService {
    lightdashConfig: LightdashConfig;

    analytics: LightdashAnalytics;

    schedulerModel: SchedulerModel;

    dashboardModel: DashboardModel;

    savedChartModel: SavedChartModel;

    savedSqlModel: SavedSqlModel;

    appModel: AppModel;

    schedulerClient: SchedulerClient;

    slackClient: SlackClient;

    emailClient: EmailClient;

    projectModel: ProjectModel;

    userModel: UserModel;

    googleDriveClient: GoogleDriveClient;

    userService: UserService;

    jobModel: JobModel;

    spacePermissionService: SpacePermissionService;

    private readonly sendSchedulerNotice: SendSchedulerNotice;

    private readonly getAppVersionDataReferences: SchedulerServiceArguments['getAppVersionDataReferences'];

    constructor({
        sendSchedulerNotice,
        lightdashConfig,
        analytics,
        schedulerModel,
        dashboardModel,
        savedChartModel,
        savedSqlModel,
        appModel,
        schedulerClient,
        slackClient,
        emailClient,
        projectModel,
        userModel,
        googleDriveClient,
        userService,
        jobModel,
        spacePermissionService,
        getAppVersionDataReferences,
    }: SchedulerServiceArguments) {
        super();
        this.sendSchedulerNotice = sendSchedulerNotice;
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.schedulerModel = schedulerModel;
        this.dashboardModel = dashboardModel;
        this.savedChartModel = savedChartModel;
        this.savedSqlModel = savedSqlModel;
        this.appModel = appModel;
        this.schedulerClient = schedulerClient;
        this.slackClient = slackClient;
        this.emailClient = emailClient;
        this.projectModel = projectModel;
        this.userModel = userModel;
        this.googleDriveClient = googleDriveClient;
        this.userService = userService;
        this.jobModel = jobModel;
        this.spacePermissionService = spacePermissionService;
        this.getAppVersionDataReferences = getAppVersionDataReferences;
    }

    public async getSchedulerProjectContext(
        scheduler: Scheduler | CreateSchedulerAndTargets | SendNowScheduler,
    ): Promise<SchedulerProjectContext> {
        if (isChartScheduler(scheduler)) {
            const { projectUuid, organizationUuid, spaceUuid } =
                await this.savedChartModel.getSummary(scheduler.savedChartUuid);
            return { projectUuid, organizationUuid, spaceUuid };
        }
        if (isDashboardScheduler(scheduler)) {
            const { projectUuid, organizationUuid, spaceUuid } =
                await this.dashboardModel.getSummaryByUuid(
                    scheduler.dashboardUuid,
                );
            return { projectUuid, organizationUuid, spaceUuid };
        }
        if (isSqlChartScheduler(scheduler)) {
            const sqlChart = await this.savedSqlModel.getByUuid(
                scheduler.savedSqlUuid,
                {},
            );
            return {
                projectUuid: sqlChart.project.projectUuid,
                organizationUuid: sqlChart.organization.organizationUuid,
                spaceUuid: sqlChart.space.uuid,
            };
        }
        if (isAppScheduler(scheduler)) {
            const app = await this.appModel.findAppByUuid(scheduler.appUuid);
            if (!app) {
                throw new NotFoundError(`App not found: ${scheduler.appUuid}`);
            }
            return {
                projectUuid: app.project_uuid,
                organizationUuid: app.organization_uuid,
                spaceUuid: null,
            };
        }
        throw new ParameterError('Invalid scheduler type');
    }

    private getSchedulerResourceUrl(
        scheduler: Scheduler,
        projectUuid: string,
    ): string | undefined {
        const { siteUrl } = this.lightdashConfig;
        if (isChartScheduler(scheduler)) {
            return `${siteUrl}/projects/${projectUuid}/saved/${scheduler.savedChartUuid}/view?scheduler_uuid=${scheduler.schedulerUuid}`;
        }
        if (isDashboardScheduler(scheduler)) {
            return `${siteUrl}/projects/${projectUuid}/dashboards/${scheduler.dashboardUuid}/view?scheduler_uuid=${scheduler.schedulerUuid}`;
        }
        return undefined;
    }

    private async notifySchedulerOwnerOfModification(
        modifyingUser: SessionUser,
        scheduler: Scheduler,
        projectUuid: string,
        actionVerb: 'updated' | 'deleted' | 'enabled' | 'disabled',
    ): Promise<void> {
        if (modifyingUser.userUuid === scheduler.createdBy) {
            return;
        }
        try {
            if (!this.emailClient.canSendEmail()) {
                this.logger.info(
                    `Skipping scheduler-owner notification: email transporter is not configured`,
                    {
                        schedulerUuid: scheduler.schedulerUuid,
                        ownerUuid: scheduler.createdBy,
                        actionVerb,
                    },
                );
                return;
            }
            const owner = await this.userModel.getUserDetailsByUuid(
                scheduler.createdBy,
            );
            if (!owner.email) {
                this.logger.info(
                    `Skipping scheduler-owner notification: owner has no email on record`,
                    {
                        schedulerUuid: scheduler.schedulerUuid,
                        ownerUuid: scheduler.createdBy,
                        actionVerb,
                    },
                );
                return;
            }
            await this.emailClient.sendSchedulerModifiedByOtherUserEmail({
                recipient: owner.email,
                modifyingUserName:
                    `${modifyingUser.firstName} ${modifyingUser.lastName}`.trim(),
                schedulerName: scheduler.name,
                actionVerb,
                timestamp: `${new Date().toLocaleString('en-US', {
                    dateStyle: 'long',
                    timeStyle: 'short',
                    timeZone: 'UTC',
                })} UTC`,
                resourceUrl: this.getSchedulerResourceUrl(
                    scheduler,
                    projectUuid,
                ),
            });
        } catch (error) {
            this.logger.error(
                `Failed to notify scheduler owner ${scheduler.createdBy} of ${actionVerb} action on scheduler ${scheduler.schedulerUuid}`,
                { error },
            );
        }
    }

    // Deliveries run as their owner, so only an org admin may hand one to another user
    private assertCanAssignSchedulerOwner(
        user: SessionUser,
        auditedAbility: ReturnType<BaseService['createAuditedAbility']>,
        organizationUuid: string,
        newOwnerUserUuid: string,
    ): void {
        if (newOwnerUserUuid === user.userUuid) {
            return;
        }
        if (user.serviceAccount) {
            throw new ForbiddenError(
                'Service accounts cannot reassign scheduled deliveries to another user',
            );
        }
        if (
            auditedAbility.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid,
                    metadata: { newOwnerUserUuid },
                }),
            )
        ) {
            throw new ForbiddenError(
                'Only organization admins can reassign scheduled deliveries to another user',
            );
        }
    }

    private async notifyNewSchedulerOwner(
        assigningUser: SessionUser,
        newOwner: SessionUser,
        schedulerCount: number,
    ): Promise<void> {
        if (
            assigningUser.userUuid === newOwner.userUuid ||
            schedulerCount === 0
        ) {
            return;
        }
        try {
            if (!this.emailClient.canSendEmail() || !newOwner.email) {
                this.logger.info(
                    'Skipping new scheduler owner notification: no email transporter or recipient email',
                    { newOwnerUserUuid: newOwner.userUuid },
                );
                return;
            }
            const assignedBy =
                `${assigningUser.firstName} ${assigningUser.lastName}`.trim();
            const title = 'You now own scheduled deliveries';
            const deliveries = `${schedulerCount} scheduled ${schedulerCount === 1 ? 'delivery' : 'deliveries'}`;
            const intro = `${assignedBy} made you the owner of ${deliveries}. They are paused because they will run with your access. Check the recipients of each delivery in your scheduled deliveries, then turn it on. If you did not expect this, contact an organization admin.`;
            await this.emailClient.sendGenericNotificationEmail(
                [newOwner.email],
                title,
                title,
                intro,
            );
        } catch (error) {
            this.logger.error(
                `Failed to notify new scheduler owner ${newOwner.userUuid}`,
                { error },
            );
        }
    }

    private async checkUserCanUpdateSchedulerResource(
        user: SessionUser,
        schedulerUuid: string,
        sendNow: boolean = false,
    ): Promise<{
        scheduler: Scheduler;
        resource: {
            projectUuid: string;
            organizationUuid: string;
            spaceUuid: string | null;
        };
    }> {
        // admins can manage all scheduled deliveries,
        // everyone below can only manage their own scheduled deliveries
        const scheduler = await this.schedulerModel.getScheduler(schedulerUuid);
        const resource = await this.getSchedulerProjectContext(scheduler);
        const { organizationUuid, projectUuid } = resource;

        // If sendNow is true, we need to check if the user has permissions to `create` instead of `manage`
        // This allows editors to send schedulers they didn't create themselves
        const action = sendNow ? 'create' : 'manage';
        const auditedAbility = this.createAuditedAbility(user);
        const canManageDeliveries = auditedAbility.can(
            action,
            subject('ScheduledDeliveries', {
                organizationUuid,
                projectUuid,
                userUuid: scheduler.createdBy,
                metadata: {
                    schedulerUuid,
                    createdByUserUuid: scheduler.createdBy,
                },
            }),
        );

        if (!canManageDeliveries) {
            throw new ForbiddenError();
        }

        const canManageGoogleSheets = auditedAbility.can(
            action,
            subject('GoogleSheets', {
                organizationUuid,
                projectUuid,
                metadata: {
                    schedulerUuid,
                    schedulerFormat: scheduler.format,
                },
            }),
        );

        if (
            !canManageGoogleSheets &&
            scheduler.format === SchedulerFormat.GSHEETS
        ) {
            throw new ForbiddenError();
        }

        return { scheduler, resource };
    }

    // Public entry point for callers outside SchedulerService (e.g. the EE
    // AI-augmentation sub-resource) that need the same manage:ScheduledDeliveries
    // check the update path enforces.
    async checkUserCanManageScheduler(
        user: SessionUser,
        schedulerUuid: string,
    ): Promise<{
        scheduler: Scheduler;
        resource: {
            projectUuid: string;
            organizationUuid: string;
            spaceUuid: string | null;
        };
    }> {
        return this.checkUserCanUpdateSchedulerResource(user, schedulerUuid);
    }

    private async checkViewResource(
        user: SessionUser,
        scheduler: Pick<
            CreateSchedulerAndTargets,
            'savedChartUuid' | 'dashboardUuid' | 'savedSqlUuid' | 'appUuid'
        >,
    ) {
        const auditedAbility = this.createAuditedAbility(user);
        if (scheduler.savedChartUuid) {
            const { organizationUuid, spaceUuid, projectUuid, dashboardUuid } =
                await this.savedChartModel.getSummary(scheduler.savedChartUuid);

            const { inheritsFromOrgOrProject, access } =
                await this.spacePermissionService.resolveAccess(user.userUuid, {
                    type: 'chart',
                    chartUuid: scheduler.savedChartUuid,
                    dashboardUuid,
                    spaceUuid,
                });
            if (
                auditedAbility.cannot(
                    'view',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject,
                        access,
                        metadata: {
                            savedChartUuid: scheduler.savedChartUuid,
                        },
                    }),
                )
            )
                throw new ForbiddenError();
        } else if (scheduler.dashboardUuid) {
            const {
                uuid: dashboardUuid,
                organizationUuid,
                spaceUuid,
                projectUuid,
            } = await this.dashboardModel.getByIdOrSlug(
                scheduler.dashboardUuid,
            );
            const { inheritsFromOrgOrProject, access } =
                await this.spacePermissionService.resolveAccess(user.userUuid, {
                    type: 'dashboard',
                    dashboardUuid,
                    spaceUuid,
                });

            if (
                auditedAbility.cannot(
                    'view',
                    subject('Dashboard', {
                        organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject,
                        access,
                        metadata: {
                            dashboardUuid: scheduler.dashboardUuid,
                        },
                    }),
                )
            )
                throw new ForbiddenError();
        } else if (scheduler.savedSqlUuid) {
            const sqlChart = await this.savedSqlModel.getByUuid(
                scheduler.savedSqlUuid,
                {},
            );
            const { organizationUuid } = sqlChart.organization;
            const { projectUuid } = sqlChart.project;
            const spaceUuid = sqlChart.space.uuid;

            const { inheritsFromOrgOrProject, access } =
                await this.spacePermissionService.resolveAccess(user.userUuid, {
                    type: 'sqlChart',
                    savedSqlUuid: scheduler.savedSqlUuid,
                    spaceUuid,
                });
            if (
                auditedAbility.cannot(
                    'view',
                    subject('SavedChart', {
                        organizationUuid,
                        projectUuid,
                        inheritsFromOrgOrProject,
                        access,
                        metadata: {
                            savedSqlUuid: scheduler.savedSqlUuid,
                        },
                    }),
                )
            )
                throw new ForbiddenError();
        } else if (scheduler.appUuid) {
            const app = await this.appModel.findAppByUuid(scheduler.appUuid);
            if (!app) {
                throw new NotFoundError(`App not found: ${scheduler.appUuid}`);
            }
            const spaceContext = app.space_uuid
                ? await this.spacePermissionService.resolveAccess(
                      user.userUuid,
                      { type: 'space', spaceUuid: app.space_uuid },
                  )
                : {};
            if (
                auditedAbility.cannot(
                    'view',
                    subject('DataApp', {
                        organizationUuid: app.organization_uuid,
                        projectUuid: app.project_uuid,
                        createdByUserUuid: app.created_by_user_uuid,
                        ...spaceContext,
                        metadata: {
                            appUuid: scheduler.appUuid,
                            createdByUserUuid: app.created_by_user_uuid,
                        },
                    }),
                )
            )
                throw new ForbiddenError();
        } else {
            throw new ParameterError(
                'Missing savedChartUuid, dashboardUuid, savedSqlUuid, and appUuid on scheduler',
            );
        }
    }

    async getAllSchedulers(): Promise<SchedulerAndTargets[]> {
        return this.schedulerModel.getAllSchedulers();
    }

    async getSchedulers(
        user: SessionUser,
        projectUuid: string,
        paginateArgs?: KnexPaginateArgs,
        searchQuery?: string,
        sort?: { column: string; direction: 'asc' | 'desc' },
        filters?: {
            createdByUserUuids?: string[];
            formats?: string[];
            resourceType?: 'chart' | 'dashboard';
            resourceUuids?: string[];
            destinations?: string[];
            needsAttention?: boolean;
            enabled?: boolean;
        },
        includeLatestRun?: boolean,
    ): Promise<KnexPaginatedData<SchedulerAndTargets[]>> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const projectSummary = await this.projectModel.getSummary(projectUuid);
        // Only allow editors to view all schedulers
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const schedulers = await this.schedulerModel.getSchedulers({
            projectUuid,
            organizationUuid: projectSummary.organizationUuid,
            paginateArgs,
            searchQuery,
            sort,
            filters,
        });

        if (!includeLatestRun) {
            return schedulers;
        }

        return this.schedulerModel.attachLatestRunToSchedulers(schedulers);
    }

    // App state is user-supplied JSON destined for a render URL — reject
    // anything that isn't a plain object within the shareable-URL size cap.
    private static validateAppState(appState: unknown): void {
        if (appState === undefined || appState === null) return;
        if (!isValidSchedulerAppState(appState)) {
            throw new ParameterError(
                `App state must be a plain JSON object under ${MAX_SCHEDULER_APP_STATE_CHARS} characters`,
            );
        }
    }

    // The filters column is stored per resource type: a rule list for
    // dashboards, a Filters tree for charts. A mismatched shape would be
    // persisted as-is and break the next delivery.
    private static validateFiltersShape(
        existing: Scheduler,
        filters: SchedulerFilters | undefined,
    ): void {
        if (filters === undefined) return;
        if (isDashboardScheduler(existing) && !Array.isArray(filters)) {
            throw new ParameterError(
                'Dashboard delivery filters must be a list of filter rules',
            );
        }
        if (isChartScheduler(existing) && Array.isArray(filters)) {
            throw new ParameterError(
                'Chart delivery filters must be a dimensions, metrics and table calculations object',
            );
        }
    }

    // App deliveries render the app once and materialise whatever queries it ran.
    // 'table' delivers each query's own (possibly capped) result; 'all' re-runs
    // capped queries unbounded at delivery time. Numeric limits stay rejected —
    // a single row cap makes no sense across an app's heterogeneous queries.
    private static validateAppSchedulerDelivery(scheduler: {
        format: SchedulerFormat;
        options: SchedulerOptions;
        appState?: SchedulerAppState | null;
    }): void {
        const allowedFormats = [
            SchedulerFormat.IMAGE,
            SchedulerFormat.PDF,
            SchedulerFormat.CSV,
            SchedulerFormat.XLSX,
            SchedulerFormat.GSHEETS,
        ];
        if (!allowedFormats.includes(scheduler.format)) {
            throw new ParameterError(
                'Data app schedulers support image, pdf, csv, xlsx and google sheets deliveries',
            );
        }
        if (
            isSchedulerCsvOptions(scheduler.options) &&
            scheduler.options.limit !== 'table' &&
            scheduler.options.limit !== 'all'
        ) {
            throw new ParameterError(
                "Data app deliveries only support the 'table' or 'all' row limit",
            );
        }
        // Gsheets syncs have no csv/limit semantics — same options shape check
        // chart/dashboard gsheets schedulers get on the create/update paths.
        if (
            scheduler.format === SchedulerFormat.GSHEETS &&
            !isSchedulerGsheetsOptions(scheduler.options)
        ) {
            throw new ParameterError(
                'Google Sheets format requires valid gsheets options',
            );
        }
        // Gsheets syncs always render the app's default state. Enforcing
        // this turns "no UI path currently writes appState onto a GSHEETS
        // scheduler" from an accidental invariant into a real one, so
        // updateScheduler's clear-on-omit write to app_state stays a
        // provable null -> null no-op on every sync edit.
        if (
            scheduler.format === SchedulerFormat.GSHEETS &&
            scheduler.appState != null
        ) {
            throw new ParameterError(
                "Google Sheets syncs render the app's default state; app state is not supported",
            );
        }
    }

    /** Both delivery handlers reject PDFs for webhook destinations at run
     *  time, so saving one would only ever produce failed runs. */
    private static validatePdfDeliveryTargets(
        format: SchedulerFormat,
        targets: Array<Parameters<typeof isCreateSchedulerMsTeamsTarget>[0]>,
    ): void {
        if (format !== SchedulerFormat.PDF) return;
        const hasWebhookTargets = targets.some(
            (target) =>
                isCreateSchedulerMsTeamsTarget(target) ||
                isCreateSchedulerGoogleChatTarget(target),
        );
        if (hasWebhookTargets) {
            throw new ParameterError(
                'PDF format is not supported with MS Teams or Google Chat destinations',
            );
        }
    }

    /**
     * PDF deliveries send the app's own PDF build. Rejects only when the
     * source scan says the latest ready version registers none — a version
     * whose scan is unavailable passes and falls back to the send-time error.
     * Call after the access checks: the answer reveals app internals.
     */
    private async validateAppPdfExport(
        appUuid: string,
        format: SchedulerFormat,
    ): Promise<void> {
        if (format !== SchedulerFormat.PDF) return;
        const latestReady = await this.appModel.getLatestReadyVersion(appUuid);
        if (!latestReady) return;
        // A failed scan must never block a delivery.
        const dataReferences = this.getAppVersionDataReferences
            ? await this.getAppVersionDataReferences(
                  appUuid,
                  latestReady.version,
              ).catch(() => null)
            : latestReady.data_references;
        if (dataReferences?.registersPdfExport === false) {
            throw new ParameterError(APP_PDF_EXPORT_UNSUPPORTED_ERROR);
        }
    }

    private async checkAppScheduledDeliveryAccess(
        user: SessionUser,
        appUuid: string,
    ) {
        const app = await this.appModel.findAppByUuid(appUuid);
        if (!app) {
            throw new NotFoundError(`App not found: ${appUuid}`);
        }
        const auditedAbility = this.createAuditedAbility(user);
        const spaceContext = app.space_uuid
            ? await this.spacePermissionService.resolveAccess(user.userUuid, {
                  type: 'space',
                  spaceUuid: app.space_uuid,
              })
            : {};
        if (
            auditedAbility.cannot(
                'view',
                subject('DataApp', {
                    organizationUuid: app.organization_uuid,
                    projectUuid: app.project_uuid,
                    createdByUserUuid: app.created_by_user_uuid,
                    ...spaceContext,
                    metadata: {
                        appUuid,
                        createdByUserUuid: app.created_by_user_uuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (
            auditedAbility.cannot(
                'create',
                subject('ScheduledDeliveries', {
                    organizationUuid: app.organization_uuid,
                    projectUuid: app.project_uuid,
                    metadata: {
                        appUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return app;
    }

    async getAppSchedulers(
        user: SessionUser,
        appUuid: string,
        includeLatestRun?: boolean,
    ): Promise<SchedulerAndTargets[]> {
        const app = await this.checkAppScheduledDeliveryAccess(user, appUuid);
        // Same narrowing as the chart/SQL chart lists — without `manage` you
        // only see the deliveries you created, not other users' recipients.
        const canManageAll = this.createAuditedAbility(user).can(
            'manage',
            subject('ScheduledDeliveries', {
                organizationUuid: app.organization_uuid,
                projectUuid: app.project_uuid,
            }),
        );
        const schedulers = await this.schedulerModel.getAppSchedulers(
            appUuid,
            canManageAll ? undefined : user.userUuid,
        );

        if (!includeLatestRun) {
            return schedulers;
        }

        return this.schedulerModel.attachLatestRunToSchedulerList(schedulers);
    }

    async createAppScheduler(
        user: SessionUser,
        appUuid: string,
        newScheduler: Omit<
            CreateSchedulerAndTargets,
            | 'createdBy'
            | 'savedChartUuid'
            | 'dashboardUuid'
            | 'savedSqlUuid'
            | 'appUuid'
        >,
        { validateGoogleSheet }: GoogleSheetValidationOptions = {
            validateGoogleSheet: true,
        },
    ): Promise<SchedulerAndTargets> {
        const app = await this.checkAppScheduledDeliveryAccess(user, appUuid);

        // Chart types render inside charts, so chart/dashboard schedulers
        // already cover them — a standalone delivery of a chart type has
        // nothing to deliver. The UI never offers this; guard the API too.
        if (app.template === DATA_APP_VIZ_TEMPLATE) {
            throw new ParameterError(
                'Custom chart types cannot have scheduled deliveries',
            );
        }

        SchedulerService.validateAppSchedulerDelivery(newScheduler);
        SchedulerService.validatePdfDeliveryTargets(
            newScheduler.format,
            newScheduler.targets,
        );
        await this.validateAppPdfExport(appUuid, newScheduler.format);
        if (!isValidFrequency(newScheduler.cron)) {
            throw new ParameterError(
                'Frequency not allowed, custom input is limited to hourly',
            );
        }
        if (!isValidTimezone(newScheduler.timezone)) {
            throw new ParameterError('Timezone string is not valid');
        }
        SchedulerService.validateAppState(
            'appState' in newScheduler ? newScheduler.appState : undefined,
        );

        // Live-validate the target file, same as chart/dashboard scheduler
        // creation — validateAppSchedulerDelivery above already guarantees
        // gsheets-shaped options here, the inner check is only for narrowing.
        if (
            newScheduler.format === SchedulerFormat.GSHEETS &&
            validateGoogleSheet &&
            isSchedulerGsheetsOptions(newScheduler.options)
        ) {
            try {
                const refreshToken = await this.userService.getRefreshToken(
                    user.userUuid,
                );
                await this.googleDriveClient.assertFileIsGoogleSheet(
                    refreshToken,
                    newScheduler.options.gdriveId,
                );
            } catch (error) {
                if (error instanceof UnexpectedGoogleSheetsError) {
                    throw error; // Already has clear user-facing message
                }
                if (error instanceof GoogleSheetsTransientError) {
                    throw error; // Allow transient errors to propagate for retry
                }
                if (error instanceof GoogleSheetsScopeError) {
                    throw error; // Allow scope errors to propagate for frontend re-auth handling
                }
                if (error instanceof NotFoundError) {
                    throw new GoogleSheetsScopeError(
                        `Google sheet not found or you don't have permission to access it.`,
                    );
                }
                throw new MissingConfigError(
                    'Unable to validate Google Sheets file. Please ensure you have connected your Google account.',
                );
            }
        }

        // Same ability gate chart/dashboard gsheets scheduler creation
        // requires — the sync entry point already checks this client-side,
        // this makes the raw API enforce it too, not just the UI.
        if (newScheduler.format === SchedulerFormat.GSHEETS) {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('GoogleSheets', {
                        organizationUuid: app.organization_uuid,
                        projectUuid: app.project_uuid,
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
        }

        const scheduler = await this.schedulerModel.createScheduler({
            ...newScheduler,
            createdBy: user.userUuid,
            savedChartUuid: null,
            dashboardUuid: null,
            savedSqlUuid: null,
            appUuid,
        });

        // Same as the chart/dashboard create paths: enqueue the fires left
        // today, otherwise the scheduler stays dormant until the nightly cron.
        // Non-fatal — the scheduler exists, and the nightly cron or an enable
        // toggle recovers today's jobs.
        try {
            const { schedulerTimezone: defaultTimezone } =
                await this.projectModel.get(app.project_uuid);
            await this.schedulerClient.generateDailyJobsForScheduler(
                scheduler,
                {
                    organizationUuid: app.organization_uuid,
                    projectUuid: app.project_uuid,
                    userUuid: user.userUuid,
                },
                defaultTimezone,
            );
        } catch (e) {
            this.logger.warn(
                `Unable to generate daily jobs for new app scheduler ${
                    scheduler.schedulerUuid
                }: ${getErrorMessage(e)}`,
            );
        }

        return scheduler;
    }

    async getScheduler(
        user: SessionUser,
        schedulerUuid: string,
    ): Promise<SchedulerAndTargets> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const scheduler =
            await this.schedulerModel.getSchedulerAndTargets(schedulerUuid);
        await this.checkViewResource(user, scheduler);
        return scheduler;
    }

    async getEmailUnsubscribeUrl({
        schedulerUuid,
        schedulerEmailTargetUuid,
        recipient,
    }: {
        schedulerUuid: string | undefined;
        schedulerEmailTargetUuid: string | undefined;
        recipient: string;
    }): Promise<string | undefined> {
        if (!schedulerUuid || !schedulerEmailTargetUuid) return undefined;

        const key =
            await this.schedulerModel.getOrCreateEmailTargetUnsubscribeKey({
                schedulerUuid,
                schedulerEmailTargetUuid,
                recipient,
            });
        if (!key) return undefined;

        const signature = signSchedulerEmailUnsubscribe({
            key,
            schedulerUuid,
            schedulerEmailTargetUuid,
            recipient,
        });
        const url = new URL(this.lightdashConfig.siteUrl);
        url.pathname = `${url.pathname.replace(/\/$/, '')}${SCHEDULER_EMAIL_UNSUBSCRIBE_PATH}`;
        url.search = '';
        url.hash = `${schedulerEmailTargetUuid}.${signature}`;
        return url.href;
    }

    async unsubscribeEmailTarget(token: unknown): Promise<string | null> {
        const parsed = parseSchedulerEmailUnsubscribeToken(token);
        if (!parsed) return null;

        const target = await this.schedulerModel.getEmailTarget(
            parsed.targetUuid,
        );
        if (!target?.unsubscribe_key) return null;

        const signature = signSchedulerEmailUnsubscribe({
            key: target.unsubscribe_key,
            schedulerUuid: target.scheduler_uuid,
            schedulerEmailTargetUuid: target.scheduler_email_target_uuid,
            recipient: target.recipient,
        });
        if (
            !matchesSchedulerEmailUnsubscribeSignature(
                signature,
                parsed.signature,
            )
        ) {
            return null;
        }

        return (await this.schedulerModel.unsubscribeEmailTarget(target))
            ? target.scheduler_uuid
            : null;
    }

    async getUnsubscribedDeliveryUrl(
        schedulerUuid: string,
        user: SessionUser,
    ): Promise<string | undefined> {
        if (!isUserWithOrg(user)) return undefined;

        try {
            const scheduler =
                await this.schedulerModel.getScheduler(schedulerUuid);
            await this.checkViewResource(user, scheduler);

            const projectUuid =
                scheduler.projectUuid ??
                (await this.getSchedulerProjectContext(scheduler)).projectUuid;
            const { resourceType, resourceId } =
                getSchedulerResourceTypeAndId(scheduler);
            const path = getSchedulerResourcePath(
                projectUuid,
                resourceType,
                resourceId,
            );
            const param = scheduler.thresholds?.length
                ? 'threshold_uuid'
                : 'scheduler_uuid';
            const query = new URLSearchParams({ [param]: schedulerUuid });
            return `${this.lightdashConfig.siteUrl.replace(/\/$/, '')}${path}?${query}`;
        } catch (error) {
            if (!(
                error instanceof ForbiddenError ||
                error instanceof NotFoundError
            )) {
                this.logger.warn(
                    'Failed to resolve delivery after unsubscribe',
                    {
                        schedulerUuid,
                        error: getErrorMessage(error),
                    },
                );
            }
            return undefined;
        }
    }

    async getUserSchedulers(
        user: SessionUser,
        paginateArgs?: KnexPaginateArgs,
        searchQuery?: string,
        sort?: { column: string; direction: 'asc' | 'desc' },
        filters?: {
            formats?: string[];
            resourceType?: 'chart' | 'dashboard';
            resourceUuids?: string[];
            destinations?: string[];
            needsAttention?: boolean;
            enabled?: boolean;
        },
        includeLatestRun?: boolean,
    ): Promise<KnexPaginatedData<SchedulerAndTargets[]>> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        // A user might not be able to create scheduled permissions on the org level but on a specific project
        // level. The check here makes sure that the user has the ability to create a scheduled delivery at least somewhere.
        // Since the service returns specifically the user's scheduled deliveries, this is completely intended behavior.
        const auditedAbility = this.createAuditedAbility(user);
        if (auditedAbility.cannot('create', 'ScheduledDeliveries')) {
            throw new ForbiddenError();
        }

        const schedulers = await this.schedulerModel.getSchedulers({
            organizationUuid: user.organizationUuid,
            paginateArgs,
            searchQuery,
            sort,
            filters: {
                ...filters,
                createdByUserUuids: [user.userUuid],
            },
        });

        if (!includeLatestRun) {
            return schedulers;
        }

        return this.schedulerModel.attachLatestRunToSchedulers(schedulers);
    }

    async getSchedulerDefaultTimezone(schedulerUuid: string | undefined) {
        if (!schedulerUuid) return 'UTC'; // When it is sendNow there is not schedulerUuid

        const scheduler =
            await this.schedulerModel.getSchedulerAndTargets(schedulerUuid);
        return this.getSchedulerDefaultTimezoneForScheduler(scheduler);
    }

    async getSchedulerDefaultTimezoneForScheduler(
        scheduler: SchedulerAndTargets,
        projectContext?: SchedulerProjectContext,
    ) {
        const { projectUuid } =
            projectContext ??
            (await this.getSchedulerProjectContext(scheduler));
        const project = await this.projectModel.get(projectUuid);
        return project.schedulerTimezone;
    }

    async updateScheduler(
        user: SessionUser,
        schedulerUuid: string,
        updatedScheduler: UpdateSchedulerAndTargetsWithoutId,
        { validateGoogleSheet }: GoogleSheetValidationOptions = {
            validateGoogleSheet: true,
        },
    ): Promise<SchedulerAndTargets> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        if (!isValidFrequency(updatedScheduler.cron)) {
            throw new ParameterError(
                'Frequency not allowed, custom input is limited to hourly',
            );
        }

        if (!isValidTimezone(updatedScheduler.timezone)) {
            throw new ParameterError('Timezone string is not valid');
        }

        if (
            !updatedScheduler.targets ||
            !Array.isArray(updatedScheduler.targets)
        ) {
            throw new ParameterError(
                'Targets is required and must be an array',
            );
        }

        SchedulerService.validateAppState(updatedScheduler.appState);

        // Validate Google Sheets file if format is GSHEETS
        if (updatedScheduler.format === SchedulerFormat.GSHEETS) {
            if (!isSchedulerGsheetsOptions(updatedScheduler.options)) {
                throw new ParameterError(
                    'Google Sheets format requires valid gsheets options',
                );
            }

            if (validateGoogleSheet) {
                try {
                    const refreshToken = await this.userService.getRefreshToken(
                        user.userUuid,
                    );
                    await this.googleDriveClient.assertFileIsGoogleSheet(
                        refreshToken,
                        updatedScheduler.options.gdriveId,
                    );
                } catch (error) {
                    if (error instanceof UnexpectedGoogleSheetsError) {
                        throw error; // Already has clear user-facing message
                    }
                    if (error instanceof GoogleSheetsTransientError) {
                        throw error; // Allow transient errors to propagate for retry
                    }
                    if (error instanceof GoogleSheetsScopeError) {
                        throw error; // Allow scope errors to propagate for frontend re-auth handling
                    }
                    if (error instanceof NotFoundError) {
                        throw new GoogleSheetsScopeError(
                            `Google sheet not found or you don't have permission to access it.`,
                        );
                    }
                    throw new MissingConfigError(
                        'Unable to validate Google Sheets file. Please ensure you have connected your Google account.',
                    );
                }
            }
        }

        // Validate PDF format is not used with webhook destinations
        SchedulerService.validatePdfDeliveryTargets(
            updatedScheduler.format,
            updatedScheduler.targets,
        );

        const {
            scheduler: existingScheduler,
            resource: { organizationUuid, projectUuid },
        } = await this.checkUserCanUpdateSchedulerResource(user, schedulerUuid);

        SchedulerService.validateFiltersShape(
            existingScheduler,
            updatedScheduler.filters,
        );
        if (
            isChartScheduler(existingScheduler) &&
            updatedScheduler.filters &&
            !Array.isArray(updatedScheduler.filters)
        ) {
            assertCanReplaceChartFilters({
                ability: this.createAuditedAbility(user),
                chart: await this.savedChartModel.get(
                    existingScheduler.savedChartUuid,
                ),
                schedulerFilters: updatedScheduler.filters,
            });
        }

        if (isAppScheduler(existingScheduler)) {
            SchedulerService.validateAppSchedulerDelivery(updatedScheduler);
            // Only on a switch to PDF: an existing PDF delivery stays editable
            // after the app drops its export.
            if (existingScheduler.format !== SchedulerFormat.PDF) {
                await this.validateAppPdfExport(
                    existingScheduler.appUuid,
                    updatedScheduler.format,
                );
            }
        }

        if (updatedScheduler.format === SchedulerFormat.GSHEETS) {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('GoogleSheets', {
                        organizationUuid,
                        projectUuid,
                        metadata: {
                            schedulerUuid,
                            schedulerFormat: updatedScheduler.format,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
        }

        await this.schedulerClient.deleteScheduledJobs(schedulerUuid, {
            organizationUuid,
            projectUuid,
            userUuid: user.userUuid,
        });
        await this.schedulerModel.deleteScheduledLogs(schedulerUuid);

        const scheduler = await this.schedulerModel.updateScheduler({
            ...updatedScheduler,
            schedulerUuid,
        });
        const updateSchedulerEventData:
            | SchedulerUpsertEvent
            | SchedulerDashboardUpsertEvent = {
            userId: user.userUuid,
            event: 'scheduler.updated',
            properties: {
                projectId: projectUuid,
                organizationId: organizationUuid,
                schedulerId: scheduler.schedulerUuid,
                ...getSchedulerResourceTypeAndId(scheduler),
                cronExpression: scheduler.cron,
                format: scheduler.format,
                cronString: cronstrue.toString(scheduler.cron, {
                    verbose: true,
                    throwExceptionOnParseError: false,
                }),
                targets:
                    scheduler.format === SchedulerFormat.GSHEETS
                        ? []
                        : scheduler.targets.map(getSchedulerTargetType),
                ...(isDashboardScheduler(scheduler) && {
                    filtersUpdatedNum: scheduler.filters
                        ? scheduler.filters.length
                        : 0,
                }),
                ...(isChartScheduler(scheduler) && {
                    filtersUpdatedNum: scheduler.filters
                        ? getTotalFilterRules(scheduler.filters).length
                        : 0,
                }),
                timeZone: getTimezoneLabel(scheduler.timezone),
                includeLinks: scheduler.includeLinks !== false,
                plainTextEmail: scheduler.plainTextEmail === true,
                isThresholdAlert: (scheduler.thresholds?.length ?? 0) > 0,
                useCachedResults: scheduler.useCachedResults === true,
            },
        };
        this.analytics.track(updateSchedulerEventData);
        await this.slackClient.joinChannels(
            user.organizationUuid,
            SchedulerModel.getSlackChannels(scheduler.targets),
        );

        // We only generate jobs if the scheduler is enabled
        if (scheduler.enabled) {
            const { schedulerTimezone: defaultTimezone } =
                await this.projectModel.get(projectUuid);

            await this.schedulerClient.generateDailyJobsForScheduler(
                scheduler,
                {
                    organizationUuid,
                    projectUuid,
                    userUuid: user.userUuid,
                },
                defaultTimezone,
            );
        }

        await this.notifySchedulerOwnerOfModification(
            user,
            scheduler,
            projectUuid,
            'updated',
        );

        return scheduler;
    }

    async deliverSchedulerNotice({
        schedulerUuid,
        event,
        channel,
    }: SchedulerNoticeDelivery): Promise<void> {
        const scheduler = await this.schedulerModel.getScheduler(schedulerUuid);
        const { projectUuid, organizationUuid } = scheduler.projectUuid
            ? await this.projectModel.getSummary(scheduler.projectUuid)
            : await this.getSchedulerProjectContext(scheduler);
        const search = new URLSearchParams({
            needsAttention: 'true',
            nameSearch: scheduler.name,
        });
        let deliveryUrl = `${this.lightdashConfig.siteUrl}/generalSettings/projectManagement/${projectUuid}/scheduledDeliveries?${search}`;
        if (channel === 'inApp') {
            const { resourceType, resourceId } =
                getSchedulerResourceTypeAndId(scheduler);
            const path = getSchedulerResourcePath(
                projectUuid,
                resourceType,
                resourceId,
            );
            deliveryUrl = `${path}?scheduler_uuid=${schedulerUuid}${event.type === 'deliveryPaused' ? '' : '&isSync=true'}`;
        }
        await this.sendSchedulerNotice(
            {
                organizationUuid,
                schedulerUuid,
                ownerUuid: scheduler.createdBy,
                schedulerName: scheduler.name,
                deliveryUrl,
                event,
            },
            channel,
        );
    }

    async setSchedulerEnabled(
        user: SessionUser,
        schedulerUuid: string,
        enabled: boolean,
        automaticallyDisabledReason: string | null = null,
    ): Promise<SchedulerAndTargets> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const {
            resource: { organizationUuid, projectUuid },
        } = await this.checkUserCanUpdateSchedulerResource(user, schedulerUuid);

        // Remove scheduled jobs, even if the scheduler is not enabled
        await this.schedulerClient.deleteScheduledJobs(schedulerUuid, {
            organizationUuid,
            projectUuid,
            userUuid: user.userUuid,
        });
        await this.schedulerModel.deleteScheduledLogs(schedulerUuid);

        const scheduler = await this.schedulerModel.setSchedulerEnabled(
            schedulerUuid,
            enabled,
            automaticallyDisabledReason,
        );

        if (enabled) {
            const defaultTimezone =
                await this.getSchedulerDefaultTimezone(schedulerUuid);

            // If the scheduler is enabled, we need to generate the daily jobs
            await this.schedulerClient.generateDailyJobsForScheduler(
                scheduler,
                {
                    organizationUuid,
                    projectUuid,
                    userUuid: scheduler.createdBy,
                },
                defaultTimezone,
            );
        }

        await this.notifySchedulerOwnerOfModification(
            user,
            scheduler,
            projectUuid,
            enabled ? 'enabled' : 'disabled',
        );

        return scheduler;
    }

    // Not reachable over the API while the controller rejects reassignment
    async reassignSchedulerOwner(
        user: SessionUser,
        projectUuid: string,
        schedulerUuids: string[],
        newOwnerUserUuid: string,
    ): Promise<SchedulerAndTargets[]> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        if (schedulerUuids.length === 0) {
            throw new ParameterError('At least one scheduler UUID is required');
        }

        // Get project to validate it exists and get organizationUuid
        const projectSummary = await this.projectModel.getSummary(projectUuid);
        const { organizationUuid } = projectSummary;

        // Validate all schedulers belong to the project
        const schedulers = await this.schedulerModel.getSchedulersByUuid(
            projectUuid,
            schedulerUuids,
        );

        if (schedulers.length !== schedulerUuids.length) {
            const foundUuids = new Set(schedulers.map((s) => s.schedulerUuid));
            const missingUuids = schedulerUuids.filter(
                (uuid) => !foundUuids.has(uuid),
            );
            throw new NotFoundError(
                `Schedulers not found or not in project: ${missingUuids.join(
                    ', ',
                )}`,
            );
        }

        // Check user has manage:ScheduledDeliveries permission for each scheduler
        // Admins can manage all schedulers, editors can only manage their own
        const auditedAbility = this.createAuditedAbility(user);
        this.assertCanAssignSchedulerOwner(
            user,
            auditedAbility,
            organizationUuid,
            newOwnerUserUuid,
        );
        for (const scheduler of schedulers) {
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid,
                        projectUuid,
                        userUuid: scheduler.createdBy,
                        metadata: {
                            schedulerUuid: scheduler.schedulerUuid,
                            createdByUserUuid: scheduler.createdBy,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }

            if (
                scheduler.format === SchedulerFormat.GSHEETS &&
                auditedAbility.cannot(
                    'manage',
                    subject('GoogleSheets', {
                        organizationUuid,
                        projectUuid,
                        metadata: {
                            schedulerUuid: scheduler.schedulerUuid,
                            schedulerFormat: scheduler.format,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
        }

        // Validate new owner exists, is a member of the organization, and can create scheduled deliveries
        let newOwner: SessionUser | undefined;

        try {
            newOwner = await this.userModel.findSessionUserAndOrgByUuid(
                newOwnerUserUuid,
                organizationUuid,
            );
        } catch (error) {
            // `findSessionUserAndOrgByUuid` throws invalid user, we convert it here to NotFoundError - related issue: https://github.com/lightdash/lightdash/issues/11603
            if (error instanceof InvalidUser) {
                throw new NotFoundError(
                    'New owner not found or not a member of the organization',
                );
            }

            throw error;
        }

        if (!newOwner) {
            throw new NotFoundError(
                'New owner not found or not a member of the organization',
            );
        }

        if (!newOwner.isActive) {
            throw new ForbiddenError('New owner must be an active user');
        }

        if (
            // eslint-disable-next-line lightdash/no-direct-ability-check -- Checking newOwner's capability, not caller's access control. Caller's manage check is audited above.
            newOwner.ability.cannot(
                'create',
                subject('ScheduledDeliveries', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'New owner does not have permission to create scheduled deliveries',
            );
        }

        // Check if any schedulers are GSHEETS format - new owner must be able to
        // create Google Sheets syncs and have an active Google connection
        const hasGsheetsSchedulers = schedulers.some(
            (s) => s.format === SchedulerFormat.GSHEETS,
        );
        if (hasGsheetsSchedulers) {
            if (
                // eslint-disable-next-line lightdash/no-direct-ability-check -- Checking newOwner's capability, not caller's access control. Caller's manage check is audited above.
                newOwner.ability.cannot(
                    'create',
                    subject('GoogleSheets', {
                        organizationUuid,
                        projectUuid,
                    }),
                )
            ) {
                throw new ForbiddenError(
                    'New owner does not have permission to create Google Sheets scheduled deliveries',
                );
            }

            try {
                await this.userService.getRefreshToken(newOwnerUserUuid);
            } catch (error) {
                if (error instanceof NotFoundError) {
                    throw new ForbiddenError(
                        'New owner must have an active Google connection to take ownership of Google Sheets scheduled deliveries',
                    );
                }
                throw error;
            }
        }

        // Update ownership
        await this.schedulerModel.updateOwner(schedulerUuids, newOwnerUserUuid);

        // Fetch and return updated schedulers with targets
        const updatedSchedulers = await this.schedulerModel.getSchedulersByUuid(
            projectUuid,
            schedulerUuids,
        );

        // Track analytics event
        this.analytics.track({
            userId: user.userUuid,
            event: 'scheduler.ownership_reassigned',
            properties: {
                projectId: projectUuid,
                organizationId: organizationUuid,
                schedulerUuids,
                newOwnerUserUuid,
            },
        });
        this.logger.info('Scheduled deliveries reassigned', {
            actorUserUuid: user.userUuid,
            organizationUuid,
            projectUuid,
            schedulerUuids,
            previousOwnerUserUuids: [
                ...new Set(schedulers.map((s) => s.createdBy)),
            ],
            newOwnerUserUuid,
        });
        await this.notifyNewSchedulerOwner(user, newOwner, schedulers.length);

        return updatedSchedulers;
    }

    async deleteScheduler(
        user: SessionUser,
        schedulerUuid: string,
    ): Promise<void> {
        const {
            scheduler,
            resource: { organizationUuid, projectUuid },
        } = await this.checkUserCanUpdateSchedulerResource(user, schedulerUuid);
        await this.schedulerClient.deleteScheduledJobs(schedulerUuid, {
            organizationUuid,
            projectUuid,
            userUuid: user.userUuid,
        });

        // Always hard-delete: UI scheduler deletion is permanent.
        // Soft delete only happens via cascade from chart/dashboard soft-delete.
        await this.schedulerModel.deleteScheduler(schedulerUuid);
        await this.schedulerModel.deleteScheduledLogs(schedulerUuid);

        this.analytics.track({
            userId: user.userUuid,
            event: 'scheduler.deleted',
            properties: {
                projectId: projectUuid,
                organizationId: organizationUuid,
                schedulerId: scheduler.schedulerUuid,
                ...getSchedulerResourceTypeAndId(scheduler),
                softDelete: false,
            },
        });

        await this.notifySchedulerOwnerOfModification(
            user,
            scheduler,
            projectUuid,
            'deleted',
        );
    }

    /**
     * Cascade soft-delete schedulers belonging to a chart.
     * Called from SavedChartService.delete() which already checked
     * the user can delete the parent chart.
     */
    async softDeleteByChartUuid(
        user: SessionUser,
        chartUuid: string,
        context: { projectUuid: string; organizationUuid: string },
        options?: SoftDeleteOptions,
    ): Promise<void> {
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'manage', {
                type: 'ScheduledDeliveries',
                metadata: { savedChartUuid: chartUuid },
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
            });
        } else {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid: context.organizationUuid,
                        projectUuid: context.projectUuid,
                        metadata: {
                            savedChartUuid: chartUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `User ${user.userUuid} cannot manage scheduled deliveries for cascade soft-delete on chart ${chartUuid}`,
                );
            }
        }

        const deletedSchedulers =
            await this.schedulerModel.softDeleteByChartUuid(
                chartUuid,
                user.userUuid,
            );
        for (const s of deletedSchedulers) {
            this.analytics.track({
                userId: user.userUuid,
                event: 'scheduler.deleted',
                properties: {
                    projectId: context.projectUuid,
                    organizationId: context.organizationUuid,
                    schedulerId: s.scheduler_uuid,
                    resourceType: SchedulerResourceType.CHART,
                    resourceId: chartUuid,
                    softDelete: true,
                },
            });
        }
    }

    /**
     * Cascade soft-delete schedulers belonging to a dashboard.
     * Called from DashboardService.delete() which already checked
     * the user can delete the parent dashboard.
     */
    async softDeleteByDashboardUuid(
        user: SessionUser,
        dashboardUuid: string,
        context: { projectUuid: string; organizationUuid: string },
        options?: SoftDeleteOptions,
    ): Promise<void> {
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'manage', {
                type: 'ScheduledDeliveries',
                metadata: { dashboardUuid },
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
            });
        } else {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid: context.organizationUuid,
                        projectUuid: context.projectUuid,
                        metadata: {
                            dashboardUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `User ${user.userUuid} cannot manage scheduled deliveries for cascade soft-delete on dashboard ${dashboardUuid}`,
                );
            }
        }

        const deletedSchedulers =
            await this.schedulerModel.softDeleteByDashboardUuid(
                dashboardUuid,
                user.userUuid,
            );
        for (const s of deletedSchedulers) {
            this.analytics.track({
                userId: user.userUuid,
                event: 'scheduler.deleted',
                properties: {
                    projectId: context.projectUuid,
                    organizationId: context.organizationUuid,
                    schedulerId: s.scheduler_uuid,
                    resourceType: SchedulerResourceType.DASHBOARD,
                    resourceId: dashboardUuid,
                    softDelete: true,
                },
            });
        }
    }

    /**
     * Cascade restore schedulers belonging to a chart.
     * Called from SavedChartService.restore().
     */
    async restoreByChartUuid(
        user: SessionUser,
        chartUuid: string,
        context: { projectUuid: string; organizationUuid: string },
        options?: SoftDeleteOptions,
    ): Promise<void> {
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'manage', {
                type: 'ScheduledDeliveries',
                metadata: { savedChartUuid: chartUuid },
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
            });
        } else {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid: context.organizationUuid,
                        projectUuid: context.projectUuid,
                        metadata: {
                            savedChartUuid: chartUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `User ${user.userUuid} cannot manage scheduled deliveries for cascade restore on chart ${chartUuid}`,
                );
            }
        }

        const restoredSchedulers =
            await this.schedulerModel.restoreByChartUuid(chartUuid);
        for (const s of restoredSchedulers) {
            this.analytics.track({
                userId: user.userUuid,
                event: 'scheduler.restored',
                properties: {
                    projectId: context.projectUuid,
                    organizationId: context.organizationUuid,
                    schedulerId: s.scheduler_uuid,
                    resourceType: SchedulerResourceType.CHART,
                    resourceId: chartUuid,
                },
            });
        }
    }

    /**
     * Cascade restore schedulers belonging to a dashboard.
     * Called from DashboardService.restore().
     */
    async restoreByDashboardUuid(
        user: SessionUser,
        dashboardUuid: string,
        context: { projectUuid: string; organizationUuid: string },
        options?: SoftDeleteOptions,
    ): Promise<void> {
        if (options?.bypassPermissions) {
            this.logBypassEvent(user, 'manage', {
                type: 'ScheduledDeliveries',
                metadata: { dashboardUuid },
                organizationUuid: context.organizationUuid,
                projectUuid: context.projectUuid,
            });
        } else {
            const auditedAbility = this.createAuditedAbility(user);
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid: context.organizationUuid,
                        projectUuid: context.projectUuid,
                        metadata: {
                            dashboardUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError(
                    `User ${user.userUuid} cannot manage scheduled deliveries for cascade restore on dashboard ${dashboardUuid}`,
                );
            }
        }

        const restoredSchedulers =
            await this.schedulerModel.restoreByDashboardUuid(dashboardUuid);
        for (const s of restoredSchedulers) {
            this.analytics.track({
                userId: user.userUuid,
                event: 'scheduler.restored',
                properties: {
                    projectId: context.projectUuid,
                    organizationId: context.organizationUuid,
                    schedulerId: s.scheduler_uuid,
                    resourceType: SchedulerResourceType.DASHBOARD,
                    resourceId: dashboardUuid,
                },
            });
        }
    }

    /** @deprecated Only used by the deprecated scheduler jobs endpoint, which will be removed without replacement. */
    async getScheduledJobs(
        user: SessionUser,
        schedulerUuid: string,
    ): Promise<ScheduledJobs[]> {
        await this.checkUserCanUpdateSchedulerResource(user, schedulerUuid);
        return this.schedulerClient.getScheduledJobs(schedulerUuid);
    }

    async logSchedulerJob(log: CreateSchedulerLog): Promise<void> {
        await this.schedulerModel.logSchedulerJob(log);
    }

    async getGsheetExportStatus(user: SessionUser, jobId: string) {
        const job = await this.schedulerModel.getGsheetExportStatus(
            jobId,
            user.userUuid,
        );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('JobStatus', {
                    projectUuid: job.details?.projectUuid,
                    organizationUuid: job.details?.organizationUuid,
                    createdByUserUuid: job.details?.createdByUserUuid,
                    metadata: {
                        jobId,
                        createdByUserUuid: job.details?.createdByUserUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        if (job.status === 'error') {
            throw new NotFoundError(
                job.details?.userFacingError ??
                    'This export could not be completed.',
            );
        }
        return job;
    }

    async updateGsheetExportProgress(
        jobId: string,
        progress: GsheetExportProgress,
    ): Promise<void> {
        await this.schedulerModel.updateGsheetExportProgress(jobId, progress);
    }

    /** @deprecated Only used by the deprecated scheduler logs endpoint; use getSchedulerRuns instead. */
    async getSchedulerLogs(
        user: SessionUser,
        projectUuid: string,
        paginateArgs?: KnexPaginateArgs,
        searchQuery?: string,
        filters?: {
            statuses?: SchedulerJobStatus[];
            createdByUserUuids?: string[];
            destinations?: string[];
        },
    ): Promise<KnexPaginatedData<SchedulerWithLogs>> {
        const projectSummary = await this.projectModel.getSummary(projectUuid);
        // Only allow editors to view scheduler logs
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const schedulerLogs = await this.schedulerModel.getSchedulerLogs({
            projectUuid,
            paginateArgs,
            searchQuery,
            filters,
        });

        this.analytics.track({
            userId: user.userUuid,
            event: 'scheduled_deliveries.dashboard_viewed',
            properties: {
                projectId: projectUuid,
                organizationId: user.organizationUuid,
                numScheduledDeliveries: schedulerLogs.data.schedulers.length,
            },
        });
        return schedulerLogs;
    }

    async getJobStatus(
        account: Account,
        jobId: string,
    ): Promise<Pick<SchedulerLogDb, 'status' | 'details'>> {
        assertIsAccountWithOrg(account);
        const job = await this.schedulerModel.getJobStatus(jobId);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'view',
                subject('JobStatus', {
                    organizationUuid: job.details?.organizationUuid,
                    projectUuid: job.details?.projectUuid,
                    createdByUserUuid: job.details?.createdByUserUuid,
                    metadata: {
                        jobId,
                        createdByUserUuid: job.details?.createdByUserUuid,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { status: job.status, details: job.details };
    }

    async setJobStatus(
        jobId: string,
        status: SchedulerJobStatus,
    ): Promise<void> {
        await this.schedulerModel.setJobStatus(jobId, status);
    }

    async sendScheduler(user: SessionUser, scheduler: SendNowScheduler) {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        if (!scheduler.name) {
            throw new ParameterError(
                'You must give a name to this scheduled delivery',
            );
        }
        if (
            scheduler.targets.length === 0 &&
            scheduler.format !== SchedulerFormat.GSHEETS
        ) {
            throw new ParameterError(
                'You must specify at least 1 destination before sending a scheduled delivery',
            );
        }
        if (!isValidTimezone(scheduler.timezone)) {
            throw new ParameterError('Timezone string is not valid');
        }

        await validateSchedulerWebhookTargets(scheduler.targets);

        // Validate PDF format is not used with webhook destinations
        SchedulerService.validatePdfDeliveryTargets(
            scheduler.format,
            scheduler.targets,
        );

        // Send-now payloads can be unsaved, so the create/update format gate
        // never runs for them otherwise.
        if (isAppScheduler(scheduler)) {
            SchedulerService.validateAppSchedulerDelivery(scheduler);
        }

        const { organizationUuid, projectUuid } =
            await this.getSchedulerProjectContext(scheduler);

        await this.checkViewResource(user, scheduler);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('ScheduledDeliveries', {
                    organizationUuid,
                    projectUuid,
                    metadata: getSchedulerResourceTypeAndId(scheduler),
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (isAppScheduler(scheduler)) {
            await this.validateAppPdfExport(
                scheduler.appUuid,
                scheduler.format,
            );
        }

        if (isChartScheduler(scheduler) && scheduler.filters) {
            assertCanReplaceChartFilters({
                ability: auditedAbility,
                chart: await this.savedChartModel.get(scheduler.savedChartUuid),
                schedulerFilters: scheduler.filters,
            });
        }

        if (scheduler.format === SchedulerFormat.GSHEETS) {
            if (
                auditedAbility.cannot(
                    'create',
                    subject('GoogleSheets', { organizationUuid, projectUuid }),
                )
            ) {
                throw new ForbiddenError();
            }
            if (
                scheduler.dashboardUuid ||
                [
                    scheduler.savedChartUuid,
                    scheduler.savedSqlUuid,
                    scheduler.appUuid,
                ].filter(Boolean).length !== 1 ||
                scheduler.targets.length > 0 ||
                scheduler.thresholds?.length ||
                !isSchedulerGsheetsOptions(scheduler.options) ||
                !scheduler.options.gdriveId
            ) {
                throw new ParameterError(
                    'Select one chart or data app and a destination spreadsheet for the sync',
                );
            }
            return this.schedulerClient.addOneTimeSheetsJob(
                { ...scheduler, createdBy: user.userUuid },
                { organizationUuid, projectUuid, userUuid: user.userUuid },
            );
        }

        // The body is client-supplied: only trust sourceSchedulerUuid for
        // delivery links if it resolves to a scheduler on the same resource.
        if (scheduler.sourceSchedulerUuid) {
            const sourceScheduler = await this.schedulerModel.getScheduler(
                scheduler.sourceSchedulerUuid,
            );
            if (
                sourceScheduler.savedChartUuid !== scheduler.savedChartUuid ||
                sourceScheduler.dashboardUuid !== scheduler.dashboardUuid ||
                sourceScheduler.savedSqlUuid !== scheduler.savedSqlUuid ||
                sourceScheduler.appUuid !== scheduler.appUuid
            ) {
                throw new ParameterError(
                    'sourceSchedulerUuid does not belong to the delivery resource',
                );
            }
        }

        const slackChannels = scheduler.targets
            .filter(isCreateSchedulerSlackTarget)
            .map((target) => target.channel);
        await this.slackClient.joinChannels(
            user.organizationUuid,
            slackChannels,
        );

        return this.schedulerClient.addScheduledDeliveryJob(
            new Date(),
            {
                ...scheduler,
                ...(isDashboardScheduler(scheduler) && {
                    parameterControlValues: getStoredParameterControlValues(
                        scheduler.parameterControlValues,
                    ),
                }),
                // Force the creator to the authenticated caller: the body is
                // client-supplied, and downstream (e.g. AI augmentation) runs
                // as createdBy, so a forged uuid must never be trusted.
                createdBy: user.userUuid,
                organizationUuid,
                projectUuid,
                userUuid: user.userUuid,
            },
            undefined,
        );
    }

    async sendSchedulerByUuid(user: SessionUser, schedulerUuid: string) {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        const {
            scheduler,
            resource: { organizationUuid, projectUuid },
        } = await this.checkUserCanUpdateSchedulerResource(
            user,
            schedulerUuid,
            true,
        );

        await this.checkViewResource(user, scheduler);

        // Fail now rather than with a failure email after the job runs.
        if (isAppScheduler(scheduler)) {
            await this.validateAppPdfExport(
                scheduler.appUuid,
                scheduler.format,
            );
        }

        return this.schedulerClient.addScheduledDeliveryJob(
            new Date(),
            {
                ...scheduler,
                executionUserUuid: user.userUuid,
                organizationUuid,
                projectUuid,
                userUuid: user.userUuid,
                schedulerUuid,
            },
            schedulerUuid,
        );
    }

    async updateSchedulersWithDefaultTimezone(
        user: SessionUser,
        projectUuid: string,
        {
            oldDefaultProjectTimezone,
            newDefaultProjectTimezone,
        }: {
            oldDefaultProjectTimezone: string;
            newDefaultProjectTimezone: string;
        },
    ) {
        const schedulers =
            await this.schedulerModel.getSchedulerForProject(projectUuid);

        const schedulerUpdatePromises = schedulers.reduce<
            Promise<SchedulerCronUpdate>[]
        >((acc, s) => {
            // Only calculate updates for schedulers using project default timezone
            if (s.timezone) {
                return acc;
            }

            const schedulerUpdates = async () => {
                await this.checkUserCanUpdateSchedulerResource(
                    user,
                    s.schedulerUuid,
                );

                const tzOffsetMin = getTzMinutesOffset(
                    oldDefaultProjectTimezone,
                    newDefaultProjectTimezone,
                );

                const adjustedcron = getAdjustedCronByOffset(
                    s.cron,
                    tzOffsetMin,
                );

                return {
                    schedulerUuid: s.schedulerUuid,
                    cron: adjustedcron,
                };
            };

            acc.push(schedulerUpdates());

            return acc;
        }, []);

        const schedulerUpdates = await Promise.all(schedulerUpdatePromises);

        await this.schedulerModel.bulkUpdateSchedulersCron(schedulerUpdates);
    }

    async getSchedulerRuns(
        user: SessionUser,
        projectUuid: string,
        paginateArgs?: KnexPaginateArgs,
        searchQuery?: string,
        sort?: { column: string; direction: 'asc' | 'desc' },
        filters?: {
            schedulerUuids?: string[];
            statuses?: SchedulerRunStatus[];
            createdByUserUuids?: string[];
            destinations?: string[];
            resourceType?: 'chart' | 'dashboard';
            resourceUuids?: string[];
        },
    ): Promise<KnexPaginatedData<SchedulerRun[]>> {
        const projectSummary = await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);

        // Only allow editors to view scheduler runs
        if (
            auditedAbility.cannot(
                'update',
                subject('Project', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid,
                    metadata: { projectUuid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const schedulerRuns = await this.schedulerModel.getProjectSchedulerRuns(
            {
                projectUuid,
                paginateArgs,
                searchQuery,
                sort,
                filters,
            },
        );

        this.analytics.track({
            userId: user.userUuid,
            event: 'scheduled_delivery_runs.viewed',
            properties: {
                projectId: projectUuid,
                organizationId: user.organizationUuid,
                numRuns: schedulerRuns.data.length,
            },
        });

        return schedulerRuns;
    }

    async getSingleSchedulerRuns(
        user: SessionUser,
        schedulerUuid: string,
        paginateArgs?: KnexPaginateArgs,
        searchQuery?: string,
        sort?: { column: string; direction: 'asc' | 'desc' },
        filters?: { statuses?: SchedulerRunStatus[]; destinations?: string[] },
    ): Promise<KnexPaginatedData<SchedulerRun[]>> {
        const scheduler = await this.getScheduler(user, schedulerUuid);
        const { projectUuid, organizationUuid } =
            await this.getSchedulerProjectContext(scheduler);
        const ability = this.createAuditedAbility(user);
        if (
            ability.cannot(
                'manage',
                subject('ScheduledDeliveries', {
                    projectUuid,
                    organizationUuid,
                    userUuid: scheduler.createdBy,
                    metadata: { schedulerUuid },
                }),
            )
        )
            throw new ForbiddenError();

        return this.schedulerModel.getRunsForSchedulers({
            schedulers: [scheduler],
            paginateArgs,
            searchQuery,
            sort,
            filters,
        });
    }

    async getRunLogs(
        user: SessionUser,
        runId: string,
    ): Promise<SchedulerRunLogsResponse> {
        // Fetch the run logs
        const runLogs = await this.schedulerModel.getRunLogs(runId);

        // Get project details for authorization check
        const scheduler = await this.schedulerModel.getScheduler(
            runLogs.schedulerUuid,
        );

        // Determine projectUuid based on resource type
        let projectUuid: string;
        if (scheduler.savedChartUuid) {
            try {
                const chart = await this.savedChartModel.get(
                    scheduler.savedChartUuid,
                );
                projectUuid = chart.projectUuid;
            } catch (error) {
                throw new NotFoundError(
                    'Chart referenced by scheduler no longer exists',
                );
            }
        } else if (scheduler.dashboardUuid) {
            try {
                const dashboard = await this.dashboardModel.getByIdOrSlug(
                    scheduler.dashboardUuid,
                );
                projectUuid = dashboard.projectUuid;
            } catch (error) {
                throw new NotFoundError(
                    'Dashboard referenced by scheduler no longer exists',
                );
            }
        } else if (scheduler.savedSqlUuid) {
            try {
                const sqlChart = await this.savedSqlModel.getByUuid(
                    scheduler.savedSqlUuid,
                );
                projectUuid = sqlChart.project.projectUuid;
            } catch (error) {
                throw new NotFoundError(
                    'SQL chart referenced by scheduler no longer exists',
                );
            }
        } else if (scheduler.appUuid) {
            await this.checkViewResource(user, scheduler);
            const context = await this.getSchedulerProjectContext(scheduler);
            projectUuid = context.projectUuid;
        } else {
            throw new NotFoundError('Scheduler resource not found');
        }

        const projectSummary = await this.projectModel.getSummary(projectUuid);

        const auditedAbility = this.createAuditedAbility(user);

        // Only allow users who can manage this specific scheduler to view its
        // run logs. Admins can manage any scheduler in the project; editors
        // only their own (matched by createdBy → userUuid).
        if (
            auditedAbility.cannot(
                'manage',
                subject('ScheduledDeliveries', {
                    organizationUuid: projectSummary.organizationUuid,
                    projectUuid,
                    userUuid: scheduler.createdBy,
                    metadata: {
                        schedulerUuid: runLogs.schedulerUuid,
                        runId,
                        createdByUserUuid: scheduler.createdBy,
                    },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        this.analytics.track({
            userId: user.userUuid,
            event: 'scheduled_delivery_run_logs.viewed',
            properties: {
                runId,
                schedulerUuid: runLogs.schedulerUuid,
                organizationId: user.organizationUuid,
                projectId: projectUuid,
                numLogs: runLogs.logs.length,
            },
        });

        return runLogs;
    }

    /**
     * Get a summary of schedulers owned by a user.
     * Used to show scheduler count when deleting a user.
     * Only returns projects where the calling user can view scheduled deliveries.
     */
    async getUserSchedulersSummary(
        user: SessionUser,
        targetUserUuid: string,
    ): Promise<UserSchedulersSummary> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        const { organizationUuid } = user;

        // Validate target user exists and is in the same organization
        try {
            await this.userModel.findSessionUserAndOrgByUuid(
                targetUserUuid,
                organizationUuid,
            );
        } catch (error) {
            if (error instanceof InvalidUser) {
                throw new NotFoundError(
                    'User not found or not a member of the organization',
                );
            }
            throw error;
        }

        const summary =
            await this.schedulerModel.getSchedulersSummaryByOwner(
                targetUserUuid,
            );

        // Check user can manage scheduled deliveries in all projects
        const auditedAbility = this.createAuditedAbility(user);
        const accessResults = auditedAbility.canBulk(
            'manage',
            summary.byProject.map((project) =>
                subject('ScheduledDeliveries', {
                    organizationUuid,
                    projectUuid: project.projectUuid,
                    metadata: {
                        targetUserUuid,
                        projectUuid: project.projectUuid,
                        projectName: project.projectName,
                    },
                }),
            ),
        );
        const projectsWithoutPermission = summary.byProject
            .filter((_, index) => !accessResults[index])
            .map((project) => project.projectName);

        if (projectsWithoutPermission.length > 0) {
            throw new ForbiddenError(
                `You do not have permission to view scheduled deliveries in: ${projectsWithoutPermission.join(
                    ', ',
                )}`,
            );
        }

        return summary;
    }

    /**
     * Reassign all schedulers from one user to another.
     * Used when deleting a user to transfer their schedulers.
     */
    async reassignUserSchedulers(
        user: SessionUser,
        fromUserUuid: string,
        newOwnerUserUuid: string,
    ): Promise<{ reassignedCount: number }> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }

        const { organizationUuid } = user;
        const auditedAbility = this.createAuditedAbility(user);
        this.assertCanAssignSchedulerOwner(
            user,
            auditedAbility,
            organizationUuid,
            newOwnerUserUuid,
        );

        // Validate fromUser exists and is in the same organization
        try {
            await this.userModel.findSessionUserAndOrgByUuid(
                fromUserUuid,
                organizationUuid,
            );
        } catch (error) {
            if (error instanceof InvalidUser) {
                throw new NotFoundError(
                    'User not found or not a member of the organization',
                );
            }
            throw error;
        }

        // Get scheduler summary to find which projects have schedulers
        const summary =
            await this.schedulerModel.getSchedulersSummaryByOwner(fromUserUuid);

        if (summary.totalCount === 0) {
            return { reassignedCount: 0 };
        }

        // Check calling user has manage:ScheduledDeliveries permission on ALL projects
        const projectsUserCannotManage: string[] = [];
        for (const project of summary.byProject) {
            if (
                auditedAbility.cannot(
                    'manage',
                    subject('ScheduledDeliveries', {
                        organizationUuid,
                        projectUuid: project.projectUuid,
                        metadata: {
                            fromUserUuid,
                            newOwnerUserUuid,
                            projectName: project.projectName,
                        },
                    }),
                )
            ) {
                projectsUserCannotManage.push(project.projectName);
            }
        }

        if (projectsUserCannotManage.length > 0) {
            throw new ForbiddenError(
                `You do not have permission to manage scheduled deliveries in: ${projectsUserCannotManage.join(
                    ', ',
                )}`,
            );
        }

        // Validate new owner exists and is a member of the organization
        let newOwner: SessionUser | undefined;
        try {
            newOwner = await this.userModel.findSessionUserAndOrgByUuid(
                newOwnerUserUuid,
                organizationUuid,
            );
        } catch (error) {
            if (error instanceof InvalidUser) {
                // `findSessionUserAndOrgByUuid` throws invalid user, we convert it here to NotFoundError - related issue: https://github.com/lightdash/lightdash/issues/11603
                throw new NotFoundError(
                    'New owner not found or not a member of the organization',
                );
            }
            throw error;
        }

        if (!newOwner) {
            throw new NotFoundError(
                'New owner not found or not a member of the organization',
            );
        }

        if (!newOwner.isActive) {
            throw new ForbiddenError('New owner must be an active user');
        }

        // Validate new owner has create:ScheduledDeliveries permission in ALL projects
        const projectsWithoutPermission: string[] = [];
        for (const project of summary.byProject) {
            if (
                // eslint-disable-next-line lightdash/no-direct-ability-check -- Checking newOwner's capability, not caller's access control. Caller's manage check is audited above.
                newOwner.ability.cannot(
                    'create',
                    subject('ScheduledDeliveries', {
                        organizationUuid,
                        projectUuid: project.projectUuid,
                    }),
                )
            ) {
                projectsWithoutPermission.push(project.projectName);
            }
        }

        if (projectsWithoutPermission.length > 0) {
            throw new ForbiddenError(
                `New owner does not have permission to create scheduled deliveries in: ${projectsWithoutPermission.join(
                    ', ',
                )}`,
            );
        }

        // Check if user has any GSHEETS schedulers - new owner must have Google refresh token
        if (summary.hasGsheetsSchedulers) {
            try {
                await this.userService.getRefreshToken(newOwnerUserUuid);
            } catch (error) {
                if (error instanceof NotFoundError) {
                    throw new ForbiddenError(
                        'New owner must have an active Google connection to take ownership of Google Sheets scheduled deliveries',
                    );
                }
                throw error;
            }
        }

        // Update ownership - only for projects where permissions were validated
        const validatedProjectUuids = summary.byProject.map(
            (p) => p.projectUuid,
        );

        // Update ownership
        const reassignedCount = await this.schedulerModel.updateOwnerByUser(
            fromUserUuid,
            newOwnerUserUuid,
            validatedProjectUuids,
        );

        // Track analytics event
        this.analytics.track({
            userId: user.userUuid,
            event: 'scheduler.user_ownership_reassigned',
            properties: {
                organizationId: organizationUuid,
                fromUserUuid,
                newOwnerUserUuid,
                reassignedCount,
                projectCount: summary.byProject.length,
            },
        });
        this.logger.info('Scheduled deliveries reassigned', {
            actorUserUuid: user.userUuid,
            organizationUuid,
            projectUuids: validatedProjectUuids,
            previousOwnerUserUuids: [fromUserUuid],
            newOwnerUserUuid,
            reassignedCount,
        });
        await this.notifyNewSchedulerOwner(user, newOwner, reassignedCount);

        return { reassignedCount };
    }

    private static stuckJobError(
        taskIdentifier: string,
        durationMinutes: number | undefined,
    ): string {
        const ran =
            durationMinutes === undefined
                ? ''
                : ` It ran for ${durationMinutes} minutes.`;
        return `This ${taskIdentifier} job took longer than expected and was stopped after 1 hour.${ran} Please try again. If the issue persists, contact support.`;
    }

    async checkForStuckJobs(): Promise<{
        runningCount: number;
        warningCount: number;
        errorCount: number;
    }> {
        this.logger.info('Starting check for stuck jobs');

        const { stuckJobCheckBatchSize } = this.lightdashConfig.scheduler;
        let runningCount = 0;
        let warningCount = 0;
        let errorCount = 0;
        let afterId: string | null = null;
        let batch: RunningJob[];
        do {
            // Batches run one at a time so memory stays bounded
            // eslint-disable-next-line no-await-in-loop
            batch = await this.schedulerClient.getRecentRunningJobs({
                afterId,
                limit: stuckJobCheckBatchSize,
            });
            // eslint-disable-next-line no-await-in-loop
            const counts = await this.reportAndReleaseStuckJobs(batch);
            runningCount += batch.length;
            warningCount += counts.warningCount;
            errorCount += counts.errorCount;
            afterId = batch.at(-1)?.id ?? null;
        } while (batch.length === stuckJobCheckBatchSize);

        this.logger.info(
            `Completed stuck job check: ${runningCount} running, ${warningCount} warnings (30-60 min), ${errorCount} errors (>1 hour)`,
        );

        return { runningCount, warningCount, errorCount };
    }

    private async reportAndReleaseStuckJobs(
        runningJobs: RunningJob[],
    ): Promise<{ warningCount: number; errorCount: number }> {
        const now = new Date();
        const THIRTY_MINUTES_MS = 30 * 60 * 1000;
        const ONE_HOUR_MS = 60 * 60 * 1000;
        const ONE_MINUTE_MS = 60 * 1000;

        // Categorize jobs by duration
        const jobsToLog: Array<{
            job: RunningJob;
            durationMinutes: number;
        }> = [];
        let warningCount = 0;

        runningJobs.forEach((job) => {
            const durationMs = now.getTime() - job.lockedAt.getTime();
            const durationMinutes = Math.round(durationMs / ONE_MINUTE_MS);

            const logContext = {
                jobId: job.id,
                taskIdentifier: job.taskIdentifier,
                lockedAt: job.lockedAt.toISOString(),
                durationMinutes,
            };

            if (durationMs >= ONE_HOUR_MS) {
                // Over 1 hour: log error and schedule for DB logging
                this.logger.error(
                    `Stuck job detected (over 1 hour): ${job.taskIdentifier} graphileJobId=${
                        job.id
                    } lightdashJobUuid=${job.jobUuid ?? 'none'} projectUuid=${
                        job.projectUuid ?? 'none'
                    } durationMinutes=${durationMinutes}`,
                    logContext,
                );
                jobsToLog.push({ job, durationMinutes });
            } else if (durationMs >= THIRTY_MINUTES_MS) {
                // Over 30 minutes: log warning only
                warningCount += 1;
                this.logger.warn(
                    `Potentially stuck job (over 30 min): ${job.taskIdentifier} (job ${job.id}) running for ${durationMinutes} min`,
                    logContext,
                );
            }
        });

        // Log all error jobs to DB in parallel
        await Promise.all(
            jobsToLog.map(({ job, durationMinutes }) =>
                this.schedulerModel.logSchedulerJob({
                    task: job.taskIdentifier as SchedulerTaskName,
                    schedulerUuid: job.schedulerUuid ?? undefined,
                    jobId: job.id,
                    scheduledTime: job.runAt,
                    status: SchedulerJobStatus.ERROR,
                    details: {
                        error: SchedulerService.stuckJobError(
                            job.taskIdentifier,
                            durationMinutes,
                        ),
                        durationMinutes,
                        graphileJobId: job.id,
                        taskIdentifier: job.taskIdentifier,
                        lightdashJobUuid: job.jobUuid,
                        lockedAt: job.lockedAt.toISOString(),
                        lockedBy: job.lockedBy,
                        projectUuid: job.projectUuid ?? undefined,
                        organizationUuid: job.organizationUuid ?? undefined,
                        createdByUserUuid: job.userUuid ?? undefined,
                    },
                }),
            ),
        );

        const lightdashJobUuids = jobsToLog.flatMap(({ job }) =>
            job.jobUuid ? [job.jobUuid] : [],
        );

        if (lightdashJobUuids.length !== jobsToLog.length) {
            this.logger.info(
                'Skipping Lightdash job status update for stuck jobs without jobUuid',
                {
                    jobIds: jobsToLog.map(({ job }) => job.id),
                    taskIdentifiers: jobsToLog.map(
                        ({ job }) => job.taskIdentifier,
                    ),
                },
            );
        }

        // Update Lightdash job status to ERROR for tasks that track a Lightdash job row
        await Promise.all(
            lightdashJobUuids.map(async (jobUuid) => {
                const stuck = jobsToLog.find(
                    ({ job }) => job.jobUuid === jobUuid,
                );
                await this.jobModel.update(jobUuid, {
                    jobStatus: JobStatusType.ERROR,
                });
                // The drawer renders stepError, so the job row alone shows an error title
                // above a step that is still spinning with nothing to read.
                await this.jobModel.failRunningSteps(
                    jobUuid,
                    SchedulerService.stuckJobError(
                        stuck?.job.taskIdentifier ?? 'compileProject',
                        stuck?.durationMinutes,
                    ),
                );
            }),
        );

        // Handlers have no common timeout, so only locks past graphile's own
        // expiry are treated as held by a dead worker and released.
        const deadLockMs = SchedulerClient.DEAD_LOCK_AFTER_HOURS * ONE_HOUR_MS;
        const jobsToRelease = jobsToLog
            .filter(
                ({ job }) =>
                    now.getTime() - job.lockedAt.getTime() >= deadLockMs,
            )
            .map(({ job }) => ({ id: job.id, lockedBy: job.lockedBy }));
        if (jobsToRelease.length > 0) {
            const releasedJobIds = await this.schedulerClient.failJobs(
                jobsToRelease,
                `Released by the stuck job check: locked for over ${SchedulerClient.DEAD_LOCK_AFTER_HOURS} hours by a worker that stopped responding`,
            );
            this.logger.warn(
                `Released ${releasedJobIds.length} stuck jobs from the queue`,
                {
                    jobIds: releasedJobIds,
                    taskIdentifiers: jobsToLog
                        .filter(({ job }) => releasedJobIds.includes(job.id))
                        .map(({ job }) => job.taskIdentifier),
                },
            );
        }

        return { warningCount, errorCount: jobsToLog.length };
    }
}
