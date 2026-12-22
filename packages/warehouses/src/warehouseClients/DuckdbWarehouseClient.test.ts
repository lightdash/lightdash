import {
    DimensionType,
    DuckdbConnectionType,
    DucklakeCatalogType,
    DucklakeDataPathType,
    ParameterError,
    QueryExecutionContext,
    WarehouseQueryError,
    WarehouseTypes,
    WeekDay,
    type CreateDuckdbDucklakeCredentials,
} from '@lightdash/common';
import { createHash } from 'crypto';
import fs from 'fs/promises';
import type { Mock } from 'vitest';
import { AnalyticsQueryCancelledError } from './AnalyticsQueryError';
import {
    DuckdbWarehouseClient,
    mapFieldTypeFromTypeId,
    type DuckdbParquetSource,
    type DuckdbS3Credentials,
} from './DuckdbWarehouseClient';
import { ducklakeKillSwitch } from './ducklakeKillSwitch';
import * as MotherduckInstanceCache from './MotherduckInstanceCache';

const CANARY_FILE_READ_SQL =
    "SELECT * FROM read_text('/tmp/lightdash-canary/../canary.txt')";

const createInstanceMock = vi.fn();

const duckdbS3Credentials = {
    type: 'duckdb_s3',
    s3Config: {
        endpoint: 'localhost:9000',
        region: 'us-east-1',
        forcePathStyle: true,
        useSsl: false,
    },
} satisfies DuckdbS3Credentials;

// Must provide DuckDBTypeId since mapFieldTypeFromTypeId references it at runtime
const DUCKDB_TYPE_IDS = {
    BOOLEAN: 1,
    TINYINT: 2,
    SMALLINT: 3,
    INTEGER: 4,
    BIGINT: 5,
    UTINYINT: 6,
    USMALLINT: 7,
    UINTEGER: 8,
    UBIGINT: 9,
    FLOAT: 10,
    DOUBLE: 11,
    TIMESTAMP: 12,
    DATE: 13,
    TIME: 14,
    DECIMAL: 19,
    HUGEINT: 25,
    TIMESTAMP_S: 27,
    TIMESTAMP_MS: 28,
    TIMESTAMP_NS: 29,
    TIMESTAMP_TZ: 31,
    TIME_TZ: 32,
    UHUGEINT: 49,
    // Not referenced in switch — used to test default→STRING
    VARCHAR: 17,
    BLOB: 18,
} as const;

vi.mock('@duckdb/node-api', () => ({
    DuckDBTypeId: {
        BOOLEAN: 1,
        TINYINT: 2,
        SMALLINT: 3,
        INTEGER: 4,
        BIGINT: 5,
        UTINYINT: 6,
        USMALLINT: 7,
        UINTEGER: 8,
        UBIGINT: 9,
        FLOAT: 10,
        DOUBLE: 11,
        TIMESTAMP: 12,
        DATE: 13,
        TIME: 14,
        DECIMAL: 19,
        HUGEINT: 25,
        TIMESTAMP_S: 27,
        TIMESTAMP_MS: 28,
        TIMESTAMP_NS: 29,
        TIMESTAMP_TZ: 31,
        TIME_TZ: 32,
        UHUGEINT: 49,
    },
    DuckDBInstance: {
        create: (...args: unknown[]) => createInstanceMock(...args),
    },
    version: () => 'v1.5.2',
}));

const getMockStreamResult = (
    chunks: Record<string, unknown>[][],
    columnTypeIds: number[],
) => {
    const columnNames = Object.keys(chunks[0]?.[0] || {});
    return {
        columnCount: columnNames.length,
        columnNames: () => columnNames,
        columnType: (i: number) => ({ typeId: columnTypeIds[i] ?? 0 }),
        // eslint-disable-next-line object-shorthand, func-names, no-restricted-syntax
        yieldRowObjectJson: async function* () {
            // eslint-disable-next-line no-restricted-syntax
            for (const chunk of chunks) {
                yield chunk;
            }
        },
    };
};

const createMockExtractStatements = (
    overrides?: Partial<{
        count: number;
        statementType: number;
    }>,
) =>
    vi.fn(async () => ({
        count: overrides?.count ?? 1,
        prepare: async () => ({
            statementType: overrides?.statementType ?? 1, // SELECT
            destroySync: vi.fn(),
        }),
    }));

const IN_MEMORY_INSTANCE_OPTIONS = { allow_persistent_secrets: 'false' };

// Every validated statement is parsed first; this is a well-formed parse tree
const PARSED_SQL_RESULT = {
    getRowObjects: async () => [
        {
            ast: '{"error":false,"statements":[{}]}',
            plan: '{"error":false,"plans":[{}]}',
            explain_value: 'PROJECTION',
        },
    ],
};

const parsedSqlResultWithNode = (node: Record<string, unknown>) => ({
    getRowObjects: async () => [
        {
            ast: JSON.stringify({ error: false, statements: [node] }),
        },
    ],
});

const createMockConnection = (
    streamMock: Mock,
    runMock: Mock = vi.fn(),
    opts?: {
        extractStatements?: Mock;
        interrupt?: Mock;
        getTableNames?: Mock;
    },
) => ({
    connect: async () => ({
        // Unstubbed statements get a well-formed parse tree
        run: async (...args: Parameters<Mock>) =>
            (await runMock(...args)) ?? PARSED_SQL_RESULT,
        getTableNames: opts?.getTableNames ?? vi.fn(() => []),
        stream: streamMock,
        extractStatements:
            opts?.extractStatements ?? createMockExtractStatements(),
        interrupt: opts?.interrupt ?? vi.fn(),
        closeSync: vi.fn(),
        disconnectSync: vi.fn(),
    }),
    closeSync: vi.fn(),
});

