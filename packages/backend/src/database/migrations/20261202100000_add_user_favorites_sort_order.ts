import { Knex } from 'knex';

const UserFavoritesTableName = 'user_favorites';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(UserFavoritesTableName, (table) => {
        table.integer('sort_order').nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(UserFavoritesTableName, (table) => {
        table.dropColumn('sort_order');
    });
}
