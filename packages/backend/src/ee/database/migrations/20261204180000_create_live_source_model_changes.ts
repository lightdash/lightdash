import { Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Creates a new empty table with its indexes',
} as const;

const LiveSourceModelChangesTableName = 'live_source_model_changes';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(LiveSourceModelChangesTableName, (table) => {
        table
            .uuid('live_source_model_change_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table
            .uuid('external_connection_uuid')
            .notNullable()
            .references('external_connection_uuid')
            .inTable('external_connections')
            .onDelete('CASCADE');
        table.uuid('change_set_uuid').notNullable().index();
        table.text('model').notNullable();
        table.text('source').notNullable();
        table.text('content_before').nullable();
        table.text('content_after').nullable();
        table
            .uuid('created_by_user_uuid')
            .nullable()
            .references('user_uuid')
            .inTable('users')
            .onDelete('SET NULL')
            .index();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table.index(
            ['external_connection_uuid', 'model', 'created_at'],
            'live_source_model_changes_model_created_at',
        );
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(LiveSourceModelChangesTableName);
}
