import { type WeekDay } from '../utils/timeFrames';
import { type QueryExecutionContext } from './analytics';
import { type AnyType } from './any';
import { type SupportedDbtAdapter } from './dbt';
import {
    isTimestampDomain,
    type DimensionType,
    type Metric,
    type TimestampDomain,
} from './field';
import { type CreateWarehouseCredentials } from './projects';
import type { WarehouseQueryMetadata } from './queryHistory';
import { type ResultNumericKind } from './results';
import { type UserAttributeValueMap } from './userAttributes';

const MAX_USER_ATTRIBUTE_QUERY_TAGS = 20;
const MAX_QUERY_TAG_KEY_LENGTH = 60;
const MAX_QUERY_TAG_VALUE_LENGTH = 60;
const USER_ATTRIBUTE_QUERY_TAG_PREFIX = 'user_attribute_';

export type UserAttributeQueryTag = `user_attribute_${string}`;

export type RunQueryTags = Record<UserAttributeQueryTag, string> & {
    project_uuid?: string;
    user_uuid?: string;
    ai_principal?: string;
    agent?: 'true';
    agent_uuid?: string;
    organization_uuid?: string;
    app_uuid?: string;
    chart_uuid?: string;
    dashboard_uuid?: string;
    saved_sql_uuid?: string;
    scheduler_uuid?: string;
    scheduler_name?: string;
    job_id?: string;
    explore_name?: string;
    query_context: QueryExecutionContext;
};

const sanitizeQueryTagString = (
    value: string,
    fallback: string,
    maxLength: number,
) =>
    value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .substring(0, maxLength) || fallback;

export const sanitizeQueryTagKey = (key: string): string =>
    sanitizeQueryTagString(key, 'empty_key', MAX_QUERY_TAG_KEY_LENGTH);

export const sanitizeQueryTagValue = (value: string): string =>
    sanitizeQueryTagString(value, 'empty_value', MAX_QUERY_TAG_VALUE_LENGTH);

export const getUserAttributeQueryTags = (
    userAttributes: UserAttributeValueMap,
): Record<UserAttributeQueryTag, string> =>
    Object.fromEntries(
        Object.entries(userAttributes).reduce<
            [UserAttributeQueryTag, string][]
        >((acc, [name, values]) => {
            if (acc.length >= MAX_USER_ATTRIBUTE_QUERY_TAGS) {
                return acc;
            }

            const tagName = sanitizeQueryTagKey(
                `${USER_ATTRIBUTE_QUERY_TAG_PREFIX}${name}`,
            );
            const value = values
                .map((attribute) => attribute.trim())
                .filter(Boolean)
                .join(',')
                .trim();
            if (value) {
                acc.push([
                    tagName as UserAttributeQueryTag,
                    sanitizeQueryTagValue(value),
                ]);
            }

            return acc;
        }, []),
    ) as Record<UserAttributeQueryTag, string>;

export type WarehouseTableSchema = {
    [column: string]: DimensionType;
};

/**
 * Sparse sidecar of timestamp domains, keyed like the catalog itself. It
 * lives on the catalog under a reserved key next to the database keys, so it
 * survives the `cached_warehouse` JSON round-trip unchanged and is inert to
 * readers that only look up their own database names.
 */
export const WAREHOUSE_TIMESTAMP_DOMAINS_KEY = '__lightdashTimestampDomains';

export type WarehouseCatalogTimestampDomains = {
    [database: string]: {
        [schema: string]: {
            [table: string]: {
                [column: string]: TimestampDomain;
            };
        };
    };
};

/**
 * WARNING: a catalog may carry reserved `__lightdash*` sidecars (timestamp
 * domains, nested columns, missing entries, native types) alongside the database keys (their
 * values are NOT database entries).
 * Never enumerate `Object.keys(catalog)` as database names without excluding
 * them — look entries up by name, or use the sidecar accessors below.
 */
