import {
    GetObjectCommand,
    ListObjectsV2Command,
    S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { DuckDBInstance } from '@duckdb/node-api';
import { ParameterError } from '@lightdash/common';
import { DuckdbWarehouseClient } from '@lightdash/warehouses';
import { Readable } from 'stream';
import { queryEventsCompactedColumns } from '../../../analytics/eventStream/queryEventsStream';
import {
    QUERY_HISTORY_BACKFILL_EVENT,
    queryHistoryBackfillKey,
} from '../../../analytics/eventStream/queryHistoryBackfill';
import { usageHistoryKey } from '../../../analytics/eventStream/usageHistorySources';
import { createS3ClientFromConfig } from '../../../clients/Aws/S3BaseClient';
import { analyticsSignedUrlCache } from './AnalyticsSignedUrlCache';
import { createS3AnalyticsSourceResolver } from './S3AnalyticsSource';

vi.mock('../../../clients/Aws/S3BaseClient', () => ({
    createS3ClientFromConfig: vi.fn(),
}));
vi.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: vi.fn() }));
const gcsSign = vi.hoisted(() => vi.fn());
vi.mock('@google-cloud/storage', () => ({
    Storage: class {
        // eslint-disable-next-line class-methods-use-this
        bucket(bucket: string) {
            return {
                file: (objectKey: string) => ({
                    getSignedUrl: (options: Record<string, unknown>) =>
                        gcsSign(bucket, objectKey, options),
                }),
            };
        }
    },
}));
vi.mock('@duckdb/node-api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@duckdb/node-api')>()),
    DuckDBInstance: { create: vi.fn() },
}));

