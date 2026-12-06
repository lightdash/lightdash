import { type Knex } from 'knex';

const DashboardTileCommentsTable = 'dashboard_tile_comments';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(DashboardTileCommentsTable, (table) => {
        // Nullable: the previous release does not write it.
        table
            .uuid('dashboard_uuid')
            .nullable()
            .references('dashboard_uuid')
            .inTable('dashboards')
            .onDelete('SET NULL')
            .index();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(DashboardTileCommentsTable, (table) => {
        table.dropColumn('dashboard_uuid');
    });
}
