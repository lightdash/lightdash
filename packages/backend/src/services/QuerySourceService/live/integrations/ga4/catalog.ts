import {
    DimensionType,
    FilterOperator,
    TimeFrames,
    type ApiConnectorType,
} from '@lightdash/common';
import { z } from 'zod';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveColumnRegroup,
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
export const GA4_TABLES: LiveCatalogTable[] = [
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
];

const definitionSchema = z.object({
    apiName: z.string(),
    uiName: z.string().optional(),
    description: z.string().optional(),
    customDefinition: z.boolean().optional(),
});

const propertySchema = z.object({
    dimensions: z.array(definitionSchema).optional(),
    metrics: z.array(definitionSchema).optional(),
});

const metadataSchema = z.object({
    property: propertySchema.optional().catch(undefined),
});

type Ga4Definition = z.infer<typeof definitionSchema>;

const KEY_EVENT_METRIC = /^keyEvents:/;

/**
 * A definition's API name in snake case: `customEvent:plan` →
 * `custom_event_plan`. Definitions whose API names read alike in it are
 * one to a report.
 */
export const toGa4ApiNameSlug = (apiName: string) =>
    apiName
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .toLowerCase();

/**
 * The property's own columns from the GA4 Metadata API: custom dimensions
 * and metrics, and one key-event count per key event. Their rules are safe
 * defaults, since only the declared columns know more. Of definitions
 * whose API names read alike, the first is kept; column keys come after
 * the declared ones. Unreadable metadata adds none.
 */
export const toGa4MetadataColumns = (
    metadata: unknown,
): LiveCatalogColumn[] => {
    const parsed = propertySchema.safeParse(metadata);
    if (!parsed.success) {
        return [];
    }
    const seen = new Set<string>();
    const isNew = ({ apiName }: Ga4Definition) => {
        const slug = toGa4ApiNameSlug(apiName);
        if (seen.has(slug)) {
            return false;
        }
        seen.add(slug);
        return true;
    };
    const dimensions = (parsed.data.dimensions ?? []).filter(
        (definition) => definition.customDefinition && isNew(definition),
    );
    const metrics = (parsed.data.metrics ?? []).filter(
        (definition) =>
            (definition.customDefinition ||
                KEY_EVENT_METRIC.test(definition.apiName)) &&
            isNew(definition),
    );
    const [report] = GA4_TABLES;
    const keys = toUniqueLiveColumnKeys(
        [...dimensions, ...metrics].map(({ apiName }) => apiName),
        report.columns.map(({ key }) => key),
    );
    return [
        ...dimensions.map((definition, index) =>
            column({
                key: keys[index],
                vendorKey: definition.apiName,
                label: definition.uiName,
                description: definition.description,
                type: DimensionType.STRING,
                filterOperators: GA4_STRING_FILTERS,
            }),
        ),
        // Not known to sum, so never regrouped
        ...metrics.map((definition, index) =>
            column({
                key: keys[dimensions.length + index],
                vendorKey: definition.apiName,
                label: definition.uiName,
                description: definition.description,
                facts: { metric: true },
                type: DimensionType.NUMBER,
                filterOperators: GA4_METRIC_FILTERS,
            }),
        ),
    ];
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

/** The report every property has, then the property's custom definitions a Refresh finds. */
export const ga4Catalog = defineLiveCatalog<
    ApiConnectorType.GA4,
    z.infer<typeof metadataSchema>
>({
    kind: 'reports',
    tables: GA4_TABLES,
    scan: scanGa4Metadata,
    metadata: metadataSchema,
    extend: ({ property }) => {
        const [report] = GA4_TABLES;
        return { columns: { [report.name]: toGa4MetadataColumns(property) } };
    },
});
