import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModelDimension,
    type LiveModels,
} from '../../sdk';
import {
    AMPLITUDE_INTERVALS,
    AMPLITUDE_MAX_HOURLY_DAYS,
    toAmplitudeEventProperty,
} from './api';
import {
    AMPLITUDE_EVENT_PROPERTY_TYPE,
    AMPLITUDE_TABLES,
    AMPLITUDE_USER_PROPERTY_TYPE,
} from './catalog';

const DATE_WEEK_DIMENSION: LiveModelDimension = {
    name: 'date_week',
    column: 'week',
    label: 'Date week',
    description:
        "Week of the activity, shown as its first day in the project time zone. Weeks start on the day Amplitude's project settings use.",
    aiHint: `Filter Date, not this field, to choose the weeks. Amplitude groups the weeks itself (interval ${AMPLITUDE_INTERVALS.week}).`,
};

const DATE_MONTH_DIMENSION: LiveModelDimension = {
    name: 'date_month',
    column: 'month',
    label: 'Date month',
    description:
        'Month of the activity, shown as its first day in the project time zone.',
    aiHint: `Filter Date, not this field, to choose the months. Amplitude groups the months itself (interval ${AMPLITUDE_INTERVALS.month}).`,
};

const DATE_HOUR_DIMENSION: LiveModelDimension = {
    name: 'date_hour',
    column: 'hour',
    label: 'Date hour',
    description:
        'Hour of the events, shown as its start in the project time zone.',
    aiHint: `Filter Date, not this field, to choose the hours: Amplitude reads at most ${AMPLITUDE_MAX_HOURLY_DAYS} days by hour. Amplitude groups the hours itself (interval ${AMPLITUDE_INTERVALS.hour}).`,
};

const USER_PROPERTY_DIMENSIONS: LiveModelDimension[] = [
    {
        column: 'country',
        label: 'Country',
        description:
            'Country of the user, as Amplitude resolves it from location data.',
    },
    {
        column: 'region',
        label: 'Region',
        description: 'Region or state of the user.',
    },
    { column: 'city', label: 'City', description: 'City of the user.' },
    {
        column: 'platform',
        label: 'Platform',
        description: 'Platform the user was on, such as Web, iOS or Android.',
    },
    {
        column: 'os',
        label: 'OS',
        description: "Operating system and version of the user's device.",
    },
    {
        column: 'device_type',
        label: 'Device type',
        description: 'Device model, such as Apple iPhone.',
    },
    {
        column: 'language',
        label: 'Language',
        description: "Language the user's device or browser is set to.",
    },
    {
        column: 'version',
        label: 'App version',
        description: 'Version of the app the user was on.',
    },
].map((field) => ({ ...field, groups: ['User properties'] }));

const AMPLITUDE_EVENTS_MODEL: LiveDefaultModel = {
    name: 'events',
    table: 'events',
    label: 'Events',
    description:
        'Event counts and unique users per event in one Amplitude project, by hour, day, week or month.',
    aiHint: 'Without a Date filter the query reads the last 30 days. Date hour reads at most 7 days: filter Date to a week or less. Filter Event (equals) to choose up to 10 events; without it every event is counted together in one row per period. Lightdash groups by one property at a time: pick at most one user property (Country, Platform, or a custom one in User properties) or event property (in Event properties) as a dimension. An event property filter or dimension applies to every selected event: events without the property drop out of an equals filter and count as (none) when grouped. Unique users, Events per user and Share of active users are not additive: never sum rows across dates; query a coarser date grain instead.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the events, in the project time zone.',
            aiHint: 'Without a date filter the query reads the last 30 days.',
        },
        DATE_WEEK_DIMENSION,
        DATE_MONTH_DIMENSION,
        DATE_HOUR_DIMENSION,
        {
            column: 'event_type',
            label: 'Event',
            description: 'Name of the event, as tracked in Amplitude.',
            aiHint: "Filter it (equals) to choose up to 10 events. Without a filter the row counts every event together, not per event. Names are case-sensitive raw event names as tracked, not display names: search this field's values for the project's event names, and don't guess other casings.",
        },
        ...USER_PROPERTY_DIMENSIONS,
    ],
    metrics: [
        {
            column: 'event_count',
            label: 'Event count',
            type: MetricType.SUM,
            description:
                'Number of times the event was triggered (Amplitude\'s "totals").',
        },
        {
            column: 'unique_users',
            label: 'Unique users',
            type: MetricType.NUMBER,
            description:
                'Number of distinct users who triggered the event at least once in the period (Amplitude\'s "uniques").',
            aiHint: 'Not additive: never sum rows across dates or properties; choose a coarser date grain instead.',
        },
        {
            column: 'events_per_user',
            label: 'Events per user',
            type: MetricType.NUMBER,
            description:
                'Average number of times each user triggered the event in the period (Amplitude\'s "average").',
            aiHint: 'Not additive; never sum or average rows.',
            format: '0.00',
        },
        {
            column: 'percent_of_active_users',
            label: 'Share of active users',
            type: MetricType.NUMBER,
            description:
                'Users who triggered the event as a share of all active users in the period (Amplitude\'s "% DAU").',
            aiHint: 'Not additive; never sum or average rows.',
            format: '0.00%',
        },
    ],
};

