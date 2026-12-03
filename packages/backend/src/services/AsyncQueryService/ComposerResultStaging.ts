import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
    cacheComposerResultBytes,
    getCachedComposerResultBytes,
    getComposerResultCacheKey,
    maxComposerResultCacheEntryBytes,
    normalizeResultObjectKey,
} from '../../clients/ResultsFileStorageClients/ComposerResultStagingCache';
import type { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import Logger from '../../logging/logger';

const stagingTimeoutMs = 2 * 60 * 1000;

export {
    clearComposerResultStagingCache,
    getComposerResultStagingCacheStats,
} from '../../clients/ResultsFileStorageClients/ComposerResultStagingCache';

type ResultsStorage = Pick<S3ResultsFileStorageClient, 'getDownloadStream'> & {
    configuration:
        | Pick<
              NonNullable<S3ResultsFileStorageClient['configuration']>,
              'bucket'
          >
        | null
        | undefined;
};

const fileOptions = { mode: 0o600, flag: 'wx' } as const;

export async function stageComposerResults(
    storage: ResultsStorage,
    keys: readonly string[],
) {
    const started = performance.now();
    const tempDir = await mkdtemp(join(tmpdir(), 'composer-results-'));
    const cleanup = () =>
        rm(tempDir, { recursive: true, force: true, maxRetries: 3 });
    const fileNameByKey = Object.fromEntries(
        keys.map((key) => [key, normalizeResultObjectKey(key)]),
    );
    const localPathByFileName = Object.fromEntries(
        [...new Set(Object.values(fileNameByKey))].map((fileName, index) => [
            fileName,
            join(tempDir, `${index}.jsonl`),
        ]),
    );
    const abort = new AbortController();
    const { signal } = abort;
    const timeout = AbortSignal.timeout(stagingTimeoutMs);
    const timedOut = new Promise<never>((_resolve, reject) => {
        timeout.addEventListener('abort', () => reject(timeout.reason), {
            once: true,
        });
    });
    const stats = { cacheHits: 0, cacheMisses: 0, downloadedBytes: 0 };

    try {
        const downloads = Promise.all(
            Object.entries(localPathByFileName).map(
                async ([fileName, path]) => {
                    const cacheKey = getComposerResultCacheKey(
                        storage,
                        fileName,
                    );
                    const cached = cacheKey
                        ? getCachedComposerResultBytes(cacheKey)
                        : undefined;
                    if (cached) {
                        stats.cacheHits += 1;
                        await writeFile(path, cached, {
                            ...fileOptions,
                            signal,
                        });
                        return;
                    }

                    stats.cacheMisses += 1;
                    const download = await storage.getDownloadStream(fileName);
                    if (signal.aborted) {
                        download.destroy();
                        signal.throwIfAborted();
                    }

                    let bytes = 0;
                    let cacheEntry: Buffer | undefined;
                    await pipeline(
                        download,
                        async function* stageDownload(
                            source: AsyncIterable<Buffer | string>,
                        ) {
                            const chunks: Buffer[] = [];
                            let buffering = cacheKey !== null;
                            for await (const data of source) {
                                const chunk =
                                    typeof data === 'string'
                                        ? Buffer.from(data)
                                        : data;
                                bytes += chunk.length;
                                if (
                                    buffering &&
                                    bytes <= maxComposerResultCacheEntryBytes
                                ) {
                                    chunks.push(chunk);
                                } else {
                                    if (buffering) {
                                        buffering = false;
                                        yield* chunks;
                                        chunks.length = 0;
                                    }
                                    yield chunk;
                                }
                            }
                            if (buffering) {
                                cacheEntry = Buffer.concat(chunks, bytes);
                                chunks.length = 0;
                                yield cacheEntry;
                            }
                        },
                        createWriteStream(path, {
                            mode: fileOptions.mode,
                            flags: fileOptions.flag,
                        }),
                        { signal },
                    );
                    stats.downloadedBytes += bytes;
                    if (cacheKey && cacheEntry)
                        cacheComposerResultBytes(cacheKey, cacheEntry);
                },
            ),
        );
        await Promise.race([downloads, timedOut]);
    } catch (error) {
        abort.abort();
        await cleanup().catch((cleanupError: unknown) => {
            Logger.warn('Failed to remove staged query results', cleanupError);
        });
        throw error;
    }

    return {
        tempDir,
        localPathByKey: Object.fromEntries(
            Object.entries(fileNameByKey).map(([key, fileName]) => [
                key,
                localPathByFileName[fileName],
            ]),
        ),
        stagedFiles: Object.values(localPathByFileName),
        stats: { ...stats, stagingMs: performance.now() - started },
        cleanup,
    };
}
