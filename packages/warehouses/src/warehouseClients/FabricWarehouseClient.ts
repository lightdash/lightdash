import {
    AnyType,
    CreateFabricCredentials,
    DimensionType,
    FabricAuthenticationType,
    getErrorMessage,
    getWarehouseTableType,
    Metric,
    MetricType,
    NotImplementedError,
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
    Connection,
    Request,
    type ConnectionConfiguration,
    type RequestError,
} from 'tedious';
import { WarehouseCatalog } from '../types';
import { normalizeUnicode } from '../utils/sql';
import WarehouseBaseClient from './WarehouseBaseClient';
import WarehouseBaseSqlBuilder from './WarehouseBaseSqlBuilder';

// Lower-cased INFORMATION_SCHEMA.COLUMNS.DATA_TYPE values
export enum FabricTypes {
    BIT = 'bit',
    SMALLINT = 'smallint',
    INT = 'int',
    BIGINT = 'bigint',
    DECIMAL = 'decimal',
    NUMERIC = 'numeric',
    FLOAT = 'float',
    REAL = 'real',
    DATE = 'date',
    TIME = 'time',
    DATETIME2 = 'datetime2',
    CHAR = 'char',
    VARCHAR = 'varchar',
    VARBINARY = 'varbinary',
    UNIQUEIDENTIFIER = 'uniqueidentifier',
}

export const convertDataTypeToDimensionType = (
    type: FabricTypes | string,
): DimensionType => {
    switch (type.toLowerCase().replace(/\(.*\)/, '')) {
        case FabricTypes.BIT:
            return DimensionType.BOOLEAN;
        case 'tinyint':
        case FabricTypes.SMALLINT:
        case FabricTypes.INT:
        case FabricTypes.BIGINT:
        case FabricTypes.DECIMAL:
        case FabricTypes.NUMERIC:
        case FabricTypes.FLOAT:
        case FabricTypes.REAL:
        case 'money':
        case 'smallmoney':
            return DimensionType.NUMBER;
        case FabricTypes.DATE:
            return DimensionType.DATE;
        case FabricTypes.DATETIME2:
        case 'datetime':
        case 'smalldatetime':
        case 'datetimeoffset':
            return DimensionType.TIMESTAMP;
        default:
            return DimensionType.STRING;
    }
};

// Only datetimeoffset carries a zone; every other temporal type is wall clock
const getFabricTimestampDomain = (
    type: string,
): TimestampDomain | undefined => {
    switch (type.toLowerCase().replace(/\(.*\)/, '')) {
        case 'datetimeoffset':
            return 'aware';
        case FabricTypes.DATETIME2:
        case 'datetime':
        case 'smalldatetime':
            return 'naive';
        default:
            return undefined;
    }
};

// The slice of tedious column metadata the client reads
export type FabricColumnMetadata = {
    colName: string;
    type: { name: string };
    scale?: number;
    dataLength?: number;
};

type FabricResultField = {
    type: DimensionType;
    numericKind?: ResultNumericKind;
};

// Driver type names; nullable columns arrive as the `*N` variants
export const convertDriverColumnToField = (
    column: FabricColumnMetadata,
): FabricResultField => {
    switch (column.type.name) {
        case 'Bit':
        case 'BitN':
            return { type: DimensionType.BOOLEAN };
        case 'TinyInt':
        case 'SmallInt':
        case 'Int':
        case 'BigInt':
        case 'IntN':
            return {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'integer' },
            };
        case 'Decimal':
        case 'DecimalN':
        case 'Numeric':
        case 'NumericN':
            return {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'decimal', scale: column.scale ?? 0 },
            };
        case 'Money':
        case 'SmallMoney':
        case 'MoneyN':
            return {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'decimal', scale: 4 },
            };
        case 'Float':
        case 'Real':
        case 'FloatN':
            return {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'float' },
            };
        case 'Date':
            return { type: DimensionType.DATE };
        case 'DateTime':
        case 'SmallDateTime':
        case 'DateTime2':
        case 'DateTimeOffset':
        case 'DateTimeN':
            return { type: DimensionType.TIMESTAMP };
        default:
            return { type: DimensionType.STRING };
    }
};

const unsupported = (feature: string) =>
    new NotImplementedError(`${feature} is not supported on Microsoft Fabric`);

export class FabricSqlBuilder extends WarehouseBaseSqlBuilder {
    readonly type = WarehouseTypes.FABRIC;

    getAdapterType(): SupportedDbtAdapter {
        return SupportedDbtAdapter.FABRIC;
    }

    getEscapeStringQuoteChar(): string {
        return "'";
    }

    getMetricSql(sql: string, metric: Metric): string {
        switch (metric.type) {
            // AVG over an integer column truncates in Transact-SQL
            case MetricType.AVERAGE:
                return `AVG(CAST(${sql} AS FLOAT))`;
            case MetricType.PERCENTILE:
                return `APPROX_PERCENTILE_CONT(${
                    (metric.percentile ?? 50) / 100
                }) WITHIN GROUP (ORDER BY ${sql})`;
            case MetricType.MEDIAN:
                return this.getMedianSql(sql);
            default:
                return super.getMetricSql(sql, metric);
        }
    }

