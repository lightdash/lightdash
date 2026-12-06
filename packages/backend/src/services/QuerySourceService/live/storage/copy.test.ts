import { DimensionType } from '@lightdash/common';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    createProcessLock,
    createStorageCopies,
    DEFAULT_STORAGE_COPY_LIMITS,
    type StorageCopyLimits,
    type StorageCopySource,
    type StorageCopyTable,
} from './copy';
import { type StorageFormat } from './formats/format';
import { queryStorageParquet, writeStorageParquet } from './parquet';
import {
    createDirectoryBucket,
    createFakeStorageClient,
    createMemoryCopyStore,
    FAKE_FORMAT,
    type FakeStorage,
} from './storage.fixtures';

const SOURCE: StorageCopySource = {
    organizationUuid: 'org',
    projectUuid: 'project',
    sourceUuid: 'source',
    versionTtlSeconds: 300,
};

const TABLE: StorageCopyTable = {
    objectId: 'file-sales',
    sheetId: '1',
    columns: [
        { key: 'region', header: 'Region', type: DimensionType.STRING },
        { key: 'amount', header: 'Amount', type: DimensionType.NUMBER },
    ],
};

const salesStorage = (version: string, amount: number): FakeStorage => ({
    folders: [],
    files: [
        {
            id: 'file-sales',
            name: 'sales.fake',
            parentId: null,
            version,
            sheets: [
                {
                    id: '1',
                    name: 'Sales',
                    columns: ['Region', 'Amount'],
                    rows: [
                        ['EU', amount],
                        ['US', '2.5'],
                        ['EU', 'not a number'],
                    ],
                },
            ],
        },
    ],
});

/** Reads the `.parquet` files the fake client serves, as they are. */
const PARQUET_FORMAT: StorageFormat = {
    label: 'Parquet',
    inPlace: true,
    accepts: ({ name }) => name.endsWith('.parquet'),
    read: async () => ({ tables: [], skipped: [] }),
};

/** A Parquet file with a Region column, written the way a customer's would be. */
const createFakeParquet = async (path: string) => {
    await writeStorageParquet({
        path,
        table: {
            columns: [{ name: 'Region', type: DimensionType.STRING }],
            rows: [['US'], ['EU']],
        },
        columns: [
            { key: 'Region', header: 'Region', type: DimensionType.STRING },
        ],
    });
};

