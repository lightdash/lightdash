import {
    AI_AGENT_APPLICATION_NAME,
    AnyType,
    createNullPrototypeRecord,
    CreateTrinoCredentials,
    DimensionType,
    ensureCatalogTable,
    getWarehouseTableType,
    Metric,
    MetricType,
    getErrorMessage as originalGetErrorMessage,
    setCatalogTimestampDomain,
    SupportedDbtAdapter,
    TimeIntervalUnit,
    WarehouseConnectionError,
    WarehouseQueryError,
    WarehouseResults,
    WarehouseTypes,
    type ResultNumericKind,
    type TimestampDomain,
} from '@lightdash/common';
import {
    BasicAuth,
    ConnectionOptions,
    Iterator,
    QueryError,
    QueryResult,
    Trino,
} from 'trino-client';
import { WarehouseCatalog } from '../types';
import { coerceTagToString, DriftedTagValue } from '../utils/coerceTagToString';
import {
    DEFAULT_BATCH_SIZE,
    processPromisesInBatches,
} from '../utils/processPromisesInBatches';
import { normalizeUnicode } from '../utils/sql';
import WarehouseBaseClient from './WarehouseBaseClient';
import WarehouseBaseSqlBuilder from './WarehouseBaseSqlBuilder';

const TRINO_CLIENT_TAGS_HEADER = 'X-Trino-Client-Tags';

const removeNumericTypeParameters = (type: string): string =>
    type.replace(/\(\s*\d+(?:\s*,\s*\d+)?\s*\)/, '');

// Trino splits the header on commas and Node rejects non-latin1 header values,
// so tag keys/values are restricted to a safe charset
const sanitizeClientTag = (tag: DriftedTagValue): string =>
    coerceTagToString(tag, {
        caller: 'TrinoWarehouseClient.sanitizeClientTag',
        key: null,
    })
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .substring(0, 60);

export enum TrinoTypes {
    BOOLEAN = 'boolean',
    TINYINT = 'tinyint',
    SMALLINT = 'smallint',
    INTEGER = 'integer',
    BIGINT = 'bigint',
    REAL = 'real',
    DOUBLE = 'double',
    DECIMAL = 'decimal',
    VARCHAR = 'varchar',
    CHAR = 'char',
    VARBINARY = 'varbinary',
    JSON = 'json',
    DATE = 'date',
    TIME = 'time',
    TIME_TZ = 'time with time zone',
    TIMESTAMP = 'timestamp',
    TIMESTAMP_TZ = 'timestamp with time zone',
    INTERVAL_YEAR_MONTH = 'interval year to month',
    INTERVAL_DAY_TIME = 'interval day to second',
    ARRAY = 'array',
    MAP = 'map',
    ROW = 'row',
    IPADDRESS = 'ipaddress',
    UUID = 'uuid',
}

interface TableInfo {
    database: string;
    schema: string;
    table: string;
}

interface TrinoHttpErrorCause {
    status: number;
}

interface TrinoTransportErrorCause {
    code: string;
    connectionErrorCodes: string[];
}

const transportErrorCodes = new Set([
    'ECONNABORTED',
    'ECONNREFUSED',
    'ECONNRESET',
    'EHOSTUNREACH',
    'ENETUNREACH',
    'ENOTFOUND',
    'EAI_AGAIN',
    'ETIMEDOUT',
    'EPIPE',
]);

const getTransportErrorCode = (error: unknown): string | undefined =>
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    transportErrorCodes.has(error.code)
        ? error.code
        : undefined;

const getSanitizedTransportCause = (
    error: unknown,
): TrinoTransportErrorCause | undefined => {
    const code = getTransportErrorCode(error);
    if (!code || !(error instanceof Error)) return undefined;
    const aggregate =
        error.cause instanceof AggregateError ? error.cause : error;
    const connectionErrorCodes =
        'errors' in aggregate && Array.isArray(aggregate.errors)
            ? aggregate.errors
                  .map(getTransportErrorCode)
                  .filter((value): value is string => value !== undefined)
            : [];
    return { code, connectionErrorCodes: [...new Set(connectionErrorCodes)] };
};

const getSanitizedHttpCause = (
    error: unknown,
): TrinoHttpErrorCause | undefined => {
    if (
        typeof error !== 'object' ||
        error === null ||
        !('isAxiosError' in error) ||
        error.isAxiosError !== true
    )
        return undefined;
    if ('status' in error && typeof error.status === 'number')
        return { status: error.status };
    if (
        'response' in error &&
        typeof error.response === 'object' &&
        error.response !== null &&
        'status' in error.response &&
        typeof error.response.status === 'number'
    )
        return { status: error.response.status };
    return undefined;
};

