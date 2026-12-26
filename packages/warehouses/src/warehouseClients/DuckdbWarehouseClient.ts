import {
    DuckDBInstance,
    DuckDBTypeId,
    version as duckdbVersion,
    type DuckDBType,
} from '@duckdb/node-api';
import {
    AnyType,
    assertNoInMemoryDuckdbCredentials,
    assertUnreachable,
    CreateDuckdbCredentials,
    CreateDuckdbDucklakeCredentials,
    CreateDuckdbEmbeddedCredentials,
    CreateDuckdbMotherduckCredentials,
    CreateDucklakeDataPath,
    createNullPrototypeRecord,
    DimensionType,
    DUCKDB_IN_MEMORY_DATABASE,
    DuckdbConnectionType,
    DucklakeCatalogType,
    DucklakeDataPathType,
    formatMilliseconds,
    getErrorMessage,
    getIntrinsicUserAttributeRegex,
    getUserAttributeRegex,
    getWarehouseTableType,
    lightdashVariablePattern,
    Metric,
    MetricType,
    NotImplementedError,
    ParameterError,
    parameterRegex,
    replaceCatalogTable,
    setCatalogTimestampDomain,
    SupportedDbtAdapter,
    WarehouseCatalog,
    WarehouseQueryError,
    WarehouseResults,
    WarehouseTables,
    WarehouseTypes,
    type ResultNumericKind,
    type TimestampDomain,
    type WarehouseQueryPhase,
} from '@lightdash/common';
import { createHash } from 'crypto';
import fsSync from 'fs';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { sanitizeDuckdbError } from '../utils/sanitizeDuckdbError';
import {
    AnalyticsQueryCancelledError,
    toAnalyticsQueryError,
} from './AnalyticsQueryError';
import {
    getEmbeddedDatabaseFileName,
    resolveEmbeddedBundleDatabasePath,
} from './duckdbEmbeddedBundle';
import {
    BLOCKED_FUNCTION_PATTERN,
    DENIED_FUNCTION_NAMES,
    DUCKLAKE_SESSION_TABLE_FUNCTION_PATTERN,
    STORAGE_SESSION_TABLE_FUNCTION_PATTERN,
    USER_TABLE_FUNCTION_PATTERN,
} from './duckdbFunctions';
import { assertDucklakeEnabled } from './ducklakeKillSwitch';
import { classifyMotherduckError } from './MotherduckErrorClassifier';
import * as MotherduckInstanceCache from './MotherduckInstanceCache';
import WarehouseBaseClient from './WarehouseBaseClient';
import WarehouseBaseSqlBuilder from './WarehouseBaseSqlBuilder';

type DuckdbStreamResult = {
    columnCount: number;
    columnNames: () => string[];
    columnType: (columnIndex: number) => DuckDBType;
    yieldRowObjectJson: () => AsyncIterableIterator<Record<string, AnyType>[]>;
};

type DuckdbRunResult = {
    getRowObjects: () => Promise<Record<string, AnyType>[]>;
};

type DuckdbPreparedStatement = {
    statementType: number;
    destroySync: () => void;
};

type DuckdbExtractedStatements = {
    count: number;
    prepare: (index: number) => Promise<DuckdbPreparedStatement>;
};

type DuckdbConnection = {
    run: (
        sql: string,
        values?: AnyType[] | Record<string, AnyType>,
    ) => Promise<DuckdbRunResult>;
    stream: (
        sql: string,
        values?: AnyType[] | Record<string, AnyType>,
    ) => Promise<DuckdbStreamResult>;
    extractStatements: (sql: string) => Promise<DuckdbExtractedStatements>;
    getTableNames: (sql: string, qualified: boolean) => readonly string[];
    interrupt: () => void;
    closeSync?: () => void;
    disconnectSync?: () => void;
};

type DuckdbInstance = {
    connect: () => Promise<DuckdbConnection>;
    closeSync?: () => void;
};

type DuckdbBootstrapTiming = {
    bootstrapMs: number;
    httpfsMs: number;
};

type SharedInstanceAcquisition = {
    instance: DuckdbInstance;
    cacheHit: boolean;
    semaphoreWaitMs: number;
    instanceCreateMs: number;
    bootstrapMs: number;
};

type SharedConnectionAcquisition = SharedInstanceAcquisition & {
    connection: DuckdbConnection;
    connectMs: number;
};

type SharedS3Scope = {
    uris: string[];
    lookup: ReadonlySet<string>;
};

const toSharedS3Scope = (uris: string[]): SharedS3Scope => ({
    uris,
    lookup: new Set(uris),
});

export type DuckdbS3SessionConfig = {
    endpoint: string;
    region?: string;
    accessKey?: string;
    secretKey?: string;
    forcePathStyle: boolean;
    useSsl: boolean;
    /** Limit this DuckDB secret to trusted S3 URIs or prefixes. */
    scope?: string[];
    /** PEM bundle httpfs verifies HTTPS object storage with. */
    caCertFile?: string;
} & (
    | { authMode?: 'default'; getAccessToken?: never }
    | {
          authMode: 'gcp_oauth';
          /** Resolve per query session; the provider owns token caching/refresh. */
          getAccessToken: () => Promise<string>;
          scope: string[];
      }
);

type GcpOAuthS3SessionConfig = Extract<
    DuckdbS3SessionConfig,
    { authMode: 'gcp_oauth' }
>;

export type DuckdbResourceLimits = {
    memoryLimit?: string; // e.g. '256MB'
    threads?: number; // e.g. 1
};

export type DuckdbLogger = {
    info: (message: string, metadata?: Record<string, unknown>) => void;
    warn?: (message: string, metadata?: Record<string, unknown>) => void;
};

export type DuckdbQueryProfileMetrics = {
    latencyMs: number;
    cpuMs: number;
    waitMs: number;
    readParquetMs: number | null;
    /** Time in read_json scans, the format query results are stored in. */
    readJsonMs: number | null;
    bytesRead: number | null;
    rowsReturned: number | null;
    rowsScanned: number | null;
    scanAmplification: number | null;
};

export type DuckdbS3Credentials = {
    type: 'duckdb_s3';
    s3Config: DuckdbS3SessionConfig;
};

export type DuckdbParquetColumns = {
    name: string;
    type: 'VARCHAR' | 'BOOLEAN' | 'TIMESTAMP' | 'INTEGER' | 'BIGINT';
}[];

/** Server-owned manifest. Never accept this configuration from project APIs. */
export type DuckdbParquetSource = {
    /** Trusted provider bytes for exact manifest URLs; staged privately per query. */
    fileBuffers?: ReadonlyMap<string, Uint8Array>;
    scope: string;
    tables: {
        name: string;
        urls: string[];
        columns?: DuckdbParquetColumns;
        /** Disable inferred path columns for tables with mixed partition layouts. */
        hivePartitioning?: boolean;
        /** Suppress historical fallback rows when a captured row has the same identity. */
        fallbackRows?: {
            keyColumns: string[];
            markerColumn: string;
            markerValue: string;
        };
    }[];
    /** Typed, empty lookups for snapshots which have not been published yet. */
    emptyTables?: {
        name: string;
        columns: DuckdbParquetColumns;
    }[];
    /** Exact server-signed GET URLs; never combine with bucket credentials. */
    signedUrls?: boolean;
    /** Sign buffered object URLs only when private staging cannot be used. */
    getSignedUrls?: (urls: readonly string[]) => Promise<readonly string[]>;
    httpAuth?: { bearerToken: string };
    s3Config?: DuckdbS3SessionConfig;
};

export type DuckdbParquetCredentials = {
    type: 'duckdb_parquet';
    /** Resolve again for every session so new files and refreshed credentials are visible. */
    resolveSource: (
        referencedTables?: readonly string[],
    ) => Promise<DuckdbParquetSource>;
};

export type DuckdbConnectionCredentials =
    | DuckdbS3Credentials
    | DuckdbParquetCredentials;

export type DuckdbWarehouseClientOptions = {
    agentSession?: boolean;
    /** Resource-constrained isolated sessions, used for materialization/parquet conversion and embedded databases. */
    resourceLimits?: DuckdbResourceLimits;
    /** Resource limits for query sessions. When combined with instanceCacheKey, they apply to the shared warm instance. */
    sharedResourceLimits?: DuckdbResourceLimits;
    /**
     * Optional process-wide cache key for a shared DuckDB instance.
     * The cache key is the instance identity: callers must use a different key for
     * different connection settings / resource limits. Leave undefined for non-shared
     * usage such as materialization and future MotherDuck querying.
     */
    instanceCacheKey?: string;
    logger?: DuckdbLogger;
    enableQueryProfiling?: boolean;
    onQueryProfile?: (profile: DuckdbQueryProfileMetrics) => void;
    embeddedQueryTimeoutMs?: number;
    enableInstanceCache?: boolean;
    projectUuid?: string;
    /** Process-local per-organization cap for isolated S3 query clients. */
    organizationConcurrencyLimit?: number;
    /**
     * How long a query waits in FIFO order for a free per-organization slot
     * before it fails. Without it, a query over the cap fails at once.
     */
    organizationConcurrencyAcquireTimeoutMs?: number;
    /** Process-local cap, across organizations, on the queries that take a per-organization slot. */
    processConcurrencyLimit?: number;
    /** Interrupt the query and result conversion once this deadline passes. */
    queryTimeoutMs?: number;
    /**
     * Confine the instance to its storage bucket(s) and a private temp
     * directory. Serve sessions only read object storage, so they have no
     * use for anything else on disk or on the network.
     */
    objectStorageOnly?: boolean;
    /** Confine an isolated session to exactly these local files. */
    localFiles?: readonly string[];
    /** Let DuckLake use a catalog file or data path on this server's filesystem. */
    allowDucklakeServerFiles?: boolean;
    /** Let DuckLake storage without stored keys use this server's cloud identity. */
    allowDucklakeAmbientCredentials?: boolean;
};

export const mapFieldTypeFromTypeId = (typeId: number): DimensionType => {
    switch (typeId) {
        case DuckDBTypeId.DATE:
            return DimensionType.DATE;
        case DuckDBTypeId.TIME:
        case DuckDBTypeId.TIME_TZ:
        case DuckDBTypeId.TIMESTAMP:
        case DuckDBTypeId.TIMESTAMP_S:
        case DuckDBTypeId.TIMESTAMP_MS:
        case DuckDBTypeId.TIMESTAMP_NS:
        case DuckDBTypeId.TIMESTAMP_TZ:
            return DimensionType.TIMESTAMP;
        case DuckDBTypeId.BOOLEAN:
            return DimensionType.BOOLEAN;
        case DuckDBTypeId.TINYINT:
        case DuckDBTypeId.SMALLINT:
        case DuckDBTypeId.INTEGER:
        case DuckDBTypeId.BIGINT:
        case DuckDBTypeId.HUGEINT:
        case DuckDBTypeId.UTINYINT:
        case DuckDBTypeId.USMALLINT:
        case DuckDBTypeId.UINTEGER:
        case DuckDBTypeId.UBIGINT:
        case DuckDBTypeId.UHUGEINT:
        case DuckDBTypeId.FLOAT:
        case DuckDBTypeId.DOUBLE:
        case DuckDBTypeId.DECIMAL:
            return DimensionType.NUMBER;
        default:
            return DimensionType.STRING;
    }
};

const getNumericKindFromType = (type: DuckDBType): ResultNumericKind | null => {
    switch (type.typeId) {
        case DuckDBTypeId.TINYINT:
        case DuckDBTypeId.SMALLINT:
        case DuckDBTypeId.INTEGER:
        case DuckDBTypeId.BIGINT:
        case DuckDBTypeId.HUGEINT:
        case DuckDBTypeId.UTINYINT:
        case DuckDBTypeId.USMALLINT:
        case DuckDBTypeId.UINTEGER:
        case DuckDBTypeId.UBIGINT:
        case DuckDBTypeId.UHUGEINT:
            return { kind: 'integer' };
        case DuckDBTypeId.FLOAT:
        case DuckDBTypeId.DOUBLE:
            return { kind: 'float' };
        case DuckDBTypeId.DECIMAL:
            return { kind: 'decimal', scale: type.scale };
        default:
            return null;
    }
};

export const getDuckdbTimestampDomainFromString = (
    typeName: string,
): TimestampDomain | undefined => {
    const upper = typeName.toUpperCase().replace(/\(\d+\)/, '');
    if (upper === 'TIMESTAMP WITH TIME ZONE' || upper === 'TIMESTAMPTZ')
        return 'aware';
    // TIMESTAMP and its precision variants (TIMESTAMP_S/_MS/_NS)
    if (upper.startsWith('TIMESTAMP')) return 'naive';
    return undefined;
};

export const mapFieldTypeFromDuckdbTypeName = (
    typeName: string,
): DimensionType => {
    const upper = typeName.toUpperCase();
    const typeId = {
        'TIMESTAMP WITH TIME ZONE': DuckDBTypeId.TIMESTAMP_TZ,
        TIMESTAMPTZ: DuckDBTypeId.TIMESTAMP_TZ,
        'TIME WITH TIME ZONE': DuckDBTypeId.TIME_TZ,
        TIMETZ: DuckDBTypeId.TIME_TZ,
        REAL: DuckDBTypeId.FLOAT,
        NUMERIC: DuckDBTypeId.DECIMAL,
        ...DuckDBTypeId,
    }[upper.replace(/\(.*\)$/, '') as keyof typeof DuckDBTypeId];
    return mapFieldTypeFromTypeId(typeof typeId === 'number' ? typeId : 0);
};

const mapFieldTypeFromString = (typeName: string): DimensionType => {
    const upper = typeName.toUpperCase();
    if (upper === 'DATE') return DimensionType.DATE;
    if (
        upper.includes('TIMESTAMP') ||
        upper === 'TIME' ||
        upper === 'TIMETZ' ||
        upper === 'TIME WITH TIME ZONE'
    )
        return DimensionType.TIMESTAMP;
    if (upper === 'BOOLEAN') return DimensionType.BOOLEAN;
    if (upper === 'INTERVAL') return DimensionType.STRING;
    if (
        upper.includes('INT') ||
        upper === 'FLOAT' ||
        upper === 'DOUBLE' ||
        upper === 'REAL' ||
        upper.startsWith('DECIMAL') ||
        upper.startsWith('NUMERIC') ||
        upper === 'HUGEINT' ||
        upper === 'UHUGEINT'
    )
        return DimensionType.NUMBER;
    return DimensionType.STRING;
};

const DUCKDB_INTERNAL_CREDENTIALS: CreateDuckdbMotherduckCredentials = {
    type: WarehouseTypes.DUCKDB,
    connectionType: DuckdbConnectionType.MOTHERDUCK,
    database: DUCKDB_IN_MEMORY_DATABASE,
    schema: 'main',
    token: '',
};

export class DuckdbSqlBuilder extends WarehouseBaseSqlBuilder {
    getEscapeStringQuoteChar(): string {
        return "'";
    }

    getAdapterType(): SupportedDbtAdapter {
        return SupportedDbtAdapter.DUCKDB;
    }

    getFloatingType(): string {
        return 'DOUBLE';
    }

    getMetricSql(sql: string, metric: Metric): string {
        switch (metric.type) {
            case MetricType.PERCENTILE:
                return `QUANTILE_CONT(${sql}, ${(metric.percentile ?? 50) / 100})`;
            case MetricType.MEDIAN:
                return `MEDIAN(${sql})`;
            default:
                return super.getMetricSql(sql, metric);
        }
    }

    concatString(...args: string[]): string {
        return `(${args.join(' || ')})`;
    }
}

/**
 * Simple single-permit semaphore (mutex) for async code.
 * Ensures only one caller at a time enters the critical section,
 * while others await their turn.
 */
class AsyncSemaphore {
    private queue: Array<() => void> = [];

    private held = false;

    acquire(): Promise<void> {
        if (!this.held) {
            this.held = true;
            return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
            this.queue.push(resolve);
        });
    }

    release(): void {
        const next = this.queue.shift();
        if (next) {
            next();
        } else {
            this.held = false;
        }
    }
}

class ConcurrencyBudget {
    private active = 0;

    private pendingAcquires: Array<{
        resolve: (acquired: boolean) => void;
        timeout?: ReturnType<typeof setTimeout>;
    }> = [];

    constructor(private readonly limit: number) {}

    tryAcquire(): boolean {
        if (this.active >= this.limit) {
            return false;
        }

        this.active += 1;
        return true;
    }

    acquire(timeoutMs?: number): Promise<boolean> {
        if (this.tryAcquire()) {
            return Promise.resolve(true);
        }

        return new Promise<boolean>((resolve) => {
            const pendingAcquire: (typeof this.pendingAcquires)[number] = {
                resolve,
            };
            if (timeoutMs !== undefined) {
                const timeout = setTimeout(() => {
                    const index = this.pendingAcquires.indexOf(pendingAcquire);
                    if (index === -1) {
                        return;
                    }

                    this.pendingAcquires.splice(index, 1);
                    resolve(false);
                }, timeoutMs);
                timeout.unref();
                pendingAcquire.timeout = timeout;
            }
            this.pendingAcquires.push(pendingAcquire);
        });
    }

    release(): void {
        if (this.active === 0) {
            return;
        }

        const pendingAcquire = this.pendingAcquires.shift();
        if (pendingAcquire) {
            if (pendingAcquire.timeout) {
                clearTimeout(pendingAcquire.timeout);
            }
            pendingAcquire.resolve(true);
            return;
        }

        this.active -= 1;
    }

    isIdle(): boolean {
        return this.active === 0;
    }

    reset(): void {
        this.active = 0;
        const pendingAcquires = this.pendingAcquires.splice(0);
        pendingAcquires.forEach(({ resolve, timeout }) => {
            if (timeout) {
                clearTimeout(timeout);
            }
            resolve(false);
        });
    }
}

