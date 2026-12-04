import { type Knex } from 'knex';

const NotificationMessagesTableName = 'notification_messages';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(NotificationMessagesTableName, (table) => {
        // No foreign key: the in-app notification may not exist.
        table.uuid('notification_uuid').notNullable();
        table.text('channel').notNullable();
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable('organizations')
            .onDelete('CASCADE')
            .index();
        table
            .uuid('user_uuid')
            .notNullable()
            .references('user_uuid')
            .inTable('users')
            .onDelete('CASCADE')
            .index();
        table.text('status').notNullable();
        table.text('status_reason').nullable();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table.primary(['notification_uuid', 'channel']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(NotificationMessagesTableName);
}
