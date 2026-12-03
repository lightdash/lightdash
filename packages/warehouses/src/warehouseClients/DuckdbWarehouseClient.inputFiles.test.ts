import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance: reads inputs the caller loaded, and nothing else
describe('sessions with input files', () => {
    const uri = 's3://bucket/orders.jsonl';
    const load = vi.fn(async () =>
        Buffer.from('{"id":"1","total":"2"}\n{"id":"2","total":"3"}\n'),
    );
    const client = DuckdbWarehouseClient.createForPreAggregate(
        { type: 'duckdb_s3', s3Config: { region: 'us-east-1', scope: [uri] } },
        {
            inputFiles: [{ uri, load }],
            resourceLimits: { memoryLimit: '64MB', threads: 1 },
        },
    );
    const orders = `read_json('${uri}', columns={id: 'VARCHAR', total: 'VARCHAR'}, format='newline_delimited')`;

    it('reads the inputs, loading each file once', async () => {
        const sql = `SELECT sum(total::INT)::INT AS total FROM ${orders}`;
        await client.runQuery(`DESCRIBE ${sql}`);
        const { rows } = await client.runQuery(sql);
        expect(rows).toEqual([{ total: 5 }]);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('reaches no other file or network address', async () => {
        await expect(
            client.runQuery("SELECT * FROM read_text('/etc/hosts')"),
        ).rejects.toThrow(/disabled by configuration/);
        await expect(
            client.runQuery(
                "SELECT * FROM read_json('s3://bucket/other.jsonl')",
            ),
        ).rejects.toThrow();
    });
});
