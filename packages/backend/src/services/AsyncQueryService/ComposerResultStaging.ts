import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import Logger from '../../logging/logger';

const stagingTimeoutMs = 2 * 60 * 1000;

type ResultsStorage = Pick<S3ResultsFileStorageClient, 'getDownloadStream'>;

export async function stageComposerResults(
    storage: ResultsStorage,
    keys: readonly string[],
) {
    const started = performance.now();
    const tempDir = await mkdtemp(join(tmpdir(), 'composer-results-'));
    const cleanup = () =>
        rm(tempDir, { recursive: true, force: true, maxRetries: 3 });
    const fileNameByKey = Object.fromEntries(
        keys.map((key) => [key, key.replace(/\.jsonl$/, '')]),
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
    let downloadedBytes = 0;

    try {
        const downloads = Promise.all(
            Object.entries(localPathByFileName).map(
                async ([fileName, path]) => {
                    const download = await storage.getDownloadStream(fileName);
                    if (signal.aborted) {
                        download.destroy();
                        signal.throwIfAborted();
                    }

                    const file = createWriteStream(path, {
                        mode: 0o600,
                        flags: 'wx',
                    });
                    await pipeline(download, file, { signal });
                    downloadedBytes += file.bytesWritten;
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
        stats: { downloadedBytes, stagingMs: performance.now() - started },
        cleanup,
    };
}
