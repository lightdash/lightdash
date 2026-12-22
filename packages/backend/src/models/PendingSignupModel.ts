import bcrypt from 'bcrypt';
import { Knex } from 'knex';
import {
    PendingSignupsTableName,
    type DbPendingSignup,
} from '../database/entities/pendingSignups';

export type PendingSignupRecord = {
    pendingSignupUuid: string;
    email: string;
    numberOfAttempts: number;
    createdAt: Date;
};

const convertRow = (row: DbPendingSignup): PendingSignupRecord => ({
    pendingSignupUuid: row.pending_signup_uuid,
    email: row.email,
    numberOfAttempts: row.number_of_attempts,
    createdAt: row.created_at,
});

/**
 * A sign-up whose email is not verified yet. It is not a user: it owns no
 * email address, so it cannot be invited, provisioned or signed in to.
 */
export class PendingSignupModel {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    /**
     * Creates a pending sign-up, unless the email already has `maxSignups`
     * created in the last `windowSeconds`. Returns undefined when it does.
     */
    async createWithinLimit(
        { email, passcode }: { email: string; passcode: string },
        {
            maxSignups,
            windowSeconds,
        }: { maxSignups: number; windowSeconds: number },
    ): Promise<PendingSignupRecord | undefined> {
        const normalizedEmail = email.toLowerCase();
        const passcodeHash = await bcrypt.hash(
            passcode,
            await bcrypt.genSalt(),
        );
        return this.database.transaction(async (trx) => {
            // Count-then-insert is not atomic: without this lock two parallel
            // requests both see room and both insert. Released on commit.
            await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [
                normalizedEmail,
            ]);
            // Table cleanup: rows older than the window can no longer be
            // verified or counted, whatever their email
            await trx(PendingSignupsTableName)
                .whereRaw("created_at < NOW() - (? * INTERVAL '1 second')", [
                    windowSeconds,
                ])
                .delete();
            // What is left for this email is what it created inside the window
            const [{ count }] = await trx(PendingSignupsTableName)
                .where('email', normalizedEmail)
                .count<{ count: string }[]>('* as count');
            if (Number(count) >= maxSignups) {
                return undefined;
            }
            const [row] = await trx(PendingSignupsTableName)
                .insert({ email: normalizedEmail, passcode_hash: passcodeHash })
                .returning('*');
            return convertRow(row);
        });
    }

    async find(
        pendingSignupUuid: string,
    ): Promise<PendingSignupRecord | undefined> {
        const row = await this.database(PendingSignupsTableName)
            .where('pending_signup_uuid', pendingSignupUuid)
            .first();
        return row ? convertRow(row) : undefined;
    }

    /**
     * Counts one attempt and checks the passcode. The attempt is counted in
     * the same statement that checks the limits, so parallel guesses cannot
     * exceed `maxAttempts`. Returns undefined when the sign-up is missing,
     * older than `expirySeconds`, or out of attempts.
     */
    async attemptPasscode(
        pendingSignupUuid: string,
        passcode: string,
        {
            maxAttempts,
            expirySeconds,
        }: { maxAttempts: number; expirySeconds: number },
    ): Promise<
        | { pendingSignup: PendingSignupRecord; isPasscodeValid: boolean }
        | undefined
    > {
        const [row] = await this.database(PendingSignupsTableName)
            .where('pending_signup_uuid', pendingSignupUuid)
            .andWhere('number_of_attempts', '<', maxAttempts)
            .whereRaw("created_at >= NOW() - (? * INTERVAL '1 second')", [
                expirySeconds,
            ])
            .increment('number_of_attempts', 1)
            .returning('*');
        if (row === undefined) {
            return undefined;
        }
        return {
            pendingSignup: convertRow(row),
            isPasscodeValid: await bcrypt.compare(passcode, row.passcode_hash),
        };
    }

    async delete(pendingSignupUuid: string): Promise<void> {
        await this.database(PendingSignupsTableName)
            .where('pending_signup_uuid', pendingSignupUuid)
            .delete();
    }

    async deleteAllByEmail(email: string): Promise<void> {
        await this.database(PendingSignupsTableName)
            .where('email', email.toLowerCase())
            .delete();
    }
}
