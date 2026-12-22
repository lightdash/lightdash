import { Knex } from 'knex';

const UserTableName = 'users';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    // A constant default adds the column without rewriting the table
    await knex.schema.alterTable(UserTableName, (table) => {
        table.integer('session_version').defaultTo(0).notNullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(UserTableName, (table) => {
        table.dropColumn('session_version');
    });
}
