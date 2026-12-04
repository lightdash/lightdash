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

export const YOUTUBE_ANALYTICS_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
];

// reports.query filters match whole values only
export const YOUTUBE_ANALYTICS_EXACT_FILTERS = [FilterOperator.EQUALS];

const valueColumn = (vendorKey: string, regroup: LiveColumnRegroup) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/**
 * What YouTube's channel reports offer for one channel. Field combinations
 * follow YouTube's documented channel reports; anything else is refused by
 * the compiler.
 */
export const YOUTUBE_ANALYTICS_TABLES: LiveCatalogTable[] = [
    {
        name: 'activity',
        maxDimensions: 3,
        maxMetrics: null,
        dateRange: { column: 'day', defaultDays: 28 },
        // Device type and traffic source reports document only Views, Engaged views
        // and Estimated minutes watched
        // (https://developers.google.com/youtube/analytics/channel_reports)
        incompatible: [
            {
                columns: ['device_type', 'insight_traffic_source_type'],
                with: [
                    'average_view_duration',
                    'average_view_percentage',
                    'likes',
                    'dislikes',
                    'comments',
                    'shares',
                    'subscribers_gained',
                    'subscribers_lost',
                ],
                reason: "YouTube's device and traffic source reports only have views, engaged_views, estimated_minutes_watched.",
            },
        ],
        columns: [
            column({
                vendorKey: 'day',
                type: DimensionType.DATE,
                filterOperators: YOUTUBE_ANALYTICS_DATE_FILTERS,
                grain: { column: 'day', grain: TimeFrames.DAY },
            }),
            column({
                vendorKey: 'month',
                type: DimensionType.DATE,
                filterOperators: [],
                grain: { column: 'day', grain: TimeFrames.MONTH },
            }),
            column({
                vendorKey: 'video',
                type: DimensionType.STRING,
                filterOperators: YOUTUBE_ANALYTICS_EXACT_FILTERS,
            }),
            column({
                vendorKey: 'country',
                type: DimensionType.STRING,
                filterOperators: YOUTUBE_ANALYTICS_EXACT_FILTERS,
            }),
            column({
                vendorKey: 'deviceType',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'insightTrafficSourceType',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'creatorContentType',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            // Every count is a total per row, so it sums. Averages are per playback.
            valueColumn('views', ADDITIVE),
            valueColumn('engagedViews', ADDITIVE),
            valueColumn('estimatedMinutesWatched', ADDITIVE),
            valueColumn('averageViewDuration', NON_ADDITIVE),
            valueColumn('averageViewPercentage', NON_ADDITIVE),
            valueColumn('likes', ADDITIVE),
            valueColumn('dislikes', ADDITIVE),
            valueColumn('comments', ADDITIVE),
            valueColumn('shares', ADDITIVE),
            valueColumn('subscribersGained', ADDITIVE),
            valueColumn('subscribersLost', ADDITIVE),
        ],
    },
];

export const youtubeAnalyticsCatalog =
    defineLiveCatalog<ApiConnectorType.YOUTUBE_ANALYTICS>({
        kind: 'reports',
        tables: YOUTUBE_ANALYTICS_TABLES,
    });
