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
    type LiveColumnRegroup,
} from '../../sdk';
import { META_ADS_DEFAULT_DAYS } from './api';

export const META_ADS_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
];

export const META_ADS_ID_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const META_ADS_NAME_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
];

const text = (vendorKey: string, filterOperators: FilterOperator[] = []) =>
    column({ vendorKey, type: DimensionType.STRING, filterOperators });

// Insights fields can't be filtered at the row level the way breakdowns can
const value = (vendorKey: string, regroup: LiveColumnRegroup) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/** What Meta's Insights API offers for one ad account. */
export const META_ADS_TABLES: LiveCatalogTable[] = [
    {
        name: 'insights',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: {
            column: 'date_start',
            defaultDays: META_ADS_DEFAULT_DAYS,
        },
        incompatible: [
            {
                columns: ['age', 'gender'],
                with: ['country', 'publisher_platform', 'platform_position'],
                reason: 'Meta reports age and gender on their own, without location or placement.',
            },
            {
                columns: ['country'],
                with: ['publisher_platform', 'platform_position'],
                reason: 'Meta reports location on its own, without placement.',
            },
        ],
        columns: [
            column({
                vendorKey: 'date_start',
                type: DimensionType.DATE,
                filterOperators: META_ADS_DATE_FILTERS,
                grain: { column: 'date_start', grain: TimeFrames.DAY },
            }),
            // The same vendor key, grouped by month
            column({
                key: 'date_start_2',
                vendorKey: 'date_start',
                type: DimensionType.DATE,
                filterOperators: [],
                grain: { column: 'date_start', grain: TimeFrames.MONTH },
            }),
            text('campaign_id', META_ADS_ID_FILTERS),
            text('campaign_name', META_ADS_NAME_FILTERS),
            text('objective'),
            text('adset_id', META_ADS_ID_FILTERS),
            text('adset_name', META_ADS_NAME_FILTERS),
            text('ad_id', META_ADS_ID_FILTERS),
            text('ad_name', META_ADS_NAME_FILTERS),
            text('age'),
            text('gender'),
            text('country'),
            text('publisher_platform'),
            text('platform_position'),
            // Additivity follows Meta's Insights docs
            // (https://developers.facebook.com/docs/marketing-api/insights): spend,
            // impressions, clicks and actions are counts, reach deduplicates people across
            // the rows of a report so it can't be rebuilt by summing them, and frequency
            // divides by reach. CTR and CPC recompute from their parts; CPM carries a
            // factor of 1,000 that a ratio can't express.
            value('spend', ADDITIVE),
            value('impressions', ADDITIVE),
            value('reach', NON_ADDITIVE),
            value('frequency', NON_ADDITIVE),
            value('clicks', ADDITIVE),
            value('inline_link_clicks', ADDITIVE),
            value('ctr', ratio('clicks', 'impressions')),
            value('cpc', ratio('spend', 'clicks')),
            value('cpm', NON_ADDITIVE),
            value('actions:omni_purchase', ADDITIVE),
            value('action_values:omni_purchase', ADDITIVE),
            value(
                'purchase_roas:omni_purchase',
                ratio('action_values_omni_purchase', 'spend'),
            ),
            value('actions:lead', ADDITIVE),
            value('actions:landing_page_view', ADDITIVE),
            value('actions:omni_add_to_cart', ADDITIVE),
            value('actions:omni_initiated_checkout', ADDITIVE),
            value('actions:omni_complete_registration', ADDITIVE),
        ],
    },
];

export const metaAdsCatalog = defineLiveCatalog<ApiConnectorType.META_ADS>({
    kind: 'reports',
    tables: META_ADS_TABLES,
});
