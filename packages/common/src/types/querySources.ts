import assertUnreachable from '../utils/assertUnreachable';
import { type QueryExecutionContext } from './analytics';
import { type UUID } from './api/uuid';
import { ParameterError } from './errors';
import {
    type CustomDimension,
    type DimensionType,
    type FieldId,
    type TableCalculation,
} from './field';
import { type LiveResultNotice } from './liveResultNotices';
import {
    type MergeJoinKeyPart,
    type MergeJoinType,
    type MergeTableCalculation,
    type MetricSourcedMergeQuery,
} from './mergeQuery';
import {
    type AdditionalMetric,
    type DimensionOverrides,
    type MetricOverrides,
    type MetricQuery,
    type MetricQueryRequest,
    type SortField,
} from './metricQuery';
import { type ParametersValuesMap } from './parameters';
import { type PivotConfiguration } from './pivot';
import { type QueryHistoryStatus } from './queryHistory';
import { type ResultColumns } from './results';

/**
 * Discriminator for every query source a project can execute queries against.
 * A query source is anything that can scan a schema and run a query returning
 * the standard table format (ResultColumns + rows behind a queryUuid): the
 * project warehouse, the semantic layer, the DuckDB compose engine, and —
 * later — CSV uploads, HTTP APIs, Google Sheets, etc.
 *
 * Deliberately NOT WarehouseTypes: sources are not warehouses, they plug in
 * above the warehouse client layer.
 */
export enum QuerySourceType {
    /** Metric queries compiled through the project's semantic layer. */
    SEMANTIC_LAYER = 'semanticLayer',
    /** Raw SQL against the project's data warehouse (SQL runner). */
    SQL = 'sql',
    /**
     * DuckDB SQL over previous results (compose engine). References expose
     * other queries' results as named tables, so this is the merge/transform
     * step of a multi-source pipeline.
     */
    DUCKDB = 'duckdb',
    /** Durable external tables queried with DuckDB; enterprise only. */
    EXTERNAL = 'external',
    /**
     * Python `run(inputs, params)` over previous results, executed in a
     * sandbox. References expose other queries' results as pandas DataFrames.
     */
    PYTHON = 'python',
    /** A query sent live to an external API, such as HogQL to PostHog. */
    API = 'api',
    /** A declared join of semanticLayer nodes, run through the merge compiler. */
    MERGE = 'merge',
}

/** The external APIs an api query source can call live. */
export enum ApiConnectorType {
    POSTHOG = 'posthog',
    SEARCH_CONSOLE = 'search_console',
    GA4 = 'ga4',
    META_ADS = 'meta_ads',
    GOOGLE_ADS = 'google_ads',
    YOUTUBE_ANALYTICS = 'youtube_analytics',
    LINKEDIN_ADS = 'linkedin_ads',
    GITHUB = 'github',
    PYLON = 'pylon',
    ATTIO = 'attio',
    HUBSPOT = 'hubspot',
    SALESFORCE = 'salesforce',
    AMPLITUDE = 'amplitude',
    MIXPANEL = 'mixpanel',
    STRIPE = 'stripe',
    SUPABASE = 'supabase',
    SENTRY = 'sentry',
    AIRTABLE = 'airtable',
    STATSIG = 'statsig',
}

/** The source name of sources built before names were stored, from their id. */
export const getLegacyLiveSourceName = (
    connector: ApiConnectorType,
    connectionUuid: string,
) => `${connector}_${connectionUuid.replace(/-/g, '').slice(0, 8)}`;

/** LQL, the SQL Lightdash reads live tables in, governed like any live query. */
export const LQL_DIALECT = 'lql';

/**
 * What an api query asks its connector to run: `query`, in the language
 * `dialect` names. LQL (the default) reads the connection's live tables as
 * `live.<table>` and runs governed, like the SQL runner. The integration's
 * own language, such as `hogql` for PostHog or `soql` for Salesforce, goes
 * to the vendor as written, bypassing Lightdash permissions.
 */
