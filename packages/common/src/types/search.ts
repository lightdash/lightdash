import assertUnreachable from '../utils/assertUnreachable';
import { type ContentVerificationInfo } from './contentVerification';
import { type Dashboard } from './dashboard';
import { type DocumentSummary } from './document';
import { type Table } from './explore';
import { type Dimension, type Metric } from './field';
import { type ChartKind, type SavedChart } from './savedCharts';
import { type Space } from './space';
import { type SqlChart } from './sqlRunner';
import {
    type ValidationErrorChartResponse,
    type ValidationErrorDashboardResponse,
    type ValidationErrorTableResponse,
} from './validation';

type RankedItem = {
    search_rank: number;
};

export type SpaceSearchResult = Pick<Space, 'uuid' | 'name' | 'uuid'> &
    RankedItem;
export type DashboardSearchResult = Pick<
    Dashboard,
    'uuid' | 'name' | 'description' | 'spaceUuid' | 'projectUuid' | 'slug'
> & {
    validationErrors: {
        validationUuid: ValidationErrorDashboardResponse['validationUuid'];
        /** @deprecated Use validationUuid. Null for post-migration validations. */
        validationId: ValidationErrorDashboardResponse['validationId'];
    }[];
    viewsCount: number;
    firstViewedAt: string | null;
    lastModified: string | null;
    createdBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    lastUpdatedBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    charts: {
        uuid: string;
        name: string;
        description?: string;
        chartType: ChartKind;
        viewsCount: number;
        verification: ContentVerificationInfo | null;
    }[];
    verification: ContentVerificationInfo | null;
} & RankedItem;

export type DashboardChartSummary = DashboardSearchResult['charts'][number] & {
    exploreName: string;
};

export type SavedChartSearchResult = Pick<
    SavedChart,
    'uuid' | 'name' | 'description' | 'spaceUuid' | 'projectUuid' | 'slug'
> & {
    chartType: ChartKind;
    /** Owning dashboard for dashboard-owned chart definitions, else null. */
    dashboardUuid: string | null;
    validationErrors: {
        validationUuid: ValidationErrorChartResponse['validationUuid'];
        /** @deprecated Use validationUuid. Null for post-migration validations. */
        validationId: ValidationErrorChartResponse['validationId'];
    }[];
    chartSource: 'saved';
    viewsCount: number;
    firstViewedAt: string | null;
    lastModified: string | null;
    createdBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    lastUpdatedBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    verification: ContentVerificationInfo | null;
} & RankedItem;

export type SqlChartSearchResult = Pick<
    SqlChart,
    'name' | 'description' | 'slug'
> & {
    uuid: SqlChart['savedSqlUuid'];
    chartType: ChartKind;
    /** Owning dashboard for dashboard-owned chart definitions, else null. */
    dashboardUuid: string | null;
    spaceUuid: SqlChart['space']['uuid'];
    projectUuid: SqlChart['project']['projectUuid'];
    chartSource: 'sql';
    viewsCount: number;
    firstViewedAt: string | null;
    lastModified: string | null;
    createdBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    lastUpdatedBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    verification: ContentVerificationInfo | null;
} & RankedItem;

export type AllChartsSearchResult = Pick<
    SavedChartSearchResult,
    'uuid' | 'name' | 'description' | 'spaceUuid' | 'projectUuid' | 'slug'
> & {
    chartType: ChartKind;
    /** Owning dashboard for dashboard-owned chart definitions, else null. */
    dashboardUuid: string | null;
    chartSource: 'saved' | 'sql';
    viewsCount: number;
    firstViewedAt: string | null;
    lastModified: string | null;
    createdBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    lastUpdatedBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
    verification: ContentVerificationInfo | null;
} & RankedItem;

export type TableSearchResult = Pick<
    Table,
    'name' | 'label' | 'description' | 'requiredAttributes' | 'anyAttributes'
> & {
    explore: string;
    exploreLabel: string;
    regexMatchCount: number;
};

export type TableErrorSearchResult = Pick<
    TableSearchResult,
    'explore' | 'exploreLabel'
> & {
    validationErrors: {
        validationUuid: ValidationErrorTableResponse['validationUuid'];
        /** @deprecated Use validationUuid. Null for post-migration validations. */
        validationId: ValidationErrorTableResponse['validationId'];
    }[];
};

export type FieldSearchResult = Pick<
    Dimension | Metric,
    | 'name'
    | 'label'
    | 'description'
    | 'type'
    | 'fieldType'
    | 'table'
    | 'tableLabel'
> & {
    requiredAttributes?: Record<string, string | string[]>;
    anyAttributes?: Record<string, string | string[]>;
    tablesRequiredAttributes?: Record<
        string,
        Record<string, string | string[]>
    >;
    tablesAnyAttributes?: Record<string, Record<string, string | string[]>>;
    explore: string;
    exploreLabel: string;
    regexMatchCount: number;
};

export type DocumentSearchResult = Pick<
    DocumentSummary,
    'slug' | 'name' | 'description' | 'projectUuid' | 'spaceUuid'
> & {
    uuid: string;
    createdBy: { firstName: string; lastName: string; userUuid: string } | null;
} & RankedItem;

/** A space-owned composer chart; dashboard-owned ones are never searched. */
export type ComposerChartSearchResult = {
    uuid: string;
    slug: string;
    name: string;
    description: string | null;
    spaceUuid: string;
    projectUuid: string;
    /** From the latest version's chart config; null when it has no kind. */
    chartType: ChartKind | null;
    createdBy: { firstName: string; lastName: string; userUuid: string } | null;
} & RankedItem;

