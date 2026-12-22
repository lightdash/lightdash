import { type Knex } from 'knex';

const AuthRateLimitEventsTableName = 'auth_rate_limit_events';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(AuthRateLimitEventsTableName, (table) => {
        table
            .uuid('auth_rate_limit_event_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        // What is being counted, e.g. `login_code:<email>`
        table.text('key').notNullable();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table.index(['key', 'created_at']);
        table.index(['created_at']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(AuthRateLimitEventsTableName);
}
