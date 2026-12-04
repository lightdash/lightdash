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
    ) => {
        const client = new DuckdbWarehouseClient(
            {
                type: WarehouseTypes.DUCKDB,
                connectionType: DuckdbConnectionType.DUCKLAKE,
                schema: 'main',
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
            { sharedResourceLimits: { memoryLimit: '64MB', threads: 2 } },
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
            for (const file of [
                path.join(directory, 'rows.jsonl'),
                path.join(directory, '*.jsonl'),
                `${directory}/data/../rows.jsonl`,
                `file:${directory}/rows.jsonl`,
            ]) {
                // eslint-disable-next-line no-await-in-loop
                await expect(
                    client.runQuery(`SELECT * FROM "${file}"`),
                ).rejects.toThrow(/file table paths are not allowed/);
                // runSql skips the user SQL checks, so this is the session's own limit
                // eslint-disable-next-line no-await-in-loop
                await expect(
                    client.runSql(`SELECT * FROM "${file}"`),
                ).rejects.toThrow(/disabled by configuration/);
            }
        },
    );

    it('reads files registered outside the data path, before and after it starts', async () => {
        const client = createClient(DucklakeCatalogType.SQLITE);
        const register = (n: number) => {
            const file = path.join(directory, `existing-${n}.parquet`);
            return write([
                `ATTACH 'ducklake:sqlite:${directory}/catalog.sqlite' AS lake`,
                `CREATE TABLE IF NOT EXISTS lake.existing (n INTEGER)`,
                `COPY (SELECT ${n}::INTEGER AS n) TO '${file}'`,
                `CALL ducklake_add_data_files('lake', 'existing', '${file}')`,
            ]);
        };
        // The file is opened late, when rows have already been streamed
        const count = async () => {
            const { rows } = await client.runQuery(
                'SELECT i FROM range(500000) t(i) UNION ALL SELECT n FROM lake.existing',
            );
            return rows.length;
        };
        await register(1);
        expect(await count()).toBe(500001);
        await register(2);
        expect(await Promise.all([count(), count(), count()])).toEqual([
            500002, 500002, 500002,
        ]);
    }, 60_000);

    it('still spills to disk under the memory limit', async () => {
        const { rows } = await createClient(
            DucklakeCatalogType.SQLITE,
        ).runQuery(
            'SELECT count(*) AS n FROM (SELECT i, md5(i::VARCHAR) AS h FROM range(1500000) t(i) ORDER BY h)',
        );
        expect(Number(rows[0].n)).toBe(1500000);
    }, 60_000);

    it.each([
        (file: string) =>
            `SELECT * FROM sqlite_scan/* /* */ */('${file}', 't')`,
        (file: string) =>
            `SELECT *, $a$'$a$ FROM sqlite_scan/**/('${file}', 't')`,
        (file: string) =>
            `SELECT * FROM query/* /* */ */('FROM sqlite' || '_scan(''${file}'', ''t'')')`,
        (file: string) => `SELECT json_serialize_plan('FROM "${file}"')`,
        (file: string) => `SELECT * FROM histogram('"${file}"', n)`,
        (file: string) =>
            `SELECT * FROM enable_logging(storage = 'file', storage_path = '${file}')`,
    ])('rejects file functions however they are written', async (toSql) => {
        await expect(
            createClient(DucklakeCatalogType.SQLITE).runQuery(
                toSql(path.join(directory, 'other.sqlite')),
            ),
        ).rejects.toThrow(/function that is not allowed/);
    });

    it('allows aggregates that share a name with a file function', async () => {
        const { rows } = await createClient(
            DucklakeCatalogType.SQLITE,
        ).runQuery('SELECT cardinality(histogram(n)) AS n FROM lake.orders');
        expect(Number(rows[0].n)).toBe(2);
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
        const catalog = path.join(directory, 'remote.duckdb');
        await write([
            `ATTACH 'ducklake:${catalog}' AS lake (DATA_PATH 's3://bucket/lake/')`,
        ]);
        const client = new DuckdbWarehouseClient({
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.DUCKLAKE,
            schema: 'main',
            catalogAlias: 'lake',
            catalog: { type: DucklakeCatalogType.DUCKDB, path: catalog },
            dataPath: {
                type: DucklakeDataPathType.S3,
                url: 's3://bucket/lake/',
                endpoint: own.host,
                region: 'us-east-1',
                accessKeyId: 'key',
                secretAccessKey: 'secret',
                forcePathStyle: true,
                useSsl: false,
            },
        });
        clients.push(client);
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
