import { Knex } from 'knex';

const ACCESS_REQUESTS_TABLE = 'access_requests';
const SPACES_TABLE = 'spaces';
const GROUPS_TABLE = 'groups';
const GROUP_MEMBERSHIPS_TABLE = 'group_memberships';
const USERS_TABLE = 'users';
const ORGANIZATIONS_TABLE = 'organizations';

export const classification = {
    kind: 'safe',
    reason: 'Creates an empty access_requests table and adds defaulted boolean columns without rewriting rows',
} as const;

export async function up(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");

    await knex.schema.createTable(ACCESS_REQUESTS_TABLE, (table) => {
        table
            .uuid('access_request_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table
            .uuid('organization_uuid')
            .notNullable()
            .references('organization_uuid')
            .inTable(ORGANIZATIONS_TABLE)
            .onDelete('CASCADE')
            .index();
        table.text('resource_type').notNullable().checkIn(['space', 'group']);
        table.uuid('resource_uuid').notNullable();
        table
            .uuid('requested_by_user_uuid')
            .notNullable()
            .references('user_uuid')
            .inTable(USERS_TABLE)
            .onDelete('CASCADE')
            .index();
        table
            .text('status')
            .notNullable()
            .defaultTo('pending')
            .checkIn(['pending', 'approved', 'denied']);
        table
            .uuid('resolved_by_user_uuid')
            .nullable()
            .references('user_uuid')
            .inTable(USERS_TABLE)
            .onDelete('SET NULL')
            .index();
        table.timestamp('resolved_at', { useTz: false }).nullable();
        table
            .timestamp('created_at', { useTz: false })
            .notNullable()
            .defaultTo(knex.fn.now());
        table.index(['resource_type', 'resource_uuid']);
    });
    await knex.raw(
        `CREATE UNIQUE INDEX access_requests_one_pending_per_user ON ${ACCESS_REQUESTS_TABLE} (resource_type, resource_uuid, requested_by_user_uuid) WHERE status = 'pending'`,
    );

    await knex.schema.alterTable(SPACES_TABLE, (table) => {
        table.boolean('allow_access_requests').notNullable().defaultTo(false);
    });
    await knex.schema.alterTable(GROUPS_TABLE, (table) => {
        table.boolean('allow_join_requests').notNullable().defaultTo(false);
    });
    await knex.schema.alterTable(GROUP_MEMBERSHIPS_TABLE, (table) => {
        table.boolean('is_manager').notNullable().defaultTo(false);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw("SET LOCAL lock_timeout = '60s'");
    await knex.schema.alterTable(GROUP_MEMBERSHIPS_TABLE, (table) => {
        table.dropColumn('is_manager');
    });
    await knex.schema.alterTable(GROUPS_TABLE, (table) => {
        table.dropColumn('allow_join_requests');
    });
    await knex.schema.alterTable(SPACES_TABLE, (table) => {
        table.dropColumn('allow_access_requests');
    });
    await knex.schema.dropTableIfExists(ACCESS_REQUESTS_TABLE);
}
