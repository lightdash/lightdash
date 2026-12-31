import {
    CreateFabricCredentials,
    DimensionType,
    FabricAuthenticationType,
    getCatalogTimestampDomain,
    MetricType,
    SupportedDbtAdapter,
    TimeIntervalUnit,
    WarehouseConnectionError,
    WarehouseQueryError,
    WarehouseTypes,
    type Metric,
    type WarehouseResults,
} from '@lightdash/common';
import { EventEmitter } from 'events';
import { warehouseClientFromCredentials } from '../warehouseClientFromCredentials';
import { warehouseSqlBuilderFromType } from '../warehouseSqlBuilderFromType';
import {
    convertDataTypeToDimensionType,
    convertDriverColumnToField,
    FabricSqlBuilder,
    FabricWarehouseClient,
    getFabricConnectionConfig,
} from './FabricWarehouseClient';

type FakeColumn = { colName: string; type: { name: string }; scale?: number };
type FakeResult = {
    columns: FakeColumn[];
    rows: unknown[][];
    error?: Error & { lineNumber?: number };
};

// What the fake driver saw and what it should answer with
const driver = vi.hoisted(() => ({
    configs: [] as unknown[],
    sql: [] as string[],
    connectError: undefined as Error | undefined,
    results: [] as unknown[],
    closed: 0,
    cancelled: 0,
    paused: 0,
}));

vi.mock('tedious', async () => {
    const { EventEmitter: Emitter } = await import('events');

    class Request extends Emitter {
        isPaused = false;

        private readonly resumeListeners: (() => void)[] = [];

        constructor(
            readonly sql: string,
            readonly callback: (error?: Error) => void,
        ) {
            super();
        }

        pause() {
            this.isPaused = true;
            driver.paused += 1;
        }

        resume() {
            this.isPaused = false;
            this.resumeListeners.splice(0).forEach((listener) => listener());
        }

        waitUntilResumed() {
            return this.isPaused
                ? new Promise<void>((resolve) => {
                      this.resumeListeners.push(resolve);
                  })
                : Promise.resolve();
        }
    }

    class Connection {
        private isCancelled = false;

        constructor(config: unknown) {
            driver.configs.push(config);
        }

        connect(callback: (error?: Error) => void) {
            callback(driver.connectError);
        }

        cancel() {
            this.isCancelled = true;
            driver.cancelled += 1;
        }

        close() {
            driver.closed += 1;
        }

        async execSql(request: Request) {
            driver.sql.push(request.sql);
            const result = driver.results.shift() as FakeResult;
            if (result.error) {
                request.callback(result.error);
                return;
            }
            request.emit('columnMetadata', result.columns);
            for (const row of result.rows) {
                if (this.isCancelled) break;
                request.emit(
                    'row',
                    row.map((value) => ({ value })),
                );
                // eslint-disable-next-line no-await-in-loop
                await request.waitUntilResumed();
            }
            request.callback();
        }
    }

    return { Connection, Request };
});

const credentials: CreateFabricCredentials = {
    type: WarehouseTypes.FABRIC,
    host: 'abc123.datawarehouse.fabric.microsoft.com',
    port: 1433,
    database: 'jaffle',
    schema: 'dbo',
    authenticationType: FabricAuthenticationType.SERVICE_PRINCIPAL,
    tenantId: 'tenant-id',
    clientId: 'client-id',
    clientSecret: 'client-secret',
};

const columns: FakeColumn[] = [
    { colName: 'status', type: { name: 'VarChar' } },
    { colName: 'order_count', type: { name: 'IntN' } },
    { colName: 'amount', type: { name: 'DecimalN' }, scale: 2 },
    { colName: 'is_completed', type: { name: 'BitN' } },
    { colName: 'created', type: { name: 'DateTime2' } },
    { colName: 'order_date', type: { name: 'Date' } },
];