interface TrinoQueryErrorCause {
    errorName: string;
    errorCode: number;
    errorType: string;
}

const sanitizeTrinoCause = (
    cause: unknown,
):
    | TrinoHttpErrorCause
    | TrinoQueryErrorCause
    | TrinoTransportErrorCause
    | undefined => {
    if (typeof cause !== 'object' || cause === null) return undefined;
    if ('status' in cause && typeof cause.status === 'number')
        return { status: cause.status };
    if (
        'errorName' in cause &&
        typeof cause.errorName === 'string' &&
        'errorCode' in cause &&
        typeof cause.errorCode === 'number' &&
        'errorType' in cause &&
        typeof cause.errorType === 'string'
    )
        return {
            errorName: cause.errorName,
            errorCode: cause.errorCode,
            errorType: cause.errorType,
        };
    return getSanitizedHttpCause(cause) ?? getSanitizedTransportCause(cause);
};

const getErrorMessage = (e: QueryError) => {
    // Trino returns Object of type QueryError
    if (e.message) {
        // Convert Object to Error
        return originalGetErrorMessage(new Error(e.message, { cause: e }));
    }
    const transport = getSanitizedTransportCause(e);
    if (transport) {
        const codes = [
            ...new Set([transport.code, ...transport.connectionErrorCodes]),
        ];
        return `Trino connection failed (${codes.join(', ')})`;
    }
    return originalGetErrorMessage(e);
};
const queryTableSchema = ({
    database,
    schema,
    table,
}: TableInfo) => `SELECT table_catalog
                                                                         , table_schema
                                                                         , table_name
                                                                         , column_name
                                                                         , data_type
                                                                    FROM ${database}.information_schema.columns
                                                                    WHERE table_catalog = '${database}'
                                                                      AND table_schema = '${schema}'
                                                                      AND table_name = '${table}'
                                                                    ORDER BY 1, 2, 3, ordinal_position`;

export const getTrinoTimestampDomain = (
    type: TrinoTypes | string,
): TimestampDomain | undefined => {
    switch (removeNumericTypeParameters(type)) {
        case TrinoTypes.TIMESTAMP:
            return 'naive';
        case TrinoTypes.TIMESTAMP_TZ:
            return 'aware';
        default:
            return undefined;
    }
};

// The column type string carries the decimal scale: decimal(p,s)
export const getTrinoNumericKind = (
    type: TrinoTypes | string,
): ResultNumericKind | null => {
    switch (removeNumericTypeParameters(type)) {
        case TrinoTypes.TINYINT:
        case TrinoTypes.SMALLINT:
        case TrinoTypes.INTEGER:
        case TrinoTypes.BIGINT:
            return { kind: 'integer' };
        case TrinoTypes.REAL:
        case TrinoTypes.DOUBLE:
            return { kind: 'float' };
        case TrinoTypes.DECIMAL: {
            const scale = type.match(/\(\s*\d+\s*,\s*(\d+)\s*\)/);
            return scale ? { kind: 'decimal', scale: Number(scale[1]) } : null;
        }
        default:
            return null;
    }
};

const convertDataTypeToDimensionType = (
    type: TrinoTypes | string,
): DimensionType => {
    const typeWithoutParameters = removeNumericTypeParameters(type);
    switch (typeWithoutParameters) {
        case TrinoTypes.BOOLEAN:
            return DimensionType.BOOLEAN;
        case TrinoTypes.TINYINT:
            return DimensionType.NUMBER;
        case TrinoTypes.SMALLINT:
            return DimensionType.NUMBER;
        case TrinoTypes.INTEGER:
            return DimensionType.NUMBER;
        case TrinoTypes.BIGINT:
            return DimensionType.NUMBER;
        case TrinoTypes.REAL:
            return DimensionType.NUMBER;
        case TrinoTypes.DOUBLE:
            return DimensionType.NUMBER;
        case TrinoTypes.DECIMAL:
            return DimensionType.NUMBER;
        case TrinoTypes.DATE:
            return DimensionType.DATE;
        case TrinoTypes.TIMESTAMP:
            return DimensionType.TIMESTAMP;
        case TrinoTypes.TIMESTAMP_TZ:
            return DimensionType.TIMESTAMP;
        default:
            return DimensionType.STRING;
    }
};

