import type { DuckDBConnection } from '@duckdb/node-api';
import * as fs from 'fs/promises';
import * as http from 'http';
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
        'SELECT * FROM "/etc/hostname"',
        'SELECT * FROM "../rows"',
        'SELECT * FROM "https://example.com/rows"',
        'SELECT * FROM "s3://bucket/rows"',
        'SELECT t.n FROM range(1) t(n) JOIN "/tmp/rows" USING (n)',
    ])('refuses a table named as a path: %s', async (sql) => {
        await expect(client.runQuery(sql)).rejects.toThrow(
            /file table paths are not allowed/,
        );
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
        'SELECT current_query() AS v',
        'SELECT "current_query"() AS v',
        'SELECT current_query_id() AS v',
        'SELECT sleep_ms(2000) AS slept',
        'SELECT pg_sleep(2) AS slept',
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
    it('refuses local file reads hidden in views and scalar macros', async () => {
        const canary = path.join(directory, 'rows.json');
        const cacheKey = 'parsed-sql-local-objects';
        const sharedClient = new DuckdbWarehouseClient(undefined, {
            instanceCacheKey: cacheKey,
        });
        Object.assign(sharedClient, {
            loadExtension: async () => undefined,
        });
        try {
            await sharedClient.runSql(
                `CREATE VIEW local_canary_view AS SELECT * FROM read_text('${canary}')`,
            );
            await sharedClient.runSql(
                'CREATE VIEW nested_canary_view AS SELECT * FROM local_canary_view',
            );
            await sharedClient.runSql(
                `CREATE VIEW mixed_canary_view AS SELECT (SELECT n::VARCHAR FROM read_json('${canary}')) || (SELECT content FROM read_text('${canary}')) AS content`,
            );
            await sharedClient.runSql(
                `CREATE MACRO local_canary_macro() AS (SELECT content FROM read_text('${canary}'))`,
            );
            await expect(
                sharedClient.runQuery('SELECT * FROM local_canary_view'),
            ).rejects.toThrow(/function 'read_text' is not allowed/);
            await expect(
                sharedClient.runQuery('SELECT * FROM nested_canary_view'),
            ).rejects.toThrow(/function 'read_text' is not allowed/);
            await expect(
                sharedClient.runQuery('SELECT * FROM mixed_canary_view'),
            ).rejects.toThrow(/function 'read_text' is not allowed/);
            await expect(
                sharedClient.runQuery('SELECT local_canary_macro() AS content'),
            ).rejects.toThrow(/function 'read_text' is not allowed/);
        } finally {
            await sharedClient.close();
        }
    });

    it('refuses network reads hidden in views before making a request', async () => {
        let requests = 0;
        const server = http.createServer((_request, response) => {
            requests += 1;
            response.end('NETWORK-CANARY');
        });
        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });
        const address = server.address();
        if (!address || typeof address === 'string') {
            throw new Error('No loopback port');
        }
        const url = `http://127.0.0.1:${address.port}/canary`;
        const cacheKey = 'parsed-sql-network-objects';
        const sharedClient = new DuckdbWarehouseClient(undefined, {
            instanceCacheKey: cacheKey,
        });
        Object.assign(sharedClient, {
            loadExtension: async (db: DuckDBConnection) => {
                await db.run('LOAD httpfs');
            },
        });
        try {
            await sharedClient.runSql(
                `CREATE VIEW network_canary_view AS SELECT * FROM read_text('${url}')`,
            );
            await expect(
                sharedClient.runQuery('SELECT * FROM network_canary_view'),
            ).rejects.toThrow(/function 'read_text' is not allowed/);
            expect(requests).toBe(0);
        } finally {
            await sharedClient.close();
            await new Promise<void>((resolve, reject) => {
                server.close((error) => {
                    if (error) reject(error);
                    else resolve();
                });
            });
        }
    });

    it('keeps running ordinary views and macros', async () => {
        const cacheKey = 'parsed-sql-ordinary-objects';
        const sharedClient = new DuckdbWarehouseClient(undefined, {
            instanceCacheKey: cacheKey,
        });
        Object.assign(sharedClient, {
            loadExtension: async () => undefined,
        });
        try {
            await sharedClient.runSql(
                'CREATE VIEW ordinary_view AS SELECT n FROM range(2) t(n)',
            );
            await sharedClient.runSql('CREATE MACRO ordinary_macro() AS 42');

            const view = await sharedClient.runQuery(
                'SELECT * FROM ordinary_view',
            );
            expect(view.rows).toEqual([{ n: '0' }, { n: '1' }]);
            const macro = await sharedClient.runQuery(
                'SELECT ordinary_macro() AS answer',
            );
            expect(macro.rows).toEqual([{ answer: 42 }]);
        } finally {
            await sharedClient.close();
        }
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

// Real DuckDB instance on a session with no storage scope
describe('statement text on a session without storage', () => {
    let client: DuckdbWarehouseClient;

    beforeAll(() => {
        client = new DuckdbWarehouseClient(undefined, {
            resourceLimits: { memoryLimit: '64MB', threads: 1 },
        });
    });

    afterAll(async () => {
        await client.close();
    });

    it.each(['SELECT current_query() AS v', 'SELECT current_query_id() AS v'])(
        'is not returned: %s',
        async (sql) => {
            await expect(client.runQuery(sql)).rejects.toThrow(
                /function 'current_query(?:_id)?' is not allowed/,
            );
        },
    );
});

describe('raw user SQL before trusted reference injection', () => {
    const validate = async (sql: string) =>
        DuckdbWarehouseClient.validateUserSqlFileAccess(sql);

    it('validates several large queries at once', async () => {
        const values = Array.from({ length: 10_000 }, (_, i) => `'${i}-value'`);
        const sql = `SELECT status, SUM(amount) FROM orders WHERE status IN (${values.join()}) GROUP BY 1`;
        const refused = validate("SELECT * FROM read_text('/tmp/canary')");
        const allowed = Promise.all(
            Array.from({ length: 8 }, () => validate(sql)),
        );

        await expect(refused).rejects.toThrow('is not allowed');
        await expect(allowed).resolves.toHaveLength(8);
    });

    it.each([
        {
            name: 'an escaped E string followed by a line comment',
            sql: String.raw`SELECT E'x\'--' AS marker, * FROM read_json('s3://bucket/second.jsonl')`,
            error: "function 'read_json' is not allowed",
        },
        {
            name: 'an escaped E string followed by a block comment',
            sql: String.raw`SELECT E'x\'/*' AS marker, * FROM read_json('s3://bucket/second.jsonl')`,
            error: "function 'read_json' is not allowed",
        },
        {
            name: 'a tagged dollar string',
            sql: "SELECT $tag$--$tag$ AS marker, * FROM read_json('s3://bucket/second.jsonl')",
            error: "function 'read_json' is not allowed",
        },
        {
            name: 'an aliased file reader',
            sql: "SELECT $tag$--$tag$ AS marker, * FROM read_text('/tmp/canary') AS safe",
            error: "function 'read_text' is not allowed",
        },
        {
            name: 'a file reader in a CTE',
            sql: "WITH q AS (SELECT $tag$--$tag$ AS marker, * FROM read_text('/tmp/canary')) SELECT * FROM q",
            error: "function 'read_text' is not allowed",
        },
        {
            name: 'a file reader in a lambda',
            sql: "SELECT $tag$--$tag$ AS marker, list_transform([1], x -> (SELECT content FROM read_text('/tmp/canary') LIMIT 1)) AS values",
            error: "function 'read_text' is not allowed",
        },
        {
            name: 'nested multiple statements',
            sql: "SELECT $tag$--$tag$ AS marker, * FROM query('SELECT 1 AS n; SELECT 2 AS n')",
            error: "function 'query' is not allowed",
        },
        {
            name: 'multiple raw statements',
            sql: 'SELECT 1 AS n; SELECT 2 AS n',
            error: 'multiple SQL statements are not allowed',
        },
        {
            name: 'a non-SELECT statement',
            sql: 'CREATE TABLE escaped AS SELECT 1 AS n',
            error: 'only SELECT statements are allowed',
        },
        {
            name: 'an escaped file table',
            sql: "SELECT * FROM E's3://bucket/second.jsonl'",
            error: 'file table paths are not allowed',
        },
        {
            name: 'a file reader with a parameter path',
            // eslint-disable-next-line no-template-curly-in-string
            sql: "SELECT * FROM read_json('${ld.parameters.path}')",
            error: "function 'read_json' is not allowed",
        },
    ])('refuses $name', async ({ sql, error }) => {
        await expect(validate(sql)).rejects.toThrow(error);
    });

    it.each([
        String.raw`SELECT E'x\'--' AS marker, n FROM range(1) t(n)`,
        'SELECT $tag$/*$tag$ AS marker, n FROM range(1) t(n)',
        "SELECT $tag$read_text('/tmp/canary')$tag$ AS marker",
        'SELECT list_transform([1, 2], x -> x + 1) AS values',
        // eslint-disable-next-line no-template-curly-in-string
        'SELECT ${ld.attr.region} AS value FROM source',
        // eslint-disable-next-line no-template-curly-in-string
        'SELECT ${lightdash.attributes.region} AS value',
        // eslint-disable-next-line no-template-curly-in-string
        'SELECT ${ld.parameters.value} AS value',
        // eslint-disable-next-line no-template-curly-in-string
        'SELECT ${a.dim1} AS value FROM source',
        "SELECT 1 FROM t WHERE a IS DISTINCT FROM 'ANALYTICS'",
    ])('accepts valid SQL: %s', async (sql) => {
        await expect(validate(sql)).resolves.toBeUndefined();
    });
});
