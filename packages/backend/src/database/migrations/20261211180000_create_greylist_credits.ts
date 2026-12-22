import { type Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Creates a new table that no released code reads',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    // Unlogged: scores are disposable and written on every failed request.
    await knex.raw(`
        CREATE UNLOGGED TABLE greylist_credits (
            kind text NOT NULL,
            key text NOT NULL,
            credits integer NOT NULL,
            expires_at timestamptz NOT NULL,
            PRIMARY KEY (kind, key)
        )
    `);
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists('greylist_credits');
}
