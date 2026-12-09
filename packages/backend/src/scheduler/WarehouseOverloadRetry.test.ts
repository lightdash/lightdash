import {
    deferRetryAfterWarehouseOverload,
    getWarehouseOverloadRetryDelayMs,
    isWarehouseOverloadError,
} from './WarehouseOverloadRetry';

const CLICKHOUSE_TOTAL_MEMORY_ERROR =
    '(total) memory limit exceeded: would use 7.07 GiB (attempt to allocate chunk of 8.64 KiB), current RSS: 7.08 GiB, maximum: 7.07 GiB. OvercommitTracker decision: Query was selected to stop by OvercommitTracker. Untracked memory across all threads: -31.61 MiB: (while reading column x): While executing MergeTreeSelect(pool: ReadPool, algorithm: Thread)';

describe('isWarehouseOverloadError', () => {
    it.each([
        CLICKHOUSE_TOTAL_MEMORY_ERROR,
        'Memory limit (total) exceeded: would use 9.31 GiB (attempt to allocate chunk of 4219172 bytes), maximum: 9.31 GiB',
        'Memory limit (for user) exceeded: would use 2.00 GiB, maximum: 2.00 GiB',
        '(total) memory limit exceeded: would use 6.84 GiB (attempt to allocate chunk of 0.00 B), current RSS: 6.83 GiB, maximum: 6.83 GiB. OvercommitTracker decision: Memory overcommit has not freed enough memory.',
        'Too many simultaneous queries. Maximum: 100',
    ])('matches %s', (message) => {
        expect(isWarehouseOverloadError(new Error(message))).toBe(true);
    });

    it.each([
        'Memory limit (for query) exceeded: would use 10.00 GiB, maximum: 10.00 GiB',
        'Syntax error: failed at position 12',
        'Not enough privileges. To execute this query, it is necessary to have the grant SELECT',
        'Warehouse query failed',
    ])('does not match %s', (message) => {
        expect(isWarehouseOverloadError(new Error(message))).toBe(false);
    });
});

describe('getWarehouseOverloadRetryDelayMs', () => {
    const minutes = (ms: number) => ms / 60_000;

    it('doubles per attempt and caps the base at 15 minutes', () => {
        expect(
            [1, 2, 3, 4, 5].map((attempt) =>
                minutes(getWarehouseOverloadRetryDelayMs(attempt, () => 0)),
            ),
        ).toEqual([2, 4, 8, 15, 15]);
    });

    it('adds up to 100% jitter', () => {
        expect(minutes(getWarehouseOverloadRetryDelayMs(1, () => 0.5))).toBe(3);
        expect(
            minutes(getWarehouseOverloadRetryDelayMs(5, () => 0.999)),
        ).toBeCloseTo(30, 1);
    });
});

describe('deferRetryAfterWarehouseOverload', () => {
    const makeHelpers = (attempts: number, maxAttempts: number) => {
        const query = vi.fn().mockResolvedValue({ rowCount: 1 });
        return {
            query,
            helpers: {
                job: {
                    id: '42',
                    attempts,
                    max_attempts: maxAttempts,
                    locked_by: 'worker-1',
                    task_identifier: 'uploadGsheets',
                },
                withPgClient: vi.fn((cb) => cb({ query })),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
        };
    };

    it('moves run_at of the locked job forward when retries remain', async () => {
        const { helpers, query } = makeHelpers(1, 6);
        const delayMs = await deferRetryAfterWarehouseOverload(
            helpers,
            new Error(CLICKHOUSE_TOTAL_MEMORY_ERROR),
        );

        expect(delayMs).toBeGreaterThanOrEqual(2 * 60_000);
        expect(delayMs).toBeLessThanOrEqual(4 * 60_000);
        expect(query).toHaveBeenCalledWith(
            expect.stringContaining('UPDATE graphile_worker.jobs'),
            ['42', delayMs! / 1000, 'worker-1'],
        );
    });

    it('does nothing on the final attempt', async () => {
        const { helpers, query } = makeHelpers(6, 6);
        expect(
            await deferRetryAfterWarehouseOverload(
                helpers,
                new Error(CLICKHOUSE_TOTAL_MEMORY_ERROR),
            ),
        ).toBeNull();
        expect(query).not.toHaveBeenCalled();
    });

    it('does nothing for other errors', async () => {
        const { helpers, query } = makeHelpers(1, 6);
        expect(
            await deferRetryAfterWarehouseOverload(
                helpers,
                new Error('Syntax error'),
            ),
        ).toBeNull();
        expect(query).not.toHaveBeenCalled();
    });

    it('keeps the default retry when the update fails', async () => {
        const { helpers, query } = makeHelpers(1, 6);
        query.mockRejectedValueOnce(new Error('connection lost'));
        expect(
            await deferRetryAfterWarehouseOverload(
                helpers,
                new Error(CLICKHOUSE_TOTAL_MEMORY_ERROR),
            ),
        ).toBeNull();
    });
});