    // PERCENTILE_CONT is window-only in Transact-SQL
    getMedianSql(valueSql: string): string {
        return `APPROX_PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${valueSql})`;
    }

    escapeString(value: string): string {
        if (typeof value !== 'string') {
            return value;
        }
        // A backslash is a plain character in Transact-SQL string literals
        return normalizeUnicode(value)
            .replaceAll("'", "''")
            .replaceAll('\0', '');
    }

    castToTimestamp(date: Date): string {
        return `CAST('${date
            .toISOString()
            .slice(0, 23)
            .replace('T', ' ')}' AS datetime2(6))`;
    }

    getIntervalSql(_value: number, _unit: TimeIntervalUnit): string {
        throw unsupported('Interval arithmetic');
    }

    getTimestampDiffSeconds(
        startTimestampSql: string,
        endTimestampSql: string,
    ): string {
        return `DATEDIFF(second, ${startTimestampSql}, ${endTimestampSql})`;
    }

    buildArray(_elements: string[]): string {
        throw unsupported('Array construction');
    }

    buildArrayAgg(_expression: string, _orderBy?: string): string {
        throw unsupported('Array aggregation');
    }
}

const DEFAULT_PORT = 1433;
const ROW_BATCH_SIZE = 1000;

const quoteIdentifier = (identifier: string) =>
    `[${identifier.replaceAll(']', ']]')}]`;

const quoteLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;

const lowerCaseKeys = (row: Record<string, AnyType>) =>
    Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key.toLowerCase(), value]),
    );

export const getFabricConnectionConfig = (
    credentials: CreateFabricCredentials,
): ConnectionConfiguration => {
    if (
        credentials.authenticationType !==
        FabricAuthenticationType.SERVICE_PRINCIPAL
    ) {
        throw new WarehouseConnectionError(
            `Unsupported Microsoft Fabric authentication type: ${credentials.authenticationType}`,
        );
    }
    return {
        server: credentials.host,
        authentication: {
            type: 'azure-active-directory-service-principal-secret',
            options: {
                tenantId: credentials.tenantId,
                clientId: credentials.clientId,
                clientSecret: credentials.clientSecret,
            },
        },
        options: {
            database: credentials.database,
            port: credentials.port || DEFAULT_PORT,
            // Fabric rejects unencrypted connections
            encrypt: true,
            trustServerCertificate: false,
            appName: 'Lightdash',
            requestTimeout: (credentials.timeoutSeconds ?? 0) * 1000,
            useUTC: true,
        },
    };
};

type TableReference = { database: string; schema: string; table: string };

export class FabricWarehouseClient extends WarehouseBaseClient<CreateFabricCredentials> {
    private readonly connectionConfig: ConnectionConfiguration;

    constructor(
        credentials: CreateFabricCredentials,
        options?: { agentSession?: boolean },
    ) {
        super(
            credentials,
            new FabricSqlBuilder(credentials.startOfWeek),
            options,
        );
        this.connectionConfig = getFabricConnectionConfig(credentials);
    }

    private async connect(): Promise<Connection> {
        const connection = new Connection(this.connectionConfig);
        return new Promise((resolve, reject) => {
            connection.connect((error) => {
                if (error) {
                    reject(
                        new WarehouseConnectionError(
                            FabricWarehouseClient.errorCauses(error)
                                .map(getErrorMessage)
                                .join(' '),
                        ),
                    );
                } else {
                    resolve(connection);
                }
            });
        });
    }

    // Login and multi-error failures arrive with an empty message and the detail nested
    private static errorCauses(error: Error): Error[] {
        if (error instanceof AggregateError && error.errors.length > 0) {
            return error.errors.flatMap(FabricWarehouseClient.errorCauses);
        }
        if (!error.message && error.cause instanceof Error) {
            return FabricWarehouseClient.errorCauses(error.cause);
        }
        return [error];
    }

    private static toQueryError(error: Error): WarehouseQueryError {
        const causes = FabricWarehouseClient.errorCauses(error);
        const { lineNumber } = causes[0] as RequestError;
        return new WarehouseQueryError(
            causes.map((cause) => cause.message).join(' '),
            lineNumber ? { lineNumber } : undefined,
        );
    }

