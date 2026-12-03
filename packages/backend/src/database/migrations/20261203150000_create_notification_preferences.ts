import { type Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'The raw SQL only sets a default and adds an index on a new, empty table',
};

const NotificationPreferencesTableName = 'notification_preferences';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(NotificationPreferencesTableName, (table) => {
        table
            .uuid('notification_preference_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table.text('scope_type').notNullable();
        table.uuid('scope_uuid').notNullable();
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable('organizations')
            .onDelete('CASCADE')
            .index();
        // NULL means every category, or every reason.
        table.text('category').nullable();
        table.text('reason').nullable();
        table.text('channel').notNullable();
        table.boolean('enabled').notNullable();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table
            .timestamp('updated_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
    // NULLs never conflict, so the index compares them as empty text.
    await knex.raw(`
        CREATE UNIQUE INDEX notification_preferences_scope_unique
        ON ${NotificationPreferencesTableName}
        (scope_type, scope_uuid, channel, COALESCE(category, ''), COALESCE(reason, ''))
    `);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(NotificationPreferencesTableName);
}
