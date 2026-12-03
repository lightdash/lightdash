import { ApiConnectorType } from '@lightdash/common';
import {
    ALL_PUSHDOWN_REFUSED,
    getIsoDateInTimeZone,
    type LiveQuery,
} from '../../sdk';
import {
    STATSIG_CALLS_PER_QUERY,
    STATSIG_MAX_QUERY_ROWS,
    STATSIG_PAGE_SIZE,
    toStatsigError,
} from './api';
import { STATSIG_DATE_FILTERS, STATSIG_VALUE_FILTERS } from './catalog';
import { compileStatsigQuery } from './compile';
import {
    runStatsigQuery,
    statsigRequestSchema,
    type StatsigRequest,
} from './run';

export const statsigQuery: LiveQuery<ApiConnectorType.STATSIG, StatsigRequest> =
    {
        request: statsigRequestSchema,
        compile: ({ explore, metricQuery, now }) =>
            compileStatsigQuery({
                explore,
                metricQuery,
                today: getIsoDateInTimeZone(now, 'UTC'),
            }),
        run: runStatsigQuery,
        toError: (response) => toStatsigError(response),
        // Statsig's list and value filters are query parameters, ANDed, one
        // value each but the experiment IDs. Metric values are read over one
        // range of UTC days.
        capabilities: {
            filters: {
                operators: {
                    string: STATSIG_VALUE_FILTERS,
                    date: STATSIG_DATE_FILTERS,
                },
                multipleValues: true,
                or: false,
                nestedGroups: false,
            },
            metricFilters: false,
            dates: {
                rangeRequired: true,
                operators: STATSIG_DATE_FILTERS,
                grains: [],
                timezone: 'fixed',
            },
            pushdown: ALL_PUSHDOWN_REFUSED,
        },
        limits: {
            callsPerQuery: STATSIG_CALLS_PER_QUERY,
            timeoutMs: 30_000,
            maxRows: STATSIG_MAX_QUERY_ROWS,
            pageSize: STATSIG_PAGE_SIZE,
            concurrentCalls: 4,
            callsPerSecond: 5,
            buckets: [
                {
                    id: 'ten_seconds',
                    label: 'per 10 seconds',
                    windowMs: 10_000,
                    capacity: 50,
                },
                {
                    id: 'fifteen_minutes',
                    label: 'per 15 minutes',
                    windowMs: 900_000,
                    capacity: 450,
                },
            ],
            note: "Statsig's Console API spec gives about 100 calls per 10 seconds and 900 per 15 minutes per project, shared by its keys, and counts refused calls. These limits take half, so the project's other tools keep their share.",
        },
    };
