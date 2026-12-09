import {
    AI_AGENT_APPLICATION_NAME,
    AI_AGENT_SESSION_SETTING,
    AnyType,
    CreatePostgresCredentials,
    CreatePostgresLikeCredentials,
    DimensionType,
    getErrorMessage,
    getWarehouseTableType,
    Metric,
    MetricType,
    setCatalogTimestampDomain,
    SslConfiguration,
    SupportedDbtAdapter,
    WAREHOUSE_LISTED_DATABASES_LIMIT,
    WarehouseCatalog,
    WarehouseDatabaseListing,
    WarehouseListedDatabase,
    WarehouseQueryError,
    WarehouseQueryTimeoutError,
    WarehouseResults,
    WarehouseTables,
    WarehouseTypes,
    type ResultNumericKind,
    type TimestampDomain,
    type WarehousePhaseTimings,
    type WarehouseQueryPhase,
    type WarehouseQueryTimeoutDetails,
} from '@lightdash/common';
import { readFileSync } from 'fs';
import { isIP } from 'net';
import path from 'path';
import * as pg from 'pg';
import { PoolConfig, QueryResult, types } from 'pg';
import type { Duplex } from 'stream';
import * as tls from 'tls';
import { rootCertificates } from 'tls';
import { normalizeUnicode } from '../utils/sql';
import { createRowBatchWriter } from '../utils/streamRows';
import './pgProtocolGuard';
import QueryStream from './PgQueryStream';
import WarehouseBaseClient from './WarehouseBaseClient';
import WarehouseBaseSqlBuilder from './WarehouseBaseSqlBuilder';

export const canConnectToPostgresDatabaseName = (database: string): boolean =>
    decodeURI(encodeURIComponent(database)) === database;

export const unopenablePostgresDatabaseMessage = (database: string) =>
    `Database "${database}" cannot be opened: its name contains one of ; / ? : @ & = + $ , #`;

declare module 'pg' {
    interface ClientBase {
        // Backend process ID from BackendKeyData, set once connected
        processID: number | null;
    }
}

types.setTypeParser(types.builtins.NUMERIC, (value) => parseFloat(value));
types.setTypeParser(types.builtins.INT8, BigInt);

export enum PostgresTypes {
    INTEGER = 'integer',
    INT = 'int',
    INT2 = 'int2',
    INT4 = 'int4',
    INT8 = 'int8',
    MONEY = 'money',
    SMALLSERIAL = 'smallserial',
    SERIAL = 'serial',
    SERIAL2 = 'serial2',
    SERIAL4 = 'serial4',
    SERIAL8 = 'serial8',
    BIGSERIAL = 'bigserial',
    BIGINT = 'bigint',
    SMALLINT = 'smallint',
    BOOLEAN = 'boolean',
    BOOL = 'bool',
    DATE = 'date',
    DOUBLE_PRECISION = 'double precision',
    FLOAT = 'float',
    FLOAT4 = 'float4',
    FLOAT8 = 'float8',
    JSON = 'json',
    JSONB = 'jsonb',
    NUMERIC = 'numeric',
    DECIMAL = 'decimal',
    REAL = 'real',
    CHAR = 'char',
    CHARACTER = 'character',
    NCHAR = 'nchar',
    BPCHAR = 'bpchar',
    VARCHAR = 'varchar',
    CHARACTER_VARYING = 'character varying',
    NVARCHAR = 'nvarchar',
    TEXT = 'text',
    TIME = 'time',
    TIME_TZ = 'timetz',
    TIME_WITHOUT_TIME_ZONE = 'time without time zone',
    TIMESTAMP = 'timestamp',
    TIMESTAMP_TZ = 'timestamptz',
    TIMESTAMP_WITHOUT_TIME_ZONE = 'timestamp without time zone',
    TIMESTAMP_WITH_TIME_ZONE = 'timestamp with time zone',
}

const mapFieldType = (type: string): DimensionType => {
    switch (type) {
        case PostgresTypes.DECIMAL:
        case PostgresTypes.NUMERIC:
        case PostgresTypes.INTEGER:
        case PostgresTypes.MONEY:
        case PostgresTypes.SMALLSERIAL:
        case PostgresTypes.SERIAL:
        case PostgresTypes.SERIAL2:
        case PostgresTypes.SERIAL4:
        case PostgresTypes.SERIAL8:
        case PostgresTypes.BIGSERIAL:
        case PostgresTypes.INT2:
        case PostgresTypes.INT4:
        case PostgresTypes.INT8:
        case PostgresTypes.BIGINT:
        case PostgresTypes.SMALLINT:
        case PostgresTypes.FLOAT:
        case PostgresTypes.FLOAT4:
        case PostgresTypes.FLOAT8:
        case PostgresTypes.DOUBLE_PRECISION:
        case PostgresTypes.REAL:
            return DimensionType.NUMBER;
        case PostgresTypes.DATE:
            return DimensionType.DATE;
        case PostgresTypes.TIME:
        case PostgresTypes.TIME_TZ:
        case PostgresTypes.TIMESTAMP:
        case PostgresTypes.TIMESTAMP_TZ:
        case PostgresTypes.TIME_WITHOUT_TIME_ZONE:
        case PostgresTypes.TIMESTAMP_WITHOUT_TIME_ZONE:
        case PostgresTypes.TIMESTAMP_WITH_TIME_ZONE:
            return DimensionType.TIMESTAMP;
        case PostgresTypes.BOOLEAN:
        case PostgresTypes.BOOL:
            return DimensionType.BOOLEAN;
        default:
            return DimensionType.STRING;
    }
};

