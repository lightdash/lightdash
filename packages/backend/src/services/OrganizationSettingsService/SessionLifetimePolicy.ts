import { type OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';

const SESSION_MAX_LIFETIME_CACHE_TTL_MS = 60_000;
const HOUR_MS = 60 * 60 * 1000;

type CachedSessionMaxLifetime = {
    maxLifetimeHours: number | null;
    cachedUntil: number;
};

// Read on every session request, so each pod keeps a short-lived copy.
const cache = new Map<string, CachedSessionMaxLifetime>();

export const invalidateSessionMaxLifetimeCache = (
    organizationUuid: string,
): void => {
    cache.delete(organizationUuid);
};

export const getSessionMaxLifetimeHours = async (
    organizationSettingsModel: Pick<OrganizationSettingsModel, 'get'>,
    organizationUuid: string,
    now: number = Date.now(),
): Promise<number | null> => {
    const cached = cache.get(organizationUuid);
    if (cached && cached.cachedUntil > now) {
        return cached.maxLifetimeHours;
    }
    const { sessionMaxLifetimeHours } =
        await organizationSettingsModel.get(organizationUuid);
    cache.set(organizationUuid, {
        maxLifetimeHours: sessionMaxLifetimeHours,
        cachedUntil: now + SESSION_MAX_LIFETIME_CACHE_TTL_MS,
    });
    return sessionMaxLifetimeHours;
};

// A session with no sign-in time predates the limit, so it counts as expired.
export const isSessionPastMaxLifetime = ({
    loginAt,
    maxLifetimeHours,
    now,
}: {
    loginAt: number | null;
    maxLifetimeHours: number | null;
    now: number;
}): boolean => {
    if (maxLifetimeHours === null) return false;
    if (loginAt === null) return true;
    return now - loginAt > maxLifetimeHours * HOUR_MS;
};
