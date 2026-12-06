import {
    NotificationChannelId,
    SCHEDULER_TASKS,
    type NotificationDigestKey,
} from '@lightdash/common';
import { makeWorkerUtils, type WorkerUtils } from 'graphile-worker';
import { randomUUID } from 'node:crypto';
import Logger from '../logging/logger';
import { SchedulerClient } from './SchedulerClient';

const minutesFromNow = (minutes: number) =>
    new Date(Date.now() + minutes * 60_000);

describe('notification digest jobs with PostgreSQL', () => {
    let utils: WorkerUtils;
    let schema: string;
    let client: SchedulerClient;

    const recipient: NotificationDigestKey = {
        organizationUuid: randomUUID(),
        userUuid: randomUUID(),
        channel: NotificationChannelId.EMAIL,
    };

    const digestJobs = async () =>
        utils.withPgClient(async (pg) => {
            const { rows } = await pg.query<{
                id: string;
                run_at: Date;
                payload: NotificationDigestKey;
            }>(
                `SELECT id, run_at, payload FROM "${schema}".jobs WHERE task_identifier = $1 ORDER BY id`,
                [SCHEDULER_TASKS.SEND_NOTIFICATION_DIGEST],
            );
            return rows;
        });

    beforeEach(async () => {
        // Graphile debug logs include the database connection string.
        vi.spyOn(Logger, 'debug').mockImplementation(() => Logger);
        const connectionString = process.env.SCHEDULER_TEST_DATABASE_URL;
        if (!connectionString) {
            throw new Error(
                'Set SCHEDULER_TEST_DATABASE_URL to a test database. This suite creates an isolated Graphile schema.',
            );
        }
        schema = `notification_digest_${randomUUID().replaceAll('-', '')}`;
        utils = await makeWorkerUtils({ connectionString, schema });
        await utils.migrate();
        // Skips the constructor, which connects to the default Graphile schema
        client = Object.assign(
            Object.create(SchedulerClient.prototype) as SchedulerClient,
            { graphileUtils: Promise.resolve(utils) },
        );
    });

    afterEach(async () => {
        try {
            await utils?.withPgClient((pg) =>
                pg.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`),
            );
        } finally {
            await utils?.release();
            vi.restoreAllMocks();
        }
    });

    it('keeps the first run time when more messages arrive for the same recipient', async () => {
        const firstRunAt = minutesFromNow(5);
        await client.scheduleNotificationDigest(recipient, firstRunAt, 'join');
        await client.scheduleNotificationDigest(
            recipient,
            minutesFromNow(7),
            'join',
        );
        await client.scheduleNotificationDigest(
            { ...recipient, userUuid: randomUUID() },
            minutesFromNow(8),
            'join',
        );

        const jobs = await digestJobs();
        expect(jobs).toHaveLength(2);
        expect(jobs[0].payload).toMatchObject(recipient);
        expect(jobs[0].run_at.getTime()).toBe(firstRunAt.getTime());
    });

    it('moves the pending run time to an earlier one when set', async () => {
        await client.scheduleNotificationDigest(
            recipient,
            minutesFromNow(9),
            'join',
        );
        const windowCloses = minutesFromNow(2);
        await client.scheduleNotificationDigest(recipient, windowCloses, 'set');

        const jobs = await digestJobs();
        expect(jobs).toHaveLength(1);
        expect(jobs[0].run_at.getTime()).toBe(windowCloses.getTime());
    });

    it('queues a new job when the earlier one is already sending', async () => {
        await client.scheduleNotificationDigest(
            recipient,
            minutesFromNow(0),
            'join',
        );
        await utils.withPgClient((pg) =>
            pg.query(
                `UPDATE "${schema}".jobs SET locked_at = now(), locked_by = 'worker'`,
            ),
        );
        const nextRunAt = minutesFromNow(5);
        await client.scheduleNotificationDigest(recipient, nextRunAt, 'join');

        const jobs = await digestJobs();
        expect(jobs).toHaveLength(2);
        expect(jobs[1].run_at.getTime()).toBe(nextRunAt.getTime());
    });
});
