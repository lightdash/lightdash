import { type Knex } from 'knex';

const PendingSignupsTableName = 'pending_signups';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(PendingSignupsTableName, (table) => {
        table
            .uuid('pending_signup_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        // No foreign key: the user does not exist until the email is verified.
        table.text('email').notNullable().index();
        table.text('passcode_hash').notNullable();
        table.integer('number_of_attempts').notNullable().defaultTo(0);
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(PendingSignupsTableName);
}
