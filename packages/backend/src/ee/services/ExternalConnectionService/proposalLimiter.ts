import { TooManyRequestsError } from '@lightdash/common';

const WINDOW_MS = 60_000;
/** Proposals one user may start a minute: each is a paid model call. */
export const MAX_PROPOSALS_PER_MINUTE = 5;
/** Proposals one user may have running at once. */
export const MAX_CONCURRENT_PROPOSALS = 2;
// Past this many users the map drops those who have gone quiet
const SWEEP_SIZE = 5_000;

type Usage = { starts: number[]; running: number };

/**
 * Limits how often and how many at once one user may ask the model to
 * propose a connection config. Counts live in this process, so with several
 * API instances the ceiling is the limit times their number.
 */
export class ProposalLimiter {
    private readonly usageByUser = new Map<string, Usage>();

    async run<T>(userUuid: string, propose: () => Promise<T>): Promise<T> {
        const now = Date.now();
        this.sweep(now);
        const usage = this.usageByUser.get(userUuid) ?? {
            starts: [],
            running: 0,
        };
        usage.starts = usage.starts.filter((start) => now - start < WINDOW_MS);
        this.usageByUser.set(userUuid, usage);
        if (usage.running >= MAX_CONCURRENT_PROPOSALS) {
            throw new TooManyRequestsError(
                'A proposal is already being written. Wait for it to finish.',
            );
        }
        if (usage.starts.length >= MAX_PROPOSALS_PER_MINUTE) {
            const retryAfterSeconds = Math.max(
                1,
                Math.ceil((usage.starts[0] + WINDOW_MS - now) / 1000),
            );
            throw new TooManyRequestsError(
                `Too many connection proposals. Try again in ${retryAfterSeconds}s.`,
            );
        }
        usage.starts.push(now);
        usage.running += 1;
        try {
            return await propose();
        } finally {
            usage.running -= 1;
        }
    }

    private sweep(now: number): void {
        if (this.usageByUser.size < SWEEP_SIZE) return;
        this.usageByUser.forEach((usage, userUuid) => {
            const isQuiet =
                usage.running === 0 &&
                !usage.starts.some((start) => now - start < WINDOW_MS);
            if (isQuiet) this.usageByUser.delete(userUuid);
        });
    }
}