export type WarehouseCatalog = {
    [database: string]: {
        [schema: string]: {
            [table: string]: WarehouseTableSchema;
        };
    };
};

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const createNullPrototypeRecord = <Value>(): Record<string, Value> =>
    Object.create(null) as Record<string, Value>;

export const getOwnProperty = <Value>(
    record: Record<string, Value> | undefined,
    key: string,
): Value | undefined =>
    record !== undefined && Object.hasOwn(record, key)
        ? record[key]
        : undefined;

const setOwnProperty = <Value>(
    record: Record<string, Value>,
    key: string,
    value: Value,
): void => {
    Object.defineProperty(record, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
    });
};

const getNestedOwn = (root: unknown, keys: string[]): unknown =>
    keys.reduce<unknown>(
        (node, key) =>
            isPlainRecord(node) ? getOwnProperty(node, key) : undefined,
        root,
    );

const ensureRecord = (
    parent: Record<string, unknown>,
    key: string,
): Record<string, unknown> => {
    const existing = getOwnProperty(parent, key);
    if (isPlainRecord(existing)) return existing;
    const created = createNullPrototypeRecord<unknown>();
    setOwnProperty(parent, key, created);
    return created;
};

const getSidecar = (
    catalog: WarehouseCatalog,
    key: string,
): Record<string, unknown> => {
    const existing = getOwnProperty(catalog as Record<string, unknown>, key);
    if (isPlainRecord(existing)) return existing;
    const created = createNullPrototypeRecord<unknown>();
    setOwnProperty(catalog as Record<string, unknown>, key, created);
    return created;
};

export const ensureCatalogTable = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
): WarehouseTableSchema =>
    ensureRecord(
        ensureRecord(
            ensureRecord(catalog as Record<string, unknown>, database),
            schema,
        ),
        table,
    ) as WarehouseTableSchema;

export const replaceCatalogTable = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
): WarehouseTableSchema => {
    const schemaEntry = ensureRecord(
        ensureRecord(catalog as Record<string, unknown>, database),
        schema,
    );
    const tableSchema = createNullPrototypeRecord<DimensionType>();
    setOwnProperty(schemaEntry, table, tableSchema);
    return tableSchema;
};

export const getCatalogTable = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
): WarehouseTableSchema | undefined => {
    const columns = getNestedOwn(catalog, [database, schema, table]);
    return isPlainRecord(columns)
        ? (columns as WarehouseTableSchema)
        : undefined;
};

export const getCatalogTimestampDomain = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
    column: string,
): TimestampDomain | undefined => {
    const domain = getNestedOwn(catalog, [
        WAREHOUSE_TIMESTAMP_DOMAINS_KEY,
        database,
        schema,
        table,
        column,
    ]);
    return isTimestampDomain(domain) ? domain : undefined;
};

export const setCatalogTimestampDomain = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
    column: string,
    timestampDomain: TimestampDomain | undefined,
): void => {
    if (timestampDomain === undefined) return;
    const sidecar = getSidecar(catalog, WAREHOUSE_TIMESTAMP_DOMAINS_KEY);
    setOwnProperty(
        ensureRecord(
            ensureRecord(ensureRecord(sidecar, database), schema),
            table,
        ),
        column,
        timestampDomain,
    );
};

/**
 * True when the catalog was produced by domain-aware code: the sidecar key is
 * present, even if empty. A missing key means a pre-domain cache that should
 * be refetched once so timestamp columns get classified.
 */
export const catalogHasTimestampDomains = (
    catalog: WarehouseCatalog,
): boolean => Object.hasOwn(catalog, WAREHOUSE_TIMESTAMP_DOMAINS_KEY);

/**
 * Stamps the (possibly empty) sidecar onto a freshly fetched catalog so
 * `catalogHasTimestampDomains` can tell it apart from a pre-domain cache —
 * clients only create the key when they classify at least one column.
 */
export const ensureCatalogTimestampDomainsKey = (
    catalog: WarehouseCatalog,
): void => {
    getSidecar(catalog, WAREHOUSE_TIMESTAMP_DOMAINS_KEY);
};

