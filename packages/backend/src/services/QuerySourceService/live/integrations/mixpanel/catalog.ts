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

export const MIXPANEL_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

/** Property filters, written into Mixpanel's `where` expression. */
export const MIXPANEL_PROPERTY_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

/** An event name, or a saved funnel's id. */
export const MIXPANEL_EVENT_FILTERS = [FilterOperator.EQUALS];

export const MIXPANEL_NUMBER_FILTERS = [FilterOperator.EQUALS];

const valueColumn = (vendorKey: string, regroup = NON_ADDITIVE) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/** What Mixpanel's Query API offers: one table per report. */
export const MIXPANEL_TABLES: LiveCatalogTable[] = [
    // The project's event names (/api/query/events/names): its most common
    // events of the last 31 days, the exact names the Events explore
    // filters on.
    {
        name: 'event_names',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'event',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
        ],
    },
    // Today's top events (/api/query/events/top), as Mixpanel ranks them.
    {
        name: 'top_events',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'event',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            valueColumn('event_count', ADDITIVE),
            valueColumn('percent_change'),
        ],
    },
    // Segmentation (/api/query/segmentation): one event per call, counted
    // per day or month and split by one property. Totals add up across
    // days and property values; uniques count each user once per row, so
    // they don't.
    {
        name: 'events',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: MIXPANEL_DATE_FILTERS,
                grain: { column: 'date', grain: TimeFrames.DAY },
            }),
            column({
                vendorKey: 'month',
                type: DimensionType.DATE,
                filterOperators: [],
                grain: { column: 'date', grain: TimeFrames.MONTH },
            }),
            column({
                vendorKey: 'event',
                type: DimensionType.STRING,
                filterOperators: MIXPANEL_EVENT_FILTERS,
            }),
            ...[
                'country',
                'region',
                'city',
                'browser',
                'os',
                'device',
                'library',
                'referring_domain',
                'utm_source',
                'utm_medium',
                'utm_campaign',
            ].map((vendorKey) =>
                column({
                    vendorKey,
                    type: DimensionType.STRING,
                    filterOperators: MIXPANEL_PROPERTY_FILTERS,
                }),
            ),
            valueColumn('event_count', ADDITIVE),
            valueColumn('unique_users'),
            valueColumn('events_per_user'),
        ],
    },
    // Saved funnels (/api/query/funnels). Mixpanel computes each step's
    // users and conversion over the date range; nothing is summed here.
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
                filterOperators: MIXPANEL_DATE_FILTERS,
            }),
            column({
                vendorKey: 'funnel_id',
                type: DimensionType.NUMBER,
                filterOperators: MIXPANEL_NUMBER_FILTERS,
            }),
            column({
                vendorKey: 'step_number',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'step_event',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            valueColumn('users'),
            valueColumn('conversion_rate'),
            valueColumn('step_conversion_rate'),
            valueColumn('average_time_to_convert_seconds'),
        ],
    },
    // Retention (/api/query/retention). Mixpanel counts each cohort's
    // returning users per period after it started; nothing is summed here.
    {
        name: 'retention',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: MIXPANEL_DATE_FILTERS,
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
            // The periods after start, at the grain the cohort date sets
            column({
                vendorKey: 'period',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'start_event',
                type: DimensionType.STRING,
                filterOperators: MIXPANEL_EVENT_FILTERS,
            }),
            column({
                vendorKey: 'return_event',
                type: DimensionType.STRING,
                filterOperators: MIXPANEL_EVENT_FILTERS,
            }),
            valueColumn('retained_users'),
            valueColumn('cohort_users'),
            valueColumn(
                'retention_rate',
                ratio('retained_users', 'cohort_users'),
            ),
        ],
    },
];

export const mixpanelCatalog = defineLiveCatalog<ApiConnectorType.MIXPANEL>({
    kind: 'reports',
    tables: MIXPANEL_TABLES,
});