describe('internal Parquet projects', () => {
    const scope =
        'https://storage.googleapis.com/example/events/compacted/org_id=org-a/';
    const url = `${scope}stream=query_events/dt=2026-09-07/part.parquet`;
    const source = (): DuckdbParquetSource => ({
        scope,
        httpAuth: { bearerToken: 'test-token' },
        tables: [{ name: 'query_events', urls: [url] }],
    });
    let run: Mock;
    beforeEach(() => {
        vi.clearAllMocks();
        run = vi.fn();
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(
                vi.fn(async () => getMockStreamResult([[{ count: 2 }]], [5])),
                run,
            ),
        );
    });

    it('queues a third analytics session before allocating its instance or resolving its source', async () => {
        const releases = new Map<number, () => void>();
        const resolveSource = vi.fn(async () => source());
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource,
        });
        const callback = vi.fn(
            async (id: number) =>
                new Promise<void>((resolve) => {
                    releases.set(id, resolve);
                }),
        );
        const first = client['withEphemeralQuerySession'](() => callback(1));
        const second = client['withEphemeralQuerySession'](() => callback(2));
        const third = client['withEphemeralQuerySession'](() => callback(3));
        await vi.waitFor(() => expect(callback).toHaveBeenCalledTimes(2));
        expect(createInstanceMock).toHaveBeenCalledTimes(2);
        expect(resolveSource).toHaveBeenCalledTimes(2);
        releases.get(1)!();
        await first;
        await vi.waitFor(() => expect(callback).toHaveBeenCalledTimes(3));
        releases.get(2)!();
        releases.get(3)!();
        await Promise.all([second, third]);
    });

    it('skips a query cancelled while waiting and lets the next query take its slot', async () => {
        const resolveSource = vi.fn(async () => source());
        const logger = { info: vi.fn() };
        const client = new DuckdbWarehouseClient(
            { type: 'duckdb_parquet', resolveSource },
            { logger },
        );
        const releaseActive = Promise.withResolvers<void>();
        const activeCallback = vi.fn(() => releaseActive.promise);
        const active = [
            client['withEphemeralQuerySession'](activeCallback),
            client['withEphemeralQuerySession'](activeCallback),
        ];
        let cancelled = false;
        const isQueuedQueryCancelled = vi.fn(async () => cancelled);
        const staleRows = vi.fn();
        const stale = client['withEphemeralQuerySession'](
            staleRows,
            undefined,
            isQueuedQueryCancelled,
        );
        const currentRows = vi.fn(async () => {});
        const current = client['withEphemeralQuerySession'](currentRows);
        try {
            expect(isQueuedQueryCancelled).not.toHaveBeenCalled();
            cancelled = true;
        } finally {
            releaseActive.resolve();
        }
        await expect(stale).rejects.toBeInstanceOf(
            AnalyticsQueryCancelledError,
        );
        await Promise.all([...active, current]);

        expect(isQueuedQueryCancelled).toHaveBeenCalledOnce();
        expect(createInstanceMock).toHaveBeenCalledTimes(3);
        expect(resolveSource).toHaveBeenCalledTimes(3);
        expect(staleRows).not.toHaveBeenCalled();
        expect(currentRows).toHaveBeenCalledOnce();
        expect(logger.info).toHaveBeenCalledWith(
            'DuckDB Parquet skipped cancelled query',
            {
                budgetWaitMs: expect.any(Number),
                cancellationCheckMs: expect.any(Number),
            },
        );
        expect(logger.info).toHaveBeenCalledWith(
            expect.stringContaining('DuckDB ephemeral query session complete:'),
            expect.objectContaining({
                budgetWaitMs: expect.any(Number),
                mkdtempMs: expect.any(Number),
                cleanupMs: expect.any(Number),
            }),
        );
    });

    it('releases capacity when instance creation or connection fails', async () => {
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => source(),
        });
        createInstanceMock.mockRejectedValueOnce(new Error('create failed'));
        await expect(
            client['withEphemeralQuerySession'](async () => {}),
        ).rejects.toThrow('create failed');
        const instance = createMockConnection(vi.fn(), run);
        instance.connect = vi
            .fn()
            .mockRejectedValueOnce(new Error('connect failed'));
        createInstanceMock.mockResolvedValueOnce(instance);
        await expect(
            client['withEphemeralQuerySession'](async () => {}),
        ).rejects.toThrow('connect failed');
        expect(instance.closeSync).toHaveBeenCalledOnce();
        await expect(
            client['withEphemeralQuerySession'](async () => 42),
        ).resolves.toBe(42);
    });

    it('keeps the primary error and releases capacity after close and directory cleanup failures', async () => {
        const instance = createMockConnection(vi.fn(), run);
        const connection = await instance.connect();
        connection.closeSync.mockImplementation(() => {
            throw new Error('close failed');
        });
        instance.connect = vi.fn(async () => connection);
        createInstanceMock.mockResolvedValueOnce(instance);
        const remove = fs.rm.bind(fs);
        const rm = vi
            .spyOn(fs, 'rm')
            .mockRejectedValueOnce(new Error('cleanup failed'));
        const logger = { info: vi.fn(), warn: vi.fn() };
        const client = new DuckdbWarehouseClient(
            { type: 'duckdb_parquet', resolveSource: async () => source() },
            { logger },
        );
        try {
            await expect(
                client['withEphemeralQuerySession'](async () => {
                    throw new Error('query failed');
                }),
            ).rejects.toThrow('query failed');
            expect(connection.disconnectSync).toHaveBeenCalledOnce();
            expect(instance.closeSync).toHaveBeenCalledOnce();
            expect(rm).toHaveBeenCalledOnce();
            expect(logger.warn).toHaveBeenCalledWith(
                'DuckDB query cleanup failed',
            );
            await expect(
                client['withEphemeralQuerySession'](async () => 42),
            ).resolves.toBe(42);
        } finally {
            const failedDirectory = rm.mock.calls[0]?.[0];
            rm.mockRestore();
            if (failedDirectory)
                await remove(failedDirectory, { recursive: true, force: true });
        }
    });

    it('holds capacity through asynchronous directory cleanup', async () => {
        const remove = fs.rm.bind(fs);
        let finishCleanup!: () => void;
        const cleaning = new Promise<void>((resolve) => {
            finishCleanup = resolve;
        });
        const rm = vi
            .spyOn(fs, 'rm')
            .mockImplementationOnce(async (...args) => {
                await cleaning;
                await remove(...args);
            });
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => source(),
        });
        let finishSecond!: () => void;
        const first = client['withEphemeralQuerySession'](async () => 1);
        const second = client['withEphemeralQuerySession'](
            async () =>
                new Promise<void>((resolve) => {
                    finishSecond = resolve;
                }),
        );
        await vi.waitFor(() => expect(rm).toHaveBeenCalledOnce());
        const thirdCallback = vi.fn(async () => 3);
        const third = client['withEphemeralQuerySession'](thirdCallback);
        await new Promise<void>((resolve) => {
            setImmediate(resolve);
        });
        expect(thirdCallback).not.toHaveBeenCalled();
        finishCleanup();
        await first;
        await expect(third).resolves.toBe(3);
        finishSecond();
        await second;
        rm.mockRestore();
    });

    it('interrupts active queries after 120 seconds, leaves queued queries untimed, and releases capacity', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const interrupts: Mock[] = [];
        let ready!: () => void;
        const active = new Promise<void>((resolve) => {
            ready = resolve;
        });
        createInstanceMock.mockImplementation(async () => {
            const interrupt = vi.fn();
            interrupts.push(interrupt);
            return createMockConnection(vi.fn(), run, { interrupt });
        });
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => source(),
        });
        let started = 0;
        const blockNative = async (db: { interrupt: () => void }) =>
            new Promise<void>((_, reject) => {
                vi.mocked(db.interrupt).mockImplementation(() =>
                    reject(new Error('native interrupted')),
                );
                started += 1;
                if (started === 2) ready();
            });
        try {
            const first = client['withSession'](blockNative);
            const second = client['withSession'](blockNative);
            const errors = Promise.allSettled([first, second]);
            const third = client['withSession'](async () => 42);
            await active;
            expect(vi.getTimerCount()).toBe(2);
            expect(createInstanceMock).toHaveBeenCalledTimes(2);
            await vi.advanceTimersByTimeAsync(120_000);
            expect(await errors).toEqual([
                {
                    status: 'rejected',
                    reason: expect.objectContaining({
                        message: expect.stringContaining(
                            '120 second execution limit',
                        ),
                    }),
                },
                {
                    status: 'rejected',
                    reason: expect.objectContaining({
                        message: expect.stringContaining(
                            '120 second execution limit',
                        ),
                    }),
                },
            ]);
            await expect(third).resolves.toBe(42);
            expect(interrupts[0]).toHaveBeenCalledOnce();
            expect(interrupts[1]).toHaveBeenCalledOnce();
            expect(interrupts[2]).not.toHaveBeenCalled();
            expect(vi.getTimerCount()).toBe(0);
            await expect(
                client['withSession'](async () => {
                    throw new Error('query failed');
                }),
            ).rejects.toThrow('The analytics query failed.');
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('binds trusted views, restricts external access and refreshes the manifest each session', async () => {
        const resolveSource = vi.fn(async () => source());
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource,
        });
        await client.runQuery('SELECT count(*) FROM query_events');
        await client.runQuery('SELECT count(*) FROM query_events');
        expect(resolveSource).toHaveBeenCalledTimes(2);
        expect(createInstanceMock).toHaveBeenCalledTimes(4);
        expect(run).toHaveBeenCalledWith(`SET allowed_paths = ['${url}'];`);
        expect(run).toHaveBeenCalledWith('SET enable_external_access = false;');
        expect(run).toHaveBeenCalledWith(
            "SET max_temp_directory_size = '2GB';",
        );
        expect(run).toHaveBeenCalledWith(
            expect.stringMatching(
                /SET temp_directory = '.*lightdash-analytics-query-.*\/spill';/,
            ),
        );
        expect(run).toHaveBeenCalledWith("SET allowed_configs = ['TimeZone'];");
        expect(run).toHaveBeenCalledWith('SET lock_configuration = true;');
        expect(run).toHaveBeenCalledWith(
            expect.stringContaining(
                'CREATE VIEW "query_events" AS SELECT * FROM read_parquet',
            ),
        );
        expect(client.credentials).not.toHaveProperty('httpAuth');
        expect(run).toHaveBeenCalledWith("SET memory_limit = '256MB';");
        for (const cache of [
            'enable_http_metadata_cache',
            'enable_external_file_cache',
            'parquet_metadata_cache',
        ]) {
            expect(run).toHaveBeenCalledWith(`SET ${cache} = true;`);
        }
        const statements = run.mock.calls.map(([sql]) => sql as string);
        const bind = statements.findIndex((sql) =>
            sql.startsWith('CREATE VIEW'),
        );
        expect(run).toHaveBeenCalledWith('SET threads = 1;');
        expect(statements[bind]).toContain('union_by_name = true');
        const instance = await createInstanceMock.mock.results[0].value;
        expect(instance.closeSync).toHaveBeenCalledTimes(1);
    });

    it('binds only the queried model and its joined lookup tables', async () => {
        const getTableNames = vi.fn(() => ['query_events', 'lightdash_users']);
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () => getMockStreamResult([[{ count: 2 }]], [5])),
                run,
                { getTableNames },
            ),
        );
        const resolveSource = vi.fn(async () => ({
            ...source(),
            tables: [
                ...source().tables,
                {
                    name: 'lightdash_users',
                    urls: [`${scope}dim=users/users.parquet`],
                },
                {
                    name: 'ai_usage',
                    urls: [`${scope}stream=ai_usage/part.parquet`],
                },
            ],
        }));
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource,
        });
        const sql =
            'SELECT count(*) FROM query_events LEFT JOIN lightdash_users ON query_events.user_id = lightdash_users.user_id';
        await client.runQuery(sql);
        expect(getTableNames).toHaveBeenCalledWith(sql, false);
        expect(resolveSource).toHaveBeenCalledWith([
            'query_events',
            'lightdash_users',
        ]);
        expect(createInstanceMock).toHaveBeenCalledWith(':memory:', {
            allow_persistent_secrets: 'false',
            enable_external_access: 'false',
            autoload_known_extensions: 'false',
            autoinstall_known_extensions: 'false',
            threads: '1',
            memory_limit: '32MB',
        });
        const views = run.mock.calls
            .map(([statement]) => statement as string)
            .filter((statement) => statement.startsWith('CREATE VIEW'));
        expect(views).toHaveLength(2);
        expect(views.some((view) => view.includes('"query_events"'))).toBe(
            true,
        );
        expect(views.some((view) => view.includes('"lightdash_users"'))).toBe(
            true,
        );
        expect(views.some((view) => view.includes('"ai_usage"'))).toBe(false);
    });

    it.each(['empty', 'error'])(
        'keeps the full source and closes the parser on %s dependency resolution',
        async (outcome) => {
            createInstanceMock.mockImplementation(async () =>
                createMockConnection(
                    vi.fn(async () =>
                        getMockStreamResult([[{ count: 2 }]], [5]),
                    ),
                    run,
                    {
                        getTableNames: vi.fn(() => {
                            if (outcome === 'error')
                                throw new Error('Cannot resolve dependencies');
                            return [];
                        }),
                    },
                ),
            );
            const resolveSource = vi.fn(async () => source());
            const client = new DuckdbWarehouseClient({
                type: 'duckdb_parquet',
                resolveSource,
            });
            await client.runQuery('SELECT count(*) FROM query_events');
            expect(resolveSource).toHaveBeenCalledWith(undefined);
            expect(run).toHaveBeenCalledWith(
                expect.stringContaining('CREATE VIEW "query_events"'),
            );
            const instances = await Promise.all(
                createInstanceMock.mock.results.map((result) => result.value),
            );
            expect(instances).toHaveLength(2);
            instances.forEach((instance) => {
                expect(instance.closeSync).toHaveBeenCalledTimes(1);
            });
        },
    );

    it.each(
        [
            [{ name: 'response_time_ms', type: 'BIGINT); SELECT 1' }],
            [{ name: 'bad; SELECT 1', type: 'VARCHAR' }],
            [
                { name: 'name', type: 'VARCHAR' },
                { name: 'name', type: 'VARCHAR' },
            ],
            [],
        ].map((columns) => ({ columns })),
    )(
        'rejects invalid schema padding for populated tables: %j',
        async ({ columns }) => {
            const client = new DuckdbWarehouseClient({
                type: 'duckdb_parquet',
                resolveSource: async () => ({
                    ...source(),
                    tables: [
                        {
                            name: 'query_events',
                            urls: [url],
                            columns: columns as never,
                        },
                    ],
                }),
            });
            await expect(
                client.runQuery('SELECT count(*) FROM query_events'),
            ).rejects.toThrow();
            expect(
                run.mock.calls.some(([sql]) =>
                    String(sql).startsWith('CREATE VIEW'),
                ),
            ).toBe(false);
        },
    );

    it('pads additive columns without adding rows to populated views', async () => {
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => ({
                ...source(),
                tables: [
                    {
                        name: 'query_events',
                        urls: [url],
                        columns: [{ name: 'response_time_ms', type: 'BIGINT' }],
                    },
                ],
            }),
        });
        await client.runQuery('SELECT response_time_ms FROM query_events');
        expect(run).toHaveBeenCalledWith(
            expect.stringContaining(
                'UNION ALL BY NAME SELECT NULL::BIGINT AS "response_time_ms" WHERE false',
            ),
        );
    });

    it('honors explicit thread limits during metadata binding and execution', async () => {
        const client = new DuckdbWarehouseClient(
            { type: 'duckdb_parquet', resolveSource: async () => source() },
            { sharedResourceLimits: { threads: 1, memoryLimit: '128MB' } },
        );
        await client.runQuery('SELECT count(*) FROM query_events');
        expect(run).toHaveBeenCalledWith("SET memory_limit = '128MB';");
        expect(run).toHaveBeenCalledWith('SET threads = 1;');
        expect(run).not.toHaveBeenCalledWith('SET threads = 4;');
        expect(run).not.toHaveBeenCalledWith('SET threads = 2;');
    });

    it.each([
        { name: 'bad; SELECT 1', columns: [{ name: 'name', type: 'VARCHAR' }] },
        {
            name: 'users',
            columns: [{ name: 'name', type: 'VARCHAR); SELECT 1' }],
        },
        { name: 'query_events', columns: [{ name: 'name', type: 'VARCHAR' }] },
        {
            name: 'users',
            columns: [
                { name: 'name', type: 'VARCHAR' },
                { name: 'name', type: 'VARCHAR' },
            ],
        },
    ])(
        'rejects invalid or overlapping empty lookup schemas: %j',
        async (table) => {
            const client = new DuckdbWarehouseClient({
                type: 'duckdb_parquet',
                resolveSource: async () => ({
                    ...source(),
                    emptyTables: [table] as DuckdbParquetSource['emptyTables'],
                }),
            });
            await expect(
                client.runQuery('SELECT count(*) FROM query_events'),
            ).rejects.toThrow();
            expect(
                run.mock.calls.some(([sql]) =>
                    String(sql).startsWith('CREATE VIEW'),
                ),
            ).toBe(false);
        },
    );

    it('closes the private cache when view binding fails', async () => {
        run.mockImplementation(async (sql: string) => {
            if (sql.startsWith('CREATE VIEW'))
                throw new Error('binding failed');
        });
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => source(),
        });
        await expect(
            client.runQuery('SELECT count(*) FROM query_events'),
        ).rejects.toThrow('The analytics query failed.');
        const instance = await createInstanceMock.mock.results[0].value;
        expect(instance.closeSync).toHaveBeenCalledTimes(1);
    });

    it.each([
        'https://storage.googleapis.com/example/events/compacted/org_id=org-b/file.parquet',
        `${scope}../org-b/file.parquet`,
        `${scope}%2e%2e/org-b/file.parquet`,
        `${scope}*.parquet`,
        '/tmp/private.parquet',
    ])('rejects files outside the exact manifest scope: %s', async (file) => {
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => ({
                ...source(),
                tables: [{ name: 'query_events', urls: [file] }],
            }),
        });
        await expect(
            client.runQuery('SELECT * FROM query_events'),
        ).rejects.toThrow();
        expect(run).not.toHaveBeenCalledWith(
            expect.stringContaining('CREATE SECRET'),
        );
    });

    it.each([
        { name: 'x"; SELECT 1; --', urls: [url] },
        { name: 'query_events', urls: [] },
    ])(
        'rejects arbitrary table SQL and empty manifests: $name',
        async (table) => {
            const client = new DuckdbWarehouseClient({
                type: 'duckdb_parquet',
                resolveSource: async () => ({ ...source(), tables: [table] }),
            });
            await expect(client.runQuery('SELECT 1')).rejects.toThrow(
                /unique names/,
            );
        },
    );

    it('keeps user-supplied read_parquet forbidden', async () => {
        run.mockResolvedValue(
            parsedSqlResultWithNode({ function_name: 'read_parquet' }),
        );
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => source(),
        });
        await expect(
            client.runQuery(`SELECT * FROM read_parquet('${url}')`),
        ).rejects.toThrow(
            'The analytics query contains SQL that is not allowed.',
        );
    });

    it.each(['X-Amz', 'X-Goog'])(
        'allows exact %s signed GET URLs without configuring bucket credentials',
        async (signaturePrefix) => {
            const signedScope = scope.replace('org_id=', 'org_id%3D');
            const signedUrl = `${url.replace(/=/g, '%3D')}?${signaturePrefix}-Signature=test&${signaturePrefix}-Expires=900`;
            const client = new DuckdbWarehouseClient({
                type: 'duckdb_parquet',
                resolveSource: async () => ({
                    scope: signedScope,
                    signedUrls: true,
                    tables: [{ name: 'query_events', urls: [signedUrl] }],
                }),
            });
            await client.runQuery('SELECT count(*) FROM query_events');
            expect(run).toHaveBeenCalledWith(
                `SET allowed_paths = ['${signedUrl}'];`,
            );
            expect(run).not.toHaveBeenCalledWith(
                expect.stringContaining('CREATE SECRET'),
            );
            expect(run).toHaveBeenCalledWith(
                'SET enable_external_file_cache = true;',
            );
        },
    );

    it.each([
        'SELECT sql FROM duckdb_views()',
        'SELECT * FROM duckdb_external_file_cache()',
        'SELECT * FROM "information_schema"."views"',
        'SELECT * FROM sqlite_master',
        "SELECT * FROM pragma_storage_info('query_events')",
    ])(
        'blocks metadata queries that could disclose signed URLs: %s',
        async (sql) => {
            const client = new DuckdbWarehouseClient({
                type: 'duckdb_parquet',
                resolveSource: async () => source(),
            });
            await expect(client.runQuery(sql)).rejects.toThrow(
                /catalog access/,
            );
        },
    );

    it('redacts signed URLs from native query failures', async () => {
        run.mockRejectedValue(new Error(`${url}?X-Amz-Signature=private`));
        const client = new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: async () => source(),
        });
        await expect(
            client.runQuery('SELECT count(*) FROM query_events'),
        ).rejects.toThrow(
            /^The analytics query failed\. Ask your administrator to check the server logs\.$/,
        );
    });

    it('cannot create privileged readers from public project credentials or shared instances', () => {
        expect(
            () =>
                new DuckdbWarehouseClient({
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.ANALYTICS,
                    database: 'memory',
                    schema: 'main',
                }),
        ).toThrow(/internal project service/);
        expect(
            () =>
                new DuckdbWarehouseClient(
                    {
                        type: 'duckdb_parquet',
                        resolveSource: async () => source(),
                    },
                    { instanceCacheKey: 'shared' },
                ),
        ).toThrow(/cannot share/);
    });
});

describe('mapFieldTypeFromTypeId', () => {
    it('should map date types', () => {
        expect(mapFieldTypeFromTypeId(DUCKDB_TYPE_IDS.DATE)).toBe(
            DimensionType.DATE,
        );
    });

    it('should map timestamp types', () => {
        const timestampIds = [
            DUCKDB_TYPE_IDS.TIMESTAMP,
            DUCKDB_TYPE_IDS.TIMESTAMP_S,
            DUCKDB_TYPE_IDS.TIMESTAMP_MS,
            DUCKDB_TYPE_IDS.TIMESTAMP_NS,
            DUCKDB_TYPE_IDS.TIMESTAMP_TZ,
            DUCKDB_TYPE_IDS.TIME,
            DUCKDB_TYPE_IDS.TIME_TZ,
        ];
        timestampIds.forEach((id) => {
            expect(mapFieldTypeFromTypeId(id)).toBe(DimensionType.TIMESTAMP);
        });
    });

    it('should map boolean type', () => {
        expect(mapFieldTypeFromTypeId(DUCKDB_TYPE_IDS.BOOLEAN)).toBe(
            DimensionType.BOOLEAN,
        );
    });

    it('should map numeric types', () => {
        const numericIds = [
            DUCKDB_TYPE_IDS.TINYINT,
            DUCKDB_TYPE_IDS.SMALLINT,
            DUCKDB_TYPE_IDS.INTEGER,
            DUCKDB_TYPE_IDS.BIGINT,
            DUCKDB_TYPE_IDS.UTINYINT,
            DUCKDB_TYPE_IDS.USMALLINT,
            DUCKDB_TYPE_IDS.UINTEGER,
            DUCKDB_TYPE_IDS.UBIGINT,
            DUCKDB_TYPE_IDS.HUGEINT,
            DUCKDB_TYPE_IDS.UHUGEINT,
            DUCKDB_TYPE_IDS.FLOAT,
            DUCKDB_TYPE_IDS.DOUBLE,
            DUCKDB_TYPE_IDS.DECIMAL,
        ];
        numericIds.forEach((id) => {
            expect(mapFieldTypeFromTypeId(id)).toBe(DimensionType.NUMBER);
        });
    });

    it('should default to string for unknown types', () => {
        expect(mapFieldTypeFromTypeId(DUCKDB_TYPE_IDS.VARCHAR)).toBe(
            DimensionType.STRING,
        );
        expect(mapFieldTypeFromTypeId(DUCKDB_TYPE_IDS.BLOB)).toBe(
            DimensionType.STRING,
        );
        expect(mapFieldTypeFromTypeId(9999)).toBe(DimensionType.STRING);
    });
});