describe('signed analytics file manifests', () => {
    const org = '00000000-0000-0000-0000-000000000001';
    const prefix = `events/compacted/org_id=${org}/`;
    const config = {
        storage: {
            endpoint: 'https://storage.googleapis.com',
            bucket: 'example-bucket',
            region: 'us-east4',
            accessKey: 'writer-access-key',
            secretKey: 'writer-secret',
        },
        organizationUuid: org,
    };
    const key = (stream = 'query_events', date = '2026-09-07') =>
        `${prefix}stream=${stream}/dt=${date}/part-1.parquet`;
    const send = vi.fn();
    const destroy = vi.fn();
    const noDataMessage =
        'No analytics data is available yet. Newly captured events become available after daily processing. Try again after the next daily update.';
    const storageReadMessage =
        'Could not read analytics data from storage. Try again or contact your administrator.';
    const connection = { run: vi.fn(), closeSync: vi.fn() };
    const closeInstance = vi.fn();

    const testConnection = () =>
        new DuckdbWarehouseClient({
            type: 'duckdb_parquet',
            resolveSource: createS3AnalyticsSourceResolver(config),
        }).test();

    beforeEach(() => {
        vi.resetAllMocks();
        analyticsSignedUrlCache.clear();
        vi.mocked(createS3ClientFromConfig).mockReturnValue({
            send,
            destroy,
            config: {
                credentials: async () => ({
                    accessKeyId: config.storage.accessKey,
                    secretAccessKey: config.storage.secretKey,
                }),
            },
        } as unknown as ReturnType<typeof createS3ClientFromConfig>);
        send.mockResolvedValue({ Contents: [{ Key: key() }] });
        vi.mocked(getSignedUrl).mockResolvedValue('signed-url');
        vi.mocked(DuckDBInstance.create).mockResolvedValue({
            connect: async () => connection,
            closeSync: closeInstance,
        } as unknown as Awaited<ReturnType<typeof DuckDBInstance.create>>);
    });

    it('serves inventory-only organizations with empty activity tables', async () => {
        send.mockResolvedValue({
            Contents: [{ Key: `${prefix}dim=content/content.parquet` }],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.tables.map(({ name }) => name)).toEqual([
            'lightdash_content',
        ]);
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'content_views',
        );
    });

    it('exposes AI history with event-ID precedence and keeps database activity in its own table', async () => {
        send.mockResolvedValue({
            Contents: [
                { Key: usageHistoryKey(org, 'ai_usage') },
                { Key: key('ai_usage') },
                { Key: usageHistoryKey(org, 'historical_activity') },
                { Key: key('content_views') },
            ],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        const ai = source.tables.find(({ name }) => name === 'ai_usage');
        expect(ai).toMatchObject({
            hivePartitioning: false,
            fallbackRows: {
                keyColumns: ['org_id', 'event_id'],
                markerColumn: 'history_origin',
                markerValue: 'database',
            },
        });
        expect(ai?.columns).toContainEqual({
            name: 'history_origin',
            type: 'VARCHAR',
        });
        expect(
            source.tables.find(({ name }) => name === 'historical_activity'),
        ).toMatchObject({ hivePartitioning: false, fallbackRows: undefined });
        expect(
            source.tables.find(({ name }) => name === 'content_views')?.urls,
        ).toHaveLength(1);
    });

    it('includes canonical query history and enables fallback reconciliation only for query events', async () => {
        const historyKey = queryHistoryBackfillKey(org);
        const capturedKey = key('query_events');
        const exportKey = key('export_events');
        send.mockResolvedValue({
            Contents: [
                { Key: historyKey },
                { Key: capturedKey },
                { Key: exportKey },
            ],
        });
        vi.mocked(getSignedUrl).mockImplementation(
            async (_client, command) =>
                `signed:${(command as GetObjectCommand).input.Key}`,
        );
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(
            source.tables.find(({ name }) => name === 'query_events'),
        ).toMatchObject({
            urls: [`signed:${historyKey}`, `signed:${capturedKey}`].sort(),
            hivePartitioning: false,
            fallbackRows: {
                keyColumns: ['org_id', 'project_id', 'query_id'],
                markerColumn: 'event_name',
                markerValue: QUERY_HISTORY_BACKFILL_EVENT,
            },
        });
        const exports = source.tables.find(
            ({ name }) => name === 'export_events',
        );
        expect(exports?.urls).toEqual([`signed:${exportKey}`]);
        expect(exports).not.toHaveProperty('fallbackRows');
        expect(exports).not.toHaveProperty('hivePartitioning');
        expect(getSignedUrl).toHaveBeenCalledTimes(3);
    });

    it('preserves the default source options when no query history file exists', async () => {
        send.mockResolvedValue({
            Contents: [
                { Key: key('query_events') },
                { Key: key('export_events') },
            ],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.tables).toHaveLength(2);
        for (const table of source.tables) {
            expect(table).not.toHaveProperty('fallbackRows');
            expect(table).not.toHaveProperty('hivePartitioning');
        }
    });

    it('allows authenticated empty storage only for provisioning before initial processing', async () => {
        send.mockResolvedValue({ Contents: [] });
        const source = await createS3AnalyticsSourceResolver({
            ...config,
            allowEmpty: true,
        })();
        expect(source.tables).toEqual([]);
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'query_events',
        );
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'user_activity',
        );
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'lightdash_projects',
        );
        await expect(createS3AnalyticsSourceResolver(config)()).rejects.toThrow(
            noDataMessage,
        );
    });

    it('still rejects storage errors when provisioning an empty organization', async () => {
        send.mockRejectedValue(new Error('authentication failed'));
        await expect(
            createS3AnalyticsSourceResolver({
                ...config,
                allowEmpty: true,
            })(),
        ).rejects.toThrow(storageReadMessage);
    });

    it('signs only requested tables while preserving every retained date', async () => {
        const queryKey = key('query_events');
        const oldExport = key('export_events', '2025-09-07');
        const newExport = key('export_events');
        send.mockResolvedValueOnce({
            Contents: [{ Key: queryKey }, { Key: oldExport }],
            IsTruncated: true,
            NextContinuationToken: 'next',
        }).mockResolvedValueOnce({ Contents: [{ Key: newExport }] });
        const source = await createS3AnalyticsSourceResolver(config)([
            'export_events',
        ]);
        expect(source.tables.map(({ name }) => name)).toEqual([
            'export_events',
        ]);
        expect(
            vi
                .mocked(getSignedUrl)
                .mock.calls.map(
                    ([, command]) => (command as GetObjectCommand).input.Key,
                ),
        ).toEqual([oldExport, newExport]);
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'query_events',
        );
    });

    it('buffers a whole 36 MiB table with 4 MiB files and reuses downloads', async () => {
        const body = Buffer.alloc(4 * 1024 * 1024);
        const contents = Array.from({ length: 9 }, (_, i) => ({
            Key: key().replace('part-1', `larger-${i}`),
            ETag: 'larger-v1',
            Size: body.length,
        }));
        send.mockImplementation(async (command) =>
            command instanceof ListObjectsV2Command
                ? { Contents: contents }
                : {
                      Body: Readable.from([body]),
                      ETag: 'larger-v1',
                      ContentLength: body.length,
                  },
        );
        const resolve = createS3AnalyticsSourceResolver(config);
        const first = await resolve(['query_events']);
        expect(first.fileBuffers?.size).toBe(9);
        const warm = await resolve(['query_events']);
        expect(warm.fileBuffers?.size).toBe(9);
        for (const [url, buffer] of first.fileBuffers!) {
            expect(warm.fileBuffers?.get(url)).toBe(buffer);
            expect(buffer.byteLength).toBe(body.length);
        }
        expect(
            send.mock.calls.filter(
                ([command]) => command instanceof GetObjectCommand,
            ),
        ).toHaveLength(9);
        expect(getSignedUrl).not.toHaveBeenCalled();
    });

    it('avoids downloading a table that cannot fit the per-query budget', async () => {
        const body = Buffer.alloc(1024 * 1024);
        const contents = Array.from({ length: 65 }, (_, i) => ({
            Key: key().replace('part-1', `budget-${i}`),
            ETag: 'budget-v1',
            Size: body.length,
        }));
        send.mockImplementation(async (command) =>
            command instanceof ListObjectsV2Command
                ? { Contents: contents }
                : {
                      Body: Readable.from([body]),
                      ETag: 'budget-v1',
                      ContentLength: body.length,
                  },
        );
        vi.mocked(getSignedUrl).mockImplementation(
            async (_client, command) =>
                `signed:${(command as GetObjectCommand).input.Key}`,
        );
        const resolve = createS3AnalyticsSourceResolver(config);
        const first = await resolve(['query_events']);
        expect(first.fileBuffers).toBeUndefined();
        expect(first.tables[0].urls).toHaveLength(65);
        const downloads = () =>
            send.mock.calls.filter(
                ([command]) => command instanceof GetObjectCommand,
            );
        expect(downloads()).toHaveLength(0);
        const warm = await resolve(['query_events']);
        expect(warm.fileBuffers).toBeUndefined();
        expect(warm.tables[0].urls).toEqual(first.tables[0].urls);
        expect(downloads()).toHaveLength(0);
    });

    it('skips signing downloaded files and signs exact objects lazily if staging fails', async () => {
        const objectKey = key().replace('part-1', 'buffered');
        const body = Buffer.from('buffered parquet');
        send.mockImplementation(async (command) =>
            command instanceof ListObjectsV2Command
                ? {
                      Contents: [
                          {
                              Key: objectKey,
                              ETag: 'buffer-v1',
                              Size: body.length,
                          },
                      ],
                  }
                : {
                      Body: Readable.from([body]),
                      ETag: 'buffer-v1',
                      ContentLength: body.length,
                  },
        );
        const source = await createS3AnalyticsSourceResolver(config)([
            'query_events',
        ]);
        const url = source.tables[0].urls[0];
        expect(source.fileBuffers?.get(url)).toEqual(body);
        expect(new URL(url).search).toBe('');
        expect(getSignedUrl).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledOnce();
        expect(await source.getSignedUrls!([url])).toEqual(['signed-url']);
        expect(getSignedUrl).toHaveBeenCalledOnce();
        expect(destroy).toHaveBeenCalledTimes(2);
        await expect(
            source.getSignedUrls!([url.replace('buffered', 'other')]),
        ).rejects.toThrow(storageReadMessage);
        expect(getSignedUrl).toHaveBeenCalledOnce();
    });

    it('shares remote signatures across concurrent queries but refreshes listing and object versions', async () => {
        let etag = 'remote-v1';
        const objectKey = key().replace('part-1', 'remote');
        send.mockImplementation(async () => ({
            Contents: [
                { Key: objectKey, ETag: etag, Size: 4 * 1024 * 1024 + 1 },
            ],
        }));
        const resolve = createS3AnalyticsSourceResolver(config);
        const sources = await Promise.all(
            Array.from({ length: 8 }, () => resolve()),
        );
        expect(
            sources.every(
                (source) => source.tables[0].urls[0] === 'signed-url',
            ),
        ).toBe(true);
        expect(send).toHaveBeenCalledTimes(8);
        expect(getSignedUrl).toHaveBeenCalledOnce();
        await resolve();
        expect(send).toHaveBeenCalledTimes(9);
        expect(getSignedUrl).toHaveBeenCalledOnce();
        etag = 'remote-v2';
        await resolve();
        expect(getSignedUrl).toHaveBeenCalledTimes(2);
        send.mockResolvedValue({ Contents: [] });
        await expect(resolve()).rejects.toThrow(noDataMessage);
        expect(getSignedUrl).toHaveBeenCalledTimes(2);
    });

    it('keeps signature reuse separate across storage configurations and rejects revoked listing access', async () => {
        send.mockResolvedValue({
            Contents: [
                { Key: key(), ETag: 'config-v1', Size: 4 * 1024 * 1024 + 1 },
            ],
        });
        const resolve = createS3AnalyticsSourceResolver(config);
        await resolve();
        for (const changed of [
            { bucket: 'another-bucket' },
            { endpoint: 'https://another.example' },
            { region: 'another-region' },
            { accessKey: 'another-key', secretKey: 'another-secret' },
        ]) {
            // eslint-disable-next-line no-await-in-loop
            await createS3AnalyticsSourceResolver({
                ...config,
                storage: { ...config.storage, ...changed },
            })();
        }
        expect(getSignedUrl).toHaveBeenCalledTimes(5);
        send.mockRejectedValue(new Error('AccessDenied secret'));
        await expect(resolve()).rejects.toThrow(storageReadMessage);
        expect(getSignedUrl).toHaveBeenCalledTimes(5);
    });

    it('falls back to a complete signed table after one authenticated download fails', async () => {
        const contents = ['download-good', 'download-failed'].map((part) => ({
            Key: key().replace('part-1', part),
            ETag: 'download-v1',
            Size: 4,
        }));
        send.mockImplementation(async (command) => {
            if (command instanceof ListObjectsV2Command)
                return { Contents: contents };
            if (command.input.Key.includes('failed'))
                throw new Error('unavailable');
            return {
                Body: Readable.from(['data']),
                ETag: 'download-v1',
                ContentLength: 4,
            };
        });
        vi.mocked(getSignedUrl).mockImplementation(
            async (_client, command) =>
                `signed:${(command as GetObjectCommand).input.Key}`,
        );
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.fileBuffers).toBeUndefined();
        expect(source.tables[0].urls).toEqual(
            contents.map(({ Key }) => `signed:${Key}`).sort(),
        );
        expect(getSignedUrl).toHaveBeenCalledTimes(2);
    });

    it('does not reuse signatures after credential rotation or near credential expiry', async () => {
        let credentials = {
            accessKeyId: 'temporary-key',
            secretAccessKey: 'temporary-secret',
            sessionToken: 'token-one',
            expiration: new Date(Date.now() + 600_000),
        };
        vi.mocked(createS3ClientFromConfig).mockReturnValue({
            send,
            destroy,
            config: { credentials: async () => credentials },
        } as unknown as ReturnType<typeof createS3ClientFromConfig>);
        send.mockResolvedValue({
            Contents: [
                {
                    Key: key(),
                    ETag: 'credential-v1',
                    Size: 4 * 1024 * 1024 + 1,
                },
            ],
        });
        const resolve = createS3AnalyticsSourceResolver(config);
        await resolve();
        await resolve();
        expect(getSignedUrl).toHaveBeenCalledOnce();
        credentials = { ...credentials, sessionToken: 'token-two' };
        await resolve();
        expect(getSignedUrl).toHaveBeenCalledTimes(2);
        credentials = {
            ...credentials,
            expiration: new Date(Date.now() + 60_000),
        };
        await resolve();
        await resolve();
        expect(getSignedUrl).toHaveBeenCalledTimes(4);
    });

    it('does not reject a small selected table because unrelated history exceeds the file limit', async () => {
        const contents = Array.from({ length: 10_001 }, (_, i) => ({
            Key: key().replace('part-1', `unrelated-${i}`),
        }));
        contents.push({ Key: `${prefix}dim=people/people.parquet` });
        send.mockImplementation(async (command: ListObjectsV2Command) => {
            const offset = Number(command.input.ContinuationToken ?? 0);
            return {
                Contents: contents.slice(offset, offset + 1000),
                IsTruncated: offset + 1000 < contents.length,
                NextContinuationToken: String(offset + 1000),
            };
        });
        const source = await createS3AnalyticsSourceResolver(config)([
            'lightdash_people',
        ]);
        expect(source.tables).toHaveLength(1);
        expect(source.tables[0].urls).toHaveLength(1);
        expect(getSignedUrl).toHaveBeenCalledOnce();
    });

    it.each([undefined, []])(
        'keeps full discovery when references are unresolved: %s',
        async (tables) => {
            send.mockResolvedValue({
                Contents: [
                    { Key: key('query_events') },
                    { Key: key('export_events') },
                ],
            });
            const source =
                await createS3AnalyticsSourceResolver(config)(tables);
            expect(source.tables).toHaveLength(2);
            expect(getSignedUrl).toHaveBeenCalledTimes(2);
        },
    );

    it('keeps a missing requested stream empty without dropping the organization data-availability check', async () => {
        send.mockResolvedValue({ Contents: [{ Key: key('query_events') }] });
        const source = await createS3AnalyticsSourceResolver(config)([
            'export_events',
        ]);
        expect(source.tables).toEqual([]);
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'export_events',
        );
        expect(getSignedUrl).not.toHaveBeenCalled();
    });

    it('serves members without events and never reads historical membership into the current population', async () => {
        send.mockResolvedValue({
            Contents: [
                { Key: `${prefix}dim=people/people.parquet` },
                {
                    Key: `${prefix}model=people_membership/dt=2026-10-01/snapshot.parquet`,
                },
            ],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.tables.map(({ name }) => name)).toEqual([
            'lightdash_people',
        ]);
        expect(source.emptyTables?.map(({ name }) => name)).toContain(
            'content_views',
        );
        expect(getSignedUrl).toHaveBeenCalledOnce();
        expect(vi.mocked(getSignedUrl).mock.calls[0][1].input).toMatchObject({
            Key: `${prefix}dim=people/people.parquet`,
        });
    });

    it('uses writer config only for prefix listing and signing exact GETs', async () => {
        const resolve = createS3AnalyticsSourceResolver(config);
        expect(createS3ClientFromConfig).not.toHaveBeenCalled();
        const source = await resolve();
        expect(createS3ClientFromConfig).toHaveBeenCalledWith({
            ...config.storage,
            forcePathStyle: true,
        });
        expect(send.mock.calls[0][0]).toBeInstanceOf(ListObjectsV2Command);
        expect(send.mock.calls[0][0].input).toMatchObject({
            Bucket: config.storage.bucket,
            Prefix: prefix,
        });
        const [, command, options] = vi.mocked(getSignedUrl).mock.calls[0];
        expect(command).toBeInstanceOf(GetObjectCommand);
        expect(command.input).toEqual({ Bucket: 'example-bucket', Key: key() });
        expect(options).toEqual({ expiresIn: 900 });
        expect(source).toMatchObject({
            scope: `https://storage.googleapis.com/example-bucket/events/compacted/org_id%3D${org}/`,
            signedUrls: true,
            tables: [{ name: 'query_events', urls: ['signed-url'] }],
        });
        expect(JSON.stringify(source)).not.toContain('writer-');
        expect(destroy).toHaveBeenCalledOnce();
    });

    it.each(['s3', 'gcp_oauth'] as const)(
        'bounds %s signing concurrency and preserves the complete manifest',
        async (authMode) => {
            const keys = Array.from({ length: 19 }, (_, i) =>
                key().replace('part-1', `part-${i}`),
            );
            send.mockResolvedValue({ Contents: keys.map((Key) => ({ Key })) });
            let active = 0;
            let peak = 0;
            const sign = async (objectKey: string) => {
                active += 1;
                peak = Math.max(peak, active);
                await new Promise((resolve) => {
                    setTimeout(resolve, 1);
                });
                active -= 1;
                return `signed:${objectKey}`;
            };
            vi.mocked(getSignedUrl).mockImplementation((_client, command) =>
                sign((command as GetObjectCommand).input.Key!),
            );
            gcsSign.mockImplementation(async (_bucket, objectKey) => [
                await sign(objectKey),
            ]);
            const source = await createS3AnalyticsSourceResolver({
                ...config,
                storage: {
                    ...config.storage,
                    ...(authMode === 'gcp_oauth' ? { authMode } : {}),
                },
            })();
            expect(peak).toBe(8);
            expect(active).toBe(0);
            expect(source.tables[0].urls).toEqual(
                keys.map((k) => `signed:${k}`).sort(),
            );
            expect(
                authMode === 'gcp_oauth' ? gcsSign : getSignedUrl,
            ).toHaveBeenCalledTimes(19);
            expect(destroy).toHaveBeenCalledOnce();
        },
    );

    it('starts the next object when a slot opens, even if an earlier object is slow', async () => {
        const keys = Array.from({ length: 9 }, (_, i) =>
            key().replace('part-1', `part-${i}`),
        );
        send.mockResolvedValue({ Contents: keys.map((Key) => ({ Key })) });
        const first = Promise.withResolvers<string>();
        vi.mocked(getSignedUrl).mockImplementation(async (_client, command) => {
            const objectKey = (command as GetObjectCommand).input.Key!;
            if (objectKey === keys[0]) return first.promise;
            return `signed:${objectKey}`;
        });

        const resolution = createS3AnalyticsSourceResolver(config)();
        try {
            await vi.waitFor(() =>
                expect(getSignedUrl).toHaveBeenCalledTimes(keys.length),
            );
            expect(destroy).not.toHaveBeenCalled();
        } finally {
            first.resolve(`signed:${keys[0]}`);
            await resolution;
        }
    });

    it('drains in-flight signing before cleanup and starts no more objects after failure', async () => {
        send.mockResolvedValue({
            Contents: Array.from({ length: 20 }, (_, i) => ({
                Key: key().replace('part-1', `part-${i}`),
            })),
        });
        let release: () => void = () => {};
        const pending = new Promise<void>((resolve) => {
            release = resolve;
        });
        vi.mocked(getSignedUrl)
            .mockRejectedValueOnce(new Error('X-Amz-Signature=secret'))
            .mockImplementation(async () => {
                await pending;
                return 'signed-url';
            });
        const resolution = createS3AnalyticsSourceResolver(config)().catch(
            (error: unknown) => error,
        );
        await vi.waitFor(() => expect(getSignedUrl).toHaveBeenCalledTimes(8));
        expect(destroy).not.toHaveBeenCalled();
        release();
        expect(await resolution).toMatchObject({ message: storageReadMessage });
        expect(getSignedUrl).toHaveBeenCalledTimes(8);
        expect(destroy).toHaveBeenCalledOnce();
    });

    it('keeps simultaneous organizations isolated', async () => {
        const otherOrg = '00000000-0000-0000-0000-000000000002';
        send.mockImplementation(async (command: ListObjectsV2Command) => ({
            Contents: Array.from({ length: 12 }, (_, i) => ({
                Key: `${command.input.Prefix}stream=query_events/dt=2026-09-07/part-${i}.parquet`,
            })),
        }));
        vi.mocked(getSignedUrl).mockImplementation(async (_client, command) => {
            await new Promise((resolve) => {
                setTimeout(resolve, 1);
            });
            return `signed:${(command as GetObjectCommand).input.Key}`;
        });
        const sources = await Promise.all(
            [org, otherOrg].map((organizationUuid) =>
                createS3AnalyticsSourceResolver({
                    ...config,
                    organizationUuid,
                })(),
            ),
        );
        sources.forEach((source, i) => {
            const expectedOrg = [org, otherOrg][i];
            expect(source.scope).toContain(`org_id%3D${expectedOrg}/`);
            expect(source.tables[0].urls).toHaveLength(12);
            expect(
                source.tables[0].urls.every((url) =>
                    url.includes(`org_id=${expectedOrg}/`),
                ),
            ).toBe(true);
        });
        expect(destroy).toHaveBeenCalledTimes(2);
    });

    it('validates the full listing page before starting its signing requests', async () => {
        send.mockResolvedValue({
            Contents: [
                { Key: key() },
                { Key: 'events/compacted/org_id=other/file.parquet' },
            ],
        });
        await expect(createS3AnalyticsSourceResolver(config)()).rejects.toThrow(
            storageReadMessage,
        );
        expect(getSignedUrl).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledOnce();
    });

    it('uses Google signed URLs for workload identity without AWS signing', async () => {
        const signedUrl = `https://storage.googleapis.com/example-bucket/${key().replace(/=/g, '%3D')}?X-Goog-Signature=test`;
        gcsSign.mockResolvedValue([signedUrl]);
        const source = await createS3AnalyticsSourceResolver({
            ...config,
            storage: {
                endpoint: config.storage.endpoint,
                bucket: config.storage.bucket,
                region: config.storage.region,
                authMode: 'gcp_oauth',
            },
        })();
        expect(source.tables).toEqual([
            {
                name: 'query_events',
                urls: [signedUrl],
                columns: queryEventsCompactedColumns,
            },
        ]);
        expect(gcsSign).toHaveBeenCalledWith(config.storage.bucket, key(), {
            version: 'v4',
            action: 'read',
            expires: expect.any(Number),
        });
        expect(getSignedUrl).not.toHaveBeenCalled();
        expect(source).not.toHaveProperty('httpAuth');
        expect(source).not.toHaveProperty('s3Config');
    });

    it('includes all retained dates across pages, including year-old data, for supported streams only', async () => {
        send.mockResolvedValueOnce({
            Contents: [
                { Key: key('query_events', '2025-09-07') },
                { Key: key('other') },
                { Key: key() },
            ],
            IsTruncated: true,
            NextContinuationToken: 'next',
        }).mockResolvedValueOnce({
            Contents: [
                { Key: key('ai_usage') },
                { Key: key('data_app_events') },
                { Key: key('export_events') },
            ],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.tables.map(({ name }) => name)).toEqual([
            'query_events',
            'ai_usage',
            'data_app_events',
            'export_events',
        ]);
        expect(getSignedUrl).toHaveBeenCalledTimes(5);
        expect(
            vi
                .mocked(getSignedUrl)
                .mock.calls.map(
                    ([, command]) => (command as GetObjectCommand).input.Key,
                ),
        ).toEqual([
            key('query_events', '2025-09-07'),
            key(),
            key('ai_usage'),
            key('data_app_events'),
            key('export_events'),
        ]);
        expect(send.mock.calls[1][0].input.ContinuationToken).toBe('next');
    });

    it('signs only the deterministic dimension snapshots and supplies missing lookup schemas', async () => {
        send.mockResolvedValue({
            Contents: [
                { Key: key() },
                { Key: `${prefix}dim=charts/charts.parquet` },
                { Key: `${prefix}dim=charts/old.parquet` },
                { Key: `${prefix}dim=users/users.parquet` },
                { Key: `${prefix}dim=users/backup/users.parquet` },
                { Key: `${prefix}dim=agents/agents.parquet` },
                { Key: `${prefix}dim=agents/old.parquet` },
            ],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.tables.map(({ name }) => name)).toEqual([
            'query_events',
            'lightdash_charts',
            'lightdash_users',
            'lightdash_agents',
        ]);
        expect(source.emptyTables?.map(({ name }) => name)).toEqual([
            'lightdash_dashboards',
            'lightdash_projects',
            'lightdash_content',
            'lightdash_people',
            'lightdash_agent_evaluation_runs',
            'ai_usage',
            'data_app_events',
            'export_events',
            'agent_steps',
            'mcp_tool_calls',
            'content_views',
            'agent_request_events',
            'embed_view_events',
            'search_events',
            'user_activity',
            'historical_activity',
        ]);
        expect(getSignedUrl).toHaveBeenCalledTimes(4);
    });

    it('signs only supported user activity partitions inside the tenant scope', async () => {
        const activityKey = `${prefix}model=user_activity/stream=export_events/dt=2026-09-07/activity.parquet`;
        send.mockResolvedValue({
            Contents: [
                { Key: activityKey },
                {
                    Key: activityKey.replace(
                        'activity.parquet',
                        'backup.parquet',
                    ),
                },
                { Key: activityKey.replace('export_events', 'unknown_stream') },
                {
                    Key: activityKey.replace(
                        'model=user_activity',
                        'model=other',
                    ),
                },
                { Key: key('agent_steps') },
            ],
        });
        const source = await createS3AnalyticsSourceResolver(config)();
        expect(source.tables.map(({ name }) => name)).toEqual([
            'user_activity',
            'agent_steps',
        ]);
        expect(
            vi
                .mocked(getSignedUrl)
                .mock.calls.map(
                    ([, command]) => (command as GetObjectCommand).input.Key,
                ),
        ).toEqual([activityKey, key('agent_steps')]);
        expect(source.scope).toContain(`org_id%3D${org}/`);
    });

    it('does not treat dimension-only storage as captured event data', async () => {
        send.mockResolvedValue({
            Contents: [{ Key: `${prefix}dim=users/users.parquet` }],
        });
        await expect(createS3AnalyticsSourceResolver(config)()).rejects.toThrow(
            noDataMessage,
        );
    });

    it('prepares only in-range activity files and keeps other sources available', async () => {
        const activity = (day: string) =>
            `${prefix}model=user_activity/stream=query_events/dt=${day}/activity.parquet`;
        const selected = activity('2026-11-06');
        const other = key('agent_steps', '2026-11-01');
        send.mockResolvedValue({
            Contents: [
                { Key: activity('2026-11-05') },
                { Key: selected },
                { Key: activity('2026-11-13') },
                { Key: other },
            ],
        });
        const result = await createS3AnalyticsSourceResolver({
            ...config,
            activityWindow: { start: '2026-11-06', end: '2026-11-13' },
        })(['user_activity', 'agent_steps']);
        expect(result.tables.map(({ name }) => name)).toEqual([
            'user_activity',
            'agent_steps',
        ]);
        expect(
            vi
                .mocked(getSignedUrl)
                .mock.calls.map(
                    ([, command]) => (command as GetObjectCommand).input.Key,
                ),
        ).toEqual([selected, other]);
    });

    it('exposes a typed empty activity table for a date range without files', async () => {
        send.mockResolvedValue({
            Contents: [
                {
                    Key: `${prefix}model=user_activity/stream=query_events/dt=2026-11-05/activity.parquet`,
                },
            ],
        });
        const result = await createS3AnalyticsSourceResolver({
            ...config,
            activityWindow: { start: '2026-11-06', end: '2026-11-13' },
        })(['user_activity']);
        expect(result.tables).toEqual([]);
        expect(result.emptyTables?.map(({ name }) => name)).toContain(
            'user_activity',
        );
        expect(getSignedUrl).not.toHaveBeenCalled();
    });

    it('refreshes the manifest and does not reuse unversioned signatures', async () => {
        const resolve = createS3AnalyticsSourceResolver(config);
        await resolve();
        await resolve();
        expect(send).toHaveBeenCalledTimes(2);
        expect(getSignedUrl).toHaveBeenCalledTimes(2);
        expect(destroy).toHaveBeenCalledTimes(2);
    });

    it('fails rather than exposing partial history when the file cap is exceeded', async () => {
        send.mockResolvedValue({
            Contents: Array.from({ length: 1000 }, (_, index) => ({
                Key: `${prefix}stream=query_events/dt=2025-09-07/part-${index}.parquet`,
            })),
            IsTruncated: true,
            NextContinuationToken: 'next',
        });
        await expect(createS3AnalyticsSourceResolver(config)()).rejects.toThrow(
            'The analytics query exceeds the data file limit.',
        );
        expect(getSignedUrl).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledOnce();
    });

    it.each([
        { ...config, organizationUuid: '../other' },
        { ...config, organizationUuid: '-'.repeat(36) },
        { ...config, storage: { ...config.storage, bucket: 'bucket/other' } },
        {
            ...config,
            storage: { ...config.storage, endpoint: 'http://remote.test' },
        },
        {
            ...config,
            storage: {
                ...config.storage,
                endpoint: 'https://user:pass@host.test',
            },
        },
    ])('rejects unsafe config before accessing storage', (invalid) => {
        expect(() => createS3AnalyticsSourceResolver(invalid)).toThrow();
        expect(createS3ClientFromConfig).not.toHaveBeenCalled();
    });

    it.each([
        { Contents: [{ Key: 'events/compacted/org_id=other/file.parquet' }] },
        {
            Contents: [
                {
                    Key: 'events/compacted/org_id=00000000-0000-0000-0000-000000000002/stream=export_events/dt=2026-09-07/part.parquet',
                },
            ],
        },
        { Contents: [], IsTruncated: true },
    ])('fails closed on invalid or incomplete manifests', async (response) => {
        send.mockResolvedValue(response);
        await expect(createS3AnalyticsSourceResolver(config)()).rejects.toThrow(
            storageReadMessage,
        );
        expect(getSignedUrl).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledOnce();
    });

    it.each([
        { Contents: [], IsTruncated: false },
        { IsTruncated: false },
        { Contents: [{ Key: key('other') }] },
        { Contents: [{ Key: `${prefix}../other/part.parquet` }] },
    ])(
        'explains missing data through the project connection test',
        async (response) => {
            send.mockResolvedValue(response);
            await expect(testConnection()).rejects.toEqual(
                new ParameterError(noDataMessage),
            );
            expect(getSignedUrl).not.toHaveBeenCalled();
            expect(destroy).toHaveBeenCalledOnce();
            // The dependency parser and query session are both disposed.
            expect(connection.closeSync).toHaveBeenCalledTimes(2);
            expect(closeInstance).toHaveBeenCalledTimes(2);
        },
    );

    it('waits for all listing pages before reporting no data', async () => {
        send.mockResolvedValueOnce({
            Contents: [],
            IsTruncated: true,
            NextContinuationToken: 'next',
        }).mockResolvedValueOnce({ Contents: [], IsTruncated: false });
        await expect(testConnection()).rejects.toEqual(
            new ParameterError(noDataMessage),
        );
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0].input.ContinuationToken).toBe('next');
    });

    it.each(['storage failure', 'incomplete pagination', 'later page failure'])(
        'keeps %s sanitized through the project connection test',
        async (failure) => {
            if (failure === 'storage failure') {
                send.mockRejectedValue(new ParameterError('writer-secret'));
            } else if (failure === 'incomplete pagination') {
                send.mockResolvedValue({ Contents: [], IsTruncated: true });
            } else {
                send.mockResolvedValueOnce({
                    Contents: [],
                    IsTruncated: true,
                    NextContinuationToken: 'next',
                }).mockRejectedValueOnce(new Error('writer-secret'));
            }
            await expect(testConnection()).rejects.toMatchObject({
                message: storageReadMessage,
                code: 'storage_read_failed',
            });
            expect(getSignedUrl).not.toHaveBeenCalled();
            expect(destroy).toHaveBeenCalledOnce();
        },
    );

    it.each([
        {
            error: new S3ServiceException({
                name: 'AccessDenied',
                message: 'writer-secret and X-Amz-Signature=secret',
                $fault: 'client',
                $metadata: { httpStatusCode: 403 },
            }),
            message: 'Access to analytics storage was denied.',
            code: 'storage_access_denied',
            storageStatus: 403,
        },
        {
            error: Object.assign(new Error('private endpoint'), {
                code: 'ECONNRESET',
            }),
            message:
                'A network error interrupted access to analytics storage. Try again.',
            code: 'storage_network_error',
            storageStatus: null,
        },
    ])('returns a safe message for $code', async ({ error, ...expected }) => {
        send.mockRejectedValue(error);
        await expect(testConnection()).rejects.toMatchObject(expected);
    });

    it('sanitizes SDK errors without falling back to bucket credentials', async () => {
        send.mockRejectedValue(
            new Error('writer-secret and X-Amz-Signature=secret'),
        );
        await expect(
            createS3AnalyticsSourceResolver(config)(),
        ).rejects.toMatchObject({
            message: storageReadMessage,
        });
        expect(getSignedUrl).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledOnce();
    });
});
