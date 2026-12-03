import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    MetricType,
} from '@lightdash/common';
import {
    ADDITIVE,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    NON_ADDITIVE,
    ratio,
    type LiveCatalog,
    type LiveDefaultModel,
    type LiveModel,
} from '../../sdk';

export const SEARCH_CONSOLE_STRING_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    // Matched with includingRegex
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    // Search Console never reports empty values, so this always holds
    FilterOperator.NOT_NULL,
];

export const SEARCH_CONSOLE_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    // Open-ended: the missing side is today or the earliest retained day
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

const stringColumn = (vendorKey: string) =>
    column({
        vendorKey,
        type: DimensionType.STRING,
        filterOperators: SEARCH_CONSOLE_STRING_FILTERS,
    });

/** What the Search Analytics API reports for one site. */
export const SEARCH_CONSOLE_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
        {
            name: 'performance',
            maxDimensions: null,
            maxMetrics: null,
            dateRange: { column: 'date', defaultDays: 28 },
            incompatible: [
                {
                    columns: ['search_appearance'],
                    with: ['date', 'query', 'page', 'country', 'device'],
                    reason: 'Search Console splits by search appearance only on its own, with no other dimension.',
                    selectedOnly: true,
                },
            ],
            columns: [
                column({
                    vendorKey: 'date',
                    type: DimensionType.DATE,
                    filterOperators: SEARCH_CONSOLE_DATE_FILTERS,
                }),
                stringColumn('query'),
                stringColumn('page'),
                stringColumn('country'),
                stringColumn('device'),
                stringColumn('searchAppearance'),
                column({
                    vendorKey: 'search_type',
                    type: DimensionType.STRING,
                    filterOperators: [FilterOperator.EQUALS],
                }),
                // Additivity per the Search Analytics docs
                // (https://developers.google.com/webmaster-tools/v1/searchanalytics/query,
                // https://support.google.com/webmasters/answer/7042828): clicks and
                // impressions are counts, CTR is clicks / impressions and position is an
                // impression-weighted average, which summed rows can't rebuild. Search
                // Analytics can't filter on metrics.
                column({
                    vendorKey: 'clicks',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
                column({
                    vendorKey: 'impressions',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
                column({
                    vendorKey: 'ctr',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ratio('clicks', 'impressions'),
                }),
                column({
                    vendorKey: 'position',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: NON_ADDITIVE,
                }),
            ],
        },
    ],
};

const SEARCH_CONSOLE_PERFORMANCE_MODEL: LiveDefaultModel = {
    name: 'performance',
    table: 'performance',
    label: 'Search performance',
    description:
        'Google Search clicks, impressions, click-through rate and average position for one Search Console site. Dates are in Pacific Time.',
    aiHint: 'Without a Date filter the query reads the last 28 days; the last two or three days are incomplete. Search type defaults to web; filter it to exactly one of web, image, video or news. Search appearance can only be used on its own, with no other dimension (filtering by other dimensions is fine). Google hides rare queries for privacy, so totals by Query are lower than site totals. Splitting or filtering by Page counts impressions per page, so totals by page can exceed site totals. CTR and Average position are not additive.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the search, in Pacific Time.',
            aiHint: 'Without a date filter the query reads the last 28 days. The last two or three days are incomplete.',
        },
        {
            column: 'query',
            label: 'Query',
            description: 'What people searched for on Google.',
            aiHint: 'Google hides rare queries for privacy, so totals by query are lower than site totals.',
        },
        {
            column: 'page',
            label: 'Page',
            description: 'URL of the page shown in the search result.',
            aiHint: 'Splitting or filtering by page counts impressions per page, so a result showing two of your pages counts twice.',
        },
        {
            column: 'country',
            label: 'Country',
            description:
                'Country of the searcher, as a three-letter code such as USA.',
        },
        {
            column: 'device',
            label: 'Device',
            description:
                'Device the search was made on: DESKTOP, MOBILE or TABLET.',
        },
        {
            column: 'search_appearance',
            label: 'Search appearance',
            description:
                'Search result feature the site appeared with, such as product snippets or videos.',
            aiHint: "Values are Google's codes, such as PRODUCT_SNIPPETS, VIDEO or AMP_BLUE_LINK. Usable only on its own, with no other selected dimension.",
        },
        {
            column: 'search_type',
            label: 'Search type',
            description:
                'Which Google results the numbers come from: web, image, video or news.',
            aiHint: 'Filter it to one type; without a filter it reads web.',
        },
    ],
    metrics: [
        {
            column: 'clicks',
            label: 'Clicks',
            type: MetricType.SUM,
            description:
                'Number of clicks from Google Search results to the site.',
        },
        {
            column: 'impressions',
            label: 'Impressions',
            type: MetricType.SUM,
            description:
                'Number of times a link to the site appeared in search results.',
        },
        {
            column: 'ctr',
            label: 'Click-through rate',
            type: MetricType.NUMBER,
            description: 'Clicks as a share of impressions.',
            aiHint: 'A ratio: never sum or average rows.',
            format: '0.00%',
        },
        {
            column: 'position',
            label: 'Average position',
            type: MetricType.AVERAGE,
            description:
                'Average top position of the site in search results, where 1 is the top.',
            aiHint: 'Weighted by impressions; never sum it.',
            format: '0.0',
        },
    ],
};

export const SEARCH_CONSOLE_MODELS = [
    SEARCH_CONSOLE_PERFORMANCE_MODEL,
] as const;

export const [SEARCH_CONSOLE_PERFORMANCE_EXPLORE] = buildLiveExploreDefinitions(
    SEARCH_CONSOLE_CATALOG,
    SEARCH_CONSOLE_MODELS,
);

export const SEARCH_CONSOLE_EXPLORES = [
    SEARCH_CONSOLE_PERFORMANCE_EXPLORE,
] as const;

export const searchConsoleModel: LiveModel<ApiConnectorType.SEARCH_CONSOLE> =
    defineLiveCatalogModel({
        catalog: SEARCH_CONSOLE_CATALOG,
        models: SEARCH_CONSOLE_MODELS,
    });
