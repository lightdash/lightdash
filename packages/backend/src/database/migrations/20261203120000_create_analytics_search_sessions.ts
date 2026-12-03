import { Knex } from 'knex';

const AnalyticsSearchSessionsTableName = 'analytics_search_sessions';

export const classification = {
    kind: 'safe',
    reason: 'Creates a new empty table for search session analytics. The previous release never reads or writes it.',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    await knex.schema.createTable(AnalyticsSearchSessionsTableName, (table) => {
        table
            .uuid('analytics_search_session_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table
            .uuid('project_uuid')
            .notNullable()
            .references('project_uuid')
            .inTable('projects')
            .onDelete('CASCADE')
            .index();
        table
            .uuid('user_uuid')
            .notNullable()
            .references('user_uuid')
            .inTable('users')
            .onDelete('CASCADE')
            .index();
        table.uuid('search_session_uuid').notNullable();
        table.text('source').notNullable();
        table.text('normalized_query').notNullable();
        table.integer('result_count').notNullable();
        table.boolean('result_opened').notNullable().defaultTo(false);
        table.text('opened_result_type').nullable();
        table.text('opened_result_id').nullable();
        table
            .timestamp('searched_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
        table.timestamp('opened_at', { useTz: true }).nullable();

        table.unique(['project_uuid', 'user_uuid', 'search_session_uuid'], {
            indexName: 'analytics_search_sessions_project_user_session_unique',
        });
        table.index(
            ['project_uuid', 'result_opened', 'searched_at'],
            'analytics_search_sessions_project_opened_searched_idx',
        );
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    await knex.schema.dropTableIfExists(AnalyticsSearchSessionsTableName);
}
