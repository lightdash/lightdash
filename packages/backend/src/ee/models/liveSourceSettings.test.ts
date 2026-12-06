import {
    readLiveSourceCacheSettings,
    readLiveSourceRateLimits,
} from './liveSourceSettings';

describe('readLiveSourceRateLimits', () => {
    const rateLimits = {
        buckets: { hour: 100 },
        callsPerSecond: null,
        concurrentCalls: 2,
    };

    it('reads the limits an admin set', () => {
        expect(readLiveSourceRateLimits({ rateLimits })).toEqual(rateLimits);
    });

    it.each([
        {},
        { rateLimits: null },
        { rateLimits: { ...rateLimits, buckets: { hour: 0 } } },
        { rateLimits: { ...rateLimits, concurrentCalls: 'two' } },
    ])('reads nothing from %j', (value) => {
        expect(readLiveSourceRateLimits(value)).toBeNull();
    });
});

describe('readLiveSourceCacheSettings', () => {
    it('reads the window and purge time kept under cache', () => {
        expect(
            readLiveSourceCacheSettings({
                connector: 'posthog',
                projectId: '1',
                cache: {
                    ttlSeconds: 900,
                    purgedAt: '2026-11-17T12:00:00.000Z',
                },
            }),
        ).toEqual({
            cacheTtlSeconds: 900,
            cachePurgedAt: new Date('2026-11-17T12:00:00.000Z'),
        });
    });

    it.each([
        { connector: 'posthog', projectId: '1' },
        { cache: null },
        { cache: { ttlSeconds: null } },
        { cache: { ttlSeconds: -5, purgedAt: 'not a date' } },
    ])('falls back to defaults for missing or broken settings: %j', (value) => {
        expect(readLiveSourceCacheSettings(value)).toEqual({
            cacheTtlSeconds: null,
            cachePurgedAt: null,
        });
    });
});
