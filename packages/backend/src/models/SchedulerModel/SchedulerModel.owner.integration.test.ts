import {
    SCHEDULER_TASKS,
    SchedulerFormat,
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_ORG_1_EDITOR,
    SEED_PROJECT,
} from '@lightdash/common';
import { runMigrations as runGraphileMigrations } from 'graphile-worker';
import knex, { type Knex } from 'knex';
import { Pool } from 'pg';
import { DashboardsTableName } from '../../database/entities/dashboards';
import { SchedulerTableName } from '../../database/entities/scheduler';
import { SchedulerModel } from './index';

describe('SchedulerModel owner change', () => {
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

    const createScheduler = (name: string, createdBy: string) =>
        model.createScheduler({
            name: `Owner change fixture ${name}`,
            dashboardUuid,
            savedChartUuid: null,
            savedSqlUuid: null,
            appUuid: null,
            appName: null,
            createdBy,
            format: SchedulerFormat.IMAGE,
            cron: '0 9 * * *',
            options: {},
            enabled: true,
            includeLinks: true,
            targets: [],
        });

    const queueJob = async (
        schedulerUuid: string,
        name: string,
        payload: Record<string, string>,
    ) => {
        const runAt = new Date(Date.now() + 3_600_000);
        const {
            rows: [job],
        } = await transaction.raw<{ rows: Array<{ id: string }> }>(
            'SELECT id::text FROM graphile_worker.add_job(?, ?::json, run_at => ?, job_key => ?)',
            [
                SCHEDULER_TASKS.HANDLE_SCHEDULED_DELIVERY,
                JSON.stringify({ schedulerUuid, ...payload }),
                runAt,
                `scheduler:${schedulerUuid}:${name}`,
            ],
        );
        return job.id;
    };

    const queueRuns = async (schedulerUuid: string) => ({
        daily: await queueJob(schedulerUuid, 'daily', {}),
        cron: await queueJob(schedulerUuid, 'cron', {
            cronScheduledAt: new Date().toISOString(),
        }),
        sendNow: await queueJob(schedulerUuid, 'send-now', {
            executionUserUuid: SEED_ORG_1_ADMIN.user_uuid,
        }),
    });

    const getRow = (schedulerUuid: string) =>
        transaction(SchedulerTableName)
            .where('scheduler_uuid', schedulerUuid)
            .first('created_by', 'enabled', 'automatically_disabled_reason');

    const jobExists = async (jobId: string) =>
        (await transaction('graphile_worker.jobs')
            .where('id', jobId)
            .first()) !== undefined;

    it.each([
        [
            'updateOwner',
            (schedulerUuid: string) =>
                model.updateOwner([schedulerUuid], SEED_ORG_1_EDITOR.user_uuid),
        ],
        [
            'updateOwnerByUser',
            () =>
                model.updateOwnerByUser(
                    SEED_ORG_1.organization_uuid,
                    SEED_ORG_1_ADMIN.user_uuid,
                    SEED_ORG_1_EDITOR.user_uuid,
                    [SEED_PROJECT.project_uuid],
                ),
        ],
    ])(
        '%s pauses a delivery for its new owner and removes its queued recurring runs',
        async (_label, changeOwner) => {
            const { schedulerUuid } = await createScheduler(
                'active',
                SEED_ORG_1_ADMIN.user_uuid,
            );
            const runs = await queueRuns(schedulerUuid);

            await changeOwner(schedulerUuid);

            expect(await getRow(schedulerUuid)).toEqual({
                created_by: SEED_ORG_1_EDITOR.user_uuid,
                enabled: false,
                automatically_disabled_reason:
                    SchedulerModel.OWNER_CHANGED_PAUSE_REASON,
            });
            expect(await jobExists(runs.daily)).toBe(false);
            expect(await jobExists(runs.cron)).toBe(false);
            expect(await jobExists(runs.sendNow)).toBe(true);
        },
    );

    it('removes the queued recurring runs of each delivery in one change', async () => {
        const first = await createScheduler(
            'first',
            SEED_ORG_1_ADMIN.user_uuid,
        );
        const second = await createScheduler(
            'second',
            SEED_ORG_1_ADMIN.user_uuid,
        );
        const firstRuns = await queueRuns(first.schedulerUuid);
        const secondRuns = await queueRuns(second.schedulerUuid);

        await model.updateOwner(
            [first.schedulerUuid, second.schedulerUuid],
            SEED_ORG_1_EDITOR.user_uuid,
        );

        expect(await jobExists(firstRuns.daily)).toBe(false);
        expect(await jobExists(secondRuns.daily)).toBe(false);
    });

    it('keeps a delivery running when its owner does not change', async () => {
        const { schedulerUuid } = await createScheduler(
            'same owner',
            SEED_ORG_1_EDITOR.user_uuid,
        );
        const runs = await queueRuns(schedulerUuid);

        await model.updateOwner([schedulerUuid], SEED_ORG_1_EDITOR.user_uuid);

        expect(await getRow(schedulerUuid)).toEqual({
            created_by: SEED_ORG_1_EDITOR.user_uuid,
            enabled: true,
            automatically_disabled_reason: null,
        });
        expect(await jobExists(runs.daily)).toBe(true);
        expect(await jobExists(runs.cron)).toBe(true);
    });

    it('keeps the reason empty on a delivery that was already off', async () => {
        const { schedulerUuid } = await createScheduler(
            'already off',
            SEED_ORG_1_ADMIN.user_uuid,
        );
        await model.setSchedulerEnabled(schedulerUuid, false);

        await model.updateOwner([schedulerUuid], SEED_ORG_1_EDITOR.user_uuid);

        expect(await getRow(schedulerUuid)).toEqual({
            created_by: SEED_ORG_1_EDITOR.user_uuid,
            enabled: false,
            automatically_disabled_reason: null,
        });
    });
});
