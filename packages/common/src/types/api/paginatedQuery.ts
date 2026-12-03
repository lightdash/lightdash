import { type ParametersValuesMap, type PivotConfiguration } from '../..';
import type { QueryExecutionContext } from '../analytics';
import type { ConditionalFormattingConfig } from '../conditionalFormatting';
import type { DocumentQueryReference } from '../document';
import type { DownloadFileType, XlsxExportContent } from '../downloadFile';
import type { AndFilterGroup, DashboardFilters, Filters } from '../filter';
import { type MergeQuery, type MetricSourcedMergeQuery } from '../mergeQuery';
import type { MetricQueryRequest, SortField } from '../metricQuery';
import type { PivotConfig } from '../pivot';
import type {
    ApiSourcePayload,
    ExternalSourceTableReference,
    QuerySourceTableName,
} from '../querySources';
import type { DateGranularity } from '../timeFrames';
import type { UUID } from './uuid';

type CommonExecuteQueryRequestParams = {
    context?: QueryExecutionContext;
    invalidateCache?: boolean;
    usePreAggregateCache?: boolean;
    parameters?: ParametersValuesMap;
};

export type DateZoom = {
    granularity?: DateGranularity | string;
    xAxisFieldId?: string;
};

export type ExecuteAsyncMetricQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        query: Omit<MetricQueryRequest, 'csvLimit'>;
        /**
         * Export row limit, same contract as the saved-chart endpoints:
         * - undefined: run with `query.limit`
         * - null: all results, capped by the org's CSV cells limit
         * - number: that many rows, capped by the org's CSV cells limit
         */
        limit?: number | null | undefined;
        dateZoom?: DateZoom;
        pivotConfiguration?: PivotConfiguration;
        // Filters whose target field is absent from the query's explore are
        // dropped silently — an app may run queries against multiple explores
        // and one mismatch shouldn't break the others.
        dashboardFilters?: DashboardFilters;
    };

export type ExecuteAsyncSavedChartRequestParams =
    CommonExecuteQueryRequestParams & {
        chartUuid: string;
        versionUuid?: string;
        limit?: number | null | undefined;
        pivotResults?: boolean;
        /** Overrides the saved chart's native pivot with a caller-derived layout. */
        pivotConfiguration?: PivotConfiguration;
        // ANDed onto the chart's own filters server-side (narrowing only).
        filters?: Filters;
        // Filters whose target field is absent from the chart's explore are
        // dropped silently — a dashboard hosting a data-app tile filters
        // across explores and one mismatch shouldn't break the linked chart.
        dashboardFilters?: DashboardFilters;
        // Run the caller's own unpublished chart draft instead of the
        // published chart; ignored when a chart version is requested
        includeUnpublishedDraft?: boolean;
    };

export type ExecuteAsyncDashboardChartRequestParams =
    CommonExecuteQueryRequestParams & {
        chartUuid: string;
        tileUuid: string;
        dashboardUuid: string;
        dashboardFilters: DashboardFilters;
        dashboardSorts: SortField[];
        dateZoom?: DateZoom;
        limit?: number | null | undefined;
        pivotResults?: boolean;
        /**
         * The keys this tile keeps as its own, sent with `parameters` when the
         * app resolved the tile's parameter controls. A signed-in user's
         * request is then used as sent, not resolved from the saved controls.
         */
        excludedParameterKeys?: string[];
        // Run the caller's own unpublished chart draft instead of the
        // published chart, so a tile matches what the author sees
        includeUnpublishedDraft?: boolean;
    };

/**
 * The parts of a dashboard tile's query request a headless render replays so
 * the picture matches the tile: same filters, sorts, date zoom and parameters,
 * authorized through the dashboard like the tile itself.
 */
export type DashboardTileRenderRequest = Pick<
    ExecuteAsyncDashboardChartRequestParams,
    | 'dashboardUuid'
    | 'tileUuid'
    | 'dashboardFilters'
    | 'dashboardSorts'
    | 'dateZoom'
    | 'parameters'
    | 'excludedParameterKeys'
>;

/** Saved-chart and dashboard-chart runs both carry the chart they rendered. */
export const isExecuteAsyncChartRequestParams = (
    params: ExecuteAsyncQueryRequestParams,
): params is
    | ExecuteAsyncSavedChartRequestParams
    | ExecuteAsyncDashboardChartRequestParams =>
    'chartUuid' in params && typeof params.chartUuid === 'string';

