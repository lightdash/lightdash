import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../../sdk';

// Search matches whole words, so only word matches are offered
export const GITHUB_TEXT_FILTERS = [
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
];

export const GITHUB_VALUE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

// A state is one qualifier; "not merged" has no single one
export const GITHUB_STATE_FILTERS = [FilterOperator.EQUALS];

export const GITHUB_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.LESS_THAN,
];

export const GITHUB_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

export const GITHUB_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    // Open-ended: the missing side is today or GitHub's first day
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

/** The columns pull requests and issues share, from GitHub search. */
const SEARCH_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'number',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'title',
        type: DimensionType.STRING,
        filterOperators: GITHUB_TEXT_FILTERS,
    }),
    column({
        vendorKey: 'url',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'author',
        type: DimensionType.STRING,
        filterOperators: GITHUB_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'assignee',
        type: DimensionType.STRING,
        filterOperators: GITHUB_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'labels',
        type: DimensionType.STRING,
        filterOperators: GITHUB_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'comments',
        type: DimensionType.NUMBER,
        filterOperators: GITHUB_NUMBER_FILTERS,
    }),
    column({
        vendorKey: 'created_at',
        type: DimensionType.DATE,
        filterOperators: GITHUB_DATE_FILTERS,
    }),
    column({
        vendorKey: 'updated_at',
        type: DimensionType.DATE,
        filterOperators: GITHUB_DATE_FILTERS,
    }),
    column({
        vendorKey: 'closed_at',
        type: DimensionType.DATE,
        filterOperators: GITHUB_DATE_FILTERS,
    }),
    column({
        vendorKey: 'search',
        type: DimensionType.STRING,
        filterOperators: GITHUB_TEXT_FILTERS,
    }),
    column({
        vendorKey: 'state',
        type: DimensionType.STRING,
        filterOperators: GITHUB_STATE_FILTERS,
    }),
];

/** GitHub search's total for the filters. */
const TOTAL_COUNT_COLUMN = column({
    vendorKey: 'total_count',
    type: DimensionType.NUMBER,
    filterOperators: [],
    regroup: ADDITIVE,
});

/** A table read through GitHub search: its total can't be split by a column. */
const toSearchTable = (
    name: string,
    columns: LiveCatalogColumn[],
): LiveCatalogTable => ({
    name,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            columns: [TOTAL_COUNT_COLUMN.key],
            with: columns.map(({ key }) => key),
            reason: "GitHub search returns one total, so Count can't be split by a dimension. Filter by it instead, or list rows without Count.",
            selectedOnly: true,
        },
    ],
    columns: [...columns, TOTAL_COUNT_COLUMN],
});

/** What GitHub offers: one repository's pull requests, issues and contributors. */
export const GITHUB_TABLES: LiveCatalogTable[] = [
    toSearchTable('pull_requests', [
        ...SEARCH_COLUMNS,
        column({
            vendorKey: 'draft',
            type: DimensionType.BOOLEAN,
            filterOperators: GITHUB_BOOLEAN_FILTERS,
        }),
        column({
            vendorKey: 'merged_at',
            type: DimensionType.DATE,
            filterOperators: GITHUB_DATE_FILTERS,
        }),
    ]),
    toSearchTable('issues', [
        ...SEARCH_COLUMNS,
        column({
            vendorKey: 'state_reason',
            type: DimensionType.STRING,
            filterOperators: GITHUB_STATE_FILTERS,
        }),
    ]),
    {
        name: 'contributors',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'author',
                type: DimensionType.STRING,
                filterOperators: GITHUB_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'week',
                type: DimensionType.DATE,
                filterOperators: GITHUB_DATE_FILTERS,
            }),
            column({
                vendorKey: 'commits',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
            column({
                vendorKey: 'additions',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
            column({
                vendorKey: 'deletions',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
        ],
    },
];

export const githubCatalog = defineLiveCatalog<ApiConnectorType.GITHUB>({
    kind: 'records',
    tables: GITHUB_TABLES,
});
