import { Knex } from 'knex';

export const QueryUsageDailySummaryTableName = 'query_usage_daily_summary';
export const QueryUsageSummarizedDaysTableName = 'query_usage_summarized_days';

export type DbQueryUsageDailySummary = {
    query_usage_daily_summary_uuid: string;
    project_uuid: string;
    day: Date;
    explore_name: string;
    dimension_field_ids: string[];
    metric_field_ids: string[];
    filter_field_ids: string[];
    has_custom_fields: boolean;
    query_count: number;
    preagg_hit_count: number;
    // bigint columns come back from pg as strings
    total_execution_ms: string;
    preagg_miss_execution_ms: string;
    context_counts: Record<string, number>;
};

export type QueryUsageDailySummaryTable = Knex.CompositeTableType<
    DbQueryUsageDailySummary,
    Omit<
        DbQueryUsageDailySummary,
        | 'query_usage_daily_summary_uuid'
        | 'day'
        | 'total_execution_ms'
        | 'preagg_miss_execution_ms'
    > & {
        day: string;
        total_execution_ms: number;
        preagg_miss_execution_ms: number;
    }
>;

export type DbQueryUsageSummarizedDay = {
    day: Date;
    created_at: Date;
};

export type QueryUsageSummarizedDaysTable = Knex.CompositeTableType<
    DbQueryUsageSummarizedDay,
    { day: string }
>;
