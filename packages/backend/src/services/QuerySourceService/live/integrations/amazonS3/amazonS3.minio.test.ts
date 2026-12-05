import {
    CreateBucketCommand,
    DeleteBucketCommand,
    DeleteObjectsCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import {
    ApiConnectorType,
    DimensionType,
    type ApiSourceOf,
} from '@lightdash/common';
import * as ExcelJS from 'exceljs';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readLiveMetadata } from '../../integration';
import { type StorageMetadata } from '../../storage/catalog';
import {
    createProcessLock,
    createStorageObjects,
    DEFAULT_STORAGE_COPY_LIMITS,
} from '../../storage/object';
import { writeStorageParquet } from '../../storage/parquet';
import { createStorageRuntime } from '../../storage/runtime';
import {
    createDirectoryBucket,
    createMemoryObjectStore,
} from '../../storage/storage.fixtures';
import { type LiveRuntime, type LiveStorage } from '../../types';
import { amazonS3Integration } from './index';
import { amazonS3System } from './system';

/**
 * Against a real S3 API: local MinIO from the dev Docker stack. Runs only
 * with LIVE_SOURCE_TEST_S3_ENDPOINT set, such as http://localhost:9000.
 */
const ENDPOINT = process.env.LIVE_SOURCE_TEST_S3_ENDPOINT;
const ACCESS_KEY = process.env.LIVE_SOURCE_TEST_S3_ACCESS_KEY ?? 'minioadmin';
const SECRET_KEY = process.env.LIVE_SOURCE_TEST_S3_SECRET_KEY ?? 'minioadmin';
const BUCKET = `live-sources-test-${Date.now()}`;

const SETTINGS = {
    connector: ApiConnectorType.AMAZON_S3,
    bucket: BUCKET,
    region: 'us-east-1',
    accessKeyId: ACCESS_KEY,
    prefix: 'exports/',
    endpoint: ENDPOINT ?? null,
    selection: {
        items: [
            { id: 'exports/orders.csv', kind: 'file', name: 'orders.csv' },
            { id: 'exports/plan.xlsx', kind: 'file', name: 'plan.xlsx' },
            {
                id: 'exports/events.parquet',
                kind: 'file',
                name: 'events.parquet',
            },
            { id: 'exports/daily/', kind: 'folder', name: 'daily' },
        ],
    },
} satisfies ApiSourceOf<ApiConnectorType.AMAZON_S3>;

const RUNTIME: LiveRuntime = {
    send: async () => {
        throw new Error('S3 sources make no HTTP calls of their own');
    },
    fetch: async () => {
        throw new Error('S3 sources make no HTTP calls of their own');
    },
    storageHost: {
        readSecret: async () => SECRET_KEY,
        // MinIO runs on http locally, which needs no https agent
        httpsAgent: async () => undefined as never,
        maxFileBytes: 10 * 1024 * 1024,
        timeoutMs: 10_000,
    },
};

