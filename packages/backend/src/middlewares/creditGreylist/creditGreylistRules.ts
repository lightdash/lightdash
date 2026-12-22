export const GREYLIST_MINUTES = 30;
export const WINDOW_MINUTES = 60;

const MINUTE_MS = 60 * 1000;

// Least to most specific. A token is only debited when it authenticates
// without a user, which is an embed viewer.
export type Kind = 'ip' | 'token' | 'user';
export const CREDITS: Record<Kind, number> = { ip: 50, token: 100, user: 200 };
export const NEW_USER_CREDITS = 100;
const NEW_USER_MS = 24 * 60 * MINUTE_MS;
// A ban is only pushed out when that moves its end by this much, so a caller
// hammering a ban costs one write every few minutes, not one per request.
const EXTENSION_STEP_MS = 5 * MINUTE_MS;

export type Factor = { kind: Kind; key: string };
// No entry means a full balance; zero credits means greylisted until expiresAt.
export type Entry = { credits: number; expiresAt: number };

/** What is known about a caller before any route runs. */
export type Arrival = {
    ip: string;
    sessionUserUuid: string | undefined;
    tokenHash: string | undefined;
    /**
     * Whose token this is, once it has authenticated: `null` for a good
     * token with no user (an embed viewer), `undefined` if never seen.
     */
    tokenUserUuid: string | null | undefined;
};

/** How the request ended. */
export type Outcome = {
    statusCode: number;
    method: string;
    routeMatched: boolean;
    signedIn: boolean;
    userUuid: string | undefined;
    userCreatedAt: Date | undefined;
    crossSite: boolean;
};

const tokenFactor = ({ tokenHash }: Arrival): Factor | undefined =>
    tokenHash === undefined ? undefined : { kind: 'token', key: tokenHash };

/**
 * The keys whose ban refuses this request, most specific first. A shared
 * address must not lock out callers already known to be good, and a made-up
 * token is never known, so the address only counts for unproven callers.
 */
export const factorsToCheck = (arrival: Arrival): Factor[] => {
    const { ip, sessionUserUuid, tokenUserUuid } = arrival;
    const userUuid = sessionUserUuid ?? tokenUserUuid;
    const isProven =
        sessionUserUuid !== undefined || tokenUserUuid !== undefined;
    const factors: (Factor | undefined)[] = [
        userUuid ? { kind: 'user', key: userUuid } : undefined,
        tokenFactor(arrival),
        isProven ? undefined : { kind: 'ip', key: ip },
    ];
    return factors.filter((factor) => factor !== undefined);
};

export const greylistedUntil = (
    entry: Entry | undefined,
    now: number,
): number | undefined =>
    entry && entry.credits <= 0 && entry.expiresAt > now
        ? entry.expiresAt
        : undefined;

/**
 * A ban lasts until the caller goes quiet: a refused attempt moves its end
 * out again. Returns the new end, or undefined when nothing should change.
 * Plain GETs do not count, or a signed-out tab that polls would hold its
 * whole address banned for as long as it stays open.
 */
export const extendedBanEnd = (
    arrival: Arrival,
    method: string,
    entry: Entry,
    now: number,
): number | undefined => {
    const isAttempt = arrival.tokenHash !== undefined || method !== 'GET';
    const end = now + GREYLIST_MINUTES * MINUTE_MS;
    return isAttempt && end - entry.expiresAt >= EXTENSION_STEP_MS
        ? end
        : undefined;
};

/** The balance a key starts a window with. A user is new for a day. */
export const creditsFor = (
    { kind }: Factor,
    { userCreatedAt }: Outcome,
    now: number,
): number =>
    kind === 'user' &&
    userCreatedAt !== undefined &&
    now - userCreatedAt.getTime() < NEW_USER_MS
        ? NEW_USER_CREDITS
        : CREDITS[kind];

/** The key a failed request costs a credit, or undefined if it costs none. */
export const factorToDebit = (
    arrival: Arrival,
    outcome: Outcome,
): Factor | undefined => {
    const { statusCode } = outcome;
    // A signed-out browser gets a 401 on every page load, and a 404 that
    // matched no route is a wrong URL, not a probe.
    const failed =
        (statusCode === 401 &&
            (arrival.tokenHash !== undefined || outcome.method !== 'GET')) ||
        ((statusCode === 403 || statusCode === 404) && outcome.routeMatched);
    if (!failed) return undefined;
    // Another site can make a signed-in browser fail on purpose.
    if (arrival.sessionUserUuid && outcome.crossSite) return undefined;

    if (outcome.signedIn && outcome.userUuid) {
        return { kind: 'user', key: outcome.userUuid };
    }
    // A rejected token is the caller's own string, so it costs the address.
    return (
        (outcome.signedIn ? tokenFactor(arrival) : undefined) ?? {
            kind: 'ip',
            key: arrival.ip,
        }
    );
};

/**
 * One debit, as the table applies it: the window is fixed from the first
 * failure, so credit comes back with time. Returns undefined when the key is
 * already greylisted. Keep in step with the upsert in the middleware.
 */
export const debitEntry = (
    entry: Entry | undefined,
    cap: number,
    now: number,
): Entry | undefined => {
    if (!entry || entry.expiresAt <= now) {
        return {
            credits: cap - 1,
            expiresAt: now + WINDOW_MINUTES * MINUTE_MS,
        };
    }
    if (entry.credits <= 0) return undefined;
    return {
        credits: entry.credits - 1,
        expiresAt:
            entry.credits <= 1
                ? now + GREYLIST_MINUTES * MINUTE_MS
                : entry.expiresAt,
    };
};