describe('DuckdbWarehouseClient', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        DuckdbWarehouseClient.resetSharedDuckdbStateForTesting();
        MotherduckInstanceCache.resetForTesting();
        MotherduckInstanceCache.configure({
            idleTtlMs: 60_000,
            maxAgeMs: 60_000,
            maxEntries: 8,
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('should return query rows and mapped fields', async () => {
        const rows = [
            {
                customer_name: 'Alice',
                order_count: 2,
                last_order_at: '2026-02-22 12:00:00',
            },
        ];

        const streamMock = vi.fn(async () =>
            getMockStreamResult(
                [rows],
                [
                    DUCKDB_TYPE_IDS.VARCHAR,
                    DUCKDB_TYPE_IDS.INTEGER,
                    DUCKDB_TYPE_IDS.TIMESTAMP,
                ],
            ),
        );

        createInstanceMock.mockResolvedValue(createMockConnection(streamMock));

        const client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 'localhost:9000',
                region: 'us-east-1',
                forcePathStyle: true,
                useSsl: false,
            },
        });
        const result = await client.runQuery('SELECT * FROM customers');

        expect(result.rows).toEqual(rows);
        expect(result.fields).toEqual({
            customer_name: { type: DimensionType.STRING },
            order_count: {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'integer' },
            },
            last_order_at: { type: DimensionType.TIMESTAMP },
        });
    });

    it('should stream results in multiple chunks', async () => {
        const chunk1 = [{ id: 1 }, { id: 2 }];
        const chunk2 = [{ id: 3 }];

        const streamMock = vi.fn(async () =>
            getMockStreamResult([chunk1, chunk2], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(createMockConnection(streamMock));

        const client = new DuckdbWarehouseClient();
        const streamCallback = vi.fn();
        const result = await client.executeAsyncQuery(
            {
                sql: 'SELECT id FROM t',
                tags: { project_uuid: 'proj-1' },
            },
            streamCallback,
        );

        expect(streamCallback).toHaveBeenCalledTimes(2);
        const idField = {
            id: {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'integer' },
            },
        };
        expect(streamCallback).toHaveBeenNthCalledWith(1, chunk1, idField);
        expect(streamCallback).toHaveBeenNthCalledWith(2, chunk2, idField);
        expect(result.totalRows).toBe(3);
    });

    it('should handle empty result set', async () => {
        const streamMock = vi.fn(async () =>
            getMockStreamResult([], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(createMockConnection(streamMock));

        const client = new DuckdbWarehouseClient();
        const result = await client.runQuery('SELECT id FROM empty_table');

        expect(result.rows).toEqual([]);
        expect(result.fields).toEqual({});
    });

    it('skips MotherDuck timezone and profiling configuration, warns once, and runs every query', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const logger = { info: vi.fn(), warn: vi.fn() };

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.MOTHERDUCK,
                database: 'analytics',
                schema: 'main',
                token: 'motherduck_token',
            },
            { logger, enableQueryProfiling: true },
        );

        await client.runQuery('SELECT 1 AS val', undefined, 'Europe/London');
        await client.runQuery('SELECT 2 AS val', undefined, 'Europe/London');

        expect(streamMock).toHaveBeenCalledTimes(2);
        expect(runMock).not.toHaveBeenCalledWith(
            "SET TimeZone = 'Europe/London';",
        );
        expect(runMock).not.toHaveBeenCalledWith(
            "PRAGMA enable_profiling='json';",
        );
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            expect.stringMatching(
                /Europe\/London.*MotherDuck.*saas_mode.*server default zone.*configured zone/,
            ),
        );
        expect(logger.info).not.toHaveBeenCalledWith(
            expect.stringContaining('Requested timezone'),
        );
    });

    it('falls back to info for the MotherDuck timezone warning', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const logger = { info: vi.fn() };

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.MOTHERDUCK,
                database: 'analytics',
                schema: 'main',
                token: 'motherduck_token',
            },
            { logger },
        );

        await client.runQuery('SELECT 1 AS val', undefined, 'Europe/London');

        expect(logger.info).toHaveBeenCalledWith(
            expect.stringMatching(
                /Europe\/London.*MotherDuck.*saas_mode.*server default zone.*configured zone/,
            ),
        );
    });

    describe('MotherDuck instance caching', () => {
        const credentials = {
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.MOTHERDUCK,
            database: 'analytics',
            schema: 'main',
            token: 'token-a',
        } as const;

        it('reuses an instance without issuing SET or PRAGMA statements and reports connect timing', async () => {
            const runMock = vi.fn();
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const onPhaseTiming = vi.fn();
            const events: MotherduckInstanceCache.MotherduckCacheEvent[] = [];
            MotherduckInstanceCache.setObserver((event) => events.push(event));
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );
            const client = new DuckdbWarehouseClient(credentials, {
                enableInstanceCache: true,
                projectUuid: 'project-a',
            });

            await client.streamQuery('SELECT 1 AS val', vi.fn(), {
                onPhaseTiming,
            });
            await client.streamQuery('SELECT 1 AS val', vi.fn(), {
                onPhaseTiming,
            });

            expect(createInstanceMock).toHaveBeenCalledOnce();
            expect(runMock).not.toHaveBeenCalledWith(
                expect.stringMatching(/^(?:SET|PRAGMA)\b/i),
            );
            const acquisitions = events.filter(
                (event) => event.type === 'acquire',
            );
            expect(acquisitions).toHaveLength(2);
            acquisitions.forEach((event) => {
                expect(onPhaseTiming).toHaveBeenCalledWith(
                    'connect',
                    event.waitMs + event.instanceCreateMs + event.connectMs,
                );
            });
        });

        it('reports instance creation and connection as direct connect timing', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const onPhaseTiming = vi.fn();
            const performanceNow = vi
                .spyOn(performance, 'now')
                .mockReturnValueOnce(0)
                .mockReturnValueOnce(10)
                .mockReturnValueOnce(30)
                .mockReturnValueOnce(40)
                .mockReturnValueOnce(45)
                .mockReturnValue(45);
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock),
            );
            const client = new DuckdbWarehouseClient(credentials);

            try {
                await client.streamQuery('SELECT 1 AS val', vi.fn(), {
                    onPhaseTiming,
                });
            } finally {
                performanceNow.mockRestore();
            }

            expect(onPhaseTiming).toHaveBeenCalledWith('connect', 25);
        });

        it('falls back to direct sessions when user credentials are required', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            createInstanceMock.mockImplementation(async () =>
                createMockConnection(streamMock),
            );
            const client = new DuckdbWarehouseClient(
                { ...credentials, requireUserCredentials: true },
                { enableInstanceCache: true, projectUuid: 'project-a' },
            );

            await client.runQuery('SELECT 1 AS val');
            await client.runQuery('SELECT 1 AS val');

            expect(createInstanceMock).toHaveBeenCalledTimes(2);
        });

        it('retries one stale failure before rows are emitted and replaces only the failed entry', async () => {
            const events: MotherduckInstanceCache.MotherduckCacheEvent[] = [];
            MotherduckInstanceCache.setObserver((event) => events.push(event));
            const staleError = new Error(
                'Connection Error: Connection has already been closed',
            );
            const firstStream = vi.fn().mockRejectedValue(staleError);
            const recoveredStream = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const firstInstance = createMockConnection(firstStream);
            const recoveredInstance = createMockConnection(recoveredStream);
            createInstanceMock
                .mockResolvedValueOnce(firstInstance)
                .mockResolvedValueOnce(recoveredInstance);
            const client = new DuckdbWarehouseClient(credentials, {
                enableInstanceCache: true,
                projectUuid: 'project-a',
            });

            await expect(client.runQuery('SELECT 1 AS val')).resolves.toEqual(
                expect.objectContaining({ rows: [{ val: 1 }] }),
            );

            expect(createInstanceMock).toHaveBeenCalledTimes(2);
            expect(firstInstance.closeSync).toHaveBeenCalledOnce();
            expect(events).toContainEqual(
                expect.objectContaining({
                    type: 'evict',
                    reason: 'stale',
                }),
            );
            expect(events).toContainEqual(
                expect.objectContaining({
                    type: 'retry',
                    outcome: 'recovered',
                }),
            );
        });

        it('reports a failed retry and does not loop on a second stale failure', async () => {
            const events: MotherduckInstanceCache.MotherduckCacheEvent[] = [];
            MotherduckInstanceCache.setObserver((event) => events.push(event));
            const staleError = new Error(
                'Connection Error: Connection has already been closed',
            );
            const firstInstance = createMockConnection(
                vi.fn().mockRejectedValue(staleError),
            );
            const secondInstance = createMockConnection(
                vi.fn().mockRejectedValue(staleError),
            );
            createInstanceMock
                .mockResolvedValueOnce(firstInstance)
                .mockResolvedValueOnce(secondInstance);
            const client = new DuckdbWarehouseClient(credentials, {
                enableInstanceCache: true,
                projectUuid: 'project-a',
            });

            await expect(client.runQuery('SELECT 1 AS val')).rejects.toThrow(
                staleError,
            );

            expect(createInstanceMock).toHaveBeenCalledTimes(2);
            expect(firstInstance.closeSync).toHaveBeenCalledOnce();
            expect(secondInstance.closeSync).toHaveBeenCalledOnce();
            expect(events).toContainEqual(
                expect.objectContaining({
                    type: 'retry',
                    outcome: 'failed',
                }),
            );
        });

        it('does not retry a stale failure after rows reached the consumer', async () => {
            const events: MotherduckInstanceCache.MotherduckCacheEvent[] = [];
            MotherduckInstanceCache.setObserver((event) => events.push(event));
            const staleError = new Error(
                'Invalid Input Error: Cannot execute statement of closed connection',
            );
            const streamMock = vi.fn(async () => {
                let hasYielded = false;
                const iterator: AsyncIterableIterator<
                    Record<string, unknown>[]
                > = {
                    next: async () => {
                        if (!hasYielded) {
                            hasYielded = true;
                            return { done: false, value: [{ val: 1 }] };
                        }
                        throw staleError;
                    },
                    [Symbol.asyncIterator]() {
                        return this;
                    },
                };
                return {
                    columnCount: 1,
                    columnNames: () => ['val'],
                    columnType: () => ({ typeId: DUCKDB_TYPE_IDS.INTEGER }),
                    yieldRowObjectJson: () => iterator,
                };
            });
            const instance = createMockConnection(streamMock);
            createInstanceMock.mockResolvedValue(instance);
            const streamCallback = vi.fn();
            const client = new DuckdbWarehouseClient(credentials, {
                enableInstanceCache: true,
                projectUuid: 'project-a',
            });

            await expect(
                client.streamQuery('SELECT 1 AS val', streamCallback),
            ).rejects.toThrow(staleError);
            expect(streamCallback).toHaveBeenCalledOnce();
            expect(createInstanceMock).toHaveBeenCalledOnce();
            expect(instance.closeSync).toHaveBeenCalledOnce();
            expect(events).toContainEqual(
                expect.objectContaining({
                    type: 'evict',
                    reason: 'stale',
                }),
            );
            expect(events).not.toContainEqual(
                expect.objectContaining({ type: 'retry' }),
            );
        });

        it('invalidates authentication failures without retrying', async () => {
            const events: MotherduckInstanceCache.MotherduckCacheEvent[] = [];
            MotherduckInstanceCache.setObserver((event) => events.push(event));
            const authError = new Error(
                'Invalid Input Error: MD Authentication Error: Invalid token',
            );
            const streamMock = vi.fn().mockRejectedValue(authError);
            const instance = createMockConnection(streamMock);
            createInstanceMock.mockResolvedValue(instance);
            const client = new DuckdbWarehouseClient(credentials, {
                enableInstanceCache: true,
                projectUuid: 'project-a',
            });

            await expect(client.runQuery('SELECT 1 AS val')).rejects.toThrow(
                authError,
            );
            expect(createInstanceMock).toHaveBeenCalledOnce();
            expect(instance.closeSync).toHaveBeenCalledOnce();
            expect(events).toContainEqual(
                expect.objectContaining({
                    type: 'evict',
                    reason: 'auth',
                }),
            );
            expect(events).not.toContainEqual(
                expect.objectContaining({ type: 'retry' }),
            );
        });

        it('never includes the cache digest in cached-instance log lines or metadata', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const logger = { info: vi.fn() };
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock),
            );
            const client = new DuckdbWarehouseClient(credentials, {
                enableInstanceCache: true,
                projectUuid: 'project-a',
                logger,
            });

            await client.runQuery('SELECT 1 AS val');

            const connectionString = createInstanceMock.mock.calls[0][0];
            if (typeof connectionString !== 'string') {
                throw new Error('Expected a MotherDuck connection string');
            }
            const digest = createHash('sha256')
                .update(JSON.stringify({ connectionString, v: 1 }))
                .digest('hex');
            expect(JSON.stringify(logger.info.mock.calls)).not.toContain(
                digest,
            );
        });
    });

    describe('session strategy routing', () => {
        const createSuccessfulInstance = () =>
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                vi.fn().mockResolvedValue({
                    getRowObjects: async () => [
                        {
                            ast: '{"error":false,"statements":[{}]}',
                            plan: '{"error":false,"plans":[{}]}',
                            explain_value: 'PROJECTION',
                        },
                    ],
                }),
            );

        it('keeps embedded playground databases on direct read-only sessions', async () => {
            createInstanceMock.mockResolvedValue(createSuccessfulInstance());
            const onPhaseTiming = vi.fn();
            const client = new DuckdbWarehouseClient({
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.EMBEDDED,
                dataset: 'jaffle_shop',
            });

            await client.streamQuery('SELECT 1 AS val', vi.fn(), {
                onPhaseTiming,
            });

            expect(createInstanceMock).toHaveBeenCalledWith(
                expect.stringContaining('jaffle_shop.duckdb'),
                expect.objectContaining({ access_mode: 'READ_ONLY' }),
            );
            expect(onPhaseTiming).toHaveBeenCalledWith(
                'connect',
                expect.any(Number),
            );
        });

        it('routes resource-limited in-memory clients to isolated sessions', async () => {
            createInstanceMock.mockResolvedValue(createSuccessfulInstance());
            const client = new DuckdbWarehouseClient(undefined, {
                resourceLimits: { memoryLimit: '64MB', threads: 1 },
            });

            await client.runQuery('SELECT 1 AS val');
            await client.runQuery('SELECT 1 AS val');

            expect(createInstanceMock).toHaveBeenCalledTimes(2);
            expect(createInstanceMock).toHaveBeenNthCalledWith(
                1,
                ':memory:',
                IN_MEMORY_INSTANCE_OPTIONS,
            );
            expect(createInstanceMock).toHaveBeenNthCalledWith(
                2,
                ':memory:',
                IN_MEMORY_INSTANCE_OPTIONS,
            );
        });

        it('routes explicit cache keys to shared sessions', async () => {
            createInstanceMock.mockResolvedValue(createSuccessfulInstance());
            const client = new DuckdbWarehouseClient(undefined, {
                instanceCacheKey: 'routing-shared-instance',
            });

            await client.runQuery('SELECT 1 AS val');
            await client.runQuery('SELECT 1 AS val');

            expect(createInstanceMock).toHaveBeenCalledExactlyOnceWith(
                ':memory:',
                IN_MEMORY_INSTANCE_OPTIONS,
            );
        });

        it('keeps DuckLake on its existing shared session strategy', async () => {
            vi.spyOn(ducklakeKillSwitch, 'assertEnabled').mockImplementation(
                () => undefined,
            );
            createInstanceMock.mockResolvedValue(createSuccessfulInstance());
            const client = new DuckdbWarehouseClient({
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.DUCKLAKE,
                schema: 'main',
                catalogAlias: 'ducklake',
                catalog: {
                    type: DucklakeCatalogType.POSTGRES,
                    host: 'pg.example.com',
                    port: 5432,
                    database: 'catalog',
                    user: 'ducklake_user',
                    password: 'password',
                },
                dataPath: {
                    type: DucklakeDataPathType.S3,
                    url: 's3://bucket/path/',
                    region: 'us-east-1',
                    accessKeyId: 'key',
                    secretAccessKey: 'secret',
                },
            });

            await client.runQuery('SELECT 1 AS val');
            await client.runQuery('SELECT 1 AS val');

            expect(createInstanceMock).toHaveBeenCalledExactlyOnceWith(
                ':memory:',
                IN_MEMORY_INSTANCE_OPTIONS,
            );
        });

        it('keeps default in-memory clients on ephemeral sessions', async () => {
            createInstanceMock.mockResolvedValue(createSuccessfulInstance());
            const client = new DuckdbWarehouseClient();

            await client.runQuery('SELECT 1 AS val');
            await client.runQuery('SELECT 1 AS val');

            expect(createInstanceMock).toHaveBeenCalledTimes(2);
            expect(createInstanceMock).toHaveBeenNthCalledWith(
                1,
                ':memory:',
                IN_MEMORY_INSTANCE_OPTIONS,
            );
            expect(createInstanceMock).toHaveBeenNthCalledWith(
                2,
                ':memory:',
                IN_MEMORY_INSTANCE_OPTIONS,
            );
        });
    });

    it('sets timezone for in-memory and embedded DuckDB queries', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const inMemoryClient = new DuckdbWarehouseClient();
        await inMemoryClient.runQuery(
            'SELECT 1 AS val',
            undefined,
            'Europe/London',
        );
        expect(runMock).toHaveBeenCalledWith("SET TimeZone = 'Europe/London';");

        runMock.mockClear();

        const embeddedClient = new DuckdbWarehouseClient({
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.EMBEDDED,
            dataset: 'jaffle_shop',
        });
        await embeddedClient.runQuery(
            'SELECT 2 AS val',
            undefined,
            'America/New_York',
        );
        expect(runMock).toHaveBeenCalledWith(
            "SET TimeZone = 'America/New_York';",
        );
    });

    it('should set timezone, S3 config, and shared resource limits before streaming', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const config = {
            type: 'duckdb_s3' as const,
            s3Config: {
                endpoint: 'localhost:9000',
                region: 'us-east-1',
                accessKey: 'key',
                secretKey: 'secret',
                forcePathStyle: true,
                useSsl: false,
            },
        };

        const clientA = new DuckdbWarehouseClient(config, {
            sharedResourceLimits: {
                memoryLimit: '3GB',
                threads: 4,
            },
            instanceCacheKey: 'pre-aggregate-query-instance',
        });
        const clientB = new DuckdbWarehouseClient(config, {
            sharedResourceLimits: {
                memoryLimit: '3GB',
                threads: 4,
            },
            instanceCacheKey: 'pre-aggregate-query-instance',
        });

        await clientA.runQuery('SELECT 1 AS val');
        await clientB.runQuery('SELECT 1 AS val');

        expect(createInstanceMock).toHaveBeenCalledTimes(1);
        expect(
            runMock.mock.calls.filter(([sql]) =>
                (sql as string).includes(
                    'CREATE OR REPLACE SECRET __lightdash_s3',
                ),
            ),
        ).toHaveLength(1);
        expect(streamMock).toHaveBeenCalledTimes(2);
    });

    it('refreshes the GCS bearer token for each isolated compaction session', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () => getMockStreamResult([[{ val: 1 }]], [4])),
                runMock,
            ),
        );
        const getAccessToken = vi
            .fn()
            .mockResolvedValueOnce("first'token")
            .mockResolvedValueOnce('refreshed-token');
        const client = new DuckdbWarehouseClient(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'storage.googleapis.com',
                    forcePathStyle: true,
                    useSsl: true,
                    scope: ['gs://usage-bucket/'],
                    authMode: 'gcp_oauth',
                    getAccessToken,
                },
            },
            { resourceLimits: { memoryLimit: '256MB', threads: 1 } },
        );
        await client.runQuery('SELECT 1 AS val');
        await client.runQuery('SELECT 1 AS val');
        expect(getAccessToken).toHaveBeenCalledTimes(2);
        const secrets = runMock.mock.calls
            .map(([sql]) => sql as string)
            .filter((sql) => sql.includes('CREATE OR REPLACE SECRET'));
        expect(secrets).toHaveLength(2);
        expect(secrets[0]).toContain('TYPE gcs');
        expect(secrets[0]).toContain('BEARER_TOKEN $1');
        expect(runMock).toHaveBeenCalledWith(secrets[0], ["first'token"]);
        expect(secrets[0]).toContain("SCOPE ('gs://usage-bucket/')");
        expect(runMock).toHaveBeenCalledWith(secrets[1], ['refreshed-token']);
        expect(runMock).not.toHaveBeenCalledWith('LOAD aws;');
        expect(runMock).not.toHaveBeenCalledWith('INSTALL aws;');
    });

    it('should use DuckDB credential chain for S3 config without static credentials', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 's3.eu-west-1.amazonaws.com',
                region: 'eu-west-1',
                forcePathStyle: false,
                useSsl: true,
            },
        });

        await client.runQuery('SELECT 1 AS val');

        expect(runMock).toHaveBeenCalledWith('INSTALL aws;');
        expect(runMock).toHaveBeenCalledWith('LOAD aws;');

        const secretSql = runMock.mock.calls
            .map(([sql]) => sql as string)
            .find((sql) =>
                sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
            );

        expect(secretSql).toContain('PROVIDER credential_chain');
        expect(secretSql).toContain('REFRESH auto');
        expect(secretSql).toContain("VALIDATION 'none'");
        expect(secretSql).toContain("REGION 'eu-west-1'");
        expect(secretSql).toContain("ENDPOINT 's3.eu-west-1.amazonaws.com'");
        expect(secretSql).not.toContain('KEY_ID');
        expect(secretSql).not.toContain("SECRET '");
    });

    it('uses scoped GCS bearer credentials even when stale static keys exist', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        const client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 'storage.googleapis.com',
                forcePathStyle: false,
                useSsl: true,
                authMode: 'gcp_oauth',
                getAccessToken: async () => "token'quoted",
                accessKey: 'stale-key',
                secretKey: 'stale-secret',
                scope: ['s3://bucket/first.jsonl', 's3://bucket/second.jsonl'],
            },
        });
        await client.runQuery('SELECT 1');
        const secretSql = runMock.mock.calls
            .map(([sql]) => sql as string)
            .find((sql) =>
                sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
            );
        expect(secretSql).toContain('TYPE gcs');
        expect(secretSql).toContain('BEARER_TOKEN $1');
        expect(secretSql).not.toContain("token'quoted");
        expect(secretSql).not.toContain("token''quoted");
        expect(runMock).toHaveBeenCalledWith(secretSql, ["token'quoted"]);
        expect(secretSql).toContain(
            "SCOPE ('s3://bucket/first.jsonl', 's3://bucket/second.jsonl')",
        );
        expect(secretSql).not.toContain('stale-');
        expect(secretSql).not.toContain('credential_chain');
        expect(runMock).not.toHaveBeenCalledWith('INSTALL aws;');
    });

    it('does not expose credentials from a failed GCS secret statement', async () => {
        const runMock = vi.fn(async (sql: string) => {
            if (sql.includes('CREATE OR REPLACE SECRET')) {
                throw new Error(
                    'Failed statement containing synthetic-secret-token',
                );
            }
        });
        const streamMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );
        const client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 'storage.googleapis.com',
                forcePathStyle: false,
                useSsl: true,
                authMode: 'gcp_oauth',
                getAccessToken: async () => 'synthetic-secret-token',
                scope: ['s3://bucket/'],
            },
        });
        const error = await client.runQuery('SELECT 1').catch((e) => e);
        expect(error.message).toBe(
            'Unable to configure GCP OAuth for DuckDB storage: Failed statement containing [redacted]',
        );
        expect(error.message).not.toContain('synthetic-secret-token');
        expect(streamMock).not.toHaveBeenCalled();
    });

    it('replaces a shared instance GCS secret only when the token changes', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        let token = 'first-token';
        const getAccessToken = vi.fn(async () => token);
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'storage.googleapis.com',
                    forcePathStyle: false,
                    useSsl: true,
                    authMode: 'gcp_oauth',
                    getAccessToken,
                    scope: ['s3://bucket/'],
                },
            },
            { instanceCacheKey: 'pre-aggregate-query-instance' },
        );
        const secretTokens = () =>
            runMock.mock.calls
                .filter(([sql]) =>
                    (sql as string).includes(
                        'CREATE OR REPLACE SECRET __lightdash_s3',
                    ),
                )
                .map(([, params]) => (params as string[])[0]);

        await client.runQuery('SELECT 1');
        const afterFirstQuery = secretTokens().length;

        // Concurrent sessions with an unchanged token leave the secret alone.
        await Promise.all(
            Array.from({ length: 10 }, () => client.runQuery('SELECT 1')),
        );
        expect(secretTokens()).toHaveLength(afterFirstQuery);
        expect(getAccessToken.mock.calls.length).toBeGreaterThan(10);

        // A rotated token replaces the secret once, however many sessions see it.
        token = 'rotated-token';
        await Promise.all(
            Array.from({ length: 10 }, () => client.runQuery('SELECT 1')),
        );
        expect(secretTokens()).toHaveLength(afterFirstQuery + 1);
        expect(secretTokens().at(-1)).toBe('rotated-token');
    });

    it('never installs a stale token over a newer one after waiting on the lock', async () => {
        const runMock = vi.fn(async (_sql: string, _params?: unknown[]) => {});
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        let token = 'initial-token';
        const getAccessToken = vi.fn(async () => token);
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'storage.googleapis.com',
                    forcePathStyle: false,
                    useSsl: true,
                    authMode: 'gcp_oauth',
                    getAccessToken,
                    scope: ['s3://bucket/'],
                },
            },
            { instanceCacheKey: 'pre-aggregate-query-instance' },
        );
        await client.runQuery('SELECT 1');

        // The token rotates between two sessions' fetches. The session holding
        // the old token resolves last, so it reaches the lock after the newer
        // token is already installed.
        token = 'new-token';
        getAccessToken
            .mockImplementationOnce(async () => {
                await new Promise((resolve) => {
                    setTimeout(resolve, 20);
                });
                return 'old-token';
            })
            .mockImplementationOnce(async () => 'new-token');
        await Promise.all([
            client.runQuery('SELECT 1'),
            client.runQuery('SELECT 1'),
        ]);

        const installed = runMock.mock.calls
            .filter(([sql]) =>
                sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
            )
            .map(([, params]) => params?.[0]);
        expect(installed).not.toContain('old-token');
        expect(installed.at(-1)).toBe('new-token');
    });

    it('retries the shared GCS secret after a failed replacement', async () => {
        let failSecret = true;
        const runMock = vi.fn(async (sql: string) => {
            if (failSecret && sql.includes('CREATE OR REPLACE SECRET')) {
                throw new Error('Catalog write-write conflict');
            }
        });
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'storage.googleapis.com',
                    forcePathStyle: false,
                    useSsl: true,
                    authMode: 'gcp_oauth',
                    getAccessToken: async () => 'token',
                    scope: ['s3://bucket/'],
                },
            },
            { instanceCacheKey: 'pre-aggregate-query-instance' },
        );
        await expect(client.runQuery('SELECT 1')).rejects.toThrow(
            'Unable to configure GCP OAuth for DuckDB storage: Catalog write-write conflict',
        );
        failSecret = false;
        await expect(client.runQuery('SELECT 1')).resolves.toBeDefined();
    });

    it.each(['empty', 'rejected'] as const)(
        'refuses a %s Google token without falling back to AWS',
        async (failure) => {
            const runMock = vi.fn();
            const streamMock = vi.fn();
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );
            const client = DuckdbWarehouseClient.createForPreAggregate({
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'storage.googleapis.com',
                    forcePathStyle: false,
                    useSsl: true,
                    authMode: 'gcp_oauth',
                    getAccessToken: async () => {
                        if (failure === 'rejected')
                            throw new Error('sensitive provider error');
                        return '';
                    },
                    scope: ['s3://bucket/'],
                },
            });
            await expect(client.runQuery('SELECT 1')).rejects.toThrow(
                'Unable to obtain a Google access token for DuckDB storage',
            );
            expect(streamMock).not.toHaveBeenCalled();
            expect(runMock).not.toHaveBeenCalledWith('INSTALL aws;');
        },
    );

    it('scopes S3 credentials to the trusted external-source object', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        const scope = [
            's3://bucket/external-sources/project/source/table/v1.parquet',
            's3://bucket/external-sources/project/source/table/v2.parquet',
        ];
        const client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 's3.amazonaws.com',
                forcePathStyle: false,
                useSsl: true,
                scope,
            },
        });

        await client.runQuery('SELECT 1');

        const secretSql = runMock.mock.calls
            .map(([sql]) => sql as string)
            .find((sql) =>
                sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
            );
        expect(secretSql).toContain(`SCOPE ('${scope[0]}', '${scope[1]}')`);
    });

    it('interrupts active S3 work at the configured execution deadline', async () => {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'setInterval',
                'clearInterval',
            ],
        });
        const pending =
            Promise.withResolvers<ReturnType<typeof getMockStreamResult>>();
        const interrupt = vi.fn(() => {
            pending.reject(new Error('native interrupted'));
        });
        const streamMock = vi.fn(() => pending.promise);
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock, vi.fn(), { interrupt }),
        );
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 's3.amazonaws.com',
                    forcePathStyle: false,
                    useSsl: true,
                    scope: ['s3://bucket/results/object.jsonl'],
                },
            },
            {
                resourceLimits: { memoryLimit: '128MB', threads: 1 },
                queryTimeoutMs: 100,
            },
        );
        const query = client.streamQuery('SELECT 1', vi.fn());

        try {
            await vi.waitFor(() => expect(streamMock).toHaveBeenCalledOnce());
            await vi.advanceTimersByTimeAsync(100);
            expect(interrupt).toHaveBeenCalledOnce();
            await expect(query).rejects.toThrow('execution limit');
        } finally {
            pending.reject(new Error('native interrupted'));
            await query.catch(() => {});
        }
    });

    it('interrupts active cancellation during result conversion', async () => {
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'setInterval',
                'clearInterval',
            ],
        });
        const pending = Promise.withResolvers<void>();
        const interrupt = vi.fn(() => {
            pending.reject(new Error('native interrupted'));
        });
        const streamResult = {
            ...getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            // eslint-disable-next-line object-shorthand, func-names, no-restricted-syntax
            yieldRowObjectJson: async function* () {
                yield [{ val: 1 }];
                await pending.promise;
            },
        };
        const streamMock = vi.fn(async () => streamResult);
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock, vi.fn(), { interrupt }),
        );
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 's3.amazonaws.com',
                    forcePathStyle: false,
                    useSsl: true,
                    scope: ['s3://bucket/results/object.jsonl'],
                },
            },
            { resourceLimits: { memoryLimit: '128MB', threads: 1 } },
        );
        let cancelled = false;
        const onRows = vi.fn(() => {
            cancelled = true;
        });
        const query = client.streamQuery('SELECT 1', onRows, {
            isQueuedQueryCancelled: async () => cancelled,
        });

        try {
            await vi.waitFor(() => expect(onRows).toHaveBeenCalledOnce());
            await vi.advanceTimersByTimeAsync(100);
            expect(interrupt).toHaveBeenCalledOnce();
            await expect(query).rejects.toBeInstanceOf(
                AnalyticsQueryCancelledError,
            );
            expect(onRows).toHaveBeenCalledOnce();
        } finally {
            pending.reject(new Error('native interrupted'));
            await query.catch(() => {});
        }
    });

    it('caps isolated S3 queries per organization', async () => {
        let resolveStream: (
            result: ReturnType<typeof getMockStreamResult>,
        ) => void = () => {};
        const streamMock = vi.fn(
            () =>
                new Promise<ReturnType<typeof getMockStreamResult>>(
                    (resolve) => {
                        resolveStream = resolve;
                    },
                ),
        );
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock),
        );
        const createClient = () =>
            DuckdbWarehouseClient.createForPreAggregate(
                {
                    type: 'duckdb_s3',
                    s3Config: {
                        endpoint: 's3.amazonaws.com',
                        forcePathStyle: false,
                        useSsl: true,
                        scope: ['s3://bucket/external-sources/object.parquet'],
                    },
                },
                {
                    resourceLimits: { memoryLimit: '128MB', threads: 1 },
                    organizationConcurrencyLimit: 1,
                },
            );
        const tags = { organization_uuid: 'external-source-org' };

        const first = createClient().runQuery('SELECT 1', tags);
        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledOnce());
        await expect(createClient().runQuery('SELECT 2', tags)).rejects.toThrow(
            'DuckDB query capacity is full',
        );
        resolveStream(
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        await first;
    });

    describe('external source per-organization slot wait', () => {
        const tags = { organization_uuid: 'external-source-org' };
        let pendingStreams: Map<
            string,
            {
                resolve: (
                    result: ReturnType<typeof getMockStreamResult>,
                ) => void;
                reject: (error: Error) => void;
            }
        >;
        let streamMock: Mock;

        const createClient = (
            acquireTimeoutMs = 5_000,
            processConcurrencyLimit?: number,
        ) =>
            DuckdbWarehouseClient.createForPreAggregate(
                {
                    type: 'duckdb_s3',
                    s3Config: {
                        endpoint: 's3.amazonaws.com',
                        forcePathStyle: false,
                        useSsl: true,
                        scope: ['s3://bucket/external-sources/object.parquet'],
                    },
                },
                {
                    resourceLimits: { memoryLimit: '128MB', threads: 1 },
                    organizationConcurrencyLimit: 1,
                    organizationConcurrencyAcquireTimeoutMs: acquireTimeoutMs,
                    processConcurrencyLimit,
                },
            );

        const startedQueries = () =>
            streamMock.mock.calls.map(([sql]) => String(sql).match(/q\d/)?.[0]);

        const finish = (name: string) => {
            pendingStreams
                .get(name)
                ?.resolve(
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                );
        };

        beforeEach(() => {
            pendingStreams = new Map();
            streamMock = vi.fn(
                (sql: string) =>
                    new Promise<ReturnType<typeof getMockStreamResult>>(
                        (resolve, reject) => {
                            const name = sql.match(/q\d/)?.[0] ?? sql;
                            pendingStreams.set(name, { resolve, reject });
                        },
                    ),
            );
            createInstanceMock.mockImplementation(async () =>
                createMockConnection(streamMock),
            );
        });

        it('runs a waiting query once a slot frees up within the timeout', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const first = createClient().runQuery("SELECT 'q1' AS val", tags);
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));

            const waiting = createClient().runQuery("SELECT 'q2' AS val", tags);
            await vi.advanceTimersByTimeAsync(4_000);
            expect(startedQueries()).toEqual(['q1']);

            finish('q1');
            await first;
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q2']),
            );
            finish('q2');
            await expect(waiting).resolves.toBeDefined();
        });

        it('fails a waiting query with the capacity error when the timeout passes', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const first = createClient().runQuery("SELECT 'q1' AS val", tags);
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));

            const waiting = createClient()
                .runQuery("SELECT 'q2' AS val", tags)
                .catch((error: unknown) => error);
            await vi.advanceTimersByTimeAsync(5_000);

            const error = await waiting;
            expect(error).toBeInstanceOf(WarehouseQueryError);
            expect(error).toMatchObject({
                message: 'DuckDB query capacity is full. Try again shortly.',
            });
            expect(startedQueries()).toEqual(['q1']);

            finish('q1');
            await first;
        });

        it('holds a query over the process-wide ceiling until any organization frees a slot', async () => {
            const run = (index: number) =>
                createClient(5_000, 2).runQuery(`SELECT 'q${index}' AS val`, {
                    organization_uuid: `org-${index}`,
                });
            const running = [1, 2].map(run);
            await vi.waitFor(() => expect(startedQueries()).toHaveLength(2));

            const third = run(3);
            await new Promise((resolve) => {
                setTimeout(resolve, 50);
            });
            expect(startedQueries()).not.toContain('q3');

            finish('q1');
            await vi.waitFor(() => expect(startedQueries()).toContain('q3'));
            [2, 3].forEach((index) => finish(`q${index}`));
            await Promise.all([...running, third]);
        });

        it('frees the organization slot when the wait for a process slot times out', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const run = (name: string, organization: string) =>
                createClient(5_000, 1).runQuery(`SELECT '${name}' AS val`, {
                    organization_uuid: organization,
                });
            const first = run('q1', 'org-a');
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));

            const timedOut = run('q2', 'org-b').catch(
                (error: unknown) => error,
            );
            await vi.advanceTimersByTimeAsync(5_000);
            expect(await timedOut).toBeInstanceOf(WarehouseQueryError);

            finish('q1');
            await first;
            const next = run('q3', 'org-b');
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q3']),
            );
            finish('q3');
            await expect(next).resolves.toBeDefined();
        });

        it('fails at once on a full process ceiling when there is no wait', async () => {
            const run = (name: string, organization: string) =>
                createClient(0, 1).runQuery(`SELECT '${name}' AS val`, {
                    organization_uuid: organization,
                });
            const first = run('q1', 'org-a');
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));

            await expect(run('q2', 'org-b')).rejects.toBeInstanceOf(
                WarehouseQueryError,
            );

            finish('q1');
            await first;
        });

        it('hands freed slots to waiting queries in arrival order', async () => {
            const first = createClient().runQuery("SELECT 'q1' AS val", tags);
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));
            const second = createClient().runQuery("SELECT 'q2' AS val", tags);
            const third = createClient().runQuery("SELECT 'q3' AS val", tags);
            const fourth = createClient().runQuery("SELECT 'q4' AS val", tags);

            finish('q1');
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q2']),
            );
            finish('q2');
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q2', 'q3']),
            );
            finish('q3');
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q2', 'q3', 'q4']),
            );
            finish('q4');
            await Promise.all([first, second, third, fourth]);
        });

        it('does not let a timed-out query hold or leak a slot', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            const first = createClient().runQuery("SELECT 'q1' AS val", tags);
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));

            const timedOut = createClient(1_000)
                .runQuery("SELECT 'q2' AS val", tags)
                .catch((error: unknown) => error);
            const patient = createClient(10_000).runQuery(
                "SELECT 'q3' AS val",
                tags,
            );
            await vi.advanceTimersByTimeAsync(1_000);
            expect(await timedOut).toBeInstanceOf(WarehouseQueryError);

            finish('q1');
            await first;
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q3']),
            );

            const blocked = createClient(1_000)
                .runQuery("SELECT 'q4' AS val", tags)
                .catch((error: unknown) => error);
            await vi.advanceTimersByTimeAsync(1_000);
            expect(await blocked).toBeInstanceOf(WarehouseQueryError);

            finish('q3');
            await patient;
            const after = createClient(1_000).runQuery(
                "SELECT 'q5' AS val",
                tags,
            );
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q3', 'q5']),
            );
            finish('q5');
            await after;
        });

        it('releases the slot to the next waiting query when a query fails', async () => {
            const failing = createClient()
                .runQuery("SELECT 'q1' AS val", tags)
                .catch((error: unknown) => error);
            await vi.waitFor(() => expect(startedQueries()).toEqual(['q1']));
            const waiting = createClient().runQuery("SELECT 'q2' AS val", tags);

            pendingStreams.get('q1')?.reject(new Error('Query failed'));
            expect(await failing).toBeInstanceOf(Error);
            await vi.waitFor(() =>
                expect(startedQueries()).toEqual(['q1', 'q2']),
            );
            finish('q2');
            await waiting;
        });
    });

    it('should load bundled extensions without runtime installs', async () => {
        const accessMock = vi.spyOn(fs, 'access').mockResolvedValue();
        try {
            const runMock = vi.fn();
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = DuckdbWarehouseClient.createForPreAggregate({
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 's3.eu-west-1.amazonaws.com',
                    region: 'eu-west-1',
                    forcePathStyle: false,
                    useSsl: true,
                },
            });

            await client.runQuery('SELECT 1 AS val');

            expect(runMock).toHaveBeenCalledWith(
                expect.stringContaining(
                    "duckdbExtensions/v1.5.2/httpfs.duckdb_extension';",
                ),
            );
            expect(runMock).toHaveBeenCalledWith(
                expect.stringContaining(
                    "duckdbExtensions/v1.5.2/aws.duckdb_extension';",
                ),
            );
            expect(runMock).not.toHaveBeenCalledWith('INSTALL httpfs;');
            expect(runMock).not.toHaveBeenCalledWith('INSTALL aws;');
        } finally {
            accessMock.mockRestore();
        }
    });

    it('should surface bundled extension load failures', async () => {
        const accessMock = vi.spyOn(fs, 'access').mockResolvedValue();
        try {
            const loadError = new Error('Invalid bundled extension');
            const runMock = vi.fn(async (sql: string) => {
                if (sql.includes('httpfs.duckdb_extension')) {
                    throw loadError;
                }
            });
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = DuckdbWarehouseClient.createForPreAggregate({
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: true,
                    useSsl: false,
                },
            });

            await expect(client.runQuery('SELECT 1 AS val')).rejects.toThrow(
                loadError,
            );
            expect(runMock).not.toHaveBeenCalledWith('INSTALL httpfs;');
        } finally {
            accessMock.mockRestore();
        }
    });

    it('should use static DuckDB S3 credentials when configured', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 'localhost:9000',
                region: 'us-east-1',
                accessKey: 'key',
                secretKey: 'secret',
                forcePathStyle: true,
                useSsl: false,
            },
        });

        await client.runQuery('SELECT 1 AS val');

        expect(runMock).not.toHaveBeenCalledWith('INSTALL aws;');
        expect(runMock).not.toHaveBeenCalledWith('LOAD aws;');

        const secretSql = runMock.mock.calls
            .map(([sql]) => sql as string)
            .find((sql) =>
                sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
            );

        expect(secretSql).not.toContain('PROVIDER credential_chain');
        expect(secretSql).toContain("KEY_ID 'key'");
        expect(secretSql).toContain("SECRET 'secret'");
        expect(secretSql).toContain("URL_STYLE 'path'");
        expect(secretSql).toContain('USE_SSL false');
    });

    it('should treat instanceCacheKey as the shared instance identity', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const clientA = new DuckdbWarehouseClient(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    accessKey: 'key-a',
                    secretKey: 'secret-a',
                    forcePathStyle: true,
                    useSsl: false,
                },
            },
            {
                sharedResourceLimits: {
                    memoryLimit: '3GB',
                },
                instanceCacheKey: 'pre-aggregate-query-instance',
            },
        );
        const clientB = new DuckdbWarehouseClient(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    accessKey: 'key-b',
                    secretKey: 'secret-b',
                    forcePathStyle: true,
                    useSsl: false,
                },
            },
            {
                sharedResourceLimits: {
                    memoryLimit: '6GB',
                    threads: 8,
                },
                instanceCacheKey: 'pre-aggregate-query-instance',
            },
        );

        await clientA.runQuery('SELECT 1 AS val');
        await clientB.runQuery('SELECT 1 AS val');

        expect(createInstanceMock).toHaveBeenCalledTimes(1);
        expect(
            runMock.mock.calls.filter(([sql]) =>
                (sql as string).includes(
                    'CREATE OR REPLACE SECRET __lightdash_s3',
                ),
            ),
        ).toHaveLength(1);
        expect(runMock).not.toHaveBeenCalledWith("SET memory_limit = '6GB';");
        expect(runMock).not.toHaveBeenCalledWith('SET threads = 8;');
    });

    it('widens a shared instance S3 secret in place when a session needs a file outside its scope', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );
        const s3Config = {
            endpoint: 'localhost:9000',
            region: 'us-east-1',
            accessKey: 'key',
            secretKey: 'secret',
            forcePathStyle: true,
            useSsl: false,
        };
        const makeClient = (scope: string[]) =>
            DuckdbWarehouseClient.createForPreAggregate(
                { type: 'duckdb_s3', s3Config: { ...s3Config, scope } },
                { instanceCacheKey: 'pre-aggregate-query-instance:project-a' },
            );
        const secretScopes = () =>
            runMock.mock.calls
                .map(([sql]) => sql as string)
                .filter((sql) =>
                    sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
                )
                .map((sql) => sql.match(/SCOPE \(([^)]*)\)/)?.[1]);

        await makeClient(['s3://bucket/a.parquet']).runQuery('SELECT 1');
        // Same files: the bootstrap secret is left alone
        await makeClient(['s3://bucket/a.parquet']).runQuery('SELECT 1');
        expect(secretScopes()).toEqual(["'s3://bucket/a.parquet'"]);

        // A new file widens the secret once, keeping what other sessions read
        await Promise.all(
            Array.from({ length: 5 }, () =>
                makeClient([
                    's3://bucket/a.parquet',
                    's3://bucket/b.parquet',
                ]).runQuery('SELECT 1'),
            ),
        );
        expect(secretScopes()).toEqual([
            "'s3://bucket/a.parquet'",
            "'s3://bucket/a.parquet', 's3://bucket/b.parquet'",
        ]);

        // A session that only needs the old file never narrows it back
        await makeClient(['s3://bucket/a.parquet']).runQuery('SELECT 1');
        expect(secretScopes()).toHaveLength(2);
        expect(createInstanceMock).toHaveBeenCalledTimes(1);
    });

    it('widens a shared instance S3 secret with a large installed scope', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        const makeClient = (scope: string[]) =>
            DuckdbWarehouseClient.createForPreAggregate(
                {
                    type: 'duckdb_s3',
                    s3Config: {
                        endpoint: 'localhost:9000',
                        region: 'us-east-1',
                        accessKey: 'key',
                        secretKey: 'secret',
                        forcePathStyle: true,
                        useSsl: false,
                        scope,
                    },
                },
                { instanceCacheKey: 'pre-aggregate-query-instance:project-a' },
            );
        const secretScopes = () =>
            runMock.mock.calls
                .map(([sql]) => sql as string)
                .filter((sql) =>
                    sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
                )
                .map((sql) =>
                    sql
                        .match(/SCOPE \(([^)]*)\)/)?.[1]
                        .split(', ')
                        .map((uri) => uri.slice(1, -1)),
                );
        const installed = Array.from(
            { length: 40_000 },
            (_, index) => `s3://bucket/materializations/${index}.parquet`,
        );
        const added = Array.from(
            { length: 5 },
            (_, index) => `s3://bucket/materializations/new-${index}.parquet`,
        );

        await makeClient(installed).runQuery('SELECT 1');
        const started = performance.now();
        await makeClient(installed).runQuery('SELECT 1');
        await Promise.all(
            Array.from({ length: 3 }, () =>
                makeClient([...added, ...installed]).runQuery('SELECT 1'),
            ),
        );
        await makeClient(installed).runQuery('SELECT 1');
        const elapsedMs = performance.now() - started;

        expect(secretScopes()).toEqual([installed, [...installed, ...added]]);
        expect(createInstanceMock).toHaveBeenCalledTimes(1);
        expect(elapsedMs).toBeLessThan(10_000);
    }, 120_000);

    it('restricts an object-storage session to its bucket after loading extensions', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );
        const logger = { info: vi.fn() };
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: true,
                    useSsl: false,
                    scope: [
                        's3://bucket/a.parquet',
                        's3://bucket/b.parquet',
                        's3://other-bucket/c.parquet',
                    ],
                },
            },
            {
                instanceCacheKey: 'pre-aggregate-query-instance:project-a',
                objectStorageOnly: true,
                logger,
                enableQueryProfiling: true,
            },
        );

        await client.runQuery('SELECT 1 AS val');

        const statements = runMock.mock.calls.map(([sql]) => sql as string);
        const indexOf = (needle: string) =>
            statements.findIndex((sql) => sql.includes(needle));
        const allowed = statements.find((sql) =>
            sql.startsWith('SET allowed_directories'),
        );
        expect(allowed).toContain("'s3://bucket/'");
        expect(allowed).toContain("'s3://other-bucket/'");
        expect(allowed).not.toContain('a.parquet');
        expect(statements).toContain('SET enable_external_access = false;');
        expect(indexOf('SET enable_external_access = false;')).toBeGreaterThan(
            indexOf('httpfs'),
        );
        expect(indexOf('SET enable_external_access = false;')).toBeGreaterThan(
            indexOf('CREATE OR REPLACE SECRET __lightdash_s3'),
        );
        expect(indexOf('SET temp_directory')).toBeLessThan(
            indexOf('SET enable_external_access = false;'),
        );
        expect(statements.some((sql) => sql.includes('enable_profiling'))).toBe(
            false,
        );
    });

    it('leaves other shared instances unrestricted', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        const client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: true,
                    useSsl: false,
                    scope: ['s3://bucket/'],
                },
            },
            { instanceCacheKey: 'compose-engine-instance' },
        );

        await client.runQuery('SELECT 1 AS val');

        const statements = runMock.mock.calls.map(([sql]) => sql as string);
        expect(statements).not.toContain('SET enable_external_access = false;');
        expect(
            statements.some((sql) => sql.startsWith('SET allowed_directories')),
        ).toBe(false);
    });

    it('keeps per-project serve instances apart', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock, runMock),
        );
        const makeClient = (projectUuid: string, scope: string[]) =>
            DuckdbWarehouseClient.createForPreAggregate(
                {
                    type: 'duckdb_s3',
                    s3Config: {
                        endpoint: 'localhost:9000',
                        region: 'us-east-1',
                        accessKey: 'key',
                        secretKey: 'secret',
                        forcePathStyle: true,
                        useSsl: false,
                        scope,
                    },
                },
                {
                    instanceCacheKey: `pre-aggregate-query-instance:${projectUuid}`,
                },
            );

        await makeClient('project-a', ['s3://bucket/a.parquet']).runQuery(
            'SELECT 1',
        );
        await makeClient('project-b', ['s3://bucket/b.parquet']).runQuery(
            'SELECT 1',
        );

        expect(createInstanceMock).toHaveBeenCalledTimes(2);
        const secrets = runMock.mock.calls
            .map(([sql]) => sql as string)
            .filter((sql) =>
                sql.includes('CREATE OR REPLACE SECRET __lightdash_s3'),
            );
        expect(secrets).toHaveLength(2);
        expect(secrets[0]).toContain("SCOPE ('s3://bucket/a.parquet')");
        expect(secrets[0]).not.toContain('b.parquet');
        expect(secrets[1]).toContain("SCOPE ('s3://bucket/b.parquet')");
        expect(secrets[1]).not.toContain('a.parquet');
    });

    it('widens a shared instance GCS secret with the token it currently holds', async () => {
        const runMock = vi.fn();
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                runMock,
            ),
        );
        const getAccessToken = vi.fn(async () => 'token');
        const makeClient = (scope: string[]) =>
            DuckdbWarehouseClient.createForPreAggregate(
                {
                    type: 'duckdb_s3',
                    s3Config: {
                        endpoint: 'storage.googleapis.com',
                        forcePathStyle: false,
                        useSsl: true,
                        authMode: 'gcp_oauth',
                        getAccessToken,
                        scope,
                    },
                },
                { instanceCacheKey: 'pre-aggregate-query-instance:project-a' },
            );
        const secrets = () =>
            runMock.mock.calls
                .filter(([sql]) =>
                    (sql as string).includes(
                        'CREATE OR REPLACE SECRET __lightdash_s3',
                    ),
                )
                .map(([sql, params]) => ({
                    scope: (sql as string).match(/SCOPE \(([^)]*)\)/)?.[1],
                    token: (params as string[])[0],
                }));

        await makeClient(['s3://bucket/a.parquet']).runQuery('SELECT 1');
        const afterFirst = secrets().length;
        await makeClient(['s3://bucket/a.parquet']).runQuery('SELECT 1');
        expect(secrets()).toHaveLength(afterFirst);

        await makeClient(['s3://bucket/b.parquet']).runQuery('SELECT 1');
        expect(secrets()).toHaveLength(afterFirst + 1);
        expect(secrets().at(-1)).toEqual({
            scope: "'s3://bucket/a.parquet', 's3://bucket/b.parquet'",
            token: 'token',
        });
    });

    it('locks a shared instance once and only sets resource limits per query', async () => {
        const bootstrapRunMock = vi.fn();
        const queryRunMock = vi.fn().mockResolvedValue(PARSED_SQL_RESULT);
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const connectMock = vi
            .fn()
            .mockResolvedValueOnce({
                run: bootstrapRunMock,
                closeSync: vi.fn(),
                disconnectSync: vi.fn(),
            })
            .mockResolvedValueOnce({
                run: queryRunMock,
                stream: streamMock,
                extractStatements: createMockExtractStatements(),
                closeSync: vi.fn(),
                disconnectSync: vi.fn(),
            });
        createInstanceMock.mockResolvedValue({
            connect: connectMock,
            closeSync: vi.fn(),
        });

        const client = new DuckdbWarehouseClient(undefined, {
            instanceCacheKey: 'shared-query-hardening',
            sharedResourceLimits: { memoryLimit: '256MB', threads: 1 },
        });

        await client.runQuery('SELECT 1 AS val');

        expect(
            bootstrapRunMock.mock.calls.map(([sql]) => sql).slice(-2),
        ).toEqual([
            "SET allowed_configs = ['TimeZone', 'memory_limit', 'threads'];",
            'SET lock_configuration = true;',
        ]);
        expect(queryRunMock.mock.calls.map(([sql]) => sql)).toEqual([
            "SET memory_limit = '256MB';",
            'SET threads = 1;',
            'SELECT json_serialize_sql($1::VARCHAR)::VARCHAR AS ast',
            'SELECT json_serialize_plan($1::VARCHAR)::VARCHAR AS plan',
        ]);
    });

    it('points httpfs at the CA bundle the session config names', async () => {
        const bootstrapRunMock = vi.fn();
        const queryRunMock = vi.fn().mockResolvedValue(PARSED_SQL_RESULT);
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const connectMock = vi
            .fn()
            .mockResolvedValueOnce({
                run: bootstrapRunMock,
                closeSync: vi.fn(),
                disconnectSync: vi.fn(),
            })
            .mockResolvedValueOnce({
                run: queryRunMock,
                stream: streamMock,
                extractStatements: createMockExtractStatements(),
                closeSync: vi.fn(),
                disconnectSync: vi.fn(),
            });
        createInstanceMock.mockResolvedValue({
            connect: connectMock,
            closeSync: vi.fn(),
        });

        const client = new DuckdbWarehouseClient(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'results.example.com',
                    region: 'eu-west-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: false,
                    useSsl: true,
                    caCertFile: '/etc/ssl/certs/ca-certificates.crt',
                },
            },
            { instanceCacheKey: 'ca-bundle-session' },
        );

        await client.runQuery('SELECT 1 AS val');

        expect(bootstrapRunMock).toHaveBeenCalledWith(
            "SET ca_cert_file = '/etc/ssl/certs/ca-certificates.crt';",
        );
    });

    it('points httpfs at the configured CA bundle in isolated sessions', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'results.example.com',
                    region: 'eu-west-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: false,
                    useSsl: true,
                    caCertFile: '/etc/ssl/private-ca.pem',
                },
            },
            { resourceLimits: { memoryLimit: '64MB', threads: 1 } },
        );

        await client.runQuery('SELECT 1 AS val');

        expect(runMock).toHaveBeenCalledWith(
            "SET ca_cert_file = '/etc/ssl/private-ca.pem';",
        );
    });

    it('confines embedded user queries without writing profiles to local files', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const logger = { info: vi.fn() };

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.EMBEDDED,
                dataset: 'jaffle_shop',
            },
            { logger },
        );
        await client.runQuery('SELECT 1 AS val');

        expect(createInstanceMock).toHaveBeenCalledWith(
            expect.stringContaining('jaffle_shop.duckdb'),
            {
                allow_persistent_secrets: 'false',
                access_mode: 'READ_ONLY',
                memory_limit: '256MB',
                threads: '1',
            },
        );

        const statements = runMock.mock.calls.map(([sql]) => sql);
        const lockIndex = statements.indexOf('SET lock_configuration = true;');
        expect(statements[lockIndex - 1]).toBe(
            "SET allowed_configs = ['TimeZone', 'disabled_filesystems'];",
        );
        expect(
            statements.indexOf("SET disabled_filesystems = 'LocalFileSystem';"),
        ).toBeGreaterThan(lockIndex);
        expect(runMock).not.toHaveBeenCalledWith(
            "PRAGMA enable_profiling='json';",
        );
    });

    it('runs a queued embedded query once a same-organization holder releases', async () => {
        const pendingStreams: Array<
            (result: ReturnType<typeof getMockStreamResult>) => void
        > = [];
        const streamMock = vi.fn(
            (_sql: string) =>
                new Promise<ReturnType<typeof getMockStreamResult>>(
                    (resolve) => {
                        pendingStreams.push(resolve);
                    },
                ),
        );

        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock),
        );

        const createClient = () =>
            new DuckdbWarehouseClient(
                {
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.EMBEDDED,
                    dataset: 'jaffle_shop',
                },
                { embeddedQueryTimeoutMs: 60_000 },
            );
        const tags = { organization_uuid: 'organization-1' };
        const queries = Array.from({ length: 6 }, (_, index) =>
            createClient().runQuery(`SELECT ${index + 1} AS val`, tags),
        );

        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(4));
        expect(createInstanceMock).toHaveBeenCalledTimes(4);

        pendingStreams[0](
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        await queries[0];

        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(5));
        expect(createInstanceMock).toHaveBeenCalledTimes(5);
        expect(streamMock.mock.calls[4]?.[0]).toContain('SELECT 5 AS val');

        pendingStreams[1](
            getMockStreamResult([[{ val: 2 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        await queries[1];

        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(6));
        expect(createInstanceMock).toHaveBeenCalledTimes(6);
        expect(streamMock.mock.calls[5]?.[0]).toContain('SELECT 6 AS val');

        pendingStreams.forEach((resolve) =>
            resolve(
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            ),
        );
        await Promise.all(queries.slice(1));
    });

    it('times out a queued embedded query with the existing capacity error', async () => {
        vi.useFakeTimers();
        const pendingStreams: Array<
            (result: ReturnType<typeof getMockStreamResult>) => void
        > = [];
        const streamMock = vi.fn(
            () =>
                new Promise<ReturnType<typeof getMockStreamResult>>(
                    (resolve) => {
                        pendingStreams.push(resolve);
                    },
                ),
        );
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock),
        );

        const createClient = () =>
            new DuckdbWarehouseClient(
                {
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.EMBEDDED,
                    dataset: 'jaffle_shop',
                },
                { embeddedQueryTimeoutMs: 60_000 },
            );
        const tags = { organization_uuid: 'organization-1' };
        const activeQueries = Array.from({ length: 4 }, (_, index) =>
            createClient().runQuery(`SELECT ${index + 1} AS val`, tags),
        );
        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(4));

        const queuedQuery = createClient().runQuery('SELECT 5 AS val', tags);
        const capacityError = queuedQuery.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(15_000);

        const error = await capacityError;
        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect(error).toMatchObject({
            message: 'Playground query capacity is full. Try again shortly.',
        });
        expect(createInstanceMock).toHaveBeenCalledTimes(4);

        pendingStreams.forEach((resolve) =>
            resolve(
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            ),
        );
        await Promise.all(activeQueries);
    });

    it('returns embedded capacity when a query throws', async () => {
        const pendingStreams: Array<
            (result: ReturnType<typeof getMockStreamResult>) => void
        > = [];
        const streamMock = vi.fn((sql: string) => {
            if (sql.includes('SELECT 4')) {
                return Promise.reject(new Error('Query failed'));
            }

            return new Promise<ReturnType<typeof getMockStreamResult>>(
                (resolve) => {
                    pendingStreams.push(resolve);
                },
            );
        });
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock),
        );

        const createClient = () =>
            new DuckdbWarehouseClient({
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.EMBEDDED,
                dataset: 'jaffle_shop',
            });
        const tags = { organization_uuid: 'organization-1' };
        const activeQueries = Array.from({ length: 3 }, (_, index) =>
            createClient().runQuery(`SELECT ${index + 1} AS val`, tags),
        );
        const failedQuery = createClient().runQuery('SELECT 4 AS val', tags);

        await expect(failedQuery).rejects.toThrow('Query failed');

        const nextQuery = createClient().runQuery('SELECT 5 AS val', tags);
        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(5));

        pendingStreams.forEach((resolve) =>
            resolve(
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            ),
        );
        await Promise.all([...activeQueries, nextQuery]);
    });

    it('returns the global slot when organization capacity times out', async () => {
        vi.useFakeTimers();
        const pendingStreams: Array<
            (result: ReturnType<typeof getMockStreamResult>) => void
        > = [];
        const streamMock = vi.fn(
            () =>
                new Promise<ReturnType<typeof getMockStreamResult>>(
                    (resolve) => {
                        pendingStreams.push(resolve);
                    },
                ),
        );
        createInstanceMock.mockImplementation(async () =>
            createMockConnection(streamMock),
        );

        const createClient = () =>
            new DuckdbWarehouseClient(
                {
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.EMBEDDED,
                    dataset: 'jaffle_shop',
                },
                { embeddedQueryTimeoutMs: 60_000 },
            );
        const organizationOneTags = {
            organization_uuid: 'organization-1',
        };
        const organizationTwoTags = {
            organization_uuid: 'organization-2',
        };
        const organizationOneQueries = Array.from({ length: 4 }, (_, index) =>
            createClient().runQuery(
                `SELECT ${index + 1} AS val`,
                organizationOneTags,
            ),
        );
        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(4));

        const timedOutQuery = createClient().runQuery(
            'SELECT 5 AS val',
            organizationOneTags,
        );
        const capacityError = timedOutQuery.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(15_000);

        await expect(capacityError).resolves.toMatchObject({
            name: 'WarehouseQueryError',
            message: 'Playground query capacity is full. Try again shortly.',
        });

        const organizationTwoQueries = Array.from({ length: 4 }, (_, index) =>
            createClient().runQuery(
                `SELECT ${index + 6} AS val`,
                organizationTwoTags,
            ),
        );
        await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(8));

        pendingStreams.forEach((resolve) =>
            resolve(
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            ),
        );
        await Promise.all([
            ...organizationOneQueries,
            ...organizationTwoQueries,
        ]);
    });

    it('logs structured profiles for non-embedded queries and reports metrics', async () => {
        const runMock = vi.fn(async (sql: string) => {
            const match = sql.match(/^PRAGMA profiling_output='(.+)';$/);
            if (match) {
                await fs.writeFile(
                    match[1],
                    JSON.stringify({
                        latency: 4.747,
                        cpu_time: 4.731,
                        rows_returned: 68,
                        total_bytes_read: 20225287,
                        children: [
                            {
                                operator_name: 'READ_PARQUET ',
                                operator_timing: 4.632,
                                operator_cardinality: 9905024,
                                children: [],
                            },
                            {
                                operator_name: 'READ_JSON_AUTO',
                                operator_timing: 0.05,
                                operator_cardinality: 10,
                                children: [],
                            },
                        ],
                    }),
                );
            }
        });
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const logger = { info: vi.fn() };
        const onQueryProfile = vi.fn();

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(undefined, {
            logger,
            enableQueryProfiling: true,
            onQueryProfile,
        });
        await client.runQuery('SELECT 1 AS val', {
            query_uuid: 'query-123',
            chart_uuid: 'chart-123',
            dashboard_uuid: 'dashboard-123',
            query_context: QueryExecutionContext.DASHBOARD,
        });

        expect(logger.info).toHaveBeenCalledWith(
            expect.stringContaining(
                'DuckDB query profile: latency=4747ms cpu=4731ms',
            ),
            expect.objectContaining({
                query_uuid: 'query-123',
                chart_uuid: 'chart-123',
                dashboard_uuid: 'dashboard-123',
                query_context: QueryExecutionContext.DASHBOARD,
                latencyMs: 4747,
                cpuMs: 4731,
                waitMs: 16,
                readParquetMs: 4632,
                rowsScanned: 9905024,
                rowsReturned: 68,
                bytesRead: 20225287,
                scanAmplification: 9905024 / 68,
            }),
        );
        expect(onQueryProfile).toHaveBeenCalledWith(
            expect.objectContaining({
                latencyMs: 4747,
                readParquetMs: 4632,
                readJsonMs: 50,
                bytesRead: 20225287,
            }),
        );
        expect(runMock).not.toHaveBeenCalledWith(
            "SET disabled_filesystems = 'LocalFileSystem';",
        );
        expect(runMock).toHaveBeenCalledWith("PRAGMA enable_profiling='json';");
    });

    it('does not enable query profiling for a logger without the opt-in flag', async () => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const logger = { info: vi.fn() };

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(undefined, { logger });
        await client.runQuery('SELECT 1 AS val');

        expect(runMock).not.toHaveBeenCalledWith(
            "PRAGMA enable_profiling='json';",
        );
        expect(logger.info).not.toHaveBeenCalledWith(
            expect.stringContaining('DuckDB query profile:'),
            expect.anything(),
        );
    });

    it('logs raw profile timings when DuckDB reports cpu above latency', async () => {
        const runMock = vi.fn(async (sql: string) => {
            const match = sql.match(/^PRAGMA profiling_output='(.+)';$/);
            if (match) {
                await fs.writeFile(
                    match[1],
                    JSON.stringify({
                        latency: 0.002,
                        cpu_time: 0.004,
                        rows_returned: 123,
                        total_bytes_read: 0,
                        children: [],
                    }),
                );
            }
        });
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );
        const logger = { info: vi.fn() };

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(undefined, {
            logger,
            enableQueryProfiling: true,
        });
        await client.runQuery('SELECT 1 AS val');

        expect(logger.info).toHaveBeenCalledWith(
            expect.stringContaining(
                'DuckDB query profile: latency=2ms cpu=4ms wait=-2ms',
            ),
            expect.objectContaining({
                latencyMs: 2,
                cpuMs: 4,
                waitMs: -2,
            }),
        );
    });

    describe('SQL security validation', () => {
        it.each([
            {
                name: 'SET statements',
                sql: "SET s3_endpoint = 'attacker.com'",
                statementType: 20,
            },
            {
                name: 'COPY statements',
                sql: "COPY t TO '/tmp/data.csv'",
                statementType: 11,
            },
            {
                name: 'ATTACH statements',
                sql: "ATTACH DATABASE 'file.db'",
                statementType: 25,
            },
            {
                name: 'EXPLAIN statements',
                sql: 'EXPLAIN SELECT * FROM users',
                statementType: 4,
            },
        ])('should reject $name', async ({ sql, statementType }) => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, vi.fn(), {
                    extractStatements: createMockExtractStatements({
                        statementType,
                    }),
                }),
            );

            const client = new DuckdbWarehouseClient();
            await expect(client.runQuery(sql)).rejects.toThrow(
                'SQL validation error: only SELECT statements are allowed',
            );
            expect(streamMock).not.toHaveBeenCalled();
        });

        it('should reject multiple statements', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, vi.fn(), {
                    extractStatements: createMockExtractStatements({
                        count: 2,
                    }),
                }),
            );

            const client = new DuckdbWarehouseClient();
            await expect(
                client.runQuery('SELECT 1; DROP TABLE users'),
            ).rejects.toThrow(
                'SQL validation error: multiple SQL statements are not allowed',
            );
        });

        it.each([
            'current_setting',
            'duckdb_settings',
            'duckdb_secrets',
            'which_secret',
            'query',
            'query_table',
            'json_serialize_sql',
            'json_deserialize_sql',
            'json_execute_serialized_sql',
            'write_log',
            'enable_logging',
            'disable_logging',
            'truncate_duckdb_logs',
        ])('should reject queries with %s()', async (blockedFunction) => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const runMock = vi.fn(async () =>
                parsedSqlResultWithNode({ function_name: blockedFunction }),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient();
            await expect(
                client.runQuery(`SELECT * FROM ${blockedFunction}()`),
            ).rejects.toThrow(
                `SQL validation error: function '${blockedFunction}' is not allowed`,
            );
        });

        it.each([
            'read_csv',
            'read_csv_auto',
            'read_json',
            'read_json_auto',
            'read_json_objects',
            'read_json_objects_auto',
            'read_ndjson',
            'read_ndjson_auto',
            'read_ndjson_objects',
            'read_ndjson_objects_auto',
            'read_parquet',
            'read_text',
            'read_blob',
            'read_xlsx',
            'read_duckdb',
            'parquet_scan',
            'parquet_metadata',
            'parquet_schema',
            'parquet_file_metadata',
            'parquet_full_metadata',
            'parquet_kv_metadata',
            'parquet_bloom_probe',
            'sniff_csv',
            'glob',
            'sqlite_scan',
            'postgres_scan',
            'mysql_scan',
        ])('should reject user queries with %s()', async (blockedFunction) => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const extractStatementsMock = createMockExtractStatements();
            const runMock = vi.fn(async () =>
                parsedSqlResultWithNode({ function_name: blockedFunction }),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock, {
                    extractStatements: extractStatementsMock,
                }),
            );

            const client = new DuckdbWarehouseClient();
            await expect(
                client.runQuery(`SELECT * FROM ${blockedFunction}('/tmp/a')`),
            ).rejects.toThrow(
                `SQL validation error: function '${blockedFunction}' is not allowed`,
            );
            expect(extractStatementsMock).toHaveBeenCalledOnce();
            expect(streamMock).not.toHaveBeenCalled();
        });

        it.each([
            {
                name: 'a serialized file read',
                sql: "SELECT * FROM json_execute_serialized_sql(json_serialize_sql('SELECT * FROM read_text(''/tmp/lightdash-canary'')'))",
                blockedFunction: 'json_execute_serialized_sql',
            },
            {
                name: 'a chr()-encoded serialized file read',
                sql: `SELECT * FROM json_execute_serialized_sql(json_serialize_sql(${[
                    ...CANARY_FILE_READ_SQL,
                ]
                    .map((char) => `chr(${char.charCodeAt(0)})`)
                    .join(' || ')}))`,
                blockedFunction: 'json_execute_serialized_sql',
            },
            {
                name: 'a pre-built serialized tree',
                sql: `SELECT * FROM json_execute_serialized_sql('{"error":false,"statements":[]}')`,
                blockedFunction: 'json_execute_serialized_sql',
            },
            {
                name: 'a deserialized tree',
                sql: `SELECT json_deserialize_sql('{"error":false,"statements":[]}')`,
                blockedFunction: 'json_deserialize_sql',
            },
            {
                name: 'a quoted, schema-qualified, mixed-case wrapper',
                sql: `SELECT * FROM main."JSON_Execute_Serialized_SQL"('{}')`,
                blockedFunction: 'JSON_Execute_Serialized_SQL',
            },
            {
                name: 'a secret lookup',
                sql: "SELECT * FROM which_secret('s3://lightdash-canary/x', 's3')",
                blockedFunction: 'which_secret',
            },
        ])(
            'should reject $name using its parse tree',
            async ({ sql, blockedFunction }) => {
                const streamMock = vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                );
                const extractStatementsMock = createMockExtractStatements();
                const runMock = vi.fn(async () =>
                    parsedSqlResultWithNode({ function_name: blockedFunction }),
                );

                createInstanceMock.mockResolvedValue(
                    createMockConnection(streamMock, runMock, {
                        extractStatements: extractStatementsMock,
                    }),
                );

                const client = new DuckdbWarehouseClient();
                await expect(client.runQuery(sql)).rejects.toThrow(
                    `SQL validation error: function '${blockedFunction}' is not allowed`,
                );
                expect(extractStatementsMock).toHaveBeenCalledOnce();
                expect(streamMock).not.toHaveBeenCalled();
            },
        );

        it('should reject serialized SQL wrappers on pre-aggregate clients', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const extractStatementsMock = createMockExtractStatements();

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, vi.fn(), {
                    extractStatements: extractStatementsMock,
                }),
            );

            const client =
                DuckdbWarehouseClient.createForPreAggregate(
                    duckdbS3Credentials,
                );
            await expect(
                client.runQuery(
                    `SELECT * FROM json_execute_serialized_sql(json_serialize_sql('${CANARY_FILE_READ_SQL.replace(
                        /'/g,
                        "''",
                    )}'))`,
                ),
            ).rejects.toThrow(
                "SQL validation error: function 'json_execute_serialized_sql' is not allowed",
            );
            expect(extractStatementsMock).not.toHaveBeenCalled();
            expect(streamMock).not.toHaveBeenCalled();
        });

        it('should keep file readers blocked when only S3 is configured', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const extractStatementsMock = createMockExtractStatements();
            const runMock = vi.fn(async () =>
                parsedSqlResultWithNode({ function_name: 'read_parquet' }),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock, {
                    extractStatements: extractStatementsMock,
                }),
            );

            const client = new DuckdbWarehouseClient(duckdbS3Credentials);
            await expect(
                client.runQuery(
                    "SELECT * FROM read_parquet('s3://bucket/data.parquet')",
                ),
            ).rejects.toThrow(
                "SQL validation error: function 'read_parquet' is not allowed",
            );
            expect(extractStatementsMock).toHaveBeenCalledOnce();
            expect(streamMock).not.toHaveBeenCalled();
        });

        it.each([
            {
                format: 'Parquet',
                sql: "SELECT * FROM read_parquet('s3://bucket/data.parquet')",
            },
            {
                format: 'inferred JSONL',
                sql: "SELECT * FROM read_json_auto('s3://bucket/data.jsonl')",
            },
            {
                format: 'typed JSONL',
                sql: "SELECT * FROM read_json('s3://bucket/data.jsonl', format='newline_delimited')",
            },
        ])(
            'should allow pre-aggregate clients to read S3 $format files',
            async ({ sql }) => {
                const rows = [{ val: 1 }];
                const streamMock = vi.fn(async () =>
                    getMockStreamResult([rows], [DUCKDB_TYPE_IDS.INTEGER]),
                );
                const extractStatementsMock = createMockExtractStatements();

                createInstanceMock.mockResolvedValue(
                    createMockConnection(streamMock, vi.fn(), {
                        extractStatements: extractStatementsMock,
                    }),
                );

                const client =
                    DuckdbWarehouseClient.createForPreAggregate(
                        duckdbS3Credentials,
                    );
                const result = await client.runQuery(sql);

                expect(result.rows).toEqual(rows);
                expect(extractStatementsMock).toHaveBeenCalledTimes(1);
                expect(streamMock).toHaveBeenCalledTimes(1);
            },
        );

        it('should keep pre-aggregate queries read-only', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, vi.fn(), {
                    extractStatements: createMockExtractStatements({
                        statementType: 11, // COPY
                    }),
                }),
            );

            const client =
                DuckdbWarehouseClient.createForPreAggregate(
                    duckdbS3Credentials,
                );
            await expect(
                client.runQuery("COPY t TO 's3://bucket/data.parquet'"),
            ).rejects.toThrow(
                'SQL validation error: only SELECT statements are allowed',
            );
            expect(streamMock).not.toHaveBeenCalled();
        });

        it('should keep secret introspection blocked for pre-aggregate queries', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock),
            );

            const client =
                DuckdbWarehouseClient.createForPreAggregate(
                    duckdbS3Credentials,
                );
            await expect(
                client.runQuery(
                    "SELECT current_setting('s3_secret_access_key')",
                ),
            ).rejects.toThrow(
                "SQL validation error: function 'current_setting' is not allowed",
            );
            expect(streamMock).not.toHaveBeenCalled();
        });

        it.each(['read_parquet', 'read_json_auto'])(
            'should reject quoted-identifier calls to "%s"()',
            async (blockedFunction) => {
                const streamMock = vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                );
                const runMock = vi.fn(async () =>
                    parsedSqlResultWithNode({ function_name: blockedFunction }),
                );

                createInstanceMock.mockResolvedValue(
                    createMockConnection(streamMock, runMock),
                );

                const client = new DuckdbWarehouseClient();
                await expect(
                    client.runQuery(
                        `SELECT * FROM "${blockedFunction}"('/tmp/a')`,
                    ),
                ).rejects.toThrow(
                    `SQL validation error: function '${blockedFunction}' is not allowed`,
                );
                expect(streamMock).not.toHaveBeenCalled();
            },
        );

        it('should reject schema-qualified calls to file functions', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const runMock = vi.fn(async () =>
                parsedSqlResultWithNode({ function_name: 'read_json_auto' }),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient();
            await expect(
                client.runQuery(
                    "SELECT * FROM main.read_json_auto('/tmp/a.json')",
                ),
            ).rejects.toThrow(
                "SQL validation error: function 'read_json_auto' is not allowed",
            );
            expect(streamMock).not.toHaveBeenCalled();
        });

        it('should reject user queries that use file table paths', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );
            const runMock = vi.fn(async () =>
                parsedSqlResultWithNode({
                    type: 'BASE_TABLE',
                    table_name: '/tmp/data.parquet',
                }),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient();
            await expect(
                client.runQuery("SELECT * FROM '/tmp/data.parquet'"),
            ).rejects.toThrow(
                'SQL validation error: file table paths are not allowed',
            );
            expect(streamMock).not.toHaveBeenCalled();
        });

        it('should ignore blocked functions inside SQL comments', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock),
            );

            const client = new DuckdbWarehouseClient();
            // Should NOT throw because current_setting is in a comment
            const result = await client.runQuery(
                "SELECT 1 -- current_setting('s3_secret_access_key')",
            );
            expect(result.rows).toEqual([{ val: 1 }]);
        });

        it('should ignore blocked file readers inside SQL comments', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult([[{ val: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock),
            );

            const client = new DuckdbWarehouseClient();
            const result = await client.runQuery(
                "SELECT 1 -- SELECT * FROM read_parquet('/tmp/data.parquet')",
            );
            expect(result.rows).toEqual([{ val: 1 }]);
        });

        it('should allow COPY statements in runSql', async () => {
            const streamMock = vi.fn();
            const runMock = vi.fn();

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock, {
                    extractStatements: createMockExtractStatements({
                        statementType: 10, // COPY
                    }),
                }),
            );

            const client = new DuckdbWarehouseClient();
            await client.runSql(
                "COPY table TO 's3://bucket/data.parquet' (FORMAT PARQUET)",
            );
            expect(runMock).toHaveBeenCalledWith(
                "COPY table TO 's3://bucket/data.parquet' (FORMAT PARQUET)",
            );
        });

        it('should allow internal SQL to read staged files', async () => {
            const streamMock = vi.fn();
            const runMock = vi.fn();

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient();
            await client.runSql(
                "CREATE TABLE staged AS SELECT * FROM read_parquet('s3://bucket/data.parquet')",
            );
            expect(runMock).toHaveBeenCalledWith(
                "CREATE TABLE staged AS SELECT * FROM read_parquet('s3://bucket/data.parquet')",
            );
        });

        it.each([
            {
                name: 'SET statements',
                sql: "SET s3_endpoint = 'attacker.com'",
                statementType: 20,
            },
            {
                name: 'ATTACH statements',
                sql: "ATTACH DATABASE 'file.db'",
                statementType: 25,
            },
            {
                name: 'LOAD statements',
                sql: "LOAD 'malicious_extension'",
                statementType: 21,
            },
        ])('should reject $name in runSql', async ({ sql, statementType }) => {
            const streamMock = vi.fn();
            const runMock = vi.fn();

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock, {
                    extractStatements: createMockExtractStatements({
                        statementType,
                    }),
                }),
            );

            const client = new DuckdbWarehouseClient();
            await expect(client.runSql(sql)).rejects.toThrow(
                `SQL validation error: statement type ${statementType} is not allowed in internal SQL`,
            );
            expect(runMock).not.toHaveBeenCalledWith(sql);
        });

        it('should reject introspection functions in runSql', async () => {
            const streamMock = vi.fn();
            const runMock = vi.fn();

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient();
            await expect(
                client.runSql(
                    "COPY (SELECT current_setting('s3_secret_access_key')) TO '/tmp/out.csv'",
                ),
            ).rejects.toThrow(
                "SQL validation error: function 'current_setting' is not allowed",
            );
            expect(runMock).not.toHaveBeenCalledWith(
                "COPY (SELECT current_setting('s3_secret_access_key')) TO '/tmp/out.csv'",
            );
        });

        it('should allow valid SELECT queries', async () => {
            const streamMock = vi.fn(async () =>
                getMockStreamResult(
                    [[{ id: 1, name: 'test' }]],
                    [DUCKDB_TYPE_IDS.INTEGER, DUCKDB_TYPE_IDS.VARCHAR],
                ),
            );

            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock),
            );

            const client = new DuckdbWarehouseClient();
            const result = await client.runQuery(
                'SELECT id, name FROM users WHERE id = 1',
            );
            expect(result.rows).toEqual([{ id: 1, name: 'test' }]);
        });
    });

    it.each([
        {
            name: 'pass encoded token in SaaS-mode connection string for MotherDuck',
            credentials: {
                type: WarehouseTypes.DUCKDB as const,
                connectionType: DuckdbConnectionType.MOTHERDUCK as const,
                database: 'my_database',
                schema: 'main',
                token: 'my_motherduck_token+with=symbols',
            },
            expectedPath:
                'md:my_database?motherduck_token=my_motherduck_token%2Bwith%3Dsymbols&saas_mode=true',
        },
        {
            name: 'encode MotherDuck database names before adding connection parameters',
            credentials: {
                type: WarehouseTypes.DUCKDB as const,
                connectionType: DuckdbConnectionType.MOTHERDUCK as const,
                database: 'analytics?motherduck_token=other&saas_mode=false',
                schema: 'main',
                token: 'my_motherduck_token',
            },
            expectedPath:
                'md:analytics%3Fmotherduck_token%3Dother%26saas_mode%3Dfalse?motherduck_token=my_motherduck_token&saas_mode=true',
        },
    ])('should $name', async ({ credentials, expectedPath }) => {
        const runMock = vi.fn();
        const streamMock = vi.fn(async () =>
            getMockStreamResult([[{ id: 1 }]], [DUCKDB_TYPE_IDS.INTEGER]),
        );

        createInstanceMock.mockResolvedValue(
            createMockConnection(streamMock, runMock),
        );

        const client = new DuckdbWarehouseClient(credentials);

        await client.runQuery('SELECT 1 AS id');

        expect(createInstanceMock).toHaveBeenCalledWith(expectedPath, {
            allow_persistent_secrets: 'false',
        });
        expect(runMock).not.toHaveBeenCalledWith(
            expect.stringContaining('allow_community_extensions'),
        );
        expect(runMock).not.toHaveBeenCalledWith(
            expect.stringContaining('autoinstall_known_extensions'),
        );
        expect(runMock).not.toHaveBeenCalledWith(
            expect.stringContaining('autoload_known_extensions'),
        );
        expect(runMock).not.toHaveBeenCalledWith(
            expect.stringContaining('allow_unredacted_secrets'),
        );
    });

    it('should require a MotherDuck token for direct DuckDB connections', () => {
        expect(
            () =>
                new DuckdbWarehouseClient({
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.MOTHERDUCK,
                    database: 'my_database',
                    schema: 'main',
                    token: '',
                }),
        ).toThrow(
            'MotherDuck token is required for DuckDB warehouse connections',
        );
    });

    it('should expose the configured start of week', () => {
        const client = new DuckdbWarehouseClient({
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.MOTHERDUCK,
            database: 'analytics',
            schema: 'main',
            token: 'motherduck_token',
            startOfWeek: WeekDay.SUNDAY,
        });

        expect(client.getStartOfWeek()).toBe(WeekDay.SUNDAY);
    });

    it('should default getFields database to the configured DuckDB database', async () => {
        const runMock = vi.fn(async () => ({
            getRowObjects: async () => [
                {
                    column_name: 'order_id',
                    data_type: 'INTEGER',
                },
                {
                    column_name: 'created_at',
                    data_type: 'TIMESTAMP',
                },
            ],
        }));

        createInstanceMock.mockResolvedValue(
            createMockConnection(vi.fn(), runMock),
        );

        const client = new DuckdbWarehouseClient({
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.MOTHERDUCK,
            database: 'analytics',
            schema: 'main',
            token: 'motherduck_token',
        });

        const result = await client.getFields('orders');

        expect(runMock).toHaveBeenCalledWith(
            expect.stringContaining("WHERE table_catalog = 'analytics'"),
        );
        expect(result).toEqual({
            analytics: {
                main: {
                    orders: {
                        order_id: DimensionType.NUMBER,
                        created_at: DimensionType.TIMESTAMP,
                    },
                },
            },
            __lightdashTimestampDomains: {
                analytics: {
                    main: { orders: { created_at: 'naive' } },
                },
            },
        });
    });

    describe('DuckLake bootstrap', () => {
        const captureRunMock = () =>
            vi.fn().mockResolvedValue({
                getRowObjects: async () => [
                    {
                        ast: '{"error":false,"statements":[{}]}',
                        plan: '{"error":false,"plans":[{}]}',
                        explain_value: 'PROJECTION',
                    },
                ],
            });

        const collectStatements = (runMock: Mock): string[] =>
            runMock.mock.calls.map((c) => c[0] as string);

        beforeEach(() => {
            vi.spyOn(ducklakeKillSwitch, 'assertEnabled').mockImplementation(
                () => undefined,
            );
        });

        it('attaches a postgres-catalog + S3 DuckLake in the correct order', async () => {
            const runMock = captureRunMock();
            const streamMock = vi.fn(async () => getMockStreamResult([[]], []));
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient({
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.DUCKLAKE,
                schema: 'main',
                catalogAlias: 'ducklake',
                catalog: {
                    type: DucklakeCatalogType.POSTGRES,
                    host: 'pg.example.com',
                    port: 5432,
                    database: 'catalog',
                    user: 'ducklake_user',
                    password: 'p@ss',
                },
                dataPath: {
                    type: DucklakeDataPathType.S3,
                    url: 's3://my-bucket/path/',
                    accessKeyId: 'AKIAEXAMPLE',
                    secretAccessKey: 'SECRETEXAMPLE',
                    region: 'us-east-1',
                },
            });

            await client.runQuery('SELECT 1');
            const stmts = collectStatements(runMock);
            const joined = stmts.join('\n');

            // No explicit INSTALL/LOAD in DuckLake mode — rely on autoload.
            expect(joined).not.toMatch(/INSTALL httpfs/);
            expect(joined).not.toMatch(/LOAD httpfs/);

            expect(stmts).toEqual(
                expect.arrayContaining([
                    'SET autoinstall_known_extensions = true;',
                    'SET autoload_known_extensions = true;',
                    'SET autoinstall_known_extensions = false;',
                    'SET autoload_known_extensions = false;',
                    'SET allow_community_extensions = false;',
                    'SET allow_unredacted_secrets = false;',
                ]),
            );

            const catalogIdx = stmts.findIndex((s) =>
                /__lightdash_ducklake_catalog/.test(s),
            );
            const dataIdx = stmts.findIndex((s) =>
                /__lightdash_ducklake_data/.test(s),
            );
            const duckLakeSecretIdx = stmts.findIndex((s) =>
                /SECRET __lightdash_ducklake\s/.test(s),
            );
            const attachIdx = stmts.findIndex((s) =>
                s.startsWith("ATTACH 'ducklake:__lightdash_ducklake'"),
            );

            expect(catalogIdx).toBeGreaterThanOrEqual(0);
            expect(dataIdx).toBeGreaterThan(catalogIdx);
            expect(duckLakeSecretIdx).toBeGreaterThan(dataIdx);
            expect(attachIdx).toBeGreaterThan(duckLakeSecretIdx);
            expect(
                stmts.lastIndexOf('SET autoinstall_known_extensions = false;'),
            ).toBeGreaterThan(attachIdx);
            expect(
                stmts.lastIndexOf('SET autoload_known_extensions = false;'),
            ).toBeGreaterThan(attachIdx);

            expect(stmts[catalogIdx]).toMatch(/TYPE postgres/);
            expect(stmts[catalogIdx]).toMatch(/HOST 'pg.example.com'/);
            expect(stmts[catalogIdx]).toMatch(/PASSWORD 'p@ss'/);

            expect(stmts[dataIdx]).toMatch(/TYPE s3/);
            expect(stmts[dataIdx]).toMatch(/KEY_ID 'AKIAEXAMPLE'/);
            expect(stmts[dataIdx]).toMatch(/SCOPE 's3:\/\/my-bucket\/path\/'/);
        });

        it('uses inline ATTACH (no ducklake secret) for SQLite catalog + local data path', async () => {
            const runMock = captureRunMock();
            const streamMock = vi.fn(async () => getMockStreamResult([[]], []));
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = new DuckdbWarehouseClient(
                {
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.DUCKLAKE,
                    schema: 'main',
                    catalog: {
                        type: DucklakeCatalogType.SQLITE,
                        path: '/tmp/ducklake.sqlite',
                    },
                    dataPath: {
                        type: DucklakeDataPathType.LOCAL,
                        path: '/tmp/ducklake-data',
                    },
                },
                { allowDucklakeServerFiles: true },
            );

            await client.runQuery('SELECT 1');
            const stmts = collectStatements(runMock);
            const joined = stmts.join('\n');

            expect(joined).not.toMatch(/__lightdash_ducklake_catalog/);
            expect(joined).not.toMatch(/__lightdash_ducklake_data/);
            expect(joined).not.toMatch(/SECRET __lightdash_ducklake\s/);
            expect(
                stmts.some((s) =>
                    s.startsWith(
                        "ATTACH 'ducklake:sqlite:/tmp/ducklake.sqlite' AS \"ducklake\" (DATA_PATH '/tmp/ducklake-data', READ_ONLY);",
                    ),
                ),
            ).toBe(true);
        });

        it('rejects user SQL that contains ATTACH even in DuckLake mode', async () => {
            const runMock = captureRunMock();
            const streamMock = vi.fn(async () => getMockStreamResult([[]], []));
            const extractStatements = vi.fn(async () => ({
                count: 1,
                prepare: async () => ({
                    statementType: 25, // ATTACH
                    destroySync: vi.fn(),
                }),
            }));
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock, {
                    extractStatements,
                }),
            );

            const client = new DuckdbWarehouseClient(
                {
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.DUCKLAKE,
                    schema: 'main',
                    catalog: {
                        type: DucklakeCatalogType.SQLITE,
                        path: '/tmp/c.sqlite',
                    },
                    dataPath: {
                        type: DucklakeDataPathType.LOCAL,
                        path: '/tmp/d',
                    },
                },
                { allowDucklakeServerFiles: true },
            );

            await expect(
                client.runQuery("ATTACH 'ducklake:evil' AS bad;"),
            ).rejects.toThrow(/only SELECT statements are allowed/);
        });

        const postgresLake = (
            overrides: Partial<CreateDuckdbDucklakeCredentials> = {},
        ): CreateDuckdbDucklakeCredentials => ({
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.DUCKLAKE,
            schema: 'main',
            catalog: {
                type: DucklakeCatalogType.POSTGRES,
                host: 'pg.example.com',
                port: 5432,
                database: 'catalog',
                user: 'user',
                password: 'password',
            },
            dataPath: {
                type: DucklakeDataPathType.S3,
                url: 's3://bucket/path/',
                accessKeyId: 'key',
                secretAccessKey: 'secret',
            },
            ...overrides,
        });

        it.each(['my_lake', '_Lake2'])(
            'accepts the catalog alias %s',
            (catalogAlias) => {
                expect(
                    () =>
                        new DuckdbWarehouseClient(
                            postgresLake({ catalogAlias }),
                        ),
                ).not.toThrow();
            },
        );

        it.each([
            '',
            '1lake',
            'my-lake',
            'lake.raw',
            'lake"',
            '/tmp/lake',
            'main',
            'TEMP',
            'system',
            'memory',
            'pg_catalog',
            'information_schema',
            'pg_settings',
        ])('rejects the catalog alias %j', (catalogAlias) => {
            expect(
                () => new DuckdbWarehouseClient(postgresLake({ catalogAlias })),
            ).toThrow(ParameterError);
        });

        it.each([
            {
                catalog: {
                    type: DucklakeCatalogType.SQLITE as const,
                    path: '/tmp/c.sqlite',
                },
            },
            {
                catalog: {
                    type: DucklakeCatalogType.DUCKDB as const,
                    path: '/tmp/c.duckdb',
                },
            },
            {
                dataPath: {
                    type: DucklakeDataPathType.LOCAL as const,
                    path: '/tmp/d',
                },
            },
        ])('needs the instance to allow server files for %j', (overrides) => {
            expect(
                () => new DuckdbWarehouseClient(postgresLake(overrides)),
            ).toThrow(/does not allow DuckLake catalogs/);
            expect(
                () =>
                    new DuckdbWarehouseClient(postgresLake(overrides), {
                        allowDucklakeServerFiles: true,
                    }),
            ).not.toThrow();
        });

        it.each(['', '  '])(
            'rejects the local data path %j',
            (dataPathValue) => {
                expect(
                    () =>
                        new DuckdbWarehouseClient(
                            postgresLake({
                                dataPath: {
                                    type: DucklakeDataPathType.LOCAL,
                                    path: dataPathValue,
                                },
                            }),
                            { allowDucklakeServerFiles: true },
                        ),
                ).toThrow(/local data path is required/);
            },
        );

        it.each<CreateDuckdbDucklakeCredentials['dataPath']>([
            { type: DucklakeDataPathType.S3, url: 's3://bucket/path/' },
            {
                type: DucklakeDataPathType.S3,
                url: 's3://bucket/path/',
                accessKeyId: 'key',
            },
            { type: DucklakeDataPathType.GCS, url: 'gs://bucket/path/' },
            {
                type: DucklakeDataPathType.AZURE,
                url: 'az://container/path/',
                accountName: 'account',
            },
            { type: DucklakeDataPathType.AZURE, url: 'az://container/path/' },
        ])(
            'needs the instance to allow ambient credentials for %j',
            (dataPath) => {
                expect(
                    () => new DuckdbWarehouseClient(postgresLake({ dataPath })),
                ).toThrow(/requires explicit credentials/);
                expect(
                    () =>
                        new DuckdbWarehouseClient(postgresLake({ dataPath }), {
                            allowDucklakeAmbientCredentials: true,
                        }),
                ).not.toThrow();
            },
        );

        it('uses the credential chain only when the instance allows it', async () => {
            const runMock = captureRunMock();
            createInstanceMock.mockResolvedValue(
                createMockConnection(
                    vi.fn(async () => getMockStreamResult([[]], [])),
                    runMock,
                ),
            );

            await new DuckdbWarehouseClient(
                postgresLake({
                    dataPath: {
                        type: DucklakeDataPathType.S3,
                        url: 's3://bucket/path/',
                    },
                }),
                { allowDucklakeAmbientCredentials: true },
            ).runQuery('SELECT 1');

            expect(collectStatements(runMock).join('\n')).toMatch(
                /PROVIDER credential_chain/,
            );
        });

        it('keeps autoload disabled for non-DuckLake modes', async () => {
            const runMock = captureRunMock();
            const streamMock = vi.fn(async () => getMockStreamResult([[]], []));
            createInstanceMock.mockResolvedValue(
                createMockConnection(streamMock, runMock),
            );

            const client = DuckdbWarehouseClient.createForPreAggregate({
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    forcePathStyle: true,
                    useSsl: false,
                },
            });

            await client.runQuery('SELECT 1');
            const stmts = collectStatements(runMock);

            expect(stmts).toEqual(
                expect.arrayContaining([
                    'SET autoinstall_known_extensions = false;',
                    'SET autoload_known_extensions = false;',
                ]),
            );
            // Regression: existing modes still explicitly INSTALL/LOAD httpfs.
            expect(stmts).toEqual(
                expect.arrayContaining(['INSTALL httpfs;', 'LOAD httpfs;']),
            );
        });
    });
});

