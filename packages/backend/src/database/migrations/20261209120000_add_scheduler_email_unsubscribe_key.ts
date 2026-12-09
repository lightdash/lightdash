import { type Knex } from 'knex';

const tableName = 'scheduler_email_target';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(tableName, (table) => {
        table.uuid('unsubscribe_key').nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(tableName, (table) => {
        table.dropColumn('unsubscribe_key');
    });
}
