import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Creates a new empty table with its indexes',
} as const;

const TableName = 'live_source_objects';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(TableName, (table) => {
        table.text('key').primary();
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable('organizations')
            .onDelete('CASCADE');
        table.uuid('project_uuid').notNullable();
        table
            .uuid('external_connection_uuid')
            .notNullable()
            .references('external_connection_uuid')
            .inTable('external_connections')
            .onDelete('CASCADE');
        table.text('source_file_id').notNullable();
        table.text('source_sheet_id').notNullable();
        table.text('source_version').notNullable();
        table
            .enum('status', ['writing', 'active', 'pending_delete', 'deleted'])
            .notNullable();
        table.bigInteger('rows').notNullable().defaultTo(0);
        table.bigInteger('bytes').notNullable().defaultTo(0);
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table
            .timestamp('updated_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table.index(
            [
                'external_connection_uuid',
                'source_file_id',
                'source_sheet_id',
                'source_version',
            ],
            'live_source_objects_file_version_idx',
        );
        table.index(['organization_uuid', 'status']);
        table.index(['status', 'updated_at']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists(TableName);
}
