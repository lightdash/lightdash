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
export const META_ADS_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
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
                    with: [
                        'country',
                        'publisher_platform',
                        'platform_position',
                    ],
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
    ],
};

const ATTRIBUTION_HINT =
    "Uses Meta's default attribution (7-day click and 1-day view), which can differ from an ad set's own setting. Empty when Meta reports no value.";

const META_ADS_INSIGHTS_MODEL: LiveDefaultModel = {
    name: 'insights',
    table: 'insights',
    label: 'Insights',
    description:
        'Facebook and Instagram ad performance for one Meta ad account: spend, reach, impressions, clicks and conversions, by campaign, ad set, ad, date, audience and placement. Dates are in the ad account time zone and money is in the ad account currency.',
    aiHint: `Without a Date filter the query reads the last ${META_ADS_DEFAULT_DAYS} days. Meta reports Age and Gender only on their own, without Country, Platform or Placement; and Country only without Platform or Placement. Add Platform whenever you use Placement. Reach and Frequency count each person once per row: never sum or average rows; split or filter the query instead. With a breakdown, Meta only reports reach for the last 13 months. Conversion metrics use Meta's default attribution (7-day click, 1-day view). Spend, reach and frequency are Meta estimates.`,
    dimensions: [
        {
            name: 'date',
            column: 'date_start',
            label: 'Date',
            description: 'Day of the activity, in the ad account time zone.',
            aiHint: `Without a date filter the query reads the last ${META_ADS_DEFAULT_DAYS} days.`,
        },
        {
            name: 'date_month',
            column: 'date_start_2',
            label: 'Date month',
            description:
                'Month of the activity, shown as its first day, in the ad account time zone.',
            aiHint: 'Filter Date, not this field, to choose the months.',
        },
        {
            column: 'campaign_id',
            label: 'Campaign ID',
            description: 'Meta campaign ID.',
        },
        {
            column: 'campaign_name',
            label: 'Campaign name',
            description: 'Name of the campaign.',
        },
        {
            column: 'objective',
            label: 'Campaign objective',
            description:
                'What the campaign is set up to achieve, such as sales, leads or traffic.',
        },
        {
            column: 'adset_id',
            label: 'Ad set ID',
            description: 'Meta ad set ID.',
        },
        {
            column: 'adset_name',
            label: 'Ad set name',
            description: 'Name of the ad set.',
        },
        {
            column: 'ad_id',
            label: 'Ad ID',
            description: 'Meta ad ID.',
        },
        {
            column: 'ad_name',
            label: 'Ad name',
            description: 'Name of the ad.',
        },
        {
            column: 'age',
            label: 'Age',
            description: 'Age range of the people reached, such as 25-34.',
            aiHint: 'Reported only on its own: not with Country, Platform or Placement.',
        },
        {
            column: 'gender',
            label: 'Gender',
            description: 'Gender of the people reached.',
            aiHint: 'Reported only on its own: not with Country, Platform or Placement.',
        },
        {
            column: 'country',
            label: 'Country',
            description:
                'Two-letter code of the country of the people reached.',
            aiHint: 'Reported without Platform or Placement, and without Age or Gender.',
        },
        {
            column: 'publisher_platform',
            label: 'Platform',
            description:
                'Where the ad ran, such as facebook, instagram, threads, messenger or audience_network.',
        },
        {
            column: 'platform_position',
            label: 'Placement',
            description: 'Position within the platform, such as feed or story.',
            aiHint: 'Add Platform too: Meta reports placements per platform.',
        },
    ],
    metrics: [
        {
            column: 'spend',
            label: 'Spend',
            type: MetricType.SUM,
            description:
                'Amount spent, in the ad account currency. Meta reports it as an estimate.',
            format: '#,##0.00',
        },
        {
            column: 'impressions',
            label: 'Impressions',
            type: MetricType.SUM,
            description: 'Number of times the ads were on screen.',
        },
        {
            column: 'reach',
            label: 'Reach',
            type: MetricType.NUMBER,
            description:
                'Estimated number of people who saw the ads at least once.',
            aiHint: 'Counts each person once per row: never sum rows. With a breakdown, only the last 13 months are reported.',
        },
        {
            column: 'frequency',
            label: 'Frequency',
            type: MetricType.NUMBER,
            description:
                'Average number of times each person saw the ads, estimated by Meta.',
            aiHint: 'Depends on reach: never sum or average rows.',
            format: '0.00',
        },
        {
            column: 'clicks',
            label: 'Clicks (all)',
            type: MetricType.SUM,
            description:
                'Number of all clicks on the ads, including link clicks, likes, comments and shares.',
        },
        {
            name: 'link_clicks',
            column: 'inline_link_clicks',
            label: 'Link clicks',
            type: MetricType.SUM,
            description:
                'Number of clicks on links in the ads to destinations on or off Meta.',
        },
        {
            column: 'ctr',
            label: 'Click-through rate (all)',
            type: MetricType.NUMBER,
            description: 'All clicks as a share of impressions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.00%',
        },
        {
            column: 'cpc',
            label: 'Cost per click (all)',
            type: MetricType.NUMBER,
            description:
                'Average cost per click (all clicks), in the ad account currency.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '#,##0.00',
        },
        {
            column: 'cpm',
            label: 'Cost per 1,000 impressions',
            type: MetricType.NUMBER,
            description:
                'Average cost per 1,000 impressions, in the ad account currency.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '#,##0.00',
        },
        {
            name: 'purchases',
            column: 'actions_omni_purchase',
            label: 'Purchases',
            type: MetricType.SUM,
            description:
                'Number of purchases on the website, in the app and on Meta, attributed to the ads.',
            aiHint: ATTRIBUTION_HINT,
        },
        {
            name: 'purchase_value',
            column: 'action_values_omni_purchase',
            label: 'Purchase value',
            type: MetricType.SUM,
            description:
                'Value of those purchases, in the ad account currency.',
            aiHint: ATTRIBUTION_HINT,
            format: '#,##0.00',
        },
        {
            name: 'purchase_roas',
            column: 'purchase_roas_omni_purchase',
            label: 'Purchase ROAS',
            type: MetricType.NUMBER,
            description:
                'Purchase value divided by spend (return on ad spend).',
            aiHint: `${ATTRIBUTION_HINT} A ratio: never sum or average rows.`,
            format: '0.00',
        },
        {
            name: 'leads',
            column: 'actions_lead',
            label: 'Leads',
            type: MetricType.SUM,
            description:
                'Number of leads from websites and Meta lead forms, attributed to the ads.',
            aiHint: ATTRIBUTION_HINT,
        },
        {
            name: 'landing_page_views',
            column: 'actions_landing_page_view',
            label: 'Landing page views',
            type: MetricType.SUM,
            description:
                'Number of times a landing page loaded after someone clicked a link in the ad.',
            aiHint: ATTRIBUTION_HINT,
        },
        {
            name: 'adds_to_cart',
            column: 'actions_omni_add_to_cart',
            label: 'Adds to cart',
            type: MetricType.SUM,
            description:
                'Number of adds to cart on the website, in the app and on Meta, attributed to the ads.',
            aiHint: ATTRIBUTION_HINT,
        },
        {
            name: 'checkouts_initiated',
            column: 'actions_omni_initiated_checkout',
            label: 'Checkouts initiated',
            type: MetricType.SUM,
            description:
                'Number of checkouts started on the website, in the app and on Meta, attributed to the ads.',
            aiHint: ATTRIBUTION_HINT,
        },
        {
            name: 'registrations_completed',
            column: 'actions_omni_complete_registration',
            label: 'Registrations completed',
            type: MetricType.SUM,
            description:
                'Number of registrations completed on the website, in the app and on Meta, attributed to the ads.',
            aiHint: ATTRIBUTION_HINT,
        },
    ],
};

export const META_ADS_MODELS = [META_ADS_INSIGHTS_MODEL] as const;

export const [META_ADS_INSIGHTS_EXPLORE] = buildLiveExploreDefinitions(
    META_ADS_CATALOG,
    META_ADS_MODELS,
);

export const META_ADS_EXPLORES = [META_ADS_INSIGHTS_EXPLORE] as const;

export const metaAdsModel: LiveModel<ApiConnectorType.META_ADS> =
    defineLiveCatalogModel({
        catalog: META_ADS_CATALOG,
        models: META_ADS_MODELS,
    });
