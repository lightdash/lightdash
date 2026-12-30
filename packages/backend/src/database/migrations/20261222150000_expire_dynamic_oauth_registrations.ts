import { type Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable('oauth2_clients', (table) => {
        table.timestamp('registration_expires_at', { useTz: true }).nullable();
        table.timestamp('registration_approved_at', { useTz: true }).nullable();
        table.index(
            ['registration_expires_at'],
            'oauth2_clients_registration_expiry_idx',
            {
                predicate: knex
                    .whereNotNull('registration_expires_at')
                    .whereNull('registration_approved_at'),
            },
        );
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable('oauth2_clients', (table) => {
        table.dropIndex(
            ['registration_expires_at'],
            'oauth2_clients_registration_expiry_idx',
        );
        table.dropColumns(
            'registration_expires_at',
            'registration_approved_at',
        );
    });
}
