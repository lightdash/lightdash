import { type AuthType, type RequestMethod } from '@lightdash/common';
import { createHash } from 'crypto';

/** Distinct keys one process holds between flushes. */
export const MAX_BUFFERED_KEYS = 10_000;

export type DeprecatedRouteCall = {
    organizationUuid: string;
    method: string;
    routePattern: string;
    projectUuid: string | null;
    authType: AuthType;
    userUuid: string | null;
    personalAccessTokenUuid: string | null;
    serviceAccountUuid: string | null;
    oauthClientId: string | null;
    requestMethod: RequestMethod;
    credentialLabel: string | null;
    clientVersion: string | null;
    userAgent: string | null;
    deprecatedOn: Date;
    removeOn: Date;
    replacementHint: string | null;
};

export type DeprecatedRouteUsageIncrement = DeprecatedRouteCall & {
    /** UTC day, `YYYY-MM-DD` */
    usageDate: string;
    usageKey: string;
    callCount: number;
    firstSeenAt: Date;
    lastSeenAt: Date;
};

export type DeprecatedRouteUsageFlush = {
    increments: DeprecatedRouteUsageIncrement[];
    /** Calls not counted because the buffer was full */
    droppedCalls: number;
};

type BufferedUsage = Omit<DeprecatedRouteUsageIncrement, 'usageKey'>;

const KEY_SEPARATOR = '\u0000';

let buffer = new Map<string, BufferedUsage>();
let droppedCalls = 0;

const getIdentity = (call: DeprecatedRouteCall): string =>
    [
        call.method,
        call.routePattern,
        call.projectUuid ?? '',
        call.authType,
        call.userUuid ?? '',
        call.personalAccessTokenUuid ?? '',
        call.serviceAccountUuid ?? '',
        call.oauthClientId ?? '',
        call.requestMethod,
    ].join(KEY_SEPARATOR);

const getBufferKey = (call: DeprecatedRouteCall, usageDate: string): string =>
    [call.organizationUuid, usageDate, getIdentity(call)].join(KEY_SEPARATOR);

const merge = (a: BufferedUsage, b: BufferedUsage): BufferedUsage => {
    const [older, newer] = b.lastSeenAt >= a.lastSeenAt ? [a, b] : [b, a];
    return {
        ...newer,
        callCount: a.callCount + b.callCount,
        firstSeenAt:
            a.firstSeenAt < b.firstSeenAt ? a.firstSeenAt : b.firstSeenAt,
        credentialLabel: newer.credentialLabel ?? older.credentialLabel,
        clientVersion: newer.clientVersion ?? older.clientVersion,
        userAgent: newer.userAgent ?? older.userAgent,
    };
};

const add = (key: string, usage: BufferedUsage): void => {
    const existing = buffer.get(key);
    if (existing) {
        buffer.set(key, merge(existing, usage));
        return;
    }
    if (buffer.size >= MAX_BUFFERED_KEYS) {
        droppedCalls += usage.callCount;
        return;
    }
    buffer.set(key, usage);
};

/** Counts one call in memory. Synchronous: runs for every deprecated request. */
export const recordDeprecatedRouteCall = (
    call: DeprecatedRouteCall,
    now: Date,
): void => {
    const usageDate = now.toISOString().slice(0, 10);
    add(getBufferKey(call, usageDate), {
        ...call,
        usageDate,
        callCount: 1,
        firstSeenAt: now,
        lastSeenAt: now,
    });
};

/** Empties the buffer and returns what it held. */
export const flushDeprecatedRouteUsage = (): DeprecatedRouteUsageFlush => {
    const flushed = buffer;
    const flushedDroppedCalls = droppedCalls;
    buffer = new Map();
    droppedCalls = 0;
    return {
        increments: Array.from(flushed.values(), (usage) => ({
            ...usage,
            usageKey: createHash('sha256')
                .update(getIdentity(usage))
                .digest('hex'),
        })),
        droppedCalls: flushedDroppedCalls,
    };
};

/** Puts back increments that could not be written, to try again next flush. */
export const restoreDeprecatedRouteUsage = (
    increments: DeprecatedRouteUsageIncrement[],
): void => {
    increments.forEach(({ usageKey, ...usage }) => {
        add(getBufferKey(usage, usage.usageDate), usage);
    });
};
