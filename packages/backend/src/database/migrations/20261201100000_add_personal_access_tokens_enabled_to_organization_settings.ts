import { Knex } from 'knex';

const ORGANIZATION_SETTINGS_TABLE = 'organization_settings';
const PERSONAL_ACCESS_TOKENS_ENABLED_COLUMN = 'personal_access_tokens_enabled';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(ORGANIZATION_SETTINGS_TABLE, (table) => {
        table.boolean(PERSONAL_ACCESS_TOKENS_ENABLED_COLUMN).nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(ORGANIZATION_SETTINGS_TABLE, (table) => {
        table.dropColumn(PERSONAL_ACCESS_TOKENS_ENABLED_COLUMN);
    });
}
