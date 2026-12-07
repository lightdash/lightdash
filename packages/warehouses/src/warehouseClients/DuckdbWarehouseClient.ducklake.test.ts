import { DuckDBInstance } from '@duckdb/node-api';
import {
    DuckdbConnectionType,
    DucklakeCatalogType,
    DucklakeDataPathType,
    WarehouseTypes,
} from '@lightdash/common';
import * as fs from 'fs/promises';
import { createServer } from 'http';
import { type AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instances and DuckLake catalogs
describe('DuckLake sessions', () => {
    let directory: string;
    const clients: DuckdbWarehouseClient[] = [];

    const write = async (statements: string[]) => {
        const instance = await DuckDBInstance.create(':memory:');
        const connection = await instance.connect();
        for (const statement of statements) {
            // eslint-disable-next-line no-await-in-loop
            await connection.run(statement);
        }
        connection.closeSync();
        instance.closeSync();
    };

    const createClient = (
        catalog: DucklakeCatalogType.SQLITE | DucklakeCatalogType.DUCKDB,
        schema = 'main',
    ) => {
        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.DUCKLAKE,
                schema,
                catalogAlias: 'lake',
                catalog: {
                    type: catalog,
                    path: path.join(directory, `catalog.${catalog}`),
                },
                dataPath: {
                    type: DucklakeDataPathType.LOCAL,
                    path: path.join(directory, 'data'),
                },
            },
            {
                sharedResourceLimits: { memoryLimit: '64MB', threads: 2 },
                allowDucklakeServerFiles: true,
            },
        );
        clients.push(client);
        return client;
    };

    const createCloudClient = async (endpoint: string) => {
        const catalog = path.join(directory, `cloud-${clients.length}.duckdb`);
        await write([
            `ATTACH 'ducklake:${catalog}' AS lake (DATA_PATH 's3://bucket/lake/')`,
        ]);
        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.DUCKLAKE,
                schema: 'main',
                catalogAlias: 'lake',
                catalog: { type: DucklakeCatalogType.DUCKDB, path: catalog },
                dataPath: {
                    type: DucklakeDataPathType.S3,
                    url: 's3://bucket/lake/',
                    endpoint,
                    region: 'us-east-1',
                    accessKeyId: 'key',
                    secretAccessKey: 'secret',
                    forcePathStyle: true,
                    useSsl: false,
                },
            },
            {
                sharedResourceLimits: { memoryLimit: '64MB', threads: 2 },
                allowDucklakeServerFiles: true,
            },
        );
        clients.push(client);
        return client;
    };

    beforeAll(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ducklake-test-'));
        await fs.writeFile(path.join(directory, 'rows.jsonl'), '{"n":9}\n');
        const attach = (target: string) => [
            `ATTACH 'ducklake:${target}' AS lake (DATA_PATH '${directory}/data', DATA_INLINING_ROW_LIMIT 0)`,
            'CREATE TABLE lake.orders AS SELECT * FROM (VALUES (1), (2)) t(n)',
            'CREATE SCHEMA lake.raw',
            'CREATE TABLE lake.raw.json AS SELECT 1 AS n',
            'CREATE MACRO lake.parquet_source_metadata(x) AS x + 1',
            'CREATE MACRO lake.read_numbers(x) AS TABLE SELECT x AS n',
            'DETACH lake',
        ];
        await write([
            'INSTALL ducklake',
            'INSTALL sqlite',
            ...attach(`sqlite:${directory}/catalog.sqlite`),
            ...attach(`${directory}/catalog.duckdb`),
            `ATTACH '${directory}/other.sqlite' AS other (TYPE sqlite)`,
            'CREATE TABLE other.t AS SELECT 9 AS n',
        ]);
    }, 60_000);

    afterAll(async () => {
        await Promise.all(clients.map((client) => client.close()));
        await fs.rm(directory, { recursive: true, force: true });
    });

    it.each([DucklakeCatalogType.SQLITE, DucklakeCatalogType.DUCKDB] as const)(
        'reads its own tables and nothing else (%s catalog)',
        async (catalog) => {
            const client = createClient(catalog);
            const { rows } = await client.runQuery(
                'SELECT n FROM lake.orders ORDER BY n',
            );
            expect(rows).toEqual([{ n: 1 }, { n: 2 }]);
            const file = path.join(directory, 'rows.jsonl');
            for (const table of [
                `"${file}"`,
                `"${path.join(directory, '*.jsonl')}"`,
                `"${path.relative(process.cwd(), file)}"`,
                `"${path.relative(process.cwd(), file).replace('.jsonl', '')}".jsonl`,
                `"file:${file}"`,
                'package.json',
            ]) {
                // eslint-disable-next-line no-await-in-loop
                await expect(
                    client.runQuery(`SELECT * FROM ${table} AS t("]")`),
                ).rejects.toThrow(/file table paths are not allowed/);
            }
        },
    );

    it('reads files registered in the data path after it starts', async () => {
        const client = createClient(DucklakeCatalogType.SQLITE);
        await client.runQuery('SELECT n FROM lake.orders');
        const file = path.join(directory, 'data', 'existing.parquet');
        await write([
            `ATTACH 'ducklake:sqlite:${directory}/catalog.sqlite' AS lake`,
            'CREATE TABLE lake.existing (n INTEGER)',
            `COPY (SELECT 3::INTEGER AS n) TO '${file}'`,
            `CALL ducklake_add_data_files('lake', 'existing', '${file}')`,
        ]);
        const { rows } = await client.runQuery('SELECT n FROM lake.existing');
        expect(rows).toEqual([{ n: 3 }]);
    });

    it.each([DucklakeCatalogType.SQLITE, DucklakeCatalogType.DUCKDB] as const)(
        'keeps a local session in its data path (%s catalog)',
        async (catalog) => {
            const createInstance = vi.spyOn(DuckDBInstance, 'create');
            const client = createClient(catalog, 'raw');
            try {
                await client.runQuery('SELECT n FROM lake.raw.json');
                // runSql skips the user SQL checks, so this is the session's own limit
                for (const file of [
                    path.join(directory, 'rows.jsonl'),
                    path.join(directory, 'data', '..', 'rows.jsonl'),
                    `${path.join(directory, 'data')}-other/rows.jsonl`,
                ]) {
                    // eslint-disable-next-line no-await-in-loop
                    await expect(
                        client.runSql(`SELECT * FROM "${file}"`),
                    ).rejects.toThrow(/disabled by configuration/);
                }
                const instance = await createInstance.mock.results[0].value;
                const connection = await instance.connect();
                try {
                    await expect(
                        connection.run('SET enable_external_access = true;'),
                    ).rejects.toThrow(/configuration has been locked/);
                } finally {
                    connection.disconnectSync();
                }
            } finally {
                createInstance.mockRestore();
            }
        },
    );

    it('runs a profiling client on a lake another client has already opened', async () => {
        await createClient(DucklakeCatalogType.SQLITE).runQuery(
            'SELECT n FROM lake.orders',
        );
        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.DUCKLAKE,
                schema: 'main',
                catalogAlias: 'lake',
                catalog: {
                    type: DucklakeCatalogType.SQLITE,
                    path: path.join(directory, 'catalog.sqlite'),
                },
                dataPath: {
                    type: DucklakeDataPathType.LOCAL,
                    path: path.join(directory, 'data'),
                },
            },
            {
                sharedResourceLimits: { memoryLimit: '64MB', threads: 2 },
                allowDucklakeServerFiles: true,
                logger: { info: vi.fn() },
                enableQueryProfiling: true,
                onQueryProfile: vi.fn(),
            },
        );
        clients.push(client);
        const { rows } = await client.runQuery('SELECT n FROM lake.orders');
        expect(rows).toHaveLength(2);
    });

    it('reads a local data path under the home directory', async () => {
        // A replacement pattern in the path must stay literal
        const home = path.join(directory, 'home$&');
        await fs.mkdir(home);
        vi.stubEnv('HOME', home);
        try {
            const catalog = path.join(directory, 'home.duckdb');
            await write([
                `ATTACH 'ducklake:${catalog}' AS lake (DATA_PATH '~/home-data', DATA_INLINING_ROW_LIMIT 0)`,
                'CREATE TABLE lake.orders AS SELECT * FROM (VALUES (1), (2)) t(n)',
            ]);
            const client = new DuckdbWarehouseClient(
                {
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.DUCKLAKE,
                    schema: 'main',
                    catalogAlias: 'lake',
                    catalog: {
                        type: DucklakeCatalogType.DUCKDB,
                        path: catalog,
                    },
                    dataPath: {
                        type: DucklakeDataPathType.LOCAL,
                        path: '~/home-data',
                    },
                },
                {
                    sharedResourceLimits: { memoryLimit: '64MB', threads: 2 },
                    allowDucklakeServerFiles: true,
                },
            );
            clients.push(client);
            const { rows } = await client.runQuery(
                'SELECT n FROM lake.orders ORDER BY n',
            );
            expect(rows).toEqual([{ n: 1 }, { n: 2 }]);
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it('keeps server files out of a cloud session, which can still spill to disk', async () => {
        vi.stubEnv('AWS_ACCESS_KEY_ID', 'server-key');
        const createInstance = vi.spyOn(DuckDBInstance, 'create');
        try {
            const client = await createCloudClient('127.0.0.1:1');
            const created = createInstance.mock.results.length;
            // runSql skips the user SQL checks, so this is the session's own limit
            for (const file of [
                `${directory}/rows.jsonl`,
                'http://127.0.0.1:1/t.parquet',
                'https://127.0.0.1:1/t.parquet',
            ]) {
                // eslint-disable-next-line no-await-in-loop
                await expect(
                    client.runSql(`SELECT * FROM "${file}"`),
                ).rejects.toThrow(/disabled by configuration/);
            }
            const { rows } = await client.runQuery(
                'SELECT count(*) AS n FROM (SELECT i, md5(i::VARCHAR) AS h FROM range(1500000) t(i) ORDER BY h)',
            );
            expect(Number(rows[0].n)).toBe(1500000);

            const instance = await createInstance.mock.results[created].value;
            const connection = await instance.connect();
            try {
                const result = await connection.run(
                    "SELECT current_setting('s3_access_key_id') AS key",
                );
                expect(await result.getRowObjects()).toEqual([{ key: '' }]);
                await expect(
                    connection.run('SET enable_external_access = true;'),
                ).rejects.toThrow(/configuration has been locked/);
            } finally {
                connection.disconnectSync();
            }
        } finally {
            createInstance.mockRestore();
            vi.unstubAllEnvs();
        }
    }, 60_000);

    it.each([
        (file: string) =>
            `SELECT * FROM sqlite_scan/* /* */ */('${file}', 't')`,
        (file: string) =>
            `SELECT *, $a$'$a$ FROM sqlite_scan/**/('${file}', 't')`,
        (file: string) =>
            `SELECT * FROM query/* /* */ */('FROM sqlite' || '_scan(''${file}'', ''t'')')`,
        (file: string) => `SELECT json_serialize_plan('FROM "${file}"')`,
        (file: string) =>
            `SELECT * FROM read_postgres_binary('${file}', columns = {'a': 'VARCHAR'})`,
        () => 'SELECT * FROM load_aws_credentials()',
        () => 'SELECT * FROM lake.merge_adjacent_files()',
        () => 'SELECT * FROM pg_catalog.pg_settings',
        () => "SELECT current_setting/* /* */ */('s3_secret_access_key')",
        () =>
            "SELECT * FROM ducklake_delete_orphaned_files('lake', cleanup_all => true)",
        (file: string) =>
            `SELECT * FROM histogram(col_name := lake.n, source := '"${file}"')`,
        (file: string) => `SELECT * FROM histogram('"${file}"', n)`,
        (file: string) => `SELECT * FROM histogram("${file}.csv", n)`,
        (file: string) => `SELECT * FROM histogram("""${file}.csv""", n)`,
        () => 'SELECT * FROM histogram(pg_settings, setting)',
        () => 'SELECT * FROM histogram("pg_catalog.pg_settings", setting)',
        (file: string) => `SELECT * FROM histogram('${file}.csv', n)`,
        () => 'SELECT * FROM histogram("pg_settings.", setting)',
        () => "SELECT * FROM histogram('pg_catalog.pg_settings', setting)",
        () => "SELECT * FROM histogram('pg' || '_settings', setting)",
        () => 'SELECT * FROM histogram(package.json, name)',
        (file: string) => `SELECT * FROM glob/* /* */ */('${file}')`,
        (file: string) =>
            `SELECT * FROM enable_logging(storage = 'file', storage_path = '${file}')`,
    ])(
        'rejects unsafe functions and settings however they are written',
        async (toSql) => {
            await expect(
                createClient(DucklakeCatalogType.SQLITE).runQuery(
                    toSql(path.join(directory, 'other.sqlite')),
                ),
            ).rejects.toThrow(/not allowed/);
        },
    );

    it.each([
        ['an aggregate', 'SELECT cardinality(histogram(n)) FROM lake.orders'],
        ['a table function', 'FROM histogram(lake.orders, n)'],
        ['a table name in a string', `FROM histogram('lake."orders"', n)`],
        [
            'named arguments',
            'FROM histogram(col_name := n, source := lake.orders)',
        ],
        [
            'named arguments in table order',
            'FROM histogram(source := lake.orders, col_name := n)',
        ],
        [
            'a table function on a CTE',
            'WITH "résumé-1" AS (FROM lake.orders) FROM histogram("résumé-1", n)',
        ],
        ['a macro', 'SELECT lake.parquet_source_metadata(n) FROM lake.orders'],
        ['a table macro', 'FROM lake.read_numbers(2)'],
        [
            'a CTE',
            'WITH "orders.json-new" AS (FROM lake.orders) FROM "orders.json-new"',
        ],
        ['a table', 'SELECT * FROM lake.raw.json'],
        ['an infinite number', 'SELECT -1e400, 1e400'],
    ])('allows %s', async (_kind, sql) => {
        const { rows } = await createClient(
            DucklakeCatalogType.SQLITE,
        ).runQuery(sql);
        expect(rows.length).toBeGreaterThan(0);
    });

    it('takes storage settings from the project, not the path', async () => {
        const requests: Record<'own' | 'other', string[]> = {
            own: [],
            other: [],
        };
        const [own, other] = await Promise.all(
            (['own', 'other'] as const).map(async (name) => {
                const server = createServer((request, response) => {
                    requests[name].push(request.url ?? '');
                    response.writeHead(404).end();
                });
                await new Promise<void>((resolve) => {
                    server.listen(0, '127.0.0.1', resolve);
                });
                return {
                    server,
                    host: `127.0.0.1:${(server.address() as AddressInfo).port}`,
                };
            }),
        );
        const client = await createCloudClient(own.host);
        try {
            await expect(
                client.runSql(
                    `SELECT * FROM "s3://bucket/lake/t.parquet?s3_endpoint=${other.host}"`,
                ),
            ).rejects.toThrow(/404/);
            expect(requests.own.length).toBeGreaterThan(0);

            requests.own = [];
            const outside = 's3://bucket/lake/../../elsewhere/t.parquet';
            for (const sql of [
                `SELECT * FROM "${outside}"`,
                `DESCRIBE "${outside}"`,
                `SELECT * FROM "s3://bucket/lake/."."/../elsewhere/t.parquet"`,
                `SELECT * FROM read_parquet/* /* */ */('${outside}')`,
                `SELECT * FROM histogram('"${outside}"', n)`,
            ]) {
                // eslint-disable-next-line no-await-in-loop
                await expect(client.runQuery(sql)).rejects.toThrow(
                    /not allowed/,
                );
            }
            expect(requests).toEqual({ own: [], other: [] });
        } finally {
            own.server.close();
            other.server.close();
        }
    });
});
