import { getErrorMessage } from '@lightdash/common';
import { JobHelpers } from 'graphile-worker';
import Logger from '../logging/logger';

// Server-wide limits only: a query over its own limit ("(for query)") fails the same way on retry.
const WAREHOUSE_OVERLOAD_PATTERNS = [
    /(?:memory limit \((?:total|for user)\)|\((?:total|for user)\) memory limit) exceeded/i,
    /OvercommitTracker/,
    /too many simultaneous queries/i,
];

const RETRY_BASE_DELAY_MS = 2 * 60 * 1000;
const RETRY_MAX_BASE_DELAY_MS = 15 * 60 * 1000;

export const isWarehouseOverloadError = (error: unknown): boolean => {
    const message = getErrorMessage(error);
    return WAREHOUSE_OVERLOAD_PATTERNS.some((pattern) => pattern.test(message));
};

// Doubles per attempt, then scales by 1-2x so jobs that failed together spread out.
export const getWarehouseOverloadRetryDelayMs = (
    attempt: number,
    random: () => number = Math.random,
): number => {
    const base = Math.min(
        RETRY_BASE_DELAY_MS * 2 ** Math.max(attempt - 1, 0),
        RETRY_MAX_BASE_DELAY_MS,
    );
    return Math.round(base * (1 + random()));
};

/**
 * Pushes the job's run_at forward before graphile fails it. graphile's
 * fail_job schedules the retry at greatest(now(), run_at) + exp(attempts)s,
 * so the retry lands after this delay instead of seconds later.
 */
export const deferRetryAfterWarehouseOverload = async (
    helpers: Pick<JobHelpers, 'job' | 'withPgClient'>,
    error: unknown,
): Promise<number | null> => {
    const { job } = helpers;
    if (job.attempts >= job.max_attempts || !isWarehouseOverloadError(error))
        return null;

    const delayMs = getWarehouseOverloadRetryDelayMs(job.attempts);
    try {
        await helpers.withPgClient((client) =>
            client.query(
                `UPDATE graphile_worker.jobs
                 SET run_at = now() + make_interval(secs => $2)
                 WHERE id = $1 AND locked_by = $3`,
                [job.id, delayMs / 1000, job.locked_by],
            ),
        );
    } catch (e) {
        Logger.warn(
            `Could not defer retry of job ${job.id} after warehouse overload: ${getErrorMessage(e)}`,
        );
        return null;
    }
    Logger.info(
        `Warehouse overloaded: job ${job.id} (${job.task_identifier}) attempt ${job.attempts}/${job.max_attempts} retries in ${Math.round(delayMs / 1000)}s`,
    );
    return delayMs;
};