/**
 * Shape of a non-scalar column path: `repeated` for arrays, `record` for
 * structs. Keys are dotted paths (`product.attributes`), so a nested node
 * appears at every level it occurs. Scalar columns have no entry.
 */
export type WarehouseNestedColumnShape = {
    repeated: boolean;
    record: boolean;
};

export const isWarehouseNestedColumnShape = (
    value: unknown,
): value is WarehouseNestedColumnShape =>
    isPlainRecord(value) &&
    typeof value.repeated === 'boolean' &&
    typeof value.record === 'boolean';

/**
 * Sidecar of nested column shapes keyed database → schema → table → column
 * path, stored under a reserved key next to the database keys like the
 * timestamp domains. Its value shares the catalog's key space, so it is read
 * back through runtime checks rather than a cast; a malformed sidecar from an
 * older cache is ignored.
 */
export const WAREHOUSE_NESTED_COLUMNS_KEY = '__lightdashNestedColumns';

export const getCatalogNestedColumnShape = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
    columnPath: string,
): WarehouseNestedColumnShape | undefined => {
    const shape = getNestedOwn(catalog, [
        WAREHOUSE_NESTED_COLUMNS_KEY,
        database,
        schema,
        table,
        columnPath,
    ]);
    return isWarehouseNestedColumnShape(shape) ? shape : undefined;
};

export const setCatalogNestedColumnShape = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
    columnPath: string,
    shape: WarehouseNestedColumnShape | undefined,
): void => {
    if (shape === undefined) return;
    const sidecar = getSidecar(catalog, WAREHOUSE_NESTED_COLUMNS_KEY);
    setOwnProperty(
        ensureRecord(
            ensureRecord(ensureRecord(sidecar, database), schema),
            table,
        ),
        columnPath,
        shape,
    );
};

// Native types `DimensionType` collapses; see packages/warehouses/src/warehouseClients/AGENTS.md
export const WAREHOUSE_NATIVE_TYPES_KEY = '__lightdashNativeTypes';

export const getCatalogTableNativeTypes = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
): Record<string, string> => {
    const columns = getNestedOwn(catalog, [
        WAREHOUSE_NATIVE_TYPES_KEY,
        database,
        schema,
        table,
    ]);
    const nativeTypes = createNullPrototypeRecord<string>();
    if (!isPlainRecord(columns)) return nativeTypes;
    Object.entries(columns).forEach(([column, nativeType]) => {
        if (typeof nativeType === 'string') {
            nativeTypes[column] = nativeType;
        }
    });
    return nativeTypes;
};

export const setCatalogNativeType = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
    column: string,
    nativeType: string,
): void => {
    const sidecar = getSidecar(catalog, WAREHOUSE_NATIVE_TYPES_KEY);
    setOwnProperty(
        ensureRecord(
            ensureRecord(ensureRecord(sidecar, database), schema),
            table,
        ),
        column,
        nativeType,
    );
};

/**
 * Tables whose nested column shapes the warehouse would not report, keyed
 * database → schema → table → reason. Tells the compiler apart a table with
 * no nested columns from one it should warn about.
 */
export const WAREHOUSE_NESTED_COLUMNS_UNAVAILABLE_KEY =
    '__lightdashNestedColumnsUnavailable';

export const getCatalogNestedColumnsUnavailableReason = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
): string | undefined => {
    const reason = getNestedOwn(catalog, [
        WAREHOUSE_NESTED_COLUMNS_UNAVAILABLE_KEY,
        database,
        schema,
        table,
    ]);
    return typeof reason === 'string' ? reason : undefined;
};

export const setCatalogNestedColumnsUnavailable = (
    catalog: WarehouseCatalog,
    database: string,
    schema: string,
    table: string,
    reason: string,
): void => {
    const sidecar = getSidecar(
        catalog,
        WAREHOUSE_NESTED_COLUMNS_UNAVAILABLE_KEY,
    );
    setOwnProperty(
        ensureRecord(ensureRecord(sidecar, database), schema),
        table,
        reason,
    );
};

