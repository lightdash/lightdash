import { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import { DimensionType } from '@lightdash/common';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DuckdbStandbyPool } from './duckdbStandbyPool';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

describe('local staged DuckDB sessions', () => {
    let tempDir: string;
    let sql: string;
    let offListSql: string;
    let client: DuckdbWarehouseClient;

    beforeEach(async () => {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'duckdb-staged-'));
        const allowedPath = path.join(tempDir, "staged-'curly’.jsonl");
        const otherPath = path.join(tempDir, 'other.jsonl');
        await Promise.all([
            fs.writeFile(allowedPath, '{"amount":2,"label":"allowed"}\n'),
            fs.writeFile(otherPath, '{"amount":9,"label":"off-list"}\n'),
        ]);
        sql = `SELECT amount, label FROM read_ndjson('${allowedPath.replaceAll("'", "''")}')`;
        offListSql = `SELECT * FROM read_ndjson('${otherPath}')`;
        client = DuckdbWarehouseClient.createForPreAggregate(
            {
                type: 'duckdb_local_files',
                allowedPaths: [allowedPath],
                tempDir,
            },
            {
                useStandbyPool: false,
                enableQueryProfiling: true,
                logger: { info: vi.fn() },
            },
        );
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await DuckdbWarehouseClient.closeStandbyPool();
        await fs.rm(tempDir, { recursive: true, force: true });
    });

    it('reads staged JSONL and applies the timezone before locking', async () => {
        const { rows } = await client.runQuery(sql);
        expect(rows).toEqual([{ amount: '2', label: 'allowed' }]);

        const { rows: zoned } = await client.runQuery(
            "SELECT date_part('hour', TIMESTAMPTZ '2026-01-01 00:00:00+00') AS hour",
            undefined,
            'America/New_York',
        );
        expect(zoned).toEqual([{ hour: '19' }]);
        expect(await fs.readdir(tempDir)).toHaveLength(2);
    });

    it('blocks a staged file outside the exact allowlist', async () => {
        await expect(client.runQuery(offListSql)).rejects.toThrow(
            /disabled by configuration/,
        );
    });

    it('reports fields before streaming rows through the regular entry point', async () => {
        const events: string[] = [];
        await client.streamQuery(
            sql,
            () => {
                events.push('rows');
            },
            {
                onFields: (fields) => {
                    expect(fields.amount).toEqual({
                        type: DimensionType.NUMBER,
                        numericKind: { kind: 'integer' },
                    });
                    events.push('fields');
                },
            },
        );
        expect(events).toEqual(['fields', 'rows']);
    });

    it.each([
        [
            'HTTP',
            "SELECT * FROM read_ndjson('http://127.0.0.1:9/data.jsonl')",
            /disabled by configuration|autoload/i,
        ],
        ['INSTALL', 'INSTALL httpfs', /SELECT|disabled/i],
        ['LOAD', 'LOAD httpfs', /SELECT|disabled/i],
        ['SET', 'SET enable_external_access = true', /SELECT|locked/i],
        [
            'file ATTACH',
            "ATTACH 'database.duckdb' AS other",
            /SELECT|disabled/i,
        ],
        ['memory ATTACH', "ATTACH ':memory:' AS other", /only SELECT/],
        ['batch', 'SELECT 1; SELECT 2', /multiple SQL statements/],
        [
            'secrets',
            'SELECT * FROM duckdb_secrets()',
            /function 'duckdb_secrets' is not allowed/,
        ],
    ])('blocks %s', async (_name, query, error) => {
        await expect(client.runQuery(query)).rejects.toThrow(error);
    });

    it('probes and streams on one locked connection and reports empty fields', async () => {
        const run = vi.spyOn(DuckDBConnection.prototype, 'run');
        const stream = vi.spyOn(DuckDBConnection.prototype, 'stream');
        const onPhaseTiming = vi.fn();
        const onFields = vi.fn();
        const onRows = vi.fn();
        const emptySql = `WITH staged AS (${sql}) SELECT amount::DECIMAL(9, 3) AS price, label FROM staged WHERE false`;

        const columns = await client.runWithConnection(
            async (session) => {
                const described = await session.describe(emptySql);
                await session.stream(emptySql, onRows, { onFields });
                return described;
            },
            { onPhaseTiming },
        );

        expect(columns).toEqual([
            { name: 'price', type: DimensionType.NUMBER },
            { name: 'label', type: DimensionType.STRING },
        ]);
        expect(onFields).toHaveBeenCalledExactlyOnceWith({
            price: {
                type: DimensionType.NUMBER,
                numericKind: { kind: 'decimal', scale: 3 },
            },
            label: { type: DimensionType.STRING },
        });
        expect(onRows).not.toHaveBeenCalled();
        expect(stream).toHaveBeenCalledOnce();
        const connection = stream.mock.contexts[0];
        const describeIndex = run.mock.calls.findIndex(([query]) =>
            query.startsWith('DESCRIBE '),
        );
        const lockIndex = run.mock.calls.findIndex(
            ([query]) => query === 'SET lock_configuration = true;',
        );
        expect(lockIndex).toBeGreaterThanOrEqual(0);
        expect(describeIndex).toBeGreaterThan(lockIndex);
        expect(run.mock.contexts[describeIndex]).toBe(connection);
        expect(run.mock.contexts[lockIndex]).toBe(connection);
        expect(onPhaseTiming.mock.calls.map(([phase]) => phase)).toEqual([
            'connect',
            'session',
            'query',
            'fetch',
        ]);
    });

    it('validates both operations and cleans up after failures', async () => {
        await expect(
            client.runWithConnection((session) => session.describe(offListSql)),
        ).rejects.toThrow(/disabled by configuration/);
        await expect(
            client.runWithConnection((session) =>
                session.stream('SELECT 1; SELECT 2', vi.fn()),
            ),
        ).rejects.toThrow(/multiple SQL statements/);
        await expect(
            client.runWithConnection((session) =>
                session.stream(sql, () => {
                    throw new Error('consumer stopped');
                }),
            ),
        ).rejects.toThrow('consumer stopped');
        expect(await fs.readdir(tempDir)).toHaveLength(2);
        await expect(client.runQuery(sql)).resolves.toMatchObject({
            rows: [{ amount: '2', label: 'allowed' }],
        });
    });

    it('consumes warm instances without sharing state', async () => {
        const info = vi.fn();
        client = DuckdbWarehouseClient.createForPreAggregate(
            { type: 'duckdb_local_files', allowedPaths: [], tempDir },
            { logger: { info } },
        );
        await client.runSql(
            'CREATE TABLE session_state AS SELECT 1; CREATE TEMP TABLE temporary_state AS SELECT 2',
        );
        await vi.waitFor(async () => {
            await expect(
                client.runQuery('SELECT * FROM session_state'),
            ).rejects.toThrow(/does not exist/);
            expect(
                info.mock.calls.some(([, metadata]) => metadata.standbyHit),
            ).toBe(true);
        });
        await expect(
            client.runQuery('SELECT * FROM temporary_state'),
        ).rejects.toThrow(/does not exist/);
        expect(await fs.readdir(tempDir)).toHaveLength(2);
    });
});