const collect = async (
    client: FabricWarehouseClient,
    sql = 'SELECT 1',
    tags?: Record<string, string>,
) => {
    const batches: WarehouseResults[] = [];
    await client.streamQuery(
        sql,
        (data) => {
            batches.push(data);
        },
        { tags },
    );
    return batches;
};

beforeEach(() => {
    driver.configs = [];
    driver.sql = [];
    driver.connectError = undefined;
    driver.results = [];
    driver.closed = 0;
    driver.cancelled = 0;
    driver.paused = 0;
});

describe('getFabricConnectionConfig', () => {
    it('authenticates as a service principal over an encrypted connection', () => {
        expect(getFabricConnectionConfig(credentials)).toEqual({
            server: 'abc123.datawarehouse.fabric.microsoft.com',
            authentication: {
                type: 'azure-active-directory-service-principal-secret',
                options: {
                    tenantId: 'tenant-id',
                    clientId: 'client-id',
                    clientSecret: 'client-secret',
                },
            },
            options: expect.objectContaining({
                database: 'jaffle',
                port: 1433,
                encrypt: true,
                trustServerCertificate: false,
                requestTimeout: 0,
            }),
        });
    });

    it('applies the configured query timeout in milliseconds', () => {
        const config = getFabricConnectionConfig({
            ...credentials,
            timeoutSeconds: 300,
        });
        expect(config.options?.requestTimeout).toBe(300_000);
    });

    it('rejects an authentication type the client cannot use', () => {
        expect(() =>
            getFabricConnectionConfig({
                ...credentials,
                authenticationType: 'sql_password' as FabricAuthenticationType,
            }),
        ).toThrow(WarehouseConnectionError);
    });
});

