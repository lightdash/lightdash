import {
    getGithubContributorsPath,
    GITHUB_SEARCH_PATH,
    TooManyRequestsError,
} from '@lightdash/common';
import { githubQuery } from '../../../services/QuerySourceService/live/integrations/github/query';
import { pylonQuery } from '../../../services/QuerySourceService/live/integrations/pylon/query';
import type {
    ApiSourceRateCharge,
    ApiSourceRateTurn,
} from '../../models/ExternalConnectionModel';
import {
    ApiSourceCallLimiter,
    getCallTarget,
    type RateLimitTarget,
} from './ApiSourceCallLimiter';

const NOW = Date.parse('2026-11-22T14:00:00Z');
const WINDOW = new Date(NOW);

const target = (
    rateLimits: Partial<RateLimitTarget['rateLimits']> = {},
    setByAdmin: Partial<RateLimitTarget['setByAdmin']> = {},
): RateLimitTarget => ({
    setByAdmin: {
        bucketIds: [],
        callsPerSecond: false,
        concurrentCalls: false,
        ...setByAdmin,
    },
    limitKey: 'connection-1',
    integration: 'hubspot',
    label: 'HubSpot',
    timeoutMs: 30_000,
    rateLimits: {
        concurrentCalls: 2,
        callsPerSecond: null,
        buckets: [
            {
                id: 'hour',
                label: 'per hour',
                windowMs: 3_600_000,
                capacity: 10_000,
            },
        ],
        ...rateLimits,
    },
});

const charged = (now: number): ApiSourceRateCharge => ({
    charged: true,
    now: new Date(now),
    windows: [{ bucketId: 'hour', windowStartedAt: WINDOW, used: 1 }],
});

const buildLimiter = ({
    charges = [] as ((now: number) => ApiSourceRateCharge)[],
    turns = [] as ((now: number) => ApiSourceRateTurn)[],
    slots = 2,
} = {}) => {
    let clock = NOW;
    const held = new Set<string>();
    const model = {
        chargeApiSourceRateBuckets: vi.fn(
            async (): Promise<ApiSourceRateCharge> =>
                (charges.shift() ?? charged)(clock),
        ),
        refundApiSourceRateBuckets: vi.fn().mockResolvedValue(undefined),
        holdApiSourceRateBuckets: vi.fn().mockResolvedValue(undefined),
        bookApiSourceRateTurn: vi.fn(
            async (): Promise<ApiSourceRateTurn> =>
                (
                    turns.shift() ??
                    ((now) => ({
                        booked: true,
                        turnAt: new Date(now),
                        now: new Date(now),
                    }))
                )(clock),
        ),
        tryTakeApiSourceRateSlot: vi.fn(
            async (_key: string, _slots: number, leaseUuid: string) => {
                if (held.size >= slots) return false;
                held.add(leaseUuid);
                return true;
            },
        ),
        releaseApiSourceRateSlot: vi.fn(
            async (_key: string, leaseUuid: string) => {
                held.delete(leaseUuid);
            },
        ),
    };
    const sleep = vi.fn(async (ms: number) => {
        clock += ms;
        // Let other waiting calls run, as a real timer would
        await new Promise((resolve) => {
            setImmediate(resolve);
        });
    });
    const metrics = {
        observeLiveSourceRateWait: vi.fn(),
        incrementLiveSourceRateRefusal: vi.fn(),
    };
    const limiter = new ApiSourceCallLimiter({
        model,
        metrics,
        now: () => new Date(clock),
        sleep,
    });
    return { limiter, model, sleep, metrics, held };
};

