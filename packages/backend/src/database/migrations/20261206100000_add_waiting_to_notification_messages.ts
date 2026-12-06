import { type Knex } from 'knex';

const NotificationMessagesTableName = 'notification_messages';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(NotificationMessagesTableName, (table) => {
        // Null on messages the previous release sent without waiting.
        table.jsonb('event').nullable();
        table.timestamp('claimed_at', { useTz: true }).nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(NotificationMessagesTableName, (table) => {
        table.dropColumn('event');
        table.dropColumn('claimed_at');
    });
}
