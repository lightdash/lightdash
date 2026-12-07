/**
 * Every table function DuckDB offers, sorted by who may call it. The lists
 * cover DuckDB itself and every extension a session can load. A new DuckDB
 * version fails `duckdbTableFunctions.test.ts` until its functions are sorted.
 */
export const DUCKDB_TABLE_FUNCTIONS_VERSION = 'v1.5.2';

/** Read only their arguments, or the names and types in the catalog. */
export const USER_TABLE_FUNCTIONS = [
    'generate_series',
    'histogram',
    'histogram_values',
    'icu_calendar_names',
    'json_each',
    'json_tree',
    'pg_timezone_names',
    'range',
    'repeat',
    'repeat_row',
    'summary',
    'unnest',
    // The catalog: names and types of tables, columns and functions
    'duckdb_columns',
    'duckdb_constraints',
    'duckdb_databases',
    'duckdb_dependencies',
    'duckdb_functions',
    'duckdb_indexes',
    'duckdb_keywords',
    'duckdb_schemas',
    'duckdb_sequences',
    'duckdb_tables',
    'duckdb_types',
    'duckdb_views',
    'pragma_collations',
    'pragma_platform',
    'pragma_show',
    'pragma_table_info',
    'pragma_version',
] as const;

/**
 * Read the storage a session is confined to. Our own SQL on those sessions
 * calls them; user SQL on other sessions cannot.
 */
export const STORAGE_TABLE_FUNCTIONS = [
    'read_csv',
    'read_csv_auto',
    'read_json',
    'read_json_auto',
    'read_parquet',
] as const;

/** Read the metadata of the DuckLake catalog a session is attached to. */
export const DUCKLAKE_TABLE_FUNCTIONS = [
    'ducklake_current_snapshot',
    'ducklake_last_committed_snapshot',
    'ducklake_list_files',
    'ducklake_options',
    'ducklake_settings',
    'ducklake_snapshots',
    'ducklake_table_changes',
    'ducklake_table_deletions',
    'ducklake_table_info',
    'ducklake_table_insertions',
] as const;

type DeniedReason =
    | 'reads files'
    | 'queries another database'
    | 'changes a connection pool or cache'
    | 'returns credentials'
    | 'reads settings'
    | 'changes engine state'
    | 'runs SQL held in a string'
    | 'shows process internals'
    | 'scans engine internals'
    | 'writes to a lake'
    | 'test helper'
    | 'acts on a MotherDuck account';

