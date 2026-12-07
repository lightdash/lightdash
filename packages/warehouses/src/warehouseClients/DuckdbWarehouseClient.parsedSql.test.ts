import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance on a session that has no engine-level filesystem lockdown
describe('parsed SQL checks on every DuckDB session', () => {
    let directory: string;
    let client: DuckdbWarehouseClient;

    beforeAll(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-parsed-'));
        await fs.writeFile(path.join(directory, 'rows.json'), '{"n":1}\n');
        client = DuckdbWarehouseClient.createForPreAggregate({
            type: 'duckdb_s3',
            s3Config: {
                endpoint: 'localhost:9000',
                region: 'us-east-1',
                accessKey: 'key',
                secretKey: 'secret',
                forcePathStyle: true,
                useSsl: false,
                scope: ['s3://bucket/materialization.parquet'],
            },
        });
    });

    afterAll(async () => {
        await client.close();
        await fs.rm(directory, { recursive: true, force: true });
    });

    it.each([
        'SELECT name, setting FROM pg_settings',
        "SELECT setting FROM pg_settings WHERE name = 'temp_directory'",
        'SELECT count(*) FROM "pg_catalog"."pg_settings"',
        'SELECT count(*) FROM pg_catalog.pg_settings',
    ])('refuses the settings view however it is named: %s', async (sql) => {
        await expect(client.runQuery(sql)).rejects.toThrow(
            /pg_settings is not allowed/,
        );
    });

    it.each([
        (file: string) => `SELECT * FROM '${file}'`,
        (file: string) => `SELECT * FROM "${file}"`,
        (file: string) => `SELECT n FROM "${file}" AS t("n")`,
        (file: string) =>
            `SELECT t.n FROM range(1) t(n) JOIN "${file}" USING (n)`,
    ])('refuses file tables with either quote style', async (toSql) => {
        await expect(
            client.runQuery(toSql(path.join(directory, 'rows.json'))),
        ).rejects.toThrow(/file table paths are not allowed/);
    });

    it.each([
        'SELECT 1 AS n',
        'SELECT n FROM range(3) t(n)',
        'SELECT unnest([1, 2]) AS n',
        'WITH "rows.json-cte" AS (SELECT 1 AS n) SELECT n FROM "rows.json-cte"',
    ])('keeps running ordinary queries: %s', async (sql) => {
        const { rows } = await client.runQuery(sql);
        expect(rows.length).toBeGreaterThan(0);
    });
});
