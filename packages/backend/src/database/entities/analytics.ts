import { AnyType } from '@lightdash/common';
import { Knex } from 'knex';

export const AnalyticsChartViewsTableName = 'analytics_chart_views';
export const AnalyticsDashboardViewsTableName = 'analytics_dashboard_views';
export const AnalyticsAppViewsTableName = 'analytics_app_views';
export const AnalyticsSearchSessionsTableName = 'analytics_search_sessions';

export type DbAnalyticsChartViews = {
    analytics_chart_view_uuid: string;
    chart_uuid: string;
    user_uuid: string | null;
    timestamp: Date;
    context: Record<string, AnyType> | null;
};
export type DbAnalyticsDashboardViews = {
    analytics_dashboard_view_uuid: string;
    dashboard_uuid: string;
    user_uuid: string | null;
    timestamp: Date;
    context: Record<string, AnyType> | null;
};
export type DbAnalyticsAppViews = {
    analytics_app_view_uuid: string;
    app_id: string;
    user_uuid: string | null;
    timestamp: Date;
};

export type AnalyticsDashboardViews = Knex.CompositeTableType<
    DbAnalyticsDashboardViews,
    Pick<DbAnalyticsDashboardViews, 'dashboard_uuid' | 'user_uuid'>
>;

export type AnalyticsChartViews = Knex.CompositeTableType<
    DbAnalyticsChartViews,
    Pick<DbAnalyticsChartViews, 'chart_uuid' | 'user_uuid'> &
        Partial<Pick<DbAnalyticsChartViews, 'context'>>
>;

export type AnalyticsAppViews = Knex.CompositeTableType<
    DbAnalyticsAppViews,
    Pick<DbAnalyticsAppViews, 'app_id' | 'user_uuid'>
>;

export type DbAnalyticsSearchSessions = {
    analytics_search_session_uuid: string;
    project_uuid: string;
    user_uuid: string;
    search_session_uuid: string;
    source: string;
    normalized_query: string;
    result_count: number;
    result_opened: boolean;
    opened_result_type: string | null;
    opened_result_id: string | null;
    searched_at: Date;
    opened_at: Date | null;
};

export type AnalyticsSearchSessions = Knex.CompositeTableType<
    DbAnalyticsSearchSessions,
    Pick<
        DbAnalyticsSearchSessions,
        | 'project_uuid'
        | 'user_uuid'
        | 'search_session_uuid'
        | 'source'
        | 'normalized_query'
        | 'result_count'
    > &
        Partial<
            Pick<
                DbAnalyticsSearchSessions,
                | 'result_opened'
                | 'opened_result_type'
                | 'opened_result_id'
                | 'searched_at'
                | 'opened_at'
            >
        >,
    Partial<
        Pick<
            DbAnalyticsSearchSessions,
            | 'source'
            | 'normalized_query'
            | 'result_count'
            | 'result_opened'
            | 'opened_result_type'
            | 'opened_result_id'
            | 'searched_at'
            | 'opened_at'
        >
    >
>;
