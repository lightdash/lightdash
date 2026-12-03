import { Knex } from 'knex';

const SummarizedDaysTableName = 'managed_agent_query_usage_summarized_days';
const DailyTableName = 'managed_agent_query_usage_daily';

export const classification = {
    kind: 'safe',
    reason: 'Creates two new empty tables. The previous release never reads or writes them.',
};

export async function up(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    // Days the summary job has written, including days with no queries
    await knex.schema.createTable(SummarizedDaysTableName, (table) => {
        table.date('day').primary();
        table
            .timestamp('created_at', { useTz: true })
            .notNullable()
            .defaultTo(knex.fn.now());
    });
    await knex.schema.createTable(DailyTableName, (table) => {
        table
            .uuid('managed_agent_query_usage_daily_uuid')
            .primary()
            .defaultTo(knex.raw('uuid_generate_v4()'));
        table
            .uuid('project_uuid')
            .notNullable()
            .references('project_uuid')
            .inTable('projects')
            .onDelete('CASCADE');
        table
            .date('day')
            .notNullable()
            .references('day')
            .inTable(SummarizedDaysTableName)
            .onDelete('CASCADE')
            .index();
        table.text('explore_name').notNullable();
        table.specificType('dimension_field_ids', 'text[]').notNullable();
        table.specificType('metric_field_ids', 'text[]').notNullable();
        table.boolean('has_custom_fields').notNullable();
        table.specificType('miss_filter_field_ids', 'text[]').notNullable();
        table.integer('query_count').notNullable();
        table.integer('preagg_hit_count').notNullable();
        table.bigInteger('total_execution_ms').notNullable();
        table.bigInteger('preagg_miss_execution_ms').notNullable();
        table.jsonb('context_counts').notNullable();
        table.index(['project_uuid', 'day']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.raw(`SET LOCAL lock_timeout = '60s'`);
    await knex.schema.dropTableIfExists(DailyTableName);
    await knex.schema.dropTableIfExists(SummarizedDaysTableName);
}
