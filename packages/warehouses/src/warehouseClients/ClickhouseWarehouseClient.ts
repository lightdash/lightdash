import {
    createClient,
    Row,
    type ClickHouseClient,
    type ClickHouseSettings,
} from '@clickhouse/client';
import {
    AnyType,
    CreateClickhouseCredentials,
    DimensionType,
    getErrorMessage,
    getWarehouseTableType,
    Metric,
    MetricType,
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
import { WarehouseCatalog } from '../types';
import {
    DEFAULT_BATCH_SIZE,
    processPromisesInBatches,
} from '../utils/processPromisesInBatches';
import { normalizeUnicode } from '../utils/sql';
import WarehouseBaseClient from './WarehouseBaseClient';
import WarehouseBaseSqlBuilder from './WarehouseBaseSqlBuilder';

// Cannot be `import` as it's not under TS root dir
const { version: LIGHTDASH_VERSION } = require('../../package.json');

export enum ClickhouseTypes {
    UINT8 = 'UInt8',
    UINT16 = 'UInt16',
    UINT32 = 'UInt32',
    UINT64 = 'UInt64',
    INT8 = 'Int8',
    INT16 = 'Int16',
    INT32 = 'Int32',
    INT64 = 'Int64',
    FLOAT32 = 'Float32',
    FLOAT64 = 'Float64',
    DECIMAL = 'Decimal',
    DECIMAL32 = 'Decimal32',
    DECIMAL64 = 'Decimal64',
    DECIMAL128 = 'Decimal128',
    DECIMAL256 = 'Decimal256',
    BOOL = 'Bool',
    STRING = 'String',
    FIXEDSTRING = 'FixedString',
    UUID = 'UUID',
    DATE = 'Date',
    DATE32 = 'Date32',
    DATETIME = 'DateTime',
    DATETIME64 = 'DateTime64',
    ENUM8 = 'Enum8',
    ENUM16 = 'Enum16',
    ARRAY = 'Array',
    TUPLE = 'Tuple',
    MAP = 'Map',
    NULLABLE = 'Nullable',
    LOWCARDINALITY = 'LowCardinality',
    IPV4 = 'IPv4',
    IPV6 = 'IPv6',
}

interface TableInfo {
    database: string;
    schema?: string;
    table: string;
}

const cleanClickhouseType = (type: ClickhouseTypes | string): string => {
    // Iteratively unwrap Nullable/LowCardinality wrappers in any nesting order
    // e.g. LowCardinality(Nullable(Int32)) -> Nullable(Int32) -> Int32
    let cleanType = type;
    let prev = '';
    while (cleanType !== prev) {
        prev = cleanType;
        cleanType = cleanType
            .replace(/^Nullable\((.+)\)$/, '$1')
            .replace(/^LowCardinality\((.+)\)$/, '$1');
    }
    // Strip all parenthesized arguments (handles Decimal(18,2), DateTime64(3,'UTC'), FixedString(N), etc.)
    return cleanType.replace(/\(.*\)$/, '');
};

// ClickHouse has no naive timestamp type: DateTime/DateTime64 store epoch
// instants and their zone is display metadata, so they are always aware.
export const getClickhouseTimestampDomain = (
    type: ClickhouseTypes | string,
): TimestampDomain | undefined => {
    switch (cleanClickhouseType(type)) {
        case ClickhouseTypes.DATETIME:
        case ClickhouseTypes.DATETIME64:
            return 'aware';
        default:
            return undefined;
    }
};

// The server names every decimal Decimal(P, S); one wider than 38 digits exceeds a DuckDB decimal
export const getClickhouseNumericKind = (
    type: ClickhouseTypes | string,
): ResultNumericKind | null => {
    const cleanType = cleanClickhouseType(type);
    switch (cleanType) {
        case ClickhouseTypes.UINT8:
        case ClickhouseTypes.UINT16:
        case ClickhouseTypes.UINT32:
        case ClickhouseTypes.UINT64:
        case ClickhouseTypes.INT8:
        case ClickhouseTypes.INT16:
        case ClickhouseTypes.INT32:
        case ClickhouseTypes.INT64:
            return { kind: 'integer' };
        case ClickhouseTypes.FLOAT32:
        case ClickhouseTypes.FLOAT64:
            return { kind: 'float' };
        case ClickhouseTypes.DECIMAL: {
            const params = type.match(/Decimal\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
            if (!params) return null;
            const [, precision, scale] = params;
            return Number(precision) <= 38
                ? { kind: 'decimal', scale: Number(scale) }
                : null;
        }
        default:
            return null;
    }
};

export const convertDataTypeToDimensionType = (
    type: ClickhouseTypes | string,
): DimensionType => {
    const cleanType = cleanClickhouseType(type);

    switch (cleanType) {
        case ClickhouseTypes.BOOL:
            return DimensionType.BOOLEAN;
        case ClickhouseTypes.UINT8:
        case ClickhouseTypes.UINT16:
        case ClickhouseTypes.UINT32:
        case ClickhouseTypes.UINT64:
        case ClickhouseTypes.INT8:
        case ClickhouseTypes.INT16:
        case ClickhouseTypes.INT32:
        case ClickhouseTypes.INT64:
        case ClickhouseTypes.FLOAT32:
        case ClickhouseTypes.FLOAT64:
        case ClickhouseTypes.DECIMAL:
        case ClickhouseTypes.DECIMAL32:
        case ClickhouseTypes.DECIMAL64:
        case ClickhouseTypes.DECIMAL128:
        case ClickhouseTypes.DECIMAL256:
            return DimensionType.NUMBER;
        case ClickhouseTypes.DATE:
        case ClickhouseTypes.DATE32:
            return DimensionType.DATE;
        case ClickhouseTypes.DATETIME:
        case ClickhouseTypes.DATETIME64:
            return DimensionType.TIMESTAMP;
        default:
            return DimensionType.STRING;
    }
};

const catalogToSchema = (
    results: Record<string, unknown>[][],
): WarehouseCatalog => {
    const warehouseCatalog: WarehouseCatalog = {};
    results.forEach((result) => {
        result.forEach((row) => {
            // Map column names from snake_case to camelCase
            // eslint-disable-next-line @typescript-eslint/naming-convention
            const {
                table_catalog: database,
                table_schema: tableSchema,
                table_name: tableName,
                column_name: columnName,
                data_type: dataType,
            } = row as Record<string, string>;

            warehouseCatalog[database] = warehouseCatalog[database] || {};
            warehouseCatalog[database][tableSchema || 'default'] =
                warehouseCatalog[database][tableSchema || 'default'] || {};
            warehouseCatalog[database][tableSchema || 'default'][tableName] =
                warehouseCatalog[database][tableSchema || 'default'][
                    tableName
                ] || {};
            warehouseCatalog[database][tableSchema || 'default'][tableName][
                columnName
            ] = convertDataTypeToDimensionType(dataType);
            setCatalogTimestampDomain(
                warehouseCatalog,
                database,
                tableSchema || 'default',
                tableName,
                columnName,
                getClickhouseTimestampDomain(dataType),
            );
        });
    });
    return warehouseCatalog;
};

export class ClickhouseSqlBuilder extends WarehouseBaseSqlBuilder {
    readonly type = WarehouseTypes.CLICKHOUSE;

    getAdapterType(): SupportedDbtAdapter {
        return SupportedDbtAdapter.CLICKHOUSE;
    }

    getMetricSql(sql: string, metric: Metric): string {
        switch (metric.type) {
            case MetricType.PERCENTILE:
                return `quantile(${(metric.percentile ?? 50) / 100})(${sql})`;
            case MetricType.MEDIAN:
                return `median(${sql})`;
            default:
                return super.getMetricSql(sql, metric);
        }
    }

    escapeString(value: string): string {
        if (typeof value !== 'string') {
            return value;
        }

        return (
            normalizeUnicode(value)
                // ClickHouse uses single quote doubling like PostgreSQL
                .replaceAll("'", "''")
                // Escape backslashes
                .replaceAll('\\', '\\\\')
                // Remove null bytes
                .replaceAll('\0', '')
        );
    }

    castToTimestamp(date: Date): string {
        // ClickHouse uses toDateTime function with ISO 8601 format
        return `toDateTime('${date.toISOString()}')`;
    }

    getIntervalSql(value: number, unit: TimeIntervalUnit): string {
        // ClickHouse uses INTERVAL with value and keyword unit (no quotes)
        const unitStr = ClickhouseSqlBuilder.intervalUnitsSingular[unit];
        return `INTERVAL ${value} ${unitStr}`;
    }

    getTimestampDiffSeconds(
        startTimestampSql: string,
        endTimestampSql: string,
    ): string {
        // ClickHouse uses dateDiff function
        return `dateDiff('second', ${startTimestampSql}, ${endTimestampSql})`;
    }

    getMedianSql(valueSql: string): string {
        // ClickHouse has a native median function
        return `median(${valueSql})`;
    }

    getNullSafeEqualJoinSql(left: string, right: string): string {
        // ClickHouse's analyzer can't determine join keys from the generic
        // `a = b OR (a IS NULL AND b IS NULL)` form in deep CTE chains; its
        // native `<=>` (isNotDistinctFrom) operator is accepted as a join key.
        return `${left} <=> ${right}`;
    }

    buildArray(elements: string[]): string {
        // ClickHouse rejects the `ARRAY[...]` form; arrays are `[...]`.
        return `[${elements.join(', ')}]`;
    }
}

const DEFAULT_MAX_OPEN_CONNECTIONS = 10;

// The client is cached per project and shared by all concurrent query jobs;
// when jobs outnumber sockets they queue and report inflated exec times.
export const getMaxOpenConnections = (maxOpenConnections?: number): number =>
    Number.isInteger(maxOpenConnections)
        ? Math.max(maxOpenConnections as number, DEFAULT_MAX_OPEN_CONNECTIONS)
        : DEFAULT_MAX_OPEN_CONNECTIONS;

export const getClickhouseUrl = ({
    host,
    port,
    secure,
}: Pick<CreateClickhouseCredentials, 'host' | 'port' | 'secure'>): string => {
    const portNumber = Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
        throw new WarehouseConnectionError(
            'ClickHouse port must be a whole number from 1 to 65535.',
        );
    }
    const invalidHostError = new WarehouseConnectionError(
        'ClickHouse host must be only a host name or IP address, with no protocol, port, path or query.',
    );
    if (typeof host !== 'string') {
        throw invalidHostError;
    }
    let url: URL;
    try {
        url = new URL(`${secure ? 'https' : 'http'}://${host}:${portNumber}`);
    } catch {
        throw invalidHostError;
    }
    if (
        url.hostname !== host.toLowerCase() ||
        url.username ||
        url.password ||
        url.pathname !== '/' ||
        url.search ||
        url.hash
    ) {
        throw invalidHostError;
    }
    return url.origin;
};

export type ClickhouseWarehouseClientOptions = {
    agentSession?: boolean;
    agentJobControls?: boolean;
    /** Upper bound of concurrent queries sharing this client; sizes the HTTP socket pool. */
    maxOpenConnections?: number;
};

export class ClickhouseWarehouseClient extends WarehouseBaseClient<CreateClickhouseCredentials> {
    client: ClickHouseClient;

    constructor(
        credentials: CreateClickhouseCredentials,
        options?: ClickhouseWarehouseClientOptions,
    ) {
        super(
            credentials,
            new ClickhouseSqlBuilder(credentials.startOfWeek),
            options,
        );

        this.client = createClient({
            url: getClickhouseUrl(credentials),
            // Sent as User-Agent prefix: lightdash/<version> clickhouse-js/<version> (...)
            application: `lightdash/${LIGHTDASH_VERSION}`,
            username: credentials.user,
            password: credentials.password,
            database: credentials.schema, // In clickhouse schema = database
            request_timeout: (credentials.timeoutSeconds || 30) * 1000,
            ...(options?.agentJobControls
                ? { clickhouse_settings: { use_query_cache: 0 as const } }
                : {}),
            max_open_connections: getMaxOpenConnections(
                options?.maxOpenConnections,
            ),
        });
    }

    async streamQuery(
        sql: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: {
            queryParams?: Record<string, AnyType>;
            tags?: Record<string, string>;
            timezone?: string;
        },
    ): Promise<void> {
        try {
            // Build clickhouse_settings with optional timezone and log_comment for query tags
            const clickhouseSettings: ClickHouseSettings = {};
            if (options?.timezone) {
                clickhouseSettings.session_timezone = options.timezone;
            }
            if (options?.tags) {
                // Use native log_comment setting - persists in system.query_log
                clickhouseSettings.log_comment = JSON.stringify(options.tags);
            }

            const resultSet = await this.client.query({
                query: sql,
                format: 'JSONCompactEachRowWithNamesAndTypes',
                query_params: options?.queryParams,
                clickhouse_settings:
                    Object.keys(clickhouseSettings).length > 0
                        ? clickhouseSettings
                        : undefined,
            });

            const columnNames: string[] = [];
            const fields: WarehouseResults['fields'] = {};

            const stream = resultSet.stream();

            // Track async callback completion to handle backpressure
            let processingPromise: Promise<void> = Promise.resolve();

            // Process rows sequentially to handle backpressure
            const processRows = async (
                rows: Row<unknown, 'JSONCompactEachRowWithNamesAndTypes'>[],
            ): Promise<void> => {
                for (let i = 0; i < rows.length; i += 1) {
                    const row: unknown[] = rows[i].json();
                    // handle first row with column names
                    if (columnNames.length === 0) {
                        row.forEach((c) => {
                            if (typeof c === 'string') {
                                columnNames.push(c);
                            } else {
                                columnNames.push(String(c));
                            }
                        });
                    } else if (Object.keys(fields).length === 0) {
                        // handle second row with column types
                        columnNames.forEach((c, index) => {
                            const rawType = String(row[index]);
                            const numericKind =
                                getClickhouseNumericKind(rawType);
                            fields[c] = {
                                type: convertDataTypeToDimensionType(rawType),
                                ...(numericKind ? { numericKind } : {}),
                            };
                        });
                        // eslint-disable-next-line no-await-in-loop
                        await streamCallback({
                            fields,
                            rows: [],
                        });
                    } else {
                        // eslint-disable-next-line no-await-in-loop
                        await streamCallback({
                            fields,
                            rows: [
                                // convert value array to object
                                columnNames.reduce<Record<string, unknown>>(
                                    (acc, c, index) => {
                                        acc[c] = row[index];
                                        return acc;
                                    },
                                    {},
                                ),
                            ],
                        });
                    }
                }
            };

            stream.on(
                'data',
                (
                    rows: Row<unknown, 'JSONCompactEachRowWithNamesAndTypes'>[],
                ) => {
                    // Pause stream to handle backpressure while processing
                    stream.pause();

                    // Chain processing to ensure sequential handling
                    processingPromise = processingPromise
                        .then(async () => {
                            await processRows(rows);
                        })
                        .finally(() => {
                            // Always resume stream, even on error
                            stream.resume();
                        });
                },
            );
            await new Promise<void>((resolve, reject) => {
                stream.on('end', () => {
                    // Wait for any pending processing to complete before resolving
                    processingPromise.then(resolve).catch(reject);
                });
                stream.on('error', reject);
            });
        } catch (e: unknown) {
            const translatedError = new WarehouseQueryError(getErrorMessage(e));
            translatedError.cause = e;
            throw translatedError;
        }
    }

    async getCatalog(requests: TableInfo[]): Promise<WarehouseCatalog> {
        let results: Record<string, unknown>[][];
        const query = `SELECT 
                            '' as "table_catalog",
                            database as "table_schema",
                            table as "table_name",
                            name as "column_name",
                            type as "data_type"
                        FROM system.columns
                        WHERE database = {databaseName: String}
                          AND table = {tableName: String}
                        ORDER BY position`;
        try {
            results = await processPromisesInBatches(
                requests,
                DEFAULT_BATCH_SIZE,
                async (request) => {
                    const { rows } = await this.runQuery(
                        query,
                        {},
                        undefined,
                        undefined,
                        {
                            databaseName: request.schema,
                            tableName: request.table,
                        },
                    );
                    return rows;
                },
            );
        } catch (e: unknown) {
            const translatedError = new WarehouseQueryError(getErrorMessage(e));
            translatedError.cause = e;
            throw translatedError;
        }

        return catalogToSchema(results);
    }

    async getTables(
        schema?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseCatalog> {
        const databaseName = schema || this.credentials.schema; // In clickhouse schema = database
        const query = `
            SELECT 
                '' as "table_catalog",
                database as "table_schema",
                name as "table_name"
            FROM system.tables
            WHERE database = {databaseName: String}
            ORDER BY database, name
        `;
        const { rows } = await this.runQuery(
            query,
            tags,
            undefined,
            undefined,
            {
                databaseName,
            },
        );
        return this.parseWarehouseCatalog(
            rows,
            convertDataTypeToDimensionType,
            getClickhouseTimestampDomain,
        );
    }

    async getFields(
        tableName: string,
        schema?: string,
        database?: string, // always empty string in clickhouse
        tags?: Record<string, string>,
    ): Promise<WarehouseCatalog> {
        const dbName = schema || this.credentials.schema; // In clickhouse schema = database
        const query = `
            SELECT 
                '' as "table_catalog",
                database as "table_schema",
                table as "table_name",
                name as "column_name",
                type as "data_type"
            FROM system.columns
            WHERE database = {databaseName: String}
              AND table = {tableName: String}
            ORDER BY position
        `;
        const { rows } = await this.runQuery(
            query,
            tags,
            undefined,
            undefined,
            {
                databaseName: dbName,
                tableName,
            },
        );
        return this.parseWarehouseCatalog(
            rows,
            convertDataTypeToDimensionType,
            getClickhouseTimestampDomain,
        );
    }

    async getSchemaColumns(
        schemas: { database: string; schema: string }[],
    ): Promise<WarehouseCatalog> {
        if (schemas.length === 0) return {};
        // In clickhouse schema = database
        const query = `
            SELECT 
                '' as "table_catalog",
                database as "table_schema",
                table as "table_name",
                name as "column_name",
                type as "data_type"
            FROM system.columns
            WHERE database IN {databaseNames: Array(String)}
            ORDER BY database, table, position
        `;
        const { rows } = await this.runQuery(query, {}, undefined, undefined, {
            databaseNames: [...new Set(schemas.map(({ schema }) => schema))],
        });
        return this.parseWarehouseCatalog(
            rows,
            convertDataTypeToDimensionType,
            getClickhouseTimestampDomain,
        );
    }

    async getAllTables() {
        // In clickhouse schema = database; list every non-system database
        const query = `
            SELECT 
                '' as "table_catalog",
                database as "table_schema",
                name as "table_name",
                engine as "table_type"
            FROM system.tables
            WHERE database NOT IN ('system', 'information_schema', 'INFORMATION_SCHEMA')
            ORDER BY database, name
        `;
        const { rows } = await this.runQuery(query, {}, undefined);
        return rows.map((row) => ({
            database: row.table_catalog,
            schema: row.table_schema || 'default',
            table: row.table_name,
            tableType: getWarehouseTableType(row.table_type),
        }));
    }

    async test(): Promise<void> {
        try {
            await this.client.query({
                query: 'SELECT 1 as test',
                format: 'JSON',
            });
        } catch (e: unknown) {
            const translatedError = new WarehouseConnectionError(
                getErrorMessage(e),
            );
            translatedError.cause = e;
            throw translatedError;
        }
    }
}