describe('in-memory DuckDB credentials', () => {
    beforeEach(() => {
        createInstanceMock.mockReset();
    });

    it.each([
        { name: 'without a token', database: ':memory:', token: '' },
        {
            name: 'with a token',
            database: ':memory:',
            token: 'motherduck_token',
        },
        { name: 'with padding', database: ' :memory: ', token: '' },
    ])(
        'refuses a MotherDuck connection whose database is :memory: $name',
        ({ database, token }) => {
            expect(
                () =>
                    new DuckdbWarehouseClient({
                        type: WarehouseTypes.DUCKDB,
                        connectionType: DuckdbConnectionType.MOTHERDUCK,
                        database,
                        schema: 'main',
                        token,
                    }),
            ).toThrow(ParameterError);
            expect(createInstanceMock).not.toHaveBeenCalled();
        },
    );

    it('still opens an in-memory instance for internal flows', async () => {
        createInstanceMock.mockResolvedValue(
            createMockConnection(
                vi.fn(async () =>
                    getMockStreamResult(
                        [[{ val: 1 }]],
                        [DUCKDB_TYPE_IDS.INTEGER],
                    ),
                ),
                vi.fn().mockResolvedValue({
                    getRowObjects: async () => [
                        {
                            ast: '{"error":false,"statements":[{}]}',
                            plan: '{"error":false,"plans":[{}]}',
                            explain_value: 'PROJECTION',
                        },
                    ],
                }),
            ),
        );
        const client = new DuckdbWarehouseClient(undefined);
        await client.runQuery('SELECT 1 AS val');
        expect(createInstanceMock).toHaveBeenCalledExactlyOnceWith(
            ':memory:',
            expect.any(Object),
        );
    });
});
