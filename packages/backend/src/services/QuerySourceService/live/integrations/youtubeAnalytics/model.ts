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
    type LiveCatalog,
    type LiveColumnRegroup,
    type LiveDefaultModel,
    type LiveModel,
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
export const YOUTUBE_ANALYTICS_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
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
    ],
};

/** One channel's activity. */
const YOUTUBE_ANALYTICS_ACTIVITY_MODEL: LiveDefaultModel = {
    name: 'activity',
    table: 'activity',
    label: 'Channel activity',
    description:
        'Views, watch time, engagement and subscribers for one YouTube channel.',
    aiHint: 'Without a Date filter the query reads the last 28 days; YouTube leaves out the most recent days until all metrics are ready. At most 3 dimensions. Device type and Traffic source type only work with Views, Engaged views and Estimated minutes watched. Date month needs a date filter covering whole months; without one it reads the last 12 complete months. With Video ID, YouTube ranks at most 200 videos per query, sorted by a metric descending. Content type must be combined with a date, country, video, device type or traffic source. Average view duration and Average view percentage are averages: never sum them.',
    dimensions: [
        {
            name: 'date',
            column: 'day',
            label: 'Date',
            description: 'Day of the activity.',
            aiHint: 'Without a date filter the query reads the last 28 days. YouTube leaves out the most recent days until all their metrics are ready.',
        },
        {
            name: 'date_month',
            column: 'month',
            label: 'Date month',
            description: 'Month of the activity, shown as its first day.',
            aiHint: 'YouTube reports whole months only, so the date filter must cover whole months. Without a date filter the query reads the last 12 complete months.',
        },
        {
            name: 'video_id',
            column: 'video',
            label: 'Video ID',
            description: 'YouTube video ID.',
            aiHint: 'YouTube ranks at most 200 videos per query, by a metric sorted descending.',
        },
        {
            column: 'country',
            label: 'Country',
            description:
                "Viewer's country, as a two-letter code such as US. ZZ means unknown.",
            aiHint: 'YouTube leaves out countries and days with too few views, so country rows add up to less than the channel total: never use their sum as total views, and expect gaps on low-traffic days.',
        },
        {
            column: 'device_type',
            label: 'Device type',
            description:
                'Type of device the video was watched on, such as MOBILE, DESKTOP or TV.',
            aiHint: 'Values are DESKTOP, MOBILE, TABLET, TV, GAME_CONSOLE, AUTOMOTIVE, WEARABLE or UNKNOWN_PLATFORM. Only works with Views, Engaged views and Estimated minutes watched.',
        },
        {
            name: 'traffic_source_type',
            column: 'insight_traffic_source_type',
            label: 'Traffic source type',
            description:
                'How viewers found the video, such as YouTube search, related videos, subscriber feeds or external websites.',
            aiHint: 'Only works with Views, Engaged views and Estimated minutes watched. Values are codes like YT_SEARCH, RELATED_VIDEO, SUBSCRIBER, EXT_URL.',
        },
        {
            column: 'creator_content_type',
            label: 'Content type',
            description:
                'Type of content: live stream, Short, story, regular video, or unspecified.',
            aiHint: 'Combine it with a date, country, video, device type or traffic source. Values come back in camelCase: videoOnDemand, liveStream, shorts, story or unspecified.',
        },
    ],
    metrics: [
        {
            column: 'views',
            label: 'Views',
            type: MetricType.SUM,
            description: 'Number of times videos were viewed.',
            aiHint: 'YouTube counts a view differently per report.',
        },
        {
            column: 'engaged_views',
            label: 'Engaged views',
            type: MetricType.SUM,
            description:
                'Number of views that went past the first frames or were started by a click or tap.',
        },
        {
            column: 'estimated_minutes_watched',
            label: 'Estimated minutes watched',
            type: MetricType.SUM,
            description: 'Number of minutes viewers spent watching videos.',
        },
        {
            column: 'average_view_duration',
            label: 'Average view duration',
            type: MetricType.AVERAGE,
            description: 'Average length of a playback, in seconds.',
            aiHint: 'An average: never sum it.',
        },
        {
            column: 'average_view_percentage',
            label: 'Average view percentage',
            type: MetricType.AVERAGE,
            description:
                'Average share of a video watched per playback, from 0 to 100.',
            aiHint: 'An average: never sum it.',
        },
        {
            column: 'likes',
            label: 'Likes',
            type: MetricType.SUM,
            description: 'Number of times viewers liked a video.',
        },
        {
            column: 'dislikes',
            label: 'Dislikes',
            type: MetricType.SUM,
            description: 'Number of times viewers disliked a video.',
        },
        {
            column: 'comments',
            label: 'Comments',
            type: MetricType.SUM,
            description: 'Number of comments viewers posted.',
        },
        {
            column: 'shares',
            label: 'Shares',
            type: MetricType.SUM,
            description:
                'Number of times viewers shared a video with the Share button.',
        },
        {
            column: 'subscribers_gained',
            label: 'Subscribers gained',
            type: MetricType.SUM,
            description: 'Number of times viewers subscribed to the channel.',
            aiHint: "Filtered to one video, only counts subscriptions from that video's watch page.",
        },
        {
            column: 'subscribers_lost',
            label: 'Subscribers lost',
            type: MetricType.SUM,
            description:
                'Number of times viewers unsubscribed from the channel.',
            aiHint: "Filtered to one video, only counts unsubscribes from that video's watch page.",
        },
    ],
};

export const YOUTUBE_ANALYTICS_MODELS = [
    YOUTUBE_ANALYTICS_ACTIVITY_MODEL,
] as const;

export const [YOUTUBE_ANALYTICS_ACTIVITY_EXPLORE] = buildLiveExploreDefinitions(
    YOUTUBE_ANALYTICS_CATALOG,
    YOUTUBE_ANALYTICS_MODELS,
);

export const YOUTUBE_ANALYTICS_EXPLORES = [
    YOUTUBE_ANALYTICS_ACTIVITY_EXPLORE,
] as const;

export const youtubeAnalyticsModel: LiveModel<ApiConnectorType.YOUTUBE_ANALYTICS> =
    defineLiveCatalogModel({
        catalog: YOUTUBE_ANALYTICS_CATALOG,
        models: YOUTUBE_ANALYTICS_MODELS,
    });
