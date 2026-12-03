import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { LINKEDIN_ADS_DEFAULT_DAYS, LINKEDIN_ADS_MAX_METRICS } from './api';
import { LINKEDIN_ADS_TABLES } from './catalog';

const LINKEDIN_ADS_PERFORMANCE_MODEL: LiveDefaultModel = {
    name: 'performance',
    table: 'performance',
    label: 'Performance',
    description:
        'Spend, impressions, clicks, leads and conversions for one LinkedIn Ads account, by day and by campaign or campaign group. Covers paid (sponsored) activity only, not organic Company Page analytics. Dates are in UTC and money is in the account currency.',
    aiHint: `Without a Date filter the query reads the last ${LINKEDIN_ADS_DEFAULT_DAYS} days. At most ${LINKEDIN_ADS_MAX_METRICS} metrics per query. Lightdash reads one LinkedIn breakdown per query, so Campaign group ID and Campaign ID cannot both be selected; filter by Campaign group ID instead. Reach is deduplicated per row and only reported for date ranges of 92 days or less: never sum it. Grains are day, month and year only (no week).`,
    dimensions: [
        {
            name: 'date',
            column: 'day',
            label: 'Date',
            description: 'Day of the activity, in UTC.',
            aiHint: `Without a date filter the query reads the last ${LINKEDIN_ADS_DEFAULT_DAYS} days.`,
        },
        {
            name: 'date_month',
            column: 'month',
            label: 'Date month',
            description:
                'Month of the activity, shown as its first day, in UTC.',
            aiHint: 'Filter Date, not this field, to choose the months.',
        },
        {
            name: 'date_year',
            column: 'year',
            label: 'Date year',
            description:
                'Year of the activity, shown as its first day, in UTC.',
            aiHint: 'Filter Date, not this field, to choose the years.',
        },
        {
            column: 'campaign_group_id',
            label: 'Campaign group ID',
            description: 'LinkedIn campaign group ID.',
            aiHint: 'Cannot be selected together with Campaign ID; filter by it instead.',
            groups: ['Campaign group'],
        },
        {
            column: 'campaign_id',
            label: 'Campaign ID',
            description: 'LinkedIn campaign ID.',
            groups: ['Campaign'],
        },
    ],
    metrics: [
        {
            name: 'cost',
            column: 'cost_in_local_currency',
            label: 'Cost',
            type: MetricType.SUM,
            description: 'Amount spent, in the ad account currency.',
            groups: ['Delivery'],
            format: '#,##0.00',
        },
        {
            column: 'impressions',
            label: 'Impressions',
            type: MetricType.SUM,
            description: 'Number of times members were shown the ads.',
            groups: ['Delivery'],
        },
        {
            name: 'reach',
            column: 'approximate_member_reach',
            label: 'Reach',
            type: MetricType.MAX,
            description:
                'Estimated number of distinct members who saw the ads at least once.',
            aiHint: 'Deduplicated per row: never sum it. LinkedIn only reports it for date ranges of 92 days or less.',
            groups: ['Delivery'],
        },
        {
            column: 'clicks',
            label: 'Clicks',
            type: MetricType.SUM,
            description:
                'Number of chargeable clicks, such as clicks to the landing page or Company Page.',
            aiHint: 'LinkedIn counts these even on CPM campaigns where clicks are not charged.',
            groups: ['Engagement'],
        },
        {
            column: 'landing_page_clicks',
            label: 'Landing page clicks',
            type: MetricType.SUM,
            description:
                "Number of clicks that took a member to the ad's landing page.",
            groups: ['Engagement'],
        },
        {
            column: 'total_engagements',
            label: 'Total engagements',
            type: MetricType.SUM,
            description: 'Number of all member interactions with the ads.',
            groups: ['Engagement'],
        },
        {
            column: 'likes',
            label: 'Likes',
            type: MetricType.SUM,
            description: 'Number of likes. Sponsored Content only.',
            groups: ['Engagement'],
        },
        {
            column: 'comments',
            label: 'Comments',
            type: MetricType.SUM,
            description: 'Number of comments. Sponsored Content only.',
            groups: ['Engagement'],
        },
        {
            column: 'shares',
            label: 'Shares',
            type: MetricType.SUM,
            description: 'Number of shares. Sponsored Content only.',
            groups: ['Engagement'],
        },
        {
            column: 'follows',
            label: 'Follows',
            type: MetricType.SUM,
            description:
                'Number of follows. Sponsored Content and Follower ads only.',
            groups: ['Engagement'],
        },
        {
            column: 'video_views',
            label: 'Video views',
            type: MetricType.SUM,
            description:
                'Number of video views: at least 2 continuous seconds with half the video in view, or a click on the call to action.',
            groups: ['Engagement'],
        },
        {
            column: 'video_completions',
            label: 'Video completions',
            type: MetricType.SUM,
            description:
                'Number of times a video ad played to 97-100% of its length.',
            groups: ['Engagement'],
        },
        {
            name: 'leads',
            column: 'one_click_leads',
            label: 'Leads',
            type: MetricType.SUM,
            description: 'Number of leads from LinkedIn Lead Gen Forms.',
            groups: ['Leads and conversions'],
        },
        {
            name: 'lead_form_opens',
            column: 'one_click_lead_form_opens',
            label: 'Lead form opens',
            type: MetricType.SUM,
            description: 'Number of times members opened a Lead Gen Form.',
            groups: ['Leads and conversions'],
        },
        {
            name: 'conversions',
            column: 'external_website_conversions',
            label: 'Conversions',
            type: MetricType.SUM,
            description:
                'Number of website conversions after a member clicked or saw an ad.',
            aiHint: 'LinkedIn may use group-level attribution or estimation.',
            groups: ['Leads and conversions'],
        },
        {
            name: 'post_click_conversions',
            column: 'external_website_post_click_conversions',
            label: 'Post-click conversions',
            type: MetricType.SUM,
            description:
                'Number of website conversions after a member clicked an ad.',
            groups: ['Leads and conversions'],
        },
        {
            name: 'post_view_conversions',
            column: 'external_website_post_view_conversions',
            label: 'Post-view conversions',
            type: MetricType.SUM,
            description:
                'Number of website conversions after a member saw an ad without clicking.',
            groups: ['Leads and conversions'],
        },
        {
            name: 'conversion_value',
            column: 'conversion_value_in_local_currency',
            label: 'Conversion value',
            type: MetricType.SUM,
            description:
                'Value of conversions, as set by the advertiser, in the ad account currency.',
            groups: ['Leads and conversions'],
            format: '#,##0.00',
        },
    ],
};

export const LINKEDIN_ADS_MODELS = [LINKEDIN_ADS_PERFORMANCE_MODEL] as const;

export const [LINKEDIN_ADS_PERFORMANCE_EXPLORE] = buildLiveExploreDefinitions(
    { tables: LINKEDIN_ADS_TABLES },
    LINKEDIN_ADS_MODELS,
);

export const LINKEDIN_ADS_EXPLORES = [
    LINKEDIN_ADS_PERFORMANCE_EXPLORE,
] as const;

export const linkedInAdsModels: LiveModels = { declared: LINKEDIN_ADS_MODELS };
