import { Knex } from 'knex';
import { AuthRateLimitEventsTableName } from '../database/entities/authRateLimitEvents';

export type AuthRateLimit = { maxEvents: number; windowSeconds: number };

/**
 * Counts sign-in events per key in the database, so a limit holds across
 * backend pods. A key names what is counted, e.g. `login_code:<email>`.
 */
export class AuthRateLimitModel {
    // No limit looks further back than this; older rows are deleted by the
    // hourly cleanup job, so addresses are not kept on an idle instance
    static readonly retentionSeconds = 60 * 60 * 24;

    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    /**
     * Records one event for `key`, unless any of `limits` is already used
     * up. Returns the event's uuid, or undefined when a limit is reached.
     * Checking and recording happen under one lock, so parallel requests
     * for the same key cannot go over a limit.
     */
    async recordWithinLimits(
        key: string,
        limits: AuthRateLimit[],
    ): Promise<string | undefined> {
        return this.database.transaction(async (trx) => {
            // Count-then-insert is not atomic: without this lock two parallel
            // requests both see room and both insert. Released on commit.
            await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [key]);
            const counts = await Promise.all(
                limits.map(async ({ windowSeconds }) => {
                    const [{ count }] = await trx(AuthRateLimitEventsTableName)
                        .where('key', key)
                        .whereRaw(
                            "created_at >= NOW() - (? * INTERVAL '1 second')",
                            [windowSeconds],
                        )
                        .count<{ count: string }[]>('* as count');
                    return Number(count);
                }),
            );
            if (
                limits.some(
                    ({ maxEvents }, index) => counts[index] >= maxEvents,
                )
            ) {
                return undefined;
            }
            const [row] = await trx(AuthRateLimitEventsTableName)
                .insert({ key })
                .returning('auth_rate_limit_event_uuid');
            return row.auth_rate_limit_event_uuid;
        });
    }

    /** Gives back an event, e.g. when what it paid for did not happen. */
    async release(eventUuid: string): Promise<void> {
        await this.database(AuthRateLimitEventsTableName)
            .where('auth_rate_limit_event_uuid', eventUuid)
            .delete();
    }

    /**
     * Deletes up to `batchSize` rows past the retention period. Rows locked
     * by another cleanup are skipped, so callers never wait on each other.
     */
    async deleteExpired(batchSize: number = 500): Promise<number> {
        const result = await this.database.raw<{ rowCount: number }>(
            `DELETE FROM ?? WHERE auth_rate_limit_event_uuid IN (
                SELECT auth_rate_limit_event_uuid FROM ??
                WHERE created_at < NOW() - (? * INTERVAL '1 second')
                LIMIT ?
                FOR UPDATE SKIP LOCKED
            )`,
            [
                AuthRateLimitEventsTableName,
                AuthRateLimitEventsTableName,
                AuthRateLimitModel.retentionSeconds,
                batchSize,
            ],
        );
        return result.rowCount;
    }

    /** Runs `deleteExpired` until nothing is left, up to `maxBatches`. */
    async deleteAllExpired({
        batchSize = 500,
        maxBatches = 100,
    }: { batchSize?: number; maxBatches?: number } = {}): Promise<number> {
        const deleteBatch = async (
            batch: number,
            total: number,
        ): Promise<number> => {
            const deleted = await this.deleteExpired(batchSize);
            if (deleted < batchSize || batch >= maxBatches) {
                return total + deleted;
            }
            return deleteBatch(batch + 1, total + deleted);
        };
        return deleteBatch(1, 0);
    }
}
