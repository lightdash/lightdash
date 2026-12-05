/**
 * Stable codes for every way a live source query can fail. Alerts,
 * analytics and the agent group errors by them, so a published code never
 * changes meaning or name; messages can. Add codes, never rename them.
 */
export const LIVE_SOURCE_REFUSAL_CODES = [
    'live_source.refused.table_calculation',
    'live_source.refused.custom_metric',
    'live_source.refused.custom_dimension',
    'live_source.refused.period_over_period',
    'live_source.refused.pivot',
    'live_source.refused.date_zoom',
    'live_source.refused.unknown_field',
    'live_source.refused.filter_operator',
    'live_source.refused.metric_filter',
    'live_source.refused.multiple_values',
    'live_source.refused.or_group',
    'live_source.refused.nested_group',
    'live_source.refused.date_operator',
    'live_source.refused.date_range',
    'live_source.refused.field_combination',
    'live_source.refused.too_many_fields',
    'live_source.refused.timezone',
    'live_source.refused.row_limit',
    'live_source.refused.call_budget',
    'live_source.refused.sort',
    'live_source.refused.date_grain',
    'live_source.refused.field_kind',
    'live_source.refused.unknown_value',
    'live_source.refused.non_additive',
    'live_source.refused.join',
    'live_source.refused.missing_upstream',
    'live_source.refused.custom_sql',
    'live_source.refused.sql',
    // A storage file is gone, or isn't a type Lightdash reads
    'live_source.refused.storage_file',
    // A storage file is past the file, row or organization limit for objects
    'live_source.refused.storage_limit',
] as const;

/** Lightdash refused the query before calling the API: the source can't run it. */
export type LiveSourceRefusalCode = (typeof LIVE_SOURCE_REFUSAL_CODES)[number];

export const LIVE_SOURCE_UPSTREAM_ERROR_CODES = [
    'live_source.upstream.auth',
    'live_source.upstream.rate_limited',
    'live_source.upstream.invalid_request',
    'live_source.upstream.timeout',
    'live_source.upstream.unknown',
    // The object the query reads is turned off in the vendor; the credential is fine
    'live_source.upstream.not_enabled',
] as const;

/** The API was called and failed. */
export type LiveSourceUpstreamErrorCode =
    (typeof LIVE_SOURCE_UPSTREAM_ERROR_CODES)[number];

export const LIVE_SOURCE_INTERNAL_ERROR_CODES = [
    'live_source.internal.invalid_request',
    'live_source.internal.error',
    'live_source.internal.concurrency_limit',
    // Our own call budget for the source refused the call; the vendor wasn't called
    'live_source.internal.rate_budget',
] as const;

/**
 * Lightdash failed: our own validation rejected the request, something broke,
 * or the source hit our own limit on queries running at once or on calls.
 */
export type LiveSourceInternalErrorCode =
    (typeof LIVE_SOURCE_INTERNAL_ERROR_CODES)[number];

export type LiveSourceErrorCode =
    | LiveSourceRefusalCode
    | LiveSourceInternalErrorCode
    | LiveSourceUpstreamErrorCode;

/**
 * Who a failed live source query is on: Lightdash declined it
 * (`refused`), Lightdash failed (`internal`), or the integration was called
 * and failed (`integration`).
 */
export type LiveSourceErrorOrigin = 'refused' | 'internal' | 'integration';

export const getLiveSourceErrorOrigin = (
    code: LiveSourceErrorCode,
): LiveSourceErrorOrigin => {
    if (code.startsWith('live_source.refused.')) return 'refused';
    if (code.startsWith('live_source.internal.')) return 'internal';
    return 'integration';
};

/** What a live source error carries in `LightdashError.data`. */
export type LiveSourceErrorData = {
    liveSourceErrorCode: LiveSourceErrorCode;
    /** Every distinct code when one query was refused for several reasons. */
    liveSourceErrorCodes: LiveSourceErrorCode[];
};
