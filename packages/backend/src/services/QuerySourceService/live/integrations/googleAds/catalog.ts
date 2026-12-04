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

export const GOOGLE_ADS_STRING_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
];

// Ids and enums only compare whole values in GAQL
export const GOOGLE_ADS_EXACT_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const GOOGLE_ADS_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
];

export const GOOGLE_ADS_METRIC_FILTERS = [
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
];

const segment = (
    vendorKey: string,
    filterOperators = GOOGLE_ADS_EXACT_FILTERS,
) => column({ vendorKey, type: DimensionType.STRING, filterOperators });

const dateGrain = (vendorKey: string, grain: TimeFrames) =>
    column({
        vendorKey,
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'segments_date', grain },
    });

const value = (vendorKey: string, regroup: LiveColumnRegroup) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: GOOGLE_ADS_METRIC_FILTERS,
        regroup,
    });

/**
 * What a GAQL report offers for one Google Ads account. A report returns one
 * row per resource and segment, so `googleAdsCompiler` picks the resource
 * from the columns selected: see its comment for what it has to refuse.
 */
export const GOOGLE_ADS_TABLES: LiveCatalogTable[] = [
    {
        name: 'performance',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'segments_date', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'segments.date',
                type: DimensionType.DATE,
                filterOperators: GOOGLE_ADS_DATE_FILTERS,
                grain: { column: 'segments_date', grain: TimeFrames.DAY },
            }),
            dateGrain('segments.week', TimeFrames.WEEK),
            dateGrain('segments.month', TimeFrames.MONTH),
            dateGrain('segments.quarter', TimeFrames.QUARTER),
            dateGrain('segments.year', TimeFrames.YEAR),
            segment('segments.day_of_week'),
            segment('segments.device'),
            segment('segments.ad_network_type'),
            segment('customer.id'),
            segment('customer.descriptive_name', GOOGLE_ADS_STRING_FILTERS),
            segment('customer.currency_code', GOOGLE_ADS_STRING_FILTERS),
            segment('campaign.id'),
            segment('campaign.name', GOOGLE_ADS_STRING_FILTERS),
            segment('campaign.status'),
            segment('campaign.advertising_channel_type'),
            segment('campaign.bidding_strategy_type'),
            segment('ad_group.id'),
            segment('ad_group.name', GOOGLE_ADS_STRING_FILTERS),
            segment('ad_group.status'),
            segment('ad_group.type'),
            // Additivity per the metric definitions in
            // https://developers.google.com/google-ads/api/fields/v26/metrics: counts and
            // money add up; rates are the quotient of two counts; CPM carries a factor of
            // 1,000 and impression shares have eligible impressions as a denominator the
            // API doesn't report, so neither can be rebuilt from summed rows.
            value('metrics.cost_micros', ADDITIVE),
            value('metrics.clicks', ADDITIVE),
            value('metrics.impressions', ADDITIVE),
            value(
                'metrics.ctr',
                ratio('metrics_clicks', 'metrics_impressions'),
            ),
            value(
                'metrics.average_cpc',
                ratio('metrics_cost_micros', 'metrics_clicks'),
            ),
            value('metrics.average_cpm', NON_ADDITIVE),
            value('metrics.interactions', ADDITIVE),
            value(
                'metrics.interaction_rate',
                ratio('metrics_interactions', 'metrics_impressions'),
            ),
            value('metrics.conversions', ADDITIVE),
            value('metrics.conversions_value', ADDITIVE),
            value(
                'metrics.conversions_from_interactions_rate',
                ratio('metrics_conversions', 'metrics_interactions'),
            ),
            value(
                'metrics.cost_per_conversion',
                ratio('metrics_cost_micros', 'metrics_conversions'),
            ),
            value(
                'metrics.value_per_conversion',
                ratio('metrics_conversions_value', 'metrics_conversions'),
            ),
            value('metrics.all_conversions', ADDITIVE),
            value('metrics.all_conversions_value', ADDITIVE),
            value('metrics.view_through_conversions', ADDITIVE),
            value('metrics.search_impression_share', NON_ADDITIVE),
            value('metrics.search_top_impression_share', NON_ADDITIVE),
            value('metrics.search_absolute_top_impression_share', NON_ADDITIVE),
            value('metrics.search_budget_lost_impression_share', NON_ADDITIVE),
            value('metrics.search_rank_lost_impression_share', NON_ADDITIVE),
        ],
    },
];

export const googleAdsCatalog = defineLiveCatalog<ApiConnectorType.GOOGLE_ADS>({
    kind: 'reports',
    tables: GOOGLE_ADS_TABLES,
});
