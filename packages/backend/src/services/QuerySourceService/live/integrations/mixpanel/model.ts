import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    MetricType,
    TimeFrames,
} from '@lightdash/common';
import {
    ADDITIVE,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    NON_ADDITIVE,
    ratio,
    type LiveCatalog,
    type LiveDefaultModel,
    type LiveModel,
} from '../../sdk';
import { MIXPANEL_MAX_RETENTION_PERIODS } from './api';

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

const EVENT_NAME_HINT =
    'Event names are case-sensitive and must match Mixpanel exactly, often Title Case with spaces ("Signed Up", not signed_up or sign_up). Field value search cannot list them: query the Event names explore for the exact names first, rather than guessing or asking the user. Mixpanel returns zeros, not an error, for a name that does not exist, so if every date is 0 check the name before saying there is no data.';

const valueColumn = (vendorKey: string, regroup = NON_ADDITIVE) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/** What Mixpanel's Query API offers: one table per report. */
export const MIXPANEL_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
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
    ],
};

const MIXPANEL_EVENT_NAMES_MODEL: LiveDefaultModel = {
    name: 'event_names',
    table: 'event_names',
    label: 'Event names',
    description:
        'The names of the most common events in one Mixpanel project over the last 31 days, exactly as they are tracked.',
    aiHint: 'Read this first to get the exact event names to filter the Events and Retention explores on. Takes no filters and always reads the last 31 days; an event not fired in that time is not listed.',
    dimensions: [
        {
            column: 'event',
            label: 'Event',
            description: 'Name of the event, as tracked in Mixpanel.',
        },
    ],
    metrics: [],
};

const MIXPANEL_TOP_EVENTS_MODEL: LiveDefaultModel = {
    name: 'top_events',
    table: 'top_events',
    label: 'Top events today',
    description:
        "Today's most common events in one Mixpanel project, with their count so far and the change from yesterday.",
    aiHint: 'Always reads today in the project time zone and takes no filters; for other days use the Events explore.',
    dimensions: [
        {
            column: 'event',
            label: 'Event',
            description: 'Name of the event, as tracked in Mixpanel.',
        },
    ],
    metrics: [
        {
            column: 'event_count',
            label: 'Event count today',
            type: MetricType.SUM,
            description:
                'Number of times the event was triggered today so far.',
        },
        {
            column: 'percent_change',
            label: 'Change from yesterday',
            type: MetricType.NUMBER,
            description:
                "Change from yesterday's count, as Mixpanel normalizes it.",
            format: '0.00%',
        },
    ],
};

