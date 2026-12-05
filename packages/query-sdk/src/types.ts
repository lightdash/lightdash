/**
 * Core types for the Lightdash SDK.
 */

// --- Filter types ---

export type UnitOfTime = 'days' | 'weeks' | 'months' | 'quarters' | 'years';

export type FilterValue = string | number | boolean;

export type FilterOperator =
    | 'equals'
    | 'notEquals'
    | 'greaterThan'
    | 'greaterThanOrEqual'
    | 'lessThan'
    | 'lessThanOrEqual'
    | 'isNull'
    | 'notNull'
    | 'startsWith'
    | 'endsWith'
    | 'include'
    | 'doesNotInclude'
    | 'inThePast'
    | 'notInThePast'
    | 'inTheNext'
    | 'inTheCurrent'
    | 'notInTheCurrent'
    | 'inBetween'
    | 'notInBetween';

export type Filter = {
    field: string;
    operator: FilterOperator;
    value?: FilterValue | FilterValue[];
    unit?: UnitOfTime;
    /**
     * For relative date filters (`inThePast`, `notInThePast`, etc.), restrict
     * the range to fully completed periods. e.g. `inThePast` + `unit: 'weeks'`
     * + `completed: true` means "the last N completed weeks" — the current,
     * in-progress week is excluded.
     */
    completed?: boolean;
};

export type Sort = {
    field: string;
    direction: 'asc' | 'desc';
};

// --- Table calculation types ---

export type TableCalculation = {
    /** Internal name of the table calculation (used as the field ID in results) */
    name: string;
    /** Display name shown in the UI */
    displayName: string;
    /** SQL expression for the calculation */
    sql: string;
};

// --- Additional metric types ---

export type MetricType =
    | 'average'
    | 'count'
    | 'count_distinct'
    | 'sum'
    | 'sum_distinct'
    | 'min'
    | 'max'
    | 'number'
    | 'median'
    | 'percentile';

export type AdditionalMetric = {
    /** Internal name of the metric (used as the field ID in results) */
    name: string;
    /** Display label */
    label?: string;
    /** Table the metric belongs to */
    table: string;
    /** Aggregation type */
    type: MetricType;
    /** SQL expression (e.g., ${TABLE}.column_name) */
    sql: string;
    /** Description of what the metric measures */
    description?: string;
};

// --- Custom dimension types ---

export type CustomDimension = {
    /** Unique ID for the custom dimension */
    id: string;
    /** Internal name */
    name: string;
    /** Table the dimension belongs to */
    table: string;
    /** SQL expression */
    sql: string;
    /** The dimension type */
    dimensionId: string;
};

// --- Parameter types ---

/** A `date_range` parameter's value: a relative period, or two `YYYY-MM-DD` dates */
export type DateRangeParameterValue =
    | {
          operator: 'inThePast' | 'inTheNext';
          values: number[];
          settings: { unitOfTime: UnitOfTime; completed: boolean };
      }
    | {
          operator: 'inTheCurrent';
          values: number[];
          settings: { unitOfTime: Exclude<UnitOfTime, 'days'> };
      }
    | {
          operator: 'inBetween';
          values: [string, string];
          settings: null;
      };

/** A single Lightdash parameter value (`${lightdash.parameters.X}` substitution) */
export type ParameterValue =
    | string
    | number
    | string[]
    | number[]
    | DateRangeParameterValue;

/** Map of parameter name to value, passed at query time */
export type ParametersValuesMap = Record<string, ParameterValue>;

// --- Internal types (used by transport) ---

export type InternalFilterDefinition = {
    fieldId: string;
    operator: string;
    values: FilterValue[];
    settings: { unitOfTime: UnitOfTime; completed?: boolean } | null;
};

export type QueryDefinition = {
    exploreName: string;
    dimensions: string[];
    metrics: string[];
    /** Dimension (WHERE) filters added with `.filters()`. */
    filters: InternalFilterDefinition[];
    /** Metric (HAVING) filters added with `.metricFilters()`. Optional for definitions built by older SDK versions. */
    metricFilters?: InternalFilterDefinition[];
    sorts: { fieldId: string; descending: boolean }[];
    tableCalculations: TableCalculation[];
    additionalMetrics: AdditionalMetric[];
    customDimensions: CustomDimension[];
    limit: number;
    /**
     * Lightdash parameter values (`${lightdash.parameters.X}` substitutions).
     * Sent at the top level of the API request body, not nested under `query`.
     */
    parameters?: ParametersValuesMap;
    /** Human-readable label for dev tools / query inspector (not sent to the API) */
    label?: string;
};

