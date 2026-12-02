import { Knex } from 'knex';

export const ManagedAgentQueryUsageDailyTableName =
    'managed_agent_query_usage_daily';
export const ManagedAgentQueryUsageSummarizedDaysTableName =
    'managed_agent_query_usage_summarized_days';

export type DbManagedAgentQueryUsageDaily = {
    managed_agent_query_usage_daily_uuid: string;
    project_uuid: string;
    day: Date;
    explore_name: string;
    dimension_field_ids: string[];
    metric_field_ids: string[];
    has_custom_fields: boolean;
    // Filter fields of the queries no pre-aggregate served
    miss_filter_field_ids: string[];
    query_count: number;
    preagg_hit_count: number;
    // bigint columns come back from pg as strings
    total_execution_ms: string;
    preagg_miss_execution_ms: string;
    context_counts: Record<string, number>;
};

export type ManagedAgentQueryUsageDailyTable = Knex.CompositeTableType<
    DbManagedAgentQueryUsageDaily,
    Omit<
        DbManagedAgentQueryUsageDaily,
        | 'managed_agent_query_usage_daily_uuid'
        | 'day'
        | 'total_execution_ms'
        | 'preagg_miss_execution_ms'
    > & {
        day: string;
        total_execution_ms: number;
        preagg_miss_execution_ms: number;
    }
>;

export type DbManagedAgentQueryUsageSummarizedDay = {
    day: Date;
    created_at: Date;
};

export type ManagedAgentQueryUsageSummarizedDaysTable = Knex.CompositeTableType<
    DbManagedAgentQueryUsageSummarizedDay,
    { day: string }
>;