const catalogToSchema = (results: string[][][]): WarehouseCatalog => {
    const warehouseCatalog: WarehouseCatalog = createNullPrototypeRecord();
    Object.values(results).forEach((catalog) => {
        Object.values(catalog).forEach(
            ([
                table_catalog,
                table_schema,
                table_name,
                column_name,
                data_type,
            ]) => {
                const columns = ensureCatalogTable(
                    warehouseCatalog,
                    table_catalog,
                    table_schema,
                    table_name,
                );
                columns[column_name] =
                    convertDataTypeToDimensionType(data_type);
                setCatalogTimestampDomain(
                    warehouseCatalog,
                    table_catalog,
                    table_schema,
                    table_name,
                    column_name,
                    getTrinoTimestampDomain(data_type),
                );
            },
        );
    });
    return warehouseCatalog;
};

/*
    Force lowercase for Trino column names
    When using trino and snowflake, some columns can be returned uppercase
    and we can't enforce "ALTER SESSION SET QUOTED_IDENTIFIERS_IGNORE_CASE = FALSE;"
    like we do in snowflake client
*/
const normalizeColumnName = (columnName: string) => columnName.toLowerCase();

const resultHandler = (
    schema: { [key: string]: AnyType }[],
    data: AnyType[][],
) => {
    const s: string[] = schema.map((e) => e.name);
    return data.map((i) => {
        const item: { [key: string]: AnyType } = {};
        i.map((column, index) => {
            item[normalizeColumnName(s[index])] = column;
            return null;
        });
        return item;
    });
};

// CAST(double AS VARCHAR) gives scientific notation, so go through DECIMAL.
// NaN and values of 1e32 or more don't fit and become NULL.
const numberToVarcharSql = (sql: string): string =>
    `REGEXP_REPLACE(CAST(TRY_CAST(${sql} AS DECIMAL(38, 6)) AS VARCHAR), '\\.?0+$')`;

export class TrinoSqlBuilder extends WarehouseBaseSqlBuilder {
    readonly type = WarehouseTypes.TRINO;

    getAdapterType(): SupportedDbtAdapter {
        return SupportedDbtAdapter.TRINO;
    }

    // Trino never materializes a CTE — every reference re-runs its full lineage.
    supportsCteMaterialization(): boolean {
        return false;
    }

    getEscapeStringQuoteChar(): string {
        return "'";
    }

    getMetricSql(sql: string, metric: Metric): string {
        switch (metric.type) {
            case MetricType.PERCENTILE:
                return `APPROX_PERCENTILE(${sql}, ${
                    (metric.percentile ?? 50) / 100
                })`;
            case MetricType.MEDIAN:
                return `APPROX_PERCENTILE(${sql},0.5)`;
            default:
                return super.getMetricSql(sql, metric);
        }
    }

    getFloatingType(): string {
        return 'DOUBLE';
    }

    // Trino only concatenates varchar, so numeric args need a cast
    concatString(...args: string[]): string {
        const quoteChar = this.getStringQuoteChar();
        return `(${args
            .map((arg) =>
                arg.startsWith(quoteChar) ? arg : numberToVarcharSql(arg),
            )
            .join(' || ')})`;
    }

    escapeString(value: string): string {
        if (typeof value !== 'string') {
            return value;
        }

        return (
            normalizeUnicode(value)
                // Trino uses single quote doubling like PostgreSQL
                .replaceAll("'", "''")
                // Escape backslashes first (before LIKE wildcards)
                .replaceAll('\\', '\\\\')
                // Remove null bytes
                .replaceAll('\0', '')
        );
    }

    castToTimestamp(date: Date): string {
        // Trino rejects zone-suffixed strings cast to plain TIMESTAMP
        return `TIMESTAMP '${date.toISOString().slice(0, 23).replace('T', ' ')}'`;
    }

    castToDate(date: Date): string {
        return `DATE '${date.toISOString().slice(0, 10)}'`;
    }

    getIntervalSql(value: number, unit: TimeIntervalUnit): string {
        // Trino uses INTERVAL with quoted value and separate unit keyword
        const unitStr = TrinoSqlBuilder.intervalUnitsSingular[unit];
        return `INTERVAL '${value}' ${unitStr}`;
    }

    getTimestampDiffSeconds(
        startTimestampSql: string,
        endTimestampSql: string,
    ): string {
        // Trino uses date_diff function
        return `DATE_DIFF('second', ${startTimestampSql}, ${endTimestampSql})`;
    }

    getMedianSql(valueSql: string): string {
        // Trino uses APPROX_PERCENTILE for median
        return `APPROX_PERCENTILE(${valueSql}, 0.5)`;
    }
}

export class TrinoWarehouseClient extends WarehouseBaseClient<CreateTrinoCredentials> {
    connectionOptions: ConnectionOptions;