export type WarehouseCatalogTable = {
    database: string;
    schema: string;
    table: string;
};

/**
 * What the compile requested but the warehouse did not return at the last
 * full catalog fetch, keyed database → schema → table → `true` for a missing
 * table or the list of missing column names for a table that exists. Lets a
 * later compile tell an entry it already knows is absent from a new one.
 */
export const WAREHOUSE_MISSING_ENTRIES_KEY = '__lightdashMissingEntries';

export type WarehouseCatalogMissingEntry = WarehouseCatalogTable & {
    /** `null` when the whole table is missing. */
    columns: string[] | null;
};

const toMissingEntryColumns = (value: unknown): string[] | null | undefined => {
    if (value === true) return null;
    if (
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((column) => typeof column === 'string')
    ) {
        return value;
    }
    return undefined;
};

export const getCatalogMissingEntries = (
    catalog: WarehouseCatalog,
): WarehouseCatalogMissingEntry[] => {
    const sidecar = getOwnProperty(
        catalog as Record<string, unknown>,
        WAREHOUSE_MISSING_ENTRIES_KEY,
    );
    if (!isPlainRecord(sidecar)) return [];
    return Object.entries(sidecar).flatMap(([database, schemas]) =>
        isPlainRecord(schemas)
            ? Object.entries(schemas).flatMap(([schema, tables]) =>
                  isPlainRecord(tables)
                      ? Object.entries(tables).flatMap(([table, value]) => {
                            const columns = toMissingEntryColumns(value);
                            return columns === undefined
                                ? []
                                : [{ database, schema, table, columns }];
                        })
                      : [],
              )
            : [],
    );
};

export const setCatalogMissingEntries = (
    catalog: WarehouseCatalog,
    entries: WarehouseCatalogMissingEntry[],
): void => {
    const sidecar = createNullPrototypeRecord<unknown>();
    entries.forEach(({ database, schema, table, columns }) => {
        setOwnProperty(
            ensureRecord(ensureRecord(sidecar, database), schema),
            table,
            columns ?? true,
        );
    });
    setOwnProperty(
        catalog as Record<string, unknown>,
        WAREHOUSE_MISSING_ENTRIES_KEY,
        sidecar,
    );
};

export enum WarehouseTableType {
    TABLE = 'table',
    VIEW = 'view',
    MATERIALIZED_VIEW = 'materialized_view',
    EXTERNAL = 'external',
}

export const isWarehouseTableType = (
    value: unknown,
): value is WarehouseTableType =>
    typeof value === 'string' &&
    Object.values<string>(WarehouseTableType).includes(value);

// Maps the table_type strings and engine names warehouses report onto one vocabulary
export const getWarehouseTableType = (rawType: unknown): WarehouseTableType => {
    const normalized =
        typeof rawType === 'string'
            ? rawType
                  .trim()
                  .toUpperCase()
                  .replace(/[\s_]+/g, ' ')
            : '';
    switch (normalized) {
        case 'VIEW':
        case 'VIRTUAL VIEW':
            return WarehouseTableType.VIEW;
        case 'MATERIALIZED VIEW':
        case 'MATERIALIZEDVIEW':
            return WarehouseTableType.MATERIALIZED_VIEW;
        case 'EXTERNAL':
        case 'EXTERNAL TABLE':
        case 'FOREIGN':
        case 'FOREIGN TABLE':
            return WarehouseTableType.EXTERNAL;
        default:
            return WarehouseTableType.TABLE;
    }
};

export const METRIC_VIEW_TABLE_TYPE = 'metric_view';

// Built from named fields only, so owner, storage location and table properties never reach it
export type WarehouseTableMetadata = {
    tableType: WarehouseTableType | typeof METRIC_VIEW_TABLE_TYPE;
    comment: string | null;
    /** Top-level columns in warehouse order; `isMeasure` marks a metric view's measures. */
    columns: {
        name: string;
        type: DimensionType;
        comment: string | null;
        isMeasure: boolean;
    }[];
    /** View or metric-view source, cut to `TABLE_DEFINITION_MAX_LENGTH` characters plus a marker. */
    definition: { text: string; truncated: boolean } | null;
    /** A metric view's definition as data, read from its whole source; null when it is not one or does not parse. */
    metricView: WarehouseMetricViewDefinition | null;
};