describe('storage copies', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), 'storage-copies-'));
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    const setUp = ({
        limits = DEFAULT_STORAGE_COPY_LIMITS,
        clock = { now: 0 },
    }: { limits?: StorageCopyLimits; clock?: { now: number } } = {}) => {
        const store = createMemoryCopyStore();
        const bucket = createDirectoryBucket(join(directory, 'bucket'));
        const copies = createStorageCopies({
            store,
            bucket,
            lock: createProcessLock(),
            limits,
            directory: join(directory, 'local'),
            now: () => clock.now,
        });
        return { store, bucket, copies, clock };
    };

    const sumByRegion = async (path: string) =>
        (
            await queryStorageParquet({
                sql: 'SELECT region, SUM(amount) AS total FROM sales GROUP BY region ORDER BY region',
                tables: [{ name: 'sales', path }],
                limit: 10,
            })
        ).rows;

    it('writes one copy for the first query, however many run at once', async () => {
        const { copies, bucket } = setUp();
        const client = createFakeStorageClient(salesStorage('v1', 3));

        const reads = await Promise.all(
            Array.from({ length: 10 }, () =>
                copies.read({
                    source: SOURCE,
                    client,
                    formats: [FAKE_FORMAT],
                    tables: [TABLE],
                }),
            ),
        );

        expect(client.downloads).toEqual(['file-sales@v1']);
        expect(bucket.uploads).toHaveLength(1);
        expect(new Set(reads.map(([{ path }]) => path)).size).toBe(1);
        // Typed as the catalog fixed it; a value that isn't a number is null
        expect(await sumByRegion(reads[0][0].path)).toEqual([
            { region: 'EU', total: 3 },
            { region: 'US', total: 2.5 },
        ]);
    });

    it('checks the version again only after the cache window, and copies a new version', async () => {
        const { copies, clock } = setUp();
        let client = createFakeStorageClient(salesStorage('v1', 3));
        const read = () =>
            copies.read({
                source: SOURCE,
                client,
                formats: [FAKE_FORMAT],
                tables: [TABLE],
            });
        await read();

        client = createFakeStorageClient(salesStorage('v2', 10));
        clock.now = 299_000;
        const inside = await read();
        expect(client.downloads).toEqual([]);
        expect(await sumByRegion(inside[0].path)).toContainEqual({
            region: 'EU',
            total: 3,
        });

        clock.now = 301_000;
        const after = await read();
        expect(client.downloads).toEqual(['file-sales@v2']);
        expect(await sumByRegion(after[0].path)).toContainEqual({
            region: 'EU',
            total: 10,
        });
    });

    it('checks the version on every query when the cache window is 0', async () => {
        const { copies } = setUp();
        let client = createFakeStorageClient(salesStorage('v1', 3));
        const source = { ...SOURCE, versionTtlSeconds: 0 };
        const read = () =>
            copies.read({
                source,
                client,
                formats: [FAKE_FORMAT],
                tables: [TABLE],
            });
        await read();
        client = createFakeStorageClient(salesStorage('v2', 10));

        await read();

        expect(client.downloads).toEqual(['file-sales@v2']);
    });

    it('reads a Parquet file in place, writing no copy', async () => {
        const { copies, store, bucket } = setUp();
        const sourceFile = join(directory, 'customer.parquet');
        await createFakeParquet(sourceFile);
        const client = {
            ...createFakeStorageClient({ folders: [], files: [] }),
            version: async () => ({
                id: 'file-parquet',
                name: 'orders.parquet',
                kind: 'file' as const,
                parentId: null,
                version: 'etag-1',
            }),
            download: async () =>
                (await import('fs/promises')).readFile(sourceFile),
        };

        const [read] = await copies.read({
            source: SOURCE,
            client,
            formats: [PARQUET_FORMAT],
            tables: [
                {
                    objectId: 'file-parquet',
                    sheetId: '',
                    columns: [
                        {
                            key: 'region',
                            header: 'Region',
                            type: DimensionType.STRING,
                        },
                    ],
                },
            ],
        });

        expect(read.inPlace).toBe(true);
        expect(bucket.uploads).toEqual([]);
        expect(store.copies).toEqual([]);
        const { rows } = await queryStorageParquet({
            sql: 'SELECT region FROM orders ORDER BY region',
            tables: [
                {
                    name: 'orders',
                    path: read.path,
                    columns: [
                        {
                            key: 'region',
                            header: 'Region',
                            type: DimensionType.STRING,
                        },
                    ],
                },
            ],
            limit: 10,
        });
        expect(rows).toEqual([{ region: 'EU' }, { region: 'US' }]);
    });

    it('refuses a file over the size limit, naming the limit', async () => {
        const { copies } = setUp({
            limits: { ...DEFAULT_STORAGE_COPY_LIMITS, maxFileBytes: 5 },
        });
        const client = createFakeStorageClient(salesStorage('v1', 3));

        await expect(
            copies.read({
                source: SOURCE,
                client,
                formats: [FAKE_FORMAT],
                tables: [TABLE],
            }),
        ).rejects.toThrow(/over the 5 bytes limit for one file/);
    });

    it('refuses a table over the row limit, naming the limit', async () => {
        const { copies } = setUp({
            limits: { ...DEFAULT_STORAGE_COPY_LIMITS, maxRows: 2 },
        });
        const client = createFakeStorageClient(salesStorage('v1', 3));

        await expect(
            copies.read({
                source: SOURCE,
                client,
                formats: [FAKE_FORMAT],
                tables: [TABLE],
            }),
        ).rejects.toThrow(
            'sales.fake (Sales) has 3 rows, over the 2 row limit for one table.',
        );
    });

    it('writes the copy again when the bucket lost it', async () => {
        const { copies, bucket } = setUp();
        const client = createFakeStorageClient(salesStorage('v1', 3));
        const read = () =>
            copies.read({
                source: SOURCE,
                client,
                formats: [FAKE_FORMAT],
                tables: [TABLE],
            });
        await read();
        await bucket.removePrefix('');
        await rm(join(directory, 'local'), { recursive: true, force: true });

        await read();

        expect(client.downloads).toEqual(['file-sales@v1', 'file-sales@v1']);
    });

    it('deletes copies of superseded versions in the cleanup job', async () => {
        const { copies, store, clock } = setUp();
        let client = createFakeStorageClient(salesStorage('v1', 3));
        const read = () =>
            copies.read({
                source: SOURCE,
                client,
                formats: [FAKE_FORMAT],
                tables: [TABLE],
            });
        await read();
        client = createFakeStorageClient(salesStorage('v2', 10));
        clock.now = 1_000_000;
        await read();

        expect(await copies.cleanUp()).toBe(1);

        expect(
            store.copies.map(({ version, status }) => [version, status]),
        ).toEqual([
            ['v1', 'deleted'],
            ['v2', 'active'],
        ]);
        expect(await copies.cleanUp()).toBe(0);
    });

    it('deletes every copy of a deleted source', async () => {
        const { copies, store } = setUp();
        const client = createFakeStorageClient(salesStorage('v1', 3));
        await copies.read({
            source: SOURCE,
            client,
            formats: [FAKE_FORMAT],
            tables: [TABLE],
        });

        await copies.deleteSource(SOURCE);

        expect(store.copies.map(({ status }) => status)).toEqual([
            'pending_delete',
        ]);
    });
});