describe.skipIf(!ENDPOINT)('Amazon S3 against MinIO', () => {
    const s3 = new S3Client({
        region: 'us-east-1',
        endpoint: ENDPOINT,
        forcePathStyle: true,
        credentials: { accessKeyId: ACCESS_KEY, secretAccessKey: SECRET_KEY },
    });
    let directory: string;
    const put = (key: string, body: Buffer | string) =>
        s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body }));

    beforeAll(async () => {
        directory = await mkdtemp(join(tmpdir(), 'amazon-s3-'));
        await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
        const workbook = new ExcelJS.Workbook();
        workbook.addWorksheet('Budget').addRows([
            ['Region', 'Amount'],
            ['EU', 10],
        ]);
        workbook.addWorksheet('Targets').addRows([['Team'], ['Sales']]);
        const parquet = join(directory, 'events.parquet');
        await writeStorageParquet({
            path: parquet,
            table: {
                columns: [{ name: 'event', type: DimensionType.STRING }],
                rows: [['signup'], ['signup'], ['login']],
            },
            columns: [
                { key: 'event', header: 'event', type: DimensionType.STRING },
            ],
        });
        await Promise.all([
            put('exports/orders.csv', 'region,amount\nEU,3\nUS,4\n'),
            put(
                'exports/plan.xlsx',
                Buffer.from(await workbook.xlsx.writeBuffer()),
            ),
            put('exports/events.parquet', await readFile(parquet)),
            put('exports/daily/monday.csv', 'day,visits\nmon,5\n'),
            put('exports/daily/archive/old.csv', 'day,visits\nsun,1\n'),
            put('outside.csv', 'secret\n1\n'),
        ]);
    });

    afterAll(async () => {
        const listed = await s3.send(
            new ListObjectsV2Command({ Bucket: BUCKET }),
        );
        await s3.send(
            new DeleteObjectsCommand({
                Bucket: BUCKET,
                Delete: {
                    Objects: (listed.Contents ?? []).map(({ Key }) => ({
                        Key,
                    })),
                },
            }),
        );
        await s3.send(new DeleteBucketCommand({ Bucket: BUCKET }));
        await rm(directory, { recursive: true, force: true });
    });

    const refresh = async () => {
        const { model } = amazonS3Integration;
        const scanned = await model.scan!({
            settings: SETTINGS,
            runtime: RUNTIME,
            previous: null,
        });
        const metadata = readLiveMetadata(model, scanned)!
            .metadata as StorageMetadata;
        return model.extend!(metadata).catalog!.tables!;
    };

    it('browses prefixes as folders, never outside the root prefix', async () => {
        const client = amazonS3System.connect({
            settings: SETTINGS,
            runtime: RUNTIME,
        });

        const root = await client.browse({ parentId: null, cursor: null });
        const outside = await client.browse({ parentId: '', cursor: null });

        expect(root.items.map(({ id, kind }) => [id, kind])).toEqual([
            ['exports/daily/', 'folder'],
            ['exports/events.parquet', 'file'],
            ['exports/orders.csv', 'file'],
            ['exports/plan.xlsx', 'file'],
        ]);
        expect(outside.items).toEqual([]);
        expect(await client.version('outside.csv')).toBeNull();
    });

    it('reads a CSV, each xlsx sheet, a Parquet file and the files directly in a folder', async () => {
        const tables = await refresh();

        expect(tables.map(({ label }) => label)).toEqual([
            'orders.csv',
            'plan.xlsx · Budget',
            'plan.xlsx · Targets',
            'events.parquet',
            'monday.csv',
        ]);
    });

    it('queries each table, writing no object of the Parquet file, and re-reads an overwritten CSV after the cache window', async () => {
        const tables = await refresh();
        const bucket = createDirectoryBucket(join(directory, 'objects'));
        const clock = { now: 0 };
        const objects = createStorageObjects({
            store: createMemoryObjectStore(),
            bucket,
            lock: createProcessLock(),
            limits: DEFAULT_STORAGE_COPY_LIMITS,
            directory: join(directory, 'local'),
            now: () => clock.now,
        });
        const runtime = createStorageRuntime({
            storage: amazonS3Integration.storage as unknown as LiveStorage,
            client: amazonS3System.connect({
                settings: SETTINGS,
                runtime: RUNTIME,
            }),
            objects,
            source: {
                organizationUuid: 'org',
                projectUuid: 'project',
                sourceUuid: 'source',
                versionTtlSeconds: 300,
            },
            loadTables: async () => tables,
        });
        const count = async (label: string) => {
            const table = tables.find((t) => t.label === label)!;
            const { rows } = await runtime.query({
                sql: `SELECT COUNT(*) AS rows FROM "${table.name}"`,
                limit: 10,
            });
            return Number(rows[0].rows);
        };
        const sumOrders = async () => {
            const table = tables.find((t) => t.label === 'orders.csv')!;
            const { rows } = await runtime.query({
                sql: `SELECT SUM("amount") AS total FROM "${table.name}"`,
                limit: 10,
            });
            return Number(rows[0].total);
        };

        expect(await count('plan.xlsx · Budget')).toBe(1);
        expect(await count('plan.xlsx · Targets')).toBe(1);
        expect(await count('monday.csv')).toBe(1);
        const uploadsBefore = bucket.uploads.length;
        expect(await count('events.parquet')).toBe(3);
        expect(bucket.uploads.length).toBe(uploadsBefore);
        expect(await sumOrders()).toBe(7);

        await put('exports/orders.csv', 'region,amount\nEU,30\nUS,40\n');
        clock.now = 60_000;
        expect(await sumOrders()).toBe(7);
        clock.now = 301_000;
        expect(await sumOrders()).toBe(70);
    });
});