export type WarehouseMetricViewField = {
    name: string;
    expr: string;
    label: string | null;
    comment: string | null;
    synonyms: string[];
};

export type WarehouseMetricViewWindow = {
    order: string;
    range: string;
    semiAdditive: 'first' | 'last' | null;
    offset: string | null;
};

export type WarehouseMetricViewDefinition = {
    source: string | null;
    filter: string | null;
    /** A parameterized metric view is queried as a table function, not as a table. */
    parameterized: boolean;
    dimensions: WarehouseMetricViewField[];
    measures: (WarehouseMetricViewField & {
        window: WarehouseMetricViewWindow[];
    })[];
    /** Nested joins are flattened; `name` is the dotted path used to reference the join's columns. */
    joins: {
        name: string;
        source: string;
        on: string | null;
        using: string[];
    }[];
};

export const TABLE_DEFINITION_MAX_LENGTH = 10_000;

export const truncateTableDefinition = (
    text: string,
): { text: string; truncated: boolean } =>
    text.length <= TABLE_DEFINITION_MAX_LENGTH
        ? { text, truncated: false }
        : {
              text: `${text.slice(0, TABLE_DEFINITION_MAX_LENGTH)}\n[definition truncated: showing ${TABLE_DEFINITION_MAX_LENGTH} of ${text.length} characters]`,
              truncated: true,
          };

export type WarehouseTablesCatalog = {
    [database: string]: {
        [schema: string]: {
            [table: string]: {
                partitionColumn?: PartitionColumn;
                tableType?: WarehouseTableType;
            };
        };
    };
};

export const WAREHOUSE_LISTED_DATABASES_LIMIT = 100;

export type WarehouseListedDatabase = {
    name: string;
    database: string;
    schema: string | null;
    isDefault: boolean;
};

export type WarehouseDatabaseListing = {
    databases: WarehouseListedDatabase[];
    truncated: boolean;
    limit: number;
};

export type ApiWarehouseDatabaseListing = {
    status: 'ok';
    results: WarehouseDatabaseListing;
};

export type WarehouseTables = {
    database: string;
    schema: string;
    table: string;
    tableType: WarehouseTableType;
    partitionColumn?: PartitionColumn;
}[];

export type WarehouseResultField = {
    type: DimensionType;
    numericKind?: ResultNumericKind;
};

export type WarehouseResults = {
    fields: Record<string, WarehouseResultField>;
    rows: Record<string, AnyType>[];
};

export type WarehouseExecuteAsyncQueryArgs = {
    tags: Record<string, string>;
    // BigQuery only: overrides the connection limit for this job; 0 means no limit.
    maximumBytesBilled?: number;
    timezone?: string;
    values?: AnyType[]; // same as queryParams but in array form
    queryParams?: Record<string, AnyType>; // same as values but in object form
    sql: string;
    // Redshift only: retry a read-only query that stalls before it reaches the warehouse.
    recoverStalledQuery?: boolean;
    /** Analytics only: check whether a queued query is still needed when its slot opens. */
    isQueuedQueryCancelled?: () => Promise<boolean>;
};

export type WarehouseQueryEstimate = {
    /** Bytes the warehouse reports the query would process (dry run). */
    totalBytesProcessed: number;
};

// `query` is execution up to the first row; `fetch` is streaming the rest.
export type WarehouseQueryPhase =
    | 'ssh_tunnel'
    | 'connect'
    | 'session'
    | 'query'
    | 'fetch';

export type WarehousePhaseTimings = Partial<
    Record<WarehouseQueryPhase, number>
>;

