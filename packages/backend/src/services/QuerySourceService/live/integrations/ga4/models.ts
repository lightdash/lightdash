import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    type LiveCatalogColumn,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModelFields,
    type LiveModels,
} from '../../sdk';
import { GA4_TABLES, toGa4ApiNameSlug, toGa4MetadataColumns } from './catalog';

const GA4_REPORT_MODEL: LiveDefaultModel = {
    name: 'report',
    table: 'report',
    label: 'Report',
    description:
        'Users, sessions, page views, events, key events and revenue for one Google Analytics 4 property. Dates are in the property time zone and money is in the property currency.',
    aiHint: 'Without a Date filter the query reads the last 28 days, ending yesterday; grouped by Date month or Date year it starts on the 1st of that month. To read whole months or years, filter Date to them (for example between the 1st and the last day). At most 9 dimensions and 10 metrics per query. Item name only works with item metrics (Item revenue, Items purchased, Items viewed), never with session or event metrics. User and session counts (Active users, Total users, New users, Sessions, Engaged sessions) are distinct counts: never sum them across rows or days; query a coarser date grain instead. Event-scoped dimensions such as Page path count a session or user once per value. Rare values of high-cardinality dimensions (City, Page path) can be grouped into "(other)". The property\'s custom dimensions, custom metrics and per-key-event counts are added from the GA4 Metadata API.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the activity, in the property time zone.',
            aiHint: 'Without a date filter the query reads the last 28 days, ending yesterday, from the 1st of that month when grouped by month or year.',
        },
        {
            name: 'date_week',
            column: 'iso_year_iso_week',
            label: 'Date week',
            description:
                'Week of the activity, shown as its Monday (ISO week) in the property time zone.',
            aiHint: 'Filter Date, not this field, to choose the weeks.',
        },
        {
            name: 'date_month',
            column: 'year_month',
            label: 'Date month',
            description:
                'Month of the activity, shown as its first day in the property time zone.',
            aiHint: 'Filter Date, not this field, to choose the months: a Date filter from the 1st to the last day reads exactly those months.',
        },
        {
            name: 'date_year',
            column: 'year',
            label: 'Date year',
            description:
                'Year of the activity, shown as its first day in the property time zone.',
            aiHint: 'Filter Date, not this field, to choose the years: a Date filter from 1 January to 31 December reads exactly those years.',
        },
        {
            column: 'country',
            label: 'Country',
            description: 'Country the user was in, based on their IP address.',
        },
        {
            column: 'city',
            label: 'City',
            description: 'City the user was in, based on their IP address.',
            aiHint: 'Rare values can be grouped into "(other)".',
        },
        {
            column: 'device_category',
            label: 'Device category',
            description: 'Type of device: desktop, mobile or tablet.',
        },
        {
            column: 'platform',
            label: 'Platform',
            description:
                'Platform the site or app ran on: web, Android or iOS.',
        },
        {
            column: 'session_source',
            label: 'Session source',
            description:
                'Where the session came from, such as google or (direct).',
        },
        {
            column: 'session_medium',
            label: 'Session medium',
            description:
                'How the session arrived, such as organic, cpc or referral.',
        },
        {
            name: 'session_campaign',
            column: 'session_campaign_name',
            label: 'Session campaign',
            description:
                'Campaign that brought the session, from utm_campaign or Google Ads.',
        },
        {
            column: 'session_default_channel_group',
            label: 'Session default channel group',
            description:
                "Google's default channel for the session, such as Organic Search, Direct or Paid Social, based mainly on source and medium.",
        },
        {
            column: 'first_user_source',
            label: 'First user source',
            description:
                'Where the user first came from when they first visited.',
            aiHint: 'Differs from Session source for returning users.',
        },
        {
            column: 'landing_page',
            label: 'Landing page',
            description: 'Page path of the first page viewed in the session.',
        },
        {
            column: 'page_path',
            label: 'Page path',
            description:
                'Path of a page viewed, the part of the URL between the domain and the query string.',
            aiHint: 'Event-scoped: splitting sessions or users by page counts a session or user once per page, so totals across pages exceed the true total. Rare values can be grouped into "(other)".',
        },
        {
            column: 'event_name',
            label: 'Event name',
            description:
                'Name of the event, such as page_view, session_start, purchase or a custom event.',
        },
        {
            column: 'new_vs_returning',
            label: 'New or returning',
            description:
                'Whether the user was new (no earlier sessions) or returning.',
        },
        {
            column: 'item_name',
            label: 'Item name',
            description: 'Name of the ecommerce item.',
            aiHint: 'Item-scoped: only works with Item revenue, Items purchased and Items viewed, never with session or event metrics.',
        },
    ],
    metrics: [
        {
            column: 'active_users',
            label: 'Active users',
            type: MetricType.COUNT_DISTINCT,
            description:
                'Number of distinct users who engaged with the site or app.',
            aiHint: 'Distinct count: never sum across rows or days; daily values do not add up to a weekly total.',
        },
        {
            column: 'total_users',
            label: 'Total users',
            type: MetricType.COUNT_DISTINCT,
            description:
                'Number of distinct users who logged at least one event, engaged or not.',
            aiHint: 'Distinct count: never sum across rows or days.',
        },
        {
            column: 'new_users',
            label: 'New users',
            type: MetricType.COUNT_DISTINCT,
            description:
                'Number of users who visited the site or opened the app for the first time.',
            aiHint: 'Never sum across non-date dimensions that split users.',
        },
        {
            column: 'sessions',
            label: 'Sessions',
            type: MetricType.COUNT_DISTINCT,
            description: 'Number of sessions that started.',
            aiHint: 'Never sum across event- or page-scoped dimensions.',
        },
        {
            column: 'engaged_sessions',
            label: 'Engaged sessions',
            type: MetricType.COUNT_DISTINCT,
            description:
                'Number of sessions that lasted over 10 seconds, had a key event, or had two or more page or screen views.',
            aiHint: 'Never sum across event- or page-scoped dimensions.',
        },
        {
            column: 'engagement_rate',
            label: 'Engagement rate',
            type: MetricType.NUMBER,
            description: 'Engaged sessions as a share of all sessions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.0%',
        },
        {
            column: 'average_session_duration',
            label: 'Average session duration (s)',
            type: MetricType.AVERAGE,
            description: 'Average length of a session, in seconds.',
            aiHint: 'An average: never sum rows.',
        },
        {
            column: 'screen_page_views',
            label: 'Views',
            type: MetricType.SUM,
            description:
                'Number of web pages and app screens viewed, repeat views included.',
        },
        {
            column: 'event_count',
            label: 'Event count',
            type: MetricType.SUM,
            description: 'Number of events logged.',
        },
        {
            column: 'key_events',
            label: 'Key events',
            type: MetricType.SUM,
            description:
                'Number of events marked as key events (formerly called conversions).',
        },
        {
            column: 'total_revenue',
            label: 'Total revenue',
            type: MetricType.SUM,
            description:
                'Revenue from purchases, subscriptions and ads, minus refunds, in the property currency.',
        },
        {
            column: 'ecommerce_purchases',
            label: 'Ecommerce purchases',
            type: MetricType.SUM,
            description: 'Number of completed purchases.',
        },
        {
            column: 'item_revenue',
            label: 'Item revenue',
            type: MetricType.SUM,
            description:
                'Revenue from items sold, minus refunds and excluding tax and shipping, in the property currency.',
            aiHint: 'Item metric: works with Item name.',
        },
        {
            column: 'items_purchased',
            label: 'Items purchased',
            type: MetricType.SUM,
            description: 'Number of item units purchased.',
            aiHint: 'Item metric: works with Item name.',
        },
        {
            column: 'items_viewed',
            label: 'Items viewed',
            type: MetricType.SUM,
            description: 'Number of item units viewed.',
            aiHint: 'Item metric: works with Item name.',
        },
    ],
};