describe('FabricWarehouseClient', () => {
    it('is what the factories build for Fabric', () => {
        expect(warehouseClientFromCredentials(credentials)).toBeInstanceOf(
            FabricWarehouseClient,
        );
        expect(
            warehouseSqlBuilderFromType(SupportedDbtAdapter.FABRIC),
        ).toBeInstanceOf(FabricSqlBuilder);
    });

    it('streams rows with typed fields and closes the connection', async () => {
        const created = new Date('2024-03-01T10:00:00.000Z');
        const orderDate = new Date('2024-03-01T00:00:00.000Z');
        driver.results.push({
            columns,
            rows: [['completed', 3, 12.5, true, created, orderDate]],
        });

        const batches = await collect(new FabricWarehouseClient(credentials));

        expect(batches).toEqual([
            {
                fields: {
                    status: { type: DimensionType.STRING },
                    order_count: {
                        type: DimensionType.NUMBER,
                        numericKind: { kind: 'integer' },
                    },
                    amount: {
                        type: DimensionType.NUMBER,
                        numericKind: { kind: 'decimal', scale: 2 },
                    },
                    is_completed: { type: DimensionType.BOOLEAN },
                    created: { type: DimensionType.TIMESTAMP },
                    order_date: { type: DimensionType.DATE },
                },
                rows: [
                    {
                        status: 'completed',
                        order_count: 3,
                        amount: 12.5,
                        is_completed: true,
                        created,
                        order_date: orderDate,
                    },
                ],
            },
        ]);
        expect(driver.closed).toBe(1);
    });

    it('still reports the fields of an empty result', async () => {
        driver.results.push({ columns, rows: [] });

        const batches = await collect(new FabricWarehouseClient(credentials));

        expect(batches).toHaveLength(1);
        expect(batches[0].rows).toEqual([]);
        expect(Object.keys(batches[0].fields)).toEqual(
            columns.map((column) => column.colName),
        );
    });

    it('pauses the driver while each batch of rows is handled', async () => {
        driver.results.push({
            columns: [{ colName: 'n', type: { name: 'Int' } }],
            rows: Array.from({ length: 2500 }, (_, n) => [n]),
        });

        const batches = await collect(new FabricWarehouseClient(credentials));

        expect(batches.map((batch) => batch.rows.length)).toEqual([
            1000, 1000, 500,
        ]);
        expect(batches[2].rows[499]).toEqual({ n: 2499 });
        expect(driver.paused).toBe(2);
    });

    it('cancels the query when the row consumer fails', async () => {
        driver.results.push({
            columns: [{ colName: 'n', type: { name: 'Int' } }],
            rows: Array.from({ length: 2500 }, (_, n) => [n]),
        });
        const client = new FabricWarehouseClient(credentials);

        await expect(
            client.streamQuery(
                'SELECT n FROM numbers',
                () => {
                    throw new Error('upload failed');
                },
                {},
            ),
        ).rejects.toThrow('upload failed');
        expect(driver.cancelled).toBe(1);
        expect(driver.closed).toBe(1);
    });

    it('appends query tags as a trailing comment', async () => {
        driver.results.push({ columns, rows: [] });

        await collect(new FabricWarehouseClient(credentials), 'SELECT 1', {
            project_uuid: 'abc',
        });

        expect(driver.sql).toEqual(['SELECT 1\n-- {"project_uuid":"abc"}']);
    });

    it('reports a failed login as a connection error', async () => {
        driver.connectError = new Error('Login failed for user');

        await expect(
            collect(new FabricWarehouseClient(credentials)),
        ).rejects.toThrow(WarehouseConnectionError);
        expect(driver.closed).toBe(0);
    });

    it('reports a failed query with its line number and closes the connection', async () => {
        driver.results.push({
            columns: [],
            rows: [],
            error: Object.assign(new Error("Invalid object name 'missing'."), {
                lineNumber: 4,
            }),
        });

        const error = await collect(
            new FabricWarehouseClient(credentials),
        ).catch((e) => e);

        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect(error.message).toBe("Invalid object name 'missing'.");
        expect(error.data).toEqual({ lineNumber: 4 });
        expect(driver.closed).toBe(1);
    });

    it('reports every message when the server returns several errors', async () => {
        driver.results.push({
            columns: [],
            rows: [],
            error: new AggregateError([
                Object.assign(new Error("Incorrect syntax near 'LIMIT'."), {
                    lineNumber: 3,
                }),
                new Error('Invalid usage of the option NEXT.'),
            ]),
        });

        const error = await collect(
            new FabricWarehouseClient(credentials),
        ).catch((e) => e);

        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect(error.message).toBe(
            "Incorrect syntax near 'LIMIT'. Invalid usage of the option NEXT.",
        );
        expect(error.data).toEqual({ lineNumber: 3 });
    });

    it('reports why the login failed when the driver nests the reasons', async () => {
        driver.connectError = new AggregateError([
            new Error('Security token could not be authenticated.'),
            new Error('Invalid client secret provided.'),
        ]);

        const error = await collect(
            new FabricWarehouseClient(credentials),
        ).catch((e) => e);

        expect(error).toBeInstanceOf(WarehouseConnectionError);
        expect(error.message).toBe(
            'Security token could not be authenticated. Invalid client secret provided.',
        );
    });

    describe('catalog', () => {
        const columnRows = [
            ['jaffle', 'dbo', 'orders', 'status', 'varchar'],
            ['jaffle', 'dbo', 'orders', 'amount', 'decimal'],
            ['jaffle', 'dbo', 'orders', 'created', 'datetime2'],
            ['jaffle', 'dbo', 'orders', 'is_completed', 'bit'],
        ];
        // Fabric's default collation is case sensitive and keeps alias casing
        const catalogColumns = [
            'table_catalog',
            'table_schema',
            'table_name',
            'column_name',
            'data_type',
        ].map((colName) => ({ colName, type: { name: 'NVarChar' } }));

        it('reads column types from each database INFORMATION_SCHEMA', async () => {
            driver.results.push({ columns: catalogColumns, rows: columnRows });
            driver.results.push({
                columns: catalogColumns,
                rows: [
                    ['lake', 'dbo', 'events', 'id', 'bigint'],
                    ['lake', 'dbo', 'events', 'occurred_at', 'datetime2'],
                ],
            });

            const catalog = await new FabricWarehouseClient(
                credentials,
            ).getCatalog([
                { database: 'jaffle', schema: 'dbo', table: 'orders' },
                { database: 'jaffle', schema: 'dbo', table: "o'brien" },
                { database: 'lake', schema: 'dbo', table: 'events' },
            ]);

            expect(catalog).toMatchObject({
                jaffle: {
                    dbo: {
                        orders: {
                            status: DimensionType.STRING,
                            amount: DimensionType.NUMBER,
                            created: DimensionType.TIMESTAMP,
                            is_completed: DimensionType.BOOLEAN,
                        },
                    },
                },
                lake: {
                    dbo: {
                        events: {
                            id: DimensionType.NUMBER,
                            occurred_at: DimensionType.TIMESTAMP,
                        },
                    },
                },
            });
            // The domain of a column in the second database must survive the merge
            expect(
                getCatalogTimestampDomain(
                    catalog,
                    'lake',
                    'dbo',
                    'events',
                    'occurred_at',
                ),
            ).toBe('naive');
            expect(
                getCatalogTimestampDomain(
                    catalog,
                    'jaffle',
                    'dbo',
                    'orders',
                    'created',
                ),
            ).toBe('naive');
            expect(driver.sql[0]).toContain(
                'FROM [jaffle].INFORMATION_SCHEMA.COLUMNS',
            );
            expect(driver.sql[0]).toContain(
                "(TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'orders') OR (TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'o''brien')",
            );
            expect(driver.sql[1]).toContain(
                'FROM [lake].INFORMATION_SCHEMA.COLUMNS',
            );
        });

        it('getFields defaults to the connection database', async () => {
            driver.results.push({ columns: catalogColumns, rows: columnRows });

            const catalog = await new FabricWarehouseClient(
                credentials,
            ).getFields('orders', 'dbo');

            expect(Object.keys(catalog.jaffle.dbo.orders)).toEqual([
                'status',
                'amount',
                'created',
                'is_completed',
            ]);
            expect(driver.sql[0]).toContain(
                'FROM [jaffle].INFORMATION_SCHEMA.COLUMNS',
            );
            expect(driver.sql[0]).toContain(
                "TABLE_NAME = 'orders' AND TABLE_SCHEMA = 'dbo'",
            );
        });

        it('lists tables and views outside the system schemas', async () => {
            driver.results.push({
                columns: [
                    'table_catalog',
                    'table_schema',
                    'table_name',
                    'table_type',
                ].map((colName) => ({ colName, type: { name: 'NVarChar' } })),
                rows: [
                    ['jaffle', 'dbo', 'orders', 'BASE TABLE'],
                    ['jaffle', 'dbo', 'orders_view', 'VIEW'],
                ],
            });

            const tables = await new FabricWarehouseClient(
                credentials,
            ).getAllTables();

            expect(tables).toEqual([
                expect.objectContaining({
                    database: 'jaffle',
                    schema: 'dbo',
                    table: 'orders',
                }),
                expect.objectContaining({ table: 'orders_view' }),
            ]);
            expect(tables[0].tableType).not.toEqual(tables[1].tableType);
            expect(driver.sql[0]).toContain(
                "TABLE_SCHEMA NOT IN ('INFORMATION_SCHEMA', 'sys', 'queryinsights')",
            );
        });
    });
});