// Strips the precision that format_type emits, e.g. `timestamp(3) with time zone`
export const getPostgresTimestampDomain = (
    type: string,
): TimestampDomain | undefined => {
    switch (type.replace(/\(\d+\)/, '').replace(/\s{2,}/g, ' ')) {
        case PostgresTypes.TIMESTAMP:
        case PostgresTypes.TIMESTAMP_WITHOUT_TIME_ZONE:
            return 'naive';
        case PostgresTypes.TIMESTAMP_TZ:
        case PostgresTypes.TIMESTAMP_WITH_TIME_ZONE:
            return 'aware';
        default:
            return undefined;
    }
};

const { builtins } = pg.types;
const POSTGRES_NAME_TOO_LONG_SQLSTATE = '42622';
// Raised for any cancelled statement, including a `statement_timeout`
const POSTGRES_QUERY_CANCELED_SQLSTATE = '57014';
// Postgres says which it was; Redshift words a statement timeout exactly like
// a manual cancel, so there only the timing hints at the cause
const POSTGRES_STATEMENT_TIMEOUT_MESSAGE = /due to statement timeout/i;
const POSTGRES_USER_CANCEL_MESSAGE = /due to user request/i;
const REDSHIFT_CANCELLED_MESSAGE = /cancell?ed on user'?s request/i;

// Server-side ceiling for a single streamed query, bounded just under the
// 10-min scheduler job timeout so a stalled cursor fails clearly instead of
// hanging the whole job. Enforced via `statement_timeout` plus a client-side
// wall-clock backstop. Do not also configure the pg pool's `query_timeout`: it
// applies to cursor queries and would race these deliberately ordered limits.
// Overridable per-connection via `timeoutSeconds`.
const DEFAULT_STATEMENT_TIMEOUT_MS = 1000 * 60 * 9; // 9 minutes

// The client-side backstop fires this long after the server-side
// statement_timeout, so the server's cancellation error wins the race and
// surfaces a clear message; the client backstop only triggers if the server
// never reports back (e.g. a dead SSH tunnel socket).
const CLIENT_STATEMENT_TIMEOUT_BUFFER_MS = 1000 * 30; // 30 seconds

const formatTimeoutDetails = ({
    step,
    stepElapsedMs,
    completedStepTimingsMs,
    rowsFetched,
    backendPid,
}: WarehouseQueryTimeoutDetails): string => {
    const completed = Object.entries(completedStepTimingsMs)
        .map(([phase, ms]) => `${phase}=${ms}ms`)
        .join(' ');
    return `step=${step} step_elapsed=${stepElapsedMs}ms completed=[${completed}] rows=${rowsFetched} backend_pid=${backendPid ?? 'unknown'}`;
};

const convertDataTypeIdToDimensionType = (
    dataTypeId: number,
): DimensionType => {
    switch (dataTypeId) {
        case builtins.NUMERIC:
        case builtins.MONEY:
        case builtins.INT2:
        case builtins.INT4:
        case builtins.INT8:
        case builtins.FLOAT4:
        case builtins.FLOAT8:
            return DimensionType.NUMBER;
        case builtins.DATE:
            return DimensionType.DATE;
        case builtins.TIME:
        case builtins.TIMETZ:
        case builtins.TIMESTAMP:
        case builtins.TIMESTAMPTZ:
            return DimensionType.TIMESTAMP;
        case builtins.BOOL:
            return DimensionType.BOOLEAN;
        default:
            return DimensionType.STRING;
    }
};

// numeric(p,s) encodes its typmod as ((p << 16) | s) + 4; -1 means unconstrained
const getNumericKindFromDataType = (
    dataTypeId: number,
    dataTypeModifier: number,
): ResultNumericKind | null => {
    switch (dataTypeId) {
        case builtins.INT2:
        case builtins.INT4:
        case builtins.INT8:
            return { kind: 'integer' };
        case builtins.FLOAT4:
        case builtins.FLOAT8:
            return { kind: 'float' };
        case builtins.NUMERIC:
            return dataTypeModifier >= 4
                ? // eslint-disable-next-line no-bitwise
                  { kind: 'decimal', scale: (dataTypeModifier - 4) & 0xffff }
                : null;
        default:
            return null;
    }
};

export class PostgresSqlBuilder extends WarehouseBaseSqlBuilder {
    type = WarehouseTypes.POSTGRES;

    getAdapterType(): SupportedDbtAdapter {
        return SupportedDbtAdapter.POSTGRES;
    }

    getEscapeStringQuoteChar(): string {
        return "'";
    }