const MIXPANEL_EVENTS_MODEL: LiveDefaultModel = {
    name: 'events',
    table: 'events',
    label: 'Events',
    description:
        'Event counts and unique users per event in one Mixpanel project, by day or month and one event property.',
    aiHint: `Required: filter Event (equals) to 1 to 3 event names; Mixpanel reads one event per call. ${EVENT_NAME_HINT} Without a Date filter the query reads the last 30 days, and "before" a date reads the 30 days up to it (or up to today). Group by at most one event property (Country, Region, City, Browser, OS, Device, Library, Referring domain, UTM source, UTM medium, UTM campaign); split by a property, values with no events on a date are left out. Unique users and Events per user are not additive: never sum rows across dates or properties; query a coarser date grain or no date instead.`,
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the event, in the project time zone.',
            aiHint: 'Without a date filter the query reads the last 30 days; "before" a date reads the 30 days up to it, or up to today.',
        },
        {
            name: 'date_month',
            column: 'month',
            label: 'Date month',
            description:
                'Month of the event, shown as its first day in the project time zone.',
            aiHint: 'Filter Date, not this field, to choose the months. Mixpanel groups the months itself.',
        },
        {
            column: 'event',
            label: 'Event',
            description: 'Name of the event, as tracked in Mixpanel.',
            aiHint: `Required: filter it (equals) to the events to count, 1 to 3 names. ${EVENT_NAME_HINT}`,
        },
        ...[
            {
                column: 'country',
                label: 'Country',
                description:
                    'Country code of the user, as Mixpanel resolves it from the IP address.',
            },
            {
                column: 'region',
                label: 'Region',
                description: 'Region or state of the user.',
            },
            { column: 'city', label: 'City', description: 'City of the user.' },
            {
                column: 'browser',
                label: 'Browser',
                description: 'Browser, such as Chrome or Safari.',
            },
            {
                column: 'os',
                label: 'OS',
                description:
                    'Operating system, such as Mac OS X, iOS or Android.',
            },
            {
                column: 'device',
                label: 'Device',
                description: 'Device, such as iPhone or Android.',
            },
            {
                column: 'library',
                label: 'Library',
                description:
                    'Mixpanel library that sent the event, such as web, iphone or python.',
            },
            {
                column: 'referring_domain',
                label: 'Referring domain',
                description:
                    'Domain of the page that linked to the current page.',
            },
            {
                column: 'utm_source',
                label: 'UTM source',
                description: 'utm_source of the URL the user landed on.',
            },
            {
                column: 'utm_medium',
                label: 'UTM medium',
                description: 'utm_medium of the URL the user landed on.',
            },
            {
                column: 'utm_campaign',
                label: 'UTM campaign',
                description: 'utm_campaign of the URL the user landed on.',
            },
        ].map((field) => ({ ...field, groups: ['Event properties'] })),
    ],
    metrics: [
        {
            column: 'event_count',
            label: 'Event count',
            type: MetricType.SUM,
            description:
                'Number of times the event was triggered (Mixpanel\'s "general").',
        },
        {
            column: 'unique_users',
            label: 'Unique users',
            type: MetricType.NUMBER,
            description:
                'Number of distinct users who triggered the event at least once in the period (Mixpanel\'s "unique").',
            aiHint: 'Not additive: never sum rows across dates or property values; choose a coarser date grain instead.',
        },
        {
            column: 'events_per_user',
            label: 'Events per user',
            type: MetricType.NUMBER,
            description:
                'Average number of times each user triggered the event in the period (Mixpanel\'s "average").',
            aiHint: 'Not additive: never sum rows across dates or property values; choose a coarser date grain instead.',
            format: '0.00',
        },
    ],
};

const MIXPANEL_FUNNEL_MODEL: LiveDefaultModel = {
    name: 'funnel',
    table: 'funnel',
    label: 'Funnel',
    description:
        'A funnel saved in Mixpanel: users who did each step in order over the date range, and how many converted.',
    aiHint: 'Required: filter Funnel ID (equals) to one saved funnel, the number in the funnel report URL. Group by Step number and Step event, not by date; Date is a filter only, and without it the query reads the last 30 days. Property filters are not supported.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day users entered the funnel.',
            aiHint: 'Filter only, never a dimension. Without a filter the query reads the last 30 days.',
        },
        {
            column: 'funnel_id',
            label: 'Funnel ID',
            description:
                'ID of the saved funnel. Its steps and conversion window come from the funnel as saved in Mixpanel.',
            aiHint: 'Filter only (equals, one ID), never a dimension.',
        },
        {
            column: 'step_number',
            label: 'Step number',
            description: 'Position of the step in the funnel, from 1.',
        },
        {
            column: 'step_event',
            label: 'Step event',
            description: 'Event or custom event of the step, as labelled.',
        },
    ],
    metrics: [
        {
            column: 'users',
            label: 'Users',
            type: MetricType.NUMBER,
            description:
                'Users who reached the step, having done every step before it in order.',
        },
        {
            column: 'conversion_rate',
            label: 'Conversion from first step',
            type: MetricType.NUMBER,
            description:
                'Users at the step divided by users at the first step.',
            format: '0.00%',
        },
        {
            column: 'step_conversion_rate',
            label: 'Conversion from previous step',
            type: MetricType.NUMBER,
            description:
                'Users at the step divided by users at the step before.',
            format: '0.00%',
        },
        {
            column: 'average_time_to_convert_seconds',
            label: 'Average time to step (seconds)',
            type: MetricType.NUMBER,
            description:
                'Average seconds from the previous step to this one, for users who reached it.',
            format: '#,##0',
        },
    ],
};

