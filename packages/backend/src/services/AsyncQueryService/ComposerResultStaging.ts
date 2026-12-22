import { once } from 'es-toolkit/compat';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import Logger from '../../logging/logger';

const DOWNLOAD_TIMEOUT_MS = 30 * 1000;

/** Shared by every query in the process. */
export const MAX_STAGED_BYTES = 1024 ** 3;
let stagedBytes = 0;

/** Hosts can share a temp volume, and their process ids overlap. */
const HOST_PREFIX = `composer-results-${hostname()}_`;

const isOtherLiveProcess = (pid: number) => {
    if (pid === process.pid) return false;
    try {
        return process.kill(pid, 0);
    } catch (error) {
        return (error as NodeJS.ErrnoException).code !== 'ESRCH';
    }
};

/** A killed process leaves its directories behind. Run before creating any. */
export const removeAbandonedResults = async () => {
    const names = await readdir(tmpdir());
    const abandoned = names.filter((name) => {
        if (!name.startsWith(HOST_PREFIX)) return false;
        // Anything else after the prefix belongs to a longer hostname
        const pid = name.slice(HOST_PREFIX.length).match(/^(\d+)-[^-_]+$/)?.[1];
        return pid !== undefined && !isOtherLiveProcess(Number(pid));
    });
    await Promise.all(
        abandoned.map((name) =>
            rm(join(tmpdir(), name), { recursive: true, force: true }),
        ),
    );
};

const removeAbandonedResultsOnce = once(removeAbandonedResults);

export async function stageComposerFiles(
    storage: Pick<S3ResultsFileStorageClient, 'getDownloadStream'>,
    files: readonly { key: string; fileExtension: 'jsonl' | 'parquet' }[],
): Promise<{
    localPathByKey: Record<string, string>;
    cleanup: () => Promise<void>;
}> {
    await removeAbandonedResultsOnce();
    const directory = await mkdtemp(
        join(tmpdir(), `${HOST_PREFIX}${process.pid}-`),
    );
    let ownBytes = 0;
    const cleanup = async () => {
        await rm(directory, { recursive: true, force: true, maxRetries: 3 });
        stagedBytes -= ownBytes;
        ownBytes = 0;
    };
    const withinBudget = async function* withinBudget(
        source: AsyncIterable<Buffer>,
    ) {
        for await (const chunk of source) {
            if (stagedBytes + chunk.length > MAX_STAGED_BYTES)
                throw new Error('Local query results are over their size cap');
            ownBytes += chunk.length;
            stagedBytes += chunk.length;
            yield chunk;
        }
    };
    const uniqueFiles = [
        ...new Map(files.map((file) => [file.key, file])).values(),
    ];
    const localPathByKey = Object.fromEntries(
        uniqueFiles.map(({ key }, index) => [key, join(directory, `${index}`)]),
    );
    const failed = new AbortController();
    const signal = AbortSignal.any([
        failed.signal,
        AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    ]);
    const downloads = uniqueFiles.map(async ({ key, fileExtension }) => {
        const path = localPathByKey[key];
        const suffix = `.${fileExtension}`;
        const download = await storage.getDownloadStream(
            key.endsWith(suffix) ? key.slice(0, -suffix.length) : key,
            fileExtension,
            signal,
        );
        await pipeline(
            download,
            withinBudget,
            createWriteStream(path, { mode: 0o600, flags: 'wx' }),
            { signal },
        );
    });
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

export async function stageComposerResults(
    storage: Pick<S3ResultsFileStorageClient, 'getDownloadStream'>,
    keys: readonly string[],
): ReturnType<typeof stageComposerFiles> {
    return stageComposerFiles(
        storage,
        keys.map((key) => ({ key, fileExtension: 'jsonl' })),
    );
}