    escapeString(value: string): string {
        if (typeof value !== 'string') {
            return value;
        }

        return (
            normalizeUnicode(value)
                // Escape single quotes by doubling them (PostgreSQL standard)
                .replaceAll("'", "''")
                // PostgreSQL LIKE wildcards need to be escaped with backslashes
                .replaceAll('\\', '\\\\') // Escape backslashes first
                // Remove null bytes
                .replaceAll('\0', '')
        );
    }

    getMetricSql(sql: string, metric: Metric): string {
        switch (metric.type) {
            case MetricType.AVERAGE:
                return `AVG(${sql}::DOUBLE PRECISION)`;
            case MetricType.PERCENTILE:
                return `PERCENTILE_CONT(${
                    (metric.percentile ?? 50) / 100
                }) WITHIN GROUP (ORDER BY ${sql})`;
            case MetricType.MEDIAN:
                return `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${sql})`;
            default:
                return super.getMetricSql(sql, metric);
        }
    }

    concatString(...args: string[]): string {
        return `(${args.join(' || ')})`;
    }
}

export type PostgresStreamQueryOptions = {
    values?: AnyType[];
    tags?: Record<string, string>;
    timezone?: string;
    recoverStalledQuery?: boolean;
    onPhaseTiming?: (phase: WarehouseQueryPhase, durationMs: number) => void;
};

export type PostgresWarehouseClientOptions = {
    agentSession?: boolean;
    sshTunnel?: {
        databaseHost: string;
        databasePort: number;
        // pg calls this once for each database session on the leased SSH transport.
        createStream: () => Duplex;
    };
};

const getForwardedSslConfig = (
    ssl: PoolConfig['ssl'],
    sslmode: string | undefined,
    databaseHost: string,
): PoolConfig['ssl'] => {
    if (!ssl) return ssl;
    const options = ssl === true ? {} : ssl;
    // pg sees the loopback transport address. Authenticate the warehouse, even for IP literals.
    const checkIdentity =
        sslmode === 'verify-full'
            ? tls.checkServerIdentity
            : (options.checkServerIdentity ?? tls.checkServerIdentity);
    return {
        ...options,
        rejectUnauthorized: options.rejectUnauthorized ?? true,
        ...(isIP(databaseHost) === 0 && { servername: databaseHost }),
        checkServerIdentity: (_hostname, cert) =>
            checkIdentity(databaseHost, cert),
    };
};

export type PostgresQueryAttempt = {
    getBackendPid: () => number | null;
    hasSentQuery: () => boolean;
    hasReceivedRow: () => boolean;
    /** Fails the attempt unless a row was already streamed; returns whether it did. */
    abort: (error: WarehouseQueryError) => boolean;
};

type CatalogQueryFilters = {
    databaseFilters: string[];
    schemaFilters: string[];
    tableFilters: string[];
    values: string[] | undefined;
};

export class PostgresClient<
    T extends CreatePostgresLikeCredentials,
