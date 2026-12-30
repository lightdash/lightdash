import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { GA4_TABLES } from './catalog';

/** Age, Gender and Interests come from Google's demographic data, which GA4 thresholds. */
const DEMOGRAPHIC_HINT =
    'Filled in only where Google has demographic data for the user: on websites, only when Google signals is on for the property (apps can also use device advertising IDs); otherwise values are "(not set)" or rows are missing. GA4 applies thresholding: rows with few users are withheld, so totals split by this field can be lower than unsplit totals.';

const GA4_REPORT_MODEL: LiveDefaultModel = {
    name: 'report',
    table: 'report',
    label: 'Report',
    description:
        'Users, sessions, page views, events, key events and revenue for one Google Analytics 4 property. Dates are in the property time zone and money is in the property currency.',
    aiHint: 'Without a Date filter the query reads the last 28 days, ending yesterday; grouped by Date month or Date year it starts on the 1st of that month. To read whole months or years, filter Date to them (for example between the 1st and the last day). At most 9 dimensions and 10 metrics per query. Item name only works with item metrics (Item revenue, Items purchased, Items viewed), never with session or event metrics. User and session counts (Active users, Total users, New users, Sessions, Engaged sessions) are distinct counts: never sum them across rows or days; query a coarser date grain instead. Event-scoped dimensions such as Page path count a session or user once per value. Rare values of high-cardinality dimensions (City, Page path) can be grouped into "(other)". Age, Gender and Interests fill in only where Google has demographic data (on websites, only with Google signals on), and GA4 withholds rows with few users (thresholding), so totals split by them can be lower than unsplit totals; Language has neither limit. The property\'s custom dimensions, custom metrics and per-key-event counts are added from the GA4 Metadata API.',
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
            column: 'user_age_bracket',
            label: 'Age',
            description:
                'Age bracket of the user, such as 18-24 or 25-34. Depends on the demographic data Google has for the user (on websites, only when Google signals is on); GA4 may withhold rows with few users (thresholding), so totals can be lower than without this field.',
            aiHint: DEMOGRAPHIC_HINT,
        },
        {
            column: 'user_gender',
            label: 'Gender',
            description:
                'Gender of the user: female, male or unknown. Depends on the demographic data Google has for the user (on websites, only when Google signals is on); GA4 may withhold rows with few users (thresholding), so totals can be lower than without this field.',
            aiHint: DEMOGRAPHIC_HINT,
        },
        {
            column: 'branding_interest',
            label: 'Interests',
            description:
                'Interest category of the user, such as Technology/Technophiles; a user can have several. Depends on the demographic data Google has for the user (on websites, only when Google signals is on); GA4 may withhold rows with few users (thresholding), so totals can be lower than without this field.',
            aiHint: `${DEMOGRAPHIC_HINT} A user can have several interests, so users summed across interests exceed the true total.`,
        },
        {
            column: 'language',
            label: 'Language',
            description:
                "Language setting of the user's browser or device, such as English.",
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
 * The report, with a field per custom definition the property has: a
 * dimension per custom dimension and a metric per custom metric and
 * key-event count, each with the hint its safe default rules call for.
 */
export const ga4Models: LiveModels = {
    declared: GA4_MODELS,
    describeColumn: (col) => ({
        aiHint: col.regroup
            ? 'Treated as non-additive: do not sum across rows.'
            : 'Custom definitions get safe default rules; their scope (event, user or item) is not known to Lightdash.',
    }),
};
