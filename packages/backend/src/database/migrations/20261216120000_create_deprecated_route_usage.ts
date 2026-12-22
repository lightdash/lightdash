import { type Knex } from 'knex';

export const classification = {
    kind: 'safe',
    reason: 'Creates one new empty table. The raw SQL is only lock_timeout and a uuid_generate_v4() column default; the previous release never reads or writes the new table.',
};

const DeprecatedRouteUsageTableName = 'deprecated_route_usage';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(DeprecatedRouteUsageTableName, (table) => {
        table
            .uuid('deprecated_route_usage_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable('organizations')
            .onDelete('CASCADE');
        // UTC day the calls were made on.
        table.date('usage_date').notNullable();
        // Hash of the key columns below; several of them are nullable.
        table.text('usage_key').notNullable();

        table.text('method').notNullable();
        table.text('route_pattern').notNullable();
        // No foreign keys: these are part of the key and must outlive deletes.
        table.uuid('project_uuid').nullable();
        table.text('auth_type').notNullable();
        table.uuid('user_uuid').nullable();
        table.uuid('personal_access_token_uuid').nullable();
        table.uuid('service_account_uuid').nullable();
        table.text('oauth_client_id').nullable();
        table.text('request_method').notNullable();

        // Last seen values, overwritten on every flush.
        table.text('credential_label').nullable();
        table.text('client_version').nullable();
        table.text('user_agent').nullable();
        table.date('deprecated_on').notNullable();
        table.date('remove_on').notNullable();
        table.text('replacement_hint').nullable();

        table.bigInteger('call_count').notNullable();
        table.timestamp('first_seen_at', { useTz: true }).notNullable();
        table.timestamp('last_seen_at', { useTz: true }).notNullable();

        // Leads with organization_uuid, so it also serves the foreign key.
        table.unique(['organization_uuid', 'usage_date', 'usage_key']);
        table.index(['usage_date']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(DeprecatedRouteUsageTableName);
}
