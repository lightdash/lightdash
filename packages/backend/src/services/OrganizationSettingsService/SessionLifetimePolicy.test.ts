import { type OrganizationSettings } from '@lightdash/common';
import {
    getSessionMaxLifetimeHours,
    invalidateSessionMaxLifetimeCache,
    isSessionPastMaxLifetime,
} from './SessionLifetimePolicy';

const HOUR_MS = 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

describe('isSessionPastMaxLifetime', () => {
    it('never expires a session when the org has no limit', () => {
        expect(
            isSessionPastMaxLifetime({
                loginAt: null,
                maxLifetimeHours: null,
                now: NOW,
            }),
        ).toBe(false);
        expect(
            isSessionPastMaxLifetime({
                loginAt: NOW - 1000 * HOUR_MS,
                maxLifetimeHours: null,
                now: NOW,
            }),
        ).toBe(false);
    });

    it('keeps a session that is within the limit', () => {
        expect(
            isSessionPastMaxLifetime({
                loginAt: NOW - 24 * HOUR_MS,
                maxLifetimeHours: 24,
                now: NOW,
            }),
        ).toBe(false);
    });

    it('expires a session that is older than the limit', () => {
        expect(
            isSessionPastMaxLifetime({
                loginAt: NOW - 24 * HOUR_MS - 1,
                maxLifetimeHours: 24,
                now: NOW,
            }),
        ).toBe(true);
    });

    it('expires a session with no sign-in time once a limit is set', () => {
        expect(
            isSessionPastMaxLifetime({
                loginAt: null,
                maxLifetimeHours: 24,
                now: NOW,
            }),
        ).toBe(true);
    });
});

describe('getSessionMaxLifetimeHours', () => {
    const buildModel = (sessionMaxLifetimeHours: number | null) => ({
        get: vi.fn(
            async () =>
                ({
                    sessionMaxLifetimeHours,
                }) as unknown as OrganizationSettings,
        ),
    });

    it('reads the org value once and serves it from cache for a minute', async () => {
        const model = buildModel(24);
        invalidateSessionMaxLifetimeCache('org-cache');

        expect(await getSessionMaxLifetimeHours(model, 'org-cache', NOW)).toBe(
            24,
        );
        expect(
            await getSessionMaxLifetimeHours(model, 'org-cache', NOW + 59_000),
        ).toBe(24);
        expect(model.get).toHaveBeenCalledTimes(1);

        await getSessionMaxLifetimeHours(model, 'org-cache', NOW + 61_000);
        expect(model.get).toHaveBeenCalledTimes(2);
    });

    it('caches the absence of a limit', async () => {
        const model = buildModel(null);
        invalidateSessionMaxLifetimeCache('org-none');

        expect(
            await getSessionMaxLifetimeHours(model, 'org-none', NOW),
        ).toBeNull();
        await getSessionMaxLifetimeHours(model, 'org-none', NOW + 1000);
        expect(model.get).toHaveBeenCalledTimes(1);
    });

    it('reads again after the cache is invalidated', async () => {
        const model = buildModel(24);
        invalidateSessionMaxLifetimeCache('org-invalidate');

        await getSessionMaxLifetimeHours(model, 'org-invalidate', NOW);
        invalidateSessionMaxLifetimeCache('org-invalidate');
        await getSessionMaxLifetimeHours(model, 'org-invalidate', NOW + 1000);
        expect(model.get).toHaveBeenCalledTimes(2);
    });
});