// --- Query results ---

export type ColumnType = 'string' | 'number' | 'date' | 'timestamp' | 'boolean';

/**
 * A link pattern declared on the field in the semantic layer (`urls:` in the
 * model YAML). `url` is a template: `${value.raw}` / `${value.formatted}` is
 * the cell's own value, `${row.<table>.<field>.raw}` (or `.formatted`)
 * references another field in the same result row, and a `| url_encode`
 * filter URL-encodes the substituted value. Resolve with `resolveColumnUrls`.
 */
export type ColumnUrl = {
    label: string;
    url: string;
};

export type Column = {
    name: string;
    label: string;
    type: ColumnType;
    /**
     * The API field id (`<table>_<field>`), preserved across result paths so
     * `${row.<table>.<field>}` url references resolve to the right column
     * even where names are qualified differently (underlying data, joins).
     */
    fieldId?: string;
    /** Link patterns for this field's values; render cells as links when set. */
    urls?: ColumnUrl[];
};

export type Row = Record<string, string | number | boolean | null>;

export type FormatFunction = (row: Row, fieldId: string) => string;

/** A live source result cut off at a row limit; see `QueryResult.truncated`. */
export type QueryResultTruncation = {
    /** Rows returned. */
    rowCount: number;
    /** Most rows one query to this source can return. */
    maxRows: number;
    message: string;
};

export type QueryResult = {
    rows: Row[];
    columns: Column[];
    format: FormatFunction;
    /** Total rows returned by the source query, across all fetched pages. */
    totalResults?: number;
    /** Async query UUID for the source query. Useful for debugging and advanced flows. */
    queryUuid?: string;
    /**
     * Set when a live source returned only the first rows: the query hit
     * its row limit or the integration's cap and the source has more.
     * `message` is the sentence Lightdash shows for it.
     */
    truncated?: QueryResultTruncation;
    /**
     * Row key for each qualified Lightdash field id (`orders_status` →
     * `status`). Lets host features that speak field ids find the row.
     */
    rowKeys?: Record<string, string>;
    /**
     * Fetch raw rows behind an aggregated metric value from this query result.
     * Available when the transport supports Lightdash underlying-data queries.
     */
    getUnderlyingData?: (
        options: UnderlyingDataOptions,
    ) => Promise<UnderlyingDataResult>;
    /**
     * Schedule a backend CSV/XLSX export for rows behind an aggregated metric
     * value from this query result.
     */
    downloadUnderlyingData?: (
        options: DownloadUnderlyingDataOptions,
    ) => Promise<DownloadResultsResult>;
    /**
     * Schedule a backend CSV/XLSX export for this query result.
     * Available when the transport supports Lightdash download jobs.
     */
    downloadResults?: (
        options?: DownloadResultsOptions,
    ) => Promise<DownloadResultsResult>;
    /**
     * How the saved chart is drawn, as stored in Lightdash. Only set on
     * `savedChart(...)` results, and absent on hosts that predate it.
     */
    chartVisualization?: SavedChartVisualization;
};

/**
 * A saved chart's stored visualization settings, passed through raw.
 * Structural copy of `@lightdash/common`'s `SavedChartVisualization`; the
 * shape of `chartConfig.config` depends on `chartConfig.type` (e.g. `cartesian`
 * carries `layout.xField` / `layout.yField` and `eChartsConfig.series`).
 */
export type SavedChartVisualization = {
    chartConfig: { type: string; config?: Record<string, unknown> };
    pivotConfig?: { columns: string[]; rows?: string[] };
    tableConfig: { columnOrder: string[] };
};

export type DownloadResultsFileType = 'csv' | 'xlsx';

export type DownloadResultsValues = 'formatted' | 'raw';

export type DownloadResultsLimit = 'table' | 'all' | number;

export type DownloadResultsOptions = {
    /** Export file type. Defaults to CSV. */
    fileType?: DownloadResultsFileType;
    /** Formatted display values or raw values. Defaults to formatted. */
    values?: DownloadResultsValues;
    /** Current table rows, all results, or a custom row count. Defaults to table. */
    limit?: DownloadResultsLimit;
    /** Download filename without extension. */
    filename?: string;
    /** Whether to trigger a browser download when the job completes. Defaults to true. */
    autoDownload?: boolean;
};

export type DownloadResultsResult = {
    queryUuid: string;
    jobId: string;
    fileUrl: string;
    fileType: DownloadResultsFileType;
    truncated: boolean;
};

export type DownloadUnderlyingDataOptions = Omit<
    UnderlyingDataOptions,
    'limit'
> &
    DownloadResultsOptions;