export const isExecuteAsyncDashboardChartRequestParams = (
    params: ExecuteAsyncQueryRequestParams,
): params is ExecuteAsyncDashboardChartRequestParams =>
    isExecuteAsyncChartRequestParams(params) && 'dashboardUuid' in params;

/** A merge run: the spec that produced it, recorded verbatim. */
export type ExecuteAsyncMergeQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        /**
         * Warehouse-side merges are metric-sourced by construction, so this
         * member keeps the strict shape it always had; merges that reference
         * existing results record as ExecuteAsyncComposeMergeQueryRequestParams
         * instead (expand-only: the echo in query history only gains branches).
         */
        mergeQuery: MetricSourcedMergeQuery;
        pivotConfiguration?: PivotConfiguration;
    };

/** A compose-engine merge run, which may reference existing results. */
export type ExecuteAsyncComposeMergeQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        mergeQuery: MergeQuery;
        pivotConfiguration?: PivotConfiguration;
    };

export type ExecuteAsyncSqlQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        sql: string;
        limit?: number;
        pivotConfiguration?: PivotConfiguration;
        warehouseConnectionUuid?: string | null;
    };

export type EstimateAsyncMetricQueryRequestParams = {
    query: Omit<MetricQueryRequest, 'csvLimit'>;
    dateZoom?: DateZoom;
    pivotConfiguration?: PivotConfiguration;
    parameters?: ParametersValuesMap;
    usePreAggregateCache?: boolean;
};

export type EstimateAsyncSqlQueryRequestParams = {
    sql: string;
    limit?: number;
    parameters?: ParametersValuesMap;
    warehouseConnectionUuid?: string | null;
};

export type ExecuteAsyncComposeSqlQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        sql: string;
        limit?: number;
        /**
         * Results of other async queries exposed to the SQL as tables,
         * keyed by table name: {"orders": "<queryUuid>"} lets the SQL run
         * SELECT * FROM orders. Each referenced query is authorized with the
         * same access checks as fetching its results by uuid; references to
         * still-running queries are waited on before this query executes.
         *
         * Typed Record<string, UUID> (not Record<string, string>) on purpose:
         * TSOA compiles a string-valued record to an empty object literal and
         * validation then strips every key; a ref-aliased value type keeps
         * additionalProperties intact (and validates the uuid format).
         */
        references?: Record<string, UUID>;
    };

/** A query sent live to an external API; stored so query history shows what ran. */
export type ExecuteAsyncApiQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        connectionUuid: string;
        payload: ApiSourcePayload;
        limit?: number;
    };

/** Python `run(inputs, params)` over other async queries' results, executed in a sandbox. */
export type ExecuteAsyncPythonQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        /**
         * Python source defining `run(inputs: dict[str, pandas.DataFrame], params: dict) -> pandas.DataFrame`.
         * Each key of `references` is exposed in `inputs` as a DataFrame.
         */
        code: string;
        /** Maximum rows kept from the returned DataFrame; the rest are dropped and the result marked truncated. */
        limit?: number;
        /**
         * Results of other async queries exposed to the code as DataFrames, keyed
         * by input name: {"orders": "<queryUuid>"} is read as inputs["orders"].
         * Typed Record<string, UUID> for the same TSOA reason as compose SQL.
         */
        references: Record<string, UUID>;
    };

export type ExecuteAsyncExternalSqlQueryRequestParams =
    CommonExecuteQueryRequestParams & {
        sql: string;
        limit?: number;
        /** Table alias to external table SQL name or UUID. */
        tables: Record<QuerySourceTableName, ExternalSourceTableReference>;
    };

export type ExecuteAsyncUnderlyingDataRequestParams =
    CommonExecuteQueryRequestParams & {
        underlyingDataSourceQueryUuid: string;
        underlyingDataItemId?: string;
        filters: Filters;
        dateZoom?: DateZoom;
        limit?: number | null;
        sorts?: SortField[];
    };

export type ExecuteAsyncSqlChartByUuidRequestParams =
    CommonExecuteQueryRequestParams & {
        savedSqlUuid: string;
        limit?: number;
    };

export type ExecuteAsyncSqlChartBySlugRequestParams =
    CommonExecuteQueryRequestParams & {
        slug: string;
        limit?: number;
    };

export type ExecuteAsyncSqlChartRequestParams =
    | ExecuteAsyncSqlChartByUuidRequestParams
    | ExecuteAsyncSqlChartBySlugRequestParams;