export type DataAppSearchResult = {
    uuid: string;
    slug: string;
    name: string;
    description: string;
    // Personal apps live outside any space, so spaceUuid is nullable.
    spaceUuid: string | null;
    projectUuid: string;
    viewsCount: number;
    createdBy: {
        firstName: string;
        lastName: string;
        userUuid: string;
    } | null;
} & RankedItem;

type PageResult = {
    uuid: string;
    name: string;
    url: string;
};
export type DashboardTabResult = {
    uuid: string; // Tab uuid
    name: string; // Tab name
    dashboardUuid: string;
    dashboardSlug: string;
    dashboardName: string;
    spaceUuid: string;
};
export type SearchResult =
    | SpaceSearchResult
    | DashboardSearchResult
    | DashboardTabResult
    | SavedChartSearchResult
    | SqlChartSearchResult
    | AllChartsSearchResult
    | TableErrorSearchResult
    | TableSearchResult
    | FieldSearchResult
    | PageResult
    | DataAppSearchResult
    | DocumentSearchResult
    | ComposerChartSearchResult;

export const isExploreSearchResult = (
    value: SearchResult,
): value is TableSearchResult | FieldSearchResult => 'explore' in value;

export const isFieldSearchResult = (
    value: SearchResult,
): value is FieldSearchResult => 'table' in value;

export const isTableErrorSearchResult = (
    value: SearchResult,
): value is TableErrorSearchResult =>
    'explore' in value && 'validationErrors' in value;

export const isSavedChartSearchResult = (
    value: SearchResult,
): value is SavedChartSearchResult =>
    'chartSource' in value && value.chartSource === 'saved';

export const isSqlChartSearchResult = (
    value: SearchResult,
): value is SqlChartSearchResult =>
    'chartSource' in value && value.chartSource === 'sql';

export const isDashboardSearchResult = (
    value: SearchResult,
): value is DashboardSearchResult => 'charts' in value;

export type SearchResults = {
    spaces: SpaceSearchResult[];
    dashboards: DashboardSearchResult[];
    savedCharts: SavedChartSearchResult[];
    sqlCharts: SqlChartSearchResult[];
    tables: (TableSearchResult | TableErrorSearchResult)[];
    fields: FieldSearchResult[];
    pages: PageResult[];
    dashboardTabs: DashboardTabResult[];
    dataApps: DataAppSearchResult[];
    documents: DocumentSearchResult[];
    composerCharts: ComposerChartSearchResult[];
};

export const getSearchResultId = (meta: SearchResult | undefined) => {
    if (!meta || isTableErrorSearchResult(meta)) {
        return '';
    }
    if (isExploreSearchResult(meta)) {
        if (isFieldSearchResult(meta)) {
            return `${meta.explore}.${meta.table}.${meta.name}`;
        }
        return `${meta.explore}.${meta.name}`;
    }
    return meta.uuid;
};

export enum SearchItemType {
    DASHBOARD = 'dashboard',
    DASHBOARD_TAB = 'dashboard_tab',
    CHART = 'saved_chart',
    SQL_CHART = 'sql_chart',
    SPACE = 'space',
    TABLE = 'table',
    FIELD = 'field',
    PAGE = 'page',
    DATA_APP = 'data_app',
    DOCUMENT = 'document',
    COMPOSER_CHART = 'composer_chart',
    SETTINGS = 'settings',
}

export function getSearchItemTypeFromResultKey(
    searchResultKey: keyof SearchResults,
) {
    switch (searchResultKey) {
        case 'spaces':
            return SearchItemType.SPACE;
        case 'dashboards':
            return SearchItemType.DASHBOARD;
        case 'savedCharts':
            return SearchItemType.CHART;
        case 'tables':
            return SearchItemType.TABLE;
        case 'fields':
            return SearchItemType.FIELD;
        case 'pages':
            return SearchItemType.PAGE;
        case 'sqlCharts':
            return SearchItemType.SQL_CHART;
        case 'dashboardTabs':
            return SearchItemType.DASHBOARD_TAB;
        case 'dataApps':
            return SearchItemType.DATA_APP;
        case 'documents':
            return SearchItemType.DOCUMENT;
        case 'composerCharts':
            return SearchItemType.COMPOSER_CHART;
        default:
            return assertUnreachable(
                searchResultKey,
                `unexpected search result key: ${searchResultKey}`,
            );
    }
}

export type SearchSource = 'omnibar' | 'ai_search_box';

export const MAX_SEARCH_LOG_QUERY_LENGTH = 500;

export const normalizeSearchQuery = (query: string): string =>
    query
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase()
        .slice(0, MAX_SEARCH_LOG_QUERY_LENGTH);

export const getSearchResultsCount = (results: SearchResults): number =>
    results.spaces.length +
    results.dashboards.length +
    results.savedCharts.length +
    results.sqlCharts.length +
    results.tables.length +
    results.fields.length +
    results.pages.length +
    results.dashboardTabs.length +
    results.dataApps.length +
    results.documents.length +
    results.composerCharts.length;

export type TrackSearchResultOpened = {
    searchSessionId: string;
    query?: string;
    source?: SearchSource;
    resultType: SearchItemType;
    resultId: string;
};

export type SearchFilters = {
    type?: string; // the type filter can be any string, but it should be one of the EntityType to be valid, see shouldSearchForType function
    fromDate?: string;
    toDate?: string;
    createdByUuid?: string;
    /** When true, only verified charts and dashboards are returned. */
    verifiedOnly?: boolean;
};
