import {
    type ApiErrorDetail,
    type DashboardFilters,
    type DateZoom,
    type ItemsMap,
    type MetricQuery,
    type ParametersValuesMap,
    type TableCalculationMetadata,
} from '@lightdash/common';
import { type InfiniteQueryResults } from '../../../hooks/useQueryResults';

/** What an editor derives its config from; not stored, so selectors take it as their second argument */
export type VisualizationInputs = {
    resultsData:
        | (InfiniteQueryResults & {
              metricQuery?: MetricQuery;
              fields?: ItemsMap;
              resolvedTimezone?: string;
          })
        | undefined;
    itemsMap: ItemsMap | undefined;
    colorPalette: string[];
    columnOrder: string[];
    pivotDimensions: string[] | undefined;
    initialPivotRows: string[] | undefined;
    /** Values formats read: the query's values plus each resolved range's `.start` and `.end` */
    parameters: ParametersValuesMap | undefined;
    /** The query's values as requests and links carry them: each range as its rule */
    queryParameters: ParametersValuesMap | undefined;
    unsavedMetricQuery: MetricQuery | undefined;
    tableCalculationsMetadata: TableCalculationMetadata[] | undefined;
    dashboardFilters: DashboardFilters | undefined;
    invalidateCache: boolean | undefined;
    isLoading: boolean;
    minimal: boolean;
    getGroupColor: (groupPrefix: string, groupName: string) => string;
    savedChartUuid: string | undefined;
    apiErrorDetail: ApiErrorDetail | null | undefined;
    isDashboard: boolean | undefined;
    isEditMode: boolean | undefined;
    hasExplorerStore: boolean;
    // Resolved timezone for formatting (undefined when EnableTimezoneSupport flag is off)
    resolvedTimezone: string | undefined;
    // Date-zoom granularity applied by the surface (dashboards); undefined elsewhere.
    dateZoom: DateZoom | undefined;
};