export const isExecuteAsyncSqlChartByUuidParams = (
    params: ExecuteAsyncSqlChartRequestParams,
): params is ExecuteAsyncSqlChartByUuidRequestParams =>
    'savedSqlUuid' in params;

type ExecuteAsyncDashboardSqlChartCommonParams =
    CommonExecuteQueryRequestParams & {
        dashboardUuid: string;
        tileUuid: string;
        dashboardFilters: DashboardFilters;
        dashboardSorts: SortField[];
        limit?: number;
        /** As on the dashboard chart request */
        excludedParameterKeys?: string[];
    };

export type ExecuteAsyncDashboardSqlChartByUuidRequestParams =
    ExecuteAsyncDashboardSqlChartCommonParams & {
        savedSqlUuid: string;
    };

export type ExecuteAsyncDashboardSqlChartBySlugRequestParams =
    ExecuteAsyncDashboardSqlChartCommonParams & {
        slug: string;
    };

export type ExecuteAsyncDashboardSqlChartRequestParams =
    | ExecuteAsyncDashboardSqlChartByUuidRequestParams
    | ExecuteAsyncDashboardSqlChartBySlugRequestParams;

export const isExecuteAsyncDashboardSqlChartByUuidParams = (
    params: ExecuteAsyncDashboardSqlChartRequestParams,
): params is ExecuteAsyncDashboardSqlChartByUuidRequestParams =>
    'savedSqlUuid' in params;

export type DownloadAsyncQueryResultsRequestParams = {
    queryUuid: string;
    type?: DownloadFileType;
    onlyRaw?: boolean;
    showTableNames?: boolean;
    customLabels?: Record<string, string>;
    columnOrder?: string[];
    hiddenFields?: string[];
    pivotConfig?: PivotConfig;
    exportPivotedData?: boolean;
    attachmentDownloadName?: string;
    conditionalFormattings?: ConditionalFormattingConfig[];
    showColumnTotals?: boolean;
    xlsxContent?: XlsxExportContent;
    showSubtotals?: boolean;
};

export type FieldValueSearchAggregate = 'max' | 'min';

export type ExecuteAsyncFieldValueSearchRequestParams =
    CommonExecuteQueryRequestParams & {
        table: string;
        fieldId: string;
        search: string;
        limit?: number;
        filters?: AndFilterGroup;
        forceRefresh?: boolean;
        /** Returns the field's single largest or smallest value; `search`, `limit` and `filters` are ignored. */
        aggregate?: FieldValueSearchAggregate;
    };

export type ExecuteAsyncQueryRequestParams = (
    | ExecuteAsyncMetricQueryRequestParams
    | ExecuteAsyncMergeQueryRequestParams
    | ExecuteAsyncComposeMergeQueryRequestParams
    | ExecuteAsyncSqlQueryRequestParams
    | ExecuteAsyncComposeSqlQueryRequestParams
    | ExecuteAsyncPythonQueryRequestParams
    | ExecuteAsyncApiQueryRequestParams
    | ExecuteAsyncSavedChartRequestParams
    | ExecuteAsyncDashboardChartRequestParams
    | ExecuteAsyncUnderlyingDataRequestParams
    | ExecuteAsyncDashboardSqlChartRequestParams
    | ExecuteAsyncFieldValueSearchRequestParams
) & {
    documentSource?: DocumentQueryReference;
    /** Server-assigned provenance for queries authorized through a data app. */
    dataAppSource?: { appUuid: UUID; version: number };
};

// Recovers dateZoom from a persisted request-parameters union without duck-typing at call sites.
export const getDateZoomFromRequestParameters = (
    params: ExecuteAsyncQueryRequestParams | undefined,
): DateZoom | undefined =>
    params && 'dateZoom' in params ? params.dateZoom : undefined;

/**
 * Kinds of totals derivable from an executed pivot query.
 */
export type CalculateTotalKind =
    | 'grandTotal'
    | 'columnTotal'
    | 'rowTotal'
    | 'columnSubtotal'
    | 'rowSubtotal';

export type ExecuteAsyncCalculateTotalRequestParams = {
    kind: CalculateTotalKind;
    // Required for subtotal kinds: the dimensions this subtotal level groups
    // by. Column subtotals also add the pivot groupBy columns.
    subtotalDimensions?: string[];
    invalidateCache?: boolean;
};
