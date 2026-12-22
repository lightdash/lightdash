import { UnexpectedServerError } from '@lightdash/common';
import crypto from 'crypto';
import type express from 'express';

export type McpOAuthPendingState = {
    nonce: string;
    createdAt: number;
};

export const CLEARED_PENDING_MCP_OAUTH_FIELDS = {
    codeVerifier: undefined,
    state: undefined,
    oauthInitiatorUserUuid: undefined,
    oauthSessionNonceHash: undefined,
} as const;

export const MCP_OAUTH_PENDING_TTL_MS = 30 * 60 * 1000;
const MAX_PENDING_MCP_OAUTH_STATES = 20;

export const hashMcpOAuthSessionNonce = (nonce: string): string =>
    crypto.createHash('sha256').update(nonce).digest('hex');

export const createMcpOAuthSessionNonce = (): {
    nonce: string;
    nonceHash: string;
} => {
    const nonce = crypto.randomBytes(32).toString('base64url');
    return {
        nonce,
        nonceHash: hashMcpOAuthSessionNonce(nonce),
    };
};

export const verifyMcpOAuthSessionNonce = (
    nonce: string | null | undefined,
    expectedHash: string | undefined,
): boolean => {
    if (!nonce || !expectedHash) {
        return false;
    }

    const actual = Buffer.from(hashMcpOAuthSessionNonce(nonce), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    if (actual.length === 0 || actual.length !== expected.length) {
        return false;
    }

    return crypto.timingSafeEqual(actual, expected);
};

export const storeMcpOAuthSessionNonce = (
    session: express.Request['session'] | undefined,
    state: string,
    nonce: string,
    now: number = Date.now(),
): void => {
    if (!session) {
        return;
    }

    const existing = session.mcpOAuthPending ?? {};
    const validEntries = Object.entries(existing)
        .filter(
            ([key, entry]) =>
                key !== state &&
                entry &&
                typeof entry.nonce === 'string' &&
                typeof entry.createdAt === 'number' &&
                now - entry.createdAt <= MCP_OAUTH_PENDING_TTL_MS,
        )
        .sort(([, a], [, b]) => a.createdAt - b.createdAt);

    const trimmedEntries = validEntries.slice(
        Math.max(0, validEntries.length - (MAX_PENDING_MCP_OAUTH_STATES - 1)),
    );

    const nextPending: Record<string, McpOAuthPendingState> = {};
    for (const [key, entry] of trimmedEntries) {
        nextPending[key] = entry;
    }
    nextPending[state] = { nonce, createdAt: now };

    Object.assign(session, { mcpOAuthPending: nextPending });
};

export const consumeMcpOAuthSessionNonce = (
    session: express.Request['session'] | undefined,
    state: string | undefined,
    now: number = Date.now(),
): string | null => {
    const pending = session?.mcpOAuthPending;
    if (!pending || !state || !Object.hasOwn(pending, state)) {
        return null;
    }

    const entry = pending[state];
    delete pending[state];

    if (
        !entry ||
        typeof entry.nonce !== 'string' ||
        typeof entry.createdAt !== 'number' ||
        now - entry.createdAt > MCP_OAUTH_PENDING_TTL_MS
    ) {
        return null;
    }

    return entry.nonce;
};

export const saveExpressSession = async (
    session: express.Request['session'] | undefined,
): Promise<void> => {
    if (typeof session?.save !== 'function') {
        return;
    }

    await new Promise<void>((resolve, reject) => {
        session.save((error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve();
        });
    });
};

export const startSessionBoundMcpOAuth = async (
    session: express.Request['session'] | undefined,
    start: (options: {
        oauthSessionNonceHash: string;
        onState: (state: string) => void;
    }) => Promise<string>,
): Promise<string> => {
    const { nonce, nonceHash } = createMcpOAuthSessionNonce();
    let oauthState: string | undefined;
    const authorizationUrl = await start({
        oauthSessionNonceHash: nonceHash,
        onState: (state) => {
            oauthState = state;
        },
    });
    if (!oauthState) {
        throw new UnexpectedServerError('Failed to initialize OAuth state');
    }

    storeMcpOAuthSessionNonce(session, oauthState, nonce);
    await saveExpressSession(session);
    return authorizationUrl;
};
