import { ApiConnectorType, TimeFrames } from '@lightdash/common';
import {
    getIsoDateInTimeZone,
    REPORTS_PUSHDOWN,
    type LiveQuery,
} from '../../sdk';
import { toAmplitudeError } from './api';
import {
    AMPLITUDE_DATE_FILTERS,
    AMPLITUDE_NUMBER_FILTERS,
    AMPLITUDE_PROPERTY_FILTERS,
} from './catalog';
import { compileAmplitudeQuery } from './compile';
import {
    AMPLITUDE_CALLS_PER_QUERY,
    AMPLITUDE_MAX_QUERY_ROWS,
    amplitudeRequestSchema,
    runAmplitudeQuery,
    type AmplitudeRequest,
} from './run';

export const amplitudeQuery: LiveQuery<
    ApiConnectorType.AMPLITUDE,
    AmplitudeRequest
> = {
    request: amplitudeRequestSchema,
    compile: ({ explore, metricQuery, timezone, now }) =>
        compileAmplitudeQuery({
            explore,
            metricQuery,
            today: getIsoDateInTimeZone(now, timezone),
        }),
    run: runAmplitudeQuery,
    toError: (response) => toAmplitudeError(response),
    // Reports take one date range in the project's time zone, by hour (event
    // segmentation only), day, week or month, and `is` and `is not` filters
    // on user properties, or on event properties (event segmentation only), ANDed.
    capabilities: {
        filters: {
            operators: {
                string: AMPLITUDE_PROPERTY_FILTERS,
                number: AMPLITUDE_NUMBER_FILTERS,
                date: AMPLITUDE_DATE_FILTERS,
            },
            multipleValues: true,
            or: false,
            nestedGroups: false,
        },
        metricFilters: false,
        dates: {
            rangeRequired: true,
            operators: AMPLITUDE_DATE_FILTERS,
            grains: [
                TimeFrames.HOUR,
                TimeFrames.DAY,
                TimeFrames.WEEK,
                TimeFrames.MONTH,
            ],
            timezone: 'fixed',
        },
        pushdown: REPORTS_PUSHDOWN,
    },
    limits: {
        callsPerQuery: AMPLITUDE_CALLS_PER_QUERY,
        timeoutMs: 60_000,
        maxRows: AMPLITUDE_MAX_QUERY_ROWS,
        // Amplitude limits the cost of the queries running at once per project
        // (a 61-day segmentation costs 600, and four of them were refused) and
        // their cost per hour (days × conditions × query type). One call at a
        // time stays under the first and leaves room for other clients.
        concurrentCalls: 1,
        callsPerSecond: null,
        buckets: [
            {
                id: 'minute',
                label: 'per minute',
                windowMs: 60_000,
                capacity: 60,
            },
            {
                id: 'hour',
                label: 'per hour',
                windowMs: 3_600_000,
                capacity: 1_000,
            },
        ],
        note: 'Amplitude limits query cost, not calls: 108,000 an hour, where one query costs days × conditions × a per-report factor, at least 10.',
        cardNote:
            'Amplitude limits query cost, not requests, so a request limit reduces use but does not cap cost.',
    },
};
