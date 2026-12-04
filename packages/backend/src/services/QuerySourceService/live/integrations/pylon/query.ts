import { ApiConnectorType, FilterOperator } from '@lightdash/common';
import {
    ALL_PUSHDOWN_REFUSED,
    getIsoDateInTimeZone,
    type LiveQuery,
} from '../../sdk';
import { toPylonError } from './api';
import {
    PYLON_DATE_FILTERS,
    PYLON_NUMBER_FILTERS,
    PYLON_SET_FILTERS,
    PYLON_TEXT_FILTERS,
    PYLON_VALUE_FILTERS,
} from './catalog';
import { compilePylonQuery } from './compile';
import {
    PYLON_CALLS_PER_QUERY,
    PYLON_MAX_QUERY_ROWS,
    PYLON_PAGE_SIZE,
    pylonRequestSchema,
    runPylonQuery,
    type PylonRequest,
} from './run';

/** Calls one Pylon connection may have in flight at once. */
export const PYLON_CONCURRENT_CALLS = 10;

export const pylonQuery: LiveQuery<ApiConnectorType.PYLON, PylonRequest> = {
    request: pylonRequestSchema,
    compile: ({ explore, metricQuery, now }) =>
        compilePylonQuery({
            explore,
            metricQuery,
            today: getIsoDateInTimeZone(now, 'UTC'),
        }),
    run: runPylonQuery,
    toError: (response) => toPylonError(response),
    // One AND of search filters, each taking a list of values. Issues are
    // searched by a range of creation days; dates are UTC days.
    capabilities: {
        filters: {
            operators: {
                string: [
                    ...PYLON_VALUE_FILTERS,
                    ...PYLON_TEXT_FILTERS,
                    ...PYLON_SET_FILTERS,
                ],
                // Custom number fields can also be empty or set
                number: [...PYLON_NUMBER_FILTERS, ...PYLON_SET_FILTERS],
                // Custom boolean fields
                boolean: [FilterOperator.EQUALS],
                date: PYLON_DATE_FILTERS,
                // Created time, filtered as the Created range
                timestamp: PYLON_DATE_FILTERS,
            },
            multipleValues: true,
            or: false,
            nestedGroups: false,
        },
        metricFilters: false,
        dates: {
            rangeRequired: true,
            operators: PYLON_DATE_FILTERS,
            grains: [],
            timezone: 'fixed',
        },
        pushdown: ALL_PUSHDOWN_REFUSED,
    },
    limits: {
        callsPerQuery: PYLON_CALLS_PER_QUERY,
        timeoutMs: 30_000,
        maxRows: PYLON_MAX_QUERY_ROWS,
        pageSize: PYLON_PAGE_SIZE,
        // Each search endpoint allows 120 calls a minute per workspace. Pylon
        // documents no limit on calls at once; this cap guards against an
        // undocumented one while the per-second and minute limits pace calls.
        concurrentCalls: PYLON_CONCURRENT_CALLS,
        callsPerSecond: 2,
        buckets: [
            {
                id: 'minute',
                label: 'per minute',
                windowMs: 60_000,
                capacity: 100,
            },
            {
                id: 'hour',
                label: 'per hour',
                windowMs: 3_600_000,
                capacity: 3_000,
            },
        ],
    },
};