/** Execution statistics reported by the warehouse for one query job. */
export type WarehouseExecutionStats = {
    jobId: string | null;
    bytesProcessed: number | null;
    bytesBilled: number | null;
    /** Warehouse-reported job duration, from job start to job end. */
    executionTimeMs: number | null;
    /** Whether the warehouse served the job from its own result cache. */
    cacheHit: boolean | null;
};

export type WarehouseExecuteAsyncQuery = {
    queryId: string | null;
    queryMetadata: WarehouseQueryMetadata | null;
    totalRows: number;
    durationMs: number;
    phaseTimings: WarehousePhaseTimings;
    /** Omitted by warehouses that do not report execution statistics. */
    executionStats?: WarehouseExecutionStats;
};

export enum TimeIntervalUnit {
    SECOND = 'SECOND',
    MINUTE = 'MINUTE',
    HOUR = 'HOUR',
    DAY = 'DAY',
    WEEK = 'WEEK',
    MONTH = 'MONTH',
    YEAR = 'YEAR',
}

/** The SQL pieces that turn a repeated column into a virtual table. */
export type UnnestSql = {
    /** The full FROM item, aliases included, that the join renderer emits verbatim. */
    fromSql: string;
    /** How a field of the exploded element is addressed. */
    elementSql: string;
    offsetSql: string;
    /** Null when the join must be rendered without an ON clause. */
    joinCondition: string | null;
};

export type UnnestSqlArgs = {
    /** Element reference of the parent: its quoted alias, or its own `elementSql` when it is itself a virtual table. */
    parentElementSql: string;
    columnSegment: string;
    alias: string;
};

export interface WarehouseSqlBuilder {
    getStartOfWeek: () => WeekDay | null | undefined;
    getAdapterType: () => SupportedDbtAdapter;
    supportsCteMaterialization: () => boolean;
    getStringQuoteChar: () => string;
    getEscapeStringQuoteChar: () => string;
    getFieldQuoteChar: () => string;
    getFloatingType: () => string;
    getNullSafeEqualSql: (left: string, right: string) => string;
    getNullSafeEqualJoinSql: (left: string, right: string) => string;
    getMetricSql: (sql: string, metric: Metric) => string;
    concatString: (...args: string[]) => string;
    escapeString: (value: string) => string;
    // Methods for funnel builder and general SQL generation
    castToTimestamp: (date: Date) => string;
    castToDate: (date: Date) => string;
    /** A zoneless (wall-clock) timestamp literal, e.g. BigQuery DATETIME. */
    castToNaiveTimestamp: (date: Date) => string;
    getIntervalSql: (value: number, unit: TimeIntervalUnit) => string;
    getTimestampDiffSeconds: (
        startTimestampSql: string,
        endTimestampSql: string,
    ) => string;
    getMedianSql: (valueSql: string) => string;
    // Array construction methods for table calculations
    buildArray: (elements: string[]) => string;
    buildArrayAgg: (expression: string, orderBy?: string) => string;
    /** Null when the warehouse cannot unnest a repeated column into a virtual table. */
    getUnnestSql: (args: UnnestSqlArgs) => UnnestSql | null;
}

export interface WarehouseClient extends WarehouseSqlBuilder {
    credentials: CreateWarehouseCredentials;
    getCatalog: (
        config: {
            database: string;
            schema: string;
            table: string;
        }[],
    ) => Promise<WarehouseCatalog>;

    streamQuery(
        query: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: {
            values?: AnyType[];
            tags: Record<string, string>;
            timezone?: string;
            maximumBytesBilled?: number;
            recoverStalledQuery?: boolean;
            onPhaseTiming?: (
                phase: WarehouseQueryPhase,
                durationMs: number,
            ) => void;
        },
    ): Promise<void>;

    executeAsyncQuery(
        args: WarehouseExecuteAsyncQueryArgs,
        resultsStreamCallback?: (
            rows: WarehouseResults['rows'],
            fields: WarehouseResults['fields'],
        ) => void | Promise<void>,
    ): Promise<WarehouseExecuteAsyncQuery>;