export const DUCKDB_DEFAULT_QUERY_TIMEOUT_MS = 120_000;

const DUCKDB_CANCELLATION_POLL_MS = 100;

class ParquetQueryTimeoutError extends WarehouseQueryError {
    constructor() {
        super(
            'Analytics query exceeded the 120 second execution limit and was stopped. Try a narrower date range.',
        );
    }
}

// DuckDB StatementType values — see duckdb/common/enums/statement_type.hpp
const ALLOWED_STATEMENT_TYPES_USER_SQL = new Set([1 /* SELECT */]);

const BASE_TABLE_PLAN_SCANS = new Set(['seq_scan', 'ducklake_scan']);

// MotherDuck binds a table in the account to this scan. User SQL cannot call it by name.
const MOTHERDUCK_BASE_TABLE_PLAN_SCANS = new Set([
    ...BASE_TABLE_PLAN_SCANS,
    'md_remote_catalog_table',
]);

const BLOCKED_STATEMENT_TYPES_INTERNAL_SQL = new Set([
    12, // VARIABLE_SET
    20, // SET
    21, // LOAD
    23, // EXTENSION (INSTALL)
    25, // ATTACH
    26, // DETACH
]);

const BLOCKED_USER_SQL_FILE_FUNCTION_PATTERN =
    /\b(read\s*_\s*(?:blob|csv(?:\s*_\s*auto)?|json(?:\s*_\s*(?:auto|objects(?:\s*_\s*auto)?))?|ndjson(?:\s*_\s*(?:auto|objects(?:\s*_\s*auto)?))?|parquet|text|xlsx|duckdb)|parquet\s*_\s*(?:scan|metadata|schema|file\s*_\s*metadata|full\s*_\s*metadata|kv\s*_\s*metadata|bloom\s*_\s*probe)|sniff\s*_\s*csv|csv\s*_\s*sniffer|glob|sqlite\s*_\s*scan|postgres\s*_\s*scan|mysql\s*_\s*scan)\s*"?\s*\(/i;

// DuckLake's own functions on a catalog that write to its storage
const DUCKLAKE_WRITE_FUNCTION_PATTERN =
    /^(?:merge_adjacent_files|set_option|set_commit_message)$/i;

// Names that DuckDB opens as a file when no table has them
const FILE_TABLE_NAME_PATTERN =
    /\.(?:csv|tsv|json|jsonl|ndjson|parquet|xlsx|db|ddb|duckdb)(?:\.(?:gz|zst))?(?:\?|$)/i;

const DUCKLAKE_CATALOG_ALIAS_PATTERN = /^[a-z_][a-z0-9_]*$/i;

// Names DuckDB already resolves to its own catalogs, schemas or views
const RESERVED_DUCKLAKE_CATALOG_ALIASES = new Set([
    'main',
    'temp',
    'system',
    'memory',
    'pg_catalog',
    'information_schema',
    'pg_settings',
]);

const usesAmbientCredentials = (dataPath: CreateDucklakeDataPath): boolean => {
    switch (dataPath.type) {
        case DucklakeDataPathType.S3:
            return !(dataPath.accessKeyId && dataPath.secretAccessKey);
        case DucklakeDataPathType.GCS:
            return !(dataPath.hmacKeyId && dataPath.hmacSecret);
        case DucklakeDataPathType.AZURE:
            return !(
                dataPath.connectionString ||
                (dataPath.accountName && dataPath.accountKey)
            );
        case DucklakeDataPathType.LOCAL:
            return false;
        default:
            return assertUnreachable(
                dataPath,
                'Unknown DuckLake data path type',
            );
    }
};

const assertValidDucklakeConnection = (
    ducklake: CreateDuckdbDucklakeCredentials,
    options: DuckdbWarehouseClientOptions | undefined,
): void => {
    assertDucklakeEnabled();
    const alias = ducklake.catalogAlias ?? 'ducklake';
    if (
        !DUCKLAKE_CATALOG_ALIAS_PATTERN.test(alias) ||
        RESERVED_DUCKLAKE_CATALOG_ALIASES.has(alias.toLowerCase())
    ) {
        throw new ParameterError(
            'The DuckLake catalog alias must start with a letter or underscore and contain only letters, numbers and underscores. It cannot be a reserved DuckDB name.',
        );
    }
    if (
        !options?.allowDucklakeServerFiles &&
        (ducklake.catalog.type !== DucklakeCatalogType.POSTGRES ||
            ducklake.dataPath.type === DucklakeDataPathType.LOCAL)
    ) {
        throw new ParameterError(
            'This instance does not allow DuckLake catalogs or data paths on the server filesystem',
        );
    }
    if (
        ducklake.dataPath.type === DucklakeDataPathType.LOCAL &&
        !ducklake.dataPath.path.trim()
    ) {
        throw new ParameterError('The DuckLake local data path is required');
    }
    if (
        !options?.allowDucklakeAmbientCredentials &&
        usesAmbientCredentials(ducklake.dataPath)
    ) {
        throw new ParameterError(
            'This instance requires explicit credentials for DuckLake data storage',
        );
    }
};

export const buildMotherduckConnectionString = ({
    database,
    token,
}: Pick<CreateDuckdbMotherduckCredentials, 'database' | 'token'>): string => {
    const params = new URLSearchParams({
        motherduck_token: token,
        saas_mode: 'true',
    });

    return `md:${encodeURIComponent(database)}?${params.toString()}`;
};

const EMBEDDED_DATASET_PATTERN = /^[a-z0-9_-]+$/;

const DEFAULT_EMBEDDED_DATA_DIRECTORY = path.resolve(
    __dirname,
    '../../../backend/assets/playground',
);

const EMBEDDED_RESOURCE_LIMITS: Required<DuckdbResourceLimits> = {
    memoryLimit: '256MB',
    threads: 1,
};

const EMBEDDED_QUERY_TIMEOUT_MS = 10_000;

// Sessions only create temporary secrets. This cannot change once an instance
// has used its secret manager, so it is set when the instance is created.
const INSTANCE_OPTIONS = { allow_persistent_secrets: 'false' };

const getPositiveIntegerEnvironmentVariable = (
    name: string,
    defaultValue: number,
): number => {
    const environmentValue = process.env[name]?.trim();
    if (!environmentValue || !/^\d+$/.test(environmentValue)) {
        return defaultValue;
    }

    const value = Number(environmentValue);
    return Number.isSafeInteger(value) && value > 0 ? value : defaultValue;
};

const EMBEDDED_MAX_CONCURRENT_QUERIES = getPositiveIntegerEnvironmentVariable(
    'PLAYGROUND_MAX_CONCURRENT_QUERIES',
    8,
);

const EMBEDDED_MAX_CONCURRENT_QUERIES_PER_ORGANIZATION =
    getPositiveIntegerEnvironmentVariable(
        'PLAYGROUND_MAX_CONCURRENT_QUERIES_PER_ORGANIZATION',
        4,
    );

// Shorter slot waits are scheduling noise, not contention
const SLOT_WAIT_LOG_THRESHOLD_MS = 100;
const EMBEDDED_CONCURRENCY_ACQUIRE_TIMEOUT_MS =
    getPositiveIntegerEnvironmentVariable(
        'PLAYGROUND_CONCURRENCY_ACQUIRE_TIMEOUT_MS',
        15_000,
    );

const resolveEmbeddedDatabasePath = (
    dataset: string,
    bundleVersion: string | undefined,
): string => {
    if (!EMBEDDED_DATASET_PATTERN.test(dataset)) {
        throw new ParameterError(
            'Embedded DuckDB dataset must contain only lowercase letters, numbers, hyphens, and underscores',
        );
    }

    const baseDirectory =
        process.env.PLAYGROUND_DATA_DIR ?? DEFAULT_EMBEDDED_DATA_DIRECTORY;
    let realBaseDirectory: string;
    try {
        realBaseDirectory = fsSync.realpathSync(baseDirectory);
    } catch {
        throw new ParameterError(
            `Embedded DuckDB dataset "${dataset}" was not found in ${baseDirectory}`,
        );
    }

    const databasePath = bundleVersion
        ? resolveEmbeddedBundleDatabasePath(
              baseDirectory,
              dataset,
              bundleVersion,
          )
        : path.join(baseDirectory, getEmbeddedDatabaseFileName(dataset));
    let realDatabasePath: string;
    try {
        realDatabasePath = fsSync.realpathSync(databasePath);
    } catch {
        throw new ParameterError(
            `Embedded DuckDB dataset "${dataset}" was not found in ${baseDirectory}`,
        );
    }

    const relativePath = path.relative(realBaseDirectory, realDatabasePath);
    if (
        relativePath === '' ||
        relativePath.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativePath)
    ) {
        throw new ParameterError(
            `Embedded DuckDB dataset "${dataset}" resolves outside ${baseDirectory}`,
        );
    }

    return realDatabasePath;
};

export class DuckdbWarehouseClient extends WarehouseBaseClient<CreateDuckdbMotherduckCredentials> {
    private static readonly sharedInstances = new Map<string, DuckdbInstance>();

    private static readonly sharedInstanceResourceLimits = new Map<
        string,
        DuckdbResourceLimits | undefined
    >();

    private static readonly sharedInstanceSemaphores = new Map<
        string,
        AsyncSemaphore
    >();

    /**
     * The Google access token each shared instance's GCS secret currently
     * holds. Secrets belong to the instance, not the connection, so concurrent
     * sessions replacing the same secret race in the catalog. Sessions skip
     * the replacement while the token is unchanged.
     */
    private static readonly sharedInstanceGcsTokens = new Map<string, string>();

    /**
     * The S3 URIs each shared instance's secret is scoped to. Sessions that
     * need a URI outside it widen the secret in place; it is never narrowed
     * while other sessions may still read through it.
     */
    private static readonly sharedInstanceS3Scopes = new Map<
        string,
        SharedS3Scope
    >();

    private static readonly sharedInstanceS3SecretLocks = new Map<
        string,
        AsyncSemaphore
    >();

    private static readonly embeddedConcurrencyBudget = new ConcurrencyBudget(
        EMBEDDED_MAX_CONCURRENT_QUERIES,
    );

    private static readonly parquetConcurrencyBudget = new ConcurrencyBudget(2);

    private static readonly embeddedOrganizationConcurrencyBudgets = new Map<
        string,
        ConcurrencyBudget
    >();

    private static readonly organizationConcurrencyBudgets = new Map<
        string,
        ConcurrencyBudget
    >();

    private static readonly processConcurrencyBudgets = new Map<
        number,
        ConcurrencyBudget
    >();

    private static readonly sqlBuilder = new DuckdbSqlBuilder();

    private readonly databasePath: string;

    private readonly s3Config?: DuckdbS3SessionConfig;

    private readonly parquetConfig?: DuckdbParquetCredentials;

    private readonly ducklakeConfig?: CreateDuckdbDucklakeCredentials;

    private readonly embeddedConfig?: CreateDuckdbEmbeddedCredentials;

    private readonly resourceLimits?: DuckdbResourceLimits;

    private readonly sharedResourceLimits?: DuckdbResourceLimits;

    private readonly instanceCacheKey?: string;

    private readonly logger?: DuckdbLogger;

    private readonly enableQueryProfiling: boolean;

    private readonly onQueryProfile?: (
        profile: DuckdbQueryProfileMetrics,
    ) => void;

    private readonly embeddedQueryTimeoutMs: number;

    private readonly enableInstanceCache: boolean;

    private readonly projectUuid?: string;

    private readonly organizationConcurrencyLimit?: number;

    private readonly organizationConcurrencyAcquireTimeoutMs: number;

    private readonly processConcurrencyLimit?: number;

    private readonly queryTimeoutMs?: number;

    private readonly objectStorageOnly: boolean;

    private readonly localFiles?: readonly string[];

    private allowsPreAggregateFileReads = false;

    private hasWarnedAboutMotherduckTimezone = false;

    constructor(
        credentials?: CreateDuckdbCredentials | DuckdbConnectionCredentials,
        options?: DuckdbWarehouseClientOptions,
    ) {
        const isS3Only =
            credentials &&
            'type' in credentials &&
            credentials.type === 'duckdb_s3';
        const isParquet = credentials?.type === 'duckdb_parquet';
        if (
            credentials?.type === WarehouseTypes.DUCKDB &&
            credentials.connectionType === DuckdbConnectionType.ANALYTICS
        ) {
            throw new ParameterError(
                'Analytics connections must be resolved by the internal project service',
            );
        }
        const isDucklake =
            !isS3Only &&
            credentials &&
            'type' in credentials &&
            credentials.type === WarehouseTypes.DUCKDB &&
            credentials.connectionType === DuckdbConnectionType.DUCKLAKE;
        const isEmbedded =
            !isS3Only &&
            credentials &&
            'type' in credentials &&
            credentials.type === WarehouseTypes.DUCKDB &&
            credentials.connectionType === DuckdbConnectionType.EMBEDDED;

        let effectiveCredentials: CreateDuckdbMotherduckCredentials;
        if (isS3Only || isParquet) {
            effectiveCredentials = DUCKDB_INTERNAL_CREDENTIALS;
        } else if (isDucklake) {
            const ducklake = credentials as CreateDuckdbDucklakeCredentials;
            assertValidDucklakeConnection(ducklake, options);
            // DuckLake is attached on top of an in-memory base instance.
            // Surface the catalog alias as the DuckDB database name so the
            // existing information_schema queries line up.
            effectiveCredentials = {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.MOTHERDUCK,
                database: ducklake.catalogAlias ?? 'ducklake',
                schema: ducklake.schema,
                token: '',
                threads: ducklake.threads,
                requireUserCredentials: ducklake.requireUserCredentials,
                startOfWeek: ducklake.startOfWeek,
                dataTimezone: ducklake.dataTimezone,
            };
        } else if (isEmbedded) {
            effectiveCredentials = DUCKDB_INTERNAL_CREDENTIALS;
        } else {
            effectiveCredentials =
                (credentials as CreateDuckdbMotherduckCredentials) ??
                DUCKDB_INTERNAL_CREDENTIALS;
        }

        super(
            effectiveCredentials,
            new DuckdbSqlBuilder(effectiveCredentials.startOfWeek),
            options,
        );

        if (isS3Only) {
            this.s3Config = (credentials as DuckdbS3Credentials).s3Config;
        }

        if (isParquet) {
            this.parquetConfig = credentials as DuckdbParquetCredentials;
            if (options?.instanceCacheKey || options?.enableInstanceCache) {
                throw new ParameterError(
                    'Parquet project sessions cannot share a DuckDB instance',
                );
            }
        }

        if (isDucklake) {
            this.ducklakeConfig =
                credentials as CreateDuckdbDucklakeCredentials;
        }

        if (isEmbedded) {
            this.embeddedConfig =
                credentials as CreateDuckdbEmbeddedCredentials;
        }

        // Project DuckDB credentials map to MotherDuck only. The in-memory
        // internal credentials remain available for pre-aggregate helper flows.
        // Internal means "built from our own credentials object", never the
        // database name: a project connection can carry any name.
        if (this.embeddedConfig) {
            this.databasePath = resolveEmbeddedDatabasePath(
                this.embeddedConfig.dataset,
                this.embeddedConfig.bundleVersion,
            );
        } else if (
            this.ducklakeConfig ||
            effectiveCredentials === DUCKDB_INTERNAL_CREDENTIALS
        ) {
            this.databasePath = DUCKDB_IN_MEMORY_DATABASE;
        } else {
            assertNoInMemoryDuckdbCredentials(effectiveCredentials);
            const token = effectiveCredentials.token.trim();
            if (!token) {
                throw new ParameterError(
                    'MotherDuck token is required for DuckDB warehouse connections',
                );
            }
            this.databasePath = buildMotherduckConnectionString({
                database: effectiveCredentials.database,
                token,
            });
        }

        this.resourceLimits = this.embeddedConfig
            ? {
                  ...EMBEDDED_RESOURCE_LIMITS,
                  ...options?.resourceLimits,
              }
            : options?.resourceLimits;
        this.sharedResourceLimits = isParquet
            ? {
                  memoryLimit: '256MB',
                  // Parallel JSON decoders can exhaust this budget before spilling.
                  threads: 1,
                  ...options?.sharedResourceLimits,
              }
            : options?.sharedResourceLimits;
        // DuckLake attaches a postgres catalog secret on every fresh DuckDB
        // instance, and the postgres extension only pools 8 connections per
        // instance — so parallel getFields() calls during project compile
        // exhaust the pool. Default DuckLake clients to a shared warm instance
        // keyed on the credentials so the attach runs once.
        const ducklakeAutoCacheKey = this.ducklakeConfig
            ? `ducklake:${DuckdbWarehouseClient.hashDucklakeConfig(this.ducklakeConfig)}`
            : undefined;
        this.instanceCacheKey =
            options?.instanceCacheKey ?? ducklakeAutoCacheKey;
        this.logger = options?.logger;
        this.enableQueryProfiling =
            !isParquet && (options?.enableQueryProfiling ?? false);
        this.onQueryProfile = options?.onQueryProfile;
        this.embeddedQueryTimeoutMs =
            options?.embeddedQueryTimeoutMs ?? EMBEDDED_QUERY_TIMEOUT_MS;
        this.enableInstanceCache = options?.enableInstanceCache ?? false;
        this.projectUuid = options?.projectUuid;
        this.organizationConcurrencyLimit =
            options?.organizationConcurrencyLimit;
        this.organizationConcurrencyAcquireTimeoutMs =
            options?.organizationConcurrencyAcquireTimeoutMs ?? 0;
        this.processConcurrencyLimit = options?.processConcurrencyLimit;
        this.queryTimeoutMs = options?.queryTimeoutMs;
        this.objectStorageOnly = options?.objectStorageOnly ?? false;
        this.localFiles = options?.localFiles;
    }