export const GA4_MODELS = [GA4_REPORT_MODEL] as const;

export const [GA4_REPORT_EXPLORE] = buildLiveExploreDefinitions(
    { tables: GA4_TABLES },
    GA4_MODELS,
);

export const GA4_EXPLORES = [GA4_REPORT_EXPLORE] as const;

/**
 * The fields the report gains over the property's own columns: a dimension
 * per custom dimension and a metric per custom metric and key-event count,
 * named by the API name in snake case and labelled and described as Google
 * Analytics has them. A field named like a declared one is left out.
 */
const toGa4Fields = ({
    model,
    columns,
}: {
    model: LiveDefaultModel;
    columns: LiveCatalogColumn[];
}): Required<LiveModelFields> => {
    const declared = new Set(
        [...model.dimensions, ...model.metrics].map(
            (field) => field.name ?? field.column,
        ),
    );
    const added = columns.filter(
        (col) => !declared.has(toGa4ApiNameSlug(col.vendorKey)),
    );
    const toField = (col: LiveCatalogColumn) => ({
        name: toGa4ApiNameSlug(col.vendorKey),
        column: col.key,
        label: col.label ?? col.vendorKey,
        description: col.description,
    });
    return {
        dimensions: added
            .filter((col) => !col.facts?.metric)
            .map((col) => ({
                ...toField(col),
                aiHint: 'Custom definitions get safe default rules; their scope (event, user or item) is not known to Lightdash.',
            })),
        metrics: added
            .filter((col) => col.facts?.metric)
            .map((col) => ({
                ...toField(col),
                aiHint: 'Treated as non-additive: do not sum across rows.',
                type: MetricType.NUMBER,
            })),
    };
};

/**
 * The explore with the property's own fields after its declared ones, as
 * a source's report has them after a Refresh stored `metadata`.
 */
export const withGa4MetadataFields = <D extends LiveExploreDefinition>(
    definition: D,
    metadata: unknown,
): D => {
    const [table] = GA4_TABLES;
    const [model] = GA4_MODELS;
    const columns = toGa4MetadataColumns(metadata);
    if (columns.length === 0) {
        return definition;
    }
    const { dimensions, metrics } = toGa4Fields({ model, columns });
    const built = buildLiveExploreDefinition(
        { ...table, columns: [...table.columns, ...columns] },
        {
            ...model,
            dimensions: [...model.dimensions, ...dimensions],
            metrics: [...model.metrics, ...metrics],
        },
    );
    return {
        ...definition,
        dimensions: [
            ...definition.dimensions,
            ...built.dimensions.slice(model.dimensions.length),
        ],
        metrics: [
            ...definition.metrics,
            ...built.metrics.slice(model.metrics.length),
        ],
    };
};

/** The report, with a field per custom definition the property has. */
export const ga4Models: LiveModels = {
    declared: GA4_MODELS,
    toFields: toGa4Fields,
};
