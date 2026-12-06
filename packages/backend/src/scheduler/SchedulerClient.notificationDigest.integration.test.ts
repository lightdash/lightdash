import {
    NotificationChannelId,
    SCHEDULER_TASKS,
    type NotificationDigestKey,
} from '@lightdash/common';
import { makeWorkerUtils, type WorkerUtils } from 'graphile-worker';
import { randomUUID } from 'node:crypto';
import { type LightdashConfig } from '../config/parseConfig';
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
        client = new SchedulerClient({
            lightdashConfig: {
                database: { connectionUri: connectionString },
            } as LightdashConfig,
        } as ConstructorParameters<typeof SchedulerClient>[0]);
        await (await client.graphileUtils).release();
        client.graphileUtils = Promise.resolve(utils);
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
        await client.scheduleNotificationDigest(recipient, firstRunAt);
        await client.scheduleNotificationDigest(recipient, minutesFromNow(7));
        await client.scheduleNotificationDigest(
            { ...recipient, userUuid: randomUUID() },
            minutesFromNow(8),
        );

        const jobs = await digestJobs();
        expect(jobs).toHaveLength(2);
        expect(jobs[0].payload).toMatchObject(recipient);
        expect(jobs[0].run_at.getTime()).toBe(firstRunAt.getTime());
    });

    it('queues a new job when the earlier one is already sending', async () => {
        await client.scheduleNotificationDigest(recipient, minutesFromNow(0));
        await utils.withPgClient((pg) =>
            pg.query(
                `UPDATE "${schema}".jobs SET locked_at = now(), locked_by = 'worker'`,
            ),
        );
        const nextRunAt = minutesFromNow(5);
        await client.scheduleNotificationDigest(recipient, nextRunAt);

        const jobs = await digestJobs();
        expect(jobs).toHaveLength(2);
        expect(jobs[1].run_at.getTime()).toBe(nextRunAt.getTime());
    });
});