    private static hashDucklakeConfig(
        ducklake: CreateDuckdbDucklakeCredentials,
    ): string {
        return createHash('sha256')
            .update(JSON.stringify(ducklake))
            .digest('hex')
            .slice(0, 16);
    }

    static createForPreAggregate(
        credentials: DuckdbS3Credentials,
        options?: DuckdbWarehouseClientOptions,
    ): DuckdbWarehouseClient {
        const client = new DuckdbWarehouseClient(credentials, options);
        client.allowsPreAggregateFileReads = true;
        return client;
    }

    /** An isolated client that can read these files and nothing else. */
    static createForLocalFiles(
        localFiles: readonly string[],
        options: DuckdbWarehouseClientOptions & {
            resourceLimits: DuckdbResourceLimits;
        },
    ): DuckdbWarehouseClient {
        const client = new DuckdbWarehouseClient(undefined, {
            ...options,
            localFiles,
        });
        client.allowsPreAggregateFileReads = true;
        return client;
    }

    private static getSharedInstanceSemaphore(
        instanceCacheKey: string,
    ): AsyncSemaphore {
        const existingSemaphore =
            DuckdbWarehouseClient.sharedInstanceSemaphores.get(
                instanceCacheKey,
            );

        if (existingSemaphore) {
            return existingSemaphore;
        }

        const semaphore = new AsyncSemaphore();
        DuckdbWarehouseClient.sharedInstanceSemaphores.set(
            instanceCacheKey,
            semaphore,
        );
        return semaphore;
    }

    private getRequiredInstanceCacheKey(): string {
        if (!this.instanceCacheKey) {
            throw new Error(
                'DuckDB instanceCacheKey is required for shared instances',
            );
        }

        return this.instanceCacheKey;
    }

    private static async tryAcquireEmbeddedConcurrency(
        organizationUuid?: string,
    ): Promise<(() => void) | undefined> {
        const acquireDeadline =
            Date.now() + EMBEDDED_CONCURRENCY_ACQUIRE_TIMEOUT_MS;
        const globalAcquired =
            await DuckdbWarehouseClient.embeddedConcurrencyBudget.acquire(
                EMBEDDED_CONCURRENCY_ACQUIRE_TIMEOUT_MS,
            );
        if (!globalAcquired) {
            return undefined;
        }

        if (!organizationUuid) {
            let released = false;
            return () => {
                if (released) {
                    return;
                }
                released = true;
                DuckdbWarehouseClient.embeddedConcurrencyBudget.release();
            };
        }

        const organizationBudget =
            DuckdbWarehouseClient.embeddedOrganizationConcurrencyBudgets.get(
                organizationUuid,
            ) ??
            new ConcurrencyBudget(
                EMBEDDED_MAX_CONCURRENT_QUERIES_PER_ORGANIZATION,
            );
        DuckdbWarehouseClient.embeddedOrganizationConcurrencyBudgets.set(
            organizationUuid,
            organizationBudget,
        );

        const organizationAcquired = await organizationBudget.acquire(
            Math.max(0, acquireDeadline - Date.now()),
        );
        if (!organizationAcquired) {
            DuckdbWarehouseClient.embeddedConcurrencyBudget.release();
            return undefined;
        }

        let released = false;
        return () => {
            if (released) {
                return;
            }
            released = true;
            organizationBudget.release();
            DuckdbWarehouseClient.embeddedConcurrencyBudget.release();
            if (organizationBudget.isIdle()) {
                DuckdbWarehouseClient.embeddedOrganizationConcurrencyBudgets.delete(
                    organizationUuid,
                );
            }
        };
    }

    private static async acquireOrganizationConcurrency(
        organizationUuid: string,
        limit: number,
        timeoutMs: number,
        processLimit: number | undefined,
    ): Promise<(() => void) | undefined> {
        const acquireDeadline = Date.now() + timeoutMs;
        const key = `${limit}:${organizationUuid}`;
        const budget =
            DuckdbWarehouseClient.organizationConcurrencyBudgets.get(key) ??
            new ConcurrencyBudget(limit);
        DuckdbWarehouseClient.organizationConcurrencyBudgets.set(key, budget);
        const acquired =
            timeoutMs > 0
                ? await budget.acquire(timeoutMs)
                : budget.tryAcquire();
        if (!acquired) {
            if (budget.isIdle()) {
                DuckdbWarehouseClient.organizationConcurrencyBudgets.delete(
                    key,
                );
            }
            return undefined;
        }
        const releaseOrganization = () => {
            budget.release();
            if (budget.isIdle()) {
                DuckdbWarehouseClient.organizationConcurrencyBudgets.delete(
                    key,
                );
            }
        };
        if (!processLimit) {
            let organizationReleased = false;
            return () => {
                if (organizationReleased) {
                    return;
                }
                organizationReleased = true;
                releaseOrganization();
            };
        }
        // Organization slot first, so one organization's queue cannot hold process slots
        const processBudget =
            DuckdbWarehouseClient.processConcurrencyBudgets.get(processLimit) ??
            new ConcurrencyBudget(processLimit);
        DuckdbWarehouseClient.processConcurrencyBudgets.set(
            processLimit,
            processBudget,
        );
        const processAcquired =
            timeoutMs > 0
                ? await processBudget.acquire(
                      Math.max(0, acquireDeadline - Date.now()),
                  )
                : processBudget.tryAcquire();
        if (!processAcquired) {
            releaseOrganization();
            return undefined;
        }
        let released = false;
        return () => {
            if (released) {
                return;
            }
            released = true;
            processBudget.release();
            releaseOrganization();
        };
    }

    private getSQLWithMetadata(sql: string, tags?: Record<string, string>) {
        if (!tags) {
            return sql;
        }

        return `${sql}\n-- ${JSON.stringify(tags)}`;
    }

    private static async hardenInstance(db: DuckdbConnection): Promise<void> {
        await db.run('SET allow_community_extensions = false;');
        await db.run('SET autoinstall_known_extensions = false;');
        await db.run('SET autoload_known_extensions = false;');
        await db.run('SET allow_unredacted_secrets = false;');
    }

    /**
     * Freeze the instance configuration. Runs last in setup: only the listed
     * settings can change afterwards, for every connection to the instance.
     */
    private static async lockConfiguration(
        db: DuckdbConnection,
        changeableConfigs: readonly string[],
    ): Promise<void> {
        await db.run(
            `SET allowed_configs = [${changeableConfigs
                .map((config) => `'${config}'`)
                .join(', ')}];`,
        );
        await db.run('SET lock_configuration = true;');
    }

    /**
     * Where a query writes its profile, if it writes one. Profiles are written
     * to a local file. Locked-down sessions can only write to their own temp
     * directory, when they have one; DuckLake sessions only reach their lake.
     */
    private getProfileDirectory(
        sessionTempDirectory: string | undefined,
    ): string | undefined {
        if (
            !this.logger ||
            !this.enableQueryProfiling ||
            this.embeddedConfig ||
            this.ducklakeConfig ||
            this.isMotherduck()
        ) {
            return undefined;
        }
        return (
            sessionTempDirectory ??
            (this.objectStorageOnly ? undefined : os.tmpdir())
        );
    }

    /** Settings a query still sets on its session after setup. */
    private getQueryConfigs(
        sessionTempDirectory: string | undefined,
    ): string[] {
        return [
            'TimeZone',
            ...(this.getProfileDirectory(sessionTempDirectory)
                ? ['enable_profiling', 'profiling_output']
                : []),
            ...(this.embeddedConfig ? ['disabled_filesystems'] : []),
        ];
    }

    /**
     * Limit the instance to its storage bucket(s) and a private temp
     * directory for spill. Runs last in bootstrap: extensions are already
     * loaded and the lockdown cannot be lifted afterwards, while the storage
     * secret can still be replaced on the running instance.
     */
    private static async restrictToObjectStorage(
        db: DuckdbConnection,
        client: DuckdbWarehouseClient,
    ): Promise<void> {
        const escape = DuckdbWarehouseClient.escapeDuckdbString;
        const buckets = new Set(
            (client.s3Config?.scope ?? []).map((uri) => {
                const { protocol, host } = new URL(uri);
                return `${protocol}//${host}/`;
            }),
        );
        if (buckets.size === 0) {
            throw new Error(
                'DuckDB object-storage sessions need a storage scope',
            );
        }
        const tempDirectory = client.instanceCacheKey
            ? path.join(
                  os.tmpdir(),
                  `duckdb-serve-${createHash('sha256')
                      .update(client.instanceCacheKey)
                      .digest('hex')
                      .slice(0, 16)}`,
              )
            : await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-serve-'));
        await fs.mkdir(tempDirectory, { recursive: true });
        await db.run(`SET temp_directory = '${escape(tempDirectory)}';`);
        await db.run(
            `SET allowed_directories = [${[`${tempDirectory}/`, ...buckets]
                .map((directory) => `'${escape(directory)}'`)
                .join(', ')}];`,
        );
        await db.run('SET enable_external_access = false;');
    }

    /**
     * Limit an isolated instance to exactly these files, plus the temp
     * directory DuckDB allows itself.
     */
    private static async restrictToFiles(
        db: DuckdbConnection,
        files: readonly string[],
    ): Promise<void> {
        if (files.length === 0) {
            throw new Error(
                'DuckDB file-scoped sessions need at least one file',
            );
        }
        const paths = files.map(
            (file) => `'${DuckdbWarehouseClient.escapeDuckdbString(file)}'`,
        );
        await db.run(`SET allowed_paths = [${paths.join(', ')}];`);
        await db.run('SET enable_external_access = false;');
    }

    private static async applyResourceLimits(
        db: DuckdbConnection,
        resourceLimits?: DuckdbResourceLimits,
    ): Promise<void> {
        if (resourceLimits?.memoryLimit) {
            await db.run(`SET memory_limit = '${resourceLimits.memoryLimit}';`);
        }

        if (resourceLimits?.threads) {
            await db.run(`SET threads = ${resourceLimits.threads};`);
        }
    }

    /**
     * Limit a DuckLake instance to its local data path, or to object storage
     * when its data is in the cloud. DuckDB still allows its catalog and temp
     * files. Runs after the catalog is attached.
     */
    private static async restrictToDucklake(
        db: DuckdbConnection,
        { dataPath }: CreateDuckdbDucklakeCredentials,
    ): Promise<void> {
        const escape = DuckdbWarehouseClient.escapeDuckdbString;
        if (dataPath.type === DucklakeDataPathType.LOCAL) {
            // DuckDB expands a leading ~ to the home directory; Node does not
            const expanded = dataPath.path.replace(/^~(?=$|[\\/])/, () =>
                os.homedir(),
            );
            const directory = path.join(path.resolve(expanded), path.sep);
            await db.run(`SET allowed_directories = ['${escape(directory)}'];`);
            await db.run('SET enable_external_access = false;');
            return;
        }
        if (dataPath.type !== DucklakeDataPathType.AZURE) {
            // A path only names a file; its query string cannot change the secret's settings
            await db.run('SET GLOBAL s3_url_compatibility_mode = true;');
            // httpfs copies AWS_* variables into settings; storage uses the lake's secret
            await db.run("SET GLOBAL s3_access_key_id = '';");
            await db.run("SET GLOBAL s3_secret_access_key = '';");
            await db.run("SET GLOBAL s3_session_token = '';");
        }
        // Tables can include files from other storage than the data path
        const schemes = [
            's3',
            's3a',
            's3n',
            'r2',
            'gs',
            'gcs',
            'az',
            'azure',
            'abfs',
            'abfss',
            'hf',
        ];
        await db.run(
            `SET allowed_directories = [${schemes
                .map((scheme) => `'${scheme}://'`)
                .join(', ')}];`,
        );
        await db.run('SET enable_external_access = false;');
    }

    private static usesS3CredentialChain(
        s3Config: DuckdbS3SessionConfig,
    ): boolean {
        return (
            s3Config.authMode !== 'gcp_oauth' &&
            !(s3Config.accessKey && s3Config.secretKey)
        );
    }

    private static async getBundledExtensionPath(
        extension: 'httpfs' | 'aws',
    ): Promise<string | undefined> {
        // Production images bundle signed extensions under the embedded DuckDB
        // version to avoid runtime downloads. Local development has no bundled
        // files and intentionally falls back to INSTALL/LOAD below.
        const extensionPath = path.resolve(
            __dirname,
            '..',
            'duckdbExtensions',
            duckdbVersion(),
            `${extension}.duckdb_extension`,
        );

        try {
            await fs.access(extensionPath, fsSync.constants.R_OK);
            return extensionPath;
        } catch {
            return undefined;
        }
    }

    private async loadExtension(
        db: DuckdbConnection,
        extension: 'httpfs' | 'aws',
    ): Promise<void> {
        const extensionPath =
            await DuckdbWarehouseClient.getBundledExtensionPath(extension);
        if (!extensionPath) {
            await db.run(`INSTALL ${extension};`);
            await db.run(`LOAD ${extension};`);
        } else {
            // A bundled file should be valid because Docker verifies the version at
            // build time. Surface load failures instead of hiding corruption or an
            // ABI mismatch behind a network install.
            await db.run(
                `LOAD '${DuckdbWarehouseClient.escapeDuckdbString(extensionPath)}';`,
            );
        }

        if (extension === 'httpfs') {
            // httpfs copies AWS_* variables into settings; sessions use secrets
            await db.run("SET GLOBAL s3_access_key_id = '';");
            await db.run("SET GLOBAL s3_secret_access_key = '';");
            await db.run("SET GLOBAL s3_session_token = '';");
        }
    }

    private async applyCaCertFile(db: DuckdbConnection): Promise<void> {
        if (this.s3Config?.caCertFile) {
            await db.run(
                `SET ca_cert_file = '${DuckdbWarehouseClient.escapeDuckdbString(
                    this.s3Config.caCertFile,
                )}';`,
            );
        }
    }

    private async loadAwsExtensionForCredentialChain(
        db: DuckdbConnection,
    ): Promise<void> {
        if (
            this.s3Config &&
            DuckdbWarehouseClient.usesS3CredentialChain(this.s3Config)
        ) {
            await this.loadExtension(db, 'aws');
        }
    }

    private static async bootstrapQuerySession(
        db: DuckdbConnection,
        client: DuckdbWarehouseClient,
        querySql?: string,
        parquetDirectory?: string,
    ): Promise<DuckdbBootstrapTiming> {
        const bootstrapStart = performance.now();
        const httpfsStart = performance.now();
        if (!client.ducklakeConfig) {
            // For DuckLake mode, httpfs and the ducklake/postgres/mysql/azure
            // extensions are autoloaded by ATTACH — no explicit INSTALL/LOAD.
            await client.loadExtension(db, 'httpfs');
            await client.applyCaCertFile(db);
            await client.loadAwsExtensionForCredentialChain(db);
        }
        const httpfsMs = performance.now() - httpfsStart;

        await db.run('SET enable_http_metadata_cache = true;');
        await db.run('SET enable_external_file_cache = true;');
        await db.run('SET parquet_metadata_cache = true;');

        if (client.ducklakeConfig) {
            // Parallel getFields() calls during compile all funnel through the
            // attached postgres catalog. The duckdb-postgres extension caps
            // the per-attach pool at 8 by default, which the compile easily
            // exhausts on projects with >8 models.
            await db.run('SET pg_connection_limit = 64;');
        }

        if (client.ducklakeConfig) {
            await db.run('SET autoinstall_known_extensions = true;');
            await db.run('SET autoload_known_extensions = true;');
        }

        await DuckdbWarehouseClient.applyResourceLimits(
            db,
            client.sharedResourceLimits,
        );

        if (client.s3Config) {
            await DuckdbWarehouseClient.configureS3Secret(db, client.s3Config);
        }

        if (client.parquetConfig) {
            await client.bootstrapParquetViews(db, querySql, parquetDirectory);
        }

        if (client.ducklakeConfig) {
            const stmts = DuckdbWarehouseClient.buildDucklakeAttachSql(
                client.ducklakeConfig,
            );
            // eslint-disable-next-line no-restricted-syntax
            for (const stmt of stmts) {
                // eslint-disable-next-line no-await-in-loop
                await db.run(stmt);
            }
        }

        await DuckdbWarehouseClient.hardenInstance(db);

        if (client.ducklakeConfig) {
            await DuckdbWarehouseClient.restrictToDucklake(
                db,
                client.ducklakeConfig,
            );
        }

        if (client.objectStorageOnly) {
            await DuckdbWarehouseClient.restrictToObjectStorage(db, client);
        }

        await DuckdbWarehouseClient.lockConfiguration(db, [
            ...client.getQueryConfigs(undefined),
            // A shared instance gets its resource limits on every query
            ...(client.instanceCacheKey ? ['memory_limit', 'threads'] : []),
        ]);

        const bootstrapMs = performance.now() - bootstrapStart;
        client.logger?.info(
            `DuckDB query bootstrap complete: cacheKey=${client.instanceCacheKey ?? 'none'} bootstrap=${formatMilliseconds(bootstrapMs)}ms httpfs=${formatMilliseconds(httpfsMs)}ms memory_limit=${client.sharedResourceLimits?.memoryLimit ?? 'default'} threads=${client.sharedResourceLimits?.threads ?? 'default'} s3=${client.s3Config ? 'configured' : 'none'} ducklake=${client.ducklakeConfig ? 'configured' : 'none'} shared=${client.instanceCacheKey ? 'true' : 'false'}`,
            {
                shared: !!client.instanceCacheKey,
                instanceCacheKey: client.instanceCacheKey,
                bootstrapMs,
                httpfsMs,
                memoryLimit:
                    client.sharedResourceLimits?.memoryLimit ?? 'default',
                threads: client.sharedResourceLimits?.threads ?? 'default',
                s3Configured: !!client.s3Config,
                ducklakeConfigured: !!client.ducklakeConfig,
            },
        );

        return {
            bootstrapMs,
            httpfsMs,
        };
    }

