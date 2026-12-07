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
        'SELECT name, value FROM duckdb_settings/* /* */ */()',
        'SELECT name, value FROM "duckdb_settings"/* /* */ */()',
        "SELECT E'\\'' AS a, name, value FROM duckdb_settings/**/()",
        'SELECT count(*) FROM duckdb_secrets/* /* */ */()',
        "SELECT * FROM query/* /* */ */('SELECT 1 AS n')",
        "SELECT * FROM query_table/* /* */ */('pg_settings')",
        "SELECT * FROM json_execute_serialized_sql/* /* */ */(json_serialize_sql/* /* */ */('SELECT 1 AS n'))",
        "SELECT current_setting/* /* */ */('temp_directory') AS v",
    ])(
        'refuses blocked functions however the call is written: %s',
        async (sql) => {
            await expect(client.runQuery(sql)).rejects.toThrow(
                /function '\w+' is not allowed/,
            );
        },
    );

    it.each([
        'SELECT * FROM histogram(pg_settings, setting)',
        'SELECT * FROM histogram_values(pg_catalog.pg_settings, name)',
        "SELECT * FROM histogram_values('pg_settings', name)",
        "SELECT * FROM histogram_values('pg' || '_settings', name)",
        'SELECT * FROM histogram(source := pg_settings, col_name := setting)',
        (file: string) => `SELECT * FROM histogram('${file}', n)`,
    ])('refuses histograms of the settings view and of files', async (sql) => {
        await expect(
            client.runQuery(
                typeof sql === 'string'
                    ? sql
                    : sql(path.join(directory, 'rows.json')),
            ),
        ).rejects.toThrow(/function 'histogram(?:_values)?' is not allowed/);
    });

    it.each([
        'SELECT * FROM load_aws_credentials(redact_secret := false)',
        'SELECT * FROM enable_profiling()',
        'SELECT * FROM checkpoint()',
        'SELECT * FROM duckdb_logs()',
        'SELECT * FROM duckdb_variables()',
        "SELECT * FROM glob('/tmp/*')",
        'SELECT * FROM get_md_token()',
        "SELECT * FROM postgres_query('db', 'SELECT 1')",
        "SELECT getvariable('x') AS v",
        'SELECT "current_setting"(\'threads\') AS v',
        'SELECT md_version() AS v',
        "SELECT get_block_size('memory') AS v",
    ])('refuses functions that are not allowed: %s', async (sql) => {
        await expect(client.runQuery(sql)).rejects.toThrow(
            /function '\w+' is not allowed/,
        );
    });

    it.each([
        'SELECT 1 AS n',
        'SELECT n FROM range(3) t(n)',
        'SELECT unnest([1, 2]) AS n',
        'WITH "rows.json-cte" AS (SELECT 1 AS n) SELECT n FROM "rows.json-cte"',
        'WITH t AS (SELECT 1 AS n) SELECT * FROM histogram(t, n)',
        'SELECT 1 /* query( */ AS n',
        'SELECT list_sum([1, 2]) AS n',
        'SELECT unnest([1, 2]) + 1 AS n',
    ])('keeps running ordinary queries: %s', async (sql) => {
        const { rows } = await client.runQuery(sql);
        expect(rows.length).toBeGreaterThan(0);
    });
});

// Real DuckDB instance on the user SQL path, which also refuses file readers
describe('parsed SQL checks on user SQL', () => {
    const client = new DuckdbWarehouseClient();

    afterAll(async () => {
        await client.close();
    });

    it.each([
        "SELECT * FROM read_text/* /* */ */('/etc/hostname')",
        "SELECT E'\\'' AS a, file FROM glob/**/('/tmp/*')",
        'SELECT name, value FROM duckdb_settings/* /* */ */()',
    ])(
        'refuses blocked functions however the call is written: %s',
        async (sql) => {
            await expect(client.runQuery(sql)).rejects.toThrow(
                /function '\w+' is not allowed/,
            );
        },
    );

    it.each([
        "SELECT * FROM read_parquet('/tmp/x.parquet')",
        'SELECT * FROM get_md_token()',
        'SELECT * FROM duckdb_memory()',
    ])('refuses table functions that are not allowed: %s', async (sql) => {
        await expect(client.runQuery(sql)).rejects.toThrow(
            /function '\w+' is not allowed/,
        );
    });

    it('keeps running ordinary queries', async () => {
        const { rows } = await client.runQuery(
            'SELECT n /* read_text( */ FROM range(2) t(n)',
        );
        expect(rows).toHaveLength(2);
    });

    it('keeps running catalog lookups', async () => {
        const { rows } = await client.runQuery(
            'SELECT count(*) AS n FROM duckdb_tables()',
        );
        expect(rows).toHaveLength(1);
    });
});
