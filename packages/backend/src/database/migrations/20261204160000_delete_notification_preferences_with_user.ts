import { type Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Adds a generated column to a new, near-empty table. The previous release writes no user rows and never reads the column',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    // Generated, so a user's rows cannot miss the foreign key that deletes them.
    await knex.raw(`
        ALTER TABLE notification_preferences
        ADD COLUMN scope_user_uuid uuid
        GENERATED ALWAYS AS (
            CASE WHEN scope_type = 'user' THEN scope_uuid END
        ) STORED
        REFERENCES users (user_uuid) ON DELETE CASCADE
    `);
    await knex.raw(`
        CREATE INDEX notification_preferences_scope_user_uuid_index
        ON notification_preferences (scope_user_uuid)
    `);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable('notification_preferences', (table) => {
        table.dropColumn('scope_user_uuid');
    });
}
