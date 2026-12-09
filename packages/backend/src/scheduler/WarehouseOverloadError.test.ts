import { isWarehouseOverloadError } from './WarehouseOverloadError';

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
