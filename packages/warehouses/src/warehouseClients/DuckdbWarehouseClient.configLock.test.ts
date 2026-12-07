import { DuckDBInstance } from '@duckdb/node-api';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';

// Real DuckDB instance: the configuration a session is left with after setup
describe('session configuration', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('is fixed after setup on a shared instance', async () => {
        const createInstance = vi.spyOn(DuckDBInstance, 'create');
        const client = new DuckdbWarehouseClient(undefined, {
            instanceCacheKey: 'config-lock-test',
            sharedResourceLimits: { memoryLimit: '64MB', threads: 1 },
        });

        try {
            await client.runQuery('SELECT 1 AS val');
            const { rows } = await client.runQuery(
                'SELECT 2 AS val',
                undefined,
                'Europe/London',
            );
            expect(rows).toEqual([{ val: 2 }]);

            expect(createInstance).toHaveBeenCalledTimes(1);
            const instance = await createInstance.mock.results[0].value;
            const connection = await instance.connect();
            try {
                await expect(
                    connection.run('SET autoload_known_extensions = true;'),
                ).rejects.toThrow(/configuration has been locked/);
                await expect(
                    connection.run('SET lock_configuration = false;'),
                ).rejects.toThrow(/configuration has been locked/);
                await expect(
                    connection.run('SET threads = 2;'),
                ).resolves.toBeDefined();

                const result = await connection.run(
                    "SELECT current_setting('allow_persistent_secrets') AS value",
                );
                expect(await result.getRowObjects()).toEqual([
                    { value: false },
                ]);
            } finally {
                connection.disconnectSync();
            }
        } finally {
            await client.close();
        }
    });

    it.each([
        {
            session: 'isolated',
            createClient: (options: {
                logger: { info: () => void };
                enableQueryProfiling: boolean;
                onQueryProfile: () => void;
            }) =>
                new DuckdbWarehouseClient(undefined, {
                    ...options,
                    resourceLimits: { memoryLimit: '64MB', threads: 1 },
                }),
        },
        {
            session: 'isolated object-storage',
            createClient: (options: {
                logger: { info: () => void };
                enableQueryProfiling: boolean;
                onQueryProfile: () => void;
            }) =>
                DuckdbWarehouseClient.createForPreAggregate(
                    {
                        type: 'duckdb_s3',
                        s3Config: {
                            endpoint: 'localhost:9000',
                            region: 'us-east-1',
                            accessKey: 'key',
                            secretKey: 'secret',
                            forcePathStyle: true,
                            useSsl: false,
                            scope: ['s3://bucket/results/'],
                        },
                    },
                    {
                        ...options,
                        objectStorageOnly: true,
                        resourceLimits: { memoryLimit: '64MB', threads: 1 },
                    },
                ),
        },
    ])(
        'still allows query profiling on $session sessions',
        async ({ createClient }) => {
            const onQueryProfile = vi.fn();
            const client = createClient({
                logger: { info: vi.fn() },
                enableQueryProfiling: true,
                onQueryProfile,
            });

            const { rows } = await client.runQuery('SELECT 1 AS val');

            expect(rows).toEqual([{ val: 1 }]);
            expect(onQueryProfile).toHaveBeenCalledTimes(1);
        },
    );
});
