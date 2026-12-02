import { Knex } from 'knex';

const SummaryTableName = 'query_usage_daily_summary';
const SummaryDaysTableName = 'query_usage_daily_summary_days';

export const classification = {
    kind: 'safe',
    reason: 'Creates two new empty tables. The previous release never reads or writes them.',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    await knex.schema.createTable(SummaryTableName, (table) => {
        table
            .uuid('query_usage_daily_summary_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table
            .uuid('project_uuid')
            .notNullable()
            .references('project_uuid')
            .inTable('projects')
            .onDelete('CASCADE');
        table.date('day').notNullable().index();
        table.text('explore_name').notNullable();
        table.specificType('dimension_field_ids', 'text[]').notNullable();
        table.specificType('metric_field_ids', 'text[]').notNullable();
        table.specificType('filter_field_ids', 'text[]').notNullable();
        table.boolean('has_custom_fields').notNullable();
        table.integer('query_count').notNullable();
        table.integer('preagg_hit_count').notNullable();
        table.bigInteger('total_execution_ms').notNullable();
        table.bigInteger('preagg_miss_execution_ms').notNullable();
        table.jsonb('context_counts').notNullable();
        table.index(['project_uuid', 'day']);
    });
    // One row per day the summary job finished, including days with no queries
    await knex.schema.createTable(SummaryDaysTableName, (table) => {
        table.date('day').primary();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    await knex.schema.dropTableIfExists(SummaryDaysTableName);
    await knex.schema.dropTableIfExists(SummaryTableName);
}