    async streamQuery(
        sql: string,
        streamCallback: (data: WarehouseResults) => void | Promise<void>,
        options: { tags?: Record<string, string> },
    ): Promise<void> {
        const taggedSql = options?.tags
            ? `${sql}\n-- ${JSON.stringify(options.tags, (_key, value) =>
                  typeof value === 'bigint' ? value.toString() : value,
              )}`
            : sql;
        const connection = await this.connect();

        try {
            await new Promise<void>((resolve, reject) => {
                let columnNames: string[] = [];
                let fields: WarehouseResults['fields'] = {};
                let rows: Record<string, AnyType>[] = [];
                let hasEmitted = false;
                let failure: Error | undefined;
                let pending: Promise<void> = Promise.resolve();

                const flush = () => {
                    const batch = rows;
                    rows = [];
                    hasEmitted = true;
                    pending = pending.then(() =>
                        streamCallback({ fields, rows: batch }),
                    );
                    return pending;
                };

                const request = new Request(taggedSql, (error) => {
                    if (error) {
                        reject(FabricWarehouseClient.toQueryError(error));
                        return;
                    }
                    if (failure) {
                        reject(failure);
                        return;
                    }
                    // Always emit once so callers get the fields of an empty result
                    const done =
                        rows.length > 0 || !hasEmitted ? flush() : pending;
                    done.then(resolve, reject);
                });

                request.on('columnMetadata', (metadata) => {
                    // Only the first result set of a batch is returned
                    if (columnNames.length > 0) return;
                    const columns: FabricColumnMetadata[] = Array.isArray(
                        metadata,
                    )
                        ? metadata
                        : Object.values(metadata);
                    columnNames = columns.map((column) => column.colName);
                    fields = Object.fromEntries(
                        columns.map((column) => [
                            column.colName,
                            convertDriverColumnToField(column),
                        ]),
                    );
                });

                request.on('row', (columns: { value: AnyType }[]) => {
                    rows.push(
                        Object.fromEntries(
                            columns.map((column, index) => [
                                columnNames[index],
                                column.value,
                            ]),
                        ),
                    );
                    if (rows.length >= ROW_BATCH_SIZE) {
                        // Hold the socket while the consumer handles the batch
                        request.pause();
                        flush().then(
                            () => request.resume(),
                            (error: Error) => {
                                failure = error;
                                connection.cancel();
                                request.resume();
                            },
                        );
                    }
                });

                connection.execSql(request);
            });
        } finally {
            connection.close();
        }
    }

    private static getColumnsSql(database: string, where: string): string {
        return `
            SELECT TABLE_CATALOG AS table_catalog,
                   TABLE_SCHEMA AS table_schema,
                   TABLE_NAME AS table_name,
                   COLUMN_NAME AS column_name,
                   DATA_TYPE AS data_type
            FROM ${quoteIdentifier(database)}.INFORMATION_SCHEMA.COLUMNS
            WHERE ${where}
            ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
        `;
    }

    private async getColumnRows(
        database: string,
        where: string,
        tags?: Record<string, string>,
    ): Promise<Record<string, AnyType>[]> {
        const { rows } = await this.runQuery(
            FabricWarehouseClient.getColumnsSql(database, where),
            tags,
        );
        return rows.map(lowerCaseKeys);
    }

    private toCatalog(rows: Record<string, AnyType>[]): WarehouseCatalog {
        return this.parseWarehouseCatalog(
            rows,
            convertDataTypeToDimensionType,
            getFabricTimestampDomain,
        );
    }

    async getCatalog(requests: TableReference[]): Promise<WarehouseCatalog> {
        // Each warehouse or lakehouse has its own INFORMATION_SCHEMA
        const databases = [
            ...new Set(requests.map(({ database }) => database)),
        ];
        const rows = await Promise.all(
            databases.map((database) =>
                this.getColumnRows(
                    database,
                    requests
                        .filter((request) => request.database === database)
                        .map(
                            ({ schema, table }) =>
                                `(TABLE_SCHEMA = ${quoteLiteral(
                                    schema,
                                )} AND TABLE_NAME = ${quoteLiteral(table)})`,
                        )
                        .join(' OR '),
                ),
            ),
        );
        // Parsed in one pass so the timestamp-domain sidecar covers every database
        return this.toCatalog(rows.flat());
    }

    async getFields(
        tableName: string,
        schema?: string,
        database?: string,
        tags?: Record<string, string>,
    ): Promise<WarehouseCatalog> {
        return this.toCatalog(
            await this.getColumnRows(
                database ?? this.credentials.database,
                [
                    `TABLE_NAME = ${quoteLiteral(tableName)}`,
                    ...(schema
                        ? [`TABLE_SCHEMA = ${quoteLiteral(schema)}`]
                        : []),
                ].join(' AND '),
                tags,
            ),
        );
    }

    async getAllTables(_schema?: string, tags?: Record<string, string>) {
        const { rows } = await this.runQuery(
            `
            SELECT TABLE_CATALOG AS table_catalog,
                   TABLE_SCHEMA AS table_schema,
                   TABLE_NAME AS table_name,
                   TABLE_TYPE AS table_type
            FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_TYPE IN ('BASE TABLE', 'VIEW')
              AND TABLE_SCHEMA NOT IN ('INFORMATION_SCHEMA', 'sys', 'queryinsights')
            ORDER BY TABLE_CATALOG, TABLE_SCHEMA, TABLE_NAME
        `,
            tags,
        );
        return rows.map(lowerCaseKeys).map((row) => ({
            database: row.table_catalog,
            schema: row.table_schema,
            table: row.table_name,
            tableType: getWarehouseTableType(row.table_type),
        }));
    }
}
