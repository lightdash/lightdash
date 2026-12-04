import { ApiConnectorType } from '@lightdash/common';
import {
    ALL_PUSHDOWN_REFUSED,
    getIsoDateInTimeZone,
    type LiveQuery,
} from '../../sdk';
import {
    STRIPE_MAX_PAGES,
    STRIPE_MAX_ROWS,
    STRIPE_PAGE_SIZE,
    toStripeError,
} from './api';
import {
    STRIPE_BOOLEAN_FILTERS,
    STRIPE_DATE_FILTERS,
    STRIPE_TEXT_FILTERS,
} from './catalog';
import { compileStripeQuery } from './compile';
import { runStripeQuery, stripeRequestSchema, type StripeRequest } from './run';

export const stripeQuery: LiveQuery<ApiConnectorType.STRIPE, StripeRequest> = {
    request: stripeRequestSchema,
    compile: ({ explore, metricQuery, now }) =>
        compileStripeQuery({
            explore,
            metricQuery,
            today: getIsoDateInTimeZone(now, 'UTC'),
        }),
    run: runStripeQuery,
    toError: toStripeError,
    // Search clauses all match, one value each; lists take one value per
    // filter. Dates are whole UTC days.
    capabilities: {
        filters: {
            operators: {
                string: STRIPE_TEXT_FILTERS,
                boolean: STRIPE_BOOLEAN_FILTERS,
                date: STRIPE_DATE_FILTERS,
                timestamp: STRIPE_DATE_FILTERS,
            },
            multipleValues: false,
            or: false,
            nestedGroups: false,
        },
        metricFilters: false,
        dates: {
            rangeRequired: false,
            operators: STRIPE_DATE_FILTERS,
            grains: [],
            timezone: 'fixed',
        },
        pushdown: ALL_PUSHDOWN_REFUSED,
    },
    limits: {
        callsPerQuery: STRIPE_MAX_PAGES,
        timeoutMs: 30_000,
        maxRows: STRIPE_MAX_ROWS,
        pageSize: STRIPE_PAGE_SIZE,
        // Search allows 20 reads a second per account; sandboxes allow 25
        // calls a second in all, live mode 100.
        concurrentCalls: 5,
        callsPerSecond: 10,
        buckets: [],
        note: 'Search allows 20 reads a second per account. Reads also count against Stripe’s read allocation: on average 500 per transaction, at least 10,000 a month.',
    },
};
