import { TooManyRequestsError } from '@lightdash/common';
import {
    MAX_CONCURRENT_PROPOSALS,
    MAX_PROPOSALS_PER_MINUTE,
    ProposalLimiter,
} from './proposalLimiter';

describe('ProposalLimiter', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const propose = () => Promise.resolve('proposal');

    it('refuses a user past the limit for the minute, then lets them back in', async () => {
        const limiter = new ProposalLimiter();
        for (let i = 0; i < MAX_PROPOSALS_PER_MINUTE; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await expect(limiter.run('user-1', propose)).resolves.toBe(
                'proposal',
            );
        }

        await expect(limiter.run('user-1', propose)).rejects.toThrow(
            TooManyRequestsError,
        );

        vi.advanceTimersByTime(60_000);
        await expect(limiter.run('user-1', propose)).resolves.toBe('proposal');
    });

    it('counts each user on their own', async () => {
        const limiter = new ProposalLimiter();
        for (let i = 0; i < MAX_PROPOSALS_PER_MINUTE; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await limiter.run('user-1', propose);
        }

        await expect(limiter.run('user-2', propose)).resolves.toBe('proposal');
    });

    it('refuses more proposals at once than the limit, and frees the place when one ends', async () => {
        const limiter = new ProposalLimiter();
        const finish: Array<() => void> = [];
        const pending = () =>
            new Promise<string>((resolve) => {
                finish.push(() => resolve('proposal'));
            });
        const running = Array.from({ length: MAX_CONCURRENT_PROPOSALS }, () =>
            limiter.run('user-1', pending),
        );

        await expect(limiter.run('user-1', propose)).rejects.toThrow(
            TooManyRequestsError,
        );

        finish[0]();
        await running[0];
        await expect(limiter.run('user-1', propose)).resolves.toBe('proposal');
        finish[1]();
        await running[1];
    });

    it('frees the place of a proposal that failed', async () => {
        const limiter = new ProposalLimiter();
        for (let i = 0; i < MAX_CONCURRENT_PROPOSALS; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await expect(
                limiter.run('user-1', () => Promise.reject(new Error('down'))),
            ).rejects.toThrow('down');
        }

        await expect(limiter.run('user-1', propose)).resolves.toBe('proposal');
    });
});