    /** Parse dependencies without granting unvalidated SQL any file access. */
    private static async getParquetQueryTables(
        sql?: string,
    ): Promise<readonly string[] | undefined> {
        if (!sql) return undefined;
        const parser = await DuckDBInstance.create(':memory:', {
            ...INSTANCE_OPTIONS,
            enable_external_access: 'false',
            autoload_known_extensions: 'false',
            autoinstall_known_extensions: 'false',
            threads: '1',
            memory_limit: '32MB',
        });
        try {
            const connection = await parser.connect();
            try {
                const names = connection.getTableNames(sql, false);
                // Unbound USING joins can return no references. Keep the full
                // source in that case; normal SQL validation still runs later.
                return names.length > 0
                    ? names.map((name) => name.toLowerCase())
                    : undefined;
            } finally {
                connection.closeSync();
            }
        } catch {
            return undefined;
        } finally {
            parser.closeSync();
        }
    }

    private async bootstrapParquetViews(
        db: DuckdbConnection,
        querySql?: string,
        parquetDirectory?: string,
    ): Promise<void> {
        const references =
            await DuckdbWarehouseClient.getParquetQueryTables(querySql);
        const referencedTables = references ? new Set(references) : undefined;
        const sourceStart = performance.now();
        const resolved = await this.parquetConfig!.resolveSource(references);
        const sourceResolutionMs = performance.now() - sourceStart;
        const source = {
            ...resolved,
            tables: resolved.tables.map((table) => ({
                ...table,
                urls: [...table.urls],
            })),
        };
        const escape = DuckdbWarehouseClient.escapeDuckdbString;
        const literal = (value: string) => `'${escape(value)}'`;
        const scope = new URL(source.scope);
        const localSignedSource =
            source.signedUrls &&
            scope.protocol === 'http:' &&
            ['localhost', '127.0.0.1', '[::1]'].includes(scope.hostname);
        if (
            (!['https:', 's3:'].includes(scope.protocol) &&
                !localSignedSource) ||
            scope.username ||
            scope.password ||
            scope.search ||
            scope.hash ||
            !source.scope.endsWith('/') ||
            scope.pathname === '/'
        ) {
            throw new ParameterError(
                'Parquet source requires a scoped remote prefix',
            );
        }
        if (
            source.signedUrls &&
            (source.httpAuth || source.s3Config || scope.protocol === 's3:')
        ) {
            throw new ParameterError(
                'Signed Parquet sources cannot carry bucket credentials',
            );
        }
        if (source.getSignedUrls && !source.signedUrls) {
            throw new ParameterError(
                'Deferred Parquet signing requires a signed source',
            );
        }
        const validateUrl = (url: string, allowBuffered: boolean) => {
            const parsed = new URL(url);
            const buffered =
                allowBuffered &&
                source.getSignedUrls &&
                source.fileBuffers?.has(url) &&
                !parsed.search;
            if (
                parsed.href !== url ||
                !url.startsWith(source.scope) ||
                !parsed.pathname.endsWith('.parquet') ||
                (!source.signedUrls && parsed.search) ||
                (source.signedUrls &&
                    ((!buffered &&
                        !parsed.searchParams.has('X-Amz-Signature') &&
                        !parsed.searchParams.has('X-Goog-Signature')) ||
                        !/^[a-zA-Z0-9_./=%-]+$/.test(parsed.pathname) ||
                        /%(?!3D)/i.test(parsed.pathname))) ||
                parsed.hash ||
                /[*?[\]{}]/.test(parsed.pathname) ||
                (!source.signedUrls && parsed.pathname.includes('%'))
            ) {
                throw new ParameterError(
                    'Parquet file is outside the trusted source prefix',
                );
            }
            return parsed;
        };
        const names = new Set<string>();
        const validateColumns = (columns: DuckdbParquetColumns) => {
            if (
                columns.length === 0 ||
                new Set(columns.map((column) => column.name)).size !==
                    columns.length ||
                columns.some(
                    (column) =>
                        !/^[a-z][a-z0-9_]*$/.test(column.name) ||
                        ![
                            'VARCHAR',
                            'BOOLEAN',
                            'TIMESTAMP',
                            'INTEGER',
                            'BIGINT',
                        ].includes(column.type),
                )
            )
                throw new ParameterError('Invalid empty Parquet table schema');
        };
        (source.emptyTables ?? []).forEach(({ name, columns }) => {
            if (!/^[a-z][a-z0-9_]*$/.test(name) || names.has(name)) {
                throw new ParameterError('Invalid empty Parquet table schema');
            }
            validateColumns(columns);
            names.add(name);
        });
        source.tables.forEach((table) => {
            const { name, urls, columns, fallbackRows, hivePartitioning } =
                table;
            if (columns) validateColumns(columns);
            if (
                hivePartitioning !== undefined &&
                typeof hivePartitioning !== 'boolean'
            ) {
                throw new ParameterError(
                    'Invalid Parquet Hive partitioning configuration',
                );
            }
            if (fallbackRows) {
                const { keyColumns, markerColumn, markerValue } = fallbackRows;
                const columnNames = new Set(
                    columns?.map((column) => column.name),
                );
                if (
                    !columns ||
                    keyColumns.length === 0 ||
                    new Set(keyColumns).size !== keyColumns.length ||
                    [...keyColumns, markerColumn].some(
                        (column) =>
                            !/^[a-z][a-z0-9_]*$/.test(column) ||
                            !columnNames.has(column),
                    ) ||
                    typeof markerValue !== 'string'
                ) {
                    throw new ParameterError(
                        'Invalid Parquet fallback row configuration',
                    );
                }
            }
            if (
                !/^[a-z][a-z0-9_]*$/.test(name) ||
                names.has(name) ||
                urls.length === 0
            ) {
                throw new ParameterError(
                    'Parquet tables require unique names and a non-empty file manifest',
                );
            }
            names.add(name);
            urls.forEach((url) => validateUrl(url, true));
        });
        if (source.httpAuth) {
            if (scope.protocol !== 'https:') {
                throw new ParameterError(
                    'HTTP credentials require an HTTPS source',
                );
            }
            await db.run(
                `CREATE SECRET analytics_http (TYPE http, BEARER_TOKEN ${literal(source.httpAuth.bearerToken)}, SCOPE ${literal(source.scope)});`,
            );
        }
        if (source.s3Config) {
            if (DuckdbWarehouseClient.usesS3CredentialChain(source.s3Config)) {
                await this.loadExtension(db, 'aws');
            }
            await DuckdbWarehouseClient.configureS3Secret(db, {
                ...source.s3Config,
                scope: [source.scope],
            });
        }
        const spillDirectory = parquetDirectory
            ? path.join(parquetDirectory, 'spill')
            : '';
        if (spillDirectory) await fs.mkdir(spillDirectory, { mode: 0o700 });
        // DuckDB allowlists this private child when external access is disabled.
        // User SQL still cannot call file functions or change this configuration.
        await db.run("SET max_temp_directory_size = '2GB';");
        await db.run(`SET temp_directory = ${literal(spillDirectory)};`);
        await db.run('SET allowed_directories = [];');
        // These caches live only in this query's private, memory-limited
        // instance, which is closed in withEphemeralQuerySession's finally.
        // Reuse metadata between view binding, validation and execution without
        // retaining files or signed URLs across requests or organizations.
        await db.run('SET enable_http_metadata_cache = true;');
        await db.run('SET enable_external_file_cache = true;');
        await db.run('SET parquet_metadata_cache = true;');
        // Only validated manifest URLs can supply bytes. Each query owns a
        // private directory; never allow the shared cache or another query's paths.
        const stagingStart = performance.now();
        let stagedFiles = 0;
        if (source.signedUrls && source.fileBuffers && parquetDirectory) {
            let stagedBytes = 0;
            for (const table of source.tables) {
                const buffers = table.urls.map((url) =>
                    source.fileBuffers!.get(url),
                );
                const size = buffers.reduce(
                    (total, buffer) => total + (buffer?.byteLength ?? 0),
                    0,
                );
                // DuckDB requires consistent Hive paths within each read_parquet.
                // Never mix remote and local files in one table, including on failure.
                if (
                    buffers.every((buffer) => buffer) &&
                    stagedBytes + size <= 64 * 1024 * 1024
                ) {
                    stagedBytes += size;
                    const localPaths: string[] = [];
                    try {
                        for (let i = 0; i < table.urls.length; i += 1) {
                            const localPath = path.join(
                                parquetDirectory,
                                decodeURIComponent(
                                    new URL(table.urls[i]).pathname,
                                ),
                            );
                            // eslint-disable-next-line no-await-in-loop
                            await fs.mkdir(path.dirname(localPath), {
                                recursive: true,
                            });
                            // eslint-disable-next-line no-await-in-loop
                            await fs.writeFile(localPath, buffers[i]!, {
                                mode: 0o600,
                                flag: 'wx',
                            });
                            localPaths.push(localPath);
                        }
                        table.urls = localPaths;
                        stagedFiles += localPaths.length;
                    } catch {
                        // Keep the entire table remote if temporary storage is unavailable.
                    }
                }
            }
        }
        const stagingMs = performance.now() - stagingStart;
        if (source.getSignedUrls) {
            for (const table of source.tables) {
                const unsignedUrls = table.urls.filter(
                    (url) =>
                        url.startsWith(source.scope) && !new URL(url).search,
                );
                if (unsignedUrls.length > 0) {
                    // eslint-disable-next-line no-await-in-loop
                    const signedUrls = await source.getSignedUrls(unsignedUrls);
                    if (signedUrls.length !== unsignedUrls.length) {
                        throw new ParameterError(
                            'Invalid signed Parquet manifest',
                        );
                    }
                    const replacements = new Map<string, string>();
                    unsignedUrls.forEach((url, index) => {
                        const signed = validateUrl(signedUrls[index], false);
                        const original = new URL(url);
                        if (
                            signed.origin !== original.origin ||
                            signed.pathname !== original.pathname
                        ) {
                            throw new ParameterError(
                                'Signed Parquet URL must match the requested object',
                            );
                        }
                        replacements.set(url, signed.href);
                    });
                    table.urls = table.urls.map(
                        (url) => replacements.get(url) ?? url,
                    );
                }
            }
        }
        const files = source.tables.flatMap(({ urls }) => urls);
        this.logger?.info('DuckDB Parquet source prepared', {
            sourceResolutionMs,
            stagingMs,
            fileCount: files.length,
            stagedFiles,
        });
        await db.run(`SET allowed_paths = [${files.map(literal).join(',')}];`);
        await db.run('SET enable_external_access = false;');
        // Only bind the dependencies resolved in the isolated parser above.
        // Providers that do not support selective signing may still return all files.
        const tables = source.tables.filter(
            ({ name }) => !referencedTables?.size || referencedTables.has(name),
        );
        for (const { name, columns } of source.emptyTables ?? []) {
            // eslint-disable-next-line no-await-in-loop
            await db.run(
                `CREATE VIEW "${name}" AS SELECT ${columns.map((column) => `NULL::${column.type} AS "${column.name}"`).join(', ')} WHERE false;`,
            );
        }
        // eslint-disable-next-line no-restricted-syntax
        for (const {
            name,
            urls,
            columns,
            fallbackRows,
            hivePartitioning,
        } of tables) {
            // Older retained files may all predate an additive column. A typed
            // zero-row branch supplies its schema without materializing rows.
            const missingColumns = columns
                ? ` UNION ALL BY NAME SELECT ${columns.map((column) => `NULL::${column.type} AS "${column.name}"`).join(', ')} WHERE false`
                : '';
            const sourceQuery = `SELECT * FROM read_parquet([${urls.map(literal).join(',')}], hive_partitioning = ${hivePartitioning ?? true}, union_by_name = true)${missingColumns}`;
            const capturedRow = fallbackRows
                ? `"${fallbackRows.markerColumn}" IS DISTINCT FROM ${literal(fallbackRows.markerValue)}`
                : undefined;
            // Keep every captured row, including its existing duplicate-delivery
            // semantics. Only historical fallback rows yield to captured identities,
            // regardless of completion date or nullable identity columns.
            // Filter fallback rows before matching identities: a window over all
            // captured events exceeds the query memory budget on larger histories.
            const viewQuery = fallbackRows
                ? `WITH parquet_source AS NOT MATERIALIZED (${sourceQuery})
                   SELECT * FROM parquet_source WHERE ${capturedRow}
                   UNION ALL
                   SELECT history.* FROM parquet_source AS history
                   WHERE NOT (history.${capturedRow})
                   AND NOT EXISTS (
                       SELECT 1 FROM parquet_source AS captured
                       WHERE captured.${capturedRow}
                       AND ${fallbackRows.keyColumns.map((column) => `captured."${column}" IS NOT DISTINCT FROM history."${column}"`).join(' AND ')}
                   )`
                : sourceQuery;
            // eslint-disable-next-line no-await-in-loop
            await db.run(`CREATE VIEW "${name}" AS ${viewQuery};`);
        }
    }

    private static async bootstrapSharedInstance(
        instance: DuckdbInstance,
        client: DuckdbWarehouseClient,
    ): Promise<DuckdbBootstrapTiming> {
        const db = await instance.connect();
        try {
            return await DuckdbWarehouseClient.bootstrapQuerySession(
                db,
                client,
            );
        } finally {
            db.closeSync?.();
            db.disconnectSync?.();
        }
    }

    private static async getOrCreateSharedInstance(
        client: DuckdbWarehouseClient,
    ): Promise<SharedInstanceAcquisition> {
        const instanceCacheKey = client.getRequiredInstanceCacheKey();

        const existingInstance =
            DuckdbWarehouseClient.sharedInstances.get(instanceCacheKey);
        if (existingInstance) {
            return {
                instance: existingInstance,
                cacheHit: true,
                semaphoreWaitMs: 0,
                instanceCreateMs: 0,
                bootstrapMs: 0,
            };
        }

        const semaphore =
            DuckdbWarehouseClient.getSharedInstanceSemaphore(instanceCacheKey);
        const semaphoreWaitStart = performance.now();
        await semaphore.acquire();
        const semaphoreWaitMs = performance.now() - semaphoreWaitStart;
        try {
            const cachedInstance =
                DuckdbWarehouseClient.sharedInstances.get(instanceCacheKey);
            if (cachedInstance) {
                return {
                    instance: cachedInstance,
                    cacheHit: true,
                    semaphoreWaitMs,
                    instanceCreateMs: 0,
                    bootstrapMs: 0,
                };
            }

            DuckdbWarehouseClient.sharedInstanceGcsTokens.delete(
                instanceCacheKey,
            );
            DuckdbWarehouseClient.sharedInstanceS3Scopes.delete(
                instanceCacheKey,
            );
            const createStart = performance.now();
            const instance = await DuckDBInstance.create(
                ':memory:',
                INSTANCE_OPTIONS,
            );
            const instanceCreateMs = performance.now() - createStart;

            let bootstrapMs = 0;
            try {
                const bootstrapTiming =
                    await DuckdbWarehouseClient.bootstrapSharedInstance(
                        instance,
                        client,
                    );
                bootstrapMs = bootstrapTiming.bootstrapMs;
            } catch (error) {
                instance.closeSync?.();
                throw error;
            }

            DuckdbWarehouseClient.sharedInstances.set(
                instanceCacheKey,
                instance,
            );
            DuckdbWarehouseClient.sharedInstanceResourceLimits.set(
                instanceCacheKey,
                client.sharedResourceLimits,
            );
            if (client.s3Config?.scope) {
                DuckdbWarehouseClient.sharedInstanceS3Scopes.set(
                    instanceCacheKey,
                    toSharedS3Scope([...client.s3Config.scope]),
                );
            }
            client.logger?.info(
                `DuckDB shared instance initialized: cacheKey=${instanceCacheKey} semaphore_wait=${formatMilliseconds(semaphoreWaitMs)}ms instance_create=${formatMilliseconds(instanceCreateMs)}ms bootstrap=${formatMilliseconds(bootstrapMs)}ms`,
                {
                    instanceCacheKey,
                    semaphoreWaitMs,
                    instanceCreateMs,
                    bootstrapMs,
                },
            );
            return {
                instance,
                cacheHit: false,
                semaphoreWaitMs,
                instanceCreateMs,
                bootstrapMs,
            };
        } finally {
            semaphore.release();
        }
    }

    private static async clearSharedInstance(
        instanceCacheKey: string,
        logger?: DuckdbLogger,
    ): Promise<void> {
        const semaphore =
            DuckdbWarehouseClient.getSharedInstanceSemaphore(instanceCacheKey);
        await semaphore.acquire();
        try {
            const sharedInstance =
                DuckdbWarehouseClient.sharedInstances.get(instanceCacheKey);
            if (sharedInstance) {
                try {
                    sharedInstance.closeSync?.();
                } catch {
                    // best-effort cleanup
                }
                DuckdbWarehouseClient.sharedInstances.delete(instanceCacheKey);
                DuckdbWarehouseClient.sharedInstanceResourceLimits.delete(
                    instanceCacheKey,
                );
                DuckdbWarehouseClient.sharedInstanceGcsTokens.delete(
                    instanceCacheKey,
                );
                DuckdbWarehouseClient.sharedInstanceS3Scopes.delete(
                    instanceCacheKey,
                );
                logger?.info(
                    `DuckDB shared instance cleared: ${instanceCacheKey}`,
                );
            }
        } finally {
            semaphore.release();
        }
    }

