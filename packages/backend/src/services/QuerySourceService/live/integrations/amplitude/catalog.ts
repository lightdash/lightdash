import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    TimeFrames,
} from '@lightdash/common';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    ratio,
    type LiveCatalogTable,
} from '../../sdk';

export const AMPLITUDE_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
];

/** Segment filters on a property: Amplitude's `is` and `is not`. */
export const AMPLITUDE_PROPERTY_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

/** An event name, or the ordered steps of a funnel. */
export const AMPLITUDE_EVENT_FILTERS = [FilterOperator.EQUALS];

export const AMPLITUDE_NUMBER_FILTERS = [FilterOperator.EQUALS];

/** The day a report reads, and the week and month Amplitude groups it into. */
const DATE_COLUMNS = [
    column({
        vendorKey: 'date',
        type: DimensionType.DATE,
        filterOperators: AMPLITUDE_DATE_FILTERS,
        grain: { column: 'date', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'date', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'date', grain: TimeFrames.MONTH },
    }),
];

/** The user properties a report segments by, one at a time. */
const USER_PROPERTY_COLUMNS = [
    'country',
    'region',
    'city',
    'platform',
    'os',
    'device_type',
    'language',
    'version',
].map((vendorKey) =>
    column({
        vendorKey,
        type: DimensionType.STRING,
        filterOperators: AMPLITUDE_PROPERTY_FILTERS,
    }),
);

const valueColumn = (vendorKey: string, regroup = NON_ADDITIVE) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/** What Amplitude's Dashboard REST API offers: one table per chart type. */
export const AMPLITUDE_TABLES: LiveCatalogTable[] = [
    // Event segmentation (/api/2/events/segmentation). Totals add up
    // across days and property values; uniques count each user once per
    // row, so they don't.
    {
        name: 'events',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            ...DATE_COLUMNS,
            column({
                vendorKey: 'event_type',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            ...USER_PROPERTY_COLUMNS,
            valueColumn('event_count', ADDITIVE),
            valueColumn('unique_users'),
            valueColumn(
                'events_per_user',
                ratio('event_count', 'unique_users'),
            ),
            valueColumn('percent_of_active_users'),
        ],
    },
    // Active and new users (/api/2/users). A user is new once, so new
    // users add up; active users are counted once per period and don't.
    {
        name: 'users',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            ...DATE_COLUMNS,
            ...USER_PROPERTY_COLUMNS,
            valueColumn('active_users'),
            valueColumn('new_users', ADDITIVE),
        ],
    },
    // Funnels (/api/2/funnels). Amplitude computes each step's users and
    // conversion; nothing is summed here.
    {
        name: 'funnel',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: AMPLITUDE_DATE_FILTERS,
            }),
            column({
                vendorKey: 'step_number',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'step_event',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            column({
                vendorKey: 'conversion_window_days',
                type: DimensionType.NUMBER,
                filterOperators: AMPLITUDE_NUMBER_FILTERS,
            }),
            ...USER_PROPERTY_COLUMNS,
            valueColumn('users'),
            valueColumn('conversion_rate'),
            valueColumn('step_conversion_rate'),
            valueColumn('average_time_to_convert_seconds'),
        ],
    },
    // Retention (/api/2/retention). Amplitude counts each cohort's
    // returning users per period after it started; nothing is summed here.
    {
        name: 'retention',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            ...DATE_COLUMNS,
            // The periods after start, at the grain the cohort date sets
            column({
                vendorKey: 'period',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'start_event',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            column({
                vendorKey: 'return_event',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            valueColumn('retained_users'),
            valueColumn('cohort_users'),
            valueColumn(
                'retention_rate',
                ratio('retained_users', 'cohort_users'),
            ),
        ],
    },
    // Sessions (/api/2/sessions/average and /api/2/sessions/peruser), per day.
    {
        name: 'sessions',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            DATE_COLUMNS[0],
            valueColumn('average_session_length_seconds'),
            valueColumn('sessions_per_user'),
        ],
    },
];

export const amplitudeCatalog = defineLiveCatalog<ApiConnectorType.AMPLITUDE>({
    kind: 'reports',
    tables: AMPLITUDE_TABLES,
});