const refusal = async (promise: Promise<unknown>) => {
    const error = await promise.then(
        () => null,
        (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(TooManyRequestsError);
    return error as TooManyRequestsError;
};

describe('ApiSourceCallLimiter', () => {
    it('charges the buckets, takes a slot, and frees it afterwards', async () => {
        const { limiter, model, held, metrics } = buildLimiter();

        await expect(
            limiter.run(target(), async (turn) => turn),
        ).resolves.toEqual({
            limitKey: 'connection-1',
            buckets: ['hour'],
            waitedMs: 0,
        });

        expect(model.chargeApiSourceRateBuckets).toHaveBeenCalledWith(
            'connection-1',
            target().rateLimits.buckets,
        );
        // No per-second limit: no paced turn
        expect(model.bookApiSourceRateTurn).not.toHaveBeenCalled();
        expect(model.tryTakeApiSourceRateSlot).toHaveBeenCalledWith(
            'connection-1',
            2,
            expect.any(String),
            45_000,
        );
        expect(held.size).toBe(0);
        expect(metrics.observeLiveSourceRateWait).toHaveBeenCalledWith(
            'hubspot',
            0,
        );
    });

    it('frees the slot when the call fails', async () => {
        const { limiter, held, model } = buildLimiter();

        await expect(
            limiter.run(target(), async () => {
                throw new Error('boom');
            }),
        ).rejects.toThrow('boom');
        expect(held.size).toBe(0);
        // A sent call stays charged
        expect(model.refundApiSourceRateBuckets).not.toHaveBeenCalled();
    });

    it('keeps the result of the call when freeing its slot fails', async () => {
        const { limiter, model } = buildLimiter();
        model.releaseApiSourceRateSlot.mockRejectedValueOnce(
            new Error('connection reset'),
        );

        await expect(limiter.run(target(), async () => 'rows')).resolves.toBe(
            'rows',
        );
    });

    it('runs 6 calls through 2 slots, all of them, in arrival order', async () => {
        const { limiter, sleep } = buildLimiter();
        const started: number[] = [];

        await Promise.all(
            [0, 1, 2, 3, 4, 5].map((i) =>
                limiter.run(target(), async () => {
                    started.push(i);
                    await sleep(1_000);
                }),
            ),
        );

        expect(started).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('waits for a full bucket to reset when that comes before the deadline', async () => {
        const { limiter, model, sleep } = buildLimiter({
            charges: [
                (now) => ({
                    charged: false,
                    now: new Date(now),
                    bucketId: 'hour',
                    used: 10_000,
                    resumesAt: new Date(now + 2_000),
                    isHeldByVendor: false,
                }),
            ],
        });

        await expect(limiter.run(target(), async () => 'rows')).resolves.toBe(
            'rows',
        );
        expect(sleep).toHaveBeenCalledWith(2_000);
        expect(model.chargeApiSourceRateBuckets).toHaveBeenCalledTimes(2);
    });

    it('refuses a full bucket that resets past the deadline, saying when', async () => {
        const call = vi.fn();
        const { limiter, model, metrics } = buildLimiter({
            charges: [
                (now) => ({
                    charged: false,
                    now: new Date(now),
                    bucketId: 'hour',
                    used: 10_000,
                    resumesAt: new Date(now + 20 * 60_000),
                    isHeldByVendor: false,
                }),
            ],
        });

        const error = await refusal(limiter.run(target(), call));

        expect(error.message).toBe(
            'HubSpot limit reached (10,000/10,000 calls per hour). Resumes at 14:20 UTC.',
        );
        expect(error.data).toEqual({
            retryAfterSeconds: 1_200,
            resumesAt: '2026-11-22T14:20:00.000Z',
            bucket: { id: 'hour', label: 'per hour' },
            used: 10_000,
            limit: 10_000,
            liveSourceErrorCode: 'live_source.internal.rate_budget',
            liveSourceErrorCodes: ['live_source.internal.rate_budget'],
        });
        expect(call).not.toHaveBeenCalled();
        expect(model.tryTakeApiSourceRateSlot).not.toHaveBeenCalled();
        expect(metrics.incrementLiveSourceRateRefusal).toHaveBeenCalledWith(
            'hubspot',
            'live_source.internal.rate_budget',
        );
    });

    it('says an admin set the limit that refused the call, and counts up to it', async () => {
        const { limiter } = buildLimiter({
            charges: [
                (now) => ({
                    charged: false,
                    now: new Date(now),
                    bucketId: 'hour',
                    // Lowered after more calls than this were made
                    used: 410,
                    resumesAt: new Date(now + 20 * 60_000),
                    isHeldByVendor: false,
                }),
            ],
        });
        const lowered = target(
            {
                buckets: [
                    {
                        id: 'hour',
                        label: 'per hour',
                        windowMs: 3_600_000,
                        capacity: 100,
                    },
                ],
            },
            { bucketIds: ['hour'] },
        );

        const error = await refusal(limiter.run(lowered, vi.fn()));

        expect(error.message).toBe(
            'HubSpot limit set by your admin reached (100/100 calls per hour). Resumes at 14:20 UTC.',
        );
        expect(error.data).toMatchObject({ used: 100, limit: 100 });
    });

    it('says an admin set the per-second limit that queued the call too long', async () => {
        const { limiter } = buildLimiter({
            turns: [
                (now) => ({
                    booked: false,
                    turnAt: new Date(now + 90_000),
                    now: new Date(now),
                }),
            ],
        });

        const error = await refusal(
            limiter.run(
                target({ callsPerSecond: 2 }, { callsPerSecond: true }),
                vi.fn(),
            ),
        );

        expect(error.message).toBe(
            'Too many HubSpot calls are queued (2 a second allowed by your admin). Resumes at 14:01:30 UTC.',
        );
        expect(error.data.liveSourceErrorCode).toBe(
            'live_source.internal.rate_budget',
        );
    });

    it('says an admin set the concurrency limit that kept the call waiting', async () => {
        const { limiter } = buildLimiter({ slots: 0 });

        const error = await refusal(
            limiter.run(
                target({ concurrentCalls: 1 }, { concurrentCalls: true }),
                vi.fn(),
            ),
        );

        expect(error.message).toBe(
            'HubSpot is already running as many concurrent requests as your admin allows (1). Retry in 5 seconds.',
        );
    });

    it('waits for its paced turn', async () => {
        const { limiter, model, sleep } = buildLimiter({
            turns: [
                (now) => ({
                    booked: true,
                    turnAt: new Date(now + 750),
                    now: new Date(now),
                }),
            ],
        });

        await limiter.run(target({ callsPerSecond: 4 }), async () => 'rows');

        expect(model.bookApiSourceRateTurn).toHaveBeenCalledWith(
            'connection-1',
            250,
            60_000,
        );
        expect(sleep).toHaveBeenCalledWith(750);
    });

    it('gives the charge back when no paced turn comes before the deadline', async () => {
        const call = vi.fn();
        const { limiter, model } = buildLimiter({
            turns: [
                (now) => ({
                    booked: false,
                    turnAt: new Date(now + 90_000),
                    now: new Date(now),
                }),
            ],
        });

        const error = await refusal(
            limiter.run(target({ callsPerSecond: 4 }), call),
        );

        expect(error.data.resumesAt).toBe('2026-11-22T14:01:30.000Z');
        expect(model.refundApiSourceRateBuckets).toHaveBeenCalledWith(
            'connection-1',
            [{ bucketId: 'hour', windowStartedAt: WINDOW, used: 1 }],
        );
        expect(call).not.toHaveBeenCalled();
    });

    it('gives the charge back when no slot frees up before the deadline', async () => {
        const call = vi.fn();
        const { limiter, model } = buildLimiter({ slots: 0 });

        const error = await refusal(
            limiter.run(target(), call, { deadlineMs: 1_000 }),
        );

        expect(error.data.liveSourceErrorCode).toBe(
            'live_source.internal.concurrency_limit',
        );
        expect(error.message).toBe(
            'HubSpot is already running 2 concurrent requests. Retry in 5 seconds.',
        );
        expect(model.refundApiSourceRateBuckets).toHaveBeenCalledOnce();
        expect(call).not.toHaveBeenCalled();
    });

    it('charges nothing for an integration without buckets', async () => {
        const { limiter, model } = buildLimiter();

        await limiter.run(target({ buckets: [] }), async () => 'rows');

        expect(model.chargeApiSourceRateBuckets).not.toHaveBeenCalled();
    });

    describe('when a call fills a limit', () => {
        const minute = {
            id: 'minute',
            label: 'per minute',
            windowMs: 60_000,
            capacity: 60,
        };
        const hour = {
            id: 'hour',
            label: 'per hour',
            windowMs: 3_600_000,
            capacity: 100,
        };
        const day = {
            id: 'day',
            label: 'per day',
            windowMs: 86_400_000,
            capacity: 500,
        };
        const filled =
            (used: Record<string, number>) =>
            (now: number): ApiSourceRateCharge => ({
                charged: true,
                now: new Date(now),
                windows: Object.entries(used).map(([bucketId, count]) => ({
                    bucketId,
                    windowStartedAt: WINDOW,
                    used: count,
                })),
            });

        it('reports each limit of an hour or longer, saying who set it', async () => {
            const { limiter } = buildLimiter({
                charges: [filled({ minute: 60, hour: 100, day: 500 })],
            });
            const onLimitReached = vi.fn();

            await limiter.run(
                target(
                    { buckets: [minute, hour, day] },
                    { bucketIds: ['day'] },
                ),
                async () => 'rows',
                { onLimitReached },
            );

            expect(onLimitReached.mock.calls).toEqual([
                [{ bucket: hour, isSetByAdmin: false }],
                [{ bucket: day, isSetByAdmin: true }],
            ]);
        });

        it('says nothing while a limit has room', async () => {
            const { limiter } = buildLimiter({
                charges: [filled({ hour: 99, day: 499 })],
            });
            const onLimitReached = vi.fn();

            await limiter.run(
                target({ buckets: [hour, day] }),
                async () => 'rows',
                { onLimitReached },
            );

            expect(onLimitReached).not.toHaveBeenCalled();
        });

        it('says nothing when the charge is given back', async () => {
            const { limiter } = buildLimiter({
                charges: [filled({ hour: 100 })],
                slots: 0,
            });
            const onLimitReached = vi.fn();

            await refusal(
                limiter.run(target({ buckets: [hour] }), vi.fn(), {
                    deadlineMs: 1_000,
                    onLimitReached,
                }),
            );

            expect(onLimitReached).not.toHaveBeenCalled();
        });
    });

    describe('deadlines per caller', () => {
        const resetsIn = (ms: number) => [
            (now: number): ApiSourceRateCharge => ({
                charged: false,
                now: new Date(now),
                bucketId: 'hour',
                used: 10_000,
                resumesAt: new Date(now + ms),
                isHeldByVendor: false,
            }),
        ];

        it('refuses an agent call (30 s) that a dashboard call (60 s) waits for', async () => {
            const agent = buildLimiter({ charges: resetsIn(45_000) });
            await refusal(
                agent.limiter.run(target(), async () => 'rows', {
                    deadlineMs: 30_000,
                }),
            );

            const dashboard = buildLimiter({ charges: resetsIn(45_000) });
            await expect(
                dashboard.limiter.run(target(), async () => 'rows', {
                    deadlineMs: 60_000,
                }),
            ).resolves.toBe('rows');
        });

        it('lets a scheduled delivery (2 min) wait through a reset 90 s away', async () => {
            const { limiter, sleep } = buildLimiter({
                charges: resetsIn(90_000),
            });

            await expect(
                limiter.run(target(), async () => 'rows', {
                    deadlineMs: 120_000,
                }),
            ).resolves.toBe('rows');
            expect(sleep).toHaveBeenCalledWith(90_000);
        });
    });

    describe('when the integration says to slow down', () => {
        const limitedFor = (seconds: number | null) => (result: string) =>
            result === 'limited'
                ? {
                      resumesAt:
                          seconds === null
                              ? null
                              : new Date(NOW + seconds * 1_000),
                  }
                : null;

        it('holds the charged buckets and retries the call', async () => {
            const { limiter, model } = buildLimiter();
            const call = vi
                .fn()
                .mockResolvedValueOnce('limited')
                .mockResolvedValueOnce('rows');

            await expect(
                limiter.run(target(), call, { readRateLimit: limitedFor(4) }),
            ).resolves.toBe('rows');

            expect(call).toHaveBeenCalledTimes(2);
            expect(model.holdApiSourceRateBuckets).toHaveBeenCalledWith(
                'connection-1',
                target().rateLimits.buckets,
                new Date(NOW + 4_000),
            );
            // The retry is a call too, so it is charged again
            expect(model.chargeApiSourceRateBuckets).toHaveBeenCalledTimes(2);
        });

        it('retries at most twice, then returns what the integration said', async () => {
            const { limiter, model } = buildLimiter();
            const call = vi.fn().mockResolvedValue('limited');

            await expect(
                limiter.run(target(), call, {
                    readRateLimit: limitedFor(null),
                }),
            ).resolves.toBe('limited');

            expect(call).toHaveBeenCalledTimes(3);
            expect(model.holdApiSourceRateBuckets).toHaveBeenCalledWith(
                'connection-1',
                target().rateLimits.buckets,
                null,
            );
        });

        it('holds only the shortest bucket when the integration says no time', async () => {
            const minute = {
                id: 'minute',
                label: 'per minute',
                windowMs: 60_000,
                capacity: 60,
            };
            const day = {
                id: 'day',
                label: 'per day',
                windowMs: 86_400_000,
                capacity: 1_000,
            };
            const { limiter, model } = buildLimiter({
                charges: [
                    (now) => ({
                        charged: true,
                        now: new Date(now),
                        windows: [
                            {
                                bucketId: 'minute',
                                windowStartedAt: WINDOW,
                                used: 1,
                            },
                            {
                                bucketId: 'day',
                                windowStartedAt: WINDOW,
                                used: 1,
                            },
                        ],
                    }),
                ],
            });
            const call = vi
                .fn()
                .mockResolvedValueOnce('limited')
                .mockResolvedValueOnce('rows');

            await limiter.run(target({ buckets: [minute, day] }), call, {
                readRateLimit: limitedFor(null),
            });

            expect(model.holdApiSourceRateBuckets).toHaveBeenCalledWith(
                'connection-1',
                [minute],
                null,
            );
        });

        it('refuses at once when the hold lasts past the deadline', async () => {
            const call = vi.fn().mockResolvedValue('limited');
            const { limiter } = buildLimiter({
                charges: [
                    charged,
                    (now) => ({
                        charged: false,
                        now: new Date(now),
                        bucketId: 'hour',
                        used: 12,
                        resumesAt: new Date(now + 5 * 60_000),
                        isHeldByVendor: true,
                    }),
                ],
            });

            const error = await refusal(
                limiter.run(target(), call, {
                    readRateLimit: limitedFor(300),
                }),
            );

            expect(error.message).toBe(
                'HubSpot asked Lightdash to slow down. Resumes at 14:05 UTC.',
            );
            expect(error.data.resumesAt).toBe('2026-11-22T14:05:00.000Z');
            // The integration said to slow down, not our own budget
            expect(error.data.liveSourceErrorCode).toBe(
                'live_source.upstream.rate_limited',
            );
            expect(call).toHaveBeenCalledOnce();
        });

        it('does not retry a result that is not a rate limit', async () => {
            const { limiter, model } = buildLimiter();
            const call = vi.fn().mockResolvedValue('server error');

            await limiter.run(target(), call, {
                readRateLimit: limitedFor(4),
            });

            expect(call).toHaveBeenCalledOnce();
            expect(model.holdApiSourceRateBuckets).not.toHaveBeenCalled();
        });
    });

    describe('getCallTarget', () => {
        const github = target({ buckets: githubQuery.limits.buckets });

        it('charges only GitHub search calls to the 30-a-minute bucket', async () => {
            const { limiter, model } = buildLimiter();
            await limiter.run(
                getCallTarget(
                    github,
                    getGithubContributorsPath('lightdash', 'lightdash'),
                ),
                async () => 'stats',
            );
            await limiter.run(
                getCallTarget(github, GITHUB_SEARCH_PATH),
                async () => 'search',
            );
            const chargedIds = model.chargeApiSourceRateBuckets.mock.calls.map(
                (call) => (call as unknown[])[1] as readonly { id: string }[],
            );
            expect(
                chargedIds.map((buckets) => buckets.map(({ id }) => id)),
            ).toEqual([['hour'], ['minute', 'hour']]);
        });
    });

    it('runs a 10-tile Pylon dashboard at once, within 120 calls a minute', async () => {
        const pylon = target({
            concurrentCalls: pylonQuery.limits.concurrentCalls,
            buckets: pylonQuery.limits.buckets,
        });
        const { limiter, held, metrics } = buildLimiter({ slots: 10 });
        let mostAtOnce = 0;
        const tiles = Array.from({ length: 10 }, (_, tile) =>
            limiter.run(pylon, async () => {
                mostAtOnce = Math.max(mostAtOnce, held.size);
                await new Promise((resolve) => {
                    setImmediate(resolve);
                });
                return tile;
            }),
        );
        await expect(Promise.all(tiles)).resolves.toHaveLength(10);
        expect(mostAtOnce).toBe(10);
        expect(metrics.incrementLiveSourceRateRefusal).not.toHaveBeenCalled();
        const minute = pylonQuery.limits.buckets.find(
            ({ id }) => id === 'minute',
        );
        expect(minute?.capacity).toBeLessThanOrEqual(120);
    });
});