export type UnderlyingDataOptions = {
    /** Row object from this query result. */
    row: Row;
    /** Metric from the source query, using the same field name passed to `.metrics()`. */
    metric: string;
    /** Maximum raw rows to return. Defaults to the backend's underlying-data limit. */
    limit?: number | null;
};

export type UnderlyingDataResult = {
    rows: Row[];
    columns: Column[];
    format: FormatFunction;
    queryUuid: string;
};

// --- Viz underlying data ---

/**
 * Bridge-only virtual route for viz underlying-data click intents. Duplicated
 * from `@lightdash/common` (`APP_SDK_VIZ_UNDERLYING_DATA_PATH`) — this package
 * must not depend on common. The path only resolves behind the host's
 * postMessage bridge, which rewrites it into the real underlying-data request;
 * on a direct-API transport it fails with a plain HTTP error.
 */
export const VIZ_UNDERLYING_DATA_PATH = '/__sdk/viz/underlying-data';

/**
 * Bridge-only virtual route for opening the host's underlying-data dialog.
 * Separate from `VIZ_UNDERLYING_DATA_PATH` so deployed bundles can keep using
 * the legacy fetch/download contract while current bundles delegate the UI to
 * Lightdash.
 */
export const VIZ_UNDERLYING_DATA_OPEN_PATH = '/__sdk/viz/underlying-data/open';

/** Host-owned subtotal execution for reusable chart types. */
export const VIZ_SUBTOTALS_PATH = '/__sdk/viz/subtotals';

export type VizSubtotalsRequest = {
    level: number;
    parentValues: Array<string | number | boolean | null>;
};

export type VizSubtotalsResult = {
    rows: Record<string, { value?: { raw?: unknown; formatted?: string } }>[];
};

/**
 * Semantic click intent a viz sends to the host: the untransformed source row
 * (as received from `useVizContext().rows`) and the declared field NAME bound
 * to the clicked metric slot. The host resolves everything else.
 */
export type VizUnderlyingDataIntent = {
    row: Record<
        string,
        { value?: { raw?: unknown; formatted?: string } } | undefined
    >;
    metric: string;
    /** The clicked query field id when `metric` is a multi-field slot. */
    fieldId?: string;
    limit?: number | null;
};

/**
 * Bridge-only virtual route for viz drill-down click intents. Duplicated from
 * `@lightdash/common` (`APP_SDK_VIZ_DRILL_DOWN_PATH`) — this package must not
 * depend on common. The host answers it directly (opens its drill dialog);
 * nothing is forwarded to the API. On a direct-API transport it fails with a
 * plain HTTP error.
 */
export const VIZ_DRILL_DOWN_PATH = '/__sdk/viz/drill-down';

/**
 * Drill click intent a viz sends to the host: the untransformed source row
 * (as received from `useVizContext().rows`) and the declared field NAME bound
 * to the clicked metric slot. The host resolves everything else and owns all
 * subsequent UI.
 */
export type VizDrillDownIntent = {
    row: Record<
        string,
        { value?: { raw?: unknown; formatted?: string } } | undefined
    >;
    metric: string;
    /** The clicked query field id when `metric` is a multi-field slot. */
    fieldId?: string;
};

/**
 * Bridge-only virtual route for the host-rendered data-point action menu.
 * Duplicated from `@lightdash/common` (`APP_SDK_VIZ_POINT_MENU_PATH`) — this
 * package must not depend on common. The host answers it directly (renders
 * its native context menu over the iframe); nothing is forwarded to the API.
 */
export const VIZ_POINT_MENU_PATH = '/__sdk/viz/point-menu';

/**
 * Data-point menu intent: the untransformed source row and metric slot (as
 * for drill-down), plus the click position in the iframe's client
 * coordinates so the host can place the menu.
 */
export type VizPointMenuIntent = {
    row: Record<
        string,
        { value?: { raw?: unknown; formatted?: string } } | undefined
    >;
    metric: string;
    /** The clicked query field id when `metric` is a multi-field slot. */
    fieldId?: string;
    x: number;
    y: number;
};

/** `shown: false` means the host had no applicable action for this point. */
export type VizPointMenuResult = { shown: boolean };

/**
 * Host-answered virtual route returning an explore's base table. Duplicated
 * from `@lightdash/common` (`APP_SDK_EXPLORE_BASE_TABLE_PATH`) — this package
 * must not depend on common. The bridge and the CLI preview proxy answer it;
 * the backend has no such route.
 */
export const EXPLORE_BASE_TABLE_PATH = '/__sdk/explore-base-table';

export type ExploreBaseTableRequest = { exploreName: string };