export type ApiSourcePayload = {
    kind: 'query';
    /**
     * The query, in `dialect`: LQL over `live.<table>`, or the integration's
     * own language, e.g. HogQL for PostHog.
     */
    query: string;
    /**
     * `lql` (the default), or the integration's own language: `hogql` for
     * PostHog, `soql` for Salesforce, the connector's name for the others.
     */
    dialect?: string;
};

/**
 * A name identifying one query within a multi-query submission. Other queries
 * reference this query's results by this name, and by default the results are
 * exposed to referencing DuckDB SQL as a table of the same name — so node ids
 * share the table-name grammar.
 * @pattern ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$
 */
export type QueryNodeId = string;

/**
 * A table name exposed to source SQL.
 * Aliased so TSOA emits a $ref'd record value type (a plain string-valued
 * Record compiles to an empty object literal and validation strips its keys).
 * @pattern ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$
 */
export type QuerySourceTableName = string;

/**
 * The value side of a duckdb query's references map: either the node id of
 * another query in the same submission, or the queryUuid of an existing
 * async query result.
 * @pattern ^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$
 */
export type QueryResultReference = string;

/**
 * A semantic layer (metric) query as a source query. Only exploreName,
 * dimensions and metrics are required; everything else defaults to empty
 * (no filters, no sorts, no table calculations) and a default row limit.
 *
 * Result columns are named by field id — exactly the dimensions and metrics
 * requested (e.g. requesting metric "payments_total_revenue" yields a column
 * "payments_total_revenue"), so referencing DuckDB SQL selects those names.
 */
export type SemanticLayerSourceQuery = {
    sourceType: QuerySourceType.SEMANTIC_LAYER;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    exploreName: string;
    /** Dimension field ids to group by, from the explore's schema. */
    dimensions: FieldId[];
    /** Metric field ids to compute, from the explore's schema. */
    metrics: FieldId[];
    /**
     * Filters to apply, in the metric query filters shape: an optional filter
     * group per field kind, e.g. {"dimensions": {"id": "...", "and": [{"id":
     * "...", "target": {"fieldId": "orders_status"}, "operator": "equals",
     * "values": ["completed"]}]}}. Defaults to no filters.
     */
    filters?: MetricQueryRequest['filters'];
    /** Sorts to apply, e.g. [{"fieldId": "orders_order_date", "descending": true}]. Defaults to none. */
    sorts?: SortField[];
    /** Max rows to return. Defaults to the standard query row limit. */
    limit?: number;
    /** Table calculations appended to the results. Defaults to none. */
    tableCalculations?: TableCalculation[];
    /** Ad-hoc metrics not defined in the explore. */
    additionalMetrics?: AdditionalMetric[];
    /** Ad-hoc dimensions not defined in the explore. */
    customDimensions?: CustomDimension[];
    /** Formatting overrides for metrics in this query, keyed by field id. */
    metricOverrides?: MetricOverrides;
    /** Formatting overrides for dimensions in this query, keyed by field id. */
    dimensionOverrides?: DimensionOverrides;
    /** IANA timezone for time dimension bucketing, e.g. "America/New_York". */
    timezone?: string;
    /** Parameter values for this query, layered over the submission's parameters. */
    parameters?: ParametersValuesMap;
    /**
     * Pivots this node's result the way a pivoted chart does. Honoured by
     * semanticLayer, sql and duckdb nodes; external nodes refuse it.
     */
    pivotConfiguration?: PivotConfiguration;
};

/** A raw warehouse SQL query as a source query. */
export type SqlSourceQuery = {
    sourceType: QuerySourceType.SQL;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    sql: string;
    limit?: number;
    /**
     * Pivots this node's result the way a pivoted chart does. Honoured by
     * semanticLayer, sql and duckdb nodes; external nodes refuse it.
     */
    pivotConfiguration?: PivotConfiguration;
};

/**
 * DuckDB SQL on the fusion query engine as a source query. References expose other queries'
 * results as named tables the SQL can select from; a referenced result's
 * column names are those of the upstream query's result (field ids for
 * semanticLayer queries, SELECT output names for sql queries).
 *
 * References that name queries still running are waited on: this query
 * executes once every referenced result is ready, and fails if any
 * referenced query fails.
 */
