import { type Knex } from 'knex';

const CATALOG_TABLE = 'catalog_search';

// Copies of three keys of the row's explore, written by the catalog indexer so
// search can filter on them without reading the explore JSON. All nullable with
// no default, so nothing is rewritten: rows indexed before this migration keep
// NULL until their project is indexed again, and search reads the JSON for them.
export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(CATALOG_TABLE, (table) => {
        table.text('explore_type').nullable();
        table.text('explore_live_integration').nullable();
        table.specificType('explore_tags', 'text[]').nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(CATALOG_TABLE, (table) => {
        table.dropColumn('explore_type');
        table.dropColumn('explore_live_integration');
        table.dropColumn('explore_tags');
    });
}
