import {
    DuckdbConnectionType,
    DucklakeCatalogType,
    DucklakeDataPathType,
    WarehouseTypes,
} from '@lightdash/common';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';
import {
    assertDucklakeEnabled,
    DUCKLAKE_DISABLED,
    DucklakeDisabledError,
} from './ducklakeKillSwitch';

describe('DuckLake kill switch', () => {
    it('is off and refuses with a 503', () => {
        expect(DUCKLAKE_DISABLED).toBe(true);
        expect(() => assertDucklakeEnabled()).toThrow(DucklakeDisabledError);
        expect(new DucklakeDisabledError().statusCode).toBe(503);
    });

    it('refuses DuckLake connections before opening a session', () => {
        expect(
            () =>
                new DuckdbWarehouseClient({
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.DUCKLAKE,
                    schema: 'main',
                    catalog: {
                        type: DucklakeCatalogType.POSTGRES,
                        host: 'catalog.example.test',
                        port: 5432,
                        database: 'metadata',
                        user: 'reader',
                        password: 'secret',
                    },
                    dataPath: {
                        type: DucklakeDataPathType.S3,
                        url: 's3://bucket/lake/',
                        region: 'us-east-1',
                        accessKeyId: 'key',
                        secretAccessKey: 'secret',
                    },
                }),
        ).toThrow(DucklakeDisabledError);
    });

    it('leaves MotherDuck and internal DuckDB clients working', () => {
        expect(
            () =>
                new DuckdbWarehouseClient({
                    type: WarehouseTypes.DUCKDB,
                    connectionType: DuckdbConnectionType.MOTHERDUCK,
                    database: 'my_db',
                    schema: 'main',
                    token: 'test-token',
                }),
        ).not.toThrow();

        expect(() =>
            DuckdbWarehouseClient.createForPreAggregate({
                type: 'duckdb_s3',
                s3Config: {
                    endpoint: 'localhost:9000',
                    region: 'us-east-1',
                    accessKey: 'key',
                    secretKey: 'secret',
                    forcePathStyle: true,
                    useSsl: false,
                },
            }),
        ).not.toThrow();

        expect(() =>
            DuckdbWarehouseClient.createForLocalFiles([], {
                resourceLimits: { memoryLimit: '64MB', threads: 1 },
            }),
        ).not.toThrow();
    });
});
