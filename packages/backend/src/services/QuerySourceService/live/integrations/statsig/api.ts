import {
    readVendorDetail,
    toLiveHttpError,
    type LiveHttpResponse,
} from '../../sdk';

/** List endpoints return up to this many items a page. */
export const STATSIG_PAGE_SIZE = 100;

/**
 * Metric values come one day a call, so a query reads at most this many
 * days. Statsig's limits are per project and shared with the key's other
 * uses.
 */
export const STATSIG_METRIC_VALUES_MAX_DAYS = 31;

/** Events the Logs Explorer returns a call, its maximum. */
export const STATSIG_EVENTS_PAGE_SIZE = 1_000;

/** The Logs Explorer reads a window of at most 7 days. */
export const STATSIG_EVENTS_MAX_DAYS = 7;

/** Gates one exposure count call takes, Statsig's maximum. */
export const STATSIG_EXPOSURE_COUNT_BATCH = 25;

/** Calls one query may make: a metric value read takes one or more per day. */
export const STATSIG_CALLS_PER_QUERY = 40;

/**
 * The most rows one query can return: one fewer than the pages a query may
 * read hold, so reading every page detects truncation.
 */
export const STATSIG_MAX_QUERY_ROWS = 2_999;

/**
 * Turns a Console API error response into an error that says what to
 * change. Statsig's own message, when it sends one, follows ours: it names
 * the experiment or parameter it couldn't read.
 */
export const toStatsigError = (response: LiveHttpResponse): Error =>
    toLiveHttpError('Statsig', response, {
        detail: readVendorDetail(response.body),
        messages: {
            unauthorized:
                'Statsig rejected the API key. Create a Console API key in Project Settings, API Keys, and update this live data source. Server and client SDK keys do not work.',
            forbidden:
                "The Statsig Console API key can't read this. Use a Console API key of this project.",
            notFound:
                "Statsig couldn't find what this query reads. Check the experiment ID, which is the experiment's name in lowercase with underscores.",
            rateLimited:
                'Statsig refused the call because of its rate limit, which each project shares across its keys.',
            invalidRequest:
                "Statsig couldn't run this query. Check the filter values and the date range.",
        },
    });
