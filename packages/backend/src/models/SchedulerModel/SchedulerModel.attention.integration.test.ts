import {
    SCHEDULER_TASKS,
    SchedulerFormat,
    SchedulerJobStatus,
    SchedulerRunStatus,
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_PROJECT,
    type SchedulerPauseNotice,
    type SheetsFailureNotice,
    type SheetsFailureNoticePayload,
} from '@lightdash/common';
import { runMigrations as runGraphileMigrations } from 'graphile-worker';
import knex, { type Knex } from 'knex';
import { Pool } from 'pg';
import { DashboardsTableName } from '../../database/entities/dashboards';
import {
    SchedulerLogTableName,
    SchedulerTableName,
} from '../../database/entities/scheduler';
import { SheetsFailureAction } from '../../scheduler/SchedulerDeliveryError';
import { notifySchedulerFailure } from '../../services/SchedulerService/SchedulerNotifications';
import { EmailModel } from '../EmailModel';
import { NotificationsModel } from '../NotificationsModel/NotificationsModel';
import { OrganizationMemberProfileModel } from '../OrganizationMemberProfileModel';
import { SchedulerModel } from './index';

describe('SchedulerModel delivery failures', () => {
    let database: Knex;
    let transaction: Knex.Transaction;
    let model: SchedulerModel;
    let dashboardUuid: string;

    beforeAll(async () => {
        if (!process.env.PGDATABASE && !process.env.PGCONNECTIONURI) {
            throw new Error('Set a seeded PostgreSQL database for this test');
        }
        database = knex({
            client: 'pg',
            connection: process.env.PGCONNECTIONURI ?? {
                host: process.env.PGHOST,
                port: Number(process.env.PGPORT ?? 5432),
                user: process.env.PGUSER,
                password: process.env.PGPASSWORD,
                database: process.env.PGDATABASE,
            },
            pool: { min: 0, max: 1 },
        });
        const dashboard = await database(DashboardsTableName)
            .where({
                project_uuid: SEED_PROJECT.project_uuid,
                slug: 'jaffle-dashboard',
            })
            .first('dashboard_uuid');
        if (!dashboard) throw new Error('Seeded Jaffle dashboard is missing');
        dashboardUuid = dashboard.dashboard_uuid;
    });

    beforeAll(async () => {
        const pool = new Pool({
            connectionString: process.env.PGCONNECTIONURI,
        });
        try {
            await runGraphileMigrations({ pgPool: pool });
        } finally {
            await pool.end();
        }
    });

    beforeEach(async () => {
        transaction = await database.transaction();
        model = new SchedulerModel({ database: transaction });
    });

    afterEach(async () => {
        await transaction?.rollback();
    });

    afterAll(async () => {
        await database?.destroy();
    });

    const createScheduler = (name: string, format = SchedulerFormat.IMAGE) =>
        model.createScheduler({
            name: `Attention fixture ${name}`,
            dashboardUuid,
            savedChartUuid: null,
            savedSqlUuid: null,
            appUuid: null,
            appName: null,
            createdBy: SEED_ORG_1_ADMIN.user_uuid,
            format,
            cron: '0 9 * * *',
            options: {},
            enabled: true,
            includeLinks: true,
            targets: [],
        });

    const getPage = (
        page: number,
        filters: { needsAttention?: boolean; enabled?: boolean } = {
            needsAttention: true,
        },
    ) =>
        model.getSchedulers({
            organizationUuid: SEED_ORG_1.organization_uuid,
            projectUuid: SEED_PROJECT.project_uuid,
            searchQuery: 'Attention fixture',
            filters,
            paginateArgs: { page, pageSize: 1 },
        });

    it('filters before paginating and preserves the first automatic disable reason', async () => {
        const active = await createScheduler('active');
        const paused = await createScheduler('manually paused');
        const first = await createScheduler('report A');
        const second = await createScheduler('report B');
        const missingRecipients =
            'The delivery has no recipients or destinations.';
        const disconnected = 'The Slack workspace is disconnected.';

        await model.setSchedulerEnabled(paused.schedulerUuid, false);
        await model.setSchedulerEnabled(
            paused.schedulerUuid,
            false,
            disconnected,
        );
        await model.setSchedulerEnabled(
            first.schedulerUuid,
            false,
            missingRecipients,
        );
        await model.setSchedulerEnabled(
            first.schedulerUuid,
            false,
            disconnected,
        );
        await model.setSchedulerEnabled(
            second.schedulerUuid,
            false,
            disconnected,
        );

        const enabledPage = await getPage(1, { enabled: true });
        expect(enabledPage.pagination).toMatchObject({ totalResults: 1 });
        expect(enabledPage.data[0].schedulerUuid).toBe(active.schedulerUuid);

        const disabledPage = await getPage(1, { enabled: false });
        expect(disabledPage.pagination).toMatchObject({
            totalResults: 3,
            totalPageCount: 3,
        });
        expect(disabledPage.data[0].schedulerUuid).toBe(paused.schedulerUuid);
        expect(
            (await getPage(3, { enabled: false })).data[0].schedulerUuid,
        ).toBe(second.schedulerUuid);

        const firstPage = await getPage(1);
        expect(firstPage.pagination).toMatchObject({
            totalResults: 2,
            totalPageCount: 2,
        });
        expect(firstPage.data).toMatchObject([
            {
                schedulerUuid: first.schedulerUuid,
                enabled: false,
                automaticallyDisabledReason: missingRecipients,
            },
        ]);
        expect((await getPage(2)).data).toMatchObject([
            {
                schedulerUuid: second.schedulerUuid,
                automaticallyDisabledReason: disconnected,
            },
        ]);
    });

    it('clears the reason on manual re-enable', async () => {
        const { schedulerUuid } = await createScheduler('restored');
        await model.setSchedulerEnabled(
            schedulerUuid,
            false,
            'The Slack workspace is disconnected.',
        );
        await model.setSchedulerEnabled(schedulerUuid, true);

        const row = await transaction(SchedulerTableName)
            .where('scheduler_uuid', schedulerUuid)
            .first('enabled', 'automatically_disabled_reason');
        expect(row).toEqual({
            enabled: true,
            automatically_disabled_reason: null,
        });
        expect((await getPage(1)).data).toEqual([]);
    });

    it('records an exhausted interruption once and keeps a pending recipient batch running', async () => {
        const scheduler = await createScheduler('interrupted batch');
        const reason = 'test worker shutdown';
        const task = SCHEDULER_TASKS.SEND_EMAIL_BATCH_NOTIFICATION;
        const {
            rows: [job],
        } = await transaction.raw<{ rows: { id: string }[] }>(
            'SELECT id::text FROM graphile_worker.add_job(?, ?::json, max_attempts => 2)',
            [task, JSON.stringify({ schedulerUuid: scheduler.schedulerUuid })],
        );
        const runId = `test-parent-${job.id}`;
        const earlier = new Date(Date.now() - 60000);
        const base = {
            scheduler_uuid: scheduler.schedulerUuid,
            scheduled_time: earlier,
            created_at: earlier,
            job_group: runId,
            target_type: null,
            target: null,
        };
        const getRun = async () =>
            (await model.getRunsForSchedulers({ schedulers: [scheduler] }))
                .data[0];
        await transaction(SchedulerLogTableName).insert({
            ...base,
            job_id: runId,
            task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
            status: SchedulerJobStatus.COMPLETED,
            details: { expectedChildJobs: 1 },
        });
        expect((await getRun()).runStatus).toBe(SchedulerRunStatus.RUNNING);
        const recipientEvents = [
            {
                ...base,
                job_id: job.id,
                task,
                status: SchedulerJobStatus.STARTED,
                details: null,
            },
            {
                ...base,
                job_id: job.id,
                task: SCHEDULER_TASKS.SEND_EMAIL_NOTIFICATION,
                status: SchedulerJobStatus.COMPLETED,
                created_at: new Date(earlier.getTime() + 1000),
                details: null,
            },
        ];
        await transaction(SchedulerLogTableName).insert(recipientEvents);
        const updateJob = () =>
            transaction('graphile_worker.jobs').where('id', job.id);
        const check = () => model.recordInterruptedDeliveries([reason], 10);
        await updateJob().update({ attempts: 1, last_error: reason });
        await check();
        expect((await getRun()).runStatus).toBe(SchedulerRunStatus.RUNNING);
        await updateJob().update({
            attempts: 2,
            locked_by: 'live-worker',
            locked_at: new Date(),
        });
        await check();
        expect((await getRun()).runStatus).toBe(SchedulerRunStatus.RUNNING);
        await updateJob().update({
            locked_by: null,
            locked_at: null,
            last_error: 'another error',
        });
        await check();
        expect((await getRun()).runStatus).toBe(SchedulerRunStatus.RUNNING);
        await updateJob().update({ last_error: reason });
        await check();
        await check();
        expect((await getRun()).runStatus).toBe(
            SchedulerRunStatus.PARTIAL_FAILURE,
        );
        const { logs } = await model.getRunLogs(runId);
        expect(
            logs.filter((log) => log.status === SchedulerJobStatus.ERROR),
        ).toEqual([
            expect.objectContaining({
                jobGroup: runId,
                jobId: job.id,
                task,
                details: {
                    error: expect.stringContaining(
                        'before it could confirm delivery',
                    ),
                },
            }),
        ]);
    });

    describe('empty scheduled deliveries', () => {
        const getNotices = (schedulerUuid: string) =>
            transaction('graphile_worker.jobs')
                .where(
                    'task_identifier',
                    SCHEDULER_TASKS.NOTIFY_SCHEDULER_PAUSE_IN_APP,
                )
                .whereRaw("payload->>'schedulerUuid' = ?", [schedulerUuid])
                .pluck<SchedulerPauseNotice[]>('payload');

        it('persists one actionable bell item and one pause per transition', async () => {
            const scheduler = await createScheduler('no destinations');
            const { schedulerUuid } = scheduler;
            const due = new Date();
            await model.pauseDeliveryWithoutTargets(schedulerUuid, due);
            await model.pauseDeliveryWithoutTargets(schedulerUuid, due);
            const notices = await getNotices(schedulerUuid);
            expect(notices).toHaveLength(1);
            const reason = 'The delivery has no recipients or destinations.';
            expect((await getPage(1)).data).toMatchObject([
                {
                    schedulerUuid,
                    enabled: false,
                    automaticallyDisabledReason: reason,
                },
            ]);

            const notificationsModel = new NotificationsModel({
                database: transaction,
            });
            const deps = {
                notificationsModel,
                organizationMemberProfileModel:
                    new OrganizationMemberProfileModel({
                        database: transaction,
                    }),
                emailModel: new EmailModel({ database: transaction }),
                serviceAccountModel: undefined,
                emailClient: {
                    canSendEmail: vi.fn(),
                    sendGenericNotificationEmail: vi.fn(),
                },
                slackClient: {
                    isEnabled: false,
                    getNotificationChannel: vi.fn(),
                    postMessage: vi.fn(),
                },
            };
            const path = `/projects/${SEED_PROJECT.project_uuid}/dashboards/${dashboardUuid}/view?scheduler_uuid=${schedulerUuid}`;
            const notice = {
                ...notices[0],
                organizationUuid: SEED_ORG_1.organization_uuid,
                ownerUuid: scheduler.createdBy,
                schedulerName: scheduler.name,
                deliveryUrl: path,
            };
            await notifySchedulerFailure(deps, notice, 'inApp');
            await notifySchedulerFailure(deps, notice, 'inApp');
            const inbox = await notificationsModel.getInAppNotifications({
                userUuid: scheduler.createdBy,
                organizationUuid: notice.organizationUuid,
            });
            expect(
                inbox.filter(
                    (item) =>
                        item.notificationId === notice.event.notificationId,
                ),
            ).toMatchObject([
                { message: expect.stringContaining(reason), url: path },
            ]);
            expect(
                deps.emailClient.sendGenericNotificationEmail,
            ).not.toHaveBeenCalled();
            expect(deps.slackClient.postMessage).not.toHaveBeenCalled();

            await model.setSchedulerEnabled(schedulerUuid, true);
            await model.pauseDeliveryWithoutTargets(schedulerUuid, due);
            expect((await model.getScheduler(schedulerUuid)).enabled).toBe(
                true,
            );
            await model.pauseDeliveryWithoutTargets(schedulerUuid, new Date());
            expect(await getNotices(schedulerUuid)).toHaveLength(2);
        });

        it('pauses on removal of the final destination and preserves partial removals and manual pauses', async () => {
            const scheduler = await createScheduler('edited destinations');
            const { schedulerUuid } = scheduler;
            await model.updateScheduler({
                ...scheduler,
                targets: [
                    { channel: 'channel' },
                    { recipient: 'test@example.org' },
                ],
            });
            await model.updateScheduler({
                ...scheduler,
                targets: [{ recipient: 'test@example.org' }],
            });
            await model.pauseDeliveryWithoutTargets(schedulerUuid, new Date());
            expect((await model.getScheduler(schedulerUuid)).enabled).toBe(
                true,
            );
            expect(await getNotices(schedulerUuid)).toHaveLength(0);

            expect(
                (await model.updateScheduler({ ...scheduler, targets: [] }))
                    .enabled,
            ).toBe(false);
            expect(await getNotices(schedulerUuid)).toHaveLength(1);
            await model.setSchedulerEnabled(schedulerUuid, false);
            await model.pauseDeliveryWithoutTargets(schedulerUuid, new Date());
            expect((await getPage(1)).data).toEqual([]);
            expect(await getNotices(schedulerUuid)).toHaveLength(1);
        });

        it('leaves Google Sheets enabled with empty destination tables', async () => {
            const { schedulerUuid } = await createScheduler(
                'sheet',
                SchedulerFormat.GSHEETS,
            );
            await model.pauseDeliveryWithoutTargets(schedulerUuid, new Date());
            expect((await model.getScheduler(schedulerUuid)).enabled).toBe(
                true,
            );
            expect(await getNotices(schedulerUuid)).toHaveLength(0);
        });
    });

    describe('permanent Google Sheets errors', () => {
        const reason =
            'Configuration required by this Google Sheets sync is missing.';
        const getNotices = async (schedulerUuid: string) => {
            const { rows } = await transaction.raw<{
                rows: Array<{
                    payload: SheetsFailureNotice &
                        Partial<Pick<SheetsFailureNoticePayload, 'channel'>>;
                    task_identifier: string;
                }>;
            }>(
                'SELECT payload, task_identifier FROM graphile_worker.jobs WHERE key LIKE ? ORDER BY key',
                [`sheets-notice:${schedulerUuid}:%`],
            );
            return rows.map(({ payload, task_identifier: task }) => ({
                ...payload,
                channel:
                    task === SCHEDULER_TASKS.NOTIFY_SHEETS_PAUSE_IN_APP
                        ? 'inApp'
                        : payload.channel,
            }));
        };
        const pauseContext = (schedulerUuid: string, scheduledTime: Date) => ({
            schedulerUuid,
            scheduledTime,
            reason,
            ownerUuid: SEED_ORG_1_ADMIN.user_uuid,
            projectUuid: SEED_PROJECT.project_uuid,
            organizationUuid: SEED_ORG_1.organization_uuid,
        });

        it.each([2, 5])(
            'pauses only after %i adjacent scheduled runs with the same exhausted error',
            async (threshold) => {
                const { schedulerUuid } = await createScheduler(
                    `pause after ${threshold} runs`,
                    SchedulerFormat.GSHEETS,
                );
                const day = (n: number) => new Date(Date.UTC(2025, 10, n, 9));
                const error =
                    'Bigquery warehouse error: notFound - Not found: Table demo:analytics.orders was not found in location EU';
                await transaction(SchedulerTableName)
                    .where('scheduler_uuid', schedulerUuid)
                    .update('updated_at', day(1));
                const record = (
                    n: number,
                    message: string | null = error,
                    terminalScheduledRun = true,
                ) =>
                    model.logSchedulerJob({
                        schedulerUuid,
                        jobId: `job-${n}`,
                        jobGroup: `group-${n}`,
                        task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
                        scheduledTime: day(n),
                        status:
                            message === null
                                ? SchedulerJobStatus.COMPLETED
                                : SchedulerJobStatus.ERROR,
                        details: {
                            error: message,
                            ...(terminalScheduledRun && {
                                terminalScheduledRun,
                            }),
                        },
                    });
                const attempt = (n: number) =>
                    model.pauseScheduledSheetsForError({
                        ...pauseContext(schedulerUuid, day(n)),
                        consecutiveFailures: { error, threshold },
                    });

                await Promise.all([1, 2, 3, 4, 4].map((n) => record(n)));
                await record(5, error, false); // A manual send, nonterminal attempt or legacy log.
                expect(await attempt(5)).toBe(SheetsFailureAction.WARN_ONLY);
                await record(5, 'different table');
                await record(6);
                expect(await attempt(6)).toBe(SheetsFailureAction.WARN_ONLY);
                await record(7, null);
                await record(7);
                expect(await attempt(7)).toBe(SheetsFailureAction.IGNORE); // A replay cannot turn a successful occurrence into a failure.
                // No outcome for day 8.
                const lastDay = 8 + threshold;
                await Promise.all(
                    Array.from({ length: threshold - 1 }, (_, i) =>
                        record(9 + i),
                    ),
                );
                expect(await attempt(lastDay - 1)).toBe(
                    SheetsFailureAction.WARN_ONLY,
                );
                await record(lastDay);
                expect(await attempt(lastDay - 1)).toBe(
                    SheetsFailureAction.IGNORE,
                ); // Late completion of a previous run.
                expect(await attempt(lastDay)).toBe(
                    SheetsFailureAction.PAUSE_SYNC,
                );
                expect(await attempt(lastDay)).toBe(SheetsFailureAction.IGNORE);
                expect(
                    (await getNotices(schedulerUuid))
                        .map((n) => n.channel)
                        .sort(),
                ).toEqual(['email', 'inApp', 'slack']);
                await model.setSchedulerEnabled(schedulerUuid, true);
                expect(await attempt(lastDay)).toBe(SheetsFailureAction.IGNORE);
            },
        );

        it('queues each channel only on the enabled-to-paused transition, including after notice jobs have completed', async () => {
            const { schedulerUuid } = await createScheduler(
                'permanent error',
                SchedulerFormat.GSHEETS,
            );
            const due = new Date('2025-04-01T09:00:00Z');
            await transaction(SchedulerTableName)
                .where('scheduler_uuid', schedulerUuid)
                .update({
                    created_by: SEED_ORG_1_ADMIN.user_uuid,
                    updated_at: new Date('2025-03-31T08:00:00Z'),
                });
            const context = pauseContext(schedulerUuid, due);
            const otherUuid = '00000000-0000-4000-8000-000000000001';
            for (const field of [
                'organizationUuid',
                'projectUuid',
                'ownerUuid',
            ] as const) {
                // eslint-disable-next-line no-await-in-loop
                await model.pauseScheduledSheetsForError({
                    ...context,
                    [field]: otherUuid,
                });
            }
            expect(await getNotices(schedulerUuid)).toEqual([]);
            await model.pauseScheduledSheetsForError(context);
            const event = {
                type: 'paused',
                scheduledTime: due.toISOString(),
                reason,
            };
            expect(await getNotices(schedulerUuid)).toEqual([
                { schedulerUuid, event, channel: 'email' },
                { schedulerUuid, event, channel: 'inApp' },
                { schedulerUuid, event, channel: 'slack' },
            ]);
            expect((await getPage(1)).data).toMatchObject([
                {
                    schedulerUuid,
                    enabled: false,
                    automaticallyDisabledReason: reason,
                },
            ]);
            await transaction('graphile_worker.jobs')
                .where('key', 'like', `sheets-notice:${schedulerUuid}:%`)
                .delete();
            await model.pauseScheduledSheetsForError(context);
            expect(await getNotices(schedulerUuid)).toEqual([]);
            await model.setSchedulerEnabled(schedulerUuid, true);
            await model.pauseScheduledSheetsForError(context);
            expect((await model.getScheduler(schedulerUuid)).enabled).toBe(
                true,
            );
            expect(await getNotices(schedulerUuid)).toEqual([]);
        });

        it('queues an authorized legacy automatic pause once and stays silent on manual disable', async () => {
            const { schedulerUuid } = await createScheduler(
                'legacy error',
                SchedulerFormat.GSHEETS,
            );
            await model.setSchedulerEnabled(schedulerUuid, false);
            expect(await getNotices(schedulerUuid)).toEqual([]);
            await model.setSchedulerEnabled(schedulerUuid, true);
            await model.setSchedulerEnabled(schedulerUuid, false, reason);
            await model.setSchedulerEnabled(schedulerUuid, false, reason);
            expect(
                (await getNotices(schedulerUuid)).map(({ channel }) => channel),
            ).toEqual(['email', 'inApp', 'slack']);
        });
        it('removes only future unlocked scheduled jobs and their pending log entries on pause', async () => {
            const { schedulerUuid } = await createScheduler(
                'cleanup',
                SchedulerFormat.GSHEETS,
            );
            const prefix = `scheduler:${schedulerUuid}:`;
            const addJob = async (
                key: string,
                date: Date,
                scheduled = true,
            ) => {
                const {
                    rows: [job],
                } = await transaction.raw<{ rows: Array<{ id: string }> }>(
                    'SELECT id::text FROM graphile_worker.add_job(?, ?::json, run_at => ?, job_key => ?)',
                    [
                        SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                        JSON.stringify(
                            scheduled
                                ? { cronScheduledAt: date.toISOString() }
                                : {},
                        ),
                        date,
                        key,
                    ],
                );
                await transaction(SchedulerLogTableName).insert({
                    task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                    scheduler_uuid: schedulerUuid,
                    job_id: job.id,
                    job_group: job.id,
                    scheduled_time: date,
                    status: SchedulerJobStatus.SCHEDULED,
                    target: null,
                    target_type: null,
                    details: null,
                });
                return job.id;
            };
            const future = new Date(Date.now() + 3_600_000);
            const removed = await addJob(`${prefix}future`, future);
            const locked = await addJob(`${prefix}locked`, future);
            await transaction('graphile_worker.jobs')
                .where('id', locked)
                .update({ locked_at: new Date(), locked_by: 'active-worker' });
            const manual = await addJob(`${prefix}manual`, future, false);
            const due = await addJob(
                `${prefix}due`,
                new Date('2025-04-01T09:00:00Z'),
            );
            await transaction(SchedulerLogTableName).insert({
                task: SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                scheduler_uuid: schedulerUuid,
                job_id: removed,
                job_group: removed,
                scheduled_time: future,
                status: SchedulerJobStatus.STARTED,
                target: null,
                target_type: null,
                details: null,
            });
            await model.pauseScheduledSheetsForError(
                pauseContext(schedulerUuid, new Date(Date.now() + 1000)),
            );
            const retained = [locked, manual, due];
            const remaining = await transaction('graphile_worker.jobs')
                .whereIn('id', [removed, ...retained])
                .pluck('id');
            expect(remaining.map(String).sort()).toEqual(retained.sort());
            const scheduledLogs = await transaction(SchedulerLogTableName)
                .where('scheduler_uuid', schedulerUuid)
                .where('status', SchedulerJobStatus.SCHEDULED)
                .pluck('job_id');
            expect(scheduledLogs.sort()).toEqual(retained);
            expect(
                await transaction(SchedulerLogTableName)
                    .where({
                        job_id: removed,
                        status: SchedulerJobStatus.STARTED,
                    })
                    .first(),
            ).toBeDefined();
        });
    });
});
