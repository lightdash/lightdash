import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    MetricType,
    TimeFrames,
} from '@lightdash/common';
import { z } from 'zod';
import {
    ADDITIVE,
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    NON_ADDITIVE,
    pickLiveFields,
    toLiveColumnKey,
    toUniqueLiveColumnKeys,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveColumnRegroup,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModel,
    type LiveModelDimension,
    type LiveModelMetric,
    type LiveRuntime,
} from '../../sdk';
import { getGa4MetadataPath } from './api';

export const GA4_STRING_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

export const GA4_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.NOT_IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    // Open-ended ranges, from the first day the Data API reports
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

export const GA4_METRIC_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
];

const stringColumn = (vendorKey: string) =>
    column({
        vendorKey,
        type: DimensionType.STRING,
        filterOperators: GA4_STRING_FILTERS,
    });

const valueColumn = (vendorKey: string, regroup: LiveColumnRegroup) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: GA4_METRIC_FILTERS,
        regroup,
    });

/** What the GA4 Data API's runReport offers for one property. */
export const GA4_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
        {
            name: 'report',
            maxDimensions: 9,
            maxMetrics: 10,
            dateRange: { column: 'date', defaultDays: 28 },
            incompatible: [
                {
                    columns: ['item_name'],
                    with: [
                        'sessions',
                        'engaged_sessions',
                        'engagement_rate',
                        'average_session_duration',
                        'screen_page_views',
                        'event_count',
                        'key_events',
                    ],
                    reason: 'Google Analytics only reports item dimensions with item metrics.',
                },
            ],
            columns: [
                column({
                    vendorKey: 'date',
                    type: DimensionType.DATE,
                    filterOperators: GA4_DATE_FILTERS,
                    // The date is its own day grain, grouped with the coarser ones
                    grain: { column: 'date', grain: TimeFrames.DAY },
                }),
                column({
                    vendorKey: 'isoYearIsoWeek',
                    type: DimensionType.DATE,
                    filterOperators: [],
                    grain: { column: 'date', grain: TimeFrames.WEEK },
                }),
                column({
                    vendorKey: 'yearMonth',
                    type: DimensionType.DATE,
                    filterOperators: [],
                    grain: { column: 'date', grain: TimeFrames.MONTH },
                }),
                column({
                    vendorKey: 'year',
                    type: DimensionType.DATE,
                    filterOperators: [],
                    grain: { column: 'date', grain: TimeFrames.YEAR },
                }),
                stringColumn('country'),
                stringColumn('city'),
                stringColumn('deviceCategory'),
                stringColumn('platform'),
                stringColumn('sessionSource'),
                stringColumn('sessionMedium'),
                stringColumn('sessionCampaignName'),
                stringColumn('sessionDefaultChannelGroup'),
                stringColumn('firstUserSource'),
                stringColumn('landingPage'),
                stringColumn('pagePath'),
                stringColumn('eventName'),
                stringColumn('newVsReturning'),
                stringColumn('itemName'),
                // Additivity per the Data API schema
                // (https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema).
                // User and session counts are distinct counts, estimated with HLL++
                // (https://developers.google.com/analytics/blog/2022/hll), so they never sum;
                // event, view, purchase and revenue counts do.
                valueColumn('activeUsers', NON_ADDITIVE),
                valueColumn('totalUsers', NON_ADDITIVE),
                valueColumn('newUsers', NON_ADDITIVE),
                valueColumn('sessions', NON_ADDITIVE),
                valueColumn('engagedSessions', NON_ADDITIVE),
                // Engaged sessions / sessions, but both are distinct counts, so
                // the rate can't be rebuilt from summed rows
                valueColumn('engagementRate', NON_ADDITIVE),
                valueColumn('averageSessionDuration', NON_ADDITIVE),
                valueColumn('screenPageViews', ADDITIVE),
                valueColumn('eventCount', ADDITIVE),
                valueColumn('keyEvents', ADDITIVE),
                valueColumn('totalRevenue', ADDITIVE),
                valueColumn('ecommercePurchases', ADDITIVE),
                valueColumn('itemRevenue', ADDITIVE),
                valueColumn('itemsPurchased', ADDITIVE),
                valueColumn('itemsViewed', ADDITIVE),
            ],
        },
    ],
};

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
    GA4_CATALOG,
    GA4_MODELS,
);

export const GA4_EXPLORES = [GA4_REPORT_EXPLORE] as const;

const metadataSchema = z.object({
    dimensions: z
        .array(
            z.object({
                apiName: z.string(),
                uiName: z.string().optional(),
                description: z.string().optional(),
                customDefinition: z.boolean().optional(),
            }),
        )
        .optional(),
    metrics: z
        .array(
            z.object({
                apiName: z.string(),
                uiName: z.string().optional(),
                description: z.string().optional(),
                customDefinition: z.boolean().optional(),
            }),
        )
        .optional(),
});

type Ga4MetadataField = NonNullable<
    z.infer<typeof metadataSchema>['dimensions']
>[number];

const SCANNED_METRIC_PREFIX = /^keyEvents:/;

/** Stable, SQL-friendly field name for a property-specific API name like `customEvent:plan`. */
const toScannedFieldName = (apiName: string) =>
    apiName
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .toLowerCase();

