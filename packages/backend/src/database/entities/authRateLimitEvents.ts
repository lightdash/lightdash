import { Knex } from 'knex';

export type DbAuthRateLimitEvent = {
    auth_rate_limit_event_uuid: string;
    key: string;
    created_at: Date;
};

type DbAuthRateLimitEventInsert = Pick<DbAuthRateLimitEvent, 'key'>;

export type AuthRateLimitEventsTable = Knex.CompositeTableType<
    DbAuthRateLimitEvent,
    DbAuthRateLimitEventInsert,
    never
>;

export const AuthRateLimitEventsTableName = 'auth_rate_limit_events';