    /** Reset shared state without closing — for use in tests with mocked instances. */
    static resetSharedDuckdbStateForTesting(): void {
        DuckdbWarehouseClient.sharedInstances.clear();
        DuckdbWarehouseClient.sharedInstanceResourceLimits.clear();
        DuckdbWarehouseClient.sharedInstanceSemaphores.clear();
        DuckdbWarehouseClient.sharedInstanceGcsTokens.clear();
        DuckdbWarehouseClient.sharedInstanceS3Scopes.clear();
        DuckdbWarehouseClient.sharedInstanceS3SecretLocks.clear();
        DuckdbWarehouseClient.embeddedConcurrencyBudget.reset();
        DuckdbWarehouseClient.parquetConcurrencyBudget.reset();
        DuckdbWarehouseClient.embeddedOrganizationConcurrencyBudgets.forEach(
            (budget) => budget.reset(),
        );
        DuckdbWarehouseClient.embeddedOrganizationConcurrencyBudgets.clear();
        DuckdbWarehouseClient.organizationConcurrencyBudgets.forEach((budget) =>
            budget.reset(),
        );
        DuckdbWarehouseClient.organizationConcurrencyBudgets.clear();
        DuckdbWarehouseClient.processConcurrencyBudgets.forEach((budget) =>
            budget.reset(),
        );
        DuckdbWarehouseClient.processConcurrencyBudgets.clear();
    }

    async close(): Promise<void> {
        if (this.instanceCacheKey) {
            await DuckdbWarehouseClient.clearSharedInstance(
                this.instanceCacheKey,
                this.logger,
            );
        }
    }

    private static readonly DUCKLAKE_CATALOG_SECRET =
        '__lightdash_ducklake_catalog';

    private static readonly DUCKLAKE_DATA_SECRET = '__lightdash_ducklake_data';

    private static readonly DUCKLAKE_SECRET = '__lightdash_ducklake';

    private static escapeDuckdbString(v: string): string {
        return DuckdbWarehouseClient.sqlBuilder.escapeString(v);
    }

    private static quoteIdent(name: string): string {
        return `"${name.replace(/"/g, '""')}"`;
    }

