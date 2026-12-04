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
    type LiveCatalogTable,
    type LiveColumnRegroup,
} from '../../sdk';
import { LINKEDIN_ADS_DEFAULT_DAYS, LINKEDIN_ADS_MAX_METRICS } from './api';

export const LINKEDIN_ADS_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
];

// adAnalytics facets match whole IDs
export const LINKEDIN_ADS_ID_FILTERS = [FilterOperator.EQUALS];

const dateGrain = (vendorKey: string, grain: TimeFrames) =>
    column({
        vendorKey,
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'day', grain },
    });

const value = (vendorKey: string, regroup: LiveColumnRegroup) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/**
 * What LinkedIn's adAnalytics API offers for one ad account. These are paid
 * ads only: organic Company Page analytics come from a different API,
 * permission and account.
 */
export const LINKEDIN_ADS_TABLES: LiveCatalogTable[] = [
    {
        name: 'performance',
        maxDimensions: null,
        maxMetrics: LINKEDIN_ADS_MAX_METRICS,
        dateRange: {
            column: 'day',
            defaultDays: LINKEDIN_ADS_DEFAULT_DAYS,
        },
        incompatible: [
            {
                columns: ['campaign_group_id'],
                with: ['campaign_id'],
                reason: 'Lightdash reads one LinkedIn breakdown per query, so campaigns come without their campaign group. Remove Campaign group ID, or filter by it instead.',
                selectedOnly: true,
            },
        ],
        columns: [
            column({
                vendorKey: 'day',
                type: DimensionType.DATE,
                filterOperators: LINKEDIN_ADS_DATE_FILTERS,
                grain: { column: 'day', grain: TimeFrames.DAY },
            }),
            dateGrain('month', TimeFrames.MONTH),
            dateGrain('year', TimeFrames.YEAR),
            column({
                vendorKey: 'campaignGroup.id',
                type: DimensionType.STRING,
                filterOperators: LINKEDIN_ADS_ID_FILTERS,
            }),
            column({
                vendorKey: 'campaign.id',
                type: DimensionType.STRING,
                filterOperators: LINKEDIN_ADS_ID_FILTERS,
            }),
            // Counts and money are totals per row, so they sum across rows; reach is
            // deduplicated within each row and doesn't.
            value('costInLocalCurrency', ADDITIVE),
            value('impressions', ADDITIVE),
            value('approximateMemberReach', NON_ADDITIVE),
            value('clicks', ADDITIVE),
            value('landingPageClicks', ADDITIVE),
            value('totalEngagements', ADDITIVE),
            value('likes', ADDITIVE),
            value('comments', ADDITIVE),
            value('shares', ADDITIVE),
            value('follows', ADDITIVE),
            value('videoViews', ADDITIVE),
            value('videoCompletions', ADDITIVE),
            value('oneClickLeads', ADDITIVE),
            value('oneClickLeadFormOpens', ADDITIVE),
            value('externalWebsiteConversions', ADDITIVE),
            value('externalWebsitePostClickConversions', ADDITIVE),
            value('externalWebsitePostViewConversions', ADDITIVE),
            value('conversionValueInLocalCurrency', ADDITIVE),
        ],
    },
];

export const linkedInAdsCatalog =
    defineLiveCatalog<ApiConnectorType.LINKEDIN_ADS>({
        kind: 'reports',
        tables: LINKEDIN_ADS_TABLES,
    });
