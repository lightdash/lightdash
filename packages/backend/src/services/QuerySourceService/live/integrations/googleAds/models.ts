import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { GOOGLE_ADS_TABLES } from './catalog';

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
    { tables: GOOGLE_ADS_TABLES },
    GOOGLE_ADS_MODELS,
);

export const GOOGLE_ADS_EXPLORES = [GOOGLE_ADS_PERFORMANCE_EXPLORE] as const;

export const googleAdsModels: LiveModels = { declared: GOOGLE_ADS_MODELS };
