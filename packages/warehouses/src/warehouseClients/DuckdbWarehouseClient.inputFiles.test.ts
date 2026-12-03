import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance: reads its input files, and nothing else
describe('sessions with input files', () => {
    const uri = 's3://bucket/orders.jsonl';
    const open = vi.fn(async () =>
        Readable.from(['{"id":"1","total":"2"}\n', '{"id":"2","total":"3"}\n']),
    );
    const orders = `read_json('${uri}', columns={id: 'VARCHAR', total: 'VARCHAR'}, format='newline_delimited')`;
    let directory: string;
    let client: DuckdbWarehouseClient;

    beforeAll(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-inputs-'));
        await fs.writeFile(path.join(directory, 'other.jsonl'), '{"id":"9"}');
        client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost',
                    forcePathStyle: true,
                    useSsl: false,
                    scope: [uri],
                },
            },
            {
                inputFiles: [
                    { uri, path: path.join(directory, '0.jsonl'), open },
                ],
                resourceLimits: { memoryLimit: '64MB', threads: 1 },
            },
        );
    });

    afterAll(() => fs.rm(directory, { recursive: true, force: true }));

    it('reads the inputs, downloading each file once', async () => {
        const sql = `SELECT sum(total::INT)::INT AS total FROM ${orders}`;
        await client.runQuery(`DESCRIBE ${sql}`);
        const { rows } = await client.runQuery(sql);
        expect(rows).toEqual([{ total: 5 }]);
        expect(open).toHaveBeenCalledTimes(1);
    });

    it.each(['other.jsonl', '*.jsonl'])(
        'cannot read %s from the same directory',
        async (file) => {
            await expect(
                client.runQuery(
                    `SELECT * FROM read_text('${path.join(directory, file)}')`,
                ),
            ).rejects.toThrow(/disabled by configuration/);
        },
    );

    it('cannot reach object storage', async () => {
        await expect(
            client.runQuery(
                "SELECT * FROM read_json('s3://bucket/other.jsonl')",
            ),
        ).rejects.toThrow();
    });
});
