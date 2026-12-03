import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { POSTHOG_TABLES, toPostHogPropertyLabel } from './catalog';

const POSTHOG_EVENTS_MODEL: LiveDefaultModel = {
    name: 'events',
    table: 'events',
    label: 'Events',
    description:
        'Product events captured by PostHog, such as pageviews, autocaptured clicks and custom events, with their event and person properties. Dates are in the PostHog project time zone.',
    aiHint: 'Without a filter on Event date, week, month or time the query reads the last 30 days, ending today; a filter on any of them chooses the dates instead. Unique users and Unique sessions are distinct counts: never sum rows. Events without a session ID are not in Unique sessions. Every event and person property PostHog knows is added as a dimension (Person properties are prefixed "Person").',
    dimensions: [
        {
            name: 'date',
            column: 'timestamp_2',
            label: 'Event date',
            description: 'Day the event happened, in the project time zone.',
            aiHint: 'Without a filter on Event date, week, month or time the query reads the last 30 days, ending today.',
        },
        {
            name: 'week',
            column: 'timestamp_3',
            label: 'Event week',
            description: 'Week the event happened, shown as its Monday.',
        },
        {
            name: 'month',
            column: 'timestamp_4',
            label: 'Event month',
            description: 'Month the event happened, shown as its first day.',
        },
        {
            column: 'timestamp',
            label: 'Event time',
            description: 'Exact time the event happened.',
        },
        {
            column: 'event',
            label: 'Event name',
            description:
                'Name of the event, such as $pageview, $autocapture, $identify or a custom event.',
        },
        {
            column: 'distinct_id',
            label: 'Distinct ID',
            description:
                "ID the event was sent with: an anonymous ID until the user is identified, then the user's ID.",
        },
        {
            column: 'person_id',
            label: 'Person ID',
            description:
                'The person the event belongs to, after identifying and merging IDs.',
        },
        {
            name: 'current_url',
            column: 'properties_current_url',
            label: 'Current URL',
            description: 'Full URL of the page the event happened on.',
        },
        {
            name: 'pathname',
            column: 'properties_pathname',
            label: 'Path',
            description:
                'Path of the page, without the domain or query string.',
        },
        {
            name: 'referring_domain',
            column: 'properties_referring_domain',
            label: 'Referring domain',
            description: 'Domain the visitor came from, or $direct.',
        },
        {
            name: 'utm_source',
            column: 'properties_utm_source',
            label: 'UTM source',
            description:
                'utm_source value in the page URL, such as google or newsletter.',
        },
        {
            name: 'browser',
            column: 'properties_browser',
            label: 'Browser',
            description: 'Browser name, such as Chrome or Safari.',
        },
        {
            name: 'os',
            column: 'properties_os',
            label: 'Operating system',
            description: 'Operating system, such as Mac OS X or Android.',
        },
        {
            name: 'device_type',
            column: 'properties_device_type',
            label: 'Device type',
            description: 'Type of device: Desktop, Mobile or Tablet.',
        },
        {
            name: 'country',
            column: 'properties_geoip_country_code',
            label: 'Country code',
            description: 'Two-letter country code, based on the IP address.',
        },
    ],
    metrics: [
        {
            column: 'event_count',
            label: 'Events',
            type: MetricType.COUNT,
            description: 'Number of events captured.',
        },
        {
            column: 'unique_users',
            label: 'Unique users',
            type: MetricType.COUNT_DISTINCT,
            description:
                'Number of distinct people, after identifying and merging IDs.',
            aiHint: 'Distinct count: never sum rows.',
        },
        {
            column: 'unique_sessions',
            label: 'Unique sessions',
            type: MetricType.COUNT_DISTINCT,
            description: 'Number of distinct sessions.',
            aiHint: 'Distinct count: never sum rows. Events without a session ID are not counted.',
        },
    ],
};

export const POSTHOG_MODELS = [POSTHOG_EVENTS_MODEL] as const;

export const [POSTHOG_EVENTS_EXPLORE] = buildLiveExploreDefinitions(
    { tables: POSTHOG_TABLES },
    POSTHOG_MODELS,
);

export const POSTHOG_EXPLORES = [POSTHOG_EVENTS_EXPLORE] as const;

// Ad click ids PostHog captures from landing URLs: one value per click, never a useful dimension.
const AD_CLICK_ID_PROPERTIES = [
    'gclid',
    'gad_source',
    'gbraid',
    'wbraid',
    'dclid',
    'fbclid',
    'msclkid',
    'twclid',
    'ttclid',
    'li_fat_id',
    'mc_cid',
    'igshid',
    'rdt_cid',
    'irclid',
    '_kx',
];

/** The labels of the ad click id properties, of events and of persons. */
const AD_CLICK_ID_LABELS = new Set(
    AD_CLICK_ID_PROPERTIES.flatMap((name) => [
        toPostHogPropertyLabel('event', name),
        toPostHogPropertyLabel('person', name),
    ]),
);

/**
 * The events model, with a dimension per property the project has. A
 * person property says whose values it holds, and ad click ids start off.
 */
export const postHogModels: LiveModels = {
    declared: POSTHOG_MODELS,
    describeColumn: (col) => ({
        ...(col.vendorType === 'person'
            ? {
                  aiHint: "Person properties reflect the person's current values, not their values at the time of the event (depends on the project's person-on-events mode).",
              }
            : {}),
        ...(col.label && AD_CLICK_ID_LABELS.has(col.label)
            ? { onByDefault: false }
            : {}),
    }),
};