/**
 * The property's own columns and fields from the GA4 Metadata API: custom
 * dimensions and metrics, and one key-event count per key event. Their
 * rules are safe defaults, since only the hand-written fields know more.
 * A field named like a `takenNames` one is left out; column keys come
 * after the `takenKeys` ones.
 */
export const toGa4MetadataColumns = (
    metadata: unknown,
    takenNames: Iterable<string>,
    takenKeys: Iterable<string>,
): {
    columns: LiveCatalogColumn[];
    dimensions: LiveModelDimension[];
    metrics: LiveModelMetric[];
} => {
    const parsed = metadataSchema.safeParse(metadata);
    if (!parsed.success) {
        return { columns: [], dimensions: [], metrics: [] };
    }
    const names = new Set(takenNames);
    const isNew = ({ apiName }: Ga4MetadataField) => {
        const name = toScannedFieldName(apiName);
        if (names.has(name)) {
            return false;
        }
        names.add(name);
        return true;
    };
    const dimensions = (parsed.data.dimensions ?? []).filter(
        (field) => field.customDefinition && isNew(field),
    );
    const metrics = (parsed.data.metrics ?? []).filter(
        (field) =>
            (field.customDefinition ||
                SCANNED_METRIC_PREFIX.test(field.apiName)) &&
            isNew(field),
    );
    const keys = toUniqueLiveColumnKeys(
        [...dimensions, ...metrics].map(({ apiName }) => apiName),
        takenKeys,
    );
    const toField = (field: Ga4MetadataField, key: string) => ({
        name: toScannedFieldName(field.apiName),
        column: key,
        label: field.uiName ?? field.apiName,
        description: field.description,
    });
    return {
        columns: [
            ...dimensions.map((field, index) =>
                column({
                    key: keys[index],
                    vendorKey: field.apiName,
                    type: DimensionType.STRING,
                    filterOperators: GA4_STRING_FILTERS,
                }),
            ),
            // Not known to sum, so never regrouped
            ...metrics.map((field, index) =>
                column({
                    key: keys[dimensions.length + index],
                    vendorKey: field.apiName,
                    type: DimensionType.NUMBER,
                    filterOperators: GA4_METRIC_FILTERS,
                }),
            ),
        ],
        dimensions: dimensions.map((field, index) => ({
            ...toField(field, keys[index]),
            aiHint: 'Custom definitions get safe default rules; their scope (event, user or item) is not known to Lightdash.',
        })),
        metrics: metrics.map((field, index) => ({
            ...toField(field, keys[dimensions.length + index]),
            aiHint: 'Treated as non-additive: do not sum across rows.',
            type: MetricType.NUMBER,
        })),
    };
};

/**
 * The explore with the property's own fields after its declared ones (see
 * `toGa4MetadataColumns`).
 */
export const withGa4MetadataFields = <D extends LiveExploreDefinition>(
    definition: D,
    metadata: unknown,
): D => {
    const declared = [...definition.dimensions, ...definition.metrics];
    const { columns, dimensions, metrics } = toGa4MetadataColumns(
        metadata,
        declared.map(({ name }) => name),
        declared.map((field) => field.column ?? toLiveColumnKey(field.apiName)),
    );
    if (columns.length === 0) {
        return definition;
    }
    const table = definition.table ?? definition.name;
    const scanned = buildLiveExploreDefinition(
        {
            name: table,
            columns,
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            incompatible: [],
        },
        {
            name: definition.name,
            table,
            label: definition.label,
            description: definition.description,
            dimensions,
            metrics,
        },
    );
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...scanned.dimensions],
        metrics: [...definition.metrics, ...scanned.metrics],
    };
};

/** Reads the property's dimensions and metrics, including its custom ones. */
export const scanGa4Metadata = async ({
    settings: { propertyId },
    runtime,
}: {
    settings: { propertyId: string };
    runtime: LiveRuntime;
}): Promise<unknown> => {
    const response = await runtime.send({
        method: 'GET',
        path: getGa4MetadataPath(propertyId),
        body: null,
    });
    return { property: response.body };
};

export const ga4Model: LiveModel<ApiConnectorType.GA4> = defineLiveCatalogModel(
    {
        catalog: GA4_CATALOG,
        models: GA4_MODELS,
        // The report gets the property's custom definitions
        scan: scanGa4Metadata,
        metadata: z.object({
            property: metadataSchema.optional().catch(undefined),
        }),
        extend: ({ property }) => {
            const [table] = GA4_CATALOG.tables;
            const [model] = GA4_MODELS;
            const { columns, dimensions, metrics } = toGa4MetadataColumns(
                property,
                [...model.dimensions, ...model.metrics].map(
                    (field) => field.name ?? field.column,
                ),
                table.columns.map(({ key }) => key),
            );
            return {
                catalog: { columns: { [table.name]: columns } },
                fields: {
                    [model.name]: pickLiveFields(
                        buildLiveExploreDefinition(
                            {
                                ...table,
                                columns: [...table.columns, ...columns],
                            },
                            {
                                ...model,
                                dimensions: [
                                    ...model.dimensions,
                                    ...dimensions,
                                ],
                                metrics: [...model.metrics, ...metrics],
                            },
                        ),
                    ),
                },
            };
        },
    },
);