export type ExploreBaseTableResult = { baseTable: string | null };

/**
 * Host-answered virtual route returning the saved charts in a space.
 * Duplicated from `@lightdash/common` (`APP_SDK_SPACE_CHARTS_PATH`) — this
 * package must not depend on common. The bridge and the CLI preview proxy
 * answer it with the viewer's own credentials; the backend has no such route.
 */
export const SPACE_CHARTS_PATH = '/__sdk/space-charts';

export type SpaceChartsRequest = { space: string };

/** One saved chart in a space, as listed by `useSpaceCharts`. */
export type SpaceChartSummary = {
    uuid: string;
    name: string;
    description: string | null;
    /** e.g. `line`, `vertical_bar`, `table` — null on older charts. */
    chartKind: string | null;
    slug: string | null;
    /** ISO timestamp of the chart's last save. */
    updatedAt: string | null;
};

export type SpaceChartsResult = {
    /** Null when the space doesn't exist or the viewer can't access it. */
    space: { uuid: string; name: string; slug: string } | null;
    charts: SpaceChartSummary[];
};

// --- Client config ---

export type LightdashClientConfig = {
    /** Lightdash instance URL */
    baseUrl: string;
    /** Project UUID */
    projectUuid: string;
    /** API key (PAT or scoped token) */
    apiKey: string;
    /** Use relative /api paths instead of baseUrl (for dev proxy setups) */
    useProxy?: boolean;
    /**
     * The data app this client runs as. Needed by `useAppState` /
     * `useSharedAppState` outside the Lightdash iframe (local dev); set via
     * VITE_LIGHTDASH_APP_UUID. Without it, saved state stays in memory.
     */
    appUuid?: string;
};

// --- User ---

export type LightdashUser = {
    name: string;
    email: string;
    role: string;
    orgId: string;
    attributes: Record<string, string>;
};

// --- External API fetch (warehouse-proxied external connections) ---

/**
 * Result of an external API call proxied through Lightdash.
 *
 * Structural copy of `@lightdash/common`'s `ExternalFetchResponse`. The SDK
 * is published standalone and intentionally has no `@lightdash/common`
 * dependency, so this shape is duplicated here. Keep the two in sync.
 */
export type ExternalFetchResult = {
    /** HTTP status returned by the upstream external API. */
    status: number;
    /** Upstream `Content-Type` (e.g. `application/json`). */
    contentType: string;
    /** Safe upstream response headers, with lowercase names. */
    headers: Record<string, string>;
    /** Parsed JSON body when JSON, otherwise the raw text. */
    body: unknown;
};

/**
 * HTTP methods an external connection can be configured to allow. Mirror of
 * `ExternalConnectionMethod` in `@lightdash/common` — the SDK is published
 * standalone with no `@lightdash/common` dependency, so keep the two in sync.
 */
export type ExternalFetchMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ExternalFetchOptions = {
    /** HTTP method. Defaults to `'GET'`. */
    method?: ExternalFetchMethod;
    /** Relative path appended to the connection's configured base URL. */
    path: string;
    /** Query-string params, merged into the request URL by the backend. */
    query?: Record<string, string>;
    /** JSON request body. Sent for every method except `GET`. */
    body?: unknown;
};

// --- App state (durable, Lightdash-hosted) ---
// Structural copies of `@lightdash/common`'s app state types. The SDK is
// published standalone with no `@lightdash/common` dependency; keep in sync.

export type AppStateAuthor = { userUuid: string; name: string | null };

export type AppStateUserEntry = { value: unknown; updatedAt: string };

export type AppStateSharedEntry = {
    value: unknown;
    version: number;
    updatedAt: string;
    updatedBy: AppStateAuthor | null;
};

export type AppStateHistoryAuthor =
    | { kind: 'user'; userUuid: string | null; name: string | null }
    | { kind: 'agent' };

export type AppStateHistoryEntry = {
    version: number;
    value: unknown;
    createdAt: string;
    author: AppStateHistoryAuthor;
};

export type AppStateSnapshot = {
    user: Record<string, AppStateUserEntry>;
    shared: Record<string, AppStateSharedEntry>;
    /**
     * `read` when this viewer sees shared values but cannot write them
     * (embeds); `none` when they can neither read nor write. Absent means
     * full access.
     */
    sharedAccess?: 'none' | 'read';
    /**
     * `none` when per-user values cannot be saved for this viewer (embeds).
     * Absent means full access.
     */
    userAccess?: 'none';
};

export type AppStateHistoryOptions = {
    limit?: number;
    beforeVersion?: number;
};

