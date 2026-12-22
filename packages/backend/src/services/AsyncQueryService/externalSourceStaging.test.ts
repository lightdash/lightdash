import { AnyType, WarehouseTypes } from '@lightdash/common';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { AsyncQueryService } from './AsyncQueryService';
import type { ExternalSourceQueryFile } from './types';

const authorizedFile: ExternalSourceQueryFile = {
    tableName: 'uploads',
    locator: {
        storage: 's3',
        format: 'parquet',
        uri: 's3://fixture/external-sources/project/source/v1.parquet',
    },
    columns: null,
};

const setup = () => {
    const contents = Buffer.from('synthetic parquet bytes');
    const getDownloadStream = vi.fn(async () => Readable.from([contents]));
    const warehouseClient = {
        credentials: { type: WarehouseTypes.DUCKDB },
    };
    const createLocalFilesWarehouseClient = vi.fn(
        (_localFiles: readonly string[]) => warehouseClient,
    );
    const service = Object.create(AsyncQueryService.prototype) as AnyType;
    Object.assign(service, {
        lightdashConfig: {
            preAggregates: { s3: { bucket: 'fixture' } },
        },
        preAggregateStrategy: {
            getResultsStorageClient: () => ({ getDownloadStream }),
        },
        composeEngineClient: { createLocalFilesWarehouseClient },
    });
    return {
        service,
        contents,
        getDownloadStream,
        warehouseClient,
        createLocalFilesWarehouseClient,
    };
};

describe('external source staging', () => {
    it('downloads the exact authorized object and gives DuckDB only local paths', async () => {
        const f = setup();

        const staged = await f.service.stageExternalSourceFiles([
            authorizedFile,
        ]);

        expect(f.getDownloadStream).toHaveBeenCalledExactlyOnceWith(
            'external-sources/project/source/v1',
            'parquet',
            expect.any(AbortSignal),
        );
        expect(staged.warehouseClient).toBe(f.warehouseClient);
        const localFile =
            f.createLocalFilesWarehouseClient.mock.calls[0]?.[0]?.[0];
        if (!localFile) {
            throw new Error('No staged file was supplied to DuckDB');
        }
        expect(await readFile(localFile)).toEqual(f.contents);
        expect(staged.referenceCtes[0]).toContain(localFile);
        expect(staged.referenceCtes[0]).not.toContain('s3://');
        await staged.cleanup();
        await expect(readFile(localFile)).rejects.toThrow();
    });

    it.each([
        's3://other-bucket/external-sources/project/source/v1.parquet',
        's3://fixture/pre-aggregates/source.parquet',
        'https://fixture/external-sources/project/source/v1.parquet',
    ])('makes no request for an unauthorized locator: %s', async (uri) => {
        const f = setup();

        await expect(
            f.service.stageExternalSourceFiles([
                {
                    ...authorizedFile,
                    locator: { ...authorizedFile.locator, uri },
                },
            ]),
        ).rejects.toThrow('outside its configured storage');
        expect(f.getDownloadStream).not.toHaveBeenCalled();
        expect(f.createLocalFilesWarehouseClient).not.toHaveBeenCalled();
    });
});
