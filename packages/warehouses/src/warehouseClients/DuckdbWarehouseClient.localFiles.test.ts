import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

describe('local file DuckDB sessions', () => {
    let directory: string;
    let allowedSql: string;
    let otherSql: string;
    let client: DuckdbWarehouseClient;

    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-local-'));
        const allowed = path.join(directory, "allowed-'quoted.jsonl");
        const other = path.join(directory, 'other.jsonl');
        await fs.writeFile(allowed, '{"amount":2}\n');
        await fs.writeFile(other, '{"amount":9}\n');
        allowedSql = `SELECT amount FROM read_json('${allowed.replaceAll("'", "''")}', format = 'newline_delimited')`;
        otherSql = `SELECT amount FROM read_json('${other}', format = 'newline_delimited')`;
        client = DuckdbWarehouseClient.createForLocalFiles([allowed], {
            resourceLimits: { memoryLimit: '128MB', threads: 1 },
        });
    });

    afterEach(async () => {
        await fs.rm(directory, { recursive: true, force: true });
    });

    it('reads the given file in the requested timezone', async () => {
        const { rows } = await client.runQuery(
            `${allowedSql} WHERE date_part('hour', TIMESTAMPTZ '2026-01-01 00:00:00+00') = 19`,
            undefined,
            'America/New_York',
        );
        expect(rows).toEqual([{ amount: '2' }]);
    });

    it('spills to disk when a query outgrows its memory', async () => {
        const { rows } = await client.runQuery(
            'SELECT count(*) AS n FROM (SELECT i, md5(i::VARCHAR) AS h FROM range(4000000) t(i) ORDER BY h)',
        );
        expect(rows).toEqual([{ n: '4000000' }]);
    });

    it.each([
        ['another local file', () => otherSql],
        [
            'the network',
            () =>
                "SELECT * FROM read_json('http://127.0.0.1:9/a', format = 'newline_delimited')",
        ],
        [
            'object storage',
            () =>
                "SELECT * FROM read_json('s3://bucket/a', format = 'newline_delimited')",
        ],
    ])('refuses to read %s', async (_name, getSql) => {
        await expect(client.runQuery(getSql())).rejects.toThrow(
            /disabled by configuration/,
        );
    });
});