/** Never called from user SQL, with the reason. */
export const DENIED_TABLE_FUNCTIONS = {
    glob: 'reads files',
    parquet_bloom_probe: 'reads files',
    parquet_file_metadata: 'reads files',
    parquet_full_metadata: 'reads files',
    parquet_kv_metadata: 'reads files',
    parquet_metadata: 'reads files',
    parquet_scan: 'reads files',
    parquet_schema: 'reads files',
    read_blob: 'reads files',
    read_duckdb: 'reads files',
    read_json_objects: 'reads files',
    read_json_objects_auto: 'reads files',
    read_ndjson: 'reads files',
    read_ndjson_auto: 'reads files',
    read_ndjson_objects: 'reads files',
    read_postgres_binary: 'reads files',
    read_text: 'reads files',
    sniff_csv: 'reads files',

    postgres_attach: 'queries another database',
    postgres_execute: 'queries another database',
    postgres_query: 'queries another database',
    postgres_scan: 'queries another database',
    postgres_scan_pushdown: 'queries another database',
    sqlite_attach: 'queries another database',
    sqlite_query: 'queries another database',
    sqlite_scan: 'queries another database',

    clear_httpfs_connection_cache: 'changes a connection pool or cache',
    pg_clear_cache: 'changes a connection pool or cache',
    postgres_configure_pool: 'changes a connection pool or cache',

    duckdb_secret_types: 'returns credentials',
    duckdb_secrets: 'returns credentials',
    load_aws_credentials: 'returns credentials',
    which_secret: 'returns credentials',

    duckdb_profiling_settings: 'reads settings',
    duckdb_settings: 'reads settings',
    duckdb_variables: 'reads settings',

    check_peg_parser: 'changes engine state',
    checkpoint: 'changes engine state',
    disable_logging: 'changes engine state',
    disable_peg_parser: 'changes engine state',
    disable_profiling: 'changes engine state',
    enable_logging: 'changes engine state',
    enable_peg_parser: 'changes engine state',
    enable_profiling: 'changes engine state',
    force_checkpoint: 'changes engine state',
    truncate_duckdb_logs: 'changes engine state',

    json_execute_serialized_sql: 'runs SQL held in a string',
    query: 'runs SQL held in a string',
    query_table: 'runs SQL held in a string',

    duckdb_approx_database_count: 'shows process internals',
    duckdb_connection_count: 'shows process internals',
    duckdb_coordinate_systems: 'shows process internals',
    duckdb_extensions: 'shows process internals',
    duckdb_external_file_cache: 'shows process internals',
    duckdb_log_contexts: 'shows process internals',
    duckdb_logs: 'shows process internals',
    duckdb_logs_parsed: 'shows process internals',
    duckdb_memory: 'shows process internals',
    duckdb_optimizers: 'shows process internals',
    duckdb_prepared_statements: 'shows process internals',
    duckdb_table_sample: 'shows process internals',
    duckdb_temporary_files: 'shows process internals',
    pragma_database_size: 'shows process internals',
    pragma_metadata_info: 'shows process internals',
    pragma_storage_info: 'shows process internals',
    pragma_user_agent: 'shows process internals',
    sql_auto_complete: 'shows process internals',

    arrow_scan: 'scans engine internals',
    arrow_scan_dumb: 'scans engine internals',
    ducklake_scan: 'scans engine internals',
    seq_scan: 'scans engine internals',

    ducklake_add_data_files: 'writes to a lake',
    ducklake_cleanup_old_files: 'writes to a lake',
    ducklake_delete_orphaned_files: 'writes to a lake',
    ducklake_expire_snapshots: 'writes to a lake',
    ducklake_flush_inlined_data: 'writes to a lake',
    ducklake_merge_adjacent_files: 'writes to a lake',
    ducklake_rewrite_data_files: 'writes to a lake',
    ducklake_set_commit_message: 'writes to a lake',
    ducklake_set_option: 'writes to a lake',

    test_all_types: 'test helper',
    test_vector_types: 'test helper',

    __md_database_snapshots: 'acts on a MotherDuck account',
    __md_duckling_id: 'acts on a MotherDuck account',
    __md_filter_tables: 'acts on a MotherDuck account',
    __md_force_detach: 'acts on a MotherDuck account',
    __md_local_databases_metadata: 'acts on a MotherDuck account',
    __md_reset_buffer_manager: 'acts on a MotherDuck account',
    __md_server_cpu: 'acts on a MotherDuck account',
    __md_server_memory: 'acts on a MotherDuck account',
    __md_storage_info: 'acts on a MotherDuck account',
    get_md_token: 'acts on a MotherDuck account',
    md_access_tokens: 'acts on a MotherDuck account',
    md_active_server_connections: 'acts on a MotherDuck account',
    md_all_databases: 'acts on a MotherDuck account',
    md_attached_databases: 'acts on a MotherDuck account',
    md_cancel_job_run: 'acts on a MotherDuck account',
    md_cancel_result: 'acts on a MotherDuck account',
    md_create_dive: 'acts on a MotherDuck account',
    md_create_job: 'acts on a MotherDuck account',
    md_create_result: 'acts on a MotherDuck account',
    md_database_storage_size_logical: 'acts on a MotherDuck account',
    md_databases: 'acts on a MotherDuck account',
    md_delete_dive: 'acts on a MotherDuck account',
    md_delete_job: 'acts on a MotherDuck account',
    md_describe_database_share: 'acts on a MotherDuck account',
    md_drop_database: 'acts on a MotherDuck account',
    md_drop_database_share: 'acts on a MotherDuck account',
    md_drop_result: 'acts on a MotherDuck account',
    md_get_dive: 'acts on a MotherDuck account',
    md_get_dive_version: 'acts on a MotherDuck account',
    md_get_job: 'acts on a MotherDuck account',
    md_get_job_version: 'acts on a MotherDuck account',
    md_is_connected: 'acts on a MotherDuck account',
    md_is_network_ready: 'acts on a MotherDuck account',
    md_job_run_logs: 'acts on a MotherDuck account',
    md_job_runs: 'acts on a MotherDuck account',
    md_job_versions: 'acts on a MotherDuck account',
    md_jobs: 'acts on a MotherDuck account',
    md_list_buckets_for_secret: 'acts on a MotherDuck account',
    md_list_database_shares: 'acts on a MotherDuck account',
    md_list_discoverable_shares: 'acts on a MotherDuck account',
    md_list_dive_versions: 'acts on a MotherDuck account',
    md_list_dives: 'acts on a MotherDuck account',
    md_list_files: 'acts on a MotherDuck account',
    md_live_duckling_size: 'acts on a MotherDuck account',
    md_local_database_storage_size_logical: 'acts on a MotherDuck account',
    md_local_duckdb_sequences: 'acts on a MotherDuck account',
    md_pause_result: 'acts on a MotherDuck account',
    md_pragma_version: 'acts on a MotherDuck account',
    md_query_history: 'acts on a MotherDuck account',
    md_recent_queries: 'acts on a MotherDuck account',
    md_remote_catalog_table: 'acts on a MotherDuck account',
    md_remote_duckdb_sequences: 'acts on a MotherDuck account',
    md_remote_table_function: 'acts on a MotherDuck account',
    md_resume_result: 'acts on a MotherDuck account',
    md_run_job: 'acts on a MotherDuck account',
    md_scan_result: 'acts on a MotherDuck account',
    md_show_results: 'acts on a MotherDuck account',
    md_update_database_share: 'acts on a MotherDuck account',
    md_update_dive_content: 'acts on a MotherDuck account',
    md_update_dive_metadata: 'acts on a MotherDuck account',
    md_update_job: 'acts on a MotherDuck account',
    md_user_info: 'acts on a MotherDuck account',
    md_welcome_messages: 'acts on a MotherDuck account',
    non_md_local_duckdb_sequences: 'acts on a MotherDuck account',
    prompt_explain: 'acts on a MotherDuck account',
    prompt_fix_line: 'acts on a MotherDuck account',
    prompt_fixup: 'acts on a MotherDuck account',
    prompt_schema: 'acts on a MotherDuck account',
    prompt_sql: 'acts on a MotherDuck account',
    try_bind: 'acts on a MotherDuck account',
} as const satisfies Record<string, DeniedReason>;

/** The extensions a session can load; their functions are in the lists too. */
export const DUCKDB_SESSION_EXTENSIONS = [
    'httpfs',
    'aws',
    'ducklake',
    'postgres_scanner',
    'sqlite_scanner',
    'azure',
    'motherduck',
] as const;

const toNamePattern = (names: readonly string[]) =>
    new RegExp(`^(?:${names.join('|')})$`, 'i');

/** Table functions user SQL may call. */
export const USER_TABLE_FUNCTION_PATTERN = toNamePattern(USER_TABLE_FUNCTIONS);

/** Table functions SQL may call on a session confined to its storage. */
export const STORAGE_SESSION_TABLE_FUNCTION_PATTERN = toNamePattern([
    ...USER_TABLE_FUNCTIONS,
    ...STORAGE_TABLE_FUNCTIONS,
]);

/** Table functions user SQL may call on a DuckLake session. */
export const DUCKLAKE_SESSION_TABLE_FUNCTION_PATTERN = toNamePattern([
    ...USER_TABLE_FUNCTIONS,
    ...DUCKLAKE_TABLE_FUNCTIONS,
]);
