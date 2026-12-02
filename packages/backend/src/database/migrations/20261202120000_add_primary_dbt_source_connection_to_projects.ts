import { Knex } from 'knex';

const tableName = 'projects';
const columnName = 'dbt_source_warehouse_connection_uuid';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(tableName, (table) => {
        table.uuid(columnName).nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(tableName, (table) => {
        table.dropColumn(columnName);
    });
}
