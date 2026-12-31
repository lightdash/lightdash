import { type Knex } from 'knex';

const ProvisionedOrganizationsTableName = 'provisioned_organizations';

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.createTable(
        ProvisionedOrganizationsTableName,
        (table) => {
            table
                .uuid('organization_uuid')
                .primary()
                .references('organization_uuid')
                .inTable('organizations')
                .onDelete('CASCADE');
            table.text('provisioner_subject').notNullable();
            // No foreign key: a deleted user must stay on record.
            table
                .specificType('member_user_uuids', 'uuid[]')
                .notNullable()
                .defaultTo('{}');
            table
                .timestamp('created_at', { useTz: true })
                .notNullable()
                .defaultTo(knex.fn.now());
        },
    );
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.dropTableIfExists(ProvisionedOrganizationsTableName);
}