> extends WarehouseBaseClient<T> {
    async getSessionTimezone(): Promise<string | null> {
        try {
            const { rows } = await this.runQuery(
                "SELECT current_setting('TIMEZONE') AS tz",
            );
            const timezone = rows[0]?.tz;
            return typeof timezone === 'string' && timezone.length > 0
                ? timezone
                : null;
        } catch {
            return null;
        }
    }

    config: pg.PoolConfig;

    protected readonly sshTunnel: PostgresWarehouseClientOptions['sshTunnel'];

    constructor(
        credentials: T,
        config: pg.PoolConfig,
        options?: PostgresWarehouseClientOptions,
    ) {
        super(
            credentials,
            new PostgresSqlBuilder(credentials.startOfWeek),
            options,
        );
        const sshTunnel = options?.sshTunnel;
        this.sshTunnel = sshTunnel;
        this.config = {
            ...config,
            ...(sshTunnel && {
                stream: () => sshTunnel.createStream(),
                ssl: getForwardedSslConfig(
                    config.ssl,
                    credentials.sslmode,
                    sshTunnel.databaseHost,
                ),
            }),
            ...(this.agentSession
                ? { application_name: AI_AGENT_APPLICATION_NAME }
                : {}),
        };
    }

    protected prepareSession(_client: pg.PoolClient): Promise<void> {
        return Promise.resolve();
    }

    protected getAgentSessionStatement(): string {
        return `SET ${AI_AGENT_SESSION_SETTING} = 'true'`;
    }

    protected getCatalogQueryFilters(
        databases: Set<string>,
        schemas: Set<string>,
        tables: Set<string>,
    ): CatalogQueryFilters {
        return {
            databaseFilters: [...databases].map((value) => `'${value}'`),
            schemaFilters: [...schemas].map((value) => `'${value}'`),
            tableFilters: [...tables].map((value) => `'${value}'`),
            values: undefined,
        };
    }

    private getSQLWithMetadata(sql: string, tags?: Record<string, string>) {
        let alteredQuery = sql;
        if (tags) {
            alteredQuery = `${alteredQuery}\n-- ${JSON.stringify(tags)}`;
        }
        return alteredQuery;
    }

    static convertQueryResultFields(
        fields: QueryResult<AnyType>['fields'],
    ): WarehouseResults['fields'] {
        return Object.fromEntries(
            fields.map(({ name, dataTypeID, dataTypeModifier }) => {
                const numericKind = getNumericKindFromDataType(
                    dataTypeID,
                    dataTypeModifier,
                );
                return [
                    name,
                    {
                        type: convertDataTypeIdToDimensionType(dataTypeID),
                        ...(numericKind ? { numericKind } : {}),
                    },
                ];
            }),
        );
    }

    private static getNoticeError(notice: {
        code?: string;
        message?: string;
    }): WarehouseQueryError | undefined {
        if (notice.code !== POSTGRES_NAME_TOO_LONG_SQLSTATE) {
            return undefined;
        }

        return new WarehouseQueryError(
            `PostgreSQL identifier is too long: ${notice.message}`,
        );
    }

    async streamQuery(
        sql: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: PostgresStreamQueryOptions,
    ): Promise<void> {
        return this.streamQueryAttempt(sql, streamCallback, options, null);
    }

    protected async streamQueryAttempt(
        sql: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: PostgresStreamQueryOptions,
        onAttemptStart: ((attempt: PostgresQueryAttempt) => void) | null,
    ): Promise<void> {
        let pool: pg.Pool | undefined;
        let closeClient: (() => void) | undefined;
        let activeStream: QueryStream | undefined;
        let clientTimeout: ReturnType<typeof setTimeout> | undefined;
        let backendPid: number | null = null;
        let sentQuery = false;
        let receivedRow = false;

        // Tracked so a backstop timeout can say which step never finished.
        const completedStepTimingsMs: WarehousePhaseTimings = {};
        let currentStep: WarehouseQueryPhase = 'connect';
        let currentStepStartedAt = performance.now();
        let rowsFetched = 0;
        let queryStartedAt: number | undefined;

        const startStep = (step: WarehouseQueryPhase) => {
            currentStep = step;
            currentStepStartedAt = performance.now();
        };
        const reportPhase = (
            phase: WarehouseQueryPhase,
            durationMs: number,
        ) => {
            completedStepTimingsMs[phase] = Math.round(durationMs);
            options.onPhaseTiming?.(phase, durationMs);
        };

        // Enforce the ceiling with a server-side `statement_timeout` (set
        // below) plus this client-side wall-clock backstop, which fires shortly
        // after in case the server never reports back (e.g. a stalled SSH
        // tunnel socket). A pg `query_timeout` is deliberately omitted because
        // it also applies to cursor queries and would race the server timeout.
        const statementTimeoutMs = this.credentials.timeoutSeconds
            ? this.credentials.timeoutSeconds * 1000
            : DEFAULT_STATEMENT_TIMEOUT_MS;
        const clientTimeoutMs =
            statementTimeoutMs + CLIENT_STATEMENT_TIMEOUT_BUFFER_MS;

        return new Promise<void>((resolve, reject) => {
            clientTimeout = setTimeout(() => {
                const message = `Query timed out after ${Math.round(
                    clientTimeoutMs / 1000,
                )}s`;
                const details: WarehouseQueryTimeoutDetails = {
                    step: currentStep,
                    stepElapsedMs: Math.round(
                        performance.now() - currentStepStartedAt,
                    ),
                    completedStepTimingsMs: { ...completedStepTimingsMs },
                    rowsFetched,
                    backendPid,
                };
                console.warn(
                    `${message} with no response from ${this.credentials.type}: ${formatTimeoutDetails(details)} project_uuid=${options.tags?.project_uuid ?? 'unknown'} query_context=${options.tags?.query_context ?? 'unknown'}`,
                );
                const timeoutError = new WarehouseQueryTimeoutError(
                    message,
                    details,
                );
                activeStream?.destroy(timeoutError);
                reject(timeoutError);
            }, clientTimeoutMs);

            onAttemptStart?.({
                getBackendPid: () => backendPid,
                hasSentQuery: () => sentQuery,
                hasReceivedRow: () => receivedRow,
                abort: (error) => {
                    if (receivedRow) return false;
                    activeStream?.destroy(error);
                    reject(error);
                    return true;
                },
            });

            pool = new pg.Pool({
                ...this.config,
                connectionTimeoutMillis: 30000,
            });

            pool.on('error', (err) => {
                console.error(`Postgres pool error ${getErrorMessage(err)}`);
                reject(err);
            });

            pool.on('connect', (_client: pg.PoolClient) => {
                // On each new client initiated, need to register for error(this is a serious bug on pg, the client throw errors although it should not)
                _client.on('error', (err: Error) => {
                    console.error(
                        `Postgres client connect error ${getErrorMessage(err)}`,
                    );
                    reject(err);
                });
            });

            const connectStart = performance.now();
            pool.connect((err, client, done) => {
                // Store references so we can clean up properly
                closeClient = done;

                if (err) {
                    reject(err);
                    return;
                }
                if (!client) {
                    reject(new Error('client undefined'));
                    return;
                }
                reportPhase('connect', performance.now() - connectStart);
                backendPid = client.processID;
                startStep('session');

                client.on('error', (e) => {
                    console.error(
                        `Postgres client error ${getErrorMessage(e)}`,
                    );
                    reject(e);
                });

                client.on('notice', (notice) => {
                    const error = PostgresClient.getNoticeError(notice);
                    if (!error) {
                        return;
                    }

                    activeStream?.destroy(error);
                    reject(error);
                });

                const runQuery = () => {
                    const queryStart = performance.now();
                    queryStartedAt = queryStart;
                    let fetchStart: number | undefined;
                    sentQuery = true;
                    // CodeQL: This will raise a security warning because user defined raw SQL is being passed into the database module.
                    //         In this case this is exactly what we want to do. We're hitting the user's warehouse not the application's database.
                    activeStream = client.query(
                        new QueryStream(
                            this.getSQLWithMetadata(sql, options?.tags),
                            options?.values,
                        ),
                    );

                    // Cache field conversion — result.fields is the same
                    // array reference for every row in a query, so we only
                    // need to convert it once.
                    let cachedFields: Record<
                        string,
                        { type: DimensionType }
                    > | null = null;

                    const writable = createRowBatchWriter(
                        (chunk: {
                            row: AnyType;
                            fields: QueryResult<AnyType>['fields'];
                        }) => {
                            receivedRow = true;
                            if (cachedFields === null) {
                                cachedFields =
                                    PostgresClient.convertQueryResultFields(
                                        chunk.fields,
                                    );
                                reportPhase(
                                    'query',
                                    performance.now() - queryStart,
                                );
                                fetchStart = performance.now();
                                startStep('fetch');
                            }
                            rowsFetched += 1;
                            return chunk.row;
                        },
                        (rows) =>
                            streamCallback({ fields: cachedFields!, rows }),
                    );

                    // Wait for writable to finish processing all async callbacks
                    // (not 'end' on readable - async write callbacks may still be in flight)
                    writable.on('finish', () => {
                        if (fetchStart === undefined) {
                            reportPhase(
                                'query',
                                performance.now() - queryStart,
                            );
                            reportPhase('fetch', 0);
                        } else {
                            reportPhase(
                                'fetch',
                                performance.now() - fetchStart,
                            );
                        }
                        resolve();
                    });
                    writable.on('error', (err2) => {
                        reject(err2);
                    });
                    activeStream.on('error', (err2) => {
                        reject(err2);
                    });
                    activeStream.pipe(writable).on('error', (err2) => {
                        reject(err2);
                    });
                };

                // Always enforce the primary query-execution ceiling on the
                // server. Issued as its own single statement (followed by the
                // optional timezone) to stay portable across Postgres and
                // Redshift.
                const sessionStart = performance.now();
                client
                    .query(`SET statement_timeout = ${statementTimeoutMs}`)
                    .then(() => this.prepareSession(client))
                    .then(() =>
                        this.agentSession
                            ? client.query(this.getAgentSessionStatement())
                            : undefined,
                    )
                    .then(() => {
                        if (options?.timezone) {
                            console.debug(
                                `Setting postgres session timezone ${options?.timezone}`,
                            );
                            return client.query(
                                `SET timezone TO '${options?.timezone}'`,
                            );
                        }
                        return undefined;
                    })
                    .then(() => {
                        reportPhase(
                            'session',
                            performance.now() - sessionStart,
                        );
                        startStep('query');
                        runQuery();
                    })
                    .catch((sessionError) => {
                        reject(sessionError);
                    });
            });
        })
            .catch((e) => {
                if (e instanceof WarehouseQueryError) {
                    throw e;
                }
                const error = e as pg.DatabaseError;
                const translatedError =
                    this.getStatementTimeoutError(
                        error,
                        statementTimeoutMs,
                        queryStartedAt,
                    ) ?? this.parseError(error, sql);
                translatedError.cause = error;
                throw translatedError;
            })
            .finally(async () => {
                if (clientTimeout) {
                    clearTimeout(clientTimeout);
                }
                // Release the client first, then end the pool
                if (closeClient) {
                    try {
                        closeClient();
                    } catch (releaseError) {
                        console.warn('Error releasing client:', releaseError);
                    }
                }

                if (pool) {
                    try {
                        await pool.end();
                    } catch (poolError) {
                        console.info('Failed to end postgres pool:', poolError);
                    }
                }
            });
    }

    async getCatalog(
        requests: {
            database: string;
            schema: string;
            table: string;
        }[],
    ) {
        const { databases, schemas, tables } = requests.reduce<{
            databases: Set<string>;
            schemas: Set<string>;
            tables: Set<string>;
        }>(
            (acc, { database, schema, table }) => ({
                databases: acc.databases.add(database),
                schemas: acc.schemas.add(schema),
                tables: acc.tables.add(table),
            }),
            {
                databases: new Set(),
                schemas: new Set(),
                tables: new Set(),
            },
        );
        const { databaseFilters, schemaFilters, tableFilters, values } =
            this.getCatalogQueryFilters(databases, schemas, tables);
        if (
            databaseFilters.length <= 0 ||
            schemaFilters.length <= 0 ||
            tableFilters.length <= 0
        ) {
            return {};
        }

        const supportsMatviews = await this.supportsMatviews();

        const query = `
            SELECT table_catalog,
                   table_schema,
                   table_name,
                   column_name,
                   data_type
            FROM information_schema.columns
            WHERE table_catalog IN (${databaseFilters})
              AND table_schema IN (${schemaFilters})
              AND table_name IN (${tableFilters})
            ${
                supportsMatviews
                    ? `

            UNION ALL

            SELECT current_database() AS table_catalog,
                n.nspname AS table_schema,
                c.relname AS table_name,
                a.attname AS column_name,
                pg_catalog.format_type(a.atttypid, NULL) AS data_type
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON a.attrelid = c.oid
            JOIN pg_catalog.pg_namespace n ON c.relnamespace = n.oid
            JOIN pg_catalog.pg_matviews mv ON n.nspname = mv.schemaname AND c.relname = mv.matviewname
            WHERE c.relkind = 'm'
            AND current_database() IN (${databaseFilters})
            AND n.nspname IN (${schemaFilters})
            AND c.relname IN (${tableFilters})
            AND a.attnum > 0
            AND NOT a.attisdropped`
                    : ''
            }`;

        const { rows } =
            values === undefined
                ? await this.runQuery(query)
                : await this.runQuery(query, {}, undefined, values);
        const catalog = rows.reduce(
            (
                acc,
                {
                    table_catalog,
                    table_schema,
                    table_name,
                    column_name,
                    data_type,
                },
            ) => {
                const match = requests.find(
                    ({ database, schema, table }) =>
                        database === table_catalog &&
                        schema === table_schema &&
                        table === table_name,
                );
                if (match) {
                    acc[table_catalog] = acc[table_catalog] || {};
                    acc[table_catalog][table_schema] =
                        acc[table_catalog][table_schema] || {};
                    acc[table_catalog][table_schema][table_name] =
                        acc[table_catalog][table_schema][table_name] || {};
                    acc[table_catalog][table_schema][table_name][column_name] =
                        mapFieldType(data_type);
                    setCatalogTimestampDomain(
                        acc,
                        table_catalog,
                        table_schema,
                        table_name,
                        column_name,
                        getPostgresTimestampDomain(data_type),
                    );
                }

                return acc;
            },
            {},
        );
        return catalog;
    }

    private serverVersion: Promise<string> | undefined;

    protected getServerVersion(): Promise<string> {
        this.serverVersion ??= this.runQuery('SELECT version()').then(
            ({ rows }) => String(rows[0]?.version ?? ''),
        );
        return this.serverVersion;
    }

    // Redshift reports itself as PostgreSQL 8.x and has no pg_matviews
    protected async supportsMatviews(): Promise<boolean> {
        const versionMatch = (await this.getServerVersion()).match(
            /PostgreSQL (\d+)\./,
        );
        return versionMatch?.[1] ? parseInt(versionMatch[1], 10) >= 12 : false;
    }

    protected async isRedshift(): Promise<boolean> {
        return (await this.getServerVersion()).includes('Redshift');
    }

    // A session only sees its own database, so no catalog filter is needed
    async getAllTables() {
        const supportsMatviews = await this.supportsMatviews();
        const query = `
            SELECT table_catalog, table_schema, table_name, table_type
            FROM information_schema.tables
            WHERE table_type IN ('BASE TABLE', 'VIEW', 'FOREIGN')
                AND table_schema NOT IN ('information_schema', 'pg_catalog')
            ${
                supportsMatviews
                    ? `
            UNION ALL
            SELECT current_database() AS table_catalog,
                   schemaname AS table_schema,
                   matviewname AS table_name,
                   'MATERIALIZED VIEW' AS table_type
            FROM pg_catalog.pg_matviews
            WHERE schemaname NOT IN ('information_schema', 'pg_catalog')`
                    : ''
            }
            ORDER BY 1, 2, 3
        `;
        const { rows } = await this.runQuery(query);
        return rows.map((row) => ({
            database: row.table_catalog,
            schema: row.table_schema,
            table: row.table_name,
            tableType: getWarehouseTableType(row.table_type),
        }));
    }

    // Positional parameters for a field lookup, so optional filters keep their numbering
    protected bindFieldsFilters(
        tableName: string,
        schema?: string,
        database?: string,
    ) {
        const values = [tableName];
        const schemaParam = schema ? `$${values.push(schema)}` : undefined;
        const databaseParam = database
            ? `$${values.push(database)}`
            : undefined;
        return { values, schemaParam, databaseParam };
    }

    async getFields(
        tableName: string,
        schema?: string,
        database?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseCatalog> {
        const { values, schemaParam, databaseParam } = this.bindFieldsFilters(
            tableName,
            schema,
            database,
        );
        const supportsMatviews = await this.supportsMatviews();
        const query = `
            SELECT table_catalog,
                   table_schema,
                   table_name,
                   column_name,
                   data_type
            FROM information_schema.columns
            WHERE table_name = $1
            ${schemaParam ? `AND table_schema = ${schemaParam}` : ''}
            ${databaseParam ? `AND table_catalog = ${databaseParam}` : ''}
            ${
                supportsMatviews
                    ? `
            UNION ALL
            SELECT current_database() AS table_catalog,
                   n.nspname AS table_schema,
                   c.relname AS table_name,
                   a.attname AS column_name,
                   pg_catalog.format_type(a.atttypid, NULL) AS data_type
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON a.attrelid = c.oid
            JOIN pg_catalog.pg_namespace n ON c.relnamespace = n.oid
            WHERE c.relkind = 'm'
            AND c.relname = $1
            ${schemaParam ? `AND n.nspname = ${schemaParam}` : ''}
            ${databaseParam ? `AND current_database() = ${databaseParam}` : ''}
            AND a.attnum > 0
            AND NOT a.attisdropped`
                    : ''
            }
        `;
        const { rows } = await this.runQuery(query, tags, undefined, values);

        return this.parsePostgresCatalog(rows);
    }

    async getSchemaColumns(
        schemas: { database: string; schema: string }[],
    ): Promise<WarehouseCatalog> {
        const names = [...new Set(schemas.map(({ schema }) => schema))];
        if (names.length === 0) return {};
        const schemaParams = names.map((_, index) => `$${index + 1}`).join(',');
        // A session only sees its own database, so no catalog filter is needed
        const query = `
            SELECT table_catalog,
                   table_schema,
                   table_name,
                   column_name,
                   data_type
            FROM information_schema.columns
            WHERE table_schema IN (${schemaParams})
            ${
                (await this.supportsMatviews())
                    ? `
            UNION ALL
            SELECT current_database() AS table_catalog,
                   n.nspname AS table_schema,
                   c.relname AS table_name,
                   a.attname AS column_name,
                   pg_catalog.format_type(a.atttypid, NULL) AS data_type
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON a.attrelid = c.oid
            JOIN pg_catalog.pg_namespace n ON c.relnamespace = n.oid
            WHERE c.relkind = 'm'
            AND n.nspname IN (${schemaParams})
            AND a.attnum > 0
            AND NOT a.attisdropped`
                    : ''
            }
        `;
        const { rows } = await this.runQuery(query, {}, undefined, names);
        return this.parsePostgresCatalog(rows);
    }

    protected parsePostgresCatalog(
        rows: Record<string, AnyType>[],
    ): WarehouseCatalog {
        return this.parseWarehouseCatalog(
            rows,
            mapFieldType,
            getPostgresTimestampDomain,
        );
    }

    /**
     * Rewords a cancellation caused by the connection's statement timeout.
     * Returns undefined when the warehouse's own message should be kept.
     */
    private getStatementTimeoutError(
        error: pg.DatabaseError,
        statementTimeoutMs: number,
        queryStartedAt: number | undefined,
    ): WarehouseQueryError | undefined {
        const message = error?.message ?? '';
        if (POSTGRES_USER_CANCEL_MESSAGE.test(message)) {
            return undefined;
        }
        const seconds = Math.round(statementTimeoutMs / 1000);
        if (POSTGRES_STATEMENT_TIMEOUT_MESSAGE.test(message)) {
            return new WarehouseQueryError(
                `Query timed out after ${seconds}s. This limit is the timeout in the project's warehouse connection settings`,
            );
        }
        // A cancel issued just before the deadline can also arrive after it,
        // so this stays a likely cause rather than a stated one
        const reachedTimeout =
            queryStartedAt !== undefined &&
            performance.now() - queryStartedAt >= statementTimeoutMs;
        const isCancellation =
            error?.code === POSTGRES_QUERY_CANCELED_SQLSTATE ||
            REDSHIFT_CANCELLED_MESSAGE.test(message);
        if (reachedTimeout && isCancellation) {
            return new WarehouseQueryError(
                `Query was cancelled after running for ${seconds}s. This is likely the timeout in the project's warehouse connection settings`,
            );
        }
        return undefined;
    }

    parseError(error: pg.DatabaseError, query: string = '') {
        // getErrorLineAndCharPosition is a helper function to get the line and character position of the error
        // NOTE: the database returns "position" which is the count of characters from the start of the query, regardless of newlines
        // this function converts the position to line number and character position
        const getErrorLineAndCharPosition = (
            queryString: string,
            position: string | undefined,
        ) => {
            if (!position) return undefined;
            // convert the position to a number
            const positionNum = parseInt(position, 10);
            // If the position is not a number, return an error message
            if (Number.isNaN(positionNum)) return undefined;
            // Split the queryString into lines
            const lines = queryString.split('\n');
            let currentCharCount = 0;
            // Loop through each line to determine the line number and character position
            for (let i = 0; i < lines.length; i += 1) {
                const line = lines[i];
                const nextCharCount = currentCharCount + line.length + 1; // +1 accounts for the newline character
                // If the position falls within this line
                if (positionNum <= nextCharCount) {
                    const charPosition = positionNum - currentCharCount;
                    return { line: i + 1, charPosition };
                }
                // Update the current character count
                currentCharCount = nextCharCount;
            }
            // If the position is beyond the queryString length, return an error message
            return undefined;
        };
        // do noithing if there is no position returned)
        if (!error?.position) return new WarehouseQueryError(error?.message);
        // The query will look something like this:
        // 'WITH user_sql AS (
        //     SELECT * FROM `lightdash-database-staging`.`e2e_jaffle_shop`.`users`;
        // ) select * from user_sql limit 500';
        // We want to check for the first part of the query, if so strip the first and last lines
        const queryMatch = query.match(/(?:WITH\s+[a-zA-Z_]+\s+AS\s*\()\s*?/i);
        // get the position and line from the position returned from postgres
        const positionObj = getErrorLineAndCharPosition(query, error?.position);
        // do nothing if the line and charNumber cannot be determined
        if (!positionObj) return new WarehouseQueryError(error?.message);
        let lineNumber = positionObj.line;
        const charNumber = positionObj.charPosition;
        // if query match, subtract the number of lines from the line number
        if (queryMatch && lineNumber && lineNumber > 1) {
            lineNumber -= 1;
        }
        // return a new error with the line and character number in data object
        return new WarehouseQueryError(error.message, {
            lineNumber,
            charNumber,
        });
    }
}

// Mimics behaviour in https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/index.js
const getSSLConfigFromMode = ({
    sslcert,
    sslkey,
    sslmode,
    sslrootcert,
}: SslConfiguration): PoolConfig['ssl'] => {
    const mode = sslmode || 'prefer';
    const ca = sslrootcert || [
        ...rootCertificates,
        readFileSync(path.resolve(__dirname, './ca-bundle-aws-rds-global.pem')),
    ];
    switch (mode) {
        case 'disable':
            return false;
        case 'prefer':
        case 'require':
        case 'allow':
        case 'verify-ca':
        case 'verify-full':
            return {
                ca,
                cert: sslcert ?? undefined,
                key: sslkey ?? undefined,
                checkServerIdentity: (hostname, cert) => {
                    if (hostname === 'localhost') {
                        // When connecting to localhost, we don't need to validate the server identity
                        // pg library defaults to localhost when connecting via IP address
                        return undefined;
                    }
                    return tls.checkServerIdentity(hostname, cert);
                },
            };
        case 'no-verify':
            return { rejectUnauthorized: false, ca };
        default:
            throw new Error(`Unknown sslmode for postgres: ${mode}`);
    }
};

export class PostgresWarehouseClient extends PostgresClient<CreatePostgresCredentials> {
    protected getCatalogQueryFilters(
        databases: Set<string>,
        schemas: Set<string>,
        tables: Set<string>,
    ): CatalogQueryFilters {
        const values = [...databases, ...schemas, ...tables];

        return {
            databaseFilters: [...databases].map((_, index) => `$${index + 1}`),
            schemaFilters: [...schemas].map(
                (_, index) => `$${databases.size + index + 1}`,
            ),
            tableFilters: [...tables].map(
                (_, index) => `$${databases.size + schemas.size + index + 1}`,
            ),
            values,
        };
    }

    constructor(
        credentials: CreatePostgresCredentials,
        options?: PostgresWarehouseClientOptions,
    ) {
        const ssl = getSSLConfigFromMode(credentials);
        super(
            credentials,
            {
                connectionString: `postgres://${encodeURIComponent(
                    credentials.user,
                )}:${encodeURIComponent(credentials.password)}@${encodeURIComponent(
                    credentials.host,
                )}:${credentials.port}/${encodeURIComponent(credentials.dbname)}`,
                ssl,
            },
            options,
        );
    }

    private toListedDatabase(name: string): WarehouseListedDatabase {
        return {
            name,
            database: name,
            schema: null,
            isDefault: name === this.credentials.dbname,
        };
    }

    private async withClientForDatabase<T>(
        database: string,
        operation: (client: PostgresWarehouseClient) => Promise<T>,
    ): Promise<T> {
        if (database === this.credentials.dbname) {
            return operation(this);
        }
        if (!canConnectToPostgresDatabaseName(database)) {
            throw new WarehouseQueryError(
                unopenablePostgresDatabaseMessage(database),
            );
        }

        const client = new PostgresWarehouseClient(
            { ...this.credentials, dbname: database },
            { sshTunnel: this.sshTunnel },
        );
        return operation(client);
    }

    async listDatabases(): Promise<WarehouseDatabaseListing> {
        const databaseNames = new Set([this.credentials.dbname]);

        const { rows } = await this.runQuery(
            `
            SELECT datname
            FROM pg_database
            WHERE datallowconn
              AND NOT datistemplate
              AND has_database_privilege(datname, 'CONNECT')
              AND datname !~ '[;/?:@&=+$,#]'
            ORDER BY datname
            LIMIT $1
        `,
            undefined,
            undefined,
            [WAREHOUSE_LISTED_DATABASES_LIMIT + 1],
        );
        rows.forEach(({ datname }) => {
            if (
                typeof datname === 'string' &&
                canConnectToPostgresDatabaseName(datname)
            ) {
                databaseNames.add(datname);
            }
        });

        return {
            databases: [...databaseNames]
                .slice(0, WAREHOUSE_LISTED_DATABASES_LIMIT)
                .map((database) => this.toListedDatabase(database)),
            truncated: databaseNames.size > WAREHOUSE_LISTED_DATABASES_LIMIT,
            limit: WAREHOUSE_LISTED_DATABASES_LIMIT,
        };
    }

    async getTablesForDatabase(
        listedDatabase: WarehouseListedDatabase,
    ): Promise<WarehouseTables> {
        const tables = await this.withClientForDatabase(
            listedDatabase.name,
            (client) => client.getAllTables(),
        );
        return tables.map((table) => ({
            ...table,
            database: listedDatabase.name,
        }));
    }
}