    constructor(
        credentials: CreateTrinoCredentials,
        options?: { agentSession?: boolean },
    ) {
        super(
            credentials,
            new TrinoSqlBuilder(credentials.startOfWeek),
            options,
        );
        this.connectionOptions = {
            auth: new BasicAuth(credentials.user, credentials.password),
            catalog: credentials.dbname,
            schema: credentials.schema,
            server: `${credentials.http_scheme}://${credentials.host}:${credentials.port}`,
            ...(credentials.source && { source: credentials.source }),
        };
    }

    private async getSession() {
        const client = Trino;

        let session: Trino;
        try {
            session = await client.create(this.connectionOptions);
        } catch (e: AnyType) {
            const error = new WarehouseConnectionError(getErrorMessage(e));
            error.cause = sanitizeTrinoCause(e);
            throw error;
        }

        return {
            session,
            close: async () => {
                console.info('Close trino connection');
            },
        };
    }

    async streamQuery(
        sql: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: {
            tags?: Record<string, string>;
            timezone?: string;
        },
    ): Promise<void> {
        const { session, close } = await this.getSession();
        let query: Iterator<QueryResult>;
        try {
            let alteredQuery = sql;
            if (options?.tags) {
                // tags can carry BigInt values at runtime; plain
                // JSON.stringify would throw without the app-level toJSON patch
                alteredQuery = `${alteredQuery}\n-- ${JSON.stringify(
                    options?.tags,
                    (_key, value) =>
                        typeof value === 'bigint' ? value.toString() : value,
                )}`;
            }
            if (options?.timezone) {
                console.debug(`Setting Trino timezone to ${options?.timezone}`);
                const timezoneQuery = await session.query(
                    `SET TIME ZONE '${options?.timezone}'`,
                );
                let timezoneResult: IteratorResult<QueryResult>;
                do {
                    // eslint-disable-next-line no-await-in-loop
                    timezoneResult = await timezoneQuery.next();
                    if (timezoneResult.value.error) {
                        const error = new WarehouseQueryError(
                            getErrorMessage(timezoneResult.value.error) ??
                                'Failed to set the time zone',
                        );
                        error.cause = sanitizeTrinoCause(
                            timezoneResult.value.error,
                        );
                        throw error;
                    }
                } while (!timezoneResult.done);
            }

            query = await session.query(
                options?.tags || this.agentSession
                    ? {
                          query: alteredQuery,
                          extraHeaders: {
                              [TRINO_CLIENT_TAGS_HEADER]: Object.entries(
                                  options.tags ?? {},
                              )
                                  .map(
                                      ([key, value]) =>
                                          `${sanitizeClientTag(
                                              key,
                                          )}=${sanitizeClientTag(value)}`,
                                  )
                                  .join(','),
                              ...(this.agentSession
                                  ? {
                                        'X-Trino-Extra-Credential':
                                            'agent=true',
                                        'User-Agent': AI_AGENT_APPLICATION_NAME,
                                    }
                                  : {}),
                          },
                      }
                    : alteredQuery,
            );

            let queryResult = await query.next();

            if (queryResult.value.error) {
                const error = new WarehouseQueryError(
                    getErrorMessage(queryResult.value.error) ??
                        'Unexpected error in query execution',
                );
                error.cause = sanitizeTrinoCause(queryResult.value.error);
                throw error;
            }

            const schema: {
                name: string;
                type: string;
                typeSignature: { rawType: string };
            }[] = queryResult.value.columns ?? [];
            const fields = schema.reduce<WarehouseResults['fields']>(
                (acc, column) => {
                    // The full type string carries the decimal scale that rawType drops
                    const type =
                        column.type ??
                        column.typeSignature.rawType ??
                        TrinoTypes.VARCHAR;
                    const numericKind = getTrinoNumericKind(type);
                    return {
                        ...acc,
                        [normalizeColumnName(column.name)]: {
                            type: convertDataTypeToDimensionType(type),
                            ...(numericKind ? { numericKind } : {}),
                        },
                    };
                },
                {},
            );

            // stream initial data, if available
            if (queryResult.value.data) {
                await streamCallback({
                    fields,
                    rows: resultHandler(schema, queryResult.value.data ?? []),
                });
            }
            // Using `await` in this loop ensures data chunks are fetched and processed sequentially.
            // This maintains order and data integrity.
            while (!queryResult.done) {
                // Per Trino protocol, absence of nextUri means the query is complete.
                // Some setups (like Honeydew semantic layer) return done=false with no nextUri,
                // which causes the trino-client library to return duplicate data on subsequent next() calls.
                // See: https://trino.io/docs/current/develop/client-protocol.html
                if (!queryResult.value.nextUri) {
                    // eslint-disable-next-line no-await-in-loop
                    queryResult = await query.next(); // Call .next() one more time to avoid warehouse timeouts
                    // Don't write data here - it would be duplicate. Continue to let loop exit naturally.
                    // eslint-disable-next-line no-continue
                    continue;
                }

                // eslint-disable-next-line no-await-in-loop
                queryResult = await query.next();

                // stream next chunk of data
                // eslint-disable-next-line no-await-in-loop
                await streamCallback({
                    fields,
                    rows: resultHandler(schema, queryResult.value.data ?? []),
                });
            }
        } catch (e: AnyType) {
            const error = new WarehouseQueryError(getErrorMessage(e));
            error.cause = sanitizeTrinoCause(
                e instanceof WarehouseQueryError ? e.cause : e,
            );
            throw error;
        } finally {
            await close();
        }
    }

