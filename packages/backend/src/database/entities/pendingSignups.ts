import { Knex } from 'knex';

export type DbPendingSignup = {
    pending_signup_uuid: string;
    email: string;
    passcode_hash: string;
    number_of_attempts: number;
    created_at: Date;
};

type DbPendingSignupInsert = Pick<DbPendingSignup, 'email' | 'passcode_hash'>;

type DbPendingSignupUpdate = Pick<DbPendingSignup, 'number_of_attempts'>;

export type PendingSignupsTable = Knex.CompositeTableType<
    DbPendingSignup,
    DbPendingSignupInsert,
    DbPendingSignupUpdate
>;

export const PendingSignupsTableName = 'pending_signups';