    /**
     * Estimates the query cost without running it. Only implemented by
     * warehouses with a free, fast estimate (BigQuery dry run).
     */
    estimateQuery?(
        args: WarehouseExecuteAsyncQueryArgs,
    ): Promise<WarehouseQueryEstimate>;

    /** Result fields without running the query; empty when it has no result schema. */
    getQueryFields?(
        sql: string,
        options: { tags: Record<string, string>; values?: AnyType[] },
    ): Promise<WarehouseResults['fields']>;

    /**
     * Runs a query and returns all the results
     * @param sql
     * @param tags
     * @param timezone
     * @param values
     * @deprecated Use streamQuery() instead to avoid loading all results into memory
     */
    runQuery(
        sql: string,
        tags: Record<string, string>,
        timezone?: string,
        values?: AnyType[],
    ): Promise<WarehouseResults>;

    test(): Promise<void>;

    /**
     * The timezone the warehouse session compares and truncates temporal
     * values in. Null where the adapter cannot report one; callers fall back
     * to the project timezone. Modelled because result files hold UTC
     * instants, and reproducing the warehouse's equality outside it needs
     * the timezone it silently used.
     */
    getSessionTimezone(): Promise<string | null>;

    getAllTables(
        schema?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseTables>;

    listDatabases(
        tags?: Record<string, string>,
    ): Promise<WarehouseDatabaseListing>;

    getTablesForDatabase(
        database: WarehouseListedDatabase,
        tags?: Record<string, string>,
    ): Promise<WarehouseTables>;

    getFields(
        tableName: string,
        schema?: string,
        database?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseCatalog>;

    /**
     * The top-level columns of every table in these schemas, in one request per
     * schema or fewer. Absent where the warehouse can only be read table by table.
     */
    getSchemaColumns?(
        schemas: { database: string; schema: string }[],
    ): Promise<WarehouseCatalog>;

    // Absent where the adapter cannot describe tables; null when this table or runtime gives no description
    getTableMetadata?(
        tableName: string,
        schema: string,
        database: string,
    ): Promise<WarehouseTableMetadata | null>;

    // null when the table has no partitions or the warehouse does not report them
    getTablePartitioning(
        tableName: string,
        schema: string,
        database: string,
    ): Promise<TablePartitioning | null>;

    parseWarehouseCatalog(
        rows: Record<string, AnyType>[],
        mapFieldType: (type: string) => DimensionType,
        mapTimestampDomain?: (type: string) => TimestampDomain | undefined,
    ): WarehouseCatalog;

    parseError(error: Error): Error;

    escapeString(value: string): string;
}

export type ApiWarehouseCatalog = {
    status: 'ok';
    results: WarehouseCatalog;
};

export type ApiWarehouseTablesCatalog = {
    status: 'ok';
    results: WarehouseTablesCatalog;
};

export type ApiWarehouseTableFields = {
    status: 'ok';
    results: WarehouseTableSchema;
};

export const MAX_WAREHOUSE_TABLES_FIELDS_LOOKUP = 50;

export type WarehouseTableFieldsLookup = {
    tableName: string;
    schemaName: string;
    databaseName: string | null;
};

export type WarehouseTablesFieldsRequest = {
    tables: WarehouseTableFieldsLookup[];
};

export type WarehouseTableFieldsLookupResult = WarehouseTableFieldsLookup & {
    /** null when the table is missing or the connection cannot read it */
    fields: WarehouseTableSchema | null;
};

export type ApiWarehouseTablesFields = {
    status: 'ok';
    results: WarehouseTableFieldsLookupResult[];
};

export enum PartitionType {
    DATE = 'DATE',
    RANGE = 'RANGE',
}

export type PartitionColumn = {
    partitionType: PartitionType;
    field: string;
};

export enum PartitionGranularity {
    HOUR = 'HOUR',
    DAY = 'DAY',
    MONTH = 'MONTH',
    YEAR = 'YEAR',
}

export type TablePartitioning = {
    partitionColumn: PartitionColumn;
    granularity: PartitionGranularity | null;
    requiresPartitionFilter: boolean;
};