    private static buildDucklakeCatalogSecretSql(
        ducklake: CreateDuckdbDucklakeCredentials,
    ): string | null {
        const e = DuckdbWarehouseClient.escapeDuckdbString;
        const { catalog } = ducklake;
        switch (catalog.type) {
            case DucklakeCatalogType.POSTGRES:
                return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_CATALOG_SECRET} (
                    TYPE postgres,
                    HOST '${e(catalog.host)}',
                    PORT ${catalog.port},
                    DATABASE '${e(catalog.database)}',
                    USER '${e(catalog.user)}',
                    PASSWORD '${e(catalog.password)}'
                );`;
            case DucklakeCatalogType.SQLITE:
            case DucklakeCatalogType.DUCKDB:
                return null;
            default:
                return null;
        }
    }

    private static buildDucklakeDataSecretSql(
        ducklake: CreateDuckdbDucklakeCredentials,
    ): string | null {
        const e = DuckdbWarehouseClient.escapeDuckdbString;
        const { dataPath } = ducklake;
        switch (dataPath.type) {
            case DucklakeDataPathType.S3: {
                const hasStaticCreds = !!(
                    dataPath.accessKeyId && dataPath.secretAccessKey
                );
                const providerClause = hasStaticCreds
                    ? ''
                    : `PROVIDER credential_chain, REFRESH auto, VALIDATION 'none',`;
                const keyIdClause = dataPath.accessKeyId
                    ? `KEY_ID '${e(dataPath.accessKeyId)}',`
                    : '';
                const secretClause = dataPath.secretAccessKey
                    ? `SECRET '${e(dataPath.secretAccessKey)}',`
                    : '';
                const endpointClause = dataPath.endpoint
                    ? `ENDPOINT '${e(dataPath.endpoint)}',`
                    : '';
                const regionClause = dataPath.region
                    ? `REGION '${e(dataPath.region)}',`
                    : '';
                const urlStyleClause =
                    dataPath.forcePathStyle === undefined
                        ? ''
                        : `URL_STYLE '${
                              dataPath.forcePathStyle ? 'path' : 'vhost'
                          }',`;
                const useSslClause =
                    dataPath.useSsl === undefined
                        ? ''
                        : `USE_SSL ${dataPath.useSsl},`;
                return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_DATA_SECRET} (
                    TYPE s3,
                    ${providerClause}
                    ${keyIdClause}
                    ${secretClause}
                    ${endpointClause}
                    ${regionClause}
                    ${urlStyleClause}
                    ${useSslClause}
                    SCOPE '${e(dataPath.url)}'
                );`;
            }
            case DucklakeDataPathType.GCS: {
                const hasStaticCreds = !!(
                    dataPath.hmacKeyId && dataPath.hmacSecret
                );
                const providerClause = hasStaticCreds
                    ? ''
                    : `PROVIDER credential_chain,`;
                const keyIdClause = dataPath.hmacKeyId
                    ? `KEY_ID '${e(dataPath.hmacKeyId)}',`
                    : '';
                const secretClause = dataPath.hmacSecret
                    ? `SECRET '${e(dataPath.hmacSecret)}',`
                    : '';
                return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_DATA_SECRET} (
                    TYPE gcs,
                    ${providerClause}
                    ${keyIdClause}
                    ${secretClause}
                    SCOPE '${e(dataPath.url)}'
                );`;
            }
            case DucklakeDataPathType.AZURE: {
                if (dataPath.connectionString) {
                    return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_DATA_SECRET} (
                        TYPE azure,
                        CONNECTION_STRING '${e(dataPath.connectionString)}',
                        SCOPE '${e(dataPath.url)}'
                    );`;
                }
                if (dataPath.accountName && dataPath.accountKey) {
                    return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_DATA_SECRET} (
                        TYPE azure,
                        ACCOUNT_NAME '${e(dataPath.accountName)}',
                        ACCOUNT_KEY '${e(dataPath.accountKey)}',
                        SCOPE '${e(dataPath.url)}'
                    );`;
                }
                if (dataPath.accountName) {
                    return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_DATA_SECRET} (
                        TYPE azure,
                        PROVIDER credential_chain,
                        ACCOUNT_NAME '${e(dataPath.accountName)}',
                        SCOPE '${e(dataPath.url)}'
                    );`;
                }
                return null;
            }
            case DucklakeDataPathType.LOCAL:
                return null;
            default:
                return null;
        }
    }

    private static catalogUsesSecret(
        ducklake: CreateDuckdbDucklakeCredentials,
    ): boolean {
        return ducklake.catalog.type === DucklakeCatalogType.POSTGRES;
    }

    private static buildDucklakeSecretSql(
        ducklake: CreateDuckdbDucklakeCredentials,
    ): string | null {
        if (!DuckdbWarehouseClient.catalogUsesSecret(ducklake)) return null;
        const e = DuckdbWarehouseClient.escapeDuckdbString;
        const dataPathUrl =
            ducklake.dataPath.type === DucklakeDataPathType.LOCAL
                ? ducklake.dataPath.path
                : ducklake.dataPath.url;
        return `CREATE OR REPLACE SECRET ${DuckdbWarehouseClient.DUCKLAKE_SECRET} (
            TYPE ducklake,
            METADATA_PATH '',
            DATA_PATH '${e(dataPathUrl)}',
            METADATA_PARAMETERS MAP {'TYPE': 'postgres', 'SECRET': '${
                DuckdbWarehouseClient.DUCKLAKE_CATALOG_SECRET
            }'}
        );`;
    }

    private static buildDucklakeAttachSql(
        ducklake: CreateDuckdbDucklakeCredentials,
    ): string[] {
        const e = DuckdbWarehouseClient.escapeDuckdbString;
        const alias = ducklake.catalogAlias ?? 'ducklake';
        const quotedAlias = DuckdbWarehouseClient.quoteIdent(alias);
        const stmts: string[] = [];

        const catalogSecret =
            DuckdbWarehouseClient.buildDucklakeCatalogSecretSql(ducklake);
        if (catalogSecret) stmts.push(catalogSecret);

        const dataSecret =
            DuckdbWarehouseClient.buildDucklakeDataSecretSql(ducklake);
        if (dataSecret) stmts.push(dataSecret);

        if (DuckdbWarehouseClient.catalogUsesSecret(ducklake)) {
            const ducklakeSecret =
                DuckdbWarehouseClient.buildDucklakeSecretSql(ducklake);
            if (ducklakeSecret) stmts.push(ducklakeSecret);
            stmts.push(
                `ATTACH 'ducklake:${DuckdbWarehouseClient.DUCKLAKE_SECRET}' AS ${quotedAlias} (READ_ONLY);`,
            );
        } else {
            const { catalog } = ducklake;
            const catalogTarget =
                catalog.type === DucklakeCatalogType.SQLITE
                    ? `ducklake:sqlite:${e(catalog.path)}`
                    : `ducklake:${e((catalog as { path: string }).path)}`;
            const dataPathUrl =
                ducklake.dataPath.type === DucklakeDataPathType.LOCAL
                    ? ducklake.dataPath.path
                    : ducklake.dataPath.url;
            stmts.push(
                `ATTACH '${catalogTarget}' AS ${quotedAlias} (DATA_PATH '${e(
                    dataPathUrl,
                )}', READ_ONLY);`,
            );
        }

        return stmts;
    }

    private static async configureS3Secret(
        db: DuckdbConnection,
        s3Config: DuckdbS3SessionConfig,
    ): Promise<void> {
        // A path only names a file; its query string cannot change this secret's settings
        await db.run('SET GLOBAL s3_url_compatibility_mode = true;');
        if (s3Config.authMode === 'gcp_oauth') {
            await DuckdbWarehouseClient.createGcsSecret(
                db,
                s3Config,
                await DuckdbWarehouseClient.getGcsAccessToken(s3Config),
            );
            return;
        }
        await db.run(DuckdbWarehouseClient.buildS3SecretSql(s3Config));
    }

    private static async getGcsAccessToken(
        s3Config: GcpOAuthS3SessionConfig,
    ): Promise<string> {
        if (!s3Config.scope?.length) {
            throw new Error('DuckDB GCP OAuth requires a storage scope');
        }
        try {
            const token = await s3Config.getAccessToken();
            if (!token) throw new Error('Empty access token');
            return token;
        } catch {
            throw new Error(
                'Unable to obtain a Google access token for DuckDB storage',
            );
        }
    }

    private static async createGcsSecret(
        db: DuckdbConnection,
        s3Config: GcpOAuthS3SessionConfig,
        token: string,
    ): Promise<void> {
        const escape = (v: string) =>
            DuckdbWarehouseClient.sqlBuilder.escapeString(v);
        try {
            await db.run(
                `CREATE OR REPLACE SECRET __lightdash_s3 (
                    TYPE gcs,
                    BEARER_TOKEN $1,
                    ENDPOINT '${escape(s3Config.endpoint)}',
                    SCOPE (${s3Config.scope.map((uri) => `'${escape(uri)}'`).join(', ')}),
                    URL_STYLE '${s3Config.forcePathStyle ? 'path' : 'vhost'}',
                    USE_SSL ${s3Config.useSsl}
                );`,
                [token],
            );
        } catch (error) {
            // Keep DuckDB's reason, but never the token: a failed statement
            // can echo its parameters.
            const reason = sanitizeDuckdbError(
                getErrorMessage(error).split(token).join('[redacted]'),
            );
            throw new Error(
                `Unable to configure GCP OAuth for DuckDB storage: ${reason}`,
            );
        }
    }

    /** URIs this session needs that the shared instance's secret does not yet cover. */
    private static getMissingSharedS3Scope(
        instanceCacheKey: string,
        s3Config: DuckdbS3SessionConfig,
    ): string[] {
        const installed =
            DuckdbWarehouseClient.sharedInstanceS3Scopes.get(instanceCacheKey);
        if (!installed || !s3Config.scope) return [];
        return s3Config.scope.filter((uri) => !installed.lookup.has(uri));
    }

    private static async getSharedS3SecretToken(
        s3Config: DuckdbS3SessionConfig,
    ): Promise<string | null> {
        return s3Config.authMode === 'gcp_oauth'
            ? DuckdbWarehouseClient.getGcsAccessToken(s3Config)
            : null;
    }

    /**
     * Keeps a shared instance's S3 secret current for this session: the
     * GCS bearer token the provider now holds, and a scope covering every
     * URI the session reads. Secrets belong to the instance, so the secret
     * is only replaced when something changed, once per instance under a
     * lock, and the scope only ever widens (union of what sessions needed).
     */
    private static async ensureSharedS3Secret(
        instanceCacheKey: string,
        db: DuckdbConnection,
        s3Config: DuckdbS3SessionConfig,
    ): Promise<void> {
        const tokens = DuckdbWarehouseClient.sharedInstanceGcsTokens;
        const scopes = DuckdbWarehouseClient.sharedInstanceS3Scopes;
        const tokenChanged = (token: string | null): boolean =>
            token !== null && tokens.get(instanceCacheKey) !== token;
        const getMissingScope = () =>
            DuckdbWarehouseClient.getMissingSharedS3Scope(
                instanceCacheKey,
                s3Config,
            );

        const token =
            await DuckdbWarehouseClient.getSharedS3SecretToken(s3Config);
        if (!tokenChanged(token) && getMissingScope().length === 0) return;

        const locks = DuckdbWarehouseClient.sharedInstanceS3SecretLocks;
        let lock = locks.get(instanceCacheKey);
        if (!lock) {
            lock = new AsyncSemaphore();
            locks.set(instanceCacheKey, lock);
        }
        await lock.acquire();
        try {
            // Re-read under the lock. Another session may have installed a
            // newer token or a wider scope while this one waited, and what
            // was fetched above must not overwrite it.
            const current =
                await DuckdbWarehouseClient.getSharedS3SecretToken(s3Config);
            const missingScope = getMissingScope();
            if (!tokenChanged(current) && missingScope.length === 0) return;

            const installedScope = scopes.get(instanceCacheKey);
            const scope = installedScope
                ? [...installedScope.uris, ...missingScope]
                : s3Config.scope;

            switch (s3Config.authMode) {
                case 'gcp_oauth': {
                    if (current === null) {
                        throw new Error(
                            'DuckDB GCP OAuth requires an access token',
                        );
                    }
                    await DuckdbWarehouseClient.createGcsSecret(
                        db,
                        { ...s3Config, scope: scope ?? s3Config.scope },
                        current,
                    );
                    tokens.set(instanceCacheKey, current);
                    break;
                }
                case 'default':
                case undefined:
                    await db.run(
                        DuckdbWarehouseClient.buildS3SecretSql({
                            ...s3Config,
                            scope,
                        }),
                    );
                    break;
                default:
                    return assertUnreachable(
                        s3Config,
                        'Unsupported DuckDB storage auth mode',
                    );
            }
            if (scope) {
                scopes.set(instanceCacheKey, toSharedS3Scope(scope));
            }
        } finally {
            lock.release();
        }
    }

    private static buildS3SecretSql(
        s3Config: Extract<DuckdbS3SessionConfig, { authMode?: 'default' }>,
    ): string {
        const escape = (v: string) =>
            DuckdbWarehouseClient.sqlBuilder.escapeString(v);
        const usesStaticCredentials =
            !DuckdbWarehouseClient.usesS3CredentialChain(s3Config);
        // Static keys may come from dedicated pre-aggregate env vars or fall back
        // to the base S3 config. Without them, let DuckDB resolve AWS credentials
        // through the SDK chain, including IRSA/web identity tokens.
        const providerClause = usesStaticCredentials
            ? ''
            : `PROVIDER credential_chain,
            REFRESH auto,
            -- Defer credential validation to S3 operations so local bootstrap
            -- does not require AWS credentials when using runtime-provided roles.
            VALIDATION 'none',`;
        const regionClause = s3Config.region
            ? `REGION '${escape(s3Config.region)}',`
            : '';
        const keyIdClause = s3Config.accessKey
            ? `KEY_ID '${escape(s3Config.accessKey)}',`
            : '';
        const secretClause = s3Config.secretKey
            ? `SECRET '${escape(s3Config.secretKey)}',`
            : '';
        const scopeClause = s3Config.scope
            ? `SCOPE (${s3Config.scope
                  .map((uri) => `'${escape(uri)}'`)
                  .join(', ')}),`
            : '';

        return `CREATE OR REPLACE SECRET __lightdash_s3 (
            TYPE s3,
            ${providerClause}
            ${keyIdClause}
            ${secretClause}
            ENDPOINT '${escape(s3Config.endpoint)}',
            ${regionClause}
            ${scopeClause}
            URL_STYLE '${s3Config.forcePathStyle ? 'path' : 'vhost'}',
            USE_SSL ${s3Config.useSsl}
        );`;
    }

    private static readonly CONNECT_RETRIES_BEFORE_RECREATE = 2;

    private async connectWithRetry(): Promise<SharedConnectionAcquisition> {
        const instanceCacheKey = this.getRequiredInstanceCacheKey();
        let semaphoreWaitMs = 0;
        let instanceCreateMs = 0;
        let bootstrapMs = 0;

        let sharedInstanceAcquisition =
            await DuckdbWarehouseClient.getOrCreateSharedInstance(this);

        semaphoreWaitMs += sharedInstanceAcquisition.semaphoreWaitMs;
        instanceCreateMs += sharedInstanceAcquisition.instanceCreateMs;
        bootstrapMs += sharedInstanceAcquisition.bootstrapMs;

        for (
            let attempt = 1;
            attempt <= DuckdbWarehouseClient.CONNECT_RETRIES_BEFORE_RECREATE;
            attempt += 1
        ) {
            try {
                const connectStart = performance.now();
                const connection =
                    // eslint-disable-next-line no-await-in-loop
                    await sharedInstanceAcquisition.instance.connect();

                const connectMs = performance.now() - connectStart;

                return {
                    connection,
                    cacheHit: sharedInstanceAcquisition.cacheHit,
                    semaphoreWaitMs,
                    instanceCreateMs,
                    bootstrapMs,
                    connectMs,
                    instance: sharedInstanceAcquisition.instance,
                };
            } catch (error) {
                const errorMessage = sanitizeDuckdbError(error);
                this.logger?.info(
                    `DuckDB shared connection attempt failed: cacheKey=${instanceCacheKey} attempt=${attempt} error=${errorMessage}`,
                    {
                        instanceCacheKey,
                        attempt,
                        error: errorMessage,
                    },
                );
            }
        }

        this.logger?.info(
            'DuckDB connect retries exhausted, recreating shared instance',
            {
                instanceCacheKey,
            },
        );
        await DuckdbWarehouseClient.clearSharedInstance(
            instanceCacheKey,
            this.logger,
        );
        sharedInstanceAcquisition =
            await DuckdbWarehouseClient.getOrCreateSharedInstance(this);

        semaphoreWaitMs += sharedInstanceAcquisition.semaphoreWaitMs;
        instanceCreateMs += sharedInstanceAcquisition.instanceCreateMs;
        bootstrapMs += sharedInstanceAcquisition.bootstrapMs;

        const connectStart = performance.now();
        const connection = await sharedInstanceAcquisition.instance.connect();
        const connectMs = performance.now() - connectStart;

        return {
            connection,
            cacheHit: false,
            semaphoreWaitMs,
            instanceCreateMs,
            bootstrapMs,
            connectMs,
            instance: sharedInstanceAcquisition.instance,
        };
    }

    /** Bootstrap for isolated instances — no shared locks needed. */
    private async bootstrapIsolatedSession(
        db: DuckdbConnection,
        tempDir: string,
    ): Promise<void> {
        if (!this.ducklakeConfig && !this.localFiles) {
            await this.loadExtension(db, 'httpfs');
            await this.applyCaCertFile(db);
            await this.loadAwsExtensionForCredentialChain(db);
        }

        await db.run(`SET temp_directory = '${tempDir}';`);

        if (this.ducklakeConfig) {
            await db.run('SET pg_connection_limit = 64;');
        }

        if (this.ducklakeConfig) {
            await db.run('SET autoinstall_known_extensions = true;');
            await db.run('SET autoload_known_extensions = true;');
        }

        await DuckdbWarehouseClient.applyResourceLimits(
            db,
            this.resourceLimits,
        );

        if (this.s3Config) {
            await DuckdbWarehouseClient.configureS3Secret(db, this.s3Config);
        }

        if (this.ducklakeConfig) {
            const stmts = DuckdbWarehouseClient.buildDucklakeAttachSql(
                this.ducklakeConfig,
            );
            // eslint-disable-next-line no-restricted-syntax
            for (const stmt of stmts) {
                // eslint-disable-next-line no-await-in-loop
                await db.run(stmt);
            }
        }

        await DuckdbWarehouseClient.hardenInstance(db);

        if (this.localFiles) {
            await DuckdbWarehouseClient.restrictToFiles(db, this.localFiles);
        } else if (this.objectStorageOnly) {
            await DuckdbWarehouseClient.restrictToFiles(
                db,
                this.s3Config?.scope ?? [],
            );
        }

        if (this.ducklakeConfig) {
            await DuckdbWarehouseClient.restrictToDucklake(
                db,
                this.ducklakeConfig,
            );
        }

        await DuckdbWarehouseClient.lockConfiguration(
            db,
            this.getQueryConfigs(tempDir),
        );

        this.logger?.info(
            `DuckDB isolated bootstrap: memory_limit=${this.resourceLimits?.memoryLimit ?? 'default'} threads=${this.resourceLimits?.threads ?? 'default'} s3=${this.s3Config ? 'configured' : 'none'} ducklake=${this.ducklakeConfig ? 'configured' : 'none'}`,
        );
    }

    private getQueryTimeoutError(): WarehouseQueryError {
        const timeoutMs =
            this.queryTimeoutMs ?? DUCKDB_DEFAULT_QUERY_TIMEOUT_MS;
        return new WarehouseQueryError(
            `DuckDB query exceeded the ${timeoutMs / 1000} second execution limit and was stopped. Try a simpler query.`,
            { timeoutMs },
        );
    }

    private async withExecutionBounds<T>(
        connection: DuckdbConnection,
        callback: () => Promise<T>,
        isQueuedQueryCancelled?: () => Promise<boolean>,
    ): Promise<T> {
        let cancelled = false;
        let deadlineExceeded = false;
        let cancellationCheckInFlight = false;
        const checkForCancellation = async () => {
            if (
                !isQueuedQueryCancelled ||
                cancelled ||
                cancellationCheckInFlight
            ) {
                return;
            }
            cancellationCheckInFlight = true;
            try {
                if (await isQueuedQueryCancelled()) {
                    cancelled = true;
                    connection.interrupt();
                }
            } catch (error) {
                this.logger?.warn?.('DuckDB cancellation check failed', {
                    error: getErrorMessage(error),
                });
            } finally {
                cancellationCheckInFlight = false;
            }
        };

        await checkForCancellation();
        if (cancelled) {
            throw new AnalyticsQueryCancelledError();
        }
        const cancellationTimer = isQueuedQueryCancelled
            ? setInterval(() => {
                  void checkForCancellation();
              }, DUCKDB_CANCELLATION_POLL_MS)
            : undefined;
        cancellationTimer?.unref();
        const deadlineTimer =
            this.queryTimeoutMs === undefined
                ? undefined
                : setTimeout(() => {
                      deadlineExceeded = true;
                      connection.interrupt();
                  }, this.queryTimeoutMs);
        deadlineTimer?.unref();

        try {
            const result = await callback();
            if (cancelled) {
                throw new AnalyticsQueryCancelledError();
            }
            if (deadlineExceeded) {
                throw this.getQueryTimeoutError();
            }
            return result;
        } catch (error) {
            if (cancelled) {
                throw new AnalyticsQueryCancelledError();
            }
            if (deadlineExceeded) {
                throw this.getQueryTimeoutError();
            }
            throw error;
        } finally {
            if (cancellationTimer) clearInterval(cancellationTimer);
            if (deadlineTimer) clearTimeout(deadlineTimer);
        }
    }

    /** Ephemeral DuckDB instance with resource limits (e.g. parquet conversion). */
    private async withIsolatedSession<T>(
        callback: (db: DuckdbConnection, tempDir: string) => Promise<T>,
        onPhaseTiming?: (
            phase: WarehouseQueryPhase,
            durationMs: number,
        ) => void,
        isQueuedQueryCancelled?: () => Promise<boolean>,
    ): Promise<T> {
        const sessionStart = performance.now();

        const instanceCreateStart = performance.now();
        const instance = await DuckDBInstance.create(
            ':memory:',
            INSTANCE_OPTIONS,
        );
        const instanceCreateMs = performance.now() - instanceCreateStart;

        const connectStart = performance.now();
        const connection = await instance.connect();
        const connectMs = performance.now() - connectStart;
        onPhaseTiming?.('connect', instanceCreateMs + connectMs);

        const tempDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'duckdb-temp-'),
        );

        try {
            const bootstrapStart = performance.now();
            await this.bootstrapIsolatedSession(connection, tempDir);
            const bootstrapMs = performance.now() - bootstrapStart;
            onPhaseTiming?.('session', bootstrapMs);

            const queryStart = performance.now();
            const result = await this.withExecutionBounds(
                connection,
                () => callback(connection, tempDir),
                isQueuedQueryCancelled,
            );
            const queryMs = performance.now() - queryStart;

            const totalMs = performance.now() - sessionStart;
            this.logger?.info(
                `DuckDB isolated session complete: instance_create=${formatMilliseconds(instanceCreateMs)}ms connect=${formatMilliseconds(connectMs)}ms bootstrap=${formatMilliseconds(bootstrapMs)}ms query=${formatMilliseconds(queryMs)}ms total=${formatMilliseconds(totalMs)}ms`,
                {
                    instanceCreateMs,
                    connectMs,
                    bootstrapMs,
                    queryMs,
                    totalMs,
                    tempDir,
                },
            );

            return result;
        } finally {
            connection.closeSync?.();
            connection.disconnectSync?.();
            instance.closeSync?.();
            await fs.rm(tempDir, { recursive: true, force: true }).catch(
                () => {}, // best-effort cleanup
            );
        }
    }

    private async withEphemeralQuerySession<T>(
        callback: (db: DuckdbConnection) => Promise<T>,
        querySql?: string,
        isQueuedQueryCancelled?: () => Promise<boolean>,
    ): Promise<T> {
        const sessionStart = performance.now();
        const budget = this.parquetConfig
            ? DuckdbWarehouseClient.parquetConcurrencyBudget
            : undefined;
        if (budget && !(await budget.acquire())) {
            throw new WarehouseQueryError(
                'Analytics query capacity was reset. Try again.',
            );
        }
        const budgetWaitMs = budget ? performance.now() - sessionStart : 0;
        let instance: DuckDBInstance | undefined;
        let connection: DuckdbConnection | undefined;
        let parquetDirectory: string | undefined;
        let queryFailed = false;
        let deadlineExceeded = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let timing:
            | {
                  cancellationCheckMs: number;
                  instanceCreateMs: number;
                  connectMs: number;
                  mkdtempMs: number;
                  bootstrapMs: number;
                  queryMs: number;
              }
            | undefined;
        try {
            let cancellationCheckMs = 0;
            if (budget && isQueuedQueryCancelled) {
                const cancellationCheckStart = performance.now();
                const cancelled = await isQueuedQueryCancelled();
                cancellationCheckMs =
                    performance.now() - cancellationCheckStart;
                if (cancelled) {
                    this.logger?.info(
                        'DuckDB Parquet skipped cancelled query',
                        {
                            budgetWaitMs,
                            cancellationCheckMs,
                        },
                    );
                    throw new AnalyticsQueryCancelledError();
                }
            }
            const instanceCreateStart = performance.now();
            instance = await DuckDBInstance.create(
                ':memory:',
                INSTANCE_OPTIONS,
            );
            const instanceCreateMs = performance.now() - instanceCreateStart;

            const connectStart = performance.now();
            connection = await instance.connect();
            const connectMs = performance.now() - connectStart;

            if (this.parquetConfig) {
                timeout = setTimeout(() => {
                    deadlineExceeded = true;
                    connection?.interrupt();
                }, DUCKDB_DEFAULT_QUERY_TIMEOUT_MS);
                timeout.unref();
            }

            const mkdtempStart = performance.now();
            if (this.parquetConfig) {
                parquetDirectory = await fs
                    .mkdtemp(
                        path.join(os.tmpdir(), 'lightdash-analytics-query-'),
                    )
                    .catch(() => undefined);
            }
            const mkdtempMs = this.parquetConfig
                ? performance.now() - mkdtempStart
                : 0;
            const bootstrapTiming =
                await DuckdbWarehouseClient.bootstrapQuerySession(
                    connection,
                    this,
                    querySql,
                    parquetDirectory,
                );

            if (deadlineExceeded)
                throw new Error('Analytics query deadline exceeded');

            const queryStart = performance.now();
            const result = await callback(connection);
            if (deadlineExceeded)
                throw new Error('Analytics query deadline exceeded');
            const queryMs = performance.now() - queryStart;

            timing = {
                cancellationCheckMs,
                instanceCreateMs,
                connectMs,
                mkdtempMs,
                bootstrapMs: bootstrapTiming.bootstrapMs,
                queryMs,
            };

            return result;
        } catch (error) {
            queryFailed = true;
            if (deadlineExceeded) {
                throw new ParquetQueryTimeoutError();
            }
            throw error;
        } finally {
            if (timeout) clearTimeout(timeout);
            const cleanupStart = performance.now();
            const cleanupErrors: unknown[] = [];
            try {
                for (const close of [
                    () => connection?.closeSync?.(),
                    () => connection?.disconnectSync?.(),
                    () => instance?.closeSync?.(),
                ]) {
                    try {
                        close();
                    } catch (error) {
                        cleanupErrors.push(error);
                    }
                }
                if (parquetDirectory) {
                    await fs
                        .rm(parquetDirectory, {
                            recursive: true,
                            force: true,
                            maxRetries: 3,
                            retryDelay: 100,
                        })
                        .catch((error: unknown) => cleanupErrors.push(error));
                }
                if (cleanupErrors.length > 0) {
                    this.logger?.warn?.('DuckDB query cleanup failed');
                    // eslint-disable-next-line no-unsafe-finally -- Preserve primary errors, fail successful queries only.
                    if (!queryFailed) throw cleanupErrors[0];
                }
            } finally {
                const cleanupMs = performance.now() - cleanupStart;
                budget?.release();
                if (timing && cleanupErrors.length === 0) {
                    const totalMs = performance.now() - sessionStart;
                    this.logger?.info(
                        `DuckDB ephemeral query session complete: budget_wait=${formatMilliseconds(budgetWaitMs)}ms instance_create=${formatMilliseconds(timing.instanceCreateMs)}ms connect=${formatMilliseconds(timing.connectMs)}ms bootstrap=${formatMilliseconds(timing.bootstrapMs)}ms query=${formatMilliseconds(timing.queryMs)}ms cleanup=${formatMilliseconds(cleanupMs)}ms total=${formatMilliseconds(totalMs)}ms`,
                        { budgetWaitMs, ...timing, cleanupMs, totalMs },
                    );
                }
            }
        }
    }

    private async withSharedSession<T>(
        callback: (db: DuckdbConnection) => Promise<T>,
        isQueuedQueryCancelled?: () => Promise<boolean>,
    ): Promise<T> {
        const sessionStart = performance.now();

        const sharedConnection = await this.connectWithRetry();

        try {
            if (this.s3Config) {
                await DuckdbWarehouseClient.ensureSharedS3Secret(
                    this.getRequiredInstanceCacheKey(),
                    sharedConnection.connection,
                    this.s3Config,
                );
            }
            await DuckdbWarehouseClient.applyResourceLimits(
                sharedConnection.connection,
                DuckdbWarehouseClient.sharedInstanceResourceLimits.get(
                    this.getRequiredInstanceCacheKey(),
                ),
            );
            const queryStart = performance.now();
            const result = await this.withExecutionBounds(
                sharedConnection.connection,
                () => callback(sharedConnection.connection),
                isQueuedQueryCancelled,
            );
            const queryMs = performance.now() - queryStart;

            const totalMs = performance.now() - sessionStart;
            this.logger?.info(
                `DuckDB shared session complete: cacheKey=${this.instanceCacheKey ?? 'none'} cache_hit=${sharedConnection.cacheHit ? 'true' : 'false'} semaphore_wait=${formatMilliseconds(sharedConnection.semaphoreWaitMs)}ms instance_create=${formatMilliseconds(sharedConnection.instanceCreateMs)}ms bootstrap=${formatMilliseconds(sharedConnection.bootstrapMs)}ms connect=${formatMilliseconds(sharedConnection.connectMs)}ms query=${formatMilliseconds(queryMs)}ms total=${formatMilliseconds(totalMs)}ms`,
                {
                    instanceCacheKey: this.instanceCacheKey,
                    cacheHit: sharedConnection.cacheHit,
                    semaphoreWaitMs: sharedConnection.semaphoreWaitMs,
                    instanceCreateMs: sharedConnection.instanceCreateMs,
                    bootstrapMs: sharedConnection.bootstrapMs,
                    connectMs: sharedConnection.connectMs,
                    queryMs,
                    totalMs,
                },
            );

            return result;
        } finally {
            sharedConnection.connection.closeSync?.();
            sharedConnection.connection.disconnectSync?.();
        }
    }

    private hasResourceLimits(): boolean {
        return (
            !!this.resourceLimits && Object.keys(this.resourceLimits).length > 0
        );
    }

    private isMotherduck(): boolean {
        return (
            !this.embeddedConfig &&
            !this.ducklakeConfig &&
            this.databasePath.startsWith('md:')
        );
    }

    private async withSession<T>(
        callback: (db: DuckdbConnection, tempDir?: string) => Promise<T>,
        organizationUuid?: string,
        retryable: () => boolean = () => true,
        onPhaseTiming?: (
            phase: WarehouseQueryPhase,
            durationMs: number,
        ) => void,
        querySql?: string,
        isQueuedQueryCancelled?: () => Promise<boolean>,
    ): Promise<T> {
        if (isQueuedQueryCancelled && (await isQueuedQueryCancelled())) {
            throw new AnalyticsQueryCancelledError();
        }
        let releaseOrganizationConcurrency: (() => void) | undefined;
        if (
            !this.embeddedConfig &&
            organizationUuid &&
            this.organizationConcurrencyLimit
        ) {
            const waitStartedAt = Date.now();
            releaseOrganizationConcurrency =
                await DuckdbWarehouseClient.acquireOrganizationConcurrency(
                    organizationUuid,
                    this.organizationConcurrencyLimit,
                    this.organizationConcurrencyAcquireTimeoutMs,
                    this.processConcurrencyLimit,
                );
            const waitMs = Date.now() - waitStartedAt;
            if (
                waitMs >= SLOT_WAIT_LOG_THRESHOLD_MS ||
                !releaseOrganizationConcurrency
            ) {
                this.logger?.info('DuckDB query slot wait', {
                    organizationUuid,
                    waitMs,
                    acquired: !!releaseOrganizationConcurrency,
                });
            }
            if (!releaseOrganizationConcurrency) {
                throw new WarehouseQueryError(
                    'DuckDB query capacity is full. Try again shortly.',
                );
            }
        }
        try {
            if (this.parquetConfig) {
                try {
                    return await this.withEphemeralQuerySession(
                        callback,
                        querySql,
                        isQueuedQueryCancelled,
                    );
                } catch (error) {
                    if (
                        error instanceof ParameterError ||
                        error instanceof AnalyticsQueryCancelledError ||
                        error instanceof ParquetQueryTimeoutError
                    )
                        throw error;
                    throw toAnalyticsQueryError(error);
                }
            }
            if (this.embeddedConfig) {
                return await this.withDirectSession(
                    callback,
                    organizationUuid,
                    onPhaseTiming,
                );
            }

            if (this.isMotherduck()) {
                if (
                    this.enableInstanceCache &&
                    this.credentials.requireUserCredentials !== true
                ) {
                    return await this.withMotherduckCachedSession(
                        callback,
                        retryable,
                        onPhaseTiming,
                    );
                }
                return await this.withDirectSession(
                    callback,
                    organizationUuid,
                    onPhaseTiming,
                );
            }

            if (this.localFiles || this.hasResourceLimits()) {
                return await this.withIsolatedSession(
                    callback,
                    onPhaseTiming,
                    isQueuedQueryCancelled,
                );
            }

            if (this.instanceCacheKey) {
                return await this.withSharedSession(
                    callback,
                    isQueuedQueryCancelled,
                );
            }

            return await this.withEphemeralQuerySession(
                callback,
                querySql,
                isQueuedQueryCancelled,
            );
        } finally {
            releaseOrganizationConcurrency?.();
        }
    }

    private async withMotherduckCachedSession<T>(
        callback: (db: DuckdbConnection) => Promise<T>,
        retryable: () => boolean,
        onPhaseTiming?: (
            phase: WarehouseQueryPhase,
            durationMs: number,
        ) => void,
    ): Promise<T> {
        let activeEntryId: string | undefined;

        const runAttempt = () =>
            MotherduckInstanceCache.withInstance(
                this.databasePath,
                { projectUuid: this.projectUuid },
                async (instance, entryId, acquisitionTiming) => {
                    activeEntryId = entryId;
                    const sessionStart = performance.now();
                    const connection = await instance.connect();
                    const { connectMs } = acquisitionTiming;
                    onPhaseTiming?.(
                        'connect',
                        acquisitionTiming.waitMs +
                            acquisitionTiming.instanceCreateMs +
                            connectMs,
                    );

                    try {
                        const queryStart = performance.now();
                        const result = await callback(connection);
                        const queryMs = performance.now() - queryStart;
                        const totalMs = performance.now() - sessionStart;
                        this.logger?.info(
                            `MotherDuck cached-instance session complete: entry_id=${entryId} connect=${formatMilliseconds(connectMs)}ms query=${formatMilliseconds(queryMs)}ms total=${formatMilliseconds(totalMs)}ms`,
                            {
                                entryId,
                                projectUuid: this.projectUuid,
                                connectMs,
                                queryMs,
                                totalMs,
                            },
                        );
                        return result;
                    } finally {
                        connection.closeSync?.();
                        connection.disconnectSync?.();
                    }
                },
            );

        try {
            return await runAttempt();
        } catch (error) {
            const errorClass = classifyMotherduckError(error);
            const failedEntryId = activeEntryId;
            if (errorClass === 'auth') {
                if (failedEntryId) {
                    await MotherduckInstanceCache.invalidate(
                        failedEntryId,
                        'auth',
                    );
                }
                throw error;
            }
            if (errorClass !== 'stale' || !failedEntryId) {
                throw error;
            }

            await MotherduckInstanceCache.invalidate(failedEntryId, 'stale');
            if (!retryable()) {
                throw error;
            }

            activeEntryId = undefined;
            try {
                const result = await runAttempt();
                MotherduckInstanceCache.recordRetry(failedEntryId, 'recovered');
                this.logger?.info(
                    'MotherDuck cached-instance session retry recovered',
                    {
                        entryId: failedEntryId,
                        projectUuid: this.projectUuid,
                    },
                );
                return result;
            } catch (retryError) {
                MotherduckInstanceCache.recordRetry(failedEntryId, 'failed');
                const retryErrorClass = classifyMotherduckError(retryError);
                if (
                    activeEntryId &&
                    (retryErrorClass === 'stale' || retryErrorClass === 'auth')
                ) {
                    await MotherduckInstanceCache.invalidate(
                        activeEntryId,
                        retryErrorClass,
                    );
                }
                this.logger?.info(
                    'MotherDuck cached-instance session retry failed',
                    {
                        entryId: failedEntryId,
                        projectUuid: this.projectUuid,
                    },
                );
                throw retryError;
            }
        }
    }

    /** Direct connection to the configured MotherDuck database. */
    private async withDirectSession<T>(
        callback: (db: DuckdbConnection) => Promise<T>,
        organizationUuid?: string,
        onPhaseTiming?: (
            phase: WarehouseQueryPhase,
            durationMs: number,
        ) => void,
    ): Promise<T> {
        const sessionStart = performance.now();

        const releaseEmbeddedConcurrency = this.embeddedConfig
            ? await DuckdbWarehouseClient.tryAcquireEmbeddedConcurrency(
                  organizationUuid,
              )
            : undefined;
        if (this.embeddedConfig && !releaseEmbeddedConcurrency) {
            throw new WarehouseQueryError(
                'Playground query capacity is full. Try again shortly.',
            );
        }

        const instanceCreateStart = performance.now();
        let instance: DuckdbInstance | undefined;
        let connection: DuckdbConnection | undefined;

        try {
            instance = this.embeddedConfig
                ? await DuckDBInstance.create(this.databasePath, {
                      ...INSTANCE_OPTIONS,
                      access_mode: 'READ_ONLY',
                      memory_limit:
                          this.resourceLimits?.memoryLimit ??
                          EMBEDDED_RESOURCE_LIMITS.memoryLimit,
                      threads: String(
                          this.resourceLimits?.threads ??
                              EMBEDDED_RESOURCE_LIMITS.threads,
                      ),
                  })
                : await DuckDBInstance.create(
                      this.databasePath,
                      INSTANCE_OPTIONS,
                  );
            const instanceCreateMs = performance.now() - instanceCreateStart;

            const connectStart = performance.now();
            connection = await instance.connect();
            const connectMs = performance.now() - connectStart;
            onPhaseTiming?.('connect', instanceCreateMs + connectMs);

            if (this.embeddedConfig) {
                await DuckdbWarehouseClient.hardenInstance(connection);
                await DuckdbWarehouseClient.lockConfiguration(
                    connection,
                    this.getQueryConfigs(undefined),
                );
            }
            const queryStart = performance.now();
            const result = this.embeddedConfig
                ? await this.withEmbeddedQueryDeadline(connection, callback)
                : await callback(connection);
            const queryMs = performance.now() - queryStart;

            const totalMs = performance.now() - sessionStart;
            const sanitizedPath = this.databasePath.replace(
                /motherduck_token=[^&]*/,
                'motherduck_token=***',
            );
            this.logger?.info(
                `DuckDB direct session complete: path=${sanitizedPath} instance_create=${formatMilliseconds(instanceCreateMs)}ms connect=${formatMilliseconds(connectMs)}ms query=${formatMilliseconds(queryMs)}ms total=${formatMilliseconds(totalMs)}ms`,
                {
                    instanceCreateMs,
                    connectMs,
                    queryMs,
                    totalMs,
                },
            );

            return result;
        } finally {
            connection?.closeSync?.();
            connection?.disconnectSync?.();
            instance?.closeSync?.();
            releaseEmbeddedConcurrency?.();
        }
    }

    private async withEmbeddedQueryDeadline<T>(
        connection: DuckdbConnection,
        callback: (db: DuckdbConnection) => Promise<T>,
    ): Promise<T> {
        let deadlineExceeded = false;
        const timeout = setTimeout(() => {
            deadlineExceeded = true;
            connection.interrupt();
        }, this.embeddedQueryTimeoutMs);
        timeout.unref();

        try {
            const result = await callback(connection);
            if (deadlineExceeded) {
                throw this.getEmbeddedQueryTimeoutError();
            }
            return result;
        } catch (error) {
            if (deadlineExceeded) {
                throw this.getEmbeddedQueryTimeoutError();
            }
            throw error;
        } finally {
            clearTimeout(timeout);
        }
    }

    private getEmbeddedQueryTimeoutError(): WarehouseQueryError {
        return new WarehouseQueryError(
            `Playground query exceeded the ${this.embeddedQueryTimeoutMs / 1000} second execution limit and was stopped. Try a simpler query.`,
            { timeoutMs: this.embeddedQueryTimeoutMs },
        );
    }

    private getBindValues(options?: {
        values?: AnyType[];
        queryParams?: Record<string, AnyType>;
    }): AnyType[] | Record<string, AnyType> | undefined {
        const hasValues = !!options?.values && options.values.length > 0;
        const hasQueryParams =
            !!options?.queryParams &&
            Object.keys(options.queryParams).length > 0;

        if (hasValues && hasQueryParams) {
            throw new NotImplementedError(
                'DuckDB streamQuery does not support using values and queryParams together',
            );
        }

        if (hasValues) {
            return options?.values;
        }

        if (hasQueryParams) {
            return options?.queryParams;
        }

        return undefined;
    }

    private async logQueryProfile(
        profilePath: string,
        logger: DuckdbLogger,
        tags?: Record<string, string>,
    ): Promise<void> {
        try {
            const raw = await fs.readFile(profilePath, 'utf-8');
            const profile = JSON.parse(raw);

            const operators: {
                name: string;
                timingMs: number;
                rows: number;
            }[] = [];
            const walk = (node: AnyType): void => {
                if (node.operator_name) {
                    operators.push({
                        name: String(node.operator_name).trim(),
                        timingMs: (node.operator_timing ?? 0) * 1000,
                        rows: node.operator_cardinality ?? 0,
                    });
                }
                // eslint-disable-next-line no-restricted-syntax
                for (const child of node.children ?? []) {
                    walk(child);
                }
            };
            walk(profile);

            const operatorStr = operators
                .map(
                    (op) =>
                        `${op.name}=${formatMilliseconds(op.timingMs)}ms(${op.rows}rows)`,
                )
                .join(' ');
            const latencyMs = (profile.latency ?? 0) * 1000;
            const cpuMs = (profile.cpu_time ?? 0) * 1000;
            const waitMs = latencyMs - cpuMs;
            const readParquetOperators = operators.filter(
                (op) => op.name === 'READ_PARQUET',
            );
            const readParquetMs =
                readParquetOperators.length > 0
                    ? readParquetOperators.reduce(
                          (sum, op) => sum + op.timingMs,
                          0,
                      )
                    : null;
            const readJsonOperators = operators.filter((op) =>
                op.name.startsWith('READ_JSON'),
            );
            const readJsonMs =
                readJsonOperators.length > 0
                    ? readJsonOperators.reduce(
                          (sum, op) => sum + op.timingMs,
                          0,
                      )
                    : null;
            const rowsScanned =
                readParquetOperators.length > 0
                    ? readParquetOperators.reduce((sum, op) => sum + op.rows, 0)
                    : null;
            const rowsReturned =
                typeof profile.rows_returned === 'number'
                    ? profile.rows_returned
                    : null;
            const bytesRead =
                typeof profile.total_bytes_read === 'number'
                    ? profile.total_bytes_read
                    : null;
            const scanAmplification =
                rowsScanned !== null && rowsReturned !== null
                    ? rowsScanned / Math.max(rowsReturned, 1)
                    : null;
            logger.info(
                `DuckDB query profile: latency=${formatMilliseconds(latencyMs)}ms cpu=${formatMilliseconds(cpuMs)}ms wait=${formatMilliseconds(waitMs)}ms rows=${rowsReturned ?? 'unknown'} bytes_read=${bytesRead ?? 'unknown'} operators=[${operatorStr}]`,
                {
                    ...tags,
                    latencyMs,
                    cpuMs,
                    waitMs,
                    readParquetMs,
                    readJsonMs,
                    bytesRead,
                    rowsScanned,
                    rowsReturned,
                    scanAmplification,
                },
            );

            this.onQueryProfile?.({
                latencyMs,
                cpuMs,
                waitMs,
                readParquetMs,
                readJsonMs,
                bytesRead,
                rowsReturned,
                rowsScanned,
                scanAmplification,
            });
        } catch {
            // profiling output not available, skip
        } finally {
            await fs.rm(profilePath, { force: true }).catch(() => {});
        }
    }

    private static getFieldsFromStreamResult(
        result: DuckdbStreamResult,
    ): WarehouseResults['fields'] {
        const columnNames = result.columnNames();
        const fields: WarehouseResults['fields'] = {};
        for (let i = 0; i < result.columnCount; i += 1) {
            const columnType = result.columnType(i);
            const numericKind = getNumericKindFromType(columnType);
            fields[columnNames[i]] = {
                type: mapFieldTypeFromTypeId(columnType.typeId),
                ...(numericKind ? { numericKind } : {}),
            };
        }
        return fields;
    }

    private static stripSqlComments(sql: string): string {
        let result = '';
        let index = 0;
        let quote: "'" | '"' | '$$' | null = null;

        while (index < sql.length) {
            const current = sql[index];
            const next = sql[index + 1];

            if (quote) {
                result += current;
                if (quote === '$$') {
                    if (current === '$' && next === '$') {
                        result += next;
                        index += 2;
                        quote = null;
                    } else {
                        index += 1;
                    }
                } else if (current === quote) {
                    if (next === quote) {
                        result += next;
                        index += 2;
                    } else {
                        quote = null;
                        index += 1;
                    }
                } else {
                    index += 1;
                }
            } else if (current === "'" || current === '"') {
                quote = current;
                result += current;
                index += 1;
            } else if (current === '$' && next === '$') {
                quote = '$$';
                result += '$$';
                index += 2;
            } else if (current === '-' && next === '-') {
                result += ' ';
                index += 2;
                while (index < sql.length && sql[index] !== '\n') {
                    index += 1;
                }
            } else if (current === '/' && next === '*') {
                result += ' ';
                index += 2;
                while (
                    index < sql.length &&
                    !(sql[index] === '*' && sql[index + 1] === '/')
                ) {
                    index += 1;
                }
                index = Math.min(index + 2, sql.length);
            } else {
                result += current;
                index += 1;
            }
        }

        return result;
    }

    static validateSqlFunctions(sql: string): void {
        const stripped = DuckdbWarehouseClient.stripSqlComments(sql);
        const match = stripped.match(BLOCKED_FUNCTION_PATTERN);
        if (match) {
            throw new Error(
                `SQL validation error: function '${match[1]}' is not allowed`,
            );
        }
    }

    private static userSqlParser: Promise<DuckdbInstance> | null = null;

    private static getUserSqlParser(): Promise<DuckdbInstance> {
        DuckdbWarehouseClient.userSqlParser ??= DuckDBInstance.create(
            ':memory:',
            {
                ...INSTANCE_OPTIONS,
                enable_external_access: 'false',
                autoload_known_extensions: 'false',
                autoinstall_known_extensions: 'false',
                allow_community_extensions: 'false',
                lock_configuration: 'true',
                threads: '1',
                memory_limit: '256MB',
            },
        ).catch((error) => {
            DuckdbWarehouseClient.userSqlParser = null;
            throw error;
        });
        return DuckdbWarehouseClient.userSqlParser;
    }

    // Validations share one parser's memory, so they run one at a time.
    private static lastUserSqlValidation: Promise<void> = Promise.resolve();

    // Public so callers can validate raw user SQL before injecting trusted reads.
    static validateUserSqlFileAccess(sql: string): Promise<void> {
        const validation = DuckdbWarehouseClient.lastUserSqlValidation.then(
            () => DuckdbWarehouseClient.parseUserSqlFileAccess(sql),
        );
        DuckdbWarehouseClient.lastUserSqlValidation = validation.catch(
            () => {},
        );
        return validation;
    }

    private static async parseUserSqlFileAccess(sql: string): Promise<void> {
        const parser = await DuckdbWarehouseClient.getUserSqlParser();
        const db = await parser.connect();
        // Execution substitutes values and identifiers; use an inert token to parse both.
        const sqlForValidation = sql
            .replace(getUserAttributeRegex(), 'lightdash_value')
            .replace(getIntrinsicUserAttributeRegex(), 'lightdash_value')
            .replace(parameterRegex, 'lightdash_value')
            .replace(lightdashVariablePattern, 'lightdash_value');
        try {
            // Referenced tables do not exist until trusted CTEs are injected.
            await DuckdbWarehouseClient.validateSelectSql(
                db,
                sqlForValidation,
                null,
                [
                    BLOCKED_FUNCTION_PATTERN,
                    BLOCKED_USER_SQL_FILE_FUNCTION_PATTERN,
                ],
                USER_TABLE_FUNCTION_PATTERN,
                null,
            );
        } finally {
            db.closeSync?.();
        }
    }

    private static async validateSelectSql(
        db: DuckdbConnection,
        sql: string,
        ducklake: CreateDuckdbDucklakeCredentials | null,
        blockedFunctions: RegExp[],
        allowedTableFunctions: RegExp,
        boundPlanTableFunctions: RegExp | null = allowedTableFunctions,
        baseTablePlanScans: ReadonlySet<string> = BASE_TABLE_PLAN_SCANS,
    ): Promise<void> {
        const extracted = await db.extractStatements(sql);

        if (extracted.count === 0) {
            throw new Error('SQL validation error: empty SQL statement');
        }

        if (extracted.count > 1) {
            throw new Error(
                'SQL validation error: multiple SQL statements are not allowed',
            );
        }

        // Before prepare, which already runs some of these functions
        await DuckdbWarehouseClient.validateParsedSql(
            db,
            sql,
            ducklake,
            blockedFunctions,
            allowedTableFunctions,
        );

        if (!boundPlanTableFunctions) {
            return;
        }

        const isPlanChecked =
            (await DuckdbWarehouseClient.validateSerializedPlan(
                db,
                sql,
                blockedFunctions,
                boundPlanTableFunctions,
                baseTablePlanScans,
            )) ||
            (await DuckdbWarehouseClient.validateExplainedPlan(
                db,
                sql,
                boundPlanTableFunctions,
                baseTablePlanScans,
            ));

        const stmt = await extracted.prepare(0);
        try {
            if (!ALLOWED_STATEMENT_TYPES_USER_SQL.has(stmt.statementType)) {
                throw new Error(
                    `SQL validation error: only SELECT statements are allowed (got statement type ${stmt.statementType})`,
                );
            }
            if (!isPlanChecked) {
                throw new Error(
                    'SQL validation error: the query cannot be checked',
                );
            }
        } finally {
            stmt.destroySync();
        }
    }

    private async validateUserSql(
        db: DuckdbConnection,
        sql: string,
    ): Promise<void> {
        const stripped = DuckdbWarehouseClient.stripSqlComments(sql);
        if (this.parquetConfig && /\bU&"/i.test(stripped)) {
            throw new ParameterError(
                'Escaped identifiers are not supported in analytics queries',
            );
        }
        if (
            this.parquetConfig &&
            stripped
                .match(/\$\$[\s\S]*?\$\$|'(?:[^']|'')*'|"(?:[^"]|"")*"/g)
                ?.some((token) => token.startsWith('"') && /[\\/]/.test(token))
        ) {
            throw new ParameterError(
                'File table paths are not allowed in analytics queries',
            );
        }
        if (
            this.parquetConfig &&
            /\b(duckdb_\w+|pragma_\w+|sqlite_\w+|pg_\w+|information_schema)\b/i.test(
                stripped,
            )
        ) {
            throw new ParameterError(
                'Internal analytics catalog access is not allowed',
            );
        }
        const allowedTableFunctions = this.ducklakeConfig
            ? DUCKLAKE_SESSION_TABLE_FUNCTION_PATTERN
            : USER_TABLE_FUNCTION_PATTERN;
        await DuckdbWarehouseClient.validateSelectSql(
            db,
            sql,
            this.ducklakeConfig ?? null,
            [BLOCKED_FUNCTION_PATTERN, BLOCKED_USER_SQL_FILE_FUNCTION_PATTERN],
            allowedTableFunctions,
            this.parquetConfig
                ? STORAGE_SESSION_TABLE_FUNCTION_PATTERN
                : allowedTableFunctions,
            this.isMotherduck()
                ? MOTHERDUCK_BASE_TABLE_PLAN_SCANS
                : BASE_TABLE_PLAN_SCANS,
        );
    }

    /** Checks DuckDB's own parse tree, so the SQL's spelling does not matter. */
    private static async validateParsedSql(
        db: DuckdbConnection,
        sql: string,
        ducklake: CreateDuckdbDucklakeCredentials | null,
        blockedFunctions: RegExp[],
        allowedTableFunctions: RegExp,
    ): Promise<void> {
        const result = await db.run(
            'SELECT json_serialize_sql($1::VARCHAR)::VARCHAR AS ast',
            [sql],
        );
        const [row] = await result.getRowObjects();
        if (!row?.ast.startsWith('{"error":false,"statements":[{')) {
            throw new Error(
                'SQL validation error: only SELECT statements are allowed',
            );
        }
        const lake = (ducklake?.catalogAlias ?? 'ducklake').toLowerCase();
        const isInLake = (name: string[]) =>
            ducklake !== null && name.find(Boolean)?.toLowerCase() === lake;
        const isFile = (name: string[]) =>
            !isInLake(name) &&
            // A name with a path separator is a path, whatever its extension
            (name.some((part) => part.includes('/')) ||
                FILE_TABLE_NAME_PATTERN.test(name.join('.')));
        const isSettingsView = (name: string[]) =>
            !isInLake(name) && /^pg_settings$/i.test(name.at(-1) ?? '');
        const isAllowedTableFunction = (call: AnyType) => {
            if (isInLake([call.catalog, call.schema])) {
                return !DUCKLAKE_WRITE_FUNCTION_PATTERN.test(
                    call.function_name,
                );
            }
            if (/^histogram(?:_values)?$/i.test(call.function_name)) {
                // These take a table name, and split it again at its dots
                const source =
                    call.children.find(({ alias }: AnyType) =>
                        /^source$/i.test(alias),
                    ) ??
                    call.children.find(({ alias }: AnyType) => alias === '');
                const text: unknown =
                    source?.column_names?.join('.') ?? source?.value?.value;
                if (typeof text !== 'string') return false;
                const name = text.split('.').filter(Boolean);
                return (
                    isInLake(name) ||
                    (!text.includes('"') &&
                        !isFile(name) &&
                        !isSettingsView(name))
                );
            }
            return allowedTableFunctions.test(call.function_name);
        };
        // The patterns match a call in SQL text, so the name is written as a call
        const isBlockedFunction = (name: unknown) =>
            typeof name === 'string' &&
            (DENIED_FUNCTION_NAMES.has(name.toLowerCase()) ||
                blockedFunctions.some((pattern) => pattern.test(`${name}(`)));
        // DuckDB writes an infinite number as bare Infinity
        let nodes: AnyType[];
        try {
            nodes = [
                JSON.parse(row.ast.replace(/("value":)-?Infinity/g, '$1null')),
            ];
        } catch {
            throw new Error(
                'SQL validation error: the query cannot be checked',
            );
        }
        // eslint-disable-next-line no-restricted-syntax
        for (const node of nodes) {
            if (
                (node.type === 'TABLE_FUNCTION' &&
                    !isAllowedTableFunction(node.function)) ||
                isBlockedFunction(node.function_name)
            ) {
                const { function_name: name } = node.function ?? node;
                throw new Error(
                    `SQL validation error: function '${name}' is not allowed`,
                );
            }
            if (node.type === 'BASE_TABLE') {
                const name = [
                    node.catalog_name,
                    node.schema_name,
                    node.table_name,
                ].filter(Boolean);
                if (isSettingsView(name)) {
                    throw new Error(
                        'SQL validation error: pg_settings is not allowed',
                    );
                }
                if (isFile(name)) {
                    throw new Error(
                        'SQL validation error: file table paths are not allowed',
                    );
                }
            }
            Object.values(node).forEach((child) => {
                if (child && typeof child === 'object') nodes.push(child);
            });
        }
    }

    /** Checks the bound plan too: its table and scalar calls include expanded views and macros. */
    private static async validateSerializedPlan(
        db: DuckdbConnection,
        sql: string,
        blockedFunctions: RegExp[],
        allowedTableFunctions: RegExp,
        baseTablePlanScans: ReadonlySet<string>,
    ): Promise<boolean> {
        let nodes: AnyType[];
        try {
            const result = await db.run(
                'SELECT json_serialize_plan($1::VARCHAR)::VARCHAR AS plan',
                [sql],
            );
            const [row] = await result.getRowObjects();
            if (typeof row?.plan !== 'string') return false;
            const plan = JSON.parse(
                row.plan.replace(/("value":)-?Infinity/g, '$1null'),
            );
            if (plan.error !== false || !Array.isArray(plan.plans)) {
                return false;
            }
            nodes = [plan];
        } catch {
            return false;
        }
        const isBlockedFunction = (name: unknown) =>
            typeof name === 'string' &&
            (DENIED_FUNCTION_NAMES.has(name.toLowerCase()) ||
                blockedFunctions.some((pattern) => pattern.test(`${name}(`)));
        // eslint-disable-next-line no-restricted-syntax
        for (const node of nodes) {
            const { name } = node;
            if (
                (node.type === 'BOUND_FUNCTION' && isBlockedFunction(name)) ||
                (node.type === 'LOGICAL_GET' &&
                    typeof name === 'string' &&
                    !baseTablePlanScans.has(name.toLowerCase()) &&
                    !allowedTableFunctions.test(name))
            ) {
                throw new Error(
                    `SQL validation error: function '${name}' is not allowed`,
                );
            }
            Object.values(node).forEach((child) => {
                if (child && typeof child === 'object') nodes.push(child);
            });
        }
        return true;
    }

    /** Explains JSON scans that json_serialize_plan cannot represent, without running them. */
    private static async validateExplainedPlan(
        db: DuckdbConnection,
        sql: string,
        allowedTableFunctions: RegExp,
        baseTablePlanScans: ReadonlySet<string>,
    ): Promise<boolean> {
        const result = await db.run(`EXPLAIN ${sql}`);
        const rows = await result.getRowObjects();
        const plan = rows
            .map((row) => String(row.explain_value ?? ''))
            .join('\n');
        if (!plan) return false;
        DuckdbWarehouseClient.validateSqlFunctions(plan);
        for (const match of plan.matchAll(/\bFunction:\s*([A-Za-z0-9_]+)/g)) {
            const name = match[1];
            if (
                !baseTablePlanScans.has(name.toLowerCase()) &&
                !allowedTableFunctions.test(name)
            ) {
                throw new Error(
                    `SQL validation error: function '${name.toLowerCase()}' is not allowed`,
                );
            }
        }
        return true;
    }

    private async validatePreAggregateSql(
        db: DuckdbConnection,
        sql: string,
    ): Promise<void> {
        DuckdbWarehouseClient.validateSqlFunctions(sql);
        await DuckdbWarehouseClient.validateSelectSql(
            db,
            sql,
            this.ducklakeConfig ?? null,
            [BLOCKED_FUNCTION_PATTERN],
            STORAGE_SESSION_TABLE_FUNCTION_PATTERN,
        );
    }

    private async validateInternalSql(
        db: DuckdbConnection,
        sql: string,
    ): Promise<void> {
        const extracted = await db.extractStatements(sql);

        if (extracted.count === 0) {
            throw new Error('SQL validation error: empty SQL statement');
        }

        for (let i = 0; i < extracted.count; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            const stmt = await extracted.prepare(i);
            try {
                if (
                    BLOCKED_STATEMENT_TYPES_INTERNAL_SQL.has(stmt.statementType)
                ) {
                    throw new Error(
                        `SQL validation error: statement type ${stmt.statementType} is not allowed in internal SQL`,
                    );
                }
            } finally {
                stmt.destroySync();
            }
        }

        DuckdbWarehouseClient.validateSqlFunctions(sql);
    }

    async streamQuery(
        sql: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options?: {
            values?: AnyType[];
            queryParams?: Record<string, AnyType>;
            tags?: Record<string, string>;
            timezone?: string;
            isQueuedQueryCancelled?: () => Promise<boolean>;
            onPhaseTiming?: (
                phase: WarehouseQueryPhase,
                durationMs: number,
            ) => void;
        },
    ): Promise<void> {
        const reportPhase = options?.onPhaseTiming;
        let hasEmittedRows = false;
        await this.withSession(
            async (db, tempDir) => {
                const sessionStart = performance.now();
                if (options?.timezone) {
                    if (!this.isMotherduck()) {
                        await db.run(
                            `SET TimeZone = '${this.escapeString(
                                options.timezone,
                            )}';`,
                        );
                    } else if (!this.hasWarnedAboutMotherduckTimezone) {
                        this.hasWarnedAboutMotherduckTimezone = true;
                        const message = `Requested timezone "${options.timezone}" cannot be applied because MotherDuck locks configuration under saas_mode; timestamps return in the server default zone instead of the configured zone.`;
                        if (this.logger?.warn) {
                            this.logger.warn(message);
                        } else {
                            this.logger?.info(message);
                        }
                    }
                }

                const profileDirectory = this.getProfileDirectory(tempDir);
                const profilePath = profileDirectory
                    ? path.join(
                          profileDirectory,
                          `duckdb-profile-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
                      )
                    : undefined;

                if (profilePath) {
                    await db.run("PRAGMA enable_profiling='json';");
                    await db.run(`PRAGMA profiling_output='${profilePath}';`);
                }

                if (this.embeddedConfig) {
                    await db.run(
                        "SET disabled_filesystems = 'LocalFileSystem';",
                    );
                }
                if (this.allowsPreAggregateFileReads) {
                    await this.validatePreAggregateSql(db, sql);
                } else {
                    await this.validateUserSql(db, sql);
                }
                reportPhase?.('session', performance.now() - sessionStart);

                const queryStart = performance.now();
                const result = await db.stream(
                    this.getSQLWithMetadata(sql, options?.tags),
                    this.getBindValues(options),
                );
                const fields =
                    DuckdbWarehouseClient.getFieldsFromStreamResult(result);

                let fetchStart: number | undefined;
                // eslint-disable-next-line no-restricted-syntax
                for await (const rows of result.yieldRowObjectJson()) {
                    if (fetchStart === undefined) {
                        reportPhase?.('query', performance.now() - queryStart);
                        fetchStart = performance.now();
                    }
                    hasEmittedRows = true;
                    await streamCallback({ fields, rows });
                }
                if (fetchStart === undefined) {
                    reportPhase?.('query', performance.now() - queryStart);
                    reportPhase?.('fetch', 0);
                } else {
                    reportPhase?.('fetch', performance.now() - fetchStart);
                }

                if (profilePath) {
                    await this.logQueryProfile(
                        profilePath,
                        this.logger!,
                        options?.tags,
                    );
                }
            },
            options?.tags?.organization_uuid,
            () => !hasEmittedRows,
            reportPhase,
            sql,
            options?.isQueuedQueryCancelled,
        );
    }

    async executeAsyncQuery(
        ...args: Parameters<
            WarehouseBaseClient<CreateDuckdbMotherduckCredentials>['executeAsyncQuery']
        >
    ) {
        const [queryArgs, resultsStreamCallback] = args;
        const startTime = performance.now();
        let callbackTimeMs = 0;

        const result = await super.executeAsyncQuery(
            queryArgs,
            resultsStreamCallback
                ? async (rows, fields) => {
                      const callbackStartTime = performance.now();
                      try {
                          await resultsStreamCallback(rows, fields);
                      } finally {
                          callbackTimeMs +=
                              performance.now() - callbackStartTime;
                      }
                  }
                : undefined,
        );

        return {
            ...result,
            durationMs: Math.max(
                0,
                performance.now() - startTime - callbackTimeMs,
            ),
        };
    }

    async runSql(sql: string): Promise<void> {
        await this.withSession(async (db) => {
            await this.validateInternalSql(db, sql);
            await db.run(sql);
        });
    }

    async runSqlWithMetrics(sql: string): Promise<{
        bootstrapMs: number;
        queryMs: number;
        totalMs: number;
    }> {
        const totalStart = performance.now();
        let bootstrapMs = 0;
        let queryMs = 0;

        await this.withSession(async (db) => {
            await this.validateInternalSql(db, sql);
            bootstrapMs = performance.now() - totalStart;
            const queryStart = performance.now();
            await db.run(sql);
            queryMs = performance.now() - queryStart;
        });

        return {
            bootstrapMs,
            queryMs,
            totalMs: performance.now() - totalStart,
        };
    }

    async runQuery(
        ...args: Parameters<
            WarehouseBaseClient<CreateDuckdbMotherduckCredentials>['runQuery']
        >
    ) {
        return super.runQuery(...args);
    }

    async test(): Promise<void> {
        await super.test();
    }

    async getCatalog(
        config: { database: string; schema: string; table: string }[],
    ): Promise<WarehouseCatalog> {
        return this.withSession(async (db) => {
            const catalog: WarehouseCatalog = createNullPrototypeRecord();

            /* eslint-disable no-await-in-loop */
            // eslint-disable-next-line no-restricted-syntax
            for (const ref of config) {
                const result = await db.run(
                    `SELECT column_name, data_type
                     FROM information_schema.columns
                     WHERE table_catalog = '${this.escapeString(ref.database)}'
                       AND table_schema = '${this.escapeString(ref.schema)}'
                       AND table_name = '${this.escapeString(ref.table)}'`,
                );
                const rows = await result.getRowObjects();

                if (rows.length > 0) {
                    const tableSchema = replaceCatalogTable(
                        catalog,
                        ref.database,
                        ref.schema,
                        ref.table,
                    );
                    rows.forEach((row) => {
                        const colName = row.column_name as string;
                        const colType = row.data_type as string;
                        tableSchema[colName] = mapFieldTypeFromString(colType);
                        setCatalogTimestampDomain(
                            catalog,
                            ref.database,
                            ref.schema,
                            ref.table,
                            colName,
                            getDuckdbTimestampDomainFromString(colType),
                        );
                    });
                }
            }
            /* eslint-enable no-await-in-loop */

            return catalog;
        });
    }

    async getSchemaColumns(
        schemas: { database: string; schema: string }[],
    ): Promise<WarehouseCatalog> {
        if (schemas.length === 0) return {};
        return this.withSession(async (db) => {
            const result = await db.run(
                `SELECT table_catalog, table_schema, table_name, column_name, data_type
                 FROM information_schema.columns
                 WHERE ${schemas
                     .map(
                         ({ database, schema }) =>
                             `(table_catalog = '${this.escapeString(database)}' AND table_schema = '${this.escapeString(schema)}')`,
                     )
                     .join(' OR ')}`,
            );
            return this.parseWarehouseCatalog(
                await result.getRowObjects(),
                mapFieldTypeFromString,
                getDuckdbTimestampDomainFromString,
            );
        });
    }

    async getAllTables(
        schema?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseTables> {
        return this.withSession(async (db) => {
            let sql = `SELECT table_catalog AS database, table_schema AS schema, table_name AS table, table_type
                        FROM information_schema.tables
                        WHERE table_type IN ('BASE TABLE', 'VIEW')`;

            if (schema) {
                sql += ` AND table_schema = '${this.escapeString(schema)}'`;
            }

            const result = await db.run(
                tags ? this.getSQLWithMetadata(sql, tags) : sql,
            );
            const rows = await result.getRowObjects();

            return rows.map((row) => ({
                database: row.database as string,
                schema: row.schema as string,
                table: row.table as string,
                tableType: getWarehouseTableType(row.table_type),
            }));
        });
    }

    async getFields(
        tableName: string,
        schema?: string,
        database?: string,
        _tags?: Record<string, string>,
    ): Promise<WarehouseCatalog> {
        const refs = [
            {
                database: database ?? this.credentials.database,
                schema: schema ?? this.credentials.schema,
                table: tableName,
            },
        ];
        return this.getCatalog(refs);
    }
}