const AMPLITUDE_USERS_MODEL: LiveDefaultModel = {
    name: 'users',
    table: 'users',
    label: 'Active users',
    description:
        'Active and new users in one Amplitude project, by day, week or month.',
    aiHint: 'Without a Date filter the query reads the last 30 days. Lightdash groups by one user property at a time: pick at most one user property (Country, Platform, or a custom one in User properties) as a dimension. Active users is not additive across dates: never sum days into a week or month; use the week or month dimension instead. New users is additive.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the activity, in the project time zone.',
            aiHint: 'Without a date filter the query reads the last 30 days.',
        },
        DATE_WEEK_DIMENSION,
        DATE_MONTH_DIMENSION,
        ...USER_PROPERTY_DIMENSIONS,
    ],
    metrics: [
        {
            column: 'active_users',
            label: 'Active users',
            type: MetricType.NUMBER,
            description:
                'Number of distinct users who triggered at least one active event in the period.',
            aiHint: 'Not additive: never sum rows; choose a coarser date grain instead.',
        },
        {
            column: 'new_users',
            label: 'New users',
            type: MetricType.SUM,
            description:
                'Number of users whose first event in the project was in the period.',
        },
    ],
};

const AMPLITUDE_FUNNEL_MODEL: LiveDefaultModel = {
    name: 'funnel',
    table: 'funnel',
    label: 'Funnel',
    description:
        'A conversion funnel in one Amplitude project: how many users did each step, in order, and how many converted from one step to the next.',
    aiHint: "Required: filter Step event (equals) to 2-10 event names, in step order; the first value is the first step. Event names are listed by the Events explore's Event field. Group by Step number and Step event, not by date; Date and Conversion window (days) are filter-only. Date filters who entered the funnel (default last 30 days); the conversion window defaults to 30 days. User properties filter who enters the funnel; add one as a dimension to break each step down by its values (web vs app: Platform). Event properties (in Event properties) filter one step's event: set Event property step to that step (default 1), and every event property filter applies to it, so 'page view where page type is X or Y' is an Event property step of 1 and a page type filter equals X, Y. Add an event property as a dimension to break the funnel down by that step's value; a step after the first also lists users who did not reach it. Lightdash groups by one property at a time: pick at most one user or event property as a dimension. Users and the rates are per step; never sum them across steps.",
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description:
                'Day a user entered the funnel, in the project time zone.',
            aiHint: 'Filter only, never select it. Without a filter, users who entered in the last 30 days.',
        },
        {
            column: 'step_number',
            label: 'Step number',
            description: 'Position of the step in the funnel, starting at 1.',
        },
        {
            column: 'step_event',
            label: 'Step event',
            description: 'Event that makes up the step.',
            aiHint: 'Required filter: list the funnel steps in order, 2 to 10 event names; the first value is step 1.',
        },
        {
            column: 'conversion_window_days',
            label: 'Conversion window (days)',
            description:
                'Number of days a user has to complete the funnel after the first step. Defaults to 30.',
            aiHint: 'Filter only (equals); never select it.',
        },
        {
            column: 'property_step',
            label: 'Event property step',
            description:
                'Step whose event the event property filters and dimension apply to, counted from 1. Defaults to 1.',
            aiHint: 'Filter only (equals one step number); never select it. Use it with an event property filter or dimension; all of them apply to this one step.',
        },
        ...USER_PROPERTY_DIMENSIONS,
    ],
    metrics: [
        {
            column: 'users',
            label: 'Users',
            type: MetricType.NUMBER,
            description:
                'Number of users who reached the step after doing every earlier step in order.',
            aiHint: 'Not additive across steps.',
        },
        {
            column: 'conversion_rate',
            label: 'Conversion from first step',
            type: MetricType.NUMBER,
            description:
                'Users at the step as a share of users at the first step.',
            aiHint: 'Not additive.',
            format: '0.00%',
        },
        {
            column: 'step_conversion_rate',
            label: 'Conversion from previous step',
            type: MetricType.NUMBER,
            description:
                'Users at the step as a share of users at the previous step.',
            aiHint: 'Not additive.',
            format: '0.00%',
        },
        {
            column: 'average_time_to_convert_seconds',
            label: 'Average time to step (seconds)',
            type: MetricType.NUMBER,
            description:
                'Average time, in seconds, from the previous step to this one, for users who reached it.',
            aiHint: 'Not additive. Empty or 0 for step 1.',
            format: '#,##0',
        },
    ],
};

