type ComposerDuckdbOptimization =
    | 'local_staging'
    | 'staging_cache'
    | 'standby_pool'
    | 'single_pass'
    | 'db_collapse'
    | 'event_wait';

export function isComposerDuckdbOptEnabled(flag: ComposerDuckdbOptimization) {
    const disabled = process.env.COMPOSER_DUCKDB_OPT_DISABLE?.split(',').map(
        (token) => token.trim(),
    );
    return !disabled?.some((token) => token === 'all' || token === flag);
}
