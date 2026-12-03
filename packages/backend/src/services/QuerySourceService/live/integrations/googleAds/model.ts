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
    type LiveColumnRegroup,
    type LiveDefaultModel,
    type LiveModel,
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
export const GOOGLE_ADS_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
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
                value(
                    'metrics.search_absolute_top_impression_share',
                    NON_ADDITIVE,
                ),
                value(
                    'metrics.search_budget_lost_impression_share',
                    NON_ADDITIVE,
                ),
                value(
                    'metrics.search_rank_lost_impression_share',
                    NON_ADDITIVE,
                ),
            ],
        },
    ],
};

const SEARCH_SHARE_HINT =
    'Search campaigns only. Google reports values under 10% as 0.0999 and over 90% as 0.9001. A share: never sum or average rows.';

/** Names are frozen once customers save charts on them. */
const GOOGLE_ADS_PERFORMANCE_MODEL: LiveDefaultModel = {
    name: 'performance',
    table: 'performance',
    label: 'Ad performance',
    description:
        'Cost, clicks, impressions and conversions for one Google Ads account, by day and by campaign or ad group. Dates are in the account time zone and money is in the account currency.',
    aiHint: 'Without a Date filter the query reads the last 30 days; day and week breakdowns only reach back 37 months. Text filters are case-sensitive. The most recent hours can still change, and conversions keep changing for as long as the conversion window lasts. To filter by Day of week, Device or Network, also add it to the results. Campaign status, type and bidding strategy need Campaign name or Campaign ID in the results; Ad group name needs the campaign too; Ad group status and type need Ad group ID. Rates, averages and impression shares are not additive.',
    dimensions: [
        {
            name: 'date',
            column: 'segments_date',
            label: 'Date',
            description: 'Day of the activity, in the account time zone.',
            aiHint: 'Without a date filter the query reads the last 30 days. Day and week breakdowns only reach back 37 months.',
        },
        {
            name: 'date_week',
            column: 'segments_week',
            label: 'Date week',
            description: 'Week of the activity, shown as its Monday.',
            aiHint: 'Filter Date, not this field, to choose the weeks.',
        },
        {
            name: 'date_month',
            column: 'segments_month',
            label: 'Date month',
            description: 'Month of the activity, shown as its first day.',
            aiHint: 'Filter Date, not this field, to choose the months.',
        },
        {
            name: 'date_quarter',
            column: 'segments_quarter',
            label: 'Date quarter',
            description: 'Quarter of the activity, shown as its first day.',
            aiHint: 'Filter Date, not this field, to choose the quarters.',
        },
        {
            name: 'date_year',
            column: 'segments_year',
            label: 'Date year',
            description: 'Year of the activity, shown as its first day.',
            aiHint: 'Filter Date, not this field, to choose the years.',
        },
        {
            name: 'day_of_week',
            column: 'segments_day_of_week',
            label: 'Day of week',
            description: 'Day of the week, MONDAY to SUNDAY.',
            aiHint: 'To filter by it, also add it to the results.',
        },
        {
            name: 'device',
            column: 'segments_device',
            label: 'Device',
            description:
                'Device the ad was shown on: MOBILE, TABLET, DESKTOP, CONNECTED_TV or OTHER.',
            aiHint: 'To filter by it, also add it to the results.',
        },
        {
            name: 'network',
            column: 'segments_ad_network_type',
            label: 'Network',
            description:
                'Network the ad ran on, such as SEARCH, SEARCH_PARTNERS, CONTENT (Display), YOUTUBE, DISCOVER, GMAIL, MAPS, GOOGLE_TV or MIXED.',
            aiHint: 'To filter by it, also add it to the results.',
        },
        {
            name: 'account_id',
            column: 'customer_id',
            label: 'Account ID',
            description: 'Google Ads customer ID, digits only.',
            groups: ['Account'],
        },
        {
            name: 'account_name',
            column: 'customer_descriptive_name',
            label: 'Account name',
            description: 'Name of the Google Ads account.',
            groups: ['Account'],
        },
        {
            name: 'account_currency',
            column: 'customer_currency_code',
            label: 'Account currency',
            description:
                'Currency of all money metrics, as an ISO 4217 code such as USD.',
            groups: ['Account'],
        },
        {
            column: 'campaign_id',
            label: 'Campaign ID',
            description: 'Google Ads campaign ID.',
            groups: ['Campaign'],
        },
        {
            column: 'campaign_name',
            label: 'Campaign name',
            description: 'Name of the campaign.',
            aiHint: 'A removed campaign can share its name with a live one; add Campaign ID to tell them apart.',
            groups: ['Campaign'],
        },
        {
            column: 'campaign_status',
            label: 'Campaign status',
            description: 'Campaign status: ENABLED, PAUSED or REMOVED.',
            aiHint: 'Needs Campaign name or Campaign ID in the results.',
            groups: ['Campaign'],
        },
        {
            name: 'campaign_type',
            column: 'campaign_advertising_channel_type',
            label: 'Campaign type',
            description:
                'Campaign type, such as SEARCH, DISPLAY, SHOPPING, VIDEO, PERFORMANCE_MAX or DEMAND_GEN.',
            aiHint: 'Needs Campaign name or Campaign ID in the results.',
            groups: ['Campaign'],
        },
        {
            column: 'campaign_bidding_strategy_type',
            label: 'Campaign bidding strategy type',
            description:
                'How the campaign bids, such as TARGET_CPA, MAXIMIZE_CONVERSIONS or MANUAL_CPC.',
            aiHint: 'Needs Campaign name or Campaign ID in the results.',
            groups: ['Campaign'],
        },
        {
            column: 'ad_group_id',
            label: 'Ad group ID',
            description: 'Google Ads ad group ID.',
            groups: ['Ad group'],
        },
        {
            column: 'ad_group_name',
            label: 'Ad group name',
            description: 'Name of the ad group.',
            aiHint: 'Unique only within a campaign: needs Campaign name or Campaign ID in the results.',
            groups: ['Ad group'],
        },
        {
            column: 'ad_group_status',
            label: 'Ad group status',
            description: 'Ad group status: ENABLED, PAUSED or REMOVED.',
            aiHint: 'Needs Ad group ID in the results.',
            groups: ['Ad group'],
        },
        {
            column: 'ad_group_type',
            label: 'Ad group type',
            description:
                'Ad group type, such as SEARCH_STANDARD or DISPLAY_STANDARD.',
            aiHint: 'Needs Ad group ID in the results.',
            groups: ['Ad group'],
        },
    ],
    metrics: [
        {
            name: 'cost',
            column: 'metrics_cost_micros',
            label: 'Cost',
            type: MetricType.SUM,
            description: 'Amount spent, in the account currency.',
            format: '#,##0.00',
        },
        {
            name: 'clicks',
            column: 'metrics_clicks',
            label: 'Clicks',
            type: MetricType.SUM,
            description: 'Number of clicks on the ads.',
            format: '#,##0.##',
        },
        {
            name: 'impressions',
            column: 'metrics_impressions',
            label: 'Impressions',
            type: MetricType.SUM,
            description: 'Number of times the ads were shown.',
            format: '#,##0.##',
        },
        {
            name: 'ctr',
            column: 'metrics_ctr',
            label: 'Click-through rate',
            type: MetricType.NUMBER,
            description: 'Clicks as a share of impressions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.00%',
        },
        {
            name: 'average_cpc',
            column: 'metrics_average_cpc',
            label: 'Average CPC',
            type: MetricType.NUMBER,
            description: 'Average cost per click, in the account currency.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '#,##0.00',
        },
        {
            name: 'average_cpm',
            column: 'metrics_average_cpm',
            label: 'Average CPM',
            type: MetricType.NUMBER,
            description:
                'Average cost per 1,000 impressions, in the account currency.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '#,##0.00',
        },
        {
            name: 'interactions',
            column: 'metrics_interactions',
            label: 'Interactions',
            type: MetricType.SUM,
            description:
                'Number of main interactions with the ads, such as clicks on text ads or video views, depending on ad format.',
            format: '#,##0.##',
        },
        {
            name: 'interaction_rate',
            column: 'metrics_interaction_rate',
            label: 'Interaction rate',
            type: MetricType.NUMBER,
            description: 'Interactions as a share of impressions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.00%',
        },
        {
            name: 'conversions',
            column: 'metrics_conversions',
            label: 'Conversions',
            type: MetricType.SUM,
            description:
                "Conversions counted toward the account's bidding goals. Attribution can make them fractional.",
            aiHint: 'Keep changing for as long as the conversion window lasts.',
            format: '#,##0.##',
        },
        {
            name: 'conversions_value',
            column: 'metrics_conversions_value',
            label: 'Conversion value',
            type: MetricType.SUM,
            description: 'Value of those conversions, in the account currency.',
            format: '#,##0.00',
        },
        {
            name: 'conversion_rate',
            column: 'metrics_conversions_from_interactions_rate',
            label: 'Conversion rate',
            type: MetricType.NUMBER,
            description: 'Conversions as a share of interactions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.00%',
        },
        {
            name: 'cost_per_conversion',
            column: 'metrics_cost_per_conversion',
            label: 'Cost per conversion',
            type: MetricType.NUMBER,
            description:
                'Average cost per conversion, in the account currency.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '#,##0.00',
        },
        {
            name: 'value_per_conversion',
            column: 'metrics_value_per_conversion',
            label: 'Value per conversion',
            type: MetricType.NUMBER,
            description:
                'Average conversion value per conversion, in the account currency.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '#,##0.00',
        },
        {
            name: 'all_conversions',
            column: 'metrics_all_conversions',
            label: 'All conversions',
            type: MetricType.SUM,
            description:
                'All conversions, including those not used for bidding.',
            format: '#,##0.##',
        },
        {
            name: 'all_conversions_value',
            column: 'metrics_all_conversions_value',
            label: 'All conversions value',
            type: MetricType.SUM,
            description: 'Value of all conversions, in the account currency.',
            format: '#,##0.00',
        },
        {
            name: 'view_through_conversions',
            column: 'metrics_view_through_conversions',
            label: 'View-through conversions',
            type: MetricType.SUM,
            description:
                'Conversions after someone saw an ad but did not interact with it.',
            format: '#,##0.##',
        },
        {
            name: 'search_impression_share',
            column: 'metrics_search_impression_share',
            label: 'Search impression share',
            type: MetricType.NUMBER,
            description:
                'Impressions the ads received as a share of the impressions they were eligible for.',
            aiHint: SEARCH_SHARE_HINT,
            format: '0.00%',
        },
        {
            name: 'search_top_impression_share',
            column: 'metrics_search_top_impression_share',
            label: 'Search top impression share',
            type: MetricType.NUMBER,
            description:
                'Share of eligible impressions shown above the organic search results.',
            aiHint: SEARCH_SHARE_HINT,
            format: '0.00%',
        },
        {
            name: 'search_absolute_top_impression_share',
            column: 'metrics_search_absolute_top_impression_share',
            label: 'Search absolute top impression share',
            type: MetricType.NUMBER,
            description:
                'Share of eligible impressions shown as the very first ad above the organic search results.',
            aiHint: SEARCH_SHARE_HINT,
            format: '0.00%',
        },
        {
            name: 'search_budget_lost_impression_share',
            column: 'metrics_search_budget_lost_impression_share',
            label: 'Search lost impression share (budget)',
            type: MetricType.NUMBER,
            description:
                'Share of eligible impressions missed because the budget was too low.',
            aiHint: SEARCH_SHARE_HINT,
            format: '0.00%',
        },
        {
            name: 'search_rank_lost_impression_share',
            column: 'metrics_search_rank_lost_impression_share',
            label: 'Search lost impression share (rank)',
            type: MetricType.NUMBER,
            description:
                'Share of eligible impressions missed because of low ad rank.',
            aiHint: SEARCH_SHARE_HINT,
            format: '0.00%',
        },
    ],
};

export const GOOGLE_ADS_MODELS = [GOOGLE_ADS_PERFORMANCE_MODEL] as const;

export const [GOOGLE_ADS_PERFORMANCE_EXPLORE] = buildLiveExploreDefinitions(
    GOOGLE_ADS_CATALOG,
    GOOGLE_ADS_MODELS,
);

export const GOOGLE_ADS_EXPLORES = [GOOGLE_ADS_PERFORMANCE_EXPLORE] as const;

export const googleAdsModel: LiveModel<ApiConnectorType.GOOGLE_ADS> =
    defineLiveCatalogModel({
        catalog: GOOGLE_ADS_CATALOG,
        models: GOOGLE_ADS_MODELS,
    });