describe('DuckDB standby pool', () => {
    const pool = new DuckdbStandbyPool();

    afterEach(async () => {
        await pool.close();
    });

    it('reserves at most two warm instances per key and four across keys', async () => {
        const warmups = Promise.withResolvers<DuckDBInstance>();
        const factories = Array.from({ length: 3 }, () =>
            vi.fn(() => warmups.promise),
        );
        const checkout = factories.map((create, index) =>
            pool.checkout(`${64 * (index + 1)}MB:1`, create),
        );

        await Promise.resolve();
        warmups.reject(new Error('test warmup failure'));
        const results = await Promise.allSettled(checkout);
        expect(factories.map((create) => create.mock.calls.length)).toEqual([
            3, 3, 1,
        ]);
        expect(results.every(({ status }) => status === 'rejected')).toBe(true);
    });

    it('hands off distinct standby instances and destroys pending warmups at shutdown', async () => {
        const instances: DuckDBInstance[] = [];
        const create = async () => {
            const instance = await DuckDBInstance.create(':memory:');
            instances.push(instance);
            return instance;
        };
        const initial = await pool.checkout('64MB:1', create);
        expect(initial.standbyHit).toBe(false);
        initial.instance.closeSync();

        await vi.waitFor(() => expect(instances).toHaveLength(3));
        const closed = vi.spyOn(DuckDBInstance.prototype, 'closeSync');
        const first = await pool.checkout('64MB:1', create);
        const second = await pool.checkout('64MB:1', create);
        try {
            expect(first.standbyHit && second.standbyHit).toBe(true);
            expect(first.instance).not.toBe(second.instance);
            await pool.close();
            expect(closed).toHaveBeenCalledTimes(2);
            expect(closed.mock.contexts).not.toContain(first.instance);
            expect(closed.mock.contexts).not.toContain(second.instance);
        } finally {
            closed.mockRestore();
            first.instance.closeSync();
            second.instance.closeSync();
        }
    });
});