describe('type mapping', () => {
    it.each([
        ['bit', DimensionType.BOOLEAN],
        ['int', DimensionType.NUMBER],
        ['bigint', DimensionType.NUMBER],
        ['decimal(18,2)', DimensionType.NUMBER],
        ['float', DimensionType.NUMBER],
        ['date', DimensionType.DATE],
        ['datetime2', DimensionType.TIMESTAMP],
        ['DATETIME2(6)', DimensionType.TIMESTAMP],
        ['time', DimensionType.STRING],
        ['varchar', DimensionType.STRING],
        ['uniqueidentifier', DimensionType.STRING],
        ['varbinary', DimensionType.STRING],
    ])('catalog type %s is a %s dimension', (type, expected) => {
        expect(convertDataTypeToDimensionType(type)).toBe(expected);
    });

    it.each([
        ['FloatN', { kind: 'float' }],
        ['BigInt', { kind: 'integer' }],
        ['MoneyN', { kind: 'decimal', scale: 4 }],
    ])('driver type %s reports its numeric kind', (name, numericKind) => {
        expect(
            convertDriverColumnToField({ colName: 'x', type: { name } }),
        ).toEqual({ type: DimensionType.NUMBER, numericKind });
    });

    it('unknown driver types fall back to string', () => {
        expect(
            convertDriverColumnToField({
                colName: 'x',
                type: { name: 'UniqueIdentifier' },
            }),
        ).toEqual({ type: DimensionType.STRING });
    });
});

