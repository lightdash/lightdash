import {
    SchedulerFormat,
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_PROJECT,
    type SchedulerAndTargets,
} from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { type LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { type LightdashConfig } from '../config/parseConfig';
import { DashboardsTableName } from '../database/entities/dashboards';
import { SchedulerLogTableName } from '../database/entities/scheduler';
import { SchedulerModel } from '../models/SchedulerModel';
import { SchedulerClient } from './SchedulerClient';

describe('recurring delivery generation', () => {
    let db: Knex;
    let model: SchedulerModel;
    let client: SchedulerClient;
    let scheduler: SchedulerAndTargets;
    const trace = {
        organizationUuid: SEED_ORG_1.organization_uuid,
        projectUuid: SEED_PROJECT.project_uuid,
        userUuid: SEED_ORG_1_ADMIN.user_uuid,
    };

    beforeAll(async () => {
        const connectionUri = process.env.PGCONNECTIONURI;
        if (!connectionUri)
            throw new Error('Set PGCONNECTIONURI to a seeded test database');
        db = knex({ client: 'pg', connection: connectionUri });
        model = new SchedulerModel({ database: db });
        client = new SchedulerClient({
            lightdashConfig: { database: { connectionUri } } as LightdashConfig,
            analytics: { track: vi.fn() } as unknown as LightdashAnalytics,
            schedulerModel: model,
        });
        await (await client.graphileUtils).migrate();
    });

    beforeEach(async () => {
        const dashboard = await db(DashboardsTableName)
            .where({
                project_uuid: trace.projectUuid,
                slug: 'jaffle-dashboard',
            })
            .first('dashboard_uuid');
        if (!dashboard) throw new Error('Seeded Jaffle dashboard is missing');
        scheduler = await model.createScheduler({
            name: `Recurring fixture ${randomUUID()}`,
            createdBy: trace.userUuid,
            dashboardUuid: dashboard.dashboard_uuid,
            savedChartUuid: null,
            savedSqlUuid: null,
            appUuid: null,
            appName: null,
            cron: '0 2 * * *',
            timezone: 'Europe/Madrid',
            format: SchedulerFormat.PDF,
            options: {},
            targets: [],
            enabled: true,
            includeLinks: true,
        });
    });

    afterEach(async () => {
        if (scheduler) {
            await client.deleteScheduledJobs(scheduler.schedulerUuid, trace);
            await model.deleteScheduler(scheduler.schedulerUuid);
        }
    });
    afterAll(async () => {
        await (await client.graphileUtils).release();
        await db.destroy();
    });

    const generate = (start: Date, userUuid = trace.userUuid) =>
        client.generateDailyJobsForScheduler(
            scheduler,
            { ...trace, userUuid },
            'UTC',
            start,
        );
    const logs = () =>
        db(SchedulerLogTableName).where(
            'scheduler_uuid',
            scheduler.schedulerUuid,
        );

    it.each(['completed', 'exhausted'] as const)(
        'keeps one occurrence after its parent is %s and a second producer replays the day',
        async (outcome) => {
            const start = new Date('2024-01-10T00:00:00Z');
            await Promise.all([generate(start), generate(start, randomUUID())]);
            const [parent] = await client.getScheduledJobs(
                scheduler.schedulerUuid,
            );
            expect(parent.date.toISOString()).toBe('2024-01-10T01:00:00.000Z');
            expect((await logs()).map((row) => row.job_id)).toEqual([
                parent.id,
            ]);
            const worker = await client.graphileUtils;
            if (outcome === 'completed') await worker.completeJobs([parent.id]);
            else await worker.permanentlyFailJobs([parent.id], 'exhausted');

            await generate(start);
            const remaining = await db('graphile_worker.jobs')
                .whereLike('key', `scheduler:${scheduler.schedulerUuid}:%`)
                .select('id', 'attempts', 'max_attempts');
            if (outcome === 'completed') expect(remaining).toEqual([]);
            else
                expect(remaining).toEqual([
                    { id: parent.id, attempts: 1, max_attempts: 1 },
                ]);
            expect((await logs()).map((row) => row.job_id)).toEqual([
                parent.id,
            ]);
        },
    );

    it('keeps both distinct instants during the fall-back hour', async () => {
        const start = new Date('2025-10-26T00:00:00Z');
        await generate(start);
        await generate(start);
        const jobs = await client.getScheduledJobs(scheduler.schedulerUuid);
        expect(jobs.map((job) => job.date.toISOString()).sort()).toEqual([
            '2025-10-26T00:00:00.000Z',
            '2025-10-26T01:00:00.000Z',
        ]);
    });

    it('rolls back the queued job when the occurrence cannot be recorded', async () => {
        const missingScheduler = { ...scheduler, schedulerUuid: randomUUID() };
        await expect(
            client.generateDailyJobsForScheduler(
                missingScheduler,
                trace,
                'UTC',
                new Date('2024-01-10T00:00:00Z'),
            ),
        ).rejects.toMatchObject({ code: '23503' });
        expect(
            await client.getScheduledJobs(missingScheduler.schedulerUuid),
        ).toEqual([]);
    });

    it('releases cancelled future occurrences, preserves past claims across edits, and admits Send now', async () => {
        const past = new Date('2024-01-10T00:00:00Z');
        const future = new Date();
        future.setUTCDate(future.getUTCDate() + 2);
        future.setUTCHours(0, 0, 0, 0);
        await generate(past);
        await generate(future);
        const first = await client.getScheduledJobs(scheduler.schedulerUuid);
        expect(first).toHaveLength(2);
        await client.deleteScheduledJobs(scheduler.schedulerUuid, trace);
        expect(await logs()).toHaveLength(1);
        await generate(past);
        const editor = randomUUID();
        await generate(future, editor);
        const [replacement] = await client.getScheduledJobs(
            scheduler.schedulerUuid,
        );
        expect(first.map((job) => job.id)).not.toContain(replacement.id);
        const replacementJob = await db('graphile_worker.jobs')
            .where('id', replacement.id)
            .first('payload');
        expect(replacementJob.payload.userUuid).toBe(editor);
        expect(await logs()).toHaveLength(2);

        await client.addScheduledDeliveryJob(
            replacement.date,
            {
                schedulerUuid: scheduler.schedulerUuid,
                executionUserUuid: trace.userUuid,
                ...trace,
            },
            scheduler.schedulerUuid,
        );
        expect(
            await client.getScheduledJobs(scheduler.schedulerUuid),
        ).toHaveLength(2);
    });
});