const AMPLITUDE_RETENTION_MODEL: LiveDefaultModel = {
    name: 'retention',
    table: 'retention',
    label: 'Retention',
    description:
        'Retention in one Amplitude project: of the users who started in each cohort, how many came back on each later day, week or month.',
    aiHint: 'Required: select exactly one of Days after start, Weeks after start or Months after start; it sets the retention grain. To split by cohort, add the cohort date at the same grain (Cohort with Days, Cohort week with Weeks, Cohort month with Months). Without a Cohort filter the query reads the last 30 days. Start event and Return event are filter-only, one event name each; by default the cohort is new users and any active event counts as a return. Rates and user counts are not additive across periods.',
    dimensions: [
        {
            name: 'cohort',
            column: 'date',
            label: 'Cohort',
            description:
                'Day the users in the cohort did the start event, in the project time zone.',
            aiHint: 'Without a cohort filter the query reads the last 30 days. Use with Days after start.',
        },
        {
            name: 'cohort_week',
            column: 'week',
            label: 'Cohort week',
            description:
                'Week the users in the cohort did the start event, shown as its first day in the project time zone.',
            aiHint: 'Filter Cohort, not this field, to choose the weeks. Use only with Weeks after start.',
        },
        {
            name: 'cohort_month',
            column: 'month',
            label: 'Cohort month',
            description:
                'Month the users in the cohort did the start event, shown as its first day in the project time zone.',
            aiHint: 'Filter Cohort, not this field, to choose the months. Use only with Months after start.',
        },
        {
            name: 'days_after',
            column: 'period',
            label: 'Days after start',
            description:
                'Days since the start event; 0 is the day of the start event itself.',
            aiHint: 'Select exactly one of Days/Weeks/Months after start; the cohort grain must match.',
            groups: ['Retention period'],
        },
        {
            name: 'weeks_after',
            column: 'period',
            label: 'Weeks after start',
            description:
                'Weeks since the start event; 0 is the week of the start event itself.',
            aiHint: 'Select exactly one of Days/Weeks/Months after start; the cohort grain must match.',
            groups: ['Retention period'],
        },
        {
            name: 'months_after',
            column: 'period',
            label: 'Months after start',
            description:
                'Months since the start event; 0 is the month of the start event itself.',
            aiHint: 'Select exactly one of Days/Weeks/Months after start; the cohort grain must match.',
            groups: ['Retention period'],
        },
        {
            column: 'start_event',
            label: 'Start event',
            description:
                'Event that puts a user into a cohort. Defaults to new users.',
            aiHint: 'Filter only, one event name (equals); never select it.',
        },
        {
            column: 'return_event',
            label: 'Return event',
            description:
                'Event that counts as coming back. Defaults to any active event.',
            aiHint: 'Filter only, one event name (equals); never select it.',
        },
    ],
    metrics: [
        {
            column: 'retained_users',
            label: 'Retained users',
            type: MetricType.NUMBER,
            description:
                'Number of users in the cohort who did the return event in the period.',
            aiHint: 'Not additive across periods.',
        },
        {
            column: 'cohort_users',
            label: 'Cohort users',
            type: MetricType.NUMBER,
            description:
                'Number of users in the cohort who could have come back in the period.',
            aiHint: 'Not additive across periods.',
        },
        {
            column: 'retention_rate',
            label: 'Retention rate',
            type: MetricType.NUMBER,
            description: 'Retained users as a share of cohort users.',
            aiHint: 'Not additive.',
            format: '0.00%',
        },
    ],
};