export type AppStateErrorCode =
    | 'conflict'
    | 'feature_disabled'
    | 'forbidden'
    | 'invalid'
    | 'unavailable'
    | 'unknown';

/** Wire shape of a failed app state call, before it becomes an AppStateError. */
export type AppStateErrorPayload = {
    code: AppStateErrorCode;
    message: string;
    /** On `conflict`: what the shared key holds now (null when deleted). */
    current?: AppStateSharedEntry | null;
};

export type AppStateTransport = {
    getSnapshot: () => Promise<AppStateSnapshot>;
    setUser: (key: string, value: unknown) => Promise<AppStateUserEntry>;
    deleteUser: (key: string) => Promise<void>;
    setShared: (
        key: string,
        value: unknown,
        expectedVersion: number | null,
    ) => Promise<AppStateSharedEntry>;
    deleteShared: (key: string) => Promise<void>;
    getSharedHistory: (
        key: string,
        options: AppStateHistoryOptions,
    ) => Promise<AppStateHistoryEntry[]>;
};

// --- Transport ---

/** Wire shape of a `useAiPrompt` request, proxied by the host. */
export type AiPromptRequest = {
    appUuid: string;
    prompt: string;
    sources: { queryUuid: string; label: string | null }[];
    focus: Record<string, string> | null;
};

export type AiPromptResult = {
    text: string;
    /** Server id of the stored prompt run, when the host returns one. */
    promptId?: string | null;
};

export type Transport = {
    executeQuery: (query: QueryDefinition) => Promise<QueryResult>;
    executeSavedChart: (params: {
        chartUuid: string;
        label?: string;
        limit?: number;
        parameters?: ParametersValuesMap;
        filters?: InternalFilterDefinition[];
    }) => Promise<QueryResult>;
    getUser: () => Promise<LightdashUser>;
    externalFetch: (
        alias: string,
        opts: ExternalFetchOptions,
    ) => Promise<ExternalFetchResult>;
    /**
     * Durable app state (`useAppState` / `useSharedAppState`). Absent when
     * the transport has no app to attribute state to; the hooks then keep
     * values in memory for the session.
     */
    appState?: AppStateTransport;
    /**
     * Fetch the raw rows behind a viz data point via the host bridge.
     * Optional so custom transports predating the capability stay valid —
     * `useVizContext().underlyingData.enabled` is false when absent.
     */
    getVizUnderlyingData?: (
        intent: VizUnderlyingDataIntent,
    ) => Promise<UnderlyingDataResult>;
    /** Schedule a CSV/XLSX export of the rows behind a viz data point. */
    downloadVizUnderlyingData?: (
        intent: Omit<VizUnderlyingDataIntent, 'limit'>,
        options?: DownloadResultsOptions,
    ) => Promise<DownloadResultsResult>;
    /**
     * Fire an underlying-data intent for a viz data point. One-way: the host
     * opens its standard dialog and the resolved promise is only an ack.
     */
    openVizUnderlyingData?: (
        intent: Omit<VizUnderlyingDataIntent, 'limit'>,
    ) => Promise<void>;
    /** Ask the host for the aggregated rows of a hierarchy level. */
    getVizSubtotals?: (
        request: VizSubtotalsRequest,
    ) => Promise<VizSubtotalsResult>;
    /**
     * Fire the drill-down intent for a viz data point via the host bridge.
     * One-way: the host opens its drill dialog; the resolved promise is only
     * an ack. Optional so custom transports predating the capability stay
     * valid — `useVizContext().drillDown.enabled` is false when absent.
     */
    openVizDrillDown?: (intent: VizDrillDownIntent) => Promise<void>;
    /**
     * Fire the data-point menu intent for a viz click via the host bridge.
     * Bridge-only virtual route: the host renders its native data-point menu
     * over the iframe and resolves with whether it had an applicable action.
     * Optional so custom transports predating the capability stay valid —
     * `useVizContext().pointMenu.enabled` is false when absent.
     */
    openVizPointMenu?: (
        intent: VizPointMenuIntent,
    ) => Promise<VizPointMenuResult>;
    /**
     * Ask the host's AI a question about the viewer's own query results.
     * Optional so custom transports predating the capability stay valid —
     * `useAiPrompt().available` is false when absent.
     */
    aiPrompt?: (request: AiPromptRequest) => Promise<AiPromptResult>;
    /**
     * List the saved charts the viewer can see in a space (by slug or uuid).
     * Optional so custom transports predating the capability stay valid —
     * `useSpaceCharts().available` is false when absent.
     */
    listSpaceCharts?: (space: string) => Promise<SpaceChartsResult>;
};
