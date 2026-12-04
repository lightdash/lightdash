import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import Logger from '../../logging/logger';

const DOWNLOAD_TIMEOUT_MS = 30 * 1000;

/** Shared by every query in the process. */
export const MAX_STAGED_BYTES = 1024 ** 3;
let stagedBytes = 0;

export async function stageComposerResults(
    storage: Pick<S3ResultsFileStorageClient, 'getDownloadStream'>,
    keys: readonly string[],
): Promise<{
    localPathByKey: Record<string, string>;
    cleanup: () => Promise<void>;
}> {
    const directory = await mkdtemp(join(tmpdir(), 'composer-results-'));
    let ownBytes = 0;
    const cleanup = async () => {
        stagedBytes -= ownBytes;
        ownBytes = 0;
        await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    };
    const withinBudget = async function* withinBudget(
        source: AsyncIterable<Buffer>,
    ) {
        for await (const chunk of source) {
            ownBytes += chunk.length;
            stagedBytes += chunk.length;
            if (stagedBytes > MAX_STAGED_BYTES)
                throw new Error('Local query results are over their size cap');
            yield chunk;
        }
    };
    const localPathByKey = Object.fromEntries(
        [...new Set(keys)].map((key, index) => [
            key,
            join(directory, `${index}`),
        ]),
    );
    const failed = new AbortController();
    const signal = AbortSignal.any([
        failed.signal,
        AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    ]);
    const downloads = Object.entries(localPathByKey).map(
        async ([key, path]) => {
            const download = await storage.getDownloadStream(
                key.replace(/\.jsonl$/, ''),
                'jsonl',
                signal,
            );
            await pipeline(
                download,
                withinBudget,
                createWriteStream(path, { mode: 0o600, flags: 'wx' }),
                { signal },
            );
        },
    );
    try {
        await Promise.all(downloads);
    } catch (error) {
        failed.abort();
        await Promise.allSettled(downloads);
        await cleanup().catch((cleanupError: unknown) => {
            Logger.warn('Failed to remove local query results', cleanupError);
        });
        throw error;
    }
    return { localPathByKey, cleanup };
}