describe('FabricSqlBuilder', () => {
    const builder = new FabricSqlBuilder();
    const metric = (type: MetricType, percentile?: number) =>
        ({ type, percentile }) as Metric;

    it('identifies as the fabric adapter', () => {
        expect(builder.getAdapterType()).toBe(SupportedDbtAdapter.FABRIC);
    });

    it('quotes identifiers with double quotes and strings with single quotes', () => {
        expect(builder.getFieldQuoteChar()).toBe('"');
        expect(builder.getStringQuoteChar()).toBe("'");
        expect(builder.getEscapeStringQuoteChar()).toBe("'");
    });

    it('doubles single quotes and leaves backslashes alone', () => {
        expect(builder.escapeString("O'Brien")).toBe("O''Brien");
        expect(builder.escapeString('C:\\temp')).toBe('C:\\temp');
        expect(builder.escapeString("a\0b' OR 1=1 --")).toBe("ab'' OR 1=1 --");
    });

    it('uses the approximate percentile aggregate, since PERCENTILE_CONT is window-only', () => {
        expect(builder.getMetricSql('amount', metric(MetricType.MEDIAN))).toBe(
            'APPROX_PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY amount)',
        );
        expect(
            builder.getMetricSql('amount', metric(MetricType.PERCENTILE, 90)),
        ).toBe('APPROX_PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY amount)');
        expect(builder.getMetricSql('amount', metric(MetricType.AVERAGE))).toBe(
            'AVG(CAST(amount AS FLOAT))',
        );
        expect(builder.getMetricSql('amount', metric(MetricType.SUM))).toBe(
            'SUM(amount)',
        );
    });

    it('casts timestamps to datetime2 without a zone suffix', () => {
        const date = new Date('2024-03-01T10:20:30.456Z');
        expect(builder.castToTimestamp(date)).toBe(
            "CAST('2024-03-01 10:20:30.456' AS datetime2(6))",
        );
        expect(builder.castToDate(date)).toBe("CAST('2024-03-01' AS DATE)");
    });

    it('diffs timestamps with DATEDIFF', () => {
        expect(builder.getTimestampDiffSeconds('a', 'b')).toBe(
            'DATEDIFF(second, a, b)',
        );
    });

    it('fails loudly on constructs Transact-SQL cannot express', () => {
        expect(() => builder.getIntervalSql(1, TimeIntervalUnit.DAY)).toThrow(
            'not supported on Microsoft Fabric',
        );
        expect(() => builder.buildArray(['1'])).toThrow(
            'not supported on Microsoft Fabric',
        );
        expect(() => builder.buildArrayAgg('x')).toThrow(
            'not supported on Microsoft Fabric',
        );
    });

    it('carries the configured start of week', () => {
        expect(new FabricSqlBuilder(6).getStartOfWeek()).toBe(6);
    });
});