const MIXPANEL_RETENTION_MODEL: LiveDefaultModel = {
    name: 'retention',
    table: 'retention',
    label: 'Retention',
    description:
        'Of the users in each cohort, how many came back in each later day, week or month, as Mixpanel computes it.',
    aiHint: `Required: add one cohort grain (Cohort, Cohort week or Cohort month) and the matching Days, Weeks or Months after start. Filter Start event (equals) to put users in a cohort the first time they did it; without it a cohort is everyone who did the return event that period. Without Return event any event counts as coming back. Without a Cohort filter the query reads the last 30 days. Lightdash reads at most ${MIXPANEL_MAX_RETENTION_PERIODS.day} days, 52 weeks or 24 months after start.`,
    dimensions: [
        {
            name: 'cohort',
            column: 'date',
            label: 'Cohort',
            description: 'Day the cohort started, in the project time zone.',
            aiHint: 'Filter it to choose the cohorts; without a filter the query reads the last 30 days.',
        },
        {
            name: 'cohort_week',
            column: 'week',
            label: 'Cohort week',
            description: 'Week the cohort started, shown as its first day.',
            aiHint: 'Filter Cohort, not this field, to choose the cohorts. Mixpanel starts each week itself.',
        },
        {
            name: 'cohort_month',
            column: 'month',
            label: 'Cohort month',
            description: 'Month the cohort started, shown as its first day.',
            aiHint: 'Filter Cohort, not this field, to choose the cohorts. Mixpanel starts each month itself.',
        },
        {
            name: 'days_after',
            column: 'period',
            label: 'Days after start',
            description:
                'Days after the cohort started; 0 counts users who came back less than one day after joining the cohort.',
            aiHint: `Pick it with the Cohort grain. Lightdash reads at most ${MIXPANEL_MAX_RETENTION_PERIODS.day} days after start.`,
            groups: ['Retention period'],
        },
        {
            name: 'weeks_after',
            column: 'period',
            label: 'Weeks after start',
            description:
                'Weeks after the cohort started; 0 counts users who came back less than one week after joining the cohort.',
            aiHint: `Pick it with the Cohort week grain. Lightdash reads at most ${MIXPANEL_MAX_RETENTION_PERIODS.week} weeks after start.`,
            groups: ['Retention period'],
        },
        {
            name: 'months_after',
            column: 'period',
            label: 'Months after start',
            description:
                'Months after the cohort started; 0 counts users who came back less than one month after joining the cohort.',
            aiHint: `Pick it with the Cohort month grain. Lightdash reads at most ${MIXPANEL_MAX_RETENTION_PERIODS.month} months after start.`,
            groups: ['Retention period'],
        },
        {
            column: 'start_event',
            label: 'Start event',
            description:
                'Event that puts users in a cohort, the first time they do it.',
            aiHint: `Filter only (equals, one event). Without it a cohort is everyone who did the return event in the period. ${EVENT_NAME_HINT}`,
        },
        {
            column: 'return_event',
            label: 'Return event',
            description: 'Event that counts as coming back.',
            aiHint: `Filter only (equals, one event). Without it any event counts. ${EVENT_NAME_HINT}`,
        },
    ],
    metrics: [
        {
            column: 'retained_users',
            label: 'Retained users',
            type: MetricType.NUMBER,
            description:
                'Users of the cohort who did the return event in the period.',
        },
        {
            column: 'cohort_users',
            label: 'Cohort users',
            type: MetricType.NUMBER,
            description: 'Users in the cohort.',
        },
        {
            column: 'retention_rate',
            label: 'Retention rate',
            type: MetricType.NUMBER,
            description: 'Retained users divided by cohort users.',
            format: '0.00%',
        },
    ],
};

/** The default models over the catalog's tables, one each. */
export const MIXPANEL_MODELS = [
    MIXPANEL_EVENT_NAMES_MODEL,
    MIXPANEL_TOP_EVENTS_MODEL,
    MIXPANEL_EVENTS_MODEL,
    MIXPANEL_FUNNEL_MODEL,
    MIXPANEL_RETENTION_MODEL,
] as const;

export const MIXPANEL_EXPLORES = buildLiveExploreDefinitions(
    MIXPANEL_CATALOG,
    MIXPANEL_MODELS,
);

export const [
    MIXPANEL_EVENT_NAMES_EXPLORE,
    MIXPANEL_TOP_EVENTS_EXPLORE,
    MIXPANEL_EVENTS_EXPLORE,
    MIXPANEL_FUNNEL_EXPLORE,
    MIXPANEL_RETENTION_EXPLORE,
] = MIXPANEL_EXPLORES;

export const mixpanelModel: LiveModel<ApiConnectorType.MIXPANEL> =
    defineLiveCatalogModel({
        catalog: MIXPANEL_CATALOG,
        models: MIXPANEL_MODELS,
    });