export type DuckdbSourceQuery = {
    sourceType: QuerySourceType.DUCKDB;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    sql: string;
    limit?: number;
    /**
     * Which query results the SQL reads, in one of two forms. Shorthand
     * array: node ids of queries in the same submission, each exposed as a
     * table named by its node id — ["orders", "revenue"] lets the SQL run
     * SELECT * FROM orders JOIN revenue. Map form for aliasing or existing
     * results: {tableName: nodeIdOrQueryUuid}, e.g. {"o": "orders", "prev":
     * "<queryUuid>"}. Required at execution: the query runs on a session
     * that can reach only these results, so one that references nothing is
     * refused.
     */
    references?:
        | QueryNodeId[]
        | Record<QuerySourceTableName, QueryResultReference>;
    /**
     * Pivots this node's result over the columns its SQL returns; checked at
     * submission. Results carry pivotDetails. Omit for an unpivoted result.
     */
    pivotConfiguration?: PivotConfiguration;
};

/**
 * A python query as a source query: code defining
 * `run(inputs: dict[str, pandas.DataFrame], params: dict) -> pandas.DataFrame`.
 * References expose other queries' results as DataFrames in `inputs`, keyed
 * like DuckDB references expose tables. Referenced queries still running are
 * waited on; the query fails if any referenced query fails.
 */
export type PythonSourceQuery = {
    sourceType: QuerySourceType.PYTHON;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    code: string;
    /** Maximum rows kept from the returned DataFrame. */
    limit?: number;
    /**
     * Which query results the code reads, in the same two forms as duckdb
     * references. Shorthand array: node ids of queries in the same
     * submission, each exposed as inputs[nodeId]. Map form for aliasing or
     * existing results: {inputName: nodeIdOrQueryUuid}. At least one is
     * required.
     */
    references:
        | QueryNodeId[]
        | Record<QuerySourceTableName, QueryResultReference>;
    /** Python queries refuse a pivot; pivot in a referencing duckdb query. */
    pivotConfiguration?: PivotConfiguration;
};

/**
 * External table SQL name or UUID.
 * @pattern ^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$
 */
export type ExternalSourceTableReference = string;

/** DuckDB SQL over named durable external tables. */
export type ExternalSourceQuery = {
    sourceType: QuerySourceType.EXTERNAL;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    sql: string;
    limit?: number;
    tables:
        | ExternalSourceTableReference[]
        | Record<QuerySourceTableName, ExternalSourceTableReference>;
    /**
     * Pivots this node's result the way a pivoted chart does. Honoured by
     * semanticLayer, sql and duckdb nodes; external nodes refuse it.
     */
    pivotConfiguration?: PivotConfiguration;
};

/**
 * A query sent live to an external API at question time. Nothing is ingested:
 * the connector runs the payload and its rows become this node's result.
 */
export type ApiSourceQuery = {
    sourceType: QuerySourceType.API;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    /** The project connection that runs the payload, such as a PostHog connection. */
    connectionUuid: string;
    payload: ApiSourcePayload;
    /** Max rows to keep. Defaults to the standard query row limit. */
    limit?: number;
    /** Api queries refuse a pivot; pivot in a referencing duckdb query. */
    pivotConfiguration?: PivotConfiguration;
};

/** One input of a merge node: a semanticLayer node of the same submission. */
export type MergeSourceQueryInput = {
    nodeId: QueryNodeId;
    /** See MergeQueryMetricSource.repeatValues. */
    repeatValues?: boolean;
};

/**
 * semanticLayer nodes joined on shared keys; the nodes are the legs, read as they ran.
 * Columns are `<nodeId>_<fieldId>`, and `merge_<name>` for keys and calculations.
 */
