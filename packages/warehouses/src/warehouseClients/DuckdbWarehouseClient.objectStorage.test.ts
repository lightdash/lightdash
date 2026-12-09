import * as fs from 'fs/promises';
import { createServer, type Server } from 'http';
import { type AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance: the serve session's engine-level restrictions, not SQL validation
describe('object-storage serve sessions', () => {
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
                scope: ['s3://bucket/materialization.parquet'],
            },
        },
        {
            instanceCacheKey: 'object-storage-serve-test',
            objectStorageOnly: true,
            sharedResourceLimits: { memoryLimit: '64MB', threads: 2 },
        },
    );

    afterAll(async () => {
        await client.close();
    });

    it('has no local filesystem access', async () => {
        await expect(
            client.runQuery(
                "SELECT count(*) AS n FROM read_csv('/etc/hostname')",
            ),
        ).rejects.toThrow(/disabled by configuration/);
        await expect(
            client.runQuery("SELECT count(*) AS n FROM read_parquet('/tmp/*')"),
        ).rejects.toThrow(/disabled by configuration/);
    });

    it('still spills to its temp directory under the memory limit', async () => {
        const { rows } = await client.runQuery(
            'SELECT count(*) AS n FROM (SELECT i, md5(i::VARCHAR) AS h FROM range(1500000) t(i) ORDER BY h)',
        );
        expect(Number(rows[0].n)).toBe(1500000);
    }, 60_000);

    it('rejects statements that would change the session', async () => {
        await expect(
            client.runQuery('SET enable_external_access = true'),
        ).rejects.toThrow(/only SELECT statements are allowed/);
        await expect(
            client.runQuery("SELECT 1; SET allowed_directories = ['/']"),
        ).rejects.toThrow(/multiple SQL statements are not allowed/);
    });
});

// Real DuckDB instance reading from a stand-in for the S3 API
describe('isolated object-storage sessions', () => {
    const objects: Record<string, string> = {
        '/bucket/first.jsonl': '{"n":1}\n{"n":2}\n',
        '/bucket/second.jsonl': '{"n":3}\n',
    };
    let server: Server;
    let directory: string;

    const createClient = (scope: string[], memoryLimit = '512MB') =>
        DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: `127.0.0.1:${(server.address() as AddressInfo).port}`,
                    region: 'us-east-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: true,
                    useSsl: false,
                    scope,
                },
            },
            {
                objectStorageOnly: true,
                resourceLimits: { memoryLimit, threads: 2 },
            },
        );
    const read = (name: string) =>
        `SELECT n FROM read_json('s3://bucket/${name}', columns={"n": 'INTEGER'}, format='newline_delimited') ORDER BY n`;

    beforeAll(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-test-'));
        await fs.writeFile(path.join(directory, 'rows.jsonl'), '{"n":9}\n');
        server = createServer((request, response) => {
            const body = objects[(request.url ?? '').split('?')[0]];
            if (body === undefined) {
                response.writeHead(404).end();
                return;
            }
            const range = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '');
            const start = range ? Number(range[1]) : 0;
            const end = range
                ? Math.min(Number(range[2]) + 1, body.length)
                : body.length;
            response.writeHead(range ? 206 : 200, {
                'Content-Length': end - start,
                'Accept-Ranges': 'bytes',
                ETag: '"etag"',
                'Last-Modified': 'Thu, 01 Jan 2026 00:00:00 GMT',
                ...(range
                    ? {
                          'Content-Range': `bytes ${start}-${end - 1}/${body.length}`,
                      }
                    : {}),
            });
            response.end(
                request.method === 'HEAD' ? undefined : body.slice(start, end),
            );
        });
        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });
    });

    afterAll(async () => {
        await new Promise((resolve) => {
            server.close(resolve);
        });
        await fs.rm(directory, { recursive: true, force: true });
    });

    it('reads the files in its scope', async () => {
        const { rows } = await createClient([
            's3://bucket/first.jsonl',
            's3://bucket/second.jsonl',
        ]).runQuery(
            `SELECT n FROM (${read('first.jsonl')}) UNION ALL (${read('second.jsonl')}) ORDER BY n`,
            {},
            'America/New_York',
        );
        expect(rows.map(({ n }) => n)).toEqual([1, 2, 3]);
    });

    it('reads nothing else', async () => {
        const client = createClient(['s3://bucket/first.jsonl']);
        for (const file of [
            path.join(directory, 'rows.jsonl'),
            path.join(directory, '*.jsonl'),
            `file://${directory}/rows.jsonl`,
            'package.json',
            's3://bucket/second.jsonl',
            's3://bucket/*.jsonl',
        ]) {
            for (const from of [
                `FROM "${file}"`,
                `FROM'${file}'`,
                `FROM range(1), '${file}'`,
            ]) {
                // eslint-disable-next-line no-await-in-loop
                await expect(
                    client.runQuery(`SELECT * ${from}`),
                ).rejects.toThrow(/file table paths are not allowed/);
                // The SQL check refuses these first, so also run them on the session itself
                // eslint-disable-next-line no-await-in-loop
                await expect(
                    client['withSession']((db) => db.run(`SELECT * ${from}`)),
                ).rejects.toThrow(/disabled by configuration/);
            }
        }
    });

    it('does not carry one session scope over to the next', async () => {
        await createClient(['s3://bucket/first.jsonl']).runQuery(
            read('first.jsonl'),
        );
        await expect(
            createClient(['s3://bucket/second.jsonl']).runQuery(
                read('first.jsonl'),
            ),
        ).rejects.toThrow(/disabled by configuration/);
    });

    it('rejects serialized statements', async () => {
        await expect(
            createClient(['s3://bucket/first.jsonl']).runQuery(
                "SELECT * FROM json_execute_serialized_sql(json_serialize_sql('SEL' || 'ECT 1 AS x'))",
            ),
        ).rejects.toThrow(/is not allowed/);
    });

    it('still spills to disk under the memory limit', async () => {
        const { rows } = await createClient(
            ['s3://bucket/first.jsonl'],
            '64MB',
        ).runQuery(
            'SELECT count(*) AS n FROM (SELECT i, md5(i::VARCHAR) AS h FROM range(1500000) t(i) ORDER BY h)',
        );
        expect(Number(rows[0].n)).toBe(1500000);
    }, 60_000);
});