const AMPLITUDE_SESSIONS_MODEL: LiveDefaultModel = {
    name: 'sessions',
    table: 'sessions',
    label: 'Sessions',
    description:
        'Average session length and sessions per active user in one Amplitude project, per day.',
    aiHint: 'Daily grain only. Without a Date filter the query reads the last 30 days. Both metrics are daily averages: never sum them across days, and averaging days gives an unweighted average.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the sessions, in the project time zone.',
            aiHint: 'Without a date filter the query reads the last 30 days.',
        },
    ],
    metrics: [
        {
            column: 'average_session_length_seconds',
            label: 'Average session length (seconds)',
            type: MetricType.NUMBER,
            description: "Average length of the day's sessions, in seconds.",
            aiHint: 'Not additive across days.',
            format: '#,##0',
        },
        {
            column: 'sessions_per_user',
            label: 'Sessions per user',
            type: MetricType.NUMBER,
            description:
                'Average number of sessions per active user in the day.',
            aiHint: 'Not additive across days.',
            format: '0.00',
        },
    ],
};

const CHART_ID_DIMENSION: LiveModelDimension = {
    column: 'chart_id',
    label: 'Chart ID',
    description:
        "ID of the chart saved in Amplitude: the last part of the chart's URL (…/chart/yw8qnhzr).",
    aiHint: 'Required filter: equals one chart ID. Filter only; never select it.',
};

const SAVED_CHART_HINT =
    'Amplitude computes the chart as saved, with its own date range, events and settings: Lightdash can only pick the chart and which of its columns to show. Without a Chart ID filter the query is refused.';

const AMPLITUDE_SAVED_SEGMENTATION_MODEL: LiveDefaultModel = {
    name: 'saved_segmentation',
    table: 'saved_segmentation',
    label: 'Saved segmentation',
    description:
        'Results of an Event Segmentation chart saved in Amplitude: one value per series and period, as the chart shows them.',
    aiHint: `Required: filter Chart ID (equals) to one saved segmentation chart. ${SAVED_CHART_HINT} Group by Date and Series to keep one row per point. Values are the chart's own metric (uniques, totals, a formula); never sum them unless the chart counts totals.`,
    dimensions: [
        CHART_ID_DIMENSION,
        {
            column: 'date',
            label: 'Date',
            description:
                "Start of the period, at the chart's own interval (day, week or month), in the project time zone.",
        },
        {
            column: 'series_index',
            label: 'Series',
            description:
                'Position of the series in the chart, from 1: one per event, segment or grouped value.',
        },
        {
            column: 'series_label',
            label: 'Series label',
            description:
                'The grouped property value of the series, when the chart groups by one; empty otherwise.',
        },
    ],
    metrics: [
        {
            column: 'value',
            label: 'Value',
            type: MetricType.NUMBER,
            description:
                "The chart's value for the series and period, in the chart's own metric.",
            aiHint: 'Not additive unless the chart counts event totals.',
        },
    ],
};

const AMPLITUDE_SAVED_FUNNEL_MODEL: LiveDefaultModel = {
    name: 'saved_funnel',
    table: 'saved_funnel',
    label: 'Saved funnel',
    description:
        'Results of a Funnel Analysis chart saved in Amplitude: users at each step and their conversion, as the chart computes them.',
    aiHint: `Required: filter Chart ID (equals) to one saved funnel chart. ${SAVED_CHART_HINT} Group by Step number and Step event; add Segment and Group value when the chart has segments or a breakdown. Users and rates are per step; never sum them across steps.`,
    dimensions: [
        CHART_ID_DIMENSION,
        {
            column: 'segment_index',
            label: 'Segment',
            description: "Position of the chart's segment, from 1.",
        },
        {
            column: 'group_value',
            label: 'Group value',
            description:
                'The property value of the group, when the chart breaks the funnel down by one; empty otherwise.',
        },
        {
            column: 'step_number',
            label: 'Step number',
            description: 'Position of the step in the funnel, starting at 1.',
        },
        {
            column: 'step_event',
            label: 'Step event',
            description:
                'Event of the step, as the chart names it, with its filters in brackets.',
        },
    ],
    metrics: [
        {
            column: 'users',
            label: 'Users',
            type: MetricType.NUMBER,
            description: 'Number of users who reached the step.',
            aiHint: 'Not additive across steps.',
        },
        {
            column: 'conversion_rate',
            label: 'Conversion from first step',
            type: MetricType.NUMBER,
            description:
                'Users at the step as a share of users at the first step.',
            aiHint: 'Not additive.',
            format: '0.00%',
        },
        {
            column: 'step_conversion_rate',
            label: 'Conversion from previous step',
            type: MetricType.NUMBER,
            description:
                'Users at the step as a share of users at the previous step.',
            aiHint: 'Not additive.',
            format: '0.00%',
        },
        {
            column: 'average_time_to_convert_seconds',
            label: 'Average time to step (seconds)',
            type: MetricType.NUMBER,
            description:
                'Average time, in seconds, from the previous step to this one.',
            aiHint: 'Not additive. Empty for step 1.',
            format: '#,##0',
        },
    ],
};

