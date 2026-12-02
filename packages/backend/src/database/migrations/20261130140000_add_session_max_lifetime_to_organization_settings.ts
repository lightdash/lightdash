import { Knex } from 'knex';

const ORGANIZATION_SETTINGS_TABLE = 'organization_settings';
const SESSION_MAX_LIFETIME_HOURS_COLUMN = 'session_max_lifetime_hours';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(ORGANIZATION_SETTINGS_TABLE, (table) => {
        table.integer(SESSION_MAX_LIFETIME_HOURS_COLUMN).nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(ORGANIZATION_SETTINGS_TABLE, (table) => {
        table.dropColumn(SESSION_MAX_LIFETIME_HOURS_COLUMN);
    });
}
