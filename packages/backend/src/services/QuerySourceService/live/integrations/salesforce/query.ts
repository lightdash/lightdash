import { ApiConnectorType, TimeFrames } from '@lightdash/common';
import {
    ALL_PUSHDOWN_REFUSED,
    getIsoDateInTimeZone,
    type LiveQuery,
} from '../../sdk';
import {
    SALESFORCE_MAX_CALLS,
    SALESFORCE_MAX_RECORD_ROWS,
    toSalesforceError,
} from './api';
import {
    SALESFORCE_BOOLEAN_FILTERS,
    SALESFORCE_DATE_FILTERS,
    SALESFORCE_METRIC_FILTERS,
    SALESFORCE_NUMBER_FILTERS,
    SALESFORCE_TEXT_FILTERS,
} from './catalog';
import { compileSalesforceQuery } from './compile';
import { runSalesforceQuery } from './run';
import {
    parseSalesforceExpression,
    salesforceRequestSchema,
    type SalesforceRequest,
} from './soql';

export const salesforceQuery: LiveQuery<
    ApiConnectorType.SALESFORCE,
    SalesforceRequest
> = {
    request: salesforceRequestSchema,
    compile: ({ explore, metricQuery, now }) =>
        compileSalesforceQuery({
            explore,
            metricQuery,
            today: getIsoDateInTimeZone(now, 'UTC'),
        }),
    run: runSalesforceQuery,
    toError: toSalesforceError,
    // SOQL answers the whole query or it refuses: no local step
    wholeQuery: true,
    // A YAML field in SOQL is the field, date grain or total the request reads
    nativeFields: {
        as: 'apiName',
        check: (sql) =>
            parseSalesforceExpression(sql.trim())
                ? undefined
                : 'SOQL fields are a field (Amount, Account.Name), a date function of one (CALENDAR_MONTH(CloseDate)) or a total of one (SUM(Amount))',
    },
    // SOQL takes any AND/OR tree in WHERE and HAVING. Dates group by UTC
    // calendar periods.
    capabilities: {
        filters: {
            operators: {
                string: SALESFORCE_TEXT_FILTERS,
                number: SALESFORCE_NUMBER_FILTERS,
                boolean: SALESFORCE_BOOLEAN_FILTERS,
                date: SALESFORCE_DATE_FILTERS,
                timestamp: SALESFORCE_DATE_FILTERS,
                metric: SALESFORCE_METRIC_FILTERS,
            },
            multipleValues: true,
            or: true,
            nestedGroups: true,
        },
        metricFilters: true,
        dates: {
            rangeRequired: false,
            operators: SALESFORCE_DATE_FILTERS,
            grains: [
                TimeFrames.DAY,
                TimeFrames.MONTH,
                TimeFrames.QUARTER,
                TimeFrames.YEAR,
            ],
            timezone: 'fixed',
        },
        pushdown: ALL_PUSHDOWN_REFUSED,
    },
    limits: {
        callsPerQuery: SALESFORCE_MAX_CALLS,
        timeoutMs: 60_000,
        maxRows: SALESFORCE_MAX_RECORD_ROWS,
        // Every call counts against the org's API calls per 24 hours (15,000 on
        // Developer Edition, 100,000 and up on paid editions), which its other
        // apps share. 500 an hour keeps one source under the smallest daily limit.
        concurrentCalls: 2,
        callsPerSecond: null,
        buckets: [
            {
                id: 'hour',
                label: 'per hour',
                windowMs: 3_600_000,
                capacity: 500,
            },
            {
                id: 'day',
                label: 'per day',
                windowMs: 86_400_000,
                capacity: 2_000,
            },
        ],
        note: "The org's daily API allowance is shared with its other apps.",
    },
    // SOQL's: `=` and LIKE ignore case, so Salesforce explores declare
    // case-insensitive filters; NULLs sort first, so the compile writes
    // NULLS LAST; there is no division and no week grain
    semantics: {
        stringEquality: 'case_insensitive',
        divisionByZero: null,
        integerDivision: null,
        countDistinct: 'exact',
        weekStart: null,
        nullOrder: { ascending: 'first', descending: 'first' },
    },
};
