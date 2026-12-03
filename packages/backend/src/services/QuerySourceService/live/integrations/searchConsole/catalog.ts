import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    ratio,
    type LiveCatalogTable,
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
export const SEARCH_CONSOLE_TABLES: LiveCatalogTable[] = [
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
];

export const searchConsoleCatalog =
    defineLiveCatalog<ApiConnectorType.SEARCH_CONSOLE>({
        kind: 'reports',
        tables: SEARCH_CONSOLE_TABLES,
    });
