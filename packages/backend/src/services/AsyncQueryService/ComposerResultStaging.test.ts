import {
    GetObjectCommand,
    NoSuchKey,
    PutObjectCommand,
    S3,
} from '@aws-sdk/client-s3';
import { ResultsExpiredError } from '@lightdash/common';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import {
    clearComposerResultStagingCache,
    getComposerResultStagingCacheStats,
    stageComposerResults,
} from './ComposerResultStaging';

describe('stageComposerResults', () => {
    const contents = Buffer.from('{"value":1}\n');
    const getDownloadStream = vi.fn(async (_key: string) =>
        Readable.from([contents]),
    );
    const storage = { configuration: { bucket: 'results' }, getDownloadStream };
    let scratch: string;

    beforeEach(async () => {
        scratch = await mkdtemp(join(tmpdir(), 'composer-results-test-'));
        vi.stubEnv('TMPDIR', scratch);
        clearComposerResultStagingCache();
        getDownloadStream.mockReset();
        getDownloadStream.mockImplementation(async () =>
            Readable.from([contents]),
        );
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        vi.useRealTimers();
        clearComposerResultStagingCache();
        await rm(scratch, { recursive: true, force: true });
    });

    it('stages the first read from a successful small upload without an S3 GET', async () => {
        const client = new S3ResultsFileStorageClient({
            lightdashConfig: lightdashConfigMock,
        });
        const putStarted = Promise.withResolvers<void>();
        const putFinished = Promise.withResolvers<object>();
        const send = vi
            .spyOn(S3.prototype, 'send')
            .mockImplementation(async (command) => {
                if (!(command instanceof PutObjectCommand))
                    throw new Error('Unexpected S3 request');
                putStarted.resolve();
                return putFinished.promise;
            });
        const upload = client.createUploadStream('upstream.jsonl', {
            contentType: 'application/jsonl',
        });
        await upload.write([{ value: 1 }]);
        const closing = upload.close();
        await putStarted.promise;
        expect(getComposerResultStagingCacheStats().entries).toBe(0);
        putFinished.resolve({});
        await closing;

        const result = await stageComposerResults(client, [
            'upstream',
            'upstream.jsonl',
        ]);
        expect(result.stats).toMatchObject({
            cacheHits: 1,
            cacheMisses: 0,
            downloadedBytes: 0,
        });
        expect(await readFile(result.localPathByKey.upstream)).toEqual(
            contents,
        );
        expect(send).toHaveBeenCalledExactlyOnceWith(
            expect.any(PutObjectCommand),
        );
        await result.cleanup();
    });

    it('leaves the staging cache empty when the upload fails', async () => {
        const client = new S3ResultsFileStorageClient({
            lightdashConfig: lightdashConfigMock,
        });
        const failure = new Error('Upload failed');
        const send = vi.spyOn(S3.prototype, 'send').mockRejectedValue(failure);
        const upload = client.createUploadStream('upstream.jsonl', {
            contentType: 'application/jsonl',
        });
        await upload.write([{ value: 1 }]);
        await expect(upload.close()).rejects.toBe(failure);
        expect(send).toHaveBeenCalledExactlyOnceWith(
            expect.any(PutObjectCommand),
        );
        expect(getComposerResultStagingCacheStats().entries).toBe(0);
    });

    it.each([
        { keys: ['upstream'] },
        { keys: ['upstream.jsonl'] },
        { keys: ['upstream', 'upstream.jsonl'] },
    ])('stages $keys from one S3 object', async ({ keys }) => {
        const client = new S3ResultsFileStorageClient({
            lightdashConfig: lightdashConfigMock,
        });
        const send = vi
            .spyOn(S3.prototype, 'send')
            .mockImplementation(async (command) => {
                if (
                    !(command instanceof GetObjectCommand) ||
                    command.input.Key !== 'upstream.jsonl'
                ) {
                    throw new NoSuchKey({
                        $metadata: {},
                        message: 'Missing',
                    });
                }
                return { Body: Readable.from([contents]) };
            });
        const staged = await stageComposerResults(client, keys);
        try {
            expect(send).toHaveBeenCalledOnce();
            expect(staged.stagedFiles).toHaveLength(1);
            expect(keys.map((key) => staged.localPathByKey[key])).toEqual(
                keys.map(() => staged.stagedFiles[0]),
            );
            expect(await readFile(staged.stagedFiles[0])).toEqual(contents);
        } finally {
            await staged.cleanup();
        }
    });

    it('downloads distinct keys in parallel and stages each once with private permissions', async () => {
        const first = Promise.withResolvers<Readable>();
        getDownloadStream.mockReturnValueOnce(first.promise);
        const staging = stageComposerResults(storage, ['a', 'b', 'a']);

        await vi.waitFor(() =>
            expect(getDownloadStream.mock.calls).toEqual([['a'], ['b']]),
        );
        first.resolve(Readable.from([contents]));
        const result = await staging;

        expect(result.stagedFiles).toEqual([
            join(result.tempDir, '0.jsonl'),
            join(result.tempDir, '1.jsonl'),
        ]);
        expect(result.stagedFiles).toEqual([
            result.localPathByKey.a,
            result.localPathByKey.b,
        ]);
        expect((await stat(result.tempDir)).mode % 0o10000).toBe(0o700);
        expect((await stat(result.stagedFiles[0])).mode % 0o10000).toBe(0o600);
        expect(await readFile(result.stagedFiles[0])).toEqual(contents);
        expect(result.stats).toMatchObject({
            cacheHits: 0,
            cacheMisses: 2,
            downloadedBytes: contents.length * 2,
        });

        await result.cleanup();
        await result.cleanup();
        expect(await readdir(scratch)).toEqual([]);
    });

    it('reuses cached bytes per bucket until expiry', async () => {
        await (await stageComposerResults(storage, ['a'])).cleanup();
        const hit = await stageComposerResults(storage, ['a']);
        expect(hit.stats).toMatchObject({
            cacheHits: 1,
            cacheMisses: 0,
            downloadedBytes: 0,
        });
        expect(await readFile(hit.localPathByKey.a)).toEqual(contents);
        await hit.cleanup();

        await (
            await stageComposerResults(
                { ...storage, configuration: { bucket: 'other' } },
                ['a'],
            )
        ).cleanup();
        expect(getDownloadStream).toHaveBeenCalledTimes(2);
        expect(getComposerResultStagingCacheStats()).toEqual({
            entries: 2,
            totalBytes: contents.length * 2,
            hits: 1,
            misses: 2,
        });

        vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 100);
        await (await stageComposerResults(storage, ['a'])).cleanup();
        expect(getDownloadStream).toHaveBeenCalledTimes(3);
        expect(getComposerResultStagingCacheStats().entries).toBe(1);
    });

    it('evicts the least recently used entry when the byte budget is full', async () => {
        const entry = Buffer.alloc(2 * 1024 * 1024);
        getDownloadStream.mockImplementation(async () =>
            Readable.from([entry]),
        );
        await (await stageComposerResults(storage, ['0'])).cleanup();
        await (await stageComposerResults(storage, ['1'])).cleanup();
        await (
            await stageComposerResults(
                storage,
                Array.from({ length: 30 }, (_, i) => String(i + 2)),
            )
        ).cleanup();
        await (await stageComposerResults(storage, ['0'])).cleanup();
        await (await stageComposerResults(storage, ['32'])).cleanup();

        expect(getComposerResultStagingCacheStats()).toMatchObject({
            entries: 32,
            totalBytes: 64 * 1024 * 1024,
        });
        const result = await stageComposerResults(storage, ['0', '1']);
        expect(result.stats).toMatchObject({ cacheHits: 1, cacheMisses: 1 });
        expect(getDownloadStream.mock.lastCall).toEqual(['1']);
        await result.cleanup();
    });

    it('writes oversized results before the stream ends and omits them from the cache', async () => {
        const stream = new PassThrough();
        getDownloadStream.mockResolvedValueOnce(stream);
        const staging = stageComposerResults(storage, ['large']);
        const prefix = Buffer.alloc(2 * 1024 * 1024, 65);
        stream.write(prefix);
        stream.write(contents);

        await vi.waitFor(async () => {
            const [directory] = await readdir(scratch);
            const file = await stat(join(scratch, directory, '0.jsonl'));
            expect(file.size).toBe(prefix.length + contents.length);
        });
        stream.end(contents);
        const result = await staging;

        expect(result.stats.downloadedBytes).toBe(
            prefix.length + 2 * contents.length,
        );
        expect(await readFile(result.localPathByKey.large)).toEqual(
            Buffer.concat([prefix, contents, contents]),
        );
        expect(getComposerResultStagingCacheStats().entries).toBe(0);
        await result.cleanup();
    });

    it('fails and cleans up when a download stalls past the deadline', async () => {
        const deadline = new AbortController();
        vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
        const stalled = new PassThrough();
        getDownloadStream
            .mockResolvedValueOnce(stalled)
            .mockReturnValueOnce(new Promise(() => {}));
        const staging = stageComposerResults(storage, ['body', 'headers']);
        const error = new Error('timed out');
        const failed = staging.catch((reason: unknown) => reason);

        await vi.waitFor(() =>
            expect(getDownloadStream).toHaveBeenCalledTimes(2),
        );
        deadline.abort(error);
        expect(await failed).toBe(error);
        await vi.waitFor(() => expect(stalled.destroyed).toBe(true));
        expect(await readdir(scratch)).toEqual([]);
    });

    it('cleans up on failure, preserving the original error and destroying late downloads', async () => {
        const late = Promise.withResolvers<Readable>();
        const broken = new PassThrough();
        const error = new ResultsExpiredError();
        getDownloadStream
            .mockReturnValueOnce(late.promise)
            .mockResolvedValueOnce(broken);
        const staging = stageComposerResults(storage, ['late', 'broken']);
        const failed = staging.catch((reason: unknown) => reason);

        await vi.waitFor(() =>
            expect(getDownloadStream).toHaveBeenCalledTimes(2),
        );
        broken.destroy(error);
        expect(await failed).toBe(error);
        expect(await readdir(scratch)).toEqual([]);

        const stream = new PassThrough();
        late.resolve(stream);
        await vi.waitFor(() => expect(stream.destroyed).toBe(true));
        expect(await readdir(scratch)).toEqual([]);
    });
});
