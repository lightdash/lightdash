import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    type LiveCatalogTable,
} from '../../sdk';

/** Search takes a list of values per key, so "is" and "is not" take several. */
export const SENTRY_VALUE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

/** Projects and environments are request parameters, which only include. */
export const SENTRY_SCOPE_FILTERS = [FilterOperator.EQUALS];

// Search matches part of a text with wildcards
export const SENTRY_TEXT_FILTERS = [
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
];

export const SENTRY_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

export const SENTRY_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    // Open-ended: the missing side is today or the first day Sentry keeps
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

export const SENTRY_TABLES: LiveCatalogTable[] = [
    {
        name: 'errors',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: SENTRY_DATE_FILTERS,
            }),
            column({
                vendorKey: 'project',
                type: DimensionType.STRING,
                filterOperators: SENTRY_SCOPE_FILTERS,
            }),
            column({
                vendorKey: 'release',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'environment',
                type: DimensionType.STRING,
                filterOperators: SENTRY_SCOPE_FILTERS,
            }),
            column({
                vendorKey: 'level',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'issue',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'title',
                type: DimensionType.STRING,
                filterOperators: SENTRY_TEXT_FILTERS,
            }),
            column({
                vendorKey: 'error_type',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'unhandled',
                type: DimensionType.BOOLEAN,
                filterOperators: SENTRY_BOOLEAN_FILTERS,
            }),
            column({
                vendorKey: 'platform',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'os_name',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'device_family',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            // count(): each event is counted in one group, so groups add up
            // (docs.sentry.io/product/explore/discover-queries/query-builder/#aggregate-functions)
            column({
                vendorKey: 'events',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
            // count_unique(issue): an issue with events in two groups is counted
            // in each, so groups don't add up
            column({
                vendorKey: 'issues',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: NON_ADDITIVE,
            }),
            // count_unique(user): a distinct count, so groups don't add up
            column({
                vendorKey: 'users_affected',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: NON_ADDITIVE,
            }),
        ],
    },
    {
        name: 'issues',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'short_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'title',
                type: DimensionType.STRING,
                filterOperators: SENTRY_TEXT_FILTERS,
            }),
            column({
                vendorKey: 'level',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'status',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'substatus',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'priority',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'project',
                type: DimensionType.STRING,
                filterOperators: SENTRY_SCOPE_FILTERS,
            }),
            column({
                vendorKey: 'environment',
                type: DimensionType.STRING,
                filterOperators: SENTRY_SCOPE_FILTERS,
            }),
            column({
                vendorKey: 'release',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'platform',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'category',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'unhandled',
                type: DimensionType.BOOLEAN,
                filterOperators: SENTRY_BOOLEAN_FILTERS,
            }),
            column({
                vendorKey: 'first_seen',
                type: DimensionType.DATE,
                filterOperators: SENTRY_DATE_FILTERS,
            }),
            column({
                vendorKey: 'last_seen',
                type: DimensionType.DATE,
                filterOperators: SENTRY_DATE_FILTERS,
            }),
            column({
                vendorKey: 'events',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'users',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'url',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
        ],
    },
    {
        name: 'sessions',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [
            {
                columns: ['crash_free_sessions', 'crash_free_users'],
                with: ['session_status'],
                reason: 'Sentry works out a crash-free rate from every session status, so it has no rate for one status. To count each status, select Sessions.',
                selectedOnly: true,
            },
            {
                columns: ['session_status'],
                with: ['release', 'project', 'environment'],
                reason: 'Sentry does not say when it cuts short a list of sessions by status and by another field, so the result could be incomplete. Filter Release, Project or Environment instead.',
                selectedOnly: true,
            },
        ],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: SENTRY_DATE_FILTERS,
            }),
            column({
                vendorKey: 'project',
                type: DimensionType.STRING,
                filterOperators: SENTRY_SCOPE_FILTERS,
            }),
            column({
                vendorKey: 'release',
                type: DimensionType.STRING,
                filterOperators: SENTRY_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'environment',
                type: DimensionType.STRING,
                filterOperators: SENTRY_SCOPE_FILTERS,
            }),
            column({
                vendorKey: 'session_status',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            // sum(session): each session is counted in one group, so groups add
            // up (docs.sentry.io/api/releases/retrieve-release-health-session-statistics/)
            column({
                vendorKey: 'sessions',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
            // count_unique(user): a user with sessions in two groups is counted
            // in each, so groups don't add up
            column({
                vendorKey: 'users',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: NON_ADDITIVE,
            }),
            // crash_free_rate(session): a rate Sentry works out over the group's
            // sessions; its parts are not read, so it can't be re-derived
            column({
                vendorKey: 'crash_free_sessions',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: NON_ADDITIVE,
            }),
            // crash_free_rate(user): a rate over distinct users, which don't add
            // up across groups
            column({
                vendorKey: 'crash_free_users',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: NON_ADDITIVE,
            }),
        ],
    },
];

export const sentryCatalog = defineLiveCatalog<ApiConnectorType.SENTRY>({
    kind: 'reports',
    tables: SENTRY_TABLES,
});
