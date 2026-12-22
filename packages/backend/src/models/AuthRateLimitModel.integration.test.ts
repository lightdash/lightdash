import { randomUUID } from 'crypto';
import { Knex } from 'knex';
import { AuthRateLimitEventsTableName } from '../database/entities/authRateLimitEvents';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../testing/migratedDatabase';
import { AuthRateLimitModel } from './AuthRateLimitModel';

const hourly = { maxEvents: 3, windowSeconds: 3600 };
const perMinute = { maxEvents: 1, windowSeconds: 60 };

describe('Sign-in rate limit (PostgreSQL)', () => {
    let migrated: MigratedDatabase;
    let database: Knex;
    let rateLimits: AuthRateLimitModel;

    const uniqueKey = () => `login_code:${randomUUID()}@example.com`;

    const age = (key: string, seconds: number) =>
        database.raw(
            `UPDATE ?? SET created_at = NOW() - (? * INTERVAL '1 second') WHERE key = ?`,
            [AuthRateLimitEventsTableName, seconds, key],
        );

    const countRows = async (key: string) =>
        Number(
            (
                await database(AuthRateLimitEventsTableName)
                    .where('key', key)
                    .count<{ count: string }[]>('* as count')
            )[0].count,
        );

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        database = migrated.database;
        rateLimits = new AuthRateLimitModel({ database });
    });

    afterAll(async () => {
        await migrated?.destroy();
    });

    test('allows events up to the limit and refuses the next one', async () => {
        const key = uniqueKey();

        expect(await rateLimits.recordWithinLimits(key, [hourly])).toEqual(
            expect.any(String),
        );
        await rateLimits.recordWithinLimits(key, [hourly]);
        await rateLimits.recordWithinLimits(key, [hourly]);
        expect(
            await rateLimits.recordWithinLimits(key, [hourly]),
        ).toBeUndefined();
        expect(await countRows(key)).toBe(3);
    });

    test('counts each key on its own', async () => {
        await rateLimits.recordWithinLimits(uniqueKey(), [perMinute]);

        expect(
            await rateLimits.recordWithinLimits(uniqueKey(), [perMinute]),
        ).toBeDefined();
    });

    test('refuses when any one of several limits is reached', async () => {
        const key = uniqueKey();
        await rateLimits.recordWithinLimits(key, [perMinute, hourly]);

        // Second event inside the minute: the hourly limit still has room
        expect(
            await rateLimits.recordWithinLimits(key, [perMinute, hourly]),
        ).toBeUndefined();

        await age(key, perMinute.windowSeconds + 1);
        expect(
            await rateLimits.recordWithinLimits(key, [perMinute, hourly]),
        ).toBeDefined();
    });

    test('allows events again once earlier ones are outside the window', async () => {
        const key = uniqueKey();
        await rateLimits.recordWithinLimits(key, [perMinute]);
        await age(key, perMinute.windowSeconds + 1);

        expect(
            await rateLimits.recordWithinLimits(key, [perMinute]),
        ).toBeDefined();
    });

    test('parallel requests cannot exceed the limit', async () => {
        const key = uniqueKey();

        const results = await Promise.all(
            Array.from({ length: 10 }, () =>
                rateLimits.recordWithinLimits(key, [hourly]),
            ),
        );

        expect(results.filter(Boolean)).toHaveLength(hourly.maxEvents);
        expect(await countRows(key)).toBe(hourly.maxEvents);
    });

    test('parallel requests inside the resend interval record one event', async () => {
        const key = uniqueKey();

        const results = await Promise.all(
            Array.from({ length: 10 }, () =>
                rateLimits.recordWithinLimits(key, [perMinute, hourly]),
            ),
        );

        expect(results.filter(Boolean)).toHaveLength(1);
        expect(await countRows(key)).toBe(1);
    });

    test('a released event no longer counts', async () => {
        const key = uniqueKey();
        const eventUuid = await rateLimits.recordWithinLimits(key, [perMinute]);

        await rateLimits.release(eventUuid!);

        expect(await countRows(key)).toBe(0);
        expect(
            await rateLimits.recordWithinLimits(key, [perMinute]),
        ).toBeDefined();
    });

    test('deletes rows past the retention period in bounded batches', async () => {
        const oldKey = uniqueKey();
        await database(AuthRateLimitEventsTableName).insert([
            { key: oldKey },
            { key: oldKey },
            { key: oldKey },
        ]);
        await age(oldKey, AuthRateLimitModel.retentionSeconds + 1);

        expect(await rateLimits.deleteExpired(2)).toBe(2);
        expect(await countRows(oldKey)).toBe(1);
    });

    test('the cleanup job deletes every expired row and keeps live ones', async () => {
        const oldKey = uniqueKey();
        const liveKey = uniqueKey();
        await database(AuthRateLimitEventsTableName).insert(
            Array.from({ length: 5 }, () => ({ key: oldKey })),
        );
        await age(oldKey, AuthRateLimitModel.retentionSeconds + 1);
        await rateLimits.recordWithinLimits(liveKey, [hourly]);

        // Batches of 2: needs three passes to clear five rows
        expect(
            await rateLimits.deleteAllExpired({ batchSize: 2 }),
        ).toBeGreaterThanOrEqual(5);

        expect(await countRows(oldKey)).toBe(0);
        expect(await countRows(liveKey)).toBe(1);
    });

    test('the cleanup job stops at its batch cap', async () => {
        const oldKey = uniqueKey();
        await database(AuthRateLimitEventsTableName).insert(
            Array.from({ length: 5 }, () => ({ key: oldKey })),
        );
        await age(oldKey, AuthRateLimitModel.retentionSeconds + 1);

        await rateLimits.deleteAllExpired({ batchSize: 2, maxBatches: 1 });

        expect(await countRows(oldKey)).toBe(3);
        await rateLimits.deleteAllExpired();
    });

    test('cleanup skips rows another transaction has locked', async () => {
        const lockedKey = uniqueKey();
        await database(AuthRateLimitEventsTableName).insert({ key: lockedKey });
        await age(lockedKey, AuthRateLimitModel.retentionSeconds + 1);

        await database.transaction(async (trx) => {
            await trx(AuthRateLimitEventsTableName)
                .where('key', lockedKey)
                .forUpdate()
                .select('*');
            // Returns at once instead of waiting for the lock
            await rateLimits.deleteExpired();
            expect(await countRows(lockedKey)).toBe(1);
        });
    });
});
