import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance: httpfs fills its settings from the environment on load
describe('object storage session settings', () => {
    let client: DuckdbWarehouseClient;

    beforeAll(() => {
        vi.stubEnv('AWS_ACCESS_KEY_ID', 'env-key');
        vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'env-secret');
        vi.stubEnv('AWS_SESSION_TOKEN', 'env-token');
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
        vi.unstubAllEnvs();
    });

    it('do not include values from the environment', async () => {
        // pg_settings is refused in user SQL, so read it on the session itself
        const rows = await client['withSession'](async (db) =>
            (
                await db.run(
                    "SELECT name FROM pg_settings WHERE setting LIKE 'env-%'",
                )
            ).getRowObjects(),
        );
        expect(rows).toEqual([]);
    });
});
