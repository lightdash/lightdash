import {
    ApiConnectorType,
    DimensionType,
    getItemId,
    MetricType,
    type MetricQuery,
} from '@lightdash/common';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLiveExplore } from '../explores/definition';
import { readLiveMetadata } from '../integration';
import { type LiveRuntime, type LiveStorage } from '../types';
import { type StorageMetadata } from './catalog';
import {
    createProcessLock,
    createStorageCopies,
    DEFAULT_STORAGE_COPY_LIMITS,
} from './copy';
import { defineStorageIntegration } from './integration';
import { createStorageRuntime } from './runtime';
import {
    createDirectoryBucket,
    createFakeStorageClient,
    createMemoryCopyStore,
    FAKE_FORMAT,
    type FakeStorage,
} from './storage.fixtures';
import { type StorageSelection } from './system';

const STORAGE: FakeStorage = {
    folders: [],
    files: [
        {
            id: 'file-sales',
            name: 'sales.fake',
            parentId: null,
            version: 'v1',
            sheets: [
                {
                    id: '1',
                    name: 'Sales',
                    columns: ['Region', 'Amount', 'Amount'],
                    types: [
                        DimensionType.STRING,
                        DimensionType.NUMBER,
                        DimensionType.NUMBER,
                    ],
                    rows: [
                        ['EU', 3, 1],
                        ['US', 2, 1],
                        ['EU', 4, 1],
                    ],
                },
            ],
        },
    ],
};

const client = createFakeStorageClient(STORAGE);

// A stand-in connector: the fake integration is never registered
const fakeIntegration = defineStorageIntegration({
    connector: ApiConnectorType.POSTHOG,
    label: 'Fake storage',
    connection: {} as never,
    system: { connect: () => client },
    formats: [FAKE_FORMAT],
    selectionOf: (settings) =>
        (settings as unknown as { selection: StorageSelection }).selection,
    models: {
        declared: [],
        describeTable: () => ({}),
    },
    spec: {} as never,
});

describe('storage runtime', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), 'storage-runtime-'));
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    it('runs a compiled metric query over the copy of a file', async () => {
        const { model, query } = fakeIntegration;
        const scanned = await model.scan!({
            settings: {
                selection: {
                    items: [
                        { id: 'file-sales', kind: 'file', name: 'sales.fake' },
                    ],
                },
            } as never,
            runtime: {} as LiveRuntime,
            previous: null,
        });
        const metadata = readLiveMetadata(model, scanned)!
            .metadata as StorageMetadata;
        const extension = model.extend!(metadata);
        const [table] = extension.catalog!.tables!;
        const [definition] = extension.explores!;
        const exploreName = 'fake_sales';
        const explore = buildLiveExplore({
            definition: {
                ...definition,
                metrics: [
                    {
                        name: 'total',
                        apiName: 'Amount',
                        column: 'amount',
                        label: 'Total',
                        type: MetricType.SUM,
                        filterOperators: [],
                        sql: '${TABLE}."amount"',
                    },
                ],
            },
            exploreName,
            label: 'Sales',
            connectionUuid: 'source',
            integration: ApiConnectorType.POSTHOG,
            baseVersion: 1,
            capabilities: query.capabilities,
            warehouseSqlBuilder: query.warehouseSqlBuilder!,
        });
        const region = getItemId({ table: exploreName, name: 'region' });
        const total = getItemId({ table: exploreName, name: 'total' });
        const metricQuery: MetricQuery = {
            exploreName,
            dimensions: [region],
            metrics: [total],
            filters: {},
            sorts: [{ fieldId: region, descending: false }],
            limit: 500,
            tableCalculations: [],
        };
        const compiled = query.compile({
            explore,
            metricQuery,
            timezone: 'UTC',
            now: new Date(),
        });
        const runtime: LiveRuntime = {
            send: async () => {
                throw new Error('no calls');
            },
            fetch: async () => {
                throw new Error('no calls');
            },
            storage: createStorageRuntime({
                storage: fakeIntegration.storage as unknown as LiveStorage,
                client,
                copies: createStorageCopies({
                    store: createMemoryCopyStore(),
                    bucket: createDirectoryBucket(join(directory, 'bucket')),
                    lock: createProcessLock(),
                    limits: DEFAULT_STORAGE_COPY_LIMITS,
                    directory: join(directory, 'local'),
                }),
                source: {
                    organizationUuid: 'org',
                    projectUuid: 'project',
                    sourceUuid: 'source',
                    versionTtlSeconds: 300,
                },
                loadTables: async () => [table],
            }),
        };

        const result = await query.run({
            settings: {} as never,
            request:
                query.request instanceof Function
                    ? query.request(compiled.query)
                    : compiled.query,
            limit: 500,
            runtime,
        });

        expect(result.rows).toEqual([
            { c0: 'EU', c1: 7 },
            { c0: 'US', c1: 2 },
        ]);
        expect(compiled.fieldIdsByColumn).toEqual({ c0: region, c1: total });
        // Repeated headers keep their own columns
        expect(table.columns.map(({ key }) => key)).toEqual([
            'region',
            'amount',
            'amount_2',
            'rows',
        ]);
    });
});