export type MergeSourceQuery = {
    sourceType: QuerySourceType.MERGE;
    /** Names this query so other queries in the same submission can reference its results. */
    nodeId?: QueryNodeId;
    /** Plain-language label shown to users instead of the node id. Optional: the public query-sources API accepts and ignores it. */
    title?: string;
    /** One-line note on what this query does, shown under the title. */
    description?: string;
    /** At least two semanticLayer nodes, in order; a left join keeps the first one's rows. */
    sources: MergeSourceQueryInput[];
    /** Join key parts, each naming one field per source by node id. */
    joinKey: MergeJoinKeyPart[];
    joinType: MergeJoinType;
    /** Calculations over the merged row. Defaults to none. */
    tableCalculations?: MergeTableCalculation[];
    /** Sort of the merged result, by merged column id. Defaults to join-key order. */
    sorts?: SortField[];
    limit?: number;
    /** Merge queries refuse a pivot; pivot in a referencing duckdb query. */
    pivotConfiguration?: PivotConfiguration;
};

/**
 * The tagged union every submit endpoint takes: one shape per source,
 * discriminated by sourceType. New sources add a member here — this union is
 * the extension point, not new WarehouseTypes values.
 */
export type SourceQuery =
    | SemanticLayerSourceQuery
    | SqlSourceQuery
    | DuckdbSourceQuery
    | ExternalSourceQuery
    | PythonSourceQuery
    | ApiSourceQuery
    | MergeSourceQuery;

/** A column in a source schema, aligned with ResultColumns' {reference, type}. */
export type QuerySourceSchemaColumn = {
    reference: string;
    type: DimensionType;
    label: string | null;
    description: string | null;
};

/**
 * A queryable table in a source schema: an explore for the semantic layer, a
 * warehouse table for SQL, a referenced result for DuckDB.
 */
export type QuerySourceSchemaTable = {
    reference: string;
    label: string | null;
    description: string | null;
    columns: QuerySourceSchemaColumn[];
};

/** The standard shape every source's schema scan returns. */
export type QuerySourceSchema = {
    sourceType: QuerySourceType;
    tables: QuerySourceSchemaTable[];
};

/** Metadata describing a registered source, for source discovery. */
export type QuerySourceDefinition = {
    sourceType: QuerySourceType;
    label: string;
    description: string;
};

export type ExecuteSourceQueriesRequestParams = {
    /**
     * One or more source queries, submitted together. Order does not matter:
     * queries are submitted in dependency order (a duckdb query after the
     * queries its references name) and every query starts executing
     * immediately — dependency waiting happens inside the referencing query.
     */
    queries: SourceQuery[];
    context?: QueryExecutionContext;
    /**
     * Parameter values shared by every query in the submission, layered over
     * project and explore defaults. A query referencing a parameter with no
     * value refuses rather than running with a placeholder.
     */
    parameters?: ParametersValuesMap;
    /** Bypass cached results for every query in the submission. */
    invalidateCache?: boolean;
};

/** One submitted query: its (possibly generated) node id and the queryUuid to poll. */
export type SourceQuerySubmission = {
    nodeId: QueryNodeId;
    sourceType: QuerySourceType;
    queryUuid: UUID;
};

export type ApiExecuteSourceQueriesResults = {
    queries: SourceQuerySubmission[];
};

/** Status of one submitted query, from the standard async query lifecycle. */
export type SourceQueryStatus = {
    queryUuid: UUID;
    status: QueryHistoryStatus;
    error: string | null;
    /** Rows the query returned; null while unknown, e.g. before it finishes. */
    totalRowCount: number | null;
    /** Warehouse run time; null while unknown or not recorded. */
    warehouseExecutionTimeMs: number | null;
    /** Result columns; null until the query is ready. */
    columns: ResultColumns | null;
    /** What a ready live source result leaves out, e.g. rows past its cap. */
    liveResultNotices?: LiveResultNotice[];
};

export type ApiGetSourceQueryStatusResults = {
    statuses: SourceQueryStatus[];
};

export type ApiListQuerySourcesResults = {
    sources: QuerySourceDefinition[];
};

export type ApiScanQuerySourceSchemaResults = QuerySourceSchema;

export const DEFAULT_SOURCE_QUERY_LIMIT = 500;
/** Nodes one submission may hold. */
export const MAX_SOURCE_QUERIES_PER_SUBMISSION = 25;