    async getCatalog(requests: TableInfo[]): Promise<WarehouseCatalog> {
        const { session, close } = await this.getSession();
        let results: string[][][];

        try {
            results = await processPromisesInBatches(
                requests,
                DEFAULT_BATCH_SIZE,
                async (request) => {
                    let query: Iterator<QueryResult> | null = null;

                    try {
                        query = await session.query(queryTableSchema(request));
                        const result = (await query.next()).value.data ?? [];
                        return result;
                    } catch (e: AnyType) {
                        const error = new WarehouseQueryError(
                            getErrorMessage(e),
                        );
                        error.cause = sanitizeTrinoCause(e);
                        throw error;
                    } finally {
                        if (query) void close();
                    }
                },
            );
        } finally {
            await close();
        }
        return catalogToSchema(results);
    }

    private sanitizeInput(sql: string) {
        return sql.replaceAll(
            this.sqlBuilder.getStringQuoteChar(),
            this.sqlBuilder.getEscapeStringQuoteChar() +
                this.sqlBuilder.getStringQuoteChar(),
        );
    }

    async getFields(
        tableName: string,
        schema?: string,
        database?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseCatalog> {
        const query = `
            SELECT table_catalog,
                   table_schema,
                   table_name,
                   column_name, 
                   data_type
            FROM information_schema.columns
            WHERE table_name = '${this.sanitizeInput(tableName)}'
            ${
                schema
                    ? `AND table_schema = '${this.sanitizeInput(schema)}'`
                    : ''
            }
            ${
                database
                    ? `AND table_catalog = '${this.sanitizeInput(database)}'`
                    : ''
            }
        `;
        const { rows } = await this.runQuery(query, tags);

        return this.parseWarehouseCatalog(
            rows,
            convertDataTypeToDimensionType,
            getTrinoTimestampDomain,
        );
    }

    async getSchemaColumns(
        schemas: { database: string; schema: string }[],
    ): Promise<WarehouseCatalog> {
        // Each catalog has its own information_schema, so there is one query per catalog.
        const databases = [...new Set(schemas.map(({ database }) => database))];
        const rows = await Promise.all(
            databases.map(async (database) => {
                const names = schemas
                    .filter((schema) => schema.database === database)
                    .map(({ schema }) => `'${this.sanitizeInput(schema)}'`);
                const query = `
                    SELECT table_catalog, table_schema, table_name, column_name, data_type
                    FROM "${database.replaceAll('"', '""')}".information_schema.columns
                    WHERE table_schema IN (${[...new Set(names)].join(', ')})
                    ORDER BY 1, 2, 3, ordinal_position
                `;
                return (await this.runQuery(query, {})).rows;
            }),
        );
        return this.parseWarehouseCatalog(
            rows.flat(),
            convertDataTypeToDimensionType,
            getTrinoTimestampDomain,
        );
    }

    async getAllTables() {
        const databaseName = this.connectionOptions.catalog;
        const whereSql = databaseName
            ? `AND table_catalog = '${this.sanitizeInput(databaseName)}'`
            : '';
        const filterSystemTables = `AND table_schema NOT IN ('information_schema', 'pg_catalog')`;
        const query = `
            SELECT table_catalog, table_schema, table_name, table_type
            FROM information_schema.tables
            WHERE table_type IN ('BASE TABLE', 'VIEW')
                ${whereSql}
                ${filterSystemTables}
            ORDER BY 1, 2, 3
        `;
        const { rows } = await this.runQuery(query, {}, undefined);
        return rows.map((row) => ({
            database: row.table_catalog,
            schema: row.table_schema,
            table: row.table_name,
            tableType: getWarehouseTableType(row.table_type),
        }));
    }
}
