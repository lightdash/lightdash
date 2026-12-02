import {
    AgentSqlScope,
    AnyType,
    DbtProjectType,
    GroupType,
    ProjectDefaults,
    ProjectType,
    TableSelectionType,
} from '@lightdash/common';
import { Knex } from 'knex';

export const ProjectTableName = 'projects';
export const CachedExploresTableName = 'cached_explores';
export const CachedExploreTableName = 'cached_explore';
export const CachedExploreStagingTableName = 'cached_explore_staging';
export const CachedWarehouseTableName = 'cached_warehouse';

export type DbProject = {
    project_id: number;
    project_uuid: string;
    slug: string;
    name: string;
    project_type: ProjectType;
    created_at: Date;
    organization_id: number;
    dbt_connection_type: DbtProjectType | null;
    dbt_connection: Buffer | null;
    dbt_source_uuid: string | null;
    dbt_source_name: string;
    dbt_source_warehouse_connection_uuid?: string | null;
    organization_warehouse_credentials_uuid: string | null;
    table_selection_type: TableSelectionType;
    table_selection_value: string[] | null;
    copied_from_project_uuid: string | null;
    dbt_version: string;
    scheduler_timezone: string;
    query_timezone: string | null;
    use_project_timezone_in_filters: boolean;
    scheduler_failure_notify_recipients: boolean;
    scheduler_failure_include_contact: boolean;
    scheduler_failure_contact_override: string | null;
    created_by_user_uuid: string | null;
    has_default_user_spaces: boolean;
    project_defaults: ProjectDefaults | null;
    color_palette_uuid: string | null;
    table_groups: Record<string, GroupType> | null;
    expires_at: Date | null;
    default_preview_expiration_hours: number;
    max_preview_expiration_hours: number;
    results_cache_enabled: boolean;
    results_cache_ttl_seconds: number | null;
    results_cache_generation: number;
    results_cache_invalidated_at: Date | null;
    results_cache_clear_cron: string | null;
    results_cache_clear_next_run_at: Date | null;
    provisioning_source: string | null;
    agent_sql_scope: AgentSqlScope | null;
    playground_bundle_version: string | null;
    warehouse_connection_name: string | null;
};

type CreateDbProject = Pick<
    DbProject,
    | 'name'
    | 'organization_id'
    | 'project_type'
    | 'dbt_connection'
    | 'dbt_connection_type'
    | 'copied_from_project_uuid'
    | 'dbt_version'
    | 'created_by_user_uuid'
    | 'organization_warehouse_credentials_uuid'
> & {
    slug?: string;
    scheduler_timezone?: string; // On create it will default to 'UTC' as per migration
    query_timezone?: string | null;
    use_project_timezone_in_filters?: boolean; // On create it will default to false as per migration
    results_cache_enabled?: boolean;
    results_cache_ttl_seconds?: number | null;
    provisioning_source?: string | null;
};
type UpdateDbProject = Partial<
    Pick<
        DbProject,
        | 'name'
        | 'dbt_connection'
        | 'dbt_connection_type'
        | 'dbt_source_name'
        | 'dbt_source_warehouse_connection_uuid'
        | 'organization_warehouse_credentials_uuid'
        | 'table_selection_type'
        | 'table_selection_value'
        | 'dbt_version'
        | 'copied_from_project_uuid'
        | 'scheduler_timezone'
        | 'query_timezone'
        | 'use_project_timezone_in_filters'
        | 'scheduler_failure_notify_recipients'
        | 'scheduler_failure_include_contact'
        | 'scheduler_failure_contact_override'
        | 'has_default_user_spaces'
        | 'project_defaults'
        | 'color_palette_uuid'
        | 'table_groups'
        | 'expires_at'
        | 'default_preview_expiration_hours'
        | 'max_preview_expiration_hours'
        | 'results_cache_enabled'
        | 'results_cache_ttl_seconds'
        | 'results_cache_generation'
        | 'results_cache_invalidated_at'
        | 'results_cache_clear_cron'
        | 'results_cache_clear_next_run_at'
        | 'provisioning_source'
        | 'agent_sql_scope'
        | 'playground_bundle_version'
        | 'warehouse_connection_name'
    >
>;

export type ProjectTable = Knex.CompositeTableType<
    DbProject,
    CreateDbProject,
    UpdateDbProject
>;

export const PlaygroundBundleVersionsTableName = 'playground_bundle_versions';

type DbPlaygroundBundleVersion = {
    version: string;
    first_seen_at: Date;
};

export type PlaygroundBundleVersionsTable = Knex.CompositeTableType<
    DbPlaygroundBundleVersion,
    Pick<DbPlaygroundBundleVersion, 'version'>,
    never
>;

export type DbCachedExplores = {
    project_uuid: string;
    explores: AnyType;
};

export type CachedExploresTable = Knex.CompositeTableType<DbCachedExplores>;

export type DbCachedExplore = {
    cached_explore_uuid: string;
    project_uuid: string;
    name: string;
    table_names: string[];
    explore: AnyType;
    warehouse_connection_uuid: string | null;
};

export type CachedExploreTable = Knex.CompositeTableType<
    DbCachedExplore,
    Omit<DbCachedExplore, 'cached_explore_uuid' | 'warehouse_connection_uuid'> &
        Partial<Pick<DbCachedExplore, 'warehouse_connection_uuid'>>
>;

export type DbCachedExploreStaging = DbCachedExplore & {
    save_uuid: string;
    created_at: Date;
};

export type DbCachedWarehouse = {
    project_uuid: string;
    warehouse: AnyType;
};

export type CachedWarehouseTable = Knex.CompositeTableType<DbCachedWarehouse>;
