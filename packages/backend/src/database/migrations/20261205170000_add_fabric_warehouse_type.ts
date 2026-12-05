import { type Knex } from 'knex';

const WAREHOUSE_TYPE = 'fabric';

// Tables with a foreign key to warehouse_types; those without CASCADE would block the delete.
const TABLES_WITH_WAREHOUSE_TYPE = [
    'credentials',
    'ai_service_account_credentials',
    'organization_agent_identity_rules',
    'warehouse_connections',
    'user_warehouse_credentials',
    'warehouse_credentials',
];

export async function up(knex: Knex): Promise<void> {
    await knex('warehouse_types').insert({ warehouse_type: WAREHOUSE_TYPE });
}

export async function down(knex: Knex): Promise<void> {
    for (const table of TABLES_WITH_WAREHOUSE_TYPE) {
        // eslint-disable-next-line no-await-in-loop
        await knex(table).where('warehouse_type', WAREHOUSE_TYPE).delete();
    }
    await knex('warehouse_types')
        .where('warehouse_type', WAREHOUSE_TYPE)
        .delete();
}
