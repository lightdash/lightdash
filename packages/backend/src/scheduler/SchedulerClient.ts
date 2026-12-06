import {
    AnyType,
    BackfillDefaultUserSpacesPayload,
    CompileProjectPayload,
    CopyPreviewContentPayload,
    CreateSchedulerTarget,
    EmailBatchNotificationPayload,
    EmailNotificationPayload,
    getSchedulerTargetUuid,
    getSchedulerUuid,
    GoogleChatBatchNotificationPayload,
    GoogleChatNotificationPayload,
    GsheetsNotificationPayload,
    hasSchedulerUuid,
    isAppCreateScheduler,
    isCreateScheduler,
    isCreateSchedulerGoogleChatTarget,
    isCreateSchedulerMsTeamsTarget,
    isCreateSchedulerSlackTarget,
    isEmailTarget,
    isGoogleChatTarget,
    isMsTeamsTarget,
    isSlackTarget,
    JobPriority,
    ManagedAgentHeartbeatPayload,
    MaterializePreAggregatePayload,
    MsTeamsBatchNotificationPayload,
    MsTeamsNotificationPayload,
    NotificationPayloadBase,
    QueueTraceProperties,
    ReplaceCustomFieldsPayload,
    ScheduledDeliveryPayload,
    ScheduledJobs,
    Scheduler,
    SCHEDULER_TASKS,
    SchedulerAndTargets,
    SchedulerEmailTarget,
    SchedulerFormat,
    SchedulerGoogleChatTarget,
    SchedulerJobStatus,
    SchedulerMsTeamsTarget,
    SchedulerSlackTarget,
    SchedulerTaskName,
    SendNowScheduler,
    SlackBatchNotificationPayload,
    SlackNotificationPayload,
    SqlRunnerPayload,
    SqlRunnerPivotQueryPayload,
    SyncSlackChannelsPayload,
    TaskPayloadMap,
    TraceTaskBase,
    UploadGsheetFromRowsPayload,
    UploadMetricGsheetPayload,
    ValidateProjectPayload,
    type AgentWorkMarker,
    type CompactUsageEventsPayload,
    type DownloadAsyncQueryResultsPayload,
    type NotificationDigestKey,
    type PreAggregateSchedulerDetails,
    type SchedulerCreateProjectWithCompilePayload,
    type SchedulerIndexCatalogJobPayload,
    type SyncAnalyticsContentPayload,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { getSchedule, stringToArray } from 'cron-converter';
import { createHash } from 'crypto';
import { makeWorkerUtils, WorkerUtils } from 'graphile-worker';
import moment from 'moment';
import { nanoid } from 'nanoid';
import { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { LightdashConfig } from '../config/parseConfig';
import Logger from '../logging/logger';
import { SchedulerModel } from '../models/SchedulerModel';
import {
    learnSandboxQueueName,
    resolveSandboxRuntime,
} from '../services/LearnSandboxService/runtime';
import { continueTrace, getTraceHeaders, traceSpan } from '../tracing/tracing';
import { normalizeAgentConnectionTaskPayload } from '../utils/agentConnectionExecution';

export interface SchedulerAiSummaryDelivery {
    agentWork: AgentWorkMarker;
    aiSummaryOriginalMessage: string | null;
}

type SchedulerClientArguments = {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    schedulerModel: SchedulerModel;
};

const SCHEDULED_JOB_MAX_ATTEMPTS = 1;

// Name of the per-org graphile named queue that serializes an organization's
// recurring scheduled deliveries. One queue per org → at most one delivery
// render runs at a time for that org, so it can't starve the worker pool.
export const getOrgDeliveryQueueName = (organizationUuid: string): string =>
    `delivery:${organizationUuid}`;

type SchedulablePreAggregate = Omit<
    PreAggregateSchedulerDetails,
    'preAggExploreName'
> & {
    createdByUserUuid: string;
    preAggExploreName?: string;
};

export const getDailyDatesFromCron = (
    {
        cron,
        timezone,
    }: {
        cron: string;
        timezone: string;
    },
    when = new Date(),
): Date[] => {
    const arr = stringToArray(cron);
    const startOfMinute = moment(when).startOf('minute').toDate(); // round down to the nearest minute so we can even process 00:00 on daily jobs
    const schedule = getSchedule(arr, startOfMinute, timezone);
    const tomorrow = moment(startOfMinute)
        .utc()
        .add(1, 'day')
        .startOf('day')
        .toDate();

    const dailyDates: Date[] = [];
    while (schedule.next() < tomorrow) {
        dailyDates.push(schedule.date.toJSDate());
    }

    return dailyDates;
};

export type RunningJob = {
    id: string;
    taskIdentifier: string;
    lockedAt: Date;
    lockedBy: string;
    runAt: Date;
    schedulerUuid: string | null;
    projectUuid: string | null;
    organizationUuid: string | null;
    userUuid: string | null;
    jobUuid: string | null;
};

export class SchedulerClient {
    lightdashConfig: LightdashConfig;

    analytics: LightdashAnalytics;

    graphileUtils: Promise<WorkerUtils>;

    schedulerModel: SchedulerModel;

    private static STUCK_JOB_WINDOW = 1.5;

    // Graphile's job_expiry: get_job already treats older job and queue locks as abandoned.
    static readonly DEAD_LOCK_AFTER_HOURS = 4;

    constructor({
        lightdashConfig,
        analytics,
        schedulerModel,
    }: SchedulerClientArguments) {
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.schedulerModel = schedulerModel;
        this.graphileUtils = makeWorkerUtils({
            connectionString: lightdashConfig.database.connectionUri,
        })
            .then((utils) => utils)
            .catch((e: AnyType) => {
                Logger.error('Error migrating graphile worker', e);
                process.exit(1);
            });
    }

    static async processJob<T extends SchedulerTaskName>(
        task: T,
        jobId: string,
        runAt: Date,
        payload: TaskPayloadMap[T],
        funct: () => Promise<void>,
    ) {
        const {
            traceHeader,
            baggageHeader,
            otelTraceparent,
            otelBaggage,
            sentryMessageId,
        } = payload as unknown as QueueTraceProperties;

        const latency = Date.now() - runAt.getTime();
        return new Promise<void>((resolve, reject) => {
            continueTrace(
                {
                    sentryTrace: traceHeader,
                    traceparent: otelTraceparent,
                    baggage: otelBaggage ?? baggageHeader,
                },
                async () =>
                    traceSpan(
                        {
                            name: 'queue_consumer_transaction',
                            op: task,
                        },
                        async (parent) => {
                            await traceSpan(
                                {
                                    name: 'queue_consumer',
                                    op: 'queue.process',
                                    attributes: {
                                        'messaging.message.id': sentryMessageId,
                                        'messaging.destination.name': task,
                                        'messaging.message.body.size':
                                            Buffer.byteLength(
                                                JSON.stringify(payload),
                                            ),
                                        'messaging.message.receive.latency':
                                            latency,
                                        'messaging.message.retry.count': 0,
                                        'messaging.message.job.id': `${jobId}`,
                                    },
                                },
                                async () => {
                                    const OK = 1;
                                    const ERROR = 2;
                                    try {
                                        await funct();

                                        parent.setStatus({
                                            code: OK,
                                        });

                                        resolve();
                                    } catch (e) {
                                        parent.setStatus({
                                            code: ERROR,
                                            message: `Unable to process job ${e}`,
                                        });
                                        reject(e);
                                        throw e;
                                    }
                                },
                            );
                        },
                    ),
            ).catch((e) => {
                reject(e);
            });
        });
    }

    private static async addJob<T extends SchedulerTaskName>(
        graphileClient: WorkerUtils,
        identifier: T,
        payload: TaskPayloadMap[T],
        scheduledAt: Date,
        priority: JobPriority,
        maxAttempts: number = SCHEDULED_JOB_MAX_ATTEMPTS,
        explicitJobKey?: string,
        queueName?: string,
        cronScheduledAt?: string,
    ) {
        const normalizedPayload = normalizeAgentConnectionTaskPayload(payload);
        const messageId = nanoid();
        const jobId = await traceSpan(
            {
                name: 'queue_producer',
                op: 'queue.publish',
                attributes: {
                    'messaging.message.id': messageId,
                    'messaging.destination.name': identifier,
                    'messaging.message.body.size': Buffer.byteLength(
                        JSON.stringify(normalizedPayload),
                    ),
                },
            },
            async (span) => {
                const traceHeaders = getTraceHeaders();
                const payloadWithSentryHeaders: TaskPayloadMap[T] &
                    QueueTraceProperties = {
                    ...normalizedPayload,
                    // Keep queue metadata outside the payload hash so upgrades reuse existing jobs.
                    ...(cronScheduledAt && { cronScheduledAt }),
                    traceHeader: traceHeaders.sentryTrace,
                    baggageHeader: traceHeaders.baggage,
                    otelTraceparent: traceHeaders.traceparent,
                    otelBaggage: traceHeaders.baggage,
                    sentryMessageId: messageId,
                };

                // Generate job key for scheduled delivery jobs to enable efficient lookup
                // by the indexed 'key' column instead of scanning JSON payload
                // We only define keys when there is a schedulerUuid, if it is undefined it means it was a manual run of the task (send now)
                // Include a hash of the payload to differentiate jobs with different configurations (e.g. send email to different users)
                const { schedulerUuid } = payload;
                const jobKey =
                    explicitJobKey ??
                    (schedulerUuid
                        ? (() => {
                              // Hash the payload (excluding Sentry tracing headers) to create a stable key
                              const payloadForHash =
                                  JSON.stringify(normalizedPayload);
                              const payloadHash = createHash('sha256')
                                  .update(payloadForHash)
                                  .digest('hex'); // Use full hash to prevent any collision risk
                              return `scheduler:${schedulerUuid}:${scheduledAt.getTime()}:${payloadHash}`;
                          })()
                        : undefined);

                const { id } = await graphileClient.addJob(
                    identifier,
                    payloadWithSentryHeaders,
                    {
                        runAt: scheduledAt,
                        maxAttempts,
                        priority,
                        // JobKeyMode is by default (replace) which means that if the job already exists it will be replaced if having the same key, which is what we want here - https://worker.graphile.org/docs/job-key
                        // Having this we can remove the duplicate jobs deletion logic
                        ...(jobKey && { jobKey }),
                        // Named queue makes jobs run serially per queue (graphile-worker).
                        // Used to cap concurrent deliveries per org.
                        ...(queueName && { queueName }),
                    },
                );

                return id;
            },
        );
        return jobId;
    }

    async getScheduledJobs(schedulerUuid: string): Promise<ScheduledJobs[]> {
        const graphileClient = await this.graphileUtils;

        // Use the indexed 'key' column for efficient lookup instead of scanning JSON payload
        // Pattern: 'scheduler:{uuid}:%' matches all jobs for this scheduler
        const scheduledJobs = await graphileClient.withPgClient((pgClient) =>
            pgClient.query(
                'select id, run_at from graphile_worker.jobs where key like $1',
                [`scheduler:${schedulerUuid}:%`],
            ),
        );
        return scheduledJobs.rows.map((r) => ({
            id: r.id,
            date: r.run_at,
        }));
    }

    async deleteScheduledPreAggregateCronJobsForDefinition(
        preAggregateDefinitionUuid: string,
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;
        const jobsToDelete = await graphileClient.withPgClient((pgClient) =>
            pgClient.query(
                `
                    select id
                    from graphile_worker.jobs
                    where key like $1
                      and locked_by is null
                `,
                [`preagg:${preAggregateDefinitionUuid}:cron:%`],
            ),
        );

        const jobIdsToDelete = jobsToDelete.rows.map((r) => r.id as string);

        if (jobIdsToDelete.length === 0) {
            return;
        }

        Logger.info(
            `Deleting ${jobIdsToDelete.length} scheduled pre-aggregate cron job(s)`,
            {
                preAggregateDefinitionUuid,
            },
        );

        await graphileClient.completeJobs(jobIdsToDelete);
    }

    async schedulePreAggregateCronJobs(
        definitions: SchedulablePreAggregate[],
        startingDateTime: Date,
        includeStartingDateTime: boolean = false,
    ): Promise<
        {
            jobId: string;
            runAt: Date;
            definition: SchedulablePreAggregate;
        }[]
    > {
        const materializationJobs = definitions.flatMap((definition) =>
            getDailyDatesFromCron(
                {
                    cron: definition.refreshCron,
                    timezone: definition.schedulerTimezone,
                },
                startingDateTime,
            )
                .filter((runAt) =>
                    includeStartingDateTime
                        ? runAt.getTime() >= startingDateTime.getTime()
                        : runAt.getTime() > startingDateTime.getTime(),
                )
                .map((runAt) =>
                    this.materializePreAggregate(
                        {
                            organizationUuid: definition.organizationUuid,
                            projectUuid: definition.projectUuid,
                            userUuid: definition.createdByUserUuid,
                            preAggregateDefinitionUuid:
                                definition.preAggregateDefinitionUuid,
                            trigger: 'cron',
                        },
                        runAt,
                    ).then(({ jobId }) => ({
                        jobId,
                        runAt,
                        definition,
                    })),
                ),
        );

        return Promise.all(materializationJobs);
    }

    async getQueueSize(): Promise<number> {
        const graphileClient = await this.graphileUtils;
        const results = await graphileClient.withPgClient((pgClient) =>
            pgClient.query(
                'select count(id) as count from graphile_worker.jobs where attempts <> max_attempts AND run_at < now()',
            ),
        );
        return parseInt(results.rows[0].count, 10);
    }

    async deleteScheduledJobs(
        schedulerUuid: string,
        context: {
            organizationUuid: string;
            projectUuid: string;
            userUuid: string;
        },
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;
        const jobsToDelete = await this.getScheduledJobs(schedulerUuid);
        Logger.info(
            `Deleting ${jobsToDelete.length} scheduled delivery jobs for scheduler ${schedulerUuid}`,
        );
        const jobIdsToDelete = jobsToDelete.map((r) => r.id);

        await graphileClient.completeJobs(jobIdsToDelete);

        jobsToDelete.forEach(({ id }) => {
            this.analytics.track({
                event: 'scheduler_job.deleted',
                anonymousId: LightdashAnalytics.anonymousId,
                userId: context.userUuid,
                properties: {
                    jobId: id,
                    organizationId: context.organizationUuid,
                    projectId: context.projectUuid,
                    schedulerId: schedulerUuid,
                    groupId: id,
                },
            });
        });
    }

    async addScheduledDeliveryJob(
        date: Date,
        scheduler: ScheduledDeliveryPayload,
        schedulerUuid: string | undefined, // This detects if a scheduled delivery is to be sent "now"
        queueName?: string, // When set, jobs run serially in this named queue (per-org delivery cap)
        cronScheduledAt?: string,
    ) {
        const graphileClient = await this.graphileUtils;

        const traceProperties: TraceTaskBase = {
            organizationUuid: scheduler.organizationUuid,
            projectUuid: scheduler.projectUuid,
            userUuid: scheduler.userUuid,
        };

        const payload: ScheduledDeliveryPayload = schedulerUuid
            ? {
                  schedulerUuid,
                  ...traceProperties,
                  ...('executionUserUuid' in scheduler &&
                      scheduler.executionUserUuid && {
                          executionUserUuid: scheduler.executionUserUuid,
                      }),
              }
            : scheduler;

        // Dashboard images and every app delivery (including csv/xlsx, which
        // capture their queries from a headless render) are retried once more:
        // the headless browser fails transiently.
        let maxAttempts = SCHEDULED_JOB_MAX_ATTEMPTS;
        if (
            isCreateScheduler(scheduler) &&
            ((scheduler.format === SchedulerFormat.IMAGE &&
                !!scheduler.dashboardUuid) ||
                isAppCreateScheduler(scheduler))
        ) {
            maxAttempts = SCHEDULED_JOB_MAX_ATTEMPTS + 1;
        }

        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
            payload,
            date,
            JobPriority.LOW,
            maxAttempts,
            undefined,
            queueName,
            cronScheduledAt,
        );
        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
            schedulerUuid,
            jobGroup: id,
            jobId: id,
            scheduledTime: date,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                projectUuid: scheduler.projectUuid,
                organizationUuid: scheduler.organizationUuid,
                createdByUserUuid: scheduler.userUuid,
            },
        });
        this.analytics.track({
            event: 'scheduler_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: scheduler.userUuid,
            properties: {
                jobId: id,
                organizationId: scheduler.organizationUuid,
                projectId: scheduler.projectUuid,
                schedulerId: schedulerUuid,
                groupId: id,
                ...(isCreateScheduler(scheduler) && {
                    useCachedResults: scheduler.useCachedResults === true,
                }),
            },
        });

        return { jobId: id, date };
    }

    async addOneTimeSheetsJob(
        scheduler: SendNowScheduler,
        traceProperties: Pick<
            TraceTaskBase,
            'projectUuid' | 'organizationUuid' | 'userUuid'
        >,
    ) {
        const date = new Date();
        const jobId = await SchedulerClient.addJob(
            await this.graphileUtils,
            SCHEDULER_TASKS.UPLOAD_GSHEETS,
            { scheduler, scheduledTime: date, ...traceProperties },
            date,
            JobPriority.LOW,
            1,
        );
        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
            jobId,
            jobGroup: jobId,
            scheduledTime: date,
            status: SchedulerJobStatus.SCHEDULED,
            targetType: 'gsheets',
            details: {
                organizationUuid: traceProperties.organizationUuid,
                projectUuid: traceProperties.projectUuid,
                createdByUserUuid: traceProperties.userUuid,
            },
        });
        return { jobId, date };
    }

    private async addGsheetsUploadJob(
        date: Date,
        jobGroup: string,
        scheduler: Scheduler,
        traceProperties: TraceTaskBase,
        cronScheduledAt?: string,
    ) {
        const graphileClient = await this.graphileUtils;

        const payload: GsheetsNotificationPayload = {
            schedulerUuid: scheduler.schedulerUuid,
            jobGroup,
            scheduledTime: date,
            ...traceProperties,
        };
        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.UPLOAD_GSHEETS,
            payload,
            date,
            JobPriority.LOW,
            6, // Max attempts, 6 retries with natural backoff means it can be retried during the next ~10mins, useful when triggering max quota errors
            undefined,
            undefined,
            cronScheduledAt,
        );

        this.analytics.track({
            event: 'scheduler_notification_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: traceProperties.userUuid,
            properties: {
                jobId: id,
                organizationId: traceProperties.organizationUuid,
                projectId: traceProperties.projectUuid,
                schedulerId: scheduler.schedulerUuid,
                schedulerTargetId: undefined,
                groupId: jobGroup,
                type: 'gsheets',
                format: scheduler.format,
                sendNow: scheduler.schedulerUuid === undefined,
            },
        });
        return { jobId: id };
    }

    private async addNotificationJob(
        date: Date,
        jobGroup: string,
        scheduler: SchedulerAndTargets | SendNowScheduler,
        target: CreateSchedulerTarget | undefined,
        targetUuid: string | undefined,
        page: NotificationPayloadBase['page'] | undefined,
        traceProperties: TraceTaskBase,
    ) {
        if (!target) {
            throw new Error('Missing target for slack or email notification');
        }
        if (!page) {
            throw new Error(
                'Missing page data for slack or email notification',
            );
        }
        if (scheduler.format === SchedulerFormat.GSHEETS) {
            throw new Error("Can't add Google sheets notification");
        }

        const graphileClient = await this.graphileUtils;

        const schedulerUuid = getSchedulerUuid(scheduler);

        const getIdentifierAndPayload = (): {
            identifier: SchedulerTaskName;
            type: 'slack' | 'email' | 'msteams' | 'googlechat';
            payload:
                | SlackNotificationPayload
                | EmailNotificationPayload
                | MsTeamsNotificationPayload
                | GoogleChatNotificationPayload;
        } => {
            if (isCreateSchedulerSlackTarget(target)) {
                return {
                    identifier: 'sendSlackNotification',
                    type: 'slack',
                    payload: {
                        schedulerUuid,
                        jobGroup,
                        scheduledTime: date,
                        page,
                        schedulerSlackTargetUuid: targetUuid,
                        scheduler,
                        channel: target.channel,
                        ...traceProperties,
                    },
                };
            }
            if (isCreateSchedulerMsTeamsTarget(target)) {
                return {
                    identifier: SCHEDULER_TASKS.SEND_MSTEAMS_NOTIFICATION,
                    type: 'msteams',
                    payload: {
                        schedulerUuid,
                        jobGroup,
                        scheduledTime: date,
                        page,
                        schedulerMsTeamsTargetUuid: targetUuid,
                        scheduler,
                        webhook: target.webhook,
                        ...traceProperties,
                    },
                };
            }
            if (isCreateSchedulerGoogleChatTarget(target)) {
                return {
                    identifier: SCHEDULER_TASKS.SEND_GOOGLE_CHAT_NOTIFICATION,
                    type: 'googlechat',
                    payload: {
                        schedulerUuid,
                        jobGroup,
                        scheduledTime: date,
                        page,
                        schedulerGoogleChatTargetUuid: targetUuid,
                        scheduler,
                        googleChatWebhook: target.googleChatWebhook,
                        ...traceProperties,
                    },
                };
            }

            return {
                identifier: 'sendEmailNotification',
                type: 'email',
                payload: {
                    schedulerUuid,
                    scheduledTime: date,
                    jobGroup,
                    page,
                    schedulerEmailTargetUuid: targetUuid,
                    scheduler,
                    recipient: target.recipient,
                    ...traceProperties,
                },
            };
        };

        const { identifier, payload, type } = getIdentifierAndPayload();
        const id = await SchedulerClient.addJob(
            graphileClient,
            identifier,
            payload,
            date,
            JobPriority.LOW,
        );

        this.analytics.track({
            event: 'scheduler_notification_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: traceProperties.userUuid,
            properties: {
                jobId: id,
                organizationId: traceProperties.organizationUuid,
                projectId: traceProperties.projectUuid,
                schedulerId: schedulerUuid,
                schedulerTargetId: targetUuid,
                groupId: jobGroup,
                type,
                format: scheduler.format,
                sendNow: schedulerUuid === undefined,
            },
        });
        return { target, jobId: id };
    }

    // Batch notification methods - spawn one job per delivery type

    private async addSlackBatchNotificationJob(
        date: Date,
        jobGroup: string,
        scheduler: SchedulerAndTargets,
        targets: SchedulerSlackTarget[],
        page: NotificationPayloadBase['page'],
        traceProperties: TraceTaskBase,
    ) {
        const graphileClient = await this.graphileUtils;

        const payload: SlackBatchNotificationPayload = {
            schedulerUuid: scheduler.schedulerUuid,
            jobGroup,
            scheduledTime: date,
            page,
            targets,
            scheduler,
            ...traceProperties,
        };

        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.SEND_SLACK_BATCH_NOTIFICATION,
            payload,
            date,
            JobPriority.LOW,
        );

        this.analytics.track({
            event: 'scheduler_notification_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: traceProperties.userUuid,
            properties: {
                jobId: id,
                organizationId: traceProperties.organizationUuid,
                projectId: traceProperties.projectUuid,
                schedulerId: scheduler.schedulerUuid,
                groupId: jobGroup,
                type: 'slack',
                targetCount: targets.length,
                format: scheduler.format,
                sendNow: false,
            },
        });

        return {
            jobId: id,
            type: 'slack' as const,
            targetCount: targets.length,
        };
    }

    private async addEmailBatchNotificationJob(
        date: Date,
        jobGroup: string,
        scheduler: SchedulerAndTargets,
        targets: SchedulerEmailTarget[],
        page: NotificationPayloadBase['page'],
        traceProperties: TraceTaskBase,
    ) {
        const graphileClient = await this.graphileUtils;

        const payload: EmailBatchNotificationPayload = {
            schedulerUuid: scheduler.schedulerUuid,
            jobGroup,
            scheduledTime: date,
            page,
            targets,
            scheduler,
            ...traceProperties,
        };

        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION,
            payload,
            date,
            JobPriority.LOW,
        );

        this.analytics.track({
            event: 'scheduler_notification_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: traceProperties.userUuid,
            properties: {
                jobId: id,
                organizationId: traceProperties.organizationUuid,
                projectId: traceProperties.projectUuid,
                schedulerId: scheduler.schedulerUuid,
                groupId: jobGroup,
                type: 'email',
                targetCount: targets.length,
                format: scheduler.format,
                sendNow: false,
            },
        });

        return {
            jobId: id,
            type: 'email' as const,
            targetCount: targets.length,
        };
    }

    private async addMsTeamsBatchNotificationJob(
        date: Date,
        jobGroup: string,
        scheduler: SchedulerAndTargets,
        targets: SchedulerMsTeamsTarget[],
        page: NotificationPayloadBase['page'],
        traceProperties: TraceTaskBase,
    ) {
        const graphileClient = await this.graphileUtils;

        const payload: MsTeamsBatchNotificationPayload = {
            schedulerUuid: scheduler.schedulerUuid,
            jobGroup,
            scheduledTime: date,
            page,
            targets,
            scheduler,
            ...traceProperties,
        };

        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.SEND_MSTEAMS_BATCH_NOTIFICATION,
            payload,
            date,
            JobPriority.LOW,
        );

        this.analytics.track({
            event: 'scheduler_notification_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: traceProperties.userUuid,
            properties: {
                jobId: id,
                organizationId: traceProperties.organizationUuid,
                projectId: traceProperties.projectUuid,
                schedulerId: scheduler.schedulerUuid,
                groupId: jobGroup,
                type: 'msteams',
                targetCount: targets.length,
                format: scheduler.format,
                sendNow: false,
            },
        });

        return {
            jobId: id,
            type: 'msteams' as const,
            targetCount: targets.length,
        };
    }

    private async addGoogleChatBatchNotificationJob(
        date: Date,
        jobGroup: string,
        scheduler: SchedulerAndTargets,
        targets: SchedulerGoogleChatTarget[],
        page: NotificationPayloadBase['page'],
        traceProperties: TraceTaskBase,
    ) {
        const graphileClient = await this.graphileUtils;

        const payload: GoogleChatBatchNotificationPayload = {
            schedulerUuid: scheduler.schedulerUuid,
            jobGroup,
            scheduledTime: date,
            page,
            targets,
            scheduler,
            ...traceProperties,
        };

        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.SEND_GOOGLE_CHAT_BATCH_NOTIFICATION,
            payload,
            date,
            JobPriority.LOW,
        );

        this.analytics.track({
            event: 'scheduler_notification_job.created',
            anonymousId: LightdashAnalytics.anonymousId,
            userId: traceProperties.userUuid,
            properties: {
                jobId: id,
                organizationId: traceProperties.organizationUuid,
                projectId: traceProperties.projectUuid,
                schedulerId: scheduler.schedulerUuid,
                groupId: jobGroup,
                type: 'googlechat',
                targetCount: targets.length,
                format: scheduler.format,
                sendNow: false,
            },
        });

        return {
            jobId: id,
            type: 'googlechat' as const,
            targetCount: targets.length,
        };
    }

    async generateDailyJobsForScheduler(
        scheduler: SchedulerAndTargets,
        traceProperties: TraceTaskBase,
        defaultTimezone: string,
        // startingDateTime specifies that time after which to generate jobs.
        // If not provided, it will generate job after now, which is the desired
        // behavior for new schedulers and updates.
        startingDateTime?: Date,
    ): Promise<void> {
        if (scheduler.enabled === false) return; // Do not add jobs for disabled schedulers

        const dates = getDailyDatesFromCron(
            {
                cron: scheduler.cron,
                timezone: scheduler.timezone || defaultTimezone,
            },
            startingDateTime,
        );

        const queueName = this.lightdashConfig.allowMultiOrgs
            ? getOrgDeliveryQueueName(traceProperties.organizationUuid)
            : undefined;

        try {
            const promises = dates.map((date: Date) =>
                this.addScheduledDeliveryJob(
                    date,
                    {
                        ...scheduler,
                        ...traceProperties,
                    },
                    scheduler.schedulerUuid,
                    queueName,
                    scheduler.format === SchedulerFormat.GSHEETS
                        ? date.toISOString()
                        : undefined,
                ),
            );

            Logger.info(
                `Creating ${
                    promises.length
                } scheduled delivery jobs for scheduler ${
                    scheduler.schedulerUuid
                }. Cron: ${scheduler.cron} Timezone: ${
                    scheduler.timezone || defaultTimezone
                } Since: ${startingDateTime || '(now)'}`,
            );
            const jobs = await Promise.all(promises);
            Logger.info(
                `Created ${
                    promises.length
                } scheduled delivery jobs for scheduler ${
                    scheduler.schedulerUuid
                }. Job IDs: ${jobs.map((j) => j.jobId)}`,
            );
            void jobs.map(({ jobId, date }) =>
                this.schedulerModel.logSchedulerJob({
                    task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                    schedulerUuid: scheduler.schedulerUuid,
                    jobGroup: jobId,
                    jobId,
                    scheduledTime: date,
                    status: SchedulerJobStatus.SCHEDULED,
                    details: {
                        projectUuid: traceProperties.projectUuid,
                        organizationUuid: traceProperties.organizationUuid,
                        createdByUserUuid: scheduler.createdBy,
                    },
                }),
            );
        } catch (err: AnyType) {
            Logger.error(
                `Unable to schedule job for scheduler ${scheduler.schedulerUuid}`,
                err,
            );
            throw err;
        }
    }

    async generateJobsForSchedulerTargets(
        scheduledTime: Date,
        scheduler: SchedulerAndTargets | SendNowScheduler,
        page: NotificationPayloadBase['page'] | undefined,
        parentJobId: string,
        traceProperties: TraceTaskBase,
        perChannelPages?: {
            email?: NotificationPayloadBase['page'];
            slack?: NotificationPayloadBase['page'];
            msteams?: NotificationPayloadBase['page'];
            googlechat?: NotificationPayloadBase['page'];
        },
        aiSummary?: SchedulerAiSummaryDelivery,
        cronScheduledAt?: string,
    ) {
        const schedulerUuid = getSchedulerUuid(scheduler);

        try {
            if (scheduler.format === SchedulerFormat.GSHEETS) {
                if (!hasSchedulerUuid(scheduler)) {
                    throw Error(
                        'Unable to run Google sheet delivery on unsaved scheduled delivery',
                    );
                }
                Logger.info(
                    `Creating gsheet notification jobs for scheduler ${schedulerUuid}`,
                );
                const job = await this.addGsheetsUploadJob(
                    scheduledTime,
                    parentJobId,
                    scheduler,
                    traceProperties,
                    cronScheduledAt,
                );
                return [{ ...job, target: undefined }];
            }

            const notificationTraceProperties = aiSummary
                ? { ...traceProperties, ...aiSummary }
                : traceProperties;

            // For saved schedulers, use batch jobs (one job per delivery type)
            // For "Send Now" (unsaved schedulers), fall back to individual jobs
            if (hasSchedulerUuid(scheduler)) {
                return await this.generateBatchJobsForSchedulerTargets(
                    scheduledTime,
                    scheduler,
                    page,
                    parentJobId,
                    notificationTraceProperties,
                    perChannelPages,
                );
            }

            // Legacy behavior for "Send Now" - individual jobs per target
            const targetTypeOf = (
                target: CreateSchedulerTarget,
            ): 'slack' | 'msteams' | 'googlechat' | 'email' => {
                if (isCreateSchedulerSlackTarget(target)) return 'slack';
                if (isCreateSchedulerMsTeamsTarget(target)) return 'msteams';
                if (isCreateSchedulerGoogleChatTarget(target))
                    return 'googlechat';
                return 'email';
            };

            const promises = scheduler.targets.map(async (target) => {
                const type = targetTypeOf(target);
                const targetPage = perChannelPages
                    ? (perChannelPages[type] ?? page)
                    : page;
                const result = await this.addNotificationJob(
                    scheduledTime,
                    parentJobId,
                    scheduler,
                    target,
                    getSchedulerTargetUuid(target),
                    targetPage,
                    notificationTraceProperties,
                );
                return { ...result, type };
            });
            Logger.info(
                `Creating ${promises.length} notification jobs for scheduler ${schedulerUuid}`,
            );
            const results = await Promise.all(promises);
            Logger.info('scheduler.fanout_created', {
                schedulerUuid,
                parentJobId,
                childJobs: results.map(({ type, jobId }) => ({
                    type,
                    jobId,
                    targetCount: 1,
                })),
            });
            return results.map(({ target, jobId }) => ({ target, jobId }));
        } catch (err: AnyType) {
            Logger.error(
                `Unable to schedule notification job for scheduler ${schedulerUuid}`,
                err,
            );
            throw err;
        }
    }

    private async generateBatchJobsForSchedulerTargets(
        scheduledTime: Date,
        scheduler: SchedulerAndTargets,
        page: NotificationPayloadBase['page'] | undefined,
        parentJobId: string,
        traceProperties: TraceTaskBase,
        perChannelPages?: {
            email?: NotificationPayloadBase['page'];
            slack?: NotificationPayloadBase['page'];
            msteams?: NotificationPayloadBase['page'];
            googlechat?: NotificationPayloadBase['page'];
        },
    ) {
        if (!page) {
            throw new Error(
                'Missing page data for slack, email, msteams, or googlechat notification',
            );
        }

        // Group targets by type
        const slackTargets = scheduler.targets.filter(isSlackTarget);
        const emailTargets = scheduler.targets.filter(isEmailTarget);
        const msTeamsTargets = scheduler.targets.filter(isMsTeamsTarget);
        const googleChatTargets = scheduler.targets.filter(isGoogleChatTarget);

        const batchJobs: Promise<{
            jobId: string;
            type: 'slack' | 'email' | 'msteams' | 'googlechat';
            targetCount: number;
        }>[] = [];

        if (slackTargets.length > 0) {
            batchJobs.push(
                this.addSlackBatchNotificationJob(
                    scheduledTime,
                    parentJobId,
                    scheduler,
                    slackTargets,
                    perChannelPages?.slack ?? page,
                    traceProperties,
                ),
            );
        }

        if (emailTargets.length > 0) {
            batchJobs.push(
                this.addEmailBatchNotificationJob(
                    scheduledTime,
                    parentJobId,
                    scheduler,
                    emailTargets,
                    perChannelPages?.email ?? page,
                    traceProperties,
                ),
            );
        }

        if (msTeamsTargets.length > 0) {
            batchJobs.push(
                this.addMsTeamsBatchNotificationJob(
                    scheduledTime,
                    parentJobId,
                    scheduler,
                    msTeamsTargets,
                    perChannelPages?.msteams ?? page,
                    traceProperties,
                ),
            );
        }

        if (googleChatTargets.length > 0) {
            batchJobs.push(
                this.addGoogleChatBatchNotificationJob(
                    scheduledTime,
                    parentJobId,
                    scheduler,
                    googleChatTargets,
                    perChannelPages?.googlechat ?? page,
                    traceProperties,
                ),
            );
        }

        Logger.info(
            `Creating ${batchJobs.length} batch notification jobs for scheduler ${scheduler.schedulerUuid} ` +
                `(slack: ${slackTargets.length}, email: ${emailTargets.length}, msteams: ${msTeamsTargets.length}, googlechat: ${googleChatTargets.length})`,
        );

        const results = await Promise.all(batchJobs);

        Logger.info('scheduler.fanout_created', {
            schedulerUuid: scheduler.schedulerUuid,
            parentJobId,
            childJobs: results.map(({ type, jobId, targetCount }) => ({
                type,
                jobId,
                targetCount,
            })),
        });

        return results.map((result) => ({
            jobId: result.jobId,
            target: undefined,
        }));
    }

    async uploadGsheetFromQueryJob(payload: UploadMetricGsheetPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.UPLOAD_GSHEET_FROM_QUERY,
            payload,
            now,
            JobPriority.HIGH,
            // Single attempt: a retry would re-run the slow warehouse query.
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.UPLOAD_GSHEET_FROM_QUERY,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                exploreId: payload.exploreId,
                metricQuery: payload.metricQuery,
                organizationUuid: payload.organizationUuid,
            },
        });

        return { jobId };
    }

    async uploadGsheetFromRowsJob(payload: UploadGsheetFromRowsPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.UPLOAD_GSHEET_FROM_QUERY,
            payload,
            now,
            JobPriority.HIGH,
            3,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.UPLOAD_GSHEET_FROM_QUERY,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
                title: payload.title,
                rowCount: payload.rows.length,
            },
        });

        return { jobId };
    }

    async generateValidation(payload: ValidateProjectPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.VALIDATE_PROJECT,
            payload,
            now,
            JobPriority.MEDIUM,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.VALIDATE_PROJECT,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
                context: payload.context,
                onlyValidateExploresInArgs: payload.onlyValidateExploresInArgs,
            },
        });

        return jobId;
    }

    async runSql(payload: SqlRunnerPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.SQL_RUNNER,
            payload,
            now,
            JobPriority.HIGH,
        );
        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.SQL_RUNNER,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
            },
        });

        return jobId;
    }

    async runSqlPivotQuery(payload: SqlRunnerPivotQueryPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.SQL_RUNNER_PIVOT_QUERY,
            payload,
            now,
            JobPriority.HIGH,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.SQL_RUNNER_PIVOT_QUERY,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
            },
        });

        return jobId;
    }

    async copyPreviewContent(payload: CopyPreviewContentPayload) {
        const graphileClient = await this.graphileUtils;
        return SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.COPY_PREVIEW_CONTENT,
            payload,
            new Date(),
            JobPriority.HIGH,
            1, // Content duplication is not safe to retry.
        );
    }

    async compileProject(payload: CompileProjectPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.COMPILE_PROJECT,
            payload,
            now,
            JobPriority.HIGH,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.COMPILE_PROJECT,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.createdByUserUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                requestMethod: payload.requestMethod,
                isPreview: payload.isPreview,
                jobUuid: payload.jobUuid,
                compilationSource: payload.compilationSource,
            },
        });

        return { jobId };
    }

    async learnSandboxCommand(payload: {
        commandUuid: string;
        projectUuid: string;
        organizationUuid: string;
        userUuid: string;
    }): Promise<string> {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        // One queue per bucket: graphile runs a queue's jobs serially, so this
        // caps concurrent dbt processes on the worker and serialises a project.
        const queueName = learnSandboxQueueName(
            payload.projectUuid,
            resolveSandboxRuntime().maxConcurrentCommands,
        );
        const id = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.LEARN_SANDBOX_COMMAND,
            payload,
            now,
            JobPriority.HIGH,
            1,
            undefined,
            queueName,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.LEARN_SANDBOX_COMMAND,
            jobId: id,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
                createdByUserUuid: payload.userUuid,
                commandUuid: payload.commandUuid,
            },
        });

        return id;
    }

    async materializePreAggregate(
        payload: MaterializePreAggregatePayload,
        scheduledAt: Date = new Date(),
    ) {
        const graphileClient = await this.graphileUtils;

        const jobKey =
            payload.trigger === 'cron'
                ? `preagg:${payload.preAggregateDefinitionUuid}:cron:${scheduledAt.getTime()}`
                : `preagg:${payload.preAggregateDefinitionUuid}:${payload.trigger}`;

        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.MATERIALIZE_PRE_AGGREGATE,
            payload,
            scheduledAt,
            JobPriority.MEDIUM,
            1,
            jobKey,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.MATERIALIZE_PRE_AGGREGATE,
            jobId,
            scheduledTime: scheduledAt,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                preAggregateDefinitionUuid: payload.preAggregateDefinitionUuid,
                trigger: payload.trigger,
            },
        });

        return { jobId };
    }

    async createProjectWithCompile(
        payload: SchedulerCreateProjectWithCompilePayload,
    ) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();

        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.CREATE_PROJECT_WITH_COMPILE,
            payload,
            now,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.CREATE_PROJECT_WITH_COMPILE,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.createdByUserUuid,
                organizationUuid: payload.organizationUuid,
                requestMethod: payload.requestMethod,
                isPreview: payload.isPreview,
                projectUuid: payload.projectUuid,
            },
        });

        return { jobId };
    }

    /**
     * Whether the worker still holds the job: queued, or locked since
     * `lockedAfter`. A lock older than that belongs to a worker that died
     * mid-run; graphile only releases it hours later.
     */
    async hasCreateProjectWithCompileJob(
        jobUuid: string,
        lockedAfter: Date,
    ): Promise<boolean> {
        const graphileClient = await this.graphileUtils;
        const result = await graphileClient.withPgClient((pgClient) =>
            pgClient.query<{ exists: boolean }>(
                `SELECT EXISTS (
                    SELECT 1
                    FROM graphile_worker.jobs
                    WHERE task_identifier = $1
                      AND payload->>'jobUuid' = $2
                      AND (locked_at IS NULL OR locked_at > $3)
                ) AS exists`,
                [
                    SCHEDULER_TASKS.CREATE_PROJECT_WITH_COMPILE,
                    jobUuid,
                    lockedAfter,
                ],
            ),
        );
        return result.rows[0]?.exists ?? false;
    }

    async testAndCompileProject(payload: CompileProjectPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.TEST_AND_COMPILE_PROJECT,
            payload,
            now,
            JobPriority.HIGH,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.TEST_AND_COMPILE_PROJECT,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.createdByUserUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                requestMethod: payload.requestMethod,
                isPreview: payload.isPreview,
                jobUuid: payload.jobUuid,
            },
        });

        return { jobId };
    }

    async scheduleTask<T extends SchedulerTaskName>(
        task: SchedulerTaskName,
        payload: TaskPayloadMap[T],
        priority?: JobPriority,
        retries?: number,
    ) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            task,
            payload,
            now,
            priority ?? JobPriority.LOW,
            retries || 1,
        );

        await this.schedulerModel.logSchedulerJob({
            task,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                userUuid: payload.userUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                createdByUserUuid: payload.userUuid,
            },
        });

        return { jobId };
    }

    /**
     * `join` keeps the pending job's earlier run time, so a new message joins the open window.
     * `set` moves it, for the digest job, which knows the oldest waiting message.
     */
    async scheduleNotificationDigest(
        key: NotificationDigestKey,
        runAt: Date,
        mode: 'join' | 'set',
    ) {
        const graphileClient = await this.graphileUtils;
        const { id: jobId } = await graphileClient.addJob(
            SCHEDULER_TASKS.SEND_NOTIFICATION_DIGEST,
            key,
            {
                runAt,
                maxAttempts: 3,
                priority: JobPriority.LOW,
                jobKey: `notification-digest:${key.channel}:${key.organizationUuid}:${key.userUuid}`,
                jobKeyMode: mode === 'join' ? 'preserve_run_at' : 'replace',
            },
        );
        return { jobId };
    }

    async warmWarehouseTablesCache(payload: TraceTaskBase) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.WARM_WAREHOUSE_TABLES_CACHE,
            payload,
            now,
            JobPriority.LOW,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.WARM_WAREHOUSE_TABLES_CACHE,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                userUuid: payload.userUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                createdByUserUuid: payload.userUuid,
            },
        });

        return { jobId };
    }

    async backfillDefaultUserSpaces(payload: BackfillDefaultUserSpacesPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.BACKFILL_DEFAULT_USER_SPACES,
            payload,
            now,
            JobPriority.LOW,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.BACKFILL_DEFAULT_USER_SPACES,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                userUuid: payload.userUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                createdByUserUuid: payload.userUuid,
            },
        });

        return { jobId };
    }

    async replaceCustomFields(payload: ReplaceCustomFieldsPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.REPLACE_CUSTOM_FIELDS,
            payload,
            now,
            JobPriority.LOW,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.REPLACE_CUSTOM_FIELDS,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                userUuid: payload.userUuid,
                organizationUuid: payload.organizationUuid,
                projectUuid: payload.projectUuid,
                createdByUserUuid: payload.userUuid,
            },
        });

        return { jobId };
    }

    // Indexes catalog and calculates chart usages - for example, metric_1 is used by 2 charts, so its chart_usage will be 2
    async indexCatalog(payload: SchedulerIndexCatalogJobPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.INDEX_CATALOG,
            payload,
            now,
            JobPriority.MEDIUM,
            undefined,
            undefined,
            `index-catalog-${payload.projectUuid}`,
        );
        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.INDEX_CATALOG,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
            },
        });

        return jobId;
    }

    async getJobStatistics(): Promise<
        { error: boolean; locked: boolean; count: number }[]
    > {
        const graphileClient = await this.graphileUtils;
        const query = `
            select
              last_error is not null as error,
              locked_by is not null as locked,
              count(*) as count
            from graphile_worker.jobs
            group by 1, 2
        `;
        const stats = await graphileClient.withPgClient(async (pgClient) => {
            const { rows } = await pgClient.query(query);
            return rows;
        });
        return stats;
    }

    async getRecentRunningJobs({
        afterId,
        limit,
    }: {
        afterId: string | null;
        limit: number;
    }): Promise<RunningJob[]> {
        const graphileClient = await this.graphileUtils;
        const result = await graphileClient.withPgClient(async (pgClient) => {
            const { rows } = await pgClient.query(
                `
                SELECT id, task_identifier, locked_at, locked_by, run_at,
                  payload->>'schedulerUuid' AS scheduler_uuid,
                  payload->>'projectUuid' AS project_uuid,
                  payload->>'organizationUuid' AS organization_uuid,
                  payload->>'userUuid' AS user_uuid,
                  CASE WHEN json_typeof(payload->'jobUuid') = 'string'
                    THEN NULLIF(payload->>'jobUuid', '')
                  END AS job_uuid
                FROM graphile_worker.jobs
                WHERE locked_by IS NOT NULL
                  AND locked_at IS NOT NULL
                  AND run_at < now()
                  AND (
                    locked_at > now() - $1::interval
                    OR locked_at < now() - $2::interval
                  )
                  AND ($3::bigint IS NULL OR id > $3::bigint)
                ORDER BY id ASC
                LIMIT $4
            `,
                [
                    `${SchedulerClient.STUCK_JOB_WINDOW} hours`,
                    `${SchedulerClient.DEAD_LOCK_AFTER_HOURS} hours`,
                    afterId,
                    limit,
                ],
            );
            return rows;
        });
        return result.map(
            (row: {
                id: string;
                task_identifier: string;
                locked_at: Date;
                locked_by: string;
                run_at: Date;
                scheduler_uuid: string | null;
                project_uuid: string | null;
                organization_uuid: string | null;
                user_uuid: string | null;
                job_uuid: string | null;
            }) => ({
                id: row.id,
                taskIdentifier: row.task_identifier,
                lockedAt: new Date(row.locked_at),
                lockedBy: row.locked_by,
                runAt: new Date(row.run_at),
                schedulerUuid: row.scheduler_uuid,
                projectUuid: row.project_uuid,
                organizationUuid: row.organization_uuid,
                userUuid: row.user_uuid,
                jobUuid: row.job_uuid,
            }),
        );
    }

    /**
     * Releases jobs still locked by the given worker for longer than
     * DEAD_LOCK_AFTER_HOURS: fail_job clears the job and queue locks, then
     * permanently_fail_jobs stops automatic retries. Younger locks are skipped.
     * Returns the ids actually released.
     */
    async failJobs(
        jobs: { id: string; lockedBy: string }[],
        errorMessage: string,
    ): Promise<string[]> {
        if (jobs.length === 0) return [];
        const graphileClient = await this.graphileUtils;
        return graphileClient.withPgClient(async (pgClient) => {
            await pgClient.query('BEGIN');
            try {
                const { rows } = await pgClient.query<{ id: string | null }>(
                    `
                    SELECT (graphile_worker.fail_job(jobs.locked_by, jobs.id, $3)).id
                    FROM graphile_worker.jobs
                    JOIN unnest($1::bigint[], $2::text[]) AS stuck(id, locked_by)
                      ON stuck.id = jobs.id AND stuck.locked_by = jobs.locked_by
                    WHERE jobs.locked_at < now() - $4::interval
                `,
                    [
                        jobs.map(({ id }) => id),
                        jobs.map(({ lockedBy }) => lockedBy),
                        errorMessage,
                        `${SchedulerClient.DEAD_LOCK_AFTER_HOURS} hours`,
                    ],
                );
                const released = rows.flatMap(({ id }) =>
                    id === null ? [] : [id],
                );
                if (released.length > 0)
                    await pgClient.query(
                        'SELECT id FROM graphile_worker.permanently_fail_jobs($1::bigint[], $2)',
                        [released, errorMessage],
                    );
                await pgClient.query('COMMIT');
                return released;
            } catch (error) {
                await pgClient.query('ROLLBACK');
                throw error;
            }
        });
    }

    async downloadAsyncQueryResults(payload: DownloadAsyncQueryResultsPayload) {
        const graphileClient = await this.graphileUtils;
        const now = new Date();
        const jobId = await SchedulerClient.addJob(
            graphileClient,
            SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS,
            payload,
            now,
            JobPriority.MEDIUM,
            1,
        );

        await this.schedulerModel.logSchedulerJob({
            task: SCHEDULER_TASKS.DOWNLOAD_ASYNC_QUERY_RESULTS,
            jobId,
            scheduledTime: now,
            status: SchedulerJobStatus.SCHEDULED,
            details: {
                createdByUserUuid: payload.userUuid,
                projectUuid: payload.projectUuid,
                organizationUuid: payload.organizationUuid,
            },
        });

        return jobId;
    }

    async syncSlackChannelsJob(
        payload: SyncSlackChannelsPayload,
    ): Promise<string> {
        const graphileClient = await this.graphileUtils;
        const now = new Date();

        // Use job key for deduplication - only one sync per organization at a time
        const jobKey = `slack-channel-sync:${payload.organizationUuid}`;

        const { id: jobId } = await graphileClient.addJob(
            SCHEDULER_TASKS.SYNC_SLACK_CHANNELS,
            payload,
            {
                runAt: now,
                maxAttempts: 3,
                priority: JobPriority.LOW,
                jobKey, // Deduplication - replaces existing job with same key
            },
        );

        Logger.debug(
            `Scheduled Slack channel sync job for organization ${payload.organizationUuid}`,
        );

        return jobId;
    }

    async scheduleInitialUsageProcessing(
        payload: TraceTaskBase,
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;
        await graphileClient.addJob(
            SCHEDULER_TASKS.COMPACT_USAGE_EVENTS,
            payload,
            {
                queueName: 'usage-events-compaction',
                jobKey: `initial-usage-processing:${payload.organizationUuid}`,
                // Recreating the project must revive failed initial processing.
                jobKeyMode: 'preserve_run_at',
                maxAttempts: 1,
                priority: JobPriority.LOW,
            },
        );
    }

    async scheduleUsageEventHistory(
        payload: CompactUsageEventsPayload,
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;
        await graphileClient.addJob(
            SCHEDULER_TASKS.COMPACT_USAGE_EVENTS,
            { ...payload, includeHistory: true },
            {
                queueName: 'usage-events-compaction',
                jobKey: `usage-event-history:${payload.organizationUuid || 'all'}`,
                jobKeyMode: 'preserve_run_at',
                runAt: new Date(Date.now() + 60_000),
                maxAttempts: 3,
                priority: JobPriority.LOW,
            },
        );
    }

    async retryFailedUsageEventHistory(): Promise<void> {
        const graphileClient = await this.graphileUtils;
        // The installed JS wrapper drops attempts: 0; call Graphile's SQL API.
        await graphileClient.withPgClient((pgClient) =>
            pgClient.query(
                `SELECT id FROM graphile_worker.reschedule_jobs(
                    ARRAY(SELECT id FROM graphile_worker.jobs
                          WHERE task_identifier = $1 AND key LIKE 'usage-event-history:%'
                            AND attempts >= max_attempts AND locked_at IS NULL),
                    run_at := NOW() + INTERVAL '1 minute', attempts := 0
                )`,
                [SCHEDULER_TASKS.COMPACT_USAGE_EVENTS],
            ),
        );
    }

    async scheduleAnalyticsContentReconciliation(
        organizationUuid: string | null,
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;
        await graphileClient.addJob(
            SCHEDULER_TASKS.RECONCILE_ANALYTICS_CONTENT,
            { organizationUuid: organizationUuid ?? undefined },
            {
                queueName: 'analytics-content-reconciliation',
                jobKey: `analytics-content-reconciliation:${organizationUuid ?? 'all'}`,
                // Allow the next processing run to revive exhausted retries.
                jobKeyMode: 'preserve_run_at',
                maxAttempts: 3,
                priority: JobPriority.LOW,
            },
        );
    }

    async scheduleAnalyticsContentSync(
        payload: SyncAnalyticsContentPayload,
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;
        await graphileClient.addJob(
            SCHEDULER_TASKS.SYNC_ANALYTICS_CONTENT,
            payload,
            {
                queueName: 'analytics-content-sync',
                jobKey: `analytics-content-sync:${payload.organizationUuid}`,
                // Allow the next processing run to revive exhausted retries.
                jobKeyMode: 'preserve_run_at',
                maxAttempts: 3,
                priority: JobPriority.LOW,
            },
        );
    }

    async getUsageHistoryBackfillJob(
        organizationUuid: string,
    ): Promise<{ running: boolean; failed: boolean }> {
        const graphileClient = await this.graphileUtils;
        const result = await graphileClient.withPgClient((pgClient) =>
            pgClient.query(
                'SELECT locked_at, attempts, max_attempts, last_error FROM graphile_worker.jobs WHERE key = $1',
                [`usage-query-history:${organizationUuid}`],
            ),
        );
        const job = result.rows[0];
        return {
            running:
                !!job &&
                (job.locked_at !== null || job.attempts < job.max_attempts),
            failed: !!job?.last_error,
        };
    }

    async scheduleUsageHistoryBackfill(payload: TraceTaskBase): Promise<void> {
        if (
            (await this.getUsageHistoryBackfillJob(payload.organizationUuid))
                .running
        )
            return;
        const graphileClient = await this.graphileUtils;
        // Serialize backfills on one low-priority worker without locking nightly compaction.
        await graphileClient.addJob(
            SCHEDULER_TASKS.BACKFILL_USAGE_QUERY_HISTORY,
            payload,
            {
                queueName: 'usage-history-backfill',
                jobKey: `usage-query-history:${payload.organizationUuid}`,
                jobKeyMode: 'replace',
                maxAttempts: 1,
                priority: JobPriority.LOW,
            },
        );
    }

    // --- Managed Agent Heartbeat ---

    async scheduleManagedAgentHeartbeat(
        cronPattern: string,
        projectUuid: string,
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;

        const arr = stringToArray(cronPattern);
        const schedule = getSchedule(arr, new Date(), 'UTC');
        const nextRun = schedule.next().toJSDate();

        await graphileClient.addJob(
            SCHEDULER_TASKS.MANAGED_AGENT_HEARTBEAT,
            {
                projectUuid,
                organizationUuid: '',
                userUuid: '',
                triggeredBy: 'cron',
            } satisfies ManagedAgentHeartbeatPayload,
            {
                runAt: nextRun,
                maxAttempts: 1,
                priority: JobPriority.LOW,
                jobKey: `managed-agent-heartbeat:${projectUuid}`,
            },
        );

        Logger.info(
            `Scheduled managed agent heartbeat for ${projectUuid} at ${nextRun.toISOString()}`,
        );
    }

    // EE-only handler: re-ingests lightdash.project_context.yml after a compile.
    // No-op in OSS (see SchedulerWorker), so it's safe to enqueue unconditionally.
    async ingestProjectContext(payload: TraceTaskBase): Promise<void> {
        const graphileClient = await this.graphileUtils;
        await graphileClient.addJob(
            SCHEDULER_TASKS.INGEST_PROJECT_CONTEXT,
            payload,
            {
                runAt: new Date(),
                maxAttempts: 1,
                priority: JobPriority.LOW,
                jobKey: `ingest-project-context:${payload.projectUuid}`,
            },
        );
    }

    async triggerManagedAgentHeartbeat(
        projectUuid: string,
        triggeredBy: 'manual' | 'on_enable',
    ): Promise<void> {
        const graphileClient = await this.graphileUtils;

        await graphileClient.addJob(
            SCHEDULER_TASKS.MANAGED_AGENT_HEARTBEAT,
            {
                projectUuid,
                organizationUuid: '',
                userUuid: '',
                triggeredBy,
            } satisfies ManagedAgentHeartbeatPayload,
            {
                runAt: new Date(),
                maxAttempts: 1,
                priority: JobPriority.LOW,
                jobKey: `managed-agent-heartbeat:immediate:${projectUuid}`,
            },
        );

        Logger.info(
            `Triggered immediate managed agent heartbeat for ${projectUuid} (${triggeredBy})`,
        );
    }

    async cancelManagedAgentHeartbeat(projectUuid?: string): Promise<void> {
        const graphileClient = await this.graphileUtils;
        await graphileClient.withPgClient(async (pgClient) => {
            if (projectUuid) {
                await pgClient.query(
                    `DELETE FROM graphile_worker.jobs
                     WHERE locked_by IS NULL AND key IN ($1, $2)`,
                    [
                        `managed-agent-heartbeat:${projectUuid}`,
                        `managed-agent-heartbeat:immediate:${projectUuid}`,
                    ],
                );
            } else {
                await pgClient.query(
                    `DELETE FROM graphile_worker.jobs
                     WHERE key LIKE 'managed-agent-heartbeat%' AND locked_by IS NULL`,
                );
            }
        });
        Logger.info(
            `Cancelled pending managed agent heartbeat job${projectUuid ? ` for ${projectUuid}` : 's'}`,
        );
    }
}