const AMPLITUDE_SAVED_RETENTION_MODEL: LiveDefaultModel = {
    name: 'saved_retention',
    table: 'saved_retention',
    label: 'Saved retention',
    description:
        'Results of a Retention Analysis chart saved in Amplitude: of the users in each cohort, how many came back in each later period.',
    aiHint: `Required: filter Chart ID (equals) to one saved retention chart. ${SAVED_CHART_HINT} Select Periods after start for the combined curve; add Cohort for one row per cohort and period. Periods are in the chart's own interval (days, weeks or months). Rates and user counts are not additive across periods.`,
    dimensions: [
        CHART_ID_DIMENSION,
        {
            column: 'segment_index',
            label: 'Segment',
            description: "Position of the chart's segment, from 1.",
        },
        {
            name: 'cohort',
            column: 'date',
            label: 'Cohort',
            description:
                "Day, week or month the users in the cohort started, at the chart's interval, in the project time zone.",
        },
        {
            column: 'period',
            label: 'Periods after start',
            description:
                "Periods since the start event, in the chart's interval; 0 is the period of the start event itself.",
        },
    ],
    metrics: [
        {
            column: 'retained_users',
            label: 'Retained users',
            type: MetricType.NUMBER,
            description:
                'Number of users in the cohort who came back in the period.',
            aiHint: 'Not additive across periods.',
        },
        {
            column: 'cohort_users',
            label: 'Cohort users',
            type: MetricType.NUMBER,
            description:
                'Number of users in the cohort who could have come back in the period.',
            aiHint: 'Not additive across periods.',
        },
        {
            column: 'retention_rate',
            label: 'Retention rate',
            type: MetricType.NUMBER,
            description: 'Retained users as a share of cohort users.',
            aiHint: 'Not additive.',
            format: '0.00%',
        },
    ],
};

/** The default models over the catalog's tables, one each. */
export const AMPLITUDE_MODELS = [
    AMPLITUDE_EVENTS_MODEL,
    AMPLITUDE_USERS_MODEL,
    AMPLITUDE_FUNNEL_MODEL,
    AMPLITUDE_RETENTION_MODEL,
    AMPLITUDE_SESSIONS_MODEL,
    AMPLITUDE_SAVED_SEGMENTATION_MODEL,
    AMPLITUDE_SAVED_FUNNEL_MODEL,
    AMPLITUDE_SAVED_RETENTION_MODEL,
] as const;

export const AMPLITUDE_EXPLORES = buildLiveExploreDefinitions(
    { tables: AMPLITUDE_TABLES },
    AMPLITUDE_MODELS,
);

export const [
    AMPLITUDE_EVENTS_EXPLORE,
    AMPLITUDE_USERS_EXPLORE,
    AMPLITUDE_FUNNEL_EXPLORE,
    AMPLITUDE_RETENTION_EXPLORE,
    AMPLITUDE_SESSIONS_EXPLORE,
    AMPLITUDE_SAVED_SEGMENTATION_EXPLORE,
    AMPLITUDE_SAVED_FUNNEL_EXPLORE,
    AMPLITUDE_SAVED_RETENTION_EXPLORE,
] = AMPLITUDE_EXPLORES;

/** The project's custom user properties, grouped with the built-in ones. */
export const amplitudeModels: LiveModels = {
    declared: AMPLITUDE_MODELS,
    describeColumn: (col) => {
        if (col.vendorType === AMPLITUDE_USER_PROPERTY_TYPE) {
            return {
                groups: ['User properties'],
                aiHint: `Custom user property ${col.vendorKey}. Filter it (equals or not equals) or pick it as the one property dimension.`,
            };
        }
        if (col.vendorType === AMPLITUDE_EVENT_PROPERTY_TYPE) {
            return {
                groups: ['Event properties'],
                aiHint: `Event property ${toAmplitudeEventProperty(col.vendorKey) ?? col.vendorKey}. Filter it (equals or not equals) or pick it as the one property dimension. On Events it applies to every selected event, and events without it count as (none); on Funnel it applies to the step Event property step names (default 1).`,
            };
        }
        return {};
    },
};