export const getSourceQueryLimit = (query: { limit?: number }): number =>
    query.limit ?? DEFAULT_SOURCE_QUERY_LIMIT;

/** A node that returned at least its limit of rows reached it, so more rows may exist. */
export const hasReachedSourceQueryLimit = (
    query: { limit?: number },
    rowCount: number,
): boolean => rowCount >= getSourceQueryLimit(query);

/** The metric query a semanticLayer node runs; unset fields take the empty-query defaults. */
export const metricQueryOfSemanticNode = (
    query: SemanticLayerSourceQuery,
): MetricQuery => ({
    exploreName: query.exploreName,
    dimensions: query.dimensions,
    metrics: query.metrics,
    filters: query.filters ?? {},
    sorts: query.sorts ?? [],
    limit: query.limit ?? DEFAULT_SOURCE_QUERY_LIMIT,
    tableCalculations: query.tableCalculations ?? [],
    additionalMetrics: query.additionalMetrics,
    customDimensions: query.customDimensions,
    metricOverrides: query.metricOverrides,
    dimensionOverrides: query.dimensionOverrides,
    timezone: query.timezone,
});

/**
 * The results a node reads, as {tableOrInputName: nodeIdOrQueryUuid}. The
 * array shorthand names each result by its own node id. Empty for nodes that
 * read no other results.
 */
export const getSourceQueryResultReferences = (
    query: SourceQuery,
): Record<QuerySourceTableName, QueryResultReference> => {
    switch (query.sourceType) {
        case QuerySourceType.DUCKDB:
        case QuerySourceType.PYTHON:
            if (query.references === undefined) return {};
            return Array.isArray(query.references)
                ? Object.fromEntries(
                      query.references.map((nodeId) => [nodeId, nodeId]),
                  )
                : query.references;
        case QuerySourceType.MERGE:
            return Object.fromEntries(
                query.sources.map(({ nodeId }) => [nodeId, nodeId]),
            );
        case QuerySourceType.SEMANTIC_LAYER:
        case QuerySourceType.SQL:
        case QuerySourceType.EXTERNAL:
        case QuerySourceType.API:
            return {};
        default:
            return assertUnreachable(query, 'Unknown source type');
    }
};

/** The merge a merge node runs, sources under their node ids; null when one is not a semanticLayer node. */
export const getMergeNodeMergeQuery = (
    node: MergeSourceQuery,
    nodes: SourceQuery[],
): MetricSourcedMergeQuery | null => {
    const sources = node.sources.map(({ nodeId, repeatValues }) => {
        const source = nodes.find((candidate) => candidate.nodeId === nodeId);
        return source?.sourceType === QuerySourceType.SEMANTIC_LAYER
            ? {
                  id: nodeId,
                  metricQuery: metricQueryOfSemanticNode(source),
                  ...(repeatValues ? { repeatValues: true } : {}),
              }
            : null;
    });
    if (sources.some((source) => source === null)) return null;
    return {
        sources: sources.filter((source) => source !== null),
        joinKey: node.joinKey,
        joinType: node.joinType,
        tableCalculations: node.tableCalculations ?? [],
        sorts: node.sorts ?? [],
        limit: getSourceQueryLimit(node),
    };
};

/** The parameters a merge node compiles with: its sources' own, which must agree. */
export const getMergeNodeParameters = (
    node: MergeSourceQuery,
    nodes: SourceQuery[],
): ParametersValuesMap =>
    node.sources.reduce<ParametersValuesMap>((merged, { nodeId }) => {
        const source = nodes.find((candidate) => candidate.nodeId === nodeId);
        if (source?.sourceType !== QuerySourceType.SEMANTIC_LAYER) {
            return merged;
        }
        Object.entries(source.parameters ?? {}).forEach(([name, value]) => {
            if (
                name in merged &&
                JSON.stringify(merged[name]) !== JSON.stringify(value)
            ) {
                throw new ParameterError(
                    `Merge node "${node.nodeId}" reads nodes that set parameter "${name}" differently. Give every source of the merge the same value for it.`,
                );
            }
        });
        return { ...merged, ...source.parameters };
    }, {});
