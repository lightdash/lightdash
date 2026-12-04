import { ResultsExpiredError } from '@lightdash/common';
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    MAX_STAGED_BYTES,
    removeAbandonedResults,
    stageComposerResults,
} from './ComposerResultStaging';

describe('stageComposerResults', () => {
    const contents = Buffer.from('{"value":1}\n');
    const getDownloadStream = vi.fn(
        async (_key: string, _extension?: string, _signal?: AbortSignal) =>
            Readable.from([contents]),
    );
    const storage = { getDownloadStream };
    let scratch: string;

    beforeEach(async () => {
        scratch = await mkdtemp(join(tmpdir(), 'composer-results-test-'));
        vi.stubEnv('TMPDIR', scratch);
        getDownloadStream.mockReset();
        getDownloadStream.mockImplementation(async () =>
            Readable.from([contents]),
        );
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await rm(scratch, { recursive: true, force: true });
    });

    it('downloads each file once into a private directory', async () => {
        const { localPathByKey, cleanup } = await stageComposerResults(
            storage,
            ['a.jsonl', 'b.jsonl', 'a.jsonl'],
        );

        expect(getDownloadStream.mock.calls.map(([key]) => key)).toEqual([
            'a',
            'b',
        ]);
        const path = localPathByKey['a.jsonl'];
        expect(await readFile(path)).toEqual(contents);
        expect(basename(path)).toBe('0');
        expect((await stat(dirname(path))).mode % 0o10000).toBe(0o700);
        expect((await stat(path)).mode % 0o10000).toBe(0o600);

        await cleanup();
        expect(await readdir(scratch)).toEqual([]);
    });

    it('cancels the other downloads and cleans up when one fails', async () => {
        const error = new ResultsExpiredError();
        const stalledBody = new PassThrough();
        getDownloadStream
            .mockImplementationOnce(
                (_key, _extension, signal) =>
                    new Promise((_resolve, reject) => {
                        signal?.addEventListener('abort', () =>
                            reject(signal.reason),
                        );
                    }),
            )
            .mockResolvedValueOnce(stalledBody)
            .mockRejectedValueOnce(error);

        await expect(
            stageComposerResults(storage, ['headers', 'body', 'expired']),
        ).rejects.toBe(error);
        expect(stalledBody.destroyed).toBe(true);
        expect(await readdir(scratch)).toEqual([]);
    });

    it('removes only what dead processes left behind', async () => {
        const own = `composer-results-${hostname()}_`;
        const kept = [
            `${own}${process.ppid}-live`,
            `composer-results-${hostname()}-2_${process.pid}-live`,
            `composer-results-${hostname()}_99999999_${process.pid}-live`,
            'unrelated',
        ];
        await Promise.all(
            [
                ...kept,
                `${own}${process.pid}-restarted`,
                `${own}99999999-dead`,
            ].map((name) => mkdir(join(scratch, name))),
        );
        await removeAbandonedResults();
        expect((await readdir(scratch)).sort()).toEqual(kept.sort());
    });

    it('stops at the deadline', async () => {
        const deadline = new AbortController();
        vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
        getDownloadStream.mockResolvedValueOnce(new PassThrough());
        const staging = stageComposerResults(storage, ['stalled']);
        deadline.abort();

        await expect(staging).rejects.toThrow(/abort/i);
        expect(await readdir(scratch)).toEqual([]);
    });

    it('refuses results over the shared size cap, then frees their room', async () => {
        const chunk = Buffer.alloc(64);
        Object.defineProperty(chunk, 'length', { value: MAX_STAGED_BYTES + 1 });
        getDownloadStream.mockResolvedValueOnce(Readable.from([chunk]));
        await expect(stageComposerResults(storage, ['huge'])).rejects.toThrow(
            'size cap',
        );

        const { cleanup } = await stageComposerResults(storage, ['small']);
        await cleanup();
        expect(await readdir(scratch)).toEqual([]);
    });
});
